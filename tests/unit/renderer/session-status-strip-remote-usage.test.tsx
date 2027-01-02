// @vitest-environment jsdom
/**
 * The status strip of a tab through the session helper on another machine
 * (plan 2.1.3-beta.19, section 3): where this computer
 * holds the tab's account, its per-model weekly bars and extra usage, from
 * this computer's own reading; where it does not, the strip says "not
 * available" with the reason, beside the five-hour and weekly figures the
 * host's own status line gives. Never an empty or zero bar for a missing
 * source. The harness is session-status-strip-surface.test.tsx's.
 *
 * The clock is pinned (PR 763 fix round 7): the strip draws a window's bar
 * only while its reset is still ahead of Date.now(), and the 1280 px case
 * names a fixed weekly reset, so with the real clock it would go red after
 * 2026-11-30T09:00Z (session-status-strip-weekly-only.test.tsx went red so
 * at 20:22Z on 2026-11-26). Only Date is faked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../../helpers/window-providers'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Mutable mock state so individual tests can vary session/settings/profiles.
const sessionState: any = { sessions: [{ id: 's1', provider: 'claude', contextPercent: 10 }] }
const settingsState: any = { settings: { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }
const restartState = vi.hoisted(() => ({ restart: vi.fn() }))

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
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: restartState.restart }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { STRIP_CONTROLS_CLASS } = await import('../../../src/renderer/components/session-strip-layout')

let container: HTMLDivElement
let root: Root

/** The time these readings were taken at: before every reset they name. */
const READ_AT = new Date('2026-11-26T15:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(READ_AT)
  ;(globalThis as any).window.electronAPI = { pty: { write: vi.fn() } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // Reset to defaults each test.
  sessionState.sessions = [{ id: 's1', provider: 'claude', contextPercent: 10 }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  profilesState.profiles = []
  restartState.restart.mockClear()
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

const note = () => container.querySelector('[data-testid="remote-usage-not-shown"]') as HTMLElement | null
const bars = () => [...container.querySelectorAll('[role="progressbar"]')].map((b) => b.getAttribute('aria-label') ?? '')
/** A helper tab (an SSH Claude Code tab) with the rate-limit meters on. */
const helperTab = (extra: Record<string, unknown> = {}) => {
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u' }, contextPercent: 10, status: 'working', ...extra }]
  settingsState.settings.statusLine = { font: 'sans', fontSize: 11, showRateLimits: true }
}
const draw = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })

describe('a helper tab\'s per-model weekly bars and extra usage', () => {
  it('an account this computer does not hold: the host\'s five-hour and weekly bars, then "not available" with the reason', () => {
    helperTab({ rateLimitCurrent: 30, rateLimitWeekly: 40, usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
    draw()
    expect(note()?.textContent).toBe('Model limits: not available')
    expect(note()?.getAttribute('title')).toMatch(/^Not available: this machine uses its own sign-in\./)
    expect(bars()).toEqual(['5h rate limit used', 'Weekly rate limit used'])
    // No extra usage block, and no bar of any per-model limit.
    expect(container.textContent).not.toContain('extra:')
  })

  it('held, with no usage reading yet: "not available", the reason in its title, never a zero bar', () => {
    helperTab({ rateLimitCurrent: 30, usageBuckets: [], remoteUsageNotShown: 'no-reading', rateLimitExtra: { enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 } })
    draw()
    expect(note()?.textContent).toBe('Model limits: not available')
    expect(note()?.getAttribute('title')).toMatch(/has no usage reading of it yet\. The tab shows its own 5-hour and weekly figures from its next status line update\.$/)
    expect(container.textContent).not.toContain('extra:')
    expect(container.textContent).not.toMatch(/\b0%/)
  })

  it('before the host\'s first status: the waiting meters and the reason, no value', () => {
    helperTab({ remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
    draw()
    expect(container.querySelectorAll('[data-testid="rate-limit-pending"]').length).toBe(2)
    expect(note()).not.toBeNull()
    expect(container.textContent).not.toMatch(/\d+%/)
  })

  it('an account this computer holds: its bars, per-model weekly too, and its extra usage; no note', () => {
    helperTab({
      rateLimitCurrent: 30,
      usageBuckets: [
        { key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: '', severity: 'normal' },
        { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 40, resetsAt: '', severity: 'normal' },
        { key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent: 63, resetsAt: '', severity: 'normal' },
      ],
      rateLimitExtra: { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 },
    })
    draw()
    expect(note()).toBeNull()
    expect(bars()).toEqual(['5h rate limit used', 'Weekly rate limit used', 'Fable rate limit used'])
    expect(container.textContent).toContain('extra: $5.00/$20')
  })

  it('a tab with no reason (today\'s SSH tab, a local tab) shows no note', () => {
    helperTab({ rateLimitCurrent: 30 })
    draw()
    expect(note()).toBeNull()
  })
})

/**
 * 2.1.3-beta.25 plan phase 5 fix round 1 (review MINOR 4): a Codex session on
 * another machine shows the note too since it reads its account. Claude
 * Code's titles spoke of extra usage, which Codex has none of (its credits are
 * a count), and of what the machine signs in with; a Codex session's own say
 * what is missing (the limits by model) and that the five-hour and weekly bars
 * beside it are Codex's own on that machine.
 */
describe('a Codex session on another machine: the note in its own words', () => {
  const codexTab = (extra: Record<string, unknown>) => helperTab({ provider: 'codex', ...extra })

  it('no reading of the account on this computer: the machine\'s five-hour and weekly bars, and a note about the limits by model alone', () => {
    codexTab({ rateLimitCurrent: 30, rateLimitWeekly: 40, usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
    draw()
    expect(note()?.textContent).toBe('Model limits: not available')
    const title = note()!.getAttribute('title')!
    expect(title).toBe('Not available: this computer holds no reading of the account this tab runs as on its machine. The 5-hour and weekly bars beside it are Codex\'s own, from that machine.')
    expect(bars()).toEqual(['5h rate limit used', 'Weekly rate limit used'])
  })

  it('no current reading: says so, and that one comes from a Codex session on this computer', () => {
    codexTab({ rateLimitCurrent: 30, rateLimitWeekly: 40, usageBuckets: [], remoteUsageNotShown: 'no-reading' })
    draw()
    expect(note()?.textContent).toBe('Model limits: not available')
    expect(note()!.getAttribute('title')).toBe('Not available: this computer has no current reading of the account this tab runs as (it has one, for example, while a Codex session on this computer uses that account). The 5-hour and weekly bars beside it are Codex\'s own, from that machine.')
  })

  it('neither title speaks of extra usage, or of what the machine signs in with; a Claude Code tab keeps its own words', () => {
    for (const why of ['own-sign-in', 'no-reading'] as const) {
      codexTab({ rateLimitCurrent: 30, usageBuckets: [], remoteUsageNotShown: why })
      draw()
      const title = note()!.getAttribute('title')!
      expect(title, why).not.toMatch(/extra usage/i)
      expect(title, why).not.toContain('this machine uses its own sign-in')
      expect(title, why).not.toMatch(/\bCodex tab\b/)
      helperTab({ rateLimitCurrent: 30, usageBuckets: [], remoteUsageNotShown: why })
      draw()
      expect(note()!.getAttribute('title'), why).not.toContain('Codex')
    }
    helperTab({ rateLimitCurrent: 30, usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
    draw()
    expect(note()!.getAttribute('title')).toBe('Not available: this machine uses its own sign-in. This computer does not hold the account this tab runs as.')
  })
})

/**
 * 2.1.3-beta.19 text smoke (#36): at 1280x768 with the sidebar open the note
 * showed only its first 7 px (an "M" between "Weekly: --%" and the model
 * pill): it sat inside the strip's middle row, which is flex-1, min-w-0 and
 * overflow-hidden (it clips what does not fit), at x 1036 of a row ending at
 * 1043, needing 263 px. It is now a shrink-0 sibling AFTER that row, so the
 * row gives way and the note keeps its whole width inside the strip, at any
 * window width; and its label is short, its reason in the title.
 *
 * jsdom lays nothing out, so this pins the structure that decides it: in a
 * flex row, a shrink-0 child is never narrower than its content, and only the
 * min-w-0 clipping sibling before it is clipped.
 */
describe('the note is never clipped by the strip\'s middle row (text smoke #36)', () => {
  it('a helper tab at 1280 px: the note is a shrink-0 child of the strip after the clipped row, not inside it; its label is short', () => {
    helperTab({ rateLimitCurrent: 30, rateLimitWeekly: 40, usageBuckets: [], remoteUsageNotShown: 'no-reading', modelName: 'Opus 5.5' })
    draw()
    const n = note()!
    expect(n).not.toBeNull()
    // Not inside any clipping row.
    for (let el = n.parentElement; el && el !== container; el = el.parentElement) {
      expect((el.classList.contains('overflow-hidden') || el.classList.contains('overflow-x-clip')) && el.classList.contains('min-w-0'), `clipped by ${el.className}`).toBe(false)
    }
    // Its own parent is the strip's row, beside the clipped middle row, which comes before it.
    const middle = n.parentElement!.querySelector(':scope > .overflow-x-clip.min-w-0')
    expect(middle).not.toBeNull()
    expect(middle!.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(middle!.contains(n)).toBe(false)
    expect(n.textContent).toBe('Model limits: not available')
    expect(n.textContent!.length).toBeLessThanOrEqual(27)
  })

  /**
   * 2.1.3-beta.19 release smoke (g04-header-rocky.png, o06 and q04 on the
   * owner's Raspberry Pi 5 (arm64)): at 1280x768, with the host's weekly figure
   * and no 5-hour one, the note kept its whole width and the middle row was
   * cut where the note began: "5h: not reported  W  Model limits: not
   * available". The row was `flex-1` (a basis of 0: it gets only what the
   * others leave) beside a note that did not shrink. Now the row's basis is
   * its content (`flex-auto`) and the note takes the whole shortfall, down to
   * three characters, with an ellipsis and its reason in its title: when the
   * strip is too narrow the note gives way first, and the weekly meter keeps
   * its width. jsdom lays nothing out, so this pins the classes that decide it.
   */
  it('a helper tab at 1280 px with a weekly figure only: the weekly bar beside the note, and the note gives way first', () => {
    helperTab({ rateLimitWeekly: 75, rateLimitWeeklyResets: '2026-11-30T09:00:00Z', usageBuckets: [], remoteUsageNotShown: 'own-sign-in', modelName: 'Opus 5.5' })
    draw()
    const n = note()!
    expect(n).not.toBeNull()
    expect(container.querySelector('[data-testid="rate-limit-not-reported"]')?.textContent).toBe('5h:not reported')
    expect(bars()).toEqual(['Weekly rate limit used'])
    const middle = n.parentElement!.querySelector(':scope > .overflow-x-clip.min-w-0') as HTMLElement
    expect(middle).not.toBeNull()
    expect(middle.contains(container.querySelector('[aria-label="Weekly rate limit used"]'))).toBe(true)
    // The row's basis is its content: never flex-1's 0.
    expect(middle.classList.contains('flex-auto')).toBe(true)
    expect(middle.classList.contains('flex-1')).toBe(false)
    // The note shrinks first and furthest, with an ellipsis; its reason stays
    // in its title. Since PR 763 fix round 9 it stops at three characters.
    // Renewed for #922: the note's shrink leaves the telemetry no share of a
    // shortfall, not even the fraction of a px that leaves a reset time out.
    for (const c of ['min-w-[3ch]', 'truncate', 'shrink-[100000000]']) expect(n.classList.contains(c), c).toBe(true)
    expect(n.classList.contains('shrink-0')).toBe(false)
    expect(n.getAttribute('title')).toMatch(/^Not available: this machine uses its own sign-in\./)
    // Nothing else beside the row takes the space it needs: every other child of the strip's row is shrink-0,
    // but the controls (2.1.3-beta.31), whose minimum is their pills and
    // buttons: they give way only by a Codex pill's note, which is cut to nothing first.
    for (const el of [...n.parentElement!.children]) {
      if (el === middle || el === n) continue
      if (el.getAttribute('data-testid') === 'strip-controls') { expect((el as HTMLElement).className).toBe(STRIP_CONTROLS_CLASS); continue }
      expect((el as HTMLElement).classList.contains('shrink-0') || el.getAttribute('aria-hidden') === 'true', (el as HTMLElement).className).toBe(true)
    }
  })

  /**
   * PR 763 fix round 9 (the 2.1.3-beta.19 release smoke re-read, its item 8;
   * j01-strip-zoom.png): at the default 1280x768 window, on an SSH Persistent
   * tab through the helper, the note shrank to 0 px (it could be neither seen
   * nor hovered) and the row was still 15 px short (628 px for 643), so the
   * weekly meter showed "Weekly: [bar] --", its "%" cut off. Now the note
   * stops at three characters, the row's items sit 8 px apart (gap-2, was 12),
   * and the context meter's track is the one item in the row that gives way
   * (64 px down to 24 px) before the row is cut. jsdom lays nothing out, so
   * this pins the classes; tests/e2e/session-strip-1280.spec.ts measures
   * them in the real app at 1280x768. Red on 38e0edcb. Since PR 763 fix
   * round 10 the row is the text row inside the strip's telemetry, and the
   * meters follow it there (the next case). The
   * track sits in the meter's give box, beside the window in brackets where
   * a session has an auto-compact level, and still gives way down to its
   * 24 px floor (`min-w-6`; round 1's 48 px floor, `min-w-12`, cut the row
   * at 1280). The box counts its floor and grows with the
   * room left, and the cost, the lines changed and the duration sit in a
   * give box of their own after it (the next describe), which gives way only
   * once the context box is at its floor; every other item of the row keeps
   * its width.
   */
  it('at 1280 px: the note keeps three characters, the row is gap-2, and in the row only the context box and the figures\' box give way', () => {
    helperTab({ inputTokens: 500, contextWindowSize: 1_000_000, contextPercent: 0, costUsd: 0.5159, linesAdded: 0, totalDurationMs: 77_000, usageBuckets: [], remoteUsageNotShown: 'no-reading', modelName: 'Opus 5.5' })
    settingsState.settings.statusLine = { font: 'sans', fontSize: 11, showRateLimits: true, showTokens: true, showContextBar: true, showCost: true, showLinesChanged: true, showDuration: true }
    draw()
    const n = note()!
    expect(n).not.toBeNull()
    expect(n.classList.contains('min-w-[3ch]')).toBe(true)
    expect(n.classList.contains('min-w-0')).toBe(false)
    const telemetry = n.parentElement!.querySelector(':scope > .overflow-x-clip.min-w-0') as HTMLElement
    expect(telemetry).not.toBeNull()
    expect(telemetry.classList.contains('gap-x-2')).toBe(true)
    // The text row and the meters are one part of the telemetry (#922).
    const readings = telemetry.firstElementChild as HTMLElement
    expect(readings.classList.contains('gap-2')).toBe(true)
    const middle = readings.querySelector(':scope > .overflow-hidden.min-w-0') as HTMLElement
    expect(middle).not.toBeNull()
    expect(middle.classList.contains('gap-2')).toBe(true)
    expect(middle.classList.contains('gap-3')).toBe(false)
    // The context meter draws no box of its own: its give box (the track's)
    // and its percentage are the row's items.
    const ctx = middle.querySelector(':scope > [data-testid="strip-context"]') as HTMLElement
    expect(ctx).not.toBeNull()
    expect(ctx.classList.contains('contents')).toBe(true)
    const [wrap, pct] = [...ctx.children] as HTMLElement[]
    const give = wrap.firstElementChild as HTMLElement
    expect(give.getAttribute('data-testid')).toBe('strip-context-give')
    expect(wrap.classList.contains('shrink-0')).toBe(false)
    expect(wrap.classList.contains('min-w-8'), 'the box holds the 24 px floor and the track\'s 8 px margin').toBe(true)
    // No auto-compact level here, so the box holds the track alone.
    expect(give.children).toHaveLength(1)
    const track = give.children[0] as HTMLElement
    for (const c of ['w-16', 'min-w-6', 'basis-6']) expect(track.classList.contains(c), c).toBe(true)
    expect(track.classList.contains('min-w-12')).toBe(false)
    expect(track.classList.contains('shrink-0')).toBe(false)
    expect(pct.textContent).toBe('0%')
    expect(pct.classList.contains('shrink-0')).toBe(true)
    // In the row the box counts its floor and grows with the
    // room left, up to its whole content, so it gives way before the figures.
    for (const c of ['basis-8', 'grow', 'max-w-max']) expect(wrap.classList.contains(c), c).toBe(true)
    // The cost, the lines changed and the duration: in their own give box,
    // the row's last item, each whole in it.
    const figures = middle.querySelector(':scope > div > [data-testid="strip-figures"]') as HTMLElement
    expect(figures).not.toBeNull()
    expect(middle.lastElementChild).toBe(figures.parentElement)
    expect(figures.classList.contains('shrink-0')).toBe(false)
    expect([...figures.children].map((el) => el.textContent)).toEqual(['', 'API eq $0.5159', '+0', '1m 17s'])
    for (const el of [...figures.children]) expect(el.classList.contains('shrink-0'), el.className).toBe(true)
    // Renewed for #922: the token figure gives way too, last, whole, from a
    // wrap of its own that counts nothing in the row's least width. Every other
    // item of the row keeps its width.
    const figureWrap = middle.querySelector(':scope > div > div > [data-testid="strip-context-figure"], :scope > span > span > [data-testid="strip-context-figure"]')!.parentElement!.parentElement as HTMLElement
    for (const c of ['grid', 'grid-cols-[minmax(0,max-content)]', '-mr-2', 'min-w-0']) expect(figureWrap.classList.contains(c), `figure's wrap: ${c}`).toBe(true)
    const items = [...middle.children].filter((el) => el !== ctx && el !== figures.parentElement && el !== figureWrap) as HTMLElement[]
    for (const el of items) expect(el.classList.contains('shrink-0'), el.className).toBe(true)
    // In the row the last figures take the free room before the context box does, so the token figure gives way last.
    for (const c of ['basis-0', 'grow-[1000000]', 'max-w-max']) expect(figures.parentElement!.classList.contains(c), c).toBe(true)
    // The waiting meters follow the row, outside its cut.
    const pending = container.querySelector('[data-testid="statusline-pending"]') as HTMLElement
    expect(pending).not.toBeNull()
    expect(middle.contains(pending)).toBe(false)
    expect(middle.nextElementSibling).toBe(pending)
  })

  /**
   * PR 763 fix round 10 (the second pass on fix round 9): fix round 9 sized
   * the row to a fresh tab's waiting meters. Once the meters have readings,
   * each adds its reset time ("resets 3:00 pm", "resets Nov 30 10:00 am"; on
   * by default), about 230 px at 12 px text, and a working session's row
   * about 60 px more; the row's cut, at its right end where the meters were,
   * took the Weekly meter again at 1280, on a helper tab and on a local tab
   * alike. Now the meters follow the text row inside the strip's telemetry,
   * not in it, and give way only down to each meter's label, bar floor and
   * percentage: the reset texts go first, in a grid column whose minimum is
   * nothing, with an ellipsis and the time in the bar's title; then the bars,
   * in a grid column from 64 px down to 24 (#922). jsdom lays nothing out, so
   * this pins the classes; the e2e case at 1024 px measures them. Red on
   * 9c11d407: the meters were the row's last item.
   */
  it('a helper tab whose meters have readings: the meters follow the text row, and only their reset texts, then their bars, may give way', () => {
    helperTab({
      inputTokens: 250_300, contextWindowSize: 1_000_000, contextPercent: 25, costUsd: 12.5159, linesAdded: 152, linesRemoved: 38, totalDurationMs: 8_040_000,
      rateLimitCurrent: 12, rateLimitCurrentResets: '2026-11-26T19:00:00Z', rateLimitWeekly: 34, rateLimitWeeklyResets: '2026-11-30T10:00:00Z',
      usageBuckets: [], remoteUsageNotShown: 'no-reading', modelName: 'Opus 5.5',
    })
    settingsState.settings.statusLine = { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: true, showTokens: true, showContextBar: true, showCost: true, showLinesChanged: true, showDuration: true }
    draw()
    const n = note()!
    expect(n).not.toBeNull()
    const telemetry = n.parentElement!.querySelector(':scope > .overflow-x-clip.min-w-0') as HTMLElement
    expect(telemetry).not.toBeNull()
    for (const c of ['flex-auto', 'min-w-0', 'overflow-x-clip']) expect(telemetry.classList.contains(c), c).toBe(true)
    const middle = telemetry.querySelector(':scope > div > .overflow-hidden.min-w-0') as HTMLElement
    expect(middle).not.toBeNull()
    expect(middle.textContent).toContain('API eq $12.5159')
    expect(middle.textContent).toContain('-38')
    // The text row does not grow, so the meters follow its last item.
    expect(middle.classList.contains('flex-initial')).toBe(true)
    expect(middle.classList.contains('flex-auto')).toBe(false)
    const weekly = container.querySelector('[aria-label="Weekly rate limit used"]') as HTMLElement
    expect(weekly).not.toBeNull()
    // The meters are not in the row's cut: the item right after it.
    expect(middle.contains(weekly)).toBe(false)
    const meters = middle.nextElementSibling as HTMLElement
    expect(meters).not.toBeNull()
    expect(meters.contains(weekly)).toBe(true)
    expect(meters.parentElement).toBe(middle.parentElement)
    expect(meters.parentElement!.parentElement).toBe(telemetry)
    // They shrink first inside the telemetry, never below their content's minimum, and no text in them wraps.
    // Renewed: the meters' shrink is large enough that the row's share of a shortfall rounds to nothing.
    for (const c of ['shrink-[100000000]', 'whitespace-nowrap']) expect(meters.classList.contains(c), c).toBe(true)
    for (const c of ['min-w-0', 'overflow-hidden', 'shrink-0']) expect(meters.classList.contains(c), c).toBe(false)
    // Each meter: its label and percentage keep their width; its reset time has
    // a minimum of nothing, its time in the title, and gives way first; its
    // bar then, to a floor of 24 px (#922). Renewed for #922: the order is now
    // by which takes the meter's room first (the bar before the reset time),
    // so that a reading's age can give after the bar; and the reset time gives
    // way by whole pieces, never with an ellipsis.
    const meterEls = [...meters.children] as HTMLElement[]
    expect(meterEls.length).toBe(2)
    for (const m of meterEls) {
      // Renewed for #922: a meter draws no box, so the parts of all the meters
      // are items of one line and share its room alike.
      expect(m.className).toBe('contents')
      const [label, barWrap, pctEl, reset] = [...m.children] as HTMLElement[]
      for (const el of [label, pctEl]) expect(el.classList.contains('shrink-0'), el.className).toBe(true)
      for (const c of ['grid', 'grid-cols-[minmax(24px,var(--strip-limit-bar,64px))]', 'pr-1.5', 'min-w-min', 'basis-[min-content]', 'grow-[1000000]', 'max-w-max']) expect(barWrap.classList.contains(c), c).toBe(true)
      const bar = barWrap.firstElementChild as HTMLElement
      expect(bar.getAttribute('role')).toBe('progressbar')
      expect(bar.style.width).toBe('')
      expect(pctEl.textContent).toMatch(/^\d+%$/)
      for (const c of ['grid', 'grid-cols-[minmax(0,max-content)]', 'min-w-0', 'basis-0', 'grow', 'max-w-max']) expect(reset.classList.contains(c), c).toBe(true)
      const box = reset.firstElementChild as HTMLElement
      for (const c of ['flex-wrap', 'h-4', 'overflow-y-clip', 'min-w-0']) expect(box.classList.contains(c), c).toBe(true)
      const [hold, ...pieces] = [...box.children] as HTMLElement[]
      expect(hold.textContent).toBe('')
      for (const piece of pieces) {
        expect(piece.classList.contains('shrink-0'), piece.className).toBe(true)
        expect(piece.classList.contains('truncate'), piece.className).toBe(false)
      }
      expect(box.textContent).toMatch(/^resets /)
      expect(m.getAttribute('title')).toContain(box.textContent!)
    }
    expect(meterEls.map((m) => m.children[2].textContent)).toEqual(['12%', '34%'])
  })

  // #922: an account whose report names its limits (5h, Weekly and one model's)
  // draws them from that list, and each takes the strip's form too.
  it('three limits from the account\'s report: each meter and each bar\'s column carry the strip\'s classes', async () => {
    const { STRIP_METER_CLASS, STRIP_METER_BAR_WRAP_CLASS, STRIP_METER_BAR_CLASS } = await import('../../../src/renderer/components/session-strip-layout')
    helperTab({
      contextPercent: 25,
      usageBuckets: [
        { key: '5h', label: '5h', percent: 12, resetsAt: '2026-11-26T19:00:00Z', readingAt: Date.now() },
        { key: 'weekly', label: 'Weekly', percent: 34, resetsAt: '2026-11-30T10:00:00Z', readingAt: Date.now() },
        { key: 'model', label: 'Fable', percent: 56, resetsAt: '2026-11-30T10:00:00Z', readingAt: Date.now() },
      ],
    })
    draw()
    const bars = [...container.querySelectorAll('[role="progressbar"]')].filter((b) => /rate limit used$/.test(b.getAttribute('aria-label') ?? '')) as HTMLElement[]
    expect(bars).toHaveLength(3)
    for (const bar of bars) {
      expect(bar.className).toBe(STRIP_METER_BAR_CLASS)
      expect(bar.parentElement!.className).toBe(STRIP_METER_BAR_WRAP_CLASS)
      expect(bar.parentElement!.parentElement!.className).toBe(STRIP_METER_CLASS)
    }
  })
})

/**
 * At 1280x768 on a helper tab a working session's text row was
 * cut at its right end, "2h 14m" past it and "-38" part cut: 73 px short in
 * the headless probe of tests/e2e/session-strip-1280.spec.ts, on released
 * 2.1.3-beta.28 as on the integration branch, and 62 px with an auto-compact
 * level. The lead's call (under the owner's rule; open to the owner's
 * override): once the context meter's give box is at its floor, the duration
 * drops, whole, then the lines changed, + and - together, then the cost, from
 * a give box of their own whose title names all three
 * (session-strip-layout.ts, STRIP_FIGURES_GIVE_CLASS). jsdom lays nothing
 * out, so this pins the elements, their order, the classes and the title;
 * the sixth and seventh cases of the e2e spec measure them.
 */
describe('the duration, then the lines changed, then the cost give way, each whole', () => {
  /** A helper tab with a working session's figures and readings, every item of the status line on. */
  const working = (extra: Record<string, unknown> = {}, statusLine: Record<string, unknown> = {}) => {
    helperTab({
      inputTokens: 250_300, contextWindowSize: 1_000_000, contextPercent: 25, costUsd: 12.5159, linesAdded: 152, linesRemoved: 38, totalDurationMs: 8_040_000,
      rateLimitCurrent: 12, rateLimitCurrentResets: '2026-11-26T19:00:00Z', rateLimitWeekly: 34, rateLimitWeeklyResets: '2026-11-30T10:00:00Z',
      usageBuckets: [], remoteUsageNotShown: 'no-reading', modelName: 'Opus 5.5', ...extra,
    })
    settingsState.settings.statusLine = { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: true, showTokens: true, showContextBar: true, showCost: true, showLinesChanged: true, showDuration: true, ...statusLine }
    draw()
  }
  const figures = () => container.querySelector('[data-testid="strip-figures"]') as HTMLElement | null
  const linesShown = () => [...figures()!.querySelector('[data-testid="strip-lines"]')!.children].map((el) => el.textContent)

  it('the give box: the text row\'s last item, after the context meter\'s, a wrapping row one line high that clips up and down and may shrink to nothing', () => {
    working()
    const box = figures()!
    expect(box).not.toBeNull()
    // The box sits in a grid column whose minimum is nothing, so it counts
    // nothing in the least width of what holds the row (#922).
    const wrap = box.parentElement as HTMLElement
    for (const c of ['grid', 'grid-cols-[minmax(0,max-content)]', '-ml-2', 'min-w-0']) expect(wrap.classList.contains(c), `give box's wrap: ${c}`).toBe(true)
    const row = wrap.parentElement as HTMLElement
    for (const c of ['flex-initial', 'overflow-hidden', 'min-w-0', 'whitespace-nowrap']) expect(row.classList.contains(c), `the text row: ${c}`).toBe(true)
    expect(row.lastElementChild).toBe(wrap)
    // In the strip's order, one 16 px line high, its lines from the top,
    // clipping up and down with no scroll container, the row's gap before it
    // taken back (by its wrap) and its own 8 px between its items.
    for (const c of ['flex', 'flex-wrap', 'content-start', 'items-center', 'gap-x-2', 'h-4', 'overflow-y-clip', 'min-w-0']) expect(box.classList.contains(c), `give box: ${c}`).toBe(true)
    for (const c of ['flex-row-reverse', 'flex-wrap-reverse', 'shrink-0', 'overflow-hidden', 'overflow-clip', 'truncate']) expect(box.classList.contains(c), `give box: no ${c}`).toBe(false)
    // A div, so the first span whose text starts "API eq" is the cost.
    expect(box.tagName).toBe('DIV')
    const costSpan = [...container.querySelectorAll('span')].find((s) => (s.textContent ?? '').startsWith('API eq'))
    expect(costSpan?.getAttribute('data-testid')).toBe('strip-cost')
    // The context meter's give box comes before it, counts its floor and
    // grows with the room left: it gives way first.
    const give = container.querySelector('[data-testid="strip-context-give-wrap"]') as HTMLElement
    for (const c of ['basis-8', 'grow', 'max-w-max', 'min-w-8']) expect(give.classList.contains(c), `context give box: ${c}`).toBe(true)
    expect(give.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the order: an empty first item that holds the line, then the cost, the lines changed and the duration, each whole, each in its own colour, the cost with its own title', () => {
    working()
    const box = figures()!
    expect(box.children).toHaveLength(4)
    const [hold, cost, lines, duration] = [...box.children] as HTMLElement[]
    // The first item: no text, no width, the line's 16 px height, hidden from screen readers.
    expect(hold.textContent).toBe('')
    expect(hold.getAttribute('aria-hidden')).toBe('true')
    for (const c of ['w-0', 'h-4', 'shrink-0']) expect(hold.classList.contains(c), `first item: ${c}`).toBe(true)
    expect([cost, lines, duration].map((el) => el.getAttribute('data-testid'))).toEqual(['strip-cost', 'strip-lines', 'strip-duration'])
    expect(cost.textContent).toBe('API eq $12.5159')
    // Its own title first (unchanged), then the figures beside it, so hovering the cost shows them.
    expect(cost.getAttribute('title')).toBe('API equivalent cost (not billed on Max plan)\nLines changed +152 -38\nDuration 2h 14m')
    expect(duration.textContent).toBe('2h 14m')
    expect(duration.getAttribute('style')).toContain('var(--text-muted)')
    for (const el of [cost, lines, duration]) expect(el.classList.contains('shrink-0'), el.className).toBe(true)
    for (const el of [cost, duration]) expect(el.classList.contains('tabular-nums'), el.className).toBe(true)
  })

  it('the lines changed are one item, so + and - drop together: neither is an item of the give box or of the row', () => {
    working()
    const box = figures()!
    const lines = box.querySelector('[data-testid="strip-lines"]') as HTMLElement
    expect(lines.parentElement).toBe(box)
    for (const c of ['flex', 'items-center', 'gap-2', 'shrink-0']) expect(lines.classList.contains(c), `lines: ${c}`).toBe(true)
    expect(lines.classList.contains('contents'), 'the pair draws a box of its own').toBe(false)
    expect(lines.children).toHaveLength(2)
    const [plus, minus] = [...lines.children] as HTMLElement[]
    expect(plus.textContent).toBe('+152')
    expect(minus.textContent).toBe('-38')
    expect(plus.getAttribute('style')).toContain('--status-success')
    expect(minus.getAttribute('style')).toContain('--status-danger')
    const row = box.parentElement as HTMLElement
    for (const el of [...box.children, ...row.children]) expect(['+152', '-38'], el.className).not.toContain(el.textContent)
    // With no lines removed the item holds the + alone; with no count of lines added, the - alone.
    working({ linesRemoved: 0 })
    expect(linesShown()).toEqual(['+152'])
    working({ linesAdded: undefined, linesRemoved: 5 })
    expect(linesShown()).toEqual(['-5'])
  })

  it('the give box\'s title names every figure it holds, one to a line, so one that dropped is one hover away', () => {
    working()
    expect(figures()!.getAttribute('title')).toBe('API eq $12.5159\nLines changed +152 -38\nDuration 2h 14m')
    // A figure turned off is in neither the box nor its title.
    working({}, { showDuration: false })
    expect(figures()!.getAttribute('title')).toBe('API eq $12.5159\nLines changed +152 -38')
    expect(figures()!.querySelector('[data-testid="strip-duration"]')).toBeNull()
    working({ linesRemoved: 0 }, { showCost: false })
    expect(figures()!.getAttribute('title')).toBe('Lines changed +152\nDuration 2h 14m')
    expect(figures()!.querySelector('[data-testid="strip-cost"]')).toBeNull()
    // With none of the three there is no box: the row ends with the context meter.
    working({}, { showCost: false, showLinesChanged: false, showDuration: false })
    expect(figures()).toBeNull()
    const row = container.querySelector('[data-testid="strip-context"]')!.parentElement as HTMLElement
    expect(row.lastElementChild?.getAttribute('data-testid')).toBe('strip-context')
  })

  // #922: the token figure gives way last, and by then the cost, the lines
  // changed and the duration are not drawn either: the context meter's title
  // names them all, and so does the blank the token figure leaves; with no
  // meter, the row's.
  it('the context meter\'s title names the token figure and the last figures, one to a line; with no meter, the row\'s', () => {
    const ALL = '250k / 1.0m\nAPI eq $12.5159\nLines changed +152 -38\nDuration 2h 14m'
    const title = (id: string) => container.querySelector(`[data-testid="${id}"]`)!.getAttribute('title')
    const blank = () => container.querySelector('[data-testid="strip-context-figure-give"]')!.closest('[title]')?.getAttribute('title')
    working()
    expect(title('strip-context')).toBe(ALL)
    expect(blank()).toBe(ALL)
    expect(container.querySelector('[data-testid="strip-row"]')!.hasAttribute('title')).toBe(false)
    working({}, { showContextBar: false })
    expect(title('strip-row')).toBe(ALL)
    expect(blank()).toBe(ALL)
    // A figure turned off is in no title.
    working({}, { showDuration: false, showCost: false })
    expect(title('strip-context')).toBe('250k / 1.0m\nLines changed +152 -38')
  })

  it('the cost, the figure that stays on screen longest, keeps its own title as the first line and names the figures beside it, so hovering it shows what dropped', () => {
    const OWN = 'API equivalent cost (not billed on Max plan)'
    const costTitle = () => (container.querySelector('[data-testid="strip-cost"]') as HTMLElement).getAttribute('title')
    working()
    expect(costTitle()).toBe(OWN + '\nLines changed +152 -38\nDuration 2h 14m')
    // The cost itself is on screen, so its own line is not repeated; the box's title still names all three.
    expect(costTitle()).not.toContain('API eq $')
    expect(figures()!.getAttribute('title')).toBe('API eq $12.5159\nLines changed +152 -38\nDuration 2h 14m')
    // A figure turned off, or without a reading, is in neither title.
    working({}, { showDuration: false })
    expect(costTitle()).toBe(OWN + '\nLines changed +152 -38')
    working({ linesRemoved: 0 }, { showLinesChanged: false })
    expect(costTitle()).toBe(OWN + '\nDuration 2h 14m')
    working({ linesRemoved: 0 })
    expect(costTitle()).toBe(OWN + '\nLines changed +152\nDuration 2h 14m')
    // Alone, the cost's title is exactly as it was before the lines and duration were added.
    working({}, { showLinesChanged: false, showDuration: false })
    expect(costTitle()).toBe(OWN)
    // The same first line for a session that is not a Claude Code one (its wording is the cost's own).
    working({ provider: 'codex' })
    expect(costTitle()).toBe('API-equivalent estimate\nLines changed +152 -38\nDuration 2h 14m')
  })
})

/**
 * PR 763 fix round 11 put the review count and the Copilot meter after the
 * meters; #922 renews what they do in a tight strip. The meter and its
 * separator are one unit after the text row and the meters, which take the
 * room first: the unit's name is the last to get any, so it gives way first,
 * and where even the floors do not fit beside each other the unit wraps to a
 * line that is clipped away, whole. That clip is no scroll container, so
 * keyboard focus cannot scroll the row out of view, and while the meter's
 * button has the focus the clip is off and it is drawn above the strip.
 * jsdom lays nothing out, so this pins the classes; the fourth case of
 * tests/e2e/session-strip-1280.spec.ts measures them.
 */
describe('the Copilot meter in the strip\'s telemetry (#922)', () => {
  /** A local tab (no note) with readings, and the Copilot meter on. */
  const localTabWithCopilot = (showCopilot: boolean) => {
    sessionState.sessions = [{
      id: 's1', provider: 'claude', status: 'working',
      inputTokens: 250_300, contextWindowSize: 1_000_000, contextPercent: 25, costUsd: 12.5159, linesAdded: 152, linesRemoved: 38, totalDurationMs: 8_040_000,
      rateLimitCurrent: 12, rateLimitCurrentResets: '2026-11-26T19:00:00Z', rateLimitWeekly: 34, rateLimitWeeklyResets: '2026-11-30T10:00:00Z',
    }]
    settingsState.settings.githubAiUsageEnabled = true
    settingsState.settings.statusLine = { font: 'sans', fontSize: 11, showRateLimits: true, showResetTime: true, showTokens: true, showContextBar: true, showCost: true, showLinesChanged: true, showDuration: true, showCopilot }
  }

  it('a local tab with readings: the meter and its separator are one unit after the text row and the meters, which take the room first', async () => {
    localTabWithCopilot(true)
    draw()
    expect(note()).toBeNull()
    const chip = container.querySelector('[data-ai-usage-chip]') as HTMLElement
    expect(chip).not.toBeNull()
    const telemetry = chip.closest('.flex-auto.min-w-0') as HTMLElement
    expect(telemetry).not.toBeNull()
    // One line high, a second line wraps above it and is clipped, with no scroll container.
    for (const c of ['flex-wrap-reverse', 'overflow-x-clip', 'overflow-y-clip', 'has-[[data-ai-usage-chip]:focus-visible]:overflow-y-visible']) expect(telemetry.classList.contains(c), c).toBe(true)
    expect(telemetry.classList.contains('overflow-hidden')).toBe(false)
    // The Copilot meter is an item of the telemetry itself, after the readings,
    // with no wrapper of its own around it and the review count (#922).
    const unit = telemetry.lastElementChild as HTMLElement
    expect(telemetry.children).toHaveLength(2)
    for (const c of ['basis-[min-content]', 'grow', 'max-w-max']) expect(unit.classList.contains(c), c).toBe(true)
    expect(unit.contains(chip)).toBe(true)
    expect(unit.contains(container.querySelector('[data-copilot-separator]'))).toBe(true)
    // The line's space is a column of the unit, which may go to nothing and
    // hides its line where the meter draws one with its name.
    const { STRIP_COPILOT_SEPARATOR_WRAP_CLASS } = await import('../../../src/renderer/components/session-strip-layout')
    expect(container.querySelector('[data-copilot-separator]')!.parentElement!.parentElement!.className).toBe(STRIP_COPILOT_SEPARATOR_WRAP_CLASS)
    expect(unit.firstElementChild!.className).toBe(STRIP_COPILOT_SEPARATOR_WRAP_CLASS)
    // The text row and the meters come first and take the room first.
    const weekly = container.querySelector('[aria-label="Weekly rate limit used"]') as HTMLElement
    const readings = telemetry.firstElementChild as HTMLElement
    expect(readings.contains(weekly)).toBe(true)
    expect(readings.contains(chip)).toBe(false)
    for (const c of ['basis-[min-content]', 'grow-[1000000]', 'max-w-max', 'min-w-0']) expect(readings.classList.contains(c), c).toBe(true)
  })

  // #922: beside the Copilot meter the limits' bars are at most 40 px, the length of the meter's own bar. The telemetry
  // sets the one value every limit's bar column reads, and only where it holds the meter, so nothing is told to the bar.
  it("sets the limits' bars' longest once, on the telemetry, where it holds the Copilot meter", async () => {
    const { STRIP_CHIP_BAR_WRAP_CLASS } = await import('../../../src/renderer/components/session-strip-layout')
    localTabWithCopilot(true)
    draw()
    const telemetry = container.querySelector('[data-strip-tele]') as HTMLElement
    expect(telemetry.querySelector('[data-ai-usage-chip]')).not.toBeNull()
    expect(telemetry.classList.contains('has-[[data-ai-usage-chip]]:[--strip-limit-bar:40px]')).toBe(true)
    expect(STRIP_CHIP_BAR_WRAP_CLASS.split(' ')).toContain('grid-cols-[minmax(24px,40px)]')
  })

  it('with neither the review count nor the Copilot meter shown, the telemetry holds the readings alone', () => {
    localTabWithCopilot(false)
    draw()
    expect(container.querySelector('[data-ai-usage-chip]')).toBeNull()
    const weekly = container.querySelector('[aria-label="Weekly rate limit used"]') as HTMLElement
    const telemetry = weekly.closest('.flex-auto.min-w-0.overflow-x-clip') as HTMLElement
    expect(telemetry).not.toBeNull()
    expect(telemetry.childNodes.length).toBe(1)
    expect(telemetry.firstElementChild!.contains(weekly)).toBe(true)
  })
})

/**
 * Then 2.1.3-beta.34 (the approved "Restart session" mockup
 * v2, D1): every tab has the one Restart (components/RestartControl.tsx,
 * tested in tests/unit/renderer/restart-control.test.tsx); a tab its machine
 * keeps through the session helper has Reconnect beside it, and the Restart
 * menu is gone.
 */
describe('the Restart of a tab on another machine (2.1.3-beta.34)', () => {
  it('a helper tab its machine keeps: the one Restart, and Reconnect beside it; no Restart menu', () => {
    helperTab({ remoteVia: 'helper' })
    draw()
    expect(container.querySelector('[data-testid="remote-restart"]')).toBeNull()
    expect(container.querySelectorAll('button[title="Restart session"]')).toHaveLength(1)
    expect(container.querySelector('[data-testid="strip-reconnect"]')).not.toBeNull()
  })

  it('a tab not through the helper (a usual SSH tab, a local tab): the one Restart, no Reconnect', () => {
    helperTab()
    draw()
    expect(container.querySelector('[data-testid="remote-restart"]')).toBeNull()
    expect(container.querySelectorAll('button[title="Restart session"]')).toHaveLength(1)
    expect(container.querySelector('[data-testid="strip-reconnect"]')).toBeNull()
  })
})

// PARI42 PR 8 (D15): a machine whose Codex pays by API key has no limits to show, as a local key account has none: nothing waits
// for them and nothing says they are missing.
describe('the limit meters of a tab whose machine\'s sign-in pays by API key (PARI42 PR 8)', () => {
  const pending = () => container.querySelector('[data-testid="statusline-pending"]')
  it('waits for the limits of a sign-in with an account', () => {
    helperTab({ provider: 'codex', signInMethod: 'account' })
    draw()
    expect(pending()).not.toBeNull()
  })

  it('waits for none of a sign-in with an API key', () => {
    helperTab({ provider: 'codex', signInMethod: 'apiKey' })
    draw()
    expect(pending()).toBeNull()
    expect(bars()).toEqual([])
  })
})
