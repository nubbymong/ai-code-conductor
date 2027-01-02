// @vitest-environment jsdom
/**
 * The two global "where does claude.ai open" knobs (owner call 2026-08-26):
 *  - defaults are today's behaviour (the dedicated window) for BOTH;
 *  - sign-in honours a beta-era per-account choice until the global is set;
 *  - openArtifactsPerSetting routes to the pane only when the setting says so
 *    AND a session can host it, and never dead-ends (window fallback).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  resolveArtifactsOpenTarget,
  resolveSignInOpenTarget,
  paneHostSession,
  paneHostForAccount,
  openArtifactsPerSetting,
  showClosedSignIn,
  claudeWebActionProfileId,
  codexWebActionAccountId,
} from '../../../src/renderer/lib/claude-web-targets'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useWebviewStore } from '../../../src/renderer/stores/webviewStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { composeRendererProviders } from '../../../src/renderer/providers'

// As the app does at its load: which account a tab runs on is said by its package.
composeRendererProviders()

describe('resolveArtifactsOpenTarget', () => {
  it('defaults to window — absent, and anything unexpected, is the old behaviour', () => {
    expect(resolveArtifactsOpenTarget({})).toBe('window')
    expect(resolveArtifactsOpenTarget({ artifactsOpenTarget: 'window' })).toBe('window')
    expect(resolveArtifactsOpenTarget({ artifactsOpenTarget: 'oops' as never })).toBe('window')
    expect(resolveArtifactsOpenTarget({ artifactsOpenTarget: 'pane' })).toBe('pane')
  })
})

describe('resolveSignInOpenTarget', () => {
  it('the global wins in both directions once set', () => {
    expect(resolveSignInOpenTarget({ signInOpenTarget: 'pane' }, false)).toBe('pane')
    expect(resolveSignInOpenTarget({ signInOpenTarget: 'window' }, true)).toBe('window')
  })
  it('absent global: a beta-era per-account internal-pane choice is preserved', () => {
    expect(resolveSignInOpenTarget({}, true)).toBe('pane')
    expect(resolveSignInOpenTarget({}, false)).toBe('window')
  })
})

describe('openArtifactsPerSetting', () => {
  const openArtifactsIpc = vi.fn().mockResolvedValue({ ok: true })
  const openAccountPane = vi.fn()

  beforeEach(() => {
    openArtifactsIpc.mockClear()
    openAccountPane.mockClear()
    ;(window as any).electronAPI = { accountWeb: { openArtifacts: openArtifactsIpc } }
    useWebviewStore.setState({ openAccountPane } as never)
    useSessionStore.setState({
      sessions: [
        { id: 's-ssh', shellOnly: false, sessionType: 'ssh' },
        { id: 's-local', shellOnly: false, sessionType: 'local' },
        { id: 's-shell', shellOnly: true, sessionType: 'local' },
      ],
      activeSessionId: 's-local',
    } as never)
  })

  it('window (the default): the existing IPC path, pane untouched', () => {
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: undefined } }))
    openArtifactsPerSetting('profile-1', 's-local')
    expect(openArtifactsIpc).toHaveBeenCalledWith('profile-1')
    expect(openAccountPane).not.toHaveBeenCalled()
  })

  it('pane: hosts in the preferred session and never calls the window IPC', () => {
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: 'pane' } }))
    openArtifactsPerSetting('profile-1', 's-local')
    expect(openAccountPane).toHaveBeenCalledWith('s-local', 'profile-1')
    expect(openArtifactsIpc).not.toHaveBeenCalled()
  })

  it('pane with no eligible host falls back to the window — the action never dead-ends', () => {
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: 'pane' } }))
    useSessionStore.setState({ sessions: [{ id: 's-shell', shellOnly: true, sessionType: 'local' }], activeSessionId: 's-shell' } as never)
    openArtifactsPerSetting('profile-1')
    expect(openAccountPane).not.toHaveBeenCalled()
    expect(openArtifactsIpc).toHaveBeenCalledWith('profile-1')
  })

  it('adv LOW-1: pane hosts in the caller’s OWN session (SSH included now) and never in a DIFFERENT session', () => {
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: 'pane' } }))
    // The caller’s own session is SSH (now eligible — the pane is a local
    // webview and the SSH account maps to a local profile). Another local
    // session (a DIFFERENT account) is active. requirePreferred still binds
    // hosting to the caller’s OWN session, so the pane opens in s-mine-ssh and
    // NEVER in s-other-local — the security property the test guards.
    useSessionStore.setState({
      sessions: [
        { id: 's-mine-ssh', shellOnly: false, sessionType: 'ssh' },
        { id: 's-other-local', shellOnly: false, sessionType: 'local' },
      ],
      activeSessionId: 's-other-local',
    } as never)
    openArtifactsPerSetting('profile-1', 's-mine-ssh')
    expect(openAccountPane).toHaveBeenCalledWith('s-mine-ssh', 'profile-1')
    expect(openAccountPane).not.toHaveBeenCalledWith('s-other-local', expect.anything())
    expect(openArtifactsIpc).not.toHaveBeenCalled()
  })

  it('pane: a session that reports another email is no host for the account, so the window takes it', () => {
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: 'pane' } }))
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-1', isPrimary: true, name: 'One', accountEmail: 'one@example.com' }] as never })
    useSessionStore.setState({ sessions: [{ id: 's-local', shellOnly: false, sessionType: 'local', accountEmail: 'who@example.com' }], activeSessionId: 's-local' } as never)
    openArtifactsPerSetting('profile-1', 's-local')
    expect(openAccountPane).not.toHaveBeenCalled()
    expect(openArtifactsIpc).toHaveBeenCalledWith('profile-1')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('paneHostSession: an SSH Claude session CAN host (setting respected for remote); shell-only never does', () => {
    expect(paneHostSession('s-local')).toBe('s-local')
    expect(paneHostSession('s-ssh')).toBe('s-ssh')
    // Shell-only is still never a host, and no other session stands in for the one named.
    expect(paneHostSession('s-shell')).toBeNull()
    expect(paneHostSession(undefined)).toBeNull()
  })
})

// #910: a sign-in started on the Accounts page has no session of its own.
describe('paneHostForAccount', () => {
  const at = (activeSessionId: string, ...sessions: Array<Record<string, unknown>>) => useSessionStore.setState({ sessions, activeSessionId } as never)
  beforeEach(() => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'profile-main', isPrimary: true, name: 'Main', accountEmail: 'main@example.com' },
      { id: 'profile-side', name: 'Side', accountEmail: 'side@example.com' },
    ] as never })
  })
  afterEach(() => useAccountProfilesStore.setState({ profiles: [] }))

  it('only a session that runs on the account hosts it, never the one in front on another account', () => {
    at('s-front', { id: 's-front', sessionType: 'local', profileId: 'profile-main' }, { id: 's-side', sessionType: 'local', profileId: 'profile-side' })
    expect(paneHostForAccount('profile-side')).toBe('s-side')
    at('s-front', { id: 's-front', sessionType: 'local', profileId: 'profile-main' })
    expect(paneHostForAccount('profile-side')).toBeNull()
  })

  it('of several on the account, the one in front; a session with no account named runs on the primary', () => {
    at('s-b', { id: 's-a', sessionType: 'local', profileId: 'profile-side' }, { id: 's-b', sessionType: 'local', profileId: 'profile-side' }, { id: 's-c', sessionType: 'local' })
    expect(paneHostForAccount('profile-side')).toBe('s-b')
    expect(paneHostForAccount('profile-main')).toBe('s-c')
  })

  it('a session on another machine, by the account it is signed in as there; a terminal or a Codex session never', () => {
    at('s-x', { id: 's-x', sessionType: 'local', shellOnly: true, profileId: 'profile-side' }, { id: 's-cdx', sessionType: 'local', provider: 'codex', profileId: 'profile-side' }, { id: 's-ssh', sessionType: 'ssh', accountEmail: 'side@example.com' })
    expect(paneHostForAccount('profile-side')).toBe('s-ssh')
    expect(paneHostForAccount('profile-main')).toBeNull()
  })

  it('a session that reports another email is not on the account, whatever it was started on', () => {
    at('s-a', { id: 's-a', sessionType: 'local', profileId: 'profile-side', accountEmail: 'who@example.com' })
    expect(paneHostForAccount('profile-side')).toBeNull()
    at('s-a', { id: 's-a', sessionType: 'local', profileId: 'profile-side', accountEmail: 'SIDE@example.com' })
    expect(paneHostForAccount('profile-side')).toBe('s-a')
  })

  it('where two accounts have the email, a session on another machine hosts only the one it was started on', () => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'profile-main', isPrimary: true, name: 'Main', accountEmail: 'main@example.com' },
      { id: 'profile-side', name: 'Side', accountEmail: 'side@example.com' },
      { id: 'profile-two', name: 'Two', accountEmail: 'side@example.com' },
    ] as never })
    for (const [started, hosts] of [['profile-side', 'profile-side'], ['profile-two', 'profile-two'], ['profile-main', null], [undefined, null]] as const) {
      at('s-ssh', { id: 's-ssh', sessionType: 'ssh', accountEmail: 'side@example.com', ...(started ? { profileId: started } : {}) })
      expect(paneHostForAccount('profile-side'), String(started)).toBe(hosts === 'profile-side' ? 's-ssh' : null)
      expect(paneHostForAccount('profile-two'), String(started)).toBe(hosts === 'profile-two' ? 's-ssh' : null)
    }
  })
})

// [host] WP2 PR 4 P4.6 (row 58): the Claude account a session's claude.ai
// actions (Open artifacts, Authenticate claude.ai) act on. A Codex session has
// none: falling back to the primary Claude profile there (the #216 fallback;
// P3.6 V5) made those actions act on ANOTHER account.
describe('claudeWebActionProfileId', () => {
  const profiles = [
    { id: 'profile-own', accountEmail: 'own@example.com' },
    { id: 'profile-primary', accountEmail: 'primary@example.com' },
  ]

  it('a Codex session has no Claude account to act on, local or SSH, with or without a profile id', () => {
    for (const s of [
      { provider: 'codex', sessionType: 'local' },
      { provider: 'codex', sessionType: 'local', profileId: 'profile-own' },
      { provider: 'codex', sessionType: 'ssh', accountEmail: 'own@example.com' },
      { provider: 'codex', sessionType: 'ssh', profileId: 'profile-own' },
    ] as const) {
      expect(claudeWebActionProfileId(s, 'profile-primary', profiles), JSON.stringify(s)).toBeUndefined()
    }
  })

  it('a local Claude session acts on its own profile, else the primary (unchanged)', () => {
    expect(claudeWebActionProfileId({ provider: 'claude', sessionType: 'local', profileId: 'profile-own' }, 'profile-primary', profiles)).toBe('profile-own')
    expect(claudeWebActionProfileId({ sessionType: 'local' }, 'profile-primary', profiles)).toBe('profile-primary')
  })

  it('an SSH Claude session acts on the local profile its account maps to, never the primary (unchanged)', () => {
    expect(claudeWebActionProfileId({ sessionType: 'ssh', accountEmail: 'own@example.com' }, 'profile-primary', profiles)).toBe('profile-own')
    expect(claudeWebActionProfileId({ sessionType: 'ssh', accountEmail: 'nobody@example.com' }, 'profile-primary', profiles)).toBeUndefined()
  })

  it('a shell-only session, or no session, has none', () => {
    expect(claudeWebActionProfileId({ sessionType: 'local', shellOnly: true }, 'profile-primary', profiles)).toBeUndefined()
    expect(claudeWebActionProfileId(undefined, 'profile-primary', profiles)).toBeUndefined()
  })
})

// [host] WP2 PR 4, P4.6 second half (row 58): the Codex account a session's
// chatgpt.com actions act on. Only a local, non-shell Codex session has one:
// the registry account it runs under (the one it names, else the provider
// default), never a Claude profile, never an archived account.
describe('codexWebActionAccountId', () => {
  const A = 'acct-0123456789abcdef'
  const D = 'acct-dddddddddddddddd'
  const snap = (over: Array<Record<string, unknown>> = []) => ({
    accounts: [
      { id: A, providerId: 'codex', lifecycle: 'active', isProviderDefault: false },
      { id: D, providerId: 'codex', lifecycle: 'active', isProviderDefault: true },
      ...over,
    ],
  }) as never

  it('a local Codex session acts on the account it names, else the provider default', () => {
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', providerAccountId: A }, snap())).toBe(A)
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local' }, snap())).toBe(D)
  })

  it('none for a Claude session, a shell-only or SSH session, no session, or no account list', () => {
    expect(codexWebActionAccountId({ provider: 'claude', sessionType: 'local', providerAccountId: A }, snap())).toBeUndefined()
    expect(codexWebActionAccountId({ sessionType: 'local', providerAccountId: A }, snap())).toBeUndefined()
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', shellOnly: true, providerAccountId: A }, snap())).toBeUndefined()
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'ssh', providerAccountId: A }, snap())).toBeUndefined()
    expect(codexWebActionAccountId(undefined, snap())).toBeUndefined()
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', providerAccountId: A }, null)).toBeUndefined()
  })

  it('never an archived account, another provider\'s account, an unknown one, or an id off the registry pattern', () => {
    const archived = { accounts: [{ id: A, providerId: 'codex', lifecycle: 'archived', isProviderDefault: false }] } as never
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', providerAccountId: A }, archived)).toBeUndefined()
    const claudeOwned = { accounts: [{ id: A, providerId: 'claude', lifecycle: 'active', isProviderDefault: false }] } as never
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', providerAccountId: A }, claudeOwned)).toBeUndefined()
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local', providerAccountId: 'acct-ffffffffffffffff' }, snap())).toBeUndefined()
    const odd = { accounts: [{ id: 'profile-own', providerId: 'codex', lifecycle: 'active', isProviderDefault: true }] } as never
    expect(codexWebActionAccountId({ provider: 'codex', sessionType: 'local' }, odd)).toBeUndefined()
  })
})

// 2.1.3-beta.43 (lane WEBS43): where the computer's key store gives no key the
// app window says so in the pane itself, never in a dialog of its own.
describe('the key store does not answer', () => {
  const SENTENCE = "This computer's key store did not answer, so the page stays closed."
  const openAccountPane = vi.fn()

  beforeEach(() => {
    openAccountPane.mockClear()
    useWebviewStore.setState({ openAccountPane } as never)
    useSessionStore.setState({ sessions: [{ id: 's-local', shellOnly: false, sessionType: 'local' }], activeSessionId: 's-local' } as never)
    useSettingsStore.setState((st) => ({ settings: { ...st.settings, artifactsOpenTarget: undefined } }))
  })

  it("Open artifacts shows the session's pane, which says so, and raises no dialog", async () => {
    const alerted = vi.fn()
    vi.stubGlobal('alert', alerted)
    ;(window as any).electronAPI = { accountWeb: { openArtifacts: vi.fn().mockResolvedValue({ ok: false, error: SENTENCE }) } }
    openArtifactsPerSetting('profile-1', 's-local')
    await new Promise((r) => setTimeout(r, 0))
    expect(openAccountPane).toHaveBeenCalledWith('s-local', 'profile-1')
    expect(alerted).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("a sign-in from a session's menu shows the pane only for that answer", () => {
    showClosedSignIn({ ok: false, error: SENTENCE }, 's-local', { profileId: 'profile-1' })
    expect(openAccountPane).toHaveBeenCalledWith('s-local', 'profile-1')
    openAccountPane.mockClear()
    showClosedSignIn({ ok: false, error: 'another reason' }, 's-local', { profileId: 'profile-1' })
    showClosedSignIn({ ok: true }, 's-local', { profileId: 'profile-1' })
    expect(openAccountPane).not.toHaveBeenCalled()
  })
})
