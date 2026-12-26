import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  HELPER_STATUS_CAP,
  HELPER_STATUS_CPU_MAX,
  HELPER_STATUS_FIELDS,
  HELPER_STATUS_FIRST_VERSION,
  HELPER_STATUS_HISTORY_FIELDS,
  HELPER_STATUS_HISTORY_MAX,
  HELPER_STATUS_NUMBER_MAX,
  HELPER_STATUS_READ,
  HELPER_STATUS_REPORT,
  HELPER_STATUS_REPORT_MAX_BYTES,
  HELPER_STATUS_SAMPLE_SECONDS,
  HELPER_STATUS_VERSION_MAX,
  type HelperStatusReport,
} from '../../../src/shared/helper-status'

/**
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.1): the holder's
 * report (helper/src/health.rs, capability `health`) and the app's contract
 * (src/shared/helper-status.ts), which step L17.2 reads by. The Rust side is
 * read here as text, so a field, a name or a bound changed on one side only
 * is red in the app's own tests, not first on a machine. The Rust tests
 * themselves run in the Helper jobs.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
const RS = read('helper/src/health.rs')
/** The module's own code, its tests left out. */
const CODE = RS.slice(0, RS.indexOf('#[cfg(test)]\nmod tests'))
const SERVE = read('helper/src/serve.rs')
const CARGO = read('helper/Cargo.toml')
const SHARED = read('src/shared/helper-status.ts')
/** The contract file's comments as running text: line breaks and stars gone. */
const SHARED_TEXT = SHARED.replace(/\s*\n\s*\*?\s*/g, ' ')
const LIVE = read('helper/tests/health.rs')
const DOC = read('docs/remote/helper-protocol.md').replace(/\s+/g, ' ')

/** The strings of a `pub const NAME: [&str; n] = [...];` list. */
function strList(name: string): string[] {
  const m = new RegExp(`pub const ${name}: \\[&str; (\\d+)\\] = \\[([^\\]]*)\\];`).exec(CODE)
  if (!m) throw new Error(`${name} is not in health.rs`)
  const items = [...m[2].matchAll(/"([^"]*)"/g)].map((x) => x[1])
  expect(items.length, name).toBe(Number(m[1]))
  return items
}

/** A `pub const NAME: &str = "...";`. */
function str(name: string): string {
  const m = new RegExp(`pub const ${name}: &str = "([^"]*)";`).exec(CODE)
  if (!m) throw new Error(`${name} is not in health.rs`)
  return m[1]
}

/** A `pub const NAME: <type> = <number>;`, its underscores dropped. */
function num(name: string): number {
  const m = new RegExp(`pub const ${name}: \\w+ = ([0-9_]+);`).exec(CODE)
  if (!m) throw new Error(`${name} is not in health.rs`)
  return Number(m[1].replace(/_/g, ''))
}

/** A `pub const NAME: Duration = Duration::from_secs(n);`, in seconds. */
function seconds(name: string): number {
  const m = new RegExp(`pub const ${name}: Duration = Duration::from_secs\\((\\d+)\\);`).exec(CODE)
  if (!m) throw new Error(`${name} is not in health.rs`)
  return Number(m[1])
}

/** The report the helper's own test pins as its exact bytes. */
function pinned(): string {
  const at = RS.indexOf('r#"{"t":"health.report","re":2,')
  expect(at).toBeGreaterThan(0)
  return RS.slice(at + 3, RS.indexOf('"#', at))
}

/** A helper version's three numbers. */
const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number)

describe('the holder\'s report and the app\'s contract name the same things', () => {
  it('the capability, the read and the report', () => {
    expect(CODE.length).toBeGreaterThan(1000)
    expect(str('CAP')).toBe(HELPER_STATUS_CAP)
    expect(str('READ')).toBe(HELPER_STATUS_READ)
    expect(str('REPORT')).toBe(HELPER_STATUS_REPORT)
    // A holder offers it on every system, last until `usage` (helper 0.4.0)
    // came after it, then `limits` (helper 0.5.0), `hook-http` and `reading`
    // (0.6.0), and `conversation` (0.7.0), then `usual-end` (2.1.3-beta.44).
    expect(SERVE).toContain('pub const HEALTH_CAP: &str = health::CAP;')
    const lists = [...SERVE.matchAll(/^pub const HOLDER_CAPS: \[&str; \d+\] = \[([^\]]*)\];$/gm)]
    // One list for every system since helper 0.5.0 (the system's own
    // capability sits at index 10), not one per system.
    expect(lists.length).toBe(1)
    for (const l of lists) expect(l[1].endsWith('INBOX_CAP, HEALTH_CAP, USAGE_CAP, LIMITS_CAP, HOOK_HTTP_CAP, READING_CAP, CONVERSATION_CAP, USUAL_END_CAP')).toBe(true)
  })

  it('the report\'s fields and its history\'s, in the order the holder writes them', () => {
    expect(strList('REPORT_FIELDS')).toEqual([...HELPER_STATUS_FIELDS])
    expect(strList('HISTORY_FIELDS')).toEqual([...HELPER_STATUS_HISTORY_FIELDS])
  })

  it('the bounds', () => {
    expect(num('HISTORY')).toBe(HELPER_STATUS_HISTORY_MAX)
    expect(num('MAX_CPU')).toBe(HELPER_STATUS_CPU_MAX)
    expect(num('MAX_NUMBER')).toBe(HELPER_STATUS_NUMBER_MAX)
    expect(HELPER_STATUS_NUMBER_MAX).toBe(Number.MAX_SAFE_INTEGER)
    expect(num('MAX_VERSION_CHARS')).toBe(HELPER_STATUS_VERSION_MAX)
    expect(num('MAX_REPORT_BYTES')).toBe(HELPER_STATUS_REPORT_MAX_BYTES)
    expect(seconds('SAMPLE_EVERY_RELEASE')).toBe(HELPER_STATUS_SAMPLE_SECONDS)
    expect(CODE).toContain('pub const SAMPLE_EVERY: Duration = if cfg!(debug_assertions) { SAMPLE_EVERY_TEST } else { SAMPLE_EVERY_RELEASE };')
  })

  it('the helper that offers it is 0.3.0 or later', () => {
    const version = /^version = "([^"]+)"/m.exec(CARGO)![1]
    const [a, b, c] = parts(version)
    const [x, y, z] = parts(HELPER_STATUS_FIRST_VERSION)
    expect(a * 1e6 + b * 1e3 + c).toBeGreaterThanOrEqual(x * 1e6 + y * 1e3 + z)
  })

  it('the report the helper\'s own test pins reads by the contract: known fields in order, each within its bound', () => {
    const line = pinned()
    const r = JSON.parse(line) as HelperStatusReport
    expect(Object.keys(r)).toEqual([...HELPER_STATUS_FIELDS])
    expect(Object.keys(r.history)).toEqual([...HELPER_STATUS_HISTORY_FIELDS])
    expect(r.t).toBe(HELPER_STATUS_REPORT)
    expect([0, 1]).toContain(r.held)
    expect(r.version.length).toBeLessThanOrEqual(HELPER_STATUS_VERSION_MAX)
    for (const n of [r.re, r.up, r.started, r.errors, r.mem]) expect(Number.isSafeInteger(n) && (n as number) >= 0).toBe(true)
    expect(r.cpu === null || (r.cpu >= 0 && r.cpu <= HELPER_STATUS_CPU_MAX)).toBe(true)
    expect(r.history.cpu.length).toBe(r.history.mem.length)
    expect(r.history.cpu.length).toBeLessThanOrEqual(HELPER_STATUS_HISTORY_MAX)
    expect(r.history.cpu).toContain(null)
    expect(new TextEncoder().encode(line).length).toBeLessThan(HELPER_STATUS_REPORT_MAX_BYTES)
    // The same line in the contract's own words and in the protocol.
    expect(SHARED).toContain(` *   ${line}\n`)
    expect(DOC).toContain(line)
  })

  it('the protocol names each field, the read\'s row and the bounds the helper keeps', () => {
    expect(DOC).toContain('**The holder\'s report (capability `health`, from helper 0.3.0,')
    expect(DOC).toContain(`| \`health.read\` | \`health.report\` \`{${HELPER_STATUS_FIELDS.slice(1).join(', ')}}\` |`)
    expect(DOC).toContain('| `t`, `re` |')
    for (const f of HELPER_STATUS_FIELDS.slice(2)) expect(DOC).toContain(`| \`${f}\` |`)
    expect(DOC).toContain(`at most ${HELPER_STATUS_HISTORY_MAX} (the last half hour)`)
    expect(DOC).toContain(`at most ${HELPER_STATUS_CPU_MAX.toLocaleString('en-US')} (100 cores' worth`)
    expect(DOC).toContain(`at most ${HELPER_STATUS_VERSION_MAX} characters`)
    expect(DOC).toContain(`The whole report is at most ${HELPER_STATUS_REPORT_MAX_BYTES} bytes as compact JSON; the largest possible is 1,019 bytes.`)
    expect(RS).toContain('assert_eq!(text.len(), 1019, "the largest report");')
    expect(DOC).toContain('loses that connection and reads it as no report')
  })

  it('a read changes nothing: the count of errors is read, never taken, and says so in each place', () => {
    expect(CODE).toContain('let errors = self.errors.load(Ordering::SeqCst);')
    expect(CODE).not.toMatch(/errors\.(swap|store|fetch_sub|compare_exchange)/)
    expect(RS).toContain('fn the_count_of_errors_is_since_the_holder_started_and_a_read_does_not_change_it()')
    expect(DOC).toContain('since it started, whatever their code')
    expect(DOC).toContain('A read does not change it: any number of readers see the same count.')
    expect(DOC).toContain('(no offset, attach, size, away clock, record or count of errors)')
    expect(DOC).not.toContain('Each report starts the count again from 0')
    expect(SHARED_TEXT).toContain('on any connection since it started. A read never changes it')
    expect(SHARED_TEXT).not.toContain('since its last report')
  })

  it('the uptime is the wall clock\'s seconds from the start, so a sleep is counted, and says so in each place', () => {
    expect(CODE).toContain('up: now_ms.saturating_sub(self.started_ms) / 1000,')
    expect(CODE).toContain('crate::store::now_ms()')
    expect(CODE).not.toMatch(/up: now\.saturating_duration_since/)
    expect(RS).toContain('fn the_uptime_is_the_wall_clocks_seconds_from_the_start_and_counts_a_sleep()')
    expect(DOC).toContain('whole seconds from `started` to now, by the holder\'s own wall clock, so a time the machine slept is counted')
    expect(DOC).not.toContain('by the monotonic clock |')
    expect(SHARED_TEXT).toContain('Whole seconds from `started` to now by the holder\'s own wall clock, so a time the machine slept is counted')
    expect(SHARED_TEXT).not.toContain('by its monotonic clock')
  })

  it('the protocol freezes the two messages with the capability and says `inbox` was last until `health`', () => {
    expect(DOC).toContain('The `health` capability (helper 0.3.0, 2.1.3-beta.32) is new and only offered, last: a connection from before it acks none and never asks.')
    expect(DOC).toContain('`health.read` and `health.report` are frozen with it, field for field and in order (the report\'s table, below); a new field needs a new capability.')
    expect(DOC).toContain('(2.1.3-beta.31) is new and only offered, last until `health` (helper 0.3.0): a connection')
    expect(DOC).toContain('which offers `inbox`, last in the hello until helper 0.3.0\'s `health`,')
    expect(SHARED_TEXT).toContain('a new field needs a new capability, never an optional field on this report')
  })

  it('the live test asks on every runner and prints one report to the job\'s log', () => {
    expect(LIVE).toContain('fn a_holder_reports_its_own_figures_within_their_bounds_and_its_uptime_grows()')
    expect(LIVE).toContain('fn only_a_connection_that_acked_health_may_ask_and_a_bad_read_is_refused_and_counted()')
    expect(LIVE).toContain('"L17 health report on {} {} ({}): {}"')
    expect(LIVE).toContain('assert!(up2 > up1, "the uptime did not grow: {up1} then {up2}");')
    // It asks again, within a deadline, until the history has grown, rather
    // than require what a busy runner may not have taken in a fixed sleep.
    expect(LIVE).toContain('while !grown(&second) && Instant::now() < deadline {')
    // A read does not take the count, and a second reader sees it too.
    expect(LIVE).toContain('assert_eq!(num(&fourth, "errors"), Some(1), "a read changed the count: {}", fourth.to_json());')
    expect(LIVE).toContain('"the other reader\'s read took the count: {}"')
  })
})
