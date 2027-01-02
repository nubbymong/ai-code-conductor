// @vitest-environment jsdom
/**
 * The page tabs in the strip (2.1.3-beta.40, One page tab, PR 2): the pages
 * share ONE tab at the right end of the strip, in a block of their own after
 * More tabs, never in the scrolling row; the pinned pages are tabs of their own
 * left of it; a right-click on a page tab opens menu 43, Page tab: Pin tab then
 * Close on the page tab, and Close alone on a pinned one (there is no Unpin). A
 * page that holds unfinished work is kept as a pin when another page opens.
 *
 * jsdom lays nothing out, so the strip is laid out as tab-overflow.test.tsx lays
 * it out: each tab 150px wide in a 400px row. The harness below wires TabBar and
 * the page panes through usePageTabs, the one hook App.tsx uses for the page
 * tabs (App is too large to mount in jsdom; machines-focus.test.tsx and
 * page-hidden-idle.test.tsx pin its text, and tests/e2e/views.spec.ts drives the
 * real one). The widths the stylesheet gives the block are measured in a browser
 * by tests/e2e/sidebar-refresh.spec.ts; here the rule is pinned as text.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import React, { act, useState, useSyncExternalStore } from 'react'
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
const { usePageCloseEffect, usePageKeep } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { NO_PAGE_TABS } = await import('../../../src/renderer/page-tabs')
const { usePageTabs } = await import('../../../src/renderer/hooks/usePageTabs')
const { PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { ViewType } from '../../../src/renderer/types/views'
import type { PageTabs } from '../../../src/renderer/page-tabs'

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

/** The pages the test says hold unfinished work (a part-filled form, a running sign-in): each probe keeps its page while it is told to. */
const keeping = new Set<string>()
const keepListeners = new Set<() => void>()
const setKeeping = (name: string, on: boolean): void => {
  if (on) keeping.add(name); else keeping.delete(name)
  keepListeners.forEach((l) => l())
}

/**
 * What a probe holds in its own state, by the page's name: a field typed (set),
 * and a bar with a sign-in under way that can leave (bar). These change from
 * inside the page, as the Feature Guide's question and the Accounts bar do, so
 * they can end in the very step the page leaves, or while it is hidden.
 */
const own: Record<string, { set: (on: boolean) => void; bar: (on: boolean) => void }> = {}

/** A part that holds work for as long as it is there (the Accounts bar's add). */
function BarProbe() {
  usePageKeep(true)
  return <span data-testid="bar-probe" />
}

function PageProbe({ name }: { name: string }) {
  usePageCloseEffect(() => { probe.closed.push(name) })
  const holds = useSyncExternalStore((l) => { keepListeners.add(l); return () => { keepListeners.delete(l) } }, () => keeping.has(name))
  const [typed, setTyped] = useState(false)
  const [bar, setBar] = useState(false)
  own[name] = { set: setTyped, bar: setBar }
  usePageKeep(holds || typed)
  return <div data-testid={`probe-${name}`}>{bar ? <BarProbe /> : null}</div>
}

function Harness() {
  const { view, pages, openPageTabs, panes, show, close, pin, keep, keepReader } = usePageTabs()
  probe.view = view
  probe.pages = pages
  probe.setView = show
  return (
    <>
      <TabBar
        activeView={view}
        openPageTabs={openPageTabs}
        pinnedPages={pages.pinned}
        onActivateSession={(id) => { useSessionStore.getState().setActiveSession(id); show('sessions') }}
        onActivatePage={show}
        onClosePage={close}
        onPinPage={pin}
      />
      <div data-testid="panes">
        {panes.map((v) => (
          <PageHost key={`page-pane:${v}`} shown={view === v} onKept={(on) => keep(v, on)} onKeptReader={(read) => keepReader(v, read)}><PageProbe name={v} /></PageHost>
        ))}
      </div>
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
  keeping.clear()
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

  it('on a pinned tab: Close alone (a pinned page leaves by Close; there is no Unpin)', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    expect($('page-tab-menu')).toBeNull()
    await rightClick(pageTabs()[0])
    expect(menuLines('page-tab-menu')).toEqual(['Close'])
    expect($('page-tab-menu-unpin')).toBeNull()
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

describe('a pinned tab says so, and the block has a name', () => {
  it('a pinned tab reads "<page>, pinned" to a screen reader and in its tooltip; the page tab reads the page\'s name', async () => {
    mount(2)
    open('tokenomics')
    expect(pageTabs()[0].getAttribute('aria-label')).toBe('Tokenomics')
    expect(pageTabs()[0].getAttribute('title')).toBe('Tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('logs')
    const [pinned, page] = pageTabs()
    expect(pinned.getAttribute('aria-label')).toBe('Tokenomics, pinned')
    expect(pinned.getAttribute('title')).toBe('Tokenomics, pinned')
    expect(page.getAttribute('aria-label')).toBe('Transcripts')
    // The close buttons name the page alone, as before.
    expect((pinned.nextElementSibling as HTMLElement).getAttribute('aria-label')).toBe('Close Tokenomics')
  })

  it('the block is a group with a name', () => {
    mount(2)
    open('tokenomics')
    expect($('tab-pages')!.getAttribute('role')).toBe('group')
    expect($('tab-pages')!.getAttribute('aria-label')).toBe('Pages')
  })
})

describe('the panes of the pages stay where they are in the page', () => {
  // A pane taken out of the DOM and put back has its scroll set to the top by the browser.
  it('pinning a page, and a page kept by another opening, move no pane: not one is taken out of the page', async () => {
    mount(2)
    open('tokenomics')
    await rightClick(pageTabs()[0]); await press('page-tab-menu-pin')
    open('logs')
    await settle()
    const probeOf = (name: string) => $(`probe-${name}`)!.parentElement!
    const tokenomics = probeOf('tokenomics')
    const logs = probeOf('logs')
    // A record of every time a pane is taken out of the page.
    const removed: Node[] = []
    const watch = new MutationObserver((records) => { for (const r of records) r.removedNodes.forEach((n) => removed.push(n)) })
    watch.observe($('panes')!, { childList: true })
    await rightClick(pageTabs()[1]); await press('page-tab-menu-pin')
    setKeeping('memory', true)
    open('memory')
    await settle()
    open('insights')
    await settle()
    watch.disconnect()
    // Memory held work, so it is a pin now; the strip's order is the pins' order, the panes' the pages' own.
    expect(pageNames()).toEqual(['tokenomics', 'logs', 'memory', 'insights'])
    expect(probeOf('tokenomics')).toBe(tokenomics)
    expect(probeOf('logs')).toBe(logs)
    expect(removed).toEqual([])
  })

  it('App draws the panes from the hook\'s fixed order, not the strip\'s', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toMatch(/\{panes\.map\(\(v\) => \{/)
    expect(app).not.toMatch(/openPageTabs\.map\(\(v\) => \{/)
    expect(app).toMatch(/const \{ view, pages, openPageTabs, panes, show, close: closePageTab, pin: pinPageTab, keep: keepPage, keepReader: keepPageReader \} = usePageTabs\(\)/)
    // The strip is handed the hook's own functions, and each page pane says whether it holds unfinished work.
    expect(app).toMatch(/onClosePage=\{closePageTab\}/)
    expect(app).toMatch(/onPinPage=\{pinPageTab\}/)
    expect(app).toMatch(/onActivatePage=\{\(v\) => setView\(v\)\}/)
    expect(app).toMatch(/<PageHost key=\{`page-pane:\$\{v\}`\} shown=\{pageShown\} onKept=\{\(on\) => keepPage\(v, on\)\} onKeptReader=\{\(read\) => keepPageReader\(v, read\)\}>/)
    expect(app).not.toMatch(/unpin/i)
  })
})

// A page with unfinished work (a part-filled form, a running sign-in) is not
// replaced and closed by the next page: it is kept as a tab of its own, through
// the pin, with no dialog. Review round 2, finding 1: replacing it lost the
// form and cancelled the sign-in, which on several tabs it never did.
describe('a page that holds unfinished work is kept as a tab of its own when another page opens', () => {
  const tell = async (name: string, on: boolean) => { await act(async () => { setKeeping(name, on) }); await settle() }
  const isPinned = (i: number) => pageTabs()[i].parentElement!.hasAttribute('data-pinned')

  it('it is pinned, the new page takes the page tab and is shown, and nothing of the kept page closes', async () => {
    mount(2)
    open('machines'); await settle()
    await tell('machines', true)
    open('logs'); await settle()
    expect(pageNames()).toEqual(['machines', 'logs'])
    expect([isPinned(0), isPinned(1)]).toEqual([true, false])
    expect(probe.view).toBe('logs')
    expect(probe.pages).toEqual({ page: 'logs', pinned: ['machines'] })
    expect($('probe-machines'), 'its pane is still there, with its state').not.toBeNull()
    expect(probe.closed).toEqual([])
  })

  it('a page that holds nothing is replaced and closed, as before', async () => {
    mount(2)
    open('machines'); await settle()
    open('logs'); await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.closed).toEqual(['machines'])
  })

  it('a page that stopped holding work while it was shown is replaced', async () => {
    mount(2)
    open('machines'); await settle()
    await tell('machines', true)
    await tell('machines', false)
    open('logs'); await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.closed).toEqual(['machines'])
  })

  it('a hide does not let go of it: switched to a session, then another page opened, it is still kept', async () => {
    mount(2)
    open('settings'); await settle()
    await tell('settings', true)
    await act(async () => { (document.querySelector('[data-testid="session-tab"]') as HTMLElement).click() })
    await settle()
    expect(probe.view).toBe('sessions')
    open('logs'); await settle()
    expect(pageNames()).toEqual(['settings', 'logs'])
    expect(isPinned(0)).toBe(true)
    expect(probe.closed).toEqual([])
  })

  it('a pinned tab, kept or pinned by the user, has one menu entry: Close', async () => {
    mount(2)
    open('machines'); await settle()
    await tell('machines', true)
    open('logs'); await settle()
    await rightClick(pageTabs()[0])
    expect(menuLines('page-tab-menu')).toEqual(['Close'])
  })

  it('the user closing a kept page closes it: its close effects run, and the next opening is plain', async () => {
    mount(2)
    open('machines'); await settle()
    await tell('machines', true)
    open('logs'); await settle()
    await rightClick(pageTabs()[0]); await press('page-tab-menu-close')
    await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.closed).toEqual(['machines'])
    // It opens again with nothing to keep: the hold was not remembered, so the next page replaces it.
    await tell('machines', false)
    open('machines'); await settle()
    open('insights'); await settle()
    expect(pageNames()).toEqual(['insights'])
    expect(probe.pages).toEqual({ page: 'insights', pinned: [] })
  })

  it('two kept pages in turn: both are tabs, in the order they were kept, the newest page in the page tab', async () => {
    mount(2)
    open('machines'); await settle()
    await tell('machines', true)
    open('settings'); await settle()
    await tell('settings', true)
    open('logs'); await settle()
    expect(pageNames()).toEqual(['machines', 'settings', 'logs'])
    expect([isPinned(0), isPinned(1), isPinned(2)]).toEqual([true, true, false])
  })
})

// Review round 3 (the recheck's finding): a page whose work is already finished
// was still pinned when the next page opened. A hide takes two steps (the tab
// leaves the screen, then React hides the page), and work that ended in the
// FIRST step, in the same step as the page left, was taken for work the hide
// had interrupted and parked; and work that ended while the page was hidden was
// never heard, because nothing of a hidden page runs. Nothing is lost by either,
// but a tab the user did not ask for is left behind, and there is no Unpin.
describe('a page whose work has ended is replaced, not pinned, by the next page', () => {
  const run = async (fn: () => void) => { await act(async () => { fn() }); await settle() }
  const toSessions = async () => { await act(async () => { (document.querySelector('[data-testid="session-tab"]') as HTMLElement).click() }); await settle() }

  it('a question sent by Ask: the field is cleared and the session shows in one step; Logs then replaces the Feature Guide', async () => {
    mount(2)
    open('help'); await settle()
    await run(() => own.help.set(true))
    await run(() => { own.help.set(false); probe.setView('sessions') })
    open('logs'); await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.pages).toEqual({ page: 'logs', pinned: [] })
    expect(probe.closed).toEqual(['help'])
  })

  it('an account added: its bar closes and the session shows in one step; Logs then replaces Accounts', async () => {
    mount(2)
    open('accounts'); await settle()
    await run(() => own.accounts.bar(true))
    await run(() => { own.accounts.bar(false); probe.setView('sessions') })
    open('logs'); await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.pages).toEqual({ page: 'logs', pinned: [] })
    expect(probe.closed).toEqual(['accounts'])
  })

  it('work that ends while the page is hidden (a sign-in that finishes while a session shows): the next page replaces it', async () => {
    mount(2)
    open('settings'); await settle()
    await run(() => own.settings.set(true))
    await toSessions()
    await run(() => own.settings.set(false))
    open('logs'); await settle()
    expect(pageNames()).toEqual(['logs'])
    expect(probe.pages).toEqual({ page: 'logs', pinned: [] })
    expect(probe.closed).toEqual(['settings'])
  })

  it('work still running while the page is hidden: the next page pins it, as before', async () => {
    mount(2)
    open('settings'); await settle()
    await run(() => own.settings.set(true))
    await toSessions()
    open('logs'); await settle()
    expect(pageNames()).toEqual(['settings', 'logs'])
    expect(probe.pages).toEqual({ page: 'logs', pinned: ['settings'] })
    expect(probe.closed).toEqual([])
  })

  it('work that ended in the step the page left and began again while it was hidden is still pinned', async () => {
    mount(2)
    open('settings'); await settle()
    await run(() => own.settings.set(true))
    await run(() => { own.settings.set(false); probe.setView('sessions') })
    await run(() => own.settings.set(true))
    open('logs'); await settle()
    expect(probe.pages).toEqual({ page: 'logs', pinned: ['settings'] })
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

  // Measured in headless Chrome against this stylesheet (the review's cases): a
  // strip of 940px with ten page tabs ended 103px past its edge, and a page tab
  // of 64px showed three pixels of its name.
  it('the block takes half the strip at most, and ends at the strip\'s edge: its left side gives way, never the page tab', () => {
    const rule = /\n\.tab-pages \{([^}]*)\}/.exec(CSS)![1]
    expect(rule).toMatch(/max-width: 50%/)
    expect(rule).toMatch(/justify-content: flex-end/)
    expect(rule).toMatch(/overflow-x: clip/)
    expect(rule).not.toMatch(/max-width: 60%/)
  })

  // The page tab is at least 136px, so opening a page with a short name moves nothing,
  // and it takes the room a longer name needs while the row has it. Measured in headless
  // Chrome against this stylesheet: Memory, Transcripts, Tokenomics and Agent tools
  // 136px, Feature Guide 141px, Orchestration preview 188px, each name whole; squeezed
  // to 120px the name ends in an ellipsis, and at 100px and under it goes under the clip.
  it('the page tab is at least 136px and as wide as a longer name; a pinned tab is as wide as its name and shrinks to its icon first', () => {
    const tab = /\n\.tab-pages > \.tab \{([^}]*)\}/.exec(CSS)![1]
    expect(tab, 'a pinned tab: its name decides its width').not.toMatch(/(?<![-\w])width:/)
    expect(tab).toMatch(/flex: 0 1 auto/)
    expect(tab, 'down to the icon').toMatch(/min-width: 56px/)
    const page = /\n\.tab-pages > \.tab:not\(\[data-pinned\]\) \{([^}]*)\}/.exec(CSS)![1]
    expect(page, 'no fixed width: a long name is shown whole').not.toMatch(/(?<![-\w])width:|container/)
    // It gives way last: a shrink factor of almost nothing, so the pinned tabs go first.
    expect(page).toMatch(/flex: 0 0\.001 auto/)
    expect(page).toMatch(/flex-direction: column/)
    // The floor: 134px and the two borders.
    expect(CSS).toMatch(/\.tab-pages > \.tab:not\(\[data-pinned\]\)::after \{ content: ''; flex: none; width: 134px; height: 0; \}/)
    expect(CSS).not.toMatch(/pagetab \/|@container pagetab|\.tab-pages > \.tab \{[^}]*container-type/)
  })

  // The first Snap shot of round 2 at a strip of 540px showed the Insights pin at
  // 66px with an "I" and an ellipsis, a sliver of its name (review finding 12 again,
  // on a pinned tab: the name box is only 4px wide there). Measured in headless
  // Chrome with the rules below: at 66px the name is on a second flex line, under
  // the tab's clip (its top 39px into a 31px tab), the icon centred at 16px, and the
  // natural widths are the same (Insights 97px, Logs 83px).
  it('a pinned tab shows its name whole or not at all: the name wraps under the clip, never a sliver', () => {
    expect(CSS).toMatch(/\.tab-pages > \.tab\[data-pinned\] \.tab-main \{ flex-wrap: wrap; align-content: flex-start; overflow: hidden; \}/)
    expect(CSS).toMatch(/\.tab-pages > \.tab\[data-pinned\] \.tab-ico \{ height: 100%; \}/)
    expect(CSS).toMatch(/\.tab-pages > \.tab\[data-pinned\] \.tab-tx \{ flex: 0 0 auto; \}/)
    // The page tab's name gives way first, to an ellipsis, and goes under the clip only when less than 40px is left for it.
    expect(CSS).toMatch(/\.tab-pages > \.tab:not\(\[data-pinned\]\) \.tab-main \{ flex: 1 1 auto; min-height: 0; flex-wrap: wrap; align-content: flex-start; overflow: hidden; \}/)
    expect(CSS).toMatch(/\.tab-pages > \.tab:not\(\[data-pinned\]\) \.tab-ico \{ height: 100%; \}/)
    expect(CSS).toMatch(/\.tab-pages > \.tab:not\(\[data-pinned\]\) \.tab-tx \{ flex: 1 1 40px; \}/)
    expect(CSS).not.toMatch(/\.tab-pages > \.tab \.tab-main \{[^}]*flex-wrap/)
  })

  it('the page tab is told from a pinned one by its name in italic (an unpinned tab is the one the next page replaces)', () => {
    expect(CSS).toMatch(/\.tab-pages > \.tab:not\(\[data-pinned\]\) \.tab-nm \{ font-style: italic; \}/)
  })
})
