// @vitest-environment jsdom
/**
 * Each rate-limit window on the status strip is decided from its own field
 * (2.1.3-beta.19 fix round 5). Claude Code can report a weekly window and no
 * 5-hour one: seen on every reading of a helper tab on the owner's Raspberry
 * Pi 5 (arm64) signed in by a setup token, whose status gave
 * rateLimitWeekly 68 with its reset, no rateLimitCurrent and no buckets. The
 * strip drew both windows as waiting ("--%", "waiting for the status line"),
 * because one branch on rateLimitCurrent decided both. Now the weekly bar
 * shows its figure and reset, and the 5-hour one says not reported; the
 * waiting meters show only while neither field has arrived. The same strip
 * serves local, SSH and helper tabs. The harness is
 * session-status-strip-remote-usage.test.tsx's.
 *
 * The clock is pinned (PR 763 fix round 7). The strip draws a window's bar
 * only while its reset is still ahead of Date.now() (a passed one is drawn
 * as no reading), and these readings name fixed resets. With the real
 * clock, "both fields" went red once 2026-11-26T20:00Z had passed (CI at
 * 20:22Z), and every weekly case would have gone red after 2026-11-30T03:00Z.
 * Only Date is faked: the strip's timers run as they do in the app.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const profilesState: any = { profiles: [] }

// getState too: a Codex tab's strip reads its footer through the store (providers/codex/composer.ts).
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
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({ useCodexReviewUsage: () => null }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')

let container: HTMLDivElement
let root: Root

/** The time these readings were taken at: before every reset they name. */
const READ_AT = new Date('2026-11-26T15:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(READ_AT)
  composeRendererProviders()
  ;(globalThis as any).window.electronAPI = { pty: { write: vi.fn() } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: true }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  profilesState.profiles = []
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

/** The Pi helper tab's reading: a weekly figure and its reset, nothing else. */
const WEEKLY_ONLY = { rateLimitWeekly: 68, rateLimitWeeklyResets: '2026-11-30T03:00:00.000Z', usageBuckets: [] }
const helperTab = (extra: Record<string, unknown>) => {
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u' }, contextPercent: 10, status: 'working', ...extra }]
}
const localTab = (extra: Record<string, unknown>) => {
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', contextPercent: 10, status: 'working', ...extra }]
}
const draw = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const pending = () => container.querySelectorAll('[data-testid="rate-limit-pending"]')
const notReported = () => container.querySelector('[data-testid="rate-limit-not-reported"]') as HTMLElement | null
const bar = (label: string) => container.querySelector(`[aria-label="${label} rate limit used"]`) as HTMLElement | null
/** Every title on the strip: none may say a window is still on its way. */
const titles = () => [...container.querySelectorAll('[title]')].map((e) => e.getAttribute('title') ?? '')

describe('the status strip decides each rate-limit window from its own field', () => {
  it('weekly only (a helper tab): the weekly bar shows 68% and its reset; the 5-hour one says not reported, never waiting', () => {
    helperTab(WEEKLY_ONLY)
    draw()
    expect(bar('Weekly')?.getAttribute('aria-valuenow')).toBe('68')
    // The meter's root, not the bar's parent: the strip's bar sits in a column that may give way (#922).
    const weekly = bar('Weekly')!.closest('[data-testid="limit-meter-weekly"]') as HTMLElement
    expect(weekly.textContent).toContain('68%')
    expect(weekly.textContent).toMatch(/resets /)
    expect(weekly.getAttribute('title')).toMatch(/^Weekly window .*resets /)
    expect(notReported()?.textContent).toBe('5h:not reported')
    expect(notReported()?.getAttribute('title')).toBe('Claude Code reported no 5-hour window for this account')
    expect(bar('5h')).toBeNull()
    expect(pending().length).toBe(0)
    expect(container.querySelector('[data-testid="statusline-pending"]')).toBeNull()
    expect(titles().some((t) => /waiting/i.test(t))).toBe(false)
    expect(container.textContent).not.toContain('--%')
  })

  it('weekly only with no provider set: the title names Claude Code, as the strip treats an unset provider as Claude', () => {
    localTab(WEEKLY_ONLY)
    delete sessionState.sessions[0].provider
    draw()
    expect(notReported()?.getAttribute('title')).toBe('Claude Code reported no 5-hour window for this account')
  })

  it('weekly only on a local tab reads the same (the strip is one for every kind of tab)', () => {
    localTab(WEEKLY_ONLY)
    draw()
    expect(bar('Weekly')?.getAttribute('aria-valuenow')).toBe('68')
    expect(notReported()).not.toBeNull()
    expect(pending().length).toBe(0)
  })

  it('neither field yet: both windows wait, as before', () => {
    helperTab({ usageBuckets: [] })
    draw()
    expect([...pending()].map((p) => p.getAttribute('title'))).toEqual([
      // L5.5: the words claim no wait for the status line.
      `5h window ${String.fromCharCode(0x2014)} no reading yet; it shows once the session reports one`,
      `Weekly window ${String.fromCharCode(0x2014)} no reading yet; it shows once the session reports one`,
    ])
    expect(notReported()).toBeNull()
  })

  it('both fields: both figures, as before', () => {
    helperTab({ rateLimitCurrent: 23, rateLimitCurrentResets: '2026-11-26T20:00:00.000Z', ...WEEKLY_ONLY })
    draw()
    expect(bar('5h')?.getAttribute('aria-valuenow')).toBe('23')
    expect(bar('Weekly')?.getAttribute('aria-valuenow')).toBe('68')
    expect(notReported()).toBeNull()
    expect(pending().length).toBe(0)
  })

  it('a hidden 5-hour window stays hidden when it is not reported', () => {
    helperTab(WEEKLY_ONLY)
    settingsState.settings.hiddenUsageBuckets = ['5h']
    draw()
    expect(notReported()).toBeNull()
    expect(bar('Weekly')?.getAttribute('aria-valuenow')).toBe('68')
  })
})

// CXF38 part 2 (2.1.3-beta.38): the owner's "we are not tracking codex
// credits (this i slike extra usage credits in claude but its credits based
// not cash based)". A Codex tab shows the account's credits where Claude's
// extra: sits, after the meters, and a report that left a window out ends
// the waiting meters for good: the credits alone, or not reported once.
// Never a zero bar (ADR-042).
describe('a Codex tab: the account\'s credits after the meters, and no waiting once a report has come', () => {
  const FIGURE = { hasCredits: true, unlimited: false, balance: 1250 }
  const codexTab = (extra: Record<string, unknown>) => {
    sessionState.sessions = [{ id: 's1', provider: 'codex', sessionType: 'local', contextPercent: 10, status: 'working', ...extra }]
  }
  const credits = () => container.querySelector('[data-testid="strip-credits"]') as HTMLElement | null
  const meters = () => [...container.querySelectorAll('[role="progressbar"]')].filter((b) => /rate limit/.test(b.getAttribute('aria-label') ?? ''))
  const BUCKETS = [
    { key: 'codex/300:', label: '5h', group: 'session', percent: 20, resetsAt: '2026-11-26T19:00:00.000Z', severity: 'normal' },
    { key: 'codex/10080:', label: 'Weekly', group: 'weekly', percent: 40, resetsAt: '2026-11-30T03:00:00.000Z', severity: 'normal' },
  ]

  it('with windows: the bars, then "credits: 1,250", muted and tabular, last in the meters', () => {
    codexTab({ usageBuckets: BUCKETS, rateLimitCurrent: 20, rateLimitWeekly: 40, allowanceReported: true, allowanceCredits: FIGURE })
    draw()
    expect(credits()?.textContent).toBe('credits: 1,250')
    expect(credits()!.className).toContain('tabular-nums')
    expect(credits()!.style.color).toBe('var(--text-muted)')
    expect(credits()!.parentElement!.lastElementChild).toBe(credits())
    expect(meters().map((b) => b.getAttribute('aria-valuenow'))).toEqual(['20', '40'])
    expect(container.textContent).not.toContain('extra:')
  })

  it('unlimited reads "credits: Unlimited"', () => {
    codexTab({ usageBuckets: BUCKETS, allowanceReported: true, allowanceCredits: { hasCredits: false, unlimited: true, balance: null } })
    draw()
    expect(credits()?.textContent).toBe('credits: Unlimited')
  })

  it('the legacy window fields draw the credits after them too', () => {
    codexTab({ rateLimitCurrent: 23, rateLimitCurrentResets: '2026-11-26T20:00:00.000Z', allowanceReported: true, allowanceCredits: FIGURE })
    draw()
    expect(bar('5h')?.getAttribute('aria-valuenow')).toBe('23')
    expect(credits()?.textContent).toBe('credits: 1,250')
  })

  it('credits and no window: the credits alone; no waiting meter, no --%, no zero bar', () => {
    codexTab({ allowanceReported: true, allowanceCredits: FIGURE })
    draw()
    expect(credits()?.textContent).toBe('credits: 1,250')
    expect(pending().length).toBe(0)
    expect(notReported()).toBeNull()
    expect(meters()).toEqual([])
    expect(container.textContent).not.toContain('--%')
  })

  it('neither: not reported, once; no waiting meter, no --%, no zero bar', () => {
    codexTab({ allowanceReported: true, allowanceCredits: undefined })
    draw()
    expect(container.querySelectorAll('[data-testid="rate-limit-not-reported"]').length).toBe(1)
    expect(notReported()?.textContent).toBe('Limits:not reported')
    expect(notReported()?.getAttribute('title')).toBe('Codex CLI reported no 5-hour or weekly window for this account')
    expect(credits()).toBeNull()
    expect(pending().length).toBe(0)
    expect(meters()).toEqual([])
    expect(container.textContent).not.toContain('--%')
    expect(container.textContent).not.toMatch(/\b0%/)
  })

  it('neither, with both windows hidden: nothing', () => {
    codexTab({ allowanceReported: true })
    settingsState.settings.hiddenUsageBuckets = ['5h', 'Weekly']
    draw()
    expect(notReported()).toBeNull()
    expect(pending().length).toBe(0)
  })

  it('before any report: both windows wait, as before', () => {
    codexTab({})
    draw()
    expect(pending().length).toBe(2)
    expect(credits()).toBeNull()
  })

  it('a malformed credits value on the record never reaches the render', () => {
    for (const bad of [{ hasCredits: 'yes', unlimited: false, balance: 5 }, { hasCredits: true, unlimited: false, balance: Number.NaN }, { hasCredits: true, unlimited: false, balance: '1250' }, 'credits', 7, [FIGURE], { hasCredits: true, unlimited: false, balance: -1 }]) {
      codexTab({ usageBuckets: BUCKETS, allowanceReported: true, allowanceCredits: bad })
      expect(() => draw()).not.toThrow()
      expect(credits(), JSON.stringify(bad)).toBeNull()
      expect(container.textContent).not.toContain('NaN')
    }
  })

  it('a Claude tab\'s extra: is unchanged, and no credits are drawn there', () => {
    localTab({ usageBuckets: BUCKETS.map((b) => ({ ...b, key: b.label === '5h' ? 'session:' : 'weekly:' })), rateLimitExtra: { enabled: true, utilization: 30, usedUsd: 12.5, limitUsd: 50 } })
    draw()
    const extra = [...container.querySelectorAll('span')].find((s) => s.textContent?.startsWith('extra:') && s.children.length === 1)
    expect(extra?.textContent).toBe('extra: $12.50/$50')
    expect(credits()).toBeNull()
  })

  // The mark is a scalar, so any host's or file's payload on the sentinel path
  // can put it on a record for its own tab: a Claude tab never reads it (its
  // waiting meters end on its own status line), nor draws credits it carries.
  it('a Claude tab reads neither the report mark nor credits off its record: its meters keep waiting', () => {
    for (const make of [localTab, helperTab]) {
      make({ allowanceReported: true, allowanceCredits: FIGURE })
      draw()
      expect(pending().length).toBe(2)
      expect(notReported()).toBeNull()
      expect(credits()).toBeNull()
      expect(container.textContent).not.toContain('credits:')
    }
    // With a window, the credits it carries are still not drawn.
    localTab({ usageBuckets: BUCKETS.map((b) => ({ ...b, key: b.label === '5h' ? 'session:' : 'weekly:' })), rateLimitCurrent: 20, rateLimitWeekly: 40, allowanceReported: true, allowanceCredits: FIGURE })
    draw()
    expect(credits()).toBeNull()
  })
})
