/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): a fake clock, a fake look and a fake waiter for the one owner of the tries
 * (src/main/remote-helper/reach.ts). Time in these tests is the clock's: nothing waits for real.
 */
import type { KeptListing } from '../../../src/main/remote-helper/kept'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import type { ReachClock, ReachFailure, ReachLook, ReachWaiter } from '../../../src/main/remote-helper/reach'
import type { ReachState } from '../../../src/shared/machine-reach'

/** Flushes what the owner's async steps have queued, without letting any time pass. */
export async function settle(times = 40): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve()
}

export class FakeClock implements ReachClock {
  t = 1_000_000
  private seq = 0
  /** The owner's timer, and the test's own sleeps (a look that takes time), in one queue. */
  private readonly queue = new Map<number, { at: number; fn: () => void; owner: boolean }>()
  /** Timers the owner set and has not cleared or fired, and how many it set in all. */
  setCount = 0
  now(): number { return this.t }
  setTimer(fn: () => void, ms: number): unknown {
    const id = ++this.seq
    this.setCount += 1
    this.queue.set(id, { at: this.t + Math.max(0, ms), fn, owner: true })
    return id
  }
  clearTimer(handle: unknown): void { this.queue.delete(handle as number) }
  /** A sleep of the test's own (not the owner's timer). */
  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => { this.queue.set(++this.seq, { at: this.t + Math.max(0, ms), fn: resolve, owner: false }) })
  }
  /** When the owner's timer is next due, or null when none is armed. */
  nextOwnerAt(): number | null {
    let at: number | null = null
    for (const x of this.queue.values()) if (x.owner && (at === null || x.at < at)) at = x.at
    return at
  }
  /** Whether the owner this clock serves has a look or an attach open (set by testReach): time does not move on while it has. */
  idle: (() => boolean) | null = null
  /** The owner's timers now armed. */
  get armed(): number { return [...this.queue.values()].filter((x) => x.owner).length }
  /** Time passes, and every timer due in it fires, in order, with the owner's async steps flushed between them. */
  async advance(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      let next: { id: number; at: number } | null = null
      for (const [id, x] of this.queue) if (x.at <= end && (next === null || x.at < next.at)) next = { id, at: x.at }
      if (!next) break
      const x = this.queue.get(next.id)!
      this.queue.delete(next.id)
      this.t = Math.max(this.t, x.at)
      x.fn()
      await settle()
    }
    this.t = end
    await settle()
  }
  /** The clock is set back: timers are durations, so they fire after the same time as before, on the new clock. */
  setBack(ms: number): void {
    this.t -= ms
    for (const x of this.queue.values()) x.at -= ms
  }
  /** The clock moves with no timer firing: this computer slept (or its clock was set). Timers due in it fire at the next advance. */
  jump(ms: number): void { this.t += ms }
}

/** One fake machine's answers to a look. */
export interface FakeMachine {
  /** What a look says now. */
  answer: () => KeptListing
  /** How long a look takes, ms. */
  lookMs: number
}

export function listedWith(sessions: HolderRecord[]): KeptListing { return { ok: true, sessions } }
export function notReached(how: ReachState, why = 'it did not answer'): KeptListing { return { ok: false, why: `host could not be reached: ${why}`, how } }
export function helperDidNotRun(why = 'its launcher refused'): KeptListing { return { ok: false, why } }

/** A holder's record, as list mode shows it (only the fields the owner reads). */
export function holder(sid: string, o: { untilEnded?: boolean; child?: 'running' | 'waiting' } = {}): HolderRecord {
  return {
    v: 1, session: sid, label: sid, pid: 1, endpoint: `/x/${sid}`, nonce: 'n'.repeat(32), helper: 'h', started: 1, attached: false,
    child: o.child ?? 'running', code: null, away: null, lifetime: 'until-ended',
    ...(o.untilEnded === false ? { away: 120, lifetime: undefined } : {}),
  } as unknown as HolderRecord
}

export interface LookCounter {
  starts: number[]
  byDid: Record<string, number[]>
  inFlight: number
  maxInFlight: number
  aborted: number
}

/** The look the owner is given: each call takes `lookMs` of the fake clock, honours its abort, and is counted. */
export function fakeLook(clock: FakeClock, machines: Record<string, FakeMachine>, counter: LookCounter = { starts: [], byDid: {}, inFlight: 0, maxInFlight: 0, aborted: 0 }) {
  const look = async (did: string, signal: AbortSignal): Promise<ReachLook | null> => {
    const m = machines[did]
    if (!m) return null
    counter.starts.push(clock.t)
    ;(counter.byDid[did] ??= []).push(clock.t)
    counter.inFlight += 1
    counter.maxInFlight = Math.max(counter.maxInFlight, counter.inFlight)
    // The machine's state is read when the look starts: what a list exec prints is what it read then.
    const answer = m.answer()
    try {
      let aborted = false
      const onAbort = (): void => { aborted = true }
      signal.addEventListener('abort', onAbort, { once: true })
      if (m.lookMs > 0) await Promise.race([clock.sleep(m.lookMs), new Promise<void>((r) => signal.addEventListener('abort', () => r(), { once: true }))])
      if (aborted || signal.aborted) { counter.aborted += 1; return { listing: { ok: false, why: 'aborted' } } }
      return { listing: answer }
    } finally {
      counter.inFlight -= 1
    }
  }
  return { look, counter }
}

export interface FakeWaiter extends ReachWaiter<string> {
  /** The attempts it made, with the clock's time at each start. */
  attempts: number[]
  attached: string[]
  discarded: string[]
  slowedCount: number
  /** Next attempts' outcomes, in order; one is a connection name, or a failure. */
  script: Array<string | ReachFailure>
  /** How long an attempt takes, ms. */
  attemptMs: number
  launched: number
}

export function fakeWaiter(clock: FakeClock, o: { id: string; did: string; kept?: boolean; stays?: boolean; sid?: string; script?: Array<string | ReachFailure>; attemptMs?: number; launchedAt?: number; observe?: (w: FakeWaiter, phase: 'start' | 'end') => void }): FakeWaiter {
  const w: FakeWaiter = {
    id: o.id,
    did: o.did,
    kept: o.kept ?? true,
    ...(o.stays === true ? { stays: true } : {}),
    sid: o.sid ?? `rm${o.id.padEnd(30, '0')}`.slice(0, 32),
    attempts: [],
    attached: [],
    discarded: [],
    slowedCount: 0,
    script: o.script ?? [],
    attemptMs: o.attemptMs ?? 0,
    launched: o.launchedAt ?? clock.t,
    launchedAt() { return this.launched },
    async attempt() {
      this.attempts.push(clock.t)
      o.observe?.(this, 'start')
      if (this.attemptMs > 0) await clock.sleep(this.attemptMs)
      const next = this.script.length > 0 ? this.script.shift()! : `link-${this.attempts.length}`
      o.observe?.(this, 'end')
      if (typeof next === 'string') { this.attached.push(next); return next }
      throw Object.assign(new Error(`attempt failed: ${next.kind}`), { failure: next })
    },
    classify(err: unknown): ReachFailure { return (err as { failure?: ReachFailure }).failure ?? { kind: 'attach' } },
    gone() { return new Error(`${o.id}: its session is gone`) },
    final(how: ReachState, cause?: unknown) { return cause instanceof Error ? cause : new Error(`${o.id}: final ${how}`) },
    slowed() { this.slowedCount += 1 },
    discard(c: string) { this.discarded.push(c) },
  }
  return w
}

// ── an owner over a fake ssh, for the tests of the tabs that wait on it ──────────────────────────────────────────────

import { listKept } from '../../../src/main/remote-helper/kept'
import { createReach, systemReachClock, type Reach, type ReachSchedule } from '../../../src/main/remote-helper/reach'
import type { SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { noteLinkGivenUp } from '../../../src/main/helper-health'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

/**
 * Fake time passes up to the owner's next timer, again and again, for `ms`; after each, the fake ssh's own I/O (real, a few
 * milliseconds) settles, so what a try does has been done before the next one is due.
 */
export async function tickOwner(clock: FakeClock, ms: number, idleOf?: () => boolean): Promise<void> {
  const idle = idleOf ?? (clock.idle ?? undefined)
  const end = clock.t + ms
  // A runner that is slow takes longer than a fixed few milliseconds for what a try does: with `idle`, the next step of time is not taken
  // until the owner has nothing open (a look or an attach), however long that takes in real time.
  const settleReal = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 40))
    for (let i = 0; idle && !idle() && i < 500; i++) await new Promise((r) => setTimeout(r, 10))
  }
  for (let guard = 0; guard < 10_000; guard++) {
    const next = clock.nextOwnerAt()
    if (next === null || next > end) break
    await clock.advance(Math.max(0, next - clock.t))
    await settleReal()
  }
  await clock.advance(Math.max(0, end - clock.t))
  await settleReal()
}

/** The real schedule's shape at a scale a real clock can wait out: 2 quick tries 10 ms apart, 2 at 20 ms, then 40 ms. */
export const TEST_SCHEDULE: ReachSchedule = { quickMs: [10, 10], minuteTries: 2, minuteMs: 20, slowMs: 40, slowLostMaxMs: 80 }

/**
 * An owner that looks at `machine` with the helper's list mode over `runner` (a FakeSsh), as the app's own does. On the
 * system clock and the scaled TEST_SCHEDULE unless the test gives its own clock (a FakeClock) and the real schedule.
 */
export function testReach(o: { runner: SshRunner; machine: RemoteMachineRecord; installId: string; log?: (m: string) => void; clock?: ReachClock; schedule?: ReachSchedule; quickMs?: readonly number[]; givenUp?: (did: string) => void; addresses?: () => string; front?: () => string | null }): Reach {
  const reach = createReach({
    clock: o.clock ?? systemReachClock(),
    schedule: o.schedule ?? (o.quickMs ? { ...TEST_SCHEDULE, quickMs: o.quickMs } : o.clock ? undefined : TEST_SCHEDULE),
    look: async (_did, signal) => ({ listing: await listKept({ runner: o.runner, installId: o.installId, log: o.log ?? (() => {}) }, o.machine, signal) }),
    addresses: o.addresses ?? (() => 'a'),
    ...(o.front ? { front: o.front } : {}),
    label: () => o.machine.host,
    // As the app's own: a tab's quick tries over are noted for the Services card (helper-health.ts).
    givenUp: o.givenUp ?? ((did) => noteLinkGivenUp(did)),
    log: o.log ?? (() => {}),
  })
  // On a fake clock the fake ssh's I/O is real: time moves on (tickOwner) only when the owner has nothing open, however slow the runner.
  if (o.clock instanceof FakeClock) o.clock.idle = () => reach.stateOf(o.machine.did)?.busy !== true
  return reach
}
