// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the Statuses button and its
 * fly-out, as a keyboard and a screen reader meet them, on the real title bar:
 *  - the button is a real button just left of the theme toggle, with its popup, its state and its name;
 *  - Enter opens the fly-out and focus goes into it; Escape closes it and gives focus back to the button; a press
 *    outside it, or focus leaving it, closes it; closed, it is not mounted at all;
 *  - one row for each group whose provider is on, each with a pin; pressing a pin moves the group to the bar, is
 *    written to the settings and saved, and says so (aria-pressed, 'Pin X' / 'Unpin X');
 *  - Services, pressed in the fly-out, opens its overlay and closes the fly-out, and Escape in the overlay gives focus
 *    back to the button;
 *  - the live region says each incident once: not when the bar renders again, a pin is pressed or the fly-out opens;
 *  - a machine that is well never makes the button slide out (the merge-check cases: a loss that is closed by the
 *    machine answering, a tab only waiting for its link).
 *
 * Mutants this must catch: the fly-out mounted at rest; Escape not giving focus back; a pin written without saving it;
 * a row for a provider that is off; the live region saying an incident on every render; the dot cleared by opening the
 * fly-out; Services left open behind the fly-out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { readFileSync } from 'node:fs'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const saved = vi.hoisted(() => ({ calls: [] as Array<[string, any]> }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: vi.fn((key: string, value: unknown) => { saved.calls.push([key, value]); return Promise.resolve() }),
}))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div', { 'data-testid': 'titlebar-theme' }) }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useLinkRetryStore, linkRetryWord, _resetLinkRetryForTest, LINK_WAIT_MS } = await import('../../../src/renderer/lib/linkRetry')
const { useLatestHelperCards } = await import('../../../src/renderer/components/services/latestHelperCards')

const NOW = 1_765_200_000_000
const listening = (): DiagnosticsSnapshot => ({
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
})
const crashed = (): DiagnosticsSnapshot => ({
  ...listening(),
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'crashed' }, ...listening().services.slice(1)],
})
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const TAB = { id: 't1', label: 'demo-session', workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: 'did-build' } as any
const well = (id: string) => ({ id, label: id, status: 'operational' })
const providerStatus = {
  fetchedAt: new Date(NOW).toISOString(), claudeCode: well('code'), claudeAi: well('ai'), api: well('api'),
  claudeReadAt: new Date(NOW).toISOString(), worst: 'operational',
}

let container: HTMLDivElement
let root: Root
const handlers: { diagnostics?: (s: DiagnosticsSnapshot) => void } = {}
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
// A closed overlay stays mounted for its 200 ms fade and then goes: data-open false and no panel both mean closed (a loaded
// runner can stall a test past the fade), so a read of data-open that finds no panel is read as false.
const button = () => q('status-button') as HTMLButtonElement
const flyout = () => q('status-flyout')
const rows = () => Array.from(container.querySelectorAll('[data-testid^="status-row-"]')).map((r) => r.getAttribute('data-testid'))

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  await act(async () => { if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0); else await new Promise((r) => setTimeout(r, 0)) })
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve() })
}

function install(): void {
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(providerStatus), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(listening()), restart: vi.fn(), helpers: vi.fn().mockResolvedValue(HELPERS),
      onUpdate: vi.fn((cb: (s: DiagnosticsSnapshot) => void) => { handlers.diagnostics = cb; return () => {} }),
    },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [BUILD_BOX] }), check: vi.fn() } },
    pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
    sentinel: { getState: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
}

async function mount(pins: Record<string, boolean> = { '*': false }, extra: Record<string, unknown> = {}): Promise<void> {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...({ statusPins: pins } as object), ...extra }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
  await settle()
}

beforeEach(() => {
  install()
  saved.calls.length = 0
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useHostAccountsStore.setState({ machines: [BUILD_BOX] } as never)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  vi.useRealTimers()
  vi.clearAllMocks()
})

const press = async (el: HTMLElement) => { await act(async () => { el.click() }); await settle() }
const key = async (target: EventTarget, k: string) => { await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) }); await settle() }

describe('the Statuses button', () => {
  it('is a real button just left of the theme toggle, with its popup and its name', async () => {
    await mount()
    const b = button()
    expect(b.tagName).toBe('BUTTON')
    expect(b.getAttribute('type')).toBe('button')
    expect(b.getAttribute('aria-haspopup')).toBe('dialog')
    expect(b.getAttribute('aria-expanded')).toBe('false')
    expect(b.getAttribute('aria-label')).toBe('Statuses')
    expect(b.getAttribute('title')).toBe('Statuses')
    expect(b.getAttribute('aria-controls')).toBeTruthy()
    const theme = q('titlebar-theme')!
    expect(b.compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Nothing between them but the button's own anchor: it is the part just left of the toggle.
    expect(b.closest('[data-testid="status-anchor"]')?.nextElementSibling).toBe(theme)
  })

  it('names the worst word in its hover when something inside is wrong, and the dot says it', async () => {
    await mount({ '*': false })
    // A service that is starting is amber, not news (Starting never slides out): it stays in the fly-out and in the dot.
    const starting = listening()
    starting.services[0] = { ...starting.services[0], state: 'starting' }
    await act(async () => { handlers.diagnostics!(starting) })
    await settle()
    expect(button().getAttribute('title')).toBe('Statuses: Starting')
    expect(q('status-button-dot')?.closest('[data-s]')?.getAttribute('data-s')).toBe('warn')
  })
})

describe('the fly-out, by keyboard and pointer', () => {
  it('is not mounted while it is closed', async () => {
    await mount()
    expect(flyout()).toBeNull()
    expect(rows()).toEqual([])
  })

  it('opens on a press, takes focus into itself, and says it is expanded', async () => {
    await mount()
    button().focus()
    await press(button())
    const f = flyout()!
    expect(f).not.toBeNull()
    expect(f.getAttribute('role')).toBe('dialog')
    expect(f.getAttribute('aria-label')).toBe('Statuses')
    expect(f.getAttribute('aria-modal')).toBe('false')
    expect(f.getAttribute('id')).toBe(button().getAttribute('aria-controls'))
    expect(button().getAttribute('aria-expanded')).toBe('true')
    expect(f.contains(document.activeElement)).toBe(true)
  })

  it('Escape closes it and gives focus back to the button', async () => {
    await mount()
    await press(button())
    expect(flyout()!.contains(document.activeElement)).toBe(true)
    await key(document.activeElement!, 'Escape')
    expect(flyout()?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button())
  })

  it('a press outside it closes it', async () => {
    await mount()
    await press(button())
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await settle()
    expect(flyout()?.getAttribute('data-open') ?? 'false').toBe('false')
  })

  it('focus leaving it closes it', async () => {
    await mount()
    await press(button())
    const other = document.createElement('button')
    document.body.appendChild(other)
    await act(async () => { other.focus() })
    await settle()
    expect(flyout()?.getAttribute('data-open') ?? 'false').toBe('false')
    other.remove()
  })

  it('a second press on the button closes it, and does not open it again', async () => {
    await mount()
    await press(button())
    await press(button())
    expect(button().getAttribute('aria-expanded')).toBe('false')
  })

  it('opening it clears nothing: the dot says what it said', async () => {
    await mount()
    const starting = listening()
    starting.services[0] = { ...starting.services[0], state: 'starting' }
    await act(async () => { handlers.diagnostics!(starting) })
    await settle()
    await press(button())
    expect(button().getAttribute('title')).toBe('Statuses: Starting')
  })
})

describe('the rows and their pins', () => {
  it('has one row for each group whose provider is on, led by the app', async () => {
    await mount()
    await press(button())
    expect(rows()).toEqual(['status-row-aicc', 'status-row-claude'])
  })

  it('a row for a group that is not pinned shows its parts as they are; the one only drawn when it is not well stays shut', async () => {
    await mount()
    await press(button())
    expect(q('status-claude-code')?.hasAttribute('data-gone')).toBe(false)
    expect(q('status-claude-ai')?.hasAttribute('data-gone')).toBe(false)
    expect(q('status-claude-api')?.hasAttribute('data-gone')).toBe(true)
  })

  it('a part that is news is out on the bar and shut in its row, the group\'s other parts staying in the row', async () => {
    ;(window.electronAPI.serviceStatus.get as any).mockResolvedValue({ ...providerStatus, claudeCode: { id: 'code', label: 'code', status: 'partial_outage' } })
    await mount()
    await press(button())
    expect(q('status-group-claude')?.hasAttribute('data-gone')).toBe(false)
    expect(q('status-claude-code')?.hasAttribute('data-gone')).toBe(true)
    expect(q('status-claude-ai')?.hasAttribute('data-gone')).toBe(false)
  })

  it('has no row for a provider that is off', async () => {
    await mount({ '*': false }, { claudeEnabled: false })
    await press(button())
    expect(rows()).toEqual(['status-row-aicc'])
    expect(q('status-pin-claude')).toBeNull()
  })

  it('a pin press moves the group to the bar, writes it to the settings and saves it, and says so', async () => {
    await mount()
    expect(q('status-group-claude')?.hasAttribute('data-gone')).toBe(true)
    await press(button())
    const pin = q('status-pin-claude') as HTMLButtonElement
    expect(pin.getAttribute('aria-pressed')).toBe('false')
    expect(pin.getAttribute('aria-label')).toBe('Pin Claude')
    expect(pin.getAttribute('title')).toBe('Pin')
    await press(pin)
    expect(useSettingsStore.getState().settings.statusPins).toEqual({ '*': false, claude: true })
    const wrote = saved.calls.filter(([k, v]) => k === 'settings' && v.statusPins?.claude === true)
    expect(wrote.length).toBeGreaterThan(0)
    expect(pin.getAttribute('aria-pressed')).toBe('true')
    expect(pin.getAttribute('aria-label')).toBe('Pin Claude')
    expect(pin.getAttribute('title')).toBe('Unpin')
    expect(q('status-group-claude')?.hasAttribute('data-gone')).toBe(false)
    // The other group is as it was.
    expect(q('status-pin-aicc')?.getAttribute('aria-pressed')).toBe('false')
    await press(pin)
    expect(useSettingsStore.getState().settings.statusPins).toEqual({ '*': false, claude: false })
  })

  it('a group that is pinned keeps its row, its logo and its pin, with its parts on the bar', async () => {
    await mount({ '*': false, claude: true })
    await press(button())
    const row = q('status-row-claude')!
    expect(row.hasAttribute('data-pinned')).toBe(true)
    expect(q('status-pin-claude')?.getAttribute('aria-pressed')).toBe('true')
    expect(q('status-group-claude')?.hasAttribute('data-gone')).toBe(false)
  })
})

describe('Services, pressed in the fly-out', () => {
  it('opens its overlay, closes the fly-out, and Escape gives focus back to the button', async () => {
    await mount()
    await press(button())
    await press(q('status-services')!)
    expect(q('services-panel')?.getAttribute('data-open')).toBe('true')
    expect(flyout()?.getAttribute('data-open') ?? 'false').toBe('false')
    await key(q('services-panel')!, 'Escape')
    expect(q('services-panel')?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(document.activeElement).toBe(button())
  })
})

describe('the live region', () => {
  const region = () => q('status-live') as HTMLElement

  it('is one polite status, visually hidden', async () => {
    await mount()
    expect(container.querySelectorAll('[role="status"][aria-live="polite"]')).toHaveLength(1)
    expect(region().getAttribute('role')).toBe('status')
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(region().className).toContain('sr-only')
    expect(region().textContent).toBe('')
  })

  it('says an incident once, when it is news: not on a render, a pin or the fly-out opening', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    await mount()
    let changes = 0
    const watcher = new MutationObserver((m) => { changes += m.length })
    // The region itself, and its parent (a region that is made again on every render is announced again).
    watcher.observe(region(), { childList: true, characterData: true, subtree: true })
    watcher.observe(region().parentElement!, { childList: true })
    await act(async () => { handlers.diagnostics!(crashed()) })
    // Wrong for 12 s: past the 10 s that make it news.
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(region().textContent).toBe('Services Down')
    watcher.takeRecords()
    changes = 0
    // The bar renders again (a push of the same state), a pin is pressed, the fly-out opens and closes.
    await act(async () => { handlers.diagnostics!(crashed()) })
    await act(async () => { button().click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    const pin = q('status-pin-aicc') as HTMLButtonElement
    await act(async () => { pin.click() })
    await act(async () => { button().click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    await act(async () => { button().click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    watcher.takeRecords()
    expect(region().textContent).toBe('Services Down')
    expect(changes).toBe(0)
    watcher.disconnect()
  })
})

describe('a machine that is well never makes the button slide out', () => {
  it('a machine that answered and holds no session any more is not lost: main says back, and the group folds again', async () => {
    useSessionStore.setState({ sessions: [TAB], activeSessionId: null })
    useLinkRetryStore.setState({ incidents: { t1: { word: 'gaveup', terminal: 1, since: NOW, shown: true } }, pressed: {} })
    await mount()
    expect(q('status-out-machine')).not.toBeNull()
    await act(async () => { linkRetryWord({ sessionId: 't1', word: 'back', terminal: 1 } as never) })
    await settle()
    expect(q('status-out-machine')).toBeNull()
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(true)
    expect(button().getAttribute('title')).toBe('Statuses')
  })

  // The review of the fold: this case had no card behind it (no helper reading, no tab in use, no ended tab), so it
  // passed whatever linkLost read. Built for real: the tab is in use with no link for over two minutes, its card says
  // unreachable, and its tab has ended; no tab gave up its link there (no lostAt), so nothing is lost.
  it('a tab only waiting for its link is not a loss: the card says unreachable, the bar slides nothing out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const waiting = { ...BUILD_BOX, inUse: 1 } as RemoteMachineView
    ;(window.electronAPI.machines.remote.state as any).mockResolvedValue({ machines: [waiting] })
    useHostAccountsStore.setState({ machines: [waiting] } as never)
    // The first read starts the wait; the next, two minutes and more later, finds it unanswered.
    const helpers = window.electronAPI.serviceHealth.helpers as any
    helpers.mockResolvedValueOnce(HELPERS).mockResolvedValue({ ...HELPERS, capturedAt: NOW + 200_000 })
    useSessionStore.setState({ sessions: [{ ...TAB, ptyExited: true }], activeSessionId: null })
    await mount()
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    await settle()
    const card = useLatestHelperCards.getState().cards?.find((c) => c.key === 'did-build')
    expect(card?.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(card?.linkLost).toBe(false)
    expect(q('status-out-machine')).toBeNull()
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(true)
    expect(button().getAttribute('title')).toBe('Statuses')
  })

  it('a link lost and then a Check that fails keeps the part: the machine is still lost', async () => {
    const lostBox = { ...BUILD_BOX, inUse: 0, reachable: false, lastSeen: NOW - 300_000, lastCheck: { at: NOW, ok: false } } as unknown as RemoteMachineView
    ;(window.electronAPI.machines.remote.state as any).mockResolvedValue({ machines: [lostBox] })
    useHostAccountsStore.setState({ machines: [lostBox] } as never)
    ;(window.electronAPI.serviceHealth.helpers as any).mockResolvedValue({
      ...HELPERS,
      machines: [{ id: 'did-build', holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null, history: { cpu: [], mem: [] }, linkedAt: null, lostAt: NOW - 1000 }],
    })
    useSessionStore.setState({ sessions: [{ ...TAB, ptyExited: true }], activeSessionId: null })
    await mount()
    const card = useLatestHelperCards.getState().cards?.find((c) => c.key === 'did-build')
    expect(card?.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(card?.linkLost).toBe(true)
    expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
    expect(q('status-out-reconnect')).not.toBeNull()
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(false)
  })

  it('a tab restarted while its machine is down ends Unreachable with Reconnect, never Reconnecting with no button', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    useSessionStore.setState({ sessions: [TAB], activeSessionId: null })
    await mount()
    // The link drops (terminal 1): after 10 s the part says Reconnecting, and has no button.
    await act(async () => { linkRetryWord({ sessionId: 't1', word: 'retrying', terminal: 1 } as never) })
    await act(async () => { await vi.advanceTimersByTimeAsync(LINK_WAIT_MS + 100) })
    await settle()
    expect(q('status-out-machine-state')?.textContent).toBe('Reconnecting')
    expect(q('status-out-reconnect')).toBeNull()
    // The user restarts the tab; the new terminal (2) starts nothing, and main says it gave up.
    await act(async () => { linkRetryWord({ sessionId: 't1', word: 'gaveup', terminal: 2 } as never) })
    await settle()
    expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
    expect(q('status-out-reconnect')).not.toBeNull()
  })

  it('a machine that gave up does slide out, as the group it is in, and the fly-out does not show it twice', async () => {
    useSessionStore.setState({ sessions: [TAB], activeSessionId: null })
    useLinkRetryStore.setState({ incidents: { t1: { word: 'gaveup', terminal: 1, since: NOW, shown: true } as never }, pressed: {} })
    await mount()
    expect(q('status-out-machine')).not.toBeNull()
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(false)
    expect(q('status-bar-services')?.hasAttribute('data-gone')).toBe(true)
  })
})

describe('motion', () => {
  it('draws the fly-out and the fold with the app\'s motion variable, which reduced motion sets to nothing', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8').replace(/\r\n/g, '\n')
    const from = css.indexOf('/* ---- the title bar statuses fold')
    expect(from).toBeGreaterThan(0)
    const block = css.slice(from, css.indexOf('/* ---- end of the title bar statuses fold', from))
    expect(block).toContain('var(--m)')
    // No fixed duration of its own in a transition or an animation of the fold: reduced motion zeroes --m.
    expect(block).not.toMatch(/(?:transition|animation)[^;]*\b(?!0s\b)\d+(?:\.\d+)?m?s\b/)
  })
})
