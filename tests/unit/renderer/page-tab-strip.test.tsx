// @vitest-environment jsdom
/**
 * The page tabs in the strip (2.1.3-beta.40, One page tab, PR 2): the pages
 * share ONE tab at the right end of the strip, in a block of their own after
 * More tabs, never in the scrolling row; the pinned pages are tabs of their own
 * left of it; a right-click on a page tab opens menu 43, Page tab: Pin tab (or
 * Unpin tab), then Close.
 *
 * jsdom lays nothing out, so the strip is laid out as tab-overflow.test.tsx lays
 * it out: each tab 150px wide in a 400px row. The harness below wires TabBar and
 * the page panes to the page-tabs reducer exactly as App.tsx does (App is too
 * large to mount in jsdom; machines-focus.test.tsx and page-hidden-idle.test.tsx
 * pin its text, and tests/e2e/views.spec.ts drives the real one).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import React, { act, useReducer, useState } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { usePageCloseEffect } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { NO_PAGE_TABS, pageTabsReducer, tabs, viewAfterClose } = await import('../../../src/renderer/page-tabs')
const { PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { ViewType } from '../../../src/renderer/types/views'
import type { PageTabs, PageView } from '../../../src/renderer/page-tabs'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

// ── A laid-out strip (as tab-overflow.test.tsx) ─────────────────────────────
const TAB_W = 150
const ROW_W = 400
const scrolled = new WeakMap<Element, number>()
const saved: Record<string, PropertyDescriptor | undefined> = {}
const isRow = (el: Element) => el.classList?.contains('tab-row')
const isTab = (el: Element) => (el as HTMLElement).dataset?.tabKey !== undefined
const indexOf = (el: Element) => Array.from(el.parentElement?.children ?? []).indexOf(el)

beforeAll(() => {
  for (const k of ['scrollWidth', 'clientWidth', 'scrollLeft', 'offsetLeft', 'offsetWidth']) saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k)
  saved.rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return isRow(this) ? this.children.length * TAB_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return isRow(this) ? ROW_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'scrollLeft', { configurable: true, get() { return scrolled.get(this) ?? 0 }, set(v: number) { scrolled.set(this, Math.max(0, Math.min(v, (this as HTMLElement).scrollWidth - (this as HTMLElement).clientWidth))) } })
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get() { return isTab(this) ? indexOf(this) * TAB_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return isTab(this) ? TAB_W : 0 } })
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element) {
      if (isRow(this)) return { left: 0, right: ROW_W, top: 0, bottom: 38, width: ROW_W, height: 38, x: 0, y: 0, toJSON() {} }
      if (isTab(this) && this.parentElement) {
        const left = indexOf(this) * TAB_W - (scrolled.get(this.parentElement) ?? 0)
        return { left, right: left + TAB_W, top: 7, bottom: 38, width: TAB_W, height: 31, x: left, y: 7, toJSON() {} }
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

// ── The harness: TabBar and the page panes, wired as App wires them ─────────
/** What the harness shows the test, and the pages whose close effects ran, in order. */
const probe = {
  view: 'sessions' as ViewType,
  pages: NO_PAGE_TABS as PageTabs,
  setView: (_v: ViewType): void => {},
  closed: [] as string[],
}

function PageProbe({ name }: { name: string }) {
  usePageCloseEffect(() => { probe.closed.push(name) })
  return <div data-testid={`probe-${name}`} />
}

function Harness() {
  const [view, setViewRaw] = useState<ViewType>('sessions')
  const [pages, dispatchPages] = useReducer(pageTabsReducer, NO_PAGE_TABS)
  const openPageTabs = tabs(pages)
  probe.view = view
  probe.pages = pages
  probe.setView = (v) => { setViewRaw(v); if (v !== 'sessions') dispatchPages({ type: 'open', page: v }) }
  const closePageTab = (v: PageView) => { dispatchPages({ type: 'close', page: v }); setViewRaw((cur) => viewAfterClose(cur, v)) }
  return (
    <>
      <TabBar
        activeView={view}
        openPageTabs={openPageTabs}
        pinnedPages={pages.pinned}
        onActivateSession={(id) => { useSessionStore.getState().setActiveSession(id); setViewRaw('sessions') }}
        onActivatePage={(v) => probe.setView(v)}
        onClosePage={closePageTab}
        onPinPage={(v) => dispatchPages({ type: 'pin', page: v })}
        onUnpinPage={(v) => dispatchPages({ type: 'unpin', page: v, shown: view === v })}
      />
      {openPageTabs.map((v) => (
        <PageHost key={`page-pane:${v}`} shown={view === v}><PageProbe name={v} /></PageHost>
      ))}
    </>
  )
}

function makeSession(id: string): Session {
  return { id, label: `Tab ${id}`, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' } as Session
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(window as any).electronAPI = new Proxy({}, { get: () => new Proxy(() => Promise.resolve(undefined), { get: () => () => Promise.resolve(undefined) }) })
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  probe.closed = []
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.innerHTML = ''
  delete (window as any).electronAPI
})

const mount = (sessions: number) => {
  useSessionStore.setState({ sessions: Array.from({ length: sessions }, (_, i) => makeSession(`s${i + 1}`)), activeSessionId: 's1', renamingSessionId: null })
  act(() => { root.render(<Harness />) })
}
const open = (v: ViewType) => act(() => { probe.setView(v) })
const $ = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const strip = () => container.querySelector('.tab-strip') as HTMLElement
const row = () => $('tab-row') as HTMLElement
const pageTabs = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="page-tab"]'))
const pageNames = () => pageTabs().map((t) => t.dataset.page)
const rightClick = async (el: Element) => {
  await act(async () => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 12, button: 2 })) })
}
const menuLines = (id: string) => Array.from($(id)?.querySelectorAll('[role="menuitem"]') ?? []).map((e) => e.textContent?.trim())
const press = async (id: string) => { await act(async () => { $(id)!.click() }) }
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }

describe('the page tabs have a block of their own at the strip\'s right edge', () => {
  it('after More tabs, outside the scrolling row: [row] [More tabs] [page tabs]', () => {
    mount(2)
    open('tokenomics')
    expect(Array.from(strip().children).map((c) => (c as HTMLElement).dataset.testid ?? c.className)).toEqual(['tab-row', 'tab-over', 'tab-pages'])
    const block = $('tab-pages')!
    expect(block.contains($('page-tab'))).toBe(true)
    expect(row().contains($('page-tab'))).toBe(false)
    // The row holds the session tabs and nothing else.
    expect(Array.from(row().children).map((c) => (c as HTMLElement).dataset.tabKey)).toEqual(['s1', 's2'])
  })

  it('no block while no page is open', () => {
    mount(2)
    expect($('tab-pages')).toBeNull()
    expect(pageTabs()).toHaveLength(0)
  })

  it('the strip scrolled to its far end and to its start shows the page tab both times', () => {
    mount(6)
    open('logs')
    // Scrolled to the far end.
    act(() => { row().scrollLeft = 9999; row().dispatchEvent(new Event('scroll')) })
    expect(row().scrollLeft).toBe(6 * TAB_W - ROW_W)
    expect(pageNames()).toEqual(['logs'])
    expect(row().contains(pageTabs()[0])).toBe(false)
    // And back to its start.
    act(() => { row().scrollLeft = 0; row().dispatchEvent(new Event('scroll')) })
    expect(row().scrollLeft).toBe(0)
    expect(pageNames()).toEqual(['logs'])
    expect(row().contains(pageTabs()[0])).toBe(false)
    // The page tab is in the block that does not scroll.
    expect($('tab-pages')!.parentElement).toBe(strip())
  })

  it('More tabs never lists a page, and never counts one', async () => {
    mount(6)
    open('logs')
    // The strip's row shows two of six session tabs; four are out of sight, the page tab is not among them.
    expect($('tab-over-count')!.textContent).toBe('4')
    await act(async () => { $('tab-over')!.click() })
    const items = Array.from(document.querySelectorAll('[data-testid="tab-over-item"]'))
    expect(items.map((i) => i.querySelector('.tab-over-nm')!.textContent)).toEqual(['Tab s3', 'Tab s4', 'Tab s5', 'Tab s6'])
    expect(document.querySelector('[data-testid="tab-over-menu"] [data-page]')).toBeNull()
    expect(document.querySelector('[data-testid="tab-over-menu"]')!.textContent).not.toContain(PAGE_TAB_META.logs!.label)
  })

  it('a page tab never makes the row a tab longer: with every session in view the count stays off', () => {
    mount(2)
    open('logs'); open('settings'); open('memory')
    expect($('tab-over')!.hasAttribute('data-off')).toBe(true)
  })
})

describe('opening a page', () => {
  it('opening three pages leaves one page tab, showing the last', () => {
    mount(2)
    open('insights'); open('tokenomics'); open('logs')
    expect(pageNames()).toEqual(['logs'])
    expect(pageTabs()[0].getAttribute('aria-current')).toBe('page')
    expect(probe.view).toBe('logs')
  })

  it('the page tab keeps today\'s parts: testid, data-page, aria-current, its icon and label from PAGE_TAB_META, the close button its next sibling', () => {
    mount(2)
    open('tokenomics')
    const tab = pageTabs()[0]
    expect(tab.getAttribute('data-page')).toBe('tokenomics')
    expect(tab.getAttribute('aria-label')).toBe(PAGE_TAB_META.tokenomics!.label)
    expect(tab.querySelector('.tab-ico')).not.toBeNull()
    expect(tab.querySelector('.tab-nm')!.textContent).toBe('Tokenomics')
    const close = tab.nextElementSibling as HTMLElement
    expect(close.tagName).toBe('BUTTON')
    expect(close.getAttribute('aria-label')).toBe('Close Tokenomics')
    // The wrapper carries the tab's look and the page, as before.
    expect(tab.parentElement!.classList.contains('tab')).toBe(true)
    expect(tab.parentElement!.getAttribute('data-page')).toBe('tokenomics')
  })

  it('the page it replaced is closed: its page host goes, and its close effects run once', async () => {
    mount(2)
    open('insights')
    await settle()
    expect($('probe-insights')).not.toBeNull()
    open('tokenomics')
    await settle()
    expect($('probe-insights')).toBeNull()
    expect($('probe-tokenomics')).not.toBeNull()
    expect(probe.closed).toEqual(['insights'])
  })

  it('a page left for a session is kept, not closed: its close effects do not run at a hide', async () => {
    mount(2)
    open('insights')
    await settle()
    await act(async () => { (document.querySelector('[data-testid="session-tab"]') as HTMLElement).click() })
    await settle()
    expect(probe.view).toBe('sessions')
    expect(pageNames()).toEqual(['insights'])
    expect($('probe-insights')).not.toBeNull()
    expect(probe.closed).toEqual([])
  })

  it('the close button closes the page tab and the sessions show; its close effects run', async () => {
    mount(2)
    open('logs')
    await settle()
    await act(async () => { (pageTabs()[0].nextElementSibling as HTMLElement).click() })
    await settle()
    expect(pageNames()).toEqual([])
    expect(probe.view).toBe('sessions')
    expect(probe.closed).toEqual(['logs'])
  })
})

describe('menu 43, Page tab', () => {
  it('right-click on the page tab: Pin tab, then Close; nothing is activated by it', async () => {
    mount(2)
    open('tokenomics')
    await act(async () => { (document.querySelector('[data-testid="session-tab"]') as HTMLElement).click() })
    expect(probe.view).toBe('sessions')
    await rightClick(pageTabs()[0])
    expect($('page-tab-menu')).not.toBeNull()
    expect(menuLines('page-tab-menu')).toEqual(['Pin tab', 'Close'])
    expect($('page-tab-menu')!.hasAttribute('data-item-menu')).toBe(true)
    // A right-click chooses nothing: the page stays where it was.
    expect(probe.view).toBe('sessions')
    expect($('tab-menu')).toBeNull()
  })

  it('on a pinned tab: Unpin tab, then Close', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    expect($('page-tab-menu')).toBeNull()
    await rightClick(pageTabs()[0])
    expect(menuLines('page-tab-menu')).toEqual(['Unpin tab', 'Close'])
  })

  it('a session tab keeps its own menu (10): Rename, Close session', async () => {
    mount(2)
    await rightClick(document.querySelector('[data-testid="session-tab"]')!)
    expect($('tab-menu')).not.toBeNull()
    expect($('page-tab-menu')).toBeNull()
  })

  it('Pin tab: the page is a tab of its own, still shown, and the page tab is gone until the next page opens', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    expect(pageNames()).toEqual(['tokenomics'])
    expect(pageTabs()[0].parentElement!.hasAttribute('data-pinned')).toBe(true)
    expect(pageTabs()[0].getAttribute('aria-current')).toBe('page')
    expect(probe.pages).toEqual({ page: null, pinned: ['tokenomics'] })
    // The next page opens in a page tab beside it, after it.
    open('logs')
    expect(pageNames()).toEqual(['tokenomics', 'logs'])
    expect(pageTabs().map((t) => t.parentElement!.hasAttribute('data-pinned'))).toEqual([true, false])
    expect(probe.view).toBe('logs')
  })

  it('a pinned page stays while the page tab changes: three pages opened after it close in turn, and the page tab shows the last', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('insights'); open('logs'); open('memory')
    await settle()
    expect(pageNames()).toEqual(['tokenomics', 'memory'])
    expect(probe.pages).toEqual({ page: 'memory', pinned: ['tokenomics'] })
    expect(probe.closed).toEqual(['insights', 'logs'])
  })

  it('Unpin tab on the page on screen: it moves into the page tab, and the page that tab held closes', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('logs')
    await settle()
    // The pinned page is on screen; unpin it.
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-unpin')
    await settle()
    expect(pageNames()).toEqual(['tokenomics'])
    expect(pageTabs()[0].parentElement!.hasAttribute('data-pinned')).toBe(false)
    expect(probe.view).toBe('tokenomics')
    expect(probe.closed).toEqual(['logs'])
  })

  it('Unpin tab on a pinned page that is not on screen: it closes, and the page tab is left as it was', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('logs')
    await settle()
    expect(probe.view).toBe('logs')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-unpin')
    await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.view).toBe('logs')
    expect(probe.closed).toEqual(['tokenomics'])
  })

  it('Close closes the page, and the sessions show when it was on screen', async () => {
    mount(2)
    open('logs')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-close')
    await settle()
    expect(pageNames()).toEqual([])
    expect(probe.view).toBe('sessions')
  })

  it('Close on a pinned page that is not on screen leaves the view where it is', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('logs')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-close')
    await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.view).toBe('logs')
  })
})

describe('nothing closes by itself', () => {
  it('an hour of fake time later every tab is still open', async () => {
    vi.useFakeTimers()
    try {
      mount(2)
      open('tokenomics')
      await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
      open('logs')
      await settle()
      await act(async () => { vi.advanceTimersByTime(60 * 60 * 1000) })
      await settle()
      expect(pageNames()).toEqual(['tokenomics', 'logs'])
      expect(probe.closed).toEqual([])
      expect(probe.view).toBe('logs')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the stylesheet', () => {
  it('the block\'s rule, .tab-pages, sits beside .tab-strip, and the block does not scroll', () => {
    expect(CSS.match(/\n\.tab-pages \{/g)).toHaveLength(1)
    // Beside it: only comment lines between the strip's rule and the block's.
    const lines = CSS.split('\n')
    const at = lines.findIndex((l) => l.startsWith('.tab-strip {'))
    expect(at).toBeGreaterThan(0)
    let next = at + 1
    while (next < lines.length && (lines[next].startsWith('/*') || lines[next].startsWith('   ') || lines[next].trim() === '')) next++
    expect(lines[next].startsWith('.tab-pages {'), 'the rule after .tab-strip and its comment').toBe(true)
    const rule = /\n\.tab-pages \{([^}]*)\}/.exec(CSS)![1]
    expect(rule).toContain('display: flex')
    expect(rule).not.toMatch(/overflow-x: auto|overflow: auto|scrollbar/)
  })
})
