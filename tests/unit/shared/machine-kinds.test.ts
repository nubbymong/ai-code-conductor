/**
 * What kind of machine a Machines page card shows (2.1.3-beta.23,
 * aicc_planning#464): its mark from its OS and what its last Check read
 * (os-release's ID, the board's model, Raspberry Pi OS's own file), its
 * system by name and version, its board shortened, and its architecture by
 * the app's names. macOS records (#449) and Windows hosts have kinds of their
 * own already; a Linux machine no Check of this build read is the plain Linux
 * penguin, and anything else is not known.
 *
 * PURE: the shared functions, no store, no bridge.
 */
import { describe, it, expect } from 'vitest'
import { MACHINE_KINDS, archName, boardName, machineKind, systemName, thisComputerKind, type HostRelease } from '../../../src/shared/machine-kinds'

const release = (over: Partial<HostRelease> = {}): HostRelease => ({ id: '', version: '', name: '', pretty: '', rpi: false, board: '', ...over })

// As each system's os-release reads (os-release.ts keeps ID, VERSION_ID, NAME and PRETTY_NAME).
const ROCKY = release({ id: 'rocky', version: '9.5', name: 'Rocky Linux', pretty: 'Rocky Linux 9.5 (Blue Onyx)' })
const UBUNTU = release({ id: 'ubuntu', version: '22.04', name: 'Ubuntu', pretty: 'Ubuntu 22.04.4 LTS' })
const DEBIAN = release({ id: 'debian', version: '12', name: 'Debian GNU/Linux', pretty: 'Debian GNU/Linux 12 (bookworm)' })
const FEDORA = release({ id: 'fedora', version: '41', name: 'Fedora Linux', pretty: 'Fedora Linux 41 (Workstation Edition)' })
const ARCH = release({ id: 'arch', name: 'Arch Linux', pretty: 'Arch Linux' })
// Raspberry Pi OS (64-bit) says it is Debian; its own file and the board say what it is.
const PI_OS = { ...DEBIAN, rpi: true, board: 'Raspberry Pi 5 Model B Rev 1.0' }
// Raspberry Pi OS (32-bit) names itself.
const RASPBIAN = release({ id: 'raspbian', version: '12', name: 'Raspbian GNU/Linux', pretty: 'Raspbian GNU/Linux 12 (bookworm)' })

describe('the mark a card shows', () => {
  it('each distribution with a mark of its own has it', () => {
    expect(machineKind('Linux', ROCKY)).toBe('rocky')
    expect(machineKind('Linux', UBUNTU)).toBe('ubuntu')
    expect(machineKind('Linux', DEBIAN)).toBe('debian')
    expect(machineKind('Linux', FEDORA)).toBe('fedora')
  })

  it('a Raspberry Pi is one by its board, by Raspberry Pi OS\'s own file, or by the 32-bit system\'s ID, whatever it runs', () => {
    expect(machineKind('Linux', PI_OS)).toBe('pi')
    expect(machineKind('Linux', { ...DEBIAN, rpi: true })).toBe('pi')
    expect(machineKind('Linux', RASPBIAN)).toBe('pi')
    // Ubuntu on a Raspberry Pi 4: the board decides the mark.
    expect(machineKind('Linux', { ...UBUNTU, board: 'Raspberry Pi 4 Model B Rev 1.4' })).toBe('pi')
    // Plain Debian on another Arm board is Debian.
    expect(machineKind('Linux', { ...DEBIAN, board: 'Pine64 RockPro64 v2.1' })).toBe('debian')
  })

  it('another distribution, nothing read, or a record no Check of this build wrote, is the plain Linux penguin', () => {
    expect(machineKind('Linux', ARCH)).toBe('linux')
    expect(machineKind('Linux', release({ id: 'linuxmint', name: 'Linux Mint', version: '22' }))).toBe('linux')
    expect(machineKind('Linux', release())).toBe('linux')
    expect(machineKind('Linux', undefined)).toBe('linux')
    expect(machineKind('Linux', null)).toBe('linux')
  })

  it('a macOS record (#449) and a Windows host have their own marks; any other system is not known', () => {
    expect(machineKind('Darwin', release({ version: '15.1' }))).toBe('macos')
    for (const os of ['Windows', 'Windows_NT', 'MINGW64_NT-10.0-22631', 'MSYS_NT-10.0', 'CYGWIN_NT-10.0']) expect(machineKind(os), os).toBe('windows')
    expect(machineKind('FreeBSD', release({ id: 'freebsd' }))).toBe('unknown')
    expect(machineKind('', null)).toBe('unknown')
    // Case matters for uname's Linux, as it prints it.
    expect(machineKind('linux', UBUNTU)).toBe('unknown')
  })

  it('every kind it gives is one the page draws', () => {
    const given = [ROCKY, UBUNTU, DEBIAN, FEDORA, ARCH, PI_OS, RASPBIAN].map((r) => machineKind('Linux', r))
    for (const k of [...given, machineKind('Darwin'), machineKind('Windows'), machineKind('Plan 9')]) expect(MACHINE_KINDS).toContain(k)
  })
})

describe('the system a card names', () => {
  it('by its short name and its version', () => {
    expect(systemName('Linux', ROCKY)).toBe('Rocky Linux 9.5')
    expect(systemName('Linux', UBUNTU)).toBe('Ubuntu 22.04')
    expect(systemName('Linux', DEBIAN)).toBe('Debian 12')
    expect(systemName('Linux', FEDORA)).toBe('Fedora 41')
    expect(systemName('Linux', ARCH)).toBe('Arch Linux')
  })

  it('Raspberry Pi OS by that name, 64-bit or 32-bit; another system on a Pi by its own', () => {
    expect(systemName('Linux', PI_OS)).toBe('Raspberry Pi OS 12')
    expect(systemName('Linux', RASPBIAN)).toBe('Raspberry Pi OS 12')
    expect(systemName('Linux', { ...UBUNTU, version: '24.04', board: 'Raspberry Pi 5 Model B Rev 1.0' })).toBe('Ubuntu 24.04')
  })

  it('a distribution it does not know by its NAME and VERSION_ID, else its PRETTY_NAME, else Linux', () => {
    expect(systemName('Linux', release({ id: 'opensuse-leap', name: 'openSUSE Leap', version: '15.6', pretty: 'openSUSE Leap 15.6' }))).toBe('openSUSE Leap 15.6')
    expect(systemName('Linux', release({ id: 'x', pretty: 'Some Linux 3 (Quiet)' }))).toBe('Some Linux 3 (Quiet)')
    expect(systemName('Linux', release())).toBe('Linux')
    expect(systemName('Linux', undefined)).toBe('Linux')
  })

  it('macOS and Windows by their names; any other system as it names itself', () => {
    expect(systemName('Darwin', release({ version: '15.1' }))).toBe('macOS 15.1')
    expect(systemName('Darwin')).toBe('macOS')
    expect(systemName('Windows')).toBe('Windows')
    expect(systemName('Windows', release({ name: 'Windows 11' }))).toBe('Windows 11')
    expect(systemName('FreeBSD')).toBe('FreeBSD')
    expect(systemName('')).toBe('Unknown system')
  })

  it('an ID that is a property of every object names nothing', () => {
    expect(systemName('Linux', release({ id: 'constructor', name: 'Odd' }))).toBe('Odd')
    expect(machineKind('Linux', release({ id: 'constructor' }))).toBe('linux')
  })
})

describe('the board beside the address', () => {
  it('a Raspberry Pi without its revision and the usual Model B; a B+ keeps its plus', () => {
    expect(boardName('Raspberry Pi 5 Model B Rev 1.0')).toBe('Raspberry Pi 5')
    expect(boardName('Raspberry Pi 4 Model B Rev 1.4')).toBe('Raspberry Pi 4')
    expect(boardName('Raspberry Pi 3 Model B Plus Rev 1.3')).toBe('Raspberry Pi 3 B+')
    expect(boardName('Raspberry Pi 3 Model A Plus Rev 1.0')).toBe('Raspberry Pi 3 A+')
    expect(boardName('Raspberry Pi Zero 2 W Rev 1.0')).toBe('Raspberry Pi Zero 2 W')
    expect(boardName('Raspberry Pi Compute Module 4 Rev 1.1')).toBe('Raspberry Pi Compute Module 4')
    expect(boardName('Raspberry Pi 400 Rev 1.0')).toBe('Raspberry Pi 400')
  })

  it('any other board as it names itself', () => {
    expect(boardName('Pine64 RockPro64 v2.1')).toBe('Pine64 RockPro64 v2.1')
    expect(boardName('  NVIDIA Jetson Nano Developer Kit ')).toBe('NVIDIA Jetson Nano Developer Kit')
  })
})

describe('the architecture chip', () => {
  it('x86-64 and arm64 by the app\'s names, from Linux\'s, Node\'s and Windows\' own', () => {
    for (const a of ['x86_64', 'x64', 'amd64']) expect(archName(a), a).toBe('x86-64')
    for (const a of ['aarch64', 'arm64']) expect(archName(a), a).toBe('arm64')
    expect(archName('i686')).toBe('x86')
    expect(archName('riscv64')).toBe('riscv64')
    expect(archName('toString')).toBe('toString')
  })

  // 2.1.3-beta.29 (the host table's 32-bit ARM Linux row, on HOLD from plan step L5.11; the word stays for its
  // return): a 32-bit ARM Linux machine answers armv7l, or armv8l on a 64-bit processor in its 32-bit mode; both
  // read 32-bit ARM. armv6l keeps its own word.
  it('32-bit ARM for armv7l and armv8l', () => {
    for (const a of ['armv7l', 'armv8l']) expect(archName(a), a).toBe('32-bit ARM')
    expect(archName('armv6l')).toBe('armv6l')
  })
})

// 2.1.3-beta.38: one rule for This computer's mark on every page that draws
// it (Machines, Services, Memory, the Agent tools page's chips): the system
// main read for it first, then its platform's kind, then not known.
describe('This computer\'s mark', () => {
  it('the system main read wins over the platform', () => {
    expect(thisComputerKind({ kind: 'ubuntu' }, 'linux')).toBe('ubuntu')
    expect(thisComputerKind({ kind: 'macos' }, 'darwin')).toBe('macos')
  })

  it('with no system read, the platform\'s kind; an unknown platform is not known', () => {
    expect(thisComputerKind(undefined, 'win32')).toBe('windows')
    expect(thisComputerKind(null, 'darwin')).toBe('macos')
    expect(thisComputerKind(undefined, 'linux')).toBe('linux')
    expect(thisComputerKind(undefined, 'freebsd')).toBe('unknown')
    expect(thisComputerKind(undefined, undefined)).toBe('unknown')
    expect(thisComputerKind(undefined, 'constructor')).toBe('unknown')
  })
})
