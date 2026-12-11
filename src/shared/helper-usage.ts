/**
 * 2.1.3-beta.36 (lane SVB, the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): the usage read. The holder's side is in Rust
 * (helper/src/usage.rs, protocol in docs/remote/helper-protocol.md section
 * 15, "The usage read"); main asks it only when the user opens a machine's
 * usage in the Services overlay (src/main/helper-usage.ts). This file holds
 * the shapes and bounds only.
 *
 * A holder from helper 0.4.0 offers the capability `usage` last in its
 * hello. A connection that acked it sends `usage.read` `{t, id}` and is
 * answered with one `usage.report`. A holder from before 0.4.0 does not
 * offer it, and answers the read with `unknown-type` and a close: it is
 * never sent one. The two messages are frozen with the capability: a new
 * field needs a new capability, never an optional field on this report.
 *
 * Every value is a number: no name, path or command line of any process.
 */

/** The capability, the read and the report. */
export const HELPER_USAGE_CAP = 'usage'
export const HELPER_USAGE_READ = 'usage.read'
export const HELPER_USAGE_REPORT = 'usage.report'

/** The first helper version that offers the capability. */
export const HELPER_USAGE_FIRST_VERSION = '0.4.0'

/** The largest number: what a JavaScript number holds exactly. */
export const HELPER_USAGE_NUMBER_MAX = 9_007_199_254_740_991

/** The most processes the session's figures cover. */
export const HELPER_USAGE_PROCS_MAX = 256

/** The most bytes a report may be, as compact JSON. */
export const HELPER_USAGE_REPORT_MAX_BYTES = 512

/** The report's fields, in the order the holder writes them, and those of its two parts. */
export const HELPER_USAGE_FIELDS = ['t', 're', 'at', 'own', 'session'] as const
export const HELPER_USAGE_OWN_FIELDS = ['cpu_us', 'rss'] as const
export const HELPER_USAGE_SESSION_FIELDS = ['cpu_us', 'rss', 'procs'] as const

/**
 * One report, version 1 of the shape (helper 0.4.0):
 *
 *   {"t":"usage.report","re":2,"at":61250,"own":{"cpu_us":1250000,"rss":4329472},"session":{"cpu_us":84600000,"rss":512753664,"procs":3}}
 *
 * Every field is always present. A figure is `null` where the holder's
 * system did not give it, never a zero; the session's three are `null`
 * before a launch and while the holder could not read the session.
 */
export interface HelperUsageReport {
  t: 'usage.report'
  /** The read's id. */
  re: number
  /** The holder's steady clock, in ms from when it began serving: two
   *  reads' `at` give the time between them on the holder's own clock. */
  at: number
  /** The holder process: its CPU time so far (user and system, in
   *  microseconds) and its resident memory now (bytes). */
  own: { cpu_us: number | null; rss: number | null }
  /** The session's process tree: its CPU time so far, its resident memory
   *  now, and how many processes those cover (at most HELPER_USAGE_PROCS_MAX). */
  session: { cpu_us: number | null; rss: number | null; procs: number | null }
}
