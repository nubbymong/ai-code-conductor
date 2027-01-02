// @vitest-environment jsdom
// Kite, a made-up assistant (tests/fixtures/third-harness) whose accounts are
// in the app's account list: a tab of it gets the account chip, the Switch
// account list and the switch itself, the reviewer's words, the sign-in's plain
// name, a section in the AI usage popover and a footer card of Settings. Its
// package says nothing about how a tab is tied to its account, and nothing of
// the app is changed for it. The one thing changed is the app's list of ids
// (src/shared/providers/ids.ts), opened to it after the app's own two packages
// are composed. Every name and id here is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { KITE_ID } from '../../fixtures/third-harness/main'
import { kiteDescriptor } from '../../fixtures/third-harness/window'
import { never, snapshotOf, standIn, tabOf } from '../../helpers/tab-account-world'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { AccountsSnapshot, AccountView, ProviderInstallationView } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ ids: [] as string[], opened: [] as string[], restarts: [] as unknown[] }))

vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => h.opened.includes(v as string)
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => ({}) }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useRestartSession')>()),
  useRestartSession: () => ({ restart: (...args: unknown[]) => { h.restarts.push(args); return true } }),
}))

;(window as any).electronAPI = standIn(never)

const windowCore = await import('../../../src/renderer/providers/core')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
windowCore._resetRendererProviderRegistryForTest()
composeRendererProviders()
h.opened.push(KITE_ID)
h.ids.push(KITE_ID)
windowCore.registerRendererProvider(kiteDescriptor)

const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { ReviewerLineBlock } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
const { default: AiUsagePopover } = await import('../../../src/renderer/components/AiUsagePopover')
const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { default: MultiAccountStatusline } = await import('../../../src/renderer/components/MultiAccountStatusline')
const { signInWayWords, signInWayTitle } = await import('../../../src/renderer/components/accounts/words')
const { restartPicksConversation } = await import('../../../src/renderer/utils/launchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore, signInMethodLabel, externalSignInHint } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')

const REVIEW = { ready: true, accountId: 'kite-home', source: 'provider-default' }

/** The app's usual list (three Codex accounts), with Kite and two accounts. */
function snapshot(): AccountsSnapshot {
  const base = snapshotOf('three')
  const codex = base.accounts.find((a) => a.providerId === 'codex')!
  const kite = (id: string, over: Partial<AccountView>): AccountView =>
    ({ ...codex, id, providerId: KITE_ID, identityId: `id-${id}`, isProviderDefault: false, providerLabel: `${id}@wind.example`, ...over })
  return {
    ...base,
    accounts: [...base.accounts, kite('kite-home', { isProviderDefault: true }), kite('kite-club', {})],
    identities: [
      ...base.identities,
      { id: 'id-kite-home', friendlyName: 'Home sky', colourKey: 'teal' },
      { id: 'id-kite-club', friendlyName: 'Club sky', colourKey: 'rose' },
    ],
    providers: [
      ...base.providers,
      { ...base.providers.find((p) => p.providerId === 'codex')!, providerId: KITE_ID, displayName: 'Kite', review: REVIEW } as unknown as ProviderInstallationView,
    ],
  } as AccountsSnapshot
}

const kiteTab = (over: Partial<Session> = {}): Session =>
  ({ ...tabOf({ assistant: 'none', place: 'here' }), provider: KITE_ID, providerAccountId: 'kite-home', rateLimitCurrent: 31, ...over }) as Session

let mounted: Array<{ root: Root; host: HTMLDivElement }> = []
async function draw(ui: React.ReactElement): Promise<HTMLDivElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => { root.render(ui) })
  await act(async () => { await Promise.resolve() })
  mounted.push({ root, host })
  return host
}
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
const press = async (el: Element): Promise<void> => {
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await settle()
}
const text = (el: Element | null): string => el?.textContent ?? ''

beforeEach(() => {
  h.restarts.length = 0
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = standIn(never, { 'accountUsage.knownLabels': () => Promise.resolve(['5h', 'Weekly']), 'session.save': () => Promise.resolve(true) })
  useAccountProfilesStore.setState({ profiles: [] })
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, codexAnswered: true, kiteEnabled: true } as never, isLoaded: true } as never)
  useSessionStore.setState({ sessions: [kiteTab()], activeSessionId: 's1', isRestoring: false })
  useGitHubStore.setState({ aiUsage: null, aiUsageStatus: 'pending', aiUsageCycle: null } as never)
})
afterEach(async () => {
  for (const { root, host } of mounted) { await act(async () => { root.unmount() }); host.remove() }
  mounted = []
  document.body.innerHTML = ''
  forgetSwitchListReads()
  useSwitchMenuStore.setState({ open: null })
})

describe('a tab of a third assistant whose accounts are in the app\'s list', () => {
  // Mutant: the chip reads an account by email for every assistant that says
  // nothing (`accountProfiles` absent read as present): no account is named.
  it('has the account chip, naming the account it runs under', async () => {
    const host = await draw(<SessionStatusStrip sessionId="s1" />)
    const chip = host.querySelector('[data-testid="strip-account-pill"]')
    expect(text(chip)).toContain('Home sky')
  })

  // Mutants: the header's account part drawn for Claude Code and Codex alone; Codex's own group drawn for every other assistant.
  it('has its account in the session header, and no part of another assistant\'s', async () => {
    const header = text(await draw(<SessionHeader session={kiteTab()} />))
    expect(header).toContain('Home sky')
    expect(header).not.toMatch(/Codex|ChatGPT|Claude/)
  })

  // Mutant: the switch list, or the switch, taken to the account profiles for
  // any assistant but Codex: no row of Kite's, or nothing restarted.
  it('lists its accounts in Switch account, and a press switches the tab to the other one', async () => {
    const host = await draw(<><button type="button" data-testid="door">door</button><SwitchMenuHost notice={null} /></>)
    await act(async () => { openSwitchMenu('s1', 'head', host.querySelector('[data-testid="door"]'), false) })
    await settle()
    const rows = [...document.querySelectorAll('[data-testid="switch-list-rows"] [data-testid="switch-row-name"]')].map(text)
    expect([...rows].sort()).toEqual(['Club sky', 'Home sky'])
    // The list takes no press in the moment after it is drawn.
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
    try { await press(document.querySelector('[data-testid="switch-row-kite-club"]')!) } finally { later.mockRestore() }
    expect(h.restarts).toEqual([[{ providerAccountId: 'kite-club' }, { keepConversation: true }]])
    expect(useSessionStore.getState().getSession('s1')?.providerAccountId).toBe('kite-club')
  })

  // Mutant: a shared sign-in of the system read for every assistant that says
  // nothing: on macOS no second account is offered and the callout is drawn.
  it('is named in the reviewer\'s words by its own name, with no shared sign-in on any system', async () => {
    const base = snapshot()
    useProviderAccountsStore.setState({
      snapshot: {
        ...base,
        accounts: base.accounts.map((a) => (a.id === 'kite-home' ? { ...a, external: true, unverified: true } : a)),
        providers: base.providers.map((p) => (p.providerId === KITE_ID ? { ...p, review: { ...REVIEW, ready: false } } : p)),
        reviewerNotices: [{ providerId: KITE_ID, message: 'It is not set up any more.' }],
      } as unknown as AccountsSnapshot,
      loaded: true,
    })
    for (const platform of ['win32', 'darwin', 'linux']) {
      ;(window as any).electronPlatform = platform
      const host = await draw(<ReviewerLineBlock providerId={KITE_ID} />)
      expect(text(host.querySelector('[data-testid="reviewer-not-ready-kite"]')), platform).toContain('choose Make reviewer in another Kite account\'s menu.')
      expect(text(host.querySelector('[data-testid="reviewer-notice-kite"]')), platform).toBe('Your earlier Kite reviewer was cleared. It is not set up any more.')
      expect(host.querySelector('[data-testid="reviewer-mac-callout"]'), platform).toBeNull()
    }
  })

  // Mutant: an assistant whose package says nothing read as one whose Restart opens its conversation list.
  it('goes on with its conversation at a plain Restart', () => {
    expect(restartPicksConversation(KITE_ID)).toBe(false)
  })

  // Mutants: a browser sign-in's own name given to every assistant of the list; Codex's command given to one without a command of its own.
  it('has the plain names of a sign-in, and no command for a terminal', () => {
    const snap = snapshot()
    const account = snap.accounts.find((a) => a.id === 'kite-home')!
    const provider = snap.providers.find((p) => p.providerId === KITE_ID)!
    expect(signInWayWords(KITE_ID, 'browser').title).toBe('Your browser')
    expect(signInWayTitle(KITE_ID, 'browser')).toBe('Sign in with your browser')
    expect(signInMethodLabel(account, provider)).toBe('Browser sign-in')
    expect(externalSignInHint({ ...account, external: true, lastKnownAuthState: 'signed-out', operationalState: 'ready' }, provider)).toBeNull()
  })

  // Mutant: the popover's sections written for Codex and Claude alone.
  it('has a section of its own in the AI usage popover, after Codex\'s', async () => {
    const host = await draw(<AiUsagePopover open onClose={() => {}} />)
    const popover = text(host.querySelector('[data-testid="ai-usage-popover"]'))
    const at = ['GitHub Copilot', 'Codex', 'Kite', 'Claude'].map((title) => popover.indexOf(title))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(popover).toContain('no Codex session this run')
    expect(popover).not.toContain('no Kite session this run')
    expect(popover).toContain('5h window 31%')
  })

  // Mutant: every session that is not Codex's counted as Claude Code's.
  it('is not counted as a Claude session in the popover', async () => {
    const host = await draw(<AiUsagePopover open onClose={() => {}} />)
    expect(text(host.querySelector('[data-testid="ai-usage-popover"]'))).toContain('no Claude session this run')
  })

  // Mutant: the footer's pills made for Claude Code and Codex alone.
  it('has its accounts in the footer, by name and with its limits', async () => {
    const gust = { usageBuckets: [{ key: 'gust', label: 'Gust', group: 'weekly', percent: 12, resetsAt: '', severity: 'normal' }] } as unknown as Partial<Session>
    useSessionStore.setState({ sessions: [kiteTab(gust), kiteTab({ ...gust, id: 's2', providerAccountId: 'kite-club' })], activeSessionId: 's1' })
    const footer = text((await draw(<MultiAccountStatusline />)).querySelector('[data-testid="multi-account-statusline"]'))
    expect(footer).toContain('Home sky')
    expect(footer).toContain('Club sky')
    expect(footer).toContain('Gust')
    expect(footer).not.toMatch(/Codex|Claude/)
  })

  // Mutant: the footer cards written for Claude Code and Codex alone.
  it('has a footer card in Settings, in its own name', async () => {
    const host = await draw(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'statusline' }))
    await settle()
    const card = host.querySelector('[data-testid="usage-bars-footer-kite"]')
    expect(text(card)).toContain('Kite')
    expect(text(card)).toContain('Multi-account footer bars')
    expect(text(card)).toContain('Discovered from your Kite sessions, so this list follows whatever Kite reports.')
    expect(text(card)).toContain('Weekly')
  })

  // Mutant: the labels of any session that is not Claude Code's put on Codex's card.
  it('has the labels of its own sessions on its own footer card', async () => {
    useSessionStore.setState({ sessions: [kiteTab({ usageBuckets: [{ key: 'gust', label: 'Gust', group: 'weekly', percent: 12, resetsAt: '', severity: 'normal' }] } as unknown as Partial<Session>)], activeSessionId: 's1' })
    const host = await draw(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'statusline' }))
    await settle()
    expect(text(host.querySelector('[data-testid="usage-bars-footer-kite"]'))).toContain('Gust')
    expect(text(host.querySelector('[data-testid="usage-bars-footer-codex"]'))).not.toContain('Gust')
  })
})
