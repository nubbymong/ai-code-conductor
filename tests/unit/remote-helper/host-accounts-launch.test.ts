/**
 * Sign in on this machine (plan 2.1.3-beta.20, section 3): a helper tab whose
 * config names an account, end to end against a FAKE host and a FakeHolder,
 * through remoteHelperPty (the PTY manager's one door to the helper).
 *
 * - 3.1.7: the config's account decides. Signed in in its own folder there:
 *   the CLI starts with that folder as its config folder (CLAUDE_CONFIG_DIR),
 *   and the folder is brought up to date first. Signed in as the machine's
 *   own sign-in: the CLI starts on the machine's own folder (no
 *   CLAUDE_CONFIG_DIR). Not signed in, signed in as another account (never
 *   used), or not read: no holder, no CLI; the tab says why and the renderer
 *   gets the typed reason. A config with no account: as before.
 * - 3.1.4: a sign-in tab makes the account's folder and runs the CLI's own
 *   sign-in in it, never on the usual path; its end reads the machine again
 *   and the renderer hears the account's state there.
 * - 3.1.8: Sign out at the app's door: its own folder only; the machine's own
 *   sign-in only once confirmed (Q5).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { accountsLeftText, adoptRemoteAccounts, forgetRemoteHelperTab, readRemoteAccounts, remoteAccountsState, remoteHelperFlowState, remoteHelperPty as remoteHelperDoor, remoteTabPaste, setRemoteHelperDeps, signOutForRemove, signOutRemoteAccount } from '../../../src/main/remote-helper'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { _resetTabLaunchAccountsForTest, initTabLaunchAccounts, launchAddressDigest, noteTabLaunch } from '../../../src/main/remote-helper/tab-launch-account'
import { BUNDLED_CONSOLE_UNUSABLE, HOLDER_LAUNCH_FAILED, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, remoteSessionId, tokenStartSpec } from '../../../src/main/remote-helper/session'
import { ANCHOR_HELD } from '../../../src/main/remote-helper/scripts'
import { _resetHostAccountsForTest, forgetHostAccounts, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import { RemoteMachines, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { createSetupTokens } from '../../../src/main/setup-token'
import { CLAUDE_SETUP_TOKEN } from '../../../src/main/providers/claude/setup-token'
import { machineStartRule } from '../../../src/renderer/utils/machineStart'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { IPC } from '../../../src/shared/ipc-channels'
import type { HostAccountNotice } from '../../../src/shared/host-accounts'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'
import { _resetRemoteSignInDoneForTest, onRemoteSignInDone } from '../../../src/main/account-web/remote-sign-in-done'
import { recordOutputReaders, entriesOf } from '../../helpers/session-output-readers'
import { adoptRun } from '../../../src/main/sessions/session-directory'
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
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
/** The same record as a Mac: its account folders are given to the CLI as they are (#862 names them on Linux only). */
const MAC: RemoteMachineRecord = { ...MACHINE, os: 'Darwin', arch: 'arm64', home: '/Users/dev' }
const PROFILES: HostProfile[] = [
  { id: 'profile-work', accountEmail: 'work@example.com', name: 'Work' },
  { id: 'profile-personal', accountEmail: 'personal@example.com', name: 'Personal' },
  { id: 'profile-side', accountEmail: 'side@example.com', name: 'Side' },
]
/** Final review, round 2 (F2-1): accounts a test adds to this computer's,
 *  and the account aliases the app's settings hold. */
let extraProfiles: HostProfile[] = []
let aliases: Record<string, string> | undefined
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [...PROFILES, ...extraProfiles] }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  // The Claude package's remote launch, its accounts listing this test's profiles.
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

type SignIn = { id?: Record<string, unknown>; cr?: Record<string, unknown> }
const signedIn = (email: string): SignIn => ({ id: { [K.identity]: email }, cr: { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 } })

let own: SignIn
let folders: Map<string, SignIn>
/** The install each folder's marker names; this test's own unless set. */
let owners: Map<string, string>
/** The records list mode prints: the sessions the helper keeps there. */
let kept: Array<Record<string, unknown>>
/** The device folder is gone there (an earlier Remove from elsewhere, or deleted by hand). */
let deviceGone: boolean
let ssh: FakeSsh
let holder: FakeHolder
let store = ''
let sent: Array<[string, unknown]>
let logs: string[]
let methods: Record<string, string>
/** Folders whose CLI sign-out there does not finish (it exits 1, or untoldExit); the folder still goes. */
let untold: Set<string>
/** The exit status an untold folder's sign-out gives (lane L8 part 2: 126, 127 and 124 are worded). */
let untoldExit = 1
/** Final review round 3 (F3-1): Remove's list stops after this many folders (null: it does not). */
let stopListAfter: number | null
/** A holder already runs for the tab's session: a hold answers as the real one does, with exit code 3. */
let heldAlready: boolean
/** #862: what the `account` script says of the folder's second name, when one was asked for (null: nothing). */
let linkAnswer: string | null
/** Plan 2.1.3-beta.32 L9: the accounts whose sign-in here ended signed in
 *  (remote-sign-in-done.ts: their sign-in window closes). */
let signInDone: string[]
const INSTALL = 'f'.repeat(32)
const OTHER_INSTALL = 'e'.repeat(32)
/** The owner of a folder with the marker of the builds before the install id was in it. */
const OLD = 'old'
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }
const ownerOf = (id: string): string => owners.get(id) ?? INSTALL

function accountsOut(n: string, install: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj?: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`); if (obj) lines.push(JSON.stringify(obj)) }
  field('own', 'id', own.id)
  field('own', 'cr', own.cr)
  for (const [id, f] of folders) {
    if (ownerOf(id) === OLD) lines.push(`AICC-FIELD ${n} ${id} old`)
    else if (ownerOf(id) !== install) { lines.push(`AICC-FIELD ${n} ${id} elsewhere`); continue }
    field(id, 'id', f.id)
    field(id, 'cr', f.cr)
  }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

/** A holder record as list mode prints it on Linux, kept until it is ended. */
function keptRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

/** The fake host: the account scripts change `folders` as the real ones do (each folder this install's or another's, by its marker); the rest as a host with one holder. */
function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  const install = c.values[2]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n, install) }
    case 'account': {
      const [, , , id, mode] = c.values
      let adopted: string | undefined
      if (folders.has(id) && ownerOf(id) === OLD) { owners.set(id, install); adopted = 'old' }
      if (folders.has(id) && ownerOf(id) !== install) {
        if (mode !== 'adopt') return { stdout: result(n, {}, 'refused account-folder-elsewhere') }
        owners.set(id, install)
        adopted = 'elsewhere'
      }
      if (!folders.has(id)) {
        if (mode !== 'make') return { stdout: result(n, { gone: 'yes' }) }
        folders.set(id, {})
        owners.set(id, install)
      }
      const link = c.values[11] !== '-' && mode !== 'adopt' && linkAnswer !== null ? { 'config-link': linkAnswer } : {}
      return { stdout: result(n, { ...(adopted ? { adopted } : {}), ...link }) }
    }
    case 'signout': {
      const [, , , kind, id] = c.values
      if (kind === 'list' && deviceGone) return { stdout: result(n, { device: 'gone' }) }
      if (kind === 'own') { own = {}; return { stdout: result(n, { logout: '0' }) } }
      if (kind === 'folder') {
        if (!folders.has(id)) return { stdout: result(n, { gone: 'yes' }) }
        if (ownerOf(id) !== install && ownerOf(id) !== OLD) return { stdout: result(n, {}, 'refused account-folder-elsewhere') }
      }
      const named = kind === 'list' ? (id === '-' ? [] : id.split(',')) : [id]
      const lines: string[] = []
      let removed = 0
      for (const x of named) {
        if (!folders.has(x) || (ownerOf(x) !== install && ownerOf(x) !== OLD)) continue
        if (kind === 'list' && stopListAfter !== null && removed === stopListAfter) return { stdout: `${lines.join('\n')}\nAICC-RESULT ${n} end refused account-folder-busy\n` }
        folders.delete(x)
        removed++
        lines.push(`AICC-RESULT ${n} out ${x} ${untold.has(x) ? untoldExit : 0}`, `AICC-RESULT ${n} removed ${x}`)
      }
      if (kind === 'list') for (const x of folders.keys()) lines.push(`AICC-RESULT ${n} ${ownerOf(x) === install ? 'left' : ownerOf(x) === OLD ? 'old' : 'elsewhere'} ${x}`)
      return { stdout: `${lines.join('\n')}${lines.length ? '\n' : ''}AICC-RESULT ${n} end ok\n` }
    }
    case 'list': {
      if (deviceGone) return { stdout: result(n, {}, 'refused device-folder-not-private') }
      return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: kept, removed: 0, skipped: 0 })}\n` }
    }
    case 'remove': return { stdout: deviceGone ? result(n, { gone: 'yes' }) : result(n, {}) }
    case 'hold': return heldAlready ? { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 } : { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
    // The anchored hold (a machine whose logind ends a login's processes), held open.
    case 'anchor': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 0 }
    case 'reads': return { stdout: result(n, { f0: `ok ${Buffer.from(JSON.stringify({ apiKeyHelper: '/bin/key', theme: 'dark' })).toString('hex')}` }) }
    case 'files': case 'unsession': return { stdout: result(n, {}) }
    default: return { code: 1 }
  }
}

function plugIn(machines?: RemoteMachines, extra: Partial<Parameters<typeof setRemoteHelperDeps>[0]> = {}): void {
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({ ...(aliases ? { accountAliases: aliases } : {}) }),
    machines: machines ?? ({ findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines),
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    profileSignIn: (id) => ({ email: PROFILES.find((p) => p.id === id)?.accountEmail, ...(methods[id] ? { method: methods[id] } : {}) }),
    ...extra,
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
const shown = (id: string) => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
const notices = () => sent.filter(([ch]) => ch === IPC.REMOTE_ACCOUNT_NOTICE).map(([, d]) => d as HostAccountNotice)

function start(id: string, extra: Record<string, unknown> = {}): IPty {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30)
  expect(pty, 'a tab through the helper, never the usual path').not.toBeNull()
  return pty as IPty
}

beforeEach(() => {
  registerProvider(provider)
  _resetHostAccountsForTest()
  store = mkdtempSync(join(tmpdir(), 'rh-acct-'))
  own = signedIn('work@example.com')
  folders = new Map([['profile-personal', signedIn('personal@example.com')], ['profile-side', signedIn('someone@example.org')]])
  owners = new Map()
  kept = []
  deviceGone = false
  methods = {}
  untold = new Set()
  untoldExit = 1
  stopListAfter = null
  linkAnswer = 'ok'
  heldAlready = false
  extraProfiles = []
  aliases = undefined
  sent = []
  logs = []
  signInDone = []
  _resetRemoteSignInDoneForTest()
  onRemoteSignInDone((id) => { signInDone.push(id) })
  plugIn()
})
afterEach(() => {
  _resetRemoteSignInDoneForTest()
  setRemoteHelperDeps(null)
  if (store) rmSync(store, { recursive: true, force: true })
  store = ''
})

describe('a launch on an account (3.1.7): the config\'s account decides', () => {
  it('signed in in its own folder: the folder is brought up to date, then the CLI starts with it as its config folder', async () => {
    const id = 'acct-folder'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['accounts', 'reads', 'field', 'account', 'hold', 'files', 'bridge'])
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/profile-personal/.claude')
    // The refresh: no folder made, its links and its settings copy, sanitised (no apiKeyHelper).
    const refresh = ssh.calls.find((c) => c.script === 'account') as ExecCall
    expect(refresh.values.slice(3, 5)).toEqual(['profile-personal', 'refresh'])
    // #862: the refresh, before the holder starts, gives the folder the name the CLI is started on.
    expect(refresh.values[11]).toBe('.claude')
    expect(JSON.parse(refresh.stdin.toString())).toEqual({ theme: 'dark' })
    // Its label is read from the folder's own .claude.json.
    expect(ssh.calls.find((c) => c.script === 'field')?.values.slice(5)).toEqual(['.aicc/accounts/profile-personal/.claude.json', 'oauthAccount.emailAddress'])
    // The session's own settings file carries the sanitised copy too.
    const files = (ssh.calls.find((c) => c.script === 'files') as ExecCall).stdin.toString()
    expect(files).toContain('"theme": "dark"')
    expect(files).not.toContain('apiKeyHelper')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // #862: the folder is given its second name by the refresh or the sign-in's make; where that did not give it one, the
  // start goes on as before, on the folder's own name.
  const PLAIN = '/home/dev/.aicc/accounts/profile-personal'
  const ownName = () => logs.filter((l) => l.includes('the CLI is given its folder on machine 01234567 by the folder\'s own name'))
  for (const [what, answer] of [['something else stands under the name', 'taken'], ['the link could not be made', 'failed'], ['the script says nothing of the link', null]] as const) {
    it(`${what}: the CLI is given the folder by its own name, the start goes on, and the log says so once for that folder`, async () => {
      linkAnswer = answer
      for (const id of ['acct-plain-1', 'acct-plain-2']) {
        const pty = start(id, { profileId: 'profile-personal' })
        await until(() => launchOf() !== null)
        expect(launchOf()?.env?.CLAUDE_CONFIG_DIR, id).toBe(PLAIN)
        pty.kill()
        forgetRemoteHelperTab(id)
      }
      expect(ssh.scripts().filter((s) => s === 'hold')).toHaveLength(2)
      expect(ownName()).toHaveLength(1)
      expect(ownName()[0]).toContain('profile-personal')
    })
  }

  it('a sign-in tab on a folder that could not be given its second name signs in under the folder\'s own name', async () => {
    linkAnswer = 'taken'
    folders.delete('profile-personal')
    const id = 'signin-plain'
    const pty = start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    expect(launchOf()?.argv?.slice(4, 7)).toEqual(['/usr/local/bin/claude', 'auth', 'login'])
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe(PLAIN)
    expect(ownName()).toHaveLength(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('the folder that has its second name: the CLI is given it, and nothing is logged of it', async () => {
    const id = 'acct-named'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe(`${PLAIN}/.claude`)
    expect(ownName()).toEqual([])
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('on a Mac nothing is named otherwise: the CLI is given the folder itself and no link is asked for (#862, Linux first)', async () => {
    plugIn({ findByTarget: () => MAC, get: () => MAC, list: () => [MAC], installId: () => INSTALL } as unknown as RemoteMachines)
    const id = 'acct-mac'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe('/Users/dev/.aicc/accounts/profile-personal')
    expect((ssh.calls.find((c) => c.script === 'account') as ExecCall).values[11]).toBe('-')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('signed in as the machine\'s own sign-in: the CLI starts on the machine\'s own folder, and no account folder is touched', async () => {
    const id = 'acct-own'
    const pty = start(id, { profileId: 'profile-work' })
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['accounts', 'reads', 'field', 'hold', 'files', 'bridge'])
    expect(launchOf()?.env).not.toHaveProperty('CLAUDE_CONFIG_DIR')
    expect(ssh.calls.find((c) => c.script === 'field')?.values.slice(5)).toEqual(['.claude.json', 'oauthAccount.emailAddress'])
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a config with no account: as before, the machine\'s own sign-in, nothing read for accounts', async () => {
    const id = 'acct-none'
    const pty = start(id)
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['reads', 'field', 'hold', 'files', 'bridge'])
    expect(launchOf()?.env).not.toHaveProperty('CLAUDE_CONFIG_DIR')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  for (const [what, profileId, state] of [
    ['not signed in there', 'profile-unsigned', 'not-signed-in'],
    ['its folder signed in as another account (never used)', 'profile-side', 'someone-else'],
  ] as const) {
    it(`${what}: no holder, no CLI; the tab says why and the renderer gets the typed reason`, async () => {
      const id = `acct-${state}`
      start(id, { profileId })
      await until(() => notices().length === 1 && shown(id).includes('started nothing'))
      await new Promise((r) => setTimeout(r, 50))
      expect(ssh.scripts()).toEqual(['accounts'])
      expect(launchOf()).toBeNull()
      const n = notices()[0]
      expect(n.kind).toBe('launch-refused')
      if (n.kind !== 'launch-refused') return
      expect(n.sessionId).toBe(id)
      expect(n.refusal).toMatchObject({ did: MACHINE.did, profileId, state, signedInThere: ['profile-work', 'profile-personal'] })
      if (state === 'someone-else') expect(n.refusal.identity).toBe('someone@example.org')
      expect(shown(id)).toContain(n.refusal.text)
      forgetRemoteHelperTab(id)
    })
  }

  it('a machine whose accounts do not read: nothing starts, and the reason says so', async () => {
    ssh.host = { answer: (c) => (c.script === 'accounts' ? { code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection timed out' } : answer(c)), bridge: () => holder.connect() }
    const id = 'acct-not-read'
    start(id, { profileId: 'profile-personal' })
    await until(() => notices().length === 1)
    expect(ssh.scripts()).toEqual(['accounts'])
    expect(notices()[0]).toMatchObject({ kind: 'launch-refused', refusal: { state: 'not-read' } })
    forgetRemoteHelperTab(id)
  })
})

describe('a sign-in tab (3.1.4)', () => {
  // Final review round 4 (F4-1): an account this computer no longer holds is
  // never given a folder or a sign-in on the machine.
  it('for an account this computer no longer holds makes nothing there and says so', async () => {
    const id = 'signin-not-held'
    start(id, { profileId: 'profile-notheld', remoteAccountSignIn: true })
    await until(() => shown(id).includes('could not start'))
    expect(shown(id)).toContain(signInNote('its account is no longer on this computer, so nothing was made or signed in there. Start a tab on an account signed in there.'))
    expect(ssh.scripts()).not.toContain('account')
    expect(folders.has('profile-notheld')).toBe(false)
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
    // Its end reads the machine as any sign-in tab does; the renderer has no wait on an account it does not hold.
    await until(() => notices().some((x) => x.kind === 'sign-in-ended'))
    expect(folders.has('profile-notheld')).toBe(false)
  })

  it('makes the account\'s folder, runs the CLI\'s own sign-in in it, and its end reads the machine and tells the renderer', async () => {
    folders.delete('profile-personal')
    const id = 'signin-tab'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    expect(ssh.scripts()).toEqual(['account', 'hold', 'bridge'])
    expect((ssh.calls[0]).values.slice(3)).toEqual(['profile-personal', 'make', '.claude', 'projects,memory,agents,skills,commands,plugins', 'CLAUDE.md', 'settings.json', 'keep', 'any', '.claude', '-'])
    expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/claude', 'auth', 'login', '--claudeai', '--email', 'personal@example.com'])
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/profile-personal/.claude')
    // As a plain SSH tab: the away clock, not kept.
    expect(ssh.calls.find((c) => c.script === 'hold')?.values[7]).toBe('away')
    // The sign-in signs in as someone else: the read after it marks it.
    folders.set('profile-personal', signedIn('someone@example.org'))
    holder.exitChild(0)
    await until(() => notices().length === 1)
    expect(notices()[0]).toEqual({ kind: 'sign-in-ended', sessionId: id, did: MACHINE.did, profileId: 'profile-personal', state: 'someone-else', identity: 'someone@example.org', exitCode: 0 })
    // 0, but as another account: the account's sign-in window stays.
    expect(signInDone).toEqual([])
    expect(ssh.scripts().slice(-1)).toEqual(['accounts'])
    forgetRemoteHelperTab(id)
    // The tab stayed (another account: it is reused), until it was closed: now it goes.
    expect(signInDone).toEqual(['profile-personal'])
  })

  // Plan 2.1.3-beta.32 (D49): the notice carries the code the sign-in
  // program ended with, so the renderer closes the tab only on 0 with the
  // account read signed in. -1: the link to its holder was lost.
  // A connection that drops a fourth time inside a minute is given up on
  // (helper-pty.ts REATTACH_TRIES): its terminal ends with LOST_EXIT_CODE.
  const loseLink = async (h: FakeHolder) => {
    for (let i = 0; i < 3; i++) {
      h.fallBehind()
      await until(() => h.attaches === i + 2)
    }
    h.fallBehind()
  }
  for (const [what, code, end] of [
    ['ended by itself with 0', 0, (h: FakeHolder) => h.exitChild(0)],
    ['ended by itself with 3', 3, (h: FakeHolder) => h.exitChild(3)],
    ['whose link to it is lost (-1)', -1, loseLink],
  ] as Array<[string, number, (h: FakeHolder) => void | Promise<void>]>) {
    it(`${what}: the sign-in-ended notice carries exit code ${code}`, async () => {
      const id = `signin-code-${code}`
      start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      try {
        await end(holder)
        await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
        const n = notices().find((x) => x.kind === 'sign-in-ended' && x.sessionId === id)
        expect(n).toEqual({ kind: 'sign-in-ended', sessionId: id, did: MACHINE.did, profileId: 'profile-personal', state: 'signed-in-here', exitCode: code })
        expect(logs.some((l) => l.includes(`${id}: after the sign-in of profile-personal on rocky.lan (exit ${code}), it reads signed-in-here`))).toBe(true)
        // Only 0 with the account signed in closes the account's sign-in window.
        expect(signInDone).toEqual(code === 0 ? ['profile-personal'] : [])
      } finally {
        forgetRemoteHelperTab(id)
      }
    })
  }

  // Plan 2.1.3-beta.32, the L9 recheck's NIT 2: the account's sign-in window
  // closed only when the sign-in ended 0 with the account signed in. A tab
  // closed before that, or a kept one ("Not signed in", "Not read") closed
  // later, left the window on the authorize or code page for a CLI that is
  // gone. A close (the renderer's kill, then main's forgetRemoteHelperTab,
  // not a Restart's) now closes it too, unless another sign-in tab of the
  // account is still there; a Restart keeps it for the tab's next start.
  // The tab is killed, then forgotten, as the renderer's kill reaches main
  // (pty-handlers.ts: killPty, then forgetRemoteHelperTab). The kill ends the
  // sign-in program, whose own end then reads the machine: each account's
  // folder is empty here, so that read says "not signed in" and its end
  // closes no window itself: a window closed below is the close's own.
  const closed = async (id: string, pty: IPty): Promise<void> => {
    pty.kill()
    forgetRemoteHelperTab(id)
    await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
  }
  describe('closing a sign-in tab closes the account\'s sign-in window (the L9 recheck\'s NIT 2)', () => {
    // Tabs a test opened and has not closed: a failed assertion must not leave
    // one live for the tests after it.
    const live = new Map<string, IPty>()
    const open = (id: string, extra: Record<string, unknown> = {}): IPty => {
      const pty = start(id, extra)
      live.set(id, pty)
      return pty
    }
    afterEach(() => {
      for (const [id, pty] of live) {
        try { pty.kill() } catch { /* already ended */ }
        forgetRemoteHelperTab(id)
      }
      live.clear()
    })
    it('a tab closed mid-sign-in: the window goes with it', async () => {
      folders.delete('profile-personal')
      const id = 'signin-close-live'
      const pty = open(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      expect(signInDone).toEqual([])
      await closed(id, pty)
      expect(signInDone).toEqual(['profile-personal'])
    })

    it('a kept tab that ended without the account signed in: the window stays while it stays, and goes when it is closed', async () => {
      folders.delete('profile-personal')
      const id = 'signin-close-kept'
      open(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      holder.exitChild(130)
      await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
      expect(notices().find((x) => x.sessionId === id)).toMatchObject({ state: 'not-signed-in', exitCode: 130 })
      expect(signInDone).toEqual([])
      forgetRemoteHelperTab(id)
      expect(signInDone).toEqual(['profile-personal'])
    })

    it('a Restart is no close: the window stays through it, and goes when the tab started again is closed', async () => {
      folders.delete('profile-personal')
      const id = 'signin-close-restart'
      const first = open(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      first.kill()
      forgetRemoteHelperTab(id, true)
      live.delete(id)
      await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
      expect(signInDone).toEqual([])
      const again = open(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      expect(signInDone).toEqual([])
      again.kill()
      forgetRemoteHelperTab(id)
      expect(signInDone).toEqual(['profile-personal'])
      await until(() => notices().filter((x) => x.kind === 'sign-in-ended' && x.sessionId === id).length === 2)
    })

    it('two sign-in tabs of one account: the window stays until the last is closed', async () => {
      folders.delete('profile-personal')
      const a = 'signin-close-two-a'
      const b = 'signin-close-two-b'
      const ptyA = open(a, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      const ptyB = open(b, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      await closed(a, ptyA)
      expect(signInDone).toEqual([])
      await closed(b, ptyB)
      expect(signInDone).toEqual(['profile-personal'])
    })

    it('another account\'s sign-in tab closed names only its own account', async () => {
      folders.delete('profile-personal')
      folders.delete('profile-side')
      const a = 'signin-close-own-a'
      const b = 'signin-close-own-b'
      const ptyA = open(a, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      const ptyB = open(b, { profileId: 'profile-side', remoteAccountSignIn: true })
      await until(() => launchOf() !== null)
      await closed(a, ptyA)
      expect(signInDone).toEqual(['profile-personal'])
      await closed(b, ptyB)
      expect(signInDone).toEqual(['profile-personal', 'profile-side'])
    })

    it('a tab that is no sign-in tab names no window when it is closed', async () => {
      const id = 'plain-tab-close'
      const pty = open(id, { profileId: 'profile-personal' })
      await until(() => launchOf() !== null)
      pty.kill()
      forgetRemoteHelperTab(id)
      expect(signInDone).toEqual([])
    })
  })

  // On a machine whose logind ends a login's
  // processes (KillUserProcesses yes), the one-shot hold's holder is gone 10 s
  // after its exec ends (P3), so a sign-in there could never finish. Its
  // holder starts from the anchored hold, as every other tab's there, and the
  // exec stays open until the sign-in ends.
  it('on a machine whose logind ends a login\'s processes: its holder from the anchored hold, never the one-shot hold, open until the sign-in ends', async () => {
    const on: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
    plugIn({ findByTarget: () => on, get: () => on, list: () => [on], installId: () => INSTALL } as unknown as RemoteMachines)
    folders.delete('profile-personal')
    const id = 'signin-anchored'
    const pty = start(id, { profileId: 'profile-personal', remoteAccountSignIn: true }) as IPty & { anchorPid?: number }
    await until(() => launchOf() !== null)
    try {
      expect(ssh.scripts()).toEqual(['account', 'anchor', 'bridge'])
      expect(ssh.scripts()).not.toContain('hold')
      const anchor = ssh.children[ssh.calls.findIndex((c) => c.script === 'anchor')]
      expect(anchor.exitCode).toBeNull()
      expect(pty.anchorPid).toBe(anchor.pid)
      expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/claude', 'auth', 'login', '--claudeai', '--email', 'personal@example.com'])
      expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: the sign-in of profile-personal on dev@rocky.lan:22`) && l.endsWith(', held by a connection kept open for it'))).toBe(true)
      // Its flow state says so, pushed and caught up.
      expect(sent.filter(([ch]) => ch === `ssh:flowState:${id}`).map(([, d]) => d)).toEqual([{ state: 'through-helper', anchored: true }])
      expect(remoteHelperFlowState(id)).toEqual({ state: 'through-helper', anchored: true })
      holder.exitChild(0)
      await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
      await until(() => anchor.exitCode !== null)
    } finally {
      forgetRemoteHelperTab(id)
    }
  })

  // 2.1.3-beta.26: a sign-in tab may
  // borrow a config that has a post-connect command (signInConfigFor); it
  // starts the CLI's own sign-in only, never that command.
  it('whose spawn carries a post-connect command starts the CLI\'s sign-in alone: no post-connect wrapper, and no command in its variables', async () => {
    folders.delete('profile-personal')
    const id = 'signin-post-command'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true, ssh: { ...SSH_TAB, postCommand: 'cd /srv/app && export AICC_E2E_MARK=from-command' } })
    await until(() => launchOf() !== null)
    try {
      expect(launchOf()?.argv).not.toContain(POST_CONNECT_CLI_WRAPPER)
      expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/claude', 'auth', 'login', '--claudeai', '--email', 'personal@example.com'])
      expect(launchOf()?.env).not.toHaveProperty(POST_CONNECT_ENV)
      expect(JSON.stringify(launchOf())).not.toContain('AICC_E2E_MARK')
    } finally {
      // Its end, as any sign-in tab's: nothing of it left running for the next test.
      holder.exitChild(0)
      await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
      forgetRemoteHelperTab(id)
    }
  })

  // The sign-in never runs the config's command, so
  // none of that command's reasons holds it back: a saved sudo password whose
  // sudo is in a script (sudoNotByName), and a command that opens a shell of
  // its own (postCommandOpens), each of which keeps a CLI tab off the helper.
  for (const [i, [name, more]] of ([
    ['a saved sudo password whose sudo is in a script', { postCommand: './bring-up.sh', sudoPassword: 'pw' }],
    ['a command that opens a shell of its own', { postCommand: 'tmux attach -t main' }],
  ] as Array<[string, Partial<SSHOptions>]>).entries()) {
    it(`whose config has ${name} starts the CLI's sign-in all the same`, async () => {
      folders.delete('profile-personal')
      const id = `signin-shape-${i}`
      start(id, { profileId: 'profile-personal', remoteAccountSignIn: true, ssh: { ...SSH_TAB, ...more } })
      await until(() => launchOf() !== null || shown(id).includes('Sign in on this machine did not start'))
      try {
        expect(shown(id)).not.toContain('Sign in on this machine did not start')
        expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/claude', 'auth', 'login', '--claudeai', '--email', 'personal@example.com'])
        expect(launchOf()?.env).not.toHaveProperty(POST_CONNECT_ENV)
      } finally {
        holder.exitChild(0)
        await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
        forgetRemoteHelperTab(id)
      }
    })
  }

  it('never takes the usual path: with no account named, or the helper not plugged in, it starts nothing and says why', async () => {
    start('signin-noacct', { remoteAccountSignIn: true })
    await until(() => shown('signin-noacct').includes('no account of this computer was named'))
    setRemoteHelperDeps(null)
    expect(remoteHelperPty(win, 'signin-nodeps', { ssh: SSH_TAB, profileId: 'profile-personal', remoteAccountSignIn: true }, 80, 24)).not.toBeNull()
    expect(ssh.scripts()).toEqual([])
  })
})

// Plan 2.1.3-beta.32, D49 end to end (the fixer round's NIT 8): main's own
// sign-in-ended notice, as signInPty sends it after its read, handed to the
// renderer's notice handler (what the preload passes on unchanged), closes
// the sign-in tab, or keeps it with its one reason line. The tab's view is
// stood in for by its record: ptyExited, as the view sets it at main's exit.
describe('a sign-in tab, main\'s notice through the renderer\'s handler (D49 end to end)', () => {
  type Renderer = {
    useSessionStore: typeof import('../../../src/renderer/stores/sessionStore').useSessionStore
    handleHostAccountNotice: typeof import('../../../src/renderer/stores/hostAccountsStore').handleHostAccountNotice
    listenForSpawnEnd: typeof import('../../../src/renderer/utils/spawnEndNotice').listenForSpawnEnd
  }
  const g = globalThis as { window?: unknown }
  let hadWindow = false
  let priorWindow: unknown
  let killed: string[]
  async function renderer(): Promise<Renderer> {
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    const { handleHostAccountNotice } = await import('../../../src/renderer/stores/hostAccountsStore')
    const { listenForSpawnEnd } = await import('../../../src/renderer/utils/spawnEndNotice')
    return { useSessionStore, handleHostAccountNotice, listenForSpawnEnd }
  }
  beforeEach(() => {
    hadWindow = 'window' in g
    priorWindow = g.window
    killed = []
    g.window = { electronAPI: { pty: { kill: (id: string) => { killed.push(id) } } } }
  })
  afterEach(() => {
    if (hadWindow) g.window = priorWindow
    else delete g.window
  })
  /** The renderer's own record of the sign-in tab openHostSignInTab makes, its run ended. */
  const signInTabRecord = (id: string) => ({
    id, label: 'Sign in on Rocky: Personal', workingDirectory: '', model: '', color: '#89B4FA', status: 'idle', createdAt: 1,
    sessionType: 'ssh', shellOnly: true, transient: true, provider: 'claude', profileId: 'profile-personal', remoteAccountSignIn: true,
    sshConfig: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }, ptyExited: true,
  })

  it('0, and the machine then reads the account signed in: the tab closes', async () => {
    const r = await renderer()
    folders.delete('profile-personal')
    const id = 'signin-joined-0'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    folders.set('profile-personal', signedIn('personal@example.com'))
    holder.exitChild(0)
    await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
    const n = notices().find((x) => x.kind === 'sign-in-ended' && x.sessionId === id) as HostAccountNotice
    r.useSessionStore.setState({ sessions: [signInTabRecord(id) as never] })
    r.handleHostAccountNotice(n)
    expect(r.useSessionStore.getState().sessions.some((s) => s.id === id)).toBe(false)
    expect(killed).toContain(id)
    forgetRemoteHelperTab(id)
  })

  it('130 (Ctrl+C), the account not signed in there: the tab stays, with "Not signed in"', async () => {
    const r = await renderer()
    folders.delete('profile-personal')
    const id = 'signin-joined-130'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    holder.exitChild(130)
    await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
    const n = notices().find((x) => x.kind === 'sign-in-ended' && x.sessionId === id) as HostAccountNotice
    r.useSessionStore.setState({ sessions: [signInTabRecord(id) as never] })
    const lines: Array<string | null> = []
    const stop = r.listenForSpawnEnd(id, (l) => { lines.push(l) })
    try {
      r.handleHostAccountNotice(n)
      expect(r.useSessionStore.getState().sessions.some((s) => s.id === id)).toBe(true)
      expect(lines).toEqual(['\x1b[90m[Not signed in]\x1b[0m'])
      expect(killed).toEqual([])
    } finally {
      stop()
      forgetRemoteHelperTab(id)
    }
  })
})

describe('Sign out at the app\'s door (3.1.8, Q5)', () => {
  it('its own folder only; the machine\'s own sign-in only once confirmed, naming it so; the state after it', async () => {
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-personal' })
    expect(r).toMatchObject({ ok: true, signedOutWithService: true, state: 'not-signed-in' })
    expect([...folders.keys()]).toEqual(['profile-side'])
    expect(ssh.scripts()).toEqual(['list', 'accounts', 'signout', 'accounts'])
    // Work is the machine's own sign-in: nothing runs until the user confirms.
    const ask = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-work' })
    expect(ask).toMatchObject({ ok: false, needsConfirm: 'machine-own', state: 'machine-own' })
    expect(ask.message).toMatch(/machine's own sign-in/)
    expect(ssh.scripts().filter((s) => s === 'signout')).toHaveLength(1)
    const done = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-work', confirmMachineOwn: true })
    expect(done).toMatchObject({ ok: true, signedOutWithService: true, state: 'not-signed-in' })
    expect(ssh.calls.filter((c) => c.script === 'signout').map((c) => c.values.slice(3, 5))).toEqual([['folder', 'profile-personal'], ['own', '-']])
    // A folder signed in as another account is signed out by its own folder, no question asked.
    expect(await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-side' })).toMatchObject({ ok: true, state: 'not-signed-in' })
    expect(folders.size).toBe(0)
    // The page's list: the last read, no exec.
    const before = ssh.calls.length
    const state = await remoteAccountsState()
    expect(ssh.calls.length).toBe(before)
    expect(state.machines[0].accounts.map((a) => a.state)).toEqual(['not-signed-in', 'not-signed-in', 'not-signed-in'])
  })

  it('refused while a tab on that account runs there', async () => {
    const id = 'acct-busy'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-personal' })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Close it, then sign out/)
    expect(folders.has('profile-personal')).toBe(true)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('MINOR-3: refused while the helper keeps a session there that no open tab shows; an open tab on another account does not stop it', async () => {
    const away = new FakeHolder(remoteSessionId('left-running'), 'left-running', store)
    kept = [keptRecord(away)]
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-personal' })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/no open tab shows/)
    expect(ssh.scripts()).toEqual(['list'])
    expect(folders.has('profile-personal')).toBe(true)
    // A tab on Work (the machine's own sign-in) is open there: its holder is listed, and is known not to use Personal's folder.
    kept = []
    const id = 'acct-work-open'
    const pty = start(id, { profileId: 'profile-work' })
    await until(() => launchOf() !== null)
    kept = [keptRecord(holder)]
    const ok = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-personal' })
    expect(ok).toMatchObject({ ok: true, state: 'not-signed-in' })
    expect(folders.has('profile-personal')).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('MINOR-4: the machine\'s own sign-in with a folder of the account left there asks first, then signs the machine\'s own out and removes that folder too', async () => {
    folders.set('profile-work', { id: { [K.identity]: 'work@example.com' } })
    const ask = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-work' })
    expect(ask).toMatchObject({ ok: false, needsConfirm: 'machine-own', state: 'machine-own' })
    expect(ssh.scripts().filter((s) => s === 'signout')).toEqual([])
    expect(folders.has('profile-work')).toBe(true)
    const done = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-work', confirmMachineOwn: true })
    expect(done).toMatchObject({ ok: true, signedOutWithService: true, state: 'not-signed-in' })
    expect(done.message).toMatch(/own sign-in \(Work\)\. A folder of Work left there was removed too/)
    expect(ssh.calls.filter((c) => c.script === 'signout').map((c) => c.values.slice(3, 5))).toEqual([['own', '-'], ['folder', 'profile-work']])
    expect(folders.has('profile-work')).toBe(false)
    expect(own).toEqual({})
  })
})

/** The machine list itself, its records in memory, with Remove's account steps wired as main wires them. */
function realMachines(): RemoteMachines {
  let stored: unknown = { v: 1, installId: INSTALL, machines: [MACHINE] }
  // The fake ssh plugIn makes below, whichever it is when an exec runs.
  const runner = {
    spawn: ((...a: Parameters<FakeSsh['spawn']>) => ssh.spawn(...a)) as FakeSsh['spawn'],
    version: () => ssh.version(),
    sshPath: () => ssh.sshPath(),
    env: () => ssh.env(),
  }
  const list = new RemoteMachines({
    runner,
    store: { read: () => stored, write: (v: unknown) => { stored = JSON.parse(JSON.stringify(v)) } },
    bundled: async () => ({ ok: false, why: 'none in this test' }),
    inUse: () => 0,
    log: (m) => logs.push(m),
    signOutAccounts: signOutForRemove,
    accountsLeft: accountsLeftText,
    forgotten: forgetHostAccounts,
  })
  plugIn(list)
  return list
}

describe('Remove, with its account steps (3.1.8; fix round MAJOR-1 and MAJOR-2)', () => {
  it('MAJOR-1: signs out only this computer\'s folders, each named; another computer\'s folder on the same login stays, and the answer says so', async () => {
    plugIn()
    const list = realMachines()
    folders.set('profile-theirs', signedIn('theirs@example.com'))
    owners.set('profile-theirs', OTHER_INSTALL)
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(ssh.scripts()).toEqual(['list', 'signout', 'remove'])
    expect(ssh.calls[1].values.slice(3, 5)).toEqual(['list', 'profile-work,profile-personal,profile-side'])
    expect([...folders.keys()]).toEqual(['profile-theirs'])
    expect(r.message).toMatch(/Signed out Personal and Side there first\./)
    expect(r.message).toMatch(/One account folder there is used by the app on another computer, and was left as it is\./)
    expect(list.list()).toEqual([])
  })

  it('MAJOR-2: a machine whose device folder is already gone is removed as beta.19 removed it, naming what stays signed in there', async () => {
    plugIn()
    const list = realMachines()
    deviceGone = true
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(ssh.scripts()).toEqual(['list', 'signout', 'remove'])
    expect(r.message).toMatch(/^Removed the session helper from Rocky/)
    expect(r.message).toMatch(/has not read which accounts are signed in/)
    expect(list.list()).toEqual([])
    expect([...folders.keys()]).toEqual(['profile-personal', 'profile-side'])
  })
})

// Final review, round 2 (F2-1): the Machines page shows main's answers to a
// row's Sign out and to Remove word for word as its notice
// (RemoteMachinesSection.tsx), so main names each account of this computer
// as the card does: its name, else its alias (the app's settings), else its
// email, else "an account with no name", with a capital where that starts a
// sentence. A tab's note names it so too. Round 3 (F3-1): a folder of an
// account this computer does not hold is named "an account no longer on this
// computer" (the describe after this one), never by its profile id.
describe('final review round 2 (F2-1): main\'s answers name accounts as the Machines card does', () => {
  const ROCKY = 'Rocky (dev@rocky.lan:22)'
  const END = 'in your Claude account settings on claude.ai'
  beforeEach(() => {
    extraProfiles = [{ id: 'profile-blank' }, { id: 'profile-lab', accountEmail: 'Lab@Example.com' }]
    aliases = { 'lab@example.com': 'Lab' }
    folders.set('profile-blank', signedIn('blank@example.com'))
    folders.set('profile-lab', signedIn('lab@example.com'))
  })

  it('a row\'s Sign out: an account with no name, and one known by its alias', async () => {
    expect((await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-blank' })).message).toBe(`Signed an account with no name out on ${ROCKY}, and removed its folder there.`)
    expect((await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-blank' })).message).toBe(`An account with no name is not signed in on ${ROCKY}.`)
    untold.add('profile-lab')
    expect((await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-lab' })).message).toBe(`Removed the sign-in of Lab from ${ROCKY}. Claude Code's sign-out there did not finish (it exited 1), so to end that sign-in everywhere, sign it out ${END}.`)
  })

  // Lane L8 part 2 (step L8.1): a Windows machine's sign-out gives 126 when
  // the CLI it found could not be started (a .cmd whose path cmd.exe would
  // read, or a start that fails); 127 and 124 are the sh table's too.
  it('a sign-out that did not finish says why: not found (127), not started (126), past 60 s (124), any other exit', async () => {
    untold.add('profile-lab')
    const said = async (code: number): Promise<string> => {
      untoldExit = code
      folders.set('profile-lab', signedIn('lab@example.com'))
      return (await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-lab' })).message
    }
    const end = (why: string): string => `Removed the sign-in of Lab from ${ROCKY}. Claude Code's sign-out there did not finish (${why}), so to end that sign-in everywhere, sign it out ${END}.`
    expect(await said(127)).toBe(end('Claude Code was not found there'))
    expect(await said(126)).toBe(end('Claude Code could not be started there'))
    expect(await said(124)).toBe(end('it did not finish within 60 s'))
    expect(await said(3)).toBe(end('it exited 3'))
  })

  it('Remove: the accounts it signed out, and the one whose sign-out there did not finish', async () => {
    plugIn()
    const list = realMachines()
    untold.add('profile-lab')
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. Signed out Personal, Side and an account with no name there first. Removed the sign-in of Lab from it; Claude Code's sign-out there did not finish for it, so end that sign-in ${END}.`)
  })

  it('Remove: a sentence that an account with no name starts takes a capital', async () => {
    plugIn()
    const list = realMachines()
    owners.set('profile-blank', OTHER_INSTALL)
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toContain(' An account with no name: its folder there carries another install\'s mark, and may be this computer\'s own from an earlier install of the app; it was left as it is.')
  })

  it('Remove, the device folder already gone: what stays signed in there, by the last read', async () => {
    plugIn()
    const list = realMachines()
    folders.delete('profile-personal')
    folders.delete('profile-side')
    await readRemoteAccounts([MACHINE.did])
    deviceGone = true
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. An account with no name and Lab stay signed in on ${ROCKY} until you sign them out there, or end those sign-ins ${END}.`)
  })

  it('a tab on an account not signed in there: its note names it by its alias, and one with no name with a capital', async () => {
    folders.delete('profile-lab')
    folders.delete('profile-blank')
    start('f2-lab', { profileId: 'profile-lab' })
    await until(() => notices().length === 1 && shown('f2-lab').includes('started nothing'))
    const lab = notices()[0]
    expect(lab.kind === 'launch-refused' && lab.refusal.text).toMatch(/^Lab is not signed in on /)
    forgetRemoteHelperTab('f2-lab')
    start('f2-blank', { profileId: 'profile-blank' })
    await until(() => notices().length === 2 && shown('f2-blank').includes('started nothing'))
    const blank = notices()[1]
    expect(blank.kind === 'launch-refused' && blank.refusal.text).toMatch(/^An account with no name is not signed in on /)
    forgetRemoteHelperTab('f2-blank')
  })

  // F2-2: main's Adopt sentence reaches the app log only when some id was not adopted.
  it('Adopt: main\'s sentence, which the app log keeps when some id was not adopted, names them so too', async () => {
    owners.set('profile-lab', OTHER_INSTALL)
    owners.set('profile-blank', OTHER_INSTALL)
    await readRemoteAccounts([MACHINE.did])
    folders.delete('profile-blank')
    const r = await adoptRemoteAccounts({ did: MACHINE.did, profileIds: ['profile-lab', 'profile-blank'] })
    expect(r).toMatchObject({ ok: false, adopted: ['profile-lab'], notAdopted: [{ profileId: 'profile-blank' }] })
    expect(r.message).toBe('Adopted Lab: its folder there is this computer\'s now. Not adopted: an account with no name: the account\'s folder on rocky.lan is not there any more.')
    expect(logs).toContain(`[remote-helper] Adopt on rocky.lan: profile-lab (${r.message})`)
  })
})

// Final review, round 3 (F3-1): a folder on the machine of an account this
// computer no longer holds (a read's `others`, or a folder of this install
// Remove's list did not name) is named as the Machines card names it, "an
// account no longer on this computer", or counted ("2 accounts no longer on
// this computer"), never by its profile id; and every list main writes is
// joined as the card joins it ("A, B and C").
describe('final review round 3 (F3-1): folders of accounts this computer no longer holds, and how lists join', () => {
  const ROCKY = 'Rocky (dev@rocky.lan:22)'
  const END = 'in your Claude account settings on claude.ai'
  beforeEach(() => {
    extraProfiles = [{ id: 'profile-blank' }]
    folders.set('profile-blank', signedIn('blank@example.com'))
  })

  it('Remove: the one it signed out is named so, after the accounts it holds, joined by "and"', async () => {
    plugIn()
    const list = realMachines()
    folders.set('profile-gone', signedIn('gone@example.com'))
    const [read] = await readRemoteAccounts([MACHINE.did])
    expect(read.others).toEqual(['profile-gone'])
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. Signed out Personal, Side, an account with no name and an account no longer on this computer there first.`)
    expect([...folders.keys()]).toEqual([])
  })

  it('Remove: several are counted, in what it signed out and in what did not finish', async () => {
    plugIn()
    const list = realMachines()
    for (const id of ['profile-gone', 'profile-gone2', 'profile-gone3']) folders.set(id, signedIn(`${id}@example.com`))
    await readRemoteAccounts([MACHINE.did])
    untold.add('profile-blank')
    untold.add('profile-gone3')
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. Signed out Personal, Side and 2 accounts no longer on this computer there first. Removed the sign-ins of an account with no name and an account no longer on this computer from it; Claude Code's sign-out there did not finish for them, so end those sign-ins ${END}.`)
    expect(r.message).not.toMatch(/profile-/)
  })

  it('Remove, the device folder already gone: what stays signed in there names it so, and counts several', async () => {
    plugIn()
    const list = realMachines()
    folders.set('profile-gone', signedIn('gone@example.com'))
    await readRemoteAccounts([MACHINE.did])
    deviceGone = true
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. Personal, Side, an account with no name and an account no longer on this computer stay signed in on ${ROCKY} until you sign them out there, or end those sign-ins ${END}.`)
  })

  it('Remove, the device folder already gone, only such folders there: counted, with "stay"', async () => {
    plugIn()
    const list = realMachines()
    folders.clear()
    folders.set('profile-gone', signedIn('gone@example.com'))
    folders.set('profile-gone2', signedIn('gone2@example.com'))
    await readRemoteAccounts([MACHINE.did])
    deviceGone = true
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toBe(`Removed the session helper from ${ROCKY}. 2 accounts no longer on this computer stay signed in on ${ROCKY} until you sign them out there, or end those sign-ins ${END}.`)
  })

  it('Remove that stops: what it signed out first is named and counted as the rest', async () => {
    plugIn()
    const list = realMachines()
    folders.clear()
    for (const id of ['profile-personal', 'profile-blank', 'profile-gone', 'profile-gone2']) folders.set(id, signedIn(`${id}@example.com`))
    await readRemoteAccounts([MACHINE.did])
    stopListAfter = 3
    const r = await list.remove(MACHINE.did)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/^Nothing more was removed: the accounts signed in on Rocky \(dev@rocky\.lan:22\) could not all be signed out \(.+\)\. Signed out first: Personal, an account with no name and an account no longer on this computer\.$/)
    expect([...folders.keys()]).toEqual(['profile-gone2'])
  })

  it('Remove: folders of another install all for this computer\'s accounts are named and joined by "and"', async () => {
    plugIn()
    const list = realMachines()
    owners.set('profile-personal', OTHER_INSTALL)
    owners.set('profile-blank', OTHER_INSTALL)
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toContain(' Personal and an account with no name: their folders there carry another install\'s mark, and may be this computer\'s own from an earlier install of the app; they were left as they are. To sign them out from here, add the machine again and choose Adopt on the machine in each account\'s Machines row on the Accounts page; or sign them out on that machine.')
  })

  it('Remove: a folder of this install that no read found is named so, and left', async () => {
    plugIn()
    const list = realMachines()
    folders.set('profile-gone', signedIn('gone@example.com'))
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toContain(` An account no longer on this computer stays signed in there: sign it out there, or end that sign-in ${END}.`)
    expect(r.message).not.toContain('profile-gone')
    expect([...folders.keys()]).toEqual(['profile-gone'])
  })

  it('a row\'s Sign out of such a folder names it so', async () => {
    folders.set('profile-gone', signedIn('gone@example.com'))
    const r = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-gone' })
    expect(r.message).toBe(`Signed an account no longer on this computer out on ${ROCKY}, and removed its folder there.`)
    expect(folders.has('profile-gone')).toBe(false)
  })

  it('a tab on an account this computer does not hold: its note names it so, and offers the accounts signed in there', async () => {
    start('f3-gone', { profileId: 'profile-gone' })
    await until(() => notices().length === 1 && shown('f3-gone').includes('started nothing'))
    const n = notices()[0]
    expect(n.kind === 'launch-refused' && n.refusal.text).toBe(`This tab is on an account no longer on this computer, so it started nothing. Start it on an account that is signed in on ${ROCKY}.`)
    expect(n.kind === 'launch-refused' && n.refusal.signedInThere).toEqual(['profile-work', 'profile-personal'])
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab('f3-gone')
  })

  // Final review round 3 (F3-3): a full Adopt's log line names the ids it
  // adopted and nothing more; main's sentence goes there only when some id
  // was not adopted (the F2-2 test above).
  it('Adopt: its names joined by "and"; a full Adopt logs only the ids', async () => {
    extraProfiles = [{ id: 'profile-blank' }, { id: 'profile-lab', accountEmail: 'Lab@Example.com' }]
    aliases = { 'lab@example.com': 'Lab' }
    folders.set('profile-lab', signedIn('lab@example.com'))
    owners.set('profile-lab', OTHER_INSTALL)
    owners.set('profile-blank', OTHER_INSTALL)
    await readRemoteAccounts([MACHINE.did])
    const r = await adoptRemoteAccounts({ did: MACHINE.did, profileIds: ['profile-lab', 'profile-blank'] })
    expect(r).toMatchObject({ ok: true, adopted: ['profile-lab', 'profile-blank'] })
    expect(r.message).toBe('Adopted Lab and an account with no name: their folders there are this computer\'s now.')
    expect(logs.filter((l) => l.startsWith('[remote-helper] Adopt on '))).toEqual(['[remote-helper] Adopt on rocky.lan: profile-lab, profile-blank'])
  })
})

// A sign-in tab's whole note, as its terminal shows it.
const signInNote = (text: string) => `[This tab could not start through the session helper on rocky.lan: ${text}]`
// Phase 5 round 5 (R5-1): a sign-in tab on a folder with another install's
// mark, the machine not read yet: its own steps only, so it names Check once
// and adds no second "Press Check ... Sign in on this machine again".
const NOT_READ_NOTE = signInNote('the account\'s folder on rocky.lan carries another install\'s mark, and nothing of it was changed. Press Check on the Machines page: if it may be this computer\'s own from an earlier install, choose Adopt on the machine in the account\'s Machines row on the Accounts page, then Sign in on this machine again; if it is the app\'s on another computer, sign it in there from that computer.')
const checks = (text: string) => text.split('Press Check on the Machines page').length - 1

describe('fix round: the sign-in method, a kept session\'s attach, and the notes (MINOR-5, NIT-8, NIT-11)', () => {
  it('MINOR-5: a sign-in tab signs in by the account\'s own method', async () => {
    methods['profile-personal'] = 'sso'
    folders.delete('profile-personal')
    const id = 'signin-sso'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    expect(launchOf()?.argv?.slice(4)).toEqual(['/usr/local/bin/claude', 'auth', 'login', '--sso', '--email', 'personal@example.com'])
    holder.exitChild(0)
    await until(() => notices().length === 1)
    forgetRemoteHelperTab(id)
  })

  it('NIT-8: an attach to a session kept for the tab is never stopped by its account\'s read: it attaches and launches nothing, with no notice', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    const id = 'kept-unsigned'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    kept = [keptRecord(holder)]
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-unsigned' }, 100, 30) as IPty
    expect(pty).not.toBeNull()
    await until(() => holder.attaches > 0)
    expect(ssh.scripts()).toEqual(['accounts', 'list', 'bridge'])
    expect(notices()).toEqual([])
    expect(holder.launch).toEqual({ t: 'term.launch' })
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('2.1.3-beta.21: that attach reads no host file, so it gives no paste key (never Ctrl+V unread) and its image paste is not available yet', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    const id = 'kept-unsigned-paste'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    kept = [keptRecord(holder)]
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-unsigned' }, 100, 30) as IPty
    await until(() => holder.attaches > 0)
    expect(ssh.scripts()).not.toContain('reads')
    const tab = remoteTabPaste(id)
    expect(tab).not.toBeNull()
    expect(tab!.key).toBeUndefined()
    expect(tab!.standIn).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // #862: a session an earlier version started under the folder's own name, taken over by this one: nothing is launched
  // again, and the tab's account is read from the same folder, whichever name the running CLI was given.
  it('a kept session started under the account folder\'s own name is attached to, and its account is read from that folder', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    const id = 'kept-earlier-name'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    const earlier = { t: 'term.launch', env: { CLAUDE_CONFIG_DIR: '/home/dev/.aicc/accounts/profile-personal' } }
    holder.launch = earlier
    holder.child = 'running'
    kept = [keptRecord(holder)]
    heldAlready = true
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-personal' }, 100, 30) as IPty
    await until(() => holder.attaches > 0)
    expect(holder.launch).toBe(earlier)
    expect(notices()).toEqual([])
    expect(ssh.calls.find((c) => c.script === 'field')?.values.slice(5)).toEqual(['.aicc/accounts/profile-personal/.claude.json', 'oauthAccount.emailAddress'])
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('NIT-8: with no kept session to attach to, the same read still starts nothing', async () => {
    const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
    plugIn({ findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines)
    const id = 'kept-none'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-unsigned' }, 100, 30)
    await until(() => notices().length === 1)
    expect(ssh.scripts()).toEqual(['accounts', 'list'])
    expect(notices()[0]).toMatchObject({ kind: 'launch-refused', refusal: { state: 'not-signed-in' } })
    forgetRemoteHelperTab(id)
  })

  it('NIT-11: a sign-in tab that could not start names its own next step, never the usual SSH path', async () => {
    owners.set('profile-personal', OTHER_INSTALL)
    const id = 'signin-elsewhere'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => shown(id).includes('could not start'))
    // R5-1 (round 5): the whole note, its own next steps only.
    expect(shown(id)).toContain(NOT_READ_NOTE)
    expect(checks(shown(id))).toBe(1)
    expect(shown(id)).not.toMatch(/usual SSH path/)
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
  })
})

// Round 2 (R1): an old-marker folder of an account this computer does not
// hold, and this computer's own folders after its install id changed.
describe('round 2 (R1): Remove and a launch name folders of an earlier build or install', () => {
  it('Remove names an old-marker folder of an account this computer does not hold, and says folders of another install all named by this computer\'s accounts may be its own', async () => {
    plugIn()
    const list = realMachines()
    folders.set('profile-gone', signedIn('gone@example.com'))
    owners.set('profile-gone', OLD)
    owners.set('profile-personal', OTHER_INSTALL)
    const r = await list.remove(MACHINE.did)
    expect(r.ok, r.message).toBe(true)
    expect(r.message).toMatch(/Signed out Side there first\./)
    // Final review round 3 (F3-1): named as every surface names an account this computer does not hold.
    expect(r.message).toContain(' The folder an earlier build of the app made there for an account no longer on this computer stays signed in there as it is: sign it out there, or end that sign-in in your Claude account settings on claude.ai.')
    expect(r.message).not.toContain('profile-gone')
    expect(r.message).toMatch(/Personal: its folder there carries another install's mark, and may be this computer's own from an earlier install of the app; it was left as it is\./)
    expect(r.message).toContain(' To sign it out from here, add the machine again and choose Adopt on the machine in the account\'s Machines row on the Accounts page; or sign it out on that machine.')
    expect([...folders.keys()]).toEqual(['profile-personal', 'profile-gone'])
  })

  it('a launch on an account whose folder there carries another install\'s mark starts nothing, and the refusal offers Adopt; Adopt then makes it this computer\'s and the tab starts', async () => {
    owners.set('profile-personal', OTHER_INSTALL)
    const id = 'acct-adoptable'
    start(id, { profileId: 'profile-personal' })
    await until(() => notices().length === 1)
    const n = notices()[0]
    expect(n).toMatchObject({ kind: 'launch-refused', refusal: { state: 'not-signed-in', adoptable: true } })
    expect(n.kind === 'launch-refused' && n.refusal.text).toMatch(/choose Adopt on the machine in the account's Machines row on the Accounts page/)
    expect(ownerOf('profile-personal')).toBe(OTHER_INSTALL)
    forgetRemoteHelperTab(id)
    const adopted = await adoptRemoteAccounts({ did: MACHINE.did, profileIds: ['profile-personal'] })
    expect(adopted).toMatchObject({ ok: true, adopted: ['profile-personal'] })
    expect(ownerOf('profile-personal')).toBe(INSTALL)
    const id2 = 'acct-adopted'
    const pty = start(id2, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/profile-personal/.claude')
    pty.kill()
    forgetRemoteHelperTab(id2)
  })

  it('a sign-in tab never makes over a folder with another install\'s mark: it says Adopt is the way', async () => {
    owners.set('profile-personal', OTHER_INSTALL)
    const id = 'signin-adoptable'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => shown(id).includes('could not start'))
    // R5-1 (round 5): pinned whole; Check is named once.
    expect(shown(id)).toContain(NOT_READ_NOTE)
    expect(checks(shown(id))).toBe(1)
    expect(ownerOf('profile-personal')).toBe(OTHER_INSTALL)
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
  })
})

// Phase 5 round 4 (R4-2): a sign-in tab's note on a folder with another
// install's mark follows the one Adopt rule, from the machine's last read:
// read the machine first (as a Check does), then start the sign-in tab.
describe('round 4 (R4-2): a sign-in tab\'s note follows the machine\'s last read', () => {
  const note = signInNote

  // R5-1 (round 5): its own steps only. The Adopt dialog reads the machine
  // again, so the note asks for no Check after Adopt.
  it('every such folder there is for this computer\'s accounts: the note offers Adopt', async () => {
    owners.set('profile-personal', OTHER_INSTALL)
    const [read] = await readRemoteAccounts([MACHINE.did])
    expect(read).toMatchObject({ elsewhere: ['profile-personal'], mayBeEarlierInstall: true })
    const id = 'signin-earlier'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => shown(id).includes('could not start'))
    expect(shown(id)).toContain(note('the account\'s folder on rocky.lan carries another install\'s mark, and nothing of it was changed. It may be this computer\'s own from an earlier install of the app: if so, choose Adopt on the machine in the account\'s Machines row on the Accounts page, then choose Sign in on this machine again.'))
    expect(checks(shown(id))).toBe(0)
    expect(ownerOf('profile-personal')).toBe(OTHER_INSTALL)
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
  })

  it('another such folder there is for an account this computer does not hold: the note says another computer\'s, and offers no Adopt', async () => {
    owners.set('profile-personal', OTHER_INSTALL)
    folders.set('profile-theirs', signedIn('theirs@example.com'))
    owners.set('profile-theirs', OTHER_INSTALL)
    const [read] = await readRemoteAccounts([MACHINE.did])
    expect(read).toMatchObject({ elsewhere: ['profile-personal', 'profile-theirs'], mayBeEarlierInstall: false })
    const id = 'signin-theirs'
    start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => shown(id).includes('could not start'))
    // Its own steps only: a sign-in from here cannot help, so the note adds no Sign in on this machine.
    expect(shown(id)).toContain(note('the account\'s folder on rocky.lan is used by the app on another computer, and nothing of it was changed. Sign it in there from that computer, or start a tab on an account signed in there.'))
    expect(shown(id)).not.toMatch(/Adopt/)
    expect(shown(id)).not.toMatch(/Sign in on this machine/)
    expect(ownerOf('profile-personal')).toBe(OTHER_INSTALL)
    expect(launchOf()).toBeNull()
    forgetRemoteHelperTab(id)
  })
})

// beta.33 lane S1: a sign-in tab through the session helper is one of the tab
// kinds whose output goes through the one output pipeline
// (src/main/session-output.ts): once to the window, counted once, and fed to
// the Watchdog once, as a local sign-in tab's output always was (here it had
// been counted, never fed; the feed is a no-op, as no sign-in tab is armed).
// No run screen: a sign-in runs no session.
describe('a sign-in tab\'s output: once to the window, counted once, fed once (one output pipeline)', () => {
  let readers: ReturnType<typeof recordOutputReaders> | null = null
  afterEach(() => { readers?.restore(); readers = null })

  it('what the sign-in program prints reaches the tab once, counted once and fed once', async () => {
    const id = 'signin-output-once'
    readers = recordOutputReaders()
    const pty = start(id, { profileId: 'profile-personal', remoteAccountSignIn: true })
    await until(() => launchOf() !== null)
    holder.output('Paste code here if prompted > ')
    await until(() => shown(id).includes('Paste code here'))
    const chunks = sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d))
    expect(chunks.join('')).toBe('Paste code here if prompted > ')
    expect(entriesOf(readers.counted, id)).toEqual(chunks.map((c) => c.length))
    expect(entriesOf(readers.fed, id)).toEqual(chunks)
    pty.kill()
    forgetRemoteHelperTab(id)
    await until(() => notices().some((x) => x.kind === 'sign-in-ended' && x.sessionId === id))
  })
})

// 2.1.3-beta.44: a ticked machine's start carries its account's setup token, in the program's environment alone.
describe('a setup token on a ticked machine', () => {
  const TOKEN = `sk-ant-oat01-${'Q7x_'.repeat(23)}AA`
  const UNSIGNED: HostProfile = { id: 'profile-unsigned', accountEmail: 'unsigned@example.com', name: 'Unsigned' }
  let asked: Array<[string, string]>
  const ticked = (...ids: string[]): void => {
    asked = []
    extraProfiles = [UNSIGNED]
    plugIn(undefined, { setupTokenFor: async (profileId, did) => { asked.push([profileId, did]); return ids.includes(profileId) ? { token: TOKEN, email: `${profileId}@example.com` } : null } })
  }
  /** Everything the app sent or wrote of this start, the launch's own environment left out. */
  const elsewhere = (): string => JSON.stringify([ssh.calls.map((c) => [c.script, c.values, c.args, c.stdin?.toString(), c.env]), logs, sent, launchOf()?.argv])
  /** The first thing a login shell's text does: where the value did not come in, it starts nothing and says so. */
  const NONE_CAME = `[ -n "\${AICC_SETUP_TOKEN-}" ] || { echo 'The setup token did not reach this session, so nothing was started.' >&2; exit 127; }; `

  it('not signed in there: the folder is made, and the login shell names the token just before the program', async () => {
    ticked('profile-unsigned')
    const id = 'token-unsigned'
    const pty = start(id, { profileId: 'profile-unsigned' })
    await until(() => launchOf() !== null)
    // Asked when the start begins, and once more right before the launch.
    expect(asked).toEqual([['profile-unsigned', MACHINE.did], ['profile-unsigned', MACHINE.did]])
    expect(ssh.calls.find((c) => c.script === 'account')?.values.slice(3, 5)).toEqual(['profile-unsigned', 'make'])
    // The folder has had no first run, so the program is told it has (only the start that made it for the token says so).
    expect(ssh.calls.filter((c) => c.script === 'account').map((c) => c.values.at(-1))).toEqual(['.claude.json:hasCompletedOnboarding', '-'])
    const { argv, env } = launchOf()!
    expect(env?.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/profile-unsigned/.claude')
    expect(env?.AICC_SETUP_TOKEN).toBe(TOKEN)
    expect(env).not.toHaveProperty('CLAUDE_CODE_OAUTH_TOKEN')
    expect(argv!.slice(0, 3)).toEqual([MACHINE.shell, '-il', '-c'])
    const text = argv![3]
    expect(text.startsWith(NONE_CAME)).toBe(true)
    const rest = text.slice(NONE_CAME.length)
    expect(rest.startsWith('unset ')).toBe(true)
    for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_OAUTH_TOKEN']) expect(rest.split(';')[0].split(' ')).toContain(name)
    expect(rest).toContain('; CLAUDE_CODE_OAUTH_TOKEN="$AICC_SETUP_TOKEN"; export CLAUDE_CODE_OAUTH_TOKEN; unset AICC_SETUP_TOKEN; ')
    expect(text.endsWith('exec "$0" "$@"')).toBe(true)
    expect(holder.launch).not.toHaveProperty('reading')
    expect(elsewhere()).not.toContain(TOKEN.slice(13))
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('not ticked: as before, not signed in there and nothing started', async () => {
    ticked()
    const id = 'token-unticked'
    start(id, { profileId: 'profile-unsigned' })
    await until(() => notices().length === 1)
    expect(launchOf()).toBeNull()
    expect(notices()[0]).toMatchObject({ kind: 'launch-refused', refusal: { state: 'not-signed-in' } })
    forgetRemoteHelperTab(id)
  })

  it('a folder signed in there as another account is still never used', async () => {
    ticked('profile-side')
    const id = 'token-other'
    start(id, { profileId: 'profile-side' })
    await until(() => notices().length === 1)
    expect(launchOf()).toBeNull()
    expect(notices()[0]).toMatchObject({ kind: 'launch-refused', refusal: { state: 'someone-else' } })
    forgetRemoteHelperTab(id)
  })

  it('signed in as the machine\'s own sign-in: the token goes with the machine\'s own folder', async () => {
    ticked('profile-work')
    const id = 'token-own'
    const pty = start(id, { profileId: 'profile-work' })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.AICC_SETUP_TOKEN).toBe(TOKEN)
    expect(launchOf()?.env).not.toHaveProperty('CLAUDE_CONFIG_DIR')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it.each([
    ['unticked or deleted while the start ran', () => null],
    ['the account became another one while the start ran', () => ({ token: TOKEN, email: 'another@example.com' })],
  ])('asked again right before the launch: %s, nothing is started, and the tab says why, with Restart', async (_why, then) => {
    extraProfiles = [UNSIGNED]
    const asks: Array<string> = []
    plugIn(undefined, { setupTokenFor: async (profileId) => { asks.push(profileId); return asks.length === 1 ? { token: TOKEN, email: `${profileId}@example.com` } : then() } })
    const id = 'token-late'
    start(id, { profileId: 'profile-unsigned' })
    await until(() => shown(id).includes('press Restart'))
    expect(asks).toEqual(['profile-unsigned', 'profile-unsigned'])
    expect(launchOf()).toBeNull()
    expect(shown(id)).toContain('The setup token no longer signs this machine in, so nothing was started: press Restart.')
    forgetRemoteHelperTab(id)
  })

  it('a token replaced for the same account while the start ran: the start goes on the new one', async () => {
    extraProfiles = [UNSIGNED]
    const replaced = `${TOKEN}-replaced`
    let asks = 0
    plugIn(undefined, { setupTokenFor: async (profileId) => ({ token: ++asks === 1 ? TOKEN : replaced, email: `${profileId}@example.com` }) })
    const id = 'token-replaced'
    const pty = start(id, { profileId: 'profile-unsigned' })
    await until(() => launchOf() !== null)
    expect(asks).toBe(2)
    expect(launchOf()?.env?.AICC_SETUP_TOKEN).toBe(replaced)
    expect(shown(id)).not.toContain('press Restart')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('once the launch frame has gone, this computer lets the value go, and keeps only whose it was', async () => {
    extraProfiles = [UNSIGNED]
    plugIn(undefined, { setupTokenFor: async (profileId) => ({ token: TOKEN, email: `${profileId}@example.com` }) })
    const id = 'token-gone'
    const pty = start(id, { profileId: 'profile-unsigned' })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.AICC_SETUP_TOKEN).toBe(TOKEN)
    const held = pty as unknown as { driver: { token: { email: string } | null; spec: { env: Record<string, string> } }; inner: { spec: { env: Record<string, string> } } }
    expect(JSON.stringify([held.driver.token, held.driver.spec.env, held.inner.spec.env]).includes(TOKEN.slice(13))).toBe(false)
    expect(held.driver.token?.email).toBe('profile-unsigned@example.com')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // A Windows machine's launch goes once more on the system console where the bundled one cannot be used (plan C6): the same
  // frame but for its console. The other second try, in the home folder, is for a plain terminal only, which takes no token.
  const WINDOWS: RemoteMachineRecord = {
    ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
    claudePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe', path: '', flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left', local: 'C:\\Users\\dev\\AppData\\Local',
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  }
  const onWindows = (): void => {
    const pipe = (): string => `\\\\.\\pipe\\aicc-helper-${holder.sid}-${'0123456789abcdef'.repeat(2)}`
    const runner = new FakeWindowsSsh({
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: pipe() })}\n` } : answer(c)),
      bridge: () => holder.connect(),
    })
    plugIn({ findByTarget: () => WINDOWS, get: () => WINDOWS, list: () => [WINDOWS], installId: () => INSTALL } as unknown as RemoteMachines,
      { runner, setupTokenFor: async (profileId) => ({ token: TOKEN, email: `${profileId}@example.com` }) })
  }

  it.each([
    ['answered', 'so this terminal runs on the system console', [] as Array<{ code: string; text: string }>],
    ['refused too', 'could not be started', [{ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: Access is denied. (os error 5)` }]],
  ])('a start that is tried again on the system\'s own console has the setup token too, and once it is %s the app holds it nowhere', async (end, said, then) => {
    extraProfiles = [UNSIGNED]
    onWindows()
    const id = `token-again-${end.split(' ')[0]}`
    const pty = start(id, { profileId: 'profile-unsigned' })
    holder.launchRefusals.push({ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: ${BUNDLED_CONSOLE_UNUSABLE}: conpty.dll is not signed` }, ...then)
    await until(() => shown(id).includes(said))
    const launches = holder.requests.filter((r) => r.t === 'term.launch') as unknown as Array<{ conpty?: string; env: Record<string, string> }>
    expect(launches.map((l) => l.conpty ?? null)).toEqual(['bundled', null])
    const [first, again] = launches
    expect(first.env).toHaveProperty('CLAUDE_MULTI_SESSION_ID')
    expect(first.env.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN)
    expect(again.env.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN)
    expect(Object.values(again.env).filter((v) => v.includes(TOKEN.slice(13)))).toHaveLength(1)
    // And all else as the first had it, the hook variables among it.
    expect(again.env).toEqual(first.env)
    const app = pty as unknown as { driver: { token: { value: string }; spec: object }; inner: { spec: object } }
    expect(app.driver.token.value).toBe('')
    expect(JSON.stringify([app.driver.token, app.driver.spec, app.inner.spec])).not.toContain(TOKEN.slice(13))
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a start with a post-connect command carries none, and none is read for it', async () => {
    ticked('profile-personal')
    const id = 'token-post'
    const pty = start(id, { profileId: 'profile-personal', ssh: { ...SSH_TAB, postCommand: 'echo ready' } })
    await until(() => launchOf() !== null)
    expect(asked).toEqual([])
    expect(JSON.stringify(launchOf())).not.toContain(TOKEN.slice(13))
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a login shell\'s start takes the value in the launch\'s environment alone, names it after the start-up files, and starts nothing without it', () => {
    const token = { name: 'CLAUDE_CODE_OAUTH_TOKEN', value: TOKEN, clears: ['ANTHROPIC_API_KEY'], email: 'a@example.com' }
    const spec = tokenStartSpec(MACHINE, { argv: ['/bin/bash', '-il', '-c', 'exec "$0" "$@"', '/usr/local/bin/claude'], cwd: '/home/dev', env: {}, cols: 80, rows: 24 }, token)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', `${NONE_CAME}unset ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN; CLAUDE_CODE_OAUTH_TOKEN="$AICC_SETUP_TOKEN"; export CLAUDE_CODE_OAUTH_TOKEN; unset AICC_SETUP_TOKEN; exec "$0" "$@"`, '/usr/local/bin/claude'])
    expect(spec.env).toEqual({ AICC_SETUP_TOKEN: TOKEN })
  })

  it('a program that starts itself gets the variable alone; a Windows machine also clears what outranks it over its own environment', () => {
    const token = { name: 'CLAUDE_CODE_OAUTH_TOKEN', value: TOKEN, clears: ['ANTHROPIC_API_KEY'], email: 'a@example.com' }
    const direct = tokenStartSpec({ ...MACHINE, shellIsSh: false, shell: '/usr/bin/nu' }, { argv: ['/usr/local/bin/claude'], cwd: '/home/dev', env: { TERM: 'x' }, cols: 80, rows: 24 }, token)
    expect(direct.argv).toEqual(['/usr/local/bin/claude'])
    expect(direct.env).toEqual({ TERM: 'x', CLAUDE_CODE_OAUTH_TOKEN: TOKEN })
    const windows = tokenStartSpec({ ...MACHINE, os: 'Windows_NT', flavour: 'windows', home: 'C:\\Users\\dev', shellIsSh: false }, { argv: ['C:\\claude.exe'], cwd: 'C:\\Users\\dev', env: {}, cols: 80, rows: 24, envBase: 'own' }, token)
    expect(windows.env).toEqual({ ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: TOKEN })
    expect(() => tokenStartSpec(MACHINE, { argv: ['/bin/sh'], cwd: '/', env: {}, cols: 1, rows: 1 }, { ...token, clears: ['A; rm'] })).toThrow()
  })
})

// 2.1.3-beta.44: a session on a setup token is on the account this computer chose, whatever the machine's own sign-in says.
describe('whose session a setup token start is', () => {
  const TOKEN = `sk-ant-oat01-${'Q7x_'.repeat(23)}AA`
  const UNSIGNED: HostProfile = { id: 'profile-unsigned', accountEmail: 'unsigned@example.com', name: 'Unsigned' }
  const address = (id: string): string => `${id}@example.com`
  let told: unknown[]
  const plug = (ticked: boolean, machines?: RemoteMachines): void => {
    told = []
    extraProfiles = [UNSIGNED]
    plugIn(machines, {
      setupTokenFor: async (profileId) => (ticked ? { token: TOKEN, email: address(profileId) } : null),
      profileSignIn: (id) => ({ email: address(id) }),
      signals: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, started: () => {}, account: (_tab, read) => { told.push(read) } },
    })
  }
  const persistent: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
  const keeping = { findByTarget: () => persistent, get: () => persistent, list: () => [persistent], installId: () => INSTALL } as unknown as RemoteMachines
  /** The tab's launch, as an earlier start on a token recorded it. */
  const launchedOnToken = (id: string, profileId: string): void => {
    initTabLaunchAccounts({ file: () => join(store, 'tab-launch-accounts.json') })
    noteTabLaunch(id, MACHINE.did, profileId, launchAddressDigest(address(profileId)), true)
  }
  const keptTab = (id: string): void => {
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    kept = [keptRecord(holder)]
  }
  afterEach(() => _resetTabLaunchAccountsForTest())

  it('a launch on a token tells the tab its account from the app, not from what the machine says', async () => {
    plug(true)
    const id = 'whose-launch'
    const pty = start(id, { profileId: 'profile-unsigned' })
    await until(() => launchOf() !== null && told.length > 0)
    expect(told).toEqual([{ account: address('profile-unsigned'), token: true }])
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  for (const profileId of ['profile-unsigned', 'profile-personal']) {
    it(`an attach to that session says so again, ticked or not since (${profileId})`, async () => {
      plug(false, keeping)
      const id = `whose-attach-${profileId}`
      launchedOnToken(id, profileId)
      keptTab(id)
      // Signed in there, the start gets as far as the hold, which says a holder runs already.
      heldAlready = profileId === 'profile-personal'
      const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId }, 100, 30) as IPty
      await until(() => holder.attaches > 0 && told.length > 0)
      expect(told).toEqual([{ account: address(profileId), token: true }])
      expect(holder.launch).toEqual({ t: 'term.launch' })
      pty.kill()
      forgetRemoteHelperTab(id)
    })
  }

  it('an earlier launch\'s record says nothing of a new launch without a token', async () => {
    plug(false)
    const id = 'whose-new'
    launchedOnToken(id, 'profile-personal')
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null && told.length > 0)
    expect(told).toHaveLength(1)
    expect(told[0]).not.toHaveProperty('token')
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})

// 2.1.3-beta.44: the whole way from a new tab to the machine: the app's own token record with this machine ticked, the machine's
// own read, the window's rule for a tab naming no account, then the start that tab makes, read at the launch frame.
describe('a new tab naming no account, one account ticked for its machine', () => {
  const TOKEN = `sk-ant-oat01-${'Q7x_'.repeat(23)}AA`
  const UNSIGNED: HostProfile = { id: 'profile-unsigned', accountEmail: 'unsigned@example.com', name: 'Unsigned' }

  it('starts on that account with its token, over the machine\'s own sign-in', async () => {
    extraProfiles = [UNSIGNED]
    folders = new Map()
    const keys = new Map<string, string>()
    const tokens = createSetupTokens({
      file: () => join(store, 'setup-tokens.json'),
      keys: { save: (k, v) => { keys.set(k, v); return true }, read: (k) => (keys.has(k) ? { password: keys.get(k)! } : { missing: true }), remove: (k) => keys.delete(k) },
      keyStore: () => 'own',
      setupTokenOf: () => CLAUDE_SETUP_TOKEN,
      email: (id) => [...PROFILES, UNSIGNED].find((p) => p.id === id)?.accountEmail ?? null,
      prepare: async () => ({ file: 'claude', args: ['setup-token'], env: {}, cwd: store, release: () => {} }),
      terminal: (run) => { queueMicrotask(() => { run.onData(`Your OAuth token (valid for 1 year):\r\n\r\n${TOKEN}\r\n`); run.onExit(0) }); return { kill: () => {} } },
      now: () => Date.now(), log: () => {}, clipboard: () => {}, timeoutMs: 60_000,
    })
    expect(await tokens.make(UNSIGNED.id)).toMatchObject({ ok: true })
    expect(await tokens.tick(UNSIGNED.id, MACHINE.did, true)).toBe(true)
    plugIn(undefined, { setupTokenFor: (profileId, did) => tokens.forStart(profileId, did) })
    const [read] = await readRemoteAccounts([MACHINE.did])
    // The machine's own sign-in is somebody's there, and no account of this computer has a folder.
    expect(read.own?.credentials).toBe(true)
    const picked = machineStartRule({ profiles: [UNSIGNED], machine: { did: MACHINE.did, kind: 'linux' }, read, tokens: await tokens.state(), ssh: SSH_TAB })
    expect(picked).toEqual({ accounts: [UNSIGNED.id], by: UNSIGNED.id })
    const id = 'token-from-new-tab'
    const pty = start(id, { profileId: picked.by })
    await until(() => launchOf() !== null)
    expect(launchOf()?.env?.AICC_SETUP_TOKEN).toBe(TOKEN)
    expect(launchOf()?.env?.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/profile-unsigned/.claude')
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})
