/**
 * 2.1.3-beta.30, lane L8 part 1 (plan step L8.2, with L4.5 and L4.10): a
 * Windows machine's run mode, reviews and CLI reads through the session
 * helper. Each exec goes from the Windows table (scripts-windows.ts), never
 * the sh text, with the launch hash of the row's three files; a command
 * file (an npm-installed CLI) runs through cmd.exe from the system folder on
 * the exact line the launch's shim rule builds; the run mode's own words on
 * standard error are found anywhere in a line there (fact F2).
 *
 * A fake ssh reads each command back (its table, its script and its values)
 * and answers as a Windows host would, its status line on standard error
 * (C1). Nothing is started.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import type { ChildProcess } from 'child_process'
import { RemoteMachines, launchHash, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { readHostReviewMaterial, runOnHost, runModeSaid, hostRunRequest, type HostReviewCtx } from '../../../src/main/remote-helper/review'
import { hostRunEnv, sessionFilesExec, windowsStartGap } from '../../../src/main/remote-helper/session'
import { scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_LATER, WINDOWS_SCRIPT_NAMES, hasWindowsScript, WINDOWS_STATUS_MARKER, windowsScriptSpec, windowsScriptText, windowsUploadLines } from '../../../src/main/remote-helper/scripts-windows'
import type { ProviderRemoteReview } from '../../../src/main/providers/core'
import type { SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { FakeChild } from './fake-ssh'
import { readLoadedScript, readWindowsCommand } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const HASHES = [SHA, 'c'.repeat(64), 'd'.repeat(64)]
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const CMD = 'C:\\Windows\\System32\\cmd.exe'
const SHIM = 'C:\\Users\\ops\\AppData\\Roaming\\npm\\tool.cmd'
const EXE = 'C:\\Users\\ops\\.local\\bin\\tool.exe'
/** A Windows record as L5's provision writes one (machines.ts). */
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: null, logind: undefined,
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: HASHES },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', local: 'C:\\Users\\ops\\AppData\\Local',
}
const INSTALL = 'f'.repeat(32)
/** A CLI on the POSIX machine. */
const POSIX_TOOL = '/home/dev/.local/bin/tool'

/** One exec as the fake read it back. */
interface Call { script: ScriptName; values: string[]; windows: boolean; stdin: Buffer }
interface Answer { stdout?: string; stderr?: string; code?: number }

/** The script and values a command runs: an sh one by its text; a Windows
 *  one by decoding its base64 and finding the table's script that makes the
 *  same text with the values its values line holds. */
function readCommand(command: string): Omit<Call, 'stdin'> & { loader?: { text: string; form: 1 | 2 } } {
  const sh = /^\/bin\/sh -c '([^']*)' aicc (.*)$/.exec(command)
  if (sh) {
    const script = (['run', 'reviewread', 'cliread', 'files', 'reads'] as ScriptName[]).find((n) => scriptText(n) === sh[1])
    if (!script) throw new Error('an unknown sh script')
    return { script, values: sh[2].split(' '), windows: false }
  }
  const b64 = /-EncodedCommand ([A-Za-z0-9+/=]+)$/.exec(command)
  if (!b64) throw new Error(`not a fixed-script command: ${command.slice(0, 80)}`)
  // A loaded script's loader (C3): its script is read from its text, on standard input (Ssh.spawn).
  const loaded = readWindowsCommand(command)
  if (loaded?.loader !== undefined) return { script: loaded.script, values: loaded.values, windows: true, loader: { text: loaded.loader, form: loaded.form } }
  const text = Buffer.from(b64[1], 'base64').toString('utf16le')
  const line = text.split('\n').find((l) => l.startsWith('$N = '))!
  const values = [...line.matchAll(/\$[A-Z] = '([^']*)'/g)].map((m) => m[1])
  for (const name of WINDOWS_SCRIPT_NAMES) {
    if (windowsScriptSpec(name).values.length + 3 !== values.length) continue
    try { if (windowsScriptText(name, values, 1) === text) return { script: name, values, windows: true } } catch { /* not this one */ }
  }
  throw new Error('an unknown Windows script')
}

/** A fake ssh: each exec answered by `answer`, a Windows one with its status line on standard error. */
class Ssh implements SshRunner {
  readonly calls: Call[] = []
  private pid = 62000
  constructor(public answer: (c: Call) => Answer) {}
  sshPath(): string { return 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' }
  env(): Record<string, string> { return {} }
  version = async (): Promise<[number, number] | null> => [9, 5]
  spawn = ((_file: string, args: readonly string[]): ChildProcess => {
    const child = new FakeChild(this.pid++)
    const read = readCommand(args[args.length - 1])
    const chunks: Buffer[] = []
    child.stdin.on('data', (b: Buffer) => chunks.push(b))
    child.stdin.on('finish', () => {
      const { loader, ...rest } = read
      const stdin = Buffer.concat(chunks)
      // A loaded script: the sh table's script, values and standard input.
      const got = loader ? readLoadedScript(loader.text, read.values, loader.form, stdin) : null
      const call: Call = got ? { script: got.script, values: got.values, windows: true, stdin: got.input } : { ...rest, stdin }
      this.calls.push(call)
      setImmediate(() => {
        const a = this.answer(call)
        if (a.stdout) child.stdout.write(a.stdout)
        const status = call.windows ? `${WINDOWS_STATUS_MARKER} ${call.values[0]} ${a.code ?? 0}\n` : ''
        child.stderr.write(`${a.stderr ?? ''}${status}`)
        child.finish(a.code ?? 0)
      })
    })
    return child as unknown as ChildProcess
  }) as SshRunner['spawn']
}

let logs: string[] = []
beforeEach(() => { logs = [] })
const ctx = (runner: SshRunner): HostReviewCtx => ({ runner, installId: INSTALL, log: (l) => { logs.push(l) } })
/** The run mode's result line for nonce `n` (helper/src/run.rs). */
const ok = (n: string, code = 0) => `AICC-RESULT ${n} ${JSON.stringify({ code, signal: null, timeout: false, cut: false })}\n`
const requestOf = (c: Call) => JSON.parse(c.stdin.toString('utf8').split('\n')[0]) as Record<string, unknown>

describe('the run mode on a Windows machine (L8.2, L4.5)', () => {
  it('runs from the Windows table with the launch hash of the three files, never the sh text or the helper\'s own hash', async () => {
    const ssh = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n{"type":"x"}\n${ok(c.values[0])}` }))
    const r = await runOnHost(ctx(ssh), WINDOWS, { argv: [EXE, 'exec', '--json', '-'], cwd: 'C:\\work\\proj', env: hostRunEnv(WINDOWS) }, 'the prompt\n', 300_000)
    expect(r.failure).toBeUndefined()
    expect(r.outcome).toEqual({ code: 0, signal: null, timeout: false, cut: false })
    expect(r.stdout).toBe('{"type":"x"}\n')
    const call = ssh.calls[0]
    expect(call.windows).toBe(true)
    expect(call.script).toBe('run')
    expect(call.values.slice(1)).toEqual([WINDOWS.did, INSTALL, WINDOWS.helper.folder, launchHash(WINDOWS), '300'])
    expect(launchHash(WINDOWS)).not.toBe(WINDOWS.helper.sha256)
    // A program (.exe) goes as it is; its environment is none of the record's: the run mode lays it over the logon's own.
    expect(requestOf(call)).toEqual({ argv: [EXE, 'exec', '--json', '-'], cwd: 'C:\\work\\proj', env: {} })
    expect(call.stdin.toString('utf8').split('\n').slice(1).join('\n')).toBe('the prompt\n')
  })

  it('a POSIX machine is as before: the sh table, the helper\'s own hash, and the account\'s variables', async () => {
    const ssh = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${ok(c.values[0])}` }))
    await runOnHost(ctx(ssh), POSIX, { argv: [POSIX_TOOL, 'exec'], cwd: '/home/dev/proj', env: hostRunEnv(POSIX) }, '', 300_000)
    expect(ssh.calls[0].windows).toBe(false)
    expect(ssh.calls[0].values.slice(1)).toEqual([POSIX.did, INSTALL, POSIX.helper.folder, SHA, '300'])
    expect(hostRunEnv(POSIX)).toEqual({ HOME: '/home/dev', USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', PATH: POSIX.path, LANG: 'C.UTF-8' })
    expect(hostRunEnv(WINDOWS)).toEqual({})
    expect(Object.keys(requestOf(ssh.calls[0]))).toEqual(['argv', 'cwd', 'env'])
  })

  it('a command file runs through cmd.exe from the system folder on the exact line the shim rule builds (L4.10)', async () => {
    const ssh = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n${ok(c.values[0])}` }))
    await runOnHost(ctx(ssh), WINDOWS, { argv: [SHIM, 'exec', '--model', 'gpt-5'], cwd: 'C:\\work\\proj', env: {} }, '', 300_000)
    expect(requestOf(ssh.calls[0])).toEqual({ argv: [CMD], cwd: 'C:\\work\\proj', env: {}, line: `"${CMD}" /d /v:off /s /c ""${SHIM}" "exec" "--model" "gpt-5""` })
    expect(hostRunRequest(WINDOWS, [EXE, 'a'])).toEqual({ argv: [EXE, 'a'] })
    expect(hostRunRequest(POSIX, [POSIX_TOOL, 'a'])).toEqual({ argv: [POSIX_TOOL, 'a'] })
  })

  it('a value cmd.exe would act on, or a program that is neither a program nor a command file, starts nothing and sends nothing', async () => {
    const ssh = new Ssh(() => ({ code: 0 }))
    const bad = await runOnHost(ctx(ssh), WINDOWS, { argv: [SHIM, 'exec', '50%'], cwd: 'C:\\work', env: {} }, '', 300_000)
    expect(bad.failure).toMatch(/holds a character cmd\.exe would act on/)
    const neither = await runOnHost(ctx(ssh), WINDOWS, { argv: ['C:\\x\\tool.ps1'], cwd: 'C:\\work', env: {} }, '', 300_000)
    expect(neither.failure).toMatch(/neither a program \(\.exe\) nor a command file/)
    expect(ssh.calls).toHaveLength(0)
  })

  it('the run mode\'s own words are found anywhere in a line on Windows (an outer PowerShell may put words in front), at a line\'s start elsewhere', async () => {
    const words = 'aicc-helper: run: the program C:\\x\\tool.exe is not a file there, so nothing was started'
    const prefixed = `powershell.exe : ${words}\r\n    + CategoryInfo : NotSpecified\r\n`
    expect(runModeSaid(prefixed, true)).toBe('the program C:\\x\\tool.exe is not a file there, so nothing was started')
    expect(runModeSaid(prefixed, false)).toBeNull()
    expect(runModeSaid(`${words}\n`, false)).toBe('the program C:\\x\\tool.exe is not a file there, so nothing was started')
    expect(runModeSaid('nothing of its own\n', true)).toBeNull()
    const ssh = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n`, stderr: prefixed, code: 1 }))
    const r = await runOnHost(ctx(ssh), WINDOWS, { argv: [EXE], cwd: 'C:\\work', env: {} }, '', 300_000)
    expect(r.failure).toBe('the session helper started nothing there: the program C:\\x\\tool.exe is not a file there, so nothing was started')
    // The same words with something in front, from a POSIX machine, are not the run mode's.
    const posix = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n`, stderr: `rc: ${words}\n`, code: 1 }))
    expect((await runOnHost(ctx(posix), POSIX, { argv: [POSIX_TOOL], cwd: '/home/dev', env: {} }, '', 300_000)).failure).toMatch(/gave no result line/)
  })
})

// Lane L8 part 1's fix round (review MAJOR 2): the Windows table's
// `reviewread`, a loaded script (C3) whose one value is the sh table's
// request, answered in the sh table's lines.
describe('a review\'s read of the change on a Windows machine (L8.2)', () => {
  const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')
  const line = (n: string, ...words: string[]): string => `AICC-RESULT ${n} ${words.join(' ')}\n`

  it('goes to the machine\'s own table as a loaded script, its one value the request the sh table takes; named files come back as on any machine', async () => {
    expect(hasWindowsScript('reviewread')).toBe(true)
    expect(Object.keys(WINDOWS_LATER)).not.toContain('reviewread')
    const ssh = new Ssh((c) => ({ stdout: line(c.values[0], 'file', hex('src/a.ts'), hex('x = 1\n')) + line(c.values[0], 'binary', hex('README.md')) + line(c.values[0], 'end', 'ok') }))
    const r = await readHostReviewMaterial(ctx(ssh), WINDOWS, { cwd: 'C:\\work\\proj', mode: 'paths', paths: ['src/a.ts', 'README.md'] })
    expect(r).toEqual({ ok: true, kind: 'files', files: [{ path: 'src/a.ts', text: 'x = 1\n' }, { path: 'README.md', binary: true }] })
    expect(ssh.calls).toHaveLength(1)
    expect([ssh.calls[0].windows, ssh.calls[0].script, ssh.calls[0].values.slice(1)]).toEqual([true, 'reviewread', [WINDOWS.did, INSTALL]])
    expect(ssh.calls[0].stdin.toString('utf8')).toBe('C:\\work\\proj\npaths\nsrc/a.ts\nREADME.md\n')
  })

  it('a working tree\'s change, and a range, come back as the diff; the range as this computer reads it', async () => {
    const ssh = new Ssh((c) => ({ stdout: line(c.values[0], 'diff', hex('diff --git a/x b/x\n')) + line(c.values[0], 'end', 'ok') }))
    expect(await readHostReviewMaterial(ctx(ssh), WINDOWS, { cwd: 'C:\\work\\proj', mode: 'working' })).toEqual({ ok: true, kind: 'diff', diff: 'diff --git a/x b/x\n' })
    expect(await readHostReviewMaterial(ctx(ssh), WINDOWS, { cwd: 'C:\\work\\proj', mode: 'range', range: 'HEAD~1..HEAD' })).toEqual({ ok: true, kind: 'diff', diff: 'diff --git a/x b/x\n' })
    expect(ssh.calls.map((c) => c.stdin.toString('utf8'))).toEqual(['C:\\work\\proj\nworking\n', 'C:\\work\\proj\nrange\nHEAD~1..HEAD\n'])
  })

  it('the Windows table\'s own refusals are said in the user\'s words, naming the file where one is named', async () => {
    const cases: Array<[string[], string]> = [
      [['end', 'refused', 'project-through-link'], 'the session\'s folder on Win (ops@win.lan:22) is reached through a link or a junction; set the folder it leads to in the session config'],
      [['path', hex('src/a.ts')], 'how many names "src/a.ts" has could not be read, so it is not sent'],
      [['path', hex('src/a.ts')], '"src/a.ts" could not be opened'],
      [['end', 'refused', 'bad-text'], 'the script did not arrive whole there'],
    ]
    const ends = ['', 'file-links-unread', 'file-unreadable', '']
    for (const [i, [words, said]] of cases.entries()) {
      const ssh = new Ssh((c) => ({ stdout: words[0] === 'path' ? line(c.values[0], ...words) + line(c.values[0], 'end', 'refused', ends[i]) : line(c.values[0], ...words) }))
      expect(await readHostReviewMaterial(ctx(ssh), WINDOWS, { cwd: 'C:\\work\\proj', mode: 'paths', paths: ['src/a.ts'] }), said).toEqual({ ok: false, message: said })
    }
  })
})

/** A CLI's read of its model list, as a reviewing package names one (core's ProviderRemoteReview). */
const REVIEWER = {
  program: 'tool',
  modelListRead: { words: ['debug', 'models', '--bundled'], configVariable: 'TOOL_HOME' },
  parseModelList: (text: string) => (text.startsWith('MODELS ') ? text.slice(7).trim().split(',').map((id) => ({ id, label: id.toUpperCase() })) : null),
} as unknown as ProviderRemoteReview
function memoryStore(): MachineStore {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = v } }
  return s
}
const machines = (ssh: Ssh) => new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: (l) => { logs.push(l) } })
/** The one model-list read of the class, found by its shape (this file is
 *  outside the WP1 legacy ledger and names no legacy provider). */
type ModelsRead = (target: unknown, m: RemoteMachineRecord, install: string, version: string, reviewer: ProviderRemoteReview, program: string) => Promise<unknown>
const readModels = (ssh: Ssh, m: RemoteMachineRecord, path: string) => {
  const names = Object.getOwnPropertyNames(RemoteMachines.prototype).filter((n) => /^read[A-Za-z]*Models$/.test(n))
  expect(names).toHaveLength(1)
  const r = machines(ssh)
  return ((r as unknown as Record<string, ModelsRead>)[names[0]]).call(r, { host: m.host, port: m.port, user: m.user }, m, INSTALL, '0.157.1', REVIEWER, path)
}

describe('a Check\'s CLI read on a Windows machine (L8.2)', () => {
  it('runs the Windows cliread: the launch hash, the config variable, and the CLI through the run mode on the request line', async () => {
    const ssh = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\nMODELS a,b\n${ok(c.values[0])}` }))
    expect(await readModels(ssh, WINDOWS, SHIM)).toEqual({ version: '0.157.1', models: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] })
    const call = ssh.calls[0]
    expect([call.windows, call.script]).toEqual([true, 'cliread'])
    expect(call.values.slice(1)).toEqual([WINDOWS.did, INSTALL, WINDOWS.helper.folder, launchHash(WINDOWS), 'TOOL_HOME'])
    expect(requestOf(call)).toEqual({ argv: [CMD], cwd: WINDOWS.home, env: {}, line: `"${CMD}" /d /v:off /s /c ""${SHIM}" "debug" "models" "--bundled""` })
    // A program (.exe) goes as it is.
    const exe = new Ssh((c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\nMODELS a\n${ok(c.values[0])}` }))
    await readModels(exe, WINDOWS, EXE)
    expect(requestOf(exe.calls[0])).toEqual({ argv: [EXE, 'debug', 'models', '--bundled'], cwd: WINDOWS.home, env: {} })
  })

  it('a hash that does not pass, a CLI that exits other than 0 or prints no list: no list, one log line, never a throw', async () => {
    const answers: Array<[(n: string) => Answer, RegExp]> = [
      [(n) => ({ stdout: `AICC-HASH ${n} mismatch ${'e'.repeat(64)}\n`, code: 97 }), /did not pass its hash check/],
      [(n) => ({ stdout: `AICC-HASH ${n} ok x\nusage\n${ok(n, 2)}` }), /it exited 2/],
      [(n) => ({ stdout: `AICC-HASH ${n} ok x\nnot a list\n${ok(n)}` }), /did not print a model list/],
      [(n) => ({ stdout: `AICC-HASH ${n} ok x\n`, code: 1 }), /gave no result line/],
      // Lane L8 part 1's fix round (review MINOR 5): the script's own refusal
      // after a hash line that passed is named, not read as no result line.
      [(n) => ({ stdout: `AICC-HASH ${n} ok x\nAICC-RESULT ${n} end refused busy\n` }), /\(another read of it there is under way\)/],
      [(n) => ({ stdout: `AICC-HASH ${n} ok x\nAICC-RESULT ${n} end refused folder-not-private\n` }), /\(the helper's folder there is not a private folder of yours\)/],
    ]
    for (const [answer, why] of answers) {
      logs = []
      const ssh = new Ssh((c) => answer(c.values[0]))
      expect(await readModels(ssh, WINDOWS, SHIM)).toBeNull()
      expect(logs.join('\n')).toMatch(why)
    }
  })

  it('a POSIX machine reads as before, through the sh table\'s cliread and its login shell', async () => {
    const ssh = new Ssh((c) => ({ stdout: `AICC-RESULT ${c.values[0]} out ${Buffer.from(`AICC-CLI ${c.values[0]}\nMODELS z\n`).toString('hex')}\nAICC-RESULT ${c.values[0]} end ok\n` }))
    expect(await readModels(ssh, POSIX, POSIX_TOOL)).toEqual({ version: '0.157.1', models: [{ id: 'z', label: 'Z' }] })
    expect([ssh.calls[0].windows, ssh.calls[0].script, ssh.calls[0].values.slice(3)]).toEqual([false, 'cliread', ['tool', 'debug,models,--bundled', 'TOOL_HOME']])
  })
})

describe('a session\'s own files on a Windows machine (L8.2)', () => {
  const FILES = [{ name: 'settings.json', content: '{"a":"é"}\n' }, { name: 'mcp.json', content: '{}\n' }]
  const HEAD = ['0'.repeat(32), WINDOWS.did, INSTALL, `rm${'1'.repeat(30)}`] as const

  it('go to the Windows table with the layout alone, their bytes as base64 lines, as the upload\'s are (C1)', () => {
    const got = sessionFilesExec(WINDOWS, HEAD, FILES, false)
    expect(got.values).toEqual([...HEAD, 'settings.json:11,mcp.json:3'])
    const text = got.stdin.toString('ascii')
    expect(text).toMatch(/^[A-Za-z0-9+/=\n]+$/)
    expect(text.endsWith('\n')).toBe(true)
    expect(Buffer.from(text.replace(/\n/g, ''), 'base64').toString('utf8')).toBe(FILES.map((f) => f.content).join(''))
    expect(got.stdin).toEqual(windowsUploadLines(Buffer.from(FILES.map((f) => f.content).join(''), 'utf8')))
    // The values are the ones the Windows script takes.
    expect(() => windowsScriptText('files', got.values)).not.toThrow()
  })

  it('a POSIX machine\'s are as before: the layout, the helper folder and the stand-in word, the bytes as they are', () => {
    const got = sessionFilesExec(POSIX, HEAD, FILES, true)
    expect(got.values).toEqual([...HEAD, 'settings.json:11,mcp.json:3', POSIX.helper.folder, 'clip'])
    expect(got.stdin.toString('utf8')).toBe(FILES.map((f) => f.content).join(''))
    expect(sessionFilesExec(POSIX, HEAD, FILES, false).values.at(-1)).toBe('none')
  })

  // Lane L8 part 1's fix round (review MAJOR 1): one that reads settings
  // files there is let through too, now the table has `reads`.
  it('a launch that writes the session\'s files, or reads settings files there too, is let through on a Windows record that keeps its local folder', () => {
    const files = { name: 'Tool', reads: [], first: { files: FILES } } as unknown as Parameters<typeof windowsStartGap>[1]
    expect(windowsStartGap(WINDOWS, files)).toBeNull()
    const { local: _local, ...noLocal } = WINDOWS
    expect(windowsStartGap(noLocal, files)).toBe('Tool\'s launch names files in the session helper\'s folder on win.lan, and its record does not keep where that folder is (its local application data folder); press Check on its card')
    const reads = { name: 'Tool', reads: [{ from: 'home', path: '.tool/settings.json' }], first: { files: FILES } } as unknown as Parameters<typeof windowsStartGap>[1]
    expect(windowsStartGap(WINDOWS, reads)).toBeNull()
    expect(windowsStartGap(noLocal, reads)).toMatch(/its record does not keep where that folder is/)
    expect(hasWindowsScript('reads')).toBe(true)
  })
})
