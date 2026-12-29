// Whose a file or a folder is. Read only: nothing is changed here, and no
// rights list is judged. Three answers:
//
//   ours     this user's, or root's (on Windows SYSTEM's or the
//            Administrators group's)
//   other    the account of a person of this computer that is none of those;
//            with no name where Windows does not let this user see whose it is
//   unknown  everything else: a network share or a volume that keeps no
//            owner, a system or service account, no such account here, or no
//            answer
//
// On `unknown` a start goes on, with no question.
import { execFile } from 'child_process'
import { promises as fsp } from 'fs'
import * as path from 'path'
import { sameFolder } from './first-setup-folder'
import { readFolderOwnersWindows, type FolderOwnerRead } from './owner-only-folders'

export type Whose =
  | { kind: 'ours' }
  /** Both empty: Windows does not let this user see whose it is. */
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

/** The ids that stand for nobody, or for none set. */
const NO_ONE: readonly number[] = [65534, 65535, 4294967294, 4294967295]

/** Whether this id is in the range a person's account gets. On Linux an account from a directory service (LDAP, Active
 *  Directory) has one far above those of the computer's own. */
function personUid(uid: number, platform: NodeJS.Platform): boolean {
  if (platform === 'linux') return uid >= 1000 && !NO_ONE.includes(uid)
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

/** A link or a junction and the folder it leads to both count: another person's wins, one with a name first, then not
 *  known. */
function ofBoth(named: Whose, leadsTo: Whose): Whose {
  const place = (w: Whose): number => (w.kind === 'other' ? (w.owner ? 0 : 1) : w.kind === 'unknown' ? 2 : 3)
  return place(leadsTo) < place(named) ? leadsTo : named
}

const NOT_LOOKED = 'it could not be looked at'

/** Whose the folder at `dir` is (macOS, Linux). For a link, both the link and what it leads to (ofBoth). Answers
 *  `unknown` when nothing came back inside the limit. */
export function whosePosixFolder(dir: string, ports: PosixFolderPorts): Promise<Whose> {
  const look = async (): Promise<Whose> => {
    const at = await ports.lstat(dir)
    const own = await whoseUid(at.uid, ports)
    if (!at.isSymbolicLink()) return own
    const leadsTo = await ports.stat(dir).then((st) => st.uid, () => null)
    return ofBoth(own, leadsTo === null ? { kind: 'unknown', why: NOT_LOOKED } : await whoseUid(leadsTo, ports))
  }
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve({ kind: 'unknown', why: 'no answer in time' }), NAME_LIMIT_MS)
    look().then(
      (w) => { clearTimeout(late); resolve(w) },
      () => { clearTimeout(late); resolve({ kind: 'unknown', why: NOT_LOOKED }) },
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

/** Windows does not let this user see whose the folder is. */
const NOT_LET_SEE: Whose = { kind: 'other', name: '', owner: '' }

/** Whose a folder with this owner is (Windows). `user` is the SID of the user the app runs as. */
export function whoseSid(read: FolderOwnerRead, user: string): Whose {
  if (read.refused) return NOT_LET_SEE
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
  /** Whether a link or a junction stands at the path itself. */
  isLink(p: string): Promise<boolean>
  read(dirs: readonly string[]): ReturnType<typeof readFolderOwnersWindows>
}

export const windowsFolderPorts = (): WindowsFolderPorts => ({
  realpath: (p) => fsp.realpath(p),
  isLink: (p) => fsp.lstat(p).then((st) => st.isSymbolicLink(), () => false),
  read: (dirs) => readFolderOwnersWindows(dirs),
})

/** Whose each of these folders is (Windows), in their order, by one read. Where a path leads elsewhere (a junction or
 *  a link in it), both are read and both count (ofBoth). A network share is not read and not known, also by a drive's
 *  letter or through a link: of a link on this computer that leads to one, the link is. A path that cannot be followed is read as named,
 *  and what it leads to is not known, or not let see where a link leads to a folder this user may not look at. Null when
 *  the read gave no answer. */
export async function whoseWindowsFolders(dirs: readonly string[], ports: WindowsFolderPorts = windowsFolderPorts()): Promise<Whose[] | null> {
  // The long form of a path on this computer (\\?\...) is no share.
  const onShare = (p: string): boolean => p.startsWith('\\\\') && !p.startsWith('\\\\?\\')
  const notKnown: Whose = { kind: 'unknown', why: 'it is on a network share, or its path cannot be followed' }
  // Whether a path is on a share: by the folder it is in or, where that cannot be followed, by its drive. A drive that
  // does not say where it leads counts as one that leads to a share.
  const insideShare = async (d: string): Promise<boolean> => onShare(d) || ports.realpath(path.win32.dirname(d)).then(onShare,
    () => ports.realpath(path.win32.parse(d).root).then(onShare, () => true))
  /** What is read for each folder: the path as named, and where it leads when that is elsewhere; `rest`: what is so of
   *  the part of it that is not read. */
  const asked = await Promise.all(dirs.map(async (d): Promise<{ paths: string[]; rest?: Whose }> => {
    let p: string
    try {
      p = await ports.realpath(d)
    } catch (err) {
      if (await insideShare(d)) return { paths: [], rest: notKnown }
      const code = (err as NodeJS.ErrnoException)?.code
      return { paths: [d], rest: (code === 'EPERM' || code === 'EACCES') && await ports.isLink(d) ? NOT_LET_SEE : notKnown }
    }
    if (onShare(p)) return { paths: await ports.isLink(d) && !(await insideShare(d)) ? [d] : [], rest: notKnown }
    // The read does not take the long form: read as named.
    return { paths: p.startsWith('\\\\') || sameFolder(d, p, 'win32') ? [d] : [d, p] }
  }))
  const local = asked.flatMap((a) => a.paths)
  const got = local.length > 0 ? await ports.read(local) : null
  if (local.length > 0 && !got) return null
  let at = 0
  return asked.map(({ paths, rest }): Whose => {
    const read = paths.map(() => whoseSid(got!.folders[at++], got!.user))
    return (rest ? [...read, rest] : read).reduce(ofBoth)
  })
}
