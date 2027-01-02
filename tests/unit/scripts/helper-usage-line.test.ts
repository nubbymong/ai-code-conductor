import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  HELPER_USAGE_CAP,
  HELPER_USAGE_FIELDS,
  HELPER_USAGE_FIRST_VERSION,
  HELPER_USAGE_NUMBER_MAX,
  HELPER_USAGE_OWN_FIELDS,
  HELPER_USAGE_PROCS_MAX,
  HELPER_USAGE_READ,
  HELPER_USAGE_REPORT,
  HELPER_USAGE_REPORT_MAX_BYTES,
  HELPER_USAGE_SESSION_FIELDS,
  type HelperUsageReport,
} from '../../../src/shared/helper-usage'

/**
 * 2.1.3-beta.36 (lane SVB): the usage read (helper/src/usage.rs, capability
 * `usage`, helper 0.4.0) and the app's contract (src/shared/helper-usage.ts),
 * which src/main/helper-usage.ts reads by. The Rust side is read here as
 * text, so a field, a name or a bound changed on one side only is red in the
 * app's own tests, not first on a machine. The Rust tests themselves run in
 * the Helper jobs; the shared fixtures (helper/fixtures/limits.json and
 * frames.json) are read by both.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
const RS = read('helper/src/usage.rs')
/** The module's own code, its tests left out. */
const CODE = RS.slice(0, RS.indexOf('#[cfg(test)]\nmod tests'))
const SERVE = read('helper/src/serve.rs')
const CARGO = read('helper/Cargo.toml')
const SHARED = read('src/shared/helper-usage.ts')
const LIVE = read('helper/tests/usage.rs')
const DOC = read('docs/remote/helper-protocol.md').replace(/\s+/g, ' ')
const LIMITS = JSON.parse(read('helper/fixtures/limits.json')) as { usage: Record<string, string | number> }
const FRAMES = JSON.parse(read('helper/fixtures/frames.json')) as { valid: Array<{ flow: string; payload_text?: string; hex: string }> }

function strList(name: string): string[] {
  const m = new RegExp(`pub const ${name}: \\[&str; (\\d+)\\] = \\[([^\\]]*)\\];`).exec(CODE)
  if (!m) throw new Error(`${name} is not in usage.rs`)
  const items = [...m[2].matchAll(/"([^"]*)"/g)].map((x) => x[1])
  expect(items.length, name).toBe(Number(m[1]))
  return items
}
function str(name: string): string {
  const m = new RegExp(`pub const ${name}: &str = "([^"]*)";`).exec(CODE)
  if (!m) throw new Error(`${name} is not in usage.rs`)
  return m[1]
}
function num(name: string): number {
  const m = new RegExp(`pub const ${name}: \\w+ = ([0-9_]+);`).exec(CODE)
  if (!m) throw new Error(`${name} is not in usage.rs`)
  return Number(m[1].replace(/_/g, ''))
}
/** The report the helper's own test pins. */
function pinned(): string {
  const m = /fn a_report_is_the_documented_bytes\(\) \{[\s\S]*?r#"(\{"t":"usage\.report","re":2,.*?)"#/.exec(RS)
  if (!m) throw new Error('the pinned report is not in usage.rs')
  return m[1]
}
const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number)

describe('the usage read and the app\'s contract name the same things', () => {
  it('the capability, the read and the report, offered before limits on every system', () => {
    expect(str('CAP')).toBe(HELPER_USAGE_CAP)
    expect(str('READ')).toBe(HELPER_USAGE_READ)
    expect(str('REPORT')).toBe(HELPER_USAGE_REPORT)
    expect(SERVE).toContain('pub const USAGE_CAP: &str = usage::CAP;')
    const lists = [...SERVE.matchAll(/^pub const HOLDER_CAPS: \[&str; \d+\] = \[([^\]]*)\];$/gm)]
    // One list for every system since helper 0.5.0 (the system's own
    // capability sits at index 10), not one per system.
    expect(lists.length).toBe(1)
    for (const l of lists) expect(l[1].endsWith('HEALTH_CAP, USAGE_CAP, LIMITS_CAP, HOOK_HTTP_CAP, READING_CAP, CONVERSATION_CAP, USUAL_END_CAP')).toBe(true)
  })

  it('the report\'s fields and its parts\', in the order the holder writes them', () => {
    expect(strList('REPORT_FIELDS')).toEqual([...HELPER_USAGE_FIELDS])
    expect(strList('OWN_FIELDS')).toEqual([...HELPER_USAGE_OWN_FIELDS])
    expect(strList('SESSION_FIELDS')).toEqual([...HELPER_USAGE_SESSION_FIELDS])
  })

  it('the bounds, in the code, the contract and the shared fixtures', () => {
    expect(num('MAX_NUMBER')).toBe(HELPER_USAGE_NUMBER_MAX)
    expect(HELPER_USAGE_NUMBER_MAX).toBe(Number.MAX_SAFE_INTEGER)
    expect(num('MAX_PROCS')).toBe(HELPER_USAGE_PROCS_MAX)
    expect(num('MAX_REPORT_BYTES')).toBe(HELPER_USAGE_REPORT_MAX_BYTES)
    expect(LIMITS.usage).toEqual({
      cap: HELPER_USAGE_CAP,
      read: HELPER_USAGE_READ,
      report: HELPER_USAGE_REPORT,
      first_version: HELPER_USAGE_FIRST_VERSION,
      report_bytes: HELPER_USAGE_REPORT_MAX_BYTES,
      largest_report_bytes: 194,
      number_max: HELPER_USAGE_NUMBER_MAX,
      procs_max: HELPER_USAGE_PROCS_MAX,
      walk_max: num('MAX_WALK'),
    })
    expect(RS).toContain('assert_eq!(text.len(), 194, "the largest report");')
  })

  it('the helper that offers it is 0.4.0 or later', () => {
    const version = /^version = "([^"]+)"/m.exec(CARGO)![1]
    const [a, b, c] = parts(version)
    const [x, y, z] = parts(HELPER_USAGE_FIRST_VERSION)
    expect(a * 1e6 + b * 1e3 + c).toBeGreaterThanOrEqual(x * 1e6 + y * 1e3 + z)
  })

  it('the report the helper\'s own test pins reads by the contract, and is in the contract, the protocol and the frames fixture', () => {
    const line = pinned()
    const r = JSON.parse(line) as HelperUsageReport
    expect(Object.keys(r)).toEqual([...HELPER_USAGE_FIELDS])
    expect(Object.keys(r.own)).toEqual([...HELPER_USAGE_OWN_FIELDS])
    expect(Object.keys(r.session)).toEqual([...HELPER_USAGE_SESSION_FIELDS])
    expect(r.t).toBe(HELPER_USAGE_REPORT)
    expect(r.session.procs).toBeLessThanOrEqual(HELPER_USAGE_PROCS_MAX)
    expect(new TextEncoder().encode(line).length).toBeLessThan(HELPER_USAGE_REPORT_MAX_BYTES)
    expect(SHARED).toContain(` *   ${line}\n`)
    expect(DOC).toContain(line)
    const texts = FRAMES.valid.map((v) => v.payload_text)
    expect(texts).toContain(line)
    expect(texts).toContain('{"t":"usage.read","id":2}')
    // The report with every figure missing: nulls, never zeros.
    expect(texts).toContain('{"t":"usage.report","re":4,"at":61650,"own":{"cpu_us":null,"rss":null},"session":{"cpu_us":null,"rss":null,"procs":null}}')
  })

  it('the protocol names each field, the read\'s row, the bounds and the limits', () => {
    expect(DOC).toContain('**The usage read (capability `usage`, from helper 0.4.0,')
    expect(DOC).toContain('| `usage.read` | `usage.report` `{re, at, own, session}` |')
    for (const f of ['`at`', '`own`', '`session`']) expect(DOC).toContain(`| ${f} |`)
    expect(DOC).toContain(`The whole report is at most ${HELPER_USAGE_REPORT_MAX_BYTES} bytes as compact JSON; the largest possible is 194 bytes.`)
    expect(DOC).toContain('a walk that reaches either bound gives `null` for the session, never the part read so far')
    expect(DOC).toContain('The Windows console host of a session is the holder\'s own child, outside the terminal\'s job, so it is in neither figure.')
    expect(DOC).toContain('The `usage` capability (helper 0.4.0, 2.1.3-beta.36) is new and only offered, last: a connection from before it acks none and never asks.')
    expect(DOC).toContain('A figure the system did not give is `null`, never a zero.')
  })

  it('the holder measures only to answer: no thread, timer or history in the read, and the terminal is only tried', () => {
    expect(CODE).not.toMatch(/thread::|spawn\(|Instant::now\(\)|sleep\(/)
    expect(SERVE).toContain('let report = self.usage_report(id);')
    expect(read('helper/src/holder.rs')).toContain('match self.pty.try_lock() {')
    // Numbers only: the walk reads no command line or name into a report.
    expect(CODE).not.toMatch(/cmdline|comm"|exe"|proc_pidpath|QueryFullProcessImageName/)
  })

  it('a Windows job member the holder cannot read makes the memory null, never the sum of the rest, and the protocol says so', () => {
    // A process that went (ERROR_INVALID_PARAMETER, or an ended one whose read failed) is no member;
    // any other refusal on a running one is a member that cannot be read.
    expect(CODE).toContain('let mut unreadable = false;')
    expect(CODE).toMatch(/if why == ERROR_INVALID_PARAMETER \{\s*continue;\s*\}\s*unreadable = true;\s*break;/)
    expect(CODE).toMatch(/if ended \{\s*continue;\s*\}\s*unreadable = true;\s*break;/)
    expect(CODE).toMatch(/if unreadable \{\s*None\s*\} else \{/)
    expect(DOC).toContain('so does a job with a process the holder cannot open or read while it runs (an elevated one, say), never the memory of the rest alone. A process that ended since the list was read is no member.')
  })

  it('the live test reads on every runner and prints one line to the job\'s log', () => {
    expect(LIVE).toContain('fn a_holder_reads_its_own_and_its_sessions_usage_only_when_asked()')
    expect(LIVE).toContain('fn only_a_connection_that_acked_usage_may_ask_and_a_bad_read_is_refused()')
    expect(LIVE).toContain('"SVB usage report on {} {} ({}): before the grandchild {}; after {}"')
    expect(LIVE).toContain('assert_eq!(procs2, procs1 + 1,')
    expect(LIVE).toContain('assert!(unasked.is_empty(), "a report came with no read: {unasked:?}");')
  })
})
