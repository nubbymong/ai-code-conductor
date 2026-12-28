/**
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2): the helpers'
 * own reports, for the Services overlay.
 *
 * A session helper is one holder process per session, on this computer and
 * on each added machine. A holder from helper 0.3.0 answers `health.read`
 * with one `health.report` (docs/remote/helper-protocol.md section 15, "The
 * holder's report"; the contract in src/shared/helper-status.ts). This file
 * asks each holder the app has a connection to now, on that connection
 * (session-helper/connection.ts openHolderLinks), and keeps each holder's
 * last report and the time it was read; past a connection, only a gone
 * holder's last report, error count and ask time, the time each machine last
 * had a link, and the time a tab of a machine gave up its link there.
 * Nothing else is kept: the report carries its own half hour of samples.
 *
 * Bounds, each held by tests/unit/main/helper-health.test.ts:
 *  - at most one ask in flight per holder: a holder still answering is not
 *    asked again, whatever the clock says;
 *  - each holder is asked at most once a minute while the overlay is closed,
 *    and at most once every 10 s while it is open (it reads every 10 s, and
 *    counts as open for 15 s after its last read);
 *  - an ask that has no answer in 3 s is no report for that holder, and a
 *    late answer is not taken;
 *  - a holder that does not offer the report (before 0.3.0) is never asked:
 *    asking would close its connection. It and a silent one read as no
 *    report, never as an error;
 *  - every field is read against the contract's bounds (readHealthReport),
 *    and a report out of any bound is dropped whole;
 *  - what it keeps past a connection is bounded: a gone holder's last report,
 *    error count and ask time for HELPER_HEALTH_GONE_KEEP_MS (at most
 *    HELPER_HEALTH_GONE_MAX of them), and the time each machine last had a
 *    link and the time a tab gave up its link there (each at most
 *    HELPER_HEALTH_MACHINES_MAX machines);
 *  - the window gets typed figures only, a machine by its id: no name, path
 *    or text from any machine, and the version as three numbers.
 *
 * And the app log's lines of them (#849): each machine's figures once a
 * minute at most, what its helpers kept of a time without a link, and its
 * changes of state, each once. No ask is made for the log.
 *
 * Imports nothing of Electron (ipc/service-health-handlers.ts wires it).
 */
import {
  HELPER_STATUS_CPU_MAX,
  HELPER_STATUS_FIELDS,
  HELPER_STATUS_HISTORY_FIELDS,
  HELPER_STATUS_HISTORY_MAX,
  HELPER_STATUS_NUMBER_MAX,
  HELPER_STATUS_REPORT,
  HELPER_STATUS_REPORT_MAX_BYTES,
  HELPER_STATUS_VERSION_MAX,
  type HelperStatusReport,
} from '../shared/helper-status'
import {
  HELPER_HEALTH_ASK_TIMEOUT_MS,
  HELPER_HEALTH_CLOSED_EVERY_MS,
  HELPER_HEALTH_OPEN_EVERY_MS,
  HELPER_HEALTH_THIS_COMPUTER,
  HELPER_HEALTH_WATCH_MS,
  type HelperHealthMachine,
  type HelperHealthSnapshot,
} from '../shared/service-health'

/** What the collector needs of one connection to a holder
 *  (session-helper/connection.ts HolderConnection). */
export interface HolderLink {
  /** The added machine's device id; null for a holder on this computer. */
  readonly machine: string | null
  readonly holder: { readonly session: string; readonly started: number }
  /** The connection acked `health`. */
  readonly health: boolean
  /** The processors the holder may run on, from its hello (helper 0.7.1); null or absent from an earlier one. */
  readonly cpus?: number | null
  readonly isClosed: boolean
  readHealth(): Promise<{ reply: unknown; size: number }>
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function whole(v: unknown, max: number): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max
}

/** Exactly these names, each once, and no other. */
function sameKeys(o: Record<string, unknown>, names: readonly string[]): boolean {
  const keys = Object.keys(o)
  return keys.length === names.length && names.every((n) => Object.prototype.hasOwnProperty.call(o, n))
}

// Control, format and line-separator characters: none in a version.
const NOT_TEXT = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

/**
 * One `health.report`, read strictly against the contract: exactly its
 * fields, each of its type and within its bound, the history's two arrays of
 * the same length and at most HELPER_STATUS_HISTORY_MAX, and the whole
 * message at most HELPER_STATUS_REPORT_MAX_BYTES as it came. A copy, or null.
 */
export function readHealthReport(reply: unknown, size: number): HelperStatusReport | null {
  if (!whole(size, HELPER_STATUS_REPORT_MAX_BYTES) || size === 0) return null
  if (!isPlainObject(reply) || !sameKeys(reply, HELPER_STATUS_FIELDS)) return null
  const r = reply
  if (r.t !== HELPER_STATUS_REPORT || !whole(r.re, HELPER_STATUS_NUMBER_MAX)) return null
  if (typeof r.version !== 'string' || r.version.length === 0 || [...r.version].length > HELPER_STATUS_VERSION_MAX || NOT_TEXT.test(r.version)) return null
  if (!whole(r.up, HELPER_STATUS_NUMBER_MAX) || !whole(r.started, HELPER_STATUS_NUMBER_MAX)) return null
  if (r.held !== 0 && r.held !== 1) return null
  if (r.cpu !== null && !whole(r.cpu, HELPER_STATUS_CPU_MAX)) return null
  if (r.mem !== null && !whole(r.mem, HELPER_STATUS_NUMBER_MAX)) return null
  if (!whole(r.errors, HELPER_STATUS_NUMBER_MAX)) return null
  const h = r.history
  if (!isPlainObject(h) || !sameKeys(h, HELPER_STATUS_HISTORY_FIELDS)) return null
  const cpu = h.cpu
  const mem = h.mem
  if (!Array.isArray(cpu) || !Array.isArray(mem) || cpu.length !== mem.length || cpu.length > HELPER_STATUS_HISTORY_MAX) return null
  if (!cpu.every((x) => x === null || whole(x, HELPER_STATUS_CPU_MAX))) return null
  if (!mem.every((x) => x === null || whole(x, HELPER_STATUS_NUMBER_MAX))) return null
  return {
    t: HELPER_STATUS_REPORT,
    re: r.re,
    version: r.version,
    up: r.up,
    started: r.started,
    held: r.held,
    cpu: r.cpu as number | null,
    mem: r.mem as number | null,
    errors: r.errors,
    history: { cpu: [...cpu] as Array<number | null>, mem: [...mem] as Array<number | null> },
  }
}

/** A version of three whole numbers ("0.3.0"), as numbers; null for any other. */
export function versionOf(v: string): [number, number, number] | null {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** How long a holder whose connections all closed keeps its last report,
 *  error count and the time it was last asked, and how many such holders are
 *  kept: a tab's connection that comes back to the same holder takes its
 *  errors from that count, so a dropped connection does not show the
 *  holder's whole count again, it is not asked sooner than its cadence
 *  allows, and its machine goes on showing its last report (with its age)
 *  rather than "no report" until it is asked again. */
export const HELPER_HEALTH_GONE_KEEP_MS = 30 * 60_000
export const HELPER_HEALTH_GONE_MAX = 256
/** The most machines whose last link time is kept, and the most whose given-up link is. */
export const HELPER_HEALTH_MACHINES_MAX = 256
/** A machine's figures are written when a newer report came and this long went by since they last were: one line a
 *  minute, though the overlay has its helpers asked every 10 s. */
const LINE_EVERY_MS = 55_000

const percent = (v: number | null): string => (v === null ? '-' : (v / 100).toFixed(1))
const megabytes = (v: number | null): string => (v === null ? '-' : String(Math.round(v / 1_048_576)))

/** When a tab gave up its link to each added machine's holder, by the
 *  machine's device id (this computer's clock, ms): the link stayed down past
 *  every try (remote-helper/session.ts RemoteDriver.connect). Not a holder
 *  that was gone (the machine answered), nor a tab that was closed. */
const givenUp = new Map<string, number>()

/** A tab gave up its link to a holder on machine `machine` just now (or at
 *  `at`). Bounded: the oldest machine goes past HELPER_HEALTH_MACHINES_MAX. */
export function noteLinkGivenUp(machine: string, at: number = Date.now()): void {
  givenUp.delete(machine)
  givenUp.set(machine, at)
  while (givenUp.size > HELPER_HEALTH_MACHINES_MAX) givenUp.delete(givenUp.keys().next().value as string)
}

/** When a tab last gave up its link, by machine (what noteLinkGivenUp kept). */
export function linksGivenUp(): ReadonlyMap<string, number> {
  return givenUp
}

/** One holder as the collector keeps it. */
interface HolderState {
  machine: string
  link: HolderLink
  /** An ask on its way: its answer, or its timeout, settles it. */
  inFlight: boolean
  /** Waits for the ask on its way to be settled or to time out. */
  waiting: Promise<void> | null
  askedAt: number | null
  /** The last report that read, and when; null with none, or after an ask
   *  that was not answered with one. */
  report: HelperStatusReport | null
  readAt: number | null
  /** The `errors` of the last report read of this holder, kept through an
   *  ask with no answer: the change is taken from it. */
  lastErrors: number | null
  errorsSince: number
  /** Said that it gives no report, until it gives one again. */
  silent?: boolean
}

export interface HelperHealthOptions {
  /** The connections open now (session-helper/connection.ts openHolderLinks). */
  links: () => Iterable<HolderLink>
  /** This computer's logical processors (this computer's row takes these, not what its holders say). */
  processors?: () => number
  /** When a tab gave up its link to each machine (linksGivenUp, the default). */
  givenUp?: () => ReadonlyMap<string, number>
  now?: () => number
  /** A warning: a helper that gives no report, a pass that failed. */
  log?: (line: string) => void
  /** A line that says all is well: a machine's first report, and its report back. */
  note?: (line: string) => void
}

function keyOf(link: HolderLink): string {
  return `${link.machine ?? HELPER_HEALTH_THIS_COMPUTER}\n${link.holder.session}\n${link.holder.started}`
}

/** The holders' samples added up, aligned on the newest: each place is the
 *  sum of the samples there, null where none of them has one. */
export function addHistories(lists: ReadonlyArray<ReadonlyArray<number | null>>): Array<number | null> {
  const len = Math.min(HELPER_STATUS_HISTORY_MAX, Math.max(0, ...lists.map((l) => l.length)))
  const out: Array<number | null> = []
  for (let back = len - 1; back >= 0; back--) {
    let sum: number | null = null
    for (const l of lists) {
      const v = l[l.length - 1 - back]
      if (typeof v === 'number') sum = Math.min(HELPER_STATUS_NUMBER_MAX, (sum ?? 0) + v)
    }
    out.push(sum)
  }
  return out
}

export class HelperHealthCollector {
  private readonly holders = new Map<string, HolderState>()
  /** A gone holder's last report, error count and last ask, by its key, and when it went. */
  private readonly gone = new Map<string, { lastErrors: number | null; askedAt: number | null; report: HelperStatusReport | null; readAt: number | null; at: number }>()
  /** When each machine last had a link open (HELPER_HEALTH_THIS_COMPUTER or a device id). */
  private readonly linked = new Map<string, number>()
  private readonly hadReport = new Map<string, boolean>()
  /** The processors another machine's holders last named, kept as long as the machine is listed. */
  private readonly named = new Map<string, number>()
  /** By machine: when its figures were last written, the read time they had, the holders they were of, and whether it
   *  had no link since. This and the next go with a machine that is no longer listed. */
  private readonly lines = new Map<string, { at: number; readAt: number; unlinked: boolean; holders: ReadonlySet<string> }>()
  /** The given-up time already written, by machine. */
  private readonly toldLost = new Map<string, number>()
  /** The older helpers' links already written. */
  private readonly toldOlder = new WeakSet<HolderLink>()
  private watchedAt = Number.NEGATIVE_INFINITY
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly now: () => number
  private readonly log: (line: string) => void
  private readonly note: (line: string) => void
  private readonly since: number

  constructor(private readonly o: HelperHealthOptions) {
    this.now = o.now ?? (() => Date.now())
    this.log = o.log ?? (() => { /* none */ })
    this.note = o.note ?? (() => { /* none */ })
    this.since = this.now()
  }

  /** A pass nobody waits for. One that fails is said once, until one succeeds. */
  private passFailed = false
  private pass(): Promise<void> {
    return this.sweep().then(() => { this.passFailed = false }, (err: unknown) => {
      if (!this.passFailed) this.log(`[helper-health] a pass failed: ${err instanceof Error ? err.message : String(err)}`)
      this.passFailed = true
    })
  }

  /** The overlay is open: it read within HELPER_HEALTH_WATCH_MS. */
  watching(): boolean {
    return this.now() - this.watchedAt < HELPER_HEALTH_WATCH_MS
  }

  /** The overlay's read: `watching` while it is open. Asks each holder that is
   *  due, waits for those asks (each HELPER_HEALTH_ASK_TIMEOUT_MS at most),
   *  then answers the figures. With `wait` false it answers the figures held
   *  now at once (each holder's last report, from the background pass), and
   *  the asks it started go on: the overlay draws those while it waits for
   *  the next read. */
  async read(watching: boolean, wait = true): Promise<HelperHealthSnapshot> {
    if (watching) this.watchedAt = this.now()
    if (!wait) {
      void this.pass()
      return this.snapshot()
    }
    await this.sweep()
    return this.snapshot()
  }

  /** Brings the holders up to the connections open now: one entry per
   *  holder, on its newest connection that acked `health` (else its newest);
   *  a holder with no connection left goes. */
  private refresh(): void {
    const now = this.now()
    const seen = new Map<string, HolderLink>()
    for (const link of this.o.links()) {
      if (link.isClosed) continue
      const key = keyOf(link)
      const had = seen.get(key)
      if (!had || link.health || !had.health) seen.set(key, link)
    }
    for (const [key, h] of [...this.holders]) {
      if (seen.has(key)) continue
      this.holders.delete(key)
      if (h.lastErrors !== null || h.askedAt !== null) {
        this.gone.delete(key)
        this.gone.set(key, { lastErrors: h.lastErrors, askedAt: h.askedAt, report: h.report, readAt: h.readAt, at: now })
      }
    }
    for (const [key, g] of [...this.gone]) if (now - g.at > HELPER_HEALTH_GONE_KEEP_MS) this.gone.delete(key)
    while (this.gone.size > HELPER_HEALTH_GONE_MAX) this.gone.delete(this.gone.keys().next().value as string)
    for (const [key, link] of seen) {
      const machine = link.machine ?? HELPER_HEALTH_THIS_COMPUTER
      this.linked.delete(machine)
      this.linked.set(machine, now)
      const h = this.holders.get(key)
      if (h) { h.link = link; continue }
      // The same holder back on a new connection: its errors go on from its
      // last report, its cadence from its last ask, and its machine goes on
      // showing that report (read at its own time, so its age says how old
      // the figures are) until the holder is due to be asked. Its errors
      // since a report are none: nothing has been read since.
      const back = this.gone.get(key)
      this.gone.delete(key)
      this.holders.set(key, { machine, link, inFlight: false, waiting: null, askedAt: back?.askedAt ?? null, report: back?.report ?? null, readAt: back?.readAt ?? null, lastErrors: back?.lastErrors ?? null, errorsSince: 0 })
    }
    while (this.linked.size > HELPER_HEALTH_MACHINES_MAX) this.linked.delete(this.linked.keys().next().value as string)
    for (const id of [...this.named.keys()]) if (!this.linked.has(id)) this.named.delete(id)
  }

  /** Asks every holder that is due and has no ask on its way; resolves once
   *  every ask on its way, this pass's and any before it, is settled or has
   *  timed out. */
  async sweep(): Promise<void> {
    this.refresh()
    const now = this.now()
    const every = this.watching() ? HELPER_HEALTH_OPEN_EVERY_MS : HELPER_HEALTH_CLOSED_EVERY_MS
    for (const h of this.holders.values()) {
      if (!h.link.health || h.inFlight) continue
      if (h.askedAt !== null && now - h.askedAt < every) continue
      this.ask(h, now)
    }
    const waits = [...this.holders.values()].map((h) => h.waiting).filter((w): w is Promise<void> => w !== null)
    await Promise.all(waits)
    this.noteReports()
  }

  private ask(h: HolderState, now: number): void {
    h.inFlight = true
    h.askedAt = now
    const link = h.link
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const noReport = (why: string): void => {
      h.report = null
      h.readAt = null
      h.errorsSince = 0
      // Said once, when it begins, not at every ask while it stays so.
      if (!h.silent) this.log(`[helper-health] ${h.machine}: no report (${why})`)
      h.silent = true
    }
    let asked: Promise<{ reply: unknown; size: number }>
    try {
      asked = link.readHealth()
    } catch (err) {
      asked = Promise.reject(err)
    }
    const wait = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        noReport('no answer in time')
        resolve()
      }, HELPER_HEALTH_ASK_TIMEOUT_MS)
      timer.unref?.()
      asked.then((got) => {
        h.inFlight = false
        if (settled) return
        settled = true
        clearTimeout(timer)
        const report = readHealthReport(got.reply, got.size)
        if (!report) {
          noReport('a report out of its bounds, dropped')
        } else {
          const prev = h.lastErrors
          h.errorsSince = prev === null ? report.errors : report.errors >= prev ? report.errors - prev : report.errors
          h.lastErrors = report.errors
          h.report = report
          h.readAt = this.now()
          h.silent = false
        }
        resolve()
      }, (err: unknown) => {
        h.inFlight = false
        if (settled) return
        settled = true
        clearTimeout(timer)
        noReport(err instanceof Error ? err.message : String(err))
        resolve()
      })
    })
    h.waiting = wait
    void wait.then(() => { if (h.waiting === wait) h.waiting = null })
  }

  /** The app log's lines, after a pass: an older helper once for each link; a link given up once; each machine's
   *  figures (its first report, a report back, then at most one a minute), after one line of what was missed where it
   *  had no link; its reports gone is said by the holder that gave none (noReport). What is kept beside them is
   *  whether it had a report and has none now (the snapshot's stoppedReporting). */
  private noteReports(): void {
    const now = this.now()
    for (const h of this.holders.values()) {
      if (h.link.health || this.toldOlder.has(h.link)) continue
      this.toldOlder.add(h.link)
      this.note(`[helper-health] ${h.machine}: no report (this helper does not give one)`)
    }
    const listed = this.machines()
    for (const m of listed) {
      if (m.lostAt !== null && this.toldLost.get(m.id) !== m.lostAt) {
        this.toldLost.set(m.id, m.lostAt)
        this.note(`[helper-health] ${m.id}: link given up`)
      }
      const line = this.lines.get(m.id)
      if (m.holders === 0) { if (line) line.unlinked = true; continue }
      if (m.holders === m.older) continue
      const has = m.answered > 0
      const before = this.hadReport.get(m.id)
      if (before !== undefined || has) this.hadReport.set(m.id, has)
      if (!has || m.readAt === null) continue
      const state = before === undefined ? 'first report, ' : before === false ? 'reporting again, ' : ''
      if (!state && line && (m.readAt <= line.readAt || now - line.at < LINE_EVERY_MS)) continue
      // A helper started since the gap had no part of it: what was missed is said only of one that was there before.
      const holders = new Set([...this.holders].filter(([, h]) => h.machine === m.id).map(([key]) => key))
      if (line?.unlinked && [...holders].some((key) => line.holders.has(key))) this.noteMissed(m, Math.floor((now - line.readAt) / 60_000))
      this.note(`[helper-health] ${m.id}: ${state}${this.figures(m)}`)
      this.lines.set(m.id, { at: now, readAt: m.readAt, unlinked: false, holders })
    }
    const ids = new Set(listed.map((m) => m.id))
    for (const kept of [this.lines, this.toldLost]) for (const id of [...kept.keys()]) if (!ids.has(id)) kept.delete(id)
  }

  /** A machine's figures as its line writes them: its helpers' added up, the longest up, the newest one's version,
   *  and the errors each has sent since it started. */
  private figures(m: HelperHealthMachine): string {
    let errors = 0
    for (const h of this.holders.values()) if (h.machine === m.id && h.report) errors = Math.min(HELPER_STATUS_NUMBER_MAX, errors + h.report.errors)
    const up = m.up === null ? '-' : `${Math.floor(m.up / 3600)}h ${Math.floor((m.up % 3600) / 60)}m`
    const cpu = m.cpu === null ? '- CPU' : `${percent(m.cpu)}% CPU`
    return `${m.held} held, ${cpu}, ${megabytes(m.mem)} MB, up ${up}, errors ${errors}${m.version ? `, helper ${m.version.join('.')}` : ''}`
  }

  /** What the helpers kept of `minutes` without a link: at most the samples their reports carry, one a minute. */
  private noteMissed(m: HelperHealthMachine, minutes: number): void {
    const kept = Math.min(minutes, m.history.cpu.length)
    if (minutes < 2 || kept < 1) return
    this.note(`[helper-health] ${m.id}: ${minutes} min without a link: CPU ${m.history.cpu.slice(-kept).map(percent).join(' ')}, memory ${m.history.mem.slice(-kept).map(megabytes).join(' ')} MB`)
  }

  private machines(): HelperHealthMachine[] {
    const by = new Map<string, HolderState[]>([[HELPER_HEALTH_THIS_COMPUTER, []]])
    // A machine linked earlier this run, with no link now: listed with no holders.
    for (const id of this.linked.keys()) if (!by.has(id)) by.set(id, [])
    // And one a tab gave up its link to, though no pass saw that link open.
    const given = this.givenUpAt()
    for (const id of given.keys()) if (!by.has(id)) by.set(id, [])
    for (const h of this.holders.values()) {
      const list = by.get(h.machine)
      if (list) list.push(h)
      else by.set(h.machine, [h])
    }
    const ids = [HELPER_HEALTH_THIS_COMPUTER, ...[...by.keys()].filter((id) => id !== HELPER_HEALTH_THIS_COMPUTER).sort()]
    return ids.map((id) => {
      const list = by.get(id) ?? []
      const answered = list.filter((h) => h.report !== null)
      const reports = answered.map((h) => h.report as HelperStatusReport)
      const sum = (pick: (r: HelperStatusReport) => number | null): number | null => {
        let total: number | null = null
        for (const r of reports) {
          const v = pick(r)
          if (v !== null) total = Math.min(HELPER_STATUS_NUMBER_MAX, (total ?? 0) + v)
        }
        return total
      }
      const longest = reports.reduce<HelperStatusReport | null>((a, r) => (a === null || r.up > a.up ? r : a), null)
      const newest = answered.reduce<HolderState | null>((a, h) => (a === null || (h.readAt ?? 0) > (a.readAt ?? 0) ? h : a), null)
      // This computer's own count; another's is the most any of its holders may run on (one may be held to fewer).
      const said = list.reduce((n, h) => Math.max(n, h.link.cpus ?? 0), 0)
      if (said > 0) this.named.set(id, said)
      const cpus = id === HELPER_HEALTH_THIS_COMPUTER ? this.o.processors?.() ?? 0 : this.named.get(id) ?? 0
      return {
        id,
        ...(cpus > 0 ? { cpus } : {}),
        holders: list.length,
        answered: answered.length,
        older: list.filter((h) => !h.link.health).length,
        held: reports.reduce((n, r) => n + r.held, 0),
        cpu: sum((r) => r.cpu),
        mem: sum((r) => r.mem),
        up: longest ? longest.up : null,
        started: longest ? longest.started : null,
        errors: Math.min(HELPER_STATUS_NUMBER_MAX, answered.reduce((n, h) => n + h.errorsSince, 0)),
        version: newest?.report ? versionOf(newest.report.version) : null,
        readAt: newest ? newest.readAt : null,
        history: { cpu: addHistories(reports.map((r) => r.history.cpu)), mem: addHistories(reports.map((r) => r.history.mem)) },
        linkedAt: this.linked.get(id) ?? null,
        lostAt: this.lostAt(id, given),
        stoppedReporting: this.hadReport.get(id) === false,
      }
    })
  }

  /** When a tab gave up its link to machine `id`, if no link to it has opened since. */
  private lostAt(id: string, given: ReadonlyMap<string, number>): number | null {
    const at = given.get(id)
    if (at === undefined) return null
    const linked = this.linked.get(id)
    return linked === undefined || linked < at ? at : null
  }

  private givenUpAt(): ReadonlyMap<string, number> {
    return this.o.givenUp ? this.o.givenUp() : linksGivenUp()
  }

  /** The figures as they stand: this computer first, then each machine. */
  snapshot(): HelperHealthSnapshot {
    this.refresh()
    return { capturedAt: this.now(), since: this.since, machines: this.machines() }
  }

  /** Asks in the background at the closed cadence (or the open one while the
   *  overlay is open), until stop(). The timer keeps no process alive. */
  start(): void {
    if (this.timer !== undefined) return
    const next = (): void => {
      this.timer = setTimeout(() => {
        void this.pass().finally(() => { if (this.timer !== undefined) next() })
      }, this.watching() ? HELPER_HEALTH_OPEN_EVERY_MS : HELPER_HEALTH_CLOSED_EVERY_MS)
      this.timer.unref?.()
    }
    next()
  }

  stop(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }
}
