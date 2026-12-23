// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 7, owed item 1): the title bar's Statuses counts a machine that only left-running cards wait on.
 *
 * Before: the part was worked out from tabs alone (lib/linkRetry.ts machinePartsOf), so a machine that no tab waits for but that cards
 * wait on, and that the app's one owner of the tries reads as Unreachable or Needs Check, never slid Statuses out: the card said it and
 * the title bar did not. The owner's rule is that one state says one thing in every place that says it.
 *
 * Now (the same rules as for a tab that waits, scope section 5):
 * - Unreachable and Needs Check are news at once, one entry for each machine however many cards (or tabs) wait there;
 * - Reconnecting and Checking alone are not news (a try is never news), but a Checking that follows an Unreachable keeps the entry;
 * - a card whose session ended (Ended stays), a card of a session kept under tmux (no device id), a card whose machine the app does not
 *   hold, and a card that is open as a tab are not waiting on anything and make no entry;
 * - Reconnect on the entry presses each card through main's one door (the card's id), and never starts a tab.
 *
 * Mutants this must catch: a part built from tabs alone; a part for each card; a part for a Checking; a part for an Ended card; a part
 * for a machine the app has not added (named This computer); a Reconnect that presses nothing.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import type { DetachedRemote } from '../../../src/shared/types'
import { EMPTY_REACH_VIEW, type ReachView, type ReachViewState } from '../../../src/shared/reach-view'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const reconnectHeld = vi.fn<[string], Promise<string>>(() => Promise.resolve('started'))
Object.defineProperty(window, 'electronAPI', {
  writable: true,
  configurable: true,
  value: { pty: { reconnectHeld, onRemoteReach: () => () => {}, readRemoteReach: () => Promise.resolve(EMPTY_REACH_VIEW) } },
})

const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { listenForLinkRetry, _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')
const { default: MachineOutPart } = await import('../../../src/renderer/components/MachineOutPart')

const DID = 'did-build'
const OTHER = 'did-other'
const BOX = { did: DID, name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const card = (id: string, over: Partial<DetachedRemote> = {}): DetachedRemote => ({
  sessionId: id, configId: 'cfg', host: 'build-box', username: 'dev', remotePath: '~/w', mux: 'helper', did: DID, label: `card ${id}`, detachedAt: 1, ...over,
})
const tab = (id: string): any => ({
  id, label: `tab ${id}`, workingDirectory: '~/w', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID, sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/w' },
})
const say = (state: ReachViewState | null, extra: Partial<ReachView> = {}, did = DID): ReachView => {
  const v = { ...EMPTY_REACH_VIEW, ...(state ? { machines: [{ did, state, since: 1, how: 'silent' as const }] } : {}), ...extra }
  applyReachView(v)
  return v
}

let host: HTMLDivElement
let root: Root
let stop: () => void
const mount = (): void => { act(() => { root.render(<MachineOutPart onOpenServices={() => {}} />) }) }
const parts = (): HTMLElement[] => [...host.querySelectorAll('[data-testid="status-out-machine"]')] as HTMLElement[]
const words = (): string[] => [...host.querySelectorAll('[data-testid="status-out-machine-state"]')].map((e) => e.textContent ?? '')

beforeEach(() => {
  vi.useFakeTimers()
  reconnectHeld.mockClear()
  _resetLinkRetryForTest()
  _resetReachForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useDetachedRemotesStore.setState({ entries: [] })
  useHostAccountsStore.setState({ machines: [BOX] } as never)
  stop = listenForLinkRetry({ onLinkRetry: () => () => {} })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
  stop()
  useDetachedRemotesStore.setState({ entries: [] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  vi.useRealTimers()
})

describe('a machine that only left-running cards wait on', () => {
  it.each([['unreachable', 'Unreachable', 'down'], ['needs-check', 'Needs Check', 'warn']] as const)('%s is on the bar at once, as it is for a tab that waits', (state, word, tone) => {
    useDetachedRemotesStore.setState({ entries: [card('c1')] })
    say(state)
    mount()
    expect(parts()).toHaveLength(1)
    expect(words()).toEqual([word])
    expect(parts()[0].getAttribute('data-tone')).toBe(tone)
    expect(host.querySelector('[data-testid="status-out-machine-name"]')?.textContent).toBe('build-box')
  })

  it('one entry for the machine however many cards wait there, and the entry names them', () => {
    useDetachedRemotesStore.setState({ entries: [card('c1'), card('c2'), card('c3')] })
    say('unreachable')
    mount()
    expect(parts()).toHaveLength(1)
    expect(host.querySelector('[data-testid="status-out-session-name"]')?.textContent).toBe('3 sessions')
  })

  it('one entry for the machine when a tab waits there too', () => {
    useDetachedRemotesStore.setState({ entries: [card('c1')] })
    useSessionStore.setState({ sessions: [tab('t1')], activeSessionId: null })
    say('unreachable', { waiting: ['t1'] })
    mount()
    expect(parts()).toHaveLength(1)
    expect(host.querySelector('[data-testid="status-out-session-name"]')?.textContent).toBe('2 sessions')
  })

  it('the quick tries and a try alone are not news: Reconnecting and Checking slide nothing out', () => {
    useDetachedRemotesStore.setState({ entries: [card('c1')] })
    say('reconnecting')
    mount()
    expect(parts()).toHaveLength(0)
    act(() => { say('checking') })
    expect(parts()).toHaveLength(0)
  })

  it('the Checking of the try that follows an Unreachable keeps the entry, and it leaves when the machine answers', () => {
    useDetachedRemotesStore.setState({ entries: [card('c1')] })
    say('unreachable')
    mount()
    expect(words()).toEqual(['Unreachable'])
    act(() => { say('checking') })
    expect(parts()).toHaveLength(1)
    expect(words()).toEqual(['Checking'])
    act(() => { say(null) })
    expect(parts()).toHaveLength(0)
  })

  it('a card whose session ended, a tmux card, a card of a machine the app does not hold and a card open as a tab make no entry', () => {
    useDetachedRemotesStore.setState({
      entries: [card('ended'), card('tmux', { mux: 'tmux', did: undefined }), card('stranger', { did: OTHER }), card('open')],
    })
    useSessionStore.setState({ sessions: [tab('open')], activeSessionId: null })
    act(() => { applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state: 'unreachable', since: 1 }, { did: OTHER, state: 'unreachable', since: 1 }], cards: { ready: [], ended: ['ended'] } }) })
    mount()
    expect(parts()).toHaveLength(0)
  })

  it('Reconnect on the entry presses each card by its id through main\'s one door', async () => {
    useDetachedRemotesStore.setState({ entries: [card('c1'), card('c2')] })
    say('unreachable')
    mount()
    const button = host.querySelector('[data-testid="status-out-reconnect"]') as HTMLButtonElement
    expect(button).toBeTruthy()
    await act(async () => { button.click() })
    expect(reconnectHeld.mock.calls.map((c) => c[0]).sort()).toEqual(['c1', 'c2'])
  })

  it('the session text of an entry that holds only cards is the one session element, switched off: it opens no tab', () => {
    useDetachedRemotesStore.setState({ entries: [card('c1')] })
    say('unreachable')
    mount()
    const all = host.querySelectorAll('[data-testid="status-out-session-name"]')
    expect(all).toHaveLength(1)
    const text = all[0] as HTMLElement
    expect(text.textContent).toBe('card c1')
    // One intrinsic button in both cases, so the feature map counts the element it always counted (the count never rises).
    expect(text.tagName).toBe('BUTTON')
    expect(text.getAttribute('aria-disabled')).toBe('true')
    expect(text.getAttribute('tabindex')).toBe('-1')
    expect(text.getAttribute('title')).toBe('card c1')
    act(() => { text.click() })
    expect(useSessionStore.getState().activeSessionId).toBeNull()
  })

  it('the session text of an entry with a tab is the same element, on, and it opens that tab', () => {
    useSessionStore.setState({ sessions: [tab('t1')], activeSessionId: null })
    say('unreachable', { waiting: ['t1'] })
    mount()
    const text = host.querySelector('[data-testid="status-out-session-name"]') as HTMLElement
    expect(text.tagName).toBe('BUTTON')
    expect(text.hasAttribute('aria-disabled')).toBe(false)
    expect(text.getAttribute('title')).toBe('Open tab t1')
  })
})
