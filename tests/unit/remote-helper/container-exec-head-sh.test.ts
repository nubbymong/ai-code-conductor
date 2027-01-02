// HOST QUARANTINE: starts real processes (the machine's real /bin/sh, dash and bash, each running the container exec's sudo head against a stand-in sudo and a stand-in engine) and writes a few small files in a temporary folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The words before a container exec under the saved-password way
 * (host-scripts.ts SUDO_STDIN_HEAD), run on this system's real shells against
 * a stand-in `sudo` that behaves as a sudo with no terminal does: its ticket is
 * keyed on its PARENT process. That is the part a text pin cannot show: `sudo
 * -S -v` makes the ticket, and the exec's `sudo -n` finds it only when both
 * are children of one shell. A `-c` string whose last command is `sudo -n` is
 * run in place of the shell by dash and by bash 5.1 and later, which puts it
 * under the shell's parent, where the ticket is not.
 *
 * The real sudo's run, on a real sudoers rule and a real container, is the
 * remote helper e2e job's (tests/live/remote-sudo.live.ts); the stand-ins reach
 * the shells and the ticket's key, which that one cannot vary.
 *
 * - The engine runs, and gets exactly the stream after the password's line.
 * - A wrong password runs nothing, and the exec's status says so.
 * - A sudo that asks no password (a rule, a valid ticket) leaves the engine the
 *   same stream: the line is taken by the shell either way.
 * - The engine's own exit status is the exec's.
 * - A password with a blank at either end reaches sudo whole.
 *
 * Each row runs on every shell this system has among /bin/sh, dash and bash
 * (and ksh, zsh where they are): a row is registered for a shell that is there,
 * so no row is skipped, and one counts as not passed (scripts/ci/vitest-ran.mjs).
 *
 * 2.1.3-beta.39 (CON39 PR 4, the fix round's MINOR): the Mac's PATH head
 * (host-scripts.ts ENGINE_PATH_HEAD) is run under every LOGIN shell this system
 * has, the line given to it whole as ssh gives it (`$SHELL -c <line>`; no word
 * of it replaced), against a stand-in engine that reports the PATH it got: sh,
 * dash, bash, ksh and zsh, and fish, tcsh and csh where they are. The rows that
 * show the head's point are the ones under tcsh and csh, which read `$PATH:/` in
 * double quotes as a variable with a modifier and stop; the text pin
 * (container-engine-folders.test.ts) shows that nothing but plain words is left
 * to a login shell, on any system. What no row shows: macOS's own csh and tcsh
 * (no job runs this file on a Mac) and a real Mac with Docker Desktop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { containerExecCommand, ENGINE_PATH_HEAD, SUDO_STDIN_HEAD, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import { ENGINE_FOLDERS } from '../../../src/main/remote-helper/scripts'

const ID = 'ab'.repeat(32)
const PASSWORD = ' pass word  with blanks '

/** The absolute path of a shell by name, or '' where this system has none. */
function shellPath(name: string): string {
  if (process.platform === 'win32') return ''
  if (name === 'sh') return '/bin/sh'
  const r = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 10_000 })
  const p = r.status === 0 ? r.stdout.trim() : ''
  return p.startsWith('/') ? p : ''
}

const SHELLS: Array<[string, string]> = ['sh', 'dash', 'bash', 'ksh', 'zsh'].map((n): [string, string] => [n, shellPath(n)]).filter(([, p]) => p !== '')
/** The account's login shells the Mac's exec line may meet: the sh family, and the three whose syntax differs (a row for each that is there). */
const LOGIN_SHELLS: Array<[string, string]> = ['sh', 'dash', 'bash', 'ksh', 'zsh', 'fish', 'tcsh', 'csh'].map((n): [string, string] => [n, shellPath(n)]).filter(([, p]) => p !== '')

// A sudo with no terminal keys its ticket on its parent process: `-S -v` writes it, `-n` needs it.
const FAKE_SUDO = `#!/bin/sh
T="$AICC_T"; S=0; V=0; N=0
while [ "$#" -gt 0 ]; do case "$1" in -S) S=1; shift;; -v) V=1; shift;; -n) N=1; shift;; -k) shift;; -p) shift 2;; *) break;; esac; done
echo "sudo $PPID $V $N" >> "$T/sudo-calls"
if [ "$V" = 1 ]; then
  [ "$AICC_NOPASSWD" = 1 ] && exit 0
  given=; [ "$S" = 1 ] && { IFS= read -r given || given=; }
  [ "$given" = "$AICC_PASSWORD" ] || { echo "sudo: incorrect password" >&2; exit 1; }
  : > "$T/ticket.$PPID"
  exit 0
fi
if [ "$N" = 1 ] && [ "$AICC_NOPASSWD" != 1 ]; then
  [ -e "$T/ticket.$PPID" ] || { echo "sudo: a password is required" >&2; exit 1; }
fi
exec "$@"
`

const FAKE_ENGINE = `#!/bin/sh
: > "$AICC_T/engine-ran"
[ "$1" = exec ] && [ "$2" = -i ] && shift 3 && exec "$@"
exit 1
`

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aicc-head-'))
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 't'))
  for (const [name, text] of [['sudo', FAKE_SUDO], ['docker', FAKE_ENGINE]]) {
    writeFileSync(join(dir, 'bin', name), text)
    chmodSync(join(dir, 'bin', name), 0o755)
  }
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

/** `inner` run through the head under `shell` (the head's own /bin/sh replaced), fed `input`. */
function run(shell: string, inner: string, input: string, over: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string; engineRan: boolean } {
  const command = containerExecCommand({ engine: 'docker', id: ID, sudo: 'stdin' }, inner)
  expect(command.startsWith(SUDO_STDIN_HEAD)).toBe(true)
  const text = `${shell}${command.slice('/bin/sh'.length)}`
  const r = spawnSync(shell, ['-c', text], {
    input,
    encoding: 'utf8',
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`, AICC_T: join(dir, 't'), AICC_PASSWORD: PASSWORD, ...over },
    timeout: 20_000,
  })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, engineRan: existsSync(join(dir, 't', 'engine-ran')) }
}

describe.skipIf(process.platform === 'win32')('the container exec\'s sudo head, on this system\'s real shells', () => {
  it('this system has /bin/sh, and a sudo head that starts there', () => {
    expect(SHELLS.some(([n]) => n === 'sh')).toBe(true)
    expect(SUDO_STDIN_HEAD.startsWith('/bin/sh -c ')).toBe(true)
  })

  for (const [name, shell] of SHELLS) {
    describe(`under ${name} (${shell})`, () => {
      it('the right password: the engine runs under sudo -n, with the ticket sudo -S -v made, and gets exactly the stream after the password\'s line', () => {
        const r = run(shell, 'cat', `${PASSWORD}\nPAYLOAD\nmore\n`)
        expect(r.stderr).toBe('')
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('PAYLOAD\nmore\n')
        expect(r.engineRan).toBe(true)
        // Both calls came from one shell: the same parent for the -v and for the -n.
        const calls = readFileSync(join(dir, 't', 'sudo-calls'), 'utf8').trim().split('\n').map((l) => l.split(' '))
        expect(calls).toHaveLength(2)
        expect(calls[0][1], 'the -v and the -n share a parent').toBe(calls[1][1])
        expect(calls.map((c) => [c[2], c[3]])).toEqual([['1', '0'], ['0', '1']])
      })

      it('a wrong password: nothing runs, the exec says so by its status, and the stream is not given to anything', () => {
        const r = run(shell, 'cat', 'not the password\nPAYLOAD\n')
        expect(r.status).not.toBe(0)
        expect(r.engineRan).toBe(false)
        expect(r.stdout).toBe('')
      })

      it('a sudo that asks no password: the engine still gets only the stream, never the password\'s line', () => {
        const r = run(shell, 'cat', `${PASSWORD}\nPAYLOAD\n`, { AICC_NOPASSWD: '1' })
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('PAYLOAD\n')
        expect(r.stdout).not.toContain('pass word')
      })

      it('the engine\'s own exit status is the exec\'s', () => {
        const r = run(shell, `/bin/sh -c 'exit 7' aicc`, `${PASSWORD}\n`)
        expect(r.status).toBe(7)
        expect(r.engineRan).toBe(true)
      })

      it('a password with a blank at either end reaches sudo whole', () => {
        // The stand-in compares what it was given with PASSWORD exactly: trimmed, it would be refused.
        const r = run(shell, 'cat', `${PASSWORD}\nX\n`)
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('X\n')
      })
    })
  }
})

// ── the Mac's PATH head, run by the account's login shell as ssh runs it ─────

/**
 * A stand-in engine that says it ran and what PATH it got; the engine's own words are `exec -i <id> <the command>`. It is the first
 * `docker` on the machine's PATH, so that it runs whatever else a login shell puts on PATH (fish adds /usr/bin, where a runner's real docker
 * is): what the rows show is the PATH the head hands on, which is what finds the engine in a folder the machine's own PATH lacks.
 */
const FOLDER_ENGINE = `#!/bin/sh
: > "$AICC_T/engine-ran"
printf '%s' "$PATH" > "$AICC_T/engine-path"
[ "$1" = exec ] && [ "$2" = -i ] && shift 3 && exec "$@"
exit 1
`

/** How each login shell is given the line: csh and tcsh with -f (no startup file of a runner's account), the others as they are. */
const loginArgs = (name: string, line: string): string[] => (name === 'csh' || name === 'tcsh' ? ['-f', '-c', line] : ['-c', line])

/** The exec line a Mac's container tab runs (containerExecCommand with the Mac's folders), given to the login shell whole, as ssh gives it (`$SHELL -c <line>`), with HOME set to the stand-in's folder. */
function runAsLogin(name: string, shell: string, sudo: ScriptContainer['sudo'], inner: string, input: string, over: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const command = containerExecCommand({ engine: 'docker', id: ID, sudo, engineFolders: true }, inner)
  expect(command.startsWith(ENGINE_PATH_HEAD)).toBe(true)
  const r = spawnSync(shell, loginArgs(name, command), {
    input,
    encoding: 'utf8',
    env: { PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, HOME: dir, AICC_T: join(dir, 't'), AICC_PASSWORD: PASSWORD, ...over },
    timeout: 20_000,
  })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

describe.skipIf(process.platform === 'win32')('the Mac\'s PATH head, run by each login shell this system has as ssh runs an exec line', () => {
  beforeEach(() => {
    writeFileSync(join(dir, 'bin', 'docker'), FOLDER_ENGINE)
    chmodSync(join(dir, 'bin', 'docker'), 0o755)
  })

  it('this system has /bin/sh among the login shells, and a head that starts there', () => {
    expect(LOGIN_SHELLS.some(([n]) => n === 'sh')).toBe(true)
    expect(ENGINE_PATH_HEAD.startsWith('/bin/sh -c ')).toBe(true)
  })

  for (const [name, shell] of LOGIN_SHELLS) {
    describe(`under ${name} (${shell})`, () => {
      it('the engine runs with the machine\'s PATH first and the fixed folders after it, and gets exactly the stream', () => {
        const r = runAsLogin(name, shell, 'plain', 'cat', 'PAYLOAD\nmore\n')
        expect(r.stderr).toBe('')
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('PAYLOAD\nmore\n')
        expect(existsSync(join(dir, 't', 'engine-ran'))).toBe(true)
        // `$HOME` in the list is the machine's own (the stand-in's folder here); the machine's own PATH comes before the list.
        const list = ENGINE_FOLDERS.map((f) => f.replace('$HOME', dir)).join(':')
        const path = readFileSync(join(dir, 't', 'engine-path'), 'utf8')
        expect(path.endsWith(`:${list}`)).toBe(true)
        expect(path.indexOf(join(dir, 'bin'))).toBeGreaterThanOrEqual(0)
        expect(path.indexOf(join(dir, 'bin'))).toBeLessThan(path.length - list.length)
      })

      it('the engine\'s own exit status is the exec\'s', () => {
        const r = runAsLogin(name, shell, 'plain', `/bin/sh -c 'exit 7' aicc`, '')
        expect(r.status).toBe(7)
        expect(existsSync(join(dir, 't', 'engine-ran'))).toBe(true)
      })

      it('under sudo -n the engine gets the same PATH, since the stand-in sudo keeps the one the head set', () => {
        const r = runAsLogin(name, shell, 'n', 'cat', 'PAYLOAD\n', { AICC_NOPASSWD: '1' })
        expect(r.stderr).toBe('')
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('PAYLOAD\n')
        expect(readFileSync(join(dir, 't', 'engine-path'), 'utf8').endsWith(`:${ENGINE_FOLDERS.map((f) => f.replace('$HOME', dir)).join(':')}`)).toBe(true)
      })

      it('under the saved-password way the PATH head and the sudo head run in turn, and the engine gets only the stream after the password\'s line', () => {
        const r = runAsLogin(name, shell, 'stdin', 'cat', `${PASSWORD}\nPAYLOAD\nmore\n`)
        expect(r.stderr).toBe('')
        expect(r.status).toBe(0)
        expect(r.stdout).toBe('PAYLOAD\nmore\n')
        expect(existsSync(join(dir, 't', 'engine-ran'))).toBe(true)
      })
    })
  }
})
