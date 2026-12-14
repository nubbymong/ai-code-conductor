/**
 * The one counter of a source file's stores, from its syntax tree (@babel/parser): the maps and sets a file makes at
 * module level, and those a class field starts with. Two tests read it: the teardown ledger's ratchet of
 * pty-manager.ts's module stores (moduleStores) and the session contract's lock (storeDeclarations, tabKeyedStores).
 * Reads text; nothing is started.
 */
import { parse } from '@babel/parser'

export type AstNode = { type: string; [k: string]: unknown }

const STORE_TYPES = ['Map', 'Set', 'WeakMap', 'WeakSet']
const WRAPPERS = ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression', 'TSTypeAssertion']
const unwrap = (e: AstNode): AstNode => (WRAPPERS.includes(e.type) ? unwrap(e.expression as AstNode) : e)

/** The program's top-level statements. */
export function programOf(text: string): AstNode[] {
  return parse(text, { sourceType: 'module', plugins: ['typescript'] }).program.body as unknown as AstNode[]
}

/** `new Map|Set|WeakMap|WeakSet(...)`, through a cast, a satisfies, a non-null or parentheses. */
function makesStore(init: AstNode | null | undefined): boolean {
  const e = init ? unwrap(init) : null
  const callee = e?.type === 'NewExpression' ? (e.callee as AstNode) : null
  return callee?.type === 'Identifier' && STORE_TYPES.includes(callee.name as string)
}

/** A store a file makes: at module level (`name`), or as a class field's initial value (`Class.name`, `field`). */
export interface StoreDecl { readonly name: string; readonly field: boolean }

/** Every store the program makes at module level (a `const|let|var`, exported or not; a type annotation that holds an
 *  '=', a `new` on the next line and a cast are all counted) and every class field of a top-level class that starts as
 *  one, in source order. A store made inside a function, assigned in a constructor or kept in an object is not one. */
export function storeDeclarations(program: AstNode[]): StoreDecl[] {
  const out: StoreDecl[] = []
  for (const top of program) {
    const decl = top.type === 'ExportNamedDeclaration' || top.type === 'ExportDefaultDeclaration' ? (top.declaration as AstNode | null) : top
    if (decl?.type === 'VariableDeclaration') {
      for (const d of decl.declarations as Array<{ id: AstNode; init: AstNode | null }>) {
        if (makesStore(d.init) && d.id.type === 'Identifier') out.push({ name: d.id.name as string, field: false })
      }
    } else if (decl?.type === 'ClassDeclaration' && decl.id) {
      const cls = (decl.id as AstNode).name as string
      for (const m of ((decl.body as AstNode).body as AstNode[])) {
        const key = m.key as AstNode | undefined
        if (m.type === 'ClassProperty' && key?.type === 'Identifier' && makesStore(m.value as AstNode | null)) out.push({ name: `${cls}.${key.name as string}`, field: true })
      }
    }
  }
  return out
}

/** The names of a source text's top-level `const|let|var x = new Map|Set|WeakMap|WeakSet(...)`, from its syntax tree: a
 *  type annotation that holds an '=', a `new` on the next line, a cast or an `export` are all counted. */
export function moduleStores(text: string): string[] {
  return storeDeclarations(programOf(text)).filter((s) => !s.field).map((s) => s.name)
}

/** Every node under `node`, the node first, then its children in source order (each call before its arguments). */
export function walk(node: unknown, visit: (n: AstNode) => void): void {
  if (Array.isArray(node)) { for (const x of node) walk(x, visit); return }
  if (!node || typeof node !== 'object' || typeof (node as AstNode).type !== 'string') return
  visit(node as AstNode)
  for (const [k, v] of Object.entries(node as AstNode)) {
    if (k === 'loc' || k === 'extra' || k.endsWith('Comments') || k === 'typeAnnotation' || k === 'returnType' || k === 'typeParameters') continue
    if (v && typeof v === 'object') walk(v, visit)
  }
}

/** A callee's name as written: `f`, `a.b`, `this.a.b`; `?` for anything else. */
export function calleeName(e: AstNode): string {
  const x = unwrap(e)
  if (x.type === 'Identifier') return x.name as string
  if (x.type === 'ThisExpression') return 'this'
  if ((x.type === 'MemberExpression' || x.type === 'OptionalMemberExpression') && !x.computed) {
    return `${calleeName(x.object as AstNode)}.${(x.property as AstNode).name as string}`
  }
  return '?'
}

/** The names a tab's id goes by when it keys a store. */
export const TAB_ID_NAMES = ['sessionId', 'tabId', 'sid', 'appPtyId', 'ptyId', 'appSessionId']
const STORE_CALLS = ['get', 'set', 'has', 'delete', 'add']

/** A first argument that names a tab's id: one of TAB_ID_NAMES, or a member ending in `.sessionId`. */
function namesTabId(arg: AstNode | undefined): boolean {
  if (!arg) return false
  const a = unwrap(arg)
  if (a.type === 'Identifier') return TAB_ID_NAMES.includes(a.name as string)
  return (a.type === 'MemberExpression' || a.type === 'OptionalMemberExpression') && !a.computed && (a.property as AstNode).name === 'sessionId'
}

/** The stores the program makes (storeDeclarations) on which it calls get, set, has, delete or add with a tab's id as
 *  the first argument: a module store by its name (`x.get(sessionId)`), a class field through `this` (`this.x.get(sid)`).
 *  In source order of their declarations. */
export function tabKeyedStores(program: AstNode[]): string[] {
  const decls = storeDeclarations(program)
  if (decls.length === 0) return []
  const keyed = new Set<string>()
  const byRef = new Map<string, string>()
  for (const d of decls) byRef.set(d.field ? `this.${d.name.slice(d.name.indexOf('.') + 1)}` : d.name, d.name)
  walk(program, (n) => {
    if (n.type !== 'CallExpression' && n.type !== 'OptionalCallExpression') return
    const callee = unwrap(n.callee as AstNode)
    if ((callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') || callee.computed) return
    if (!STORE_CALLS.includes((callee.property as AstNode).name as string)) return
    const store = byRef.get(calleeName(callee.object as AstNode))
    if (store && namesTabId((n.arguments as AstNode[])[0])) keyed.add(store)
  })
  return decls.map((d) => d.name).filter((name) => keyed.has(name))
}
