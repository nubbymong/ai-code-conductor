// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): the
 * session rule. A machine or helper that stops answering is news on the title
 * bar only while a session of the user's is open there; its card in the
 * Services overlay says it either way.
 *
 * Pure, on servicesModel (helperCards, tabMachineKey) and the machine part
 * (lib/linkRetry.ts machinePartsOf), and on the Services part itself:
 * - a remote card that needs a check, or is unreachable, with no tab there gives
 *   no machine part and no beat on Services. With a tab open there, only a card
 *   whose unreachable comes from a LOST LINK (a tab gave up its link there, no link
 *   to a holder is open now and no Check answered after it: the card's linkLost),
 *   and only for a tab that has itself ended, gives the machine part, Unreachable:
 *   a card that needs a check (another build's helper), a failed or missing helper
 *   on this computer, a Check that failed with no link lost (reachable false alone,
 *   which no later link clears), and a card read that is older than a tab's link
 *   give nothing, because no link was lost;
 * - a helper with holders, none of them an older helper, none answering after
 *   it did before reads "not reporting" on its card, and gives the amber
 *   machine part "Not reporting" only with a tab there; a report back clears it,
 *   and a first read that has not come yet is not news;
 * - This computer counts only with a local tab whose link its helper holds (up
 *   or off);
 * - the Services part never beats for a card: the part says it, not Services.
 *
 * Mutants this must catch: a machine with no tab open counted; the Services beat
 * kept; "not reporting" drawn for a first read, an older helper, a helper that
 * answers, or after a report back; a local tab with no held link counted; a card
 * that needs a check, a failed helper, a failed Check alone, a link held, or a live tab,
 * drawn Unreachable.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, HelperHealthEvent, HelperHealthMachine, HelperHealthSnapshot } from '../../../src/shared/service-health'
import { createInitialHealth, HELPER_HEALTH_THIS_COMPUTER } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { helperCards, tabMachineKey } from '../../../src/renderer/components/services/servicesModel'
import { machinePartsOf } from '../../../src/renderer/lib/linkRetry'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const NOW = 1_765_200_000_000

function reading(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null,
    ...over,
  }
}

function added(over: Partial<RemoteMachineView> & { did: string }): RemoteMachineView {
  return {
    kind: 'ubuntu', os: 'Ubuntu', arch: 'x86-64', reachable: true, label: 'build-box', name: 'dev@build-box:22', target: 'dev@build-box:22',
    checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.3.0', inUse: 1,
    ...over,
  } as RemoteMachineView
}

function status(): MachineStatus {
  return { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
}

const event = (machine: string, kind: HelperHealthEvent['kind']): HelperHealthEvent => ({ ts: NOW - 1000, machine, kind, held: 1 })

/** The cards for a computer whose own helper answers, and the given machines and readings. */
function cardsOf(o: { machines?: RemoteMachineView[]; readings?: HelperHealthMachine[]; events?: HelperHealthEvent[]; local?: Partial<HelperHealthMachine>; endedTabs?: ReadonlyMap<string, number> } = {}) {
  const helpers: HelperHealthSnapshot = {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [reading({ id: HELPER_HEALTH_THIS_COMPUTER, holders: 1, answered: 1, held: 1, ...o.local }), ...(o.readings ?? [])],
    events: o.events ?? [],
  }
  return helperCards({ helpers, status: status(), machines: o.machines ?? [], platform: 'win32', ...(o.endedTabs ? { endedTabs: o.endedTabs } : {}) })
}

function tab(id: string, label: string, remote?: { did: string }): any {
  return {
    id, label, workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1,
    sessionType: remote ? 'ssh' : 'local',
    ...(remote ? { sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: remote.did } : {}),
  }
}

const REMOTE_TAB = tab('t1', 'demo-session', { did: 'did-build' })
/** The same tab once its terminal has ended (the lost link's last word: it exited). */
const ENDED_TAB = { ...REMOTE_TAB, ptyExited: true }
const LOCAL_TAB = tab('t2', 'local-session')

function partsOf(cards: ReturnType<typeof cardsOf>, sessions: any[], machines: RemoteMachineView[], heldLinks: Record<string, unknown> = {}) {
  return machinePartsOf({ incidents: {}, sessions, machines, heldLinks, cards, platform: 'win32' })
}

describe('tabMachineKey', () => {
  const BUILD = added({ did: 'did-build' })

  it('a tab on an added machine is that machine\'s key', () => {
    expect(tabMachineKey(REMOTE_TAB, [BUILD], {})).toBe('did-build')
    expect(tabMachineKey(tab('t3', 'another', { did: 'did-build' }), [BUILD], {})).toBe('did-build')
  })

  it('a tab on this computer has a key only while its helper holds its link (up or off)', () => {
    expect(tabMachineKey(LOCAL_TAB, [BUILD], {})).toBeNull()
    expect(tabMachineKey(LOCAL_TAB, [BUILD], { t2: { terminal: 1, off: false, pressed: false } })).toBe(HELPER_HEALTH_THIS_COMPUTER)
    expect(tabMachineKey(LOCAL_TAB, [BUILD], { t2: { terminal: 1, off: true, pressed: false } })).toBe(HELPER_HEALTH_THIS_COMPUTER)
  })

  it('a link held for a tab that is not open, and a tab on no added machine, have no key', () => {
    // The held link is by tab id: a tab that is not in the list is never asked about.
    expect(tabMachineKey(LOCAL_TAB, [BUILD], { gone: {} })).toBeNull()
    const nowhere = { ...tab('t9', 'nowhere', { did: 'did-other' }), sshConfig: { host: 'other-box', port: 22, username: 'dev' } }
    expect(tabMachineKey(nowhere, [BUILD], {})).toBeNull()
  })
})

describe.each([
  ['unreachable', { reachable: false }],
  ['needs check', { checked: false }],
])('a remote card that reads %s', (word, over) => {
  const machines = [added({ did: 'did-build', ...over })]
  const cards = () => cardsOf({ machines })

  it('says it on its card, whichever tab is open (the overlay still reads it)', () => {
    const c = cards().find((x) => x.key === 'did-build')!
    expect(c.state).toEqual({ tone: 'needs', word })
  })

  it('with no tab open there gives no machine part', () => {
    expect(partsOf(cards(), [], machines)).toEqual([])
    // A tab on this computer, or on another machine, is not a tab there.
    expect(partsOf(cards(), [LOCAL_TAB], machines, { t2: {} })).toEqual([])
  })
})

describe('a remote machine whose link was lost, with a tab open there', () => {
  // A tab gave up its link there (main's note: lostAt, with no holder linked now), no Check has answered
  // after it, and a tab is still open here, ended: the card's unreachable is a lost link (linkLost).
  const machines = [added({ did: 'did-build', inUse: 0 })]
  const lostReading = (over: Partial<HelperHealthMachine> = {}) => reading({ id: 'did-build', holders: 0, lostAt: NOW - 1000, ...over })
  const ended = new Map([['did-build', 1]])
  const cards = () => cardsOf({ machines, readings: [lostReading()], endedTabs: ended })

  it('reads Unreachable on its card, and says the unreachable is a lost link', () => {
    const c = cards().find((x) => x.key === 'did-build')!
    expect(c.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(c.linkLost).toBe(true)
  })

  it('gives the machine part, Unreachable, for a tab that has ended, naming the machine and the session, with Reconnect', () => {
    const parts = partsOf(cards(), [ENDED_TAB], machines)
    expect(parts).toMatchObject([{ key: 'did-build', name: 'build-box', kind: 'ubuntu', state: 'unreachable', word: 'Unreachable', machines: 1, tabs: [{ id: 't1', name: 'demo-session', machine: 'did-build', reconnect: true }] }])
  })

  it('gives nothing for a tab that is alive: no link was lost for it, and a card read may be older than its link', () => {
    expect(partsOf(cards(), [REMOTE_TAB], machines)).toEqual([])
  })

  it('gives nothing for a tab that never started', () => {
    expect(partsOf(cards(), [{ ...ENDED_TAB, neverStarted: true }], machines)).toEqual([])
  })

  it('gives nothing once the app holds a link to a holder there again (the link came back)', () => {
    const linked = cardsOf({ machines, readings: [lostReading({ holders: 1, answered: 1, held: 1 })], endedTabs: ended })
    const c = linked.find((x) => x.key === 'did-build')!
    expect(c.running).toBe(true)
    expect(c.linkLost).toBe(false)
    expect(partsOf(linked, [ENDED_TAB], machines)).toEqual([])
  })

  it('gives nothing once a Check has answered after the loss (the machine is reached again)', () => {
    const rechecked = [added({ did: 'did-build', inUse: 0, lastCheck: { at: NOW, ok: true } })]
    const c = cardsOf({ machines: rechecked, readings: [lostReading()], endedTabs: ended }).find((x) => x.key === 'did-build')!
    expect(c.linkLost).toBe(false)
    expect(partsOf([c], [ENDED_TAB], rechecked)).toEqual([])
  })

  it('names only the tabs that have ended, and says Reconnect only for them', () => {
    const live = tab('t5', 'live-session', { did: 'did-build' })
    const parts = partsOf(cards(), [live, ENDED_TAB], machines)
    expect(parts).toHaveLength(1)
    expect(parts[0].tabs).toEqual([{ id: 't1', name: 'demo-session', machine: 'did-build', reconnect: true }])
  })
})

describe('a remote card that reads unreachable only because its last Check failed, with a tab open there', () => {
  // `reachable` is false after any Check that could not reach the machine, and a later link never clears it.
  // A Check that failed in a short network drop, then a link that came back and a program the user ended
  // later: the tab has ended, no holder is linked, and the machine is well. No link was lost.
  const machines = [added({ did: 'did-build', reachable: false })]

  it('says unreachable on its card, and does not say it is a lost link', () => {
    const c = cardsOf({ machines }).find((x) => x.key === 'did-build')!
    expect(c.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(c.linkLost).toBe(false)
  })

  it('gives no machine part for a tab that has ended, with no holder linked', () => {
    expect(partsOf(cardsOf({ machines }), [ENDED_TAB], machines)).toEqual([])
  })

})

describe('a link lost, then a Check that fails', () => {
  // linkLost reads the loss itself (lostAt, no holder linked now, no Check has ANSWERED since, an ended tab), not
  // the card's word: a Check that could not reach the machine is no answer, and the machine is still lost. The
  // part stays, so Reconnect pressed on a machine that is still down does not make it vanish.
  const machines = [added({ did: 'did-build', inUse: 0, reachable: false, lastSeen: NOW - 300_000, lastCheck: { at: NOW, ok: false } })]
  const lost = () => cardsOf({ machines, readings: [reading({ id: 'did-build', holders: 0, lostAt: NOW - 1000 })], endedTabs: new Map([['did-build', 1]]) })

  it('reads unreachable on its card, and still says a link was lost', () => {
    const c = lost().find((x) => x.key === 'did-build')!
    expect(c.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(c.linkLost).toBe(true)
  })

  it('keeps the machine part, Unreachable, with Reconnect, for the tab that has ended', () => {
    expect(partsOf(lost(), [ENDED_TAB], machines)).toMatchObject([{ key: 'did-build', state: 'unreachable', tabs: [{ id: 't1', reconnect: true }] }])
  })

  it('control: a Check that ANSWERED after the loss still clears it', () => {
    const answered = [added({ did: 'did-build', inUse: 0, reachable: true, lastSeen: NOW, lastCheck: { at: NOW, ok: true } })]
    const c = cardsOf({ machines: answered, readings: [reading({ id: 'did-build', holders: 0, lostAt: NOW - 1000 })], endedTabs: new Map([['did-build', 1]]) }).find((x) => x.key === 'did-build')!
    expect(c.linkLost).toBe(false)
  })
})

describe('a tab that is only waiting for a link', () => {
  // A tab in use with no link for over two minutes makes the card read unreachable (nothing came back), but no
  // tab has given up its link there (no lostAt): the default is that nothing has given up yet, so it is not a
  // lost link, and an ended tab on that machine reads nothing on the title bar. The card says it in Services.
  const machines = [added({ did: 'did-build', inUse: 1 })]
  const waiting = () => cardsOf({ machines, readings: [reading({ id: 'did-build', holders: 0, lostAt: null })], endedTabs: new Map([['did-build', 1]]) })

  it('reads unreachable on its card, and does not say a link was lost', () => {
    const c = waiting().find((x) => x.key === 'did-build')!
    expect(c.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(c.linkLost).toBe(false)
  })

  it('gives no machine part for a tab that has ended there', () => {
    expect(partsOf(waiting(), [ENDED_TAB], machines)).toEqual([])
  })
})

describe('a remote card that needs a check, with a tab open there', () => {
  // The machine holds another build's helper (after an update, until its next link replaces it): the
  // sessions run. The card says it in Services; the title bar says no link was lost.
  const machines = [added({ did: 'did-build', checked: false })]

  it('gives nothing, for a live tab or an ended one', () => {
    const cards = cardsOf({ machines })
    expect(cards.find((x) => x.key === 'did-build')!.state).toEqual({ tone: 'needs', word: 'needs check' })
    expect(partsOf(cards, [REMOTE_TAB], machines)).toEqual([])
    expect(partsOf(cards, [ENDED_TAB], machines)).toEqual([])
  })
})

describe('This computer\'s card that needs the user, with a held tab', () => {
  const held = { t2: { terminal: 1, off: false, pressed: false } }
  const stateOf = (cards: ReturnType<typeof cardsOf>) => cards.find((x) => x.key === HELPER_HEALTH_THIS_COMPUTER)!.state

  it.each([
    ['failed', 'failed'],
    ['not-installed', 'not installed'],
  ])('a helper %s gives no machine part: it is one incident (Services), not two', (live, word) => {
    // A row that is down says not installed where the status does, else failed (liveHelperState).
    const helperRow = { ...createInitialHealth('helper', 'Session helper', 'utility-process'), state: 'crashed' } as never
    const cards = helperCards({
      helpers: { capturedAt: NOW, since: NOW - 86_400_000, machines: [], events: [] },
      status: { ...status(), helper: { state: live, version: '0.3.0' } } as MachineStatus,
      machines: [],
      helperRow,
      platform: 'win32',
    })
    expect(stateOf(cards)).toEqual({ tone: 'needs', word })
    expect(partsOf(cards, [LOCAL_TAB], [], held)).toEqual([])
  })
})

describe('a helper that stops reporting', () => {
  const machines = [added({ did: 'did-build' })]
  /** The machine's helper holds a session and no holder answers, after one did. */
  const silent = (over: Partial<HelperHealthMachine> = {}) => reading({ id: 'did-build', holders: 1, answered: 0, held: 0, ...over })
  const cardOf = (cards: ReturnType<typeof cardsOf>, key = 'did-build') => cards.find((x) => x.key === key)!

  it('reads "not reporting" on its card once it has reported and no holder answers now', () => {
    const cards = cardsOf({ machines, readings: [silent()], events: [event('did-build', 'first-report'), event('did-build', 'no-report')] })
    expect(cardOf(cards).state).toEqual({ tone: 'needs', word: 'not reporting' })
  })

  it('gives the amber machine part "Not reporting" with a tab there, and none without one', () => {
    const cards = cardsOf({ machines, readings: [silent()], events: [event('did-build', 'no-report')] })
    expect(partsOf(cards, [], machines)).toEqual([])
    expect(partsOf(cards, [REMOTE_TAB], machines)).toMatchObject([{ key: 'did-build', state: 'not-reporting', word: 'Not reporting', tabs: [{ id: 't1', name: 'demo-session' }] }])
  })

  it('is not news before the first report has been read (no event yet)', () => {
    const cards = cardsOf({ machines, readings: [silent()], events: [] })
    expect(cardOf(cards).state).toEqual({ tone: 'ok', word: 'healthy' })
    expect(partsOf(cards, [REMOTE_TAB], machines)).toEqual([])
  })

  it('a report back clears it', () => {
    const cards = cardsOf({ machines, readings: [silent({ answered: 1, held: 1 })], events: [event('did-build', 'no-report'), event('did-build', 'report-back')] })
    expect(cardOf(cards).state).toEqual({ tone: 'ok', word: 'healthy' })
    expect(partsOf(cards, [REMOTE_TAB], machines)).toEqual([])
  })

  it('is not an older helper that never offered a report, nor a helper that answers', () => {
    const older = cardsOf({ machines, readings: [silent({ older: 1 })], events: [event('did-build', 'no-report')] })
    expect(cardOf(older).state.word).toBe('healthy')
    const answering = cardsOf({ machines, readings: [silent({ answered: 1 })], events: [event('did-build', 'no-report')] })
    expect(cardOf(answering).state.word).toBe('healthy')
  })

  it('on this computer: the machine part only with a tab whose link its helper holds', () => {
    const cards = cardsOf({ local: { answered: 0 }, events: [event(HELPER_HEALTH_THIS_COMPUTER, 'no-report')] })
    expect(cardOf(cards, HELPER_HEALTH_THIS_COMPUTER).state).toEqual({ tone: 'needs', word: 'not reporting' })
    expect(partsOf(cards, [LOCAL_TAB], [])).toEqual([])
    expect(partsOf(cards, [LOCAL_TAB], [], { t2: { terminal: 1, off: false, pressed: false } })).toMatchObject([
      { key: HELPER_HEALTH_THIS_COMPUTER, name: 'This computer', state: 'not-reporting', word: 'Not reporting', tabs: [{ id: 't2', name: 'local-session' }] },
    ])
  })

  it('Unreachable (a tab that gave up its link) outranks Not reporting on a machine', () => {
    const cards = cardsOf({ machines, readings: [silent()], events: [event('did-build', 'no-report')] })
    const parts = machinePartsOf({ incidents: { t1: { word: 'gaveup', terminal: 1, since: NOW, shown: true } }, sessions: [REMOTE_TAB], machines, heldLinks: {}, cards, platform: 'win32' })
    expect(parts).toMatchObject([{ state: 'unreachable' }])
  })

  it('a card that says unreachable while a holder answers is no Not reporting either: a machine whose Check failed but whose link is up says nothing', () => {
    const lost = [added({ did: 'did-build', reachable: false })]
    const cards = cardsOf({ machines: lost, readings: [silent()], events: [event('did-build', 'no-report')] })
    expect(cardOf(cards).state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(partsOf(cards, [ENDED_TAB], lost)).toEqual([])
  })
})

describe('the Services part and a card that needs the user', () => {
  let unmount: () => void
  afterEach(() => {
    unmount?.()
    vi.clearAllMocks()
    useSessionStore.setState({ sessions: [] })
  })

  function mockApi(machines: RemoteMachineView[]): void {
    const snap: DiagnosticsSnapshot = { capturedAt: 1, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }, { ...createInitialHealth('helper', 'Session helper', 'utility-process'), state: 'listening' }], log: [] }
    const held: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [reading({ id: HELPER_HEALTH_THIS_COMPUTER, holders: 1, answered: 1, held: 1 })], events: [] }
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: { get: vi.fn().mockResolvedValue(snap), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(held) },
      machines: { status: vi.fn().mockResolvedValue(status()), remote: { state: vi.fn().mockResolvedValue({ machines }) } },
    }
  }

  async function renderPill(): Promise<HTMLElement> {
    const { default: ConductorHealthPill } = await import('../../../src/renderer/components/ConductorHealthPill')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root: Root = createRoot(container)
    await act(async () => { root.render(React.createElement(ConductorHealthPill, { open: false, onOpen: () => {} })) })
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
    unmount = () => { act(() => { root.unmount() }); container.remove() }
    return container
  }

  it.each([
    ['with no tab open there', [] as any[]],
    ['with a tab open there (the machine part says it, not Services)', [REMOTE_TAB]],
  ])('does not beat, and stays green with its own word, for a machine that is unreachable %s', async (_name, sessions) => {
    useSessionStore.setState({ sessions })
    mockApi([added({ did: 'did-build', reachable: false })])
    const c = await renderPill()
    const part = c.querySelector('.cap-part') as HTMLElement
    expect(part.hasAttribute('data-needs')).toBe(false)
    expect(part.hasAttribute('data-tone')).toBe(false)
    expect(part.getAttribute('title')).toBe('Services: all running')
  })
})
