/**
 * 2.1.3-beta.43 (lane WEBS43): a kept store of the built-in browser (every
 * `persist:` partition of the app) is opened through one door only,
 * src/main/browser-store/door.ts, which asks this computer's key store first.
 * This reads the text of src/main: no other file makes a session of a
 * partition, or names one in a window's web preferences.
 */
import { describe, it, expect } from 'vitest'
import { parse } from '@babel/parser'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const MAIN = join(__dirname, '..', '..', '..', 'src', 'main')
const DOOR = 'browser-store/door.ts'

type Node = { type: string; [k: string]: any }
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])
const children = (n: Node): Node[] => Object.keys(n).filter((k) => !SKIP.has(k))
  .flatMap((k) => (Array.isArray(n[k]) ? n[k] : [n[k]])).filter((c: any) => c && typeof c.type === 'string')
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
const keyName = (key: Node | undefined): string | null => (key?.type === 'Identifier' ? key.name : key?.type === 'StringLiteral' ? key.value : null)

/** A `partition` named anywhere inside a window's web preferences, a spread's own object included; a call's result is its own. */
function namesPartition(node: Node): boolean {
  if (node.type === 'CallExpression') return false
  if (node.type === 'ObjectProperty' && keyName(node.key) === 'partition') return true
  return children(node).some(namesPartition)
}

/** What of one file's text goes round the door. */
function around(text: string): string[] {
  const found: string[] = []
  const ast = parse(text, { sourceType: 'module', plugins: ['typescript'] }) as unknown as Node
  const visit = (node: Node): void => {
    if ((node.type === 'CallExpression' || node.type === 'OptionalCallExpression')) {
      const callee = node.callee
      const name = callee.type === 'Identifier' ? callee.name : keyName(callee.property)
      if (name === 'fromPartition') found.push('fromPartition')
    }
    if (node.type === 'ObjectProperty' && keyName(node.key) === 'webPreferences' && namesPartition(node.value)) found.push('webPreferences partition')
    for (const c of children(node)) visit(c)
  }
  visit(ast)
  return found
}

describe('the kept stores have one door', () => {
  it('finds what goes round it', () => {
    expect(around("session.fromPartition(`persist:x-${id}`)")).toEqual(['fromPartition'])
    expect(around('new BrowserWindow({ webPreferences: { sandbox: true, partition } })')).toEqual(['webPreferences partition'])
    expect(around("new WebContentsView({ webPreferences: { ...(a ? {} : { partition: 'persist:x' }) } })")).toEqual(['webPreferences partition'])
    expect(around('new BrowserWindow({ webPreferences: { ...keptPartition(partition), sandbox: true } })')).toEqual([])
    expect(around('type S = ReturnType<typeof electronSession.fromPartition>')).toEqual([])
  })

  it('no file of the main process goes round it', () => {
    const bad = sources(MAIN).flatMap((file) => {
      const at = relative(MAIN, file).split(sep).join('/')
      return at === DOOR ? [] : around(readFileSync(file, 'utf8')).map((what) => `${at}: ${what}`)
    })
    expect(bad).toEqual([])
  })
})
