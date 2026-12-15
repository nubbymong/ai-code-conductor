// @vitest-environment jsdom
/**
 * Settings, General, Built-in Tools: the Code review group (WP2 commit 6,
 * F8 and the switch states of F9).
 *
 * Verifies, for each review direction: the switch is live only while that
 * review could run, and says why not in the exact words (tools master off,
 * the reviewing provider off by its saved setting OR the live snapshot, the
 * snapshot not here yet, and each reason no account can review); a disabled
 * switch never writes; the switch writes its own key over the defaults; the
 * reviewer line names the reviewer or the default, never a refused account;
 * Claude review stays usable with a note while Codex is off; the cleared-
 * reviewer notices; the switches' accessible names and descriptions; the
 * group note and callout; and that Built-in Tools hosts the group.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { computeAccessibleDescription, computeAccessibleName } from 'dom-accessibility-api'
import type { AccountsSnapshot, AccountView, ProviderInstallationView } from '../../../src/shared/providers'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useSettingsStore, DEFAULT_SETTINGS, DEFAULT_CONDUCTOR_TOOLS } from '../../../src/renderer/stores/settingsStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { CodeReviewTools, reviewToolView } = await import('../../../src/renderer/components/settings/CodeReviewTools')
const { BuiltinToolsSection } = await import('../../../src/renderer/components/SettingsPage')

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

const personal = account({ id: 'acc-personal', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', isReviewerDefault: true })
const work = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', isProviderDefault: true })
const local = account({ id: 'acc-local', providerId: 'codex', identityId: 'id-ext', external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only' })
const claudeMain = account({ id: 'acc-claude-main', providerId: 'claude', identityId: 'id-me', providerLabel: 'me@example.com', legacyId: 'profile-primary', legacyLinked: true, isProviderDefault: true })
const claudeHome = account({ id: 'acc-claude-home', providerId: 'claude', identityId: 'id-home', providerLabel: 'alex@home.example', legacyId: 'profile-home', legacyLinked: true, isReviewerDefault: true })

function snapshot(over: Partial<AccountsSnapshot> = {}, providers?: { claude?: Partial<ProviderInstallationView>; codex?: Partial<ProviderInstallationView> }): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code', review: { ready: true, accountId: claudeMain.id, source: 'provider-default' }, ...providers?.claude }),
      provider({ providerId: 'codex', displayName: 'Codex', review: { ready: true, accountId: personal.id, source: 'reviewer-default' }, ...providers?.codex }),
    ],
    identities: [
      { id: 'id-personal', friendlyName: 'Personal', colourKey: 'pink' },
      { id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' },
      { id: 'id-ext', friendlyName: 'External Codex sign-in (account unverified)', colourKey: 'slate-blue' },
      { id: 'id-me', friendlyName: 'Me', colourKey: 'mauve' },
      { id: 'id-home', friendlyName: 'Home', colourKey: 'lavender' },
    ],
    groups: [],
    accounts: [personal, work, local, claudeMain, claudeHome],
    pendingSetups: [],
    // As main sends it with no CODEX_HOME set.
    externalDefaults: [{ providerId: 'codex', home: '~/.codex' }],
    conflicts: [],
    reviewerNotices: [],
    ...over,
  }
}

// ---------------------------------------------------------------------------
// Harness

const updateSettings = vi.fn(() => Promise.resolve())
let container: HTMLElement
const mounted: { root: Root; container: HTMLElement }[] = []
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const sw = (key: string) => q(`review-tool-${key}`)!.querySelector('[role="switch"]') as HTMLButtonElement

function setup(opts: { snap?: AccountsSnapshot | null; settings?: Record<string, unknown>; platform?: string; loaded?: boolean } = {}) {
  ;(window as any).electronPlatform = opts.platform ?? 'win32'
  useProviderAccountsStore.setState({ snapshot: opts.snap === undefined ? snapshot() : opts.snap, loaded: opts.loaded ?? true })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...(opts.settings ?? {}) } as typeof DEFAULT_SETTINGS, updateSettings } as never)
}

function render(ui: React.ReactElement) {
  container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ root, container })
  act(() => { root.render(ui) })
}

const onOpenAccounts = vi.fn()
const renderTools = () => render(React.createElement(CodeReviewTools, { onOpenAccounts }))
const message = (key: string) => q(`review-tool-${key}-message`)?.textContent

beforeEach(() => {
  updateSettings.mockClear()
  onOpenAccounts.mockClear()
})

afterEach(() => {
  for (const m of mounted.splice(0)) {
    act(() => { m.root.unmount() })
    m.container.remove()
  }
})

// ---------------------------------------------------------------------------

describe('Code review switches: live', () => {
  it('names the Codex reviewer and the Claude default, with a link to Accounts', async () => {
    setup()
    renderTools()
    expect(q('review-tool-codexReview-reviewer')?.textContent).toBe('Reviews use: Personal (Codex reviewer). Change in Accounts.')
    // Claude accounts are known by their email.
    expect(q('review-tool-claudeReview-reviewer')?.textContent).toBe('Reviews use: me@example.com (default). Change in Accounts.')
    expect(sw('codexReview').disabled).toBe(false)
    expect(sw('codexReview').getAttribute('aria-checked')).toBe('true')
    await act(async () => { q('review-tool-codexReview-accounts-link')!.click() })
    expect(onOpenAccounts).toHaveBeenCalledTimes(1)
  })

  it('names the chosen Claude reviewer as "(Claude reviewer)" and a Codex default as "(default)"', () => {
    setup({ snap: snapshot({}, {
      claude: { review: { ready: true, accountId: claudeHome.id, source: 'reviewer-default' } },
      codex: { review: { ready: true, accountId: work.id, source: 'provider-default' } },
    }) })
    renderTools()
    expect(q('review-tool-claudeReview-reviewer')?.textContent).toBe('Reviews use: alex@home.example (Claude reviewer). Change in Accounts.')
    expect(q('review-tool-codexReview-reviewer')?.textContent).toBe('Reviews use: Work (default). Change in Accounts.')
  })

  it('never names a refused account as the reviewer', () => {
    const refused = { ...claudeHome, reviewRefusal: { reason: 'unknown' as const, message: 'x' } }
    setup({ snap: snapshot({ accounts: [personal, work, claudeMain, refused] }, { claude: { review: { ready: true, accountId: refused.id, source: 'reviewer-default' } } }) })
    renderTools()
    expect(q('review-tool-claudeReview-reviewer')).toBeNull()
    expect(q('review-tool-claudeReview')!.textContent).not.toContain('alex@home.example')
  })

  it('writes its own key over the defaults, and each switch its own', async () => {
    setup({ settings: { conductorTools: { vision: false } } })
    renderTools()
    await act(async () => { sw('codexReview').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false, codexReview: false } })
    await act(async () => { sw('claudeReview').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false, claudeReview: false } })
  })

  it('turns a stored-off switch back on', async () => {
    setup({ settings: { conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, claudeReview: false } } })
    renderTools()
    expect(sw('claudeReview').getAttribute('aria-checked')).toBe('false')
    await act(async () => { sw('claudeReview').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, claudeReview: true } })
  })

  it('names each switch by its title alone and describes it by its lines', () => {
    setup({ snap: snapshot({ accounts: [claudeMain, claudeHome] }, { codex: { review: { ready: false } } }) })
    renderTools()
    expect(sw('codexReview').getAttribute('aria-label')).toBe('Codex review')
    expect(sw('claudeReview').getAttribute('aria-label')).toBe('Claude review')
    const described = (key: string) => (sw(key).getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent)
    expect(described('codexReview')).toContain("Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.")
    expect(described('claudeReview')).toContain('Reviews use: me@example.com (default). Change in Accounts.')
  })

  it('says changes apply to new sessions, and explains how a review runs', () => {
    setup()
    renderTools()
    expect(q('code-review-note')?.textContent?.trim()).toBe('Changes here or in Accounts apply to sessions started after them.')
    const callout = q('code-review-explainer')!
    expect(callout.textContent).toContain('How a review runs')
    expect(callout.textContent).toContain('A separate, one-off reviewer process on the reviewer account.')
    expect(callout.textContent).toContain("Read-only, in the asking session's project; nothing is saved as a conversation.")
    expect(callout.textContent).toContain('It never uses one of your open sessions, and it cannot ask for another review.')
  })
})

describe('Code review switches: off and cannot run', () => {
  it('disables Codex review while the snapshot says Codex is off, says so plainly, and never writes', async () => {
    setup({ snap: snapshot({}, { codex: { enabled: false } }) })
    renderTools()
    expect(sw('codexReview').disabled).toBe(true)
    expect(sw('codexReview').getAttribute('aria-checked')).toBe('false')
    expect(message('codexReview')).toBe('Codex is off. Turn it on in Settings, Accounts.')
    expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('plain')
    expect(q('review-tool-codexReview-reviewer')).toBeNull()
    await act(async () => { sw('codexReview').click() })
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it("disables Codex review when the saved setting says off, even while main's snapshot says on", () => {
    setup({ settings: { codexEnabled: false } })
    renderTools()
    expect(sw('codexReview').disabled).toBe(true)
    expect(message('codexReview')).toBe('Codex is off. Turn it on in Settings, Accounts.')
  })

  it('keeps Claude review usable while Codex is off, with a note', async () => {
    for (const setupArgs of [{ settings: { codexEnabled: false } }, { snap: snapshot({}, { codex: { enabled: false } }) }]) {
      setup(setupArgs)
      renderTools()
      expect(sw('claudeReview').disabled).toBe(false)
      expect(q('review-tool-claudeReview-note')?.textContent).toBe('Only Codex sessions use it; Codex is off.')
      await act(async () => { sw('claudeReview').click() })
      expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, claudeReview: false } })
    }
    setup()
    renderTools()
    expect(q('review-tool-claudeReview-note')).toBeNull()
  })

  it('P3.4 (row 14): keeps Codex review usable while Claude Code is off, with the mirror note', () => {
    for (const setupArgs of [
      { settings: { claudeEnabled: false, codexEnabled: true } },
      { settings: { codexEnabled: true }, snap: snapshot({}, { claude: { enabled: false } }) },
    ]) {
      setup(setupArgs)
      renderTools()
      expect(sw('codexReview').disabled).toBe(false)
      expect(q('review-tool-codexReview-note')?.textContent).toBe('Only Claude sessions use it; Claude Code is off.')
    }
    setup({ settings: { codexEnabled: true } })
    renderTools()
    expect(q('review-tool-codexReview-note')).toBeNull()
  })

  it('disables Claude review while Claude Code is off (snapshot or saved), and never writes', async () => {
    for (const setupArgs of [{ snap: snapshot({}, { claude: { enabled: false } }) }, { settings: { claudeEnabled: false } }]) {
      setup(setupArgs)
      renderTools()
      expect(sw('claudeReview').disabled).toBe(true)
      expect(message('claudeReview')).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
      await act(async () => { sw('claudeReview').click() })
      expect(updateSettings).not.toHaveBeenCalled()
    }
  })

  it('disables both switches with "Checking accounts..." until the snapshot arrives (a saved off still says off)', () => {
    setup({ snap: null, loaded: false })
    renderTools()
    for (const key of ['codexReview', 'claudeReview']) {
      expect(sw(key).disabled, key).toBe(true)
      expect(message(key), key).toBe('Checking accounts...')
    }
    setup({ snap: null, loaded: false, settings: { codexEnabled: false } })
    renderTools()
    expect(message('codexReview')).toBe('Codex is off. Turn it on in Settings, Accounts.')
  })

  it('says the account list is unavailable, not "Checking accounts...", once the answer came back empty', () => {
    setup({ snap: null, loaded: true })
    renderTools()
    for (const key of ['codexReview', 'claudeReview']) {
      expect(sw(key).disabled, key).toBe(true)
      expect(message(key), key).toBe('The account list is not available right now.')
    }
  })

  it('disables both switches while the built-in tools master is off', async () => {
    setup({ settings: { conductorToolsEnabled: false } })
    renderTools()
    expect(sw('codexReview').disabled).toBe(true)
    expect(sw('claudeReview').disabled).toBe(true)
    await act(async () => { sw('codexReview').click() })
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('says no Codex account exists, as a warning, when there is none', () => {
    // No Codex account listed at all (the state the line is for).
    setup({ snap: snapshot({ accounts: [claudeMain, claudeHome] }, { codex: { review: { ready: false } } }) })
    renderTools()
    expect(sw('codexReview').disabled).toBe(true)
    // O5: the sign-in already on this computer is never taken in as an
    // account, so with no account at all the row names it (by the folder main
    // gives) and says it cannot review; the next block pins the variants.
    expect(message('codexReview')).toBe("Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.")
    expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('warn')
    expect(q('review-tool-codexReview-message')!.style.color).toBe('var(--status-warning)')
  })

  it("says no Codex account can review when this computer's own sign-in is the only one (others unverified or blocked do not count)", () => {
    const unvManaged = account({ id: 'acc-unv', providerId: 'codex', identityId: 'id-work', unverified: true, identityAssurance: 'realm-only' })
    const blockedManaged = { ...work, operationalState: 'blocked' as const, isProviderDefault: false }
    for (const accounts of [[local, claudeMain], [local, unvManaged, blockedManaged, claudeMain]]) {
      setup({ snap: snapshot({ accounts }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
      renderTools()
      expect(message('codexReview'), accounts.map((a) => a.id).join()).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')
    }
  })

  it("asks for a Codex reviewer when the default is this computer's own sign-in", () => {
    setup({ snap: snapshot({}, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('codexReview')).toBe('Make a Codex account the reviewer in Accounts (a sign-in from ~/.codex cannot review).')
  })

  it('names the managed account reviews cannot run on, whatever holds it back', () => {
    for (const held of [{}, { lifecycle: 'inactive' as const }, { operationalState: 'blocked' as const }, { lastKnownAuthState: 'signed-out' as const }]) {
      const p = { ...personal, ...held }
      setup({ snap: snapshot({ accounts: [p, work, claudeMain] }, { codex: { review: { ready: false, accountId: p.id, source: 'reviewer-default' } } }) })
      renderTools()
      expect(message('codexReview'), JSON.stringify(held)).toBe("Reviews can't run on Personal right now. Check it in Accounts.")
    }
  })

  it('says the account list is unavailable when the registry is not ready', () => {
    setup({ snap: snapshot({ registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] }, { codex: { review: { ready: false } }, claude: { review: { ready: false } } }) })
    renderTools()
    expect(message('codexReview')).toBe('The account list is not available right now.')
    expect(message('claudeReview')).toBe('The account list is not available right now.')
  })

  it('gives the same reasons for Claude review', () => {
    setup({ snap: snapshot({}, { claude: { review: { ready: false } } }) })
    renderTools()
    expect(message('claudeReview')).toBe('No Claude account can run reviews right now.')

    setup({ snap: snapshot({}, { claude: { review: { ready: false, accountId: claudeMain.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('claudeReview')).toBe("Reviews can't run on me@example.com right now. Check it in Accounts.")

    const unverifiedClaude = { ...claudeHome, unverified: true, identityAssurance: 'realm-only' as const }
    setup({ snap: snapshot({ accounts: [personal, claudeMain, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } }) })
    renderTools()
    expect(message('claudeReview')).toBe('Make another Claude account the reviewer in Accounts (an unverified sign-in cannot review).')

    // With no other Claude account to make the reviewer, it says why and what
    // to do, as the Codex row does.
    setup({ snap: snapshot({ accounts: [personal, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } }) })
    renderTools()
    expect(message('claudeReview')).toBe('No Claude account can run reviews. Add a Claude account (an unverified sign-in cannot review).')
  })

  it('asks to make another account the reviewer only when a row offers Make reviewer: never for a refused one', () => {
    const refusedWork = { ...work, reviewRefusal: { reason: 'unknown' as const, message: 'm' } }
    setup({ snap: snapshot({ accounts: [local, refusedWork, claudeMain] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('codexReview')).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')

    const unverifiedClaude = { ...claudeHome, unverified: true, identityAssurance: 'realm-only' as const }
    const refusedMain = { ...claudeMain, reviewRefusal: { reason: 'platform' as const, message: 'm' } }
    setup({ snap: snapshot({ accounts: [personal, refusedMain, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } }) })
    renderTools()
    expect(message('claudeReview')).toBe('No Claude account can run reviews. Add a Claude account (an unverified sign-in cannot review).')
  })
})

describe('Code review switches: not set up (the user has not said they use the provider)', () => {
  const unanswered = () => snapshot({}, { codex: { preference: 'undecided' } })
  const NOT_SET_UP = 'Codex is not set up yet. Set it up in Settings, Accounts.'

  it('reviewToolView: Codex review is disabled as not set up, even with a review ready; Claude review stays usable with a note', () => {
    const ctx = { masterOn: true, platform: 'win32', loaded: true, settings: {} }
    expect(reviewToolView(unanswered(), 'codexReview', ctx)).toEqual({ disabled: true, message: NOT_SET_UP, reviewer: null, notice: null })
    expect(reviewToolView(unanswered(), 'claudeReview', ctx)).toMatchObject({ disabled: false, message: null, note: 'Only Codex sessions use it; Codex is not set up.' })
  })

  it('renders the Codex switch disabled with that reason, never writes, and keeps Claude review live', async () => {
    setup({ snap: unanswered() })
    renderTools()
    expect(sw('codexReview').disabled).toBe(true)
    expect(message('codexReview')).toBe(NOT_SET_UP)
    expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('plain')
    expect(q('review-tool-codexReview-reviewer')).toBeNull()
    await act(async () => { sw('codexReview').click() })
    expect(updateSettings).not.toHaveBeenCalled()
    expect(sw('claudeReview').disabled).toBe(false)
    expect(q('review-tool-claudeReview-note')?.textContent).toBe('Only Codex sessions use it; Codex is not set up.')
  })

  it('off wins over not set up: a saved off, or main\'s off, says off', () => {
    for (const setupArgs of [{ snap: unanswered(), settings: { codexEnabled: false } }, { snap: snapshot({}, { codex: { enabled: false, preference: 'off' } }) }]) {
      setup(setupArgs)
      renderTools()
      expect(message('codexReview')).toBe('Codex is off. Turn it on in Settings, Accounts.')
      expect(q('review-tool-claudeReview-note')?.textContent).toBe('Only Codex sessions use it; Codex is off.')
    }
  })

  it('a Claude Code preference main could not read is never "not set up": Claude review follows its review as before', () => {
    const unread = snapshot({}, { claude: { preference: 'undecided' } })
    const ctx = { masterOn: true, platform: 'win32', loaded: true, settings: {} }
    expect(reviewToolView(unread, 'claudeReview', ctx)).toMatchObject({ disabled: false, message: null })
    setup({ snap: unread })
    renderTools()
    expect(sw('claudeReview').disabled).toBe(false)
    expect(message('claudeReview')).toBeUndefined()
  })
})

describe('Code review switches: this computer\'s sign-in by its folder', () => {
  it('names the folder main reports (CODEX_HOME, when set), not ~/.codex', () => {
    setup({ snap: snapshot({ accounts: [local, claudeMain, claudeHome], externalDefaults: [{ providerId: 'codex', home: '~/codex-alt' }] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('codexReview')).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/codex-alt cannot review).')
  })

  it('walk fix W6: with no folder named by main (a CODEX_HOME it cannot use), names none', () => {
    setup({ snap: snapshot({ accounts: [local, claudeMain, claudeHome], externalDefaults: [{ providerId: 'codex' }] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('codexReview')).toBe("No Codex account can run reviews. Add a Codex account (a sign-in from this computer's Codex folder cannot review).")
  })
})

describe('Code review switches: no Codex account at all, with the link to Accounts', () => {
  const noAccount = (over: Partial<AccountsSnapshot> = {}) => snapshot({ accounts: [claudeMain, claudeHome], ...over }, { codex: { review: { ready: false } } })
  const codexLink = () => q('review-tool-codexReview-message-accounts-link') as HTMLButtonElement | null

  it("names this computer's own Codex sign-in by the folder main gives, and says it cannot review", () => {
    setup({ snap: noAccount() })
    renderTools()
    expect(message('codexReview')).toBe("Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.")
    expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('warn')
    expect(sw('codexReview').disabled).toBe(true)
  })

  it('uses the folder main names (CODEX_HOME, when set), never a fixed ~/.codex', () => {
    setup({ snap: noAccount({ externalDefaults: [{ providerId: 'codex', home: '~/codex-alt' }] }) })
    renderTools()
    expect(message('codexReview')).toBe("Codex's own sign-in on this computer (~/codex-alt) cannot run reviews. Add a Codex account in Accounts.")
  })

  it('"Accounts" is a link that opens Settings, Accounts, as the Claude row\'s "Change in Accounts" does', async () => {
    setup({ snap: noAccount() })
    renderTools()
    const link = codexLink()!
    expect(link).toBeTruthy()
    expect(link.tagName).toBe('BUTTON')
    expect(link.getAttribute('type')).toBe('button')
    expect(link.textContent).toBe('Accounts')
    expect(q('review-tool-codexReview-message')!.contains(link)).toBe(true)
    await act(async () => { link.click() })
    expect(onOpenAccounts).toHaveBeenCalledTimes(1)
    // Opening Accounts is all it does: the locked switch is never written.
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('with no folder named by main, keeps the short line and adds the same link', async () => {
    for (const externalDefaults of [[{ providerId: 'codex' as const }], []]) {
      setup({ snap: noAccount({ externalDefaults }) })
      renderTools()
      expect(message('codexReview'), JSON.stringify(externalDefaults)).toBe('No Codex account can run reviews. Add a Codex account in Accounts.')
      expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('warn')
      const link = codexLink()!
      expect(link.textContent).toBe('Accounts')
      onOpenAccounts.mockClear()
      await act(async () => { link.click() })
      expect(onOpenAccounts).toHaveBeenCalledTimes(1)
    }
  })

  it("does not blame this computer's own sign-in when the app holds a Codex account that is only inactive", async () => {
    // An app-added account made inactive, never made the reviewer: main picks
    // no reviewer (the default must be active), so it sends no account id. The
    // cause is that account, not ~/.codex: keep the short line and its link.
    const inactive = account({ id: 'acc-inactive', providerId: 'codex', identityId: 'id-work', lifecycle: 'inactive', isProviderDefault: false, isReviewerDefault: false })
    setup({ snap: noAccount({ accounts: [inactive, claudeMain] }) })
    renderTools()
    expect(message('codexReview')).toBe('No Codex account can run reviews. Add a Codex account in Accounts.')
    expect(q('review-tool-codexReview-message')!.getAttribute('data-tone')).toBe('warn')
    expect(sw('codexReview').disabled).toBe(true)
    const link = codexLink()!
    expect(link).toBeTruthy()
    expect(link.textContent).toBe('Accounts')
    await act(async () => { link.click() })
    expect(onOpenAccounts).toHaveBeenCalledTimes(1)
    expect(reviewToolView(noAccount({ accounts: [inactive, claudeMain] }), 'codexReview', { masterOn: true, platform: 'win32', loaded: true, settings: {} }))
      .toMatchObject({ message: 'No Codex account can run reviews. Add a Codex account in Accounts.' })
  })

  it('reads as one sentence to a screen reader: the switch is described by the whole line, link included', () => {
    setup({ snap: noAccount() })
    renderTools()
    const ids = (sw('codexReview').getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids).toContain('review-tool-codexReview-message')
    expect(document.getElementById('review-tool-codexReview-message')!.textContent)
      .toBe("Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.")
  })

  it('reviewToolView still carries the whole line as plain text, for the Conductor MCP card', () => {
    const ctx = { masterOn: true, platform: 'win32', loaded: true, settings: {} }
    expect(reviewToolView(noAccount(), 'codexReview', ctx)).toMatchObject({
      disabled: true, warn: true,
      message: "Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.",
    })
    expect(reviewToolView(noAccount({ externalDefaults: [] }), 'codexReview', ctx))
      .toMatchObject({ message: 'No Codex account can run reviews. Add a Codex account in Accounts.' })
  })

  it('leaves the Claude row alone: the same line as before, no link in it', () => {
    setup({ snap: snapshot({}, { claude: { review: { ready: false } } }) })
    renderTools()
    expect(message('claudeReview')).toBe('No Claude account can run reviews right now.')
    expect(q('review-tool-claudeReview-message')!.querySelector('button')).toBeNull()
    // Nor does the Codex row's other states grow a link: this computer's own
    // sign-in as a registered account keeps its own wording.
    setup({ snap: snapshot({ accounts: [local, claudeMain] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    renderTools()
    expect(message('codexReview')).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')
    expect(codexLink()).toBeNull()
  })
})

describe('Code review switches: cleared reviewers', () => {
  it('on macOS after a cleared Claude reviewer, says reviews use the normal Claude sign-in and shows the notice', () => {
    setup({ platform: 'darwin', snap: snapshot({ reviewerNotices: [{ providerId: 'claude', message: 'On macOS only the normal sign-in can review.' }] }) })
    renderTools()
    expect(sw('claudeReview').disabled).toBe(false)
    expect(q('review-tool-claudeReview-reviewer')?.textContent).toBe('Reviews use: your normal Claude sign-in')
    expect(q('review-tool-claudeReview-notice')?.textContent).toBe('Your earlier Claude reviewer was cleared: on macOS only the normal Claude sign-in can be the Claude reviewer.')
    expect(q('review-tool-codexReview-notice')).toBeNull()
  })

  it('shows a cleared Codex reviewer notice off macOS', () => {
    setup({ snap: snapshot({ reviewerNotices: [{ providerId: 'codex', message: 'That account can no longer review here.' }] }) })
    renderTools()
    expect(q('review-tool-codexReview-notice')?.textContent).toBe('Your earlier Codex reviewer was cleared. That account can no longer review here.')
    expect(q('review-tool-claudeReview-notice')).toBeNull()
  })
})

describe('reviewToolView', () => {
  it('puts the tools master before everything else', () => {
    expect(reviewToolView(snapshot({}, { codex: { enabled: false } }), 'codexReview', { masterOn: false, platform: 'win32', settings: {} }))
      .toEqual({ disabled: true, message: null, reviewer: null, notice: null })
  })
})

describe('Built-in Tools section', () => {
  // 2.1.3-beta.38: Host screenshots has its switch on the Agent tools page
  // alone (its Vision row), so Settings has no row for it; its saved key,
  // hostTransfer, stays in the defaults, on, so an off a user saved is still
  // read (the beta.38 merge of the Agent tools PR 2).
  it('has no Host screenshots row (the Agent tools page is its one place), and the defaults keep hostTransfer on', () => {
    setup()
    render(React.createElement(BuiltinToolsSection, { settings: useSettingsStore.getState().settings, save: vi.fn(), onOpenAccounts }))
    expect(q('builtin-tools-list')!.textContent).not.toMatch(/Host screenshots/)
    expect(Object.keys(DEFAULT_CONDUCTOR_TOOLS).sort()).toEqual(['claudeReview', 'codexReview', 'hostTransfer', 'vision'])
    expect((DEFAULT_CONDUCTOR_TOOLS as Record<string, boolean>).hostTransfer).toBe(true)
  })

  // 2.1.3-beta.39: turning the master off stops Vision's browser at once (the
  // Vision switch governs it), so "Applies to new sessions" alone is no longer
  // the whole of what the master does.
  it('the master\'s note says it also stops Vision\'s browser', () => {
    setup()
    render(React.createElement(BuiltinToolsSection, { settings: useSettingsStore.getState().settings, save: vi.fn(), onOpenAccounts }))
    const note = q('builtin-tools-master')!.closest('label')!.textContent ?? ''
    expect(note).toMatch(/Applies to new sessions/)
    expect(note).toMatch(/turning it off also stops Vision's browser/)
  })

  // One writer for the four tool keys (settingsStore writeConductorToolSwitch),
  // as on the Agent tools page: each merges over the store's settings as
  // they are now, never over the settings this section was drawn with.
  it('switches pressed before the section draws again all stay written', () => {
    setup()
    const applying = vi.fn((u: Record<string, unknown>) => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...u } }) as never)
      return Promise.resolve()
    })
    useSettingsStore.setState({ updateSettings: applying } as never)
    const drawn = useSettingsStore.getState().settings
    render(React.createElement(BuiltinToolsSection, { settings: drawn, save: (u: Record<string, unknown>) => useSettingsStore.getState().updateSettings(u as never), onOpenAccounts }))
    // 2.1.3-beta.39: Agent Canvas has no checkbox; Vision's is the only one.
    const checkboxes = [...q('builtin-tools-list')!.querySelectorAll('label > input[type="checkbox"]')] as HTMLInputElement[]
    expect(checkboxes).toHaveLength(1)
    act(() => { checkboxes[0].click(); sw('claudeReview').click() })
    expect(applying).toHaveBeenCalledTimes(2)
    expect(useSettingsStore.getState().settings.conductorTools).toEqual({ ...DEFAULT_CONDUCTOR_TOOLS, vision: false, claudeReview: false })
  })

  it('hosts the Code review group instead of a single "Code review" checkbox, and the master disables it', () => {
    setup()
    const save = vi.fn()
    render(React.createElement(BuiltinToolsSection, { settings: useSettingsStore.getState().settings, save, onOpenAccounts }))
    expect(q('code-review-tools')).toBeTruthy()
    expect(q('builtin-tools-list')!.contains(q('code-review-tools'))).toBe(true)
    const labels = [...container.querySelectorAll('label')].map((l) => l.textContent?.trim())
    expect(labels).not.toContain('Code review')

    setup({ settings: { conductorToolsEnabled: false } })
    render(React.createElement(BuiltinToolsSection, { settings: useSettingsStore.getState().settings, save, onOpenAccounts }))
    expect(q('builtin-tools-list')!.hasAttribute('inert')).toBe(true)
    expect(sw('codexReview').disabled).toBe(true)
    expect(sw('claudeReview').disabled).toBe(true)
  })
})

// The Agent tools page's Code review row (2.1.3-beta.38) ends in these two
// switches: the same saved keys, the same rule (reviewToolView) as the
// Settings switches above, each led by its harness mark. A switch that cannot
// be on is disabled, and its reason is its hover title only: no sentence on
// the page. The live-rule cases of the old Conductor MCP page's review cards
// (reviewSubToolState) moved here.
describe('the Agent tools page\'s review switches', () => {
  const pair = (key: string) => q(`review-switch-${key}`)!
  const pairSw = (key: string) => pair(key).querySelector('[role="switch"]') as HTMLButtonElement
  const renderSwitches = async () => {
    const { ReviewSwitches } = await import('../../../src/renderer/components/settings/CodeReviewTools')
    render(React.createElement(ReviewSwitches))
  }

  it('Codex review then Claude review, each led by its harness mark, live while a review could run', async () => {
    setup()
    await renderSwitches()
    const pairs = [...container.querySelectorAll('[data-testid^="review-switch-"]')]
    expect(pairs.map((p) => p.getAttribute('data-testid'))).toEqual(['review-switch-codexReview', 'review-switch-claudeReview'])
    expect(pairs.map((p) => p.querySelector('.hpill--mark')!.getAttribute('data-harness'))).toEqual(['codex', 'claude'])
    for (const key of ['codexReview', 'claudeReview']) {
      expect(pairSw(key).disabled, key).toBe(false)
      expect(pairSw(key).getAttribute('aria-checked'), key).toBe('true')
    }
    expect(pairSw('codexReview').getAttribute('aria-label')).toBe('Codex review')
    expect(pair('codexReview').title).toBe('Codex review')
    expect(container.textContent).toBe('')
  })

  it('each writes its own key over the defaults, as its Settings switch does', async () => {
    setup()
    await renderSwitches()
    act(() => { pairSw('codexReview').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, codexReview: false } })
    act(() => { pairSw('claudeReview').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, claudeReview: false } })
  })

  it('a switch saved off is off and still live', async () => {
    setup({ settings: { conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, codexReview: false } } })
    await renderSwitches()
    expect(pairSw('codexReview').getAttribute('aria-checked')).toBe('false')
    expect(pairSw('codexReview').disabled).toBe(false)
  })

  it('the reviewing provider off, by its saved setting or the live snapshot: inert, the way back its title', async () => {
    setup({ settings: { codexEnabled: false } })
    await renderSwitches()
    expect(pairSw('codexReview').disabled).toBe(true)
    expect(pair('codexReview').title).toBe('Codex is off. Turn it on in Settings, Accounts.')
    for (const m of mounted.splice(0)) { act(() => { m.root.unmount() }); m.container.remove() }
    setup({ snap: snapshot({}, { codex: { enabled: false } }) })
    await renderSwitches()
    expect(pair('codexReview').title).toBe('Codex is off. Turn it on in Settings, Accounts.')
    for (const m of mounted.splice(0)) { act(() => { m.root.unmount() }); m.container.remove() }
    setup({ settings: { claudeEnabled: false } })
    await renderSwitches()
    expect(pairSw('claudeReview').disabled).toBe(true)
    expect(pair('claudeReview').title).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
    act(() => { pairSw('claudeReview').click() })
    expect(updateSettings).not.toHaveBeenCalled()
  })

  // The reason is the switch's own title too, so a screen reader hears it as
  // the switch's description beside its name, still with no text on the page.
  it('a switch that cannot be on is described by its reason; a live one by nothing more', async () => {
    setup({ settings: { claudeEnabled: false } })
    await renderSwitches()
    expect(computeAccessibleName(pairSw('claudeReview'))).toBe('Claude review')
    expect(computeAccessibleDescription(pairSw('claudeReview'))).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
    expect(container.textContent).toBe('')
    for (const m of mounted.splice(0)) { act(() => { m.root.unmount() }); m.container.remove() }
    setup()
    await renderSwitches()
    expect(computeAccessibleName(pairSw('claudeReview'))).toBe('Claude review')
    expect(computeAccessibleDescription(pairSw('claudeReview'))).toBe('')
  })

  it('no account that can review: inert, saying why in its title', async () => {
    setup({ snap: snapshot({ accounts: [local, claudeMain] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }) })
    await renderSwitches()
    expect(pairSw('codexReview').disabled).toBe(true)
    expect(pair('codexReview').title).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')
  })

  it('the reviewing provider never answered for: Not set up, the way to set it up its title; Claude review stays live', async () => {
    setup({ snap: snapshot({}, { codex: { preference: 'undecided', review: { ready: false, accountId: personal.id, source: 'provider-default' } } }) })
    await renderSwitches()
    expect(pairSw('codexReview').disabled).toBe(true)
    expect(pair('codexReview').title).toBe('Codex is not set up yet. Set it up in Settings, Accounts.')
    expect(pairSw('claudeReview').disabled).toBe(false)
  })

  it('Claude review while Codex is off stays live, and the note is no sentence on the page', async () => {
    setup({ settings: { codexEnabled: false } })
    await renderSwitches()
    expect(pairSw('claudeReview').disabled).toBe(false)
    expect(pair('claudeReview').title).toBe('Claude review')
    expect(container.textContent).toBe('')
  })

  it('a Claude Code preference main could not read is never Not set up: the switch follows its review', async () => {
    setup({ snap: snapshot({}, { claude: { preference: 'undecided' } }) })
    await renderSwitches()
    expect(pairSw('claudeReview').disabled).toBe(false)
  })

  it('before the first account list, and with none to be had: inert, each its title', async () => {
    setup({ snap: null, loaded: false })
    await renderSwitches()
    expect(pair('codexReview').title).toBe('Checking accounts...')
    for (const m of mounted.splice(0)) { act(() => { m.root.unmount() }); m.container.remove() }
    setup({ snap: null, loaded: true })
    await renderSwitches()
    expect(pair('codexReview').title).toBe('The account list is not available right now.')
    expect(pairSw('codexReview').disabled).toBe(true)
  })
})
