/**
 * What kind of machine a Machines page card shows (2.1.3-beta.23,
 * aicc_planning#464): the mark it leads with, and the system's name and
 * version beside it.
 *
 * Main reads a remote machine's system at each Check (its probe, scripts.ts
 * SYSTEM_READS: /etc/os-release, the board's model, Raspberry Pi OS's own
 * file) and keeps it with the machine (machines.ts `release`); this computer's
 * own comes from main as well (this-computer-system.ts). Every value here was
 * read on a machine and is untrusted text: main bounds and checks each one
 * before it is kept (os-release.ts), and the page only ever shows them as text.
 * Nothing here runs anything, names a path on this computer or forms a command.
 */

/** Each mark the page draws: one per system, a plain Linux penguin for any
 *  other Linux, and a question mark while the system is not known. */
export const MACHINE_KINDS = ['windows', 'macos', 'ubuntu', 'rocky', 'debian', 'fedora', 'pi', 'linux', 'unknown'] as const
export type MachineKind = typeof MACHINE_KINDS[number]

/** What a Check read of a machine's system, each field '' when it did not
 *  read: os-release's ID, VERSION_ID, NAME and PRETTY_NAME, whether Raspberry
 *  Pi OS's own file is there, and the board's model (the device tree's, on an
 *  Arm board). */
export interface HostRelease {
  id: string
  version: string
  name: string
  pretty: string
  rpi: boolean
  board: string
}

/** The Linux distributions that have a mark of their own, by os-release ID. */
const DISTRO_KINDS: Readonly<Record<string, MachineKind>> = { ubuntu: 'ubuntu', rocky: 'rocky', debian: 'debian', fedora: 'fedora' }

/** How the card names a distribution it knows (os-release's NAME is longer
 *  for some: "Debian GNU/Linux", "Fedora Linux"). */
const DISTRO_NAMES: Readonly<Record<string, string>> = {
  ubuntu: 'Ubuntu', rocky: 'Rocky Linux', debian: 'Debian', fedora: 'Fedora', raspbian: 'Raspberry Pi OS', arch: 'Arch Linux',
}

/** A Windows host as `uname -s` names it (Git for Windows, MSYS2, Cygwin) or as main does. */
const WINDOWS_OS = /^(windows|windows_nt|mingw|msys|cygwin)/i

/** The machine is a Raspberry Pi: the model its device tree names says so,
 *  or it runs Raspberry Pi OS (its own /etc/rpi-issue is there, or
 *  os-release's ID is raspbian, as the 32-bit release names itself). */
function isRaspberryPi(r: HostRelease | null | undefined): boolean {
  return !!r && (r.board.startsWith('Raspberry Pi') || r.rpi || r.id === 'raspbian')
}

/**
 * The mark for a machine: its OS (`uname -s`, or main's own name for this
 * computer) and what its last Check read. A Raspberry Pi is one by its board
 * (or Raspberry Pi OS), whatever distribution it runs; a distribution without
 * a mark of its own, or a Linux machine no Check of this build read yet, is
 * the plain Linux penguin; macOS records (#449) and Windows hosts are their
 * own kinds.
 */
export function machineKind(os: string, r?: HostRelease | null): MachineKind {
  if (WINDOWS_OS.test(os)) return 'windows'
  if (os === 'Darwin') return 'macos'
  if (os !== 'Linux') return 'unknown'
  if (isRaspberryPi(r)) return 'pi'
  return r && Object.prototype.hasOwnProperty.call(DISTRO_KINDS, r.id) ? DISTRO_KINDS[r.id] : 'linux'
}

/**
 * The system as the card names it: "Rocky Linux 9.5", "Ubuntu 22.04",
 * "Raspberry Pi OS 12", "Arch Linux", "macOS 15.1". A Linux machine no Check
 * of this build read yet reads "Linux".
 */
export function systemName(os: string, r?: HostRelease | null): string {
  const v = r?.version ? ` ${r.version}` : ''
  const kind = machineKind(os, r)
  // 2.1.3-beta.30 (screen S3): a Windows machine by its name and feature update ("Windows 11 24H2").
  if (kind === 'windows') return r?.pretty || r?.name || 'Windows'
  if (kind === 'macos') return `macOS${v}`
  if (os !== 'Linux') return os || 'Unknown system'
  if (!r) return 'Linux'
  if (kind === 'pi' && (r.rpi || r.id === 'raspbian')) return `Raspberry Pi OS${v}`
  const known = Object.prototype.hasOwnProperty.call(DISTRO_NAMES, r.id) ? DISTRO_NAMES[r.id] : undefined
  if (known) return `${known}${v}`
  if (r.name) return `${r.name}${v}`
  return r.pretty || 'Linux'
}

/**
 * A board's model as the card shows it beside the address: a Raspberry Pi's
 * without its revision and the usual "Model B" ("Raspberry Pi 5 Model B Rev
 * 1.0" reads "Raspberry Pi 5"; a B+ keeps its plus); any other board's as it
 * names itself.
 */
export function boardName(model: string): string {
  const m = model.trim()
  if (!m.startsWith('Raspberry Pi')) return m
  return m
    .replace(/\s+Rev\s+[0-9A-Za-z.]+$/, '')
    .replace(/\s+Model\s+([AB])\s+Plus$/, ' $1+')
    .replace(/\s+Model\s+B$/, '')
}

/** A machine's architecture as the app names it to the user (the consent and
 *  Add's refusal do too): x86-64 and arm64, not Linux's own x86_64 and
 *  aarch64 or Node's x64; 32-bit ARM for a 32-bit ARM Linux machine's armv7l
 *  and armv8l (2.1.3-beta.29, the host table's 32-bit ARM row, on HOLD from
 *  plan step L5.11); any other as the machine names it. */
const ARCH_NAMES: Readonly<Record<string, string>> = {
  x86_64: 'x86-64', x64: 'x86-64', amd64: 'x86-64', aarch64: 'arm64', arm64: 'arm64', ia32: 'x86', i386: 'x86', i686: 'x86',
  // 2.1.3-beta.30: a Windows machine's own answers (plan C8).
  AMD64: 'x86-64', ARM64: 'arm64',
  armv7l: '32-bit ARM', armv8l: '32-bit ARM',
}
export function archName(arch: string): string {
  return Object.prototype.hasOwnProperty.call(ARCH_NAMES, arch) ? ARCH_NAMES[arch] : arch
}

/** This computer's system, as main reads it for its card. */
export interface ThisComputerSystem {
  kind: MachineKind
  /** "Windows 11", "macOS 15.1", "Ubuntu 24.04". */
  name: string
  /** "x86-64", "arm64". */
  arch: string
}

/** The platform's kind (process.platform as the window has it), where this
 *  computer's system was not read. */
const PLATFORM_KINDS: Readonly<Record<string, MachineKind>> = { win32: 'windows', darwin: 'macos', linux: 'linux' }

/**
 * This computer's mark, by one rule (2.1.3-beta.38): the system main read for
 * it first (`system`, absent before its first answer or after a read that
 * failed), then its platform's kind, then not known. Machines, Services and the
 * Agent tools page's chips pass the system main read; Memory passes none and
 * keeps its platform-only read, so on a Linux desktop its This computer card
 * draws the generic Linux mark where those pages draw the distro's.
 */
export function thisComputerKind(system: Pick<ThisComputerSystem, 'kind'> | null | undefined, platform: string | null | undefined): MachineKind {
  if (system?.kind) return system.kind
  return platform && Object.prototype.hasOwnProperty.call(PLATFORM_KINDS, platform) ? PLATFORM_KINDS[platform] : 'unknown'
}
