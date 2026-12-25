// @vitest-environment jsdom
/**
 * 2.1.3-beta.32, lane L16: review finding 1: the tab strip
 * hides its scrollbar as mockup v7 does, so it must also have what v7 draws
 * with it (.over, its overflow() and overRowHtml()): the strip fades at an
 * end with more behind it, a plain wheel turns it, the open tab is always
 * brought into view, and one button at its end counts the tabs out of sight,
 * carries the worst of them (an alert, then needs you, then a retry) and
 * lists them. Before this, with more tabs than fit, the ones past the edge
 * could not be reached by a bar or a plain wheel, and one that needed the
 * user gave no sign in the strip.
 *
 * jsdom lays nothing out, so the strip is laid out here: each tab 150px
 * wide in a 400px strip.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
import type { Session } from '../../../src/renderer/stores/sessionStore'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

const TAB_W = 150
const ROW_W = 400

// ── A laid-out strip ────────────────────────────────────────────────────────
const scrolled = new WeakMap<Element, number>()
/** A tab made wider than the rest (its words or a mark grew). */
const grown = new WeakMap<Element, number>()
const widthOf = (el: Element) => TAB_W + (grown.get(el) ?? 0)
const leftOf = (el: Element) => Array.from(el.parentElement?.children ?? []).slice(0, indexOf(el)).reduce((n, t) => n + widthOf(t), 0)
const saved: Record<string, PropertyDescriptor | undefined> = {}
const isRow = (el: Element) => el.classList?.contains('tab-row')
const isTab = (el: Element) => (el as HTMLElement).dataset?.tabKey !== undefined
const indexOf = (el: Element) => Array.from(el.parentElement?.children ?? []).indexOf(el)
/** Each measure of the strip reads its scroll width once, first. */
let measures = 0

beforeAll(() => {
  for (const k of ['scrollWidth', 'clientWidth', 'scrollLeft', 'offsetLeft', 'offsetWidth']) saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k)
  saved.rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { if (!isRow(this)) return 0; measures++; return Array.from(this.children).reduce((n: number, t) => n + widthOf(t as Element), 0) } })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return isRow(this) ? ROW_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'scrollLeft', { configurable: true, get() { return scrolled.get(this) ?? 0 }, set(v: number) { scrolled.set(this, Math.max(0, Math.min(v, (this as HTMLElement).scrollWidth - (this as HTMLElement).clientWidth))) } })
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get() { return isTab(this) ? leftOf(this) : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return isTab(this) ? widthOf(this) : 0 } })
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element) {
      if (isRow(this)) return { left: 0, right: ROW_W, top: 0, bottom: 38, width: ROW_W, height: 38, x: 0, y: 0, toJSON() {} }
      if (isTab(this) && this.parentElement) {
        const left = leftOf(this) - (scrolled.get(this.parentElement) ?? 0)
        return { left, right: left + widthOf(this), top: 7, bottom: 38, width: widthOf(this), height: 31, x: left, y: 7, toJSON() {} }
      }
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} }
    },
  })
})
afterAll(() => {
  for (const k of ['scrollWidth', 'clientWidth', 'scrollLeft', 'offsetLeft', 'offsetWidth']) {
    delete (HTMLElement.prototype as any)[k]
    if (saved[k]) Object.defineProperty(HTMLElement.prototype, k, saved[k]!)
  }
  if (saved.rect) Object.defineProperty(Element.prototype, 'getBoundingClientRect', saved.rect)
})

function makeSession(id: string, over: Partial<Session> = {}): Session {
  return { id, label: `Tab ${id}`, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...over } as Session
}

let container: HTMLDivElement
let root: Root
const onActivateSession = vi.fn()

beforeEach(() => {
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  onActivateSession.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const six = (over: Record<string, Partial<Session>> = {}) => ['s1', 's2', 's3', 's4', 's5', 's6'].map((id) => makeSession(id, over[id]))
const render = (sessions: Session[], active = 's1', view: 'sessions' | 'memory' = 'sessions') => {
  useSessionStore.setState({ sessions, activeSessionId: active, renamingSessionId: null })
  act(() => { root.render(<TabBar activeView={view} openPageTabs={[]} pinnedPages={[]} onActivateSession={onActivateSession} onActivatePage={() => {}} onClosePage={() => {}} onPinPage={() => {}} />) })
}
const over = () => container.querySelector('[data-testid="tab-over"]') as HTMLButtonElement
const row = () => container.querySelector('[data-testid="tab-row"]') as HTMLElement

describe('the tabs that do not fit (mockup v7 .over; review finding 1)', () => {
  it('counts the tabs out of sight at the strip\'s end, and fades the end with more behind it', () => {
    render(six())
    // 400px of strip shows two tabs of 150px; the third is cut by 50px, past the 10px slack.
    expect(over().hasAttribute('data-off')).toBe(false)
    expect(container.querySelector('[data-testid="tab-over-count"]')!.textContent).toBe('4')
    expect(over().getAttribute('aria-label')).toBe('More tabs')
    expect(row().hasAttribute('data-fade-right')).toBe(true)
    expect(row().hasAttribute('data-fade-left')).toBe(false)
  })

  it('is gone, and out of the keys\' way, while every tab is in view', () => {
    render(six().slice(0, 2))
    expect(over().hasAttribute('data-off')).toBe(true)
    expect(over().tabIndex).toBe(-1)
    expect(row().hasAttribute('data-fade-right')).toBe(false)
  })

  it('a tab out of sight that needs the user: the count is amber and beats, and says so', () => {
    render(six({ s5: { needsAttention: true } }))
    expect(over().getAttribute('data-attention')).toBe('true')
    expect(over().getAttribute('aria-label')).toBe('More tabs, needs you')
    const n = container.querySelector('[data-testid="tab-over-count"]')!
    expect(n.className.split(' ')).toContain('tab-toast-beat')
    expect(n.querySelector('svg')).not.toBeNull()
  })

  it('an alert out of sight outranks needs you; needs you outranks a retry', () => {
    render(six({ s4: { needsAttention: true }, s6: { status: 'error' } }))
    expect(over().getAttribute('data-alert')).toBe('error')
    expect(over().hasAttribute('data-attention')).toBe(false)
    expect(over().getAttribute('aria-label')).toBe('More tabs, error')
    render(six({ s4: { needsAttention: true }, s6: { watchdog: { status: 'waiting', waitUntil: null, gaveUp: false } as Session['watchdog'] } }))
    expect(over().getAttribute('data-attention')).toBe('true')
    expect(over().hasAttribute('data-alert')).toBe(false)
  })

  it('lists them, each with its tab\'s mark; a row opens its tab and the list closes', () => {
    render(six({ s5: { needsAttention: true }, s6: { status: 'disconnected' } }))
    act(() => { over().click() })
    expect(over().getAttribute('aria-expanded')).toBe('true')
    const items = Array.from(document.querySelectorAll('[data-testid="tab-over-item"]')) as HTMLElement[]
    expect(items.map((i) => i.querySelector('.tab-over-nm')!.textContent)).toEqual(['Tab s3', 'Tab s4', 'Tab s5', 'Tab s6'])
    expect(items[2].querySelector('[data-testid="tab-over-need"]')).not.toBeNull()
    expect(items[3].querySelector('[data-testid="tab-over-alert"]')!.getAttribute('aria-label')).toBe('Disconnected')
    expect(document.activeElement).toBe(items[0])
    act(() => { items[2].click() })
    expect(onActivateSession).toHaveBeenCalledWith('s5')
    expect(document.querySelector('[data-testid="tab-over-menu"]')).toBeNull()
  })

  it('the list closes when Tab leaves it, and the keys go on from its button', () => {
    render(six())
    act(() => { over().click() })
    const items = () => Array.from(document.querySelectorAll('[data-testid="tab-over-item"]')) as HTMLElement[]
    expect(document.querySelector('[data-testid="tab-over-menu"]')).not.toBeNull()
    act(() => { items()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    expect(document.querySelector('[data-testid="tab-over-menu"]')).toBeNull()
    expect(over().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(over())
  })

  it('the list closes on a press outside it, which reaches nothing, and on Escape, which gives the keys back to its button', () => {
    render(six())
    const outside = document.createElement('button')
    const pressed = vi.fn()
    outside.addEventListener('mousedown', pressed)
    document.body.appendChild(outside)
    const menu = () => document.querySelector('[data-testid="tab-over-menu"]')
    act(() => { over().click() })
    expect(menu()).not.toBeNull()
    act(() => { outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
    expect(menu()).toBeNull()
    expect(pressed).not.toHaveBeenCalled()
    act(() => { outside.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true })) })
    act(() => { over().click() })
    expect(menu()).not.toBeNull()
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(over())
    outside.remove()
  })

  it('the open tab is always brought into view', () => {
    render(six(), 's6')
    // Its right edge (900px) less the strip (400px), 34px in from the edge
    // (clear of the 28px fade) but never past the strip's end.
    expect(row().scrollLeft).toBe(6 * TAB_W - ROW_W)
    expect(row().hasAttribute('data-fade-left')).toBe(true)
    expect(row().hasAttribute('data-fade-right')).toBe(false)
    // The four before it are out of sight now (the fourth is cut by 50px).
    expect(container.querySelector('[data-testid="tab-over-count"]')!.textContent).toBe('4')
  })

  it('a middle tab is brought in clear of the 28px edge fade, from either side', () => {
    // The fade is 28px wide (the stylesheet test below), and the open tab's
    // close button and alert mark sit at its outer end: a tab stopping short of
    // 28px would have them under the mask (v7 reveal(): 34px).
    const clear = (key: string) => {
      const r = (container.querySelector(`[data-tab-key="${key}"]`) as HTMLElement).getBoundingClientRect()
      expect(r.left).toBeGreaterThanOrEqual(28)
      expect(r.right).toBeLessThanOrEqual(ROW_W - 28)
    }
    // From the start of the strip, forward to the third tab.
    render(six(), 's3')
    expect(row().scrollLeft).toBe(3 * TAB_W - ROW_W + 34)
    clear('s3')
    // From its end, back to the third tab.
    render(six(), 's6')
    expect(row().scrollLeft).toBe(6 * TAB_W - ROW_W)
    render(six(), 's3')
    expect(row().scrollLeft).toBe(2 * TAB_W - 34)
    clear('s3')
  })

  it('a plain wheel turns the strip', () => {
    render(six())
    act(() => { row().dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true })) })
    expect(row().scrollLeft).toBe(120)
  })

  it('the stylesheet: no bar, the fade at each end, the count\'s colours', () => {
    const tabRow = /\n\.tab-row \{([^}]*)\}/.exec(CSS)![1]
    expect(tabRow).toContain('scrollbar-width: none')
    expect(tabRow).toContain('mask-image: linear-gradient(90deg, transparent, #000 var(--fl), #000 calc(100% - var(--fr)), transparent)')
    expect(CSS).toContain('.tab-row[data-fade-left] { --fl: 28px; }')
    expect(CSS).toContain('.tab-row[data-fade-right] { --fr: 28px; }')
    expect(CSS).toContain('.tab-over[data-off] { opacity: 0; visibility: hidden; pointer-events: none;')
    expect(CSS).toContain('.tab-over[data-attention="true"] .tab-over-n { color: var(--need-ink); background-color: var(--need-fill); }')
    expect(CSS).toContain('.tab-over:is([data-alert="error"], [data-alert="gaveup"], [data-alert="disconnected"]) .tab-over-n { color: var(--surface-panel); background-color: var(--status-danger); }')
  })
})

const nextFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))) })

// 2.1.3-beta.43: the strip is measured when its tabs change (before the paint) and when it or a tab changes size (the
// observers), and not after every draw.
describe('the strip is measured when its tabs or their sizes change, not after every draw', () => {
  const counted = () => container.querySelector('[data-testid="tab-over-count"]')!.textContent

  it('a draw that changes none of its tabs measures nothing', async () => {
    render(six())
    await nextFrame()
    const before = measures
    // A draw: one tab's words change, and no tab comes, goes or moves.
    render(six({ s2: { customName: 'Renamed' } }))
    await nextFrame()
    expect(container.querySelector('[data-tab-key="s2"]')!.textContent).toContain('Renamed')
    expect(measures).toBe(before)
  })

  // With a page in front no tab is brought into view, so nothing but the strip's own measure of its tabs counts the new one
  // before a frame; a frame later is one paint with the old count.
  it('counts a new tab in the draw that adds it, before any frame', () => {
    render(six().slice(0, 2), 's1', 'memory')
    expect(over().hasAttribute('data-off')).toBe(true)
    render(six().slice(0, 3), 's1', 'memory')
    expect(counted()).toBe('1')
  })

  it('lists the tabs now out of sight after a reorder alone, in the same draw', () => {
    render(six())
    const [s1, s2, s3, s4, s5, s6] = six()
    render([s5, s6, s1, s2, s3, s4])
    act(() => { over().click() })
    const listed = Array.from(document.querySelectorAll('[data-testid="tab-over-item"] .tab-over-nm')).map((n) => n.textContent)
    expect(listed).toEqual(['Tab s1', 'Tab s2', 'Tab s3', 'Tab s4'])
  })
})

// A status tick no longer draws the strip, so a tab that grows with the strip not drawn again (its words, or a mark that
// draws itself) is measured by watching each tab, not only the strip.
describe('a tab that grows while the strip is not drawn again is measured', () => {
  const watched = new Map<Element, () => void>()
  let before: unknown
  beforeEach(() => {
    watched.clear()
    before = (globalThis as any).ResizeObserver
    ;(globalThis as any).ResizeObserver = class {
      constructor(private cb: () => void) {}
      observe(el: Element) { watched.set(el, this.cb) }
      unobserve(el: Element) { watched.delete(el) }
      disconnect() { for (const [el, cb] of watched) if (cb === this.cb) watched.delete(el) }
    }
  })
  afterEach(() => { (globalThis as any).ResizeObserver = before })

  const tabEls = () => Array.from(row().children) as HTMLElement[]
  /** The tab's size changed: its observer is told, as the browser tells it. */
  async function grow(el: HTMLElement, by: number): Promise<void> {
    grown.set(el, by)
    watched.get(el)?.()
    await nextFrame()
  }

  it('counts the tab its growth pushes out of sight', async () => {
    render(six().slice(0, 2))
    expect(over().hasAttribute('data-off')).toBe(true)
    await grow(tabEls()[0], 200)
    expect(over().hasAttribute('data-off')).toBe(false)
    expect(container.querySelector('[data-testid="tab-over-count"]')!.textContent).toBe('1')
  })

  it('keeps watching a renamed tab, and counts the growth its new words bring', async () => {
    render(six().slice(0, 2))
    const first = tabEls()[0]
    act(() => { useSessionStore.getState().renameSession('s1', 'A name much longer than the one before') })
    expect(first.textContent).toContain('A name much longer')
    expect(tabEls()[0]).toBe(first)
    await grow(first, 200)
    expect(container.querySelector('[data-testid="tab-over-count"]')!.textContent).toBe('1')
  })

  it('watches a tab opened after the strip was mounted, and stops watching one that closed', async () => {
    render(six().slice(0, 2))
    render(six().slice(0, 3))
    await nextFrame()
    expect(tabEls()).toHaveLength(3)
    expect(tabEls().every((t) => watched.has(t))).toBe(true)
    const gone = tabEls()[2]
    render(six().slice(0, 2))
    await nextFrame()
    expect(watched.has(gone)).toBe(false)
  })
})
