// The move the setup asked for (2.1.3-beta.45, the one short setup), at the next start and before anything opens a
// file. The setup left a note of the folder chosen in the default data folder (first-setup-folder.ts); here the first
// run's folder is moved there (first-run-folder.ts) and BOTH saved folders, data and resources, are recorded. A start
// that was cut off leaves enough for the next one: the note stays until the move is over or given up.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { mirrorsHomeEntry, setupProfileLinks, sharedRoot } from './account-profiles'
import { DATA_FOLDERS_NO_ANSWER, DATA_FOLDER_NOT_READ, folderUnusable, forgetFolderSettings, getDefaultDataDir, isDevOrE2eRun } from './data-paths'
import { holdLogFile, logError, logInfo, logWarn, releaseLogFile } from './debug-logger'
import { FIRST_RUN_MOVE_MARK, FIRST_RUN_MOVE_PENDING, moveFirstRunFolder, type FirstRunMovePorts, type HomeLinks } from './first-run-folder'
import { chosenFolderRefusal, noteFolderNotMoved, rulesOf, sameFolder, setupUnderWay } from './first-setup-folder'
import { secureOwnerOnlyFolders } from './owner-only-folders'
import { composeProviders } from './providers/compose'
import { listProviderPackages, type ProviderHomeThrowaway } from './providers/core'
import { readRegistry, writeRegistry } from './registry'
import { helperRootDir } from './session-helper/install'
import { SHARED_DIR_NAMES } from '../shared/account-folder'

type Setting = 'DataDirectory' | 'ResourcesDirectory'

export interface WaitingMovePorts {
  platform: NodeJS.Platform
  /** A dev or end-to-end run keeps its folders, whatever a note says. */
  devRun(): boolean
  defaultDataDirectory(): string
  pathProblem(dir: string): string | null
  /** The saved folder settings; read throws where they cannot be read, write answers whether it saved. */
  read(name: Setting): string | null
  write(name: Setting, value: string): boolean
  makePrivate(dir: string): Promise<boolean>
  links: HomeLinks
  /** The entries of the folder at `from` that are not the move's (first-run-folder.ts `stays`). */
  stays(from: string): readonly string[]
  throwaway(): readonly ProviderHomeThrowaway[]
  relink(homeName: string): void
  holdLog(): Promise<void>
  releaseLog(): void
  forgetFolders(): void
  /** Test seams, as first-run-folder.ts takes them. */
  copy?: FirstRunMovePorts['copy']
  checkpoint?: FirstRunMovePorts['checkpoint']
}

export const realMovePorts: WaitingMovePorts = {
  platform: process.platform,
  devRun: () => isDevOrE2eRun(),
  defaultDataDirectory: () => getDefaultDataDir(),
  pathProblem: (dir) => folderUnusable(dir),
  read: (name) => readRegistry(name),
  write: (name, value) => writeRegistry(name, value),
  makePrivate: async (dir) => {
    try { await fs.promises.mkdir(dir, { recursive: true }) } catch { return false }
    return (await secureOwnerOnlyFolders([dir]))[0]?.ok === true
  },
  links: { realHome: os.homedir(), sharedRoot: sharedRoot(), sharedNames: SHARED_DIR_NAMES, mirrored: mirrorsHomeEntry },
  // A move is made by an installed app only (devRun), so its helper is the installed one.
  stays: (from) => helperInside(from, helperRootDir({ isPackaged: true }), process.platform),
  throwaway: () => {
    try {
      composeProviders()
      return listProviderPackages().flatMap((p) => (p.homeThrowaway ? [p.homeThrowaway] : []))
    } catch (err) {
      // With none named, a folder a program made for one run stops the move, and nothing is touched.
      logWarn(`[first-setup] the assistants' packages were not read: ${said(err)}`)
      return []
    }
  },
  relink: (homeName) => setupProfileLinks(homeName),
  holdLog: () => holdLogFile(),
  releaseLog: () => releaseLogFile(),
  forgetFolders: () => forgetFolderSettings(),
}

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The session helper's own folder where it lies in the folder at `from` (the default data folder holds it on Windows
 *  and macOS): it stays, since its programs run from there and the app looks for it there. */
export function helperInside(from: string, helperRoot: string, platform: NodeJS.Platform): string[] {
  const rules = rulesOf(platform)
  const rel = rules.relative(from, helperRoot)
  return rel === '' || rel === '..' || rel.startsWith(`..${rules.sep}`) || rules.isAbsolute(rel) ? [] : [rel]
}
const noteIn = (dir: string, platform: NodeJS.Platform): string => rulesOf(platform).join(dir, FIRST_RUN_MOVE_PENDING)

/** Whether a move waits for this start. Read at module scope, before the app is ready. */
export function folderMoveWaiting(ports: WaitingMovePorts = realMovePorts): boolean {
  return !ports.devRun() && fs.existsSync(noteIn(ports.defaultDataDirectory(), ports.platform))
}

/** The short error of a start that cannot tell what is saved as its folders: on Windows they are the registry's. */
export const savedFoldersStopLine = (platform: NodeJS.Platform): string => (platform === 'win32' ? DATA_FOLDERS_NO_ANSWER : DATA_FOLDER_NOT_READ)

/** Thrown where a start cannot go on: `line` is the short error it stops with. */
class StartStops extends Error {
  constructor(readonly line: string, why: string) { super(why) }
}

/** Makes the move that waits, or gives it up with everything where it was. Never throws. Answers null where the start
 *  goes on, else the short error it stops with, where the note or the saved folders cannot be read, a half saved record
 *  cannot be put back, or the recorded folder is away: the note and both folders are then left for a later start, and
 *  the log stays held, so no file is written and no folder made. */
export async function finishWaitingFolderMove(ports: WaitingMovePorts = realMovePorts): Promise<string | null> {
  if (!folderMoveWaiting(ports)) return null
  await ports.holdLog()
  let stop: string | null = null
  try {
    await move(ports)
  } catch (err) {
    if (err instanceof StartStops) stop = err.line
    // Cut off where it could not say: the note stays, and the next start takes it up.
    logError(`[first-setup] the data folder was not moved: ${said(err)}`)
  } finally {
    ports.forgetFolders()
    if (stop === null) ports.releaseLog()
  }
  return stop
}

async function move(ports: WaitingMovePorts): Promise<void> {
  const { platform } = ports
  const rules = rulesOf(platform)
  const from = ports.defaultDataDirectory()
  const note = noteIn(from, platform)
  const resourcesIn = (dir: string): string => rules.join(dir, 'resources')
  const is = (saved: string | null, dir: string): boolean => saved !== null && sameFolder(saved, dir, platform)
  /** A saved folder; an empty value is one that is not set (a put back writes one where nothing was saved, and the
   *  settings file of macOS and Linux keeps it as it was written). */
  const saved = (name: Setting): string | null => {
    try {
      return ports.read(name) || null
    } catch (err) {
      throw new StartStops(savedFoldersStopLine(platform), `the saved folders do not read: ${said(err)}`)
    }
  }
  /** The note is done with; the old folder goes when nothing else is left in it. */
  const done = async (): Promise<void> => {
    await fs.promises.rm(note, { force: true })
    await fs.promises.rmdir(from).catch(() => {})
  }

  let text: string
  try {
    text = await fs.promises.readFile(note, 'utf8')
  } catch (err) {
    // It is there and does not read just now: it is kept for a later start, and this one goes no further.
    throw new StartStops(DATA_FOLDER_NOT_READ, `the note of a chosen data folder cannot be read: ${said(err)}`)
  }
  let to: unknown
  try { to = (JSON.parse(text) as { to?: unknown } | null)?.to } catch { to = undefined }
  if (typeof to !== 'string' || !to) {
    logWarn('[first-setup] the note of a chosen data folder names no folder: nothing is moved')
    await fs.promises.rm(note, { force: true })
    noteFolderNotMoved('folder-refused')
    return
  }
  const target = to

  const data = saved('DataDirectory')
  const resources = saved('ResourcesDirectory')
  /** Both saved folders are those of `dir`; throws where that cannot be read. */
  const recorded = (dir: string): boolean => is(saved('DataDirectory'), dir) && is(saved('ResourcesDirectory'), resourcesIn(dir))
  // What was saved before the move: nothing, or the default folder by name. A start that was cut off between the two
  // writes left one of them at the new folder.
  const unset = data === null || resources === null
  const before = {
    DataDirectory: is(data, target) ? (unset ? '' : from) : data ?? '',
    ResourcesDirectory: is(resources, resourcesIn(target)) ? (unset ? '' : resourcesIn(from)) : resources ?? '',
  }
  /** The names in the chosen folder. One that cannot be listed stops the start, and so does one with nothing in it: a
   *  recorded move left files there, so an empty folder stands where the chosen one should (a drive's mount point, the
   *  drive away). */
  const inChosen = async (): Promise<string[]> => {
    let names: string[]
    try {
      names = await fs.promises.readdir(target)
    } catch (err) {
      throw new StartStops(DATA_FOLDER_NOT_READ, `the chosen data folder cannot be read: ${said(err)}`)
    }
    if (names.every((name) => name === '.DS_Store')) throw new StartStops(DATA_FOLDER_NOT_READ, 'the chosen data folder has nothing in it')
    return names
  }
  /** Both settings as they were. A record left half saved stops the start until it can be put back. */
  const putBack = (): void => {
    const write = (name: Setting, value: string): boolean => { try { return ports.write(name, value) } catch { return false } }
    let ok = true
    if (is(saved('DataDirectory'), target)) ok = write('DataDirectory', before.DataDirectory) && ok
    if (is(saved('ResourcesDirectory'), resourcesIn(target))) ok = write('ResourcesDirectory', before.ResourcesDirectory) && ok
    if (!ok) throw new StartStops(savedFoldersStopLine(platform), 'a half saved folder record could not be put back')
  }
  if (is(data, target) && is(resources, resourcesIn(target))) {
    // The app points at the chosen folder: away, it is not made again, and a later start goes on with the move.
    await inChosen()
  } else {
    const oneOf = (value: string | null, a: string, b: string): boolean => value === null || is(value, a) || is(value, b)
    if (!oneOf(data, from, target) || !oneOf(resources, resourcesIn(from), resourcesIn(target))) {
      logWarn('[first-setup] the folders were saved as others since one was chosen: nothing is moved')
      await fs.promises.rm(note, { force: true })
      noteFolderNotMoved('changed')
      return
    }
    putBack()
  }

  const underWay = await setupUnderWay(from)
  const result = await moveFirstRunFolder(from, target, {
    platform,
    setupUnderWay: () => underWay,
    folderRefusal: (dir) => chosenFolderRefusal(dir, ports),
    makePrivate: (dir) => ports.makePrivate(dir),
    record: (dir) => {
      if (!(ports.write('DataDirectory', dir) && ports.write('ResourcesDirectory', resourcesIn(dir)))) putBack()
    },
    isRecorded: recorded,
    links: ports.links,
    stays: ports.stays(from),
    throwaway: ports.throwaway(),
    relink: (homeName) => { ports.forgetFolders(); ports.relink(homeName) },
    copy: ports.copy,
    checkpoint: ports.checkpoint,
  })

  if (result.moved) {
    await done()
    logInfo(`[first-setup] the data folder was moved${result.left.length ? `; ${result.left.length} entries were left in the old one` : ''}`)
  } else if (recorded(target)) {
    // A move that had finished before, its note still there. One still marked keeps its note for a later start.
    if (!(await inChosen()).includes(FIRST_RUN_MOVE_MARK)) await done()
  } else {
    putBack()
    await fs.promises.rm(note, { force: true })
    noteFolderNotMoved(result.why)
    logWarn(`[first-setup] the data folder was not moved (${result.why}${result.detail ? `: ${result.detail}` : ''})`)
  }
}
