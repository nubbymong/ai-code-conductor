// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): the
 * machine part, and the 10 s Services waits before it says a service is wrong.
 *
 * On the title bar's AI Code Conductor group, in front of Services and Sentinel:
 *   [AICC | machine: dot, mark, name, state | session: name, Reconnect | Services | Sentinel]
 * with the words of the mockup and no sentence: Reconnecting, Unreachable, Not
 * reporting, Reconnect, "<n> sessions". The machine part is there only while a
 * session of the user's is open on it and its link is news (lib/linkRetry.ts
 * machinePartsOf holds the rule; status-session-rule.test.tsx pins it). Pressing the
 * machine opens Services; pressing the session opens that tab; Reconnect is there only
 * when it is Unreachable, and acts on the tabs the part names.
 *
 * T2: Services says Down, Degraded or Fallback only after the service has been in that
 * state for 10 s, with one timeout armed on entering it and cleared on leaving; Starting and
 * Restarting never arm it, and say what they said before.
 *
 * Mutants this must catch: Reconnect on a part that is not Unreachable; the first tab opened
 * for "<n> sessions" being the last; the machine part after Services; the 10 s dropped (or
 * armed for Starting); the timeout left armed after the service is well again.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type ServiceState } from '../../../src/shared/service-health'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const door = vi.hoisted(() => ({
  reconnectHeldTab: vi.fn(async (_id: string) => undefined),
  routeRun: vi.fn(),
  routeActionRun: vi.fn((_action: string, _id: string, _deps: unknown) => door.routeRun),
}))
vi.mock('../../../src/renderer/utils/heldLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/utils/heldLink')>()),
  reconnectHeldTab: door.reconnectHeldTab,
}))
vi.mock('../../../src/renderer/lib/routeStateToast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/lib/routeStateToast')>()),
  routeActionRun: door.routeActionRun,
  appRouteActionDeps: () => ({ tag: 'app-deps' }),
}))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))

const { default: MachineOutPart } = await import('../../../src/renderer/components/MachineOutPart')
const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { default: ConductorHealthPill } = await import('../../../src/renderer/components/ConductorHealthPill')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useHeldLinkStore } = await import('../../../src/renderer/utils/heldLink')
const { useLinkRetryStore, _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')
const { listenGoToSession } = await import('../../../src/renderer/lib/goToSession')
const { useLatestHelperCards } = await import('../../../src/renderer/components/services/latestHelperCards')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')

const NOW = 1_765_200_000_000

const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView

function tab(id: string, label: string, remote?: { did: string }): any {
  return {
    id, label, workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'idle', createdAt: 1,
    sessionType: remote ? 'ssh' : 'local',
    ...(remote ? { sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: remote.did } : {}),
  }
}
const T1 = tab('t1', 'demo-session', { did: 'did-build' })
const T2 = tab('t2', 'second-session', { did: 'did-build' })
const LOCAL = tab('t3', 'local-session')

const shown = (word: 'retrying' | 'gaveup') => ({ word, terminal: 1, since: NOW, shown: true })

let container: HTMLDivElement
let root: Root
/** What App does when a part asks to go to a session: it selects the tab and shows the sessions view. */
let wentTo: string[] = []
let stopListening: () => void = () => {}
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}

function arrange(o: { sessions?: any[]; incidents?: Record<string, ReturnType<typeof shown>>; held?: Record<string, unknown>; cards?: any[] | null } = {}): void {
  useSessionStore.setState({ sessions: o.sessions ?? [], activeSessionId: null })
  useHostAccountsStore.setState({ machines: [BUILD_BOX] } as never)
  useHeldLinkStore.setState({ tabs: (o.held ?? {}) as never })
  useLinkRetryStore.setState({ incidents: o.incidents ?? {} })
  useLatestHelperCards.setState({ cards: (o.cards ?? null) as never })
}

async function mount(onOpenServices: (from?: HTMLElement | null) => void = () => {}): Promise<void> {
  await act(async () => { root.render(createElement(MachineOutPart, { onOpenServices })) })
  await settle()
}

beforeEach(() => {
  _resetLinkRetryForTest()
  door.reconnectHeldTab.mockClear()
  door.routeActionRun.mockClear()
  door.routeRun.mockClear()
  wentTo = []
  stopListening = listenGoToSession((id) => { wentTo.push(id) })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  stopListening()
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useHeldLinkStore.setState({ tabs: {} })
  useLatestHelperCards.setState({ cards: null })
  vi.useRealTimers()
})

describe('the machine part', () => {
  it('draws nothing while no session of the user\'s has lost its link', async () => {
    arrange({ sessions: [T1] })
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('Unreachable: the machine\'s dot, mark, name and word, tinted down, with the session and Reconnect beside it', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await mount()
    const m = q('status-out-machine') as HTMLButtonElement
    expect(m.tagName).toBe('BUTTON')
    expect(m.className).toContain('cap-part')
    expect(m.getAttribute('data-tone')).toBe('down')
    expect(m.getAttribute('data-s')).toBe('down')
    expect(m.title).toBe('build-box: unreachable')
    expect(m.getAttribute('aria-label')).toBe('build-box: unreachable')
    expect(m.getAttribute('aria-haspopup')).toBe('dialog')
    expect(m.getAttribute('aria-expanded')).toBe('false')
    expect(q('status-out-machine-dot')).not.toBeNull()
    expect(q('status-out-machine-mark')?.querySelector('svg')).not.toBeNull()
    expect(q('status-out-machine-name')?.textContent).toBe('build-box')
    expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
    expect(q('status-out-session-name')?.textContent).toBe('demo-session')
    expect(q('status-out-reconnect')?.textContent).toBe('Reconnect')
  })

  it('says only the words of the mockup, in order: no sentence', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await mount()
    expect(container.textContent).toBe('build-boxUnreachabledemo-sessionReconnect')
  })

  it('the session button is titled Open <session> and opens that tab', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await mount()
    const go = q('status-out-session-name') as HTMLButtonElement
    expect(go.title).toBe('Open demo-session')
    await act(async () => { go.click() })
    expect(useSessionStore.getState().activeSessionId).toBe('t1')
    expect(wentTo).toEqual(['t1'])
  })

  it('Reconnect asks for the check of each tab the part names, and only then', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await mount()
    await act(async () => { (q('status-out-reconnect') as HTMLButtonElement).click() })
    expect(door.routeActionRun).toHaveBeenCalledWith('check', 't1', expect.objectContaining({ tag: 'app-deps' }))
    expect(door.routeRun).toHaveBeenCalledTimes(1)
  })

  it('Reconnecting: its word, tinted amber, and no Reconnect', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('retrying') } })
    await mount()
    expect(q('status-out-machine-state')?.textContent).toBe('Reconnecting')
    expect(q('status-out-machine')?.getAttribute('data-tone')).toBe('warn')
    expect(q('status-out-machine')?.title).toBe('build-box: reconnecting')
    expect(q('status-out-reconnect')).toBeNull()
  })

  it('Not reporting: from the helper card, amber, with the session and no Reconnect', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', state: { tone: 'needs', word: 'not reporting' } }
    arrange({ sessions: [T1], cards: [card] })
    await mount()
    expect(q('status-out-machine-state')?.textContent).toBe('Not reporting')
    expect(q('status-out-machine')?.getAttribute('data-tone')).toBe('warn')
    expect(q('status-out-session-name')?.textContent).toBe('demo-session')
    expect(q('status-out-reconnect')).toBeNull()
  })

  it('a card that needs a check, with no tab open on that machine, draws nothing', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', state: { tone: 'needs', word: 'unreachable' } }
    arrange({ sessions: [], cards: [card] })
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('two tabs on the machine say "2 sessions", titled for what the press does (the first), and open the first', async () => {
    arrange({ sessions: [T1, T2], incidents: { t1: shown('gaveup'), t2: shown('gaveup') } })
    await mount()
    const go = q('status-out-session-name') as HTMLButtonElement
    expect(go.textContent).toBe('2 sessions')
    expect(go.title).toBe('Open demo-session (first of 2)')
    await act(async () => { go.click() })
    expect(useSessionStore.getState().activeSessionId).toBe('t1')
    expect(wentTo).toEqual(['t1'])
    await act(async () => { (q('status-out-reconnect') as HTMLButtonElement).click() })
    expect(door.routeActionRun).toHaveBeenCalledWith('check', 't1', expect.objectContaining({ tag: 'app-deps' }))
    expect(door.routeActionRun).toHaveBeenCalledWith('check', 't2', expect.objectContaining({ tag: 'app-deps' }))
  })

  it('pressing the machine opens Services', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    const open = vi.fn()
    await mount(open)
    await act(async () => { (q('status-out-machine') as HTMLButtonElement).click() })
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('This computer: a local tab its helper holds, said in the tab\'s own word (Disconnected), and its Reconnect is the tab\'s own', async () => {
    arrange({ sessions: [LOCAL], incidents: { t3: shown('gaveup') }, held: { t3: { terminal: 1, off: true, pressed: false } } })
    await mount()
    expect(q('status-out-machine-name')?.textContent).toBe('This computer')
    expect(q('status-out-machine-state')?.textContent).toBe('Disconnected')
    expect(q('status-out-machine')?.title).toBe('This computer: disconnected')
    await act(async () => { (q('status-out-reconnect') as HTMLButtonElement).click() })
    expect(door.reconnectHeldTab).toHaveBeenCalledWith('t3')
    expect(door.routeActionRun).not.toHaveBeenCalled()
  })

  describe('two machines or more at once', () => {
    // One dropped network loses every machine together: the group holds ONE part, so Services and
    // Sentinel are never pushed out of the capsule (styles.css .cap-lost; measured in the Snap e2e).
    const OTHER_BOX = { ...BUILD_BOX, did: 'did-other', name: 'dev@other-box:22', target: 'dev@other-box:22', label: 'other-box' } as RemoteMachineView
    const OTHER = { ...tab('t4', 'other-session', { did: 'did-other' }), sshConfig: { host: 'other-box', port: 22, username: 'dev' } }

    function two(incidents: Record<string, ReturnType<typeof shown>>): void {
      arrange({ sessions: [OTHER, T1], incidents })
      useHostAccountsStore.setState({ machines: [BUILD_BOX, OTHER_BOX] } as never)
    }

    it('are one part, "2 machines", with the worst word, and the whole story in the hover', async () => {
      two({ t4: shown('gaveup'), t1: shown('retrying') })
      await mount()
      expect(container.querySelectorAll('[data-testid="status-out-machine"]')).toHaveLength(1)
      expect(container.querySelectorAll('[data-testid="status-out-session"]')).toHaveLength(1)
      expect(q('status-out-machine-name')?.textContent).toBe('2 machines')
      expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
      expect(q('status-out-machine-mark')).toBeNull()
      expect(q('status-out-machine')?.title).toBe('2 machines: other-box unreachable, build-box reconnecting')
      expect(q('status-out-machine')?.getAttribute('aria-label')).toBe('2 machines: other-box unreachable, build-box reconnecting')
    })

    it('name the session of the worst machine, and Reconnect acts on the lost tabs of both', async () => {
      two({ t4: shown('gaveup'), t1: shown('gaveup') })
      await mount()
      expect(q('status-out-session-name')?.textContent).toBe('2 sessions')
      expect(q('status-out-session-name')?.title).toBe('Open other-session (first of 2)')
      await act(async () => { (q('status-out-reconnect') as HTMLButtonElement).click() })
      expect(door.routeActionRun).toHaveBeenCalledWith('check', 't4', expect.objectContaining({ tag: 'app-deps' }))
      expect(door.routeActionRun).toHaveBeenCalledWith('check', 't1', expect.objectContaining({ tag: 'app-deps' }))
    })

    it('with one of them only reconnecting, the part is Reconnecting and has no button', async () => {
      two({ t4: shown('retrying'), t1: shown('retrying') })
      await mount()
      expect(q('status-out-machine-state')?.textContent).toBe('Reconnecting')
      expect(q('status-out-reconnect')).toBeNull()
    })
  })

  it('Reconnect leaves a tab whose link is up alone, on a machine where another tab is lost', async () => {
    const live = tab('t5', 'live-session', { did: 'did-build' })
    arrange({ sessions: [live, T1], incidents: { t1: shown('gaveup') } })
    await mount()
    expect(q('status-out-session-name')?.textContent).toBe('demo-session')
    await act(async () => { (q('status-out-reconnect') as HTMLButtonElement).click() })
    expect(door.routeActionRun).toHaveBeenCalledTimes(1)
    expect(door.routeActionRun).toHaveBeenCalledWith('check', 't1', expect.objectContaining({ tag: 'app-deps' }))
  })

  it('a machine whose card says its link is lost while its tab\'s link is up (a read older than the link) draws nothing, and no Reconnect', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', running: false, linkLost: true, state: { tone: 'needs', word: 'unreachable' } }
    arrange({ sessions: [T1], cards: [card] })
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('a card whose unreachable is a lost link, for a tab that has ended, draws the part, with Reconnect', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', running: false, linkLost: true, state: { tone: 'needs', word: 'unreachable' } }
    arrange({ sessions: [{ ...T1, ptyExited: true }], cards: [card] })
    await mount()
    expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
    expect(q('status-out-reconnect')).not.toBeNull()
  })

  it('a card that is unreachable only because its last Check failed, for a tab that has ended, draws nothing', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', running: false, linkLost: false, state: { tone: 'needs', word: 'unreachable' } }
    arrange({ sessions: [{ ...T1, ptyExited: true }], cards: [card] })
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('a card that needs a check, with a tab open there, draws nothing', async () => {
    const card = { key: 'did-build', name: 'build-box', kind: 'ubuntu', running: true, state: { tone: 'needs', word: 'needs check' } }
    arrange({ sessions: [{ ...T1, ptyExited: true }], cards: [card] })
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('names what it does: expanded while Services is open, Reconnect named for its machine, the group class for the width rules', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await act(async () => { root.render(createElement(MachineOutPart, { onOpenServices: () => {}, servicesOpen: true })) })
    await settle()
    expect(q('status-out-machine')?.getAttribute('aria-expanded')).toBe('true')
    expect(q('status-out-reconnect')?.getAttribute('aria-label')).toBe('Reconnect build-box')
    expect(q('status-out-machine')?.className).toContain('cap-lost')
    expect(q('status-out-session')?.className).toContain('cap-lost')
  })

  it('pressing the machine tells Services which button asked, so Escape gives focus back to it', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    const open = vi.fn()
    await mount(open)
    const button = q('status-out-machine') as HTMLButtonElement
    await act(async () => { button.click() })
    expect(open).toHaveBeenCalledWith(button)
  })

  it('a tab that is closed takes the part with it', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await mount()
    expect(q('status-out-machine')).not.toBeNull()
    await act(async () => { useSessionStore.setState({ sessions: [] }) })
    expect(q('status-out-machine')).toBeNull()
  })
})

// ── The title bar ──────────────────────────────────────────────────────────

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }],
  log: [],
}

describe('the title bar\'s AI Code Conductor group', () => {
  let linkHandler: ((w: { sessionId: string; terminal: number; word: string }) => void) | null
  let linkOff: ReturnType<typeof vi.fn>
  let onLinkRetry: ReturnType<typeof vi.fn>
  beforeEach(() => {
    linkHandler = null
    linkOff = vi.fn()
    onLinkRetry = vi.fn((cb: typeof linkHandler) => { linkHandler = cb; return linkOff })
    ;(globalThis as any).window.electronAPI = {
      window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
      serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
      serviceHealth: { get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) },
      pty: { onLinkRetry },
    }
  })

  const bar = async () => {
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
  }
  const group = () => container.querySelector('[data-testid="status-group-aicc"]') as HTMLElement

  it('leads the group: the logo, the machine, its session, then Services, then Sentinel', async () => {
    arrange({ sessions: [T1], incidents: { t1: shown('gaveup') } })
    await bar()
    const ids = Array.from(group().children).map((k) => k.getAttribute('data-testid') ?? (k.hasAttribute('data-conductor-pill') ? 'services' : k.className.split(' ')[0]))
    expect(ids).toEqual(['status-group-aicc-logo', 'status-out-machine', 'status-out-session', 'services', 'sentinel-cap'])
  })

  it('with nothing lost the group is as it was: the logo, Services, Sentinel', async () => {
    arrange({ sessions: [T1] })
    await bar()
    expect(Array.from(group().children)).toHaveLength(3)
  })

  it('hears main\'s words once: a gave-up word for an open tab brings the part, and leaving lets go', async () => {
    arrange({ sessions: [T1] })
    await bar()
    expect(onLinkRetry).toHaveBeenCalledTimes(1)
    expect(q('status-out-machine')).toBeNull()
    await act(async () => { linkHandler!({ sessionId: 't1', terminal: 1, word: 'gaveup' }) })
    expect(q('status-out-machine-state')?.textContent).toBe('Unreachable')
    act(() => { root.unmount() })
    expect(linkOff).toHaveBeenCalledTimes(1)
    root = createRoot(container)
  })
})

// ── T2 ─────────────────────────────────────────────────────────────────────

describe('Services waits 10 s before it says a service is wrong (T2)', () => {
  let pushed: Array<(s: DiagnosticsSnapshot) => void> = []
  const snap = (state: ServiceState, host?: 'in-process-fallback'): DiagnosticsSnapshot => ({
    capturedAt: NOW,
    services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state, ...(host ? { host } : {}) }],
    log: [],
  })
  const word = () => container.querySelector('[data-conductor-pill] .cap-word[data-on]')?.textContent ?? null
  const pill = () => container.querySelector('[data-conductor-pill]') as HTMLButtonElement
  async function start(first: DiagnosticsSnapshot): Promise<void> {
    vi.useFakeTimers()
    pushed = []
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: {
        get: vi.fn().mockResolvedValue(first),
        restart: vi.fn(),
        onUpdate: vi.fn().mockImplementation((cb: (s: DiagnosticsSnapshot) => void) => { pushed.push(cb); return () => {} }),
      },
      config: { save: vi.fn().mockResolvedValue(true) },
    }
    await act(async () => { root.render(createElement(ConductorHealthPill, { open: false, onOpen: () => {} })) })
    await settle()
  }
  const push = async (s: DiagnosticsSnapshot) => { await act(async () => { for (const cb of pushed) cb(s) }); await settle() }
  const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

  it('degraded for 9 s says nothing; at 10 s it says Degraded', async () => {
    await start(snap('listening'))
    await push(snap('degraded'))
    await advance(9_999)
    expect(word()).toBeNull()
    expect(pill().title).toBe('Services: all running')
    await advance(1)
    expect(word()).toBe('Degraded')
    expect(pill().title).toBe('Services: degraded')
  })

  it('down for 9 s says nothing; at 10 s it says Down, in red', async () => {
    await start(snap('listening'))
    await push(snap('crashed'))
    await advance(9_999)
    expect(word()).toBeNull()
    await advance(1)
    expect(word()).toBe('Down')
    expect(pill().getAttribute('data-tone')).toBe('down')
  })

  it('on fallback for 10 s says Fallback', async () => {
    await start(snap('listening'))
    await push(snap('degraded', 'in-process-fallback'))
    await advance(10_000)
    expect(word()).toBe('Fallback')
  })

  it('it is there from the first read when the app starts that way, after the same 10 s', async () => {
    await start(snap('degraded'))
    await advance(9_999)
    expect(word()).toBeNull()
    await advance(1)
    expect(word()).toBe('Degraded')
  })

  it('one timeout: degraded going to down keeps the first 10 s, and arms no second', async () => {
    await start(snap('listening'))
    const base = vi.getTimerCount()
    await push(snap('degraded'))
    expect(vi.getTimerCount()).toBe(base + 1)
    await advance(6_000)
    await push(snap('crashed'))
    expect(vi.getTimerCount()).toBe(base + 1)
    await advance(3_999)
    expect(word()).toBeNull()
    await advance(1)
    expect(word()).toBe('Down')
  })

  it('well again clears it, and a second time starts the 10 s over', async () => {
    await start(snap('listening'))
    const base = vi.getTimerCount()
    await push(snap('degraded'))
    await advance(5_000)
    await push(snap('listening'))
    expect(vi.getTimerCount()).toBe(base)
    await advance(60_000)
    expect(word()).toBeNull()
    await push(snap('degraded'))
    await advance(9_999)
    expect(word()).toBeNull()
    await advance(1)
    expect(word()).toBe('Degraded')
  })

  it('once said, it goes the moment the service is well again, and nothing is left armed', async () => {
    await start(snap('listening'))
    const base = vi.getTimerCount()
    await push(snap('degraded'))
    await advance(10_000)
    expect(word()).toBe('Degraded')
    await push(snap('listening'))
    expect(word()).toBeNull()
    expect(vi.getTimerCount()).toBe(base)
  })

  it('Starting and Restarting never arm it: they say what they said, at once', async () => {
    await start(snap('listening'))
    const base = vi.getTimerCount()
    await push(snap('starting'))
    expect(word()).toBe('Starting')
    expect(vi.getTimerCount()).toBe(base)
    await push(snap('restarting'))
    expect(word()).toBe('Restarting')
    expect(vi.getTimerCount()).toBe(base)
  })

  it('a slow app is said at once, over a service that has not yet been wrong for 10 s', async () => {
    await start(snap('listening'))
    const slow: DiagnosticsSnapshot = { ...snap('degraded'), freezes: [{ at: Date.now() - 21_000, ms: 20_000, kind: 'main', what: 'x', short: 'x', report: 'x' }] }
    await push(slow)
    expect(word()).toBe('Slow')
    await advance(10_000)
    expect(word()).toBe('Degraded')
  })
})
