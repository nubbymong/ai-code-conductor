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
import { sessionsEqualOn, MACHINE_PART_SESSION_FIELDS, ENDED_TAB_SESSION_FIELDS } from '../../../src/renderer/lib/sessionsOn'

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
