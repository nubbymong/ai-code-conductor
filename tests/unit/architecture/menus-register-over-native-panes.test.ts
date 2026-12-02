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
// memo/forwardRef).
//
// WHEN A LAYER IS COVERED, in three ways:
//  1. its owner calls a hook with no argument (or `true`): the flag is held for
//     as long as the owner is mounted, so every layer it draws is covered;
//  2. a component that registers WRAPS the layer (a `<DialogOverlay>` around a
//     panel) or sits INSIDE the layer's own element. A component that registers
//     elsewhere in the same owner, in another branch, does NOT cover it: that
//     was how SetupDialog's "Loading..." backdrop passed without a flag;
//  3. its owner calls a hook with a state (`open`, `menu !== null`): the flag is
//     held only while that state holds. This is the one that can drift, because
//     a layer added later is covered only if it too is drawn while that state
//     holds. So each such owner is PINNED below to the number of layers that
//     rest on its hook: adding a layer to it fails the test until someone has
//     checked the new layer is drawn only while the hook's state holds (or
//     wrapped it in a component that registers) and has updated the pin.
// A layer no case covers is a failure, unless its component is on the
// allow-list below with its reason. An allow-list entry or a pin that no longer
// names what it says fails too, so neither list can rot.
//
// PORTALS. A registration holds only while its tab is on screen (TabOnScreen
// in the store: a drawer left open on a page the user switched away from
// holds nothing). A portal onto document.body leaves its tab's box, so it
// stays on screen when the tab is hidden and its hold must stay too. So every
// `createPortal` call either wraps its content in `<PortalOnScreen>` or sits
// in a component that registers with `{ onBody: true }`; and `{ onBody: true }`
// is accepted only from a component that portals, so it cannot be used to
// dodge the tab rule.
//
// ESCAPE. The same rule holds for the Escape key: useDialogEscape hears
// nothing while its tab is hidden (a drawer left open there would swallow the
// Escape meant for the terminal in front and close itself unseen), so a
// component that calls it and portals what it draws, or renders a component
// that does (AccountsModal's callers: the hook runs in the dialog's own
// component, OUTSIDE the portal's <PortalOnScreen>), passes `{ onBody: true }`
// as its fourth argument, and only such a component may.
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
  'src/renderer/components/ResumeSessionsPrompt.tsx#ResumeSessionsPrompt':
    'the startup resume card: not a menu, and the user may leave it up while they work (it has no outside-click dismiss); holding the flag would freeze every pane as a still image, and park a pane opened meanwhile, until the card is answered',
  'src/renderer/components/tokenomics/SessionDetailDrawer.tsx#SessionDetailDrawer':
    'draws only the drawer scrim; DrawerContent, rendered under the same `selected` check, draws the panel and holds the flag for exactly as long as the drawer is mounted',
}

/**
 * Components whose layers rest on a hook called with a state (case 3 in the
 * header), pinned to the number of layers that rest on it. Each note says
 * which layers those are and why the state is the right one. Keyed like ALLOWED.
 */
const PINNED: Record<string, number> = {
  'src/renderer/components/ui/RowMenu.tsx#RowMenu': 1, // the menu panel, drawn only while `open`
  'src/renderer/components/Sidebar.tsx#Sidebar': 1, // the + New menu, drawn only while showNewMenu
  'src/renderer/components/TabBar.tsx#TabBar': 1, // the tab's menu, drawn only while `menu` is set
  'src/renderer/components/ScreenshotButton.tsx#ScreenshotButton': 1, // the Snap dropdown, only while showDropdown
  'src/renderer/components/CanvasHistoryControl.tsx#CanvasHistoryControl': 1, // the history menu, only while `open`
  'src/renderer/components/ConductorServicesPanel.tsx#ConductorServicesPanel': 1, // the services popover, only while `open`
  'src/renderer/components/MultiAccountStatusline.tsx#IdentityOverflow': 1, // the account overflow, only while `open`
  'src/renderer/components/command-bar/NotesTool.tsx#NotesTool': 2, // the popover and its backdrop, only while a note is open
  'src/renderer/components/sidebar/ConfigLoadFailedRailIndicator.tsx#ConfigLoadFailedRailIndicator': 2, // the notice and its backdrop, only while `open`
  'src/renderer/components/TipCard.tsx#TipCard': 3, // the card itself (long-lived, deliberately NOT held) and the overflow menu with its backdrop (only while overflowOpen)
  'src/renderer/components/TrainingWalkthrough.tsx#TrainingWalkthrough': 3, // the dialog card and the two frames around it: held while first-run or expanded; the collapsed help card is a corner card the app stays usable beside, deliberately NOT held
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

interface Layer {
  line: number
  what: string
  /**
   * The names of the components that could register this layer: the ones that
   * WRAP it (a `<DialogOverlay>` around a panel, within the same function),
   * the ones that sit INSIDE its own element, and the element's own name. A
   * layer that is not an element (a style object built first) has no element:
   * every component its function renders counts.
   */
  via: Set<string>
}
interface Owner { file: string; component: string; node: N | null; layers: Layer[] }

/** How a component calls the registration hooks. */
type Calls =
  | 'none'
  /** No argument, or `true`: held for as long as the component is mounted. */
  | 'always'
  /** With a state (`open`, `menu !== null`): held only while that state holds. */
  | 'conditional'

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

const hookCalls = (fn: N): Calls => {
  let kind: Calls = 'none'
  walk(fn, (n) => {
    if (n.type !== 'CallExpression' || n.callee?.type !== 'Identifier' || !HOOKS.has(n.callee.name)) return
    const arg = n.arguments?.[0]
    const always = !arg || (arg.type === 'BooleanLiteral' && arg.value === true)
    if (always) kind = 'always'
    else if (kind === 'none') kind = 'conditional'
  })
  return kind
}

/** The JSX element names a node renders (`<Foo>`, not `<div>`). */
const rendered = (node: N): Set<string> => {
  const out = new Set<string>()
  walk(node, (n) => { if (n.type === 'JSXOpeningElement' && n.name?.type === 'JSXIdentifier' && isPascal(n.name.name)) out.add(n.name.name) })
  return out
}

const pascalNameOf = (el: N): string | undefined => {
  const name = el.openingElement?.name
  return name?.type === 'JSXIdentifier' && isPascal(name.name) ? name.name : undefined
}

/** A call made at a place in a component: a portal, or a hold with `{ onBody: true }`. */
interface Site { file: string; component: string; line: number }
interface Portal extends Site {
  /** Its content is a `<PortalOnScreen>` element. */
  wrapped: boolean
}
/** Every `createPortal(...)` call under src/renderer (filled by scan()). */
const portals: Portal[] = []
/** Every registration hook called with `{ onBody: true }` (filled by scan()). */
const onBodyHolds: Site[] = []
/** Every `useDialogEscape(...)` call, and whether it passes `{ onBody: true }` as its fourth argument (filled by scan()). */
interface EscapeCall extends Site { onBody: boolean }
const escapeCalls: EscapeCall[] = []
/** The components that portal, or render one that does, to any depth (filled by scan()). */
const reachesPortal = new Set<string>()

const isCreatePortal = (callee: N | undefined): boolean =>
  (callee?.type === 'Identifier' && callee.name === 'createPortal') ||
  (callee?.type === 'MemberExpression' && callee.property?.type === 'Identifier' && callee.property.name === 'createPortal')

/** `{ onBody: true }`, written as an object literal. */
const saysOnBody = (arg: N | undefined): boolean =>
  arg?.type === 'ObjectExpression' && (arg.properties ?? []).some((p: N) =>
    p.type === 'ObjectProperty' &&
    ((p.key?.type === 'Identifier' && p.key.name === 'onBody') || (p.key?.type === 'StringLiteral' && p.key.value === 'onBody')) &&
    p.value?.type === 'BooleanLiteral' && p.value.value === true)

interface Scanned extends Owner {
  /** How the owner calls the hooks. */
  calls: Calls
  /** The layers no component wraps or holds that registers: they rest on the owner's own hook, or on nothing. */
  bare: Layer[]
  /** The owner draws a layer that nothing registers for. */
  unregistered: boolean
}

/** Every component under src/renderer that draws a layer, and how its layers are covered. */
function scan(): Scanned[] {
  const owners = new Map<string, Owner>()
  /** Every component, by name, whether or not it draws a layer: what it renders, and whether it calls a hook. */
  const components: Array<{ name: string; calls: boolean; renders: Set<string> }> = []
  for (const full of tsxFiles(RENDERER)) {
    const file = relative(ROOT, full).split(sep).join('/')
    const program = parseTsx(readFileSync(full, 'utf8'), file)
    walk(program, (n, ancestors) => {
      if (FUNCTIONS.has(n.type)) {
        const name = functionName(n, ancestors)
        if (isPascal(name)) components.push({ name, calls: hookCalls(n) !== 'none', renders: rendered(n) })
      }
      if (n.type !== 'CallExpression') return
      const site = { file, component: ownerOf(ancestors)?.name ?? '(module)', line: n.loc?.start.line ?? 0 }
      if (isCreatePortal(n.callee)) {
        const content = n.arguments?.[0]
        portals.push({ ...site, wrapped: content?.type === 'JSXElement' && pascalNameOf(content) === 'PortalOnScreen' })
      } else if (n.callee?.type === 'Identifier' && HOOKS.has(n.callee.name) && saysOnBody(n.arguments?.[1])) {
        onBodyHolds.push(site)
      } else if (n.callee?.type === 'Identifier' && n.callee.name === 'useDialogEscape') {
        escapeCalls.push({ ...site, onBody: saysOnBody(n.arguments?.[3]) })
      }
    })
    walk(program, (n, ancestors) => {
      let what: string | null = null
      /** The element the layer is drawn by, when there is one. */
      let element: N | null = null
      if (n.type === 'JSXOpeningElement') {
        element = ancestors[ancestors.length - 1] ?? null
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
        for (let i = ancestors.length - 1; i > 0; i--) {
          if (ancestors[i].type === 'JSXOpeningElement') { element = ancestors[i - 1]; break }
        }
      }
      if (!what) return
      const owner = ownerOf(ancestors)
      const component = owner?.name ?? '(module)'
      const key = `${file}#${component}`
      const entry = owners.get(key) ?? { file, component, node: owner?.node ?? null, layers: [] }
      const via = new Set<string>()
      if (element?.type === 'JSXElement') {
        const from = owner ? ancestors.lastIndexOf(owner.node) + 1 : 0
        for (const a of ancestors.slice(from)) {
          const wrapper = a.type === 'JSXElement' ? pascalNameOf(a) : undefined
          if (wrapper) via.add(wrapper)
        }
        for (const inner of rendered(element)) via.add(inner)
      } else if (owner) {
        for (const r of rendered(owner.node)) via.add(r)
      }
      entry.layers.push({ line: n.loc?.start.line ?? 0, what, via })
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
  // A component reaches a portal when it portals, or renders one that does.
  for (const p of portals) reachesPortal.add(p.component)
  for (let grew = true; grew;) {
    grew = false
    for (const c of components) {
      if (reachesPortal.has(c.name)) continue
      if ([...c.renders].some((r) => reachesPortal.has(r))) { reachesPortal.add(c.name); grew = true }
    }
  }
  return [...owners.values()].map((o) => {
    const calls = o.node ? hookCalls(o.node) : 'none'
    const bare = o.layers.filter((l) => ![...l.via].some((v) => registering.has(v)))
    return { ...o, calls, bare, unregistered: calls === 'none' && bare.length > 0 }
  })
}

const found = scan()
const unregistered = found.filter((o) => o.unregistered)
const keyOf = (o: Owner) => `${o.file}#${o.component}`
/** The owners with layers that rest on a hook called with a state (case 3 in the header), and how many. */
const reliant = found.filter((o) => o.calls === 'conditional' && o.bare.length > 0)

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
      .map((o) => `${keyOf(o)} (${o.bare.map((l) => `line ${l.line}: ${l.what}`).join('; ')})`)
    expect(offenders, 'call useMenuOccludesNativePanes(open) in the menu component (or useOccludesNativePanes() for a dialog)').toEqual([])
  })

  it('every allow-list entry still names a component that draws a layer without registering', () => {
    const live = new Set(unregistered.map(keyOf))
    const stale = Object.keys(ALLOWED).filter((k) => !live.has(k))
    expect(stale, 'remove these entries: they register now, or no longer draw a layer').toEqual([])
    for (const [k, why] of Object.entries(ALLOWED)) expect(why.trim().length, k).toBeGreaterThan(20)
  })

  it('every layer that rests on a hook called with a state is pinned, at exactly the count it has', () => {
    const wrong = reliant
      .filter((o) => PINNED[keyOf(o)] !== o.bare.length)
      .map((o) => `${keyOf(o)}: ${o.bare.length} layer(s) rest on its hook (${o.bare.map((l) => `line ${l.line}: ${l.what}`).join('; ')}), pinned at ${PINNED[keyOf(o)] ?? 'nothing'}`)
    expect(
      wrong,
      "a layer was added to (or taken from) a component whose hook holds only while a state is true: check the layer is drawn only while that state holds, or wrap it in a component that registers, then update PINNED",
    ).toEqual([])
  })

  it('every pin still names a component that draws that many layers on a hook called with a state', () => {
    const live = new Set(reliant.map(keyOf))
    const stale = Object.keys(PINNED).filter((k) => !live.has(k))
    expect(stale, 'remove these pins: the component no longer rests on a hook called with a state, or draws no layer').toEqual([])
    for (const [k, n] of Object.entries(PINNED)) expect(Number.isInteger(n) && n > 0, k).toBe(true)
  })
})

describe('a portal onto document.body keeps its hold when its tab is hidden', () => {
  const siteKey = (s: Site) => `${s.file}#${s.component}`
  const at = (s: Site) => `${siteKey(s)} (line ${s.line})`

  it('the scan finds the portals it must (a broken scan cannot pass empty)', () => {
    const keys = new Set(portals.map(siteKey))
    for (const k of [
      'src/renderer/components/ui/RowMenu.tsx#RowMenu',
      'src/renderer/components/settings/accounts/accounts-ui.tsx#AccountsModal',
    ]) expect(keys.has(k), k).toBe(true)
    expect(onBodyHolds.map(siteKey)).toContain('src/renderer/components/ui/RowMenu.tsx#RowMenu')
  })

  it('every portal wraps its content in <PortalOnScreen>, or its component registers with { onBody: true }', () => {
    const onBody = new Set(onBodyHolds.map(siteKey))
    const loose = portals.filter((p) => !p.wrapped && !onBody.has(siteKey(p))).map(at)
    expect(
      loose,
      'a portal stays on screen when its tab is hidden: wrap its content in <PortalOnScreen> (a registering component inside it), or pass { onBody: true } to the hook of the component that portals',
    ).toEqual([])
  })

  it('{ onBody: true } comes only from a component that portals what it draws', () => {
    const portalling = new Set(portals.map(siteKey))
    const stray = onBodyHolds.filter((h) => !portalling.has(siteKey(h))).map(at)
    expect(stray, 'drop { onBody: true }: this component draws in its tab, so its hold must follow the tab').toEqual([])
  })
})

describe('Escape: a dialog in a hidden tab hears nothing, unless it portals out of the tab', () => {
  const at = (s: Site) => `${s.file}#${s.component} (line ${s.line})`

  it('the scan finds the Escape callers it must (a broken scan cannot pass empty)', () => {
    const keys = new Set(escapeCalls.map((c) => `${c.file}#${c.component}`))
    expect(escapeCalls.length).toBeGreaterThan(15)
    for (const k of [
      'src/renderer/components/memory/MemoryReadingDrawer.tsx#MemoryReadingDrawer',
      'src/renderer/components/WindowPickerModal.tsx#WindowPickerModal',
      'src/renderer/components/settings/accounts/ManagedAccountsSection.tsx#ExternalAckDialog',
      'src/renderer/components/settings/accounts/AddProviderAccountDialog.tsx#AddProviderAccountDialog',
      'src/renderer/components/settings/accounts/AddProviderAccountDialog.tsx#SignInAgainDialog',
    ]) expect(keys.has(k), k).toBe(true)
    for (const name of ['AccountsModal', 'ExternalAckDialog', 'AddProviderAccountDialog']) expect(reachesPortal.has(name), name).toBe(true)
  })

  it('a component that calls useDialogEscape and portals what it draws (or renders a component that does) passes { onBody: true }', () => {
    const missing = escapeCalls.filter((c) => reachesPortal.has(c.component) && !c.onBody).map(at)
    expect(
      missing,
      'this dialog is portalled onto document.body, so it stays on screen when its tab is hidden: pass { onBody: true } as the fourth argument of useDialogEscape, or it stops closing on Escape',
    ).toEqual([])
  })

  it('{ onBody: true } on useDialogEscape comes only from a component that reaches a portal', () => {
    const stray = escapeCalls.filter((c) => c.onBody && !reachesPortal.has(c.component)).map(at)
    expect(stray, 'drop { onBody: true }: this component draws in its tab, so it must stop hearing Escape when the tab is hidden').toEqual([])
  })
})
