// @vitest-environment jsdom
// The Feature Guide's page under its field (2.1.3-beta.45, GUIDE45;
// src/renderer/guide): the list and the open feature, the playing, the keys,
// less motion, the pictures it holds, and a build without any.
import fs from 'node:fs'
import path from 'node:path'
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { GuideView, type GuideViewProps } from '../../../src/renderer/guide/GuideView'
import { NO_PICTURES } from '../../../src/renderer/guide/Stage'
import { loadPack, pictureUrl } from '../../../src/renderer/guide/pictures'
import type { GuidePack } from '../../../src/renderer/guide/player'
import { NOTHING_FITS } from '../../../src/renderer/guide/Names'
import { TabOnScreen, usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { GUIDE_NAMES, GUIDE_TOPICS, GUIDE_WALKS, guideRowName, guideTopicOf, type GuideName } from '../../../src/shared/guide'
import { CSP_POLICY } from '../../../src/shared/csp-policy'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/guide/pictures', async (original) => ({
  ...(await original<typeof import('../../../src/renderer/guide/pictures')>()),
  loadPack: vi.fn(),
}))

const hex = (n: number) => n.toString(16).padStart(20, '0')

/** A pack of a walk: each step is a whole window of its own, with one ring. */
function packOf(name: GuideName, theme: 'dark' | 'light' = 'dark'): GuidePack {
  const steps = GUIDE_WALKS[name].steps
  return {
    v: 1, feature: name, theme, window: { width: 1500, height: 940 },
    views: { all: { b: [0, 0, 1500, 940], min: 0 } },
    images: steps.map((_, i) => ({ name: `${hex(i + 1)}.avif`, bytes: 1 })),
    layers: steps.map((_, i) => ({ i, x: 0, y: 0, w: 1500, h: 940, plate: 1 })),
    steps: steps.map((_, i) => ({ view: ['all'], acts: [{ do: 'wait' as const }], shows: [{ box: [10, 10, 50, 20] as [number, number, number, number] }], still: i + 1 })),
  }
}

let less = false
/** Tells the stage its size, as the window's observer does. */
let resize: (width: number, height: number) => Promise<void> = async () => {}
function environment(): void {
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly heard: (entries: unknown[]) => void) {}
    observe(el: Element) {
      const tell = (width: number, height: number) => this.heard([{ contentRect: { width, height } }])
      if (el.getAttribute('data-testid') === 'guide-stage') resize = async (width, height) => { await act(async () => { tell(width, height) }) }
      tell(948, 618)
    }
    unobserve() {}
    disconnect() {}
  })
  window.matchMedia = ((query: string) => ({ matches: less && query.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
}

const props = (more: Partial<GuideViewProps> = {}): GuideViewProps => ({ theme: 'dark', query: '', onShow: vi.fn(), onFocusField: vi.fn(), ...more })

let container: HTMLDivElement
let root: Root
const draw = (node: React.ReactNode) => act(async () => { root.render(node) })
/** The page inside the same say of whether its tab is shown, so that hiding it keeps it mounted. */
const onTab = (shown: boolean, more: Partial<GuideViewProps>) => draw(<TabOnScreen shown={shown}><GuideView {...props(more)} /></TabOnScreen>)
const redraw = (more: Partial<GuideViewProps> = {}) => onTab(true, more)
const hidden = (more: Partial<GuideViewProps> = {}) => onTab(false, more)
async function open(more: Partial<GuideViewProps> = {}) {
  await redraw(more)
  await act(async () => {})
}
const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<HTMLElement>(sel) as unknown as T | null
const byId = (id: string) => q(`[data-testid="${id}"]`)!
const heading = () => q('h2')!.textContent
const button = (name: string) => q(`button[aria-label="${name}"]`)

/** Lets the clock run: a frame each 16 ms. */
const run = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }
const pictures = () => [...document.querySelectorAll('.fg-lay img')] as HTMLImageElement[]
const caption = () => byId('guide-caption').querySelector('.fg-capn')!.textContent
const current = () => byId('guide-names').querySelector('[aria-current="true"]')!.textContent
const key = (k: string, target: Element | Window = window) => act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
const press = (testid: string) => act(async () => { (byId(testid) as HTMLButtonElement).click() })
/** Opens a feature from the list: its topic is pressed open first where it is folded. */
async function choose(name: GuideName): Promise<void> {
  if (!q(`[data-testid="guide-name-${name}"]`)) await press(`guide-topic-${guideTopicOf(name)}`)
  await press(`guide-name-${name}`)
}

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  less = false
  environment()
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] })
  vi.mocked(loadPack).mockImplementation(async (name, theme) => packOf(name, theme))
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  // A spy on a fake frame goes before the fake does.
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const first = GUIDE_WALKS['first-config']

describe('the list and the open feature', () => {
  it('names all 32 features under their eight topics, with the steps under the open one', async () => {
    await open()
    const names = byId('guide-names')
    expect(names.querySelectorAll('.fg-st')).toHaveLength(first.steps.length)
    expect(current()).toBe(first.name)
    expect(heading()).toBe(first.name)
    expect(byId('guide-open-real').textContent).toBe(first.button.label)
    expect([...names.querySelectorAll('.fg-th')].map((e) => e.textContent)).toEqual(GUIDE_TOPICS.map((t) => t.name))
    const seen: string[] = []
    for (const t of GUIDE_TOPICS) {
      if (t.id !== 'first-steps') await press(`guide-topic-${t.id}`)
      for (const n of t.guides) expect(byId(`guide-name-${n}`).textContent, n).toBe(guideRowName(n))
      seen.push(...t.guides)
    }
    expect(seen).toEqual([...GUIDE_NAMES])
  })

  it('leaves the features that fit what is typed, and says so where none does', async () => {
    await open()
    await redraw({ query: 'colour' })
    const shown = [...byId('guide-names').querySelectorAll('.fg-nm')].map((e) => e.textContent)
    expect(shown).toContain(GUIDE_WALKS['first-config'].name)
    expect(shown).not.toContain(GUIDE_WALKS.memory.name)
    await redraw({ query: 'zebra' })
    expect(byId('guide-no-match').textContent).toBe(NOTHING_FITS)
  })

  it('the button goes to what the walk names', async () => {
    const onShow = vi.fn()
    await open({ onShow })
    await press('guide-open-real')
    expect(onShow).toHaveBeenCalledWith(first.button.opens)
  })

  it('opens a feature at a step when asked, without playing on', async () => {
    await open()
    await redraw({ ask: { name: 'first-config', step: 3, n: 1 } })
    await act(async () => {})
    expect(current()).toBe(GUIDE_WALKS['first-config'].name)
    expect(caption()).toBe(`Step 4 of ${GUIDE_WALKS['first-config'].steps.length}`)
    await run(60_000)
    expect(caption()).toBe(`Step 4 of ${GUIDE_WALKS['first-config'].steps.length}`)
  })
})

describe('the playing', () => {
  it('plays a feature through at its first visit, and a step chosen plays once', async () => {
    await open()
    expect(button('Pause')).not.toBeNull()
    await run(12_000)
    expect(Number(caption()!.split(' ')[1])).toBeGreaterThan(1)
    await press('guide-step-first-config-2')
    await run(30_000)
    expect(caption()).toBe(`Step 2 of ${first.steps.length}`)
    expect(button('Play')).not.toBeNull()
    // Back to a feature already seen: it does not play on.
    await press('guide-name-saved-configs')
    await press('guide-name-first-config')
    await act(async () => {})
    await run(30_000)
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
  })

  it('keeps the step shown while the other theme\'s pictures come, and plays no further until they have', async () => {
    await open()
    await run(12_000)
    const at = caption()!
    expect(at).not.toBe(`Step 1 of ${first.steps.length}`)
    const step = Number(at.split(' ')[1])
    let come: () => void = () => {}
    vi.mocked(loadPack).mockImplementation((name, theme) => new Promise((give) => { come = () => give(packOf(name, theme)) }))
    const lit = () => byId('guide-names').querySelector('[aria-current="step"] i')!.textContent
    await redraw({ theme: 'light' })
    for (const ms of [0, 30_000]) {
      await run(ms)
      expect(caption(), `after ${ms} ms without pictures`).toBe(at)
      expect(lit()).toBe(String(step))
      expect(q('[role="img"]')!.getAttribute('aria-label')).toContain(`, step ${step}: `)
    }
    await act(async () => come())
    expect(caption()).toBe(at)
  })

  it('keeps the step and the moment when the window changes size while it plays', async () => {
    const second = `Step 2 of ${first.steps.length}`
    await open()
    let whole = 0
    while (caption() !== second && whole < 30_000) {
      await run(100)
      whole += 100
    }
    expect(caption()).toBe(second)
    await act(async () => { root.unmount() })
    root = createRoot(container)
    await open()
    await run(whole - 1_000)
    const before = byId('guide-screen').style.transform
    await resize(576, 400)
    expect(byId('guide-screen').style.transform).not.toBe(before)
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    expect(button('Pause')).not.toBeNull()
    await run(1_200)
    expect(caption()).toBe(second)
  })

  it('keeps a step at rest at rest when the window changes size', async () => {
    // A ring with a view of its own: at the small size it is the whole window's
    // view, so the step is short; at the larger one the view moves to it, so the
    // same step comes to rest later.
    vi.mocked(loadPack).mockImplementation(async (name, theme) => {
      const pack = packOf(name, theme)
      return { ...pack, views: { ...pack.views, near: { b: [0, 0, 1500, 940], min: 0, max: 0.5 } }, steps: pack.steps.map((s) => ({ ...s, shows: [{ box: [10, 10, 50, 20], view: 'near' }] })) }
    })
    await open()
    await resize(576, 400)
    await press('guide-step-first-config-2')
    await run(30_000)
    expect(button('Play')).not.toBeNull()
    const before = byId('guide-screen').style.transform
    await resize(948, 618)
    expect(byId('guide-screen').style.transform).not.toBe(before)
    expect(caption()).toBe(`Step 2 of ${first.steps.length}`)
    expect(button('Play')).not.toBeNull()
    expect([...document.querySelectorAll<HTMLElement>('[data-testid="guide-ring"]')].map((e) => e.style.opacity), 'the ring is there, as at rest').toEqual(['1'])
  })

  it('pauses and goes on', async () => {
    await open()
    await press('guide-play')
    await run(30_000)
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    await press('guide-play')
    await run(30_000)
    expect(Number(caption()!.split(' ')[1])).toBeGreaterThan(1)
  })
})

describe('the keys', () => {
  it('Left and Right go a step, Up and Down a feature, Space holds and goes on, / goes to the field', async () => {
    const onFocusField = vi.fn()
    await open({ onFocusField })
    await key('ArrowRight')
    expect(caption()).toBe(`Step 2 of ${first.steps.length}`)
    await key('ArrowLeft')
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    await key('ArrowDown')
    expect(current()).toBe(guideRowName('saved-configs'))
    expect(document.activeElement).toBe(byId('guide-name-saved-configs'))
    await key('ArrowUp')
    await act(async () => {})
    expect(current()).toBe(first.name)
    // Seen before: its first step plays once, then rests.
    await run(30_000)
    expect(byId('guide-play').getAttribute('aria-label')).toBe('Play')
    await key(' ')
    expect(byId('guide-play').getAttribute('aria-label')).toBe('Pause')
    await key('/')
    expect(onFocusField).toHaveBeenCalled()
  })

  it('none while a menu is open or with Ctrl, Alt or Meta held, and Space on a button presses only that button', async () => {
    await open()
    const release = usePaneOcclusionStore.getState().acquireMenu()
    await key('ArrowRight')
    release()
    for (const held of ['ctrlKey', 'altKey', 'metaKey']) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', [held]: true, bubbles: true, cancelable: true })) })
      expect(caption(), held).toBe(`Step 1 of ${first.steps.length}`)
    }
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    // Playing: Space on a button is that button's own, and does not pause.
    await key(' ', byId('guide-step-first-config-1'))
    expect(button('Pause')).not.toBeNull()
    await key(' ')
    expect(button('Play')).not.toBeNull()
  })

  it('none while a dialog is open, another field has the focus or the page is not shown', async () => {
    await open()
    const release = usePaneOcclusionStore.getState().acquireOverlay()
    await key('ArrowRight')
    release()
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    const field = document.body.appendChild(document.createElement('input'))
    await key('ArrowRight', field)
    field.remove()
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    await hidden()
    await act(async () => {})
    await key('ArrowRight')
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
  })
})

describe('less motion', () => {
  it('plays nothing and offers no play, and Next goes on', async () => {
    less = true
    await open()
    expect(q('[data-testid="guide-play"]')).toBeNull()
    expect(byId('guide-ring').style.opacity).toBe('1')
    await run(60_000)
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    await press('guide-next')
    expect(caption()).toBe(`Step 2 of ${first.steps.length}`)
  })
})

describe('what a reader hears', () => {
  it('the stage is one picture whose words are the step\'s title and sentence, and a new step is said once', async () => {
    await open()
    const stage = q('[role="img"]')!
    expect(stage.getAttribute('aria-label')).toBe(`${first.name}, step 1: ${first.steps[0].title}. ${first.steps[0].says}`)
    const said = byId('guide-words')
    expect(said.getAttribute('aria-live')).toBe('polite')
    const before = said.textContent
    await run(400)
    expect(said.textContent).toBe(before)
    for (const b of container.querySelectorAll('button')) expect((b.getAttribute('aria-label') ?? b.textContent)!.trim()).not.toBe('')
  })

  it('focus stays on the name pressed when its feature opens', async () => {
    await open()
    const name = byId('guide-name-saved-configs')
    name.focus()
    await act(async () => { name.click() })
    expect(document.activeElement).toBe(byId('guide-name-saved-configs'))
  })
})

describe('the pictures held', () => {
  it('are only the open step\'s, and the next one\'s just before it shows', async () => {
    await open()
    expect(pictures().map((p) => p.src)).toEqual([pictureUrl(`${hex(1)}.avif`)])
    await press('guide-play')
    await press('guide-step-first-config-1')
    await run(2000)
    expect(pictures().map((p) => p.src)).toEqual([pictureUrl(`${hex(1)}.avif`), pictureUrl(`${hex(2)}.avif`)])
    expect(pictures().filter((p) => p.style.display !== 'none')).toHaveLength(1)
  })

  it('go when another feature opens, and all of them when the page is hidden', async () => {
    await open()
    await press('guide-name-saved-configs')
    await act(async () => {})
    expect(pictures()).toHaveLength(1)
    await hidden()
    await act(async () => {})
    expect(pictures()).toHaveLength(0)
    expect(q('[data-testid="guide-screen"]')).toBeNull()
  })
})

describe('a page that is left', () => {
  const playName = () => byId('guide-play').getAttribute('aria-label')

  it('stands still at rest while it is hidden, asks for no frame, and is at rest on the same step when shown again', async () => {
    await open()
    await run(12_000)
    const at = caption()!
    expect(at).not.toBe(`Step 1 of ${first.steps.length}`)
    expect(playName()).toBe('Pause')
    const view = byId('guide-view')
    await hidden()
    await act(async () => {})
    expect(byId('guide-view'), 'the page left is the same page').toBe(view)
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame')
    await run(30_000)
    expect(frames).not.toHaveBeenCalled()
    expect(pictures()).toHaveLength(0)
    await redraw()
    await act(async () => {})
    await run(30_000)
    expect(caption()).toBe(at)
    expect(playName()).toBe('Play')
    expect(pictures().length).toBeGreaterThan(0)
  })

  it('starts no clock for pictures that come while it is hidden, and plays when it is shown', async () => {
    let come: () => void = () => {}
    vi.mocked(loadPack).mockImplementation((name, theme) => new Promise((give) => { come = () => give(packOf(name, theme)) }))
    await redraw()
    await hidden()
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame')
    await act(async () => come())
    await run(30_000)
    expect(frames).not.toHaveBeenCalled()
    expect(pictures()).toHaveLength(0)
    expect(caption()).toBe(`Step 1 of ${first.steps.length}`)
    await redraw()
    await run(12_000)
    expect(Number(caption()!.split(' ')[1])).toBeGreaterThan(1)
  })
})

describe('a build without pictures, and a feature without steps', () => {
  it('shows the names, the steps and their words, and says where the pictures come from', async () => {
    vi.mocked(loadPack).mockResolvedValue(null)
    await open()
    expect(byId('guide-no-pictures').textContent).toBe(NO_PICTURES)
    expect(q('[role="img"]')).toBeNull()
    expect(pictures()).toHaveLength(0)
    expect(q('[data-testid="guide-play"]')).toBeNull()
    await press('guide-step-first-config-3')
    expect(caption()).toBe(`Step 3 of ${first.steps.length}`)
    expect(container.textContent).toContain(first.steps[2].says)
  })

  it('every feature of the 32 opens with its name, its line, its button and never an empty stage', async () => {
    await open()
    for (const n of GUIDE_NAMES) {
      await choose(n)
      await act(async () => {})
      const walk = GUIDE_WALKS[n]
      expect(heading()).toBe(walk.name)
      expect(byId('guide-view').textContent).toContain(walk.line)
      expect(byId('guide-open-real').textContent).toBe(walk.button.label)
      const stage = byId('guide-stage')
      if (walk.steps.length === 0) expect(stage.textContent, n).toBe(NO_PICTURES)
      else expect(stage.querySelector('img'), n).not.toBeNull()
    }
  })
})

describe('the list goes by the wheel', () => {
  it('has no bar of its own and a chevron where there is more', async () => {
    await open()
    const list = byId('guide-list')
    expect(list.className).toContain('slist')
    Object.defineProperties(list, { scrollHeight: { value: 2000, configurable: true }, clientHeight: { value: 500, configurable: true } })
    await act(async () => { list.dispatchEvent(new Event('scroll')) })
    expect(byId('list-edge-down')).toBeTruthy()
    expect(q('[data-testid="list-edge-up"]')).toBeNull()
  })
})

describe('the pictures\' addresses', () => {
  it('are files beside the page, which the window\'s policy lets it show', () => {
    expect(pictureUrl(`${hex(1)}.avif`, 'file:///C:/app/out/renderer/index.html')).toBe(`file:///C:/app/out/renderer/guide-pictures/${hex(1)}.avif`)
    const img = CSP_POLICY.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src'))!.split(' ')
    expect(img).toContain("'self'")
    expect(img).toContain('file:')
    expect(img).not.toContain('blob:')
  })

  it('takes a pack only where it fits its walk', async () => {
    const real = await vi.importActual<typeof import('../../../src/renderer/guide/pictures')>('../../../src/renderer/guide/pictures')
    const texts = (pack: unknown) => ({ './pictures/session-marks-dark.json': async () => pack })
    const good = packOf('session-marks')
    const n = good.steps.length
    expect(await real.loadPack('session-marks', 'dark', n, texts(good))).toBe(good)
    expect(await real.loadPack('session-marks', 'light', n, texts(good))).toBeNull()
    expect(await real.loadPack('session-marks', 'dark', n + 1, texts(good))).toBeNull()
    expect(await real.loadPack('session-marks', 'dark', n, texts({ ...good, images: [{ name: '../x.avif', bytes: 1 }] }))).toBeNull()
    expect(await real.loadPack('session-marks', 'dark', n, { './pictures/session-marks-dark.json': async () => { throw new Error('no file') } })).toBeNull()
  })
})

describe('the shadows', () => {
  it('are drawn from the app\'s shade, which a light theme thins', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/guide/guide.css'), 'utf8')
    expect(css).not.toMatch(/\bblack\b|rgba?\(\s*0[\s,]+0[\s,]+0|#000/)
    const shade = /rgb\(var\(--shade\) \/ calc\([.\d]+ \* var\(--shade-k\)\)\)/
    for (const rule of ['.fg-screen', '.fg-ptr', '.fg-ask .askbox-answer']) {
      const body = css.split('\n').find((line) => line.startsWith(`${rule} {`))
      expect(body, rule).toMatch(shade)
    }
  })
})

describe('the list of features', () => {
  // The row names are short enough for one line (guide-page.spec.ts measures that none is cut).
  it('keeps a name on one line and never fixes its row\'s height', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/guide/guide.css'), 'utf8')
    const rows = [...css.matchAll(/\.fg-nm \{([^}]*)\}/g)].map((m) => m[1])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0]).toMatch(/white-space: nowrap/)
    for (const row of rows) {
      expect(row, 'a fixed height lays a wrapped name over the rows beside it').not.toMatch(/(?<![-\w])height:/)
      expect(row).toMatch(/min-height:/)
    }
  })
})
