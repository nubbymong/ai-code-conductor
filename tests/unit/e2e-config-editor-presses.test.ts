/**
 * 2.1.3-beta.43: every press of the config editor's e2e helper
 * (tests/e2e/helpers/config-editor.ts) goes through clickOrRead, each with its
 * effect asserted.
 *
 * A Windows runner can leave a mouse input unanswered for the whole window,
 * not for one press: in CI run 51489055860 four presses in a row got no
 * answer. So each press is read and made through the DOM, and a press that
 * does nothing still fails the test, named.
 *
 * The page and Playwright's expect are stand-ins: no app, no browser, no file
 * written, no process started.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Page } from '@playwright/test'
import { domClick, readClickPage } from '../e2e/helpers/launch-stall'
import { createLocalTerminalConfig, openEditorMore, openNewConfigEditor, saveEditor } from '../e2e/helpers/config-editor'
import { CAPTURED } from './fixtures/playwright-click-errors'

// The helper's own expect, over the stand-in locators below: what a press's effect asks of them.
vi.mock('@playwright/test', () => {
  interface Seen { getAttribute(name: string): Promise<string | null>; property(name: string): unknown; count(): number; text(): string }
  const fail = (message: string | undefined, what: string): never => { throw new Error(`${message ? `${message}: ` : ''}${what}`) }
  return {
    expect: (target: Seen, message?: string) => ({
      toHaveAttribute: async (name: string, value: string) => { const got = await target.getAttribute(name); if (got !== value) fail(message, `${name} is ${got}, not ${value}`) },
      toHaveJSProperty: async (name: string, value: unknown) => { const got = target.property(name); if (got !== value) fail(message, `${name} is ${String(got)}, not ${String(value)}`) },
      toHaveCount: async (n: number) => { if (target.count() !== n) fail(message, `count is ${target.count()}, not ${n}`) },
      toBeVisible: async () => { if (target.count() === 0) fail(message, 'not visible') },
      toHaveText: async (value: string) => { if (target.text() !== value) fail(message, `text is ${target.text()}, not ${value}`) },
    }),
  }
})

/** The app as the helper sees it. `dead`: the presses whose DOM click does nothing. */
function fakeApp(start: { editorOpen?: boolean; more?: boolean } = {}, dead: ReadonlySet<string> = new Set()) {
  const state = { saved: false, menu: false, editor: start.editorOpen ?? false, tab: 'claude', more: start.more ?? false, group: false }
  /** Each press that reached the DOM, in order. */
  const pressed: string[] = []
  const presses: Record<string, () => void> = {
    '[data-testid="config-editor-cancel"]': () => { state.editor = false },
    '[data-testid="panel-tab-saved"]': () => { state.saved = true },
    '[data-testid="new-button"]': () => { state.menu = true },
    '[data-testid="new-menu-config"]': () => { state.editor = true },
    '[data-testid="config-editor-tab-terminal"]': () => { state.tab = 'terminal' },
    '[data-testid="config-editor-more"]': () => { state.more = true },
    '[data-ux-id="group-startup"] summary': () => { state.group = true },
    '[data-testid="config-editor-submit"]': () => { state.editor = false },
  }
  const shown = (selector: string): boolean => {
    if (selector === '[data-testid="new-menu-config"]') return state.menu
    if (selector.startsWith('[data-testid="config-editor')) return state.editor
    return true
  }
  const attribute = (selector: string, name: string): string | null => {
    if (selector === '[data-testid="panel-tab-saved"]' && name === 'aria-selected') return String(state.saved)
    if (selector === '[data-testid="config-editor-tab-terminal"]' && name === 'aria-checked') return String(state.tab === 'terminal')
    if (selector === '[data-testid="config-editor-more"]' && name === 'aria-expanded') return String(state.more)
    return null
  }
  const stall = () => Object.assign(new Error(CAPTURED.stallAtInput.message), { name: CAPTURED.stallAtInput.name })
  const locator = (selector: string) => ({
    // The window takes no input: every mouse click is sent and never answered.
    click: async () => { throw stall() },
    evaluate: async (fn: (el: unknown) => unknown) => {
      if (fn !== (domClick as unknown)) return fn({ open: state.group })
      pressed.push(selector)
      if (!dead.has(selector)) presses[selector]?.()
      return 'clicked'
    },
    page: () => ({ evaluate: async (fn: unknown) => (fn === readClickPage ? { visibility: 'visible', hasFocus: true, dialogs: [] } : { frames: 60, ms: 1000 }) }),
    isVisible: async () => shown(selector),
    getAttribute: async (name: string) => attribute(selector, name),
    property: (name: string) => (selector === '[data-ux-id="group-startup"]' && name === 'open' ? state.group : undefined),
    count: () => (shown(selector) ? 1 : 0),
    text: () => (selector === '[data-testid="config-editor-title"]' ? 'New config' : ''),
    fill: async () => {},
    locator: (inner: string): unknown => locator(`${selector} ${inner}`),
  })
  return { page: { locator } as unknown as Page, state, pressed }
}

const RECIPE = { label: 'Shell', folder: 'work', command: 'echo ready' }
const EVERY_PRESS = [
  '[data-testid="panel-tab-saved"]',
  '[data-testid="new-button"]',
  '[data-testid="new-menu-config"]',
  '[data-testid="config-editor-tab-terminal"]',
  '[data-testid="config-editor-more"]',
  '[data-ux-id="group-startup"] summary',
  '[data-testid="config-editor-submit"]',
]

let lines: string[] = []
beforeEach(() => {
  lines = []
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)) })
})
afterEach(() => { vi.restoreAllMocks() })

describe('the config editor helper on a window that takes no click', () => {
  it('makes every press of the terminal recipe through the DOM, each read on one line', async () => {
    const app = fakeApp()
    await createLocalTerminalConfig(app.page, RECIPE)
    expect(app.pressed).toEqual(EVERY_PRESS)
    expect(app.state).toMatchObject({ editor: false, tab: 'terminal', more: true, group: true })
    expect(lines).toHaveLength(EVERY_PRESS.length)
    for (const line of lines) expect(line).toContain('[click-stall] config editor: ')
  })

  it('cancels an editor left open through the DOM too', async () => {
    const app = fakeApp({ editorOpen: true })
    await openNewConfigEditor(app.page)
    expect(app.pressed[0]).toBe('[data-testid="config-editor-cancel"]')
    expect(app.state.editor).toBe(true)
  })

  it('presses More only while it is shut', async () => {
    const app = fakeApp({ editorOpen: true, more: true })
    await openEditorMore(app.page)
    expect(app.pressed).toEqual([])
  })

  it('saves through the DOM, and the editor is gone', async () => {
    const app = fakeApp({ editorOpen: true })
    await saveEditor(app.page)
    expect(app.pressed).toEqual(['[data-testid="config-editor-submit"]'])
    expect(app.state.editor).toBe(false)
  })

  it.each([
    ['the Terminal tab', '[data-testid="config-editor-tab-terminal"]', 'config editor: the terminal tab'],
    ['More', '[data-testid="config-editor-more"]', 'config editor: More'],
    ['a group', '[data-ux-id="group-startup"] summary', 'config editor: the startup group'],
    ['Save', '[data-testid="config-editor-submit"]', 'config editor: Save'],
  ])('fails, naming the press, when the DOM click of %s does nothing', async (_name, selector, label) => {
    const app = fakeApp({}, new Set([selector]))
    await expect(createLocalTerminalConfig(app.page, RECIPE)).rejects.toThrow(`clickOrRead ${label}: the click did not answer in 10000 ms (stopped at: performing click action), the DOM click ran, and its effect did not follow`)
    // It stops there: no later press is made.
    expect(app.pressed[app.pressed.length - 1]).toBe(selector)
  })
})
