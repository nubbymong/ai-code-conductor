// @vitest-environment jsdom
/**
 * PARI42 PR 2: every limit on the strip says how old it is (scope section 4).
 * A window read ten minutes ago or more shows its figure and its age ("3h
 * old"); one past its reset says Not read and draws no figure; the age moves
 * on a tab with nothing else happening, once a minute, and a strip with no
 * limit on it starts no such timer. The harness is
 * session-status-strip-weekly-only.test.tsx's, with the timers faked too.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const profilesState: any = { profiles: [] }

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {}, waitingTo: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')

let container: HTMLDivElement
let root: Root

const NOW = new Date('2026-12-20T12:00:00.000Z')
const MIN = 60_000
const HOUR = 60 * MIN
const AHEAD = '2026-12-21T12:00:00.000Z'
const win = (key: string, label: string, percent: number, over: Record<string, unknown> = {}) =>
  ({ key, label, group: key.startsWith('session') ? 'session' : 'weekly', percent, resetsAt: AHEAD, severity: 'normal', ...over })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(NOW)
  composeRendererProviders()
  ;(globalThis as any).window.electronAPI = { pty: { write: vi.fn() } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: false }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  profilesState.profiles = []
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const tab = (extra: Record<string, unknown>) => {
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', contextPercent: 10, status: 'working', ...extra }]
}
const draw = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const ages = () => [...container.querySelectorAll('[data-testid="rate-limit-age"]')].map((e) => e.textContent)
const minuteTimers = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.filter((c) => c[1] === 60_000).length

describe('a limit on the strip says how old it is', () => {
  it('read three hours ago, its reset ahead: the figure and "3h old"', () => {
    tab({ usageReadAt: NOW.getTime() - 3 * HOUR, usageBuckets: [win('session:', '5h', 7), win('weekly_all:', 'Weekly', 40)] })
    draw()
    expect(container.textContent).toContain('7%')
    expect(ages()).toEqual(['3h old', '3h old'])
  })

  it('a window with a time of its own keeps it over the strip\'s: the one model read days ago says so beside figures read just now', () => {
    tab({ usageReadAt: NOW.getTime() - 1_000, usageBuckets: [win('session:', '5h', 7), win('weekly:Fable', 'Fable', 3, { readingAt: NOW.getTime() - 50 * HOUR })] })
    draw()
    expect(ages()).toEqual(['2d old'])
  })

  it('past its reset: Not read, and no figure for that window', () => {
    tab({ usageReadAt: NOW.getTime() - HOUR, usageBuckets: [win('session:', '5h', 7), win('weekly:Fable', 'Fable', 3, { resetsAt: '2026-12-20T06:00:00.000Z' })] })
    draw()
    const notRead = container.querySelector('[data-testid="rate-limit-no-reading"]') as HTMLElement
    expect(notRead.textContent).toBe('Fable:Not read')
    expect(container.textContent).not.toContain('3%')
    expect(container.textContent).not.toContain('--%')
  })

  it('its own figures, with no buckets (an account this computer does not hold): the time its status came', () => {
    tab({ usageReadAt: NOW.getTime() - 2 * HOUR, rateLimitCurrent: 30, rateLimitCurrentResets: AHEAD, rateLimitWeekly: 60, rateLimitWeeklyResets: AHEAD, usageBuckets: [] })
    draw()
    expect(ages()).toEqual(['2h old', '2h old'])
  })

  it('a status of a time not known (the one a machine kept): the figure, muted, with no age', () => {
    tab({ usageTimeUnknown: true, rateLimitCurrent: 30, rateLimitCurrentResets: AHEAD, rateLimitWeekly: 60, rateLimitWeeklyResets: AHEAD, usageBuckets: [] })
    draw()
    expect(container.textContent).toContain('30%')
    expect(ages()).toEqual([])
    expect(container.querySelectorAll('[data-muted="true"]').length).toBe(2)
  })
})

describe('extra usage says how old it is, by the same rule as a window', () => {
  const EXTRA = { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }
  const extraAges = () => [...container.querySelectorAll('[data-testid="extra-usage-age"]')].map((e) => e.textContent)

  it('read three hours ago: "3h old" beside the amount, with the windows or on its own figures; read just now, nothing', () => {
    tab({ usageReadAt: NOW.getTime() - 1_000, usageBuckets: [win('session:', '5h', 7)], rateLimitExtra: EXTRA, rateLimitExtraAt: NOW.getTime() - 3 * HOUR })
    draw()
    expect(container.textContent).toContain('extra: $5.00/$20')
    expect(extraAges()).toEqual(['3h old'])
    tab({ usageReadAt: NOW.getTime() - 1_000, rateLimitCurrent: 30, rateLimitCurrentResets: AHEAD, usageBuckets: [], rateLimitExtra: EXTRA, rateLimitExtraAt: NOW.getTime() - 3 * HOUR })
    draw()
    expect(extraAges()).toEqual(['3h old'])
    tab({ usageReadAt: NOW.getTime() - 1_000, usageBuckets: [win('session:', '5h', 7)], rateLimitExtra: EXTRA, rateLimitExtraAt: NOW.getTime() - 1_000 })
    draw()
    expect(extraAges()).toEqual([])
  })

  it('an extra usage that ages with nothing else to move starts the once-a-minute redraw', () => {
    const spy = vi.spyOn(globalThis, 'setInterval')
    tab({ usageBuckets: [win('session:', '5h', 7, { resetsAt: '2026-12-20T06:00:00.000Z' })], rateLimitExtra: EXTRA, rateLimitExtraAt: NOW.getTime() - MIN })
    draw()
    expect(minuteTimers(spy)).toBe(1)
  })
})

describe('the age moves while nothing else happens', () => {
  it('an idle tab whose figure passes ten minutes of age says so, with no other change', () => {
    tab({ usageReadAt: NOW.getTime() - 9 * MIN, usageBuckets: [win('session:', '5h', 7)] })
    draw()
    expect(ages()).toEqual([])
    act(() => { vi.advanceTimersByTime(2 * MIN) })
    expect(ages()).toEqual(['11m old'])
    act(() => { vi.advanceTimersByTime(60 * MIN) })
    expect(ages()).toEqual(['1h old'])
  })

  it('a strip that shows a limit starts one timer of a minute', () => {
    const spy = vi.spyOn(globalThis, 'setInterval')
    tab({ usageReadAt: NOW.getTime() - MIN, usageBuckets: [win('session:', '5h', 7)] })
    draw()
    expect(minuteTimers(spy)).toBe(1)
  })

  it('a strip with no limit on it starts none: no windows, rate limits off, and only a window past its reset', () => {
    const spy = vi.spyOn(globalThis, 'setInterval')
    tab({})
    draw()
    expect(minuteTimers(spy)).toBe(0)
    settingsState.settings.statusLine.showRateLimits = false
    tab({ usageReadAt: NOW.getTime() - HOUR, usageBuckets: [win('session:', '5h', 7)] })
    draw()
    expect(minuteTimers(spy)).toBe(0)
    settingsState.settings.statusLine.showRateLimits = true
    tab({ usageReadAt: NOW.getTime() - HOUR, usageBuckets: [win('session:', '5h', 7, { resetsAt: '2026-12-20T06:00:00.000Z' })] })
    draw()
    expect(minuteTimers(spy)).toBe(0)
  })
})
