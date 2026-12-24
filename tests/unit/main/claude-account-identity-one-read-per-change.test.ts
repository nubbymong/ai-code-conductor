// 2.1.3-beta.43 (OPT40 PR 5): the identity watch reads and parses an account's identity file once for each change,
// whatever the number of sessions on the account, off the synchronous path. A reading answers only while a fresh stat
// (time and size) and the account's credential stamp are those it was read at; a read that failed is not kept; and the
// capture at a launch reads the file itself.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

/** Every read of a file named .claude.json, by the way it was read; `fail` makes the next async one throw. */
const seen = vi.hoisted(() => ({ async: [] as string[], sync: [] as string[], fail: 0, stats: [] as string[], hold: null as null | Promise<void> }))
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('fs', async (orig) => {
  const real = await orig<typeof import('fs')>()
  const isIdentity = (p: unknown): boolean => String(p).endsWith('.claude.json')
  const promises = {
    ...real.promises,
    stat: (async (p: fs.PathLike, ...rest: unknown[]) => {
      if (isIdentity(p)) seen.stats.push(String(p))
      return (real.promises.stat as (...a: unknown[]) => Promise<fs.Stats>)(p, ...rest)
    }) as typeof real.promises.stat,
    readFile: (async (p: fs.PathLike, ...rest: unknown[]) => {
      if (isIdentity(p)) {
        seen.async.push(String(p))
        if (seen.hold) await seen.hold
        if (seen.fail > 0) { seen.fail--; throw new Error('EBUSY') }
      }
      return (real.promises.readFile as (...a: unknown[]) => Promise<string>)(p, ...rest)
    }) as typeof real.promises.readFile,
  }
  const readFileSync = ((p: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (isIdentity(p)) seen.sync.push(String(p))
    return (real.readFileSync as (...a: unknown[]) => string)(p, ...rest)
  }) as typeof real.readFileSync
  return { ...real, default: { ...real, readFileSync, promises }, readFileSync, promises }
})

import { _setRootsForTest, getProfileConfigDir } from '../../../src/main/account-profiles'
import * as identity from '../../../src/main/claude-account-identity'
import { openSession, closeSessionKeys, markTabClosed } from '../../../src/main/sessions/session-directory'

const IDS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7']
let root: string

const fileOf = (profile: string): string => path.join(getProfileConfigDir(profile), '.claude.json')
/** Writes the profile's identity file with its time set, so a test chooses what a stat can tell apart. */
function write(profile: string, email: string, atSec: number, pad = ''): void {
  fs.mkdirSync(getProfileConfigDir(profile), { recursive: true })
  fs.writeFileSync(fileOf(profile), JSON.stringify({ oauthAccount: { emailAddress: email }, pad }))
  fs.utimesSync(fileOf(profile), atSec, atSec)
}
function signIn(profile: string, atSec: number): void {
  const dir = path.join(getProfileConfigDir(profile), '.claude')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.credentials.json'), '{}')
  fs.utimesSync(path.join(dir, '.credentials.json'), atSec, atSec)
}
function run(id: string, profile: string): void {
  identity.captureClaudeAccount(id, profile)
  identity.startWatchingAccountIdentity(id, profile)
}
const poll = (): Promise<void> => identity.recheckAllAsync()
const emails = (ids: string[]): Array<string | null> => ids.map((id) => identity.getClaudeAccount(id))
const forget = (): void => { seen.async.length = 0; seen.sync.length = 0; seen.stats.length = 0 }

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'identity-reads-'))
  _setRootsForTest({ resourcesDir: path.join(root, 'resources'), sharedRoot: path.join(root, '.claude') })
  identity._resetClaudeAccounts()
  seen.fail = 0
  seen.hold = null
  for (const id of IDS) openSession(id)
  forget()
})
afterEach(() => {
  identity._resetClaudeAccounts()
  for (const id of IDS) { closeSessionKeys(id); markTabClosed(id) }
  _setRootsForTest(null)
  fs.rmSync(root, { recursive: true, force: true })
})

describe('one read of an account\'s identity file for each change', () => {
  it('eight sessions on one account: one change is one read, one stat a poll, and reaches all eight in that poll', async () => {
    write('p1', 'old@x.test', 1_000_000)
    for (const id of IDS) run(id, 'p1')
    await poll()
    forget()

    write('p1', 'new@x.test', 2_000_000)
    await poll()
    expect(seen.async).toHaveLength(1)
    expect(seen.sync).toHaveLength(0)
    expect(seen.stats).toHaveLength(1)
    expect(emails(IDS)).toEqual(IDS.map(() => 'new@x.test'))
  })

  it('nothing changed: no read at all, however many polls', async () => {
    write('p1', 'old@x.test', 1_000_000)
    for (const id of IDS) run(id, 'p1')
    await poll()
    forget()
    await poll(); await poll(); await poll()
    expect(seen.async).toHaveLength(0)
    expect(seen.sync).toHaveLength(0)
  })

  it('a change of size alone, at the same time, is read', async () => {
    write('p1', 'old@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    forget()
    write('p1', 'longer-address@x.test', 1_000_000)
    await poll()
    expect(seen.async).toHaveLength(1)
    expect(emails(['s0'])).toEqual(['longer-address@x.test'])
  })

  it('the same time and size after the sign-in moved: read again', async () => {
    write('p1', 'aaa@x.test', 1_000_000)
    signIn('p1', 1_000_000)
    run('s0', 'p1')
    await poll()
    forget()
    write('p1', 'bbb@x.test', 1_000_000)
    await poll()
    expect(seen.async, 'nothing tells the file apart yet').toHaveLength(0)
    signIn('p1', 2_000_000)
    await poll()
    expect(seen.async).toHaveLength(1)
    expect(emails(['s0'])).toEqual(['bbb@x.test'])
  })

  it('a read that failed is not kept: the next poll reads again', async () => {
    write('p1', 'old@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    forget()
    write('p1', 'new@x.test', 2_000_000)
    seen.fail = 1
    await poll()
    expect(emails(['s0'])).toEqual(['old@x.test'])
    await poll()
    expect(seen.async).toHaveLength(2)
    expect(emails(['s0'])).toEqual(['new@x.test'])
  })

  it('a file half written is not kept either', async () => {
    write('p1', 'old@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    fs.writeFileSync(fileOf('p1'), '{"oauthAccount":{"emailAddr')
    fs.utimesSync(fileOf('p1'), 2_000_000, 2_000_000)
    forget()
    await poll(); await poll()
    expect(seen.async).toHaveLength(2)
    expect(emails(['s0'])).toEqual(['old@x.test'])
  })

  it('a file that names no account is kept: it is not read again until it moves', async () => {
    write('p1', 'old@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    fs.writeFileSync(fileOf('p1'), '{}')
    fs.utimesSync(fileOf('p1'), 2_000_000, 2_000_000)
    forget()
    await poll(); await poll()
    expect(seen.async).toHaveLength(1)
  })

  it('an account no session is on any more drops its reading, and so does a file that is gone', async () => {
    write('p1', 'aaa@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    identity.stopWatchingAccountIdentity('s0')
    identity.forgetClaudeAccountCapture('s0')
    write('p1', 'bbb@x.test', 1_000_000)
    run('s1', 'p1')
    forget()
    await poll()
    expect(seen.async, 'read afresh for the new watch').toHaveLength(1)

    fs.rmSync(fileOf('p1'))
    await poll()
    write('p1', 'ccc@x.test', 1_000_000)
    forget()
    await poll()
    expect(seen.async, 'the same time and size as before it went: read all the same').toHaveLength(1)
    expect(emails(['s1'])).toEqual(['ccc@x.test'])
  })

  it('the last session of an account that goes while its file is being read leaves no reading behind', async () => {
    write('p1', 'one@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    forget()
    write('p1', 'two@x.test', 2_000_000)
    let release!: () => void
    seen.hold = new Promise<void>((r) => { release = r })
    const going = poll()
    for (let i = 0; i < 2000 && !seen.async.includes(fileOf('p1')); i++) await new Promise((r) => setTimeout(r, 1))
    expect(seen.async, 'the poll is inside its read').toContain(fileOf('p1'))
    identity.stopWatchingAccountIdentity('s0')
    identity.forgetClaudeAccountCapture('s0')
    seen.hold = null
    release()
    await going
    run('s1', 'p1')
    forget()
    await poll()
    expect(seen.async, 'nothing was kept of the account: the new watch reads the file').toHaveLength(1)
  })

  it('a capture at a launch reads the file itself, never a kept reading', async () => {
    write('p1', 'aaa@x.test', 1_000_000)
    signIn('p1', 1_000_000)
    run('s0', 'p1')
    await poll()
    write('p1', 'bbb@x.test', 1_000_000)
    forget()
    run('s1', 'p1')
    expect(seen.sync).toHaveLength(1)
    expect(emails(['s1'])).toEqual(['bbb@x.test'])
  })

  it('two accounts never share a reading', async () => {
    write('p1', 'one@x.test', 1_000_000)
    write('p2', 'two@x.test', 1_000_000)
    run('s0', 'p1')
    run('s1', 'p2')
    await poll()
    forget()
    write('p1', 'eno@x.test', 2_000_000)
    write('p2', 'owt@x.test', 2_000_000)
    await poll()
    expect(seen.async).toHaveLength(2)
    expect(emails(['s0', 's1'])).toEqual(['eno@x.test', 'owt@x.test'])
  })

  it('the default account is read the same way', async () => {
    const file = path.join(root, '.claude.json')
    fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'old@x.test' } }))
    fs.utimesSync(file, 1_000_000, 1_000_000)
    for (const id of ['s0', 's1']) { identity.captureClaudeAccount(id, undefined); identity.startWatchingAccountIdentity(id, undefined) }
    await poll()
    forget()
    fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'new@x.test' } }))
    fs.utimesSync(file, 2_000_000, 2_000_000)
    await poll()
    expect(seen.async).toHaveLength(1)
    expect(emails(['s0', 's1'])).toEqual(['new@x.test', 'new@x.test'])
  })

  it('the default account: the same time and size after its sign-in moved is read again', async () => {
    const file = path.join(root, '.claude.json')
    const credentials = path.join(root, '.claude', '.credentials.json')
    const writeDefault = (email: string): void => {
      fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: email } }))
      fs.utimesSync(file, 1_000_000, 1_000_000)
    }
    const signInAt = (atSec: number): void => {
      fs.mkdirSync(path.dirname(credentials), { recursive: true })
      fs.writeFileSync(credentials, '{}')
      fs.utimesSync(credentials, atSec, atSec)
    }
    writeDefault('aaa@x.test')
    signInAt(1_000_000)
    identity.captureClaudeAccount('s0', undefined)
    identity.startWatchingAccountIdentity('s0', undefined)
    await poll()
    forget()
    writeDefault('bbb@x.test')
    await poll()
    expect(seen.async, 'nothing tells the file apart yet').toHaveLength(0)
    signInAt(2_000_000)
    await poll()
    expect(seen.async).toHaveLength(1)
    expect(emails(['s0'])).toEqual(['bbb@x.test'])
  })

  it('a session that moved to another account while the file was being read keeps the account it moved to', async () => {
    write('p1', 'one@x.test', 1_000_000)
    write('p2', 'two@x.test', 1_000_000)
    run('s0', 'p1')
    await poll()
    forget()   // the first poll's read is not the one waited for below
    write('p1', 'late@x.test', 2_000_000)
    let release!: () => void
    seen.hold = new Promise<void>((r) => { release = r })
    const going = poll()
    for (let i = 0; i < 2000 && !seen.async.includes(fileOf('p1')); i++) await new Promise((r) => setTimeout(r, 1))
    expect(seen.async, 'the poll is inside its read').toContain(fileOf('p1'))
    // Switch account: the same session id, restarted on the other account.
    identity.stopWatchingAccountIdentity('s0')
    run('s0', 'p2')
    seen.hold = null
    release()
    await going
    expect(emails(['s0'])).toEqual(['two@x.test'])
  })

  it('a session closed while the same poll is on another one is not looked at and gets no account back', async () => {
    write('p1', 'one@x.test', 1_000_000)
    write('p2', 'two@x.test', 1_000_000)
    run('s0', 'p1')
    run('s1', 'p2')
    await poll()
    forget()   // the first poll's reads are not the one waited for below
    write('p1', 'late@x.test', 2_000_000)
    write('p2', 'gone@x.test', 2_000_000)
    let release!: () => void
    seen.hold = new Promise<void>((r) => { release = r })
    const going = poll()
    for (let i = 0; i < 2000 && !seen.async.includes(fileOf('p1')); i++) await new Promise((r) => setTimeout(r, 1))
    expect(seen.async, 'the poll is inside its first read').toEqual([fileOf('p1')])
    identity.stopWatchingAccountIdentity('s1')
    identity.clearClaudeAccount('s1')   // the tab is closed: its account is let go of
    seen.hold = null
    release()
    await going
    expect(emails(['s0', 's1'])).toEqual(['late@x.test', null])
    expect(seen.async).toEqual([fileOf('p1')])
  })
})
