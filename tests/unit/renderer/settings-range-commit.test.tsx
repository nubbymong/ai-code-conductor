// @vitest-environment jsdom
/**
 * 2.1.3-beta.37 (UXS1, item 2; the owner, 2026-12-12: "these slifders cause UI
 * jerkyness - they work but the way they are actioned with dragging is
 * horrible"). Settings, Font & Size: the global Size, each region's Size, the
 * terminal's Font Size and Line Height each wrote the whole settings file on
 * every step of a drag (updateSettings -> saveConfigNow), and every step
 * rescaled the app at once (useTypography.ts): the global Size and the Panels
 * region rescale the Settings page itself, so the slider moved under the
 * pointer mid-drag.
 *
 * Now one range control (SettingsRange.tsx) holds a draft while a pointer
 * drags: its label and the global sample line follow the draft, and nothing
 * else changes. It commits once on release (pointer up, lost pointer capture,
 * a blur during the drag) and on each keyboard step, through the same save as
 * before, so the saved shape, Reset and Follow global are unchanged.
 *
 * Mutations to prove these can fail: a commit per drag step (the base); no
 * draft (the label stays on the stored value mid-drag); a release that does
 * not commit; a keyboard step held as a draft; a commit of a value equal to
 * the stored one.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const writes = vi.hoisted(() => ({ calls: [] as Array<{ key: string; data: any }> }))
vi.mock('../../../src/renderer/utils/config-saver', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/utils/config-saver')>()
  return { ...real, saveConfigNow: async (key: string, data: unknown) => { writes.calls.push({ key, data: JSON.parse(JSON.stringify(data)) }) } }
})
// Each time the app's root font size is applied (useTypographyController): the rescale.
const rescale = vi.hoisted(() => ({ calls: [] as number[] }))
vi.mock('../../../src/renderer/utils/typography', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/utils/typography')>()
  return { ...real, rootFontPx: (scale: number) => { rescale.calls.push(scale); return real.rootFontPx(scale) } }
})
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

if (typeof window !== 'undefined') {
  (window as any).electronAPI = {
    debug: { isEnabled: vi.fn().mockResolvedValue(false) },
    accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
  }
}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { useSettingsStore, DEFAULT_SETTINGS, DEFAULT_TYPOGRAPHY, DEFAULT_TERMINAL_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useTypographyController } = await import('../../../src/renderer/hooks/useTypography')

function Probe() {
  useTypographyController()
  return null
}

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
const ptr = (type: string) => (typeof PointerEvent === 'function'
  ? new PointerEvent(type, { bubbles: true, pointerId: 1 })
  : new MouseEvent(type, { bubbles: true }))

/** One step of the range, as the browser makes it: its value, then `input`. */
function step(el: HTMLInputElement, v: number): void {
  act(() => {
    setValue.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
/** A pointer drag through `values`, released with `end` (pointer up by default). */
function drag(el: HTMLInputElement, values: number[], end: 'pointerup' | 'lostpointercapture' | 'blur' | 'none' = 'pointerup'): void {
  act(() => { el.dispatchEvent(ptr('pointerdown')) })
  for (const v of values) step(el, v)
  if (end === 'pointerup') act(() => { el.dispatchEvent(ptr('pointerup')) })
  if (end === 'lostpointercapture') act(() => { el.dispatchEvent(ptr('lostpointercapture')) })
  if (end === 'blur') act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); el.dispatchEvent(new FocusEvent('blur')) })
}
/** A keyboard step: the key, then the value it moves to (jsdom does not move a range by a key). */
function key(el: HTMLInputElement, k: string, v: number): void {
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })
  step(el, v)
  act(() => { el.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true })) })
}

const settingsWrites = () => writes.calls.filter((c) => c.key === 'settings')
const typography = () => useSettingsStore.getState().settings.typography
const terminal = () => useSettingsStore.getState().settings.terminal

describe('Settings, Font & Size: the size sliders commit once on release', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    writes.calls = []
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, typography: { ...DEFAULT_TYPOGRAPHY, regions: { status: {}, sidebar: {}, header: {}, panels: {} } }, terminal: { ...DEFAULT_TERMINAL_SETTINGS } }, isLoaded: true } as any)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => { root.render(<><Probe /><SettingsPage initialTab={'uifont' as any} /></>) })
    writes.calls = []
    rescale.calls = []
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  // The four kinds, in the page's order: the global Size, the four regions'
  // Size (status, sidebar, header, panels), the terminal's Font Size and Line Height.
  const ranges = () => Array.from(container.querySelectorAll('input[type="range"]')) as HTMLInputElement[]
  const globalSize = () => ranges()[0]
  const panelsSize = () => ranges()[4]
  const fontSize = () => ranges()[5]
  const lineHeight = () => ranges()[6]
  const labelOf = (el: HTMLInputElement) => (el.nextElementSibling as HTMLElement).textContent
  const sample = () => Array.from(container.querySelectorAll('div')).find((d) => d.textContent === 'The quick brown fox jumps over the lazy dog') as HTMLElement

  it('seven ranges, in the order the page draws them', () => {
    expect(ranges()).toHaveLength(7)
    expect(labelOf(globalSize())).toBe('100%')
    expect(labelOf(panelsSize())).toBe('100%')
    expect(labelOf(fontSize())).toBe('13px')
    expect(labelOf(lineHeight())).toBe('1.2')
  })

  it('every range has an accessible name (the page draws seven)', () => {
    expect(ranges().map((r) => r.getAttribute('aria-label'))).toEqual([
      'Size', 'Status bars size', 'Sidebar size', 'Session header + tabs size', 'Panels size', 'Font Size', 'Line Height',
    ])
  })

  it('the global Size: a drag of five steps writes the settings once and rescales the app once, on release', () => {
    const rootBefore = document.documentElement.style.fontSize
    drag(globalSize(), [1.05, 1.1, 1.15, 1.2, 1.25], 'none')
    expect(settingsWrites(), 'nothing written while the pointer drags').toHaveLength(0)
    expect(rescale.calls, 'nothing rescaled while the pointer drags').toHaveLength(0)
    expect(document.documentElement.style.fontSize).toBe(rootBefore)
    expect(typography().globalScale).toBe(1)
    act(() => { globalSize().dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(1)
    expect(settingsWrites()[0].data.typography.globalScale).toBe(1.25)
    expect(typography().globalScale).toBe(1.25)
    expect(rescale.calls).toEqual([1.25])
    expect(document.documentElement.style.fontSize).not.toBe(rootBefore)
  })

  it('during a drag the label and the global sample line follow the draft, and the stored value does not move', () => {
    drag(globalSize(), [1.2], 'none')
    expect(labelOf(globalSize())).toBe('120%')
    expect(sample().style.fontSize).toBe(`${13 * 1.2}px`)
    expect(globalSize().value).toBe('1.2')
    expect(typography().globalScale).toBe(1)
    act(() => { globalSize().dispatchEvent(ptr('pointerup')) })
    expect(labelOf(globalSize())).toBe('120%')
    expect(sample().style.fontSize).toBe(`${13 * 1.2}px`)
    expect(typography().globalScale).toBe(1.2)
  })

  it('the Panels region (it rescales this page): a drag writes once, on release; its label follows the draft', () => {
    drag(panelsSize(), [0.9, 0.95, 1.05, 1.1], 'none')
    expect(labelOf(panelsSize())).toBe('110%')
    expect(settingsWrites()).toHaveLength(0)
    expect(typography().regions.panels).toEqual({})
    act(() => { panelsSize().dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(1)
    expect(typography().regions.panels).toEqual({ scale: 1.1 })
  })

  it('a release by lost pointer capture, or a blur during the drag, commits once too', () => {
    drag(globalSize(), [1.1, 1.15], 'lostpointercapture')
    expect(settingsWrites()).toHaveLength(1)
    expect(typography().globalScale).toBe(1.15)
    drag(panelsSize(), [0.9, 0.85], 'blur')
    expect(settingsWrites()).toHaveLength(2)
    expect(typography().regions.panels).toEqual({ scale: 0.85 })
    // One release reported twice (pointer up, then its lost capture) is one commit.
    drag(globalSize(), [1.2], 'pointerup')
    act(() => { globalSize().dispatchEvent(ptr('lostpointercapture')) })
    act(() => { window.dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(3)
  })

  it('a pointer released outside the range (heard on the window) commits once', () => {
    drag(globalSize(), [1.05, 1.1], 'none')
    expect(settingsWrites()).toHaveLength(0)
    act(() => { window.dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(1)
    expect(typography().globalScale).toBe(1.1)
    // A pointer cancelled (the system took it) commits the draft too.
    drag(globalSize(), [1.15, 1.2], 'none')
    act(() => { window.dispatchEvent(ptr('pointercancel')) })
    expect(settingsWrites()).toHaveLength(2)
    expect(typography().globalScale).toBe(1.2)
  })

  it('each keyboard step commits (arrows, Page Up, Page Down, Home, End)', () => {
    key(globalSize(), 'ArrowRight', 1.05)
    expect(settingsWrites()).toHaveLength(1)
    expect(typography().globalScale).toBe(1.05)
    key(globalSize(), 'PageUp', 1.1)
    key(globalSize(), 'End', 1.3)
    key(globalSize(), 'Home', 0.8)
    key(globalSize(), 'PageDown', 0.85)
    key(globalSize(), 'ArrowLeft', 0.8)
    expect(settingsWrites()).toHaveLength(6)
    expect(settingsWrites().map((w) => w.data.typography.globalScale)).toEqual([1.05, 1.1, 1.3, 0.8, 0.85, 0.8])
    expect(rescale.calls).toEqual([1.05, 1.1, 1.3, 0.8, 0.85, 0.8])
  })

  it('a value equal to the stored one writes nothing: a drag back to where it began, a bare click on the thumb', () => {
    drag(globalSize(), [1.1, 1.05, 1], 'pointerup')
    drag(globalSize(), [], 'pointerup')
    drag(fontSize(), [14, 13], 'pointerup')
    expect(settingsWrites()).toHaveLength(0)
    expect(rescale.calls).toHaveLength(0)
    expect(labelOf(globalSize())).toBe('100%')
  })

  it('the terminal Font Size: a drag commits once per release, saving both of its fields as before', () => {
    drag(fontSize(), [14, 15, 16, 17], 'none')
    expect(labelOf(fontSize())).toBe('17px')
    expect(settingsWrites()).toHaveLength(0)
    expect(terminal().fontSize).toBe(13)
    act(() => { fontSize().dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(1)
    expect(terminal().fontSize).toBe(17)
    expect(useSettingsStore.getState().settings.terminalFontSize).toBe(17)
    // A second drag, a second release: one more.
    drag(fontSize(), [16, 15], 'pointerup')
    expect(settingsWrites()).toHaveLength(2)
    expect(terminal().fontSize).toBe(15)
  })

  it('the terminal Line Height: a drag commits once per release; its label follows the draft', () => {
    drag(lineHeight(), [13, 14, 15], 'none')
    expect(labelOf(lineHeight())).toBe('1.5')
    expect(settingsWrites()).toHaveLength(0)
    act(() => { lineHeight().dispatchEvent(ptr('pointerup')) })
    expect(settingsWrites()).toHaveLength(1)
    expect(terminal().lineHeight).toBe(1.5)
  })

  it('Reset and Follow global are unchanged: a region back to 100% stores no scale; Reset clears it', () => {
    drag(panelsSize(), [0.9], 'pointerup')
    expect(typography().regions.panels).toEqual({ scale: 0.9 })
    drag(panelsSize(), [0.95, 1], 'pointerup')
    expect(typography().regions.panels, '100% follows global: no stored scale').toEqual({})
    drag(panelsSize(), [1.1], 'pointerup')
    const reset = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Reset') as HTMLButtonElement
    expect(reset).toBeDefined()
    act(() => { reset.click() })
    expect(typography().regions.panels).toEqual({})
    expect(labelOf(panelsSize())).toBe('100%')
    // Follow global (the region's font) still saves at once, as before.
    const follow = Array.from(container.querySelectorAll('button')).filter((b) => b.textContent === 'Follow global')
    expect(follow.length).toBe(4)
    const before = settingsWrites().length
    act(() => { (follow[3].nextElementSibling as HTMLButtonElement).click() })
    expect(settingsWrites()).toHaveLength(before + 1)
    act(() => { follow[3].click() })
    expect(settingsWrites()).toHaveLength(before + 2)
    expect(typography().regions.panels).toEqual({})
  })
})
