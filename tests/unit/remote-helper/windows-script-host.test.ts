/**
 * 2.1.3-beta.30 (plan lane L6; L5's hand-off 1): every exec a tab, the kept
 * list and the host reads run on a Windows machine runs from the Windows
 * table (its script host: kept.ts scriptHostOf, the record's flavour and
 * outer shell) with the one hash its launchers check (machines.ts
 * launchHash, over its three files), never the sh table with the helper's
 * SHA-256 alone. A script the Windows table has no row for yet (the account
 * field) is refused with its sentence before any exec, where the sh text
 * would have gone to a Windows shell; the host reads run its loaded `reads`
 * (lane L8 part 1's fix round). A POSIX record runs as before.
 *
 * PURE: a fake ssh that answers either table (fake-ssh-windows.ts) and a
 * fake holder.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId, type RemoteLaunchPlan } from '../../../src/main/remote-helper/session'
import { launchHash, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { listKept, scriptHostOf } from '../../../src/main/remote-helper/kept'
import { readHostForStart } from '../../../src/main/remote-helper/host-reads'
import { _resetHostAccountsForTest, accountsValues, prepareAccountFolder, readMachineAccounts, signOutListOnMachine, signOutOnMachine } from '../../../src/main/remote-helper/host-accounts'
import { CLAUDE_REMOTE_ACCOUNTS } from '../../../src/main/providers/claude/remote-launch'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { ExecCall, FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const INSTALL = 'f'.repeat(32)

describe('kept.ts scriptHostOf: the table a machine\'s execs run from', () => {
  it('a Windows record\'s flavour and outer shell; posix for any other record', () => {
    expect(scriptHostOf(WINDOWS)).toEqual({ flavour: 'windows', outerShell: 'powershell' })
    expect(scriptHostOf({ ...WINDOWS, outerShell: undefined })).toEqual({ flavour: 'windows' })
    expect(scriptHostOf(POSIX)).toEqual({ flavour: 'posix' })
  })
  it('a Windows record\'s launch hash is not its helper\'s SHA-256 (the fixture tells them apart)', () => {
    expect(launchHash(WINDOWS)).not.toBe(SHA)
    expect(launchHash(POSIX)).toBe(SHA)
  })
})

describe('a tab\'s execs on a Windows machine: the hold and the bridge, from the Windows table', () => {
  let store: string
  beforeAll(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-win-host-')) })
  afterAll(() => { fs.rmSync(store, { recursive: true, force: true }) })
  const until = async (what: string, ok: () => boolean, ms = 4000): Promise<void> => {
    const start = Date.now()
    while (!ok()) {
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }

  async function run(m: RemoteMachineRecord, id: string) {
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    const pipe = m.flavour === 'windows'
    const holdAnswer = (c: ExecCall): FakeAnswer => {
      const endpoint = pipe ? `\\\\.\\pipe\\aicc-helper-${sid}-${'0123456789abcdef'.repeat(2)}` : `/tmp/aicc-1000/${sid}-0123456789abcdef.sock`
      const record: HolderRecord = { ...holder.record(), endpoint }
      return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify(record)}\n` }
    }
    const listAnswer = (c: ExecCall): FakeAnswer => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` })
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c) : c.script === 'list' ? listAnswer(c) : { code: 0 }), bridge: () => holder.connect() })
    const cli = pipe ? { program: 'C:\\Users\\ops\\.local\\bin\\claude.exe', args: [], env: {} } : { program: '/home/dev/.local/bin/claude', args: [], env: {} }
    const spec = remoteLaunchSpec(m, cli, {}, undefined, 80, 24)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: INSTALL, runner: ssh, spec, log: () => {}, reconnectDelaysMs: [10], sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    await until('the launch', () => holder.launch !== null)
    pty.kill()
    await pty.ended
    return ssh
  }

  it('each exec is a Windows table command, the launchers given the machine\'s launch hash', async () => {
    const ssh = await run(WINDOWS, 'win-host-tab')
    expect(ssh.calls.map((c) => c.script)).toEqual(['hold', 'bridge'])
    expect(ssh.windows).toEqual([true, true])
    for (const c of ssh.calls) expect(c.values[4], c.script).toBe(launchHash(WINDOWS))
  })

  it('a POSIX record\'s execs are the sh table\'s, with its helper\'s SHA-256, as before', async () => {
    const ssh = await run(POSIX, 'posix-host-tab')
    expect(ssh.calls.map((c) => c.script)).toEqual(['hold', 'bridge'])
    expect(ssh.windows).toEqual(ssh.calls.map(() => false))
    for (const c of ssh.calls) expect(c.values[4], c.script).toBe(SHA)
  })
})

describe('kept.ts listKept and host-reads.ts on a Windows machine', () => {
  it('the kept list runs from the Windows table with the launch hash', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` } : { code: 1 }) })
    expect(await listKept({ runner: ssh, installId: INSTALL, log: () => {} }, WINDOWS)).toEqual({ ok: true, sessions: [] })
    expect(ssh.windows).toEqual([true])
    expect(ssh.calls[0].values[4]).toBe(launchHash(WINDOWS))
  })

  // Lane L8 part 1's fix round (review MAJOR 1): the Windows table's `reads`,
  // a loaded script (C3), so a Claude Code tab there reads its settings files.
  it('a host read runs the Windows table\'s reads, a loaded script whose input is the sh table\'s; a session folder that is not a drive path, or a name Windows reads as another, starts nothing', async () => {
    const file = Buffer.from('{"hooks":{}}\n', 'utf8')
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'reads' ? { stdout: `AICC-RESULT ${c.values[0]} f1 ok ${file.toString('hex')}\nAICC-RESULT ${c.values[0]} end ok\n` } : { code: 1 }) })
    const logs: string[] = []
    const reads = [{ from: 'home', path: '.claude/settings.json' }, { from: 'cwd', path: '.claude/settings.local.json' }]
    const plan = { provider: 'claude', options: { cwd: 'C:\\work\\proj' }, reads } as unknown as RemoteLaunchPlan
    const got = await readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: (l) => logs.push(l) }, plan, remoteSessionId('win-reads'))
    expect(got.files).toEqual([{ ...reads[0], content: null }, { ...reads[1], content: file.toString('utf8') }])
    expect(ssh.windows).toEqual([true])
    expect(ssh.calls[0].script).toBe('reads')
    // The loaded script's input is the sh table's standard input, as it was.
    expect(ssh.calls[0].stdin.toString('utf8')).toBe('C:\\work\\proj\nhome .claude/settings.json\ncwd .claude/settings.local.json\n')
    for (const [cwd, path, why] of [['/x', '.claude/settings.json', /not an absolute path/], ['C:\\work\\proj', 'nul/settings.json', /Windows reads as another/], ['C:\\work\\proj', 'settings.json.', /Windows reads as another/]] as const) {
      const bad = { ...plan, options: { cwd }, reads: [{ from: 'cwd', path }] } as unknown as RemoteLaunchPlan
      await expect(readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: (l) => logs.push(l) }, bad, remoteSessionId('win-bad')), `${cwd} ${path}`).rejects.toThrow(why)
    }
    expect(ssh.calls).toHaveLength(1)
  })

  it('an account field, which the Windows table has no row for yet (its field mode reads HOME), is refused before any exec', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\nsomeone@example.invalid\n` }) })
    const logs: string[] = []
    const plan = {
      provider: 'claude',
      via: { accountField: () => ({ file: '.claude.json', key: 'oauthAccount.emailAddress' }) },
      options: { cwd: 'C:\\x' },
      reads: [],
    } as unknown as RemoteLaunchPlan
    const fieldOnly = plan
    const got = await readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: (l) => logs.push(l) }, fieldOnly, remoteSessionId('win-field'))
    expect(got.account).toEqual({ notShown: 'not-read' })
    expect(logs.join('\n')).toMatch(/the account on win\.lan was not read \(remote-helper script field has no Windows script in this build \(L8\.2\)\)/)
    expect(ssh.calls).toEqual([])
  })
})

// 2.1.3-beta.30 (lane L6's fix round, review MINOR): an account-bound tab's
// start reads the machine's sign-ins and brings its account's folder up to
// date, and Remove and a sign-out sign out there. On a Windows machine each
// is refused before any exec until its table has the script (plan step
// L8.1), never sent the sh text; the accounts read names the machine's launch hash.
describe('host-accounts.ts on a Windows machine', () => {
  const VIA = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [] }
  const later = (name: string): string => `remote-helper script ${name} has no Windows script in this build (L8.1)`
  beforeEach(() => _resetHostAccountsForTest())

  it('the accounts read, the account folder\'s write and each sign-out are refused before any exec', async () => {
    const ssh = new FakeWindowsSsh({ answer: () => ({ code: 1 }) })
    const logs: string[] = []
    const ctx = { runner: ssh, installId: INSTALL, log: (l: string) => logs.push(l) }
    await readMachineAccounts(ctx, WINDOWS, VIA)
    expect(logs).toContain(`[remote-helper] the accounts on win.lan were not read (${later('accounts')})`)
    for (const mode of ['make', 'refresh', 'adopt'] as const) expect(await prepareAccountFolder(ctx, WINDOWS, VIA, 'p1', mode, null), mode).toEqual({ ok: false, why: later('account') })
    expect(await signOutOnMachine(ctx, WINDOWS, VIA, 'own')).toEqual({ ok: false, why: later('signout') })
    expect(await signOutOnMachine(ctx, WINDOWS, VIA, { profileId: 'p1' })).toEqual({ ok: false, why: later('signout') })
    expect(await signOutListOnMachine(ctx, WINDOWS, VIA, ['p1'])).toMatchObject({ ok: false, why: later('signout') })
    expect(ssh.calls).toEqual([])
  })

  it('the accounts read\'s launcher is given the machine\'s launch hash; a POSIX record runs the sh table with its helper\'s SHA-256, as before', async () => {
    expect(accountsValues(WINDOWS, VIA)[1]).toBe(launchHash(WINDOWS))
    expect(accountsValues(POSIX, VIA)[1]).toBe(SHA)
    const ssh = new FakeWindowsSsh({ answer: () => ({ code: 1 }) })
    await readMachineAccounts({ runner: ssh, installId: INSTALL, log: () => {} }, POSIX, VIA)
    await prepareAccountFolder({ runner: ssh, installId: INSTALL, log: () => {} }, POSIX, VIA, 'p1', 'refresh', null)
    await signOutOnMachine({ runner: ssh, installId: INSTALL, log: () => {} }, POSIX, VIA, 'own')
    expect(ssh.calls.map((c) => c.script)).toEqual(['accounts', 'account', 'signout'])
    expect(ssh.windows).toEqual([false, false, false])
    expect(ssh.calls[0].values[4]).toBe(SHA)
  })
})
