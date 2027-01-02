// One list of Codex's permission choices (2.1.3-beta.42, #852). The names were
// written out by hand in several places (the spawn's schema, three copies of
// the options' type, the strip's pill and the session dialog), so a name added
// in one could be missing from another, and a session set to it could be
// refused, floored or drawn as something else. They are written once, in
// src/shared/types.ts, and every other place imports that list.
//
// This reads every source file under src with @babel/parser and finds each
// list of them: an array (of the names, or of rows that each carry one as
// `value`), and a union type of them. A table KEYED by the list's type (a
// Record) is not a second list: the compiler holds it to the list, a name
// missing or added is an error. It reads text; nothing is started.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { parse } from '@babel/parser'
import { CODEX_PERMISSION_PRESETS } from '../../../src/shared/types'
import { walk, type N } from './renderer-scan'

const ROOT = resolve(__dirname, '..', '..', '..')
const HOME = 'src/shared/types.ts'
/** The names that are Codex's own here. 'default', 'auto' and 'plan' are
 *  Claude Code's words too (its permission modes), so a list counts only when
 *  it holds two of these. */
const OWN = new Set(['read-only', 'standard', 'unrestricted', 'approve-for-me'])

function textOf(n: N | null | undefined): string | undefined {
  if (!n) return undefined
  if (n.type === 'StringLiteral') return n.value
  if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') return textOf(n.expression)
  if (n.type === 'TSLiteralType') return textOf(n.literal)
  if (n.type === 'ObjectExpression') {
    const row = n.properties.find((p: N) => p.type === 'ObjectProperty' && (p.key.name === 'value' || p.key.value === 'value'))
    return row ? textOf(row.value) : undefined
  }
  return undefined
}

/** The lines of `code` where a list of the choices is written out. */
function listsIn(code: string): number[] {
  const program = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program as unknown as N
  const lines: number[] = []
  walk(program, (n) => {
    const members: Array<N | null> | null = n.type === 'ArrayExpression' ? n.elements : n.type === 'TSUnionType' ? n.types : null
    if (!members) return
    const held = new Set(members.map((m) => textOf(m)).filter((t): t is string => t !== undefined && OWN.has(t)))
    if (held.size >= 2) lines.push(n.loc?.start.line ?? 0)
  })
  return lines
}

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) { if (entry.name !== 'node_modules') sources(full, out) } else if (/\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

describe("one list of Codex's permission choices", () => {
  it('the scan finds each way of writing the list out (its own check)', () => {
    expect(listsIn(`const A = ['read-only', 'standard', 'auto'] as const`)).toHaveLength(1)
    expect(listsIn(`type P = { p: 'read-only' | 'standard' | 'unrestricted' | 'plan' }`)).toHaveLength(1)
    expect(listsIn(`const B = [{ value: 'read-only', label: 'x' }, { value: 'unrestricted' as const, label: 'y' }]`)).toHaveLength(1)
    expect(listsIn(`const C = new Set(['standard', 'approve-for-me'])`)).toHaveLength(1)
  })

  it('and does not take for one what is not one', () => {
    expect(listsIn(`const M = ['default', 'acceptEdits', 'auto', 'plan', 'bypassPermissions'] as const`)).toEqual([])
    expect(listsIn(`function s(p: string): 'read-only' | 'workspace-write' | 'danger-full-access' { return p === 'standard' ? 'workspace-write' : 'read-only' }`)).toEqual([])
    expect(listsIn(`const ROWS: Record<P, { label: string }> = { 'read-only': { label: 'a' }, standard: { label: 'b' } }`)).toEqual([])
  })

  it('src holds it once, in the shared types', () => {
    const found: string[] = []
    for (const file of sources(join(ROOT, 'src'))) {
      const code = readFileSync(file, 'utf8')
      if (![...OWN].some((name) => code.includes(`'${name}'`) || code.includes(`"${name}"`))) continue
      const rel = relative(ROOT, file).split(sep).join('/')
      for (const line of listsIn(code)) found.push(rel === HOME ? HOME : `${rel}:${line}`)
    }
    expect(found).toEqual([HOME])
  })

  it('and it is the seven choices, in the order they are shown', () => {
    expect(CODEX_PERMISSION_PRESETS).toEqual(['default', 'read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted'])
  })
})
