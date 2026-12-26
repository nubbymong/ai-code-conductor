// The renderer scan: ONE @babel/parser pass over every source file of
// src/renderer, read by two tests. one-menu.test.ts reads the menu facts of it
// (roles, popups, right-clicks, mounts, words); feature-map.test.ts reads the
// sites (every button, field, switch, hover, status mark, right-click and drag
// a user can see or touch), the test ids and each menu function's entries.
// It reads text; nothing is started.
//
// A SITE is one intrinsic element a user can see or touch, or one mount of a
// shared part (its insides are the part's own):
//  - button, a[href], input (not hidden), select, textarea;
//  - any intrinsic element with onClick, onDoubleClick, onContextMenu,
//    draggable, onDragStart, onDrop, title, onMouseEnter, onPointerEnter,
//    aria-checked or aria-pressed;
//  - a summary (a disclosure toggle);
//  - any intrinsic element with a role of button, link, tab, switch,
//    checkbox, radio, slider, status, progressbar, meter, alert, alertdialog
//    or dialog, or role img with a data-state;
//  - a mount of ItemMenu, DotsButton, Cap, TabToast, Dialog, DismissButton,
//    ToggleSwitch, MetricChip or IdentityChip.
// The props of an element are the ones it writes AND the ones it spreads from an
// object the file itself holds: {...common} where common is a const object of
// the file, {...handlers(x)} where handlers is a function of the file that
// returns an object, or an inline object. A spread of a prop the file receives
// ({...rest}) cannot be seen from here, and stays unseen: that one gap is named
// in docs/agent-conventions.md and ADR-065. A name is read where the code that uses
// it is written: in its own function first, then each function around it, then the
// file, so two consts of one name in two components are two, and a received prop is
// not another function's const (a parameter that shares its name with a const of an
// outer function is read as that const). A name inside an object a spread reaches is
// read from where that object is written (the function that returns it, or the file),
// not from where the element is.
// Its ANCHOR is the test id the app already gives it: a literal, or the
// literal start of a template (a prefix). A test id that comes from a prop
// (loose) or no test id at all is an unanchored site: the map cannot hold it
// until the layer that owns it gives it one.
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
/** The strings a value can result in: a literal, a plain template, each branch of a condition, each side of || and ??, the right side of &&.
 *  A comparison's operands are not results: role={tone === 'danger' ? 'alert' : 'status'} is 'alert' or 'status', never 'danger'. */
export function valuesOf(node: N | null | undefined): string[] {
  const out: string[] = []
  const read = (n: N | null | undefined): void => {
    if (!n) return
    if (n.type === 'JSXExpressionContainer') read(n.expression)
    else if (n.type === 'StringLiteral') out.push(n.value)
    else if (n.type === 'TemplateLiteral') { if (n.expressions.length === 0) out.push(n.quasis[0].value.cooked) }
    else if (n.type === 'ConditionalExpression') { read(n.consequent); read(n.alternate) }
    else if (n.type === 'LogicalExpression') { if (n.operator !== '&&') read(n.left); read(n.right) }
    else if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') read(n.expression)
  }
  read(node)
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

// --- the sites, the test ids and the menu functions ----------------------------

/** How a site is used, as its code shows it (the map's other two kinds, key and notice, are declared, never derived). */
export type SiteKind = 'action' | 'choice' | 'input' | 'hover' | 'status' | 'context' | 'drag'
/** A test id: a literal, or (prefix) the literal start of a template. */
export interface Anchor { value: string; prefix: boolean }
export interface Site {
  file: string
  line: number
  tag: string
  /** A mount of a shared part, not an intrinsic element. */
  part: boolean
  anchors: Anchor[]
  /** A test id that is not a literal (a prop, a variable): the site is not anchored. */
  loose: boolean
  kinds: SiteKind[]
  /** Its title is an empty literal: a hover that is there and says nothing. */
  emptyTitle: boolean
}
export interface MenuFn { name: string; line: number; entries: string[] }
/** A test id a file hands to another component, and whether a title is written beside it: the hover of that control. */
export type Handed = Anchor & { titled: boolean }
export interface FileScan { read: Read; sites: Site[]; testIds: Anchor[]; handed: Handed[]; functions: MenuFn[] }

/** The shared parts a site is one mount of, and the kinds a mount derives. */
export const PARTS: Readonly<Record<string, readonly SiteKind[]>> = {
  ItemMenu: [], DotsButton: ['action'], Cap: ['status'], TabToast: [], Dialog: [], DismissButton: ['action'], ToggleSwitch: ['choice'], MetricChip: ['status'], IdentityChip: ['status'],
}
const SITE_ATTRS = new Set(['onClick', 'onDoubleClick', 'onContextMenu', 'draggable', 'onDragStart', 'onDrop', 'title', 'onMouseEnter', 'onPointerEnter', 'aria-checked', 'aria-pressed'])
const SITE_ROLES = new Set(['button', 'link', 'tab', 'switch', 'checkbox', 'radio', 'slider', 'status', 'progressbar', 'meter', 'alert', 'alertdialog', 'dialog'])
const TEST_ID_ATTRS = new Set(['data-testid', 'testId'])

/** The test ids a value can be: each literal, the start of each template with a hole in it; loose when some branch is neither. */
function anchorsOf(value: N | null | undefined): { anchors: Anchor[]; loose: boolean } {
  const out = { anchors: [] as Anchor[], loose: false }
  const read = (n: N | null | undefined): void => {
    if (!n) return
    if (n.type === 'JSXExpressionContainer') return read(n.expression)
    if (n.type === 'StringLiteral') out.anchors.push({ value: n.value, prefix: false })
    else if (n.type === 'TemplateLiteral') {
      const head: string = n.quasis[0].value.cooked ?? ''
      if (n.expressions.length === 0) out.anchors.push({ value: head, prefix: false })
      else if (head !== '') out.anchors.push({ value: head, prefix: true })
      else out.loose = true
    } else if (n.type === 'ConditionalExpression') { read(n.consequent); read(n.alternate) }
    else if (n.type === 'LogicalExpression') { read(n.left); read(n.right) }
    else if (n.type === 'TSAsExpression' || n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') read(n.expression)
    else if (n.type === 'NullLiteral' || (n.type === 'Identifier' && n.name === 'undefined') || n.type === 'BooleanLiteral') return
    else out.loose = true
  }
  read(value)
  return out
}

/** The kinds an intrinsic element's props and role derive. */
function kindsOf(tag: string, attrs: Map<string, N | null>): SiteKind[] {
  const kinds = new Set<SiteKind>()
  // Every value a role or a type can result in: a condition's two branches are both read.
  const roles = valuesOf(attrs.get('role'))
  const types = valuesOf(attrs.get('type'))
  const roleIs = (...of: string[]) => roles.some((r) => of.includes(r))
  const typeIs = (...of: string[]) => types.some((t) => of.includes(t))
  // A field's own click handler is nearly always a stopPropagation: the field is typed into, not pressed.
  const field = tag === 'input' || tag === 'textarea' || tag === 'select'
  if (tag === 'button' || tag === 'summary' || (tag === 'a' && attrs.has('href')) || (!field && (attrs.has('onClick') || attrs.has('onDoubleClick'))) || (tag === 'input' && typeIs('button', 'submit')) || roleIs('button', 'link', 'tab')) kinds.add('action')
  if (tag === 'select' || roleIs('switch', 'checkbox', 'radio', 'slider') || attrs.has('aria-checked') || attrs.has('aria-pressed')) kinds.add('choice')
  // A type that is not written is a text field; every type written is read.
  if (tag === 'input' && (types.length === 0 || types.some((t) => !['checkbox', 'radio', 'range', 'button', 'submit', 'hidden'].includes(t)))) kinds.add('input')
  if (tag === 'input' && typeIs('checkbox', 'radio', 'range')) kinds.add('choice')
  if (tag === 'textarea') kinds.add('input')
  if (attrs.has('title') || attrs.has('onMouseEnter') || attrs.has('onPointerEnter')) kinds.add('hover')
  if (roleIs('status', 'progressbar', 'meter') || (roleIs('img') && attrs.has('data-state'))) kinds.add('status')
  if (attrs.has('onContextMenu')) kinds.add('context')
  if (attrs.has('draggable') || attrs.has('onDragStart') || attrs.has('onDrop')) kinds.add('drag')
  // A checkbox, switch or radio is a choice first: its press is the flip.
  if (kinds.has('choice')) kinds.delete('action')
  return [...kinds]
}

// --- the objects a file spreads onto its elements ---------------------------------

/** Each name of a file, and what it can hold: a const object, or (as "name()") what a function of the file returns. With each:
 *  the function it is declared in (scope; null: the file itself), and the functions around the objects themselves (chain, the
 *  innermost last; for "name()" it ends with the function itself), where the names written inside those objects are read from. */
type Objects = Map<string, Array<{ scope: N | null; objs: N[]; chain: readonly N[] }>>
/** One object a spread can be, with how the names written inside it are read: from where it is written, not from where the element is. */
type Located = { obj: N; lookup: Lookup }
/** What a name stands for, in the objects it can be. */
type Lookup = (name: string) => Located[]
const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'])
const isFunction = (n: N | null | undefined): n is N => !!n && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration')
/** A node that holds names of its own: a function, or a method. */
const isScope = (n: N): boolean => isFunction(n) || n.type === 'ObjectMethod' || n.type === 'ClassMethod' || n.type === 'ClassPrivateMethod'

/** walk, saying of each node the functions it is inside (the innermost last). */
function walkWithin(node: N, visit: (n: N, within: readonly N[]) => void, within: readonly N[] = []): void {
  visit(node, within)
  const inside = isScope(node) ? [...within, node] : within
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walkWithin(c, visit, inside) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walkWithin(v, visit, inside)
  }
}

/** The object expressions a value can be. */
function objectsIn(n: N | null | undefined): N[] {
  if (!n) return []
  if (n.type === 'ObjectExpression') return [n]
  if (n.type === 'ConditionalExpression') return [...objectsIn(n.consequent), ...objectsIn(n.alternate)]
  if (n.type === 'LogicalExpression') return [...objectsIn(n.left), ...objectsIn(n.right)]
  if (WRAPPERS.has(n.type)) return objectsIn(n.expression)
  return []
}
/** The object expressions a function returns (its own returns: a nested function's, or a method's, are its own). */
function returnedObjects(fn: N): N[] {
  if (fn.body?.type !== 'BlockStatement') return objectsIn(fn.body)
  const out: N[] = []
  const visit = (n: N): void => {
    if (n.type === 'ReturnStatement') out.push(...objectsIn(n.argument))
    for (const key of Object.keys(n)) {
      if (SKIP_KEYS.has(key)) continue
      const v = n[key]
      const kids: N[] = Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []
      for (const c of kids) if (c && typeof c.type === 'string' && !isScope(c)) visit(c)
    }
  }
  visit(fn.body)
  return out
}
function objectsOfFile(program: N): Objects {
  const out: Objects = new Map()
  walkWithin(program, (n, within) => {
    const add = (name: string, objs: N[], chain: readonly N[]): void => {
      if (objs.length > 0) out.set(name, [...(out.get(name) ?? []), { scope: within.length > 0 ? within[within.length - 1] : null, objs, chain }])
    }
    // A const object is written where it is declared; what a function returns is written inside the function.
    if (n.type === 'FunctionDeclaration' && n.id) add(n.id.name + '()', returnedObjects(n), [...within, n])
    else if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.init) {
      if (isFunction(n.init)) add(n.id.name + '()', returnedObjects(n.init), [...within, n.init])
      else add(n.id.name, objectsIn(n.init), within)
    }
  })
  return out
}
/** A name is read where the code that uses it is written: in its own function first, then each function around it, then the
 *  file. Two objects of one name in two functions are two. A prop the function receives is never looked up, so it is not read
 *  as a const of that name in another function (a parameter that shares its name with a const of an outer function is read as
 *  the const). Each object found brings its own way of reading: a name inside it is read from where the object is written, not
 *  from where the element that spreads it is. */
function lookupIn(objects: Objects, within: readonly N[]): Lookup {
  return (name) => {
    const declared = objects.get(name)
    if (!declared) return []
    for (let i = within.length; i >= 0; i--) {
      const here = declared.filter((d) => d.scope === (i === 0 ? null : within[i - 1]))
      if (here.length > 0) return here.flatMap((d) => { const inner = lookupIn(objects, d.chain); return d.objs.map((obj) => ({ obj, lookup: inner })) })
    }
    return []
  }
}
/** The object expressions a spread's argument can be, in this file (depth-limited: a spread inside a spread is followed a few times). */
function spreadObjects(arg: N | null | undefined, lookup: Lookup, depth = 0): Located[] {
  if (!arg || depth > 4) return []
  if (arg.type === 'ObjectExpression') return [{ obj: arg, lookup }]
  if (arg.type === 'Identifier') return lookup(arg.name)
  if (arg.type === 'CallExpression' && arg.callee?.type === 'Identifier') return lookup(arg.callee.name + '()')
  if (arg.type === 'ConditionalExpression') return [...spreadObjects(arg.consequent, lookup, depth + 1), ...spreadObjects(arg.alternate, lookup, depth + 1)]
  if (arg.type === 'LogicalExpression') return [...spreadObjects(arg.left, lookup, depth + 1), ...spreadObjects(arg.right, lookup, depth + 1)]
  if (WRAPPERS.has(arg.type)) return spreadObjects(arg.expression, lookup, depth + 1)
  return []
}
/** The props one object holds, as a prop map (its own, then what it spreads: read the way that object reads its names). */
function propsOfObject({ obj, lookup }: Located, into: Map<string, N | null>, depth = 0): void {
  for (const m of obj.properties ?? []) {
    if (m.type === 'ObjectProperty' || m.type === 'ObjectMethod') {
      const k = keyName(m.key)
      if (k !== undefined) into.set(k, m.type === 'ObjectProperty' ? m.value : null)
    } else if (m.type === 'SpreadElement' && depth <= 4) for (const o of spreadObjects(m.argument, lookup, depth + 1)) propsOfObject(o, into, depth + 1)
  }
}

function siteOf(el: N, file: string, lookup: Lookup): Site | null {
  const name = el.name?.type === 'JSXIdentifier' ? (el.name.name as string) : null
  if (!name) return null
  const attrs = new Map<string, N | null>()
  // In the order written: a prop written after a spread wins over the spread's.
  for (const a of el.attributes ?? []) {
    if (a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier') attrs.set(a.name.name, a.value ?? null)
    else if (a.type === 'JSXSpreadAttribute') for (const o of spreadObjects(a.argument, lookup)) propsOfObject(o, attrs)
  }
  let anchor: N | null | undefined
  for (const k of TEST_ID_ATTRS) if (attrs.has(k)) anchor = attrs.get(k)
  const found = anchorsOf(anchor)
  const line = el.loc?.start.line ?? 0
  if (Object.prototype.hasOwnProperty.call(PARTS, name)) {
    return { file, line, tag: name, part: true, ...found, loose: found.loose || (anchor === undefined), kinds: [...PARTS[name]], emptyTitle: emptyLiteral(attrs.get('title')) }
  }
  if (!/^[a-z]/.test(name)) return null
  const roles = valuesOf(attrs.get('role'))
  const types = valuesOf(attrs.get('type'))
  const isSite =
    name === 'button' || name === 'select' || name === 'textarea' || name === 'summary' || (name === 'input' && !(types.length > 0 && types.every((t) => t === 'hidden'))) || (name === 'a' && attrs.has('href')) ||
    [...attrs.keys()].some((k) => SITE_ATTRS.has(k)) ||
    roles.some((r) => SITE_ROLES.has(r)) || (roles.includes('img') && attrs.has('data-state'))
  if (!isSite) return null
  return { file, line, tag: name, part: false, ...found, loose: found.loose || (anchor === undefined), kinds: kindsOf(name, attrs), emptyTitle: emptyLiteral(attrs.get('title')) }
}

/** Is a title an empty literal ("", '', a template with nothing in it, only blanks)? A title from a value is not read. */
function emptyLiteral(value: N | null | undefined): boolean {
  const v = value?.type === 'JSXExpressionContainer' ? value.expression : value
  if (v?.type === 'StringLiteral') return v.value.trim() === ''
  if (v?.type === 'TemplateLiteral' && v.expressions.length === 0) return (v.quasis[0].value.cooked ?? '').trim() === ''
  return false
}

/** The ids of the items one menu function writes: each literal id of an entry object that has a label and is not a rule, a group name or a block; '*' for an id the data decides. */
function entriesOf(fn: N): string[] {
  const ids: string[] = []
  walk(fn.body ?? fn, (n) => {
    if (n.type !== 'ObjectExpression') return
    const props = new Map<string, N>()
    for (const p of n.properties) if (p.type === 'ObjectProperty') { const k = keyName(p.key); if (k) props.set(k, p.value) }
    const id = props.get('id')
    if (!id || !props.has('label')) return
    const kind = stringsOf(props.get('kind'))[0]
    if (kind !== undefined && kind !== 'item') return
    ids.push(id.type === 'StringLiteral' ? id.value : '*')
  })
  return ids
}

/** The names a function calls, by name. */
function calledIn(fn: N): string[] {
  const names: string[] = []
  walk(fn.body ?? fn, (n) => { if (n.type === 'CallExpression' && n.callee?.type === 'Identifier') names.push(n.callee.name) })
  return names
}

/** The functions that name the part's entry types as their return type, with the entries each writes: its own, and
 *  those of a function of the same file it calls (a row function is how a menu draws the rows the data decides). */
function menuFunctions(program: N): MenuFn[] {
  const found: Array<MenuFn & { calls: string[] }> = []
  const add = (name: string, line: number, fn: N) => found.push({ name, line, entries: entriesOf(fn), calls: calledIn(fn) })
  walk(program, (n) => {
    if (n.type === 'FunctionDeclaration' && n.id && namesEntryType(n.returnType)) add(n.id.name, n.loc?.start.line ?? 0, n)
    else if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.init && (n.init.type === 'ArrowFunctionExpression' || n.init.type === 'FunctionExpression') && namesEntryType(n.init.returnType)) {
      add(n.id.name, n.loc?.start.line ?? 0, n.init)
    }
  })
  const byName = new Map(found.map((f) => [f.name, f]))
  const all = (f: MenuFn & { calls: string[] }, seen: ReadonlySet<string>): string[] => [
    ...f.entries,
    ...f.calls.flatMap((name) => (byName.has(name) && !seen.has(name) ? all(byName.get(name)!, new Set([...seen, name])) : [])),
  ]
  return found.map((f) => ({ name: f.name, line: f.line, entries: all(f, new Set([f.name])) }))
}

/** The one prop a file hands a test id to another component by; data-testid is written on the file's own element. */
const HANDED = 'testId'

/** The components whose `title` is a heading they draw on the page, not a hover. */
const HEADING_TITLE: ReadonlySet<string> = new Set(['BucketToggleCard', 'ConfirmCard', 'DialogCallout', 'ListHeading', 'RightBar', 'Section'])

/** Every id a file hands on: a testId attribute of an element, or a testId key of an object, each with whether a title
 *  is written in the same place (a title that says nothing, or one a spread brings, is not read). */
function handedOf(program: N): Handed[] {
  const out: Handed[] = []
  const take = (written: ReadonlyMap<string, N | null>, heading: boolean): void => {
    if (!written.has(HANDED)) return
    const titled = !heading && written.has('title') && !emptyLiteral(written.get('title'))
    out.push(...anchorsOf(written.get(HANDED)).anchors.map((a) => ({ ...a, titled })))
  }
  walk(program, (n) => {
    const written = new Map<string, N | null>()
    if (n.type === 'JSXOpeningElement') {
      for (const a of n.attributes ?? []) if (a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier') written.set(a.name.name, a.value ?? null)
      take(written, HEADING_TITLE.has(n.name?.name as string))
    } else if (n.type === 'ObjectExpression') {
      for (const p of n.properties ?? []) { const k = p.type === 'ObjectProperty' ? keyName(p.key) : undefined; if (k) written.set(k, p.value) }
      take(written, false)
    }
  })
  return out
}

/** Every test id a file writes: a data-testid or testId attribute, or a testId key of an object. */
function testIdsOf(program: N): Anchor[] {
  const out: Anchor[] = []
  walk(program, (n, parent) => {
    if (n.type === 'JSXAttribute' && n.name?.type === 'JSXIdentifier' && TEST_ID_ATTRS.has(n.name.name)) out.push(...anchorsOf(n.value).anchors)
    else if (n.type === 'ObjectProperty' && parent?.type === 'ObjectExpression') {
      const k = keyName(n.key)
      if (k && TEST_ID_ATTRS.has(k)) out.push(...anchorsOf(n.value).anchors)
    }
  })
  return out
}

export function parseSource(code: string, file: string): N {
  const plugins: Array<'typescript' | 'jsx'> = file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']
  const parsed = parse(code, { sourceType: 'module', plugins, errorRecovery: true }) as unknown as { program: N; errors?: Array<{ message?: string }> }
  if ((parsed.errors ?? []).length > 0) throw new Error(`${file}: the parser could not read it: ${parsed.errors!.map((e) => e.message).join('; ')}`)
  return parsed.program
}

/** Everything one source file holds, from one parse. */
export function scanFile(code: string, file: string): FileScan {
  const program = parseSource(code, file)
  const sites: Site[] = []
  const objects = objectsOfFile(program)
  walkWithin(program, (n, within) => {
    if (n.type !== 'JSXOpeningElement') return
    const site = siteOf(n, file, lookupIn(objects, within))
    if (site) sites.push(site)
  })
  return { read: readMenus(program), sites, testIds: testIdsOf(program), handed: handedOf(program), functions: menuFunctions(program) }
}

/** What one source file holds of menus: each by its line. */
export function scanSource(code: string, file: string): Read {
  return scanFile(code, file).read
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

/** Every renderer file, by its path from the repo root, with all it holds. */
export function scanRenderer(): Map<string, FileScan> {
  const out = new Map<string, FileScan>()
  for (const full of sourceFiles(RENDERER)) {
    const file = relative(ROOT, full).split(sep).join('/')
    out.set(file, scanFile(readFileSync(full, 'utf8'), file))
  }
  return out
}

/** The renderer files that hold anything of a menu (one-menu.test.ts reads these). */
export function menuFiles(all: Map<string, FileScan>, wordFiles: readonly string[]): Map<string, Read> {
  const out = new Map<string, Read>()
  for (const [file, scan] of all) {
    const read = scan.read
    if (read.roles.length + read.popups.length + read.contexts.length + read.mounts.length > 0 || read.draws || wordFiles.includes(file)) out.set(file, read)
  }
  return out
}
