// 2.1.3-beta.42 (#847): what a Codex record says a session may do. The table of
// lines is the one the session helper's reader is held to as well
// (helper/src/codex_status.rs).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { describe, it, expect } from 'vitest'
import { applyCodexRunRights, codexRightsEvent, codexRightsOf, codexRightsReport, newCodexRunRights } from '../../../../src/main/providers/codex/rights'
import { codexModeOf } from '../../../../src/renderer/providers/codex/run'
import type { RunRights } from '../../../../src/shared/types'

interface Case { name: string; source: string; lines: object[]; turn: RunRights | null; conv: RunRights | null; mode: string }
const TABLE = JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/codex/rights-lines.json'), 'utf8')) as { cases: Case[] }

const readAll = (lines: readonly string[], since = 0, o: { keepsFullAccess?: boolean; afterGap?: boolean } = {}) => {
  const state = newCodexRunRights(since, o)
  for (const line of lines) {
    let parsed: unknown
    try { parsed = JSON.parse(line) } catch { continue }
    const e = codexRightsEvent(parsed)
    if (e) applyCodexRunRights(state, e)
  }
  return codexRightsReport(state)
}
const asLines = (lines: readonly object[]) => lines.map((l) => JSON.stringify(l))

describe('one table of record lines', () => {
  it.each(TABLE.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const report = readAll(asLines(c.lines))
    expect(report.turn ?? null).toEqual(c.turn)
    expect(report.conv ?? null).toEqual(c.conv)
    const shown = report.turn ?? report.conv
    expect(shown ? codexModeOf(shown) : null).toBe(c.mode)
  })

  it('holds each mode the app names', () => {
    expect([...new Set(TABLE.cases.map((c) => c.mode))].sort()).toEqual(['approve-for-me', 'auto', 'custom', 'plan', 'read-only', 'standard', 'unrestricted'])
  })
})

describe('the reading', () => {
  const ts = (n: number) => `2026-10-01T10:00:${String(n).padStart(2, '0')}.000Z`
  const full = (n: number, type: 'turn_context' | 'set' = 'turn_context') => JSON.stringify(type === 'turn_context'
    ? { timestamp: ts(n), type, payload: { approval_policy: 'never', permission_profile: { type: 'disabled' } } }
    : { timestamp: ts(n), type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { approval_policy: 'never', permission_profile: { type: 'disabled' } } } })

  it('a line cut short changes nothing', () => {
    expect(readAll([full(1), full(2).slice(0, 60)])).toEqual(readAll([full(1)]))
  })

  it('a line that names no rights is none', () => {
    expect(codexRightsOf({ model: 'gpt-5.5', effort: 'high' })).toBeNull()
    expect(codexRightsOf(null)).toBeNull()
    expect(codexRightsOf([])).toBeNull()
  })

  it('a turn that runs where the app sees no reviewer field reads the user', () => {
    expect(codexRightsOf({ approval_policy: 'on-request', sandbox_policy: { type: 'read-only' } })).toEqual({ sandbox: 'read-only', asks: 'on-request', reviewer: 'user' })
  })

  it('where the two forms disagree, the wider sandbox is read', () => {
    const r = codexRightsOf({ approval_policy: 'on-request', permission_profile: { type: 'managed', file_system: { type: 'restricted', entries: [{ path: { type: 'special', value: { kind: 'root' } }, access: 'read' }] }, network: 'restricted' }, sandbox_policy: { type: 'danger-full-access' } })
    expect(r?.sandbox).toBe('none')
  })

  it('writing that climbs out of the project is not inside it', () => {
    const entries = [{ path: { type: 'path', path: '/home/dev/work/../other' }, access: 'write' }]
    expect(codexRightsOf({ approval_policy: 'on-request', cwd: '/home/dev/work', permission_profile: { type: 'managed', file_system: { type: 'restricted', entries } } })?.wider).toBe(true)
  })

  it('a line older than the run does not count: the start\'s mode stands until this run writes one', () => {
    const since = Date.parse(ts(10))
    expect(readAll([full(1)], since)).toEqual({})
    expect(readAll([full(1), full(11)], since).conv?.sandbox).toBe('none')
  })

  it('a resume that names no rights keeps the full access the conversation had, and nothing else of the older lines', () => {
    const since = Date.parse(ts(10))
    expect(readAll([full(1)], since, { keepsFullAccess: true })).toEqual({ conv: { sandbox: 'none', asks: 'never', reviewer: 'user' } })
    const readOnly = JSON.stringify({ timestamp: ts(1), type: 'turn_context', payload: { approval_policy: 'on-request', sandbox_policy: { type: 'read-only' } } })
    expect(readAll([readOnly], since, { keepsFullAccess: true })).toEqual({})
    // What this run writes stands over it.
    const mine = JSON.stringify({ timestamp: ts(11), type: 'turn_context', payload: { approval_policy: 'on-request', sandbox_policy: { type: 'read-only' } } })
    expect(readAll([full(1), mine], since, { keepsFullAccess: true }).conv?.sandbox).toBe('read-only')
  })

  // After a passed-over part, a settings line says what the conversation is on, not what the turn that may be running is on.
  it('after a passed-over part the running turn is not known until a start, an end or a turn line is read, and the report says so though the conversation\'s setting is known', () => {
    const at = (type: string) => JSON.stringify({ timestamp: ts(1), type: 'event_msg', payload: { type } })
    const gap = (lines: string[]) => readAll(lines, 0, { afterGap: true })
    const on = { sandbox: 'none', asks: 'never', reviewer: 'user' }
    expect(gap([])).toEqual({ unknown: true })
    expect(gap([full(1, 'set')])).toEqual({ conv: on, unknown: true })
    expect(gap([full(1)])).toEqual({ turn: on })
    expect(gap([at('task_complete'), full(2, 'set')])).toEqual({ conv: on })
    expect(gap([at('turn_aborted'), full(2, 'set')])).toEqual({ conv: on })
    expect(gap([at('task_started')])).toEqual({ unknown: true })
    expect(gap([full(1, 'set'), at('task_started')])).toEqual({ conv: on })
    expect(gap([at('task_started'), full(2)])).toEqual({ turn: on, conv: on })
  })
})

// The resume list's own question, asked in plain JavaScript (scripts/lib: may
// this conversation have had full access?). It may say yes where the mode is
// narrower; it never says no where this reading says full access.
describe('the resume list\'s reading beside this one', () => {
  const list = require('../../../../scripts/lib/codex-resume-picker-lib.js') as { mayHaveFullAccess(file: string): Promise<boolean> }

  it('never says no to a conversation this reading says has full access', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ccc-rights-table-'))
    try {
      let checked = 0
      for (const [i, c] of TABLE.cases.entries()) {
        if (c.conv?.sandbox !== 'none' && c.turn?.sandbox !== 'none') continue
        const file = join(dir, `${i}.jsonl`)
        writeFileSync(file, asLines(c.lines).join('\n') + '\n')
        expect(await list.mayHaveFullAccess(file), c.name).toBe(true)
        checked++
      }
      expect(checked).toBeGreaterThanOrEqual(4)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
