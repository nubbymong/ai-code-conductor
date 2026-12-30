/**
 * How everything stands on the Services page (2.1.3-beta.43, #850, the approved Services v2): the head's word and counts,
 * a card's sum, and the order of a machine's sessions. The rule: what needs the user first, then what is on its way;
 * within one of the two a service before a card, then the first card on the page; "all running" only when every service
 * and every card is well or off by choice.
 */
import { describe, it, expect } from 'vitest'
import { createInitialHealth, type AppUsage, type MachineUsage, type ServiceHealth, type ServiceState, type ServiceHost } from '../../../src/shared/service-health'
import {
  cardSum, machineAway, machineUsageGroups, pageStanding, terminalRank,
  type HelperCardModel, type ItemState, type ItemTone, type UsageName,
} from '../../../src/renderer/components/services/servicesModel'
import { holdWrong, worstService } from '../../../src/renderer/lib/services-reading'

const MB = 1024 * 1024

const svc = (id: string, state: ServiceState, over: Partial<ServiceHealth> = {}, host: ServiceHost = 'utility-process'): ServiceHealth =>
  ({ ...createInitialHealth(id, id, host), state, ...over }) as ServiceHealth

const card = (key: string, tone: ItemTone, word: string, sessions = 1): HelperCardModel => ({
  key, name: key, kind: 'linux', remote: key !== 'this-computer', state: { tone, word } as ItemState, system: '', sessions, report: null, unreported: 0, running: true,
  keeps: [], keepsTotal: 0, reachable: true, linkLost: false, reason: null, action: null, lead: null, dim: false,
})

const WELL = [svc('hooks', 'listening'), svc('logging', 'listening'), svc('tokenomics', 'stopped', { onDemand: true }), svc('watchdog', 'listening'), svc('mcp', 'listening')]
const CARDS = [card('this-computer', 'ok', 'healthy', 5), card('build', 'ok', 'healthy', 1), card('shop', 'ok', 'healthy', 1)]
const standing = (services: ServiceHealth[], cards: HelperCardModel[]) => pageStanding(worstService(services), services.length, cards)
const word = (services: ServiceHealth[], cards: HelperCardModel[]) => standing(services, cards)?.state

describe('how the page stands', () => {
  it('all well: all running, with the rows, the cards and their sessions counted', () => {
    expect(standing(WELL, CARDS)).toEqual({ state: { tone: 'ok', word: 'all running' }, services: 5, machines: 3, sessions: 7 })
  })

  it('says nothing before the services are read', () => {
    expect(standing([], CARDS)).toBeNull()
  })

  it('all well and one machine unreachable says unreachable; one reconnecting says reconnecting', () => {
    expect(word(WELL, [CARDS[0], card('build', 'needs', 'unreachable'), CARDS[2]])).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(word(WELL, [CARDS[0], CARDS[1], card('shop', 'busy', 'reconnecting')])).toEqual({ tone: 'busy', word: 'reconnecting' })
  })

  it('this computer\'s helper failed says failed; the first card on the page speaks', () => {
    expect(word(WELL, [card('this-computer', 'needs', 'failed'), card('build', 'needs', 'unreachable')])).toEqual({ tone: 'needs', word: 'failed' })
  })

  it('a service down with a machine unreachable says down: a service before a card', () => {
    const down = [...WELL.slice(0, 1), svc('logging', 'crashed'), ...WELL.slice(2)]
    expect(word(down, [CARDS[0], card('build', 'needs', 'unreachable')])).toEqual({ tone: 'needs', word: 'down' })
    expect(word([svc('hooks', 'degraded', {}, 'in-process-fallback')], CARDS)).toEqual({ tone: 'needs', word: 'fallback' })
    expect(word([svc('hooks', 'not-answering')], CARDS)).toEqual({ tone: 'needs', word: 'not answering' })
  })

  it('what needs the user comes before what is on its way, whichever it is', () => {
    const restarting = [svc('hooks', 'restarting')]
    expect(word(restarting, [card('build', 'needs', 'needs check')])).toEqual({ tone: 'needs', word: 'needs check' })
    expect(word(restarting, [card('build', 'busy', 'checking')])).toEqual({ tone: 'busy', word: 'restarting' })
    expect(word([svc('hooks', 'crashed')], [card('build', 'busy', 'checking')])).toEqual({ tone: 'needs', word: 'down' })
    expect(word(WELL, [card('build', 'busy', 'checking'), card('shop', 'needs', 'not reporting')])).toEqual({ tone: 'needs', word: 'not reporting' })
  })

  it('a service down for one second: the page says it, the title bar\'s part does not yet', () => {
    const rows = [...WELL.slice(0, 1), svc('logging', 'crashed'), ...WELL.slice(2)]
    expect(word(rows, CARDS)).toEqual({ tone: 'needs', word: 'down' })
    expect(worstService(holdWrong(rows)).word).toBeNull()
  })

  it('one service asleep and one card off by choice: all running', () => {
    expect(word(WELL, [card('this-computer', 'off', 'off'), CARDS[1]])).toEqual({ tone: 'ok', word: 'all running' })
  })

  it('every service switched off says off; slow is not a word of this pill', () => {
    expect(word([svc('hooks', 'stopped'), svc('tokenomics', 'stopped')], CARDS)).toEqual({ tone: 'off', word: 'off' })
    expect(pageStanding(worstService(WELL, false), WELL.length, CARDS)?.state.word).toBe('all running')
  })
})

const APP: AppUsage = { at: 1, main: { cpu: 130, mem: 377 * MB }, window: { cpu: 210, mem: 950 * MB }, gpu: { cpu: 60, mem: 647 * MB }, started: null }
const MACHINE = (over: Partial<MachineUsage> = {}): MachineUsage => ({ machine: 'm', at: 1, helper: { cpu: 40, mem: 63 * MB }, sessions: [{ session: 'a', cpu: 180, mem: 412 * MB }, { session: 'b', cpu: 20, mem: 268 * MB }], ...over })
const LOCAL = { remote: false, running: true, sessions: 2 }
const REMOTE = { remote: true, running: true, sessions: 2 }
const nothing = { cpu: null, mem: null }
/** The hover of a figure from a machine that says no count of processors. */
const ONE = 'of one processor'

describe('a card\'s sum', () => {
  it('this computer: the app, the helper and the sessions; another machine: its helper and sessions', () => {
    expect(cardSum(LOCAL, { app: APP, machine: MACHINE() })).toEqual({ cpu: '6.4%', cpuTitle: ONE, mem: '2.7 GB', noReport: 0 })
    expect(cardSum({ ...REMOTE, sessions: 1 }, { app: null, machine: MACHINE({ helper: { cpu: 0, mem: 7 * MB }, sessions: [{ session: 'a', cpu: 30, mem: 212 * MB }] }) })).toEqual({ cpu: '0.3%', cpuTitle: ONE, mem: '219 MB', noReport: 0 })
  })

  it('nothing read yet says no figure, never a 0', () => {
    expect(cardSum(LOCAL, null)).toEqual({ cpu: null, mem: null, noReport: 0 })
    expect(cardSum(REMOTE, null)).toEqual({ cpu: null, mem: null, noReport: 0 })
  })

  it('what did not answer is left out and counted beside the sum', () => {
    const read = { app: null, machine: MACHINE({ sessions: [{ session: 'a', cpu: 30, mem: 212 * MB }, { session: 'b', cpu: null, mem: null }] }) }
    expect(cardSum(REMOTE, read)).toEqual({ cpu: '0.7%', cpuTitle: ONE, mem: '275 MB', noReport: 1 })
    // A holder that gave no figures is a session the line counts: it is counted too.
    expect(cardSum({ ...REMOTE, sessions: 3 }, read).noReport).toBe(2)
  })

  it('the sessions the line counts that the read did not answer with both figures are no report, on every card by one rule', () => {
    const failed = MACHINE({ helper: nothing, sessions: [] })
    expect(cardSum(LOCAL, { app: APP, machine: failed })).toEqual({ cpu: '4.0%', cpuTitle: ONE, mem: '1.9 GB', noReport: 2 })
    // Another machine with nothing of it read says the words alone, with no dashes beside them.
    expect(cardSum(REMOTE, { app: null, machine: failed })).toEqual({ cpu: null, mem: null, noReport: 2 })
    // A session with only one of its figures is a part missing too.
    expect(cardSum({ ...REMOTE, sessions: 1 }, { app: null, machine: MACHINE({ sessions: [{ session: 'a', cpu: null, mem: 212 * MB }] }) }).noReport).toBe(1)
    // Never below zero: the read may name a session the line does not count yet.
    expect(cardSum({ ...REMOTE, sessions: 1 }, { app: null, machine: MACHINE() }).noReport).toBe(0)
  })

  it('a helper that runs and whose own figure was not read makes that figure a dash where no words say what is missing', () => {
    expect(cardSum(LOCAL, { app: APP, machine: MACHINE({ helper: nothing }) })).toEqual({ cpu: '-', mem: '-', noReport: 0 })
    expect(cardSum(REMOTE, { app: null, machine: MACHINE({ helper: { cpu: 10, mem: null } }) })).toEqual({ cpu: '2.1%', cpuTitle: ONE, mem: '-', noReport: 0 })
  })

  it('a read that answered nothing is a dash, never 0', () => {
    expect(cardSum({ ...REMOTE, sessions: 0 }, { app: null, machine: { machine: 'm', at: 1, helper: nothing, sessions: [] } })).toEqual({ cpu: '-', mem: '-', noReport: 0 })
  })

  it('this computer with the app\'s own figure not read is a dash: without its largest part it would mislead', () => {
    const app = { ...APP, main: nothing, window: nothing, gpu: nothing }
    expect(cardSum(LOCAL, { app, machine: MACHINE() })).toEqual({ cpu: '-', mem: '-', noReport: 0 })
    // The memory read and the CPU not: only the CPU is a dash.
    const mem = { ...APP, main: { cpu: null, mem: MB }, window: { cpu: null, mem: MB }, gpu: { cpu: null, mem: MB } }
    expect(cardSum(LOCAL, { app: mem, machine: MACHINE() })).toEqual({ cpu: '-', mem: '746 MB', noReport: 0 })
  })

  it('this computer with its helper stopped is the app alone', () => {
    expect(cardSum({ remote: false, running: false, sessions: 2 }, { app: APP, machine: MACHINE() })).toEqual({ cpu: '4.0%', cpuTitle: ONE, mem: '1.9 GB', noReport: 0 })
  })

  it('a machine with no link says no figure on its line: its last ones are old and the line has no time', () => {
    expect(cardSum({ remote: true, running: false, sessions: 2 }, { app: null, machine: MACHINE() })).toEqual({ cpu: null, mem: null, noReport: 0 })
  })
})

describe('a machine with no link that is on its way back', () => {
  it('is away, whatever the app has there: this computer with its helper starting and nothing in its status', () => {
    const none = { status: null, sessions: [], machines: [] }
    const local = (tone: ItemTone) => ({ key: 'this-computer', remote: false, running: false, state: { tone, word: tone } as ItemState })
    expect(machineAway(local('busy'), none)).toBe(true)
    // With nothing there and nothing to wait for it is not away.
    expect(machineAway(local('ok'), none)).toBe(false)
  })
})

describe('the order of a machine\'s sessions is the sidebar\'s', () => {
  const order = new Map([['tab-a', 0], ['tab-b', 1]])

  it('a tab by its place, its partner terminal right after it, what no open tab names nowhere', () => {
    expect(terminalRank('tab-a', order)).toBe(0)
    expect(terminalRank('tab-a-partner', order)).toBe(1)
    expect(terminalRank('tab-b', order)).toBe(2)
    expect(terminalRank('gone', order)).toBeUndefined()
  })

  it('whatever order main read them in, answered and not answered together, the unnamed last', () => {
    const names: Record<string, UsageName> = { s1: { name: 'Second', rank: 2 }, s2: { name: 'First', rank: 0 } }
    const read = MACHINE({ sessions: [{ session: 'x', cpu: 1, mem: MB }, { session: 's1', cpu: 1, mem: MB }, { session: 's2', cpu: 1, mem: MB }] })
    const groups = machineUsageGroups(read, (id) => names[id] ?? null, [{ name: 'First partner', rank: 1 }])
    expect(groups[1].rows.map((r) => r.name)).toEqual(['Sessions', 'First', 'First partner', 'Second', 'Session'])
    const waiting = machineUsageGroups(null, () => null, [], [{ name: 'B', rank: 2 }, { name: 'none' }, { name: 'A', rank: 0 }])
    expect(waiting[1].rows.map((r) => r.name)).toEqual(['Sessions', 'A', 'B', 'none'])
  })
})
