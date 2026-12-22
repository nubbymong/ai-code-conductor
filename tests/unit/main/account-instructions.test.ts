/**
 * The user's own instructions of a program reach an account the app added (#866, ADR-068), held with a made-up
 * program: the rule a Windows machine's account has (ADR-030). The guards that need a link are asked here with the
 * path checks answering as they would for one; nothing here makes a link.
 *
 * Makes files under a temporary folder only.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logInfo: (line: string) => { logged.push(line) },
  logWarn: (line: string) => { logged.push(line) },
}))
vi.mock('../../../src/main/path-checks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/path-checks')>()
  return { ...real, isLink: vi.fn(real.isLink), resolvesInsideDir: vi.fn(real.resolvesInsideDir) }
})
vi.mock('../../../src/main/atomic-write', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/atomic-write')>()
  return { ...real, atomicWriteFileSync: vi.fn(real.atomicWriteFileSync) }
})

import { bringAccountInstructions, bringSettingsAtStart } from '../../../src/main/account-settings'
import { accountSettingsFindingsFor, _resetManagedLaunchStateForTest } from '../../../src/main/managed-launch-state'
import { isLink, resolvesInsideDir } from '../../../src/main/path-checks'
import { atomicWriteFileSync } from '../../../src/main/atomic-write'
import type { ProviderSettingsPart } from '../../../src/main/providers/core'

const part: ProviderSettingsPart = {
  file: 'prefs.txt',
  accountFolder: '.acct',
  whole: false,
  choices: [],
  instructions: { file: 'RULES.md', readFirst: ['RULES.first.md'] },
  compose: () => ({ text: null, leftOut: [], own: [] }),
}

let tmp = ''
let userDir = ''
let home = ''
const mine = (name = 'RULES.md'): string => path.join(userDir, name)
const copy = (): string => path.join(home, '.acct', 'RULES.md')
const record = (): string => path.join(home, '.acct', '.aicc-copy.RULES.md')
const give = (text: string | Buffer, name = 'RULES.md'): void => fs.writeFileSync(mine(name), text)
const run = (p: ProviderSettingsPart = part) => bringAccountInstructions(p, userDir, home)
const held = (): string | null => (fs.existsSync(copy()) ? fs.readFileSync(copy(), 'utf8') : null)
const sha = (b: string | Buffer): string => createHash('sha256').update(b).digest('hex')
const written = (): string[] => vi.mocked(atomicWriteFileSync).mock.calls.map((c) => path.basename(c[0]))

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'account-instructions-'))
  userDir = path.join(tmp, 'user')
  home = path.join(tmp, 'home')
  fs.mkdirSync(userDir, { recursive: true })
  fs.mkdirSync(path.join(home, '.acct'), { recursive: true })
  _resetManagedLaunchStateForTest()
  logged.length = 0
  vi.mocked(atomicWriteFileSync).mockClear()
  vi.mocked(isLink).mockClear()
  vi.mocked(resolvesInsideDir).mockClear()
})
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

describe('a user\'s instructions file in an added account', () => {
  it('is copied byte for byte into an account that has none, with a record beside it', () => {
    // A byte-order mark, CRLF ends and a byte that is no UTF-8: copied as they are.
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('be brief\r\n'), Buffer.from([0xff]), Buffer.from('\n')])
    give(bytes)
    expect(run()).toBeNull()
    expect(fs.readFileSync(copy()).equals(bytes)).toBe(true)
    expect(fs.readFileSync(record(), 'utf8')).toBe(sha(bytes))
    expect(fs.readFileSync(mine()).equals(bytes)).toBe(true)
    expect(atomicWriteFileSync).toHaveBeenCalledWith(copy(), bytes, { mode: 0o600, stillWanted: expect.any(Function) })
    if (process.platform !== 'win32') {
      expect(fs.statSync(copy()).mode & 0o777).toBe(0o600)
      expect(fs.statSync(record()).mode & 0o777).toBe(0o600)
    }
  })

  it('follows the user\'s file while the account holds what the app wrote, and writes nothing when nothing changed', () => {
    give('one')
    run()
    vi.mocked(atomicWriteFileSync).mockClear()
    run()
    expect(written()).toEqual([])
    give('two')
    run()
    expect(held()).toBe('two')
    expect(fs.readFileSync(record(), 'utf8')).toBe(sha('two'))
    // And back again: what the app wrote is what it follows, whatever the user's text was before.
    give('one')
    run()
    expect(held()).toBe('one')
  })

  it('never touches a file that is the account\'s own, and says so once', () => {
    fs.writeFileSync(copy(), 'the account\'s own words')
    give('the user\'s words')
    run()
    run()
    expect(held()).toBe('the account\'s own words')
    expect(fs.existsSync(record())).toBe(false)
    expect(logged.filter((l) => l.includes('is this account\'s own'))).toHaveLength(1)
    give('new words')
    run()
    expect(held()).toBe('the account\'s own words')
    expect(logged.join('\n')).not.toContain('words')
  })

  it('leaves a copy the account changed from then on, and goes on leaving it', () => {
    give('one')
    run()
    fs.writeFileSync(copy(), 'one, and my own line')
    give('two')
    run()
    expect(held()).toBe('one, and my own line')
    fs.unlinkSync(mine())
    run()
    expect(held()).toBe('one, and my own line')
  })

  it('follows from then on a copy put there by hand that says the same', () => {
    give('the same words')
    fs.writeFileSync(copy(), 'the same words')
    run()
    expect(fs.readFileSync(record(), 'utf8')).toBe(sha('the same words'))
    give('changed words')
    run()
    expect(held()).toBe('changed words')
  })

  it('takes the copy and its record out when the user\'s file is gone, and writes it again when the account removed it', () => {
    give('one')
    run()
    fs.unlinkSync(copy())
    run()
    expect(held()).toBe('one')
    fs.unlinkSync(mine())
    expect(run()).toBeNull()
    expect(held()).toBeNull()
    expect(fs.existsSync(record())).toBe(false)
    expect(logged.at(-1)).toContain('taken out')
    // Nothing there, nothing to say.
    logged.length = 0
    run()
    expect(logged).toEqual([])
  })

  it('takes the first of the program\'s names that is a file with text, as the program reads its own folder', () => {
    give('the plain one')
    give('the override', 'RULES.first.md')
    run()
    expect(held()).toBe('the override')
    // Nothing but white space, of any kind the program counts as such: the next name.
    give(' \r\n\t\u2003\u0085\n', 'RULES.first.md')
    run()
    expect(held()).toBe('the plain one')
    // A folder by that name is no file.
    fs.unlinkSync(mine('RULES.first.md'))
    fs.mkdirSync(mine('RULES.first.md'))
    run()
    expect(held()).toBe('the plain one')
    // Neither holds text: the account is given nothing, and the copy goes.
    give('   \n')
    run()
    expect(held()).toBeNull()
    // The account's own file of the other name is never touched, and the program's own order in the account keeps it first.
    give('plain again')
    fs.writeFileSync(path.join(home, '.acct', 'RULES.first.md'), 'the account\'s override')
    run()
    expect(held()).toBe('plain again')
    expect(fs.readFileSync(path.join(home, '.acct', 'RULES.first.md'), 'utf8')).toBe('the account\'s override')
  })

  it('a program with no such file, or a part that answers none, is brought nothing', () => {
    give('one')
    expect(run({ ...part, instructions: null })).toBeNull()
    expect(held()).toBeNull()
    expect(written()).toEqual([])
  })

  it('a file over 128 KB, or one that cannot be read, is refused and leaves the account\'s as it was, said once', () => {
    give('one')
    run()
    give(Buffer.alloc(128 * 1024 + 1, 0x61))
    expect(run()).toEqual({ file: 'user', why: 'too-large' })
    expect(run()).toEqual({ file: 'user', why: 'too-large' })
    expect(held()).toBe('one')
    expect(logged.filter((l) => l.includes('larger than 128 KB'))).toHaveLength(1)
    // Exactly the bound is taken.
    give(Buffer.alloc(128 * 1024, 0x62))
    expect(run()).toBeNull()
    expect(held()).toHaveLength(128 * 1024)

    const open = fs.openSync
    const failing = vi.spyOn(fs, 'openSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === mine()) throw Object.assign(new Error(`EACCES: ${String(file)}`), { code: 'EACCES' })
      return (open as (...a: unknown[]) => number)(file, ...rest)
    }) as typeof fs.openSync)
    try {
      // The plain name cannot be read: there is no name after it, so it is said, and the account's stays as it was.
      expect(run()).toEqual({ file: 'user', why: 'unreadable' })
      expect(held()).toHaveLength(128 * 1024)
      expect(logged.join('\n')).not.toContain(tmp)
    } finally {
      failing.mockRestore()
    }
  })

  it('passes by a first name that cannot be read, as the program does, and says nothing of it on the account', () => {
    give('the plain one')
    give('the override', 'RULES.first.md')
    const open = fs.openSync
    const failing = vi.spyOn(fs, 'openSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === mine('RULES.first.md')) throw Object.assign(new Error(`EACCES: ${String(file)}`), { code: 'EACCES' })
      return (open as (...a: unknown[]) => number)(file, ...rest)
    }) as typeof fs.openSync)
    try {
      bringSettingsAtStart({ part, userHome: userDir, home, providerAccountId: 'acct-1', displayName: 'Prog', leftOut: [], settings: true })
    } finally {
      failing.mockRestore()
    }
    expect(held()).toBe('the plain one')
    expect(accountSettingsFindingsFor('acct-1')).toBeNull()
    expect(logged.join('\n')).toContain('passed by')
    expect(logged.join('\n')).not.toContain(tmp)
    expect(logged.join('\n')).not.toContain('the override')
  })

  it('leaves a folder at the account\'s file as it is', () => {
    give('one')
    fs.mkdirSync(copy())
    expect(run()).toBeNull()
    expect(fs.statSync(copy()).isDirectory()).toBe(true)
    expect(fs.existsSync(record())).toBe(false)
  })

  it('writes nothing into the user\'s own folder where the account\'s folder is that folder, whichever name is there', () => {
    for (const name of ['RULES.first.md', 'RULES.md']) {
      const one = fs.mkdtempSync(path.join(tmp, 'one-'))
      fs.writeFileSync(path.join(one, name), 'words')
      expect(bringAccountInstructions({ ...part, accountFolder: '' }, one, one), name).toBeNull()
      // No new file and no record.
      expect(fs.readdirSync(one), name).toEqual([name])
    }
    expect(written()).toEqual([])
  })

  /** Runs `during` with `look` asked at the last look before a change: the second time the account's file is looked at. */
  function atLastLook(look: () => boolean, during: () => void): void {
    const real = vi.mocked(isLink).getMockImplementation()!
    let looks = 0
    vi.mocked(isLink).mockImplementation((p) => (p === copy() && ++looks === 2 ? look() : real(p)))
    try {
      during()
    } finally {
      vi.mocked(isLink).mockImplementation(real)
    }
  }

  it('takes the copy out only while it is still what was read', () => {
    give('one')
    run()
    fs.unlinkSync(mine())
    atLastLook(() => { fs.writeFileSync(copy(), 'the program wrote this meanwhile'); return false }, () => { expect(run()).toBeNull() })
    expect(held()).toBe('the program wrote this meanwhile')
    expect(fs.existsSync(record())).toBe(true)
  })

  it('changes nothing where the account\'s file became a link after it was read', () => {
    give('one')
    run()
    give('two')
    atLastLook(() => true, () => { run() })
    expect(held()).toBe('one')
    fs.unlinkSync(mine())
    atLastLook(() => true, () => { run() })
    expect(held()).toBe('one')
  })

  it('does not believe a record that is a link', () => {
    give('one')
    run()
    give('two')
    const real = vi.mocked(isLink).getMockImplementation()!
    vi.mocked(isLink).mockImplementation((p) => (p === record() ? true : real(p)))
    try {
      expect(run()).toBeNull()
    } finally {
      vi.mocked(isLink).mockImplementation(real)
    }
    // With no record it believes, a copy that is not the user's file is the account's own.
    expect(held()).toBe('one')
  })

  it('opens each file it reads without waiting, where the system has a flag for that', () => {
    give('one')
    run()
    const spy = vi.spyOn(fs, 'openSync')
    let reads: unknown[][] = []
    try {
      run()
      reads = spy.mock.calls.filter(([file]) => [mine(), mine('RULES.first.md'), record(), copy()].includes(String(file)))
    } finally {
      spy.mockRestore()
    }
    expect(reads).toHaveLength(4)
    for (const [file, flags] of reads) expect(flags, String(file)).toBe(fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0))
  })

  it('writes and removes nothing where the account\'s file is a link, or resolves outside the account', () => {
    fs.writeFileSync(copy(), 'held')
    fs.writeFileSync(record(), sha('held'))
    give('one')
    vi.mocked(isLink).mockImplementationOnce(() => true)
    expect(run()).toBeNull()
    expect(held()).toBe('held')
    vi.mocked(resolvesInsideDir).mockImplementationOnce(() => false)
    expect(run()).toBeNull()
    expect(held()).toBe('held')
    fs.unlinkSync(mine())
    vi.mocked(isLink).mockImplementationOnce(() => true)
    run()
    expect(held()).toBe('held')
    expect(logged.some((l) => l.includes('is a link'))).toBe(true)
    expect(logged.some((l) => l.includes('outside its own home'))).toBe(true)
  })

  it('writes only while the account\'s file is still what was read', () => {
    give('one')
    run()
    const real = vi.mocked(atomicWriteFileSync).getMockImplementation()!
    vi.mocked(atomicWriteFileSync).mockImplementationOnce((file, data, opts) => {
      fs.writeFileSync(file, 'the program wrote this meanwhile')
      return real(file, data, opts)
    })
    give('two')
    expect(run()).toBeNull()
    expect(held()).toBe('the program wrote this meanwhile')
    expect(fs.readFileSync(record(), 'utf8')).toBe(sha('one'))
    expect(fs.readdirSync(path.join(home, '.acct')).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  /** Runs `during` with the record's write refused, after `first` when given. */
  function withNoRecord<R>(during: () => R, first?: () => void): R {
    const real = vi.mocked(atomicWriteFileSync).getMockImplementation()!
    vi.mocked(atomicWriteFileSync).mockImplementation((file, data, opts) => {
      if (file !== record()) return real(file, data, opts)
      first?.()
      throw Object.assign(new Error('EPERM: secret-path'), { code: 'EPERM' })
    })
    try {
      return during()
    } finally {
      vi.mocked(atomicWriteFileSync).mockImplementation(real)
    }
  }

  it('takes a new copy out again when its record cannot be written, so the next start brings the file as it is then', () => {
    give('one')
    expect(withNoRecord(() => run())).toEqual({ file: 'user', why: 'not-written' })
    expect(held()).toBeNull()
    expect(logged.join('\n')).not.toContain('secret-path')
    give('two')
    expect(run()).toBeNull()
    expect(held()).toBe('two')
  })

  it('leaves what it did not write just now when the record cannot be written', () => {
    // A copy the account changed between its write and the record's.
    give('one')
    expect(withNoRecord(() => run(), () => fs.writeFileSync(copy(), 'the account changed it'))).toEqual({ file: 'user', why: 'not-written' })
    expect(held()).toBe('the account changed it')
    // A copy that was there already and says the same: it stays, and nothing was left unwritten.
    fs.writeFileSync(copy(), 'one')
    expect(withNoRecord(() => run())).toBeNull()
    expect(held()).toBe('one')
    expect(fs.existsSync(record())).toBe(false)
  })

  it('a write that fails is a refusal, never a throw', () => {
    give('one')
    vi.mocked(atomicWriteFileSync).mockImplementationOnce(() => { throw Object.assign(new Error('ENOSPC: secret-path'), { code: 'ENOSPC' }) })
    expect(run()).toEqual({ file: 'user', why: 'not-written' })
    expect(logged.join('\n')).toContain('ENOSPC')
    expect(logged.join('\n')).not.toContain('secret-path')
  })
})

describe('at a start: the account\'s line', () => {
  const at = (): void => bringSettingsAtStart({ part, userHome: userDir, home, providerAccountId: 'acct-1', displayName: 'Prog', leftOut: [], settings: true })

  /** A start with settings to write, while nothing can be written to the account's files named in `full`. */
  const startWhileFull = (...full: string[]): void => {
    fs.writeFileSync(path.join(userDir, 'prefs.txt'), 'k')
    const writes: ProviderSettingsPart = { ...part, compose: () => ({ text: 'composed', leftOut: [], own: [] }) }
    const real = vi.mocked(atomicWriteFileSync).getMockImplementation()!
    vi.mocked(atomicWriteFileSync).mockImplementation((file, data, opts) => {
      if (full.includes(path.basename(file))) throw Object.assign(new Error('no'), { code: 'ENOSPC' })
      return real(file, data, opts)
    })
    try {
      bringSettingsAtStart({ part: writes, userHome: userDir, home, providerAccountId: 'acct-1', displayName: 'Prog', leftOut: [], settings: true })
    } finally {
      vi.mocked(atomicWriteFileSync).mockImplementation(real)
    }
  }
  const ids = (): string[] => accountSettingsFindingsFor('acct-1')?.findings.map((f) => f.id) ?? []

  it('brings the instructions also where the settings file cannot be written', () => {
    give('one')
    expect(() => startWhileFull('prefs.txt')).toThrow()
    expect(held()).toBe('one')
  })

  it('says the instructions were not added also where the settings write throws', () => {
    give('one')
    expect(() => startWhileFull('prefs.txt', 'RULES.md')).toThrow()
    expect(ids()).toEqual(['instructions-copy-refused'])
  })

  it('takes an old line about the instructions away also where the settings write throws', () => {
    give('one')
    vi.mocked(atomicWriteFileSync).mockImplementationOnce(() => { throw Object.assign(new Error('no'), { code: 'EPERM' }) })
    at()
    expect(ids()).toEqual(['instructions-copy-refused'])
    expect(() => startWhileFull('prefs.txt')).toThrow()
    expect(held()).toBe('one')
    expect(ids()).toEqual([])
  })

  it('says it beside the settings line, in fixed words, and takes it away when a start brings it', () => {
    give(Buffer.alloc(128 * 1024 + 1, 0x61))
    fs.writeFileSync(path.join(userDir, 'prefs.txt'), Buffer.alloc(128 * 1024 + 1, 0x61))
    at()
    const lines = accountSettingsFindingsFor('acct-1')!.findings
    expect(lines.map((f) => f.id)).toEqual(['settings-copy-refused', 'instructions-copy-refused'])
    expect(lines[1]).toEqual({
      id: 'instructions-copy-refused', severity: 'warning', title: 'Your own instructions were not added',
      detail: 'Your own Prog instructions on this computer are larger than 128 KB, so nothing from them was added at this start.',
      action: 'Make the file smaller, then restart the session.',
    })
    fs.unlinkSync(path.join(userDir, 'prefs.txt'))
    give('short')
    at()
    expect(accountSettingsFindingsFor('acct-1')).toBeNull()
    expect(held()).toBe('short')
  })

  it('words the other refusals: one the app cannot read, and one it cannot write', () => {
    fs.mkdirSync(mine('RULES.first.md'))
    give('the plain one')
    vi.mocked(atomicWriteFileSync).mockImplementationOnce(() => { throw Object.assign(new Error('no'), { code: 'EPERM' }) })
    at()
    expect(accountSettingsFindingsFor('acct-1')!.findings).toEqual([{
      id: 'instructions-copy-refused', severity: 'warning', title: 'Your own instructions were not added',
      detail: 'The app could not write your own Prog instructions into this account on this computer.',
      action: 'Restart the session to try again.',
    }])
    const open = fs.openSync
    const failing = vi.spyOn(fs, 'openSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === mine()) throw Object.assign(new Error('no'), { code: 'EACCES' })
      return (open as (...a: unknown[]) => number)(file, ...rest)
    }) as typeof fs.openSync)
    try {
      at()
    } finally {
      failing.mockRestore()
    }
    expect(accountSettingsFindingsFor('acct-1')!.findings[0].detail)
      .toBe('Your own Prog instructions on this computer could not be read, so nothing from them was added at this start.')
    expect(accountSettingsFindingsFor('acct-1')!.findings[0].action).toBe('Check the file, then restart the session.')
  })

  it('says a copy it could not take out as that, not as a write that failed', () => {
    give('one')
    at()
    fs.unlinkSync(mine())
    const rm = fs.rmSync
    const failing = vi.spyOn(fs, 'rmSync').mockImplementation(((file: fs.PathLike, opts?: fs.RmOptions) => {
      if (String(file) === copy()) throw Object.assign(new Error('EPERM: secret-path'), { code: 'EPERM' })
      rm(file, opts)
    }) as typeof fs.rmSync)
    try {
      expect(run()).toEqual({ file: 'account', why: 'not-removed' })
      logged.length = 0
      at()
    } finally {
      failing.mockRestore()
    }
    expect(held()).toBe('one')
    expect(accountSettingsFindingsFor('acct-1')!.findings).toEqual([{
      id: 'instructions-copy-left', severity: 'warning', title: 'Old instructions were not removed',
      detail: 'Your own Prog instructions are gone. The app could not take its copy out of this account on this computer. Prog still follows it there.',
      action: 'Restart the session to try again.',
    }])
    expect(logged.join('\n')).not.toContain('could not be written')
    expect(logged.join('\n')).not.toContain('secret-path')
    // The copy cannot be read just then, with yours gone: the account may have made it its own since, so the app cannot
    // tell, and does not say that its copy was not removed.
    const open = fs.openSync
    const unread = vi.spyOn(fs, 'openSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === copy()) throw Object.assign(new Error('EBUSY: secret-path'), { code: 'EBUSY' })
      return (open as (...a: unknown[]) => number)(file, ...rest)
    }) as typeof fs.openSync)
    try {
      expect(run()).toEqual({ file: 'account', why: 'not-checked' })
      at()
    } finally {
      unread.mockRestore()
    }
    expect(accountSettingsFindingsFor('acct-1')!.findings).toEqual([{
      id: 'instructions-copy-unchecked', severity: 'warning', title: 'Old instructions could not be checked',
      detail: 'Your own Prog instructions are gone. This account\'s Prog instructions on this computer could not be read, so the app could not tell whether its copy is still there. If it is, Prog still follows it.',
      action: 'Restart the session to try again.',
    }])
    expect(logged.join('\n')).not.toContain('secret-path')
    // The next run takes it out, and the line with it, a run that takes no settings too.
    bringSettingsAtStart({ part, userHome: userDir, home, providerAccountId: 'acct-1', displayName: 'Prog', leftOut: [], settings: false })
    expect(held()).toBeNull()
    expect(ids()).toEqual([])
  })

  it('a run that takes no settings, and takes the old copy out, takes its line away too', () => {
    give('one')
    at()
    fs.unlinkSync(mine())
    const rm = fs.rmSync
    const failing = vi.spyOn(fs, 'rmSync').mockImplementation(((file: fs.PathLike, opts?: fs.RmOptions) => {
      if (String(file) === copy()) throw Object.assign(new Error('no'), { code: 'EPERM' })
      rm(file, opts)
    }) as typeof fs.rmSync)
    try {
      at()
    } finally {
      failing.mockRestore()
    }
    expect(ids()).toEqual(['instructions-copy-left'])
    bringSettingsAtStart({ part, userHome: userDir, home, providerAccountId: 'acct-1', displayName: 'Prog', leftOut: [], settings: false })
    expect(held()).toBeNull()
    expect(ids()).toEqual([])
  })

  it('names the account\'s file when that is the one the app cannot read, and only where there was something to bring', () => {
    give('one')
    fs.writeFileSync(copy(), 'the account\'s')
    const open = fs.openSync
    const failing = vi.spyOn(fs, 'openSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === copy()) throw Object.assign(new Error('no'), { code: 'EACCES' })
      return (open as (...a: unknown[]) => number)(file, ...rest)
    }) as typeof fs.openSync)
    try {
      at()
      expect(accountSettingsFindingsFor('acct-1')!.findings[0]).toMatchObject({
        detail: 'This account\'s Prog instructions on this computer could not be read, so your own were not added.',
        action: 'Check the file, then restart the session.',
      })
      fs.unlinkSync(mine())
      at()
      expect(accountSettingsFindingsFor('acct-1')).toBeNull()
    } finally {
      failing.mockRestore()
    }
    expect(fs.readFileSync(copy(), 'utf8')).toBe('the account\'s')
  })
})
