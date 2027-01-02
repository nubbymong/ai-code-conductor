// @vitest-environment jsdom
//
// The sidebar's menus on the one menu part (2.1.3-beta.38, lane MENU38;
// sidebar/sidebarMenus.tsx): a press on each item runs the handler it ran
// before, once, with the same arguments. The words are pinned in
// menu-pins.test.tsx; this holds what each press does.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../../helpers/window-providers'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { ItemMenu, type MenuEntry } from '../../../src/renderer/components/ui/ItemMenu'
import { configMenu, dockRowMenu, newMenu, quickStartMenu, runningHeadMenu, sidebarMenu } from '../../../src/renderer/components/sidebar/sidebarMenus'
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

const HANDLERS = ['onStart', 'onOpen', 'onStartAnother', 'onSelect', 'onPin', 'onEdit', 'onDuplicate', 'onDelete', 'onMoveToGroup', 'onNameGroup', 'onCreateGroup', 'onStopNaming'] as const
type Spies = Record<(typeof HANDLERS)[number], ReturnType<typeof vi.fn>>
const spies = (): Spies => Object.fromEntries(HANDLERS.map((h) => [h, vi.fn()])) as Spies
const GROUPS = [{ id: 'g1', name: 'Backend' }, { id: 'g2', name: 'Frontend' }]
const config = (s: Spies, over: Partial<Parameters<typeof configMenu>[0]> = {}) =>
  configMenu({ running: false, groups: GROUPS, ...s, ...over } as Parameters<typeof configMenu>[0])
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

  it('New group…\'s OK makes it too', async () => {
    const s = spies()
    await mount(config(s, { naming: 'group' }))
    const field = document.querySelector('input[placeholder="Group name"]') as HTMLInputElement
    await typeInto(field, 'Later')
    await act(async () => { (field.nextElementSibling as HTMLButtonElement).click() })
    expect(s.onCreateGroup).toHaveBeenCalledWith('Later')
    expect(s.onCreateGroup).toHaveBeenCalledTimes(1)
  })

  it('a config\'s menu says nothing of sections, in a group or out of one', async () => {
    for (const over of [{}, { groupId: 'g1' }]) {
      await mount(config(spies(), over))
      expect(document.body.textContent).not.toContain('section')
    }
  })
})

describe("the sidebar's other menus: each press runs its one handler", () => {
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

  it('9 Config… and Group…', async () => {
    const onConfig = vi.fn(); const onGroup = vi.fn()
    await mount(newMenu({ onConfig, onGroup }))
    await press('Config…')
    await mount(newMenu({ onConfig, onGroup }))
    await press('Group…')
    expect(onConfig).toHaveBeenCalledTimes(1)
    expect(onGroup).toHaveBeenCalledTimes(1)
  })
})

describe("1 a session row's menu: each press runs its one handler", () => {
  const SESSION = ['onRename', 'onPinConfig', 'onToggleWatchdogCheck', 'onRemoveFromGroup', 'onOpenArtifacts', 'onAuthenticateWeb', 'onSignInCode', 'onClose', 'onOpenSwitch'] as const
  type S = Record<(typeof SESSION)[number], ReturnType<typeof vi.fn>>
  const view = (s: S, over: Partial<SessionMenuView> = {}): SessionMenuView => ({
    provider: 'claude', hasGroup: true, onRename: s.onRename, onRemoveFromGroup: s.onRemoveFromGroup, onClose: s.onClose,
    configPinned: false, onPinConfig: s.onPinConfig,
    watchdogChecks: { rateLimit: true, overload: false, safeguard: true }, onToggleWatchdogCheck: s.onToggleWatchdogCheck,
    onOpenArtifacts: s.onOpenArtifacts, onAuthenticateWeb: s.onAuthenticateWeb, onSignInCode: s.onSignInCode, hasWebSession: true, codeSignedIn: false,
    switchAccount: { open: s.onOpenSwitch },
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

  it('Switch account is one item: it opens the one list, told whether a key pressed it, and the menu goes', async () => {
    const s = sessionSpies()
    await mount(sessionMenu(view(s)))
    await act(async () => { byId('session-ctx-switch').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })) })
    onlyOne(s, 'onOpenSwitch', [false])
    expect(byId('session-ctx-switch-list')).toBeNull()
    const k = sessionSpies()
    onClose.mockClear()
    await mount(sessionMenu(view(k)))
    await press('Switch account')
    onlyOne(k, 'onOpenSwitch', [true])
  })

  it('a switch that waits: a line saying what for, over Switch now and Cancel switch, in its place', async () => {
    const s = sessionSpies()
    const now = vi.fn()
    const cancel = vi.fn()
    const waits = view(s, { switchWaiting: { why: '5 background tasks', now, cancel } })
    await mount(sessionMenu(waits))
    const words = [...document.querySelectorAll<HTMLElement>('button')].map((b) => b.textContent)
    const at = words.indexOf('Switch now')
    expect(at, words.join('|')).toBeGreaterThan(-1)
    expect(words[at + 1]).toBe('Cancel switch')
    expect(words.some((w) => w?.startsWith('Switch account'))).toBe(false)
    expect(byId('session-ctx-switch-why').textContent).toBe('Waiting: 5 background tasks')
    expect(byId('session-ctx-switch-why').nextElementSibling).toBe(byId('session-ctx-switch-now'))
    await mount(sessionMenu(view(s, { switchWaiting: { why: null, to: 'Lab', now, cancel } })))
    expect(byId('session-ctx-switch-now').textContent).toBe('Switch nowto Lab')
    await mount(sessionMenu(waits))
    await act(async () => { byId('session-ctx-switch-now').click() })
    expect(now).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
    await mount(sessionMenu(waits))
    await press('Cancel switch')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(now).toHaveBeenCalledTimes(1)
    expect(s.onOpenSwitch).not.toHaveBeenCalled()
  })

  it('a switch that waits for nothing said: the line says Switch waiting', async () => {
    const s = sessionSpies()
    await mount(sessionMenu(view(s, { switchWaiting: { why: null, now: vi.fn(), cancel: vi.fn() } })))
    expect(byId('session-ctx-switch-now').textContent).toBe('Switch now')
    expect(byId('session-ctx-switch-why').textContent).toBe('Switch waiting')
  })

  it('a long account name at the end of Switch now is cut, the label never', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rule = /\.svc-menu \.svc-to\s*\{[^}]*\}/.exec(css)?.[0] ?? ''
    for (const has of ['display: block', 'max-width:', 'overflow: hidden', 'text-overflow: ellipsis']) expect(rule, `.svc-menu .svc-to has ${has}`).toContain(has)
    // The end of an item never gives way, so its own text does.
    expect(css).toMatch(/\.svc-menu \.svc-mi-end \{ flex: none;/)
  })
})

describe("2 a config row's \"...\"", () => {
  it('stays seen while its menu is open: the menu hangs under it once the pointer leaves the row', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(/\.q2-more\[aria-expanded="true"\]\s*\{[^}]*opacity:\s*1;[^}]*pointer-events:\s*auto/.test(css), 'styles.css: .q2-more[aria-expanded="true"] { opacity: 1; pointer-events: auto }').toBe(true)
  })
})
