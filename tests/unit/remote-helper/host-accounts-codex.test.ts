/**
 * Codex accounts sign in on a machine (2.1.3-beta.25 plan phase 4),
 * as Claude Code's have since 2.1.3-beta.20, against a
 * FAKE host (./fake-ssh.ts) and a fake holder: core's remote helper with the
 * Claude Code package's accounts and the Codex package's together.
 *
 * - a Codex tab on an account signed in there starts with that account's own
 *   folder as CODEX_HOME; on one not signed in there it starts nothing and
 *   the notice names the Codex accounts signed in there; a config with no
 *   account runs on the machine's own sign-in and reads nothing;
 * - a sign-in tab runs Codex's own device sign-in in the account's folder;
 * - a sign-out runs `codex logout` in that folder, and is refused while a tab
 *   on that account runs there;
 * - each provider's read, sign-out and Remove touch only its own folders.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createHash } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { forgetRemoteHelperTab, readRemoteAccounts, remoteAccountsState, remoteHelperPty as remoteHelperDoor, setRemoteHelperDeps, signOutForRemove, signOutRemoteAccount, tabAccountId } from '../../../src/main/remote-helper'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_ACCOUNTS, codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest, machineAccounts, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { IPC } from '../../../src/shared/ipc-channels'
import type { HostAccountNotice } from '../../../src/shared/host-accounts'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { _resetRemoteSignInDoneForTest, onRemoteSignInDone } from '../../../src/main/account-web/remote-sign-in-done'
import { adoptRun } from '../../../src/main/sessions/session-directory'
import { CODEX_SETTINGS } from '../../../src/main/providers/codex/settings'
import { _resetManagedLaunchStateForTest, accountSettingsFindingsFor, recordAccountSettingsFindings } from '../../../src/main/managed-launch-state'
import { accountMachineState, accountStateIn } from '../../../src/shared/account-state-words'
import { listManagedLaunchReports } from '../../../src/main/managed-launch-diagnostics'
/** pty-manager.ts's door: the terminal remoteHelperPty returns is adopted at once as its session's run, as the spawn
 *  does (S2.6 H4: a helper tab's output reaches its tab while that run is current, the one answer every output site gives). */
const remoteHelperPty = (...a: Parameters<typeof remoteHelperDoor>): ReturnType<typeof remoteHelperDoor> => {
  const pty = remoteHelperDoor(...a)
  if (pty) adoptRun(a[1], { ptyProcess: pty, window: a[0], agent: null, appStartedCli: false })
  return pty
}

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  codex: { path: '/usr/local/bin/codex', version: '0.157.1', models: null },
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
} as RemoteMachineRecord
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/proj', detachable: false }
const INSTALL = 'f'.repeat(32)
const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')

const WORK = 'acct-00000000000000a1'
const SPARE = 'acct-00000000000000a2'
const FRESH = 'acct-00000000000000a3'
const CODEX_PROFILES: HostProfile[] = [{ id: WORK, name: 'Work' }, { id: SPARE, name: 'Spare' }, { id: FRESH, name: 'Fresh' }]
const CLAUDE_PROFILES: HostProfile[] = [{ id: 'profile-personal', accountEmail: 'personal@example.com', name: 'Personal' }]
let codexHeld: HostProfile[]
/** This computer's archived Codex accounts (off the machine lists, still on this computer). */
let codexArchived: Array<{ id: string; name?: string }>
const CODEX_VIA: RemoteAccounts = { ...CODEX_REMOTE_ACCOUNTS, profiles: async () => codexHeld, archived: async () => codexArchived }
const CLAUDE_VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => CLAUDE_PROFILES }

const base = {
  resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  runScreen: CLAUDE_RUN_SCREEN,
}
const claude = { ...base, id: 'claude', displayName: 'Claude', remoteLaunch: { ...claudeRemoteLaunch, accounts: () => CLAUDE_VIA } } as unknown as SessionProvider
const codex = { ...base, id: 'codex', displayName: 'Codex', remoteLaunch: { ...codexRemoteLaunch, accounts: () => CODEX_VIA } } as unknown as SessionProvider

/** A Codex sign-in's claims as the helper's field mode prints them (no token). */
const codexSignIn = (email: string): Sign => ({ kind: 'codex', id: { 'tokens.id_token.email': email }, cr: { 'tokens.id_token.chatgpt_plan_type': 'plus', 'tokens.id_token.exp': 1_767_225_600 } })
const claudeSignIn = (email: string): Sign => ({ kind: 'claude', id: { 'oauthAccount.emailAddress': email }, cr: { 'claudeAiOauth.subscriptionType': 'max', 'claudeAiOauth.expiresAt': 1_764_000_000_000 } })
/** One sign-in on the host, by whose CLI's files it is in. */
type Sign = { kind: 'claude' | 'codex'; id?: Record<string, unknown>; cr?: Record<string, unknown> }

/** The machine's own sign-ins (~/.claude and ~/.codex), and every account folder under ~/.aicc/accounts. */
let own: Sign[]
let folders: Map<string, Sign>
let kept: Array<Record<string, unknown>>
let ssh: FakeSsh
let holder: FakeHolder
let store = ''
let sent: Array<[string, unknown]>
/** The machine's files a `reads` exec finds, by their path under home: their bytes, or the word of one there and not taken. */
let there: Map<string, Buffer | { skip: string }>
/** What the next `reads` exec leaves behind it: a change made on the machine after the app read. */
let afterRead: (() => void) | null
let logged: string[]
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }

/** The `accounts` exec as the real script runs it: every folder of this
 *  install, each read with the files and keys the asking provider names (a
 *  file of the other CLI's is not there, so its read prints nothing). */
function accountsOut(c: ExecCall): string {
  const n = c.values[0]
  const [ownId, , folderId] = c.values.slice(5, 8)
  const kindOf = (file: string): Sign['kind'] => (file.endsWith('auth.json') ? 'codex' : 'claude')
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj?: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`); if (obj) lines.push(JSON.stringify(obj)) }
  const o = own.find((s) => s.kind === kindOf(ownId))
  field('own', 'id', o?.id)
  field('own', 'cr', o?.cr)
  for (const [id, f] of folders) {
    const mine = f.kind === kindOf(folderId)
    field(id, 'id', mine ? f.id : undefined)
    field(id, 'cr', mine ? f.cr : undefined)
  }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(c) }
    case 'account': {
      const [, , , id, mode, , , , name, size, held] = c.values
      if (!folders.has(id)) {
        if (mode !== 'make') return { stdout: result(n, { gone: 'yes' }) }
        folders.set(id, { kind: id.startsWith('acct-') ? 'codex' : 'claude' })
      }
      if (size !== 'keep') {
        // As the script: only over the file that was read, a removal too.
        const path = `.aicc/accounts/${id}/${name}`
        const now = there.get(path)
        const is = Buffer.isBuffer(now) ? sha256(now) : now ? 'other' : '-'
        if (held !== 'any' && held !== is) return { stdout: result(n, { settings: 'changed' }) }
        if (size === '0') there.delete(path)
        else there.set(path, Buffer.from(c.stdin))
      }
      return { stdout: result(n, {}) }
    }
    case 'signout': {
      const [, , , kind, id] = c.values
      if (kind === 'own') return { stdout: result(n, { logout: '0' }) }
      if (kind === 'folder' && !folders.has(id)) return { stdout: result(n, { gone: 'yes' }) }
      const named = id === '-' ? [] : id.split(',')
      const lines: string[] = []
      for (const x of named) {
        if (!folders.has(x)) continue
        folders.delete(x)
        lines.push(`AICC-RESULT ${n} out ${x} 0`, `AICC-RESULT ${n} removed ${x}`)
      }
      if (kind === 'list') for (const x of folders.keys()) lines.push(`AICC-RESULT ${n} left ${x}`)
      return { stdout: `${lines.join('\n')}${lines.length ? '\n' : ''}AICC-RESULT ${n} end ok\n` }
    }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: kept, removed: 0, skipped: 0 })}\n` }
    case 'hold': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 0 }
    case 'reads': {
      // The exec's input: the session's folder, then one `<from> <path>` line for each read.
      const asked = c.stdin.toString('utf8').split('\n').slice(1).filter(Boolean)
      const found: Record<string, string> = {}
      asked.forEach((line, i) => {
        const f = there.get(line.slice(line.indexOf(' ') + 1))
        if (f) found[`f${i}`] = Buffer.isBuffer(f) ? `ok ${f.toString('hex')}` : `skip ${f.skip}`
      })
      afterRead?.()
      afterRead = null
      return { stdout: result(n, found) }
    }
    case 'files': case 'unsession': return { stdout: result(n, {}) }
    default: return { code: 1 }
  }
}

function plugIn(machines?: RemoteMachines): void {
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: machines ?? { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (line) => { logged.push(line) },
    profileSignIn: () => ({}),
  })
}

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const launchOf = () => holder.launch as { argv?: string[]; env?: Record<string, string> } | null
const notices = () => sent.filter(([ch]) => ch === IPC.REMOTE_ACCOUNT_NOTICE).map(([, d]) => d as HostAccountNotice)
const shown = (id: string) => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
const CODEX_TAB = { provider: 'codex' as const, codexOptions: { permissionsPreset: 'standard' as const } }

function start(id: string, extra: Record<string, unknown> = {}): IPty {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX_TAB, ...extra }, 100, 30)
  expect(pty, 'a Codex tab through the helper').not.toBeNull()
  return pty as IPty
}

beforeEach(() => {
  registerProvider(claude)
  registerProvider(codex)
  _resetHostAccountsForTest()
  store = mkdtempSync(join(tmpdir(), 'rh-codex-acct-'))
  own = [claudeSignIn('personal@example.com'), codexSignIn('machine@example.com')]
  folders = new Map<string, Sign>([[WORK, codexSignIn('work@example.com')], ['profile-personal', claudeSignIn('personal@example.com')]])
  codexHeld = CODEX_PROFILES
  codexArchived = []
  kept = []
  sent = []
  there = new Map()
  afterRead = null
  logged = []
  _resetManagedLaunchStateForTest()
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  registerProvider(claude)
  if (store) rmSync(store, { recursive: true, force: true })
  store = ''
})

describe('a Codex tab\'s account on its machine', () => {
  it('is its registry account id (providerAccountId), never a Claude Code profile id', () => {
    expect(tabAccountId(CODEX_VIA, { providerAccountId: WORK, profileId: 'profile-personal' })).toBe(WORK)
    expect(tabAccountId(CODEX_VIA, { profileId: 'profile-personal' })).toBeUndefined()
    expect(tabAccountId(CLAUDE_VIA, { providerAccountId: WORK, profileId: 'profile-personal' })).toBe('profile-personal')
    expect(tabAccountId(CODEX_VIA, { providerAccountId: '../x' })).toBeUndefined()
  })

  it('signed in in its own folder: the folder is brought up to date (its own config kept, with nothing of the user\'s there to bring), then Codex starts with it as CODEX_HOME', async () => {
    const id = 'codex-on-work'
    const pty = start(id, { providerAccountId: WORK })
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['accounts', 'reads', 'field', 'account', 'hold', 'files', 'bridge'])
    // The read is the Codex package's: its files and the claims of auth.json.
    expect(ssh.calls[0].values.slice(5)).toEqual(['.codex/auth.json', '.codex/auth.json', 'auth.json', 'auth.json', 'tokens.id_token.email', 'tokens.id_token.chatgpt_plan_type,tokens.id_token.exp'])
    // Plan phase 5: the tab's label is the email claim of the sign-in in the
    // account's own folder there, read by the helper's field mode.
    const field = ssh.calls.find((c) => c.script === 'field') as ExecCall
    expect(field.values.slice(5)).toEqual([`.aicc/accounts/${WORK}/auth.json`, 'tokens.id_token.email'])
    const refresh = ssh.calls.find((c) => c.script === 'account') as ExecCall
    expect(refresh.values.slice(3)).toEqual([WORK, 'refresh', '.codex', 'sessions,prompts,skills', 'AGENTS.md', 'config.toml', 'keep', 'any', '-', '-'])
    expect(refresh.stdin.length).toBe(0)
    expect(launchOf()?.env?.CODEX_HOME).toBe(`/home/dev/.aicc/accounts/${WORK}`)
    expect(launchOf()?.argv).toContain('/usr/local/bin/codex')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('not signed in there: nothing starts, and the notice names the Codex accounts signed in there, none of Claude Code\'s', async () => {
    const id = 'codex-on-spare'
    start(id, { providerAccountId: SPARE })
    await until(() => notices().length === 1)
    const n = notices()[0]
    expect(n.kind).toBe('launch-refused')
    if (n.kind !== 'launch-refused') return
    expect(n.refusal).toMatchObject({ provider: 'codex', profileId: SPARE, state: 'not-signed-in', signedInThere: [WORK] })
    expect(n.refusal.text).toBe('Spare is not signed in on Rocky (dev@rocky.lan:22), so this tab started nothing. Sign it in on that machine from the Machines page, or start this tab on an account that is signed in there.')
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
  })

  it('a config with no account runs on the machine\'s own Codex sign-in, and reads nothing for accounts once the start-up list has read the machine', async () => {
    const id = 'codex-own'
    await readRemoteAccounts()
    ssh.calls.length = 0
    const pty = start(id)
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).not.toContain('accounts')
    expect(ssh.scripts()).not.toContain('account')
    expect(launchOf()?.env).not.toHaveProperty('CODEX_HOME')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.42 (PARI42 PR 5, D16): the header's Codex part of a tab on the machine's own sign-in is that machine's own read. A
  // provider this computer holds no Codex account of is read neither at start-up nor after a Check, so such a tab would read Not
  // read for ever: its start reads the machine once for it.
  it('a config with no account, with no Codex account held here: the tab\'s start reads the machine once, so its header has the machine\'s own sign-in to draw', async () => {
    codexHeld = []
    const id = 'codex-own-none-held'
    const pty = start(id)
    await until(() => launchOf() !== null)
    await until(() => ssh.scripts().includes('accounts'))
    expect(ssh.scripts().filter((s) => s === 'accounts')).toHaveLength(1)
    expect(ssh.scripts()).not.toContain('account')
    const read = machineAccounts(MACHINE.did, [], 'codex')
    expect(read).toMatchObject({ ok: true, provider: 'codex', own: { identity: 'machine@example.com', credentials: true } })
    expect(launchOf()?.env).not.toHaveProperty('CODEX_HOME')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a second tab of that provider on the machine reads nothing more, and a machine the start-up list read is not read again at its tab\'s start', async () => {
    codexHeld = []
    const first = 'codex-own-none-held-1'
    const one = start(first)
    await until(() => launchOf() !== null)
    await until(() => ssh.scripts().includes('accounts'))
    one.kill()
    forgetRemoteHelperTab(first)
    const second = 'codex-own-none-held-2'
    const two = start(second)
    await until(() => launchOf() !== null)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.scripts().filter((s) => s === 'accounts')).toHaveLength(1)
    two.kill()
    forgetRemoteHelperTab(second)
    // With accounts held, the start-up list reads the machine (readRemoteAccounts), and the tab's start, finding it read, makes none of its own.
    _resetHostAccountsForTest()
    codexHeld = CODEX_PROFILES
    await readRemoteAccounts()
    expect(machineAccounts(MACHINE.did, [], 'codex').readAt, 'the start-up list read the provider: accounts held').not.toBeNull()
    ssh.calls.length = 0
    const third = 'codex-own-held'
    const three = start(third)
    await until(() => launchOf() !== null)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.scripts()).not.toContain('accounts')
    three.kill()
    forgetRemoteHelperTab(third)
  })

  // 2.1.3-beta.42 (PARI42 PR 5, D16; the recheck's second NIT): a user who adds the first account of a provider while the app runs was
  // skipped at start-up (none held then). Their tab on a machine's own sign-in must still read the machine once, as one with none held
  // does, or its part would say Not read until a Check or the next app start.
  it('a first account added while the app runs: a tab on the machine\'s own sign-in then reads the machine once', async () => {
    codexHeld = []
    await readRemoteAccounts()
    expect(machineAccounts(MACHINE.did, [], 'codex').readAt, 'start-up skipped the provider: none held then').toBeNull()
    codexHeld = CODEX_PROFILES
    ssh.calls.length = 0
    const id = 'codex-own-first-added'
    const pty = start(id)
    await until(() => launchOf() !== null)
    const read = await until(() => ssh.scripts().includes('accounts'), 600).then(() => true, () => false)
    expect(read, 'its start read the machine').toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.scripts().filter((s) => s === 'accounts')).toHaveLength(1)
    expect(machineAccounts(MACHINE.did, [], 'codex')).toMatchObject({ ok: true, provider: 'codex', own: { identity: 'machine@example.com', credentials: true } })
    expect(launchOf()?.env).not.toHaveProperty('CODEX_HOME')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // Plan phase 4 fix round 2: an account this computer starts no session on
  // now (made inactive, or blocked) starts none on a machine either, even
  // while it is signed in there.
  it('on an account that needs attention on this computer: nothing starts though it is signed in there, the machine is not read, and the tab says why with no notice', async () => {
    codexHeld = CODEX_PROFILES.map((p) => (p.id === WORK ? { ...p, stopped: true as const } : p))
    const id = 'codex-on-parked-work'
    start(id, { providerAccountId: WORK })
    const note = 'Work needs attention on this computer, so this tab started nothing. Open the Accounts page to make it active again or confirm its sign-in, then Restart, or start this tab on another account.'
    await until(() => shown(id).includes(note))
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.scripts()).toEqual([])
    expect(launchOf()).toBeNull()
    expect(notices()).toEqual([])
    forgetRemoteHelperTab(id)
  })

  it('on such an account, a session kept for the tab there is still attached, and nothing is launched', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    codexHeld = CODEX_PROFILES.map((p) => (p.id === WORK ? { ...p, stopped: true as const } : p))
    const id = 'codex-kept-parked'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    kept = [{ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }]
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, ...CODEX_TAB, providerAccountId: WORK }, 100, 30) as IPty
    expect(pty).not.toBeNull()
    await until(() => holder.attaches > 0)
    expect(ssh.scripts()).toEqual(['list', 'bridge'])
    expect(notices()).toEqual([])
    expect(holder.launch).toEqual({ t: 'term.launch' })
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.25 plan phase 5 (the phase 4 follow-up's MINOR): an archived
  // account is off the machine lists, but it is still on this computer, so a
  // tab on it says it needs attention, never "no longer on this computer".
  it('an SSH Persistent tab on an archived account with no session kept there: nothing starts, the tab says the account needs attention, and no notice', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    codexHeld = CODEX_PROFILES.filter((p) => p.id !== WORK)
    codexArchived = [{ id: WORK, name: 'Work' }]
    const id = 'codex-on-archived-work'
    start(id, { providerAccountId: WORK, ssh: { ...SSH_TAB, detachable: true } })
    // The machine was not asked, so a retry still open would hold this kept tab's Restart back: the note names Reconnect
    // (the case above is the same account on a tab its machine does not keep: Restart).
    const note = 'Work needs attention on this computer, so this tab started nothing. Open the Accounts page to make it active again or confirm its sign-in, then Reconnect, or start this tab on another account.'
    await until(() => shown(id).includes(note))
    await new Promise((r) => setTimeout(r, 50))
    expect(shown(id)).not.toContain('no longer on this computer')
    expect(ssh.scripts()).not.toContain('accounts')
    expect(launchOf()).toBeNull()
    expect(notices()).toEqual([])
    forgetRemoteHelperTab(id)
  })

  it('an SSH Persistent tab on an archived account with a session kept there: it attaches, and nothing is launched', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    codexHeld = CODEX_PROFILES.filter((p) => p.id !== WORK)
    codexArchived = [{ id: WORK, name: 'Work' }]
    const id = 'codex-kept-archived'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    kept = [{ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }]
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, ...CODEX_TAB, providerAccountId: WORK }, 100, 30) as IPty
    expect(pty).not.toBeNull()
    await until(() => holder.attaches > 0)
    expect(ssh.scripts()).toEqual(['list', 'bridge'])
    expect(notices()).toEqual([])
    expect(holder.launch).toEqual({ t: 'term.launch' })
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('a Codex sign-in tab', () => {
  it('makes the account\'s folder and runs Codex\'s own device sign-in in it; its end reads the machine and tells the renderer', async () => {
    const id = 'codex-signin'
    start(id, { providerAccountId: FRESH, remoteAccountSignIn: true, shellOnly: true })
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['account', 'hold', 'bridge'])
    expect(ssh.calls[0].values.slice(3)).toEqual([FRESH, 'make', '.codex', 'sessions,prompts,skills', 'AGENTS.md', 'config.toml', 'keep', 'any', '-', '-'])
    expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/codex', 'login', '--device-auth'])
    expect(launchOf()?.env?.CODEX_HOME).toBe(`/home/dev/.aicc/accounts/${FRESH}`)
    folders.set(FRESH, codexSignIn('fresh@example.com'))
    // Plan 2.1.3-beta.32 L9: a registry account's sign-in has no account
    // window (account-web/sign-in-link.ts is a Claude account's), so its end
    // signed in names none to close.
    const done: string[] = []
    _resetRemoteSignInDoneForTest()
    onRemoteSignInDone((x) => { done.push(x) })
    try {
      holder.exitChild(0)
      await until(() => notices().length === 1)
      // No email of a Codex account is known here: its own folder signed in is its own.
      expect(notices()[0]).toEqual({ kind: 'sign-in-ended', sessionId: id, did: MACHINE.did, profileId: FRESH, state: 'signed-in-here', provider: 'codex', exitCode: 0 })
      expect(done).toEqual([])
      // Closing that tab names none either (L9n: a Claude account's sign-in tab
      // close closes its window; this account has no tab of that kind).
      forgetRemoteHelperTab(id)
      expect(done).toEqual([])
    } finally {
      _resetRemoteSignInDoneForTest()
      forgetRemoteHelperTab(id)
    }
  })

  // CODEXID (2.1.3-beta.37): an account whose sign-in on this computer named
  // its email (its label) is compared with the sign-in its tab there ends as.
  it('one that ends as another account than this computer recorded for it reads Other account, never signed in here; as that account, signed in here', async () => {
    const snapshot = {
      registry: { mode: 'ready' },
      identities: [{ id: 'idn-1', friendlyName: 'Fresh', colourKey: 'c' }],
      accounts: [{ id: FRESH, providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', external: false, providerLabel: 'fresh@mail.example' }],
    }
    const pa = await import('../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ snapshot: () => snapshot } as never)
    try {
      codexHeld = [...await CODEX_REMOTE_ACCOUNTS.profiles()]
      for (const [signedInAs, state] of [['other@mail.example', 'someone-else'], ['Fresh@Mail.example', 'signed-in-here']] as const) {
        const id = `codex-signin-${state}`
        sent = []
        folders.delete(FRESH)
        start(id, { providerAccountId: FRESH, remoteAccountSignIn: true, shellOnly: true })
        await until(() => launchOf() !== null)
        folders.set(FRESH, codexSignIn(signedInAs))
        try {
          holder.exitChild(0)
          await until(() => notices().length === 1)
          expect(notices()[0], signedInAs).toMatchObject({ kind: 'sign-in-ended', profileId: FRESH, state, provider: 'codex' })
          expect(accountStateIn(accountMachineState(notices()[0].state), 'accounts').word).toBe(state === 'someone-else' ? 'Other account' : 'Signed in')
        } finally {
          forgetRemoteHelperTab(id)
        }
      }
    } finally {
      spy.mockRestore()
    }
  })

  it('names its account by the Codex account id: a Claude Code profile id alone is no Codex account', async () => {
    const id = 'codex-signin-noacct'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true, shellOnly: true })
    await until(() => sent.some(([ch, d]) => ch === `pty:data:${id}` && String(d).includes('no account of this computer was named')))
    expect(ssh.scripts()).toEqual([])
  })
})

describe('reads, sign-out and Remove, per provider', () => {
  it('each provider\'s read takes its own folders only: neither names the other\'s as a folder of an account no longer held', async () => {
    const reads = await readRemoteAccounts()
    expect(reads.map((r) => r.provider ?? 'claude')).toEqual(['claude', 'codex'])
    const [cl, cx] = reads
    expect(cl.others).toEqual([])
    expect(cx.others).toEqual([])
    expect(cx.accounts.map((a) => [a.profileId, a.state])).toEqual([[WORK, 'signed-in-here'], [SPARE, 'not-signed-in'], [FRESH, 'not-signed-in']])
    // The expiry is the ID token's, in seconds, held as ms.
    expect(cx.accounts[0].facts).toEqual({ identity: 'work@example.com', plan: 'plus', tier: null, expiresAt: 1_767_225_600_000, credentials: true })
    // The machine's own Codex sign-in is read, and never taken for an account this computer knows no email of.
    expect(cx.own?.identity).toBe('machine@example.com')
    expect(cl.accounts).toEqual([expect.objectContaining({ profileId: 'profile-personal', state: 'signed-in-here' })])
    // Each provider's record is its own: the Claude Code one is as it was.
    expect(machineAccounts(MACHINE.did, CLAUDE_PROFILES)).toEqual(cl)
    const state = await remoteAccountsState()
    expect(state.machines.map((m) => m.provider ?? 'claude')).toEqual(['claude', 'codex'])
  })

  it('a provider this computer holds no account of is not read there', async () => {
    codexHeld = []
    await readRemoteAccounts()
    expect(ssh.scripts()).toEqual(['accounts'])
    expect(ssh.calls[0].values[5]).toBe('.claude.json')
  })

  it('Sign out of a Codex account runs `codex logout` with its folder as CODEX_HOME, then only that folder goes', async () => {
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: WORK })
    expect(r).toMatchObject({ ok: true, signedOutWithService: true, state: 'not-signed-in', message: 'Signed Work out on Rocky (dev@rocky.lan:22), and removed its folder there.' })
    const out = ssh.calls.find((c) => c.script === 'signout') as ExecCall
    expect(out.values.slice(3)).toEqual(['folder', WORK, 'CODEX_HOME', 'codex', 'logout'])
    expect([...folders.keys()]).toEqual(['profile-personal'])
  })

  it('Sign out is refused while a tab on that Codex account runs there', async () => {
    const id = 'codex-running'
    const pty = start(id, { providerAccountId: WORK })
    await until(() => launchOf() !== null)
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: WORK })
    expect(r).toEqual({ ok: false, message: 'A tab on that account runs on Rocky (dev@rocky.lan:22). Close it, then sign out.' })
    expect(folders.has(WORK)).toBe(true)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('Remove signs out each provider\'s folders by its own CLI, and each names only its own', async () => {
    folders.set('acct-00000000000000ff', codexSignIn('gone@example.com'))
    const r = await signOutForRemove(MACHINE)
    const outs = ssh.calls.filter((c) => c.script === 'signout')
    expect(outs.map((c) => c.values.slice(3))).toEqual([
      ['list', 'profile-personal', 'CLAUDE_CONFIG_DIR', 'claude', 'auth,logout'],
      ['list', `${WORK},${SPARE},${FRESH}`, 'CODEX_HOME', 'codex', 'logout'],
    ])
    expect(r.ok).toBe(true)
    // The Codex folder of an account no longer held is left and named once, by the Codex sign-out only.
    expect(r.message).toBe('Signed out Personal there first. Signed out Work there first. An account no longer on this computer stays signed in there: sign it out there, or end that sign-in in your ChatGPT account settings on chatgpt.com.')
  })
})

describe('a Codex account\'s config.toml on a machine: that machine\'s own settings reach it (ADR-068, #846)', () => {
  const THEIRS = '.codex/config.toml'
  const MINE = `.aicc/accounts/${WORK}/config.toml`
  const file = (text: string): Buffer => Buffer.from(text, 'utf8')
  const written = (): string | null => { const f = there.get(MINE); return Buffer.isBuffer(f) ? f.toString('utf8') : null }
  const account = (): ExecCall => ssh.calls.find((c) => c.script === 'account') as ExecCall
  /** A tab on the Work account, started to its launch; what was sent of the settings file: its size word and what it must still be. */
  async function run(id: string, host = SSH_TAB.host): Promise<string[]> {
    const pty = start(id, { providerAccountId: WORK, ssh: { ...SSH_TAB, host } })
    await until(() => launchOf() !== null)
    pty.kill()
    forgetRemoteHelperTab(id)
    return account().values.slice(9, 11)
  }

  it('reads both files of that machine and writes the account\'s with what it did not set itself, then starts', async () => {
    there.set(THEIRS, file('model = "o3"\n'))
    const [size, held] = await run('codex-brings')
    expect(ssh.scripts().filter((s) => s === 'reads')).toHaveLength(1)
    expect(ssh.calls.find((c) => c.script === 'reads')!.stdin.toString('utf8').split('\n').slice(1, -1)).toEqual([`home ${THEIRS}`, `home ${MINE}`])
    expect(held).toBe('-')
    expect(size).toBe(String(account().stdin.length))
    expect(written()).toContain('model = "o3"')
    expect(logged.some((l) => l.includes(`config.toml of ${WORK} on rocky.lan updated: brought model`))).toBe(true)
    expect(accountSettingsFindingsFor(WORK)).toBeNull()
  })

  it('the account\'s own value wins, and the file it was read as is named by the SHA-256 of its bytes, its byte-order mark included', async () => {
    const mine = file('\uFEFFmodel = "mine"\n')
    there.set(MINE, mine)
    there.set(THEIRS, file('model = "o3"\nhide_agent_reasoning = true\n'))
    const [, held] = await run('codex-own-wins')
    expect(held).toBe(sha256(mine))
    expect(held).not.toBe(sha256(mine.toString('utf8').slice(1)))
    expect(written()).toContain('model = "mine"')
    expect(written()).not.toContain('"o3"')
    expect(written()).toContain('hide_agent_reasoning = true')
    expect(written()!.startsWith('\uFEFF')).toBe(true)
  })

  it('a start that changes nothing writes nothing', async () => {
    there.set(THEIRS, file('model = "o3"\n'))
    there.set(MINE, file(CODEX_SETTINGS.compose('model = "o3"\n', null).text!))
    expect(await run('codex-same')).toEqual(['keep', 'any'])
  })

  it('a file there and not taken is not read as none: nothing is written, the Accounts page says it of that machine, the tab starts', async () => {
    const held = file('model = "brought-before"\n')
    there.set(MINE, held)
    there.set(THEIRS, { skip: 'size' })
    expect(await run('codex-too-large')).toEqual(['keep', 'any'])
    expect(there.get(MINE)).toEqual(held)
    expect(accountSettingsFindingsFor(WORK)?.findings).toMatchObject([{ id: 'settings-copy-refused', detail: 'Your own Codex settings on Rocky (dev@rocky.lan:22) are larger than 128 KB, so nothing from them was added at this start.' }])
    there.set(THEIRS, file('model = "o3"\n'))
    there.set(MINE, { skip: 'mode' })
    ssh.calls.length = 0
    expect(await run('codex-unreadable')).toEqual(['keep', 'any'])
    expect(accountSettingsFindingsFor(WORK)?.findings[0].detail).toBe('This account\'s Codex settings on Rocky (dev@rocky.lan:22) could not be read, so your own settings were not added.')
    expect(logged.some((l) => l.includes('this account\'s config.toml could not be read (mode), so nothing was brought'))).toBe(true)
  })

  it('a broken file of the user\'s writes nothing: fixed words and its line, never its text; a later good start clears the line', async () => {
    there.set(THEIRS, file('model = "o3"\nstandInKey = "standInValue" oops\n'))
    expect(await run('codex-broken')).toEqual(['keep', 'any'])
    expect(accountSettingsFindingsFor(WORK)?.findings[0].detail).toBe('Line 2 of your own Codex settings on Rocky (dev@rocky.lan:22) could not be read, so nothing from them was added at this start.')
    expect(logged.join('\n')).not.toContain('standIn')
    there.set(THEIRS, file('model = "o3"\n'))
    ssh.calls.length = 0
    await run('codex-mended')
    expect(accountSettingsFindingsFor(WORK)).toBeNull()
  })

  it('a good start on a machine does not take away the line a start on this computer left', async () => {
    recordAccountSettingsFindings(WORK, [{ id: 'settings-copy-refused', severity: 'warning', title: 'here', detail: 'here', action: 'here' }])
    there.set(THEIRS, file('model = "o3"\n'))
    await run('codex-here-kept')
    expect(accountSettingsFindingsFor(WORK)?.findings[0].title).toBe('here')
  })

  it('each place keeps its own line: bad on two machines and good on the second leaves the first one\'s; this computer beside them; the newest first', async () => {
    const studio = { ...MACHINE, did: 'fedcba98765432100123456789abcdef', host: 'studio.lan', label: 'Studio' } as RemoteMachineRecord
    const both = [MACHINE, studio]
    plugIn({ findByTarget: (t: { host: string }) => both.find((m) => m.host === t.host), get: (did: string) => both.find((m) => m.did === did), list: () => both, installId: () => INSTALL } as unknown as RemoteMachines)
    const details = (): string[] => (accountSettingsFindingsFor(WORK)?.findings ?? []).map((f) => f.detail)
    const on = (place: string): string => `Line 2 of your own Codex settings on ${place} could not be read, so nothing from them was added at this start.`
    const rocky = on('Rocky (dev@rocky.lan:22)')
    const second = on('Studio (dev@studio.lan:22)')
    const broken = file('a = 1\noops\n')
    there.set(THEIRS, broken)
    await run('codex-first-machine')
    await run('codex-second-machine', studio.host)
    expect(details()).toEqual([second, rocky])
    there.set(THEIRS, file('model = "o3"\n'))
    await run('codex-second-mended', studio.host)
    expect(details()).toEqual([rocky])
    // A line a start on this computer left stands beside a machine's, and each goes only by a start in its own place.
    recordAccountSettingsFindings(WORK, [{ id: 'settings-copy-refused', severity: 'warning', title: 'here', detail: 'here', action: 'here' }])
    expect(details()).toEqual(['here', rocky])
    there.set(THEIRS, broken)
    await run('codex-second-again', studio.host)
    expect(listManagedLaunchReports(WORK)[0].preflight.findings.map((f) => f.detail)).toEqual([second, 'here', rocky])
    recordAccountSettingsFindings(WORK, [])
    expect(details()).toEqual([second, rocky])
  })

  it('a refusal is said in the log once for each machine and account: again only after a start there that took the files', async () => {
    const studio = { ...MACHINE, did: 'fedcba98765432100123456789abcdef', host: 'studio.lan', label: 'Studio' } as RemoteMachineRecord
    const both = [MACHINE, studio]
    plugIn({ findByTarget: (t: { host: string }) => both.find((m) => m.host === t.host), get: (did: string) => both.find((m) => m.did === did), list: () => both, installId: () => INSTALL } as unknown as RemoteMachines)
    const said = (host: string): number => logged.filter((l) => l.includes(`config.toml of ${WORK} on ${host}: your own Codex settings could not be read at line 3, so nothing was taken`)).length
    const broken = file('a = 1\nb = 2\noops\n')
    there.set(THEIRS, broken)
    await run('codex-said-first')
    await run('codex-said-second')
    expect(said('rocky.lan')).toBe(1)
    await run('codex-said-studio', studio.host)
    expect(said('studio.lan')).toBe(1)
    there.set(THEIRS, file('model = "o3"\n'))
    await run('codex-said-mended')
    there.set(THEIRS, broken)
    await run('codex-said-again')
    await run('codex-said-studio-again', studio.host)
    expect([said('rocky.lan'), said('studio.lan')]).toEqual([2, 1])
  })

  it('a part that throws while composing is a refusal with fixed words, never its own message', async () => {
    const throwing: RemoteAccounts = { ...CODEX_VIA, settings: { ...CODEX_SETTINGS, compose: () => { throw new Error('could not parse near SECRETVALUE') } } }
    registerProvider({ ...base, id: 'codex', displayName: 'Codex', remoteLaunch: { ...codexRemoteLaunch, accounts: () => throwing } } as unknown as SessionProvider)
    there.set(THEIRS, file('model = "o3"\n'))
    expect(await run('codex-throws')).toEqual(['keep', 'any'])
    expect(logged.some((l) => l.includes('your own config.toml could not be read, so nothing was brought'))).toBe(true)
    expect(logged.join('\n')).not.toContain('SECRETVALUE')
  })

  it('a file that changed after it was read is left as it is, one line says so, and the tab starts', async () => {
    there.set(THEIRS, file('model = "o3"\n'))
    there.set(MINE, file('a = 1\n'))
    afterRead = () => { there.set(MINE, file('a = 2\n')) }
    const [, held] = await run('codex-changed')
    expect(held).toBe(sha256('a = 1\n'))
    expect(written()).toBe('a = 2\n')
    expect(logged.filter((l) => l.includes(`config.toml of ${WORK} on rocky.lan was not written`))).toHaveLength(1)
    expect(logged.some((l) => l.includes('updated:'))).toBe(false)
  })

  it('the account\'s switch counts there too: with the tools turned off none of them comes along', async () => {
    codexHeld = [{ id: WORK, name: 'Work', settingsLeftOut: ['tools'] }]
    there.set(THEIRS, file('model = "o3"\n[mcp_servers.standin]\ncommand = "stand-in"\n'))
    await run('codex-no-tools')
    expect(written()).toContain('model = "o3"')
    expect(written()).not.toContain('mcp_servers')
    codexHeld = CODEX_PROFILES
    ssh.calls.length = 0
    await run('codex-tools')
    expect(written()).toContain('[mcp_servers.standin]')
  })

  it('a helper installed there from an earlier build changes nothing: the script that writes is sent by the app at each start', async () => {
    const older = { ...MACHINE, helper: { ...MACHINE.helper, version: '0.0.1', folder: `0.0.1-${SHA.slice(0, 12)}` } } as RemoteMachineRecord
    plugIn({ findByTarget: () => older, get: () => older, list: () => [older], installId: () => INSTALL } as unknown as RemoteMachines)
    there.set(THEIRS, file('model = "o3"\n'))
    await run('codex-older-helper')
    expect(account().values).toHaveLength(13)
    expect(written()).toContain('model = "o3"')
  })
})
