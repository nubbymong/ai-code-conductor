/**
 * 2.2.0-rc.1 (#911): csh and tcsh hand every fixed script to /bin/sh unchanged.
 *
 * ssh gives `/bin/sh -c '<script>' aicc <values>` to the account's login shell. csh and tcsh read a `!` as a history word
 * inside single quotes too, unless a blank, a `=` or a `(` follows it: with `[!0123...` in a script, tcsh stopped with
 * "Event not found" before /bin/sh ran, and the machine could not be set up. A script says such a `!` by a variable
 * (scripts.ts NEGATE), and its text is refused when it holds one (scriptTextProblem). A backslash before the `!` is no
 * way out: every other login shell would hand it on to /bin/sh.
 *
 * Read as text on every system; handed to the real csh and tcsh where the system has them (a Mac, and the Linux
 * runners of the remote helper job, which install both, so one missing there is an error); and every pattern of the
 * scripts tried in each sh this system has.
 */
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'child_process'
import { existsSync, realpathSync } from 'fs'
import { ENGINE_PATH_HEAD, SCRIPT_NAMES, scriptText, scriptTextProblem } from '../../../src/main/remote-helper/scripts'
import { LOGIN_SHELL_PATH_COMMAND } from '../../../src/main/login-shell'
import { SUDO_STDIN_HEAD } from '../../../src/main/remote-helper/host-scripts'

const found = (paths: string[]): string | undefined => paths.find((p) => existsSync(p))
const CSHELLS = [['csh', ['/bin/csh', '/usr/bin/csh']], ['tcsh', ['/bin/tcsh', '/usr/bin/tcsh']]]
  .map(([name, paths]) => [name, found(paths as string[])] as [string, string | undefined])
  .filter((s): s is [string, string] => !!s[1])
const SHELLS = ['sh', 'dash', 'bash', 'ksh', 'zsh', 'busybox']
  .map((name) => [name, found([`/bin/${name}`, `/usr/bin/${name}`])] as [string, string | undefined])
  .filter((s): s is [string, string] => !!s[1])
/** The remote helper job's Linux legs (they name their report folder) install csh and tcsh. */
const E2E_LINUX = process.platform === 'linux' && !!process.env.REMOTE_HELPER_OUT

const NEGATE = 'nt="! "; nt="${nt% }"; '
/** Every bracket the scripts write with `nt`, once each. */
const CLASSES = [...new Set(SCRIPT_NAMES.flatMap((name) => scriptText(name).match(/\[\$\{nt\}[^\]]+\]/g) ?? []))]
const CHARS = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), '\t']

describe('a fixed script holds no ! that csh and tcsh read as history', () => {
  it.each([...SCRIPT_NAMES])('%s', (name) => {
    expect(scriptText(name).match(/.{0,20}!(?![ =(]).{0,10}/g) ?? []).toEqual([])
  })

  it('nor does a head that goes before one', () => {
    for (const head of [SUDO_STDIN_HEAD, ENGINE_PATH_HEAD, LOGIN_SHELL_PATH_COMMAND]) expect(head).not.toMatch(/!(?![ =(])/)
  })

  it('the rule refuses one wherever it stands, and takes a test\'s ! and !=', () => {
    for (const text of ['case "$D" in *[!0123]*) ;; esac', 'case "$i" in *!*) ;; esac', 'sleep 1 & p=$!; wait', 'echo "a!"', 'r ok!']) {
      expect(scriptTextProblem(text), text).toMatch(/csh/)
    }
    for (const text of ['[ ! -L "$HOME" ] || no', '[ "$a" != / ]', 'if ! pv "$A"; then no; fi', 'nt="! "; nt="${nt% }"']) {
      expect(scriptTextProblem(text), text).toBeNull()
    }
  })
})

describe('the pattern a script says it by', () => {
  it('is set once in every script, before its first use, and nothing else there touches it', () => {
    for (const name of SCRIPT_NAMES) {
      const [before, after, ...more] = scriptText(name).split(NEGATE)
      expect(more, name).toEqual([])
      expect(before, name).not.toMatch(/\bnt\b/)
      expect(after!.replaceAll('[${nt}', '').replaceAll('(*"$nt"*)', ''), name).not.toMatch(/\bnt\b/)
    }
    expect(CLASSES.length).toBeGreaterThan(10)
  })

  // zsh is a /bin/sh only as it runs there: with sh's own rules. BusyBox's is its applet sh.
  it.skipIf(SHELLS.length === 0).each(SHELLS)('%s reads every one of them as "none of these"', (name, shell) => {
    const script = NEGATE + CLASSES.map((c) => `for x in "$@"; do case "$x" in ${c}) printf n;; *) printf y;; esac; done; echo`).join('; ')
    const r = spawnSync(shell, [...(name === 'zsh' ? ['--emulate', 'sh'] : name === 'busybox' ? ['sh'] : []), '-c', script, 'aicc', ...CHARS], { encoding: 'utf8', timeout: 20_000 })
    const told = r.stdout.trim().split('\n')
    expect(told).toHaveLength(CLASSES.length)
    CLASSES.forEach((c, i) => {
      const listed = c.slice('[${nt}'.length, -1)
      expect(told[i], c).toBe(CHARS.map((x) => (listed.includes(x) ? 'y' : 'n')).join(''))
    })
  })
})

if (CSHELLS.length > 0 || E2E_LINUX) describe('the real csh and tcsh', () => {
  // Two programs, not one under two names: the Berkeley csh takes a shorter word than tcsh.
  if (E2E_LINUX) it('both are on this runner, each its own program', () => {
    expect(CSHELLS.map(([name]) => name)).toEqual(['csh', 'tcsh'])
    expect(new Set(CSHELLS.map(([, shell]) => realpathSync(shell))).size).toBe(2)
  })

  for (const [name, shell] of CSHELLS) {
    // The program prints the word it was given: what is tried is that the login shell hands it over whole, and unchanged.
    const handedOver = (word: string) => spawnSync(shell, ['-f', '-c', `/usr/bin/printf %s '${word}'`], { encoding: 'utf8', timeout: 20_000 })

    it.each([...SCRIPT_NAMES])(`${name} hands over %s`, (script) => {
      const r = handedOver(scriptText(script))
      expect(r.stderr).toBe('')
      expect(r.stdout).toBe(scriptText(script))
    })

    it(`${name} does stop at the pattern the scripts do not use`, () => {
      expect(handedOver('case "$D" in *[!0123]*) ;; esac').stdout).toBe('')
    })
  }
})
