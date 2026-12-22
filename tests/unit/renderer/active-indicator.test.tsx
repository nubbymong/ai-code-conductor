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
 *  - A click, a focus change and a resize are not work; the user's own keys are
 *    not work either: their echo does not START the mark, and takes nothing
 *    from a session already working.
 *  - One check for the session due next, never sooner than CHECK_EVERY_MS after
 *    the last, and none while no session is working.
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
  useActiveStore, setupActiveListeners, teardownActiveListeners, noteActivityGrace, noteUserInput,
  IDLE_AFTER_MS, CHECK_EVERY_MS, ACTIVITY_GRACE_MS,
} = await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { writeSessionInput } = await import('../../../src/renderer/components/terminal/tmuxWheelScroll')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function emit(sessionId: string, data = 'x'): void {
  for (const cb of dataCallbacks.get(sessionId) ?? []) cb(data)
}
function setSessions(ids: string[]): void {
  useSessionStore.setState({ sessions: ids.map((id) => ({ id })) as any })
}
const isWorking = (id: string): boolean => useActiveStore.getState().activeIds.has(id)

/** Each time the session's working mark turned on or off, with the clock's time. */
function recordFlips(id: string): { flips: Array<[number, boolean]>; stop: () => void } {
  const flips: Array<[number, boolean]> = []
  const stop = useActiveStore.subscribe((now, before) => {
    if (now.activeIds.has(id) !== before.activeIds.has(id)) flips.push([Date.now(), now.activeIds.has(id)])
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
    vi.setSystemTime(0)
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
    emit('a')
    expect(isWorking('a')).toBe(true)
  })

  it.each([30_000, 60_000])('output every %i ms for ten minutes never leaves working', (every) => {
    setSessions(['a'])
    setupActiveListeners()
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
    const offs: number[] = []
    const stop = useActiveStore.subscribe((now, before) => {
      if (now.activeIds.size < before.activeIds.size) offs.push(Date.now())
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

  it('only re-renders the store when the active SET changes', () => {
    setSessions(['a'])
    setupActiveListeners()
    let renders = 0
    const unsub = useActiveStore.subscribe(() => { renders++ })
    for (let i = 0; i < 100; i++) { emit('a'); vi.advanceTimersByTime(100) }
    expect(renders).toBe(1)
    unsub()
  })

  it('reconciles subscriptions: new session subscribed, removed session dropped', () => {
    setSessions(['a'])
    setupActiveListeners()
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
    expect(onDataMock.mock.calls.length).toBe(first)
  })

  it('a chunk that holds no text is not output (an SSH tab status tick taken out of the stream)', () => {
    setSessions(['a'])
    setupActiveListeners()
    emit('a', '')
    expect(isWorking('a')).toBe(false)
  })

  it('chunks within the activation grace are ignored — a click or a resize redraw never lights the pill (RC8)', () => {
    setSessions(['a'])
    setupActiveListeners()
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
    noteActivityGrace('a')
    emit('a')                            // graced
    emit('b')                            // not graced
    expect(isWorking('a')).toBe(false)
    expect(isWorking('b')).toBe(true)
  })

  it('a removed session drops its grace stamp with its subscription', () => {
    setSessions(['a'])
    setupActiveListeners()
    noteActivityGrace('a')
    setSessions([])                      // reconcile: sub + stamps dropped
    setSessions(['a'])                   // re-added: fresh subscription
    emit('a')                            // no stale grace: stamps immediately
    expect(isWorking('a')).toBe(true)
  })

  it('the user\'s own typing in an idle session does not start the mark; output after it does', () => {
    setSessions(['a'])
    setupActiveListeners()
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
})

// The keys the user sends reach the store from each place that sends them.
describe('activeStore — where the user\'s own keys are sent', () => {
  const write = vi.fn()
  beforeEach(() => {
    ;(window as any).electronAPI = { pty: { onData: onDataMock, write } }
    dataCallbacks.clear()
    write.mockClear()
    vi.useFakeTimers()
    vi.setSystemTime(0)
    setSessions(['a'])
    setupActiveListeners()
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
