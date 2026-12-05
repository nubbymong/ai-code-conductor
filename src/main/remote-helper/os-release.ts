/**
 * A machine's system, as the probe reads it (2.1.3-beta.23, aicc_planning#464):
 * /etc/os-release (or /usr/lib/os-release), the device tree's model and
 * whether Raspberry Pi OS's own file is there (scripts.ts SYSTEM_READS). The
 * probe prints the two files as hex, so nothing they hold can end its line,
 * forge another or reach `echo` as an escape; here they are decoded and read
 * as untrusted text: only four keys of os-release are kept, each bounded and
 * checked against its own alphabet, and a value that is off reads as not
 * read (''). Nothing read here is ever run, put on a command line or shown as
 * anything but text. This computer's own Linux release is read the same way
 * (this-computer-system.ts). 2.1.3-beta.30 (plan lane L5, step L5.2): a
 * Windows machine's name and version are read the same way from the Windows
 * probe's registry reads (windowsRelease).
 *
 * This file imports nothing of Electron.
 */
import type { HostRelease } from '../../shared/machine-kinds'

/** The most of os-release the probe reads (head -c), and of the model. */
export const OS_RELEASE_MAX = 4096
export const BOARD_MAX = 128

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
/** os-release's ID (lower case; os-release(5): 0-9, a-z, ".", "_", "-"). */
const ID_RE = /^[a-z0-9._-]{1,40}$/
/** os-release's VERSION_ID (mostly numeric; capitals and "~" taken too). */
const VERSION_RE = /^[0-9A-Za-z._~-]{1,40}$/
/** The most a NAME, PRETTY_NAME or board model may hold, in characters. */
const TEXT_MAX = 80

/** One line of text: whitespace runs as one space, no control or format
 *  character, at most TEXT_MAX characters; '' otherwise. */
function plainText(v: string): string {
  const s = v.replace(/[ \t]+/g, ' ').trim()
  return s.length > 0 && s.length <= TEXT_MAX && !CONTROL.test(s) ? s : ''
}

/** Hex from the host (the probe's `hx`: lower case, no spaces) decoded as
 *  UTF-8, or null when it is not such hex of at most `maxBytes` bytes. The
 *  one decoder for it: a review's host read uses it too (review.ts). */
export function hexText(v: string | undefined, maxBytes = Number.POSITIVE_INFINITY): string | null {
  if (typeof v !== 'string' || v.length > 2 * maxBytes || v.length % 2 !== 0 || !/^[0-9a-f]*$/.test(v)) return null
  return Buffer.from(v, 'hex').toString('utf8')
}

/** The value of one os-release line: in double quotes (where \", \\, \$ and
 *  \` stand for the character), in single quotes, or bare. */
function unquote(raw: string): string {
  const v = raw.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\(["\\$`])/g, '$1')
  if (v.length >= 2 && v.startsWith('\'') && v.endsWith('\'')) return v.slice(1, -1)
  return v
}

/** os-release's ID, VERSION_ID, NAME and PRETTY_NAME, each '' when it is
 *  missing or off. The first line of each key counts; nothing else is read. */
export function parseOsRelease(text: string): Pick<HostRelease, 'id' | 'version' | 'name' | 'pretty'> {
  const got = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z_]{2,16})=(.*)$/.exec(line)
    if (m && !got.has(m[1])) got.set(m[1], unquote(m[2]))
  }
  const id = (got.get('ID') ?? '').toLowerCase()
  const version = got.get('VERSION_ID') ?? ''
  return {
    id: ID_RE.test(id) ? id : '',
    version: VERSION_RE.test(version) ? version : '',
    name: plainText(got.get('NAME') ?? ''),
    pretty: plainText(got.get('PRETTY_NAME') ?? ''),
  }
}

/** The device tree's model (it ends in a NUL), as one line of text; '' when off. */
export function boardText(model: string): string {
  return plainText(model.replace(/\0+$/, ''))
}

/** The most of `sw_vers -productVersion`'s answer the probe reads (head -c). */
export const MACOS_VERSION_MAX = 64
/** A Mac's version as `sw_vers -productVersion` gives it ("15.1", "14.7.2"):
 *  one to three numbers of at most three digits, with a dot between two. */
const MACOS_VERSION_RE = /^[0-9]{1,3}(\.[0-9]{1,3}){0,2}$/

/** 2.1.3-beta.29 (plan section 5.4): a Mac's version from the probe's
 *  `macos-version` line (scripts.ts SYSTEM_READS: hex of sw_vers's answer,
 *  which ends in a line end), or '' when it is not hex or not a version. */
export function macosVersion(v: string | undefined): string {
  const text = (hexText(v, MACOS_VERSION_MAX) ?? '').replace(/\n$/, '')
  return MACOS_VERSION_RE.test(text) ? text : ''
}

/** The most of a Windows registry value the Windows probe's reads are kept to. */
export const WINDOWS_TEXT_MAX = 256
/** A Windows build number. */
const WINDOWS_BUILD_RE = /^[0-9]{1,6}$/
/** A Windows feature update's name (`DisplayVersion`: 22H2, 24H2). */
const WINDOWS_DISPLAY_RE = /^[0-9]{2}H[12]$/
/** The first Windows 11 build: a client build from it on is Windows 11,
 *  though its ProductName still says Windows 10. */
const WINDOWS_11_BUILD = 22000

/** 2.1.3-beta.30 (plan lane L5, step L5.2): a Windows machine's system from
 *  the Windows probe's registry reads (scripts-windows.ts
 *  WINDOWS_VERSION_VALUES, each as hex): id `windows`; its name, `Windows 11`
 *  or `Windows 10` for a client by its build, a server's `Windows Server
 *  <year>` from its product name; its version, the feature update's name
 *  (24H2), else its build; and the two together as its long name. A read
 *  that is off reads as not read (''), as an os-release line does. */
export function windowsRelease(values: ReadonlyMap<string, string>): HostRelease {
  const read = (key: string): string => plainText(hexText(values.get(key), WINDOWS_TEXT_MAX) ?? '')
  const build = WINDOWS_BUILD_RE.test(read('CurrentBuildNumber')) ? read('CurrentBuildNumber') : ''
  const display = WINDOWS_DISPLAY_RE.test(read('DisplayVersion')) ? read('DisplayVersion') : ''
  const product = read('ProductName')
  const server = /^Server/.test(read('InstallationType')) || /^Windows Server /.test(product)
  const serverName = /^Windows Server [0-9]{4}( R2)?/.exec(product)?.[0] ?? ''
  const name = server ? serverName : !build ? '' : Number(build) >= WINDOWS_11_BUILD ? 'Windows 11' : 'Windows 10'
  const version = display || build
  return { id: 'windows', version, name, pretty: name ? plainText(`${name} ${version}`) : '', rpi: false, board: '' }
}

/** What a probe that answered read of the machine's system. A probe of an
 *  earlier build (no such lines) reads as nothing read: every field ''. A
 *  Mac's version is sw_vers's (2.1.3-beta.29), as a Mac has no os-release;
 *  any other system's is os-release's. 2.1.3-beta.30: a Windows machine's is
 *  its registry's (windowsRelease), from the Windows probe. */
export function readProbeRelease(values: ReadonlyMap<string, string>): HostRelease {
  if (values.get('os') === 'Windows') return windowsRelease(values)
  const release = parseOsRelease(hexText(values.get('os-release'), OS_RELEASE_MAX) ?? '')
  const version = values.get('os') === 'Darwin' ? macosVersion(values.get('macos-version')) : release.version
  return { ...release, version, rpi: values.get('rpi-os') === 'yes', board: boardText(hexText(values.get('board'), BOARD_MAX) ?? '') }
}

/** A saved record's release, read strictly; null when anything is off (the
 *  card then reads it as not read until the next Check). */
export function readRecordRelease(v: unknown): HostRelease | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const str = (x: unknown): x is string => typeof x === 'string'
  if (!str(o.id) || !str(o.version) || !str(o.name) || !str(o.pretty) || !str(o.board) || typeof o.rpi !== 'boolean') return null
  if ((o.id && !ID_RE.test(o.id)) || (o.version && !VERSION_RE.test(o.version))) return null
  for (const t of [o.name, o.pretty, o.board]) if (t && plainText(t) !== t) return null
  return { id: o.id, version: o.version, name: o.name, pretty: o.pretty, rpi: o.rpi, board: o.board }
}
