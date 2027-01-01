// @vitest-environment jsdom
//
// The Accounts page's data, ported from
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
// 2.1.3-beta.31: the page is a dashboard. These
// open it on the All context (every line, every group; #510's "Not in use" is
// "Available"); a line's details are the right bar (a single account's open
// by themselves); its rare actions the "..." there; the sort and the provider
// filter are gone (the contexts and the overview's tiles took their place),
// and so is the "Most room now" line (Available is in room order, and each
// tile says how many are available now). 2.1.3-beta.32 (the approved
// "Accounts page" mockup v1): the lines are cards and the tiles went; each
// group is in its weekly order (#564), a group's heading is its title and
// count, and the bar's Machines row signs the account in on a machine (or
// asks to adopt an earlier install's folder there) through the real stores.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountUsage } from '../../../src/shared/usage-types'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { AccountsSnapshot, AccountView, ProviderAccountUsageView, ProviderUsageStreamResult } from '../../../src/shared/providers'
import '../../helpers/window-providers'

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
const { resetAccountsPageMemory } = await import('../../../src/renderer/components/accounts/AccountsPage')
const { CLAUDE_OFF_USAGE_LINE } = await import('../../../src/renderer/components/accounts/usage-parts')
const settingsModule = await import('../../../src/renderer/stores/settingsStore')
const { useSettingsStore } = settingsModule
/** The app's defaults, with the page on the All context. */
const DEFAULT_SETTINGS = { ...settingsModule.DEFAULT_SETTINGS, accountContext: { kind: 'all' as const } }
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
/** A live tab on this computer running on a Claude Code profile. */
const localTab = (id: string, profileId: string) => ({ id, label: id, sessionType: 'local', provider: 'claude', profileId, status: 'idle', createdAt: 0, workingDirectory: '', model: '', color: '' })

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
/** A marker on the lines alone, not in the details bar. */
const onLines = (testId: string) => all(testId).filter((m) => m.closest('[data-testid="accounts-row"]'))
/** The lines' keys in the order the page draws them. */
const order = () => rows().map((r) => r.dataset.accountKey)
const bandIds = () => Array.from(container.querySelectorAll('section[data-testid^="accounts-band-"]')).map((b) => b.getAttribute('data-testid'))
const bandKeys = (id: string) => Array.from(one(`accounts-band-${id}`)?.querySelectorAll('[data-testid="accounts-row"]') ?? []).map((r) => (r as HTMLElement).dataset.accountKey)
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }
/** The page's quiet re-read of main's figures comes round (fake setInterval). */
const reread = async () => { await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS) }); await flush() }
/** Picks a line's menu item (the menu is portalled onto document.body). */
/** The rare actions: since 2.1.3-beta.31 (#534) the "..." at the top of the
 *  right bar's details, opened by a click on the line. */
async function pickMenu(row: Element, key: string) {
  if ((row as HTMLElement).dataset.selected !== 'true') await click(row)
  await click(document.body.querySelector('[data-testid="accounts-bar-menu"]'))
  await click(document.body.querySelector(`[data-testid="accounts-bar-menu-${key}"]`))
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

interface Nav { onClose?: () => void; onNavigateToSessions?: () => void; onOpenTokenomics?: () => void; onOpenMachine?: (did: string | null) => void }
const route = (n: Nav = {}) => <AccountsRoute onClose={n.onClose ?? (() => {})} onNavigateToSessions={n.onNavigateToSessions ?? (() => {})} onOpenTokenomics={n.onOpenTokenomics ?? (() => {})} {...(n.onOpenMachine ? { onOpenMachine: n.onOpenMachine } : {})} />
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
    expect(all('accounts-line-name').map((n) => n.textContent)).toEqual(['a', 'b', 'c'])
    expect(one('pf-context')?.textContent).toBe('3 accounts')

    // Stream the first account: its meters fill, the other two keep animating.
    latest().emit(usage('a', 41))
    await flush()
    expect(loading()).toHaveLength(2)
    expect(container.textContent).toContain('41%')

    latest().emit(usage('b', 12)); latest().emit(usage('c', 7))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('12%')
    expect(container.textContent).toContain('7%')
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
    // A single account's details open by themselves, though the list came
    // after the first drawing; once the user closes them, they stay closed.
    expect(rows()[0].dataset.selected).toBe('true')
    expect(one('accounts-bar-host')).not.toBeNull()
    await click(one('accounts-bar-close'))
    expect(rows()[0].dataset.selected).toBe('false')
    expect(one('accounts-bar-host')).toBeNull()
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
    expect(container.textContent).toContain('20%')
    expect(Array.from(container.querySelectorAll('button')).map((b) => b.textContent)).not.toContain('Refresh')

    await act(async () => { vi.advanceTimersByTime(HELD_REREAD_MS - 1) })
    expect(fetchAllStream).toHaveBeenCalledTimes(1)
    await reread()
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('20%')
    latest().emit(usage('a', 55)); await flush()
    expect(container.textContent).toContain('55%')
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
    expect(container.textContent).toContain('20%')
  })

  it('a re-read never starts while a load is in flight, so none supersedes another', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    const first = latest()
    await reread(); await reread()
    expect(streams.length).toBe(1)
    first.emit(usage('a', 7)); first.done(); await flush()
    expect(container.textContent).toContain('7%')
    await reread()
    expect(streams.length).toBe(2)
    latest().done()
  })

  it('a rejected account list says so with Try again, never "No accounts yet" or an endless animation; Try again reads the list again', async () => {
    list.mockRejectedValue(new Error('profiles read failed'))
    await mount()
    expect(one('accounts-load-error')?.textContent).toBe('Accounts not loadedTry again')
    expect(one('accounts-load-error')?.querySelector('[data-reason]')?.getAttribute('title')).toBe(LOAD_ERROR_LINE)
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
    expect(container.textContent).toContain('33%')
    expect(onLines('accounts-unavailable')).toHaveLength(1)
    // #509: a Claude Code line has nothing to read again; the page does it.
    await click(rowOf('claude:b'))
    await click(one('accounts-bar-menu'))
    expect(document.body.querySelector('[data-testid="accounts-bar-menu-read-again"]')).toBeNull()
    await click(one('accounts-bar-menu'))

    await reread()
    latest().emit(usage('b', 44)); latest().done(); await flush()
    expect(fetchOne).not.toHaveBeenCalled()
    expect(container.textContent).toContain('44%')
    expect(onLines('accounts-unavailable')).toHaveLength(0)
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

  // The sign-in tab is told why, so
  // its banner says which account to choose (not the duplicate's own).
  it('a duplicate line\'s sign-in opens the sign-in with its reason, naming the other line', async () => {
    list.mockResolvedValue([profile('a'), profile('b', { name: 'Work' })])
    await mount()
    const dup = { kind: 'duplicate' as const, account: 'shared@example.com', profileIds: ['b'] }
    latest().emit({ ...usage('a', 0), status: 'needs-login', buckets: [], detail: 'duplicate account', signInProblem: dup })
    latest().emit(usage('b', 30)); latest().done(); await flush()
    await click(rowOf('claude:a'))
    const a = one('accounts-bar-host')!
    expect(one('accounts-bar-sign-in', a)?.textContent).toContain('Same as Work')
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
    expect(container.textContent).toContain('5%')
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
    expect(container.textContent).toContain('10%')
    expect(container.textContent).toContain('80%')
    // The fresh readings come in behind them: a line keeps its last figure
    // (and says how old it is) rather than animate over it.
    resolveList([profile('a'), profile('b')])
    await flush()
    expect(fetchAllStream).toHaveBeenCalledTimes(2)
    expect(loading()).toHaveLength(0)
    expect(container.textContent).toContain('80%')
    latest().done()
  })
})

describe('the first opening draws each line from its last known reading', () => {
  const old = (profileId: string, percent: number, ageMs: number): AccountUsage => ({ ...usage(profileId, percent), stale: true, fetchedAt: Date.now() - ageMs })

  it('a line with a last known figure shows it at once, with its age, until the fresh one lands; a line without one animates', async () => {
    lastKnown.mockResolvedValue([old('a', 30, 3 * 3_600_000)])
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(lastKnown).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('30%')
    expect(loading().map((m) => m.closest<HTMLElement>('[data-testid="accounts-row"]')!.dataset.accountKey)).toEqual(['claude:b'])
    await click(rowOf('claude:a'))
    expect(one('accounts-bar-usage')?.textContent).toContain('3 h ago')
    latest().emit(usage('a', 10)); await flush()
    expect(container.textContent).toContain('10%')
    expect(container.textContent).not.toContain('30%')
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
    expect(container.textContent).toContain('10%')
    expect(container.textContent).not.toContain('30%')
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
    expect(container.textContent).toContain('10%')
  })
})

describe('settle, then place', () => {
  it('nothing moves while the readings arrive; once they settle the lines are placed in their groups', async () => {
    list.mockResolvedValue([profile('a'), profile('b'), profile('c')])
    await mount()
    latest().emit(usage('a', 80)); latest().emit(usage('b', 50)); latest().emit(usage('c', 10))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual([])

    latest().done(); await flush()
    expect(order()).toEqual(['claude:c', 'claude:b', 'claude:a'])
    expect(bandIds()).toEqual(['accounts-band-free'])
    expect(one('accounts-band-count', one('accounts-band-free')!)?.textContent).toBe('3')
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
    latest().emit(usage('a', 0)); latest().emit(usage('b', 60)); latest().emit(usage('c', 100))
    await flush()
    expect(order()).toEqual(['claude:a', 'claude:b', 'claude:c'])
    expect(bandIds()).toEqual(['accounts-band-free', 'accounts-band-not'])
    expect(rowOf('claude:c').dataset.state).toBe('out')
    latest().done()
  })

  it('every state lands in its group: In use (used up or not), Available, and Not usable now', async () => {
    // In use is a session running on it (#534: the merged count, the pill's):
    // here a tab on this computer on each of the two.
    useSessionStore.setState({ sessions: [localTab('t-live', 'live'), localTab('t-liveOut', 'liveOut')] } as never)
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
    expect(all('accounts-band-title').map((t) => t.textContent)).toEqual(['In use', 'Available', 'Not usable now'])
    useSessionStore.setState({ sessions: [] } as never)
  })
})

// An account used only over SSH (2.1.3-beta.31 L2 fix round, review MAJOR):
// the page names accounts for this computer's tabs only, so an SSH tab takes
// the account the app's record names for it (accounts.sessions). Its pill,
// its band, its tile and the bar's Running list agree; and a reading that
// says a session is open, with none the app knows of, is not In use.
describe('an account used only over SSH: every count agrees', () => {
  const api = (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI
  afterEach(() => { delete api.accounts; useSessionStore.setState({ sessions: [] } as never) })
  const withRecord = (entries: unknown[]) => {
    api.accounts = { sessions: vi.fn(async () => entries), usageHistory: vi.fn(async () => []), setThrowaway: vi.fn(async () => ({ ok: true })) }
  }

  it("the SSH tab is its pill, its In use band and its line in the bar's Running list", async () => {
    withRecord([{ sessionId: 'ssh-1', providerId: 'claude', accountId: 'remote', title: 'deploy', overSsh: true }])
    useSessionStore.setState({ sessions: [{ ...localTab('ssh-1', 'remote'), label: 'deploy', sessionType: 'ssh', profileId: undefined }] } as never)
    list.mockResolvedValue([profile('here'), profile('remote')])
    await mount()
    latest().emit(usage('here', 10, 20))
    latest().emit({ ...usage('remote', 10, 20), inSession: true, sessionReading: true })
    latest().done(); await flush()
    expect(bandKeys('in-use')).toEqual(['claude:remote'])
    expect(bandKeys('free')).toEqual(['claude:here'])
    expect(one('accounts-line-pill', rowOf('claude:remote'))?.textContent).toBe('1 session')
    await click(rowOf('claude:remote'))
    const running = all('accounts-bar-session')
    expect(running).toHaveLength(1)
    expect(running[0].textContent).toContain('deploy')
    expect(one('accounts-bar-session-machine', running[0])?.textContent).toBe('Over SSH')
  })

  it('a reading that says a session is open, with no session the app knows of, is Available with no pill', async () => {
    withRecord([])
    list.mockResolvedValue([profile('here'), profile('remote')])
    await mount()
    latest().emit(usage('here', 10, 20))
    latest().emit({ ...usage('remote', 10, 20), inSession: true, sessionReading: true })
    latest().done(); await flush()
    expect(bandKeys('in-use')).toEqual([])
    expect(bandKeys('free')).toEqual(['claude:here', 'claude:remote'])
    expect(one('accounts-line-pill', rowOf('claude:remote'))).toBeNull()
    await click(rowOf('claude:remote'))
    expect(all('accounts-bar-session')).toHaveLength(0)
    expect(one('accounts-bar-running-none')?.textContent).toBe('None')
  })
})

// Review F8: one stream that never ends must not hold back every line's
// place for ever.
describe('a stream that never ends', () => {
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

// The sort and the provider filter went with 2.1.3-beta.31
// (#534): the contexts and the overview's tiles replaced them, and the
// Available group is in room order (account-usage-grid.test.ts).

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
    expect(one('accounts-claude-off')?.textContent).toBe('Claude Code off')
    expect(one('accounts-claude-off')?.title).toBe(CLAUDE_OFF_USAGE_LINE)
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

  it('with Codex not on, nothing of Codex is asked for and it has no card', async () => {
    list.mockResolvedValue([profile('a'), profile('b')])
    await mount()
    expect(usageStream).not.toHaveBeenCalled()
    expect(order().every((k) => k!.startsWith('claude:'))).toBe(true)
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
    expect(container.textContent).toContain('12%')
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
/** The page's pointers, in its header (2.1.3-beta.31: no foot). */
const header = () => one('page-strip-controls')
const latestCx = (): ProviderStreamCtl => providerStreams[providerStreams.length - 1]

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

  it('Claude-only: no filter; Tokenomics is a link in the header, and the page carries no foot', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('x')])
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('accounts-provider')).toBeNull()
    expect(usageStream).not.toHaveBeenCalled()
    expect(header()!.contains(one('accounts-tokenomics'))).toBe(true)
    expect(one('accounts-foot')).toBeNull()
    expect(one('accounts-readings')).toBeNull()
    expect(container.textContent).not.toContain('Allowances only')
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
    expect(one('accounts-claude-off')?.textContent).toBe('Claude Code off')
    expect(one('accounts-claude-off')?.title).toBe(CLAUDE_OFF_USAGE_LINE)
    expect(one('accounts-provider')).toBeNull()
    expect(one('pf-context')?.textContent).toBe('2 accounts')
    expect(order()).toEqual(['codex:w', 'codex:r'])
    expect(loading()).toHaveLength(2)
    latestCx().emit(cxView('w', 18))
    await flush()
    expect(loading()).toHaveLength(1)
    expect(container.textContent).toContain('Name w')
    expect(container.textContent).toContain('18%')
    latestCx().emit(cxView('r', 6))
    latestCx().done({ ok: true, provider: 'on', accounts: 2 })
    await flush()
    expect(loading()).toHaveLength(0)
    expect(header()!.contains(one('accounts-tokenomics'))).toBe(true)
    expect(one('accounts-foot')).toBeNull()
    const text = container.textContent ?? ''
    expect(text.indexOf('Claude Code off')).toBeLessThan(text.indexOf('Name w'))
  })

  it('both: one list, Claude Code\'s cards first in the list\'s order until the readings settle; each card carries its provider\'s mark', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a'), profile('b')])
    // A tab on this computer runs on Codex w (#534: In use is the merged count).
    useSessionStore.setState({ sessions: [{ ...localTab('t-w', ''), provider: 'codex', providerAccountId: 'w', profileId: undefined }] } as never)
    await mount()
    expect(order()).toEqual(['claude:a', 'claude:b', 'codex:w'])
    expect(one('accounts-overview')).toBeNull()
    expect(one('accounts-provider-token')).toBeNull()
    latest().emit(usage('a', 30)); latest().emit(usage('b', 40)); latest().done()
    latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    expect(container.textContent).toContain('18%')
    // Settled: Codex w has a tab open on it, so it leads, In use.
    expect(order()).toEqual(['codex:w', 'claude:a', 'claude:b'])
    expect(bandIds()).toEqual(['accounts-band-in-use', 'accounts-band-free'])
    expect(one('accounts-line-pill', rowOf('codex:w'))?.textContent).toBe('1 session')
    // Each card carries its provider's mark, in the flat harness pill.
    expect(one('accounts-harness', rowOf('codex:w'))?.dataset.provider).toBe('codex')
    expect(one('accounts-harness', rowOf('codex:w'))!.querySelector('svg')).not.toBeNull()
    expect(one('accounts-harness', rowOf('claude:a'))?.dataset.provider).toBe('claude')
    useSessionStore.setState({ sessions: [] } as never)
  })

  it('a saved provider context (a beta.31 tile press) is read back when the page opens: that provider\'s cards, its chip pressed; a press on the chip clears it and saves that', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')], { accountContext: { kind: 'all', providerId: 'codex' } })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 30)); latest().done(); latestCx().emit(cxView('w', 18)); latestCx().done()
    await flush()
    expect(order()).toEqual(['codex:w'])
    expect(one('accounts-provider-token')).toBeNull()
    expect(one('accounts-harness-filter-codex')?.getAttribute('aria-pressed')).toBe('true')
    expect(one('accounts-harness-filter-claude')?.getAttribute('aria-pressed')).toBe('false')
    await click(one('accounts-harness-filter-codex'))
    await flush()
    expect(order()).toEqual(['codex:w', 'claude:a'])
    expect(useSettingsStore.getState().settings.accountContext).toEqual({ kind: 'all' })
    expect(configSave).toHaveBeenCalledWith('settings', expect.objectContaining({ accountContext: { kind: 'all' } }))
  })

  it('a saved provider context for a provider switched off shows every line and no chip, and is kept for when it is back', async () => {
    modes({ claude: true, withCodex: false }, [cxAccount('w')], { accountContext: { kind: 'all', providerId: 'codex' } })
    list.mockResolvedValue([profile('a')])
    await mount()
    expect(one('accounts-provider-token')).toBeNull()
    expect(document.querySelector('[role="group"][aria-label="Assistant"]')).toBeNull()
    expect(order()).toEqual(['claude:a'])
    expect(useSettingsStore.getState().settings.accountContext).toEqual({ kind: 'all', providerId: 'codex' })
    latest().done()
  })

  // #509: the page never starts a Codex read; a line has no "Read usage again".
  it('a Codex stream that fails leaves its lines unavailable, with no "Read usage again" to start a read', async () => {
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    latestCx().reject(new Error('stream died'))
    await flush()
    expect(loading()).toHaveLength(0)
    expect(onLines('accounts-unavailable')).toHaveLength(1)
    await click(one('accounts-bar-menu'))
    expect(document.body.querySelector('[data-testid="accounts-bar-menu-read-again"]')).toBeNull()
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
    expect(container.textContent).not.toContain('99%')
    expect(loading()).toHaveLength(1)
    latestCx().emit(cxView('w', 7)); latestCx().done()
    await flush()
    expect(container.textContent).toContain('7%')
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
    expect(container.textContent).toContain('33%')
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
    expect(container.textContent).toContain('33%')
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
    expect(container.textContent).toContain('44%')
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
    expect(container.textContent).toContain('20%')
    expect(container.textContent).toContain('18%')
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
    expect(container.textContent).toContain('18%')
    expect(container.textContent).toContain('6%')
  })

  // MP4 review F3: what a terminal line offers names its account.
  it('a line\'s menu says whose it is', async () => {
    // Its right-click menu (2.1.3-beta.31, #534), named for the account.
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().reject(new Error('stream died'))
    latestCx().reject(new Error('stream died'))
    await flush()
    // Both unread: their order is the weekly order's (#564), not the list's.
    expect(onLines('accounts-unavailable').map((u) => one('accounts-line-name', u.closest('[data-testid="accounts-row"]')!)?.textContent).sort()).toEqual(['Name w', 'a'])
    const labels: (string | null)[] = []
    for (const key of ['claude:a', 'codex:w']) {
      await act(async () => { rowOf(key).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 })) })
      labels.push(document.body.querySelector('[data-testid="accounts-line-menu"]')?.getAttribute('aria-label') ?? null)
      // A right-click outside an open menu only closes it (the one menu part): closed first.
      await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    }
    expect(labels).toEqual(['Actions for a', 'Actions for Name w'])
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
  it('the header\'s Tokenomics link opens Tokenomics', async () => {
    modes({ claude: true, withCodex: true }, [cxAccount('w')])
    list.mockResolvedValue([profile('a')])
    const onOpenTokenomics = vi.fn()
    await mount({ onOpenTokenomics })
    const link = header()!.querySelector('[data-testid="accounts-tokenomics"]') as HTMLElement
    expect(link.textContent).toBe('Tokenomics')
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
    expect(onLines('accounts-unavailable')).toHaveLength(1)
  })

  // #509: a window whose reset passes while the page is open reads 0% used.
  it('a window that resets while the page is open turns to No reading since reset (never 0%), with the age of its reading', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    modes({ claude: false, withCodex: true }, [cxAccount('w')])
    await mount()
    const soon = new Date(Date.now() + 60_000).toISOString()
    latestCx().emit({ ...cxView('w', 18), buckets: [{ key: 'codex/300:', label: '5h', group: 'session', percent: 18, resetsAt: soon, severity: 'normal' }] })
    latestCx().done()
    await flush()
    expect(container.textContent).toContain('18%')
    await act(async () => { vi.advanceTimersByTime(61_000) })
    expect(container.textContent).not.toContain('18%')
    // F2 (owner, 12 Dec 2026): not known, never 0%.
    expect(container.textContent).not.toMatch(/\b0%/)
    expect(one('accounts-used')).toBeNull()
    expect(one('accounts-line-past')?.textContent).toBe('No reading since reset')
    expect(one('accounts-card-reset')?.dataset.kind).toBe('past')
  })
})

// P4.11: an open page's "Updated <age>" ages while the page stays open.
// 2.1.3-beta.32: the age is the Usage heading's ("Last reading 2 min ago"),
// and "Updated <age>" its tooltip.
describe('the Accounts page: the age line ages while the page stays open (P4.11)', () => {
  const read = () => one('accounts-usage-read')
  it('[host] a Claude Code card: "Last reading just now", then "Last reading 2 min ago" two minutes on, with no new data', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    list.mockResolvedValue([profile('a')])
    await mount()
    latest().emit(usage('a', 41))
    latest().done()
    await flush()
    expect(read()?.textContent).toBe('Last reading just now')
    expect(read()?.title).toBe('Updated just now')
    await act(async () => { vi.advanceTimersByTime(2 * 60_000 + 1_000) })
    expect(read()?.textContent).toBe('Last reading 2 min ago')
    expect(read()?.title).toBe('Updated 2 min ago')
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
    expect(line()).toMatch(/Next check in 4:32$/)
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(line()).toMatch(/Next check in 4:31$/)
    await act(async () => { vi.advanceTimersByTime(3_000) })
    expect(line()).toMatch(/Next check in 4:28$/)
    expect(container.textContent).toContain('41%')
  })

  it('[host] a Codex line: the same', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...choiceSettings('codex'), codexAnswered: true }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot: snapshotOf([cxAccount('w')]), loaded: true })
    await mount()
    latestCx().emit(cxView('w', 18))
    latestCx().done({ ok: true, provider: 'on', accounts: 1 })
    await flush()
    // From its open session: Live.
    expect(read()?.textContent).toBe('Live · just now')
    expect(read()?.title).toBe('Updated just now, from its open session')
    await act(async () => { vi.advanceTimersByTime(2 * 60_000 + 1_000) })
    expect(read()?.textContent).toBe('Live · 2 min ago')
    expect(read()?.title).toBe('Updated 2 min ago, from its open session')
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
    expect(container.textContent).not.toContain('64%')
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

// What the Settings rows read that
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

  it('a sign-in finished in a pane reads the accounts again: the account may be active by it (#910)', async () => {
    list.mockResolvedValue([profile('a', { active: false })])
    await probe()
    const reads = list.mock.calls.length
    await act(async () => { paneState!({ profileId: 'a', authed: true }) })
    await flush()
    expect(list.mock.calls.length).toBe(reads)
    list.mockResolvedValue([profile('a')])
    await act(async () => { paneState!({ profileId: 'a', authed: true, signInDone: true } as never) })
    await flush()
    expect(list.mock.calls.length).toBe(reads + 1)
    expect(src!.data.profiles.list!.map((p) => p.active)).toEqual([undefined])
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

// 2.1.3-beta.32 (plan D37 and D54; the approved
// "Accounts page" mockup v1): the bar's Machines row through the real route,
// actions and stores. The page reads the machines once it is on screen
// (hostAccountsStore.load, main's held answer); Adopt asks the store, and the
// app root's host (HostSignInNotice, mounted beside the page as App mounts
// it) shows the question; Sign in opens the sign-in tab there, or says why it
// cannot, as data.
describe('the bar\'s Machines row with the real stores (#540, D37, D54)', () => {
  const EARLIER = 'a'.repeat(32)
  const STUDIO = 'c'.repeat(32)
  const machineOf = (did: string, label: string, slug: string) => ({
    did, label, name: `Old config (dev@${slug}.example:22)`, target: `dev@${slug}.example:22`,
    checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0,
  })
  const remote = { state: vi.fn(), accounts: vi.fn(), accountsAdopt: vi.fn() }
  let HostSignInNotice: React.ComponentType
  let hostStore: typeof import('../../../src/renderer/stores/hostAccountsStore')
  let configStore: typeof import('../../../src/renderer/stores/configStore')

  beforeEach(async () => {
    HostSignInNotice = (await import('../../../src/renderer/components/HostSignInNotice')).default
    hostStore = await import('../../../src/renderer/stores/hostAccountsStore')
    configStore = await import('../../../src/renderer/stores/configStore')
    hostStore.resetHostAccountsStore()
    remote.state.mockReset(); remote.accounts.mockReset(); remote.accountsAdopt.mockReset()
    remote.state.mockResolvedValue({ available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [machineOf(EARLIER, 'Old box', 'old-box'), machineOf(STUDIO, 'Studio box', 'studio-box')], candidates: [] })
    remote.accounts.mockResolvedValue({
      machines: [
        { did: EARLIER, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'a', state: 'not-signed-in', facts: null, folder: true }], elsewhere: ['a'], mayBeEarlierInstall: true },
        { did: STUDIO, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'a', state: 'not-signed-in', facts: null, folder: false }] },
      ],
    })
    ;(window as any).electronAPI.machines = { remote }
    configStore.useConfigStore.setState({ configs: [] } as never)
    useSessionStore.setState({ sessions: [] } as never)
  })
  afterEach(() => {
    delete (window as any).electronAPI.machines
    hostStore.resetHostAccountsStore()
    configStore.useConfigStore.setState({ configs: [] } as never)
    useSessionStore.setState({ sessions: [] } as never)
  })

  async function open(n: Nav = {}) {
    list.mockResolvedValue([profile('a')])
    await act(async () => { root.render(<>{route(n)}<HostSignInNotice /></>) })
    await flush()
    latest().emit(usage('a', 10, 20)); latest().done()
    await flush(); await flush()
    // A single account's details open by themselves.
    expect(one('accounts-machines')).not.toBeNull()
  }
  const item = (testId: string) => document.body.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null

  it('the page reads the machines once it is on screen, and names each by its own name', async () => {
    await open()
    expect(remote.state).toHaveBeenCalled()
    expect(remote.accounts).toHaveBeenCalled()
    await click(one('accounts-machines-menu'))
    expect(item(`accounts-machines-menu-sign-in-${STUDIO}`)?.textContent).toBe('Sign in on Studio box')
    expect(item(`accounts-machines-menu-adopt-${EARLIER}`)?.textContent).toBe('Adopt on Old boxEarlier install')
    expect(document.body.textContent).not.toContain('Old config')
  })

  it('Adopt on the bar: the press asks the store, and the app root\'s host asks the question; nothing is adopted before the answer', async () => {
    await open()
    expect(item('host-adopt-confirm')).toBeNull()
    await click(one('accounts-machines-menu'))
    await click(item(`accounts-machines-menu-adopt-${EARLIER}`))
    await flush()
    expect(hostStore.useHostAccountsStore.getState().adoptAsk).toEqual({ did: EARLIER, machineName: 'Old box', profileIds: ['a'] })
    const ask = item('host-adopt-confirm')
    expect(ask).not.toBeNull()
    expect(ask!.textContent).toContain('Adopt on Old box')
    expect(remote.accountsAdopt).not.toHaveBeenCalled()
  })

  it('Sign in on a machine no config reaches: one short line under the row (D57), the whole reason its hover; once one does: the sign-in tab, and the row says Signing in', async () => {
    // Step L5.5: every machine whose record reads as
    // user@host:port, key or password, gets a sign-in config made from its
    // record (recordSignInConfig, pinned in host-signin-notice.test.tsx). So
    // the refusal is a record whose address does not read as one, with none
    // saved for it; the record read again with its address, the tab opens.
    const state = await remote.state()
    remote.state.mockResolvedValue({ ...state, machines: state.machines.map((m: { did: string }) => (m.did === STUDIO ? { ...m, target: 'studio-box.example' } : m)) })
    await open()
    await click(one('accounts-machines-menu'))
    await click(item(`accounts-machines-menu-sign-in-${STUDIO}`))
    const notice = one('accounts-machines-notice')!
    expect(notice.textContent).toBe('No SSH config for Studio box')
    expect(notice.textContent!.length).toBeLessThanOrEqual(60)
    expect(notice.textContent!.endsWith('.')).toBe(false)
    expect(notice.title).toMatch(/^No saved SSH config .*Studio box/)
    expect(notice.hasAttribute('data-reason')).toBe(false)
    expect(useSessionStore.getState().sessions).toHaveLength(0)

    remote.state.mockResolvedValue(state)
    await act(async () => { await hostStore.useHostAccountsStore.getState().load({ force: true }) })
    configStore.useConfigStore.setState({ configs: [{ id: 'cfg-studio', label: 'Studio box', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'studio-box.example', port: 22, username: 'dev', remotePath: '~' } }] } as never)
    await click(one('accounts-machines-menu'))
    await click(item(`accounts-machines-menu-sign-in-${STUDIO}`))
    await flush()
    expect(one('accounts-machines-notice')).toBeNull()
    const tab = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(tab).toMatchObject({ profileId: 'a', remoteAccountSignIn: true, sessionType: 'ssh' })
    expect(tab?.label).toContain('Studio box')
    // The row says so, the list open by itself, and the count is unchanged.
    const rows = all('accounts-machine-row')
    expect(rows.map((r) => [one('accounts-machine-name', r)?.textContent, one('accounts-machine-end', r)?.textContent])).toContainEqual(['Studio box', 'Signing in'])
    expect(item(`accounts-machines-menu-sign-in-${STUDIO}`)).toBeNull()
  })

  it('Open on a machine reaches onOpenMachine, the way the app shows the Machines page, with that machine; without one, no name is a button', async () => {
    remote.accounts.mockResolvedValue({
      machines: [{ did: STUDIO, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'a', state: 'signed-in-here', facts: null, folder: true }] }],
    })
    const toMachine = vi.fn()
    await open({ onOpenMachine: toMachine })
    expect(one('accounts-machines-count')?.textContent).toBe('1 signed in')
    await click(one('accounts-machines-toggle'))
    const studio = all('accounts-machine-row').find((r) => r.dataset.did === STUDIO)!
    await click(one('accounts-machine-open', studio))
    expect(toMachine).toHaveBeenCalledTimes(1)
    expect(toMachine).toHaveBeenLastCalledWith(STUDIO)

    // The same page with no way to show a machine: the names are plain text.
    act(() => root.unmount())
    root = createRoot(container)
    await open()
    await click(one('accounts-machines-toggle'))
    expect(all('accounts-machine-row').map((r) => one('accounts-machine-name', r)?.textContent)).toContain('Studio box')
    expect(all('accounts-machine-open')).toHaveLength(0)
  })
})

// Owner, 12 Dec 2026: Refresh reads one account in main; the page merges its
// answer as refreshProfile merges one, and knows the account is being read
// while it runs.
describe('Refresh, as the page asks it', () => {
  type Source = ReturnType<typeof useAccountsPageData>
  let src: Source | null = null
  function Probe() { src = useAccountsPageData(); return null }
  const KEY = { source: 'profile' as const, id: 'a', providerId: 'claude' as const }
  afterEach(() => { delete (window.electronAPI as unknown as Record<string, unknown>).accounts })

  it('asks main for that one account, marks it as being read until the answer, and merges the answer', async () => {
    list.mockResolvedValue([profile('a')])
    let answer: (r: unknown) => void = () => {}
    const refreshUsage = vi.fn(() => new Promise((res) => { answer = res }))
    ;(window.electronAPI as unknown as Record<string, unknown>).accounts = { refreshUsage }
    await act(async () => { root.render(<Probe />) })
    await flush()
    let done: Promise<unknown> = Promise.resolve()
    await act(async () => { done = src!.refreshUsage(KEY) })
    expect(refreshUsage).toHaveBeenCalledWith({ source: 'profile', id: 'a' })
    expect(src!.data.refreshing?.has('profile:a')).toBe(true)
    const fresh = usage('a', 7, 12)
    await act(async () => { answer({ ok: true, outcome: 'read', usage: fresh }); await done })
    expect(src!.data.refreshing?.has('profile:a')).toBe(false)
    expect(src!.data.profiles.usage.a).toEqual(fresh)
    expect(src!.data.profiles.lastOkAt.a).toBe(fresh.fetchedAt)
  })

  it('a preload with no Refresh channel reads nothing, and answers none', async () => {
    list.mockResolvedValue([profile('a')])
    await act(async () => { root.render(<Probe />) })
    await flush()
    let r: unknown = 'unset'
    await act(async () => { r = await src!.refreshUsage(KEY) })
    expect(r).toBeNull()
    expect(src!.data.refreshing?.has('profile:a')).toBe(false)
  })
})
