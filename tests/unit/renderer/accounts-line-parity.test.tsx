// @vitest-environment jsdom
//
// Every ability a Settings,
// Accounts row had, on the account's line on the Accounts page, BEFORE the
// row went. One test per ability (the old test each replaces is named in
// CONTEXT.d/2026-12-03-b27-accounts-page-lane-1-2.md):
//  - a refusal for the tabs holding an account names each, with Go to, and
//    how many more (accounts-identity-lifecycle's "lifecycle blockers");
//  - why an account cannot run code reviews (the Claude section's refusal
//    lines; the Codex Confirm each launch badge);
//  - the isolation notice of a Claude Code account (AccountsPanel);
//  - "Linked with" (accounts-identity-lifecycle's "one row for both");
//  - a name or colour changed in two places (accounts-surface's conflict);
//  - a Claude Code account whose setup did not finish (AccountsPanel);
//  - the macOS note (AccountsPanel);
//  - a claude.ai sign-in in flight: its words, Cancel, its notice
//    (AccountWebSession); a chatgpt.com one (codex-web-account-row);
//  - the SSO browser beside the flow (account-web-sign-in-mode);
//  - Check sign-in's answer, Signing in now, how to fix this computer's own
//    sign-in, that it is being retired with Add account, an old sign-in left
//    behind, This is still my account (accounts-surface's Codex rows);
//  - signing out of, or archiving, this computer's own sign-in asks first
//    (accounts-surface's external acknowledgement);
//  - the web layer: Sign in again while signed in, Sign out once expired
//    (AccountWebSession, codex-web-account-row).
// Since 2.1.3-beta.31 the open line is the
// right bar's details, open on the selected line (rowOf), its menu the "..."
// in the bar's head, Make inactive its Active switch, and the name and colour
// are edited in place; the identity editor keeps the group and the links.
// Then the page dropped its explanations (owner, 2026-12-08: "It reads like a
// word document not a dashboard"): the isolation notice is one line in the
// account's details, its What to do a button that opens each finding whole,
// and the macOS note is the Feature Guide's alone.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../../helpers/window-providers'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { AccountsPage, resetAccountsPageMemory } from '../../../src/renderer/components/accounts/AccountsPage'
import type { AccountsPageActions, ActionResult } from '../../../src/renderer/components/accounts/model'
import { CODEX_WEB_SIGNING_IN, webSignInPhaseText, webSignInPhaseTitle, LEGACY_PANE_NOTE, WEB_SIGN_IN_WAITS } from '../../../src/renderer/components/accounts/SignInLayers'
import { shortDate } from '../../../src/renderer/components/accounts/ledger'
import { noBreakHyphens } from '../../../src/renderer/components/settings/accounts/accounts-ui'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import type { AccountView, KnownAuthState } from '../../../src/shared/providers'
import { NOW, NOV, on, ownerSeed, troubleSeed, pid, rid, profileKey, registryKey, type Seed } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const OK: ActionResult = { ok: true }
function fakeActions(over: Partial<AccountsPageActions> = {}): AccountsPageActions {
  return {
    setSort: vi.fn(), setProvider: vi.fn(), addAccount: vi.fn(), signInAgain: vi.fn(),
    setActive: vi.fn(async () => OK), rename: vi.fn(async () => null), recolour: vi.fn(async () => null),
    makeReviewer: vi.fn(async () => OK), setSettingsChoice: vi.fn(async () => OK), makeDefault: vi.fn(async () => OK), checkSignIn: vi.fn(async () => OK),
    signOut: vi.fn(async () => OK), remove: vi.fn(async () => OK), setAuthMethod: vi.fn(async () => OK),
    webSignIn: vi.fn(async () => OK), webSignOut: vi.fn(async () => OK), openArtifacts: vi.fn(async () => OK),
    openTokenomics: vi.fn(), openAccountsSettings: vi.fn(), reload: vi.fn(),
    reconcileSignIn: vi.fn(async () => OK), setAuthBrowser: vi.fn(async () => OK), detectBrowsers: vi.fn(async () => []),
    webCancel: vi.fn(), goToSession: vi.fn(), resolveConflict: vi.fn(async () => OK),
    ...over,
  }
}

const managedLaunchReports = vi.fn(async (_id: string): Promise<unknown[]> => [])
let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetAccountsPageMemory()
  managedLaunchReports.mockReset()
  managedLaunchReports.mockResolvedValue([])
  ;(window as any).electronAPI = { accountProfiles: { managedLaunchReports } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  delete (window as any).electronAPI
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  vi.useRealTimers()
})

const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
/** Draw the page afresh (a new mount, so the seed's open line is the one
 *  open). */
async function draw(s: Seed, actions: AccountsPageActions = fakeActions()) {
  const { initialOpen, reloadProfiles: _r, ...data } = s
  act(() => root.unmount())
  resetAccountsPageMemory()
  root = createRoot(container)
  await act(async () => { root.render(<AccountsPage data={data} actions={actions} initialOpen={initialOpen} />) })
  await flush()
  return actions
}
const all = (id: string, r: ParentNode = container) => [...r.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const one = (id: string, r: ParentNode = container) => r.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const inBody = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const pk = (slug: string) => ({ source: 'profile', providerId: 'claude', id: pid(slug) })
const rk = (n: number) => ({ source: 'registry', providerId: 'codex', id: rid(n) })
/** What an account's open line held. Since 2.1.3-beta.31 (#534) it is the
 *  right bar's details, open on the selected line; a line not open is itself. */
const rowOf = (key: string): HTMLElement => {
  const line = all('accounts-row').find((r) => r.dataset.accountKey === key)!
  return line?.dataset.selected === 'true' ? (one('accounts-bar-host') ?? line) : line
}
const click = async (el: Element | null) => {
  expect(el, 'nothing to click').toBeTruthy()
  await act(async () => { (el as HTMLElement).click() })
  await flush()
}
/** The rare actions: since 2.1.3-beta.31 (#534) the "..." at the top of the
 *  right bar's details. */
async function pickMenu(row: HTMLElement, key: string) {
  await click(one('accounts-bar-menu', row))
  await click(inBody(`accounts-bar-menu-${key}`))
}
async function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

/** Draw again on the same mount, as a re-read does: the open line, and
 *  what it says, stay. */
async function redraw(s: Seed, actions: AccountsPageActions) {
  const { initialOpen, reloadProfiles: _r, ...data } = s
  await act(async () => { root.render(<AccountsPage data={data} actions={actions} initialOpen={initialOpen} />) })
  await flush()
}

/** A seed with one registry account changed, opened on it. */
function withRegistry(base: Seed, n: number, over: Partial<AccountView>): Seed {
  const accounts = base.accounts!.accounts.map((a) => (a.id === rid(n) ? { ...a, ...over } : a))
  return { ...base, accounts: { ...base.accounts!, accounts }, initialOpen: registryKey(n) }
}

describe('a refusal names the tabs holding the account', () => {
  it('Make inactive refused for open tabs: the account, each tab with Go to, and how many more', async () => {
    const setActive = vi.fn(async (): Promise<ActionResult> => ({
      ok: false,
      message: 'in use',
      sessions: [{ id: 's-1', title: 'landing-page' }, { id: 's-2', title: 'docs' }],
      more: 2,
    }))
    const actions = await draw({ ...ownerSeed(), initialOpen: profileKey('stud10') }, fakeActions({ setActive }))
    const row = rowOf(profileKey('stud10'))
    await click(one('accounts-bar-active', row))
    expect(setActive).toHaveBeenCalledWith(pk('stud10'), false)
    // Review F3: the state's few words, the sentence its hover.
    expect(one('accounts-row-message-text', row)!.textContent).toBe('In use by')
    expect(one('accounts-row-message-text', row)!.title).toBe('Studio can’t be made inactive while these use it')
    expect(all('accounts-go-to-s-1', row).map((b) => b.textContent)).toEqual(['Go to landing-page'])
    expect(one('accounts-row-message-more', row)!.textContent).toBe('and 2 more')
    expect(one('accounts-row-message', row)!.getAttribute('role')).toBe('alert')
    await click(one('accounts-go-to-s-2', row))
    expect(actions.goToSession).toHaveBeenCalledWith('s-2')
  })

  it("an archive refused for tabs, with main's own words beside them when they say more", async () => {
    const remove = vi.fn(async (): Promise<ActionResult> => ({ ok: false, message: 'Its sign-in tab is still open.', sessions: [{ id: 's-9', title: 'release-check' }], messageToo: true }))
    await draw(withRegistry(ownerSeed(), 1, { isProviderDefault: false, lifecycle: 'inactive' }), fakeActions({ remove }))
    const row = rowOf(registryKey(1))
    await pickMenu(row, 'archive')
    expect(remove).toHaveBeenCalledWith(rk(1))
    expect(one('accounts-row-message-text', row)!.textContent).toBe('In use by')
    expect(one('accounts-row-message-text', row)!.title).toBe('Build can’t be archived while these use it')
    expect(one('accounts-go-to-s-9', row)!.textContent).toBe('Go to release-check')
    expect(one('accounts-row-message-more', row)).toBeNull()
    // Main's own words: data (D57), one cut line, whole in its hover.
    const detail = one('accounts-row-message-detail', row)!
    expect(detail.textContent).toBe(noBreakHyphens('Its sign-in tab is still open.'))
    expect(detail.hasAttribute('data-reason')).toBe(true)
    expect(detail.title).toBe('Its sign-in tab is still open.')
    expect(detail.className).toContain('truncate')
  })

  it('any other refusal is its own words, with no Go to', async () => {
    const setActive = vi.fn(async (): Promise<ActionResult> => ({ ok: false, message: 'The account list is not available right now.' }))
    await draw({ ...ownerSeed(), initialOpen: profileKey('stud10') }, fakeActions({ setActive }))
    const row = rowOf(profileKey('stud10'))
    await click(one('accounts-bar-active', row))
    expect(one('accounts-row-message-text', row)!.textContent).toBe('The account list is not available right now.')
    expect(row.querySelector('[data-testid^="accounts-go-to-"]')).toBeNull()
  })
})

describe('why an account cannot run code reviews', () => {
  it('a Claude Code account the platform refuses: plainly on macOS, its own message elsewhere', async () => {
    const refuse = (s: Seed): Seed => ({
      ...s,
      accounts: { ...s.accounts!, accounts: s.accounts!.accounts.map((a) => (a.legacyId === pid('w0rk') ? { ...a, reviewRefusal: { reason: 'platform', message: 'Reviews need a separate home.' } } : a)) },
    })
    // Review F3 (second round): the state in the Feature Guide's three
    // words; why is its hover.
    await draw({ ...refuse(ownerSeed()), platform: 'darwin' })
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.textContent).toBe('Cannot run reviews')
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.title).toBe('Can’t run Claude reviews on macOS.')
    await draw(refuse(ownerSeed()))
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.textContent).toBe('Cannot run reviews')
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.title).toBe('Reviews need a separate home.')
  })

  it('a Claude Code account the app could not ask: says so; an account that can review has no Reviews row', async () => {
    const s = ownerSeed()
    const accounts = s.accounts!.accounts.map((a) => (a.legacyId === pid('w0rk') ? { ...a, reviewRefusal: { reason: 'unknown', message: 'x' } } : a))
    await draw({ ...s, accounts: { ...s.accounts!, accounts } })
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.textContent).toBe('Cannot run reviews')
    expect(one('accounts-reviews', rowOf(profileKey('w0rk')))!.title).toBe('Can’t check whether this account can run reviews right now.')
    await draw({ ...ownerSeed(), initialOpen: profileKey('stud10') })
    expect(one('accounts-reviews-row', rowOf(profileKey('stud10')))).toBeNull()
  })

  it("this computer's own Codex sign-in: Confirm each launch on its line, and why it cannot review in its Reviews row", async () => {
    await draw(withRegistry(ownerSeed(), 1, { external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only' }))
    const row = rowOf(registryKey(1))
    expect(one('accounts-roles', row)!.textContent).toContain('Confirm each launch')
    expect(one('accounts-reviews', row)!.textContent).toBe('Cannot run reviews')
    expect(one('accounts-reviews', row)!.title).toBe("Cannot run reviews: you confirm each launch on this computer's own sign-in, and a review has no one to confirm it.")
  })

  it('an unverified Codex sign-in says it the same way', async () => {
    await draw(withRegistry(ownerSeed(), 1, { unverified: true, identityAssurance: 'realm-only' }))
    expect(one('accounts-reviews', rowOf(registryKey(1)))!.textContent).toBe('Cannot run reviews')
    expect(one('accounts-reviews', rowOf(registryKey(1)))!.title).toBe('Cannot run reviews: you confirm each launch on an unverified sign-in, and a review has no one to confirm it.')
  })
})

describe("a Claude Code account's isolation notice", () => {
  const unchecked = [{ kind: 'session', at: NOW, preflight: { findings: [{ id: 'project-settings-not-scanned', severity: 'warning', title: 'This session started without its project settings files being checked', detail: 'The folder is on a network path.', action: 'Check those two files yourself.' }] } }]
  const anyNotice = (r: ParentNode) => r.querySelector('[data-testid^="account-isolation-notice-"]')

  it('is one line in the account\'s details, under Running, and never under its line in the list', async () => {
    managedLaunchReports.mockImplementation(async (id: string) => (id === pid('w0rk') ? unchecked : []))
    await draw({ ...ownerSeed(), initialOpen: profileKey('w0rk') })
    expect(managedLaunchReports).toHaveBeenCalledWith(pid('w0rk'))
    const notice = one(`account-isolation-notice-${pid('w0rk')}`, one('accounts-bar-running')!)
    expect(notice).not.toBeNull()
    // One short line: whether it started, and What to do.
    expect(notice!.textContent).toBe('A session started uncheckedWhat to do')
    // What to do opens the finding whole, with its action.
    await click(one('account-isolation-what-to-do', notice!)!)
    expect(one('account-isolation-finding-project-settings-not-scanned', notice!)!.textContent)
      .toBe('This session started without its project settings files being checked. The folder is on a network path. Check those two files yourself.')
    // Nothing in the list: no slot under a line, and the bar's is the only one.
    expect(one('accounts-isolation')).toBeNull()
    expect(anyNotice(one('accounts-scroll')!)).toBeNull()
    expect(all(`account-isolation-notice-${pid('w0rk')}`)).toHaveLength(1)
  })

  it('the bar moved to another account shows that account\'s own launch: nothing, for one that went ahead', async () => {
    managedLaunchReports.mockImplementation(async (id: string) => (id === pid('w0rk') ? unchecked : []))
    await draw({ ...ownerSeed(), initialOpen: profileKey('w0rk') })
    expect(anyNotice(one('accounts-bar-running')!)).not.toBeNull()
    await click(all('accounts-row').find((r) => r.dataset.accountKey === profileKey('stud10'))!)
    expect(one('accounts-bar-running')!.closest('[data-testid="accounts-bar-host"]')).not.toBeNull()
    expect(managedLaunchReports).toHaveBeenCalledWith(pid('stud10'))
    expect(anyNotice(container)).toBeNull()
  })

  it('a launch that checked nothing (an info finding) draws no line at all', async () => {
    managedLaunchReports.mockResolvedValue([{ kind: 'session', at: NOW, preflight: { findings: [{ id: 'settings-copy-not-evaluated', severity: 'info', title: 'This launch did not check the settings copy for this account', detail: 'It says nothing about that copy either way.' }] } }])
    await draw({ ...ownerSeed(), initialOpen: profileKey('w0rk') })
    expect(managedLaunchReports).toHaveBeenCalledWith(pid('w0rk'))
    expect(anyNotice(container)).toBeNull()
    expect(container.textContent).not.toContain('did not check the settings copy')
  })
})

describe('every other account\'s notice (ADR-068)', () => {
  it('an account of the list the app keeps asks by its own id, and draws the line under Running', async () => {
    const id = rid(1)
    managedLaunchReports.mockImplementation(async (asked: string) => (asked === id ? [{ kind: 'launch', at: NOW, preflight: { findings: [{ id: 'settings-copy-refused', severity: 'warning', title: 'Your own settings were not added', detail: 'Line 3 could not be read.', action: 'Check that line, then restart the session.' }] } }] : []))
    await draw({ ...ownerSeed(), initialOpen: registryKey(1) })
    expect(managedLaunchReports).toHaveBeenCalledWith(id)
    expect(one(`account-isolation-notice-${id}`, one('accounts-bar-running')!)).not.toBeNull()
  })
})

describe('Linked with', () => {
  it('a Codex account and a Claude Code account on one identity each name the other', async () => {
    const s = ownerSeed()
    const workIdentity = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!.identityId
    const linked = withRegistry(s, 1, { identityId: workIdentity })
    await draw({ ...linked, initialOpen: profileKey('w0rk') })
    expect(all('accounts-linked', rowOf(profileKey('w0rk'))).map((e) => e.textContent)).toEqual(['Codex: b***@example.com'])
    await draw(linked)
    expect(all('accounts-linked', rowOf(registryKey(1))).map((e) => e.textContent)).toEqual(['Claude Code: w***@example.com'])
  })

  it('an account linked with nothing has no Linked with row', async () => {
    await draw(ownerSeed())
    expect(one('accounts-linked-row', rowOf(profileKey('w0rk')))).toBeNull()
  })
})

describe('a name or colour changed in two places', () => {
  it('says what each place has, and keeps the one the user picks', async () => {
    const s = ownerSeed()
    const acct = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!
    const conflict = { identityId: acct.identityId, field: 'friendlyName' as const, providerId: 'claude' as const, legacyId: pid('w0rk'), registryValue: 'Work', legacyValue: 'Day job', detectedAt: NOW }
    const actions = await draw({ ...s, accounts: { ...s.accounts!, conflicts: [conflict] } })
    const banner = one(`identity-conflict-${acct.identityId}-friendlyName`)!
    // Review F3 (second round): the state in two words, this app's value
    // then the provider's as data, the sentence the hover.
    const state = one(`identity-conflict-${acct.identityId}-friendlyName-state`)!
    expect(state.textContent).toBe('Name differs“Work”·“Day job”')
    expect(one(`identity-conflict-${acct.identityId}-friendlyName-registry`)!.textContent).toBe('“Work”')
    expect(one(`identity-conflict-${acct.identityId}-friendlyName-legacy`)!.textContent).toBe('“Day job”')
    expect(state.title).toBe('An account’s name was changed both here and in Claude Code. This app has “Work”; Claude Code has “Day job”.')
    expect(banner.textContent).not.toContain('was changed')
    expect(banner.getAttribute('role')).toBe('status')
    await click(one(`identity-conflict-${acct.identityId}-friendlyName-keep-legacy`))
    expect(actions.resolveConflict).toHaveBeenCalledWith(conflict, 'legacy')
  })

  it("a refused choice shows main's words in the banner", async () => {
    const s = ownerSeed()
    const acct = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!
    const conflict = { identityId: acct.identityId, field: 'colourKey' as const, providerId: 'claude' as const, legacyId: pid('w0rk'), registryValue: 'mauve', legacyValue: 'rose', detectedAt: NOW }
    const resolveConflict = vi.fn(async (): Promise<ActionResult> => ({ ok: false, message: 'The account list changed; try again.' }))
    await draw({ ...s, accounts: { ...s.accounts!, conflicts: [conflict] } }, fakeActions({ resolveConflict }))
    const state = one(`identity-conflict-${acct.identityId}-colourKey-state`)!
    expect(state.textContent).toBe('Colour differs·')
    expect(one(`identity-conflict-${acct.identityId}-colourKey-registry`)!.querySelector('[aria-label="mauve"]')).not.toBeNull()
    expect(one(`identity-conflict-${acct.identityId}-colourKey-legacy`)!.querySelector('[aria-label="rose"]')).not.toBeNull()
    expect(state.title).toBe('An account’s colour was changed both here and in Claude Code. This app has mauve; Claude Code has rose.')
    await click(one(`identity-conflict-${acct.identityId}-colourKey-keep-registry`))
    expect(resolveConflict).toHaveBeenCalledWith(conflict, 'registry')
    // Main's own words: data (D57), whole in its hover.
    const error = one(`identity-conflict-${acct.identityId}-colourKey-error`)!
    expect(error.textContent).toBe('The account list changed; try again.')
    expect(error.hasAttribute('data-reason')).toBe(true)
    expect(error.title).toBe('The account list changed; try again.')
  })
})

describe('a Claude Code account whose setup did not finish', () => {
  it('says Setup incomplete first on its line', async () => {
    const s = ownerSeed()
    const list = s.profiles.list.map((p) => (p.id === pid('stud10') ? { ...p, accountEmail: undefined } : p))
    await draw({ ...s, profiles: { ...s.profiles, list }, initialOpen: profileKey('stud10') })
    expect(one('accounts-roles', rowOf(profileKey('stud10')))!.textContent).toMatch(/^Setup incomplete/)
    await click(rowOf(profileKey('w0rk')))
    expect(one('accounts-roles', rowOf(profileKey('w0rk')))!.textContent).not.toContain('Setup incomplete')
  })
})

describe('the macOS note', () => {
  it('is the Feature Guide\'s alone: the page says nothing of it, on macOS or elsewhere', async () => {
    await draw({ ...ownerSeed(), platform: 'darwin' })
    expect(one('accounts-mac-note')).toBeNull()
    expect(container.textContent).not.toContain('Keychain')
    await draw(ownerSeed())
    expect(one('accounts-mac-note')).toBeNull()
  })
})

describe('a web sign-in in flight', () => {
  it('claude.ai: what it is doing, Cancel for that account, and its notice', async () => {
    const s = ownerSeed()
    const actions = await draw({ ...s, profiles: { ...s.profiles, webSignIn: { profileId: pid('w0rk'), phase: 'awaiting-user', notice: 'No session is open, so the sign-in window is used.' } } })
    const row = rowOf(profileKey('w0rk'))
    const doing = one('accounts-web-signing-in', row)!
    expect(doing.textContent).toBe(webSignInPhaseText('awaiting-user'))
    expect(doing.textContent).toBe('Signing in')
    expect(doing.title).toBe('Finish signing in, in the sign-in window that just opened')
    // Main's notice: data (D57), one cut line, whole in its hover.
    const notice = one('accounts-web-notice', row)!
    expect(notice.textContent).toBe('No session is open, so the sign-in window is used.')
    expect(notice.hasAttribute('data-reason')).toBe(true)
    expect(notice.title).toBe('No session is open, so the sign-in window is used.')
    expect(one('accounts-web-sign-in', row)).toBeNull()
    await click(one('accounts-web-cancel', row))
    expect(actions.webCancel).toHaveBeenCalledWith(pk('w0rk'))
    // Review F3: a state's few words, each phase's sentence its hover.
    expect([webSignInPhaseText('harvesting'), webSignInPhaseTitle('harvesting')]).toEqual(['Collecting session', 'Signed in. Collecting the session'])
    expect([webSignInPhaseText('launching'), webSignInPhaseTitle('launching')]).toEqual(['Opening window', 'Opening the sign-in window'])
  })

  it('chatgpt.com: the same, for the Codex account signing in', async () => {
    const s = withRegistry(ownerSeed(), 1, {})
    const actions = await draw({ ...s, registry: { ...s.registry, webSigningIn: rid(1) } })
    const row = rowOf(registryKey(1))
    expect(one('accounts-web-signing-in', row)!.textContent).toBe(CODEX_WEB_SIGNING_IN)
    expect(CODEX_WEB_SIGNING_IN).toBe('Signing in')
    expect(one('accounts-web-signing-in', row)!.title).toBe('Finish the sign-in in its window. It closes by itself once you are signed in.')
    await click(one('accounts-web-cancel', row))
    expect(actions.webCancel).toHaveBeenCalledWith(rk(1))
  })
})

describe('the web layer offers what the Settings row did', () => {
  it('signed in: Open my artifacts, Sign out, and a quiet Sign in to claude.ai again', async () => {
    const s = ownerSeed()
    const web = { ...s.profiles.web, [pid('w0rk')]: { profileId: pid('w0rk'), accountEmail: 'w***@example.com', acquiredAt: NOW - 86_400_000, expiresAt: NOW + 30 * 86_400_000, origin: 'in-pane' as const } }
    const actions = await draw({ ...s, profiles: { ...s.profiles, web } })
    const row = rowOf(profileKey('w0rk'))
    expect(one('accounts-open-artifacts', row)).not.toBeNull()
    // Its site by name: Claude Code's own Sign in again is another button (#910).
    expect(one('accounts-web-sign-in-again', row)!.textContent).toBe('Sign in to claude.ai again')
    await click(one('accounts-web-sign-in-again', row))
    expect(actions.webSignIn).toHaveBeenCalledWith(pk('w0rk'))
    await click(one('accounts-web-sign-out', row))
    expect(actions.webSignOut).toHaveBeenCalledWith(pk('w0rk'))
  })

  it('expired: Sign in and Sign out, no artifacts', async () => {
    const s = ownerSeed()
    const web = { ...s.profiles.web, [pid('w0rk')]: { profileId: pid('w0rk'), accountEmail: 'w***@example.com', acquiredAt: NOW - 40 * 86_400_000, expiresAt: NOW - 86_400_000, origin: 'in-pane' as const } }
    await draw({ ...s, profiles: { ...s.profiles, web } })
    const row = rowOf(profileKey('w0rk'))
    expect(one('accounts-web-sign-in', row)!.textContent).toBe('Sign in to claude.ai')
    expect(one('accounts-web-sign-out', row)).not.toBeNull()
    expect(one('accounts-open-artifacts', row)).toBeNull()
  })
})

describe('a Claude Code line with no claude.ai session (#991)', () => {
  it('reads None, offers the sign-in, and neither Open my artifacts nor Sign out', async () => {
    const s = ownerSeed()
    const id = pid('w0rk')
    // What main answers for an account with no record: a view, not null.
    const seed: Seed = { ...s, profiles: { ...s.profiles, web: { ...s.profiles.web, [id]: { profileId: id, status: 'none' } } }, initialOpen: profileKey('w0rk') }
    const actions = await draw(seed)
    const row = rowOf(profileKey('w0rk'))
    expect(one('accounts-web-email', row)).toBeNull()
    expect(one('accounts-open-artifacts', row)).toBeNull()
    expect(one('accounts-web-sign-out', row)).toBeNull()
    expect(one('accounts-web-sign-in-again', row)).toBeNull()
    const signIn = one('accounts-web-sign-in', row)
    expect(signIn?.textContent).toBe('Sign in to claude.ai')
    expect(one('accounts-layer-web', row)!.textContent).toContain('for artifacts')
    await click(signIn)
    expect(actions.webSignIn).toHaveBeenCalledWith(expect.objectContaining({ id }))
  })

  it('records a newer app wrote: Not available with the reason, Sign out, and no sign-in', async () => {
    const s = ownerSeed()
    const id = pid('w0rk')
    const reason = 'Saved by a newer version of the app.'
    const seed: Seed = { ...s, profiles: { ...s.profiles, web: { ...s.profiles.web, [id]: { profileId: id, status: 'none', unavailable: reason } } }, initialOpen: profileKey('w0rk') }
    const actions = await draw(seed)
    const row = rowOf(profileKey('w0rk'))
    expect(row.textContent).toContain('Web: Not available')
    expect(one('accounts-web-unavailable', row)!.textContent).toBe(reason)
    expect(one('accounts-web-unavailable', row)!.title).toBe(reason)
    expect(one('accounts-web-sign-in', row)).toBeNull()
    expect(one('accounts-open-artifacts', row)).toBeNull()
    await click(one('accounts-web-sign-out', row))
    expect(actions.webSignOut).toHaveBeenCalledWith(expect.objectContaining({ id }))
  })
})

describe('chatgpt.com on a Codex line, as its Settings row offered it', () => {
  it('signed in: Sign out and a quiet Sign in again, for that account; no artifacts', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, {}))
    const row = rowOf(registryKey(1))
    expect(one('accounts-layer-web', row)!.textContent).toContain('chatgpt.com')
    expect(one('accounts-open-artifacts', row)).toBeNull()
    expect(one('accounts-web-sign-in-again', row)!.textContent).toBe('Sign in to chatgpt.com again')
    await click(one('accounts-web-sign-in-again', row))
    expect(actions.webSignIn).toHaveBeenCalledWith(rk(1))
    await click(one('accounts-web-sign-out', row))
    expect(actions.webSignOut).toHaveBeenCalledWith(rk(1))
  })

  it('signed out: Sign in to chatgpt.com, and no Sign out', async () => {
    const s = withRegistry(ownerSeed(), 1, {})
    await draw({ ...s, registry: { ...s.registry, web: { [rid(1)]: { accountId: rid(1), status: 'none' } } } })
    const row = rowOf(registryKey(1))
    expect(one('accounts-web-sign-in', row)!.textContent).toBe('Sign in to chatgpt.com')
    expect(one('accounts-web-sign-out', row)).toBeNull()
  })

  it('records a newer app wrote: says why, offers Sign out, and hides Sign in', async () => {
    await draw({ ...troubleSeed(), initialOpen: registryKey(1) })
    const row = rowOf(registryKey(1))
    expect(one('accounts-layer-web', row)!.textContent).toContain('Saved by a newer version of the app.')
    expect(one('accounts-web-sign-out', row)).not.toBeNull()
    expect(one('accounts-web-sign-in', row)).toBeNull()
  })
})

describe('the SSO browser, beside the flow', () => {
  it('asks which browsers this computer has only for SSO, and offers the choice only when there are two', async () => {
    const s = ownerSeed()
    const detectBrowsers = vi.fn(async () => ['edge', 'chrome'] as const)
    const actions = await draw({ ...s, profiles: { ...s.profiles, cliAuthMethod: { ...s.profiles.cliAuthMethod, [pid('w0rk')]: 'sso' } } }, fakeActions({ detectBrowsers }))
    const row = rowOf(profileKey('w0rk'))
    await click(one('accounts-auth-method-change', row))
    expect(detectBrowsers).toHaveBeenCalledWith(pid('w0rk'))
    // The words and their hover, as literals: the hover is the sentence the three words stand for (review F5, round F2n).
    expect(one('accounts-auth-browser-note', row)!.textContent).toBe('No extension needed')
    expect(one('accounts-auth-browser-note', row)!.title).toBe('Handles SSO without an extension')
    await choose(one('accounts-auth-browser-select', row) as HTMLSelectElement, 'chrome')
    expect(actions.setAuthBrowser).toHaveBeenCalledWith(pid('w0rk'), 'chrome')
    expect(one('accounts-auth-picker', row)).toBeNull()
  })

  it('the browser that needs an extension says so in three words, and its hover says whose (review F5, round F2n)', async () => {
    const s = ownerSeed()
    const detectBrowsers = vi.fn(async () => ['edge', 'chrome'] as const)
    await draw({ ...s, profiles: { ...s.profiles, cliAuthMethod: { ...s.profiles.cliAuthMethod, [pid('w0rk')]: 'sso' }, authBrowser: { [pid('w0rk')]: 'chrome' } } }, fakeActions({ detectBrowsers }))
    const row = rowOf(profileKey('w0rk'))
    await click(one('accounts-auth-method-change', row))
    expect(one('accounts-auth-browser-note', row)!.textContent).toBe('Needs SSO extension')
    expect(one('accounts-auth-browser-note', row)!.title).toBe('Needs your policy’s SSO extension')
  })

  it('one browser, or a flow that is not SSO: no browser choice', async () => {
    const s = ownerSeed()
    const detectBrowsers = vi.fn(async () => ['edge'] as const)
    await draw({ ...s, profiles: { ...s.profiles, cliAuthMethod: { ...s.profiles.cliAuthMethod, [pid('w0rk')]: 'sso' } } }, fakeActions({ detectBrowsers }))
    let row = rowOf(profileKey('w0rk'))
    await click(one('accounts-auth-method-change', row))
    expect(one('accounts-auth-browser-select', row)).toBeNull()
    const none = vi.fn(async () => ['edge', 'chrome'] as const)
    await draw(ownerSeed(), fakeActions({ detectBrowsers: none }))
    row = rowOf(profileKey('w0rk'))
    await click(one('accounts-auth-method-change', row))
    expect(none).not.toHaveBeenCalled()
    expect(one('accounts-auth-browser-select', row)).toBeNull()
  })

  it('choosing SSO keeps the picker open and asks then', async () => {
    const detectBrowsers = vi.fn(async () => ['edge', 'chrome'] as const)
    const actions = await draw(ownerSeed(), fakeActions({ detectBrowsers }))
    const row = rowOf(profileKey('w0rk'))
    await click(one('accounts-auth-method-change', row))
    await choose(one('accounts-auth-method-select', row) as HTMLSelectElement, 'sso')
    expect(actions.setAuthMethod).toHaveBeenCalledWith(pid('w0rk'), 'sso')
    expect(detectBrowsers).toHaveBeenCalledTimes(1)
    expect(one('accounts-auth-picker', row)).not.toBeNull()
  })
})

describe("a Codex account's sign-in, as its Settings row said it", () => {
  it("Check sign-in shows main's answer on the line", async () => {
    // The answer as the page's action gives it (accounts-row-actions.test.tsx):
    // a state in a few words, the store's sentence its hover.
    const checkSignIn = vi.fn(async (): Promise<ActionResult> => ({ ok: true, note: 'Checked: signed in', title: 'Checked just now: signed in.' }))
    await draw(withRegistry(ownerSeed(), 1, {}), fakeActions({ checkSignIn }))
    const row = rowOf(registryKey(1))
    await click(one('accounts-check-sign-in', row))
    expect(checkSignIn).toHaveBeenCalledWith(rk(1))
    expect(one('accounts-row-message-text', row)!.textContent).toBe('Checked: signed in')
    expect(one('accounts-row-message-text', row)!.title).toBe('Checked just now: signed in.')
    expect(one('accounts-row-message', row)!.getAttribute('role')).toBe('status')
  })

  it('a sign-in running on it says Signing in now', async () => {
    await draw(withRegistry(ownerSeed(), 1, { signingIn: true }))
    expect(one('accounts-signing-in', rowOf(registryKey(1)))!.textContent).toBe('Signing in now')
    // The word is the waiting part, an edge with the light running, drawn at once (a press started it, and it may last minutes).
    const wait = one('accounts-signing-in-wait', rowOf(registryKey(1)))!
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    expect(wait.querySelector('output')!.textContent).toBe('Signing in now')
  })

  it("this computer's own sign-in, signed out: how to sign it in again, and that it is being retired, with Add account", async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only', lastKnownAuthState: 'signed-out' }))
    const row = rowOf(registryKey(1))
    // Review F3 (second round): a state in a word or two; the store's
    // sentence, which says what to do, is its hover.
    expect(one('accounts-external-hint', row)!.textContent).toBe('Sign in via CLI')
    expect(one('accounts-external-hint', row)!.title).toBe('Run codex login in a terminal, then Check sign-in.')
    expect(one('accounts-external-retiring', row)!.textContent).toBe('Being retired')
    expect(one('accounts-external-retiring', row)!.title).toBe('This sign-in is being retired: add a Codex account, make it the default, then make this one inactive and archive it.')
    await click(one('accounts-external-retiring-add', row))
    expect(actions.addAccount).toHaveBeenCalledWith('codex')
  })

  it('an old sign-in left behind says why and what removes it', async () => {
    await draw(withRegistry(ownerSeed(), 1, { oldSignInLeft: 'failed' }))
    const row = rowOf(registryKey(1))
    expect(one('accounts-old-sign-in', row)!.textContent).toBe(noBreakHyphens('Old sign-in left'))
    expect(one('accounts-old-sign-in', row)!.title).toBe('Removing it did not finish. Check sign-in tries again.')
    // The bar's Sign-in line: the state, the store's words its hover.
    expect(one('accounts-bar-signin-text', row)!.textContent).toBe('Needs attention')
    expect(one('accounts-bar-signin-text', row)!.title).toBe('Needs attention: the old sign-in was not removed')
  })

  it('a blocked account offers This is still my account in place of Check sign-in', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { operationalState: 'blocked' }))
    const row = rowOf(registryKey(1))
    expect(one('accounts-check-sign-in', row)).toBeNull()
    // Review F3: its few words; the sentence the app's other words name it
    // by is its hover.
    expect(one('accounts-reconcile', row)!.textContent).toBe('Still my account')
    expect(one('accounts-reconcile', row)!.title).toBe('This is still my account')
    // Review F3 (second round): the bar's Sign-in line says the state; the
    // store's sentence is its hover.
    expect(one('accounts-bar-signin-text', row)!.textContent).toBe('Needs attention')
    expect(one('accounts-bar-signin-text', row)!.title).toBe('Needs attention: signed in a different way or as another account')
    await click(one('accounts-reconcile', row))
    expect(actions.reconcileSignIn).toHaveBeenCalledWith(rk(1))
  })
})

describe("this computer's own sign-in asks before it is signed out or archived", () => {
  const external = { external: true, unverified: true, authMethod: 'external' as const, identityAssurance: 'realm-only' as const, isProviderDefault: false }

  it('Sign out comes last, named for what it does, and runs only after the yes', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, external))
    const row = rowOf(registryKey(1))
    await click(one('accounts-bar-menu', row))
    const labels = [...document.body.querySelectorAll('[data-testid^="accounts-bar-menu-"]')].map((e) => e.textContent)
    expect(labels.at(-1)).toBe('Sign Codex out on this computer…')
    await click(inBody('accounts-bar-menu-sign-out'))
    // Review F3: one line; the whole reason is its hover.
    expect(inBody('external-ack-text')!.textContent).toBe('Signs out other apps')
    expect(inBody('external-ack-text')!.title).toBe('This sign-in is shared with other apps on this computer, including the Codex CLI itself. Signing out here signs them out too.')
    await click(inBody('external-ack-cancel'))
    expect(actions.signOut).not.toHaveBeenCalled()
    await pickMenu(row, 'sign-out')
    await click(inBody('external-ack-confirm'))
    expect(actions.signOut).toHaveBeenCalledWith(rk(1), true)
  })

  it('Archive says plainly that it is final, then archives with the yes', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { ...external, lifecycle: 'inactive' }))
    await pickMenu(rowOf(registryKey(1)), 'archive')
    expect(inBody('external-ack-text')!.textContent).toBe('Cannot be restored')
    expect(inBody('external-ack-text')!.title).toContain('Archiving is final: this account cannot be restored')
    await click(inBody('external-ack-confirm'))
    expect(actions.remove).toHaveBeenCalledWith(rk(1), true)
  })

  it('a managed account signs out and archives without asking, and its sign-out is named for its provider', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { isProviderDefault: false }))
    await pickMenu(rowOf(registryKey(1)), 'sign-out')
    expect(inBody('external-ack-dialog')).toBeNull()
    expect(actions.signOut).toHaveBeenCalledWith(rk(1))
    await click(one('accounts-bar-menu', rowOf(registryKey(1))))
    expect(inBody('accounts-bar-menu-sign-out')!.textContent).toBe('Sign out of Codex')
  })

  it('a signed-out account offers no Sign out', async () => {
    await draw(withRegistry(troubleSeed(), 1, {}))
    await click(one('accounts-bar-menu', rowOf(registryKey(1))))
    expect(inBody('accounts-bar-menu-sign-out')).toBeNull()
  })

  // A sign-in that failed can leave a sign-in file behind that only the tool's
  // own sign-out clears, and the account reads signed out meanwhile.
  it('a signed-out account whose sign-in just failed offers Sign out', async () => {
    const actions = await draw(withRegistry(troubleSeed(), 1, { signInFailed: true }))
    await pickMenu(rowOf(registryKey(1)), 'sign-out')
    expect(actions.signOut).toHaveBeenCalledWith(rk(1))
  })
})

describe('the name, colour and links of a line’s account', () => {
  it('Group and links opens the identity editor on the account’s own identity; the same click closes it', async () => {
    await draw(withRegistry(ownerSeed(), 1, {}))
    const row = rowOf(registryKey(1))
    await click(one('accounts-edit-identity', row))
    const editor = inBody(`accounts-identity-${registryKey(1)}`)
    expect(editor).not.toBeNull()
    // No explanatory sentence is drawn; it is the hover of the button and of the editor's heading (review F8, round F2n).
    expect(editor!.textContent).not.toContain('show on every linked account')
    expect(one('accounts-edit-identity', row)!.title).toBe('Name, colour and group show on every linked account.')
    expect(inBody(`accounts-identity-${registryKey(1)}-heading`)!.title).toBe('Name, colour and group show on every linked account.')
    expect((inBody(`accounts-identity-${registryKey(1)}-name`) as HTMLInputElement).value).toBe('Build')
    await click(one('accounts-edit-identity', row))
    expect(inBody(`accounts-identity-${registryKey(1)}`)).toBeNull()
  })

  it('a Claude Code line edits its mirrored account, by the profile’s name', async () => {
    await draw(ownerSeed())
    await click(one('accounts-edit-identity', rowOf(profileKey('w0rk'))))
    expect((inBody(`accounts-identity-${profileKey('w0rk')}-name`) as HTMLInputElement).value).toBe('Work')
  })

  it('Codex switched off while a line’s editor is open: the line goes, and its editor with it', async () => {
    const s = withRegistry(ownerSeed(), 1, {})
    const actions = await draw(s)
    await click(one('accounts-edit-identity', rowOf(registryKey(1))))
    expect(inBody(`accounts-identity-${registryKey(1)}`)).not.toBeNull()
    const { initialOpen: _o, reloadProfiles: _r, ...data } = { ...s, registry: { ...s.registry, on: false } }
    await act(async () => { root.render(<AccountsPage data={data} actions={actions} />) })
    await flush()
    expect(inBody(`accounts-identity-${registryKey(1)}`)).toBeNull()
  })

  // Round 2, F6: the profile rename belongs to a Claude Code line alone. A Codex
  // line whose identity is not in the snapshot yet has no name field, so nothing
  // typed there can reach accountProfiles.rename.
  it('a Codex line with no identity yet has no name field, and is never renamed as a profile', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { identityId: 'ident-c0de-gone' }))
    expect(one('accounts-bar-name', rowOf(registryKey(1)))).toBeNull()
    expect(one('accounts-bar-name-text', rowOf(registryKey(1)))).not.toBeNull()
    expect(one('accounts-bar-colour-rose', rowOf(registryKey(1)))).toBeNull()
    await click(one('accounts-edit-identity', rowOf(registryKey(1))))
    expect(inBody(`accounts-identity-${registryKey(1)}`)).not.toBeNull()
    expect(inBody(`accounts-identity-${registryKey(1)}-name`)).toBeNull()
    expect(actions.rename).not.toHaveBeenCalled()
  })
})

// AccountsPanel's legacy identity editor: while the account list is not
// available, a Claude Code account's name and colour are the profile's own.
describe('while the account list is not available, a Claude Code line edits its profile', () => {
  const unavailable = (): Seed => {
    const s = ownerSeed()
    return { ...s, accounts: { ...s.accounts!, registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] }, registry: { on: false, usage: {}, web: {} }, initialOpen: profileKey('stud10') }
  }
  async function editName(row: HTMLElement, _key: string, next: string) {
    // No identity editor here: the name is edited in place.
    expect(one('accounts-edit-identity', row)).toBeNull()
    const input = one('accounts-bar-name', row) as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(input, next)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await flush()
  }

  it('renames the profile, and sets its colour by its email', async () => {
    const actions = await draw(unavailable())
    const row = rowOf(profileKey('stud10'))
    await editName(row, profileKey('stud10'), 'Studio B')
    expect(actions.rename).toHaveBeenCalledWith(pk('stud10'), 'Studio B')
    await click(one('accounts-bar-colour-pink', row))
    expect(actions.recolour).toHaveBeenCalledWith(pk('stud10'), 'pink')
  })

  it("a refused rename shows main's reason in the editor; one that throws says it did not work", async () => {
    const actions = await draw(unavailable(), fakeActions({ rename: vi.fn(async () => 'That name is taken.') }))
    await editName(rowOf(profileKey('stud10')), profileKey('stud10'), 'Lab')
    expect(one('accounts-row-message-text', rowOf(profileKey('stud10')))!.textContent).toContain('That name is taken.')
    expect(actions.rename).toHaveBeenCalled()
    await draw(unavailable(), fakeActions({ rename: vi.fn(async () => { throw new Error('gone') }) }))
    await editName(rowOf(profileKey('stud10')), profileKey('stud10'), 'Lab')
    expect(one('accounts-row-message-text', rowOf(profileKey('stud10')))!.textContent).toBe('Did not work')
  })

  it('a profile whose setup did not finish (no email) is named, never coloured', async () => {
    const s = unavailable()
    const list = s.profiles.list.map((p) => (p.id === pid('stud10') ? { ...p, accountEmail: '' } : p))
    await draw({ ...s, profiles: { ...s.profiles, list } })
    expect(one('accounts-bar-name', rowOf(profileKey('stud10')))).not.toBeNull()
    expect(one('accounts-bar-colour-rose', rowOf(profileKey('stud10')))).toBeNull()
  })
})

// AccountsPanel's primary profile and its unnamed profile.
describe('the primary Claude Code account, and one with no name', () => {
  it('the primary says so, and offers neither Make inactive nor Remove; another account offers both', async () => {
    await draw({ ...ownerSeed(), initialOpen: profileKey('w0rk') })
    const primary = rowOf(profileKey('w0rk'))
    // 2.1.3-beta.32 (the approved "Accounts page" mockup v1): the state, not a sentence.
    expect(one('accounts-bar-active-state', primary)?.textContent).toBe('Always active')
    expect(primary.textContent).not.toContain('Primary account, always active.')
    expect((one('accounts-bar-active', primary) as HTMLButtonElement).disabled).toBe(true)
    await click(one('accounts-bar-menu', primary))
    expect(inBody('accounts-bar-menu-remove')).toBeNull()
    await draw({ ...ownerSeed(), initialOpen: profileKey('stud10') })
    const other = rowOf(profileKey('stud10'))
    expect((one('accounts-bar-active', other) as HTMLButtonElement).disabled).toBe(false)
    await click(one('accounts-bar-menu', other))
    expect(inBody('accounts-bar-menu-remove')).not.toBeNull()
  })

  it('an account with no name of its own is named by its email, shown once', async () => {
    const s = ownerSeed()
    const list = s.profiles.list.map((p) => (p.id === pid('stud10') ? { ...p, name: '' } : p))
    const accounts = s.accounts!.accounts.filter((a) => a.legacyId !== pid('stud10'))
    await draw({ ...s, profiles: { ...s.profiles, list }, accounts: { ...s.accounts!, accounts } })
    const row = rowOf(profileKey('stud10'))
    const email = 's***@example.com'
    expect(one('accounts-line-name', row)!.textContent).toBe(email)
    expect(row.textContent!.split(email)).toHaveLength(2)
  })
})

// F2: Check sign-in's answer, as the Settings row kept it (ManagedAccountsSection
// before #499, and accounts-surface.test.tsx's two tests on it): it goes once
// the account's record moves on from it, and never shows on a blocked line.
describe("Check sign-in's answer goes once the account's record moves on", () => {
  const answering = (state: KnownAuthState) => fakeActions({
    checkSignIn: vi.fn(async (): Promise<ActionResult> => ({ ok: true, note: `Checked just now: ${state}.`, checked: state })),
  })
  const note = () => one('accounts-row-message-text', rowOf(registryKey(1)))?.textContent ?? null
  const check = () => click(one('accounts-check-sign-in', rowOf(registryKey(1))))

  it('the answer lands before the record that holds it: it stays once the record catches up', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, {}), answering('signed-out'))
    await check()
    expect(note()).toBe(noBreakHyphens('Checked just now: signed-out.'))
    await redraw(withRegistry(ownerSeed(), 1, { lastKnownAuthState: 'signed-out' }), actions)
    expect(note()).toBe(noBreakHyphens('Checked just now: signed-out.'))
  })

  it('a sign-in that changes after it to anything but the answer: gone', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, {}), answering('signed-in'))
    await check()
    expect(note()).toBe(noBreakHyphens('Checked just now: signed-in.'))
    await redraw(withRegistry(ownerSeed(), 1, { lastKnownAuthState: 'expired' }), actions)
    expect(note()).toBeNull()
  })

  it('a block, or a lifecycle change: gone, and it does not come back with the record', async () => {
    let actions = await draw(withRegistry(ownerSeed(), 1, {}), answering('signed-in'))
    await check()
    await redraw(withRegistry(ownerSeed(), 1, { operationalState: 'blocked' }), actions)
    expect(note()).toBeNull()
    await redraw(withRegistry(ownerSeed(), 1, {}), actions)
    expect(note()).toBeNull()
    actions = await draw(withRegistry(ownerSeed(), 1, { isProviderDefault: false }), answering('signed-in'))
    await check()
    expect(note()).toBe(noBreakHyphens('Checked just now: signed-in.'))
    await redraw(withRegistry(ownerSeed(), 1, { isProviderDefault: false, lifecycle: 'inactive' }), actions)
    expect(note()).toBeNull()
    await redraw(withRegistry(ownerSeed(), 1, { isProviderDefault: false }), actions)
    expect(note()).toBeNull()
  })

  it('never shows on a blocked line, even when the block lands before the answer', async () => {
    let answer: (r: ActionResult) => void = () => {}
    const checkSignIn = vi.fn(() => new Promise<ActionResult>((r) => { answer = r }))
    const actions = await draw(withRegistry(ownerSeed(), 1, {}), fakeActions({ checkSignIn }))
    await check()
    await redraw(withRegistry(ownerSeed(), 1, { operationalState: 'blocked' }), actions)
    await act(async () => { answer({ ok: true, note: 'Checked just now: signed in.', checked: 'signed-in' }) })
    await flush()
    expect(note()).toBeNull()
    expect(one('accounts-reconcile', rowOf(registryKey(1)))).not.toBeNull()
  })
})

/** Hover an element as if its text were cut (wider than its box). */
function hoverCut(el: HTMLElement) {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 })
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 100 })
  act(() => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
}

// F1, F14: an open line's web row says who the session is signed in as, and
// since when, as AccountWebSession and the Codex row did. 2.1.3-beta.32 (the
// approved "Accounts page" mockup v1): the row draws the email alone, and
// who and since when is its tooltip.
describe('who a web session is signed in as', () => {
  it('claude.ai, signed in: the email, in the row\'s own colour, on a line above its buttons; "Signed in as <email> since <date>" its tooltip', async () => {
    await draw(ownerSeed())
    const email = one('accounts-web-email', rowOf(profileKey('w0rk')))!
    expect(email.textContent).toBe('w***@example.com')
    expect(email.getAttribute('title')).toBe(`Signed in as w***@example.com since ${shortDate(on(NOV, 15, 10, 4), NOW)}`)
    expect(email.className).toContain('basis-full')
    expect(email.className).toContain('truncate')
    expect(email.style.color).toBe('')
  })

  it('chatgpt.com, signed in: the same, from its own record', async () => {
    await draw(withRegistry(ownerSeed(), 1, {}))
    const email = one('accounts-web-email', rowOf(registryKey(1)))!
    expect(email.textContent).toBe('b***@example.com')
    expect(email.title).toBe(`Signed in as b***@example.com since ${shortDate(on(NOV, 10, 9, 0), NOW)}`)
  })

  it('expired: who it was signed in as, quietly; never signed in: nothing', async () => {
    await draw({ ...ownerSeed(), initialOpen: profileKey('pers0nal') })
    const was = one('accounts-web-email', rowOf(profileKey('pers0nal')))!
    expect(was.textContent).toBe('p***@example.com')
    expect(was.title).toBe('Was signed in as p***@example.com')
    expect(was.style.color).not.toBe('')
    await draw({ ...ownerSeed(), initialOpen: profileKey('res3arch') })
    expect(one('accounts-web-email', rowOf(profileKey('res3arch')))).toBeNull()
    const s = withRegistry(ownerSeed(), 1, {})
    await draw({ ...s, registry: { ...s.registry, web: { [rid(1)]: { accountId: rid(1), status: 'none' } } } })
    expect(one('accounts-web-email', rowOf(registryKey(1)))).toBeNull()
  })
})

// F5, F15: the organisation Claude Code records, as the Settings row named it
// ("Signed in as <email>. <organisation>.").
describe("a Claude Code account's organisation", () => {
  const withOrg = (org: string): Seed => {
    const s = ownerSeed()
    return { ...s, profiles: { ...s.profiles, auth: { ...s.profiles.auth, [pid('w0rk')]: { ...s.profiles.auth[pid('w0rk')], organizationName: org } } } }
  }

  it('a row of its own under the Claude Code row, when it says more than the email', async () => {
    await draw(withOrg('Northwind Research'))
    const row = rowOf(profileKey('w0rk'))
    const org = one('accounts-organisation', row)!
    expect(org.textContent).toBe('Northwind Research')
    expect(org.getAttribute('title')).toBeNull()
    hoverCut(org)
    expect(org.getAttribute('title')).toBe('Northwind Research')
    expect(one('accounts-form-label', one('accounts-organisation-row', row)!)!.textContent).toBe('Organisation')
    const labels = all('accounts-form-label', row).map((l) => l.textContent)
    expect(labels.indexOf('Organisation')).toBe(labels.indexOf('Claude Code') + 1)
  })

  it("not when it only repeats the email (a personal account's own), nor when none is recorded", async () => {
    await draw(withOrg("w***@example.com's Organization"))
    expect(one('accounts-organisation-row', rowOf(profileKey('w0rk')))).toBeNull()
    await draw(ownerSeed())
    expect(one('accounts-organisation-row', rowOf(profileKey('w0rk')))).toBeNull()
  })
})

// F6: an account that chose the in-app pane before the choice was one for
// every account (#439) is told so, while Settings has made no choice.
describe("an account's own pane choice from before #439", () => {
  const withMode = (target: 'window' | 'pane' | null): Seed => {
    const s = ownerSeed()
    return { ...s, profiles: { ...s.profiles, webSignInMode: { [pid('w0rk')]: 'internal-pane' }, signInOpenTarget: target } }
  }

  it('is said under its claude.ai row while Settings has none', async () => {
    await draw(withMode(null))
    const note = one('accounts-web-legacy-pane', rowOf(profileKey('w0rk')))!
    expect(note.textContent).toBe(noBreakHyphens(LEGACY_PANE_NOTE))
    // Review F3: its few words; the sentence is its hover.
    expect(note.textContent).toBe('Opens in pane')
    expect(note.title).toBe('Opens in the in-app browser pane (a choice saved before; Settings, Accounts sets it for every account)')
  })

  it("not once Settings sets one, and not for an account that never chose it", async () => {
    await draw(withMode('window'))
    expect(one('accounts-web-legacy-pane', rowOf(profileKey('w0rk')))).toBeNull()
    await draw(withMode('pane'))
    expect(one('accounts-web-legacy-pane', rowOf(profileKey('w0rk')))).toBeNull()
    await draw({ ...withMode(null), initialOpen: profileKey('res3arch') })
    expect(one('accounts-web-legacy-pane', rowOf(profileKey('res3arch')))).toBeNull()
  })
})

// F7: main runs one claude.ai sign-in at a time.
describe('while one claude.ai sign-in runs', () => {
  it("another line's Sign in waits and says why; the running one keeps its words and Cancel", async () => {
    const s = ownerSeed()
    const actions = await draw({ ...s, profiles: { ...s.profiles, webSignIn: { profileId: pid('w0rk'), phase: 'awaiting-user' } }, initialOpen: profileKey('res3arch') })
    const research = rowOf(profileKey('res3arch'))
    const signIn = one('accounts-web-sign-in', research) as HTMLButtonElement
    expect(signIn.disabled).toBe(true)
    expect(signIn.getAttribute('title')).toBe(WEB_SIGN_IN_WAITS)
    await click(signIn)
    expect(actions.webSignIn).not.toHaveBeenCalled()
    await click(rowOf(profileKey('w0rk')))
    const work = rowOf(profileKey('w0rk'))
    expect(one('accounts-web-signing-in', work)!.textContent).toBe(webSignInPhaseText('awaiting-user'))
    await click(one('accounts-web-cancel', work))
    expect(actions.webCancel).toHaveBeenCalledWith(pk('w0rk'))
  })

  // Round 2, F4: the quiet Sign in again of a line with an active session waits too.
  it("a line with an active claude.ai session has its quiet Sign in again wait, and say why", async () => {
    const s = ownerSeed()
    const actions = await draw({ ...s, profiles: { ...s.profiles, webSignIn: { profileId: pid('w0rk'), phase: 'awaiting-user' } }, initialOpen: profileKey('l4b') })
    const again = one('accounts-web-sign-in-again', rowOf(profileKey('l4b'))) as HTMLButtonElement
    expect(again).not.toBeNull()
    expect(again.disabled).toBe(true)
    expect(again.getAttribute('title')).toBe(WEB_SIGN_IN_WAITS)
    await click(again)
    expect(actions.webSignIn).not.toHaveBeenCalled()
  })

  it('a chatgpt.com line is not held back by it', async () => {
    const s = withRegistry(ownerSeed(), 1, {})
    await draw({ ...s, profiles: { ...s.profiles, webSignIn: { profileId: pid('w0rk'), phase: 'awaiting-user' } } })
    const again = one('accounts-web-sign-in-again', rowOf(registryKey(1))) as HTMLButtonElement
    expect(again.disabled).toBe(false)
    expect(again.getAttribute('title')).toBeNull()
  })
})

// #910: the way back of an inactive account, on its own sign-in row.
describe('an inactive account', () => {
  it("one of the app's own: Make active where Sign in again was, and it makes that account active", async () => {
    const actions = await draw({ ...ownerSeed(), initialOpen: profileKey('t3ach') })
    const row = rowOf(profileKey('t3ach'))
    expect(one('accounts-sign-in-again', row)).toBeNull()
    expect(one('accounts-cli-make-active', row)!.textContent).toBe('Make active')
    await click(one('accounts-cli-make-active', row))
    expect(actions.setActive).toHaveBeenCalledWith(pk('t3ach'), true)
  })

  it('a registry account: Make active before Sign in again', async () => {
    const actions = await draw(withRegistry(ownerSeed(), 1, { lifecycle: 'inactive' }))
    const row = rowOf(registryKey(1))
    const make = one('accounts-cli-make-active', row)!
    expect(make.compareDocumentPosition(one('accounts-sign-in-again', row)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await click(make)
    expect(actions.setActive).toHaveBeenCalledWith(rk(1), true)
  })

  it('an active account has no Make active', async () => {
    await draw(withRegistry(ownerSeed(), 1, {}))
    expect(one('accounts-cli-make-active', rowOf(registryKey(1)))).toBeNull()
  })
})

// F23: the sign-in flow's picker is the row while it is open.
describe("the sign-in flow's picker", () => {
  it('Sign in again waits while the picker is open; the SSO browser note takes a line of its own', async () => {
    const s = ownerSeed()
    const detectBrowsers = vi.fn(async () => ['edge', 'chrome'] as const)
    await draw({ ...s, profiles: { ...s.profiles, cliAuthMethod: { ...s.profiles.cliAuthMethod, [pid('w0rk')]: 'sso' } } }, fakeActions({ detectBrowsers }))
    const row = rowOf(profileKey('w0rk'))
    expect(one('accounts-sign-in-again', row)).not.toBeNull()
    await click(one('accounts-auth-method-change', row))
    expect(one('accounts-auth-picker', row)).not.toBeNull()
    expect(one('accounts-sign-in-again', row)).toBeNull()
    expect(one('accounts-auth-browser-note', row)!.className).toContain('basis-full')
  })
})

// F10: a Claude Code line whose mirrored account has no identity yet edits
// its profile's own name and colour, as AccountsPanel did.
describe('a Claude Code line whose account has no identity yet', () => {
  it("edits the profile's own name", async () => {
    const s = ownerSeed()
    const accounts = s.accounts!.accounts.map((a) => (a.legacyId === pid('stud10') ? { ...a, identityId: 'ident-not-there' } : a))
    const actions = await draw({ ...s, accounts: { ...s.accounts!, accounts }, initialOpen: profileKey('stud10') })
    expect(one('accounts-edit-identity', rowOf(profileKey('stud10')))).toBeNull()
    const input = one('accounts-bar-name', rowOf(profileKey('stud10'))) as HTMLInputElement
    expect(input).not.toBeNull()
    expect(input.value).toBe('Studio')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(input, 'Studio B')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await flush()
    expect(actions.rename).toHaveBeenCalledWith(pk('stud10'), 'Studio B')
  })
})

// F20, F22: the Running row names the tabs; the open part's sentences never
// break inside a hyphenated word.
describe('the open part says it plainly', () => {
  it('Running: the tabs, by name', async () => {
    await draw(ownerSeed())
    const running = all('accounts-bar-session', rowOf(profileKey('w0rk')))
    expect(running.map((r) => r.firstElementChild!.textContent)).toEqual(['api-server', 'docs'])
    expect(one('accounts-bar-running', rowOf(profileKey('w0rk')))!.textContent).toContain('Running')
  })

  it("a refusal's words and its detail keep \"sign-in\" whole; Other machines is the Machines count now", async () => {
    const remove = vi.fn(async (): Promise<ActionResult> => ({ ok: false, message: 'Its sign-in did not clear.' }))
    await draw(withRegistry(ownerSeed(), 1, { isProviderDefault: false, lifecycle: 'inactive' }), fakeActions({ remove }))
    const row = rowOf(registryKey(1))
    await pickMenu(row, 'archive')
    expect(one('accounts-row-message-text', row)!.textContent).toBe(noBreakHyphens('Its sign-in did not clear.'))
    expect(one('accounts-row-message-text', row)!.textContent).not.toContain('sign-in')
    // Round 2, F5 held Other machines' sentence whole too; 2.1.3-beta.32 (the
    // approved "Accounts page" mockup v1) made it the Machines row, a count.
    expect(one('accounts-other-machines', row)).toBeNull()
    expect(one('accounts-machines-count', row)).not.toBeNull()
  })
})
