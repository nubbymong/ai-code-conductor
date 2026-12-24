// The sidebar's menus (2.1.3-beta.38, lane MENU38: one menu). Each is a pure
// function of plain values that returns its entries; the sidebar mounts the
// one menu part (ui/ItemMenu.tsx) with them while the menu is open, and the
// menu pins (tests/unit/renderer/menu-pins.test.tsx) read them by their
// number in the lane's inventory.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { asks, MENU_WORDS } from '../ui/menuWords'
import { menuBlock, menuLabel, menuRule, type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { DELETE_WHILE_RUNNING_REASON, pinMenuLabel } from './sessionsPanelState'

/** Compact view, the sidebar's one setting of its own, ticked while it is
 *  on. It is on the sidebar's own menu (6) and in Settings (Compact sidebar),
 *  and on no row's menu: a row's menu is about its row. */
export const compactViewItem = (compact: boolean, flip: () => void): MenuItem =>
  ({ id: 'compact', label: MENU_WORDS.compactView, check: compact, run: flip, testId: 'menu-compact-view' })

/** 6 The sidebar's own menu: its empty space, its icon rail and its top strip. */
export const sidebarMenu = (compact: boolean, flip: () => void): MenuEntry[] => [compactViewItem(compact, flip)]

/** 4 The Quick Start heading's: Start all, the action its heading has under
 *  the pointer. Refused while no pin can start, and while rows are ticked
 *  (the one Start for those is the Select button's). */
export const quickStartMenu = (v: { startable: number; picking: boolean; onStartAll?: () => void }): MenuEntry[] => [
  {
    id: 'start-all', label: 'Start all', run: v.onStartAll, testId: 'quick-start-menu-start-all',
    why: !v.onStartAll || v.startable === 0 ? 'Nothing to start' : v.picking ? 'Rows ticked' : null,
  },
]

/** 5 A Running group's heading: Rename… (its name opens for typing) and
 *  Close all (the group's sessions). "Ungrouped" has none: the sidebar's own
 *  answers there. */
export const runningHeadMenu = (v: { onRename: () => void; onCloseAll: () => void }): MenuEntry[] => [
  { id: 'rename', label: asks(MENU_WORDS.rename), run: v.onRename, testId: 'head-menu-rename' },
  { id: 'close', label: 'Close all', red: true, run: v.onCloseAll, testId: 'head-menu-close' },
]

/** 7 A dock row's (Ask Conductor's, the tip's): Hide …, which asks first. */
export const dockRowMenu = (v: { name: string; onHide: () => void }): MenuEntry[] => [
  { id: 'hide', label: asks(`Hide ${v.name}`), run: v.onHide, attrs: { 'ux-id': 'dock-row-menu-hide' } },
]

/** 9 New: what to create, each asking for more (the new config dialog, the
 *  new section's name). */
export const newMenu = (v: { onConfig: () => void; onSection: () => void }): MenuEntry[] => [
  { id: 'config', label: asks('Config'), keys: 'Ctrl+T', run: v.onConfig, testId: 'new-menu-config' },
  { id: 'section', label: asks('Section'), run: v.onSection, testId: 'new-menu-section' },
]

/** A name to make, in the place of the item that asked for it (New group…,
 *  New section…): Enter or OK makes it (a name is needed); Escape leaves the
 *  field, back to that item, and the menu stays. The menu's Up, Down and Tab
 *  still move or close; every other key is the field's. */
function NameField({ placeholder, onOk, onCancel }: { placeholder: string; onOk: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }) }, [])
  const ok = () => { if (name.trim()) onOk(name.trim()) }
  return (
    <div className="svc-mb-name">
      <input
        ref={field}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab') return
          e.stopPropagation()
          if (e.key === 'Escape') { e.preventDefault(); onCancel() }
          else if (e.key === 'Enter') { e.preventDefault(); ok() }
        }}
      />
      <button type="button" onClick={ok}>OK</button>
    </div>
  )
}

/** The names to move a row to (a group, a section), under their label:
 *  Remove from … while it is in one, the others, then New …, which opens its
 *  field in its place. */
function moveTo(v: {
  id: string
  label: string
  remove: string
  make: string
  field: string
  places: readonly { id: string; name: string }[]
  current?: string
  naming: boolean
  onMove: (id: string | undefined) => void
  onName: () => void
  onMake: (name: string) => void
  onStopNaming: () => void
}): MenuEntry[] {
  const list: MenuEntry[] = [
    ...(v.current ? [{ id: `${v.id}-out`, label: v.remove, red: true, run: () => v.onMove(undefined) }] : []),
    ...v.places.filter((x) => x.id !== v.current).map((x): MenuItem => ({ id: `${v.id}-${x.id}`, label: x.name, run: () => v.onMove(x.id) })),
  ]
  return [
    menuLabel(`${v.id}-label`, v.label),
    ...list,
    ...(list.length > 0 ? [menuRule(`${v.id}-rule`)] : []),
    v.naming
      ? menuBlock(`${v.id}-new`, () => <NameField placeholder={v.field} onOk={v.onMake} onCancel={v.onStopNaming} />)
      : { id: `${v.id}-new`, label: asks(v.make), keepOpen: true, run: v.onName },
  ]
}

/** What moves a row to a section: a config's (2), a saved group's (3). */
export interface SectionMove {
  sections: readonly { id: string; name: string }[]
  sectionId?: string
  naming: boolean
  onMoveToSection: (sectionId: string | undefined) => void
  onNameSection: () => void
  onCreateSection: (name: string) => void
  onStopNaming: () => void
}
const sectionMove = (v: SectionMove): MenuEntry[] => moveTo({
  id: 'section', label: MENU_WORDS.moveToSection, remove: 'Remove from section', make: 'New section', field: 'Section name',
  places: v.sections, current: v.sectionId, naming: v.naming,
  onMove: v.onMoveToSection, onName: v.onNameSection, onMake: v.onCreateSection, onStopNaming: v.onStopNaming,
})

/** 3 A saved group's heading: the section it lives in (a config in a group
 *  lives in its group's). */
export const groupMenu = (v: SectionMove): MenuEntry[] => sectionMove(v)

/** 2 A config row's (Saved, and Quick Start's rows): what a click on it does
 *  (Start; Open and Start another while it runs; Select on a Quick Start
 *  row), its pin, Edit…, then Duplicate and Delete (not from Quick Start),
 *  then where it lives. A start its harness refuses says the harness's state. */
export const configMenu = (v: Omit<SectionMove, 'naming'> & {
  running: boolean
  /** Opened from a Quick Start row: Select there, no Duplicate or Delete. */
  quick?: boolean
  pinned?: boolean
  /** Its harness refuses a start: the state (1 to 4 words), and its sentence for the hover. */
  startWhy?: string
  startHover?: string
  groups: readonly { id: string; name: string }[]
  groupId?: string
  /** The field open in its menu now: a new group's name, a new section's, its own name. */
  naming?: 'group' | 'section' | 'rename' | null
  /** A config whose editor this version cannot open (its assistant is one it does not have): Rename in place of Edit…. */
  renameOnly?: boolean
  onRename?: (name: string) => void
  onNameRename?: () => void
  onStart: () => void
  onOpen: () => void
  onStartAnother: (item: HTMLElement) => void
  onSelect: () => void
  onPin: () => void
  onEdit: () => void
  onDuplicate: () => void
  onDelete: () => void
  onMoveToGroup: (groupId: string | undefined) => void
  onNameGroup: () => void
  onCreateGroup: (name: string) => void
}): MenuEntry[] => [
  ...(v.running
    ? [
        { id: 'open', label: 'Open', run: v.onOpen, testId: 'ctx-open' },
        { id: 'start-another', label: 'Start another', why: v.startWhy, hover: v.startHover, runFrom: v.onStartAnother, testId: 'ctx-start-another' },
      ]
    : [{ id: 'start', label: 'Start', why: v.startWhy, hover: v.startHover, run: v.onStart, testId: 'ctx-start' }]),
  ...(v.quick && !v.running && !v.startWhy ? [{ id: 'select', label: 'Select', run: v.onSelect, testId: 'ctx-select' }] : []),
  menuRule('acts'),
  { id: 'pin', label: pinMenuLabel(v.pinned), run: v.onPin, testId: 'ctx-pin' },
  !v.renameOnly
    ? { id: 'edit', label: asks(MENU_WORDS.edit), hover: v.running ? 'Edits apply to sessions launched from now on' : undefined, run: v.onEdit, testId: 'ctx-edit' }
    : v.naming === 'rename'
      ? menuBlock('rename-field', () => <NameField placeholder="Name" onOk={(name) => v.onRename?.(name)} onCancel={v.onStopNaming} />)
      : { id: 'rename', label: asks(MENU_WORDS.rename), keepOpen: true, run: () => v.onNameRename?.(), testId: 'ctx-rename' },
  ...(v.quick ? [] : [
    { id: 'duplicate', label: MENU_WORDS.duplicate, run: v.onDuplicate, testId: 'ctx-duplicate' },
    { id: 'delete', label: 'Delete', red: true, why: v.running ? 'Running' : null, hover: v.running ? DELETE_WHILE_RUNNING_REASON : undefined, run: v.onDelete, testId: 'ctx-delete' },
  ]),
  menuRule('places'),
  ...moveTo({
    id: 'group', label: 'Move to group', remove: MENU_WORDS.removeFromGroup, make: 'New group', field: 'Group name',
    places: v.groups, current: v.groupId, naming: v.naming === 'group',
    onMove: v.onMoveToGroup, onName: v.onNameGroup, onMake: v.onCreateGroup, onStopNaming: v.onStopNaming,
  }),
  // A config in a group lives in its group's section.
  ...(v.groupId ? [] : [menuRule('sections'), ...sectionMove({ ...v, naming: v.naming === 'section' })]),
]
