// The renderer scan: ONE @babel/parser pass over every source file of
// src/renderer. one-menu.test.ts reads the menu facts of it (roles, popups,
// right-clicks, mounts, words). It reads text; nothing is started.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { parse } from '@babel/parser'

export const ROOT = resolve(__dirname, '..', '..', '..')
export const RENDERER = join(ROOT, 'src', 'renderer')

export type N = { type: string; loc?: { start: { line: number } }; [k: string]: any }
const SKIP_KEYS = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'range'])

export function walk(node: N, visit: (n: N, parent: N | null) => void, parent: N | null = null): void {
  visit(node, parent)
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, visit, node) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, visit, node)
  }
}

/** Every string a value can be: its literals, and the plain templates in it. */
export function stringsOf(node: N | null | undefined): string[] {
  if (!node) return []
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === 'StringLiteral') out.push(n.value)
    else if (n.type === 'TemplateLiteral' && n.expressions.length === 0) out.push(n.quasis[0].value.cooked)
  })
  return out
}
export const keyName = (k: N): string | undefined => (k.type === 'Identifier' ? k.name : k.type === 'StringLiteral' ? k.value : undefined)
const isMenuRole = (values: string[]) => values.some((s) => /^menu/.test(s))
/** "menu", or "true" (which a browser reads as menu), or the literal true. */
const opensMenu = (value: N | null | undefined) =>
  !!value && (stringsOf(value).some((s) => s === 'menu' || s === 'true') || (value.type === 'JSXExpressionContainer' && value.expression?.type === 'BooleanLiteral' && value.expression.value === true))

// --- the menu facts -----------------------------------------------------------

export interface Read { roles: number[]; popups: number[]; contexts: number[]; mounts: number[]; draws: boolean; words: Array<{ text: string; line: number; menu: boolean }> }

/** The part's entry types, as a type names them (MenuEntry[], MenuItem). */
const ENTRY_TYPE = /^Menu(Entry|Item|Label|Rule|Block)$/
function namesEntryType(t: N | null | undefined): boolean {
  if (!t) return false
  let hit = false
  walk(t, (n) => { if (n.type === 'TSTypeReference' && n.typeName?.type === 'Identifier' && ENTRY_TYPE.test(n.typeName.name)) hit = true })
  return hit
}
/** Where a menu's entries are written: a function that returns them, a value typed as them, a mount of the part. */
function holdsEntries(n: N): boolean {
  if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression') return namesEntryType(n.returnType)
  if (n.type === 'VariableDeclarator') return namesEntryType(n.id?.typeAnnotation)
  return n.type === 'JSXElement' && n.openingElement?.name?.type === 'JSXIdentifier' && n.openingElement.name.name === 'ItemMenu'
}
/** walk, saying of each node whether it is inside a menu's entries. */
export function walkEntries(node: N, visit: (n: N, parent: N | null, menu: boolean) => void, parent: N | null = null, menu = false): void {
  const here = menu || holdsEntries(node)
  visit(node, parent, here)
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walkEntries(c, visit, node, here) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walkEntries(v, visit, node, here)
  }
}

function readMenus(program: N): Read {
  const read: Read = { roles: [], popups: [], contexts: [], mounts: [], draws: false, words: [] }
  walkEntries(program, (n, parent, menu) => {
    const line = n.loc?.start.line ?? 0
    // Every string the file writes (a literal, a plain template, a JSX
    // text), and whether it is in a menu's entries.
    if (n.type === 'StringLiteral') read.words.push({ text: n.value, line, menu })
    else if (n.type === 'TemplateLiteral' && n.expressions.length === 0) read.words.push({ text: n.quasis[0].value.cooked, line, menu })
    else if (n.type === 'JSXText' && n.value.trim() !== '') read.words.push({ text: n.value.trim(), line, menu })
    // It draws a menu: it imports the part.
    if (n.type === 'ImportDeclaration' && /ui\/ItemMenu$/.test(n.source.value)) read.draws = true
    if (n.type === 'JSXAttribute' && n.name?.type === 'JSXIdentifier') {
      const name: string = n.name.name
      if (name === 'role' && isMenuRole(stringsOf(n.value))) read.roles.push(line)
      if (name === 'aria-haspopup' && opensMenu(n.value)) read.popups.push(line)
      if (name === 'onContextMenu') read.contexts.push(line)
    } else if ((n.type === 'ObjectProperty' || n.type === 'ObjectMethod') && parent?.type === 'ObjectExpression') {
      // The same props, spread onto an element from an object (not a prop
      // taken apart from one: that is an ObjectPattern).
      const name = keyName(n.key)
      if (name === 'role' && isMenuRole(stringsOf(n.value))) read.roles.push(line)
      if (name === 'aria-haspopup' && opensMenu(n.value)) read.popups.push(line)
      if (name === 'onContextMenu') read.contexts.push(line)
    } else if (n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && n.callee.property?.name === 'setAttribute') {
      const [attr, value] = n.arguments ?? []
      if (attr?.value === 'role' && isMenuRole(stringsOf(value))) read.roles.push(line)
      if (attr?.value === 'aria-haspopup' && opensMenu(value)) read.popups.push(line)
    } else if (n.type === 'JSXOpeningElement' && n.name?.type === 'JSXIdentifier' && n.name.name === 'ItemMenu') {
      read.mounts.push(line)
    }
  })
  return read
}

export function parseSource(code: string, file: string): N {
  const plugins: Array<'typescript' | 'jsx'> = file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']
  const parsed = parse(code, { sourceType: 'module', plugins, errorRecovery: true }) as unknown as { program: N; errors?: Array<{ message?: string }> }
  if ((parsed.errors ?? []).length > 0) throw new Error(`${file}: the parser could not read it: ${parsed.errors!.map((e) => e.message).join('; ')}`)
  return parsed.program
}

/** What one source file holds of menus: each by its line. */
export function scanSource(code: string, file: string): Read {
  return readMenus(parseSource(code, file))
}

export function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full))
    else if ((name.endsWith('.ts') || name.endsWith('.tsx')) && !name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

/** Every renderer file that holds anything of a menu, by its path from the repo root. */
export function scanApp(wordFiles: readonly string[]): Map<string, Read> {
  const out = new Map<string, Read>()
  for (const full of sourceFiles(RENDERER)) {
    const file = relative(ROOT, full).split(sep).join('/')
    const read = scanSource(readFileSync(full, 'utf8'), file)
    if (read.roles.length + read.popups.length + read.contexts.length + read.mounts.length > 0 || read.draws || wordFiles.includes(file)) out.set(file, read)
  }
  return out
}
