/**
 * 2.1.3-beta.32 (plan v3.3 lane L17, planning #552): the helper's status
 * report. Step L17.1 builds the holder's side in Rust (helper/src/health.rs,
 * protocol in docs/remote/helper-protocol.md section 15, "The holder's
 * report"); step L17.2 asks each machine's holders and shows the answers in
 * the Services overlay. This file holds the shapes and bounds only.
 *
 * A holder from helper 0.3.0 offers the capability `health` last in its
 * hello. A connection that acked it sends `health.read` `{t, id}` and is
 * answered with one `health.report`. A holder from before 0.3.0 does not
 * offer it, and answers the read with `unknown-type` and a close: no report.
 * The two messages are frozen with the capability: a new field needs a new
 * capability, never an optional field on this report.
 *
 * Every figure is a number the holder measured of itself (one holder
 * process, one session): no name, path or text from the machine.
 */

/** The capability, the read and the report. */
export const HELPER_STATUS_CAP = 'health'
export const HELPER_STATUS_READ = 'health.read'
export const HELPER_STATUS_REPORT = 'health.report'

/** The first helper version that offers the capability. */
export const HELPER_STATUS_FIRST_VERSION = '0.3.0'

/** The most samples a report's history holds, oldest first: the last half hour. */
export const HELPER_STATUS_HISTORY_MAX = 30

/** How often the holder takes a sample, in the build the installer ships. */
export const HELPER_STATUS_SAMPLE_SECONDS = 60

/** The largest `cpu`: hundredths of a percent of one core, 100 cores' worth. */
export const HELPER_STATUS_CPU_MAX = 1_000_000

/** The largest of every other number: what a JavaScript number holds exactly. */
export const HELPER_STATUS_NUMBER_MAX = 9_007_199_254_740_991

/** The longest `version`, in characters. */
export const HELPER_STATUS_VERSION_MAX = 64

/** The most bytes a report may be, as compact JSON. */
export const HELPER_STATUS_REPORT_MAX_BYTES = 4096

/**
 * One report, version 1 of the shape (helper 0.3.0):
 *
 *   {"t":"health.report","re":2,"version":"0.3.0","up":185,"started":1765190000000,"held":1,"cpu":7,"mem":4329472,"errors":1,"history":{"cpu":[12,null,7],"mem":[4321280,null,4325376]}}
 *
 * Every field is always present. `cpu` and `mem` are `null` where the
 * holder's system did not give them, never a zero.
 */
export interface HelperStatusReport {
  t: 'health.report'
  /** The read's id. */
  re: number
  /** The helper's version, at most `HELPER_STATUS_VERSION_MAX` characters. */
  version: string
  /** Whole seconds from `started` to now by the holder's own wall clock, so a
   *  time the machine slept is counted; 0 if that clock was set back before
   *  `started`. Shown as it is: never work an uptime out from `started` and
   *  this computer's clock, which can differ from the machine's. */
  up: number
  /** When the holder started, milliseconds since 1970 (UTC): its record's `started`. */
  started: number
  /** 1 while it holds a launched session that is not ending, else 0. */
  held: 0 | 1
  /** The share of one core over its last sample window, in hundredths of a
   *  percent (100 is 1 %), 0 to `HELPER_STATUS_CPU_MAX`. */
  cpu: number | null
  /** Its resident memory now, in bytes. */
  mem: number | null
  /** The `error` messages it sent on any connection since it started. A read
   *  never changes it, so the same count comes to every reader: show the
   *  change from the last report read of the same holder (its record's
   *  session and `started`); a count lower than that one is another holder. */
  errors: number
  history: HelperStatusHistory
}

/** One entry per sample in each, the same length, oldest first, at most
 *  `HELPER_STATUS_HISTORY_MAX`; `null` for a sample the system did not give. */
export interface HelperStatusHistory {
  cpu: Array<number | null>
  mem: Array<number | null>
}

/** The report's fields and its history's, in the order the holder writes
 *  them: a reader takes these and no others. */
export const HELPER_STATUS_FIELDS = Object.freeze(['t', 're', 'version', 'up', 'started', 'held', 'cpu', 'mem', 'errors', 'history'] as const)
export const HELPER_STATUS_HISTORY_FIELDS = Object.freeze(['cpu', 'mem'] as const)

/** True where two sets of names are the same, else false. */
type SameNames<A, B> = [Exclude<A, B>, Exclude<B, A>] extends [never, never] ? true : false
// Compile time: each list names every field of its interface and no other,
// so a field renamed on one side fails the typecheck.
const fieldListsMatch: SameNames<keyof HelperStatusReport, (typeof HELPER_STATUS_FIELDS)[number]> extends true
  ? SameNames<keyof HelperStatusHistory, (typeof HELPER_STATUS_HISTORY_FIELDS)[number]> : false = true
void fieldListsMatch
