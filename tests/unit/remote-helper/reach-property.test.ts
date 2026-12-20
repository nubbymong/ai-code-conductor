/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the one rule of the owner of the tries (src/main/remote-helper/reach.ts), played at random.
 *
 * THE RULE. For a machine there is at most ONE look and at most ONE attach open at a time, whatever asked for them (a tab's drop,
 * a timer, an asker, a link, a sleep); and a tab that waits always has something that will come for it (a try open, a look owed, a
 * time on the clock) or has been let go (its wait is over). Each of the cases written one by one in reach.test.ts is one road to
 * breaking it; this plays the roads together, from a fixed seed, on the fake clock, and checks the rule after EVERY step.
 *
 * What a run does: tabs of two machines (some kept, some not) drop, leave, restart while they wait, or take another tab's place; a
 * look lists, misses, is refused or hangs; an attach links, fails on its own account, fails on the machine's, is told its session
 * is gone, or hangs (a tab whose container is stopped fails on its own account every time); the PC sleeps and wakes; the addresses change; askers look; a link comes up elsewhere; a Check passes; a press;
 * a machine is removed and added again. After every step it checks, besides the rule:
 *  - no tab is tried twice at once, and no attach is made for a tab whose wait is over or that left;
 *  - a tab that is not kept is never ended by the machine's list and never before its 95 seconds;
 *  - a machine that needs a Check is never tried by itself, and a press, a Check or a link that came up releases it;
 *  - an asker is never answered "not known" for a machine that is known;
 *  - every wait that is not over is the owner's (one a newer wait replaced is settled at once), and one timer serves the whole app.
 * At the end every machine answers and every tab is linked or ended, and every connection an attach made was given to its tab or
 * closed, once. The counts it reaches are asserted, so a run that reaches nothing cannot pass.
 */
import { describe, it, expect } from 'vitest'
import { createReach, ReachLeft, type ReachFailure, type ReachLook, type ReachWaiter } from '../../../src/main/remote-helper/reach'
import { FakeClock, helperDidNotRun, holder, listedWith, notReached, settle } from './reach-fixtures'

const S = 1000
const MIN = 60 * S
const HOUR = 60 * MIN

type Mode = 'up' | 'silent' | 'lost' | 'sign-in' | 'helper'

class AttachError extends Error { constructor(public failure: ReachFailure) { super(`attach: ${failure.kind}`) } }
class Spent extends Error {}
class ListGone extends Error {}
class Final extends Error {}

interface Mach { known: boolean; mode: Mode; hang: boolean; keeps: Set<string>; removals: number; looksOpen: number; attachesOpen: number }
interface Rec { tab: Tab; w: ReachWaiter<string>; since: number; state: 'pending' | 'linked' | 'ended'; left: boolean }
interface Tab { id: string; did: string; kept: boolean; sid: string; lastLinkAt: number; rec: Rec | null; cursed: boolean }

/** mulberry32: a small seeded generator, so a run is the same every time. */
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Reached {
  steps: number; looks: number; hungLooks: number; attempts: number; hungAttempts: number; links: number; ownFailures: number; machineFailures: number
  helperFailures: number; finalFailures: number; goneFailures: number
  endedLeft: number; endedGone: number; endedSpent: number; endedFinal: number; endedOther: number
  leaves: number; restarts: number; replaced: number; asks: number; asksCut: number; suspends: number; wakes: number; removals: number; addresses: number
  presses: number; checks: number; linkUps: number; stales: number; released: number; waitsBesideAttach: number; waitsBesideLook: number
  droppedKept: number; droppedNotKept: number; slowed: number; discards: number; maxLooksOpen: number; maxAttachesOpen: number
}

const REACHED = ['steps', 'looks', 'hungLooks', 'attempts', 'hungAttempts', 'links', 'ownFailures', 'machineFailures', 'helperFailures', 'finalFailures', 'goneFailures', 'endedLeft', 'endedGone', 'endedSpent', 'endedFinal', 'endedOther', 'leaves', 'restarts', 'replaced', 'asks', 'asksCut', 'suspends', 'wakes', 'removals', 'addresses', 'presses', 'checks', 'linkUps', 'stales', 'released', 'waitsBesideAttach', 'waitsBesideLook', 'droppedKept', 'droppedNotKept', 'slowed', 'discards', 'maxLooksOpen', 'maxAttachesOpen'] as const

async function play(seed: number, steps: number): Promise<{ reached: Reached; trail: string[] }> {
  const rng = prng(seed)
  const clock = new FakeClock()
  const machines: Record<string, Mach> = {}
  for (const did of ['m1', 'm2']) machines[did] = { known: true, mode: 'up', hang: false, keeps: new Set(), removals: 0, looksOpen: 0, attachesOpen: 0 }
  const tabs: Tab[] = [
    ['k1', 'm1', true], ['k2', 'm1', true], ['k3', 'm1', true], ['k4', 'm2', true], ['k5', 'm2', true], ['n1', 'm1', false], ['n2', 'm2', false], ['n3', 'm2', false],
  ].map(([id, did, kept]) => ({ id: id as string, did: did as string, kept: kept as boolean, sid: `rm${id}`, lastLinkAt: clock.t, rec: null, cursed: false }))
  for (const t of tabs) if (t.kept) machines[t.did].keeps.add(t.sid)

  const reached = Object.fromEntries(REACHED.map((k) => [k, 0])) as unknown as Reached
  const violations: string[] = []
  const trail: string[] = []
  const bad = (m: string): void => { violations.push(`${m} [step ${reached.steps}, t=${clock.t - 1_000_000}]`) }
  const openByTab: Record<string, number> = {}
  const askPending: Record<string, number> = { m1: 0, m2: 0 }
  /** Every wait ever made, so one a newer wait replaced and nobody settled is seen. */
  const recs: Rec[] = []
  const made = new Set<string>()
  const delivered = new Set<string>()
  const discarded = new Set<string>()
  let addr = 0
  let good = false
  let front: string | null = null
  let conns = 0

  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]
  const weighted = <T,>(xs: ReadonlyArray<readonly [T, number]>): T => {
    let r = rng() * xs.reduce((n, [, w]) => n + w, 0)
    for (const [x, w] of xs) { r -= w; if (r < 0) return x }
    return xs[xs.length - 1][0]
  }
  const aborted = (signal: AbortSignal): Promise<void> => new Promise<void>((r) => { if (signal.aborted) r(); else signal.addEventListener('abort', () => r(), { once: true }) })

  // ── the look the owner is given ───────────────────────────────────────────────────────────────────────────────────────────
  const look = async (did: string, signal: AbortSignal): Promise<ReachLook | null> => {
    const m = machines[did]
    if (!m.known) return null
    if (!askPending[did] && reach.stateOf(did)?.mode === 'needs-check') bad(`a look by itself on ${did} that needs a Check`)
    reached.looks += 1
    m.looksOpen += 1
    reached.maxLooksOpen = Math.max(reached.maxLooksOpen, m.looksOpen)
    if (m.looksOpen > 1) bad(`two looks open at once on ${did}`)
    try {
      const listing = m.mode === 'up' ? listedWith([...m.keeps].map((sid) => holder(sid)))
        : m.mode === 'helper' ? helperDidNotRun()
          : notReached(m.mode)
      const ms = good ? 0 : m.hang ? 5 * MIN : pick([0, 0, 0, 0, 300, 2 * S, 9 * S])
      if (m.hang && !good) reached.hungLooks += 1
      if (ms > 0) await Promise.race([clock.sleep(ms), aborted(signal)])
      if (signal.aborted) return { listing: { ok: false, why: 'aborted' } }
      return { listing }
    } finally {
      m.looksOpen -= 1
    }
  }

  // ── a tab's wait ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  function waiter(rec: Rec): ReachWaiter<string> {
    const tab = rec.tab
    return {
      id: tab.id,
      did: tab.did,
      kept: tab.kept,
      sid: tab.sid,
      launchedAt: () => tab.lastLinkAt,
      async attempt(): Promise<string> {
        reached.attempts += 1
        if (rec.state !== 'pending' || rec.left) bad(`${tab.id}: an attach for a tab whose wait is ${rec.left ? 'left' : 'over'}`)
        const m = machines[tab.did]
        if (reach.stateOf(tab.did)?.mode === 'needs-check') bad(`an attach by itself on ${tab.did} that needs a Check`)
        m.attachesOpen += 1
        openByTab[tab.id] = (openByTab[tab.id] ?? 0) + 1
        reached.maxAttachesOpen = Math.max(reached.maxAttachesOpen, m.attachesOpen)
        if (m.attachesOpen > 1) bad(`two attaches open at once on ${tab.did}`)
        if (openByTab[tab.id] > 1) bad(`${tab.id} is tried twice at once`)
        try {
          const hang = !good && rng() < 0.04
          const ms = good ? 0 : hang ? 5 * MIN : pick([0, 0, 0, 0, 300, 2 * S, 7 * S])
          if (hang) reached.hungAttempts += 1
          let out: 'link' | ReachFailure = 'link'
          if (!good) {
            if (!m.known || m.mode === 'silent' || m.mode === 'lost') out = { kind: 'machine', how: m.known ? (m.mode === 'silent' ? 'silent' : 'lost') : 'lost' }
            else if (m.mode === 'sign-in') out = { kind: 'final', how: 'sign-in' }
            else if (m.mode === 'helper') out = { kind: 'helper' }
            else if (tab.cursed) out = { kind: 'attach' }
            else if (tab.kept && !m.keeps.has(tab.sid) && rng() < 0.85) out = { kind: 'gone' }
            else out = weighted<'link' | ReachFailure>([['link', 70], [{ kind: 'attach' }, 18], [{ kind: 'machine', how: 'lost' }, 6], [{ kind: 'gone' }, 6]])
          }
          if (ms > 0) await clock.sleep(ms)
          if (out === 'link') {
            const c = `c${++conns}`
            made.add(c)
            return c
          }
          if (out.kind === 'attach') reached.ownFailures += 1
          else if (out.kind === 'machine') reached.machineFailures += 1
          else if (out.kind === 'helper') reached.helperFailures += 1
          else if (out.kind === 'final') reached.finalFailures += 1
          else reached.goneFailures += 1
          throw new AttachError(out)
        } finally {
          m.attachesOpen -= 1
          openByTab[tab.id] -= 1
        }
      },
      classify: (err) => (err instanceof AttachError ? err.failure : { kind: 'machine', how: 'lost' }),
      gone: () => new ListGone(`${tab.id}: its session is gone`),
      final: (how, cause) => Object.assign(new Final(`${tab.id}: final ${how}`), { cause }),
      spent: (why) => new Spent(why),
      slowed: () => { reached.slowed += 1; if (rec.state !== 'pending') bad(`${tab.id}: told it waits after its wait was over`) },
      discard: (c) => {
        reached.discards += 1
        if (!made.has(c) || discarded.has(c) || delivered.has(c)) bad(`${tab.id}: a connection closed that was closed or given already`)
        discarded.add(c)
      },
    }
  }

  function drop(tab: Tab, overBudget = false): void {
    const m = machines[tab.did]
    if (tab.kept && !m.keeps.has(tab.sid) && rng() < 0.8) m.keeps.add(tab.sid)
    if (tab.rec && tab.rec.state === 'pending') { tab.rec.left = true; reached.replaced += 1 }
    const rec: Rec = { tab, w: undefined as never, since: clock.t, state: 'pending', left: false }
    rec.w = waiter(rec)
    tab.rec = rec
    recs.push(rec)
    if (tab.kept) reached.droppedKept += 1
    else reached.droppedNotKept += 1
    if (m.attachesOpen > 0) reached.waitsBesideAttach += 1
    if (m.looksOpen > 0) reached.waitsBesideLook += 1
    reach.wait(rec.w, overBudget ? { overBudget: true } : {}).then((c) => {
      if (rec.state !== 'pending') bad(`${tab.id}: its wait was settled twice`)
      rec.state = 'linked'
      reached.links += 1
      if (!made.has(c) || delivered.has(c) || discarded.has(c)) bad(`${tab.id}: a connection given that was given or closed already`)
      delivered.add(c)
      tab.lastLinkAt = clock.t
      if (tab.rec === rec) tab.rec = null
    }, (e: unknown) => {
      if (rec.state !== 'pending') bad(`${tab.id}: its wait was settled twice`)
      rec.state = 'ended'
      if (e instanceof ReachLeft) reached.endedLeft += 1
      else if (e instanceof ListGone) {
        reached.endedGone += 1
        if (!tab.kept) bad(`${tab.id}: a tab that is not kept was ended by the machine's list`)
      } else if (e instanceof Spent) {
        reached.endedSpent += 1
        if (tab.kept) bad(`${tab.id}: a tab that is kept ended with its quick times spent`)
        else if (clock.t - rec.since < 95 * S) bad(`${tab.id}: a tab that is not kept ended after ${(clock.t - rec.since) / S} s, before its 95 s`)
      } else if (e instanceof Final) reached.endedFinal += 1
      else reached.endedOther += 1
      if (tab.rec === rec) tab.rec = null
    })
  }

  const idle = (kept: boolean | null): Tab[] => tabs.filter((t) => (kept === null || t.kept === kept) && (!t.rec || t.rec.state !== 'pending'))
  const waiting = (): Tab[] => tabs.filter((t) => t.rec && t.rec.state === 'pending')
  const machineIds = Object.keys(machines)

  // ── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const time = async (ms: number): Promise<void> => { await clock.advance(ms) }
  const steps_: Array<readonly [string, number, () => Promise<void> | void]> = [
    ['drop of a kept tab', 17, () => { const t = idle(true); if (t.length) drop(pick(t)); else return time(S) }],
    ['drop of a tab that is not kept', 9, () => { const t = idle(false); if (t.length) drop(pick(t)); else return time(S) }],
    ['a tab that waits is dropped again (a newer wait takes its place)', 2, () => { const t = waiting(); if (t.length) drop(pick(t)) }],
    ['a tab drops over its own budget', 2, () => { const t = idle(null); if (t.length) drop(pick(t), true) }],
    ['a tab leaves', 6, () => { const t = waiting(); if (t.length) { const x = pick(t); x.rec!.left = true; reached.leaves += 1; reach.leave(x.id) } }],
    ['a restart while the tab waits', 5, () => { const t = waiting(); if (t.length) { const x = pick(t); x.rec!.left = true; reached.restarts += 1; reach.leave(x.id); if (rng() < 0.75) drop(x) } }],
    ['a container stops or starts under a tab', 4, () => { const t = pick(tabs); t.cursed = rng() < 0.5 ? !t.cursed : t.kept ? false : true }],
    ['a link comes up', 4, () => { const did = pick(machineIds); reached.linkUps += 1; const was = reach.stateOf(did)?.mode; reach.linked(did); if (was === 'needs-check') reached.released += 1; if (reach.stateOf(did)?.mode === 'needs-check') bad(`${did}: a link that came up did not release the Check it needed`) }],
    ['an asker looks', 6, () => {
      const did = pick(machineIds)
      const m = machines[did]
      const removals = m.removals
      reached.asks += 1
      askPending[did] += 1
      void reach.ask(did).then((r) => {
        askPending[did] -= 1
        if (r === null && m.known && m.removals === removals) bad(`${did}: an asker was told the machine is not known, and it is`)
        if (r !== null && !r.listing.ok && r.listing.how === 'lost' && /sleep|cut/.test(r.listing.why)) reached.asksCut += 1
      })
    }],
    ['the machine changes (answers, silent, lost, refuses, helper)', 9, () => { const m = machines[pick(machineIds)]; m.mode = weighted<Mode>([['up', 30], ['silent', 20], ['lost', 12], ['helper', 8], ['sign-in', 4]]); m.hang = rng() < 0.12 }],
    ['a session ends over there', 2, () => { const t = pick(tabs.filter((x) => x.kept)); machines[t.did].keeps.delete(t.sid) }],
    ['the PC sleeps and wakes', 4, async () => {
      reached.suspends += 1
      reach.suspend()
      await time(pick([0, S, 5 * S]))
      clock.jump(pick([10 * MIN, 40 * MIN, 3 * HOUR]))
      if (rng() < 0.6) { reached.wakes += 1; reach.resume() }
      await time(0)
    }],
    ['the addresses change', 3, () => { reached.addresses += 1; addr += 1 }],
    ['a Check passes', 2, () => { const did = pick(machineIds); reached.checks += 1; const was = reach.stateOf(did)?.mode; reach.checked(did); if (was === 'needs-check') reached.released += 1; if (reach.stateOf(did)?.mode === 'needs-check') bad(`${did}: a Check that passed did not release the machine`) }],
    ['a press', 2, () => { const did = pick(machineIds); reached.presses += 1; const was = reach.stateOf(did)?.mode; reach.press(did); if (was === 'needs-check') reached.released += 1; if (reach.stateOf(did)?.mode === 'needs-check') bad(`${did}: a press did not release the machine`) }],
    ['something the app did makes the kept answer old', 2, () => { reached.stales += 1; reach.stale(pick(machineIds)) }],
    ['a machine is removed', 2, () => { const did = pick(machineIds); if (machines[did].known) { machines[did].known = false; machines[did].removals += 1; reached.removals += 1; reach.forget(did) } }],
    ['a machine is added again', 3, () => { const m = machines[pick(machineIds)]; if (!m.known) { m.known = true; m.mode = 'up' } }],
    ['the front tab changes', 1, () => { front = pick([null, ...tabs.map((t) => t.id)]) }],
    ['time passes', 24, () => time(weighted<number>([[300, 6], [1 * S, 20], [3 * S, 20], [10 * S, 16], [40 * S, 10], [200 * S, 8], [20 * MIN, 5], [2 * HOUR, 2]]))],
  ]

  // ── the rule, after every step ────────────────────────────────────────────────────────────────────────────────────────────
  function check(): void {
    // Every wait that is not over is the owner's: one a newer wait replaced, or one that left, was settled by it at once.
    const pending = recs.filter((x) => x.state === 'pending').length
    let inOwner = 0
    let someoneDue = false
    for (const did of machineIds) {
      const st = reach.stateOf(did)
      if (!st) continue
      inOwner += st.waiting
      if (st.mode === 'needs-check' && st.waiting > 0) bad(`${did}: tabs wait on a machine that needs a Check`)
      if (st.waiting > 0 && !st.busy && st.dueAt === null) bad(`${did}: ${st.waiting} tab(s) wait and nothing is under way, owed or due`)
      if (st.waiting > 0 && !st.busy && st.dueAt !== null) someoneDue = true
      if (st.waiting === 0 && !st.busy && st.dueAt !== null) bad(`${did}: nothing waits and a look is owed (due at ${st.dueAt})`)
    }
    if (inOwner !== pending) bad(`the owner holds ${inOwner} waits and ${pending} tabs wait`)
    if (clock.armed > 1) bad(`${clock.armed} timers of the owner are armed`)
    if (someoneDue && clock.armed !== 1) bad('a try is due and no timer is armed')
    const snap = reach.snapshot()
    if (snap.timers !== clock.armed) bad(`the owner counts ${snap.timers} timers, the clock has ${clock.armed}`)
    if (violations.length > 0) throw new Error(`${violations[0]}\nseed ${seed}; the last steps:\n  ${trail.slice(-14).join('\n  ')}`)
  }

  const reach = createReach({
    clock,
    look,
    addresses: () => `a${addr}`,
    front: () => front,
    label: (d) => d,
    givenUp: () => {},
    reached: () => {},
    log: () => {},
  })

  for (let i = 0; i < steps; i++) {
    const [name, , run] = weighted(steps_.map((s) => [s, s[1]] as const))
    reached.steps = i
    trail.push(`${i}: ${name}`)
    await run()
    await settle(80)
    await clock.advance(0)
    check()
  }

  // ── the end: every machine answers ───────────────────────────────────────────────────────────────────────────────────────
  trail.push('the end: every machine answers')
  good = true
  for (const t of tabs) t.cursed = false
  for (const did of machineIds) {
    const m = machines[did]
    m.known = true
    m.mode = 'up'
    m.hang = false
    for (const t of tabs) if (t.did === did && t.kept && t.rec?.state === 'pending') m.keeps.add(t.sid)
  }
  for (let i = 0; i < 60 * 4; i++) {
    await clock.advance(MIN)
    await settle(80)
    check()
  }
  for (const x of recs) if (x.state === 'pending') bad(`${x.tab.id}: still waits after every machine answered for four hours`)
  if (violations.length > 0) throw new Error(`${violations[0]}\nseed ${seed}; the last steps:\n  ${trail.slice(-14).join('\n  ')}`)
  for (const c of made) if (delivered.has(c) === discarded.has(c)) bad(`${c}: a connection an attach made was ${delivered.has(c) ? 'given and closed' : 'neither given nor closed'}`)
  const snap = reach.snapshot()
  if (snap.waiters !== 0 || snap.flights !== 0 || snap.timers !== 0) bad(`something is left: ${JSON.stringify(snap)}`)
  if (Object.values(askPending).some((n) => n !== 0)) bad('an asker was never answered')
  if (violations.length > 0) throw new Error(`${violations[0]}\nseed ${seed}`)
  return { reached, trail }
}

describe('the rule of the owner of the tries, played at random from a fixed seed', () => {
  it('keeps at most one look and one attach open for a machine and something coming for every tab that waits, through 5000 steps', async () => {
    const { reached } = await play(0x5eed41, 5000)
    // It counts what it reached, so it cannot pass empty: about 40% of what this seed makes it reach (the run is the same every time).
    expect(reached.maxLooksOpen).toBe(1)
    expect(reached.maxAttachesOpen).toBe(1)
    const atLeast: Partial<Record<keyof Reached, number>> = {
      looks: 600, hungLooks: 12, attempts: 450, hungAttempts: 18, links: 80, ownFailures: 150, machineFailures: 150, helperFailures: 8, finalFailures: 4, goneFailures: 8,
      endedLeft: 300, endedGone: 4, endedSpent: 20, endedFinal: 60, leaves: 70, restarts: 50, replaced: 60, asks: 120, asksCut: 5, suspends: 60, wakes: 40,
      removals: 20, addresses: 40, presses: 30, checks: 40, linkUps: 70, stales: 30, released: 10, waitsBesideAttach: 130, waitsBesideLook: 50,
      droppedKept: 300, droppedNotKept: 150, slowed: 70, discards: 6,
    }
    for (const [name, n] of Object.entries(atLeast)) expect(reached[name as keyof Reached], name).toBeGreaterThanOrEqual(n)
  })
})
