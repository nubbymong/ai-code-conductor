// @vitest-environment jsdom
/**
 * The sign-in window: a new account (as setup opens it) and "Sign in again"
 * (through AccountsDialogs, as the Switch account list opens it), with
 * window.electronAPI.providerAccounts mocked. The window portals to
 * document.body, so every query here is on the document. The run it shows is
 * the store's (stores/signInRunStore.ts, tested in signInRunStore.test.ts).
 *
 * Verifies:
 *   - Add account: the API key through sendSecret only; the address through
 *     main's door; output and cancel; the cancel race while beginSetup is in
 *     flight; the unmount abandon; the methods offered; while Codex is not
 *     answered, the yes goes first;
 *   - Sign in again: the same-account question (a required choice of two,
 *     neither chosen), the method family, the API key path and its cancel
 *     race, refusals, and "A different account" adding one in the same window.
 * When each is offered is the line's (accounts-line-parity.test.tsx and
 * accounts-page.test.tsx).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, AccountView, ProviderInstallationView, SignInOutputEvent } from '../../../src/shared/providers'
import type { AccountProfile } from '../../../src/shared/account-types'
import { useProviderAccountsStore, signInPhaseText, notCarriedOverText } from '../../../src/renderer/stores/providerAccountsStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { useSignInRunStore, _resetSignInRunStoreForTest } from '../../../src/renderer/stores/signInRunStore'
import { _resetSignInDetailsForTest } from '../../../src/renderer/components/accounts/sign-in/DetailsBlock'
import '../../helpers/window-providers'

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
  accountWeb: {
    status: vi.fn().mockResolvedValue({ ok: false, error: 'not under test' }),
  },
}

const { AccountsDialogs } = await import('../../../src/renderer/components/accounts/AccountsRoute')
const { SignInWindow } = await import('../../../src/renderer/components/accounts/sign-in/SignInWindow')
type AccountsDialog = import('../../../src/renderer/components/accounts/AccountsRoute').AccountsDialog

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

function snapshot(over: Partial<AccountsSnapshot> = {}): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code', version: '2.1.281' }),
      provider({ providerId: 'codex', displayName: 'Codex', version: '0.155.1', review: { ready: true, accountId: personal.id, source: 'reviewer-default' } }),
    ],
    identities: [
      { id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' },
      { id: 'id-personal', friendlyName: 'Personal', colourKey: 'pink' },
      { id: 'id-parked', friendlyName: 'Parked', colourKey: 'plum' },
      { id: 'id-unv', friendlyName: 'Unvouched', colourKey: 'violet' },
    ],
    groups: [],
    accounts: [work, personal],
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
/** Opens "Sign in again" as the Switch account list does, and Add as setup does. */
let setDialog: ((d: AccountsDialog | null) => void) | null = null
let setAdding: ((on: boolean) => void) | null = null
function Host() {
  const [dialog, set] = React.useState<AccountsDialog | null>(null)
  const [adding, add] = React.useState(false)
  setDialog = set
  setAdding = add
  // As useAccountsPageActions closes them: only the dialog named.
  return React.createElement(React.Fragment, null,
    React.createElement(AccountsDialogs, { dialog, closeDialog: (which?: AccountsDialog) => set((cur) => (which === undefined || cur === which ? null : cur)) }),
    adding ? React.createElement(SignInWindow, { providerId: 'codex', open: { kind: 'add' }, onClose: () => add(false) }) : null)
}
async function openAdd() {
  await act(async () => { setAdding!(true) })
  await flush()
}
/** Chooses a way to sign in and presses the form's button. */
async function signInBy(method: 'browser' | 'device' | 'apiKey') {
  await click(`sign-in-way-${method}`)
  await click('sign-in-continue')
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
// The window is portalled: query the whole document.
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const isOff = (id: string) => q(id)!.getAttribute('aria-disabled') === 'true'
const checked = (id: string) => q(id)!.getAttribute('aria-checked') === 'true'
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
function assertKeyNowhere(key: string) {
  for (const [name, fn] of Object.entries(pa)) {
    if (name === 'sendSecret') continue
    expect(JSON.stringify(fn.mock.calls), name).not.toContain(key)
  }
  expect(JSON.stringify(useProviderAccountsStore.getState())).not.toContain(key)
  expect(JSON.stringify(useSignInRunStore.getState())).not.toContain(key)
  expect(document.body.innerHTML).not.toContain(key)
}
const waitColumn = (id: string, word: string) => {
  const w = q(id)!
  expect(w.getAttribute('data-wait-form')).toBe('column')
  expect(w.querySelector('.wt-light')).not.toBeNull()
  expect(w.querySelector('output')!.textContent).toBe(word)
}

beforeEach(() => {
  ;(window as any).electronPlatform = 'win32'
  useAccountProfilesStore.setState({ profiles: [primaryProfile, homeProfile] })
  for (const fn of Object.values(pa)) fn.mockClear()
  pa.setEnabled.mockImplementation(ok)
  pa.cancelSignIn.mockImplementation(ok)
  pa.abandonSetup.mockImplementation(ok)
  pa.beginSetup.mockReset()
  pa.signIn.mockReset()
  pa.completeSetup.mockReset()
  pa.signInAgain.mockReset()
  pa.issueSecretHandle.mockReset()
  signInOutput = null
  updateSettings.mockClear()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings } as never)
})

afterEach(() => { unmountNow(); _resetSignInRunStoreForTest(); _resetSignInDetailsForTest() })

// ---------------------------------------------------------------------------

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
    await signInBy('apiKey')
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'apiKey' })

    const input = q('sign-in-key') as HTMLInputElement
    typeKey(input, KEY)
    await click('sign-in-key-continue')

    expect(input.value).toBe('')
    expect(pa.sendSecret).toHaveBeenCalledTimes(1)
    expect(pa.sendSecret).toHaveBeenCalledWith({ handle: HANDLE, secret: KEY })
    expect(pa.issueSecretHandle).toHaveBeenCalledWith('acc-new')
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'apiKey', secretHandle: HANDLE })

    typeInto(q('sign-in-name') as HTMLInputElement, 'Second')
    await click('sign-in-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith({ accountId: 'acc-new', identity: expect.objectContaining({ mode: 'new', friendlyName: 'Second' }) })
    expect(q('sign-in-window')).toBeNull()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    assertKeyNowhere(KEY)
  })

  // The sign-in guard (owner, 12 Dec 2026): the sign-in address opens, when
  // clicked, through main's door for the account being set up: a private
  // window, else the normal browser with its one short reason.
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
      await signInBy('device')
      act(() => { signInOutput!({ accountId: 'acc-new', text: 'Open this link: https://auth.example.com/device\nThen enter the code ABCD-EFGH' }) })
      await click('sign-in-open')
      expect(door).toHaveBeenCalledExactlyOnceWith('acc-new', 'https://auth.example.com/device')
      expect(openExternal).not.toHaveBeenCalled()
      expect(q('sign-in-window-note')).toBeNull()

      door.mockResolvedValueOnce({ ok: true, via: 'system', reason: 'default browser not known' } as never)
      await click('sign-in-open')
      expect(q('sign-in-window-note')?.textContent).toBe('Opened a normal window')
      expect(q('sign-in-window-note')?.title).toBe('default browser not known')

      door.mockRejectedValueOnce(new Error('gone'))
      await click('sign-in-open')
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
      await signInBy('browser')
      act(() => { signInOutput!({ accountId: 'acc-new', text: 'Starting local login server on http://localhost:1455' }) })
      expect(q('sign-in-open')).toBeNull()
      await click('sign-in-details')
      expect(q('sign-in-output')!.textContent).toContain('http://localhost:1455')
      expect(q('sign-in-copy-address')).toBeNull()
      expect(door).not.toHaveBeenCalled()
    } finally {
      delete api.accountWeb.openRegistrySignInLink
    }
  })

  it('a sign-in that is running: its waiting part is a column, there at once; Cancel while main stops it says Stopping', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise(() => {}))
    pa.cancelSignIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot())
    await openAdd()
    await signInBy('browser')
    waitColumn('sign-in-wait', 'Starting Codex')
    act(() => { signInOutput!({ accountId: 'acc-new', text: 'https://auth.example/oauth' }) })
    waitColumn('sign-in-wait', 'Finish in your browser')
    await click('sign-in-cancel')
    waitColumn('sign-in-stopping', 'Stopping')
  })

  it('shows the device code and URL from the sign-in output, and Cancel stops the sign-in and drops the setup', async () => {
    let finishSignIn: (r: unknown) => void = () => {}
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot())

    await openAdd()
    await signInBy('device')
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'device' })

    act(() => { signInOutput!({ accountId: 'acc-new', text: 'Open this link: https://auth.example.com/codex/device\nThen enter the code ABCD-EFGH' }) })
    act(() => { signInOutput!({ accountId: 'acc-other', text: 'https://other.example.com/x WXYZ-QRST' }) })
    expect(q('sign-in-address')?.textContent).toBe('auth.example.com/codex/device')
    expect(q('sign-in-code')?.textContent).toBe('ABCD-EFGH')
    // 2.1.3-beta.44: what the box above shows is said once, not again in the output under it.
    await click('sign-in-details')
    expect(q('sign-in-output')?.textContent).toBe('Open this link: \nThen enter the code ')

    await click('sign-in-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
    expect(q('sign-in-window')).toBeNull()
  })

  it('a browser sign-in shows its address in Details only, whole and copied from there', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot())
    await openAdd()
    await signInBy('browser')
    act(() => { signInOutput!({ accountId: 'acc-new', text: 'Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL:\n\nhttps://auth.example/oauth/authorize?state=abc' }) })
    expect(q('sign-in-address')).toBeNull()
    expect(q('sign-in-run')!.textContent).not.toContain('auth.example/oauth')
    await click('sign-in-details')
    const log = q('sign-in-output')!.textContent!
    expect(log).toContain('https://auth.example/oauth/authorize?state=abc')
    expect(log).toContain('navigate to this URL:')
    expect(q('sign-in-copy-address')).toBeTruthy()
  })

  it('never starts a sign-in after Cancel while the setup is being created, and abandons the setup it made', async () => {
    let answerBegin: (r: unknown) => void = () => {}
    pa.beginSetup.mockImplementation(() => new Promise((r) => { answerBegin = r }))
    render(snapshot())
    await openAdd()
    await signInBy('browser')
    await click('sign-in-cancel')
    await act(async () => { answerBegin({ ok: true, accountId: 'acc-late' }) })
    await flush()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-late')
    expect(q('sign-in-window')).toBeNull()
  })

  it('stops the sign-in and drops the setup when the window goes away without Cancel', async () => {
    let finishSignIn: (r: unknown) => void = () => {}
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise((r) => { finishSignIn = r }))
    pa.cancelSignIn.mockImplementation(async () => { finishSignIn({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot())
    await openAdd()
    await signInBy('browser')
    expect(pa.signIn).toHaveBeenCalled()
    unmountNow()
    await tick()
    await flush()
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-new')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
  })

  it('offers only the enabled sign-in methods and labels experimental ones', async () => {
    const s = snapshot()
    s.providers[1] = { ...s.providers[1], signInMethods: { browser: { enabled: true, labelExperimental: false }, device: { enabled: true, labelExperimental: true }, apiKey: { enabled: false, labelExperimental: false } } }
    render(s)
    await openAdd()
    expect(q('sign-in-way-browser')).toBeTruthy()
    expect(q('sign-in-way-apiKey')).toBeNull()
    expect(q('sign-in-way-device')?.textContent).toContain('Experimental')
    expect(q('sign-in-way-browser')?.textContent).not.toContain('Experimental')
  })
})

describe('Sign in again', () => {
  const KEY = 'sk-again-DO-NOT-KEEP-77ab'
  const HANDLE = 'sec-fedcba9876543210fedcba9876543210'
  const expired = account({ id: 'acc-exp', providerId: 'codex', identityId: 'id-work', providerLabel: 'alex@work.example', lastKnownAuthState: 'expired', authMethod: 'device' })
  const keyAccount = account({ id: 'acc-key', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', lastKnownAuthState: 'signed-out', authMethod: 'apiKey' })
  const signedOut = account({ id: 'acc-out', providerId: 'codex', identityId: 'id-personal', lastKnownAuthState: 'signed-out' })

  const KEY_HINT = 'Another key is taken as this account.'
  const ADDED_HINT = 'If you sign in to another account, it is added as a new one. One already listed here is refused.'
  const HELD_HINT = 'If you sign in to another account, this one is held until you confirm it. One already listed here cannot be confirmed.'
  const NOBODY_HINT = 'Nobody is on record for it yet: whoever signs in is taken as this account, unless already listed here.'
  const READ_FIRST_HINT = 'The app first reads who it is signed in as. If it can, another account is added as a new one; if not, whoever signs in is taken as this account. One already listed here is refused.'

  /** Opens the window; by default also answers "The same account" (null:
   *  answers nothing). */
  async function openFor(accountId: string, answer: 'same' | 'different' | null = 'same') {
    await act(async () => { setDialog!({ kind: 'sign-in-again', accountId }) })
    await flush()
    expect(q('sign-in-again-form'), 'the sign-in-again window did not open').toBeTruthy()
    if (answer) await click(`sign-in-who-${answer}`)
  }
  const close = () => click('sign-in-window-close')

  it('asks which account you mean with neither answer chosen, and no sign-in button works until one is', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    render(snapshot({ accounts: [work, expired, keyAccount] }))
    // One account per recorded method (ChatGPT in the browser, device code,
    // API key), so the button under both of its labels: "Sign in" (ChatGPT,
    // device code) and "Continue" (API key).
    for (const [id, label] of [['acc-work', 'Sign in'], ['acc-exp', 'Sign in'], ['acc-key', 'Continue']] as const) {
      await openFor(id, null)
      expect(q('sign-in-continue')!.textContent, id).toBe(label)
      expect(isOff('sign-in-continue'), id).toBe(true)
      expect(q('sign-in-why')?.textContent, id).toBe('Choose an account first')
      await click('sign-in-continue')
      expect(q('sign-in-again-form'), id).toBeTruthy()
      expect(q('sign-in-run'), id).toBeNull()
      // Both answers offered as one question, neither chosen.
      const who = q('sign-in-who')!
      expect(who.getAttribute('role'), id).toBe('radiogroup')
      expect(document.getElementById(who.getAttribute('aria-labelledby')!)?.textContent, id).toBe('Which account are you signing in to?')
      expect(checked('sign-in-who-same'), id).toBe(false)
      expect(checked('sign-in-who-different'), id).toBe(false)
      // Choosing a method is not an answer.
      for (const m of ['browser', 'device', 'apiKey']) {
        if (!q(`sign-in-way-${m}`)) continue
        await click(`sign-in-way-${m}`)
        expect(isOff('sign-in-continue'), `${id} ${m}`).toBe(true)
      }
      await close()
      expect(q('sign-in-window'), id).toBeNull()
    }
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  it('keeps no answer once the window closes: chosen, closed and opened again, neither answer is chosen', async () => {
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-work', 'same')
    await close()
    expect(q('sign-in-window')).toBeNull()
    await openFor('acc-work', null)
    expect(checked('sign-in-who-same')).toBe(false)
    expect(checked('sign-in-who-different')).toBe(false)
    expect(isOff('sign-in-continue')).toBe(true)
    await close()
    await openFor('acc-work', 'different')
    await close()
    await openFor('acc-work', null)
    expect(checked('sign-in-who-different')).toBe(false)
    expect(isOff('sign-in-continue')).toBe(true)
    expect(pa.signInAgain).not.toHaveBeenCalled()
  })

  it('names the account and both answers; a different account leaves the old one as it is', async () => {
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key', null)
    expect(q('sign-in-head-name')?.textContent).toBe('Personal')
    expect(q('sign-in-who-same')?.textContent).toBe('The same accountKeeps name and conversations')
    expect(q('sign-in-who-different')?.textContent).toBe('A different accountAdds a new account')
    // acc-key is an API key: a key names no account, so another key is taken as this account.
    expect(q('sign-in-who-same')?.title).toBe(KEY_HINT)
    expect(q('sign-in-who-different')?.title).toBe('Personal stays as it is.')
    expect(q('sign-in-window')!.querySelector('input[type="checkbox"]')).toBeNull()
    // The answers do not change with the choice.
    await click('sign-in-who-same')
    expect(q('sign-in-who-same')?.title).toBe(KEY_HINT)
    expect(q('sign-in-who-different')?.title).toBe('Personal stays as it is.')
  })

  it('the hover of "The same account" follows the account\'s method and sign-in: another account becomes a new account only where it is signed in now, one with nobody on record takes whoever signs in, and a key names no account', async () => {
    const known = (a: AccountView): AccountView => ({ ...a, personOnRecord: true })
    const keySignedIn = account({ id: 'acc-key-in', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', lastKnownAuthState: 'signed-in', authMethod: 'apiKey' })
    const nobodyIn = { ...work, id: 'acc-nobody-in' }
    const nobodyOut = { ...signedOut, id: 'acc-nobody-out' }
    const unsure = account({ id: 'acc-unsure', providerId: 'codex', identityId: 'id-personal', lastKnownAuthState: 'unknown' })
    render(snapshot({ accounts: [known(work), known(expired), known(signedOut), known(unsure), nobodyIn, nobodyOut, keyAccount, known(keySignedIn)] }))
    // Signed in: signed in again in a new folder, where another account becomes a new account.
    await openFor('acc-work', null)
    expect(q('sign-in-who-same')?.title).toBe(ADDED_HINT)
    await close()
    // Expired, signed out or not known: signed in again in the account's own folder, where an account other than the one on record is held for the user to confirm.
    for (const id of ['acc-exp', 'acc-out', 'acc-unsure']) {
      await openFor(id, null)
      expect(q('sign-in-who-same')?.title, id).toBe(HELD_HINT)
      await close()
    }
    // Nobody on record: signed out, there is no one to tell the next person from; signed in, main reads who it is first.
    for (const [id, hint] of [['acc-nobody-in', READ_FIRST_HINT], ['acc-nobody-out', NOBODY_HINT]]) {
      await openFor(id, null)
      expect(q('sign-in-who-same')?.title, id).toBe(hint)
      await close()
    }
    // An API key, signed out or signed in: the same, whatever the sign-in state (the method comes first).
    await openFor('acc-key', null)
    expect(q('sign-in-who-same')?.title).toBe(KEY_HINT)
    await close()
    await openFor('acc-key-in', null)
    expect(q('sign-in-who-same')?.title).toBe(KEY_HINT)
  })

  it('"The same account" signs it in again with the explicit yes and takes the key here (P3.3)', async () => {
    pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, keyAccount] }))
    // A change of mind: the last answer is the one that counts.
    await openFor('acc-key', 'different')
    await click('sign-in-who-same')
    expect(checked('sign-in-who-same')).toBe(true)
    expect(checked('sign-in-who-different')).toBe(false)
    expect(isOff('sign-in-continue')).toBe(false)
    await click('sign-in-continue')
    typeKey(q('sign-in-key') as HTMLInputElement, KEY)
    await click('sign-in-key-continue')
    expect(pa.issueSecretHandle).toHaveBeenCalledTimes(1)
    expect(pa.signInAgain).toHaveBeenCalledTimes(1)
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-key', method: 'apiKey', secretHandle: HANDLE, sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(q('sign-in-window')).toBeNull()
  })

  it('"A different account" adds a new account in the same window, and nothing of the old one runs or is taken (P3.3)', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    render(snapshot({ accounts: [work, keyAccount] }))
    // API key: the way chosen here stays, and the new account is at its key step.
    await openFor('acc-key', 'same')
    await click('sign-in-who-different')
    expect(checked('sign-in-who-different')).toBe(true)
    expect(checked('sign-in-who-same')).toBe(false)
    expect(q('sign-in-naming')).toBeTruthy()
    expect(q('sign-in-head')).toBeNull()
    expect(checked('sign-in-way-apiKey')).toBe(true)
    await click('sign-in-continue')
    expect(q('sign-in-again-form')).toBeNull()
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'apiKey' })
    expect(q('sign-in-key')).toBeTruthy()
    await click('sign-in-cancel')
    expect(q('sign-in-window')).toBeNull()

    // ChatGPT: the new account's own sign-in starts.
    pa.beginSetup.mockClear()
    await openFor('acc-work', 'different')
    await click('sign-in-continue')
    expect(pa.beginSetup).toHaveBeenCalledWith({ providerId: 'codex', method: 'browser' })
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-new', method: 'browser' })
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  it('"A different account" sends the name and colour shown once, when its sign-in ends', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work', 'different')
    typeInto(q('sign-in-name') as HTMLInputElement, 'Third')
    await click('sign-in-colour-rose')
    await click('sign-in-continue')
    expect(pa.completeSetup).toHaveBeenCalledExactlyOnceWith({ accountId: 'acc-new', identity: { mode: 'new', friendlyName: 'Third', colourKey: 'rose' } })
    expect(q('sign-in-window')).toBeNull()
  })

  it('on a signed-in account it runs Sign in again (main stages it) and closes on success (P3.3)', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-work', method: 'browser', sameAccount: true })
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(q('sign-in-window')).toBeNull()
  })

  it('Cancel while main stops a sign in again: the window says Stopping, the waiting part\'s column, and its status was one too', async () => {
    pa.signInAgain.mockImplementation(() => new Promise(() => {}))
    pa.cancelSignIn.mockImplementation(() => new Promise(() => {}))
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-continue')
    waitColumn('sign-in-wait', 'Starting Codex')
    await click('sign-in-cancel')
    waitColumn('sign-in-stopping', 'Stopping')
  })

  it('says it is carrying the earlier conversations over, and what it left behind before it closes (P3.3 final review round, F2, F3)', async () => {
    let answer: (v: unknown) => void = () => {}
    pa.signInAgain.mockImplementation(() => new Promise((r) => { answer = r }))
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-continue')
    act(() => { signInOutput?.({ accountId: 'acc-work', text: 'https://auth.example/x' }) })
    // Another account's step is not this window's.
    act(() => { signInOutput?.({ accountId: 'acc-other', text: '', phase: 'carrying-history' }) })
    expect(q('sign-in-wait')?.textContent).toContain('Finish in your browser')
    // The step main names; no output line of its own.
    act(() => { signInOutput?.({ accountId: 'acc-work', text: '', phase: 'carrying-history' }) })
    expect(q('sign-in-wait')?.textContent).toContain('Bringing your conversations over')
    expect(q('sign-in-moving')?.title).toBe(signInPhaseText('carrying-history'))
    expect(q('sign-in-moving')?.title).toContain('earlier conversations')
    await act(async () => { answer({ ok: true, state: 'signed-in', notCarriedOver: 2 }) })
    await flush()
    // Files left behind are said before it closes.
    expect(q('sign-in-window')).toBeTruthy()
    expect(q('sign-in-left')?.textContent).toBe('2 files left behind')
    expect(q('sign-in-left-full')?.textContent).toBe(notCarriedOverText(2))
    expect(q('sign-in-cancel')).toBeNull()
    await click('sign-in-close')
    expect(q('sign-in-window')).toBeNull()
    expect(notCarriedOverText(1)).toContain('1 earlier conversation file was not carried over')
    expect(notCarriedOverText(1)).toContain("It stays in the account's old folder while that folder is kept.")
    expect(notCarriedOverText(2)).toContain('2 earlier conversation files were not carried over')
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
    await click('sign-in-continue')
    expect(q('sign-in-another')?.textContent).toBe('This is another account')
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    await click('sign-in-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-sep' }))
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    expect(q('sign-in-window')).toBeNull()
  })

  it('a managed account never sends the acknowledgement meant for this computer\'s own sign-in (review round 1, S2)', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work] }))
    await openFor('acc-work')
    await click('sign-in-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-work', method: 'browser', sameAccount: true })
  })

  it('asks the same question of an account with no label', async () => {
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out', null)
    expect(q('sign-in-head-name')?.textContent).toBe('Personal')
    expect(q('sign-in-who-same')?.textContent).toContain('The same account')
    expect(q('sign-in-who-different')?.textContent).toContain('A different account')
  })

  it("offers only the account's recorded method family, with the recorded one selected", async () => {
    render(snapshot({ accounts: [work, expired, keyAccount] }))
    await openFor('acc-exp')
    expect(q('sign-in-way-browser')).toBeTruthy()
    expect(checked('sign-in-way-device')).toBe(true)
    expect(q('sign-in-way-apiKey')).toBeNull()
    await close()
    await openFor('acc-key')
    expect(checked('sign-in-way-apiKey')).toBe(true)
    expect(q('sign-in-way-browser')).toBeNull()
    expect(q('sign-in-way-device')).toBeNull()
  })

  it('sends an API key only through sendSecret, clears the field, and closes on success', async () => {
    pa.issueSecretHandle.mockResolvedValue({ ok: true, handle: HANDLE })
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-continue')

    const input = q('sign-in-key') as HTMLInputElement
    typeKey(input, KEY)
    await click('sign-in-key-continue')

    expect(input.value).toBe('')
    expect(pa.issueSecretHandle).toHaveBeenCalledWith('acc-key')
    expect(pa.sendSecret).toHaveBeenCalledTimes(1)
    expect(pa.sendSecret).toHaveBeenCalledWith({ handle: HANDLE, secret: KEY })
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-key', method: 'apiKey', secretHandle: HANDLE, sameAccount: true })
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    assertKeyNowhere(KEY)
    expect(q('sign-in-window')).toBeNull()
  })

  it('never sends the key or signs in after Cancel while the handle is being issued', async () => {
    let answerHandle: (r: unknown) => void = () => {}
    pa.issueSecretHandle.mockImplementation(() => new Promise((r) => { answerHandle = r }))
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-continue')
    typeKey(q('sign-in-key') as HTMLInputElement, KEY)
    await click('sign-in-key-continue')
    await close()
    await act(async () => { answerHandle({ ok: true, handle: HANDLE }) })
    await flush()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(q('sign-in-window')).toBeNull()
  })

  it('never sends the key or signs in when the window goes away without Cancel while the handle is being issued', async () => {
    let answerHandle: (r: unknown) => void = () => {}
    pa.issueSecretHandle.mockImplementation(() => new Promise((r) => { answerHandle = r }))
    render(snapshot({ accounts: [work, keyAccount] }))
    await openFor('acc-key')
    await click('sign-in-continue')
    typeKey(q('sign-in-key') as HTMLInputElement, KEY)
    await click('sign-in-key-continue')
    unmountNow()
    // The handle arrives after the unmount but before the deferred cleanup.
    await act(async () => { answerHandle({ ok: true, handle: HANDLE }) })
    await flush()
    await tick()
    await flush()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signInAgain).not.toHaveBeenCalled()
  })

  it('keeps focus inside: Tab from the last control wraps while the form\'s button is off', async () => {
    // No method of the account's family is available here: nothing to continue with.
    const s = snapshot({ accounts: [work, keyAccount] })
    s.providers[1] = { ...s.providers[1], signInMethods: { ...s.providers[1].signInMethods, apiKey: { enabled: false, labelExperimental: false } } }
    render(s)
    await openFor('acc-key')
    expect(isOff('sign-in-continue')).toBe(true)
    expect(q('sign-in-no-way')?.textContent).toBe('No sign-in method for this account is available here.')
    act(() => { q('sign-in-continue')!.focus() })
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => { document.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(q('sign-in-window-close'))
  })

  it('shows a failure to record the new sign-in, and does not close as a success', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'persist-failed', state: 'signed-in', message: 'The change could not be saved.' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-continue')
    expect(q('sign-in-failed-why')?.textContent).toBe('The change could not be saved.')
    expect(q('sign-in-window')).toBeTruthy()
  })

  it("starts on the account's recorded method", async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    render(snapshot({ accounts: [work, expired] }))
    await openFor('acc-exp')
    await click('sign-in-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-exp', method: 'device', sameAccount: true })
  })

  it('runs the browser sign-in with that method, and Cancel stops it', async () => {
    let finish: (r: unknown) => void = () => {}
    pa.signInAgain.mockImplementation(() => new Promise((r) => { finish = r }))
    pa.cancelSignIn.mockImplementation(async () => { finish({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    render(snapshot({ accounts: [work, expired] }))
    await openFor('acc-exp')
    await click('sign-in-way-browser')
    await click('sign-in-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-exp', method: 'browser', sameAccount: true })
    act(() => { signInOutput!({ accountId: 'acc-exp', text: 'Opening https://auth.example.com/login' }) })
    expect(q('sign-in-open')).toBeTruthy()
    await click('sign-in-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledWith('acc-exp')
    expect(q('sign-in-window')).toBeNull()
  })

  it('says the account is in use when it is refused for that', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'consumers', consumers: 2, message: 'Sessions or operations are using this account.' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-continue')
    expect(q('sign-in-failed-why')?.textContent).toBe('This account is in use (2).')
    expect(q('sign-in-window')).toBeTruthy()
  })

  it('points at "This is still my account" when the new sign-in blocked the account, and does not close', async () => {
    pa.signInAgain.mockResolvedValue({ ok: false, code: 'sign-in-changed', state: 'signed-in', message: 'x' })
    render(snapshot({ accounts: [work, signedOut] }))
    await openFor('acc-out')
    await click('sign-in-continue')
    expect(q('sign-in-failed-why')?.textContent).toContain('This is still my account')
    expect(q('sign-in-window')).toBeTruthy()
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
    await signInBy('apiKey')
    typeKey(q('sign-in-key') as HTMLInputElement, 'sk-test-DO-NOT-KEEP-99cc')
    await click('sign-in-key-continue')
    expect(order).toEqual(['yes', 'begin', 'handle', 'signIn'])
    expect(q('sign-in-named')).toBeTruthy()
  })

})
