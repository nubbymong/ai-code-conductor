// The session contract's lock (S2.10).
//
// The contract: a tab's own facts are on its record (src/main/sessions/session-directory.ts); everything an ending
// lets go of is a row of the release table (src/main/sessions/release-table.ts), in its written order, and a feature
// that keeps a store of its own per tab says hold(tabId, row, release) where it takes it, under a held row; what does
// not fit yet is a closed list that only shrinks. This test holds that list: tests/wp1/session-contract.json, beside
// the provider-name ceilings and under the same rule (its numbers only go down; a raised one shows in review).
//
// THREE CHECKS. Each reads source as text and as a syntax tree (@babel/parser, through module-stores.ts, the one
// counter the teardown ledger's ratchet uses too); nothing is started.
//
// A. STORES. Every .ts file under src/main but sessions/session-directory.ts (only the files that make a Map or a Set
// are parsed). Counted: a Map, Set, WeakMap or WeakSet made at module level (a `const|let|var`, exported or not) or as
// a class field's initial value (`Class.field`), on which the same file calls get, set, has, delete or add with a
// first argument named sessionId, tabId, sid, appPtyId, ptyId or appSessionId, or a member ending in `.sessionId` (a
// class field through `this`). The list names each file's counted stores ("stores"), and under each held row the
// stores it lets go of and the file that holds it ("held": the row is marked held in RELEASE_ROWS, and that file calls
// hold with the row's name as its second argument). "notHeld" is the number of listed stores under no held row, and
// must equal the count. Red when a counted store is not listed, when a listed one is gone (take it off), when a held
// row is missing from "held" or has no hold in its file, or when "notHeld" differs. So a new per-tab store passes only
// as a held one, or with a raised number a reviewer sees.
//
// B. TEARDOWN LINES. The three places main ends things by a tab's id outside a row of the table: the pty:kill handler
// after its close (src/main/ipc/pty-handlers.ts: every call in the statements after the `if` that calls closeTab, T1),
// and pty-manager.ts's endRun and finishSession (every call in their bodies: they only walk the table). The list
// names each place's calls as written, in source order; a call added to any is red, and a call taken out shortens the
// list in the same change.
//
// C. ROWS. "fixedRows": how many rows of RELEASE_ROWS are not held. A new row is a held row, or the number changes in
// review.
//
// D. DOORS NAMED AFTER THE SECOND PROVIDER (not renamed by S2.10, the owner question's default; S2.11 takes them). The
// members of LifecycleCore and LocalLaunchCore (src/main/providers/types.ts) and of LaunchBindingPorts
// (src/main/sessions/launch-bindings.ts), each method's parameters, and the functions and constants launch-bindings.ts
// exports, whose name holds the second provider's id in any case. The list names them ("doors": `Interface.member`,
// `Interface.member(parameter)`, `launch-bindings.name`). One added is red; one renamed or gone comes off the list in
// the same change. Not counted: a type's name, a field of a type a member takes, and any other file.
//
// WHAT IS NOT COUNTED (the lock reads names; it stops a slip, not a deliberate way round it):
//  - a store keyed by a tab's id under another name (session-registry.ts by `id`, ssh-line-buffer.ts by a key built
//    from it), or through a variable that holds the store, or a class field reached other than through `this`;
//  - a store made inside a function, assigned in a constructor, or kept inside another object or array;
//  - a class's private field (`#x`), and, in a file with two top-level classes, a field of the second named as one of
//    the first's (the counter maps `this.<field>` per file, so the two are one name to it; neither is in src/main);
//  - a store keyed by a run, a process, a lease, a conversation, a canvas or anything else that is not a tab's id;
//  - the failed start's own unwind in pty-manager.ts spawnPtyResolved (its catch), and any teardown a feature's own
//    door makes in its own file (the remote helper module's forgetRemoteHelperTab, the session helper's own ends);
//  - the `if` and `else` of the pty:kill handler themselves (a Restart's kill and the tab's close): only the calls
//    after them;
//  - anything outside src/main, and session-directory.ts itself (the record).
//
// This file names no provider by its word (the WP1 gate): in the list, `<second>` stands for the second provider's id
// (`<Second>` capitalised), as PROVIDER_IDS lists it after the default.
import { beforeAll, describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { calleeName, programOf, tabKeyedStores, walk, type AstNode } from './module-stores'

const ROOT = resolve(__dirname, '..', '..', '..')
const readSource = (file: string): string => readFileSync(resolve(ROOT, ...file.split('/')), 'utf8')
const LIST_FILE = 'tests/wp1/session-contract.json'
const DIRECTORY = 'src/main/sessions/session-directory.ts'
const WHAT_TO_DO = 'put the fact on the tab\'s record (src/main/sessions/session-directory.ts), or hold it under a held row ' +
  '(release-table.ts hold; docs/agent-conventions.md); a store that cannot be either is listed in ' + LIST_FILE + ' with a raised notHeld, for review'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID) as string
const Cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
/** The list's spelling to the tree's, and back. */
const fromList = (s: string): string => s.split('<second>').join(SECOND).split('<Second>').join(Cap(SECOND))
const toList = (s: string): string => s.split(SECOND).join('<second>').split(Cap(SECOND)).join('<Second>')

interface HeldEntry { holdIn: string; stores: Record<string, string[]> }
interface List {
  schema: string
  note: string
  stores: Record<string, string[]>
  notes?: Record<string, string>
  held: Record<string, HeldEntry>
  notHeld: number
  teardown: { ptyKillAfterClose: string[]; endRun: string[]; finishSession: string[] }
  fixedRows: number
  doors: string[]
}
const list = JSON.parse(readSource(LIST_FILE)) as List

/** RELEASE_ROWS as written in release-table.ts: each row's name and whether it is marked held. */
function releaseRows(): Array<{ row: string; held: boolean }> {
  for (const top of programOf(readSource('src/main/sessions/release-table.ts'))) {
    const decl = top.type === 'ExportNamedDeclaration' ? (top.declaration as AstNode | null) : null
    if (decl?.type !== 'VariableDeclaration') continue
    for (const d of decl.declarations as Array<{ id: AstNode; init: AstNode | null }>) {
      if (d.id.name !== 'RELEASE_ROWS' || !d.init) continue
      const arr = (d.init.type === 'TSAsExpression' ? d.init.expression : d.init) as AstNode
      return (arr.elements as AstNode[]).map((o) => {
        const props = Object.fromEntries((o.properties as AstNode[]).map((p) => [((p.key as AstNode).name as string), p.value as AstNode]))
        return { row: props.row.value as string, held: props.held?.type === 'BooleanLiteral' && props.held.value === true }
      })
    }
  }
  throw new Error('RELEASE_ROWS not found in release-table.ts')
}

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') ? [join(d, e.name)] : []))
const repo = (abs: string): string => relative(ROOT, abs).split(sep).join('/')
const MAKES_STORE = /\bnew\s+(?:Weak)?(?:Map|Set)\b/

/** Check A's census: each file's counted stores, in the tree's spelling. */
let census: Map<string, string[]>
/** Every file that calls hold(_, '<row>') with a row's name, by row. */
let holdsIn: Map<string, Set<string>>

beforeAll(() => {
  census = new Map()
  holdsIn = new Map()
  for (const abs of files(join(ROOT, 'src', 'main'))) {
    const file = repo(abs)
    if (file === DIRECTORY) continue
    const text = readFileSync(abs, 'utf8')
    const storesHere = MAKES_STORE.test(text)
    const holdsHere = /\bhold\(/.test(text)
    if (!storesHere && !holdsHere) continue
    const program = programOf(text)
    if (storesHere) {
      const keyed = tabKeyedStores(program)
      if (keyed.length > 0) census.set(file, keyed)
    }
    if (holdsHere) {
      walk(program, (n) => {
        if (n.type !== 'CallExpression' || calleeName(n.callee as AstNode) !== 'hold') return
        const row = (n.arguments as AstNode[])[1]
        if (row?.type === 'StringLiteral') holdsIn.set(row.value as string, (holdsIn.get(row.value as string) ?? new Set()).add(file))
      })
    }
  }
}, 120_000)

describe('A. stores: every per-tab store outside the directory is listed, and held or counted', () => {
  it('every counted store is listed, and every listed store is still there', () => {
    const missing: Record<string, string[]> = {}
    const gone: string[] = []
    for (const [file, names] of census) {
      const listed = list.stores[toList(file)]?.map(fromList) ?? []
      const absent = names.filter((n) => !listed.includes(n))
      if (absent.length > 0) missing[toList(file)] = absent.map(toList)
    }
    for (const [file, names] of Object.entries(list.stores)) {
      const counted = census.get(fromList(file)) ?? []
      for (const n of names) if (!counted.includes(fromList(n))) gone.push(`${file}: ${n}`)
    }
    expect(missing, `a per-tab store is not on the list: ${WHAT_TO_DO}. Not listed:\n${JSON.stringify(missing, null, 2)}`).toEqual({})
    expect(gone, 'a listed store is no longer counted: take it off the list (and lower notHeld if it was not held)').toEqual([])
  })

  it('each held row of the table names the stores it lets go of and the file that holds it, and that file calls hold with it', () => {
    const rows = releaseRows()
    const heldRows = rows.filter((r) => r.held).map((r) => r.row)
    expect(Object.keys(list.held).sort(), 'the list\'s held rows are the table\'s held rows').toEqual([...heldRows].sort())
    for (const [row, entry] of Object.entries(list.held)) {
      expect(holdsIn.get(row)?.has(fromList(entry.holdIn)), `${row}: ${entry.holdIn} calls hold(_, '${row}', _)`).toBe(true)
      for (const [file, names] of Object.entries(entry.stores)) {
        for (const n of names) expect(list.stores[file]?.includes(n), `${row}: ${file} ${n} is a listed store`).toBe(true)
      }
    }
  })

  it('notHeld is the number of listed stores under no held row', () => {
    const held = new Set(Object.values(list.held).flatMap((e) => Object.entries(e.stores).flatMap(([f, ns]) => ns.map((n) => `${f} ${n}`))))
    const all = Object.entries(list.stores).flatMap(([f, ns]) => ns.map((n) => `${f} ${n}`))
    const notHeld = all.filter((s) => !held.has(s)).length
    process.stderr.write(`[session-contract] stores ${all.length} in ${Object.keys(list.stores).length} files; held ${held.size} under ${Object.keys(list.held).length} rows; not held ${notHeld}\n`)
    expect(notHeld, `the listed stores under no held row: a new one is held instead (${WHAT_TO_DO})`).toBe(list.notHeld)
  })

  it('the list\'s notes name listed files only, and the list names no file that is not under src/main', () => {
    for (const f of Object.keys(list.notes ?? {})) expect(Object.keys(list.stores), `a note for ${f}`).toContain(f)
    for (const f of Object.keys(list.stores)) expect(f.startsWith('src/main/') && f !== DIRECTORY, f).toBe(true)
  })
})

describe('B. teardown lines: the three places that end things by a tab\'s id outside a row', () => {
  /** Every call under `node`, by its callee as written, in source order. */
  const callsIn = (node: unknown): string[] => {
    const out: string[] = []
    walk(node, (n) => { if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') out.push(calleeName(n.callee as AstNode)) })
    return out
  }
  const fnBody = (file: string, name: string): AstNode => {
    for (const top of programOf(readSource(file))) {
      const decl = top.type === 'ExportNamedDeclaration' ? (top.declaration as AstNode | null) : top
      if (decl?.type === 'FunctionDeclaration' && (decl.id as AstNode | null)?.name === name) return decl.body as AstNode
    }
    throw new Error(`${name} not found in ${file}`)
  }

  it('the pty:kill handler: the calls after its close (T1)', () => {
    let after: string[] | null = null
    walk(programOf(readSource('src/main/ipc/pty-handlers.ts')), (n) => {
      if (n.type !== 'CallExpression' || calleeName(n.callee as AstNode) !== 'ipcMain.on') return
      const [channel, handler] = n.arguments as AstNode[]
      if (channel?.type !== 'StringLiteral' || channel.value !== 'pty:kill') return
      const body = ((handler.body as AstNode).body as AstNode[])
      const close = body.findIndex((s) => s.type === 'IfStatement' && callsIn(s).includes('closeTab'))
      expect(close, 'the handler\'s close (the if that calls closeTab)').toBeGreaterThanOrEqual(0)
      after = callsIn(body.slice(close + 1))
    })
    expect(after, 'the pty:kill handler').not.toBeNull()
    expect(after, 'a call added after the close is a teardown line outside the release table: make it a row, or a hold where the thing is taken').toEqual(list.teardown.ptyKillAfterClose)
  })

  it('endRun and finishSession only walk the table', () => {
    expect(callsIn(fnBody('src/main/pty-manager.ts', 'endRun')), 'endRun: a release goes in the table, not here').toEqual(list.teardown.endRun)
    expect(callsIn(fnBody('src/main/pty-manager.ts', 'finishSession')), 'finishSession: a release goes in the table, not here').toEqual(list.teardown.finishSession)
  })
})

describe('C. rows: the fixed rows only fall', () => {
  it('fixedRows is the number of rows of RELEASE_ROWS that are not held', () => {
    const rows = releaseRows()
    expect(rows.length, 'the table read').toBeGreaterThan(0)
    expect(rows.filter((r) => !r.held).length, 'a new row is a held row, or this number changes in review').toBe(list.fixedRows)
  })
})

describe('D. doors named after the second provider: a closed list until S2.11', () => {
  const named = (s: string): boolean => s.toLowerCase().includes(SECOND)
  const exported = (top: AstNode): AstNode | null => (top.type === 'ExportNamedDeclaration' ? (top.declaration as AstNode | null) : null)
  /** The members of interface `name` in `file` named after the second provider, and each method's parameters so named. */
  const membersOf = (file: string, name: string): string[] => {
    const decl = programOf(readSource(file)).map((t) => exported(t) ?? t)
      .find((d) => d.type === 'TSInterfaceDeclaration' && (d.id as AstNode).name === name)
    expect(decl, `${file} declares ${name}`).toBeDefined()
    const out: string[] = []
    for (const m of ((decl!.body as AstNode).body as AstNode[])) {
      const member = (m.key as AstNode | undefined)?.name as string | undefined
      if (member === undefined) continue
      if (named(member)) out.push(`${name}.${member}`)
      for (const p of (m.parameters as AstNode[] | undefined) ?? []) {
        if (p.type === 'Identifier' && named(p.name as string)) out.push(`${name}.${member}(${p.name as string})`)
      }
    }
    return out
  }

  it('the doors named after the second provider are the listed ones', () => {
    const bindings = 'src/main/sessions/launch-bindings.ts'
    const exports: string[] = []
    for (const top of programOf(readSource(bindings))) {
      const d = exported(top)
      if (d?.type === 'FunctionDeclaration' && named((d.id as AstNode).name as string)) exports.push(`launch-bindings.${(d.id as AstNode).name as string}`)
      if (d?.type === 'VariableDeclaration') {
        for (const v of d.declarations as Array<{ id: AstNode }>) if (v.id.type === 'Identifier' && named(v.id.name as string)) exports.push(`launch-bindings.${v.id.name as string}`)
      }
    }
    const doors = [
      ...membersOf('src/main/providers/types.ts', 'LifecycleCore'),
      ...membersOf('src/main/providers/types.ts', 'LocalLaunchCore'),
      ...membersOf(bindings, 'LaunchBindingPorts'),
      ...exports,
    ].map(toList)
    const listed = list.doors ?? []
    expect(doors.filter((d) => !listed.includes(d)), 'a door named after the second provider was added: name it for what it does, ' +
      'for any provider; one that must keep the name until S2.11 is added to the list, for review').toEqual([])
    expect(listed.filter((d) => !doors.includes(d)), 'a listed door is renamed or gone: take it off the list').toEqual([])
  })
})
