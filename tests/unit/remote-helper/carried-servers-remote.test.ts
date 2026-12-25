/**
 * 2.1.3-beta.44: a Switch Account of a tab on another machine keeps the MCP
 * servers: before the program starts on the new sign-in, one fixed
 * `carryservers` script there adds to its settings file what the sign-in the
 * tab ran on keeps and it does not. Both files stay on the machine.
 *
 * - The scripts: both tables have `carryservers`; its values are refused
 *   unless two sign-ins (an account's id, or `-` for the machine's own) and a
 *   plain file name; the sh text reads its program from standard input.
 * - The exec (carryServersOnMachine): its values and input, its answer read,
 *   names cleaned, a Windows machine's loaded text, values refused before ssh.
 * - The session: a start on another sign-in than the tab's start before runs
 *   one exec, before the holder starts; a first start, a Restart on the same
 *   account and a closed tab opened again run none.
 *
 * The scripts' run on a real sh and a real powershell.exe:
 * carried-servers-real-shell.test.ts (CI only).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { endRemoteTab, forgetRemoteHelperTab, remoteHelperPty, remoteTabConversation, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { SCRIPT_NAMES, scriptCommand, scriptText } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_SCRIPT_NAMES, windowsInputValue, windowsLoadedText, windowsScriptLoaded, windowsScriptSpec, windowsScriptText } from '../../../src/main/remote-helper/scripts-windows'
import { carryServersOnMachine, describeServerCarry, type RemoteServerCarry } from '../../../src/main/remote-helper/carried-servers'
import { CARRY_SERVERS_AWK } from '../../../src/main/remote-helper/carried-servers-awk'
import { markTabClosed, openSession } from '../../../src/main/sessions/session-directory'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const N = '0'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
}
/** A name as the script prints it: the hex of its JSON string. */
const hex = (name: string): string => Buffer.from(JSON.stringify(name), 'utf8').toString('hex')
/** The script's answer: each of `added` and `kept` a line of its own. */
function said(n: string, carried: string, added: readonly string[] = [], kept: readonly string[] = [], why?: string): string {
  const lines = [...added.map((a) => `added ${hex(a)}`), ...kept.map((k) => `kept ${hex(k)}`), `carried ${carried}`, ...(why ? [`why ${why}`] : []), 'end ok']
  return `${lines.map((l) => `AICC-RESULT ${n} ${l}`).join('\n')}\n`
}

describe('the carryservers script, in both tables', () => {
  const VALUES = [N, MACHINE.did, INSTALL, '-', 'profile-b', '.claude.json']

  it('both tables have it; the Windows one is loaded', () => {
    expect(SCRIPT_NAMES).toContain('carryservers')
    expect(WINDOWS_SCRIPT_NAMES).toContain('carryservers')
    expect(windowsScriptLoaded('carryservers')).toBe(true)
  })

  it('takes two sign-ins and a plain file name; anything else is refused before ssh starts', () => {
    expect(scriptCommand('carryservers', VALUES)).toContain(`aicc ${VALUES.join(' ')}`)
    const windows = [...VALUES, windowsInputValue('C:\\work')]
    expect(() => windowsScriptText('carryservers', windows)).not.toThrow()
    const bad: Array<[number, string]> = [[3, '..'], [3, 'a/b'], [3, ''], [3, 'Upper'], [4, '-x'], [4, 'a b'], [4, '../p'], [5, '..'], [5, 'a/b'], [5, '']]
    for (const [at, v] of bad) {
      const values = [...VALUES]
      values[at] = v
      expect(() => scriptCommand('carryservers', values), `${at} ${v}`).toThrow(/not one the session helper takes/)
      expect(() => windowsScriptText('carryservers', [...values, windowsInputValue('C:\\work')]), `${at} ${v}`).toThrow(/not one the session helper takes/)
    }
  })

  it('the sh text takes its merge program from standard input, moves the file into place only over what it read, and removes its staging', () => {
    const t = scriptText('carryservers')
    expect(t).toContain('cat > "$t/p.awk"')
    expect(t).toContain('cmp -s "$t/was" "$G" || fin changed')
    expect(t).toContain('trap cl EXIT')
    expect(t).not.toMatch(/'|\\|\n/)
  })

  it('the sh text counts each file its awk reads again without the zero bytes, before the merge: one that differs is left as it is', () => {
    const t = scriptText('carryservers')
    const counted = t.indexOf('nz "$S" && nz "$t/was" || fin nothing unreadable')
    expect(counted).toBeGreaterThan(t.indexOf('cat "$G" > "$t/was"'))
    expect(counted).toBeLessThan(t.indexOf('awk -f "$t/p.awk"'))
    expect(t).toContain('LC_ALL=C tr -d "$z" < "$1" | wc -c')
  })

  it('leaves a settings file over the limit as it is, on both kinds of machine, and the log says so in plain words', () => {
    const limit = 4 * 1048576
    expect(scriptText('carryservers')).toContain(`[ $((k+0)) -le ${limit} ] || fin nothing too-large`)
    expect(windowsLoadedText('carryservers', windowsScriptSpec('carryservers'), [...VALUES, windowsInputValue('C:\\work')])).toContain(`-gt ${limit}){AiccFin nothing 'too-large'}`)
    expect(describeServerCarry({ done: 'nothing', why: 'too-large', kept: [] })).toBe('no MCP server went with the account change there (a settings file there is larger than 4 MiB)')
  })
})

describe('carryServersOnMachine: one exec on the machine', () => {
  const ctxOf = (ssh: FakeSsh) => ({ runner: ssh, installId: INSTALL })
  const answering = (a: (n: string, c: ExecCall) => FakeAnswer): FakeSsh => new FakeSsh({ answer: (c) => a(c.values[0], c) })

  it('runs carryservers with both sign-ins and the file, the folder and the program on standard input, and reads the names back', async () => {
    const ssh = answering((n) => ({ stdout: said(n, 'yes', ['github', 'two\nlines ‮x'], ['jira']) }))
    const got = await carryServersOnMachine(ctxOf(ssh), MACHINE, '.claude.json', '', 'profile-b', '/home/dev/work')
    expect(got).toEqual({ done: 'carried', added: ['github', 'two lines  x'], kept: ['jira'] })
    expect(ssh.scripts()).toEqual(['carryservers'])
    expect(ssh.calls[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, '-', 'profile-b', '.claude.json'])
    expect(ssh.calls[0].stdin.toString('utf8')).toBe(`/home/dev/work\n${CARRY_SERVERS_AWK}`)
  })

  it('reads nothing with its reason, a changed file, a refusal, an unreached machine and no answer', async () => {
    const cases: Array<[(n: string) => FakeAnswer, RemoteServerCarry]> = [
      [(n) => ({ stdout: said(n, 'nothing', [], ['jira']) }), { done: 'nothing', kept: ['jira'] }],
      [(n) => ({ stdout: said(n, 'nothing', [], [], 'unreadable') }), { done: 'nothing', why: 'unreadable', kept: [] }],
      [(n) => ({ stdout: said(n, 'changed') }), { done: 'changed' }],
      [(n) => ({ stdout: result(n, {}, 'refused account-folder-not-the-apps') }), { done: 'refused', why: 'account-folder-not-the-apps' }],
      [() => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection refused' }), { done: 'unreached', why: expect.any(String) as unknown as string }],
      [() => ({ stdout: 'nothing of ours\n' }), { done: 'unreached', why: 'no answer' }],
      [(n) => ({ stdout: said(n, 'sideways') }), { done: 'unreached', why: 'no answer' }],
    ]
    for (const [a, want] of cases) expect(await carryServersOnMachine(ctxOf(answering(a)), MACHINE, '.claude.json', 'profile-a', 'profile-b', '/home/dev/work')).toEqual(want)
  })

  it('runs none for the same sign-in, and refuses a value of another shape or a folder that is not a full path on one line', async () => {
    const ssh = answering((n) => ({ stdout: said(n, 'yes') }))
    expect(await carryServersOnMachine(ctxOf(ssh), MACHINE, '.claude.json', 'profile-a', 'profile-a', '/w')).toEqual({ done: 'nothing', kept: [] })
    const bad: Array<[string, string, string, string]> = [
      ['a/b', '', 'profile-b', '/w'], ['.claude.json', '..', 'profile-b', '/w'], ['.claude.json', '', 'a b', '/w'],
    ]
    for (const [file, from, to, cwd] of bad) expect(await carryServersOnMachine(ctxOf(ssh), MACHINE, file, from, to, cwd)).toEqual({ done: 'refused', why: 'bad-value' })
    for (const cwd of ['work', '/w\nrm', '/w\r', '']) expect(await carryServersOnMachine(ctxOf(ssh), MACHINE, '.claude.json', '', 'profile-b', cwd)).toEqual({ done: 'refused', why: 'bad-folder' })
    expect(ssh.calls).toEqual([])
  })

  it('a Windows machine runs the Windows table\'s script, its text on standard input and the folder as a value', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: said(c.values[0], 'yes', ['github']) }) })
    const got = await carryServersOnMachine({ runner: ssh, installId: INSTALL }, WINDOWS, '.claude.json', 'profile-a', '', 'C:\\Users\\ops\\work')
    expect(got).toEqual({ done: 'carried', added: ['github'], kept: [] })
    expect(ssh.windows).toEqual([true])
    expect(ssh.calls[0].values.slice(1)).toEqual([WINDOWS.did, INSTALL, 'profile-a', '-', '.claude.json', windowsInputValue('C:\\Users\\ops\\work')])
  })

  it('says counts, names and words for the log, and nothing when there is nothing to say', () => {
    expect(describeServerCarry({ done: 'carried', added: ['github'], kept: ['jira'] })).toBe('1 MCP server(s) went with the account change there: github; 1 MCP server(s) differ between the two sign-ins there, and the new one keeps its own: jira')
    expect(describeServerCarry({ done: 'carried', added: Array.from({ length: 22 }, (_, i) => `s${i}`), kept: [] })).toContain('s19 and 2 more')
    expect(describeServerCarry({ done: 'nothing', kept: [] })).toBeNull()
    expect(describeServerCarry({ done: 'nothing', why: 'no-file', kept: [] })).toBeNull()
    expect(describeServerCarry({ done: 'nothing', why: 'unreadable', kept: [] })).toBe('no MCP server went with the account change there (unreadable)')
    expect(describeServerCarry({ done: 'changed' })).toBe('the MCP servers did not go along with the account change there (the file changed meanwhile)')
  })
})

// ── through the helper ───────────────────────────────────────────────────────

const PROFILES: HostProfile[] = [
  { id: 'profile-a', accountEmail: 'a@example.com', name: 'A' },
  { id: 'profile-b', accountEmail: 'b@example.com', name: 'B' },
]
/** The accounts this computer holds (a case adds one). */
let held: HostProfile[]
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => held }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
} as unknown as SessionProvider

const TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
/** The same machine once a Check read that it keeps a session past a logout, and an SSH Persistent tab on it. */
const KEEPS: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: 'root', linger: 'no' } }
const KEPT_TAB: SSHOptions = { ...TAB, detachable: true }

let store = ''
/** The machine the tab's address leads to (a case moves it to another one). */
let machine: RemoteMachineRecord = MACHINE
let ssh: FakeSsh
let holder: FakeHolder
/** The accounts with no folder signed in on the machine. */
let notThere: Set<string>
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

function accountsOut(n: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`, JSON.stringify(obj)) }
  for (const slot of ['own', ...held.map((p) => p.id)].filter((s) => !notThere.has(s))) {
    field(slot, 'id', { [K.identity]: held.find((p) => p.id === slot)?.accountEmail ?? 'own@example.com' })
    field(slot, 'cr', { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 })
  }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

/** The tab's session as a machine that keeps it says it: at its hold, and in its list once its program runs. */
const keptRecord = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(machine === KEEPS ? { away: null, lifetime: 'until-ended' } : {}) })

function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n) }
    case 'account': case 'files': case 'unsession': case 'reads': return { stdout: result(n, {}) }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: machine === KEEPS && holder.child === 'running' && !holder.ended ? [keptRecord()] : [], removed: 0, skipped: 0 })}\n` }
    case 'hold': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(keptRecord())}\n` }
    case 'carryservers': return { stdout: said(n, 'yes', ['github']) }
    default: return { code: 1 }
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

type Tab = { holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }

/** A spawn as pty-manager makes it: the tab's record opened, then the helper. */
async function started(id: string, ssh0: SSHOptions, extra: Record<string, unknown>): Promise<Tab> {
  openSession(id)
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const h = holder
  const pty = remoteHelperPty(win, id, { ssh: ssh0, ...extra }, 100, 30)
  expect(pty, 'a tab through the helper').not.toBeNull()
  await until('the launch', () => h.launch !== null && h.attached !== null).catch((e: Error) => { throw new Error(`${e.message}: ${ssh.scripts().join(',')} | ${logs.join(' | ')}`) })
  return { holder: h, pty: pty! }
}
async function restarted(id: string, t: Tab, extra: Record<string, unknown>): Promise<Tab> {
  t.pty.kill()
  forgetRemoteHelperTab(id, true)
  await until('the tab ended', () => t.holder.ended)
  return started(id, { ...TAB, reconnect: true }, extra)
}
function closed(id: string, t: Tab): void {
  t.pty.kill()
  forgetRemoteHelperTab(id)
  markTabClosed(id)
}
const carries = (): ExecCall[] => ssh.calls.filter((c) => c.script === 'carryservers')

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-servers-'))
  logs.length = 0
  machine = MACHINE
  notThere = new Set()
  held = [...PROFILES]
  registerProvider(provider)
  _resetHostAccountsForTest()
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    profileSignIn: (id) => ({ email: held.find((p) => p.id === id)?.accountEmail }),
    signals,
  })
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Switch Account of a tab on a machine keeps the MCP servers', () => {
  it('runs one exec from the sign-in the tab ran on to the new one, before the holder starts; a Restart on the same account runs none', async () => {
    const id = 'cs-switch'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    expect(carries()).toEqual([])
    const before = ssh.scripts().length
    const second = await restarted(id, first, { profileId: 'profile-b' })
    expect(carries()).toHaveLength(1)
    expect(carries()[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, 'profile-a', 'profile-b', '.claude.json'])
    const run = ssh.scripts().slice(before)
    expect(run.indexOf('carryservers'), run.join(',')).toBeGreaterThanOrEqual(0)
    expect(run.indexOf('carryservers'), run.join(',')).toBeLessThan(run.indexOf('hold'))
    expect(logs.some((l) => l.includes(`[remote-helper] ${id}: 1 MCP server(s) went with the account change there: github`)), logs.join('\n')).toBe(true)
    const third = await restarted(id, second, { profileId: 'profile-b' })
    expect(carries()).toHaveLength(1)
    closed(id, third)
  })

  /** Each carry's sign-ins, from and to (`-` for the machine's own). */
  const signIns = (): string[][] => carries().map((c) => c.values.slice(3, 5))

  it('from the machine\'s own sign-in to an account', async () => {
    const id = 'cs-own-to-account'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, {})
    const second = await restarted(id, first, { profileId: 'profile-b' })
    expect(signIns()).toEqual([['-', 'profile-b']])
    closed(id, second)
  })

  it('from an account to the machine\'s own sign-in', async () => {
    const id = 'cs-account-to-own'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    const second = await restarted(id, first, {})
    expect(signIns()).toEqual([['profile-a', '-']])
    closed(id, second)
  })

  it('from an account to the machine\'s own sign-in to another account: each from the one before, and none for the same again', async () => {
    const id = 'cs-account-own-account'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    const second = await restarted(id, first, {})
    const third = await restarted(id, second, {})
    expect(signIns()).toEqual([['profile-a', '-']])
    const fourth = await restarted(id, third, { profileId: 'profile-b' })
    expect(signIns()).toEqual([['profile-a', '-'], ['-', 'profile-b']])
    closed(id, fourth)
  })

  it('from an account to an account that is the machine\'s own sign-in there: the carry goes to the machine\'s own', async () => {
    const id = 'cs-account-to-machine-own'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    // An account of this computer's with no folder signed in there, whose email the machine's own sign-in has.
    held.push({ id: 'profile-own', accountEmail: 'own@example.com', name: 'Own' })
    notThere.add('profile-own')
    const second = await restarted(id, first, { profileId: 'profile-own' })
    expect(signIns()).toEqual([['profile-a', '-']])
    closed(id, second)
  })

  it('a tab whose last start was on another machine runs none; the next switch there does', async () => {
    const id = 'cs-other-machine'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    machine = { ...MACHINE, did: 'fedcba9876543210fedcba9876543210', label: 'Other' }
    const second = await restarted(id, first, { profileId: 'profile-b' })
    expect(signIns()).toEqual([])
    const third = await restarted(id, second, { profileId: 'profile-a' })
    expect(signIns()).toEqual([['profile-b', 'profile-a']])
    closed(id, third)
  })

  it('a kept tab attached while its account is refused notes the account it names: the next switch carries from it', async () => {
    const id = 'cs-kept-refused'
    forgetRemoteHelperTab(id)
    machine = KEEPS
    const first = await started(id, KEPT_TAB, { profileId: 'profile-a' })
    // The app is closed: the machine keeps the session, and this run's record of the tab goes with it.
    closed(id, first)
    await until('let go', () => first.holder.attached === null)
    // Its account is signed out there now. The tab comes back and attaches: nothing is launched, nothing carried.
    notThere.add('profile-a')
    openSession(id)
    const back = remoteHelperPty(win, id, { ssh: KEPT_TAB, profileId: 'profile-a', remoteVia: 'helper' } as never, 100, 30)!
    await until('attached again', () => first.holder.attached !== null)
    expect(logs.some((l) => l.includes('attaching to it, nothing is launched (its account reads not-signed-in there)')), logs.join('\n')).toBe(true)
    expect(carries()).toEqual([])
    // Switch account: the session is ended there, and the tab starts on the other account.
    await endRemoteTab(id)
    back.kill()
    forgetRemoteHelperTab(id, true)
    const next = await started(id, { ...KEPT_TAB, reconnect: true }, { profileId: 'profile-b', remoteVia: 'helper' })
    expect(signIns()).toEqual([['profile-a', 'profile-b']])
    closed(id, next)
  })

  it('a closed tab opened again on another account runs none', async () => {
    const id = 'cs-closed'
    forgetRemoteHelperTab(id)
    const first = await started(id, TAB, { profileId: 'profile-a' })
    closed(id, first)
    const again = await started(id, TAB, { profileId: 'profile-b' })
    expect(carries()).toEqual([])
    expect(remoteTabConversation(id)).toBeUndefined()
    closed(id, again)
  })
})
