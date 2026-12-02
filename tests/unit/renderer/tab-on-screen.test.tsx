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
 *
 * Escape follows the same rule (the final review's remaining finding): a
 * drawer or dialog left open in a hidden tab swallowed the Escape meant for
 * the terminal the user was looking at, and closed itself unseen.
 * useDialogEscape hears nothing while its tab is hidden.
 *
 * So does every hand-written key listener of a layer drawn in a tab (follow-up
 * 2): the command bar's confirms, popovers and dialogs, the send-to-every-
 * session chooser's Enter, the terminal's right-click menu, the Insights
 * confirm (useClickOutside) and the focus trap (useFocusTrap). Each asks
 * useSurfaceOnScreen() and hears nothing while its tab is hidden; the
 * architecture guard holds every other one to the same rule.
 *
 * Follow-up 3: two layers a listing had put outside every tab on a wrong
 * premise. The Settings page draws its own Replay Training walkthrough
 * (TrainingWalkthrough, help mode), and AddProfileModal's focus trap, held on
 * the body for its portalled form, stayed live over the inline device flow it
 * returns instead (closing the dialog unseen and leaving the sign-in polling).
 *
 * Follow-up 5: switching that trap off for the card must not cost the focus
 * the dialog gave back before. Every way the dialog closes returns focus to the
 * button that opened it, the card takes focus on its own button without
 * passing through that one, and a card that comes up in a hidden tab takes no
 * focus from the terminal in front.
 *
 * Follow-up 6: the card keeps Tab inside it while it is on screen (it used to
 * walk out to the controls behind the scrim, and to the opener), holds no Tab
 * from a hidden tab, and closing its Settings tab mid sign-in cancels the
 * sign-in.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { usePaneOcclusionStore, nativePaneCover, TabOnScreen, PortalOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: DockRowMenu } = await import('../../../src/renderer/components/sidebar/DockRowMenu')
const { DialogOverlay, useDialogEscape } = await import('../../../src/renderer/components/ui/Dialog')
const { RowMenu } = await import('../../../src/renderer/components/ui/RowMenu')
const { AccountsModal } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
const { default: MemoryReadingDrawer } = await import('../../../src/renderer/components/memory/MemoryReadingDrawer')
const { default: WindowPickerModal } = await import('../../../src/renderer/components/WindowPickerModal')
const { ConfirmCard } = await import('../../../src/renderer/components/command-bar/menus')
const { default: ArgsPopover } = await import('../../../src/renderer/components/command-bar/ArgsPopover')
const { default: BroadcastChooser } = await import('../../../src/renderer/components/command-bar/BroadcastChooser')
const { default: TerminalContextMenu } = await import('../../../src/renderer/components/TerminalContextMenu')
const { default: GuiExeDialog } = await import('../../../src/renderer/components/GuiExeDialog')
const { default: CapturedRunModal } = await import('../../../src/renderer/components/CapturedRunModal')
const { default: NoteDialog } = await import('../../../src/renderer/components/NoteDialog')
const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { default: CodexRunConfirm } = await import('../../../src/renderer/components/insights/CodexRunConfirm')
const { useFocusTrap } = await import('../../../src/renderer/hooks/useFocusTrap')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')
const { useCloudAgentStore } = await import('../../../src/renderer/stores/cloudAgentStore')
const { default: AiUsagePopover } = await import('../../../src/renderer/components/AiUsagePopover')
const { default: AddProfileModal } = await import('../../../src/renderer/components/github/config/AddProfileModal')
const { default: TrainingWalkthrough } = await import('../../../src/renderer/components/TrainingWalkthrough')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')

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
// Each test owns its timers: whatever is still up goes with the test, and the
// work it puts off by one turn (a sign-in card cancels its flow that late) runs
// now, not inside the next test.
afterEach(async () => {
  act(() => { root.unmount() })
  await drain()
  container.remove()
})

const mount = (el: React.ReactElement) => act(() => { root.render(el) })
/** Let a turn of the event loop pass, with React's queue flushed. */
const drain = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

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
function Shell({ view, page, session }: { view: 'sessions' | 'memory'; page: React.ReactNode; session?: React.ReactNode }) {
  React.useLayoutEffect(() => { store.getState().setActiveView(view) }, [view])
  const sessionsShown = view === 'sessions'
  const pageShown = view === 'memory'
  return (
    <>
      <TabOnScreen shown={sessionsShown}>
        <div style={{ display: sessionsShown ? 'flex' : 'none' }} data-testid="session-area">{session}</div>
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

/** Stands in for the terminal: a field with its own native key listener, as xterm has. */
function TerminalStandIn({ onKey }: { onKey: (e: KeyboardEvent) => void }) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => {
    const el = ref.current!
    el.addEventListener('keydown', onKey)
    return () => el.removeEventListener('keydown', onKey)
  }, [onKey])
  return <textarea ref={ref} data-testid="terminal" />
}

/** Stands in for a field on a page tab (a search box, a Settings field): its own native key listener. */
function PageField({ onKey }: { onKey: (e: KeyboardEvent) => void }) {
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    const el = ref.current!
    el.addEventListener('keydown', onKey)
    return () => el.removeEventListener('keydown', onKey)
  }, [onKey])
  return <input ref={ref} data-testid="page-field" />
}

/** Press a key on an element, as the browser would: bubbling and cancelable. Returns the event. */
function pressOn(el: Element, key: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  act(() => { el.dispatchEvent(e) })
  return e
}

/** Press Escape on an element, as the browser would: bubbling and cancelable. Returns the event. */
function pressEscapeOn(el: Element): KeyboardEvent {
  return pressOn(el, 'Escape')
}

describe('Escape reaches what is on screen: a drawer or dialog in a hidden tab does not take it', () => {
  it('the Memory drawer left open, then a keyboard switch to a session: Escape in the terminal is not swallowed, and the drawer stays open', () => {
    const onClose = vi.fn()
    const terminalKey = vi.fn()
    const drawer = <MemoryReadingDrawer memory={memory} content={null} onClose={onClose} />
    const session = <TerminalStandIn onKey={terminalKey} />
    mount(<Shell view="sessions" page={drawer} session={session} />)
    // The drawer is mounted, on a hidden page.
    expect(container.querySelector('[data-testid="memory-page"]')?.textContent).toContain('Build notes')

    const e = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
    expect(terminalKey).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('back on the Memory page the drawer takes Escape again, and leaving the page hands it back', () => {
    const onClose = vi.fn()
    const terminalKey = vi.fn()
    const drawer = <MemoryReadingDrawer memory={memory} content={null} onClose={onClose} />
    const session = <TerminalStandIn onKey={terminalKey} />

    mount(<Shell view="memory" page={drawer} session={session} />)
    const closing = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(closing.defaultPrevented).toBe(true)
    expect(terminalKey).not.toHaveBeenCalled() // the page is in front: the drawer owns the key

    mount(<Shell view="sessions" page={drawer} session={session} />)
    const passed = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(terminalKey).toHaveBeenCalledTimes(1)
    expect(passed.defaultPrevented).toBe(false)
  })

  it('the Snap window picker left open in the session area does not close on an Escape pressed on a page tab', async () => {
    ;(window as any).electronAPI = { screenshot: { listWindows: () => Promise.resolve([]) } }
    try {
      const onCancel = vi.fn()
      const pageKey = vi.fn()
      // The picker belongs to the command bar, which App keys by the active
      // session, so a session switch unmounts it; what leaves it open unseen is
      // a page tab in front of the session area (Ctrl+Tab).
      const at = (view: 'sessions' | 'memory') => (
        <Shell view={view} session={<WindowPickerModal onCapture={noop} onCancel={onCancel} />} page={<PageField onKey={pageKey} />} />
      )
      await act(async () => { root.render(at('memory')) })
      const hidden = pressEscapeOn(container.querySelector('[data-testid="page-field"]')!)
      expect(onCancel).not.toHaveBeenCalled()
      expect(pageKey).toHaveBeenCalledTimes(1)
      expect(hidden.defaultPrevented).toBe(false)

      // The session area comes back to the front: now the picker is on screen and takes Escape.
      await act(async () => { root.render(at('sessions')) })
      pressEscapeOn(document.body)
      expect(onCancel).toHaveBeenCalledTimes(1)
      expect(pageKey).toHaveBeenCalledTimes(1)
    } finally {
      delete (window as any).electronAPI
    }
  })

  it('outside every tab (a window-level dialog) Escape closes as it always did', () => {
    const onClose = vi.fn()
    function Probe() { useDialogEscape(onClose); return null }
    mount(<Probe />)
    pressEscapeOn(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a dialog portalled onto document.body keeps Escape when its tab is hidden: it is still on screen ({ onBody: true })', () => {
    const onClose = vi.fn()
    function Portalled() { useDialogEscape(onClose, true, undefined, { onBody: true }); return null }
    function InTab() { useDialogEscape(onClose); return null }
    mount(<TabOnScreen shown={false}><Portalled /></TabOnScreen>)
    pressEscapeOn(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
    // The same hook without it, in the same hidden tab, hears nothing.
    onClose.mockClear()
    mount(<TabOnScreen shown={false}><InTab /></TabOnScreen>)
    pressEscapeOn(document.body)
    expect(onClose).not.toHaveBeenCalled()
  })
})

/**
 * One layer, its tab hidden then shown: a key pressed in what is in front
 * reaches it, the layer does nothing, and the key is not prevented; with the
 * tab shown again, the layer takes the key.
 */
function hiddenThenShown(opts: {
  layer: React.ReactNode
  /** Where the layer is drawn: the session area (with a page tab in front), or a page (with the session area in front). */
  in: 'session-area' | 'page'
  key?: string
  acted: () => number
}) {
  const key = opts.key ?? 'Escape'
  const front = vi.fn()
  const field = opts.in === 'session-area' ? <PageField onKey={front} /> : <TerminalStandIn onKey={front} />
  const at = (layerShown: boolean) => {
    const view = (opts.in === 'session-area') === layerShown ? 'sessions' : 'memory'
    return opts.in === 'session-area'
      ? <Shell view={view} session={opts.layer} page={field} />
      : <Shell view={view} session={field} page={opts.layer} />
  }
  mount(at(false))
  const target = container.querySelector(opts.in === 'session-area' ? '[data-testid="page-field"]' : '[data-testid="terminal"]')!
  const e = pressOn(target, key)
  expect(front, 'the key reaches what is in front').toHaveBeenCalledTimes(1)
  expect(e.defaultPrevented, 'nothing hidden prevents it').toBe(false)
  expect(opts.acted(), 'the hidden layer does nothing').toBe(0)
  mount(at(true))
  pressOn(document.body, key)
  expect(opts.acted(), 'on screen again, it takes the key').toBe(1)
}

describe('a hand-written key listener of a layer in a hidden tab hears nothing (follow-up 2)', () => {
  afterEach(() => {
    delete (window as any).electronAPI
    useSessionStore.setState({ sessions: [] })
  })

  it('the Commands page\'s Delete confirm left open, then Ctrl+1 to a running session: Escape in the terminal reaches it, and the confirm stays', () => {
    const onCancel = vi.fn()
    hiddenThenShown({
      in: 'page',
      layer: <ConfirmCard title="Delete Review?" body="It goes from every session." actions={[{ label: 'Delete', danger: true, onClick: noop }]} onCancel={onCancel} />,
      acted: () => onCancel.mock.calls.length,
    })
  })

  it('the command bar\'s arguments popover left open, then Ctrl+Tab to a page: Escape in a page field reaches it, and the args typed are kept', () => {
    const onClose = vi.fn()
    hiddenThenShown({
      in: 'session-area',
      layer: <ArgsPopover cmd={{ id: 'c1', label: 'Run', command: 'run' } as any} rect={{ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 } as DOMRect} onRun={noop} onSetDefault={noop} onClose={onClose} />,
      acted: () => onClose.mock.calls.length,
    })
  })

  it('the send-to-every-session chooser left open, then Ctrl+Tab to a page: Enter in a page field sends the prompt nowhere', () => {
    useSessionStore.setState({ sessions: [
      { id: 's1', label: 'api', provider: 'claude', sessionType: 'local', status: 'idle', createdAt: 1 },
      { id: 's2', label: 'web', provider: 'claude', sessionType: 'local', status: 'idle', createdAt: 2 },
    ] as any })
    const onAnswer = vi.fn()
    hiddenThenShown({
      in: 'session-area',
      key: 'Enter',
      layer: <BroadcastChooser label="Review" listed={['s1', 's2']} pressedId="s1" onAnswer={onAnswer} />,
      acted: () => onAnswer.mock.calls.length,
    })
    expect(onAnswer).toHaveBeenCalledWith(['s1', 's2'])
  })

  it('the terminal\'s right-click menu left open in a session the user switched away from: Escape in the terminal in front reaches it, and the menu stays', () => {
    const onClose = vi.fn()
    const terminalKey = vi.fn()
    const at = (shown: boolean) => (
      <>
        <TabOnScreen shown={shown}>
          <TerminalContextMenu x={5} y={5} hasSelection={false} onCopy={noop} onPaste={noop} onRepaint={noop} onClose={onClose} />
        </TabOnScreen>
        <TerminalStandIn onKey={terminalKey} />
      </>
    )
    mount(at(false))
    const e = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
    expect(terminalKey).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    mount(at(true))
    pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(terminalKey).toHaveBeenCalledTimes(1)
  })

  const sessionAreaDialogs: Array<[string, (onCancel: () => void) => React.ReactNode]> = [
    ['the "run it in a terminal or capture it" question', (onCancel) => (
      <GuiExeDialog label="Viewer" command="viewer.exe" exePath="viewer.exe" onChoose={noop} onCancel={onCancel} />
    )],
    ['the captured run panel', (onCancel) => (
      <CapturedRunModal runId={null} label="Viewer" command="viewer.exe" exePath="viewer.exe" onClose={onCancel} />
    )],
    ['the note dialog, with a note half written', (onCancel) => (
      <NoteDialog configId="cfg" onSave={noop} onCancel={onCancel} />
    )],
    ['the command dialog, with a button half made', (onCancel) => (
      <CommandDialog onConfirm={noop} onCancel={onCancel} />
    )],
  ]
  for (const [name, layer] of sessionAreaDialogs) {
    it(`${name}, left open in the session area, then Ctrl+Tab to a page: Escape in a page field reaches it, and it stays open`, () => {
      ;(window as any).electronAPI = {
        exe: { onRunData: () => noop, onRunExit: () => noop, releaseRun: () => Promise.resolve(), cancelRun: () => Promise.resolve() },
        notes: { load: () => Promise.resolve('') },
      }
      const onCancel = vi.fn()
      hiddenThenShown({ in: 'session-area', layer: layer(onCancel), acted: () => onCancel.mock.calls.length })
    })
  }

  it('the Insights run confirm (useClickOutside) left open, then Ctrl+1 to a session: Escape in the terminal reaches it, and the run is not cancelled', () => {
    const onCancel = vi.fn()
    const trigger = { current: null }
    hiddenThenShown({
      in: 'page',
      layer: <CodexRunConfirm choice={{ value: 'codex:a', provider: 'codex', id: 'a', label: 'Work', disabled: false, needsAck: true, external: false } as any} onRun={noop} onCancel={onCancel} trigger={trigger} />,
      acted: () => onCancel.mock.calls.length,
    })
  })

  it('the Cloud Agents page\'s agent menu left open, then Ctrl+1 to a session: Escape in the terminal reaches it, and the menu stays', () => {
    ;(window as any).electronAPI = { cloudAgent: { onStatusChanged: () => noop, onOutputChunk: () => noop } }
    useCloudAgentStore.setState({ agents: [{ id: 'ca-1', name: 'Fix the build', description: 'D', projectPath: 'demo', status: 'completed', createdAt: 1, output: '', cost: null }] as any, selectedAgentId: null, error: null })
    try {
      const terminalKey = vi.fn()
      const at = (view: 'sessions' | 'memory') => <Shell view={view} session={<TerminalStandIn onKey={terminalKey} />} page={<CloudAgentsPage />} />
      const menuOpen = () => (container.textContent ?? '').includes('Copy Description')
      mount(at('memory'))
      const card = [...container.querySelectorAll('[data-testid="memory-page"] *')].find((el) => el.textContent === 'Fix the build')!
      act(() => { card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })) })
      expect(menuOpen()).toBe(true)

      mount(at('sessions'))
      const e = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
      expect(terminalKey).toHaveBeenCalledTimes(1)
      expect(e.defaultPrevented).toBe(false)
      expect(menuOpen(), 'the hidden menu stays open').toBe(true)

      mount(at('memory'))
      pressEscapeOn(document.body)
      expect(menuOpen()).toBe(false)
    } finally {
      useCloudAgentStore.setState({ agents: [], selectedAgentId: null, error: null })
    }
  })

  it('the usage popover: drawn in a hidden tab it takes no Escape; portalled as the chip draws it (<PortalOnScreen>), it stays on screen and does', () => {
    const onClose = vi.fn()
    const popover = <AiUsagePopover open onClose={onClose} />
    mount(<TabOnScreen shown={false}>{popover}</TabOnScreen>)
    pressEscapeOn(document.body)
    expect(onClose).not.toHaveBeenCalled()
    mount(<></>)
    mount(<TabOnScreen shown={false}><PortalOnScreen>{popover}</PortalOnScreen></TabOnScreen>)
    pressEscapeOn(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a focus-trapped dialog (useFocusTrap) left open on a hidden page takes no Escape; on its page it does', () => {
    const onEscape = vi.fn()
    function Trapped() {
      const ref = React.useRef<HTMLDivElement>(null)
      useFocusTrap(ref, true, onEscape)
      return <div ref={ref}><button type="button">Close</button></div>
    }
    hiddenThenShown({ in: 'page', layer: <Trapped />, acted: () => onEscape.mock.calls.length })
  })

  it('the account dialog, portalled onto document.body, still keeps Tab inside it after its Settings tab is hidden ({ onBody: true })', () => {
    const modal = (shown: boolean) => (
      <TabOnScreen shown={shown}>
        <AccountsModal labelledBy="t" testId="acct-modal">
          <h2 id="t">Add account</h2>
          <button type="button" data-testid="first">First</button>
          <button type="button" data-testid="last">Last</button>
        </AccountsModal>
      </TabOnScreen>
    )
    mount(modal(true))
    mount(modal(false))
    const last = document.querySelector<HTMLButtonElement>('[data-testid="last"]')!
    act(() => { last.focus() })
    const e = pressOn(last, 'Tab')
    expect(e.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(document.querySelector('[data-testid="first"]'))
  })
})

describe('two layers the first listing got wrong (follow-up 3)', () => {
  describe('the Replay Training walkthrough the Settings page draws (help mode)', () => {
    it('left open, then Ctrl+1 to a session: Escape in the terminal reaches it, and the card stays; back on Settings it closes on Escape', () => {
      const update = vi.fn()
      const before = { meta: useAppMetaStore.getState().meta, update: useAppMetaStore.getState().update, settings: useSettingsStore.getState().settings }
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
      useAppMetaStore.setState({ meta: { lastTrainingVersion: '' }, update } as never)
      try {
        const onClose = vi.fn()
        hiddenThenShown({
          in: 'page',
          layer: <TrainingWalkthrough onClose={onClose} showAll mode="help" />,
          acted: () => onClose.mock.calls.length,
        })
        // It was drawn the whole time (a hidden page keeps it mounted), and closing stamped the tour as seen.
        expect(container.querySelector('[data-testid="memory-page"] [role="dialog"]')).toBeTruthy()
        expect(update).toHaveBeenCalledTimes(1)
      } finally {
        useAppMetaStore.setState({ meta: before.meta, update: before.update } as never)
        useSettingsStore.setState({ settings: before.settings })
      }
    })
  })

  describe('the GitHub add-account dialog, with its sign-in code showing', () => {
    const flow = { flowId: 'flow-1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', interval: 5, expiresIn: 900 }
    let github: { ghcliDetect: ReturnType<typeof vi.fn>; oauthStart: ReturnType<typeof vi.fn>; oauthPoll: ReturnType<typeof vi.fn>; oauthCancel: ReturnType<typeof vi.fn> }
    beforeEach(() => {
      github = {
        ghcliDetect: vi.fn().mockResolvedValue({ ok: true, users: [] }),
        oauthStart: vi.fn().mockResolvedValue(flow),
        oauthPoll: vi.fn(() => new Promise(() => {})), // the sign-in is still waiting on the browser
        oauthCancel: vi.fn().mockResolvedValue(undefined),
      }
      ;(window as any).electronAPI = { github }
    })
    // The card still up goes first, and the cancel it puts off goes out to this
    // test's bridge; only then is the bridge dropped.
    afterEach(async () => {
      act(() => { root.unmount() })
      await drain()
      delete (window as any).electronAPI
    })

    const settle = drain
    const signInButton = () => [...document.body.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Sign in with GitHub'))!
    const buttonNamed = (name: string) => [...document.body.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === name)!
    const codeCard = () => container.querySelector('[data-testid="memory-page"] [role="dialog"]')

    /** The Settings page as the user meets it: an Add account button that opens the dialog, which unmounts when it closes. */
    function SettingsWithOpener() {
      const [open, setOpen] = React.useState(false)
      return (
        <>
          <button type="button" data-testid="add-account-opener" onClick={() => setOpen(true)}>Add account</button>
          {open && <AddProfileModal onClose={() => setOpen(false)} />}
        </>
      )
    }
    const settingsAt = (view: 'sessions' | 'memory') => (
      <Shell view={view} page={<SettingsWithOpener />} session={<TerminalStandIn onKey={noop} />} />
    )
    /** Focus the Add account button on the Settings page and click it; returns the button. */
    const openFromItsButton = async () => {
      await act(async () => { root.render(settingsAt('memory')) })
      await settle()
      const opener = container.querySelector<HTMLButtonElement>('[data-testid="add-account-opener"]')!
      await act(async () => { opener.focus() })
      await act(async () => { opener.click() })
      await settle()
      expect(signInButton(), 'the dialog opened over the Settings page').toBeTruthy()
      return opener
    }
    const startSignIn = async () => {
      await act(async () => { signInButton().click() })
      await settle()
      expect(codeCard()?.textContent, 'the code card shows, inline on the Settings page').toContain('ABCD-1234')
    }
    const cancelOnCard = async () => {
      await act(async () => { buttonNamed('Cancel').click() })
      await settle()
      expect(signInButton(), 'the form is back').toBeTruthy()
    }
    const escapeOnCard = async () => {
      pressEscapeOn(document.activeElement ?? document.body)
      await settle()
      expect(signInButton(), 'the form is back').toBeTruthy()
    }
    const closeButton = async () => {
      await act(async () => { buttonNamed('Close').click() })
      await settle()
    }
    const escapeOnForm = async () => {
      pressEscapeOn(document.activeElement ?? document.body)
      await settle()
    }

    it('left open on Settings, then Ctrl+1 to a session: Escape in the terminal reaches it, nothing closes, the sign-in is not abandoned; back on Settings Escape cancels it', async () => {
      const onClose = vi.fn()
      const terminalKey = vi.fn()
      const at = (view: 'sessions' | 'memory') => (
        <Shell view={view} page={<AddProfileModal onClose={onClose} />} session={<TerminalStandIn onKey={terminalKey} />} />
      )
      await act(async () => { root.render(at('memory')) })
      await settle()
      await act(async () => { signInButton().click() })
      await settle()
      expect(github.oauthStart).toHaveBeenCalledTimes(1)
      expect(container.querySelector('[data-testid="memory-page"]')?.textContent, 'the code shows, inline on the Settings page').toContain('ABCD-1234')

      // Ctrl+1: the session is in front, Settings (and the code card) hidden but mounted.
      await act(async () => { root.render(at('sessions')) })
      const e = pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
      await settle()
      expect(terminalKey, 'the key reaches the terminal').toHaveBeenCalledTimes(1)
      expect(e.defaultPrevented, 'nothing hidden prevents it').toBe(false)
      expect(onClose, 'the dialog is not closed unseen').not.toHaveBeenCalled()
      expect(github.oauthCancel, 'the sign-in is not abandoned').not.toHaveBeenCalled()
      expect(container.querySelector('[data-testid="memory-page"]')?.textContent, 'the code card is still there').toContain('ABCD-1234')

      // Back on Settings the code card is in front: Escape runs its own cancel, which releases the code and returns to the form.
      await act(async () => { root.render(at('memory')) })
      pressEscapeOn(document.body)
      await settle()
      expect(github.oauthCancel).toHaveBeenCalledTimes(1)
      expect(github.oauthCancel).toHaveBeenCalledWith('flow-1')
      expect(onClose, 'cancelling the sign-in leaves the dialog open').not.toHaveBeenCalled()
      expect(document.body.textContent).not.toContain('ABCD-1234')
      expect(signInButton(), 'the form is back').toBeTruthy()
    })

    it('when the code card shows, focus lands on its own button, and never passes through the Add account button behind it', async () => {
      const opener = await openFromItsButton()
      const openerFocused = vi.fn()
      opener.addEventListener('focus', openerFocused)
      await startSignIn()
      const focused = document.activeElement
      expect(openerFocused, 'the button behind the card never takes focus as the card comes up').not.toHaveBeenCalled()
      expect(focused, 'focus is not left on the button behind the card').not.toBe(opener)
      expect(codeCard()?.contains(focused), 'focus is inside the code card').toBe(true)
      expect(focused?.textContent, 'it is the primary button of the card').toBe('Open GitHub')
    })

    it('a card that comes up while Settings is hidden (Ctrl+1 as the sign-in starts) takes no focus from the terminal in front; back on Settings it takes it', async () => {
      let started!: (f: typeof flow) => void
      github.oauthStart.mockImplementation(() => new Promise((r) => { started = r }))
      const opener = await openFromItsButton()
      await act(async () => { signInButton().click() })
      await act(async () => { root.render(settingsAt('sessions')) })
      const terminal = container.querySelector<HTMLTextAreaElement>('[data-testid="terminal"]')!
      await act(async () => { terminal.focus() })
      await act(async () => { started(flow) })
      await settle()
      expect(codeCard()?.textContent, 'the card is up, on the hidden Settings page').toContain('ABCD-1234')
      expect(document.activeElement, 'the terminal in front keeps focus').toBe(terminal)

      await act(async () => { root.render(settingsAt('memory')) })
      await settle()
      expect(document.activeElement?.textContent, 'back on Settings the card has focus on its own button').toBe('Open GitHub')
      expect(document.activeElement).not.toBe(opener)
    })

    // Every way the dialog closes gives focus back to the button that opened it,
    // as it did before its trap switched off for the code card.
    const ways: Array<[string, Array<() => Promise<void>>]> = [
      ['Close, with no sign-in started', [closeButton]],
      ['Escape on the form, with no sign-in started', [escapeOnForm]],
      ['Cancel on the code card, then Escape on the form', [startSignIn, cancelOnCard, escapeOnForm]],
      ['Cancel on the code card, then Close', [startSignIn, cancelOnCard, closeButton]],
      ['Escape on the code card, then Close', [startSignIn, escapeOnCard, closeButton]],
    ]
    it.each(ways)('closed by %s: focus is back on the Add account button', async (_way, steps) => {
      const opener = await openFromItsButton()
      for (const step of steps) await step()
      expect(signInButton(), 'the dialog has closed').toBeUndefined()
      expect(document.activeElement, 'focus is back on the button that opened the dialog').toBe(opener)
    })

    it('closed by a sign-in that succeeds: focus is back on the Add account button', async () => {
      let answer!: (r: { ok: boolean; profileId?: string }) => void
      github.oauthPoll.mockImplementation(() => new Promise((r) => { answer = r }))
      const loadConfig = vi.fn().mockResolvedValue(undefined)
      const before = useGitHubStore.getState().loadConfig
      useGitHubStore.setState({ loadConfig } as never)
      try {
        const opener = await openFromItsButton()
        await startSignIn()
        await act(async () => { answer({ ok: true, profileId: 'p1' }) })
        await settle()
        expect(loadConfig, 'the new account is loaded').toHaveBeenCalledTimes(1)
        expect(codeCard(), 'the dialog has closed').toBeNull()
        expect(signInButton(), 'the dialog has closed').toBeUndefined()
        expect(document.activeElement, 'focus is back on the button that opened the dialog').toBe(opener)
      } finally {
        useGitHubStore.setState({ loadConfig: before } as never)
      }
    })

    it('the form, portalled onto document.body, is still on screen when Settings is hidden: it keeps Escape and closes', async () => {
      const onClose = vi.fn()
      const at = (view: 'sessions' | 'memory') => (
        <Shell view={view} page={<AddProfileModal onClose={onClose} />} session={<TerminalStandIn onKey={noop} />} />
      )
      await act(async () => { root.render(at('memory')) })
      await settle()
      await act(async () => { root.render(at('sessions')) })
      expect(signInButton(), 'the dialog stays drawn over the session').toBeTruthy()
      pressEscapeOn(container.querySelector('[data-testid="terminal"]')!)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    // Follow-up 6: Tab stays in the code card while it shows, and only while
    // it is on screen, as its Escape does; and the card going mid sign-in
    // cancels the sign-in.
    /** Press Tab (or Shift+Tab) where focus is, as the browser delivers it. Returns whether it was taken. */
    const tabFrom = (shift = false): boolean => {
      const target = (document.activeElement as HTMLElement | null) ?? document.body
      const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true })
      act(() => { target.dispatchEvent(e) })
      return e.defaultPrevented
    }

    it('with the code card showing, Tab goes round inside it (Open GitHub to Copy, Shift+Tab from Copy to Open GitHub), never to the Add account button behind it', async () => {
      const opener = await openFromItsButton()
      await startSignIn()
      expect(document.activeElement?.textContent).toBe('Open GitHub')
      expect(tabFrom(), 'the card takes Tab on its last control').toBe(true)
      expect(document.activeElement?.textContent, 'round to its first control').toBe('Copy')
      expect(tabFrom(true), 'the card takes Shift+Tab on its first control').toBe(true)
      expect(document.activeElement?.textContent, 'round to its last control').toBe('Open GitHub')
      expect(document.activeElement, 'never the button behind the card').not.toBe(opener)
    })

    it('a code card left on the hidden Settings page holds no Tab: Tab and Shift+Tab in the terminal in front are the browser\'s own; back on Settings it holds Tab again', async () => {
      await openFromItsButton()
      await startSignIn()
      await act(async () => { root.render(settingsAt('sessions')) })
      const terminal = container.querySelector<HTMLTextAreaElement>('[data-testid="terminal"]')!
      await act(async () => { terminal.focus() })
      expect(tabFrom(), 'Tab is not taken').toBe(false)
      expect(tabFrom(true), 'nor is Shift+Tab').toBe(false)
      expect(document.activeElement, 'the terminal in front keeps focus').toBe(terminal)

      await act(async () => { root.render(settingsAt('memory')) })
      act(() => { buttonNamed('Open GitHub').focus() })
      expect(tabFrom()).toBe(true)
      expect(document.activeElement?.textContent).toBe('Copy')
    })

    it('closing the Settings tab while the code card shows cancels the sign-in, once', async () => {
      await openFromItsButton()
      await startSignIn()
      expect(github.oauthCancel, 'nothing is cancelled while the card shows').not.toHaveBeenCalled()
      // The Settings tab closes: App unmounts the page, and the card with it.
      await act(async () => { root.render(<Shell view="sessions" page={null} session={<TerminalStandIn onKey={noop} />} />) })
      await settle()
      expect(codeCard(), 'the card has gone').toBeNull()
      expect(github.oauthCancel, 'the sign-in nobody can finish is released').toHaveBeenCalledTimes(1)
      expect(github.oauthCancel).toHaveBeenCalledWith('flow-1')
    })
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

  it('Escape closes the active session\'s browser pane only while the session area is the tab on screen', () => {
    // Behind a page tab the pane is already hidden, so there is nothing to
    // escape from; an Escape pressed in a page's field must not close it.
    expect(app).toContain("const activeSessionHasWebview = view === 'sessions' && !!activeSessionId && !!webviewBySession[activeSessionId]?.isOpen")
  })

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
