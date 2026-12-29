// PARI42 PR 8 (2.1.3-beta.42): what a Codex session on another machine says of its limits, lines and time, as the helper's
// session-file read posts it from 0.5.0 (`reports`, `lines`, `ms`), and how the app maps it (D12, D31, D32, D34): the newest report
// of each limit by its id through the reading the local tail makes, the account's credits, the edits' lines and the time. The
// machine's clock is not this computer's: the status carries the machine's own clock (`now`), and each report's age is that clock
// less the report's time, so an old report is old here too. A report with no usable time is of a time not known, never of now.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { CODEX_REMOTE_STATUS_KEEP, codexRemoteStatusLine } from '../../../../src/main/providers/codex/remote-status'
import { codexRemoteLaunch } from '../../../../src/main/providers/codex/remote-launch'
import { keepFields, KEEP_LIST_MAX } from '../../../../src/main/remote-helper/session-files'
import type { RemoteLaunchMachine } from '../../../../src/main/providers/types'

const NOW = Date.parse('2026-12-22T01:00:00.000Z')
/** The machine's clock, five hours behind this computer's. */
const HOST = NOW - 5 * 3_600_000
const iso = (t: number) => new Date(t).toISOString()
const RESET = Math.floor((NOW + 3_600_000) / 1000)
const WEEK = RESET + 86_400

const REPORTS = [
  { id: 'codex_other', name: 'A model', at: iso(HOST), primary: { used: 90, minutes: 300, resets: RESET }, path: '/home/dev/x' },
  { id: 'codex', plan: 'plus', at: iso(HOST - 600_000), primary: { used: 12, minutes: 300, resets: RESET }, secondary: { used: 40, minutes: 10080, resets: WEEK }, credits: { has: true, unlimited: false, balance: '12.50' } },
]
const status = (over: Record<string, unknown> = {}) => ({
  model: 'gpt-5.5',
  window: 200000,
  tokens: { input: 10, total: 12 },
  limits: { id: 'codex_other', primary: { used: 90, minutes: 300, resets: RESET } },
  at: iso(HOST),
  now: HOST,
  reports: REPORTS,
  lines: { added: 4, removed: 2 },
  ms: 94000,
  ...over,
})
const line = (over: Record<string, unknown> = {}) => codexRemoteStatusLine(keepFields(status(over), CODEX_REMOTE_STATUS_KEEP), NOW) as Record<string, any>
const keys = (l: Record<string, any>) => (l.machineLimits ?? []).map((b: any) => `${b.key}=${b.percent}`)

describe('the keep list cuts a list by its items\' own fields', () => {
  it('each report keeps the named fields only, and a list is kept to its bound', () => {
    const cut = keepFields(status(), CODEX_REMOTE_STATUS_KEEP) as any
    expect(cut.reports).toHaveLength(2)
    expect(cut.reports[0]).toEqual({ id: 'codex_other', name: 'A model', at: iso(HOST), primary: { used: 90, minutes: 300, resets: RESET } })
    expect(cut.lines).toEqual({ added: 4, removed: 2 })
    const many = keepFields({ reports: Array.from({ length: KEEP_LIST_MAX + 24 }, (_v, i) => ({ id: `m${i}` })) }, CODEX_REMOTE_STATUS_KEEP) as any
    expect(many.reports).toHaveLength(KEEP_LIST_MAX)
  })

  it('a list where a path names no items, and items that are no objects, give nothing', () => {
    expect(keepFields({ model: ['a'], reports: 'x' }, CODEX_REMOTE_STATUS_KEEP)).toEqual({})
    expect(keepFields({ reports: [1, ['a'], null] }, CODEX_REMOTE_STATUS_KEEP)).toEqual({ reports: [{}, {}, {}] })
  })
})

describe('the status line a machine\'s session gives (D12, D31, D32, D34)', () => {
  it('draws every limit by its name, the default one hidden by no other', () => {
    expect(keys(line())).toEqual(['codex/300:=12', 'codex/10080:=40', 'codex_other/300:A model=90'])
  })

  it('takes the five-hour and weekly pair from the default limit\'s own report, with its age against the newest one', () => {
    expect(line()).toMatchObject({ rateLimitCurrent: 12, rateLimitWeekly: 40, rateLimitsAt: NOW - 600_000, allowanceReported: true })
    expect((line().machineLimits as any[]).map((b) => b.readingAt)).toEqual([NOW - 600_000, NOW - 600_000, NOW])
  })

  it('gives the account\'s credits, and none when the report says there are none now', () => {
    expect(line().machineCredits).toEqual({ hasCredits: true, unlimited: false, balance: 12.5 })
    expect(line({ reports: [{ ...REPORTS[1], credits: { none: true } }] }).machineCredits).toBeNull()
  })

  it('gives the lines the edits changed and the conversation\'s time', () => {
    expect(line()).toMatchObject({ linesAdded: 4, linesRemoved: 2, totalDurationMs: 94000 })
    expect(line({ lines: { added: -1, removed: 'x' }, ms: 1.5 })).not.toHaveProperty('linesAdded')
    expect(line({ lines: undefined, ms: undefined })).not.toHaveProperty('totalDurationMs')
  })

  it('leaves what is not of its shape out, and names no field a host could set for itself', () => {
    const bad = line({ reports: [{ id: '../x', primary: { used: 5 } }, { id: 'codex', primary: { used: 'all' } }, { id: 'm', name: 'n'.repeat(99), primary: { used: 5, minutes: 300 } }] })
    expect(keys(bad)).toEqual(['m/300:m=5'])
    for (const own of ['usageBuckets', 'allowanceCredits']) expect(line()).not.toHaveProperty(own)
  })

  it('a holder from before the reports reads as it did: a limit that is not the default shows nothing', () => {
    const old = line({ reports: undefined, lines: undefined, ms: undefined })
    expect(old.machineLimits).toBeUndefined()
    expect(old.machineCredits).toBeUndefined()
    expect(old.rateLimitCurrent).toBeUndefined()
  })
})

describe('the age of a machine\'s report is its own, never the frame\'s (PARI42 PR 8 review)', () => {
  const TEN_HOURS = 10 * 3_600_000
  const old = { reports: [{ ...REPORTS[1], at: iso(HOST - TEN_HOURS) }] }

  it('a report ten hours old is ten hours old here: the pair, the limits and the credits', () => {
    const l = line(old)
    expect(l.rateLimitsAt).toBe(NOW - TEN_HOURS)
    expect((l.machineLimits as any[]).map((b) => b.readingAt)).toEqual([NOW - TEN_HOURS, NOW - TEN_HOURS])
    expect(l).not.toHaveProperty('machineTimeUnknown')
  })

  it('two reports keep their own ages against the machine\'s clock, not against the newest of them', () => {
    const l = line({ reports: [{ ...REPORTS[0], at: iso(HOST - TEN_HOURS) }, { ...REPORTS[1], at: iso(HOST - 11 * 3_600_000) }] })
    expect((l.machineLimits as any[]).map((b) => b.readingAt)).toEqual([NOW - 11 * 3_600_000, NOW - 11 * 3_600_000, NOW - TEN_HOURS])
  })

  it('no time, no status clock, or a time well ahead of the clock: of a time not known, never of now', () => {
    for (const over of [{ reports: [{ ...REPORTS[1], at: undefined }] }, { now: undefined }, { reports: [{ ...REPORTS[1], at: iso(HOST + 3_600_000) }] }]) {
      const l = line(over)
      expect(l.machineTimeUnknown, JSON.stringify(over)).toBe(true)
      expect(l, JSON.stringify(over)).not.toHaveProperty('rateLimitsAt')
      expect((l.machineLimits as any[]).every((b) => b.timeUnknown === true && b.readingAt === undefined), JSON.stringify(over)).toBe(true)
    }
  })

  it('a holder from before the reports and the clock reads as it did', () => {
    const l = line({ reports: undefined, lines: undefined, ms: undefined, now: undefined, limits: { id: 'codex', primary: { used: 12, minutes: 300, resets: RESET } } })
    expect(l.rateLimitCurrent).toBe(12)
    expect(l).not.toHaveProperty('rateLimitsAt')
    expect(l).not.toHaveProperty('machineTimeUnknown')
  })

  // The pair is read from the newest line with limits, which need not be the line the counts and `at` come from: the helper says
  // that line's time in `limits.at`, and the app dates the pair by it, in either order.
  it.each([
    ['the limits line older than the count', TEN_HOURS, 1_000],
    ['the limits line newer than the count', 1_000, TEN_HOURS],
  ])('the pair is dated by its own line: %s', (_name, limitsAge, countAge) => {
    const l = line({ reports: undefined, limits: { id: 'codex', at: iso(HOST - limitsAge), primary: { used: 12, minutes: 300, resets: RESET } }, at: iso(HOST - countAge) })
    expect(l.rateLimitCurrent).toBe(12)
    expect(l.rateLimitsAt).toBe(NOW - limitsAge)
  })

  it('a limits line whose own time does not read is of a time not known, never the count\'s', () => {
    const l = line({ reports: undefined, limits: { id: 'codex', at: 'just now', primary: { used: 12, minutes: 300, resets: RESET } }, at: iso(HOST) })
    expect(l.machineTimeUnknown).toBe(true)
    expect(l).not.toHaveProperty('rateLimitsAt')
  })

  it('the same clock dates a status with no reports (the holder\'s look at the end of a long file) by its limits line', () => {
    const l = line({ reports: undefined, limits: { id: 'codex', at: iso(HOST - TEN_HOURS), primary: { used: 12, minutes: 300, resets: RESET } }, at: iso(HOST - TEN_HOURS) })
    expect(l.rateLimitsAt).toBe(NOW - TEN_HOURS)
  })

  // What the helper posts when the line with the limits has no time that reads: the text its own test pins, with the clock it adds.
  // Only a helper that sends `now` dates its limits line, so without `limits.at` the time is not known, never the count's.
  it('a status of this helper with no `limits.at` is of a time not known, whatever the count\'s time', () => {
    const HELPER_SENDS = '{"tokens":{"input":1,"total":2},"limits":{"id":"codex","primary":{"used":12,"minutes":300,"resets":1797904800}},"at":"2026-12-21T20:00:00.000Z"}'
    expect(readFileSync(resolve(__dirname, '../../../../helper/src/codex_status.rs'), 'utf8')).toContain(HELPER_SENDS)
    expect(RESET).toBe(1797904800)
    const l = codexRemoteStatusLine(keepFields({ ...JSON.parse(HELPER_SENDS), now: HOST }, CODEX_REMOTE_STATUS_KEEP), NOW) as Record<string, any>
    expect(l.rateLimitCurrent).toBe(12)
    expect(l.machineTimeUnknown).toBe(true)
    expect(l).not.toHaveProperty('rateLimitsAt')
  })
})

describe('how Codex is signed in on a machine is one field of its sign-in file (D15)', () => {
  const m = { flavour: 'posix', home: '/home/dev' } as unknown as RemoteLaunchMachine
  const o = { ssh: { host: 'h', port: 22, username: 'u', remotePath: '~' } } as any

  it('the machine\'s own sign-in, or the tab\'s account folder, by the name that gives back one of two words', () => {
    expect(codexRemoteLaunch.signInMethodField!(o, m)).toEqual({ file: '.codex/auth.json', key: 'signIn.method' })
    expect(codexRemoteLaunch.signInMethodField!({ ...o, configDir: '/home/dev/.aicc/accounts/a1' }, m)).toEqual({ file: '.aicc/accounts/a1/auth.json', key: 'signIn.method' })
    expect(codexRemoteLaunch.signInMethodField!({ ...o, signIn: {} }, m)).toBeNull()
  })
})
