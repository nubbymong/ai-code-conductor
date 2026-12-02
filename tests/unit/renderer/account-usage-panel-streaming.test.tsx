// @vitest-environment jsdom
//
// Plan P3: the account-usage page fills each card as its usage STREAMS in,
// instead of one all-or-nothing "Loading…" gate. nubbymong/aicc_planning#445
// (the approved mockup v1): every card is drawn at once from the account
// list (and the last readings the page saw), its meters animate until its
// fresh reading lands, and the cards are sorted and banded only once every
// reading has settled. These mount the real panel with the streaming IPC
// mocked and assert: cards render before any usage lands, each fills
// independently as its result arrives, the sort applies once the readings
// settle, and the sort and the provider filter are kept in the saved
// settings. nubbymong/aicc_planning#509: there is no Refresh; the stream is
// main's held figures (never a request to Anthropic), taken again quietly
// every HELD_REREAD_MS, one re-read at a time. #507: every meter reads what
// is USED; #510: the groups are In use, Not in use and Not usable now.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountUsage } from '../../../src/shared/usage-types'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { AccountsSnapshot, AccountView, ProviderAccountUsageView, ProviderUsageStreamResult } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { reauth } = vi.hoisted(() => ({ reauth: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useReauthAccount', () => ({ useReauthAccount: () => reauth }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => {} }))
vi.mock('../../../src/renderer/components/PageFrame', () => ({
  default: ({ children, actions, context }: { children: React.ReactNode; actions?: React.ReactNode; context?: React.ReactNode }) =>
    <div data-testid="page-frame"><div data-testid="pf-context">{context}</div><div data-testid="pf-actions">{actions}</div>{children}</div>,
}))

const list = vi.fn<() => Promise<AccountProfile[]>>()
const authInfo = vi.fn(async () => [] as unknown[])
/** Every stream call's controller, in order — emit a result, finish, or reject.
 *  Collected (not just the latest) so a superseded stream can be driven too. */
interface StreamCtl { emit: (u: AccountUsage) => void; done: () => void; reject: (e: unknown) => void }
const streams: StreamCtl[] = []
const latest = (): StreamCtl => streams[streams.length - 1]
const fetchAllStream = vi.fn((onResult: (u: AccountUsage) => void) => new Promise<void>((resolve, reject) => {
  streams.push({ emit: (u) => act(() => onResult(u)), done: () => resolve(), reject: (e) => reject(e) })
}))
const fetchOne = vi.fn(async (_id: string): Promise<AccountUsage | null> => null)
/** Main's read-only last readings (review F1): each profile's newest figure, stale. */
const lastKnown = vi.fn(async (): Promise<AccountUsage[]> => [])
/** The provider-neutral usage stream (MP3), driven the same way. */
interface ProviderStreamCtl { emit: (v: ProviderAccountUsageView) => void; done: (r?: ProviderUsageStreamResult) => void; reject: (e: unknown) => void }
const providerStreams: ProviderStreamCtl[] = []
const usageStream = vi.fn((_providerId: string, onResult: (v: ProviderAccountUsageView) => void, _opts?: { read?: boolean }) => new Promise<ProviderUsageStreamResult>((resolve, reject) => {
  providerStreams.push({ emit: (v) => act(() => onResult(v)), done: (r) => resolve(r ?? { ok: true, provider: 'on', accounts: 0 }), reject: (e) => reject(e) })
}))
const usageOne = vi.fn(async (_accountId: string, _opts?: { read?: boolean }): Promise<unknown> => ({ ok: false, code: 'not-found' }))
const usageStreamStop = vi.fn(async (_providerId: string) => ({ ok: true }))
/** The saved settings (the sort and filter are kept there, per viewer). */
const configSave = vi.fn(async (_key: string, _data: unknown) => true)

Object.defineProperty(window, 'electronAPI', {
  writable: true, configurable: true,
  value: {
    accountProfiles: { list, authInfo },
    accountUsage: { fetchAllStream, fetchOne, lastKnown },
    providerAccounts: { usageStream, usageOne, usageStreamStop },
    config: { save: configSave },
  },
})

const { default: AccountUsagePanel, FOCUS_REFRESH_MS, SETTLE_CAP_MS, HELD_REREAD_MS, forgetAccountUsagePage, RENEWAL_LINE } = await import('../../../src/renderer/components/AccountUsagePanel')
const LAYOUT = await import('../../../src/renderer/components/account-usage-layout')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { choiceSettings } = await import('../../../src/renderer/onboarding/provider-choice')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')

const profile = (id: string, over: Partial<AccountProfile> = {}): AccountProfile => ({ id, name: id, accountEmail: `${id}@x.com`, createdAt: 0, ...over })
/** A reading: `percent` of the 5h window USED (the card shows it as used, #507). */
const usage = (profileId: string, percent: number, weekly?: number): AccountUsage => ({
  profileId, email: `${profileId}@x.com`, name: profileId, isPrimary: false, active: true,
  status: 'ok',
  buckets: [
    { key: 'session:', label: '5h', group: 'session', percent, resetsAt: '', severity: 'normal' },
    ...(typeof weekly === 'number' ? [{ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: weekly, resetsAt: '', severity: 'normal' }] : []),
  ],
  fetchedAt: Date.now(),
})

let container: HTMLDivElement
let root: Root
const all = (testId: string) => container.querySelectorAll(`[data-testid="${testId}"]`)
const one = (testId: string) => container.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
const skeletons = () => all('account-usage-skeleton')
const loading = () => all('account-usage-loading')
const cards = () => Array.from(container.querySelectorAll('[data-account-key]')) as HTMLElement[]
/** The cards' keys in the order the page draws them. */
const order = () => cards().map((c) => c.getAttribute('data-account-key'))
const bandIds = () => Array.from(container.querySelectorAll('[data-testid^="account-usage-band-"]')).filter((b) => b.tagName === 'SECTION').map((b) => b.getAttribute('data-testid'))
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }
/** The page's quiet re-read of main's figures comes round (fake setInterval). */
const reread = async () => { await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS) }); await flush() }
/** Picks a card's menu item (the menu is portalled onto document.body). */
async function pickMenu(card: Element, key: string) {
  await click(card.querySelector('[data-testid="account-usage-menu"]'))
  await click(document.body.querySelector(`[data-testid="account-usage-menu-${key}"]`))
}

beforeEach(() => {
  list.mockReset(); authInfo.mockReset(); fetchAllStream.mockClear(); fetchOne.mockReset(); streams.length = 0
  usageStream.mockClear(); usageOne.mockClear(); usageStreamStop.mockClear(); providerStreams.length = 0
  configSave.mockClear(); reauth.mockClear(); lastKnown.mockReset()
  authInfo.mockResolvedValue([]); fetchOne.mockResolvedValue(null); lastKnown.mockResolvedValue([])
  forgetAccountUsagePage()
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  vi.useRealTimers()
})

async function mount(props: { onClose?: () => void; onReauthNavigate?: () => void } = {}) {
  await act(async () => { root.render(<AccountUsagePanel onClose={props.onClose ?? (() => {})} onReauthNavigate={props.onReauthNavigate ?? (() => {})} />) })
  await flush()
}

describe('AccountUsagePanel — every card at once, meters animating until each reading lands', () => {
  it('draws a card per account before any usage lands, then fills each in place as it streams in', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()

    // Before any result: every card, named, each with animating meters.
    expect(cards()).toHaveLength(3)
    expect(loading()).toHaveLength(3)
    expect(container.textContent).toContain('a@x.com')
    expect(container.textContent).toContain('c@x.com')
    expect(one('pf-context')?.textContent).toBe('3 accounts')

    // Stream the first account -> its meters fill, the other two keep animating.
    latest().emit(usage('a', 41))
    await flush()
    expect(loading()).toHaveLength(2)
    expect(container.textContent).toContain('41% used')

    // Stream the rest.
    latest().emit(usage('b', 12)); latest().emit(usage('c', 7))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('12% used')
    expect(container.textContent).toContain('7% used')
    latest().done()
  })

  it('renders placeholder cards while the account list itself is still resolving', async () => {
    let resolveList!: (p: AccountProfile[]) => void
    list.mockReturnValue(new Promise<AccountProfile[]>((r) => { resolveList = r }))
    await act(async () => { root.render(<AccountUsagePanel onClose={() => {}} onReauthNavigate={() => {}} />) })
    // List not resolved yet: placeholders, no "No accounts found".
    expect(skeletons().length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/No accounts found/)
    resolveList([profile('a')])
    await flush()
    expect(skeletons()).toHaveLength(0)
    expect(cards()).toHaveLength(1) // now one per real account
    expect(loading()).toHaveLength(1)
    latest().done()
  })

  it('shows "No accounts found" only once the list resolves empty', async () => {
    list.mockResolvedValue([])
    await mount()
    latest().done(); await flush()
    expect(container.textContent).toMatch(/No accounts found/)
    expect(skeletons()).toHaveLength(0)
  })

  it('a parked account is drawn as parked at once, never as loading', async () => {
    list.mockResolvedValue([profile('a'), profile('p', { active: false })])
    await mount()
    expect(cards().map((c) => c.getAttribute('data-state'))).toEqual(['pending', 'parked'])
    expect(loading()).toHaveLength(1)
    latest().done()
  })

  // #509: no Refresh. The page takes main's figures again by itself, quietly:
  // the card keeps its figure, undimmed and unanimated, until the new one lands.
  it('there is no Refresh; main\'s figures are taken again quietly every HELD_REREAD_MS', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 20)); latest().done(); await flush()
    expect(container.textContent).toContain('20% used')
    expect(one('account-usage-refresh')).toBeNull()
    expect(Array.from(container.querySelectorAll('button')).map((b) => b.textContent)).not.toContain('Refresh')

    await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS - 1) })
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    await reread()
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    expect(loading()).toHaveLength(0)
    expect(one('account-usage-lead')?.textContent).not.toMatch(/Reading/)
    expect(container.textContent).toContain('20% used')
    latest().emit(usage('a', 55)); await flush()
    expect(container.textContent).toContain('55% used')
    latest().done()
  })

  // Review MINOR (#509): page tabs stay mounted behind the tab in front, and
  // the page re-read every 10 s there too, each time logging the duplicate
  // warning in main again.
  it('re-reads only while on screen: none behind another tab, one as soon as it is shown again; each re-read asks quietly', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    const show = async (shown: boolean) => {
      await act(async () => { root.render(<TabOnScreen shown={shown}><AccountUsagePanel onClose={() => {}} onReauthNavigate={() => {}} /></TabOnScreen>) })
      await flush()
    }
    await show(true)
    latest().emit(usage('a', 20)); latest().done(); await flush()
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    // The opening read is not quiet: its duplicate warning is logged once.
    expect(authInfo.mock.calls).toEqual([[]])
    await show(false)
    await reread(); await reread(); await reread()
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    await show(true)
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    latest().done(); await flush()
    await reread()
    expect(fetchAllStream).toHaveBeenCalledTimes(3)
    latest().done(); await flush()
    expect(authInfo.mock.calls).toEqual([[], [{ quiet: true }], [{ quiet: true }]])
    expect(container.textContent).toContain('20% used')
  })

  it('a re-read never starts while a load is in flight, so none supersedes another', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    const first = latest() // the opening's stream, still running
    await reread(); await reread()
    expect(streams.length).toBe(1)
    // It is still the current one: its result fills the card.
    first.emit(usage('a', 7)); first.done(); await flush()
    expect(container.textContent).toContain('7% used')
    await reread()
    expect(streams.length).toBe(2)
    latest().done()
  })

  it('a rejected account-list load shows an error, not "No accounts found" or an endless animation', async () => {
    list.mockRejectedValue(new Error('profiles read failed'))
    await mount()
    expect(container.textContent).toMatch(/Couldn.t load account usage/i)
    expect(container.textContent).not.toMatch(/No accounts found/)
    expect(skeletons()).toHaveLength(0)
    expect(loading()).toHaveLength(0)
  })

  it('a stream that fails mid-way turns the unread cards terminal, and the next re-read fills them', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 33)) // a resolves
    await flush()
    expect(loading()).toHaveLength(1) // b still streaming

    // The stream itself fails before b arrives.
    latest().reject(new Error('stream died'))
    await flush()
    expect(loading()).toHaveLength(0) // no endless animation
    expect(container.textContent).toContain('33% used') // a kept its reading
    expect(all('account-usage-unavailable')).toHaveLength(1) // b terminal
    // #509: a Claude Code card has nothing to read again; the page does it.
    const b = cards().find((c) => c.getAttribute('data-account-key') === 'claude:b')!
    await click(b.querySelector('[data-testid="account-usage-menu"]'))
    expect(document.body.querySelector('[data-testid="account-usage-menu-read-again"]')).toBeNull()
    await click(b.querySelector('[data-testid="account-usage-menu"]'))

    await reread()
    latest().emit(usage('b', 44)); latest().done(); await flush()
    expect(fetchOne).not.toHaveBeenCalled()
    expect(container.textContent).toContain('44% used')
    expect(all('account-usage-unavailable')).toHaveLength(0)
  })

  it('the card menu: "Sign in again now" opens the sign-in for that account and goes to the sessions', async () => {
    list.mockResolvedValue([profile('a')])
    const onClose = vi.fn()
    const onReauthNavigate = vi.fn()
    await mount({ onClose, onReauthNavigate })
    latest().emit(usage('a', 20)); latest().done(); await flush()
    await pickMenu(cards()[0], 'sign-in-now')
    expect(reauth).toHaveBeenCalledWith({ id: 'a', name: 'a' }, expect.any(Function))
    expect(onReauthNavigate).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // nubbymong/aicc_planning#444 review P4-1: the sign-in tab is told why, so
  // its banner says which account to choose (not the duplicate's own).
  it('a duplicate card\'s "Sign in as its own account" opens the sign-in with its reason, named by the other card', async () => {
    list.mockResolvedValue([profile('a'), profile('b', { name: 'Work' })])
    await mount()
    const dup = { kind: 'duplicate' as const, account: 'shared@x.com', profileIds: ['b'] }
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'duplicate account', signInProblem: dup })
    latest().emit(usage('b', 30)); latest().done(); await flush()
    const a = cards().find((c) => c.getAttribute('data-account-key') === 'claude:a')!
    expect(a.querySelector('[data-testid="account-usage-signin-reason"]')?.textContent).toBe('Signed in to the same account as Work')
    await click(Array.from(a.querySelectorAll('button')).find((b) => b.textContent === 'Sign in as its own account')!)
    expect(reauth).toHaveBeenCalledWith({ id: 'a', name: 'a' }, expect.any(Function), dup)
  })

  it('after a sign-in again, that card takes main\'s figure for its account alone', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 20)); latest().emit(usage('b', 30)); latest().done(); await flush()
    await pickMenu(cards().find((c) => c.getAttribute('data-account-key') === 'claude:b')!, 'sign-in-now')
    const signedIn = reauth.mock.calls[0][1] as () => void
    fetchOne.mockResolvedValueOnce(usage('b', 5))
    await act(async () => { signedIn() })
    await flush()
    expect(fetchOne.mock.calls).toEqual([['b']])
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('5% used')
  })

  it('opening the page again draws every card from the last readings at once, in their last places', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 10)); latest().done(); await flush()
    expect(order()).toEqual(['claude:b', 'claude:a'])
    act(() => root.unmount())

    // Reopened: the list has not resolved yet, and nothing has streamed.
    let resolveList!: (p: AccountProfile[]) => void
    list.mockReturnValue(new Promise<AccountProfile[]>((r) => { resolveList = r }))
    root = createRoot(container)
    await act(async () => { root.render(<AccountUsagePanel onClose={() => {}} onReauthNavigate={() => {}} />) })
    expect(skeletons()).toHaveLength(0)
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(container.textContent).toContain('10% used')
    expect(container.textContent).toContain('80% used')
    // Their meters animate until the fresh readings land.
    resolveList([profile('a'), profile('b')])
    await flush()
    expect(loading()).toHaveLength(2)
    latest().done()
  })
})

// Review F1: the first opening after a start draws every card from main's
// last readings (usage-snapshots.json and the live cache), not fresh: the
// meters still animate until each fresh reading lands.
describe('the first opening draws each card from its last known reading (aicc_planning#445)', () => {
  const old = (profileId: string, percent: number, ageMs: number): AccountUsage => ({ ...usage(profileId, percent), stale: true, fetchedAt: Date.now() - ageMs })

  it('every card shows its last known figure at once, its meters animating until the fresh one lands', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 3 * 3_600_000)])
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(lastKnown).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('30% used')
    // Not fresh: both cards still read, a's last reading dimmed, with its age.
    expect(loading()).toHaveLength(2)
    expect(cards()[0].querySelector('[data-testid="account-usage-card-foot"]')?.textContent).toBe('Updated 3 h ago')
    latest().emit(usage('a', 10)); await flush()
    expect(container.textContent).toContain('10% used')
    expect(container.textContent).not.toContain('30% used')
    expect(loading()).toHaveLength(1)
    latest().done()
  })

  it('a last known figure never replaces a newer reading this run already has', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    lastKnown.mockResolvedValue([old('a', 30, 3 * 3_600_000)])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 10)); latest().done(); await flush()
    await reread()
    expect(lastKnown).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain('10% used')
    expect(container.textContent).not.toContain('30% used')
    latest().done()
  })

  it('a card that must sign in again says when it was last read, from the last known figure', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 6 * 86_400_000)])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'session expired' }); latest().done(); await flush()
    expect(cards()[0].getAttribute('data-state')).toBe('sign-in')
    expect(container.textContent).toContain('Last reading 6 days ago')
  })

  it('a main process with no last readings (an older one) draws the cards as before', async () => {
    lastKnown.mockRejectedValue(new Error('no handler'))
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(cards()).toHaveLength(1)
    expect(loading()).toHaveLength(1)
    latest().emit(usage('a', 10)); latest().done(); await flush()
    expect(container.textContent).toContain('10% used')
  })
})

// Review F4: the e2e layout spec measures a probe built from the layout
// constants; these pin that the page itself draws with them.
describe('the page draws with the layout constants the e2e spec measures (aicc_planning#445)', () => {
  it("the body, each band's grid, each card and each name carry them", async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 10)); latest().emit(usage('b', 80)); latest().done(); await flush()
    expect(one('account-usage-body')?.className).toBe(LAYOUT.ACCOUNT_USAGE_BODY_CLASS)
    const grids = Array.from(container.querySelectorAll('section[data-testid^="account-usage-band-"] > div'))
    expect(grids.length).toBeGreaterThan(0)
    for (const g of grids) expect(g.className).toBe(LAYOUT.ACCOUNT_USAGE_GRID_CLASS)
    for (const c of cards()) expect(c.className.startsWith(`${LAYOUT.ACCOUNT_USAGE_CARD_CLASS} `)).toBe(true)
    for (const n of Array.from(all('account-usage-name'))) expect(n.className).toBe(LAYOUT.ACCOUNT_USAGE_NAME_CLASS)
  })
})

describe('settle, then sort (aicc_planning#445)', () => {
  it('nothing reorders while the readings arrive; once they settle the cards sort and group', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    // a has the least room, c the most; they land in the list's order.
    latest().emit(usage('a', 80)); latest().emit(usage('b', 50)); latest().emit(usage('c', 10))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual([])
    expect(one('account-usage-lead')?.textContent).toBe('Reading each account’s usage…')

    latest().done(); await flush()
    expect(order()).toEqual(['claude:c', 'claude:b', 'claude:a'])
    expect(bandIds()).toEqual(['account-usage-band-free'])
    expect(one('account-usage-band-free')?.querySelector('[data-testid="account-usage-band-count"]')?.textContent).toBe('3')
    // The account with the most room: outlined, and the summary names it.
    expect(cards()[0].getAttribute('data-best')).toBe('true')
    expect(cards().filter((c) => c.getAttribute('data-best'))).toHaveLength(1)
    expect(one('account-usage-lead')?.textContent).toBe('Most room now: c@x.com, 10% of 5h used.')
    expect(one('account-usage-counts')?.textContent).toBe('3 free')
  })

  // #509: a quiet re-read does not unsettle the page: no "Reading" line, and
  // a card whose figure moved takes its place at once.
  it('a re-read places a card whose figure moved at once, saying nothing of reading', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 50)); latest().emit(usage('c', 10)); latest().done()
    await flush()
    expect(order()).toEqual(['claude:c', 'claude:b', 'claude:a'])

    await reread()
    expect(one('account-usage-lead')?.textContent).toBe('Most room now: c@x.com, 10% of 5h used.')
    latest().emit(usage('a', 0)); latest().emit(usage('b', 60)); latest().emit(usage('c', 100))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual(['account-usage-band-free', 'account-usage-band-not'])
    expect(cards()[2].getAttribute('data-state')).toBe('out')
    latest().done()
  })

  it('every state lands in its group: In use (used up or not), Not in use, and Not usable now', async () => {
    const soon = new Date(Date.now() + 3_600_000).toISOString()
    const fiveOut = { key: 'session:', label: '5h', group: 'session', percent: 100, resetsAt: soon, severity: 'normal' as const }
    list.mockResolvedValue([profile('ok'), profile('low'), profile('live'), profile('liveOut'), profile('out'), profile('gone'), profile('parked', { active: false })])
    await mount()
    latest().emit(usage('ok', 10))
    latest().emit(usage('low', 70))
    latest().emit({ ...usage('live', 40), inSession: true })
    latest().emit({ ...usage('liveOut', 100), inSession: true, buckets: [fiveOut] })
    latest().emit({ ...usage('out', 100), buckets: [fiveOut] })
    latest().emit({ ...usage('gone', 0), status: 'needs-login', buckets: [], detail: 'not signed in' })
    latest().emit({ ...usage('parked', 0), status: 'inactive', active: false, buckets: [] })
    latest().done(); await flush()
    const band = (id: string) => Array.from(one(`account-usage-band-${id}`)?.querySelectorAll('[data-account-key]') ?? []).map((c) => c.getAttribute('data-account-key'))
    expect(bandIds()).toEqual(['account-usage-band-in-use', 'account-usage-band-free', 'account-usage-band-not'])
    expect(band('in-use')).toEqual(['claude:live', 'claude:liveOut'])
    expect(band('free')).toEqual(['claude:ok', 'claude:low'])
    expect(band('not')).toEqual(['claude:out', 'claude:gone', 'claude:parked'])
    const note = (id: string) => one(`account-usage-band-${id}`)?.querySelector('[data-testid="account-usage-band-note"]')?.textContent
    expect([note('in-use'), note('free'), note('not')]).toEqual(['a session is open on it now', 'free to start on, most room first', 'out until a reset, signed out or parked'])
    expect(one('account-usage-counts')?.textContent).toMatch(/^2 in use2 free1 out until .+1 to sign in1 parked$/)
    // The most room is a free account, never one in use.
    expect(one('account-usage-lead')?.textContent).toBe('Most room now: ok@x.com, 10% of 5h used.')
  })
})

// Review F8: one stream that never ends must not hold back every card's
// place for ever: once nothing has arrived for SETTLE_CAP_MS, the cards are
// sorted by what has arrived.
describe('a stream that never ends (aicc_planning#445, review F8)', () => {
  it('sorts by what arrived once nothing more has come for the cap, and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 10))
    await flush()
    // The stream never finishes.
    await act(async () => { vi.advanceTimersByTime(SETTLE_CAP_MS - 1_000) })
    expect(order()).toEqual(['claude:a', 'claude:b'])
    expect(bandIds()).toEqual([])
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(bandIds()).toEqual(['account-usage-band-free'])
  })

  it('each new reading starts the wait again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    latest().emit(usage('a', 80)); await flush()
    await act(async () => { vi.advanceTimersByTime(SETTLE_CAP_MS - 1_000) })
    latest().emit(usage('b', 10)); await flush()
    await act(async () => { vi.advanceTimersByTime(SETTLE_CAP_MS - 1_000) })
    expect(bandIds()).toEqual([])
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(bandIds()).not.toEqual([])
  })
})

describe('the sort and the provider filter, kept per viewer (aicc_planning#445)', () => {
  it('the sort applies at once and is saved; the page opens on the saved sort', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 10, 90)); latest().emit(usage('b', 60, 20)); latest().done()
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b'])
    expect(one('account-usage-sort-5h')?.getAttribute('aria-pressed')).toBe('true')

    await click(one('account-usage-sort-weekly'))
    await flush()
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(one('account-usage-sort-weekly')?.getAttribute('aria-pressed')).toBe('true')
    expect(useSettingsStore.getState().settings.accountUsageSort).toBe('weekly')
    expect(configSave).toHaveBeenCalledWith('settings', expect.objectContaining({ accountUsageSort: 'weekly' }))
    // The weekly meter is the bold one now.
    expect(cards()[0].querySelector('[data-bold="true"]')?.textContent).toContain('Weekly')

    await click(one('account-usage-sort-name'))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b'])
    expect(bandIds()).toEqual(['account-usage-band-free'])
    expect(one('account-usage-band-free')?.querySelector('[data-testid="account-usage-band-note"]')?.textContent).toBe('free to start on, A to Z')
    expect(configSave).toHaveBeenLastCalledWith('settings', expect.objectContaining({ accountUsageSort: 'name' }))
  })

  it('a saved sort is read back when the page opens', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountUsageSort: 'weekly' }, isLoaded: true })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 10, 90)); latest().emit(usage('b', 60, 20)); latest().done()
    await flush()
    expect(one('account-usage-sort-weekly')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(configSave).not.toHaveBeenCalled()
  })
})

// Usage track MP3 review (D5): with Claude Code switched off the page reads
// nothing of it: not the credential state (authInfo reads every account's
// credential file), not the usage stream. It shows the one D5 line; turning
// Claude Code back on loads the page as before.
describe('AccountUsagePanel with Claude Code off (D5)', () => {
  it('calls neither authInfo nor the usage stream, and shows only the D5 line', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false }, isLoaded: true })
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(authInfo).not.toHaveBeenCalled()
    expect(fetchAllStream).not.toHaveBeenCalled()
    expect(lastKnown).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Claude Code is off. Turn it on in Settings, Accounts to see its accounts.')
    expect(skeletons()).toHaveLength(0)
    expect(cards()).toHaveLength(0)
    expect(container.textContent).not.toContain('a@x.com')
    expect(container.textContent).not.toMatch(/countdown/i)
    // No re-read while off either.
    await reread()
    expect(authInfo).not.toHaveBeenCalled()
    expect(fetchAllStream).not.toHaveBeenCalled()
  })

  it('a page opened again while Claude Code is off shows nothing of it from the last opening', async () => {
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 10)); latest().done(); await flush()
    act(() => root.unmount())
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false }, isLoaded: true })
    root = createRoot(container)
    await mount()
    expect(cards()).toHaveLength(0)
    expect(container.textContent).not.toContain('a@x.com')
  })

  // Usage track MP4: with Codex not on, nothing of Codex is asked for and
  // there is no provider filter (row 14).
  it('with Codex not on, nothing of Codex is asked for and there is no provider filter', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(usageStream).not.toHaveBeenCalled()
    expect(one('account-usage-provider')).toBeNull()
    expect(one('account-usage-sort')).not.toBeNull()
    latest().done()
  })

  it('loads as before once Claude Code is turned back on', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false }, isLoaded: true })
    list.mockResolvedValue([profile('a')])
    await mount()
    await act(async () => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true }, isLoaded: true }) })
    await flush()
    expect(authInfo).toHaveBeenCalled()
    expect(fetchAllStream).toHaveBeenCalled()
    latest().emit(usage('a', 12))
    await flush()
    expect(container.textContent).toContain('12% used')
  })
})

// Usage track MP4, as one grid (aicc_planning#445): both providers' cards
// share the grid; the provider filter replaces the per-provider sections.
const cxAccount = (id: string, over: Partial<AccountView> = {}): AccountView => ({
  id, providerId: 'codex', identityId: `identity-${id}`, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
})
const snapshotOf = (accounts: AccountView[]): AccountsSnapshot => ({
  revision: 1, registry: { mode: 'ready' } as AccountsSnapshot['registry'],
  providers: [{ providerId: 'claude', displayName: 'Claude Code' }, { providerId: 'codex', displayName: 'Codex' }] as AccountsSnapshot['providers'],
  identities: accounts.map((a) => ({ id: a.identityId, friendlyName: `Name ${a.id}`, colourKey: 'plum' })),
  groups: [], accounts, pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
})
const cxView = (accountId: string, percent: number): ProviderAccountUsageView => ({
  accountId, providerId: 'codex', status: 'ok', source: 'live', readingAt: Date.now(),
  buckets: [{ key: 'codex/300:', label: '5h', group: 'session', percent, resetsAt: '', severity: 'normal' }],
})
const foot = () => one('account-usage-foot')?.textContent ?? ''
const latestCx = (): ProviderStreamCtl => providerStreams[providerStreams.length - 1]
const filterButtons = () => Array.from(one('account-usage-provider')?.querySelectorAll('button') ?? []).map((b) => b.textContent)

describe('AccountUsagePanel with both providers (usage track MP4, as one grid)', () => {
  const modes = (o: { claude: boolean; withCodex: boolean }, accounts: AccountView[], extra: Record<string, unknown> = {}) => {
    // The switches as Settings saves them (an answer, either way).
    const saved = { ...choiceSettings(o.withCodex ? 'both' : 'claude'), claudeEnabled: o.claude }
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...saved, codexAnswered: true, ...extra }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: snapshotOf(accounts), loaded: true })
  }

  // Usage track MP8: a closed Codex account may be read afresh while the page
  // streams; the page closing stops that stream in main, and the read with it.
  it('the page closing stops its Codex stream in main (the fresh read under way with it), and only then', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    expect(usageStream).toHaveBeenCalledTimes(1)
    expect(usageStreamStop).not.toHaveBeenCalled()
    act(() => root.unmount())
    expect(usageStreamStop).toHaveBeenCalledTimes(1)
    expect(usageStreamStop).toHaveBeenCalledWith('codex')
    root = createRoot(container)
  })

  it('Claude-only: no filter, the foot says allowances only and how sign-ins renew', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('x')])
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('account-usage-provider')).toBeNull()
    expect(usageStream).not.toHaveBeenCalled()
    expect(foot()).toContain('Allowances only. Token use and estimated cost are in Tokenomics.')
    expect(foot()).toContain(RENEWAL_LINE)
    latest().done()
  })

  it('Codex-only: the D5 line, then the Codex cards; nothing of Claude Code is read', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w'), cxAccount('r')])
    await mount()
    expect(list).not.toHaveBeenCalled()
    expect(authInfo).not.toHaveBeenCalled()
    expect(fetchAllStream).not.toHaveBeenCalled()
    // #509: opening the page shows what main holds; it asks for no read.
    expect(usageStream).toHaveBeenCalledWith('codex', expect.any(Function))
    expect(usageStream.mock.calls.map((c) => c[2])).toEqual([undefined])
    expect(container.textContent).toContain('Claude Code is off. Turn it on in Settings, Accounts to see its accounts.')
    expect(one('account-usage-provider')).toBeNull()
    expect(one('pf-context')?.textContent).toBe('2 accounts')
    // Every card at once, animating until each view streams in.
    expect(order()).toEqual(['codex:w', 'codex:r'])
    expect(loading()).toHaveLength(2)
    latestCx().emit(cxView('w', 18))
    await flush()
    expect(loading()).toHaveLength(1)
    expect(container.textContent).toContain('Name w')
    expect(container.textContent).toContain('18% used')
    latestCx().emit(cxView('r', 6))
    latestCx().done({ ok: true, provider: 'on', accounts: 2 })
    await flush()
    expect(loading()).toHaveLength(0)
    expect(foot()).toContain('Allowances only.')
    expect(foot()).not.toContain(RENEWAL_LINE)
    // The D5 line comes first.
    const text = container.textContent ?? ''
    expect(text.indexOf('Claude Code is off')).toBeLessThan(text.indexOf('Name w'))
  })

  it('both: one grid, Claude Code\'s cards first in the list\'s order, and the filter offers each provider', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(order()).toEqual(['claude:a', 'claude:b', 'codex:w'])
    expect(filterButtons()).toEqual(['All', 'Claude Code', 'Codex'])
    expect(one('account-usage-provider-all')?.getAttribute('aria-pressed')).toBe('true')
    latest().emit(usage('a', 30)); latest().emit(usage('b', 40)); latest().done()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    expect(container.textContent).toContain('a@x.com')
    expect(container.textContent).toContain('18% used')
    // Settled: Codex w has an open session (a live view), so it leads, In use;
    // then the free accounts across providers, least used first.
    expect(order()).toEqual(['codex:w', 'claude:a', 'claude:b'])
    expect(bandIds()).toEqual(['account-usage-band-in-use', 'account-usage-band-free'])
    expect(cards()[0].querySelector('[data-testid="provider-mark-codex"]')).not.toBeNull()
  })

  it('the filter shows one provider\'s cards, is saved, and is read back when the page opens', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 30)); latest().done(); latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    await click(one('account-usage-provider-codex'))
    await flush()
    expect(order()).toEqual(['codex:w'])
    expect(one('pf-context')?.textContent).toBe('1 account')
    expect(useSettingsStore.getState().settings.accountUsageProvider).toBe('codex')
    expect(configSave).toHaveBeenCalledWith('settings', expect.objectContaining({ accountUsageProvider: 'codex' }))

    // Opened again: still Codex only.
    act(() => root.unmount())
    root = createRoot(container)
    await mount()
    expect(one('account-usage-provider-codex')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['codex:w'])

    await click(one('account-usage-provider-all'))
    await flush()
    expect(order()).toEqual(['codex:w', 'claude:a'])
  })

  it('a saved filter for a provider switched off shows every card and no filter, and is kept for when it is back', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('w')], { accountUsageProvider: 'codex' })
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('account-usage-provider')).toBeNull()
    expect(order()).toEqual(['claude:a'])
    expect(useSettingsStore.getState().settings.accountUsageProvider).toBe('codex')
    latest().done()
  })

  // #509: the page never starts a Codex read; the background check in main
  // reads idle accounts. A card has no "Read usage again".
  it('a Codex stream that fails leaves its cards unavailable, with no "Read usage again" to start a read', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    latestCx().reject(new Error('stream died'))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(all('account-usage-unavailable')).toHaveLength(1)
    expect(cards()[0].querySelector('[data-testid="account-usage-menu"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="account-usage-menu-read-again"]')).toBeNull()
    expect(container.textContent).not.toContain('Read usage again')
    expect(usageOne).not.toHaveBeenCalled()
  })

  it('ignores a late Codex view from a stream a window-focus reload superseded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    const old = latestCx()
    vi.setSystemTime(Date.now() + FOCUS_REFRESH_MS + 1)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await flush()
    expect(providerStreams.length).toBe(2)
    old.emit(cxView('w', 99))
    await flush()
    expect(container.textContent).not.toContain('99% used')
    expect(loading()).toHaveLength(1)
    latestCx().emit(cxView('w', 7)); latestCx().done()
    await flush()
    expect(container.textContent).toContain('7% used')
  })

  it('a Codex that main answers is off has no cards', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    expect(cards()).toHaveLength(1)
    latestCx().done({ ok: true, provider: 'off', accounts: 0 })
    await flush()
    expect(cards()).toHaveLength(0)
    expect(loading()).toHaveLength(0)
  })

  it('a parked Codex account shows as parked at once, never as loading', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('p', { lifecycle: 'inactive' })])
    await mount()
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toMatch(/Parked/)
    latestCx().done()
  })

  // MP4 review F1: each provider loads on its own.
  it('switching Codex on or off re-streams Codex alone; Claude Code is not asked again, nor Codex by Claude Code\'s switch', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(usageStream).not.toHaveBeenCalled()
    await act(async () => { modes({ claude: true, withCodex: true }, [cxAccount('w')]) })
    await flush()
    expect(usageStream).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(authInfo).toHaveBeenCalledTimes(1)
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    await act(async () => { modes({ claude: false, withCodex: true }, [cxAccount('w')]) })
    await flush()
    expect(usageStream).toHaveBeenCalledTimes(1)
    latest().done(); latestCx().done()
  })

  // #509: the page has no Refresh for either provider.
  it('there is no Refresh with both providers either', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('account-usage-refresh')).toBeNull()
    expect(Array.from(container.querySelectorAll('button')).map((b) => b.textContent)).not.toContain('Refresh')
    latest().done(); latestCx().done()
  })

  // MP4 review F2: a registry change reads the account it touched.
  it('an account added to the registry after the stream reads that account alone', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    usageOne.mockResolvedValueOnce({ ok: true, usage: cxView('n', 33) })
    // A parked account added too reads nothing.
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w'), cxAccount('n'), cxAccount('q', { lifecycle: 'inactive' })]), loaded: true }) })
    await flush()
    expect(usageOne.mock.calls.map((c) => c[0])).toEqual(['n'])
    expect(container.textContent).toContain('33% used')
    expect(usageStream).toHaveBeenCalledTimes(1)
  })

  it('a registry change while the stream runs waits for it to end (no second read beside it)', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    usageOne.mockResolvedValueOnce({ ok: true, usage: cxView('n', 33) })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w'), cxAccount('n')]), loaded: true }) })
    await flush()
    expect(usageOne).not.toHaveBeenCalled()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    expect(usageOne.mock.calls.map((c) => c[0])).toEqual(['n'])
    expect(container.textContent).toContain('33% used')
  })

  it('an account signed back in reads again', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w', { lastKnownAuthState: 'signed-out' })])
    await mount()
    latestCx().emit({ ...cxView('w', 10), status: 'not-signed-in', source: 'last-seen' }); latestCx().done()
    await flush()
    expect(container.textContent).toContain('Sign in again')
    usageOne.mockResolvedValueOnce({ ok: true, usage: cxView('w', 44) })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w', { lastKnownAuthState: 'signed-in' })]), loaded: true }) })
    await flush()
    // A registry change shows what is there; it asks for no read.
    expect(usageOne).toHaveBeenCalledWith('w')
    expect(usageOne.mock.calls.map((c) => c.length)).toEqual([1])
    expect(container.textContent).toContain('44% used')
    expect(container.textContent).not.toContain('Sign in again')
  })

  // MP6 review N1: a focus reloads Codex alone; Claude Code's closed accounts
  // call a rate-limited endpoint and keep their own cadence.
  it('coming back to the window reloads Codex quietly, at most once a minute, and never re-asks Claude Code', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 20)); latest().done()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(usageStream).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + FOCUS_REFRESH_MS + 1)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await flush()
    expect(usageStream).toHaveBeenCalledTimes(2)
    // Neither the opening nor the focus reload asks for a read (#509).
    expect(usageStream.mock.calls.map((c) => c[2])).toEqual([undefined, undefined])
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(authInfo).toHaveBeenCalledTimes(1)
    // Quiet: the figures stay, and do not animate, while the new stream runs.
    expect(container.textContent).toContain('20% used')
    expect(container.textContent).toContain('18% used')
    expect(loading()).toHaveLength(0)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(usageStream).toHaveBeenCalledTimes(2)
    latestCx().done()
  })

  // MP6 review N2: the registry copy arriving after the stream started is
  // not a change to read every account again for.
  it('a registry copy arriving while the stream runs reads nothing again', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...choiceSettings('codex'), codexAnswered: true }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: null, loaded: false })
    await mount()
    expect(usageStream).toHaveBeenCalledTimes(1)
    latestCx().emit(cxView('w', 18)); latestCx().emit(cxView('r', 6))
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w'), cxAccount('r')]), loaded: true }) })
    latestCx().done()
    await flush()
    expect(usageOne).not.toHaveBeenCalled()
    expect(container.textContent).toContain('18% used')
    expect(container.textContent).toContain('6% used')
  })

  // MP4 review F3: what a terminal card offers names its account.
  it('a card\'s menu says whose it is', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().reject(new Error('stream died'))
    latestCx().reject(new Error('stream died'))
    await flush()
    expect(Array.from(all('account-usage-unavailable')).map((u) => u.closest('[data-account-key]')?.querySelector('[data-testid="account-usage-name"]')?.textContent)).toEqual(['a@x.com', 'Name w'])
    // A Codex card has no menu since #509 (it had only "Read usage again").
    expect(Array.from(all('account-usage-menu')).map((m) => m.getAttribute('aria-label'))).toEqual(['More actions for a@x.com'])
  })

  // MP4 review F4.
  it('a failed Claude Code list: the error in its place, Codex still drawn', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockRejectedValue(new Error('profiles read failed'))
    await mount()
    expect(container.textContent).toMatch(/Couldn.t load account usage/)
    expect(order()).toEqual(['codex:w'])
    latestCx().done()
  })

  // MP4 review F6.
  it('the foot\'s Tokenomics link opens Tokenomics', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    const onOpenTokenomics = vi.fn()
    await act(async () => { root.render(<AccountUsagePanel onClose={() => {}} onReauthNavigate={() => {}} onOpenTokenomics={onOpenTokenomics} />) })
    await flush()
    const link = Array.from(container.querySelectorAll('[data-testid="account-usage-foot"] button')).find((b) => b.textContent === 'Tokenomics') as HTMLElement
    await click(link)
    expect(onOpenTokenomics).toHaveBeenCalledTimes(1)
    latest().done(); latestCx().done()
  })

  it('a Codex account whose realm cannot be used says its usage could not be loaded', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    latestCx().emit({ accountId: 'w', providerId: 'codex', status: 'error', buckets: [] })
    latestCx().done()
    await flush()
    expect(all('account-usage-unavailable')).toHaveLength(1)
  })

  // #509: a window whose reset passes while the page is open reads 0% used.
  it('a window that resets while the page is open turns to 0% used, with the time it reset', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    const soon = new Date(Date.now() + 60_000).toISOString()
    latestCx().emit({ ...cxView('w', 18), buckets: [{ key: 'codex/300:', label: '5h', group: 'session', percent: 18, resetsAt: soon, severity: 'normal' }] })
    latestCx().done()
    await flush()
    expect(container.textContent).toContain('18% used')
    await act(async () => { vi.advanceTimersByTime(61_000) })
    expect(container.textContent).not.toContain('18% used')
    expect(one('account-usage-used')?.textContent).toBe('0% used')
    expect(one('account-usage-reset')?.textContent).toMatch(/^reset /)
    expect(container.textContent).not.toMatch(/no reading since/)
  })
})

// [host] P4.11 (owner queue, PR 3 gate 6 observation 2, pre-existing): an open
// page's "Updated <age>" ages while the page stays open, on Claude's cards and
// Codex's alike. The age was read once per render, and the page re-rendered
// only on new data or at the next reset, so it kept "Updated just now".
describe('AccountUsagePanel: the age line ages while the page stays open (P4.11)', () => {
  it('[host] a Claude card: "Updated just now", then "Updated 2 min ago" two minutes on, with no new data', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 41))
    latest().done()
    await flush()
    expect(container.textContent).toContain('Updated just now')
    await act(async () => { vi.advanceTimersByTime(2 * 60_000 + 1_000) })
    expect(container.textContent).toContain('Updated 2 min ago')
    expect(container.textContent).not.toContain('Updated just now')
    // The opening's stream, and one quiet re-read of main's figures (still
    // running here, so no other starts beside it).
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
  })

  // #509: an idle card waiting out a rate limit counts down every second.
  it('[host] a rate limit countdown ticks every second while it shows', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit({ ...usage('a', 41), rateLimitedUntil: Date.now() + 4 * 60_000 + 32_000 })
    latest().done()
    await flush()
    const line = () => one('account-usage-rate-limited')?.textContent ?? ''
    expect(line()).toMatch(/next check in 4:32$/)
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(line()).toMatch(/next check in 4:31$/)
    await act(async () => { vi.advanceTimersByTime(3_000) })
    expect(line()).toMatch(/next check in 4:28$/)
    expect(container.textContent).toContain('41% used')
  })

  it('[host] a Codex card: the same', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...choiceSettings('codex'), codexAnswered: true }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w')]), loaded: true })
    await mount()
    latestCx().emit(cxView('w', 18))
    latestCx().done({ ok: true, provider: 'on', accounts: 1 })
    await flush()
    expect(container.textContent).toContain('Updated just now')
    await act(async () => { vi.advanceTimersByTime(2 * 60_000 + 1_000) })
    expect(container.textContent).toContain('Updated 2 min ago')
    expect(usageStream).toHaveBeenCalledTimes(1)
  })
})
