// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the hover of a tab's notice for a machine that is out says how far the last try got and, when
 * this computer's address towards the machine changed, Address changed: those words only, never an address (the addresses are on the
 * Machines page's hover alone).
 *
 * Mutants this must catch: an address in the notice's title; the hint on a tab whose machine did not change; the hint left after
 * the view stopped saying it; a notice raised again (a second toast) for the hint arriving.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'

vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: vi.fn(() => true), restartPartnerNow: vi.fn(() => true) }))

const { _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { syncReachToasts, _resetReachToastsForTest } = await import('../../../src/renderer/utils/reachToast')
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
  sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID,
  sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/w' },
})
const view = (over: Partial<ReachView> = {}): ReachView => ({ ...EMPTY_REACH_VIEW, ...over })
const out = (over: Record<string, unknown> = {}): ReachView['machines'][number] => ({ did: DID, state: 'unreachable', since: 1, how: 'silent', ...over }) as ReachView['machines'][number]
const noticeOf = (id: string) => usePasteHintStore.getState().held[id] ?? usePasteHintStore.getState().notices[id]
const CHANGED = { was: '192.0.2.7', now: '198.51.100.9' }

beforeEach(() => {
  _resetReachForTest()
  _resetReachToastsForTest()
  _resetLinkRetryForTest()
  _resetKeptLinksForTest()
  useTabLinkStore.setState({ links: {} } as never)
  useSessionStore.setState({ sessions: [tab('t1')], activeSessionId: 't1', isRestoring: false })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  useHostAccountsStore.setState({ machines: [BOX], loaded: true } as never)
  useHeldLinkStore.setState({ tabs: {} })
})

describe('the tab\'s toast hover', () => {
  it('says how far the try got, then Address changed, and never an address', () => {
    syncReachToasts(view({ machines: [out({ changed: CHANGED })], waiting: ['t1'] }))
    const n = noticeOf('t1')
    expect(n).toMatchObject({ text: 'Unreachable', title: 'No answer \u00b7 Address changed' })
    expect(JSON.stringify(n.title)).not.toContain('192.0.2.7')
    expect(JSON.stringify(n.title)).not.toContain('198.51.100.9')
  })

  it('the hint arriving or going changes the one notice in place, and a tab whose machine did not change has none', () => {
    syncReachToasts(view({ machines: [out()], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('No answer')
    syncReachToasts(view({ machines: [out({ changed: CHANGED })], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('No answer \u00b7 Address changed')
    expect(Object.keys(usePasteHintStore.getState().held)).toEqual(['t1'])
    expect(usePasteHintStore.getState().queued).toEqual({})
    syncReachToasts(view({ machines: [out()], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('No answer')
  })

  it('a try with no word says the change alone, and Ping only keeps its word', () => {
    syncReachToasts(view({ machines: [out({ how: 'lost', changed: CHANGED })], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('Address changed')
    syncReachToasts(view({ machines: [out({ how: 'ping', changed: CHANGED })], waiting: ['t1'] }))
    expect(noticeOf('t1').title).toBe('Ping only \u00b7 Address changed')
  })
})
