/**
 * 2.1.3-beta.30 (plan lane L5, part 2: steps L5.3, L5.4 and L5.6; plan
 * sections 4.3 C1, C4, C8, C11 and C12, screens S3 to S5):
 * adding and checking a Windows machine, through a fake ssh that answers
 * each exec as its script would.
 *
 * - C4's order: the sh probe first, unless the question was for a Windows
 *   machine; no marked answer, or Git Bash's MINGW, runs the Windows probe
 *   next, which passes its two CLI names (WINDOWS_PROBE_CLIS). WSL behind the
 *   Windows ssh server is refused; WSL's own ssh server is added as Linux,
 *   and its card says so. No answer from either says which shell it looked
 *   for.
 * - C8: the process's own architecture answer selects its row by equality
 *   (x64, arm64, and an x64 PowerShell on an arm64 machine, which gets the
 *   x64 files); each file by its manifest path, whatever its row's order.
 * - L5.3: three installs, each its file's base64 lines on standard input
 *   and each checked against its own manifest hash; the first one's nonce is
 *   the staging key; a mismatch discards; then one commit. The launchers get
 *   the three files' launch hash, never the helper's alone.
 * - The record: system, architecture, the home folder (a non-ASCII one, and
 *   one with a space, read back from the store), the ssh shell, SystemRoot,
 *   no Path, the three hashes and the job reading.
 * - C12 and S4: the question is for the system the config names; a machine
 *   of the other system, either way, is asked again before anything is
 *   sent, with its own files only, and that answer adds it.
 * - S5: each refusal in its own short words (an old Windows, a restricted
 *   language mode, an unknown ssh shell, WSL as the ssh shell, a missing
 *   variable, a policy that blocks the helper's start).
 * - L5.6: the route and the card for each job reading (left, stayed, none);
 *   each ssh shell's start form.
 *
 * PURE: no ssh, no PowerShell; the fake decodes each command back to its
 * script and values.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { ChildProcess } from 'child_process'
import { MACHINE_TEXT, RemoteMachines, WINDOWS_AICC_FOLDER, WINDOWS_KEPT_NOTE, WINDOWS_MIN_BUILD, WINDOWS_NOT_KEPT_MORE, WINDOWS_NOT_KEPT_NOTE, WINDOWS_NO_CLI_FOUND, WINDOWS_PROBE_CLIS, WINDOWS_TEXT, aiccFolderOf, askAgainText, launchHash, logoutCleanUp, persistentNote, selfTestJob, shellNamedBy, windowsFilesOf, scriptHostOf, keptShellPath, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { scriptHostOf as keptScriptHostOf } from '../../../src/main/remote-helper/kept'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { routeSshTab } from '../../../src/main/remote-helper/route'
import { scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_FORMS, WINDOWS_HELPER_FILES, WINDOWS_SCRIPT_NAMES, hasWindowsScript, WINDOWS_STATUS_MARKER, windowsLaunchHash, windowsScriptCommand, windowsScriptSpec, windowsScriptText, windowsUploadLines, type WindowsScriptName } from '../../../src/main/remote-helper/scripts-windows'
import { hostScriptCommand } from '../../../src/main/remote-helper/host-scripts'
import { WINDOWS_OUTER_SHELLS, type WindowsOuterShell } from '../../../src/main/remote-helper/host-flavour'
import { SSH_OWN_CONFIG, type SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import type { LeaseOptions, SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { ProviderRemoteReview } from '../../../src/main/providers/core'
import { REMOTE_NO_CLAUDE_NOTE_WINDOWS, WINDOWS_CONSENT_LEAD, WINDOWS_REMOTE_OS_SET, REMOTE_WSL_NOTE, type RemoteConsentAsk } from '../../../src/shared/remote-machines'
import { beforeScriptLine, FakeChild } from './fake-ssh'

const sha = (c: string) => c.repeat(64)
const POSIX_HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: 'L/aicc-helper', version: '0.1.0', sha256: sha('a'), size: 4096, folder: `0.1.0-${sha('a').slice(0, 12)}` }
function windowsHelper(id: 'windows-x64' | 'windows-arm64', c: [string, string, string]): BundledHostHelper {
  return {
    id, path: `${id}/aicc-helper.exe`, file: `W/${id}/aicc-helper.exe`, version: '0.1.0', sha256: sha(c[0]), size: 3000, folder: `0.1.0-${sha(c[0]).slice(0, 12)}`,
    extras: [
      { path: `${id}/conpty/conpty.dll`, file: `W/${id}/conpty/conpty.dll`, sha256: sha(c[1]), size: 2000 },
      { path: `${id}/conpty/OpenConsole.exe`, file: `W/${id}/conpty/OpenConsole.exe`, sha256: sha(c[2]), size: 1000 },
    ],
  }
}
const WIN_X64 = windowsHelper('windows-x64', ['1', '2', '3'])
const WIN_ARM64 = windowsHelper('windows-arm64', ['4', '5', '6'])
const filesOf = (h: BundledHostHelper) => [{ file: h.file, size: h.size, sha256: h.sha256 }, ...(h.extras ?? [])]
const launchOf = (h: BundledHostHelper) => windowsLaunchHash(filesOf(h).map((f) => f.sha256))
/** Each file's bytes: its size, filled with its own byte. */
const bytesOf = (file: string): Buffer => {
  const f = [WIN_X64, WIN_ARM64, POSIX_HELPER].flatMap(filesOf).find((x) => x.file === file)!
  return Buffer.alloc(f.size, file.length % 251)
}

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
/** Each file's own name, as the install takes it (its folder is the script's). */
const PARTS = WINDOWS_HELPER_FILES.map((f) => f.slice(f.lastIndexOf('\\') + 1))
/** The two CLI names the Windows probe asks for (C4), Claude Code's first; the record keeps the second's path under its name. */
const [CLAUDE, SECOND, GIT] = WINDOWS_PROBE_CLIS.split(',') as [string, string, string]

/** One exec as the fake read it back: its script, its values, its table, its form, and its standard input. */
interface Call { script: ScriptName; values: string[]; windows: boolean; form?: 1 | 2; stdin: Buffer; onInput?: true }
/** What one exec prints and how it ends. `noStatus`: a Windows exec whose
 *  PowerShell never ran, so no closing step printed its status line. */
interface Answer { stdout?: string; stderr?: string; code?: number; noStatus?: boolean }

/** The script and values a command runs: an sh one by its text; a Windows
 *  one by decoding its base64 and finding the table's script whose text, with
 *  the values its values line holds, is the same text. */
function readCommand(command: string): Omit<Call, 'stdin'> {
  // The first contact's command (2.1.3-beta.43): its script is on the input (fake-ssh.ts beforeScriptLine).
  const first = /^\/bin\/sh -s (.*)$/.exec(command)
  if (first) return { script: 'probe', values: first[1].split(' '), windows: false, onInput: true }
  const sh = /^\/bin\/sh -c '([^']*)' aicc (.*)$/.exec(command)
  if (sh) {
    const names: ScriptName[] = ['probe', 'install', 'commit', 'discard', 'remove', 'version', 'selftest', 'list', 'sweep', 'cliread']
    const script = names.find((n) => scriptText(n) === sh[1])
    if (!script) throw new Error('an unknown sh script')
    return { script, values: sh[2].split(' '), windows: false }
  }
  const b64 = /-EncodedCommand ([A-Za-z0-9+/=]+)$/.exec(command)
  if (!b64) throw new Error(`not a fixed-script command: ${command.slice(0, 80)}`)
  const text = Buffer.from(b64[1], 'base64').toString('utf16le')
  const line = text.split('\n').find((l) => l.startsWith('$N = '))!
  const values = [...line.matchAll(/\$[A-Z] = '([^']*)'/g)].map((m) => m[1])
  for (const name of WINDOWS_SCRIPT_NAMES) {
    if (windowsScriptSpec(name).values.length + 3 !== values.length) continue
    // Another script with as many values refuses these values: it is not that one.
    for (const form of [1, 2] as const) {
      try { if (windowsScriptText(name, values, form) === text) return { script: name, values, windows: true, form } } catch { break }
    }
  }
  throw new Error('an unknown Windows script')
}

/** A fake ssh: each exec answered by `answer`, a Windows one with its status line on standard error. */
class Ssh implements SshRunner {
  readonly calls: Call[] = []
  private pid = 61000
  /** Lane L18: a sign-in that records each ssh's lease (recordingSignIn); none by default. */
  signIn?: SshSignIn
  constructor(public answer: (c: Call) => Answer) {}
  sshPath(): string { return 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' }
  env(): Record<string, string> { return {} }
  version = async (): Promise<[number, number] | null> => [9, 5]
  scripts(): string[] { return this.calls.map((c) => `${c.windows ? 'w:' : ''}${c.script}`) }
  spawn = ((_file: string, args: readonly string[]): ChildProcess => {
    const child = new FakeChild(this.pid++)
    const read = readCommand(args[args.length - 1])
    const chunks: Buffer[] = []
    child.stdin.on('data', (b: Buffer) => chunks.push(b))
    child.stdin.on('finish', () => {
      const input = Buffer.concat(chunks)
      const rest = read.onInput ? beforeScriptLine(read.script, input) : input
      const call: Call = { ...read, stdin: rest ?? input }
      this.calls.push(call)
      setImmediate(() => {
        // No script on the input of an exec that takes it from there: the shell has nothing to run.
        if (rest === null) { child.finish(0); return }
        const a = this.answer(call)
        if (a.stdout) child.stdout.write(a.stdout)
        const status = call.windows && !a.noStatus ? `${WINDOWS_STATUS_MARKER} ${call.values[0]} ${a.code ?? 0}\n` : ''
        child.stderr.write(`${a.stderr ?? ''}${status}`)
        child.finish(a.code ?? 0)
      })
    })
    return child as unknown as ChildProcess
  }) as SshRunner['spawn']
}

/** A result block (ssh-exec.ts readScriptResult). */
function result(nonce: string, lines: Record<string, string>, end = 'ok'): string {
  return `${Object.entries(lines).map(([k, v]) => `AICC-RESULT ${nonce} ${k} ${v}`).join('\n')}${Object.keys(lines).length ? '\n' : ''}AICC-RESULT ${nonce} end ${end}\n`
}

/**
 * 2.1.3-beta.43: what ssh's standard error holds for the first contact under cmd.exe. Its command is
 * `/bin/sh -s` and three values, with no character cmd.exe reads as its own, so cmd.exe only finds no
 * `/bin/sh` and ends with 1 (the live reading `dialog-cmd-sh-probe`, run 51451635731, both Windows legs).
 */
const CMD_SH_STDERR = 'The system cannot find the path specified.\r\n'
/**
 * Lane L18 (fix round): what ssh's standard error held, with exit 255 and nothing on standard output, for
 * the sh probe's command as it was before 2.1.3-beta.43 (run 47782142456, both Windows legs): cmd.exe
 * ran pieces of the probe's text as commands, 'return' among them. Kept for the rows about an ssh that
 * ends with 255 after a shell's own words.
 */
const CMD_255_STDERR = "The system cannot find the path specified.\r\n'return' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n"
/** A first contact that ends with an unexplained 255 and cmd.exe's words: how a cmd.exe machine answered up to beta.42 (lane L18), and what a lost connection can still leave. */
const LOST_255 = { shell: '', shCode: 255, shStderr: CMD_255_STDERR }

/** What the Windows probe reads of a machine (its lines before hex). */
interface WinMachine {
  arch: string
  archMachine: string
  account: string
  home: string
  build: string
  shell: string
  missing: string[]
  clis: Record<string, string>
  job: 'outside' | 'inside' | ''
  /** Its local application data folder; absent: the profile's AppData\Local. */
  local?: string
  /** Lane L18: under cmd.exe, what ssh's standard error holds for the sh probe (CMD_SH_STDERR when absent; '' is a user's LogLevel QUIET). */
  shStderr?: string
  /** Under cmd.exe, the sh probe's exit (1 when absent; LOST_255's is ssh's 255). */
  shCode?: number
}
const WIN: WinMachine = {
  arch: 'AMD64', archMachine: 'AMD64', account: 'PC\\dev', home: 'C:\\Users\\dev', build: '26100', shell: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', missing: [],
  clis: { [CLAUDE]: `C:\\Users\\dev\\.local\\bin\\${CLAUDE}.exe`, [SECOND]: `C:\\Users\\dev\\AppData\\Roaming\\npm\\${SECOND}.cmd` }, job: 'outside',
}

/** A Windows machine's answers, script by script; `over` changes one. */
function windowsHost(w: WinMachine = WIN, over: Partial<Record<ScriptName, (c: Call) => Answer>> = {}): (c: Call) => Answer {
  return (c) => {
    const custom = over[c.script]
    if (custom) return custom(c)
    const n = c.values[0]
    // A Windows machine's ssh shell runs no /bin/sh: the sh probe gets no marked answer.
    // 2.1.3-beta.43: under cmd.exe (an empty DefaultShell) as under PowerShell: exit 1 and its own
    // words (CMD_SH_STDERR). Before, the probe's text was in the command, cmd.exe ran pieces of it, and
    // ssh ended with 255 and none of the lines sshFailure names (run 47769726818; lane L18's rows).
    if (!c.windows) {
      if (w.shell === '') return { stderr: w.shStderr ?? CMD_SH_STDERR, code: w.shCode ?? 1 }
      if (/pwsh|powershell/i.test(w.shell)) return { stderr: "/bin/sh: The term '/bin/sh' is not recognized as a name of a cmdlet, function, script file, or executable program.\r\n", code: 1 }
      return { stdout: "'/bin/sh' is not recognized as an internal or external command\r\n", code: 1 }
    }
    // C8: the process's own answer picks the row (an x64 server on an arm64 machine gets the x64 files).
    const helper = w.arch === 'ARM64' ? WIN_ARM64 : WIN_X64
    switch (c.script) {
      case 'probe': return {
        stdout: result(n, {
          // 2.1.3-beta.32: the machine's own name, its ComputerName.
          'host-name': hex('render-box'),
          os: 'Windows', arch: hex(w.arch), 'arch-machine': hex(w.archMachine), ProductName: hex('Windows 10 Pro'), CurrentBuildNumber: hex(w.build), DisplayVersion: hex('24H2'), InstallationType: hex('Client'),
          account: hex(w.account), home: hex(w.home), local: hex(w.local ?? `${w.home}\\AppData\\Local`), systemroot: hex('C:\\Windows'), missing: w.missing.join(','), shell: hex(w.shell), powershell: hex('5.1.26100.1'),
          ...Object.fromEntries(c.values[3].split(',').map((name) => [`cli-${name}`, hex(w.clis[name] ?? '')])),
        }),
      }
      case 'install': {
        const f = filesOf(helper)[PARTS.indexOf(c.values[4])]
        return { stdout: result(n, { hash: f.sha256 }) }
      }
      case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
      case 'version': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\naicc-helper 0.1.0\n` }
      case 'selftest': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]${w.job ? `,"job":"${w.job}"` : ''}}\n` }
      case 'list': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
      case 'sweep': return { stdout: result(n, { 'helpers-removed': '', 'helpers-kept': '', 'sessions-removed': '', 'sessions-kept': '' }) }
      default: return { code: 1 }
    }
  }
}

/** A Linux machine's answers: the Windows probe finds no PowerShell. */
function linuxHost(over: Record<string, string> = {}): (c: Call) => Answer {
  return (c) => {
    const n = c.values[0]
    if (c.windows) return { stdout: 'sh: powershell.exe: not found\n', code: 127 }
    switch (c.script) {
      case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', 'host-name': hex('render-box'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': '/usr/bin:/bin', 'il-claude': '/usr/bin/claude', ...over }) }
      case 'install': return { stdout: result(n, { hash: POSIX_HELPER.sha256 }) }
      case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
      case 'version': return { stdout: `AICC-HASH ${n} ok ${POSIX_HELPER.sha256}\naicc-helper 0.1.0\n` }
      case 'selftest': return { stdout: `AICC-HASH ${n} ok ${POSIX_HELPER.sha256}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
      default: return { code: 1 }
    }
  }
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}
let logs: string[] = []
beforeEach(() => { logs = [] })
function machines(ssh: Ssh, store: MachineStore = memoryStore(), helpers: BundledHostHelper[] = [POSIX_HELPER, WIN_X64, WIN_ARM64]) {
  return new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers }), readFile: async (f) => bytesOf(f), inUse: () => 0, log: (l) => { logs.push(l) } })
}
const config = (remoteOs?: string, label = 'render-box') => [{ id: 'cfg', label, sessionType: 'ssh', sshConfig: { host: 'render.lan', port: 22, username: 'dev', ...(remoteOs ? { remoteOs } : {}) } }]

/** prepare, then add; the record added, or the answer. `hasPassword`: the config keeps a password. */
async function addFrom(m: RemoteMachines, remoteOs?: string, hasPassword = false) {
  const configs = config(remoteOs).map((c) => (hasPassword ? { ...c, sshConfig: { ...c.sshConfig, hasPassword: true } } : c))
  const asked = await m.prepare(configs, 'cfg')
  if (!asked.ok) throw new Error(asked.message)
  // The sentence and the outcome; the kind of failure rides beside them (2.1.3-beta.45) and is held at the end of this file.
  const { failure, ...done } = await m.add(asked.token)
  return { asked, done, failure }
}

/** Lane L18: a sign-in that gives no askpass (key sign-in as before) and
 *  records what each ssh asked for (askpass.ts LeaseOptions) and each press. */
function recordingSignIn(): SshSignIn & { leases: LeaseOptions[]; retries: number } {
  const s = {
    leases: [] as LeaseOptions[],
    retries: 0,
    problem: () => null,
    lease: async (_t: unknown, _v: unknown, o: LeaseOptions = {}) => { s.leases.push({ ...o }); return null },
    retry: () => { s.retries++ },
    close: async () => {},
  }
  return s
}

describe('C4 and C8: which system, and which row', () => {
  it('a config set to Windows: the Windows probe first, with the CLI names; three installs, one commit, then the launchers with the launch hash; the record', async () => {
    const ssh = new Ssh(windowsHost())
    const store = memoryStore()
    const m = machines(ssh, store)
    const { asked, done } = await addFrom(m, 'windows')
    expect(done).toEqual({ ok: true, did: m.list()[0].did, message: 'Added render-box (dev@render.lan:22). Its self-test passed.' })
    expect(ssh.scripts()).toEqual(['w:probe', 'w:install', 'w:install', 'w:install', 'w:commit', 'w:version', 'w:selftest', 'w:setup'])
    expect(ssh.calls[0].values[3]).toBe(WINDOWS_PROBE_CLIS)
    expect(CLAUDE).toBe('claude')
    // Lane L8 part 2 (item G4): and git, by the same lookup.
    expect(WINDOWS_PROBE_CLIS.split(',')).toHaveLength(3)
    expect(GIT).toBe('git')
    // Each install: its file's name and size, the first one's nonce as the staging key, its bytes as base64 lines.
    const installs = ssh.calls.filter((c) => c.script === 'install')
    const staged = installs[0].values[0]
    installs.forEach((c, i) => {
      const f = filesOf(WIN_X64)[i]
      expect(c.values.slice(3)).toEqual([String(f.size), PARTS[i], staged])
      expect(c.stdin.equals(windowsUploadLines(bytesOf(f.file)))).toBe(true)
    })
    const commit = ssh.calls.find((c) => c.script === 'commit')!
    expect(commit.values.slice(3)).toEqual([WIN_X64.folder, staged])
    for (const s of ['version', 'selftest'] as const) expect(ssh.calls.find((c) => c.script === s)!.values.slice(3)).toEqual([WIN_X64.folder, launchOf(WIN_X64)])
    // Form 1 under every ssh shell the table measured (fact F5.1).
    expect(ssh.calls.every((c) => c.form === 1)).toBe(true)
    const rec = m.list()[0]
    expect(rec).toMatchObject({
      flavour: 'windows', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
      outerShell: 'pwsh', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local', path: '', lang: null, jobReading: 'left', claudePath: WIN.clis[CLAUDE], [SECOND]: { path: WIN.clis[SECOND], version: null },
      helper: { path: WIN_X64.path, version: '0.1.0', sha256: WIN_X64.sha256, folder: WIN_X64.folder, hashes: filesOf(WIN_X64).map((f) => f.sha256) },
      check: { ok: true }, release: { id: 'windows', name: 'Windows 11', version: '24H2' },
    })
    expect(launchHash(rec)).toBe(launchOf(WIN_X64))
    // The question named the Windows files only, in the Windows words (S4).
    expect(asked).toMatchObject({ system: 'windows', lead: [...WINDOWS_CONSENT_LEAD], systemNote: WINDOWS_REMOTE_OS_SET })
    expect((asked as RemoteConsentAsk).details[0]).toBe('The session helper, Windows x86-64 (0.0 MB) or Windows arm64 (0.0 MB), whichever the machine says it is, and its two console files, conpty.dll and OpenConsole.exe.')
    // Fix round (review NIT): the approved page's two paragraphs.
    expect((asked as RemoteConsentAsk).details.slice(1, 3)).toEqual(['The folder is under AppData\\Local there.', 'No administrator rights, no service: nothing runs when no session uses it. Remove takes them away.'])
  })

  // Fix round (review MAJOR): plan C8 picks the row by the process's own answer. An x64 ssh server
  // on an arm64 machine (under emulation) answers AMD64 for itself and ARM64 for the machine; every
  // exec there runs under its x64 PowerShell, and it gets the x64 files.
  it('an arm64 machine takes the arm64 row; an x64 PowerShell on an arm64 machine (AMD64 for itself, ARM64 for the machine) takes the x64 row, by the process\'s answer', async () => {
    for (const [what, w, helper, arch] of [['arm64', { ...WIN, arch: 'ARM64', archMachine: 'ARM64' }, WIN_ARM64, 'ARM64'], ['x64 on arm64', { ...WIN, arch: 'AMD64', archMachine: 'ARM64' }, WIN_X64, 'AMD64']] as const) {
      const ssh = new Ssh(windowsHost(w))
      const m = machines(ssh)
      const { done } = await addFrom(m, 'windows')
      expect(done.ok, what).toBe(true)
      expect(m.list()[0].helper.path, what).toBe(helper.path)
      expect(m.list()[0].arch, what).toBe(arch)
      expect(ssh.calls.find((c) => c.script === 'version')!.values[4], what).toBe(launchOf(helper))
      // The bytes sent are that row's files.
      ssh.calls.filter((c) => c.script === 'install').forEach((c, i) => expect(c.stdin.equals(windowsUploadLines(bytesOf(filesOf(helper)[i].file))), `${what} ${PARTS[i]}`).toBe(true))
    }
    expect(logs).toContain('[remote-helper] render.lan: PowerShell there answers AMD64 for itself and ARM64 for the machine; the AMD64 files go there')
  })

  // Fix round (review NIT): each file is named, hashed and sent by its manifest path, never by the
  // order its row's extras were listed in.
  it('a row whose console files are listed in the other order: each upload still names its own file, and the launch hash keeps the fixed order', async () => {
    const swapped: BundledHostHelper = { ...WIN_X64, extras: [...WIN_X64.extras!].reverse() }
    const ssh = new Ssh(windowsHost(WIN, { install: (c) => ({ stdout: result(c.values[0], { hash: filesOf(WIN_X64)[PARTS.indexOf(c.values[4])].sha256 }) }) }))
    const m = machines(ssh, memoryStore(), [POSIX_HELPER, swapped, WIN_ARM64])
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    const installs = ssh.calls.filter((c) => c.script === 'install')
    expect(installs.map((c) => c.values[4])).toEqual(PARTS)
    installs.forEach((c, i) => expect(c.stdin.equals(windowsUploadLines(bytesOf(filesOf(WIN_X64)[i].file))), PARTS[i]).toBe(true))
    expect(m.list()[0].helper.hashes).toEqual(filesOf(WIN_X64).map((f) => f.sha256))
    expect(ssh.calls.find((c) => c.script === 'version')!.values[4]).toBe(launchOf(WIN_X64))
    // The question named the same launch hash for the row (C12).
    expect(windowsFilesOf(swapped)!.map((f) => f.part)).toEqual(PARTS)
    // A row missing a file, or with one twice, reads as none.
    expect(windowsFilesOf({ ...WIN_X64, extras: [WIN_X64.extras![0], WIN_X64.extras![0]] })).toBeNull()
    expect(windowsFilesOf({ ...WIN_X64, extras: [WIN_X64.extras![0]] })).toBeNull()
  })

  it('a non-ASCII account and an account with a space: the home folder is kept as it is and reads back from the store', async () => {
    for (const [account, home] of [['PC\\Zo\u00eb', 'C:\\Users\\Zo\u00eb'], ['PC\\dev user', 'C:\\Users\\dev user']]) {
      const store = memoryStore()
      const m = machines(new Ssh(windowsHost({ ...WIN, account, home, clis: { [CLAUDE]: `${home}\\.local\\bin\\${CLAUDE}.exe` } })), store)
      expect((await addFrom(m, 'windows')).done.ok, account).toBe(true)
      const again = machines(new Ssh(windowsHost()), store).list()[0]
      expect(again.home, account).toBe(home)
      expect(again.claudePath, account).toBe(`${home}\\.local\\bin\\${CLAUDE}.exe`)
    }
  })

  // Lane L6's second fix round (review MINOR F10): the record keeps the local
  // application data folder the probe read, which a machine's User Shell
  // Folders may move off the profile; a launch names the helper's paths from
  // it (session.ts remoteHelperCommands). An optional field: a record of an
  // earlier build has none, and one that does not read as a Windows path is
  // left out, the rest of the record read as before.
  // Lane L6's second fix round (review MAJOR F5(b)): the program of a
  // PowerShell 7 or Git Bash ssh shell, as the probe read it, read back
  // strictly (keptShellPath): only that very shell's, as a Windows path.
  it('the program of a PowerShell 7 or Git Bash ssh shell: kept in the record, read back only as that shell\'s; none for cmd.exe', async () => {
    const store = memoryStore()
    const m = machines(new Ssh(windowsHost()), store)
    expect((await addFrom(m, 'windows')).done.ok).toBe(true)
    expect(m.list()[0]).toMatchObject({ outerShell: 'pwsh', outerShellPath: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' })
    const saved = store.value as { machines: Array<Record<string, unknown>> }
    const PWSH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
    const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe'
    const cases: Array<[string, unknown, string | undefined]> = [
      ['pwsh', PWSH, PWSH], ['pwsh', undefined, undefined], ['pwsh', 'pwsh.exe', undefined], ['pwsh', BASH, undefined], ['pwsh', 42, undefined],
      ['git-bash', BASH, BASH], ['git-bash', 'C:\\Windows\\System32\\bash.exe', undefined], ['git-bash', 'C:\\msys64\\usr\\bin\\bash.exe', undefined], ['git-bash', PWSH, undefined],
      ['cmd', 'C:\\Windows\\System32\\cmd.exe', undefined], ['powershell', PWSH, undefined],
    ]
    for (const [outerShell, kept, read] of cases) {
      const { outerShellPath: _drop, ...rest } = saved.machines[0]
      store.value = { ...saved, machines: [{ ...rest, outerShell, ...(kept !== undefined ? { outerShellPath: kept } : {}) }] }
      const again = machines(new Ssh(windowsHost()), store).list()
      expect(again, `${outerShell} ${String(kept)}`).toHaveLength(1)
      expect(again[0].outerShellPath, `${outerShell} ${String(kept)}`).toBe(read)
    }
    for (const [shell, path, read] of [['pwsh', PWSH, PWSH], ['git-bash', BASH, BASH], ['cmd', PWSH, null], ['powershell', PWSH, null], ['git-bash', 'C:\\Windows\\Sysnative\\bash.exe', null]] as const) expect(keptShellPath(shell, path, 'C:\\Windows'), `${shell} ${path}`).toBe(read)
    const cmd = machines(new Ssh(windowsHost({ ...WIN, shell: '' })), memoryStore())
    expect((await addFrom(cmd, 'windows')).done.ok).toBe(true)
    expect(cmd.list()[0].outerShell).toBe('cmd')
    expect(cmd.list()[0].outerShellPath).toBeUndefined()
    const gitBash = machines(new Ssh(windowsHost({ ...WIN, shell: BASH })), memoryStore())
    expect((await addFrom(gitBash, 'windows')).done.ok).toBe(true)
    expect(gitBash.list()[0]).toMatchObject({ outerShell: 'git-bash', outerShellPath: BASH })
  })

  it('a moved local application data folder: kept in the record as the probe read it, and read back from the store', async () => {
    const store = memoryStore()
    const m = machines(new Ssh(windowsHost({ ...WIN, local: 'D:\\Profiles\\dev\\Local' })), store)
    expect((await addFrom(m, 'windows')).done.ok).toBe(true)
    expect(m.list()[0].local).toBe('D:\\Profiles\\dev\\Local')
    expect(machines(new Ssh(windowsHost()), store).list()[0].local).toBe('D:\\Profiles\\dev\\Local')
    const saved = store.value as { machines: Array<Record<string, unknown>> }
    for (const [local, read] of [[undefined, undefined], ['relative\\Local', undefined], [42, undefined], ['C:\\Users\\dev\\AppData\\Local', 'C:\\Users\\dev\\AppData\\Local']] as const) {
      const { local: _drop, ...rest } = saved.machines[0]
      store.value = { ...saved, machines: [{ ...rest, ...(local !== undefined ? { local } : {}) }] }
      const again = machines(new Ssh(windowsHost()), store).list()
      expect(again, String(local)).toHaveLength(1)
      expect(again[0].local, String(local)).toBe(read)
    }
  })

  // 2.1.3-beta.31 (lane L18): the machine was reached (it printed), and both probes are named, in the
  // order asked; before, one sentence asked whether the first probe's shell was there.
  it('a Linux question and no answer from either probe: it was reached, and neither /bin/sh nor PowerShell answered; a Windows question: the two the other way round', async () => {
    for (const [remoteOs, order] of [[undefined, ['probe', 'w:probe']], ['windows', ['w:probe', 'probe']]] as const) {
      const ssh = new Ssh(() => ({ stdout: 'nothing here\n' }))
      const { done } = await addFrom(machines(ssh), remoteOs)
      expect(done).toEqual({ ok: false, message: MACHINE_TEXT.noAnswer('render.lan', remoteOs === 'windows', null) })
      expect(ssh.scripts()).toEqual(order)
    }
    expect(MACHINE_TEXT.noAnswer('render.lan', false, null)).toBe('render.lan was reached, but neither /bin/sh nor PowerShell answered the session helper\'s questions there.')
    expect(MACHINE_TEXT.noAnswer('render.lan', true, 'cmd.exe')).toBe('render.lan was reached, but neither PowerShell nor /bin/sh answered the session helper\'s questions there (its ssh shell is cmd.exe).')
  })

  it('WSL behind the Windows ssh server is refused before anything is sent; WSL through its own ssh server is added as Linux, and its card says so', async () => {
    const kernel = hex('5.15.167.4-microsoft-standard-WSL2')
    const fronted = new Ssh(linuxHost({ kernel }))
    const r1 = await addFrom(machines(fronted))
    expect(r1.done).toEqual({ ok: false, message: WINDOWS_TEXT.wslFronted })
    expect(fronted.scripts()).toEqual(['probe'])
    const own = new Ssh(linuxHost({ kernel, 'ssh-connection': 'yes' }))
    const m = machines(own)
    expect((await addFrom(m)).done.ok).toBe(true)
    expect(m.list()[0]).toMatchObject({ os: 'Linux', wslOwnServer: true })
    expect(m.views(() => POSIX_HELPER.sha256)[0].wslNote).toBe(REMOTE_WSL_NOTE)
  })
})

describe('C12 and S4: the question is for one system, and asked again for the other', () => {
  it('a Linux question, a Windows machine behind Git Bash (MINGW): nothing is sent; asked again with the Windows files, and that answer adds it', async () => {
    const ssh = new Ssh(windowsHost(WIN, { probe: (c) => (c.windows ? windowsHost()(c) : { stdout: result(c.values[0], { os: 'MINGW64_NT-10.0-26100', arch: 'x86_64' }) }) }))
    const m = machines(ssh)
    const { asked, done } = await addFrom(m)
    expect(asked).not.toHaveProperty('system')
    expect((asked as RemoteConsentAsk).details[0]).toMatch(/^One file into ~\/\.aicc in your account there: Linux x86-64/)
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(done.ok).toBe(false)
    expect(done.message).toBe(askAgainText('render-box', 'Windows'))
    expect(done.message).toBe('render-box is a Windows machine, so different files go there. Nothing was installed yet.')
    // 2.1.3-beta.32 (plan D57): its code beside it, on the answer and on the question asked again.
    expect(done.messageCode).toBe('other-system')
    expect(done.again).toMatchObject({
      ok: true, system: 'windows', target: 'dev@render.lan:22', lead: [...WINDOWS_CONSENT_LEAD], again: done.message, againCode: 'other-system',
      seen: { kind: 'windows', os: 'Windows 11 24H2', arch: 'x86-64' },
      details: ['The session helper for Windows x86-64 (0.0 MB), and its two console files, conpty.dll and OpenConsole.exe.', 'The folder is under AppData\\Local there.', expect.any(String), `SHA-256 ${WIN_X64.sha256.slice(0, 12)} (Windows x86-64)`],
    })
    expect(m.list()).toEqual([])
    // The question asked again: the Windows probe goes first now, and the machine is added.
    const second = await m.add(done.again!.token)
    expect(second.ok).toBe(true)
    expect(ssh.scripts().slice(2)).toEqual(['w:probe', 'w:install', 'w:install', 'w:install', 'w:commit', 'w:version', 'w:selftest', 'w:setup'])
    // Its token is used once.
    expect((await m.add(done.again!.token)).ok).toBe(false)
  })

  // 2.1.3-beta.31 (lane L18): up to beta.42, while the probe's text was in its command, the sh probe's
  // ssh ended with 255 under cmd.exe and none of the lines sshFailure names, and Add once stopped
  // there: "render.lan could not be reached: ssh could not connect to it." (run 47769726818). From
  // 2.1.3-beta.43 cmd.exe ends it with 1 (windowsHost). Both ends lead to the Windows question.
  it('a Linux question and a Windows machine whose ssh shell is cmd.exe, as it answers the first contact (exit 1, one line): the Windows probe follows, never a first connection, and that answer adds it', async () => {
    const ssh = new Ssh(windowsHost({ ...WIN, shell: '' }))
    const signIn = recordingSignIn()
    ssh.signIn = signIn
    const m = machines(ssh)
    const { done } = await addFrom(m)
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(signIn.leases).toEqual([{ firstConnection: true }, {}])
    expect(done.message).toBe(askAgainText('render-box', 'Windows'))
    expect(await m.add(done.again!.token)).toEqual({ ok: true, did: expect.stringMatching(/^[0-9a-f]{32}$/), message: 'Added render-box (dev@render.lan:22). Its self-test passed.' })
    expect(m.list()[0]).toMatchObject({ flavour: 'windows', outerShell: 'cmd' })
  })

  it('a Linux question and a Windows machine whose first contact ends with ssh\'s 255: asked again in the same way, nothing said before it, and that answer adds it', async () => {
    // A shell's words with it, and none at all (a user's ssh set to LogLevel QUIET).
    for (const shStderr of [CMD_255_STDERR, '']) {
      const ssh = new Ssh(windowsHost({ ...WIN, ...LOST_255, shStderr }))
      const m = machines(ssh)
      const { done } = await addFrom(m)
      expect(ssh.scripts(), JSON.stringify(shStderr)).toEqual(['probe', 'w:probe'])
      expect(done.ok).toBe(false)
      expect(done.message).toBe(askAgainText('render-box', 'Windows'))
      expect(done.again?.system).toBe('windows')
      expect(m.list()).toEqual([])
      const second = await m.add(done.again!.token)
      expect(second, JSON.stringify(shStderr)).toEqual({ ok: true, did: expect.stringMatching(/^[0-9a-f]{32}$/), message: 'Added render-box (dev@render.lan:22). Its self-test passed.' })
      expect(ssh.scripts().slice(2)).toEqual(['w:probe', 'w:install', 'w:install', 'w:install', 'w:commit', 'w:version', 'w:selftest', 'w:setup'])
      expect(m.list()[0]).toMatchObject({ flavour: 'windows', outerShell: 'cmd' })
    }
  })

  it('a Windows question and a Linux machine: the Windows probe finds no PowerShell, the sh probe answers; asked again with the Linux file, and that answer adds it', async () => {
    const ssh = new Ssh(linuxHost())
    const m = machines(ssh)
    const { done } = await addFrom(m, 'windows')
    expect(ssh.scripts()).toEqual(['w:probe', 'probe'])
    expect(done.message).toBe('render-box is a Linux machine, so different files go there. Nothing was installed yet.')
    expect(done.again).toMatchObject({ ok: true, seen: { kind: 'linux', arch: 'x86-64' } })
    expect(done.again).not.toHaveProperty('system')
    // Fix round (review MINOR): asked again, its one file is the one for this machine, whatever else the build carries.
    expect(done.again!.details[0]).toBe('One file into ~/.aicc in your account there: Linux x86-64 (0.0 MB), the one for this machine.')
    expect((await m.add(done.again!.token)).ok).toBe(true)
    expect(ssh.scripts().slice(2, 4)).toEqual(['probe', 'install'])
  })
})

/** Lane L18: a Linux machine's answers, the given exec ending as `end` says instead. */
const failing = (which: 'sh' | 'windows' | 'both', end: Answer, base: (c: Call) => Answer = linuxHost()) => (c: Call): Answer =>
  (which === 'both' || (which === 'windows') === c.windows) && c.script === 'probe' ? end : base(c)
const UNNAMED_LOST = 'kex_exchange_identification: read: Connection reset by peer\r\n'

describe('lane L18 (beta.31): an unexplained ssh 255 on the first probe, and each failure in its own words', () => {
  it('the Windows probe after the sh probe\'s 255 signs in exactly as the sh probe did (the same options, one press), for a key config and a config that keeps a password', async () => {
    for (const hasPassword of [false, true]) {
      const ssh = new Ssh(windowsHost({ ...WIN, ...LOST_255 }))
      const signIn = recordingSignIn()
      ssh.signIn = signIn
      const m = machines(ssh)
      const { done } = await addFrom(m, undefined, hasPassword)
      expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
      const first = hasPassword ? { firstConnection: true, ownPassword: true } : { firstConnection: true }
      expect(signIn.leases, String(hasPassword)).toEqual([first, first])
      expect(signIn.retries).toBe(1)
      // The question asked again: one more press, and its first probe is that Add's first connection.
      expect((await m.add(done.again!.token)).ok).toBe(true)
      expect(signIn.retries).toBe(2)
      expect(signIn.leases[2], String(hasPassword)).toEqual(first)
    }
  })

  it('a second probe after a first that answered (no marked answer, exit 1) is not a first connection, as before', async () => {
    const ssh = new Ssh(windowsHost())
    const signIn = recordingSignIn()
    ssh.signIn = signIn
    const { done } = await addFrom(machines(ssh))
    expect(done.again?.system).toBe('windows')
    expect(signIn.leases).toEqual([{ firstConnection: true }, {}])
  })

  it('a Windows question whose Windows probe ends with an unexplained 255: the sh probe runs with the same options, and a Linux machine is asked again with its own file', async () => {
    const ssh = new Ssh(failing('windows', { code: 255, noStatus: true }))
    const signIn = recordingSignIn()
    ssh.signIn = signIn
    const { done } = await addFrom(machines(ssh), 'windows')
    expect(ssh.scripts()).toEqual(['w:probe', 'probe'])
    expect(done.message).toBe('render-box is a Linux machine, so different files go there. Nothing was installed yet.')
    expect(signIn.leases).toEqual([{ firstConnection: true }, { firstConnection: true }])
  })

  // Fix round (review MINOR): ssh's own line for a connection it could not make is ssh's end, not
  // the machine's, so there is no second ssh to a machine ssh has just said it could not reach (it
  // was an extra first connection, and a card marked Not reachable over a probe that had reached it).
  it('a connection that did not come up, in a line of ssh\'s own that sshFailure does not name: ssh could not connect to it, after the first probe alone, and a Check marks the card Not reachable', async () => {
    const ssh = new Ssh(failing('both', { code: 255, stderr: UNNAMED_LOST, noStatus: true }))
    const { done } = await addFrom(machines(ssh))
    expect(ssh.scripts()).toEqual(['probe'])
    expect(done).toEqual({ ok: false, message: 'render.lan could not be reached: ssh could not connect to it.' })
    // A Check of a Linux machine: the same, and its card reads Not reachable.
    const linux = new Ssh(linuxHost())
    const m = machines(linux)
    expect((await addFrom(m)).done.ok).toBe(true)
    linux.answer = failing('both', { code: 255, stderr: UNNAMED_LOST, noStatus: true })
    const checked = await m.check(m.list()[0].did)
    expect(checked.message).toBe('render-box (dev@render.lan:22) did not pass its check: render.lan could not be reached: ssh could not connect to it.')
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
    // Where a second probe would have answered, it is not asked: the first one's lost connection stands.
    const mixed = new Ssh(failing('sh', { code: 255, stderr: UNNAMED_LOST }))
    expect((await addFrom(machines(mixed))).done).toEqual({ ok: false, message: 'render.lan could not be reached: ssh could not connect to it.' })
    expect(mixed.scripts()).toEqual(['probe'])
  })

  // Recheck MINOR (fix round, then this one): ssh also prints a connection line for a connection it
  // LOST after it had one ("Connection to <host> closed by remote host.", "client_loop: send
  // disconnect: ..."). Where the same result shows that something ran there (a shell's own words, or
  // anything on standard output) the line is no proof that nothing did: the first probe stays no
  // answer, the other probe is asked, and the machine is added. Only a result with neither stops at
  // once (the pin above: UNNAMED_LOST, nothing else, scripts stay ['probe']).
  it('a connection line after a shell\'s own words or any output (ssh lost a connection it had): still no answer, the other probe is asked, and the machine is added', async () => {
    const closed = 'Connection to render.lan closed by remote host.\r\n'
    const sent = 'client_loop: send disconnect: Connection reset\r\n'
    // cmd.exe's own words (measured: CMD_255_STDERR up to beta.42, CMD_SH_STDERR now), then the line.
    for (const [words, line] of [CMD_255_STDERR, CMD_SH_STDERR].flatMap((w) => [closed, sent].map((l) => [w, l]))) {
      const ssh = new Ssh(windowsHost({ ...WIN, ...LOST_255, shStderr: words + line }))
      const m = machines(ssh)
      const { done } = await addFrom(m)
      expect(ssh.scripts(), line).toEqual(['probe', 'w:probe'])
      expect(done.message, line).toBe(askAgainText('render-box', 'Windows'))
      expect(done.message, line).not.toContain('could not be reached')
      const second = await m.add(done.again!.token)
      expect(second, line).toEqual({ ok: true, did: expect.stringMatching(/^[0-9a-f]{32}$/), message: 'Added render-box (dev@render.lan:22). Its self-test passed.' })
      expect(m.list()[0], line).toMatchObject({ flavour: 'windows', outerShell: 'cmd' })
    }
    // Anything on standard output (no shell words), then the line.
    const out = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: (c) => (c.windows ? windowsHost()(c) : { code: 255, stdout: 'hello\r\n', stderr: closed, noStatus: true }) }))
    const viaOut = await addFrom(machines(out))
    expect(out.scripts()).toEqual(['probe', 'w:probe'])
    expect(viaOut.done.message).toBe(askAgainText('render-box', 'Windows'))
    // The second probe's, where the first got no answer: the end branch's evidence rule words it (a shell's words are evidence), not "could not be reached".
    const both = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: (c) => (c.windows ? { code: 255, stderr: CMD_255_STDERR + closed, noStatus: true } : { code: 255, stderr: CMD_255_STDERR }) }))
    const viaSecond = await addFrom(machines(both))
    expect(both.scripts()).toEqual(['probe', 'w:probe'])
    expect(viaSecond.done).toEqual({ ok: false, message: 'render.lan was reached, but neither /bin/sh nor PowerShell answered the session helper\'s questions there (its ssh shell is cmd.exe).' })
  })

  // Recheck MINOR (third round): a line ssh prints only before any session exists is ssh's own end
  // whatever else the result holds, as nothing on the machine can have run before it. On Windows a
  // ProxyCommand that runs through cmd.exe (cmd /c ncat ..., a .cmd jump script) or PowerShell and
  // cannot find its program prints that shell's "is not recognized" words on THIS computer, and ssh
  // then ends with 255 and a kex_exchange_identification line. Those words are no evidence that
  // anything ran on the machine: it was not reached, so no second probe and no "was reached" sentence.
  it('a ProxyCommand through cmd.exe or PowerShell that finds no program, then a line ssh prints only before any session: ssh could not connect to it, after the first probe alone, and a Check marks the card Not reachable', async () => {
    const lost = 'kex_exchange_identification: Connection closed by remote host\r\n'
    const words = [
      "'ncat' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n",
      "ncat : The term 'ncat' is not recognized as the name of a cmdlet, function, script file, or executable program.\r\n",
      "ncat: The term 'ncat' is not recognized as a name of a cmdlet, function, script file, or executable program.\r\n",
      // 2.1.3-beta.43: cmd.exe here, its program named by a path that is not there.
      CMD_SH_STDERR,
    ]
    const unreached = { ok: false, message: 'render.lan could not be reached: ssh could not connect to it.' }
    for (const shell of words) {
      const stderr = shell + lost
      const ssh = new Ssh(failing('both', { code: 255, stderr, noStatus: true }))
      expect((await addFrom(machines(ssh))).done, stderr).toEqual(unreached)
      expect(ssh.scripts(), stderr).toEqual(['probe'])
      // Where a second probe would have answered, it is not asked.
      const mixed = new Ssh(failing('sh', { code: 255, stderr }))
      expect((await addFrom(machines(mixed))).done, stderr).toEqual(unreached)
      expect(mixed.scripts(), stderr).toEqual(['probe'])
    }
    // Whatever else the result holds: anything on standard output too.
    const out = new Ssh(failing('both', { code: 255, stdout: 'hello\r\n', stderr: lost, noStatus: true }))
    expect((await addFrom(machines(out))).done).toEqual(unreached)
    expect(out.scripts()).toEqual(['probe'])
    // A question for a Windows machine: its Windows probe is the first, and stops alone.
    const win = new Ssh(failing('windows', { code: 255, stderr: words[0] + lost, noStatus: true }))
    expect((await addFrom(machines(win), 'windows')).done).toEqual(unreached)
    expect(win.scripts()).toEqual(['w:probe'])
    // A Check of a Linux machine: the card reads Not reachable.
    const linux = new Ssh(linuxHost())
    const m = machines(linux)
    expect((await addFrom(m)).done.ok).toBe(true)
    linux.answer = failing('both', { code: 255, stderr: words[0] + lost, noStatus: true })
    const checked = await m.check(m.list()[0].did)
    expect(checked.message).toBe('render-box (dev@render.lan:22) did not pass its check: render.lan could not be reached: ssh could not connect to it.')
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
  })

  it('the second probe\'s lost connection, where the first got no answer (an unexplained 255): said as one, and a Check marks the card Not reachable', async () => {
    const lost = (c: Call): Answer => (c.windows ? { code: 255, stderr: UNNAMED_LOST, noStatus: true } : { code: 255 })
    const ssh = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: lost }))
    const { done } = await addFrom(machines(ssh))
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(done).toEqual({ ok: false, message: 'render.lan could not be reached: ssh could not connect to it.' })
    const linux = new Ssh(linuxHost())
    const m = machines(linux)
    expect((await addFrom(m)).done.ok).toBe(true)
    linux.answer = (c) => (c.script === 'probe' ? lost(c) : linuxHost()(c))
    expect((await m.check(m.list()[0].did)).message).toBe('render-box (dev@render.lan:22) did not pass its check: render.lan could not be reached: ssh could not connect to it.')
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
  })

  // Fix round (review MINOR): the user's own ssh configuration stops ssh before it connects to
  // anything, so "could not connect" and a card marked Not reachable send the user to the machine.
  it('a file of the user\'s own ssh configuration that stops ssh: said as that, after the first probe alone, and a Check does not mark the card Not reachable', async () => {
    const stopped = { code: 255, stderr: 'Bad owner or permissions on C:\\Users\\dev/.ssh/config\r\n', noStatus: true }
    const ssh = new Ssh(failing('both', stopped))
    const { done } = await addFrom(machines(ssh))
    expect(ssh.scripts()).toEqual(['probe'])
    expect(done).toEqual({ ok: false, message: `render.lan could not be reached: ${SSH_OWN_CONFIG}.` })
    expect(done.message).not.toContain('ssh could not connect to it')
    const linux = new Ssh(linuxHost())
    const m = machines(linux)
    expect((await addFrom(m)).done.ok).toBe(true)
    linux.answer = failing('both', stopped)
    expect((await m.check(m.list()[0].did)).message).toBe(`render-box (dev@render.lan:22) did not pass its check: render.lan could not be reached: ${SSH_OWN_CONFIG}.`)
    expect(m.list()[0].check.ok).toBe(false)
    expect(m.list()[0].check.unreachable).toBeUndefined()
  })

  it('both probes ended with 255 and printed nothing at all: said as it is, not as a machine that cannot be reached', async () => {
    const ssh = new Ssh(failing('both', { code: 255, noStatus: true }))
    const m = machines(ssh)
    const { done } = await addFrom(m)
    expect(done).toEqual({ ok: false, message: MACHINE_TEXT.silent('render.lan') })
    expect(done.message).toBe('render.lan did not answer the session helper\'s questions: ssh ended with exit 255 each time and said nothing of why.')
  })

  it('a cmd.exe machine whose PowerShell does not start: it was reached, neither answered, and its ssh shell is named from cmd.exe\'s own words', async () => {
    const notFound = "'powershell.exe' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n"
    // The sh probe ends with an unexplained 255 and prints nothing; the Windows probe: cmd.exe finds no powershell.exe.
    const ssh = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: (c) => (c.windows ? { stderr: notFound, code: 1, noStatus: true } : { code: 255 }) }))
    const { done } = await addFrom(machines(ssh))
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(done).toEqual({ ok: false, message: 'render.lan was reached, but neither /bin/sh nor PowerShell answered the session helper\'s questions there (its ssh shell is cmd.exe).' })
  })

  // 2.1.3-beta.43: the first contact under cmd.exe leaves one line, for a path and naming no program. It is
  // still cmd.exe's own, so the sentence names that shell as it did while cmd.exe ran pieces of the text.
  it('a cmd.exe machine whose PowerShell gives no answer: it was reached, neither answered, and its ssh shell is named from what the first contact left (exit 1, one line)', async () => {
    for (const windows of [{ code: 1, noStatus: true }, { code: 255, noStatus: true }]) {
      const ssh = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: (c) => (c.windows ? windows : { code: 1, stderr: CMD_SH_STDERR }) }))
      const { done } = await addFrom(machines(ssh))
      expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
      expect(done, String(windows.code)).toEqual({ ok: false, message: MACHINE_TEXT.noAnswer('render.lan', false, 'cmd.exe') })
    }
  })

  // Fix round (review MINOR): "was reached" was concluded by elimination, so a Windows ssh that never
  // connected (a ProxyCommand that did not start) said the machine was reached. It is said only on
  // evidence that something ran there; otherwise nothing is said of whether it was reached.
  it('nothing shows that anything ran there and ssh printed words the app does not know: no word of whether the machine was reached', async () => {
    const odd = { code: 255, stderr: 'CreateProcessW failed error:2\r\nposix_spawn: No such file or directory\r\n', noStatus: true }
    const ssh = new Ssh(failing('both', odd))
    const m = machines(ssh)
    const { done } = await addFrom(m)
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(done).toEqual({ ok: false, message: MACHINE_TEXT.unknownEnd('render.lan') })
    expect(done.message).toBe('render.lan did not answer the session helper\'s questions: ssh ended without an answer, and nothing it printed says why in words the app knows.')
    expect(done.message).not.toContain('reached')
    // The same on a Check: the card does not read Not reachable (nothing says it was not).
    const linux = new Ssh(linuxHost())
    const checked = machines(linux)
    expect((await addFrom(checked)).done.ok).toBe(true)
    linux.answer = failing('both', odd)
    expect((await checked.check(checked.list()[0].did)).message).toBe(`render-box (dev@render.lan:22) did not pass its check: ${MACHINE_TEXT.unknownEnd('render.lan')}`)
    expect(checked.list()[0].check.unreachable).toBeUndefined()
    // An ssh ended by force on this computer (Windows' -1, read unsigned) is no remote command's end: it shows nothing ran there.
    const forced = new Ssh(failing('both', { code: 4294967295, noStatus: true }))
    expect((await addFrom(machines(forced))).done).toEqual({ ok: false, message: MACHINE_TEXT.unknownEnd('render.lan') })
  })

  it('the machine was reached on evidence: an exit that is not ssh\'s 255, anything on standard output, or a shell\'s own words; its shell is not named without them', async () => {
    const reached = (shell: string) => `render.lan was reached, but neither /bin/sh nor PowerShell answered the session helper's questions there${shell}.`
    // The second probe ended with exit 1 (a remote command's own end), in words no shell is known by.
    const exit1 = new Ssh(failing('windows', { code: 1, stderr: 'something odd\r\n', noStatus: true }, failing('sh', { code: 255 })))
    expect((await addFrom(machines(exit1))).done).toEqual({ ok: false, message: reached('') })
    // Anything on standard output.
    const out = new Ssh(failing('windows', { code: 255, stdout: 'hello\r\n', noStatus: true }, failing('sh', { code: 255 })))
    expect((await addFrom(machines(out))).done).toEqual({ ok: false, message: reached('') })
    // A shell's own words, on an ssh that ended with 255 (what was measured up to beta.42: CMD_255_STDERR).
    const words = new Ssh(windowsHost({ ...WIN, shell: '' }, { probe: (c) => (c.windows ? { code: 255, noStatus: true } : { code: 255, stderr: CMD_255_STDERR }) }))
    expect((await addFrom(machines(words))).done).toEqual({ ok: false, message: reached(' (its ssh shell is cmd.exe)') })
  })

  it('the second probe\'s own ssh failure, where the first got no answer, is said as itself (it said the machine did not answer the questions before)', async () => {
    const refused = { code: 255, stderr: 'ssh: connect to host render.lan port 22: Connection refused\r\n', noStatus: true }
    const ssh = new Ssh(failing('windows', refused, windowsHost()))
    const { done } = await addFrom(machines(ssh))
    expect(ssh.scripts()).toEqual(['probe', 'w:probe'])
    expect(done).toEqual({ ok: false, message: 'render.lan could not be reached: it refused the connection.' })
    // A Windows question: the sh probe's, the same way.
    const other = new Ssh(failing('sh', refused, (c) => (c.windows ? { stdout: 'nothing here\n' } : linuxHost()(c))))
    expect((await addFrom(machines(other), 'windows')).done).toEqual({ ok: false, message: 'render.lan could not be reached: it refused the connection.' })
    // Where the first answered (a home folder check refused), its own reason stands, as before.
    const answered = new Ssh(failing('windows', refused, (c) => (c.windows ? linuxHost()(c) : { stdout: result(c.values[0], {}, 'refused home-open-to-others') })))
    expect((await addFrom(machines(answered))).done).toEqual({ ok: false, message: 'render.lan was not used: its home folder, or a folder above it, can be written by other users.' })
    expect(answered.scripts()).toEqual(['probe', 'w:probe'])
  })

  it('the ssh shell, read from what the probes printed: cmd.exe\'s and PowerShell\'s own words for a program not found, and cmd.exe\'s line for a path it does not find; nothing else is guessed', () => {
    const r = (stderr: string, stdout = '') => [{ stdout, stderr }]
    expect(shellNamedBy(r("'powershell.exe' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n"))).toBe('cmd.exe')
    expect(shellNamedBy(r('', "'/bin/sh' is not recognized as an internal or external command\r\n"))).toBe('cmd.exe')
    expect(shellNamedBy(r("/bin/sh : The term '/bin/sh' is not recognized as the name of a cmdlet, function, script file, or operable program.\r\n"))).toBe('PowerShell')
    expect(shellNamedBy(r("/bin/sh: The term '/bin/sh' is not recognized as a name of a cmdlet, function, script file, or executable program.\r\n"))).toBe('PowerShell')
    for (const text of ['', 'sh: 1: powershell.exe: not found\n', 'bash: powershell.exe: command not found\n', 'nothing here\n']) expect(shellNamedBy(r(text)), text).toBeNull()
    // 2.1.3-beta.43: cmd.exe's line for a path, only as the whole line it is, never as a piece of another program's sentence.
    for (const text of [CMD_SH_STDERR, 'The system cannot find the path specified.\n', 'Warning: something\r\n' + CMD_SH_STDERR]) expect(shellNamedBy(r(text)), text).toBe('cmd.exe')
    for (const text of ['scp: The system cannot find the path specified.\r\n', 'The system cannot find the path specified. (os error 3)\r\n']) expect(shellNamedBy(r(text)), text).toBeNull()
    // PowerShell's own words name their shell, whatever else was printed.
    expect(shellNamedBy(r("/bin/sh: The term '/bin/sh' is not recognized as a name of a cmdlet, function, script file, or executable program.\r\n" + CMD_SH_STDERR))).toBe('PowerShell')
    expect(shellNamedBy([{ stdout: '', stderr: '' }, { stdout: '', stderr: "'x' is not recognized as an internal or external command\r\n" }])).toBe('cmd.exe')
  })
})

describe('S5: each refusal in its own words, before anything is sent', () => {
  const cases: Array<[string, (c: Call) => Answer, string]> = [
    ['an old Windows', windowsHost({ ...WIN, build: String(WINDOWS_MIN_BUILD - 1) }), WINDOWS_TEXT.oldWindows(WINDOWS_MIN_BUILD - 1)],
    ['a restricted language mode', windowsHost(WIN, { probe: (c) => ({ stdout: `AICC-RESULT ${c.values[0]} language ConstrainedLanguage\nAICC-RESULT ${c.values[0]} end refused language-mode\n` }) }), WINDOWS_TEXT.language('ConstrainedLanguage')],
    ['an unknown ssh shell', windowsHost({ ...WIN, shell: 'C:\\tools\\nu.exe' }), WINDOWS_TEXT.unknownShell('C:\\tools\\nu.exe')],
    ['WSL as the ssh shell', windowsHost({ ...WIN, shell: 'C:\\Windows\\System32\\wsl.exe' }), WINDOWS_TEXT.wslShell('C:\\Windows\\System32\\wsl.exe')],
    ['a missing variable', windowsHost({ ...WIN, missing: ['LOCALAPPDATA', 'TEMP'] }), WINDOWS_TEXT.missing(['LOCALAPPDATA', 'TEMP'])],
  ]
  for (const [what, host, words] of cases) {
    it(`${what}: "${words.slice(0, 60)}..."`, async () => {
      const ssh = new Ssh(host)
      const { done } = await addFrom(machines(ssh), 'windows')
      expect(done).toEqual({ ok: false, message: words })
      expect(ssh.scripts()).toEqual(['w:probe'])
    })
  }

  it('a policy that blocks a program in local app data: the hash passed, the start threw; the machine is added not checked, with the reason on its card', async () => {
    const ssh = new Ssh(windowsHost(WIN, { version: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n`, stderr: 'AICC-TRAP Program \'aicc-helper.exe\' failed to run: This program is blocked by group policy.\r\n', code: 1 }) }))
    const m = machines(ssh)
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    const detail = m.list()[0].check.detail!
    expect(detail).toBe(WINDOWS_TEXT.blocked('Program \'aicc-helper.exe\' failed to run: This program is blocked by group policy.'))
    expect(m.views(() => WIN_X64.sha256)[0].lastCheck.detail).toBe(detail)
  })

  it('a file whose reported hash is not its manifest\'s: the staging folder is discarded and the Add made nothing', async () => {
    const ssh = new Ssh(windowsHost(WIN, { install: (c) => ({ stdout: result(c.values[0], { hash: c.values[4] === 'conpty.dll' ? sha('9') : filesOf(WIN_X64)[PARTS.indexOf(c.values[4])].sha256 }) }) }))
    const { done } = await addFrom(machines(ssh), 'windows')
    expect(done.ok).toBe(false)
    expect(ssh.scripts()).toEqual(['w:probe', 'w:install', 'w:install', 'w:discard', 'w:remove'])
    expect(ssh.calls[3].values[3]).toBe(ssh.calls[1].values[0])
  })
})

describe('L5.6: the route and the card, by the job reading and the ssh shell', () => {
  const SHA_ = WIN_X64.sha256
  const record = (over: Partial<RemoteMachineRecord> = {}): RemoteMachineRecord => ({
    did: 'd'.repeat(32), host: 'render.lan', port: 22, user: 'dev', label: 'render-box', addedAt: 1, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev',
    shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: WIN.clis[CLAUDE], path: '', lang: null,
    helper: { path: WIN_X64.path, version: '0.1.0', sha256: SHA_, folder: WIN_X64.folder, hashes: filesOf(WIN_X64).map((f) => f.sha256) },
    check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'pwsh', systemRoot: 'C:\\Windows', ...over,
  })
  const PLAIN = { host: 'render.lan', port: 22, username: 'dev' }
  const route = (m: RemoteMachineRecord, detachable: boolean) => routeSshTab({ platform: 'win32', ssh: { ...PLAIN, detachable }, shellOnly: false, machine: m, bundledSha256: () => SHA_, ...(detachable ? { standing: { marked: false } } : {}) })

  it('left: kept until ended, and the card says so quietly; stayed, or no reading: not kept (no re-attach), each holder from an exec kept open, and the card warns', () => {
    const left = record({ jobReading: 'left' })
    expect(logoutCleanUp(left)).toBe('off')
    expect(route(left, true)).toEqual({ via: 'helper', machine: left, kind: 'until-ended' })
    expect(persistentNote(left)).toBe(WINDOWS_KEPT_NOTE)
    for (const m of [record({ jobReading: 'stayed' }), record()]) {
      expect(logoutCleanUp(m)).toBe('on')
      expect(route(m, true)).toEqual({ via: 'helper', machine: m, kind: 'away', anchored: true, noReattach: true })
      expect(route(m, false)).toEqual({ via: 'helper', machine: m, kind: 'away', anchored: true })
      expect(persistentNote(m)).toBe(WINDOWS_NOT_KEPT_NOTE)
    }
    expect(WINDOWS_KEPT_NOTE).toBe('SSH Persistent tabs are kept here after a disconnect, until you end them.')
    // Fix round (review MAJOR): the line is the short sentence alone; the rest is its title and screen-reader text.
    expect(WINDOWS_NOT_KEPT_NOTE).toBe('SSH Persistent tabs are not kept here (no re-attach).')
    expect(WINDOWS_NOT_KEPT_MORE).toBe('This machine ends a session when its connection closes. A tab\'s next start carries on its conversation.')
    expect(`${WINDOWS_KEPT_NOTE} ${WINDOWS_NOT_KEPT_NOTE} ${WINDOWS_NOT_KEPT_MORE}`).not.toMatch(/logind/)
  })

  it('the card: its ssh shell by name on its system line, its note with its tone; each shell\'s start form is the form table\'s', () => {
    const NAMES: Record<WindowsOuterShell, string> = { cmd: 'cmd.exe', powershell: 'Windows PowerShell', pwsh: 'PowerShell 7', 'git-bash': 'Git Bash' }
    for (const shell of WINDOWS_OUTER_SHELLS) {
      for (const [job, note, tone] of [['left', WINDOWS_KEPT_NOTE, 'none'], ['stayed', WINDOWS_NOT_KEPT_NOTE, 'warn'], [undefined, WINDOWS_NOT_KEPT_NOTE, 'warn']] as const) {
        const store = memoryStore()
        store.value = { v: 1, installId: 'f'.repeat(32), machines: [record({ outerShell: shell, ...(job ? { jobReading: job } : {}) })] }
        const view = machines(new Ssh(windowsHost()), store).views(() => SHA_)[0]
        expect(view).toMatchObject({ kind: 'windows', shell: NAMES[shell], persistentNote: note, persistentTone: tone })
        // 2.1.3-beta.32 (plan D57): the SSH Persistent row's code: Kept, or Off.
        expect(view.persistentCode).toBe(tone === 'none' ? 'persistent-kept' : 'persistent-off')
        // Only the not-kept line carries the rest.
        if (tone === 'warn') expect(view.persistentMore).toBe(WINDOWS_NOT_KEPT_MORE)
        else expect(view).not.toHaveProperty('persistentMore')
      }
      const values = ['0'.repeat(32), 'd'.repeat(32), 'f'.repeat(32), WIN_X64.folder, launchOf(WIN_X64)]
      expect(hostScriptCommand('version', values, { flavour: 'windows', outerShell: shell }).command).toBe(windowsScriptCommand('version', values, WINDOWS_FORMS[shell].form))
    }
  })

  // Fix round (review MINOR): a Windows card and its answers name no POSIX place.
  it('a Windows machine\'s words: no Claude Code on its Path or in the usual places; neither CLI the same; its folder in AppData\\Local\\aicc', async () => {
    const store = memoryStore()
    store.value = { v: 1, installId: 'f'.repeat(32), machines: [record({ claudePath: null })] }
    const view = machines(new Ssh(windowsHost()), store).views(() => SHA_)[0]
    expect(view.noClaudeNote).toBe(REMOTE_NO_CLAUDE_NOTE_WINDOWS)
    expect(REMOTE_NO_CLAUDE_NOTE_WINDOWS).toBe('Its last Check found no Claude Code on its Path or in the usual places, so Claude Code tabs here do not go through the session helper. Press Check once it is there.')
    expect(WINDOWS_NO_CLI_FOUND).toMatch(/ was found on it \(not on its Path or in the usual places\)$/)
    // A Check that found neither: the Windows words.
    const none = new Ssh(windowsHost({ ...WIN, clis: {} }))
    const m = machines(none)
    expect((await addFrom(m, 'windows')).done.ok).toBe(true)
    expect(m.list()[0].check.detail).toBe(WINDOWS_NO_CLI_FOUND)
    // Forgotten without reaching it: its folder by its Windows name.
    const forgot = await m.remove(m.list()[0].did, { forget: true })
    expect(forgot.message).toBe('The app forgot render-box (dev@render.lan:22); its folder in AppData\\Local\\aicc there stays.')
    expect(aiccFolderOf({ flavour: 'windows' })).toBe(WINDOWS_AICC_FOLDER)
    expect(aiccFolderOf({})).toBe('~/.aicc')
  })
})

describe('Remove on a Windows machine (L5.5)', () => {
  const removing = async (over: Partial<Record<ScriptName, (c: Call) => Answer>> = {}, signOut?: () => Promise<{ ok: boolean; message: string }>) => {
    const store = memoryStore()
    const ssh = new Ssh(windowsHost(WIN, over))
    const deps = { runner: ssh, store, bundled: async () => ({ ok: true as const, helpers: [POSIX_HELPER, WIN_X64, WIN_ARM64] }), readFile: async (f: string) => bytesOf(f), inUse: () => 0, log: (l: string) => { logs.push(l) }, ...(signOut ? { signOutAccounts: signOut } : {}) }
    const m = new RemoteMachines(deps)
    expect((await addFrom(m, 'windows')).done.ok).toBe(true)
    return { m, ssh, did: m.list()[0].did }
  }

  // Fix round (review MAJOR): the script waited once for a file in use there and stopped, keeping the
  // owner file; the card says so in its own words, and the machine stays on the list for another press.
  it('a file in use: its own sentence, and the machine stays on the list', async () => {
    const { m, did } = await removing({ remove: (c) => ({ stdout: result(c.values[0], {}, 'refused file-in-use') }) })
    const r = await m.remove(did)
    expect(r).toEqual({ ok: false, message: MACHINE_TEXT.removeInUse('render.lan') })
    expect(r.message).toBe('Not everything was removed from render.lan: a file in the helper\'s folder there is in use. Close what is using it, or wait a moment, then press Remove again.')
    expect(m.list().map((x) => x.did)).toEqual([did])
  })

  // Lane L8 part 2 (step L8.1): the Windows table has the account sign-out, so Remove signs out the
  // accounts there first, as on a POSIX machine (lane L8 part 1's fix round ran none while it had none).
  it('signs out the accounts there before it removes the folder; a sign-out that cannot finish stops Remove', async () => {
    expect(hasWindowsScript('signout')).toBe(true)
    let asked = 0
    const { m, ssh, did } = await removing({}, async () => { asked++; return { ok: true, message: 'Signed out a@example.invalid there first.' } })
    const r = await m.remove(did)
    expect(r).toEqual({ ok: true, message: expect.stringContaining('Signed out a@example.invalid there first.') })
    expect(asked).toBe(1)
    expect(ssh.scripts().slice(-2)).toEqual(['w:list', 'w:remove'])
    expect(m.list()).toEqual([])
    const stopped = await removing({}, async () => ({ ok: false, message: 'Nothing more was removed: no answer.' }))
    const s = await stopped.m.remove(stopped.did)
    expect(s).toEqual({ ok: false, message: 'Nothing more was removed: no answer.' })
    expect(stopped.ssh.scripts()).not.toContain('w:remove')
    expect(stopped.m.list().map((x) => x.did)).toEqual([stopped.did])
  })
})

describe('the small readers', () => {
  it('the self-test\'s job word: outside is left, inside is stayed, any other or none is no reading', () => {
    const n = '0'.repeat(32)
    const line = (job?: string) => `AICC-RESULT ${n} {"ok":true,"checks":[]${job ? `,"job":"${job}"` : ''}}\n`
    expect(selfTestJob(line('outside'), n)).toBe('left')
    expect(selfTestJob(line('inside'), n)).toBe('stayed')
    expect(selfTestJob(line('left'), n)).toBeUndefined()
    expect(selfTestJob(line(), n)).toBeUndefined()
    expect(selfTestJob('AICC-RESULT x {', n)).toBeUndefined()
  })

  it('a record\'s launch hash: a POSIX one\'s helper hash; a Windows one\'s three files\'; a Windows record with no hashes, its helper\'s (so its launchers report a mismatch)', () => {
    const base = { helper: { path: '', version: '0.1.0', sha256: sha('1'), folder: '' } }
    expect(launchHash(base)).toBe(sha('1'))
    expect(launchHash({ ...base, flavour: 'windows', helper: { ...base.helper, hashes: [sha('1'), sha('2'), sha('3')] } })).toBe(launchOf(WIN_X64))
    expect(launchHash({ ...base, flavour: 'windows' })).toBe(sha('1'))
  })

  it('every Windows script the provision runs is in the table (no sh script reaches a Windows machine)', () => {
    const used: WindowsScriptName[] = ['probe', 'install', 'commit', 'discard', 'version', 'selftest', 'list', 'sweep', 'remove']
    for (const s of used) expect(WINDOWS_SCRIPT_NAMES).toContain(s)
  })

  // Lane L6's second fix round: one script host for every exec (review NIT
  // F12: kept.ts's is machines.ts's own), and the second CLI's model read
  // from the machine's own table (review MINOR F6): a Windows record runs
  // the Windows table's `cliread` (lane L8 part 1, step L8.2; until then it
  // was refused before any exec), never the sh text; a POSIX record runs the
  // sh one, as before. The read is found by its shape (the one
  // `read...Models` method), since this file is outside the WP1 legacy
  // ledger and names no legacy provider.
  it('one script host: kept.ts\'s is machines.ts\'s; the second CLI\'s model read runs from the record\'s own table', async () => {
    const record = (): RemoteMachineRecord => ({
      did: 'd'.repeat(32), host: 'render.lan', port: 22, user: 'dev', label: 'render-box', addedAt: 1, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev',
      shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: null, path: '', lang: null,
      helper: { path: WIN_X64.path, version: '0.1.0', sha256: WIN_X64.sha256, folder: WIN_X64.folder }, check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'pwsh', systemRoot: 'C:\\Windows',
    })
    expect(keptScriptHostOf).toBe(scriptHostOf)
    expect(scriptHostOf(record())).toEqual({ flavour: 'windows', outerShell: 'pwsh' })
    expect(scriptHostOf({})).toEqual({ flavour: 'posix' })
    const reviewer = { program: 'second-cli', modelListRead: { words: ['debug', 'models', '--bundled'], configVariable: 'SECOND_CLI_HOME' }, parseModelList: () => [{ id: 'model-x', label: 'Model X' }] }
    const target = { host: 'render.lan', port: 22, user: 'dev' }
    type Read = (t: typeof target, m: RemoteMachineRecord, install: string, version: string, r: typeof reviewer, program: string) => Promise<unknown>
    const names = Object.getOwnPropertyNames(RemoteMachines.prototype).filter((n) => /^read[A-Za-z]*Models$/.test(n))
    expect(names).toHaveLength(1)
    const ssh = new Ssh(() => ({ code: 1 }))
    const m = machines(ssh)
    const read = ((m as unknown as Record<string, Read>)[names[0]]).bind(m)
    expect(await read(target, record(), 'f'.repeat(32), '0.1.0', reviewer, 'C:\\Users\\dev\\.local\\bin\\second-cli.exe')).toBeNull()
    expect(ssh.scripts()).toEqual(['w:cliread'])
    expect(logs.join('\n')).toContain(' model list there was not read (')
    await read(target, { ...record(), flavour: undefined, os: 'Linux' }, 'f'.repeat(32), '0.1.0', reviewer, '/usr/bin/second-cli')
    expect(ssh.scripts()).toEqual(['w:cliread', 'cliread'])
  })
})

/**
 * Lane L8 part 1's fix round (review MINOR 4): the Windows probe reads no CLI
 * version, so the Windows Check's model read had no caller (the reviewing
 * CLI's record kept `version: null`, and the model read runs only for a
 * version the app runs). The Check now asks that CLI for its version with
 * its package's version words, through the helper's run mode (cliread), then
 * reads its model list for a version that is not too old.
 */
describe('the Windows Check reads the reviewing CLI\'s version, then its model list (lane L8 part 1\'s fix round)', () => {
  /** The words a cliread's run request starts the CLI with (a command file's exact line, or a program's argv). */
  const wordsOf = (c: Call): string => {
    const r = JSON.parse(c.stdin.toString('utf8').split('\n')[0]) as { argv: string[]; line?: string }
    return r.line ?? r.argv.join(' ')
  }
  /** A reviewing package; its version words are its own (`--print-version` here, so none is core's). */
  const reviewerOf = (versionWords?: string[]): ProviderRemoteReview => ({
    program: SECOND, minVersion: '0.100.0', ...(versionWords ? { versionWords } : {}),
    parseVersion: (l: string) => /^tool (\d+\.\d+\.\d+)$/.exec(l.trim())?.[1] ?? null,
    tooOld: (v: string) => v.startsWith('0.0.'),
    modelListRead: { words: ['debug', 'models'], configVariable: 'SECOND_HOME' },
    parseModelList: (t: string) => (t.startsWith('MODELS ') ? t.slice(7).trim().split(',').map((id) => ({ id, label: id })) : null),
  }) as unknown as ProviderRemoteReview
  /** The machine's cliread: its version line for the version words, a list for the model words. */
  const cliread = (version: string, hash = 'ok') => (c: Call): Answer => {
    const n = c.values[0]
    if (hash !== 'ok') return { stdout: `AICC-HASH ${n} ${hash} ${'e'.repeat(64)}\n`, code: 97 }
    const w = wordsOf(c)
    const out = w.includes('"--print-version"') ? `tool ${version}\r\n` : w.includes('"models"') ? 'MODELS m1,m2\n' : 'usage\n'
    return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n${out}AICC-RESULT ${n} ${JSON.stringify({ code: 0, signal: null, timeout: false, cut: false })}\n` }
  }
  const check = async (reviewer: ProviderRemoteReview | undefined, read: (c: Call) => Answer) => {
    const ssh = new Ssh(windowsHost(WIN, { cliread: read }))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [POSIX_HELPER, WIN_X64, WIN_ARM64] }), readFile: async (f) => bytesOf(f), inUse: () => 0, log: (l) => { logs.push(l) }, ...(reviewer ? { reviewer: () => reviewer } : {}) })
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    return { ssh, rec: m.list()[0] }
  }

  it('a version the app runs: its version from the package\'s words, then its model list, both through cliread with the record\'s launch hash', async () => {
    const { ssh, rec } = await check(reviewerOf(['--print-version']), cliread('0.160.0'))
    expect(rec[SECOND as keyof typeof rec]).toEqual({ path: WIN.clis[SECOND], version: '0.160.0', models: { version: '0.160.0', models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2' }] } })
    expect(ssh.scripts().slice(-2)).toEqual(['w:cliread', 'w:cliread'])
    const [version, models] = ssh.calls.slice(-2)
    for (const c of [version, models]) expect(c.values.slice(3)).toEqual([WIN_X64.folder, launchOf(WIN_X64), 'SECOND_HOME'])
    // A command file: through cmd.exe's exact line, the package's words in it.
    const cmd = String.raw`C:\Windows\System32\cmd.exe`
    expect(wordsOf(version)).toBe(`"${cmd}" /d /v:off /s /c ""${WIN.clis[SECOND]}" "--print-version""`)
    expect(wordsOf(models)).toBe(`"${cmd}" /d /v:off /s /c ""${WIN.clis[SECOND]}" "debug" "models""`)
  })

  it('a version that is too old: recorded, and no model list is read', async () => {
    const { ssh, rec } = await check(reviewerOf(['--print-version']), cliread('0.0.9'))
    expect(rec[SECOND as keyof typeof rec]).toEqual({ path: WIN.clis[SECOND], version: '0.0.9' })
    expect(ssh.scripts().filter((s) => s === 'w:cliread')).toHaveLength(1)
  })

  it('a version read that does not pass: no version, one log line, the Check still passes; a package with no version words reads none', async () => {
    const failed = await check(reviewerOf(['--print-version']), cliread('0.160.0', 'mismatch'))
    expect(failed.rec[SECOND as keyof typeof rec]).toEqual({ path: WIN.clis[SECOND], version: null })
    expect(failed.rec.check.ok).toBe(true)
    expect(logs.filter((l) => l.includes('the reviewing CLI\'s version there was not read'))).toHaveLength(1)
    for (const r of [reviewerOf(), undefined]) {
      const none = await check(r, cliread('0.160.0'))
      expect(none.rec[SECOND as keyof typeof rec]).toEqual({ path: WIN.clis[SECOND], version: null })
      expect(none.ssh.scripts()).not.toContain('w:cliread')
    }
  })
})

/**
 * Lane L8 part 2 (part 1's open point 4): the Windows probe reads no CLI
 * version, so a Windows machine's card named no Claude Code version, and a
 * review by Claude Code there stayed refused for an unread version. The Check
 * now asks Claude Code itself, with its package's version words, through the
 * helper's run mode (cliread) in a fresh config folder named by the package's
 * versionConfigVariable, as it asks the reviewing CLI.
 */
describe('the Windows Check reads Claude Code\'s version (lane L8 part 2, part 1\'s open point 4)', () => {
  const claudeOf = (words?: string[], variable?: string): ProviderRemoteReview => ({
    program: CLAUDE, minVersion: '2.1.0', ...(words ? { versionWords: words } : {}), ...(variable ? { versionConfigVariable: variable } : {}),
    parseVersion: (l: string) => /^(\d+\.\d+\.\d+) \(Claude Code\)$/.exec(l.trim())?.[1] ?? null,
    tooOld: () => false,
  }) as unknown as ProviderRemoteReview
  const argvOf = (c: Call): string[] => (JSON.parse(c.stdin.toString('utf8').split('\n')[0]) as { argv: string[] }).argv
  const read = (line: string, hash = 'ok') => (c: Call): Answer => {
    const n = c.values[0]
    if (hash !== 'ok') return { stdout: `AICC-HASH ${n} ${hash} ${'e'.repeat(64)}\n`, code: 97 }
    return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n${line}\r\nAICC-RESULT ${n} ${JSON.stringify({ code: 0, signal: null, timeout: false, cut: false })}\n` }
  }
  const check = async (claude: ProviderRemoteReview | undefined, cliread: (c: Call) => Answer, w: WinMachine = { ...WIN, clis: { [CLAUDE]: WIN.clis[CLAUDE] } }) => {
    const ssh = new Ssh(windowsHost(w, { cliread }))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [POSIX_HELPER, WIN_X64, WIN_ARM64] }), readFile: async (f) => bytesOf(f), inUse: () => 0, log: (l) => { logs.push(l) }, ...(claude ? { claudeReviewer: () => claude } : {}) })
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    return { ssh, rec: m.list()[0] }
  }

  it('its version from the package\'s words, through cliread in a fresh folder named by its variable, with the record\'s launch hash', async () => {
    const { ssh, rec } = await check(claudeOf(['--version'], 'CLAUDE_HOME_VAR'), read('2.1.332 (Claude Code)'))
    expect(rec.claudePath).toBe(WIN.clis[CLAUDE])
    expect(rec.claudeVersion).toBe('2.1.332')
    expect(ssh.scripts().filter((s) => s === 'w:cliread')).toHaveLength(1)
    const c = ssh.calls.find((x) => x.script === 'cliread')!
    expect(c.values.slice(3)).toEqual([WIN_X64.folder, launchOf(WIN_X64), 'CLAUDE_HOME_VAR'])
    expect(argvOf(c)).toEqual([WIN.clis[CLAUDE], '--version'])
  })

  it('a read that does not pass, or a line that names no version: none recorded, one log line for the read, and the Check still passes; a package with no words or no variable reads none', async () => {
    logs.length = 0
    const failed = await check(claudeOf(['--version'], 'CLAUDE_HOME_VAR'), read('2.1.332 (Claude Code)', 'mismatch'))
    expect(failed.rec.claudeVersion).toBeUndefined()
    expect(failed.rec.check.ok).toBe(true)
    expect(logs.filter((l) => l.includes('Claude Code\'s version there was not read'))).toHaveLength(1)
    const garbled = await check(claudeOf(['--version'], 'CLAUDE_HOME_VAR'), read('something else'))
    expect(garbled.rec.claudeVersion).toBeUndefined()
    for (const claude of [claudeOf(undefined, 'CLAUDE_HOME_VAR'), claudeOf(['--version']), undefined]) {
      const none = await check(claude, read('2.1.332 (Claude Code)'))
      expect(none.rec.claudeVersion).toBeUndefined()
      expect(none.ssh.scripts()).not.toContain('w:cliread')
    }
  })

  it('the app\'s own Claude Code package names its words and variable: --version, in a folder named by CLAUDE_CONFIG_DIR', async () => {
    const { claudeRemoteReview } = await import('../../../src/main/providers/claude/remote-review')
    expect(claudeRemoteReview.versionWords).toEqual(['--version'])
    expect(claudeRemoteReview.versionConfigVariable).toBe('CLAUDE_CONFIG_DIR')
    expect(claudeRemoteReview.parseVersion('2.1.332 (Claude Code)')).toBe('2.1.332')
  })
})

/**
 * Lane L8 part 2 (part 1's open point 1, item G4): a Windows record kept no
 * `git`, so a review of a working tree or a range there was refused before
 * any read ("git was not found on ... at its last Check"). The Windows probe
 * now looks for git as it looks for a CLI (WINDOWS_PROBE_CLIS, its own lookup,
 * no change to its script), and the Check reads its version through the
 * helper's run mode (cliread), as the POSIX probe reads `git --version`.
 */
describe('the Windows Check finds git and reads its version (lane L8 part 2, item G4)', () => {
  const GIT_EXE = 'C:\\Program Files\\Git\\cmd\\git.exe'
  const argvOf = (c: Call): string[] => (JSON.parse(c.stdin.toString('utf8').split('\n')[0]) as { argv: string[] }).argv
  const read = (line: string, hash = 'ok') => (c: Call): Answer => {
    const n = c.values[0]
    if (hash !== 'ok') return { stdout: `AICC-HASH ${n} ${hash} ${'e'.repeat(64)}\n`, code: 97 }
    return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n${line}\r\nAICC-RESULT ${n} ${JSON.stringify({ code: 0, signal: null, timeout: false, cut: false })}\n` }
  }
  const check = async (cliread: (c: Call) => Answer, gitAt: string | null = GIT_EXE) => {
    const ssh = new Ssh(windowsHost({ ...WIN, clis: { [CLAUDE]: WIN.clis[CLAUDE], ...(gitAt ? { [GIT]: gitAt } : {}) } }, { cliread }))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [POSIX_HELPER, WIN_X64, WIN_ARM64] }), readFile: async (f) => bytesOf(f), inUse: () => 0, log: (l) => { logs.push(l) } })
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    return { ssh, rec: m.list()[0] }
  }

  it('git found by the probe: its version from `git --version`, through cliread in a fresh folder named by XDG_CONFIG_HOME, never a profile-home variable, with the record\'s launch hash', async () => {
    const { ssh, rec } = await check(read('git version 2.47.1.windows.2'))
    expect(rec.git).toBe('2.47.1')
    expect(ssh.calls[0].values[3].split(',')).toContain(GIT)
    const reads = ssh.calls.filter((x) => x.script === 'cliread')
    expect(reads).toHaveLength(1)
    expect(reads[0].values.slice(3)).toEqual([WIN_X64.folder, launchOf(WIN_X64), 'XDG_CONFIG_HOME'])
    expect(argvOf(reads[0])).toEqual([GIT_EXE, '--version'])
  })

  it('a read that does not pass, or a line that is not git\'s: no git, one log line for the read, and the Check still passes; git not found: no read', async () => {
    logs.length = 0
    const failed = await check(read('git version 2.47.1', 'mismatch'))
    expect(failed.rec.git).toBeUndefined()
    expect(failed.rec.check.ok).toBe(true)
    expect(logs.filter((l) => l.includes('git\'s version there was not read'))).toHaveLength(1)
    const garbled = await check(read('something else'))
    expect(garbled.rec.git).toBeUndefined()
    const none = await check(read('git version 2.47.1'), null)
    expect(none.rec.git).toBeUndefined()
    expect(none.ssh.scripts()).not.toContain('w:cliread')
  })
})

// 2.1.3-beta.42 (lane MACP41, stage 7): a Windows PC's Check reads whether its
// ssh server starts by itself and whether the PC sleeps (src/shared/machine-
// setup.ts), as one more exec after the self-test, and keeps each as fine,
// missing or not read. Shown nowhere yet. The exec is its own script because
// the Windows probe's command has 19 characters of room left (WINDOWS_SCRIPT_MAX).
describe('a Windows PC\'s Check keeps its ssh start and its sleep (MACP41 stage 7)', () => {
  // Measured on a Windows 2025 runner: the sshd service's Start was 3 (Manual); powercfg's five values were these.
  const NEVER = '0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000'
  const AFTER_30_MIN = '0x00000000 0xffffffff 0x00000001 0x00000708 0x00000384'
  const hexOf = (s: string) => Buffer.from(s, 'utf8').toString('hex')
  const says = (lines: Record<string, string>) => (c: Call): Answer => ({ stdout: result(c.values[0], lines) })
  /** What the setup script prints of a PC whose sshd service is running (one process of that name) and whose hibernate timer is off. */
  const PRINTS = (start: string, sleep: string, extra: Record<string, string> = {}): Record<string, string> => ({ 'setup-start': hexOf(start), 'setup-sshd': '1', 'setup-sleep': sleep, 'setup-hibernate': NEVER, ...extra })

  async function addedWindows(setup?: (c: Call) => Answer) {
    logs = []
    const ssh = new Ssh(windowsHost(WIN, setup ? { setup } : {}))
    const m = machines(ssh)
    const { done } = await addFrom(m, 'windows')
    expect(done.ok).toBe(true)
    return { ssh, m, rec: m.list()[0] }
  }

  it('a manual start (3) and a PC that never sleeps: missing and fine', async () => {
    const { rec } = await addedWindows(says(PRINTS('3', NEVER)))
    expect(rec.setup).toEqual({ sshStart: 'missing', sleep: 'fine' })
  })

  it('an automatic start (2) and a PC that sleeps after 30 minutes: fine and missing', async () => {
    const { rec } = await addedWindows(says(PRINTS('2', AFTER_30_MIN)))
    expect(rec.setup).toEqual({ sshStart: 'fine', sleep: 'missing', sleepSeconds: 1800 })
  })

  it('each reading is its own: a start that did not read does not hide a sleep that did', async () => {
    const { rec } = await addedWindows(says({ ...PRINTS('2', AFTER_30_MIN), 'setup-start': '' }))
    expect(rec.setup).toEqual({ sshStart: 'not-read', sleep: 'missing', sleepSeconds: 1800 })
  })

  it('the exec is the last of the Check, in the Windows table, with its three values and its first form', async () => {
    const { ssh } = await addedWindows(says(PRINTS('2', NEVER)))
    expect(ssh.scripts().slice(-2)).toEqual(['w:selftest', 'w:setup'])
    const call = ssh.calls[ssh.calls.length - 1]
    expect(call.values).toHaveLength(3)
    expect(call.form).toBe(1)
  })

  it('an exec that fails, one that is refused and one with no end line: not read, never missing, and the Check passes', async () => {
    for (const answer of [(): Answer => ({ code: 1 }), (c: Call): Answer => ({ stdout: `AICC-RESULT ${c.values[0]} end refused bad-home\n` }), (c: Call): Answer => ({ stdout: `AICC-RESULT ${c.values[0]} setup-start ${hexOf('3')}\n` })]) {
      const { rec } = await addedWindows(answer)
      expect(rec.check.ok).toBe(true)
      expect(rec.setup).toEqual({ sshStart: 'not-read', sleep: 'not-read' })
    }
  })

  it('an answer of the wrong shape (a powercfg text that is not five values, a start that is not a number) is not read', async () => {
    const { rec } = await addedWindows(says(PRINTS('Automatic', 'Current AC Power Setting Index: 0x00000000')))
    expect(rec.setup).toEqual({ sshStart: 'not-read', sleep: 'not-read' })
  })

  // Review of stage 7, NIT: the sshd service is read whichever ssh server answered. A PC with OpenSSH installed but not running, while another
  // server takes the connection, read missing about a server that is not in use. The reading counts only with an sshd process there.
  it('an sshd service that is not running (no process of that name, or none read): the start is not read, whatever it says', async () => {
    for (const none of ['0', '', 'x', '-1', '01']) {
      for (const start of ['2', '3', '4']) {
        const { rec } = await addedWindows(says(PRINTS(start, NEVER, { 'setup-sshd': none })))
        expect(rec.setup, `${start} / ${none}`).toEqual({ sshStart: 'not-read', sleep: 'fine' })
      }
    }
  })

  it('a disabled start (4) with the service running is missing, and a manual one (3) with it running is missing', async () => {
    expect((await addedWindows(says(PRINTS('4', NEVER)))).rec.setup).toEqual({ sshStart: 'missing', sleep: 'fine' })
    expect((await addedWindows(says(PRINTS('3', NEVER, { 'setup-sshd': '2' })))).rec.setup).toEqual({ sshStart: 'missing', sleep: 'fine' })
  })

  // Review of stage 7, NIT: a PC set never to sleep but to hibernate after N minutes read fine, though its place is "Screen, sleep, & hibernate
  // timeouts". The hibernate timer is read the same way; a PC that never sleeps but hibernates later is not read (hibernation may be off).
  it('a PC that never sleeps but hibernates after 30 minutes on its cable: the sleep is not read, not fine', async () => {
    const { rec } = await addedWindows(says(PRINTS('2', NEVER, { 'setup-hibernate': AFTER_30_MIN })))
    expect(rec.setup).toEqual({ sshStart: 'fine', sleep: 'not-read' })
  })

  it('a PC whose hibernate timer did not read: never sleeps is not read, sleeps after 30 minutes is still missing', async () => {
    for (const bad of ['', 'Current AC Power Setting Index: 0x00000000']) {
      expect((await addedWindows(says(PRINTS('2', NEVER, { 'setup-hibernate': bad })))).rec.setup, bad).toEqual({ sshStart: 'fine', sleep: 'not-read' })
      expect((await addedWindows(says(PRINTS('2', AFTER_30_MIN, { 'setup-hibernate': bad })))).rec.setup, bad).toEqual({ sshStart: 'fine', sleep: 'missing', sleepSeconds: 1800 })
    }
  })

  it('a desktop in the answer is not kept for a Windows PC', async () => {
    const { rec } = await addedWindows(says(PRINTS('2', NEVER, { 'setup-desktop': '0' })))
    expect(rec.setup).toEqual({ sshStart: 'fine', sleep: 'fine' })
  })

  it('one log line of the states, and nothing the PC printed', async () => {
    const { rec } = await addedWindows(says(PRINTS('3', NEVER)))
    expect(logs.filter((l) => /setup/.test(l))).toEqual([`[remote-helper] setup ${rec.did.slice(0, 8)}: ssh start missing, sleep fine`])
    for (const l of logs) expect(l).not.toContain('0xffffffff')
  })

  it('a Check whose self-test did not pass runs no setup exec, and the earlier reading stays', async () => {
    const { m } = await addedWindows(says(PRINTS('2', NEVER)))
    const broken = new Ssh(windowsHost(WIN, { selftest: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\nAICC-RESULT ${c.values[0]} {"ok":false,"helper":"0.1.0","checks":[{"name":"frames","ok":false}]}\n` }), setup: says(PRINTS('4', AFTER_30_MIN)) }))
    const store = (m as unknown as { deps: { store: MachineStore } }).deps.store
    const again = machines(broken, store)
    const r = await again.check(again.list()[0].did)
    expect(r.ok).toBe(false)
    expect(broken.scripts()).not.toContain('w:setup')
    expect(again.list()[0].setup).toEqual({ sshStart: 'fine', sleep: 'fine' })
  })
})

describe('a refused Add says what kind of failure it was (2.1.3-beta.45)', () => {
  it('a connection that did not come up: the reach kind alone, no address and no words of the machine', async () => {
    const { failure } = await addFrom(machines(new Ssh(failing('both', { code: 255, stderr: UNNAMED_LOST, noStatus: true }))))
    expect(failure).toEqual({ reach: 'refused' })
  })
})
