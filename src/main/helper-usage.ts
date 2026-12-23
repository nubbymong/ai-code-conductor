/**
 * 2.1.3-beta.36 (lane SVB, the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): one machine's usage, for the Services overlay's
 * machine read: its helper (the holders' own processes) and each session
 * they hold. Made once for each card as the page opens, in both views, and
 * again on Check now: nothing here runs on a timer of its own, nothing is kept
 * between reads, and it does not ride the helpers' reports
 * (src/main/helper-health.ts), whose 10 s cadence it leaves as it is.
 *
 * A holder from helper 0.4.0 answers `usage.read` with one `usage.report`
 * (docs/remote/helper-protocol.md section 15, "The usage read"; the contract
 * in src/shared/helper-usage.ts). For one machine key, every link the app has
 * open now to a holder of that machine that acked `usage` is asked twice,
 * USAGE_READ_GAP_MS apart, each holder on its own chain and all the chains
 * side by side, within one USAGE_READ_DEADLINE_MS for the whole read. A share of CPU is the change in
 * the holder's CPU time over the change in its own steady clock; memory is
 * the newer reading. A holder whose two reports did not both come in time
 * and read, or that does not offer `usage` (a helper before 0.4.0: it is
 * never asked, since asking would close its link), is in the answer with no
 * figures and counted as unread. A key no open link has answers empty, and
 * nothing is sent.
 *
 * Bounds, each held by tests/unit/main/helper-usage.test.ts: exactly two
 * reads per holder per read; one deadline; reads for the same machine asked
 * while one is under way share it; every report read strictly against the
 * contract (readUsageReport); no timer left once a read is answered.
 *
 * Imports nothing of Electron (ipc/service-health-handlers.ts wires it).
 */
import {
  HELPER_USAGE_FIELDS,
  HELPER_USAGE_NUMBER_MAX,
  HELPER_USAGE_OWN_FIELDS,
  HELPER_USAGE_PROCS_MAX,
  HELPER_USAGE_REPORT,
  HELPER_USAGE_REPORT_MAX_BYTES,
  HELPER_USAGE_SESSION_FIELDS,
  type HelperUsageReport,
} from '../shared/helper-usage'
import {
  HELPER_HEALTH_THIS_COMPUTER,
  USAGE_READ_DEADLINE_MS,
  USAGE_READ_GAP_MS,
  type MachineUsage,
  type MachineUsageSession,
  type UsageFigure,
} from '../shared/service-health'

/** What a read needs of one link to a holder
 *  (session-helper/connection.ts HolderConnection). */
export interface UsageLink {
  /** The added machine's device id; null for a holder on this computer. */
  readonly machine: string | null
  readonly holder: { readonly session: string; readonly started: number }
  /** The link acked `usage` (the holder offered it: helper 0.4.0). */
  readonly usage: boolean
  readonly isClosed: boolean
  readUsage(): Promise<{ reply: unknown; size: number }>
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function whole(v: unknown, max: number): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max
}

function sameKeys(o: Record<string, unknown>, names: readonly string[]): boolean {
  const keys = Object.keys(o)
  return keys.length === names.length && names.every((n) => Object.prototype.hasOwnProperty.call(o, n))
}

function figure(v: unknown, max: number): v is number | null {
  return v === null || whole(v, max)
}

/**
 * One `usage.report`, read strictly against the contract: exactly its
 * fields, each a whole number within its bound or null where the contract
 * allows, and the whole message at most HELPER_USAGE_REPORT_MAX_BYTES as it
 * came. A copy, or null.
 */
export function readUsageReport(reply: unknown, size: number): HelperUsageReport | null {
  if (!whole(size, HELPER_USAGE_REPORT_MAX_BYTES) || size === 0) return null
  if (!isPlainObject(reply) || !sameKeys(reply, HELPER_USAGE_FIELDS)) return null
  const r = reply
  if (r.t !== HELPER_USAGE_REPORT || !whole(r.re, HELPER_USAGE_NUMBER_MAX) || !whole(r.at, HELPER_USAGE_NUMBER_MAX)) return null
  const own = r.own
  const session = r.session
  if (!isPlainObject(own) || !sameKeys(own, HELPER_USAGE_OWN_FIELDS)) return null
  if (!isPlainObject(session) || !sameKeys(session, HELPER_USAGE_SESSION_FIELDS)) return null
  if (!figure(own.cpu_us, HELPER_USAGE_NUMBER_MAX) || !figure(own.rss, HELPER_USAGE_NUMBER_MAX)) return null
  if (!figure(session.cpu_us, HELPER_USAGE_NUMBER_MAX) || !figure(session.rss, HELPER_USAGE_NUMBER_MAX) || !figure(session.procs, HELPER_USAGE_PROCS_MAX)) return null
  return {
    t: HELPER_USAGE_REPORT,
    re: r.re,
    at: r.at,
    own: { cpu_us: own.cpu_us, rss: own.rss },
    session: { cpu_us: session.cpu_us, rss: session.rss, procs: session.procs },
  }
}

/**
 * A share of one core, in hundredths of a percent, from CPU times `a` then `b`
 * (microseconds) read `dtMs` apart on the holder's clock; null where either is
 * missing, no time passed, or the time fell (a macOS session whose process
 * ended between the readings).
 */
export function shareOf(a: number | null, b: number | null, dtMs: number): number | null {
  if (a === null || b === null || !(dtMs > 0) || b < a) return null
  return Math.min(HELPER_USAGE_NUMBER_MAX, Math.round(((b - a) * 10) / dtMs))
}

/** The figures of one holder from its two reports. */
export function holderFigures(r1: HelperUsageReport, r2: HelperUsageReport): { own: UsageFigure; session: UsageFigure } {
  const dt = r2.at - r1.at
  return {
    own: { cpu: shareOf(r1.own.cpu_us, r2.own.cpu_us, dt), mem: r2.own.rss },
    session: { cpu: shareOf(r1.session.cpu_us, r2.session.cpu_us, dt), mem: r2.session.rss },
  }
}

function plus(a: number | null, b: number | null): number | null {
  if (b === null) return a
  return Math.min(HELPER_USAGE_NUMBER_MAX, (a ?? 0) + b)
}

function keyOf(link: UsageLink): string {
  return `${link.holder.session}\n${link.holder.started}`
}

export interface MachineUsageReaderOptions {
  /** The links open now (session-helper/connection.ts openHolderLinks). */
  links: () => Iterable<UsageLink>
  /** This computer's clock (ms). */
  now?: () => number
  log?: (line: string) => void
}

/** A reader of a machine's usage: `read(machine)` answers one read of it;
 *  reads of the same machine asked while one is under way share it. */
export function createMachineUsageReader(o: MachineUsageReaderOptions): { read: (machine: string) => Promise<MachineUsage> } {
  const now = o.now ?? (() => Date.now())
  const log = o.log ?? (() => { /* none */ })
  const inFlight = new Map<string, Promise<MachineUsage>>()
  /** The machines said to be slow, until a read of one is in time again. */
  const slow = new Set<string>()

  const once = async (machine: string): Promise<MachineUsage> => {
    // One link per holder: the oldest open one, a link that acked `usage`
    // before one that did not.
    const holders = new Map<string, UsageLink>()
    for (const link of o.links()) {
      if (link.isClosed || (link.machine ?? HELPER_HEALTH_THIS_COMPUTER) !== machine) continue
      const key = keyOf(link)
      const had = holders.get(key)
      if (!had || (!had.usage && link.usage)) holders.set(key, link)
    }
    const list = [...holders.values()]
    if (list.length === 0) return { machine, at: now(), helper: { cpu: null, mem: null }, sessions: [], unread: 0 }
    const asked = list.filter((l) => l.usage)
    const got = new Map<UsageLink, [HelperUsageReport, HelperUsageReport]>()
    const readOne = (l: UsageLink): Promise<HelperUsageReport | null> => {
      let p: Promise<{ reply: unknown; size: number }>
      try {
        p = l.readUsage()
      } catch (err) {
        p = Promise.reject(err)
      }
      return p.then((a) => readUsageReport(a.reply, a.size)).catch(() => null)
    }
    if (asked.length > 0) {
      const gaps = new Set<ReturnType<typeof setTimeout>>()
      let deadline: ReturnType<typeof setTimeout> | undefined
      let late = false
      // One chain per holder: its first read, its own gap, its second read. A
      // holder that answers both counts whatever the others do; one that does
      // not answer in time, or fails a read, is unread alone.
      const chain = async (l: UsageLink): Promise<void> => {
        const first = await readOne(l)
        if (late || !first) return
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => { gaps.delete(t); resolve() }, USAGE_READ_GAP_MS)
          gaps.add(t)
        })
        if (late) return
        const second = await readOne(l)
        if (late || !second) return
        got.set(l, [first, second])
      }
      const both = Promise.all(asked.map(chain))
      const timedOut = new Promise<void>((resolve) => {
        deadline = setTimeout(() => { late = true; resolve() }, USAGE_READ_DEADLINE_MS)
      })
      await Promise.race([both, timedOut])
      if (deadline !== undefined) clearTimeout(deadline)
      for (const t of gaps) clearTimeout(t)
      gaps.clear()
      // Said once, when it begins.
      if (late && !slow.has(machine)) log(`[helper-usage] ${machine}: not every holder answered in time`)
      if (late) slow.add(machine)
      else slow.delete(machine)
      // Nothing that comes later is taken.
      late = true
    }
    let helper: UsageFigure = { cpu: null, mem: null }
    let unread = 0
    const sessions: MachineUsageSession[] = []
    for (const l of list) {
      const pair = got.get(l)
      if (!pair) {
        unread++
        sessions.push({ session: l.holder.session, cpu: null, mem: null })
        continue
      }
      const f = holderFigures(pair[0], pair[1])
      helper = { cpu: plus(helper.cpu, f.own.cpu), mem: plus(helper.mem, f.own.mem) }
      sessions.push({ session: l.holder.session, cpu: f.session.cpu, mem: f.session.mem })
    }
    return { machine, at: now(), helper, sessions, unread }
  }

  return {
    read: (machine: string) => {
      const had = inFlight.get(machine)
      if (had) return had
      const p = once(machine).finally(() => { inFlight.delete(machine) })
      inFlight.set(machine, p)
      return p
    },
  }
}
