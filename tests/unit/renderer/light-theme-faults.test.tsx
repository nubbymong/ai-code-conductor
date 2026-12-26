// @vitest-environment jsdom
/**
 * Two faults of the light theme.
 *
 * Three windows (the command button window, the note window and the command
 * bar's question) dimmed the app with a black of their own, so in the light
 * theme they turned it nearly black. Every window dims with the one veil that
 * knows the theme: scrim() of components/ui/Dialog.tsx, over --scrim.
 *
 * "+ Add" and its arrow on the command bar had one pale blue of their own,
 * which cannot be read on the light command row. They take the token of words
 * on the brand's pale wash (that pale blue in the dark theme, the brand's own
 * value in the light one), and this reads both themes' values out of styles.css
 * and computes the contrast of the words on the wash they sit on. The chosen
 * chip of the note window and "Add note" of the notes list are the same words
 * on the same wash, and are held the same way.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const RENDERER = path.resolve(__dirname, '../../../src/renderer')

const SESSIONS = [{ id: 's-1', label: 'My config', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', configId: 'cfg' }]
const BAR_STATE = { collapsedSectionIds: [], barCollapsed: false, hiddenCoreTools: { everywhere: [], bySession: {} } }

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: SESSIONS, activeSessionId: 's-1', updateSession: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/commandStore', () => {
  const state = () => ({
    commands: [], sections: [], addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(), moveCommand: vi.fn(),
    setCommandSection: vi.fn(), togglePinned: vi.fn(), clearReview: vi.fn(), addSection: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
  })
  const useCommandStore = (sel?: any) => (sel ? sel(state()) : state())
  useCommandStore.getState = state
  return { useCommandStore }
})
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: BAR_STATE, toggleSection: vi.fn(), hideCoreTool: vi.fn(), showCoreTool: vi.fn(), setBarCollapsed: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/webviewStore', () => {
  const state = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), setOpen: vi.fn(), bySessionId: {} }
  const useWebviewStore = (sel: any) => sel(state)
  useWebviewStore.getState = () => state
  return { useWebviewStore, pollUrlForContent: vi.fn(() => Promise.resolve(false)), probeWebviewUrls: vi.fn(() => Promise.resolve(false)) }
})
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))

;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: vi.fn() },
  credentials: { save: vi.fn(), delete: vi.fn() },
  notes: { list: vi.fn(async () => []), load: vi.fn(async () => ''), save: vi.fn(async () => true), delete: vi.fn(async () => true), reorder: vi.fn(async () => true) },
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { default: NoteDialog } = await import('../../../src/renderer/components/NoteDialog')
const { default: NotesTool } = await import('../../../src/renderer/components/command-bar/NotesTool')
const { ConfirmCard } = await import('../../../src/renderer/components/command-bar/menus')
const { scrim } = await import('../../../src/renderer/components/ui/Dialog')

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const byTest = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)

/** The places a source fills something with a black of its own: a bg-black class, or a background written as black. A
 *  shadow is no fill, and a black with no opacity paints nothing. */
function blackFills(source: string, css = false): string[] {
  // A comment may name a class it speaks of. A stylesheet's blocks go whole; in a script only the lines that are
  // comment and nothing else, so a "/*" inside a string cannot hide the code after it.
  const code = css ? source.replace(/\/\*[\s\S]*?\*\//g, '') : source.replace(/^\s*(\/\/|\*|\/\*|\{\/\*).*$/gm, '')
  const found: string[] = []
  const classes = /\bbg-black(\/\d+)?\b|\bbg-\[(#000(000)?\b|rgba?\(\s*0[\s,_]+0[\s,_]+0)[^\]]*\]/g
  const written = /background(?:Color|-color)?['"]?\s*:\s*['"`]?(#000(?:000)?\b|black\b|rgba?\(\s*0\s*[, ]\s*0\s*[, ]\s*0\s*(?:[,/]\s*([\d.]+%?))?\s*\))/g
  for (const m of code.matchAll(classes)) found.push(m[0])
  for (const m of code.matchAll(written)) if (m[2] === undefined || parseFloat(m[2]) > 0) found.push(m[0])
  return found
}

/** A selection over the whole desktop, drawn by the screen grab: no window of the app, and it lies over pictures of
 *  whatever is on screen, so it keeps a black of its own. */
const OWN_BLACK = ['snap-overlay/snap-overlay.css']

describe('no window of the app writes its own black', () => {
  it('the rule finds a black fill however it is written, and lets a shadow and a clear black be', () => {
    for (const red of [
      'className="fixed inset-0 bg-black/60"', 'className="bg-black"', 'className="bg-[rgba(0,0,0,0.5)]"', 'className="bg-[#000]/40"',
      "style={{ background: 'rgba(0, 0, 0, 0.5)' }}", "style={{ backgroundColor: '#000' }}", 'background: black;', 'background-color: rgb(0 0 0 / 60%);',
    ]) expect(blackFills(red), red).not.toEqual([])
    for (const fine of [
      'box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);', "background: 'rgba(0, 0, 0, 0)'", 'background: linear-gradient(transparent, rgba(0,0,0,0));',
      'style={{ background: scrim(0.6) }}', 'background: color-mix(in srgb, var(--scrim) 60%, transparent);',
    ]) expect(blackFills(fine), fine).toEqual([])
    expect(blackFills('/* the three hand-rolled scrims (bg-black/50,\n   bg-black/60) */\n.a { color: red; }', true)).toEqual([])
    expect(blackFills('  // bg-black/60 was the veil\n   * bg-black/40')).toEqual([])
    expect(blackFills("const g = 'src/**'\nconst v = 'bg-black/60'")).not.toEqual([])
  })

  it('no file of the renderer writes one', () => {
    const files = (fs.readdirSync(RENDERER, { recursive: true }) as string[])
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => /\.(tsx?|css)$/.test(f) && !OWN_BLACK.includes(f))
    expect(files.length).toBeGreaterThan(200)
    const found = files.flatMap((f) => blackFills(fs.readFileSync(path.join(RENDERER, f), 'utf8'), f.endsWith('.css')).map((hit) => `${f}: ${hit}`))
    expect(found, 'take scrim() of components/ui/Dialog.tsx, which follows the theme').toEqual([])
  })

  it('the screen grab is still the one exception, and still there', () => {
    for (const f of OWN_BLACK) expect(blackFills(fs.readFileSync(path.join(RENDERER, f), 'utf8'), f.endsWith('.css')).length, f).toBeGreaterThan(0)
  })

  it('the command button window dims with the veil', () => {
    act(() => { root.render(<CommandDialog onConfirm={vi.fn()} onCancel={vi.fn()} />) })
    expect(byTest('command-dialog')!.style.background).toBe(scrim(0.6))
  })

  it('the note window dims with the veil', async () => {
    await act(async () => { root.render(<NoteDialog configId="cfg" onSave={vi.fn()} onCancel={vi.fn()} />) })
    expect(byTest('note-dialog')!.style.background).toBe(scrim(0.6))
  })

  it('the question of the command bar dims with the veil', () => {
    act(() => { root.render(<ConfirmCard title="Delete the button?" actions={[{ label: 'Delete', onClick: vi.fn() }]} onCancel={vi.fn()} />) })
    expect(byTest('command-confirm')!.style.background).toBe(scrim(0.4))
  })
})

const CSS = fs.readFileSync(path.join(RENDERER, 'styles.css'), 'utf8')

/** A token's colour in one theme (0 dark, 1 light), read out of styles.css as token-contrast.test.ts reads it. */
function token(name: string, theme: 0 | 1): string {
  const all = [...CSS.matchAll(new RegExp(`--${name}\\s*:\\s*(#[0-9a-fA-F]{6})`, 'g'))].map((m) => m[1])
  if (all.length !== 2) throw new Error(`--${name} is written ${all.length} times in styles.css, not once for each theme`)
  return all[theme]
}

type Rgb = readonly [number, number, number]

/** The colour a style value names, in one theme: a token, a hex or an rgb(). */
function colour(value: string, theme: 0 | 1): Rgb {
  const named = /^var\(--([a-z0-9-]+)\)$/.exec(value.trim())
  const hex = named ? token(named[1], theme) : /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : null
  if (hex) return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value.trim())
  if (!rgb) throw new Error(`no colour known for ${value}`)
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
}

const linear = (c: number): number => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const luminance = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `color-mix(in srgb, C N%, transparent)` over what is under it. */
function washOver(mix: string, under: Rgb, theme: 0 | 1): Rgb {
  const m = /^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*transparent\)$/.exec(mix.trim())
  if (!m) throw new Error(`no wash known for ${mix}`)
  const top = colour(m[1], theme)
  const a = Number(m[2]) / 100
  return top.map((c, i) => c * a + under[i] * (1 - a)) as unknown as Rgb
}

describe('+ Add and its arrow can be read in both themes', () => {
  it('the maths is right', () => {
    expect(contrast([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 1)
    expect(washOver('color-mix(in srgb, #000000 50%, transparent)', [200, 100, 50], 0)).toEqual([100, 50, 25])
  })

  for (const [name, theme] of [['dark', 0], ['light', 1]] as const) {
    it(`${name}: 4.5 to 1 or more on the button's own wash over the command row`, () => {
      act(() => { root.render(<CommandBar sessionId="s-1" />) })
      const row = byTest('command-row')!
      const add = byTest('command-add')!
      const under = washOver(add.style.background, colour(row.style.background, theme), theme)
      for (const part of ['command-add-button', 'command-add-caret']) {
        const words = colour(byTest(part)!.style.color, theme)
        const ratio = contrast(words, under)
        expect(ratio, `${name}, ${part}: ${byTest(part)!.style.color} = ${ratio.toFixed(2)} to 1`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }

  // The fault was the light theme's alone: in the dark one the words stay the pale blue they were.
  it('dark: the words are the pale blue of the button beside it, not the deeper brand blue', () => {
    act(() => { root.render(<CommandBar sessionId="s-1" />) })
    for (const part of ['command-add-button', 'command-add-caret']) {
      expect(colour(byTest(part)!.style.color, 0), part).toEqual(colour('#5cb0ff', 0))
    }
  })
})

describe('the other blue words on the pale wash can be read in both themes', () => {
  /** The words of `el` on its own wash, over the surface `under` is painted with. */
  const ratioOf = (el: HTMLElement, under: HTMLElement, theme: 0 | 1): number =>
    contrast(colour(el.style.color, theme), washOver(el.style.background, colour(under.style.background, theme), theme))
  const themes = [['dark', 0], ['light', 1]] as const

  it('the chosen chip of where a note shows', async () => {
    await act(async () => { root.render(<NoteDialog configId="cfg" onSave={vi.fn()} onCancel={vi.fn()} />) })
    const window_ = container.querySelector<HTMLElement>('[role="dialog"]')!
    for (const id of ['note-scope-global', 'note-scope-config']) {
      const chip = byTest(id)!
      act(() => { chip.click() })
      expect(chip.getAttribute('aria-checked'), id).toBe('true')
      for (const [name, theme] of themes) {
        const ratio = ratioOf(chip, window_, theme)
        expect(ratio, `${name}, ${id}: ${chip.style.color} = ${ratio.toFixed(2)} to 1`).toBeGreaterThanOrEqual(4.5)
      }
      expect(colour(chip.style.color, 0), id).toEqual(colour('#5cb0ff', 0))
    }
  })

  it('"Add note" in the notes list', async () => {
    await act(async () => { root.render(<NotesTool configId="cfg" />) })
    await act(async () => { byTest('notes-tool')!.click() })
    const add = byTest('notes-add')!
    const list = byTest('notes-popover')!
    for (const [name, theme] of themes) {
      const ratio = ratioOf(add, list, theme)
      expect(ratio, `${name}: ${add.style.color} = ${ratio.toFixed(2)} to 1`).toBeGreaterThanOrEqual(4.5)
    }
    expect(colour(add.style.color, 0)).toEqual(colour('#5cb0ff', 0))
  })

  it('no file writes the pale blue itself: it is in the stylesheet\'s tokens', () => {
    const written = (fs.readdirSync(RENDERER, { recursive: true }) as string[])
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => /\.(tsx?|css)$/.test(f) && f !== 'styles.css')
      .filter((f) => /#5cb0ff/i.test(fs.readFileSync(path.join(RENDERER, f), 'utf8')))
    expect(written, 'take var(--text-on-brand-wash)').toEqual([])
  })
})
