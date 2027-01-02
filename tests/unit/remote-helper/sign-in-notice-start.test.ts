/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): a sign-in inside a session, wired into a START through the helper's one door
 * (remoteHelperPty), against a FAKE host and a FakeHolder.
 *
 * A Claude Code tab on its machine: the holder posts the notice Claude Code ends a /login with (a Notification event whose kind is
 * `auth_success`), and the app reads that machine's accounts once (the `accounts` script, the read a sign-in tab's end makes: no new
 * script) and tells the tab's signals the account it found (`moved`). The unit tests of the wrapper (sign-in-notice.test.ts) and of
 * the account state (statusline-helper-signed-in.test.ts) say what each does with it; this says the start is wired to them, and
 * that only a tab that runs on the machine itself is.
 *
 * A tab that is not: a tab in a container, whose account is the container's (the read above does not see it; PR 8 leaves its door),
 * is handed no watch (signInTabOf, sign-in-notice.ts: the one place the condition is made, tested in sign-in-notice.test.ts), and the
 * wrapper makes no read for none.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest } from '../../../src/main/remote-helper/host-accounts'
import { _resetSignInReadsForTest } from '../../../src/main/remote-helper/sign-in-notice'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const NOTICE = { hook_event_name: 'Notification', notification_type: 'auth_success', message: 'Login successful' }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let moved: Array<{ tab: string; read: unknown; machineId: string }> = []
let movedUsage: unknown[] = []
/** The usage source the start's own account read hands the tab (it is told through `account`), by tab. */
let startUsage: unknown[] = []
let seen: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = {
  toolsServed: () => false, status: () => {}, event: (_id, e) => { seen.push(e.kind) }, serve: () => false, ended: () => {},
  account: (_tab, _read, usage) => { startUsage.push(usage) },
  moved: (tab, read, usage, machineId) => { moved.push({ tab, read, machineId }); movedUsage.push(usage); return 'moved' },
}

/** The `accounts` script's output: the machine's own sign-in is signed in as `own@example.com`. */
const accountsOut = (n: string): string => [
  `AICC-HASH ${n} ok ${SHA}`,
  `AICC-FIELD ${n} own id`, JSON.stringify({ [K.identity]: 'own@example.com' }),
  `AICC-FIELD ${n} own cr`, JSON.stringify({ [K.plan]: 'max', [K.tier]: 'default_claude_max_20x', [K.expiresAt]: 1_764_000_000_000 }),
  `AICC-RESULT ${n} end ok`,
  '',
].join('\n')

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    signals,
  })
}

function host(holder: FakeHolder): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'accounts') return { stdout: accountsOut(n) }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const accountReads = (): number => ssh.scripts().filter((s) => s === 'accounts').length

async function started(id: string, extra: Record<string, unknown> = {}): Promise<{ holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }> {
  forgetRemoteHelperTab(id)
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-sign-in-notice-'))
  moved = []; movedUsage = []; startUsage = []; seen = []
  _resetHostAccountsForTest()
  _resetSignInReadsForTest()
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Claude Code tab on its machine, started through the helper\'s one door', () => {
  it('its own sign-in notice reads the machine\'s accounts once, and tells the tab\'s signals the account found', async () => {
    const id = 'sin-start-own'
    const t = await started(id)
    const before = accountReads()
    t.holder.hookEvent('Notification', NOTICE)
    await until('the moved account', () => moved.length === 1)
    expect(accountReads() - before).toBe(1)
    expect(moved).toEqual([{ tab: id, read: { account: 'own@example.com' }, machineId: MACHINE.did }])
    // The notice still reached the tab's own signals, as any event does.
    expect(seen).toContain('Notification')
    t.pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a second notice within the minute reads nothing more; an event that is not the notice reads nothing', async () => {
    const id = 'sin-start-twice'
    const t = await started(id)
    const before = accountReads()
    t.holder.hookEvent('Notification', { hook_event_name: 'Notification', notification_type: 'idle_prompt' })
    t.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit' })
    await until('both read', () => seen.filter((k) => k === 'Notification' || k === 'UserPromptSubmit').length === 2)
    expect(accountReads() - before).toBe(0)
    t.holder.hookEvent('Notification', NOTICE)
    await until('the moved account', () => moved.length === 1)
    t.holder.hookEvent('Notification', NOTICE)
    await until('the second notice read', () => seen.filter((k) => k === 'Notification').length === 3)
    await new Promise((r) => setTimeout(r, 50))
    expect(accountReads() - before).toBe(1)
    expect(moved).toHaveLength(1)
    t.pty.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('the usage source the move is handed is the one the start resolved, from the same launch options', () => {
  /** A package whose source depends on the launch (as a package whose accounts go by the folder a session runs in does): none without its options. */
  const SOURCE = { profiles: async () => [], usage: async () => ({}) } as never
  it('a package whose accountUsage needs the start\'s options gives the move its source too', async () => {
    registerProvider({ ...provider, remoteLaunch: { ...claudeRemoteLaunch, accountUsage: (options?: unknown) => (options ? SOURCE : undefined) } } as unknown as SessionProvider)
    const id = 'sin-start-usage'
    const t = await started(id)
    await until('the start\'s account read', () => startUsage.length >= 1)
    expect(startUsage.at(-1)).toBe(SOURCE)
    t.holder.hookEvent('Notification', NOTICE)
    await until('the moved account', () => moved.length === 1)
    expect(movedUsage).toEqual([SOURCE])
    t.pty.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('an account tab bound to the machine\'s own sign-in: the move is handed the source of the launch the start made', () => {
  /** The account this computer holds for the address the machine's own sign-in is signed in as (accountsOut): the machine reads it `machine-own`. */
  const PROFILE = { id: 'profile-work', accountEmail: 'own@example.com', name: 'Work' }
  const FOLDER_SOURCE = { profiles: async () => [], usage: async () => ({}), staleReadingShown: true } as never
  const OWN_SOURCE = { profiles: async () => [], usage: async () => ({}), staleReadingShown: false } as never
  /** A package whose source depends on the folder the launch runs in (as a package whose accounts go by that folder does): one source for a
   *  launch on the account's own folder, another for the launch on the machine's own sign-in, and none without options. */
  const FOLDER_OR_OWN = (options?: { configDir?: string }): unknown => (options ? (options.configDir ? FOLDER_SOURCE : OWN_SOURCE) : undefined)
  const packageOf = (): SessionProvider => ({
    ...provider,
    remoteLaunch: { ...claudeRemoteLaunch, accounts: () => ({ ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [PROFILE] }), accountUsage: FOLDER_OR_OWN },
  } as unknown as SessionProvider)

  it('its start runs on the machine\'s own sign-in, and a sign-in in its session gives the move the source its start\'s read was given', async () => {
    registerProvider(packageOf())
    const id = 'sin-start-own-bound'
    const t = await started(id, { profileId: PROFILE.id })
    // Bound to the machine's own sign-in: the launch names no account folder.
    expect((t.holder.launch as { env?: Record<string, string> } | null)?.env).not.toHaveProperty('CLAUDE_CONFIG_DIR')
    await until('the start\'s account read', () => startUsage.length >= 1)
    expect(startUsage.at(-1)).toBe(OWN_SOURCE)
    t.holder.hookEvent('Notification', NOTICE)
    await until('the moved account', () => moved.length === 1)
    expect(movedUsage).toHaveLength(1)
    expect(movedUsage[0]).toBe(OWN_SOURCE)
    t.pty.kill()
    forgetRemoteHelperTab(id)
  })
})
