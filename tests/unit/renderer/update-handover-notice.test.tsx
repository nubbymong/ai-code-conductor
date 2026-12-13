// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): the restore notice after an app update the
 * user chose Keep running for (lib/update-handover.ts,
 * components/UpdateHandoverNotice.tsx), the report RestoreAfterUpdate makes
 * once the restore landed, and Start the rest (terminal/coveredPane.ts
 * useStartNowStore, App.tsx).
 *
 * Frame (b): how many tabs are back, how many kept running, the SSH tabs that
 * wait for a click (each with Go to it and why), the terminals and sessions
 * that start when opened; Dismiss and Start the rest. Frame (c): the sessions
 * that stopped because their helper ended while the app was closed, each
 * restarting with its conversation, then the same lines. Nothing is shown
 * when every tab came back running. The words are states (#565).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React, { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HandoverOutcome } from '../../../src/shared/update-handover'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}) }

const { HANDOVER_WORDS, HANDOVER_REASON_WORDS, handoverNotice, handoverTabsOf, reportUpdateHandover, useHandoverNoticeStore } = await import('../../../src/renderer/lib/update-handover')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useStartNowStore, useTerminalSizeWaitStore, tabStartsNow, TAB_STARTS_NOW_STYLE } = await import('../../../src/renderer/components/terminal/coveredPane')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const UpdateHandoverNotice = (await import('../../../src/renderer/components/UpdateHandoverNotice')).default
const RestoreAfterUpdate = (await import('../../../src/renderer/components/RestoreAfterUpdate')).default

type S = Parameters<typeof handoverNotice>[1][number]
const tab = (id: string, over: Partial<S> = {}): S => ({ id, label: id, sessionType: 'local', ...over } as S)
const sshTab = (id: string, over: Partial<S> = {}): S => tab(id, { sessionType: 'ssh', configId: 'cfg1', ...over })

/** Frame (b) as the mockup draws it, in small: kept, two SSH tabs waiting, terminals, a session to resume. */
const SESSIONS: S[] = [
  tab('k1'), tab('k2'), sshTab('r1'),
  sshTab('s1', { customName: 'nightly-sync' }), sshTab('s2', { label: 'edge-box' }),
  tab('t1', { shellOnly: true }), sshTab('t2', { shellOnly: true }),
  tab('m1'),
]
const OUTCOMES: HandoverOutcome[] = [
  { id: 'k1', outcome: 'kept' }, { id: 'k2', outcome: 'kept' }, { id: 'r1', outcome: 'reattach' },
  { id: 's1', outcome: 'sshWaits', reason: 'machineNotAdded' }, { id: 's2', outcome: 'sshWaits', reason: 'passwordSignIn' },
  { id: 't1', outcome: 'terminal' }, { id: 't2', outcome: 'terminal' },
  { id: 'm1', outcome: 'resume' },
]

describe('the tabs main is asked about (handoverTabsOf)', () => {
  it('every restored tab with where it runs, whether Terminal only, its config, provider and mark; not one that started nothing, a transient one or the Ask Conductor tab', () => {
    expect(handoverTabsOf([
      tab('a', { provider: 'claude' }),
      sshTab('b', { remoteVia: 'helper', provider: 'claude' }),
      sshTab('c', { shellOnly: true }),
      tab('local-helper', { remoteVia: 'helper' }),
      tab('n', { neverStarted: true }),
      tab('x', { transient: true }),
      tab('q', { kind: 'ask' }),
    ])).toEqual([
      { id: 'a', where: 'local', terminal: false, provider: 'claude' },
      { id: 'b', where: 'ssh', terminal: false, configId: 'cfg1', provider: 'claude', marked: true },
      { id: 'c', where: 'ssh', terminal: true, configId: 'cfg1' },
      { id: 'local-helper', where: 'local', terminal: false },
    ])
  })
})

describe('the notice (handoverNotice)', () => {
  it('frame (b): tabs back, kept running, SSH tabs waiting with Go to and why, terminals and sessions on open; Start the rest names every one waiting', () => {
    const n = handoverNotice(OUTCOMES, SESSIONS)!
    expect(n).toEqual({
      tone: 'info',
      title: '8 tabs back',
      stopped: [],
      kept: 3,
      ssh: [{ id: 's1', name: 'nightly-sync', state: 'Machine not added' }, { id: 's2', name: 'edge-box', state: 'Password sign-in' }],
      terminals: 2,
      resume: 1,
      rest: ['s1', 's2', 't1', 't2', 'm1'],
    })
  })

  it('frame (c): the sessions that stopped in the update first, each restarting with its conversation, then the same lines', () => {
    const n = handoverNotice([...OUTCOMES, { id: 'x1', outcome: 'stopped' }, { id: 'x2', outcome: 'stopped' }], [...SESSIONS, tab('x1', { customName: 'docs-site' }), tab('x2')])!
    expect(n.tone).toBe('warning')
    expect(n.title).toBe('2 sessions stopped in update')
    expect(n.reason).toBe('Helper ended while app closed')
    expect(n.stopped).toEqual([{ id: 'x1', name: 'docs-site', state: 'Restarts with conversation' }, { id: 'x2', name: 'x2', state: 'Restarts with conversation' }])
    expect(n.kept).toBe(3)
    expect(n.ssh).toHaveLength(2)
    expect(n.terminals).toBe(2)
    expect(n.rest).toEqual(['s1', 's2', 't1', 't2', 'm1', 'x1', 'x2'])
  })

  // 2.1.3-beta.38 fix round 2 (recheck MINOR): a session the start ended by
  // its own rule (agent sessions no longer through the helper, or held with
  // no record) is said stopped with its own reason, Not kept, never the
  // helper's end; beside one whose helper ended, each reason once. Red
  // before: every stop read 'Helper ended while app closed'.
  it('a stop the start made by its own rule reads Not kept; beside a stop whose helper ended, each reason once', () => {
    const own = handoverNotice([{ id: 'x1', outcome: 'stopped', reason: 'notKept' }], [tab('x1')], new Set(), true)!
    expect(own.tone).toBe('warning')
    expect(own.title).toBe('1 session stopped')
    expect(own.reason).toBe('Not kept')
    expect(own.stopped).toEqual([{ id: 'x1', name: 'x1', state: 'Restarts with conversation' }])
    const both = handoverNotice(
      [{ id: 'x1', outcome: 'stopped', reason: 'notKept' }, { id: 'x2', outcome: 'stopped' }, { id: 'x3', outcome: 'stopped' }],
      [tab('x1'), tab('x2'), tab('x3')], new Set(), true,
    )!
    expect(both.title).toBe('3 sessions stopped')
    expect(both.reason).toBe('Not kept · Helper ended while app closed')
  })

  it('nothing when every tab came back running (kept, or re-attached)', () => {
    expect(handoverNotice([{ id: 'k1', outcome: 'kept' }, { id: 'r1', outcome: 'reattach' }], SESSIONS)).toBeNull()
    expect(handoverNotice([], SESSIONS)).toBeNull()
  })

  it('a tab closed since is left out', () => {
    expect(handoverNotice([{ id: 'gone', outcome: 'terminal' }, { id: 'k1', outcome: 'kept' }], SESSIONS)).toBeNull()
    expect(handoverNotice(OUTCOMES, SESSIONS.filter((s) => s.id !== 's2'))!.ssh.map((r) => r.id)).toEqual(['s1'])
  })

  it('a re-attached SSH tab whose session the restore\'s probe found gone waits for a click with Session ended', () => {
    const n = handoverNotice([{ id: 'r1', outcome: 'reattach' }], [sshTab('r1', { sshRemoteReattachGone: true })])!
    expect(n.title).toBe('1 tab back')
    expect(n.ssh).toEqual([{ id: 'r1', name: 'r1', state: 'Session ended' }])
    expect(n.kept).toBe(0)
  })

  it('a tab whose machine no longer holds its session (main\'s answer, a holder that ended while the app was closed) waits for a click with Session ended', () => {
    const n = handoverNotice([{ id: 'k1', outcome: 'kept' }, { id: 'r2', outcome: 'sshWaits', reason: 'sessionEnded' }], [tab('k1'), sshTab('r2', { customName: 'edge-box', remoteVia: 'helper' })])!
    expect(n.title).toBe('2 tabs back')
    expect(n.kept).toBe(1)
    expect(n.ssh).toEqual([{ id: 'r2', name: 'edge-box', state: 'Session ended' }])
    expect(n.rest).toEqual(['r2'])
  })

  it('a tab started by the time main answered (the one on screen) is back, and starts on no open; one that stopped is still said', () => {
    const started = new Set(['s1', 't1', 'm1', 'x1'])
    const n = handoverNotice([...OUTCOMES, { id: 'x1', outcome: 'stopped' }], [...SESSIONS, tab('x1')], started)!
    expect(n.ssh.map((r) => r.id)).toEqual(['s2'])
    expect(n.terminals).toBe(1)
    expect(n.resume).toBe(0)
    expect(n.stopped.map((r) => r.id)).toEqual(['x1'])
    expect(n.rest).toEqual(['s2', 't2'])
    // Only that: nothing to say but the stop.
    const only = handoverNotice([{ id: 'x1', outcome: 'stopped' }, { id: 'm1', outcome: 'resume' }], [tab('x1'), tab('m1')], new Set(['x1', 'm1']))!
    expect(only.rest).toEqual([])
    expect(only.stopped).toHaveLength(1)
    expect(handoverNotice([{ id: 'm1', outcome: 'resume' }], [tab('m1')], new Set(['m1']))).toBeNull()
  })

  it('every reason has its words; the words are states, one and many', () => {
    for (const w of Object.values(HANDOVER_REASON_WORDS)) {
      expect(w.length).toBeGreaterThan(0)
      expect(w).not.toMatch(/[.:]$/)
    }
    expect([HANDOVER_WORDS.back(1), HANDOVER_WORDS.back(3)]).toEqual(['1 tab back', '3 tabs back'])
    expect([HANDOVER_WORDS.stopped(1), HANDOVER_WORDS.stopped(2)]).toEqual(['1 session stopped in update', '2 sessions stopped in update'])
    expect([HANDOVER_WORDS.ssh(1), HANDOVER_WORDS.ssh(2)]).toEqual(['1 SSH tab waits for a click', '2 SSH tabs wait for a click'])
    expect([HANDOVER_WORDS.terminals(1), HANDOVER_WORDS.terminals(3)]).toEqual(['1 terminal starts on open', '3 terminals start on open'])
    expect([HANDOVER_WORDS.resume(1), HANDOVER_WORDS.resume(2)]).toEqual(['1 session resumes on open', '2 sessions resume on open'])
    expect(HANDOVER_WORDS.kept(8)).toBe('8 kept running')
    expect(HANDOVER_WORDS.goTo('edge-box')).toBe('Go to edge-box')
    expect([HANDOVER_WORDS.dismiss, HANDOVER_WORDS.startRest]).toEqual(['Dismiss', 'Start the rest'])
  })
})

describe('the notice on screen (UpdateHandoverNotice)', () => {
  let container: HTMLDivElement
  let root: Root
  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const draw = () => act(() => { root.render(<UpdateHandoverNotice />) })

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    useSessionStore.setState({ sessions: SESSIONS as never, activeSessionId: 'k1' })
    useHandoverNoticeStore.setState({ report: null })
    useStartNowStore.setState({ ids: {} })
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    for (const s of SESSIONS) clearSpawned(s.id)
  })

  it('nothing with no report, or when every tab came back running', () => {
    draw()
    expect(container.innerHTML).toBe('')
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'k1', outcome: 'kept' }], started: new Set() }))
    draw()
    expect(container.innerHTML).toBe('')
  })

  it('frame (b): the title, each line and each SSH tab with Go to it; announced politely', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    const notice = q('update-handover-notice')!
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.dataset.tone).toBe('info')
    expect(q('update-handover-title')!.textContent).toBe('8 tabs back')
    expect(q('update-handover-kept')!.textContent).toBe('3 kept running')
    expect(q('update-handover-ssh-line')!.textContent).toBe('2 SSH tabs wait for a click')
    expect(q('update-handover-ssh')!.textContent).toBe('nightly-syncMachine not addededge-boxPassword sign-in')
    expect(q('update-handover-go-s1')!.getAttribute('title')).toBe('Go to nightly-sync')
    expect(q('update-handover-terminals')!.textContent).toBe('2 terminals start on open')
    expect(q('update-handover-resume')!.textContent).toBe('1 session resumes on open')
    expect(q('update-handover-stopped')).toBeNull()
    expect(q('update-handover-dismiss')!.textContent).toBe('Dismiss')
    expect(q('update-handover-start-rest')!.textContent).toBe('Start the rest')
    // It takes no focus.
    expect(notice.contains(document.activeElement)).toBe(false)
  })

  it('frame (c): the warning tone, the stopped sessions with Go to each, and the reason', () => {
    useSessionStore.setState({ sessions: [...SESSIONS, tab('x1', { customName: 'docs-site' })] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [...OUTCOMES, { id: 'x1', outcome: 'stopped' }], started: new Set() }))
    draw()
    expect(q('update-handover-notice')!.dataset.tone).toBe('warning')
    expect(q('update-handover-title')!.textContent).toBe('1 session stopped in update')
    expect(q('update-handover-reason')!.textContent).toBe('Helper ended while app closed')
    expect(q('update-handover-stopped')!.textContent).toBe('docs-siteRestarts with conversation')
    expect(q('update-handover-go-x1')).not.toBeNull()
    expect(q('update-handover-kept')!.textContent).toBe('3 kept running')
  })

  it('Go to shows that tab; the notice stays', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    act(() => q('update-handover-go-s2')!.click())
    expect(useSessionStore.getState().activeSessionId).toBe('s2')
    expect(q('update-handover-notice')).not.toBeNull()
  })

  it('a tab that starts after main answered (Go to, the tab bar) drops out of the lines that say it waits, at once; Start the rest starts only what still waits', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    expect(q('update-handover-ssh-line')!.textContent).toBe('2 SSH tabs wait for a click')
    act(() => q('update-handover-go-s1')!.click())
    // Its tab is shown and starts (TerminalView marks the start), as the one a click on the tab bar opens.
    act(() => { markSpawned('s1'); markSpawned('t1') })
    expect(q('update-handover-go-s1')).toBeNull()
    expect(q('update-handover-go-s2')).not.toBeNull()
    expect(q('update-handover-ssh-line')!.textContent).toBe('1 SSH tab waits for a click')
    expect(q('update-handover-terminals')!.textContent).toBe('1 terminal starts on open')
    expect(q('update-handover-resume')!.textContent).toBe('1 session resumes on open')
    expect(q('update-handover-kept')!.textContent).toBe('3 kept running')
    act(() => q('update-handover-start-rest')!.click())
    expect(useStartNowStore.getState().ids).toEqual({ s2: true, t2: true, m1: true })
  })

  it('it stays started: a tab whose session ended after it started does not come back to the lines; once none waits, the notice is gone', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    act(() => { markSpawned('s1'); markSpawned('s2'); markSpawned('t1'); markSpawned('t2') })
    expect(q('update-handover-ssh')).toBeNull()
    expect(q('update-handover-terminals')).toBeNull()
    expect(q('update-handover-resume')).not.toBeNull()
    act(() => clearSpawned('s1'))
    expect(q('update-handover-ssh')).toBeNull()
    act(() => markSpawned('m1'))
    expect(container.innerHTML).toBe('')
  })

  it('the store notes only a tab the report names, and only while there is a report', () => {
    const store = useHandoverNoticeStore
    act(() => store.getState().noteStarted('s1'))
    expect(store.getState().report).toBeNull()
    act(() => store.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    const before = store.getState().report
    act(() => { store.getState().noteStarted('not-in-the-report'); markSpawned('not-in-the-report') })
    expect(store.getState().report).toBe(before)
    clearSpawned('not-in-the-report')
    act(() => markSpawned('s1'))
    expect([...store.getState().report!.started]).toEqual(['s1'])
    // Dismissed: a later start puts nothing back.
    act(() => store.getState().dismiss())
    act(() => markSpawned('s2'))
    expect(store.getState().report).toBeNull()
  })

  it('a notice that says only that a session stopped (it has started again) has Dismiss alone: Start the rest would start nothing', () => {
    useSessionStore.setState({ sessions: [tab('x1', { customName: 'docs-site' })] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'x1', outcome: 'stopped' }], started: new Set(['x1']) }))
    draw()
    expect(q('update-handover-title')!.textContent).toBe('1 session stopped in update')
    expect(q('update-handover-stopped')!.textContent).toBe('docs-siteRestarts with conversation')
    expect(q('update-handover-dismiss')).not.toBeNull()
    expect(q('update-handover-start-rest')).toBeNull()
    // The same session not started yet: Start the rest starts it.
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'x1', outcome: 'stopped' }], started: new Set() }))
    expect(q('update-handover-start-rest')).not.toBeNull()
  })

  it('Dismiss puts it away', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    act(() => q('update-handover-dismiss')!.click())
    expect(useHandoverNoticeStore.getState().report).toBeNull()
    expect(container.innerHTML).toBe('')
    expect(useStartNowStore.getState().ids).toEqual({})
  })

  it('Start the rest starts every tab it says waits, but one started since, and puts it away', () => {
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES, started: new Set() }))
    draw()
    act(() => { markSpawned('t1') })
    act(() => q('update-handover-start-rest')!.click())
    expect(useStartNowStore.getState().ids).toEqual({ s1: true, s2: true, t2: true, m1: true })
    expect(useHandoverNoticeStore.getState().report).toBeNull()
    expect(container.innerHTML).toBe('')
  })

  it('the restore\'s probe, landing after the notice, moves a re-attached tab to the SSH tabs waiting', () => {
    useSessionStore.setState({ sessions: [tab('k1'), sshTab('r1')] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'k1', outcome: 'kept' }, { id: 'r1', outcome: 'reattach' }], started: new Set() }))
    draw()
    expect(container.innerHTML).toBe('')
    act(() => useSessionStore.getState().updateSession('r1', { sshRemoteReattachGone: true }))
    expect(q('update-handover-title')!.textContent).toBe('2 tabs back')
    expect(q('update-handover-ssh')!.textContent).toBe('r1Session ended')
  })
})

describe('the report once the restore landed (reportUpdateHandover, RestoreAfterUpdate)', () => {
  let asked: unknown[]
  let answer: () => Promise<unknown>
  beforeEach(() => {
    asked = []
    answer = async () => OUTCOMES
    ;(window as any).electronAPI.update = { restoreOutcomes: (tabs: unknown) => { asked.push(tabs); return answer() } }
    useHandoverNoticeStore.setState({ report: null })
  })
  afterEach(() => { delete (window as any).electronAPI.update })

  it('asks main about the restored tabs and puts its answer up, read through the parser, with the tabs started by then', async () => {
    answer = async () => [...OUTCOMES, { id: 'other', outcome: 'kept' }, { id: 's1', outcome: 'stopped' }]
    await reportUpdateHandover(SESSIONS, (id) => id === 'k1')
    expect(asked).toEqual([handoverTabsOf(SESSIONS)])
    const report = useHandoverNoticeStore.getState().report!
    expect(report.outcomes).toEqual(OUTCOMES)
    expect([...report.started]).toEqual(['k1'])
  })

  it('kept when every tab came back running (the notice then draws nothing), so a later probe can still move one', async () => {
    answer = async () => [{ id: 'k1', outcome: 'kept' }]
    await reportUpdateHandover(SESSIONS, () => false)
    expect(useHandoverNoticeStore.getState().report!.outcomes).toEqual([{ id: 'k1', outcome: 'kept' }])
  })

  it('nothing for no tab to ask about, an answer that does not read, one that fails, or no bridge', async () => {
    await reportUpdateHandover([tab('n', { neverStarted: true })], () => false)
    expect(asked).toEqual([])
    answer = async () => 'nonsense'
    await reportUpdateHandover(SESSIONS, () => false)
    answer = async () => { throw new Error('main') }
    await reportUpdateHandover(SESSIONS, () => false)
    delete (window as any).electronAPI.update
    await reportUpdateHandover(SESSIONS, () => false)
    expect(useHandoverNoticeStore.getState().report).toBeNull()
  })

  it('RestoreAfterUpdate reports once the restore landed, once only, and not when it did not land', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    for (const [landed, times] of [[true, 1], [false, 0], [undefined, 0]] as const) {
      const onRestored = vi.fn()
      const onRestore = vi.fn(() => (landed === undefined ? undefined : Promise.resolve(landed)))
      act(() => { root.render(<StrictMode><RestoreAfterUpdate key={String(landed)} onRestore={onRestore} onRestored={onRestored} /></StrictMode>) })
      await flush()
      expect(onRestore, String(landed)).toHaveBeenCalledTimes(1)
      expect(onRestored, String(landed)).toHaveBeenCalledTimes(times)
      expect(container.innerHTML).toBe('')
    }
    // A restore that throws says nothing.
    const onRestored = vi.fn()
    act(() => { root.render(<RestoreAfterUpdate key="throws" onRestore={() => Promise.reject(new Error('x'))} onRestored={onRestored} />) })
    await flush()
    expect(onRestored).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('by default the report asks main about the tabs the store holds once the restore landed', async () => {
    useSessionStore.setState({ sessions: [tab('k1'), tab('m1')] as never })
    answer = async () => [{ id: 'm1', outcome: 'resume' }]
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => { root.render(<RestoreAfterUpdate onRestore={() => Promise.resolve(true)} />) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(asked).toEqual([[{ id: 'k1', where: 'local', terminal: false }, { id: 'm1', where: 'local', terminal: false }]])
    expect(useHandoverNoticeStore.getState().report!.outcomes).toEqual([{ id: 'm1', outcome: 'resume' }])
    act(() => root.unmount())
  })
})

describe('Start the rest: each tab starts behind the one shown, then hides again (terminal/coveredPane.ts)', () => {
  beforeEach(() => {
    useStartNowStore.setState({ ids: {} })
    useTerminalSizeWaitStore.setState({ waiting: {} })
  })

  it('a tab asked for, not shown, whose view waits for a size, is laid out behind the shown one', () => {
    useStartNowStore.getState().start(['a', 'b'])
    useTerminalSizeWaitStore.getState().set('a', true)
    const { ids } = useStartNowStore.getState()
    const { waiting } = useTerminalSizeWaitStore.getState()
    expect(tabStartsNow('a', false, ids, waiting)).toBe(true)
    expect(tabStartsNow('a', true, ids, waiting)).toBe(false)
    expect(tabStartsNow('b', false, ids, waiting)).toBe(false)
    expect(tabStartsNow('c', false, ids, { c: true })).toBe(false)
    expect(TAB_STARTS_NOW_STYLE).toEqual({ display: 'flex', position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none' })
  })

  it('once its view fitted and stopped waiting, it is done: hidden again', () => {
    useStartNowStore.getState().start(['a', 'b'])
    useTerminalSizeWaitStore.getState().set('a', true)
    useTerminalSizeWaitStore.getState().set('b', true)
    useTerminalSizeWaitStore.getState().set('a', false)
    expect(useStartNowStore.getState().ids).toEqual({ b: true })
    // A view that never waited is not touched by another's change.
    useTerminalSizeWaitStore.getState().set('z', true)
    useTerminalSizeWaitStore.getState().set('z', false)
    expect(useStartNowStore.getState().ids).toEqual({ b: true })
  })

  it('App: the column of tabs takes a position while one starts now; each tab\'s own display stays, the starts-now style over it; the notice is drawn once in the session area', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain("const startNow = useStartNowStore((s) => s.ids)")
    expect(app).toContain('const startsNow = tabStartsNow(session.id, tabShown, startNow, sizeWaits)')
    expect(app).toContain("...(startsNow ? TAB_STARTS_NOW_STYLE : {}),")
    expect(app).toContain("style={{ minWidth: 0, minHeight: 0, ...(anyStartsNow ? { position: 'relative' as const } : {}) }}")
    // The notice is drawn once, inside the shown tab's main terminal pane (not
    // in the row beside the GitHub rail, where it covered the rail's header and
    // the Logs and partner terminal buttons): that pane is not displayed while
    // they, the browser or the canvas is in front.
    expect(app.split('<UpdateHandoverNotice').length).toBe(2)
    const view = app.indexOf('<TerminalView')
    const notice = app.indexOf('{tabShown && <UpdateHandoverNotice />}')
    expect(view).toBeGreaterThan(0)
    expect(notice).toBeGreaterThan(view)
    expect(app.slice(view, notice)).not.toContain('</PaneFade>')
    const paneOpen = app.lastIndexOf('<PaneFade', view)
    expect(app.slice(paneOpen, view)).toContain('className="relative flex-1 flex flex-col"')
    expect(app.slice(paneOpen, view)).toContain('style={terminalPaneStyle({ shown: !isShowingPartner && !altPaneShowing, startsBehind: mainStartsBehind })}')
    // 2.1.3-beta.38 fix round 1: with the saved order after a live restore, and the promise still the one returned.
    expect(app).toContain('const landed = restoreSavedSessions(saved, restoreUnsettledRef, { probeGoneSessions, pingAllDetachedHosts, afterUpdate, ...(savedOrderRef.current ? { order: savedOrderRef.current } : {}) })')
    expect(app).toContain('return landed\n  }')
  })
})
