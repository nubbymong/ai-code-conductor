// The figures parts of the packages (src/main/providers/compose-figures.ts): which there are, and what a program that
// reads usage loads with them. The usage worker runs apart from the app, so neither the list of parts nor the worker
// may pull in Electron, and the list may pull in no app code at all.
//
// Host-safe: reads source files and runs no process.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parse } from '@babel/parser'
import { FIGURES_PARTS, figuresOf, figuresOfFormat, saysNoAccount, tkSessionAccountKeyOk } from '../../../src/main/providers/compose-figures'
import { USAGE_LINE_OF, SESSION_LINE_OF } from '../../../src/main/tokenomics/tk-parse'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const ROOT = resolve(__dirname, '..', '..', '..')
const rel = (abs: string): string => relative(ROOT, abs).replace(/\\/g, '/')

/** What a source file imports at run time: `import type` and types-only re-exports are erased. */
function runtimeImports(file: string): string[] {
  const ast = parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['typescript', 'jsx'] })
  const out: string[] = []
  const visit = (node: any): void => {
    if (!node || typeof node.type !== 'string') return
    const from = node.source?.value
    if (node.type === 'ImportDeclaration' && node.importKind !== 'type' && !(node.specifiers.length && node.specifiers.every((s: any) => s.importKind === 'type'))) out.push(from)
    if ((node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') && from && node.exportKind !== 'type') out.push(from)
    if (node.type === 'ImportExpression' || (node.type === 'CallExpression' && (node.callee.type === 'Import' || node.callee.name === 'require'))) {
      const arg = node.source ?? node.arguments?.[0]
      if (arg?.type === 'StringLiteral') out.push(arg.value)
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(ast.program)
  return out
}

/** Every source file `entry` loads, and every module from outside the sources, by what imports it. */
function loaded(entry: string): { files: string[]; modules: string[] } {
  const files = new Set<string>()
  const modules = new Set<string>()
  const queue = [resolve(ROOT, entry)]
  while (queue.length) {
    const file = queue.pop()!
    if (files.has(file)) continue
    files.add(file)
    for (const spec of runtimeImports(file)) {
      if (!spec.startsWith('.')) { modules.add(spec); continue }
      const base = join(dirname(file), spec)
      const target = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((p) => existsSync(p) && statSync(p).isFile())
      expect(target, `${rel(file)} imports ${spec}`).toBeDefined()
      if (!target!.endsWith('.json')) queue.push(target!)
    }
  }
  return { files: [...files].map(rel).sort(), modules: [...modules].sort() }
}

describe('the figures parts', () => {
  it('are one for each assistant with usage files, in the registry\'s order', () => {
    // Mutation: a part left out of the list, or listed twice, turns this red.
    expect(FIGURES_PARTS.map((p) => p.id)).toEqual(PROVIDER_IDS.filter((id) => figuresOf(id)))
    expect(FIGURES_PARTS.map((p) => p.id)).toEqual(['claude', 'codex'])
    expect(figuresOf('no such assistant')).toBeUndefined()
  })

  // Mutation: a session's account taken for any assistant's key -> the one whose files say the account takes it.
  it('say which assistants\' files name no account, and only their keys are a session\'s', () => {
    expect(PROVIDER_IDS.filter(saysNoAccount)).toEqual(['claude'])
    expect(saysNoAccount('gone')).toBe(false)
    expect(tkSessionAccountKeyOk('claude:acct-a')).toBe(true)
    for (const key of ['codex:acct-a', 'gone:acct-a', 'claude:', 'claude', '', 7]) expect(tkSessionAccountKeyOk(key), String(key)).toBe(false)
  })

  // The worker tells a progress row of an account folder's file by its name, wherever the folder has since gone.
  it('name the files of account folders by a prefix of their own', () => {
    for (const p of FIGURES_PARTS.filter((part) => part.owner === 'folder')) expect(p.files.startsWith, p.id).not.toBe('')
  })

  it('that copies are made of have a format of their own, with the line cuts kept under it', () => {
    // Mutation: two parts under one format, a format with no line cut, or one of the two left without its format,
    // turns this red.
    const copied = FIGURES_PARTS.flatMap((p) => (p.copyFormat ? [{ part: p, format: p.copyFormat }] : []))
    expect(copied.map((c) => c.part.id)).toEqual(['claude', 'codex'])
    expect(new Set(copied.map((c) => c.format)).size).toBe(copied.length)
    for (const { part, format } of copied) {
      expect(figuresOfFormat(format)).toBe(part)
      expect(typeof USAGE_LINE_OF[format]).toBe('function')
      expect(typeof SESSION_LINE_OF[format]).toBe('function')
    }
  })

  // The two members of a rollout's reader that only say what a read costs: how much of a file one read takes, and
  // which of its lines are decoded.
  it('read a rollout a large piece at a time, and decode only the lines that can matter', () => {
    const reader = figuresOf('codex')!.reader
    if (reader.by !== 'piece') throw new Error('a rollout is read a piece at a time')
    // Mutation: a smaller piece turns this red: a large rollout takes that many more passes.
    expect(reader.pieceBytes).toBe(64 * 1024 * 1024)
    // Mutation: every line decoded turns this red.
    for (const word of ['token_count', 'session_meta', 'turn_context']) expect(reader.wants(Buffer.from(`{"type":"${word}"}`)), word).toBe(true)
    expect(reader.wants(Buffer.from('{"type":"response_item"}'))).toBe(false)
  })

  it('load no app code, nothing of Electron and no other package', () => {
    // Mutation: an import of the app's logger, or of `electron`, in a package's figures.ts turns this red.
    const { files, modules } = loaded('src/main/providers/compose-figures.ts')
    const allowed = (f: string): boolean => f === 'src/main/providers/compose-figures.ts'
      || f.startsWith('src/main/providers/parts/') || /^src\/main\/providers\/[a-z]+\/figures\.ts$/.test(f)
      || f.startsWith('src/shared/') || /^src\/main\/tokenomics\/tk-(parse|types)\.ts$/.test(f)
    expect(files.filter((f) => !allowed(f))).toEqual([])
    expect(modules).toEqual([])
  })

  it('and the usage worker loads nothing of Electron', () => {
    const { files, modules } = loaded('src/main/tokenomics/tokenomics-worker.ts')
    expect(files.length).toBeGreaterThan(5)
    expect(modules.filter((m) => m === 'electron' || m.startsWith('electron/') || m.startsWith('@electron'))).toEqual([])
  })
})
