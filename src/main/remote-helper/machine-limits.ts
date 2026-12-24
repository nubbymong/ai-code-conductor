/**
 * 2.1.3-beta.42 (PARI42 PR 8, scope 5.3): who asks a machine for the saved copy of its limits, and when.
 *
 * Keyed by the machine (or the container on it: its own device id) and the sign-in folder (the file the provider package names for
 * the account). A tab asks once its connection is up (after its holder answered its attach, so never at a start's expense), and
 * again when it reports new windows; at most once a minute for each key, however many tabs, and one answer serves every tab of the
 * key. A sign-in inside a container tab asks at once (its own once-a-minute rule bounds it, sign-in-notice.ts).
 *
 * Only a connection whose holder offered `limits` and a provider that keeps a copy make an asker (limitsTabOf): no other holder is
 * ever asked. The answer is read strictly (shared/helper-limits.ts); one that does not read is nothing.
 *
 * 2.1.3-beta.43 (PARI42 PR 9, scope 5.9): and when the machine is asked to renew that copy itself (`reading.run`, the line its
 * launch declared). Only here: the copy is older than 15 minutes and a session there has worked since it was taken, or one of its
 * windows is past its reset (then once, also when idle). One run at a time for a key; two machines at once; not within 15 minutes of
 * the last; 15, 30 and then 60 minutes after one that did not renew it; none while this computer's usage reads are paused, in a
 * session's first 30 seconds, before its status says a version that answers, or when the machine is signed out. What a run did is
 * read from the copy afterwards, never from its exit code. One timer, armed for the earliest time a run may be due, and for at most a
 * minute at a time, as the owner of trying a machine arms its own (reach.ts): Node turns a wait over 2^31 ms into 1 ms, and a wait
 * armed across a sleep of this computer comes late.
 */
import type { HolderConnection } from '../session-helper/connection'
import { readLimitsReport, type HelperLimitsCopy, type HelperLimitsReport } from '../../shared/helper-limits'
import { compareVersions } from '../../shared/version-order'
import { REACH_TIMER_MAX_MS } from './reach'

/** At most one ask of a key this often. */
export const LIMITS_ASK_EVERY_MS = 60_000

/** The clocks of a machine's own reading of its limits (scope 5.9). */
export const LIMITS_READING_CLOCKS = {
  /** A copy this old is read again, when a session there has worked since it was taken. */
  staleAfterMs: 15 * 60_000,
  /** The least time between two runs of one key. */
  betweenRunsMs: 15 * 60_000,
  /** The wait after a run that did not renew the copy: the first, the second, and every one after. */
  afterFailureMs: [15 * 60_000, 30 * 60_000, 60 * 60_000],
  /** No run in this long after a session's start: a CLI that is still starting is left to itself. */
  sessionSettleMs: 30_000,
  /** The most a run after a reset waits, drawn for each reset, so that two computers do not ask in the same second. */
  resetSpreadMs: 60_000,
} as const

/** At most this many machines run one at once. */
export const LIMITS_READING_MACHINES = 2

/** What a tab's session says of itself, read at each look at its machine's own reading (PARI42 PR 9, scope 5.9). */
export interface LimitsSessionFacts {
  /** When this run of the tab started, by this computer's clock; null: not started. */
  since: number | null
  /** The CLI's version, as the session's own status says it; absent: no status came, or none says one. */
  version?: string
  /** When the session last did work: a status that moved its token, cost or line figures; null: none seen. */
  workedAt: number | null
}

/** What makes a tab's machine able to renew its own copy (PARI42 PR 9): a holder that offers `reading`, and a provider with a run
 *  for it. */
export interface LimitsReading {
  /** The tab's machine (its device id), for the two-machines rule. */
  machine: string
  /** The oldest version of the CLI that answers the run. */
  minimumVersion: string
  /** True while this computer's own reads of the service are paused by a rate limit. */
  paused?(): Promise<boolean>
  /** What the session has said of itself, read at each look. */
  facts(): LimitsSessionFacts
  /** False once the tab's connection is closed: it runs none then, and another tab of the key does. */
  open(): boolean
  /** One run on the tab's own connection; rejects with the holder's code (`busy`, `not-found`). */
  run(): Promise<unknown>
}

/** One tab's way to ask, and to take an answer. */
export interface LimitsTab {
  key: string
  ask(): Promise<HelperLimitsReport | null>
  /** `receivedAt`: this computer's clock when the answer came. */
  take(report: HelperLimitsReport, receivedAt: number): void
  reading?: LimitsReading
}

interface KeyState {
  askedAt?: number
  /** The asks of the key, numbered as they begin, and the number of the one whose answer is held: an ask that began before it is
   *  dropped however late it answers (after a sign-in it would give the earlier account). */
  asks?: number
  answeredAsk?: number
  answer?: { report: HelperLimitsReport; at: number }
  flying?: Promise<HelperLimitsReport | null>
  /** PARI42 PR 9: the machine a run is under way on, while one is. */
  running?: string
  /** When the last run was started. */
  ranAt?: number
  /** Runs in a row that did not renew the copy. */
  failures?: number
  /** Not before then: the pause, or an ask that got no answer. */
  notBefore?: number
  /** The latest reset a run was made for (the usage service's time, as `resetsAt` says it). */
  resetDone?: number
  /** The reset being waited for (the service's time) and when the run for it is due (this computer's clock). */
  reset?: { at: number; due: number }
}

/** One registered tab's way to ask again, and to leave. */
export interface LimitsAsker {
  /** The tab reports new windows: asked if the key's minute has passed. */
  due(): void
  /** An ask at once on the tab's own connection (a sign-in inside a container tab, whose own rule bounds it). */
  now(): Promise<HelperLimitsReport | null>
  /** The tab's session said something its machine's reading goes by: looked at again. */
  look(): void
  /** The tab's run, or this connection of it, is over: it takes nothing more. */
  gone(): void
}

/** The tabs registered under each key, and what each key last asked and got. Keyed by the key, never by a tab. */
const members = new Map<string, Set<LimitsTab>>()
const keys = new Map<string, KeyState>()
let clock: () => number = () => Date.now()
let draw: () => number = () => Math.random()
/** The one timer of the reading, and when it is armed for. */
let timer: ReturnType<typeof setTimeout> | null = null
let timerAt = 0
/** The tabs whose holder declared no run (a session launched before this app declared one). */
let unable = new WeakSet<LimitsTab>()

/** For tests: everything forgotten, and the clock and the draw. */
export function _resetMachineLimitsForTest(opts: { now?: () => number; random?: () => number } = {}): void {
  members.clear()
  keys.clear()
  if (timer !== null) clearTimeout(timer)
  timer = null
  unable = new WeakSet<LimitsTab>()
  clock = opts.now ?? (() => Date.now())
  draw = opts.random ?? (() => Math.random())
}

function stateOf(key: string): KeyState {
  let st = keys.get(key)
  if (!st) {
    st = {}
    keys.set(key, st)
  }
  return st
}

/** One ask on `tab`'s own connection; its answer goes to every tab of the key. A failed ask, or one that does not read, keeps the
 *  answer held before and gives nobody anything. */
function ask(tab: LimitsTab): Promise<HelperLimitsReport | null> {
  const st = stateOf(tab.key)
  st.askedAt = clock()
  const order = (st.asks = (st.asks ?? 0) + 1)
  const flying: Promise<HelperLimitsReport | null> = (async () => {
    let report: HelperLimitsReport | null = null
    try { report = await tab.ask() } catch { report = null }
    if (!report) return null
    if (order < (st.answeredAsk ?? 0)) return st.answer?.report ?? null
    st.answeredAsk = order
    const at = clock()
    st.answer = { report, at }
    for (const t of members.get(tab.key) ?? []) {
      try { t.take(report, at) } catch { /* the tab's own */ }
    }
    look()
    return report
  })()
  st.flying = flying
  void flying.finally(() => { if (st.flying === flying) st.flying = undefined })
  return flying
}

/** An ask if the key's minute has passed and none is in flight. */
function askIfDue(tab: LimitsTab): boolean {
  const st = stateOf(tab.key)
  if (st.flying || (st.askedAt !== undefined && clock() - st.askedAt < LIMITS_ASK_EVERY_MS)) return false
  void ask(tab)
  return true
}

/** The copy of an answer that is the signed-in account's own, or null. */
function ownCopy(report: HelperLimitsReport): HelperLimitsCopy | null {
  return report.copy && report.account && report.copy.accountUuid === report.account.uuid ? report.copy : null
}

/** When the copy of an answer was taken, on this computer's clock: its time is the machine's clock, so it is moved by the answer's
 *  own `now`. Never after the answer came. */
function takenHere(held: { report: HelperLimitsReport; at: number }, copy: HelperLimitsCopy): number {
  return Math.min(held.at, copy.at + held.at - held.report.now)
}

/** When a run is due for the key on what it holds, and the reset it is for; null: not on what is known now. A window's `resetsAt` is
 *  the usage service's own time and is read against this computer's clock, as the rest of the app reads it (usage-labels.ts
 *  bucketPastReset); only the copy's time is the machine's. So a machine whose clock is off moves neither. */
function dueFor(st: KeyState, set: ReadonlySet<LimitsTab>, now: number): { at: number; reset?: number } | null {
  const held = st.answer
  if (!held || !held.report.account) return null
  const copy = ownCopy(held.report)
  const takenAt = copy ? takenHere(held, copy) : null
  let worked: number | null = null
  for (const t of set) {
    const w = t.reading?.facts().workedAt ?? null
    if (w !== null && (worked === null || w > worked)) worked = w
  }
  let due: { at: number; reset?: number } | null = null
  if (worked !== null && (takenAt === null || worked > takenAt)) due = { at: takenAt === null ? now : takenAt + LIMITS_READING_CLOCKS.staleAfterMs }
  if (copy && takenAt !== null) {
    let past: number | null = null
    for (const l of copy.limits) {
      const r = l.resetsAt === null ? NaN : Date.parse(l.resetsAt)
      if (Number.isFinite(r) && r > takenAt && r > (st.resetDone ?? 0) && (past === null || r < past)) past = r
    }
    if (past !== null) {
      if (st.reset?.at !== past) st.reset = { at: past, due: past + Math.floor(draw() * LIMITS_READING_CLOCKS.resetSpreadMs) }
      if (!due || st.reset.due < due.at) due = { at: st.reset.due, reset: past }
    }
  }
  return due
}

/** Whether this tab's session could run one now: its connection is open, it has started and its status says a version that
 *  answers. (Signed out is what the machine's own answer says: no account in its limits report.) */
function canRun(t: LimitsTab): t is LimitsTab & { reading: LimitsReading } {
  if (!t.reading || unable.has(t) || !t.reading.open()) return false
  const f = t.reading.facts()
  return f.since !== null && f.version !== undefined && compareVersions(f.version, t.reading.minimumVersion) >= 0
}

/** Runs the key's reading where it is due now; else the time it may be, or null where nothing on hand says it ever will. */
function consider(key: string, set: ReadonlySet<LimitsTab>, now: number): number | null {
  const st = stateOf(key)
  if (st.running !== undefined) return null
  const tab = [...set].find(canRun)
  if (!tab) return null
  const due = dueFor(st, set, now)
  if (!due) return null
  let settled = 0
  for (const t of set) {
    const since = t.reading?.facts().since
    if (since !== null && since !== undefined) settled = Math.max(settled, since + LIMITS_READING_CLOCKS.sessionSettleMs)
  }
  const waits = LIMITS_READING_CLOCKS.afterFailureMs
  const gap = st.failures ? waits[Math.min(st.failures, waits.length) - 1] : LIMITS_READING_CLOCKS.betweenRunsMs
  const at = Math.max(due.at, settled, st.ranAt === undefined ? 0 : st.ranAt + gap, st.notBefore ?? 0)
  if (at > now) return at
  const running = new Set([...keys.values()].flatMap((k) => (k.running === undefined ? [] : [k.running])))
  // Held back by the two machines already running one: looked at again when a run ends.
  if (!running.has(tab.reading.machine) && running.size >= LIMITS_READING_MACHINES) return null
  st.running = tab.reading.machine
  void runReading(key, st, tab)
  return null
}

/** Every key with a tab is looked at: what is due runs, and the one timer is armed for the earliest time something may be. */
function look(): void {
  const now = clock()
  let next: number | null = null
  for (const [key, set] of members) {
    const at = consider(key, set, now)
    if (at !== null && (next === null || at < next)) next = at
  }
  const at = next === null ? null : Math.min(next, now + REACH_TIMER_MAX_MS)
  if (timer !== null && at === timerAt) return
  if (timer !== null) clearTimeout(timer)
  timer = null
  if (at === null) return
  timerAt = at
  timer = setTimeout(() => { timer = null; look() }, Math.max(0, at - now))
  timer.unref?.()
}

/** One run for the key on `tab`'s connection: the copy asked first (a session at work may have renewed it), then the run, then the
 *  copy again, whose age says whether it did anything. */
async function runReading(key: string, st: KeyState, tab: LimitsTab & { reading: LimitsReading }): Promise<void> {
  const { reading } = tab
  try {
    if (reading.paused && (await reading.paused().catch(() => false))) {
      st.notBefore = clock() + LIMITS_ASK_EVERY_MS
      return
    }
    if (!(await ask(tab))) {
      st.notBefore = clock() + LIMITS_ASK_EVERY_MS
      return
    }
    const set = members.get(key)
    const due = set ? dueFor(st, set, clock()) : null
    if (!set?.has(tab) || !due || due.at > clock() || !canRun(tab)) return
    const before = st.ranAt
    st.ranAt = clock()
    try {
      await reading.run()
    } catch (err) {
      const code = (err as { code?: unknown }).code
      // One runs there already: not a failure.
      if (code === 'busy') return
      if (code === 'not-found') {
        unable.add(tab)
        st.ranAt = before
        return
      }
    }
    const after = (await ask(tab)) ? st.answer : undefined
    const copy = after ? ownCopy(after.report) : null
    const renewed = !!after && !!copy && after.report.now - copy.at < LIMITS_READING_CLOCKS.staleAfterMs
    st.failures = renewed ? 0 : (st.failures ?? 0) + 1
    // A run answered from the CLI's own young copy, taken before the reset, leaves that reset for one more look.
    if (due.reset !== undefined && !(renewed && takenHere(after!, copy!) <= due.reset)) st.resetDone = due.reset
  } finally {
    st.running = undefined
    look()
  }
}

/** A tab's connection is up: it is registered under its key, asks if the key's minute has passed, and otherwise takes the answer
 *  held for the key (an ask in flight answers it too). */
export function limitsTabUp(tab: LimitsTab): LimitsAsker {
  const set = members.get(tab.key) ?? new Set<LimitsTab>()
  set.add(tab)
  members.set(tab.key, set)
  if (!askIfDue(tab)) {
    const st = stateOf(tab.key)
    if (st.answer && !st.flying) {
      tab.take(st.answer.report, st.answer.at)
      look()
    }
  }
  const here = (): boolean => members.get(tab.key)?.has(tab) === true
  return {
    due: () => { if (here()) { askIfDue(tab); look() } },
    now: () => (here() ? ask(tab) : Promise.resolve(null)),
    look: () => { if (here()) look() },
    gone: () => {
      const s = members.get(tab.key)
      s?.delete(tab)
      if (s && s.size === 0) members.delete(tab.key)
      look()
    },
  }
}

/** The asker of one tab's connection, or none: a holder that did not offer `limits`, or a provider that names no file. It reads
 *  on the machine too where the holder offered `reading` and the provider has a run for it. */
export function limitsTabOf(o: {
  conn: Pick<HolderConnection, 'limits' | 'readLimits' | 'isClosed'> & Partial<Pick<HolderConnection, 'reading' | 'readingRun'>>
  did: string
  file: string | null
  take(report: HelperLimitsReport, receivedAt: number): void
  reading?: Omit<LimitsReading, 'machine' | 'open' | 'run'>
}): LimitsTab | null {
  const { conn, file } = o
  if (!conn.limits || !file) return null
  const run = o.reading && conn.reading && conn.readingRun
    ? { ...o.reading, machine: o.did, open: () => !conn.isClosed, run: () => conn.readingRun!() }
    : undefined
  return {
    ...(run ? { reading: run } : {}),
    key: `${o.did}|${file}`,
    ask: async () => {
      const { reply, size } = await conn.readLimits(file)
      return readLimitsReport(reply, size)
    },
    take: o.take,
  }
}
