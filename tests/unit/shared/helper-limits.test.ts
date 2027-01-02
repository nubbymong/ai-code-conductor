// The limits read's contract on this computer's side (2.1.3-beta.42, PARI42 PR 8;
// docs/remote/helper-protocol.md section 15, "The limits read"): the helper's
// report is read strictly, so a shape that differs, a bound passed or a figure
// outside 0 to 100 gives nothing at all, and the names the app uses are the
// helper's own. The vectors are helper/fixtures/local.json limits_read, the
// ones the helper's tests read.
import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  HELPER_LIMITS_CAP, HELPER_LIMITS_FIELD_KEY, HELPER_LIMITS_MAX, HELPER_LIMITS_PATH_BYTES, HELPER_LIMITS_READ, HELPER_LIMITS_REPORT,
  HELPER_LIMITS_REPORT_MAX_BYTES, HELPER_LIMITS_TEXT_BYTES, HELPER_SIGN_IN_METHOD_KEY, readLimitsObject, readLimitsReport,
} from '../../../src/shared/helper-limits'
import { machineCopyReading } from '../../../src/main/usage/machine-copy'

const ROOT = path.resolve(__dirname, '../../..')
const VECTORS = JSON.parse(fs.readFileSync(path.join(ROOT, 'helper/fixtures/local.json'), 'utf8')).limits_read as {
  cap: string; read: string; report: string; field_key: string; sign_in_key: string
  bounds: { limits: number; text_bytes: number; report_bytes: number }
  reports: Array<{ name: string; report: string }>
}
const RUST = fs.readFileSync(path.join(ROOT, 'helper/src/limits.rs'), 'utf8')
const CLAIMS = fs.readFileSync(path.join(ROOT, 'helper/src/claims.rs'), 'utf8')

const UUID = '00000000-0000-4000-8000-000000000001'
const limit = (over: Record<string, unknown> = {}) => ({ group: 'weekly', kind: 'weekly_scoped', percent: 40.5, resetsAt: '2026-12-28T09:00:00Z', severity: 'normal', model: 'Model Name', ...over })
const extra = (over: Record<string, unknown> = {}) => ({ is_enabled: true, utilization: 12, used_credits: 120, monthly_limit: 1000, decimal_places: 2, currency: 'USD', ...over })
const copy = (over: Record<string, unknown> = {}) => ({ at: 1766368200000, accountUuid: UUID, limits: [limit()], extra: extra(), ...over })
const report = (over: Record<string, unknown> = {}) => ({ t: 'limits.report', re: 2, now: 1766368800000, copy: copy(), account: { uuid: UUID, email: 'a@example.com' }, ...over })
const read = (m: unknown) => readLimitsReport(m, Buffer.byteLength(JSON.stringify(m), 'utf8'))

describe('the limits read and the app\'s contract name the same things', () => {
  it('the capability, the read, the report, the two field names and the bounds', () => {
    const str = (src: string, name: string) => new RegExp(`const ${name}: &str = "([^"]+)";`).exec(src)?.[1]
    expect([str(RUST, 'CAP'), str(RUST, 'READ'), str(RUST, 'REPORT'), str(RUST, 'FIELD_KEY'), str(CLAIMS, 'SIGN_IN_METHOD_KEY')])
      .toEqual([HELPER_LIMITS_CAP, HELPER_LIMITS_READ, HELPER_LIMITS_REPORT, HELPER_LIMITS_FIELD_KEY, HELPER_SIGN_IN_METHOD_KEY])
    expect([VECTORS.cap, VECTORS.read, VECTORS.report, VECTORS.field_key, VECTORS.sign_in_key])
      .toEqual([HELPER_LIMITS_CAP, HELPER_LIMITS_READ, HELPER_LIMITS_REPORT, HELPER_LIMITS_FIELD_KEY, HELPER_SIGN_IN_METHOD_KEY])
    expect([VECTORS.bounds.limits, VECTORS.bounds.text_bytes, VECTORS.bounds.report_bytes]).toEqual([HELPER_LIMITS_MAX, HELPER_LIMITS_TEXT_BYTES, HELPER_LIMITS_REPORT_MAX_BYTES])
    expect(RUST).toContain(`pub const MAX_PATH_BYTES: usize = ${HELPER_LIMITS_PATH_BYTES};`)
  })
})

describe('the report is read strictly', () => {
  it('every report of the vectors reads, with its own values', () => {
    expect(VECTORS.reports.length).toBeGreaterThanOrEqual(8)
    for (const v of VECTORS.reports) {
      const m = JSON.parse(v.report) as Record<string, unknown>
      const got = readLimitsReport(m, Buffer.byteLength(v.report, 'utf8'))
      expect(got, v.name).not.toBeNull()
      expect({ now: got!.now, copy: got!.copy, account: got!.account }, v.name).toEqual({ now: m.now, copy: m.copy, account: m.account })
    }
  })
  it('a whole report reads, and one with no copy or no account reads as that', () => {
    expect(read(report())).toEqual({ now: 1766368800000, copy: copy(), account: { uuid: UUID, email: 'a@example.com' } })
    expect(read(report({ copy: null }))?.copy).toBeNull()
    expect(read(report({ account: null }))?.account).toBeNull()
  })
  const BAD: Array<[string, unknown]> = [
    ['an extra member', { ...report(), note: 'x' }],
    ['a missing member', (() => { const { account: _a, ...rest } = report(); return rest })()],
    ['another type', report({ t: 'usage.report' })],
    ['a time that is no whole number', report({ now: 1.5 })],
    ['a figure over 100', report({ copy: copy({ limits: [limit({ percent: 101 })] }) })],
    ['a figure under 0', report({ copy: copy({ limits: [limit({ percent: -1 })] }) })],
    ['a figure that is a text', report({ copy: copy({ limits: [limit({ percent: '40' })] }) })],
    ['a text over 128 bytes', report({ copy: copy({ limits: [limit({ model: 'x'.repeat(129) })] }) })],
    ['a text with a control character', report({ copy: copy({ limits: [limit({ model: 'a\u0007b' })] }) })],
    ['more than 16 limits', report({ copy: copy({ limits: Array.from({ length: 17 }, () => limit()) }) })],
    ['a limit with a member of its own', report({ copy: copy({ limits: [{ ...limit(), extra: 1 }] }) })],
    ['extra usage with a member of its own', report({ copy: copy({ extra: extra({ balance: 1 }) }) })],
    ['decimal places that are no whole number', report({ copy: copy({ extra: extra({ decimal_places: 1.5 }) }) })],
    ['more decimal places than any currency has', report({ copy: copy({ extra: extra({ decimal_places: 9 }) }) })],
    ['a currency that is no three letters', report({ copy: copy({ extra: extra({ currency: 'US$' }) }) })],
    ['a currency of another length', report({ copy: copy({ extra: extra({ currency: 'DOLLARS' }) }) })],
    ['an account with a member of its own', report({ account: { uuid: UUID, email: 'a@example.com', name: 'x' } })],
    ['an account with one name only', report({ account: { uuid: UUID } })],
    ['not an object', 'limits.report'],
  ]
  it.each(BAD)('%s reads as nothing', (_name, m) => {
    expect(read(m)).toBeNull()
  })
  it('a report over 8 KiB reads as nothing', () => {
    expect(readLimitsReport(report(), HELPER_LIMITS_REPORT_MAX_BYTES + 1)).toBeNull()
  })
})

// PARI42 PR 8, review: the amounts are in the currency's own units, so the copy says them as the file does.
describe('the amounts of the extra usage, read by the units the file says', () => {
  const AT = 1766368800000
  const credits = (over: Record<string, unknown>) => {
    const got = read(report({ copy: copy({ extra: extra(over) }) }))
    expect(got).not.toBeNull()
    return machineCopyReading(got!, AT)?.credits
  }
  it('a currency with no decimals is not divided', () => {
    expect(credits({ used_credits: 1200, monthly_limit: 5000, decimal_places: 0, currency: 'JPY' })).toMatchObject({ currency: 'JPY', used: 1200, limit: 5000 })
  })
  it('a file that says neither reads as two decimals of dollars', () => {
    expect(credits({ used_credits: 1200, monthly_limit: 5000, decimal_places: null, currency: null })).toMatchObject({ currency: 'USD', used: 12, limit: 50 })
  })
})

describe('the field mode\'s object (an older holder), read the same way', () => {
  it('the same object without t and re reads; with them, or over the bound, or not JSON, it reads as nothing', () => {
    const { t: _t, re: _re, ...body } = report()
    expect(readLimitsObject(JSON.stringify(body))).toEqual(read(report()))
    expect(readLimitsObject(JSON.stringify(report()))).toBeNull()
    expect(readLimitsObject(`${JSON.stringify(body)}${' '.repeat(HELPER_LIMITS_REPORT_MAX_BYTES)}`)).toBeNull()
    expect(readLimitsObject('{"now":1')).toBeNull()
  })
})
