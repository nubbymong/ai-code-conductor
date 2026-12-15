// 2.1.3-beta.37 (crash recovery, phase 2): the doors through which the config
// accounts record loses an entry, and the wiring that plugs it in.
//
//  - An account that truly goes takes its entries: a profile whose delete
//    succeeded (account-profiles-handlers.ts), a registry account whose
//    archive succeeded (provider-accounts-handlers.ts). A delete or an archive
//    refused, and an account only made inactive, take nothing.
//  - The configs save hands the list it saved to its hook
//    (config-handlers.ts), which index.ts hands to forgetConfigsNotIn; a save
//    refused hands nothing.
//  - index.ts plugs the record in beside the sessions record, hands the saved
//    tabs to the seed at session:load (its durability core's loadNewest,
//    wrapped once, so the handler stays as it is), and gives Don't open
//    (session:clear) no door into it.
//
// Everything below the handlers is a fake: nothing is read, written or started.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { IPC } from '../../../src/shared/ipc-channels'
import type { AccountProfile } from '../../../src/shared/account-types'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: any[]) => any>(),
  forgotten: [] as string[],
  store: [] as AccountProfile[],
  inUse: false,
  teardownThrows: false,
  saved: true,
  lifecycle: null as unknown,
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { h.handlers.set(ch, fn) }, on: () => {} },
}))
vi.mock('../../../src/main/ipc/trusted-sender', () => ({ appWindowSender: () => () => true }))
vi.mock('../../../src/main/config-accounts', () => ({ forgetAccountEverywhere: (id: string) => { h.forgotten.push(id) } }))
vi.mock('../../../src/main/account-profiles', async () => {
  const real = await vi.importActual<typeof import('../../../src/main/account-profiles')>('../../../src/main/account-profiles')
  return {
    ProfilesUnreadableError: real.ProfilesUnreadableError,
    PROFILES_UNREADABLE: real.PROFILES_UNREADABLE,
    listProfiles: () => h.store.map((p) => ({ ...p })),
    readProfilesStrict: () => h.store.map((p) => ({ ...p })),
    upsertProfile: (p: AccountProfile) => { h.store = h.store.map((x) => (x.id === p.id ? p : x)) },
    createProfile: vi.fn(),
    isValidProfileId: (id: unknown) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(id),
    readProfileAccountEmail: () => null,
    getProfileConfigDir: (id: string) => `/profiles/${id}`,
    backupProfileHomeToCanonical: vi.fn(),
    safeTeardownProfile: (id: string) => { if (h.teardownThrows) throw new Error('locked'); h.store = h.store.filter((p) => p.id !== id) },
    captureDetectedAccount: vi.fn(),
    restoreProfileIdentityFromCanonical: vi.fn(),
    readProfileCredentialStamp: vi.fn(),
    startProfileStepsSettled: vi.fn(async () => {}),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  getAccountIdentity: vi.fn(), getDefaultAccountEmail: vi.fn(),
  getWatchedProfileId: vi.fn(), isProfileInUseByLiveSession: vi.fn(() => h.inUse), sessionsOnProfile: vi.fn(() => [] as string[]),
  detectedNewAccountEmail: vi.fn(),
}))
vi.mock('../../../src/main/usage/account-usage', () => ({ allAccountsUsageNow: vi.fn(), streamAccountsUsageNow: vi.fn(), accountUsageNow: vi.fn() }))
vi.mock('../../../src/main/account-auth-info', () => ({ readAllProfileAuthInfo: vi.fn(() => []) }))
vi.mock('../../../src/main/account-web/artifacts', () => ({ closeArtifacts: vi.fn() }))
vi.mock('../../../src/main/account-web/account-pane', () => ({ closeAccountPanesForProfile: vi.fn() }))
vi.mock('../../../src/main/account-web/sign-in', () => ({ clearWebSession: async () => {} }))
vi.mock('../../../src/main/account-web/session-store', () => ({ removeWebSession: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarn: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  loadAllConfig: vi.fn(), saveConfig: () => h.saved, migrateFromLocalStorage: vi.fn(),
  isRendererConfigKey: (k: unknown) => k === 'configs' || k === 'settings', readConfig: () => null,
}))
vi.mock('../../../src/main/credential-store', () => ({ deleteCredential: () => true }))
vi.mock('../../../src/main/tokenomics/tokenomics-service', () => ({ refreshTokenomicsConfigs: vi.fn() }))

const { registerAccountProfilesHandlers } = await import('../../../src/main/ipc/account-profiles-handlers')
const { registerProviderAccountsHandlers } = await import('../../../src/main/ipc/provider-accounts-handlers')
const { registerConfigHandlers } = await import('../../../src/main/ipc/config-handlers')

const PROFILE = 'profile-work2'
const ACCT = 'acct-0123456789abcdef'
const event = { sender: { id: 1, once: () => {}, on: () => {} } }
const invoke = (ch: string, ...args: unknown[]) => h.handlers.get(ch)!(event, ...args)
const service = {
  subscribe: () => {},
  releaseRenderer: () => {},
  setLifecycle: async () => h.lifecycle,
}
const savedLists: unknown[] = []

registerAccountProfilesHandlers(() => null)
registerProviderAccountsHandlers(() => null, () => service as never)
registerConfigHandlers({ onConfigsSaved: (list) => { savedLists.push(list) } })

beforeEach(() => {
  h.forgotten = []
  h.store = [{ id: 'profile-primary0', name: 'P', accountEmail: '', isPrimary: true, createdAt: 1 }, { id: PROFILE, name: 'W', accountEmail: '', createdAt: 2 }]
  h.inUse = false
  h.teardownThrows = false
  h.saved = true
  h.lifecycle = { ok: true }
  savedLists.length = 0
})

describe('a profile that is deleted takes its entries', () => {
  it('a delete that succeeded', async () => {
    expect(await invoke(IPC.ACCOUNT_PROFILES_DELETE, { id: PROFILE })).toEqual({ ok: true })
    expect(h.forgotten).toEqual([PROFILE])
  })

  it('a delete refused (in use, or its teardown failed) takes nothing', async () => {
    h.inUse = true
    expect(await invoke(IPC.ACCOUNT_PROFILES_DELETE, { id: PROFILE })).toMatchObject({ ok: false })
    h.inUse = false
    h.teardownThrows = true
    expect(await invoke(IPC.ACCOUNT_PROFILES_DELETE, { id: PROFILE })).toMatchObject({ ok: false })
    expect(await invoke(IPC.ACCOUNT_PROFILES_DELETE, { id: '../x' })).toMatchObject({ ok: false })
    expect(h.forgotten).toEqual([])
  })

  it('a profile only made inactive keeps them', async () => {
    await invoke(IPC.ACCOUNT_PROFILES_SET_ACTIVE, { id: PROFILE, active: false })
    expect(h.forgotten).toEqual([])
  })
})

describe('a registry account that is archived takes its entries', () => {
  it('an archive that succeeded', async () => {
    expect(await invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, { accountId: ACCT, lifecycle: 'archived' })).toEqual({ ok: true })
    expect(h.forgotten).toEqual([ACCT])
  })

  it('an archive refused, and an account made inactive or active again, take nothing', async () => {
    h.lifecycle = { ok: false, code: 'blocked-by-consumers', message: 'held' }
    await invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, { accountId: ACCT, lifecycle: 'archived' })
    h.lifecycle = { ok: true }
    await invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, { accountId: ACCT, lifecycle: 'inactive' })
    await invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, { accountId: ACCT, lifecycle: 'active' })
    await invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, { accountId: 'not-an-id', lifecycle: 'archived' })
    expect(h.forgotten).toEqual([])
  })
})

describe('the configs save hands its list on', () => {
  it('the list just saved, to the hook', async () => {
    const list = [{ id: 'cfgA1', label: 'a' }]
    expect(await h.handlers.get('config:save')!({}, 'configs', list)).toBe(true)
    expect(savedLists).toEqual([list])
  })

  it('a save refused hands nothing (a list that is not one, or a write that failed)', async () => {
    expect(await h.handlers.get('config:save')!({}, 'configs', [{ label: 'no id' }])).toBe(false)
    h.saved = false
    expect(await h.handlers.get('config:save')!({}, 'configs', [{ id: 'cfgA1' }])).toBe(false)
    expect(await h.handlers.get('config:save')!({}, 'settings', {})).toBe(false)
    expect(savedLists).toEqual([])
  })
})

describe('index.ts wires the record in', () => {
  const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
  const handler = (channel: string): string => {
    const at = index.indexOf(`ipcMain.handle('${channel}'`)
    expect(at, channel).toBeGreaterThan(-1)
    return index.slice(at, index.indexOf('\n  })', at) + 4)
  }

  it('plugs it in beside the sessions record, on its own file in the CONFIG folder', () => {
    expect(index).toMatch(/initConfigAccounts\(\{\s*file: \(\) => join\(getConfigDir\(\), CONFIG_ACCOUNTS_FILE\)/)
    expect(index.indexOf('initConfigAccounts(')).toBeGreaterThan(index.indexOf('initSessionAccounts('))
  })

  it('hands the saved tabs to the seed at session:load, and gives Don\'t open no door', () => {
    // 2.1.3-beta.38: through the session helper's records when the saved file
    // is missing or does not read (loadOrHelperRecords), so a crash start's
    // tabs are seeded too.
    expect(index).toMatch(/\nconst sessionDurability = createAppSessionDurability\(\)\n(?:\/\/[^\n]*\n)*sessionDurability\.loadNewest = seedConfigAccountsOnLoad\(loadOrHelperRecords\(sessionDurability\.loadNewest\)\)\n/)
    expect(handler('session:load')).toContain('return sessionDurability.loadNewest()')
    expect(index.slice(index.indexOf("ipcMain.handle('session:clear'"), index.indexOf("ipcMain.handle('session:hasSaved'"))).not.toMatch(/ConfigAccount|configAccount/)
  })

  it('hands the saved configs list to forgetConfigsNotIn', () => {
    expect(index).toMatch(/onConfigsSaved: \((\w+)\) => \{[\s\S]{0,400}?forgetConfigsNotIn\(\1\)/)
  })
})
