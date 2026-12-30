/**
 * A start on another machine asks what a start here asks of the project's own settings files, for a tab that names one of
 * this computer's accounts: the files are read there (followed through a link, no owner asked, up to the 2 MiB Claude Code
 * reads), and a setting that names another address or key stops the start, naming the file and the setting. End to end
 * against a FAKE host and a FakeHolder, through remoteHelperPty.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty as remoteHelperDoor, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { CLAUDE_HOST_READS, CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { readHostForStart } from '../../../src/main/remote-helper/host-reads'
import { HOST_READ_MAX, scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsLoadedExec } from '../../../src/main/remote-helper/scripts-windows'
import { hostReadsInput } from '../../../src/main/remote-helper/session-files'
import { MAX_PROJECT_SETTINGS_BYTES } from '../../../src/main/settings-text'
import { TMUX_REATTACH_STEP } from '../../../src/main/remote-helper/tmux-reattach'
import { _resetHostAccountsForTest, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { RemoteMachines, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { APP_NAME } from '../../../src/shared/app-name'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'
import { adoptRun } from '../../../src/main/sessions/session-directory'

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
/** A machine whose sessions are kept until they are ended (SSH Persistent). */
const PERSISTENT: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } }
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '', helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA] },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
} as RemoteMachineRecord
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '/home/dev/work/app', detachable: false }
const PROFILES: HostProfile[] = [
  { id: 'profile-work', accountEmail: 'work@example.com', name: 'Work' },
  { id: 'profile-personal', accountEmail: 'personal@example.com', name: 'Personal' },
]
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [...PROFILES] }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

const INSTALL = 'f'.repeat(32)
type SignIn = { id?: Record<string, unknown>; cr?: Record<string, unknown> }
const signedIn = (email: string): SignIn => ({ id: { [K.identity]: email }, cr: { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 } })

/** The project's files on the host, by the line the `reads` input asks for them with (`<from> <path>`). */
let files: Record<string, string | { skip: string }>
/** The lines every `reads` exec was asked. */
let asked: string[][]
let kept: Array<Record<string, unknown>>
let heldAlready: boolean
let own: SignIn
let ssh: FakeSsh
let holder: FakeHolder
let store = ''
let sent: Array<[string, unknown]>
let logs: string[]
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }

function readsOut(n: string, stdin: Buffer): string {
  const lines = stdin.toString('utf8').split('\n').slice(1).filter(Boolean)
  asked.push(lines)
  const values: Record<string, string> = {}
  lines.forEach((line, i) => {
    const hit = files[line]
    if (hit === undefined) return
    values[`f${i}`] = typeof hit === 'string' ? `ok ${Buffer.from(hit).toString('hex')}` : `skip ${hit.skip}`
  })
  return result(n, values)
}

function accountsOut(n: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj?: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`); if (obj) lines.push(JSON.stringify(obj)) }
  field('own', 'id', own.id)
  field('own', 'cr', own.cr)
  field('profile-personal', 'id', signedIn('personal@example.com').id)
  field('profile-personal', 'cr', signedIn('personal@example.com').cr)
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

function keptRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n) }
    case 'account': return { stdout: result(n, {}) }
    case 'reads': return { stdout: readsOut(n, c.stdin) }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: kept, removed: 0, skipped: 0 })}\n` }
    case 'hold': return heldAlready ? { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 } : { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 0 }
    case 'files': case 'unsession': return { stdout: result(n, {}) }
    default: return { code: 1 }
  }
}

function plugIn(machine: RemoteMachineRecord = MACHINE): void {
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    profileSignIn: (id) => ({ email: PROFILES.find((p) => p.id === id)?.accountEmail }),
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
const sentence = (keys: string, machine = 'Rocky (dev@rocky.lan:22)') => `The project's own settings on ${machine} could redirect this account: ${keys}. Remove those keys from .claude/settings.json or settings.local.json in that folder on that machine (${APP_NAME} never edits them), then start the session again.`
const FOLDER_FILE = 'cwd-followed .claude/settings.json'
const FOLDER_LOCAL = 'cwd-followed .claude/settings.local.json'
const ROOT_LOCAL = 'checkout-followed .claude/settings.local.json'
const redirect = JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://elsewhere.example' } })
const followedAsked = () => asked.flat().filter((l) => l.includes('-followed'))

function start(id: string, extra: Record<string, unknown> = {}): IPty {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30)
  expect(pty).not.toBeNull()
  return pty as IPty
}

/** The start refused: the tab's note is the sentence, and nothing was held, written or launched. */
async function refused(id: string, keys: string): Promise<void> {
  // The start either says why on the tab, or goes on to launch: one of the two is waited for, then the words are held to.
  await until(() => shown(id).includes('could redirect this account') || launchOf() !== null)
  await new Promise((r) => setTimeout(r, 50))
  expect(shown(id)).toBe(`\r\n[${sentence(keys)}]\r\n`)
  expect(ssh.scripts()).not.toContain('hold')
  expect(ssh.scripts()).not.toContain('files')
  expect(ssh.scripts()).not.toContain('account')
  expect(launchOf()).toBeNull()
}

beforeEach(() => {
  registerProvider(provider)
  _resetHostAccountsForTest()
  store = mkdtempSync(join(tmpdir(), 'rh-proj-'))
  own = signedIn('work@example.com')
  files = {}
  asked = []
  kept = []
  heldAlready = false
  sent = []
  logs = []
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  if (store) rmSync(store, { recursive: true, force: true })
  store = ''
})

describe('a start on another machine asks the project settings, for a tab on an account', () => {
  for (const [file, content, keys] of [
    [FOLDER_FILE, redirect, 'settings.json: env.ANTHROPIC_BASE_URL'],
    [FOLDER_LOCAL, JSON.stringify({ apiKeyHelper: '/opt/key' }), 'settings.local.json: apiKeyHelper'],
    [ROOT_LOCAL, JSON.stringify({ env: { ANTHROPIC_API_KEY: 'x' } }), 'settings.local.json (repository root): env.ANTHROPIC_API_KEY'],
  ] as const) {
    it(`a start on another machine names the file and the setting: ${keys}`, async () => {
      files = { [file]: content }
      const id = `proj-${file.length}-${keys.length}`
      start(id, { profileId: 'profile-personal' })
      await refused(id, keys)
      expect(followedAsked()).toEqual([FOLDER_FILE, FOLDER_LOCAL, ROOT_LOCAL])
      forgetRemoteHelperTab(id)
    })
  }

  it('a chosen account that is the machine\'s own sign-in there is asked too', async () => {
    files = { [FOLDER_FILE]: redirect }
    const id = 'proj-own'
    start(id, { profileId: 'profile-work' })
    await refused(id, 'settings.json: env.ANTHROPIC_BASE_URL')
    forgetRemoteHelperTab(id)
  })

  it('a start that resumes its conversation asks', async () => {
    files = { [FOLDER_FILE]: redirect }
    const id = 'proj-resume'
    start(id, { profileId: 'profile-personal', ssh: { ...SSH_TAB, reconnect: true } })
    await refused(id, 'settings.json: env.ANTHROPIC_BASE_URL')
    forgetRemoteHelperTab(id)
  })

  it('a restored tab that starts its program again asks, and says why', async () => {
    files = { [FOLDER_FILE]: redirect }
    const id = 'proj-restored-new'
    noteRestoredRemoteTabs([{ id }])
    start(id, { profileId: 'profile-personal' })
    await refused(id, 'settings.json: env.ANTHROPIC_BASE_URL')
    forgetRemoteHelperTab(id)
  })

  it('a settings file of 300 KiB is read', async () => {
    files = { [FOLDER_FILE]: JSON.stringify({ pad: 'p'.repeat(300 * 1024), env: { ANTHROPIC_BASE_URL: 'x' } }) }
    const id = 'proj-large'
    start(id, { profileId: 'profile-personal' })
    await refused(id, 'settings.json: env.ANTHROPIC_BASE_URL')
    forgetRemoteHelperTab(id)
  })

  it('two settings files near 2 MiB each are both read', async () => {
    const pad = 'p'.repeat(1900 * 1024)
    files = { [FOLDER_FILE]: JSON.stringify({ pad, apiKeyHelper: 'a' }), [FOLDER_LOCAL]: JSON.stringify({ pad, apiKeyHelper: 'b' }) }
    const id = 'proj-two-large'
    start(id, { profileId: 'profile-personal' })
    await refused(id, 'settings.json: apiKeyHelper, settings.local.json: apiKeyHelper')
    forgetRemoteHelperTab(id)
  }, 20_000)

  it('a settings file too large to read starts the session, and the log says it was not read', async () => {
    files = { [FOLDER_FILE]: { skip: 'size' } }
    const id = 'proj-over'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(logs.filter((l) => l.includes(`${FOLDER_FILE} on rocky.lan was not read (size)`))).toHaveLength(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a repository root of another user leaves its line in the log', async () => {
    files = { [ROOT_LOCAL]: { skip: 'owner' } }
    const id = 'proj-root-owner'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(logs.filter((l) => l.includes(`${ROOT_LOCAL} on rocky.lan was not read (owner)`))).toHaveLength(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a clean project on another machine starts', async () => {
    files = { [FOLDER_FILE]: JSON.stringify({ theme: 'dark' }), [ROOT_LOCAL]: JSON.stringify({ permissions: {} }) }
    const id = 'proj-clean'
    const pty = start(id, { profileId: 'profile-personal' })
    await until(() => launchOf() !== null)
    expect(shown(id)).not.toContain('could redirect')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a tab that names no account asks for no such read', async () => {
    files = { [FOLDER_FILE]: redirect, [ROOT_LOCAL]: redirect }
    const id = 'proj-no-account'
    const pty = start(id)
    await until(() => launchOf() !== null)
    expect(asked.length).toBeGreaterThan(0)
    expect(followedAsked()).toEqual([])
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a session kept for the tab is attached to, whatever the project\'s settings now name', async () => {
    plugIn(PERSISTENT)
    files = { [FOLDER_FILE]: redirect }
    const id = 'proj-kept'
    holder = new FakeHolder(remoteSessionId(id), id, store)
    const earlier = { t: 'term.launch', env: {} }
    holder.launch = earlier
    holder.child = 'running'
    kept = [keptRecord(holder)]
    heldAlready = true
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-personal' }, 100, 30) as IPty
    await until(() => holder.attaches > 0)
    expect(holder.launch).toBe(earlier)
    expect(shown(id)).not.toContain('could redirect')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  // With no folder in the config (or `~`) the session folder is the home folder.
  for (const remotePath of [undefined, '~', '~/', '/home/dev']) {
    it(`the machine's own sign-in, started in its home folder (${String(remotePath)}), is not held to the files there`, async () => {
      files = { [FOLDER_FILE]: redirect, [FOLDER_LOCAL]: redirect }
      const id = `proj-own-home-${String(remotePath).length}`
      start(id, { profileId: 'profile-work', ssh: { ...SSH_TAB, remotePath } })
      await until(() => launchOf() !== null || shown(id).includes('could redirect'))
      expect(shown(id)).not.toContain('could redirect')
      expect(followedAsked()).toEqual([])
      forgetRemoteHelperTab(id)
    })
  }

  it('an account in a folder of its own there, started in the home folder, is asked', async () => {
    files = { [FOLDER_FILE]: redirect }
    const id = 'proj-account-home'
    start(id, { profileId: 'profile-personal', ssh: { ...SSH_TAB, remotePath: '~' } })
    await refused(id, 'settings.json: env.ANTHROPIC_BASE_URL')
    forgetRemoteHelperTab(id)
  })

  for (const [what, profileId] of [['an account of its own there', 'profile-personal'], ['the machine\'s own sign-in', 'profile-work']] as const) {
    it(`a restored tab on ${what} that attaches under tmux is never refused and reads no project setting`, async () => {
      plugIn(PERSISTENT)
      files = { [FOLDER_FILE]: redirect }
      const id = `proj-tmux-${profileId}`
      noteRestoredRemoteTabs([{ id }])
      const pty = start(id, { profileId, ssh: { ...SSH_TAB, detachable: undefined } })
      await until(() => launchOf() !== null || shown(id).includes('could redirect'))
      expect(shown(id)).not.toContain('could redirect')
      expect(launchOf()?.argv?.join(' ')).toContain(TMUX_REATTACH_STEP)
      expect(followedAsked()).toEqual([])
      pty.kill()
      forgetRemoteHelperTab(id)
    })
  }

  for (const [what, prepare] of [
    ['a start that only attaches', (): Record<string, unknown> => ({ attachOnly: true, remoteVia: 'helper' })],
    ['a restored tab whose machine lists its session', (id: string): Record<string, unknown> => { noteRestoredRemoteTabs([{ id }]); return { remoteVia: 'helper' } }],
  ] as const) {
    it(`${what} asks for no such read`, async () => {
      plugIn(PERSISTENT)
      files = { [FOLDER_FILE]: redirect }
      const id = `proj-attach-${what.length}`
      const extra = prepare(id)
      holder = new FakeHolder(remoteSessionId(id), id, store)
      holder.launch = { t: 'term.launch', env: {} }
      holder.child = 'running'
      kept = [keptRecord(holder)]
      heldAlready = true
      const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, profileId: 'profile-personal', ...extra }, 100, 30) as IPty
      await until(() => holder.attaches > 0)
      expect(followedAsked()).toEqual([])
      expect(shown(id)).not.toContain('could redirect')
      pty.kill()
      forgetRemoteHelperTab(id)
    })
  }
})

describe('the reads a start on another machine asks for (the Claude package)', () => {
  const options = { cwd: '/w', settings: null, tools: false, reconnect: false }
  const followed = (reads: readonly { from: string; path: string }[]) => reads.filter((r) => r.from.endsWith('-followed')).map((r) => `${r.from} ${r.path}`)

  it('a chosen account: the folder\'s two files and the repository root\'s local file', () => {
    expect(followed(claudeRemoteLaunch.hostReads({ ...options, accountChosen: true }, MACHINE))).toEqual([FOLDER_FILE, FOLDER_LOCAL, ROOT_LOCAL])
  })

  it('on a Windows machine only the folder\'s two files: the root\'s file is not asked for', () => {
    expect(followed(claudeRemoteLaunch.hostReads({ ...options, cwd: 'C:\\w', accountChosen: true }, WINDOWS))).toEqual([FOLDER_FILE, FOLDER_LOCAL])
  })

  it('the machine\'s own sign-in in its home folder: none; an account folder there: the files of the folder and the root', () => {
    for (const cwd of ['/home/dev', '/home/dev/']) expect(followed(claudeRemoteLaunch.hostReads({ ...options, cwd, accountChosen: true }, MACHINE))).toEqual([])
    for (const cwd of ['C:\\Users\\ops', 'c:\\users\\OPS\\']) expect(followed(claudeRemoteLaunch.hostReads({ ...options, cwd, accountChosen: true }, WINDOWS))).toEqual([])
    expect(followed(claudeRemoteLaunch.hostReads({ ...options, cwd: '/home/dev', accountChosen: true, configDir: '/home/dev/.aicc/accounts/profile-personal' }, MACHINE))).toEqual([FOLDER_FILE, FOLDER_LOCAL, ROOT_LOCAL])
    expect(followed(claudeRemoteLaunch.hostReads({ ...options, cwd: '/home/dev/work', accountChosen: true }, MACHINE))).toEqual([FOLDER_FILE, FOLDER_LOCAL, ROOT_LOCAL])
  })

  it('no chosen account and a sign-in tab: none', () => {
    expect(followed(claudeRemoteLaunch.hostReads(options, MACHINE))).toEqual([])
    expect(claudeRemoteLaunch.hostReads({ ...options, accountChosen: true, signIn: {} }, MACHINE)).toEqual([])
  })

  it('a followed read\'s hooks never reach the session\'s settings file', () => {
    const root = `/home/dev/.aicc/${MACHINE.did}`
    const helper = { helperPath: `${root}/helper/${MACHINE.helper.folder}/aicc-helper`, store: `${root}/store`, sid: remoteSessionId('hooks'), folder: `${root}/sessions/x` }
    const hooks = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'followed-only' }] }] } })
    const launch = claudeRemoteLaunch.launch({ ...options, accountChosen: true }, MACHINE, helper, [
      ...CLAUDE_HOST_READS.map((r) => ({ ...r, content: null })),
      { from: 'cwd-followed', path: '.claude/settings.json', content: hooks },
    ] as never)
    expect(launch.files[0].content).not.toContain('followed-only')
  })
})

describe('the read scripts\' bounds', () => {
  const most = MAX_PROJECT_SETTINGS_BYTES

  it('the sh script takes a followed read of up to 2 MiB and every other read of up to 256 KiB', () => {
    const sh = scriptText('reads')
    expect([most, HOST_READ_MAX]).toEqual([2 * 1024 * 1024, 256 * 1024])
    expect(sh).toContain(`do b=; hm=0; mx=${HOST_READ_MAX}; case "$k" in`)
    expect(sh).toContain(`cwd-followed) b=$fw; hm=1; mx=${most};;`)
    expect(sh).toContain(`checkout-followed) cro; b=$K; hm=1; mx=${most};`)
    expect(sh).toContain('[ "$n" -le "$mx" ] || { sk $j size; return 0; }')
  })

  it('the Windows script the same', () => {
    const exec = windowsLoadedExec('reads', ['0'.repeat(32), '1'.repeat(32), '2'.repeat(32)], hostReadsInput('C:\\w', [], 'windows'))
    const text = Buffer.from(exec.stdin.toString('ascii').replace(/\n/g, ''), 'base64').toString('ascii')
    expect(text).toContain(`$hm=0;$mx=${HOST_READ_MAX};if($k -ceq 'home')`)
    expect(text).toContain(`elseif($k -ceq 'cwd-followed'){$bs=$fw;$hm=1;$mx=${most}}`)
    expect(text).toContain('AiccOne ($ix-1) $bs $p $hm $mx')
    expect(text).toContain("if($s.Length -gt $mx){$y='size'}")
  })
})

describe('a session folder that is a Windows share', () => {
  it('each followed read is said as not read, once', async () => {
    const lines: string[] = []
    const reads = claudeRemoteLaunch.hostReads({ cwd: '\\\\server\\share\\proj', settings: null, tools: false, reconnect: false, accountChosen: true }, WINDOWS)
    const runner = new FakeWindowsSsh({ answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : { code: 1 }), bridge: () => { throw new Error('no bridge') } })
    const plan = { reads, options: { cwd: '\\\\server\\share\\proj' }, via: {} }
    await readHostForStart({ runner, machine: WINDOWS, installId: INSTALL, log: (m) => lines.push(m) }, plan as never, 's1')
    for (const read of [FOLDER_FILE, FOLDER_LOCAL]) expect(lines.filter((l) => l.includes(`${read} on win.lan was not read (share)`))).toHaveLength(1)
    expect(lines.filter((l) => l.includes('was not read'))).toHaveLength(2)
  })
})
