/**
 * A remote session's files on its host (2.1.3-beta.18, plan section 3.2):
 * what core hands the two fixed scripts that read and
 * write them (./scripts.ts `reads` and `files`) and what it makes of their
 * answers. The names and the reads come from the tab's provider package (its
 * remote launch, providers/types.ts ProviderRemoteLaunch); core checks each
 * against its own alphabet before ssh starts, and none goes on a command
 * line but the layout of names and sizes. Paths and contents go on standard
 * input; a host's answer is data, decoded here and never run.
 *
 * This file imports nothing of Electron.
 */
import { MAX_PROJECT_SETTINGS_BYTES, decodeSettingsText } from '../settings-text'
import type { RemoteHostFile, RemoteHostRead, RemoteLaunch } from '../providers/types'
import { FILES_LAYOUT_RE, HOST_READ_MAX } from './scripts'
import type { ScriptResult } from './ssh-exec'
import { hostNameFits, hostPathIsAbsolute, type HostFlavour } from './host-flavour'

/** Host reads one launch may ask for, at most. */
export const HOST_READS_MAX = 16
/** One name in a host read's path: a plain name, never `.` or `..`. */
const READ_NAME_RE = /^[A-Za-z0-9._-]{1,255}$/
const READ_FROM: ReadonlySet<string> = new Set(['home', 'cwd', 'checkout', 'cwd-followed', 'checkout-followed'])
/** A read made as the CLI reads the file (providers/types.ts RemoteHostRead). */
export const isFollowedRead = (r: Pick<RemoteHostRead, 'from'>): boolean => r.from === 'cwd-followed' || r.from === 'checkout-followed'
/** The most bytes a read takes of its file (scripts.ts ONE_READ, scripts-windows.ts W_ONE). */
export const hostReadBound = (r: Pick<RemoteHostRead, 'from'>): number => (isFollowedRead(r) ? MAX_PROJECT_SETTINGS_BYTES : HOST_READ_MAX)
/** What a host read's exec says of a file it did not take. */
export const HOST_READ_SKIPS: ReadonlySet<string> = new Set(['link', 'type', 'owner', 'mode', 'size'])

/** Why a host read cannot be asked for, or null when it can. */
export function hostReadProblem(r: RemoteHostRead): string | null {
  if (!r || !READ_FROM.has(r.from)) return 'its folder is not home, cwd or checkout'
  if (typeof r.path !== 'string' || r.path.length === 0 || r.path.length > 1024) return 'its path is empty or long'
  const names = r.path.split('/')
  if (names.length > 16 || names.some((n) => !READ_NAME_RE.test(n) || n === '.' || n === '..')) return 'its path is not plain names joined by /'
  return null
}

/** A control character anywhere, a line end included. */
const CONTROL_RE = /[\u0000-\u001f\u007f]/

/** A share path's start, as the helper's launch check reads one
 *  (session-helper/protocol.ts isAbsoluteFor). */
const WINDOWS_SHARE_RE = /^\\\\[^\\]+\\[^\\]+/

/** Whether a Windows session folder is a share's: the `reads` script reads no file of the folder there. */
export const isShareFolder = (cwd: string): boolean => WINDOWS_SHARE_RE.test(cwd)

/** A Windows session folder without its trailing backslashes, a drive root
 *  (`C:`) given its backslash back. */
function windowsReadsFolder(cwd: string): string {
  const folder = cwd.replace(/\\+$/, '')
  return /^[A-Za-z]:$/.test(folder) ? `${folder}\\` : folder
}

/**
 * The `reads` script's standard input: the session folder on one line, then
 * one `<from> <path>` line per read. Throws, saying why, when the folder is
 * not absolute or holds a control character, when there are too many reads,
 * or when one of them cannot be asked for.
 *
 * 2.1.3-beta.30 (lane L8 part 1's fix round, review MAJOR 1): on a Windows
 * machine (`flavour`) the session folder is a drive path whose every name
 * fits (host-flavour.ts hostPathIsAbsolute), and each name of a read is one
 * Windows reads as itself (hostNameFits: no device name, no dot or space at
 * its end). The Windows table's `reads` takes this same text as its value.
 *
 * Its second fix round (review MINOR): the config keeps the session folder
 * as typed (session.ts remoteCwd), so on Windows its trailing backslashes
 * are dropped here, a drive root kept as `C:\`, as the script's own
 * `TrimEnd('\')` does; and a share path (`\\server\share\proj`), which the
 * helper launches in, passes through as it is: the script reads no cwd or
 * checkout file for a folder that is not a drive path, so none is read.
 */
export function hostReadsInput(cwd: string, reads: readonly RemoteHostRead[], flavour: HostFlavour = 'posix'): Buffer {
  const folder = typeof cwd === 'string' && flavour === 'windows' ? windowsReadsFolder(cwd) : cwd
  const fits = typeof folder === 'string' && (hostPathIsAbsolute(folder, flavour) || (flavour === 'windows' && WINDOWS_SHARE_RE.test(folder)))
  if (!fits || CONTROL_RE.test(folder)) throw new Error('the session folder is not an absolute path the host can be given')
  if (reads.length > HOST_READS_MAX) throw new Error(`its provider asks for more than ${HOST_READS_MAX} files on the host`)
  for (const r of reads) {
    const why = hostReadProblem(r) ?? (flavour === 'windows' && !r.path.split('/').every((n) => hostNameFits(n, 'windows')) ? 'its path names a file Windows reads as another' : null)
    if (why) throw new Error(`its provider asks for a host file that cannot be read (${why})`)
  }
  return Buffer.from(`${folder}\n${reads.map((r) => `${r.from} ${r.path}\n`).join('')}`, 'utf8')
}

/** What the `reads` exec gave: each read's text and bytes (a null text when
 *  it was not read), in the reads' order, and the ones that were there and not
 *  taken, with why. */
export interface HostReadsAnswer {
  files: RemoteHostFile[]
  skipped: Array<{ read: RemoteHostRead; why: string }>
}

/** The bytes of one read, from its hex, or null when that does not read. */
function bytesOfHex(hex: string, max: number): Buffer | null {
  if (hex.length > max * 2 || hex.length % 2 !== 0 || !/^[0-9a-f]*$/.test(hex)) return null
  return Buffer.from(hex, 'hex')
}

/**
 * Each read as the `reads` exec answered it: `f<i> ok <hex>` is its bytes,
 * decoded as a settings file is (UTF-16LE after an FF FE mark, else UTF-8, a
 * leading byte-order mark dropped: ../settings-text.ts); `f<i> skip <why>` is
 * one that was there and not taken; none is one that was not there. An
 * answer that does not read is a read not made, skipped as `unknown`.
 */
export function hostReadsOf(result: ScriptResult | null, reads: readonly RemoteHostRead[]): HostReadsAnswer {
  const files: RemoteHostFile[] = []
  const skipped: HostReadsAnswer['skipped'] = []
  reads.forEach((read, i) => {
    const said = result?.ok ? result.values.get(`f${i}`) : undefined
    const ok = said !== undefined ? /^ok ([0-9a-f]*)$/.exec(said) : null
    const bytes = ok ? bytesOfHex(ok[1], hostReadBound(read)) : null
    const file = { from: read.from, path: read.path }
    if (bytes) {
      files.push({ ...file, content: decodeSettingsText(bytes, bytes.length), bytes })
    } else if (said !== undefined) {
      const why = ok ? undefined : /^skip ([a-z]{1,16})$/.exec(said)?.[1]
      const taken = why && HOST_READ_SKIPS.has(why) ? why : 'unknown'
      skipped.push({ read, why: taken })
      files.push({ ...file, content: null, skipped: taken })
    } else files.push({ ...file, content: null })
  })
  return { files, skipped }
}

/** A session file's name: plain, and never starting with a dot (the `files`
 *  script's staging names do). */
export const SESSION_FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
/** Session files one launch may give, at most, and their bytes in all. */
export const SESSION_FILES_MAX = 8
export const SESSION_FILES_BYTES_MAX = 4 * 1024 * 1024

/**
 * The `files` script's layout value and standard input for a launch's files:
 * `<name>:<size>` for each, joined by commas, and their bytes in that order.
 * Throws, saying why, on a name that is not plain, a name given twice, more
 * than SESSION_FILES_MAX files or more than SESSION_FILES_BYTES_MAX bytes.
 */
export function sessionFilesInput(files: RemoteLaunch['files']): { layout: string; stdin: Buffer } {
  if (files.length === 0 || files.length > SESSION_FILES_MAX) throw new Error(`its provider gives ${files.length} files for the session's folder (1 to ${SESSION_FILES_MAX} are taken)`)
  const seen = new Set<string>()
  const parts: Buffer[] = []
  const layout: string[] = []
  for (const f of files) {
    if (typeof f.name !== 'string' || !SESSION_FILE_NAME_RE.test(f.name) || seen.has(f.name)) throw new Error('its provider gives a session file whose name is not a plain one, or is given twice')
    seen.add(f.name)
    const bytes = Buffer.from(f.content, 'utf8')
    parts.push(bytes)
    layout.push(`${f.name}:${bytes.length}`)
  }
  const stdin = Buffer.concat(parts)
  if (stdin.length > SESSION_FILES_BYTES_MAX) throw new Error(`its provider's session files are over ${SESSION_FILES_BYTES_MAX} bytes`)
  const value = layout.join(',')
  if (!FILES_LAYOUT_RE.test(value)) throw new Error('its provider\'s session files cannot be given to the host')
  return { layout: value, stdin }
}

/**
 * The fields of `payload` that `keep` names (a nested field by its dotted
 * path), each a string of at most 4,096 characters, a finite number or a
 * boolean, in a new object of the same shape; nothing else. What a provider's
 * keep-list does not name never goes past here (docs/remote/helper-protocol.md,
 * payload allow-lists): an object or a list at a kept path is dropped too.
 *
 * A path `name[].field` names a field of each item of the list at `name`
 * (a top-level name): at most KEEP_LIST_MAX items, each cut by the same rule
 * to the fields named for it; an item that is no object keeps nothing.
 */
export function keepFields(payload: Readonly<Record<string, unknown>>, keep: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const lists = new Map<string, string[]>()
  for (const p of keep) {
    const list = p.indexOf('[].')
    if (list >= 0) {
      const name = p.slice(0, list)
      const inner = lists.get(name) ?? []
      inner.push(p.slice(list + 3))
      lists.set(name, inner)
      continue
    }
    const names = p.split('.')
    if (names.some((n) => n === '' || n === '__proto__' || n === 'constructor' || n === 'prototype')) continue
    let at: unknown = payload
    for (const n of names) {
      at = at !== null && typeof at === 'object' && !Array.isArray(at) && Object.prototype.hasOwnProperty.call(at, n) ? (at as Record<string, unknown>)[n] : undefined
      if (at === undefined) break
    }
    const ok = (typeof at === 'string' && at.length <= 4096) || (typeof at === 'number' && Number.isFinite(at)) || typeof at === 'boolean'
    if (!ok) continue
    let into = out
    for (const n of names.slice(0, -1)) {
      const next = Object.prototype.hasOwnProperty.call(into, n) ? into[n] : undefined
      if (next === undefined) into = (into[n] = {}) as Record<string, unknown>
      else if (next !== null && typeof next === 'object') into = next as Record<string, unknown>
      else { into = {}; break }
    }
    into[names[names.length - 1]] = at
  }
  for (const [name, inner] of lists) {
    if (!/^[A-Za-z_]+$/.test(name) || name === '__proto__' || name === 'constructor' || name === 'prototype') continue
    const value = Object.prototype.hasOwnProperty.call(payload, name) ? payload[name] : undefined
    if (!Array.isArray(value)) continue
    out[name] = value.slice(0, KEEP_LIST_MAX).map((item) =>
      item !== null && typeof item === 'object' && !Array.isArray(item) ? keepFields(item as Record<string, unknown>, inner) : {})
  }
  return out
}

/** The most items of a kept list. */
export const KEEP_LIST_MAX = 128
