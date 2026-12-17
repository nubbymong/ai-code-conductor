// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): the
 * window's end of a tab's retry (renderer/lib/linkRetry.ts), with fake timers.
 *
 * - `retrying`, then no `back` for 10 s: the incident shows Reconnecting, by
 *   ONE timeout for that incident. `back` before that (9 s) shows nothing and
 *   leaves no timer. `gaveup` shows Unreachable at once. A word of an earlier
 *   terminal is not the tab's now.
 * - A tab that leaves the session store clears its incident and its timeout.
 * - Several tabs on one machine read "2 sessions"; the first, in tab order, is
 *   the one a press opens. A tab on this computer is on This computer; a tab on
 *   another machine is on the machine sessionMachine gives.
 * - Reconnect: a tab on this computer calls reconnectHeldTab; a tab on another
 *   machine calls routeActionRun 'check' (their doors, mocked here).
 *
 * Mutants this must catch: the wait dropped; the timeout left armed after `back`;
 * a second timeout for a second `retrying` of the same incident; an earlier
 * terminal's word taken; a removed tab's incident kept; the machine of a local tab
 * read as a machine; Reconnect on the wrong door.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LinkRetryWord } from '../../../src/shared/link-retry'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { HELPER_HEALTH_THIS_COMPUTER } from '../../../src/shared/service-health'

const door = vi.hoisted(() => ({
  reconnectHeldTab: vi.fn(async (_id: string) => undefined),
  routeRun: vi.fn(),
  routeActionRun: vi.fn((_action: string, _id: string, _deps: unknown) => door.routeRun),
}))
vi.mock('../../../src/renderer/utils/heldLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/utils/heldLink')>()),
  reconnectHeldTab: door.reconnectHeldTab,
}))
vi.mock('../../../src/renderer/lib/routeStateToast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/lib/routeStateToast')>()),
  routeActionRun: door.routeActionRun,
  appRouteActionDeps: () => ({ tag: 'app-deps' }),
}))

const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const {
  LINK_WAIT_MS, _resetLinkRetryForTest, linkRetryWord, listenForLinkRetry, machinePartsOf, partSessionText, reconnectPart, useLinkRetryStore,
} = await import('../../../src/renderer/lib/linkRetry')

const word = (sessionId: string, w: LinkRetryWord['word'], terminal = 1): LinkRetryWord => ({ sessionId, terminal, word: w })
const incident = (id: string) => useLinkRetryStore.getState().incidents[id]

function tab(id: string, label: string, remote?: { did: string }): any {
  return {
    id, label, workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1,
    sessionType: remote ? 'ssh' : 'local',
    ...(remote ? { sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: remote.did } : {}),
  }
}

const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView

beforeEach(() => {
  vi.useFakeTimers()
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  door.reconnectHeldTab.mockClear()
  door.routeActionRun.mockClear()
  door.routeRun.mockClear()
})
afterEach(() => {
  _resetLinkRetryForTest()
  vi.useRealTimers()
})

describe('an incident of a tab', () => {
  it('retrying, then nothing for 10 s: Reconnecting, from one timeout', () => {
    linkRetryWord(word('t1', 'retrying'))
    expect(incident('t1')).toMatchObject({ word: 'retrying', shown: false })
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(LINK_WAIT_MS - 1)
    expect(incident('t1').shown).toBe(false)
    vi.advanceTimersByTime(1)
    expect(incident('t1')).toMatchObject({ word: 'retrying', shown: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('back at 9 s shows nothing and leaves no timer', () => {
    linkRetryWord(word('t1', 'retrying'))
    vi.advanceTimersByTime(9_000)
    linkRetryWord(word('t1', 'back'))
    expect(incident('t1')).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    expect(incident('t1')).toBeUndefined()
  })

  it('a second retrying of the same incident does not arm a second timeout', () => {
    linkRetryWord(word('t1', 'retrying'))
    vi.advanceTimersByTime(3_000)
    linkRetryWord(word('t1', 'retrying'))
    expect(vi.getTimerCount()).toBe(1)
    // The 10 s run from the first retrying of the incident.
    vi.advanceTimersByTime(7_000)
    expect(incident('t1').shown).toBe(true)
  })

  it('gaveup shows Unreachable at once, with no timer; a Reconnect that retries shows Reconnecting at once', () => {
    linkRetryWord(word('t1', 'retrying'))
    linkRetryWord(word('t1', 'gaveup'))
    expect(incident('t1')).toMatchObject({ word: 'gaveup', shown: true })
    expect(vi.getTimerCount()).toBe(0)
    linkRetryWord(word('t1', 'retrying'))
    expect(incident('t1')).toMatchObject({ word: 'retrying', shown: true })
    expect(vi.getTimerCount()).toBe(0)
    linkRetryWord(word('t1', 'back'))
    expect(incident('t1')).toBeUndefined()
  })

  it('a word of an earlier terminal is not the tab\'s now, and a later terminal\'s takes over', () => {
    linkRetryWord(word('t1', 'gaveup', 5))
    linkRetryWord(word('t1', 'back', 4))
    expect(incident('t1')).toMatchObject({ word: 'gaveup', terminal: 5 })
    linkRetryWord(word('t1', 'back', 6))
    expect(incident('t1')).toBeUndefined()
  })

  it('a tab that leaves the session store clears its incident and its timeout', () => {
    useSessionStore.setState({ sessions: [tab('t1', 'demo-session'), tab('t2', 'other')] })
    const off = listenForLinkRetry({ onLinkRetry: () => () => {} })
    linkRetryWord(word('t1', 'retrying'))
    linkRetryWord(word('t2', 'gaveup'))
    expect(vi.getTimerCount()).toBe(1)
    useSessionStore.setState({ sessions: [tab('t2', 'other')] })
    expect(incident('t1')).toBeUndefined()
    expect(incident('t2')).toBeDefined()
    expect(vi.getTimerCount()).toBe(0)
    off()
  })

  it('the listener is set up once; its disposer lets go of the words and the store', () => {
    const unsub = vi.fn()
    let send: (w: LinkRetryWord) => void = () => {}
    const api = { onLinkRetry: vi.fn((cb: (w: LinkRetryWord) => void) => { send = cb; return unsub }) }
    const off = listenForLinkRetry(api)
    expect(api.onLinkRetry).toHaveBeenCalledTimes(1)
    send(word('t1', 'gaveup'))
    expect(incident('t1')).toBeDefined()
    off()
    expect(unsub).toHaveBeenCalledTimes(1)
  })
})

describe('the machine part of an incident', () => {
  const shown = (sessions: any[], extra: Partial<Parameters<typeof machinePartsOf>[0]> = {}) => machinePartsOf({
    incidents: useLinkRetryStore.getState().incidents,
    sessions,
    machines: [BUILD_BOX],
    heldLinks: {},
    cards: null,
    platform: 'win32',
    ...extra,
  })

  it('nothing before the 10 s, Reconnecting after, Unreachable at the give-up', () => {
    const sessions = [tab('t1', 'demo-session', { did: 'did-build' })]
    linkRetryWord(word('t1', 'retrying'))
    expect(shown(sessions)).toEqual([])
    vi.advanceTimersByTime(LINK_WAIT_MS)
    expect(shown(sessions)).toMatchObject([{ key: 'did-build', state: 'reconnecting', word: 'Reconnecting' }])
    linkRetryWord(word('t1', 'gaveup'))
    expect(shown(sessions)).toMatchObject([{ key: 'did-build', state: 'unreachable', word: 'Unreachable' }])
  })

  it('a tab on another machine is on the machine sessionMachine gives, named as the Machines page names it', () => {
    linkRetryWord(word('t1', 'gaveup'))
    const [part] = shown([tab('t1', 'demo-session', { did: 'did-build' })])
    expect(part).toMatchObject({ key: 'did-build', name: 'build-box', kind: 'ubuntu' })
    expect(part.tabs).toEqual([{ id: 't1', name: 'demo-session' }])
    expect(partSessionText(part)).toBe('demo-session')
  })

  it('a tab on this computer is on This computer, only while its link is held (up or off)', () => {
    linkRetryWord(word('t1', 'gaveup'))
    const local = [tab('t1', 'demo-session')]
    expect(shown(local)).toEqual([])
    const [part] = shown(local, { heldLinks: { t1: { terminal: 1, off: true, pressed: false } } })
    expect(part).toMatchObject({ key: HELPER_HEALTH_THIS_COMPUTER, name: 'This computer', state: 'unreachable' })
  })

  it('a session name is the user\'s name for it when it has one', () => {
    linkRetryWord(word('t1', 'gaveup'))
    const named = { ...tab('t1', 'config-label', { did: 'did-build' }), customName: '  my work  ' }
    expect(shown([named])[0].tabs).toEqual([{ id: 't1', name: 'my work' }])
  })

  it('two tabs on one machine read "2 sessions", the first in tab order first', () => {
    linkRetryWord(word('t2', 'gaveup'))
    linkRetryWord(word('t1', 'gaveup'))
    const sessions = [tab('t2', 'second', { did: 'did-build' }), tab('t1', 'first', { did: 'did-build' })]
    const parts = shown(sessions)
    expect(parts).toHaveLength(1)
    expect(parts[0].tabs.map((t) => t.id)).toEqual(['t2', 't1'])
    expect(partSessionText(parts[0])).toBe('2 sessions')
  })

  it('an incident of a tab that is not open, or on no added machine, is no part', () => {
    linkRetryWord(word('gone', 'gaveup'))
    linkRetryWord(word('t9', 'gaveup'))
    expect(shown([{ ...tab('t9', 'nowhere', { did: 'did-other' }), sshConfig: { host: 'other-box', port: 22, username: 'dev' } }])).toEqual([])
  })
})

describe('Reconnect on a machine part', () => {
  it('a tab on this computer calls reconnectHeldTab', () => {
    linkRetryWord(word('t1', 'gaveup'))
    const [part] = machinePartsOf({
      incidents: useLinkRetryStore.getState().incidents, sessions: [tab('t1', 'demo-session')], machines: [], heldLinks: { t1: {} }, cards: null, platform: 'win32',
    })
    reconnectPart(part)
    expect(door.reconnectHeldTab).toHaveBeenCalledWith('t1')
    expect(door.routeActionRun).not.toHaveBeenCalled()
  })

  it('a tab on another machine calls routeActionRun check, and runs it', () => {
    linkRetryWord(word('t1', 'gaveup'))
    const [part] = machinePartsOf({
      incidents: useLinkRetryStore.getState().incidents, sessions: [tab('t1', 'demo-session', { did: 'did-build' })], machines: [BUILD_BOX], heldLinks: {}, cards: null, platform: 'win32',
    })
    reconnectPart(part)
    expect(door.routeActionRun).toHaveBeenCalledWith('check', 't1', { tag: 'app-deps' })
    expect(door.routeRun).toHaveBeenCalledTimes(1)
    expect(door.reconnectHeldTab).not.toHaveBeenCalled()
  })
})
