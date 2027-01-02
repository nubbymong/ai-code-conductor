// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): a notice the user closed stays closed for the outage. The tab's one toast for an outage
 * changes its word in place (Reconnecting, Checking, Unreachable); a word that changed after the user closed it raised a new one, so at every
 * try of a machine that was out (Reconnecting and Checking change places) the notice came back. Closed, nothing is raised for the rest of
 * that outage (the header's dot, the status line and Statuses go on saying it); it comes back when the tab leaves main's lists and waits
 * again later (a new outage), and for what asks something of the user that the closed word did not: Needs Check (a press or a Check
 * starts it again), and a session that is Ended or a Launch not made (Restart).
 *
 * Mutants this must catch: a notice raised again at the next try; one raised again at Unreachable; the closed state kept after the tab was
 * back (a second outage never says anything); Needs Check left unsaid; a notice of another tab held back by this tab's closing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'

vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: vi.fn(() => true), restartPartnerNow: vi.fn(() => true) }))

const { _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { syncReachToasts, _resetReachToastsForTest, REACH_TOAST_ORIGIN } = await import('../../../src/renderer/utils/reachToast')
const { _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useHeldLinkStore } = await import('../../../src/renderer/utils/heldLink')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { _resetKeptLinksForTest } = await import('../../../src/renderer/utils/keptLink')

const DID = 'did-build'
const BOX = { did: DID, name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const tab = (id: string): any => ({
  id, label: `tab ${id}`, workingDirectory: '~/w', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID, sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/w' },
})
const view = (over: Partial<ReachView> = {}): ReachView => ({ ...EMPTY_REACH_VIEW, ...over })
const machine = (state: 'reconnecting' | 'checking' | 'unreachable' | 'needs-check'): ReachView['machines'][number] => ({ did: DID, state, since: 1 })
const noticeOf = (id: string) => usePasteHintStore.getState().held[id] ?? usePasteHintStore.getState().notices[id]
const closeIt = (id: string): void => { usePasteHintStore.getState().dismiss(id) }

beforeEach(() => {
  _resetReachForTest()
  _resetReachToastsForTest()
  _resetLinkRetryForTest()
  _resetKeptLinksForTest()
  useTabLinkStore.setState({ links: {} } as never)
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: {} }
  useSessionStore.setState({ sessions: [tab('t1'), tab('t2')], activeSessionId: 't1', isRestoring: false })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  useHostAccountsStore.setState({ machines: [BOX], loaded: true } as never)
  useHeldLinkStore.setState({ tabs: {} })
})

describe('a notice the user closed stays closed for the outage', () => {
  it('the next tries (Checking, Reconnecting, Checking) and Unreachable raise nothing', () => {
    syncReachToasts(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Reconnecting', origin: REACH_TOAST_ORIGIN })
    closeIt('t1')
    expect(noticeOf('t1')).toBeUndefined()
    for (const s of ['checking', 'reconnecting', 'checking', 'unreachable'] as const) {
      syncReachToasts(view({ machines: [machine(s)], waiting: ['t1'] }))
      expect(noticeOf('t1'), s).toBeUndefined()
    }
  })

  it('a tab that is back and drops again is a new outage: its notice is raised again', () => {
    syncReachToasts(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    closeIt('t1')
    syncReachToasts(view({ machines: [machine('checking')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toBeUndefined()
    syncReachToasts(view())
    syncReachToasts(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Reconnecting' })
  })

  it('Needs Check is said, with Reconnect, even after the notice was closed; so are Ended and Launch not made, with Restart', () => {
    syncReachToasts(view({ machines: [machine('reconnecting')], waiting: ['t1', 't2'] }))
    closeIt('t1')
    closeIt('t2')
    syncReachToasts(view({ machines: [machine('needs-check')], waiting: ['t1'], ended: ['t2'] }))
    expect(noticeOf('t1')).toMatchObject({ text: 'Needs Check', action: { label: 'Reconnect' } })
    expect(noticeOf('t2')).toMatchObject({ action: { label: 'Restart' } })
  })

  it('closing one tab\'s notice holds back no other tab\'s', () => {
    syncReachToasts(view({ machines: [machine('reconnecting')], waiting: ['t1', 't2'] }))
    closeIt('t1')
    syncReachToasts(view({ machines: [machine('checking')], waiting: ['t1', 't2'] }))
    expect(noticeOf('t1')).toBeUndefined()
    expect(noticeOf('t2')).toMatchObject({ text: 'Checking' })
  })
})
