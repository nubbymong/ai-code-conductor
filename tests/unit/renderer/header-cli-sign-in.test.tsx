// @vitest-environment jsdom
//
// Who is signed in, drawn where the session runs (2.1.3-beta.42, PARI42 PR 5, D7, D16, D38).
//
// The header's Claude Code part, its Codex CLI part and the session menu's Sign in to Claude Code read ONE rule (cliSignInOf):
// a tab on another machine is signed in or out as that MACHINE's last read says, whatever this computer's own state of the
// account is. A tab here keeps this computer's state, and its refresh. On a machine the Claude Code part says so on its hover
// (never "on this computer"), has no refresh (no door reads a machine's accounts from here: the dot is main's last read) and a
// machine that was not read says Not read. A Codex tab on the machine's own sign-in shows a state and a name.
//
// PURE: the real header over fake stores and window.electronAPI, no IPC.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HostAccountSignIn, HostMachineAccounts, HostSignInFacts, HostSignInState } from '../../../src/shared/host-accounts'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { useAccountAuthStore, _resetAccountAuthForTest } = await import('../../../src/renderer/stores/accountAuthStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { claudeCodeMenuState, claudeCliHere } = await import('../../../src/renderer/utils/cliSignIn')
const { cliSignInOf } = await import('../../../src/renderer/utils/accountChip')
const harness = await import('./accounts-snapshot-harness')
import type { Session } from '../../../src/renderer/stores/sessionStore'

composeRendererProviders()

const DID = 'd'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, helperVersion: '0.1.0', kind: 'rocky', os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 } as never
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/proj' } as never
const ACCT = 'acct-00112233445566778899'

const facts = (identity: string | null, credentials = true): HostSignInFacts => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials })
const entry = (profileId: string, state: HostSignInState): HostAccountSignIn => ({ profileId, state, facts: state === 'not-signed-in' ? null : facts('who@x.io'), folder: true })
const readOf = (accounts: HostAccountSignIn[], over: Partial<HostMachineAccounts> = {}): HostMachineAccounts => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts, ...over })
const setMachine = (provider: 'claude' | 'codex', read: HostMachineAccounts | null) => act(() => {
  useHostAccountsStore.setState({
    machines: [ROCKY], loaded: true,
    byProvider: read ? { [provider]: { [DID]: provider === 'codex' ? { ...read, provider: 'codex' } : read } } : {},
  } as never)
})

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'web', workingDirectory: '/home/me/projects/web', model: 'sonnet',
    color: '#ff0000', status: 'idle', createdAt: 0, sessionType: 'ssh', sshConfig: SSH, configId: 'cfg-1', ...over,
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
  ;(globalThis as any).window.electronAPI = {
    accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
  }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useAccountProfilesStore.setState({ profiles: [] })
  useProviderAccountsStore.setState({ snapshot: null })
})
const render = (s: Session) => act(() => { root.render(<SessionHeader session={s} />) })
const part = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const word = (id: string) => part(id)?.querySelector('.cap-word[data-on]')?.textContent ?? null

describe('Claude Code on a machine: the machine\'s last read, never this computer\'s (D7)', () => {
  /** A tab mapped to a local profile ('profile-ssh', the launch profile), whose state HERE is `here`. */
  const mapped = (here: { cliAuthed: boolean; web: 'active' | 'expired' | 'none' }) => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-ssh', name: 'Work', accountEmail: 'remote@x.com' } as never] })
    useAccountAuthStore.setState({ byProfile: { 'profile-ssh': { ...here, loading: false, fetchedAt: 1 } } })
    return makeSession({ provider: 'claude', profileId: 'profile-ssh', accountEmail: 'remote@x.com' })
  }

  it('signed out here and signed in there draws the dot as signed in, with no word', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'signed-in-here')]))
    render(mapped({ cliAuthed: false, web: 'active' }))
    expect(part('session-pill-claudecode')!.getAttribute('data-s')).toBe('ok')
    expect(word('session-pill-claudecode')).toBeNull()
    expect(container.textContent).not.toContain('signed out')
  })

  it('signed in here and signed out there draws the dot as signed out, with its word', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'not-signed-in')]))
    render(mapped({ cliAuthed: true, web: 'active' }))
    expect(part('session-pill-claudecode')!.getAttribute('data-s')).toBe('off')
    expect(word('session-pill-claudecode')).toBe('signed out')
  })

  it('the machine\'s own sign-in kept for the account (machine-own) is signed in', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'machine-own')]))
    render(mapped({ cliAuthed: false, web: 'active' }))
    expect(part('session-pill-claudecode')!.getAttribute('data-s')).toBe('ok')
  })

  it('signed in there as another account says Other account, tinted', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'someone-else')]))
    render(mapped({ cliAuthed: true, web: 'active' }))
    expect(part('session-pill-claudecode')!.getAttribute('data-s')).toBe('warn')
    expect(word('session-pill-claudecode')).toBe('other account')
  })

  it('a machine that was not read yet says nothing until it was, whatever this computer says', () => {
    setMachine('claude', null)
    render(mapped({ cliAuthed: true, web: 'active' }))
    expect(word('session-pill-claudecode')).toBeNull()
    expect(part('session-pill-claudecode')!.getAttribute('data-s')).toBe('wait')
    expect(part('session-pill-claudecode')!.getAttribute('title')).toContain('is not read yet')
  })

  it('a read that did not answer says Not read', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'not-read')], { ok: false, why: 'no answer' }))
    render(mapped({ cliAuthed: false, web: 'active' }))
    expect(word('session-pill-claudecode')).toBe('not read')
  })

  it('claude.ai stays this computer\'s web session, and says so; Claude Code\'s hover names the machine, never this computer', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'signed-in-here')]))
    render(mapped({ cliAuthed: false, web: 'expired' }))
    expect(word('session-pill-claudeai')).toBe('expired')
    expect(part('session-pill-claudeai')!.getAttribute('title')).toContain('on this computer')
    const code = part('session-pill-claudecode')!.getAttribute('title')!
    expect(code).toContain('Rocky')
    expect(code).not.toContain('on this computer')
  })

  it('a tab on a machine has no refresh on the Claude Code part (no door reads the machine from here); a tab here keeps it', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'signed-in-here')]))
    render(mapped({ cliAuthed: true, web: 'active' }))
    expect(part('session-pill-claudecode')!.querySelector('[data-testid="session-pill-refresh"]')).toBeNull()
    render(makeSession({ sessionType: 'local', sshConfig: undefined, provider: 'claude', profileId: 'profile-ssh' }))
    expect(part('session-pill-claudecode')!.querySelector('[data-testid="session-pill-refresh"]')).not.toBeNull()
  })

  it('a tab here is still this computer\'s: signed out here says signed out, whatever a machine says of the same account', () => {
    setMachine('claude', readOf([entry('profile-ssh', 'signed-in-here')]))
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-ssh', name: 'Work', accountEmail: 'remote@x.com' } as never] })
    useAccountAuthStore.setState({ byProfile: { 'profile-ssh': { cliAuthed: false, web: 'active', loading: false, fetchedAt: 1 } } })
    render(makeSession({ sessionType: 'local', sshConfig: undefined, provider: 'claude', profileId: 'profile-ssh' }))
    expect(word('session-pill-claudecode')).toBe('signed out')
  })
})

describe('Codex CLI on a machine (D16, D38)', () => {
  const account = (state: 'signed-in' | 'signed-out' | 'expired' | 'unknown') => {
    const a = harness.account({ id: ACCT, providerId: 'codex', identityId: 'id-work', providerLabel: 'alex@work.example', isProviderDefault: true, lastKnownAuthState: state })
    act(() => { useProviderAccountsStore.setState({ snapshot: harness.snapshot({ accounts: [a, harness.claudeMain] }) }) })
  }
  const tab = (over: Partial<Session> = {}) => makeSession({ provider: 'codex', codexOptions: { permissionsPreset: 'standard' } as never, ...over })

  it('on an account: the machine\'s read of that account, whatever this computer last knew of it', () => {
    account('signed-out')
    setMachine('codex', readOf([entry(ACCT, 'signed-in-here')]))
    render(tab({ providerAccountId: ACCT }))
    expect(part('session-pill-codexcli')!.getAttribute('data-s')).toBe('ok')
    expect(word('session-pill-codexcli')).toBeNull()
    setMachine('codex', readOf([entry(ACCT, 'not-signed-in')]))
    account('signed-in')
    expect(part('session-pill-codexcli')!.getAttribute('data-s')).toBe('off')
    expect(word('session-pill-codexcli')).toBe('signed out')
  })

  it('on the machine\'s own sign-in: a state, not waiting for ever, and the name its start read', () => {
    setMachine('codex', readOf([], { own: facts('dev@rocky.example') }))
    render(tab({ accountEmail: 'dev@rocky.example' }))
    expect(part('session-pill-codexcli')!.getAttribute('data-s')).toBe('ok')
    // The account part names it as the strip does (D38): the email read there, in the header's own words.
    expect(part('session-pill-account')).not.toBeNull()
    expect(part('session-pill-account')!.textContent).toContain('dev@rocky.example')
  })

  it('on the machine\'s own sign-in with nothing read yet: no word, and no refresh', () => {
    setMachine('codex', null)
    render(tab())
    expect(part('session-pill-codexcli')!.getAttribute('data-s')).toBe('wait')
    expect(word('session-pill-codexcli')).toBeNull()
    expect(part('session-pill-codexcli')!.getAttribute('title')).toContain('is not read yet')
    expect(part('session-pill-codexcli')!.querySelector('[data-testid="session-pill-refresh"]')).toBeNull()
  })

  it('a Codex tab here keeps this computer\'s state and its refresh', () => {
    account('expired')
    render(tab({ sessionType: 'local', sshConfig: undefined }))
    expect(word('session-pill-codexcli')).toBe('expired')
    expect(part('session-pill-codexcli')!.querySelector('[data-testid="session-pill-refresh"]')).not.toBeNull()
  })
})

describe('the session menu\'s Sign in to Claude Code reads the same rule (D7)', () => {
  const machines = (read: HostMachineAccounts | null) => ({ machines: [ROCKY as never], byProvider: read ? { claude: { [DID]: read } } : {} })
  const onMachine = { provider: 'claude' as const, sessionType: 'ssh' as const, sshConfig: SSH as never, profileId: 'profile-ssh' }
  const status = (cliAuthed: boolean) => ({ cliAuthed, web: 'active' as const, loading: false, fetchedAt: 1 })

  it('signed out here and signed in there: signed in, so the item says Signed in', () => {
    expect(claudeCodeMenuState(onMachine, status(false), false, machines(readOf([entry('profile-ssh', 'signed-in-here')])))).toEqual({ codeSignedIn: true, codeNotChecked: undefined })
  })
  it('signed in here and signed out there: not signed in, so /login is offered', () => {
    expect(claudeCodeMenuState(onMachine, status(true), false, machines(readOf([entry('profile-ssh', 'not-signed-in')])))).toEqual({ codeSignedIn: false, codeNotChecked: undefined })
  })
  it('a machine that was not read, or an account signed in as another: /login is offered', () => {
    expect(claudeCodeMenuState(onMachine, status(true), false, machines(null)).codeSignedIn).toBe(false)
    expect(claudeCodeMenuState(onMachine, status(true), false, machines(readOf([entry('profile-ssh', 'someone-else')]))).codeSignedIn).toBe(false)
  })
  it('Claude Code switched off HERE does not refuse a sign-in on a machine: nothing was asked here, the machine answers', () => {
    expect(claudeCodeMenuState(onMachine, status(true), true, machines(readOf([entry('profile-ssh', 'not-signed-in')]))).codeNotChecked).toBeUndefined()
  })
  it('a session here reads the SAME derivation the header does: a status that is not read yet is not signed in, whatever it kept of an earlier answer', () => {
    const here = { provider: 'claude' as const, sessionType: 'local' as const, profileId: 'profile-ssh' }
    const none = machines(null)
    const statuses = [
      { cliAuthed: true, web: 'active' as const, loading: true },
      { cliAuthed: true, web: 'active' as const, loading: false, fetchedAt: 1 },
      { cliAuthed: false, web: 'active' as const, loading: false, fetchedAt: 1 },
      { cliAuthed: true, web: 'active' as const, loading: false, error: 'it failed' },
      undefined,
    ]
    for (const st of statuses) {
      for (const off of [false, true]) {
        expect(claudeCodeMenuState(here, st as never, off, none).codeSignedIn, JSON.stringify([st, off])).toBe(cliSignInOf(here, claudeCliHere(st as never, off), none).kind === 'signed-in')
      }
    }
  })
  it('a session here keeps this computer\'s state and its not-checked reason', () => {
    const here = { provider: 'claude' as const, sessionType: 'local' as const, profileId: 'profile-ssh' }
    expect(claudeCodeMenuState(here, status(true), false, machines(readOf([entry('profile-ssh', 'not-signed-in')]))).codeSignedIn).toBe(true)
    expect(claudeCodeMenuState(here, status(true), true, machines(null)).codeNotChecked).toMatchObject({ label: expect.any(String), reason: expect.any(String) })
  })
})
