import { clipboard } from 'electron'
import { fileURLToPath } from 'url'
import { PASTE_COPIED_IMAGE_MAX_BYTES } from '../shared/clipboard-paste'

// Reading copied FILE references off the clipboard (Unit 5 W1 / BUG-8).
// A bitmap read sees only bitmaps, so an image FILE copied in Explorer or
// Finder is invisible to it. These helpers recover the file path(s).
//
// Electron 44 reads the clipboard through `clipboard.read()` (ClipboardItem[],
// W3C shaped). Copied files arrive as `text/uri-list`, which Electron maps to
// the platform's own copied-files format (CF_HDROP on Windows, the file
// pasteboard type on macOS): an RFC 2483 list of file:// URIs. That is the
// only format read for them: Electron 44 does not offer Windows' FileNameW.
// Every read is guarded: a failure is "no file", never an error into the paste
// path.

/** The MIME type Electron 44 gives copied files (an RFC 2483 file:// URI list). */
export const URI_LIST_TYPE = 'text/uri-list'

/**
 * UNC share names that are not file shares on any Windows server: a stat of a
 * path under one opens a named pipe or a mailslot (on this computer or
 * another) instead of reading a file's attributes. Upper case: Windows
 * compares names by converting them to upper case, so a share name is
 * converted the same way before it is looked up here (`p\u0131pe` and
 * `mail\u017flot`, with a dotless i or a long s, are PIPE and MAILSLOT).
 */
const NON_FILE_SHARES = new Set(['PIPE', 'MAILSLOT', 'IPC$'])

/**
 * A path the paste may stat and copy from. Refused: a path that is empty or
 * holds a NUL. On Windows (`/` read as `\`) only a drive path (`C:\...`) or a
 * UNC share path (`\\server\share...`) passes, as a file copied in Explorer
 * always did, and of those it refuses a path in a device namespace (two
 * separators, then `.` or `?`, then a separator), where a stat could open a
 * pipe or a raw device, and a UNC path whose share is `pipe`, `mailslot` or
 * `IPC$`, in any case and with any trailing dots or spaces (which Windows
 * drops), on any server (`localhost`, `127.0.0.1`, this computer's name or
 * another). Elsewhere only an absolute `/` path passes.
 */
export function isClipboardFilePath(p: string, platform: NodeJS.Platform = process.platform): boolean {
  if (typeof p !== 'string' || p.length === 0 || p.includes('\0')) return false
  if (platform === 'win32') {
    const w = p.replace(/\//g, '\\')
    if (/^\\\\[.?]\\/.test(w)) return false
    if (/^[A-Za-z]:\\/.test(w)) return true
    const unc = /^\\\\[^\\]+\\([^\\]+)/.exec(w)
    return unc !== null && !NON_FILE_SHARES.has(unc[1].replace(/[. ]+$/, '').toUpperCase())
  }
  return p.startsWith('/')
}

/**
 * Windows hands a file copied from `\\localhost\<share>` over as
 * `file://localhost/<share>/...`, and the URL standard reads the host
 * `localhost` as no host at all, so fileURLToPath takes the share for a drive
 * and refuses it. Such a URI is converted with this stand-in host, which then
 * gives way to `localhost`; everything else fileURLToPath checks still applies.
 */
const LOCALHOST_STAND_IN = 'localhost-share.invalid'

/** One `file:` URI as a path under `platform`'s rules; throws when it does not convert. */
function fileUriToPath(uri: string, platform: NodeJS.Platform): string {
  const windows = platform === 'win32'
  try {
    return fileURLToPath(uri, { windows })
  } catch (err) {
    const local = windows ? /^file:\/\/localhost(\/.*)$/i.exec(uri) : null
    if (!local) throw err
    const p = fileURLToPath(`file://${LOCALHOST_STAND_IN}${local[1]}`, { windows })
    const lead = `\\\\${LOCALHOST_STAND_IN}\\`
    if (!p.startsWith(lead)) throw err
    return `\\\\localhost\\${p.slice(lead.length)}`
  }
}

/**
 * Turn an RFC 2483 URI list (`text/uri-list`) into the absolute paths it names.
 * Lines end in CRLF (a bare LF is tolerated); a line starting with `#` is a
 * comment; only `file:` URIs count. Each is converted with `url.fileURLToPath`
 * under `platform`'s rules, which percent-decodes, refuses an encoded slash or
 * backslash, and on Windows turns a host into a UNC path (`file://localhost/`
 * included, see fileUriToPath; elsewhere a host other than localhost is
 * refused). A URI that does not convert, or converts to a path
 * isClipboardFilePath refuses, is dropped.
 */
export function uriListToPaths(list: string, platform: NodeJS.Platform = process.platform): string[] {
  if (typeof list !== 'string' || list.length === 0) return []
  const paths: string[] = []
  for (const raw of list.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (!/^file:/i.test(line)) continue
    let p: string
    try { p = fileUriToPath(line, platform) } catch { continue }
    if (isClipboardFilePath(p, platform)) paths.push(p)
  }
  return paths
}

/** The text of a ClipboardItem payload (a Blob), or '' for anything else. */
async function payloadText(payload: unknown): Promise<string> {
  if (!payload || typeof (payload as Blob).text !== 'function') return ''
  const t: unknown = await (payload as Blob).text()
  return typeof t === 'string' ? t : ''
}

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'])
const MAX_IMAGE_BYTES = PASTE_COPIED_IMAGE_MAX_BYTES // 10 MB — a format-preserving copy skips the bitmap path's clamp

function extOf(p: string): string {
  const i = p.lastIndexOf('.')
  return i < 0 ? '' : p.slice(i).toLowerCase()
}

export type PasteableImage = { path: string } | { error: 'no-image' | 'too-large' }

/**
 * Pick the first clipboard file that's a pasteable raster image, enforcing the
 * 10 MB cap. `sizeOf` gives a file's size, or null when it cannot be read (the
 * file is gone) or is not a plain file, which is no image rather than too
 * large. Pure (size injected) so it's unit-testable. (Unit 5 W1)
 */
export function pickPasteableImage(paths: string[], sizeOf: (p: string) => number | null): PasteableImage {
  const images = paths.filter((p) => ALLOWED_IMAGE_EXTS.has(extOf(p)))
  if (images.length === 0) return { error: 'no-image' }
  const first = images[0]
  const size = sizeOf(first)
  if (size === null) return { error: 'no-image' }
  if (size > MAX_IMAGE_BYTES) return { error: 'too-large' }
  return { path: first }
}

/**
 * Read copied file paths off the clipboard, on Windows and macOS (as before;
 * Linux has no copied-file paste), from `text/uri-list`. Best-effort: never
 * throws.
 */
export async function readClipboardFilePaths(): Promise<string[]> {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return []
  try {
    const items = await clipboard.read()
    const uriItem = items.find((it) => Array.isArray(it?.types) && it.types.includes(URI_LIST_TYPE))
    if (uriItem) return uriListToPaths(await payloadText(await uriItem.getType(URI_LIST_TYPE)))
  } catch { /* clipboard formats: never throw into the paste path */ }
  return []
}
