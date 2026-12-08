// The app's record of each tab's canvas decisions and its one door
// (src/main/canvas/decision-inbox.ts; 2.1.3-beta.31, planning #536, plan
// section 3.4, D6 one owner per decision, D9 never dropped, D15 at least once).
// Pure: the holder is a stand-in that keeps, prints and gives back items as
// the helper's inbox does (helper/tests own the real one).
import { describe, it, expect, beforeEach } from 'vitest'
import {
  DecisionInbox,
  readsHookReply,
  readsHookReplyBy,
  decisionKeyOf,
  isDelivered,
  noInboxWhy,
  type DecisionInboxDeps,
  type DecisionInboxRecordItem,
  type InboxHolderPort,
  type RouteReading,
} from '../../../src/main/canvas/decision-inbox'
import { INBOX_KEY_RE, INBOX_OFFERS_MAX, type InboxStateItem, type InboxTook } from '../../../src/main/session-helper/protocol'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'

const SID = 'tab-one'
const CANVAS = 'c0ffee12'

const flush = () => new Promise<void>((r) => setImmediate(r))

/** A line for review `n` of the test's canvas. */
const reviewLine = (n: number) => `Review #${n} - 1 note · canvas_review R${n}`

/**
 * A stand-in holder: keeps items by key (`held`, `offered`, `handed`), prints
 * every held item under the offer cap at the main agent's Stop, and answers
 * put, take and list as the helper does. `received` is what reached the agent
 * from it. A print whose "printed" word is never written (`printNoWord`)
 * reaches the agent and leaves the item held, its offer counted: one of the
 * three named duplicate cases.
 */
/** An error as the connection rejects with: the holder's code (HolderError). */
const holderError = (code: string, message: string): Error => Object.assign(new Error(message), { code })

class StandInHolder {
  readonly items = new Map<string, { line: string; state: 'held' | 'offered' | 'handed'; offers: number }>()
  readonly calls: string[] = []
  attached = false
  routed = true
  /** Fix round 1: the next attach is a take-over of the session kept running. */
  adopted = false
  /** Fix round 1 (review MINOR): the next put reaches the holder, which keeps
   *  it, and its answer is lost (no answer in time). */
  loseNextPutAnswer = false
  readonly port: InboxHolderPort

  constructor(private readonly received: string[]) {
    const self = this
    this.port = {
      put: async (key, line) => {
        this.calls.push(`put ${key}`)
        if (!this.attached) throw holderError('io', 'the connection is closed')
        if (!this.items.has(key)) this.items.set(key, { line, state: 'held', offers: 0 })
        if (this.loseNextPutAnswer) {
          this.loseNextPutAnswer = false
          throw holderError('timeout', 'the holder did not answer inbox.put')
        }
        return this.list()
      },
      take: async (keys) => {
        this.calls.push(`take ${keys.join(',')}`)
        if (!this.attached) throw holderError('io', 'the connection is closed')
        return keys.map((key) => {
          const i = this.items.get(key)
          if (!i) return { key, was: 'none' as InboxTook }
          if (i.state !== 'offered') this.items.delete(key)
          return { key, was: i.state as InboxTook }
        })
      },
      list: async () => {
        this.calls.push('list')
        if (!this.attached) throw holderError('io', 'the connection is closed')
        return this.list()
      },
      routed: () => this.attached && this.routed,
      get adopted() { return self.adopted },
    }
  }

  list(): InboxStateItem[] {
    return [...this.items].map(([key, i]) => ({ key, state: i.state, offers: i.offers }))
  }

  /** Open the reply at the main agent's Stop: every held item under the cap. */
  offer(): string[] {
    const keys: string[] = []
    for (const [key, i] of this.items) {
      if (i.state !== 'held' || i.offers >= INBOX_OFFERS_MAX) continue
      i.state = 'offered'
      i.offers++
      keys.push(key)
    }
    return keys
  }

  /** The reply was printed; with `word`, the printed word was written. */
  printed(keys: string[], word: boolean): void {
    for (const key of keys) {
      const i = this.items.get(key)
      if (!i) continue
      this.received.push(key)
      i.state = word ? 'handed' : 'held'
    }
  }
}

function makeDeps(route: () => RouteReading = () => ({ route: 'none', why: 'gateway-off' }), takes: (sid: string) => boolean = () => true) {
  const changed: string[] = []
  const saved: number[] = []
  const deps: DecisionInboxDeps = {
    route: () => route(),
    takesHookReply: (sid) => takes(sid),
    save: (items) => { saved.push(items.length) },
    changed: (sid) => { changed.push(sid) },
  }
  return { deps, changed, saved }
}

describe('the decision key', () => {
  it('names the canvas and the review, or the canvas, the version and its verdict, within the holder\'s key pattern', () => {
    expect(decisionKeyOf(CANVAS, reviewLine(3))).toBe(`${CANVAS}:R3`)
    expect(decisionKeyOf(CANVAS, 'Approved v7 on the canvas · canvas_version_verdict recorded')).toBe(`${CANVAS}:v7:approved`)
    const other = decisionKeyOf(CANVAS, 'something else')
    expect(other).toMatch(new RegExp(`^${CANVAS}:x[0-9a-f]{16}$`))
    expect(decisionKeyOf(undefined, reviewLine(1))).toBe('nocanvas:R1')
    expect(decisionKeyOf('BAD ID', reviewLine(1))).toBe('nocanvas:R1')
    for (const k of [decisionKeyOf(CANVAS, reviewLine(999999999)), other, decisionKeyOf('a'.repeat(64), 'Rejected v123456789')]) expect(INBOX_KEY_RE.test(k), k).toBe(true)
  })

  // Fix round 1 (review NIT): the canvas's own fields name the decision when
  // the caller has them, so a change of the line's words does not change it.
  it('taken from the canvas fields when given (a review, or a version and its verdict), the line only as text', () => {
    expect(decisionKeyOf(CANVAS, 'any words at all', { reviewId: 'R4' })).toBe(`${CANVAS}:R4`)
    expect(decisionKeyOf(CANVAS, 'any words at all', { versionId: 'v9', verdict: 'Approved' })).toBe(`${CANVAS}:v9:approved`)
    // A field that does not read falls back to the line.
    expect(decisionKeyOf(CANVAS, reviewLine(2), { reviewId: 'R4; rm' })).toBe(`${CANVAS}:R2`)
    expect(decisionKeyOf(CANVAS, reviewLine(2), { versionId: 'v9', verdict: 'maybe' })).toBe(`${CANVAS}:R2`)
  })

  it('the record keys a marker the queue or the chain carries by the item filed with that line and canvas, never by reading the line again', async () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const { key } = inbox.file(SID, 'Words a later build may change', CANVAS, undefined, { reviewId: 'R5' })
    expect(key).toBe(`${CANVAS}:R5`)
    expect(inbox.keyOf(SID, 'Words a later build may change', CANVAS)).toBe(key)
    // Not filed: read out of the line, as before.
    expect(inbox.keyOf(SID, reviewLine(6), CANVAS)).toBe(`${CANVAS}:R6`)
    await expect(inbox.claim(SID, inbox.keyOf(SID, 'Words a later build may change', CANVAS))).resolves.toBe('go')
  })
})

describe('the record and its one door, with a stand-in holder (random order)', () => {
  /** A small seeded PRNG, so a failing order can be replayed. */
  function prng(seed: number) {
    let s = seed >>> 0
    return () => {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  async function run(seed: number, failures: boolean) {
    const rnd = prng(seed)
    const received: string[] = []
    /** Keys a named failure was put in for (they may arrive twice). */
    const named = new Set<string>()
    const holder = new StandInHolder(received)
    const { deps } = makeDeps()
    let inbox = new DecisionInbox(deps)
    const filed: string[] = []
    let n = 0
    /** The app restarted since the last attach: the next one is a take-over
     *  of the session the holder kept running (fix round 1). */
    let restarted = false

    const attach = async () => {
      holder.attached = true
      holder.adopted = restarted
      restarted = false
      await inbox.attachHolder(SID, holder.port)
      holder.adopted = false
      await flush()
    }
    const detach = () => { holder.attached = false; inbox.detachHolder(SID, holder.port) }
    const stop = async (word: boolean) => {
      const keys = holder.offer()
      // A Stop the app is told about types nothing the holder has offered.
      for (const key of keys) {
        if (inbox.get(SID, key)) expect(await inbox.claim(SID, key), `claim of ${key} while offered`).not.toBe('go')
      }
      holder.printed(keys, word)
      if (!word) for (const k of keys) named.add(k)
      if (holder.attached) inbox.holderSaid(SID, holder.list(), holder.port)
      await flush()
    }
    const typeIdle = async (confirm: boolean) => {
      for (const item of inbox.list(SID)) {
        if (isDelivered(item.state)) continue
        const a = await inbox.claim(SID, item.key)
        if (a !== 'go') continue
        received.push(item.key)
        if (confirm) inbox.delivered(SID, item.key, 'typed')
        else { named.add(item.key); inbox.release(SID, item.key, 'not-drawn') }
        await flush()
      }
    }

    await attach()
    for (let step = 0; step < 60; step++) {
      const r = rnd()
      if (r < 0.25) {
        n++
        // Fix round 1 (review MINOR): a put that reached the holder and whose
        // answer was lost. Not a named failure: it may never cause a repeat.
        if (failures && rnd() < 0.3) holder.loseNextPutAnswer = true
        const key = inbox.file(SID, reviewLine(n), CANVAS).key
        filed.push(key)
        await flush()
        holder.loseNextPutAnswer = false
      } else if (r < 0.4) await stop(!(failures && rnd() < 0.3))
      else if (r < 0.55) await typeIdle(!(failures && rnd() < 0.3))
      else if (r < 0.7) { if (!holder.attached) await attach() }
      else if (r < 0.8) { if (holder.attached) detach() }
      else if (r < 0.9) {
        // The app restarts: a new record from what was saved; the
        // connection goes with the app.
        const kept = inbox.all()
        detach()
        inbox = new DecisionInbox(deps)
        inbox.load(kept)
        restarted = true
      } else await stop(true)
    }
    // Drain: attached, at the idle prompt and at Stops, until all is delivered.
    if (!holder.attached) await attach()
    // Fix round 2 (recheck MAJOR): what a restart left ENDED and the holder
    // does not list (it was with the app) comes back only by the user's Send
    // again; nothing else in this run ends a session.
    for (const item of inbox.list(SID)) if (item.ended) inbox.unpark(SID, item.key)
    for (let i = 0; i < 12; i++) {
      await stop(true)
      await typeIdle(true)
    }
    return { received, named, filed, inbox, holder }
  }

  for (const seed of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]) {
    it(`seed ${seed}: never both typed and handed, and every item delivered once`, async () => {
      const { received, filed, inbox } = await run(seed, false)
      for (const key of filed) {
        expect(received.filter((k) => k === key), key).toHaveLength(1)
        // Delivered, or gone from the record: a restart keeps only what was not delivered.
        expect(inbox.settled(SID, key), key).toBe(true)
      }
    })

    it(`seed ${seed} with named failures (a print with no printed word, a typed line not confirmed): a repeat only for those`, async () => {
      const { received, named, filed, inbox } = await run(seed, true)
      for (const key of filed) {
        const times = received.filter((k) => k === key).length
        expect(times, key).toBeGreaterThanOrEqual(1)
        if (!named.has(key)) expect(times, key).toBe(1)
        // Delivered, or gone from the record: a restart keeps only what was not delivered.
        expect(inbox.settled(SID, key), key).toBe(true)
      }
    })
  }
})

describe('the holder route', () => {
  let received: string[]
  let holder: StandInHolder
  let inbox: DecisionInbox
  let changed: string[]

  beforeEach(async () => {
    received = []
    holder = new StandInHolder(received)
    const d = makeDeps()
    changed = d.changed
    inbox = new DecisionInbox(d.deps)
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
  })

  it('a filing is put into the holder at once, whatever the turn reads', async () => {
    expect(inbox.routeOf(SID)).toEqual({ route: 'holder' })
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    expect(holder.items.get(key)?.state).toBe('held')
    expect(inbox.get(SID, key)).toMatchObject({ place: 'holder', state: 'waiting' })
  })

  it('an item handed while the app is attached clears its notice and leaves the pull', async () => {
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    inbox.setReason(SID, key, 'busy-timeout')
    expect(inbox.get(SID, key)?.reason).toBe('busy-timeout')
    changed.length = 0
    holder.printed(holder.offer(), true)
    inbox.holderSaid(SID, holder.list(), holder.port)
    await flush()
    expect(inbox.get(SID, key)).toMatchObject({ state: 'handed' })
    expect(inbox.get(SID, key)?.reason).toBeUndefined()
    expect(changed).toContain(SID)
    // The handed key was taken, so the holder can forget it.
    expect(holder.items.has(key)).toBe(false)
    await expect(inbox.pull(SID)).resolves.toEqual({ listed: [], arriving: [] })
  })

  it('a claim types nothing the holder answered offered or handed', async () => {
    const one = inbox.file(SID, reviewLine(1), CANVAS)
    const two = inbox.file(SID, reviewLine(2), CANVAS)
    await Promise.all([one.settled, two.settled])
    holder.offer()
    await expect(inbox.claim(SID, one.key)).resolves.toBe('wait')
    holder.printed([one.key], true)
    await expect(inbox.claim(SID, one.key)).resolves.toBe('done')
    expect(inbox.get(SID, one.key)?.state).toBe('handed')
    // `two` was offered too, and printed with no word: back to held, so the
    // take gives it up and the app types it.
    holder.printed([two.key], false)
    await expect(inbox.claim(SID, two.key)).resolves.toBe('go')
    expect(holder.items.has(two.key)).toBe(false)
    expect(inbox.get(SID, two.key)).toMatchObject({ place: 'app', state: 'waiting' })
    // While claimed, nothing else delivers it.
    await expect(inbox.claim(SID, two.key)).resolves.toBe('wait')
    inbox.delivered(SID, two.key, 'typed')
    await expect(inbox.claim(SID, two.key)).resolves.toBe('done')
  })

  it('a release on the holder route puts the item back into the holder', async () => {
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    await expect(inbox.claim(SID, key)).resolves.toBe('go')
    expect(holder.items.has(key)).toBe(false)
    inbox.release(SID, key, 'not-drawn')
    await flush()
    expect(holder.items.get(key)?.state).toBe('held')
    expect(inbox.get(SID, key)?.place).toBe('holder')
  })

  it('no holder attached: an item with it waits for the next attach (never typed blind)', async () => {
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    holder.attached = false
    inbox.detachHolder(SID, holder.port)
    await expect(inbox.claim(SID, key)).resolves.toBe('wait')
    // A filing while detached stays with the app, and the route reads holder still.
    expect(inbox.routeOf(SID)).toEqual({ route: 'holder' })
    const later = inbox.file(SID, reviewLine(2), CANVAS)
    await later.settled
    expect(inbox.get(SID, later.key)).toMatchObject({ place: 'app', state: 'waiting' })
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
    await flush()
    expect(holder.items.get(later.key)?.state).toBe('held')
  })

  it('a put the holder refuses (busy, bad-field, not-connected) leaves the item with the app, with why', async () => {
    for (const code of ['busy', 'bad-field', 'not-connected']) {
      holder.port.put = async () => { throw holderError(code, 'refused') }
      const { key, settled } = inbox.file(SID, `Review #9 - ${code} · canvas_review R9${code.length}`, CANVAS)
      await settled
      expect(inbox.get(SID, key), code).toMatchObject({ place: 'app', state: 'waiting', reason: 'holder-put-failed' })
      await expect(inbox.claim(SID, key), code).resolves.toBe('go')
    }
  })

  // Fix round 1 (review MINOR): a put whose answer never came may have
  // reached the holder. Mutant: move it to the app on any failure; the app
  // then types it while the holder hands it at its next Stop, a repeat
  // outside the three D15 names.
  it('a put with no answer (it reached the holder) leaves the item with the holder; the next Stop hands it, and the app types nothing', async () => {
    holder.loseNextPutAnswer = true
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    expect(holder.items.get(key)?.state).toBe('held')
    expect(inbox.get(SID, key)).toMatchObject({ place: 'holder', state: 'waiting', reason: 'holder-unconfirmed' })
    const keys = holder.offer()
    expect(keys).toEqual([key])
    await expect(inbox.claim(SID, key)).resolves.toBe('wait')
    holder.printed(keys, true)
    inbox.holderSaid(SID, holder.list(), holder.port)
    await flush()
    expect(inbox.get(SID, key)?.state).toBe('handed')
    await expect(inbox.claim(SID, key)).resolves.toBe('done')
    expect(received).toEqual([key])
  })

  it('a put with no answer that never reached the holder: the claim\'s take says none, and the app types it', async () => {
    holder.port.put = async () => { throw holderError('timeout', 'no answer') }
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    expect(inbox.get(SID, key)?.place).toBe('holder')
    await expect(inbox.claim(SID, key)).resolves.toBe('go')
    expect(inbox.get(SID, key)).toMatchObject({ place: 'app', state: 'waiting' })
  })

  // Fix round 1 (review BLOCKER 2): the session teardown invariant
  // (sessions/launch-bindings.ts). Mutant: a session's end leaves its items
  // claimable, so the next run types them into a new conversation.
  it('a session ended keeps what was not delivered, ENDED: nothing claims, puts, carries or pulls it; Send again (unpark) brings it back', async () => {
    holder.attached = false
    inbox.detachHolder(SID, holder.port)
    const kept = new DecisionInbox(makeDeps(() => ({ route: 'gateway' })).deps)
    const { key } = kept.file(SID, reviewLine(1), CANVAS)
    const done = kept.file(SID, reviewLine(2), CANVAS).key
    await expect(kept.claim(SID, done)).resolves.toBe('go')
    kept.delivered(SID, done, 'typed')
    kept.sessionEnded(SID)
    expect(kept.get(SID, key)).toMatchObject({ state: 'waiting', reason: 'session-gone', ended: true })
    // What it delivered leaves the record.
    expect(kept.get(SID, done)).toBeUndefined()
    await expect(kept.claim(SID, key)).resolves.toBe('wait')
    expect(kept.claimHere(SID, key)).toBe('wait')
    expect(kept.replyFor(SID, 'Stop')).toBeNull()
    await expect(kept.pull(SID)).resolves.toEqual({ listed: [], arriving: [] })
    // A holder attached for the next run (not a take-over): not put there.
    const next = new StandInHolder([])
    next.attached = true
    await kept.attachHolder(SID, next.port)
    await flush()
    expect(next.calls).toEqual(['list'])
    expect(kept.get(SID, key)?.ended).toBe(true)
    // The user's Send again: back, and the door opens.
    expect(kept.unpark(SID, key)).toBe(true)
    expect(kept.get(SID, key)?.ended).toBeUndefined()
    expect(kept.get(SID, key)?.reason).toBeUndefined()
    await expect(kept.claim(SID, key)).resolves.toBe('go')
  })

  it('a session ended with an item with its holder keeps that place; Send again with no holder attached makes it the app\'s', async () => {
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    holder.attached = false
    inbox.sessionEnded(SID)
    expect(inbox.get(SID, key)).toMatchObject({ place: 'holder', state: 'waiting', ended: true, reason: 'session-gone' })
    expect(inbox.unpark(SID, key)).toBe(true)
    expect(inbox.get(SID, key)).toMatchObject({ place: 'app', state: 'waiting' })
    await expect(inbox.claim(SID, key)).resolves.toBe('go')
  })
})

describe('a take-over of the session kept running (fix round 1)', () => {
  // Fix round 2 (recheck MAJOR): the holder's own list is the only proof an
  // item is that conversation's. Mutant: an adopted attach brings back every
  // ENDED item of the tab, so `b` is put into the holder and typed.
  it('an adopted attach brings back only what its holder lists; one with the app when the run ended stays ENDED, put nowhere, for Send again; the typing is told', async () => {
    const resumed: string[] = []
    const deps = { ...makeDeps().deps, resumed: (sid: string) => { resumed.push(sid) } }
    const holder = new StandInHolder([])
    holder.attached = true
    const before = new DecisionInbox(deps)
    await before.attachHolder(SID, holder.port)
    const a = before.file(SID, reviewLine(1), CANVAS)
    const b = before.file(SID, reviewLine(2), CANVAS)
    await Promise.all([a.settled, b.settled])
    // `b` taken back for the typing, then the app quits before it is typed.
    await expect(before.claim(SID, b.key)).resolves.toBe('go')
    before.sessionEnded(SID)
    holder.attached = false
    // The next run reads the record back.
    const after = new DecisionInbox(deps)
    after.load(before.all())
    expect(after.list(SID).map((i) => [i.key, i.place, i.ended])).toEqual([[a.key, 'holder', true], [b.key, 'app', true]])
    holder.attached = true
    holder.adopted = true
    const callsBefore = holder.calls.length
    await after.attachHolder(SID, holder.port)
    await flush()
    expect(resumed).toEqual([SID])
    expect(after.get(SID, a.key)).toMatchObject({ place: 'holder', state: 'waiting' })
    expect(after.get(SID, a.key)?.ended).toBeUndefined()
    // `b` the holder does not list: nothing says it is this conversation's.
    expect(after.get(SID, b.key)).toMatchObject({ place: 'app', state: 'waiting', ended: true, reason: 'session-gone' })
    expect(holder.calls.slice(callsBefore)).toEqual(['list'])
    expect(holder.items.has(b.key)).toBe(false)
    await expect(after.claim(SID, b.key)).resolves.toBe('wait')
    // The user's Send again brings it back.
    expect(after.unpark(SID, b.key)).toBe(true)
    await expect(after.claim(SID, b.key)).resolves.toBe('go')
  })

  // Fix round 2 (recheck MAJOR): a Restart, then an update (or a crash) that
  // keeps the next session. Mutant: the adopted attach brings back every
  // ENDED item of the tab: D1, filed in the session the Restart ended, is put
  // into the new session's holder and handed at its next Stop.
  for (const how of ['an update', 'a crash'] as const) {
    it(`a take-over after ${how} brings back nothing of a session a Restart ended before it: D1 stays ENDED and is put nowhere, D2 comes back`, async () => {
      const resumed: string[] = []
      const deps = { ...makeDeps().deps, resumed: (sid: string) => { resumed.push(sid) } }
      const before = new DecisionInbox(deps)
      // P1, launched in this run; D1 filed and put there.
      const p1 = new StandInHolder([])
      p1.attached = true
      await before.attachHolder(SID, p1.port)
      const d1 = before.file(SID, reviewLine(1), CANVAS)
      await d1.settled
      expect(p1.items.get(d1.key)?.state).toBe('held')
      // Restart: the session ends, and so does its holder.
      before.sessionEnded(SID)
      p1.attached = false
      // P2, launched in the same tab: a fresh attach puts none of what ended.
      const got: string[] = []
      const p2 = new StandInHolder(got)
      p2.attached = true
      await before.attachHolder(SID, p2.port)
      await flush()
      expect(p2.calls).toEqual(['list'])
      expect(before.get(SID, d1.key)).toMatchObject({ place: 'app', ended: true, reason: 'session-gone' })
      const d2 = before.file(SID, reviewLine(2), CANVAS)
      await d2.settled
      expect(p2.items.get(d2.key)?.state).toBe('held')
      // The update keeps P2 (its teardown ends what was not delivered); a
      // crash runs no teardown at all. Either way the record is what was saved.
      if (how === 'an update') before.sessionEnded(SID)
      p2.attached = false
      const after = new DecisionInbox(deps)
      after.load(before.all())
      // The next run takes P2 over.
      p2.attached = true
      p2.adopted = true
      await after.attachHolder(SID, p2.port)
      await flush()
      expect(after.get(SID, d1.key)).toMatchObject({ place: 'app', state: 'waiting', ended: true })
      expect(p2.items.has(d1.key)).toBe(false)
      expect(p2.calls.filter((c) => c === `put ${d1.key}`)).toEqual([])
      await expect(after.claim(SID, d1.key)).resolves.toBe('wait')
      expect(after.get(SID, d2.key)).toMatchObject({ place: 'holder', state: 'waiting' })
      expect(after.get(SID, d2.key)?.ended).toBeUndefined()
      expect(resumed).toEqual([SID])
      // P2's next Stop hands D2 only.
      const keys = p2.offer()
      expect(keys).toEqual([d2.key])
      p2.printed(keys, true)
      after.holderSaid(SID, p2.list(), p2.port)
      expect(after.get(SID, d2.key)?.state).toBe('handed')
      expect(got).toEqual([d2.key])
    })
  }

  // Fix round 2 (recheck MINOR): a session's end runs at once in the kill,
  // and its connection stays open until its term.end is answered. Mutants:
  // holderSaid and a put's answer take any port's word (D1 comes back with
  // the old holder, then the next launch's attach finds it missing and puts
  // it there); claim does not read ENDED again after its take; an attach of
  // the ended session's port is taken.
  describe('a frame from the port of a session that ended (fix round 2)', () => {
    /** `adopted`: the session that ends is a take-over's (its port speaks
     *  for ENDED items while it is the tab's holder). */
    async function ended(adopted = false) {
      const inbox = new DecisionInbox(makeDeps().deps)
      const old = new StandInHolder([])
      old.attached = true
      old.adopted = adopted
      await inbox.attachHolder(SID, old.port)
      const d1 = inbox.file(SID, reviewLine(1), CANVAS)
      await d1.settled
      return { inbox, old, key: d1.key }
    }
    async function nextLaunch(inbox: DecisionInbox): Promise<StandInHolder> {
      const fresh = new StandInHolder([])
      fresh.attached = true
      await inbox.attachHolder(SID, fresh.port)
      await flush()
      return fresh
    }

    for (const adopted of [false, true]) {
      it(`its list (an offer the kill cut, back as held) brings nothing back, and the next launch's attach puts nothing${adopted ? ' (a take-over port)' : ''}`, async () => {
        const { inbox, old, key } = await ended(adopted)
        inbox.sessionEnded(SID)
        inbox.holderSaid(SID, old.list(), old.port)
        expect(inbox.get(SID, key)).toMatchObject({ place: 'holder', ended: true, reason: 'session-gone' })
        old.attached = false
        inbox.detachHolder(SID, old.port)
        const fresh = await nextLaunch(inbox)
        expect(fresh.calls).toEqual(['list'])
        expect(inbox.get(SID, key)).toMatchObject({ place: 'app', ended: true, reason: 'session-gone' })
      })
    }

    it('its word that a decision was handed still stands: it reached its own conversation before the end', async () => {
      const { inbox, old, key } = await ended()
      inbox.sessionEnded(SID)
      old.printed(old.offer(), true)
      inbox.holderSaid(SID, old.list(), old.port)
      await flush()
      expect(inbox.get(SID, key)?.state).toBe('handed')
      expect(inbox.get(SID, key)?.ended).toBeUndefined()
      expect(old.items.has(key)).toBe(false)
    })

    it('the answer of a put on its way at the end brings nothing back; a refusal keeps the reason it ended with', async () => {
      for (const [answer, adopted] of [['state', false], ['state', true], ['not-connected', false]] as const) {
        const inbox = new DecisionInbox(makeDeps().deps)
        const old = new StandInHolder([])
        old.attached = true
        old.adopted = adopted
        await inbox.attachHolder(SID, old.port)
        let go!: () => void
        const gate = new Promise<void>((r) => { go = r })
        const put = old.port.put
        old.port.put = async (k, line) => {
          if (answer === 'not-connected') { await gate; throw holderError('not-connected', 'not attached') }
          const list = await put(k, line)
          await gate
          return list
        }
        const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
        await flush()
        inbox.sessionEnded(SID)
        go()
        await settled
        expect(inbox.get(SID, key), `${answer}${adopted ? ' adopted' : ''}`).toMatchObject({ ended: true, reason: 'session-gone' })
        old.attached = false
        inbox.detachHolder(SID, old.port)
        const fresh = await nextLaunch(inbox)
        expect(fresh.calls, `${answer}${adopted ? ' adopted' : ''}`).toEqual(['list'])
        expect(inbox.get(SID, key), `${answer}${adopted ? ' adopted' : ''}`).toMatchObject({ place: 'app', ended: true, reason: 'session-gone' })
      }
    })

    it('a claim whose take was on its way at the end answers wait, and the decision stays ENDED', async () => {
      const { inbox, old, key } = await ended()
      let go!: () => void
      const gate = new Promise<void>((r) => { go = r })
      const take = old.port.take
      old.port.take = async (keys) => { const was = await take(keys); await gate; return was }
      const claim = inbox.claim(SID, key)
      await flush()
      inbox.sessionEnded(SID)
      go()
      await expect(claim).resolves.toBe('wait')
      expect(inbox.get(SID, key)).toMatchObject({ place: 'app', state: 'waiting', ended: true, reason: 'session-gone' })
      expect(inbox.claimHere(SID, key)).toBe('wait')
    })

    it('a claim whose take was on its way at the end, answered handed: it arrived before the end, so it is delivered', async () => {
      const { inbox, old, key } = await ended()
      old.printed(old.offer(), true)
      let go!: () => void
      const gate = new Promise<void>((r) => { go = r })
      const take = old.port.take
      old.port.take = async (keys) => { const was = await take(keys); await gate; return was }
      const claim = inbox.claim(SID, key)
      await flush()
      inbox.sessionEnded(SID)
      go()
      await expect(claim).resolves.toBe('done')
      expect(inbox.get(SID, key)?.state).toBe('handed')
      expect(inbox.get(SID, key)?.ended).toBeUndefined()
    })

    // Mutants: claim reads only ENDED again after its take, or clears the
    // claim whatever its turn: the user's Send again in that window lets
    // both claims (or a third) type it.
    for (const answer of ['held', 'no answer'] as const) {
      it(`a Send again while that take was on its way (${answer}): only the new claim goes, and the old one never clears it`, async () => {
        const { inbox, old, key } = await ended()
        let go!: () => void
        const gate = new Promise<void>((r) => { go = r })
        const take = old.port.take
        old.port.take = async (keys) => {
          if (answer === 'no answer') { await gate; throw holderError('io', 'the connection is closed') }
          const was = await take(keys)
          await gate
          return was
        }
        const first = inbox.claim(SID, key)
        await flush()
        inbox.sessionEnded(SID)
        expect(inbox.unpark(SID, key)).toBe(true)
        await expect(inbox.claim(SID, key)).resolves.toBe('go')
        go()
        await expect(first).resolves.toBe('wait')
        // Still the new claim's: nothing else gets it until it is typed.
        expect(inbox.claimHere(SID, key)).toBe('wait')
        inbox.delivered(SID, key, 'typed')
        await expect(inbox.claim(SID, key)).resolves.toBe('done')
      })
    }

    it('an attach of its port after the end (a term.attach answered late) is refused', async () => {
      const { inbox, old, key } = await ended()
      inbox.sessionEnded(SID)
      await inbox.attachHolder(SID, old.port)
      await flush()
      expect(old.calls.filter((c) => c === 'list')).toHaveLength(1)
      expect(inbox.hasHolder(SID)).toBe(false)
      expect(inbox.get(SID, key)).toMatchObject({ place: 'holder', ended: true })
      old.attached = false
      const fresh = await nextLaunch(inbox)
      expect(fresh.calls).toEqual(['list'])
      expect(inbox.get(SID, key)).toMatchObject({ place: 'app', ended: true })
    })
  })

  // Fix round 2: only a take-over's holder speaks for an ENDED decision.
  // Mutant: any registered holder's list brings it back (and the app then
  // types it into the conversation that holder runs).
  it('a holder this run launched (not adopted) that lists an ENDED decision gives it back; it stays ENDED', async () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const { key } = inbox.file(SID, reviewLine(1), CANVAS)
    inbox.sessionEnded(SID)
    const fresh = new StandInHolder([])
    fresh.attached = true
    // By a fault (nothing puts an ENDED item), the new holder has it.
    fresh.items.set(key, { line: reviewLine(1), state: 'held', offers: 0 })
    await inbox.attachHolder(SID, fresh.port)
    await flush()
    expect(inbox.get(SID, key)).toMatchObject({ place: 'app', ended: true, reason: 'session-gone' })
    expect(fresh.calls).toEqual(['list', `take ${key}`])
    expect(fresh.items.has(key)).toBe(false)
    await expect(inbox.claim(SID, key)).resolves.toBe('wait')
  })

  it('a fresh launch under the same tab (not adopted) leaves what ended ended, and puts none of it', async () => {
    const holder = new StandInHolder([])
    const before = new DecisionInbox(makeDeps().deps)
    const { key } = before.file(SID, reviewLine(1), CANVAS)
    before.sessionEnded(SID)
    const after = new DecisionInbox(makeDeps().deps)
    after.load(before.all())
    holder.attached = true
    await after.attachHolder(SID, holder.port)
    await flush()
    expect(holder.calls).toEqual(['list'])
    expect(after.get(SID, key)).toMatchObject({ ended: true, reason: 'session-gone' })
  })
})

describe('the saved record read back (fix round 1, review MINOR and NIT)', () => {
  it('keeps every item not delivered, ENDED with its reason; drops what was delivered; reads a damaged field as the safe value', () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const base = { sessionId: SID, line: reviewLine(1), offers: 0 }
    inbox.load([
      { ...base, key: `${CANVAS}:R1`, place: 'app', state: 'waiting' },
      { ...base, key: `${CANVAS}:R2`, place: 'holder', state: 'offered', offers: 1 },
      { ...base, key: `${CANVAS}:R3`, place: 'app', state: 'typed' },
      { ...base, key: `${CANVAS}:R4`, place: 'app', state: 'handed' },
      { ...base, key: `${CANVAS}:R5`, place: 'app', state: 'waiting', ended: true, reason: 'session-gone' },
      { ...base, key: `${CANVAS}:R6`, place: 'elsewhere' as never, state: 'lost' as never },
      { ...base, key: `${CANVAS}:R7`, place: 'app', state: 'waiting', line: 'x'.repeat(401) },
      { ...base, key: `${CANVAS}:R8`, place: 'app', state: 'waiting', line: `a${String.fromCharCode(7)}b` },
      { ...base, key: 'not a key!', place: 'app', state: 'waiting' },
      { ...base, key: `${CANVAS}:R9`, place: 'app', state: 'offered', offers: 1 },
    ] as DecisionInboxRecordItem[])
    expect(inbox.list(SID).map((i) => [i.key, i.place, i.state, i.offers, i.ended, i.reason])).toEqual([
      [`${CANVAS}:R1`, 'app', 'waiting', 0, true, 'app-restarted'],
      [`${CANVAS}:R2`, 'holder', 'waiting', 1, true, 'app-restarted'],
      [`${CANVAS}:R5`, 'app', 'waiting', 0, true, 'session-gone'],
      [`${CANVAS}:R6`, 'app', 'waiting', 0, true, 'app-restarted'],
      [`${CANVAS}:R9`, 'app', 'waiting', 2, true, 'app-restarted'],
    ])
  })

  // Lane L19 recheck (planning #553, MAJOR 1): a restored tab's new run
  // starts with a kill (spawnPty's killPty, forgetCanvasMarkers), which ends
  // no session of this run. Mutant: sessionEnded makes every undelivered item
  // `session-gone`, and a live tab says "session ended".
  it('what the last run did not deliver keeps "app-restarted" through the kill that starts its tab\'s new run and any later end; Send again brings it into the run, and then its session\'s end is "session-gone"', () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const kept = `${CANVAS}:R1`
    const gone = `${CANVAS}:R2`
    inbox.load([
      { key: kept, sessionId: SID, line: reviewLine(1), place: 'app', state: 'waiting', offers: 0 },
      { key: gone, sessionId: SID, line: reviewLine(2), place: 'app', state: 'waiting', offers: 0, ended: true, reason: 'session-gone' },
    ] as DecisionInboxRecordItem[])
    expect(inbox.get(SID, kept)).toMatchObject({ ended: true, reason: 'app-restarted' })
    // The tab's new run starts.
    inbox.sessionEnded(SID)
    expect(inbox.get(SID, kept)).toMatchObject({ ended: true, reason: 'app-restarted' })
    expect(inbox.get(SID, gone)).toMatchObject({ ended: true, reason: 'session-gone' })
    // A decision filed in this run, and then that run really ends.
    const { key } = inbox.file(SID, reviewLine(3), CANVAS)
    expect(inbox.get(SID, key)?.ended).toBeUndefined()
    inbox.sessionEnded(SID)
    expect(inbox.get(SID, key)).toMatchObject({ ended: true, reason: 'session-gone' })
    expect(inbox.get(SID, kept)).toMatchObject({ ended: true, reason: 'app-restarted' })
    // Send again: in this run now, so its session's end is its own.
    expect(inbox.unpark(SID, kept)).toBe(true)
    inbox.sessionEnded(SID)
    expect(inbox.get(SID, kept)).toMatchObject({ ended: true, reason: 'session-gone' })
  })

  it('a session ended drops what it delivered, so the record does not grow with every session', async () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    for (let s = 0; s < 5; s++) {
      const sid = `tab-${s}`
      const { key } = inbox.file(sid, reviewLine(1), CANVAS)
      await expect(inbox.claim(sid, key)).resolves.toBe('go')
      inbox.delivered(sid, key, 'typed')
      inbox.sessionEnded(sid)
    }
    expect(inbox.all()).toEqual([])
  })
})

describe('restart once, or the plain reason (fix round 1, review MINOR)', () => {
  it('restart once only for a holder older than the app\'s copy; the plain reason for the same, a newer one, or one not known', () => {
    expect(noInboxWhy('2.1.3-beta.30', '2.1.3-beta.31')).toBe('restart-once')
    expect(noInboxWhy('0.1.0', '0.2.0')).toBe('restart-once')
    expect(noInboxWhy('2.1.3-beta.31', '2.1.3-beta.31')).toBe('holder-no-inbox')
    expect(noInboxWhy('2.1.3-beta.32', '2.1.3-beta.31')).toBe('holder-no-inbox')
    expect(noInboxWhy('2.1.3-beta.30', undefined)).toBe('holder-no-inbox')
    expect(noInboxWhy(undefined, '2.1.3-beta.31')).toBe('holder-no-inbox')
    expect(noInboxWhy('', '')).toBe('holder-no-inbox')
  })
})

describe('a delivered item the holder still holds is taken (fix round 1)', () => {
  it('typed by the app, listed held by the holder: taken, so the holder never hands it', async () => {
    const holder = new StandInHolder([])
    holder.attached = true
    const inbox = new DecisionInbox(makeDeps().deps)
    const { key } = inbox.file(SID, reviewLine(1), CANVAS)
    await expect(inbox.claim(SID, key)).resolves.toBe('go')
    inbox.delivered(SID, key, 'typed')
    holder.items.set(key, { line: reviewLine(1), state: 'held', offers: 0 })
    await inbox.attachHolder(SID, holder.port)
    await flush()
    expect(holder.calls).toContain(`take ${key}`)
    expect(holder.items.has(key)).toBe(false)
    expect(inbox.get(SID, key)?.state).toBe('typed')
  })
})

describe('at attach the list is read before any put, and a handed key is never put again', () => {
  it('list first; the handed key is recorded and taken, the one it lacks is put, the one it holds is left', async () => {
    const received: string[] = []
    const holder = new StandInHolder(received)
    const inbox = new DecisionInbox(makeDeps().deps)
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    const b = inbox.file(SID, reviewLine(2), CANVAS).key
    const c = inbox.file(SID, reviewLine(3), CANVAS).key
    holder.items.set(a, { line: reviewLine(1), state: 'handed', offers: 1 })
    holder.items.set(b, { line: reviewLine(2), state: 'held', offers: 0 })
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
    await flush()
    expect(holder.calls[0]).toBe('list')
    expect(holder.calls.filter((x) => x === `put ${a}`)).toEqual([])
    expect(holder.calls.filter((x) => x === `put ${b}`)).toEqual([])
    expect(holder.calls).toContain(`put ${c}`)
    expect(holder.calls).toContain(`take ${a}`)
    expect(inbox.get(SID, a)?.state).toBe('handed')
    expect(inbox.get(SID, b)).toMatchObject({ place: 'holder', state: 'waiting' })
    expect(inbox.get(SID, c)).toMatchObject({ place: 'holder', state: 'waiting' })
    // Attached again: nothing is put twice.
    await inbox.attachHolder(SID, holder.port)
    await flush()
    expect(holder.calls.filter((x) => x.startsWith('put ')).length).toBe(1)
  })

  it('an item the record has with the holder that the holder does not list is the app\'s again, and put once more', async () => {
    const holder = new StandInHolder([])
    const inbox = new DecisionInbox(makeDeps().deps)
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    // A new holder (the old one ended): it has nothing.
    const fresh = new StandInHolder([])
    fresh.attached = true
    await inbox.attachHolder(SID, fresh.port)
    await flush()
    expect(fresh.calls[0]).toBe('list')
    expect(fresh.items.get(key)?.state).toBe('held')
  })

  it('a holder whose list is refused bad-field (its launch did not ask): the record keeps its items, and the route reads no reply', async () => {
    const holder = new StandInHolder([])
    const inbox = new DecisionInbox(makeDeps(() => ({ route: 'gateway' })).deps)
    holder.attached = true
    holder.port.list = async () => { throw holderError('bad-field', 'this session did not ask for the inbox') }
    const { key } = inbox.file(SID, reviewLine(1), CANVAS)
    await inbox.attachHolder(SID, holder.port)
    expect(inbox.routeOf(SID)).toEqual({ route: 'none', why: 'holder-no-inbox' })
    expect(inbox.get(SID, key)).toMatchObject({ place: 'app', state: 'waiting' })
    await expect(inbox.claim(SID, key)).resolves.toBe('go')
  })

  // Fix round 1 (review BLOCKER 1): only `bad-field` says the holder keeps no
  // decision. Mutant: any list failure read as that: the tab's note says
  // "no inbox" for the rest of its run, and every item goes back to the app.
  it('a list that fails any other way (no answer, not-connected, the connection lost) leaves the note and the items as they are', async () => {
    for (const code of ['timeout', 'not-connected', 'io']) {
      const holder = new StandInHolder([])
      const inbox = new DecisionInbox(makeDeps(() => ({ route: 'gateway' })).deps)
      holder.attached = true
      await inbox.attachHolder(SID, holder.port)
      const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
      await settled
      expect(inbox.get(SID, key)?.place, code).toBe('holder')
      holder.port.list = async () => { throw holderError(code, 'no list now') }
      await inbox.attachHolder(SID, holder.port)
      expect(inbox.routeOf(SID), code).toEqual({ route: 'holder' })
      expect(inbox.get(SID, key), code).toMatchObject({ place: 'holder', state: 'waiting' })
      expect(inbox.get(SID, key)?.reason, code).toBeUndefined()
    }
  })
})

describe('the route is decided at each put', () => {
  it('the gateway reading decides with no holder and no note; a note says why there is no reply; a routed holder wins', async () => {
    let reading: RouteReading = { route: 'gateway' }
    const inbox = new DecisionInbox(makeDeps(() => reading).deps)
    expect(inbox.routeOf(SID)).toEqual({ route: 'gateway' })
    reading = { route: 'none', why: 'usual-ssh' }
    expect(inbox.routeOf(SID)).toEqual({ route: 'none', why: 'usual-ssh' })
    const { key } = inbox.file(SID, reviewLine(1), CANVAS)
    expect(inbox.get(SID, key)?.reason).toBe('usual-ssh')
    reading = { route: 'gateway' }
    inbox.noteRoute(SID, 'no-gateway-hooks')
    expect(inbox.routeOf(SID)).toEqual({ route: 'none', why: 'no-gateway-hooks' })
    inbox.noteRoute(SID, null)
    expect(inbox.routeOf(SID)).toEqual({ route: 'gateway' })
    const holder = new StandInHolder([])
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
    expect(inbox.routeOf(SID)).toEqual({ route: 'holder' })
    // Kept on the holder's route while its connection drops and comes back.
    holder.attached = false
    inbox.detachHolder(SID, holder.port)
    expect(inbox.routeOf(SID)).toEqual({ route: 'holder' })
  })

  it('a session whose provider reads no hook reply is never given an item: never put, never carried in a reply', async () => {
    const holder = new StandInHolder([])
    const inbox = new DecisionInbox(makeDeps(() => ({ route: 'gateway' }), () => false).deps)
    holder.attached = true
    await inbox.attachHolder(SID, holder.port)
    expect(inbox.hasHolder(SID)).toBe(false)
    expect(inbox.routeOf(SID)).toEqual({ route: 'none', why: 'composer' })
    const { key, settled } = inbox.file(SID, reviewLine(1), CANVAS)
    await settled
    expect(holder.calls).toEqual([])
    expect(inbox.replyFor(SID, 'Stop')).toBeNull()
    expect(inbox.get(SID, key)).toMatchObject({ place: 'app', state: 'waiting', reason: 'composer' })
  })

  it('a provider reads a hook reply only when its own package said so for its run screen', () => {
    const screen = {}
    expect(readsHookReply({ runScreen: screen })).toBe(false)
    readsHookReplyBy(screen)
    expect(readsHookReply({ runScreen: screen })).toBe(true)
    expect(readsHookReply({ runScreen: {} })).toBe(false)
    expect(readsHookReply({})).toBe(false)
    expect(readsHookReply(null)).toBe(false)
    expect(readsHookReply(undefined)).toBe(false)
    // Claude Code's package says so as it loads.
    expect(readsHookReply({ runScreen: CLAUDE_RUN_SCREEN })).toBe(true)
  })
})

describe("the gateway's route", () => {
  function gatewayInbox() {
    const d = makeDeps(() => ({ route: 'gateway' }))
    return { inbox: new DecisionInbox(d.deps), changed: d.changed }
  }

  it("the main agent's Stop carries every waiting item, in filing order, as a block with the lines; a prompt as context", () => {
    const { inbox } = gatewayInbox()
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    const b = inbox.file(SID, reviewLine(2), CANVAS).key
    const r = inbox.replyFor(SID, 'Stop')
    expect(r).toEqual({ keys: [a, b], body: { decision: 'block', reason: `${reviewLine(1)}\n${reviewLine(2)}` } })
    expect(inbox.get(SID, a)?.state).toBe('offered')
    inbox.replyWritten(SID, [a, b], false)
    const p = inbox.replyFor(SID, 'UserPromptSubmit')
    expect(p?.body).toEqual({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `${reviewLine(1)}\n${reviewLine(2)}` } })
  })

  it("a subagent's Stop, another event, or another tab carries nothing", () => {
    const { inbox } = gatewayInbox()
    inbox.file(SID, reviewLine(1), CANVAS)
    expect(inbox.replyFor(SID, 'Stop', 'agent-7')).toBeNull()
    expect(inbox.replyFor(SID, 'SubagentStop')).toBeNull()
    expect(inbox.replyFor(SID, 'PostToolUse')).toBeNull()
    expect(inbox.replyFor('another-tab', 'Stop')).toBeNull()
  })

  it('handed only when the socket was open at the end of the write; back to waiting, with an offer counted, when it was not', async () => {
    const { inbox } = gatewayInbox()
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    const r1 = inbox.replyFor(SID, 'Stop')!
    // While the reply is open, nothing types it.
    await expect(inbox.claim(SID, a)).resolves.toBe('wait')
    inbox.replyWritten(SID, r1.keys, false)
    expect(inbox.get(SID, a)).toMatchObject({ state: 'waiting', offers: 1 })
    const r2 = inbox.replyFor(SID, 'Stop')!
    inbox.replyWritten(SID, r2.keys, true)
    expect(inbox.get(SID, a)).toMatchObject({ state: 'handed' })
    await expect(inbox.claim(SID, a)).resolves.toBe('done')
    expect(inbox.replyFor(SID, 'Stop')).toBeNull()
  })

  it('at the offer cap an item waits for the idle prompt or a pull', async () => {
    const { inbox } = gatewayInbox()
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    for (let i = 0; i < INBOX_OFFERS_MAX; i++) inbox.replyWritten(SID, inbox.replyFor(SID, 'Stop')!.keys, false)
    expect(inbox.get(SID, a)?.offers).toBe(INBOX_OFFERS_MAX)
    expect(inbox.replyFor(SID, 'Stop')).toBeNull()
    await expect(inbox.pull(SID)).resolves.toEqual({ listed: [{ key: a, line: reviewLine(1) }], arriving: [] })
    expect(inbox.get(SID, a)?.state).toBe('pulled')
  })

  it('an item claimed for typing is not carried; a pull names an offered one as arriving', async () => {
    const { inbox } = gatewayInbox()
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    const b = inbox.file(SID, reviewLine(2), CANVAS).key
    await expect(inbox.claim(SID, a)).resolves.toBe('go')
    expect(inbox.replyFor(SID, 'Stop')?.keys).toEqual([b])
    await expect(inbox.pull(SID)).resolves.toEqual({ listed: [], arriving: [a, b] })
  })

  it('an offer open when the app went away comes back as waiting, with that offer counted', () => {
    const { inbox } = gatewayInbox()
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    inbox.replyFor(SID, 'Stop')
    const again = gatewayInbox().inbox
    again.load(inbox.all())
    expect(again.get(SID, a)).toMatchObject({ place: 'app', state: 'waiting', offers: 1 })
  })
})

describe('never dropped', () => {
  it('a filing of the same undelivered key keeps one item; a delivered key filed again starts again', async () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    inbox.file(SID, `${reviewLine(1)} again`, CANVAS)
    expect(inbox.list(SID)).toHaveLength(1)
    expect(inbox.get(SID, a)?.line).toBe(`${reviewLine(1)} again`)
    await inbox.claim(SID, a)
    inbox.delivered(SID, a, 'typed')
    inbox.file(SID, reviewLine(1), CANVAS)
    expect(inbox.get(SID, a)).toMatchObject({ state: 'waiting', offers: 0 })
  })

  it('past 32 items only delivered ones go, oldest first', async () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    for (let i = 1; i <= 40; i++) inbox.file(SID, reviewLine(i), CANVAS)
    expect(inbox.list(SID)).toHaveLength(40)
    for (const item of inbox.list(SID).slice(0, 10)) { await inbox.claim(SID, item.key); inbox.delivered(SID, item.key, 'typed') }
    inbox.file(SID, reviewLine(41), CANVAS)
    const left = inbox.list(SID)
    expect(left.filter((i) => !isDelivered(i.state))).toHaveLength(31)
    expect(left.length).toBeLessThanOrEqual(40)
    expect(left.some((i) => i.key === `${CANVAS}:R1`)).toBe(false)
  })

  it('a reason set past the bound is shown and never drops the item', () => {
    const inbox = new DecisionInbox(makeDeps().deps)
    const a = inbox.file(SID, reviewLine(1), CANVAS).key
    inbox.setReason(SID, a, 'busy-timeout')
    expect(inbox.get(SID, a)).toMatchObject({ state: 'waiting', reason: 'busy-timeout' })
  })
})
