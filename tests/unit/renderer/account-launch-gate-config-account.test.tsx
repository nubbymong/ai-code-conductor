// @vitest-environment jsdom
// 2.1.3-beta.37 (crash recovery, phase 2), the renderer's halves of R1 and R2:
// a fresh start of a saved config takes the account its own record names
// (main's config accounts record, the renderer's copy in
// stores/configAccountsStore.ts), and the Start picker shows that account
// selected. Before this, a start after Don't open (or a crash) showed the
// config's own account, or the primary, whichever account it last ran on.
//
// R1: started on A, switched to B, killed, Don't open: the record says B
//     (main's half: tests/unit/main/config-accounts.test.ts), so the start
//     builds on B and the picker has B selected.
// R2: two configs keep their own account, at the picker too.
// The guard: a record naming an account made inactive is not taken; the
// picker preselects the primary, as before.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const gateState: any = { queue: [], restored: [], resolveChoice: vi.fn(), cancelChoice: vi.fn(), notNow: vi.fn() }
const settings = { accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: undefined }

vi.mock('../../../src/renderer/stores/accountGateStore', () => ({ useAccountGateStore: (sel: any) => sel(gateState) }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: Object.assign((sel: any) => sel({ settings }), { getState: () => ({ settings }) }),
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel({ sessions: [] }), { getState: () => ({ sessions: [] }), subscribe: () => () => {} }),
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')
const { buildLaunchSession } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { useConfigAccountsStore, _resetConfigAccountsStoreForTest } = await import('../../../src/renderer/stores/configAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')

const [PROFILES] = PROVIDER_IDS
const profile = (over: Record<string, unknown>) => ({ name: 'Acct', accountEmail: '', isPrimary: false, active: true, createdAt: 1, ...over })
const PROFILE_LIST = [
  profile({ id: 'primary', name: 'Primary', isPrimary: true }),
  profile({ id: 'profile-a', name: 'A' }),
  profile({ id: 'profile-b', name: 'B' }),
  profile({ id: 'profile-parked', name: 'Parked', active: false }),
]
const config = (id: string, over: Record<string, unknown> = {}): any => ({
  id, label: id, workingDirectory: 'C:\\proj', color: '#fff', sessionType: 'local', ...over,
})

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  _resetConfigAccountsStoreForTest()
  useAccountProfilesStore.setState({ profiles: PROFILE_LIST as any })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  gateState.queue = []
})
afterEach(() => { act(() => root.unmount()); container.remove() })

/** The picker for the session a start of `cfg` builds, as TerminalView asks
 *  it: the account its account control has selected (2.1.3-beta.38: the
 *  control and its Account menu, in place of a dropdown's value). */
function pickerFor(cfg: any): { value: string | null } {
  const session = buildLaunchSession(cfg)!
  gateState.queue = [{ sessionId: session.id, sessionLabel: session.label, currentProfileId: session.profileId, resolve: () => {} }]
  act(() => root.render(<AccountLaunchGate />))
  return { value: container.querySelector('[data-testid="account-launch-select"]')!.getAttribute('data-account') }
}

describe('R1: a config starts on the account it last ran on', () => {
  it('started on A, switched to B, Don\'t open: the start builds on B and the picker has B selected', () => {
    const X = config('cfgX', { profileId: 'profile-a' })
    // Before the record arrives: the config's own account, as before.
    expect(buildLaunchSession(X)!.profileId).toBe('profile-a')
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b' }])
    expect(buildLaunchSession(X)!.profileId).toBe('profile-b')
    expect(pickerFor(X).value).toBe('profile-b')
  })

  it('a config with no account of its own takes the record\'s too', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b' }])
    expect(pickerFor(config('cfgX')).value).toBe('profile-b')
  })
})

describe('R2: two configs keep their own account', () => {
  it('each builds on, and the picker selects, its own record\'s account', () => {
    useConfigAccountsStore.getState().receive([
      { configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b' },
      { configId: 'cfgY', providerId: PROFILES, accountId: 'profile-a' },
    ])
    expect(buildLaunchSession(config('cfgX'))!.profileId).toBe('profile-b')
    expect(buildLaunchSession(config('cfgY'))!.profileId).toBe('profile-a')
    expect(pickerFor(config('cfgY')).value).toBe('profile-a')
    act(() => root.unmount()); root = createRoot(container)
    expect(pickerFor(config('cfgX')).value).toBe('profile-b')
  })

  it('a record on another machine is not this computer\'s', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b', machineId: '0123456789abcdef0123456789abcdef' }])
    expect(buildLaunchSession(config('cfgX', { profileId: 'profile-a' }))!.profileId).toBe('profile-a')
  })
})

describe('the guard: a record naming an account that cannot start one now', () => {
  it('an inactive account is not preselected; the primary is', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-parked' }])
    const X = config('cfgX')
    expect(buildLaunchSession(X)!.profileId).toBeUndefined()
    expect(pickerFor(X).value).toBe('primary')
  })

  it('an account deleted since is not taken either (the config\'s own is)', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-gone' }])
    expect(buildLaunchSession(config('cfgX', { profileId: 'profile-a' }))!.profileId).toBe('profile-a')
  })

  it('a reattach (a reused id) keeps its session\'s account, whatever the record says', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b' }])
    expect(buildLaunchSession(config('cfgX', { profileId: 'profile-a' }), { sessionId: 'kept1' })!.profileId).toBe('profile-a')
  })

  it('a terminal only config takes nothing from it', () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b' }])
    expect(buildLaunchSession(config('cfgX', { shellOnly: true }))!.profileId).toBeUndefined()
  })
})
