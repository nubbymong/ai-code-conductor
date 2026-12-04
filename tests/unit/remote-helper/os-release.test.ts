/**
 * A machine's system as its probe reads it (2.1.3-beta.23, aicc_planning#464;
 * os-release.ts): os-release and the device tree's model arrive as hex, and
 * are read as untrusted text. Only ID, VERSION_ID, NAME and PRETTY_NAME are
 * kept, each bounded and checked against its own alphabet; a value that is
 * off reads as not read (''), never cut or cleaned into something else. A
 * saved record's release is read as strictly.
 *
 * PURE: the parsers, over the files as each system ships them.
 */
import { describe, it, expect } from 'vitest'
import { BOARD_MAX, OS_RELEASE_MAX, boardText, hexText, macosVersion, parseOsRelease, readProbeRelease, readRecordRelease } from '../../../src/main/remote-helper/os-release'
import { OS_RELEASE } from './os-release-fixtures'

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')


describe('os-release, as each system ships it', () => {
  it('keeps ID, VERSION_ID, NAME and PRETTY_NAME, quoted or bare, with CRLF or LF', () => {
    expect(parseOsRelease(OS_RELEASE.rocky)).toEqual({ id: 'rocky', version: '9.5', name: 'Rocky Linux', pretty: 'Rocky Linux 9.5 (Blue Onyx)' })
    expect(parseOsRelease(OS_RELEASE.ubuntu)).toEqual({ id: 'ubuntu', version: '22.04', name: 'Ubuntu', pretty: 'Ubuntu 22.04.4 LTS' })
    expect(parseOsRelease(OS_RELEASE.debian)).toEqual({ id: 'debian', version: '12', name: 'Debian GNU/Linux', pretty: 'Debian GNU/Linux 12 (bookworm)' })
    expect(parseOsRelease(OS_RELEASE.fedora)).toEqual({ id: 'fedora', version: '41', name: 'Fedora Linux', pretty: 'Fedora Linux 41 (Workstation Edition)' })
    expect(parseOsRelease(OS_RELEASE.arch)).toEqual({ id: 'arch', version: '', name: 'Arch Linux', pretty: 'Arch Linux' })
  })

  it('reads single quotes and the escapes double quotes allow, and the first line of a key only', () => {
    expect(parseOsRelease("NAME='My Linux'\nID=my\nID=other").name).toBe('My Linux')
    expect(parseOsRelease("NAME='My Linux'\nID=my\nID=other").id).toBe('my')
    expect(parseOsRelease('NAME="A \\"quoted\\" one"').name).toBe('A "quoted" one')
    expect(parseOsRelease('ID=UBUNTU').id).toBe('ubuntu')
  })

  it('nothing there, or no file: every field reads as not read', () => {
    expect(parseOsRelease('')).toEqual({ id: '', version: '', name: '', pretty: '' })
    expect(parseOsRelease('just some text\nwith no keys')).toEqual({ id: '', version: '', name: '', pretty: '' })
  })
})

describe('os-release from a machine that is not to be trusted', () => {
  it('an ID or a version outside its alphabet reads as not read, never cleaned into another', () => {
    expect(parseOsRelease('ID="ubuntu; rm -rf ~"').id).toBe('')
    expect(parseOsRelease('ID=$(reboot)').id).toBe('')
    expect(parseOsRelease('VERSION_ID="22.04 LTS"').version).toBe('')
    expect(parseOsRelease(`ID=${'a'.repeat(41)}`).id).toBe('')
  })

  it('a name with a control or format character, or longer than 80 characters, reads as not read', () => {
    expect(parseOsRelease('NAME="Ubuntu\u0007"').name).toBe('')
    expect(parseOsRelease('NAME="Ubuntu‮evil"').name).toBe('')
    expect(parseOsRelease('PRETTY_NAME="Esc \u001b[31mred"').pretty).toBe('')
    expect(parseOsRelease(`NAME="${'n'.repeat(81)}"`).name).toBe('')
    expect(parseOsRelease(`NAME="${'n'.repeat(80)}"`).name).toBe('n'.repeat(80))
  })

  it('markup is kept as the text it is (the page shows it as text only)', () => {
    expect(parseOsRelease('NAME="<img src=x onerror=alert(1)>"').name).toBe('<img src=x onerror=alert(1)>')
  })

  it('the probe\'s hex: only lower-case hex of at most the bound reads; anything else is nothing', () => {
    expect(hexText(hex('ID=ubuntu'), OS_RELEASE_MAX)).toBe('ID=ubuntu')
    expect(hexText('', OS_RELEASE_MAX)).toBe('')
    expect(hexText(undefined, OS_RELEASE_MAX)).toBeNull()
    expect(hexText('abc', OS_RELEASE_MAX)).toBeNull()
    expect(hexText('ZZ', OS_RELEASE_MAX)).toBeNull()
    expect(hexText('4A', OS_RELEASE_MAX)).toBeNull()
    expect(hexText('aa'.repeat(BOARD_MAX + 1), BOARD_MAX)).toBeNull()
    expect(hexText('aa'.repeat(BOARD_MAX), BOARD_MAX)).not.toBeNull()
  })

  it('the board\'s model ends in a NUL, which goes; a NUL inside it reads as not read', () => {
    expect(boardText('Raspberry Pi 5 Model B Rev 1.0\0')).toBe('Raspberry Pi 5 Model B Rev 1.0')
    expect(boardText('Raspberry\0Pi')).toBe('')
    expect(boardText('')).toBe('')
  })
})

describe('what a probe that answered read', () => {
  it('its os-release, its board and Raspberry Pi OS\'s own file', () => {
    const values = new Map([['os-release', hex(OS_RELEASE.debian)], ['board', hex('Raspberry Pi 5 Model B Rev 1.0\0')], ['rpi-os', 'yes']])
    expect(readProbeRelease(values)).toEqual({ id: 'debian', version: '12', name: 'Debian GNU/Linux', pretty: 'Debian GNU/Linux 12 (bookworm)', rpi: true, board: 'Raspberry Pi 5 Model B Rev 1.0' })
  })

  it('an x86-64 server with no device tree, and a probe of an earlier build (no such lines)', () => {
    expect(readProbeRelease(new Map([['os-release', hex(OS_RELEASE.rocky)], ['board', '']]))).toEqual({ id: 'rocky', version: '9.5', name: 'Rocky Linux', pretty: 'Rocky Linux 9.5 (Blue Onyx)', rpi: false, board: '' })
    expect(readProbeRelease(new Map())).toEqual({ id: '', version: '', name: '', pretty: '', rpi: false, board: '' })
  })

  it('Raspberry Pi OS\'s file counts only as the word yes', () => {
    expect(readProbeRelease(new Map([['rpi-os', 'yes please']])).rpi).toBe(false)
  })
})

// 2.1.3-beta.29 (plan section 5.4): a Mac has no os-release. Its version is
// sw_vers -productVersion's, as hex like the other system reads, and the app
// keeps it only when it is one to three numbers of at most three digits.
describe('a Mac\'s version, from sw_vers', () => {
  it('a Darwin probe keeps sw_vers\'s answer when it is a version', () => {
    for (const v of ['15.1', '14.7.2', '26', '10.15.7']) {
      expect(readProbeRelease(new Map([['os', 'Darwin'], ['macos-version', hex(`${v}\n`)]])), v).toEqual({ id: '', version: v, name: '', pretty: '', rpi: false, board: '' })
    }
    expect(macosVersion(hex('15.1'))).toBe('15.1')
  })

  it('an answer that is not a version is dropped, never cut or cleaned into one', () => {
    for (const v of ['15.1 beta\n', '1234.1\n', '15.1.1.1\n', '15..1\n', '.15\n', '15.\n', 'v15.1\n', '15.1\n\n', '15.1\r\n', '$(reboot)\n', '15.1\u001b[2J\n', '\n', '']) {
      expect(macosVersion(hex(v)), JSON.stringify(v)).toBe('')
      expect(readProbeRelease(new Map([['os', 'Darwin'], ['macos-version', hex(v)]])).version, JSON.stringify(v)).toBe('')
    }
    // Not the probe's hex: upper case, an odd length, plain text, nothing at all.
    for (const raw of ['31352E31', '31352', '15.1']) expect(macosVersion(raw), raw).toBe('')
    expect(macosVersion(undefined)).toBe('')
  })

  it('only a Darwin probe reads it: another system\'s version stays its os-release\'s', () => {
    expect(readProbeRelease(new Map([['os', 'Linux'], ['os-release', hex(OS_RELEASE.rocky)], ['macos-version', hex('15.1\n')]])).version).toBe('9.5')
    expect(readProbeRelease(new Map([['os', 'Linux'], ['macos-version', hex('15.1\n')]])).version).toBe('')
  })
})

describe('a saved record\'s release', () => {
  const good = { id: 'ubuntu', version: '24.04', name: 'Ubuntu', pretty: 'Ubuntu 24.04.1 LTS', rpi: false, board: '' }
  it('reads back as it was written', () => {
    expect(readRecordRelease(good)).toEqual(good)
    expect(readRecordRelease({ ...good, id: '', version: '', name: '', pretty: '' })).toEqual({ ...good, id: '', version: '', name: '', pretty: '' })
  })

  it('anything off drops it whole: the card reads it as not read until the next Check', () => {
    expect(readRecordRelease(null)).toBeNull()
    expect(readRecordRelease('ubuntu')).toBeNull()
    expect(readRecordRelease({ ...good, rpi: 'yes' })).toBeNull()
    expect(readRecordRelease({ ...good, id: 'Ubuntu Linux' })).toBeNull()
    expect(readRecordRelease({ ...good, version: '24.04 LTS' })).toBeNull()
    expect(readRecordRelease({ ...good, name: 'Ubuntu\u0000' })).toBeNull()
    expect(readRecordRelease({ ...good, board: 'x'.repeat(81) })).toBeNull()
    const { pretty: _p, ...noPretty } = good
    expect(readRecordRelease(noPretty)).toBeNull()
  })
})
