// The move of the first run's data folder (2.1.3-beta.45). The setup signs in on its first page and names the folder
// on its last, so another folder means the app starts again once and moves what that run wrote, before anything opens
// a file. Nothing here writes to the log: the log is a file of the folder being moved. The caller says what came of it.
//
// The rules, in order: a folder that holds anything else is refused; the new folder is made this user's alone before
// anything is put in it; every file is copied, flushed to the disk and checked by size and hash; only then is the folder
// recorded; only then is the old one taken away, one entry at a time, a file only against its copy. Anything that fails
// leaves everything where it was.
//
// LINKS ARE NEVER FOLLOWED. An account's home holds folder links (junctions on Windows) into the person's real home
// and second names of the files there. Every entry is looked at with lstat first. A link the app makes is not read and
// not copied: it is taken away as a link, and made again in the new place. Any other link, and anything that is
// neither a plain file nor a plain folder, stops the move. One kind of folder is not looked into: what an assistant's
// package declares its program makes in an account home for one run. It is not copied, and the old one is emptied
// without going through a link.
import { createHash } from 'crypto'
import { createReadStream, constants } from 'fs'
import type { BigIntStats } from 'fs'
import * as fs from 'fs/promises'
import * as path from 'path'
import { isValidProfileId, PROFILES_ROOT_DIRNAME } from './profile-id'
import type { ProviderHomeThrowaway } from './providers/core'
import type { FolderMoveFailure } from '../shared/first-setup'

/** The note in the new folder while the move is under way: what was put there, so that a start after a crash knows its
 *  own copy from someone else's files, and finishes taking the old folder away. */
export const FIRST_RUN_MOVE_MARK = '.first-run-move.json'
const MARK_TMP = `${FIRST_RUN_MOVE_MARK}.tmp`
/** The note in the old folder of the folder chosen for the next start (first-setup-folder.ts): the app's own, never
 *  copied. */
export const FIRST_RUN_MOVE_PENDING = '.first-run-move-pending.json'
/** The Finder's own note about a folder: not copied, and no reason to call a folder used. */
const FINDER_NOTE = '.DS_Store'

/** What the app itself links into an account's home, told by its place and its target. */
export interface HomeLinks {
  realHome: string
  /** The shared settings folder of the real home, and the names in it each account's folder links to. */
  sharedRoot: string
  sharedNames: readonly string[]
  /** Whether an entry of the real home is mirrored into an account home (account-profiles.ts mirrorsHomeEntry). */
  mirrored(name: string): boolean
}

export type FirstRunMoveStep = 'marked' | 'copied' | 'recorded'

export interface FirstRunMovePorts {
  platform?: NodeJS.Platform
  /** The move is for a setup under way, never for a person who already used the app. */
  setupUnderWay(): boolean
  /** Why `dir` cannot be the data folder, or null: the app's one folder rule, handed in. */
  folderRefusal(dir: string): string | null
  /** Makes `dir` this user's alone, making it if it is not there; false when that could not be done. */
  makePrivate(dir: string): Promise<boolean>
  /** Records `to` as the data folder, the resources folder being the one inside it: both or neither (a half saved
   *  record is put back by the caller). Its answer is not read: isRecorded says what was saved. */
  record(to: string): unknown
  /** Whether `to` is the recorded data folder now. The old folder is taken away only while it is, and a recorded
   *  folder is never copied over. Throws where that cannot be read, and then nothing more is taken from either folder. */
  isRecorded(to: string): boolean
  links: HomeLinks
  /** What the assistants' packages say their programs make in an account home for one run (homeThrowaway). */
  throwaway: readonly ProviderHomeThrowaway[]
  /** Entries of the old folder that are not the move's, by their path below it: neither copied, looked into nor taken
   *  away. */
  stays?: readonly string[]
  /** Makes one account home's links again in its new place (account-profiles.ts setupProfileLinks). */
  relink(homeName: string): void | Promise<void>
  /** Test seams: the copy of one file, and a place to stop at between the steps. */
  copy?(from: string, to: string): Promise<void>
  checkpoint?(step: FirstRunMoveStep): void | Promise<void>
}

export type FirstRunMoveFailure = FolderMoveFailure
export type FirstRunMoveResult =
  /** `left`: what could not be taken out of the old folder, or linked again, by its path below the folder. */
  | { moved: true; left: string[] }
  | { moved: false; why: FirstRunMoveFailure; detail?: string }

interface FoundFile { rel: string; size: string; mtime: string }
interface Found { dirs: Array<{ rel: string; mode: number }>; files: FoundFile[]; links: string[]; throwaway: string[] }
interface Mark extends Found { v: 1; from: string; state: 'copying' | 'recorded' }

const lstatOrNull = (p: string): Promise<BigIntStats | null> => fs.lstat(p, { bigint: true }).catch((err: NodeJS.ErrnoException) => {
  if (err.code === 'ENOENT') return null
  throw err
})
const caseless = (platform: NodeJS.Platform): boolean => platform === 'win32' || platform === 'darwin'
function spelling(p: string, platform: NodeJS.Platform): string {
  const out = path.resolve(p.replace(/^\\\\\?\\/, ''))
  return caseless(platform) ? out.toLowerCase() : out
}
const holds = (outer: string, inner: string): boolean => inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep)

/** `p` with the links of its existing part resolved, to compare two folders by where they are. */
async function whereIs(p: string): Promise<string> {
  const rest: string[] = []
  let at = path.resolve(p)
  for (;;) {
    try { return path.join(await fs.realpath(at), ...rest) } catch { /* not there yet */ }
    const up = path.dirname(at)
    if (up === at) return path.resolve(p)
    rest.unshift(path.basename(at))
    at = up
  }
}

/** For an entry at `rel`, the real target of the link or second name the app itself makes there, or null where it
 *  makes none. Only in an account's home. */
function appLinkTarget(rel: string, links: HomeLinks): string | null {
  const parts = rel.split(path.sep)
  if (parts.length < 4 || parts[0] !== 'resources' || parts[1] !== PROFILES_ROOT_DIRNAME) return null
  const inHome = parts.slice(3)
  if (inHome.length === 2 && inHome[0] === '.claude' && links.sharedNames.includes(inHome[1])) return path.join(links.sharedRoot, inHome[1])
  if (inHome.length !== 1) return null
  // The layout before the account's own settings folder, and the mirror of the real home.
  if (links.sharedNames.includes(inHome[0])) return path.join(links.sharedRoot, inHome[0])
  return links.mirrored(inHome[0]) ? path.join(links.realHome, inHome[0]) : null
}

/** Whether `rel` is a folder a package declares as made for one run: by its exact place below one account home. */
function isThrowaway(rel: string, declared: readonly ProviderHomeThrowaway[]): boolean {
  const [top, homes, , ...below] = rel.split(path.sep)
  return top === 'resources' && declared.some((d) => d.homesDir === homes && d.folders.some((folder) => folder.join('/') === below.join('/')))
}

/** Empties a folder and takes it away without going through a link: a link as a link, a file as a file, the folders
 *  from the inside out. */
async function removeThrowaway(dir: string): Promise<void> {
  for (const name of await fs.readdir(dir)) {
    const full = path.join(dir, name)
    const st = await fs.lstat(full)
    if (st.isDirectory()) await removeThrowaway(full)
    else if (st.isSymbolicLink()) await removeLink(full)
    else await fs.unlink(full)
  }
  await fs.rmdir(dir)
}

/** The entry itself, never what it leads to. */
const removeLink = (full: string): Promise<void> => fs.rmdir(full).catch(() => fs.unlink(full))

async function isSecondNameOf(st: BigIntStats, target: string): Promise<boolean> {
  const other = await lstatOrNull(target).catch(() => null)
  return !!other && other.isFile() && other.dev === st.dev && other.ino === st.ino
}

/** Whether the entry at `rel` is one that stays in the old folder. */
const staying = (rel: string, ports: FirstRunMovePorts, platform: NodeJS.Platform): boolean =>
  (ports.stays ?? []).some((kept) => (caseless(platform) ? kept.toLowerCase() === rel.toLowerCase() : kept === rel))

/** Everything in `root`, looked at with lstat and never gone through a link; or the first entry that stops a move. */
async function look(root: string, ports: FirstRunMovePorts, platform: NodeJS.Platform): Promise<Found | { unknown: string }> {
  const found: Found = { dirs: [], files: [], links: [], throwaway: [] }
  /** Files with more than one name: how many the system says, and how many were met inside. */
  const named = new Map<string, { rel: string; names: bigint; met: bigint }>()
  const walk = async (rel: string): Promise<string | null> => {
    for (const name of (await fs.readdir(path.join(root, rel))).sort()) {
      const at = rel ? path.join(rel, name) : name
      if (name === FINDER_NOTE || at === FIRST_RUN_MOVE_PENDING || staying(at, ports, platform)) continue
      if (at === FIRST_RUN_MOVE_MARK || at === MARK_TMP) return at
      const full = path.join(root, at)
      const st = await fs.lstat(full, { bigint: true })
      const target = appLinkTarget(at, ports.links)
      if (st.isSymbolicLink()) {
        const to = await fs.readlink(full)
        if (target && path.isAbsolute(to) && spelling(to, platform) === spelling(target, platform)) { found.links.push(at); continue }
        return at
      }
      if (st.isDirectory()) {
        if (isThrowaway(at, ports.throwaway)) { found.throwaway.push(at); continue }
        found.dirs.push({ rel: at, mode: Number(st.mode) & 0o777 })
        const stop = await walk(at)
        if (stop) return stop
        continue
      }
      if (!st.isFile()) return at
      if (target && await isSecondNameOf(st, target)) { found.links.push(at); continue }
      if (st.nlink > 1n) {
        const key = `${st.dev}:${st.ino}`
        const seen = named.get(key)
        if (seen) seen.met += 1n
        else named.set(key, { rel: at, names: st.nlink, met: 1n })
      }
      found.files.push({ rel: at, size: String(st.size), mtime: String(st.mtimeNs) })
    }
    return null
  }
  const stop = await walk('')
  if (stop) return { unknown: stop }
  // A second name of something outside the folder, at a place the app makes none: not the app's to copy.
  for (const file of named.values()) if (file.met < file.names) return { unknown: file.rel }
  return found
}

/** The hash of `file`, or of its bytes up to and with `end`. */
async function digest(file: string, end?: number): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file, { end })) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Whether every folder between `root` and `rel` is still a plain folder, so that taking `rel` away takes it from
 *  here and from nowhere a link leads. */
async function underPlainFolders(root: string, rel: string): Promise<boolean> {
  let at = root
  for (const part of ['', ...rel.split(path.sep).slice(0, -1)]) {
    at = path.join(at, part)
    const st = await lstatOrNull(at)
    if (!st || !st.isDirectory()) return false
  }
  return true
}
const deepestFirst = (dirs: readonly string[]): string[] => [...dirs].sort((a, b) => b.split(path.sep).length - a.split(path.sep).length)

const plainName = (rel: unknown): rel is string => typeof rel === 'string' && rel !== '' && !path.isAbsolute(rel) && rel.split(/[\\/]/).every((s) => s !== '' && s !== '.' && s !== '..')

/** The note in `to`, or null where there is none that reads whole. */
async function readMark(to: string): Promise<Mark | null> {
  const file = path.join(to, FIRST_RUN_MOVE_MARK)
  const st = await lstatOrNull(file)
  if (!st || !st.isFile()) return null
  try {
    const m = JSON.parse(await fs.readFile(file, 'utf8')) as Mark
    const whole = m?.v === 1 && typeof m.from === 'string' && (m.state === 'copying' || m.state === 'recorded')
      && Array.isArray(m.dirs) && m.dirs.every((d) => plainName(d?.rel))
      && Array.isArray(m.files) && m.files.every((f) => plainName(f?.rel))
      && Array.isArray(m.links) && m.links.every(plainName) && Array.isArray(m.throwaway) && m.throwaway.every(plainName)
    return whole ? m : null
  } catch {
    return null
  }
}

/** Has the system write what it still holds of `file` to the disk. Windows flushes only through a handle that may
 *  write, which a read-only file refuses, so there that mark is lifted for the moment. */
async function flush(file: string): Promise<void> {
  const windows = process.platform === 'win32'
  const mode = windows ? (await fs.stat(file)).mode & 0o777 : 0
  const readOnly = windows && !(mode & 0o200)
  if (readOnly) await fs.chmod(file, 0o600)
  const handle = await fs.open(file, windows ? 'r+' : 'r')
  try { await handle.sync() } finally { await handle.close() }
  if (readOnly) await fs.chmod(file, mode)
}

/** The same for a folder's list of names, where the system allows it: Windows and some file systems do not. */
async function flushFolder(dir: string): Promise<void> {
  if (process.platform === 'win32') return
  const handle = await fs.open(dir, 'r').catch(() => null)
  if (!handle) return
  try {
    await handle.sync()
  } catch (err) {
    if (!['EINVAL', 'ENOTSUP', 'EPERM', 'EBADF', 'EISDIR'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err
  } finally {
    await handle.close()
  }
}

async function writeMark(to: string, mark: Mark): Promise<void> {
  const tmp = path.join(to, MARK_TMP)
  await fs.rm(tmp, { force: true })
  await fs.writeFile(tmp, JSON.stringify(mark), { flag: 'wx', mode: 0o600 })
  await flush(tmp)
  await fs.rename(tmp, path.join(to, FIRST_RUN_MOVE_MARK))
  await flushFolder(to)
}

/** Takes the app's own unfinished copy out of `to`: these files, these folders where nothing is left in them, and the
 *  note. */
async function clearCopy(to: string, files: readonly string[], dirs: readonly string[]): Promise<void> {
  for (const rel of files) {
    if (!(await underPlainFolders(to, rel))) continue
    const full = path.join(to, rel)
    if ((await lstatOrNull(full))?.isFile()) await fs.unlink(full).catch(() => {})
  }
  for (const rel of deepestFirst(dirs)) {
    if (await underPlainFolders(to, rel)) await fs.rmdir(path.join(to, rel)).catch(() => {})
  }
  await fs.rm(path.join(to, MARK_TMP), { force: true }).catch(() => {})
  await fs.rm(path.join(to, FIRST_RUN_MOVE_MARK), { force: true }).catch(() => {})
}

type Target = { is: 'absent' | 'empty' } | { is: 'ours'; mark: Mark } | { is: 'used' } | { is: 'unusable' }

/** Whether the nearest thing above `p` that is there is a folder (Windows answers "not there" for a path below a file). */
async function folderCanBeMade(p: string): Promise<boolean> {
  for (let at = path.dirname(path.resolve(p)); ; at = path.dirname(at)) {
    const st = await fs.stat(at).catch(() => null)
    if (st) return st.isDirectory()
    if (path.dirname(at) === at) return false
  }
}

/** Whether `to` holds anything that is not a part of the move the note tells of: each folder a listed one, each file a
 *  listed one that is no larger than noted and is a beginning of the file it copies. */
async function holdsOthers(from: string, to: string, mark: Mark): Promise<boolean> {
  const dirs = new Set(mark.dirs.map((d) => d.rel))
  const files = new Map(mark.files.map((f) => [f.rel, f.size]))
  const walk = async (rel: string): Promise<boolean> => {
    for (const name of await fs.readdir(path.join(to, rel))) {
      if (name === FINDER_NOTE) continue
      const at = rel ? path.join(rel, name) : name
      const st = await fs.lstat(path.join(to, at), { bigint: true })
      if (st.isDirectory() && dirs.has(at)) {
        if (await walk(at)) return true
        continue
      }
      if (!st.isFile()) return true
      if (at === FIRST_RUN_MOVE_MARK || at === MARK_TMP) continue
      const noted = files.get(at)
      if (noted === undefined || st.size > BigInt(noted)) return true
      const original = (await underPlainFolders(from, at)) ? await lstatOrNull(path.join(from, at)) : null
      if (!original?.isFile()) return true
      if (st.size > 0n && (await digest(path.join(to, at))) !== (await digest(path.join(from, at), Number(st.size) - 1))) return true
    }
    return false
  }
  return walk('')
}

/** `recorded`: the app's data folder is `to` already. */
async function targetState(from: string, to: string, platform: NodeJS.Platform, recorded: boolean): Promise<Target> {
  let names: string[]
  try {
    const st = await lstatOrNull(to)
    if (!st) return (await folderCanBeMade(to)) ? { is: 'absent' } : { is: 'unusable' }
    if (!st.isDirectory()) return { is: 'unusable' }
    names = (await fs.readdir(to)).filter((n) => n !== FINDER_NOTE)
  } catch {
    return { is: 'unusable' }
  }
  // A folder that holds only the app's half written note is one a start was cut off in: nothing was copied yet.
  if (names.length === 0 || (names.length === 1 && names[0] === MARK_TMP)) return { is: 'empty' }
  const mark = await readMark(to)
  if (!mark || spelling(mark.from, platform) !== spelling(from, platform)) return { is: 'used' }
  // Recorded, or noted as recorded: what becomes of it is the caller's, and it is no half made copy.
  if (recorded || mark.state === 'recorded') return { is: 'ours', mark }
  // A copy that was cut off.
  return (await holdsOthers(from, to, mark)) ? { is: 'used' } : { is: 'ours', mark }
}

/** The old folder taken away, only once the new one is recorded: each entry the note lists, a link as a link and a folder
 *  only when nothing is left in it. Then the account homes are linked again in the new place. `resumed`: this start did
 *  not check the copies itself, so each is compared by its content here too. */
async function takeOldAway(from: string, to: string, mark: Mark, ports: FirstRunMovePorts, resumed: boolean): Promise<string[]> {
  const left: string[] = []
  // A note that cannot be rewritten does not matter: what decides is the record itself (isRecorded).
  await writeMark(to, { ...mark, state: 'recorded' }).catch(() => {})
  const take = async (rel: string, one: (full: string, st: BigIntStats) => Promise<boolean>): Promise<void> => {
    try {
      if (!(await lstatOrNull(from))) return
      if (!(await underPlainFolders(from, rel))) { if (await lstatOrNull(path.join(from, rel))) left.push(rel); return }
      const full = path.join(from, rel)
      const st = await lstatOrNull(full)
      if (st && !(await one(full, st))) left.push(rel)
    } catch {
      left.push(rel)
    }
  }
  for (const rel of mark.links) {
    await take(rel, async (full, st) => {
      if (st.isSymbolicLink()) {
        await removeLink(full)
        return true
      }
      const target = appLinkTarget(rel, ports.links)
      if (!st.isFile() || !target || !(await isSecondNameOf(st, target))) return false
      await fs.unlink(full)
      return true
    })
  }
  for (const file of mark.files) {
    await take(file.rel, async (full, st) => {
      // The old file goes only if it is unchanged and its copy is a plain file of the noted size, else it stays.
      const copy = path.join(to, file.rel)
      const there = (await underPlainFolders(to, file.rel)) ? await lstatOrNull(copy) : null
      if (!st.isFile() || !there?.isFile() || String(st.size) !== file.size || String(there.size) !== file.size || String(st.mtimeNs) !== file.mtime) return false
      if (resumed && (await digest(full)) !== (await digest(copy))) return false
      await fs.unlink(full)
      return true
    })
  }
  for (const rel of mark.throwaway) {
    // A folder here, and one a package declares, whatever the note says.
    await take(rel, async (full, st) => {
      if (!st.isDirectory() || !isThrowaway(rel, ports.throwaway)) return false
      await removeThrowaway(full)
      return true
    })
  }
  for (const rel of deepestFirst(mark.dirs.map((d) => d.rel))) {
    await take(rel, async (full, st) => {
      if (!st.isDirectory()) return false
      await fs.rm(path.join(full, FINDER_NOTE), { force: true })
      await fs.rmdir(full)
      return true
    })
  }
  try {
    if ((await lstatOrNull(from))?.isDirectory()) {
      await fs.rm(path.join(from, FINDER_NOTE), { force: true })
      await fs.rmdir(from)
    }
  } catch {
    // What is still in it, by its first level, but for what stays by its name and the note of the chosen folder (the
    // caller takes that away); the folder itself where that cannot be read.
    const names = await fs.readdir(from).catch((): string[] => [])
    left.push(...(names.length ? names.filter((name) => name !== FIRST_RUN_MOVE_PENDING && !left.includes(name) && !staying(name, ports, ports.platform ?? process.platform)) : ['.']))
  }
  for (const { rel } of mark.dirs) {
    const parts = rel.split(path.sep)
    if (parts.length !== 3 || parts[0] !== 'resources' || parts[1] !== PROFILES_ROOT_DIRNAME || !isValidProfileId(parts[2])) continue
    try { await ports.relink(parts[2]) } catch { left.push(rel) }
  }
  await fs.rm(path.join(to, FIRST_RUN_MOVE_MARK), { force: true }).catch(() => {})
  return left
}

const no = (why: FirstRunMoveFailure, detail?: string): FirstRunMoveResult => ({ moved: false, why, ...(detail ? { detail } : {}) })
const said = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Why `to` cannot take the folder at `from` by where the two are: the app's folder rule, or one inside the other. */
async function placeRefusal(from: string, to: string, folderRefusal: (dir: string) => string | null, platform: NodeJS.Platform): Promise<string | null> {
  const refused = folderRefusal(to)
  if (refused !== null) return refused
  const [was, willBe] = [spelling(await whereIs(from), platform), spelling(await whereIs(to), platform)]
  return holds(was, willBe) || holds(willBe, was) ? 'one folder is inside the other' : null
}

/** Why `to` cannot take the folder at `from`, by the move's own rules before anything is written, or null: the page
 *  asks this as a folder is chosen. */
export async function newFolderRefusal(
  from: string,
  to: string,
  folderRefusal: (dir: string) => string | null,
  platform: NodeJS.Platform = process.platform,
): Promise<'folder-refused' | 'not-empty' | null> {
  if (await placeRefusal(from, to, folderRefusal, platform) !== null) return 'folder-refused'
  const target = await targetState(from, to, platform, false).catch((): Target => ({ is: 'unusable' }))
  return target.is === 'unusable' ? 'folder-refused' : target.is === 'used' ? 'not-empty' : null
}

/** Moves the first run's data folder `from` to `to`. Run again after a crash, it goes on from where the folders are. */
export async function moveFirstRunFolder(from: string, to: string, ports: FirstRunMovePorts): Promise<FirstRunMoveResult> {
  const platform = ports.platform ?? process.platform
  if (spelling(from, platform) === spelling(to, platform)) return no('nothing-to-move')
  // A new folder that cannot be read is one that cannot be used.
  const target = await targetState(from, to, platform, ports.isRecorded(to)).catch((): Target => ({ is: 'unusable' }))
  if (target.is === 'ours') {
    // Recorded already: only the taking away is left, whatever has become of the old folder.
    if (ports.isRecorded(to)) return { moved: true, left: await takeOldAway(from, to, target.mark, ports, true) }
    // Noted as recorded and no longer so: nothing of either folder is touched.
    if (target.mark.state === 'recorded') return no('not-empty')
  }

  if (!ports.setupUnderWay()) return no('not-in-setup')
  const refused = await placeRefusal(from, to, ports.folderRefusal, platform)
  if (refused !== null) return no('folder-refused', refused)
  if (!(await lstatOrNull(from))?.isDirectory()) return no('nothing-to-move')
  if (target.is === 'unusable') return no('folder-refused', 'not a folder that can be used')
  if (target.is === 'used') return no('not-empty')

  let found: Found | { unknown: string }
  try { found = await look(from, ports, platform) } catch (err) { return no('copy-failed', said(err)) }
  if ('unknown' in found) return no('unknown-entry', found.unknown)

  const made = target.is === 'absent'
  /** Takes the new folder away again when this run made it, and it is empty. */
  const unmake = async (): Promise<void> => { if (made) await fs.rmdir(to).catch(() => {}) }
  try {
    if (!(await ports.makePrivate(to)) || !(await lstatOrNull(to))?.isDirectory()) { await unmake(); return no('not-private') }
    if (target.is === 'ours') await clearCopy(to, target.mark.files.map((f) => f.rel), target.mark.dirs.map((d) => d.rel))
  } catch (err) {
    await unmake()
    return no('not-private', said(err))
  }

  const mark: Mark = { v: 1, from, state: 'copying', ...found }
  // What this run has put in the new folder: all that it takes away again.
  const wrote = { files: [] as string[], dirs: [] as string[] }
  const undo = async (): Promise<void> => { await clearCopy(to, wrote.files, wrote.dirs).catch(() => {}); await unmake() }
  try {
    await writeMark(to, mark)
  } catch (err) {
    await undo()
    return no('copy-failed', said(err))
  }
  await ports.checkpoint?.('marked')

  const copy = ports.copy ?? ((a: string, b: string) => fs.copyFile(a, b, constants.COPYFILE_EXCL))
  try {
    for (const dir of found.dirs) {
      await fs.mkdir(path.join(to, dir.rel))
      wrote.dirs.push(dir.rel)
    }
    for (const file of found.files) {
      const [source, dest] = [path.join(from, file.rel), path.join(to, file.rel)]
      // Only a name that is free now can become this run's: whatever a copy says of another one, it is not ours.
      const free = !(await lstatOrNull(dest))
      if (free) wrote.files.push(file.rel)
      try {
        await copy(source, dest)
      } catch (err) {
        // A name taken between the look and the copy is not this run's either.
        if (free && (err as NodeJS.ErrnoException).code === 'EEXIST') wrote.files.pop()
        throw err
      }
      const st = await fs.lstat(source)
      await fs.utimes(dest, st.atime, st.mtime).catch(() => {})
      await flush(dest)
    }
    // Each folder's own rights, once it is filled.
    if (platform !== 'win32') for (const dir of found.dirs) await fs.chmod(path.join(to, dir.rel), dir.mode)
  } catch (err) {
    await undo()
    return no('copy-failed', said(err))
  }
  await ports.checkpoint?.('copied')

  // Every file by size and hash, and the old folder looked at once more: it must hold what was copied, unchanged.
  try {
    for (const file of found.files) {
      const [source, dest] = [path.join(from, file.rel), path.join(to, file.rel)]
      const [a, b] = [await fs.lstat(source, { bigint: true }), await fs.lstat(dest, { bigint: true })]
      if (!a.isFile() || !b.isFile() || String(a.size) !== file.size || b.size !== a.size || (await digest(source)) !== (await digest(dest))) {
        await undo()
        return no('changed', file.rel)
      }
    }
    const again = await look(from, ports, platform)
    if ('unknown' in again || JSON.stringify(again) !== JSON.stringify(found)) { await undo(); return no('changed') }
    // Each folder's names, and the new folder's own where this run made it, on the disk before the record.
    for (const dir of [...deepestFirst(wrote.dirs).map((rel) => path.join(to, rel)), to, ...(made ? [path.dirname(to)] : [])]) await flushFolder(dir)
  } catch (err) {
    await undo()
    return no('changed', said(err))
  }

  try { await ports.record(to) } catch { /* what is recorded decides */ }
  // A copy the app now points at is never taken away, and an old folder only while the app points at the new one.
  if (!ports.isRecorded(to)) { await undo(); return no('record-failed') }
  await ports.checkpoint?.('recorded')
  return { moved: true, left: await takeOldAway(from, to, mark, ports, false) }
}
