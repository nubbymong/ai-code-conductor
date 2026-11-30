/**
 * This computer's system, for its card on the Machines page (2.1.3-beta.23,
 * aicc_planning#464): Windows 11 or 10 by its build, macOS by its version,
 * Linux by its os-release (and a Raspberry Pi by its board), and the
 * architecture by the app's names. Nothing here reads this computer: each
 * case hands in the facts.
 *
 * PURE: thisComputerSystem over given facts.
 */
import { describe, it, expect } from 'vitest'
import { thisComputerSystem } from '../../../src/main/this-computer-system'

describe('this computer\'s system', () => {
  it('Windows 11 from build 22000, Windows 10 below it, Windows when the version does not read', () => {
    expect(thisComputerSystem({ platform: 'win32', version: '10.0.22631', arch: 'x86_64' })).toEqual({ kind: 'windows', name: 'Windows 11', arch: 'x86-64' })
    expect(thisComputerSystem({ platform: 'win32', version: '10.0.22000', arch: 'arm64' })).toEqual({ kind: 'windows', name: 'Windows 11', arch: 'arm64' })
    expect(thisComputerSystem({ platform: 'win32', version: '10.0.19045', arch: 'x64' }).name).toBe('Windows 10')
    expect(thisComputerSystem({ platform: 'win32', version: '', arch: 'x64' }).name).toBe('Windows')
  })

  it('macOS by its version, without trailing zeros', () => {
    expect(thisComputerSystem({ platform: 'darwin', version: '15.1.0', arch: 'arm64' })).toEqual({ kind: 'macos', name: 'macOS 15.1', arch: 'arm64' })
    expect(thisComputerSystem({ platform: 'darwin', version: '26.0', arch: 'arm64' }).name).toBe('macOS 26')
    expect(thisComputerSystem({ platform: 'darwin', version: '24.1.0 (Darwin)', arch: 'arm64' }).name).toBe('macOS')
  })

  it('Linux by its os-release, and a Raspberry Pi by its board', () => {
    const ubuntu = 'NAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nPRETTY_NAME="Ubuntu 24.04.1 LTS"\n'
    expect(thisComputerSystem({ platform: 'linux', version: '6.8.0', arch: 'x86_64', readOsRelease: () => ubuntu, readBoard: () => null })).toEqual({ kind: 'ubuntu', name: 'Ubuntu 24.04', arch: 'x86-64' })
    const debian = 'ID=debian\nVERSION_ID="12"\nNAME="Debian GNU/Linux"\n'
    // Plain Debian on a Pi board: the Pi's mark, Debian's name.
    expect(thisComputerSystem({ platform: 'linux', version: '6.6.51', arch: 'aarch64', readOsRelease: () => debian, readBoard: () => 'Raspberry Pi 5 Model B Rev 1.0\0' })).toEqual({ kind: 'pi', name: 'Debian 12', arch: 'arm64' })
    // Raspberry Pi OS: its own file is there, as the probe asks a remote machine.
    expect(thisComputerSystem({ platform: 'linux', version: '6.6.51', arch: 'aarch64', readOsRelease: () => debian, readBoard: () => 'Raspberry Pi 5 Model B Rev 1.0\0', hasRpiIssue: () => true })).toEqual({ kind: 'pi', name: 'Raspberry Pi OS 12', arch: 'arm64' })
  })

  it('Linux with nothing to read, or a read that throws, is plain Linux', () => {
    expect(thisComputerSystem({ platform: 'linux', version: '', arch: 'x86_64', readOsRelease: () => null, readBoard: () => null })).toEqual({ kind: 'linux', name: 'Linux', arch: 'x86-64' })
    expect(thisComputerSystem({ platform: 'linux', version: '', arch: 'x86_64', readOsRelease: () => { throw new Error('EACCES') } })).toEqual({ kind: 'linux', name: 'Linux', arch: 'x86-64' })
  })

  it('any other platform is not known, by its own name', () => {
    expect(thisComputerSystem({ platform: 'freebsd', version: '14.1', arch: 'amd64' })).toEqual({ kind: 'unknown', name: 'freebsd', arch: 'x86-64' })
  })
})
