import * as path from 'path'
import * as fs from 'fs'
import { homedir } from 'os'
import { devDataRoot, fullLocalAppData, runsFromAppArchive } from './dev-data-root'
import { readRegistry, writeRegistry, RegistryUnreadableError } from './registry'
import { platformConfigUnread } from './platform-config-store'
import { windowsPathFolderIsFullyQualified } from './providers/windows-path-names'
import { logInfo } from './debug-logger'

// Default data dir. Uses os.homedir() (not Electron's app.getPath('home')) so
// this module stays electron-free and can run inside the hooks utilityProcess.
// Resolved lazily via getDataDirectory() so downstream lazy-initializers
// (e.g. debug-logger) can call it without a module-load-order constraint.
// Current-brand default, plus the legacy locations it replaced. A FRESH install
// gets the brand path so nothing on disk carries the old name; an install that
// already has data keeps using the directory it has, because relocating it would
// look to the user like every session, config and log had vanished.
//
// This is where a new install keeps its data on every system until the first
// run's setup saves a folder. An older Windows install has the folder its
// installer recorded in the registry, and that one is used.
function dataDirCandidates(): { brand: string; legacy: string[] } {
  if (process.platform === 'darwin') {
    const appSupport = path.join(homedir(), 'Library', 'Application Support')
    return {
      brand: path.join(appSupport, 'AI Code Conductor'),
      legacy: [path.join(appSupport, 'Claude Conductor')],
    }
  }
  if (process.platform === 'linux') {
    return {
      brand: path.join(homedir(), '.ai-code-conductor', 'data'),
      legacy: [path.join(homedir(), '.claude-conductor', 'data')],
    }
  }
  // Windows: derive %LOCALAPPDATA% from the env var, falling back to
  // <home>\AppData\Local when it is unset or not a full path
  // (dev-data-root.ts fullLocalAppData).
  const localAppData = fullLocalAppData(process.env) ?? path.join(homedir(), 'AppData', 'Local')
  return {
    brand: path.join(localAppData, 'AI Code Conductor'),
    legacy: [
      path.join(localAppData, 'Claude Command Center'),
      path.join(localAppData, 'Claude Conductor'),
    ],
  }
}

export function getDefaultDataDir(): string {
  const { brand, legacy } = dataDirCandidates()
  if (fs.existsSync(brand)) return brand
  for (const dir of legacy) {
    if (fs.existsSync(dir)) return dir
  }
  return brand
}

// Cache registry values. They are set by the first-run setup screen WHILE THE
// APP RUNS (it does not restart the app), or were set by an older installer: the
// setters below update the cache, and setResourcesDirectory tells its
// listeners, so anything that resolved a folder from the old value can follow.
let cachedDataDir: string | null = null
let cachedResourcesDir: string | null = null
let dataDirFromRegistry = false // true if DataDirectory was found in registry

// A folder read that is not known (no answer, or a value that could not be read
// exactly) on its second and longer try too (registry.ts readRegistry): kept
// for this run, and thrown again at
// every later ask without asking reg.exe again. Never read as "not set":
// for DataDirectory that is the default folder and first-run setup over a
// user whose data is elsewhere, for ResourcesDirectory CONFIG in another
// folder. The start stops on it with a short error (dataFoldersUnreadable).
let folderReadFailure: RegistryUnreadableError | null = null

// True while a folder read waits on reg.exe. A log line written then (registry.ts
// writes one for a call that did not answer, or was slow) makes the logger look
// for its own folder here, before any is cached: a second read of the same
// registry, with its own two waits, inside the first. It is refused, and the
// logger writes that line to the console only (debug-logger.ts getStream).
let folderReadBusy = false

function readFolderSetting(valueName: 'DataDirectory' | 'ResourcesDirectory'): string | null {
  if (folderReadFailure) throw folderReadFailure
  if (folderReadBusy) throw new Error('The data and resources folders are being read from the registry')
  folderReadBusy = true
  try {
    const saved = readRegistry(valueName)
    // macOS and Linux: a settings file that is there and did not read, with nothing read from it earlier in this
    // run, is not "no folder saved". The start would show the first setup where the default folder holds no
    // finished one, so it stops there instead.
    const unread = saved === null && process.platform !== 'win32' ? platformConfigUnread() : null
    if (unread && !finishedSetupInDefaultFolder()) throw new SettingsFileNotReadError(unread)
    return saved
  } catch (err) {
    if (err instanceof RegistryUnreadableError) folderReadFailure = err
    throw err
  } finally {
    folderReadBusy = false
  }
}

type FolderSetting = 'DataDirectory' | 'ResourcesDirectory'

/** What the app itself makes in each of its folders: a saved folder that holds
 *  one of them is the app's. Not `resources` for the data folder, which a
 *  program's own folder holds too. */
const OWN_NAMES: Record<FolderSetting, readonly string[]> = {
  DataDirectory: ['sessions', 'config', 'debug', 'logs', 'transcripts.db', 'logs.db', 'tokenomics.db'],
  ResourcesDirectory: ['CONFIG', 'insights', 'screenshots', 'scripts', 'status'],
}

/** A saved folder this start did not use, and the folder used in its place. */
export interface SavedFolderNotUsed { setting: FolderSetting; using: string }
const notUsed: SavedFolderNotUsed[] = []

/** The saved folders this start did not use, for what the start says. */
export function savedFoldersNotUsed(): readonly SavedFolderNotUsed[] {
  return notUsed
}

/**
 * A saved folder as this start reads it. A full path is used as saved. One that
 * is not (an earlier installer saved what was typed) is read where it leads
 * today when the app's own data is there, and that full path is saved in its
 * place; otherwise it is not used (`use` null) and left as it was saved.
 * `settle` runs once the folder is cached, with the folder used: saving and
 * logging both ask for it.
 */
function readSaved(setting: FolderSetting, saved: string | null, maySave: boolean): { use: string | null; settle: (using: string) => void } {
  if (!saved || !folderUnusable(saved)) return { use: saved || null, settle: () => {} }
  const rules = process.platform === 'win32' ? path.win32 : path.posix
  // Where the app's names are read when joined to it, as every version has
  // read them (so a drive with no folder leads to the drive's root).
  const leadsTo = rules.dirname(rules.resolve(rules.join(saved, 'x')))
  if (OWN_NAMES[setting].some((name) => fs.existsSync(rules.join(leadsTo, name)))) {
    return {
      use: leadsTo,
      settle: () => {
        const kept = maySave && writeRegistry(setting, leadsTo)
        logInfo(`[setup] ${setting} was not saved as a full path; read where it leads, ${kept ? 'and saved as that' : 'not saved'}: ${leadsTo}`)
      },
    }
  }
  return {
    use: null,
    settle: (using) => {
      notUsed.push({ setting, using })
      logInfo(`[setup] ${setting} was not saved as a full path and nothing of the app's is there; using: ${using}`)
    },
  }
}

/** What the start says, before it stops, when the registry did not answer
 *  for the data or resources folder. */
export const DATA_FOLDERS_NO_ANSWER = 'The Windows registry did not answer when asked where your data is. Nothing was changed. Start the app again.'

/** macOS and Linux: the settings file that names the folders is there and did not read. */
export class SettingsFileNotReadError extends Error {
  constructor(readonly file: string) {
    super('The settings file that names the data folder did not read')
    this.name = 'SettingsFileNotReadError'
  }
}

/** What a start says, and stops with, when that file does not read and there is no finished setup to go on with. */
export const settingsFileNotReadLine = (file: string): string =>
  `The app cannot read the file that says where your data is: ${file}. Nothing was changed. Make it readable for your account, or move it away to set up the app again, then start the app.`

/** Whether the default data folder holds a finished setup: the record a setup leaves in its CONFIG folder
 *  (config-manager.ts APP_META_FILE_NAME). */
function finishedSetupInDefaultFolder(): boolean {
  return isThere(path.join(getDefaultDataDir(), 'resources', 'CONFIG', 'app-meta.json'))
}

/** The same where no registry was asked: a start of the chosen folder's move cannot read what says where its data is,
 *  or the folder it names (first-setup-move.ts). */
export const DATA_FOLDER_NOT_READ = 'The app cannot read its data folder. Nothing was changed. Start the app again.'

/** A line an earlier step of this start stops it with (folder-owner-start.ts), or null. */
let startStopLine: string | null = null
export function stopStartWith(line: string): void {
  startStopLine = line
}

/** The start's check of its data and resources folders, made before
 *  anything reads or writes them (index.ts, first thing once the app is
 *  ready): the line an earlier step gave, with nothing read; else null when
 *  both resolved, DATA_FOLDERS_NO_ANSWER when the registry did not answer
 *  for either, the settings file's line when that file did not read and
 *  there is no finished setup to go on with. Any other failure is left to
 *  the code that asks for the folders. */
export function dataFoldersUnreadable(): string | null {
  if (startStopLine !== null) return startStopLine
  try {
    getDataDirectory()
    getResourcesDirectory()
  } catch (err) {
    if (err instanceof RegistryUnreadableError) return DATA_FOLDERS_NO_ANSWER
    if (err instanceof SettingsFileNotReadError) return settingsFileNotReadLine(err.file)
  }
  return null
}

/**
 * The dev or end-to-end data root, by the one rule (dev-data-root.ts
 * devDataRoot), with the name of the variable that applies, for the log.
 *
 * E2E isolation: CCC_E2E_DATA_DIR (Playwright and the test runners, never a
 * real user's install) is a fresh temp folder, used packaged or not. DEV
 * isolation: a dev instance (npm run dev / ccc) runs alongside a live
 * production install, and CCC_DEV_DATA_DIR (set by index.ts when the app is
 * not packaged, and by the ccc launcher) gives it its OWN data root, so it
 * never shares CONFIG/sessions/transcripts with prod. An installed app ignores
 * CCC_DEV_DATA_DIR, as devSessionDataDir and helperRootDir do. They read
 * "installed" from app.isPackaged and this from runsFromAppArchive; the two
 * differ only for an unpackaged Electron started on an app.asar (this repo's
 * packaged builds always have the archive: package.json build.asar). A root
 * that is not a full path is ignored too (null): it would put the data folder
 * under the folder the app started in.
 *
 * `devFolder` is true when the root is ignored for that reason and this run is
 * not installed: it then uses a `dev` folder inside the installed app's data
 * folder, as helperRootDir does, so it still keeps off that app's
 * CONFIG/sessions. An installed app uses its own folders.
 *
 * This module cannot ask Electron's app.isPackaged (the hooks worker loads it),
 * so packaged reads as "this code runs from inside the app's archive"
 * (dev-data-root.ts runsFromAppArchive).
 */
function devOrE2eRoot(): { root: string | null | undefined; source: 'E2E' | 'DEV'; devFolder: boolean } {
  const packaged = runsFromAppArchive(__dirname)
  const root = devDataRoot(process.env, packaged)
  // The label mirrors devDataRoot's order (CCC_E2E_DATA_DIR first when it is
  // not empty); it names the variable for the log line only.
  return { root, source: process.env.CCC_E2E_DATA_DIR ? 'E2E' : 'DEV', devFolder: root === null && !packaged }
}

/** Whether this run keeps a dev or end-to-end folder, whatever is saved. */
export function isDevOrE2eRun(): boolean {
  const { root, devFolder } = devOrE2eRoot()
  return !!root || devFolder
}

/** The folders are read again at the next ask: they were changed by other than the setters below, at a start before
 *  anything had used them (first-setup-folder.ts). */
export function forgetFolderSettings(): void {
  cachedDataDir = null
  cachedResourcesDir = null
  dataDirFromRegistry = false
}

// Read data directory from registry (cached after first call)
export function getDataDirectory(): string {
  if (cachedDataDir) return cachedDataDir

  // The dev or end-to-end root, when there is one, is checked BEFORE the
  // registry, so a dev run ignores prod's configured folder and an E2E run
  // stays off the user's real data. Treated as configured, so the setup
  // wizard is skipped.
  const { root, source, devFolder } = devOrE2eRoot()
  if (root) {
    cachedDataDir = root
    dataDirFromRegistry = true
    logInfo(`[setup] Data directory from ${source} override: ${cachedDataDir}`)
    return cachedDataDir
  }

  // With no root, the registry's folder, else the default one. A root that is
  // not a full path, in a run that is not installed (devFolder): a `dev`
  // folder inside that folder, treated as configured, as a root is. A
  // registry that did not answer throws (readFolderSetting): no folder is
  // cached, and the read that asked fails rather than answer "not set".
  const regVal = readFolderSetting('DataDirectory')
  // A run that uses a dev folder changes nothing that is saved (maySave).
  const saved = readSaved('DataDirectory', regVal, !devFolder)
  const folder = saved.use ?? getDefaultDataDir()
  cachedDataDir = devFolder ? path.join(folder, 'dev') : folder
  if (regVal || devFolder) dataDirFromRegistry = true
  // Logged only once the folder is cached: the logger asks for this folder on
  // its first line, and would otherwise ask again from inside this call.
  saved.settle(folder)
  if (root === null) logInfo(`[setup] CCC_${source}_DATA_DIR ignored: it is not a full path`)
  logInfo(`[setup] Data directory ${devFolder ? 'for this run, a dev folder' : saved.use ? 'from registry' : 'default'}: ${cachedDataDir}`)
  return cachedDataDir
}

/**
 * Where a DEV instance should keep Electron's `sessionData`, or null for prod.
 *
 * PURE, so the decision is testable without booting Electron. Called from
 * index.ts at module scope, because `app.setPath` only has any effect before the
 * first session is created.
 *
 * WHY THIS EXISTS. Electron stores `persist:` partitions under `sessionData`,
 * which defaults to `userData` — and nothing redirected either, so the
 * per-account claude.ai web sessions (#216) went to
 * `%APPDATA%\claude-conductor\Partitions` no matter which data dir the instance
 * was using. Dev and prod therefore SHARED them: signing out in dev revoked
 * prod's session for that account, and `ccc --clean` wiped the dev data dir while
 * leaving a live `sessionKey` on disk, because the partition was never under it.
 * `sweepAbandonedProfiles` could not help either — it only walks
 * `<dataDir>/account-web` (#261).
 *
 * DEV ONLY, DELIBERATELY. `userData` is Electron's own default for session data
 * and is not wrong for prod; relocating prod would force a re-login for anyone who
 * had already signed in on a build that created a partition there, which is a real
 * cost with no matching benefit. Packaged builds get null and are untouched.
 *
 * Returns null when there is no dev override, so the caller does nothing at all
 * rather than setting a path it computed from a guess.
 */
export function devSessionDataDir(
  env: NodeJS.ProcessEnv = process.env,
  isPackaged = true,
): string | null {
  // The root follows devDataRoot (dev-data-root.ts): E2E FIRST AND
  // UNCONDITIONALLY, matching getDataDirectory's own ordering above. Its whole
  // point is a disposable data root, and a partition outside it would survive
  // the teardown that is supposed to remove it.
  //
  // ABSOLUTE ONLY (devDataRoot gives null otherwise). `app.setPath` rejects a
  // relative path, and the caller creates the directory BEFORE calling it — so a
  // relative root meant `mkdirSync` quietly made `<cwd>/<root>/session` (inside
  // the repo, in one observed run) and then `setPath` threw into a catch, leaving
  // dev writing claude.ai sessionKeys to prod's location exactly as before.
  // Refusing here turns a swallowed throw into a decision with a test.
  const root = devDataRoot(env, isPackaged)
  if (!root) return null
  return path.join(root, 'session')
}

// Read resources directory from registry (cached after first call)
export function getResourcesDirectory(): string {
  if (cachedResourcesDir) return cachedResourcesDir

  // The dev or end-to-end root (devOrE2eRoot, as getDataDirectory): resources
  // live under it, so CONFIG/, screenshots/ etc. are all isolated
  // from prod. A root that is ignored is ignored here too.
  const { root, source, devFolder } = devOrE2eRoot()
  if (root) {
    cachedResourcesDir = path.join(root, 'resources')
    logInfo(`[setup] Resources directory from ${source} override: ${cachedResourcesDir}`)
    return cachedResourcesDir
  }

  // A run that uses a dev folder (devFolder, as getDataDirectory) keeps its
  // resources inside it, never in the installed app's, even when the registry
  // names one.
  if (devFolder) {
    cachedResourcesDir = path.join(getDataDirectory(), 'resources')
    logInfo(`[setup] Resources directory for this run, in its dev folder: ${cachedResourcesDir}`)
    return cachedResourcesDir
  }

  // As DataDirectory: a registry that did not answer throws, never the
  // fallback below.
  const saved = readSaved('ResourcesDirectory', readFolderSetting('ResourcesDirectory'), true)
  cachedResourcesDir = saved.use ?? path.join(getDataDirectory(), 'resources')
  saved.settle(cachedResourcesDir)
  logInfo(`[setup] Resources directory ${saved.use ? 'from registry' : 'fallback'}: ${cachedResourcesDir}`)
  return cachedResourcesDir
}

/**
 * The resources folder a FIRST RUN uses until its setup screen chooses one:
 * getResourcesDirectory's fallback as that run's start resolved it, the default
 * data folder's `resources` (nothing is in the registry yet, so the data folder
 * is the default one too). A later start, which reads the chosen folders from
 * the registry, asks this to find what that first run wrote before the choice
 * (config-dir-follow.ts).
 *
 * Null for a dev or end-to-end run (devOrE2eRoot): its folders never come from
 * the registry, so it never has a first run of this shape.
 */
export function firstRunResourcesDirectory(): string | null {
  const { root, devFolder } = devOrE2eRoot()
  if (root || devFolder) return null
  return path.join(getDefaultDataDir(), 'resources')
}

/** Why a folder cannot be used, or null when it can: text that is not empty
 *  or blank, and a full path by the running system's rules. On Windows that is
 *  a drive (C:\data, D:\) or a share (\\server\share\x), never \data, /data or
 *  C:data, which lead to different folders from one start to the next;
 *  elsewhere a path from /. One rule for a typed folder and a saved one. */
export function folderUnusable(dir: unknown): string | null {
  if (typeof dir !== 'string' || dir.trim() === '') return 'the path is empty'
  const full = process.platform === 'win32' ? windowsPathFolderIsFullyQualified(dir) : path.posix.isAbsolute(dir)
  return full ? null : 'the path is not a full path'
}

/** Whether something is at `p`. Only "not there" reads as not there, so
 *  nothing that may be there is ever taken away below. */
function isThere(p: string): boolean {
  try { fs.lstatSync(p); return true } catch (err) { return (err as NodeJS.ErrnoException).code !== 'ENOENT' }
}

/** Makes `names` under `dir`, then saves. When either did not happen, what this
 *  call made is taken away again, only while it is empty: what was there stays
 *  with its files. */
function makeAndSave(dir: string, names: readonly string[], save: () => boolean): boolean {
  const missing = new Set<string>()
  for (const name of names) {
    for (let at = path.join(dir, name); !isThere(at) && !missing.has(at); at = path.dirname(at)) missing.add(at)
  }
  let saved = false
  try {
    for (const name of names) fs.mkdirSync(path.join(dir, name), { recursive: true })
    saved = save()
    return saved
  } finally {
    if (!saved) {
      // The deepest first: a folder is empty once what was made in it is gone.
      for (const at of [...missing].sort((x, y) => y.length - x.length)) {
        try { fs.rmdirSync(at) } catch { /* it holds something, or was never made */ }
      }
    }
  }
}

// Set data directory in registry and create folders
export function setDataDirectory(dataDir: string): boolean {
  // Checked before any folder is created or anything is saved; false, so the
  // setup screen stays on the folder step and says it was not saved.
  const unusable = folderUnusable(dataDir)
  if (unusable) {
    logInfo(`[setup] Data directory not set: ${unusable}`)
    return false
  }
  try {
    // The folder counts as set only once writeRegistry says it saved it. On
    // Windows it answers false for a value it refused before reg.exe starts
    // and for a reg.exe that failed; on macOS and Linux for a config file
    // that could not be written. Nothing was saved, so the next start would
    // not find this folder: the cache is left as it was and the caller told.
    if (!makeAndSave(dataDir, ['sessions', 'logs', 'debug', 'config'], () => writeRegistry('DataDirectory', dataDir))) {
      logInfo('[setup] Data directory not set: the registry did not save it')
      return false
    }

    cachedDataDir = dataDir // Update cache
    dataDirFromRegistry = true
    logInfo(`[setup] Data directory set to: ${dataDir}`)
    return true
  } catch (err) {
    logInfo(`[setup] Failed to set data directory: ${err}`)
    return false
  }
}

// Notified after the resources directory changes while the app runs (the
// first-run setup chooses it after start). Anything that captured the old
// directory -- the provider account registry does, and the CONFIG folder
// (config-dir-follow.ts) moves what was written there -- follows it here.
// `previousDir` is the folder this run had resolved before, or null when
// nothing had asked for one yet. Listeners run synchronously, before the
// setup screen is answered, in the order they were added.
type ResourcesDirectoryListener = (resourcesDir: string, previousDir: string | null) => void
const resourcesDirectoryListeners = new Set<ResourcesDirectoryListener>()
export function onResourcesDirectoryChanged(listener: ResourcesDirectoryListener): () => void {
  resourcesDirectoryListeners.add(listener)
  return () => { resourcesDirectoryListeners.delete(listener) }
}

// Set resources directory in registry and create folders
export function setResourcesDirectory(resourcesDir: string): boolean {
  // As setDataDirectory: an empty, blank or relative path is refused first.
  const unusable = folderUnusable(resourcesDir)
  if (unusable) {
    logInfo(`[setup] Resources directory not set: ${unusable}`)
    return false
  }
  try {
    // As setDataDirectory: set only once writeRegistry says it saved it; the
    // cache and the listeners are left as they were otherwise.
    if (!makeAndSave(resourcesDir, ['insights', 'screenshots', 'scripts', 'status'], () => writeRegistry('ResourcesDirectory', resourcesDir))) {
      logInfo('[setup] Resources directory not set: the registry did not save it')
      return false
    }

    const previous = cachedResourcesDir
    const changed = previous !== resourcesDir
    cachedResourcesDir = resourcesDir // Update cache
    logInfo(`[setup] Resources directory set to: ${resourcesDir}`)
    if (changed) {
      for (const l of resourcesDirectoryListeners) {
        try { l(resourcesDir, previous) } catch (err) { logInfo(`[setup] a resources-directory listener failed: ${err}`) }
      }
    }
    return true
  } catch (err) {
    logInfo(`[setup] Failed to set resources directory: ${err}`)
    return false
  }
}

// Accessor for the dataDirFromRegistry flag (first-setup-folder.ts: a folder already saved is not saved again)
export function isDataDirFromRegistry(): boolean {
  return dataDirFromRegistry
}
