// One menu (2.1.3-beta.38, lane MENU38). Every right-click and "..." menu of
// the app is to be drawn by one part, ui/ItemMenu.tsx, whose "..." is
// DotsButton, with one set of words (ui/menuWords.ts). This scan reads every
// source file of the renderer (@babel/parser) and holds five rules:
//
//  1. A role that starts with "menu" (menu, menuitem, menuitemcheckbox,
//     menuitemradio) is set only in ItemMenu.tsx: a menu built by hand in a
//     component fails.
//  2. aria-haspopup="menu" (or "true", which means the same) is set only by
//     DotsButton, or by a trigger pinned in TRIGGERS whose part is mounted in
//     the file the pin names: a trigger is the surface's own only where its
//     menu is the part's.
//  3. Every onContextMenu (a JSX prop, or an object's key spread onto one) is
//     pinned, by file, at its count, in CONTEXT: a right-click added later is
//     looked at too.
//  4. Every mount of the part (<ItemMenu>) is pinned, by file, in MOUNTS, to
//     the menus it draws, by their number in the lane's inventory; the rows
//     add up to the menus moved so far, each once.
//  5. What still draws its own menu is listed in OWED, by file, at its count.
//     The list may only shrink: a file that draws more than its count, or a
//     new file, fails rule 1 or 2; a file that no longer draws its own menu
//     must leave the list.
//
//  6. R3, one name per action: a label that menuWords.ts holds (MENU_WORDS) is
//     written there once; a menu's entries do not spell it again. A menu's
//     entries are what a function that returns them holds (its return type
//     names MenuEntry or MenuItem), a value typed as them, a mount of the
//     part (<ItemMenu>), and a file of a menu's words (WORD_FILES). A
//     dialog's own button in the same file is the dialog's, not a menu's.
//
// The two mutant sources below are the scan's own check: each is a menu the
// rules exist to refuse, and the scan must refuse it.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { parse } from '@babel/parser'
import { MENU_WORDS, asks } from '../../../src/renderer/components/ui/menuWords'

const ROOT = resolve(__dirname, '..', '..', '..')
const RENDERER = join(ROOT, 'src', 'renderer')
/** The one menu part: the only file that may set a menu role, and DotsButton's home. */
const PART = 'src/renderer/components/ui/ItemMenu.tsx'

// --- the two mutant sources ---------------------------------------------------

/** A menu built by hand in a component, opened by its own trigger on a right-click. */
const MUTANT_HAND_BUILT = `
import React, { useState } from 'react'
export function RowWithItsOwnMenu() {
  const [open, setOpen] = useState(false)
  return (
    <div onContextMenu={(e) => { e.preventDefault(); setOpen(true) }}>
      <button type="button" aria-haspopup="menu" onClick={() => setOpen(!open)}>More</button>
      {open && (
        <div role="menu">
          <button type="button" role="menuitem">Rename</button>
          <button type="button" role={open ? 'menuitemcheckbox' : 'menuitem'}>Pin</button>
        </div>
      )}
    </div>
  )
}
`

/** A trigger that says it opens a menu and mounts no part, and a right-click
 *  spread onto a row from an object: neither may pass unpinned. */
const MUTANT_LOOSE_TRIGGER = `
import React from 'react'
const handlers = (open: () => void) => ({ onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); open() } })
export function LooseTrigger({ open }: { open: () => void }) {
  return <span {...handlers(open)}><button type="button" aria-haspopup="true" onClick={open}>Options</button></span>
}
`

/** Menus that spell three words menuWords.ts holds (a literal and a template
 *  in a function that returns entries, a literal in a mount of the part),
 *  beside a dialog whose own button says one of them, which is its own. */
const MUTANT_OWN_WORDS = `
import React from 'react'
import { ItemMenu, type MenuEntry } from './ui/ItemMenu'
export const ownWordsMenu = (open: () => void): MenuEntry[] => [{ id: 'accounts', label: 'Open Accounts', run: open }, { id: 'rename', label: \`Rename…\`, run: open }]
export const Mount = ({ open }: { open: () => void }) => <ItemMenu label="Notice" items={[{ id: 'dismiss', label: 'Dismiss', run: open }]} at={document.body} onClose={open} />
export const Dialog = ({ open }: { open: () => void }) => <button type="button" onClick={open}>Dismiss</button>
`

// --- the pins -------------------------------------------------------------------

/** The menus moved onto the part so far (PR 1, then PR 2, and 41: the Start
 *  session dialog's Account menu, then PR 3: the command bar's and Snap's),
 *  by their number in the lane's inventory. */
const MOVED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]

/** Rule 4: every mount of the part, by file: how many it draws, and the menus they are. */
const MOUNTS: Record<string, { mounts: number; menus: number[]; what: string }> = {
  'src/renderer/components/Sidebar.tsx': { mounts: 5, menus: [2, 3, 5, 6, 9], what: "a config row's (Saved and Quick Start), a saved group's heading, a Running group's heading, the sidebar's own (its empty space, icon rail and top strip), and New" },
  'src/renderer/components/sidebar/QuickStartPanel.tsx': { mounts: 1, menus: [4], what: "the Quick Start heading's" },
  'src/renderer/components/sidebar/AskConductorDock.tsx': { mounts: 1, menus: [7], what: "a dock row's (Ask Conductor's, the tip's)" },
  'src/renderer/components/sidebar/RemoteResumableSection.tsx': { mounts: 1, menus: [8], what: "a resumable remote's card's" },
  'src/renderer/components/sidebar/SessionContextMenu.tsx': { mounts: 1, menus: [1], what: "a session row's, Switch account's accounts in its layer to the side" },
  'src/renderer/components/TabBar.tsx': { mounts: 2, menus: [10, 11], what: "a tab's own, and More tabs" },
  'src/renderer/components/TabToast.tsx': { mounts: 1, menus: [12], what: "a tab notice's More menu" },
  'src/renderer/components/TerminalContextMenu.tsx': { mounts: 1, menus: [13], what: "the terminal's right-click menu, at the pointer on the terminal" },
  'src/renderer/components/SessionHeader.tsx': { mounts: 1, menus: [14], what: "the tab header's conversation caret" },
  'src/renderer/components/SessionStatusStrip.tsx': { mounts: 1, menus: [15], what: "the Model pill's, its models and its effort levels" },
  'src/renderer/components/ConductorServicesPanel.tsx': { mounts: 1, menus: [24, 25, 26], what: "the Services head's, a service row's and a helper card's, one at a time" },
  'src/renderer/components/sentinel/SentinelPanel.tsx': { mounts: 1, menus: [27], what: "the Sentinel head's" },
  'src/renderer/components/accounts/AccountsPage.tsx': { mounts: 2, menus: [28, 29], what: "an account card's right-click menu, and the account details' \"...\"" },
  'src/renderer/components/accounts/bar/MachinesRow.tsx': { mounts: 1, menus: [30], what: "an account's machines" },
  'src/renderer/components/MachinesPage.tsx': { mounts: 1, menus: [31], what: "another machine's bar head" },
  'src/renderer/components/machines/BarParts.tsx': { mounts: 3, menus: [32, 33, 34], what: "a machine's session row, its Accounts section and an account row" },
  'src/renderer/components/RemoteMachinesSection.tsx': { mounts: 1, menus: [35], what: 'Other machines' },
  'src/renderer/components/machines/AddMachinePanel.tsx': { mounts: 1, menus: [36], what: 'Fill from config' },
  'src/renderer/components/CanvasHistoryControl.tsx': { mounts: 1, menus: [37], what: "the Agent Canvas's History" },
  'src/renderer/components/CanvasQueuePopover.tsx': { mounts: 1, menus: [38], what: "the Agent Canvas's review queue" },
  'src/renderer/components/LaunchAckConfirm.tsx': { mounts: 1, menus: [39], what: "the launch notice's More menu" },
  'src/renderer/components/TipCard.tsx': { mounts: 1, menus: [40], what: "the tip card's \"...\"" },
  'src/renderer/components/AccountLaunchGate.tsx': { mounts: 1, menus: [41], what: "the Start session dialog's Account menu" },
  'src/renderer/components/ScreenshotButton.tsx': { mounts: 1, menus: [23], what: "Snap's Rectangle and Window…" },
  'src/renderer/components/CommandBar.tsx': { mounts: 7, menus: [16, 17, 18, 19, 20, 21, 22], what: "a command button's (its chip's, and its row's in a band's N more), a core tool's, the Partner tool's two places, a section label's, the bar's own, a band's, and the Add caret's" },
}

/** Rule 2: a trigger other than DotsButton that says it opens a menu: how many
 *  in its file, and the file that mounts the part it opens. */
const TRIGGERS: Record<string, { count: number; mountedIn: string; what: string }> = {
  'src/renderer/components/Sidebar.tsx': { count: 1, mountedIn: 'src/renderer/components/Sidebar.tsx', what: 'New, a labelled button of the top strip' },
  'src/renderer/components/TabBar.tsx': { count: 1, mountedIn: 'src/renderer/components/TabBar.tsx', what: 'the More tabs count, which carries the worst state of the tabs it lists' },
  'src/renderer/components/SessionHeader.tsx': { count: 1, mountedIn: 'src/renderer/components/SessionHeader.tsx', what: 'the conversation caret, a labelled part of the header (cap-mini)' },
  'src/renderer/components/SessionStatusStrip.tsx': { count: 1, mountedIn: 'src/renderer/components/SessionStatusStrip.tsx', what: 'the Model pill, which shows the model it opens the menu of' },
  'src/renderer/components/machines/AddMachinePanel.tsx': { count: 1, mountedIn: 'src/renderer/components/machines/AddMachinePanel.tsx', what: 'Fill from config, a labelled button' },
  'src/renderer/components/CanvasHistoryControl.tsx': { count: 1, mountedIn: 'src/renderer/components/CanvasHistoryControl.tsx', what: 'the version control, "plan v3 of 3"' },
  'src/renderer/components/AgentCanvasButton.tsx': { count: 1, mountedIn: 'src/renderer/components/CanvasQueuePopover.tsx', what: "the Canvas button's count, which opens the review queue" },
  'src/renderer/components/AccountLaunchGate.tsx': { count: 1, mountedIn: 'src/renderer/components/AccountLaunchGate.tsx', what: 'the account control, a labelled button that draws the selected account' },
  'src/renderer/components/ScreenshotButton.tsx': { count: 1, mountedIn: 'src/renderer/components/ScreenshotButton.tsx', what: 'the Snap button, a labelled tool of the bar that opens Rectangle and Window…' },
  'src/renderer/components/CommandBar.tsx': { count: 2, mountedIn: 'src/renderer/components/CommandBar.tsx', what: 'the Partner tool on a far tab, a labelled button that opens its two places; and the Add caret, "More ways to add", joined to Add' },
}

/** Rule 3: every onContextMenu, by file, at its count, and what it is. */
const CONTEXT: Record<string, { count: number; what: string }> = {
  'src/renderer/components/ui/ItemMenu.tsx': { count: 1, what: 'the part itself: a right-click on an open menu is swallowed' },
  'src/renderer/components/services/ServicesParts.tsx': { count: 1, what: 'a service row and a helper card open their menu at the pointer (24-26), spread from itemHandlers' },
  'src/renderer/components/accounts/AccountCard.tsx': { count: 1, what: "an account card opens its menu at the pointer (28)" },
  'src/renderer/components/CanvasPauseShield.tsx': { count: 1, what: 'the canvas pause shield swallows a right-click on the paused canvas' },
  'src/renderer/components/CommandBar.tsx': { count: 7, what: "the command bar's menus open at the pointer: a band's (21), a section label's and its chip's (19), a command button's and its row's in N more (16), a core tool's (17), the bar's own (20)" },
  'src/renderer/components/CommandDialog.tsx': { count: 1, what: 'the command dialog keeps a right-click from reaching what is under it' },
  'src/renderer/components/Sidebar.tsx': { count: 9, what: "the sidebar's menus open at the pointer: its own (6), a config row's (2), a saved group's (3), a Running group's (5), a session row's (1)" },
  'src/renderer/components/TabBar.tsx': { count: 1, what: "a session tab hands its right-click to its menu (10)" },
  'src/renderer/components/command-bar/AnnounceBox.tsx': { count: 2, what: "the command bar's announce box (owed with the command bar)" },
  'src/renderer/components/command-bar/ArgsPopover.tsx': { count: 2, what: "the command bar's arguments popover (owed with the command bar)" },
  'src/renderer/components/command-bar/BandOverflow.tsx': { count: 2, what: "the command bar's band overflow (owed with the command bar)" },
  'src/renderer/components/command-bar/NotesTool.tsx': { count: 1, what: "the command bar's notes popover (owed with the command bar)" },
  'src/renderer/components/command-bar/chips.tsx': { count: 3, what: "the command bar's chips (owed with the command bar)" },
  'src/renderer/components/settings/CustomCommandsTab.tsx': { count: 1, what: "Settings' custom commands list (owed)" },
  'src/renderer/components/sidebar/AskConductorDock.tsx': { count: 4, what: "the dock's two rows, collapsed and open, open their menu at the pointer (7)" },
  'src/renderer/components/sidebar/ConfigLoadFailedRailIndicator.tsx': { count: 1, what: "the sidebar rail's config notice (owed with the sidebar)" },
  'src/renderer/components/sidebar/ConfigRow.tsx': { count: 1, what: "a config row hands its right-click to its entry row (2)" },
  'src/renderer/components/sidebar/EntryRow.tsx': { count: 1, what: "a config row opens its menu at the pointer (2)" },
  'src/renderer/components/sidebar/GroupHead.tsx': { count: 2, what: "a group heading hands its right-click (and its name's) to its menu (3, 5)" },
  'src/renderer/components/sidebar/GroupHeader.tsx': { count: 1, what: "a saved group heading hands its right-click to its menu (3)" },
  'src/renderer/components/sidebar/QuickStartPanel.tsx': { count: 2, what: "the Quick Start heading (4) and its rows (2) open their menu at the pointer" },
  'src/renderer/components/sidebar/RemoteResumableSection.tsx': { count: 1, what: "a resumable remote's card opens its menu at the pointer (8)" },
  'src/renderer/components/sidebar/SessionGroupHeader.tsx': { count: 1, what: "a Running group heading hands its right-click to its menu (5)" },
  'src/renderer/components/sidebar/SessionRow.tsx': { count: 1, what: "a session row hands its right-click to its menu (1)" },
  'src/renderer/components/tokenomics/SessionDetailDrawer.tsx': { count: 1, what: 'the tokenomics drawer keeps a right-click from reaching what is under it' },
}

/** Rule 5: what still draws its own menu, by file: its menu roles, its
 *  menu triggers and the menus it draws, by their number in the lane's
 *  inventory (a menu drawn by hand need set no role: it is counted by its
 *  number). A later PR of the lane moves each; the list may only shrink. */
const OWED: Record<string, { roles: number; popups: number; menus: number[]; what: string }> = {
  'src/renderer/components/CommandBar.tsx': { roles: 0, popups: 0, menus: [], what: "the command bar's menu triggers (its menus are menus.tsx's)" },
  'src/renderer/components/command-bar/menus.tsx': { roles: 0, popups: 0, menus: [], what: "the command bar's menu and its submenus" },
  'src/renderer/components/ScreenshotButton.tsx': { roles: 0, popups: 0, menus: [], what: "Snap's Rectangle and Window, a dropdown drawn by hand" },
}

/** Files that hold a menu's words without drawing it. */
const WORD_FILES = ['src/renderer/lib/tab-toast-words.ts']

// --- the scanner ----------------------------------------------------------------

type N = { type: string; loc?: { start: { line: number } }; [k: string]: any }
const SKIP_KEYS = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'range'])

function walk(node: N, visit: (n: N, parent: N | null) => void, parent: N | null = null): void {
  visit(node, parent)
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, visit, node) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, visit, node)
  }
}

/** Every string a value can be: its literals, and the plain templates in it. */
function stringsOf(node: N | null | undefined): string[] {
  if (!node) return []
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === 'StringLiteral') out.push(n.value)
    else if (n.type === 'TemplateLiteral' && n.expressions.length === 0) out.push(n.quasis[0].value.cooked)
  })
  return out
}
const keyName = (k: N): string | undefined => (k.type === 'Identifier' ? k.name : k.type === 'StringLiteral' ? k.value : undefined)
const isMenuRole = (values: string[]) => values.some((s) => /^menu/.test(s))
/** "menu", or "true" (which a browser reads as menu), or the literal true. */
const opensMenu = (value: N | null | undefined) =>
  !!value && (stringsOf(value).some((s) => s === 'menu' || s === 'true') || (value.type === 'JSXExpressionContainer' && value.expression?.type === 'BooleanLiteral' && value.expression.value === true))

interface Read { roles: number[]; popups: number[]; contexts: number[]; mounts: number[]; draws: boolean; words: Array<{ text: string; line: number; menu: boolean }> }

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
function walkEntries(node: N, visit: (n: N, parent: N | null, menu: boolean) => void, parent: N | null = null, menu = false): void {
  const here = menu || holdsEntries(node)
  visit(node, parent, here)
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walkEntries(c, visit, node, here) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') walkEntries(v, visit, node, here)
  }
}

/** What one source file holds of menus: each by its line. */
function scanSource(code: string, file: string): Read {
  const plugins: Array<'typescript' | 'jsx'> = file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']
  const parsed = parse(code, { sourceType: 'module', plugins, errorRecovery: true }) as unknown as { program: N; errors?: Array<{ message?: string }> }
  if ((parsed.errors ?? []).length > 0) throw new Error(`${file}: the parser could not read it: ${parsed.errors!.map((e) => e.message).join('; ')}`)
  const read: Read = { roles: [], popups: [], contexts: [], mounts: [], draws: false, words: [] }
  walkEntries(parsed.program, (n, parent, menu) => {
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

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full))
    else if ((name.endsWith('.ts') || name.endsWith('.tsx')) && !name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

/** Every renderer file that holds anything of a menu, by its path from the repo root. */
function scanApp(): Map<string, Read> {
  const out = new Map<string, Read>()
  for (const full of sourceFiles(RENDERER)) {
    const file = relative(ROOT, full).split(sep).join('/')
    const read = scanSource(readFileSync(full, 'utf8'), file)
    if (read.roles.length + read.popups.length + read.contexts.length + read.mounts.length > 0 || read.draws || WORD_FILES.includes(file)) out.set(file, read)
  }
  return out
}

// --- the rules --------------------------------------------------------------------

type Pins = { mounts: typeof MOUNTS; triggers: typeof TRIGGERS; context: typeof CONTEXT; owed: typeof OWED }
const PINS: Pins = { mounts: MOUNTS, triggers: TRIGGERS, context: CONTEXT, owed: OWED }
const at = (file: string, lines: number[]) => `${file} (line ${lines.join(', ')})`

/** Rule 1: a menu role outside the part, beyond what OWED allows the file. */
function handBuiltMenus(app: Map<string, Read>, pins: Pins): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (file === PART || r.roles.length === 0) continue
    if (r.roles.length > (pins.owed[file]?.roles ?? 0)) out.push(at(file, r.roles))
  }
  return out
}

/** Rule 2: a trigger that says it opens a menu, not DotsButton, not pinned to a mounted part, not owed. */
function looseTriggers(app: Map<string, Read>, pins: Pins): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (file === PART || r.popups.length === 0) continue
    const pin = pins.triggers[file]
    const mounted = pin ? (app.get(pin.mountedIn)?.mounts.length ?? 0) > 0 : false
    const allowed = (pin && mounted ? pin.count : 0) + (pins.owed[file]?.popups ?? 0)
    if (r.popups.length > allowed) out.push(at(file, r.popups))
  }
  return out
}

/** Rule 3: an onContextMenu not pinned at its file's count. */
function unpinnedRightClicks(app: Map<string, Read>, pins: Pins): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (r.contexts.length !== (pins.context[file]?.count ?? 0)) out.push(`${at(file, r.contexts)}: pinned at ${pins.context[file]?.count ?? 'nothing'}`)
  }
  return out
}

/** Rule 4: a mount of the part not pinned at its file's count. */
function unpinnedMounts(app: Map<string, Read>, pins: Pins): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (r.mounts.length !== (pins.mounts[file]?.mounts ?? 0)) out.push(`${at(file, r.mounts)}: pinned at ${pins.mounts[file]?.mounts ?? 'nothing'}`)
  }
  return out
}

/** Rule 6: a word of MENU_WORDS spelled again (as it is, or asking: with the ellipsis) in a menu's entries, outside menuWords.ts. */
function respelledWords(app: Map<string, Read>): string[] {
  const held = new Map<string, string>()
  for (const w of Object.values(MENU_WORDS)) { held.set(w, w); held.set(asks(w), w) }
  const out: string[] = []
  for (const [file, r] of app) {
    // A menu still owed is drawn by hand and spells its words; they come in when it moves.
    if ((!r.draws && !WORD_FILES.includes(file)) || OWED[file]) continue
    const wordFile = WORD_FILES.includes(file)
    const lines = r.words.filter((w) => (w.menu || wordFile) && held.has(w.text)).map((w) => `${w.line}: ${w.text}`)
    if (lines.length > 0) out.push(`${file} (${lines.join('; ')})`)
  }
  return out
}

describe('the scan refuses the menus it exists to refuse (its two mutant sources)', () => {
  it('a menu built by hand in a component: its roles, its trigger and its right-click are each caught', () => {
    const file = 'src/renderer/components/RowWithItsOwnMenu.tsx'
    const app = new Map([[file, scanSource(MUTANT_HAND_BUILT, file)]])
    expect(app.get(file)!.roles).toHaveLength(3)
    expect(handBuiltMenus(app, PINS)).toEqual([`${file} (line 9, 10, 11)`])
    expect(looseTriggers(app, PINS)).toEqual([`${file} (line 7)`])
    expect(unpinnedRightClicks(app, PINS)).toEqual([`${file} (line 6): pinned at nothing`])
  })

  it("a word menuWords.ts holds, spelled again in a menu's entries (a literal, a template, a mount of the part), is caught; a dialog's own button is not", () => {
    const file = 'src/renderer/components/OwnWords.tsx'
    const app = new Map([[file, scanSource(MUTANT_OWN_WORDS, file)]])
    expect(respelledWords(app)).toEqual([`${file} (4: Open Accounts; 4: Rename…; 5: Dismiss)`])
  })

  it('a trigger that mounts no part, and a right-click spread from an object, are caught', () => {
    const file = 'src/renderer/components/LooseTrigger.tsx'
    const app = new Map([[file, scanSource(MUTANT_LOOSE_TRIGGER, file)]])
    expect(looseTriggers(app, PINS)).toEqual([`${file} (line 5)`])
    expect(unpinnedRightClicks(app, PINS)).toEqual([`${file} (line 3): pinned at nothing`])
    // Pinned as a trigger, it still fails while the file it names mounts no part.
    const pinned: Pins = { ...PINS, triggers: { ...TRIGGERS, [file]: { count: 1, mountedIn: file, what: 'a test' } } }
    expect(looseTriggers(app, pinned)).toEqual([`${file} (line 5)`])
  })
})

describe('one menu: every right-click and "..." menu is the one part\'s', () => {
  const app = scanApp()

  it('the scan reads the app (a broken scan cannot pass empty)', () => {
    expect(app.size).toBeGreaterThan(30)
    expect(app.get(PART)?.roles.length, 'the part sets its menu roles').toBeGreaterThan(0)
    expect(app.get(PART)?.popups.length, 'DotsButton, and an item with a layer to the side, say they open a menu').toBe(2)
  })

  it('rule 1: no component builds a menu by hand (a menu role is set only in ItemMenu.tsx, or in a file still owed)', () => {
    expect(handBuiltMenus(app, PINS), 'draw it with ui/ItemMenu.tsx: a pure function of its items beside the surface, mounted by the surface').toEqual([])
  })

  it('rule 2: a trigger says it opens a menu only as DotsButton, or pinned where its part is mounted', () => {
    expect(looseTriggers(app, PINS), 'use DotsButton for a "...", or pin a trigger that is the surface\'s own in TRIGGERS').toEqual([])
    for (const [file, pin] of Object.entries(TRIGGERS)) {
      expect(app.get(file)?.popups.length ?? 0, `${file}: TRIGGERS pins ${pin.count}`).toBeGreaterThanOrEqual(pin.count)
      expect(app.get(pin.mountedIn)?.mounts.length ?? 0, `${file}: its part is mounted in ${pin.mountedIn}`).toBeGreaterThan(0)
      expect(pin.what.length, file).toBeGreaterThan(10)
    }
  })

  it('rule 3: every onContextMenu is pinned at its count', () => {
    expect(unpinnedRightClicks(app, PINS), 'a right-click added or taken away: look at it, then set CONTEXT').toEqual([])
    for (const [file, pin] of Object.entries(CONTEXT)) expect(pin.what.length, file).toBeGreaterThan(10)
  })

  it('rule 4: every mount of the part is pinned to the menus it draws, and they add up to the menus moved, each once', () => {
    expect(unpinnedMounts(app, PINS)).toEqual([])
    const menus = Object.values(MOUNTS).flatMap((m) => m.menus)
    expect(new Set(menus).size, 'a menu pinned to two mounts').toBe(menus.length)
    expect([...menus].sort((a, b) => a - b)).toEqual(MOVED)
    for (const [file, pin] of Object.entries(MOUNTS)) expect(pin.menus.length, `${file}: a mount draws at least one menu`).toBeGreaterThanOrEqual(pin.mounts)
  })

  it('rule 6: a word menuWords.ts holds is written there once (R3: one name per action)', () => {
    expect(respelledWords(app), 'use MENU_WORDS (asks() for the ellipsis) rather than spelling the word again').toEqual([])
  })

  it('every menu of the inventory, 1 to 41 (41 the Start session dialog\'s Account menu), is moved or owed, each once: what is owed is counted by its menus, not by the roles it happens to set', () => {
    const owed = Object.values(OWED).flatMap((o) => o.menus)
    const all = [...MOVED, ...owed].sort((a, b) => a - b)
    expect(all, 'a menu moved and still owed, or one in neither list').toEqual(Array.from({ length: 41 }, (_, i) => i + 1))
    for (const [file, o] of Object.entries(OWED)) expect(o.what.length, file).toBeGreaterThan(10)
  })

  it('rule 5: what is owed may only shrink: each entry still draws exactly what it is listed at', () => {
    const stale: string[] = []
    for (const [file, owed] of Object.entries(OWED)) {
      const r = app.get(file)
      const roles = r?.roles.length ?? 0
      const popups = Math.max(0, (r?.popups.length ?? 0) - (TRIGGERS[file]?.count ?? 0))
      if (roles !== owed.roles || popups !== owed.popups) stale.push(`${file}: draws ${roles} role(s) and ${popups} trigger(s), listed at ${owed.roles} and ${owed.popups}`)
    }
    expect(stale, 'a menu moved onto the part (or one grew): bring its OWED entry down to what is left, or remove it').toEqual([])
    expect(Object.values(OWED).flatMap((o) => o.menus).length, 'the menus still owed').toBeLessThanOrEqual(8)
  })
})
