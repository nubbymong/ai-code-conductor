// @vitest-environment jsdom
/**
 * 2.1.3-beta.32 D52 (aicc_planning #562), the window's half: a session whose
 * background agents or workflows are counting up under its prompt is awake.
 * The Watchdog sets `hasSubflows` on the session in its health push
 * (watchdog-subflows.test.ts holds how). Here:
 *  - the sleep store skips a flagged session, as it skips a monitor session;
 *  - the active store carries the flag from the push (seeded once from the
 *    current snapshot, as the sleep store is), and drops it with the push;
 *  - the card's working mark holds for a flagged session with no output, and
 *    attention and sleep still outrank it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore }
})

const { useActiveStore, setupActiveListeners, teardownActiveListeners, applyWatchdogSubflows } =
  await import('../../../src/renderer/stores/activeStore')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { DiagnosticsSnapshot, WatchdogSessionMonitor } from '../../../src/shared/service-health'

const mon = (sessionId: string, over: Partial<WatchdogSessionMonitor> = {}): WatchdogSessionMonitor => ({
  sessionId, status: 'monitoring', gaveUp: false, waitUntil: null, silent: false, idleMs: 0, ...over,
})
const snap = (sessions: WatchdogSessionMonitor[]): DiagnosticsSnapshot => ({
  capturedAt: 0, services: [], log: [],
  watchdog: { activeSessions: sessions.length, waitingSessions: 0, silentSessions: 0, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions },
})

describe('sleep store: a session with running sub-flows never sleeps', () => {
  beforeEach(() => useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 }))

  it('silent with the flag: no moon; silent without it: the moon', () => {
    const now = 1_000_000
    useSleepStore.getState().applyWatchdogSessions([
      { sessionId: 'a', silent: true, idleMs: 130_000, hasSubflows: true },
      { sessionId: 'b', silent: true, idleMs: 130_000, hasSubflows: false },
    ], now)
    expect(useSleepStore.getState().silentSince).toEqual({ b: now - 130_000 })
  })

  it('the flag dropping lets the moon in, from the Watchdog\'s idle count', () => {
    const now = 1_000_000
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 'a', silent: true, idleMs: 130_000, hasSubflows: true }], now)
    expect(useSleepStore.getState().silentSince.a).toBeUndefined()
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 'a', silent: true, idleMs: 140_000, hasSubflows: false }], now + 10_000)
    expect(useSleepStore.getState().silentSince.a).toBe(now + 10_000 - 140_000)
  })

  it('a flag coming up wakes a sleeping session at the next push', () => {
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 'a', silent: true, idleMs: 130_000 }], 1_000_000)
    expect(useSleepStore.getState().silentSince.a).toBeDefined()
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 'a', silent: true, idleMs: 135_000, hasSubflows: true }], 1_005_000)
    expect(useSleepStore.getState().silentSince.a).toBeUndefined()
  })
})

describe('active store: the flag from the health push', () => {
  let onUpdateCb: ((s: DiagnosticsSnapshot) => void) | null = null
  const off = vi.fn()
  let seed: DiagnosticsSnapshot = snap([])

  beforeEach(() => {
    onUpdateCb = null
    off.mockClear()
    seed = snap([])
    ;(window as any).electronAPI = {
      pty: { onData: vi.fn(() => () => {}) },
      serviceHealth: {
        get: vi.fn(() => Promise.resolve(seed)),
        onUpdate: vi.fn((cb: (s: DiagnosticsSnapshot) => void) => { onUpdateCb = cb; return off }),
      },
    }
    useSessionStore.setState({ sessions: [{ id: 'a' }, { id: 'b' }] as any })
  })
  afterEach(() => teardownActiveListeners())

  it('is seeded from the current snapshot, then follows each push', async () => {
    seed = snap([mon('a', { hasSubflows: true }), mon('b')])
    setupActiveListeners()
    await Promise.resolve(); await Promise.resolve()
    expect([...useActiveStore.getState().subflowIds]).toEqual(['a'])
    onUpdateCb!(snap([mon('a'), mon('b', { hasSubflows: true })]))
    expect([...useActiveStore.getState().subflowIds]).toEqual(['b'])
    onUpdateCb!(snap([]))   // no watcher: no flag
    expect(useActiveStore.getState().subflowIds.size).toBe(0)
  })

  it('sets state only when the set changes', () => {
    setupActiveListeners()
    let renders = 0
    const unsub = useActiveStore.subscribe(() => { renders++ })
    applyWatchdogSubflows([mon('a', { hasSubflows: true })])
    applyWatchdogSubflows([mon('a', { hasSubflows: true }), mon('b')])
    expect(renders).toBe(1)
    unsub()
  })

  it('teardown unsubscribes and clears the flag', () => {
    setupActiveListeners()
    onUpdateCb!(snap([mon('a', { hasSubflows: true })]))
    teardownActiveListeners()
    expect(off).toHaveBeenCalledTimes(1)
    expect(useActiveStore.getState().subflowIds.size).toBe(0)
  })

  it('a window without the health bridge still starts (the flag simply never comes)', () => {
    ;(window as any).electronAPI = { pty: { onData: vi.fn(() => () => {}) } }
    expect(() => setupActiveListeners()).not.toThrow()
    expect(useActiveStore.getState().subflowIds.size).toBe(0)
  })
})

describe('SessionRow: the working mark holds while sub-flows run', () => {
  let container: HTMLDivElement
  let root: Root
  const makeSession = (over: Partial<Session> = {}): Session => ({
    id: 's1', label: 'Long Workflows', workingDirectory: '/x', model: 'opus',
    color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', contextPercent: 30, ...over,
  } as Session)
  const baseProps = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const wbadge = () => container.querySelector('[data-testid="working-badge"]')
  const moon = () => container.querySelector('[data-testid="moon-badge"]')
  const render = (session: Session, props: any = {}) =>
    act(() => { root.render(createElement(SessionRow, { session, ...baseProps, ...props })) })

  beforeEach(() => {
    useActiveStore.setState({ activeIds: new Set(), subflowIds: new Set() })
    useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  it('a flagged session with no output in the last 2.5 s shows the working mark', () => {
    useActiveStore.setState({ subflowIds: new Set(['s1']) })
    render(makeSession())
    expect(wbadge()).not.toBeNull()
    expect(moon()).toBeNull()
  })

  it('without the flag and without output: no mark', () => {
    render(makeSession())
    expect(wbadge()).toBeNull()
  })

  it('attention still outranks it', () => {
    useActiveStore.setState({ subflowIds: new Set(['s1']) })
    render(makeSession(), { needsAttention: true })
    expect(wbadge()).toBeNull()
  })

  it('a shell card never shows it', () => {
    useActiveStore.setState({ subflowIds: new Set(['s1']) })
    render(makeSession({ shellOnly: true }))
    expect(wbadge()).toBeNull()
  })

  it('the flag and the push together: the store skips the moon and the card shows the mark', () => {
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 's1', silent: true, idleMs: 400_000, hasSubflows: true }])
    applyWatchdogSubflows([mon('s1', { silent: true, idleMs: 400_000, hasSubflows: true })])
    render(makeSession())
    expect(moon()).toBeNull()
    expect(wbadge()).not.toBeNull()
  })
})
