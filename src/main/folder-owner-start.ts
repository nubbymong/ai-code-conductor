// What a start does about whose its files and folders are (folder-owner.ts).
// index.ts puts its steps in the chain before the app's window: they answer the
// line the start stops with, or null, and nothing of the data or resources
// folders is read before they have answered.
//
// The data folder, the resources folder and the CONFIG folder in it
// (folderOwnerStep): another person's folder is asked about once, before the
// start reads anything from it. On macOS and Linux each start looks. On
// Windows the look takes a few seconds, so it runs beside the start and its
// answer is kept in a file of the app's own (Electron's userData, never in a
// folder judged here): another account's folder is asked about at the next
// start. A start waits only for a folder whose owner was known and that is now
// another folder, and for a question not yet answered. While this step runs no
// line goes to the log file, which is in the data folder.
import { app, dialog } from 'electron'
import { promises as fsp } from 'fs'
import * as path from 'path'
import { APP_NAME } from '../shared/app-name'
import { atomicWriteFileDurable } from './atomic-write'
import { dataFoldersUnreadable, getDataDirectory, getResourcesDirectory, isDevOrE2eRun, stopStartWith } from './data-paths'
import { holdLogFile, logInfo, logWarn, releaseLogFile } from './debug-logger'
import { failureKind } from './failure-kind'
import { rulesOf } from './first-setup-folder'
import { accountName, posixFolderPorts, whosePosixFolder, whoseUid, whoseWindowsFolders, type Whose } from './folder-owner'
import { platformConfigLocations } from './platform-config-store'
import { pathInside } from './utils/path-validator'

/** The line a start stops with where the file that says where the data is belongs to another account. */
export const settingsFileOfAnotherLine = (name: string, file: string): string =>
  `The file that says where your data is belongs to the account ${name}: ${file}. Nothing was changed. Make it yours, then start the app again.`

/** Who owns the file at this path, a link followed: its id, `none` where no file is there, null where it cannot be
 *  looked at. */
export async function fileOwner(file: string, io: Pick<typeof fsp, 'lstat' | 'stat'> = fsp): Promise<number | 'none' | null> {
  try {
    await io.lstat(file)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'none' : null
  }
  try {
    return (await io.stat(file)).uid
  } catch {
    return null
  }
}

export interface SettingsFilePorts {
  platform: NodeJS.Platform
  isDevRun(): boolean
  me: number
  /** Where the settings file is looked for, in order; the first one there is in use. */
  locations(): readonly string[]
  ownerOf(file: string): Promise<number | 'none' | null>
  nameOf(uid: number): Promise<string | null>
  holdLog(): Promise<void>
  /** Says in the log that it cannot be told, with the fixed reason. */
  notTold(why: string): void
}

const settingsFilePorts = (): SettingsFilePorts => ({
  platform: process.platform,
  isDevRun: isDevOrE2eRun,
  me: process.getuid?.() ?? 0,
  locations: platformConfigLocations,
  ownerOf: fileOwner,
  nameOf: accountName,
  holdLog: holdLogFile,
  notTold: (why) => logInfo(`[setup] Whose the settings file is cannot be told here (${why}); the start goes on`),
})

/** macOS and Linux: the settings file names the folders, so whose it is, is asked first. Another person's account:
 *  the line the start stops with. `hold` is called before the first look, so no window is made while it is asked. */
export async function settingsFileStop(hold: () => void, ports: SettingsFilePorts = settingsFilePorts()): Promise<string | null> {
  if (ports.platform === 'win32' || ports.isDevRun()) return null
  hold()
  for (const file of ports.locations()) {
    const owner = await ports.ownerOf(file)
    if (owner === 'none') continue
    if (owner === null || owner === 0 || owner === ports.me) return null
    const whose = await whoseUid(owner, ports)
    if (whose.kind === 'other') {
      // No log file is written from here on: its folder is the one this file names.
      await ports.holdLog()
      const line = settingsFileOfAnotherLine(whose.name, file)
      // The start's check of its folders is asked before this answer is (index.ts): it gives the same line.
      stopStartWith(line)
      return line
    }
    if (whose.kind === 'unknown') ports.notTold(whose.why)
    return null
  }
  return null
}

// -- The data, resources and CONFIG folders ----------------------------------

export type FolderRole = 'data' | 'resources' | 'config'

/** What tells one folder from another put at the same path: its volume (Windows), its file id and when it was
 *  made. */
export interface FolderIdentity { dev: string; ino: string; born: string }

/** What is kept of a folder, by its path. `other`: another account's, asked about or not yet (`accepted`: the user
 *  chose to use it); with no owner and no name where Windows does not let this user see whose it is. `unknown`: asked
 *  again with a new version. */
export type KeptFolder =
  | { kind: 'ours'; id: FolderIdentity }
  | { kind: 'other'; id: FolderIdentity; owner: string; name: string; accepted: boolean }
  | { kind: 'unknown'; version: string }
export type KeptFolders = Record<string, KeptFolder>

export const USE_THIS_FOLDER = 'Use this folder'
export const QUIT = 'Quit'

/** The CONFIG folder is inside the resources folder and is called by that name. */
const called = (role: FolderRole): string => (role === 'data' ? 'data' : 'resources')

/** The question about a folder of another account, or (no name) of one Windows does not let this user see. */
export const folderOfAnotherQuestion = (role: FolderRole, dir: string, name: string): string => (name
  ? `Your ${called(role)} folder ${dir} belongs to the account ${name} of this computer, and that account can change what is in it. Do you want to use it?`
  : `Windows does not let your account see whose your ${called(role)} folder ${dir} is. Another account may be able to change what is in it. Do you want to use it?`)

/** The line a start stops with where that question could not be shown. */
export const folderNotAskedLine = (role: FolderRole, dir: string): string =>
  `The app could not ask you whether to use your ${called(role)} folder ${dir}, which may belong to another account. Nothing was changed. Start the app again.`

/** The identity of a folder this user may not look at. Such folders at one path count as one folder, so a choice to
 *  use it stands; none is kept as this user's by it. */
const NOT_LOOKED_AT: FolderIdentity = { dev: '', ino: '', born: '' }

/** The identity of the folder at `dir`, a link followed, or null when no folder is there. macOS and Linux number a
 *  volume when it is mounted, so no volume number is kept there; Linux gives no dependable time of making, so none
 *  is kept there either. Both look at the folder's owner at every start. */
export async function folderIdentity(dir: string, platform: NodeJS.Platform, io: Pick<typeof fsp, 'stat'> = fsp): Promise<FolderIdentity | null> {
  try {
    const st = await io.stat(dir, { bigint: true })
    if (!st.isDirectory()) return null
    return { dev: platform === 'win32' ? String(st.dev) : '', ino: String(st.ino), born: platform === 'linux' ? '' : String(st.birthtimeNs) }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    return code === 'EPERM' || code === 'EACCES' ? NOT_LOOKED_AT : null
  }
}

const KEPT_FILE = 'folder-owners.json'
const keptFile = (): string => path.join(app.getPath('userData'), KEPT_FILE)

const isIdentity = (v: unknown): v is FolderIdentity => {
  const i = v as Partial<FolderIdentity> | null
  return !!i && typeof i.dev === 'string' && typeof i.ino === 'string' && typeof i.born === 'string'
}

function isKept(v: unknown): v is KeptFolder {
  const k = v as Record<string, unknown> | null
  if (!k || typeof k !== 'object') return false
  if (k.kind === 'ours') return isIdentity(k.id)
  if (k.kind === 'other') return isIdentity(k.id) && typeof k.owner === 'string' && typeof k.name === 'string' && typeof k.accepted === 'boolean'
  return k.kind === 'unknown' && typeof k.version === 'string'
}

/** What earlier starts kept; nothing when the file is not there or does not read, and a row of another shape is left
 *  out. */
export async function readKeptFolders(): Promise<KeptFolders> {
  try {
    const v = JSON.parse(await fsp.readFile(keptFile(), 'utf-8')) as { v?: unknown; folders?: unknown } | null
    if (!v || v.v !== 1 || !v.folders || typeof v.folders !== 'object') return {}
    return Object.fromEntries(Object.entries(v.folders).filter((e): e is [string, KeptFolder] => isKept(e[1])))
  } catch {
    return {}
  }
}

export async function writeKeptFolders(kept: KeptFolders): Promise<void> {
  await fsp.mkdir(path.dirname(keptFile()), { recursive: true })
  await atomicWriteFileDurable(keptFile(), JSON.stringify({ v: 1, folders: kept }, null, 2), { mode: 0o600 })
}

/** The question as the user gets it: an ordinary message box, Quit where nothing is chosen. True to use the folder. */
export async function askUseFolder(message: string): Promise<boolean> {
  const answer = await dialog.showMessageBox({
    type: 'question', title: APP_NAME, message, buttons: [USE_THIS_FOLDER, QUIT], defaultId: 1, cancelId: 1, noLink: true,
  })
  return answer.response === 0
}

export interface FolderOwnerPorts {
  platform: NodeJS.Platform
  version: string
  isDevRun(): boolean
  ready(): Promise<unknown>
  holdLog(): Promise<void>
  releaseLog(): void
  /** The line a start stops with when it cannot read its folders, or null. */
  unreadable(): string | null
  folders(): { data: string; resources: string }
  identity(dir: string): Promise<FolderIdentity | null>
  /** Whose one folder is (macOS, Linux). */
  posix(dir: string): Promise<Whose>
  /** Whose each folder is (Windows), in one call; null when it gave no answer. */
  windows(dirs: readonly string[]): Promise<Whose[] | null>
  readKept(): Promise<KeptFolders>
  writeKept(kept: KeptFolders): Promise<void>
  /** The question: true to use the folder. */
  ask(message: string): Promise<boolean>
  /** Ends the app. */
  quit(): void
  /** Says in the log that it cannot be told, with the fixed reason. */
  notTold(role: FolderRole, why: string): void
}

const folderPorts = (): FolderOwnerPorts => ({
  platform: process.platform,
  get version() { return app.getVersion() },
  isDevRun: isDevOrE2eRun,
  ready: () => app.whenReady(),
  holdLog: () => holdLogFile(),
  releaseLog: () => releaseLogFile(),
  unreadable: dataFoldersUnreadable,
  folders: () => ({ data: getDataDirectory(), resources: getResourcesDirectory() }),
  identity: (dir) => folderIdentity(dir, process.platform),
  posix: (dir) => whosePosixFolder(dir, posixFolderPorts()),
  windows: (dirs) => whoseWindowsFolders(dirs),
  readKept: readKeptFolders,
  writeKept: writeKeptFolders,
  ask: askUseFolder,
  quit: () => app.exit(0),
  notTold: (role, why) => logInfo(`[setup] Whose the ${role} folder is cannot be told here (${why}); the start goes on`),
})

/** One of the three folders as this start finds it. */
interface Folder { role: FolderRole; dir: string; key: string; id: FolderIdentity }
/** A folder of another account that is to be asked about. */
type Found = Folder & { name: string; owner: string }

const sameIdentity = (a: FolderIdentity, b: FolderIdentity): boolean => a.dev === b.dev && a.ino === b.ino && a.born === b.born

/** The data folder, the resources folder and CONFIG, each that is there, in that order, a path once. */
async function foldersNow(ports: FolderOwnerPorts): Promise<Folder[]> {
  const rules = rulesOf(ports.platform)
  const { data, resources } = ports.folders()
  const named: Array<[FolderRole, string]> = [['data', data], ['resources', resources], ['config', rules.join(resources, 'CONFIG')]]
  const found: Folder[] = []
  for (const [role, dir] of named) {
    const full = rules.resolve(dir)
    const key = ports.platform === 'win32' ? full.toLowerCase() : full
    if (found.some((f) => f.key === key)) continue
    const id = await ports.identity(dir)
    if (id) found.push({ role, dir, key, id })
  }
  return found
}

/** What a look's answer changes in what is kept. A choice to use a folder stays while it is the same folder of the
 *  same owner. A look that cannot tell, or is not let see, takes away neither a choice nor a question still to be
 *  asked. */
function note(kept: KeptFolders, f: Folder, whose: Whose, version: string): void {
  const rec = kept[f.key]
  const known = rec?.kind === 'other' && sameIdentity(rec.id, f.id) ? rec : null
  if (whose.kind === 'ours') {
    if (!sameIdentity(f.id, NOT_LOOKED_AT)) kept[f.key] = { kind: 'ours', id: f.id }
    else if (rec?.kind === 'other') delete kept[f.key]
  } else if (known && (whose.kind === 'unknown' || !whose.owner)) return
  else if (whose.kind === 'other') kept[f.key] = { kind: 'other', id: f.id, owner: whose.owner, name: whose.name, accepted: known?.accepted === true && known.owner === whose.owner }
  else kept[f.key] = { kind: 'unknown', version }
}

/** The question could not be shown; the message is the line the start stops with. */
class NotAskedError extends Error {}

/** Asks about each in turn. A folder inside one just chosen, of the same account, is chosen with it. At Quit the app
 *  ends and this never returns, so nothing after it runs and nothing is kept. */
async function askAbout(found: readonly Found[], kept: KeptFolders, ports: FolderOwnerPorts): Promise<void> {
  const chosen: Found[] = []
  for (const f of found) {
    if (!chosen.some((c) => c.owner === f.owner && pathInside(c.key, f.key, ports.platform) !== null)) {
      const use = await ports.ask(folderOfAnotherQuestion(f.role, f.dir, f.name)).catch(() => { throw new NotAskedError(folderNotAskedLine(f.role, f.dir)) })
      if (!use) {
        ports.quit()
        await new Promise<never>(() => {})
      }
      chosen.push(f)
    }
    kept[f.key] = { kind: 'other', id: f.id, owner: f.owner, name: f.name, accepted: true }
  }
}

/** macOS and Linux: each folder looked at now; another account's that was not chosen is asked about now. */
async function lookAndAsk(folders: readonly Folder[], kept: KeptFolders, ports: FolderOwnerPorts): Promise<void> {
  const ask: Found[] = []
  let changed = false
  for (const f of folders) {
    const whose = await ports.posix(f.dir)
    const rec = kept[f.key]
    if (whose.kind === 'other') {
      if (rec?.kind === 'other' && rec.accepted && rec.owner === whose.owner && sameIdentity(rec.id, f.id)) continue
      ask.push({ ...f, name: whose.name, owner: whose.owner })
    } else if (whose.kind === 'unknown') {
      ports.notTold(f.role, whose.why)
    } else if (rec) {
      delete kept[f.key]
      changed = true
    }
  }
  await askAbout(ask, kept, ports)
  if (changed || ask.length > 0) await ports.writeKept(kept)
}

/** Windows: the look beside the start. Nothing waits for it, and no answer keeps nothing. */
async function lookBeside(folders: readonly Folder[], ports: FolderOwnerPorts): Promise<void> {
  try {
    const answers = await ports.windows(folders.map((f) => f.dir))
    if (!answers) return
    const kept = await ports.readKept()
    folders.forEach((f, i) => {
      const whose = answers[i]
      if (whose.kind === 'unknown') ports.notTold(f.role, whose.why)
      note(kept, f, whose, ports.version)
    })
    await ports.writeKept(kept)
  } catch (err) {
    logWarn(`[setup] whose the folders are could not be kept (${failureKind(err)})`)
  }
}

/** Windows: what this start waits for (a folder put in the place of one whose owner was known, and a question not yet
 *  answered), and what is only looked at beside it. */
async function lookByWhatIsKept(folders: readonly Folder[], kept: KeptFolders, ports: FolderOwnerPorts): Promise<void> {
  const replaced: Folder[] = []
  const pending: Folder[] = []
  const beside: Folder[] = []
  for (const f of folders) {
    const rec = kept[f.key]
    if (!rec) beside.push(f)
    else if (rec.kind === 'unknown') { if (rec.version !== ports.version) beside.push(f) }
    else if (!sameIdentity(rec.id, f.id)) replaced.push(f)
    else if (rec.kind === 'other') (rec.accepted ? beside : pending).push(f)
  }
  if (replaced.length === 0 && pending.length === 0) {
    if (beside.length > 0) void lookBeside(beside, ports)
    return
  }
  // One call for everything, the folders only looked at beside among them.
  const all = [...replaced, ...pending, ...beside]
  const answers = await ports.windows(all.map((f) => f.dir))
  const ask: Found[] = []
  all.forEach((f, i) => {
    const whose = answers?.[i]
    const waitedFor = i < replaced.length + pending.length
    if (whose) {
      if (whose.kind === 'unknown') ports.notTold(f.role, whose.why)
      note(kept, f, whose, ports.version)
    }
    const rec = kept[f.key]
    // With no answer, a question still pending is asked from what was kept.
    if (waitedFor && rec?.kind === 'other' && !rec.accepted && sameIdentity(rec.id, f.id)) ask.push({ ...f, name: rec.name, owner: rec.owner })
  })
  const order: readonly FolderRole[] = ['data', 'resources', 'config']
  ask.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
  await askAbout(ask, kept, ports)
  if (answers || ask.length > 0) await ports.writeKept(kept)
}

/** The start's step for its folders, after the settings file and a waiting move. It waits for the app to be ready
 *  (the question needs that) and answers `stop` as it was handed it; a start that cannot read its folders is left to
 *  say so. A look that fails lets the start go on; a question that cannot be shown stops it. */
export async function folderOwnerStep(stop: string | null, hold: () => void, given?: FolderOwnerPorts): Promise<string | null> {
  if (stop !== null) return stop
  const ports = given ?? folderPorts()
  if (ports.isDevRun()) return null
  // No window is made while this stands.
  hold()
  try {
    // Asking where the folders are writes a line, and the log file is in one of them.
    await ports.holdLog()
    await ports.ready()
    if (!ports.unreadable()) {
      const folders = await foldersNow(ports)
      const kept = await ports.readKept()
      if (ports.platform === 'win32') await lookByWhatIsKept(folders, kept, ports)
      else await lookAndAsk(folders, kept, ports)
    }
  } catch (err) {
    if (err instanceof NotAskedError) {
      // The log stays held: nothing is written into the folder.
      stopStartWith(err.message)
      return err.message
    }
    logWarn(`[setup] whose the folders are could not be told (${failureKind(err)}); the start goes on`)
  }
  ports.releaseLog()
  return null
}
