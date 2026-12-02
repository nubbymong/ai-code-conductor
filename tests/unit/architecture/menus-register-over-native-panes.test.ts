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
// ESCAPE. The same rule holds for the Escape key: useDialogEscape and
// useFocusTrap hear nothing while their tab is hidden (a drawer left open there
// would swallow the Escape meant for the terminal in front and close itself
// unseen). A component whose OWN surface is portalled onto document.body stays
// on screen when its tab hides, and its hook runs in its own body, OUTSIDE the
// portal's <PortalOnScreen>: so it passes `{ onBody: true }` as the hook's
// fourth argument, and only such a component may. Its own surface is
// portalled when it calls createPortal itself (AddProfileModal, AccountsModal),
// or renders, directly, a wrapper that portals its `children` (AccountsModal's
// callers). Rendering a component that portals only ITS OWN content (a RowMenu,
// the usage chip's popover) does not count: that leaves the caller in its tab.
//
// KEYS. Every hand-written key listener (`addEventListener('keydown' | 'keyup'
// | 'keypress', ...)`) under src/renderer, in .ts and .tsx alike, belongs to a
// component or hook that asks `useSurfaceOnScreen()` and adds no listener
// while it is false (a layer left open in a hidden, kept-mounted tab must not
// take keys meant for the tab in front: the Switch account picker switched
// the account on a 1 typed into a page's field), or that portals itself and
// holds with `{ onBody: true }` (it stays on screen when its tab hides), or is
// listed in KEYS_OUTSIDE_TABS with why. A listed entry is one of these kinds:
//  - drawn outside every tab: the root App, the sidebar, the tab strip, the
//    footer, the window-level overlays and onboarding pages;
//  - an app-wide shortcut meant to work from any tab;
//  - a listener whose own check already acts only for what is on screen: the
//    active terminal's chords, Tab containment (a hidden surface has no tab
//    stops), the canvas zoom chord (focus in the pane or the pointer over it)
//    and the canvas library's / and Escape (they act only on its own search
//    box, which a hidden tab cannot focus, and take / from no field);
//  - outside the app window (the Snap overlay's own window), or not mounted
//    anywhere (DebugPanel);
//  - a known gap: an Agent Canvas listener, which this change may not touch,
//    that still hears keys from a canvas in a hidden session (the canvas
//    pane's Escape and ArrowUp, the evidence recall's arrow keys, the history
//    menu's Escape), left for a canvas change.
// The four Agent Canvas entries add five listeners: three are those gaps, and
// two (the zoom chord, the library's keys) carry their own check.
//
// What is checked about a KEYS_OUTSIDE_TABS entry, and what is not:
//  - the count of unchecked listeners it names is exact;
//  - it is pinned in DRAWN_FROM, or named in MOUNT_INDEPENDENT with a reason its
//    listing does not rest on where the component is mounted. An entry in
//    neither fails, so a listing that says "drawn outside every tab" cannot be
//    added without the mount files being pinned;
//  - a DRAWN_FROM entry is drawn only from the files pinned for it (a mount in
//    a new file fails), and App.tsx keeps it, and every component that draws
//    it, out of TabOnScreen, renderPage and renderSessions (matched by name);
//  - NOT checked: that a MOUNT_INDEPENDENT reason is true (a person reads
//    those), and the mounts of a component the scan cannot see (one not drawn
//    as a JSX element).
// Keyed by component alone, the first listing put TrainingWalkthrough outside
// every tab while the Settings page drew a second one inline in its own tab.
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

/**
 * Hand-written key listeners that may hear keys from any tab, each with why.
 * Each entry is one of these kinds (the header's KEYS paragraph lists them in
 * full): the component or hook is drawn outside every tab (the window-level
 * overlays, the sidebar, the tab strip, the footer); the listener is an
 * app-wide shortcut; it already acts only for what is on screen by its own
 * check; it is outside the app window (the Snap overlay) or not mounted
 * anywhere (DebugPanel); or it is an Agent Canvas listener this change may not
 * touch. The four canvas entries add five listeners, and three of them are
 * known gaps that still hear keys from a canvas in a hidden session
 * (CanvasSurface's Escape and ArrowUp, CanvasEvidenceRecall,
 * CanvasHistoryControl), left for a canvas change.
 * Keyed `<path from the repo root>#<the component, hook or function that adds
 * it>`, and pinned to how many such listeners it adds, so one added later is
 * looked at too.
 */
const KEYS_OUTSIDE_TABS: Record<string, { listeners: number; why: string }> = {
  'src/renderer/App.tsx#App': { listeners: 1, why:
    "the app itself, outside every tab; its one listener (Escape closes the active session's browser pane) acts only while the session area is the tab on screen (view === 'sessions')" },
  'src/renderer/hooks/useKeyboardShortcuts.ts#useKeyboardShortcuts': { listeners: 2, why:
    'the app-wide shortcuts (Ctrl+Tab, Ctrl+1-9, Ctrl+T, Ctrl+W, Ctrl+B, the glyph capture and repaint chords): meant to work from any tab; the repaint chord picks the terminal on screen itself' },
  'src/renderer/components/Sidebar.tsx#Sidebar': { listeners: 1, why:
    'the sidebar, outside every tab: its New config and Rename session shortcuts are app-wide' },
  'src/renderer/components/github/GitHubPanel.tsx#GitHubPanel': { listeners: 1, why:
    'Ctrl+/ toggles the GitHub panel, an app-wide shortcut the tips library documents as working from anywhere in the app' },
  'src/renderer/components/TabBar.tsx#TabBar': { listeners: 1, why:
    "the tab strip's own right-click menu: the strip is outside every tab and always on screen" },
  'src/renderer/components/TipCard.tsx#TipCard': { listeners: 1, why:
    'the tip card: a window-level card App draws outside every tab' },
  'src/renderer/components/GuidedTour.tsx#GuidedTour': { listeners: 1, why:
    'the guided tour: a window-level overlay App draws outside every tab' },
  'src/renderer/components/SshEndNoticeDialog.tsx#SshEndNoticeDialog': { listeners: 1, why:
    'the End notice: a window-level dialog App draws outside every tab, above every other dialog' },
  'src/renderer/components/HideDockFeatureDialog.tsx#HideDockFeatureDialog': { listeners: 1, why:
    "the dock's hide confirm, opened from the sidebar dock: a window-level modal outside every tab" },
  'src/renderer/components/MultiAccountStatusline.tsx#IdentityOverflow': { listeners: 1, why:
    "the footer's account overflow: the footer is outside every tab and always on screen" },
  'src/renderer/components/sidebar/ConfigLoadFailedRailIndicator.tsx#ConfigLoadFailedRailIndicator': { listeners: 1, why:
    "the sidebar rail's config-load notice: the rail is outside every tab and always on screen" },
  'src/renderer/onboarding/HelloCodex.tsx#HelloCodex': { listeners: 3, why:
    'the Codex introduction: a window-level page App draws outside every tab' },
  'src/renderer/onboarding/CodexReconfirmPage.tsx#CodexReconfirmPage': { listeners: 1, why:
    'a window-level onboarding page App draws outside every tab' },
  'src/renderer/onboarding/CodexReplacePage.tsx#CodexReplacePage': { listeners: 1, why:
    'a window-level onboarding page App draws outside every tab' },
  'src/renderer/onboarding/contain-focus.ts#useContainFocus': { listeners: 1, why:
    'Tab containment for the window-level dialogs and onboarding pages (CloseDialog, SshCloseDialog, the End notice, OnboardingShell), and for the GitHub sign-in card (OAuthDeviceFlow, drawn in the Settings tab, which also passes its own on-screen check); a surface that is not on screen has no tab stops and traps nothing' },
  'src/renderer/components/terminal/terminalKeybindings.ts#installTerminalKeybindings': { listeners: 1, why:
    "the terminal's copy and paste chords: each terminal acts only while it is the active, shown one (opts.isActive) and no modal is open" },
  'src/renderer/snap-overlay/overlay-page.ts#startOverlayPage': { listeners: 1, why:
    "the Snap overlay's own window, not the app window: it has no tabs" },
  'src/renderer/components/DebugPanel.tsx#DebugPanel': { listeners: 1, why:
    'not mounted anywhere in the app: nothing imports it' },
  'src/renderer/components/AgentCanvasPane.tsx#CanvasSurface': { listeners: 2, why:
    'Agent Canvas, which this change may not touch. The zoom chord acts only with focus inside the pane or the pointer over it, which a hidden pane cannot have; the Escape and ArrowUp listener acts on a canvas in a hidden session too, left for a canvas change (see the 2026-12-02 CONTEXT.d fragment)' },
  'src/renderer/components/CanvasEvidenceRecall.tsx#CanvasEvidenceRecall': { listeners: 1, why:
    'Agent Canvas, which this change may not touch: its arrow keys step evidence in a canvas in a hidden session too; left for a canvas change (see the 2026-12-02 CONTEXT.d fragment)' },
  'src/renderer/components/CanvasHistoryControl.tsx#CanvasHistoryControl': { listeners: 1, why:
    'Agent Canvas, which this change may not touch: Escape closes its history menu in a hidden session too; left for a canvas change (see the 2026-12-02 CONTEXT.d fragment)' },
  'src/renderer/components/CanvasLibrary.tsx#CanvasLibrary': { listeners: 1, why:
    "Agent Canvas, which this change may not touch: its / and Escape act only on the library's own search box, which a hidden tab cannot focus, and / is taken from no field" },
}

/**
 * The KEYS_OUTSIDE_TABS entries that say "drawn outside every tab" (every entry
 * not named in MOUNT_INDEPENDENT below), with the proof: the files whose
 * components can draw it. A component is drawn by the
 * ones that render it (a JSX element `<Name`), and those by the ones that
 * render them, up to the root; this is every file on those paths (its own file
 * too, when it renders itself or a sibling does). An entry above is keyed by
 * component, but a component can be drawn from more than one place, and the
 * listing was wrong exactly that way once: TrainingWalkthrough was filed as a
 * window-level overlay App draws, while the Settings page draws a second one
 * inline in its own tab (follow-up 3). So the premise is checked per mount
 * site: a new mount in another file fails here until someone has checked that
 * place is outside every tab too (or has given the component the on-screen
 * check and taken it off KEYS_OUTSIDE_TABS).
 * Keyed like KEYS_OUTSIDE_TABS.
 */
const DRAWN_FROM: Record<string, string[]> = {
  'src/renderer/components/Sidebar.tsx#Sidebar': ['src/renderer/App.tsx'],
  'src/renderer/components/TabBar.tsx#TabBar': ['src/renderer/App.tsx'],
  'src/renderer/components/TipCard.tsx#TipCard': ['src/renderer/App.tsx'],
  'src/renderer/components/GuidedTour.tsx#GuidedTour': ['src/renderer/App.tsx'],
  'src/renderer/components/SshEndNoticeDialog.tsx#SshEndNoticeDialog': ['src/renderer/App.tsx'],
  // the dock is the sidebar's: App draws the Sidebar, the Sidebar the dock, the dock this
  'src/renderer/components/HideDockFeatureDialog.tsx#HideDockFeatureDialog': ['src/renderer/App.tsx', 'src/renderer/components/Sidebar.tsx', 'src/renderer/components/sidebar/AskConductorDock.tsx'],
  // the footer's: App draws the BottomBar, which draws the account statusline
  'src/renderer/components/MultiAccountStatusline.tsx#IdentityOverflow': ['src/renderer/App.tsx', 'src/renderer/components/BottomBar.tsx', 'src/renderer/components/MultiAccountStatusline.tsx'],
  'src/renderer/components/sidebar/ConfigLoadFailedRailIndicator.tsx#ConfigLoadFailedRailIndicator': ['src/renderer/App.tsx', 'src/renderer/components/Sidebar.tsx'],
  // the setup flow's step (OnboardingHarness) and the one-time takeover (HelloCodexHost)
  'src/renderer/onboarding/HelloCodex.tsx#HelloCodex': ['src/renderer/App.tsx', 'src/renderer/onboarding/HelloCodex.tsx', 'src/renderer/onboarding/OnboardingHarness.tsx'],
  'src/renderer/onboarding/CodexReconfirmPage.tsx#CodexReconfirmPage': ['src/renderer/App.tsx'],
  'src/renderer/onboarding/CodexReplacePage.tsx#CodexReplacePage': ['src/renderer/App.tsx'],
  // nothing draws it
  'src/renderer/components/DebugPanel.tsx#DebugPanel': [],
}

/**
 * The KEYS_OUTSIDE_TABS entries that are NOT pinned in DRAWN_FROM, each with why
 * its listing does not rest on where the component is mounted. Keyed like
 * KEYS_OUTSIDE_TABS. An entry is in this list or in DRAWN_FROM, never both and
 * never neither: a listing that says "drawn outside every tab" is a claim about
 * where it is mounted, and needs the pin.
 */
const MOUNT_INDEPENDENT: Record<string, string> = {
  'src/renderer/App.tsx#App':
    'the root: main.tsx mounts it once, so it is outside every tab by definition, and its one listener tests for the session area itself',
  'src/renderer/hooks/useKeyboardShortcuts.ts#useKeyboardShortcuts':
    'app-wide shortcuts, meant to work from any tab; they are the keys that switch tab, so they cannot wait for a tab to be on screen',
  'src/renderer/components/github/GitHubPanel.tsx#GitHubPanel':
    'an app-wide shortcut (Ctrl+/ toggles the panel from anywhere, which the tips library documents); it is meant to hear keys while its own tab is hidden, wherever the panel is mounted',
  'src/renderer/onboarding/contain-focus.ts#useContainFocus':
    'a hook, not a surface: on each Tab key it looks for tab stops drawn inside its container, and a container that is not on screen has none, so it traps nothing wherever its caller is mounted',
  'src/renderer/components/terminal/terminalKeybindings.ts#installTerminalKeybindings':
    'not a component: each terminal acts only while it is the active, shown one (opts.isActive), whatever draws the terminal',
  'src/renderer/snap-overlay/overlay-page.ts#startOverlayPage':
    "the Snap overlay's own window, a separate page from the app window: it has no tabs and nothing mounts it inside one",
  'src/renderer/components/AgentCanvasPane.tsx#CanvasSurface':
    'Agent Canvas, which this change may not touch: no outside-every-tab claim is made, the entry says what it hears from a hidden session and is left for a canvas change',
  'src/renderer/components/CanvasEvidenceRecall.tsx#CanvasEvidenceRecall':
    'Agent Canvas, which this change may not touch: no outside-every-tab claim is made, the entry says what it hears from a hidden session and is left for a canvas change',
  'src/renderer/components/CanvasHistoryControl.tsx#CanvasHistoryControl':
    'Agent Canvas, which this change may not touch: no outside-every-tab claim is made, the entry says what it hears from a hidden session and is left for a canvas change',
  'src/renderer/components/CanvasLibrary.tsx#CanvasLibrary':
    "Agent Canvas, which this change may not touch: no outside-every-tab claim is made, the listing rests on the library's own search box, which a hidden tab cannot focus",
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
    const plugins: Array<'typescript' | 'jsx'> = label.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']
    file = parse(code, { sourceType: 'module', plugins, errorRecovery: true }) as unknown as typeof file
  } catch (err) {
    throw new Error(`${label}: the parser could not read it: ${(err as Error).message}`)
  }
  if ((file.errors ?? []).length > 0) throw new Error(`${label}: the parser could not read it: ${file.errors!.map((e) => e.message).join('; ')}`)
  return file.program
}

function sourceFiles(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full, keep))
    else if (keep(name)) out.push(full)
  }
  return out
}
const tsxFiles = (dir: string) => sourceFiles(dir, (n) => n.endsWith('.tsx'))
/** Every .ts and .tsx under a folder, type declarations aside. */
const tsAndTsxFiles = (dir: string) => sourceFiles(dir, (n) => (n.endsWith('.ts') || n.endsWith('.tsx')) && !n.endsWith('.d.ts'))

/** Each file parsed once: the layer scan and the key scan both read them. */
const programs = new Map<string, N>()
function programOf(full: string): { file: string; program: N; text: string } {
  const file = relative(ROOT, full).split(sep).join('/')
  const text = readFileSync(full, 'utf8')
  let program = programs.get(full)
  if (!program) { program = parseTsx(text, file); programs.set(full, program) }
  return { file, program, text }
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
/** The key hooks that take `{ onBody: true }` as their fourth argument and hear nothing while their tab is hidden. */
const KEY_HOOKS = new Set(['useDialogEscape', 'useFocusTrap'])
/** Every key hook call, and whether it passes `{ onBody: true }` as its fourth argument (filled by scan()). */
interface KeyHookCall extends Site { hook: string; onBody: boolean }
const keyHookCalls: KeyHookCall[] = []
/** The wrappers whose createPortal content holds their own `children` (AccountsModal): what a caller hands them is drawn on document.body (filled by scan()). */
const childPortals = new Set<string>()
/**
 * The components whose own surface is portalled onto document.body: they call
 * createPortal themselves, or render a childPortals wrapper directly (filled
 * by scan()). Not: a component that renders one that portals only its own
 * content (RowMenu, the usage chip).
 */
const portalsOwnSurface = new Set<string>()
/**
 * Every component under src/renderer, with its file and the components it
 * renders directly (filled by scan()). A mount outside any component (a table
 * of steps whose `render` arrows build elements, in OnboardingHarness) counts
 * for every component its file defines.
 */
const componentList: Array<{ file: string; name: string; renders: Set<string> }> = []
/** Every `<Name` mount outside any component, by file (filled by scan()): a file with no component of its own still shows up. */
const looseMounts: Array<{ file: string; name: string }> = []

const isCreatePortal = (callee: N | undefined): boolean =>
  (callee?.type === 'Identifier' && callee.name === 'createPortal') ||
  (callee?.type === 'MemberExpression' && callee.property?.type === 'Identifier' && callee.property.name === 'createPortal')

/** Whether an expression holds `{children}` (or `{props.children}`) as JSX content. */
const holdsChildren = (node: N | undefined): boolean => {
  let found = false
  if (node) walk(node, (n) => {
    if (n.type !== 'JSXExpressionContainer') return
    const e = n.expression
    if ((e?.type === 'Identifier' && e.name === 'children') || (e?.type === 'MemberExpression' && e.property?.type === 'Identifier' && e.property.name === 'children')) found = true
  })
  return found
}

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
    const { file, program } = programOf(full)
    const firstOfFile = componentList.length
    walk(program, (n, ancestors) => {
      if (n.type === 'JSXOpeningElement' && n.name?.type === 'JSXIdentifier' && isPascal(n.name.name) && !ownerOf(ancestors)) {
        looseMounts.push({ file, name: n.name.name })
      }
      if (FUNCTIONS.has(n.type)) {
        const name = functionName(n, ancestors)
        if (isPascal(name)) {
          const renders = rendered(n)
          components.push({ name, calls: hookCalls(n) !== 'none', renders })
          componentList.push({ file, name, renders: new Set(renders) })
        }
      }
      if (n.type !== 'CallExpression') return
      const site = { file, component: ownerOf(ancestors)?.name ?? '(module)', line: n.loc?.start.line ?? 0 }
      if (isCreatePortal(n.callee)) {
        const content = n.arguments?.[0]
        portals.push({ ...site, wrapped: content?.type === 'JSXElement' && pascalNameOf(content) === 'PortalOnScreen' })
        if (holdsChildren(content)) childPortals.add(site.component)
      } else if (n.callee?.type === 'Identifier' && HOOKS.has(n.callee.name) && saysOnBody(n.arguments?.[1])) {
        onBodyHolds.push(site)
      } else if (n.callee?.type === 'Identifier' && KEY_HOOKS.has(n.callee.name)) {
        keyHookCalls.push({ ...site, hook: n.callee.name, onBody: saysOnBody(n.arguments?.[3]) })
      }
    })
    for (let i = firstOfFile; i < componentList.length; i++) {
      for (const m of looseMounts) if (m.file === file) componentList[i].renders.add(m.name)
    }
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
  // A component's own surface is portalled when it portals, or renders a
  // wrapper that portals its children directly (one level, not to any depth).
  for (const p of portals) portalsOwnSurface.add(p.component)
  for (const c of components) {
    if ([...c.renders].some((r) => childPortals.has(r))) portalsOwnSurface.add(c.name)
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

describe('Escape: a dialog in a hidden tab hears nothing, unless its own surface portals out of the tab', () => {
  const at = (c: KeyHookCall) => `${c.file}#${c.component} (${c.hook}, line ${c.line})`

  it('the scan finds the key hook callers and the portal wrappers it must (a broken scan cannot pass empty)', () => {
    const keys = new Set(keyHookCalls.map((c) => `${c.file}#${c.component}`))
    expect(keyHookCalls.filter((c) => c.hook === 'useDialogEscape').length).toBeGreaterThan(15)
    expect(keyHookCalls.filter((c) => c.hook === 'useFocusTrap').length).toBeGreaterThan(3)
    for (const k of [
      'src/renderer/components/memory/MemoryReadingDrawer.tsx#MemoryReadingDrawer',
      'src/renderer/components/WindowPickerModal.tsx#WindowPickerModal',
      'src/renderer/components/settings/accounts/ManagedAccountsSection.tsx#ExternalAckDialog',
      'src/renderer/components/settings/accounts/AddProviderAccountDialog.tsx#AddProviderAccountDialog',
      'src/renderer/components/settings/accounts/AddProviderAccountDialog.tsx#SignInAgainDialog',
      'src/renderer/components/settings/accounts/accounts-ui.tsx#AccountsModal',
      'src/renderer/components/github/config/AddProfileModal.tsx#AddProfileModal',
    ]) expect(keys.has(k), k).toBe(true)
    expect([...childPortals]).toEqual(['AccountsModal'])
    for (const name of ['AccountsModal', 'AddProfileModal', 'ExternalAckDialog', 'AddProviderAccountDialog', 'SignInAgainDialog']) {
      expect(portalsOwnSurface.has(name), name).toBe(true)
    }
    // Rendering a component that portals only its own content leaves the caller in its tab.
    for (const name of ['SessionHeader', 'SessionStatusStrip', 'MemoryReadingDrawer']) expect(portalsOwnSurface.has(name), name).toBe(false)
  })

  it('a component whose own surface is portalled passes { onBody: true } to useDialogEscape and useFocusTrap', () => {
    const missing = keyHookCalls.filter((c) => portalsOwnSurface.has(c.component) && !c.onBody).map(at)
    expect(
      missing,
      'this component portals what it draws onto document.body (it calls createPortal, or renders a wrapper that portals its children, such as AccountsModal), so it stays on screen when its tab is hidden; its hook runs in its own body, outside the portal, and would read the hidden tab: pass { onBody: true } as the fourth argument, or it stops hearing Escape (and Tab) after a tab switch',
    ).toEqual([])
  })

  it('{ onBody: true } on useDialogEscape or useFocusTrap comes only from a component whose own surface is portalled', () => {
    const stray = keyHookCalls.filter((c) => c.onBody && !portalsOwnSurface.has(c.component)).map(at)
    expect(
      stray,
      'drop { onBody: true }: this component draws in its tab (rendering a RowMenu or another component that portals its own content does not move it out), so it must stop hearing keys when the tab is hidden',
    ).toEqual([])
  })
})

/** A hand-written `addEventListener('keydown' | 'keyup' | 'keypress', ...)` and what adds it. */
interface KeyListener extends Site {
  /** The component or hook that adds it asks useSurfaceOnScreen(). */
  checks: boolean
}
const KEY_EVENTS = new Set(['keydown', 'keyup', 'keypress'])
const isUseName = (name: string) => /^use[A-Z]/.test(name)

/** What adds a listener: the nearest enclosing component or hook; else the nearest named function; else the module. */
function keyOwnerOf(ancestors: N[]): { name: string; node: N | null } {
  let named: { name: string; node: N } | null = null
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i]
    if (!FUNCTIONS.has(a.type)) continue
    const name = functionName(a, ancestors.slice(0, i))
    if (!name) continue
    if (isPascal(name) || isUseName(name)) return { name, node: a }
    named = named ?? { name, node: a }
  }
  return named ?? { name: '(module)', node: null }
}

const callsSurfaceCheck = (fn: N | null): boolean => {
  let found = false
  if (fn) walk(fn, (n) => { if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'useSurfaceOnScreen') found = true })
  return found
}

/** The literal event name of an addEventListener call, if it is one. */
const eventName = (arg: N | undefined): string | null => {
  if (arg?.type === 'StringLiteral') return arg.value
  if (arg?.type === 'TemplateLiteral' && (arg.expressions ?? []).length === 0) return arg.quasis?.[0]?.value?.cooked ?? null
  return null
}

/** Every hand-written key listener under src/renderer, .ts and .tsx, and how often the plain-text search finds one. */
function scanKeys(): { listeners: KeyListener[]; textHits: number } {
  const listeners: KeyListener[] = []
  let textHits = 0
  for (const full of tsAndTsxFiles(RENDERER)) {
    const { file, program, text } = programOf(full)
    textHits += (text.match(/addEventListener\(['"]key(down|up|press)/g) ?? []).length
    walk(program, (n, ancestors) => {
      if (n.type !== 'CallExpression' || n.callee?.type !== 'MemberExpression') return
      const prop = n.callee.property
      if (prop?.type !== 'Identifier' || prop.name !== 'addEventListener') return
      const event = eventName(n.arguments?.[0])
      if (!event || !KEY_EVENTS.has(event)) return
      const owner = keyOwnerOf(ancestors)
      listeners.push({ file, component: owner.name, line: n.loc?.start.line ?? 0, checks: callsSurfaceCheck(owner.node) })
    })
  }
  return { listeners, textHits }
}

const keyScan = scanKeys()
const keyOwner = (l: KeyListener) => `${l.file}#${l.component}`
/** A component that portals itself and holds with { onBody: true } (RowMenu, the identity editor) stays on screen when its tab hides. */
const portalledHolds = new Set(onBodyHolds.map((h) => `${h.file}#${h.component}`).filter((k) => portals.some((p) => `${p.file}#${p.component}` === k)))
/** The listeners that may hear keys from a hidden tab: no check, not on the body, not allowed. */
const unchecked = keyScan.listeners.filter((l) => !l.checks && !portalledHolds.has(keyOwner(l)))

describe('keys: a hand-written key listener acts only while what it belongs to is on screen', () => {
  it('the scan finds the key listeners it must (a broken scan cannot pass empty)', () => {
    const owners = new Set(keyScan.listeners.map(keyOwner))
    for (const k of [
      'src/renderer/components/ToolbarPopup.tsx#ToolbarPopup',
      'src/renderer/components/command-bar/menus.tsx#ConfirmCard',
      'src/renderer/components/command-bar/ArgsPopover.tsx#ArgsPopover',
      'src/renderer/components/command-bar/BroadcastChooser.tsx#BroadcastChooser',
      'src/renderer/components/ui/Dialog.tsx#useDialogEscape',
      'src/renderer/hooks/useFocusTrap.ts#useFocusTrap',
      'src/renderer/hooks/useClickOutside.ts#useClickOutside',
      'src/renderer/hooks/useKeyboardShortcuts.ts#useKeyboardShortcuts',
      'src/renderer/components/terminal/terminalKeybindings.ts#installTerminalKeybindings',
      'src/renderer/components/ui/RowMenu.tsx#RowMenu',
    ]) expect(owners.has(k), k).toBe(true)
    expect(keyScan.listeners.length).toBeGreaterThan(35)
    // The plain-text search a person would run finds no listener the parse misses.
    expect(keyScan.listeners.length).toBeGreaterThanOrEqual(keyScan.textHits)
    expect(portalledHolds.has('src/renderer/components/ui/RowMenu.tsx#RowMenu')).toBe(true)
  })

  it('every one asks useSurfaceOnScreen(), portals itself with { onBody: true }, or is listed as outside every tab or app-wide, with why', () => {
    const offenders = unchecked
      .filter((l) => !(keyOwner(l) in KEYS_OUTSIDE_TABS))
      .map((l) => `${keyOwner(l)} (line ${l.line})`)
    expect(
      offenders,
      'this key listener still hears keys while its tab is hidden (a layer left open in a kept-mounted tab after Ctrl+Tab): read const onScreen = useSurfaceOnScreen() in this component or hook and add no listener while it is false (onScreen in the effect deps), or route Escape through useDialogEscape; if it is drawn outside every tab, list it in KEYS_OUTSIDE_TABS with why AND pin every file that can draw it in DRAWN_FROM (a component drawn outside every tab also needs its mount files pinned); if it is an app-wide shortcut or acts only for what is on screen by its own test, list it in KEYS_OUTSIDE_TABS and name it in MOUNT_INDEPENDENT with why',
    ).toEqual([])
  })

  it('every KEYS_OUTSIDE_TABS entry still names one that adds exactly that many key listeners with no check', () => {
    const counts = new Map<string, number>()
    for (const l of unchecked) counts.set(keyOwner(l), (counts.get(keyOwner(l)) ?? 0) + 1)
    const wrong = Object.entries(KEYS_OUTSIDE_TABS)
      .filter(([k, e]) => counts.get(k) !== e.listeners)
      .map(([k, e]) => `${k}: ${counts.get(k) ?? 0} unchecked key listener(s), listed at ${e.listeners}`)
    expect(
      wrong,
      'a key listener was added to (or taken from) a listed component: check the new one is also outside every tab or app-wide (or give it the on-screen check), then update the count; remove an entry whose component now asks useSurfaceOnScreen()',
    ).toEqual([])
    for (const [k, e] of Object.entries(KEYS_OUTSIDE_TABS)) expect(e.why.trim().length, k).toBeGreaterThan(20)
  })

  /**
   * What can draw a component: the components that render it, those that render
   * them, and so on up to the root (App, where the window-level layers are
   * drawn: going further up only finds main.tsx), and the files they are in.
   */
  const drawnBy = (name: string): { names: Set<string>; files: string[] } => {
    const names = new Set([name])
    const files = new Set<string>()
    for (let grew = true; grew;) {
      grew = false
      for (const c of componentList) {
        if (![...c.renders].some((r) => names.has(r))) continue
        files.add(c.file)
        if (!names.has(c.name) && c.name !== 'App') { names.add(c.name); grew = true }
      }
    }
    for (const m of looseMounts) if (names.has(m.name) && m.name !== 'App') files.add(m.file)
    return { names, files: [...files].sort() }
  }
  const drawnFrom = (name: string): string[] => drawnBy(name).files

  it('every entry that says it is drawn outside every tab is drawn only from the files pinned for it (a second mount inside a page tab fails here)', () => {
    const wrong = Object.entries(DRAWN_FROM)
      .filter(([k, pinned]) => JSON.stringify(drawnFrom(k.split('#')[1])) !== JSON.stringify([...pinned].sort()))
      .map(([k, pinned]) => `${k}: drawn from ${JSON.stringify(drawnFrom(k.split('#')[1]))}, pinned at ${JSON.stringify(pinned)}`)
    expect(
      wrong,
      'a component listed as outside every tab is drawn from a file the pin does not name: open that place and check it is outside every tab too (App.tsx outside TabOnScreen, the sidebar, the footer). If it is drawn inside a page tab or the session area (the Settings page drew a second TrainingWalkthrough), give the component the on-screen check (useSurfaceOnScreen()) and take it off KEYS_OUTSIDE_TABS and DRAWN_FROM; otherwise update the pin',
    ).toEqual([])
  })

  it('every KEYS_OUTSIDE_TABS entry is pinned in DRAWN_FROM or named in MOUNT_INDEPENDENT with why (a listing cannot say "drawn outside every tab" without its mount files pinned)', () => {
    const accountedFor = (k: string) => k in DRAWN_FROM || k in MOUNT_INDEPENDENT
    const unpinned = Object.keys(KEYS_OUTSIDE_TABS).filter((k) => !accountedFor(k))
    expect(
      unpinned,
      'a KEYS_OUTSIDE_TABS entry has no mount pin: a component drawn outside every tab needs its mount files pinned in DRAWN_FROM (the first listing put TrainingWalkthrough there while the Settings page drew a second one inside its own tab); an app-wide shortcut, or one whose own test acts only for what is on screen, is named in MOUNT_INDEPENDENT with why its listing does not rest on where it is mounted',
    ).toEqual([])
  })

  it('every MOUNT_INDEPENDENT entry names a KEYS_OUTSIDE_TABS entry, is not also pinned in DRAWN_FROM, and says why', () => {
    const stray = Object.keys(MOUNT_INDEPENDENT).filter((k) => !(k in KEYS_OUTSIDE_TABS))
    expect(stray, 'a mount-independent note for a component that is no longer listed: remove it').toEqual([])
    const both = Object.keys(MOUNT_INDEPENDENT).filter((k) => k in DRAWN_FROM)
    expect(both, 'an entry is either pinned by its mount files or independent of them, not both: if it is pinned, drop it from MOUNT_INDEPENDENT').toEqual([])
    for (const [k, why] of Object.entries(MOUNT_INDEPENDENT)) expect(why.trim().length, k).toBeGreaterThan(40)
  })

  it('in App.tsx, nothing that draws a pinned component sits inside a kept-mounted tab (TabOnScreen, renderPage, renderSessions)', () => {
    const inTabs = new Set<string>()
    walk(programOf(join(RENDERER, 'App.tsx')).program, (n, ancestors) => {
      if (n.type === 'JSXElement' && pascalNameOf(n) === 'TabOnScreen') for (const r of rendered(n)) inTabs.add(r)
      if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && (n.id.name === 'renderPage' || n.id.name === 'renderSessions') && n.init) {
        for (const r of rendered(n.init)) inTabs.add(r)
      }
    })
    // The scan reads the tabs: what App keeps mounted there is found.
    for (const k of ['TerminalView', 'SettingsPage', 'GitHubPanel']) expect(inTabs.has(k), k).toBe(true)
    const inside = Object.keys(DRAWN_FROM)
      .map((k) => [k, [...drawnBy(k.split('#')[1]).names].filter((n) => inTabs.has(n))] as const)
      .filter(([, hit]) => hit.length > 0)
      .map(([k, hit]) => `${k}: App draws ${hit.join(', ')} inside a tab`)
    expect(inside, 'a component listed as outside every tab, or one that draws it, is mounted inside a TabOnScreen block or renderPage/renderSessions in App.tsx: move it out, or give it the on-screen check').toEqual([])
  })

  it('every DRAWN_FROM pin names a KEYS_OUTSIDE_TABS entry, and the scan finds a drawn-from path for the ones that are mounted (a broken scan cannot pass empty)', () => {
    const stray = Object.keys(DRAWN_FROM).filter((k) => !(k in KEYS_OUTSIDE_TABS))
    expect(stray, 'a pin for a component that is no longer listed: remove it').toEqual([])
    // The components the report named: mounted from one place or more, all outside the tabs.
    expect(drawnFrom('SettingsPage'), 'the scan reads JSX mounts').toContain('src/renderer/App.tsx')
    expect(drawnFrom('TrainingWalkthrough'), 'the Settings page draws its own walkthrough, which the scan must see').toContain('src/renderer/components/SettingsPage.tsx')
    expect(drawnFrom('Sidebar')).toEqual(['src/renderer/App.tsx'])
  })
})
