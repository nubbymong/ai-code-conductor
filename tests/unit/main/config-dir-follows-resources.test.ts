// HOST QUARANTINE: plants junctions in a real temp folder. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The CONFIG folder follows a Resources folder chosen at
 * first-run setup, and a first session an earlier build left in the default
 * folder is recovered once.
 *
 * Smoke row U4 (2.1.3-beta.21): a user who chose their own Resources folder at
 * first run had that whole session written to the default folder's CONFIG
 * (config-manager kept the CONFIG folder it resolved at start), while every
 * later start read the chosen folder's empty CONFIG. The next start, an update
 * included, ran the walkthrough again, showed no What's New, and checked for
 * updates on the stable channel although the user was on beta.
 *
 * The REAL data-paths, config-manager and config-dir-follow run here, on real
 * temp folders, as two or more "starts" (vi.resetModules between them; the
 * disk and the registry stand-in carry over, as they do between real starts).
 * Stubbed: the registry (a Map: no reg.exe, no settings file), the default
 * data folder's base (a temp folder: never the real LOCALAPPDATA or home), and
 * the folder hardening (no ACL is changed: these are plain mkdir and an
 * exclusive write then rename, as the real helpers do for these paths).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'fs'
import { join, resolve, sep } from 'path'
import { tmpdir } from 'os'

const h = vi.hoisted(() => ({
  registry: new Map<string, string>(),
  /** The base the default data folder is made from (LOCALAPPDATA on Windows, home elsewhere). */
  base: '',
  /** A folder whose CONFIG cannot be made (a drive not attached yet). */
  unreachable: '',
  /** A dev or end-to-end root, when a test wants one. */
  devRoot: undefined as string | undefined,
  hardened: [] as string[],
  /** This start's data-paths module (see the setup-handlers mock). */
  paths: null as null | { getResourcesDirectory(): string; getDataDirectory(): string },
}))

vi.mock('../../../src/main/registry', () => ({
  readRegistry: (name: string) => h.registry.get(name) ?? null,
  writeRegistry: (name: string, value: string) => { h.registry.set(name, value); return true },
  migrateRegistryKeys: () => {},
}))
vi.mock('../../../src/main/dev-data-root', () => ({
  devDataRoot: () => h.devRoot,
  runsFromAppArchive: () => true,
  fullLocalAppData: () => h.base,
}))
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const homedir = () => h.base
  return { ...real, default: { ...real, homedir }, homedir }
})
vi.mock('../../../src/main/account-profiles', async () => {
  const fs = await import('fs')
  return {
    atomicWriteSecure: (file: string, data: string, mode?: number) => {
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data, mode != null ? { flag: 'wx', mode } : { flag: 'wx' })
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => {
      if (h.unreachable && dir.startsWith(h.unreachable)) {
        const err = new Error(`ENOENT: no such file or directory, mkdir '${dir}'`) as NodeJS.ErrnoException
        err.code = 'ENOENT'
        throw err
      }
      fs.mkdirSync(dir, { recursive: true })
    },
    hardenCredentialDir: () => {},
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: (file: string) => { h.hardened.push(file) },
  }
})
// config-manager reads the resources folder through setup-handlers' re-export;
// here that is the real data-paths of the current start, as in the app. Asked
// through `h` at each call: a mock factory's result outlives vi.resetModules,
// so one that captured a data-paths module would keep the first start's.
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.paths!.getResourcesDirectory(),
  getDataDirectory: () => h.paths!.getDataDirectory(),
  registerSetupHandlers: () => {},
}))

const VERSION = '2.1.3-beta.22'
const SECRET = 'a'.repeat(64)

let root = ''
let chosen = ''

/** One start of the app: fresh modules over the same disk and registry. */
async function start() {
  vi.resetModules()
  const paths = await import('../../../src/main/data-paths')
  h.paths = paths
  const config = await import('../../../src/main/config-manager')
  const follow = await import('../../../src/main/config-dir-follow')
  return { paths, config, follow }
}

function writeJson(dir: string, name: string, value: unknown): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), JSON.stringify(value))
}
function readJson(dir: string, name: string): unknown {
  return JSON.parse(readFileSync(join(dir, name), 'utf8'))
}

/** The disk as a build before this fix left it: the registry names the chosen
 *  folders, and the first session's files are in the default folder's CONFIG. */
async function asAnEarlierBuildLeftIt(files: Record<string, unknown>) {
  const first = await start()
  const defaultData = first.paths.getDataDirectory()
  const defaultConfig = join(first.paths.getResourcesDirectory(), 'CONFIG')
  for (const [name, value] of Object.entries(files)) writeJson(defaultConfig, name, value)
  h.registry.set('DataDirectory', defaultData)
  h.registry.set('ResourcesDirectory', chosen)
  return { defaultConfig }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ccc-cfg-follow-'))
  h.base = join(root, 'local')
  mkdirSync(h.base, { recursive: true })
  chosen = join(root, 'chosen', 'resources')
  h.registry.clear()
  h.unreachable = ''
  h.devRoot = undefined
  h.hardened.length = 0
  h.paths = null
})
afterEach(() => {
  vi.resetModules()
  h.paths = null
  // Only ever this test's own temp folder.
  if (root && root.startsWith(tmpdir() + sep) && root.includes('ccc-cfg-follow-')) {
    rmSync(root, { recursive: true, force: true })
  }
  root = ''
})

describe('the CONFIG folder follows a Resources folder chosen at first run', () => {
  // The ticket's unit test. Mutation to prove this can fail: cache getConfigDir's
  // first answer again (config-manager.ts) -- the second assertion then still
  // names the default folder.
  it('names the chosen folder as soon as it is set', async () => {
    const { paths, config } = await start()
    const atStart = paths.getResourcesDirectory()
    expect(config.getConfigDir()).toBe(join(atStart, 'CONFIG'))
    expect(paths.setResourcesDirectory(chosen)).toBe(true)
    expect(config.getConfigDir()).toBe(join(chosen, 'CONFIG'))
  })

  // Mutation to prove this can fail: cache getConfigDir again (the settings and
  // app-meta then land in the default folder), or make carryOverAtChoice return
  // at once (the Conductor secret start-up minted before the choice is then not
  // in the chosen folder). Both are checked on disk at the end of the first
  // start: at the second, recoverFirstRunConfig would also bring the files
  // across, which would hide either fault.
  it('a first run\'s settings saved after the choice are read back at the next start, with lastSeenVersion and the beta channel', async () => {
    // Start 1, a fresh install.
    let s = await start()
    s.follow.followResourcesDirectoryChanges()
    const defaultConfig = s.config.getConfigDir()
    // Start-up writes before the setup screen is answered (the Conductor secret does).
    expect(s.config.saveConfig('conductorSecret', { secret: SECRET, v: 3 })).toBe(true)
    expect(existsSync(join(defaultConfig, 'conductor-secret.json'))).toBe(true)

    // The setup screen's folder step: the data folder kept, a Resources folder chosen.
    expect(s.paths.setDataDirectory(s.paths.getDataDirectory())).toBe(true)
    expect(s.paths.setResourcesDirectory(chosen)).toBe(true)

    // The carry-over ran inside setResourcesDirectory, before the screen is answered.
    const toConfig = join(chosen, 'CONFIG')
    expect(existsSync(join(toConfig, 'conductor-secret.json'))).toBe(true)
    expect(readJson(toConfig, 'conductor-secret.json')).toEqual({ secret: SECRET, v: 3 })

    // The window loads its settings, then the walkthrough saves them: a beta
    // build keeps the beta channel, and the finish stamps lastSeenVersion.
    s.config.loadAllConfig()
    expect(s.config.saveConfig('settings', { updateChannel: 'beta', theme: 'dark' })).toBe(true)
    expect(s.config.saveConfig('appMeta', { setupVersion: VERSION, lastSeenVersion: VERSION, lastRunVersion: VERSION })).toBe(true)
    expect(readJson(toConfig, 'settings.json')).toEqual({ updateChannel: 'beta', theme: 'dark' })
    expect(existsSync(join(defaultConfig, 'settings.json'))).toBe(false)

    // Start 2: the next launch, an update included.
    s = await start()
    s.follow.recoverFirstRunConfig()
    expect(s.config.getConfigDir()).toBe(join(chosen, 'CONFIG'))
    const loaded = s.config.loadAllConfig()
    expect(loaded.needsMigration).toBe(false)
    expect(loaded.data.settings).toMatchObject({ updateChannel: 'beta' })
    expect(loaded.data.appMeta).toMatchObject({ lastSeenVersion: VERSION })
    // The secret minted before the choice came along, so this start keeps it.
    expect(s.config.readConfig('conductorSecret')).toEqual({ secret: SECRET, v: 3 })
    // A secret copy is made owner-only again.
    expect(h.hardened).toContain(join(chosen, 'CONFIG', 'conductor-secret.json'))
    // The default folder is left as it was, plus the note.
    expect(readJson(defaultConfig, 'conductor-secret.json')).toEqual({ secret: SECRET, v: 3 })
    expect(existsSync(join(defaultConfig, s.follow.COPIED_NOTE_NAME))).toBe(true)
  })

  // Mutation to prove this can fail: drop COPYFILE_EXCL (the chosen folder's
  // own secret and settings are then replaced by the default folder's).
  it('a chosen folder already in use keeps its own files; only what it lacks is carried over', async () => {
    // A new computer pointed at an existing Resources folder.
    writeJson(join(chosen, 'CONFIG'), 'conductor-secret.json', { secret: 'b'.repeat(64), v: 3 })
    writeJson(join(chosen, 'CONFIG'), 'settings.json', { updateChannel: 'beta', theme: 'mine' })

    const s = await start()
    s.follow.followResourcesDirectoryChanges()
    const defaultConfig = s.config.getConfigDir()
    s.config.saveConfig('conductorSecret', { secret: SECRET, v: 3 })
    s.config.saveConfig('settings', { updateChannel: 'stable' })
    writeJson(defaultConfig, 'model-pricing.json', { fetched: true })

    expect(s.paths.setResourcesDirectory(chosen)).toBe(true)

    const toConfig = join(chosen, 'CONFIG')
    expect(readJson(toConfig, 'conductor-secret.json')).toEqual({ secret: 'b'.repeat(64), v: 3 })
    expect(readJson(toConfig, 'settings.json')).toEqual({ updateChannel: 'beta', theme: 'mine' })
    expect(existsSync(join(toConfig, 'model-pricing.json'))).toBe(true)
    expect(readJson(toConfig, 'model-pricing.json')).toEqual({ fetched: true })
  })

  // Mutation to prove this can fail: run afterMove BEFORE the carry-over.
  it('a store that follows the move reads the new folder, after the carry-over', async () => {
    const s = await start()
    let seen: unknown = 'not called'
    s.follow.followResourcesDirectoryChanges(() => { seen = s.config.readConfig('cloudAgents') })
    writeJson(s.config.getConfigDir(), 'cloud-agents.json', [{ id: 'made-before-the-choice' }])
    expect(s.paths.setResourcesDirectory(chosen)).toBe(true)
    expect(seen).toEqual([{ id: 'made-before-the-choice' }])
  })

  // Mutation to prove this can fail: carry over from the previous folder at
  // every change, as before (the second choice then gets the first one's
  // settings and secret, and the first one gets the note); or add nothing to an
  // existing note (it then names only the first choice); or put back the note's
  // earlier header, which spoke of one folder only.
  it('going Back and choosing again copies from the folder the run started with, never from the one gone back from', async () => {
    // The first choice: another computer's Resources folder, still in use there.
    const other = join(root, 'other', 'resources')
    const otherConfig = join(other, 'CONFIG')
    writeJson(otherConfig, 'conductor-secret.json', { secret: 'b'.repeat(64), v: 3 })
    writeJson(otherConfig, 'settings.json', { updateChannel: 'stable', theme: 'theirs' })

    const s = await start()
    s.follow.followResourcesDirectoryChanges()
    const defaultConfig = s.config.getConfigDir()
    expect(s.config.saveConfig('conductorSecret', { secret: SECRET, v: 3 })).toBe(true)

    expect(s.paths.setResourcesDirectory(other)).toBe(true)
    // Back on the setup screen, and a second choice.
    expect(s.paths.setResourcesDirectory(chosen)).toBe(true)

    const toConfig = join(chosen, 'CONFIG')
    // What start-up wrote came from the folder the run started with...
    expect(readJson(toConfig, 'conductor-secret.json')).toEqual({ secret: SECRET, v: 3 })
    // ...and nothing came from the folder gone back from, which gets no note.
    expect(existsSync(join(toConfig, 'settings.json'))).toBe(false)
    expect(existsSync(join(otherConfig, s.follow.COPIED_NOTE_NAME))).toBe(false)
    expect(readJson(otherConfig, 'settings.json')).toEqual({ updateChannel: 'stable', theme: 'theirs' })
    // The starting folder's note names both folders its files went to, under a
    // header that speaks of each of them.
    const note = readFileSync(join(defaultConfig, s.follow.COPIED_NOTE_NAME), 'utf8')
    expect(note).toContain(otherConfig)
    expect(note).toContain(toConfig)
    expect(note).toContain('into each CONFIG folder named below')
  })
})

describe('a first session an earlier build left in the default folder is recovered once', () => {
  // Mutation to prove this can fail: make recoverFirstRunConfig return at once.
  it('the next start copies it into the chosen folder: lastSeenVersion and the beta channel come back', async () => {
    const { defaultConfig } = await asAnEarlierBuildLeftIt({
      'settings.json': { updateChannel: 'beta' },
      'app-meta.json': { setupVersion: '2.1.3-beta.20', lastSeenVersion: '2.1.3-beta.20' },
      'conductor-secret.json': { secret: SECRET, v: 3 },
    })
    // The chosen CONFIG as the installer left it: there, and empty.
    mkdirSync(join(chosen, 'CONFIG'), { recursive: true })

    const s = await start()
    expect(s.config.getConfigDir()).toBe(join(chosen, 'CONFIG'))
    expect(s.follow.recoverFirstRunConfig().sort()).toEqual(['app-meta.json', 'conductor-secret.json', 'settings.json'])
    const loaded = s.config.loadAllConfig()
    expect(loaded.needsMigration).toBe(false)
    expect(loaded.data.settings).toMatchObject({ updateChannel: 'beta' })
    expect(loaded.data.appMeta).toMatchObject({ lastSeenVersion: '2.1.3-beta.20' })
    // Never deleted: the default folder keeps every file, plus the note.
    expect(readdirSync(defaultConfig).sort()).toEqual(
      ['app-meta.json', 'conductor-secret.json', s.follow.COPIED_NOTE_NAME, 'settings.json'].sort(),
    )
    expect(readJson(defaultConfig, 'settings.json')).toEqual({ updateChannel: 'beta' })
  })

  // Mutation to prove this can fail: drop COPYFILE_EXCL.
  it('a file the chosen folder already has is never replaced (it is the newer one)', async () => {
    await asAnEarlierBuildLeftIt({
      'settings.json': { updateChannel: 'beta' },
      'app-meta.json': { lastSeenVersion: '2.1.3-beta.20' },
    })
    // A second start on the earlier build wrote its own settings there.
    writeJson(join(chosen, 'CONFIG'), 'settings.json', { updateChannel: 'stable', theme: 'light' })

    const s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual(['app-meta.json'])
    expect(readJson(join(chosen, 'CONFIG'), 'settings.json')).toEqual({ updateChannel: 'stable', theme: 'light' })
    expect(readJson(join(chosen, 'CONFIG'), 'app-meta.json')).toEqual({ lastSeenVersion: '2.1.3-beta.20' })
  })

  // Mutation to prove this can fail: leave no note (writeCopiedNote answers
  // 'written' without writing it); the second start then copies the old file again.
  it('runs once: a file removed from the chosen folder later does not come back', async () => {
    await asAnEarlierBuildLeftIt({
      'settings.json': { updateChannel: 'beta' },
      'cloud-agents.json': [{ id: 'old' }],
    })
    let s = await start()
    expect(s.follow.recoverFirstRunConfig().sort()).toEqual(['cloud-agents.json', 'settings.json'])
    unlinkSync(join(chosen, 'CONFIG', 'cloud-agents.json'))

    s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(chosen, 'CONFIG', 'cloud-agents.json'))).toBe(false)
  })

  // Mutation to prove this can fail: copy whatever the note's write answers (call
  // writeCopiedNote without checking for 'written'); the old settings file is
  // then copied into the chosen folder, at this start and at every later one.
  it('a note that cannot be written fresh stops the recovery: nothing is copied, at this start or the next', async () => {
    const { defaultConfig } = await asAnEarlierBuildLeftIt({ 'settings.json': { updateChannel: 'beta' } })
    let s = await start()
    // A link to nothing at the note's name. The check for a note does not see it,
    // and a fresh note cannot be made there: the write fails with EISDIR on
    // Windows (the 'failed' answer) and EEXIST elsewhere (the 'exists' answer).
    const note = join(defaultConfig, s.follow.COPIED_NOTE_NAME)
    symlinkSync(join(root, 'missing-target'), note, 'junction')
    expect(existsSync(note)).toBe(false)

    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(chosen, 'CONFIG', 'settings.json'))).toBe(false)

    s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(chosen, 'CONFIG', 'settings.json'))).toBe(false)
    // The old file is left where it was.
    expect(readJson(defaultConfig, 'settings.json')).toEqual({ updateChannel: 'beta' })
  })

  // Mutation to prove this can fail: drop the in-use check (startedFromAfterSetup),
  // or look for app-meta.json in the backups folder itself instead of in its days.
  it('a default folder the app started from after a finished setup is left alone (a folder in use, moved away from)', async () => {
    // In use: setup finished there, so app-meta.json was written...
    let s = await start()
    const defaultConfig = s.config.getConfigDir()
    h.registry.set('DataDirectory', s.paths.getDataDirectory())
    h.registry.set('ResourcesDirectory', s.paths.getResourcesDirectory())
    expect(s.config.saveConfig('settings', { updateChannel: 'beta' })).toBe(true)
    expect(s.config.saveConfig('appMeta', { setupVersion: '2.1.3-beta.10', lastSeenVersion: '2.1.3-beta.10' })).toBe(true)
    // ...and the next start's daily backup took it.
    s = await start()
    s.config.snapshotConfig()
    const days = readdirSync(join(defaultConfig, '_backups'))
    expect(days).toHaveLength(1)
    expect(existsSync(join(defaultConfig, '_backups', days[0], 'app-meta.json'))).toBe(true)
    // Then its owner moved to another Resources folder (the installer can).
    h.registry.set('ResourcesDirectory', chosen)

    s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(chosen, 'CONFIG', 'settings.json'))).toBe(false)
    expect(existsSync(join(defaultConfig, s.follow.COPIED_NOTE_NAME))).toBe(false)
  })

  // Mutation to prove this can fail: count any backups folder as a folder in use
  // again (the check before this fix), so this user is never recovered.
  it('a first run that took two starts to reach the choice is recovered: its backups hold only what start-up wrote', async () => {
    // Start 1, a fresh install closed at the setup screen. Start-up had written these.
    let s = await start()
    const defaultConfig = s.config.getConfigDir()
    expect(s.config.saveConfig('conductorSecret', { secret: SECRET, v: 3 })).toBe(true)
    writeJson(defaultConfig, 'model-pricing.json', { fetched: true })
    // Start 2, still a first run (nothing in the registry): the daily backup takes them...
    s = await start()
    s.config.snapshotConfig()
    const days = readdirSync(join(defaultConfig, '_backups'))
    expect(days).toHaveLength(1)
    // The daily copy takes the files the app knows by name: the pricing cache is not one.
    expect(readdirSync(join(defaultConfig, '_backups', days[0])).sort()).toEqual(['conductor-secret.json'])
    // ...then the folder is chosen, and an earlier build wrote the session to the default folder.
    h.registry.set('DataDirectory', s.paths.getDataDirectory())
    h.registry.set('ResourcesDirectory', chosen)
    writeJson(defaultConfig, 'settings.json', { updateChannel: 'beta' })
    writeJson(defaultConfig, 'app-meta.json', { setupVersion: '2.1.3-beta.21', lastSeenVersion: '2.1.3-beta.21' })

    // Start 3, on this build.
    s = await start()
    expect(s.follow.recoverFirstRunConfig().sort()).toEqual(['app-meta.json', 'conductor-secret.json', 'model-pricing.json', 'settings.json'])
    const loaded = s.config.loadAllConfig()
    expect(loaded.data.settings).toMatchObject({ updateChannel: 'beta' })
    expect(loaded.data.appMeta).toMatchObject({ lastSeenVersion: '2.1.3-beta.21' })
    expect(existsSync(join(defaultConfig, s.follow.COPIED_NOTE_NAME))).toBe(true)
  })

  // Mutation to prove this can fail: follow a link at the backups folder's name
  // (statSync, not lstatSync); the linked folder holds no app-meta.json, so the
  // default folder would then be copied from.
  it('a backups folder that is a link is taken as a folder in use: nothing is copied', async () => {
    const { defaultConfig } = await asAnEarlierBuildLeftIt({ 'settings.json': { updateChannel: 'beta' } })
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere, { recursive: true })
    symlinkSync(elsewhere, join(defaultConfig, '_backups'), 'junction')

    const s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(chosen, 'CONFIG', 'settings.json'))).toBe(false)
  })

  // Mutation to prove this can fail: write the note before the chosen CONFIG is made.
  it('a chosen folder not reachable yet is not marked done: a later start recovers it', async () => {
    const { defaultConfig } = await asAnEarlierBuildLeftIt({ 'settings.json': { updateChannel: 'beta' } })
    h.unreachable = chosen

    let s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(defaultConfig, s.follow.COPIED_NOTE_NAME))).toBe(false)

    h.unreachable = ''
    s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual(['settings.json'])
    expect(s.config.readConfig('settings')).toEqual({ updateChannel: 'beta' })
  })

  // Mutation to prove this can fail: drop the same-folder check (a note is then
  // left in the folder in use).
  it('a user who kept the default folder has nothing to recover', async () => {
    const first = await start()
    const defaultResources = first.paths.getResourcesDirectory()
    writeJson(join(defaultResources, 'CONFIG'), 'settings.json', { updateChannel: 'beta' })
    h.registry.set('DataDirectory', first.paths.getDataDirectory())
    h.registry.set('ResourcesDirectory', defaultResources)

    const s = await start()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
    expect(existsSync(join(defaultResources, 'CONFIG', s.follow.COPIED_NOTE_NAME))).toBe(false)
  })

  // Mutation to prove this can fail: let firstRunResourcesDirectory answer for a dev root.
  it('a dev or end-to-end run never recovers anything', async () => {
    await asAnEarlierBuildLeftIt({ 'settings.json': { updateChannel: 'beta' } })
    h.devRoot = join(root, 'dev-root')
    const s = await start()
    expect(s.paths.firstRunResourcesDirectory()).toBeNull()
    expect(s.follow.recoverFirstRunConfig()).toEqual([])
  })
})

describe('the app wires it up (index.ts)', () => {
  const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8')
  const ready = index.indexOf('app.whenReady().then(() => {')

  it('recovers and starts following before anything reads or writes CONFIG at start', () => {
    expect(ready).toBeGreaterThan(-1)
    const recover = index.indexOf('recoverFirstRunConfig()', ready)
    const follow = index.indexOf('followResourcesDirectoryChanges()', ready)
    expect(recover).toBeGreaterThan(ready)
    expect(follow).toBeGreaterThan(recover)
    // Mutation to prove this can fail: rename one of these calls in index.ts (or
    // move it out of whenReady); a check that skipped a missing one would pass.
    for (const later of ['initAccountRegistry(rd)', 'snapshotConfig()', 'registerCloudAgentHandlers(', 'registerConfigHandlers(']) {
      const at = index.indexOf(later, ready)
      expect(at, `${later} is called in whenReady`).toBeGreaterThan(ready)
      expect(follow, later).toBeLessThan(at)
    }
  })

  // Mutation to prove this can fail: pass getConfigDir() (its value) again.
  it('hands the GitHub stores CONFIG\'s getter, not the folder it named at start', () => {
    expect(index).toContain('resourcesDir: getConfigDir,')
    expect(index).not.toContain('resourcesDir: getConfigDir(),')
  })
})
