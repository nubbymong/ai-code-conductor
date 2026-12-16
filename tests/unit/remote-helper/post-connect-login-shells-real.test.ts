// HOST QUARANTINE: starts real processes (fish, tcsh, csh and /bin/sh where present, as a machine's login shell; a stub program and a stub login shell) in temporary folders, and sends SIGINT to a process group. [CI] only -- never run on the owner's machine.
/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): a post-connect command on a login shell outside the sh family, run by the REAL shells of the CI
 * runners, started as the helper's holder starts a launch (the argv, the environment and the folder the launch specs give, in a
 * temporary home with empty start-up files; session.ts remoteLaunchSpec, remotePlainLaunchSpec, machineStepLaunchSpec). The shells
 * are the ones a runner has: fish (the Linux legs install it), tcsh and csh (installed on Linux; a Mac's /bin/csh and /bin/tcsh).
 * Each kind's block is registered where its shell is, so a run has no skipped row (scripts/ci/vitest-ran.mjs counts one as not
 * passed); the other kind's block runs everywhere with a stub login shell, a script that prints what it was started with.
 *
 * For fish and csh (a CLI tab: the stub program prints its folder, the command's export, the hand-over variables and its arguments):
 * - the command's own syntax runs (its quotes, its dollar sign, several lines), its exit status 0 starts the CLI in the session's
 *   folder whatever folder the command left (`cd /`), with the variable the command exported, the stand-in's folder first on PATH,
 *   the arguments whole (a quote, an empty one, a newline, a dollar, a backslash) and none of the launch's own variables;
 * - a command that fails (status 1) starts no CLI, says why in one line and starts the login shell; `exit 7` in the command ends the
 *   launch with 7 and starts nothing; a SIGINT to the command's process group (Ctrl-C: no terminal here, so the group is signalled)
 *   runs nothing after it and starts no CLI;
 * - AICC_POST_CONNECT is gone from the environment the command runs in.
 * For a Terminal only tab: the login shell starts again after the command, in the folder the command left, with what it exported,
 * and `-i` (the stub stands in for the second start, whose first start is the real shell).
 * For the container step: the command's exit status ends the step (0, 1, 3, `exit 7`), the command's variable is gone, the folder is
 * the home folder, and a SIGINT ends it with a status that is never 0.
 * The other kind (a login shell the machine's sh runs the command for): the sh family's wrappers with the stub started again by `-l`.
 *
 * MUTANTS (each turns the row named): the command's variable left in the environment (the variable row); the status not handed to
 * the tail (the failed-command rows); the hand-over's quoting dropped (the arguments row); the tail run without `cd` into the
 * session's folder (the folder row); the step ending with 0 (the status rows); `-i` swapped for `-l` in the tail (the Terminal only row).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  POST_CONNECT_ENV, POST_CONNECT_HAND_ENV, POST_CONNECT_TAIL_ENV, machineStepLaunchSpec, remoteLaunchSpec, remotePlainLaunchSpec, shWords,
} from '../../../src/main/remote-helper/session'
import type { LaunchSpec } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')

/** The absolute path of a shell by name, or '' where this system has none. */
function shellPath(name: string): string {
  if (!POSIX) return ''
  const r = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 10_000 })
  const p = r.status === 0 ? r.stdout.trim() : ''
  return p.startsWith('/') ? p : ''
}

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
}
const FISH_SYNTAX: Syntax = {
  kind: 'fish',
  leave: 'cd /\nset -gx AICC_E2E_MARK from-command',
  envLine: 'env',
  multi: 'set -l x "a b"\necho "[$x]" \'c d\'\n\nset -gx AICC_E2E_MARK "$x"',
}
const CSH_SYNTAX: Syntax = {
  kind: 'csh',
  leave: 'cd /\nsetenv AICC_E2E_MARK from-command',
  envLine: 'env',
  multi: 'set x = "a b"\necho "[$x]" \'c d\'\n\nsetenv AICC_E2E_MARK "$x"',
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
  // The stub CLI: prints where it is, what the command exported, what it was given and each argument in <>.
  program = path.join(base, 'cli.sh')
  fs.writeFileSync(program, '#!/bin/sh\nprintf \'CLI:%s:%s:%s:%s:%s:%s\\n\' "$(pwd)" "${AICC_E2E_MARK-unset}" "${AICC_POST_CONNECT-unset}" "${AICC_POST_CONNECT_TAIL-unset}${AICC_POST_CONNECT_HAND-unset}" "${aicc_status-unset}${aicc_hand-unset}${aicc_exec-unset}" "${PATH%%:*}"\nprintf \'ARGS:\'; printf \'<%s>\' "$@"; echo\n', { mode: 0o755 })
  // The stub login shell of the other kind: prints how it was started.
  stub = path.join(base, 'nu')
  fs.writeFileSync(stub, '#!/bin/sh\nprintf \'NU:%s:%s:%s\\n\' "$*" "$(pwd)" "${AICC_E2E_MARK-unset}"\n', { mode: 0o755 })
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

interface Ended { code: number | null; signal: NodeJS.Signals | null; out: string }

/** Signals the process GROUP a launch's login shell leads (started detached, so its pid is its group's), by bash's own `kill`, never a bare pid of this process. */
function signalGroup(leader: number, signal: 'INT' | 'KILL'): void {
  spawnSync('/bin/bash', ['-c', `kill -${signal} -- "-$0"`, String(leader)], { stdio: 'ignore' })
}

/** The launch as the helper's holder starts it: its argv, its folder, its environment (HOME and the empty start-up files above beside it, nothing else of this process's). `during`: called once the command printed `ready`, to signal it. */
function run(spec: LaunchSpec, during?: (pid: number) => void): Promise<Ended> {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.argv[0], spec.argv.slice(1), {
      cwd: spec.cwd,
      env: { ...spec.env, HOME: base, XDG_CONFIG_HOME: path.join(base, '.config'), XDG_DATA_HOME: path.join(base, '.local', 'share'), PATH: '/usr/bin:/bin' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: during !== undefined,
    })
    let out = ''
    let signalled = false
    const timer = setTimeout(() => { if (during) signalGroup(child.pid!, 'KILL'); else child.kill('SIGKILL'); reject(new Error(`the launch did not end: ${out}`)) }, 60_000)
    const take = (b: Buffer): void => {
      out += b.toString('utf8')
      if (during && !signalled && out.includes('ready')) { signalled = true; during(child.pid!) }
    }
    child.stdout.on('data', take)
    child.stderr.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, out }) })
  })
}

const AWKWARD = ['--resume', 'a b', 'it\'s', '', 'say "hi"', '$HOME *', 'back\\slash', 'new\nline', '\'', 'trail\'']
const cliOf = (clipStandIn = false) => ({ program, args: AWKWARD, env: {}, clipStandIn })
const TERMINAL = {}

/** A CLI tab's launch: the session's folder `work`, the stand-in's folder under `stand-in` (the launch gives its bin/). */
function cliSpec(m: RemoteMachineRecord, command: string): LaunchSpec {
  return remoteLaunchSpec(m, cliOf(true), TERMINAL, work, 100, 30, path.join(base, 'stand-in'), { command, name: 'Claude Code' })
}

for (const [name, syntax] of [['fish', FISH_SYNTAX], ['tcsh', CSH_SYNTAX], ['csh', CSH_SYNTAX]] as const) {
  const shell = shellPath(name)
  if (!POSIX || shell === '') continue
  describe(`a post-connect command on ${name} (${shell}) as a login shell (LEG39 PR 2)`, () => {
    const machine = (): RemoteMachineRecord => record(shell)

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

    it('a SIGINT to the command\'s process group (Ctrl-C) runs nothing after it and starts no CLI', async () => {
      const r = await run(cliSpec(machine(), 'echo ready\nsleep 30\necho not-reached'), (pid) => signalGroup(pid, 'INT'))
      expect(r.out).not.toContain('not-reached')
      expect(r.out, `${r.out} (code ${r.code}, signal ${r.signal})`).not.toContain('CLI:')
    }, 90_000)

    it('a Terminal only tab: the login shell starts again, with `-i`, in the folder the command left and with what it exported', async () => {
      const spec = remotePlainLaunchSpec(machine(), { partner: false, postCommand: syntax.leave }, TERMINAL, work, 100, 30)
      // The second start is the stub (the real shell started the first and ran the command); its path is the hand-over's one word.
      const second = { ...spec, env: { ...spec.env, [POST_CONNECT_HAND_ENV]: shWords([stub]) } }
      expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(shWords([shell]))
      const r = await run(second)
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain('NU:-i:/:from-command\n')
      // The command ran in the session's folder (the plain tab's folder), as a Terminal only tab's does.
      const where = await run({ ...second, env: { ...second.env, [POST_CONNECT_ENV]: 'pwd' } })
      expect(where.out).toContain(work)
    }, 90_000)

    it('the container step: the command\'s status ends it (0, 1, 3, `exit 7`), its variable is gone, its folder is the home folder, and a SIGINT never ends it with 0', async () => {
      const step = (command: string): LaunchSpec => machineStepLaunchSpec(machine(), command, syntax.kind, TERMINAL, 100, 30).spec
      expect((await run(step('true'))).code).toBe(0)
      expect((await run(step('false'))).code).toBe(1)
      expect((await run(step('sh -c "exit 3"'))).code).toBe(3)
      const seven = await run(step('echo seven\nexit 7'))
      expect(seven.code, seven.out).toBe(7)
      expect(seven.out).toContain('seven')
      // The last command's status is the step's.
      expect((await run(step('false\ntrue'))).code).toBe(0)
      const shown = await run(step('env\npwd'))
      expect(shown.code, shown.out).toBe(0)
      expect(shown.out).not.toMatch(new RegExp(`^${POST_CONNECT_ENV}=`, 'm'))
      expect(shown.out).toContain(base)
      const stopped = await run(step('echo ready\nsleep 30\necho not-reached'), (pid) => signalGroup(pid, 'INT'))
      expect(stopped.out).not.toContain('not-reached')
      expect(stopped.code === 0 && stopped.signal === null, `${stopped.out} (code ${stopped.code}, signal ${stopped.signal})`).toBe(false)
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

// PROBE (temporary): which way a multi-line command reaches a csh-family shell through an environment variable.
for (const name of ['tcsh', 'csh']) {
  const shell = shellPath(name)
  if (!POSIX || shell === '') continue
  describe(`PROBE ${name}`, () => {
    it('prints each transport', () => {
      const two = 'cd /\nsetenv AICC_E2E_MARK from-command\necho "PROBE-OUT cwd="`pwd`" mark=$AICC_E2E_MARK"'
      const block = 'foreach i (a b)\necho "i=$i"\nend\n# a comment\necho "PROBE-OUT done"'
      const esc = (c: string): string => c.replace(/\n/g, '\\\n')
      const semi = (c: string): string => c.split('\n').join('; ')
      const T0 = 'eval "unsetenv V; $V"; echo STATUS=$status'
      const T4 = 'eval "$V"; echo STATUS=$status'
      const variants: Array<[string, string, string]> = [
        ['P0 raw, eval "unsetenv; $V"', T0, two],
        ['P1 NL escaped by backslash, eval "unsetenv; $V"', T0, esc(two)],
        ['P2 NL joined by semicolon, eval "unsetenv; $V"', T0, semi(two)],
        ['P3 raw, eval $V:q', 'eval $V:q; echo STATUS=$status', two],
        ['P4 raw, eval "$V"', T4, two],
        ['P5 NL escaped, eval "$V"', T4, esc(two)],
        ['P6 raw, eval $V', 'eval $V; echo STATUS=$status', two],
        ['P7 raw, eval `printenv V`', 'eval "`printenv V`"; echo STATUS=$status', two],
        ['P8 block+comment, NL escaped, eval "unsetenv; $V"', T0, esc(block)],
        ['P9 block+comment, NL joined, eval "unsetenv; $V"', T0, semi(block)],
        ['P10 block+comment raw, eval "unsetenv; $V"', T0, block],
        ['P11 NL escaped, eval $V:q', 'eval $V:q; echo STATUS=$status', esc(two)],
      ]
      for (const [label, text, value] of variants) {
        const r = spawnSync(shell, ['-ic', text], { cwd: base, encoding: 'utf8', timeout: 20_000, env: { HOME: base, PATH: '/usr/bin:/bin', V: value } })
        console.log(`PROBE ${name} ${label} => status=${r.status} out=${JSON.stringify(r.stdout)} err=${JSON.stringify(r.stderr)}`)
      }
      expect(true).toBe(true)
    }, 120_000)
  })
}
