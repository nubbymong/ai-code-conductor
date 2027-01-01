// Places that write the assistants out are counted, file by file.
//
// Adding an assistant should change no file of the app. A name check is one way
// a file stands in the way (provider-name-ratchet.test.ts counts those); a
// place that has to name every assistant is another, and no name check shows
// it: `Record<ProviderId, ...>` does not compile until it has an entry for a
// new id, `'claude' | 'codex'` never takes one, and `claudeVersion` beside
// `codexVersion` has no room for a third. The cure is the same: the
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
//    `(typeof LIST)[number]` or `keyof typeof TABLE` over a constant of ids,
//    `keyof` a type with members named by two ids, a member looked up on a type
//    (`View['providerId']`), a template over one, or an alias that hands its
//    parameter to a `Record` (inside `Partial`, `Readonly` or `Required` too)
//    and is given one, or has one as that parameter's default.
//    Not a constant typed `Partial<Record<...>>` whose object literal names no
//    id and which the file does not fill by an id further on: it has an entry
//    for no assistant, so a new one needs none.
//  - union: a union that names two ids or more as literal types, or whose
//    object types say two of them in a member named as an entry's is (below):
//    `{ provider: 'claude' } | { provider: 'codex' }`.
//  - list: an array or a tuple written with two ids or more; a list of entries
//    that names two or more, each once, by `id`, `provider`, `providerId`,
//    `harness`, `agent`, `value` or `key`, as the first of a pair, or as the
//    first thing a call is given (`row('claude')`); an object whose values
//    come to two ids or more; elements side by side (one behind a condition
//    too) whose attributes say two or more; an enum with two ids as values.
//  - key: a member named by an id other than the default one (`codex:`,
//    `codex?:`, `'codex':`, `[CODEX]:`, a shorthand, a destructured name, a JSX
//    prop), in an object or a type. The default assistant's key is not counted:
//    a list that closes over the assistants names another one too.
//  - pair: names that are the same but for an id inside them (claudeVersion
//    and codexVersion, xClaude and xCodex), as members of one interface, type
//    literal, class or object literal, or as strings of one union
//    ('claude_review' | 'codex_review'). One for each such pair, by numbers of
//    their own, so that neither count hides in the other.
//
// WHAT IS NOT COUNTED: reading a member by an id (`caps.codex`), one id on its
// own, ids built from something else (a split string, a `Map` filled with
// `.set`, a key worked out), a list filled a piece at a time (one push, or one
// spread, for each assistant), elements that say an id from inside a wrapper of
// their own or as entries of an array, a list of the ids made from PROVIDER_IDS, names
// that differ by an id and are not members of one thing or strings of one
// union (two constants, two parameters, two destructured names, two JSX
// attributes, two strings of an array), a member an interface takes from one it
// extends, and anything in a file that is not TypeScript.
//
// EACH FILE HAS ITS NUMBERS in tests/wp1/closed-harness-lists.json, as it
// stands: under "files" for the first four, under "pairs" for the pairs. A file
// above a number fails, and so does a file that had none: every place in that
// file is named with its line. A file below its number fails too, asking for
// the number to be lowered, so the numbers only go down. A few places are kept
// for good, each with its reason (`kept`): no other may be added there.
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
/** Types that keep a table's keys as they are. */
const KEEPS_KEYS: ReadonlySet<string> = new Set(['Partial', 'Readonly', 'Required'])
/** An id inside a longer name, as it is written there: codex, Codex or CODEX. */
const ID_INSIDE = new RegExp(PROVIDER_IDS.flatMap((id) => [id, id[0].toUpperCase() + id.slice(1), id.toUpperCase()]).join('|'), 'g')

type Kind = 'table' | 'union' | 'list' | 'key' | 'pair'
const KIND_TEXT: Readonly<Record<Kind, string>> = {
  table: 'a table keyed by the assistant ids',
  union: 'a union of the ids',
  list: 'a list of the ids',
  key: 'a member named by an id',
  pair: 'a pair of names with an id inside',
}
const INSTEAD = 'let each assistant\'s package say its own value and ask the registry for it'

/** One place. `names` are the ones of a pair, for the failure to say. */
interface Site { line: number; kind: Kind; names?: readonly string[] }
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

/** A type's declaration, the file it is in, and what each of its parameters is when none is given. */
interface Decl { file: string; node: Node; params: string[]; defaults: Node[] }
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

/** The file parsed. A file the parser cannot read is named, with what to do: nothing in it would be counted. */
function parsed({ file, text }: Source): Node {
  try {
    return parse(text, { sourceType: 'module', plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] }).program
  } catch (err) {
    throw new Error(`${file}: the list reader cannot parse it: ${(err as Error).message}. Add the parser plugin it names in parsed.`)
  }
}

function factsOf(source: Source): Facts {
  const { file } = source
  const ast = parsed(source)
  const facts: Facts = { file, ast, types: new Map(), constants: new Map(), imports: new Map(), handedOn: new Map(), stars: [] }
  walk(ast, (n) => {
    if (n.type === 'TSTypeAliasDeclaration' || n.type === 'TSInterfaceDeclaration') {
      const params = (n.typeParameters?.params ?? []).map((p: Node) => (typeof p.name === 'string' ? p.name : p.name.name))
      const defaults = (n.typeParameters?.params ?? []).map((p: Node) => p.default)
      facts.types.set(n.id.name, { file, node: n.type === 'TSInterfaceDeclaration' ? n.body : n.typeAnnotation, params, defaults })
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
        if (node.operator !== 'keyof') return false
        if (q.type === 'TSTypeQuery') return this.holdsIds(file, nameOf(q.exprName))
        // The names of a type that has a member for each of two assistants or more.
        if (q.type !== 'TSTypeReference') return false
        const decl = this.typeAt(file, nameOf(q.typeName))
        const members: Node[] = decl?.node.members ?? decl?.node.body ?? []
        return new Set(members.map((m) => (m.key ? nameOf(m.key) : '')).filter((n) => IDS.has(n))).size >= 2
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
    let body = decl.node
    while (body && (body.type === 'TSParenthesizedType' || (body.type === 'TSTypeReference' && KEEPS_KEYS.has(nameOf(body.typeName))))) {
      body = body.type === 'TSParenthesizedType' ? body.typeAnnotation : argsOf(body)[0]
    }
    const key = body?.type === 'TSTypeReference' && nameOf(body.typeName) === 'Record' ? argsOf(body)[0]
      : body?.type === 'TSMappedType' ? body.constraint ?? body.typeParameter?.constraint : null
    return key?.type === 'TSTypeReference' ? decl.params.indexOf(nameOf(key.typeName)) : -1
  }

  /**
   * The `Record` of a constant typed `Partial<Record<...>>` whose object
   * literal names no id, and which the file does not fill by an id further on: it
   * has an entry for no assistant, so a new one needs none in it. Null for any other declaration.
   */
  private spareRecord(file: string, declared: Node): Node | null {
    let type = declared.id.typeAnnotation?.typeAnnotation
    let partial = false
    while (type?.type === 'TSTypeReference' && KEEPS_KEYS.has(nameOf(type.typeName))) {
      partial ||= nameOf(type.typeName) === 'Partial'
      type = argsOf(type)[0]
    }
    if (!partial || type?.type !== 'TSTypeReference' || nameOf(type.typeName) !== 'Record') return null
    let init = declared.init
    while (init?.type === 'TSAsExpression' || init?.type === 'TSSatisfiesExpression') init = init.expression
    // Frozen, it is still that literal; what any other call gives back is not known.
    if (init?.type === 'CallExpression' && init.callee.type === 'MemberExpression' && nameOf(init.callee.object) === 'Object' && nameOf(init.callee.property) === 'freeze') init = init.arguments[0]
    if (init?.type !== 'ObjectExpression') return null
    const noId = init.properties.every((p: Node) => {
      // A spread or a key worked out could bring an id in.
      if (p.type !== 'ObjectProperty') return false
      const key = p.computed ? this.idOf(file, p.key) : nameOf(p.key)
      return !(p.computed && !key) && !IDS.has(key ?? '') && !this.idOf(file, p.value)
    })
    // Filled by name further on, it has an entry for an assistant after all.
    let filled = false
    walk(this.files.get(file)!.ast, (n) => {
      if (n.type !== 'AssignmentExpression' || n.left.type !== 'MemberExpression' || nameOf(n.left.object) !== declared.id.name) return
      if (IDS.has((n.left.computed ? this.idOf(file, n.left.property) : nameOf(n.left.property)) ?? '')) filled = true
    })
    return noId && !filled ? type : null
  }

  /** The ids the object types of a union say in a member that says which assistant. */
  private shapeIds(file: string, union: Node): Set<string> {
    const out = new Set<string>()
    const seen = new Set<Node>()
    const read = (node: Node, where: string): void => {
      if (!node || seen.has(node)) return
      seen.add(node)
      if (node.type === 'TSParenthesizedType') return read(node.typeAnnotation, where)
      if (node.type === 'TSIntersectionType') return node.types.forEach((t: Node) => read(t, where))
      if (node.type === 'TSTypeReference') {
        const decl = this.typeAt(where, nameOf(node.typeName))
        return decl ? read(decl.node, decl.file) : undefined
      }
      const members: Node[] = node.type === 'TSTypeLiteral' ? node.members : node.type === 'TSInterfaceBody' ? node.body : []
      for (const m of members) {
        if (m.type !== 'TSPropertySignature' || !ENTRY_MEMBERS.has(nameOf(m.key))) continue
        const said = m.typeAnnotation?.typeAnnotation
        if (said?.type === 'TSLiteralType' && IDS.has(said.literal.value)) out.add(said.literal.value)
      }
    }
    for (const t of union.types) read(t, file)
    return out
  }

  /** Sibling elements, one behind a condition too, whose attributes say two ids or more between them. */
  private siblingsNameIds(file: string, children: Node[]): boolean {
    const said = children
      .flatMap((c) => elementsOf(c))
      .map((c) => c.openingElement.attributes
        .filter((a: Node) => a.type === 'JSXAttribute' && a.value)
        .map((a: Node) => this.idOf(file, a.value.type === 'JSXExpressionContainer' ? a.value.expression : a.value))
        .filter(Boolean) as string[])
      .filter((ids) => ids.length > 0)
    return said.length >= 2 && new Set(said.flat()).size >= 2
  }

  /** Every place in one file that writes the assistants out, and every pair. */
  sitesIn(file: string): Site[] {
    const out: Site[] = []
    /** Unions that are a table's keys: the table is the one thing there. */
    const keys = new Set<Node>()
    /** Records that are the type of a constant naming no id (spareRecord). */
    const spared = new Set<Node>()
    const add = (n: Node, kind: Kind): void => { out.push({ line: n.loc.start.line, kind }) }
    const table = (n: Node, key: Node, where = file): void => {
      if (!this.isIdType(where, key)) return
      if (!spared.has(n)) add(n, 'table')
      let k = key
      while (k.type === 'TSParenthesizedType') k = k.typeAnnotation
      keys.add(k)
    }
    /** `Record` itself, or an alias that keys a table by a parameter: by what it is given, or by what it is when given none. */
    const reference = (n: Node, name: string, args: Node[]): void => {
      if (name === 'Record') { if (args[0]) table(n, args[0]); return }
      const decl = this.typeAt(file, name)
      const at = decl ? this.tableParameter(decl) : -1
      if (at < 0) return
      if (args[at]) table(n, args[at])
      else if (decl!.defaults[at]) table(n, decl!.defaults[at], decl!.file)
    }
    /** One place for each set of names that differ by the id inside them alone. */
    const pairs = (named: ReadonlyArray<{ name: string; node: Node }>): void => {
      for (const { node, names } of pairsAmong(named)) out.push({ line: node.loc.start.line, kind: 'pair', names })
    }
    const members = (all: Node[]): void => pairs(all.flatMap((m) => {
      if (!m.key || (m.computed && m.key.type !== 'StringLiteral')) return []
      return [{ name: m.key.type === 'PrivateName' ? m.key.id.name : nameOf(m.key), node: m.key }]
    }))
    walk(this.files.get(file)!.ast, (n) => {
      switch (n.type) {
        case 'VariableDeclaration':
          if (n.kind === 'const') for (const d of n.declarations) { const record = this.spareRecord(file, d); if (record) spared.add(record) }
          return
        case 'TSTypeReference':
          return reference(n, nameOf(n.typeName), argsOf(n))
        case 'TSExpressionWithTypeArguments':
        case 'TSInterfaceHeritage':
        case 'TSClassImplements':
          return reference(n, nameOf(n.expression), argsOf(n))
        case 'TSMappedType':
          return table(n, n.constraint ?? n.typeParameter?.constraint)
        case 'TSUnionType':
          if (!keys.has(n) && (idLiterals(n).size >= 2 || this.shapeIds(file, n).size >= 2)) add(n, 'union')
          pairs(stringsOf(n))
          return
        case 'TSInterfaceBody':
        case 'ClassBody':
          return members(n.body)
        case 'TSTypeLiteral':
          return members(n.members)
        case 'ObjectExpression': {
          members(n.properties)
          const values = n.properties.filter((p: Node) => p.type === 'ObjectProperty').map((p: Node) => this.idOf(file, p.value)).filter(Boolean)
          if (new Set(values).size >= 2) add(n, 'list')
          return
        }
        case 'JSXElement':
        case 'JSXFragment':
          if (this.siblingsNameIds(file, n.children)) add(n, 'list')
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
      // A call that is handed the id first makes an entry. A schema's z.literal is read as the id itself, above.
      if (e?.type === 'CallExpression' || e?.type === 'NewExpression' || e?.type === 'OptionalCallExpression') {
        return e.callee.type === 'MemberExpression' && nameOf(e.callee.property) === 'literal' ? [] : [this.idOf(file, e.arguments[0])]
      }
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

/** The elements a child of an element stands for: itself, or what `{when && <x />}` and `{when ? <x /> : <y />}` may draw. */
function elementsOf(node: Node): Node[] {
  if (node.type === 'JSXElement') return [node]
  if (node.type === 'JSXExpressionContainer') return elementsOf(node.expression)
  if (node.type === 'LogicalExpression') return elementsOf(node.right)
  if (node.type === 'ConditionalExpression') return [...elementsOf(node.consequent), ...elementsOf(node.alternate)]
  return []
}

/** The strings a union names as literal types. */
function stringsOf(union: Node): Array<{ name: string; node: Node }> {
  return union.types.flatMap((t: Node) => {
    while (t.type === 'TSParenthesizedType') t = t.typeAnnotation
    return t.type === 'TSLiteralType' && t.literal.type === 'StringLiteral' ? [{ name: t.literal.value, node: t }] : []
  })
}

/**
 * The sets of names that are the same but for an id of the assistants inside
 * them (claudeVersion and codexVersion, xClaude and xCodex, claude_review and
 * codex_review): where the first of each stands, and the names. A name that is
 * an id and no more is not one of them: that is a key or a union of the ids.
 */
function pairsAmong(named: ReadonlyArray<{ name: string; node: Node }>): Array<{ node: Node; names: string[] }> {
  /** By the name with each id taken out, then by the ids it held: the first name that says them. */
  const sets = new Map<string, Map<string, { name: string; node: Node }>>()
  for (const one of named) {
    if (IDS.has(one.name)) continue
    const held: string[] = []
    const rest = one.name.replace(ID_INSIDE, (id) => {
      held.push(id.toLowerCase())
      return id === id.toUpperCase() ? '<CODEX>' : id[0] === id[0].toUpperCase() ? '<Codex>' : '<codex>'
    })
    if (held.length === 0) continue
    const set = sets.get(rest) ?? new Map<string, { name: string; node: Node }>()
    if (!set.has(held.join())) set.set(held.join(), one)
    sets.set(rest, set)
  }
  return [...sets.values()].filter((set) => set.size >= 2).map((set) => ({ node: [...set.values()][0].node, names: [...set.values()].map((v) => v.name) }))
}

/** Every counted file that holds a place or a pair, with where each one stands. `sources` holds the files only read too. */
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
  pairs: { kept: Record<string, { pairs: number; why: string }>; files: Record<string, number> }
}
/** The places that stay for good. Another one needs this test changed, with its reason. */
const KEPT_FILES = ['src/renderer/components/SettingsPage.tsx', 'src/renderer/components/orchestration-preview/scenario.ts']
const KEPT_PAIR_FILES = ['src/renderer/components/orchestration-preview/scenario.ts']

/** One of the two counts: where its numbers are, which places it takes, and how it says them. */
interface Count { at: string; takes: (s: Site) => boolean; many: (n: number) => string }
const LISTS: Count = { at: '"files"', takes: (s) => s.kind !== 'pair', many: (n) => `${n} place${n === 1 ? ' that writes' : 's that write'} the assistants out` }
const PAIRS: Count = { at: '"pairs"', takes: (s) => s.kind === 'pair', many: (n) => `${n} pair${n === 1 ? '' : 's'} of names with an assistant's id inside` }

const countedBy = (found: Found, count: Count): Found =>
  found.map((f) => ({ file: f.file, sites: f.sites.filter(count.takes) })).filter((f) => f.sites.length > 0)

const where = (file: string, s: Site): string => `  ${file}:${s.line} (${KIND_TEXT[s.kind]}${s.names ? `: ${s.names.join(', ')}` : ''})`

/** Everything that is off its number, each with what to do; none when every file is on its own. */
function problems(found: Found, numbers: Readonly<Record<string, number>>, count: Count = LISTS): string[] {
  const out: string[] = []
  const mine = countedBy(found, count)
  for (const { file, sites } of mine) {
    const cap = Object.hasOwn(numbers, file) ? numbers[file] : 0
    const n = sites.length
    if (n === cap) continue
    if (n < cap) { out.push(`${file}: ${count.many(n)}, and its number under ${count.at} is ${cap}: lower its number to ${n}`); continue }
    const had = cap ? `its number under ${count.at} is ${cap}` : `it had none under ${count.at}`
    out.push([`${file}: ${count.many(n)}, and ${had}: ${INSTEAD}. Never raise a number and never add a file. In it:`,
      ...sites.map((s) => where(file, s))].join('\n'))
  }
  const seen = new Set(mine.map((f) => f.file))
  for (const file of Object.keys(numbers)) if (!seen.has(file)) out.push(`${file}: none is left in it: take it out of ${count.at} in ${NUMBERS_FILE}`)
  return out
}

const countsOf = (found: Found): Record<string, number> => Object.fromEntries(found.map((f) => [f.file, f.sites.length]))

describe('places in the app that write the assistants out, file by file', () => {
  const sources = readSources()
  const found = scanTexts(sources)
  const check = (count: Count, numbers: Readonly<Record<string, number>>): void => {
    const off = problems(found, numbers, count)
    const mine = countedBy(found, count)
    const total = mine.reduce((t, f) => t + f.sites.length, 0)
    expect(off, `${off.join('\n')}\n\nThe numbers as they stand (${NUMBERS_FILE}, ${count.at}; ${total} in ${mine.length} files):\n${JSON.stringify(countsOf(mine), null, 2)}`).toEqual([])
  }

  it('reads the folders the name ratchet reads, and counts no provider package', () => {
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter((f) => LEFT_OUT.some((l) => f.file.startsWith(l)))).toEqual([])
    for (const scope of ['src/main/', 'src/renderer/', 'src/shared/']) expect(found.some((f) => f.file.startsWith(scope)), scope).toBe(true)
    // The id types it starts from are still declared somewhere: a renamed one would be counted by nothing.
    const declared = sources.map((s) => s.text).join('\n')
    for (const name of ID_TYPES) expect(new RegExp(`\\btype ${name}\\b`).test(declared), `${name} is declared nowhere: take it out of ID_TYPES`).toBe(true)
  })

  it('no file is above its number of places, none has gained its first, and each number follows its count down', () => {
    check(LISTS, listed.files)
  })

  it('the same for the pairs of names, by their own numbers', () => {
    check(PAIRS, listed.pairs.files)
  })

  it('the numbers file is well formed, and keeps for good only the places named here, each with its reason', () => {
    expect(listed.schema).toBe('closed-harness-lists/1')
    expect(Object.keys(listed).sort()).toEqual(['files', 'kept', 'note', 'pairs', 'schema'])
    expect(Object.keys(listed.pairs).sort()).toEqual(['files', 'kept'])
    const blocks = [
      { numbers: listed.files, kept: Object.entries(listed.kept).map(([file, k]) => ({ file, n: k.lists, why: k.why })), named: KEPT_FILES },
      { numbers: listed.pairs.files, kept: Object.entries(listed.pairs.kept).map(([file, k]) => ({ file, n: k.pairs, why: k.why })), named: KEPT_PAIR_FILES },
    ]
    for (const { numbers, kept, named } of blocks) {
      for (const [file, n] of Object.entries(numbers)) {
        expect(Number.isInteger(n) && n > 0, `${file}: a file is listed with 1 or more, or not at all`).toBe(true)
        expect(isCounted(file), `${file} is not a file that is counted`).toBe(true)
      }
      expect(kept.map((k) => k.file).sort()).toEqual(named)
      for (const { file, n, why } of kept) {
        expect(n, file).toBe(1)
        expect(why.length, `${file}: say why it stays`).toBeGreaterThan(20)
        expect(numbers[file] ?? 0, `${file}: a kept place is still one of its file's number`).toBeGreaterThanOrEqual(n)
      }
    }
  })
})

describe('each way of writing the assistants out is counted', () => {
  const [first, second = first] = PROVIDER_IDS
  /** The id type and a list of the ids, as the app declares them, in a file that is only read. */
  const ids: Source = {
    file: 'src/main/providers/ids-fixture.ts',
    text: `export type ProviderId = '${first}' | '${second}'\nexport const ORDER = ['${first}', '${second}'] as const\nexport const SECOND = '${second}'\nexport interface View { providerId: ProviderId }\nexport interface Caps { ${first}: boolean; ${second}: boolean }\nexport const PROVIDER_IDS = sorted(x)\n`,
  }
  const barrel: Source = { file: 'src/main/providers/index-fixture.ts', text: `export * from './ids-fixture'\nexport type { ProviderId as Who } from './ids-fixture'\n` }
  const kindsIn = (text: string, file = 'src/shared/a.ts', ...more: Source[]): Kind[] => (scanTexts([ids, barrel, ...more, { file, text }]).find((f) => f.file === file)?.sites ?? []).map((s) => s.kind)
  const from = (names: string, spec = '../main/providers/ids-fixture'): string => `import type { ${names} } from '${spec}'\n`
  const cap = (id: string): string => id[0].toUpperCase() + id.slice(1)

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
    ['an alias that hands its parameter to a Record inside Partial', `${from('ProviderId')}type By<K extends string> = Partial<Record<K, number>>\nlet a: By<ProviderId>`, ['table']],
    ['the same inside Readonly', `${from('ProviderId')}type By<K extends string> = Readonly<Record<K, number>>\nlet a: By<ProviderId>`, ['table']],
    ['an alias given nothing, by its parameter\'s default', `${from('ProviderId')}type By<K extends string = ProviderId> = Record<K, number>\nlet a: By`, ['table']],
    ['an interface that extends such an alias', `${from('ProviderId')}type By<K extends string> = Record<K, number>\ninterface A extends By<ProviderId> {}`, ['table']],
    ['a Record over the names of a type with a member for each id', `${from('Caps')}let a: Record<keyof Caps, string>`, ['table']],
    ['a mapped type over those names', `${from('Caps')}type A = { [K in keyof Caps]: number }`, ['table']],
    ['a partial constant that has an entry', `${from('ProviderId')}const a: Partial<Record<ProviderId, number>> = { ${first}: 1 }`, ['table']],
    ['a partial one that can be filled again', `${from('ProviderId')}let a: Partial<Record<ProviderId, number>> = {}`, ['table']],
    ['a partial constant filled by name further on', `${from('ProviderId')}const a: Partial<Record<ProviderId, number>> = {}\na.${first} = 1\na['${second}'] = 2`, ['table']],
    ['a partial constant built elsewhere', `${from('ProviderId')}const a: Partial<Record<ProviderId, number>> = build({})`, ['table']],
    ['a partial constant spread from another', `${from('ProviderId')}const a: Partial<Record<ProviderId, number>> = { ...base }`, ['table']],
    ['a whole constant with no entry written', `${from('ProviderId')}const a: Record<ProviderId, number> = {} as never`, ['table']],
    ['an object whose values are the ids', `const a = { '${first}-config-home': '${first}', '${second}-home': '${second}' }`, ['list']],
    ['a list of calls, each handed an id first', `const a = [row('${first}', 'A'), row('${second}', 'B'), row('terminal')]`, ['list']],
    ['a list of entries made with new', `const a = [new Row('${first}'), new Row('${second}')]`, ['list']],
    ['a union of object types, one for each id', `type A = { provider: '${first}'; id?: string } | { provider: '${second}'; accountId: string }`, ['union']],
    ['the same with the object types named', `interface B { harness: '${first}' }\ninterface C { harness: '${second}' }\ntype A = B | C`, ['union']],
    ['a pair in an interface', `interface A { ${first}Options?: object; ${second}Options?: object }`, ['pair']],
    ['a pair in a type literal', `let a: { x${cap(first)}: 1; x${cap(second)}: 2 }`, ['pair']],
    ['a pair in a class', `class A { ${first}Home() {} ${second}Home = '' }`, ['pair']],
    ['a pair in an object literal', `const a = { ${first}Enabled, ${second}Enabled: false }`, ['pair']],
    ['a pair of strings in a union', `type A = '${first}_review' | '${second}_review' | 'vision'`, ['pair']],
    ['two pairs, one place for each', `const a = { ${first.toUpperCase()}_HOME: 1, ${second.toUpperCase()}_HOME: 2, '${first}-on': 3, '${second}-on': 4 }`, ['pair', 'pair']],
  ])('%s', (_name, text, kinds) => {
    const tab: Source = { file: 'src/shared/tab.ts', text: `${from('ProviderId')}export type Tab = ProviderId` }
    expect(kindsIn(text, 'src/shared/a.ts', tab)).toEqual(kinds)
  })

  it('a list written as a JSX prop, and a prop named by an id', () => {
    expect(kindsIn(`export const V = () => <Menu of={['${first}', '${second}']} ${second}={true} />`, 'src/renderer/a.tsx')).toEqual(['list', 'key'])
  })

  it.each<[string, string]>([
    ['one option for each', `<select><option value="${first}">A</option><option value="${second}">B</option></select>`],
    ['one of them behind a condition', `<select><option value="${first}">A</option>{on && <option value={'${second}'}>B</option>}</select>`],
    ['one for each side of a choice, in a fragment', `<>{on ? <Mark of="${first}" /> : <Mark of="${second}" />}</>`],
  ])('elements side by side that say two ids: %s', (_name, element) => {
    expect(kindsIn(`export const V = () => ${element}`, 'src/renderer/a.tsx')).toEqual(['list'])
  })

  it('a file the reader cannot parse is named, with what to do', () => {
    expect(() => kindsIn('function dec(x: unknown) {}\n@dec\nexport class A {}')).toThrow(/^src\/shared\/a\.ts: the list reader cannot parse it: [\s\S]*Add the parser plugin it names in parsed\.$/)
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
      // A constant with no entry for any assistant: a new one needs none.
      `const kinds: Readonly<Partial<Record<ProviderId | 'plain', boolean>>> = { plain: true }`,
      `const held: Partial<Record<ProviderId, number>> = {}`,
      `const fixed: Readonly<Partial<Record<ProviderId, number>>> = Object.freeze({})`,
      // One element that names two, and two that name the same one.
      `const calls = [row('${first}'), row('${first}'), row('${second}')]`,
      `const one_of_each = { a: '${second}', b: '${second}' }`,
      `type One = { provider: '${first}' } | { provider: 'terminal' }`,
      // Names that differ by more than an id, or are not members of one thing.
      `const other = { ${first}Options: 1, ${second}Home: 2 }`,
      `const ${first}Home = 1, ${second}Home = 2`,
      `type Homes = '${first}-config-home' | '${second}-home'`,
    ].join('\n')
    expect(kindsIn(`${from('View')}${from('ProviderId')}${text}`)).toEqual([])
    expect(kindsIn(`export const V = () => <div><Mark from="${first}" to="${second}" /><Mark of="terminal" /></div>`, 'src/renderer/a.tsx')).toEqual([])
    // Its own provider package may name them all.
    expect(kindsIn(`const a = ['${first}', '${second}']`, `src/renderer/providers/${second}/a.ts`)).toEqual([])
  })
})

describe('what a file off its number is told', () => {
  const found: Found = [{ file: 'src/main/a.ts', sites: [
    { line: 3, kind: 'table' }, { line: 5, kind: 'pair', names: ['claudeHome', 'codexHome'] }, { line: 9, kind: 'union' },
  ] }]
  const head = (said: string): string => `src/main/a.ts: ${said}: ${INSTEAD}. Never raise a number and never add a file. In it:\n`

  it('on its numbers: nothing', () => {
    expect(problems(found, { 'src/main/a.ts': 2 })).toEqual([])
    expect(problems(found, { 'src/main/a.ts': 1 }, PAIRS)).toEqual([])
  })

  it('above one, or with its first: the file, each line and what to do', () => {
    const lines = `  src/main/a.ts:3 (${KIND_TEXT.table})\n  src/main/a.ts:9 (${KIND_TEXT.union})`
    expect(problems(found, { 'src/main/a.ts': 1 })).toEqual([`${head(`${LISTS.many(2)}, and its number under "files" is 1`)}${lines}`])
    expect(problems(found, {})).toEqual([`${head(`${LISTS.many(2)}, and it had none under "files"`)}${lines}`])
    expect(problems(found, {}, PAIRS)).toEqual([`${head(`${PAIRS.many(1)}, and it had none under "pairs"`)}  src/main/a.ts:5 (${KIND_TEXT.pair}: claudeHome, codexHome)`])
    expect([LISTS.many(1), PAIRS.many(2)]).toEqual(['1 place that writes the assistants out', '2 pairs of names with an assistant\'s id inside'])
  })

  it('below it, or with none left: lower the number, or take the file out', () => {
    expect(problems(found, { 'src/main/a.ts': 3, 'src/main/b.ts': 1 })).toEqual([
      `src/main/a.ts: ${LISTS.many(2)}, and its number under "files" is 3: lower its number to 2`,
      `src/main/b.ts: none is left in it: take it out of "files" in ${NUMBERS_FILE}`,
    ])
    expect(problems(found, { 'src/main/a.ts': 2, 'src/main/b.ts': 1 }, PAIRS)).toEqual([
      `src/main/a.ts: ${PAIRS.many(1)}, and its number under "pairs" is 2: lower its number to 1`,
      `src/main/b.ts: none is left in it: take it out of "pairs" in ${NUMBERS_FILE}`,
    ])
  })
})
