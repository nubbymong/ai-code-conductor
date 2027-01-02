/**
 * 2.1.3-beta.30 (plan lane L6; L5's hand-off 1): every exec a tab, the kept
 * list and the host reads run on a Windows machine runs from the Windows
 * table (its script host: kept.ts scriptHostOf, the record's flavour and
 * outer shell) with the one hash its launchers check (machines.ts
 * launchHash, over its three files), never the sh table with the helper's
 * SHA-256 alone; the host reads run its loaded `reads` (lane L8 part 1's fix
 * round), and the account field and the account scripts theirs (lane L8
 * part 2). A POSIX record runs as before.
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
import { windowsLoadedText, windowsScriptSpec } from '../../../src/main/remote-helper/scripts-windows'
import { listKept, scriptHostOf } from '../../../src/main/remote-helper/kept'
import { readHostForStart } from '../../../src/main/remote-helper/host-reads'
import { _resetHostAccountsForTest, accountFolder, accountsValues, prepareAccountFolder, readMachineAccounts, signOutListOnMachine, signOutOnMachine } from '../../../src/main/remote-helper/host-accounts'
import { CLAUDE_REMOTE_ACCOUNTS } from '../../../src/main/providers/claude/remote-launch'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { ExecCall, FakeAnswer } from './fake-ssh'
import { testReach } from './reach-fixtures'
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
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: INSTALL, runner: ssh, spec, log: () => {}, reach: testReach({ runner: ssh, machine: m, installId: INSTALL, quickMs: [10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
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
    expect(got.files).toEqual([{ ...reads[0], content: null }, { ...reads[1], content: file.toString('utf8'), bytes: file }])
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

  // Lane L8 part 1's second fix round (review MINOR): the config keeps a
  // session folder as typed, and the helper launches in a folder with a
  // trailing backslash or on a share, so the settings files' read takes both
  // as the script does: no new refusal, no new sentence. The script reads no
  // cwd or checkout file for a folder that is not a drive path.
  const readFrom = async (cwd: string, reads: Array<{ from: string; path: string }>, answered: (nonce: string) => string): Promise<{ stdin: string; files: Array<{ from: string; path: string; content: string | null }> }> => {
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'reads' ? { stdout: answered(c.values[0]) } : { code: 1 }) })
    const plan = { provider: 'claude', options: { cwd }, reads } as unknown as RemoteLaunchPlan
    const got = await readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: () => {} }, plan, remoteSessionId('win-folder'))
    expect(ssh.calls).toHaveLength(1)
    return { stdin: ssh.calls[0].stdin.toString('utf8'), files: got.files }
  }
  const SETTINGS = [{ from: 'home', path: '.claude/settings.json' }, { from: 'cwd', path: '.claude/settings.local.json' }]
  const cwdFileAnswer = (nonce: string): string => `AICC-RESULT ${nonce} f1 ok ${Buffer.from('{}\n').toString('hex')}\nAICC-RESULT ${nonce} end ok\n`

  it('a session folder with a trailing backslash reaches the reads exec without it', async () => {
    for (const typed of ['C:\\work\\proj\\', 'C:\\work\\proj\\\\\\']) {
      const got = await readFrom(typed, SETTINGS, cwdFileAnswer)
      expect(got.stdin, typed).toBe('C:\\work\\proj\nhome .claude/settings.json\ncwd .claude/settings.local.json\n')
      expect(got.files[1].content, typed).toBe('{}\n')
    }
  })

  it('a drive root stays a drive root, its own backslash kept', async () => {
    for (const typed of ['C:\\', 'C:\\\\']) {
      expect((await readFrom(typed, SETTINGS, cwdFileAnswer)).stdin, typed).toBe('C:\\\nhome .claude/settings.json\ncwd .claude/settings.local.json\n')
    }
  })

  it('a share path reaches the reads exec as it is, and no cwd file comes back for it, only the home ones', async () => {
    // The script's answer for a folder that is not a drive path: the home reads only.
    const homeOnly = (nonce: string): string => `AICC-RESULT ${nonce} f0 ok ${Buffer.from('{"a":1}\n').toString('hex')}\nAICC-RESULT ${nonce} end ok\n`
    for (const [typed, sent] of [['\\\\files.lan\\share\\proj', '\\\\files.lan\\share\\proj'], ['\\\\files.lan\\share\\proj\\', '\\\\files.lan\\share\\proj']] as const) {
      const got = await readFrom(typed, SETTINGS, homeOnly)
      expect(got.stdin, typed).toBe(`${sent}\nhome .claude/settings.json\ncwd .claude/settings.local.json\n`)
      expect(got.files, typed).toEqual([{ ...SETTINGS[0], content: '{"a":1}\n', bytes: Buffer.from('{"a":1}\n') }, { ...SETTINGS[1], content: null }])
    }
  })

  it('an account field runs the Windows table\'s field launcher with the machine\'s launch hash (lane L8 part 2, part 1\'s open point G1), and its one line is the account', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${launchHash(WINDOWS)}\nsomeone@example.invalid\n` }) })
    const logs: string[] = []
    const plan = {
      provider: 'claude',
      via: { accountField: () => ({ file: '.aicc/accounts/p1/.claude.json', key: 'oauthAccount.emailAddress' }) },
      options: { cwd: 'C:\\x' },
      reads: [],
    } as unknown as RemoteLaunchPlan
    const got = await readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: (l) => logs.push(l) }, plan, remoteSessionId('win-field'))
    expect(got.account).toEqual({ account: 'someone@example.invalid' })
    expect(logs).toEqual([])
    expect(ssh.windows).toEqual([true])
    expect(ssh.calls.map((c) => c.script)).toEqual(['field'])
    expect(ssh.calls[0].values.slice(1)).toEqual([WINDOWS.did, INSTALL, WINDOWS.helper.folder, launchHash(WINDOWS), '.aicc/accounts/p1/.claude.json', 'oauthAccount.emailAddress'])
  })

  it('an account field longer than the Windows field launcher takes is not read, and says why; no exec', async () => {
    const ssh = new FakeWindowsSsh({ answer: () => ({ code: 1 }) })
    const logs: string[] = []
    const plan = { provider: 'claude', via: { accountField: () => ({ file: `${'a'.repeat(120)}/${'b'.repeat(60)}`, key: 'k' }) }, options: { cwd: 'C:\\x' }, reads: [] } as unknown as RemoteLaunchPlan
    const got = await readHostForStart({ runner: ssh, machine: WINDOWS, installId: INSTALL, log: (l) => logs.push(l) }, plan, remoteSessionId('win-field-long'))
    expect(got.account).toEqual({ notShown: 'not-read' })
    expect(logs.join('\n')).toMatch(/the account on win\.lan was not read \(remote-helper Windows script field: the field file is not one the session helper takes\)/)
    expect(ssh.calls).toEqual([])
  })
})

// 2.1.3-beta.30 (lane L6's fix round, review MINOR): an account-bound tab's
// start reads the machine's sign-ins and brings its account's folder up to
// date, and Remove and a sign-out sign out there. Lane L8 part 2 (step L8.1):
// on a Windows machine each runs the Windows table's loaded script, never the
// sh text; the accounts read names the machine's launch hash, and the account
// folder's settings copy is the script's last value, its standard input
// being its own text.
describe('host-accounts.ts on a Windows machine', () => {
  const VIA = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [] }
  beforeEach(() => _resetHostAccountsForTest())

  it('the accounts read, the account folder\'s write and each sign-out run the Windows table\'s loaded scripts, and their answers read as the sh table\'s', async () => {
    const answer = (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      if (c.script === 'accounts') return { stdout: `AICC-HASH ${n} ok ${launchHash(WINDOWS)}\nAICC-FIELD ${n} own id\n{"oauthAccount":{"emailAddress":"own@example.invalid"}}\nAICC-FIELD ${n} own cr\nAICC-FIELD ${n} p1 id\n{"oauthAccount":{"emailAddress":"p1@example.invalid"}}\nAICC-FIELD ${n} p1 cr\nAICC-RESULT ${n} end ok\n` }
      if (c.script === 'account') return { stdout: `AICC-RESULT ${n} own CLAUDE.md\nAICC-RESULT ${n} own projects\nAICC-RESULT ${n} end ok\n` }
      if (c.values[3] === 'own') return { stdout: `AICC-RESULT ${n} logout 0\nAICC-RESULT ${n} end ok\n` }
      if (c.values[3] === 'folder') return { stdout: `AICC-RESULT ${n} out p1 0\nAICC-RESULT ${n} removed p1\nAICC-RESULT ${n} end ok\n` }
      return { stdout: `AICC-RESULT ${n} out p1 0\nAICC-RESULT ${n} removed p1\nAICC-RESULT ${n} left p2\nAICC-RESULT ${n} end ok\n` }
    }
    const ssh = new FakeWindowsSsh({ answer })
    const logs: string[] = []
    const ctx = { runner: ssh, installId: INSTALL, log: (l: string) => logs.push(l) }
    await readMachineAccounts(ctx, WINDOWS, VIA)
    expect(logs.filter((l) => l.includes('were not read'))).toEqual([])
    expect(await prepareAccountFolder(ctx, WINDOWS, VIA, 'p1', 'make', '{"a":1}\n')).toMatchObject({ ok: true, own: ['CLAUDE.md', 'projects'] })
    // Lane L8 part 2's fix round (review MAJOR): a shared file is a copy there, so one the account changed is its own,
    // not a copy; a shared folder is still a link (a junction). No sentence says a file is not given to the account.
    expect(logs).toContain('[remote-helper] p1: its folder on win.lan keeps its own CLAUDE.md, not a copy of the one in ~/.claude')
    expect(logs).toContain('[remote-helper] p1: its folder on win.lan keeps its own projects, not a link to ~/.claude')
    expect(logs.join('\n')).not.toMatch(/no link to|links folders only/)
    expect(await signOutOnMachine(ctx, WINDOWS, VIA, 'own')).toEqual({ ok: true, logout: 0, removed: false, gone: false })
    expect(await signOutOnMachine(ctx, WINDOWS, VIA, { profileId: 'p1' })).toEqual({ ok: true, logout: 0, removed: true, gone: false })
    expect(await signOutListOnMachine(ctx, WINDOWS, VIA, ['p1', 'p2'])).toMatchObject({ ok: true, deviceGone: false, left: ['p2'] })
    expect(ssh.windows).toEqual([true, true, true, true, true])
    expect(ssh.calls.map((c) => c.script)).toEqual(['accounts', 'account', 'signout', 'signout', 'signout'])
    // The sh table's values, read back from each loaded text; the settings copy's bytes as its input.
    expect(ssh.calls[0].values.slice(3)).toEqual(accountsValues(WINDOWS, VIA))
    expect(ssh.calls[1].values.slice(3)).toEqual(['p1', 'make', '.claude', VIA.links.folders.join(','), VIA.links.files.join(','), 'settings.json', '8', 'any', '-'])
    expect(ssh.calls[1].stdin.toString('utf8')).toBe('{"a":1}\n')
    expect(ssh.calls[2].values.slice(3)).toEqual(['own', '-', VIA.configVar, VIA.signOut.program, VIA.signOut.args.join(',')])
  })

  it('an account folder\'s write with no settings copy, or one kept, sends `-` as its bytes', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: `AICC-RESULT ${c.values[0]} end ok\n` }) })
    const ctx = { runner: ssh, installId: INSTALL, log: () => {} }
    expect(await prepareAccountFolder(ctx, WINDOWS, VIA, 'p1', 'refresh', 'keep')).toMatchObject({ ok: true })
    expect(await prepareAccountFolder(ctx, WINDOWS, VIA, 'p1', 'refresh', null)).toMatchObject({ ok: true })
    expect(ssh.calls.map((c) => [...c.values.slice(-3, -1), c.stdin.length])).toEqual([['keep', 'any', 0], ['0', 'any', 0]])
  })

  it('a Windows account folder\'s settings file is written or removed only when it is still what was read: compared after the staging, right before the move (ADR-068)', () => {
    const text = windowsLoadedText('account', windowsScriptSpec('account'), ['a'.repeat(32), WINDOWS.did, INSTALL, 'p1', 'refresh', '.codex', 'sessions', 'AGENTS.md', 'config.toml', '8', '-', '-', '-'])
    const line = text.split('\n').find((l) => l.startsWith("if($Z -cne 'keep')"))!
    const staged = line.indexOf('[IO.File]::WriteAllBytes($sw,$bt)')
    const compared = line.indexOf('if(AiccWas $sf){')
    expect(staged).toBeGreaterThan(-1)
    expect(compared).toBeGreaterThan(staged)
    // The link's delete, the replace and the move all come after the compare.
    for (const after of ['[IO.File]::Delete($sf)', '[IO.File]::Replace($sw,$sf', '[IO.File]::Move($sw,$sf)']) expect(line.indexOf(after), after).toBeGreaterThan(compared)
    expect(line).toContain('}else{[IO.File]::Delete($sw);AiccOut settings changed}')
    expect(line).toContain('}elseif(AiccWas $sf){')
    expect(text).toContain("function AiccWas($p){$ok=$YH -ceq 'any';if(!$ok){$pa=[int]([IO.FileInfo]$p).Attributes;if($pa -eq -1){$ok=$YH -ceq '-'}elseif(!($pa -band 1040)){try{$ok=(AiccHb ([IO.File]::ReadAllBytes($p))) -ceq $YH}catch{}}};$ok}")
  })

  it('a program\'s own settings file on a Windows machine is sent with what it must still be, and an answer that it is not that is read back (ADR-068)', async () => {
    const via = { ...VIA, settings: { file: 'prefs.toml', accountFolder: '', whole: false, choices: [], compose: () => ({ text: null, leftOut: [], own: [] }) } } as unknown as typeof VIA
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: `AICC-RESULT ${c.values[0]} settings changed\nAICC-RESULT ${c.values[0]} end ok\n` }) })
    const held = 'c'.repeat(64)
    expect(await prepareAccountFolder({ runner: ssh, installId: INSTALL, log: () => {} }, WINDOWS, via, 'p1', 'refresh', 'a = 1\n', held)).toMatchObject({ ok: true, settingsChanged: true })
    expect(ssh.calls[0].values.slice(9)).toEqual(['6', held, '-'])
    expect(ssh.calls[0].stdin.toString('utf8')).toBe('a = 1\n')
  })

  // Lane L8 part 2's NIT round: the account script's copy path has its own refusal word. A shared file that cannot
  // be read, a copy that cannot be written and its record that cannot be written each read to the user as the
  // copy's sentence; only a junction that cannot be made reads as the link's. The words are read out of the
  // script's own text, so a change of a word there reaches this row.
  it('a Windows account folder\'s copy that fails (its shared file read, the copy, its record) reaches the user as the copy sentence, a link that cannot be made as the link sentence', async () => {
    const text = windowsLoadedText('account', windowsScriptSpec('account'), ['a'.repeat(32), WINDOWS.did, INSTALL, 'p1', 'make', '.claude', VIA.links.folders.join(','), VIA.links.files.join(','), 'settings.json', 'keep', 'any', '-', '-'])
    const lines = text.split('\n')
    const copyLoop = lines.filter((l) => l.startsWith("foreach($nm in $E.Split(','))"))
    const linkLoop = lines.filter((l) => l.startsWith("foreach($nm in $L.Split(','))"))
    expect(copyLoop).toHaveLength(1)
    expect(linkLoop).toHaveLength(1)
    // The copy loop's refusals other than a link's removal: the shared file's read, the copy's write, its record's write.
    const copyWords = [...copyLoop[0].matchAll(/AiccNo '([a-z-]+)'/g)].map((m) => m[1]).filter((w) => w !== 'cannot-relink')
    expect(copyWords).toEqual(['cannot-copy', 'cannot-copy', 'cannot-copy'])
    const linkWords = [...linkLoop[0].matchAll(/AiccJn \$ln \$tg\)\)\{AiccNo '([a-z-]+)'\}/g)].map((m) => m[1])
    expect(linkWords).toEqual(['cannot-link'])
    const why = async (word: string): Promise<string | undefined> => {
      const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: `AICC-RESULT ${c.values[0]} end refused ${word}\n` }) })
      const r = await prepareAccountFolder({ runner: ssh, installId: INSTALL, log: () => {} }, WINDOWS, VIA, 'p1', 'make', 'keep')
      return r.ok ? undefined : r.why
    }
    const lead = "the account's folder on win.lan was not made: "
    for (const w of new Set(copyWords)) expect(await why(w), w).toBe(lead + "a shared file could not be read, or its copy in the account's folder could not be written")
    expect(await why(linkWords[0])).toBe(lead + "a link in the account's folder could not be made")
  })

  it('an account\'s folder on a Windows machine is under its profile folder, its names joined by backslashes', () => {
    expect(accountFolder(WINDOWS, 'p1')).toBe('C:\\Users\\ops\\.aicc\\accounts\\p1')
    expect(accountFolder({ ...WINDOWS, home: 'C:\\Users\\ops\\' }, 'p1')).toBe('C:\\Users\\ops\\.aicc\\accounts\\p1')
    expect(accountFolder(POSIX, 'p1')).toBe('/home/dev/.aicc/accounts/p1')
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
