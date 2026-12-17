// 2.1.3-beta.37 (crash recovery, phase 2), R3's machine half: a start through
// the session helper notes its config's account in the config accounts
// record, keyed by that machine's device id, from remoteHelperPty once the tab
// is open there. Only a start that names an account and a config writes: one
// on the machine's own sign-in, a sign-in tab, a plain terminal and the usual
// SSH path write nothing. A kept tab's re-attach (a marked tab) only fills a
// key that has no entry. The same config on This computer keeps its own.
//
// End to end against a FAKE host and a FakeHolder; the record is the real one
// with its file read and write stood in for (nothing is written to disk).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { _resetConfigAccountsForTest, configAccountEntries, initConfigAccounts, noteConfigLaunch, seedConfigAccounts } from '../../../src/main/config-accounts'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { FakeHolder } from './session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from '../remote-helper/fake-ssh'
import { restoreUsualPaths, takeTheUsualPath } from '../remote-helper/old-path-seam'

const [PROFILES] = PROVIDER_IDS
const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, logind: { kill: 'no', exclude: '', linger: 'no' }, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** An SSH tab (the away clock), and an SSH Persistent one (kept until it is ended). */
const HELPER_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }
const PROFILE_LIST: HostProfile[] = [
  { id: 'profile-a', accountEmail: 'a@example.com', name: 'A' },
  { id: 'profile-b', accountEmail: 'b@example.com', name: 'B' },
]
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => PROFILE_LIST }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: PROFILES, displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
} as unknown as SessionProvider
const CFG = 'cfgA1'

let store = ''
let ssh: FakeSsh
let holder: FakeHolder
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

/** Both accounts signed in there, each in its own folder. */
function accountsOut(n: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`, JSON.stringify(obj)) }
  field('own', 'id', { [K.identity]: 'own@example.com' })
  field('own', 'cr', { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 })
  for (const p of PROFILE_LIST) {
    field(p.id, 'id', { [K.identity]: p.accountEmail })
    field(p.id, 'cr', { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 })
  }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n) }
    case 'account': case 'files': case 'unsession': return { stdout: result(n, {}) }
    case 'reads': return { stdout: result(n, {}) }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` }
    case 'hold': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(c.values[7] === 'until-ended' ? { away: null, lifetime: 'until-ended' } : {}) })}\n` }
    default: return { code: 1 }
  }
}

const opened: Array<[string, NonNullable<ReturnType<typeof remoteHelperPty>>]> = []
function start(id: string, ssh0: SSHOptions, extra: Record<string, unknown>): ReturnType<typeof remoteHelperPty> {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const pty = remoteHelperPty(win, id, { ssh: ssh0, ...extra }, 100, 30)
  if (pty) opened.push([id, pty])
  return pty
}
const onMachine = (configId: string) => configAccountEntries().find((e) => e.configId === configId && e.machineId === MACHINE.did)?.accountId

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-config-accounts-'))
  logs.length = 0
  registerProvider(provider)
  _resetHostAccountsForTest()
  _resetConfigAccountsForTest()
  initConfigAccounts({
    file: () => 'config-accounts.json',
    profileProviderId: () => PROFILES,
    read: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }) },
    write: () => {},
  })
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    profileSignIn: (id) => ({ email: PROFILE_LIST.find((p) => p.id === id)?.accountEmail }),
    signals,
  })
})
afterEach(() => {
  for (const [id, pty] of opened.splice(0)) {
    try { pty.kill() } catch { /* gone */ }
    forgetRemoteHelperTab(id)
  }
  setRemoteHelperDeps(null)
  _resetConfigAccountsForTest()
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a start through the session helper notes its config\'s account there', () => {
  it('a start that names an account writes (the config, that machine, the provider)', () => {
    expect(start('t1', HELPER_TAB, { configId: CFG, profileId: 'profile-a' })).not.toBeNull()
    expect(configAccountEntries()).toEqual([{ configId: CFG, providerId: PROFILES, accountId: 'profile-a', machineId: MACHINE.did }])
  })

  it('a later start on another account (a Switch account\'s restart) changes it', () => {
    start('t1', HELPER_TAB, { configId: CFG, profileId: 'profile-a' })
    start('t2', HELPER_TAB, { configId: CFG, profileId: 'profile-b' })
    expect(onMachine(CFG)).toBe('profile-b')
  })

  it('This computer and the machine keep one each', () => {
    noteConfigLaunch({ configId: CFG, providerId: PROFILES, profileId: 'profile-b' })
    start('t1', HELPER_TAB, { configId: CFG, profileId: 'profile-a' })
    expect(onMachine(CFG)).toBe('profile-a')
    expect(configAccountEntries().find((e) => e.configId === CFG && e.machineId === undefined)?.accountId).toBe('profile-b')
  })

  it('a kept tab\'s re-attach (a marked tab) fills a key with no entry and never changes one', () => {
    expect(start('t1', PERSISTENT_TAB, { configId: CFG, profileId: 'profile-a', remoteVia: 'helper' })).not.toBeNull()
    expect(onMachine(CFG)).toBe('profile-a')
    start('t2', PERSISTENT_TAB, { configId: CFG, profileId: 'profile-b', remoteVia: 'helper' })
    expect(onMachine(CFG)).toBe('profile-a')
    start('t3', HELPER_TAB, { configId: CFG, profileId: 'profile-b' })
    expect(onMachine(CFG)).toBe('profile-b')
  })

  // Review round 1, MAJOR 1: a Switch account on a kept tab ends its kept
  // session and starts the SAME tab again on the new account. Its path is
  // kept across that restart (forgetRemoteHelperTab with restart) and the
  // renderer sends the mark again, so the start is marked: it is still a
  // new choice, and the record follows it.
  it('a Switch account on a kept tab (the same tab, restarted on the new account) changes it', () => {
    const first = start('t1', PERSISTENT_TAB, { configId: CFG, profileId: 'profile-a' })
    expect(first).not.toBeNull()
    expect(onMachine(CFG)).toBe('profile-a')
    try { first!.kill() } catch { /* gone */ }
    forgetRemoteHelperTab('t1', true)
    expect(start('t1', PERSISTENT_TAB, { configId: CFG, profileId: 'profile-b', remoteVia: 'helper' })).not.toBeNull()
    expect(onMachine(CFG)).toBe('profile-b')
  })

  // Review round 2, MAJOR: a tab on a machine is never given the Start
  // picker, so its first start on another account than its saved tab named is
  // no choice: it is the Machines page's re-attach of a kept session after
  // Don't open, built with the config's own stored account. It stays a seed,
  // and the account the config was switched to is kept.
  it('a re-attach after Don\'t open, named with the config\'s own account, keeps the switched account', () => {
    seedConfigAccounts({ sessions: [{ id: 't1', label: 'x', sessionType: 'ssh', remoteVia: 'helper', remoteDid: MACHINE.did, provider: PROFILES, configId: CFG, profileId: 'profile-b' }] })
    expect(onMachine(CFG)).toBe('profile-b')
    expect(start('t1', PERSISTENT_TAB, { configId: CFG, profileId: 'profile-a', remoteVia: 'helper' })).not.toBeNull()
    expect(onMachine(CFG)).toBe('profile-b')
  })
})

describe('what writes nothing', () => {
  it('a start on the machine\'s own sign-in (no account named)', () => {
    expect(start('t1', HELPER_TAB, { configId: CFG })).not.toBeNull()
    expect(configAccountEntries()).toEqual([])
  })

  it('a start with no config', () => {
    expect(start('t1', HELPER_TAB, { profileId: 'profile-a' })).not.toBeNull()
    expect(configAccountEntries()).toEqual([])
  })

  it('a sign-in tab, and a plain terminal', () => {
    start('t1', HELPER_TAB, { configId: CFG, profileId: 'profile-a', remoteAccountSignIn: true })
    start('t2', HELPER_TAB, { configId: CFG, profileId: 'profile-a', shellOnly: true })
    expect(configAccountEntries()).toEqual([])
  })

  // 2.1.3-beta.38 (the remote cutover): reached through a config on the
  // NOT-YET list, as the switch off reached it until then. 2.1.3-beta.39: a
  // container is no longer on it (it goes through the helper placed in the
  // container), and (LEG39, PR 4 and PR 5) neither is a command that opens a shell nor a saved password the app cannot sign in with, so
  // the list is empty: that password starts nothing (the first test below), and the usual SSH path is taken for one start
  // through old-path-seam.ts (the second) until the deletion lane removes it.
  it('a saved password the app cannot sign in with starts nothing, and writes nothing', () => {
    expect(start('t1', { ...HELPER_TAB, password: 'pw' }, { configId: CFG, profileId: 'profile-a' })).not.toBeNull()
    expect(configAccountEntries()).toEqual([])
  })

  it('the usual SSH path (a saved password the app cannot sign in with, taken for one start: nothing through the helper)', () => {
    takeTheUsualPath('password')
    try {
      expect(start('t1', { ...HELPER_TAB, password: 'pw' }, { configId: CFG, profileId: 'profile-a' })).toBeNull()
    } finally {
      restoreUsualPaths()
    }
    expect(configAccountEntries()).toEqual([])
  })
})
