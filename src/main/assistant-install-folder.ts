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

/** The full path of the program in its installer's folder below the home, or null. */
export async function findInInstallFolder(
  where: ProviderInstallFolder | undefined,
  platform: NodeJS.Platform,
  env: Readonly<NodeJS.ProcessEnv>,
  ports: InstallFolderPorts = DISK,
): Promise<string | null> {
  return null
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

/** What to start for `program` where the app would start it by name off Windows: the full path the last lookup found
 *  in its installer's folder, else the name. Synchronous; reads nothing. */
export function programToRun(program: string): string {
  return kept.get(program) ?? program
}

/** Test seam: forget every folder and answer. */
export function _resetInstallFoldersForTest(): void {
  declared.clear()
  kept.clear()
}
