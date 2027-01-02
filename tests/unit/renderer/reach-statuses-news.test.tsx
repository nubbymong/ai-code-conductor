// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): what makes the title bar's Statuses slide out for a machine that tabs wait for, and what its
 * live region says. The plan's words (section 5): Reconnecting is said in Statuses after 10 s (LINK_WAIT_MS, as before), Unreachable and
 * Needs Check at once, and a Checking never makes it slide out. A try is an event of the machine's owner, not an incident: the part and its
 * announcement hold through the tries of one outage (Reconnecting and Checking change places at every try), and say it once.
 *
 * - a tab that waits reads nothing in Statuses for 10 s, whatever the tries say (Reconnecting or Checking); then it reads what main says;
 * - Unreachable and Needs Check are on the bar at once, and stay on it through the Checking of the try that follows;
 * - a tab that leaves the waiting list before 10 s, and comes back, counts its 10 s afresh;
 * - the announcement of a machine is one key for its Reconnecting, its Checking and its Unreachable (one outage, said once), another
 *   for Needs Check;
 * - the part on the bar draws Unreachable red and every other word amber (Needs Check is amber, as it is in the fold, the toast and the header).
 *
 * Mutants this must catch: a part at once for a tab that has waited a second (Reconnecting or Checking); the 10 s counted from the machine's
 * `since` (which every try renews); the key that follows the word (a line said at every try); Unreachable held behind the 10 s; Checking
 * the part's own news after Unreachable (it leaves the bar for the try).
 */
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { EMPTY_REACH_VIEW, type ReachView, type ReachViewState } from '../../../src/shared/reach-view'
import { APP_NAME } from '../../../src/shared/app-name'

const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { machinePartsOf, listenForLinkRetry, _resetLinkRetryForTest, useLinkRetryStore, LINK_WAIT_MS } = await import('../../../src/renderer/lib/linkRetry')
const { announcementsOf, machineStatusPart, newAnnouncements } = await import('../../../src/renderer/lib/titleStatus')
const { default: MachineOutPart } = await import('../../../src/renderer/components/MachineOutPart')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const DID = 'did-build'
const BOX = { did: DID, name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const tab = (id: string): any => ({
  id, label: `tab ${id}`, workingDirectory: '~/w', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID, sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/w' },
})
const view = (over: Partial<ReachView> = {}): ReachView => ({ ...EMPTY_REACH_VIEW, ...over })
const machine = (state: ReachViewState, since = 1): ReachView['machines'][number] => ({ did: DID, state, since })

/** The parts the bar would be drawn from now: the store's own words with the view main last sent. */
function partsNow(reach: ReachView, tabs: string[] = ['t1']) {
  return machinePartsOf({
    reach, incidents: {}, waited: useLinkRetryStore.getState().waited, sessions: tabs.map(tab), machines: [BOX], heldLinks: {}, cards: null, platform: 'win32',
  })
}

let stop: () => void
beforeEach(() => {
  vi.useFakeTimers()
  _resetLinkRetryForTest()
  _resetReachForTest()
  useSessionStore.setState({ sessions: [tab('t1')], activeSessionId: null })
  stop = listenForLinkRetry({ onLinkRetry: () => () => {} })
})
afterEach(() => {
  stop()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  vi.useRealTimers()
})

describe('what slides Statuses out for a machine tabs wait for', () => {
  it.each(['reconnecting', 'checking'] as const)('a tab that waits on a machine that is %s: nothing for 10 s, then the machine\'s word', (state) => {
    const v = view({ machines: [machine(state)], waiting: ['t1'] })
    applyReachView(v)
    expect(partsNow(v)).toEqual([])
    vi.advanceTimersByTime(LINK_WAIT_MS - 1)
    expect(partsNow(v)).toEqual([])
    vi.advanceTimersByTime(1)
    expect(partsNow(v)).toMatchObject([{ key: DID, state }])
  })

  it('the 10 s are the tab\'s own wait, not a try\'s: Reconnecting and Checking change places at every try and the count goes on', () => {
    applyReachView(view({ machines: [machine('checking', 100)], waiting: ['t1'] }))
    vi.advanceTimersByTime(4000)
    applyReachView(view({ machines: [machine('reconnecting', 4100)], waiting: ['t1'] }))
    vi.advanceTimersByTime(4000)
    applyReachView(view({ machines: [machine('checking', 8100)], waiting: ['t1'] }))
    vi.advanceTimersByTime(2000)
    expect(partsNow(view({ machines: [machine('checking', 8100)], waiting: ['t1'] }))).toMatchObject([{ state: 'checking' }])
  })

  it('a tab that is back before 10 s, and waits again, counts its 10 s afresh', () => {
    applyReachView(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    vi.advanceTimersByTime(9000)
    applyReachView(view({}))
    vi.advanceTimersByTime(5000)
    const again = view({ machines: [machine('reconnecting')], waiting: ['t1'] })
    applyReachView(again)
    vi.advanceTimersByTime(9000)
    expect(partsNow(again)).toEqual([])
    vi.advanceTimersByTime(1000)
    expect(partsNow(again)).toMatchObject([{ state: 'reconnecting' }])
  })

  it.each(['unreachable', 'needs-check'] as const)('%s is on the bar at once, and the Checking of the try that follows keeps it there', (state) => {
    const out = view({ machines: [machine(state)], waiting: ['t1'] })
    applyReachView(out)
    expect(partsNow(out)).toMatchObject([{ state }])
    const trying = view({ machines: [machine('checking', 2)], waiting: ['t1'] })
    applyReachView(trying)
    expect(partsNow(trying)).toMatchObject([{ state: 'checking' }])
  })

  it('a kept tab with no remoteDid finds its machine by its target, as the part does: Unreachable puts it on the bar at once', () => {
    const bare = { ...tab('t1'), remoteDid: undefined }
    useSessionStore.setState({ sessions: [bare], activeSessionId: null })
    useHostAccountsStore.setState({ machines: [BOX] } as never)
    const out = view({ machines: [machine('unreachable')], waiting: ['t1'] })
    applyReachView(out)
    expect(useLinkRetryStore.getState().waited).toEqual({ t1: true })
    const parts = machinePartsOf({ reach: out, incidents: {}, waited: useLinkRetryStore.getState().waited, sessions: [bare], machines: [BOX], heldLinks: {}, cards: null, platform: 'win32' })
    expect(parts).toMatchObject([{ key: DID, state: 'unreachable' }])
  })

  it('a tab that left the waiting list is let go: no timer is left to put it on the bar', () => {
    applyReachView(view({ machines: [machine('reconnecting')], waiting: ['t1'] }))
    applyReachView(view({}))
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(LINK_WAIT_MS * 2)
    expect(useLinkRetryStore.getState().waited).toEqual({})
  })
})

describe('what the live region says of a machine', () => {
  const saysOf = (state: string) => announcementsOf([{ id: 'aicc', label: APP_NAME, on: true, parts: [machineStatusPart({ key: DID, name: 'build-box', word: state, state })] }])

  it('one key for a machine\'s Reconnecting and Checking: a try says nothing again', () => {
    expect(saysOf('reconnecting')[0].key).toBe(saysOf('checking')[0].key)
  })

  it('Reconnecting, Checking and Unreachable are one line for the outage, and Needs Check is a line of its own', () => {
    const keys = ['reconnecting', 'checking', 'unreachable', 'needs-check'].map((s) => saysOf(s)[0].key)
    expect(new Set(keys.slice(0, 3)).size).toBe(1)
    expect(keys[3]).not.toBe(keys[0])
  })

  it('an outage whose tries go Unreachable, Checking, Unreachable, Checking, Unreachable is said once', () => {
    let spoken = new Set<string>()
    const said: string[] = []
    for (const state of ['unreachable', 'checking', 'unreachable', 'checking', 'unreachable']) {
      const r = newAnnouncements(spoken, saysOf(state))
      spoken = r.spoken
      said.push(...r.say.map((a) => a.say))
    }
    expect(said).toEqual(['build-box unreachable'])
  })
})

describe('the part on the bar draws what main says', () => {
  const toneOf = (state: ReachViewState): string | null => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    useHostAccountsStore.setState({ machines: [BOX] } as never)
    applyReachView(view({ machines: [machine(state)], waiting: ['t1'] }))
    act(() => { root.render(<MachineOutPart onOpenServices={() => {}} />) })
    const part = el.querySelector('[data-testid="status-out-machine"]')
    const tone = part?.getAttribute('data-tone') ?? null
    act(() => { root.unmount() })
    el.remove()
    return tone
  }

  it('Unreachable is red; Needs Check, Reconnecting and Checking are amber', () => {
    expect(toneOf('unreachable')).toBe('down')
    expect(toneOf('needs-check')).toBe('warn')
    vi.advanceTimersByTime(LINK_WAIT_MS)
    expect(toneOf('reconnecting')).toBe('warn')
    expect(toneOf('checking')).toBe('warn')
  })
})
