// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): the machine part
 * opens Services, so it is a button that opens and closes it like the Services part is:
 *  - Escape, pressed while Services is open, gives focus back to the button that opened it
 *    (the machine part, or the Services part), not always to the Services part;
 *  - and to the Services part, which is always there, when the button that opened it has gone
 *    (the link came back, or a second machine was lost and the part became the folded one):
 *    focus on a removed element does nothing, and the keyboard user would land on the page body;
 *  - a press on the machine part while Services is open closes it (a press outside closes
 *    a panel on mouse down, and this part is one it must leave to its own click);
 *  - the machine part says it is expanded while Services is open.
 *
 * Mutants this must catch: focus handed to the Services part when the machine part opened it;
 * focus handed to a removed machine part; the machine part left out of the panel's keep list
 * (close then reopen); aria-expanded dropped.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelDot', () => ({ default: () => createElement('div'), useSentinelInUse: () => [] }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useLinkRetryStore, linkRetryWord, _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')

const NOW = 1_765_200_000_000
const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
}
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [], events: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const TAB = {
  id: 't1', label: 'demo-session', workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: 'did-build',
} as any

let container: HTMLDivElement
let root: Root

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
// A closed overlay stays mounted for its 200 ms fade (CLOSE_FADE_MS in TitleBar) and then goes: data-open false and no panel at all
// both mean closed, since a loaded runner can stall a test past the fade between the press and the read.
const panel = () => q('services-panel')
const machine = () => q('status-out-machine') as HTMLButtonElement
const pill = () => container.querySelector('[data-conductor-pill]') as HTMLButtonElement

beforeEach(async () => {
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: { get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(HELPERS) },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [BUILD_BOX] }), check: vi.fn() } },
    pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
  }
  _resetLinkRetryForTest()
  // The bar as it was before the fold: every group pinned, so the Services part is on it (the fold's own cases: statuses-flyout).
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, statusPins: { '*': true } }, isLoaded: true })
  useSessionStore.setState({ sessions: [TAB], activeSessionId: null })
  useHostAccountsStore.setState({ machines: [BUILD_BOX] } as never)
  useLinkRetryStore.setState({ incidents: { t1: { word: 'gaveup', terminal: 1, since: NOW, shown: true } }, pressed: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
  await settle()
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  vi.clearAllMocks()
})

/** Escape as a keyboard user presses it: Services took focus when it opened, so the key lands in the panel. */
const escapeInPanel = async () => { await act(async () => { panel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) }); await settle() }
const escape = async () => { await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) }); await settle() }

describe('the machine part opens Services as the Services part does', () => {
  it('Escape gives focus back to the machine part when it opened Services', async () => {
    machine().focus()
    await act(async () => { machine().click() })
    await settle()
    expect(panel()?.getAttribute('data-open')).toBe('true')
    expect(machine().getAttribute('aria-expanded')).toBe('true')
    machine().focus()
    await escape()
    expect(panel()?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(document.activeElement).toBe(machine())
  })

  it('Escape gives focus back to the Services part when that opened it', async () => {
    pill().focus()
    await act(async () => { pill().click() })
    await settle()
    expect(panel()?.getAttribute('data-open')).toBe('true')
    pill().focus()
    await escape()
    expect(document.activeElement).toBe(pill())
  })

  it('Escape gives focus to the Services part when the machine part that opened it is gone, the link having come back', async () => {
    machine().focus()
    await act(async () => { machine().click() })
    await settle()
    expect(panel()?.getAttribute('data-open')).toBe('true')
    const opener = machine()
    // The tab's link is back: its incident ends, and the machine part is removed from the bar.
    await act(async () => { linkRetryWord({ sessionId: 't1', terminal: 1, word: 'back' }) })
    await settle()
    expect(machine()).toBeNull()
    expect(opener.isConnected).toBe(false)
    expect(panel()?.getAttribute('data-open')).toBe('true')
    await escapeInPanel()
    expect(panel()?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(document.activeElement).toBe(pill())
  })

  it('Escape gives focus to the Services part when a second machine is lost and the part that opened it becomes the folded one', async () => {
    machine().focus()
    await act(async () => { machine().click() })
    await settle()
    expect(panel()?.getAttribute('data-open')).toBe('true')
    const opener = machine()
    const other = { ...BUILD_BOX, did: 'did-other', label: 'other-box', name: 'dev@other-box:22', target: 'dev@other-box:22' } as unknown as RemoteMachineView
    const tab2 = { ...TAB, id: 't2', label: 'other-session', sshConfig: { host: 'other-box', port: 22, username: 'dev' }, remoteDid: 'did-other' }
    await act(async () => {
      useHostAccountsStore.setState({ machines: [BUILD_BOX, other] } as never)
      useSessionStore.setState({ sessions: [TAB, tab2], activeSessionId: null })
      useLinkRetryStore.setState({ incidents: {
        t1: { word: 'gaveup', terminal: 1, since: NOW, shown: true },
        t2: { word: 'gaveup', terminal: 1, since: NOW, shown: true },
      } })
    })
    await settle()
    expect(machine().textContent).toContain('2 machines')
    expect(opener.isConnected).toBe(false)
    await escapeInPanel()
    expect(panel()?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(document.activeElement).toBe(pill())
  })

  it('a press on the machine part while Services is open closes it, and does not close then reopen it', async () => {
    await act(async () => { machine().click() })
    await settle()
    expect(panel()?.getAttribute('data-open')).toBe('true')
    // A press is a mouse down, then a click; the panel closes on a press outside it unless it is the part that opens it.
    await act(async () => { machine().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await act(async () => { machine().click() })
    await settle()
    expect(panel()?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(machine().getAttribute('aria-expanded')).toBe('false')
  })

  it('the group carries the class the width rules hang on', () => {
    expect(q('status-group-aicc')?.className).toContain('cap-aicc')
  })
})
