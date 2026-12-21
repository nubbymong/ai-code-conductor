// What the updater tells Setup on Windows (2.1.3-beta.42, WAIT42 PR 5, #823).
//
// Two words, both fixed in this file and neither taken from anything a user, a page or a file can write:
//  - --updated: this is an update the app started, so Setup opens on Installing and skips the pages that ask what this install already
//    knows (the Welcome page, the licence and install folder pages, and a data or resources folder page whose folder is recorded), and
//    its last page starts the app by itself. A person who runs Setup gets every page, as before.
//  - /allusers or /currentuser: the kind of install this one replaces, so a machine with both kinds recorded is not asked which. It is
//    read from where the running program sits, and only when that is one of the two places Setup uses by default (under Program Files,
//    or under the user's own programs folder). Anywhere else the kind is left out and Setup decides it from its own records, as it
//    always did: it asks only when both kinds are recorded.
// Nothing else is passed: not the silent flag, not the force-run flag (it does nothing in a Setup with pages), not an install folder.
// macOS and Linux start as they always did, with no arguments of ours.
import { win32 } from 'node:path'

/** The flag that says an update started this Setup. */
export const UPDATED_ARGUMENT = '--updated'
const ALL_USERS = '/allusers'
const CURRENT_USER = '/currentuser'

/** `folder` as a comparable prefix: normalised, no trailing separator, lower case; null when it names nothing. */
function prefixOf(folder: string | undefined): string | null {
  if (typeof folder !== 'string' || folder.trim() === '') return null
  const norm = win32.normalize(folder).replace(/[\\/]+$/, '').toLowerCase()
  return norm === '' ? null : norm
}

/** Whether `file` lies under `folder` (a whole folder name, never a name that only starts with the same letters). */
function isUnder(file: string, folder: string | null): boolean {
  if (folder === null) return false
  return file.startsWith(`${folder}\\`)
}

/** The arguments the updater starts Setup with: on Windows, --updated and, where the place says it, the kind of install it replaces. */
export function updaterInstallerArguments(
  platform: NodeJS.Platform,
  exePath: string,
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  if (platform !== 'win32') return []
  const file = win32.normalize(typeof exePath === 'string' ? exePath : '').toLowerCase()
  const programFiles = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].map(prefixOf)
  if (programFiles.some((folder) => isUnder(file, folder))) return [UPDATED_ARGUMENT, ALL_USERS]
  const local = prefixOf(env.LOCALAPPDATA)
  if (local !== null && isUnder(file, `${local}\\programs`)) return [UPDATED_ARGUMENT, CURRENT_USER]
  return [UPDATED_ARGUMENT]
}
