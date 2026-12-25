// @vitest-environment jsdom
/**
 * PARI42 PR 2, the age of a limit, on the whole path (the main session's ruling
 * on the third fault of one kind, "a figure drawn with a time that is not its
 * own"): the builder of the status, the fan-out (deliverStatus: Claude Code's
 * local status and a session helper's frames), the window's subscription and
 * store, and the words the strip draws, with made-up readings. Codex's local
 * status does not go through the fan-out: its telemetry sends it straight to
 * the window (providers/codex/lifecycle.ts), and so do its rows here. One rule,
 * and each row says the age every drawn window must show:
 *
 *   a window carries the time at which THAT window's figure was read; a time
 *   that belongs to the whole status is used only for a window that has none
 *   of its own; a window whose time is not known says so, and never borrows
 *   another's.
 *
 * Rows: one limit and two limits (Codex's builder, withAllowance, over the
 * rollout merge it uses, sent to the window as lifecycle.ts sends it); the
 * session's own figures only, a read only, both (Claude Code's local status,
 * through deliverStatus); a live status and a kept one; on this computer and
 * through the session helper (dispatchHelperStatus). A window
 * shows "<figure>" when it was read under ten minutes ago, "<figure>, 3h old"
 * after, and "<figure> (time not known)" muted with no age.
 *
 * The session's own two figures (rateLimitCurrent, rateLimitWeekly) are read
 * through the one function the strip draws them with (ownWindow), so their
 * age is pinned also where the strip draws windows instead of them.
 *
 * Not a row: a Codex tab through the helper. Its source draws only a reading
 * whose oldest limit is at most 90 s old (CODEX_REMOTE_USAGE_CURRENT_MS), so
 * no age of an hour can show there; the fresh case is the single-limit row.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountUsage, AllowanceReading, UsageBucket } from '../../../src/shared/usage-types'
import type { RemoteAccountUsage } from '../../../src/main/providers/types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-limit-age-path-')) as string
  })(),
}))

// Main's neighbours of the fan-out, as in statusline-helper-account.test.ts.
vi.mock('electron', () => ({ BrowserWindow: class {}, app: { getPath: () => h.dir, on: () => {} }, ipcMain: { handle: () => {}, on: () => {} } }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: Record<string, unknown>) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers', () => {
  const provider = { deliverStatusline: () => {}, healGlobalStatusline: () => {} }
  return { getProvider: () => provider, tryGetProvider: () => provider }
})
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))
vi.mock('../../../src/main/account-profiles', () => ({ listProfiles: () => [] }))
vi.mock('../../../src/main/usage/account-usage', () => ({
  fetchAccountUsage: () => { throw new Error('a helper tab never starts a usage check') },
  accountUsageNow: async () => { throw new Error('not asked here') },
  noteHelperTabSession: () => {},
  recordHelperTabUsage: () => {},
}))
// The renderer's neighbours of the strip, as in session-status-strip-limit-age.test.tsx; the session store and its subscription are the real ones.
const settingsState: any = { settings: {} }
const profilesState: any = { profiles: [] }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel(profilesState) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {}, waitingTo: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => {} }))

const { deliverStatus } = await import('../../../src/main/session-signals/status')
const { setStatusWindow } = await import('../../../src/main/session-signals/status-post')
const { dispatchHelperStatus, setHelperAccount, noteHelperStart, _resetHelperUsageForTest } = await import('../../../src/main/session-signals/helper-status')
const { withAllowance } = await import('../../../src/main/providers/codex/telemetry')
const { mergeRolloutRateLimits } = await import('../../../src/main/providers/codex/rate-limits')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')
const { ownWindow } = await import('../../../src/renderer/lib/limitWindows')
const { windowShown } = await import('../../../src/shared/usage-labels')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')

const MIN = 60_000
const HOUR = 60 * MIN
const T0 = Date.parse('2026-12-20T12:00:00.000Z')
const AHEAD = new Date(T0 + 30 * HOUR).toISOString()
const AHEAD_WEEK = new Date(T0 + 90 * HOUR).toISOString()
const DID = '0123456789abcdef0123456789abcdef'

// What the strip said of each window, in its order: "<label>: <figure>[, <age>][ (time not known)]".
type Said = Record<string, string>

let container: HTMLDivElement
let root: Root
let tab = 0
let id = ''
let toWindow: ((payload: unknown) => void) | null = null
const fakeWin = { isDestroyed: () => false, webContents: { send: (_channel: string, payload: unknown) => { act(() => { toWindow?.(payload) }) } } }

const mount = (provider: 'claude' | 'codex', sessionType: 'local' | 'ssh') => {
  id = `tab-${tab++}`
  ;(globalThis as any).window.electronAPI = { pty: { write: vi.fn() }, statusline: { onUpdate: (fn: (p: unknown) => void) => { toWindow = fn; return () => { toWindow = null } } } }
  useSessionStore.setState({ sessions: [{ id, label: id, status: 'working', provider, sessionType, contextPercent: 10 } as never] })
  const Host = () => { useStatuslineSubscription(id); return createElement(SessionStatusStrip, { sessionId: id }) }
  act(() => { root.render(createElement(Host)) })
}

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)) }

/** The meters the strip draws, as it says them. */
function said(): Said {
  const out: Said = {}
  for (const el of container.querySelectorAll('[role="progressbar"]')) {
    const label = el.getAttribute('aria-label') ?? ''
    if (!label.endsWith(' rate limit used')) continue
    const text = (el.getAttribute('aria-valuetext') ?? '').replace(' used', '')
    out[label.replace(' rate limit used', '')] = text + (el.closest('[data-muted="true"]') ? ' (time not known)' : '')
  }
  return out
}

/** What the session's own two figures say, through the function the strip draws them with. */
function ownSaid(): Record<string, string> {
  const s = useSessionStore.getState().sessions.find((x) => x.id === id) as any
  const out: Record<string, string> = {}
  for (const which of ['current', 'weekly'] as const) {
    const w = ownWindow(s, which)
    if (!w) continue
    const shown = windowShown(w, Date.now())
    out[which] = shown.kind === 'aged' ? `${shown.percent}%, ${shown.age}` : shown.kind === 'current' ? `${shown.percent}%` : shown.kind === 'time-unknown' ? `${shown.percent}% (time not known)` : shown.kind
  }
  return out
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(T0)
  composeRendererProviders()
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: false }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  profilesState.profiles = []
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  setStatusWindow(() => fakeWin as never)
  _resetHelperUsageForTest({ now: () => Date.now() })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  setStatusWindow(null)
  _resetHelperUsageForTest()
  vi.useRealTimers()
})
afterAll(() => { try { require('node:fs').rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ } })

const real = (key: string, label: string, group: string, percent: number, resetsAt: string, over: Partial<UsageBucket> = {}): UsageBucket => ({ key, label, group, percent, resetsAt, severity: 'normal', ...over })

// ── this computer, Claude Code's own status ──────────────────────────────────

describe('this computer: Claude Code\'s status line (the fan-out joins its own figures and the script\'s read)', () => {
  const own = { rateLimitCurrent: 30, rateLimitCurrentResets: AHEAD, rateLimitWeekly: 50, rateLimitWeeklyResets: AHEAD_WEEK }
  const read = () => [real('session:', '5h', 'session', 30, AHEAD), real('weekly_all:', 'Weekly', 'weekly', 50, AHEAD_WEEK), real('weekly_scoped:Fable', 'Fable', 'weekly', 60, AHEAD_WEEK)]
  const tick = (d: Record<string, unknown>) => deliverStatus({ sessionId: id, ...d } as never, () => fakeWin as never)

  it('the session\'s own figures only, a live status: both current', () => {
    mount('claude', 'local')
    tick(own)
    expect(said()).toEqual({ '5h': '30%', Weekly: '50%' })
    expect(ownSaid()).toEqual({ current: '30%', weekly: '50%' })
  })

  it('a read only, a live status: every window current', () => {
    mount('claude', 'local')
    tick({ usageBuckets: read() })
    expect(said()).toEqual({ '5h': '30%', Weekly: '50%', Fable: '60%' })
  })

  it('both, a live status: every window current', () => {
    mount('claude', 'local')
    tick({ ...own, usageBuckets: read() })
    expect(said()).toEqual({ '5h': '30%', Weekly: '50%', Fable: '60%' })
    expect(ownSaid()).toEqual({ current: '30%', weekly: '50%' })
  })

  it('a kept read: the read was taken three hours ago, a live status of the figures alone comes now: the figures current, the limit by model three hours old', () => {
    mount('claude', 'local')
    vi.setSystemTime(T0 - 3 * HOUR)
    tick({ ...own, usageBuckets: read() })
    vi.setSystemTime(T0)
    tick({ ...own, rateLimitCurrent: 61, rateLimitWeekly: 54 })
    expect(said()).toEqual({ '5h': '61%', Weekly: '54%', Fable: '60%, 3h old' })
    expect(ownSaid()).toEqual({ current: '61%', weekly: '54%' })
  })
})

// ── this computer, Codex's own status ────────────────────────────────────────

describe('this computer: Codex\'s status (withAllowance over the rollout\'s readings)', () => {
  /** One rollout rate_limits snapshot: a limit with its windows, as Codex writes it. */
  const snapshot = (limitId: string, name: string | null, primary: number | null, secondary: number | null) => ({
    limit_id: limitId, ...(name ? { limit_name: name } : {}),
    ...(primary !== null ? { primary: { used_percent: primary, window_minutes: 300, resets_at: Math.floor((T0 + 30 * HOUR) / 1000) } } : {}),
    ...(secondary !== null ? { secondary: { used_percent: secondary, window_minutes: 10080, resets_at: Math.floor((T0 + 90 * HOUR) / 1000) } } : {}),
  })
  /** The readings of a session's token_count events (oldest first), merged as the telemetry merges them, then the status the builder makes, sent to the window as providers/codex/lifecycle.ts sends it (never through deliverStatus). */
  function build(events: Array<{ at: number | null; limits: unknown }>): void {
    let held: AllowanceReading | null = null
    for (const e of events) held = mergeRolloutRateLimits(held, e.limits, e.at, T0)
    fakeWin.webContents.send('statusline:update', withAllowance({ sessionId: id } as never, held, true))
  }

  it('one limit, read just now: every window current, and the session\'s own figures too', () => {
    mount('codex', 'local')
    build([{ at: T0 - 5_000, limits: snapshot('codex', null, 22, 41) }])
    expect(said()).toEqual({ '5h': '22%', Weekly: '41%' })
    expect(ownSaid()).toEqual({ current: '22%', weekly: '41%' })
  })

  it('one limit, read three hours ago: every window says three hours, and so do the session\'s own figures', () => {
    mount('codex', 'local')
    build([{ at: T0 - 3 * HOUR, limits: snapshot('codex', null, 22, 41) }])
    expect(said()).toEqual({ '5h': '22%, 3h old', Weekly: '41%, 3h old' })
    expect(ownSaid()).toEqual({ current: '22%, 3h old', weekly: '41%, 3h old' })
  })

  it('two limits, the default one read 20 hours ago and the other just now: "20h old" on the first, nothing on the second (the recheck\'s case)', () => {
    mount('codex', 'local')
    build([
      { at: T0 - 20 * HOUR, limits: snapshot('codex', null, null, 55) },
      { at: T0 - 1_000, limits: snapshot('codex_other', 'Other', null, 12) },
    ])
    expect(said()).toEqual({ Weekly: '55%, 20h old', 'Other Weekly': '12%' })
    expect(ownSaid()).toEqual({ weekly: '55%, 20h old' })
  })

  it('two limits the other way round: the default one just now, the other 20 hours ago: the figures current, the other\'s "20h old"', () => {
    mount('codex', 'local')
    build([
      { at: T0 - 20 * HOUR, limits: snapshot('codex_other', 'Other', null, 12) },
      { at: T0 - 1_000, limits: snapshot('codex', null, 22, 41) },
    ])
    expect(said()).toEqual({ '5h': '22%', Weekly: '41%', 'Other Weekly': '12%, 20h old' })
    expect(ownSaid()).toEqual({ current: '22%', weekly: '41%' })
  })

  it('a limit whose time is not known says so, and does not borrow the other\'s: muted with no age, the other limit\'s own time beside it', () => {
    mount('codex', 'local')
    build([
      { at: null, limits: snapshot('codex', null, 22, 41) },
      { at: T0 - 2 * HOUR, limits: snapshot('codex_other', 'Other', null, 12) },
    ])
    expect(said()).toEqual({ '5h': '22% (time not known)', Weekly: '41% (time not known)', 'Other Weekly': '12%, 2h old' })
    expect(ownSaid()).toEqual({ current: '22% (time not known)', weekly: '41% (time not known)' })
  })
})

// ── through the session helper ───────────────────────────────────────────────

describe('through the session helper (dispatchHelperStatus: the frame\'s own figures and the reading this computer holds of the account)', () => {
  const frame = (five: number, week: number) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: AHEAD, rateLimitWeekly: week, rateLimitWeeklyResets: AHEAD })
  /** The reading this computer holds of the account: read three hours ago, with the week and a limit by model past the frame's figures. */
  const heldReading = (): AccountUsage => ({
    profileId: 'profile-work', email: 'me@example.com', name: 'Work', isPrimary: false, active: true, status: 'ok', fetchedAt: T0 - 3 * HOUR,
    buckets: [real('session:', '5h', 'session', 12, AHEAD), real('weekly_all:', 'Weekly', 'weekly', 70, AHEAD), real('weekly_scoped:Fable', 'Fable', 'weekly', 63, AHEAD)],
  })
  const source = (): RemoteAccountUsage => ({
    profiles: async () => [{ id: 'profile-work', accountEmail: 'me@example.com' }],
    usage: async () => heldReading(),
    tabSession: async () => {},
    tabReading: async () => {},
  })

  it('a live frame: the frame\'s own window current, the reading\'s higher week and its limit by model each say the reading\'s three hours', async () => {
    mount('claude', 'ssh')
    setHelperAccount(id, { account: 'me@example.com' }, source())
    noteHelperStart(id, 'launch', DID)
    await settle()
    dispatchHelperStatus(id, frame(30, 50))
    await settle()
    expect(said()).toEqual({ '5h': '30%', Weekly: '70%, 3h old', Fable: '63%, 3h old' })
    expect(ownSaid()).toEqual({ current: '30%', weekly: '50%' })
  })

  it('the status a machine kept (an attach): its own figures muted with no age, and the reading\'s limit by model still says its own three hours', async () => {
    mount('claude', 'ssh')
    setHelperAccount(id, { account: 'me@example.com' }, source())
    noteHelperStart(id, 'attach', DID)
    await settle()
    dispatchHelperStatus(id, frame(90, 95))
    await settle()
    expect(said()).toEqual({ '5h': '90% (time not known)', Weekly: '95% (time not known)', Fable: '63%, 3h old' })
    expect(ownSaid()).toEqual({ current: '90% (time not known)', weekly: '95% (time not known)' })
  })
})
