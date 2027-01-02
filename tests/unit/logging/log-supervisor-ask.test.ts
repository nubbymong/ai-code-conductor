/**
 * WAIT42 PR 4 (#823): a logging process that can say it does not answer.
 *
 * The supervisor owns one timer. Every 10 s while a Transcripts view is on screen (follow), every 30 s otherwise, it
 * posts `ping` when it has heard nothing in that time; any word of the process that runs now counts as life. No word in
 * 5 s is one miss, and a second ping goes at once; a second miss makes the state `not-answering`. So a process with
 * nothing in its hands is named 40 s after its last word, 20 s with a page open.
 *
 * What is not a silence: a job that said it is busy (until its `done` or its own limit, whatever words come between), a
 * question of our own that was posted before the ping and is still held to its own limit, and a timer that fired more than
 * 2 s late (main was held, the PC slept). What is: a limit that passes with no word at all, a second miss.
 *
 * Time is a fake clock. The supervisor's own clock is `now() = Date.now() + skew`, so a test can make main late by
 * moving `skew` without moving the timers.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LogSupervisor } from '../../../src/main/logging/log-supervisor'
import type { ForkedTranscriptsWorker } from '../../../src/main/logging/fork-transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { FromTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import { IPC } from '../../../src/shared/ipc-channels'
import { logError, logInfo, logWarn } from '../../../src/main/debug-logger'

/** The app log's lines as written (the suite's stand-in logger), each with its level, oldest first (#849: what the
 *  service says is a line of the log, one an event; a change of state alone is the state line's, not the supervisor's). */
const said: Array<[level: string, line: string]> = []
beforeEach(() => {
  said.length = 0
  for (const [f, level] of [[logInfo, 'info'], [logWarn, 'warn'], [logError, 'error']] as const) {
    vi.mocked(f).mockImplementation((...a: unknown[]) => { said.push([level, a.map(String).join(' ')]) })
  }
})

type Anything = { type: string; [k: string]: unknown }
interface Kid { t: FakeTranscriptsWorkerTransport; exit: () => void; kills: number }

function make(opts: { bufferCapBytes?: number; maxRestarts?: number } = {}) {
  let skew = 0
  const kids: Kid[] = []
  const emitted: Array<{ channel: string; payload: unknown }> = []
  const fork = vi.fn((): ForkedTranscriptsWorker => {
    const t = new FakeTranscriptsWorkerTransport()
    const kid: Kid = { t, exit: () => {}, kills: 0 }
    kids.push(kid)
    return { transport: t, kill: () => { kid.kills++ }, onExit: (cb: () => void) => { kid.exit = cb }, pid: () => 4242 }
  })
  const sup: LogSupervisor = new LogSupervisor({
    forkChild: fork,
    dbPath: '/tmp/fake-transcripts.db',
    // The supervisor says only that its row changed (null): the row as it is at that moment is what a listener gets.
    emit: (channel, payload) => emitted.push({ channel, payload: channel === IPC.SERVICE_HEALTH_UPDATE ? sup.getDiagnosticsSnapshot() : payload }),
    now: () => Date.now() + skew,
    ...opts,
  })
  sup.start()
  const last = (): Kid => kids[kids.length - 1]
  const h = {
    sup, kids, fork, emitted,
    last,
    /** What the worker that runs now has been sent, in order. */
    sent: (): Anything[] => last().t.workerMessages as unknown as Anything[],
    pings: (): number => h.sent().filter((m) => m.type === 'ping').length,
    /** A word of the process that runs now (or, with `from`, of an earlier one). */
    say: (m: Anything | FromTranscriptsWorker, from: Kid = last()) => from.t.emitToMain(m as FromTranscriptsWorker),
    ready: () => last().t.emitToMain({ type: 'ready' }),
    row: () => sup.getDiagnosticsSnapshot().services[0] as ReturnType<LogSupervisor['getDiagnosticsSnapshot']>['services'][number] & { silentSince?: number | null },
    state: () => h.row().state as string,
    /** Time passes, with the timers. */
    pass: (ms: number) => vi.advanceTimersByTime(ms),
    /** Main is held (or the PC sleeps) for `ms` while the timers have not run. */
    hold: (ms: number) => { skew += ms },
  }
  return h
}

const A_PONG = { type: 'pong' } as const

/** What a promise has done by now, without waiting for it (the clock here is fake: a promise that waits on a timer never settles). */
async function peek<T>(p: Promise<T>): Promise<{ state: 'pending' } | { state: 'rejected'; message: string } | { state: 'resolved'; value: T }> {
  let out: { state: 'pending' } | { state: 'rejected'; message: string } | { state: 'resolved'; value: T } = { state: 'pending' }
  p.then((value) => { out = { state: 'resolved', value } }, (e: Error) => { out = { state: 'rejected', message: e.message } })
  for (let i = 0; i < 5; i++) await Promise.resolve()
  return out
}
const meta = (sessionId: string) => ({ sessionId, configLabel: 'C', provider: 'a-provider', startedAt: 1 })

describe('LogSupervisor: asking a process that may not answer', () => {
  let h: ReturnType<typeof make>
  beforeEach(() => { vi.useFakeTimers(); h = make() })
  afterEach(() => { h.sup.shutdown(); vi.useRealTimers() })

  describe('the pace, and what a miss is', () => {
    it('silent for 40 s at the slow pace reads not-answering, not a moment before', () => {
      h.ready()
      h.pass(39_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('silent for 20 s at the fast pace (a Transcripts view on screen) reads not-answering', () => {
      h.ready()
      h.sup.setFollow(true)
      h.pass(19_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('says when the silence began: the time of the last word', () => {
      h.ready()
      const heard = Date.now()
      h.pass(40_000)
      expect(h.row().silentSince).toBe(heard)
    })

    it('posts the first ping at 30 s, the second at once after the first miss at 35 s', () => {
      h.ready()
      h.pass(29_999)
      expect(h.pings()).toBe(0)
      h.pass(1)
      expect(h.pings()).toBe(1)
      h.pass(4_999)
      expect(h.pings()).toBe(1)
      h.pass(1)
      expect(h.pings()).toBe(2)
    })

    it('one miss does not name it: the state is listening after the first miss and the second ping', () => {
      h.ready()
      h.pass(36_000)
      expect(h.pings()).toBe(2)
      expect(h.state()).toBe('listening')
    })

    it('an answer to the second ping makes it well: nothing is named', () => {
      h.ready()
      h.pass(35_000)
      h.say(A_PONG)
      h.pass(39_999)
      expect(h.state()).toBe('listening')
    })

    it('any message of the process counts as life and starts the count over', () => {
      h.ready()
      h.pass(29_000)
      h.say({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
      h.pass(39_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('a busy healthy process is never asked: a word every 20 s means no ping at all', () => {
      h.ready()
      for (let i = 0; i < 6; i++) { h.pass(20_000); h.say({ type: 'log', entry: { level: 'info', message: 'x' } }) }
      expect(h.pings()).toBe(0)
      expect(h.state()).toBe('listening')
    })

    it('a timer that fires more than 2 s late is not a miss: main was held, the ask starts again', () => {
      h.ready()
      h.pass(29_999)
      h.hold(120_000)
      h.pass(1)                       // due at 30 s, run 120 s late
      expect(h.pings()).toBe(0)
      expect(h.state()).toBe('listening')
      h.pass(29_999)
      expect(h.pings()).toBe(0)       // the ask starts again from now: its first ping is 30 s on
      h.pass(1)
      expect(h.pings()).toBe(1)
    })

    it('a late timer in the middle of a miss starts the ask again, with no miss counted', () => {
      h.ready()
      h.pass(34_999)
      expect(h.pings()).toBe(1)
      h.hold(60_000)
      h.pass(1)                       // the miss at 35 s, run a minute late
      expect(h.state()).toBe('listening')
      expect(h.pings()).toBe(1)       // no second ping
      h.pass(29_999)
      expect(h.pings()).toBe(1)
      h.pass(1)
      expect(h.pings()).toBe(2)       // a first ping again, 30 s after the held timer ran
      h.pass(10_000)
      expect(h.state()).toBe('not-answering')
    })

    it('a timer 2 s late or less is on time', () => {
      h.ready()
      h.pass(29_999)
      h.hold(2_000)
      h.pass(1)
      expect(h.pings()).toBe(1)
    })

    it('the ask moves with the view: a page opened late in a silence is asked at once', () => {
      h.ready()
      h.pass(25_000)
      h.sup.setFollow(true)           // 10 s of silence is already past
      h.pass(1)
      expect(h.pings()).toBe(1)
    })

    it('the row keeps its process id while silent', () => {
      h.ready()
      h.pass(40_000)
      expect(h.row()).toMatchObject({ state: 'not-answering', pid: 4242 })
    })

    it('every change of state is pushed to the window', () => {
      h.ready()
      h.emitted.length = 0
      h.pass(40_000)
      const last = [...h.emitted].reverse().find((e) => e.channel === IPC.SERVICE_HEALTH_UPDATE)
      expect((last?.payload as { services: Array<{ state: string }> }).services[0].state).toBe('not-answering')
    })

    it('says so in its log once, and again when it answers', () => {
      h.ready()
      h.pass(40_000)
      h.pass(60_000)
      expect(said.filter((s) => s[1].startsWith('[logs] transcripts worker has not answered since '))).toHaveLength(1)
      h.say(A_PONG)
      expect(h.state()).toBe('listening')   // answering again is the state line's (index.ts)
    })
  })

  describe('before ready: no ping, but the opening has its own 2 minutes', () => {
    it('posts no ping while it opens, and names it silent when the opening passes 2 minutes with no ready', () => {
      h.pass(119_999)
      expect(h.pings()).toBe(0)
      expect(h.state()).toBe('starting')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
      expect(h.pings()).toBe(0)
    })

    it('a ready inside the 2 minutes ends the opening, and the ask starts from there', () => {
      h.pass(100_000)
      h.ready()
      h.pass(119_000)
      expect(h.state()).not.toBe('starting')
      expect(h.pings()).toBeGreaterThan(0)
    })

    it('a worker that says busy for its opening is held to the same 2 minutes', () => {
      h.say({ type: 'busy', job: 'open', limitMs: 120_000 })
      h.pass(119_999)
      expect(h.state()).toBe('starting')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })
  })

  describe('a job that said it is busy', () => {
    it('holds the count until its done: no ping and no miss however long, and the ask goes on from the done', () => {
      h.ready()
      h.say({ type: 'busy', job: 'reclaim', limitMs: 600_000 })
      h.pass(599_000)
      expect(h.pings()).toBe(0)
      expect(h.state()).toBe('listening')
      h.say({ type: 'done', job: 'reclaim' })
      h.pass(39_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('holds it to its own limit and no longer: named at once when the limit passes with no done', () => {
      h.ready()
      h.say({ type: 'busy', job: 'compaction', limitMs: 100_000 })
      h.pass(99_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('a word in between does not end it, and does not move its limit', () => {
      h.ready()
      h.say({ type: 'busy', job: 'final-read', limitMs: 100_000 })
      h.pass(30_000); h.say({ type: 'log', entry: { level: 'info', message: 'x' } })
      h.pass(30_000); h.say({ type: 'new-messages', sessionId: 's', configId: null, count: 3 })
      h.pass(30_000); h.say({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
      expect(h.state()).toBe('listening')
      h.pass(9_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')   // 100 s from the busy, as it said
    })

    it('a done of another job does not end it', () => {
      h.ready()
      h.say({ type: 'busy', job: 'reclaim', limitMs: 100_000 })
      h.say({ type: 'done', job: 'checkpoint' })
      h.pass(100_000)
      expect(h.state()).toBe('not-answering')
    })

    it('cannot claim more than the longest limit a job has: a busy for ever is held to 10 minutes', () => {
      h.ready()
      h.say({ type: 'busy', job: 'reclaim', limitMs: Number.MAX_SAFE_INTEGER })
      h.pass(599_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('a limit that is no number is only a word: the ask goes on as if nothing was said', () => {
      h.ready()
      h.say({ type: 'busy', job: 'reclaim', limitMs: 'a long time' })
      h.pass(40_000)
      expect(h.state()).toBe('not-answering')
    })
  })

  describe('a question of our own', () => {
    it('a 14 s search begun 9 s after the last word, with a page open, is not a silence', async () => {
      h.ready()
      h.sup.setFollow(true)
      h.pass(9_000)
      const p = h.sup.query('search', { query: 'x' })
      const id = (h.sent().find((m) => m.type === 'query') as Anything).id as number
      for (let s = 0; s < 14; s++) { h.pass(1_000); expect(h.state()).toBe('listening') }
      h.say({ type: 'query-result', id, rows: [] })
      await expect(p).resolves.toEqual([])
      expect(h.state()).toBe('listening')
    })

    it('two such searches in a row are not a silence either', async () => {
      h.ready()
      h.sup.setFollow(true)
      h.pass(9_000)
      const first = h.sup.query('search', {})
      const id1 = (h.sent().filter((m) => m.type === 'query')[0] as Anything).id as number
      h.pass(14_000)
      h.say({ type: 'query-result', id: id1, rows: [] })
      await first
      h.pass(9_000)
      const second = h.sup.query('search', {})
      const id2 = (h.sent().filter((m) => m.type === 'query')[1] as Anything).id as number
      for (let s = 0; s < 14; s++) { h.pass(1_000); expect(h.state()).toBe('listening') }
      h.say({ type: 'query-result', id: id2, rows: [] })
      await second
      expect(h.state()).toBe('listening')
    })

    it('a question posted before the ping holds the count to its own limit, counted from its post', () => {
      h.ready()
      h.pass(29_999)
      void h.sup.query('conversation-groups', {}).catch(() => { /* the asker gave up */ })
      h.pass(14_999)                    // 44.998 s after the last word
      expect(h.state()).toBe('listening')
      h.pass(1)                         // its limit, 15 s after its post: the worst case is 45 s
      expect(h.state()).toBe('not-answering')
    })

    it('a limit that passes with no word at all names it at once, not at 40 s', () => {
      h.ready()
      void h.sup.query('conversation-groups', {}).catch(() => { /* the asker gave up */ })
      h.pass(14_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('the limit is counted from the later of the post and the last word, and a question the asker gave up on still holds', () => {
      h.ready()
      h.pass(2_000)
      void h.sup.query('conversation-groups', {}).catch(() => { /* the asker gave up at 17 s */ })
      h.pass(8_000)
      h.say({ type: 'log', entry: { level: 'info', message: 'x' } })   // at 10 s: the limit now runs to 25 s
      h.pass(14_999)                    // 24.999 s, the asker gave up at 17 s
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')   // not 30 s on, as it would be if the question was forgotten
    })

    it('a question answered in time leaves nothing behind: the slow pace is the slow pace', async () => {
      h.ready()
      h.pass(10_000)
      const p = h.sup.query('conversation-groups', {})
      h.say({ type: 'query-result', id: (h.sent().find((m) => m.type === 'query') as Anything).id as number, rows: [] })
      await p
      h.pass(39_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('a question posted after an unanswered ping holds nothing: named at 40 s, not 46', () => {
      h.ready()
      h.pass(31_000)                    // the first ping went at 30 s
      void h.sup.query('conversation-groups', {}).catch(() => { /* the asker gave up */ })
      h.pass(8_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('a page that asks every 5 s of a dead process still gets the state, at worst 45 s after the last word', () => {
      h.ready()
      h.pass(29_000)
      let named = -1
      for (let at = 29_000; at <= 50_000 && named < 0; at += 1_000) {
        if (at > 29_000) h.pass(1_000)
        if ((at - 29_000) % 5_000 === 0 && h.state() === 'listening') void h.sup.query('conversation-groups', {}).catch(() => { /* gave up */ })
        if (h.state() === 'not-answering') named = at
      }
      expect(named).toBeGreaterThan(0)
      expect(named).toBeLessThanOrEqual(45_000)
    })

    it('a question while it is silent fails at once, and posts nothing', async () => {
      h.ready()
      h.pass(40_000)
      const before = h.sent().length
      const out = await peek(h.sup.query('conversation-groups', {}))
      expect(out).toMatchObject({ state: 'rejected' })
      expect((out as { message: string }).message).toMatch(/not answering/)
      expect(h.sent().length).toBe(before)
    })

    it('a question with its own long limit holds for that limit', () => {
      h.ready()
      void h.sup.query('reclaim', {}, 600_000).catch(() => { /* gave up */ })
      h.pass(599_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })
  })

  describe('the way back from a silence', () => {
    const silent = () => { h.ready(); h.pass(40_000); expect(h.state()).toBe('not-answering') }

    it('its first word, whatever it is, makes it listening again with no restart', () => {
      silent()
      h.say({ type: 'log', entry: { level: 'info', message: 'x' } })
      expect(h.state()).toBe('listening')
      expect(h.row().silentSince ?? null).toBeNull()
      expect(h.fork).toHaveBeenCalledTimes(1)
    })

    it('keeps asking a silent process, so a slow one that only answers a ping is found again', () => {
      silent()
      h.pass(30_000)
      const pings = h.pings()
      h.pass(30_000)
      expect(h.pings()).toBeGreaterThan(pings)
      h.say(A_PONG)
      expect(h.state()).toBe('listening')
    })

    it('what the app would store waits in the buffer, and is sent once and in order at the first word', () => {
      silent()
      h.sup.runStart(meta('s1'))
      h.sup.bindTranscript('s1', '/t/a.jsonl', 'exact')
      h.sup.runEnd('s1', 5, 'exited')
      expect(h.sent().some((m) => m.type === 'run-start')).toBe(false)
      h.say(A_PONG)
      const after = h.sent().filter((m) => ['run-start', 'transcript-bind', 'run-end'].includes(m.type)).map((m) => m.type)
      expect(after).toEqual(['run-start', 'transcript-bind', 'run-end'])
      h.say(A_PONG)
      expect(h.sent().filter((m) => m.type === 'run-start')).toHaveLength(1)
    })

    it('a page opened meanwhile is said after the buffer', () => {
      silent()
      h.sup.runStart(meta('s1'))
      h.sup.setFollow(true)
      expect(h.sent().some((m) => m.type === 'follow')).toBe(false)
      h.say(A_PONG)
      const order = h.sent().filter((m) => m.type === 'run-start' || m.type === 'follow').map((m) => m.type)
      expect(order).toEqual(['run-start', 'follow'])
      expect(h.sent().filter((m) => m.type === 'follow').at(-1)).toMatchObject({ on: true })
    })

    it('a page closed meanwhile is said too: the fast reading must stop', () => {
      h.ready()
      h.sup.setFollow(true)
      h.pass(20_000)
      expect(h.state()).toBe('not-answering')
      h.sup.setFollow(false)
      h.say(A_PONG)
      expect(h.sent().filter((m) => m.type === 'follow').at(-1)).toMatchObject({ on: false })
    })

    it('a page opened and closed meanwhile, with nothing changed, says nothing', () => {
      silent()
      h.sup.setFollow(true)
      h.sup.setFollow(false)
      h.say(A_PONG)
      expect(h.sent().some((m) => m.type === 'follow')).toBe(false)
    })

    it('a Keep for changed meanwhile is said after the buffer and the page, as the user\'s choice', () => {
      silent()
      h.sup.runStart(meta('s1'))
      h.sup.setFollow(true)
      h.sup.setRetention(90)
      expect(h.sent().some((m) => m.type === 'retention')).toBe(false)
      h.say(A_PONG)
      const order = h.sent().filter((m) => ['run-start', 'follow', 'retention'].includes(m.type)).map((m) => m.type)
      expect(order).toEqual(['run-start', 'follow', 'retention'])
      expect(h.sent().find((m) => m.type === 'retention')).toMatchObject({ days: 90, chosen: true })
    })

    it('a Keep for that did not change is not said again', () => {
      h.sup.setRetention(30)
      h.ready()                          // a worker's start says its age, not as a choice
      expect(h.sent().filter((m) => m.type === 'retention')).toHaveLength(1)
      h.pass(40_000)
      h.sup.setRetention(30)
      h.say(A_PONG)
      expect(h.sent().filter((m) => m.type === 'retention')).toHaveLength(1)
    })

    it('a Keep for put back to what the process has is not said either', () => {
      h.sup.setRetention(30)
      h.ready()
      h.pass(40_000)
      h.sup.setRetention(90)
      h.sup.setRetention(30)
      h.say(A_PONG)
      expect(h.sent().filter((m) => m.type === 'retention')).toHaveLength(1)
    })

    it('a buffer that overflows meanwhile leaves not-answering as it is, keeps the process id and counts its drops', () => {
      h.sup.shutdown()
      h = make({ bufferCapBytes: 600 })
      h.ready()
      h.pass(40_000)
      for (let i = 0; i < 6; i++) h.sup.runStart(meta(`s${i}`))
      expect(h.row()).toMatchObject({ state: 'not-answering', pid: 4242 })
      expect(h.row().dropsTotal).toBeGreaterThanOrEqual(1)
      expect(said.some((s) => s[0] === 'warn' && s[1].startsWith('[logs] while-down buffer exceeded 600B: dropped '))).toBe(true)
    })
  })

  describe('Restart', () => {
    it('rejects the questions that waited on the old process, at once', async () => {
      h.ready()
      const p = h.sup.query('conversation-groups', {})
      h.sup.manualRestart('logging')
      const out = await peek(p)
      expect(out).toMatchObject({ state: 'rejected' })
      expect((out as { message: string }).message).toMatch(/restart/i)
    })

    it('reads restarting from the press to ready, and listening after it', () => {
      h.ready()
      h.sup.manualRestart('logging')
      expect(h.state()).toBe('restarting')
      expect(h.row().restartCount).toBe(0)
      h.pass(30_000)
      expect(h.state()).toBe('restarting')
      h.ready()
      expect(h.state()).toBe('listening')
    })

    it('does so from a silence too, and the new process is asked as any other', () => {
      h.ready()
      h.pass(40_000)
      expect(h.state()).toBe('not-answering')
      h.sup.manualRestart('logging')
      expect(h.state()).toBe('restarting')
      expect(h.row().silentSince ?? null).toBeNull()
      expect(h.fork).toHaveBeenCalledTimes(2)
      h.ready()
      h.pass(39_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')
    })

    it('replays the buffer to the new process, once', () => {
      h.ready()
      h.pass(40_000)
      h.sup.runStart(meta('s1'))
      h.sup.manualRestart('logging')
      expect(h.sent().some((m) => m.type === 'run-start')).toBe(false)
      h.ready()
      expect(h.sent().filter((m) => m.type === 'run-start')).toHaveLength(1)
    })

    it('says the follow and the Keep for to the new process at its ready, as it does for any start', () => {
      h.sup.setRetention(30)
      h.ready()
      h.sup.setFollow(true)
      h.sup.manualRestart('logging')
      h.ready()
      expect(h.sent().filter((m) => m.type === 'follow')).toHaveLength(1)
      expect(h.sent().find((m) => m.type === 'retention')).toMatchObject({ days: 30 })
    })

    it('the old process\'s late words change nothing: not its ready, not a pong, not an answer', async () => {
      h.ready()
      const old = h.last()
      h.sup.manualRestart('logging')
      h.say({ type: 'ready' }, old)
      h.say(A_PONG, old)
      h.say({ type: 'log', entry: { level: 'info', message: 'late' } }, old)
      expect(h.state()).toBe('restarting')
      expect(said.some((s) => s[1] === '[logs] late')).toBe(false)
    })

    it('the old process\'s late pong is not the new process\'s life', () => {
      h.ready()
      const old = h.last()
      h.sup.manualRestart('logging')
      h.ready()
      h.pass(29_000)
      h.say(A_PONG, old)
      h.pass(10_999)
      expect(h.state()).toBe('listening')
      h.pass(1)
      expect(h.state()).toBe('not-answering')   // 40 s after the new process's ready, whatever the old one said at 29 s
    })

    it('the old process\'s late exit changes nothing: no crash, no second fork', () => {
      h.ready()
      const old = h.last()
      h.sup.manualRestart('logging')
      old.exit()
      expect(h.state()).toBe('restarting')
      h.pass(10_000)
      expect(h.fork).toHaveBeenCalledTimes(2)
    })

    it('a Restart that the supervisor refuses leaves the state as it was', () => {
      h.ready()
      h.sup.shutdown()
      expect(h.sup.manualRestart('logging')).toMatchObject({ ok: false })
      expect(h.state()).toBe('listening')
    })
  })
})

// The e2e check's hold (tests/e2e/logs-page.spec.ts, through index.ts's e2e gate alone): what main saw while the process held
// itself. Here the process is the fake; the real pipe is the spec's.
describe('LogSupervisor: the hold the e2e check asks for', () => {
  let h: ReturnType<typeof make>
  beforeEach(() => { vi.useFakeTimers(); h = make(); h.ready() })
  afterEach(() => { h.sup.shutdown(); vi.useRealTimers() })
  const asked = () => h.sent().filter((m) => m.type === 'query' && m.kind === 'hold-for-test') as Array<Anything & { id: number; args: Record<string, unknown> }>
  const answer = (id: number, rows: unknown[]) => h.say({ type: 'query-result', id, rows })

  it('a busy that comes at once: when busy and done arrived, no ping, no silence, and the process\'s own times', async () => {
    const p = h.sup.holdWorkerForTest(50_000)
    expect(asked()[0].args).toEqual({ ms: 50_000 })
    answer(asked()[0].id, [{ scheduled: true }])
    await Promise.resolve()
    const t0 = Date.now()
    h.say({ type: 'busy', job: 'hold-for-test', limitMs: 600_000 })
    h.pass(50_000) // longer than the slowest naming (a ping at 30 s, two misses): the busy holds it
    expect(h.pings()).toBe(0)
    expect(h.state()).toBe('listening')
    h.say({ type: 'done', job: 'hold-for-test' })
    for (let i = 0; i < 5; i++) await Promise.resolve()
    const read = asked()[1]
    expect(read.args).toEqual({ read: true })
    answer(read.id, [{ startedAt: t0 + 1, endedAt: t0 + 50_000 }])
    const r = await p
    expect(r).toMatchObject({ busyAt: t0, doneAt: t0 + 50_000, pings: 0, silences: 0, startedAt: t0 + 1, endedAt: t0 + 50_000, state: 'listening' })
  })

  it('a busy that comes only with the end: the pings and the silence it caused are counted, so the check names it', async () => {
    const p = h.sup.holdWorkerForTest(50_000)
    answer(asked()[0].id, [{ scheduled: true }])
    await Promise.resolve()
    const t0 = Date.now()
    h.pass(50_000)
    expect(h.state()).toBe('not-answering')
    h.say({ type: 'busy', job: 'hold-for-test', limitMs: 600_000 })
    h.say({ type: 'done', job: 'hold-for-test' })
    for (let i = 0; i < 5; i++) await Promise.resolve()
    answer(asked()[1].id, [{ startedAt: t0, endedAt: t0 + 50_000 }])
    const r = await p
    expect(r.busyAt).toBe(t0 + 50_000)
    expect(r.pings).toBeGreaterThanOrEqual(2)
    expect(r.silences).toBe(1)
  })

  it('one hold at a time, a cap on its length, and nothing is kept of it after', async () => {
    const p = h.sup.holdWorkerForTest(10 * 60_000)
    expect(asked()[0].args).toEqual({ ms: 60_000 })
    await expect(h.sup.holdWorkerForTest(1)).rejects.toThrow('a hold is already under way')
    answer(asked()[0].id, [{ scheduled: true }])
    await Promise.resolve()
    h.say({ type: 'busy', job: 'hold-for-test', limitMs: 600_000 })
    h.say({ type: 'done', job: 'hold-for-test' })
    for (let i = 0; i < 5; i++) await Promise.resolve()
    answer(asked()[1].id, [])
    await p
    // another job's words are not the hold's, and nothing is counted outside a hold
    h.say({ type: 'busy', job: 'compaction', limitMs: 600_000 })
    expect(h.state()).toBe('listening')
  })

  it('a process that is not listening is asked nothing: the hold fails at once', async () => {
    const g = make()
    await expect(g.sup.holdWorkerForTest(1_000)).rejects.toThrow(/not available/)
    g.sup.shutdown()
  })
})
