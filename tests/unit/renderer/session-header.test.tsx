// @vitest-environment jsdom
/**
 * SessionHeader — the single consolidated bar below the tabs. Covers the
 * work-name display (customName || label) and the orientation info folded in
 * from the former RepoBreadcrumb strip: working directory + GitHub repo
 * slug/connection. (Replaces the deleted repo-breadcrumb tests.)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
// The Configure dialog's form reads GitHub through IPC; the dialog itself is what is tested here.
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))

const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useAccountAuthStore, _resetAccountAuthForTest } from '../../../src/renderer/stores/accountAuthStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useHostAccountsStore, resetHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { APP_NAME } from '../../../src/shared/app-name'
import '../../helpers/window-providers'

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'web', workingDirectory: '/home/me/projects/web', model: 'sonnet',
    color: '#ff0000', status: 'idle', createdAt: 0, sessionType: 'local', configId: 'cfg-1', ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  _resetAccountAuthForTest()
  resetHostAccountsStore()
  // The auth pills' effect calls this on mount; resolve it so it never errors.
  ;(globalThis as any).window.electronAPI = {
    accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
  }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})
const render = (s: Session) => act(() => { root.render(<SessionHeader session={s} />) })

describe('SessionHeader', () => {
  it('shows the config label when no custom name', () => {
    render(makeSession())
    expect(container.textContent).toContain('web')
  })

  it('shows customName over label when set', () => {
    render(makeSession({ customName: 'IM-8315 keychain' }))
    expect(container.textContent).toContain('IM-8315 keychain')
  })

  it('renders the working directory path (folded in from RepoBreadcrumb)', () => {
    render(makeSession())
    expect(container.textContent).toContain('/home/me/projects/web')
  })

  it('renders repo slug + connected state when GitHub integration is enabled', () => {
    render(makeSession({ githubIntegration: { enabled: true, repoSlug: 'octocat/web', autoDetected: true } as any }))
    // The repo slug is on HOVER now (title), not inline; the pill reads "GitHub".
    const gh = container.querySelector('[data-testid="session-pill-github"]')
    expect(gh).not.toBeNull()
    expect(gh?.getAttribute('title')).toContain('octocat/web')
    expect(container.textContent).toContain('GitHub')
    expect(container.textContent).not.toContain('octocat/web') // not inline
    expect(gh?.querySelector('svg')).toBeNull() // dot + word only — no octocat logo (owner, 2026-08-24)
  })

  it('renders no repo slug when there is no GitHub integration', () => {
    render(makeSession({ githubIntegration: undefined }))
    expect(container.textContent).not.toContain('octocat')
  })

  it('shows the Claude Code + claude.ai pills with this account status for a local Claude session', () => {
    useAccountAuthStore.setState({ byProfile: { 'profile-x': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-x', provider: 'claude', sessionType: 'local' }))
    // The good state is a green dot + label, NO word (matches the title-bar pills:
    // a word only when action is needed).
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-account"]')).not.toBeNull()
    expect(container.textContent).toContain('Claude Code')
    expect(container.textContent).toContain('claude.ai')
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
  })

  it('shows an expired claude.ai and signed-out Claude Code', () => {
    useAccountAuthStore.setState({ byProfile: { 'profile-y': { cliAuthed: false, web: 'expired', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-y', provider: 'claude', sessionType: 'local' }))
    expect(container.textContent).toContain('signed out')
    expect(container.textContent).toContain('expired')
  })

  it('shows grey dots (not "signed out") before the first status read completes', async () => {
    // First render precedes the fetch effect; then the fetch is in flight. Neither
    // state may be painted as a definite "signed out"/"not connected".
    let resolveStatus: (v: unknown) => void = () => {}
    ;(window.electronAPI.accountWeb.status as any).mockImplementation(() => new Promise((r) => { resolveStatus = r }))
    render(makeSession({ profileId: 'profile-p', provider: 'claude', sessionType: 'local' }))
    expect(container.textContent).toContain('Claude Code')
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
    // Lane V3 (the approved mockup v8's Loading): each part's dot is grey
    // until the first read, with no word (it said "…" before).
    const s = (id: string) => container.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-s')
    expect(s('session-pill-claudeai')).toBe('wait')
    expect(s('session-pill-claudecode')).toBe('wait')
    expect(container.querySelector('[data-testid="session-pill-claudecode"] .cap-word[data-on]')).toBeNull()
    // Once the read lands, the good state shows the dot + label, no word.
    await act(async () => { resolveStatus({ ok: true, cli: { authenticated: true }, web: { status: 'active' } }) })
    expect(s('session-pill-claudeai')).toBe('ok')
    expect(s('session-pill-claudecode')).toBe('ok')
    expect(container.querySelector('[data-testid="session-pill-claudecode"] .cap-word[data-on]')).toBeNull()
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
  })

  it('shows "unknown" (not "signed out") when the first status read fails', async () => {
    ;(window.electronAPI.accountWeb.status as any).mockImplementation(async () => ({ ok: false, error: 'probe crashed' }))
    await act(async () => { root.render(<SessionHeader session={makeSession({ profileId: 'profile-q', provider: 'claude', sessionType: 'local' })} />) })
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
    expect(container.textContent).toContain('unknown')
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')?.getAttribute('title')).toContain('probe crashed')
  })

  it('surfaces a failed refresh in the tooltip even after a prior successful read (stale status is not silent)', async () => {
    // A prior success is on record; the mount's refresh then FAILS. The pills
    // keep the last-known text/colour, but the error must appear in the tooltip
    // so the stale status is not invisible.
    useAccountAuthStore.setState({ byProfile: { 'profile-e': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 5 } } })
    ;(window.electronAPI.accountWeb.status as any).mockImplementation(async () => ({ ok: false, error: 'probe crashed' }))
    await act(async () => { root.render(<SessionHeader session={makeSession({ profileId: 'profile-e', provider: 'claude', sessionType: 'local' })} />) })
    // last-known GOOD status still shown (dot, no problem word)...
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
    // ...and the error is in the tooltip.
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')?.getAttribute('title')).toContain('probe crashed')
  })

  it('the account pill prefers the LIVE captured account over a diverged profile label', () => {
    // WINDOWS_1 staging VM, 2026-08-30: a profile whose stored label disagrees
    // with what is actually signed in inside its dir must not win the pill —
    // the pill names what the session RUNS AS.
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-x', name: 'Work', accountEmail: 'label@fake.dev' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-x': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-x', provider: 'claude', sessionType: 'local', accountEmail: 'real@x.com' }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    expect(acct?.getAttribute('title')).toContain('real@x.com')
    expect(acct?.getAttribute('title')).not.toContain('label@fake.dev')
    // The profile's friendly name must not relabel a diverged account.
    expect(acct?.textContent).not.toContain('Work')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('the account pill shows the session account name (resolved from the profile)', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-x', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-x': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-x', provider: 'claude', sessionType: 'local' }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    expect(acct?.textContent).toContain('Work')
    expect(acct?.getAttribute('title')).toContain('me@work.co')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('an SSH session still shows the GitHub pill (on hover) but not the Claude pills', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, githubIntegration: { enabled: true, repoSlug: 'octocat/web', autoDetected: true } as any }))
    expect(container.querySelector('[data-testid="session-pill-github"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).toBeNull()
    // No remote account known (no live tick, no setup sentinel) — no account pill.
    expect(container.querySelector('[data-testid="session-pill-account"]')).toBeNull()
  })

  // Phase 3 (harmonise-remote): the SSH header carries the ACCOUNT pill once a
  // remote account is known — live accountEmail (tunnel /status) preferred,
  // setup-sentinel sshRemoteAccount as fallback. Signed-in state is FOLDED into
  // the pill (it exists iff the remote reports an account): no Claude Code /
  // claude.ai pills, and the old mauve remote-account pill is retired.
  it('SSH: shows the account pill from the setup-sentinel fallback (sshRemoteAccount)', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, sshRemoteAccount: 'remote@x.com' }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    expect(acct?.getAttribute('title')).toContain('remote@x.com')
    expect(container.querySelector('[data-testid="ssh-remote-account-pill"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).toBeNull()
  })

  it('SSH: the live tunnel accountEmail wins over the setup-sentinel snapshot', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, accountEmail: 'live@x.com', sshRemoteAccount: 'stale@x.com' }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    expect(acct?.getAttribute('title')).toContain('live@x.com')
    expect(acct?.getAttribute('title')).not.toContain('stale@x.com')
  })

  it('does NOT show the auth pills when the KNOWN remote account matches no local profile — even with a launch profileId (no fabricated mapping)', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-z', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-z': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-z', provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, accountEmail: 'stranger@nowhere.dev' }))
    // The account pill names the remote's own identity; profile-z's auth pills
    // (a DIFFERENT account) must not attach to it.
    expect(container.querySelector('[data-testid="session-pill-account"]')?.getAttribute('title')).toContain('stranger@nowhere.dev')
    expect(container.textContent).not.toContain('Claude Code')
    expect(container.textContent).not.toContain('claude.ai')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('first connect (no remote identity yet): the launch profile stands in with a provisional title, then the reported email takes over', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-z', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-z': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'profile-z', provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    // Locally-sourced stand-in: captioned as the LAUNCH account, never asserted
    // as the remote's sign-in (that claim waits for the remote to report).
    expect(acct?.getAttribute('title')).toContain('me@work.co')
    expect(acct?.getAttribute('title')).toContain('Launch account')
    expect(acct?.getAttribute('title')).not.toContain('signed in on the remote host')
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).not.toBeNull()
    useAccountProfilesStore.setState({ profiles: [] })
  })

  // Bug (owner, 2026-08-31): a STANDARD SSH session showed nothing at the top —
  // no account pill, no claude.ai / Claude Code pills — while its Artifacts
  // button worked. Root cause: the header gated the whole pill set on a
  // displayed remote email, but the mapped profile (sshMappedProfileId, the same
  // signal the Artifacts button uses) had resolved via the launch-profileId
  // fallback and its accountEmail had not populated yet. The header must render
  // from the mapped profile, using its NAME until the remote reports.
  it('SSH mapped via the launch profile with NO email yet: still renders the pill set, labelled by the profile name', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-ssh', name: 'Work' } as any] }) // no accountEmail yet
    useAccountAuthStore.setState({ byProfile: { 'profile-ssh': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, profileId: 'profile-ssh' }))
    const acct = container.querySelector('[data-testid="session-pill-account"]')
    expect(acct).not.toBeNull()
    expect(acct?.textContent).toContain('Work')
    expect(acct?.getAttribute('title')).toContain('Launch account')
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).not.toBeNull()
    useAccountProfilesStore.setState({ profiles: [] })
  })

  // harmonise-remote (owner UX, 2026-08-31): when an SSH session's signed-in
  // remote account maps to a LOCAL account profile, the claude.ai / Claude Code
  // pills apply too — those checks are local-profile-scoped and act on the
  // account identity, which is the same identity on THIS machine. The account
  // pill keeps its remote name/title; the two auth pills read the mapped profile.
  it('SSH mapped to a local profile: renders claude.ai + Claude Code pills driven by that profile', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-ssh', name: 'Work', accountEmail: 'remote@x.com' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-ssh': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, accountEmail: 'remote@x.com' }))
    expect(container.querySelector('[data-testid="session-pill-account"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).not.toBeNull()
    // The account pill keeps its remote identity/title...
    expect(container.querySelector('[data-testid="session-pill-account"]')?.getAttribute('title')).toContain('remote@x.com')
    // ...and the mapped profile's good auth state shows no problem words.
    expect(container.textContent).not.toContain('signed out')
    expect(container.textContent).not.toContain('not connected')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  // 2.1.3-beta.42 (PARI42 PR 5, D7): claude.ai is this computer's web session of the mapped profile; Claude Code's part is the
  // machine's last read (cliSignInOf), never this computer's: header-cli-sign-in.test.tsx holds the whole matrix.
  it('SSH mapped to a local profile: claude.ai reflects that profile\'s status (expired); Claude Code is the machine\'s read', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-ssh', name: 'Work', accountEmail: 'remote@x.com' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-ssh': { cliAuthed: false, web: 'expired', loading: false, fetchedAt: 1 } } })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, accountEmail: 'remote@x.com' }))
    expect(container.querySelector('[data-testid="session-pill-claudeai"] .cap-word[data-on]')?.textContent).toBe('expired')
    // This computer's signed-out state is no answer for a session on another machine: that machine is not read yet, so no word.
    expect(container.querySelector('[data-testid="session-pill-claudecode"] .cap-word[data-on]')).toBeNull()
    expect(container.textContent).not.toContain('signed out')
    // The machine's read says signed out: the word is its own.
    const did = 'a'.repeat(32)
    act(() => {
      useHostAccountsStore.setState({
        machines: [{ did, target: 'u@h:22', label: 'Box', name: 'Box' } as any], loaded: true,
        byProvider: { claude: { [did]: { did, readAt: 1, ok: true, own: { identity: 'remote@x.com', plan: null, tier: null, expiresAt: null, credentials: false }, others: [], accounts: [] } as any } },
      })
    })
    expect(container.querySelector('[data-testid="session-pill-claudecode"] .cap-word[data-on]')?.textContent).toBe('signed out')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('SSH with NO matching local profile: account pill ONLY (no claude.ai / Claude Code)', () => {
    // A profile exists, but its email does not match the remote account — so
    // there is no local auth to show and the pill stands alone.
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-other', name: 'Other', accountEmail: 'someoneelse@x.com' } as any] })
    useAccountAuthStore.setState({ byProfile: { 'profile-other': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any, accountEmail: 'remote@x.com' }))
    expect(container.querySelector('[data-testid="session-pill-account"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).toBeNull()
    useAccountProfilesStore.setState({ profiles: [] })
  })

  // One SSH connection pill (owner UX, 2026-08-31): kind + address in a single
  // HeaderPill, replacing the old mauve "SSH: user@host" text and the separate
  // persistent / not-persistent pills. `ssh-connection-pill` is present in BOTH
  // states; the persistent variant ALSO keeps `ssh-persistent-pill`.
  // 2.1.3-beta.33 (lane V3; the approved mockup v8): it is the SSH group now,
  // [SSH | machine]: the machine by its name (its host until the machines are
  // read), the address on the machine's hover; persistent is the green link
  // mark, and the group's name says it to a reader.
  const machine = () => container.querySelector('[data-testid="ssh-machine"]') as HTMLElement | null
  it('SSH standard session: one "SSH" connection pill showing the address (no persistent/not-persistent chrome)', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: '192.168.1.5', port: 22, username: 'ops', remotePath: '~' } as any }))
    const pill = container.querySelector('[data-testid="ssh-connection-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.textContent).toContain('SSH')
    expect(machine()?.textContent).toBe('192.168.1.5')
    expect(machine()?.getAttribute('title')).toContain('ops@192.168.1.5')
    expect(pill?.getAttribute('aria-label')).toBe('SSH')
    expect(pill?.querySelector('[data-conn]')?.getAttribute('data-conn')).toBe('ssh')
    // The old text span + both persistence pills are gone.
    expect(container.textContent).not.toContain('SSH: ')
    expect(container.textContent).not.toContain('not persistent')
    expect(container.querySelector('[data-testid="ssh-nonpersistent-pill"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-pill"]')).toBeNull()
  })

  it('SSH persistent session: the group is SSH-Persistent (its green link mark) and still answers to both testIds', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '~' } as any }))
    const pill = container.querySelector('[data-testid="ssh-connection-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.getAttribute('aria-label')).toBe('SSH-Persistent')
    expect(pill?.querySelector('[data-conn]')?.getAttribute('data-conn')).toBe('pssh')
    expect(machine()?.textContent).toBe('box')
    expect(machine()?.getAttribute('title')).toContain('u@box')
    // Existing hook preserved for the persistent variant.
    expect(container.querySelector('[data-testid="ssh-persistent-pill"]')).not.toBeNull()
  })

  // Container transport in the header (phase 6): the connection pill's KIND
  // becomes the container mark — it no longer sits beside an "SSH" pill saying
  // the same thing twice. The address stays, the legacy testid stays.
  it('SSH: a container session shows the container pill (naming it on hover) and KEEPS the address', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: 'ccc-test' } as any }))
    const pill = container.querySelector('[data-testid="ssh-connection-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.getAttribute('title')).toContain('Container session over SSH')
    expect(pill?.getAttribute('title')).toContain('ccc-test')
    // The machine still reads inline — this group is the SSH session's only
    // guarantee of a visible host in the top bar — the address on its hover.
    expect(machine()?.textContent).toBe('h')
    expect(machine()?.getAttribute('title')).toContain('u@h')
    expect(pill?.querySelector('[data-conn]')?.getAttribute('data-conn')).toBe('box')
    // Logo only: neither SSH word, and never the engine's brand name.
    expect(pill?.textContent).not.toContain('SSH-Persistent')
    expect(pill?.textContent?.toLowerCase()).not.toContain('docker')
    expect(pill?.getAttribute('title')?.toLowerCase()).not.toContain('docker')
    // The legacy hook still resolves (it now rides the connection pill).
    expect(container.querySelector('[data-testid="ssh-docker-pill"]')).not.toBeNull()
  })

  it('SSH: the container kind OUTRANKS persistence — one pill, not two', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: 'ccc-test' } as any }))
    expect(container.querySelector('[data-testid="ssh-docker-pill"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-pill"]')).toBeNull()
    expect(container.querySelectorAll('[data-testid="ssh-connection-pill"]').length).toBe(1)
  })

  it('SSH: a structured container runtime is recognised too, not just the legacy hint', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', runtime: { type: 'container', container: 'rocky-dev', engine: 'podman' } } as any }))
    expect(container.querySelector('[data-testid="ssh-connection-pill"]')?.getAttribute('title')).toContain('rocky-dev')
  })

  it('SSH: no container pill when the session is not a container', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as any }))
    expect(container.querySelector('[data-testid="ssh-docker-pill"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-connection-pill"]')?.textContent).toContain('SSH')
  })

  // Phase 6, item 2: a STANDARD SSH session with NEITHER a reported remote
  // account NOR a mapped local profile renders no account pill at all — the
  // account cluster is correctly empty. The connection pill must still show, or
  // the top bar goes blank for exactly the session that most needs to say where
  // it is. (Verified pre-existing behaviour; pinned here so it cannot regress
  // the way the account cluster once did.)
  it('SSH standard, no reported email and no mapped profile: the connection pill still shows the host', () => {
    useAccountProfilesStore.setState({ profiles: [] })
    render(makeSession({
      provider: 'claude', sessionType: 'ssh',
      accountEmail: undefined, sshRemoteAccount: undefined, profileId: undefined,
      sshConfig: { host: '10.0.0.9', port: 22, username: 'pi', remotePath: '~' } as any,
    }))
    // The account cluster is empty...
    expect(container.querySelector('[data-testid="session-pill-account"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).toBeNull()
    // ...and the connection pill is still there, naming the host.
    const pill = container.querySelector('[data-testid="ssh-connection-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.textContent).toContain('SSH')
    expect(machine()?.textContent).toBe('10.0.0.9')
    expect(machine()?.getAttribute('title')).toContain('pi@10.0.0.9')
  })

  it('SSH standard with a launch profileId that matches NO profile: connection pill still shows', () => {
    // The one remaining "neither" path: a stale launch profile id that resolves
    // to nothing, so sshMappedProfileId returns undefined as well.
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-other', name: 'Other', accountEmail: 'x@y.z' } as any] })
    render(makeSession({
      provider: 'claude', sessionType: 'ssh', profileId: 'profile-gone',
      sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '~' } as any,
    }))
    expect(container.querySelector('[data-testid="session-pill-account"]')).toBeNull()
    expect(machine()?.getAttribute('title')).toContain('u@box')
    useAccountProfilesStore.setState({ profiles: [] })
  })
})

describe('the order of the groups in every tab (2.1.3-beta.37, UXS1)', () => {
  // The owner, 2026-12-12, quoted: "inside a session lets always have the aicc
  // statues followed by harness folowed by connection followed by fithub)
  // obvosly for local thats same order minus the connection. We could keep a
  // local pill as well now for consistency especially since they are held by
  // helper." So: [AICC], the harness group, the connection group (SSH's, or
  // Local on this computer), then [GitHub]. Ask Conductor's is unchanged.
  // Mutation to prove these can fail: the old order (the connection first).
  const groups = () => Array.from(container.querySelectorAll('[data-testid="session-header-groups"] > .cap, [data-testid="session-header-groups"] > .contents > .cap')) as HTMLElement[]
  const names = () => groups().map((g) => g.getAttribute('aria-label'))
  const sshCfg = { host: 'box', port: 22, username: 'u', remotePath: '~' } as any
  const armed = { status: 'monitoring', waitUntil: null, gaveUp: false } as Session['watchdog']
  beforeEach(() => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
  })
  afterEach(() => { useAccountProfilesStore.setState({ profiles: [] }) })

  it('a local Claude Code tab: AICC, Claude, Local, GitHub', () => {
    render(makeSession({ profileId: 'p1', provider: 'claude', watchdog: armed }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'Local', 'GitHub'])
  })

  it('an SSH tab, plain: AICC, Claude, SSH, GitHub; no Local group', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg, accountEmail: 'me@work.co', watchdog: armed }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'SSH', 'GitHub'])
    expect(container.querySelector('[data-testid="local-connection-pill"]')).toBeNull()
  })

  it('an SSH tab, Persistent: AICC, Claude, SSH-Persistent, GitHub', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: sshCfg, accountEmail: 'me@work.co' }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'SSH-Persistent', 'GitHub'])
    expect(container.querySelector('[data-testid="ssh-persistent-pill"]')).not.toBeNull()
  })

  it('an SSH tab in a container: AICC, Claude, Container over SSH, GitHub', () => {
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: { ...sshCfg, dockerContainer: 'dev' }, accountEmail: 'me@work.co' }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'Container over SSH', 'GitHub'])
    expect(container.querySelector('[data-testid="ssh-docker-pill"]')).not.toBeNull()
  })

  it('an SSH tab whose account is still loading: the loading groups, then SSH, then GitHub', () => {
    useAccountProfilesStore.setState({ profiles: [] })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg, accountEmail: undefined, profileId: undefined }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'SSH', 'GitHub'])
  })

  it('Ask Conductor: unchanged, the app\'s group alone, no connection group', () => {
    ;(globalThis as any).__APP_VERSION__ = '0.0.0-test'
    render(makeSession({ id: 'ask', kind: 'ask', label: 'Ask Conductor', configId: undefined, profileId: 'p1', provider: 'claude' }))
    expect(names()).toEqual([APP_NAME])
    expect(container.querySelector('[data-testid="local-connection-pill"]')).toBeNull()
  })
})

describe('the Local group (2.1.3-beta.37, UXS1)', () => {
  // A local tab's connection group, built of the same parts as SSH's: its
  // logo (this computer's mark and Local), and one part, This computer, with
  // its state dot (its tab's link, as the SSH machine's). Kept by the session
  // helper on this computer (main's word on pty:heldLink, utils/heldLink.ts):
  // Local-Persistent, the kept logo (green, the link mark), the reason on its
  // hover, as SSH-Persistent is drawn.
  // Mutations to prove these can fail: no Local group; kept never read; the
  // part's dot not following the link.
  const pill = () => container.querySelector('[data-testid="local-connection-pill"]') as HTMLElement | null
  const kind = () => container.querySelector('[data-testid="local-connection-kind"]') as HTMLElement | null
  const machine = () => container.querySelector('[data-testid="local-machine"]') as HTMLElement | null
  let held: typeof import('../../../src/renderer/utils/heldLink')
  let links: typeof import('../../../src/renderer/stores/tabLinkStore')
  beforeEach(async () => {
    held = await import('../../../src/renderer/utils/heldLink')
    links = await import('../../../src/renderer/stores/tabLinkStore')
    held._resetHeldLinksForTest()
  })
  afterEach(() => {
    held._resetHeldLinksForTest()
    act(() => { links.useTabLinkStore.getState().set('s1', null) })
  })

  it('not kept: Local, this computer\'s mark, one part This computer with a green dot; no link mark', () => {
    render(makeSession())
    expect(pill()?.getAttribute('aria-label')).toBe('Local')
    expect(pill()?.getAttribute('title')).toBe('Local session on this computer; an app update or a crash ends it.')
    expect(kind()?.getAttribute('data-conn')).toBe('local')
    expect(kind()?.textContent).toBe('Local')
    expect(kind()?.querySelectorAll('svg')).toHaveLength(1)
    expect(machine()?.querySelector('.cap-name')?.textContent).toBe('This computer')
    expect(machine()?.getAttribute('data-s')).toBe('ok')
    expect(machine()?.getAttribute('title')).toBe('This computer')
  })

  it('kept by the session helper: Local-Persistent, the kept logo with the link mark, the reason on its hover; let go: Local again', () => {
    render(makeSession())
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'up', terminal: 1 }) })
    expect(pill()?.getAttribute('aria-label')).toBe('Local-Persistent')
    expect(pill()?.getAttribute('title')).toBe('Local-Persistent: held by the session helper on this computer; a dropped link waits for Reconnect, and a quit ends it.')
    expect(kind()?.getAttribute('data-conn')).toBe('plocal')
    expect(kind()?.textContent).toBe('Local')
    expect(kind()?.querySelectorAll('svg')).toHaveLength(2)
    expect(machine()?.getAttribute('data-s')).toBe('ok')
    // Its link off: still kept (its holder runs on), the part's dot red.
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'off', terminal: 1 }) })
    expect(pill()?.getAttribute('aria-label')).toBe('Local-Persistent')
    expect(machine()?.getAttribute('data-s')).toBe('down')
    // Over: no holder any more.
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'none', terminal: 1 }) })
    expect(pill()?.getAttribute('aria-label')).toBe('Local')
    expect(kind()?.getAttribute('data-conn')).toBe('local')
  })

  it('the kept hover claims only what holds for every kept tab: a dropped link waits for Reconnect and a quit ends it, with no survival claim', () => {
    // SessionHelperManager.shutdown() ends every terminal through the helper at a
    // normal quit (review finding, round 1), and an agent session is ended at a
    // crash (session-helper/manager.ts), so the kept hover may not say it
    // outlives a crash or an update (recheck finding).
    render(makeSession())
    const plain = pill()?.getAttribute('title') ?? ''
    expect(plain).toMatch(/app update or a crash ends it/)
    expect(plain, 'the plain hover must not claim a quit as the difference').not.toMatch(/quit/i)
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'up', terminal: 1 }) })
    const kept = pill()?.getAttribute('title') ?? ''
    expect(kept).toMatch(/a dropped link waits for Reconnect/)
    expect(kept).toMatch(/a quit ends it\.$/)
    expect(kept, 'the kept hover must make no survival claim').not.toMatch(/outlives|survives?|outlast/i)
  })

  it('another tab kept does not make this one kept', () => {
    render(makeSession())
    act(() => { held.heldLinkWord({ sessionId: 's2', link: 'up', terminal: 1 }) })
    expect(pill()?.getAttribute('aria-label')).toBe('Local')
  })

  it('the part\'s dot is its tab\'s link: grey while it re-attaches or restarts, red when it is off', () => {
    render(makeSession())
    const s = () => machine()?.getAttribute('data-s')
    act(() => { links.useTabLinkStore.getState().set('s1', 'attaching') })
    expect(s()).toBe('wait')
    act(() => { links.useTabLinkStore.getState().set('s1', 'restarting') })
    expect(s()).toBe('wait')
    act(() => { links.useTabLinkStore.getState().set('s1', 'off') })
    expect(s()).toBe('down')
    act(() => { links.useTabLinkStore.getState().set('s1', null) })
    expect(s()).toBe('ok')
  })

  // 2.1.3-beta.42 (lane REACH41, PR 1): the same for a tab on this computer.
  it('a start that started nothing: the part\'s dot is a ring for a refusal, red for one that did not reach, and green again at the next start', () => {
    render(makeSession())
    const s = () => machine()?.getAttribute('data-s')
    act(() => { links.useTabLinkStore.getState().noteNothing('s1', 'refused') })
    expect(s()).toBe('off')
    act(() => { links.noteStartIssued('s1', 1) })
    expect(s()).toBe('ok')
    act(() => { links.useTabLinkStore.getState().noteNothing('s1', 'unreached') })
    expect(s()).toBe('down')
    act(() => { links.noteStartIssued('s1', 2) })
    expect(s()).toBe('ok')
  })

  // 2.1.3-beta.45, the approved setup drawing ("In each session's header"): the name the setup asks for is what the
  // header shows, as a session on a machine shows that machine's name.
  it('this computer\'s name, when it has one, is the part\'s word, and the hover says which computer that is', async () => {
    const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
    const was = useSettingsStore.getState().settings
    try {
      act(() => { useSettingsStore.setState({ settings: { ...was, localMachineName: 'Desk' } }) })
      render(makeSession())
      expect(machine()?.getAttribute('title')).toBe('This computer, Desk')
      expect(machine()?.querySelector('.cap-name')?.textContent).toBe('Desk')
      // A name of spaces alone is no name.
      act(() => { useSettingsStore.setState({ settings: { ...was, localMachineName: '   ' } }) })
      expect(machine()?.querySelector('.cap-name')?.textContent).toBe('This computer')
      expect(machine()?.getAttribute('title')).toBe('This computer')
    } finally {
      act(() => { useSettingsStore.setState({ settings: was }) })
    }
  })

  it('a Terminal only tab shows it too, and is Local-Persistent when the session helper holds it', () => {
    render(makeSession({ shellOnly: true }))
    expect(pill()?.getAttribute('aria-label')).toBe('Local')
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'up', terminal: 1 }) })
    expect(pill()?.getAttribute('aria-label')).toBe('Local-Persistent')
  })

  it('the Feature Guide describes what is drawn: the logo reads Local, turns green with a link mark when kept, and Local-Persistent is on the hover', () => {
    render(makeSession())
    act(() => { held.heldLinkWord({ sessionId: 's1', link: 'up', terminal: 1 }) })
    // Drawn: the word Local (not Local-Persistent) with a second mark; the long word is the group's name and its hover.
    expect(kind()?.textContent).toBe('Local')
    expect(pill()?.getAttribute('aria-label')).toBe('Local-Persistent')
    const body = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'sessions')!.body
    expect(body, 'it must not say the group reads Local-Persistent: that word is on its hover').not.toMatch(/which reads Local-Persistent/)
    expect(body).toMatch(/Local, with This computer, which turns green with a link mark/)
    expect(body).toMatch(/Local-Persistent on its hover/)
  })

  it('the cap logo of each Local kind has its own colour in styles.css', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(css).toMatch(/\.cap-logo\[data-conn="local"\] \{ --h: [^}]+\}/)
    expect(css).toMatch(/\.cap-logo\[data-conn="plocal"\] \{ --h: var\(--color-green\); \}/)
  })
})

describe('the slim Ask header (#465)', () => {
  // AskHeaderLead renders the running app version; vitest has no vite define.
  beforeEach(() => { (globalThis as any).__APP_VERSION__ = '0.0.0-test' })

  const askSession = (over: Partial<Session> = {}) =>
    makeSession({ id: 'ask', kind: 'ask', label: 'Ask Conductor', configId: undefined, ...over })

  it('keeps ONLY the account pill: no claude.ai / Claude Code / GitHub pills', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-a', name: 'Work', accountEmail: 'me@work.co' } as any] })
    render(askSession({ profileId: 'profile-a', provider: 'claude', sessionType: 'local' }))
    expect(container.querySelector('[data-testid="session-pill-account"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudecode"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-claudeai"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-pill-github"]')).toBeNull()
    expect(container.textContent).not.toContain('claude.ai')
    expect(container.textContent).not.toContain('Claude Code')
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('skips the auth-status fetch entirely (no pills to feed)', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-a', name: 'Work', accountEmail: 'me@work.co' } as any] })
    render(askSession({ profileId: 'profile-a', provider: 'claude', sessionType: 'local' }))
    expect(window.electronAPI.accountWeb.status).not.toHaveBeenCalled()
    useAccountProfilesStore.setState({ profiles: [] })
  })

  it('still wears the Ask band with its history affordance', () => {
    render(askSession())
    expect(container.querySelector('[data-ux-id="ask-band"]')).not.toBeNull()
    expect(container.querySelector('[data-ux-id="ask-band-history"]')).not.toBeNull()
  })

  // 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2, .ac-head-past).
  it('Past discussions is the 18 px neutral pill, not a brand-tinted button', () => {
    render(askSession())
    const pill = container.querySelector('[data-ux-id="ask-band-history"]') as HTMLButtonElement
    expect(pill.textContent).toBe('Past discussions')
    expect(pill.getAttribute('type')).toBe('button')
    const cls = pill.className.split(/\s+/)
    for (const c of ['h-[18px]', 'rounded-full', 'text-[10px]', 'leading-[18px]', 'font-semibold', 'gap-[5px]', 'pl-[7px]', 'pr-2', 'border-0',
      'text-[var(--text-secondary)]', 'bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]',
      'hover:text-[var(--text-primary)]', 'hover:bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)]']) {
      expect(cls, c).toContain(c)
    }
    expect(pill.style.boxShadow).toBe('inset 0 0 0 1px var(--border-strong)')
    // No brand colour anywhere on it, inline or by class.
    expect(pill.getAttribute('style') ?? '').not.toContain('--brand')
    expect(pill.className).not.toContain('--brand')
    const svg = pill.querySelector('svg')!
    expect([svg.getAttribute('width'), svg.getAttribute('height'), svg.getAttribute('stroke-width')]).toEqual(['10', '10', '2'])
  })

  it('carries no sentence under the title (the approved header drops it)', () => {
    render(askSession())
    const band = container.querySelector('[data-ux-id="ask-band"]')!
    expect(band.textContent).not.toMatch(/Knows this app|Not your code|features, settings, known issues/)
  })
})

// #605: the Watchdog pill sits immediately right of the account pill and
// reports the session's LIVE auto-retry state -- absent when nothing is armed.
describe('the Watchdog pill (#605)', () => {
  const pill = () => container.querySelector('[data-testid="session-pill-watchdog"]')
  // The pill lives in the account-pill set, which only renders for a Claude
  // session with a resolved profile -- mirror the auth-pill tests' setup.
  const claudeSession = (watchdog?: Session['watchdog']) => {
    useAccountAuthStore.setState({ byProfile: { 'profile-w': { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    return makeSession({ profileId: 'profile-w', provider: 'claude', sessionType: 'local', watchdog })
  }

  it('is absent when no watcher is armed for the session', () => {
    render(claudeSession(undefined))
    expect(pill()).toBeNull()
  })

  it('shows no qualifier word when all three checks are on', () => {
    render(claudeSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: true, overload: true, safeguard: true } }))
    expect(pill()).toBeTruthy()
    expect(pill()!.textContent).toContain('Watchdog')
    expect(pill()!.textContent).not.toMatch(/off|partial/)
  })

  it('is its ring when every check is muted (the mockup v8: no word)', () => {
    render(claudeSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: false, overload: false, safeguard: false } }))
    expect(pill()!.getAttribute('data-s')).toBe('off')
    expect(pill()!.textContent).toBe('Watchdog')
    expect(pill()!.getAttribute('title')).toMatch(/still reports a sleeping session/i)
  })

  it('reads "partial" when only some checks are muted', () => {
    render(claudeSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: true, overload: false, safeguard: true } }))
    expect(pill()!.textContent).toMatch(/partial/)
    expect(pill()!.getAttribute('title')).toMatch(/2 of 3/)
  })

  it('treats an armed session with no checks field as all-on (older main build)', () => {
    render(claudeSession({ status: 'monitoring', waitUntil: null, gaveUp: false }))
    expect(pill()!.textContent).not.toMatch(/off|partial/)
  })

  // P3.10 round 1 (S1): only the checks the session's CLI has count. Codex has
  // no safeguard message (main lists it as unavailable), so a Codex session
  // with both of its checks on reads green, as a Claude one with all three does.
  const codexSession = (watchdog?: Session['watchdog']) => makeSession({ provider: 'codex', sessionType: 'local', watchdog })

  it('a Codex session shows its pill (it has no account pill set), green with both of its checks on', () => {
    render(codexSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: true, overload: true, safeguard: false }, unavailable: ['safeguard'] }))
    expect(pill()).toBeTruthy()
    expect(pill()!.textContent).not.toMatch(/off|partial/)
    expect(pill()!.getAttribute('title')).toBe('Watchdog auto-retry is on for this session (rate-limit resume, API overload). Right-click the session to change it.')
  })

  it('a Codex session with one of its two checks on reads partial, 1 of 2; with none, its ring', () => {
    render(codexSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: true, overload: false, safeguard: false }, unavailable: ['safeguard'] }))
    expect(pill()!.textContent).toMatch(/partial/)
    expect(pill()!.getAttribute('title')).toMatch(/1 of 2/)
    render(codexSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: false, overload: false, safeguard: false }, unavailable: ['safeguard'] }))
    expect(pill()!.getAttribute('data-s')).toBe('off')
  })

  it('no pill on a Codex session with no watcher armed, nor on a shell session', () => {
    render(codexSession(undefined))
    expect(pill()).toBeNull()
    render(makeSession({ provider: 'codex', shellOnly: true, watchdog: { status: 'monitoring', waitUntil: null, gaveUp: false } }))
    expect(pill()).toBeNull()
  })

  // P3.10 round 2 (R1): the shell hands the header a session copy refreshed
  // only on structural changes, and `watchdog` is not one; the pill reads the
  // session's live state from the store, so it appears as soon as a watcher
  // arms and follows a check switched off, for a Claude and a Codex session
  // alike, without the header being handed a new copy.
  describe('follows the live watchdog state, not the copy the header was handed (round 2, R1)', () => {
    const on = { status: 'monitoring', waitUntil: null, gaveUp: false }
    const cases = [
      { name: 'a Claude session', make: () => claudeSession(undefined), safeguard: true, unavailable: {} },
      { name: 'a Codex session', make: () => codexSession(undefined), safeguard: false, unavailable: { unavailable: ['safeguard'] as Array<'safeguard'> } },
    ]
    for (const c of cases) {
      it(`${c.name}: arming shows it at once; a check switched off updates it at once`, () => {
        const stale = c.make()
        const unavailable = c.unavailable
        useSessionStore.setState({ sessions: [stale] })
        try {
          render(stale)
          expect(pill()).toBeNull()
          act(() => { useSessionStore.getState().updateSession(stale.id, { watchdog: { ...on, checks: { rateLimit: true, overload: true, safeguard: c.safeguard }, ...unavailable } }) })
          expect(pill()).toBeTruthy()
          expect(pill()!.textContent).not.toMatch(/off|partial/)
          act(() => { useSessionStore.getState().updateSession(stale.id, { watchdog: { ...on, checks: { rateLimit: true, overload: false, safeguard: c.safeguard }, ...unavailable } }) })
          expect(pill()!.textContent).toMatch(/partial/)
          act(() => { useSessionStore.getState().updateSession(stale.id, { watchdog: undefined }) })
          expect(pill()).toBeNull()
        } finally {
          useSessionStore.setState({ sessions: [] })
        }
      })
    }
  })

  it('sits immediately after the account pill', () => {
    render(claudeSession({ status: 'monitoring', waitUntil: null, gaveUp: false, checks: { rateLimit: true, overload: true, safeguard: true } }))
    const account = container.querySelector('[data-testid="session-pill-account"]')
    expect(account?.nextElementSibling).toBe(pill())
  })
})

// 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 24, and the
// owner's direction of 2026-12-09): the header's right side is the title
// bar's joined groups, as the approved "Sidebar and title bar" mockup v8
// draws them (canvas 5b62f2d2c19a90a247b94b0e): [SSH | machine],
// [AICC | account | Watchdog], [Claude | claude.ai | Claude Code],
// [GitHub | GitHub]. Every part keeps its state dot; a part that needs the
// user shows it by its dot and one action, with no sentence.
describe('the joined groups (lane V3, mockup v8)', () => {
  const groups = () => Array.from(container.querySelectorAll('[data-testid="session-header-groups"] > .cap, [data-testid="session-header-groups"] > .contents > .cap')) as HTMLElement[]
  const names = () => groups().map((g) => g.getAttribute('aria-label'))
  const partsOf = (g: HTMLElement) => Array.from(g.children).map((c) => (c.classList.contains('cap-logo') ? 'logo' : (c.querySelector('.cap-name')?.textContent ?? '')))
  const part = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement
  const sshCfg = { host: 'box', port: 22, username: 'u', remotePath: '~' } as any
  const armed = { status: 'monitoring', waitUntil: null, gaveUp: false } as Session['watchdog']
  afterEach(() => { useAccountProfilesStore.setState({ profiles: [] }) })

  it('Claude local: [AICC | account | Watchdog], [Claude | claude.ai | Claude Code], [Local | This computer], [GitHub | GitHub], each a capsule led by its logo', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'p1', provider: 'claude', watchdog: armed }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'Local', 'GitHub'])
    const [aicc, claude, local, github] = groups()
    expect(partsOf(local)).toEqual(['logo', 'This computer'])
    expect(local.querySelector('.cap-logo')?.getAttribute('data-conn')).toBe('local')
    expect(partsOf(aicc)).toEqual(['logo', 'Work', 'Watchdog'])
    expect(aicc.querySelector('.cap-logo')?.getAttribute('data-brand')).toBe('aicc')
    expect(partsOf(claude)).toEqual(['logo', 'claude.ai', 'Claude Code'])
    expect(claude.querySelector('.cap-logo')?.getAttribute('data-harness')).toBe('claude')
    expect(partsOf(github)).toEqual(['logo', 'GitHub'])
    expect(github.querySelector('.cap-logo')?.getAttribute('data-brand')).toBe('github')
    expect(github.querySelector('.cap-logo svg')).not.toBeNull()
    // Every part keeps its dot; all well: green, and not a word.
    for (const id of ['session-pill-claudeai', 'session-pill-claudecode']) {
      expect(part(id).getAttribute('data-s')).toBe('ok')
      expect(part(id).querySelector('.cap-dot')).not.toBeNull()
      expect(part(id).querySelector('.cap-word[data-on]')).toBeNull()
    }
    // The refresh stays, inside Claude Code.
    expect(part('session-pill-claudecode').querySelector('[data-testid="session-pill-refresh"]')).not.toBeNull()
  })

  it('a part that needs the user: its dot and ONE action, no sentence; Sign in signs in, then reads again', async () => {
    const signIn = vi.fn(async () => ({ ok: true }))
    ;(window.electronAPI as any).accountWeb.signIn = signIn
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'none', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    const ai = part('session-pill-claudeai')
    expect(ai.getAttribute('data-s')).toBe('warn')
    expect(ai.hasAttribute('data-tone')).toBe(false)
    expect(ai.querySelector('.cap-word[data-on]')).toBeNull()
    const act1 = ai.querySelectorAll('.cap-act')
    expect(Array.from(act1).map((b) => b.textContent)).toEqual(['Sign in'])
    expect(ai.textContent).toBe('claude.aiSign in')
    const before = (window.electronAPI.accountWeb.status as any).mock.calls.length
    await act(async () => { (act1[0] as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    expect(signIn).toHaveBeenCalledWith('p1')
    expect((window.electronAPI.accountWeb.status as any).mock.calls.length).toBeGreaterThan(before)
  })

  // The review round (NIT 8): a failed Sign in changed nothing and said
  // nothing (it ignored main's { ok: false, error }, and a throw was an
  // unhandled rejection). It says why on the part's hover, then reads again.
  it('a Sign in that fails says why on the part\'s hover, then reads again; a throw says it could not start', async () => {
    const signIn = vi.fn(async () => ({ ok: false, error: 'the browser window was closed' }))
    ;(window.electronAPI as any).accountWeb.signIn = signIn
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'none', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    const before = (window.electronAPI.accountWeb.status as any).mock.calls.length
    await act(async () => { (part('session-pill-claudeai').querySelector('.cap-act') as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    expect(part('session-pill-claudeai').getAttribute('title')).toBe("claude.ai web session for this session's account — could not sign in: the browser window was closed")
    expect(part('session-pill-claudeai').textContent).toBe('claude.aiSign in')
    expect((window.electronAPI.accountWeb.status as any).mock.calls.length).toBeGreaterThan(before)
    // A sign-in that throws: it could not start, said the same way.
    signIn.mockImplementationOnce(async () => { throw new Error('ipc gone') })
    await act(async () => { (part('session-pill-claudeai').querySelector('.cap-act') as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    expect(part('session-pill-claudeai').getAttribute('title')).toContain('could not sign in: the sign-in could not start')
    // A sign-in that works takes the reason away.
    signIn.mockImplementationOnce(async () => ({ ok: true, state: { phase: 'done' } }) as never)
    await act(async () => { (part('session-pill-claudeai').querySelector('.cap-act') as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    expect(part('session-pill-claudeai').getAttribute('title')).toBe("claude.ai web session for this session's account")
  })

  it('expired: tinted, one word, Sign in; Claude Code signed out: its ring and a quiet word', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: false, web: 'expired', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    const ai = part('session-pill-claudeai')
    expect(ai.getAttribute('data-tone')).toBe('warn')
    expect(ai.querySelector('.cap-word[data-on]')?.textContent).toBe('expired')
    expect(ai.querySelector('[data-testid="session-claudeai-sign-in"]')).not.toBeNull()
    const code = part('session-pill-claudecode')
    expect(code.getAttribute('data-s')).toBe('off')
    expect(code.hasAttribute('data-tone')).toBe(false)
    expect(code.getAttribute('data-say')).not.toBeNull()
    expect(code.querySelector('.cap-word[data-on]')?.textContent).toBe('signed out')
    expect(code.querySelector('.cap-act')).toBeNull()
  })

  // 2.1.3-beta.37 (UXS1; the owner, 2026-12-12: "inside a session lets always
  // have the aicc statues followed by harness folowed by connection followed by
  // fithub"): the SSH group follows the harness group, its parts unchanged.
  it('Claude over SSH, mapped: the same groups as local, then [SSH | machine], then GitHub', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'remote@x.com' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg, accountEmail: 'remote@x.com' }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'SSH', 'GitHub'])
    expect(partsOf(groups()[2])).toEqual(['logo', 'box'])
    expect(groups()[2].getAttribute('data-testid')).toBe('ssh-connection-pill')
  })

  it('SSH, unmapped: the app\'s group with its account, SSH, and GitHub; no sign-in parts', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p9', name: 'Other', accountEmail: 'other@work.example' } as any] })
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg, accountEmail: 'remote@x.com' }))
    expect(names()).toEqual([APP_NAME, 'SSH', 'GitHub'])
  })

  it('the machine\'s dot is its tab\'s link: grey while it re-attaches, red when it is off, green when live', async () => {
    const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg }))
    const s = () => part('ssh-machine').getAttribute('data-s')
    expect(s()).toBe('ok')
    act(() => { useTabLinkStore.getState().set('s1', 'attaching') })
    expect(s()).toBe('wait')
    act(() => { useTabLinkStore.getState().set('s1', 'off') })
    expect(s()).toBe('down')
    act(() => { useTabLinkStore.getState().set('s1', null) })
    expect(s()).toBe('ok')
  })

  // 2.1.3-beta.42 (lane REACH41, PR 1): the dot of a tab whose start started nothing is never green.
  it('a start that started nothing: the machine\'s dot is red when it was not reached, a ring for any other refusal, and green again at the next start', async () => {
    const links = await import('../../../src/renderer/stores/tabLinkStore')
    render(makeSession({ provider: 'claude', sessionType: 'ssh', sshConfig: sshCfg }))
    const s = () => part('ssh-machine').getAttribute('data-s')
    expect(s()).toBe('ok')
    act(() => { links.useTabLinkStore.getState().noteNothing('s1', 'unreached') })
    expect(s()).toBe('down')
    act(() => { links.noteStartIssued('s1', 1) })
    expect(s()).toBe('ok')
    act(() => { links.useTabLinkStore.getState().noteNothing('s1', 'refused') })
    expect(s()).toBe('off')
    // Another tab's refusal is not this one's.
    act(() => { links.noteStartIssued('s1', 2) })
    act(() => { links.useTabLinkStore.getState().noteNothing('s2', 'refused') })
    expect(s()).toBe('ok')
    // The link's own word keeps its priority: off is red, a start in flight is grey.
    act(() => { links.useTabLinkStore.getState().noteNothing('s1', 'refused'); links.useTabLinkStore.getState().set('s1', 'off') })
    expect(s()).toBe('down')
    act(() => { links.useTabLinkStore.getState().set('s1', 'attaching') })
    expect(s()).toBe('wait')
    act(() => { links.useTabLinkStore.setState({ links: {}, nothing: {} }) })
  })

  it('a terminal tab: Local, then GitHub; the Ask tab: the app\'s group with its account alone', () => {
    render(makeSession({ shellOnly: true, provider: 'claude' }))
    expect(names()).toEqual(['Local', 'GitHub'])
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    ;(globalThis as any).__APP_VERSION__ = '0.0.0-test'
    render(makeSession({ id: 'ask', kind: 'ask', label: 'Ask Conductor', configId: undefined, profileId: 'p1', provider: 'claude' }))
    expect(names()).toEqual([APP_NAME])
    expect(partsOf(groups()[0])).toEqual(['logo', 'Work'])
  })

  it('GitHub not connected: its ring; a press opens Configure, never a round button over the terminal', async () => {
    render(makeSession())
    const gh = part('session-pill-github')
    expect(gh.tagName).toBe('BUTTON')
    expect(gh.getAttribute('data-s')).toBe('off')
    expect(gh.getAttribute('aria-label')).toBe('Configure GitHub for this session')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => { gh.click() })
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Configure GitHub for this session')
  })

  // The review round (MINOR 2): one header serves every tab, and the
  // dialog's form keeps the session it opened for, so a Configure dialog left
  // open across a tab change (Ctrl+Tab, Ctrl+1 to 9, or its tab closing)
  // would save one session's GitHub settings into another's. GitHubPanel
  // cleared it on a session change; the header's GitHub group is keyed by it.
  it('a Configure dialog left open closes when the tab changes', async () => {
    render(makeSession({ id: 's1' }))
    await act(async () => { part('session-pill-github').click() })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    render(makeSession({ id: 's2', label: 'api' }))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    // Back on the first tab, nothing reopens by itself.
    render(makeSession({ id: 's1' }))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('GitHub found and not connected: "detected" and one action, Configure', async () => {
    render(makeSession({ githubIntegration: { enabled: false, repoSlug: 'octocat/web', autoDetected: true } as any }))
    const gh = part('session-pill-github')
    expect(gh.tagName).toBe('SPAN')
    expect(gh.querySelector('.cap-word[data-on]')?.textContent).toBe('detected')
    const acts = Array.from(gh.querySelectorAll('.cap-act'))
    expect(acts.map((a) => a.textContent)).toEqual(['Configure'])
    await act(async () => { (acts[0] as HTMLButtonElement).click() })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('GitHub connected: green, and a press shows and hides the panel (pressed while it shows)', async () => {
    const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
    const was = useGitHubStore.getState().panelVisible
    try {
      act(() => { useGitHubStore.setState({ panelVisible: false }) })
      render(makeSession({ githubIntegration: { enabled: true, repoSlug: 'octocat/web', autoDetected: true } as any }))
      const gh = part('session-pill-github')
      expect(gh.getAttribute('data-s')).toBe('ok')
      expect(gh.getAttribute('aria-pressed')).toBe('false')
      act(() => { gh.click() })
      expect(useGitHubStore.getState().panelVisible).toBe(true)
      expect(part('session-pill-github').getAttribute('aria-pressed')).toBe('true')
    } finally {
      act(() => { useGitHubStore.setState({ panelVisible: was }) })
    }
  })

  it('the account part opens the one Switch account list at itself where the session can switch', async () => {
    const { useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
    ;(window as any).electronPlatform = 'win32'
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any, { id: 'p2', name: 'Home', accountEmail: 'home@work.example' } as any] })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    const acct = part('session-pill-account')
    expect(acct.tagName).toBe('BUTTON')
    expect(acct.getAttribute('aria-haspopup')).toBe('dialog')
    expect(acct.getAttribute('data-switch-door')).toBe('head-s1')
    // It hovers with the account's address, then what a press does.
    expect(acct.getAttribute('title')).toBe('me@work.co\nSwitch account')
    act(() => { acct.click() })
    expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's1', from: 'head' })
    expect(part('session-pill-account').getAttribute('aria-expanded')).toBe('true')
    act(() => { useSwitchMenuStore.getState().close() })
    // By the keys: an arrow opens it, its first account to take the focus.
    act(() => { part('session-pill-account').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's1', from: 'head', keys: true })
    act(() => { useSwitchMenuStore.getState().close() })
    // What the session read is what is signed in now: it goes before the profile's own address.
    render(makeSession({ profileId: 'p1', provider: 'claude', accountEmail: 'moved@work.co' }))
    expect(part('session-pill-account').getAttribute('title')).toBe('moved@work.co\nSwitch account')
    // With no address known, the hover says what a press does.
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: '' } as any, { id: 'p2', name: 'Home', accountEmail: 'home@work.example' } as any] })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    expect(part('session-pill-account').getAttribute('title')).toBe('Switch account')
    // One account: nothing to switch to, so the part takes no press.
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    expect(part('session-pill-account').tagName).toBe('SPAN')
  })

  it('one fixed height and one row: the header never grows, and the groups never wrap or shrink', () => {
    render(makeSession())
    const header = container.querySelector('[data-testid="session-header"]') as HTMLElement
    expect(header.className.split(' ')).toEqual(expect.arrayContaining(['h-[38px]', 'overflow-hidden', 'shrink-0']))
    expect(header.className).not.toMatch(/\bpy-|\bmin-h-|\bflex-wrap\b/)
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rule = /\.head-groups \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('flex: none')
    expect(rule).not.toContain('wrap')
  })

  // The review round (the window chrome, MINOR 4): the narrowest window the
  // app allows leaves about 860 px for the header. Every part is capped (a
  // group 560 px, a part 280 px, styles.css .cap and .cap-part, as v8's .jg
  // and .jg-part; pinned in cap-motion.test.tsx), and a long name is the box
  // that gives way, so the GitHub group stays on the row.
  it('the narrowest window: a long machine name, expired with Sign in, signed out and GitHub detected: one row, every name in the box that gives way', () => {
    const long = `lab-build-machine-with-a-very-long-name-${'x'.repeat(48)}`
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'remote@x.com' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: false, web: 'expired', loading: false, fetchedAt: 1 } } })
    // Claude Code's part is the machine's read (2.1.3-beta.42, D7): the machine's own sign-in holds no credentials.
    const did = 'b'.repeat(32)
    useHostAccountsStore.setState({
      machines: [{ did, target: `u@${long}:22`, label: long, name: long } as any], loaded: true,
      byProvider: { claude: { [did]: { did, readAt: 1, ok: true, own: { identity: 'remote@x.com', plan: null, tier: null, expiresAt: null, credentials: false }, others: [], accounts: [] } as any } },
    })
    render(makeSession({
      provider: 'claude', sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: { ...sshCfg, host: long }, accountEmail: 'remote@x.com',
      githubIntegration: { enabled: false, repoSlug: 'octocat/web', autoDetected: true } as any,
    }))
    expect(names()).toEqual([APP_NAME, 'Claude', 'SSH-Persistent', 'GitHub'])
    const parts = Array.from(container.querySelectorAll('[data-testid="session-header-groups"] .cap-part')) as HTMLElement[]
    expect(parts.length).toBeGreaterThanOrEqual(5)
    for (const p of parts) {
      expect(p.className).toBe('cap-part')
      expect(p.closest('.cap')).not.toBeNull()
      expect(p.querySelector(':scope > .cap-name')).not.toBeNull()
    }
    expect(part('ssh-machine').querySelector('.cap-name')?.textContent).toBe(long)
    // The words and actions are there, in their parts, after the name.
    expect(part('session-pill-claudeai').querySelector('.cap-word[data-on]')?.textContent).toBe('expired')
    expect(part('session-pill-claudecode').querySelector('.cap-word[data-on]')?.textContent).toBe('signed out')
    expect(part('session-pill-github').querySelector('.cap-act')?.textContent).toBe('Configure')
  })

  it('a change of state eases: the word stays in its part, shut with its last word, then opens again', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'me@work.co' } as any] })
    useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'expired', loading: false, fetchedAt: 1 } } })
    render(makeSession({ profileId: 'p1', provider: 'claude' }))
    const w = () => part('session-pill-claudeai').querySelector('.cap-word') as HTMLElement
    const first = w()
    expect(first.hasAttribute('data-on')).toBe(true)
    act(() => { useAccountAuthStore.setState({ byProfile: { p1: { cliAuthed: true, web: 'active', loading: false, fetchedAt: 2 } } }) })
    expect(w()).toBe(first)
    expect(first.hasAttribute('data-on')).toBe(false)
    expect(first.getAttribute('aria-hidden')).toBe('true')
    expect(first.textContent).toBe('expired')
  })
})
