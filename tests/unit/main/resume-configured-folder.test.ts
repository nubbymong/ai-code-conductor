/**
 * Resume from the tab's own folder.
 *
 * Claude Code keeps a conversation's transcript under the folder the session
 * was LAUNCHED in, and the first folder the transcript records can already be a
 * subfolder of it. The exact check (resolveResumeLaunch) builds the transcript's
 * path from the recorded folder, so it looks in the wrong place, drops the
 * resume, and the tab opens without its conversation. resolveConfiguredFolderResume
 * is the next check: it looks for THIS conversation's transcript under the tab's
 * own configured folder, the app's own value, and never under any folder the
 * transcript names (the recorded folder is transcript content, not a trusted
 * value, and the launch folder also decides what the canvas serves).
 *
 * Pure: every file call is injected. Nothing is moved or copied.
 */
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { buildResumeTranscriptPath, resolveConfiguredFolderResume, type ResolveResumeLaunchDeps } from '../../../src/main/providers/claude/launch-command'
import { claudeProjectDirName } from '../../../src/main/logging/transcript-discovery'

// Absolute, cross-platform bases (a Windows path literal is not absolute on POSIX).
const HOME = path.join(os.tmpdir(), 'ccc-cfgres-home')
const PROJECTS_ROOT = path.join(HOME, '.claude', 'projects')
const REPO = path.join(os.tmpdir(), 'ccc-cfgres-repo')
const RECORDED = path.join(REPO, 'packages', 'app')
const UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const mangle = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, '-')
const transcriptOf = (cwd: string, uuid = UUID): string => path.join(PROJECTS_ROOT, mangle(cwd), `${uuid}.jsonl`)

function makeDeps(opts: {
  exists?: Iterable<string>
  files?: Iterable<string>
  mangle?: (cwd: string) => string
  ensureCompanionDir?: (projectDir: string, uuid: string) => void
} = {}): ResolveResumeLaunchDeps & { ensureCompanionDir: ReturnType<typeof vi.fn> } {
  const exists = new Set(opts.exists ?? [])
  const files = new Set(opts.files ?? [])
  return {
    existsSync: (p) => exists.has(p) || files.has(p),
    statSync: (p) => ({ isDirectory: () => !files.has(p) }),
    homedir: () => HOME,
    mangleCwdToProjectDir: opts.mangle ?? mangle,
    projectsRoot: PROJECTS_ROOT,
    ensureCompanionDir: vi.fn(opts.ensureCompanionDir),
  }
}

const target = (cwd = RECORDED, uuid = UUID) => ({ uuid, cwd })

describe('resolveConfiguredFolderResume: the transcript is in the tab\'s own folder', () => {
  it('the recorded subfolder still exists: resumes with the configured folder as the launch folder', () => {
    const deps = makeDeps({ exists: [REPO, RECORDED, transcriptOf(REPO)] })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toEqual({ resumeUuid: UUID, claudeCwd: path.resolve(REPO) })
  })

  it('the recorded subfolder is gone: the same', () => {
    const deps = makeDeps({ exists: [REPO, transcriptOf(REPO)] })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toEqual({ resumeUuid: UUID, claudeCwd: path.resolve(REPO) })
  })

  it('the transcript is in neither place: null, as today', () => {
    const deps = makeDeps({ exists: [REPO] })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toBeNull()
  })

  it('a conversation id that is not a conversation id: null, though a file of that name is there', () => {
    for (const bad of ['', 'not-a-uuid', `${UUID}; calc`, '../../etc/passwd', UUID.slice(1)]) {
      const deps = makeDeps({ exists: [REPO, transcriptOf(REPO, bad)] })
      expect(resolveConfiguredFolderResume({ uuid: bad, cwd: RECORDED }, REPO, deps), bad).toBeNull()
    }
    expect(resolveConfiguredFolderResume(undefined, REPO, makeDeps({ exists: [REPO, transcriptOf(REPO)] }))).toBeNull()
  })

  it('the configured folder is missing: null, with the transcript where the folder would have kept it', () => {
    const deps = makeDeps({ exists: [transcriptOf(REPO)] })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toBeNull()
  })

  it('the configured folder is a file, not a folder: null', () => {
    const deps = makeDeps({ files: [REPO, transcriptOf(REPO)] })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toBeNull()
  })

  it('a configured folder that is missing is never the home folder: the transcript home keeps for itself is not resumed for it', () => {
    const missing = path.join(os.tmpdir(), 'ccc-cfgres-gone')
    const deps = makeDeps({ exists: [HOME, transcriptOf(HOME)] })
    expect(resolveConfiguredFolderResume(target(path.join(missing, 'sub')), missing, deps)).toBeNull()
  })

  it('a tab configured to the home folder resumes what is stored there, however the home folder is named', () => {
    const deps = makeDeps({ exists: [HOME, transcriptOf(HOME)] })
    const want = { resumeUuid: UUID, claudeCwd: path.resolve(HOME) }
    expect(resolveConfiguredFolderResume(target(path.join(HOME, 'sub')), '~', deps)).toEqual(want)
    expect(resolveConfiguredFolderResume(target(path.join(HOME, 'sub')), undefined, deps)).toEqual(want)
    expect(resolveConfiguredFolderResume(target(path.join(HOME, 'sub')), '', deps)).toEqual(want)
    expect(resolveConfiguredFolderResume(target(path.join(HOME, 'sub')), '.', deps)).toEqual(want)
    expect(resolveConfiguredFolderResume(target(path.join(HOME, 'sub')), HOME, deps)).toEqual(want)
  })

  it('a leading ~ in the configured folder is the home folder\'s, as the launch spells it', () => {
    const sub = path.join(HOME, 'work')
    const deps = makeDeps({ exists: [sub, transcriptOf(sub)] })
    expect(resolveConfiguredFolderResume(target(), '~/work', deps)).toEqual({ resumeUuid: UUID, claudeCwd: path.resolve(sub) })
  })

  it('no folder is read from the recorded folder, and none above it: a transcript kept for an ancestor of it is not found', () => {
    const above = path.join(REPO, 'packages')
    const deps = makeDeps({ exists: [REPO, RECORDED, above, transcriptOf(above), transcriptOf(RECORDED)] })
    // The tab's own folder holds none of it: the recorded folder and its ancestors are not looked in.
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toBeNull()
    expect(deps.ensureCompanionDir).not.toHaveBeenCalled()
  })

  it('a folder name that would leave the projects folder is not followed', () => {
    const escaping = makeDeps({ exists: [REPO, path.resolve(PROJECTS_ROOT, '..', 'x', `${UUID}.jsonl`)], mangle: () => path.join('..', 'x') })
    expect(resolveConfiguredFolderResume(target(), REPO, escaping)).toBeNull()
  })

  it('reads and ensures the companion folder, and moves or copies nothing', () => {
    const touched = new Set<string>()
    const real = makeDeps({ exists: [REPO, transcriptOf(REPO)] })
    const deps = new Proxy(real, { get: (t, k) => { touched.add(String(k)); return Reflect.get(t, k) } })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).not.toBeNull()
    for (const name of touched) expect(['existsSync', 'statSync', 'homedir', 'mangleCwdToProjectDir', 'projectsRoot', 'ensureCompanionDir']).toContain(name)
    expect(real.ensureCompanionDir).toHaveBeenCalledWith(path.join(PROJECTS_ROOT, mangle(path.resolve(REPO))), UUID)
  })

  it('a companion folder that cannot be made does not drop a transcript that is there', () => {
    const deps = makeDeps({ exists: [REPO, transcriptOf(REPO)], ensureCompanionDir: () => { throw new Error('read-only') } })
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toEqual({ resumeUuid: UUID, claudeCwd: path.resolve(REPO) })
  })

  it('a failing file call fails closed, never throws', () => {
    const deps = makeDeps({ exists: [REPO, transcriptOf(REPO)] })
    deps.existsSync = () => { throw new Error('EPERM') }
    expect(resolveConfiguredFolderResume(target(), REPO, deps)).toBeNull()
  })
})

describe('resolveConfiguredFolderResume: the folder it returns names the transcript the launch binds', () => {
  it('on real folders: the launch path built for the returned folder is the transcript it found', () => {
    const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cfgres-real-')))
    try {
      const repo = path.join(base, 'repo')
      fs.mkdirSync(repo, { recursive: true })
      const projects = path.join(os.homedir(), '.claude', 'projects')
      const dir = path.join(projects, claudeProjectDirName(repo))
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${UUID}.jsonl`), `${JSON.stringify({ type: 'user', cwd: path.join(repo, 'sub') })}\n`)
      const out = resolveConfiguredFolderResume(
        { uuid: UUID, cwd: path.join(repo, 'sub') },
        repo,
        { existsSync: fs.existsSync, statSync: (p) => fs.statSync(p), homedir: os.homedir, mangleCwdToProjectDir: (c) => claudeProjectDirName(c), projectsRoot: projects, ensureCompanionDir: () => {} },
      )
      expect(out).toEqual({ resumeUuid: UUID, claudeCwd: repo })
      expect(buildResumeTranscriptPath(out!.claudeCwd, UUID)).toBe(path.join(dir, `${UUID}.jsonl`))
    } finally {
      fs.rmSync(path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(path.join(base, 'repo'))), { recursive: true, force: true })
      fs.rmSync(base, { recursive: true, force: true })
    }
  })
})
