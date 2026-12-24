/**
 * 2.1.3-beta.40 (lane STAT40, PR 3): the equality the title bar reads the session list through. A status line replaces the
 * session store's array, so a reader of it whole renders on every line (title-bar-statuses-telemetry.test.tsx counts that
 * at the bar). sessionsEqualOn(fields) says two lists are alike when none of the named fields differs on any session, by
 * value (a status line delivers its objects freshly), so a reader keeps the list it has until a field it shows changes.
 *
 * Mutants this must catch (each red): a field left out of a list (each is changed alone below); fields compared by
 * identity (the equal sshConfig of a status line); a changed length or order read as equal.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { sessionsEqualOn, MACHINE_PART_SESSION_FIELDS, ENDED_TAB_SESSION_FIELDS, FIGURE_SESSION_FIELDS, sameBesidesFigures, sameListBesidesFigures } from '../../../src/renderer/lib/sessionsOn'

const base = (id: string, extra: Record<string, unknown> = {}): any => ({
  id, label: `label-${id}`, sessionType: 'ssh', configId: 'cfg-1', kind: undefined,
  sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: 'did-build',
  contextPercent: 10, costUsd: 0.1, status: 'working', ...extra,
})

describe('the fields the title bar reads of a session', () => {
  it('are the ones the machine parts and the helper cards read, and no more (a frozen list: a new reader names its field here)', () => {
    expect([...MACHINE_PART_SESSION_FIELDS].sort()).toEqual(['configId', 'customName', 'id', 'kind', 'label', 'neverStarted', 'ptyExited', 'remoteDid', 'sshConfig'])
    expect([...ENDED_TAB_SESSION_FIELDS].sort()).toEqual(['id', 'neverStarted', 'ptyExited', 'remoteDid', 'sessionType', 'sshConfig'])
  })
})

describe.each([
  ['the machine parts', MACHINE_PART_SESSION_FIELDS, { customName: 'renamed', label: 'new-label', ptyExited: true, neverStarted: true, configId: 'cfg-2', kind: 'ask', remoteDid: 'did-other', sshConfig: { host: 'other-box', port: 22, username: 'dev' } }],
  ['the helper cards', ENDED_TAB_SESSION_FIELDS, { sessionType: 'local', ptyExited: true, neverStarted: true, remoteDid: 'did-other', sshConfig: { host: 'other-box', port: 22, username: 'dev' } }],
] as const)('%s', (_name, fields, changes) => {
  const equal = sessionsEqualOn(fields)

  it('read two lists as alike when only telemetry differs (a status line), and when an object a field holds is fresh but equal', () => {
    const a = [base('t0'), base('t1')]
    const b = [base('t0', { contextPercent: 99, costUsd: 4, status: 'idle', usageBuckets: [{ key: 'weekly', pct: 3 }], sshConfig: { host: 'build-box', port: 22, username: 'dev' } }), base('t1')]
    expect(equal(a, b)).toBe(true)
    expect(equal(a, a)).toBe(true)
  })

  it.each(Object.entries(changes))('read them as different when the field %s changes on one session', (field, value) => {
    if (!(fields as readonly string[]).includes(field)) return
    expect(equal([base('t0'), base('t1')], [base('t0'), base('t1', { [field]: value })]), field).toBe(false)
  })

  it('read a session added, removed or taken in another place as different', () => {
    const a = [base('t0'), base('t1')]
    expect(equal(a, [base('t0')])).toBe(false)
    expect(equal(a, [...a, base('t2')])).toBe(false)
    expect(equal(a, [base('t1'), base('t0')])).toBe(false)
  })
})

describe('two records alike besides their figures (2.1.3-beta.43: what every part but the bar and the card reads)', () => {
  const figures: Record<string, unknown> = {
    contextPercent: 77, contextWindowSize: 400_000, inputTokens: 5, autoCompactLevel: 9, autoCompactBounds: { low: 1 },
    costUsd: 9, totalDurationMs: 9, linesAdded: 9, linesRemoved: 9,
    rateLimitCurrent: 9, rateLimitCurrentResets: 'x', rateLimitWeekly: 9, rateLimitWeeklyResets: 'x', rateLimitExtra: { pct: 1 }, rateLimitExtraAt: 9,
    usageBuckets: [{ key: 'weekly', percent: 9 }], usageReadAt: 9, usageTimeUnknown: true,
    allowanceCredits: { hasCredits: true, unlimited: false, balance: 9 },
  }

  it('names the figures and no more: a field read by a tab, a card\'s look or a start is not one', () => {
    expect([...FIGURE_SESSION_FIELDS].sort()).toEqual(Object.keys(figures).sort())
  })

  it.each(Object.entries(figures))('a change of %s alone, and on the whole list, is no change', (field, value) => {
    expect(sameBesidesFigures(base('t0'), base('t0', { [field]: value })), field).toBe(true)
    expect(sameListBesidesFigures([base('t0'), base('t1')], [base('t0'), base('t1', { [field]: value })])).toBe(true)
  })

  it.each(Object.entries({
    label: 'renamed', customName: 'n', status: 'idle', modelName: 'Opus 5', reasoningEffort: 'high', effortLevel: 'max', fastMode: true,
    accountEmail: 'a@example.com', profileId: 'p', sandboxState: 's', rights: { turn: 1 }, ptyExited: true, sshConfig: { host: 'other', port: 22, username: 'dev' },
    aFieldAddedLater: 1,
  }))('a change of %s is a change (a field not named a figure reaches every reader)', (field, value) => {
    expect(sameBesidesFigures(base('t0'), base('t0', { [field]: value })), field).toBe(false)
  })

  it('compares by value: an object delivered fresh is the same, and a field set to undefined is the same as one left out', () => {
    expect(sameBesidesFigures(base('t0'), base('t0', { sshConfig: { host: 'build-box', port: 22, username: 'dev' } }))).toBe(true)
    expect(sameBesidesFigures(base('t0'), base('t0', { rights: undefined }))).toBe(true)
    expect(sameBesidesFigures(base('t0', { rights: undefined }), base('t0'))).toBe(true)
  })

  it('a record there on one side only, and a list added to or re-ordered, is a change', () => {
    expect(sameBesidesFigures(base('t0'), undefined)).toBe(false)
    expect(sameBesidesFigures(undefined, undefined)).toBe(true)
    expect(sameListBesidesFigures([base('t0')], [base('t0'), base('t1')])).toBe(false)
    expect(sameListBesidesFigures([base('t0'), base('t1')], [base('t1'), base('t0')])).toBe(false)
  })
})

// 2.1.3-beta.43: one way to read the session list by a rule. zustand's useStoreWithEqualityFn over the store was a second one.
describe('the session list is read by a rule with useSessionsKept, and no other way', () => {
  const root = join(__dirname, '../../../src/renderer')
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [])

  it('no file of the window reads a store through zustand/traditional', () => {
    const all = sources(root)
    expect(all.length).toBeGreaterThan(100)
    expect(all.filter((f) => /from 'zustand\/traditional'/.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f).replace(/\\/g, '/'))).toEqual([])
  })
})
