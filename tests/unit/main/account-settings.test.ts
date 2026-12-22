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
import { bringAccountSettings } from '../../../src/main/account-settings'
import { lastSettingsSanitiseFor, clearSettingsSanitise } from '../../../src/main/managed-launch-state'
import type { ProviderSettingsPart } from '../../../src/main/providers/core'

/** A program's settings, made up: a line per setting; a line that says `secret` is left out; `bad` is refused. */
const compose = vi.fn<ProviderSettingsPart['compose']>((user) => {
  if (user === null) return { text: null, leftOut: [], own: [] }
  if (user.startsWith('bad')) return { text: null, leftOut: [], own: [], refused: 'prefs.txt line 1 cannot be read' }
  const kept = user.split('\n').filter((l) => !l.startsWith('secret'))
  return { text: kept.join('\n'), leftOut: kept.length === user.split('\n').length ? [] : ['secret'], own: [] }
})
const part: ProviderSettingsPart = { file: 'prefs.txt', accountFolder: '.acct', whole: true, compose }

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

describe('a part the app does not write here', () => {
  it('leaves the account\'s file of a program that owns it exactly as it is, and reads neither file', () => {
    fs.writeFileSync(copy(), 'trust this folder')
    fs.writeFileSync(source(), 'model opus')
    const nothing = { whole: [], opened: [], lengths: [] }
    expect(readsOf(() => run({ ...part, whole: false }))).toEqual(nothing)
    expect(fs.readFileSync(copy(), 'utf8')).toBe('trust this folder')
    fs.rmSync(source())
    expect(readsOf(() => run({ ...part, whole: false }))).toEqual(nothing)
    expect(fs.readFileSync(copy(), 'utf8')).toBe('trust this folder')
    expect(compose).not.toHaveBeenCalled()
  })

  it('writes and removes nothing for a program with no registered part, and says so in the record', () => {
    // With no part the file's name is not known, so a copy from an earlier start stays as it is.
    fs.writeFileSync(source(), 'model opus')
    fs.writeFileSync(copy(), 'model sonnet')
    bringAccountSettings(undefined, userDir, home)
    expect(fs.readFileSync(copy(), 'utf8')).toBe('model sonnet')
    expect(record()).toEqual({ removed: [], refused: 'this account\'s program is not registered, so no settings copy was written' })
  })
})
