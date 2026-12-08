/**
 * `vision_screenshot`'s `saveTo` (2.1.3-beta.32, plan v3.3 D19, D20, section
 * 3.2 L2.3; planning #554): the one way a picture is kept now. By default the
 * tool returns the picture and keeps nothing; a session that wants a copy
 * names a file in its own folders, and this module decides whether that file
 * may be written, then writes it.
 *
 * THE RULE (D20). The file's folder must already exist and be inside one of
 * the calling session's own folders: its project folder, the worktree the
 * app designated for it (the two the Agent Canvas serves, canvas-store
 * canvasRootsForSession), or this computer's temp folder. Refused, each with
 * its reason:
 *   - a session on another machine, or none (D19; saveTo is for a session on
 *     This computer in this version);
 *   - a path that is not plain: not absolute, too long, a NUL, a device or
 *     network path, an alternate data stream, a name Windows reserves;
 *   - a name that does not end in .jpg or .png (either case);
 *   - a folder that is home itself (or above it), a volume root, a dot-folder
 *     under home, or the app's own resources folder, by the canvas's own root
 *     check (canvas-store canvasRootCheck), and a system folder;
 *   - a link that leaves them: a folder written inside one of them whose real
 *     path is outside it (a link on the way, or at the last step), or a file
 *     that is a link. A link whose real folder stays inside them is taken: the
 *     real folder is what is judged and written;
 *   - another session's folder: where the deepest of all the sessions'
 *     folders that holds the file is another session's;
 *   - anywhere else;
 *   - a file that is already there (in any case, where the disk ignores
 *     case). The write never replaces one: it is made with the exclusive
 *     flag, so a file that appears between the check and the write is not
 *     overwritten.
 * The copy is readable by this user only.
 *
 * WHICH SESSION. Only the session the tool's connection is bound to (the
 * MCP server's boundSessionId), never one the model names.
 *
 * Everything this module touches on disk goes through `SaveToDisk`, so the
 * rule is tested against real folders and links of a test's own.
 */
import * as fs from 'fs'
import * as path from 'path'

/** Why a saveTo was refused. */
export type SaveToRefusal =
  | 'no-session'
  | 'remote'
  | 'bad-path'
  | 'bad-name'
  | 'no-folder'
  | 'home'
  | 'volume-root'
  | 'dot-folder'
  | 'app-folder'
  | 'system-folder'
  | 'link'
  | 'other-session'
  | 'outside'
  | 'exists'
  | 'too-large'
  | 'not-written'

/** Each refusal's one line, for the agent. */
export const SAVE_TO_LINES: Readonly<Record<SaveToRefusal, string>> = {
  'no-session': 'not saved: this connection has no session',
  remote: 'not saved: saveTo works for a session on this computer only',
  'bad-path': 'not saved: give a plain absolute path to a file',
  'bad-name': 'not saved: the file name must end in .jpg or .png',
  'no-folder': 'not saved: its folder does not exist',
  home: 'not saved: not in the home folder itself',
  'volume-root': 'not saved: not at the root of a drive',
  'dot-folder': 'not saved: not in a hidden folder under home',
  'app-folder': 'not saved: not in the app\'s own folder',
  'system-folder': 'not saved: not in a system folder',
  link: 'not saved: the path goes through a link',
  'other-session': 'not saved: that folder is another session\'s',
  outside: 'not saved: use the project folder, its worktree, or the temp folder',
  exists: 'not saved: a file with that name is already there',
  'too-large': 'not saved: the picture is too large',
  'not-written': 'not saved: the file could not be written',
}

/** The longest path taken (characters). */
export const SAVE_TO_MAX_PATH = 1024
/** The largest picture written (bytes). */
export const SAVE_TO_MAX_BYTES = 25 * 1024 * 1024

/** What the canvas's root check says of a folder (canvas-store
 *  CanvasRootRefusal), as far as this rule reads it. */
export type FolderRefusal =
  | 'home-or-ancestor' | 'volume-root' | 'dot-dir-under-home' | 'resources-dir' | 'inside-resources-dir'
  | 'not-absolute' | 'unresolvable' | 'not-a-directory' | 'bad-session-id' | null

/** The calling session as main knows it. */
export interface SaveToSession {
  /** The bound session id, or null when the connection has none. */
  sessionId: string | null
  /** Where its CLI runs: this computer, another machine, or not running. */
  where: 'local' | 'remote' | 'gone'
  /** Its own folders, real paths: its project folder and its live worktree. */
  ownFolders: string[]
  /** Every other session's folders, real paths. */
  otherFolders: string[]
  /** This computer's temp folder, real path, or null. */
  tempFolder: string | null
}

/** The disk, for tests. */
export interface SaveToDisk {
  platform: NodeJS.Platform
  realpath(p: string): string
  lstat(p: string): fs.Stats
  /** The canvas's root check on a real folder (canvas-store canvasRootCheck). */
  folderCheck(sessionId: string, realFolder: string): FolderRefusal
  /** Write a new file, never over one (exclusive), this user only. */
  writeNew(file: string, bytes: Buffer): void
}

export const realSaveToDisk = (folderCheck: SaveToDisk['folderCheck']): SaveToDisk => ({
  platform: process.platform,
  realpath: (p) => fs.realpathSync.native(p),
  lstat: (p) => fs.lstatSync(p),
  folderCheck,
  writeNew: (file, bytes) => fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 }),
})

/** The format a name asks for. */
export type SaveToFormat = 'jpg' | 'png'

export type SaveToCheck =
  | { ok: true; file: string; format: SaveToFormat }
  | { ok: false; refusal: SaveToRefusal; line: string }

const refuse = (refusal: SaveToRefusal): SaveToCheck => ({ ok: false, refusal, line: SAVE_TO_LINES[refusal] })

/** Names Windows reserves for devices, with any extension. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i

/** System folders (lower case, no trailing separator), by platform. */
function systemFolders(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'win32') {
    const fromEnv = [env.SystemRoot, env.windir, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, env.ProgramData]
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
    return [...fromEnv, 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData']
      .map((p) => path.win32.resolve(p).replace(/[\\/]+$/, '').toLowerCase())
  }
  return ['/bin', '/sbin', '/usr', '/etc', '/boot', '/lib', '/lib32', '/lib64', '/libx32', '/proc', '/sys', '/dev', '/System', '/Library', '/private/etc', '/Applications']
    .map((p) => (platform === 'darwin' ? p.toLowerCase() : p))
}

/** `p` as compared on this disk: case folded where the disk ignores case. */
function fold(p: string, platform: NodeJS.Platform): string {
  const trimmed = p.length > 1 ? p.replace(/[\\/]+$/, '') : p
  return platform === 'win32' || platform === 'darwin' ? trimmed.toLowerCase() : trimmed
}

/** Whether `p` is `base` or inside it (real paths). */
export function isWithin(base: string, p: string, platform: NodeJS.Platform): boolean {
  const mod = platform === 'win32' ? path.win32 : path.posix
  const b = fold(base, platform)
  const q = fold(p, platform)
  if (q === b) return true
  const sep = mod.sep
  return q.startsWith(b.endsWith(sep) ? b : b + sep)
}

/** The path checks that need no disk: absolute, bounded, plain. */
function plainPath(raw: unknown, platform: NodeJS.Platform): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > SAVE_TO_MAX_PATH || raw.includes('\0')) return null
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null
  const mod = platform === 'win32' ? path.win32 : path.posix
  if (!mod.isAbsolute(raw)) return null
  if (platform === 'win32') {
    const w = raw.replace(/\//g, '\\')
    // A device path (\\?\, \\.\) or a network path (\\server\share) is not
    // taken; only a drive path is.
    if (!/^[A-Za-z]:\\/.test(w)) return null
    // An alternate data stream: a colon anywhere after the drive's.
    if (w.slice(2).includes(':')) return null
    const parts = w.slice(3).split('\\').filter((s) => s.length > 0)
    for (const part of parts) {
      if (WINDOWS_RESERVED.test(part)) return null
      // Windows drops a trailing dot or space, so the name written is not the
      // name checked.
      if (/[. ]$/.test(part) && part !== '.' && part !== '..') return null
    }
    return mod.resolve(w)
  }
  return mod.resolve(raw)
}

/**
 * Decide whether `raw` may be written for `session`. Answers the file's real
 * path (its real folder and its own name) and the format its name asks for,
 * or the refusal and its line. Never throws.
 */
export function checkSaveTo(raw: unknown, session: SaveToSession, disk: SaveToDisk, env: NodeJS.ProcessEnv = process.env): SaveToCheck {
  try {
    if (!session.sessionId) return refuse('no-session')
    if (session.where === 'gone') return refuse('no-session')
    if (session.where !== 'local') return refuse('remote')
    const { platform } = disk
    const mod = platform === 'win32' ? path.win32 : path.posix
    const lexical = plainPath(raw, platform)
    if (lexical === null) return refuse('bad-path')
    const name = mod.basename(lexical)
    const ext = mod.extname(name).toLowerCase()
    if (name.length <= ext.length || (ext !== '.jpg' && ext !== '.png')) return refuse('bad-name')
    const format: SaveToFormat = ext === '.png' ? 'png' : 'jpg'

    // The folder: it must exist, and is judged by its real path.
    const lexicalFolder = mod.dirname(lexical)
    let folder: string
    try {
      folder = disk.realpath(lexicalFolder)
      if (!disk.lstat(folder).isDirectory()) return refuse('no-folder')
    } catch {
      return refuse('no-folder')
    }

    // The canvas's own root check, on the real folder.
    switch (disk.folderCheck(session.sessionId, folder)) {
      case 'home-or-ancestor': return refuse('home')
      case 'volume-root': return refuse('volume-root')
      case 'dot-dir-under-home': return refuse('dot-folder')
      case 'resources-dir':
      case 'inside-resources-dir': return refuse('app-folder')
      case null: break
      case 'not-a-directory':
      case 'unresolvable': return refuse('no-folder')
      default: return refuse('bad-path')
    }
    if (systemFolders(platform, env).some((s) => isWithin(s, folder, platform))) return refuse('system-folder')

    // Where it is: the session's own folders and the temp folder.
    const own = [...session.ownFolders, ...(session.tempFolder ? [session.tempFolder] : [])]
    const inOwn = own.filter((f) => isWithin(f, folder, platform))
    if (inOwn.length === 0) {
      // The path names a folder of its own (as written) that its real path
      // leaves: a link on the way.
      if (own.some((f) => isWithin(f, lexicalFolder, platform))) return refuse('link')
      return refuse(session.otherFolders.some((f) => isWithin(f, folder, platform)) ? 'other-session' : 'outside')
    }
    // The deepest folder of any session that holds it decides whose it is.
    const deepestOwn = Math.max(...inOwn.map((f) => fold(f, platform).length))
    const deeperOther = session.otherFolders.some((f) => isWithin(f, folder, platform) && fold(f, platform).length > deepestOwn)
    if (deeperOther) return refuse('other-session')

    // The file itself: not there, and not a link (an lstat sees the link).
    const file = mod.join(folder, name)
    try {
      const st = disk.lstat(file)
      return refuse(st.isSymbolicLink() ? 'link' : 'exists')
    } catch (err) {
      // Absent is the answer wanted. A file whose state cannot be read (access
      // denied, busy) is not known to be there, and is not written over either.
      if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') return refuse('not-written')
    }
    return { ok: true, file, format }
  } catch {
    return refuse('bad-path')
  }
}

/**
 * Write a checked file: the bytes, never over an existing file, readable by
 * this user only. Answers the file written, or the refusal and its line.
 */
export function writeSaveTo(checked: { file: string }, bytes: Buffer, disk: SaveToDisk): { ok: true; file: string } | { ok: false; refusal: SaveToRefusal; line: string } {
  if (bytes.length > SAVE_TO_MAX_BYTES) return { ok: false, refusal: 'too-large', line: SAVE_TO_LINES['too-large'] }
  try {
    disk.writeNew(checked.file, bytes)
    return { ok: true, file: checked.file }
  } catch (err) {
    const refusal: SaveToRefusal = (err as NodeJS.ErrnoException | null)?.code === 'EEXIST' ? 'exists' : 'not-written'
    return { ok: false, refusal, line: SAVE_TO_LINES[refusal] }
  }
}
