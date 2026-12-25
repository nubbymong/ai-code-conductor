// @vitest-environment jsdom
/**
 * Active session (owner call, 2026-08-27) — the inverse of the sleep moon: the
 * working pill. Since #555 (plan 2.1.3-beta.32 D12) a still state: the pill
 * holds, and the context bar's sweep is gone. The rules this file holds shut:
 *  - SOURCE is raw pty:data in the renderer: the first chunk that is not a
 *    redraw makes the session working at once; it stays so while its last
 *    chunk is within IDLE_AFTER_MS (65 s: a minute, and 5 s so that a timer
 *    redrawn once a minute cannot make the card flip, #860); the store only
 *    re-renders when the active SET changes, never per chunk.
 *  - A click, a focus change, a resize and the user's own keys are not work: what
 *    is drawn after them does not START the mark, and takes nothing from a
 *    session already working.
 *  - One check for the session due next (CHECK_EVERY_MS on while a turn's end
 *    is kept), never sooner than that, and none while no session is working.
 *  - A TAB THAT IS OPENING is not working: what is drawn while its start is on
 *    its way or its link attaches or restarts, its first output, and what
 *    follows either, or a link that clears, within OPENING_GRACE_MS, do not
 *    start the mark; a prompt sent or a tool about to run does, at once, and
 *    nothing is taken from a working session that attaches again. A restart
 *    ends the run and its mark.
 *  - THE TURN: the main agent's Stop or StopFailure makes the session idle at
 *    once, unless its sub-flows or a heard agent run (from its SubagentStart to
 *    its end, or until it is not heard of for eleven minutes: a command of an
 *    agent can run for ten with no event): then the end is kept, for the
 *    flag or the one check to take. What is drawn in the next moments does not
 *    make it working; a prompt sent or a tool about to run does, at once.
 *  - Subscriptions reconcile against the live session list (new subscribed,
 *    gone unsubscribed + stamp cleared); setup is idempotent.
 *  - In SessionRow: Claude sessions only, and ATTENTION and SLEEP both suppress
 *    the pill (precedence ATTENTION > ACTIVE > SLEEP > idle).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore }
})

// pty.onData: capture the callbacks so tests can drive chunks.
const dataCallbacks = new Map<string, Set<(d: string) => void>>()
const onDataMock = vi.fn((sessionId: string, cb: (d: string) => void) => {
  let set = dataCallbacks.get(sessionId)
  if (!set) { set = new Set(); dataCallbacks.set(sessionId, set) }
  set.add(cb)
  return () => { set!.delete(cb) }
})

const {
  useActiveStore, setupActiveListeners, teardownActiveListeners, noteActivityGrace, noteUserInput, applyWatchdogSubflows, lastPrintedAt,
  IDLE_AFTER_MS, CHECK_EVERY_MS, ACTIVITY_GRACE_MS, TURN_END_GRACE_MS, OPENING_GRACE_MS, AGENT_LOST_MS,
} = await import('../../../src/renderer/stores/activeStore')
const { useTabLinkStore, noteStartIssued, noteStartAnswered } = await import('../../../src/renderer/stores/tabLinkStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { writeSessionInput } = await import('../../../src/renderer/components/terminal/tmuxWheelScroll')
const { reportImagePaste, reportSnapPaste } = await import('../../../src/renderer/utils/imagePaste')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function emit(sessionId: string, data = 'x'): void {
  for (const cb of dataCallbacks.get(sessionId) ?? []) cb(data)
}
function setSessions(ids: string[]): void {
  useSessionStore.setState({ sessions: ids.map((id) => ({ id })) as any })
}
const isWorking = (id: string): boolean => useActiveStore.getState().activeIds.has(id)

/** Where every test's clock starts: far enough from zero for a tab to have opened before it. */
const START = 1_000_000

/** How long an agent is counted with no event of it: AGENT_LOST_MS, held to this by a test. */
const ELEVEN_MINUTES = 660_000

/** Tabs past their opening: each has drawn once, long ago, and any mark of it
 *  is long gone. The clock comes back to where it was. */
function opened(...ids: string[]): void {
  vi.setSystemTime(Date.now() - 200_000)
  for (const id of ids) emit(id)
  vi.advanceTimersByTime(200_000)
}

/** Each time the session's working mark turned on or off, with the time since
 *  the record began. */
function recordFlips(id: string): { flips: Array<[number, boolean]>; stop: () => void } {
  const flips: Array<[number, boolean]> = []
  const from = Date.now()
  const stop = useActiveStore.subscribe((now, before) => {
    if (now.activeIds.has(id) !== before.activeIds.has(id)) flips.push([Date.now() - from, now.activeIds.has(id)])
  })
  return { flips, stop }
}

describe('activeStore — derivation from pty:data', () => {
  beforeEach(() => {
    ;(window as any).electronAPI = { pty: { onData: onDataMock } }
    dataCallbacks.clear()
    onDataMock.mockClear()
    setSessions([])
    vi.useFakeTimers()
    vi.setSystemTime(START)
  })
  afterEach(() => {
    teardownActiveListeners()
    vi.useRealTimers()
  })

  it('the wait is a minute and five seconds, checked no more often than every ten, and under the sleep window', () => {
    expect(IDLE_AFTER_MS).toBe(65_000)
    expect(CHECK_EVERY_MS).toBe(10_000)
    // The Watchdog's silence alert (sleep) defaults to 120 s.
    expect(IDLE_AFTER_MS).toBeLessThan(120_000)
  })

  it('the first chunk is working at once, with no check run', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  it.each([30_000, 60_000])('output every %i ms for ten minutes never leaves working', (every) => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    const seen = recordFlips('a')
    for (let t = 0; t < 600_000; t += every) {
      emit('a')
      vi.advanceTimersByTime(every)
    }
    expect(seen.flips).toEqual([[0, true]])
    seen.stop()
  })

  it('with nothing more it turns idle once, between 65 and 75 s after the last output', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    const seen = recordFlips('a')
    emit('a')
    vi.advanceTimersByTime(300_000)
    expect(seen.flips.map(([, on]) => on)).toEqual([true, false])
    expect(seen.flips[1][0]).toBeGreaterThanOrEqual(65_000)
    expect(seen.flips[1][0]).toBeLessThanOrEqual(75_000)
    seen.stop()
  })

  it('output that goes on past a check and then stops still turns idle 65 to 75 s after the last chunk', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    const seen = recordFlips('a')
    for (let t = 0; t <= 100_000; t += 5_000) {
      emit('a')
      vi.advanceTimersByTime(5_000)
    }
    vi.advanceTimersByTime(300_000)
    expect(seen.flips.map(([, on]) => on)).toEqual([true, false])
    expect(seen.flips[1][0]).toBeGreaterThanOrEqual(165_000)
    expect(seen.flips[1][0]).toBeLessThanOrEqual(175_000)
    seen.stop()
  })

  it('sessions due a second apart are taken together: no check comes sooner than ten seconds after the last', () => {
    const ids = Array.from({ length: 10 }, (_, i) => 's' + i)
    setSessions(ids)
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    const offs: number[] = []
    const from = Date.now()
    const stop = useActiveStore.subscribe((now, before) => {
      if (now.activeIds.size < before.activeIds.size) offs.push(Date.now() - from)
    })
    ids.forEach((id) => {
      emit(id)
      vi.advanceTimersByTime(1_000)
    })
    vi.advanceTimersByTime(300_000)
    expect(useActiveStore.getState().activeIds.size).toBe(0)
    // Ten sessions due at 65..74 s: one check at 65 s, one ten seconds later.
    expect(offs).toEqual([65_000, 75_000])
    stop()
  })

  it('a session that starts does not push back the check already set', () => {
    setSessions(['a', 'b', 'c'])
    setupActiveListeners()
    opened('a', 'b', 'c')
    emit('a')                            // silent from here
    vi.advanceTimersByTime(56_000)
    emit('b')
    vi.advanceTimersByTime(4_000)
    emit('c')
    vi.advanceTimersByTime(IDLE_AFTER_MS - 60_000)
    expect(['a', 'b', 'c'].map(isWorking)).toEqual([false, true, true])
  })

  it('only re-renders the store when the active SET changes', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    let renders = 0
    const unsub = useActiveStore.subscribe(() => { renders++ })
    for (let i = 0; i < 100; i++) { emit('a'); vi.advanceTimersByTime(100) }
    expect(renders).toBe(1)
    unsub()
  })

  it('reconciles subscriptions: new session subscribed, removed session dropped', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    expect(onDataMock).toHaveBeenCalledWith('a', expect.any(Function))
    setSessions(['a', 'b'])
    expect(onDataMock).toHaveBeenCalledWith('b', expect.any(Function))
    // remove 'a': a late chunk on its (torn-down) channel must not revive it
    setSessions(['b'])
    emit('a')
    expect(isWorking('a')).toBe(false)
  })

  it('a removed session leaves nothing behind: not in the set, and no check pending', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    emit('a')
    expect(vi.getTimerCount()).toBe(1)
    setSessions([])
    expect(isWorking('a')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('setup is idempotent — a second call does not double-subscribe', () => {
    setSessions(['a'])
    setupActiveListeners()
    const first = onDataMock.mock.calls.length
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    expect(onDataMock.mock.calls.length).toBe(first)
  })

  // 2.1.3-beta.43: the hidden tab's look for Claude Code's account question reads this, and adds no listener of its own.
  it('keeps when each watched session last printed, and nothing for one it does not watch or no longer watches', () => {
    setSessions(['a', 'b'])
    expect(lastPrintedAt('a'), 'before the watch').toBeUndefined()
    setupActiveListeners()
    expect(lastPrintedAt('a'), 'from the start of the watch').toBe(START)
    expect(lastPrintedAt('nobody')).toBeUndefined()
    vi.advanceTimersByTime(5_000)
    emit('a', '')
    expect(lastPrintedAt('a'), 'a piece with no text').toBe(START)
    emit('a')
    expect(lastPrintedAt('a')).toBe(START + 5_000)
    expect(lastPrintedAt('b')).toBe(START)
    setSessions(['b'])
    expect(lastPrintedAt('a'), 'the tab closed').toBeUndefined()
    teardownActiveListeners()
    expect(lastPrintedAt('b')).toBeUndefined()
  })

  it('a chunk that holds no text is not output (an SSH tab status tick taken out of the stream)', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    emit('a', '')
    expect(isWorking('a')).toBe(false)
  })

  it('chunks within the activation grace are ignored — a click or a resize redraw never lights the pill (RC8)', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    noteActivityGrace('a')               // focus-report/resize seen at t=0
    emit('a')                            // the TUI's redraw response, t=0: graced
    expect(isWorking('a')).toBe(false)
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('a')                            // past the grace: it starts
    expect(isWorking('a')).toBe(true)
  })

  it('the grace is per-session — another session\'s output still counts', () => {
    setSessions(['a', 'b'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    noteActivityGrace('a')
    emit('a')                            // graced
    emit('b')                            // not graced
    expect(isWorking('a')).toBe(false)
    expect(isWorking('b')).toBe(true)
  })

  it('a session that is removed and comes back is a new tab: it opens again', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    setSessions([])                      // reconcile: sub + stamps dropped
    setSessions(['a'])                   // re-added: fresh subscription
    emit('a')                            // its first output, as a new tab
    expect(isWorking('a')).toBe(false)
  })

  it('the user\'s own typing in an idle session does not start the mark; output after it does', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    noteUserInput('a')
    emit('a')                            // the echo
    expect(isWorking('a')).toBe(false)
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  it('typing in a working session keeps it working, and nothing the user does makes it idle', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    emit('a')                            // t=0: working
    noteUserInput('a')
    expect(isWorking('a')).toBe(true)
    vi.advanceTimersByTime(60_000)
    noteUserInput('a')
    emit('a')                            // t=60s: the echo keeps it
    noteActivityGrace('a')
    expect(isWorking('a')).toBe(true)
    vi.advanceTimersByTime(40_000)       // t=100s: without the echo it would be gone by 75 s
    expect(isWorking('a')).toBe(true)
    vi.advanceTimersByTime(40_000)       // t=140s: 80 s after the last chunk
    expect(isWorking('a')).toBe(false)
  })

  // The grace of a click, a focus change or a resize holds only the START of the mark: a timer redrawn once a minute
  // can fall inside it, and that redraw is all that keeps the card on.
  it('a redraw that falls inside a click\'s grace still counts for a working session', () => {
    setSessions(['a'])
    setupActiveListeners()
    opened(...useSessionStore.getState().sessions.map((x) => x.id))
    const seen = recordFlips('a')
    emit('a')                            // t=0: working
    vi.advanceTimersByTime(59_600)
    noteActivityGrace('a')               // a click, 0.4 s before the minute's redraw
    vi.advanceTimersByTime(400)
    emit('a')                            // t=60s: the redraw, inside the grace
    vi.advanceTimersByTime(59_900)       // t=119.9s
    expect(seen.flips).toEqual([[0, true]])
    seen.stop()
  })
})

// The work the rule costs: checks set, and writes of the store (#860).
describe('activeStore — the count', () => {
  beforeEach(() => {
    ;(window as any).electronAPI = { pty: { onData: onDataMock } }
    dataCallbacks.clear()
    vi.useFakeTimers()
    vi.setSystemTime(START)
    setSessions([])
  })
  afterEach(() => {
    teardownActiveListeners()
    vi.useRealTimers()
  })

  it('no check while no session works; ten printing ten times a second for ten minutes cost at most 60 checks and one write per change', () => {
    const ids = Array.from({ length: 10 }, (_, i) => 's' + i)
    setSessions(ids)
    setupActiveListeners()
    opened(...ids)
    expect(vi.getTimerCount()).toBe(0)

    const timeouts = vi.spyOn(globalThis, 'setTimeout')
    const intervals = vi.spyOn(globalThis, 'setInterval')
    let writes = 0
    const stop = useActiveStore.subscribe(() => { writes++ })
    for (let i = 0; i < 6_000; i++) {
      for (const id of ids) emit(id)
      vi.advanceTimersByTime(100)
    }
    // One write as each of the ten starts, and none after: 60 000 chunks.
    expect(writes).toBe(10)
    expect(intervals).not.toHaveBeenCalled()
    expect(timeouts.mock.calls.length).toBeGreaterThan(0)
    expect(timeouts.mock.calls.length).toBeLessThanOrEqual(60)
    for (const call of timeouts.mock.calls) expect(call[1]).toBeGreaterThanOrEqual(CHECK_EVERY_MS)

    // All stop at once: one more write, and nothing pending.
    vi.advanceTimersByTime(80_000)
    expect(writes).toBe(11)
    expect(vi.getTimerCount()).toBe(0)
    stop()
    timeouts.mockRestore()
    intervals.mockRestore()
  })
})

// The hook events the window already hears (shared/hook-types.ts HookEventSignal).
describe('activeStore — the end of a turn', () => {
  const hookCallbacks = new Set<(e: { sessionId: string; event: string; agentId?: string; ts: number }) => void>()
  const hook = (sessionId: string, event: string, agentId?: string): void => {
    for (const cb of hookCallbacks) cb({ sessionId, event, ...(agentId ? { agentId } : {}), ts: Date.now() })
  }
  /** One tab of each assistant, and one on another machine. The rule reads none of these fields. */
  const TABS = [
    { id: 'cl', provider: 'claude', sessionType: 'local' },
    { id: 'cx', provider: 'codex', sessionType: 'local' },
    { id: 'far', provider: 'codex', sessionType: 'ssh' },
  ]

  beforeEach(() => {
    hookCallbacks.clear()
    ;(window as any).electronAPI = {
      pty: { onData: onDataMock },
      hooks: { onEvent: (cb: any) => { hookCallbacks.add(cb); return () => { hookCallbacks.delete(cb) } } },
    }
    dataCallbacks.clear()
    vi.useFakeTimers()
    vi.setSystemTime(START)
    useSessionStore.setState({ sessions: TABS as any })
    setupActiveListeners()
    opened('cl', 'cx', 'far')
  })
  afterEach(() => {
    teardownActiveListeners()
    vi.useRealTimers()
  })

  it.each([
    ['cl', 'Stop'],
    ['cl', 'StopFailure'],
    ['cx', 'Stop'],
    ['far', 'Stop'],
    // #861: a turn the user stopped is over too.
    ['cl', 'Interrupt'],
    ['cx', 'Interrupt'],
  ])('tab %s: %s makes it idle at once, and the prompt drawn back does not make it working', (id, event) => {
    emit(id)
    expect(isWorking(id)).toBe(true)
    hook(id, event)
    expect(isWorking(id)).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(TURN_END_GRACE_MS - 1)
    emit(id)                             // the prompt, the status line
    expect(isWorking(id)).toBe(false)
    vi.advanceTimersByTime(1)
    emit(id)                             // a turn no event was heard of
    expect(isWorking(id)).toBe(true)
  })

  it('a click right after the end of a turn does not cut its hold short', () => {
    emit('cl')
    hook('cl', 'Stop')
    noteActivityGrace('cl')
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('cl')
    expect(isWorking('cl')).toBe(false)
  })

  it('the end of a turn holds an idle session too: the redraw after it starts nothing', () => {
    hook('cl', 'Stop')
    emit('cl')
    expect(isWorking('cl')).toBe(false)
  })

  it.each(['UserPromptSubmit', 'PreToolUse'])('%s makes it working again at once, inside the hold too', (event) => {
    emit('cl')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(200)
    hook('cl', event)
    expect(isWorking('cl')).toBe(true)
    // It ages out as any other: the event counts as a sign of work.
    vi.advanceTimersByTime(64_000)
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(11_200)
    expect(isWorking('cl')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a tool about to run in a subagent is work: it starts the mark', () => {
    hook('cl', 'PreToolUse', 'agent-1')
    expect(isWorking('cl')).toBe(true)
  })

  it('with sub-flows running, the end of the turn ends nothing', () => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(1000)
    emit('cl')                           // t=1s: the terminal draws on
    vi.advanceTimersByTime(64_500)       // t=65.5s: none of the checks up to the one at 60 s took the end
    expect(isWorking('cl')).toBe(true)
  })

  // A background agent's end wakes the main agent, whose own turn ends before
  // the Watchdog has looked again: the flag is still up at its Stop.
  it.each(['Stop', 'StopFailure'])('%s under a sub-flow flag ends the mark when the flag goes, with no wait for silence', (event) => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    emit('cl')
    hook('cl', event)
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(5_000)
    applyWatchdogSubflows([])
    expect(isWorking('cl')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    emit('cl')                           // the prompt, drawn back
    expect(isWorking('cl')).toBe(false)
  })

  it.each(['UserPromptSubmit', 'PreToolUse'])('%s after such an end: the flag going ends nothing', (event) => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    emit('cl')
    hook('cl', 'Stop')
    hook('cl', event)
    applyWatchdogSubflows([])
    expect(isWorking('cl')).toBe(true)
  })

  it('a tool in a subagent after such an end does not take the end back', () => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    emit('cl')
    hook('cl', 'Stop')
    hook('cl', 'PreToolUse', 'agent-1')
    applyWatchdogSubflows([])
    expect(isWorking('cl')).toBe(false)
  })

  it('the flag going in the middle of a turn ends nothing', () => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    emit('cl')
    applyWatchdogSubflows([])
    expect(isWorking('cl')).toBe(true)
  })

  it('a session that is removed forgets the end it was waiting on', () => {
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    hook('cl', 'Stop')
    useSessionStore.setState({ sessions: TABS.filter((t) => t.id !== 'cl') as any })
    useSessionStore.setState({ sessions: TABS as any })
    hook('cl', 'PreToolUse', 'agent-1')  // work, with no prompt of the main agent
    applyWatchdogSubflows([])
    expect(isWorking('cl')).toBe(true)
  })

  // The order of the repository's Claude Code recording (b32-capture, f13): the
  // agent starts, and the main turn ends 293 ms later, before any scan.
  it('a turn that ends just after it starts an agent does not flip the card', () => {
    const seen = recordFlips('cl')
    hook('cl', 'UserPromptSubmit')
    hook('cl', 'PreToolUse')
    hook('cl', 'SubagentStart', 'a1')
    vi.advanceTimersByTime(293)
    hook('cl', 'Stop')
    vi.advanceTimersByTime(215)
    emit('cl')
    vi.advanceTimersByTime(20_000)
    emit('cl')
    expect(seen.flips).toEqual([[0, true]])
    seen.stop()
  })

  it.each(['SubagentStop', 'Stop', 'StopFailure'])('once the agent has said %s, the next end of the turn ends the mark at once', (event) => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', event, 'a1')
    expect(isWorking('cl')).toBe(true)
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(false)
  })

  it('every agent of the turn counts: one that has ended does not release another', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'SubagentStart', 'a2')
    hook('cl', 'SubagentStop', 'a1')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
  })

  it('an agent holds only its own session', () => {
    emit('cl')
    emit('cx')
    hook('cl', 'SubagentStart', 'a1')
    hook('cx', 'Stop')
    expect(isWorking('cx')).toBe(false)
  })

  // An agent is counted from its start only: a launch may ask for an agent's tool events and for neither its start
  // nor its end, and that agent would stay counted long after it ran.
  it('tools of an agent whose start was not heard hold nothing: the turn\'s end ends the mark at once', () => {
    emit('cx')
    hook('cx', 'PreToolUse', 'agent-1')
    vi.advanceTimersByTime(3_000)
    hook('cx', 'PostToolUse', 'agent-1')
    vi.advanceTimersByTime(5_000)
    hook('cx', 'Stop')
    expect(isWorking('cx')).toBe(false)
  })

  it('a heard agent\'s own events keep it counted past the age of its start', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    vi.advanceTimersByTime(ELEVEN_MINUTES - 1)
    hook('cl', 'PostToolUse', 'a1')
    vi.advanceTimersByTime(ELEVEN_MINUTES - 1)
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
  })

  it('an agent not heard of for eleven minutes is not counted: its end was lost', () => {
    expect(AGENT_LOST_MS).toBe(ELEVEN_MINUTES)
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    vi.advanceTimersByTime(ELEVEN_MINUTES - 1)
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(isWorking('cl')).toBe(false)
  })

  it('a command that uses all of its ten minutes is not taken for a lost end', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    vi.advanceTimersByTime(600_000)     // the longest a command runs by default, with no event of its agent
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
    hook('cl', 'SubagentStop', 'a1')
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(isWorking('cl')).toBe(false)
  })

  it('an agent too old to count takes no other with it: the end of the turn is still held', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')    // silent for the eleven minutes
    vi.advanceTimersByTime(ELEVEN_MINUTES)
    hook('cl', 'SubagentStart', 'a2')    // just heard
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(true)
  })

  // A kept end that no sub-flow flag takes is taken by the one check, once nothing runs behind it.
  it('a kept end is taken within one check of the agent\'s end, not after a minute of silence', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(3_000)
    hook('cl', 'SubagentStop', 'a1')
    emit('cl')                           // the agent's row going is drawn
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(isWorking('cl')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an agent\'s end that wakes the main agent flips nothing: the end is not taken at the agent\'s own', () => {
    const seen = recordFlips('cl')
    hook('cl', 'UserPromptSubmit')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(25_000)
    hook('cl', 'SubagentStop', 'a1')
    vi.advanceTimersByTime(50)
    hook('cl', 'UserPromptSubmit')
    vi.advanceTimersByTime(30_000)
    expect(seen.flips).toEqual([[0, true]])
    seen.stop()
  })

  it('an agent that never says it ended: under redraws the kept end is taken at the check after eleven minutes', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    for (let t = 60_000; t < ELEVEN_MINUTES; t += 60_000) { vi.advanceTimersByTime(60_000); emit('cl') }
    expect(isWorking('cl')).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(isWorking('cl')).toBe(false)
  })

  // A command of an agent can run for minutes with no event: silence in its events is not its end.
  it.each([false, true])('an agent in a three-minute command keeps the card on through a redraw a minute (a second end of the turn at 100 s: %s)', (again) => {
    const seen = recordFlips('cl')
    hook('cl', 'UserPromptSubmit')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(60_000)
    emit('cl')
    vi.advanceTimersByTime(40_000)
    if (again) { hook('cl', 'UserPromptSubmit'); hook('cl', 'Stop') }
    vi.advanceTimersByTime(20_000)
    emit('cl')
    vi.advanceTimersByTime(60_000)
    emit('cl')
    expect(seen.flips).toEqual([[0, true]])
    hook('cl', 'SubagentStop', 'a1')     // nothing wakes
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(isWorking('cl')).toBe(false)
    seen.stop()
  })

  it('an agent whose end was lost: for eleven minutes a turn ends by silence, 65 to 75 s after the last output; then at once', () => {
    const turn = (): void => { hook('cl', 'UserPromptSubmit'); emit('cl'); hook('cl', 'Stop') }
    hook('cl', 'SubagentStart', 'a1')    // its end is never heard
    for (let at = 0; at < ELEVEN_MINUTES; at += 132_000) {
      turn()
      vi.advanceTimersByTime(IDLE_AFTER_MS - 1)
      expect(isWorking('cl')).toBe(true)
      vi.advanceTimersByTime(CHECK_EVERY_MS + 1)
      expect(isWorking('cl')).toBe(false)
      vi.advanceTimersByTime(132_000 - IDLE_AFTER_MS - CHECK_EVERY_MS)
    }
    turn()                               // eleven minutes after the agent was last heard
    expect(isWorking('cl')).toBe(false)
  })

  it('an end kept under a mark that silence then ends goes with it, and ends no later work', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(50_000)
    hook('cl', 'PostToolUse', 'a1')      // the agent is heard; nothing is drawn
    vi.advanceTimersByTime(25_000)
    expect(isWorking('cl')).toBe(false)
    vi.advanceTimersByTime(60_000)
    emit('cl')                           // work no event was heard of
    const seen = recordFlips('cl')       // and it goes on past the agent's eleven minutes
    for (let t = 0; t < ELEVEN_MINUTES; t += 60_000) { vi.advanceTimersByTime(60_000); emit('cl') }
    expect(seen.flips).toEqual([])
    seen.stop()
  })

  it('an end heard for a card that is not working is not kept', () => {
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    vi.advanceTimersByTime(IDLE_AFTER_MS)
    emit('cl')
    const seen = recordFlips('cl')       // work that goes on past the agent's eleven minutes
    for (let t = 0; t < ELEVEN_MINUTES; t += 60_000) { vi.advanceTimersByTime(60_000); emit('cl') }
    expect(seen.flips).toEqual([])
    seen.stop()
  })

  it('the flag going after such an end takes it, and forgets the agents under it', () => {
    emit('cl')
    hook('cl', 'SubagentStart', 'a1')
    hook('cl', 'Stop')
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    applyWatchdogSubflows([])            // no SubagentStop was heard
    expect(isWorking('cl')).toBe(false)
    vi.advanceTimersByTime(TURN_END_GRACE_MS)
    emit('cl')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(false)
  })

  // An agent can start after the Watchdog read the screen: the flag going must not forget it.
  it('an agent heard just before the flag goes outlives it: no flip, and its own end is followed by the check', () => {
    emit('cl')
    const seen = recordFlips('cl')
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    hook('cl', 'Stop')
    vi.advanceTimersByTime(20_000)
    hook('cl', 'SubagentStart', 'a2')
    vi.advanceTimersByTime(1_000)
    applyWatchdogSubflows([])
    hook('cl', 'PreToolUse', 'a2')
    expect(seen.flips).toEqual([])
    hook('cl', 'SubagentStop', 'a2')
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(isWorking('cl')).toBe(false)
    seen.stop()
  })

  it('the card a flag alone held stays on for such an agent, with no flip', () => {
    const cardOn = (): boolean => useActiveStore.getState().activeIds.has('cl') || useActiveStore.getState().subflowIds.has('cl')
    emit('cl')
    applyWatchdogSubflows([{ sessionId: 'cl', hasSubflows: true }])
    hook('cl', 'Stop')
    vi.advanceTimersByTime(100_000)      // quiet past the silence window: the flag alone holds the card
    expect(isWorking('cl')).toBe(false)
    hook('cl', 'SubagentStart', 'a2')
    let off = 0
    const stop = useActiveStore.subscribe(() => { if (!cardOn()) off++ })
    applyWatchdogSubflows([])
    expect(off).toBe(0)
    expect(cardOn()).toBe(true)
    hook('cl', 'SubagentStop', 'a2')
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(cardOn()).toBe(false)
    stop()
  })

  it('a session that is removed forgets its agents', () => {
    hook('cl', 'SubagentStart', 'a1')
    useSessionStore.setState({ sessions: TABS.filter((t) => t.id !== 'cl') as any })
    useSessionStore.setState({ sessions: TABS as any })
    hook('cl', 'PreToolUse')
    hook('cl', 'Stop')
    expect(isWorking('cl')).toBe(false)
  })

  it.each(['Stop', 'StopFailure'])('a subagent\'s %s is not the turn\'s end', (event) => {
    emit('cl')
    hook('cl', event, 'agent-1')
    expect(isWorking('cl')).toBe(true)
  })

  it.each(['SessionStart', 'PostToolUse', 'PermissionRequest', 'Notification', 'SubagentStart', 'SubagentStop'])('%s neither starts nor ends the mark', (event) => {
    hook('cl', event)
    expect(isWorking('cl')).toBe(false)
    emit('cl')
    hook('cl', event)
    expect(isWorking('cl')).toBe(true)
  })

  it('an event of a session the window does not hold changes nothing and leaves nothing behind', () => {
    hook('gone', 'PreToolUse')
    expect(useActiveStore.getState().activeIds.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('teardown stops listening to the hook events', () => {
    expect(hookCallbacks.size).toBe(1)
    teardownActiveListeners()
    expect(hookCallbacks.size).toBe(0)
  })
})

// A tab that starts, is restored or attaches again draws its screen; nobody has
// asked it anything (#860). The link's own store says where a tab stands.
describe('activeStore — a tab that is opening', () => {
  const hookCallbacks = new Set<(e: { sessionId: string; event: string; agentId?: string; ts: number }) => void>()
  const hook = (sessionId: string, event: string, agentId?: string): void => {
    for (const cb of hookCallbacks) cb({ sessionId, event, ...(agentId ? { agentId } : {}), ts: Date.now() })
  }
  const link = (id: string, state: 'attaching' | 'restarting' | 'off' | null): void => useTabLinkStore.getState().set(id, state)
  /** Ten restored tabs: both assistants, here and on another machine. The rule reads none of these fields. */
  const TEN = Array.from({ length: 10 }, (_, i) => ({ id: 's' + i, provider: i % 2 ? 'codex' : 'claude', sessionType: i % 3 ? 'local' : 'ssh' }))
  const IDS = TEN.map((t) => t.id)

  beforeEach(() => {
    hookCallbacks.clear()
    ;(window as any).electronAPI = {
      pty: { onData: onDataMock },
      hooks: { onEvent: (cb: any) => { hookCallbacks.add(cb); return () => { hookCallbacks.delete(cb) } } },
    }
    dataCallbacks.clear()
    vi.useFakeTimers()
    vi.setSystemTime(START)
    useSessionStore.setState({ sessions: TEN as any })
    setupActiveListeners()
  })
  afterEach(() => {
    teardownActiveListeners()
    for (const id of IDS) link(id, null)
    useTabLinkStore.setState({ links: {}, nothing: {} })
    vi.useRealTimers()
  })

  it('the wait is ten seconds', () => {
    expect(OPENING_GRACE_MS).toBe(10_000)
  })

  it('ten restored tabs drawing their replay: none reads working', () => {
    for (const id of IDS) link(id, 'attaching')
    for (const id of IDS) { emit(id); emit(id); emit(id) }   // the replay
    for (const id of IDS) link(id, null)
    vi.advanceTimersByTime(500)
    for (const id of IDS) emit(id)                           // the repaint after it
    expect(useActiveStore.getState().activeIds.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the first output of a tab opens it: what follows within the wait starts nothing', () => {
    emit('s0')
    expect(isWorking('s0')).toBe(false)
    vi.advanceTimersByTime(OPENING_GRACE_MS - 1)
    emit('s0')
    expect(isWorking('s0')).toBe(false)
    vi.advanceTimersByTime(1)
    emit('s0')                                               // output that goes on starts it
    expect(isWorking('s0')).toBe(true)
  })

  // A tab's first bytes can fall inside the second a click or a resize holds off: they open it all the same.
  it('a first output inside a resize grace opens the tab: its first real output later starts the mark at once', () => {
    noteActivityGrace('s0')
    emit('s0')
    expect(isWorking('s0')).toBe(false)
    vi.advanceTimersByTime(300_000)
    emit('s0')
    expect(isWorking('s0')).toBe(true)
  })

  it('while the start has not come back, each output puts the wait off', () => {
    noteStartIssued('s1', 1)
    emit('s1')                                               // the terminal's own first bytes
    vi.advanceTimersByTime(20_000)
    emit('s1')                                               // a password asked for, still starting
    noteStartAnswered('s1', 1, true)
    vi.advanceTimersByTime(2_000)
    emit('s1')                                               // the banner
    expect(isWorking('s1')).toBe(false)
    vi.advanceTimersByTime(OPENING_GRACE_MS)
    emit('s1')
    expect(isWorking('s1')).toBe(true)
  })

  it('a restarted start that draws nothing for a while still opens before it counts', () => {
    opened('s2')
    link('s2', 'restarting')
    noteStartIssued('s2', 2)
    emit('s2')
    noteStartAnswered('s2', 2, true)
    emit('s2')
    link('s2', null)
    vi.advanceTimersByTime(3_000)
    emit('s2')
    expect(isWorking('s2')).toBe(false)
  })

  it('an idle tab that attaches again draws its replay without reading working', () => {
    opened('s0')
    link('s0', 'attaching')
    emit('s0')
    link('s0', null)
    vi.advanceTimersByTime(1_000)
    emit('s0')                                               // the repaint after it
    expect(isWorking('s0')).toBe(false)
  })

  // Reconnect on a tab that reads Disconnected: the link can clear before what was missed is drawn (this computer's
  // helper says up at the attach's answer; another machine's tab goes from off straight to none).
  it.each([
    ['off, attaching, then none', ['off', 'attaching', null] as const],
    ['off, then none', ['off', null] as const],
  ])('an idle tab reconnected (%s) draws what it missed without reading working', (_order, states) => {
    opened('s0')
    for (const state of states) link('s0', state)
    vi.advanceTimersByTime(200)
    emit('s0')                                               // the replay, after the link cleared
    vi.advanceTimersByTime(OPENING_GRACE_MS - 201)
    emit('s0')
    expect(isWorking('s0')).toBe(false)
    vi.advanceTimersByTime(1)
    emit('s0')                                               // output that goes on starts it
    expect(isWorking('s0')).toBe(true)
  })

  it('one tab\'s reconnect holds no other tab\'s mark', () => {
    opened('s0', 's1')
    link('s1', 'off')
    link('s1', null)
    emit('s0')
    expect(isWorking('s0')).toBe(true)
  })

  it('a reconnect takes nothing from a working tab, and a turn\'s event starts an idle one at once', () => {
    opened('s0', 's1')
    emit('s0')
    for (const id of ['s0', 's1']) { link(id, 'off'); link(id, null) }
    emit('s0')
    expect(isWorking('s0')).toBe(true)
    hook('s1', 'UserPromptSubmit')
    expect(isWorking('s1')).toBe(true)
  })

  it('what a restarting tab draws late, before its start is issued, puts the wait off too', () => {
    opened('s2')
    link('s2', 'restarting')
    emit('s2')                                               // the ended run's last bytes
    vi.advanceTimersByTime(20_000)                           // a question before the start
    emit('s2')
    link('s2', null)
    vi.advanceTimersByTime(1_000)
    emit('s2')
    expect(isWorking('s2')).toBe(false)
  })

  it.each(['UserPromptSubmit', 'PreToolUse'])('a kept tab whose turn still runs is working at its next %s', (event) => {
    link('s0', 'attaching')
    emit('s0')
    hook('s0', event)
    expect(isWorking('s0')).toBe(true)
  })

  it('or at its next output after the wait, when no event is heard', () => {
    link('s0', 'attaching')
    emit('s0')
    link('s0', null)
    vi.advanceTimersByTime(OPENING_GRACE_MS)
    emit('s0')
    expect(isWorking('s0')).toBe(true)
  })

  it('a working tab that loses its link and attaches again stays working, with no flip', () => {
    opened('s0')
    const seen = recordFlips('s0')
    emit('s0')
    vi.advanceTimersByTime(30_000)
    link('s0', 'attaching')
    emit('s0')                                               // the replay
    link('s0', null)
    vi.advanceTimersByTime(60_000)
    emit('s0')
    vi.advanceTimersByTime(60_000)
    expect(seen.flips).toEqual([[0, true]])
    seen.stop()
  })

  it('a restart ends the run and its mark, and what the new run draws as it opens starts nothing', () => {
    opened('s0')
    emit('s0')
    expect(isWorking('s0')).toBe(true)
    link('s0', 'restarting')
    expect(isWorking('s0')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    emit('s0')
    link('s0', null)
    vi.advanceTimersByTime(1_000)
    emit('s0')
    expect(isWorking('s0')).toBe(false)
    vi.advanceTimersByTime(OPENING_GRACE_MS)
    emit('s0')
    expect(isWorking('s0')).toBe(true)
  })

  it('a restart forgets the agents of the run it ended', () => {
    opened('s0')
    emit('s0')
    hook('s0', 'SubagentStart', 'a1')
    link('s0', 'restarting')
    link('s0', null)
    hook('s0', 'UserPromptSubmit')
    hook('s0', 'Stop')
    expect(isWorking('s0')).toBe(false)
  })

  it('a tab made working by an event before it printed is past its opening', () => {
    hook('s0', 'UserPromptSubmit')
    hook('s0', 'Stop')
    vi.advanceTimersByTime(TURN_END_GRACE_MS)
    emit('s0')
    expect(isWorking('s0')).toBe(true)
  })
})

// The keys the user sends reach the store from each place that sends them.
describe('activeStore — where the user\'s own keys are sent', () => {
  const write = vi.fn()
  beforeEach(() => {
    ;(window as any).electronAPI = { pty: { onData: onDataMock, write } }
    dataCallbacks.clear()
    write.mockClear()
    vi.useFakeTimers()
    vi.setSystemTime(START)
    setSessions(['a'])
    setupActiveListeners()
    opened('a')
  })
  afterEach(() => {
    teardownActiveListeners()
    vi.useRealTimers()
  })

  it('a line a command button or a slash command types in does not start the mark by its echo', () => {
    writeSessionInput('a', '/model\r')
    expect(write).toHaveBeenCalledWith('a', '/model\r')
    emit('a')
    expect(isWorking('a')).toBe(false)
  })

  // Main types a picture in for the user (its paste key, then the CLI's
  // placeholder), and that echo can come before its answer.
  const asks: Array<[string, () => Promise<unknown>]> = [
    ['a paste key', () => reportImagePaste('a', 'image', true)],
    ['Snap', () => reportSnapPaste('a', 'tokentoken', 'window')],
  ]

  it.each(asks)('a picture pasted with %s is the user\'s input, from the request until a moment after the answer', async (_name, ask) => {
    let answer: (r: unknown) => void = () => {}
    ;(window as any).electronAPI.paste = { imageKey: () => new Promise((r) => { answer = r }) }
    const done = ask()
    vi.advanceTimersByTime(4_000)
    emit('a')                            // the echo, before main answers
    expect(isWorking('a')).toBe(false)
    answer({ outcome: 'pasted' })
    await done
    emit('a')                            // and the one after it
    expect(isWorking('a')).toBe(false)
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  // Pasting a picture and typing on at once is the usual way to use it; to another machine the picture can take seconds.
  it.each(asks)('a key typed while a picture from %s is on its way does not cut its hold; main\'s answer still does', async (_name, ask) => {
    let answer: (r: unknown) => void = () => {}
    ;(window as any).electronAPI.paste = { imageKey: () => new Promise((r) => { answer = r }) }
    const done = ask()
    vi.advanceTimersByTime(1_000)
    noteUserInput('a')                   // typing on
    vi.advanceTimersByTime(3_000)
    emit('a')                            // the picture's echo
    expect(isWorking('a')).toBe(false)
    answer({ outcome: 'pasted' })
    await done
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  it.each(asks)('a picture pasted with %s that main could not be asked for holds nothing past a moment', async (_name, ask) => {
    ;(window as any).electronAPI.paste = { imageKey: () => Promise.reject(new Error('gone')) }
    await ask()
    vi.advanceTimersByTime(ACTIVITY_GRACE_MS)
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  // TerminalView is not mounted here; its two senders are read from its source.
  it('the terminal notes its keys, pastes and mouse reports, and the wheel over a remote tmux, as the user\'s input', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/TerminalView.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/if \(data === '\\x1b\[I' \|\| data === '\\x1b\[O'\) noteActivityGrace\(sessionId\)\n\s*else noteUserInput\(sessionId\)\n/)
    expect(src).toMatch(/createTmuxWheelScroll\(\(data\) => \{\n\s*noteUserInput\(sessionId\)\n\s*window\.electronAPI\.pty\.write\(sessionId, data\)\n/)
  })
})

describe('SessionRow — the sweep, precedence and Claude-only gate', () => {
  let container: HTMLDivElement
  let root: Root

  function makeSession(over: Partial<Session> = {}): Session {
    return {
      id: 's1', label: 'API Refactor', workingDirectory: '/x', model: 'opus',
      color: '#89b4fa', status: 'working', createdAt: 0, sessionType: 'local',
      contextPercent: 47, ...over,
    } as Session
  }
  const baseProps = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const fill = () => container.querySelector('[data-testid="context-meter-fill"]') as HTMLElement | null
  const wbadge = () => container.querySelector('[data-testid="working-badge"]')

  beforeEach(() => {
    useActiveStore.setState({ activeIds: new Set() })
    useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  const render = (session: Session, props: any = {}) =>
    act(() => { root.render(createElement(SessionRow, { session, ...baseProps, ...props })) })

  // #555 (plan 2.1.3-beta.32 D12): working is a still state. The pill shows
  // and holds; the context bar no longer sweeps, so the fill carries no mark
  // for it (motion-census.test.ts holds the stylesheet).
  it('a moving Claude session gets the working pill, and the bar no sweep', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    render(makeSession())
    expect(fill()?.className).not.toContain('meter-active')
    expect(fill()?.hasAttribute('data-active')).toBe(false)
    expect(wbadge()).not.toBeNull()
  })

  it('no sweep and no pill when the session is not moving', () => {
    render(makeSession())
    expect(fill()?.className).not.toContain('meter-active')
    expect(wbadge()).toBeNull()
  })

  it('ATTENTION suppresses the sweep and the pill', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    render(makeSession(), { needsAttention: true })
    expect(fill()?.className).not.toContain('meter-active')
    expect(wbadge()).toBeNull()
  })

  it('SLEEP suppresses the sweep and the pill (mutual exclusion; moon shows instead)', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    useSleepStore.setState({ silentSince: { s1: Date.now() - 130_000 } })
    render(makeSession())
    expect(fill()?.className).not.toContain('meter-active')
    expect(wbadge()).toBeNull()
    expect(container.querySelector('[data-testid="moon-badge"]')).not.toBeNull()
  })

  // P3.10 (row 46): a Codex session gets the pill as Claude's does (fed from
  // its PTY output, the same source); a shell never does. No sweep (#555).
  it('agent sessions: a codex session gets the pill, which names Codex, and no sweep', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    render(makeSession({ provider: 'codex' }))
    expect(fill()).not.toBeNull()
    expect(fill()?.className).not.toContain('meter-active')
    expect(wbadge()).not.toBeNull()
    expect(wbadge()?.getAttribute('title')).toMatch(/^Codex is working/)
  })

  it('a moving shell session never gets the pill (no meter row either)', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    render(makeSession({ shellOnly: true }))
    expect(wbadge()).toBeNull()
    expect(fill()).toBeNull()
  })
})
