// @vitest-environment jsdom
/**
 * Settings, Accounts: providers
 * and defaults. Rendered from a fixture snapshot, with
 * window.electronAPI.providerAccounts mocked. Dialogs portal to
 * document.body, so every query here is on the document.
 *
 * Verifies what the tab keeps:
 *   - the Providers card: real marks, the Beta pill only for a beta
 *     descriptor, the status line, the last-provider refusal and the in-use
 *     count under the switch, which follows the count each snapshot carries;
 *   - which account each provider's code reviews use, why reviews cannot run
 *     on it and the next step on the Accounts page, the macOS callout, the
 *     cleared notice;
 *   - registry-not-ready, the external sign-in never offered, archived
 *     accounts and unfinished setups (Resume, Discard).
 * The accounts themselves are on the Accounts page: their rows' tests moved
 * to accounts-line-parity.test.tsx, accounts-page.test.tsx and
 * accounts-dialogs.test.tsx (the mapping is in the CONTEXT.d fragment).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, AccountView, ProviderInstallationView, SignInOutputEvent } from '../../../src/shared/providers'
import type { AccountProfile } from '../../../src/shared/account-types'
import { useProviderAccountsStore, canOfferMakeReviewer } from '../../../src/renderer/stores/providerAccountsStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { WEB_SIGN_IN_MODE_LABELS } from '../../../src/shared/account-web-session'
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
  // The Claude web places section reads it; not under test.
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

const { AccountsSurface } = await import('../../../src/renderer/components/settings/accounts/AccountsSurface')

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

function render(s: AccountsSnapshot) {
  useProviderAccountsStore.setState({ snapshot: s, loaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(React.createElement(AccountsSurface)) })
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


describe('Providers card', () => {
  it('shows each provider with its real mark, no Beta label, and its status', () => {
    // [host] P4.11 (row 54): the Codex "Beta" labels come off in the release
    // where parity lands; both registered descriptors are stable.
    _resetRendererProviderRegistryForTest()
    composeRendererProviders()
    render(snapshot())
    expect(q('provider-row-claude')!.querySelector('[data-testid="provider-mark-claude"]')).toBeTruthy()
    expect(q('provider-row-codex')!.querySelector('[data-testid="provider-mark-codex"]')).toBeTruthy()
    expect(q('provider-beta-codex')).toBeNull()
    expect(q('provider-beta-claude')).toBeNull()
    expect(q('provider-status-claude')?.textContent).toBe('Claude Code 2.1.281 - ready')
  })

  it('[host] the Beta pill still follows the descriptor\'s maturity (WP1.21: labelled with provider maturity)', () => {
    _resetRendererProviderRegistryForTest()
    registerRendererProvider(claudeDescriptor)
    registerRendererProvider({ ...codexDescriptor, maturity: 'beta' })
    try {
      render(snapshot())
      expect(q('provider-beta-codex')?.textContent).toBe('Beta')
      expect(q('provider-beta-claude')).toBeNull()
    } finally {
      // The composed registry again, so a failure here costs no other case.
      _resetRendererProviderRegistryForTest()
      composeRendererProviders()
    }
  })

  it('says "At least one provider stays on." under the switch when the last one is turned off', async () => {
    pa.setEnabled.mockResolvedValue({ ok: false, code: 'last-provider', message: 'At least one provider must stay on.' } as never)
    render(snapshot())
    await act(async () => { (q('provider-row-codex')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', false)
    expect(q('provider-error-codex')?.textContent).toBe('At least one provider stays on.')
    // Refused by main: nothing is saved.
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it("saves the provider's on/off once main agrees, so a saved off cannot bounce it back", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: false } } as never)
    const s = snapshot()
    s.providers[1] = { ...s.providers[1], enabled: false }
    render(s)
    await act(async () => { (q('provider-row-codex')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', true)
    // A switch the user makes is an answer to "do you use Codex?", saved with it.
    expect(updateSettings).toHaveBeenCalledWith({ codexEnabled: true, codexAnswered: true })
    expect(pa.setEnabled.mock.invocationCallOrder[0]).toBeLessThan(updateSettings.mock.invocationCallOrder[0])
    await act(async () => { (q('provider-row-claude')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    // Claude Code has no answer key.
    expect(updateSettings).toHaveBeenLastCalledWith({ claudeEnabled: false })
  })

  it('a Codex the user has not answered for never reads On: Not set up, the way to set it up, and the switch records the yes', async () => {
    const s = snapshot()
    s.providers[1] = { ...s.providers[1], preference: 'undecided', discoveryState: 'unchecked', version: undefined }
    render(s)
    const row = q('provider-row-codex')!
    expect(q('provider-switch-text-codex')?.textContent).toBe('Not set up')
    expect(row.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
    expect(q('provider-status-codex')?.textContent).toBe('Codex is not set up yet')
    expect(q('provider-not-set-up-codex')?.textContent).toBe('Turn Codex on to set it up, then add a Codex account on the Accounts page.')
    // Main does not look for its CLI while it is not set up: no Check now.
    expect(q('provider-check-again-codex')).toBeNull()
    await act(async () => { (row.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', true)
    expect(updateSettings).toHaveBeenCalledWith({ codexEnabled: true, codexAnswered: true })
    // Claude Code reads On as before.
    expect(q('provider-switch-text-claude')?.textContent).toBe('On')
  })

  it('a Claude Code preference main could not read never reads "Not set up": Claude Code has no answer to give', () => {
    const s = snapshot()
    s.providers[0] = { ...s.providers[0], preference: 'undecided' }
    render(s)
    expect(q('provider-switch-text-claude')?.textContent).toBe('On')
    expect(q('provider-not-set-up-claude')).toBeNull()
    expect(q('provider-status-claude')?.textContent).not.toContain('not set up')
  })

  it('says the provider is in use, with the count, when something holds it', async () => {
    pa.setEnabled.mockResolvedValue({ ok: false, code: 'consumers', consumers: 3, message: 'Sessions or operations are using this account.' } as never)
    render(snapshot())
    await act(async () => { (q('provider-row-codex')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(q('provider-error-codex')?.textContent).toBe('Codex is in use (3).')
  })

  // [host] P4.7 fix pass 3: the line follows the count main publishes with
  // each snapshot, on Claude Code's row and Codex's alike.
  const inUseSnapshot = (revision: number, claude: number, codex: number) => snapshot({
    revision,
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code', version: '2.1.281', inUse: claude }),
      provider({ providerId: 'codex', displayName: 'Codex', version: '0.155.1', inUse: codex }),
    ],
  })
  async function refuseBothSwitches(): Promise<void> {
    pa.setEnabled.mockResolvedValue({ ok: false, code: 'consumers', consumers: 1, message: 'Sessions or operations are using this account.' } as never)
    for (const id of ['codex', 'claude']) {
      await act(async () => { (q(`provider-row-${id}`)!.querySelector('[role="switch"]') as HTMLElement).click() })
      await flush()
    }
    expect(q('provider-error-codex')?.textContent).toBe('Codex is in use (1).')
    expect(q('provider-error-claude')?.textContent).toBe('Claude Code is in use (1).')
  }

  it('the in-use line follows the count each new snapshot carries, and goes once nothing holds the provider [host]', async () => {
    // The snapshot from before the refusal carries no count yet.
    render(snapshot())
    await refuseBothSwitches()
    act(() => { useProviderAccountsStore.getState().receive(inUseSnapshot(2, 1, 2)) })
    expect(q('provider-error-codex')?.textContent).toBe('Codex is in use (2).')
    expect(q('provider-error-claude')?.textContent).toBe('Claude Code is in use (1).')
    act(() => { useProviderAccountsStore.getState().receive(inUseSnapshot(3, 1, 0)) })
    expect(q('provider-error-codex')).toBeNull()
    expect(q('provider-switch-text-codex')?.textContent).toBe('On')
    expect(q('provider-error-claude')?.textContent).toBe('Claude Code is in use (1).')
    act(() => { useProviderAccountsStore.getState().receive(inUseSnapshot(4, 0, 0)) })
    expect(q('provider-error-claude')).toBeNull()
  })

  // [host] P4.7 fix pass 4: main pushes a new snapshot each time the count
  // moves after a refusal (provider-in-use.test.ts); the row reads none of
  // its own, however long the line shows.
  it('while the line shows, the row reads no snapshot of its own; the next snapshot main pushes ends it [host]', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      // The last snapshot already said 0; main's push after the refusal says it again.
      render(inUseSnapshot(1, 0, 0))
      await refuseBothSwitches()
      pa.snapshot.mockClear()
      await act(async () => { vi.advanceTimersByTime(10 * 60_000) })
      expect(pa.snapshot).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
      expect(q('provider-error-codex')?.textContent).toBe('Codex is in use (1).')
      act(() => { useProviderAccountsStore.getState().receive(inUseSnapshot(2, 0, 0)) })
      expect(q('provider-error-codex')).toBeNull()
      expect(q('provider-error-claude')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('says the change was not saved when the settings save does not land (it resolves false; it does not throw)', async () => {
    updateSettings.mockResolvedValueOnce(false as never)
    render(snapshot())
    await act(async () => { (q('provider-row-codex')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', false)
    expect(q('provider-error-codex')?.textContent).toBe('The change could not be saved.')
  })

  it("shows another refusal's own message", async () => {
    pa.setEnabled.mockResolvedValue({ ok: false, code: 'persist-failed', message: 'The change could not be saved.' } as never)
    render(snapshot())
    await act(async () => { (q('provider-row-claude')!.querySelector('[role="switch"]') as HTMLElement).click() })
    await flush()
    expect(q('provider-error-claude')?.textContent).toBe('The change could not be saved.')
  })
})

describe('Code reviews: the Claude Code line', () => {
  it('shows the reviewer line with "(default)", the fallback note, and says when reviews cannot run on it', () => {
    const s = snapshot()
    s.providers[0] = { ...s.providers[0], review: { ready: false, accountId: claudeMain.id, source: 'provider-default' } }
    render(s)
    expect(q('reviewer-line-claude-account')?.textContent).toBe('Me (default)')
    expect(q('reviewer-line-claude')?.textContent).toContain('When none is set, reviews use the default account.')
    expect(q('reviewer-not-ready-claude')?.textContent).toBe("Reviews can't run on it right now.")
    expect(q('reviewer-line-codex-account')?.textContent).toBe('Personal (reviewer)')
    expect(q('reviewer-not-ready-codex')).toBeNull()
  })

  it('shows the macOS review callout on macOS only', () => {
    ;(window as any).electronPlatform = 'darwin'
    render(snapshot())
    expect(q('reviewer-mac-callout')?.textContent).toBe('Claude reviews on macOS use your normal Claude sign-in.')
    unmountNow()
    ;(window as any).electronPlatform = 'win32'
    render(snapshot())
    expect(q('reviewer-mac-callout')).toBeNull()
  })

  it('shows the cleared-reviewer notice once, in the macOS wording', () => {
    ;(window as any).electronPlatform = 'darwin'
    render(snapshot({ reviewerNotices: [{ providerId: 'claude', message: 'On macOS only the normal sign-in can review.' }] }))
    const notices = document.querySelectorAll('[data-testid="reviewer-notice-claude"]')
    expect(notices).toHaveLength(1)
    expect(notices[0].textContent).toBe('Your earlier Claude reviewer was cleared: on macOS only the normal Claude sign-in can be the Claude reviewer.')
    expect(q('reviewer-notice-codex')).toBeNull()
  })
})

describe('reviewer line: why reviews cannot run, and what to do', () => {
  const EXTERNAL_WHY = "Reviews can't run on it: you confirm each launch on this computer's own sign-in, and a review has no one to confirm it."
  const UNVERIFIED_WHY = "Reviews can't run on it: you confirm each launch on an unverified sign-in, and a review has no one to confirm it."
  const ADD_CODEX = "On the Accounts page, add another Codex account, then choose Make reviewer in its menu."
  const localDefault = { ...local, isProviderDefault: true }
  const spare = { ...work, isProviderDefault: false }
  const unvHome = { ...claudeHome, unverified: true, identityAssurance: 'realm-only' as const }
  function codexReview(accounts: AccountView[], accountId: string, source: 'provider-default' | 'reviewer-default' = 'provider-default') {
    const s = snapshot({ accounts: [...accounts, claudeMain, claudeHome] })
    s.providers[1] = { ...s.providers[1], review: { ready: false, accountId, source } }
    return s
  }
  function claudeReview(accounts: AccountView[]) {
    const s = snapshot({ accounts: [work, ...accounts] })
    s.providers[0] = { ...s.providers[0], review: { ready: false, accountId: unvHome.id, source: 'reviewer-default' } }
    return s
  }

  it("this computer's own sign-in as the only Codex account: says why, then add an account and Make reviewer on the Accounts page", () => {
    render(codexReview([localDefault], local.id))
    expect(q('reviewer-line-codex-account')?.textContent).toBe("This computer's Codex (~/.codex) (default)")
    expect(q('reviewer-not-ready-codex')?.textContent).toBe(`${EXTERNAL_WHY} ${ADD_CODEX}`)
  })

  it("with another Codex account that can review: points at Make reviewer in that account's menu", async () => {
    render(codexReview([localDefault, spare], local.id))
    expect(q('reviewer-not-ready-codex')?.textContent).toBe(`${EXTERNAL_WHY} On the Accounts page, choose Make reviewer in another Codex account's menu.`)
    // The account it points at is one whose line's menu offers Make reviewer.
    expect(canOfferMakeReviewer(codexReview([localDefault, spare], local.id), spare)).toBe(true)
  })

  it('never counts an account whose menu has no Make reviewer: refused, blocked, inactive or unverified', () => {
    render(codexReview([localDefault, refused, old, parked, unv], local.id))
    expect(q('reviewer-not-ready-codex')?.textContent).toBe(`${EXTERNAL_WHY} ${ADD_CODEX}`)
  })

  it('an unverified Claude sign-in: Make reviewer on another Claude account, else add another account, on the Accounts page', () => {
    render(claudeReview([claudeMain, unvHome]))
    expect(q('reviewer-not-ready-claude')?.textContent).toBe(`${UNVERIFIED_WHY} On the Accounts page, choose Make reviewer in another Claude account's menu.`)
    unmountNow()
    render(claudeReview([unvHome]))
    expect(q('reviewer-not-ready-claude')?.textContent).toBe(`${UNVERIFIED_WHY} On the Accounts page, add another Claude account, then choose Make reviewer in its menu.`)
  })

  it('on macOS, where the Accounts page adds no second Claude account, gives only the reason', () => {
    ;(window as any).electronPlatform = 'darwin'
    render(claudeReview([unvHome]))
    expect(q('reviewer-not-ready-claude')?.textContent).toBe(UNVERIFIED_WHY)
  })

  it("a platform refusal: the refusal's own message", () => {
    const refusedReviewer = { ...personal, reviewRefusal: { reason: 'platform' as const, message: 'This account cannot run reviews on this computer.' } }
    render(codexReview([work, refusedReviewer], personal.id, 'reviewer-default'))
    expect(q('reviewer-not-ready-codex')?.textContent).toBe('This account cannot run reviews on this computer.')
  })

  it('anything else keeps the plain line', () => {
    for (const held of [{ lifecycle: 'inactive' as const }, { operationalState: 'blocked' as const }, { signingIn: true as const }]) {
      render(codexReview([work, { ...personal, ...held }], personal.id, 'reviewer-default'))
      expect(q('reviewer-not-ready-codex')?.textContent, JSON.stringify(held)).toBe("Reviews can't run on it right now.")
      unmountNow()
    }
  })

})

describe('registry, adoption and pending setups', () => {
  it('says once that the account list is unavailable and keeps the rest of the tab', () => {
    render(snapshot({ registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] }))
    expect(q('accounts-registry-callout')?.textContent).toContain('The account list is not available right now.')
    expect(document.querySelectorAll('[data-testid="accounts-registry-callout"]')).toHaveLength(1)
    expect(q('provider-accounts-codex')).toBeNull()
    expect(q('providers-card')).toBeTruthy()
    expect(q('settings-accounts-moved')).toBeTruthy()
  })

  it('P3.4 (row 14): with Claude Code off the callout does not say the Claude accounts still work', () => {
    const recovery = snapshot({ registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] })
    render(recovery)
    expect(q('accounts-registry-callout')?.textContent).toBe('The account list is not available right now. Your Claude accounts still work.')
    unmountNow()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true } } as never)
    render(recovery)
    expect(q('accounts-registry-callout')?.textContent).toBe('The account list is not available right now.')
  })

  it('shows no callout when the registry is ready', () => {
    render(snapshot())
    expect(q('accounts-registry-callout')).toBeNull()
  })

  // O5 (owner decision 2026-10-11): Settings, Accounts never offers this
  // computer's own Codex sign-in, whatever main names or recorded about it,
  // answered or not. Add account on the Accounts page is the way in.
  it("never offers this computer's Codex sign-in, whatever main recorded, answered or not", () => {
    const markers = [undefined, { outcome: 'registered', at: 1 }, { outcome: 'none', at: 1 }, { outcome: 'skipped', reason: 'unavailable', at: 1 }, { outcome: 'skipped', reason: 'no-answer', at: 1 }, { outcome: 'skipped', reason: 'no-cli', at: 1 }, { outcome: 'skipped', reason: 'overlap', at: 1 }]
    for (const marker of markers) {
      for (const preference of ['on', 'undecided'] as const) {
        const s = snapshot({ accounts: [work], externalDefaults: [{ providerId: 'codex', home: '~/.codex', ...(marker ? { marker } : {}) } as never] })
        s.providers[1] = { ...s.providers[1], preference }
        render(s)
        const what = `${JSON.stringify(marker ?? null)} ${preference}`
        for (const id of ['external-adoption-codex', 'external-adoption-text-codex', 'adopt-external-codex', 'confirm-uses-codex']) expect(q(id), `${what} ${id}`).toBeNull()
        const text = document.body.textContent!
        for (const said of ["Use this computer's Codex sign-in", 'Yes, I use Codex', 'Check again', '~/.codex']) expect(text, `${what} ${said}`).not.toContain(said)
        unmountNow()
      }
    }
    expect(pa.adoptExternal).not.toHaveBeenCalled()
    expect(pa.probeExternal).not.toHaveBeenCalled()
  })

  // Review: the two subheads under the
  // accounts read alike, 12 px with the same space under them.
  it('Archived (N) and Unfinished setups read alike', () => {
    const setup = { accountId: 'acc-half', providerId: 'codex' as const, method: 'browser' as const, state: 'credentials-written' as const, external: false, createdAt: 1, signingIn: false }
    render(snapshot({ accounts: [work, gone], pendingSetups: [setup] }))
    const archived = q('archived-accounts-codex')!.firstElementChild as HTMLElement
    const pending = q('pending-setups-codex')!.firstElementChild as HTMLElement
    expect(archived.textContent).toBe('Archived (1)')
    expect(pending.textContent).toBe('Unfinished setups')
    expect(archived.className).toBe('text-[12px] font-semibold mb-1')
    expect(pending.className).toBe(archived.className)
  })

  it('lists an unfinished setup with Discard, and Resume continues it at the naming step', async () => {
    const setup = { accountId: 'acc-half', providerId: 'codex' as const, method: 'browser' as const, state: 'credentials-written' as const, external: false, createdAt: 1, signingIn: false }
    pa.completeSetup.mockResolvedValue({ ok: true, accountId: 'acc-half' })
    render(snapshot({ pendingSetups: [setup] }))
    await click('pending-setup-discard-acc-half')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-half')
    pa.abandonSetup.mockClear()

    await click('pending-setup-resume-acc-half')
    expect(q('add-account-step-name')).toBeTruthy()
    expect(pa.signIn).not.toHaveBeenCalled()
    await click('add-account-finish')
    expect(pa.completeSetup).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-half' }))
    expect(pa.abandonSetup).not.toHaveBeenCalled()
  })

  it('a Discard that did not finish is listed as such, with Discard only (P3.3 review round 2)', async () => {
    const cut = { accountId: 'acc-cut', providerId: 'codex' as const, method: 'browser' as const, state: 'discarding' as const, external: false, createdAt: 1, signingIn: false }
    render(snapshot({ pendingSetups: [cut] }))
    expect(q('pending-setup-acc-cut')?.textContent).toContain('Discarding did not finish; Discard finishes it')
    expect(q('pending-setup-resume-acc-cut')).toBeNull()
    await click('pending-setup-discard-acc-cut')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-cut')
  })

  it('a sign-in running now on an unfinished setup is shown as running: the waiting part\'s edge, Discard held', async () => {
    const running = { accountId: 'acc-run', providerId: 'codex' as const, method: 'browser' as const, state: 'started' as never, external: false, createdAt: 1, signingIn: true }
    render(snapshot({ pendingSetups: [running] }))
    expect(q('pending-setup-acc-run')?.textContent).toContain('Signing in now')
    const wait = q('pending-setup-signing-wait')!
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    expect(wait.querySelector('output')!.textContent).toBe('Signing in now')
    expect((q('pending-setup-discard-acc-run') as HTMLButtonElement).disabled).toBe(true)
  })

  it('a Discard running now is shown as running, with no Discard, until it ends (P3.3 VM round, V1)', async () => {
    const running = { accountId: 'acc-cut', providerId: 'codex' as const, method: 'browser' as const, state: 'discarding' as const, external: false, createdAt: 1, signingIn: false, discardRunning: true as const, replacesAccountId: 'acc-work' }
    const s = snapshot({ pendingSetups: [running] })
    render(s)
    expect(q('pending-setup-acc-cut')?.textContent).toContain('Discarding now')
    // The word is the waiting part: an edge with the light running, drawn at once (the press that started it asked for it).
    const wait = q('pending-setup-discarding-wait')!
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    expect(wait.querySelector('output')!.textContent).toBe('Discarding now')
    expect(q('pending-setup-acc-cut')?.textContent).not.toContain('Discard finishes it')
    expect(q('pending-setup-discard-acc-cut')).toBeNull()
    expect(q('pending-setup-resume-acc-cut')).toBeNull()
    // It ended without finishing: Discard is offered again.
    const { discardRunning: _r, ...ended } = running
    act(() => { useProviderAccountsStore.setState({ snapshot: { ...s, revision: 2, pendingSetups: [ended] } }) })
    expect(q('pending-setup-acc-cut')?.textContent).toContain('Discarding did not finish; Discard finishes it')
    expect(q('pending-setup-discard-acc-cut')).toBeTruthy()
  })

  it('a sign in again the app did not finish is named for its account, with Discard only, and not listed while its dialog runs it (P3.3)', async () => {
    const again = { accountId: 'acc-stg', providerId: 'codex' as const, method: 'browser' as const, state: 'credentials-written' as const, external: false, createdAt: 1, signingIn: false, replacesAccountId: 'acc-work' }
    render(snapshot({ pendingSetups: [again] }))
    expect(q('pending-setup-acc-stg')?.textContent).toContain('Sign in again for Work, not finished')
    expect(q('pending-setup-acc-stg')?.textContent).toContain('Discard it, then sign in again')
    expect(q('pending-setup-resume-acc-stg')).toBeNull()
    await click('pending-setup-discard-acc-stg')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-stg')
    unmountNow()
    render(snapshot({ pendingSetups: [{ ...again, signingIn: true }] }))
    expect(q('pending-setup-acc-stg')).toBeNull()
  })

  // Main refuses a sign-in of a Codex the user has not answered for (as not
  // set up): resuming one is adding an account, so the yes goes first. Main's
  // switch pushes the answered snapshot, as it does in the app.
  const unansweredWith = (setup: object) => {
    const s = snapshot({ pendingSetups: [setup as never] })
    s.providers[1] = { ...s.providers[1], preference: 'undecided' }
    return s
  }
  const answeredOnSwitch = (order: string[], s: AccountsSnapshot) => {
    pa.setEnabled.mockImplementation(async () => {
      order.push('yes')
      useProviderAccountsStore.setState({ snapshot: { ...s, revision: 2, providers: [s.providers[0], { ...s.providers[1], preference: 'on' }] } })
      return { ok: true }
    })
  }

  it('resuming a browser sign-in while Codex is not answered records the yes first, then signs in', async () => {
    const setup = { accountId: 'acc-half', providerId: 'codex' as const, method: 'browser' as const, state: 'pending' as const, external: false, createdAt: 1, signingIn: false }
    const s = unansweredWith(setup)
    const order: string[] = []
    answeredOnSwitch(order, s)
    pa.signIn.mockImplementation(async () => { order.push('signIn'); return { ok: true, state: 'signed-in' } })
    render(s)
    await click('pending-setup-resume-acc-half')
    expect(order).toEqual(['yes', 'signIn'])
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', true)
    expect(updateSettings).toHaveBeenCalledWith({ codexEnabled: true, codexAnswered: true })
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-half', method: 'browser' })
    expect(q('add-account-step-name')).toBeTruthy()
  })

  it('resuming an API-key setup while Codex is not answered records the yes before the key is handed over', async () => {
    const KEY = 'sk-test-DO-NOT-KEEP-77aa'
    const setup = { accountId: 'acc-key', providerId: 'codex' as const, method: 'apiKey' as const, state: 'pending' as const, external: false, createdAt: 1, signingIn: false }
    const s = unansweredWith(setup)
    const order: string[] = []
    answeredOnSwitch(order, s)
    pa.issueSecretHandle.mockImplementation(async () => { order.push('handle'); return { ok: true, handle: 'sec-0123456789abcdef0123456789abcdef' } })
    pa.signIn.mockImplementation(async () => { order.push('signIn'); return { ok: true, state: 'signed-in' } })
    render(s)
    await click('pending-setup-resume-acc-key')
    typeKey(q('add-account-key') as HTMLInputElement, KEY)
    await click('add-account-key-continue')
    expect(order).toEqual(['yes', 'handle', 'signIn'])
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-key', method: 'apiKey', secretHandle: 'sec-0123456789abcdef0123456789abcdef' })
    expect(q('add-account-step-name')).toBeTruthy()
  })

  it('a yes that could not be saved stops there: no key is handed over and no sign-in runs', async () => {
    const setup = { accountId: 'acc-key', providerId: 'codex' as const, method: 'apiKey' as const, state: 'pending' as const, external: false, createdAt: 1, signingIn: false }
    pa.setEnabled.mockResolvedValue({ ok: false, code: 'persist-failed', message: 'The change could not be saved.' } as never)
    render(unansweredWith(setup))
    await click('pending-setup-resume-acc-key')
    typeKey(q('add-account-key') as HTMLInputElement, 'sk-test-DO-NOT-KEEP-88bb')
    await click('add-account-key-continue')
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(q('add-account-dialog')!.textContent).toContain('The change could not be saved.')
  })
})

// From account-web-sign-in-mode.test.tsx (owner call 2026-08-26; #439):
// where claude.ai sign-in and the artifacts open is one choice each for
// every account, kept here; each account's line follows it.
describe('where claude.ai sign-in and the artifacts open', () => {
  const choose = async (id: string, value: string) => {
    const select = q(id) as HTMLSelectElement
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(select, value)
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it('the sign-in choice starts at the window, and a change writes the one setting for every account', async () => {
    render(snapshot())
    const select = q('web-sign-in-mode') as HTMLSelectElement
    expect(select.value).toBe('window')
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['window', 'pane'])
    // Both choices name the pane alike, and an
    // account's line that still opens there says so in the same words.
    expect(Array.from(select.options).map((o) => o.text)).toEqual(['Sign-in window (default)', 'In-app browser pane'])
    expect(Array.from((q('artifacts-open-target') as HTMLSelectElement).options).map((o) => o.text)).toEqual(['Separate window (default)', 'In-app browser pane'])
    expect(WEB_SIGN_IN_MODE_LABELS['internal-pane']).toBe('In-app browser pane')
    await choose('web-sign-in-mode', 'pane')
    expect(updateSettings).toHaveBeenCalledWith({ signInOpenTarget: 'pane' })
  })

  it('once chosen, the setting is what it shows', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, signInOpenTarget: 'pane', artifactsOpenTarget: 'pane' } } as never)
    render(snapshot())
    expect((q('web-sign-in-mode') as HTMLSelectElement).value).toBe('pane')
    expect((q('artifacts-open-target') as HTMLSelectElement).value).toBe('pane')
  })

  it('the artifacts twin sits beside it and writes its own setting', async () => {
    render(snapshot())
    expect((q('artifacts-open-target') as HTMLSelectElement).value).toBe('window')
    await choose('artifacts-open-target', 'pane')
    expect(updateSettings).toHaveBeenCalledWith({ artifactsOpenTarget: 'pane' })
    expect(updateSettings).not.toHaveBeenCalledWith({ signInOpenTarget: 'pane' })
  })

  it('with Claude Code off there is nothing to open: no section', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true }, updateSettings } as never)
    render(snapshot())
    expect(q('web-sign-in-mode')).toBeNull()
    expect(q('artifacts-open-target')).toBeNull()
  })
})
