// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (lane UH; the approved update hand-over mockup v1, frame c),
 * cut down in 2.1.3-beta.42 (#825): the notice after an app update the user
 * chose Keep running for (lib/update-handover.ts,
 * components/UpdateHandoverNotice.tsx), the report App makes once the restore
 * run has ended, and Start the rest's mechanism (terminal/coveredPane.ts
 * useStartNowStore), which the restore run now uses to begin each tab.
 *
 * The notice says only what ENDED: the sessions that stopped because their
 * helper ended while the app was closed (or by this start's own rule), each
 * restarting with its conversation. Every other tab comes back behind the
 * Restoring cover, which says in its own words what did not, so the lines
 * that said a tab waits for a click, and Start the rest, are gone. Nothing is
 * shown when every tab came back running. The words are states (#565).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HandoverOutcome } from '../../../src/shared/update-handover'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}) }

const { HANDOVER_WORDS, HANDOVER_REASON_WORDS, handoverNotice, handoverTabsOf, reportUpdateHandover, useHandoverNoticeStore } = await import('../../../src/renderer/lib/update-handover')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useStartNowStore, useTerminalSizeWaitStore, tabStartsNow, TAB_STARTS_NOW_STYLE } = await import('../../../src/renderer/components/terminal/coveredPane')
const UpdateHandoverNotice = (await import('../../../src/renderer/components/UpdateHandoverNotice')).default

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
  it('frame (c): the sessions that stopped in the update, each restarting with its conversation, and why; the rest of the tabs are not said', () => {
    const n = handoverNotice([...OUTCOMES, { id: 'x1', outcome: 'stopped' }, { id: 'x2', outcome: 'stopped' }], [...SESSIONS, tab('x1', { customName: 'docs-site' }), tab('x2')])!
    expect(n).toEqual({
      tone: 'warning',
      title: '2 sessions stopped in update',
      reason: 'Helper ended while app closed',
      stopped: [{ id: 'x1', name: 'docs-site', state: 'Restarts with conversation' }, { id: 'x2', name: 'x2', state: 'Restarts with conversation' }],
    })
  })

  // 2.1.3-beta.38 fix round 2 (recheck MINOR): a session the start ended by
  // its own rule (agent sessions no longer through the helper, or held with
  // no record) is said stopped with its own reason, Not kept, never the
  // helper's end; beside one whose helper ended, each reason once. Red
  // before: every stop read 'Helper ended while app closed'.
  it('a stop the start made by its own rule reads Not kept; beside a stop whose helper ended, each reason once', () => {
    const own = handoverNotice([{ id: 'x1', outcome: 'stopped', reason: 'notKept' }], [tab('x1')], true)!
    expect(own.tone).toBe('warning')
    expect(own.title).toBe('1 session stopped')
    expect(own.reason).toBe('Not kept')
    expect(own.stopped).toEqual([{ id: 'x1', name: 'x1', state: 'Restarts with conversation' }])
    const both = handoverNotice(
      [{ id: 'x1', outcome: 'stopped', reason: 'notKept' }, { id: 'x2', outcome: 'stopped' }, { id: 'x3', outcome: 'stopped' }],
      [tab('x1'), tab('x2'), tab('x3')], true,
    )!
    expect(both.title).toBe('3 sessions stopped')
    expect(both.reason).toBe('Not kept · Helper ended while app closed')
  })

  it('nothing when no session ended: every tab came back, is kept, re-attached, or waits behind the cover (the cover says that, not this notice)', () => {
    expect(handoverNotice([{ id: 'k1', outcome: 'kept' }, { id: 'r1', outcome: 'reattach' }], SESSIONS)).toBeNull()
    expect(handoverNotice(OUTCOMES, SESSIONS)).toBeNull()
    expect(handoverNotice([], SESSIONS)).toBeNull()
  })

  it('a tab closed since is left out', () => {
    expect(handoverNotice([{ id: 'gone', outcome: 'stopped' }, { id: 'k1', outcome: 'kept' }], SESSIONS)).toBeNull()
    expect(handoverNotice([{ id: 'x1', outcome: 'stopped' }, { id: 'x2', outcome: 'stopped' }], [tab('x2')])!.stopped.map((r) => r.id)).toEqual(['x2'])
  })

  it('the words are states, one and many; no word of a tab that waits for a click or of Start the rest is left', () => {
    for (const w of Object.values(HANDOVER_REASON_WORDS)) {
      expect(w.length).toBeGreaterThan(0)
      expect(w).not.toMatch(/[.:]$/)
    }
    expect([HANDOVER_WORDS.stopped(1), HANDOVER_WORDS.stopped(2)]).toEqual(['1 session stopped in update', '2 sessions stopped in update'])
    expect(HANDOVER_WORDS.goTo('edge-box')).toBe('Go to edge-box')
    expect(HANDOVER_WORDS.dismiss).toBe('Dismiss')
    expect(Object.keys(HANDOVER_WORDS).sort()).toEqual(['dismiss', 'goTo', 'helperEnded', 'resumes', 'stopped', 'stoppedAfterCrash'])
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
  })

  it('nothing with no report, or when no session ended', () => {
    draw()
    expect(container.innerHTML).toBe('')
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'k1', outcome: 'kept' }] }))
    draw()
    expect(container.innerHTML).toBe('')
    // The tabs that wait for a click (SSH, terminals, sessions that resume on open) are the Restoring cover's to say, not this notice's.
    act(() => useHandoverNoticeStore.getState().show({ outcomes: OUTCOMES }))
    expect(container.innerHTML).toBe('')
  })

  it('frame (c): the warning tone, the stopped sessions with Go to each, and the reason; announced politely and taking no focus', () => {
    useSessionStore.setState({ sessions: [...SESSIONS, tab('x1', { customName: 'docs-site' })] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [...OUTCOMES, { id: 'x1', outcome: 'stopped' }] }))
    draw()
    const notice = q('update-handover-notice')!
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.dataset.tone).toBe('warning')
    expect(q('update-handover-title')!.textContent).toBe('1 session stopped in update')
    expect(q('update-handover-reason')!.textContent).toBe('Helper ended while app closed')
    expect(q('update-handover-stopped')!.textContent).toBe('docs-siteRestarts with conversation')
    expect(q('update-handover-go-x1')!.getAttribute('title')).toBe('Go to docs-site')
    expect(q('update-handover-dismiss')!.textContent).toBe('Dismiss')
    // No Start the rest, no line for a kept tab, a tab that waits, a terminal or a session to resume.
    for (const id of ['update-handover-start-rest', 'update-handover-kept', 'update-handover-ssh', 'update-handover-ssh-line', 'update-handover-terminals', 'update-handover-resume']) expect(q(id), id).toBeNull()
    expect(notice.contains(document.activeElement)).toBe(false)
  })

  it('Go to shows that tab; the notice stays', () => {
    useSessionStore.setState({ sessions: [...SESSIONS, tab('x1')] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'x1', outcome: 'stopped' }] }))
    draw()
    act(() => q('update-handover-go-x1')!.click())
    expect(useSessionStore.getState().activeSessionId).toBe('x1')
    expect(q('update-handover-notice')).not.toBeNull()
  })

  it('Dismiss puts it away, and starts nothing', () => {
    useSessionStore.setState({ sessions: [...SESSIONS, tab('x1')] as never })
    act(() => useHandoverNoticeStore.getState().show({ outcomes: [{ id: 'x1', outcome: 'stopped' }] }))
    draw()
    act(() => q('update-handover-dismiss')!.click())
    expect(useHandoverNoticeStore.getState().report).toBeNull()
    expect(container.innerHTML).toBe('')
    expect(useStartNowStore.getState().ids).toEqual({})
  })

  it('the source says nothing of Start the rest or of a tab that waits for a click', () => {
    const src = (f: string) => readFileSync(resolve(process.cwd(), f), 'utf8')
    for (const f of ['src/renderer/components/UpdateHandoverNotice.tsx', 'src/renderer/lib/update-handover.ts']) {
      const code = src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      expect(code, f).not.toMatch(/startRest|useStartNowStore|noteStarted|onSpawned|Start the rest/)
    }
  })
})

describe('the report once the restore run has ended (reportUpdateHandover)', () => {
  let asked: unknown[]
  let answer: () => Promise<unknown>
  beforeEach(() => {
    asked = []
    answer = async () => OUTCOMES
    ;(window as any).electronAPI.update = { restoreOutcomes: (tabs: unknown) => { asked.push(tabs); return answer() } }
    useHandoverNoticeStore.setState({ report: null })
  })
  afterEach(() => { delete (window as any).electronAPI.update })

  it('asks main about the restored tabs and puts its answer up, read through the parser', async () => {
    answer = async () => [...OUTCOMES, { id: 'other', outcome: 'kept' }, { id: 's1', outcome: 'stopped' }]
    await reportUpdateHandover(SESSIONS)
    expect(asked).toEqual([handoverTabsOf(SESSIONS)])
    const report = useHandoverNoticeStore.getState().report!
    expect(report.outcomes).toEqual(OUTCOMES)
    expect(Object.keys(report)).toEqual(['outcomes'])
  })

  it('kept when every tab came back running (the notice then draws nothing), so the report is the same one', async () => {
    answer = async () => [{ id: 'k1', outcome: 'kept' }]
    await reportUpdateHandover(SESSIONS)
    expect(useHandoverNoticeStore.getState().report!.outcomes).toEqual([{ id: 'k1', outcome: 'kept' }])
  })

  it('the report after a crash says so', async () => {
    await reportUpdateHandover(SESSIONS, { afterCrash: true })
    expect(useHandoverNoticeStore.getState().report!.afterCrash).toBe(true)
  })

  it('nothing for no tab to ask about, an answer that does not read, one that fails, or no bridge', async () => {
    await reportUpdateHandover([tab('n', { neverStarted: true })])
    expect(asked).toEqual([])
    answer = async () => 'nonsense'
    await reportUpdateHandover(SESSIONS)
    answer = async () => { throw new Error('main') }
    await reportUpdateHandover(SESSIONS)
    delete (window as any).electronAPI.update
    await reportUpdateHandover(SESSIONS)
    expect(useHandoverNoticeStore.getState().report).toBeNull()
  })
})

describe('a tab started now: it starts behind the one shown, then hides again (terminal/coveredPane.ts, what the restore run uses)', () => {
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
    expect(app).toContain('const landed = restoreSavedSessions(saved, restoreUnsettledRef, { afterUpdate, ...(savedOrderRef.current ? { order: savedOrderRef.current } : {}) })')
    expect(app).toContain('return landed\n  }')
  })
})
