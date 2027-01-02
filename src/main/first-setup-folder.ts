// The setup's data folder (2.1.3-beta.45, the one short setup). The setup shows which folder the app keeps its data in
// and lets the person choose another. Keeping it writes nothing and restarts nothing. Another one is saved as a note in
// the folder there is, and the next start moves the first run's folder to it before anything opens a file
// (first-run-folder.ts). One folder is chosen: the resources folder is the one inside it.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { atomicWriteFileSync } from './atomic-write'
import { folderUnusable, getDataDirectory, getDefaultDataDir, getResourcesDirectory, isDataDirFromRegistry, isDevOrE2eRun, setDataDirectory, setResourcesDirectory, type SavedFolderNotUsed } from './data-paths'
import { FIRST_RUN_MOVE_PENDING, newFolderRefusal } from './first-run-folder'
import { newSetupUnderWay, type FirstSetupFolder, type FolderChoiceAnswer, type FolderMoveFailure } from '../shared/first-setup'

export interface FirstSetupFolderPorts {
  platform: NodeJS.Platform
  /** A dev or end-to-end run keeps its folders, whatever is chosen. */
  devRun(): boolean
  defaultDataDirectory(): string
  dataDirectory(): string
  resourcesDirectory(): string
  /** Why `dir` is no folder the app takes (data-paths.ts folderUnusable), or null. */
  pathProblem(dir: string): string | null
}

export const realFolderPorts: FirstSetupFolderPorts = {
  platform: process.platform,
  devRun: () => isDevOrE2eRun(),
  defaultDataDirectory: () => getDefaultDataDir(),
  dataDirectory: () => getDataDirectory(),
  resourcesDirectory: () => getResourcesDirectory(),
  pathProblem: (dir) => folderUnusable(dir),
}

export const rulesOf = (platform: NodeJS.Platform): typeof path.posix => (platform === 'win32' ? path.win32 : path.posix)

/** Whether two spellings name one folder, by the system's own rules. */
export function sameFolder(a: string, b: string, platform: NodeJS.Platform): boolean {
  const spelled = (p: string): string => {
    const out = rulesOf(platform).resolve(p)
    return platform === 'win32' || platform === 'darwin' ? out.toLowerCase() : out
  }
  return spelled(a) === spelled(b)
}

/** Whether the setup of the install whose data is in `dataDir` is under way (shared/first-setup.ts). A file that is not
 *  there or does not read is no. */
export async function setupUnderWay(dataDir: string): Promise<boolean> {
  try {
    return newSetupUnderWay(JSON.parse(await fs.promises.readFile(path.join(dataDir, 'resources', 'CONFIG', 'app-meta.json'), 'utf8')))
  } catch {
    return false
  }
}

/** The app's folder rule for a folder moved to: a full path, and not a drive or a share itself, since the move gives
 *  the folder rights of its own. */
export function chosenFolderRefusal(dir: string, ports: Pick<FirstSetupFolderPorts, 'platform' | 'pathProblem'>): string | null {
  const problem = ports.pathProblem(dir)
  if (problem !== null) return problem
  const rules = rulesOf(ports.platform)
  const full = rules.resolve(dir)
  return rules.parse(full).root === full ? 'a drive or a share itself' : null
}

/** The setup can move the data folder: it is the app's default one with its resources folder inside it (a person who
 *  chose two keeps two), and the setup is under way. */
async function canChange(ports: FirstSetupFolderPorts): Promise<boolean> {
  if (ports.devRun()) return false
  const dir = ports.dataDirectory()
  return sameFolder(dir, ports.defaultDataDirectory(), ports.platform)
    && sameFolder(ports.resourcesDirectory(), rulesOf(ports.platform).join(dir, 'resources'), ports.platform)
    && setupUnderWay(dir)
}

export interface RecordFoldersPorts {
  devRun(): boolean
  /** A data folder is saved already. */
  recorded(): boolean
  dataDirectory(): string
  resourcesDirectory(): string
  saveData(dir: string): boolean
  saveResources(dir: string): boolean
}

export const realRecordPorts: RecordFoldersPorts = {
  devRun: () => isDevOrE2eRun(),
  recorded: () => isDataDirFromRegistry(),
  dataDirectory: () => getDataDirectory(),
  resourcesDirectory: () => getResourcesDirectory(),
  saveData: (dir) => setDataDirectory(dir),
  saveResources: (dir) => setResourcesDirectory(dir),
}

/** At the end of the setup the folders in use are written down, as the setup before this one did, so that the installer
 *  and a later start find them. A dev or end-to-end run keeps its own; a folder chosen on the way is saved already. */
export function recordFoldersInUse(ports: RecordFoldersPorts = realRecordPorts): boolean {
  if (ports.devRun() || ports.recorded()) return false
  return ports.saveData(ports.dataDirectory()) && ports.saveResources(ports.resourcesDirectory())
}

/** Why this start's move of the chosen folder was not made, for the page that shows the folder. */
let notMoved: FolderMoveFailure | undefined
export function noteFolderNotMoved(why: FolderMoveFailure | undefined): void {
  notMoved = why
}

export async function firstSetupFolder(ports: FirstSetupFolderPorts = realFolderPorts): Promise<FirstSetupFolder> {
  const dir = ports.dataDirectory()
  return { dir, isDefault: sameFolder(dir, ports.defaultDataDirectory(), ports.platform), canChange: await canChange(ports), ...(notMoved ? { notMoved } : {}) }
}

/** `dir` chosen as the data folder: refused by the move's own rules, or saved for the next start. */
export async function chooseSetupFolder(dir: string, ports: FirstSetupFolderPorts = realFolderPorts): Promise<FolderChoiceAnswer> {
  if (!(await canChange(ports))) return { ok: false, why: 'not-in-setup' }
  if (ports.pathProblem(dir) !== null) return { ok: false, why: 'not-full-path' }
  const from = ports.dataDirectory()
  if (sameFolder(dir, from, ports.platform)) {
    // A choice made before and not yet carried out is taken back with this one.
    try { await fs.promises.rm(path.join(from, FIRST_RUN_MOVE_PENDING), { force: true }) } catch { return { ok: false, why: 'not-saved' } }
    return { ok: true, restart: false }
  }
  const to = rulesOf(ports.platform).resolve(dir)
  const refused = await newFolderRefusal(from, to, (d) => chosenFolderRefusal(d, ports), ports.platform)
  if (refused) return { ok: false, why: refused === 'not-empty' ? 'not-empty' : 'not-usable' }
  try {
    atomicWriteFileSync(path.join(from, FIRST_RUN_MOVE_PENDING), JSON.stringify({ to }), { mode: 0o600 })
  } catch {
    return { ok: false, why: 'not-saved' }
  }
  return { ok: true, restart: true }
}

/** The computer's own name, without its domain; empty where the system gives none. */
export function computerName(hostname: () => string = os.hostname): string {
  try { return hostname().split('.')[0].trim() } catch { return '' }
}

/** Whether a folder a person typed is there and is a folder. */
export async function folderThere(dir: string): Promise<boolean> {
  if (folderUnusable(dir) !== null) return false
  try { return (await fs.promises.stat(dir)).isDirectory() } catch { return false }
}

/** What the start says for saved folders it did not use (data-paths.ts savedFoldersNotUsed), or null. */
export function startFolderLine(notUsed: readonly SavedFolderNotUsed[]): string | null {
  if (notUsed.length === 0) return null
  return notUsed
    .map((n) => `The saved ${n.setting === 'DataDirectory' ? 'data' : 'resources'} folder cannot be used, so this one is used instead: ${n.using}`)
    .join('\n')
}
