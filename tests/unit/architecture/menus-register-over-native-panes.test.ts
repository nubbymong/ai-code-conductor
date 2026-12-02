// Every menu, popover and backdrop registers over the native panes.
//
// The browser pane and the claude.ai account pane (artifacts) are native
// views that main paints above every pixel of HTML, so anything drawn where a
// pane is sits BEHIND it unless the pane steps aside. It steps aside only when
// told, through src/renderer/stores/paneOcclusionStore.ts: a dialog holds
// `useOccludesNativePanes()`, a menu or popover holds
// `useMenuOccludesNativePanes()`. A menu that forgets is cut off at the pane's
// edge: the 2026-12-02 report (aicc_planning#501), the sidebar's session menu
// with Switch Account and Close Session hidden behind the artifacts pane.
//
// WHAT IS READ: every .tsx file under src/renderer, parsed (a file the parser
// cannot read fails, naming it).
//
// WHAT COUNTS AS A LAYER, per JSX element:
//  - `role="menu"` or `role="dialog"`;
//  - a `className` whose written text has the class `fixed` (a string, a
//    template's text, or any string inside the expression);
//  - a `style` with `position: 'fixed'`, and any object literal anywhere in
//    the component that sets `position: 'fixed'` (a style built first and
//    handed over later).
//
// WHO OWNS IT: the nearest enclosing function with a PascalCase name (a
// function declaration, or a function given to a const, directly or through
// memo/forwardRef). That component REGISTERS when it calls
// `useOccludesNativePanes` or `useMenuOccludesNativePanes` somewhere in its
// body, or renders a component (by name, from any file here) that registers:
// a backdrop drawn beside the panel component that holds the registration is
// covered by it. A layer drawn in a component that does not register is a
// failure, unless the component is on the allow-list below with its reason.
// The check is per component, not per branch or per open state: a component
// that registers anywhere in its body passes, so the hook's `active` argument
// must be the menu's own open state (the occlusion tests check that).
// An allow-list entry that no longer names an unregistered layer fails too, so
// the list cannot rot.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { parse } from '@babel/parser'

const ROOT = resolve(__dirname, '..', '..', '..')
const RENDERER = join(ROOT, 'src', 'renderer')
const HOOKS = new Set(['useOccludesNativePanes', 'useMenuOccludesNativePanes'])

/**
 * Components that draw a layer and do NOT register, each with why that is
 * right. Keyed `<path from the repo root>#<Component>`.
 */
const ALLOWED: Record<string, string> = {
  'src/renderer/components/command-bar/chips.tsx#ReservedLabel':
    'an invisible measuring span parked off-screen (left: -9999) to read a label width; nothing is ever drawn there',
  'src/renderer/components/command-bar/menus.tsx#MenuItem':
    "a menu item's submenu, drawn only inside the open Menu that holds it; that Menu registers for as long as it is open",
  'src/renderer/components/DebugPanel.tsx#DebugPanel':
    'not mounted anywhere in the app: nothing imports it',
  'src/renderer/onboarding/OnboardingHarness.tsx#BackToSetup':
    'a status card that stays up for as long as setup steps aside for a terminal (minutes, not a menu); holding the flag would freeze any pane as a still image for all that time',
}

type N = { type: string; loc?: { start: { line: number } }; [k: string]: any }
const SKIP_KEYS = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'range'])

function walk(node: N, visit: (n: N, ancestors: N[]) => void, ancestors: N[] = []): void {
  visit(node, ancestors)
  ancestors.push(node)
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, visit, ancestors) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, visit, ancestors)
  }
  ancestors.pop()
}

function parseTsx(code: string, label: string): N {
  let file: { program: N; errors?: Array<{ message?: string }> }
  try {
    file = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true }) as unknown as typeof file
  } catch (err) {
    throw new Error(`${label}: the parser could not read it: ${(err as Error).message}`)
  }
  if ((file.errors ?? []).length > 0) throw new Error(`${label}: the parser could not read it: ${file.errors!.map((e) => e.message).join('; ')}`)
  return file.program
}

function tsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...tsxFiles(full))
    else if (name.endsWith('.tsx')) out.push(full)
  }
  return out
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const isPascal = (name: string | undefined): name is string => !!name && /^[A-Z][A-Za-z0-9]*$/.test(name)

/** The name a function goes by: its own, or the const it is given to (directly, or through memo/forwardRef). */
function functionName(fn: N, ancestors: N[]): string | undefined {
  if (fn.id?.name) return fn.id.name
  let i = ancestors.length - 1
  while (i >= 0 && ancestors[i].type === 'CallExpression') i--
  const holder = ancestors[i]
  if (holder?.type === 'VariableDeclarator' && holder.id?.type === 'Identifier') return holder.id.name
  if (holder?.type === 'ExportDefaultDeclaration') return 'default'
  return undefined
}

/** Every string written inside an expression: literals and template text. */
function stringsIn(node: N): string[] {
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === 'StringLiteral') out.push(n.value)
    else if (n.type === 'TemplateElement') out.push(n.value?.cooked ?? n.value?.raw ?? '')
  })
  return out
}

const hasFixedClass = (text: string) => /(^|\s)fixed(\s|$)/.test(text)
const isPositionFixed = (n: N) =>
  n.type === 'ObjectProperty' &&
  ((n.key?.type === 'Identifier' && n.key.name === 'position') || (n.key?.type === 'StringLiteral' && n.key.value === 'position')) &&
  n.value?.type === 'StringLiteral' && n.value.value === 'fixed'

function attrValueStrings(attr: N): string[] {
  const v = attr.value
  if (!v) return []
  if (v.type === 'StringLiteral') return [v.value]
  if (v.type === 'JSXExpressionContainer') return stringsIn(v.expression)
  return []
}

interface Layer { line: number; what: string }
interface Owner { file: string; component: string; node: N | null; layers: Layer[] }

/** The PascalCase function that owns a node: the nearest enclosing one. */
function ownerOf(ancestors: N[]): { name: string; node: N } | null {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i]
    if (!FUNCTIONS.has(a.type)) continue
    const name = functionName(a, ancestors.slice(0, i))
    if (isPascal(name)) return { name, node: a }
  }
  return null
}

const callsHook = (fn: N): boolean => {
  let yes = false
  walk(fn, (n) => { if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && HOOKS.has(n.callee.name)) yes = true })
  return yes
}

/** The JSX element names a function renders (`<Foo>`, not `<div>`). */
const rendered = (fn: N): Set<string> => {
  const out = new Set<string>()
  walk(fn, (n) => { if (n.type === 'JSXOpeningElement' && n.name?.type === 'JSXIdentifier' && isPascal(n.name.name)) out.add(n.name.name) })
  return out
}

/** Every component under src/renderer that draws a layer, with whether it registers. */
function scan(): Array<Owner & { registers: boolean }> {
  const owners = new Map<string, Owner>()
  /** Every component, by name, whether or not it draws a layer: what it renders, and whether it calls a hook. */
  const components: Array<{ name: string; calls: boolean; renders: Set<string> }> = []
  for (const full of tsxFiles(RENDERER)) {
    const file = relative(ROOT, full).split(sep).join('/')
    const program = parseTsx(readFileSync(full, 'utf8'), file)
    walk(program, (n, ancestors) => {
      if (FUNCTIONS.has(n.type)) {
        const name = functionName(n, ancestors)
        if (isPascal(name)) components.push({ name, calls: callsHook(n), renders: rendered(n) })
      }
    })
    walk(program, (n, ancestors) => {
      let what: string | null = null
      if (n.type === 'JSXOpeningElement') {
        for (const attr of n.attributes ?? []) {
          if (attr.type !== 'JSXAttribute') continue
          const name = attr.name?.name
          if (name === 'role') {
            const role = attrValueStrings(attr).find((r) => r === 'menu' || r === 'dialog')
            if (role) what = `role="${role}"`
          } else if (name === 'className') {
            if (attrValueStrings(attr).some(hasFixedClass)) what = what ?? 'a fixed className'
          }
        }
      } else if (isPositionFixed(n)) {
        what = "position: 'fixed'"
      }
      if (!what) return
      const owner = ownerOf(ancestors)
      const component = owner?.name ?? '(module)'
      const key = `${file}#${component}`
      const entry = owners.get(key) ?? { file, component, node: owner?.node ?? null, layers: [] }
      entry.layers.push({ line: n.loc?.start.line ?? 0, what })
      owners.set(key, entry)
    })
  }
  // A component registers when it calls a hook, or renders one that does
  // (to any depth: grown until nothing changes).
  const registering = new Set(components.filter((c) => c.calls).map((c) => c.name))
  for (let grew = true; grew;) {
    grew = false
    for (const c of components) {
      if (registering.has(c.name)) continue
      if ([...c.renders].some((r) => registering.has(r))) { registering.add(c.name); grew = true }
    }
  }
  return [...owners.values()].map((o) => ({
    ...o,
    registers: !!o.node && (callsHook(o.node) || [...rendered(o.node)].some((r) => registering.has(r))),
  }))
}

const found = scan()
const unregistered = found.filter((o) => !o.registers)
const keyOf = (o: Owner) => `${o.file}#${o.component}`

describe('menus, popovers and backdrops register over the native panes', () => {
  it('the scan reads the app: it finds the layers it must (a broken scan cannot pass empty)', () => {
    const keys = new Set(found.map(keyOf))
    expect(found.length).toBeGreaterThan(30)
    for (const k of [
      'src/renderer/components/sidebar/SessionContextMenu.tsx#SessionContextMenu',
      'src/renderer/components/ui/RowMenu.tsx#RowMenu',
      'src/renderer/components/GuidedTour.tsx#GuidedTour',
      'src/renderer/components/command-bar/menus.tsx#Menu',
      'src/renderer/components/TerminalContextMenu.tsx#TerminalContextMenu',
    ]) expect(keys.has(k), k).toBe(true)
  })

  it('every component that draws a menu, popover or backdrop registers, or is allowed with a reason', () => {
    const offenders = unregistered
      .filter((o) => !(keyOf(o) in ALLOWED))
      .map((o) => `${keyOf(o)} (${o.layers.map((l) => `line ${l.line}: ${l.what}`).join('; ')})`)
    expect(offenders, 'call useMenuOccludesNativePanes(open) in the menu component (or useOccludesNativePanes() for a dialog)').toEqual([])
  })

  it('every allow-list entry still names a component that draws a layer without registering', () => {
    const live = new Set(unregistered.map(keyOf))
    const stale = Object.keys(ALLOWED).filter((k) => !live.has(k))
    expect(stale, 'remove these entries: they register now, or no longer draw a layer').toEqual([])
    for (const [k, why] of Object.entries(ALLOWED)) expect(why.trim().length, k).toBeGreaterThan(20)
  })
})
