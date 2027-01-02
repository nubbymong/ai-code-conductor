/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the owner of the tries (src/main/remote-helper/reach.ts) asks for ONE ping after an outage's
 * first silent try and ONE after a change of this computer's network, never on a timed try, and reads this computer's address towards
 * the machine at the same two moments. A silent try whose ping was answered reads Ping only; the address says Address changed
 * where it differs from the one the machine's record remembers.
 *
 * On a fake clock; the ping, the address and the look are the test's. Nothing here starts a ping, resolves a name or opens a socket.
 */
import { describe, it, expect } from 'vitest'
import { createReach, type Reach, type ReachAddress, type ReachDeps } from '../../../src/main/remote-helper/reach'
import { FakeClock, fakeLook, fakeWaiter, helperDidNotRun, holder, listedWith, notReached, settle, type FakeMachine, type LookCounter } from './reach-fixtures'

const S = 1000
const MIN = 60 * S
const HOUR = 60 * MIN

const OLD = '192.0.2.10'
const NEW = '198.51.100.20'

interface Rig {
  clock: FakeClock
  reach: Reach
  counter: LookCounter
  logs: string[]
  pings: Array<{ did: string; at: number; signal: AbortSignal }>
  reads: Array<{ did: string; at: number }>
  succeeded: string[]
  /** What the next ping says (true, false, null), and how long it takes. */
  ping: { answer: boolean | null; ms: number }
  /** The address towards a machine now, the one its record remembers, and null for none. */
  address: { now: string | null; was: string | null; ms: number }
  addresses: { value: string }
  machines: Record<string, FakeMachine>
}

function rig(machines: Record<string, FakeMachine>, o: { noPing?: boolean; noAddress?: boolean } = {}): Rig {
  const clock = new FakeClock()
  const { look, counter } = fakeLook(clock, machines)
  const logs: string[] = []
  const pings: Rig['pings'] = []
  const reads: Rig['reads'] = []
  const succeeded: string[] = []
  const ping: Rig['ping'] = { answer: true, ms: 0 }
  const address: Rig['address'] = { now: NEW, was: OLD, ms: 0 }
  const addresses = { value: 'a' }
  const deps: ReachDeps = {
    clock,
    look,
    addresses: () => addresses.value,
    label: (did) => `host-${did}`,
    givenUp: () => {},
    log: (m) => { logs.push(m) },
    ...(o.noPing ? {} : {
      ping: async (did: string, signal: AbortSignal) => {
        pings.push({ did, at: clock.t, signal })
        if (ping.ms > 0) await Promise.race([clock.sleep(ping.ms), new Promise<void>((r) => signal.addEventListener('abort', () => r(), { once: true }))])
        return signal.aborted ? null : ping.answer
      },
    }),
    ...(o.noAddress ? {} : {
      address: async (did: string): Promise<ReachAddress | null> => {
        reads.push({ did, at: clock.t })
        if (address.ms > 0) await clock.sleep(address.ms)
        return address.now === null ? null : { now: address.now, was: address.was }
      },
    }),
    succeeded: (did) => { succeeded.push(did) },
  }
  const reach = createReach(deps)
  return { clock, reach, counter, logs, pings, reads, succeeded, ping, address, addresses, machines }
}

const silentMachine = (): FakeMachine => ({ answer: () => notReached('silent'), lookMs: 0 })
const refusedMachine = (): FakeMachine => ({ answer: () => notReached('refused'), lookMs: 0 })
const machineSilent = { kind: 'machine', how: 'silent' } as const
const machineRefused = { kind: 'machine', how: 'refused' } as const
const machineName = { kind: 'machine', how: 'name' } as const
const machineLostHow = { kind: 'machine', how: 'lost' } as const

function viewOf(r: Rig, did: string) {
  return r.reach.machines().find((m) => m.did === did)
}

/** One tab on `did` whose own first attach fails with `first`, so the machine's first try is that failure. */
function oneTab(r: Rig, did: string, first: typeof machineSilent | typeof machineRefused | typeof machineName | typeof machineLostHow = machineSilent) {
  const w = fakeWaiter(r.clock, { id: `tab-${did}`, did, script: [first] })
  void r.reach.wait(w).catch(() => {})
  return w
}

describe('one ping after the outage\'s first silent try', () => {
  it('is asked for once, after the tab\'s own first try read silent, and an answered ping reads Ping only', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    expect(r.pings.map((p) => p.did)).toEqual(['m'])
    expect(viewOf(r, 'm')?.how).toBe('ping')
  })

  it('a ping that was not answered leaves it silent (No answer), and a ping that was not decided leaves it silent', async () => {
    for (const answer of [false, null]) {
      const r = rig({ m: silentMachine() })
      r.ping.answer = answer
      oneTab(r, 'm')
      await settle()
      expect(r.pings).toHaveLength(1)
      expect(viewOf(r, 'm')?.how, String(answer)).toBe('silent')
    }
  })

  it('is never asked for on a timed try: a night of silence on two machines makes exactly one ping for each', async () => {
    const r = rig({ a: silentMachine(), b: silentMachine() })
    oneTab(r, 'a')
    oneTab(r, 'b')
    await settle()
    await r.clock.advance(12 * HOUR)
    expect(r.pings.filter((p) => p.did === 'a')).toHaveLength(1)
    expect(r.pings.filter((p) => p.did === 'b')).toHaveLength(1)
    expect(r.counter.starts.length, 'the tries went on, timed').toBeGreaterThan(100)
    // And the word stays through the timed tries that read silent again.
    expect(viewOf(r, 'a')?.how).toBe('ping')
    expect(viewOf(r, 'b')?.how).toBe('ping')
  })

  it('a timed try that reads silent again does not undo an answered ping, and one that reads refused takes its own word', async () => {
    let word: 'silent' | 'refused' = 'silent'
    const r = rig({ m: { answer: () => notReached(word), lookMs: 0 } })
    oneTab(r, 'm')
    await settle()
    expect(viewOf(r, 'm')?.how).toBe('ping')
    await r.clock.advance(1 * S)
    expect(viewOf(r, 'm')?.how).toBe('ping')
    word = 'refused'
    await r.clock.advance(2 * S)
    expect(viewOf(r, 'm')?.how).toBe('refused')
    expect(r.pings).toHaveLength(1)
  })

  it('waits for the first SILENT try: a name not found, a refusal and a lost link are not it, and the ping follows the first silent one', async () => {
    let word: 'name' | 'lost' | 'silent' = 'name'
    const r = rig({ m: { answer: () => notReached(word), lookMs: 0 } })
    oneTab(r, 'm', machineName)
    await settle()
    expect(r.pings).toHaveLength(0)
    await r.clock.advance(1 * S)
    expect(r.pings).toHaveLength(0)
    word = 'lost'
    await r.clock.advance(2 * S)
    expect(r.pings).toHaveLength(0)
    word = 'silent'
    await r.clock.advance(4 * S)
    expect(r.pings).toHaveLength(1)
    expect(viewOf(r, 'm')?.how).toBe('ping')
  })

  it('is not asked for where the first try was refused: a machine that answers with a refusal is not silent', async () => {
    const r = rig({ m: refusedMachine() })
    oneTab(r, 'm', machineRefused)
    await settle()
    await r.clock.advance(5 * MIN)
    expect(r.pings).toHaveLength(0)
    expect(viewOf(r, 'm')?.how).toBe('refused')
  })

  it('is asked for again for a new outage, and not for a wake, a press, or a try that was made again', async () => {
    let up = false
    const r = rig({ m: { answer: () => (up ? listedWith([holder('rm-tab-m')]) : notReached('silent')), lookMs: 0 } })
    const w = fakeWaiter(r.clock, { id: 'tab-m', did: 'm', sid: 'rm-tab-m', script: [machineSilent] })
    void r.reach.wait(w).catch(() => {})
    await settle()
    expect(r.pings).toHaveLength(1)
    r.reach.press('m')
    r.reach.suspend()
    r.reach.resume()
    await r.clock.advance(10 * MIN)
    expect(r.pings, 'a press, a sleep and a wake are not a network change').toHaveLength(1)
    // The machine comes back: the outage is over.
    up = true
    await r.clock.advance(2 * HOUR)
    expect(viewOf(r, 'm')).toBeUndefined()
    // A new outage: its first silent try is a ping of its own.
    up = false
    const w2 = fakeWaiter(r.clock, { id: 'tab-m2', did: 'm', script: [machineSilent] })
    void r.reach.wait(w2).catch(() => {})
    await settle()
    expect(r.pings).toHaveLength(2)
  })
})

describe('a press out of Needs Check', () => {
  it('into an outage owes the ping and the read of the address like the first silent try of any outage, once', async () => {
    const r = rig({ m: silentMachine() })
    // A refused sign-in stops the machine at Needs Check; a tab that stays is parked on it.
    void r.reach.wait(fakeWaiter(r.clock, { id: 'tab-m', did: 'm', stays: true, script: [{ kind: 'final', how: 'sign-in' }] })).catch(() => {})
    await settle()
    expect(viewOf(r, 'm')?.mode).toBe('needs-check')
    expect(r.pings).toHaveLength(0)
    expect(r.reads).toHaveLength(0)
    // The user presses: the machine is out again, and it is silent.
    r.reach.press('m')
    await r.clock.advance(30 * S)
    expect(viewOf(r, 'm')?.mode).toBe('out')
    expect(r.pings.map((p) => p.did)).toEqual(['m'])
    expect(r.reads.map((x) => x.did)).toEqual(['m'])
    expect(viewOf(r, 'm')?.how).toBe('ping')
    expect(viewOf(r, 'm')?.changed).toEqual({ was: OLD, now: NEW })
    // The timed tries after it ask no more.
    await r.clock.advance(10 * MIN)
    expect(r.pings).toHaveLength(1)
    expect(r.reads).toHaveLength(1)
  })

  it('and out again after a second Needs Check owes them once more, as a new outage does, and lets go of what the first outage found', async () => {
    let word: 'sign-in' | 'silent' = 'silent'
    const r = rig({ m: { answer: () => notReached(word), lookMs: 0 } })
    void r.reach.wait(fakeWaiter(r.clock, { id: 'tab-m', did: 'm', stays: true, script: [machineSilent, { kind: 'final', how: 'sign-in' }] })).catch(() => {})
    await settle()
    expect(r.pings).toHaveLength(1)
    // The first outage found its two things: its ping was answered, and this computer's address differs from the remembered one.
    expect(viewOf(r, 'm')?.how).toBe('ping')
    expect(viewOf(r, 'm')?.changed).toEqual({ was: OLD, now: NEW })
    word = 'sign-in'
    await r.clock.advance(5 * S)
    expect(viewOf(r, 'm')?.mode).toBe('needs-check')
    // The outage after the press finds neither: its ping is not answered and the address is the remembered one. Both take a moment, so
    // the first silent try of the new outage can be read before they land: it must not show what the first outage found.
    r.ping.answer = false
    r.ping.ms = 2 * S
    r.address.now = OLD
    r.address.ms = 2 * S
    word = 'silent'
    r.reach.press('m')
    await r.clock.advance(500)
    expect(r.pings, 'the press owes its own ping').toHaveLength(2)
    expect(r.reads, 'and its own read').toHaveLength(2)
    expect(viewOf(r, 'm')?.mode).toBe('out')
    expect(viewOf(r, 'm')?.how, 'no Ping only from the first outage while the new ping is out').toBe('silent')
    expect(viewOf(r, 'm')?.changed, 'no Address changed from the first outage while the new read is out').toBeUndefined()
    await r.clock.advance(30 * S)
    expect(r.pings, 'one for the first outage, one for the one after the press').toHaveLength(2)
    expect(r.reads).toHaveLength(2)
    expect(viewOf(r, 'm')?.how).toBe('silent')
    expect(viewOf(r, 'm')?.changed).toBeUndefined()
  })
})

describe('one ping after a change of this computer\'s network, while the machine is out', () => {
  it('makes one more, after the one try the change asks for, and not for a change that comes while the machine is up', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    expect(r.pings).toHaveLength(1)
    // The quick part ends; the minute step. Then this computer's addresses change.
    await r.clock.advance(3 * MIN)
    r.addresses.value = 'b'
    await r.clock.advance(61 * S)
    expect(r.pings, 'the change is one try, and the ping after it').toHaveLength(2)
    // The same addresses again: no change, no ping.
    await r.clock.advance(10 * MIN)
    expect(r.pings).toHaveLength(2)
    // And another change: one more.
    r.addresses.value = 'c'
    await r.clock.advance(61 * S)
    expect(r.pings).toHaveLength(3)
  })

  it('an address that changes every few seconds for an hour makes at most one ping for each of the tries it asked for', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    let n = 0
    for (let i = 0; i < 1200; i++) {
      r.addresses.value = `a${++n}`
      await r.clock.advance(3 * S)
    }
    // The list is read when the owner's timer fires, so a list that changes every 3 s costs about one try a minute (reach.test.ts: at most 70
    // tries in an hour), and a ping follows each of those tries at most once.
    expect(r.pings.length, 'never more pings than tries').toBeLessThanOrEqual(r.counter.starts.length + 1)
    expect(r.pings.length, 'about one try a minute at the most').toBeLessThanOrEqual(75)
  })
})

describe('what a ping in flight leaves behind', () => {
  it('a late answer after the machine came back settles nothing: the machine is up and reads no word', async () => {
    let up = false
    const r = rig({ m: { answer: () => (up ? listedWith([holder('rm-tab-m')]) : notReached('silent')), lookMs: 0 } })
    r.ping.ms = 30 * S
    const w = fakeWaiter(r.clock, { id: 'tab-m', did: 'm', sid: 'rm-tab-m', script: [machineSilent] })
    void r.reach.wait(w).catch(() => {})
    await settle()
    expect(r.pings).toHaveLength(1)
    up = true
    await r.clock.advance(5 * S)
    expect(viewOf(r, 'm')).toBeUndefined()
    await r.clock.advance(60 * S)
    expect(viewOf(r, 'm'), 'the late ping does not bring the outage back').toBeUndefined()
    expect(r.pings[0].signal.aborted, 'its process is told to stop').toBe(true)
  })

  it('the last waiter leaving, a machine removed and the app quitting each abort it', async () => {
    for (const how of ['leave', 'forget', 'stop'] as const) {
      const r = rig({ m: silentMachine() })
      r.ping.ms = 30 * S
      oneTab(r, 'm')
      await settle()
      expect(r.pings).toHaveLength(1)
      if (how === 'leave') r.reach.leave('tab-m')
      else if (how === 'forget') r.reach.forget('m')
      else r.reach.stop()
      await settle()
      expect(r.pings[0].signal.aborted, how).toBe(true)
      await r.clock.advance(HOUR)
      expect(r.reach.machines().find((m) => m.did === 'm'), how).toBeUndefined()
    }
  })

  it('a sleep aborts it and changes nothing: an answered ping is not undone by a ping that was cut', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    expect(viewOf(r, 'm')?.how).toBe('ping')
    // A second ping (a network change) is cut by a sleep: the word it had stays.
    await r.clock.advance(3 * MIN)
    r.ping.ms = 5 * MIN
    r.addresses.value = 'b'
    await r.clock.advance(61 * S)
    expect(r.pings).toHaveLength(2)
    r.reach.suspend()
    await settle()
    expect(r.pings[1].signal.aborted).toBe(true)
    expect(viewOf(r, 'm')?.how).toBe('ping')
  })

  it('a ping that throws, or an owner given none, costs the try nothing', async () => {
    const r = rig({ m: silentMachine() }, { noPing: true })
    oneTab(r, 'm')
    await settle()
    expect(viewOf(r, 'm')?.how).toBe('silent')
    const clock = new FakeClock()
    const { look } = fakeLook(clock, { m: silentMachine() })
    const reach = createReach({ clock, look, addresses: () => 'a', label: (d) => d, givenUp: () => {}, log: () => {}, ping: () => { throw new Error('no ping') } })
    void reach.wait(fakeWaiter(clock, { id: 't', did: 'm', script: [machineSilent] })).catch(() => {})
    await settle()
    expect(reach.machines().find((m) => m.did === 'm')?.how).toBe('silent')
  })
})

describe('this computer\'s address towards the machine, read at the same two moments', () => {
  it('is read once at the outage\'s first silent or refused try, and again after a network change, never on a timed try', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    expect(r.reads).toHaveLength(1)
    await r.clock.advance(6 * HOUR)
    expect(r.reads, 'a night of timed tries reads it no more').toHaveLength(1)
    r.addresses.value = 'b'
    await r.clock.advance(6 * MIN)
    expect(r.reads).toHaveLength(2)
    const q = rig({ m: refusedMachine() })
    oneTab(q, 'm', machineRefused)
    await settle()
    expect(q.reads, 'a refusal is a state the hint can show for').toHaveLength(1)
    const n = rig({ m: { answer: () => notReached('name'), lookMs: 0 } })
    oneTab(n, 'm', machineName)
    await settle()
    await n.clock.advance(5 * MIN)
    expect(n.reads, 'a name not found is not a thing a firewall does').toHaveLength(0)
  })

  it('shows Address changed while the machine is out as silent, refused or ping, an address is remembered and this one differs', async () => {
    for (const how of ['silent', 'refused'] as const) {
      const r = rig({ m: { answer: () => notReached(how), lookMs: 0 } })
      r.ping.answer = false
      oneTab(r, 'm', how === 'silent' ? machineSilent : machineRefused)
      await settle()
      expect(viewOf(r, 'm')?.changed, how).toEqual({ was: OLD, now: NEW })
    }
    const p = rig({ m: silentMachine() })
    oneTab(p, 'm')
    await settle()
    expect(viewOf(p, 'm')?.how).toBe('ping')
    expect(viewOf(p, 'm')?.changed, 'ping').toEqual({ was: OLD, now: NEW })
  })

  it('does not show it: none remembered', async () => {
    const r = rig({ m: silentMachine() })
    r.address.was = null
    oneTab(r, 'm')
    await settle()
    expect(viewOf(r, 'm')?.changed).toBeUndefined()
  })

  it('does not show it: the same address, or an IPv6 address that only changed in its last 64 bits', async () => {
    const same = rig({ m: silentMachine() })
    same.address.now = OLD
    oneTab(same, 'm')
    await settle()
    expect(viewOf(same, 'm')?.changed).toBeUndefined()
    const v6 = rig({ m: silentMachine() })
    v6.address.was = '2001:db8:1:2::1'
    v6.address.now = '2001:db8:1:2:aaaa:bbbb:cccc:dddd'
    oneTab(v6, 'm')
    await settle()
    expect(viewOf(v6, 'm')?.changed).toBeUndefined()
    const other = rig({ m: silentMachine() })
    other.address.was = '2001:db8:1:2::1'
    other.address.now = '2001:db8:1:3::1'
    oneTab(other, 'm')
    await settle()
    expect(viewOf(other, 'm')?.changed).toEqual({ was: '2001:db8:1:2::1', now: '2001:db8:1:3::1' })
  })

  it('does not show it: this computer\'s address could not be read, or the reading throws', async () => {
    const none = rig({ m: silentMachine() })
    none.address.now = null
    oneTab(none, 'm')
    await settle()
    expect(viewOf(none, 'm')?.changed).toBeUndefined()
    expect(viewOf(none, 'm')?.how).toBe('ping')
    const clock = new FakeClock()
    const { look } = fakeLook(clock, { m: silentMachine() })
    const reach = createReach({ clock, look, addresses: () => 'a', label: (d) => d, givenUp: () => {}, log: () => {}, address: () => { throw new Error('no socket') } })
    void reach.wait(fakeWaiter(clock, { id: 't', did: 'm', script: [machineSilent] })).catch(() => {})
    await settle()
    expect(reach.machines().find((m) => m.did === 'm')?.changed).toBeUndefined()
  })

  it('does not show it: a first try that read a refused sign-in, a name not found or a lost link reads no address at all (a later one in a silent outage is the next test)', async () => {
    for (const first of [machineName, machineLostHow]) {
      const r = rig({ m: { answer: () => notReached(first.how), lookMs: 0 } })
      oneTab(r, 'm', first)
      await settle()
      await r.clock.advance(3 * MIN)
      expect(viewOf(r, 'm')?.changed, first.how).toBeUndefined()
    }
    // A final answer (sign-in refused) stops the machine at Needs Check: nothing of an address is said for it.
    const f = rig({ m: { answer: () => notReached('sign-in'), lookMs: 0 } })
    void f.reach.wait(fakeWaiter(f.clock, { id: 't', did: 'm', script: [{ kind: 'final', how: 'sign-in' }] })).catch(() => {})
    await settle()
    expect(f.reach.machines().find((m) => m.did === 'm')?.changed).toBeUndefined()
  })

  it('is held back while a later try of the same outage reads a name not found, a lost link or a helper that did not run, and comes back with the next silent one', async () => {
    const later: Array<{ what: string; answer: () => ReturnType<typeof notReached> }> = [
      { what: 'name', answer: () => notReached('name') },
      { what: 'lost', answer: () => notReached('lost') },
      { what: 'helper', answer: () => helperDidNotRun() },
    ]
    for (const l of later) {
      let word: 'silent' | 'later' = 'silent'
      const r = rig({ m: { answer: () => (word === 'silent' ? notReached('silent') : l.answer()), lookMs: 0 } })
      oneTab(r, 'm')
      await settle()
      // The outage's first silent try read this computer's address: it differs, and the hint shows.
      expect(viewOf(r, 'm')?.changed, l.what).toEqual({ was: OLD, now: NEW })
      expect(r.reads).toHaveLength(1)
      // The next try says something else: its word has no hint to give (the machine may be out for another reason).
      word = 'later'
      await r.clock.advance(3 * S)
      expect(viewOf(r, 'm')?.how, l.what).toBe(l.what)
      expect(viewOf(r, 'm')?.changed, `${l.what}: held back`).toBeUndefined()
      // And silent again: the same outage's read is shown again, with no new read or ping.
      word = 'silent'
      await r.clock.advance(10 * S)
      expect(viewOf(r, 'm')?.changed, `${l.what}: back`).toEqual({ was: OLD, now: NEW })
      expect(r.reads, l.what).toHaveLength(1)
      expect(r.pings, l.what).toHaveLength(1)
    }
  })

  it('goes at the next success: the machine is up and it is not listed with an address at all', async () => {
    let up = false
    const r = rig({ m: { answer: () => (up ? listedWith([holder('rm-tab-m')]) : notReached('silent')), lookMs: 0 } })
    void r.reach.wait(fakeWaiter(r.clock, { id: 'tab-m', did: 'm', sid: 'rm-tab-m', script: [machineSilent] })).catch(() => {})
    await settle()
    expect(viewOf(r, 'm')?.changed).toEqual({ was: OLD, now: NEW })
    up = true
    await r.clock.advance(2 * MIN)
    expect(viewOf(r, 'm')).toBeUndefined()
  })

  it('is read again after a network change: the hint follows the address of the new network', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    expect(viewOf(r, 'm')?.changed).toEqual({ was: OLD, now: NEW })
    await r.clock.advance(3 * MIN)
    // The user is back on the old network: this computer's address towards the machine is the remembered one again.
    r.address.now = OLD
    r.addresses.value = 'b'
    await r.clock.advance(61 * S)
    expect(viewOf(r, 'm')?.changed, 'the old address is back: no hint').toBeUndefined()
  })

  it('is never in the log: no line the owner writes names either address', async () => {
    const r = rig({ m: silentMachine() })
    oneTab(r, 'm')
    await settle()
    await r.clock.advance(30 * MIN)
    r.addresses.value = 'b'
    await r.clock.advance(5 * MIN)
    expect(r.logs.length).toBeGreaterThan(0)
    for (const line of r.logs) {
      expect(line, line).not.toContain(OLD)
      expect(line, line).not.toContain(NEW)
    }
  })
})

describe('a success remembers the address the machine is reached from', () => {
  it('is told for a look that listed, a link that came up and a Check that passed, and not for a try that failed', async () => {
    const r = rig({ m: { answer: () => listedWith([]), lookMs: 0 }, n: silentMachine() })
    await r.reach.ask('m')
    expect(r.succeeded).toEqual(['m'])
    r.reach.linked('m')
    expect(r.succeeded).toEqual(['m', 'm'])
    r.reach.checked('m')
    expect(r.succeeded).toEqual(['m', 'm', 'm'])
    await r.reach.ask('n')
    expect(r.succeeded.filter((d) => d === 'n')).toEqual([])
    // A link on a machine nothing waits on and no look has seen is still a success.
    r.reach.linked('never-seen')
    expect(r.succeeded.at(-1)).toBe('never-seen')
  })

  it('a succeeded hook that throws costs the owner nothing', async () => {
    const clock = new FakeClock()
    const { look } = fakeLook(clock, { m: { answer: () => listedWith([]), lookMs: 0 } })
    const reach = createReach({ clock, look, addresses: () => 'a', label: (d) => d, givenUp: () => {}, log: () => {}, succeeded: () => { throw new Error('no record') } })
    await expect(reach.ask('m')).resolves.toBeTruthy()
    expect(() => reach.linked('m')).not.toThrow()
  })
})
