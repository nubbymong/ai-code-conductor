/**
 * The one way the user's own settings of a program reach an account (src/main/account-settings.ts, ADR-068), held
 * with a made-up program: the writer needs nothing beyond the part it is handed. The guards
 * that need a link (a redirected folder, a linked copy) are held through setupProfileLinks in
 * tests/wp1/managed-launch.test.ts, which plants links and so runs on GitHub only; nothing here makes one.
 *
 * Makes files under a temporary folder only.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bringAccountSettings, accountSettingsFindings } from '../../../src/main/account-settings'
const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logInfo: (line: string) => { logged.push(line) },
  logWarn: (line: string) => { logged.push(line) },
}))
import { lastSettingsSanitiseFor, clearSettingsSanitise } from '../../../src/main/managed-launch-state'
import type { ProviderSettingsPart } from '../../../src/main/providers/core'

/** A program's settings, made up: a line per setting; a line that says `secret` is left out; `bad` is refused. */
const compose = vi.fn<ProviderSettingsPart['compose']>((user) => {
  if (user === null) return { text: null, leftOut: [], own: [] }
  if (user.startsWith('bad')) return { text: null, leftOut: [], own: [], refused: 'prefs.txt line 1 cannot be read' }
  const kept = user.split('\n').filter((l) => !l.startsWith('secret'))
  return { text: kept.join('\n'), leftOut: kept.length === user.split('\n').length ? [] : ['secret'], own: [] }
})
const part: ProviderSettingsPart = { file: 'prefs.txt', accountFolder: '.acct', whole: true, choices: [], compose }

let tmp = ''
let userDir = ''
let home = ''
const source = (): string => path.join(userDir, 'prefs.txt')
const copy = (): string => path.join(home, '.acct', 'prefs.txt')
const record = () => lastSettingsSanitiseFor(home)
const run = (p: ProviderSettingsPart | undefined = part, from = userDir): void => bringAccountSettings(p, from, home)

/** What one call reads and opens: the paths read whole, the paths opened, and the length each chunk read asks for. */
function readsOf(call: () => void): { whole: unknown[]; opened: unknown[]; lengths: unknown[] } {
  const whole = vi.spyOn(fs, 'readFileSync')
  const opened = vi.spyOn(fs, 'openSync')
  const chunk = vi.spyOn(fs, 'readSync')
  try {
    call()
    return {
      whole: whole.mock.calls.map((c) => c[0]),
      opened: opened.mock.calls.map((c) => c[0]),
      lengths: chunk.mock.calls.map((c) => (c as unknown[])[3]),
    }
  } finally {
    whole.mockRestore()
    opened.mockRestore()
    chunk.mockRestore()
  }
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'account-settings-'))
  userDir = path.join(tmp, 'user')
  home = path.join(tmp, 'home')
  fs.mkdirSync(userDir, { recursive: true })
  fs.mkdirSync(path.join(home, '.acct'), { recursive: true })
  clearSettingsSanitise(home)
  compose.mockClear()
  own.mockClear()
  logged.length = 0
})
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

describe('a part whose account file is the app\'s copy', () => {
  it('writes what the program composes, leaves the user\'s file as it was, and records what was left out', () => {
    fs.writeFileSync(source(), 'model opus\nsecret token')
    run()
    expect(fs.readFileSync(copy(), 'utf8')).toBe('model opus')
    expect(fs.readFileSync(source(), 'utf8')).toBe('model opus\nsecret token')
    expect(record()).toEqual({ removed: ['secret'], refused: undefined })
    // The account's own file is not read for an app's copy.
    expect(compose).toHaveBeenCalledWith('model opus\nsecret token', null)
  })

  it('writes the copy again when it is the same: the rename is what breaks a hard link to the user\'s own file', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    const past = new Date('2020-01-01T00:00:00Z')
    fs.utimesSync(copy(), past, past)
    run()
    expect(fs.statSync(copy()).mtime.getTime()).toBeGreaterThan(past.getTime())
  })

  it('takes the copy away when the user\'s file is gone, and records that there was nothing to copy', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    fs.rmSync(source())
    run()
    expect(fs.existsSync(copy())).toBe(false)
    expect(record()).toEqual({ removed: [] })
  })

  it('takes a stale copy away when the program refuses the user\'s file, and keeps the program\'s words', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    fs.writeFileSync(source(), 'bad')
    run()
    expect(fs.existsSync(copy())).toBe(false)
    expect(record()).toEqual({ removed: [], refused: 'prefs.txt line 1 cannot be read' })
  })

  it('does not read more than the bound of a larger file, and takes a stale copy away', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    fs.writeFileSync(source(), 'x'.repeat(200 * 1024))
    compose.mockClear()
    // One descriptor and one read of at most the bound and one byte: a larger file is never read whole.
    expect(readsOf(() => run())).toEqual({ whole: [], opened: [source()], lengths: [128 * 1024 + 1] })
    expect(compose).not.toHaveBeenCalled()
    expect(fs.existsSync(copy())).toBe(false)
    expect(record()?.refused).toBe('shared prefs.txt is larger than 128 KB, so no copy was written')
  })

  it('records an unreadable file by its errno alone, never its path, and takes a stale copy away', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    fs.rmSync(source())
    fs.mkdirSync(source())
    run()
    expect(fs.existsSync(copy())).toBe(false)
    expect(record()?.refused).toMatch(/^shared prefs\.txt could not be read \([A-Z]+\)$/)
    expect(record()?.refused).not.toContain(tmp)
  })

  it('leaves the file alone when the account\'s copy and the user\'s file are one file, before it reads it', () => {
    // A user folder that is the account's own config folder: the check is before the first read, so an oversized
    // file is not "refused and removed", which would delete the user's own file.
    fs.writeFileSync(copy(), 'x'.repeat(200 * 1024))
    // Nothing is opened or read: a check after the read would delete the one file when it cannot be opened.
    expect(readsOf(() => run(part, path.join(home, '.acct')))).toEqual({ whole: [], opened: [], lengths: [] })
    expect(fs.existsSync(copy())).toBe(true)
    expect(compose).not.toHaveBeenCalled()
    expect(record()?.refused).toBe('the profile home resolves to the shared settings location, so no copy was written')
  })

  it.skipIf(process.platform === 'win32')('makes the copy readable by its owner alone', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    expect(fs.statSync(copy()).mode & 0o777).toBe(0o600)
  })
})

/** A program whose account file is its own: the app adds a line for each line of the user's it lacks, and takes the
 *  lines it added out when the user's file is gone. */
const own = vi.fn<ProviderSettingsPart['compose']>((user, account) => {
  if (user?.startsWith('bad')) return { text: null, leftOut: [], own: [], refused: 'line 1', refusedAt: { file: 'user', line: 1 } }
  if (user?.startsWith('throw')) throw new Error('could not parse near SECRETVALUE')
  const kept = (account ?? '').split('\n').filter((l) => l && !l.startsWith('brought '))
  const added = (user ?? '').split('\n').filter(Boolean).map((l) => `brought ${l}`)
  const text = [...kept, ...added].map((l) => `${l}\n`).join('')
  return { text: account === null && !text ? null : text, leftOut: added.length ? ['left'] : [], own: [], brought: added.length ? ['b'] : [] }
})
const ownPart: ProviderSettingsPart = { file: 'prefs.txt', accountFolder: '', whole: false, choices: [], compose: own }

describe('a part whose account file is the program\'s own', () => {
  const theirs = (): string => path.join(home, 'prefs.txt')
  const bring = (leftOut?: string[]) => bringAccountSettings(ownPart, userDir, home, leftOut)
  const ACCOUNT = 'mine 1\n'
  const account = (text: string | Buffer = ACCOUNT): void => { fs.writeFileSync(theirs(), text) }
  const holds = (): string => fs.readFileSync(theirs(), 'utf8')

  it('writes what the program composes from both files, and reports nothing', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    expect(bring()).toBeNull()
    expect(holds()).toBe('mine 1\nbrought a=1\n')
    expect(own).toHaveBeenCalledWith('a=1', ACCOUNT, [])
    expect(fs.readFileSync(source(), 'utf8')).toBe('a=1')
  })

  it('hands the program the choices the user turned off for the account', () => {
    fs.writeFileSync(source(), 'a=1')
    bring(['tools'])
    expect(own).toHaveBeenCalledWith('a=1', null, ['tools'])
  })

  it('takes out what it added once the user\'s own file is gone', () => {
    account('mine 1\nbrought a=1\n')
    bring()
    expect(holds()).toBe(ACCOUNT)
    expect(own).toHaveBeenCalledWith(null, 'mine 1\nbrought a=1\n', [])
  })

  it('makes no file where there is nothing to put in one', () => {
    bring()
    expect(fs.existsSync(theirs())).toBe(false)
  })

  it.each([
    ['refused by the program', Buffer.from('bad'), 'unreadable'],
    ['over the bound', Buffer.from('a'.repeat(129 * 1024)), 'too-large'],
    ['not UTF-8 in a comment', Buffer.from([0x61, 0x0a, 0x23, 0x20, 0xff, 0x0a]), 'unreadable'],
    ['one the program throws on', Buffer.from('throw'), 'unreadable'],
  ])('leaves the account\'s file as it is when the user\'s file is %s', (_what, bytes, why) => {
    fs.writeFileSync(source(), bytes)
    account()
    expect(bring()?.refused).toMatchObject({ file: 'user', why })
    expect(holds()).toBe(ACCOUNT)
    expect(logged.join('\n')).not.toContain('SECRETVALUE')
    expect(record()?.refused).toBeTruthy()
    expect(record()?.refused).not.toContain('SECRETVALUE')
  })

  it('copies no value of a file that is not UTF-8, and says at which line', () => {
    fs.writeFileSync(source(), Buffer.from([0x61, 0x0a, 0x23, 0x20, 0xff, 0x0a]))
    expect(bring()?.refused).toEqual({ file: 'user', why: 'unreadable', line: 2 })
    expect(own).not.toHaveBeenCalled()
    expect(fs.existsSync(theirs())).toBe(false)
  })

  it('leaves an account file that is not UTF-8, or too large, as it is', () => {
    fs.writeFileSync(source(), 'a=1')
    for (const [bytes, why] of [[Buffer.from([0x6d, 0x0a, 0xff]), 'unreadable'], [Buffer.alloc(1024 * 1024 + 1, 0x61), 'too-large']] as const) {
      account(bytes)
      expect(bring()?.refused).toMatchObject({ file: 'account', why })
      expect(fs.readFileSync(theirs()).equals(bytes)).toBe(true)
    }
    expect(own).not.toHaveBeenCalled()
  })

  it('writes nothing when the account\'s file changed since it was read, and says so once', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    own.mockImplementationOnce((user, was) => {
      fs.writeFileSync(theirs(), 'written by the program\n')
      return { text: `${was}brought ${user}\n`, leftOut: [], own: [] }
    })
    bring()
    expect(holds()).toBe('written by the program\n')
    expect(logged.filter((l) => l.includes('changed'))).toHaveLength(1)
  })

  it('says in its line which entries went with what the account had set on them', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    own.mockImplementationOnce(() => ({ text: 'mine 1\n', leftOut: [], own: [], tookOwn: ['gadget'] }))
    account('mine 1\nbrought gadget\n')
    bring()
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain('went with this account\'s own settings (one switched off stays off when it returns): gadget')
    bring()
    expect(logged[1] ?? '').not.toContain('gadget')
  })

  it('logs one line for a change, by names only, and none at the next start', () => {
    fs.writeFileSync(source(), 'a=SECRETVALUE')
    account()
    bring()
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain('left')
    expect(logged[0]).not.toContain('SECRETVALUE')
    bring()
    expect(logged).toHaveLength(1)
  })

  it('says what stays out, or stays the account\'s own, when it changes, written or not, and once', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    const start = (leftOut: string[], mine: string[] = [], unloadable?: string[]) => {
      own.mockImplementationOnce(() => ({ text: null, leftOut, own: mine, ...(unloadable ? { unloadable } : {}) }))
      bring()
      return logged.length
    }
    expect(start(['model_provider'])).toBe(1)
    expect(logged[0]).toContain('left out model_provider')
    expect(start(['model_provider'])).toBe(1)
    expect(start(['model_provider', 'features.hooks'])).toBe(2)
    expect(logged[1]).toContain('features.hooks')
    expect(start(['model_provider', 'features.hooks'])).toBe(2)
    expect(start(['model_provider', 'features.hooks'], ['approval_policy'])).toBe(3)
    expect(logged[2]).toContain('kept the account\'s own approval_policy')
    expect(start([], [], ['lost'])).toBe(4)
    expect(logged[3]).toContain('lost')
    expect(start([])).toBe(4)
    expect(start(['model_provider'])).toBe(5)
    expect(holds()).toBe(ACCOUNT)
  })

  it('says a result that did not read back is the app\'s fault, and leaves the file as it was', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    own.mockImplementationOnce(() => ({ text: null, leftOut: [], own: [], refused: 'the merged settings did not read back', refusedAt: { file: 'result' } }))
    const outcome = bring()
    expect(holds()).toBe(ACCOUNT)
    expect(accountSettingsFindings(outcome, 'Prefs')).toEqual([{
      id: 'settings-copy-refused', severity: 'warning', title: 'Your own settings were not added',
      detail: 'The app could not combine your own Prefs settings on this computer with this account\'s, so this account\'s file was left as it was.',
      action: 'Your files need no change. Please report this fault.',
    }])
  })

  it('reports the entries the program says it can not load', () => {
    fs.writeFileSync(source(), 'a=1')
    own.mockImplementationOnce(() => ({ text: null, leftOut: [], own: [], unloadable: ['lost'] }))
    expect(bring()).toEqual({ unloadable: ['lost'] })
  })

  it.skipIf(process.platform === 'win32')('writes the file for its owner only', () => {
    fs.writeFileSync(source(), 'a=1')
    bring()
    expect(fs.statSync(theirs()).mode & 0o777).toBe(0o600)
  })

  it('leaves a file that is a link, and one that is the user\'s own file, exactly as they are', () => {
    fs.writeFileSync(source(), 'a=1')
    account()
    const real = fs.lstatSync
    const stat = vi.spyOn(fs, 'lstatSync').mockImplementation(((p: fs.PathLike, o?: fs.StatSyncOptions) =>
      String(p) === theirs() ? { isSymbolicLink: () => true } : real(p, o)) as typeof fs.lstatSync)
    try { bring() } finally { stat.mockRestore() }
    expect(holds()).toBe(ACCOUNT)
    bringAccountSettings(ownPart, home, home)
    expect(holds()).toBe(ACCOUNT)
    expect(own).not.toHaveBeenCalled()
  })
})

describe('a program that throws while composing the app\'s copy', () => {
  it('is a refusal with fixed words: the stale copy goes and the message is never logged', () => {
    fs.writeFileSync(source(), 'model opus')
    run()
    compose.mockImplementationOnce(() => { throw new Error('could not parse near SECRETVALUE') })
    run()
    expect(fs.existsSync(copy())).toBe(false)
    expect(record()?.refused).toContain('could not be read')
    expect(JSON.stringify([record(), logged])).not.toContain('SECRETVALUE')
  })
})

describe('a program with no settings part', () => {
  it('writes and removes nothing for a program with no registered part, and says so in the record', () => {
    // With no part the file's name is not known, so a copy from an earlier start stays as it is.
    fs.writeFileSync(source(), 'model opus')
    fs.writeFileSync(copy(), 'model sonnet')
    bringAccountSettings(undefined, userDir, home)
    expect(fs.readFileSync(copy(), 'utf8')).toBe('model sonnet')
    expect(record()).toEqual({ removed: [], refused: 'this account\'s program is not registered, so no settings copy was written' })
  })
})
