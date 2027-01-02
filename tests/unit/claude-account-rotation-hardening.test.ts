// After a mid-session token rotation the account's identity copy (name, email,
// Claude Code state, never the sign-in) is refreshed, from the identity poll's
// 5 s timer. That backup used to prove the
// folder owner-only on the MAIN thread (writeCanonicalIdentity ->
// hardenCredentialDir -> icacls), and on 15 Dec 2026 the start of icacls held
// the window 22.9 s while the drive did not answer. The follower now asks the
// proof off the thread FIRST and writes only into a folder it proved.
//
// What these cases hold it to:
//   - the proof is asked before the backup, off the main thread, and the
//     backup runs only after it answers true (no icacls on the main thread);
//   - a folder not proven: nothing is written, the next poll asks again, three
//     polls, then not before ten minutes, and it is said once;
//   - the credential moved while the proof ran: no backup then, armed again,
//     and the settled rule still holds (a change is backed up only when the
//     same stamp is seen at the poll after it);
//   - two sessions on one profile make one proof per poll;
//   - a watch that ended while the proof ran writes nothing; a proof that
//     never answers does not hold the poll past 30 s;
//   - the e-mail guard still refuses another account's sign-in;
//   - a proof that lapses between the proof and the backup (the stamp is read
//     again in between, and a stall can make that last as long as the proof's
//     ten minutes) gives no backup that poll, and the backup's own check never
//     starts icacls from the timer;
//   - an account name icacls cannot take: the folder is hardened by SID off
//     the main thread like any other, and the follower goes on to the
//     backup's own owner-only check whether or not a read could show it.
//
// Host-safe: icacls and whoami are a fake in memory (`node:child_process` is
// mocked, and every other program start throws); no access list on this
// machine is read or written. The real-ACL twin is
// tests/unit/main/claude-account-rotation-r2.test.ts (VM and CI only).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as cp from 'node:child_process'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

const h = vi.hoisted(() => ({
  /** Set: the pure cases, where the profile home is this folder and the proof and the backup are the test's own. */
  home: '' as string,
  prove: null as null | ((id: string) => Promise<boolean>),
  backup: null as null | ((id: string) => void),
  /** Set: the answer credentialDirHardeningStartsIcacls gives the follower (the proof lapsed, true). Null: false while the proof is the test's own, else the real memo's. */
  lapsed: null as null | boolean,
  warns: [] as string[],
  /** The fake icacls: the folders it knows, by lower-cased resolved path, and every run, in order. */
  folders: new Map<string, { entries: string[] }>(),
  calls: [] as Array<{ kind: 'sync' | 'async' | 'thread'; program: string; target: string; read: boolean }>,
  onAsync: null as null | (() => void),
  /** The pure cases' stand-in for the off-thread backup: what it answers instead of 'done' ('lost': its save was lost). */
  outcome: null as null | 'later' | 'unanswered' | 'lost',
  /** What the stand-in handed over (the watch went on) and what it did not (the watch had ended). */
  handedOver: 0,
  unconfirmed: 0,
  /** Set while the test's stand-in for the file thread starts a program: the fake records the start as the thread's. */
  onThread: false,
  /** Folders under here are known to the fake. */
  base: '',
}))

const ME = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
const keyOf = (p: string) => path.win32.resolve(p).toLowerCase()
const ownerOnly = (): string[] => [`(A;OICI;FA;;;${ME})`, '(A;OICI;FA;;;SY)']
const inherited = (): string[] => ['(A;OICIID;0x1200a9;;;BU)', '(A;OICIID;0x1301bf;;;AU)']

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const fail = (status: number) => Object.assign(new Error(`icacls exit ${status}`), { status, code: status })
  const run = (kind0: 'sync' | 'async', file: unknown, args: unknown): string => {
    const kind = h.onThread ? 'thread' as const : kind0
    const program = typeof file === 'string' ? nodePath.win32.basename(file).toLowerCase() : ''
    if (program === 'whoami.exe') {
      h.calls.push({ kind, program, target: '', read: false })
      return `"testdom\\dev","${ME}"\r\n`
    }
    if (program !== 'icacls.exe' || !Array.isArray(args)) throw new Error(`no process in this test: ${String(file)}`)
    const target = String(args[0])
    const ops = (args as string[]).slice(1)
    const read = ops[0] === '/save'
    h.calls.push({ kind, program, target, read })
    if (kind === 'async') h.onAsync?.()
    const key = nodePath.win32.resolve(target).toLowerCase()
    let f = h.folders.get(key)
    if (!f && h.base && key.startsWith(nodePath.win32.resolve(h.base).toLowerCase())) {
      f = { entries: inherited() }
      h.folders.set(key, f)
    }
    if (!f) throw fail(2)
    if (read) {
      nodeFs.writeFileSync(ops[1], Buffer.from(`${nodePath.win32.basename(target)}\r\nD:${f.entries.join('')}\r\n`, 'utf16le'))
      return ''
    }
    f.entries = [`(A;OICI;FA;;;${ME})`, '(A;OICI;FA;;;SY)']
    return ''
  }
  const execFileSync = vi.fn((file: unknown, args: unknown) => run('sync', file, args))
  const execFile = vi.fn((file: unknown, args: unknown, _opts: unknown, cb: (e: unknown, out?: string, err?: string) => void) => {
    let out = ''
    let err: unknown = null
    try { out = run('async', file, args) } catch (e) { err = e }
    setImmediate(() => cb(err, out, ''))
    return {} as import('node:child_process').ChildProcess
  })
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const stubs = { execFileSync, execFile, spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

vi.mock('../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/main/debug-logger')>()
  return { ...real, logWarn: (m: string) => { h.warns.push(m) }, logInfo: () => {}, logError: () => {} }
})

vi.mock('../../src/main/account-profiles', async (orig) => {
  const real = await orig<typeof import('../../src/main/account-profiles')>()
  return {
    ...real,
    getProfileConfigDir: (id: string) => (h.home ? h.home : real.getProfileConfigDir(id)),
    readProfileAccountEmail: (id: string) => (h.home ? 'same@account.test' : real.readProfileAccountEmail(id)),
    backupProfileHomeToCanonical: (id: string) => (h.backup ? h.backup(id) : real.backupProfileHomeToCanonical(id)),
    // The follower asks for the off-thread backup (FRZ40 pull request 2): the test's own stands in for it the same way.
    // It runs the follower's own `confirm` after its reads, as the real one does (review round, finding 2).
    backupProfileHomeToCanonicalOffThread: async (id: string, deps?: { confirm?: () => Promise<boolean>; lost?: () => void }) => {
      if (h.backup) {
        h.backup(id)
        if (deps?.confirm && !(await deps.confirm())) { h.unconfirmed++; return 'later' as const }
        if (h.outcome === 'lost') { deps?.lost?.(); return 'done' as const }
        if (h.outcome) return h.outcome
        h.handedOver++
        return 'done' as const
      }
      return real.backupProfileHomeToCanonicalOffThread(id, deps)
    },
    proveAccountIdentityFolder: (id: string) => (h.prove ? h.prove(id) : real.proveAccountIdentityFolder(id)),
    credentialDirHardeningStartsIcacls: (dir: string) => (h.lapsed !== null ? h.lapsed : h.prove ? false : real.credentialDirHardeningStartsIcacls(dir)),
  }
})

import {
  _setRootsForTest, _resetAclStateForTest, createProfile, upsertProfile, getProfileConfigDir, getAccountIdentityDir, backupProfileHomeToCanonical,
  proveAccountIdentityFolder, windowsAclPrincipals, backupProfileHomeToCanonicalOffThread, removeProfileIdentityCredentials,
  flushIdentitySavesAtQuit, _resetIdentitySavesForTest, _setIdentityProofForTest, safeTeardownProfile,
  removeStoredSignInCopies, _setCredentialFolderRuleForTest,
} from '../../src/main/account-profiles'
import type { SaveRequest } from '../../src/main/offthread-save'
import { runFileJob } from '../helpers/in-process-file-threads'
import * as identity from '../../src/main/claude-account-identity'
import { removeSnapshotSignIns } from '../../src/main/claude-backup'

const TEN_MINUTES = 10 * 60 * 1000
const savedDomain = process.env.USERDOMAIN
let clock = Date.now()
const poll = () => identity.recheckAllAsync()
const tick = () => new Promise<void>((r) => setImmediate(r))
/** Ticks until `seen` says so. The follower reads a real file stamp before it asks for a proof, and
 *  how long that read takes is the machine's business, so the wait is bounded by real time (about 5 s),
 *  not by a count of turns: a count of turns is over in a few milliseconds on a fast machine and can end
 *  before the file read has. Only for a case that fakes no clock (Date is the real one). The caller asserts
 *  after it. */
async function ticksUntil(seen: () => boolean, limitMs = 5_000): Promise<void> {
  const end = Date.now() + limitMs
  while (!seen() && Date.now() < end) await tick()
}

beforeEach(() => {
  h.home = ''
  h.prove = null
  h.backup = null
  h.lapsed = null
  h.warns.length = 0
  h.calls.length = 0
  h.folders.clear()
  h.onAsync = null
  h.onThread = false
  h.outcome = null
  h.handedOver = 0
  h.unconfirmed = 0
  process.env.USERDOMAIN = 'TESTDOM'
  vi.spyOn(os, 'userInfo').mockImplementation(() => ({ username: 'dev', uid: -1, gid: -1, shell: null, homedir: os.tmpdir() }))
  identity._resetForTest()
  _resetAclStateForTest()
})
afterEach(() => {
  identity._resetForTest()
  _setRootsForTest(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (savedDomain === undefined) delete process.env.USERDOMAIN
  else process.env.USERDOMAIN = savedDomain
})

// ---- the follower's rules, with the proof and the backup the test's own ----

describe('the rotation follower proves the identity folder before it backs up', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vitest-rot-harden-'))
  const credsDir = path.join(tmp, '.claude')
  const credsFile = path.join(credsDir, '.credentials.json')
  afterAll(() => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* best-effort */ } })

  /** A deterministic, strictly later mtime: coarse file system clocks could
   *  otherwise make two writes in one tick look like no change. */
  function writeCreds(refreshToken: string): void {
    fs.mkdirSync(credsDir, { recursive: true })
    fs.writeFileSync(credsFile, JSON.stringify({ claudeAiOauth: { accessToken: 'at', refreshToken } }))
    clock += 5000
    fs.utimesSync(credsFile, new Date(clock), new Date(clock))
  }

  /** The state just before the poll that may back up: the stamp seen, then seen moved. */
  async function armed(sessions: string[] = ['s1']): Promise<void> {
    h.home = tmp
    writeCreds('rt-1')
    for (const s of sessions) identity.startWatchingAccountIdentity(s, 'profile-aaa111')
    await poll() // the first look records the stamp
    writeCreds('rt-2') // the CLI rotated the refresh token
    await poll() // seen moving: armed, nothing asked
  }

  it('the proof is asked first, off the thread, and the backup runs only after it answers', async () => {
    const order: string[] = []
    let answer: (ok: boolean) => void = () => {}
    h.prove = (id) => { order.push(`prove ${id}`); return new Promise<boolean>((r) => { answer = r }) }
    h.backup = (id) => { order.push(`backup ${id}`) }
    await armed()
    expect(order, 'nothing is asked while the credential is still moving').toEqual([])

    const polling = poll() // the settled poll
    await ticksUntil(() => order.length > 0)
    expect(order, 'the proof is asked and the backup waits for it').toEqual(['prove profile-aaa111'])
    answer(true)
    await polling
    expect(order).toEqual(['prove profile-aaa111', 'backup profile-aaa111'])
  })

  it('a folder not proven gets no backup: asked again at each of the next three polls, then not before ten minutes, said once', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    let proven = false
    let asked = 0
    let backedUp = 0
    h.prove = async () => { asked++; return proven }
    h.backup = () => { backedUp++ }
    await armed()

    for (let i = 1; i <= 3; i++) {
      await poll()
      expect(asked, `poll ${i}`).toBe(i)
    }
    expect(backedUp, 'nothing was written into a folder that was not proven').toBe(0)
    await poll()
    await poll()
    expect(asked, 'after the third miss it is not asked at the poll\'s pace').toBe(3)
    vi.advanceTimersByTime(TEN_MINUTES - 1)
    await poll()
    expect(asked, 'one millisecond short of ten minutes').toBe(3)
    vi.advanceTimersByTime(1)
    proven = true
    await poll()
    expect(asked, 'ten minutes on').toBe(4)
    expect(backedUp, 'proven now: the backup the changed credential was waiting for').toBe(1)
    expect(h.warns.filter((w) => w === identity.ROTATION_PROOF_LOG), 'said once, in fixed words').toHaveLength(1)
  })

  it('a proof that answers false after misses is asked again once the ten minutes are over, and misses again at the same pace', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    let asked = 0
    h.prove = async () => { asked++; return false }
    h.backup = () => { throw new Error('nothing may be written') }
    await armed()
    for (let i = 0; i < 3; i++) await poll()
    vi.advanceTimersByTime(TEN_MINUTES)
    await poll()
    expect(asked).toBe(4)
    await poll()
    expect(asked, 'a miss after the limit holds it for ten minutes again').toBe(4)
  })

  it('the credential moved while the proof ran: no backup then, armed again, backed up only when the same stamp is seen at the poll after', async () => {
    let asked = 0
    let backedUp = 0
    h.prove = async () => {
      asked++
      if (asked === 1) writeCreds('rt-3') // the CLI rotated again while icacls ran
      return true
    }
    h.backup = () => { backedUp++ }
    await armed()

    await poll() // proves, then sees the stamp has moved
    expect(asked).toBe(1)
    expect(backedUp, 'a change is not backed up on the poll that first sees it').toBe(0)
    await poll() // the same stamp, settled
    expect(asked).toBe(2)
    expect(backedUp).toBe(1)
    await poll()
    expect(backedUp, 'one rotation, one backup').toBe(1)
  })

  it('a proof that lapsed while the credential was looked at again: no backup that poll and it stays armed; the next poll proves again and backs up', async () => {
    let asked = 0
    let backedUp = 0
    h.prove = async () => { asked++; return true }
    h.backup = () => { backedUp++ }
    await armed()

    h.lapsed = true // the ten minutes ran out between the proof and the backup
    await poll()
    expect(asked).toBe(1)
    expect(backedUp, 'the backup\'s own check would have started icacls from this timer').toBe(0)

    h.lapsed = false
    await poll()
    expect(asked, 'proved again at the next poll').toBe(2)
    expect(backedUp, 'and the backup the credential was waiting for').toBe(1)
    await poll()
    expect(backedUp, 'one rotation, one backup').toBe(1)
  })

  it('the credential moved while the backup read its files: the identity file is handed over all the same, and the moved sign-in is followed once it has settled', async () => {
    let reads = 0
    h.prove = async () => true
    // A /login or a rotation lands between the backup's reads (they are jobs, a stall apart).
    h.backup = () => { reads++; if (reads === 1) writeCreds('rt-3') }
    await armed()

    await poll() // proof, reads, hand-over: no sign-in goes with the identity file
    expect(reads).toBe(1)
    expect(h.unconfirmed).toBe(0)
    expect(h.handedOver).toBe(1)
    await poll() // the moved stamp is seen: armed again
    expect(h.handedOver).toBe(1)
    await poll() // the same stamp at the poll after: settled
    expect(h.handedOver).toBe(2)
    await poll()
    expect(h.handedOver, 'one change, one backup').toBe(2)
  })

  it('a watch that ended while the files were read hands nothing over', async () => {
    h.prove = async () => true
    h.backup = () => { identity.stopWatchingAccountIdentity('s1') }
    await armed()
    await poll()
    expect(h.handedOver).toBe(0)
    expect(h.unconfirmed).toBe(1)
  })

  it('a drive that did not answer a read: stays armed, and is asked again after a minute, not at every poll', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    let reads = 0
    h.prove = async () => true
    h.backup = () => { reads++ }
    h.outcome = 'unanswered'
    await armed()

    await poll()
    expect(reads).toBe(1)
    await poll()
    await poll()
    expect(reads, 'held for a minute: no read job at the poll\'s pace').toBe(1)
    vi.advanceTimersByTime(60_000 - 1)
    await poll()
    expect(reads, 'one millisecond short of a minute').toBe(1)
    vi.advanceTimersByTime(1)
    h.outcome = null
    await poll()
    expect(reads, 'a minute on').toBe(2)
    expect(h.handedOver).toBe(1)
    await poll()
    expect(h.handedOver, 'one rotation, one backup').toBe(1)
  })

  it('a save of the backup that was lost (not taken, an error, a refusal) is asked again after a minute, with nothing replayed', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    let reads = 0
    h.prove = async () => true
    h.backup = () => { reads++ }
    h.outcome = 'lost'
    await armed()

    await poll()
    expect(reads).toBe(1)
    await poll()
    expect(reads).toBe(1)
    vi.advanceTimersByTime(60_000)
    h.outcome = null
    await poll()
    expect(reads).toBe(2)
    expect(h.handedOver).toBe(1)
  })

  it('two sessions on one profile make one proof and one backup', async () => {
    let asked = 0
    let backedUp = 0
    h.prove = async () => { asked++; return true }
    h.backup = () => { backedUp++ }
    await armed(['two-a', 'two-b'])
    await poll()
    expect(asked).toBe(1)
    expect(backedUp).toBe(1)
  })

  it('a watch that ended while the proof ran writes nothing', async () => {
    let answer: (ok: boolean) => void = () => {}
    let asked = false
    let backedUp = 0
    h.prove = () => { asked = true; return new Promise<boolean>((r) => { answer = r }) }
    h.backup = () => { backedUp++ }
    await armed()
    const polling = poll()
    await ticksUntil(() => asked)
    expect(asked, 'the proof is running when the watch ends').toBe(true)
    identity.stopWatchingAccountIdentity('s1')
    answer(true)
    await polling
    expect(backedUp).toBe(0)
  })

  it('a proof that never answers does not hold the poll for more than 30 seconds, and a proof that throws is a miss', async () => {
    let backedUp = 0
    let asked = false
    h.backup = () => { backedUp++ }
    h.prove = () => { asked = true; return new Promise<boolean>(() => {}) }
    await armed()
    // The wait's timer is the only one faked: the file reads and the ticks below are real.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const polling = poll()
    while (!asked) await tick()
    await vi.advanceTimersByTimeAsync(30_000)
    await polling
    expect(backedUp).toBe(0)

    vi.useRealTimers()
    h.prove = () => Promise.reject(new Error('refused'))
    await expect(poll()).resolves.toBeUndefined()
    expect(backedUp).toBe(0)
  })
})

// ---- the real account code over a temp resources root, icacls faked ----

describe('the real backup after a rotation', () => {
  let base = ''
  const credFile = (id: string) => path.join(getProfileConfigDir(id), '.claude', '.credentials.json')
  const jsonAt = (file: string): Record<string, unknown> => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown> } catch { return {} } }
  const homeJson = (id: string) => path.join(getProfileConfigDir(id), '.claude.json')
  /** A rotation as the follower sees it: the sign-in file is written again. The account's
   *  .claude.json carries the same mark, so a case can tell which one was copied. */
  function writeCredentials(id: string, refreshToken: string): void {
    fs.mkdirSync(path.dirname(credFile(id)), { recursive: true })
    fs.writeFileSync(credFile(id), JSON.stringify({ claudeAiOauth: { accessToken: 'synthetic-at', refreshToken } }))
    fs.writeFileSync(homeJson(id), JSON.stringify({ ...jsonAt(homeJson(id)), mark: refreshToken }))
    clock += 5000
    fs.utimesSync(credFile(id), new Date(clock), new Date(clock))
  }
  function writeIdentity(id: string, email: string): void {
    fs.writeFileSync(homeJson(id), JSON.stringify({ ...jsonAt(homeJson(id)), oauthAccount: { emailAddress: email } }))
  }
  /** The mark of the identity copy. */
  const canonical = (id: string) => jsonAt(path.join(getAccountIdentityDir(id), '.claude.json')).mark

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vitest-rot-harden-real-'))
    h.base = base
    const resourcesDir = path.join(base, 'resources')
    const sharedRoot = path.join(base, 'home', '.claude')
    fs.mkdirSync(resourcesDir, { recursive: true })
    fs.mkdirSync(sharedRoot, { recursive: true })
    _setRootsForTest({ resourcesDir, sharedRoot })
  })
  afterEach(() => {
    h.base = ''
    fs.rmSync(base, { recursive: true, force: true })
  })

  /** An account with its identity, credentials and the canonical backup an add-account left behind. */
  function account(): string {
    const a = createProfile('Synthetic A')
    upsertProfile({ ...a, accountEmail: 'a@example.test' })
    writeIdentity(a.id, 'a@example.test')
    writeCredentials(a.id, 'synthetic-a-old')
    backupProfileHomeToCanonical(a.id)
    return a.id
  }

  it.runIf(process.platform === 'win32')('the identity folder is proven off the thread before the backup is written, and no icacls starts on the main thread', async () => {
    const id = account()
    identity.startWatchingAccountIdentity('real-1', id)
    await poll()
    writeCredentials(id, 'synthetic-a-new')
    await poll() // seen moving
    // The identity folder's proof has lapsed (ten minutes on, as in a long session).
    _resetAclStateForTest()
    h.calls.length = 0
    let canonicalAtFirstProof: string | null = null
    h.onAsync = () => { canonicalAtFirstProof ??= canonical(id) }

    await poll() // settled: proof, then backup
    expect(h.calls.filter((c) => c.kind === 'sync'), 'no icacls on the main thread').toEqual([])
    expect(h.calls.filter((c) => c.kind === 'async' && c.program === 'icacls.exe').length, 'the folder was proven off the thread').toBeGreaterThan(0)
    expect(canonicalAtFirstProof, 'nothing was written before the proof began').toBe('synthetic-a-old')
    expect(canonical(id), 'the rotation was backed up').toBe('synthetic-a-new')
    identity.stopWatchingAccountIdentity('real-1')
  })

  it.runIf(process.platform === 'win32')('a proof that lapses while the follower reads the credential again: no backup that poll and no icacls on the main thread; the next poll proves again and backs up', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const id = account()
    identity.startWatchingAccountIdentity('real-4', id)
    await poll()
    writeCredentials(id, 'synthetic-a-new')
    await poll() // seen moving
    _resetAclStateForTest()
    h.calls.length = 0

    // The follower looks at the credential's stamp twice in the settled poll: before the
    // proof and after it. A stall makes the second look last as long as the proof's ten
    // minutes, so the proof made a moment ago is 10 minutes old when it returns.
    const realStat = fs.promises.stat.bind(fs.promises)
    let slowLooks = true
    let looks = 0
    vi.spyOn(fs.promises, 'stat').mockImplementation((async (p: fs.PathLike, ...rest: unknown[]) => {
      if (slowLooks && String(p).endsWith('.credentials.json') && ++looks === 2) vi.advanceTimersByTime(TEN_MINUTES)
      return (realStat as (...a: unknown[]) => Promise<fs.Stats>)(p, ...rest)
    }) as unknown as typeof fs.promises.stat)

    await poll()
    expect(looks, 'the follower looked twice').toBe(2)
    expect(h.calls.filter((c) => c.kind === 'async' && c.program === 'icacls.exe').length, 'the folder was proven off the thread').toBeGreaterThan(0)
    expect(h.calls.filter((c) => c.kind === 'sync'), 'no icacls on the main thread').toEqual([])
    expect(canonical(id), 'no backup on the poll whose proof had lapsed').toBe('synthetic-a-old')

    slowLooks = false
    h.calls.length = 0
    await poll()
    expect(h.calls.filter((c) => c.kind === 'sync'), 'no icacls on the main thread at the next poll either').toEqual([])
    expect(h.calls.filter((c) => c.kind === 'async' && c.program === 'icacls.exe').length, 'proved again').toBeGreaterThan(0)
    expect(canonical(id), 'the rotation was backed up').toBe('synthetic-a-new')
    identity.stopWatchingAccountIdentity('real-4')
  })

  it.runIf(process.platform === 'win32')('an account name icacls cannot take: the folder is made owner-only by SID off the main thread and let on to the backup\'s own check', async () => {
    const id = account()
    // A parenthesis in the name: windowsAclPrincipals refuses it.
    vi.spyOn(os, 'userInfo').mockImplementation(() => ({ username: 'dev (x)', uid: -1, gid: -1, shell: null, homedir: os.tmpdir() }))
    _resetAclStateForTest()
    expect(windowsAclPrincipals(), 'a name icacls cannot take').toEqual([])
    h.calls.length = 0
    await expect(proveAccountIdentityFolder(id)).resolves.toBe(true)
    expect(h.calls.filter((c) => c.kind === 'sync'), 'nothing on the main thread').toEqual([])
    expect(h.calls.filter((c) => c.program === 'icacls.exe' && !c.read).length, 'written').toBe(1)
    expect(h.folders.get(keyOf(getAccountIdentityDir(id)))?.entries, 'by SID').toEqual(ownerOnly())
  })

  describe('the start removal as the app runs it: its own proof, save, folder check and second read', () => {
    const KEY = '__cccFileThreads'
    let saved: unknown
    /** The files the file thread was asked to save. */
    let saves: string[] = []
    beforeEach(() => {
      saved = (globalThis as Record<string, unknown>)[KEY]
      saves = []
      const inner = saved as { submit: (j: unknown, d: (a: unknown) => void) => boolean }
      ;(globalThis as Record<string, unknown>)[KEY] = {
        submit: (job: { kind: string; file?: string }, done: (a: unknown) => void): boolean => {
          if (job.kind === 'save') saves.push(String(job.file))
          return inner.submit(job, done)
        },
        shutdown: () => {},
      }
      _resetIdentitySavesForTest()
    })
    afterEach(() => {
      ;(globalThis as Record<string, unknown>)[KEY] = saved
      _resetIdentitySavesForTest()
      _setCredentialFolderRuleForTest(null)
    })
    /** What an earlier version left in an identity folder: the file as Claude Code had it, a token field and all. */
    function olderIdentity(id: string): string {
      const file = path.join(getAccountIdentityDir(id), '.claude.json')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'a@example.test' }, primaryApiKey: 'made-up-key', mark: 'older' }))
      return file
    }

    // Mutations to prove this can fail: the default save answers true and writes nothing; the default proof
    // answers true and proves nothing; the folder's own check is not run.
    it('with nothing passed in and the folder rule on, a listed account and an unlisted folder are written again by the file thread, with no program start on the main thread', async () => {
      const a = createProfile('Synthetic A')
      upsertProfile({ ...a, accountEmail: 'a@example.test' })
      const files = [olderIdentity(a.id), olderIdentity('profile-zzz999-abcdef')]
      _setCredentialFolderRuleForTest(async (dirs) => dirs.map((dir) => {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir)
        return { dir, ok: true, detail: 'owner-only' }
      }))
      _resetAclStateForTest()
      h.calls.length = 0

      await expect(removeStoredSignInCopies()).resolves.toEqual({ removed: 0, rewritten: 2, left: 0 })

      for (const file of files) expect(jsonAt(file)).toEqual({ oauthAccount: { emailAddress: 'a@example.test' }, mark: 'older' })
      expect(h.calls.filter((c) => c.kind === 'sync'), 'no icacls on the main thread').toEqual([])
      expect([...saves].sort()).toEqual([...files].sort())
    })

    // Mutations to prove this can fail: the snapshot's own proof answers true and proves nothing; its own save
    // writes nothing.
    it('the identity file of an earlier snapshot is written again the same way: by the file thread, with no program start on the main thread', async () => {
      const resources = path.join(base, 'resources')
      const file = path.join(resources, 'claude-config-backups', 'initial', '.claude.json')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'a@example.test' }, primaryApiKey: 'made-up-key' }))
      _resetAclStateForTest()
      h.calls.length = 0

      await expect(removeSnapshotSignIns(resources)).resolves.toEqual({ removed: 0, rewritten: 1, left: 0 })

      expect(jsonAt(file)).toEqual({ oauthAccount: { emailAddress: 'a@example.test' } })
      expect(h.calls.filter((c) => c.kind === 'sync'), 'no icacls on the main thread').toEqual([])
      expect(saves).toEqual([file])
    })

    // Mutation to prove this can fail: write what the first read gave.
    it('an identity file written while its folder is being proven is the one that is kept', async () => {
      const a = createProfile('Synthetic A')
      const file = olderIdentity(a.id)
      const newer = JSON.stringify({ oauthAccount: { emailAddress: 'a@example.test' }, mark: 'newer' })
      await expect(removeStoredSignInCopies({
        prove: async () => { fs.writeFileSync(file, newer); return true },
        save: (r) => r.now(r.text),
      })).resolves.toEqual({ removed: 0, rewritten: 0, left: 0 })
      expect(fs.readFileSync(file, 'utf8')).toBe(newer)
    })
  })

  describe('the access-list program is started on the file thread (FRZ40 pull request 2: one start is 8 to 13 ms on a CI runner)', () => {
    const KEY = '__cccFileThreads'
    type RunJob = { kind: 'run'; file: string; program: string; args: string[]; timeoutMs: number; capture: string | null; env: Record<string, string> }
    let saved: unknown
    let runs: RunJob[] = []
    beforeEach(() => { saved = (globalThis as Record<string, unknown>)[KEY]; runs = [] })
    afterEach(() => { (globalThis as Record<string, unknown>)[KEY] = saved })
    /** A file thread that starts the programs the fake knows (what the worker's run job does with spawnSync), or refuses / fails them. */
    function standIn(mode: 'takes' | 'refuses' | 'fails'): void {
      const inner = saved as { submit: (j: unknown, d: (a: unknown) => void) => boolean; shutdown: () => void }
      ;(globalThis as Record<string, unknown>)[KEY] = {
        submit: (job: { kind: string }, done: (a: unknown) => void): boolean => {
          if (job.kind !== 'run') return inner.submit(job, done)
          if (mode === 'refuses') return false
          const j = job as RunJob
          runs.push(j)
          if (mode === 'fails') { done({ kind: 'error', name: 'EWORKER' }); return true }
          h.onThread = true
          try {
            const out = (cp.execFileSync as unknown as (f: string, a: string[]) => string)(j.program, j.args)
            done({ kind: 'ran', code: 0, text: j.capture ? String(out) : '' })
          } catch (e) {
            const status = (e as { status?: unknown }).status
            done({ kind: 'ran', code: typeof status === 'number' ? status : null, text: '' })
          } finally { h.onThread = false }
          return true
        },
        shutdown: () => {},
      }
    }
    const starts = (kind: 'sync' | 'async' | 'thread') => h.calls.filter((c) => c.kind === kind)

    it.runIf(process.platform === 'win32')('with the thread taking the runs, proving the identity folder makes no program start on the main thread, and every run reaches the thread whole', async () => {
      const id = account()
      _resetAclStateForTest()
      standIn('takes')
      h.calls.length = 0
      await expect(proveAccountIdentityFolder(id)).resolves.toBe(true)
      expect(starts('sync'), 'no start on the main thread, held').toEqual([])
      expect(starts('async'), 'no start on the main thread, awaited').toEqual([])
      expect(starts('thread').length, 'the thread made them').toBeGreaterThan(0)
      expect(starts('thread').some((c) => c.program === 'icacls.exe' && c.read)).toBe(true)
      expect(starts('thread').some((c) => c.program === 'whoami.exe')).toBe(true)
      expect(runs.length).toBe(starts('thread').length)
      const who = runs.find((r) => /whoami\.exe$/i.test(r.program))!
      expect(who.capture, 'what whoami wrote is asked back').toBe('latin1')
      expect(who.args).toEqual(['/user', '/fo', 'csv', '/nh'])
      for (const r of runs) {
        expect(r.timeoutMs).toBe(5000)
        expect(r.env && typeof r.env === 'object').toBe(true)
        if (/icacls\.exe$/i.test(r.program)) expect(path.isAbsolute(r.file)).toBe(true)
      }
    })

    it.runIf(process.platform === 'win32')('a thread that refuses the runs, or has failed, leaves them to execFile on the main thread, as before', async () => {
      for (const mode of ['refuses', 'fails'] as const) {
        const id = account()
        _resetAclStateForTest()
        standIn(mode)
        h.calls.length = 0
        runs.length = 0
        await expect(proveAccountIdentityFolder(id)).resolves.toBe(true)
        expect(starts('sync'), mode).toEqual([])
        expect(starts('thread'), mode).toEqual([])
        expect(starts('async').length, mode).toBeGreaterThan(0)
      }
    })
  })

  describe('the saves of a rotation backup are readings, not kept (review round, finding 1)', () => {
    // The backup's one save, of the identity file, goes to the file thread; the exit-time backup and a capture
    // write the same file on this thread. What the saver held for it must never be written over theirs at the
    // quit, and a job still on the thread must not leave an older text as the last word.
    const KEY = '__cccFileThreads'
    type Held = { job: import('../../src/main/file-thread').FileJob; done: (a: import('../../src/main/file-thread').FileAnswer) => void }
    let held: Held[] = []
    let mode: 'hold' | 'error' = 'hold'
    let saved: unknown
    const thread = {
      submit(job: { kind: string }, done: Held['done']): boolean {
        // The reads are answered at once, by the worker's own function; the saves are the test's to hold or fail.
        if (job.kind !== 'save') { done(runFileJob(job as never)); return true }
        if (mode === 'error') { done({ kind: 'error', name: 'EPERM', stage: 'rename' }); return true }
        held.push({ job: job as never, done })
        return true
      },
      shutdown() { /* nothing is running */ },
    }
    const idOf = (dir: string): string => { const st = fs.lstatSync(dir, { bigint: true }); return `${st.dev}:${st.ino}` }
    beforeEach(() => {
      saved = (globalThis as Record<string, unknown>)[KEY]
      ;(globalThis as Record<string, unknown>)[KEY] = thread
      held = []
      mode = 'hold'
      _resetIdentitySavesForTest()
    })
    afterEach(() => {
      ;(globalThis as Record<string, unknown>)[KEY] = saved
      _resetIdentitySavesForTest()
    })
    /** One backup, as the follower makes it: the identity folder is the proven one (the folder's file identity). */
    async function backupNow(id: string, lost?: () => void): Promise<string> {
      const dir = getAccountIdentityDir(id)
      _setIdentityProofForTest(() => ({ identity: idOf(dir), ownerOnly: false }))
      return backupProfileHomeToCanonicalOffThread(id, { startsIcacls: () => false, lost })
    }
    const credCanonical = (id: string) => path.join(getAccountIdentityDir(id), '.credentials.json')
    const landAll = (): void => { for (const j of held.splice(0)) j.done(runFileJob(j.job)) }

    it('a save that failed, then a newer write on this thread, then the quit: the newer text stays on the disk', async () => {
      const id = account()
      writeCredentials(id, 'synthetic-a-v1')
      mode = 'error'
      let lost = 0
      expect(await backupNow(id, () => { lost++ })).toBe('done')
      expect(lost, 'the save was lost, and the owner was told').toBe(1)
      expect(canonical(id), 'nothing landed').toBe('synthetic-a-old')

      writeCredentials(id, 'synthetic-a-v2')
      backupProfileHomeToCanonical(id) // the exit-time backup, on this thread
      expect(canonical(id)).toBe('synthetic-a-v2')
      expect(flushIdentitySavesAtQuit(), 'a reading is not written at the quit').toBe(0)
      expect(canonical(id), 'the older reading is not written over the newer one').toBe('synthetic-a-v2')
    })

    /** The sign-in copy an earlier version kept. */
    const plantCopy = (id: string): void => fs.writeFileSync(credCanonical(id), '{"claudeAiOauth":{"refreshToken":"synthetic-a-v1"}}')

    it('a save that failed, then a sign-out, then the quit: no sign-in is left beside the account', async () => {
      const id = account()
      plantCopy(id)
      writeCredentials(id, 'synthetic-a-v1')
      mode = 'error'
      await backupNow(id)
      expect(removeProfileIdentityCredentials(id)).toBe(true)
      flushIdentitySavesAtQuit()
      expect(fs.existsSync(credCanonical(id)), 'a signed-out account keeps no copy of its sign-in').toBe(false)
    })

    it('a job held on the thread across a sign-out writes no sign-in when it lands', async () => {
      const id = account()
      plantCopy(id)
      writeCredentials(id, 'synthetic-a-v1')
      expect(await backupNow(id)).toBe('done')
      expect(held.length, 'one save is out on the thread').toBe(1)
      expect(removeProfileIdentityCredentials(id)).toBe(true)
      landAll() // the thread writes what it was given, after the removal
      expect(fs.existsSync(credCanonical(id))).toBe(false)
    })

    it('a job held on the thread across a newer write on this thread: the newer text is the last word', async () => {
      const id = account()
      writeCredentials(id, 'synthetic-a-v1')
      expect(await backupNow(id)).toBe('done')
      writeCredentials(id, 'synthetic-a-v2')
      backupProfileHomeToCanonical(id) // the exit-time backup writes the newer text now
      expect(canonical(id)).toBe('synthetic-a-v2')
      landAll() // the older text lands over it ...
      expect(canonical(id), '... and is followed by the newer one again').toBe('synthetic-a-v2')
    })

    it('a job held on the thread while the account is removed does not bring its folder back', async () => {
      const id = account()
      writeCredentials(id, 'synthetic-a-v1')
      expect(await backupNow(id)).toBe('done')
      safeTeardownProfile(id)
      landAll() // the folder is gone: the thread refuses to write there
      expect(fs.existsSync(getAccountIdentityDir(id))).toBe(false)
    })

    it('the save\'s own old way writes the identity file and no sign-in', async () => {
      const id = account()
      writeCredentials(id, 'synthetic-a-v1')
      const saves: SaveRequest[] = []
      expect(await backupProfileHomeToCanonicalOffThread(id, { startsIcacls: () => false, save: (r) => { saves.push(r); return true } })).toBe('done')
      const claude = path.join(getAccountIdentityDir(id), '.claude.json')
      expect(saves.map((s) => s.file)).toEqual([claude])
      fs.rmSync(claude)
      saves[0].now(saves[0].text)
      expect(canonical(id), 'the identity file is written').toBe('synthetic-a-v1')
      expect(fs.existsSync(credCanonical(id)), 'and no sign-in').toBe(false)
    })
  })

  it('the e-mail guard still refuses another account: the proof is made, nothing is written', async () => {
    const id = account()
    identity.startWatchingAccountIdentity('real-2', id)
    await poll()
    writeCredentials(id, 'synthetic-b')
    writeIdentity(id, 'b@example.test') // a /login to another account switched the home
    await poll()
    await poll()
    await poll()
    expect(canonical(id)).toBe('synthetic-a-old')
    expect(JSON.parse(fs.readFileSync(path.join(getAccountIdentityDir(id), '.claude.json'), 'utf8')).oauthAccount.emailAddress).toBe('a@example.test')
    identity.stopWatchingAccountIdentity('real-2')
  })

  it('a rotation of the account\'s own sign-in refreshes the identity copy one poll after it settles, and copies no sign-in', async () => {
    const id = account()
    identity.startWatchingAccountIdentity('real-3', id)
    await poll()
    writeCredentials(id, 'synthetic-a-new')
    await poll()
    expect(canonical(id), 'not on the poll that first sees it').toBe('synthetic-a-old')
    await poll()
    expect(canonical(id)).toBe('synthetic-a-new')
    expect(fs.existsSync(path.join(getAccountIdentityDir(id), '.credentials.json'))).toBe(false)
    identity.stopWatchingAccountIdentity('real-3')
  })
})
