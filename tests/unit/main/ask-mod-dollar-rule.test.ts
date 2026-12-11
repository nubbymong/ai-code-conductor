// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): Claude Code's
// `claude plugin validate` follows a hooks module's `$` statically, and
// refuses the module when `$` is handed to anything but a function declared
// at the top of the file (or a const bound to one, or one imported from the
// mod's own files), or is used other than as `$.noun.event(...)`. The real
// CLI refused the first build for exactly that (`$ is passed to "refresh",
// which is not a function declared at the top of this file`): the folder
// then loads as no mod. This reads the hooks module the app writes
// (askModFiles) the way that rule does, so the shape is held here and not
// first found by the conformance leg.
import { describe, it, expect, vi } from 'vitest'
import * as path from 'path'
import { parse } from '@babel/parser'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { askModFiles } = await import('../../../src/main/ask-conductor/ask-mod-files')

/** The module the app writes as hooks/<name>. */
function written(name: string): string {
  const hit = askModFiles('2.1.3-beta.34').find(([rel]) => rel === path.join('hooks', name))
  if (!hit) throw new Error(`no hooks/${name} written`)
  return hit[1].toString('utf8')
}

type Node = { type: string; loc?: { start: { line: number } } | null; [k: string]: unknown }
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string'
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

/** Every place `$` is used against the rule, as `line: why`. */
function dollarRuleProblems(source: string): string[] {
  const body = (parse(source, { sourceType: 'module' }).program.body as unknown) as Node[]
  // The names `$` may be handed to: top-level function declarations, consts
  // bound to a function, and imports from the mod's own files.
  const allowed = new Set<string>()
  for (const st of body) {
    const decl = st.type === 'ExportNamedDeclaration' ? (st.declaration as Node | null) : st
    if (decl && decl.type === 'FunctionDeclaration' && isNode(decl.id)) allowed.add(decl.id.name as string)
    if (decl && decl.type === 'VariableDeclaration') {
      for (const d of decl.declarations as Node[]) {
        const id = d.id as Node
        const init = d.init as Node | null
        if (id.type === 'Identifier' && init && FUNCTIONS.has(init.type)) allowed.add(id.name as string)
      }
    }
    if (st.type === 'ImportDeclaration' && String((st.source as Node).value).startsWith('./')) {
      for (const sp of st.specifiers as Node[]) allowed.add((sp.local as Node).name as string)
    }
  }
  // `register` itself takes `on`, not `$`.
  allowed.delete('register')
  const problems: string[] = []
  const walk = (n: Node, up: Node[]): void => {
    if (n.type === 'Identifier' && n.name === '$') {
      const [p, g, gg] = [up[up.length - 1], up[up.length - 2], up[up.length - 3]]
      const line = n.loc ? n.loc.start.line : 0
      const isParam = p && FUNCTIONS.has(p.type) && (p.params as Node[]).includes(n)
      // $.noun.event(...)
      const spelled = p?.type === 'MemberExpression' && p.object === n
        && g?.type === 'MemberExpression' && g.object === p
        && gg?.type === 'CallExpression' && gg.callee === g
      // f($, ...)
      const handed = p?.type === 'CallExpression' && (p.arguments as Node[]).includes(n)
      if (handed) {
        const callee = p.callee as Node
        if (!(callee.type === 'Identifier' && allowed.has(callee.name as string))) problems.push(`${line}: $ handed to ${callee.type === 'Identifier' ? callee.name : callee.type}, not a top-level function of the file`)
      } else if (!isParam && !spelled) {
        problems.push(`${line}: $ used in a ${p ? p.type : 'statement'}, not as $.noun.event(...)`)
      }
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === 'loc' || k === 'extra' || k.endsWith('Comments')) continue
      if (Array.isArray(v)) { for (const c of v) if (isNode(c)) walk(c, [...up, n]) } else if (isNode(v)) walk(v, [...up, n])
    }
  }
  for (const st of body) walk(st, [])
  return problems
}

/** The command.run registrations that do not end in `.catch(...)`, as `line`.
 *  The validator flags a hook that answers for itself (a gating hook) without
 *  one: "gating hook without .catch: command.run{command=...}". */
function commandRunWithoutCatch(source: string): number[] {
  const out: number[] = []
  const walk = (n: Node, up: Node[]): void => {
    if (n.type === 'CallExpression' && isNode(n.callee) && n.callee.type === 'Identifier' && n.callee.name === 'on') {
      const first = (n.arguments as Node[])[0]
      if (first && first.type === 'StringLiteral' && first.value === 'command.run') {
        const [p, g] = [up[up.length - 1], up[up.length - 2]]
        const caught = p?.type === 'MemberExpression' && p.object === n && isNode(p.property) && p.property.name === 'catch'
          && g?.type === 'CallExpression' && g.callee === p
        if (!caught) out.push(n.loc ? n.loc.start.line : 0)
      }
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === 'loc' || k === 'extra' || k.endsWith('Comments')) continue
      if (Array.isArray(v)) { for (const c of v) if (isNode(c)) walk(c, [...up, n]) } else if (isNode(v)) walk(v, [...up, n])
    }
  }
  const body = (parse(source, { sourceType: 'module' }).program.body as unknown) as Node[]
  for (const st of body) walk(st, [])
  return out
}

describe('the hooks module keeps the shape Claude Code\'s validator follows $ by', () => {
  it('register.mjs: $ only as $.noun.event(...) or handed to a top-level function of the file', () => {
    expect(dollarRuleProblems(written('register.mjs'))).toEqual([])
  })

  it('view.mjs and app.mjs take no $ at all', () => {
    for (const name of ['view.mjs', 'app.mjs']) expect(dollarRuleProblems(written(name)), name).toEqual([])
    for (const name of ['view.mjs', 'app.mjs']) expect(written(name), name).not.toMatch(/[(,]\s*\$\s*[,)]/)
  })

  it('register.mjs: each command.run hook, which answers for itself, carries a .catch (the validator\'s gating-hook warning)', () => {
    expect(commandRunWithoutCatch(written('register.mjs'))).toEqual([])
    const bare = `export const register = (on) => {
  on('command.run', { command: 'a' }, () => ({}))
  on('command.run', { command: 'b' }, () => ({})).catch(() => ({}))
}`
    expect(commandRunWithoutCatch(bare)).toEqual([2])
  })

  it('the reader finds what the validator refused: $ handed to a function inside register, or held in a variable', () => {
    const inner = `export const register = (on) => {
  async function refresh($) { await $.mcp.call('s', 't', {}) }
  on('session.start', async ($, e, next) => { void refresh($); return next(e) })
}`
    expect(dollarRuleProblems(inner)).toEqual(['3: $ handed to refresh, not a top-level function of the file'])
    const held = `async function top($) { const ui = $.ui; return ui.panes() }
export const register = (on) => { on('command.run', ($) => top($)) }`
    expect(dollarRuleProblems(held)).toEqual(['1: $ used in a MemberExpression, not as $.noun.event(...)'])
  })
})
