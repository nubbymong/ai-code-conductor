// @vitest-environment jsdom
/**
 * The two dialogs an account's actions open on the Accounts page:
 * Add account and Sign in again, as Settings,
 * Accounts opened them before lane 1.2 moved its rows to the page. Driven
 * through AccountsDialogs, the page's own host, with
 * window.electronAPI.providerAccounts mocked. Dialogs portal to
 * document.body, so every query here is on the document.
 *
 * Verifies:
 *   - Add account: the API key through sendSecret only; output and cancel;
 *     the cancel race while beginSetup is in flight; the unmount abandon;
 *     linking to an existing identity; the methods offered; while Codex is
 *     not answered, the yes goes first;
 *   - Sign in again: the same-account question (a required choice of two,
 *     neither chosen), the method family, the API key path
 *     and its cancel race, refusals, and "A different account" handing over
 *     to Add account.
 * When each is offered is the line's (accounts-line-parity.test.tsx and
 * accounts-page.test.tsx).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, AccountView, ProviderInstallationView, SignInOutputEvent } from '../../../src/shared/providers'
import type { AccountProfile } from '../../../src/shared/account-types'
import { useProviderAccountsStore, canOfferSignInAgain, signInPhaseText, notCarriedOverText } from '../../../src/renderer/stores/providerAccountsStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { registerRendererProvider, _resetRendererProviderRegistryForTest } from '../../../src/renderer/providers/core'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { claudeDescriptor } from '../../../src/renderer/providers/claude'
import { codexDescriptor } from '../../../src/renderer/providers/codex'

// The saved on/off the Providers switch writes after main agrees.
const updateSettings = vi.fn(() => Promise.resolve())

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// ---------------------------------------------------------------------------
// Electron API mock

let signInOutput: ((e: SignInOutputEvent) => void) | null = null
const ok = () => Promise.resolve({ ok: true })
const pa = {
  snapshot: vi.fn(),
  onChanged: vi.fn(() => () => {}),
  discover: vi.fn(ok),
  installRecipes: vi.fn(),
  setEnabled: vi.fn(ok),
  beginSetup: vi.fn(),
  issueSecretHandle: vi.fn(),
  sendSecret: vi.fn(),
  signIn: vi.fn(),
  signInAgain: vi.fn(),
  onSignInOutput: vi.fn((cb: (e: SignInOutputEvent) => void) => { signInOutput = cb; return () => { signInOutput = null } }),
  cancelSignIn: vi.fn(ok),
  completeSetup: vi.fn(),
  abandonSetup: vi.fn(ok),
  refreshStatus: vi.fn(ok),
  logout: vi.fn(ok),
  setLifecycle: vi.fn(ok),
  setDefault: vi.fn(ok),
  updateIdentity: vi.fn(ok),
  adoptExternal: vi.fn(ok),
  probeExternal: vi.fn(ok),
  reconcileSignIn: vi.fn(ok),
  resolveConflict: vi.fn(ok),
  setReviewerDefault: vi.fn(ok),
}

;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  providerAccounts: pa,
  accountProfiles: {
    list: vi.fn().mockResolvedValue([]),
    delete: vi.fn().mockResolvedValue({ ok: true }),
    rename: vi.fn().mockResolvedValue({ ok: true }),
    setActive: vi.fn().mockResolvedValue({ ok: true }),
    globalEmail: vi.fn().mockResolvedValue(null),
    create: vi.fn(),
    refreshIdentity: vi.fn().mockResolvedValue(null),
    managedLaunchReports: vi.fn().mockResolvedValue([]),
  },
  config: { save: vi.fn().mockResolvedValue(undefined) },
  // AccountsPanel renders AccountWebSession per Claude account; not under test.
  accountWeb: {
    status: vi.fn().mockResolvedValue({ ok: false, error: 'not under test' }),
    signIn: vi.fn().mockResolvedValue({ ok: false, error: 'not under test' }),
    signInState: vi.fn().mockResolvedValue({ ok: true, state: { phase: 'idle' } }),
    cancel: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue({ ok: true }),
    openArtifacts: vi.fn().mockResolvedValue({ ok: true }),
    setAuthMethod: vi.fn().mockResolvedValue({ ok: true }),
    setAuthBrowser: vi.fn().mockResolvedValue({ ok: true }),
  },
}

const { AccountsDialogs } = await import('../../../src/renderer/components/accounts/AccountsRoute')
type AccountsDialog = import('../../../src/renderer/components/accounts/useAccountsPageActions').AccountsDialog

// ---------------------------------------------------------------------------
// Fixture

function provider(over: Partial<ProviderInstallationView> & Pick<ProviderInstallationView, 'providerId' | 'displayName'>): ProviderInstallationView {
  const cap = { enabled: true, labelExperimental: false }
  return {
    enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported', managedAccounts: over.providerId === 'codex',
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
    ...over,
  }
}

function account(over: Partial<AccountView> & Pick<AccountView, 'id' | 'providerId' | 'identityId'>): AccountView {
  return {
    lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
    ...over,
  }
}

const work = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', providerLabel: 'alex@work.example', planLabel: 'ChatGPT Plus', isProviderDefault: true })
const personal = account({ id: 'acc-personal', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', isReviewerDefault: true, authMethod: 'apiKey' })
const local = account({ id: 'acc-local', providerId: 'codex', identityId: 'id-ext', providerLabel: 'alex@example.com', external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only' })
const old = account({ id: 'acc-old', providerId: 'codex', identityId: 'id-old', providerLabel: 'alex@old.example', operationalState: 'blocked' })
const parked = account({ id: 'acc-parked', providerId: 'codex', identityId: 'id-parked', lifecycle: 'inactive' })
const unv = account({ id: 'acc-unv', providerId: 'codex', identityId: 'id-unv', unverified: true, identityAssurance: 'realm-only' })
const refused = account({ id: 'acc-refused', providerId: 'codex', identityId: 'id-refused', reviewRefusal: { reason: 'unknown', message: 'm' } })
const gone = account({ id: 'acc-gone', providerId: 'codex', identityId: 'id-gone', lifecycle: 'archived' })
const claudeMain = account({ id: 'acc-claude-main', providerId: 'claude', identityId: 'id-me', legacyId: 'profile-primary', legacyLinked: true, isProviderDefault: true })
const claudeHome = account({ id: 'acc-claude-home', providerId: 'claude', identityId: 'id-home', legacyId: 'profile-home', legacyLinked: true })

function snapshot(over: Partial<AccountsSnapshot> = {}): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code', version: '2.1.281', review: { ready: true, accountId: claudeMain.id, source: 'provider-default' } }),
      provider({ providerId: 'codex', displayName: 'Codex', version: '0.155.1', review: { ready: true, accountId: personal.id, source: 'reviewer-default' } }),
    ],
    identities: [
      { id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' },
      { id: 'id-personal', friendlyName: 'Personal', colourKey: 'pink' },
      { id: 'id-ext', friendlyName: 'External Codex sign-in (account unverified)', colourKey: 'slate-blue' },
      { id: 'id-old', friendlyName: 'Old', colourKey: 'rose' },
      { id: 'id-parked', friendlyName: 'Parked', colourKey: 'plum' },
      { id: 'id-unv', friendlyName: 'Unvouched', colourKey: 'violet' },
      { id: 'id-refused', friendlyName: 'Refused', colourKey: 'orchid' },
      { id: 'id-gone', friendlyName: 'Gone', colourKey: 'plum' },
      { id: 'id-me', friendlyName: 'Me', colourKey: 'mauve' },
      { id: 'id-home', friendlyName: 'Home', colourKey: 'lavender' },
    ],
    groups: [],
    accounts: [work, personal, local, old, parked, unv, refused, gone, claudeMain, claudeHome],
    pendingSetups: [],
    // As main sends it with no CODEX_HOME set.
    externalDefaults: [{ providerId: 'codex', home: '~/.codex' }],
    conflicts: [],
    reviewerNotices: [],
    ...over,
  }
}

const primaryProfile: AccountProfile = { id: 'profile-primary', name: 'Me', accountEmail: 'me@example.com', isPrimary: true, createdAt: 1 }
const homeProfile: AccountProfile = { id: 'profile-home', name: 'Home', accountEmail: 'alex@home.example', createdAt: 2 }

// ---------------------------------------------------------------------------
// Helpers

let container: HTMLElement
let root: Root
let mounted = false
/** Opens a dialog as the page's actions do (addAccount, signInAgain). */
let setDialog: ((d: AccountsDialog | null) => void) | null = null
function Host() {
  const [dialog, set] = React.useState<AccountsDialog | null>(null)
  setDialog = set
  // As useAccountsPageActions closes them: only the dialog named.
  return React.createElement(AccountsDialogs, { dialog, closeDialog: (which?: AccountsDialog) => set((cur) => (which === undefined || cur === which ? null : cur)), openDialog: set })
}
async function openAdd() {
  await act(async () => { setDialog!({ kind: 'add', providerId: 'codex' }) })
  await flush()
}

function render(s: AccountsSnapshot) {
  useProviderAccountsStore.setState({ snapshot: s, loaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(React.createElement(Host)) })
  mounted = true
}
function unmountNow() {
  if (!mounted) return
  act(() => { root.unmount() })
  container.remove()
  mounted = false
}

const flush = () => act(async () => { for (let i = 0; i < 16; i++) await Promise.resolve() })
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
// Menus and dialogs are portalled: query the whole document.
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
async function click(id: string) {
  const el = q(id)
  expect(el, `no element ${id}`).toBeTruthy()
  await act(async () => { el!.click() })
  await flush()
}
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function typeKey(input: HTMLInputElement, key: string) {
  act(() => {
    input.value = key
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function pressKey(target: EventTarget, key: string) {
  act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
}
function assertKeyNowhere(key: string) {
  for (const [name, fn] of Object.entries(pa)) {
    if (name === 'sendSecret') continue
    expect(JSON.stringify(fn.mock.calls), name).not.toContain(key)
  }
  expect(JSON.stringify(useProviderAccountsStore.getState())).not.toContain(key)
  expect(document.body.innerHTML).not.toContain(key)
}

beforeEach(() => {
  ;(window as any).electronPlatform = 'win32'
  useAccountProfilesStore.setState({ profiles: [primaryProfile, homeProfile] })
  for (const fn of Object.values(pa)) fn.mockClear()
  pa.setEnabled.mockImplementation(ok)
  pa.setDefault.mockImplementation(ok)
  pa.logout.mockImplementation(ok)
  pa.setLifecycle.mockImplementation(ok)
  pa.cancelSignIn.mockImplementation(ok)
  pa.abandonSetup.mockImplementation(ok)
  pa.setReviewerDefault.mockImplementation(ok)
  pa.adoptExternal.mockImplementation(ok)
  pa.probeExternal.mockImplementation(ok)
  pa.beginSetup.mockReset()
  pa.signIn.mockReset()
  pa.completeSetup.mockReset()
  pa.signInAgain.mockReset()
  pa.issueSecretHandle.mockReset()
  signInOutput = null
  updateSettings.mockClear()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings } as never)
})

afterEach(() => { unmountNow() })

// ---------------------------------------------------------------------------
// Providers card


describe('Add Codex account', () => {
  const KEY = 'sk-test-DO-NOT-KEEP-4d1c9a'
  const HANDLE = 'sec-0123456789abcdef0123456789abcdef'

  it('sends the API key only through sendSecret, clears the field, and keeps it nowhere else', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    render(snapshot())

    await openAdd()
    expect(q('add-account-dialog')!.closest('[data-testid="provider-accounts-codex"]')).toBeNull()
    await click('add-account-method-apiKey')
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'apiKey' })

    const input = q('add-account-key') as HTMLInputElement
    typeKey(input, KEY)
    await click('add-account-key-continue')

    expect(input.value).toBe('')
    expect(pa.sendSecret).toHaveBeenCalledTimes(1)
    expect(pa.sendSecret).toHaveBeenCalledWith({ handle: HANDLE, secret: KEY })
    expect(pa.issueSecretHandle).toHaveBeenCalledWith('acc-new')
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'apiKey', secretHandle: HANDLE })

    typeInto(q('add-account-name') as HTMLInputElement, 'Second')
    await click('add-account-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith({ accountId: 'acc-new', identity: expect.objectContaining({ mode: 'new', friendlyName: 'Second' }) })
    expect(q('add-account-dialog')).toBeNull()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    assertKeyNowhere(KEY)
  })

  // The sign-in guard (owner, 12 Dec 2026): the device sign-in address opens,
  // when clicked, through main's door for the account being set up: a
  // private window, else the normal browser with its one short reason.
  it('the sign-in address opens through main\'s door for the account, never straight to the system browser', async () => {
    const api = (globalThis as any).window.electronAPI
    const door = vi.fn(async () => ({ ok: true, via: 'private' }))
    const openExternal = vi.fn(async () => {})
    api.accountWeb.openRegistrySignInLink = door
    api.shell = { ...(api.shell ?? {}), openExternal }
    try {
      pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
      pa.signIn.mockImplementation(() => new Promise(() => {}))
      render(snapshot())
      await openAdd()
      await click('add-account-method-device')
      act(() => { signInOutput!({ accountId: 'acc-new', text: 'Open this link: https://auth.example.com/device\nThen enter the code ABCD-EFGH' }) })
      // A click opens it, so it does not also select the whole address.
      expect(q('add-account-url')?.className).not.toMatch(/\bselect-all\b/)
      await click('add-account-url')
      expect(door).toHaveBeenCalledExactlyOnceWith('acc-new', 'https://auth.example.com/device')
      expect(openExternal).not.toHaveBeenCalled()
      expect(q('add-account-url-note')).toBeNull()

      door.mockResolvedValueOnce({ ok: true, via: 'system', reason: 'default browser not known' } as never)
      await click('add-account-url')
      expect(q('add-account-url-note')?.textContent).toBe('Normal window: default browser not known')

      door.mockRejectedValueOnce(new Error('gone'))
      await click('add-account-url')
      expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://auth.example.com/device')
    } finally {
      delete api.accountWeb.openRegistrySignInLink
    }
  })

  it('an address that is not https is shown, never opened', async () => {
    const api = (globalThis as any).window.electronAPI
    const door = vi.fn(async () => ({ ok: true, via: 'private' }))
    api.accountWeb.openRegistrySignInLink = door
    try {
      pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
      pa.signIn.mockImplementation(() => new Promise(() => {}))
      render(snapshot())
      await openAdd()
      await click('add-account-method-browser')
      act(() => { signInOutput!({ accountId: 'acc-new', text: 'Starting local login server on http://localhost:1455' }) })
      expect(q('add-account-url')?.getAttribute('role')).toBeNull()
      await click('add-account-url')
      expect(door).not.toHaveBeenCalled()
    } finally {
      delete api.accountWeb.openRegistrySignInLink
    }
  })

  it('a sign-in that is running: its status and, until it prints, its log are the waiting part (columns, there at once); Cancel while main stops it says Stopping', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise(() => {}))
    pa.cancelSignIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot())
    await openAdd()
    await click('add-account-method-device')
    { const w = q('add-account-status')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('.wt-light')).not.toBeNull(); expect(w.querySelector('output')!.textContent).toBe('Waiting for the sign-in to finish') }
    { const w = q('add-account-starting-wait')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('.wt-light')).not.toBeNull(); expect(w.querySelector('output')!.textContent).toBe('Starting Codex') }
    await click('add-account-cancel')
    { const w = q('add-account-stopping-wait')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('.wt-light')).not.toBeNull(); expect(w.querySelector('output')!.textContent).toBe('Stopping') }
  })

  it('shows the device code and URL from the sign-in output, and Cancel stops the sign-in and drops the setup', async () => {
    let finishSignIn: (r: unknown) => void = () => {}
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot())

    await openAdd()
    await click('add-account-method-device')
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'device' })

    act(() => { signInOutput!({ accountId: 'acc-new', text: 'Open this link: https://auth.example.com/codex/device\nThen enter the code ABCD-EFGH' }) })
    act(() => { signInOutput!({ accountId: 'acc-other', text: 'https://other.example.com/x WXYZ-QRST' }) })
    expect(q('add-account-url')?.textContent).toBe('https://auth.example.com/codex/device')
    expect(q('add-account-code')?.textContent).toBe('ABCD-EFGH')
    // 2.1.3-beta.44: what the box above shows is said once, not again in the output under it.
    expect(q('add-account-log')?.textContent).toBe('Open this link: \nThen enter the code ')

    await click('add-account-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
    expect(q('add-account-dialog')).toBeNull()
  })

  it('a browser sign-in shows its address once: in the box, not again in the output under it (2.1.3-beta.44)', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot())
    await openAdd()
    await click('add-account-method-browser')
    act(() => { signInOutput!({ accountId: 'acc-new', text: 'Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL:\n\nhttps://auth.example/oauth/authorize?state=abc' }) })
    expect(q('add-account-url')?.textContent).toBe('https://auth.example/oauth/authorize?state=abc')
    const log = q('add-account-log')!.textContent!
    expect(log).not.toContain('auth.example/oauth')
    // An address the box does not show stays where the program said it.
    expect(log).toContain('http://localhost:1455.')
    expect(log).toContain('navigate to this URL:')
  })

  it('never starts a sign-in after Cancel while the setup is being created, and abandons the setup it made', async () => {
    let answerBegin: (r: unknown) => void = () => {}
    pa.beginSetup.mockImplementation(() => new Promise((r) => { answerBegin = r }))
    render(snapshot())
    await openAdd()
    await click('add-account-method-browser')
    await click('add-account-cancel')
    await act(async () => { answerBegin({ ok: true, accountId: 'acc-late' }) })
    await flush()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-late')
    expect(q('add-account-dialog')).toBeNull()
  })

  it('stops the sign-in and drops the setup when the dialog goes away without Cancel', async () => {
    let finishSignIn: (r: unknown) => void = () => {}
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot())
    await openAdd()
    await click('add-account-method-browser')
    expect(pa.signIn).toHaveBeenCalled()
    unmountNow()
    await tick()
    await flush()
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
  })

  it('links the new account to an existing identity', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    render(snapshot())
    await openAdd()
    await click('add-account-method-browser')
    await click('add-account-identity-link')
    const select = q('add-account-link-select') as HTMLSelectElement
    // Only vouched-for identities: never the external home's or an unverified one's.
    const options = [...select.options].map((o) => o.value)
    expect(options).toContain('id-personal')
    expect(options).not.toContain('id-ext')
    expect(options).not.toContain('id-unv')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'id-personal')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click('add-account-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith({ accountId: 'acc-new', identity: { mode: 'link', identityId: 'id-personal' } })
  })

  it('offers only the enabled sign-in methods and labels experimental ones', async () => {
    const s = snapshot()
    s.providers[1] = { ...s.providers[1], signInMethods: { browser: { enabled: true, labelExperimental: false }, device: { enabled: true, labelExperimental: true }, apiKey: { enabled: false, labelExperimental: false } } }
    render(s)
    await openAdd()
    expect(q('add-account-method-browser')).toBeTruthy()
    expect(q('add-account-method-apiKey')).toBeNull()
    expect(q('add-account-method-device')?.textContent).toContain('Experimental')
    expect(q('add-account-method-browser')?.textContent).not.toContain('Experimental')
  })
})

describe('Sign in again', () => {
  const KEY = 'sk-again-DO-NOT-KEEP-77ab'
  const HANDLE = 'sec-fedcba9876543210fedcba9876543210'
  const expired = account({ id: 'acc-exp', providerId: 'codex', identityId: 'id-work', providerLabel: 'alex@work.example', lastKnownAuthState: 'expired', authMethod: 'device' })
  const keyAccount = account({ id: 'acc-key', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', lastKnownAuthState: 'signed-out', authMethod: 'apiKey' })
  const signedOut = account({ id: 'acc-out', providerId: 'codex', identityId: 'id-personal', lastKnownAuthState: 'signed-out' })
  const errored = account({ id: 'acc-err', providerId: 'codex', identityId: 'id-parked', lastKnownAuthState: 'error' })
  const unknown = account({ id: 'acc-unk', providerId: 'codex', identityId: 'id-unv', lastKnownAuthState: 'unknown' })
  const externalOut = { ...local, lastKnownAuthState: 'signed-out' as const }
  const blockedOut = { ...old, lastKnownAuthState: 'signed-out' as const }

  /** Opens the dialog; by default also answers "The same account as before"
   *  (null: answers nothing). */
  async function openFor(accountId: string, answer: 'same' | 'different' | null = 'same') {
    await act(async () => { setDialog!({ kind: 'sign-in-again', accountId }) })
    await flush()
    expect(q('sign-in-again-dialog'), 'the sign-in-again dialog did not open').toBeTruthy()
    if (answer) await click(`sign-in-again-${answer}`)
  }

  it('asks which account you mean with neither answer chosen, and no sign-in button works until one is', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    render(snapshot({ accounts: [work, expired, keyAccount] }))
    // One account per recorded method (ChatGPT in the browser, device code,
    // API key), so the button under both of its labels: "Sign in" (ChatGPT,
    // device code) and "Continue" (API key).
    for (const [id, label] of [['acc-work', 'Sign in'], ['acc-exp', 'Sign in'], ['acc-key', 'Continue']] as const) {
      await openFor(id, null)
      const go = q('sign-in-again-continue') as HTMLButtonElement
      expect(go.textContent, id).toBe(label)
      expect(go.disabled, id).toBe(true)
      await click('sign-in-again-continue')
      expect(q('sign-in-again-dialog'), id).toBeTruthy()
      expect(q('add-account-dialog'), id).toBeNull()
      // Both answers offered as one question, neither chosen.
      expect(q('sign-in-again-which')?.getAttribute('role'), id).toBe('radiogroup')
      expect(q('sign-in-again-which')?.getAttribute('aria-labelledby'), id).toBe('sign-in-again-which-title')
      expect(document.getElementById('sign-in-again-which-title')?.textContent, id).toBe('Which account are you signing in to?')
      expect((q('sign-in-again-same') as HTMLInputElement).checked, id).toBe(false)
      expect((q('sign-in-again-different') as HTMLInputElement).checked, id).toBe(false)
      // Choosing a method is not an answer.
      for (const m of ['browser', 'device', 'apiKey']) {
        if (!q(`sign-in-again-method-${m}`)) continue
        await click(`sign-in-again-method-${m}`)
        expect((q('sign-in-again-continue') as HTMLButtonElement).disabled, `${id} ${m}`).toBe(true)
      }
      await click('sign-in-again-cancel')
      expect(q('sign-in-again-dialog'), id).toBeNull()
    }
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  it('keeps no answer once the dialog closes: chosen, cancelled and opened again, neither answer is chosen', async () => {
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-work', 'same')
    await click('sign-in-again-cancel')
    expect(q('sign-in-again-dialog')).toBeNull()
    await openFor('acc-work', null)
    expect((q('sign-in-again-same') as HTMLInputElement).checked).toBe(false)
    expect((q('sign-in-again-different') as HTMLInputElement).checked).toBe(false)
    expect((q('sign-in-again-continue') as HTMLButtonElement).disabled).toBe(true)
    await click('sign-in-again-cancel')
    await openFor('acc-work', 'different')
    await click('sign-in-again-cancel')
    await openFor('acc-work', null)
    expect((q('sign-in-again-different') as HTMLInputElement).checked).toBe(false)
    expect((q('sign-in-again-continue') as HTMLButtonElement).disabled).toBe(true)
    expect(pa.signInAgain).not.toHaveBeenCalled()
  })

  it('names both answers in full; the old box and its hint are gone', async () => {
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key', null)
    expect(q('sign-in-again-who')?.textContent).toContain('Personal')
    expect(q('sign-in-again-who')?.textContent).toContain('alex@home.example')
    expect(q('sign-in-again-same-label')?.textContent).toBe('The same account as before')
    // acc-key is an API key: a key names no account, so another key is taken as this account.
    expect(q('sign-in-again-same-hint')?.textContent).toBe('A different kind of sign-in waits for you to confirm it in Accounts; another key is taken as this account.')
    expect(q('sign-in-again-different-label')?.textContent).toBe('A different account (add it as a new account)')
    expect(q('sign-in-again-different-hint')?.textContent).toBe('This account stays as it is.')
    const dialog = q('sign-in-again-dialog')!
    expect(q('sign-in-again-confirm')).toBeNull()
    expect(q('sign-in-again-confirm-hint')).toBeNull()
    expect(dialog.querySelector('input[type="checkbox"]')).toBeNull()
    expect(dialog.textContent).not.toContain('Not ticked')
    // The answers do not change with the choice.
    await click('sign-in-again-same')
    expect(q('sign-in-again-same-hint')?.textContent).toBe('A different kind of sign-in waits for you to confirm it in Accounts; another key is taken as this account.')
    expect(q('sign-in-again-different-hint')?.textContent).toBe('This account stays as it is.')
  })

  it('the hint under "The same account as before" follows the account\'s method and sign-in: another account becomes a new account only where it is signed in now, and a key names no account', async () => {
    const keySignedIn = account({ id: 'acc-key-in', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', lastKnownAuthState: 'signed-in', authMethod: 'apiKey' })
    render(snapshot({ accounts: [work, expired, signedOut, keyAccount, keySignedIn] }))
    // Signed in: signed in again in a new folder, where another account becomes a new account, or is refused when it is already one here;
    // an account set up before this version may have no account on record, so the hint points to the known issue.
    await openFor('acc-work', null)
    expect(q('sign-in-again-same-hint')?.textContent).toBe('A different kind of sign-in waits for you to confirm it in Accounts; another account becomes a new account, or is refused when it is already one here (for an account set up before this version, see Known issues in the Feature Guide).')
    await click('sign-in-again-cancel')
    // Expired and signed out: signed in again in the account's own folder, where an account other than the one on record is held for the user to confirm.
    for (const id of ['acc-exp', 'acc-out']) {
      await openFor(id, null)
      expect(q('sign-in-again-same-hint')?.textContent, id).toBe('A different kind of sign-in, or an account other than the one on record, waits for you to confirm it in Accounts; one that is already another account here cannot be confirmed.')
      await click('sign-in-again-cancel')
    }
    // An API key, signed out: a key names no account, so another key is taken as this account.
    await openFor('acc-key', null)
    expect(q('sign-in-again-same-hint')?.textContent).toBe('A different kind of sign-in waits for you to confirm it in Accounts; another key is taken as this account.')
    await click('sign-in-again-cancel')
    // An API key, signed in: the same, whatever the sign-in state (the method comes first).
    await openFor('acc-key-in', null)
    expect(q('sign-in-again-same-hint')?.textContent).toBe('A different kind of sign-in waits for you to confirm it in Accounts; another key is taken as this account.')
  })

  it('"The same account as before" signs it in again with the explicit yes and takes the key here (P3.3)', async () => {
    pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, keyAccount] }))
    // A change of mind: the last answer is the one that counts.
    await openFor('acc-key', 'different')
    await click('sign-in-again-same')
    expect((q('sign-in-again-same') as HTMLInputElement).checked).toBe(true)
    expect((q('sign-in-again-different') as HTMLInputElement).checked).toBe(false)
    expect((q('sign-in-again-continue') as HTMLButtonElement).disabled).toBe(false)
    await click('sign-in-again-continue')
    typeKey(q('sign-in-again-key') as HTMLInputElement, KEY)
    await click('sign-in-again-key-continue')
    expect(pa.issueSecretHandle).toHaveBeenCalledTimes(1)
    expect(pa.signInAgain).toHaveBeenCalledTimes(1)
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-key', method: 'apiKey', secretHandle: HANDLE, sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(q('add-account-dialog')).toBeNull()
  })

  it('"A different account" starts a new account through Add account, and nothing runs or is taken here (P3.3)', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    render(snapshot({ accounts: [work, keyAccount] }))
    // API key: Add account takes over at its key step, with the method chosen here.
    await openFor('acc-key', 'same')
    await click('sign-in-again-different')
    expect((q('sign-in-again-different') as HTMLInputElement).checked).toBe(true)
    expect((q('sign-in-again-same') as HTMLInputElement).checked).toBe(false)
    await click('sign-in-again-continue')
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(q('add-account-dialog')).toBeTruthy()
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'apiKey' })
    expect(q('add-account-key')).toBeTruthy()
    await click('add-account-cancel')
    expect(q('add-account-dialog')).toBeNull()

    // ChatGPT: Add account starts the new account's own sign-in at once.
    pa.beginSetup.mockClear()
    await openFor('acc-work', 'different')
    await click('sign-in-again-continue')
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(q('add-account-dialog')).toBeTruthy()
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'browser' })
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'browser' })
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  it('on a signed-in account it runs Sign in again (main stages it) and closes on success (P3.3)', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-again-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-work', method: 'browser', sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(q('add-account-dialog')).toBeNull()
  })

  it('Cancel while main stops a sign in again: the dialog says Stopping, the waiting part\'s column, and its status was one too', async () => {
    pa.signInAgain.mockImplementation(() => new Promise(() => {}))
    pa.cancelSignIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-again-continue')
    { const w = q('sign-in-again-status')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('.wt-light')).not.toBeNull(); expect(w.querySelector('output')!.textContent).toBe('Waiting for the sign-in to finish') }
    await click('sign-in-again-cancel')
    { const w = q('sign-in-again-stopping-wait')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('.wt-light')).not.toBeNull(); expect(w.querySelector('output')!.textContent).toBe('Stopping') }
  })

  it('says in its status line that it is carrying the earlier conversations over, and what it left behind before it closes (P3.3 final review round, F2, F3)', async () => {
    let answer: (v: unknown) => void = () => {}
    pa.signInAgain.mockImplementation(() => new Promise((r) => { answer = r }))
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-again-continue')
    expect(q('sign-in-again-status')?.textContent).toBe('Waiting for the sign-in to finish')
    const log = q('sign-in-again-log')?.textContent
    // The step main names, in the same status line; no output line of its own.
    act(() => { signInOutput?.({ accountId: 'acc-work', text: '', phase: 'carrying-history' }) })
    expect(q('sign-in-again-status')?.textContent).toBe(signInPhaseText('carrying-history'))
    expect(q('sign-in-again-status')?.textContent).toContain('earlier conversations')
    expect(q('sign-in-again-log')?.textContent).toBe(log)
    // Another account's step is not this dialog's.
    act(() => { signInOutput?.({ accountId: 'acc-other', text: '', phase: 'carrying-history' }) })
    await act(async () => { answer({ ok: true, state: 'signed-in', notCarriedOver: 2 }) })
    await flush()
    // Files left behind are said before it closes.
    expect(q('sign-in-again-dialog')).toBeTruthy()
    expect(q('sign-in-again-left')?.textContent).toBe(notCarriedOverText(2))
    expect(q('sign-in-again-cancel')).toBeNull()
    await click('sign-in-again-done')
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(notCarriedOverText(1)).toContain('1 earlier conversation file was not carried over')
    expect(notCarriedOverText(1)).toContain("It stays in the account's old folder while that folder is kept.")
    expect(notCarriedOverText(2)).toContain("2 earlier conversation files were not carried over")
    expect(notCarriedOverText(2)).toContain("They stay in the account's old folder while that folder is kept.")
  })

  it('when main finds someone else signed in, it hands over to naming that new account (P3.3)', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in', separateAccountId: 'acc-sep' })
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-sep' })
    const sep = { accountId: 'acc-sep', providerId: 'codex' as const, method: 'browser' as const, state: 'credentials-written' as const, external: false, createdAt: 1, signingIn: false }
    const s = snapshot({ accounts: [work] })
    render(s)
    await openFor('acc-work')
    // Main's next snapshot lists that sign-in as an unfinished setup.
    act(() => { useProviderAccountsStore.setState({ snapshot: { ...s, revision: 2, pendingSetups: [sep] } }) })
    await click('sign-in-again-continue')
    expect(q('sign-in-again-dialog')).toBeNull()
    expect(q('add-account-step-name')).toBeTruthy()
    // Not also listed as unfinished while its naming dialog is open (review round 1, Q4).
    expect(q('pending-setup-acc-sep')).toBeNull()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    await click('add-account-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-sep' }))
    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('a managed account never sends the acknowledgement meant for this computer\'s own sign-in (review round 1, S2)', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-again-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-work', method: 'browser', sameAccount: true })
  })

  it('asks the same question, without an address, when the account has no label', async () => {
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out', null)
    expect(q('sign-in-again-who')?.textContent).toBe('Personal')
    expect(q('sign-in-again-same-label')?.textContent).toBe('The same account as before')
    expect(q('sign-in-again-different-label')?.textContent).toBe('A different account (add it as a new account)')
  })

  it("offers only the account's recorded method family, with the recorded one selected", async () => {
    render(snapshot({ accounts: [work, expired, keyAccount] }))
    await openFor('acc-exp')
    expect(q('sign-in-again-method-browser')).toBeTruthy()
    expect(q('sign-in-again-method-device')?.getAttribute('aria-checked')).toBe('true')
    expect(q('sign-in-again-method-apiKey')).toBeNull()
    await click('sign-in-again-cancel')
    await openFor('acc-key')
    expect(q('sign-in-again-method-apiKey')?.getAttribute('aria-checked')).toBe('true')
    expect(q('sign-in-again-method-browser')).toBeNull()
    expect(q('sign-in-again-method-device')).toBeNull()
  })

  it('sends an API key only through sendSecret, clears the field, and closes on success', async () => {
    pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-again-continue')

    const input = q('sign-in-again-key') as HTMLInputElement
    typeKey(input, KEY)
    await click('sign-in-again-key-continue')

    expect(input.value).toBe('')
    expect(pa.issueSecretHandle).toHaveBeenCalledWith('acc-key')
    expect(pa.sendSecret).toHaveBeenCalledTimes(1)
    expect(pa.sendSecret).toHaveBeenCalledWith({ handle: HANDLE, secret: KEY })
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-key', method: 'apiKey', secretHandle: HANDLE, sameAccount: true })
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    assertKeyNowhere(KEY)
    expect(q('sign-in-again-dialog')).toBeNull()
  })

  it('never sends the key or signs in after Cancel while the handle is being issued', async () => {
    let answerHandle: (r: unknown) => void = () => {}
    pa.issueSecretHandle.mockImplementation(() => new Promise((r) => { answerHandle = r }))
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-again-continue')
    typeKey(q('sign-in-again-key') as HTMLInputElement, KEY)
    await click('sign-in-again-key-continue')
    await click('sign-in-again-cancel')
    await act(async () => { answerHandle({ ok: true, handle: HANDLE }) })
    await flush()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(q('sign-in-again-dialog')).toBeNull()
  })

  it('never sends the key or signs in when the dialog goes away without Cancel while the handle is being issued', async () => {
    let answerHandle: (r: unknown) => void = () => {}
    pa.issueSecretHandle.mockImplementation(() => new Promise((r) => { answerHandle = r }))
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-again-continue')
    typeKey(q('sign-in-again-key') as HTMLInputElement, KEY)
    await click('sign-in-again-key-continue')
    unmountNow()
    // The handle arrives after the unmount but before the deferred cleanup.
    await act(async () => { answerHandle({ ok: true, handle: HANDLE }) })
    await flush()
    await tick()
    await flush()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signInAgain).not.toHaveBeenCalled()
  })

  it('keeps focus inside: Tab from the last enabled control wraps while the final button is disabled', async () => {
    // No method of the account's family is available here: nothing to continue with.
    const s = snapshot({ accounts: [work, keyAccount] })
    s.providers[1] = { ...s.providers[1], signInMethods: { ...s.providers[1].signInMethods, apiKey: { enabled: false, labelExperimental: false } } }
    render(s)
    await openFor('acc-key')
    expect((q('sign-in-again-continue') as HTMLButtonElement).disabled).toBe(true)
    act(() => { q('sign-in-again-cancel')!.focus() })
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => { document.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(q('sign-in-again-close'))
  })

  it('shows a failure to record the new sign-in, and does not close as a success', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'persist-failed', state: 'signed-in', message: 'The change could not be saved.' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-again-continue')
    expect(q('sign-in-again-error')?.textContent).toBe('The change could not be saved.')
    expect(q('sign-in-again-dialog')).toBeTruthy()
  })

  it("starts on the account's recorded method", async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, expired] }))
    await openFor('acc-exp')
    await click('sign-in-again-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-exp', method: 'device', sameAccount: true })
  })

  it('runs the browser sign-in with that method, and Cancel stops it', async () => {
    let finish: (r: unknown) => void = () => {}
    pa.signInAgain.mockImplementation(() => new Promise((r) => { finish = r }))
    pa.cancelSignIn.mockImplementation(async () => { finish({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot({ accounts: [work, expired] }))
    await openFor('acc-exp')
    await click('sign-in-again-method-browser')
    await click('sign-in-again-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-exp', method: 'browser', sameAccount: true })
    act(() => { signInOutput!({ accountId: 'acc-exp', text: 'Opening https://auth.example.com/login' }) })
    expect(q('sign-in-again-url')?.textContent).toBe('https://auth.example.com/login')
    await click('sign-in-again-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-exp')
    expect(q('sign-in-again-dialog')).toBeNull()
  })

  it('says the account is in use when it is refused for that', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'consumers', consumers: 2, message: 'Sessions or operations are using this account.' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-again-continue')
    expect(q('sign-in-again-error')?.textContent).toBe('This account is in use (2).')
    expect(q('sign-in-again-dialog')).toBeTruthy()
  })

  it('points at "This is still my account" when the new sign-in blocked the account, and does not close', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'sign-in-changed', state: 'signed-in', message: 'x' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-again-continue')
    expect(q('sign-in-again-error')?.textContent).toContain('This is still my account')
    expect(q('sign-in-again-dialog')).toBeTruthy()
  })
})

describe('Add account while Codex is not answered', () => {
  // Main refuses a sign-in of a Codex the user has not answered for (as not
  // set up): adding an account is the yes, so it goes first. Main's switch
  // pushes the answered snapshot, as it does in the app.
  const answeredOnSwitch = (order: string[], s: AccountsSnapshot) => {
    pa.setEnabled.mockImplementation(async () => {
      order.push('yes')
      useProviderAccountsStore.setState({ snapshot: { ...s, revision: 2, providers: [s.providers[0], { ...s.providers[1], preference: 'on' }] } })
      return { ok: true }
    })
  }
  it('a new API-key account while Codex is not answered: the yes, then the setup, then the key, then the sign-in', async () => {
    const s = snapshot()
    s.providers[1] = { ...s.providers[1], preference: 'undecided' }
    const order: string[] = []
    answeredOnSwitch(order, s)
    pa.beginSetup.mockImplementation(async () => { order.push('begin'); return { ok: true, accountId: 'acc-new' } })
    pa.issueSecretHandle.mockImplementation(async () => { order.push('handle'); return { ok: true, handle: 'sec-0123456789abcdef0123456789abcdef' } })
    pa.signIn.mockImplementation(async () => { order.push('signIn'); return { ok: true, state: 'signed-in' } })
    render(s)
    await openAdd()
    await click('add-account-method-apiKey')
    typeKey(q('add-account-key') as HTMLInputElement, 'sk-test-DO-NOT-KEEP-99cc')
    await click('add-account-key-continue')
    expect(order).toEqual(['yes', 'begin', 'handle', 'signIn'])
    expect(q('add-account-step-name')).toBeTruthy()
  })

})
