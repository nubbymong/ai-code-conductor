// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what the window shows of main's view of the machines tabs wait for (shared/reach-view.ts,
 * stores/reachStore.ts) and what a press does. Only main's words and a tab's id cross; the window never starts a program except
 * the tab's own Restart, which the door's `restart` answer runs.
 *
 * - the store: a view applied, a tab's standing read from it, a machine read; heard once, read once for a reloaded window; a
 *   view that is not the shape is dropped (the preload's reader), so the store keeps the last good one;
 * - the Statuses part (machinePartsOf): a waiting tab reads Reconnecting, Checking, Unreachable or Needs Check as main says; only
 *   Unreachable and Needs Check offer Reconnect; a tab that does not wait is not named by the view;
 * - Reconnect on a part presses a tab its machine keeps through the door only (no Check, no Restart); a tab that is not kept still
 *   takes Check then Restart as before;
 * - a Check on a toast of a kept tab runs the machine's Check and then the press, never the Restart; on a tab that is not kept it
 *   is Check then Restart;
 * - the tab's toast: ONE notice for the whole outage, its word changing in place; Reconnect only where a press does something;
 *   Ended and Launch not made say so with Restart; a tab that left the lists loses it; a far tab's outage never enters the held
 *   link's store (utils/heldLink.ts, which is for tabs on this computer);
 * - the status line's Reconnect is live for a waiting or taken tab, and its press asks the door.
 *
 * Mutants this must catch: a second toast for a step of the same outage; Reconnect on Reconnecting or Checking; a far tab in
 * useHeldLinkStore; a Restart run by a press whose answer was not `restart`; a kept tab sent through Check then Restart; a tab not
 * kept pressed through the door; the toast left up for a tab that is back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'

const restartSessionNow = vi.fn((..._a: unknown[]) => true)
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: (...a: unknown[]) => restartSessionNow(...a), restartPartnerNow: vi.fn(() => true) }))

const { applyReachView, useReachStore, standingIn, tabStanding, machineIn, listenForReach, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { machinePartsOf, reconnectPart, _resetLinkRetryForTest, useLinkRetryStore, MACHINE_STATE_WORDS } = await import('../../../src/renderer/lib/linkRetry')
const { routeActionRun } = await import('../../../src/renderer/lib/routeStateToast')
const { syncReachToasts, listenForReachToasts, _resetReachToastsForTest, REACH_TOAST_ORIGIN } = await import('../../../src/renderer/utils/reachToast')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useHeldLinkStore } = await import('../../../src/renderer/utils/heldLink')
const { TOAST_WORDS } = await import('../../../src/renderer/lib/tab-toast-words')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useKeptLinkStore, KEPT_LINK_ORIGIN, KEPT_LINK_WHY, KEPT_LINK_TAKEN_WHY, _resetKeptLinksForTest } = await import('../../../src/renderer/utils/keptLink')

const DID = 'did-build'
const BOX = { did: DID, name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView

function tab(id: string, over: Record<string, unknown> = {}): any {
  return {
    id, label: `tab ${id}`, workingDirectory: '~/w', model: '', color: '#fff', status: 'idle', createdAt: 1,
    sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID,
    sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/w' }, ...over,
  }
}

const view = (over: Partial<ReachView> = {}): ReachView => ({ ...EMPTY_REACH_VIEW, ...over })
const machine = (state: 'reconnecting' | 'checking' | 'unreachable' | 'needs-check', how?: 'silent' | 'refused' | 'sign-in'): ReachView['machines'][number] =>
  ({ did: DID, state, since: 1, ...(how ? { how } : {}) })

const reconnectHeld = vi.fn(async (_id: string): Promise<string> => 'started')
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const noticeOf = (id: string) => usePasteHintStore.getState().held[id] ?? usePasteHintStore.getState().notices[id]

beforeEach(() => {
  _resetReachForTest()
  _resetReachToastsForTest()
  _resetLinkRetryForTest()
  _resetKeptLinksForTest()
  useTabLinkStore.setState({ links: {} } as never)
  restartSessionNow.mockClear()
  reconnectHeld.mockReset()
  reconnectHeld.mockImplementation(async () => 'started')
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: { reconnectHeld: (id: string) => reconnectHeld(id) } }
  useSessionStore.setState({ sessions: [tab('t1'), tab('t2')], activeSessionId: 't1', isRestoring: false })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  useHostAccountsStore.setState({ machines: [BOX], loaded: true } as never)
  useHeldLinkStore.setState({ tabs: {} })
})

describe('the store', () => {
  it('reads a tab\'s standing and a machine from the view main sent', () => {
    applyReachView(view({ machines: [machine('unreachable', 'silent')], waiting: ['a'], taken: ['b'], ended: ['c'], notMade: ['d'] }))
    const v = useReachStore.getState().view
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => standingIn(v, id))).toEqual(['waiting', 'taken', 'ended', 'notMade', null])
    expect(tabStanding('a')).toBe('waiting')
    expect(machineIn(v, DID)?.state).toBe('unreachable')
    expect(machineIn(v, 'other')).toBeUndefined()
    expect(machineIn(v, undefined)).toBeUndefined()
  })

  it('is heard once for the app, and read once for a window that reloaded', async () => {
    let heard: ((v: ReachView) => void) | null = null
    const onRemoteReach = vi.fn((cb: (v: ReachView) => void) => { heard = cb; return () => {} })
    const readRemoteReach = vi.fn(async () => view({ waiting: ['r'] }))
    listenForReach({ onRemoteReach, readRemoteReach })
    listenForReach({ onRemoteReach, readRemoteReach })
    expect(onRemoteReach).toHaveBeenCalledTimes(1)
    await flush()
    expect(tabStanding('r')).toBe('waiting')
    heard!(view({ ended: ['r'] }))
    expect(tabStanding('r')).toBe('ended')
  })
})

describe('the Statuses part', () => {
  // A tab that has waited LINK_WAIT_MS is in `waited` (lib/linkRetry.ts, reach-statuses-news.test.tsx pins the 10 s): here every tab has.
  const parts = (reach: ReachView) => machinePartsOf({ reach, incidents: {}, waited: { t1: true, t2: true }, sessions: [tab('t1'), tab('t2')], machines: [BOX], heldLinks: {}, cards: null, platform: 'win32' })

  // The views fed here are the shapes main pushes (tests/unit/remote-helper/reach-stays.test.ts reads them from remoteReachView): a tab that
  // waits stays in `waiting` while its machine Needs Check (the tries are stopped, nothing ends the tab); Unreachable and the two tries are
  // the same list with the machine's state.
  for (const [state, word, offersReconnect] of [
    ['reconnecting', 'Reconnecting', false], ['checking', 'Checking', false], ['unreachable', 'Unreachable', true], ['needs-check', 'Needs Check', true],
  ] as const) {
    it(`a tab that waits reads ${word}, and Reconnect is ${offersReconnect ? 'offered' : 'not offered'}`, () => {
      const out = parts(view({ machines: [machine(state)], waiting: ['t1'] }))
      expect(out).toHaveLength(1)
      expect(out[0]).toMatchObject({ key: DID, state, word })
      expect(MACHINE_STATE_WORDS[state]).toBe(word)
      expect(out[0].tabs.map((t) => [t.id, t.reconnect])).toEqual([['t1', offersReconnect]])
    })
  }

  it('a tab that waits on a machine main has no state for reads Reconnecting (its tries are on)', () => {
    expect(parts(view({ waiting: ['t1'] }))[0]).toMatchObject({ state: 'reconnecting', word: 'Reconnecting' })
  })

  it('a machine in the view with no tab waiting names nothing, and a tab Ended or Launch not made is not an outage of the machine', () => {
    expect(parts(view({ machines: [machine('unreachable')] }))).toEqual([])
    expect(parts(view({ ended: ['t1'], notMade: ['t2'] }))).toEqual([])
  })

  it('a tab main parked alone (its own attach failed three times while its machine answers) reads Needs Check with Reconnect; its machine is not marked, so the other tab that waits there does not', () => {
    // The shape tests/unit/remote-helper/reach-stays.test.ts reads from remoteReachView: both wait, one is in `check`, no machine state.
    const out = parts(view({ waiting: ['t1', 't2'], check: ['t1'] }))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ key: DID, state: 'needs-check', word: 'Needs Check' })
    expect(out[0].tabs.map((t) => [t.id, t.reconnect])).toEqual([['t1', true]])
  })
})

describe('Reconnect on a part', () => {
  const partOf = (reach: ReachView) => machinePartsOf({ reach, incidents: {}, sessions: [tab('t1')], machines: [BOX], heldLinks: {}, cards: null, platform: 'win32' })[0]

  it('a tab its machine keeps is pressed through the door only: no Check, no Restart', async () => {
    const reach = view({ machines: [machine('unreachable', 'silent')], waiting: ['t1'] })
    applyReachView(reach)
    const check = vi.fn(async () => ({ ok: true }))
    ;(window as any).electronAPI.machines = { remote: { check } }
    reconnectPart(partOf(reach))
    await flush()
    expect(reconnectHeld).toHaveBeenCalledWith('t1')
    expect(check).not.toHaveBeenCalled()
    expect(restartSessionNow).not.toHaveBeenCalled()
  })

  it('the door says restart: the tab\'s own Restart runs, keeping its partner', async () => {
    const reach = view({ machines: [machine('needs-check', 'sign-in')], waiting: ['t1'] })
    applyReachView(reach)
    reconnectHeld.mockImplementation(async () => 'restart')
    reconnectPart(partOf(reach))
    await flush()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow.mock.calls[0][2]).toEqual({ keepPartner: true })
  })

  it('a tab that is not kept (main does not list it) still takes the machine\'s Check, then its Restart', async () => {
    // Its own incident: the link gave up and main does not keep it.
    useLinkRetryStore.setState({ incidents: { t1: { shown: true, word: 'gaveup' } } } as never)
    const check = vi.fn(async () => ({ ok: true }))
    ;(window as any).electronAPI.machines = { remote: { check } }
    const [part] = machinePartsOf({ reach: EMPTY_REACH_VIEW, incidents: useLinkRetryStore.getState().incidents, sessions: [tab('t1')], machines: [BOX], heldLinks: {}, cards: null, platform: 'win32' })
    expect(part.state).toBe('unreachable')
    reconnectPart(part)
    await flush(); await flush()
    expect(check).toHaveBeenCalledWith(DID)
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
  })
})

describe('Check on a toast', () => {
  const deps = (kept: boolean) => {
    const press = vi.fn(async () => 'started')
    const restart = vi.fn(() => true)
    const check = vi.fn(async () => ({ ok: true }) as never)
    return {
      press, restart, check,
      deps: {
        getSession: (id: string) => useSessionStore.getState().getSession(id), machineOf: () => DID, check, restart, press, kept: () => kept,
        end: vi.fn(async () => {}), openMachines: vi.fn(), editConfig: vi.fn(),
      },
    }
  }

  it('a tab its machine keeps: the Check, then the press; never the Restart', async () => {
    const d = deps(true)
    routeActionRun('check', 't1', d.deps as never)()
    await flush(); await flush()
    expect(d.check).toHaveBeenCalledWith(DID)
    expect(d.press).toHaveBeenCalledWith('t1')
    expect(d.restart).not.toHaveBeenCalled()
  })

  it('a tab that is not kept: the Check, then its Restart, as before; no press', async () => {
    const d = deps(false)
    routeActionRun('check', 't1', d.deps as never)()
    await flush(); await flush()
    expect(d.restart).toHaveBeenCalledWith('t1')
    expect(d.press).not.toHaveBeenCalled()
  })
})

describe('the tab\'s toast', () => {
  it('one notice for the whole outage: its word changes in place, and a word already said is not said again', () => {
    syncReachToasts(view({ machines: [machine('reconnecting', 'silent')], waiting: ['t1'] }))
    const first = noticeOf('t1')
    expect(first).toMatchObject({ text: 'Reconnecting', title: 'No answer', origin: REACH_TOAST_ORIGIN, ms: null })
    expect(first.action).toBeUndefined()
    syncReachToasts(view({ machines: [machine('reconnecting', 'silent')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toBe(first)
    syncReachToasts(view({ machines: [machine('checking', 'silent')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Checking' })
    syncReachToasts(view({ machines: [machine('unreachable', 'silent')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Unreachable', title: 'No answer', tone: 'error', icon: 'off', action: { label: 'Reconnect' } })
    // One notice stands for the tab, never a queue of them.
    expect(Object.keys(usePasteHintStore.getState().held)).toEqual(['t1'])
    expect(usePasteHintStore.getState().queued).toEqual({})
  })

  it('Needs Check offers Reconnect, and its hover says how far ssh got only when main said', () => {
    syncReachToasts(view({ machines: [machine('needs-check', 'sign-in')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Needs Check', action: { label: 'Reconnect' } })
    expect(noticeOf('t1').title).toBeUndefined()
  })

  it('a tab main parked alone says Needs Check with Reconnect; the other tab that waits on the same machine still says Reconnecting', () => {
    syncReachToasts(view({ waiting: ['t1', 't2'], check: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Needs Check', action: { label: 'Reconnect' } })
    expect(noticeOf('t2')).toMatchObject({ text: 'Reconnecting' })
    expect(noticeOf('t2').action).toBeUndefined()
  })

  it('Reconnect on the toast asks the door once, for that tab', async () => {
    syncReachToasts(view({ machines: [machine('unreachable', 'refused')], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('SSH refused')
    noticeOf('t1').action!.run()
    await flush()
    expect(reconnectHeld).toHaveBeenCalledTimes(1)
    expect(reconnectHeld).toHaveBeenCalledWith('t1')
  })

  it('Ended and Launch not made say so, with Restart, which is the tab\'s own', () => {
    syncReachToasts(view({ ended: ['t1'], notMade: ['t2'] }))
    expect(noticeOf('t1')).toMatchObject({ text: TOAST_WORDS.ended, action: { label: 'Restart' } })
    expect(noticeOf('t2')).toMatchObject({ text: TOAST_WORDS.launchNotMade, action: { label: 'Restart' } })
    noticeOf('t2').action!.run()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow.mock.calls[0][0]).toMatchObject({ id: 't2' })
    expect(restartSessionNow.mock.calls[0][2]).toEqual({ keepPartner: true })
  })

  it('a tab main lists as taken reads Disconnected here (its link off, its Disconnected toast with Reconnect) whether or not a retry word reached the window, and is let go of when it leaves the list', async () => {
    syncReachToasts(view({ taken: ['t2'] }))
    expect(useTabLinkStore.getState().links.t2).toBe('off')
    expect(noticeOf('t2')).toMatchObject({ text: TOAST_WORDS.disconnected, origin: KEPT_LINK_ORIGIN, action: { label: 'Reconnect' } })
    // Its hover says what happened to the session, not that the link stayed down (a lost link's hover).
    expect(noticeOf('t2').title).toBe(KEPT_LINK_TAKEN_WHY)
    expect(noticeOf('t2').title).not.toBe(KEPT_LINK_WHY)
    // Heard again (another change of the view): the same notice, not a second.
    const first = noticeOf('t2')
    syncReachToasts(view({ taken: ['t2'], waiting: ['t1'], machines: [machine('reconnecting')] }))
    expect(noticeOf('t2')).toBe(first)
    // Reconnect on it asks the door; no Restart runs.
    first.action!.run()
    await flush()
    expect(reconnectHeld).toHaveBeenCalledWith('t2')
    expect(restartSessionNow).not.toHaveBeenCalled()
    // The tab is attached again (it left the list): not Disconnected any more.
    syncReachToasts(view())
    expect(useTabLinkStore.getState().links.t2 ?? null).toBeNull()
    expect(noticeOf('t2')).toBeUndefined()
    expect(useKeptLinkStore.getState().off.t2).toBeUndefined()
  })

  it('a tab that is not kept is not read as taken here', () => {
    useSessionStore.setState({ sessions: [tab('t1'), tab('t2', { remoteNotKept: true })], activeSessionId: 't1', isRestoring: false })
    syncReachToasts(view({ taken: ['t2'] }))
    expect(useTabLinkStore.getState().links.t2 ?? null).toBeNull()
    expect(noticeOf('t2')).toBeUndefined()
  })

  it('a tab that left the lists loses its toast; a tab main never listed (not kept) gets none', () => {
    syncReachToasts(view({ machines: [machine('unreachable')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toBeDefined()
    expect(noticeOf('t2')).toBeUndefined()
    syncReachToasts(view())
    expect(noticeOf('t1')).toBeUndefined()
    // The same word, a new outage: said again.
    syncReachToasts(view({ machines: [machine('unreachable')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Unreachable' })
  })

  it('a far tab\'s outage never enters the held link\'s store, which is for tabs on this computer', () => {
    syncReachToasts(view({ machines: [machine('unreachable', 'silent')], waiting: ['t1'] }))
    syncReachToasts(view({ ended: ['t1'] }))
    expect(useHeldLinkStore.getState().tabs).toEqual({})
  })

  it('follows main\'s view once it is listening', () => {
    listenForReachToasts()
    applyReachView(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Reconnecting' })
    applyReachView(view())
    expect(noticeOf('t1')).toBeUndefined()
  })

  it('a tab the app no longer has is passed over', () => {
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    expect(() => syncReachToasts(view({ waiting: ['gone'] }))).not.toThrow()
    expect(noticeOf('gone')).toBeUndefined()
  })
})
