// @vitest-environment jsdom
//
// The Accounts page's data (nubbymong/aicc_planning#499), ported from
// account-usage-panel-streaming.test.tsx: the loading half of the Account
// usage page lives on as useAccountsPageData, behaviour unchanged, and these
// mount the real route (AccountsRoute: the hook, the actions, the page) with
// the streaming IPC mocked. Every line is drawn at once from the account list
// (and the last readings the page saw), its meters animate until its fresh
// reading lands, and the lines are placed in their groups only once every
// reading has settled (#445). #509: there is no Refresh; the stream is main's
// held figures (never a request to Anthropic), taken again quietly every
// HELD_REREAD_MS while the page is on screen, one re-read at a time. #507:
// every meter reads what is USED; #510: the groups are In use, Not in use and
// Not usable now. Added for the page: each profile's claude.ai session and
// sign-in flow are read once (accountWeb.webStatus, a local read).
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountUsage } from '../../../src/shared/usage-types'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { AccountsSnapshot, AccountView, ProviderAccountUsageView, ProviderUsageStreamResult } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { reauth, addProfile } = vi.hoisted(() => ({ reauth: vi.fn(), addProfile: vi.fn(async () => {}) }))
vi.mock('../../../src/renderer/hooks/useReauthAccount', () => ({ useReauthAccount: () => reauth }))
vi.mock('../../../src/renderer/hooks/useAddAccount', () => ({ useAddAccount: () => addProfile }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => {} }))
vi.mock('../../../src/renderer/components/PageFrame', () => ({
  default: ({ children, actions, context }: { children: React.ReactNode; actions?: React.ReactNode; context?: React.ReactNode }) =>
    <div data-testid="page-frame"><div data-testid="pf-context">{context}</div><div data-testid="pf-actions">{actions}</div>{children}</div>,
}))

const list = vi.fn<() => Promise<AccountProfile[]>>()
const authInfo = vi.fn(async (_opts?: { quiet?: boolean }) => [] as unknown[])
/** Every stream call's controller, in order: emit a result, finish, or reject.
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
/** Each profile's claude.ai session and saved sign-in flow (a local read). */
const webStatus = vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, web: null }))
/** A claude.ai sign-in's live state, read while one runs (lane 1.2). */
const signInState = vi.fn(async (): Promise<unknown> => ({ ok: true, state: { phase: 'idle' } }))
/** Main's word that a session's browser pane signed an account in (#439). */
let paneState: ((st: { profileId: string; authed: boolean }) => void) | null = null
const onPaneState = vi.fn((cb: (st: { profileId: string; authed: boolean }) => void) => { paneState = cb; return () => { paneState = null } })
/** The saved settings (the sort and filter are kept there, per viewer). */
const configSave = vi.fn(async (_key: string, _data: unknown) => true)

Object.defineProperty(window, 'electronAPI', {
  writable: true, configurable: true,
  value: {
    accountProfiles: { list, authInfo },
    accountUsage: { fetchAllStream, fetchOne, lastKnown },
    accountWeb: { webStatus, signInState, onPaneState },
    providerAccounts: { usageStream, usageOne, usageStreamStop },
    config: { save: configSave },
  },
})

const { AccountsRoute } = await import('../../../src/renderer/components/accounts/AccountsRoute')
const { FOCUS_REFRESH_MS, SETTLE_CAP_MS, HELD_REREAD_MS, LOAD_ERROR_LINE, WEB_SIGN_IN_POLL_MS, forgetAccountsPageData, useAccountsPageData } = await import('../../../src/renderer/components/accounts/useAccountsPageData')
const { useCodexWebStore } = await import('../../../src/renderer/stores/codexWebStore')
const { resetAccountsPageMemory, ACCOUNTS_RENEWAL_LINE } = await import('../../../src/renderer/components/accounts/AccountsPage')
const { CLAUDE_OFF_USAGE_LINE } = await import('../../../src/renderer/components/accounts/usage-parts')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { noBreakHyphens } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { choiceSettings } = await import('../../../src/renderer/onboarding/provider-choice')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')

const profile = (id: string, over: Partial<AccountProfile> = {}): AccountProfile => ({ id, name: id, accountEmail: `${id}@example.com`, createdAt: 0, ...over })
/** A reading: `percent` of the 5h window USED (the line shows it as used, #507). */
const usage = (profileId: string, percent: number, weekly?: number): AccountUsage => ({
  profileId, email: `${profileId}@example.com`, name: profileId, isPrimary: false, active: true,
  status: 'ok',
  buckets: [
    { key: 'session:', label: '5h', group: 'session', percent, resetsAt: '', severity: 'normal' },
    ...(typeof weekly === 'number' ? [{ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: weekly, resetsAt: '', severity: 'normal' }] : []),
  ],
  fetchedAt: Date.now(),
})

let container: HTMLDivElement
let root: Root
const all = (testId: string, r: ParentNode = container) => Array.from(r.querySelectorAll(`[data-testid="${testId}"]`)) as HTMLElement[]
const one = (testId: string, r: ParentNode = container) => r.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
/** The two placeholder lines drawn while the account list itself resolves. */
const skeletons = () => all('accounts-pending-row')
const rows = () => all('accounts-row')
/** The lines whose meters still animate (no reading yet, still streaming). */
const loading = () => all('accounts-meters-pending').filter((m) => m.closest('[data-testid="accounts-row"]'))
const rowOf = (key: string) => rows().find((r) => r.dataset.accountKey === key)!
/** The lines' keys in the order the page draws them. */
const order = () => rows().map((r) => r.dataset.accountKey)
const bandIds = () => Array.from(container.querySelectorAll('section[data-testid^="accounts-band-"]')).map((b) => b.getAttribute('data-testid'))
const bandKeys = (id: string) => Array.from(one(`accounts-band-${id}`)?.querySelectorAll('[data-testid="accounts-row"]') ?? []).map((r) => (r as HTMLElement).dataset.accountKey)
const summary = () => one('accounts-summary')?.textContent ?? null
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }
/** The page's quiet re-read of main's figures comes round (fake setInterval). */
const reread = async () => { await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS) }); await flush() }
/** Picks a line's menu item (the menu is portalled onto document.body). */
async function pickMenu(row: Element, key: string) {
  await click(row.querySelector('[data-testid="accounts-menu"]'))
  await click(document.body.querySelector(`[data-testid="accounts-menu-${key}"]`))
}

beforeEach(() => {
  list.mockReset(); authInfo.mockReset(); fetchAllStream.mockClear(); fetchOne.mockReset(); streams.length = 0
  usageStream.mockClear(); usageOne.mockClear(); usageStreamStop.mockClear(); providerStreams.length = 0
  configSave.mockClear(); reauth.mockClear(); lastKnown.mockReset(); webStatus.mockClear(); signInState.mockClear(); onPaneState.mockClear(); paneState = null
  authInfo.mockResolvedValue([]); fetchOne.mockResolvedValue(null); lastKnown.mockResolvedValue([])
  forgetAccountsPageData()
  resetAccountsPageMemory()
  useAccountProfilesStore.setState({ profiles: [] } as never)
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  vi.useRealTimers()
})

interface Nav { onClose?: () => void; onNavigateToSessions?: () => void; onOpenTokenomics?: () => void }
const route = (n: Nav = {}) => <AccountsRoute onClose={n.onClose ?? (() => {})} onNavigateToSessions={n.onNavigateToSessions ?? (() => {})} onOpenTokenomics={n.onOpenTokenomics ?? (() => {})} />
async function mount(n: Nav = {}) {
  await act(async () => { root.render(route(n)) })
  await flush()
}

describe('the Accounts page: every line at once, meters animating until each reading lands', () => {
  it('draws a line per account before any usage lands, then fills each in place as it streams in', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()

    // Before any result: every line, named, each with animating meters.
    expect(rows()).toHaveLength(3)
    expect(loading()).toHaveLength(3)
    expect(container.textContent).toContain('a@example.com')
    expect(container.textContent).toContain('c@example.com')
    expect(one('pf-context')?.textContent).toBe('3 accounts')

    // Stream the first account: its meters fill, the other two keep animating.
    latest().emit(usage('a', 41))
    await flush()
    expect(loading()).toHaveLength(2)
    expect(container.textContent).toContain('41% used')

    latest().emit(usage('b', 12)); latest().emit(usage('c', 7))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('12% used')
    expect(container.textContent).toContain('7% used')
    latest().done()
  })

  it('draws placeholder lines while the account list itself is still resolving', async () => {
    let resolveList!: (p: AccountProfile[]) => void
    list.mockReturnValue(new Promise<AccountProfile[]>((r) => { resolveList = r }))
    await act(async () => { root.render(route()) })
    expect(skeletons()).toHaveLength(2)
    expect(one('accounts-empty')).toBeNull()
    resolveList([profile('a')])
    await flush()
    expect(skeletons()).toHaveLength(0)
    expect(rows()).toHaveLength(1)
    expect(loading()).toHaveLength(1)
    // A single account is open by itself, though the list came after the
    // first drawing; once the user closes it, it stays closed.
    expect(rows()[0].dataset.open).toBe('true')
    await click(one('accounts-row-toggle'))
    expect(rows()[0].dataset.open).toBeUndefined()
    latest().done()
  })

  it('says "No accounts yet" only once the list resolves empty', async () => {
    list.mockResolvedValue([])
    await mount()
    latest().done(); await flush()
    expect(one('accounts-empty')?.textContent).toContain('No accounts yet')
    expect(skeletons()).toHaveLength(0)
  })

  it('a parked account is drawn as parked at once, never as loading', async () => {
    list.mockResolvedValue([profile('a'), profile('p', { active: false })])
    await mount()
    expect(rows().map((r) => r.dataset.state)).toEqual(['pending', 'parked'])
    expect(loading()).toHaveLength(1)
    latest().done()
  })

  it('opening the page asks main for its figures, never for a read: authInfo is not quiet the first time, and each profile\'s web session is read once', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(authInfo.mock.calls).toEqual([[]])
    expect(webStatus.mock.calls.map((c) => c[0]).sort()).toEqual(['a', 'b'])
    expect(fetchOne).not.toHaveBeenCalled()
    latest().done()
  })

  // #509: no Refresh. The page takes main's figures again by itself, quietly:
  // the line keeps its figure, unanimated, until the new one lands.
  it('there is no Refresh; main\'s figures are taken again quietly every HELD_REREAD_MS', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 20)); latest().done(); await flush()
    expect(container.textContent).toContain('20% used')
    expect(Array.from(container.querySelectorAll('button')).map((b) => b.textContent)).not.toContain('Refresh')

    await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS - 1) })
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    await reread()
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('20% used')
    latest().emit(usage('a', 55)); await flush()
    expect(container.textContent).toContain('55% used')
    latest().done()
  })

  it('re-reads only while on screen: none behind another tab, one as soon as it is shown again; each re-read asks quietly', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    const show = async (shown: boolean) => {
      await act(async () => { root.render(<TabOnScreen shown={shown}>{route()}</TabOnScreen>) })
      await flush()
    }
    await show(true)
    latest().emit(usage('a', 20)); latest().done(); await flush()
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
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
    const first = latest()
    await reread(); await reread()
    expect(streams.length).toBe(1)
    first.emit(usage('a', 7)); first.done(); await flush()
    expect(container.textContent).toContain('7% used')
    await reread()
    expect(streams.length).toBe(2)
    latest().done()
  })

  it('a rejected account list says so with Try again, never "No accounts yet" or an endless animation; Try again reads the list again', async () => {
    list.mockRejectedValue(new Error('profiles read failed'))
    await mount()
    expect(one('accounts-load-error')?.textContent).toContain(`Could not load your accounts. ${LOAD_ERROR_LINE}`)
    expect(one('accounts-empty')).toBeNull()
    expect(skeletons()).toHaveLength(0)
    expect(loading()).toHaveLength(0)
    list.mockResolvedValue([profile('a')])
    await click(one('accounts-load-error')!.querySelector('button'))
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(one('accounts-load-error')).toBeNull()
    expect(rows()).toHaveLength(1)
    latest().done()
  })

  it('a stream that fails mid-way turns the unread lines terminal, and the next re-read fills them', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 33))
    await flush()
    expect(loading()).toHaveLength(1)

    latest().reject(new Error('stream died'))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('33% used')
    expect(all('accounts-unavailable')).toHaveLength(1)
    // #509: a Claude Code line has nothing to read again; the page does it.
    await click(rowOf('claude:b').querySelector('[data-testid="accounts-menu"]'))
    expect(document.body.querySelector('[data-testid="accounts-menu-read-again"]')).toBeNull()
    await click(rowOf('claude:b').querySelector('[data-testid="accounts-menu"]'))

    await reread()
    latest().emit(usage('b', 44)); latest().done(); await flush()
    expect(fetchOne).not.toHaveBeenCalled()
    expect(container.textContent).toContain('44% used')
    expect(all('accounts-unavailable')).toHaveLength(0)
  })

  it('the line menu: "Sign in again now" opens the sign-in for that account and goes to the sessions', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    const onNavigateToSessions = vi.fn()
    await mount({ onNavigateToSessions })
    latest().emit(usage('a', 20)); latest().emit(usage('b', 30)); latest().done(); await flush()
    await pickMenu(rowOf('claude:a'), 'sign-in-now')
    expect(reauth).toHaveBeenCalledWith({ id: 'a', name: 'a' }, expect.any(Function))
    expect(onNavigateToSessions).toHaveBeenCalledTimes(1)
  })

  // nubbymong/aicc_planning#444 review P4-1: the sign-in tab is told why, so
  // its banner says which account to choose (not the duplicate's own).
  it('a duplicate line\'s sign-in opens the sign-in with its reason, naming the other line', async () => {
    list.mockResolvedValue([profile('a'), profile('b', { name: 'Work' })])
    await mount()
    const dup = { kind: 'duplicate' as const, account: 'shared@example.com', profileIds: ['b'] }
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'duplicate account', signInProblem: dup })
    latest().emit(usage('b', 30)); latest().done(); await flush()
    const a = rowOf('claude:a')
    expect(one('accounts-sign-in-cell', a)?.textContent).toContain('Same as Work')
    await click(one('accounts-signin-action', a)!.querySelector('button'))
    expect(reauth).toHaveBeenCalledWith({ id: 'a', name: 'a' }, expect.any(Function), dup)
  })

  it('after a sign-in again, that line takes main\'s figure for its account alone', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 20)); latest().emit(usage('b', 30)); latest().done(); await flush()
    await pickMenu(rowOf('claude:b'), 'sign-in-now')
    const signedIn = reauth.mock.calls[0][1] as () => void
    fetchOne.mockResolvedValueOnce(usage('b', 5))
    await act(async () => { signedIn() })
    await flush()
    expect(fetchOne.mock.calls).toEqual([['b']])
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('5% used')
  })

  it('opening the page again draws every line from the last readings at once, in their last places', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 10)); latest().done(); await flush()
    expect(order()).toEqual(['claude:b', 'claude:a'])
    act(() => root.unmount())

    let resolveList!: (p: AccountProfile[]) => void
    list.mockReturnValue(new Promise<AccountProfile[]>((r) => { resolveList = r }))
    root = createRoot(container)
    await act(async () => { root.render(route()) })
    expect(skeletons()).toHaveLength(0)
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(container.textContent).toContain('10% used')
    expect(container.textContent).toContain('80% used')
    // The fresh readings come in behind them: a line keeps its last figure
    // (and says how old it is) rather than animate over it.
    resolveList([profile('a'), profile('b')])
    await flush()
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('80% used')
    latest().done()
  })
})

describe('the first opening draws each line from its last known reading (aicc_planning#445)', () => {
  const old = (profileId: string, percent: number, ageMs: number): AccountUsage => ({ ...usage(profileId, percent), stale: true, fetchedAt: Date.now() - ageMs })

  it('a line with a last known figure shows it at once, with its age, until the fresh one lands; a line without one animates', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 3 * 3_600_000)])
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(lastKnown).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('30% used')
    expect(loading().map((m) => m.closest<HTMLElement>('[data-testid="accounts-row"]')!.dataset.accountKey)).toEqual(['claude:b'])
    await click(one('accounts-row-toggle', rowOf('claude:a')))
    expect(one('accounts-open', rowOf('claude:a'))?.textContent).toContain('Updated 3 h ago')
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

  // F9 (R11): a reading that is ok but carries no figures is not a reading
  // to date the line by.
  it('an ok reading with no figures leaves the line\'s last reading as it was', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 6 * 86_400_000)])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit({ ...usage('a', 0), buckets: [] }); await flush()
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'session expired' }); latest().done(); await flush()
    expect(rows()[0].dataset.state).toBe('sign-in')
    expect(container.textContent).toContain('Last reading 6 days ago')
  })

  it('a line that must sign in again says when it was last read, from the last known figure', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 6 * 86_400_000)])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'session expired' }); latest().done(); await flush()
    expect(rows()[0].dataset.state).toBe('sign-in')
    expect(container.textContent).toContain('Last reading 6 days ago')
  })

  it('a main process with no last readings (an older one) draws the lines as before', async () => {
    lastKnown.mockRejectedValue(new Error('no handler'))
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(rows()).toHaveLength(1)
    expect(loading()).toHaveLength(1)
    latest().emit(usage('a', 10)); latest().done(); await flush()
    expect(container.textContent).toContain('10% used')
  })
})

describe('settle, then place (aicc_planning#445, #510)', () => {
  it('nothing moves while the readings arrive; once they settle the lines are placed in their groups', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 50)); latest().emit(usage('c', 10))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual([])
    expect(summary()).toBe('Reading each account’s usage…')

    latest().done(); await flush()
    expect(order()).toEqual(['claude:c', 'claude:b', 'claude:a'])
    expect(bandIds()).toEqual(['accounts-band-free'])
    expect(one('accounts-band-count', one('accounts-band-free')!)?.textContent).toBe('3 · free to start on, most room first')
    expect(summary()).toBe('Most room now: c, 10% of 5h used.')
  })

  // #509: a quiet re-read does not unsettle the page: no "Reading" line, and
  // a line whose figure moved takes its place at once.
  it('a re-read places a line whose figure moved at once, saying nothing of reading', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 50)); latest().emit(usage('c', 10)); latest().done()
    await flush()
    expect(order()).toEqual(['claude:c', 'claude:b', 'claude:a'])

    await reread()
    expect(summary()).toBe('Most room now: c, 10% of 5h used.')
    latest().emit(usage('a', 0)); latest().emit(usage('b', 60)); latest().emit(usage('c', 100))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual(['accounts-band-free', 'accounts-band-not'])
    expect(rowOf('claude:c').dataset.state).toBe('out')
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
    expect(bandIds()).toEqual(['accounts-band-in-use', 'accounts-band-free', 'accounts-band-not'])
    expect(bandKeys('in-use')).toEqual(['claude:live', 'claude:liveOut'])
    expect(bandKeys('free')).toEqual(['claude:ok', 'claude:low'])
    expect(bandKeys('not')).toEqual(['claude:out', 'claude:gone', 'claude:parked'])
    expect(all('accounts-band-title').map((t) => t.textContent)).toEqual(['In use', 'Not in use', 'Not usable now'])
    expect(summary()).toBe('Most room now: ok, 10% of 5h used.')
  })
})

// Review F8: one stream that never ends must not hold back every line's
// place for ever.
describe('a stream that never ends (aicc_planning#445, review F8)', () => {
  it('places by what arrived once nothing more has come for the cap, and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 10))
    await flush()
    await act(async () => { vi.advanceTimersByTime(SETTLE_CAP_MS - 1_000) })
    expect(order()).toEqual(['claude:a', 'claude:b'])
    expect(bandIds()).toEqual([])
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(bandIds()).toEqual(['accounts-band-free'])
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
    expect(one('accounts-sort-5h')?.getAttribute('aria-pressed')).toBe('true')

    await click(one('accounts-sort-weekly'))
    await flush()
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(one('accounts-sort-weekly')?.getAttribute('aria-pressed')).toBe('true')
    expect(useSettingsStore.getState().settings.accountUsageSort).toBe('weekly')
    expect(configSave).toHaveBeenCalledWith('settings', expect.objectContaining({ accountUsageSort: 'weekly' }))
    // The weekly meter is the medium-weight one now.
    expect(rows()[0].querySelector('[data-testid="accounts-window-label"].font-medium')?.textContent).toContain('Weekly')

    await click(one('accounts-sort-name'))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b'])
    expect(bandIds()).toEqual(['accounts-band-free'])
    expect(one('accounts-band-count', one('accounts-band-free')!)?.textContent).toBe('2 · free to start on, A to Z')
    expect(configSave).toHaveBeenLastCalledWith('settings', expect.objectContaining({ accountUsageSort: 'name' }))
  })

  it('a saved sort is read back when the page opens', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountUsageSort: 'weekly' }, isLoaded: true })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    latest().emit(usage('a', 10, 90)); latest().emit(usage('b', 60, 20)); latest().done()
    await flush()
    expect(one('accounts-sort-weekly')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['claude:b', 'claude:a'])
    expect(configSave).not.toHaveBeenCalled()
  })

  // Planning #518, the owner on 4 Dec 2026, once the Resets column counted
  // down from now: "Yes then you have a good numeric people can ordeer by if
  // they wish".
  const H = 3_600_000
  /** A reading whose 5h window resets `fiveIn` ms from now and its week
   *  `weekIn` (each half a minute less, so the minutes shown, rounded up, are
   *  the ones named). */
  const timed = (profileId: string, fiveIn: number, weekIn: number, five = 30, week = 30): AccountUsage => ({
    ...usage(profileId, five, week),
    buckets: [
      { key: 'session:', label: '5h', group: 'session', percent: five, resetsAt: new Date(Date.now() + fiveIn - 30_000).toISOString(), severity: 'normal' },
      { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: week, resetsAt: new Date(Date.now() + weekIn - 30_000).toISOString(), severity: 'normal' },
    ],
  })
  /** Each line's medium-weight reset, the one that set its place. */
  const boldResets = () => rows().map((r) => Array.from(r.querySelectorAll('[data-testid="accounts-reset"].font-medium')).map((x) => x.textContent))
  const three = () => {
    // a: the most room, its resets the latest; b: its week resets soonest; c: its 5h between.
    latest().emit(timed('a', 4 * H, 90 * H, 10, 10))
    latest().emit(timed('b', 3 * H, 1 * H, 60, 20))
    latest().emit(timed('c', 2 * H, 50 * H, 40, 20))
    latest().done()
  }

  it('Resets soonest: the menu names it; the soonest reset first, that reset in medium weight; saved', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    three()
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:c', 'claude:b'])
    expect(all('accounts-sort-5h', container).concat(all('accounts-sort-reset', container)).map((b) => b.textContent)).toEqual(['Room', 'Resets soonest'])
    // Under Room no reset is the medium one.
    expect(boldResets()).toEqual([[], [], []])

    await click(one('accounts-sort-reset'))
    await flush()
    expect(order()).toEqual(['claude:b', 'claude:c', 'claude:a'])
    expect(one('accounts-sort-reset')?.getAttribute('aria-pressed')).toBe('true')
    expect(useSettingsStore.getState().settings.accountUsageSort).toBe('reset')
    expect(configSave).toHaveBeenLastCalledWith('settings', expect.objectContaining({ accountUsageSort: 'reset' }))
    expect(one('accounts-band-count', one('accounts-band-free')!)?.textContent).toBe('3 · free to start on, soonest reset first')
    // b's week, c's 5h, a's 5h: one per line, in the line's primary colour.
    expect(boldResets()).toEqual([['in 1h'], ['in 2h'], ['in 4h']])
    for (const r of rows()) expect((r.querySelector('[data-testid="accounts-reset"].font-medium') as HTMLElement).style.color).toBe('var(--text-primary)')
    // The medium label, and the most room, keep Room's rule: the 5h window, and a.
    for (const r of rows()) expect(r.querySelector('[data-testid="accounts-window-label"].font-medium')?.textContent).toBe('5h')
    expect(summary()).toBe('Most room now: a, 10% of 5h and 10% of the week used.')
  })

  it('a saved Resets soonest is read back when the page opens', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountUsageSort: 'reset' }, isLoaded: true })
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    three()
    await flush()
    expect(one('accounts-sort-reset')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['claude:b', 'claude:c', 'claude:a'])
    expect(configSave).not.toHaveBeenCalled()
  })

  it('a saved sort the page does not know opens on Room', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountUsageSort: 'soonest' }, isLoaded: true })
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    three()
    await flush()
    expect(one('accounts-sort-5h')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['claude:a', 'claude:c', 'claude:b'])
  })

  it('the page clock ticking never moves a line: the order is by the reset times, not by the minutes shown', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date(2026, 11, 4, 9, 0, 0))
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountUsageSort: 'reset' }, isLoaded: true })
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    // Both reset within the same shown minute ("in 1h"); b's 40 s sooner, a first by name.
    latest().emit(timed('a', H + 20_000, 90 * H))
    latest().emit(timed('b', H - 20_000, 90 * H))
    latest().done()
    await flush()
    const resets = () => rows().map((r) => r.querySelector('[data-testid="accounts-reset"]')?.textContent)
    expect(resets()).toEqual(['in 1h', 'in 1h'])
    expect(order()).toEqual(['claude:b', 'claude:a'])
    const seen: string[][] = []
    for (let i = 0; i < 4; i++) {
      await act(async () => { vi.advanceTimersByTime(30_000) })
      await flush()
      seen.push(resets() as string[])
      expect(order(), `after ${(i + 1) * 30} s`).toEqual(['claude:b', 'claude:a'])
    }
    // The countdown did move on meanwhile, and the two lines' minutes parted.
    expect(seen).toEqual([['in 59m', 'in 1h'], ['in 59m', 'in 59m'], ['in 58m', 'in 59m'], ['in 58m', 'in 58m']])
  })
})

// Usage track MP3 review (D5): with Claude Code switched off the page reads
// nothing of it.
describe('the Accounts page with Claude Code off (D5)', () => {
  it('calls neither authInfo nor the usage stream nor the web session, and shows only the D5 line', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false }, isLoaded: true })
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(authInfo).not.toHaveBeenCalled()
    expect(fetchAllStream).not.toHaveBeenCalled()
    expect(lastKnown).not.toHaveBeenCalled()
    expect(webStatus).not.toHaveBeenCalled()
    expect(one('accounts-claude-off')?.textContent).toBe(CLAUDE_OFF_USAGE_LINE)
    expect(skeletons()).toHaveLength(0)
    expect(rows()).toHaveLength(0)
    expect(container.textContent).not.toContain('a@example.com')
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
    expect(rows()).toHaveLength(0)
    expect(container.textContent).not.toContain('a@example.com')
  })

  it('with Codex not on, nothing of Codex is asked for and there is no provider filter', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(usageStream).not.toHaveBeenCalled()
    expect(one('accounts-provider')).toBeNull()
    expect(one('accounts-sort')).not.toBeNull()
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

const cxAccount = (id: string, over: Partial<AccountView> = {}): AccountView => ({
  id, providerId: 'codex', identityId: `identity-${id}`, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
})
const snapshotOf = (accounts: AccountView[]): AccountsSnapshot => ({
  revision: 1, registry: { mode: 'ready' } as AccountsSnapshot['registry'],
  providers: [{ providerId: 'claude', displayName: 'Claude Code' }, { providerId: 'codex', displayName: 'Codex', managedAccounts: true, enabled: true, preference: 'on', status: { enabled: true, labelExperimental: false }, logout: { enabled: true, labelExperimental: false } }] as AccountsSnapshot['providers'],
  identities: accounts.map((a) => ({ id: a.identityId, friendlyName: `Name ${a.id}`, colourKey: 'plum' })),
  groups: [], accounts, pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
})
const cxView = (accountId: string, percent: number): ProviderAccountUsageView => ({
  accountId, providerId: 'codex', status: 'ok', source: 'live', readingAt: Date.now(),
  buckets: [{ key: 'codex/300:', label: '5h', group: 'session', percent, resetsAt: '', severity: 'normal' }],
})
const foot = () => one('accounts-foot')?.textContent ?? ''
const latestCx = (): ProviderStreamCtl => providerStreams[providerStreams.length - 1]
const filterButtons = () => Array.from(one('accounts-provider')?.querySelectorAll('button') ?? []).map((b) => b.textContent)

describe('the Accounts page with both providers (usage track MP4, one ledger)', () => {
  const modes = (o: { claude: boolean; withCodex: boolean }, accounts: AccountView[], extra: Record<string, unknown> = {}) => {
    const saved = { ...choiceSettings(o.withCodex ? 'both' : 'claude'), claudeEnabled: o.claude }
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...saved, codexAnswered: true, ...extra }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: snapshotOf(accounts), loaded: true })
  }

  // Usage track MP8: the page closing stops its Codex stream in main.
  // F9 (R3): the lines are placed once both streams have settled: Claude
  // Code's ending is not enough while the Codex stream still runs.
  it('settle waits for the Codex stream: nothing is placed until it ends', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 10)); latest().done(); await flush()
    expect(bandIds()).toEqual([])
    latestCx().emit(cxView('w', 20)); await flush()
    expect(bandIds()).toEqual([])
    latestCx().done({ ok: true, provider: 'on', accounts: 1 }); await flush()
    expect(bandIds()).not.toEqual([])
  })

  it('...or until nothing has come from it for SETTLE_CAP_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 10)); latest().done(); await flush()
    await act(async () => { vi.advanceTimersByTime(SETTLE_CAP_MS - 1_000) })
    expect(bandIds()).toEqual([])
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(bandIds()).toEqual(['accounts-band-free'])
  })

  it('the page closing stops its Codex stream in main, and only then', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    expect(usageStream).toHaveBeenCalledTimes(1)
    expect(usageStreamStop).not.toHaveBeenCalled()
    act(() => root.unmount())
    expect(usageStreamStop).toHaveBeenCalledTimes(1)
    expect(usageStreamStop).toHaveBeenCalledWith('codex')
    root = createRoot(container)
  })

  it('Claude-only: no filter, the foot says allowances only and how readings work', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('x')])
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('accounts-provider')).toBeNull()
    expect(usageStream).not.toHaveBeenCalled()
    expect(foot()).toContain('Allowances only. Token use and estimated cost are in Tokenomics.')
    await click(one('accounts-readings'))
    expect(foot()).toContain(noBreakHyphens(ACCOUNTS_RENEWAL_LINE))
    latest().done()
  })

  it('Codex-only: the D5 line, then the Codex lines; nothing of Claude Code is read', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w'), cxAccount('r')])
    await mount()
    expect(list).not.toHaveBeenCalled()
    expect(authInfo).not.toHaveBeenCalled()
    expect(fetchAllStream).not.toHaveBeenCalled()
    // #509: opening the page shows what main holds; it asks for no read.
    expect(usageStream).toHaveBeenCalledWith('codex', expect.any(Function))
    expect(usageStream.mock.calls.map((c) => c[2])).toEqual([undefined])
    expect(one('accounts-claude-off')?.textContent).toBe(CLAUDE_OFF_USAGE_LINE)
    expect(one('accounts-provider')).toBeNull()
    expect(one('pf-context')?.textContent).toBe('2 accounts')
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
    expect(one('accounts-readings')).toBeNull()
    const text = container.textContent ?? ''
    expect(text.indexOf(CLAUDE_OFF_USAGE_LINE)).toBeLessThan(text.indexOf('Name w'))
  })

  it('both: one ledger, Claude Code\'s lines first in the list\'s order, and the filter offers each provider', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(order()).toEqual(['claude:a', 'claude:b', 'codex:w'])
    expect(filterButtons()).toEqual(['All', 'Claude Code', 'Codex'])
    expect(one('accounts-provider-all')?.getAttribute('aria-pressed')).toBe('true')
    latest().emit(usage('a', 30)); latest().emit(usage('b', 40)); latest().done()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    expect(container.textContent).toContain('a@example.com')
    expect(container.textContent).toContain('18% used')
    // Settled: Codex w has an open session (a live view), so it leads, In use.
    expect(order()).toEqual(['codex:w', 'claude:a', 'claude:b'])
    expect(bandIds()).toEqual(['accounts-band-in-use', 'accounts-band-free'])
    // With both providers shown, each line's email line leads with its mark.
    expect(one('accounts-subline', rowOf('codex:w'))?.querySelector('svg')).not.toBeNull()
  })

  it('the filter shows one provider\'s lines, is saved, and is read back when the page opens', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 30)); latest().done(); latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    await click(one('accounts-provider-codex'))
    await flush()
    expect(order()).toEqual(['codex:w'])
    expect(one('pf-context')?.textContent).toBe('1 account')
    expect(useSettingsStore.getState().settings.accountUsageProvider).toBe('codex')
    expect(configSave).toHaveBeenCalledWith('settings', expect.objectContaining({ accountUsageProvider: 'codex' }))

    act(() => root.unmount())
    root = createRoot(container)
    await mount()
    expect(one('accounts-provider-codex')?.getAttribute('aria-pressed')).toBe('true')
    expect(order()).toEqual(['codex:w'])

    await click(one('accounts-provider-all'))
    await flush()
    expect(order()).toEqual(['codex:w', 'claude:a'])
  })

  it('a saved filter for a provider switched off shows every line and no filter, and is kept for when it is back', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('w')], { accountUsageProvider: 'codex' })
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('accounts-provider')).toBeNull()
    expect(order()).toEqual(['claude:a'])
    expect(useSettingsStore.getState().settings.accountUsageProvider).toBe('codex')
    latest().done()
  })

  // #509: the page never starts a Codex read; a line has no "Read usage again".
  it('a Codex stream that fails leaves its lines unavailable, with no "Read usage again" to start a read', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    latestCx().reject(new Error('stream died'))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(all('accounts-unavailable')).toHaveLength(1)
    await click(one('accounts-menu', rowOf('codex:w')))
    expect(document.body.querySelector('[data-testid="accounts-menu-read-again"]')).toBeNull()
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

  it('a Codex that main answers is off has no lines', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    expect(rows()).toHaveLength(1)
    latestCx().done({ ok: true, provider: 'off', accounts: 0 })
    await flush()
    expect(rows()).toHaveLength(0)
    expect(loading()).toHaveLength(0)
  })

  it('a parked Codex account shows as parked at once, never as loading', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('p', { lifecycle: 'inactive' })])
    await mount()
    expect(loading()).toHaveLength(0)
    expect(rows()[0].dataset.state).toBe('parked')
    expect(one('accounts-parked')).not.toBeNull()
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

  it('there is no Refresh with both providers either', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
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
    expect(rows()[0].dataset.state).toBe('sign-in')
    usageOne.mockResolvedValueOnce({ ok: true, usage: cxView('w', 44) })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w', { lastKnownAuthState: 'signed-in' })]), loaded: true }) })
    await flush()
    expect(usageOne).toHaveBeenCalledWith('w')
    expect(usageOne.mock.calls.map((c) => c.length)).toEqual([1])
    expect(container.textContent).toContain('44% used')
    expect(rows()[0].dataset.state).not.toBe('sign-in')
  })

  // MP6 review N1: a focus reloads Codex alone.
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
    expect(usageStream.mock.calls.map((c) => c[2])).toEqual([undefined, undefined])
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(authInfo).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('20% used')
    expect(container.textContent).toContain('18% used')
    expect(loading()).toHaveLength(0)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(usageStream).toHaveBeenCalledTimes(2)
    latestCx().done()
  })

  // MP6 review N2.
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

  // MP4 review F3: what a terminal line offers names its account.
  it('a line\'s menu says whose it is', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().reject(new Error('stream died'))
    latestCx().reject(new Error('stream died'))
    await flush()
    expect(all('accounts-unavailable').map((u) => one('accounts-name', u.closest('[data-testid="accounts-row"]')!)?.textContent)).toEqual(['a', 'Name w'])
    expect(all('accounts-menu').map((m) => m.getAttribute('aria-label'))).toEqual(['More actions for a', 'More actions for Name w'])
  })

  // MP4 review F4.
  it('a failed Claude Code list: the error in its place, Codex still drawn', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockRejectedValue(new Error('profiles read failed'))
    await mount()
    expect(one('accounts-load-error')).not.toBeNull()
    expect(order()).toEqual(['codex:w'])
    latestCx().done()
  })

  // MP4 review F6.
  it('the foot\'s Tokenomics link opens Tokenomics', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    const onOpenTokenomics = vi.fn()
    await mount({ onOpenTokenomics })
    const link = Array.from(container.querySelectorAll('[data-testid="accounts-foot"] button')).find((b) => b.textContent === 'Tokenomics') as HTMLElement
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
    expect(all('accounts-unavailable')).toHaveLength(1)
  })

  // #509: a window whose reset passes while the page is open reads 0% used.
  it('a window that resets while the page is open turns to 0% used, and says how long ago it reset', async () => {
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
    expect(one('accounts-used')?.textContent).toBe('0% used')
    // A second after it (planning #518: the Resets column counts from now).
    expect(one('accounts-reset')?.textContent).toBe('reset just now')
  })
})

// P4.11: an open page's "Updated <age>" ages while the page stays open.
describe('the Accounts page: the age line ages while the page stays open (P4.11)', () => {
  it('[host] a Claude Code line: "Updated just now", then "Updated 2 min ago" two minutes on, with no new data', async () => {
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
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
  })

  // #509: an idle line waiting out a rate limit counts down every second.
  it('[host] a rate limit countdown ticks every second while it shows', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit({ ...usage('a', 41), rateLimitedUntil: Date.now() + 4 * 60_000 + 32_000 })
    latest().done()
    await flush()
    const line = () => one('accounts-rate-limited')?.textContent ?? ''
    expect(line()).toMatch(/next check in 4:32$/)
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(line()).toMatch(/next check in 4:31$/)
    await act(async () => { vi.advanceTimersByTime(3_000) })
    expect(line()).toMatch(/next check in 4:28$/)
    expect(container.textContent).toContain('41% used')
  })

  it('[host] a Codex line: the same', async () => {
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

describe('what the page keeps while the app runs', () => {
  it('forgetAccountsPageData starts the next opening from nothing', async () => {
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 64)); latest().done(); await flush()
    act(() => root.unmount())
    forgetAccountsPageData()
    list.mockReturnValue(new Promise<AccountProfile[]>(() => {}))
    root = createRoot(container)
    await act(async () => { root.render(route()) })
    expect(container.textContent).not.toContain('64% used')
    expect(skeletons()).toHaveLength(2)
  })

  it('a profile whose setup did not finish is read again on opening, and the list follows when it has signed in', async () => {
    const refreshIdentity = vi.fn(async (_id: string) => ({ email: 'n@example.com' }))
    const hydrate = vi.fn(async () => {})
    ;(window.electronAPI.accountProfiles as Record<string, unknown>).refreshIdentity = refreshIdentity
    useAccountProfilesStore.setState({ profiles: [profile('n', { accountEmail: undefined })], hydrate } as never)
    list.mockResolvedValue([profile('n')])
    await mount()
    await flush()
    expect(refreshIdentity).toHaveBeenCalledWith('n')
    expect(hydrate).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    delete (window.electronAPI.accountProfiles as Record<string, unknown>).refreshIdentity
  })
})

// Lane 1.2 of nubbymong/aicc_planning#499: what the Settings rows read that
// the line now needs (the old settings/AccountWebSession.tsx and the Codex row's chatgpt.com line).
describe('the web sign-in, as the Settings rows followed it', () => {
  type Source = ReturnType<typeof useAccountsPageData>
  let src: Source | null = null
  function Probe() { src = useAccountsPageData(); return null }
  async function probe() {
    await act(async () => { root.render(<Probe />) })
    await flush()
  }

  it("an account's own pane choice from before #439 is read with its web session", async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    webStatus.mockImplementation(async (id: string) => ({ ok: true, web: null, ...(id === 'a' ? { webSignInMode: 'internal-pane' } : { webSignInMode: 'bogus' }) }))
    await probe()
    expect(src!.data.profiles.webSignInMode).toEqual({ a: 'internal-pane' })
    webStatus.mockImplementation(async () => ({ ok: true, web: null }))
  })

  it('a claude.ai sign-in the line started: its phase and notice every WEB_SIGN_IN_POLL_MS, until it ends', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await probe()
    expect(src!.data.profiles.webSignIn).toBeNull()
    await act(async () => { src!.trackWebSignIn('a') })
    expect(src!.data.profiles.webSignIn).toEqual({ profileId: 'a', phase: 'launching' })
    expect(signInState).not.toHaveBeenCalled()
    signInState.mockResolvedValueOnce({ ok: true, state: { phase: 'awaiting-user', notice: 'Checking your browser.' } })
    await act(async () => { vi.advanceTimersByTime(WEB_SIGN_IN_POLL_MS) })
    await flush()
    expect(src!.data.profiles.webSignIn).toEqual({ profileId: 'a', phase: 'awaiting-user', notice: 'Checking your browser.' })
    await act(async () => { src!.clearWebSignIn('a') })
    expect(src!.data.profiles.webSignIn).toBeNull()
    signInState.mockClear()
    await act(async () => { vi.advanceTimersByTime(WEB_SIGN_IN_POLL_MS * 3) })
    expect(signInState).not.toHaveBeenCalled()
  })

  // F7: main runs one claude.ai sign-in at a time; a second one it refuses
  // never takes the first one's place, and ending it stops following itself
  // only.
  it("a second profile's sign-in ending never stops following the first", async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await probe()
    await act(async () => { src!.trackWebSignIn('a') })
    await act(async () => { src!.trackWebSignIn('b') })
    expect(src!.data.profiles.webSignIn).toEqual({ profileId: 'a', phase: 'launching' })
    await act(async () => { src!.clearWebSignIn('b') })
    expect(src!.data.profiles.webSignIn).toEqual({ profileId: 'a', phase: 'launching' })
    await act(async () => { src!.clearWebSignIn('a') })
    expect(src!.data.profiles.webSignIn).toBeNull()
  })

  // F6: Settings' own choice for every account, which an account's choice
  // from before #439 gives way to.
  it("Settings' choice of where a claude.ai sign-in opens is on the data, null while unset", async () => {
    list.mockResolvedValue([profile('a')])
    await probe()
    expect(src!.data.profiles.signInOpenTarget).toBeNull()
    await act(async () => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'pane' }, isLoaded: true }) })
    expect(src!.data.profiles.signInOpenTarget).toBe('pane')
  })

  it('a pane that signed an account in reads that account again; a pane not signed in reads nothing', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await probe()
    expect(onPaneState).toHaveBeenCalledTimes(1)
    webStatus.mockClear()
    await act(async () => { paneState!({ profileId: 'b', authed: false }) })
    expect(webStatus).not.toHaveBeenCalled()
    await act(async () => { paneState!({ profileId: 'b', authed: true }) })
    await flush()
    expect(webStatus.mock.calls).toEqual([['b']])
  })

  it('a chatgpt.com sign-in running for a Codex account is named on the data', async () => {
    list.mockResolvedValue([profile('a')])
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...choiceSettings('both'), codexAnswered: true }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('acct-1')]), loaded: true })
    await probe()
    expect(src!.data.registry.webSigningIn ?? null).toBeNull()
    await act(async () => { useCodexWebStore.setState({ signingIn: 'acct-1' }) })
    expect(src!.data.registry.webSigningIn).toBe('acct-1')
    await act(async () => { useCodexWebStore.setState({ signingIn: null }) })
  })
})
