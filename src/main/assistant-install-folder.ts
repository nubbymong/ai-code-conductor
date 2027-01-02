// Where an assistant's own installer puts its program, when the login shell names none. A package declares the folder
// (ProviderPackage.installFolder); the lookups ask it after the login shell, never before it, and the full path found
// there is what runs. No name of an assistant is written here.
import { constants as fsConstants, promises as fsPromises } from 'fs'
import * as os from 'os'
import { posix } from 'path'
import type { ProviderInstallFolder } from './providers/core'

/** What the finder asks the disk (tests pass their own). */
export interface InstallFolderPorts {
  /** Follows a link, as running the program does. */
  stat(file: string): Promise<{ isFile(): boolean; uid: number }>
  access(file: string, mode: number): Promise<void>
  /** This process's user, or undefined where the system keeps none. */
  uid(): number | undefined
}

const DISK: InstallFolderPorts = {
  stat: (file) => fsPromises.stat(file),
  access: (file, mode) => fsPromises.access(file, mode),
  uid: () => process.getuid?.(),
}

/** A part of a path: a plain name, never `.`, `..` or one that holds a separator. */
const plainName = (part: string): boolean => /^[A-Za-z0-9._-]+$/.test(part) && part !== '.' && part !== '..'

/** The full path of the program in its installer's folder below the home, or null. macOS and Linux only: on Windows
 *  an installer's folder is put on PATH, which every lookup walks. A link is followed as running it follows it, and
 *  what it leads to must be a plain file this user may run, owned by this user or by root. */
export async function findInInstallFolder(
  where: ProviderInstallFolder | undefined,
  platform: NodeJS.Platform,
  env: Readonly<NodeJS.ProcessEnv>,
  ports: InstallFolderPorts = DISK,
): Promise<string | null> {
  if (platform !== 'darwin' && platform !== 'linux') return null
  const folder = where?.folders[platform]
  if (!where || !folder?.length || ![...folder, where.program].every(plainName)) return null
  const home = env.HOME || os.homedir()
  if (!home || !posix.isAbsolute(home)) return null
  const file = posix.join(home, ...folder, where.program)
  try {
    const found = await ports.stat(file)
    if (!found.isFile()) return null
    const uid = ports.uid()
    if (uid !== undefined && found.uid !== uid && found.uid !== 0) return null
    await ports.access(file, fsConstants.X_OK)
    return file
  } catch {
    return null
  }
}

const declared = new Map<string, ProviderInstallFolder>()
const kept = new Map<string, string>()

/** At composition: a package's folder, by its program's name. */
export function declareInstallFolder(where: ProviderInstallFolder): void {
  declared.set(where.program, where)
}

export function installFolderOf(program: string): ProviderInstallFolder | undefined {
  return declared.get(program)
}

/** What the last lookup that asked about `program` found in its installer's folder; null clears it (the login shell
 *  names one, or the folder holds none). */
export function keepInstallFolderAnswer(program: string, file: string | null): void {
  if (file === null) kept.delete(program)
  else kept.set(program, file)
}

/** The full path the last lookup found in `program`'s installer's folder, or null. Synchronous; reads nothing. */
export function installedPathOf(program: string): string | null {
  return kept.get(program) ?? null
}

/** What to start for `program` where the app would start it by name off Windows: that full path, else the name. */
export function programToRun(program: string): string {
  return installedPathOf(program) ?? program
}

/** Test seam: forget every folder and answer. */
export function _resetInstallFoldersForTest(): void {
  declared.clear()
  kept.clear()
}
