// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash and zsh where present, running the post-connect wrappers) in a temporary home. [CI] [VM] only -- never run on the owner's machine.
/**
 * The post-connect wrappers (2.1.3-beta.26; planning #485 for a Terminal
 * only tab's, planning #486 and ADR-030 D8 for a CLI tab's) on the real
 * shells of the CI runners: /bin/sh (dash on Linux, bash in its POSIX mode
 * on macOS), and bash, dash and zsh where each is installed. The live job
 * (tests/live/remote-helper-device.live.ts) runs them on bash only, through
 * the real helper; here every sh-family shell at hand runs the same text,
 * started as the launch starts it but for `-il` (no rc file of the runner's
 * is read, and no terminal: Ctrl-C needs one, so the live job has it).
 *
 * - POST_CONNECT_CLI_WRAPPER: the command runs in the home folder; on
 *   success the CLI starts in the session's folder with what the command
 *   exported, the stand-in's folder first on PATH after the command's own,
 *   its arguments whole, and none of the wrapper's variables (the command's
 *   variable, and the wrapper's own under an rc file's `set -a`); a failed
 *   command, a status of 130 or a folder not there starts no CLI, says why
 *   in one line and starts the user's shell, which reads what is typed next
 *   (a failed command's line says how to have the CLI start after a harmless
 *   failure); `exit` in the command ends it with its status. The command
 *   sees none of the wrapper's arguments: a script it sources reads `$#` as
 *   0, and one that sets or shifts its own leaves the CLI's whole (planning
 *   #486's review fix round).
 * - POST_CONNECT_WRAPPER: the shell after the command has what it exported
 *   and its folder, and not the command's variable; `exit` ends it; after a
 *   container entry, its one line (route.ts CONTAINER_LEFT; planning #488's
 *   review), however the entry ended.
 * - Both, on bash under an rc file's `set -a` (BASH_ENV here): none of the
 *   wrapper's functions reaches the CLI or the shell after the command
 *   (forgetOnBash; planning #485, found with #486).
 * - Both, sudo in the command (SUDO_STEP, planning #488), with a stand-in
 *   sudo first on PATH that prints its arguments and what it was given:
 *   with a launch's token the command's sudo runs `sudo -A` with the token,
 *   the store, the session and SUDO_ASKPASS given to that sudo only; the
 *   command, the CLI and the shell after it see none of them and no sudo
 *   function, on every way out, under an rc file's `set -a` too; that sudo
 *   is given none of the app's ssh askpass variables, even where the login
 *   shell has them (the lane-merge recheck, L1); with no
 *   token sudo is the machine's own, as before. The live job runs it with
 *   the real sudo and the real helper (tests/live/remote-sudo.live.ts).
 *
 * Each run has only HOME, PATH and the command's variable (nothing of this
 * process's own environment). All of it is skipped where there is no /bin/sh
 * (Windows).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_WRAPPER } from '../../../src/main/remote-helper/session'
import { CONTAINER_LEFT } from '../../../src/main/remote-helper/route'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const SHELLS = POSIX ? ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh', '/usr/bin/zsh'].filter((s) => fs.existsSync(s)) : []
/** zsh's interactive shell reading a pipe is not asked here: only what runs before it. */
const isZsh = (sh: string): boolean => /zsh$/.test(sh)

/** What the CLI prints: its folder, the command's export, the command's
 *  variable and the wrapper's, the first PATH entry and its argument. */
const CLI = 'printf "CLI:%s:%s:%s:%s:%s:%s\\n" "$(pwd)" "${AICC_E2E_MARK-unset}" "${AICC_POST_CONNECT-unset}" "${aicc_post_connect-unset}${aicc_status-}${aicc_sh-}${aicc_dir-}${aicc_bin-}${aicc_cli-}${aicc_exec-}" "${PATH%%:*}" "$1"'

/** A CLI that prints each of its arguments in <>. */
const ALL = 'printf "<%s>" "$@"; echo'
/** Arguments a quoting slip would change (planning #486's review fix round):
 *  a quote, an empty one, a double quote, a dollar and a star, a backslash,
 *  a newline, quotes alone and at either end. */
const AWKWARD = ['one arg', 'it\'s', '', 'a"b', '$HOME *', 'back\\slash', 'new\nline', '\'\'', '\'', 'trail\'', 'x\'y\'z']

let home = ''
let folder = ''
let bin = ''
/** planning #488: a folder holding the stand-in sudo. */
let fake = ''
/** planning #488's lane-merge recheck (L1): one holding a stand-in sudo that prints the askpass variables. */
let fakeAsk = ''
const TOKEN = 'ab'.repeat(32)
/** A launch's sudo variables (SUDO_ENV), as the app gives them beside a command. */
const SUDO_VARS = { AICC_SUDO_TOKEN: TOKEN, AICC_SUDO_STORE: '/s', AICC_SUDO_SESSION: 'sid', AICC_SUDO_ASKPASS: '/h/aicc-helper' }
/** What the CLI prints of sudo: the variables (each `unset` when not there), the step's own, and what `sudo` is. */
const SUDO_CLI = 'printf "CLI:%s:%s:%s\\n" "${AICC_SUDO_TOKEN-unset}${AICC_SUDO_STORE-unset}${AICC_SUDO_SESSION-unset}${AICC_SUDO_ASKPASS-unset}${SUDO_ASKPASS-unset}" "${aicc_sudo-unset}${aicc_sudo_store-}${aicc_sudo_sid-}${aicc_sudo_pass-}" "$(command -v sudo)"'
/** What a plain shell is asked after the command. */
const SUDO_AFTER = 'echo "AFTER:${AICC_SUDO_TOKEN-unset}:${SUDO_ASKPASS-unset}:${aicc_sudo-unset}:$(command -v sudo)"\nexit 0\n'

beforeAll(() => {
  if (!POSIX) return
  // Its real path: a shell started there reads its folder with any link resolved (macOS's /var).
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-pc-home-')))
  folder = path.join(home, 'work dir')
  bin = path.join(home, 'sessions', 'bin')
  fs.mkdirSync(folder)
  fs.mkdirSync(bin, { recursive: true })
  // An environment's setup script, sourced with no arguments of its own: it
  // reads `$1` as its folder (as Yocto's oe-init-build-env does), then
  // shifts its arguments away.
  fs.writeFileSync(path.join(home, 'setup.sh'), 'printf "ARGS:%s:%s\\n" "$#" "${1-none}"\nwhile [ $# -gt 0 ]; do shift; done\n')
  // planning #488: the stand-in sudo, which prints its arguments and the variables it was given.
  fake = path.join(home, 'fake')
  fs.mkdirSync(fake)
  fs.writeFileSync(path.join(fake, 'sudo'), '#!/bin/sh\nprintf "SUDO:%s:%s:%s:%s:%s\\n" "$*" "${AICC_SUDO_TOKEN-unset}" "${AICC_SUDO_STORE-unset}" "${AICC_SUDO_SESSION-unset}" "${SUDO_ASKPASS-unset}"\n', { mode: 0o755 })
  // planning #488's lane-merge recheck (L1): a stand-in sudo that prints the app's ssh askpass variables it was given.
  fakeAsk = path.join(home, 'fake-ask')
  fs.mkdirSync(fakeAsk)
  fs.writeFileSync(path.join(fakeAsk, 'sudo'), '#!/bin/sh\nprintf "ASK:%s:%s:%s:%s\\n" "$*" "${AICC_SUDO_TOKEN-unset}" "${AICC_ASKPASS_TOKEN-unset}" "${AICC_ASKPASS_ENDPOINT-unset}"\n', { mode: 0o755 })
})
afterAll(() => { if (home) fs.rmSync(home, { recursive: true, force: true }) })

/** `<sh> -c <wrapper> <sh> <args>` in the home folder with exactly HOME,
 *  PATH, the command and `more`, `input` on standard input, given up after 20 s. */
function run(sh: string, wrapper: string, args: string[], command: string, input = '', more: Record<string, string> = {}): { code: number | null; out: string; err: string } {
  const r = spawnSync(sh, ['-c', wrapper, sh, ...args], { cwd: home, env: { HOME: home, PATH: '/usr/bin:/bin', [POST_CONNECT_ENV]: command, ...more }, input, encoding: 'utf8', timeout: 20_000 })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
const cli = (sh: string, command: string, o: { folder?: string; bin?: string; input?: string } = {}) =>
  run(sh, POST_CONNECT_CLI_WRAPPER, [o.folder ?? folder, o.bin ?? '', 'Claude Code', '/bin/sh', '-c', CLI, 'cli', 'one arg'], command, o.input)

describe.skipIf(!POSIX)('the post-connect wrappers on real shells (2.1.3-beta.26, planning #485 and #486)', () => {
  it('has a shell to run them in', () => {
    expect(SHELLS).toContain('/bin/sh')
  })

  for (const sh of SHELLS) {
    describe(sh, () => {
      it('CLI: the command in the home folder; then the CLI in the session\'s folder with what it exported, its argument whole, none of the wrapper\'s variables', () => {
        const r = cli(sh, 'printf "RUN:%s\\n" "$(pwd)"; export AICC_E2E_MARK=from-command; cd /')
        expect(r.out, r.err).toBe(`RUN:${home}\nCLI:${folder}:from-command:unset:unset:/usr/bin:one arg\n`)
        expect(r.code).toBe(0)
      })

      it('CLI: the stand-in\'s folder first on PATH, after what the command put there', () => {
        const r = cli(sh, 'PATH="/opt/aicc-e2e:$PATH"; export PATH', { bin })
        expect(r.out, r.err).toBe(`CLI:${folder}:unset:unset:unset:${bin}:one arg\n`)
      })

      it('CLI: an rc file\'s `set -a` exports none of the wrapper\'s own variables to the CLI', () => {
        const r = cli(sh, 'set -a; AICC_E2E_MARK=exported-by-set-a')
        expect(r.out, r.err).toBe(`CLI:${folder}:exported-by-set-a:unset:unset:/usr/bin:one arg\n`)
      })

      // planning #486's review fix round (MAJOR): the wrapper's own arguments
      // are not the command's. Before it, a sourced script saw them, read the
      // session's folder as its own `$1`, and by shifting them away left the
      // CLI unstarted with no line.
      it('CLI: a script the command sources sees no positional parameters, and its shifting takes none of the CLI\'s', () => {
        const r = cli(sh, '. ./setup.sh')
        expect(r.out, r.err).toBe(`ARGS:0:none\nCLI:${folder}:unset:unset:unset:/usr/bin:one arg\n`)
        expect(r.code).toBe(0)
      })

      it('CLI: a command that sets and shifts positional parameters leaves the CLI\'s arguments whole, each as it was given', () => {
        const r = run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/bin/sh', '-c', ALL, 'cli', ...AWKWARD], 'set -- x y z; shift; printf "IN:%s\\n" "$#"')
        expect(r.out, r.err).toBe(`IN:2\n${AWKWARD.map((a) => `<${a}>`).join('')}\n`)
        expect(r.code).toBe(0)
      })

      it('CLI: `exit` in the command ends it with its status, the CLI not started and no line', () => {
        const r = cli(sh, 'printf "RUN\\n"; exit 4')
        expect(r.out, r.err).toBe('RUN\n')
        expect(r.code).toBe(4)
      })

      it.skipIf(isZsh(sh))('CLI: a command that fails starts no CLI, says why in one line, and the user\'s shell reads what is typed next, in the home folder, the command\'s variable gone', () => {
        const r = cli(sh, 'printf "RUN\\n"; false', { input: 'echo "AFTER:$(pwd):${AICC_POST_CONNECT-unset}"\nexit 0\n' })
        expect(r.out, r.err).toContain('RUN\n')
        // planning #486's review fix round (MINOR): with how to have Claude Code start after a harmless failure.
        expect(r.out).toContain('[The post-connect command failed (exit status 1), so Claude Code was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again. If the command can fail for a harmless reason, end it with ; true in the config\'s After connecting, run, and Claude Code starts anyway.]')
        expect(r.out).toContain(`AFTER:${home}:unset`)
        expect(r.out).not.toContain('CLI:')
      })

      it.skipIf(isZsh(sh))('CLI: a status of 130 (a command stopped by Ctrl-C) is said as stopped', () => {
        const r = cli(sh, '(exit 130)', { input: 'exit 0\n' })
        expect(r.out, r.err).toContain('[The post-connect command was stopped, so Claude Code was not started.')
        expect(r.out).not.toContain('CLI:')
      })

      it.skipIf(isZsh(sh))('CLI: a session\'s folder not there starts no CLI and says so', () => {
        const r = cli(sh, 'true', { folder: path.join(home, 'no-such-folder'), input: 'exit 0\n' })
        expect(r.out, r.err).toContain('[The session\'s folder could not be opened, so Claude Code was not started.')
        expect(r.out).not.toContain('CLI:')
      })

      it.skipIf(isZsh(sh))('Terminal only: the shell after the command has what it exported and its folder, not the command\'s variable', () => {
        const r = run(sh, POST_CONNECT_WRAPPER, [], 'export AICC_E2E_MARK=from-command; cd /', 'echo "AFTER:$(pwd):${AICC_E2E_MARK-unset}:${AICC_POST_CONNECT-unset}:${aicc_post_connect-unset}"\nexit 0\n')
        expect(r.out, r.err).toContain('AFTER:/:from-command:unset:unset')
      })

      it('Terminal only: `exit` in the command ends it with its status', () => {
        const r = run(sh, POST_CONNECT_WRAPPER, [], 'exit 5')
        expect(r.code, r.err).toBe(5)
      })

      // planning #488's review (NIT): a Terminal only tab's container entry
      // is followed by one neutral line (route.ts CONTAINER_LEFT), whether
      // the entry ended well or failed, and the shell after it reads on.
      it.skipIf(isZsh(sh))('Terminal only: after a container entry, one line saying the tab is back on the machine, however the entry ended', () => {
        for (const entry of ['true', 'false', 'sh -c "exit 125"']) {
          const r = run(sh, POST_CONNECT_WRAPPER, [], `${entry}; ${CONTAINER_LEFT}`, 'echo "AFTER:$((2+3))"\nexit 0\n')
          expect(r.out, r.err).toContain('\n[Back on the machine, outside the container.]\n')
          expect(r.out.split('[Back on the machine').length - 1).toBe(1)
          expect(r.out.indexOf('AFTER:5')).toBeGreaterThan(r.out.indexOf('[Back on the machine'))
        }
      })

      // planning #488 (SUDO_STEP): the stand-in sudo first on PATH.
      const sudoCli = (command: string, more: Record<string, string> = SUDO_VARS, input = '') =>
        run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/bin/sh', '-c', SUDO_CLI, 'cli'], command, input, { PATH: `${fake}:/usr/bin:/bin`, ...more })

      it('CLI: with a token, the command\'s sudo is `sudo -A` with the token, store, session and askpass given to it only; the command and the CLI see none of them, and no sudo function', () => {
        const r = sudoCli('sudo -v x; printf "IN:%s:%s\\n" "${AICC_SUDO_TOKEN-unset}" "${SUDO_ASKPASS-unset}"')
        expect(r.out, r.err).toBe(`SUDO:-A -v x:${TOKEN}:/s:sid:/h/aicc-helper\nIN:unset:unset\nCLI:unsetunsetunsetunsetunset:unset:${fake}/sudo\n`)
        expect(r.code).toBe(0)
      })

      // planning #488's lane-merge recheck (L1): the app's own ssh askpass
      // variables, brought by an ssh config's SendEnv to a machine whose
      // sshd accepts them, never reach the command's `sudo -A` (the helper
      // would take its askpass mode over its sudo mode).
      it('both: the app\'s ssh askpass variables in the login shell are not given to the command\'s `sudo -A`', () => {
        const more = { PATH: `${fakeAsk}:/usr/bin:/bin`, ...SUDO_VARS, AICC_ASKPASS_TOKEN: 'cd'.repeat(32), AICC_ASKPASS_ENDPOINT: '/x/askpass.sock' }
        const started = run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/bin/sh', '-c', 'echo CLI', 'cli'], 'sudo -v', '', more)
        expect(started.out, started.err).toBe(`ASK:-A -v:${TOKEN}:unset:unset\nCLI\n`)
        const plain = run(sh, POST_CONNECT_WRAPPER, [], 'sudo -v; exit 0', '', more)
        expect(plain.out, plain.err).toBe(`ASK:-A -v:${TOKEN}:unset:unset\n`)
      })

      it('CLI: with no token, sudo is the machine\'s own, given nothing, as before', () => {
        const r = sudoCli('sudo -v x', {})
        expect(r.out, r.err).toBe(`SUDO:-v x:unset:unset:unset:unset\nCLI:unsetunsetunsetunsetunset:unset:${fake}/sudo\n`)
      })

      it.skipIf(isZsh(sh))('CLI: a command that fails: the plain shell after it has no sudo function and none of the variables', () => {
        const r = sudoCli('sudo z; false', SUDO_VARS, SUDO_AFTER)
        expect(r.out, r.err).toContain(`SUDO:-A z:${TOKEN}:/s:sid:/h/aicc-helper\n`)
        expect(r.out).toContain('so Claude Code was not started')
        expect(r.out).toContain(`AFTER:unset:unset:unset:${fake}/sudo`)
      })

      it.skipIf(isZsh(sh))('Terminal only: with a token the command\'s sudo is `sudo -A`; the shell after it has no sudo function and none of the variables', () => {
        const r = run(sh, POST_CONNECT_WRAPPER, [], 'sudo -v y', SUDO_AFTER, { PATH: `${fake}:/usr/bin:/bin`, ...SUDO_VARS })
        expect(r.out, r.err).toContain(`SUDO:-A -v y:${TOKEN}:/s:sid:/h/aicc-helper\n`)
        expect(r.out).toContain(`AFTER:unset:unset:unset:${fake}/sudo`)
      })

      it('Terminal only: `exit` in a command whose sudo ran ends it with its status', () => {
        const r = run(sh, POST_CONNECT_WRAPPER, [], 'sudo x; exit 6', '', { PATH: `${fake}:/usr/bin:/bin`, ...SUDO_VARS })
        expect(r.out, r.err).toBe(`SUDO:-A x:${TOKEN}:/s:sid:/h/aicc-helper\n`)
        expect(r.code).toBe(6)
      })

      // planning #488's live check: sudo-rs refuses `-A` beside a form that
      // asks for nothing ("--reset-timestamp cannot be used together with
      // --askpass"), so each such form, alone, runs as typed.
      it('Terminal only: a form of sudo\'s that asks for nothing, alone, runs with no -A and none of the variables; with a command after it, as any other', () => {
        const forms = ['-k', '-K', '-V', '-h', '--reset-timestamp', '--remove-timestamp', '--version', '--help']
        const r = run(sh, POST_CONNECT_WRAPPER, [], `${forms.map((f) => `sudo ${f}`).join('; ')}; sudo -k x; exit 0`, '', { PATH: `${fake}:/usr/bin:/bin`, ...SUDO_VARS })
        expect(r.out, r.err).toBe(`${forms.map((f) => `SUDO:${f}:unset:unset:unset:unset\n`).join('')}SUDO:-A -k x:${TOKEN}:/s:sid:/h/aicc-helper\n`)
        expect(r.code).toBe(0)
      })

      it.skipIf(!/bash$/.test(sh))('both: under an rc file\'s `set -a` none of sudo\'s variables or its function reaches the CLI, or the shell after the command (planning #488)', () => {
        const rc = path.join(home, 'rc-set-a-sudo')
        fs.writeFileSync(rc, 'set -a\n')
        const more = { PATH: `${fake}:/usr/bin:/bin`, BASH_ENV: rc, ...SUDO_VARS }
        const started = run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/usr/bin/env'], 'sudo w', '', more)
        expect(started.out, started.err).toContain(`SUDO:-A w:${TOKEN}:/s:sid:/h/aicc-helper\n`)
        expect(started.out).toContain(`HOME=${home}`)
        expect(started.out).not.toMatch(/AICC_SUDO|aicc_sudo|SUDO_ASKPASS|BASH_FUNC_sudo/)
        const plain = run(sh, POST_CONNECT_WRAPPER, [], 'sudo w', '/usr/bin/env\nexit 0\n', more)
        expect(plain.out, plain.err).toContain(`HOME=${home}`)
        expect(plain.out).not.toMatch(/AICC_SUDO|aicc_sudo|SUDO_ASKPASS|BASH_FUNC_sudo/)
      })

      // bash run as /bin/sh (macOS) reads no BASH_ENV in its POSIX mode: bash by its own name only.
      it.skipIf(!/bash$/.test(sh))('both: under an rc file\'s `set -a` no function of the wrapper\'s reaches the CLI, or the shell after the command (planning #485, found with #486)', () => {
        const rc = path.join(home, 'rc-set-a')
        fs.writeFileSync(rc, 'set -a\n')
        const started = run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/usr/bin/env'], 'true', '', { BASH_ENV: rc })
        expect(started.out, started.err).toContain(`HOME=${home}`)
        expect(started.out).not.toMatch(/builtin (exit|logout)|aicc_plain/)
        const notStarted = run(sh, POST_CONNECT_CLI_WRAPPER, [folder, '', 'Claude Code', '/usr/bin/env'], 'false', '/usr/bin/env\nexit 0\n', { BASH_ENV: rc })
        expect(notStarted.out, notStarted.err).toContain('so Claude Code was not started')
        expect(notStarted.out).toContain(`HOME=${home}`)
        expect(notStarted.out).not.toMatch(/builtin (exit|logout)|aicc_plain/)
        const plain = run(sh, POST_CONNECT_WRAPPER, [], 'true', '/usr/bin/env\nexit 0\n', { BASH_ENV: rc })
        expect(plain.out, plain.err).toContain(`HOME=${home}`)
        expect(plain.out).not.toMatch(/builtin (exit|logout)/)
      })
    })
  }
})
