// HOST QUARANTINE: starts real processes (/bin/sh running the files, plugin and unsession scripts) and sets file modes in a temporary home. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D45): the session's plugin tree on a real /bin/sh, as a Linux or Mac machine runs it. The `files`
 * script writes the session's files flat, the `plugin` script then moves the four plugin files into the session folder's own
 * plugin/ tree, and the `unsession` script takes the whole folder away at the session's end:
 *
 *  - the tree is exactly .claude-plugin/plugin.json and skills/<name>/SKILL.md under the session folder's plugin/, each folder 0700
 *    and each file 0600, owned by the one that ran it, with the flat names gone and nothing else made;
 *  - a name outside the closed four is refused by the script itself (`bad-plugin-name`: the value's pattern is checked in the app,
 *    and the script does not trust it), a file missing from the session folder is refused (`plugin-file-missing`); a folder, or a
 *    link to one, where a file goes is refused (`file-is-a-folder`) and a link where a folder goes is refused
 *    (`plugin-folder-not-private`); a link where a file goes, or a dangling one, is replaced by the move, since rename does not follow
 *    it, and the file lands in the private 0700 tree; nothing outside the session folder is written;
 *  - run again, the files there are replaced (a Restart of the tab), and the unsession script removes the tree with the folder;
 *  - LEFT44 (c): a skill a later start of the tab is not sent is taken out of that tree, and the `homeskills` script puts the
 *    skills of a CLI that lists them only from its own folder there, touching no folder without the app's mark and writing
 *    through no link.
 *
 * Each run has only HOME and PATH. The homes are new folders in the CI runner's own temp folder (RUNNER_TEMP), as the stand-in's
 * test makes them (clip-stand-in-sh.test.ts): the scripts refuse a home under a folder others may write. On CI without RUNNER_TEMP
 * the file fails; elsewhere without it, it is skipped, and where there is no /bin/sh (Windows).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE, pluginFlatFiles } from '../../../src/main/canvas/canvas-plugin-text'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the plugin script\'s tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
const G = '0.1.0-aaaaaaaaaaaa'
const SID = 'rm0123456789abcdef0123456789abcd'
const ALL = PLUGIN_FLAT_NAMES.join(',')

function sh(args: string[], env: Record<string, string>, input = ''): { code: number | null; out: string; err: string } {
  // In the made home: a relative name in the arguments (`.codex`) is judged there.
  const r = spawnSync('/bin/sh', args, { env, cwd: env.HOME, input, encoding: 'utf8', timeout: 20_000 })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
const mode = (p: string): number => fs.statSync(p).mode & 0o777
const FILES = [{ name: 'settings.json', content: '{}\n' }, ...pluginFlatFiles('text')]
const layout = (files: ReadonlyArray<{ name: string; content: string }>): string => files.map((f) => `${f.name}:${Buffer.byteLength(f.content)}`).join(',')

describe.skipIf(!POSIX || !BASE)('the session\'s plugin tree on a real sh', () => {
  let root = ''
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(BASE, 'aicc-plugin-sh-'))
  })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-plugin-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home laid out as Add leaves it: the device folder, its marker and this build's helper folder. */
  function home(name: string) {
    const h = path.join(root, name)
    const device = path.join(h, '.aicc', D)
    fs.mkdirSync(path.join(device, 'helper', G), { recursive: true, mode: 0o700 })
    for (const f of [h, path.join(h, '.aicc'), device, path.join(device, 'helper'), path.join(device, 'helper', G)]) fs.chmodSync(f, 0o700)
    fs.writeFileSync(path.join(device, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
    const env = { HOME: h, PATH: '/usr/bin:/bin' }
    const files = (list = FILES) => sh(['-c', scriptText('files'), 'aicc', N, D, I, SID, layout(list), G, 'none'], env, list.map((f) => f.content).join(''))
    const plugin = (names: string, sid = SID) => sh(['-c', scriptText('plugin'), 'aicc', N, D, I, sid, names], env)
    const unsession = () => sh(['-c', scriptText('unsession'), 'aicc', N, D, I, SID], env)
    const skills = (names: string) => sh(['-c', scriptText('homeskills'), 'aicc', N, D, I, SID, '.codex', names], env)
    return { files, plugin, skills, unsession, home: h, session: path.join(device, 'sessions', SID) }
  }
  const ok = `AICC-RESULT ${N} end ok\n`
  const refused = (why: string): string => `AICC-RESULT ${N} end refused ${why}\n`
  /** Every path under `dir` with its mode, sorted. */
  const tree = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort().map((p) => `${p} ${mode(path.join(dir, p)).toString(8)}`)

  it('moves the four into plugin/: folders 0700, files 0600, the flat names gone, the text as it was sent', () => {
    const h = home('moves')
    expect(h.files().out).toBe(ok)
    const r = h.plugin(ALL)
    expect(r.out, r.err).toBe(ok)
    const plugin = path.join(h.session, 'plugin')
    expect(tree(plugin)).toEqual([
      '.claude-plugin 700', '.claude-plugin/plugin.json 600', 'skills 700',
      'skills/agent-canvas 700', 'skills/agent-canvas/SKILL.md 600',
      'skills/canvas-plan 700', 'skills/canvas-plan/SKILL.md 600',
      'skills/conductor-vision 700', 'skills/conductor-vision/SKILL.md 600',
    ])
    expect(mode(plugin)).toBe(0o700)
    for (const [flat, rel] of PLUGIN_TREE) {
      expect(fs.readFileSync(path.join(plugin, rel), 'utf8')).toBe(FILES.find((f) => f.name === flat)!.content)
      expect(fs.existsSync(path.join(h.session, flat)), `${flat} is moved`).toBe(false)
    }
    // The session's own settings stay where they are; nothing else is in the session folder.
    expect(fs.readdirSync(h.session).sort()).toEqual(['plugin', 'settings.json'])
  })

  it('a name outside the closed four is refused by the script, and nothing of it is moved; a missing file is refused', () => {
    const h = home('refuses')
    expect(h.files([...FILES, { name: 'evil.md', content: 'x' }]).out).toBe(ok)
    // A path is judged as any other name. It is written absolute and in the isolated temp folder: the test run's guard refuses a relative
    // path in an argument (it would resolve in the runner's real home), and that is its rule, not this script's.
    for (const names of ['evil.md', 'plugin.json,evil.md', path.join(os.tmpdir(), 'settings.json'), 'settings.json']) {
      const r = h.plugin(names)
      expect(r.out, `${names}: ${r.err}`).toContain('end refused bad-plugin-name')
    }
    // Every name is judged before any is moved, and no folder is made for a refused one.
    for (const flat of ['evil.md', 'settings.json', 'plugin.json']) expect(fs.existsSync(path.join(h.session, flat)), flat).toBe(true)
    expect(fs.existsSync(path.join(h.session, 'plugin'))).toBe(false)
    const missing = home('missing')
    expect(missing.files([FILES[0]]).out).toBe(ok)
    expect(missing.plugin('plugin.json').out).toBe(refused('plugin-file-missing'))
    // No session folder at all.
    expect(home('none').plugin(ALL).out).toBe(refused('no-session-folder'))
  })

  it('a folder or a link where the tree goes is refused, and no session id outside the closed shape is taken', () => {
    const h = home('places')
    expect(h.files().out).toBe(ok)
    // A folder where a file goes.
    fs.mkdirSync(path.join(h.session, 'plugin', '.claude-plugin', 'plugin.json'), { recursive: true, mode: 0o700 })
    fs.chmodSync(path.join(h.session, 'plugin'), 0o700)
    fs.chmodSync(path.join(h.session, 'plugin', '.claude-plugin'), 0o700)
    expect(h.plugin('plugin.json').out).toBe(refused('file-is-a-folder'))
    // A link where the plugin folder goes.
    const l = home('link')
    expect(l.files().out).toBe(ok)
    fs.mkdirSync(path.join(l.session, '..', 'elsewhere'), { mode: 0o700 })
    fs.symlinkSync(path.join(l.session, '..', 'elsewhere'), path.join(l.session, 'plugin'))
    const r = l.plugin(ALL)
    expect(r.out, r.err).toBe(refused('plugin-folder-not-private'))
    expect(fs.readdirSync(path.join(l.session, '..', 'elsewhere'))).toEqual([])
    expect(h.plugin(ALL, 'bad session!').out).toContain('end refused bad-session')
  })

  it('a link to a folder where a file goes is refused as a folder there, and nothing is written through it', () => {
    const h = home('linked-folder')
    expect(h.files().out).toBe(ok)
    const meta = path.join(h.session, 'plugin', '.claude-plugin')
    fs.mkdirSync(meta, { recursive: true, mode: 0o700 })
    fs.chmodSync(path.join(h.session, 'plugin'), 0o700)
    fs.chmodSync(meta, 0o700)
    const elsewhere = path.join(h.session, '..', 'elsewhere-folder')
    fs.mkdirSync(elsewhere, { mode: 0o700 })
    fs.symlinkSync(elsewhere, path.join(meta, 'plugin.json'))
    const r = h.plugin('plugin.json')
    expect(r.out, r.err).toBe(refused('file-is-a-folder'))
    expect(fs.readdirSync(elsewhere)).toEqual([])
  })

  it('a link or a dangling link where a file goes is replaced by the move, and nothing outside is written', () => {
    const h = home('linked-file')
    expect(h.files().out).toBe(ok)
    const plugin = path.join(h.session, 'plugin')
    const folders = ['.claude-plugin', 'skills', path.join('skills', 'agent-canvas')]
    for (const d of folders) fs.mkdirSync(path.join(plugin, d), { recursive: true, mode: 0o700 })
    for (const d of ['', ...folders]) fs.chmodSync(path.join(plugin, d), 0o700)
    const outside = path.join(h.session, '..', 'outside.txt')
    fs.writeFileSync(outside, 'kept\n')
    const gone = path.join(h.session, '..', 'gone.txt')
    const linked = path.join(plugin, '.claude-plugin', 'plugin.json')
    const dangling = path.join(plugin, 'skills', 'agent-canvas', 'SKILL.md')
    fs.symlinkSync(outside, linked)
    fs.symlinkSync(gone, dangling)
    const r = h.plugin(ALL)
    expect(r.out, r.err).toBe(ok)
    for (const file of [linked, dangling]) {
      expect(fs.lstatSync(file).isFile(), file).toBe(true)
      expect(mode(file), file).toBe(0o600)
    }
    expect(fs.readFileSync(outside, 'utf8')).toBe('kept\n')
    expect(fs.existsSync(gone)).toBe(false)
  })

  it('run again, the files there are replaced; the folder goes with the session at its end', () => {
    const h = home('again')
    expect(h.files().out).toBe(ok)
    expect(h.plugin(ALL).out).toBe(ok)
    const newer = FILES.map((f) => (f.name === 'sk-plan.md' ? { ...f, content: `${f.content}more\n` } : f))
    expect(h.files(newer).out).toBe(ok)
    expect(h.plugin(ALL).out).toBe(ok)
    expect(fs.readFileSync(path.join(h.session, 'plugin', 'skills', 'canvas-plan', 'SKILL.md'), 'utf8')).toBe(newer.find((f) => f.name === 'sk-plan.md')!.content)
    const r = h.unsession()
    expect(r.out, r.err).toBe(ok)
    expect(fs.existsSync(h.session)).toBe(false)
  })

  it('a skill a later start is not sent is taken out of the tree, and nothing else is', () => {
    const h = home('switched')
    expect(h.files().out).toBe(ok)
    expect(h.plugin(ALL).out).toBe(ok)
    const fewer = FILES.filter((f) => f.name !== 'sk-vision.md')
    expect(h.files(fewer).out).toBe(ok)
    const r = h.plugin('plugin.json,sk-canvas.md,sk-plan.md')
    expect(r.out, r.err).toBe(ok)
    const plugin = path.join(h.session, 'plugin')
    expect(fs.existsSync(path.join(plugin, 'skills', 'conductor-vision', 'SKILL.md'))).toBe(false)
    for (const name of ['agent-canvas', 'canvas-plan']) expect(fs.existsSync(path.join(plugin, 'skills', name, 'SKILL.md')), name).toBe(true)
  })

  const MARK = '.ai-code-conductor-skill'
  const SKILL_FILES = [{ name: 'settings.json', content: '{}\n' }, ...pluginFlatFiles('text').slice(1), { name: 'sk-mark', content: 'mark\n' }]
  const SKILL_NAMES = 'sk-canvas.md,sk-plan.md,sk-vision.md'

  it('homeskills: each skill into the CLI\'s own skills folder with the mark, private; `-` takes the app\'s away again', () => {
    const h = home('own-skills')
    expect(h.files(SKILL_FILES).out).toBe(ok)
    const r = h.skills(SKILL_NAMES)
    expect(r.out, r.err).toBe(ok)
    const dir = path.join(h.home, '.codex', 'skills')
    for (const [flat, rel] of PLUGIN_TREE.slice(1)) {
      const name = rel.split('/')[1]
      expect(fs.readFileSync(path.join(dir, name, 'SKILL.md'), 'utf8')).toBe(SKILL_FILES.find((f) => f.name === flat)!.content)
      expect(fs.readFileSync(path.join(dir, name, MARK), 'utf8')).toBe('mark\n')
      expect(mode(path.join(dir, name))).toBe(0o700)
      expect(mode(path.join(dir, name, 'SKILL.md'))).toBe(0o600)
    }
    // A file of the user's in one of them: the app's two go, the folder and the file stay.
    fs.writeFileSync(path.join(dir, 'canvas-plan', 'notes.txt'), 'mine\n')
    expect(h.skills('-').out).toBe(ok)
    expect(fs.readdirSync(dir)).toEqual(['canvas-plan'])
    expect(fs.readdirSync(path.join(dir, 'canvas-plan'))).toEqual(['notes.txt'])
  })

  it('homeskills: a folder without the mark and a link at a skill\'s name are never written or removed', () => {
    const h = home('user-skills')
    const dir = path.join(h.home, '.codex', 'skills')
    fs.mkdirSync(path.join(dir, 'agent-canvas'), { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dir, 'agent-canvas', 'SKILL.md'), 'mine\n')
    const elsewhere = path.join(h.home, 'elsewhere')
    fs.mkdirSync(elsewhere, { mode: 0o700 })
    fs.writeFileSync(path.join(elsewhere, MARK), 'mark\n')
    fs.writeFileSync(path.join(elsewhere, 'SKILL.md'), 'kept\n')
    fs.symlinkSync(elsewhere, path.join(dir, 'canvas-plan'))
    expect(h.files(SKILL_FILES).out).toBe(ok)
    for (const names of [SKILL_NAMES, '-']) {
      const r = h.skills(names)
      // What a start would have placed is said by its kind; taking away touches neither and says nothing.
      expect(r.out, r.err).toBe(names === '-' ? ok : `AICC-RESULT ${N} own skill\nAICC-RESULT ${N} linked skill\n${ok}`)
      expect(fs.readFileSync(path.join(dir, 'agent-canvas', 'SKILL.md'), 'utf8')).toBe('mine\n')
      expect(fs.readFileSync(path.join(elsewhere, 'SKILL.md'), 'utf8')).toBe('kept\n')
      expect(fs.readdirSync(elsewhere).sort()).toEqual([MARK, 'SKILL.md'].sort())
    }
  })

  it('homeskills: `-` takes the app\'s away with the app\'s own folder there gone', () => {
    const h = home('take-away')
    expect(h.files(SKILL_FILES).out).toBe(ok)
    expect(h.skills(SKILL_NAMES).out).toBe(ok)
    fs.rmSync(path.join(h.home, '.aicc'), { recursive: true, force: true })
    const r = h.skills('-')
    expect(r.out, r.err).toBe(ok)
    expect(fs.readdirSync(path.join(h.home, '.codex', 'skills'))).toEqual([])
  })

  it('homeskills: a skill file that cannot be removed keeps its mark, so a later run takes the folder', () => {
    const h = home('stuck-skill')
    expect(h.files(SKILL_FILES).out).toBe(ok)
    expect(h.skills(SKILL_NAMES).out).toBe(ok)
    const dir = path.join(h.home, '.codex', 'skills')
    // A folder where the skill file was: `rm -f` removes no folder, for any user.
    const stuck = path.join(dir, 'canvas-plan', 'SKILL.md')
    fs.rmSync(stuck)
    fs.mkdirSync(stuck, { mode: 0o700 })
    const r = h.skills('-')
    expect(r.out, r.err).toBe(`AICC-RESULT ${N} left skill\n${ok}`)
    expect(fs.readFileSync(path.join(dir, 'canvas-plan', MARK), 'utf8')).toBe('mark\n')
    expect(fs.readdirSync(dir)).toEqual(['canvas-plan'])
    fs.rmdirSync(stuck)
    expect(h.skills('-').out).toBe(ok)
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it('homeskills: a skill that cannot be placed keeps no skill that is not named from being taken away', () => {
    const h = home('cannot-place')
    expect(h.files(SKILL_FILES).out).toBe(ok)
    expect(h.skills(SKILL_NAMES).out).toBe(ok)
    const dir = path.join(h.home, '.codex', 'skills')
    // The first of the three cannot be written: a folder is where its file goes.
    const blocked = path.join(dir, 'agent-canvas', 'SKILL.md')
    fs.rmSync(blocked)
    fs.mkdirSync(blocked, { mode: 0o700 })
    expect(h.files(SKILL_FILES).out).toBe(ok)
    const r = h.skills('sk-canvas.md')
    expect(r.out, r.err).toBe(refused('cannot-place'))
    expect(fs.readdirSync(dir)).toEqual(['agent-canvas'])
  })

  it('homeskills: a linked skills folder is left alone and said so', () => {
    const h = home('linked-skills')
    const elsewhere = path.join(h.home, 'dotfiles')
    fs.mkdirSync(elsewhere, { mode: 0o700 })
    fs.mkdirSync(path.join(h.home, '.codex'), { mode: 0o700 })
    fs.symlinkSync(elsewhere, path.join(h.home, '.codex', 'skills'))
    expect(h.files(SKILL_FILES).out).toBe(ok)
    const r = h.skills(SKILL_NAMES)
    expect(r.out, r.err).toBe(`AICC-RESULT ${N} skills linked\n${ok}`)
    expect(fs.readdirSync(elsewhere)).toEqual([])
  })

  it('a start that asks for no plugin makes none: files alone write no plugin/ folder', () => {
    const h = home('none-asked')
    expect(h.files([FILES[0]]).out).toBe(ok)
    expect(fs.readdirSync(h.session)).toEqual(['settings.json'])
  })
})
