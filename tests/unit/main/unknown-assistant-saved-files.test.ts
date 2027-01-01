// UNKN43 (2.1.3-beta.43): what the main process writes of a saved file that names an assistant this version does not have. A newer version of
// the app adds one; a person who goes back to this one keeps their saved work, field by field, also fields this version does not know.
//
// Host-safe: only files in a temp folder of the test's own are written; the registry store has a file port in memory. Nothing starts a program,
// opens a connection or makes a link.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'

const h = vi.hoisted(() => ({ resources: '' }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources, getDataDirectory: () => h.resources, registerSetupHandlers: () => {} }))
import { migrateConfigToProviderShape, loadAllConfig } from '../../../src/main/config-manager'
import { AccountRegistryStore } from '../../../src/main/providers/core/account-registry-store'
import {
  emptyRegistry, createIdentity, beginAccountSetup, commitAccountSetup, parseRegistryDoc, updateIdentity, asideAccountsOf } from '../../../src/shared/providers'
import type { ProviderRegistryDoc, RegistryResult } from '../../../src/shared/providers'
import { initConfigAccounts, _resetConfigAccountsForTest, configAccountEntries, noteConfigLaunch, forgetConfigsNotIn, CONFIG_ACCOUNTS_FILE } from '../../../src/main/config-accounts'
import { initSessionAccounts, _resetSessionAccountsForTest, noteSavedSessions, sessionAccountEntries, SESSION_ACCOUNTS_FILE } from '../../../src/main/session-accounts'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { standMainOptionsParts } from '../../helpers/main-options-parts'

standMainOptionsParts()

const FUTURE = 'futureai'
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** A saved config of the made-up assistant, with fields this version does not know and the ones its own migrations would otherwise move. */
const futureConfig = () => ({
  id: 'cfg-future', label: 'Parts bin', workingDirectory: 'C:/work/parts', color: '#89B4FA', sessionType: 'ssh', provider: FUTURE,
  model: 'future-large', effortLevel: 'max', agentIds: ['a'], futureOptions: { depth: 3 }, sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~', startClaudeAfter: 'x', connectionFlow: ['y'] },
})

describe('a saved config of an assistant this version does not have', () => {
  it('passes the provider-shape migration as it was read, field by field', () => {
    const cfg = futureConfig()
    const out = migrateConfigToProviderShape(cfg)
    expect(out).toEqual(cfg)
  })

  it('is left as it was in configs.json by the load that migrates and strips, beside a Claude entry that is migrated', () => {
    const dir = mkdtempSync(join(tmpdir(), 'unknown-assistant-config-'))
    h.resources = dir
    try {
      mkdirSync(join(dir, 'CONFIG'), { recursive: true })
      const old = { id: 'cfg-old', label: 'Old', model: 'opus', sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~', connectionFlow: ['y'] } }
      writeFileSync(join(dir, 'CONFIG', 'configs.json'), JSON.stringify([futureConfig(), old]))
      const loaded = loadAllConfig().data.configs as Array<Record<string, unknown>>
      const stored = JSON.parse(readFileSync(join(dir, 'CONFIG', 'configs.json'), 'utf8')) as Array<Record<string, unknown>>
      for (const list of [loaded, stored]) {
        expect(list[0]).toEqual(futureConfig())
        expect(list[1].provider).toBe('claude')
        expect((list[1].sshConfig as Record<string, unknown>).connectionFlow).toBeUndefined()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('an entry that names no assistant is migrated as a Claude entry, as before (guard)', () => {
    const out = migrateConfigToProviderShape({ id: 'c', label: 'old', model: 'opus' })
    expect(out.provider).toBe('claude')
    expect(out.claudeOptions.model).toBe('opus')
    expect(out.model).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// The account registry: a closed list of ids must not fail the whole file
// ---------------------------------------------------------------------------

const hex = (n: number) => n.toString(16).padStart(24, '0')
const ok = (r: RegistryResult): ProviderRegistryDoc => { if (!r.ok) throw new Error(`${r.code}: ${r.message}`); return r.doc }
function addCodex(doc: ProviderRegistryDoc, n: number): ProviderRegistryDoc {
  doc = ok(createIdentity(doc, { id: `idn-${hex(n)}`, friendlyName: `Person ${n}`, colourKey: 'pink' }, n))
  doc = ok(beginAccountSetup(doc, { accountId: `acct-${hex(n)}`, realmId: `realm-${hex(n)}`, providerId: 'codex', method: 'browser', realmKind: 'codex-home', ownership: 'conductor-managed', pathRef: `managed:realm-${hex(n)}` }, n))
  return ok(commitAccountSetup(doc, `acct-${hex(n)}`, { identityId: `idn-${hex(n)}`, authMethod: 'browser', lastKnownAuthState: 'signed-in', identityAssurance: 'user-asserted' }, n))
}

/** One known account plus the records a newer version would write for its own assistant, on the same schema. */
function fileWithFutureRecords(): Record<string, unknown> {
  const doc = clone(addCodex(emptyRegistry(), 1)) as unknown as Record<string, unknown[]> & { schemaVersion: number }
  doc.identities.push({ id: `idn-${hex(2)}`, friendlyName: 'Workshop', colourKey: 'pink', createdAt: 2, updatedAt: 2 })
  doc.accounts.push({ id: `acct-${hex(2)}`, identityId: `idn-${hex(2)}`, providerId: FUTURE, authRealmId: `realm-${hex(2)}`, lifecycle: 'active', isProviderDefault: true, futureField: { plan: 'x' } })
  doc.realms.push({ id: `realm-${hex(2)}`, providerId: FUTURE, ownerProviderAccountId: `acct-${hex(2)}`, kind: 'future-home', ownership: 'conductor-managed', lifecycle: 'live', pathRef: `managed:realm-${hex(2)}` })
  doc.migrations.push({ providerId: FUTURE, step: 'future-step', outcome: 'done', at: 3 })
  return doc
}

describe('the account registry with a record of an assistant this version does not have', () => {
  it('reads: the known accounts are there and the file is not failed', () => {
    const parsed = parseRegistryDoc(fileWithFutureRecords())
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.doc.accounts.map((a) => a.providerId)).toEqual(['codex'])
  })

  it('writes the other records back as they were read after a change beside them', async () => {
    let text = JSON.stringify(fileWithFutureRecords())
    const store = new AccountRegistryStore({
      now: () => 10,
      fs: { read: () => ({ kind: 'ok', text }), write: (t: string) => { text = t }, backup: () => {}, listBackups: () => [], removeBackup: () => {} },
    })
    expect(store.load().mode).toBe('ready')
    const before = JSON.parse(text) as Record<string, Array<Record<string, unknown>>>
    const done = await store.mutate((d, now) => updateIdentity(d, `idn-${hex(1)}`, { friendlyName: 'Renamed' }, now))
    expect(done.ok).toBe(true)
    const after = JSON.parse(text) as Record<string, Array<Record<string, unknown>>>
    for (const key of ['accounts', 'realms', 'migrations']) {
      const mine = (list: Array<Record<string, unknown>>) => list.filter((r) => r.providerId === FUTURE)
      expect(mine(after[key])).toEqual(mine(before[key]))
    }
    expect(after.identities.find((i) => i.id === `idn-${hex(2)}`)).toEqual(before.identities.find((i) => i.id === `idn-${hex(2)}`))
  })

  it('its account is named for the Accounts page, cleaned, with nothing else of it', () => {
    const parsed = parseRegistryDoc(fileWithFutureRecords())
    expect(parsed.ok && asideAccountsOf(parsed.doc)).toEqual([{ name: 'Workshop', assistant: FUTURE }])
  })

  it('still fails a file whose own known records are broken (guard)', () => {
    const bad = fileWithFutureRecords()
    ;(bad.accounts as Array<Record<string, unknown>>)[0].identityId = `idn-${hex(9)}`
    expect(parseRegistryDoc(bad).ok).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// The two account records beside it
// ---------------------------------------------------------------------------

describe('the account records of an assistant this version does not have', () => {
  let dir = ''
  const file = (name: string) => join(dir, name)
  const write = (name: string, value: unknown) => { mkdirSync(dirname(file(name)), { recursive: true }); writeFileSync(file(name), JSON.stringify(value)) }
  const read = (name: string) => JSON.parse(readFileSync(file(name), 'utf8')) as Record<string, Array<Record<string, unknown>>>

  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'unknown-assistant-')) })
  afterEach(() => {
    _resetConfigAccountsForTest()
    _resetSessionAccountsForTest()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  const theirs = { configId: 'cfgF', providerId: FUTURE, accountId: `acct-${hex(2)}`, at: 5, futureField: 1 }

  it("a config's remembered account is written back beside a change of another config, and goes with its own config", () => {
    write(CONFIG_ACCOUNTS_FILE, { version: 1, configs: [theirs] })
    initConfigAccounts({ file: () => file(CONFIG_ACCOUNTS_FILE), profileProviderId: () => PROVIDER_IDS[0], now: () => 100 })
    expect(configAccountEntries()).toEqual([])
    noteConfigLaunch({ configId: 'cfgX', providerId: PROVIDER_IDS[1], providerAccountId: `acct-${hex(1)}` })
    expect(read(CONFIG_ACCOUNTS_FILE).configs.filter((e) => e.providerId === FUTURE)).toEqual([theirs])
    forgetConfigsNotIn([{ id: 'cfgX' }])
    expect(read(CONFIG_ACCOUNTS_FILE).configs.filter((e) => e.providerId === FUTURE)).toEqual([])
  })

  it("a session's account record is written back when another tab is saved, and never listed", () => {
    const record = { sessionId: 'tabfuture1', providerId: FUTURE, accountId: `acct-${hex(2)}`, title: 'Parts bin', seenAt: 5, futureField: true }
    write(SESSION_ACCOUNTS_FILE, { version: 1, sessions: [record] })
    initSessionAccounts({ file: () => file(SESSION_ACCOUNTS_FILE), primaryProfileId: () => 'profile-primary1', profileProviderId: () => PROVIDER_IDS[0], now: () => 100 })
    noteSavedSessions({ sessions: [{ id: 'tabfuture1', label: 'Parts bin', sessionType: 'local', provider: FUTURE }, { id: 'tabclaude1', label: 'Other', sessionType: 'local', provider: 'claude' }], activeSessionId: null, savedAt: 100 })
    expect(existsSync(file(SESSION_ACCOUNTS_FILE))).toBe(true)
    expect(read(SESSION_ACCOUNTS_FILE).sessions.filter((e) => e.providerId === FUTURE)).toEqual([record])
    expect(sessionAccountEntries().map((e) => e.sessionId)).toEqual(['tabclaude1'])
  })
})

// ---------------------------------------------------------------------------
// A tab on another machine
// ---------------------------------------------------------------------------

describe('where a restored tab on another machine stands', () => {
  afterEach(async () => { (await import('../../../src/main/remote-helper/index')).setRemoteHelperDeps(null) })

  it('is never read as Claude Code for an assistant this version does not have', async () => {
    const { restoredTabStanding, setRemoteHelperDeps } = await import('../../../src/main/remote-helper/index')
    const sha = 'a'.repeat(64)
    const machine = {
      did: '0123456789abcdef0123456789abcdef', host: 'host.example', port: 22, user: 'sam', label: 'Box', addedAt: 1,
      os: 'Linux', arch: 'x86_64', home: '/home/sam', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/sam/.local/bin/claude',
      path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: sha, folder: `0.1.0-${sha.slice(0, 12)}` }, check: { at: 1, ok: true },
      logind: { kill: 'no', exclude: 'root', linger: 'no' },
    }
    setRemoteHelperDeps({
      platform: 'win32', settings: () => ({}), runner: {} as never, bundledSha256: () => sha, systemPrefersDark: () => true, log: () => {}, registry: () => [],
      machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as never,
    })
    const tab = { ssh: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } as never, marked: true }
    // Guard: the harness routes a Claude tab back to what its machine kept.
    expect(restoredTabStanding('abcdef0123456789abcdef01', { ...tab, provider: 'claude' })).toBe('reattach')
    expect(restoredTabStanding('abcdef0123456789abcdef01', { ...tab, provider: FUTURE })).toBe('notKept')
  })
})
