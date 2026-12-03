// @vitest-environment jsdom
//
// Every lane 1.1 action of the Accounts page (nubbymong/aicc_planning#499)
// reaches the bridge or store the Account usage page and the Settings,
// Accounts rows called before, with the same words on a refusal. Nothing the
// user could do before is lost: each old ability's home on the line is here.
//  - a profile (the app's own account profiles): accountProfiles.setActive,
//    rename, delete; the colour override in settings; accountWeb.setAuthMethod,
//    signIn (or the in-app pane), signOut, openArtifacts; useAddAccount and
//    useReauthAccount for Add account and Sign in again;
//  - a registry account: providerAccounts setLifecycle, setDefault,
//    setReviewerDefault, refreshStatus (Check sign-in), logout; the codexWeb
//    store's signIn and signOut; Add account and Sign in again as dialogs.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsPageActions, AccountKey } from '../../../src/renderer/components/accounts/model'
import type { AccountsPageSource } from '../../../src/renderer/components/accounts/useAccountsPageData'
import { ownerSeed, pid, rid, PROFILES, REGISTRY } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { addProfile, reauth } = vi.hoisted(() => ({ addProfile: vi.fn(async () => {}), reauth: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useAddAccount', () => ({ useAddAccount: () => addProfile }))
vi.mock('../../../src/renderer/hooks/useReauthAccount', () => ({ useReauthAccount: () => reauth }))

const api = {
  accountProfiles: {
    setActive: vi.fn(async (_id: string, _active: boolean): Promise<unknown> => ({ ok: true })),
    rename: vi.fn(async (_id: string, _name: string): Promise<unknown> => ({ ok: true })),
    delete: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    list: vi.fn(async () => []),
  },
  accountWeb: {
    setAuthMethod: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    signIn: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: { phase: 'done' } })),
    signOut: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    openArtifacts: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
  },
  providerAccounts: {
    setLifecycle: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    setDefault: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    setReviewerDefault: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    refreshStatus: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: 'signed-in' })),
    logout: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true, state: 'signed-out' })),
  },
  codexWeb: {
    signIn: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: { phase: 'done' } })),
    signOut: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    status: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, web: { accountId: _id, status: 'none' } })),
  },
  config: { save: vi.fn(async () => true) },
}
Object.defineProperty(window, 'electronAPI', { writable: true, configurable: true, value: api })

const { useAccountsPageActions } = await import('../../../src/renderer/components/accounts/useAccountsPageActions')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')

const seed = ownerSeed()
const { initialOpen: _o, reloadProfiles: _r, ...data } = seed
const profile = (slug: string): AccountKey => ({ providerId: PROFILES, id: pid(slug), source: 'profile' })
const registry = (n: number): AccountKey => ({ providerId: REGISTRY, id: rid(n), source: 'registry' })

let container: HTMLDivElement
let root: Root
let got: { actions: AccountsPageActions; dialog: unknown } | null = null
const source: AccountsPageSource = { data, refreshProfile: vi.fn(async () => {}), refreshWeb: vi.fn(async () => {}), reload: vi.fn() }
const nav = { toSessions: vi.fn(), toTokenomics: vi.fn() }
function Probe() {
  const r = useAccountsPageActions(source, nav)
  got = { actions: r.actions, dialog: r.dialog }
  return null
}

beforeEach(async () => {
  for (const group of Object.values(api)) for (const f of Object.values(group)) (f as ReturnType<typeof vi.fn>).mockClear()
  addProfile.mockClear(); reauth.mockClear(); nav.toSessions.mockClear(); nav.toTokenomics.mockClear()
  ;(source.refreshProfile as ReturnType<typeof vi.fn>).mockClear(); (source.refreshWeb as ReturnType<typeof vi.fn>).mockClear(); (source.reload as ReturnType<typeof vi.fn>).mockClear()
  useProviderAccountsStore.setState({ snapshot: seed.accounts, loaded: true })
  useAccountProfilesStore.setState({ hydrate: vi.fn(async () => {}) } as never)
  useSessionStore.setState({ sessions: [{ id: 's-1', label: 'landing-page' }] as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<Probe />) })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
})
const A = () => got!.actions

describe('a profile\'s actions', () => {
  it('Make inactive and Make active: accountProfiles.setActive, then the list again', async () => {
    expect(await A().setActive(profile('res3arch'), false)).toEqual({ ok: true })
    expect(api.accountProfiles.setActive).toHaveBeenCalledWith(pid('res3arch'), false)
    expect(useAccountProfilesStore.getState().hydrate).toHaveBeenCalled()
    expect(source.reload).toHaveBeenCalled()
  })

  it('a refusal for the tabs holding it names them, in main\'s words', async () => {
    api.accountProfiles.setActive.mockResolvedValueOnce({ ok: false, code: 'in-use', error: 'It is in use.', sessions: ['s-1'] })
    expect(await A().setActive(profile('stud10'), false)).toEqual({ ok: false, message: 'It is in use.', sessions: ['landing-page'] })
    api.accountProfiles.setActive.mockResolvedValueOnce({ ok: false, error: 'Locked.' })
    expect(await A().setActive(profile('stud10'), false)).toEqual({ ok: false, message: 'Locked.' })
  })

  it('Remove: accountProfiles.delete; refused while in use, naming the tabs', async () => {
    expect(await A().remove(profile('res3arch'))).toEqual({ ok: true })
    expect(api.accountProfiles.delete).toHaveBeenCalledWith(pid('res3arch'))
    api.accountProfiles.delete.mockResolvedValueOnce({ ok: false, code: 'in-use', error: 'In use.', sessions: ['s-1'] })
    expect(await A().remove(profile('stud10'))).toEqual({ ok: false, message: 'In use.', sessions: ['landing-page'] })
  })

  it('the name: accountProfiles.rename, main\'s reason back on a refusal; the colour: the settings override by email', async () => {
    expect(await A().rename(profile('res3arch'), 'Lab two')).toBeNull()
    expect(api.accountProfiles.rename).toHaveBeenCalledWith(pid('res3arch'), 'Lab two')
    api.accountProfiles.rename.mockResolvedValueOnce({ ok: false, error: 'That name is taken.' })
    expect(await A().rename(profile('res3arch'), 'Work')).toBe('That name is taken.')
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    expect(await A().recolour(profile('res3arch'), 'rose')).toBeNull()
    expect(update).toHaveBeenCalledWith({ accountColourOverrides: { 'r***@example.org': 'rose' } })
  })

  it('Sign in again: a sign-in tab for that account (with its problem), its figure again when it lands, then the sessions', async () => {
    const problem = { kind: 'wrong-account' as const, signedInAs: 'x', labelledAs: 'y' }
    A().signInAgain(profile('stud10'), problem)
    expect(reauth).toHaveBeenCalledWith({ id: pid('stud10'), name: 'Studio' }, expect.any(Function), problem)
    ;(reauth.mock.calls[0][1] as () => void)()
    expect(source.refreshProfile).toHaveBeenCalledWith(pid('stud10'))
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    A().signInAgain(profile('w0rk'))
    expect(reauth).toHaveBeenLastCalledWith({ id: pid('w0rk'), name: 'Work' }, expect.any(Function))
  })

  it('Add account: a new profile and its sign-in tab, then the sessions; a refusal says why and stays', async () => {
    A().addAccount(PROFILES)
    await act(async () => { await Promise.resolve() })
    expect(addProfile).toHaveBeenCalledTimes(1)
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    addProfile.mockRejectedValueOnce(new Error('no shell'))
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    A().addAccount(PROFILES)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(alert.mock.calls[0][0]).toMatch(/^The account was not added\. /)
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
  })

  it('the sign-in flow: accountWeb.setAuthMethod, then the line reads it again', async () => {
    expect(await A().setAuthMethod(pid('l4b'), 'console')).toEqual({ ok: true })
    expect(api.accountWeb.setAuthMethod).toHaveBeenCalledWith({ profileId: pid('l4b'), method: 'console' })
    expect(source.refreshWeb).toHaveBeenCalledWith(profile('l4b'))
    api.accountWeb.setAuthMethod.mockResolvedValueOnce({ ok: false, error: 'Not saved.' })
    expect(await A().setAuthMethod(pid('l4b'), 'sso')).toEqual({ ok: false, message: 'Not saved.' })
  })

  it('claude.ai: Sign in in the sign-in window, Sign out, Open my artifacts; each reads the session again', async () => {
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: true })
    expect(api.accountWeb.signIn).toHaveBeenCalledWith(pid('res3arch'))
    expect(source.refreshWeb).toHaveBeenCalledWith(profile('res3arch'))
    api.accountWeb.signIn.mockResolvedValueOnce({ ok: true, state: { phase: 'failed', error: 'Closed.' } })
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: false, message: 'Closed.' })
    expect(await A().webSignOut(profile('w0rk'))).toEqual({ ok: true })
    expect(api.accountWeb.signOut).toHaveBeenCalledWith(pid('w0rk'))
    expect(await A().openArtifacts(profile('w0rk'))).toEqual({ ok: true })
    expect(api.accountWeb.openArtifacts).toHaveBeenCalledWith(pid('w0rk'))
  })

  it('claude.ai in the in-app pane, when Settings chose it and a session can host it; else the window, saying so', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'pane' }, isLoaded: true })
    useSessionStore.setState({ sessions: [{ id: 's-9', title: 'api', sessionType: 'local', provider: 'claude' }] as never, activeSessionId: 's-9' } as never)
    const opened: unknown[] = []
    const on = (e: Event) => opened.push((e as CustomEvent).detail)
    window.addEventListener('app:openAccountPane', on)
    const r = await A().webSignIn(profile('res3arch'))
    window.removeEventListener('app:openAccountPane', on)
    expect(opened).toEqual([{ sessionId: 's-9', profileId: pid('res3arch') }])
    expect(api.accountWeb.signIn).not.toHaveBeenCalled()
    expect(r).toEqual({ ok: true, note: 'The sign-in opened in that session’s browser pane: sign in there once, and this line updates itself.' })
    useSessionStore.setState({ sessions: [] } as never)
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: true, note: 'No session is open to host the browser pane, so the sign-in window was used instead.' })
    expect(api.accountWeb.signIn).toHaveBeenCalledWith(pid('res3arch'))
  })

  it('Make reviewer on a profile: the registry\'s reviewer default for its mirror account', async () => {
    expect(await A().makeReviewer(profile('res3arch'))).toEqual({ ok: true })
    const mirror = seed.accounts!.accounts.find((a) => a.legacyId === pid('res3arch'))!
    expect(api.providerAccounts.setReviewerDefault).toHaveBeenCalledWith({ providerId: PROFILES, accountId: mirror.id })
  })
})

describe('a registry account\'s actions', () => {
  it('Make inactive, Make active and Archive: setLifecycle; Archive reads its web session again', async () => {
    await A().setActive(registry(1), false)
    expect(api.providerAccounts.setLifecycle).toHaveBeenCalledWith({ accountId: rid(1), lifecycle: 'inactive' })
    await A().setActive(registry(1), true)
    expect(api.providerAccounts.setLifecycle).toHaveBeenLastCalledWith({ accountId: rid(1), lifecycle: 'active' })
    await A().remove(registry(1))
    expect(api.providerAccounts.setLifecycle).toHaveBeenLastCalledWith({ accountId: rid(1), lifecycle: 'archived' })
    expect(source.refreshWeb).toHaveBeenCalledWith(registry(1))
  })

  it('a lifecycle change refused for the tabs on it names them', async () => {
    api.providerAccounts.setLifecycle.mockResolvedValueOnce({ ok: false, code: 'consumers', sessions: ['s-1'] })
    const r = await A().setActive(registry(1), false)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.sessions).toEqual(['landing-page'])
  })

  it('Make default, Make reviewer, Check sign-in (its answer as a quiet note) and Sign out', async () => {
    await A().makeDefault(registry(1))
    expect(api.providerAccounts.setDefault).toHaveBeenCalledWith(rid(1))
    await A().makeReviewer(registry(1))
    expect(api.providerAccounts.setReviewerDefault).toHaveBeenCalledWith({ providerId: REGISTRY, accountId: rid(1) })
    const checked = await A().checkSignIn(registry(1))
    expect(api.providerAccounts.refreshStatus).toHaveBeenCalledWith(rid(1))
    expect(checked.ok && checked.note).toBeTruthy()
    await A().signOut(registry(1))
    expect(api.providerAccounts.logout).toHaveBeenCalledWith({ accountId: rid(1) })
  })

  it('chatgpt.com: the codexWeb store\'s sign-in and sign-out; an error is said with the site\'s name', async () => {
    expect(await A().webSignIn(registry(1))).toEqual({ ok: true })
    expect(api.codexWeb.signIn).toHaveBeenCalledWith(rid(1))
    api.codexWeb.signOut.mockResolvedValueOnce({ ok: false, error: 'Busy.' })
    expect(await A().webSignOut(registry(1))).toEqual({ ok: false, message: 'chatgpt.com: Busy.' })
  })

  it('Add account and Sign in again open the registry\'s own dialogs', async () => {
    await act(async () => { A().addAccount(REGISTRY) })
    expect(got!.dialog).toEqual({ kind: 'add', providerId: REGISTRY })
    await act(async () => { A().signInAgain(registry(1)) })
    expect(got!.dialog).toEqual({ kind: 'sign-in-again', accountId: rid(1) })
    expect(reauth).not.toHaveBeenCalled()
  })
})

describe('the page\'s own links', () => {
  it('Tokenomics, and Settings, Accounts for what it still manages', () => {
    A().openTokenomics()
    expect(nav.toTokenomics).toHaveBeenCalledTimes(1)
    const opened: unknown[] = []
    const on = (e: Event) => opened.push((e as CustomEvent).detail)
    window.addEventListener('app:openSettings', on)
    A().openAccountsSettings()
    window.removeEventListener('app:openSettings', on)
    expect(opened).toEqual([{ tab: 'accounts' }])
  })

  it('the sort and the provider filter are saved settings', () => {
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    A().setSort('weekly')
    A().setProvider(REGISTRY as never)
    expect(update).toHaveBeenCalledWith({ accountUsageSort: 'weekly' })
    expect(update).toHaveBeenCalledWith({ accountUsageProvider: REGISTRY })
  })

  it('a throw anywhere is a quiet refusal, never an unhandled rejection', async () => {
    api.providerAccounts.setDefault.mockRejectedValueOnce(new Error('x'))
    expect(await A().makeDefault(registry(1))).toEqual({ ok: false, message: 'That did not work; try again.' })
    api.accountWeb.openArtifacts.mockRejectedValueOnce(new Error('x'))
    expect(await A().openArtifacts(profile('w0rk'))).toEqual({ ok: false, message: 'That did not work; try again.' })
  })
})
