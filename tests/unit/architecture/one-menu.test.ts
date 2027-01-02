// One menu (2.1.3-beta.38, lane MENU38). Every right-click and "..." menu of
// the app is drawn by one part, ui/ItemMenu.tsx, whose "..." is DotsButton,
// with one set of words (ui/menuWords.ts). This scan reads every source file
// of the renderer (@babel/parser) and holds five rules:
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
//  5. R3, one name per action: a label that menuWords.ts holds (MENU_WORDS) is
//     written there once; a menu's entries do not spell it again. A menu's
//     entries are what a function that returns them holds (its return type
//     names MenuEntry or MenuItem), a value typed as them, a mount of the
//     part (<ItemMenu>), and a file of a menu's words (WORD_FILES). A
//     dialog's own button in the same file is the dialog's, not a menu's.
//
// The two mutant sources below are the scan's own check: each is a menu the
// rules exist to refuse, and the scan must refuse it.
import { describe, it, expect } from 'vitest'
import { MENU_WORDS, asks } from '../../../src/renderer/components/ui/menuWords'
import { menuFiles, scanRenderer, scanSource, type Read } from './renderer-scan'
import { CONTEXT, MOUNTS, MOVED, PART, RETIRED, TRIGGERS, WORD_FILES } from './menu-inventory'
// The parser walk is renderer-scan.ts's and the inventory is menu-inventory.ts's
// (2.1.3-beta.42, lane FMAP, which reads the same parse for the feature map):
// the five rules and their mutant sources stay here, unchanged.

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

// --- the rules --------------------------------------------------------------------

type Pins = { mounts: typeof MOUNTS; triggers: typeof TRIGGERS; context: typeof CONTEXT }
const PINS: Pins = { mounts: MOUNTS, triggers: TRIGGERS, context: CONTEXT }
const at = (file: string, lines: number[]) => `${file} (line ${lines.join(', ')})`

/** Rule 1: a menu role outside the part. */
function handBuiltMenus(app: Map<string, Read>): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (file !== PART && r.roles.length > 0) out.push(at(file, r.roles))
  }
  return out
}

/** Rule 2: a trigger that says it opens a menu, not DotsButton, not pinned to a mounted part. */
function looseTriggers(app: Map<string, Read>, pins: Pins): string[] {
  const out: string[] = []
  for (const [file, r] of app) {
    if (file === PART || r.popups.length === 0) continue
    const pin = pins.triggers[file]
    const mounted = pin ? (app.get(pin.mountedIn)?.mounts.length ?? 0) > 0 : false
    const allowed = pin && mounted ? pin.count : 0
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

/** Rule 5: a word of MENU_WORDS spelled again (as it is, or asking: with the ellipsis) in a menu's entries, outside menuWords.ts. */
function respelledWords(app: Map<string, Read>): string[] {
  const held = new Map<string, string>()
  for (const w of Object.values(MENU_WORDS)) { held.set(w, w); held.set(asks(w), w) }
  const out: string[] = []
  for (const [file, r] of app) {
    if (!r.draws && !WORD_FILES.includes(file)) continue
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
    expect(handBuiltMenus(app)).toEqual([`${file} (line 9, 10, 11)`])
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
  const app = menuFiles(scanRenderer(), WORD_FILES)

  it('the scan reads the app (a broken scan cannot pass empty)', () => {
    expect(app.size).toBeGreaterThan(30)
    expect(app.get(PART)?.roles.length, 'the part sets its menu roles').toBeGreaterThan(0)
    expect(app.get(PART)?.popups.length, 'DotsButton, and an item with a layer to the side, say they open a menu').toBe(2)
  })

  it('rule 1: no component builds a menu by hand (a menu role is set only in ItemMenu.tsx)', () => {
    expect(handBuiltMenus(app), 'draw it with ui/ItemMenu.tsx: a pure function of its items beside the surface, mounted by the surface').toEqual([])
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
    const menus = Object.values(MOUNTS).filter((m) => !m.again).flatMap((m) => m.menus)
    expect(new Set(menus).size, 'a menu pinned to two mounts (a second surface of the same menu says `again`)').toBe(menus.length)
    for (const [file, pin] of Object.entries(MOUNTS)) {
      if (pin.again) for (const n of pin.menus) expect(menus, `${file}: again is a menu another mount already draws`).toContain(n)
    }
    expect([...menus].sort((a, b) => a - b)).toEqual(MOVED)
    for (const [file, pin] of Object.entries(MOUNTS)) expect(pin.menus.length, `${file}: a mount draws at least one menu`).toBeGreaterThanOrEqual(pin.mounts)
  })

  it('rule 5: a word menuWords.ts holds is written there once (R3: one name per action)', () => {
    expect(respelledWords(app), 'use MENU_WORDS (asks() for the ellipsis) rather than spelling the word again').toEqual([])
  })

  it('every menu of the inventory, 1 to 48 (41 the Start session dialog\'s Account menu, 42 the status strip\'s Effort menu, 43 a page tab\'s menu, 44, 45 and 46 the Logs page\'s More, the open conversation\'s More and its Export, 47 the status strip\'s mode menu, 48 a saved group\'s heading), is on the part or retired, each once: nothing is owed', () => {
    const retired = Object.keys(RETIRED).map(Number)
    const all = [...MOVED, ...retired].sort((a, b) => a - b)
    expect(all, 'a menu missing, listed twice, or both on the part and retired').toEqual(Array.from({ length: 48 }, (_, i) => i + 1))
    for (const [n, why] of Object.entries(RETIRED)) expect(why.length, `retired ${n}`).toBeGreaterThan(10)
  })
})
