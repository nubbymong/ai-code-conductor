// Whose a file or a folder is. Read only: nothing is changed here, and no
// rights list is judged. Three answers:
//
//   ours     this user's, or root's (on Windows SYSTEM's or the
//            Administrators group's)
//   other    the account of a person of this computer that is none of those
//   unknown  everything else: a network share or a volume that keeps no
//            owner, a system or service account, no such account here, or no
//            answer
//
// On `unknown` a start goes on, with no question.
import { execFile } from 'child_process'
import { promises as fsp } from 'fs'
import { sameFolder } from './first-setup-folder'
import { readFolderOwnersWindows, type FolderOwnerRead } from './owner-only-folders'

export type Whose =
  | { kind: 'ours' }
  | { kind: 'other'; name: string; owner: string }
  | { kind: 'unknown'; why: string }

/** `id`, by its full path. */
export const ID_PROGRAM = '/usr/bin/id'
/** How long the name of an account is waited for. */
export const NAME_LIMIT_MS = 2000

/** The name of the account with this id, or null when the computer has none or does not say in time. */
export function accountName(uid: number): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(ID_PROGRAM, ['-un', String(uid)], { timeout: NAME_LIMIT_MS }, (err, stdout) => {
        const name = err ? '' : String(stdout).trim()
        // A name of digits alone is the id itself, handed back where there is no name.
        resolve(name && !/^\d+$/.test(name) ? name : null)
      })
    } catch {
      resolve(null)
    }
  })
}

/** Whether this id is in the range a person's account gets. */
function personUid(uid: number, platform: NodeJS.Platform): boolean {
  if (platform === 'linux') return uid >= 1000 && uid <= 65533
  // Above the signed range are the ids macOS writes for nobody and no one.
  if (platform === 'darwin') return uid >= 501 && uid <= 0x7fffffff
  return false
}

export interface UidPorts {
  platform: NodeJS.Platform
  me: number
  nameOf(uid: number): Promise<string | null>
}

/** Whose a file with this owner id is (macOS, Linux). */
export async function whoseUid(uid: number, ports: UidPorts): Promise<Whose> {
  if (uid === 0 || uid === ports.me) return { kind: 'ours' }
  if (!personUid(uid, ports.platform)) return { kind: 'unknown', why: 'not the id of a person' }
  const name = await ports.nameOf(uid)
  if (!name || name === 'nobody' || name.startsWith('_')) return { kind: 'unknown', why: 'no account of a person here has that id' }
  return { kind: 'other', name, owner: String(uid) }
}

export interface PosixFolderPorts extends UidPorts {
  lstat(p: string): Promise<{ uid: number; isSymbolicLink(): boolean }>
  stat(p: string): Promise<{ uid: number }>
}

/** A link or a junction and the folder it leads to both count: another person's wins, then not known. */
function ofBoth(named: Whose, leadsTo: Whose): Whose {
  for (const kind of ['other', 'unknown'] as const) {
    const found = [named, leadsTo].find((w) => w.kind === kind)
    if (found) return found
  }
  return named
}

/** Whose the folder at `dir` is (macOS, Linux). For a link, both the link and what it leads to (ofBoth). Answers
 *  `unknown` when nothing came back inside the limit. */
export function whosePosixFolder(dir: string, ports: PosixFolderPorts): Promise<Whose> {
  const look = async (): Promise<Whose> => {
    const at = await ports.lstat(dir)
    const own = await whoseUid(at.uid, ports)
    if (!at.isSymbolicLink()) return own
    return ofBoth(own, await whoseUid((await ports.stat(dir)).uid, ports))
  }
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve({ kind: 'unknown', why: 'no answer in time' }), NAME_LIMIT_MS)
    look().then(
      (w) => { clearTimeout(late); resolve(w) },
      () => { clearTimeout(late); resolve({ kind: 'unknown', why: 'it could not be looked at' }) },
    )
  })
}

export const posixFolderPorts = (): PosixFolderPorts => ({
  platform: process.platform,
  me: process.getuid?.() ?? 0,
  nameOf: accountName,
  lstat: (p) => fsp.lstat(p),
  stat: (p) => fsp.stat(p),
})

/** SYSTEM and the Administrators group. */
const SYSTEM_SIDS: readonly string[] = ['S-1-5-18', 'S-1-5-32-544']
/** An account of a person: a local or domain account, one of a work or school directory, or one of the two
 *  built-in accounts SDDL writes short (the Administrator and the Guest). */
const PERSON_SID = /^(?:S-1-5-21-|S-1-12-1-)|^(?:LA|LG)$/

/** A name that is the id over again: bare, or in SDDL (`O:S-1-...`), which is what Windows PowerShell gives for an
 *  owner it has no name for. No account's name holds a colon. */
const NAMED_BY_ID = /^(?:O:|S-1-)/

/** Whose a folder with this owner is (Windows). `user` is the SID of the user the app runs as. */
export function whoseSid(read: FolderOwnerRead, user: string): Whose {
  if (read.missing || read.error) return { kind: 'unknown', why: 'it could not be read' }
  const { owner, name } = read
  if (!owner) return { kind: 'unknown', why: 'it names no owner' }
  if (owner === user || SYSTEM_SIDS.includes(owner)) return { kind: 'ours' }
  if (!PERSON_SID.test(owner)) return { kind: 'unknown', why: 'its owner is not the account of a person' }
  if (!name || NAMED_BY_ID.test(name)) return { kind: 'unknown', why: 'no account of this computer is its owner' }
  return { kind: 'other', name, owner }
}

export interface WindowsFolderPorts {
  realpath(p: string): Promise<string>
  read(dirs: readonly string[]): ReturnType<typeof readFolderOwnersWindows>
}

export const windowsFolderPorts = (): WindowsFolderPorts => ({
  realpath: (p) => fsp.realpath(p),
  read: (dirs) => readFolderOwnersWindows(dirs),
})

/** Whose each of these folders is (Windows), in their order. A folder that leads to a network share, or whose path
 *  cannot be followed, is not known and is not asked about; the rest are read in one call. Where a path leads
 *  elsewhere (a junction or a link in it), both are read and both count (ofBoth). Null when that call gave no
 *  answer. */
export async function whoseWindowsFolders(dirs: readonly string[], ports: WindowsFolderPorts = windowsFolderPorts()): Promise<Whose[] | null> {
  /** What is read for each folder: the path as named, and where it leads when that is elsewhere. */
  const asked = await Promise.all(dirs.map((d) => ports.realpath(d).then(
    (p) => {
      // The long form of a path on this computer (\\?\...) is not one the read takes: read as named.
      if (p.startsWith('\\\\?\\')) return [d]
      // A share (\\server\...).
      if (p.startsWith('\\\\')) return null
      return sameFolder(d, p, 'win32') ? [d] : [d, p]
    },
    () => null,
  )))
  const local = asked.flatMap((paths) => paths ?? [])
  const got = local.length > 0 ? await ports.read(local) : null
  if (local.length > 0 && !got) return null
  let at = 0
  return asked.map((paths): Whose => (paths === null
    ? { kind: 'unknown', why: 'it is on a network share, or its path cannot be followed' }
    : paths.map(() => whoseSid(got!.folders[at++], got!.user)).reduce(ofBoth)))
}
