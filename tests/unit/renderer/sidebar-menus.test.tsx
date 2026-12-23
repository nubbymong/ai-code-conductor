// @vitest-environment jsdom
//
// The sidebar's menus on the one menu part (2.1.3-beta.38, lane MENU38;
// sidebar/sidebarMenus.tsx): a press on each item runs the handler it ran
// before, once, with the same arguments. The words are pinned in
// menu-pins.test.tsx; this holds what each press does.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { ItemMenu, type MenuEntry } from '../../../src/renderer/components/ui/ItemMenu'
import { configMenu, dockRowMenu, groupMenu, newMenu, quickStartMenu, runningHeadMenu, sidebarMenu } from '../../../src/renderer/components/sidebar/sidebarMenus'
import { leftRunningMenu } from '../../../src/renderer/components/sidebar/LeftRunningSection'
import { sessionMenu, type SessionMenuView } from '../../../src/renderer/components/sidebar/SessionContextMenu'
import type { SwitchRow } from '../../../src/renderer/components/switch-account/model'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const onClose = vi.fn()
let opened = 0
/** Opens the menu afresh (a new part, as each opening is); `same`: the open
 *  menu drawn again with new entries, as its surface does after a press that
 *  keeps it open. */
async function mount(entries: MenuEntry[], same = false): Promise<void> {
  if (!same) { onClose.mockClear(); opened += 1 }
  await act(async () => { root.render(<ItemMenu key={opened} label="Menu" items={entries} at={{ x: 10, y: 10, from: container }} onClose={onClose} />) })
}
const item = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]')).find((b) => b.querySelector('.svc-mi-l')?.textContent === label)
async function press(label: string): Promise<HTMLElement> {
  const el = item(label)
  if (!el) throw new Error(`no item ${label}`)
  await act(async () => { el.click() })
  return el
}
const typeInto = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const key = async (el: Element, k: string) => act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })

const HANDLERS = ['onStart', 'onOpen', 'onStartAnother', 'onSelect', 'onPin', 'onEdit', 'onDuplicate', 'onDelete', 'onMoveToGroup', 'onNameGroup', 'onCreateGroup', 'onMoveToSection', 'onNameSection', 'onCreateSection', 'onStopNaming'] as const
type Spies = Record<(typeof HANDLERS)[number], ReturnType<typeof vi.fn>>
const spies = (): Spies => Object.fromEntries(HANDLERS.map((h) => [h, vi.fn()])) as Spies
const GROUPS = [{ id: 'g1', name: 'Backend' }, { id: 'g2', name: 'Frontend' }]
const SECTIONS = [{ id: 's1', name: 'Work' }, { id: 's2', name: 'Home' }]
const config = (s: Spies, over: Partial<Parameters<typeof configMenu>[0]> = {}) =>
  configMenu({ running: false, groups: GROUPS, sections: SECTIONS, ...s, ...over } as Parameters<typeof configMenu>[0])
/** Only `name` was called, once, with `args`; and the menu closed (or did not). */
function only(s: Spies, name: keyof Spies, args: unknown[], closes = true): void {
  for (const h of HANDLERS) {
    if (h === name) { expect(s[h], h).toHaveBeenCalledTimes(1); expect(s[h], h).toHaveBeenCalledWith(...args) }
    else expect(s[h], h).not.toHaveBeenCalled()
  }
  expect(onClose).toHaveBeenCalledTimes(closes ? 1 : 0)
}

describe("2 a config row's menu: each press runs its one handler", () => {
  const cases: Array<[string, Partial<Parameters<typeof configMenu>[0]>, string, keyof Spies, unknown[]]> = [
    ['Start', {}, 'Start', 'onStart', []],
    ['Open (running)', { running: true }, 'Open', 'onOpen', []],
    ['Select (a Quick Start row)', { quick: true }, 'Select', 'onSelect', []],
    ['Pin', {}, 'Pin to Quick Start', 'onPin', []],
    ['Unpin', { pinned: true }, 'Unpin from Quick Start', 'onPin', []],
    ['Edit…', {}, 'Edit…', 'onEdit', []],
    ['Duplicate', {}, 'Duplicate', 'onDuplicate', []],
    ['Delete', {}, 'Delete', 'onDelete', []],
    ['a group', {}, 'Frontend', 'onMoveToGroup', ['g2']],
    ['Remove from group', { groupId: 'g1' }, 'Remove from group', 'onMoveToGroup', [undefined]],
    ['a section', {}, 'Home', 'onMoveToSection', ['s2']],
    ['Remove from section', { sectionId: 's1' }, 'Remove from section', 'onMoveToSection', [undefined]],
  ]
  for (const [name, over, label, handler, args] of cases) {
    it(name, async () => {
      const s = spies()
      await mount(config(s, over))
      await press(label)
      only(s, handler, args)
    })
  }

  it('Start another is handed the item pressed', async () => {
    const s = spies()
    await mount(config(s, { running: true }))
    const el = await press('Start another')
    only(s, 'onStartAnother', [el])
  })

  it('a refused Start, Start another and Delete run nothing', async () => {
    const s = spies()
    await mount(config(s, { startWhy: 'Harness off' }))
    await press('Start')
    await mount(config(s, { running: true, startWhy: 'Harness off' }))
    await press('Start another')
    await press('Delete')
    for (const h of HANDLERS) expect(s[h], h).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('New group… opens its field and the menu stays; Enter makes the group, Escape leaves the field', async () => {
    const s = spies()
    await mount(config(s))
    await press('New group…')
    only(s, 'onNameGroup', [], false)
    await mount(config(s, { naming: 'group' }), true)
    const field = document.querySelector('input[placeholder="Group name"]') as HTMLInputElement
    expect(document.activeElement).toBe(field)
    await key(field, 'Enter')
    expect(s.onCreateGroup).not.toHaveBeenCalled()
    await typeInto(field, '  Ops ')
    await key(field, 'Enter')
    expect(s.onCreateGroup).toHaveBeenCalledTimes(1)
    expect(s.onCreateGroup).toHaveBeenCalledWith('Ops')
    await key(field, 'Escape')
    expect(s.onStopNaming).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    // The surface takes the field away: the focus is back on the item that asked, not the first.
    await mount(config(s), true)
    expect(document.activeElement).toBe(item('New group…'))
  })

  it('New section… the same, and its OK makes it', async () => {
    const s = spies()
    await mount(config(s))
    await press('New section…')
    only(s, 'onNameSection', [], false)
    await mount(config(s, { naming: 'section' }), true)
    const field = document.querySelector('input[placeholder="Section name"]') as HTMLInputElement
    await typeInto(field, 'Later')
    await act(async () => { (field.nextElementSibling as HTMLButtonElement).click() })
    expect(s.onCreateSection).toHaveBeenCalledWith('Later')
    expect(s.onCreateSection).toHaveBeenCalledTimes(1)
  })

  it('a config in a group has no section to move to (it lives in its group\'s)', async () => {
    await mount(config(spies(), { groupId: 'g1' }))
    expect(item('Work')).toBeUndefined()
    expect(document.body.textContent).not.toContain('Move to section')
  })
})

describe("the sidebar's other menus: each press runs its one handler", () => {
  it('3 a saved group\'s: a section, Remove from section, New section… (its field)', async () => {
    const s = spies()
    const group = (over: Partial<Parameters<typeof groupMenu>[0]> = {}) => groupMenu({ sections: SECTIONS, naming: false, ...s, ...over })
    await mount(group())
    await press('Home')
    only(s, 'onMoveToSection', ['s2'])
    s.onMoveToSection.mockClear()
    await mount(group({ sectionId: 's1' }))
    await press('Remove from section')
    only(s, 'onMoveToSection', [undefined])
    s.onMoveToSection.mockClear()
    await mount(group())
    await press('New section\u2026')
    only(s, 'onNameSection', [], false)
    await mount(group({ naming: true }), true)
    const field = document.querySelector('input[placeholder="Section name"]') as HTMLInputElement
    expect(document.activeElement).toBe(field)
    await typeInto(field, 'Later')
    await key(field, 'Enter')
    expect(s.onCreateSection).toHaveBeenCalledWith('Later')
    expect(s.onCreateSection).toHaveBeenCalledTimes(1)
  })

  it('4 Start all', async () => {
    const go = vi.fn()
    await mount(quickStartMenu({ startable: 2, picking: false, onStartAll: go }))
    await press('Start all')
    expect(go).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith()
  })

  it('5 Rename… and Close all', async () => {
    const onRename = vi.fn(); const onCloseAll = vi.fn()
    await mount(runningHeadMenu({ onRename, onCloseAll }))
    await press('Rename…')
    await mount(runningHeadMenu({ onRename, onCloseAll }))
    await press('Close all')
    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onCloseAll).toHaveBeenCalledTimes(1)
  })

  it('6 Compact view', async () => {
    const flip = vi.fn()
    await mount(sidebarMenu(false, flip))
    await press('Compact view')
    expect(flip).toHaveBeenCalledTimes(1)
    expect(flip).toHaveBeenCalledWith()
  })

  it('7 Hide …', async () => {
    const onHide = vi.fn()
    await mount(dockRowMenu({ name: 'tips', onHide }))
    await press('Hide tips…')
    expect(onHide).toHaveBeenCalledTimes(1)
  })

  it('8 the card\'s own press and Remove, by state; a refused press runs nothing', async () => {
    const onPress = vi.fn(); const onRemove = vi.fn()
    await mount(leftRunningMenu({ config: 'paired', press: 'open', onPress, onRemove }))
    await press('Open')
    await mount(leftRunningMenu({ config: 'paired', press: 'open', onPress, onRemove }))
    await press('Remove')
    await mount(leftRunningMenu({ config: 'deleted', press: 'open', onPress, onRemove }))
    await press('Open')
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(onRemove).toHaveBeenCalledTimes(1)
    // The words of the other presses: Continue (Ended), Try now (Unreachable, Needs Check); none while Checking.
    expect(leftRunningMenu({ config: 'paired', press: 'continue', onPress, onRemove }).map((e: any) => e.label)).toEqual(['Continue', 'Remove'])
    expect(leftRunningMenu({ config: 'paired', press: 'try', onPress, onRemove }).map((e: any) => e.label)).toEqual(['Try now', 'Remove'])
    expect(leftRunningMenu({ config: 'paired', press: null, onPress, onRemove }).map((e: any) => e.label)).toEqual(['Remove'])
  })

  it('9 Config… and Section…', async () => {
    const onConfig = vi.fn(); const onSection = vi.fn()
    await mount(newMenu({ onConfig, onSection }))
    await press('Config…')
    await mount(newMenu({ onConfig, onSection }))
    await press('Section…')
    expect(onConfig).toHaveBeenCalledTimes(1)
    expect(onSection).toHaveBeenCalledTimes(1)
  })
})

describe("1 a session row's menu: each press runs its one handler", () => {
  const SESSION = ['onRename', 'onPinConfig', 'onToggleWatchdogCheck', 'onRemoveFromGroup', 'onOpenArtifacts', 'onAuthenticateWeb', 'onSignInCode', 'onClose', 'onSwitch', 'onOtherAccounts'] as const
  type S = Record<(typeof SESSION)[number], ReturnType<typeof vi.fn>>
  const row = (id: string, name: string, over: Partial<SwitchRow> = {}): SwitchRow => ({
    key: `claude:${id}`, id, providerId: 'claude', source: 'profile', name, role: null, colourKey: null, used: 10, approx: false, band: 'green',
    usedTitle: 'Weekly 10% used', hours: 5, hoursTitle: 'Resets', signInProblem: null, current: false, inUse: false, ready: true, action: 'none' as never, order: 0, ...over,
  })
  const view = (s: S, over: Partial<SessionMenuView> = {}): SessionMenuView => ({
    provider: 'claude', hasGroup: true, onRename: s.onRename, onRemoveFromGroup: s.onRemoveFromGroup, onClose: s.onClose,
    configPinned: false, onPinConfig: s.onPinConfig,
    watchdogChecks: { rateLimit: true, overload: false, safeguard: true }, onToggleWatchdogCheck: s.onToggleWatchdogCheck,
    onOpenArtifacts: s.onOpenArtifacts, onAuthenticateWeb: s.onAuthenticateWeb, onSignInCode: s.onSignInCode, hasWebSession: true, codeSignedIn: false,
    switchAccount: {
      groups: [{ id: 'free', rows: [{ row: row('p2', 'Personal'), colour: '#a6e3a1' }] }, { id: 'used', rows: [{ row: row('p1', 'Work', { current: true, inUse: true }), colour: '#89b4fa' }] }],
      onSwitch: s.onSwitch, onOtherAccounts: s.onOtherAccounts,
    },
    ...over,
  })
  const sessionSpies = (): S => Object.fromEntries(SESSION.map((h) => [h, vi.fn()])) as S
  function onlyOne(s: S, name: keyof S, args: unknown[], closes = true): void {
    for (const h of SESSION) {
      if (h === name) { expect(s[h], h).toHaveBeenCalledTimes(1); expect(s[h], h).toHaveBeenCalledWith(...args) }
      else expect(s[h], h).not.toHaveBeenCalled()
    }
    expect(onClose).toHaveBeenCalledTimes(closes ? 1 : 0)
  }
  const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!

  const cases: Array<[string, Partial<SessionMenuView>, string, keyof S, unknown[], boolean?]> = [
    ['Rename…', {}, 'Rename\u2026', 'onRename', []],
    ['Pin', {}, 'Pin to Quick Start', 'onPinConfig', []],
    ['a watchdog check, the menu kept open', {}, 'API overload', 'onToggleWatchdogCheck', ['overload'], false],
    ['Remove from group', {}, 'Remove from group', 'onRemoveFromGroup', []],
    ['Open artifacts', {}, 'Open artifacts', 'onOpenArtifacts', []],
    ['Sign in to claude.ai again…', {}, 'Sign in to claude.ai again\u2026', 'onAuthenticateWeb', []],
    ['Sign in to Claude Code', {}, 'Sign in to Claude Code', 'onSignInCode', []],
    ['Close session', {}, 'Close session', 'onClose', []],
  ]
  for (const [what, over, label, handler, args, closes] of cases) {
    it(what, async () => {
      const s = sessionSpies()
      await mount(sessionMenu(view(s, over)))
      await press(label)
      onlyOne(s, handler, args, closes ?? true)
    })
  }

  // The other harness's chatgpt.com sign-in: sidebar-context-menus.test.tsx.

  it('Switch account opens its layer and runs nothing; the current account runs nothing and keeps the menu; another switches to it; Other accounts… opens the dialog', async () => {
    let s = sessionSpies()
    const none = () => { for (const h of SESSION) expect(s[h], h).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled() }
    await mount(sessionMenu(view(s)))
    await press('Switch account')
    none()
    expect(byId('session-ctx-switch-list')).not.toBeNull()
    await act(async () => { byId('session-ctx-switch-row-p1').click() })
    none()
    await act(async () => { byId('session-ctx-switch-row-p2').click() })
    onlyOne(s, 'onSwitch', ['p2'])
    s = sessionSpies()
    await mount(sessionMenu(view(s)))
    await press('Switch account')
    await press('Other accounts\u2026')
    onlyOne(s, 'onOtherAccounts', [])
  })
})

describe("2 a config row's \"...\"", () => {
  it('stays seen while its menu is open: the menu hangs under it once the pointer leaves the row', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(/\.q2-more\[aria-expanded="true"\]\s*\{[^}]*opacity:\s*1;[^}]*pointer-events:\s*auto/.test(css), 'styles.css: .q2-more[aria-expanded="true"] { opacity: 1; pointer-events: auto }').toBe(true)
  })
})
