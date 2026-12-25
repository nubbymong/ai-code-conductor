// HOST QUARANTINE: starts real shells (/bin/sh, and bash, dash, zsh, ash or a ksh where present) as login shells in a temporary home. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// 2.1.3-beta.44: a setup token reaches the program and not what the login shell's start-up files start. The launch text is run
// here by the machine's real shells, each with start-up files of the test's own that write whether they find a token. A made-up
// token, never printed: the programs print words only. It runs where those shells are: not on Windows.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { PLAIN_WRAPPER, tokenStartSpec } from '../../../src/main/remote-helper/session'

const SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/usr/bin/zsh', '/bin/dash', '/usr/bin/dash', '/bin/ash', '/bin/ksh', '/bin/mksh']
const here = process.platform === 'win32' ? [] : SHELLS.filter((s) => existsSync(s))
const STARTUP = ['.profile', '.bash_profile', '.bashrc', '.zshenv', '.zprofile', '.zshrc', '.zlogin', '.kshrc']
/** What the program says of what it was given: words only. */
const PROGRAM = [
  'case "${CLAUDE_CODE_OAUTH_TOKEN-}" in sk-ant-oat01-*) echo token-given ;; *) echo token-missing ;; esac',
  'echo "carrier:${AICC_SETUP_TOKEN-gone}" "outranking:${ANTHROPIC_API_KEY-gone}"',
  'if (true <&7) 2>/dev/null; then echo descriptor-open; else echo descriptor-shut; fi',
  'exit 7',
].join('; ')

let home = ''
afterEach(() => {
  if (home && basename(home).startsWith('ccc-handoff-')) rmSync(home, { recursive: true, force: true })
  home = ''
})

describe.skipIf(here.length === 0)('the launch of a setup token start, run by the login shell itself', () => {
  it.each(here)('%s: no start-up file\'s program finds the token; the program has it, its descriptor shut, its exit status kept', (shell) => {
    home = mkdtempSync(join(tmpdir(), 'ccc-handoff-'))
    const seen = join(home, 'seen')
    const look = `if env | grep -q '=sk-ant-oat01-'; then echo yes; else echo no; fi >> '${seen}'\n`
    for (const f of STARTUP) writeFileSync(join(home, f), look)
    const value = `sk-ant-oat01-${'Q7x_'.repeat(23)}AA`
    const spec = tokenStartSpec(
      { flavour: 'posix' },
      { argv: [shell, '-il', '-c', PLAIN_WRAPPER, '/bin/sh', '-c', PROGRAM], cwd: home, env: { HOME: home, ZDOTDIR: home, ENV: join(home, '.kshrc'), PATH: '/usr/local/bin:/usr/bin:/bin', ANTHROPIC_API_KEY: 'set-before' }, cols: 80, rows: 24 },
      { name: 'CLAUDE_CODE_OAUTH_TOKEN', value, clears: ['ANTHROPIC_API_KEY'], email: 'someone@example.com' },
    )
    expect(spec.argv.join(' ').includes(value)).toBe(false)
    let said = ''
    let code = 0
    try {
      said = execFileSync(spec.argv[0], spec.argv.slice(1), { cwd: home, env: spec.env, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 }).toString()
    } catch (err) {
      const e = err as { status?: number; stdout?: Buffer }
      code = e.status ?? -1
      said = e.stdout?.toString() ?? ''
    }
    expect(said.includes(value)).toBe(false)
    expect(said.split('\n').filter((l) => /^(token|carrier|descriptor)/.test(l))).toEqual(['token-given', 'carrier:gone outranking:gone', 'descriptor-shut'])
    expect(code).toBe(7)
    const found = readFileSync(seen, 'utf8').trim().split('\n')
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter((l) => l !== 'no')).toEqual([])
  })
})
