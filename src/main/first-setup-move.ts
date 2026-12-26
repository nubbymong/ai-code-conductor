// The move the setup asked for (2.1.3-beta.45, the one short setup), at the next start and before anything opens a
// file. The setup left a note of the folder chosen in the default data folder (first-setup-folder.ts); here the first
// run's folder is moved there (first-run-folder.ts) and BOTH saved folders, data and resources, are recorded. A start
// that was cut off leaves enough for the next one: the note stays until the move is over or given up.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { mirrorsHomeEntry, setupProfileLinks, sharedRoot } from './account-profiles'
import { folderUnusable, forgetFolderSettings, getDefaultDataDir, isDevOrE2eRun } from './data-paths'
import { holdLogFile, logError, logInfo, logWarn, releaseLogFile } from './debug-logger'
import { FIRST_RUN_MOVE_PENDING, moveFirstRunFolder, type FirstRunMovePorts, type HomeLinks } from './first-run-folder'
import { chosenFolderRefusal, noteFolderNotMoved, rulesOf, sameFolder, setupUnderWay } from './first-setup-folder'
import { secureOwnerOnlyFolders } from './owner-only-folders'
import { composeProviders } from './providers/compose'
import { listProviderPackages, type ProviderHomeThrowaway } from './providers/core'
import { readRegistry, writeRegistry } from './registry'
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
const noteIn = (dir: string, platform: NodeJS.Platform): string => rulesOf(platform).join(dir, FIRST_RUN_MOVE_PENDING)

/** Whether a move waits for this start. Read at module scope, before the app is ready. */
export function folderMoveWaiting(ports: WaitingMovePorts = realMovePorts): boolean {
  return !ports.devRun() && fs.existsSync(noteIn(ports.defaultDataDirectory(), ports.platform))
}

/** Makes the move that waits, or gives it up with everything where it was. Never throws. */
export async function finishWaitingFolderMove(ports: WaitingMovePorts = realMovePorts): Promise<void> {
  if (!folderMoveWaiting(ports)) return
  await ports.holdLog()
  try {
    await move(ports)
  } catch (err) {
    // Cut off where it could not say: the note stays, and the next start takes it up.
    logError(`[first-setup] the data folder was not moved: ${said(err)}`)
  } finally {
    ports.forgetFolders()
    ports.releaseLog()
  }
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
  const saved = (name: Setting): string | null => ports.read(name) || null
  /** The note is done with; the old folder goes when nothing else is left in it. */
  const done = async (): Promise<void> => {
    await fs.promises.rm(note, { force: true })
    await fs.promises.rmdir(from).catch(() => {})
  }

  let to: unknown
  try { to = (JSON.parse(await fs.promises.readFile(note, 'utf8')) as { to?: unknown } | null)?.to } catch { to = undefined }
  if (typeof to !== 'string' || !to) {
    logWarn('[first-setup] the note of a chosen data folder does not read: nothing is moved')
    await fs.promises.rm(note, { force: true })
    return
  }
  const target = to

  let data: string | null, resources: string | null
  try {
    data = saved('DataDirectory')
    resources = saved('ResourcesDirectory')
  } catch (err) {
    logWarn(`[first-setup] the saved folders do not read, so the data folder is moved at a later start: ${said(err)}`)
    return
  }
  /** Both saved folders are those of `dir`. */
  const recorded = (dir: string): boolean => {
    try { return is(saved('DataDirectory'), dir) && is(saved('ResourcesDirectory'), resourcesIn(dir)) } catch { return false }
  }
  // What was saved before the move: nothing, or the default folder by name. A start that was cut off between the two
  // writes left one of them at the new folder.
  const unset = data === null || resources === null
  const before = {
    DataDirectory: is(data, target) ? (unset ? '' : from) : data ?? '',
    ResourcesDirectory: is(resources, resourcesIn(target)) ? (unset ? '' : resourcesIn(from)) : resources ?? '',
  }
  /** Both settings as they were; false when one could not be saved. */
  const putBack = (): boolean => {
    let ok = true
    if (is(saved('DataDirectory'), target)) ok = ports.write('DataDirectory', before.DataDirectory) && ok
    if (is(saved('ResourcesDirectory'), resourcesIn(target))) ok = ports.write('ResourcesDirectory', before.ResourcesDirectory) && ok
    return ok
  }
  if (!recorded(target)) {
    const oneOf = (value: string | null, a: string, b: string): boolean => value === null || is(value, a) || is(value, b)
    if (!oneOf(data, from, target) || !oneOf(resources, resourcesIn(from), resourcesIn(target))) {
      logWarn('[first-setup] the folders were saved as others since one was chosen: nothing is moved')
      await fs.promises.rm(note, { force: true })
      noteFolderNotMoved('changed')
      return
    }
    if (!putBack()) {
      logWarn('[first-setup] a half saved folder record could not be put back; the next start tries again')
      return
    }
  }

  const underWay = await setupUnderWay(from)
  const result = await moveFirstRunFolder(from, target, {
    platform,
    setupUnderWay: () => underWay,
    folderRefusal: (dir) => chosenFolderRefusal(dir, ports),
    makePrivate: (dir) => ports.makePrivate(dir),
    record: (dir) => {
      const saved = ports.write('DataDirectory', dir) && ports.write('ResourcesDirectory', resourcesIn(dir))
      if (!saved) putBack()
    },
    isRecorded: recorded,
    links: ports.links,
    throwaway: ports.throwaway(),
    relink: (homeName) => { ports.forgetFolders(); ports.relink(homeName) },
    copy: ports.copy,
    checkpoint: ports.checkpoint,
  })

  if (result.moved) {
    await done()
    logInfo(`[first-setup] the data folder was moved${result.left.length ? `; ${result.left.length} entries were left in the old one` : ''}`)
  } else if (recorded(target)) {
    // A move that had finished before, its note still there.
    await done()
  } else if (putBack()) {
    await fs.promises.rm(note, { force: true })
    noteFolderNotMoved(result.why)
    logWarn(`[first-setup] the data folder was not moved (${result.why}${result.detail ? `: ${result.detail}` : ''})`)
  }
}
