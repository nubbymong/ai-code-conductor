// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash, ksh and zsh where present, as the step's login shell; on Windows cmd.exe, powershell.exe, pwsh.exe and Git Bash's bash.exe) in temporary folders, and sends SIGINT to a process group. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.39 (lane CPC39): a container config's own post-connect command runs on its MACHINE first, as a one-shot step of
 * its own through the session helper (session.ts machineStepLaunchSpec), and the tab enters the container only on the step's
 * exit status 0. This file runs the step's fixed texts on the REAL shells of the CI runners, started as the launch starts them
 * (an interactive shell, `-c`, the wrapper as its text and the command in AICC_POST_CONNECT), in a temporary home with empty
 * start-up files:
 *
 * - the sh family (MACHINE_STEP_WRAPPER): sh, bash, dash, ksh and zsh where each is installed. The command's status passes
 *   through (0, 3, and `exit 7` ends with 7); a SIGINT to the running command's process group ends the step with 130 (Ctrl-C:
 *   no terminal here, so the group is signalled); AICC_POST_CONNECT and every AICC_SUDO_ name are unset inside the command,
 *   which sees no positional parameters, and its folder is the home folder.
 * - cmd.exe (windowsCmdStepLine): the one-line form, status 0 and 3; the file form (a command that holds %), `set X=1%` then
 *   `exit /b 3` ends with 3, and the file is emptied.
 * - Windows PowerShell and PowerShell 7 (POWERSHELL_STEP_SCRIPT): a failing cmdlet ends with 1, `exit 4` with 4, a clean
 *   command with 0, and the median start of the row takes under 10 s (STEP_START_MS in tests/helpers/step-start-env.ts; with the machine's
 *   PSModuleAnalysisCachePath kept in the environment, and the module path as a logon has it, a start reads the cache of a
 *   PowerShell that has run there, without them each start took 17 to 35 s on the windows-2025 and windows-11-arm runners, #802).
 *   Windows PowerShell has one warm-up start before its row (warmUpWindowsPowerShell), which stays 12 s so 5.1 writes that
 *   cache and prints how long a first start takes on a cold one.
 * - Git Bash (GIT_BASH_STEP_WRAPPER), where present: status 0 and 3.
 *
 * Each system's block is registered on that system only, so a run on one has no skipped row (scripts/ci/vitest-ran.mjs
 * counts one as not passed). Run on the Linux and macOS remote helper e2e legs (a step of its own after the tmux re-attach
 * rows, ci.yml, with its own report and its own row in the leg's summary), where the Linux legs install zsh, fish and ksh
 * first, and on the Windows unit parts (the full suite, sharded).
 *
 * MUTANTS (each turns the row named): the wrapper without postConnectStopGuard (the SIGINT row reads another status than 130 on
 * bash); the status not kept (`exit $aicc_status` as `exit 0`: the status rows); the command in argv (the variable rows); the
 * cmd.exe line under /k (the line never ends: its rows time out); the cmd file keeping the environment dump (the emptied-file
 * row, and the status); POWERSHELL_STEP_SCRIPT exiting 0 after a failed command (the failing cmdlet row); the environment
 * without PSModuleAnalysisCachePath, or with PowerShell 7's own folders in PSModulePath (step-start-env.test.ts alone: the row's time on the runner catches neither, as the
 * warm-up writes the cache and PowerShell 7's folders only make a start faster); a start
 * not passed through the row's timer (rowStarts), a row that does not judge its starts, or a warm-up that is timed or not named
 * (step-start-env.test.ts reads the row's source).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { MACHINE_STEP_WRAPPER, POST_CONNECT_ENV, SUDO_ENV, machineStepLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { STEP_START_MS, WARM_UP_COMMAND, rowStarts, stepStartEnv, warmUpLine } from '../../helpers/step-start-env'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')

/** The absolute path of a shell by name, or '' where this system has none. */
function shellPath(name: string): string {
  if (!POSIX) return ''
  if (name === 'sh') return '/bin/sh'
  const r = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 10_000 })
  const p = r.status === 0 ? r.stdout.trim() : ''
  return p.startsWith('/') ? p : ''
}
const SHELLS: Array<[string, string]> = ['sh', 'dash', 'bash', 'ksh', 'zsh'].map((n): [string, string] => [n, shellPath(n)]).filter(([, p]) => p !== '')

const SHA = 'a'.repeat(64)
const POSIX_RECORD: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/sh', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const PWSH = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')
const HAS_PWSH = WIN && fs.existsSync(PWSH)
const GIT_BASH = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
const HAS_GIT_BASH = WIN && process.arch === 'x64' && fs.existsSync(GIT_BASH)

let base = ''
beforeAll(() => {
  if (!POSIX && !WIN) return
  base = WIN ? fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-step-'))) : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-step-')))
  // Empty start-up files: an interactive zsh with none offers its new-user set-up, which reads a terminal.
  if (POSIX) for (const f of ['.zshrc', '.bashrc', '.kshrc', '.profile']) fs.writeFileSync(path.join(base, f), '')
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

interface Ended { code: number | null; signal: NodeJS.Signals | null; out: string }

/** Signals the process GROUP a step's shell leads (it was started detached, so its pid is its group's): bash's own `kill` (dash's takes no `--` after a signal name), never a bare pid of this process. */
function signalGroup(leader: number, signal: 'INT' | 'KILL'): void {
  spawnSync('/bin/bash', ['-c', `kill -${signal} -- "-$0"`, String(leader)], { stdio: 'ignore' })
}

/** The step as the helper's holder starts it (an interactive shell, `-c`), the home folder `base`, nothing of this process's environment but what the launch gives and HOME. `during`: called once the command printed `ready`, to signal it. */
function runSh(sh: string, command: string, during?: (pid: number) => void): Promise<Ended & { cwd: string }> {
  const m: RemoteMachineRecord = { ...POSIX_RECORD, home: base, shell: sh }
  const { spec } = machineStepLaunchSpec(m, command, 'sh', {}, 80, 24)
  expect(spec.argv).toEqual([sh, '-il', '-c', MACHINE_STEP_WRAPPER, sh])
  return new Promise((resolve, reject) => {
    // `-il` as the launch has it would read /etc/profile and the runner's own login files; `-i` reads the empty rc files above.
    const child = spawn(spec.argv[0], ['-i', ...spec.argv.slice(2)], { cwd: spec.cwd, env: { ...spec.env, HOME: base, PATH: '/usr/bin:/bin', ZDOTDIR: base, ENV: path.join(base, '.kshrc') }, stdio: ['ignore', 'pipe', 'pipe'], detached: during !== undefined })
    let out = ''
    let signalled = false
    const timer = setTimeout(() => { if (during) signalGroup(child.pid!, 'KILL'); else child.kill('SIGKILL'); reject(new Error(`the step did not end: ${out}`)) }, 60_000)
    const take = (b: Buffer): void => {
      out += b.toString('utf8')
      if (during && !signalled && out.includes('ready')) { signalled = true; during(child.pid!) }
    }
    child.stdout.on('data', take)
    child.stderr.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, out, cwd: spec.cwd }) })
  })
}

if (POSIX) describe('the machine step on the real sh family (CPC39: MACHINE_STEP_WRAPPER)', () => {
  it('has a shell to run it in', () => {
    expect(SHELLS.map(([n]) => n)).toContain('sh')
  })

  for (const [name, sh] of SHELLS) {
    it(`${name}: the command's status passes through: 0 for a command that succeeds, 3 for one that fails with 3, 1 for false`, async () => {
      expect((await runSh(sh, 'true')).code).toBe(0)
      expect((await runSh(sh, '(exit 3)')).code).toBe(3)
      expect((await runSh(sh, 'false')).code).toBe(1)
      // The last command's status is the step's, as the usual path's typed line left it.
      expect((await runSh(sh, 'false; true')).code).toBe(0)
      expect((await runSh(sh, 'cd /srv/no-such-folder-aicc')).code).not.toBe(0)
    }, 120_000)

    it(`${name}: exit 7 in the command ends the step with 7, and what the command printed is shown`, async () => {
      const r = await runSh(sh, 'echo seven; exit 7')
      expect(r.code, r.out).toBe(7)
      expect(r.out).toContain('seven')
    }, 60_000)

    it(`${name}: a SIGINT to the command's process group (Ctrl-C) ends the step with 130`, async () => {
      const r = await runSh(sh, 'echo ready; sleep 30; echo not-reached', (pid) => signalGroup(pid, 'INT'))
      expect(r.out).not.toContain('not-reached')
      expect(r.code, `${r.out} (signal ${r.signal})`).toBe(130)
    }, 90_000)

    it(`${name}: AICC_POST_CONNECT and every AICC_SUDO_ name are unset inside the command, it sees no positional parameters, and its folder is the home folder`, async () => {
      const names = Object.values(SUDO_ENV)
      const show = `printf 'PC=%s;' "\${${POST_CONNECT_ENV}-unset}"; ${names.map((n) => `printf '${n}=%s;' "\${${n}-unset}"`).join('; ')}; printf 'ARGS=%s;CWD=%s;SUDO_ASKPASS=%s' "$#" "$(pwd)" "\${SUDO_ASKPASS-unset}"`
      const r = await runSh(sh, show)
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain('PC=unset;')
      for (const n of names) expect(r.out, n).toContain(`${n}=unset;`)
      expect(r.out).toContain(`ARGS=0;CWD=${base};SUDO_ASKPASS=unset`)
    }, 60_000)

    it(`${name}: a command with quotes, a dollar sign and several lines runs as typed`, async () => {
      const r = await runSh(sh, "x=\"a b\"\necho \"[$x]\" 'c d' $((1+2))\n(exit 5)")
      expect(r.code, r.out).toBe(5)
      expect(r.out).toContain('[a b] c d 3')
    }, 60_000)
  }
})

/** The few variables a Windows logon has that the shells need, then the launch's own (tests/helpers/step-start-env.ts). */
const envOf = (own: Record<string, string>): Record<string, string> => stepStartEnv(process.env, own, SYSTEM_ROOT, path.dirname(process.execPath))

if (WIN) describe('the machine step on the real Windows shells (CPC39)', () => {
  const windowsRecord = (outer: 'cmd' | 'powershell' | 'pwsh' | 'git-bash'): RemoteMachineRecord => ({
    ...POSIX_RECORD, host: 'win.lan', user: 'ops', os: 'Windows', arch: 'AMD64', home: base, logind: undefined,
    shell: POWERSHELL, shellIsSh: false, claudePath: process.execPath, path: '', lang: null,
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
    flavour: 'windows', outerShell: outer, systemRoot: SYSTEM_ROOT, jobReading: 'left', ...(outer === 'pwsh' ? { outerShellPath: PWSH } : {}), ...(outer === 'git-bash' ? { outerShellPath: GIT_BASH } : {}),
  })
  /** The step as the holder starts it: its exact line when it has one (cmd.exe's), else its argument list. */
  const start = (outer: 'cmd' | 'powershell' | 'pwsh' | 'git-bash', command: string, folder?: string) => {
    const { spec, files } = machineStepLaunchSpec(windowsRecord(outer), command, outer, {}, 80, 24, folder)
    for (const f of files) fs.writeFileSync(path.join(folder!, f.name), f.content)
    const options = { cwd: spec.cwd, env: envOf(spec.env), input: '', encoding: 'utf8' as const, timeout: 90_000, windowsHide: true }
    if (spec.line !== undefined) {
      const program = `"${spec.argv[0]}" `
      expect(spec.line.startsWith(program)).toBe(true)
      return { spec, r: spawnSync(spec.argv[0], [spec.line.slice(program.length)], { ...options, argv0: program.trimEnd(), windowsVerbatimArguments: true }) }
    }
    return { spec, r: spawnSync(spec.argv[0], spec.argv.slice(1), options) }
  }

  describe('cmd.exe', () => {
    it('the one-line form: status 0 for a command that succeeds, 3 for exit /b 3, 1 for one that fails; the command is on no line', () => {
      expect(start('cmd', 'echo ok').r.status).toBe(0)
      expect(start('cmd', 'exit /b 3').r.status).toBe(3)
      const failed = start('cmd', `cd /d "${path.join(base, 'no such folder')}"`)
      expect(failed.r.status).toBe(1)
      expect(failed.spec.line).not.toContain('no such folder')
    }, 120_000)

    it('the file form (a command that holds %): set X=1% then exit /b 3 ends with 3; the command file is emptied; a command that succeeds ends with 0', () => {
      const dir = fs.mkdtempSync(path.join(base, 'step-'))
      const r = start('cmd', 'set X=1%\r\nexit /b 3', dir).r
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(3)
      expect(fs.statSync(path.join(dir, 'post-connect.txt')).size).toBe(0)
      const ok = fs.mkdtempSync(path.join(base, 'step-'))
      const done = start('cmd', 'set X=100%\r\necho %X%', ok).r
      expect(done.status, `${done.stdout}${done.stderr}`).toBe(0)
      expect(done.stdout).toContain('100%')
      expect(fs.statSync(path.join(ok, 'post-connect.txt')).size).toBe(0)
      // No environment or folder file is written for a step.
      expect(fs.readdirSync(ok)).toEqual(['post-connect.txt'])
    }, 120_000)

    it('the file form with a letter outside ASCII runs under code page 65001 and ends with the command\'s status', () => {
      const dir = fs.mkdtempSync(path.join(base, 'step-'))
      const r = start('cmd', 'set AICC_U=Zo\u00eb%AICC_V%\r\nexit /b 4', dir).r
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(4)
      expect(fs.statSync(path.join(dir, 'post-connect.txt')).size).toBe(0)
    }, 120_000)
  })

  for (const [outer, present] of [['powershell', true], ['pwsh', HAS_PWSH]] as const) {
    if (!present) continue
    describe(outer === 'powershell' ? 'Windows PowerShell' : 'PowerShell 7', () => {
      // WARM-UP (WINPS40): Windows PowerShell saves its module analysis cache about 10 s after it changes and a step ends before, so one
      // start stays 12 s, as a machine where PowerShell has run does. Not timed against the limit of a start: it prints how long a first
      // start takes on a cold cache here (its time without the 12 s). The row's own starts, after it, are each timed.
      if (outer === 'powershell') beforeAll(function warmUpWindowsPowerShell() {
        const from = performance.now()
        const warm = start(outer, WARM_UP_COMMAND).r
        const took = performance.now() - from
        console.log(warmUpLine(took))
        if (warm.status !== 0) throw new Error(`the Windows PowerShell warm-up start ended with ${String(warm.status)} (${String(warm.error ?? '')}${warm.stdout}${warm.stderr}) after ${Math.round(took)} ms`)
      }, 180_000)

      it('a clean command ends with 0, a failing cmdlet with 1, a thrown error with 1, exit 4 with 4; the command is no argument; the median start takes under 10 s', () => {
        // Each start is timed, and the four are judged together: a Windows PowerShell with no module analysis cache analyses the machine's module
        // folders at its first cmdlet, 17 to 35 s at EVERY start, which their median shows; one start that stalls on a busy runner does not.
        const starts = rowStarts(STEP_START_MS)
        const quick = (what: string, command: string) => starts.start(`${outer}: ${what}`, () => start(outer, command))
        expect(quick('a clean command', 'Get-Date | Out-Null').r.status).toBe(0)
        const failing = quick('a failing cmdlet', `Get-Item -LiteralPath '${path.join(base, 'no such file')}'`)
        expect(failing.r.status, `${failing.r.stdout}${failing.r.stderr}`).toBe(1)
        expect(JSON.stringify(failing.spec.argv)).not.toContain('no such file')
        expect(quick('a thrown error', "throw 'x'").r.status).toBe(1)
        expect(quick('exit 4', 'exit 4').r.status).toBe(4)
        starts.judge()
      }, 180_000)
    })
  }

  if (HAS_GIT_BASH) describe('Git Bash', () => {
    it('status 0 for a command that succeeds, 3 for exit 3, and nothing is left in the environment', () => {
      expect(start('git-bash', 'true').r.status).toBe(0)
      expect(start('git-bash', '(exit 3)').r.status).toBe(3)
      const shown = start('git-bash', 'echo "PC=${AICC_POST_CONNECT-unset} W=${AICC_POST_CONNECT_WRAPPER-unset}"')
      expect(shown.r.status).toBe(0)
      expect(shown.r.stdout).toContain('PC=unset W=unset')
    }, 120_000)
  })
})
