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
 * 2.1.3-beta.44: typing goes the same input path. In CI run 51881207372 every
 * press of one start got no answer, and then the fill of the Folder row ran out
 * its own limit. So a fill that is not answered is read and made through the
 * DOM too, and so are the presses of the Codex helper's openSession.
 *
 * The page and Playwright's expect are stand-ins: no app, no browser, no file
 * written, no process started.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Page } from '@playwright/test'
import { domClick, domFill, readClickPage } from '../e2e/helpers/launch-stall'
import { createLocalTerminalConfig, openEditorMore, openNewConfigEditor, saveEditor } from '../e2e/helpers/config-editor'
import { openSession } from '../e2e/helpers/codex-mode'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CAPTURED } from './fixtures/playwright-click-errors'

// The helper's own expect, over the stand-in locators below: what a press's effect asks of them.
vi.mock('@playwright/test', () => {
  interface Seen { getAttribute(name: string): Promise<string | null>; property(name: string): unknown; count(): number; text(): string; value(): string }
  const fail = (message: string | undefined, what: string): never => { throw new Error(`${message ? `${message}: ` : ''}${what}`) }
  return {
    expect: (target: Seen, message?: string) => ({
      toHaveAttribute: async (name: string, value: string) => { const got = await target.getAttribute(name); if (got !== value) fail(message, `${name} is ${got}, not ${value}`) },
      toHaveJSProperty: async (name: string, value: unknown) => { const got = target.property(name); if (got !== value) fail(message, `${name} is ${String(got)}, not ${String(value)}`) },
      toHaveCount: async (n: number) => { if (target.count() !== n) fail(message, `count is ${target.count()}, not ${n}`) },
      toBeVisible: async () => { if (target.count() === 0) fail(message, 'not visible') },
      toHaveText: async (value: string) => { if (target.text() !== value) fail(message, `text is ${target.text()}, not ${value}`) },
      toHaveValue: async (value: string) => { if (target.value() !== value) fail(message, `value is ${target.value()}, not ${value}`) },
    }),
    _electron: {},
  }
})

/** A fill whose text was sent and never answered, as CI run 51881207372 gave it: the call log ends at Playwright's own check. */
const FILL_STALL = [
  'locator.fill: Timeout 10000ms exceeded.', 'Call log:', "  - waiting for locator('#config-editor-folder')", '    - locator resolved to <input/>',
  '    - fill("work")', '  - attempting fill action', '    - waiting for element to be visible, enabled and editable', '',
].join('\n')
const FILL_WAITS = [FILL_STALL.trimEnd(), '    - element is not enabled', '  - retrying fill action', ''].join('\n')

/** The app as the helper sees it. `dead`: the presses and fills whose DOM form does nothing. `deaf`: no fill is answered either. */
function fakeApp(start: { editorOpen?: boolean; more?: boolean; deaf?: boolean; fillError?: string } = {}, dead: ReadonlySet<string> = new Set()) {
  const state = { saved: false, menu: false, editor: start.editorOpen ?? false, tab: 'claude', more: start.more ?? false, group: false, running: false, active: false }
  /** Each press that reached the DOM, in order. */
  const pressed: string[] = []
  /** Each value set through the DOM, in order. */
  const filled: Array<[string, string]> = []
  const values: Record<string, string> = {}
  const presses: Record<string, () => void> = {
    '[data-testid="config-editor-cancel"]': () => { state.editor = false },
    '[data-testid="panel-tab-saved"]': () => { state.saved = true },
    '[data-testid="new-button"]': () => { state.menu = true },
    '[data-testid="new-menu-config"]': () => { state.editor = true },
    '[data-testid="config-editor-tab-terminal"]': () => { state.tab = 'terminal' },
    '[data-testid="config-editor-more"]': () => { state.more = true },
    '[data-ux-id="group-startup"] summary': () => { state.group = true },
    '[data-testid="config-editor-submit"]': () => { state.editor = false },
    '[data-testid="panel-tab-running"]': () => { state.running = true },
    '.session-card filtered': () => { state.active = true },
  }
  const shown = (selector: string): boolean => {
    if (selector === '[data-testid="new-menu-config"]') return state.menu
    if (selector.startsWith('[data-testid="config-editor')) return state.editor
    if (selector === '[data-terminal-active]') return state.active
    return true
  }
  const attribute = (selector: string, name: string): string | null => {
    if (selector === '[data-testid="panel-tab-saved"]' && name === 'aria-selected') return String(state.saved)
    if (selector === '[data-testid="panel-tab-running"]' && name === 'aria-selected') return String(state.running)
    if (selector === '[data-testid="config-editor-tab-terminal"]' && name === 'aria-checked') return String(state.tab === 'terminal')
    if (selector === '[data-testid="config-editor-more"]' && name === 'aria-expanded') return String(state.more)
    return null
  }
  const stall = () => Object.assign(new Error(CAPTURED.stallAtInput.message), { name: CAPTURED.stallAtInput.name })
  const locator = (selector: string): Record<string, unknown> => ({
    // The window takes no input: every mouse click is sent and never answered.
    click: async () => { throw stall() },
    evaluate: async (fn: (el: unknown) => unknown, arg?: unknown) => {
      if (typeof arg === 'string') {
        filled.push([selector, arg])
        if (!dead.has(selector)) values[selector] = arg
        return 'set'
      }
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
    fill: async (value: string) => {
      if (start.fillError) throw Object.assign(new Error(start.fillError), { name: 'TimeoutError' })
      if (start.deaf) throw Object.assign(new Error(FILL_STALL), { name: 'TimeoutError' })
      values[selector] = value
    },
    value: () => values[selector] ?? '',
    filter: () => locator(`${selector} filtered`),
    first: () => locator(selector),
    locator: (inner: string): unknown => locator(`${selector} ${inner}`),
  })
  return { page: { locator } as unknown as Page, state, pressed, filled }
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

const FIELDS: Array<[string, string]> = [
  ['#config-editor-folder', 'work'],
  ['[data-testid="terminal-command"]', 'echo ready'],
  ['[data-testid="config-editor-name"]', 'Shell'],
]

describe('the config editor helper on a window that takes no typing either', () => {
  it('sets the folder, the command and the name through the DOM, each read on one line', async () => {
    const app = fakeApp({ deaf: true })
    await createLocalTerminalConfig(app.page, RECIPE)
    expect(app.filled).toEqual(FIELDS)
    expect(app.state.editor).toBe(false)
    const said = lines.filter((l) => l.includes('[fill-stall] config editor: '))
    expect(said).toHaveLength(FIELDS.length)
    for (const line of said) expect(line).toContain('setting the value through the DOM')
    for (const line of said) expect(line, 'what was typed is never in the line').not.toContain('echo ready')
  })

  it('types as a user does while the window answers: nothing is set through the DOM', async () => {
    const app = fakeApp()
    await createLocalTerminalConfig(app.page, RECIPE)
    expect(app.filled).toEqual([])
    expect(lines.filter((l) => l.includes('[fill-stall]'))).toEqual([])
  })

  it.each(FIELDS)('fails, naming the field, when the value set through the DOM in %s does not stand', async (selector) => {
    const app = fakeApp({ deaf: true }, new Set([selector]))
    await expect(createLocalTerminalConfig(app.page, RECIPE)).rejects.toThrow('and its value did not follow')
    expect(app.filled[app.filled.length - 1][0]).toBe(selector)
  })

  it('a fill that waits for its field to take text is not read as a stall: its timeout is thrown as it came', async () => {
    const app = fakeApp({ fillError: FILL_WAITS })
    let clock = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 30_000))
    await expect(createLocalTerminalConfig(app.page, RECIPE)).rejects.toThrow('element is not enabled')
    expect(app.filled).toEqual([])
  })

  it('the Playwright this checkout has logs that line before it types: a bump that rewords it fails here', () => {
    const lib = resolve(__dirname, '../../node_modules/playwright-core/lib')
    const source = readdirSync(lib).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(lib, f), 'utf8')).join('\n')
    expect(source).toContain('"  waiting for element to be visible, enabled and editable"')
  })

  it('the Codex helper brings a session forward through the DOM too', async () => {
    const app = fakeApp()
    await openSession(app.page, 'Assistant')
    expect(app.pressed).toEqual(['[data-testid="panel-tab-running"]', '.session-card filtered'])
  })
})

describe('domFill: the value as the app reads it typed', () => {
  class Field {
    private text = ''
    tagName = 'INPUT'
    disabled = false
    readOnly = false
    events: string[] = []
    focused = false
    get value(): string { return this.text }
    set value(v: string) { this.text = v }
    focus(): void { this.focused = true }
    dispatchEvent(e: Event): boolean { this.events.push(`${e.type}:${e.bubbles}`); return true }
  }
  afterEach(() => { vi.unstubAllGlobals() })

  it('sets it with the element\'s own setter and says so with an input event that bubbles', () => {
    vi.stubGlobal('HTMLInputElement', Field)
    vi.stubGlobal('HTMLTextAreaElement', class {})
    const el = new Field()
    expect(domFill(el as unknown as HTMLElement, 'work')).toBe('set')
    expect([el.value, el.events, el.focused]).toEqual(['work', ['input:true'], true])
  })

  it.each(['disabled', 'readOnly'] as const)('a field that is %s takes none', (held) => {
    vi.stubGlobal('HTMLInputElement', Field)
    vi.stubGlobal('HTMLTextAreaElement', class {})
    const el = Object.assign(new Field(), { [held]: true })
    expect(() => domFill(el as unknown as HTMLElement, 'work')).toThrow('the field takes no text')
    expect(el.value).toBe('')
  })
})
