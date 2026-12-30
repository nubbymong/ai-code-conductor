// @vitest-environment jsdom
/**
 * What a WebGL renderer keeps of the window's memory (2.2.0-rc.1): the real xterm with the real addon, on a canvas that
 * draws nothing. The addon (0.19) keeps a record of every glyph a rebuild of its atlas wiped, and leaves its cursor's
 * blink timer running where a terminal with the keyboard is taken off it; terminalWebgl.ts lets go of both, by names
 * inside the addon. So this file asks the real addon first that it still keeps them there: a new version that names
 * them otherwise, or no longer needs the mend, is red here.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest'
import { Terminal } from '@xterm/xterm'
// The file the app's own build takes; without the path a test gets the package's other one.
import { WebglAddon } from '@xterm/addon-webgl/lib/addon-webgl.mjs'
import { installWebglWithRecovery } from '../../../src/renderer/components/terminal/terminalWebgl'

interface Page { _glyphs: Array<{ texturePage: number }>; _usedPixels: number; version: number }
interface Atlas { _pages: Page[] }
interface Inside { _renderer: { _charAtlas: Atlas; _cursorBlinkStateManager: { value?: { isPaused: boolean } } } }

const CELL_W = 9
const CELL_H = 17

/** A context that takes every call and draws nothing. What is asked for and read back is given here. */
function silent(given: Record<string, unknown>): unknown {
  return new Proxy(given, {
    get: (target, key) => (key in target ? target[key as string] : typeof key === 'string' && /^[A-Z0-9_]+$/.test(key) ? 1 : () => ({})),
    set: (target, key, value) => { target[key as string] = value; return true },
  })
}
const gl = (): unknown => silent({ getParameter: () => 4096, getShaderParameter: () => true, getProgramParameter: () => true, getExtension: () => null })
/** Every picture read back is drawn all over, so each character is a glyph. */
const flat = (): unknown => silent({
  measureText: () => ({ width: CELL_W, actualBoundingBoxLeft: 0, actualBoundingBoxRight: CELL_W, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: CELL_H, fontBoundingBoxAscent: 13, fontBoundingBoxDescent: 4 }),
  getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 2 ? 200 : 90)) }),
})

type Restore = () => void
const undo: Restore[] = []
function stub(proto: object, key: string, value: PropertyDescriptor): void {
  const was = Object.getOwnPropertyDescriptor(proto, key)
  Object.defineProperty(proto, key, { configurable: true, ...value })
  undo.push(() => { if (was) Object.defineProperty(proto, key, was); else delete (proto as Record<string, unknown>)[key] })
}

beforeAll(() => {
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => CELL_W * 32 })
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => CELL_H })
  stub(HTMLCanvasElement.prototype, 'getContext', { value: (kind: string) => (kind === 'webgl2' ? gl() : flat()), writable: true })
  stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true })
  if (!('ResizeObserver' in window)) stub(window, 'ResizeObserver', { value: class { observe() {} unobserve() {} disconnect() {} }, writable: true })
})
afterAll(() => { for (const u of undo.reverse()) u() })

let open: Array<() => void> = []
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }) })
afterEach(() => {
  for (const close of open) close()
  open = []
  vi.useRealTimers()
})

/** A terminal on screen, drawn by the real addon, with the handle the app holds. */
function shown(o: { cursorBlink?: boolean } = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const term = new Terminal({ cols: 40, rows: 10, cursorBlink: o.cursorBlink === true, allowProposedApi: true })
  term.open(host)
  let addon!: WebglAddon
  const handle = installWebglWithRecovery(term, {
    WebglAddonCtor: class extends WebglAddon { constructor() { super(); addon = this } } as unknown as new () => WebglAddon,
    raf: (cb) => requestAnimationFrame(cb),
    isDisposed: () => false,
  })
  open.push(() => { handle.dispose(); term.dispose(); host.remove() })
  return { term, handle, addon, inside: (addon as unknown as Inside)._renderer }
}
/** Writes, and lets the frames it asks for be drawn. */
async function draw(term: Terminal, text: string): Promise<void> {
  term.write(text)
  await vi.advanceTimersByTimeAsync(100)
}
const records = (atlas: Atlas): number => atlas._pages.reduce((sum, page) => sum + page._glyphs.length, 0)
const SCREEN = '\x1b[H' + 'abcdefghijklmnopqrstuvwxyz 0123456789\r\n'.repeat(3)

describe('the glyphs a rebuild of the atlas wiped', () => {
  it('premise: the addon itself keeps a record of each, rebuild after rebuild', async () => {
    const { term, addon, inside } = shown()
    await draw(term, SCREEN)
    const start = records(inside._charAtlas)
    addon.clearTextureAtlas()
    await draw(term, SCREEN)
    const each = records(inside._charAtlas) - start
    expect(each, 'the screen is drawn into the atlas again').toBeGreaterThan(30)
    for (let i = 0; i < 5; i++) { addon.clearTextureAtlas(); await draw(term, SCREEN) }
    expect(records(inside._charAtlas)).toBe(start + 6 * each)
  })

  it('are let go of: after many rebuilds the atlas holds the glyphs on screen and one record more', async () => {
    const letters = new Set(SCREEN.replace(/\x1b\[H|[\r\n]/g, '')).size
    const { term, handle, inside } = shown()
    const rebuilt = async (): Promise<void> => { expect(handle.clearTextureAtlas()).toBe(true); await draw(term, SCREEN) }
    await draw(term, SCREEN)
    // The addon draws the whole ASCII set as an atlas is made; a rebuilt one holds what is on screen.
    await rebuilt()
    const page = inside._charAtlas._pages[0]
    const once = records(inside._charAtlas)
    const pixels = page._usedPixels
    expect(once, 'the screen drawn again, and one record more').toBe(letters + 1)
    for (let i = 0; i < 20; i++) await rebuilt()
    expect(records(inside._charAtlas)).toBe(once)
    expect(pixels, 'premise: the page counts its pixels').toBeGreaterThan(0)
    expect(page._usedPixels, 'and counts the pixels of those').toBeCloseTo(pixels, 5)
    expect(page._glyphs[0].texturePage, 'the first record says the page\'s place').toBe(0)
  })

  it('are let go of on every page of an atlas of several', async () => {
    const { term, handle, inside } = shown()
    const rows = [31, 32, 33, 34, 35, 36, 91, 92, 93].map((colour) => `\x1b[${colour}mabcdefghijklmnopqrstuvwxyz0123456789`)
    await draw(term, '\x1b[H' + rows.join('\r\n'))
    const pages = inside._charAtlas._pages
    expect(pages.length, 'premise: more than one page').toBeGreaterThan(1)
    handle.clearTextureAtlas()
    expect(pages.map((page) => page._glyphs.length)).toEqual(pages.map(() => 1))
  })

  it('go only where the rebuild emptied the page: a second one with nothing drawn between keeps what is there', async () => {
    const { term, handle, inside } = shown()
    await draw(term, SCREEN)
    const page = inside._charAtlas._pages[0]
    handle.clearTextureAtlas()
    const version = page.version
    // As a page the addon did not empty would hold them: live glyphs, and the same version after the call.
    page._glyphs.push({ texturePage: 0 }, { texturePage: 0 })
    handle.clearTextureAtlas()
    expect(page.version, 'premise: nothing was drawn, so nothing was emptied').toBe(version)
    expect(page._glyphs).toHaveLength(3)
  })

  it('a glyph drawn while the atlas is rebuilt stays on the list', async () => {
    const { term, handle, addon, inside } = shown()
    await draw(term, SCREEN)
    const page = inside._charAtlas._pages[0]
    const fresh = { texturePage: 0 }
    const clear = addon.clearTextureAtlas.bind(addon)
    addon.clearTextureAtlas = () => { clear(); page._glyphs.push(fresh) }
    handle.clearTextureAtlas()
    expect(page._glyphs).toHaveLength(2)
    expect(page._glyphs[1]).toBe(fresh)
  })
})

describe('the blink timer of a terminal that has the keyboard', () => {
  it('premise: the addon\'s own dispose leaves it running', async () => {
    const { term, addon, inside } = shown({ cursorBlink: true })
    term.focus()
    await draw(term, 'x')
    expect(inside._cursorBlinkStateManager.value?.isPaused, 'premise: it blinks').toBe(false)
    const blink = inside._cursorBlinkStateManager.value!
    addon.dispose()
    expect(blink.isPaused).toBe(false)
  })

  it('ends as the renderer is taken off', async () => {
    const { term, handle, inside } = shown({ cursorBlink: true })
    term.focus()
    await draw(term, 'x')
    const blink = inside._cursorBlinkStateManager.value!
    expect(blink.isPaused, 'premise: it blinks').toBe(false)
    handle.dispose()
    expect(blink.isPaused).toBe(true)
  })

  it('ends also where the addon fails as it is taken off, and nothing is thrown', async () => {
    const { term, handle, inside } = shown({ cursorBlink: true })
    term.focus()
    await draw(term, 'x')
    const blink = inside._cursorBlinkStateManager.value!
    const core = (term as unknown as { _core: { _createRenderer(): unknown } })._core
    const make = core._createRenderer
    let failed = 0
    core._createRenderer = () => { failed++; throw new Error('no renderer') }
    expect(() => handle.dispose()).not.toThrow()
    core._createRenderer = make
    expect(failed, 'premise: the addon\'s dispose threw').toBe(1)
    expect(blink.isPaused).toBe(true)
  })

  it('ends as a renderer whose graphics context was lost is replaced', async () => {
    const { term, handle, addon, inside } = shown({ cursorBlink: true })
    term.focus()
    await draw(term, 'x')
    const blink = inside._cursorBlinkStateManager.value!
    expect(blink.isPaused, 'premise: it blinks').toBe(false)
    ;(addon as unknown as { _onContextLoss: { fire(): void } })._onContextLoss.fire()
    expect(blink.isPaused).toBe(true)
    await vi.advanceTimersByTimeAsync(100)
    expect(handle.isActive(), 'premise: the terminal has a new one').toBe(true)
  })
})
