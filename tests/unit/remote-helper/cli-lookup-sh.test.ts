// HOST QUARANTINE: starts real processes (/bin/sh running the probe's CLI lookups, with bash, zsh and dash as the login shell where present, a stand-in claude and rc files that shadow it). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The CLI lookup on real shells (2.1.3-beta.30, plan step L5.8). On the
 * owner's Raspberry Pi the Check found no Claude Code because ~/.bashrc
 * defined `claude` as a shell function: `command -v claude` printed the
 * function's name, not a path. Every lookup of the probe is now
 * `(unalias X; unset -f X; command -v X) 2>/dev/null` (scripts.ts
 * cliLookup), and each version read runs the program through `$W`
 * (`timeout 10`, or `command`). remote-review.test.ts pins the texts; this
 * runs them.
 *
 * The probe's own lines are taken from its text: the `W` line, the exec's
 * path and version reads (cliPathRead, cliVersionRead), and the login
 * shell's `-il` run (the `case` line on the login shell's name, with its
 * ilCliReads). They
 * run under /bin/sh, as the probe does (scripts.ts scriptCommand), with a
 * stand-in `claude` first on PATH and the name shadowed in two ways: a shell
 * function and an alias, defined in the exec itself (bash brings an exported
 * function into a bash /bin/sh) and in the rc files each login shell reads
 * (`.profile`, `.bash_profile`, `.zshrc`). Each login shell present (sh,
 * bash, zsh, dash) is the `-il` run's, with the probe's `W` and with
 * `W=command` (a machine with no timeout). Asserted: the absolute path and
 * the version, from the exec and from the `-il` run; and the user's own
 * function still answers afterwards (the lookup changes nothing in the shell
 * it runs in). First, that the bare lookup it replaced answers the shadow,
 * not a path, so each case shadows for real.
 *
 * Each run has only HOME, PATH and TERM. Skipped where there is no /bin/sh
 * (Windows); the Linux and macOS jobs run it.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cliLookup, cliPathRead, cliVersionRead, ilCliReads, scriptText } from '../../../src/main/remote-helper/scripts'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const VERSION = '9.9.9 (Claude Code)'
const PROBE_W = 'W=command; command -v timeout >/dev/null 2>&1 && W="timeout 10"'

/** A shell's program, from the usual folders, or null. */
function shellAt(name: string): string | null {
  for (const dir of ['/bin', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin']) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
  }
  return null
}
/** Each login shell present, by name and program. */
const LOGIN_SHELLS: Array<readonly [string, string]> = []
for (const n of ['sh', 'bash', 'zsh', 'dash']) {
  const p = shellAt(n)
  if (p !== null) LOGIN_SHELLS.push([n, p])
}

/** How the name is shadowed, as an rc file or the exec defines it. */
const SHADOWS = {
  function: 'claude() { echo fn-version; }',
  alias: "alias claude='echo alias-version'",
} as const
type Shadow = keyof typeof SHADOWS

describe.skipIf(!POSIX)('the probe\'s CLI lookup on real shells', () => {
  let root = ''
  let bin = ''
  let il = ''
  beforeAll(() => {
    const t = scriptText('probe')
    // The probe holds the very lines this runs.
    expect(t).toContain(PROBE_W)
    expect(t).toContain(cliPathRead('claude'))
    expect(t).toContain(cliVersionRead('claude'))
    const at = t.indexOf('case "${S##*/}" in')
    const end = t.indexOf(';; esac', at)
    expect(at).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(at)
    il = t.slice(at, end + ';; esac'.length)
    expect(il).toContain(ilCliReads('claude'))
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-cli-lookup-'))
    bin = path.join(root, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\necho "${VERSION}"\n`, { mode: 0o755 })
  })
  afterAll(() => { if (root.startsWith(path.join(os.tmpdir(), 'aicc-cli-lookup-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home whose rc files put the stand-in first on PATH and shadow its name. */
  function home(shadow: Shadow): string {
    const h = fs.mkdtempSync(path.join(root, 'home-'))
    const rc = `PATH="${bin}:$PATH"; export PATH\n${SHADOWS[shadow]}\n`
    for (const f of ['.profile', '.bash_profile', '.zshrc']) fs.writeFileSync(path.join(h, f), rc)
    return h
  }

  /** Run `text` under /bin/sh with only HOME, PATH and TERM; its output lines. */
  function run(text: string, h: string): string[] {
    const r = spawnSync('/bin/sh', ['-c', text], { env: { HOME: h, PATH: `${bin}:/usr/bin:/bin`, TERM: 'dumb' }, encoding: 'utf8', timeout: 30_000 })
    expect(r.error, 'the shell ran').toBeUndefined()
    return r.stdout.split('\n').filter((l) => l !== '')
  }

  /** The probe's reads, with the name shadowed in the exec too, and `S` the login shell. */
  function probeRun(shadow: Shadow, w: string, shell: string): string {
    return [
      'set -f',
      'N=n0; r() { echo "AICC-RESULT $N $*"; }',
      SHADOWS[shadow],
      w,
      cliPathRead('claude'),
      cliVersionRead('claude'),
      `v="$"; S=${shell}`,
      il,
      // The user's function still answers after the lookups (an alias is not read in a non-interactive bash).
      shadow === 'function' ? 'claude' : ':',
    ].join('\n')
  }

  for (const shadow of Object.keys(SHADOWS) as Shadow[]) {
    it(`a ${shadow} of the name: the bare lookup it replaced answers it, not a path (the case shadows for real)`, () => {
      const h = home(shadow)
      const bare = run(`${SHADOWS[shadow]}\ncommand -v claude`, h)
      expect(bare.join('\n')).not.toBe(path.join(bin, 'claude'))
      // In a login shell too.
      const shell = LOGIN_SHELLS.find(([n]) => n === 'bash')?.[1] ?? '/bin/sh'
      const viaIl = run(`"${shell}" -ilc "command -v claude" </dev/null 2>/dev/null`, h)
      expect(viaIl.join('\n')).not.toBe(path.join(bin, 'claude'))
    })

    for (const [name, shell] of LOGIN_SHELLS) {
      for (const [wName, w] of [['the probe\'s W', PROBE_W], ['W=command (no timeout there)', 'W=command']] as const) {
        it(`a ${shadow} of the name, ${name} as the login shell, ${wName}: the path and the version, from the exec and the -il run`, () => {
          const out = run(probeRun(shadow, w, shell), home(shadow))
          const want = path.join(bin, 'claude')
          expect(out).toContain(`AICC-RESULT n0 claude ${want}`)
          expect(out).toContain(`AICC-RESULT n0 claude-version ${VERSION}`)
          expect(out).toContain(`AICC-RESULT n0 il-claude ${want}`)
          expect(out).toContain(`AICC-RESULT n0 il-claude-version ${VERSION}`)
          if (shadow === 'function') expect(out[out.length - 1]).toBe('fn-version')
        })
      }
    }
  }

  it('the lookup it runs is one subshell, with its errors silenced', () => {
    expect(cliLookup('claude')).toBe('(unalias claude; unset -f claude; command -v claude) 2>/dev/null')
  })
})
