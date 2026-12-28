// @vitest-environment jsdom
//
// Every lane 1.1 action of the Accounts page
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
// 2.1.3-beta.31: a name or colour goes through
// the account's identity when it has one (the identity editor's path, now the
// details bar's in-place name and swatches), else the profile's own; the
// page's context and saved views are settings; the rare actions are the
// details bar's "...".
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsPageActions, AccountKey } from '../../../src/renderer/components/accounts/model'
import type { AccountsPageSource } from '../../../src/renderer/components/accounts/useAccountsPageData'
import type { AccountView, AccountsSnapshot, IdentityView } from '../../../src/shared/providers'
import { NOW, ownerSeed, pid, rid, registryKey, PROFILES, REGISTRY } from './fixtures/accounts-page-seeds'
import { sentencesIn } from './no-sentence-harness'
import { ACCOUNT_VIEWS_MAX } from '../../../src/shared/account-views'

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
    setAuthBrowser: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    status: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, detectedBrowsers: ['edge', 'chrome', 'firefox'] })),
    cancel: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
  },
  providerAccounts: {
    setLifecycle: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    setDefault: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    setReviewerDefault: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    refreshStatus: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: 'signed-in' })),
    logout: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true, state: 'signed-out' })),
    reconcileSignIn: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: 'signed-in' })),
    resolveConflict: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    updateIdentity: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
  },
  codexWeb: {
    signIn: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, state: { phase: 'done' } })),
    signOut: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
    status: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, web: { accountId: _id, status: 'none' } })),
    cancel: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
  },
  config: { save: vi.fn(async () => true) },
  // The dashboard's own channels (accountsApi.ts): the throwaway mark.
  accounts: {
    setThrowaway: vi.fn(async (_r: unknown): Promise<unknown> => ({ ok: true })),
    usageHistory: vi.fn(async () => []),
    sessions: vi.fn(async () => []),
  },
}
Object.defineProperty(window, 'electronAPI', { writable: true, configurable: true, value: api })

const { useAccountsPageActions } = await import('../../../src/renderer/components/accounts/useAccountsPageActions')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { AccountsPage, resetAccountsPageMemory } = await import('../../../src/renderer/components/accounts/AccountsPage')

const seed = ownerSeed()
const { initialOpen: _o, reloadProfiles: _r, ...data } = seed
const profile = (slug: string): AccountKey => ({ providerId: PROFILES, id: pid(slug), source: 'profile' })
const registry = (n: number): AccountKey => ({ providerId: REGISTRY, id: rid(n), source: 'registry' })

let container: HTMLDivElement
let root: Root
let got: { actions: AccountsPageActions; dialog: unknown; closeDialog: (which?: never) => void; openDialog: (d: never) => void } | null = null
const source: AccountsPageSource = { data, refreshProfile: vi.fn(async () => {}), refreshUsage: vi.fn(async () => null), refreshWeb: vi.fn(async () => {}), reload: vi.fn(), trackWebSignIn: vi.fn(), clearWebSignIn: vi.fn() }
const nav = { toSessions: vi.fn(), toTokenomics: vi.fn() }
function Probe() {
  const r = useAccountsPageActions(source, nav)
  got = { actions: r.actions, dialog: r.dialog, closeDialog: r.closeDialog as never, openDialog: r.openDialog as never }
  return null
}

beforeEach(async () => {
  for (const group of Object.values(api)) for (const f of Object.values(group)) (f as ReturnType<typeof vi.fn>).mockClear()
  addProfile.mockClear(); reauth.mockClear(); nav.toSessions.mockClear(); nav.toTokenomics.mockClear()
  ;(source.refreshProfile as ReturnType<typeof vi.fn>).mockClear(); (source.refreshWeb as ReturnType<typeof vi.fn>).mockClear(); (source.reload as ReturnType<typeof vi.fn>).mockClear(); (source.trackWebSignIn as ReturnType<typeof vi.fn>).mockClear(); (source.clearWebSignIn as ReturnType<typeof vi.fn>).mockClear()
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

// Owner, 12 Dec 2026: Refresh, through the page's source; its answer said
// in a few words when it is not a reading.
describe('Refresh', () => {
  it('asks the source for that account; a reading (or nothing left to read) is OK, anything else its few words', async () => {
    const ask = source.refreshUsage as ReturnType<typeof vi.fn>
    const answers: Array<[unknown, unknown]> = [
      [{ ok: true, outcome: 'read' }, { ok: true }],
      [{ ok: true, outcome: 'not-in-state' }, { ok: true }],
      [{ ok: true, outcome: 'sign-in-lapsed' }, { ok: false, message: 'Sign-in lapsed' }],
      [{ ok: true, outcome: 'too-soon' }, { ok: false, message: 'Tried just now' }],
      [{ ok: true, outcome: 'paused' }, { ok: false, message: 'Reads paused' }],
      [{ ok: true, outcome: 'unavailable' }, { ok: false, message: 'Not read' }],
      [{ ok: false, code: 'not-found', error: 'That account is not on this computer.' }, { ok: false, message: 'That account is not on this computer.' }],
    ]
    for (const [r, said] of answers) {
      ask.mockResolvedValueOnce(r)
      expect(await A().refreshUsage(profile('fam1ly'))).toEqual(said)
    }
    expect(ask).toHaveBeenCalledWith(profile('fam1ly'))
    ask.mockResolvedValueOnce(null)
    expect(await A().refreshUsage(registry(1))).toMatchObject({ ok: false })
  })
})

describe('a profile\'s actions', () => {
  it('Make inactive and Make active: accountProfiles.setActive, then the list again', async () => {
    expect(await A().setActive(profile('res3arch'), false)).toEqual({ ok: true })
    expect(api.accountProfiles.setActive).toHaveBeenCalledWith(pid('res3arch'), false)
    expect(useAccountProfilesStore.getState().hydrate).toHaveBeenCalled()
    expect(source.reload).toHaveBeenCalled()
  })

  it('a refusal for the tabs holding it names them, in main\'s words', async () => {
    api.accountProfiles.setActive.mockResolvedValueOnce({ ok: false, code: 'in-use', error: 'It is in use.', sessions: ['s-1'] })
    expect(await A().setActive(profile('stud10'), false)).toEqual({ ok: false, message: 'It is in use.', sessions: [{ id: 's-1', title: 'landing-page' }] })
    api.accountProfiles.setActive.mockResolvedValueOnce({ ok: false, error: 'Locked.' })
    expect(await A().setActive(profile('stud10'), false)).toEqual({ ok: false, message: 'Locked.' })
  })

  it('Remove: accountProfiles.delete; refused while in use, naming the tabs', async () => {
    expect(await A().remove(profile('res3arch'))).toEqual({ ok: true })
    expect(api.accountProfiles.delete).toHaveBeenCalledWith(pid('res3arch'))
    api.accountProfiles.delete.mockResolvedValueOnce({ ok: false, code: 'in-use', error: 'In use.', sessions: ['s-1'] })
    expect(await A().remove(profile('stud10'))).toEqual({ ok: false, message: 'In use.', sessions: [{ id: 's-1', title: 'landing-page' }] })
  })

  it('with an identity, the name and colour are the identity\'s, and the colour is mirrored to the settings override by email', async () => {
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    expect(await A().rename(profile('res3arch'), 'Lab two')).toBeNull()
    expect(api.providerAccounts.updateIdentity).toHaveBeenCalledWith(expect.objectContaining({ friendlyName: 'Lab two' }))
    expect(api.accountProfiles.rename).not.toHaveBeenCalled()
    expect(await A().recolour(profile('res3arch'), 'rose')).toBeNull()
    expect(api.providerAccounts.updateIdentity).toHaveBeenCalledWith(expect.objectContaining({ colourKey: 'rose' }))
    expect(update).toHaveBeenCalledWith({ accountColourOverrides: { 'r***@example.org': 'rose' } })
  })

  it('the name: accountProfiles.rename, main\'s reason back on a refusal; the colour: the settings override by email', async () => {
    // While the account list is not available, the profile\'s own.
    useProviderAccountsStore.setState({ snapshot: null, loaded: true })
    expect(await A().rename(profile('res3arch'), 'Lab two')).toBeNull()
    expect(api.accountProfiles.rename).toHaveBeenCalledWith(pid('res3arch'), 'Lab two')
    api.accountProfiles.rename.mockResolvedValueOnce({ ok: false, error: 'That name is taken.' })
    expect(await A().rename(profile('res3arch'), 'Work')).toBe('That name is taken.')
    // One with no reason says it did not work (AccountsPanel's editor did).
    api.accountProfiles.rename.mockResolvedValueOnce({ ok: false })
    expect(await A().rename(profile('res3arch'), 'Work')).toBe('Did not work')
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
    expect(alert.mock.calls[0][0]).toMatch(/^Not added: /)
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    // Main rejects with one sentence while the accounts list (profiles.json)
    // cannot be read; as the bridge hands a rejected call to the window, the
    // page shows that sentence alone and stays where it is (the Settings
    // button's own test said the same before the page took the button over).
    const SENTENCE = 'The accounts list (profiles.json) could not be read, so nothing was changed.'
    addProfile.mockRejectedValueOnce(new Error(`Error invoking remote method 'accountProfiles:create': Error: ${SENTENCE}`))
    A().addAccount(PROFILES)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(alert).toHaveBeenLastCalledWith(`Not added: ${SENTENCE}`)
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    alert.mockRestore()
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

  it('claude.ai in the in-app pane, when Settings chose it and a session on that account can host it; else the window, saying so', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'pane' }, isLoaded: true })
    useSessionStore.setState({ sessions: [{ id: 's-1', title: 'web', sessionType: 'local', provider: 'claude', profileId: pid('w0rk') }, { id: 's-9', title: 'api', sessionType: 'local', provider: 'claude', profileId: pid('res3arch') }] as never, activeSessionId: 's-1' } as never)
    const opened: unknown[] = []
    const on = (e: Event) => opened.push((e as CustomEvent).detail)
    window.addEventListener('app:openAccountPane', on)
    const r = await A().webSignIn(profile('res3arch'))
    window.removeEventListener('app:openAccountPane', on)
    expect(opened).toEqual([{ sessionId: 's-9', profileId: pid('res3arch') }])
    expect(api.accountWeb.signIn).not.toHaveBeenCalled()
    // Review F3: a state's few words; the sentence is the note's hover.
    expect(r).toEqual({ ok: true, note: 'Opened in pane', title: 'The sign-in opened in the browser pane of a session on this account. A pane opened for it closes by itself once you are signed in as this account, and this line updates itself.' })
    useSessionStore.setState({ sessions: [] } as never)
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: true, note: 'Opened in window', title: 'No open session runs on this account, so the sign-in window was used instead of the browser pane.' })
    expect(api.accountWeb.signIn).toHaveBeenCalledWith(pid('res3arch'))
  })

  it('the pane: the session in front on that account hosts it, SSH included (a local webview); a shell-only session never does (moved from Settings)', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'pane' }, isLoaded: true })
    const opened: unknown[] = []
    const on = (e: Event) => opened.push((e as CustomEvent).detail)
    window.addEventListener('app:openAccountPane', on)
    try {
      useSessionStore.setState({ sessions: [{ id: 's-one', sessionType: 'local', provider: 'claude', profileId: pid('res3arch') }, { id: 's-two', sessionType: 'local', provider: 'claude', profileId: pid('res3arch') }] as never, activeSessionId: 's-two' } as never)
      await A().webSignIn(profile('res3arch'))
      // By the account it is signed in as there.
      useAccountProfilesStore.setState({ profiles: [{ id: pid('res3arch'), name: 'Research', accountEmail: 'research@example.com' }] } as never)
      useSessionStore.setState({ sessions: [{ id: 's-ssh', sessionType: 'ssh', provider: 'claude', accountEmail: 'research@example.com' }, { id: 's-shell', sessionType: 'local', shellOnly: true }] as never, activeSessionId: 's-ssh' } as never)
      await A().webSignIn(profile('res3arch'))
      expect(opened).toEqual([{ sessionId: 's-two', profileId: pid('res3arch') }, { sessionId: 's-ssh', profileId: pid('res3arch') }])
      expect(api.accountWeb.signIn).not.toHaveBeenCalled()
      useSessionStore.setState({ sessions: [{ id: 's-shell', sessionType: 'local', shellOnly: true }] as never, activeSessionId: 's-shell' } as never)
      expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: true, note: 'Opened in window', title: 'No open session runs on this account, so the sign-in window was used instead of the browser pane.' })
      expect(opened).toHaveLength(2)
      expect(api.accountWeb.signIn).toHaveBeenCalledWith(pid('res3arch'))
    } finally {
      window.removeEventListener('app:openAccountPane', on)
    }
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
    expect(r.ok === false && r.sessions).toEqual([{ id: 's-1', title: 'landing-page' }])
  })

  it('Make default, Make reviewer, Check sign-in (its answer as a quiet note) and Sign out', async () => {
    await A().makeDefault(registry(1))
    expect(api.providerAccounts.setDefault).toHaveBeenCalledWith(rid(1))
    await A().makeReviewer(registry(1))
    expect(api.providerAccounts.setReviewerDefault).toHaveBeenCalledWith({ providerId: REGISTRY, accountId: rid(1) })
    const checked = await A().checkSignIn(registry(1))
    expect(api.providerAccounts.refreshStatus).toHaveBeenCalledWith(rid(1))
    // Review F3 (second round): the answer in a few words, the store's
    // sentence its hover.
    expect(checked).toEqual({ ok: true, note: 'Checked: signed in', title: 'Checked just now: signed in.', checked: 'signed-in' })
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

describe('lane 1.2: what the Settings rows did, bound for the line', () => {
  it('claude.ai: the line follows the sign-in while it runs, and stops following it however it ends', async () => {
    const track = source.trackWebSignIn as ReturnType<typeof vi.fn>
    const clear = source.clearWebSignIn as ReturnType<typeof vi.fn>
    await A().webSignIn(profile('res3arch'))
    expect(track.mock.calls).toEqual([[pid('res3arch')]])
    expect(clear.mock.calls).toEqual([[pid('res3arch')]])
    track.mockClear(); clear.mockClear()
    api.accountWeb.signIn.mockRejectedValueOnce(new Error('gone'))
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: false, message: 'Did not work' })
    expect(track.mock.calls).toEqual([[pid('res3arch')]])
    expect(clear.mock.calls).toEqual([[pid('res3arch')]])
  })

  // F7: main runs one claude.ai sign-in at a time. A second one, refused
  // while the first runs, ends by clearing its own following only.
  it("claude.ai: a second sign-in ending stops following itself, never the first one's", async () => {
    const clear = source.clearWebSignIn as ReturnType<typeof vi.fn>
    let finish: (v: unknown) => void = () => {}
    api.accountWeb.signIn.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    const first = A().webSignIn(profile('res3arch'))
    api.accountWeb.signIn.mockResolvedValueOnce({ ok: true, state: { phase: 'failed', error: 'Another sign-in is in progress.' } })
    expect(await A().webSignIn(profile('stud10'))).toEqual({ ok: false, message: 'Another sign-in is in progress.' })
    expect(clear.mock.calls).toEqual([[pid('stud10')]])
    finish({ ok: true, state: { phase: 'done' } })
    expect(await first).toEqual({ ok: true })
    expect(clear.mock.calls).toEqual([[pid('stud10')], [pid('res3arch')]])
  })

  it('claude.ai on an inactive account: the accounts are read again after its sign-in; an active one is not (#910)', async () => {
    const list = data.profiles.list!.map((p) => (p.id === pid('res3arch') ? { ...p, active: false } : p))
    const mine: AccountsPageSource = { ...source, data: { ...data, profiles: { ...data.profiles, list } } }
    let local: AccountsPageActions | null = null
    function Mine() { local = useAccountsPageActions(mine, nav).actions; return null }
    await act(async () => { root.render(<Mine />) })
    expect(await local!.webSignIn(profile('w0rk'))).toEqual({ ok: true })
    expect(source.reload).not.toHaveBeenCalled()
    expect(await local!.webSignIn(profile('res3arch'))).toEqual({ ok: true })
    expect(source.reload).toHaveBeenCalledTimes(1)
  })

  it.each(['pane', 'window'] as const)('a sign-in on the Accounts page moves no session, in the %s: every tab stays on its account (#910)', async (target) => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: target }, isLoaded: true })
    const tabs = [{ id: 's-1', sessionType: 'local', provider: 'claude', profileId: pid('w0rk') }, { id: 's-9', sessionType: 'local', provider: 'claude', profileId: pid('res3arch') }]
    useSessionStore.setState({ sessions: structuredClone(tabs) as never, activeSessionId: 's-1' } as never)
    try {
      await A().webSignIn(profile('res3arch'))
      await A().webSignIn(registry(1))
      expect(useSessionStore.getState().sessions).toEqual(tabs)
    } finally {
      useSessionStore.setState({ sessions: [] } as never)
    }
  })

  it("claude.ai: main's notice for the run is said on the line", async () => {
    api.accountWeb.signIn.mockResolvedValueOnce({ ok: true, state: { phase: 'done', notice: 'Opened in the sign-in window.' } })
    expect(await A().webSignIn(profile('res3arch'))).toEqual({ ok: true, note: 'Opened in the sign-in window.' })
  })

  it("an account's own pane choice from before #439 is honoured while Settings has none", async () => {
    const mine: AccountsPageSource = { ...source, data: { ...data, profiles: { ...data.profiles, webSignInMode: { [pid('res3arch')]: 'internal-pane' } } } }
    let local: AccountsPageActions | null = null
    function Mine() { local = useAccountsPageActions(mine, nav).actions; return null }
    await act(async () => { root.render(<Mine />) })
    useSessionStore.setState({ sessions: [] } as never)
    expect(await local!.webSignIn(profile('res3arch'))).toEqual({ ok: true, note: 'Opened in window', title: 'No open session runs on this account, so the sign-in window was used instead of the browser pane.' })
    // Settings' own choice, once made, wins.
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'window' }, isLoaded: true })
    expect(await local!.webSignIn(profile('res3arch'))).toEqual({ ok: true })
  })

  it('Cancel: claude.ai through accountWeb, chatgpt.com through its store, each for that account', async () => {
    A().webCancel(profile('w0rk'))
    A().webCancel(registry(1))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(api.accountWeb.cancel).toHaveBeenCalledWith(pid('w0rk'))
    expect(api.codexWeb.cancel).toHaveBeenCalledWith(rid(1))
  })

  it('the SSO browser: accountWeb.setAuthBrowser, then the line reads it again; detected browsers are the two it knows', async () => {
    expect(await A().setAuthBrowser(pid('w0rk'), 'chrome')).toEqual({ ok: true })
    expect(api.accountWeb.setAuthBrowser).toHaveBeenCalledWith({ profileId: pid('w0rk'), browser: 'chrome' })
    expect(source.refreshWeb).toHaveBeenCalledWith(profile('w0rk'))
    expect(await A().detectBrowsers(pid('w0rk'))).toEqual(['edge', 'chrome'])
    api.accountWeb.status.mockRejectedValueOnce(new Error('x'))
    expect(await A().detectBrowsers(pid('w0rk'))).toEqual([])
  })

  it('This is still my account: providerAccounts.reconcileSignIn', async () => {
    expect(await A().reconcileSignIn(registry(1))).toEqual({ ok: true })
    expect(api.providerAccounts.reconcileSignIn).toHaveBeenCalledWith(rid(1))
  })

  it("Sign out and Archive send this computer's acknowledgement only when the line asked for it", async () => {
    await A().signOut(registry(1))
    expect(api.providerAccounts.logout).toHaveBeenLastCalledWith({ accountId: rid(1) })
    await A().signOut(registry(1), true)
    expect(api.providerAccounts.logout).toHaveBeenLastCalledWith({ accountId: rid(1), acknowledgeExternal: true })
    await A().remove(registry(1), true)
    expect(api.providerAccounts.setLifecycle).toHaveBeenLastCalledWith({ accountId: rid(1), lifecycle: 'archived', acknowledgeExternal: true })
  })

  it("a Remove refused after its claude.ai sign-in was cleared keeps main's words beside the tabs", async () => {
    api.accountProfiles.delete.mockResolvedValueOnce({ ok: false, code: 'in-use-cleared', error: 'Its claude.ai sign-in was cleared.', sessions: ['s-1'], unnamed: 1 })
    expect(await A().remove(profile('stud10'))).toEqual({ ok: false, message: 'Its claude.ai sign-in was cleared.', sessions: [{ id: 's-1', title: 'landing-page' }], more: 1, messageToo: true })
  })

  it('a name or colour changed in two places: providerAccounts.resolveConflict with the side kept', async () => {
    const c = { identityId: 'ident-1', field: 'friendlyName' as const, providerId: PROFILES, legacyId: pid('w0rk'), registryValue: 'Work', legacyValue: 'Day job', detectedAt: 1 }
    expect(await A().resolveConflict(c, 'legacy')).toEqual({ ok: true })
    expect(api.providerAccounts.resolveConflict).toHaveBeenCalledWith({ identityId: 'ident-1', field: 'friendlyName', providerId: PROFILES, legacyId: pid('w0rk'), keep: 'legacy' })
  })

  it('Sign in again handing over to Add account: its own close never closes Add account (P3.3, as Settings kept them apart)', async () => {
    await act(async () => { A().signInAgain(registry(1)) })
    const again = got!.dialog
    const add = { kind: 'add', providerId: REGISTRY, resume: { accountId: 'acct-sep' } }
    await act(async () => { got!.openDialog(add as never) })
    await act(async () => { got!.closeDialog(again as never) })
    expect(got!.dialog).toEqual(add)
    await act(async () => { got!.closeDialog(add as never) })
    expect(got!.dialog).toBeNull()
    await act(async () => { A().addAccount(REGISTRY) })
    await act(async () => { got!.closeDialog() })
    expect(got!.dialog).toBeNull()
  })

  it(`"and N more" is main's unnamed count: a session and its own review add nothing; sign-ins add theirs (moved from Settings)`, async () => {
    api.providerAccounts.setLifecycle.mockResolvedValueOnce({ ok: false, code: 'consumers', message: 'x', consumers: 2, sessions: ['s-1'] })
    const two = await A().remove(registry(1))
    expect(two.ok === false && two.sessions).toEqual([{ id: 's-1', title: 'landing-page' }])
    expect(two.ok === false && two.more).toBeUndefined()
    api.providerAccounts.setLifecycle.mockResolvedValueOnce({ ok: false, code: 'consumers', message: 'x', consumers: 4, sessions: ['s-1'], unnamed: 2 })
    const four = await A().remove(registry(1))
    expect(four.ok === false && four.more).toBe(2)
  })

  it(`with none of the holding tabs open here, the count in main's words and no Go to (moved from Settings)`, async () => {
    api.providerAccounts.setLifecycle.mockResolvedValueOnce({ ok: false, code: 'consumers', message: 'x', consumers: 2, sessions: ['s-elsewhere'] })
    const r = await A().remove(registry(1))
    expect(r).toEqual({ ok: false, message: 'This account is in use (2).' })
  })

  it("a Codex account's CLI Sign out never clears its chatgpt.com sign-in; an archive, refused or not, reads that sign-in afresh (moved from Settings)", async () => {
    await A().signOut(registry(1))
    expect(api.providerAccounts.logout).toHaveBeenCalled()
    expect(api.codexWeb.signOut).not.toHaveBeenCalled()
    api.providerAccounts.setLifecycle.mockResolvedValueOnce({ ok: false, code: 'lifecycle', message: 'refused' })
    await A().remove(registry(1))
    expect(source.refreshWeb).toHaveBeenCalledWith(registry(1))
  })

  it('Go to: the app-wide Go to event for that tab', () => {
    const went: unknown[] = []
    const on = (e: Event) => went.push((e as CustomEvent).detail)
    window.addEventListener('app:goToSession', on)
    A().goToSession('s-1')
    window.removeEventListener('app:goToSession', on)
    expect(went).toEqual([{ sessionId: 's-1', partner: false }])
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

  it('the context and the saved views are saved settings', async () => {
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    A().setContext({ kind: 'all', providerId: REGISTRY })
    expect(update).toHaveBeenCalledWith({ accountContext: { kind: 'all', providerId: REGISTRY } })
    const view = { id: 'v-0123456789abcdef', name: 'Spare', rules: [{ kind: 'inUse' as const, is: false }] }
    expect(await A().saveView(view)).toBeNull()
    expect(update).toHaveBeenCalledWith({ accountViews: [view] })
  })

  it('a view that could not be deleted says so (never an unhandled rejection)', async () => {
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings')
    update.mockClear()
    update.mockRejectedValueOnce(new Error('EBUSY'))
    expect(await A().deleteView('v-0123456789abcdef')).toBe('Not deleted')
    update.mockResolvedValueOnce(undefined as never)
    expect(await A().deleteView('v-0123456789abcdef')).toBeNull()
    expect(update).toHaveBeenCalledTimes(2)
  })

  it('a throw anywhere is a quiet refusal, never an unhandled rejection', async () => {
    api.providerAccounts.setDefault.mockRejectedValueOnce(new Error('x'))
    // The registry store's own words for a throw (providerAccountsStore.ts,
    // not this page's), then this page's own.
    expect(await A().makeDefault(registry(1))).toEqual({ ok: false, message: 'That did not work; try again.' })
    api.accountWeb.openArtifacts.mockRejectedValueOnce(new Error('x'))
    expect(await A().openArtifacts(profile('w0rk'))).toEqual({ ok: false, message: 'Did not work' })
  })
})

// F8: Make default, where the registry makes an account the default: active,
// not blocked, not already the default (the Settings row's rule).
describe("a registry account's Make default", () => {
  async function menuOf(over: Partial<AccountView>): Promise<string[]> {
    const accounts = seed.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, isProviderDefault: false, ...over } : a))
    await act(async () => { root.render(<AccountsPage data={{ ...data, accounts: { ...seed.accounts!, accounts }, context: { kind: 'all' } }} actions={A()} />) })
    const row = [...container.querySelectorAll<HTMLElement>('[data-testid="accounts-row"]')].find((r) => r.dataset.accountKey === registryKey(1))!
    // Its details, then the "..." in their head.
    await act(async () => { row.click() })
    await act(async () => { document.body.querySelector<HTMLElement>('[data-testid="accounts-bar-menu"]')!.click() })
    return [...document.body.querySelectorAll<HTMLElement>('[data-testid^="accounts-bar-menu-"]')].map((e) => e.dataset.testid!.slice('accounts-bar-menu-'.length))
  }

  it('is offered on an active account that is not blocked and not the default', async () => {
    expect(await menuOf({})).toContain('make-default')
  })

  it('is not offered on an inactive account', async () => {
    const keys = await menuOf({ lifecycle: 'inactive' })
    expect(keys).toContain('archive')
    expect(keys).not.toContain('make-default')
  })

  it('is not offered on a blocked account', async () => {
    const keys = await menuOf({ operationalState: 'blocked' })
    expect(keys.length).toBeGreaterThan(0)
    expect(keys).not.toContain('make-default')
  })
})

// F11: the page's actions are one object for its life; each reads the
// newest source and navigation it was handed.
describe("the page's actions", () => {
  it('stay one object across renders, and read the newest source and navigation', async () => {
    const seen: AccountsPageActions[] = []
    function Twice({ s, n }: { s: AccountsPageSource; n: typeof nav }) {
      seen.push(useAccountsPageActions(s, n).actions)
      return null
    }
    const first = { ...source, trackWebSignIn: vi.fn(), clearWebSignIn: vi.fn() }
    const nav1 = { toSessions: vi.fn(), toTokenomics: vi.fn() }
    await act(async () => { root.render(<Twice s={first} n={nav1} />) })
    const second = { ...source, trackWebSignIn: vi.fn(), clearWebSignIn: vi.fn() }
    const nav2 = { toSessions: vi.fn(), toTokenomics: vi.fn() }
    await act(async () => { root.render(<Twice s={second} n={nav2} />) })
    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(seen[seen.length - 1]).toBe(seen[0])
    seen[0].openTokenomics()
    expect(nav2.toTokenomics).toHaveBeenCalledTimes(1)
    expect(nav1.toTokenomics).not.toHaveBeenCalled()
    await seen[0].webSignIn(profile('res3arch'))
    expect(second.trackWebSignIn).toHaveBeenCalledWith(pid('res3arch'))
    expect(second.clearWebSignIn).toHaveBeenCalledWith(pid('res3arch'))
    expect(first.trackWebSignIn).not.toHaveBeenCalled()
  })
})

// The right bar's add mode (#534 point 7) for a provider whose own sign-in
// adds the account (AddProviderAccountDialog, which asks for a name and a
// colour again, or links the account into an identity that is there). The
// bar's choices fill only what the dialog left at its defaults, and never
// touch an identity the account was linked into (review BLOCKER, L2 fix
// round).
describe("the bar's add for a provider whose own sign-in adds the account", () => {
  const snap = (): AccountsSnapshot => seed.accounts!
  /** The snapshot once the dialog has added account 7 on `identity`
   *  (`fresh`: an identity the dialog made for it). */
  const landed = (identity: IdentityView, fresh: boolean): AccountsSnapshot => {
    const build = snap().accounts.find((a) => a.id === rid(1))!
    return {
      ...snap(),
      identities: fresh ? [...snap().identities, identity] : snap().identities,
      accounts: [...snap().accounts, { ...build, id: rid(7), identityId: identity.id, isProviderDefault: false }],
    }
  }
  // The seed's identities use all ten colours, so the dialog picks the first
  // ('slate-blue'); its provider's other accounts are Build and two archived
  // ones with no name, so main's default name is "Codex 4".
  const DIALOG_COLOUR = 'slate-blue'
  const DEFAULT_NAME = 'Codex 4'
  const fresh = (over: Partial<IdentityView> = {}): IdentityView => ({ id: 'ident-c0de0007', friendlyName: DEFAULT_NAME, colourKey: DIALOG_COLOUR, ...over })
  const hydrate = useProviderAccountsStore.getState().hydrate
  beforeEach(() => { useProviderAccountsStore.setState({ hydrate: vi.fn(async () => {}) } as never) })
  afterEach(() => { useProviderAccountsStore.setState({ hydrate } as never) })
  async function addThenLand(choice: Parameters<AccountsPageActions['addWith']>[1], next: AccountsSnapshot) {
    let why: string | null = 'not called'
    await act(async () => { why = await A().addWith(REGISTRY, choice) })
    expect(why).toBeNull()
    expect(got!.dialog).toEqual({ kind: 'add', providerId: REGISTRY })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: next }) })
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  }

  it('an account linked into an identity that was there leaves that identity as it was; its throwaway mark is still written', async () => {
    const build = snap().identities.find((i) => i.friendlyName === 'Build')!
    await addThenLand({ name: 'Spare', colourKey: 'pink', throwaway: true, until: '2026-12-20' }, landed(build, false))
    expect(api.providerAccounts.updateIdentity).not.toHaveBeenCalled()
    expect(api.accounts.setThrowaway).toHaveBeenCalledWith({ source: 'registry', id: rid(7), throwaway: true, throwawayUntil: '2026-12-20' })
  })

  it("a new identity left at the dialog's defaults takes the bar's name and colour", async () => {
    await addThenLand({ name: 'Spare', colourKey: 'pink', throwaway: false }, landed(fresh(), true))
    expect(api.providerAccounts.updateIdentity).toHaveBeenCalledTimes(1)
    expect(api.providerAccounts.updateIdentity).toHaveBeenCalledWith({ identityId: 'ident-c0de0007', friendlyName: 'Spare', colourKey: 'pink' })
    expect(api.accounts.setThrowaway).not.toHaveBeenCalled()
  })

  it('a name and a colour typed in the dialog are kept', async () => {
    await addThenLand({ name: 'Spare', colourKey: 'pink', throwaway: false }, landed(fresh({ friendlyName: 'Mine', colourKey: 'rose' }), true))
    expect(api.providerAccounts.updateIdentity).not.toHaveBeenCalled()
  })

  it("the bar's own default name is never written as a rename, so the account keeps its default-name mark", async () => {
    await addThenLand({ name: DEFAULT_NAME, nameIsDefault: true, colourKey: 'pink', throwaway: false }, landed(fresh(), true))
    expect(api.providerAccounts.updateIdentity).toHaveBeenCalledTimes(1)
    expect(api.providerAccounts.updateIdentity.mock.calls[0][0]).toEqual({ identityId: 'ident-c0de0007', colourKey: 'pink' })
  })
})

// 2.1.3-beta.40 (the Accounts harness chips): with one assistant's chip
// pressed, an add for the other lets the chip go, so the new card is not
// filtered out. For a provider whose own sign-in adds the account, that is
// where the account is found (pendingAdd), not where the sign-in opens: a
// sign-in left without an account keeps the chip. Through the page's real
// onAdd and the real actions (the page's own fakes answer addWith at once).
describe("the bar's add with an assistant's chip pressed: the chip is let go where the account is added", () => {
  const hydrate = useProviderAccountsStore.getState().hydrate
  const CLAUDE_CHIP = 'accounts-harness-filter-claude'
  let update: ReturnType<typeof vi.spyOn>
  function Host() {
    const r = useAccountsPageActions(source, nav)
    got = { actions: r.actions, dialog: r.dialog, closeDialog: r.closeDialog as never, openDialog: r.openDialog as never }
    return <AccountsPage data={data} actions={r.actions} />
  }
  const q = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  const press = async (testId: string) => {
    await act(async () => { q(testId)!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
  }
  const pressed = (testId: string) => q(testId)?.getAttribute('aria-pressed')
  /** The context the page last saved (setContext writes accountContext). */
  const saved = () => update.mock.calls.map((c) => c[0] as { accountContext?: unknown }).filter((c) => 'accountContext' in c).at(-1)?.accountContext
  /** The registry's snapshot once the sign-in has added an account to Build's identity. */
  const landed = (): AccountsSnapshot => {
    const s = seed.accounts!
    const build = s.accounts.find((a) => a.id === rid(1))!
    return { ...s, accounts: [...s.accounts, { ...build, id: rid(7), isProviderDefault: false }] }
  }
  const land = async () => {
    await act(async () => { useProviderAccountsStore.setState({ snapshot: landed() }) })
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  }
  const CHOICE = { name: 'Spare', colourKey: 'pink' as const, throwaway: false }
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    resetAccountsPageMemory()
    useProviderAccountsStore.setState({ hydrate: vi.fn(async () => {}) } as never)
    update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    await act(async () => { root.render(<Host />) })
    await act(async () => { await Promise.resolve() })
  })
  afterEach(() => {
    update.mockRestore()
    useProviderAccountsStore.setState({ hydrate } as never)
    vi.useRealTimers()
  })

  it("a registry provider's sign-in opens: the chip stays pressed and nothing is saved; the account lands: the chip is let go and the saved filter cleared", async () => {
    await press(CLAUDE_CHIP)
    expect(pressed(CLAUDE_CHIP)).toBe('true')
    expect(saved()).toEqual({ kind: 'availability', providerId: 'claude' })
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await press('accounts-add-sign-in')
    expect(got!.dialog).toEqual({ kind: 'add', providerId: REGISTRY })
    expect(q('accounts-bar-host')).toBeNull()
    // The sign-in is open and has added nothing: the filter is as it was.
    expect(pressed(CLAUDE_CHIP)).toBe('true')
    expect(saved()).toEqual({ kind: 'availability', providerId: 'claude' })
    await land()
    expect(pressed(CLAUDE_CHIP)).toBe('false')
    expect(saved()).toEqual({ kind: 'availability' })
  })

  it('a sign-in left without an account keeps the chip pressed and the saved filter', async () => {
    await press(CLAUDE_CHIP)
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await press('accounts-add-sign-in')
    expect(got!.dialog).toEqual({ kind: 'add', providerId: REGISTRY })
    await act(async () => { got!.closeDialog() })
    expect(got!.dialog).toBeNull()
    expect(pressed(CLAUDE_CHIP)).toBe('true')
    expect(saved()).toEqual({ kind: 'availability', providerId: 'claude' })
  })

  it('the third argument of addWith: not called when the sign-in opens, once when its account lands, never for a sign-in left past its grace', async () => {
    const added = vi.fn()
    let why: string | null = 'not called'
    await act(async () => { why = await A().addWith(REGISTRY, CHOICE, added) })
    expect(why).toBeNull()
    expect(added).not.toHaveBeenCalled()
    await land()
    expect(added).toHaveBeenCalledTimes(1)
    // The same add's later arrivals do not call it again.
    await act(async () => { useProviderAccountsStore.setState({ snapshot: { ...landed(), accounts: [...landed().accounts, { ...landed().accounts[0], id: rid(8) }] } }) })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(added).toHaveBeenCalledTimes(1)
  })

  it('an add whose sign-in was left: once its grace has passed, an account that lands is not that add', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
    const added = vi.fn()
    await act(async () => { await A().addWith(REGISTRY, CHOICE, added) })
    await act(async () => { got!.closeDialog() })
    await act(async () => { await vi.advanceTimersByTimeAsync(10_001) })
    await land()
    expect(added).not.toHaveBeenCalled()
  })

  it('a Claude Code profile: the chip for the other assistant is let go as the profile is made, before the answer; a failed add leaves it', async () => {
    await press('accounts-harness-filter-codex')
    expect(saved()).toEqual({ kind: 'availability', providerId: 'codex' })
    await press('accounts-add')
    await press('accounts-add-provider-claude')
    addProfile.mockRejectedValueOnce(new Error('The accounts list could not be read.'))
    addProfile.mockResolvedValueOnce({ profile: { id: 'profile-n3w', name: 'Spare', accountEmail: '', createdAt: 0 }, sessionId: 's-new' } as never)
    await press('accounts-add-sign-in')
    // Refused: nothing was made, so the chip stays and the bar stays open.
    expect(pressed('accounts-harness-filter-codex')).toBe('true')
    expect(saved()).toEqual({ kind: 'availability', providerId: 'codex' })
    expect(q('accounts-bar-host')).not.toBeNull()
    await press('accounts-add-sign-in')
    expect(addProfile).toHaveBeenCalledTimes(2)
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    expect(pressed('accounts-harness-filter-codex')).toBe('false')
    expect(saved()).toEqual({ kind: 'availability' })
    expect(q('accounts-bar-host')).toBeNull()
  })
})

// The bar's add for a Claude Code account, and the throwaway mark (review
// MAJOR, L2 fix round): the exact requests, and what is read again after.
describe("the bar's add for a Claude Code account, and the throwaway mark", () => {
  const added = { id: 'profile-n3w', name: 'Spare', accountEmail: '', createdAt: 0 }
  it('a new profile with the name, its throwaway mark, the list again, then the sessions; its colour once its sign-in gives it an email', async () => {
    addProfile.mockResolvedValueOnce({ profile: added, sessionId: 's-new' } as never)
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings').mockResolvedValue(undefined as never)
    update.mockClear()
    let why: string | null = 'not called'
    await act(async () => { why = await A().addWith(PROFILES, { name: 'Spare', colourKey: 'pink', throwaway: true, until: '2026-12-20' }) })
    expect(why).toBeNull()
    expect(addProfile).toHaveBeenCalledWith('Spare')
    expect(api.accounts.setThrowaway).toHaveBeenCalledWith({ source: 'profile', id: 'profile-n3w', throwaway: true, throwawayUntil: '2026-12-20' })
    expect(useAccountProfilesStore.getState().hydrate).toHaveBeenCalled()
    expect(source.reload).toHaveBeenCalled()
    expect(nav.toSessions).toHaveBeenCalledTimes(1)
    // No email yet: no colour is written.
    expect(update).not.toHaveBeenCalled()
    const before = source.data
    try {
      source.data = { ...before, profiles: { ...before.profiles, list: [...(before.profiles.list ?? []), { ...added, accountEmail: 'n***@example.com' }] } }
      await act(async () => { root.render(<Probe />) })
      expect(update).toHaveBeenCalledWith({ accountColourOverrides: expect.objectContaining({ 'n***@example.com': 'pink' }) })
    } finally { source.data = before }
  })

  it("the bar's own default name is left to main, which gives the account the default name and its mark", async () => {
    addProfile.mockResolvedValueOnce({ profile: added, sessionId: 's-new' } as never)
    await act(async () => { await A().addWith(PROFILES, { name: 'Claude Code 11', nameIsDefault: true, colourKey: 'pink', throwaway: false }) })
    expect(addProfile).toHaveBeenCalledWith(undefined)
    expect(api.accounts.setThrowaway).not.toHaveBeenCalled()
  })

  it('setThrowaway: the exact request, then the list it lives in is read again; a refusal is said and reads nothing', async () => {
    const hydrate = useProviderAccountsStore.getState().hydrate
    const registryHydrate = vi.fn(async () => {})
    useProviderAccountsStore.setState({ hydrate: registryHydrate } as never)
    try {
      expect(await A().setThrowaway(profile('res3arch'), true, '2026-12-09')).toBeNull()
      expect(api.accounts.setThrowaway).toHaveBeenLastCalledWith({ source: 'profile', id: pid('res3arch'), throwaway: true, throwawayUntil: '2026-12-09' })
      expect(useAccountProfilesStore.getState().hydrate).toHaveBeenCalledTimes(1)
      expect(source.reload).toHaveBeenCalledTimes(1)
      expect(registryHydrate).not.toHaveBeenCalled()
      expect(await A().setThrowaway(registry(1), false)).toBeNull()
      expect(api.accounts.setThrowaway).toHaveBeenLastCalledWith({ source: 'registry', id: rid(1), throwaway: false })
      expect(registryHydrate).toHaveBeenCalledTimes(1)
      api.accounts.setThrowaway.mockResolvedValueOnce({ ok: false, error: 'No such account.' })
      expect(await A().setThrowaway(registry(1), true)).toBe('No such account.')
      expect(api.accounts.setThrowaway).toHaveBeenLastCalledWith({ source: 'registry', id: rid(1), throwaway: true })
      expect(registryHydrate).toHaveBeenCalledTimes(1)
    } finally { useProviderAccountsStore.setState({ hydrate } as never) }
  })
})

// Review F3 (lane L7 fix round): what the actions say themselves is a state
// and a few words from the words file, never a sentence; a reason the system
// gave is drawn as data. Through the real actions, on the real page.
describe('a failed save, add and delete: the real actions, drawn with no sentence', () => {
  const bar = () => document.body.querySelector<HTMLElement>('[data-testid="accounts-bar"]')!
  const q = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  const press = async (testId: string) => { await act(async () => { q(testId)!.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
  const names = (seed.profiles.list ?? []).flatMap((p) => [p.name, p.accountEmail ?? ''])
  const typeIn = async (testId: string, value: string) => {
    const el = q(testId) as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
  }

  it('the answers they word themselves: a state and a few words', async () => {
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings')
    update.mockRejectedValueOnce(new Error('EBUSY'))
    const saved = await A().saveView({ id: 'v-0123456789abcdef', name: 'Spare', rules: [] })
    update.mockRejectedValueOnce(new Error('EBUSY'))
    const deleted = await A().deleteView('v-0123456789abcdef')
    const before = source.data
    let capped: string | null
    try {
      source.data = { ...before, views: Array.from({ length: ACCOUNT_VIEWS_MAX }, (_, i) => ({ id: `v-${i}`, name: `V${i}`, rules: [] })) }
      capped = await A().saveView({ id: 'v-new', name: 'One more', rules: [] })
    } finally { source.data = before }
    expect([saved, deleted, capped]).toEqual(['Not saved', 'Not deleted', `${ACCOUNT_VIEWS_MAX} views at most`])
    for (const w of [saved, deleted, capped]) {
      const p = document.createElement('p'); p.textContent = w
      expect(sentencesIn(p), w!).toEqual([])
    }
    // An add that failed: the reason the system gave, which the panel draws
    // as data after its own "Not added".
    addProfile.mockRejectedValueOnce(new Error("Error invoking remote method 'accountProfiles:create': Error: The accounts list (profiles.json) could not be read, so nothing was changed."))
    expect(await A().addWith(PROFILES, { name: 'Spare', colourKey: 'pink', throwaway: false })).toBe('The accounts list (profiles.json) could not be read, so nothing was changed.')
  })

  it('drawn in the bar: Not saved, Not added (its reason as data) and Not deleted', async () => {
    const view = { id: 'v-0123456789abcdef', name: 'Spare ones', rules: [{ kind: 'throwaway' as const, is: true }] }
    const before = source.data
    source.data = { ...before, views: [view] }
    const update = vi.spyOn(useSettingsStore.getState(), 'updateSettings')
    try {
      await act(async () => { root.render(<AccountsPage data={{ ...data, views: [view], context: { kind: 'view', viewId: view.id } }} actions={A()} />) })
      // A saved view that could not be deleted.
      await press('accounts-context-view-v-0123456789abcdef')
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
      update.mockRejectedValueOnce(new Error('EBUSY'))
      try { await press('accounts-view-delete') } finally { confirm.mockRestore() }
      expect(q('accounts-view-error')!.textContent).toBe('Not deleted')
      expect(sentencesIn(bar(), names)).toEqual([])
      await press('accounts-view-cancel')
      // A new view that could not be saved.
      await press('accounts-new-view')
      await typeIn('accounts-view-name', 'Lab ones')
      update.mockRejectedValueOnce(new Error('EBUSY'))
      await press('accounts-view-save')
      expect(q('accounts-view-error')!.textContent).toBe('Not saved')
      expect(sentencesIn(bar(), names)).toEqual([])
      await press('accounts-view-cancel')
      // An account that could not be added: "Not added", then the reason.
      await press('accounts-add')
      addProfile.mockRejectedValueOnce(new Error("Error invoking remote method 'accountProfiles:create': Error: The accounts list (profiles.json) could not be read, so nothing was changed."))
      await press('accounts-add-sign-in')
      expect(q('accounts-add-error')!.firstElementChild!.textContent).toBe('Not added')
      const reason = q('accounts-add-error-reason')!
      expect(reason.textContent).toBe('The accounts list (profiles.json) could not be read, so nothing was changed.')
      expect(reason.title).toBe(reason.textContent)
      expect(sentencesIn(bar(), names)).toEqual([])
    } finally { source.data = before; update.mockRestore() }
  })
})

// 2.1.3-beta.43 (lane WEBS43): a web sign-in starts only once this computer's
// key store has answered. Where it does not, the row says the first sentence,
// quietly, and nothing opens.
describe('the key store does not answer', () => {
  const SENTENCE = "This computer's key store did not answer, so the page stays closed."
  const stands = { value: 'refused' }
  beforeEach(() => { stands.value = 'refused'; (api as Record<string, unknown>).webview = { askKeyStore: vi.fn(async () => stands.value) } })
  afterEach(() => { delete (api as Record<string, unknown>).webview })

  it('a claude.ai or chatgpt.com sign-in and Open my artifacts answer with the sentence and start nothing', async () => {
    for (const answer of ['refused', 'waiting']) {
      stands.value = answer
      for (const ask of [() => A().webSignIn(profile('res3arch')), () => A().webSignIn(registry(1)), () => A().openArtifacts(profile('w0rk'))]) {
        expect(await ask()).toEqual({ ok: true, note: SENTENCE })
      }
    }
    expect(api.accountWeb.signIn).not.toHaveBeenCalled()
    expect(api.codexWeb.signIn).not.toHaveBeenCalled()
    expect(api.accountWeb.openArtifacts).not.toHaveBeenCalled()
    expect(source.trackWebSignIn).not.toHaveBeenCalled()
  })
})
