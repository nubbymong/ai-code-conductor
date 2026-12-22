// The places of the app that ask whether a session runs on another machine (2.1.3-beta.42, remote parity, #829).
//
// ONE @babel/parser pass over every source file of src/main and src/renderer (renderer-scan.ts's parser, so the two scans
// read source the same way). Nothing is started. It is the fourth scan (D) of tests/unit/architecture/remote-parity.test.ts:
// each place it finds has a line of its own, with its own reason, in tests/wp1/remote-parity.json.
//
// A PLACE is one expression that asks the question, found by the tree and never by text, so a comment, a string and a type
// do not count. Its ASK is the expression's own text (whitespace folded); its IN is the function around it; its NTH is its
// number when the same text is asked twice in one function. The kinds of question:
//  - comparison: `x === 'ssh'`, either way round, `!==`, `==` and `!=` too, and a `case 'ssh':`. The words are 'ssh' and
//    'ssh-tmux' against anything; 'local' against a name that holds a place (sessionType, where, conn, kind); 'remote' against
//    a name that holds a side or a kind (mainRunsOn, partnerRunsOn, runsOn, kind, where; runsOn is asked for 'local' too). A name is a variable, the last
//    member of a chain (`a.b.sessionType`, `a?.sessionType`) or a call's callee (`caps.runsOn(...)`), so a destructured name
//    is read the same as a member.
//  - name: isSsh, isRemote, sshConfig, mainRunsOn, partnerRunsOn or runsOn, as a variable or the last member of a chain,
//    where it is ASKED: the test of an if, a condition or a loop, a side of `&&` or `||`, compared with null or undefined or
//    asked with typeof, a returned value or an arrow function's whole body, or turned into a boolean (behind `!` or `!!` or
//    Boolean()), which is the question's answer wherever it goes. A plain read of what the connection is (sshConfig.host,
//    .port, .username, .remotePath) is data and does not count: its object is not in a test place.
//  - options: `ssh` on a start's options (options.ssh, options?.ssh, opts.ssh), asked the same way: the widest way main asks,
//    and the one behind the canvas stamp's old condition.
//  - call: isRemoteHelperTab, runsThroughRemoteHelper, useHelperTabHost, restartTabKind, isFarKind, runsOn,
//    runsElsewhere, cliSignInOf, useRunsOnAMachine (the renderer's hook that asks main's record the same question) and tabRunsOnAMachine (the same question asked once, at a click or a call, outside React), called, or the callee of a call (`(deps.x ?? isRemoteHelperTab)(id)`). A call that is a side of
//    a comparison that asks is that comparison's place and not a second one.
//
// WHAT IT CANNOT SEE (said in the test's header too): a question asked through a name it does not know (an alias such as
// `const remote = session.sshConfig` is found where it is made only when the read is asked there, not where `remote` is
// used), a question asked inside a function both sides call (that function is the one rule, and is listed where it asks),
// and any file outside src/main and src/renderer.
import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { ROOT, parseSource, sourceFiles, type N } from './renderer-scan'

export type PlaceHow = 'comparison' | 'name' | 'options' | 'call'
export interface Place {
  /** From the repository root, forward slashes. */
  file: string
  /** The function around it: `name`, or `Holder.name` for a method or a property that holds a function; `<module>` outside any. */
  in: string
  /** The question's own text, whitespace folded. */
  asks: string
  /** Its number (from 1) among the same text in the same function, in source order; set only when the text is there twice or more. */
  nth?: number
  /** For a message only: it is not kept in the list. */
  line: number
  how: PlaceHow
}

/** The words a comparison with a string asks about. */
const ALWAYS_WORDS = new Set(['ssh', 'ssh-tmux'])
const LOCAL_OF = new Set(['sessionType', 'where', 'conn', 'kind', 'runsOn'])
const REMOTE_OF = new Set(['mainRunsOn', 'partnerRunsOn', 'runsOn', 'kind', 'where'])
/** The names a read is a question when it is asked. */
const NAMES = new Set(['isSsh', 'isRemote', 'sshConfig', 'mainRunsOn', 'partnerRunsOn', 'runsOn', 'remoteSession'])
/** The names of a start's options whose `ssh` is a question when it is asked. */
const OPTIONS_OBJECTS = new Set(['options', 'opts'])
const CALLS = new Set(['isRemoteHelperTab', 'runsThroughRemoteHelper', 'useHelperTabHost', 'restartTabKind', 'isFarKind', 'runsOn', 'runsElsewhere', 'cliSignInOf', 'useRunsOnAMachine', 'tabRunsOnAMachine', 'terminalRunsOnAMachine', 'remoteToolSession'])

const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression', 'TSTypeAssertion'])
const unwrap = (n: N): N => (WRAPPERS.has(n.type) ? unwrap(n.expression) : n)
const isFunction = (n: N): boolean => n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'ClassMethod' || n.type === 'ClassPrivateMethod' || n.type === 'ObjectMethod'
const isMember = (n: N): boolean => (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') && !n.computed

/** A node's last name: a variable, the last member of a chain, a call's callee, through casts; null for anything else. */
function tailName(n: N): string | null {
  const x = unwrap(n)
  if (x.type === 'Identifier') return x.name as string
  if (isMember(x)) return x.property.type === 'Identifier' ? (x.property.name as string) : null
  if (x.type === 'CallExpression' || x.type === 'OptionalCallExpression') return tailName(x.callee)
  return null
}

function stringOf(n: N): string | null {
  const x = unwrap(n)
  return x.type === 'StringLiteral' ? (x.value as string) : null
}

/** Does a word, asked of a node, ask whether a session runs on another machine? */
function wordAsks(word: string | null, other: N | null): boolean {
  if (word === null) return false
  if (ALWAYS_WORDS.has(word)) return true
  const name = other ? tailName(other) : null
  return name !== null && ((word === 'local' && LOCAL_OF.has(name)) || (word === 'remote' && REMOTE_OF.has(name)))
}

/** A comparison with a word that asks about a machine: the node is the comparison. */
function comparisonAsks(op: string, left: N, right: N): boolean {
  if (!['==', '===', '!=', '!=='].includes(op)) return false
  return wordAsks(stringOf(left), right) || wordAsks(stringOf(right), left)
}

const isNullish = (n: N): boolean => {
  const x = unwrap(n)
  return x.type === 'NullLiteral' || (x.type === 'Identifier' && x.name === 'undefined') || (x.type === 'UnaryExpression' && x.operator === 'void')
}

/** The node whose text is the question, when `node` (whose parents are `up`, the nearest first) is asked: it sits in a place that
 *  tests it, or it has been turned into a boolean (behind `!`, `!!` or Boolean()), which is the question's answer wherever it
 *  goes. The question's text is the read with its `!`, or a `typeof` of it, or its comparison with null or undefined. Null when
 *  it is not asked. */
function askOf(node: N, up: readonly N[]): N | null {
  let child = node
  let i = 0
  let turned = false
  // Through casts and any number of `!`.
  for (; i < up.length; i++) {
    const p = up[i]
    if (WRAPPERS.has(p.type)) { child = p; continue }
    if (p.type === 'UnaryExpression' && p.operator === '!') { child = p; turned = true; continue }
    break
  }
  const parent = up[i]
  if (!parent) return null
  switch (parent.type) {
    case 'IfStatement': case 'ConditionalExpression': case 'WhileStatement': case 'DoWhileStatement': case 'ForStatement':
      return turned || parent.test === child ? child : null
    case 'LogicalExpression':
      return parent.operator === '&&' || parent.operator === '||' ? child : null
    case 'BinaryExpression':
      return ['==', '===', '!=', '!=='].includes(parent.operator) && isNullish(parent.left === child ? parent.right : parent.left) ? parent : null
    case 'UnaryExpression':
      return parent.operator === 'typeof' ? parent : null
    case 'CallExpression':
      return (parent.callee.type === 'Identifier' && parent.callee.name === 'Boolean' && parent.arguments[0] === child) || turned ? child : null
    case 'ReturnStatement':
      return parent.argument === child ? child : null
    case 'ArrowFunctionExpression':
      return parent.body === child ? child : null
    default:
      return turned ? child : null
  }
}

/** The calls whose function argument is the thing the variable holds (a hook's own wrapper), not a callback handed to someone. */
const NAMING_CALLS = new Set(['useCallback', 'useMemo', 'memo', 'forwardRef', 'useEffectEvent', 'observer'])

/** The name a function-like node is known by, or null when it is a callback with none. */
function nameOfFunction(fn: N, up: readonly N[]): string | null {
  if ((fn.type === 'FunctionDeclaration' || fn.type === 'FunctionExpression') && fn.id) return fn.id.name as string
  if (fn.type === 'ClassMethod' || fn.type === 'ObjectMethod' || fn.type === 'ClassPrivateMethod') {
    const k = fn.key
    return k?.type === 'Identifier' ? (k.name as string) : k?.type === 'StringLiteral' ? (k.value as string) : k?.type === 'PrivateName' ? `#${k.id.name as string}` : null
  }
  // An unnamed function: by the variable or the property it is the value of, through a wrapping call (useCallback, memo, forwardRef).
  let child: N = fn
  for (const p of up) {
    if (p.type === 'VariableDeclarator' && p.init === child && p.id?.type === 'Identifier') return p.id.name as string
    if ((p.type === 'ObjectProperty' || p.type === 'ClassProperty') && p.value === child) {
      const k = p.key
      return k?.type === 'Identifier' ? (k.name as string) : k?.type === 'StringLiteral' ? (k.value as string) : null
    }
    if ((p.type === 'CallExpression' || p.type === 'OptionalCallExpression') && p.arguments.includes(child) && NAMING_CALLS.has(tailName(p.callee) ?? '')) { child = p; continue }
    if (WRAPPERS.has(p.type)) { child = p; continue }
    return null
  }
  return null
}

/** The function around a node: its name, with the class or the object that holds it in front for a method or a property. */
function enclosing(up: readonly N[]): string {
  for (let i = 0; i < up.length; i++) {
    const a = up[i]
    if (!isFunction(a)) continue
    const name = nameOfFunction(a, up.slice(i + 1))
    if (name === null) continue
    const parent = up[i + 1]
    if (a.type === 'ClassMethod' || a.type === 'ClassPrivateMethod' || parent?.type === 'ClassProperty') {
      const cls = up.slice(i + 1).find((x) => x.type === 'ClassDeclaration' || x.type === 'ClassExpression')
      return cls?.id ? `${cls.id.name as string}.${name}` : name
    }
    if (a.type === 'ObjectMethod' || parent?.type === 'ObjectProperty') {
      const holder = up.slice(i + 1).find((x) => x.type === 'VariableDeclarator' && x.id?.type === 'Identifier')
      return holder ? `${holder.id.name as string}.${name}` : name
    }
    return name
  }
  return '<module>'
}

const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'range', 'typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'superTypeParameters'])
/** Declarations that only describe a type: nothing in them asks. */
const TYPE_ONLY = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSDeclareFunction', 'TSModuleDeclaration', 'TSEnumDeclaration'])

/** walk, with each node's parents (nearest first). A type is not walked: it holds no question.
 *  This is the one hand walker kept in the parity tests, and its reason is this: the architecture tests' walk (renderer-scan.ts) gives a
 *  node its parent only, never the chain of parents a place needs to name the function around it and to see what it is asked in, and
 *  it walks the type-only declarations (an interface, a type alias, a declared function), where nothing asks; its walkWithin (the
 *  functions around a node) is not exported and does not leave them out. Every other reader of the parity tests walks with renderer-scan's
 *  walk (tests/unit/architecture/remote-parity-drivers.test.ts holds that, and holds this one to a single loop). */
function walkUp(node: N, visit: (n: N, up: readonly N[]) => void, up: readonly N[] = []): void {
  visit(node, up)
  const next = [node, ...up]
  for (const key of Object.keys(node)) {
    if (SKIP.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string' && !TYPE_ONLY.has(c.type)) walkUp(c, visit, next) }
    else if (v && typeof v === 'object' && typeof v.type === 'string' && !TYPE_ONLY.has(v.type)) walkUp(v, visit, next)
  }
}

const fold = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The names one callee can be: a name, a member's last name, or each branch of `(a ?? b)` and `(a ? b : c)`. */
function calleeNames(callee: N): string[] {
  const x = unwrap(callee)
  if (x.type === 'LogicalExpression') return [...calleeNames(x.left), ...calleeNames(x.right)]
  if (x.type === 'ConditionalExpression') return [...calleeNames(x.consequent), ...calleeNames(x.alternate)]
  const t = x.type === 'Identifier' || isMember(x) ? tailName(x) : null
  return t === null ? [] : [t]
}

/** The places one source text holds, in source order. `file` names it (and tells .tsx from .ts). */
export function placesIn(code: string, file: string): Place[] {
  const program = parseSource(code, file)
  const found: Array<Omit<Place, 'nth'>> = []
  const add = (n: N, up: readonly N[], how: PlaceHow): void => {
    found.push({ file, in: enclosing(up), asks: fold(code.slice(n.start, n.end)), line: n.loc?.start.line ?? 0, how })
  }
  walkUp(program, (n, up) => {
    if (n.type === 'BinaryExpression') {
      if (comparisonAsks(n.operator as string, n.left, n.right)) add(n, up, 'comparison')
    } else if (n.type === 'SwitchCase') {
      const sw = up[0]
      if (n.test && sw?.type === 'SwitchStatement' && wordAsks(stringOf(n.test), sw.discriminant)) add(n, up, 'comparison')
    } else if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') {
      // A call that is the side of a comparison that asks is that comparison's, not a second question.
      let at = 0
      while (at < up.length && WRAPPERS.has(up[at].type)) at++
      const into = up[at]
      const inComparison = into?.type === 'BinaryExpression' && comparisonAsks(into.operator as string, into.left, into.right)
      if (!inComparison && calleeNames(n.callee).some((t) => CALLS.has(t))) add(n, up, 'call')
    } else if (n.type === 'Identifier' || isMember(n)) {
      const parent = up[0]
      if (!parent) return
      const name = n.type === 'Identifier' ? (n.name as string) : n.property.type === 'Identifier' ? (n.property.name as string) : null
      if (name === null) return
      // A property's own key, a declaration's id and a member's property are written, not read.
      if (n.type === 'Identifier') {
        if (isMember(parent) && parent.property === n) return
        if ((parent.type === 'ObjectProperty' || parent.type === 'ClassProperty') && parent.key === n && !parent.computed) return
        if (parent.type === 'VariableDeclarator' && parent.id === n) return
        if (parent.type === 'ImportSpecifier' || parent.type === 'ExportSpecifier') return
      }
      if (NAMES.has(name)) {
        const ask = askOf(n, up)
        if (ask) add(ask, up, 'name')
      } else if (name === 'ssh' && n.type !== 'Identifier') {
        const on = tailName(n.object)
        const ask = on !== null && OPTIONS_OBJECTS.has(on) ? askOf(n, up) : null
        if (ask) add(ask, up, 'options')
      }
    }
  })
  // A text asked twice in one function is two places: number them in source order.
  const key = (p: Omit<Place, 'nth'>): string => `${p.in}\n${p.asks}`
  const counts = new Map<string, number>()
  for (const p of found) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1)
  const seen = new Map<string, number>()
  return found.map((p) => {
    if ((counts.get(key(p)) ?? 1) === 1) return p
    const nth = (seen.get(key(p)) ?? 0) + 1
    seen.set(key(p), nth)
    return { ...p, nth }
  })
}

/** Every place of src/main and src/renderer, by file in path order. */
export function scanPlaces(): Place[] {
  const out: Place[] = []
  const files = [...sourceFiles(join(ROOT, 'src', 'main')), ...sourceFiles(join(ROOT, 'src', 'renderer'))]
    .map((f) => relative(ROOT, f).split(sep).join('/'))
    .sort()
  for (const file of files) out.push(...placesIn(readFileSync(join(ROOT, ...file.split('/')), 'utf8'), file))
  return out
}
