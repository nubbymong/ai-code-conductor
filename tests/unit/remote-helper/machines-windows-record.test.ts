/**
 * 2.1.3-beta.30 (plan lane L1; planning #492, ADR-030 D10): what a saved
 * machine record may now hold for a Windows machine, read strictly, and that
 * every record of an earlier build reads as it did.
 *
 * - A Windows record says so (`flavour: 'windows'`), names its system
 *   `Windows`, and keeps its outer ssh shell, its job reading (optional) and
 *   its Windows folder (SystemRoot), never a Path (plan C11): its host paths
 *   are Windows paths in their one strict form (host-flavour.ts).
 * - Neither kind of record can stand for the other: a Windows flavour with
 *   another system, or a Windows system with no Windows flavour, does not
 *   read, and a Windows record never names a POSIX row's helper file.
 * - A record with no flavour is a POSIX machine's and reads exactly as
 *   before; Windows fields on it are not read.
 *
 * PURE: the real RemoteMachines over a store in memory; nothing reaches a
 * machine.
 */
import { describe, it, expect } from 'vitest'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { hostHelperRow } from '../../../src/main/remote-helper/manifest'
import { hostHelperOs } from '../../../src/main/remote-helper/host-flavour'
import { FakeSsh } from './fake-ssh'

const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const INSTALL = 'f'.repeat(32)

/** A Windows machine's record as lane L5's Add is to write it. */
const WIN: Record<string, unknown> = {
  did: 'b'.repeat(32), host: 'win.lan', port: 22, user: 'dev', label: 'Win box', addedAt: 1_750_000_000_000,
  os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', lang: null,
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: FOLDER },
  check: { at: 1_750_000_000_000, ok: true },
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows',
}

/** POSIX records as earlier builds wrote them. */
const BETA17 = {
  did: 'c'.repeat(32), host: 'old.lan', port: 22, user: 'dev', label: 'Old', addedAt: 1, os: 'Linux', home: '/home/dev', shell: '/bin/bash',
  shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null, helper: { version: '0.1.0', sha256: SHA, folder: FOLDER }, check: { at: 1, ok: true },
}
const BETA29_MAC = {
  did: 'd'.repeat(32), host: 'mac.lan', port: 2222, user: 'dev', label: 'Mac', addedAt: 1_700_000_000_000, os: 'Darwin', arch: 'arm64',
  home: '/Users/dev', shell: '/bin/zsh', shellIsSh: true, claudePath: '/opt/homebrew/bin/claude', claudeVersion: '2.1.3', path: '/opt/homebrew/bin:/usr/bin:/bin',
  lang: 'en_US.UTF-8', helper: { path: 'darwin-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
  check: { at: 1_700_000_000_500, ok: true }, seenAt: 1_700_000_000_500, logind: { kill: '', exclude: '', linger: '' }, git: '2.43.0',
}
const BETA29_LINUX = {
  did: 'e'.repeat(32), host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1_700_000_000_000, os: 'Linux', arch: 'x86_64',
  home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude', path: '/usr/local/bin:/usr/bin', lang: 'C.UTF-8',
  helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER }, check: { at: 1_700_000_000_500, ok: false, detail: 'x' },
  logind: { kill: 'yes', exclude: 'root', linger: 'no' },
}
const POSIX = { BETA17, BETA29_MAC, BETA29_LINUX }

const NEW_KEYS = ['flavour', 'outerShell', 'jobReading', 'systemRoot']

function storeWith(...machines: unknown[]): MachineStore {
  const s = { value: { v: 1, installId: INSTALL, machines: JSON.parse(JSON.stringify(machines)) } as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s
}
/** The records as RemoteMachines reads them from a file holding `machines`. */
function read(...machines: unknown[]): RemoteMachineRecord[] {
  const m = new RemoteMachines({ runner: new FakeSsh({ answer: () => ({ code: 1 }) }), store: storeWith(...machines), bundled: async () => ({ ok: false, why: 'none' }), inUse: () => 0, log: () => {} })
  return m.list()
}
const one = (rec: unknown): RemoteMachineRecord | undefined => {
  const all = read(rec)
  expect(all.length).toBeLessThanOrEqual(1)
  return all[0]
}
const withField = (over: Record<string, unknown>, drop: string[] = []): Record<string, unknown> => {
  const r: Record<string, unknown> = { ...WIN, ...over }
  for (const k of drop) delete r[k]
  return r
}

describe('a Windows record reads with its own fields', () => {
  it('every field: its flavour, its outer shell, its job reading, its Windows folder; host paths as Windows paths', () => {
    const rec = one(WIN)!
    expect(rec).toBeDefined()
    expect(rec).toMatchObject({
      os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
      claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '',
      flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows',
    })
    expect(hostHelperOs(rec)).toBe('windows')
  })

  it('it keeps no Path: whatever the file holds there reads as \'\'', () => {
    expect(one(withField({ path: 'C:\\Windows\\system32;C:\\Windows;C:\\Users\\dev\\bin' }))!.path).toBe('')
    expect(one(withField({}, ['path']))!.path).toBe('')
  })

  it('a Windows folder of 260 bytes reads, and one of 261 bytes does not', () => {
    const systemRoot = `C:\\${'w'.repeat(200)}\\${'x'.repeat(56)}`
    expect(Buffer.byteLength(systemRoot)).toBe(260)
    expect(one(withField({ systemRoot }))!.systemRoot).toBe(systemRoot)
    const over = `${systemRoot}x`
    expect(Buffer.byteLength(over)).toBe(261)
    expect(read(withField({ systemRoot: over }))).toEqual([])
  })

  it('each outer shell a record may keep reads', () => {
    for (const outerShell of ['cmd', 'powershell', 'pwsh', 'git-bash']) expect(one(withField({ outerShell }))?.outerShell, outerShell).toBe(outerShell)
  })

  it('a job reading: left or stayed reads; absent or off is left out, and the record still reads', () => {
    expect(one(withField({ jobReading: 'stayed' }))!.jobReading).toBe('stayed')
    for (const jobReading of [undefined, 'on', 'LEFT', '', 1, null]) {
      const rec = one(jobReading === undefined ? withField({}, ['jobReading']) : withField({ jobReading }))
      expect(rec, String(jobReading)).toBeDefined()
      expect('jobReading' in rec!, String(jobReading)).toBe(false)
    }
  })

  it('its CLI\'s path is a Windows path: a POSIX one is dropped, as any path that is off (the other CLI\'s: machines.test.ts)', () => {
    expect(one(withField({ claudePath: '/usr/bin/claude' }))!.claudePath).toBeNull()
    expect(one(withField({ claudePath: 'C:/Users/dev/claude.exe' }))!.claudePath).toBeNull()
    expect(one(withField({ claudePath: null }))!.claudePath).toBeNull()
  })

  it('it never names a POSIX row\'s helper file: a Windows row\'s, or none where this build has no row for it', () => {
    const want = hostHelperRow('Windows', 'AMD64')?.path ?? ''
    expect(one(WIN)!.helper).toEqual({ path: want, version: '0.1.0', sha256: SHA, folder: FOLDER })
    for (const path of ['linux-x64/aicc-helper', 'darwin-arm64/aicc-helper', undefined]) {
      const rec = one(withField({ helper: { path, version: '0.1.0', sha256: SHA, folder: FOLDER } }))!
      expect(rec.helper.path, String(path)).toBe(want)
      expect(rec.helper.path, String(path)).not.toMatch(/^(linux|darwin)-/)
    }
  })

  it('the record with every field off but these still reads (no logind, release, CLIs)', () => {
    const rec = one(withField({ claudePath: null }, ['label', 'addedAt', 'jobReading']))!
    expect(rec).toMatchObject({ flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', label: 'dev@win.lan', claudePath: null })
  })
})

describe('a Windows record that does not hold its own fields, or holds another kind\'s, does not read', () => {
  /** A POSIX machine's home, shell, CLI and Path: with these, a record naming the Windows system is refused for that
   *  alone (machines.ts readRecord's pairing rule), and not for a path its POSIX flavour does not take. */
  const POSIX_PATHS = { home: '/home/dev', shell: '/bin/sh', claudePath: null, path: '/usr/bin' }
  const REFUSED: Array<[string, Record<string, unknown>]> = [
    ['no outer shell', withField({}, ['outerShell'])],
    ['WSL as the outer shell', withField({ outerShell: 'wsl' })],
    ['an outer shell in another case', withField({ outerShell: 'CMD' })],
    ['an outer shell by its program', withField({ outerShell: 'cmd.exe' })],
    ['no Windows folder', withField({}, ['systemRoot'])],
    ['a POSIX Windows folder', withField({ systemRoot: '/c/Windows' })],
    ['a Windows folder written with /', withField({ systemRoot: 'C:/Windows' })],
    ['a UNC Windows folder', withField({ systemRoot: '\\\\server\\Windows' })],
    ['a Windows folder ending in a separator', withField({ systemRoot: 'C:\\Windows\\' })],
    ['a Windows folder ending in a dot', withField({ systemRoot: 'C:\\Windows.' })],
    ['a Windows folder of 261 bytes', withField({ systemRoot: `C:\\${'w'.repeat(200)}\\${'x'.repeat(57)}` })],
    ['a Windows folder of 262 bytes', withField({ systemRoot: `C:\\${'w'.repeat(200)}\\${'x'.repeat(58)}` })],
    ['a Windows folder that is not text', withField({ systemRoot: 7 })],
    ['a flavour this build does not know', withField({ flavour: 'wsl' })],
    ['a flavour in another case', withField({ flavour: 'Windows' })],
    ['a flavour that is null', withField({ flavour: null })],
    ['a Windows flavour on a Linux system', withField({ os: 'Linux' })],
    ['a Windows flavour on a Mac', withField({ os: 'Darwin', arch: 'arm64' })],
    ['a Windows flavour with no system (read as Linux)', withField({}, ['os'])],
    ['a Windows system with no flavour', withField(POSIX_PATHS, ['flavour', 'outerShell', 'jobReading', 'systemRoot'])],
    ['a Windows system with the POSIX flavour', withField({ ...POSIX_PATHS, flavour: 'posix' })],
    ['a POSIX home', withField({ home: '/home/dev' })],
    ['a home ending in a separator', withField({ home: 'C:\\Users\\dev\\' })],
    ['a home under a device name', withField({ home: 'C:\\Users\\CON' })],
    ['a POSIX shell', withField({ shell: '/bin/sh' })],
    ['a UNC shell', withField({ shell: '\\\\server\\share\\cmd.exe' })],
  ]

  it.each(REFUSED)('%s', (_why, rec) => {
    expect(read(rec)).toEqual([])
  })

  it('one Windows record that does not read leaves the others reading', () => {
    expect(read(BETA29_LINUX, withField({ outerShell: 'wsl' }), WIN).map((r) => r.did)).toEqual([BETA29_LINUX.did, WIN.did])
  })
})

describe('every record of an earlier build reads as it did: no flavour, and no Windows field read', () => {
  it.each(Object.entries(POSIX))('%s reads, with none of the Windows fields, and its helper keeps the Unix rules', (_name, rec) => {
    const r = one(rec)!
    expect(r).toBeDefined()
    for (const k of NEW_KEYS) expect(k in r, k).toBe(false)
    expect(hostHelperOs(r)).toBe('unix')
  })

  it.each(Object.entries(POSIX))('%s reads the same with Windows fields beside it, and with the POSIX flavour named', (_name, rec) => {
    const plain = one(rec)
    expect(one({ ...rec, outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows' })).toEqual(plain)
    expect(one({ ...rec, flavour: 'posix' })).toEqual(plain)
    expect(one({ ...rec, flavour: 'posix', outerShell: 'pwsh', systemRoot: '/nope' })).toEqual(plain)
  })

  it('a POSIX record with a Windows home or shell does not read, as before', () => {
    expect(read({ ...BETA29_LINUX, home: 'C:\\Users\\dev' })).toEqual([])
    expect(read({ ...BETA29_LINUX, shell: 'C:\\Windows\\System32\\cmd.exe' })).toEqual([])
  })

  it('NEW in beta.30: a POSIX record that names the Windows system does not read, so it cannot select a Windows row', () => {
    expect(read({ ...BETA29_LINUX, os: 'Windows' })).toEqual([])
    expect(read({ ...BETA29_LINUX, os: 'Windows', arch: 'AMD64' })).toEqual([])
    expect(read({ ...BETA29_LINUX, os: 'Windows', flavour: 'posix' })).toEqual([])
  })

  it('a record of 2.1.3-beta.29 reads field for field as that build read it', () => {
    expect(one(BETA29_MAC)).toEqual({
      did: 'd'.repeat(32), host: 'mac.lan', port: 2222, user: 'dev', label: 'Mac', addedAt: 1_700_000_000_000, os: 'Darwin', arch: 'arm64',
      home: '/Users/dev', shell: '/bin/zsh', shellIsSh: true, claudePath: '/opt/homebrew/bin/claude', claudeVersion: '2.1.3', path: '/opt/homebrew/bin:/usr/bin:/bin',
      lang: 'en_US.UTF-8', helper: { path: 'darwin-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
      check: { at: 1_700_000_000_500, ok: true }, seenAt: 1_700_000_000_500, logind: { kill: '', exclude: '', linger: '' }, git: '2.43.0',
    })
    expect(one(BETA17)).toEqual({
      did: 'c'.repeat(32), host: 'old.lan', port: 22, user: 'dev', label: 'Old', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash',
      shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
      check: { at: 1, ok: true }, seenAt: 1,
    })
  })
})
