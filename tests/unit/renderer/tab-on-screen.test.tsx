// @vitest-environment jsdom
/**
 * A registration over the native panes counts only while what it draws can
 * be seen (aicc_planning#501, review round 2).
 *
 * App.tsx keeps every open page tab and every session mounted while another
 * tab shows, hidden with display: none. A drawer, dialog or popover left open
 * in one stays mounted after a keyboard tab switch (Ctrl+Tab, Ctrl+1-9). The
 * review case: on the Memory page, open a memory in the reading drawer (no
 * click-out; Escape and the close glyph are the only ways out), press Ctrl+1
 * to a session with the artifacts pane open. The drawer still held the
 * overlay flag, so the session's pane was a blank placeholder and a pane
 * opened there parked, with nothing in sight to say why.
 *
 * `<TabOnScreen shown>` marks each kept-mounted tab, and both registration
 * hooks hold only while their tab is on screen. A portal onto document.body
 * leaves its tab's box, so it stays on screen when the tab is hidden: its hold
 * stays (`<PortalOnScreen>`, or `{ onBody: true }` on the hook).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { usePaneOcclusionStore, nativePaneCover, TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: DockRowMenu } = await import('../../../src/renderer/components/sidebar/DockRowMenu')
const { DialogOverlay } = await import('../../../src/renderer/components/ui/Dialog')
const { RowMenu } = await import('../../../src/renderer/components/ui/RowMenu')
const { AccountsModal } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
const { default: MemoryReadingDrawer } = await import('../../../src/renderer/components/memory/MemoryReadingDrawer')

const store = usePaneOcclusionStore
const menus = () => store.getState().menus
const overlays = () => store.getState().overlays
const cover = () => nativePaneCover(store.getState())
const noop = () => {}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  store.setState({ activeView: 'sessions', overlays: 0, menus: 0 })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const mount = (el: React.ReactElement) => act(() => { root.render(el) })

const aMenu = () => <DockRowMenu x={0} y={0} label="Tips" onHide={noop} onClose={noop} />
const aDialog = () => <DialogOverlay testId="a-dialog"><div>Rename</div></DialogOverlay>

describe('a registration counts only while its tab is on screen', () => {
  it('a menu in a hidden tab holds nothing; the tab coming back holds it again, and hiding it again lets go', () => {
    mount(<TabOnScreen shown={false}>{aMenu()}</TabOnScreen>)
    expect(menus()).toBe(0)
    expect(cover()).toBe('none')
    mount(<TabOnScreen shown>{aMenu()}</TabOnScreen>)
    expect(menus()).toBe(1)
    expect(cover()).toBe('menu')
    mount(<TabOnScreen shown={false}>{aMenu()}</TabOnScreen>)
    expect(menus()).toBe(0)
    expect(cover()).toBe('none')
  })

  it('a dialog the same: its overlay counts only while its tab shows', () => {
    mount(<TabOnScreen shown={false}>{aDialog()}</TabOnScreen>)
    expect(overlays()).toBe(0)
    mount(<TabOnScreen shown>{aDialog()}</TabOnScreen>)
    expect(overlays()).toBe(1)
    expect(cover()).toBe('full')
    mount(<TabOnScreen shown={false}>{aDialog()}</TabOnScreen>)
    expect(overlays()).toBe(0)
    expect(cover()).toBe('none')
  })

  it('a session inside the session area is on screen only while both are', () => {
    const at = (area: boolean, session: boolean) => mount(
      <TabOnScreen shown={area}><TabOnScreen shown={session}>{aMenu()}</TabOnScreen></TabOnScreen>,
    )
    at(false, true)
    expect(menus()).toBe(0)
    at(true, false)
    expect(menus()).toBe(0)
    at(true, true)
    expect(menus()).toBe(1)
  })

  it('outside every tab (the sidebar, the window-level dialogs) a registration holds as it always did', () => {
    mount(<>{aMenu()}{aDialog()}</>)
    expect(menus()).toBe(1)
    expect(overlays()).toBe(1)
  })
})

/** The layout App.tsx keeps (pinned by the source check below): the session
 *  area and a page tab both mounted, each hidden by the condition that also
 *  says it is on screen, and the active view published to the store. */
function Shell({ view, page }: { view: 'sessions' | 'memory'; page: React.ReactNode }) {
  React.useLayoutEffect(() => { store.getState().setActiveView(view) }, [view])
  const sessionsShown = view === 'sessions'
  const pageShown = view === 'memory'
  return (
    <>
      <TabOnScreen shown={sessionsShown}>
        <div style={{ display: sessionsShown ? 'flex' : 'none' }} data-testid="session-area" />
      </TabOnScreen>
      <div style={{ display: pageShown ? 'flex' : 'none' }} data-testid="memory-page">
        <TabOnScreen shown={pageShown}>{page}</TabOnScreen>
      </div>
    </>
  )
}

const memory = {
  id: 'm1', name: 'Build notes', filename: 'build.md', project: 'demo', projectDir: 'demo',
  type: 'project', description: '', size: 120, modified: Date.UTC(2026, 10, 1), hasFrontmatter: true, path: 'demo/build.md',
} as const

describe('the review case: a drawer left open on a page, then a keyboard switch to a session', () => {
  it('the Memory reading drawer covers the panes on its page only: a switch to the sessions tab frees them, a switch back covers them again', () => {
    const drawer = <MemoryReadingDrawer memory={memory} content={null} onClose={noop} />
    mount(<Shell view="memory" page={drawer} />)
    expect(overlays()).toBe(1)
    expect(cover()).toBe('full')

    // Ctrl+1: the session tab shows, the Memory page (and its drawer) are hidden but mounted.
    mount(<Shell view="sessions" page={drawer} />)
    expect(container.querySelector('[data-testid="memory-page"]')?.textContent).toContain('Build notes')
    expect(overlays()).toBe(0)
    expect(cover()).toBe('none')

    mount(<Shell view="memory" page={drawer} />)
    expect(overlays()).toBe(1)
    expect(cover()).toBe('full')
  })
})

describe('a portal onto document.body stays on screen when its tab is hidden, so its hold stays', () => {
  it('the shared "..." row menu, open when its tab is hidden: still on the body, still held, until it closes', () => {
    const row = (shown: boolean) => (
      <TabOnScreen shown={shown}>
        <RowMenu label="Row actions" testId="row" items={[{ key: 'x', label: 'Do it', onSelect: noop }]} />
      </TabOnScreen>
    )
    mount(row(true))
    act(() => { (container.querySelector('[data-testid="row"]') as HTMLButtonElement).click() })
    expect(menus()).toBe(1)
    mount(row(false))
    expect(document.querySelector('[data-testid="row-menu"]')).toBeTruthy()
    expect(menus()).toBe(1)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(menus()).toBe(0)
  })

  it('an account dialog opened from Settings still covers the window after a tab switch, and still hides the panes', () => {
    const modal = (shown: boolean) => (
      <TabOnScreen shown={shown}>
        <AccountsModal labelledBy="t" testId="acct-modal" overlayTestId="acct-overlay"><h2 id="t">Add account</h2></AccountsModal>
      </TabOnScreen>
    )
    mount(modal(true))
    expect(overlays()).toBe(1)
    mount(modal(false))
    expect(document.querySelector('[data-testid="acct-overlay"]')).toBeTruthy()
    expect(overlays()).toBe(1)
    expect(cover()).toBe('full')
  })
})

describe('App.tsx marks every kept-mounted tab with the condition that shows it', () => {
  const app = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')

  it('the session area: one condition for its display and for TabOnScreen', () => {
    expect(app).toContain("const sessionsShown = view === 'sessions'")
    expect(app).toContain('<TabOnScreen shown={sessionsShown}>{renderSessions()}</TabOnScreen>')
    expect(app.match(/display: sessionsShown \? 'flex' : 'none'/g)?.length).toBe(2)
    expect(app).not.toMatch(/display: view === 'sessions' \?/)
  })

  it('each page tab: one condition for its display and for TabOnScreen', () => {
    expect(app).toContain('const pageShown = view === v')
    expect(app).toContain("style={{ display: pageShown ? 'flex' : 'none' }}>")
    expect(app).toContain('<TabOnScreen shown={pageShown}>{renderPage(v)}</TabOnScreen>')
  })

  it('each session: one condition for its display and for TabOnScreen, around all of its panes', () => {
    expect(app).toContain('const tabShown = session.id === activeSessionId')
    expect(app).toContain("display: tabShown ? 'flex' : 'none',")
    const open = app.indexOf('<TabOnScreen shown={tabShown}>')
    const close = app.indexOf('</TabOnScreen>', open)
    expect(open).toBeGreaterThan(0)
    const inside = app.slice(open, close)
    // The terminal, the partner shell and every alternative pane (the browser
    // pane, whose Freeze modal is the overlay at stake) sit inside it.
    for (const pane of ['<TerminalView', '<PartnerTerminalPane', '<LogsPane', '<WebviewPane', '<AgentCanvasPane']) {
      expect(inside, pane).toContain(pane)
    }
  })
})
