// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): the
 * session rule. A machine or helper that stops answering is news on the title
 * bar only while a session of the user's is open there; its card in the
 * Services overlay says it either way.
 *
 * Pure, on servicesModel (helperCards, machinesWithTabs) and the machine part
 * (lib/linkRetry.ts machinePartsOf), and on the Services part itself:
 * - a remote card that needs a check, or is unreachable, with no tab there gives
 *   no machine part and no beat on Services; the same card with a tab open
 *   there gives the machine part, Unreachable;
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
 * answers, or after a report back; a local tab with no held link counted.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, HelperHealthEvent, HelperHealthMachine, HelperHealthSnapshot } from '../../../src/shared/service-health'
import { createInitialHealth, HELPER_HEALTH_THIS_COMPUTER } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { helperCards, machinesWithTabs } from '../../../src/renderer/components/services/servicesModel'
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
function cardsOf(o: { machines?: RemoteMachineView[]; readings?: HelperHealthMachine[]; events?: HelperHealthEvent[]; local?: Partial<HelperHealthMachine> } = {}) {
  const helpers: HelperHealthSnapshot = {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [reading({ id: HELPER_HEALTH_THIS_COMPUTER, holders: 1, answered: 1, held: 1, ...o.local }), ...(o.readings ?? [])],
    events: o.events ?? [],
  }
  return helperCards({ helpers, status: status(), machines: o.machines ?? [], platform: 'win32' })
}

function tab(id: string, label: string, remote?: { did: string }): any {
  return {
    id, label, workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1,
    sessionType: remote ? 'ssh' : 'local',
    ...(remote ? { sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: remote.did } : {}),
  }
}

const REMOTE_TAB = tab('t1', 'demo-session', { did: 'did-build' })
const LOCAL_TAB = tab('t2', 'local-session')

function partsOf(cards: ReturnType<typeof cardsOf>, sessions: any[], machines: RemoteMachineView[], heldLinks: Record<string, unknown> = {}) {
  return machinePartsOf({ incidents: {}, sessions, machines, heldLinks, cards, platform: 'win32' })
}

describe('machinesWithTabs', () => {
  const BUILD = added({ did: 'did-build' })

  it('a tab on an added machine puts that machine in the set, once, however many tabs', () => {
    const set = machinesWithTabs([REMOTE_TAB, tab('t3', 'another', { did: 'did-build' })], [BUILD], {})
    expect([...set]).toEqual(['did-build'])
  })

  it('a tab on this computer counts only while its helper holds its link (up or off)', () => {
    expect([...machinesWithTabs([LOCAL_TAB], [BUILD], {})]).toEqual([])
    expect([...machinesWithTabs([LOCAL_TAB], [BUILD], { t2: { terminal: 1, off: false, pressed: false } })]).toEqual([HELPER_HEALTH_THIS_COMPUTER])
    expect([...machinesWithTabs([LOCAL_TAB], [BUILD], { t2: { terminal: 1, off: true, pressed: false } })]).toEqual([HELPER_HEALTH_THIS_COMPUTER])
  })

  it('a link held for a tab that is not open, and a tab on no added machine, count for nothing', () => {
    expect([...machinesWithTabs([], [BUILD], { gone: {} })]).toEqual([])
    const nowhere = { ...tab('t9', 'nowhere', { did: 'did-other' }), sshConfig: { host: 'other-box', port: 22, username: 'dev' } }
    expect([...machinesWithTabs([nowhere], [BUILD], {})]).toEqual([])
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

  it('with a tab open there gives the machine part, Unreachable, naming the machine and the session', () => {
    const parts = partsOf(cards(), [REMOTE_TAB], machines)
    expect(parts).toMatchObject([{ key: 'did-build', name: 'build-box', kind: 'ubuntu', state: 'unreachable', word: 'Unreachable', tabs: [{ id: 't1', name: 'demo-session' }] }])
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

  it('Unreachable outranks Not reporting on a machine', () => {
    const lost = [added({ did: 'did-build', reachable: false })]
    const cards = cardsOf({ machines: lost, readings: [silent()], events: [event('did-build', 'no-report')] })
    expect(partsOf(cards, [REMOTE_TAB], lost)).toMatchObject([{ state: 'unreachable' }])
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
