/**
 * 2.1.3-beta.30 (plan lane L1; planning #492, ADR-030 D10): the kind of host
 * a machine is, and its paths (src/main/remote-helper/host-flavour.ts).
 *
 * - A record with no flavour is a POSIX machine's, as every record before,
 *   and the session helper's protocol there keeps its Unix rules.
 * - A POSIX host path is absolute exactly as before: it starts with `/`.
 * - A Windows host path has one strict form: a drive path whose names hold
 *   no character a Windows name cannot, end with no dot or space, and are no
 *   device name. UNC, device, root-relative and drive-relative paths, and
 *   paths written with `/`, are refused. Every one it takes passes the
 *   protocol's own absolute test.
 * - A join never resolves a name: `..` or a separator inside a name refuses
 *   it.
 * - The type guards take exactly their words.
 *
 * PURE: strings in, answers out.
 */
import { describe, it, expect } from 'vitest'
import {
  WINDOWS_OUTER_SHELLS, hostFlavour, hostHelperOs, hostNameFits, hostPathIsAbsolute, isHostFlavour, isWindowsJobReading, isWindowsOuterShell, joinHostPath,
  type HostFlavour,
} from '../../../src/main/remote-helper/host-flavour'
import { isAbsoluteFor } from '../../../src/main/session-helper/protocol'

const POSIX_ABSOLUTE = ['/', '/home/dev', '/home/dev/', '/a b/c', '/home/d\u00e9v', '//x', '/a/../b', '/C:\\x']
const POSIX_NOT = ['', 'home/dev', './x', '~/x', ' /x', 'C:\\Users\\dev', '\\\\server\\share', '\\x']

const WINDOWS_ABSOLUTE = [
  'C:\\', 'C:\\Windows', 'c:\\Users\\dev', 'Z:\\x', 'D:\\a b\\c', 'C:\\Users\\J\u00f6rg', 'C:\\Users\\\u5f20\u4f1f\\AppData\\Local',
  'C:\\Users\\dev\\AppData\\Local\\aicc\\0123456789abcdef0123456789abcdef', 'C:\\Program Files (x86)\\x', 'C:\\x\\.git', 'C:\\x\\a.b.c',
  'C:\\PROGRA~1\\x', 'C:\\x\\console', 'C:\\x\\NULL', 'C:\\x\\COM10', 'C:\\x\\LPT', 'C:\\x\\com', 'C:\\x\\AUXILIARY', 'C:\\x\\ leading space',
  `C:\\${'a'.repeat(255)}`, 'C:\\x\\tool.cmd', 'C:\\x\\a$b', 'C:\\x\\%PATH%', "C:\\x\\it's", 'C:\\x\\a&b^c',
]
const WINDOWS_NOT: Array<[string, string]> = [
  ['', 'empty'],
  ['C:', 'a drive alone'],
  ['C:x', 'relative to the drive\'s current folder'],
  ['C:x\\y', 'relative to the drive\'s current folder'],
  ['\\x', 'from the current drive\'s root'],
  ['\\\\server\\share', 'UNC'],
  ['\\\\server\\share\\x', 'UNC'],
  ['\\\\?\\C:\\x', 'a device path'],
  ['\\\\.\\pipe\\x', 'a device path'],
  ['\\\\.\\C:\\x', 'a device path'],
  ['C:/Users', 'written with /'],
  ['C:\\Users/dev', 'written with /'],
  ['/home/dev', 'a POSIX path'],
  ['C:\\Users\\', 'a separator at the end'],
  ['C:\\\\Users', 'an empty name'],
  ['C:\\Users\\\\dev', 'an empty name'],
  ['CC:\\x', 'not a drive letter'],
  ['1:\\x', 'not a drive letter'],
  ['\u00c4:\\x', 'not an ASCII drive letter'],
  ['C:\\a.', 'a trailing dot'],
  ['C:\\a ', 'a trailing space'],
  ['C:\\a. .', 'trailing dots and spaces'],
  ['C:\\a\\.', '.'],
  ['C:\\a\\..', '..'],
  ['C:\\a\\..\\b', '.. inside'],
  ['C:\\a\\...', 'dots alone'],
  ['C:\\CON', 'a device name'],
  ['C:\\x\\con', 'a device name, lower case'],
  ['C:\\x\\Nul.txt', 'a device name with an extension'],
  ['C:\\x\\aux .log', 'a device name with a space before its extension'],
  ['C:\\x\\PRN\\y', 'a device name inside'],
  ['C:\\x\\COM1', 'COM1'],
  ['C:\\x\\com0', 'COM0'],
  ['C:\\x\\LPT9', 'LPT9'],
  ['C:\\x\\COM\u00b9', 'COM with a superscript one'],
  ['C:\\x\\LPT\u00b3.dat', 'LPT with a superscript three'],
  ['C:\\x\\CONIN$', 'CONIN$'],
  ['C:\\x\\conout$', 'CONOUT$'],
  ['C:\\a:b', 'a colon (a stream)'],
  ['C:\\a<b', '<'],
  ['C:\\a>b', '>'],
  ['C:\\a"b', 'a double quote'],
  ['C:\\a|b', '|'],
  ['C:\\a?b', '?'],
  ['C:\\a*b', '*'],
  ['C:\\a\u0001b', 'a control character'],
  ['C:\\a\tb', 'a tab'],
  ['C:\\a\u200eb', 'a format character'],
  ['C:\\a\u2028b', 'a line separator'],
  [`C:\\${'a'.repeat(256)}`, 'a name over 255 units'],
]

describe('a machine\'s flavour, and the protocol\'s rules for its session helper', () => {
  it('a record with no flavour is a POSIX machine\'s, and its helper keeps the Unix rules', () => {
    expect(hostFlavour({})).toBe('posix')
    expect(hostHelperOs({})).toBe('unix')
    expect(hostFlavour({ flavour: 'posix' })).toBe('posix')
    expect(hostHelperOs({ flavour: 'posix' })).toBe('unix')
    // A record of 2.1.3-beta.29, as machines.ts reads one: no flavour.
    const beta29 = { did: '0'.repeat(32), host: 'box.lan', port: 22, user: 'dev', os: 'Linux', arch: 'x86_64', home: '/home/dev' }
    expect(hostHelperOs(beta29)).toBe('unix')
  })

  it('a Windows record\'s helper takes the Windows rules', () => {
    expect(hostFlavour({ flavour: 'windows' })).toBe('windows')
    expect(hostHelperOs({ flavour: 'windows' })).toBe('windows')
  })

  it('a flavour word this build does not know reads as POSIX here (machines.ts never reads such a record)', () => {
    for (const f of ['WINDOWS', 'win32', 'unix', '']) expect(hostHelperOs({ flavour: f as HostFlavour }), f).toBe('unix')
  })
})

describe('the type guards take exactly their words', () => {
  it('isHostFlavour', () => {
    for (const v of ['posix', 'windows']) expect(isHostFlavour(v), v).toBe(true)
    for (const v of ['POSIX', 'Windows', 'unix', 'win32', 'linux', '', null, undefined, 1, {}, ['windows']]) expect(isHostFlavour(v), String(v)).toBe(false)
  })

  it('isWindowsOuterShell, and the fixed list it reads', () => {
    expect(WINDOWS_OUTER_SHELLS).toEqual(['cmd', 'powershell', 'pwsh', 'git-bash'])
    expect(Object.isFrozen(WINDOWS_OUTER_SHELLS)).toBe(true)
    for (const v of WINDOWS_OUTER_SHELLS) expect(isWindowsOuterShell(v), v).toBe(true)
    for (const v of ['CMD', 'cmd.exe', 'powershell.exe', 'pwsh.exe', 'bash', 'wsl', 'wsl.exe', 'sh', 'git bash', '', ' cmd', null, undefined, 0, {}, ['cmd']]) expect(isWindowsOuterShell(v), String(v)).toBe(false)
  })

  it('isWindowsJobReading', () => {
    for (const v of ['left', 'stayed']) expect(isWindowsJobReading(v), v).toBe(true)
    for (const v of ['LEFT', 'on', 'off', 'yes', 'no', 'inside', '', null, undefined, true, 1]) expect(isWindowsJobReading(v), String(v)).toBe(false)
  })
})

describe('a POSIX host path is absolute exactly as before 2.1.3-beta.30: it starts with /', () => {
  it('the table', () => {
    for (const p of POSIX_ABSOLUTE) expect(hostPathIsAbsolute(p, 'posix'), p).toBe(true)
    for (const p of POSIX_NOT) expect(hostPathIsAbsolute(p, 'posix'), p).toBe(false)
  })

  it('the same answer as the rule it replaces in machines.ts (s.startsWith(\'/\')), for every path of both tables', () => {
    for (const p of [...POSIX_ABSOLUTE, ...POSIX_NOT, ...WINDOWS_ABSOLUTE, ...WINDOWS_NOT.map(([q]) => q)]) expect(hostPathIsAbsolute(p, 'posix'), p).toBe(p.startsWith('/'))
  })

  it('what it takes, the protocol takes as absolute too (session-helper/protocol.ts isAbsoluteFor)', () => {
    for (const p of POSIX_ABSOLUTE) expect(isAbsoluteFor(p, 'unix'), p).toBe(true)
  })
})

describe('a Windows host path: a drive path in its one strict form', () => {
  it('drive paths whose every name fits', () => {
    for (const p of WINDOWS_ABSOLUTE) expect(hostPathIsAbsolute(p, 'windows'), p).toBe(true)
  })

  it.each(WINDOWS_NOT)('refused: %j (%s)', (p) => {
    expect(hostPathIsAbsolute(p, 'windows')).toBe(false)
  })

  it('what it takes, the protocol takes as absolute too, so no launch built from one is refused for its form', () => {
    for (const p of WINDOWS_ABSOLUTE) expect(isAbsoluteFor(p, 'windows'), p).toBe(true)
  })

  it('the protocol\'s looser test takes forms this one refuses (UNC, and /), which is why records use this one', () => {
    expect(isAbsoluteFor('\\\\server\\share\\x', 'windows')).toBe(true)
    expect(isAbsoluteFor('C:/Users', 'windows')).toBe(true)
    expect(hostPathIsAbsolute('\\\\server\\share\\x', 'windows')).toBe(false)
    expect(hostPathIsAbsolute('C:/Users', 'windows')).toBe(false)
  })

  it('text that is not a string is refused by both flavours, and never throws', () => {
    for (const v of [null, undefined, 1, {}, ['C:\\x']]) {
      expect(hostPathIsAbsolute(v as unknown as string, 'windows')).toBe(false)
      expect(hostPathIsAbsolute(v as unknown as string, 'posix')).toBe(false)
      expect(hostNameFits(v as unknown as string, 'windows')).toBe(false)
    }
  })
})

describe('one name of a host path', () => {
  it('POSIX: any name but an empty one, . and .., one with / or a control or format character', () => {
    for (const n of ['aicc', '.aicc', 'a b', '\u00fc', 'CON', 'nul.txt', 'a:b', 'a\\b', 'a.', 'a ', '...']) expect(hostNameFits(n, 'posix'), n).toBe(true)
    for (const n of ['', '.', '..', 'a/b', '/', 'a\u0000b', 'a\nb', 'a\u200eb']) expect(hostNameFits(n, 'posix'), JSON.stringify(n)).toBe(false)
  })

  it('Windows: the names of the path tables, one at a time', () => {
    for (const n of ['aicc', '.aicc', 'a b', '\u00fc', 'console', 'COM10', 'a.b.c', 'PROGRA~1', "it's", 'a&b^c', '%PATH%', 'a'.repeat(255)]) expect(hostNameFits(n, 'windows'), n).toBe(true)
    for (const n of ['', '.', '..', 'a.', 'a ', 'a\\b', 'a/b', 'a:b', 'CON', 'con.txt', 'aux .log', 'COM1', 'LPT\u00b2', 'CONIN$', 'a*b', 'a\u0001b', 'a'.repeat(256)]) expect(hostNameFits(n, 'windows'), JSON.stringify(n)).toBe(false)
  })
})

describe('joining names under a host path never resolves one', () => {
  const POSIX_JOINS: Array<[string, string[], string | null]> = [
    ['/home/dev', ['.aicc', '0123'], '/home/dev/.aicc/0123'],
    ['/', ['x'], '/x'],
    ['/home/dev/', ['x'], '/home/dev/x'],
    ['/home/dev', [], '/home/dev'],
    ['home/dev', ['x'], null],
    ['/home', ['..'], null],
    ['/home', ['.'], null],
    ['/home', ['a/b'], null],
    ['/home', [''], null],
    ['/home', ['x', '..'], null],
    ['C:\\Users', ['x'], null],
  ]
  const WINDOWS_JOINS: Array<[string, string[], string | null]> = [
    ['C:\\Users\\dev', ['AppData', 'Local', 'aicc'], 'C:\\Users\\dev\\AppData\\Local\\aicc'],
    ['C:\\', ['Windows'], 'C:\\Windows'],
    ['C:\\Windows', ['System32', 'cmd.exe'], 'C:\\Windows\\System32\\cmd.exe'],
    ['C:\\Users\\J\u00f6rg', [], 'C:\\Users\\J\u00f6rg'],
    ['C:\\x', ['..'], null],
    ['C:\\x', ['.'], null],
    ['C:\\x', ['a\\b'], null],
    ['C:\\x', ['a/b'], null],
    ['C:\\x', ['C:'], null],
    ['C:\\x', ['NUL'], null],
    ['C:\\x', ['a.'], null],
    ['C:\\x', ['a '], null],
    ['C:\\x', [''], null],
    ['C:\\x\\', ['y'], null],
    ['\\\\server\\share', ['x'], null],
    ['C:x', ['y'], null],
    ['/home/dev', ['x'], null],
  ]

  it.each(POSIX_JOINS)('POSIX: %j + %j', (base, names, want) => {
    expect(joinHostPath(base, names, 'posix')).toBe(want)
  })

  it.each(WINDOWS_JOINS)('Windows: %j + %j', (base, names, want) => {
    expect(joinHostPath(base, names, 'windows')).toBe(want)
  })

  it('every path a join makes is absolute in its flavour', () => {
    for (const [base, names, want] of POSIX_JOINS) if (want !== null) expect(hostPathIsAbsolute(joinHostPath(base, names, 'posix')!, 'posix'), want).toBe(true)
    for (const [base, names, want] of WINDOWS_JOINS) if (want !== null) expect(hostPathIsAbsolute(joinHostPath(base, names, 'windows')!, 'windows'), want).toBe(true)
  })
})
