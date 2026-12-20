// The net's reader (#823, WAIT42 PR 3): what waiting-part.test.ts judges. It reads a
// source file as text (one @babel/parser pass, the one renderer-scan.ts shares) and
// finds each WAIT, never the component around it: GlobalLogsView, SetupDialog, App and
// LogsSettings hold several, and one right wait must not excuse the next. Three kinds:
//
//  (a) A WAITING WORD: a text that starts with one of WAIT_WORDS (the whole word,
//      whatever follows: "Loading windows...", "Checking for Claude Code"), or whose first
//      word ends in -ing and which ends in an ellipsis. A text is a JSX text, a string, each
//      branch of a condition, or the start of a template with a hole in it ("Starting ${name}...").
//      It passes only where it IS the part's: the value of a prop of WaitCover, WaitColumn or
//      WaitEdge, or written inside one of them. A string kept in a const, or returned by a
//      function of the file, is judged where that name is used.
//  (b) A COVER: a DialogOverlay, or a fixed or absolute element with inset-0, judged by its
//      OWN subtree. Where that holds no button, no onClick and no dialog footer, it must hold
//      one of the three forms. What else the component draws does not count. A component
//      mounted inside the overlay is read one step, in its own file. An inset-0 element with
//      no text and no mount in it is a backdrop and is not judged.
//  (c) A PLACEHOLDER: an aria-hidden element with no text whose class or component name says
//      skeleton, skel, shimmer or pulse, and any use of Tailwind's animate- classes.
//
// What a parser cannot see (a branch that never runs, a word that comes from another file or
// from the main process) is for waiting-places.test.tsx, which renders each named place.
import type { N } from './renderer-scan'
import { parseSource } from './renderer-scan'

/** The three forms of the part: where a waiting word passes. */
export const PART_NAMES: ReadonlySet<string> = new Set(['WaitCover', 'WaitColumn', 'WaitEdge'])

/** The words a wait starts with. A text starts with one when its first word IS it (a whole word). */
export const WAIT_WORDS: readonly string[] = [
  'Loading', 'Building', 'Checking', 'Installing', 'Connecting', 'Starting', 'Opening', 'Restoring', 'Closing', 'Updating',
  'Deleting', 'Exporting', 'Reclaiming', 'Signing in', 'Waiting', 'Stopping', 'Please wait',
  'Searching', 'Decrypting', 'Refreshing', 'Restarting', 'Reconnecting', 'Retrying', 'Discarding',
]

export type FindingKind = 'word' | 'cover' | 'placeholder'
export interface Finding {
  kind: FindingKind; file: string; line: number; text: string
  /** For a word: the nearest JSX element the text is drawn in (a button, a div), by its name. */
  owner?: string
}

/** A text of the file that may be a wait: where it stands, what it says. */
interface Text { text: string; line: number; node: N; chain: readonly N[] }

const ELLIPSIS = /(?:\.\.\.|\u2026)\s*$/
const startsWithWord = (text: string): boolean => WAIT_WORDS.some((w) => text === w || text.startsWith(w) && !/^[A-Za-z]/.test(text.slice(w.length)))
/** Words that end in -ing and are no verb of a wait ("Something went wrong..."). */
const NOT_VERBS: ReadonlySet<string> = new Set(['something', 'nothing', 'anything', 'everything', 'morning', 'evening', 'during', 'ceiling', 'spring', 'string', 'wedding', 'pudding', 'building'])
/** "Injecting statusline (host)...": the first word is a verb in -ing (six letters or more), and the text ends in an ellipsis. */
const ingEllipsis = (first: string, last: string): boolean => {
  const m = /^([A-Za-z]{3,}ing)(?![A-Za-z])/.exec(first)
  return m !== null && !NOT_VERBS.has(m[1].toLowerCase()) && ELLIPSIS.test(last)
}

/** Is a text (its first and its last piece; they are the same for a plain one) a waiting word? */
export function isWaitingText(first: string, last: string = first): boolean {
  const head = first.trimStart()
  return startsWithWord(head) || ingEllipsis(head, last.trimEnd())
}

const COMPARISONS = new Set(['===', '!==', '==', '!='])
/** Calls whose arguments are matched, logged or looked up, never drawn. */
const NOT_DRAWN_METHODS = new Set(['startsWith', 'endsWith', 'includes', 'indexOf', 'test', 'match', 'localeCompare', 'getAttribute', 'setAttribute', 'querySelector', 'querySelectorAll', 'addEventListener', 'removeEventListener', 'log', 'warn', 'error', 'info', 'debug'])

interface Walk { node: N; chain: readonly N[] }

function eachNode(root: N, visit: (w: Walk) => void): void {
  const go = (node: N, chain: readonly N[]): void => {
    visit({ node, chain })
    const next = [...chain, node]
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments' || key === 'range') continue
      const v = node[key]
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') go(c, next) }
      else if (v && typeof v === 'object' && typeof v.type === 'string') go(v, next)
    }
  }
  go(root, [])
}

const nameOf = (el: N | undefined): string | null => {
  const n = el?.type === 'JSXOpeningElement' ? el.name : el?.openingElement?.name
  if (!n) return null
  if (n.type === 'JSXIdentifier') return n.name as string
  if (n.type === 'JSXMemberExpression') return `${nameOf({ type: 'x', openingElement: { name: n.object } } as N) ?? ''}.${n.property.name}`
  return null
}

/** The nearest JSX element a node is drawn in (the owner of the attribute it is the value of, or the parent of the text), by name. */
function ownerOf(chain: readonly N[]): string | undefined {
  for (let i = chain.length - 1; i >= 0; i--) {
    if (chain[i].type === 'JSXElement') return nameOf(chain[i]) ?? undefined
  }
  return undefined
}

/** Is this chain inside one of the part's props or children? Then a word there IS the part's. */
function insidePart(chain: readonly N[]): boolean {
  for (let i = 0; i < chain.length; i++) {
    const a = chain[i]
    if (a.type === 'JSXAttribute') {
      const opening = chain[i - 1]
      const owner = nameOf(opening)
      if (opening?.type === 'JSXOpeningElement' && owner && PART_NAMES.has(owner)) return true
    }
    if (a.type === 'JSXElement') {
      const owner = nameOf(a)
      if (owner && PART_NAMES.has(owner)) return true
    }
  }
  return false
}

/** Is this string a thing that is matched, compared, logged, a key or a type, and not drawn? */
function notDrawn(node: N, chain: readonly N[]): boolean {
  const parent = chain[chain.length - 1]
  if (!parent) return false
  if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration' || parent.type === 'ExportAllDeclaration') return true
  if (parent.type === 'ObjectProperty' && parent.key === node && !parent.computed) return true
  if (parent.type === 'BinaryExpression' && COMPARISONS.has(parent.operator)) return true
  if (parent.type === 'SwitchCase' && parent.test === node) return true
  if (parent.type === 'TSLiteralType' || parent.type === 'TSEnumMember' || parent.type === 'TSPropertySignature') return true
  if (parent.type === 'CallExpression' || parent.type === 'NewExpression') {
    const callee = parent.callee
    if (callee?.type === 'MemberExpression' && !callee.computed && NOT_DRAWN_METHODS.has(callee.property?.name)) return true
    if (callee?.type === 'MemberExpression' && callee.object?.type === 'Identifier' && callee.object.name === 'console') return true
  }
  // `x in { 'Loading': 1 }`, an array of keys used by `.includes`: the includes call is the parent of an ArrayExpression, not of the string.
  if (parent.type === 'ArrayExpression') {
    const grand = chain[chain.length - 2]
    if (grand?.type === 'MemberExpression' && grand.object === parent && !grand.computed && NOT_DRAWN_METHODS.has(grand.property?.name)) return true
  }
  return false
}

/** Every text of a file that is a waiting word, with where it stands. A template counts by its first and last piece. */
function waitingTexts(program: N): Text[] {
  const out: Text[] = []
  eachNode(program, ({ node, chain }) => {
    const line = node.loc?.start.line ?? 0
    if (node.type === 'JSXText') {
      const t = (node.value as string).trim()
      if (t !== '' && isWaitingText(t)) out.push({ text: t, line, node, chain })
    } else if (node.type === 'StringLiteral') {
      if (!notDrawn(node, chain) && isWaitingText(node.value)) out.push({ text: node.value, line, node, chain })
    } else if (node.type === 'TemplateLiteral') {
      const first: string = node.quasis[0].value.cooked ?? ''
      const last: string = node.quasis[node.quasis.length - 1].value.cooked ?? ''
      if (!notDrawn(node, chain) && isWaitingText(first, last)) out.push({ text: node.expressions.length > 0 ? `${first}\${…}${node.quasis.length > 1 ? last : ''}` : first, line, node, chain })
    }
  })
  return out
}

// ── Names: a string kept in a const, or returned by a function of the file ───
//
// A text is judged where it is DRAWN. Where it stands in JSX (a child, or the value of a prop) that is
// its own place. Where it is the value of a const, or what a function of the file returns, it is
// judged at each use of the name that is itself drawn: a JSX child, the value of a text prop, or a
// value that goes on into another const. A use that is a comparison, a guard (the left of &&), the
// test of a condition, an argument to a call or a handler is not a place the text is drawn at.

/** Props that are never text: a class, a style, a key, a handler, an id. */
const NOT_TEXT_PROP = /^(?:on[A-Z].*|key|ref|className|class|style|id|type|role|name|htmlFor|href|src|data-.*|testId|overlayTestId|ux-id)$/

type Home = { drawn: true } | { carrier: string; decl: N } | { drawn: false }

/**
 * Where a text, or a use of a name, ends up: drawn right there (JSX, a text prop), held by a const or
 * a function (judged at its uses), or neither (a call argument, a comparison, a guard).
 * `self` is the node itself; `chain` its ancestors, nearest last.
 */
function homeOf(self: N, chain: readonly N[], forText: boolean): Home {
  let child: N = self
  for (let i = chain.length - 1; i >= 0; i--) {
    const a = chain[i]
    switch (a.type) {
      case 'JSXExpressionContainer': {
        const parent = chain[i - 1]
        if (parent?.type === 'JSXAttribute') return NOT_TEXT_PROP.test(parent.name?.name ?? '') ? { drawn: false } : { drawn: true }
        return { drawn: true }
      }
      case 'JSXAttribute': return NOT_TEXT_PROP.test(a.name?.name ?? '') ? { drawn: false } : { drawn: true }
      case 'JSXElement': case 'JSXFragment': return { drawn: true }
      case 'CallExpression': case 'NewExpression':
        // The callee of a call: its result is the value, and it goes on up. An argument goes elsewhere (a toast, a state):
        // for a text that is a place it is drawn, unseen from here; for a use of a name it is no drawing.
        if (a.callee !== child) return { drawn: forText }
        break
      case 'BinaryExpression':
        if (COMPARISONS.has(a.operator)) return { drawn: false }
        break
      case 'UnaryExpression': if (a.operator === '!') return { drawn: false }; break
      case 'ConditionalExpression': if (a.test === child) return { drawn: false }; break
      case 'IfStatement': case 'WhileStatement': if (a.test === child) return { drawn: false }; break
      case 'LogicalExpression': if (a.operator === '&&' && a.left === child) return { drawn: false }; break
      case 'VariableDeclarator':
        if (a.id?.type === 'Identifier' && a.init === child) return { carrier: a.id.name as string, decl: a }
        return { drawn: false }
      case 'FunctionDeclaration': if (a.id) return { carrier: a.id.name as string, decl: a }; return { drawn: false }
      case 'ExpressionStatement': case 'AssignmentExpression': return { drawn: forText }
      case 'ExportNamedDeclaration': case 'ExportDefaultDeclaration': case 'ImportDeclaration': return { drawn: false }
      case 'TSTypeQuery': case 'TSTypeReference': case 'TSLiteralType': case 'TSTypeAnnotation': return { drawn: false }
      default: break
    }
    child = a
  }
  return { drawn: false }
}

/** Each use of a name in the file (not its declaration, not a property of something else): where it stands. */
function usesOf(program: N, name: string): Walk[] {
  const out: Walk[] = []
  eachNode(program, ({ node, chain }) => {
    if (node.type !== 'Identifier' || node.name !== name) return
    const parent = chain[chain.length - 1]
    if (!parent) return
    if (parent.type === 'VariableDeclarator' && parent.id === node) return
    if (parent.type === 'FunctionDeclaration' && parent.id === node) return
    if (parent.type === 'ObjectProperty' && parent.key === node && !parent.computed && !parent.shorthand) return
    if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return
    if (parent.type === 'JSXAttribute') return
    if (parent.type === 'ImportSpecifier' || parent.type === 'ExportSpecifier' || parent.type === 'ImportDefaultSpecifier') return
    out.push({ node, chain })
  })
  return out
}

// ── The cover ────────────────────────────────────────────────────────────────

const CLASS_ATTRS = new Set(['className', 'class'])
const hasInset0 = (opening: N): boolean => {
  let fixed = false
  let inset = false
  for (const a of opening.attributes ?? []) {
    if (a.type !== 'JSXAttribute' || !CLASS_ATTRS.has(a.name?.name)) continue
    const parts: string[] = []
    eachNode(a.value ?? ({ type: 'x' } as N), ({ node }) => {
      if (node.type === 'StringLiteral') parts.push(node.value)
      else if (node.type === 'TemplateLiteral') for (const q of node.quasis) parts.push(q.value.cooked ?? '')
    })
    const text = parts.join(' ')
    // A layer the pointer goes through (a highlight, a guide) covers nothing.
    if (/(?:^|\s)pointer-events-none(?:\s|$)/.test(text)) return false
    if (/(?:^|\s)inset-0(?:\s|$)/.test(text)) inset = true
    if (/(?:^|\s)(?:fixed|absolute)(?:\s|$)/.test(text)) fixed = true
  }
  return fixed && inset
}

/** Does a child expression hold a text of its own: a string or a template with a word in it? (`{children}` or `{card}` is a hole, not a text.) */
function holdsWords(container: N): boolean {
  let found = false
  eachNode(container, ({ node }) => {
    if (node.type === 'StringLiteral' && /[A-Za-z]{2}/.test(node.value as string)) found = true
    else if (node.type === 'TemplateLiteral' && node.quasis.some((q: N) => /[A-Za-z]{2}/.test(q.value.cooked ?? ''))) found = true
  })
  return found
}

/** What a subtree holds: buttons, handlers, a footer, a form of the part, text, mounts. */
interface Held { interactive: boolean; part: boolean; text: boolean; mounts: string[] }
function held(root: N): Held {
  const h: Held = { interactive: false, part: false, text: false, mounts: [] }
  eachNode(root, ({ node, chain }) => {
    if (node.type === 'JSXText' && /[A-Za-z]{2}/.test(node.value as string)) h.text = true
    // A child expression with words in it is text; one in an attribute (a source, a style) is not.
    if (node.type === 'JSXExpressionContainer' && node.expression?.type !== 'JSXEmptyExpression' && chain[chain.length - 1]?.type !== 'JSXAttribute' && holdsWords(node)) h.text = true
    if (node.type === 'JSXOpeningElement') {
      const name = nameOf(node)
      if (name === 'button' || name === 'a' || name === 'input' || name === 'select' || name === 'textarea' || name === 'DialogFooter') h.interactive = true
      if (name && PART_NAMES.has(name)) h.part = true
      if (name && /^[A-Z]/.test(name) && !PART_NAMES.has(name) && name !== 'DialogOverlay' && name !== 'DialogPanel' && name !== 'DialogBody' && name !== 'DialogHeader') h.mounts.push(name)
      for (const a of node.attributes ?? []) if (a.type === 'JSXAttribute' && /^on[A-Z]/.test(a.name?.name ?? '') && a.name.name !== 'onKeyDown') h.interactive = true
    }
  })
  return h
}

/** A source reader for the one step into a mounted component: its file's text, from the path it is imported by. */
export type Reader = (name: string, fromFile: string, program: N) => N | null

/** The function, in the file, that is the component of that name. */
function definitionOf(program: N, name: string): N | null {
  let found: N | null = null
  eachNode(program, ({ node }) => {
    if (found) return
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) found = node
    else if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' && node.id.name === name && node.init && (node.init.type === 'ArrowFunctionExpression' || node.init.type === 'FunctionExpression' || node.init.type === 'CallExpression')) found = node.init
  })
  return found
}

export interface ScanOptions {
  /** Reads the file a component is imported from (its program), for the one step into a mount. */
  read?: (from: string, importPath: string) => N | null
}

function importPathOf(program: N, name: string): string | null {
  let path: string | null = null
  for (const d of program.body ?? []) {
    if (d.type !== 'ImportDeclaration') continue
    for (const s of d.specifiers ?? []) if (s.local?.name === name) path = d.source.value as string
  }
  return path
}

/** Is the overlay a wait with no form of the part? Its own subtree, and one step into each component mounted in it. */
function coverProblem(root: N, program: N, file: string, options: ScanOptions): boolean {
  const own = held(root)
  if (own.interactive || own.part) return false
  // An inset-0 element with no text and no mount in it is a backdrop.
  if (!own.text && own.mounts.length === 0) return false
  // One step: each mounted component, in its own file (or this one).
  for (const name of own.mounts) {
    let target: N | null = definitionOf(program, name)
    if (!target) {
      const from = importPathOf(program, name)
      const other = from ? options.read?.(file, from) ?? null : null
      target = other ? (definitionOf(other, name) ?? other) : null
    }
    if (!target) return false // not readable from here: the second test sees it
    const inner = held(target)
    if (inner.interactive || inner.part) return false
  }
  return true
}

// ── The placeholder ──────────────────────────────────────────────────────────

const TAILWIND_ANIMATE = /(?<![.\w-])animate-(?!none\b)(?:\[[^\]]*\]|\([^)]*\)|[\w-]+)/g
const PLACEHOLDER_NAME = /skeleton|skel|shimmer|pulse/i

function classText(opening: N): string {
  const parts: string[] = []
  for (const a of opening.attributes ?? []) {
    if (a.type !== 'JSXAttribute' || !CLASS_ATTRS.has(a.name?.name)) continue
    eachNode(a.value ?? ({ type: 'x' } as N), ({ node }) => {
      if (node.type === 'StringLiteral') parts.push(node.value)
      else if (node.type === 'TemplateLiteral') for (const q of node.quasis) parts.push(q.value.cooked ?? '')
    })
  }
  return parts.join(' ')
}

const isAriaHidden = (opening: N): boolean => (opening.attributes ?? []).some((a: N) => {
  if (a.type !== 'JSXAttribute' || a.name?.name !== 'aria-hidden') return false
  const v = a.value
  if (!v) return true
  if (v.type === 'StringLiteral') return v.value === 'true'
  if (v.type === 'JSXExpressionContainer') return v.expression?.type === 'BooleanLiteral' ? v.expression.value === true : true
  return false
})

// ── The scan ─────────────────────────────────────────────────────────────────

/** Every wait of one file that does not use the part. The file's own part (Waiting.tsx) is the part and is not read. */
export function scanWaits(source: string, file: string, options: ScanOptions = {}): Finding[] {
  const program = parseSource(source, file)
  const out: Finding[] = []

  // (a) words. A text is judged where it is drawn: its own place, or the places of the name that holds it.
  const reported = new Set<string>()
  const report = (line: number, text: string, col = 0, chain: readonly N[] = []): void => {
    const key = `${line}:${col}:${text}`
    if (reported.has(key)) return
    reported.add(key)
    out.push({ kind: 'word', file, line, text, owner: ownerOf(chain) })
  }
  const judgeName = (name: string, text: string, depth: number): void => {
    for (const use of usesOf(program, name)) {
      const home = homeOf(use.node, use.chain, false)
      if ('drawn' in home) {
        if (home.drawn && !insidePart(use.chain)) report(use.node.loc?.start.line ?? 0, text, use.node.loc?.start.column ?? 0, use.chain)
      } else if (depth < 3) judgeName(home.carrier, text, depth + 1)
    }
  }
  for (const t of waitingTexts(program)) {
    if (insidePart(t.chain)) continue
    const home = homeOf(t.node, t.chain, true)
    if ('carrier' in home) judgeName(home.carrier, t.text, 0)
    else if (home.drawn) report(t.line, t.text, t.node.loc?.start.column ?? 0, t.chain)
  }

  // (b) covers and (c) placeholders, element by element.
  eachNode(program, ({ node }) => {
    if (node.type !== 'JSXElement') return
    const opening = node.openingElement as N
    const name = nameOf(node)
    const line = opening.loc?.start.line ?? 0
    if (name === 'DialogOverlay' || hasInset0(opening)) {
      if (coverProblem(node, program, file, options)) out.push({ kind: 'cover', file, line, text: name === 'DialogOverlay' ? 'DialogOverlay' : 'inset-0' })
    }
    if (isAriaHidden(opening)) {
      const text = held(node).text
      const says = PLACEHOLDER_NAME.test(classText(opening)) || (name !== null && PLACEHOLDER_NAME.test(name))
      if (says && !text) out.push({ kind: 'placeholder', file, line, text: name ?? 'element' })
    } else if (name && /^[A-Z]/.test(name) && PLACEHOLDER_NAME.test(name) && !PART_NAMES.has(name)) {
      // A mount of a component whose own name says it is a placeholder.
      out.push({ kind: 'placeholder', file, line, text: name })
    }
  })
  // Tailwind's animate- classes, wherever they are written.
  eachNode(program, ({ node }) => {
    const pieces: string[] = []
    if (node.type === 'StringLiteral') pieces.push(node.value)
    else if (node.type === 'TemplateLiteral') for (const q of node.quasis) pieces.push(q.value.cooked ?? '')
    else if (node.type === 'JSXText') pieces.push(node.value as string)
    for (const p of pieces) for (const m of p.matchAll(TAILWIND_ANIMATE)) out.push({ kind: 'placeholder', file, line: node.loc?.start.line ?? 0, text: m[0] })
  })
  return out.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind))
}

// ── The judge ────────────────────────────────────────────────────────────────

/** An exception: a file, the exact text, how many times it stands. */
export interface Excused { file: string; text: string; count: number }

/**
 * The findings that are not excused, said one to a line. Counts matter: a second still word in a file
 * that has an entry for the first fails, and an entry that matches nothing (or fewer than it says) fails too.
 */
export function judgeWaits(findings: readonly Finding[], excused: readonly Excused[]): string[] {
  const problems: string[] = []
  const key = (file: string, text: string): string => `${file}\u0000${text}`
  const allowed = new Map<string, number>()
  for (const e of excused) allowed.set(key(e.file, e.text), (allowed.get(key(e.file, e.text)) ?? 0) + e.count)
  const seen = new Map<string, number>()
  for (const f of findings) {
    const k = key(f.file, f.text)
    const n = (seen.get(k) ?? 0) + 1
    seen.set(k, n)
    const room = allowed.get(k) ?? 0
    if (n > room) {
      const why = f.kind === 'word' ? 'a waiting word that is not the part' : f.kind === 'cover' ? 'a cover with no form of the part in it' : 'a placeholder that is not the part'
      problems.push(`${f.file}:${f.line}  ${JSON.stringify(f.text)}  ${why}${room > 0 ? ` (the list excuses ${room} of this text in this file, this is the ${n}th)` : ''}`)
    }
  }
  for (const [k, room] of allowed) {
    const n = seen.get(k) ?? 0
    if (n < room) {
      const [file, text] = k.split('\u0000')
      problems.push(`${file}  ${JSON.stringify(text)}  the list excuses ${room}, the file has ${n}: take the entry out or correct its count`)
    }
  }
  return problems
}
