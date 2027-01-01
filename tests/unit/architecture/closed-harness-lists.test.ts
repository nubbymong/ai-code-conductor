// Lists of the assistants written out are counted, file by file.
//
// Adding an assistant should change no file of the app. A name check is one way
// a file stands in the way (provider-name-ratchet.test.ts counts those); a
// list that has to name every assistant is another, and no name check shows it:
// `Record<ProviderId, ...>` does not compile until it has an entry for a new
// id, and `'claude' | 'codex'` never takes one. The cure is the same: the
// assistant's package says its own value, and the app asks the registry.
//
// WHERE: the files the provider-name ratchet counts, read through the same
// reader (tests/helpers/source-reader.ts): every .ts and .tsx file under
// src/main, src/renderer, src/shared and src/preload outside the provider
// packages. The packages are read for the types and constants they export.
//
// WHAT IS COUNTED, each one where it stands (two on a line are two). The source
// is parsed, so comments and strings that only mention an id count nothing.
//
//  - table: a `Record` or a mapped type whose keys are an assistant id type,
//    through `Partial`, `satisfies`, `extends` or an alias. An id type is one
//    of the names in ID_TYPES, or any alias that comes to one: declared here,
//    imported (under any name), re-exported, a union that holds one, a
//    `(typeof LIST)[number]` or `keyof typeof TABLE` over a constant of ids, a
//    member looked up on a type (`View['providerId']`), a template over one, or
//    an alias that hands its parameter to a `Record` and is given one.
//  - union: a union that names two ids or more as literal types.
//  - list: an array or a tuple written with two ids or more; a list of entries
//    that names two or more, each once, by `id`, `provider`, `providerId`,
//    `harness`, `agent`, `value` or `key` (or as the first of a pair); an enum
//    with two ids as values.
//  - key: a member named by an id other than the default one (`codex:`,
//    `codex?:`, `'codex':`, `[CODEX]:`, a shorthand, a destructured name, a JSX
//    prop), in an object or a type. The default assistant's key is not counted:
//    a list that closes over the assistants names another one too.
//
// WHAT IS NOT COUNTED: reading a member by an id (`caps.codex`), one id on its
// own, ids built from something else, a list of the ids made from PROVIDER_IDS,
// and anything in a file that is not TypeScript.
//
// EACH FILE HAS ITS NUMBER in tests/wp1/closed-harness-lists.json, as it stands.
// A file above it fails, and so does a file that had none: every list in that
// file is named with its line. A file below its number fails too, asking for
// the number to be lowered, so the numbers only go down. Two lists are kept for
// good, each with its reason (`kept`): no other may be added there.
//
// Reads source files only; nothing is started.
import { describe, it, expect } from 'vitest'
import { parse } from '@babel/parser'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { isCounted, LEFT_OUT, readSource, readSources, type Source } from '../../helpers/source-reader'

const NUMBERS_FILE = 'tests/wp1/closed-harness-lists.json'
/** The type names that stand for an assistant's id. */
const ID_TYPES: ReadonlySet<string> = new Set(['ProviderId', 'AgentId', 'ModelProvider', 'TkProvider', 'SentinelProvider', 'AskConductorProvider'])
/** Constants that hold the ids, named here because their value is not written as a list. */
const ID_LISTS: ReadonlySet<string> = new Set(['PROVIDER_IDS', 'PROVIDER_ID_ORDER'])
const IDS: ReadonlySet<string> = new Set(PROVIDER_IDS)
/** The ids whose name as a member counts. */
const KEY_IDS: ReadonlySet<string> = new Set(PROVIDER_IDS.filter((id) => id !== DEFAULT_PROVIDER_ID))
/** The members that say which assistant an entry of a list is. */
const ENTRY_MEMBERS: ReadonlySet<string> = new Set(['id', 'provider', 'providerId', 'harness', 'agent', 'value', 'key'])
/** Types that give back the ids they are handed. */
const SAME_IDS: ReadonlySet<string> = new Set(['NonNullable', 'Exclude', 'Extract', 'Readonly', 'Required'])

type Kind = 'table' | 'union' | 'list' | 'key'
const KIND_TEXT: Readonly<Record<Kind, string>> = {
  table: 'a table keyed by the assistant ids',
  union: 'a union of the ids',
  list: 'a list of the ids',
  key: 'a member named by an id',
}
const INSTEAD = 'let each assistant\'s package say its own value and ask the registry for it'

interface Site { line: number; kind: Kind }
type Found = ReadonlyArray<{ file: string; sites: readonly Site[] }>

// ── The parsed source ───────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any

const SKIPPED: ReadonlySet<string> = new Set(['loc', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments'])

function walk(node: Node, visit: (n: Node) => void): void {
  visit(node)
  for (const key of Object.keys(node)) {
    if (SKIPPED.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, visit) } else if (v && typeof v.type === 'string') walk(v, visit)
  }
}

/** A type's declaration, and the file it is in. */
interface Decl { file: string; node: Node; params: string[] }
/** A name that comes from another file. */
interface Link { spec: string; from: string }
/** What one file declares, takes and hands on. */
interface Facts {
  file: string
  ast: Node
  types: Map<string, Decl>
  constants: Map<string, Node>
  imports: Map<string, Link>
  handedOn: Map<string, Link | string>
  stars: string[]
}

const nameOf = (n: Node): string => (n.type === 'Identifier' ? n.name : n.type === 'StringLiteral' ? n.value : n.type === 'TSQualifiedName' ? n.right.name : '')
const argsOf = (n: Node): Node[] => (n.typeParameters ?? n.typeArguments)?.params ?? []

function factsOf({ file, text }: Source): Facts {
  const ast = parse(text, { sourceType: 'module', plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] }).program
  const facts: Facts = { file, ast, types: new Map(), constants: new Map(), imports: new Map(), handedOn: new Map(), stars: [] }
  walk(ast, (n) => {
    if (n.type === 'TSTypeAliasDeclaration' || n.type === 'TSInterfaceDeclaration') {
      const params = (n.typeParameters?.params ?? []).map((p: Node) => (typeof p.name === 'string' ? p.name : p.name.name))
      facts.types.set(n.id.name, { file, node: n.type === 'TSInterfaceDeclaration' ? n.body : n.typeAnnotation, params })
    } else if (n.type === 'ImportDeclaration') {
      for (const s of n.specifiers) if (s.type === 'ImportSpecifier') facts.imports.set(s.local.name, { spec: n.source.value, from: nameOf(s.imported) })
    } else if (n.type === 'ExportNamedDeclaration') {
      for (const s of n.specifiers ?? []) {
        if (s.type !== 'ExportSpecifier') continue
        facts.handedOn.set(nameOf(s.exported), n.source ? { spec: n.source.value, from: nameOf(s.local) } : nameOf(s.local))
      }
    } else if (n.type === 'ExportAllDeclaration') facts.stars.push(n.source.value)
  })
  // A constant is a file's own, at its top level: one inside a function is not what another place means by the name.
  for (const s of ast.body as Node[]) {
    const declared = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (declared?.type !== 'VariableDeclaration') continue
    for (const d of declared.declarations) if (d.id.type === 'Identifier' && d.init) facts.constants.set(d.id.name, d.init)
  }
  return facts
}

/** Every file read, by its path, with what ids and types its names come to. */
class Program {
  private readonly files = new Map<string, Facts>()

  constructor(sources: ReadonlyArray<Source>) {
    for (const s of sources) this.files.set(s.file, factsOf(s))
  }

  private module(from: string, spec: string): Facts | undefined {
    if (!spec.startsWith('.')) return undefined
    const parts = from.split('/').slice(0, -1)
    for (const p of spec.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
    const base = parts.join('/')
    return this.files.get(`${base}.ts`) ?? this.files.get(`${base}.tsx`) ?? this.files.get(`${base}/index.ts`) ?? this.files.get(base)
  }

  /** What `name`, as `file` writes it, was declared as: a type or a constant. Followed through imports and re-exports. */
  private find<T>(file: string, name: string, pick: (f: Facts) => Map<string, T>, seen = new Set<string>()): { at: Facts; value: T; name: string } | null {
    const f = this.files.get(file)
    if (!f || seen.has(`${file}#${name}`)) return null
    seen.add(`${file}#${name}`)
    const own = pick(f).get(name)
    if (own !== undefined) return { at: f, value: own, name }
    const link = f.imports.get(name) ?? f.handedOn.get(name)
    if (typeof link === 'string') return this.find(file, link, pick, seen)
    if (link) {
      const target = this.module(file, link.spec)
      return target ? this.find(target.file, link.from, pick, seen) : null
    }
    for (const star of f.stars) {
      const target = this.module(file, star)
      const hit = target ? this.find(target.file, name, pick, seen) : null
      if (hit) return hit
    }
    return null
  }

  private typeAt(file: string, name: string): Decl | null {
    return this.find(file, name, (f) => f.types)?.value ?? null
  }

  /** The name `file` knows as `name` is one of the id type names, or was imported from one. */
  private isSeed(file: string, name: string): boolean {
    return ID_TYPES.has(name) || ID_TYPES.has(this.files.get(file)?.imports.get(name)?.from ?? '')
  }

  /** The id a value comes to: a string literal, or a constant set to one. */
  idOf(file: string, node: Node, depth = 0): string | null {
    if (!node || depth > 4) return null
    if (node.type === 'StringLiteral') return IDS.has(node.value) ? node.value : null
    if (node.type === 'TemplateLiteral') return node.expressions.length === 0 && IDS.has(node.quasis[0].value.cooked) ? node.quasis[0].value.cooked : null
    if (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' || node.type === 'TSNonNullExpression') return this.idOf(file, node.expression, depth + 1)
    if (node.type === 'Identifier') {
      const hit = this.find(file, node.name, (f) => f.constants)
      return hit ? this.idOf(hit.at.file, hit.value, depth + 1) : null
    }
    // A schema's own spelling of a literal: z.literal('codex').
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && nameOf(node.callee.property) === 'literal') return this.idOf(file, node.arguments[0], depth + 1)
    return null
  }

  /** A constant that holds the ids: a list of them, or a table keyed by them. */
  private holdsIds(file: string, name: string): boolean {
    if (ID_LISTS.has(name)) return true
    const hit = this.find(file, name, (f) => f.constants)
    if (!hit) return false
    // One of the named ones, taken under another name.
    if (ID_LISTS.has(hit.name)) return true
    let init = hit.value as Node
    while (init.type === 'TSAsExpression' || init.type === 'TSSatisfiesExpression') init = init.expression
    if (init.type === 'CallExpression' && init.arguments.length === 1) init = init.arguments[0]
    const ids = init.type === 'ArrayExpression'
      ? init.elements.map((e: Node) => this.idOf(hit.at.file, e))
      : init.type === 'ObjectExpression' ? init.properties.map((p: Node) => (p.key && IDS.has(nameOf(p.key)) ? nameOf(p.key) : null)) : []
    return new Set(ids.filter(Boolean)).size >= 2
  }

  /** Whether a type node, written in `file`, is an assistant id type. */
  isIdType(file: string, node: Node, seen = new Set<Node>()): boolean {
    if (!node || seen.has(node)) return false
    seen.add(node)
    const again = (n: Node, where = file): boolean => this.isIdType(where, n, seen)
    switch (node.type) {
      case 'TSTypeReference': {
        const name = nameOf(node.typeName)
        if (this.isSeed(file, name)) return true
        const decl = this.typeAt(file, name)
        if (decl) return again(decl.node, decl.file)
        return SAME_IDS.has(name) && again(argsOf(node)[0])
      }
      case 'TSImportType':
        return !!node.qualifier && ID_TYPES.has(nameOf(node.qualifier))
      case 'TSParenthesizedType':
        return again(node.typeAnnotation)
      case 'TSUnionType':
        return idLiterals(node).size >= 2 || node.types.some((t: Node) => again(t))
      case 'TSIntersectionType':
        return node.types.some((t: Node) => again(t))
      case 'TSTypeOperator': {
        const q = node.typeAnnotation
        return node.operator === 'keyof' && q.type === 'TSTypeQuery' && this.holdsIds(file, nameOf(q.exprName))
      }
      case 'TSLiteralType':
        return node.literal.type === 'TemplateLiteral' && node.literal.expressions.some((t: Node) => again(t))
      case 'TSTemplateLiteralType':
        return node.types.some((t: Node) => again(t))
      case 'TSIndexedAccessType': {
        let object = node.objectType
        while (object.type === 'TSParenthesizedType') object = object.typeAnnotation
        if (object.type === 'TSTypeQuery') return node.indexType.type === 'TSNumberKeyword' && this.holdsIds(file, nameOf(object.exprName))
        const index = node.indexType
        if (index.type !== 'TSLiteralType' || object.type !== 'TSTypeReference') return false
        const decl = this.typeAt(file, nameOf(object.typeName))
        const members: Node[] = decl?.node.members ?? decl?.node.body ?? []
        const member = members.find((m) => m.type === 'TSPropertySignature' && nameOf(m.key) === index.literal.value)
        return !!member?.typeAnnotation && again(member.typeAnnotation.typeAnnotation, decl!.file)
      }
      default:
        return false
    }
  }

  /** An alias that keys a table by one of its own parameters: which one. */
  private tableParameter(decl: Decl): number {
    const key = decl.node.type === 'TSTypeReference' && nameOf(decl.node.typeName) === 'Record' ? argsOf(decl.node)[0]
      : decl.node.type === 'TSMappedType' ? decl.node.constraint ?? decl.node.typeParameter?.constraint : null
    return key?.type === 'TSTypeReference' ? decl.params.indexOf(nameOf(key.typeName)) : -1
  }

  /** Every list written out in one file. */
  sitesIn(file: string): Site[] {
    const out: Site[] = []
    /** Unions that are a table's keys: the table is the one thing there. */
    const keys = new Set<Node>()
    const add = (n: Node, kind: Kind): void => { out.push({ line: n.loc.start.line, kind }) }
    const table = (n: Node, key: Node): void => {
      if (!this.isIdType(file, key)) return
      add(n, 'table')
      let k = key
      while (k.type === 'TSParenthesizedType') k = k.typeAnnotation
      keys.add(k)
    }
    walk(this.files.get(file)!.ast, (n) => {
      switch (n.type) {
        case 'TSTypeReference': {
          const name = nameOf(n.typeName)
          const args = argsOf(n)
          if (!args.length) return
          if (name === 'Record') return table(n, args[0])
          const decl = this.typeAt(file, name)
          const at = decl ? this.tableParameter(decl) : -1
          if (at >= 0 && args[at]) table(n, args[at])
          return
        }
        case 'TSExpressionWithTypeArguments':
        case 'TSInterfaceHeritage':
        case 'TSClassImplements':
          if (nameOf(n.expression) === 'Record' && argsOf(n)[0]) table(n, argsOf(n)[0])
          return
        case 'TSMappedType':
          return table(n, n.constraint ?? n.typeParameter?.constraint)
        case 'TSUnionType':
          if (!keys.has(n) && idLiterals(n).size >= 2) add(n, 'union')
          return
        case 'ArrayExpression':
          if (this.isIdList(file, n.elements)) add(n, 'list')
          return
        case 'TSTupleType': {
          const ids = n.elementTypes.map((t: Node) => (t.type === 'TSNamedTupleMember' ? t.elementType : t)).filter((t: Node) => t.type === 'TSLiteralType' && IDS.has(t.literal.value))
          if (new Set(ids.map((t: Node) => t.literal.value)).size >= 2) add(n, 'list')
          return
        }
        case 'TSEnumDeclaration': {
          const values = (n.members ?? n.body.members).map((m: Node) => this.idOf(file, m.initializer)).filter(Boolean)
          if (new Set(values).size >= 2) add(n, 'list')
          return
        }
        case 'ObjectProperty':
        case 'ObjectMethod':
        case 'ClassProperty':
        case 'ClassMethod':
        case 'ClassAccessorProperty':
        case 'TSPropertySignature':
        case 'TSMethodSignature': {
          const name = n.computed ? this.idOf(file, n.key) : nameOf(n.key)
          if (name && KEY_IDS.has(name)) add(n.key, 'key')
          return
        }
        case 'TSEnumMember':
          if (KEY_IDS.has(nameOf(n.id))) add(n, 'key')
          return
        case 'JSXAttribute':
          if (KEY_IDS.has(n.name.name)) add(n, 'key')
          return
        default:
      }
    })
    return out.sort((a, b) => a.line - b.line)
  }

  /** An array's elements as a list of the assistants: ids themselves, or one entry for each. */
  private isIdList(file: string, elements: Node[]): boolean {
    const plain = elements.map((e) => (e && e.type !== 'SpreadElement' ? this.idOf(file, e) : null)).filter(Boolean)
    if (new Set(plain).size >= 2) return true
    const entries = elements.flatMap((e) => {
      if (e?.type === 'ArrayExpression') return [this.idOf(file, e.elements[0])]
      if (e?.type !== 'ObjectExpression') return []
      return [e.properties.filter((p: Node) => p.type === 'ObjectProperty' && ENTRY_MEMBERS.has(nameOf(p.key))).map((p: Node) => this.idOf(file, p.value)).find(Boolean) ?? null]
    }).filter(Boolean)
    // Each named once: a long list of things each tagged with an assistant is not a list of the assistants.
    return new Set(entries).size >= 2 && new Set(entries).size === entries.length
  }
}

/** The ids a union names as literal types. */
function idLiterals(union: Node): Set<string> {
  const out = new Set<string>()
  for (let t of union.types) {
    while (t.type === 'TSParenthesizedType') t = t.typeAnnotation
    if (t.type === 'TSLiteralType' && IDS.has(t.literal.value)) out.add(t.literal.value)
  }
  return out
}

/** Every counted file that holds a list, with where each one stands. `sources` holds the files only read too. */
function scanTexts(sources: ReadonlyArray<Source>): Found {
  const program = new Program(sources)
  return sources.filter((s) => isCounted(s.file))
    .map((s) => ({ file: s.file, sites: program.sitesIn(s.file) }))
    .filter((f) => f.sites.length > 0)
    .sort((a, b) => (a.file < b.file ? -1 : 1))
}

// ── The numbers ─────────────────────────────────────────────────────────────

const listed = JSON.parse(readSource(NUMBERS_FILE)) as {
  schema: string
  note: string
  kept: Record<string, { lists: number; why: string }>
  files: Record<string, number>
}
/** The two lists that stay for good. Another one needs this test changed, with its reason. */
const KEPT_FILES = ['src/renderer/components/SettingsPage.tsx', 'src/renderer/components/orchestration-preview/scenario.ts']

const many = (n: number): string => `${n} list${n === 1 ? '' : 's'} of the assistants written out`

/** Everything that is off its number, each with what to do; none when every file is on its own. */
function problems(found: Found, numbers: Readonly<Record<string, number>>): string[] {
  const out: string[] = []
  for (const { file, sites } of found) {
    const cap = Object.hasOwn(numbers, file) ? numbers[file] : 0
    const n = sites.length
    if (n === cap) continue
    if (n < cap) { out.push(`${file}: ${many(n)}, and its number is ${cap}: lower its number to ${n}`); continue }
    const had = cap ? `its number is ${cap}` : 'it had none'
    out.push([`${file}: ${many(n)}, and ${had}: ${INSTEAD}. Never raise a number and never add a file. The lists in it:`,
      ...sites.map((s) => `  ${file}:${s.line} (${KIND_TEXT[s.kind]})`)].join('\n'))
  }
  const seen = new Set(found.map((f) => f.file))
  for (const file of Object.keys(numbers)) if (!seen.has(file)) out.push(`${file}: no list is left in it: take it out of ${NUMBERS_FILE}`)
  return out
}

const countsOf = (found: Found): Record<string, number> => Object.fromEntries(found.map((f) => [f.file, f.sites.length]))

describe('lists of the assistants written out in the app, file by file', () => {
  const sources = readSources()
  const found = scanTexts(sources)

  it('reads the folders the name ratchet reads, and counts no provider package', () => {
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter((f) => LEFT_OUT.some((l) => f.file.startsWith(l)))).toEqual([])
    for (const scope of ['src/main/', 'src/renderer/', 'src/shared/']) expect(found.some((f) => f.file.startsWith(scope)), scope).toBe(true)
    // The id types it starts from are still declared somewhere: a renamed one would be counted by nothing.
    const declared = sources.map((s) => s.text).join('\n')
    for (const name of ID_TYPES) expect(new RegExp(`\\btype ${name}\\b`).test(declared), `${name} is declared nowhere: take it out of ID_TYPES`).toBe(true)
  })

  it('no file is above its number, no file has gained its first list, and each number follows its count down', () => {
    const off = problems(found, listed.files)
    const total = found.reduce((t, f) => t + f.sites.length, 0)
    expect(off, `${off.join('\n')}\n\nThe numbers as they stand (${NUMBERS_FILE}, "files"; ${total} lists in ${found.length} files):\n${JSON.stringify(countsOf(found), null, 2)}`).toEqual([])
  })

  it('the numbers file is well formed, and keeps for good only the two lists named here, each with its reason', () => {
    expect(listed.schema).toBe('closed-harness-lists/1')
    expect(Object.keys(listed).sort()).toEqual(['files', 'kept', 'note', 'schema'])
    for (const [file, n] of Object.entries(listed.files)) {
      expect(Number.isInteger(n) && n > 0, `${file}: a file is listed with 1 or more, or not at all`).toBe(true)
      expect(isCounted(file), `${file} is not a file that is counted`).toBe(true)
    }
    expect(Object.keys(listed.kept).sort()).toEqual(KEPT_FILES)
    for (const [file, { lists, why }] of Object.entries(listed.kept)) {
      expect(lists, file).toBe(1)
      expect(why.length, `${file}: say why it stays`).toBeGreaterThan(20)
      expect(listed.files[file] ?? 0, `${file}: a kept list is still one of its file's number`).toBeGreaterThanOrEqual(lists)
    }
  })
})

describe('each way of writing a list of the assistants is counted', () => {
  const [first, second = first] = PROVIDER_IDS
  /** The id type and a list of the ids, as the app declares them, in a file that is only read. */
  const ids: Source = {
    file: 'src/main/providers/ids-fixture.ts',
    text: `export type ProviderId = '${first}' | '${second}'\nexport const ORDER = ['${first}', '${second}'] as const\nexport const SECOND = '${second}'\nexport interface View { providerId: ProviderId }\nexport const PROVIDER_IDS = sorted(x)\n`,
  }
  const barrel: Source = { file: 'src/main/providers/index-fixture.ts', text: `export * from './ids-fixture'\nexport type { ProviderId as Who } from './ids-fixture'\n` }
  const kindsIn = (text: string, file = 'src/shared/a.ts', ...more: Source[]): Kind[] => (scanTexts([ids, barrel, ...more, { file, text }]).find((f) => f.file === file)?.sites ?? []).map((s) => s.kind)
  const from = (names: string, spec = '../main/providers/ids-fixture'): string => `import type { ${names} } from '${spec}'\n`

  it.each<[string, string, Kind[]]>([
    ['a Record over an id type', `${from('ProviderId')}const a: Record<ProviderId, string> = x`, ['table']],
    ['a partial one, under Readonly', `${from('ProviderId')}let a: Readonly<Partial<Record<ProviderId, string>>>`, ['table']],
    ['after satisfies', `${from('ProviderId')}const a = x satisfies Record<ProviderId, string>`, ['table']],
    ['an interface that extends one', `${from('ProviderId')}interface A extends Record<ProviderId, string> {}`, ['table']],
    ['a mapped type', `${from('ProviderId')}type A = { [K in ProviderId]?: string }`, ['table']],
    ['an id type imported under another name', `${from('ProviderId as P')}let a: Record<P, string>`, ['table']],
    ['one handed on by another file', `${from('Who', '../main/providers/index-fixture')}let a: Record<Who, string>`, ['table']],
    ['an alias of an id type', `${from('ProviderId')}type Tab = ProviderId | 'terminal'\nlet a: Record<Tab, string>`, ['table']],
    ['an alias declared in another file', `import type { Tab } from './tab'\nlet a: Record<Tab, string>`, ['table']],
    ['an alias that keys a table by its parameter', `${from('ProviderId')}type By<K extends string> = Record<K, number>\nlet a: By<ProviderId>`, ['table']],
    ['a member looked up on a type', `${from('View')}let a: Record<View['providerId'], string>`, ['table']],
    ['a type taken from a list of ids', `import { ORDER } from '../main/providers/ids-fixture'\nlet a: Record<typeof ORDER[number], string>`, ['table']],
    ['the id list the app builds', `let a: Record<(typeof PROVIDER_IDS)[number], string>`, ['table']],
    ['the id list, imported under another name', `import { PROVIDER_IDS as ALL } from '../main/providers/index-fixture'\nlet a: Record<(typeof ALL)[number], string>`, ['table']],
    ['a template over an id type', `${from('ProviderId')}let a: Record<\`\${ProviderId}Options\`, string>`, ['table']],
    ['a table keyed by a union of the ids', `let a: Record<'${first}' | '${second}', string>`, ['table']],
    ['a union of the ids', `type A = '${first}' | '${second}' | 'none'`, ['union']],
    ['a union in a parameter', `function f(a: ('${second}' | '${first}')[]) {}`, ['union']],
    ['a list', `const a = ['${first}', '${second}']`, ['list']],
    ['a list built with a constant', `import { SECOND } from '../main/providers/ids-fixture'\nconst a = new Set(['${first}', SECOND])`, ['list']],
    ['a schema list', `const a = z.enum(['${first}', '${second}'])`, ['list']],
    ['a tuple type', `let a: ['${first}', '${second}']`, ['list']],
    ['a list of entries', `const a = [{ id: '${first}' }, { id: '${second}' }, { id: 'terminal' }]`, ['list']],
    ['a list of pairs', `const a = new Map([['${first}', 1], ['${second}', 2]])`, ['list']],
    ['an enum', `enum A { One = '${first}', Two = '${second}' }`, ['list']],
    ['a key', `const a = { ${first}: 1, ${second}: 2 }`, ['key']],
    ['an optional member of a type', `interface A { ${second}?: string }`, ['key']],
    ['a quoted key', `const a = { '${second}': 1 }`, ['key']],
    ['a key named by a constant', `import { SECOND } from '../main/providers/ids-fixture'\nconst a = { [SECOND]: 1 }`, ['key']],
    ['a shorthand', `const a = { ${second} }`, ['key']],
    ['a destructured name', `const { ${second}: a } = caps`, ['key']],
  ])('%s', (_name, text, kinds) => {
    const tab: Source = { file: 'src/shared/tab.ts', text: `${from('ProviderId')}export type Tab = ProviderId` }
    expect(kindsIn(text, 'src/shared/a.ts', tab)).toEqual(kinds)
  })

  it('a list written as a JSX prop, and a prop named by an id', () => {
    expect(kindsIn(`export const V = () => <Menu of={['${first}', '${second}']} ${second}={true} />`, 'src/renderer/a.tsx')).toEqual(['list', 'key'])
  })

  it('what names no list is not counted', () => {
    const text = [
      `// Record<ProviderId, string> and '${first}' | '${second}' in a comment`,
      `const said = "['${first}', '${second}']"`,
      `let a: Record<string, string>`,
      `const one = ['${second}']`,
      `let b: '${second}' | 'terminal'`,
      `const c = caps.${second} ?? { ${second}Options: 1, ${first}: 2 }`,
      `const tips = [{ id: '${first}' }, { id: '${first}' }, { id: '${second}' }]`,
      `let d: Record<View['name'], string>`,
      `const all = [...PROVIDER_IDS, 'terminal']`,
    ].join('\n')
    expect(kindsIn(`${from('View')}${text}`)).toEqual([])
    // Its own provider package may name them all.
    expect(kindsIn(`const a = ['${first}', '${second}']`, `src/renderer/providers/${second}/a.ts`)).toEqual([])
  })
})

describe('what a file off its number is told', () => {
  const found: Found = [{ file: 'src/main/a.ts', sites: [{ line: 3, kind: 'table' }, { line: 9, kind: 'union' }] }]

  it('on its number: nothing', () => {
    expect(problems(found, { 'src/main/a.ts': 2 })).toEqual([])
  })

  it('above it, or with its first list: the file, each line and what to do', () => {
    const lines = `  src/main/a.ts:3 (${KIND_TEXT.table})\n  src/main/a.ts:9 (${KIND_TEXT.union})`
    expect(problems(found, { 'src/main/a.ts': 1 })).toEqual([`src/main/a.ts: ${many(2)}, and its number is 1: ${INSTEAD}. Never raise a number and never add a file. The lists in it:\n${lines}`])
    expect(problems(found, {})).toEqual([`src/main/a.ts: ${many(2)}, and it had none: ${INSTEAD}. Never raise a number and never add a file. The lists in it:\n${lines}`])
  })

  it('below it, or with none left: lower the number, or take the file out', () => {
    expect(problems(found, { 'src/main/a.ts': 3, 'src/main/b.ts': 1 })).toEqual([
      `src/main/a.ts: ${many(2)}, and its number is 3: lower its number to 2`,
      `src/main/b.ts: no list is left in it: take it out of ${NUMBERS_FILE}`,
    ])
  })
})
