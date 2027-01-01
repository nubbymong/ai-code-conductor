// @vitest-environment jsdom
/**
 * 2.1.0-beta.5 (adversarial review, #188): the sidebar/empty-state launch path
 * (`useLaunchConfig`) must copy `loggingEnabled` from the config's claudeOptions
 * onto the new session — otherwise the "Index conversation logs" opt-out never
 * reaches the spawn for a launched-from-config session (it was dropped before
 * this fix). This test fails if `loggingEnabled: config.claudeOptions?.loggingEnabled`
 * is reverted. It also pins that the retired `enableCodexReview` is NOT copied.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const addSession = vi.fn()

// `getState` is required from phase 4 on: useLaunchConfig's Allow Multi Spawn
// backstop reads the live session set to count this config's copies. Empty
// here — these tests are about field mapping, not the one-at-a-time rule.
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel({ addSession }), {
    getState: () => ({ addSession, sessions: [] }),
  }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: Object.assign((sel: any) => sel({ settings: { codexEnabled: true } }), {
    getState: () => ({ settings: { codexEnabled: true } }),
  }),
}))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: vi.fn(),
}))

import { useLaunchConfig, buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import { markSessionForResumePicker as markMock } from '../../../src/renderer/utils/resumePicker'
const markSessionForResumePicker = markMock as unknown as ReturnType<typeof vi.fn>
import { useConfigAccountsStore, _resetConfigAccountsStoreForTest } from '../../../src/renderer/stores/configAccountsStore'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { composeRendererProviders } from '../../../src/renderer/providers'
import '../../helpers/window-providers'

function launchWith(config: any): any {
  let captured: any = null
  function Harness() {
    const launch = useLaunchConfig()
    React.useEffect(() => { launch(config) }, [])
    return null
  }
  const container = document.createElement('div')
  const root: Root = createRoot(container)
  act(() => { root.render(React.createElement(Harness)) })
  captured = addSession.mock.calls[0]?.[0]
  act(() => { root.unmount() })
  return captured
}

describe('useLaunchConfig loggingEnabled mapping (#188)', () => {
  beforeEach(() => { addSession.mockClear() })

  const base = {
    id: 'cfg1',
    label: 'x',
    workingDirectory: 'C:\\proj',
    color: '#fff',
    sessionType: 'local' as const,
    provider: 'claude' as const,
  }

  it('copies loggingEnabled: false onto the session (the opt-out reaches the spawn)', () => {
    const session = launchWith({ ...base, claudeOptions: { loggingEnabled: false } })
    expect(session).toBeTruthy()
    expect(session.loggingEnabled).toBe(false)
  })

  it('copies loggingEnabled: true onto the session', () => {
    const session = launchWith({ ...base, claudeOptions: { loggingEnabled: true } })
    expect(session.loggingEnabled).toBe(true)
  })

  it('leaves loggingEnabled undefined (default-on) when unset', () => {
    const session = launchWith({ ...base, claudeOptions: {} })
    expect(session.loggingEnabled).toBeUndefined()
  })

  it('P3.12: a Codex config\'s own opt-out (codexOptions.loggingEnabled) reaches the session; its Claude field never does', () => {
    const codex = { ...base, provider: 'codex' as const, providerAccountId: 'acct-1' }
    addSession.mockClear()
    expect(launchWith({ ...codex, codexOptions: { permissionsPreset: 'read-only', loggingEnabled: false } }).loggingEnabled).toBe(false)
    addSession.mockClear()
    expect(launchWith({ ...codex, claudeOptions: { loggingEnabled: false }, codexOptions: { permissionsPreset: 'read-only' } }).loggingEnabled).toBeUndefined()
  })

  // Mutant: give every tab its config's account. An account left on the config of an assistant that takes none is not the tab's.
  it('a Claude config with an account on it launches a tab without one', () => {
    addSession.mockClear()
    const launched = launchWith({ ...base, provider: 'claude' as const, providerAccountId: 'acct-stray' })
    expect(launched.providerAccountId).toBeUndefined()
  })

  it('does NOT copy the retired enableCodexReview flag onto the session', () => {
    const session = launchWith({ ...base, claudeOptions: { enableCodexReview: true } })
    expect(session.enableCodexReview).toBeUndefined()
  })
})

// SSH tmux enhancement (items 1/3, adversarial review 2026-08-18): the SAME
// field-by-field-rebuild drop that made loggingEnabled inert (#188 above) also
// dropped the SSH persistence controls -- `detachable` (the owner's "never
// silently install tmux" opt-out) and `remoteOs` (the Windows path selector) --
// so unticking Detachable did nothing and remoteOs could never reach main. These
// pin that every SshConfig control survives config -> launched session.
describe('useLaunchConfig SSH persistence fields (items 1/3)', () => {
  beforeEach(() => { addSession.mockClear() })

  const sshBase = {
    id: 'cfg-ssh',
    label: 'remote',
    workingDirectory: '',
    color: '#fff',
    sessionType: 'ssh' as const,
    provider: 'claude' as const,
    sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', hasPassword: false },
  }

  it('carries detachable:false (the opt-out) onto the launched session', () => {
    const session = launchWith({ ...sshBase, sshConfig: { ...sshBase.sshConfig, detachable: false } })
    expect(session.sshConfig.detachable).toBe(false)
  })

  it('carries remoteOs:windows onto the launched session', () => {
    const session = launchWith({ ...sshBase, sshConfig: { ...sshBase.sshConfig, remoteOs: 'windows' } })
    expect(session.sshConfig.remoteOs).toBe('windows')
  })

  it('leaves detachable/remoteOs undefined (defaults) when unset -- persistence ON, POSIX', () => {
    const session = launchWith({ ...sshBase })
    expect(session.sshConfig.detachable).toBeUndefined()
    expect(session.sshConfig.remoteOs).toBeUndefined()
  })
})

// 2.1.3-beta.37 (crash recovery, phase 2), R4: a Codex config switched to
// another account starts on it next time. Its record (main's config accounts
// record; the renderer's copy in stores/configAccountsStore.ts) names the
// account it last ran on, and a fresh start takes that before the config's
// own; a reattach keeps the account its session has.
describe('useLaunchConfig: a fresh start takes the account the config last ran on (R4)', () => {
  const ACCT_A = 'acct-0123456789abcdef'
  const ACCT_B = 'acct-fedcba9876543210'
  const Z = { id: 'cfgZ', label: 'z', workingDirectory: 'C:\\proj', color: '#fff', sessionType: 'local' as const, provider: 'codex' as const, providerAccountId: ACCT_A }
  const active = (id: string) => ({ id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', external: false })
  beforeEach(() => {
    _resetConfigAccountsStoreForTest()
    useProviderAccountsStore.setState({ snapshot: { accounts: [active(ACCT_A), active(ACCT_B)], revision: 1 } as never })
  })

  it('a switched Codex config starts on its new account', () => {
    expect(buildLaunchSession(Z as any)!.providerAccountId).toBe(ACCT_A)
    useConfigAccountsStore.getState().receive([{ configId: 'cfgZ', providerId: 'codex', accountId: ACCT_B }])
    expect(buildLaunchSession(Z as any)!.providerAccountId).toBe(ACCT_B)
    expect(buildLaunchSession(Z as any)!.profileId).toBeUndefined()
  })

  it('a reattach keeps its own; an account archived since is not taken', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgZ', providerId: 'codex', accountId: ACCT_B }])
    expect(buildLaunchSession(Z as any, { sessionId: 'kept1' })!.providerAccountId).toBe(ACCT_A)
    useProviderAccountsStore.setState({ snapshot: { accounts: [active(ACCT_A), { ...active(ACCT_B), lifecycle: 'archived' }], revision: 2 } as never })
    expect(buildLaunchSession(Z as any)!.providerAccountId).toBe(ACCT_A)
  })
})

// Review round 1, MAJOR 2: after Don't open no tab runs on a machine, so
// nothing had read the added machines when the first fresh start of a config
// there was built: the record had no place to be read against, and the start
// named the config's own account (which main then wrote over the record).
// The record asks for the machines once it names one, so the start finds it.
describe('useLaunchConfig: a fresh start on a machine finds its record with no tab open there (MAJOR 2)', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const ACCT_A = 'acct-0123456789abcdef'
  const ACCT_B = 'acct-fedcba9876543210'
  const M = {
    id: 'cfgM', label: 'm', workingDirectory: '~/work', color: '#fff', sessionType: 'ssh' as const, provider: 'codex' as const, providerAccountId: ACCT_A,
    sshConfig: { host: 'rocky.lan', port: 22, username: 'dev', detachable: true },
  }
  const active = (id: string) => ({ id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', external: false })
  const api = window.electronAPI as unknown as Record<string, unknown>
  const accountsBefore = api.accounts
  const machinesBefore = api.machines
  beforeEach(() => {
    composeRendererProviders()
    _resetConfigAccountsStoreForTest()
    useHostAccountsStore.setState({ machines: [], loaded: false })
    useProviderAccountsStore.setState({ snapshot: { accounts: [active(ACCT_A), active(ACCT_B)], revision: 1 } as never })
    api.accounts = {
      ...(accountsBefore as object),
      configAccounts: vi.fn(async () => [{ configId: 'cfgM', providerId: 'codex', accountId: ACCT_B, machineId: DID }]),
      onConfigAccountsChanged: vi.fn(() => () => {}),
    }
    api.machines = {
      remote: {
        state: vi.fn(async () => ({ available: true, machines: [{ did: DID, name: 'Rocky', label: 'Rocky', target: 'dev@rocky.lan:22' }], candidates: [] })),
        accounts: vi.fn(async () => ({ machines: [] })),
      },
    }
  })
  afterEach(() => {
    api.accounts = accountsBefore
    api.machines = machinesBefore
    useHostAccountsStore.setState({ machines: [], loaded: false })
  })

  it('the record is hydrated at start, the machines are read for it, and the start takes the recorded account', async () => {
    await useConfigAccountsStore.getState().hydrate()
    await vi.waitFor(() => expect(useHostAccountsStore.getState().loaded).toBe(true))
    expect(buildLaunchSession(M as any)!.providerAccountId).toBe(ACCT_B)
  })
})

describe('a launch from the Logs page carries the conversation to resume, or the words to open with (LOGS40)', () => {
  const cfg = { id: 'cfgL', label: 'Alpha', workingDirectory: '/work/alpha', color: '#fff', sessionType: 'local' as const, provider: 'claude' as const }
  const UUID = '44444444-4444-4444-8444-444444444444'
  const launchAs = (opening?: { resume?: { uuid: string; cwd: string }; startFrom?: string }): any => {
    addSession.mockClear()
    markSessionForResumePicker.mockClear()
    function Harness() {
      const launch = useLaunchConfig()
      React.useEffect(() => { launch(cfg as any, opening) }, [])
      return null
    }
    const root: Root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Harness)) })
    const session = addSession.mock.calls[0]?.[0]
    act(() => { root.unmount() })
    return session
  }

  it('a resume names the conversation and the folder it ran in, and the tab is not marked for the resume picker', () => {
    const s = launchAs({ resume: { uuid: UUID, cwd: '/work/alpha' } })
    expect(s.resumeUuid).toBe(UUID)
    expect(s.resumeCwd).toBe('/work/alpha')
    expect(s.askPrompt).toBeUndefined()
    expect(s.startFrom).toBeUndefined()
    expect(markSessionForResumePicker).not.toHaveBeenCalled()
  })

  it('Start from this carries its words as the opening text under its own flag, and is not marked for the picker either', () => {
    const s = launchAs({ startFrom: 'Continuing an earlier conversation.' })
    expect(s.askPrompt).toBe('Continuing an earlier conversation.')
    expect(s.startFrom).toBe(true)
    expect(s.resumeUuid).toBeUndefined()
    expect(s.kind).toBeUndefined()
    expect(markSessionForResumePicker).not.toHaveBeenCalled()
  })

  it('no words, no opening: the flag is never set without the text', () => {
    const s = launchAs({ startFrom: '' })
    expect(s.askPrompt).toBeUndefined()
    expect(s.startFrom).toBeUndefined()
  })

  it('a plain launch carries none of it and is marked for the picker, as it was', () => {
    const s = launchAs()
    expect(s.resumeUuid).toBeUndefined()
    expect(s.resumeCwd).toBeUndefined()
    expect(s.askPrompt).toBeUndefined()
    expect(s.startFrom).toBeUndefined()
    expect(markSessionForResumePicker).toHaveBeenCalledTimes(1)
  })
})
