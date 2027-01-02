// @vitest-environment jsdom
/**
 * Every menu the one-row command bar opens (ADR-018 D4, D7, D9, D10), driven
 * from the bar the way a user drives it: right-click a chip, a section label, a
 * Core tool, a band or the bar background; click the Add caret. Each surface is
 * its own data-testid so ONE right-click opens exactly ONE menu, and every item
 * either calls the store action the design names, opens the input it must, or
 * raises the confirm card it must. The command store is mocked wholesale: these
 * tests assert the CALL the bar makes, never what the store does with it.
 *
 * WHY these exact checks: the bar is the only place a user can create a section
 * in a BAND (D9), rename or recolour one, move a button with the menu instead of
 * a drag, or reach a Core tool's own action -- none of that has a second UI, so
 * each path is walked here from the right-click to the store call.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { commandSecretKey } from '../../../src/shared/command-secret'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type Rec = Record<string, unknown>

// Mutable fixtures: a test sets them BEFORE rendering; every mock reads them at
// call time rather than closing over a snapshot.
let COMMANDS: Rec[] = []
let SECTIONS: Rec[] = []
let SESSIONS: Rec[] = []
let BAR_STATE: Rec = {}

const G1 = { id: 'g1', label: 'Prompt one', prompt: 'do a thing', scope: 'global' }
const G2 = { id: 'g2', label: 'Prompt two', prompt: 'explain', scope: 'global', defaultArgs: ['--all'], sectionId: 'sg' }
const G3 = { id: 'g3', label: 'Prompt three', prompt: 'summarise', scope: 'global' }
const G4 = { id: 'g4', label: 'Prompt four', prompt: 'refactor', scope: 'global' }
const C1 = { id: 'c1', label: 'Shell one', prompt: 'npm test', scope: 'config', configId: 'cfg', target: 'partner' }
const C2 = { id: 'c2', label: 'Shell two', prompt: 'npm run build', scope: 'config', configId: 'cfg', target: 'partner', sectionId: 'sc' }
const ALL: Rec[] = [G1, G2, C1, C2]
/** Three loose Global chips in store order g1, g2, g3 -- the Move ▸ arithmetic reads cleanly on them. */
const LOOSE_TRIO: Rec[] = [G1, { ...G2, sectionId: undefined }, G3]
const SG = { id: 'sg', name: 'Tools', scope: 'global', color: '#A6E3A1' }
const SC = { id: 'sc', name: 'Build', scope: 'config', configId: 'cfg' }
const LOCAL_CLAUDE = { id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', configId: 'cfg' }
const freshBarState = (): Rec => ({ collapsedSectionIds: [], barCollapsed: false, hiddenCoreTools: { everywhere: [], bySession: {} } })

// Every store function the bar can call, as one stable vi.fn each so a test can
// assert the exact call.
const store = {
  addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(),
  moveCommand: vi.fn(), setCommandSection: vi.fn(), togglePinned: vi.fn(), clearReview: vi.fn(),
  addSection: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
}
const bar = { toggleSection: vi.fn(), hideCoreTool: vi.fn(), showCoreTool: vi.fn(), setBarCollapsed: vi.fn() }

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: SESSIONS, activeSessionId: 's-1', updateSession: vi.fn() })
  const useSessionStore = Object.assign((sel: any) => sel(state()), { getState: state })
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/commandStore', () => {
  const snapshot = () => ({ commands: COMMANDS, sections: SECTIONS, ...store })
  const useCommandStore = Object.assign(() => snapshot(), { getState: snapshot })
  return { useCommandStore }
})
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: BAR_STATE, ...bar }),
}))
const webviewState = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), setOpen: vi.fn(), bySessionId: {} }
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: Object.assign((sel: any) => sel(webviewState), { getState: () => webviewState }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
// The dialog is a marker: which command it edits, which scope/section it was opened for.
vi.mock('../../../src/renderer/components/CommandDialog', () => ({
  default: (p: { initial?: { id: string }; presetScope?: string; presetSectionId?: string }) =>
    React.createElement('div', { 'data-testid': 'dialog-mock', 'data-initial': p.initial?.id ?? '', 'data-scope': p.presetScope ?? '', 'data-section': p.presetSectionId ?? '' }),
}))

const ptyWrite = vi.fn()
const credDelete = vi.fn(() => Promise.resolve(true))
const credSave = vi.fn(() => Promise.resolve(true))
// The Notes tool lists names on mount; an empty index keeps it quiet.
const notesApi = { list: vi.fn(() => Promise.resolve([])), load: vi.fn(() => Promise.resolve('')), save: vi.fn(() => Promise.resolve(true)), delete: vi.fn(() => Promise.resolve(true)) }
// The reads the canvas tool makes on mount. `reviewDismissAll` is deliberately
// NOT here: the channel is gone, and the spy below exists only so the test can
// assert that nothing reaches for it.
const canvasDismissAll = vi.fn()
const canvasApi = {
  totals: vi.fn(() => Promise.resolve({ bySessionId: {} })),
  getState: vi.fn(() => Promise.resolve(null)),
  reviewGetState: vi.fn(() => Promise.resolve(null)),
}
// Augment the setup's electronAPI -- replacing it wholesale would drop the
// registry/config/sentinel mocks other components on the bar read.
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: ptyWrite },
  credentials: { save: credSave, delete: credDelete },
  notes: notesApi,
  canvas: { ...((globalThis as any).window.electronAPI?.canvas ?? {}), ...canvasApi },
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')

let container: HTMLDivElement
let root: Root

/** Mount and let the Notes tool's index load settle, so no update lands outside act. */
const mount = async (props: Rec = {}) => {
  await act(async () => { root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', configId: 'cfg', partnerEnabled: true, partnerSessionId: 's-1-partner', onTogglePartner: () => {}, ...props } as never)) })
}
const remount = async (props: Rec = {}) => {
  act(() => { root.unmount() })
  container.remove()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await mount(props)
}
/** Drain a microtask-deferred update (a `notes.list` round-trip) inside act. */
const flush = () => act(async () => { await Promise.resolve() })

// The one menu part draws on the page itself (a portal), not inside the bar:
// test ids are looked up on the whole document.
const byTestId = (id: string, within: ParentNode = document) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const mustGet = (id: string, within: ParentNode = document): HTMLElement => {
  const el = byTestId(id, within)
  if (!el) throw new Error(`expected [data-testid="${id}"] on the page`)
  return el
}
const chip = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-chip"][data-command-id="${id}"]`)
const sectionLabel = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-section-label"][data-section-id="${id}"]`)
const menus = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid$="-menu"]'))
const menuItemsOf = (menu: HTMLElement) => Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'))
const rightClick = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to right-click')
  act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 20 })) })
}
const click = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to click')
  act(() => { el.click() })
}
const key = (el: Element | null, k: string, init: KeyboardEventInit = {}) => {
  if (!el) throw new Error('nothing focused to send a key to')
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })) })
}
/** Type into a React-controlled input: the native setter so React's value tracker sees the change. */
const typeInto = (input: HTMLElement | null, value: string) => {
  if (!(input instanceof HTMLInputElement)) throw new Error('no input to type into')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
/** Refused: the one way, aria-disabled (the part never sets disabled). */
const isDisabled = (el: HTMLElement | null) => !!el && el.getAttribute('aria-disabled') === 'true'
/** A menu's head: its name and its data (the part's label), or a hand-drawn
 *  menu's title line and sub line. */
const headerOf = (menu: HTMLElement) => {
  const label = menu.querySelector<HTMLElement>(':scope > .svc-ml')
  if (label) return { title: label.firstElementChild?.textContent ?? '', sub: label.querySelector('.svc-ml-d')?.textContent ?? '' }
  return { title: byTestId('menu-title', menu)?.textContent ?? '', sub: byTestId('menu-sub', menu)?.textContent ?? '' }
}
/** What sits at an item's end (the part's data), or a hand-drawn item's hint (the mono span), so a count is read exactly. */
const hintOf = (item: HTMLElement | null) => item?.querySelector<HTMLElement>('.svc-mi-end, span.font-mono')?.textContent ?? null
/** An item's keys, at its end. */
const keysOf = (item: HTMLElement | null) => item?.querySelector<HTMLElement>('.svc-mi-keys')?.textContent ?? null
/** Why a refused item is refused: the line under it (the last of a run says it). */
const whyOf = (item: HTMLElement | null) => (item ? document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent ?? null : null)
const settingsOpens = () => {
  const opened: string[] = []
  const onOpen = (e: Event) => { opened.push((e as CustomEvent<{ tab: string }>).detail.tab) }
  window.addEventListener('app:openSettings', onOpen)
  return { opened, stop: () => window.removeEventListener('app:openSettings', onOpen) }
}

beforeEach(() => {
  COMMANDS = ALL
  SECTIONS = [SG, SC]
  SESSIONS = [LOCAL_CLAUDE]
  BAR_STATE = freshBarState()
  vi.clearAllMocks()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('right-click a chip: the button menu', () => {
  it('opens exactly one menu, headed by the chip, a word for each fact on the sub-line, and every item in place', async () => {
    await mount()
    rightClick(chip('g1'))
    const open = menus()
    expect(open).toHaveLength(1)
    expect(open[0].dataset.testid).toBe('command-menu')
    // The bar's own right-click handler sits underneath: it must NOT also fire.
    expect(byTestId('bar-menu')).toBeNull()
    // Since 2.1.3-beta.31 a prompt goes to the agent, no harness named. Command buttons v1: a word for each fact, no sentence.
    expect(headerOf(open[0])).toEqual({ title: 'Prompt one', sub: 'Prompt · Agent · All configs' })
    for (const id of ['menu-run', 'menu-run-args', 'menu-edit', 'menu-duplicate', 'menu-icon-colour', 'menu-pin', 'menu-show-in', 'menu-move-section', 'menu-move', 'menu-delete']) {
      expect(byTestId(id), id).not.toBeNull()
    }
    expect(byTestId('menu-review')).toBeNull()
    expect(isDisabled(byTestId('menu-run-args'))).toBe(true)            // no args to run with
    expect(whyOf(byTestId('menu-run-args'))).toBe('No arguments set')
    expect(keysOf(byTestId('menu-run-args'))).toBe('Ctrl+click')
    expect(byTestId('menu-pin')?.textContent).toBe('Pin to bar')
    expect(hintOf(byTestId('menu-delete'))).toBeNull()                  // no "from every config" beside it (2.1.3-beta.38)
  })

  it('the menu header is the chip\'s label and a sub-line (D4), for a loose chip and a sectioned chip with args alike; the chip on a tab on this computer has no hover (Command buttons v1)', async () => {
    await mount()
    for (const id of ['g1', 'g2', 'c1']) {
      const c = chip(id)!
      rightClick(c)
      const { title, sub } = headerOf(mustGet('command-menu'))
      expect(title, id).toBe(c.querySelector('[data-testid="command-chip-label"]')?.textContent ?? c.textContent)
      expect(sub, id).not.toBe('')
      expect(c.hasAttribute('title'), id).toBe(false)
      key(document.activeElement, 'Escape')
    }
  })

  it('a pinned Session chip with arguments: Run with arguments is live, Pin reads Unpin, Delete carries no "every config" hint', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'c1' ? { ...c, pinned: true, defaultArgs: ['--watch'] } : c))
    await mount()
    rightClick(chip('c1'))
    const menu = mustGet('command-menu')
    expect(headerOf(menu).title).toBe('Shell one')
    expect(headerOf(menu).sub).toBe('Command · This computer · This config only · --watch')
    expect(headerOf(menu).sub).not.toMatch(/^Shell one/)
    expect(isDisabled(byTestId('menu-run-args'))).toBe(false)
    expect(byTestId('menu-pin')?.textContent).toBe('Unpin from bar')
    expect(hintOf(byTestId('menu-delete'))).toBeNull()
  })

  it('a chip the upgrade review tagged puts "Review this button…" FIRST with the count, and it opens the editor on that command', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'g1' ? { ...c, needsReview: ['secret-like-arg', 'section-dissolved'] } : c))
    await mount()
    expect(byTestId('command-review-mark', chip('g1')!)).not.toBeNull()
    rightClick(chip('g1'))
    const first = menuItemsOf(mustGet('command-menu'))[0]
    expect(first?.dataset.testid).toBe('menu-review')
    expect(first?.textContent).toContain('(2)')
    click(first)
    expect(menus()).toHaveLength(0)
    expect(byTestId('dialog-mock')?.getAttribute('data-initial')).toBe('g1')
  })
})

describe('button menu actions', () => {
  it('Run types the prompt plus a carriage return into the session PTY and closes the menu', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-run'))
    expect(ptyWrite).toHaveBeenCalledTimes(1)
    expect(ptyWrite).toHaveBeenCalledWith('s-1', 'do a thing\r')
    expect(menus()).toHaveLength(0)
  })

  it('Edit… opens the editor on that command and closes the menu', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-edit'))
    expect(menus()).toHaveLength(0)
    expect(byTestId('dialog-mock')?.getAttribute('data-initial')).toBe('g1')
  })

  it('Duplicate adds "<label> copy" under a fresh id and drops order, pinned, needsReview, the secret flag and last-used args', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'c1'
      ? { ...c, order: 3, pinned: true, needsReview: ['ssh-partner-is-local'], hasSecretArg: true, lastCustomArgs: ['x'], defaultArgs: ['--a'], color: '#A6E3A1', icon: 'rocket' }
      : c))
    await mount()
    rightClick(chip('c1'))
    click(byTestId('menu-duplicate'))
    expect(store.addCommand).toHaveBeenCalledTimes(1)
    const added = store.addCommand.mock.calls[0][0] as Rec
    expect(added).toMatchObject({ id: 'test-id', label: 'Shell one copy', prompt: 'npm test', scope: 'config', configId: 'cfg', target: 'partner', defaultArgs: ['--a'], color: '#A6E3A1', icon: 'rocket' })
    for (const k of ['order', 'pinned', 'needsReview', 'hasSecretArg', 'lastCustomArgs']) expect(added, k).not.toHaveProperty(k)
    expect(menus()).toHaveLength(0)
  })

  it('Duplicate of a broadcast button keeps its option and its side (#819), and a button with no side gets none', async () => {
    const BROADCASTS = { prompt: 'review the diff', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }
    COMMANDS = [{ id: 'bl', label: 'Remote only', ...BROADCASTS, broadcastTo: 'remote' }, { id: 'ba', label: 'Everyone', ...BROADCASTS }]
    await mount()
    rightClick(chip('bl'))
    click(byTestId('menu-duplicate'))
    expect(store.addCommand.mock.calls.at(-1)![0]).toMatchObject({ label: 'Remote only copy', broadcast: true, broadcastTo: 'remote' })
    rightClick(chip('ba'))
    click(byTestId('menu-duplicate'))
    const all = store.addCommand.mock.calls.at(-1)![0] as Rec
    expect(all).toMatchObject({ label: 'Everyone copy', broadcast: true })
    expect(all).not.toHaveProperty('broadcastTo')
  })

  it('Pin to bar toggles the pin on that command', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-pin'))
    expect(store.togglePinned).toHaveBeenCalledWith('g1')
    expect(menus()).toHaveLength(0)
  })

  it('Delete asks first -- the card says All configs for a button that shows in all configs (the words the dialog and Settings use) -- and OK removes the command AND its keychain secret', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-delete'))
    const card = mustGet('confirm-delete')
    expect(byTestId('confirm-delete-title', card)?.textContent).toBe('Delete "Prompt one"?')
    expect(byTestId('confirm-delete-body', card)?.textContent).toBe('It shows in All configs: it disappears from every config.')
    expect(card.textContent).not.toMatch(/Global|Session/)
    expect(store.removeCommand).not.toHaveBeenCalled()
    click(byTestId('confirm-delete-ok'))
    expect(store.removeCommand).toHaveBeenCalledWith('g1')
    expect(credDelete).toHaveBeenCalledWith(commandSecretKey('g1'))
    expect(byTestId('confirm-delete')).toBeNull()
  })
})

describe('button menu submenus', () => {
  it('Show in: a button in All configs is ticked there (a press on it does nothing) and can go to This config only, which asks before narrowing', async () => {
    await mount()
    rightClick(chip('g1'))
    expect(hintOf(byTestId('menu-show-in'))).toBe('All configs')
    click(byTestId('menu-show-in'))
    const here = mustGet('menu-show-global')
    // R2: a press on either place opens the scope question: both end in the ellipsis.
    expect(here.textContent).toBe('All configs…')
    expect(here.getAttribute('aria-checked')).toBe('true')
    expect(isDisabled(here)).toBe(false)
    click(here)
    expect(menus(), 'where it shows already: nothing runs, the menu stays').toHaveLength(1)
    expect(byTestId('confirm-scope')).toBeNull()
    expect(byTestId('menu-show-session')?.textContent).toBe('This config only…')
    expect(byTestId('menu-show-session')?.getAttribute('aria-checked')).toBe('false')
    expect(isDisabled(byTestId('menu-show-session'))).toBe(false)
    expect(mustGet('command-menu').textContent).not.toContain('No saved config')
    click(byTestId('menu-show-session'))
    const card = mustGet('confirm-scope')
    expect(byTestId('confirm-scope-title', card)?.textContent).toBe('Keep "Prompt one" only in this config?')
    expect(store.moveCommand).not.toHaveBeenCalled()
    click(byTestId('confirm-scope-ok'))
    expect(store.moveCommand).toHaveBeenCalledWith('g1', null, 'config', 'cfg')
    expect(byTestId('confirm-scope')).toBeNull()
  })

  it('Move to section lists only THIS band\'s sections; picking one files the chip there; the current one is ticked, and a press on it does nothing', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-move-section'))
    expect(byTestId('menu-section-none')?.getAttribute('aria-checked')).toBe('true')   // g1 is unsectioned
    expect(isDisabled(byTestId('menu-section-none'))).toBe(false)
    click(byTestId('menu-section-none'))
    expect(store.setCommandSection).not.toHaveBeenCalled()
    expect(menus()).toHaveLength(1)
    expect(byTestId('menu-section-sg')).not.toBeNull()
    expect(byTestId('menu-section-sc')).toBeNull()                  // a Session-band section never shows for a Global chip
    click(byTestId('menu-section-sg'))
    expect(store.setCommandSection).toHaveBeenCalledWith('g1', 'sg')
    expect(menus()).toHaveLength(0)
    // g2 already lives in Tools: "No section" is the live choice, Tools is current.
    rightClick(chip('g2'))
    click(byTestId('menu-move-section'))
    expect(byTestId('menu-section-none')?.getAttribute('aria-checked')).toBe('false')
    expect(byTestId('menu-section-sg')?.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('menu-section-sg')?.textContent).toBe('Tools')
    // A press on the current section files nothing again, and the menu stays.
    expect(byTestId('menu-section-sg')?.hasAttribute('data-inert')).toBe(true)
    click(byTestId('menu-section-sg'))
    expect(store.setCommandSection).toHaveBeenCalledTimes(1)
    expect(menus()).toHaveLength(1)
    click(byTestId('menu-section-none'))
    expect(store.setCommandSection).toHaveBeenCalledWith('g2', undefined)
  })

  it('Icon and colour opens the quick picker; a glyph, the monogram and a swatch each update the command', async () => {
    await mount()
    rightClick(chip('g1'))
    click(byTestId('menu-icon-colour'))
    const picker = mustGet('icon-colour-picker')
    click(byTestId('icon-pick-rocket', picker))
    expect(store.updateCommand).toHaveBeenLastCalledWith('g1', { icon: 'rocket' })
    click(byTestId('icon-pick-monogram', picker))
    const [id, patch] = store.updateCommand.mock.calls.at(-1) as [string, Rec]
    expect(id).toBe('g1')
    expect('icon' in patch && patch.icon === undefined).toBe(true)
    click(picker.querySelector<HTMLElement>('[aria-label="Colour #A6E3A1"]'))
    expect(store.updateCommand).toHaveBeenLastCalledWith('g1', { color: '#A6E3A1' })
  })
})

describe('button menu Move ▸: one store call with the right neighbour named', () => {
  const moveVia = (id: string, item: 'menu-move-left' | 'menu-move-right' | 'menu-move-start' | 'menu-move-end') => {
    rightClick(chip(id))
    click(byTestId('menu-move'))
    click(byTestId(item))
    expect(menus()).toHaveLength(0)
  }

  it('Left puts the chip before its left neighbour; the first chip stays put', async () => {
    COMMANDS = [...LOOSE_TRIO, C1, C2]
    await mount()
    moveVia('g2', 'menu-move-left')
    expect(store.moveCommand).toHaveBeenCalledTimes(1)
    expect(store.moveCommand).toHaveBeenCalledWith('g2', 'g1', 'global', 'cfg')
    store.moveCommand.mockClear()
    moveVia('g1', 'menu-move-left')
    expect(store.moveCommand).not.toHaveBeenCalled()
  })

  it('Right puts the chip before the one AFTER its right neighbour, or last (null) when that is the end', async () => {
    COMMANDS = [...LOOSE_TRIO, C1, C2]
    await mount()
    moveVia('g1', 'menu-move-right')
    expect(store.moveCommand).toHaveBeenCalledWith('g1', 'g3', 'global', 'cfg')
    moveVia('g2', 'menu-move-right')
    expect(store.moveCommand).toHaveBeenLastCalledWith('g2', null, 'global', 'cfg')
  })

  it('To the start names the first chip; To the end names nothing (null)', async () => {
    COMMANDS = [...LOOSE_TRIO, C1, C2]
    await mount()
    moveVia('g3', 'menu-move-start')
    expect(store.moveCommand).toHaveBeenCalledWith('g3', 'g1', 'global', 'cfg')
    moveVia('g1', 'menu-move-end')
    expect(store.moveCommand).toHaveBeenLastCalledWith('g1', null, 'global', 'cfg')
  })

  it('a pinned chip is never the anchor: moving an unpinned chip right skips over the pinned run', async () => {
    // g3 pinned: the only right-hand neighbour of g1 that counts is g2, so g1 lands last.
    COMMANDS = [G1, { ...G2, sectionId: undefined }, { ...G3, pinned: true }, C1, C2]
    await mount()
    moveVia('g1', 'menu-move-right')
    expect(store.moveCommand).toHaveBeenCalledTimes(1)
    expect(store.moveCommand).toHaveBeenCalledWith('g1', null, 'global', 'cfg')
    // g2 pinned in the middle of four: g1 right lands before g4, not before the pinned g3-less slot.
    COMMANDS = [G1, { ...G2, sectionId: undefined, pinned: true }, G3, G4, C1, C2]
    store.moveCommand.mockClear()
    await remount()
    moveVia('g1', 'menu-move-right')
    expect(store.moveCommand).toHaveBeenCalledWith('g1', 'g4', 'global', 'cfg')
  })

  it('a Session chip moves inside the Session band with the config named', async () => {
    await mount()
    moveVia('c2', 'menu-move-left')
    expect(store.moveCommand).toHaveBeenCalledWith('c2', 'c1', 'config', 'cfg')
  })
})

describe('button menu keyboard', () => {
  it('opens with the first item focused, ArrowDown moves to the next, Escape closes and returns focus to the chip', async () => {
    await mount()
    const g2 = chip('g2')!
    // A right press focuses the chip first, as a browser's mousedown does.
    act(() => { g2.focus() })
    rightClick(g2)
    expect((document.activeElement as HTMLElement | null)?.dataset.testid).toBe('menu-run')
    key(document.activeElement, 'ArrowDown')
    expect((document.activeElement as HTMLElement | null)?.dataset.testid).toBe('menu-run-args') // g2 has args, so it is live
    key(document.activeElement, 'Escape')
    expect(menus()).toHaveLength(0)
    expect(document.activeElement).toBe(g2)
  })
})

describe('a session with no saved config', () => {
  it('Show in ▸ This config only and a section\'s Move ▸ To This config only… are refused, saying why', async () => {
    SESSIONS = [{ ...LOCAL_CLAUDE, configId: undefined }]
    await mount({ configId: undefined })
    rightClick(chip('g1'))
    click(byTestId('menu-show-in'))
    expect(isDisabled(byTestId('menu-show-session'))).toBe(true)
    expect(whyOf(byTestId('menu-show-session'))).toBe('No saved config')
    // Escape closes the layer, then the menu.
    key(document.activeElement, 'Escape')
    key(document.activeElement, 'Escape')
    expect(menus()).toHaveLength(0)
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-move'))
    expect(isDisabled(byTestId('menu-section-to-global'))).toBe(true)
    expect(whyOf(byTestId('menu-section-to-global'))).toBe('Already here')
    expect(isDisabled(byTestId('menu-section-to-session'))).toBe(true)
    expect(whyOf(byTestId('menu-section-to-session'))).toBe('No saved config')
    click(byTestId('menu-section-to-session'))
    expect(byTestId('confirm-section-band'), 'a refused item asks nothing').toBeNull()
  })
})

describe('right-click a section label: the section menu', () => {
  it('offers Rename, Colour, Collapse, Move, Add command, Delete section (red, keeps its N); collapse and delete call the store', async () => {
    await mount()
    rightClick(sectionLabel('sg'))
    expect(menus()).toHaveLength(1)
    const menu = mustGet('section-menu')
    expect(headerOf(menu)).toEqual({ title: 'Tools', sub: 'All configs · 1 button' })
    expect(byTestId('menu-section-rename')?.textContent).toBe('Rename…')
    expect(byTestId('menu-section-colour')?.textContent).toContain('Colour')
    expect(byTestId('menu-section-collapse')?.textContent).toBe('Collapse')
    expect(byTestId('menu-section-move')).not.toBeNull()
    expect(byTestId('menu-section-add')?.textContent).toBe('Add command…')
    expect(hintOf(byTestId('menu-section-delete'))).toBe('keeps its 1')
    expect(byTestId('menu-section-delete')?.hasAttribute('data-red')).toBe(true)
    click(byTestId('menu-section-collapse'))
    expect(bar.toggleSection).toHaveBeenCalledWith('sg')
    expect(menus()).toHaveLength(0)
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-add'))
    expect(byTestId('dialog-mock')?.getAttribute('data-scope')).toBe('global')
    expect(byTestId('dialog-mock')?.getAttribute('data-section')).toBe('sg')
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-delete'))
    expect(store.removeSection).toHaveBeenCalledWith('sg')
  })

  it('Rename… opens the name box pre-filled; Enter saves the new name WITH the section\'s colour; Escape saves nothing', async () => {
    await mount()
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-rename'))
    expect(menus()).toHaveLength(0)
    const input = mustGet('section-name-input') as HTMLInputElement
    expect(input.value).toBe('Tools')
    expect(input.closest('[role="dialog"]')?.getAttribute('aria-label')).toBe('Rename section')
    typeInto(input, 'Toolbox')
    key(input, 'Enter')
    expect(store.updateSection).toHaveBeenCalledTimes(1)
    expect(store.updateSection).toHaveBeenCalledWith('sg', { name: 'Toolbox', color: '#A6E3A1' })
    expect(byTestId('section-name-input')).toBeNull()
    // Escape: the box closes and nothing is written.
    store.updateSection.mockClear()
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-rename'))
    typeInto(byTestId('section-name-input'), 'Dropped')
    key(byTestId('section-name-input'), 'Escape')
    expect(byTestId('section-name-input')).toBeNull()
    expect(store.updateSection).not.toHaveBeenCalled()
  })

  it('Colour ▸: a swatch recolours the section; Default clears the colour', async () => {
    await mount()
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-colour'))
    const menu = mustGet('section-menu')
    click(menu.querySelector<HTMLElement>('[aria-label="Colour #F9E2AF"]'))
    expect(store.updateSection).toHaveBeenLastCalledWith('sg', { color: '#F9E2AF' })
    click(menu.querySelector<HTMLElement>('[aria-label="Default colour"]'))
    const [id, patch] = store.updateSection.mock.calls.at(-1) as [string, Rec]
    expect(id).toBe('sg')
    expect('color' in patch && patch.color === undefined).toBe(true)
  })

  it('a collapsed section\'s chip right-clicks to the same menu, now offering Expand', async () => {
    BAR_STATE = { ...freshBarState(), collapsedSectionIds: ['sg'] }
    await mount()
    expect(sectionLabel('sg')).not.toBeNull()
    rightClick(mustGet('command-section-collapsed'))
    expect(mustGet('section-menu')).not.toBeNull()
    expect(byTestId('menu-section-collapse')?.textContent).toBe('Expand')
  })

  it('Move ▸: a section in All configs is already there; To This config only… asks, naming the section and its count, then re-scopes it and moves every member', async () => {
    await mount()
    rightClick(sectionLabel('sg'))
    click(byTestId('menu-section-move'))
    expect(byTestId('menu-section-to-global')?.textContent).toBe('To All configs…')
    expect(isDisabled(byTestId('menu-section-to-global'))).toBe(true)
    expect(whyOf(byTestId('menu-section-to-global'))).toBe('Already here')
    expect(byTestId('menu-section-to-session')?.textContent).toBe('To This config only…')
    expect(isDisabled(byTestId('menu-section-to-session'))).toBe(false)
    click(byTestId('menu-section-to-session'))
    const card = mustGet('confirm-section-band')
    expect(byTestId('confirm-section-band-title', card)?.textContent).toBe('Move "Tools" and its 1 button to This config only?')
    expect(store.updateSection).not.toHaveBeenCalled()
    click(byTestId('confirm-section-band-ok'))
    expect(store.updateSection).toHaveBeenCalledWith('sg', { scope: 'config', configId: 'cfg' })
    expect(store.moveCommand).toHaveBeenCalledTimes(1)
    expect(store.moveCommand).toHaveBeenCalledWith('g2', null, 'config', 'cfg')
    expect(byTestId('confirm-section-band')).toBeNull()
  })
})

describe('right-click the bar background: the bar menu', () => {
  it('offers add command/section, hidden tools (none: refused, None hidden), Manage and Hide command bar; no choice of one row or two, no foot sentence (2.1.3-beta.38)', async () => {
    await mount()
    rightClick(mustGet('command-bar'))
    expect(menus()).toHaveLength(1)
    expect(mustGet('bar-menu')).not.toBeNull()
    expect(byTestId('bar-add-command')).not.toBeNull()
    expect(byTestId('bar-add-section')).not.toBeNull()
    expect(byTestId('bar-overflow-fold')).toBeNull()
    expect(byTestId('bar-overflow-wrap2')).toBeNull()
    expect(mustGet('bar-menu').textContent).not.toMatch(/one row|two rows/i)
    expect(isDisabled(byTestId('bar-show-hidden'))).toBe(true)
    expect(hintOf(byTestId('bar-show-hidden'))).toBeNull()
    expect(whyOf(byTestId('bar-show-hidden'))).toBe('None hidden')
    expect(byTestId('bar-hide')?.textContent).toBe('Hide command bar')
    expect(mustGet('bar-menu').textContent).not.toContain('comes back from')
    key(mustGet('bar-menu'), 'Escape')
    expect(menus()).toHaveLength(0)

    const settings = settingsOpens()
    rightClick(mustGet('command-bar'))
    click(byTestId('bar-manage'))
    settings.stop()
    expect(settings.opened).toEqual(['commands'])

    rightClick(mustGet('command-bar'))
    click(byTestId('bar-hide'))
    expect(bar.setBarCollapsed).toHaveBeenCalledWith(true)

    rightClick(mustGet('command-bar'))
    click(byTestId('bar-add-command'))
    expect(byTestId('dialog-mock')?.getAttribute('data-scope')).toBe('config') // a config is active
  })

  it('Add section… creates the section in the Session band when a config is active, and in Global on a session with none', async () => {
    await mount()
    rightClick(mustGet('command-bar'))
    click(byTestId('bar-add-section'))
    expect(menus()).toHaveLength(0)
    typeInto(byTestId('section-name-input'), 'Ops')
    key(byTestId('section-name-input'), 'Enter')
    expect(store.addSection).toHaveBeenCalledTimes(1)
    expect(store.addSection).toHaveBeenCalledWith(expect.objectContaining({ id: 'test-id', name: 'Ops', scope: 'config', configId: 'cfg' }))
    expect(byTestId('section-name-input')).toBeNull()

    SESSIONS = [{ ...LOCAL_CLAUDE, configId: undefined }]
    store.addSection.mockClear()
    await remount({ configId: undefined })
    rightClick(mustGet('command-bar'))
    click(byTestId('bar-add-section'))
    typeInto(byTestId('section-name-input'), 'Ops')
    key(byTestId('section-name-input'), 'Enter')
    expect(store.addSection).toHaveBeenCalledTimes(1)
    expect(store.addSection).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ops', scope: 'global', configId: undefined }))
  })

  it('with a Core tool hidden, Show hidden tools lists it and Show <tool> restores it the way it was hidden', async () => {
    BAR_STATE = { ...freshBarState(), hiddenCoreTools: { everywhere: ['logs'], bySession: {} } }
    await mount()
    expect(byTestId('core-tool-logs')).toBeNull()
    rightClick(mustGet('command-bar'))
    expect(isDisabled(byTestId('bar-show-hidden'))).toBe(false)
    expect(hintOf(byTestId('bar-show-hidden'))).toBe('1')
    click(byTestId('bar-show-hidden'))
    click(byTestId('bar-show-logs'))
    expect(bar.showCoreTool).toHaveBeenCalledWith('logs', 'everywhere', 's-1')

    BAR_STATE = { ...freshBarState(), hiddenCoreTools: { everywhere: [], bySession: { 's-1': ['logs'] } } }
    await remount()
    rightClick(mustGet('command-bar'))
    click(byTestId('bar-show-hidden'))
    click(byTestId('bar-show-logs'))
    expect(bar.showCoreTool).toHaveBeenLastCalledWith('logs', 'session', 's-1')
  })
})

describe('right-click a band: the band menu', () => {
  it('is headed by where the band shows (the dialog\'s words, the config\'s name as data, no phrase) and offers Add command… / Add section…', async () => {
    await mount()
    rightClick(mustGet('command-band-global'))
    expect(menus()).toHaveLength(1)
    expect(headerOf(mustGet('band-menu'))).toEqual({ title: 'All configs', sub: '' })
    expect(byTestId('band-add-command')?.textContent).toBe('Add command…')
    expect(byTestId('band-add-section')?.textContent).toBe('Add section…')
    click(byTestId('band-add-command'))
    expect(byTestId('dialog-mock')?.getAttribute('data-scope')).toBe('global')
    rightClick(mustGet('command-band-config'))
    expect(headerOf(mustGet('band-menu')).title).toBe('This config only')
    click(byTestId('band-add-command'))
    expect(byTestId('dialog-mock')?.getAttribute('data-scope')).toBe('config')
  })

  it('a band is not a thing you rename, move or delete: no such item in its menu', async () => {
    await mount()
    rightClick(mustGet('command-band-global'))
    const labels = menuItemsOf(mustGet('band-menu')).map((b) => b.textContent ?? '')
    expect(labels.length).toBeGreaterThan(0)
    for (const l of labels) expect(l, l).not.toMatch(/^(Rename|Move|Delete)/)
  })

  it('Add section… on the Global band creates a GLOBAL section (D9: a section belongs to the band it was created in)', async () => {
    await mount()
    rightClick(mustGet('command-band-global'))
    click(byTestId('band-add-section'))
    expect(menus()).toHaveLength(0)
    const input = mustGet('section-name-input')
    expect(input.closest('[role="dialog"]')?.getAttribute('aria-label')).toBe('New section')
    typeInto(input, 'Ops')
    key(input, 'Enter')
    expect(store.addSection).toHaveBeenCalledTimes(1)
    expect(store.addSection).toHaveBeenCalledWith(expect.objectContaining({ id: 'test-id', name: 'Ops', scope: 'global', configId: undefined }))
    expect(byTestId('section-name-input')).toBeNull()
  })

  it('Add section… on the Session band creates a section of THIS config, carrying the colour picked in the box', async () => {
    await mount()
    rightClick(mustGet('command-band-config'))
    click(byTestId('band-add-section'))
    const input = mustGet('section-name-input')
    click(input.closest('[role="dialog"]')!.querySelector<HTMLElement>('[title="#F9E2AF"]'))
    typeInto(input, 'Deploy')
    key(input, 'Enter')
    expect(store.addSection).toHaveBeenCalledTimes(1)
    expect(store.addSection).toHaveBeenCalledWith(expect.objectContaining({ id: 'test-id', name: 'Deploy', color: '#F9E2AF', scope: 'config', configId: 'cfg' }))
  })

  it('an empty name is not a section: Enter on a blank box writes nothing', async () => {
    await mount()
    rightClick(mustGet('command-band-global'))
    click(byTestId('band-add-section'))
    typeInto(byTestId('section-name-input'), '   ')
    key(byTestId('section-name-input'), 'Enter')
    expect(store.addSection).not.toHaveBeenCalled()
    expect(byTestId('section-name-input')).not.toBeNull()
  })

  it.todo('Collapse band -- not offered by the band menu yet (D9 optional); add the item and its store call when it is wired')
})

describe('the Add caret: the add menu', () => {
  it('offers command, section, note and manage; "Review N commands…" appears only while a visible command needs review', async () => {
    await mount()
    click(mustGet('command-add-caret'))
    expect(menus()).toHaveLength(1)
    expect(mustGet('add-menu')).not.toBeNull()
    for (const id of ['add-command', 'add-section', 'add-note', 'add-manage']) expect(byTestId(id), id).not.toBeNull()
    expect(byTestId('add-review')).toBeNull()
    // Add note… opens the note dialog for a NEW note (the Notes tool in Core, D10).
    click(byTestId('add-note'))
    expect(byTestId('note-dialog')).not.toBeNull()
    expect(byTestId('note-dialog')!.textContent).toContain('New note')
    key(byTestId('note-dialog'), 'Escape')
    expect(byTestId('note-dialog')).toBeNull()

    COMMANDS = ALL.map((c) => (c.id === 'g1' ? { ...c, needsReview: ['section-dissolved'] } : c))
    await remount()
    click(mustGet('command-add-caret'))
    expect(byTestId('add-review')?.textContent).toBe('Review 1 command…')
    click(byTestId('add-review'))
    expect(byTestId('dialog-mock')?.getAttribute('data-initial')).toBe('g1')

    COMMANDS = ALL.map((c) => (c.id === 'g1' || c.id === 'c1' ? { ...c, needsReview: ['section-dissolved'] } : c))
    await remount()
    click(mustGet('command-add-caret'))
    expect(byTestId('add-review')?.textContent).toBe('Review 2 commands…')
  })

  it('the caret says it opens a menu and whether it is open (aria-expanded), as the Partner and Snap triggers do', async () => {
    await mount()
    const caret = mustGet('command-add-caret')
    expect(caret.getAttribute('aria-haspopup')).toBe('menu')
    expect(caret.getAttribute('aria-expanded')).toBe('false')
    click(caret)
    expect(menus()).toHaveLength(1)
    expect(mustGet('command-add-caret').getAttribute('aria-expanded')).toBe('true')
    click(byTestId('add-manage'))
    expect(menus()).toHaveLength(0)
    expect(mustGet('command-add-caret').getAttribute('aria-expanded')).toBe('false')
  })

  it('Add section… from the caret creates it in the Session band while a config is active', async () => {
    await mount()
    click(mustGet('command-add-caret'))
    click(byTestId('add-section'))
    expect(menus()).toHaveLength(0)
    typeInto(byTestId('section-name-input'), 'Ops')
    key(byTestId('section-name-input'), 'Enter')
    expect(store.addSection).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ops', scope: 'config', configId: 'cfg' }))
  })
})

describe('right-click a Core tool: the core tool menu', () => {
  it('Logs: its name alone heads it (no phrase under it); Hide this tool ▸ In this session / Everywhere; no foot sentence', async () => {
    await mount()
    rightClick(mustGet('core-tool-logs'))
    expect(menus()).toHaveLength(1)
    const menu = mustGet('core-tool-menu')
    expect(headerOf(menu)).toEqual({ title: 'Transcripts', sub: '' })
    click(byTestId('menu-hide-tool'))
    expect(byTestId('menu-hide-session')?.textContent).toBe('In this session')
    expect(byTestId('menu-hide-everywhere')?.textContent).toBe('Everywhere')
    expect(menu.textContent).not.toContain('Hidden tools come back')
    // The Move fold was never wired: it is gone.
    expect(byTestId('menu-move-tool')).toBeNull()
  })

  it('Partner: the first item opens the Partner terminal (or goes back to the agent, by name, when it is open) and calls onTogglePartner', async () => {
    const toggle = vi.fn()
    await mount({ onTogglePartner: toggle, isPartnerActive: false })
    rightClick(mustGet('core-tool-partner'))
    const menu = mustGet('core-tool-menu')
    expect(headerOf(menu).title).toBe('Partner')
    const first = menuItemsOf(menu)[0]
    expect(first?.dataset.testid).toBe('menu-partner-toggle')
    expect(first?.textContent).toBe('Partner terminal')
    expect(headerOf(menu).sub).toBe('')
    click(first)
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(menus()).toHaveLength(0)

    await remount({ onTogglePartner: toggle, isPartnerActive: true })
    rightClick(mustGet('core-tool-partner'))
    expect(menuItemsOf(mustGet('core-tool-menu'))[0]?.textContent).toBe('Back to Claude')
  })

  it('Snap: "Screenshot settings…" asks the app to open Settings on the Commands tab', async () => {
    await mount()
    rightClick(mustGet('core-tool-snap'))
    const menu = mustGet('core-tool-menu')
    expect(headerOf(menu).title).toBe('Snap')
    const item = byTestId('menu-snap-settings')
    expect(item?.textContent).toBe('Screenshot settings…')
    const settings = settingsOpens()
    click(item)
    settings.stop()
    expect(settings.opened).toEqual(['commands'])
    expect(menus()).toHaveLength(0)
  })

  it('Notes: "Add note…" opens the note dialog for a new note; "Open notes" opens the notes list', async () => {
    await mount()
    rightClick(mustGet('core-tool-notes'))
    expect(headerOf(mustGet('core-tool-menu')).title).toBe('Notes')
    click(byTestId('menu-notes-add'))
    expect(menus()).toHaveLength(0)
    expect(byTestId('note-dialog')).not.toBeNull()
    expect(byTestId('note-dialog')!.textContent).toContain('New note')
    key(byTestId('note-dialog'), 'Escape')
    expect(byTestId('note-dialog')).toBeNull()

    rightClick(mustGet('core-tool-notes'))
    click(byTestId('menu-notes-open'))
    await flush()
    expect(menus()).toHaveLength(0)
    expect(byTestId('notes-popover')).not.toBeNull()
  })

  it('Canvas: no dismiss item while the queue is empty — right-click offers only Hide', async () => {
    await mount()
    rightClick(mustGet('core-tool-canvas'))
    expect(headerOf(mustGet('core-tool-menu')).title).toBe('Canvas')
    expect(byTestId('menu-canvas-dismiss-all')).toBeNull()
  })

  it('Canvas: the menu SHOWS what is waiting and never sweeps it — the dismiss-all is gone (W6)', async () => {
    // The sweep that used to live here cleared rounds from a menu, with none of
    // the notes on screen and no statement of what it was closing. It is the
    // bulk gesture that let "settled" mean whatever the last sweep touched, and
    // it has no replacement HERE: what waits on the user is now a decision in
    // the pane, and the only bulk exit is Mark complete, which names each
    // closure before the user commits.
    SESSIONS = [LOCAL_CLAUDE]
    const { useCanvasTotalsStore } = await import('../../../src/renderer/stores/canvasTotalsStore')
    const seed = { loaded: true, canvases: 1, openReviews: 0, withOpenReviews: 0, unknown: 0, onActive: 0, queue: 3, queueOnActive: 1, queueRows: [] }
    await mount()
    act(() => { useCanvasTotalsStore.setState({ bySessionId: { 's-1': seed } }) })
    try {
      rightClick(mustGet('core-tool-canvas'))
      expect(byTestId('menu-canvas-dismiss-all')).toBeNull()
      expect(byTestId('menu-canvas-show-queue')?.querySelector('.svc-mi-l')?.textContent).toBe('Show waiting')
      expect(hintOf(byTestId('menu-canvas-show-queue'))).toBe('3')

      // "Show waiting" reaches the button's popover by event.
      const heard: unknown[] = []
      const onShow = (e: Event) => heard.push((e as CustomEvent).detail)
      window.addEventListener('ccc:canvasShowQueue', onShow)
      click(byTestId('menu-canvas-show-queue'))
      window.removeEventListener('ccc:canvasShowQueue', onShow)
      expect(heard).toEqual([{ sessionId: 's-1' }])
      expect(menus()).toHaveLength(0)
      expect(byTestId('confirm-canvas-dismiss')).toBeNull()
      expect(canvasDismissAll).not.toHaveBeenCalled()
    } finally {
      act(() => { useCanvasTotalsStore.setState({ bySessionId: {} }) })
    }
  })

  it.todo('Move left/right on a Core tool -- not wired (D9 optional): CoreToolMenu draws the item only when the bar passes onMove')
})

/**
 * Dismissal is MOUSEDOWN on the backdrop, never click (the house rule behind
 * TerminalContextMenu: Ctrl+C in the terminal fires click events on backdrops,
 * so a click-to-close surface vanishes under the user's hands). A synthetic
 * click on the backdrop must leave the surface open; a mousedown inside it
 * must too; only a mousedown on the backdrop closes it. Copilot review on
 * PR #386 caught the click handlers.
 */
describe('dismissal: a backdrop mousedown closes, a click never does (house rule)', () => {
  const mousedown = (el: Element | null) => {
    if (!el) throw new Error('nothing to mousedown')
    act(() => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
  }
  /** The rest of a press that closed a menu, as a window sends it: its
   *  release (button `button`), then the wait the part takes before the
   *  press is over and the page hears presses again. */
  const release = async (el: Element, button = 0) => {
    act(() => { el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button })) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }

  it('a chip menu (the one menu part, no backdrop): a click alone keeps it (Ctrl+C in a terminal fires clicks); a mousedown inside keeps it; a mousedown away closes it and reaches nothing under it', async () => {
    await mount()
    rightClick(chip('g1'))
    const menu = mustGet('command-menu')
    expect(byTestId('command-bar-menu-backdrop')).toBeNull()
    click(mustGet('command-bar'))
    expect(menus(), 'still open after a click with no press').toHaveLength(1)
    mousedown(menuItemsOf(menu)[0])
    expect(menus(), 'still open after a mousedown inside').toHaveLength(1)
    const under = vi.fn()
    const bar = mustGet('command-bar')
    bar.addEventListener('mousedown', under)
    mousedown(bar)
    bar.removeEventListener('mousedown', under)
    expect(menus()).toHaveLength(0)
    expect(under, 'the press that closed it reached nothing under it').not.toHaveBeenCalled()
    await release(bar)
  })

  it('a chip menu: a right press away closes it, and its context menu reaches nothing: the bar menu does not open, nothing is typed (the terminal would paste)', async () => {
    await mount()
    rightClick(chip('g1'))
    expect(menus()).toHaveLength(1)
    const bar = mustGet('command-bar')
    act(() => { bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 })) })
    expect(menus(), 'closed by the right press').toHaveLength(0)
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })
    act(() => { bar.dispatchEvent(ev) })
    expect(ev.defaultPrevented, 'the contextmenu is swallowed').toBe(true)
    expect(menus(), 'the bar menu did NOT open on top').toHaveLength(0)
    expect(ptyWrite).not.toHaveBeenCalled()
    await release(bar, 2)
  })

  it('a chip menu: a context menu away with no press (the menu key) is an inert dismiss too', async () => {
    await mount()
    rightClick(chip('g1'))
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })
    act(() => { mustGet('command-bar').dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(menus(), 'closed, and nothing opened on top').toHaveLength(0)
  })

  it('the arguments popover: typed input survives a click on the backdrop; a mousedown on it closes', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'c1' ? { ...c, defaultArgs: ['--watch'] } : c))
    await mount()
    rightClick(chip('c1'))
    click(byTestId('menu-run-args'))
    const popover = () => container.querySelector<HTMLElement>('[role="dialog"][aria-label="Shell one — arguments"]')
    expect(popover(), 'args popover open').not.toBeNull()
    const backdrop = mustGet('command-args-backdrop')
    expect(backdrop.onclick).toBeNull()
    const input = popover()!.querySelector<HTMLInputElement>('input[type="text"]')
    typeInto(input, '--verbose')
    click(backdrop)
    expect(popover(), 'still open after a click on the backdrop').not.toBeNull()
    expect(popover()!.querySelector<HTMLInputElement>('input[type="text"]')!.value, 'typed input kept').toBe('--verbose')
    mousedown(input)
    expect(popover(), 'still open after a mousedown inside').not.toBeNull()
    mousedown(backdrop)
    expect(popover()).toBeNull()
    expect(ptyWrite).not.toHaveBeenCalled()
  })

  it('the Notes popover, at bar level: a contextmenu on its backdrop is swallowed -- no core-tool or bar menu opens on top', async () => {
    await mount()
    rightClick(mustGet('core-tool-notes'))
    click(byTestId('menu-notes-open'))
    await flush()
    expect(menus()).toHaveLength(0)
    const backdrop = mustGet('notes-popover-backdrop')
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })
    act(() => { backdrop.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(byTestId('notes-popover'), 'popover closed').toBeNull()
    expect(menus(), 'no menu opened on top').toHaveLength(0)
  })

  it('macOS: Ctrl + left press away is the context-menu gesture: it closes the menu, and the context menu that follows reaches nothing', async () => {
    const w = window as unknown as { electronPlatform?: string }
    const before = w.electronPlatform
    w.electronPlatform = 'darwin'
    try {
      await mount()
      rightClick(chip('g1'))
      const bar = mustGet('command-bar')
      act(() => { bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })) })
      expect(menus(), 'closed by the press').toHaveLength(0)
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      act(() => { bar.dispatchEvent(ev) })
      expect(ev.defaultPrevented, 'its context menu is swallowed').toBe(true)
      expect(menus(), 'the bar menu did NOT open').toHaveLength(0)
      await release(bar)
      // and on Windows the same Ctrl+mousedown is a plain dismiss
      w.electronPlatform = 'win32'
      rightClick(chip('g1'))
      expect(menus()).toHaveLength(1)
      act(() => { mustGet('command-bar').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })) })
      expect(menus(), 'Windows: Ctrl+mousedown dismisses').toHaveLength(0)
      await release(mustGet('command-bar'))
    } finally { w.electronPlatform = before }
  })

  it('the arguments popover: a right-click INSIDE it is swallowed and keeps the popover (typed input survives)', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'c1' ? { ...c, defaultArgs: ['--watch'] } : c))
    await mount()
    rightClick(chip('c1'))
    click(byTestId('menu-run-args'))
    const popover = () => container.querySelector<HTMLElement>('[role="dialog"][aria-label="Shell one — arguments"]')
    const input = popover()!.querySelector<HTMLInputElement>('input[type="text"]')
    typeInto(input, '--verbose')
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    act(() => { input!.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(popover(), 'still open').not.toBeNull()
    expect(popover()!.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('--verbose')
    expect(menus(), 'no menu opened').toHaveLength(0)
  })

  it('the arguments popover: right-click away is an inert dismiss too', async () => {
    COMMANDS = ALL.map((c) => (c.id === 'c1' ? { ...c, defaultArgs: ['--watch'] } : c))
    await mount()
    rightClick(chip('c1'))
    click(byTestId('menu-run-args'))
    const popover = () => container.querySelector<HTMLElement>('[role="dialog"][aria-label="Shell one — arguments"]')
    const backdrop = mustGet('command-args-backdrop')
    act(() => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 })) })
    expect(popover(), 'still open after a button-2 mousedown').not.toBeNull()
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    act(() => { backdrop.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(popover()).toBeNull()
    expect(menus(), 'no bar menu opened on top').toHaveLength(0)
  })
})
