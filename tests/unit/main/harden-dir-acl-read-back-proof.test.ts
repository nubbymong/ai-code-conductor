// What the Windows folder-rights step (hardenDirAclWindows, and its off-thread
// form hardenCredentialDirOffThread) writes and answers.
//
// When the first read of a folder's list gives no entries to name, the step
// writes its grants, reads the folder again, removes what that second read
// names (all at once, or one at a time where that does not take), and answers
// yes only when a read made after its last write shows the user's and SYSTEM's
// full control, alone or with only entries that icacls cannot name back beside
// it; the proven answer is yes only for the former, and counts an entry that is
// set aside as not there.
//
// Two questions are asked of a folder: hardenDirAclWindows says whether its
// grants went on, and hardenCredentialDirProven, on this thread or off it, says
// whether a read showed it owner-only. The canvas plugin's rebuild asks the
// second.
//
// An entry icacls cannot name back stays on the folder. It is set aside, so
// that the folder can still count as owner-only, only when it can stand for no
// account that signs in: whoami.exe's line for the user says which account
// domain is this computer's own.
//
// The grants name the user by the SID whoami.exe gives and SYSTEM by its own,
// so they need no account name, and an account name icacls cannot take (one
// with a parenthesis) is hardened like any other.
//
// Where what is left beside the user's and SYSTEM's entries answered 1332 and is
// not set aside, the folder is written with an entry that stays: not owner-only,
// remembered, and not asked about again on the main thread.
//
// Host-safe: icacls and whoami are a simulation in memory (`node:child_process`
// is mocked, and every other program start throws). No access list on this
// machine is read or written. Each folder is a real temp folder, for its file
// identity, and the simulation keeps its list by path and identity. A read is `icacls <folder> /save <file> /Q`:
// the list goes to that file as SDDL, the fixed accounts by their abbreviation
// and the others by SID. A write applies its options in order to a copy of the
// list and stores it once (a name that does not resolve fails the whole run
// with 1332 and changes nothing); `/inheritance:r` takes inherited entries only
// and `/grant:r` replaces the account's own explicit allow entries. GONE is the
// SID of a deleted account of this computer: icacls answers 1332 for it. The
// cases run on Windows, where the step has its icacls half.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** An entry on a simulated list; `p` names the account by SID. */
interface Ace { p: string; deny: boolean; inherited: boolean; rights: 'F' | 'RX' }
/** How a read can fail to give the step a list of entries. */
type NoList = 'runs past its time limit' | 'exits with an error' | 'holds an entry the step cannot read' | 'holds no entry'
interface Folder {
  aces: Ace[]
  reads: number
  /** What the `n`th read of this folder (from 1) gives in place of the list; null for the list. */
  failRead?: (n: number) => NoList | null
  /** True for the options of a write that the time limit ends. */
  writeTimesOut?: (ops: string[]) => boolean
  /** The exit code every write of this folder ends with, changing nothing. */
  writeExits?: number
  /** The exit code of a write with these options, changing nothing; undefined to apply it. */
  writeAnswers?: (ops: string[]) => number | undefined
  /** Run after each write that took, to change the list from outside. */
  afterWrite?: (f: Folder, ops: string[]) => void
}

const h = vi.hoisted(() => {
  const SYSTEM = 'S-1-5-18'
  const AUTH_USERS = 'S-1-5-11'
  /** The user's SID: what whoami gives, and what a read names the user's entries by. */
  const ME = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
  /** An account of this computer that is gone: icacls answers 1332 for its SID. */
  const GONE = 'S-1-5-21-1111111111-2222222222-3333333333-1234'
  /** The user's domain as whoami prints it, and the computer's own name. */
  const DOMAIN = 'TESTDOM'
  /** A local account of this computer with the user's account name. */
  const NAMESAKE = 'S-1-5-21-1111111111-2222222222-3333333333-1002'
  const s = {
    SYSTEM, AUTH_USERS, ME, GONE, DOMAIN, NAMESAKE,
    /** Whether whoami.exe gives no answer. */
    whoamiFails: false,
    /** Whether the bare account name is NAMESAKE's and the user's domain spelling does not resolve. */
    namesake: false,
    /** The user name os.userInfo reports. */
    user: 'dev',
    /** Whether the process runs as SYSTEM. */
    asSystem: false,
    /** By folder path and file identity, so a folder made again is a new one. */
    folders: new Map<string, Folder>(),
    /** The list, and the behaviour, a folder starts with when icacls first meets it. */
    shapeFor: null as null | ((dir: string) => Partial<Folder> & { aces: Ace[] }),
    /** Each icacls run in order, with the way it was started; a read has no options. */
    calls: [] as Array<{ how: 'main thread' | 'off thread'; dir: string; ops: string[] }>,
    /** Every warning logged, in order. */
    warned: [] as string[],
    /** A temp resources directory, where the canvas plugin and the help folder are made. */
    resources: '',
    /** What an account given to icacls stands for, by SID; null when it does not resolve. */
    resolve: (given: string): string | null => {
      const n = given.toUpperCase()
      if (s.namesake && n === s.user.toUpperCase()) return NAMESAKE
      if (s.namesake && n === `${DOMAIN}\\${s.user}`.toUpperCase()) return null
      const mine = n === `${DOMAIN}\\${s.user}`.toUpperCase() || n === s.user.toUpperCase()
      if (n === `*${SYSTEM}` || n === '*SY' || (mine && s.asSystem)) return SYSTEM
      if (mine || n === `*${ME}`) return ME
      if (n === `*${AUTH_USERS}` || n === '*AU') return AUTH_USERS
      return null
    },
  }
  return s
})

const { SYSTEM, AUTH_USERS, ME, GONE, DOMAIN, NAMESAKE } = h

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const isIcacls = (file: unknown, args: unknown): args is string[] =>
    typeof file === 'string' && nodePath.win32.basename(file).toLowerCase() === 'icacls.exe' && Array.isArray(args)
  const isWhoami = (file: unknown, args: unknown): boolean =>
    typeof file === 'string' && nodePath.win32.basename(file).toLowerCase() === 'whoami.exe' && Array.isArray(args) && args.join(' ') === '/user /fo csv /nh'
  const whoamiSays = () => `"${h.DOMAIN.toLowerCase()}\\${h.user}","${h.asSystem ? h.SYSTEM : h.ME}"\r\n`
  const abbreviation: Record<string, string> = { [h.SYSTEM]: 'SY', [h.AUTH_USERS]: 'AU' }
  const sddl = (a: Ace) => `(${a.deny ? 'D' : 'A'};OICI${a.inherited ? 'ID' : ''};${a.rights === 'F' ? 'FA' : '0x1200a9'};;;${abbreviation[a.p] ?? a.p})`
  const folderAt = (dir: string): Folder | null => {
    let st: fs.BigIntStats
    try { st = nodeFs.lstatSync(dir, { bigint: true }) } catch { return null }
    if (!st.isDirectory()) return null
    const id = `${nodePath.win32.resolve(dir).toLowerCase()}|${st.ino}`
    let f = h.folders.get(id)
    if (!f) {
      const shape = h.shapeFor?.(dir) ?? { aces: [] }
      f = { reads: 0, ...shape, aces: shape.aces.map((a) => ({ ...a })) }
      h.folders.set(id, f)
    }
    return f
  }
  /** Runs one simulated icacls: its exit code, or null where the time limit ends it. */
  const answer = (args: string[]): number | null => {
    const f = folderAt(String(args[0]))
    if (!f) return 2
    const ops = args.slice(1)
    if (ops[0] === '/save') {
      const failure = f.failRead?.(++f.reads) ?? null
      if (failure === 'runs past its time limit') return null
      if (failure === 'exits with an error') return 5
      const list = failure === 'holds an entry the step cannot read' ? '(A;OICI;FA;;;not-an-account)'
        : failure === 'holds no entry' ? ''
          : f.aces.map(sddl).join('')
      nodeFs.writeFileSync(ops[1], Buffer.from(`${nodePath.win32.basename(String(args[0]))}\r\nD:${list}\r\n`, 'utf16le'))
      return 0
    }
    if (f.writeTimesOut?.(ops)) return null
    if (f.writeExits !== undefined) return f.writeExits
    const given = f.writeAnswers?.(ops)
    if (given !== undefined) return given
    // Every name resolves first, or nothing changes (exit 1332).
    type Op = { kind: 'remove' | 'remove:d' | 'remove:g' | 'inheritance:r' | 'grant:r'; who?: string }
    const plan: Op[] = []
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i]
      if (o === '/remove' || o === '/remove:d' || o === '/remove:g') {
        const who = h.resolve(ops[++i] ?? '')
        if (!who) return 1332
        plan.push({ kind: o === '/remove' ? 'remove' : o === '/remove:d' ? 'remove:d' : 'remove:g', who })
      } else if (o === '/inheritance:r') plan.push({ kind: 'inheritance:r' })
      else if (o === '/grant:r') {
        while (i + 1 < ops.length && !ops[i + 1].startsWith('/')) {
          const m = /^(.*):\(OI\)\(CI\)F$/.exec(ops[++i])
          const who = m ? h.resolve(m[1]) : null
          if (!who) return 1332
          plan.push({ kind: 'grant:r', who })
        }
      } else if (o === '/L' || o === '/Q') { /* no change here */ } else return 87
    }
    let next = f.aces.map((a) => ({ ...a }))
    for (const op of plan) {
      if (op.kind === 'remove') next = next.filter((a) => a.inherited || a.p !== op.who)
      else if (op.kind === 'remove:d') next = next.filter((a) => a.inherited || !a.deny || a.p !== op.who)
      else if (op.kind === 'remove:g') next = next.filter((a) => a.inherited || a.deny || a.p !== op.who)
      else if (op.kind === 'inheritance:r') next = next.filter((a) => !a.inherited)
      else {
        next = next.filter((a) => a.inherited || a.deny || a.p !== op.who)
        next.push({ p: op.who!, deny: false, inherited: false, rights: 'F' })
      }
    }
    f.aces = next
    f.afterWrite?.(f, ops)
    return 0
  }
  const logged = (args: string[]) => (args[1] === '/save' ? [] : args.slice(1))
  const execFileSync = vi.fn((file: unknown, args: unknown) => {
    if (isWhoami(file, args)) {
      if (h.whoamiFails) throw Object.assign(new Error('whoami failed'), { status: 1 })
      return whoamiSays()
    }
    if (!isIcacls(file, args)) return no(file)
    h.calls.push({ how: 'main thread', dir: String(args[0]), ops: logged(args) })
    const status = answer(args)
    if (status === 0) return ''
    // execFileSync throws a run it killed with status null and a signal.
    throw Object.assign(new Error('icacls failed'), status === null ? { status: null, signal: 'SIGTERM' } : { status })
  })
  const execFile = vi.fn((file: unknown, args: unknown, _opts: unknown, cb: unknown) => {
    const done = cb as (e: unknown, out: string, err: string) => void
    if (isWhoami(file, args) && typeof cb === 'function') {
      process.nextTick(() => (h.whoamiFails ? done(new Error('whoami failed'), '', '') : done(null, whoamiSays(), '')))
      return {}
    }
    if (!isIcacls(file, args) || typeof cb !== 'function') return no(file)
    h.calls.push({ how: 'off thread', dir: String(args[0]), ops: logged(args) })
    setImmediate(() => {
      const status = answer(args)
      // execFile hands back killed, with SIGTERM, there.
      done(status === 0 ? null : Object.assign(new Error('Command failed'), status === null ? { killed: true, signal: 'SIGTERM', code: 1 } : { code: status }), '', '')
    })
    return {}
  })
  const stubs = { execFileSync, execFile, spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (...a: unknown[]) => { h.warned.push(a.map(String).join(' ')) }, logInfo: () => {}, logError: () => {} }
})
// The app's resources directory is replaced by the test's temp one.
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.resources,
  registerSetupHandlers: () => {},
}))

import {
  hardenDirAclWindows, hardenCredentialDirOffThread, hardenCredentialDirProven, hardenCredentialDirProvenOffThread,
  credentialDirHardeningStartsIcacls, _resetAclStateForTest, ACL_FALLBACK_UNPROVEN_LOG, ACL_READ_BACK_UNPROVEN_LOG,
  aclRemovalProvesUnnameable, localAccountDomainFromWhoami,
  hardenCredentialDirForWrite, provenFolderForOffThreadSave, proveFolderOffThread, hardenCredentialDir, forgetHardenedDir,
  ACL_ENTRY_STAYS_LOG,
} from '../../../src/main/account-profiles'
import { ensureHelpWorkspace, helpWorkspaceDir, prepareHelpWorkspaceAhead } from '../../../src/main/help-workspace'
import { armStartOffThread, _resetStartOffThreadForTest } from '../../../src/main/start-off-thread'
import { ensureCanvasPlugin, ensureCanvasPluginOffThread, _resetCanvasPluginForTest } from '../../../src/main/canvas/canvas-plugin'

const ace = (p: string, rights: Ace['rights'] = 'F'): Ace => ({ p, deny: false, inherited: false, rights })
const inh = (p: string, rights: Ace['rights'] = 'F'): Ace => ({ p, deny: false, inherited: true, rights })
/** A new folder's inherited list: the pair, and Authenticated Users to read. */
const fromParent = (): Ace[] => [inh(SYSTEM), inh(ME), inh(AUTH_USERS, 'RX')]
/** A folder's inherited pair and an entry of its own for Authenticated Users. */
const withOwnEntry = (): Ace[] => [inh(SYSTEM), inh(ME), ace(AUTH_USERS)]

type Driver = 'on the main thread' | 'off the main thread'
const DRIVERS: Driver[] = ['on the main thread', 'off the main thread']
const NO_LISTS: NoList[] = ['runs past its time limit', 'exits with an error', 'holds an entry the step cannot read', 'holds no entry']

/** Runs the plain form, on this thread or off it. */
function harden(driver: Driver, dir: string): Promise<boolean> {
  return driver === 'on the main thread' ? Promise.resolve(hardenDirAclWindows(dir)) : hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })
}

/** Runs the proven form, on this thread or off it. */
function hardenProven(driver: Driver, dir: string): Promise<boolean> {
  return driver === 'on the main thread' ? Promise.resolve(hardenCredentialDirProven(dir)) : hardenCredentialDirProvenOffThread(dir)
}

let root = ''
const pluginDir = () => path.join(h.resources, 'canvas-plugin')
const inTemp = (p: string) => !!p && path.resolve(p).startsWith(path.resolve(os.tmpdir()) + path.sep)
const samePath = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

/** Makes an empty folder named `name`, with the list `shape`. */
function folder(name: string, shape: Partial<Folder> & { aces: Ace[] }): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir)
  const before = h.shapeFor
  h.shapeFor = (d) => (samePath(d, dir) ? shape : before?.(d) ?? { aces: fromParent() })
  return dir
}
/** The entries of `dir` at this moment. */
function acesOf(dir: string): Ace[] {
  const st = fs.lstatSync(dir, { bigint: true })
  const f = h.folders.get(`${path.win32.resolve(dir).toLowerCase()}|${st.ino}`)
  if (!f) throw new Error(`icacls has not met ${dir}`)
  return f.aces
}
const accountsOf = (dir: string) => acesOf(dir).map((a) => a.p).sort()
const PAIR = [ME, SYSTEM].sort()
/** 'read' or 'write' for each icacls run on `dir` from call number `from` on. */
const runsFor = (dir: string, from = 0) => h.calls.slice(from).filter((c) => samePath(c.dir, dir)).map((c) => (c.ops.length === 0 ? 'read' : 'write'))
const callsFor = (dir: string, from = 0) => h.calls.slice(from).filter((c) => samePath(c.dir, dir))
/** This computer's own account domain in the simulation, and the SID of an
 *  account of another one. */
const LOCAL = ME.slice(0, ME.lastIndexOf('-'))
const OF_ANOTHER_DOMAIN = 'S-1-5-21-4444444444-5555555555-6666666666-1105'
/** Hardens one folder first, so the pair is known. */
function learnPair(): void {
  const dir = folder('learn', { aces: fromParent() })
  expect(hardenDirAclWindows(dir)).toBe(true)
  expect(accountsOf(dir)).toEqual(PAIR)
}
/** The `[acl]` warnings, in order. */
const aclLines = () => h.warned.filter((w) => w.startsWith('[acl]'))
/** True where the options of a write remove Authenticated Users. */
const removesBroad = (ops: string[]) => ops.some((o, i) => o.startsWith('/remove') && h.resolve(ops[i + 1] ?? '') === AUTH_USERS)
const removals = (ops: string[]) => ops.filter((o) => o.startsWith('/remove')).length
/** Whether the user's own explicit full control is on the list. */
const holdsOwnGrant = (dir: string) => acesOf(dir).some((a) => a.p === ME && !a.inherited && !a.deny && a.rights === 'F')

const savedDomain = process.env.USERDOMAIN
const savedComputer = process.env.COMPUTERNAME
let userInfoSpy: { mockRestore: () => void } | null = null
beforeEach(() => {
  process.env.USERDOMAIN = DOMAIN
  process.env.COMPUTERNAME = DOMAIN
  h.user = 'dev'
  h.asSystem = false
  h.whoamiFails = false
  h.namesake = false
  userInfoSpy = vi.spyOn(os, 'userInfo').mockImplementation(() => ({ username: h.user, uid: -1, gid: -1, shell: null, homedir: os.tmpdir() }))
  h.folders.clear()
  h.calls.length = 0
  h.warned.length = 0
  h.shapeFor = null
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-acl-proof-'))
  h.resources = path.join(root, 'resources')
  fs.mkdirSync(h.resources)
  _resetAclStateForTest()
  _resetCanvasPluginForTest()
})
afterEach(() => {
  userInfoSpy?.mockRestore()
  userInfoSpy = null
  if (savedDomain === undefined) delete process.env.USERDOMAIN
  else process.env.USERDOMAIN = savedDomain
  if (savedComputer === undefined) delete process.env.COMPUTERNAME
  else process.env.COMPUTERNAME = savedComputer
  if (inTemp(root)) fs.rmSync(root, { recursive: true, force: true })
  root = ''
  h.resources = ''
})
afterAll(() => {
  _resetAclStateForTest()
})

describe.runIf(process.platform === 'win32')('a first read that gives no list: the folder is read again after the write', () => {
  for (const driver of DRIVERS) {
    for (const noList of NO_LISTS) {
      it(`${driver}, a first read that ${noList}: removes an entry of Authenticated Users in the same call and answers yes once a read shows this user's list`, async () => {
        learnPair()
        const dir = folder('own-entry', { aces: withOwnEntry(), failRead: (n) => (n === 1 ? noList : null) })
        const seen = h.calls.length
        expect(await harden(driver, dir)).toBe(true)
        // The grants, the read that follows them, the single replace named
        // from that read, and the read that shows the result.
        expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
        const runs = callsFor(dir, seen)
        expect(removals(runs[1].ops), runs[1].ops.join(' ')).toBe(0)
        expect(removesBroad(runs[3].ops), runs[3].ops.join(' ')).toBe(true)
        expect(runs[3].ops, 'the replace carries the grants').toContain('/grant:r')
        expect(accountsOf(dir)).toEqual(PAIR)
        expect(credentialDirHardeningStartsIcacls(dir), 'remembered from the last read').toBe(false)
        expect(aclLines()).toEqual([])
      })
    }

    it(`${driver}: removes the entries one at a time where the single replace does not take`, async () => {
      learnPair()
      const dir = folder('one-at-a-time', { aces: [inh(SYSTEM), inh(ME), ace(GONE, 'RX'), ace(AUTH_USERS)], failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      // The read, the grants, the read back, the replace (1332), each removal
      // alone, the grants once more and the read that shows the result.
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'write', 'write', 'write', 'read'])
      expect(callsFor(dir, seen).filter((c) => removals(c.ops) === 1 && removesBroad(c.ops))).toHaveLength(1)
      expect(acesOf(dir).map((a) => a.p)).not.toContain(AUTH_USERS)
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
      expect(aclLines()).toEqual([])
    })

    it(`${driver}: answers no, logs one line once and remembers nothing while the removal does not take, and removes the entry once it does`, async () => {
      learnPair()
      let blocked = true
      const dir = folder('stays', { aces: withOwnEntry(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null), writeTimesOut: (ops) => blocked && removesBroad(ops) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      // An entry that stays is known already, so no last read is made.
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'write', 'write'])
      expect(acesOf(dir).map((a) => a.p)).toContain(AUTH_USERS)
      expect(holdsOwnGrant(dir), 'the folder stays usable').toBe(true)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      expect(credentialDirHardeningStartsIcacls(dir), 'not remembered').toBe(true)
      blocked = false
      expect(await harden(driver, dir)).toBe(true)
      expect(accountsOf(dir)).toEqual(PAIR)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
    })

    it(`${driver}: names nothing for removal when the list read back lacks the user's own full control`, async () => {
      learnPair()
      let written = 0
      // Another writer narrows the user's entry to reading just after the grants.
      const dir = folder('narrowed', {
        aces: withOwnEntry(),
        failRead: (n) => (n === 1 ? 'runs past its time limit' : null),
        afterWrite: (f) => { if (++written === 1) f.aces = f.aces.map((a) => (a.p === ME ? { ...a, rights: 'RX' as const } : a)) },
      })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read'])
      expect(callsFor(dir, seen).filter((c) => removals(c.ops) > 0)).toEqual([])
      expect(acesOf(dir).map((a) => a.p)).toContain(AUTH_USERS)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
    })

    it(`${driver}: answers no when the grants written after the one-at-a-time removals do not take`, async () => {
      learnPair()
      // The first write with no removal is the one after the first read; the
      // second is the one after the removals.
      let grantsAlone = 0
      const dir = folder('grants-again', {
        aces: [inh(SYSTEM), inh(ME), ace(GONE, 'RX'), ace(AUTH_USERS)],
        failRead: (n) => (n === 1 ? 'runs past its time limit' : null),
        writeTimesOut: (ops) => removals(ops) === 0 && ++grantsAlone === 2,
      })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'write', 'write', 'write'])
      expect(grantsAlone).toBe(2)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
      const again = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(runsFor(dir, again), 'its first read shows the list').toEqual(['read'])
    })

    it(`${driver}: answers no when the read after the write gives no list either, and removes the entry at the next call`, async () => {
      learnPair()
      const dir = folder('two-misses', { aces: withOwnEntry(), failRead: (n) => (n <= 2 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read'])
      expect(acesOf(dir).map((a) => a.p)).toContain(AUTH_USERS)
      expect(holdsOwnGrant(dir)).toBe(true)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
      expect(await harden(driver, dir)).toBe(true)
      expect(accountsOf(dir)).toEqual(PAIR)
    })

    it(`${driver}: answers no when the last read gives no list`, async () => {
      learnPair()
      const dir = folder('last-miss', { aces: withOwnEntry(), failRead: (n) => (n === 1 || n === 3 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
      expect(accountsOf(dir)).toEqual(PAIR)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
    })

    it(`${driver}: answers yes and remembers the folder when the list read after the write is this user's`, async () => {
      learnPair()
      const dir = folder('inherited-only', { aces: fromParent(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read'])
      expect(accountsOf(dir)).toEqual(PAIR)
      const after = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(h.calls.length, 'a remembered folder starts no icacls').toBe(after)
      expect(aclLines()).toEqual([])
    })

    it(`${driver}: answers no for the first folder of a run, where no read has shown the pair yet, and learns nothing from that write`, async () => {
      const dir = folder('first', { aces: fromParent(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      expect(await harden(driver, dir)).toBe(false)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      // Nothing was learned, so the next call writes and learns from its own read.
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read'])
    })

    it(`${driver}: removes the entry for the first folder of a run too, in the same call`, async () => {
      const dir = folder('first-own-entry', { aces: withOwnEntry(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
      expect(accountsOf(dir)).toEqual(PAIR)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      const again = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(runsFor(dir, again), 'still nothing learned before this call').toEqual(['read', 'write', 'read'])
    })

    it(`${driver}: does not take an entry beside SYSTEM's for the pair of a process that runs as SYSTEM`, async () => {
      h.asSystem = true
      h.user = 'HOST$'
      const first = folder('system-first', { aces: [inh(SYSTEM), ace(AUTH_USERS)], failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, first)).toBe(false)
      // Both grants name SYSTEM here and make one entry; the read back shows it
      // and a second explicit full control entry, which is then removed.
      expect(runsFor(first, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
      expect(accountsOf(first)).toEqual([SYSTEM])
      // A folder holding those two entries is written, not taken as it stands.
      const second = folder('system-second', { aces: [ace(SYSTEM), ace(AUTH_USERS)] })
      const again = h.calls.length
      expect(await harden(driver, second)).toBe(true)
      expect(runsFor(second, again)).toContain('write')
      expect(accountsOf(second)).toEqual([SYSTEM])
    })
  }

  it('logs its own line for this answer, in fixed words with no path', () => {
    expect(ACL_READ_BACK_UNPROVEN_LOG).not.toBe(ACL_FALLBACK_UNPROVEN_LOG)
    expect(ACL_READ_BACK_UNPROVEN_LOG.startsWith('[acl] ')).toBe(true)
    expect(ACL_READ_BACK_UNPROVEN_LOG).not.toMatch(/[\\/]/)
    // Also written where a read did show the list, for the first folder of a run.
    expect(ACL_READ_BACK_UNPROVEN_LOG).toContain('the app could not confirm from a read that it is yours alone')
  })
})

describe.runIf(process.platform === 'win32')('what one call costs in icacls runs', () => {
  for (const driver of DRIVERS) {
    it(`${driver}: asks icacls the same number of times for a folder that is right already`, async () => {
      learnPair()
      const right = folder('right', { aces: [ace(ME), ace(SYSTEM)] })
      let seen = h.calls.length
      expect(await harden(driver, right)).toBe(true)
      expect(runsFor(right, seen), 'one read').toEqual(['read'])
      const toWrite = folder('to-write', { aces: withOwnEntry() })
      seen = h.calls.length
      expect(await harden(driver, toWrite)).toBe(true)
      expect(runsFor(toWrite, seen), 'one read and one write').toEqual(['read', 'write'])
    })

    it(`${driver}: after a first read that gives no list, takes three runs, five with an entry to remove, and where they go one at a time one more for each and one for the grants after them`, async () => {
      learnPair()
      const first = (n: number) => (n === 1 ? 'runs past its time limit' as const : null)
      const cases: Array<[string, Ace[], number]> = [
        ['no-entry-to-remove', fromParent(), 3],
        ['one-entry-to-remove', withOwnEntry(), 5],
        ['two-alone', [inh(SYSTEM), inh(ME), ace(GONE, 'RX'), ace(AUTH_USERS)], 8],
      ]
      for (const [name, aces, runs] of cases) {
        const dir = folder(name, { aces, failRead: first })
        const seen = h.calls.length
        expect(await harden(driver, dir), name).toBe(true)
        expect(runsFor(dir, seen), name).toHaveLength(runs)
      }
    })
  }
})

describe.runIf(process.platform === 'win32')('the proven answer: a read showed the folder owner-only', () => {
  for (const driver of DRIVERS) {
    it(`${driver}: is yes for a folder that is right already, by that one read, and remembers it`, async () => {
      learnPair()
      const dir = folder('already', { aces: [ace(ME), ace(SYSTEM)] })
      const seen = h.calls.length
      expect(await hardenProven(driver, dir)).toBe(true)
      expect(runsFor(dir, seen)).toEqual(['read'])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
    })

    it(`${driver}: reads a folder once more after writing it, and only then answers yes`, async () => {
      learnPair()
      const applied = folder('applied', { aces: withOwnEntry() })
      let seen = h.calls.length
      expect(await harden(driver, applied)).toBe(true)
      expect(runsFor(applied, seen), 'the step alone does not read its write').toEqual(['read', 'write'])
      expect(credentialDirHardeningStartsIcacls(applied), 'applied, and not remembered').toBe(true)
      const proven = folder('proven', { aces: withOwnEntry() })
      seen = h.calls.length
      expect(await hardenProven(driver, proven)).toBe(true)
      expect(runsFor(proven, seen)).toEqual(['read', 'write', 'read'])
      expect(accountsOf(proven)).toEqual(PAIR)
      expect(credentialDirHardeningStartsIcacls(proven)).toBe(false)
    })

    it(`${driver}: is no where an entry to remove stays, although the grants are applied`, async () => {
      learnPair()
      const shape = (): Partial<Folder> & { aces: Ace[] } => ({
        aces: [inh(SYSTEM), inh(ME), ace(GONE, 'RX'), ace(AUTH_USERS)],
        writeTimesOut: (ops) => removals(ops) === 1 && ops.includes(`*${AUTH_USERS}`),
      })
      const applied = folder('applied-only', shape())
      expect(await harden(driver, applied)).toBe(true)
      expect(acesOf(applied).map((a) => a.p)).toContain(AUTH_USERS)
      const proven = folder('not-proven', shape())
      expect(await hardenProven(driver, proven)).toBe(false)
      expect(acesOf(proven).map((a) => a.p)).toContain(AUTH_USERS)
      expect(credentialDirHardeningStartsIcacls(proven)).toBe(true)
    })

    it(`${driver}: is no, and reads nothing further, where the grants are not applied`, async () => {
      learnPair()
      const dir = folder('not-applied', { aces: withOwnEntry(), writeTimesOut: () => true })
      const seen = h.calls.length
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(runsFor(dir, seen)[runsFor(dir, seen).length - 1]).toBe('write')
      expect(runsFor(dir, seen).filter((r) => r === 'read')).toHaveLength(1)
    })

    it(`${driver}: needs no read beyond the step's own where that one showed the list`, async () => {
      learnPair()
      const dir = folder('read-back', { aces: withOwnEntry(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await hardenProven(driver, dir)).toBe(true)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
    })
  }
})

describe.runIf(process.platform === 'win32')('the canvas plugin\'s rebuild goes by what a read shows of each folder', () => {
  const OWNED = ['', '.claude-plugin', 'skills', 'skills/agent-canvas', 'skills/canvas-plan', 'skills/conductor-vision']
  const rebuild = async (driver: Driver): Promise<string | null> => (driver === 'on the main thread' ? ensureCanvasPlugin() : ensureCanvasPluginOffThread())
  const NOT_SHOWN = '[canvas-plugin] could not restrict permissions on'
  const canvasLines = () => h.warned.filter((w) => w.startsWith(NOT_SHOWN))

  for (const driver of DRIVERS) {
    it(`${driver}: reads, writes and reads again each folder, logs none and hands out the tree`, async () => {
      learnPair()
      h.shapeFor = () => ({ aces: fromParent() })
      const seen = h.calls.length
      expect(await rebuild(driver)).toBe(pluginDir())
      for (const rel of OWNED) expect(runsFor(path.join(pluginDir(), rel), seen), rel || '<root>').toEqual(['read', 'write', 'read'])
      expect(canvasLines()).toEqual([])
    })

    it(`${driver}: finishes a root whose first read gives no list from the read that follows its grants, and logs nothing`, async () => {
      learnPair()
      const P = pluginDir()
      h.shapeFor = (d) => (samePath(d, P) ? { aces: withOwnEntry(), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) } : { aces: fromParent() })
      const seen = h.calls.length
      expect(await rebuild(driver)).toBe(P)
      expect(runsFor(P, seen)).toEqual(['read', 'write', 'read', 'write', 'read'])
      expect(accountsOf(P)).toEqual(PAIR)
      expect(canvasLines()).toEqual([])
      expect(aclLines()).toEqual([])
    })

    it(`${driver}: logs a root that no read shows as owner-only, and still hands out the tree`, async () => {
      learnPair()
      const P = pluginDir()
      h.shapeFor = (d) => (samePath(d, P) ? { aces: withOwnEntry(), failRead: (n) => (n <= 2 ? 'runs past its time limit' : null) } : { aces: fromParent() })
      expect(await rebuild(driver)).toBe(P)
      expect(canvasLines(), 'the root alone').toHaveLength(1)
      expect(canvasLines()[0]).toContain(`${NOT_SHOWN} ${path.join(P, '')}`)
      expect(aclLines()).toEqual([ACL_READ_BACK_UNPROVEN_LOG])
      for (const rel of OWNED.slice(1)) expect(credentialDirHardeningStartsIcacls(path.join(P, rel)), rel).toBe(false)
    })

    it(`${driver}: logs a folder below the root whose entry stays after the grants`, async () => {
      learnPair()
      const P = pluginDir()
      const skills = path.join(P, 'skills')
      h.shapeFor = (d) => (samePath(d, skills)
        ? { aces: [...fromParent(), ace(GONE, 'RX'), ace(AUTH_USERS)], writeTimesOut: (ops) => removals(ops) === 1 && ops.includes(`*${AUTH_USERS}`) }
        : { aces: fromParent() })
      expect(await rebuild(driver)).toBe(P)
      expect(canvasLines()).toHaveLength(1)
      expect(canvasLines()[0]).toContain(skills)
    })
  }
})

describe('which entry that cannot be named back may be set aside (runs on every leg of the matrix)', () => {
  const line = (domain: string, name: string, sid: string) => `"${domain}\\${name}","${sid}"\r\n`

  it('takes this computer\'s own account domain from whoami\'s line for one of its accounts, in any letter case', () => {
    expect(localAccountDomainFromWhoami(line('testdom', 'dev', ME), 'TESTDOM')).toBe(LOCAL)
    expect(localAccountDomainFromWhoami(line('TestDom', 'dev', ME), 'testDOM')).toBe(LOCAL)
  })

  it('takes none where the line does not show one', () => {
    for (const [stdout, computer] of [
      [line('corp', 'dev', ME), 'TESTDOM'],
      [line('nt authority', 'system', SYSTEM), 'TESTDOM'],
      [line('azuread', 'dev', 'S-1-12-1-1-2-3'), 'TESTDOM'],
      [line('testdom', 'dev', ME), undefined],
      [line('testdom', 'dev', ME), ''],
      [line('h\u00f4te', 'dev', ME), 'H\u00d4TE'],
      [line('testdom', 'dev', ME) + line('testdom', 'dev', ME), 'TESTDOM'],
      ['', 'TESTDOM'],
    ] as Array<[string, string | undefined]>) {
      expect(localAccountDomainFromWhoami(stdout, computer), `${stdout.trim()} on ${computer}`).toBeNull()
    }
  })

  it('sets aside an account of this computer\'s own domain, and a logon session, that icacls cannot name', () => {
    expect(aclRemovalProvesUnnameable(`${LOCAL}-1234`, 1332, LOCAL)).toBe(true)
    expect(aclRemovalProvesUnnameable('S-1-5-5-0-12345', 1332, LOCAL)).toBe(true)
    expect(aclRemovalProvesUnnameable('S-1-5-5-0-12345', 1332, null)).toBe(true)
  })

  it('never sets aside one that an account could sign in as', () => {
    for (const [named, local] of [
      [OF_ANOTHER_DOMAIN, LOCAL],
      [`${LOCAL}1-1234`, LOCAL],
      [`${LOCAL}-1234-5`, LOCAL],
      [`${LOCAL}-1234`, null],
      ['S-1-12-1-1234567890-1-2-3', LOCAL],
      ['S-1-11-96-3623454863-58364-18864-2661722203-1597581903', LOCAL],
      ['LG', LOCAL],
      ['RS', LOCAL],
      ['ZZ', null],
      [`${LOCAL}-513`, LOCAL],
    ] as Array<[string, string | null]>) {
      expect(aclRemovalProvesUnnameable(named, 1332, local), `${named} with ${local}`).toBe(false)
    }
    expect(aclRemovalProvesUnnameable(`${LOCAL}-1234`, 5, LOCAL), 'another exit code says nothing').toBe(false)
  })
})

describe.runIf(process.platform === 'win32')('a folder with an entry icacls cannot name back', () => {
  for (const driver of DRIVERS) {
    const held = (p: string): Ace[] => [inh(SYSTEM), inh(ME), ace(p, 'RX')]

    it(`${driver}: counts as owner-only when the entry is of an account of this computer that is gone`, async () => {
      learnPair()
      const dir = folder('gone-here', { aces: held(GONE) })
      expect(await hardenProven(driver, dir)).toBe(true)
      expect(acesOf(dir).map((a) => a.p)).toContain(GONE)
    })

    it(`${driver}: does not count as owner-only when the entry is of an account of another domain`, async () => {
      learnPair()
      const dir = folder('of-a-domain', { aces: held(OF_ANOTHER_DOMAIN) })
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(acesOf(dir).map((a) => a.p)).toContain(OF_ANOTHER_DOMAIN)
      // The entry is not set aside: once the folder is forgotten, the next
      // call names it for removal again.
      forgetHardenedDir(dir)
      const seen = h.calls.length
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(callsFor(dir, seen).some((c) => c.ops.includes(`*${OF_ANOTHER_DOMAIN}`))).toBe(true)
    })

    it(`${driver}: sets no account SID aside where this computer's domain is not shown`, async () => {
      // A user of a domain: whoami's domain half is not the computer's name.
      process.env.COMPUTERNAME = 'ANOTHER-NAME'
      learnPair()
      const dir = folder('domain-user', { aces: held(GONE) })
      expect(await hardenProven(driver, dir)).toBe(false)
    })
  }
})

/** The options each write made for `dir` since `from` carried. */
const writesFor = (dir: string, from = 0) => callsFor(dir, from).map((c) => c.ops).filter((ops) => ops.length > 0)
/** The accounts a write grants, as icacls is given them. */
const grantedBy = (ops: string[]) => ops.slice(ops.indexOf('/grant:r') + 1).filter((o) => !o.startsWith('/'))

describe.runIf(process.platform === 'win32')('the grants name the user and SYSTEM by SID', () => {
  const GRANTS = [`*${ME}:(OI)(CI)F`, `*${SYSTEM}:(OI)(CI)F`]

  for (const driver of DRIVERS) {
    it(`${driver}: names the user by SID in the grant, and no account by name`, async () => {
      learnPair()
      for (const [name, shape] of [
        ['plain', { aces: fromParent() }],
        ['one-at-a-time', { aces: [inh(SYSTEM), inh(ME), ace(GONE, 'RX'), ace(AUTH_USERS)] }],
        ['read-back', { aces: withOwnEntry(), failRead: (n: number) => (n === 1 ? 'runs past its time limit' as const : null) }],
      ] as Array<[string, Partial<Folder> & { aces: Ace[] }]>) {
        const dir = folder(name, shape)
        const seen = h.calls.length
        expect(await harden(driver, dir), name).toBe(true)
        const writes = writesFor(dir, seen)
        expect(writes.length, name).toBeGreaterThan(0)
        for (const ops of writes) expect(grantedBy(ops), `${name}: ${ops.join(' ')}`).toEqual(GRANTS)
        expect(writes.flat().filter((o) => o.toUpperCase().includes(h.user.toUpperCase())), name).toEqual([])
      }
    })

    it(`${driver}: grants the user's own account where a local account has the same account name`, async () => {
      learnPair()
      h.namesake = true
      const dir = folder('namesake', { aces: fromParent() })
      expect(await harden(driver, dir)).toBe(true)
      expect(accountsOf(dir)).toEqual(PAIR)
      expect(accountsOf(dir)).not.toContain(NAMESAKE)
    })

    it(`${driver}: writes nothing and answers no where whoami gives no answer`, async () => {
      h.whoamiFails = true
      const dir = folder('no-sid', { aces: withOwnEntry() })
      expect(await harden(driver, dir)).toBe(false)
      expect(writesFor(dir)).toEqual([])
      expect(accountsOf(dir)).toEqual(withOwnEntry().map((a) => a.p).sort())
      expect(credentialDirHardeningStartsIcacls(dir), 'nothing remembered').toBe(true)
    })
  }
})

describe.runIf(process.platform === 'win32')('an account name icacls cannot take', () => {
  beforeEach(() => { h.user = 'dev(1)' })
  /** A folder of the user's and SYSTEM's, read once and so remembered. */
  function remembered(name: string): string {
    const dir = folder(name, { aces: [ace(ME), ace(SYSTEM)] })
    expect(hardenDirAclWindows(dir)).toBe(true)
    return dir
  }

  for (const driver of DRIVERS) {
    it(`${driver}: the folder is made owner-only by SID, and a later read shows it`, async () => {
      learnPair()
      const dir = folder('parenthesis', { aces: withOwnEntry() })
      expect(await harden(driver, dir)).toBe(true)
      expect(accountsOf(dir)).toEqual(PAIR)
      expect(writesFor(dir).flatMap(grantedBy)).toEqual([`*${ME}:(OI)(CI)F`, `*${SYSTEM}:(OI)(CI)F`])
      expect(await hardenProven(driver, dir)).toBe(true)
    })

    it(`${driver}: with no SID nothing is written and the answer is no`, async () => {
      h.whoamiFails = true
      const dir = folder('parenthesis-no-sid', { aces: withOwnEntry() })
      expect(await harden(driver, dir)).toBe(false)
      expect(writesFor(dir)).toEqual([])
    })
  }

  it('a write to a remembered folder starts nothing', () => {
    learnPair()
    const dir = remembered('for-a-write')
    const seen = h.calls.length
    expect(hardenCredentialDirForWrite(dir)).toBe(true)
    expect(h.calls.length).toBe(seen)
  })

  it('a write to a folder remembered a while ago is proved again beside it, with no run on the main thread', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    try {
      learnPair()
      const dir = remembered('for-a-later-write')
      vi.advanceTimersByTime(11 * 60 * 1000)
      const seen = h.calls.length
      expect(hardenCredentialDirForWrite(dir)).toBe(true)
      await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      expect(h.calls.slice(seen).map((c) => c.how)).toEqual(['off thread'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a save off the main thread is let into a remembered folder, and no other', () => {
    learnPair()
    const dir = remembered('for-a-save')
    expect(provenFolderForOffThreadSave(dir)).toMatchObject({ ownerOnly: false })
    expect(provenFolderForOffThreadSave(folder('not-met', { aces: fromParent() }))).toBeNull()
  })

  it('asks for icacls for a folder not remembered, and for none that is', () => {
    learnPair()
    expect(credentialDirHardeningStartsIcacls(folder('unmet', { aces: fromParent() }))).toBe(true)
    expect(credentialDirHardeningStartsIcacls(remembered('met'))).toBe(false)
  })

  it('proveFolderOffThread hardens the folder now, and answers yes', async () => {
    learnPair()
    const dir = folder('proved', { aces: withOwnEntry() })
    expect(await proveFolderOffThread(dir)).toBe(true)
    expect(accountsOf(dir)).toEqual(PAIR)
    expect(credentialDirHardeningStartsIcacls(dir), 'remembered').toBe(false)
  })

  it('the note of a folder not shown goes once the folder is remembered, owner-only or with an entry that stays', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    try {
      learnPair()
      const lost = (n: number) => (n <= 2 ? 'runs past its time limit' as const : null)
      for (const [name, aces] of [['shown-later', withOwnEntry()], ['stays-later', holding(OF_ANOTHER_INSTALL)]] as Array<[string, Ace[]]>) {
        const dir = folder(name, { aces, failRead: lost })
        await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
        expect(credentialDirHardeningStartsIcacls(dir), `${name}: noted`).toBe(false)
        await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
        vi.advanceTimersByTime(11 * MINUTE)
        expect(credentialDirHardeningStartsIcacls(dir), `${name}: no note left`).toBe(true)
        const seen = h.calls.length
        expect(hardenCredentialDir(dir), name).toBe(true)
        expect(onMain(seen), name).toBeGreaterThan(0)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('a later write hardens a noted folder again beside itself, at most every 8 minutes, with nothing on the main thread', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    try {
      learnPair()
      let reads: NoList | null = 'runs past its time limit'
      const dir = folder('noted-config', { aces: withOwnEntry(), failRead: () => reads })
      await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      expect(acesOf(dir).map((a) => a.p)).toContain(AUTH_USERS)
      /** One write, and how many runs it led to, none of them on the main thread. */
      const write = async (): Promise<number> => {
        const seen = h.calls.length
        expect(hardenCredentialDirForWrite(dir)).toBe(false)
        await settle()
        expect(onMain(seen)).toBe(0)
        return h.calls.length - seen
      }
      expect(await write(), 'not at once').toBe(0)
      vi.advanceTimersByTime(9 * MINUTE)
      expect(await write(), 'asked again').toBeGreaterThan(0)
      expect(await write(), 'and not again right after').toBe(0)
      reads = null
      vi.advanceTimersByTime(9 * MINUTE)
      expect(await write()).toBeGreaterThan(0)
      expect(acesOf(dir).map((a) => a.p)).not.toContain(AUTH_USERS)
      expect(hardenCredentialDirForWrite(dir), 'and it is remembered').toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('proveFolderOffThread answers yes with no SID too, having written nothing', async () => {
    h.whoamiFails = true
    const dir = folder('unproved', { aces: withOwnEntry() })
    expect(await proveFolderOffThread(dir)).toBe(true)
    expect(writesFor(dir)).toEqual([])
  })

  it('proveFolderOffThread answers yes where the folder cannot be shown to be owner-only', async () => {
    learnPair()
    const dir = folder('not-shown', { aces: withOwnEntry(), writeTimesOut: () => true })
    expect(await proveFolderOffThread(dir)).toBe(true)
  })

  for (const [why, make] of [
    ['the grants are not applied', () => { learnPair(); return folder('refused', { aces: withOwnEntry(), writeTimesOut: () => true }) }],
    ['there is no SID', () => { h.whoamiFails = true; return folder('refused', { aces: withOwnEntry() }) }],
    ['no read gives a list', () => { learnPair(); return folder('refused', { aces: withOwnEntry(), failRead: () => 'exits with an error' }) }],
  ] as Array<[string, () => string]>) {
    it(`a folder that could not be shown owner-only off the thread (${why}) is not asked about on the main thread: no run there, and the answer is no`, async () => {
      const dir = make()
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
      await proveFolderOffThread(dir)
      expect(credentialDirHardeningStartsIcacls(dir), 'a writer that asks goes on to its own check').toBe(false)
      const seen = h.calls.length
      expect(hardenCredentialDir(dir)).toBe(false)
      expect(hardenCredentialDirForWrite(dir)).toBe(false)
      expect(h.calls.length).toBe(seen)
      // Forgotten with the folder, as a proof is.
      forgetHardenedDir(dir)
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
    })
  }
})

describe.runIf(process.platform === 'win32')('proveFolderOffThread for an account name icacls takes', () => {
  it('answers no where the folder cannot be shown to be owner-only, and the main thread still asks', async () => {
    learnPair()
    const dir = folder('not-shown-named', { aces: withOwnEntry(), writeTimesOut: () => true })
    expect(await proveFolderOffThread(dir)).toBe(false)
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('a folder whose access list the drive does not keep', () => {
  for (const driver of DRIVERS) {
    it(`${driver}: every run exits with an error, and the answer is no with nothing remembered`, async () => {
      // A network share or a FAT volume: icacls cannot read or set a list there.
      const dir = folder('no-acls', { aces: [], failRead: () => 'exits with an error', writeExits: 50 })
      expect(await harden(driver, dir)).toBe(false)
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
    })
  }
})

/** A user of another Windows installation, and an entry of the form S-1-5-21
 *  and four numbers that an assistant's sandbox can leave on its working
 *  folder: icacls answers 1332 for both. */
const OF_ANOTHER_INSTALL = 'S-1-5-21-4444444444-5555555555-6666666666-1001'
const OF_A_SANDBOX = 'S-1-5-21-1234567890-2345678901-3456789012-456789012'
/** Domain Users of another domain, which icacls cannot name back either. */
const DOMAIN_USERS = 'S-1-5-21-4444444444-5555555555-6666666666-513'
/** The runs made on the main thread since `from`. */
const onMain = (from: number) => h.calls.slice(from).filter((c) => c.how === 'main thread').length
/** Lets the runs started off the main thread end. */
async function settle(): Promise<void> {
  for (let i = 0; i < 80; i++) await new Promise<void>((r) => setImmediate(r))
}
/** A folder's inherited pair and one entry of `sid`, reading. */
const holding = (sid: string): Ace[] => [inh(SYSTEM), inh(ME), ace(sid, 'RX')]
const MINUTE = 60 * 1000

describe.runIf(process.platform === 'win32')('written, and an entry stays: what is left beside the pair answered 1332 alone and is not set aside', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }) })
  afterEach(() => { vi.useRealTimers(); _resetStartOffThreadForTest() })

  it('Ask Conductor starts on a help folder that holds such an entry, with no icacls on the main thread', async () => {
    armStartOffThread()
    learnPair()
    const dir = helpWorkspaceDir(h.resources)
    /** One start: the work ahead of it, then the start itself; how many runs it took. */
    const start = async (): Promise<number> => {
      const seen = h.calls.length
      await prepareHelpWorkspaceAhead(h.resources, { appVersion: '1' })
      const ahead = h.calls.length
      expect(ensureHelpWorkspace(h.resources, { appVersion: '1', atSessionStart: true })).toBe(dir)
      expect(onMain(ahead), 'none on the main thread at the start').toBe(0)
      return h.calls.length - seen
    }
    await start()
    acesOf(dir).push(ace(OF_A_SANDBOX, 'RX'))
    vi.advanceTimersByTime(11 * MINUTE)
    expect(await start(), 'written, off the main thread').toBeGreaterThan(1)
    expect(await start(), 'remembered').toBe(0)
    vi.advanceTimersByTime(11 * MINUTE)
    expect(await start(), 'one read knows the list again').toBe(1)
    expect(acesOf(dir).map((a) => a.p)).toContain(OF_A_SANDBOX)
  })

  it('a config folder with such an entry is settled by its first write: ten more start nothing', async () => {
    learnPair()
    const dir = folder('config', { aces: [ace(OF_ANOTHER_INSTALL), ace(SYSTEM), ace(ME)] })
    expect(hardenCredentialDirForWrite(dir)).toBe(true)
    expect(acesOf(dir).map((a) => a.p)).toContain(OF_ANOTHER_INSTALL)
    const seen = h.calls.length
    for (let i = 0; i < 10; i++) expect(hardenCredentialDirForWrite(dir), `write ${i + 1}`).toBe(true)
    expect(h.calls.length, 'no run at all').toBe(seen)
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
    expect(provenFolderForOffThreadSave(dir), 'a save stays off the main thread').toMatchObject({ ownerOnly: false })
    expect(hardenDirAclWindows(dir)).toBe(true)
    expect(hardenCredentialDirProven(dir), 'and it is not said to be this user\'s alone').toBe(false)
    expect(h.calls.length).toBe(seen)
    // From the 8th minute, and past the ten, a write asks again beside itself.
    for (const minutes of [9, 11]) {
      vi.advanceTimersByTime(minutes * MINUTE)
      const before = h.calls.length
      expect(hardenCredentialDirForWrite(dir)).toBe(true)
      expect(onMain(before), `after ${minutes} minutes, none on the main thread`).toBe(0)
      await settle()
      expect(callsFor(dir, before).map((c) => c.how)).toEqual(['off thread'])
      expect(provenFolderForOffThreadSave(dir)).not.toBeNull()
    }
    expect(aclLines()).toEqual([ACL_ENTRY_STAYS_LOG])
  })

  it('the kept copy of the sign-in state goes on for a folder with such an entry', async () => {
    learnPair()
    const dir = folder('identity', { aces: [ace(OF_ANOTHER_INSTALL), ace(SYSTEM), ace(ME)] })
    expect(await proveFolderOffThread(dir)).toBe(true)
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
    expect(await hardenCredentialDirProvenOffThread(dir)).toBe(false)
  })

  for (const driver of DRIVERS) {
    it(`${driver}: answers that the grants were applied, is not the proven answer, logs one line and reads the folder no more`, async () => {
      learnPair()
      const dir = folder('stays-on', { aces: holding(OF_ANOTHER_INSTALL) })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      // The read, the replace (1332), the grants, the read back, the removal
      // alone (1332), the grants again and the read that shows what is left.
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'write', 'read', 'write', 'write', 'read'])
      const after = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(h.calls.length).toBe(after)
      expect(aclLines()).toEqual([ACL_ENTRY_STAYS_LOG])
    })

    it(`${driver}: does the same from the read that follows the grants, where the first read gives no list`, async () => {
      const dir = folder('stays-read-back', { aces: holding(OF_ANOTHER_INSTALL), failRead: (n) => (n === 1 ? 'runs past its time limit' : null) })
      const seen = h.calls.length
      expect(await harden(driver, dir), 'the first folder of a run too').toBe(true)
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'read', 'write', 'write', 'write', 'read'])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
      expect(await hardenProven(driver, dir)).toBe(false)
      expect(aclLines()).toEqual([ACL_ENTRY_STAYS_LOG])
    })

    it(`${driver}: is forgotten with forgetHardenedDir, and where another folder stands at the path`, async () => {
      learnPair()
      const forgotten = folder('forgotten', { aces: holding(OF_ANOTHER_INSTALL) })
      expect(await harden(driver, forgotten)).toBe(true)
      expect(credentialDirHardeningStartsIcacls(forgotten)).toBe(false)
      forgetHardenedDir(forgotten)
      expect(credentialDirHardeningStartsIcacls(forgotten)).toBe(true)
      expect(provenFolderForOffThreadSave(forgotten)).toBeNull()

      const swapped = folder('swapped', { aces: holding(OF_ANOTHER_INSTALL) })
      expect(await harden(driver, swapped)).toBe(true)
      expect(credentialDirHardeningStartsIcacls(swapped)).toBe(false)
      fs.renameSync(swapped, `${swapped}-before`)
      fs.mkdirSync(swapped)
      expect(credentialDirHardeningStartsIcacls(swapped)).toBe(true)
      const seen = h.calls.length
      expect(hardenCredentialDirForWrite(swapped)).toBe(true)
      expect(onMain(seen), 'hardened before the write, as any folder not met').toBeGreaterThan(1)
    })

    const CHANGES: Array<[string, (aces: Ace[]) => void]> = [
      ["SYSTEM's entry is taken off", (aces) => { aces.splice(aces.findIndex((a) => a.p === SYSTEM), 1) }],
      ["the user's entry is taken off", (aces) => { aces.splice(aces.findIndex((a) => a.p === ME), 1) }],
      ["the user's entry is narrowed to reading", (aces) => { aces.find((a) => a.p === ME)!.rights = 'RX' }],
    ]
    for (const [what, change] of CHANGES) {
      it(`${driver}: writes the folder again where ${what} from outside`, async () => {
        learnPair()
        const dir = folder('changed-outside', { aces: holding(OF_ANOTHER_INSTALL) })
        expect(await harden(driver, dir)).toBe(true)
        change(acesOf(dir))
        vi.advanceTimersByTime(11 * MINUTE)
        const seen = h.calls.length
        expect(await harden(driver, dir)).toBe(true)
        expect(writesFor(dir, seen).length).toBeGreaterThan(0)
        const pair = acesOf(dir).filter((a) => a.p !== OF_ANOTHER_INSTALL).map((a) => `${a.p} ${a.rights}`)
        expect(pair.sort()).toEqual([`${ME} F`, `${SYSTEM} F`].sort())
        expect(credentialDirHardeningStartsIcacls(dir), 'and remembered again').toBe(false)
      })
    }

    it(`${driver}: remembers a folder with an entry that is set aside beside one that stays, and one with two that stay`, async () => {
      learnPair()
      for (const [name, others] of [['set-aside-and-stays', [GONE, OF_ANOTHER_INSTALL]], ['two-stay', [OF_A_SANDBOX, OF_ANOTHER_INSTALL]]] as Array<[string, string[]]>) {
        const dir = folder(name, { aces: [inh(SYSTEM), inh(ME), ...others.map((p) => ace(p, 'RX'))] })
        expect(await harden(driver, dir), name).toBe(true)
        expect(credentialDirHardeningStartsIcacls(dir), name).toBe(false)
        expect(await hardenProven(driver, dir), name).toBe(false)
      }
    })

    it(`${driver}: a read that shows another list ends it, and the folder is written again`, async () => {
      learnPair()
      const dir = folder('another-list', { aces: holding(OF_ANOTHER_INSTALL) })
      expect(await harden(driver, dir)).toBe(true)
      acesOf(dir).push(ace(AUTH_USERS))
      vi.advanceTimersByTime(11 * MINUTE)
      expect(await harden(driver, dir)).toBe(true)
      expect(acesOf(dir).map((a) => a.p)).not.toContain(AUTH_USERS)
      expect(credentialDirHardeningStartsIcacls(dir), 'and remembered again').toBe(false)
    })
  }

  it('is not remembered where a folder is forgotten while the read of what is left runs', async () => {
    learnPair()
    const third = (n: number) => { if (n === 3) forgetHardenedDir(path.join(root, 'another')); return null }
    const dir = folder('forgotten-meanwhile', { aces: holding(OF_ANOTHER_INSTALL), failRead: third })
    expect(await hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })).toBe(true)
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
  })

  /** Each row: a folder where the outcome is not given, and the plain answer of the step for it. */
  const NOT_GIVEN: Array<[string, () => Partial<Folder> & { aces: Ace[] }]> = [
    ['the read of what is left gives no list', () => ({ aces: holding(OF_ANOTHER_INSTALL), failRead: (n) => (n === 3 ? 'runs past its time limit' : null) })],
    ['a removal is a lost run', () => ({ aces: [...holding(OF_ANOTHER_INSTALL), ace(AUTH_USERS)], writeTimesOut: (ops) => removals(ops) === 1 && ops.includes(`*${OF_ANOTHER_INSTALL}`) })],
    ['a removal ends with another exit code', () => ({ aces: [...holding(OF_ANOTHER_INSTALL), ace(AUTH_USERS)], writeAnswers: (ops) => (removals(ops) === 1 && ops.includes(`*${OF_ANOTHER_INSTALL}`) ? 5 : undefined) })],
    ['the entry is a broad group of another domain', () => ({ aces: holding(DOMAIN_USERS) })],
    ['a broad group of a domain stays beside it', () => ({ aces: [...holding(OF_ANOTHER_INSTALL), ace('DU', 'RX')] })],
    ['an entry icacls can name turns up beside it', () => ({ aces: holding(OF_ANOTHER_INSTALL), afterWrite: (f) => { if (!f.aces.some((a) => a.p === AUTH_USERS)) f.aces.push(ace(AUTH_USERS)) } })],
  ]
  for (const driver of DRIVERS) {
    for (const [why, shape] of NOT_GIVEN) {
      it(`${driver}: is not given where ${why}`, async () => {
        learnPair()
        const dir = folder('not-given', shape())
        expect(await harden(driver, dir)).toBe(true)
        expect(credentialDirHardeningStartsIcacls(dir), 'nothing remembered').toBe(true)
        expect(provenFolderForOffThreadSave(dir)).toBeNull()
        expect(aclLines()).not.toContain(ACL_ENTRY_STAYS_LOG)
      })
    }

    it(`${driver}: makes no further read where an account that does not stay is left beside one that does`, async () => {
      learnPair()
      const dir = folder('not-given-runs', { aces: [...holding(OF_ANOTHER_INSTALL), ace('DU', 'RX')] })
      const seen = h.calls.length
      expect(await harden(driver, dir)).toBe(true)
      // The read, the replace, the grants, the read back, each removal alone and
      // the grants again.
      expect(runsFor(dir, seen)).toEqual(['read', 'write', 'write', 'read', 'write', 'write', 'write'])
    })

    it(`${driver}: is not given where there is no SID`, async () => {
      h.whoamiFails = true
      const dir = folder('not-given-no-sid', { aces: holding(OF_ANOTHER_INSTALL) })
      expect(await harden(driver, dir)).toBe(false)
      expect(writesFor(dir)).toEqual([])
      expect(credentialDirHardeningStartsIcacls(dir)).toBe(true)
    })
  }
})
