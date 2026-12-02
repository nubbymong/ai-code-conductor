// @vitest-environment jsdom
//
// BUG 2 (#239 follow-up): the account-usage page was blind to active/inactive.
// The behavioural hole was the sign-in buttons — they opened a login shell for
// an account the user deliberately parked, bypassing the switcher's own
// active-guard. AccountCard now renders a parked card with NO sign-in and greys
// it. These tests pin exactly that: an inactive row offers neither button and
// shows the parked message; an active row still does.
//
// nubbymong/aicc_planning#445 (the approved mockup v1): "Refresh sign-in"
// moved into the card's menu as "Sign in again now" and the blue button reads
// "Sign in again". #507: every meter says what is USED.
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { AccountCard, CodexAccountCard, codexCreditsText, PARKED_LINE, RENEWAL_LINE } from '../../../src/renderer/components/AccountUsagePanel'
import { USAGE_DETAIL_NO_READING, USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_EXPIRED, USAGE_DETAIL_WRONG_ACCOUNT, type AccountUsage, type UsageBucket } from '../../../src/shared/usage-types'
import type { AccountView, ProviderAccountUsageView } from '../../../src/shared/providers'
import { resolveIdentityColor } from '../../../src/shared/identity-colors'
import { formatResetTime } from '../../../src/renderer/utils/terminalFormatting'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function render(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return { container, unmount: () => { act(() => root.unmount()); container.remove() } }
}

const row = (over: Partial<AccountUsage>): AccountUsage => ({
  profileId: 'profile-x-1',
  email: 'x@example.com',
  name: 'Acct',
  isPrimary: false,
  status: 'ok',
  buckets: [],
  fetchedAt: 0,
  ...over,
})

function buttonTexts(c: HTMLElement): string[] {
  return Array.from(c.querySelectorAll('button')).map((b) => b.textContent?.trim() ?? '')
}

/** Opens a card's menu (it is portalled onto document.body), reads each item
 *  and closes it again; [] for a card with no menu. */
function readMenu<T>(c: HTMLElement, read: (item: Element) => T): T[] {
  const trigger = c.querySelector('[data-testid="account-usage-menu"]') as HTMLElement | null
  if (!trigger) return []
  act(() => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  const items = Array.from(document.body.querySelectorAll('[role="menuitem"]')).map(read)
  act(() => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  return items
}
/** The menu's item labels. */
const openMenu = (c: HTMLElement) => readMenu(c, (i) => i.firstChild?.textContent?.trim() ?? '')
/** Each item's smaller line under its label ('' for none). */
const menuDetails = (c: HTMLElement) => readMenu(c, (i) => i.querySelector('span')?.textContent ?? '')

describe('AccountCard — active/inactive awareness', () => {
  it('an inactive account shows NO sign-in button and the parked message', () => {
    const onSignIn = vi.fn()
    const r = render(<AccountCard row={row({ status: 'inactive', active: false })} theme="dark" onSignIn={onSignIn} />)
    expect(buttonTexts(r.container)).toEqual([]) // no Sign in again, and no menu to sign in from
    expect(r.container.textContent).toContain('Inactive')
    expect(r.container.textContent).toMatch(/Parked/i)
    r.unmount()
  })

  it('treats active:false as inactive even if status was left ok (defensive gate)', () => {
    const r = render(<AccountCard row={row({ status: 'ok', active: false, buckets: [] })} theme="dark" onSignIn={vi.fn()} />)
    expect(buttonTexts(r.container)).toEqual([])
    expect(r.container.textContent).toMatch(/Parked/i)
    r.unmount()
  })

  it('a parked account left at needs-login shows NO blue Sign in button (defence in depth)', () => {
    // The one combo the greying gate is meant to cover but a status-only check
    // missed: an inactive account whose token has lapsed. The blue "Sign in"
    // block gates on status === 'needs-login'; without also excluding inactive it
    // would offer a live Sign in for a deliberately parked account.
    const r = render(<AccountCard row={row({ status: 'needs-login', active: false })} theme="dark" onSignIn={vi.fn()} />)
    expect(buttonTexts(r.container)).toEqual([])
    expect(r.container.textContent).toMatch(/Parked/i)
    r.unmount()
  })

  it('an active signed-out account still offers "Sign in again"', () => {
    const r = render(<AccountCard row={row({ status: 'needs-login', active: true })} theme="dark" onSignIn={vi.fn()} />)
    expect(buttonTexts(r.container)).toContain('Sign in again')
    expect(r.container.textContent).not.toMatch(/Parked/i)
    r.unmount()
  })

  it('an active signed-in account still offers "Sign in again now", in its menu', () => {
    const r = render(<AccountCard row={row({ status: 'ok', active: true, buckets: [] })} theme="dark" onSignIn={vi.fn()} />)
    expect(openMenu(r.container)).toContain('Sign in again now')
    r.unmount()
  })

  it('an undefined active field is treated as active (no migration, no greying)', () => {
    const r = render(<AccountCard row={row({ status: 'needs-login' })} theme="dark" onSignIn={vi.fn()} />)
    expect(buttonTexts(r.container)).toContain('Sign in again')
    r.unmount()
  })

  // Usage track MP3 review (D5): an account of a provider that is off offers
  // nothing to act on and no sign-in countdown: nothing of it was read.
  it('an account of a provider that is off shows no menu, no countdown and no warnings', () => {
    const auth = { profileId: 'profile-x-1', hasRefreshToken: true, refreshTokenExpiresAt: Date.now() + 3 * 86_400_000, duplicateOfProfileIds: ['profile-y-1'], identityMismatch: true, accountEmail: 'x@example.com', oauthEmail: 'y@example.com' }
    const r = render(<AccountCard row={row({ status: 'off', active: true })} auth={auth} theme="dark" onSignIn={vi.fn()} />)
    expect(buttonTexts(r.container)).toEqual([])
    expect(r.container.textContent).toContain('Claude Code is off')
    expect(r.container.textContent).not.toMatch(/days?|signed into the SAME account|Labelled/)
    r.unmount()
  })
})

// Usage track MP4 (the approved canvas, Account usage option A). Local times:
// the reset text is the app's own formatResetTime of the same instant.
const NOW = new Date(2026, 8, 27, 12, 0, 0).getTime()
const at = (h: number, m = 0, day = 27) => new Date(2026, 8, day, h, m, 0).toISOString()
const bucket = (label: string, percent: number, resetsAt: string): UsageBucket => ({ key: label, label, group: label === '5h' ? 'session' : 'weekly', percent, resetsAt, severity: 'normal' })
const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})` }
const q = (c: HTMLElement, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

describe('AccountCard: identity, D2 and ages (usage track MP4)', () => {
  afterEach(() => { vi.useRealTimers() })

  // MP4 review F5: the canvas Errors state, exactly as the component words it.
  // nubbymong/aicc_planning#509: no Refreshing state; an idle account with no
  // reading yet waits for the background check, which the page never starts.
  it('an account with no reading yet says the background check reads it; one whose read failed says so exactly', () => {
    const none = render(<AccountCard row={row({ status: 'error', detail: USAGE_DETAIL_NO_READING })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(none.container, 'account-usage-no-reading')?.textContent).toBe('No reading yet. The background check reads it.')
    expect(q(none.container, 'account-usage-state-pill')).toBeNull()
    expect(none.container.textContent).not.toMatch(/Refreshing|Renewing|open a session|Couldn't load/)
    none.unmount()
    const limited = render(<AccountCard row={row({ status: 'error', detail: 'HTTP 429' })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(limited.container.querySelector('p')?.textContent).toBe("Couldn't load usage (HTTP 429).")
    limited.unmount()
  })

  // No check will read an idle account whose sign-in lapsed or was refused, so
  // with no reading at all it must not promise one from the background check.
  it('an account no check will read, with no reading at all, says a session gives the first one', () => {
    const r = render(<AccountCard row={row({ status: 'error', detail: USAGE_DETAIL_NO_READING, estimate: true })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-no-reading')?.textContent).toBe('No reading yet. It reads when you next open a session on it.')
    expect(r.container.textContent).not.toMatch(/background check/i)
    r.unmount()
    const checked = render(<AccountCard row={row({ status: 'error', detail: USAGE_DETAIL_NO_READING, estimate: false })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(checked.container, 'account-usage-no-reading')?.textContent).toBe('No reading yet. The background check reads it.')
    checked.unmount()
  })

  // MP4 review F6: each bar names its bucket.
  it('each bar names the window it measures', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('5h', 34, at(15, 10)), bucket('Weekly', 58, at(9, 0, 30))] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(Array.from(r.container.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-label'))).toEqual(['5h used', 'Weekly used'])
    r.unmount()
  })

  it('leads with the identity name and colour, the email beside it', () => {
    const r = render(<AccountCard row={row({ email: 'work@example.com' })} identity={{ name: 'Work', colourKey: 'slate-blue' }} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-name')?.textContent).toBe('Work')
    expect(q(r.container, 'account-usage-sub')?.textContent).toBe('work@example.com')
    expect(q(r.container, 'account-usage-chip')?.style.backgroundColor).toBe(rgb(resolveIdentityColor('slate-blue', 'dark')))
    r.unmount()
  })

  it('with no identity name (or one that is the email) it shows the email alone', () => {
    for (const identity of [undefined, { colourKey: 'pink' }, { name: 'client@example.org', colourKey: 'pink' }]) {
      const r = render(<AccountCard row={row({ email: 'client@example.org' })} identity={identity} theme="dark" onSignIn={vi.fn()} now={NOW} />)
      expect(q(r.container, 'account-usage-name')?.textContent).toBe('client@example.org')
      expect(q(r.container, 'account-usage-sub')).toBeNull()
      r.unmount()
    }
  })

  // nubbymong/aicc_planning#509: a window past its reset is projected: 0% used
  // (an empty track) with the time it reset; nothing was read for it.
  it('a window past its reset reads 0% used, an empty bar, and the time it reset; the others keep theirs', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const past = at(9, 40)
    const r = render(<AccountCard row={row({ buckets: [bucket('5h', 34, past), bucket('Weekly', 58, at(9, 0, 30))] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    const meters = Array.from(r.container.querySelectorAll('[data-testid="account-usage-meter"]'))
    expect(meters.map((m) => m.querySelector('[data-testid="account-usage-used"]')?.textContent)).toEqual(['0% used', '58% used'])
    expect(meters.map((m) => m.getAttribute('data-projected'))).toEqual(['true', null])
    expect(meters[0].querySelector('[data-testid="account-usage-reset"]')?.textContent).toBe(`reset ${formatResetTime(past)}`)
    expect((meters[0].querySelector('[data-testid="account-usage-fill"]') as HTMLElement).style.width).toBe('0%')
    expect(r.container.textContent).not.toMatch(/no reading since|34% used/)
    expect(r.container.querySelectorAll('[role="progressbar"]')).toHaveLength(2)
    r.unmount()
  })

  it('an age reads in hours and days, not minutes', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], stale: true, fetchedAt: NOW - 5 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    // #509: an idle card's last reading, with its age; nothing failed.
    expect(q(r.container, 'account-usage-from')?.textContent).toBe('Updated 5 h ago')
    expect(r.container.textContent).not.toMatch(/couldn't refresh/i)
    r.unmount()
    const d = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], stale: true, fetchedAt: NOW - 26 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(d.container, 'account-usage-from')?.textContent).toBe('Updated 1 day ago')
    d.unmount()
  })

  // #509: a window a newer reading did not report is kept from an older one
  // with its own time (readingAt); its meter says how old that figure is.
  it('a window kept from an older reading says how old its own figure is; the others, and one past its reset, say nothing', () => {
    const kept: UsageBucket = { ...bucket('Fable', 12, at(9, 0, 30)), readingAt: NOW - 3 * 3_600_000 }
    const passed: UsageBucket = { ...bucket('Sonnet', 40, at(9, 40)), readingAt: NOW - 3 * 3_600_000 }
    const r = render(<AccountCard row={row({ buckets: [bucket('5h', 34, at(15, 10)), kept, passed], stale: true, fetchedAt: NOW - 60_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    const meters = Array.from(r.container.querySelectorAll('[data-testid="account-usage-meter"]'))
    expect(meters.map((m) => m.querySelector('[data-testid="account-usage-window-age"]')?.textContent ?? null)).toEqual([null, 'as of 3 h ago', null])
    r.unmount()
  })
})

// nubbymong/aicc_planning#509: an idle account whose stored sign-in has
// lapsed (or was refused) is not read: the app renews no sign-in. Its card is
// an estimate from its last reading, each window past its reset read as 0%,
// until a session opens on it.
describe('AccountCard: an idle account no check will read', () => {
  it('says how old its last reading is and that the bars are an estimate; a window past its reset reads 0% used', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const r = render(<AccountCard row={row({ buckets: [bucket('5h', 40, at(9, 40)), bucket('Weekly', 22, at(9, 0, 30))], stale: true, estimate: true, fetchedAt: NOW - 3 * 24 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-from')?.textContent).toMatch(/^Last reading 3 days ago . estimate$/)
    expect(r.container.textContent).not.toMatch(/Updated|couldn't refresh/i)
    const used = Array.from(r.container.querySelectorAll('[data-testid="account-usage-used"]')).map((e) => e.textContent)
    expect(used).toEqual(['0% used', '22% used'])
    r.unmount()
    vi.useRealTimers()
  })

  it('a card that is not an estimate keeps "Updated"', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], stale: true, fetchedAt: NOW - 2 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-from')?.textContent).toBe('Updated 2 h ago')
    expect(r.container.textContent).not.toMatch(/estimate/i)
    r.unmount()
  })
})

describe('the line under the cards (#509)', () => {
  it('says the app renews no sign-in and a sign-in renews when a session opens; the background check reads usage only', () => {
    expect(RENEWAL_LINE).toContain('The app never renews a sign-in itself')
    expect(RENEWAL_LINE).toContain('a sign-in renews when you next open a session on it')
    expect(RENEWAL_LINE).toContain('reads only the usage of idle accounts still signed in')
    expect(RENEWAL_LINE).not.toMatch(/renews their sign-in|by itself|truly run out/)
    expect(RENEWAL_LINE).not.toContain(String.fromCharCode(0x2014))
  })
})

// aicc_planning#378: an account a running session uses is never fetched, so
// its card shows that session's figure and never says a refresh failed.
// #509: it is live from that session, however long since its last report
// (a quiet session reports nothing new), never "Last updated".
describe('AccountCard: an account a running session uses', () => {
  it('a figure some minutes old is still live from its session, with its age; never "Last updated" or "couldn\'t refresh"', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], stale: true, inSession: true, fetchedAt: NOW - 5 * 60_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-from')?.textContent).toBe('Live from its open session · 5 min ago')
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    expect(r.container.textContent).not.toMatch(/Last updated|Updated|couldn't refresh/i)
    r.unmount()
  })

  it('before its session\'s first report it waits for it, and shows the last reading with its age', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], inSession: true, sessionReading: false, fetchedAt: NOW - 3 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-from')?.textContent).toMatch(/^Waiting for its session.s first reading . last reading 3 h ago$/)
    expect(r.container.textContent).toContain('5% used')
    r.unmount()
  })

  // nubbymong/aicc_planning#445 (the mockup): a current figure is live from its open session, In use.
  it('a current figure reads "Live from its open session", In use', () => {
    const r = render(<AccountCard row={row({ buckets: [bucket('Weekly', 5, at(9, 0, 30))], stale: false, inSession: true, fetchedAt: NOW - 10_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(r.container.textContent).toContain('Live from its open session')
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    r.unmount()
  })

  it('with no figure yet it waits for the session\'s first reading, and says nothing failed', () => {
    const r = render(<AccountCard row={row({ status: 'waiting', inSession: true, detail: "waiting for this account's session" })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-waiting')?.textContent).toMatch(/^Waiting for its session.s first reading\.$/)
    expect(r.container.textContent).not.toMatch(/Couldn't load|No usage limits|open a session/)
    expect(r.container.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    expect(openMenu(r.container)).toEqual(['Sign in again now'])
    expect(menuDetails(r.container)).toEqual(['Resets the forced sign-in countdown. Opens a terminal for this account.'])
    r.unmount()
  })

  it('a parked account never shows the waiting line', () => {
    const r = render(<AccountCard row={row({ status: 'waiting', active: false })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(r.container.textContent).not.toContain('Waiting for')
    r.unmount()
  })

  it('credits fetched earlier than the bars carry their own time; credits of the same reading do not', () => {
    const money = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(n)
    const credits = { currency: 'USD', used: 0, limit: null, remaining: 12, enabled: true }
    const r = render(<AccountCard row={row({ buckets: [bucket('5h', 20, at(15, 0))], credits, creditsFetchedAt: NOW - 3 * 3_600_000, inSession: true, fetchedAt: NOW - 5_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(r.container.textContent).toContain(`${money(12)} left \u00b7 as of 3 h ago`)
    r.unmount()
    const same = render(<AccountCard row={row({ buckets: [bucket('5h', 20, at(15, 0))], credits, fetchedAt: NOW - 5_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(same.container.textContent).toContain(`${money(12)} left`)
    expect(same.container.textContent).not.toContain('as of')
    same.unmount()
  })
})

const cxAccount = (over: Partial<AccountView> = {}): AccountView => ({
  id: 'acct-1', providerId: 'codex', identityId: 'identity-1', lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
})
const cxView = (over: Partial<ProviderAccountUsageView> = {}): ProviderAccountUsageView => ({
  accountId: 'acct-1', providerId: 'codex', status: 'ok', source: 'live', readingAt: NOW,
  buckets: [bucket('5h', 18, at(14, 45)), bucket('Weekly', 47, at(18, 0, 30))], planLabel: 'Plus',
  ...over,
})
function cxCard(o: { account?: Partial<AccountView>; view?: Partial<ProviderAccountUsageView>; name?: string; method?: string | null; colour?: string | null; onSignInAgain?: () => void } = {}) {
  return render(
    <CodexAccountCard
      account={cxAccount(o.account)}
      view={cxView(o.view)}
      name={o.name ?? 'Work'}
      method={o.method === undefined ? 'ChatGPT sign-in' : o.method}
      colour={o.colour === undefined ? '#3ba8d4' : o.colour}
      now={NOW}
      onSignInAgain={o.onSignInAgain ?? vi.fn()}
    />,
  )
}

describe('CodexAccountCard (usage track MP4)', () => {
  afterEach(() => { vi.useRealTimers() })

  it('an account with an open session: name, sign-in method, plan and Default, In use, its bars of what is used, "Updated just now", and nothing to sign in', () => {
    const r = cxCard({ account: { isProviderDefault: true } })
    expect(q(r.container, 'account-usage-name')?.textContent).toBe('Work')
    expect(q(r.container, 'account-usage-sub')?.textContent).toBe('ChatGPT sign-in')
    expect(q(r.container, 'account-usage-chip')?.style.backgroundColor).toBe(rgb('#3ba8d4'))
    // The mockup's order: the plan first, then Default.
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-pill"]')).map((p) => p.textContent)).toEqual(['Plus', 'Default'])
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    expect(r.container.textContent).toContain('18% used')
    expect(r.container.textContent).toContain('47% used')
    expect(r.container.textContent).toContain('Updated just now, from its open session')
    expect(openMenu(r.container)).toEqual([])
    expect(buttonTexts(r.container)).toEqual([])
    expect(r.container.textContent).not.toMatch(/Forced sign-in|countdown/i)
    r.unmount()
  })

  it('a closed account shows its last-seen reading "As of <age>, from its latest session"', () => {
    const r = cxCard({ view: { source: 'last-seen', readingAt: NOW - 3 * 3_600_000, planLabel: 'Pro' } })
    expect(r.container.textContent).toContain('As of 3 h ago, from its latest session')
    expect(r.container.textContent).toContain('Pro')
    r.unmount()
  })

  it('a window past its reset reads 0% used, with the time it reset (#509)', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const past = at(11, 40)
    const r = cxCard({ view: { source: 'last-seen', buckets: [bucket('5h', 12, past), bucket('Weekly', 41, at(18, 0, 30))] } })
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-used"]')).map((u) => u.textContent)).toEqual(['0% used', '41% used'])
    expect(r.container.textContent).toContain(`reset ${formatResetTime(past)}`)
    expect(r.container.textContent).not.toMatch(/no reading since|12% used/)
    r.unmount()
  })

  it('a used-up account with an open session is still In use (#510: its own in-use signal)', () => {
    const r = cxCard({ view: { source: 'live', buckets: [bucket('5h', 100, at(14, 45)), bucket('Weekly', 47, at(18, 0, 30))] } })
    expect(q(r.container, 'account-usage-codex-card')?.getAttribute('data-state')).toBe('out')
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    r.unmount()
    const read = cxCard({ view: { source: 'read' } })
    expect(q(read.container, 'account-usage-state-pill')).toBeNull()
    read.unmount()
  })

  it('no session yet, and an API-key account, each say so and show no bars', () => {
    const none = cxCard({ view: { status: 'no-session-yet', buckets: [], source: undefined, readingAt: undefined, planLabel: undefined } })
    expect(none.container.textContent).toContain('No session on this account yet. Its allowance shows after the first one.')
    expect(none.container.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    none.unmount()
    const key = cxCard({ account: { authMethod: 'apiKey' }, method: 'API key', view: { status: 'per-token', buckets: [], source: undefined, readingAt: undefined, planLabel: undefined } })
    expect(key.container.textContent).toContain('Billed per token, so there is no plan allowance.')
    expect(q(key.container, 'account-usage-sub')?.textContent).toBe('API key')
    key.unmount()
  })

  it('this computer\'s own sign-in shows the "~" avatar and no chip or method', () => {
    const r = cxCard({ account: { external: true, authMethod: 'external' }, name: "This computer's Codex", method: null, colour: null })
    expect(q(r.container, 'account-usage-external')?.textContent).toBe('~')
    expect(q(r.container, 'account-usage-chip')).toBeNull()
    expect(q(r.container, 'account-usage-sub')).toBeNull()
    r.unmount()
  })

  it('a parked account shows Inactive and the parked line, and no plan, bars or menu', () => {
    const r = cxCard({ account: { lifecycle: 'inactive', isProviderDefault: true }, view: { status: 'inactive', buckets: [] } })
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-pill"]')).map((p) => p.textContent)).toEqual(['Inactive'])
    expect(r.container.textContent).toContain(PARKED_LINE)
    expect(buttonTexts(r.container)).toEqual([])
    expect(r.container.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    r.unmount()
  })

  // nubbymong/aicc_planning#445 (the mockup's signed-out card): the reason, when it was last read and
  // the Sign in again button; no bars from a sign-in that no longer works.
  it('a signed-out account offers "Sign in again" and says when it was last read', () => {
    const onSignInAgain = vi.fn()
    const r = cxCard({ onSignInAgain, account: { lastKnownAuthState: 'signed-out' }, view: { status: 'not-signed-in', source: 'last-seen', readingAt: NOW - 2 * 3_600_000 } })
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe('Signed out')
    expect(r.container.textContent).toContain('Last reading 2 h ago')
    expect(r.container.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    expect(q(r.container, 'account-usage-codex-card')?.getAttribute('data-state')).toBe('sign-in')
    const signIn = Array.from(r.container.querySelectorAll('button')).find((b) => b.textContent === 'Sign in again') as HTMLElement
    act(() => { signIn.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onSignInAgain).toHaveBeenCalledTimes(1)
    r.unmount()
  })
})

// P3.14 (ADR-023): the credits row. Claude's card has one (money, an ISO
// currency); a Codex card gets the same row in Codex's own unit: Codex
// credits, a count, not money (P3.1 evidence answer 7).
describe('the credits row (P3.14)', () => {
  afterEach(() => { vi.useRealTimers() })

  const count = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n)
  const money = (n: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n)
  const creditsRow = (c: HTMLElement) => q(c, 'account-usage-credits')
  const withCredits = (credits: ProviderAccountUsageView['credits'], over: Partial<ProviderAccountUsageView> = {}) => ({ credits, ...over })

  describe('Codex: codexCreditsText', () => {
    it('a balance reads in Codex credits, the count the CLI itself prints', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })).toBe(`${count(1250)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.5 })).toBe(`${count(0.5)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250.567 })).toBe(`${count(1250.567)} credits`)
    })

    it('shows at most two fraction digits', () => {
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1.23456 })!
      expect(text).toBe(`${count(1.23)} credits`)
      expect(text).not.toContain('456')
    })

    // Round 1, N2: a positive balance below the smallest figure shown is never
    // rounded down to "0 credits"; it reads "<0.01 credits". Zero stays zero.
    it('a positive balance under the smallest figure shown reads "<0.01 credits", never "0 credits"', () => {
      const small = `<${count(0.01)} credits`
      for (const balance of [0.004, 0.001, 0.0049, 1e-12]) {
        expect(codexCreditsText({ hasCredits: true, unlimited: false, balance }), String(balance)).toBe(small)
      }
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.005 })).toBe(`${count(0.01)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.01 })).toBe(`${count(0.01)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0 })).toBe(`${count(0)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0 })).not.toContain('<')
    })

    it('unlimited reads "Unlimited", whatever the balance', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: true, balance: null })).toBe('Unlimited')
      expect(codexCreditsText({ hasCredits: false, unlimited: true, balance: 5 })).toBe('Unlimited')
    })

    it('nothing to say is no text: no credits, no balance (an unobserved state is not invented)', () => {
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: null })).toBeNull()
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: 12 })).toBeNull()
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: null })).toBeNull()
    })

    it('never money: no currency symbol or code', () => {
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })!
      expect(text).not.toMatch(/USD|GBP|EUR/)
      for (const symbol of ['$', String.fromCharCode(0xa3), String.fromCharCode(0x20ac)]) expect(text).not.toContain(symbol)
    })
  })

  describe('Codex card', () => {
    it('a balance shows as a "Credits" row under the bars, "N credits" on the right, styled as Claude\'s', () => {
      const r = cxCard({ view: withCredits({ hasCredits: true, unlimited: false, balance: 1250 }) })
      const row = creditsRow(r.container)!
      expect(row).not.toBeNull()
      const [label, value] = Array.from(row.querySelectorAll('span'))
      expect(label.textContent).toBe('Credits')
      expect(value.textContent).toBe(`${count(1250)} credits`)
      // The same classes as Claude's row.
      expect(row.className).toContain('border-t')
      expect(label.className).toContain('text-overlay1')
      expect(value.className).toContain('tabular-nums')
      expect(value.className).toContain('text-text')
      // Under the bars, in the same column.
      const bars = r.container.querySelectorAll('[role="progressbar"]')
      expect(bars.length).toBeGreaterThan(0)
      expect(row.parentElement).toBe(bars[0].closest('div.flex.flex-col'))
      r.unmount()
    })

    it('unlimited shows "Unlimited"', () => {
      const r = cxCard({ view: withCredits({ hasCredits: true, unlimited: true, balance: null }) })
      expect(creditsRow(r.container)!.textContent).toBe('CreditsUnlimited')
      r.unmount()
    })

    it('hasCredits false, or no balance, or no credits at all: no row', () => {
      for (const credits of [{ hasCredits: false, unlimited: false, balance: null }, { hasCredits: false, unlimited: false, balance: 40 }, { hasCredits: true, unlimited: false, balance: null }, undefined]) {
        const r = cxCard({ view: withCredits(credits) })
        expect(creditsRow(r.container), JSON.stringify(credits)).toBeNull()
        expect(r.container.textContent).not.toContain('Credits')
        r.unmount()
      }
    })

    it('a card with credits keeps every other part of the card: the bars, the plan and the age line', () => {
      const r = cxCard({ view: withCredits({ hasCredits: true, unlimited: false, balance: 1250 }) })
      expect(r.container.textContent).toContain('18% used')
      expect(r.container.textContent).toContain('47% used')
      expect(r.container.textContent).toContain('Plus')
      expect(r.container.textContent).toContain('Updated just now')
      r.unmount()
    })

    it('a last-seen view shows its credits above "As of ..."', () => {
      const r = cxCard({ view: withCredits({ hasCredits: true, unlimited: false, balance: 1250 }, { source: 'last-seen', readingAt: NOW - 3 * 3_600_000 }) })
      const row = creditsRow(r.container)!
      const as = q(r.container, 'account-usage-card-foot')!
      expect(as.textContent).toContain('As of 3 h ago')
      expect(row.compareDocumentPosition(as) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      r.unmount()
    })

    // nubbymong/aicc_planning#445 (the mockup's signed-out card): no bars, so no credits under them.
    it('a signed-out account shows no credits row, only "Sign in again"', () => {
      const r = cxCard({ account: { lastKnownAuthState: 'signed-out' }, view: withCredits({ hasCredits: true, unlimited: false, balance: 1250 }, { status: 'not-signed-in', source: 'last-seen', readingAt: NOW - 3_600_000 }) })
      expect(creditsRow(r.container)).toBeNull()
      expect(buttonTexts(r.container)).toContain('Sign in again')
      r.unmount()
    })

    it('no session yet, an API-key account and a parked account show no credits row, whatever the view carries', () => {
      const credits = { hasCredits: true, unlimited: false, balance: 1250 }
      const none = cxCard({ view: withCredits(credits, { status: 'no-session-yet', buckets: [], source: undefined, readingAt: undefined, planLabel: undefined }) })
      expect(creditsRow(none.container)).toBeNull()
      none.unmount()
      const key = cxCard({ account: { authMethod: 'apiKey' }, method: 'API key', view: withCredits(credits, { status: 'per-token', buckets: [], source: undefined, readingAt: undefined, planLabel: undefined }) })
      expect(creditsRow(key.container)).toBeNull()
      key.unmount()
      const parked = cxCard({ account: { lifecycle: 'inactive' }, view: withCredits(credits, { status: 'inactive', buckets: [] }) })
      expect(creditsRow(parked.container)).toBeNull()
      parked.unmount()
    })

    it('a view with credits but no bars shows no row (the bars are what it sits under)', () => {
      const r = cxCard({ view: withCredits({ hasCredits: true, unlimited: false, balance: 1250 }, { buckets: [] }) })
      expect(creditsRow(r.container)).toBeNull()
      r.unmount()
    })
  })

  describe('Claude card (the parity this row copies)', () => {
    const claudeBuckets = [bucket('5h', 34, at(15, 10)), bucket('Weekly', 58, at(18, 0, 30))]
    const claudeCard = (credits: AccountUsage['credits']) => render(<AccountCard row={row({ buckets: claudeBuckets, credits })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    const claudeRow = (c: HTMLElement) => Array.from(c.querySelectorAll('span')).find((s) => s.textContent === 'Credits')?.parentElement as HTMLElement | undefined

    it('enabled with a remaining balance reads "<money> left"', () => {
      const r = claudeCard({ currency: 'GBP', remaining: 12.5, used: 7.5, limit: 20, enabled: true })
      const rowEl = claudeRow(r.container)!
      expect(rowEl.querySelectorAll('span')[1].textContent).toBe(`${money(12.5, 'GBP')} left`)
      expect(rowEl.querySelectorAll('span')[1].className).toContain('text-text')
      r.unmount()
    })

    it('enabled with no balance reads "<money> used"', () => {
      const r = claudeCard({ currency: 'GBP', remaining: null, used: 4, limit: null, enabled: true })
      expect(claudeRow(r.container)!.querySelectorAll('span')[1].textContent).toBe(`${money(4, 'GBP')} used`)
      r.unmount()
    })

    it('disabled because out of credits reads "Out of credits", muted, with what was used', () => {
      const r = claudeCard({ currency: 'GBP', remaining: 0, used: 20, limit: 20, enabled: false, disabledReason: 'out_of_credits' })
      const value = claudeRow(r.container)!.querySelectorAll('span')[1]
      expect(value.textContent).toBe(`Out of credits ${String.fromCharCode(0xb7)} ${money(20, 'GBP')} used`)
      expect(value.className).toContain('text-overlay1')
      r.unmount()
    })

    it('disabled for any other reason reads "Off"', () => {
      const r = claudeCard({ currency: 'GBP', remaining: null, used: 0, limit: null, enabled: false })
      expect(claudeRow(r.container)!.querySelectorAll('span')[1].textContent).toBe('Off')
      r.unmount()
    })

    it('no credits, no row; and Claude\'s row is the markup it always was (no test id added)', () => {
      const none = claudeCard(undefined)
      expect(claudeRow(none.container)).toBeUndefined()
      none.unmount()
      const r = claudeCard({ currency: 'GBP', remaining: 12.5, used: 7.5, limit: 20, enabled: true })
      expect(q(r.container, 'account-usage-credits')).toBeNull()
      expect(claudeRow(r.container)!.className).toBe('flex items-center justify-between text-[0.8125rem] mt-1 pt-2 border-t border-surface0/60')
      r.unmount()
    })
  })
})

// nubbymong/aicc_planning#445 (the approved mockup v1): each card state as
// the card draws it, the meters as what is USED (#507; the sorted-on one
// bold), the plan pill from the plan name the account reports (#511), the
// most room outline with no pill (#510), the loading meters, the rate limit
// countdown (#509), and the card menu wired to the page's actions.
describe('the card states (aicc_planning#445)', () => {
  const card = (c: HTMLElement) => c.querySelector('[data-testid="account-usage-card"]') as HTMLElement
  const auth = (over: Record<string, unknown> = {}) => ({ profileId: 'profile-x-1', hasRefreshToken: true, expiresAt: NOW - 3_600_000, refreshTokenExpiresAt: NOW + 19 * 86_400_000 + 60_000, ...over })
  const okRow = (over: Partial<AccountUsage> = {}) => row({ buckets: [bucket('5h', 9, at(16, 10)), bucket('Weekly', 36, at(9, 0, 30))], fetchedAt: NOW - 2 * 60_000, ...over })

  it('Ready: meters say what is used with their reset, the 5h one bold; the foot ages and counts down', () => {
    const r = render(<AccountCard row={okRow()} auth={auth({ expiresAt: NOW + 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('ready')
    const meters = Array.from(r.container.querySelectorAll('[data-testid="account-usage-meter"]'))
    expect(meters.map((m) => m.querySelector('[data-testid="account-usage-used"]')?.textContent)).toEqual(['9% used', '36% used'])
    expect(meters[0].textContent).toContain(`resets ${formatResetTime(at(16, 10))}`)
    expect(meters.map((m) => m.getAttribute('data-bold'))).toEqual(['true', null])
    expect(Array.from(r.container.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['9', '36'])
    expect(Array.from(r.container.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuetext'))).toEqual(['9% used', '36% used'])
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-fill"]')).map((b) => (b as HTMLElement).style.width)).toEqual(['9%', '36%'])
    expect(r.container.textContent).not.toMatch(/left/)
    expect(q(r.container, 'account-usage-card-foot')?.textContent).toBe('Updated 2 min agoForced sign-in in 19 days')
    r.unmount()
  })

  it('sorted by weekly left, the weekly meter is the bold one', () => {
    const r = render(<AccountCard row={okRow()} theme="dark" onSignIn={vi.fn()} now={NOW} sort="weekly" />)
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-meter"]')).map((m) => m.getAttribute('data-bold'))).toEqual([null, 'true'])
    r.unmount()
  })

  it('a per-model meter stays, small, and is never the bold one', () => {
    const fable: UsageBucket = { key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent: 22, resetsAt: at(9, 0, 30), severity: 'normal' }
    const r = render(<AccountCard row={okRow({ buckets: [fable, ...okRow().buckets] })} theme="dark" onSignIn={vi.fn()} now={NOW} sort="weekly" />)
    const meters = Array.from(r.container.querySelectorAll('[data-testid="account-usage-meter"]'))
    expect(meters.map((m) => m.firstElementChild?.firstElementChild?.textContent)).toEqual(['Fable', '5h', 'Weekly'])
    expect(meters.map((m) => m.getAttribute('data-bold'))).toEqual([null, null, 'true'])
    expect(meters[0].querySelector('[role="progressbar"]')?.className).toContain('h-[5px]')
    r.unmount()
  })

  // #511: the plan name the account itself reports, read at run time; no
  // name, no pill. The tier and subscription type no longer name a plan.
  it('the plan pill is the plan name the account reports, whatever it is; with none, no pill', () => {
    for (const name of ['Ultra', 'Zephyr Plus']) {
      const r = render(<AccountCard row={okRow()} auth={auth({ planDisplayName: name })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
      expect(q(r.container, 'account-usage-plan')?.textContent).toBe(name)
      r.unmount()
    }
    const tierOnly = render(<AccountCard row={okRow({ isPrimary: true })} auth={auth({ subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x' })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(tierOnly.container, 'account-usage-plan')).toBeNull()
    expect(Array.from(tierOnly.container.querySelectorAll('[data-testid="account-usage-pill"]')).map((p) => p.textContent)).toEqual(['Primary'])
    expect(tierOnly.container.textContent).not.toMatch(/Max/)
    tierOnly.unmount()
  })

  // #509: no Refreshing state: an idle card shows its last reading as it is,
  // with its age, while main's background check reads it again in its time.
  it('an idle card with an old reading keeps it, undimmed, with its age and no pill', () => {
    const r = render(<AccountCard row={okRow({ stale: true, fetchedAt: NOW - 3 * 3_600_000 })} auth={auth()} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('ready')
    expect(q(r.container, 'account-usage-state-pill')).toBeNull()
    expect(q(r.container, 'account-usage-meters')?.className).not.toContain('opacity-50')
    expect(r.container.textContent).toContain('9% used')
    expect(q(r.container, 'account-usage-card-foot')?.textContent).toBe('Updated 3 h agoForced sign-in in 19 days')
    expect(r.container.textContent).not.toMatch(/Refreshing|Renewing/)
    r.unmount()
  })

  it('In use: the live pill and "Live from its open session"', () => {
    const r = render(<AccountCard row={okRow({ inSession: true, fetchedAt: NOW - 10_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('in-use')
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    expect(q(r.container, 'account-usage-card-foot')?.textContent).toBe('Live from its open session')
    r.unmount()
  })

  it('In use and used up: Out, and still the In use pill', () => {
    const r = render(<AccountCard row={okRow({ inSession: true, buckets: [bucket('5h', 100, at(18, 40)), bucket('Weekly', 70, at(9, 0, 30))] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('out')
    expect(q(r.container, 'account-usage-state-pill')?.textContent).toBe('In use')
    r.unmount()
  })

  // #507: the bar fills with use, coloured by use: green, yellow from 50,
  // peach from 70, red from 90; 100% used a full red bar, 0% an empty track.
  it('each bar fills to the share used, coloured by it', () => {
    const cases: Array<[number, string, string]> = [
      [0, '0%', 'green'], [49, '49%', 'green'], [50, '50%', 'yellow'], [69, '69%', 'yellow'],
      [70, '70%', 'peach'], [89, '89%', 'peach'], [90, '90%', 'red'], [100, '100%', 'red'],
    ]
    for (const [used, width, colour] of cases) {
      const r = render(<AccountCard row={okRow({ buckets: [bucket('Weekly', used, at(9, 0, 30))] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
      const fill = q(r.container, 'account-usage-fill')!
      expect(fill.style.width, String(used)).toBe(width)
      expect(fill.style.backgroundColor, String(used)).toBe(`var(--color-${colour})`)
      expect(q(r.container, 'account-usage-used')?.textContent).toBe(`${used}% used`)
      r.unmount()
    }
  })

  // #509: an idle card whose check waits out a rate limit says so, with the
  // time left, and keeps its reading; an account in use never shows it.
  it('Rate limited: "next check in m:ss" under the kept reading; never on a card in use or once it has passed', () => {
    const until = NOW + 4 * 60_000 + 32_000
    const r = render(<AccountCard row={okRow({ rateLimitedUntil: until })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-rate-limited')?.textContent).toMatch(/^Rate limited . next check in 4:32$/)
    expect(r.container.textContent).toContain('9% used')
    r.unmount()
    const live = render(<AccountCard row={okRow({ rateLimitedUntil: until, inSession: true })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(live.container, 'account-usage-rate-limited')).toBeNull()
    live.unmount()
    const over = render(<AccountCard row={okRow({ rateLimitedUntil: NOW - 1 })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(over.container, 'account-usage-rate-limited')).toBeNull()
    over.unmount()
  })

  it('Out of 5h until <time>: the used-up meter says when it is back', () => {
    const back = at(18, 40)
    const r = render(<AccountCard row={okRow({ buckets: [bucket('5h', 100, back), bucket('Weekly', 70, at(9, 0, 30))] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('out')
    expect(q(r.container, 'account-usage-out')?.textContent).toBe(`Out of 5h until ${formatResetTime(back)}`)
    expect(r.container.querySelector('[data-testid="account-usage-meter"]')?.textContent).toBe(`5h100% usedback at ${formatResetTime(back)}`)
    const fill = q(r.container, 'account-usage-fill')!
    expect(fill.style.width).toBe('100%')
    expect(fill.style.backgroundColor).toBe('var(--color-red)')
    r.unmount()
  })

  it('Out of the week: a used-up weekly window says so', () => {
    const back = at(9, 0, 30)
    const r = render(<AccountCard row={okRow({ buckets: [bucket('5h', 10, at(16)), bucket('Weekly', 100, back)] })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-out')?.textContent).toBe(`Out of the week until ${formatResetTime(back)}`)
    r.unmount()
  })

  it('Sign in again, expired: the day it ran out, why, when it was last read, and the button', () => {
    const onSignIn = vi.fn()
    const expired = NOW - 6 * 86_400_000
    const r = render(<AccountCard row={row({ status: 'needs-login', detail: 'not signed in' })} auth={auth({ refreshTokenExpiresAt: expired })} lastReadingAt={NOW - 6 * 86_400_000} theme="dark" onSignIn={onSignIn} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('sign-in')
    expect(card(r.container).className).toContain('border-red/35')
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe(`Sign-in expired on ${new Date(expired).toLocaleDateString([], { day: 'numeric', month: 'short' })}`)
    expect(r.container.textContent).toContain('Its long-lived sign-in ran out, so Claude Code needs you to sign in once.')
    expect(r.container.textContent).toContain('Last reading 6 days ago')
    // Signing in is the card's own button; the menu holds no second one.
    expect(openMenu(r.container)).toEqual([])
    const button = Array.from(r.container.querySelectorAll('button')).find((b) => b.textContent === 'Sign in again') as HTMLElement
    act(() => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onSignIn).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('Sign in again with no sign-in stored says "Not signed in"', () => {
    const r = render(<AccountCard row={row({ status: 'needs-login', detail: 'not signed in' })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe('Not signed in')
    expect(r.container.textContent).toContain('This account has no sign-in stored')
    r.unmount()
  })

  // nubbymong/aicc_planning#444 review P4-1: each reason main gives for Sign in
  // again is named on the card, with an action that can clear it.
  const clickText = (c: HTMLElement, text: string) => {
    const b = Array.from(c.querySelectorAll('button')).find((x) => x.textContent === text) as HTMLElement | undefined
    expect(b, `a "${text}" button`).toBeDefined()
    act(() => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  }

  it('Sign in again, duplicate: names the profile on the same account and offers signing in as its own account', () => {
    const onSignIn = vi.fn()
    const dup = { kind: 'duplicate' as const, account: 'x@example.com', profileIds: ['profile-y-2'] }
    const r = render(<AccountCard row={row({ status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE, signInProblem: dup })} auth={auth({ duplicateOfProfileIds: ['profile-y-2'] })} nameOf={(id) => (id === 'profile-y-2' ? 'Work' : undefined)} theme="dark" onSignIn={onSignIn} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('sign-in')
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe('Signed in to the same account as Work')
    expect(r.container.textContent).toContain('x@example.com')
    expect(r.container.textContent).toMatch(/as its own account/)
    // Not the missing or expired wording: it is signed in.
    expect(r.container.textContent).not.toMatch(/Not signed in|no sign-in stored|ran out/)
    // Signing in as the same account again cannot clear it.
    expect(buttonTexts(r.container)).not.toContain('Sign in again')
    clickText(r.container, 'Sign in as its own account')
    expect(onSignIn).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('Sign in again, duplicate of several or unnamed profiles: says how many, or "another profile"', () => {
    const two = render(<AccountCard row={row({ status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE, signInProblem: { kind: 'duplicate', account: 'x@example.com', profileIds: ['a', 'b'] } })} nameOf={(id) => ({ a: 'Work', b: 'Home' } as Record<string, string>)[id]} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(two.container, 'account-usage-signin-reason')?.textContent).toBe('Signed in to the same account as Work and Home')
    two.unmount()
    const unnamed = render(<AccountCard row={row({ status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(unnamed.container, 'account-usage-signin-reason')?.textContent).toBe('Signed in to the same account as another profile')
    unnamed.unmount()
  })

  it('Sign in again, wrong account: names the account it is on and the one it is labelled, and signs in as that one', () => {
    const onSignIn = vi.fn()
    const wrong = { kind: 'wrong-account' as const, signedInAs: 'other@example.com', labelledAs: 'x@example.com' }
    const r = render(<AccountCard row={row({ status: 'needs-login', detail: USAGE_DETAIL_WRONG_ACCOUNT, signInProblem: wrong })} auth={auth({ identityMismatch: true, accountEmail: 'x@example.com', oauthEmail: 'other@example.com' })} theme="dark" onSignIn={onSignIn} now={NOW} />)
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe('Signed in as other@example.com, labelled x@example.com')
    expect(r.container.textContent).toContain('Sign it in again as x@example.com')
    expect(r.container.textContent).not.toMatch(/Not signed in|no sign-in stored|ran out/)
    clickText(r.container, 'Sign in again')
    expect(onSignIn).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('Sign in again, expired by the service\'s answer alone (no expiry stored): "Sign-in expired"', () => {
    const r = render(<AccountCard row={row({ status: 'needs-login', detail: USAGE_DETAIL_EXPIRED })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(r.container, 'account-usage-signin-reason')?.textContent).toBe('Sign-in expired')
    expect(r.container.textContent).toContain('Its long-lived sign-in ran out')
    r.unmount()
  })

  it('Parked: greyed, the parked line, Inactive, and nothing to act on', () => {
    const r = render(<AccountCard row={row({ status: 'inactive', active: false })} auth={auth({ subscriptionType: 'pro' })} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(card(r.container).getAttribute('data-state')).toBe('parked')
    expect(card(r.container).className).toContain('opacity-60')
    expect(r.container.textContent).toContain(PARKED_LINE)
    expect(Array.from(r.container.querySelectorAll('[data-testid="account-usage-pill"]')).map((p) => p.textContent)).toEqual(['Inactive'])
    expect(q(r.container, 'account-usage-countdown')).toBeNull()
    r.unmount()
  })

  it('the account with the most room is outlined, with no "Most room" pill (#510)', () => {
    const r = render(<AccountCard row={okRow()} theme="dark" onSignIn={vi.fn()} now={NOW} best />)
    expect(card(r.container).getAttribute('data-best')).toBe('true')
    expect(card(r.container).className).toContain('border-green/55')
    expect(q(r.container, 'account-usage-best')).toBeNull()
    expect(r.container.textContent).not.toContain('Most room')
    r.unmount()
    const plain = render(<AccountCard row={okRow()} theme="dark" onSignIn={vi.fn()} now={NOW} />)
    expect(q(plain.container, 'account-usage-best')).toBeNull()
    plain.unmount()
  })

  it('drawn from the profile before its reading: identity at once, meters animating', () => {
    const profile = { id: 'profile-x-1', name: 'Acct', accountEmail: 'p@example.com', createdAt: 0 }
    const r = render(<AccountCard profile={profile} theme="dark" onSignIn={vi.fn()} now={NOW} loading />)
    expect(q(r.container, 'account-usage-name')?.textContent).toBe('p@example.com')
    expect(card(r.container).getAttribute('data-state')).toBe('pending')
    expect(card(r.container).getAttribute('aria-busy')).toBe('true')
    expect(q(r.container, 'account-usage-loading')).not.toBeNull()
    expect(r.container.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    expect(q(r.container, 'account-usage-card-foot')?.textContent).toBe('Reading usage…')
    r.unmount()
  })

  it('a fresh reading on its way: the last one stays, dimmed, its bars sweeping', () => {
    const r = render(<AccountCard row={okRow({ fetchedAt: NOW - 3 * 3_600_000 })} theme="dark" onSignIn={vi.fn()} now={NOW} loading />)
    const meters = q(r.container, 'account-usage-loading')!
    expect(meters.className).toContain('opacity-50')
    expect(meters.querySelector('[role="progressbar"]')?.className).toContain('statusline-pending-track')
    expect(r.container.textContent).toContain('9% used')
    expect(q(r.container, 'account-usage-card-foot')?.textContent).toBe('Updated 3 h ago')
    r.unmount()
  })

  // #509: the page never reads a Claude Code account itself, so its menu has
  // no "Read usage again"; only "Sign in again now".
  it('the menu: "Sign in again now" with what it resets, and no "Read usage again"', () => {
    const onSignIn = vi.fn()
    const r = render(<AccountCard row={okRow()} auth={auth({ expiresAt: NOW + 3_600_000, refreshTokenExpiresAt: NOW + 5.5 * 86_400_000 })} theme="dark" onSignIn={onSignIn} now={NOW} />)
    expect(q(r.container, 'account-usage-menu')?.getAttribute('aria-label')).toBe('More actions for x@example.com')
    expect(openMenu(r.container)).toEqual(['Sign in again now'])
    expect(menuDetails(r.container)).toEqual(['Resets the 5-day forced sign-in countdown. Opens a terminal for this account.'])
    const pick = (key: string) => {
      act(() => { q(r.container, 'account-usage-menu')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      act(() => { (document.body.querySelector(`[data-testid="account-usage-menu-${key}"]`) as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    }
    pick('sign-in-now')
    expect(onSignIn).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  // #509: the page never starts a Codex read (the background check in main
  // reads idle accounts), so a Codex card has no "Read usage again", and no
  // sign-in countdown to reset: no menu at all.
  it('a Codex card has no menu: no "Read usage again", no sign-in countdown to reset', () => {
    const r = render(
      <CodexAccountCard account={cxAccount()} view={cxView({ source: 'read' })} name="Work" method="ChatGPT sign-in" colour={null} now={NOW} onSignInAgain={vi.fn()} />,
    )
    expect(q(r.container, 'account-usage-menu')).toBeNull()
    expect(openMenu(r.container)).toEqual([])
    expect(r.container.textContent).not.toContain('Read usage again')
    r.unmount()
  })

  it('a Codex card names its email beside how it signs in, as the mockup does', () => {
    const r = render(
      <CodexAccountCard account={cxAccount()} view={cxView()} name="Codex H" email="h@example.com" method="ChatGPT sign-in" colour={null} now={NOW} onSignInAgain={vi.fn()} />,
    )
    expect(q(r.container, 'account-usage-sub')?.textContent).toBe('h@example.com · ChatGPT sign-in')
    r.unmount()
  })
})
