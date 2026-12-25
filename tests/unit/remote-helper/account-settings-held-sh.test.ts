// HOST QUARANTINE: starts the real /bin/sh, which runs the account script with sha256sum, shasum or openssl over files in temporary folders under the CI runner's own temp folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * ADR-068 on another machine: the `account` script writes an account's settings file, or removes it, only when the file
 * is still what the app read before it made the new one. The values it takes are the file's SHA-256, `-` for no file,
 * and `any` for a file that is the app's own copy (Claude Code's).
 *
 * The scripts refuse a home under a folder its group or others may write (scripts.ts CHECKS), so the test homes are new
 * folders in the CI runner's own temp folder (RUNNER_TEMP). On CI without it the file fails, never skips; elsewhere
 * without it, and where there is no /bin/sh (Windows), it is skipped.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { hostReadsInput } from '../../../src/main/remote-helper/session-files'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the account script\'s tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
const P = 'codex-abc123'
const NEW = 'model = "new"\n'
const OLD = 'model = "old"\n'
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

describe.skipIf(!POSIX || !BASE)('the account script writes only over the settings file that was read, on a real sh', () => {
  let root = ''
  let count = 0
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-held-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-held-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home with this install's device folder and one account folder of it, its settings file holding `file` (null: none). */
  function home(file: string | null, tools?: string) {
    const h = path.join(root, `h${++count}`)
    const account = path.join(h, '.aicc', 'accounts', P)
    for (const d of [h, path.join(h, '.aicc'), path.join(h, '.aicc', D), path.join(h, '.aicc', 'accounts'), account]) {
      fs.mkdirSync(d, { recursive: true })
      fs.chmodSync(d, 0o700)
    }
    fs.writeFileSync(path.join(h, '.aicc', D, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
    fs.writeFileSync(path.join(account, '.aicc-account'), `aicc-account 1 ${P} ${I}\n`)
    const settings = path.join(account, 'config.toml')
    if (file !== null) fs.writeFileSync(settings, file, { mode: 0o600 })
    return {
      home: h, account, settings,
      /** One `account refresh`: `text` to write (null: remove), over a file that must still be `held`. */
      run(held: string, text: string | null = NEW) {
        const r = spawnSync('/bin/sh', ['-c', scriptText('account'), 'aicc', N, D, I, P, 'refresh', '.third', 'sessions', 'AGENTS.md', 'config.toml', String(text === null ? 0 : Buffer.byteLength(text)), held, '-', '-'],
          { env: { HOME: h, PATH: tools ? `${tools}:/usr/bin:/bin` : '/usr/bin:/bin' }, input: text ?? '', encoding: 'utf8', timeout: 20_000 })
        const lines = (r.stdout ?? '').split('\n').filter((l) => l.startsWith(`AICC-RESULT ${N} `)).map((l) => l.slice(`AICC-RESULT ${N} `.length))
        return { code: r.status, lines, err: r.stderr ?? '' }
      },
      read: (): string | null => (fs.existsSync(settings) ? fs.readFileSync(settings, 'utf8') : null),
      /** A staged file the script left behind. */
      staged: (): string[] => fs.readdirSync(account).filter((n) => n.startsWith('.config.toml.')),
    }
  }

  const wrote = (r: { code: number | null; lines: string[]; err: string }) => {
    expect(r.code, r.err).toBe(0)
    expect(r.lines, r.err).toEqual(['end ok'])
  }
  const left = (r: { code: number | null; lines: string[]; err: string }) => {
    expect(r.code, r.err).toBe(0)
    expect(r.lines, r.err).toEqual(['settings changed', 'end ok'])
  }

  it('writes over the file that was read, and where none was read and none is there', () => {
    const a = home(OLD)
    wrote(a.run(sha(OLD)))
    expect(a.read()).toBe(NEW)
    expect(a.staged()).toEqual([])
    const b = home(null)
    wrote(b.run('-'))
    expect(b.read()).toBe(NEW)
    const c = home('')
    wrote(c.run(sha('')))
    expect(c.read()).toBe(NEW)
  })

  it('leaves a file that changed since it was read, one that was expected absent, and writes none where one was expected, with no staged file left', () => {
    const changed = home('model = "another"\n')
    left(changed.run(sha(OLD)))
    expect(changed.read()).toBe('model = "another"\n')
    expect(changed.staged()).toEqual([])
    const there = home(OLD)
    left(there.run('-'))
    expect(there.read()).toBe(OLD)
    expect(there.staged()).toEqual([])
    const gone = home(null)
    left(gone.run(sha(OLD)))
    expect(gone.read()).toBeNull()
    expect(gone.staged()).toEqual([])
  })

  it('a link where the settings file goes is never written through, also one that leads nowhere', () => {
    for (const held of ['-', sha(OLD)]) {
      const a = home(null)
      const target = path.join(a.home, 'elsewhere.toml')
      if (held !== '-') fs.writeFileSync(target, OLD)
      fs.symlinkSync(target, a.settings)
      left(a.run(held))
      expect(fs.lstatSync(a.settings).isSymbolicLink()).toBe(true)
      expect(fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null).toBe(held === '-' ? null : OLD)
      expect(a.staged()).toEqual([])
    }
  })

  it('removes the file only when it is still what was read', () => {
    const a = home(OLD)
    left(a.run(sha(NEW), null))
    expect(a.read()).toBe(OLD)
    wrote(a.run(sha(OLD), null))
    expect(a.read()).toBeNull()
  })

  it('`any`, a file that is the app\'s own copy, is written whatever it holds, as before', () => {
    const a = home('something else\n')
    wrote(a.run('any'))
    expect(a.read()).toBe(NEW)
    wrote(a.run('any', null))
    expect(a.read()).toBeNull()
  })

  it('the read that comes first says of a file it cannot read that it is there, never that it is empty', () => {
    if (process.getuid?.() === 0) return // root reads every file
    const a = home(OLD)
    fs.chmodSync(a.settings, 0o000)
    const input = hostReadsInput(a.home, [{ from: 'home', path: `.aicc/accounts/${P}/config.toml` }, { from: 'home', path: '.third/config.toml' }], 'posix')
    const r = spawnSync('/bin/sh', ['-c', scriptText('reads'), 'aicc', N, D, I], { env: { HOME: a.home, PATH: '/usr/bin:/bin' }, input, encoding: 'utf8', timeout: 20_000 })
    fs.chmodSync(a.settings, 0o600)
    expect(r.stdout, r.stderr).toContain(`AICC-RESULT ${N} f0 skip mode\n`)
    // One that is not there is said nothing of.
    expect(r.stdout).not.toContain(`AICC-RESULT ${N} f1 `)
  })

  it('a read that ends short, or a file whose size cannot be told, is skipped as `mode`, never taken for the whole file', () => {
    const standIns = (tools: Record<string, string>): string => {
      const dir = path.join(root, `tools${++count}`)
      fs.mkdirSync(dir)
      for (const [name, body] of Object.entries(tools)) fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
      return dir
    }
    const a = home(OLD)
    const input = hostReadsInput(a.home, [{ from: 'home', path: `.aicc/accounts/${P}/config.toml` }], 'posix')
    // od gives the first two bytes and fails; wc gives no size (its line count, which the checks use, stays the real one);
    // wc says 0 and fails, as GNU wc does when its read fails, and od gives nothing, so that 0 bytes would match.
    for (const tools of [
      standIns({ od: 'printf " 6d 6f\\n"; exit 1' }),
      standIns({ wc: '[ "$1" = -c ] && exit 1\nexec /usr/bin/wc "$@"' }),
      standIns({ wc: '[ "$1" = -c ] && { echo 0; exit 1; }\nexec /usr/bin/wc "$@"', od: 'exit 1' }),
    ]) {
      const r = spawnSync('/bin/sh', ['-c', scriptText('reads'), 'aicc', N, D, I], { env: { HOME: a.home, PATH: `${tools}:/usr/bin:/bin` }, input, encoding: 'utf8', timeout: 20_000 })
      expect(r.stdout, r.stderr).toContain(`AICC-RESULT ${N} f0 skip mode\n`)
      expect(r.stdout, r.stderr).not.toContain(`AICC-RESULT ${N} f0 ok`)
    }
  })

  it('a hash tool that prints in another way writes nothing', () => {
    const tools = path.join(root, `tools${++count}`)
    fs.mkdirSync(tools)
    fs.writeFileSync(path.join(tools, 'sha256sum'), `#!/bin/sh\necho "SHA256 ($1) = ${sha(OLD)}"\n`, { mode: 0o755 })
    const a = home(OLD, tools)
    left(a.run(sha(OLD)))
    expect(a.read()).toBe(OLD)
  })
})
