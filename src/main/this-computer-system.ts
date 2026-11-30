/**
 * This computer's system, for its card on the Machines page (2.1.3-beta.23,
 * aicc_planning#464): its mark, its OS by name and version ("Windows 11",
 * "macOS 15.1", "Ubuntu 24.04") and its architecture. Read once per run: none
 * of it changes while the app runs. On Linux it reads os-release and the
 * device tree's model as a remote machine's probe does (os-release.ts), as
 * untrusted text; nothing read is run or put on a command line.
 */
import * as fs from 'fs'
import * as os from 'os'
import { archName, machineKind, systemName, type HostRelease, type ThisComputerSystem } from '../shared/machine-kinds'
import { BOARD_MAX, OS_RELEASE_MAX, boardText, parseOsRelease } from './remote-helper/os-release'

/** What the card's line is made from (tests hand it in). */
export interface ThisComputerFacts {
  platform: NodeJS.Platform
  /** The OS version: Electron's process.getSystemVersion() ("10.0.22631",
   *  "15.1.0"), else what systemVersion falls back to. */
  version: string
  /** os.machine(), else process.arch. */
  arch: string
  /** Linux only: the first bytes of os-release and of the device tree's model, null when not there. */
  readOsRelease?: () => string | null
  readBoard?: () => string | null
  /** Linux only: Raspberry Pi OS's own file is there (as the probe asks it). */
  hasRpiIssue?: () => boolean
}

/** "10.0.22631": Windows 11 from build 22000, Windows 10 below it. */
function windowsName(version: string): string {
  const m = /^10\.0\.(\d{1,6})/.exec(version)
  if (!m) return 'Windows'
  return Number(m[1]) >= 22000 ? 'Windows 11' : 'Windows 10'
}

/** "15.1.0" reads 15.1, "26.0" reads 26; anything else, none. */
function macVersion(version: string): string {
  if (!/^\d{1,3}(\.\d{1,3}){0,2}$/.test(version)) return ''
  const parts = version.split('.')
  while (parts.length > 1 && parts[parts.length - 1] === '0') parts.pop()
  return parts.join('.')
}

/**
 * The version thisComputerSystem names the OS by: Electron's
 * process.getSystemVersion() when it gives one. Without it, os.release() on
 * Windows only, where it is the NT version ("10.0.22631"); on macOS it is the
 * Darwin kernel's (24.1.0 on macOS 15.1), which would read "macOS 24.1", so
 * the card reads plain "macOS" instead. Linux names itself from os-release.
 */
export function systemVersion(platform: NodeJS.Platform, electronVersion: string, kernelRelease: () => string): string {
  if (electronVersion) return electronVersion
  return platform === 'win32' ? kernelRelease() : ''
}

export function thisComputerSystem(f: ThisComputerFacts): ThisComputerSystem {
  const arch = archName(f.arch)
  if (f.platform === 'win32') return { kind: 'windows', name: windowsName(f.version), arch }
  if (f.platform === 'darwin') {
    const v = macVersion(f.version)
    return { kind: 'macos', name: v ? `macOS ${v}` : 'macOS', arch }
  }
  if (f.platform === 'linux') {
    let release: HostRelease | null = null
    try {
      const text = f.readOsRelease?.() ?? null
      const board = f.readBoard?.() ?? null
      release = { ...parseOsRelease(text ?? ''), rpi: f.hasRpiIssue?.() === true, board: boardText(board ?? '') }
    } catch {
      release = null
    }
    return { kind: machineKind('Linux', release), name: systemName('Linux', release), arch }
  }
  return { kind: 'unknown', name: f.platform, arch }
}

/** The first `max` bytes of a file as UTF-8, or null when it does not read. */
function readHead(file: string, max: number): string | null {
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(max)
    const n = fs.readSync(fd, buf, 0, max, 0)
    return buf.subarray(0, n).toString('utf8')
  } catch {
    return null
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd) } catch { /* closed */ }
  }
}

let cached: ThisComputerSystem | undefined

/** This computer's system, read once per run. */
export function readThisComputerSystem(): ThisComputerSystem {
  if (cached) return cached
  const getVersion = (process as NodeJS.Process & { getSystemVersion?: () => string }).getSystemVersion
  let version = ''
  try { version = typeof getVersion === 'function' ? getVersion.call(process) : '' } catch { version = '' }
  let arch: string = process.arch
  try { if (typeof os.machine === 'function') arch = os.machine() } catch { arch = process.arch }
  cached = thisComputerSystem({
    platform: process.platform,
    version: systemVersion(process.platform, version, () => os.release()),
    arch,
    readOsRelease: () => readHead('/etc/os-release', OS_RELEASE_MAX) ?? readHead('/usr/lib/os-release', OS_RELEASE_MAX),
    readBoard: () => readHead('/proc/device-tree/model', BOARD_MAX),
    hasRpiIssue: () => { try { return fs.statSync('/etc/rpi-issue').isFile() } catch { return false } },
  })
  return cached
}
