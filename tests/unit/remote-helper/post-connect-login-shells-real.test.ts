// HOST QUARANTINE: starts real processes (fish, tcsh, Debian's csh and /bin/sh where present, as a machine's login shell; a stub program and a stub login shell) in temporary folders, on a pseudo-terminal (python3) where a Ctrl-C is sent. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): a post-connect command on a login shell outside the sh family, run by the REAL shells of the CI
 * runners, started as the helper's holder starts a launch (the argv, the environment and the folder the launch specs give, in a
 * temporary home with empty start-up files; session.ts remoteLaunchSpec, remotePlainLaunchSpec, machineStepLaunchSpec). The shells
 * are the ones a runner has: fish (the Linux legs install it), tcsh and csh. csh is named for what runs: the Linux legs install both tcsh
 * and Debian's `csh` package (the Berkeley csh, `bsd-csh`), and with both installed `/bin/csh` is the Berkeley csh, so a Linux leg has a
 * tcsh row and a `bsd-csh` row (a symlink named `csh` makes the Berkeley csh a login shell of the csh kind) and no row named csh. Only
 * a Mac has a csh row: its /bin/csh and /bin/tcsh are the Mac's own.
 * Each kind's block is registered where its shell is, so a run has no skipped row (scripts/ci/vitest-ran.mjs counts one as not
 * passed); the other kind's block runs everywhere with a stub login shell, a script that prints what it was started with.
 *
 * For fish and csh (a CLI tab: the stub program prints its folder, the command's export, the hand-over variables and its arguments):
 * - the command's own syntax runs (its quotes, its dollar sign, several lines), its exit status 0 starts the CLI in the session's
 *   folder whatever folder the command left (`cd /`), with the variable the command exported, the stand-in's folder first on PATH,
 *   the arguments whole (a quote, an empty one, a newline, a dollar, a backslash) and none of the launch's own variables;
 * - a command that fails (status 1) starts no CLI, says why in one line and starts the login shell; `exit 7` in the command ends the
 *   launch with 7 and starts nothing; a Ctrl-C at a pseudo-terminal (pty-driver.ts: the launch runs on one, as a tab does)
 *   runs nothing after it and starts no CLI, and a builtin of the shell failing at the end of the command is the command's status 1;
 * - what each shell does then was measured on the runners (run 49935139599) and is asserted as measured, in BEHAVES below: the tail
 *   answers (the line, the login shell) on fish (a stop guard on the signal: the line says the command was stopped), on tcsh and on
 *   a Mac's csh (the line says it failed, exit status 1); Debian's csh (the Berkeley csh) ends the whole `-c` text on either, so its
 *   launch ends with the shell's own message and nothing after it, a limit its known issue names.
 * - AICC_POST_CONNECT is gone from the environment the command runs in.
 * For a Terminal only tab: the login shell starts again after the command, in the folder the command left, with what it exported,
 * and `-i` (the stub stands in for the second start, whose first start is the real shell).
 * For the container step: the command's exit status ends the step (0, 1, 3, `exit 7`), the command's variable is gone, the folder is
 * the home folder, and a Ctrl-C at a pseudo-terminal ends it with a status that is never 0.
 * The other kind (a login shell the machine's sh runs the command for): the sh family's wrappers with the stub started again by `-l`.
 *
 * MUTANTS (each turns the row named): the command's variable left in the environment (the variable row); the status not handed to
 * the tail (the failed-command rows); the hand-over's quoting dropped (the arguments row); the tail run without `cd` into the
 * session's folder (the folder row); the step ending with 0 (the status rows); `-i` swapped for `-l` in the tail (the Terminal only row).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PYTHON, programPath, runOnPty } from './pty-driver'
import {
  POST_CONNECT_ENV, POST_CONNECT_HAND_ENV, POST_CONNECT_TAIL_ENV, machineStepLaunchSpec, remoteLaunchSpec, remotePlainLaunchSpec, shWords,
} from '../../../src/main/remote-helper/session'
import type { LaunchSpec } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')

/** The absolute path of a shell by name, or '' where this system has none. */
const shellPath = (name: string): string => (POSIX ? programPath(name) : '')

/** What each login shell kind is written in: the command lines its tests run, in its own syntax. */
interface Syntax {
  /** The kind the app names it (route.ts postConnectShell). */
  kind: 'fish' | 'csh'
  /** `cd /` and an export of the mark. */
  leave: string
  /** Prints whether the command's variable is in its environment. */
  envLine: string
  /** Several lines, quotes and a dollar sign, ending with an export of the mark `a b`. */
  multi: string
  /** A loop over two words, a comment line, and an export of the mark `block-done`. */
  block: string
  /** Commands whose LAST step is a builtin of the shell failing (a cd to a missing folder, an undefined variable): each ends the command with status 1. */
  failing: readonly string[]
}
const FISH_SYNTAX: Syntax = {
  kind: 'fish',
  leave: 'cd /\nset -gx AICC_E2E_MARK from-command',
  envLine: 'env',
  multi: 'set -l x "a b"\necho "[$x]" \'c d\'\n\nset -gx AICC_E2E_MARK "$x"',
  block: 'for i in a b\n  echo "i=$i"\nend\n# a comment\nset -gx AICC_E2E_MARK block-done',
  failing: ['echo before\ncd /aicc-no-such-folder'],
}
const CSH_SYNTAX: Syntax = {
  kind: 'csh',
  leave: 'cd /\nsetenv AICC_E2E_MARK from-command',
  envLine: 'env',
  multi: 'set x = "a b"\necho "[$x]" \'c d\'\n\nsetenv AICC_E2E_MARK "$x"',
  block: 'foreach i (a b)\n  echo "i=$i"\nend\n# a comment\nsetenv AICC_E2E_MARK block-done',
  failing: ['echo before\ncd /aicc-no-such-folder', 'echo before\necho $aicc_no_such_variable'],
}

const SHA = 'a'.repeat(64)
let base = ''
let work = ''
let program = ''
let stub = ''
const record = (shell: string): RemoteMachineRecord => ({
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: base, shell, shellIsSh: false, claudePath: program,
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
})

beforeAll(() => {
  if (!POSIX) return
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-login-')))
  work = path.join(base, 'work')
  fs.mkdirSync(work)
  fs.mkdirSync(path.join(base, 'stand-in', 'bin'), { recursive: true })
  // Empty start-up files for each shell: no runner file is read, and an interactive tcsh or fish has none to wait for.
  for (const f of ['.tcshrc', '.cshrc', '.login', '.profile']) fs.writeFileSync(path.join(base, f), '')
  fs.mkdirSync(path.join(base, '.config', 'fish'), { recursive: true })
  fs.writeFileSync(path.join(base, '.config', 'fish', 'config.fish'), '')
  // Debian's Berkeley csh as a login shell of the csh kind: a symlink named csh (a login shell's kind is read from its file's own name).
  const bsd = shellPath('bsd-csh')
  if (bsd !== '') { fs.mkdirSync(path.join(base, 'bsd')); fs.symlinkSync(bsd, path.join(base, 'bsd', 'csh')) }
  // The stub CLI: prints where it is, what the command exported, what it was given and each argument in <>.
  program = path.join(base, 'cli.sh')
  fs.writeFileSync(program, '#!/bin/sh\nprintf \'CLI:%s:%s:%s:%s:%s:%s\\n\' "$(pwd)" "${AICC_E2E_MARK-unset}" "${AICC_POST_CONNECT-unset}" "${AICC_POST_CONNECT_TAIL-unset}${AICC_POST_CONNECT_HAND-unset}" "${aicc_status-unset}${aicc_hand-unset}${aicc_exec-unset}" "${PATH%%:*}"\nprintf \'ARGS:\'; printf \'<%s>\' "$@"; echo\n', { mode: 0o755 })
  // The stub login shell of the other kind: prints how it was started.
  stub = path.join(base, 'nu')
  fs.writeFileSync(stub, '#!/bin/sh\nprintf \'NU:%s:%s:%s\\n\' "$*" "$(pwd)" "${AICC_E2E_MARK-unset}"\n', { mode: 0o755 })
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

interface Ended { code: number | null; signal: NodeJS.Signals | null; out: string }

/** The launch as the helper's holder starts it: its argv, its folder, its environment (HOME and the empty start-up files above beside it, nothing else of this process's), on pipes. */
function run(spec: LaunchSpec): Promise<Ended> {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.argv[0], spec.argv.slice(1), {
      cwd: spec.cwd,
      env: { ...spec.env, HOME: base, XDG_CONFIG_HOME: path.join(base, '.config'), XDG_DATA_HOME: path.join(base, '.local', 'share'), PATH: '/usr/bin:/bin' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`the launch did not end: ${out}`)) }, 60_000)
    child.stdout.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.stderr.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, out }) })
  })
}

const AWKWARD = ['--resume', 'a b', 'it\'s', '', 'say "hi"', '$HOME *', 'back\\slash', 'new\nline', '\'', 'trail\'']
const cliOf = (standIn = false) => ({ program, args: AWKWARD, env: {}, ...(standIn ? { pictures: 'programs' as const } : {}) })
const TERMINAL = {}

/** A CLI tab's launch: the session's folder `work`, the stand-in's folder under `stand-in` (the launch gives its bin/). */
function cliSpec(m: RemoteMachineRecord, command: string): LaunchSpec {
  return remoteLaunchSpec(m, cliOf(true), TERMINAL, work, 100, 30, path.join(base, 'stand-in'), { command, name: 'Claude Code' })
}

/** The launch with the login shell its tail starts AGAIN swapped for the stub (the first start stays the real shell), so a row sees how that second start was made. */
function withStubLogin(spec: LaunchSpec, shell: string): LaunchSpec {
  const hand = spec.env[POST_CONNECT_HAND_ENV]
  const head = shWords([shell])
  expect(hand.startsWith(head), hand).toBe(true)
  return { ...spec, env: { ...spec.env, [POST_CONNECT_HAND_ENV]: shWords([stub]) + hand.slice(head.length) } }
}

/** A launch on a pseudo-terminal: its argv, folder and environment as `run` gives them. */
const onPty = (spec: LaunchSpec, steps: Parameters<typeof runOnPty>[1]) => runOnPty({ argv: spec.argv, cwd: spec.cwd, env: { ...spec.env, HOME: base, XDG_CONFIG_HOME: path.join(base, '.config'), XDG_DATA_HOME: path.join(base, '.local', 'share'), PATH: '/usr/bin:/bin' } }, steps)

/**
 * What each shell does with a Ctrl-C at a pseudo-terminal, and with a builtin of its own failing at the end of the command, as the
 * runners measured it (run 49935139599, Linux x64 and arm64, macOS):
 * - 'stopped': the tail answers, and its line says the command was stopped (fish: the stop guard on the signal);
 * - 'failed': the tail answers, and its line says the command failed (exit status 1) (tcsh and a Mac's csh);
 * - 'ends': the shell ends its whole `-c` text with status 1 (Debian's csh, the Berkeley csh): its own message, then nothing: no line, no shell.
 */
const BEHAVES: Record<string, { ctrlC: 'stopped' | 'failed' | 'ends'; builtin: 'failed' | 'ends' }> = {
  fish: { ctrlC: 'stopped', builtin: 'failed' },
  tcsh: { ctrlC: 'failed', builtin: 'failed' },
  csh: { ctrlC: 'failed', builtin: 'failed' },
  'bsd-csh': { ctrlC: 'ends', builtin: 'ends' },
}
const realPath = (p: string): string => (p === '' ? '' : fs.realpathSync(p))
const CTRL_C = [{ needle: 'ready', send: '\x03', after: 1 }] as const

// bsd-csh: Debian's `csh` package (/bin/bsd-csh, the Berkeley csh), run through a symlink named csh. With tcsh installed beside it, a Linux
// runner's /bin/csh is an alternative that answers as one of the two (the Berkeley csh, once the package is there); a `csh` that is
// the same file as tcsh's or bsd-csh's is that row already, so the `csh` rows are registered only where csh is a file of its own (a Mac's).
for (const [name, syntax] of [['fish', FISH_SYNTAX], ['tcsh', CSH_SYNTAX], ['csh', CSH_SYNTAX], ['bsd-csh', CSH_SYNTAX]] as const) {
  const found = shellPath(name)
  if (!POSIX || found === '') continue
  if (name === 'csh' && [realPath(shellPath('tcsh')), realPath(shellPath('bsd-csh'))].includes(realPath(found))) continue
  const behaves = BEHAVES[name]
  const shell = (): string => (name === 'bsd-csh' ? path.join(base, 'bsd', 'csh') : found)
  describe(`a post-connect command on ${name} (${found}, which is ${path.basename(fs.realpathSync(found))}) as a login shell (LEG39 PR 2)`, () => {
    const machine = (): RemoteMachineRecord => record(shell())

    it('a CLI tab: the command runs in its syntax, and the CLI starts in the session\'s folder with what the command exported, the stand-in first on PATH and every argument whole', async () => {
      const r = await run(cliSpec(machine(), syntax.leave))
      expect(r.code, r.out).toBe(0)
      // The CLI's own line: its folder is the session's, not the `/` the command left; the mark is the command's; the command's variable and the launch's own are gone; PATH's first entry is the stand-in's.
      expect(r.out).toContain(`CLI:${work}:from-command:unset:unsetunset:unsetunsetunset:${path.join(base, 'stand-in', 'bin')}\n`)
      expect(r.out).toContain(`ARGS:${AWKWARD.map((a) => `<${a}>`).join('')}\n`)
    }, 90_000)

    it('a command with quotes, a dollar sign, a blank line and several lines runs as typed in its shell', async () => {
      const r = await run(cliSpec(machine(), syntax.multi))
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain('[a b] c d')
      expect(r.out).toContain(`CLI:${work}:a b:unset:`)
    }, 90_000)

    it('a loop and a comment line run as typed: each line is a command of its own and a comment ends with its line', async () => {
      const r = await run(cliSpec(machine(), syntax.block))
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain('i=a')
      expect(r.out).toContain('i=b')
      expect(r.out).toContain(`CLI:${work}:block-done:`)
    }, 90_000)

    it('the command\'s variable is gone from the environment the command runs in', async () => {
      const r = await run(cliSpec(machine(), syntax.envLine))
      expect(r.code, r.out).toBe(0)
      expect(r.out).not.toMatch(new RegExp(`^${POST_CONNECT_ENV}=`, 'm'))
      expect(r.out).toContain('CLI:')
    }, 90_000)

    it('a command that fails starts no CLI, says why and starts the login shell; `exit 7` ends the launch with 7 and starts nothing', async () => {
      const failed = await run(cliSpec(machine(), 'false'))
      expect(failed.out).toContain('The post-connect command failed (exit status 1)')
      expect(failed.out).toContain('so Claude Code was not started')
      expect(failed.out).not.toContain('CLI:')
      const left = await run(cliSpec(machine(), 'echo seven\nexit 7'))
      expect(left.code, left.out).toBe(7)
      expect(left.out).toContain('seven')
      expect(left.out).not.toContain('CLI:')
    }, 120_000)

    it('a builtin of the shell that fails at the end of the command (a cd to a missing folder, an undefined variable) is the command\'s status 1: the line, no CLI, the login shell started again with -i; on a shell that ends its whole -c text, its own message and nothing after it', async () => {
      for (const command of syntax.failing) {
        const r = await run(withStubLogin(cliSpec(machine(), command), shell()))
        expect(r.out, command).toContain('before')
        expect(r.out, command).not.toContain('CLI:')
        if (behaves.builtin === 'failed') {
          expect(r.out, command).toContain('The post-connect command failed (exit status 1)')
          expect(r.out, command).toContain('so Claude Code was not started')
          expect(r.out, command).toContain('NU:-i:')
        } else {
          // The shell's own message, and nothing after it: no line, no login shell, and the launch's own status is 1.
          expect(r.out, command).not.toContain('was not started')
          expect(r.out, command).not.toContain('NU:')
          expect(r.code, `${command}: ${r.out}`).toBe(1)
        }
      }
    }, 120_000)

    if (PYTHON !== '') it('Ctrl-C at a terminal while the command runs, with the command a job of its own: nothing after it runs and no CLI starts; the CLI tab and the container step answer as measured', async () => {
      const stop = 'sh -c \'echo ready; sleep 30\'\necho not-reached'
      const cli = await onPty(withStubLogin(cliSpec(machine(), stop), shell()), CTRL_C)
      expect(cli.timedOut, cli.out).toBe(false)
      expect(cli.out).toContain('ready')
      expect(cli.out, cli.out).not.toContain('not-reached')
      expect(cli.out, cli.out).not.toContain('CLI:')
      if (behaves.ctrlC === 'ends') {
        expect(cli.code, cli.out).not.toBe(0)
        expect(cli.out, cli.out).not.toContain('was not started')
        expect(cli.out, cli.out).not.toContain('NU:')
      } else {
        expect(cli.code, cli.out).toBe(0)
        expect(cli.out, cli.out).toContain(behaves.ctrlC === 'stopped' ? 'The post-connect command was stopped, so Claude Code was not started' : 'The post-connect command failed (exit status 1), so Claude Code was not started')
        expect(cli.out, cli.out).toContain('NU:-i:')
      }
      // The container step: whatever the shell does, the step never ends with 0 (the container is not entered).
      const step = await onPty(machineStepLaunchSpec(machine(), stop, syntax.kind, TERMINAL, 100, 30).spec, CTRL_C)
      expect(step.timedOut, step.out).toBe(false)
      expect(step.out, step.out).not.toContain('not-reached')
      expect(step.code === 0 && step.signal === null, `${step.out} (code ${step.code}, signal ${step.signal})`).toBe(false)
    }, 150_000)

    it('a Terminal only tab: the login shell starts again, with `-i`, in the folder the command left and with what it exported', async () => {
      const spec = remotePlainLaunchSpec(machine(), { partner: false, postCommand: syntax.leave }, TERMINAL, work, 100, 30)
      // The second start is the stub (the real shell started the first and ran the command); its path is the hand-over's one word.
      const second = { ...spec, env: { ...spec.env, [POST_CONNECT_HAND_ENV]: shWords([stub]) } }
      expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(shWords([shell()]))
      const r = await run(second)
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain('NU:-i:/:from-command\n')
      // The command ran in the session's folder (the plain tab's folder), as a Terminal only tab's does.
      const where = await run({ ...second, env: { ...second.env, [POST_CONNECT_ENV]: 'pwd' } })
      expect(where.out).toContain(work)
    }, 90_000)

    it('the container step: the command\'s status ends it (0, 1, 3, `exit 7`), its variable is gone, its folder is the home folder', async () => {
      const step = (command: string): LaunchSpec => machineStepLaunchSpec(machine(), command, syntax.kind, TERMINAL, 100, 30).spec
      expect((await run(step('true'))).code).toBe(0)
      expect((await run(step('false'))).code).toBe(1)
      expect((await run(step('sh -c "exit 3"'))).code).toBe(3)
      // A builtin of the shell failing is the step's status 1 too, so the container is not entered. On Debian's csh the whole text
      // unwinds by another path than `false` takes: this row shows the status that path leaves.
      const missing = await run(step('cd /aicc-no-such-folder'))
      expect(missing.code, missing.out).toBe(1)
      const seven = await run(step('echo seven\nexit 7'))
      expect(seven.code, seven.out).toBe(7)
      expect(seven.out).toContain('seven')
      // The last command's status is the step's.
      expect((await run(step('false\ntrue'))).code).toBe(0)
      const shown = await run(step('env\npwd'))
      expect(shown.code, shown.out).toBe(0)
      expect(shown.out).not.toMatch(new RegExp(`^${POST_CONNECT_ENV}=`, 'm'))
      expect(shown.out).toContain(base)
    }, 180_000)
  })
}

if (POSIX) describe('a post-connect command on a login shell of the other kind: the machine\'s sh runs it (LEG39 PR 2)', () => {
  const machine = (): RemoteMachineRecord => record(stub)

  it('a CLI tab: the command runs in sh, the CLI starts in the session\'s folder with what it exported and its arguments whole', async () => {
    const r = await run(cliSpec(machine(), 'cd /\nAICC_E2E_MARK=from-command; export AICC_E2E_MARK'))
    expect(r.code, r.out).toBe(0)
    expect(r.out).toContain(`CLI:${work}:from-command:unset:`)
    expect(r.out).toContain(`ARGS:${AWKWARD.map((a) => `<${a}>`).join('')}\n`)
  }, 90_000)

  it('a command that fails starts no CLI, says why and starts the login shell again with `-l`, the flag a plain tab starts it with', async () => {
    const r = await run(cliSpec(machine(), 'false'))
    expect(r.out).toContain('The post-connect command failed (exit status 1)')
    expect(r.out).toContain('NU:-l:')
    expect(r.out).not.toContain('CLI:')
  }, 90_000)

  it('a Terminal only tab: the login shell starts again with `-l`, in the folder the command left, with what it exported', async () => {
    const r = await run(remotePlainLaunchSpec(machine(), { partner: false, postCommand: 'cd /\nAICC_E2E_MARK=from-command; export AICC_E2E_MARK' }, TERMINAL, work, 100, 30))
    expect(r.code, r.out).toBe(0)
    expect(r.out).toContain('NU:-l:/:from-command\n')
  }, 90_000)

  it('the container step: the status of the command ends it', async () => {
    const step = (command: string): LaunchSpec => machineStepLaunchSpec(machine(), command, 'other', TERMINAL, 100, 30).spec
    expect((await run(step('true'))).code).toBe(0)
    expect((await run(step('(exit 3)'))).code).toBe(3)
    expect((await run(step('echo seven; exit 7'))).code).toBe(7)
  }, 120_000)

  it('has a hand-over variable only for fish and csh: none here', () => {
    const spec = cliSpec(machine(), 'true')
    expect(spec.env).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
  })
})

// Always registered, so a system with no /bin/sh (a Windows unit part runs the whole suite) has a row that passes, not a file with no test.
describe('where these rows run (LEG39 PR 2)', () => {
  it('on a system with a /bin/sh only: the rows above are registered there, each shell\'s where the shell is', () => {
    expect(POSIX).toBe(process.platform !== 'win32' && fs.existsSync('/bin/sh'))
  })
})
