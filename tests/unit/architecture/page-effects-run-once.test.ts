// A page's effect that sets state, focuses, selects or scrolls runs ONCE PER KEY,
// never once per show (2.1.3-beta.39, One page tab, PR 1).
//
// WHY. A page that is not on screen has every effect cleaned up (components/
// PageHost.tsx), and showing it sets EVERY effect up again, whatever its deps
// (activity-probe.test.tsx, fact 1). An effect that means "when X changes,
// reset, fill, focus or scroll" therefore also runs at each show: it puts back
// the name the reader had typed, empties a form, selects a name half written,
// scrolls the transcript back to a row. Three review rounds found these one at
// a time, each fixed with its own hand-written ref. The answer is one hook,
// useOnChange / useOnChangeLayout (stores/paneOcclusionStore.ts), and this file
// is the ratchet that keeps it so.
//
// WHERE. Every file the ten pages import: PageHost.tsx is the start, and every
// relative import (static, re-export or import('...')) is followed, as the
// round-one audit of 260 files did. Read from text with @babel/parser; nothing
// is run.
//
// WHAT FAILS. A `useEffect` or `useLayoutEffect` whose own body (not a function
// made inside it: a timer's, a promise's, a listener's, a cleanup) calls
//  - a state setter (`setX(...)`, or a member `.setX(...)` such as a store's),
//  - `.focus()`, `.select()`, `.setSelectionRange()`, `.scrollIntoView()`,
//    `.scrollTo()`,
//  - a function of the same file that is not async and does one of those in its
//    own body (`pick(initial)` fills a form and is no less a reset for being
//    called by name).
// It passes when it is on useOnChange / useOnChangeLayout (those are not
// `useEffect` calls to this file), or when ALLOWED below names it with a
// one-line reason. A reading effect (an async function that reads and then sets
// what it read) is not a reset: reading afresh at a show is what a page does.
//
// THE LIST ONLY SHRINKS. A new entry has to raise MAX_ALLOWED in the same
// commit, which a reviewer sees; an entry that no longer matches an effect
// fails ("stale"), so a fixed one has to leave the list, and MAX_ALLOWED goes
// down with it.
import { describe, it, expect } from 'vitest'
import { parse } from '@babel/parser'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../../src/renderer')
const START = join(ROOT, 'components', 'PageHost.tsx')

/** id -> why running it at a show is right. id: the path under src/renderer, #, the component or hook, :, what the effect calls (and #n for a second one that calls the same). */
const ALLOWED: Record<string, string> = {
  'components/CommandDialog.tsx#CommandDialog:setMoreOpen':
    'guarded by its own refs (heldToken, openedForToken): opens More once, at the edit that adds a secret',
  'components/DateField.tsx#DateField:setText+setRefused':
    'guarded by the known ref, which the field itself also updates when it gives a day: only a value from outside replaces the text',
  'components/GlobalLogsView.tsx#GlobalLogsView:setHits':
    'a debounced search read: runs again at a show and reads afresh, an empty query empties an empty list',
  'components/GlobalLogsView.tsx#GlobalLogsView:setSelected':
    'consistency: drops a selection the account filter no longer lists; nothing to drop when nothing changed',
  'components/InsightsPage.tsx#InsightsPage:setConfirming':
    'consistency: closes a confirmation a run starting made moot, whenever the run is going',
  'components/InsightsPage.tsx#InsightsPage:setParsed+setCurrentKpis+setPreviousKpis+setLoading+setHelpOpen':
    'a quiet re-read of the drawn report, kept by the drawnRunId ref: the same run keeps what the reader has open',
  'components/MachinesPage.tsx#MachinesPage:openBar':
    'once per focus request: the focused ref keeps a request already served',
  'components/MachinesPage.tsx#MachinesPage:setBar':
    'closes the bar of a machine that is gone; nothing to close when it is there',
  'components/MachinesPage.tsx#MachinesPage:setRemoving+setJustPassed':
    'the Remove question and the passed flag end with the bar; a left page cleared them at its hide (the active effect above)',
  'components/MachinesPage.tsx#MachinesPage:setToast+setRemoving':
    'keyed on active: runs at the first step of a hide (the page is left) and when it returns; a left page has no Remove question or toast',
  'components/PageHost.tsx#PageHost:setSettled':
    'the two-step hide itself: the one effect that must run at the hide and the show',
  'components/SettingsPage.tsx#CheckForUpdatesField:setInstalling':
    'consistency with updateBusy: Install now is pressable again once nothing is installing',
  'components/SettingsPage.tsx#ShortcutEditor:.focus':
    'the field being edited takes the keys, so its focus (lost with the hide) goes back to it',
  'components/SettingsPage.tsx#ShortcutEditor:.focus#2':
    'the field being tested takes the keys, so its focus (lost with the hide) goes back to it',
  'components/SettingsPage.tsx#UsageBucketToggles:setKnown':
    'a read of cached labels: the page reads afresh at a show',
  'components/TokenomicsPage.tsx#TokenomicsPage:.setAccount':
    'acts only when the list of accounts left out changes (leftOutSeen ref)',
  'components/TokenomicsPage.tsx#TokenomicsPage:.setState':
    'set up with a dispose: the session detail is let go only on a real open (ranEnabled), the drawer the reader had stays',
  'components/TrainingWalkthrough.tsx#TrainingWalkthrough:setPhase':
    'the fade timer: it does nothing while the shown step is the one asked for',
  'components/accounts/AccountsPage.tsx#AccountsPage:setBar':
    'closes the bar of an account that is gone; nothing to close when it is there',
  'components/accounts/AccountsPage.tsx#AccountsPage:setBarMenu':
    'consistency: shuts the details menu when it has no actions left',
  'components/accounts/AccountsPage.tsx#AccountsPage:setBasis':
    'mirrors the settled entries into the page memory; the same value at a show',
  'components/accounts/AccountsPage.tsx#AccountsPage:setEdits':
    'prunes edits the snapshot has caught up with; drops nothing that is still waiting',
  'components/accounts/AccountsPage.tsx#AccountsPage:setFresh':
    'adds only the keys not known yet (known ref): nothing new at a show',
  'components/accounts/useAccountsPageData.ts#useAccountsPageData:setStalled':
    'the settle cap timer: it starts again at a show for a read that has not settled',
  'components/command-bar/chips.tsx#ReservedLabel:setWidth':
    'a measure of the label, taken at every render',
  'components/github/config/OAuthDeviceFlow.tsx#OAuthDeviceFlow:.focus':
    'takes the focus once (the tookFocus ref), not at a show',
  'components/logs/ChatTranscriptView.tsx#ChatTranscriptView:.scrollIntoView+setHighlight':
    'runs only while a jump is pending, and it is armed once per jump (useOnChangeLayout above)',
  'components/logs/ChatTranscriptView.tsx#ChatTranscriptView:.scrollTo':
    'follows the end of the transcript only while the reader is following it',
  'components/logs/TimelineRail.tsx#TimelineRail:setError':
    'a read of the turn summary: the page reads afresh at a show',
  'components/machines/BarParts.tsx#Question:.focus':
    'the question puts focus on its safe button (Keep), lost with the hide',
  'components/machines/BarParts.tsx#RunningSection:setAsking':
    'consistency: drops a question about a row that is gone',
  'components/machines/Cards.tsx#useListWidth:setWidth':
    'a measure of the list, with a ResizeObserver let go with the page',
  'components/machines/parts.tsx#PageToast:setShown':
    'the toast timer: keeps the time it has left (since ref), and one that has had it all is gone',
  'components/memory/MemoryTree.tsx#MemoryTree:setDeleted':
    'prunes a delete a later reading has caught up with',
  'components/memory/MemoryTree.tsx#MemoryTree:setOpenedMap':
    'opens the first project once (the first ref)',
  'components/memory/useMemoryMap.ts#useMemoryMap:refresh':
    'a read: the Memory page reads afresh at a show',
  'components/orchestration-preview/Paths.tsx#Paths:setDrawing+setMoving+measure':
    'a measure of the board, with a ResizeObserver let go at a hide: the wires are laid out afresh at a show, and none is drawn while hidden',
  'components/orchestration-preview/Paths.tsx#Paths:update':
    'the visibility observers of the wire surface: set up at a show and let go at a hide, so no WebGL context outlives its tab',
  'components/orchestration-preview/Paths.tsx#Surface:paint':
    'repaints the drawn wires when the layout changes: at a show the stage is built again by the effect after it, so this one finds none and does nothing',
  'components/orchestration-preview/usePreviewState.ts#usePreviewState:update':
    'a measure of the pane\'s width, with a ResizeObserver let go with the page: read afresh at a show',
  'components/settings/TokenomicsSettings.tsx#TokenomicsSettings:setPresent':
    'a read with listeners, let go with the page and set up again at a show',
  'components/settings/accounts/IdentityEditor.tsx#IdentityEditor:place':
    'a measure from the chip (the editor itself closes at a hide)',
  'components/settings/accounts/ProvidersCard.tsx#ProviderRow:setHint':
    'clears what an ended install said once the row offers nothing to install',
  'components/settings/accounts/ProvidersCard.tsx#ProviderRow:sync':
    'a subscription to an outside store: the show is the catch-up for what happened while it was let go',
  'components/sidebar/Badges.tsx#FadeSlot:setPhase':
    'the fade of a badge: it does nothing while the shown value is the one asked for',
  'components/sidebar/Badges.tsx#useHarnessFit:measure':
    'a measure of the badge, with a ResizeObserver let go with the page',
  'components/tokenomics/CostOverTimeChart.tsx#CostOverTimeChart:measure':
    'a measure of the chart, with a ResizeObserver let go with the page',
  'components/ui/ItemMenu.tsx#ItemMenu:.focus':
    'focus of a menu being opened (a menu closes when its page is hidden)',
  'components/ui/ItemMenu.tsx#ItemMenu:.focus#2':
    'focus of a menu being opened (a menu closes when its page is hidden)',
  'components/ui/ItemMenu.tsx#ItemMenu:.focus#3':
    'focus of a menu being opened (a menu closes when its page is hidden)',
  'components/ui/ItemMenu.tsx#ItemMenu:place':
    'a menu closes when its page is hidden, so none is open at a show; placement of a menu being opened',
  'components/ui/ItemMenu.tsx#ItemMenu:placeSub+setSubPos':
    'placement of the layer of a menu being opened (a menu closes when its page is hidden)',
  'hooks/useFocusTrap.ts#useFocusTrap:.focus':
    'the trap itself: a trap shown again takes focus back where it was, not at its first control',
  'hooks/useThemeController.ts#useResolvedTheme:setResolved':
    'follows the system theme: the same value at a show',
  'hooks/useWindowedTurns.ts#useWindowedTurns:setLoading+setError+setFollowState+setPages+setJumpTarget':
    'a new scope only (loadedKey ref): at a show the window the reader had is kept and a follower re-reads the tail',
}
/** The size ALLOWED may not exceed: lower it when an entry goes. */
const MAX_ALLOWED = 55

// ------------------------------------------------------------------ reading
type Node = { type: string; loc?: { start: { line: number } }; [k: string]: unknown }
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration', 'ObjectMethod', 'ClassMethod'])
const isFunction = (n: Node | undefined): n is Node => !!n && FUNCTIONS.has(n.type)

/** Visit `n` and its children; `visit` returns false to leave a node's children alone. */
function walk(n: unknown, visit: (n: Node) => boolean | void): void {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) { for (const c of n) walk(c, visit); return }
  const node = n as Node
  if (typeof node.type !== 'string') return
  if (visit(node) === false) return
  for (const k of Object.keys(node)) if (!SKIP.has(k)) walk(node[k], visit)
}

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec)
  for (const c of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c
  return null
}

interface Parsed { file: string; ast: Node }
/** Every file PageHost.tsx reaches by a relative import. */
function closure(): Parsed[] {
  const out = new Map<string, Parsed>()
  const queue = [START]
  while (queue.length) {
    const file = queue.pop()!
    if (out.has(file) || !file.startsWith(ROOT)) continue
    const ast = parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'], errorRecovery: true }).program as unknown as Node
    out.set(file, { file, ast })
    walk(ast, (n) => {
      const source = (n.source as Node | undefined)?.value as string | undefined
      if ((n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') && typeof source === 'string') {
        const r = resolveImport(file, source)
        if (r) queue.push(r)
      }
      if (n.type === 'CallExpression' && (n.callee as Node).type === 'Import') {
        const arg = (n.arguments as Node[])[0]
        const r = arg?.type === 'StringLiteral' ? resolveImport(file, arg.value as string) : null
        if (r) queue.push(r)
      }
    })
  }
  return [...out.values()]
}

// -------------------------------------------------------------------- rules
/** Names that start with set and are not a state setter. */
const NOT_A_SETTER = /^set(Timeout|Interval|Immediate|Item|Attribute|Property|Data|PointerCapture)$/
/** The name a call is made by: `setX` for a call of setX, `.setX` / `.focus` for a member. */
function calleeName(call: Node): string | null {
  const c = call.callee as Node
  if (c.type === 'Identifier') return c.name as string
  if ((c.type === 'MemberExpression' || c.type === 'OptionalMemberExpression') && !c.computed && (c.property as Node).type === 'Identifier') return `.${(c.property as Node).name as string}`
  return null
}
/** A state setter (or a store's, `.setAccount`), or a call on an element that moves focus, the selection or the scroll. */
function doesWork(name: string | null): boolean {
  if (!name) return false
  const member = name.startsWith('.')
  const bare = member ? name.slice(1) : name
  if (member && /^(focus|select|scrollIntoView|scrollTo|setSelectionRange)$/.test(bare)) return true
  return !NOT_A_SETTER.test(bare) && /^set[A-Z]/.test(bare)
}
const isCall = (n: Node) => n.type === 'CallExpression' || n.type === 'OptionalCallExpression'

/** The calls in a function's own body: not those inside a function made in it. */
function ownCalls(fn: Node): string[] {
  const names: string[] = []
  walk(fn.body, (n) => {
    if (isFunction(n)) return false
    if (isCall(n)) { const nm = calleeName(n); if (nm) names.push(nm) }
  })
  return names
}

/** Functions of this file, by name, that are not async and do the work in their own body. */
function workers(ast: Node): Set<string> {
  const fns = new Map<string, Node>()
  walk(ast, (n) => {
    if (n.type === 'FunctionDeclaration' && n.id) fns.set((n.id as Node).name as string, n)
    if (n.type === 'VariableDeclarator' && (n.id as Node).type === 'Identifier' && n.init) {
      let init = n.init as Node
      if (init.type === 'CallExpression' && (init.callee as Node).type === 'Identifier' && /^use(Callback|Memo)$/.test((init.callee as Node).name as string) && (init.arguments as Node[])[0]) init = (init.arguments as Node[])[0]
      if (isFunction(init)) fns.set((n.id as Node).name as string, init)
    }
  })
  const found = new Set<string>()
  for (const [name, fn] of fns) if (!fn.async && ownCalls(fn).some(doesWork)) found.add(name)
  return found
}

/** The nearest enclosing function's name: the component or hook an effect belongs to. */
function ownerName(stack: Node[]): string {
  for (let i = stack.length - 1; i >= 0; i--) {
    const n = stack[i]
    if (n.type === 'FunctionDeclaration' && n.id) return (n.id as Node).name as string
    if (n.type === 'VariableDeclarator' && (n.id as Node).type === 'Identifier') return (n.id as Node).name as string
  }
  return '<module>'
}

/** Every effect of the closure that resets, fills, focuses, selects or scrolls on its own, by id. */
function flaggedEffects(): Array<{ id: string; line: number; calls: string[] }> {
  const out: Array<{ id: string; line: number; calls: string[] }> = []
  for (const { file, ast } of closure()) {
    const rel = relative(ROOT, file).replace(/\\/g, '/')
    const local = workers(ast)
    const seenIds = new Map<string, number>()
    const visit = (n: unknown, stack: Node[]): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) { for (const c of n) visit(c, stack); return }
      const node = n as Node
      if (typeof node.type !== 'string') return
      if (node.type === 'CallExpression') {
        const callee = node.callee as Node
        const hook = callee.type === 'Identifier' ? (callee.name as string) : callee.type === 'MemberExpression' ? ((callee.property as Node).name as string) : ''
        const cb = (node.arguments as Node[])[0]
        if (/^use(Layout)?Effect$/.test(hook) && cb && (cb.type === 'ArrowFunctionExpression' || cb.type === 'FunctionExpression')) {
          const calls = ownCalls(cb)
          const hits = calls.filter((c) => doesWork(c) || local.has(c))
          if (hits.length) {
            // The component or hook, and what the effect does: stable when effects move or others are added.
            const base = `${rel}#${ownerName(stack)}:${[...new Set(hits)].join('+')}`
            const nth = (seenIds.get(base) ?? 0) + 1
            seenIds.set(base, nth)
            out.push({ id: nth > 1 ? `${base}#${nth}` : base, line: node.loc?.start.line ?? 0, calls: hits })
          }
        }
      }
      stack.push(node)
      for (const k of Object.keys(node)) if (!SKIP.has(k)) visit(node[k], stack)
      stack.pop()
    }
    visit(ast, [])
  }
  return out
}

describe('the effects of a page run once per key, not once per show', () => {
  const found = flaggedEffects()

  it('reads the files the ten pages import', () => {
    const files = closure().map((p) => relative(ROOT, p.file).replace(/\\/g, '/'))
    expect(files.length, 'the closure of PageHost.tsx').toBeGreaterThan(200)
    for (const page of ['SettingsPage', 'GlobalLogsView', 'InsightsPage', 'CloudAgentsPage', 'TokenomicsPage', 'MachinesPage', 'AgentToolsPage', 'MemoryPage', 'FeatureGuidePage']) {
      expect(files, page).toContain(`components/${page}.tsx`)
    }
    expect(files).toContain('components/accounts/AccountsRoute.tsx')
    expect(files).toContain('components/machines/AddMachinePanel.tsx')
  })

  it('every effect that sets state, focuses, selects or scrolls is on useOnChange or says why it is not', () => {
    const unlisted = found.filter((f) => !(f.id in ALLOWED))
    expect(
      unlisted.map((f) => `${f.id}  (line ${f.line}: ${[...new Set(f.calls)].join(' ')})`),
      'Under the page host every effect runs again at each show. Move these onto useOnChange / useOnChangeLayout (src/renderer/stores/paneOcclusionStore.ts), or, if running at a show is right, add the id to ALLOWED with a one-line reason.',
    ).toEqual([])
  })

  it('no entry of the list is stale', () => {
    const ids = new Set(found.map((f) => f.id))
    expect(Object.keys(ALLOWED).filter((id) => !ids.has(id)), 'an entry no effect matches: remove it, and lower MAX_ALLOWED').toEqual([])
  })

  it('the list does not grow', () => {
    expect(Object.keys(ALLOWED).length).toBeLessThanOrEqual(MAX_ALLOWED)
    for (const [id, why] of Object.entries(ALLOWED)) expect(why.trim().length, `${id} has no reason`).toBeGreaterThan(10)
  })
})
