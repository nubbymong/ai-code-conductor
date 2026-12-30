// HOST QUARANTINE: starts the real /bin/sh, which runs the host reads script with git over folders in temporary folders under the CI runner's own temp folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The host reads' followed reads on a real sh (macOS and Linux): a project's settings files read as Claude Code reads
 * them there. A link is followed, no owner is asked, up to 2 MiB; the repository root's local file too, and a root of
 * another user is said.
 *
 * The scripts refuse a home under a folder its group or others may write (scripts.ts CHECKS), so the test homes are new
 * folders in the CI runner's own temp folder (RUNNER_TEMP). On CI without it the file fails, never skips; elsewhere
 * without it, and where there is no /bin/sh (Windows), it is skipped.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { hostReadsInput, hostReadsOf } from '../../../src/main/remote-helper/session-files'
import { readScriptResult } from '../../../src/main/remote-helper/ssh-exec'
import type { RemoteHostRead } from '../../../src/main/providers/types'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the host reads\' tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
const READS: RemoteHostRead[] = [
  { from: 'cwd', path: '.claude/settings.json' },
  { from: 'cwd-followed', path: '.claude/settings.json' },
  { from: 'cwd-followed', path: '.claude/settings.local.json' },
  { from: 'checkout-followed', path: '.claude/settings.local.json' },
]
const BIG = `{"pad":"${'p'.repeat(300 * 1024)}"}`

describe.skipIf(!POSIX || !BASE)('the followed reads on a real sh', () => {
  let root = ''
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-followed-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-followed-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  let count = 0
  /** A home with this install's device folder, and a repository with a session folder below its root. */
  function setUp() {
    const base = path.join(root, `c${++count}`)
    const home = path.join(base, 'home')
    for (const d of [base, home, path.join(home, '.aicc'), path.join(home, '.aicc', D)]) {
      fs.mkdirSync(d, { recursive: true })
      fs.chmodSync(d, 0o700)
    }
    fs.writeFileSync(path.join(home, '.aicc', D, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
    const repo = path.join(base, 'repo')
    const sub = path.join(repo, 'sub')
    const other = path.join(base, 'other')
    for (const d of [sub, path.join(repo, '.claude'), other]) fs.mkdirSync(d, { recursive: true })
    const made = spawnSync('git', ['init', '-q', repo], { encoding: 'utf8', timeout: 20_000 })
    if (made.status !== 0) throw new Error(`git init: ${made.stderr}`)
    /** The `reads` script run over `cwd`, `tools` first on PATH when given; what each read came to. */
    const run = (cwd: string, tools?: string) => {
      const r = spawnSync('/bin/sh', ['-c', scriptText('reads'), 'aicc', N, D, I], {
        env: { HOME: home, PATH: tools ? `${tools}:/usr/bin:/bin` : '/usr/bin:/bin' }, input: hostReadsInput(cwd, READS), encoding: 'utf8', timeout: 20_000, maxBuffer: 64 * 1024 * 1024,
      })
      const result = readScriptResult(r.stdout ?? '', N)
      expect(result?.ok, r.stderr ?? '').toBe(true)
      const answer = hostReadsOf(result, READS)
      return { contents: answer.files.map((f) => f.content), skipped: answer.skipped.map((s) => `${s.read.from} ${s.read.path} ${s.why}`) }
    }
    return { base, home, repo, sub, other, run }
  }

  it('reads a linked settings file through its link, one of 300 KiB, and the repository root\'s local file', () => {
    const t = setUp()
    fs.writeFileSync(path.join(t.other, 'settings.json'), '{"apiKeyHelper":"x"}', { mode: 0o666 })
    fs.symlinkSync(t.other, path.join(t.sub, '.claude'))
    fs.writeFileSync(path.join(t.other, 'settings.local.json'), BIG)
    fs.writeFileSync(path.join(t.repo, '.claude', 'settings.local.json'), '{"root":true}')
    const r = t.run(t.sub)
    expect(r.contents).toEqual([null, '{"apiKeyHelper":"x"}', BIG, '{"root":true}'])
    expect(r.skipped).toEqual(['cwd .claude/settings.json link'])
  })

  it('says a file over 2 MiB was not taken', () => {
    const t = setUp()
    fs.mkdirSync(path.join(t.sub, '.claude'))
    fs.writeFileSync(path.join(t.sub, '.claude', 'settings.local.json'), 'q'.repeat(2 * 1024 * 1024 + 1))
    const r = t.run(t.sub)
    expect(r.skipped).toEqual(['cwd-followed .claude/settings.local.json size'])
  })

  it('says a repository root of another user, and reads nothing of it', () => {
    const t = setUp()
    fs.writeFileSync(path.join(t.repo, '.claude', 'settings.local.json'), '{"root":true}')
    const tools = path.join(t.base, 'tools')
    fs.mkdirSync(tools)
    const top = fs.realpathSync(t.repo)
    fs.writeFileSync(path.join(tools, 'ls'), `#!/bin/sh\nfor a; do last=$a; done\ncase "$last" in '${top}') echo "drwxr-xr-x 2 424242 424242 64 Jan 1 00:00 $last"; exit 0;; esac\nexec /bin/ls "$@"\n`, { mode: 0o755 })
    const r = t.run(t.sub, tools)
    expect(r.contents[3]).toBeNull()
    expect(r.skipped).toEqual(['checkout-followed .claude/settings.local.json owner'])
  })

  it('reads the home folder\'s own files when it is the session folder, which the other project reads do not', () => {
    const t = setUp()
    fs.mkdirSync(path.join(t.home, '.claude'))
    fs.writeFileSync(path.join(t.home, '.claude', 'settings.json'), '{"home":true}')
    const r = t.run(t.home)
    expect(r.contents).toEqual([null, '{"home":true}', null, null])
    expect(r.skipped).toEqual([])
  })
})
