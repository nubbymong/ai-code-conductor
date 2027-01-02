// HOST QUARANTINE: starts the real /bin/sh, which runs the account and signout scripts over folders, links and files in temporary homes under the CI runner's own temp folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * #862: the `account` script gives an account's folder a second name, a link inside it to itself (`.claude` for Claude
 * Code), and never moves, copies or removes anything of the account. What is held here: a folder made before is the same
 * folder under both names; nothing is followed through a link; what is in the way of the name is left and the start
 * goes on, told so, as it is when the link cannot be made; an app that names no link, and any app's Sign out, work as
 * before.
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

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the account script\'s tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
const P = 'profile-work'

describe.skipIf(!POSIX || !BASE)('the account script gives an account\'s folder its second name, on a real sh (#862)', () => {
  let root = ''
  let count = 0
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-link-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-link-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A host user's home with their own `~/.claude` and this install's device folder. */
  function home() {
    const h = path.join(root, `h${++count}`)
    const own = path.join(h, '.claude')
    const account = path.join(h, '.aicc', 'accounts', P)
    for (const d of [h, own, path.join(own, 'projects'), path.join(h, '.aicc'), path.join(h, '.aicc', D)]) {
      fs.mkdirSync(d, { recursive: true })
      fs.chmodSync(d, 0o700)
    }
    fs.writeFileSync(path.join(h, '.aicc', D, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
    fs.writeFileSync(path.join(own, 'projects', 'kept.txt'), 'kept\n')
    fs.writeFileSync(path.join(own, 'CLAUDE.md'), 'mine\n')
    const run = (name: 'account' | 'signout', values: string[], first?: string) => {
      const r = spawnSync('/bin/sh', ['-c', scriptText(name), 'aicc', N, D, I, ...values], { env: { HOME: h, PATH: `${first ? `${first}:` : ''}/usr/bin:/bin` }, input: '', encoding: 'utf8', timeout: 30_000 })
      return { lines: (r.stdout ?? '').split('\n').filter((l) => l.startsWith(`AICC-RESULT ${N} `)).map((l) => l.slice(`AICC-RESULT ${N} `.length)), err: r.stderr ?? '' }
    }
    return {
      home: h, own, account,
      link: path.join(account, '.claude'),
      /** One `account` exec; `link` `-` is what an app that names none sends. */
      prepare: (mode: 'make' | 'refresh', link = '.claude', first?: string, firstRun = '-') => run('account', [P, mode, '.claude', 'projects,memory', 'CLAUDE.md', 'settings.json', 'keep', 'any', link, firstRun], first),
      signOut: () => run('signout', ['folder', P, 'CLAUDE_CONFIG_DIR', 'true', 'logout']),
      /** A folder signed in there before this change: made with no second name, its sign-in files in it. */
      signedInBefore() {
        expect(this.prepare('make', '-').lines).toEqual(['end ok'])
        fs.writeFileSync(path.join(account, '.claude.json'), '{"oauthAccount":{"emailAddress":"a@example.com"}}\n', { mode: 0o600 })
        fs.writeFileSync(path.join(account, '.credentials.json'), '{"claudeAiOauth":{"accessToken":"made-up"}}\n', { mode: 0o600 })
        fs.writeFileSync(path.join(account, 'settings.json'), '{"theme":"dark"}\n', { mode: 0o600 })
      },
    }
  }
  const FILES = ['.claude.json', '.credentials.json', 'settings.json', '.aicc-account'] as const
  /** The folder's entries, and each of its own files by its bytes and its inode. */
  const picture = (dir: string) => ({
    names: fs.readdirSync(dir).sort(),
    files: FILES.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8'), fs.statSync(path.join(dir, f)).ino]),
  })

  /** What `account` answers when the folder has its second name. */
  const NAMED = ['config-link ok', 'end ok']
  /** The entry `p` as it stands: its kind, its inode, and what it holds or leads to. */
  const entry = (p: string) => {
    const at = fs.lstatSync(p)
    const held = at.isSymbolicLink() ? fs.readlinkSync(p) : at.isDirectory() ? fs.readdirSync(p).sort().join(',') : fs.readFileSync(p, 'utf8')
    return [at.isSymbolicLink() ? 'link' : at.isDirectory() ? 'folder' : 'file', at.ino, held]
  }

  it('writes the first run mark only into a folder that has no file for it, as a setup token\'s start asks (2.1.3-beta.44)', () => {
    const h = home()
    const file = path.join(h.account, '.claude.json')
    expect(h.prepare('make', '-', undefined, '.claude.json:hasCompletedOnboarding').lines).toEqual(['end ok'])
    expect(fs.readFileSync(file, 'utf8')).toBe('{"hasCompletedOnboarding":true}\n')
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    fs.writeFileSync(file, '{"a":1}\n')
    expect(h.prepare('make', '-', undefined, '.claude.json:hasCompletedOnboarding').lines).toEqual(['end ok'])
    expect(fs.readFileSync(file, 'utf8')).toBe('{"a":1}\n')
  })

  it('a folder signed in before: one refresh, and it is the same folder under both names, every file of it in place', () => {
    const a = home()
    a.signedInBefore()
    const before = picture(a.account)
    expect(a.prepare('refresh').lines).toEqual(NAMED)
    expect(fs.readlinkSync(a.link)).toBe('.')
    expect(picture(a.account)).toEqual({ ...before, names: [...before.names, '.claude'].sort() })
    expect(picture(a.link).files).toEqual(before.files)
    // The shared folders are the user's own, by either name.
    expect(fs.realpathSync(path.join(a.link, 'projects', 'kept.txt'))).toBe(fs.realpathSync(path.join(a.own, 'projects', 'kept.txt')))
    // No second account folder, and nothing new beside it.
    expect(fs.readdirSync(path.join(a.home, '.aicc', 'accounts'))).toEqual([P])
  })

  it('a sign-in makes the folder with the name, and a second run changes nothing', () => {
    const a = home()
    expect(a.prepare('make').lines).toEqual(NAMED)
    expect(fs.readlinkSync(a.link)).toBe('.')
    const names = fs.readdirSync(a.account).sort()
    const link = entry(a.link)
    expect(a.prepare('refresh').lines).toEqual(NAMED)
    expect(fs.readdirSync(a.account).sort()).toEqual(names)
    expect(entry(a.link)).toEqual(link)
  })

  it('an app that names no link, as every version before did, finds the folder, leaves the name as it is and is told nothing of it', () => {
    const a = home()
    a.signedInBefore()
    expect(a.prepare('refresh').lines).toEqual(NAMED)
    const names = fs.readdirSync(a.account).sort()
    expect(a.prepare('refresh', '-').lines).toEqual(['end ok'])
    expect(a.prepare('make', '-').lines).toEqual(['end ok'])
    expect(fs.readdirSync(a.account).sort()).toEqual(names)
    expect(fs.readlinkSync(a.link)).toBe('.')
    expect(fs.readdirSync(path.join(a.home, '.aicc', 'accounts'))).toEqual([P])
  })

  // Whatever is not the app's own link under that name is the user's: the start goes on, told the name is taken.
  const IN_THE_WAY: ReadonlyArray<[string, (a: ReturnType<typeof home>) => void]> = [
    ['an empty folder', (a) => fs.mkdirSync(a.link)],
    ['a folder with something in it', (a) => { fs.mkdirSync(a.link); fs.writeFileSync(path.join(a.link, 'theirs'), 'x') }],
    ['a file', (a) => fs.writeFileSync(a.link, 'theirs')],
    ['a link to another folder', (a) => fs.symlinkSync(a.own, a.link)],
    ['a link to the folder by another spelling', (a) => fs.symlinkSync(a.account, a.link)],
    ['a link that leads nowhere', (a) => fs.symlinkSync(path.join(a.home, 'nowhere'), a.link)],
  ]
  for (const [what, put] of IN_THE_WAY) {
    it(`${what} of that name: nothing there is changed, moved or removed, and the start goes on, told the name is taken`, () => {
      const a = home()
      a.signedInBefore()
      put(a)
      const before = [entry(a.link), picture(a.account)]
      const own = fs.readdirSync(a.own).sort()
      for (const mode of ['refresh', 'make'] as const) expect(a.prepare(mode).lines, mode).toEqual(['config-link taken', 'end ok'])
      expect([entry(a.link), picture(a.account)]).toEqual(before)
      expect(fs.readdirSync(a.own).sort()).toEqual(own)
      expect(fs.readFileSync(path.join(a.own, 'CLAUDE.md'), 'utf8')).toBe('mine\n')
      expect(fs.existsSync(path.join(a.home, 'nowhere'))).toBe(false)
    })
  }

  // A read-only disk, no space left, a file system without links: `ln` fails for this one link. A stand-in `ln` first
  // on the PATH fails for it and runs the real one for every other.
  it('the link cannot be made: the start goes on, told so, at a launch and at a sign-in', () => {
    const tools = path.join(root, 'failing-ln')
    fs.mkdirSync(tools, { recursive: true })
    fs.writeFileSync(path.join(tools, 'ln'), '#!/bin/sh\n[ "$1" = -s ] && [ "$2" = . ] && { echo "ln: failed" >&2; exit 1; }\nexec /bin/ln "$@"\n', { mode: 0o755 })
    const a = home()
    a.signedInBefore()
    const before = picture(a.account)
    expect(a.prepare('refresh', '.claude', tools).lines).toEqual(['config-link failed', 'end ok'])
    expect(picture(a.account)).toEqual(before)
    expect(fs.existsSync(a.link)).toBe(false)
    // A sign-in still makes the folder and its shared links.
    const b = home()
    expect(b.prepare('make', '.claude', tools).lines).toEqual(['config-link failed', 'end ok'])
    expect(fs.readlinkSync(path.join(b.account, 'projects'))).toBe(path.join(b.own, 'projects'))
    expect(fs.existsSync(b.link)).toBe(false)
  })

  it('Sign out, the same script in every version, removes the folder and follows neither its name nor its shared links', () => {
    const a = home()
    a.signedInBefore()
    expect(a.prepare('refresh').lines).toEqual(NAMED)
    const r = a.signOut()
    expect(r.lines, r.err).toEqual([`out ${P} 0`, `removed ${P}`, 'end ok'])
    expect(fs.existsSync(a.account)).toBe(false)
    expect(fs.readFileSync(path.join(a.own, 'projects', 'kept.txt'), 'utf8')).toBe('kept\n')
    expect(fs.readFileSync(path.join(a.own, 'CLAUDE.md'), 'utf8')).toBe('mine\n')
  })
})
