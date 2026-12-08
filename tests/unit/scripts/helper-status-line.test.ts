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
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.1, planning #552): the holder's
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
    // A holder offers it last, on every system.
    expect(SERVE).toContain('pub const HEALTH_CAP: &str = health::CAP;')
    const lists = [...SERVE.matchAll(/^pub const HOLDER_CAPS: \[&str; \d+\] = \[([^\]]*)\];$/gm)]
    expect(lists.length).toBe(3)
    for (const l of lists) expect(l[1].endsWith('INBOX_CAP, HEALTH_CAP')).toBe(true)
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

  it('the live test asks on every runner and prints one report to the job\'s log', () => {
    expect(LIVE).toContain('fn a_holder_reports_its_own_figures_within_their_bounds_and_its_uptime_grows()')
    expect(LIVE).toContain('fn only_a_connection_that_acked_health_may_ask_and_a_bad_read_is_refused_and_counted()')
    expect(LIVE).toContain('"L17 health report on {} {} ({}): {}"')
    expect(LIVE).toContain('assert!(up2 > up1, "the uptime did not grow: {up1} then {up2}");')
  })
})
