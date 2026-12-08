// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1 and
// D3): the app's own record of the sessions it started and the account each
// runs on (session-accounts.ts), kept after a tab closes, and the merged
// count the Accounts page reads (shared/account-views.ts accountsInUse).
//
// Host-safe: only a session-accounts.json in a temp folder of the test's own
// is written. Nothing starts a program, opens a connection or makes a link.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  initSessionAccounts, _resetSessionAccountsForTest, noteSavedSessions, noteThisComputerListing, forgetMachineSessions,
  recordedAccountId, sessionAccountEntries, sessionTitleOf, ENTRIES_MAX, SESSION_TITLE_MAX,
} from '../../../src/main/session-accounts'
import { machineSessions } from '../../../src/main/remote-helper/kept'
import { heldAgentSessionId, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { accountKeyOf, accountsInUse, sessionsOnAccounts, type AccountSessionSources } from '../../../src/shared/account-views'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const [FIRST, SECOND] = PROVIDER_IDS
const PRIMARY = 'profile-primary1'
const WORK = 'profile-work2'
const ACCT = 'acct-0123456789abcdef'
const DID = '0123456789abcdef0123456789abcdef'
const OTHER_DID = 'fedcba9876543210fedcba9876543210'

let dir = ''
let file = ''
let clock = 1_000_000

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'session-accounts-'))
  file = join(dir, 'CONFIG', 'session-accounts.json')
  clock = 1_000_000
  initSessionAccounts({ file: () => file, primaryProfileId: () => PRIMARY, profileProviderId: () => FIRST, now: () => clock })
})
afterEach(() => {
  _resetSessionAccountsForTest()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

/** A saved tab, as the renderer's save sends one. */
const tab = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, label: `Tab ${id}`, sessionType: 'local', provider: FIRST, ...over })
const save = (sessions: unknown[], detachedRemotes?: unknown[]): void => noteSavedSessions({ sessions, activeSessionId: null, savedAt: clock, ...(detachedRemotes ? { detachedRemotes } : {}) })
const entry = (id: string) => sessionAccountEntries().find((e) => e.sessionId === id)
/** A helper's record of a session it keeps, as list mode prints one. */
const holder = (label: string, child: 'running' | 'exited' = 'running'): HolderRecord => ({
  v: 1, session: `rm${'a'.repeat(30)}`, label, pid: 42, endpoint: 'x', nonce: 'n', helper: '1', started: 1, attached: false, child, code: child === 'exited' ? 0 : null, away: null, lifetime: 'until-ended',
}) as HolderRecord

describe('the record', () => {
  it('an entry outlives its tab', () => {
    save([tab('t1', { profileId: WORK })])
    expect(entry('t1')).toMatchObject({ sessionId: 't1', providerId: FIRST, accountId: WORK, title: 'Tab t1' })
    // Closed, and in no left-running list: a session on This computer is
    // not one the left-running list holds, so that list never removes it.
    save([], [])
    expect(entry('t1')).toMatchObject({ accountId: WORK })
    // And a new run reads it back.
    initSessionAccounts({ file: () => file, primaryProfileId: () => PRIMARY, profileProviderId: () => FIRST, now: () => clock })
    expect(entry('t1')).toMatchObject({ accountId: WORK })
  })

  it('a Claude Code tab that names no account runs on the primary account; on another computer it names none', () => {
    save([tab('t1'), tab('t2', { sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID })])
    expect(entry('t1')?.accountId).toBe(PRIMARY)
    expect(entry('t2')).toBeUndefined()
    // The held session's fallback (manager.ts toHeld) reads it.
    expect(recordedAccountId('t1', FIRST)).toBe(PRIMARY)
    expect(recordedAccountId('t1', SECOND)).toBeUndefined()
  })

  it("another provider's tab runs on its registry account; one that names none, or a terminal only tab, is not kept", () => {
    save([tab('t1', { provider: SECOND, providerAccountId: ACCT }), tab('t2', { provider: SECOND }), tab('t3', { shellOnly: true, profileId: WORK })])
    expect(entry('t1')).toMatchObject({ providerId: SECOND, accountId: ACCT })
    expect(entry('t2')).toBeUndefined()
    expect(entry('t3')).toBeUndefined()
    // A tab that stops naming an account loses its entry.
    save([tab('t1', { provider: SECOND, shellOnly: true })])
    expect(entry('t1')).toBeUndefined()
  })

  it('keeps ids and a title only: the title loses every control and spoofing character, within its bound', () => {
    save([tab('t1', { profileId: WORK, customName: 'Fix\u001b]8;;x\u0007 it\u202e now', token: 'secret-value', accountEmail: 'a@example.com' })])
    expect(entry('t1')?.title).toBe('Fix ]8;;x it now')
    expect(sessionTitleOf('x'.repeat(500), '')).toHaveLength(SESSION_TITLE_MAX)
    const text = readFileSync(file, 'utf8')
    expect(text).not.toMatch(/secret-value|@example|\u001b/)
    expect(Object.keys(JSON.parse(text).sessions[0]).sort()).toEqual(['accountId', 'providerId', 'seenAt', 'sessionId', 'title'])
  })

  it('a record that is there and cannot be read is never written over', () => {
    const logs: string[] = []
    initSessionAccounts({ file: () => file, primaryProfileId: () => PRIMARY, profileProviderId: () => FIRST, now: () => clock, log: (m) => logs.push(m) })
    mkdirSync(file, { recursive: true })
    save([tab('t1', { profileId: WORK })])
    expect(entry('t1')).toMatchObject({ accountId: WORK })
    // No write was tried: the record says why it is not writing, never that a write failed.
    expect(logs.some((m) => m.includes('could not be read'))).toBe(true)
    expect(logs.filter((m) => m.includes('was not written'))).toEqual([])
    expect(() => readFileSync(file, 'utf8')).toThrow()
  })

  it('a record that does not parse starts again; an entry that does not check is dropped', () => {
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, JSON.stringify({ sessions: [
      { sessionId: 'ok1', providerId: FIRST, accountId: WORK, title: 'A' },
      { sessionId: 'bad id', providerId: FIRST, accountId: WORK, title: 'B' },
      { sessionId: 'bad2', providerId: 'nobody', accountId: WORK, title: 'C' },
      { sessionId: 'bad3', providerId: FIRST, accountId: '../x', title: 'D' },
      { sessionId: 'bad4', providerId: FIRST, accountId: WORK, title: 'E', machineId: 'not-a-did' },
    ] }))
    expect(sessionAccountEntries().map((e) => e.sessionId)).toEqual(['ok1'])
  })
})

describe('the bound', () => {
  const tabs = (prefix: string, from: number, to: number) => Array.from({ length: to - from }, (_, n) => tab(`${prefix}${from + n}`, { profileId: WORK }))

  it('past ENTRIES_MAX the closed entries seen longest ago go first; the open tabs stay', () => {
    // 150 closed entries seen at 1000, 150 more seen at 2000, then 300 tabs open at 3000.
    clock = 1000
    save(tabs('c', 0, 150))
    save([])
    clock = 2000
    save(tabs('c', 150, 300))
    save([])
    expect(sessionAccountEntries()).toHaveLength(300)
    clock = 3000
    save(tabs('o', 0, 300))
    expect(sessionAccountEntries()).toHaveLength(ENTRIES_MAX)
    // 600 would be kept: the 100 closed entries seen longest ago went.
    for (let n = 0; n < 100; n++) expect(entry(`c${n}`)).toBeUndefined()
    for (let n = 100; n < 300; n++) expect(entry(`c${n}`)).toBeDefined()
    for (let n = 0; n < 300; n++) expect(entry(`o${n}`)).toBeDefined()
    // And what is kept is what the file holds.
    const written = JSON.parse(readFileSync(file, 'utf8')).sessions as Array<{ sessionId: string }>
    expect(written).toHaveLength(ENTRIES_MAX)
    expect(written.some((e) => e.sessionId === 'c0')).toBe(false)
  })

  it('every closed entry goes before any open tab does', () => {
    clock = 1000
    save(tabs('a', 0, 400))
    // The next save holds 400 other tabs: the first 400 are closed now, 800 in all.
    clock = 2000
    save(tabs('b', 0, 400))
    expect(sessionAccountEntries()).toHaveLength(ENTRIES_MAX)
    for (let n = 0; n < 400; n++) expect(entry(`b${n}`)).toBeDefined()
    for (let n = 0; n < 300; n++) expect(entry(`a${n}`)).toBeUndefined()
    for (let n = 300; n < 400; n++) expect(entry(`a${n}`)).toBeDefined()
  })

  it('a helper session the left-running list holds is seen now, so it is not the first to go', () => {
    // A helper session on a machine nobody lists: closed, seen at 1000.
    clock = 1000
    save([tab('h1', { provider: SECOND, providerAccountId: ACCT, sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID })])
    save([])
    // 499 closed entries seen later: 500 in all, the bound just met.
    clock = 2000
    save(tabs('d', 0, ENTRIES_MAX - 1))
    save([])
    expect(sessionAccountEntries()).toHaveLength(ENTRIES_MAX)
    // One more entry: the save's left-running list holds h1, so one of the d entries goes, not h1.
    clock = 5000
    save([tab('n1', { profileId: WORK })], [{ sessionId: 'h1', mux: 'helper', did: DID, label: 'Tab h1' }])
    expect(sessionAccountEntries()).toHaveLength(ENTRIES_MAX)
    expect(entry('h1')).toBeDefined()
    expect(entry('d0')).toBeUndefined()
    expect(entry('n1')).toBeDefined()
  })
})

describe('the left-running sessions', () => {
  it('a session left running with no tab moves its account to In use', () => {
    save([tab('t1', { provider: SECOND, providerAccountId: ACCT, sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID })])
    save([], [{ sessionId: 't1', mux: 'helper', did: DID, label: 'Tab t1' }])
    const sources: AccountSessionSources = { tabs: [], leftRunning: [{ sessionId: 't1', label: 'Tab t1', did: DID }], record: sessionAccountEntries() }
    expect(accountsInUse(sources)).toEqual(new Set([accountKeyOf(SECOND, ACCT)]))
    // Without the record it is not counted: its account is not known.
    expect(accountsInUse({ ...sources, record: [] }).size).toBe(0)
  })

  it('on the usual SSH path an entry stays while it is left running, and goes when it is not', () => {
    save([tab('t1', { profileId: WORK, sessionType: 'ssh' }), tab('t2', { profileId: WORK, sessionType: 'ssh' })])
    expect(entry('t1')).toMatchObject({ overSsh: true })
    save([], [{ sessionId: 't1', mux: 'tmux', label: 'Tab t1' }])
    expect(entry('t1')).toBeDefined()
    expect(entry('t2')).toBeUndefined()
    expect(accountsInUse({ leftRunning: [{ sessionId: 't1', label: 'Tab t1' }], record: sessionAccountEntries() })).toEqual(new Set([accountKeyOf(FIRST, WORK)]))
    // Ended from the left-running list: its entry goes with it.
    save([], [])
    expect(entry('t1')).toBeUndefined()
  })
})

describe("a machine's listing", () => {
  beforeEach(() => {
    save([tab('t1', { provider: SECOND, providerAccountId: ACCT, sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID, customName: 'Build' })])
  })

  it('a machine that could not be listed removes nothing', () => {
    save([], [])
    // 2.1.3-beta.32 (plan D57): with the Sessions row's code, and the cause as data.
    expect(machineSessions(DID, { ok: false, why: 'could not be reached' })).toEqual({ did: DID, ok: false, why: 'could not be reached', whyCode: 'sessions-not-listed', whyData: 'could not be reached' })
    expect(entry('t1')).toBeDefined()
  })

  it("an entry goes when its machine's listing no longer holds it", () => {
    save([])
    // Another machine's listing touches nothing of this one.
    machineSessions(OTHER_DID, { ok: true, sessions: [] })
    expect(entry('t1')).toBeDefined()
    machineSessions(DID, { ok: true, sessions: [] })
    expect(entry('t1')).toBeUndefined()
  })

  it('a listing that holds it keeps it, and fills its account and title on the card', () => {
    save([])
    const listed = machineSessions(DID, { ok: true, sessions: [holder('t1'), holder('stranger')] })
    expect(listed.ok && listed.sessions.map((k) => ({ app: k.appSessionId, accountId: k.accountId, title: k.title }))).toEqual([
      { app: 't1', accountId: ACCT, title: 'Build' },
      { app: 'stranger', accountId: undefined, title: undefined },
    ])
    expect(entry('t1')).toBeDefined()
    const kept = listed.ok ? listed.sessions : []
    // Counted while its program runs; the session the record does not hold is not.
    expect([...accountsInUse({ kept: [{ did: DID, sessions: kept }], record: sessionAccountEntries() })]).toEqual([accountKeyOf(SECOND, ACCT)])
    const stopped = machineSessions(DID, { ok: true, sessions: [holder('t1', 'exited')] })
    expect(accountsInUse({ kept: [{ did: DID, sessions: stopped.ok ? stopped.sessions : [] }], record: sessionAccountEntries() }).size).toBe(0)
  })

  it('a tab still open is never removed by a listing', () => {
    machineSessions(DID, { ok: true, sessions: [] })
    expect(entry('t1')).toBeDefined()
  })

  it("before this run's first save a listing removes nothing", () => {
    save([])
    initSessionAccounts({ file: () => file, primaryProfileId: () => PRIMARY, profileProviderId: () => FIRST, now: () => clock })
    machineSessions(DID, { ok: true, sessions: [] })
    expect(entry('t1')).toBeDefined()
  })

  it('a machine removed from the app takes its entries with it', () => {
    save([])
    forgetMachineSessions(DID)
    expect(entry('t1')).toBeUndefined()
  })
})

describe("This computer's listing", () => {
  const status = (state: string, ids: string[]) => ({ helper: { state }, sessions: ids.map((id) => ({ id })) })

  beforeEach(() => {
    save([tab('t1', { profileId: WORK })])
    save([])
  })

  it('removes nothing while the helper is starting, failed or not installed', () => {
    for (const state of ['starting', 'failed', 'not-installed']) noteThisComputerListing(status(state, []))
    expect(entry('t1')).toBeDefined()
  })

  it('keeps an entry whose session the helper holds, and drops one it does not', () => {
    noteThisComputerListing(status('ready', [heldAgentSessionId('t1', FIRST)]))
    expect(entry('t1')).toBeDefined()
    noteThisComputerListing(status('ready', [heldAgentSessionId('t1', SECOND)]))
    expect(entry('t1')).toBeUndefined()
  })

  it('with the helper off, nothing is held: a closed tab ended its session', () => {
    noteThisComputerListing(status('off', []))
    expect(entry('t1')).toBeUndefined()
  })

  it('a held session with no tab is matched to its entry by its held id, and counted once', () => {
    const heldId = heldAgentSessionId('t1', FIRST)
    expect(entry('t1')?.heldId).toBe(heldId)
    const held = [{ id: heldId, kind: FIRST, label: 'Session', accountId: recordedAccountId('t1', FIRST) }]
    const on = sessionsOnAccounts({ held, record: sessionAccountEntries() })
    expect(on.get(accountKeyOf(FIRST, WORK))).toEqual([{ key: 't1', sessionId: 't1', providerId: FIRST, accountId: WORK, title: 'Tab t1', from: 'held' }])
    // A held session that names no account, and that the record does not hold, is not counted.
    expect(accountsInUse({ held: [{ id: 'ag' + 'b'.repeat(30), kind: FIRST, label: 'Session' }], record: sessionAccountEntries() }).size).toBe(0)
  })
})

describe('an unknown account is not counted', () => {
  it('in any source the record cannot name', () => {
    save([])
    expect(existsSync(file)).toBe(false)
    const sources: AccountSessionSources = {
      tabs: [{ sessionId: 'x1', providerId: FIRST, accountId: '', title: 'No account' }],
      held: [{ id: 'ag' + 'c'.repeat(30), kind: SECOND, label: 'Session' }],
      kept: [{ did: DID, sessions: [{ sid: 'rm' + 'd'.repeat(30), appSessionId: 'x2', untilEnded: true, attached: false, running: true }] }],
      leftRunning: [{ sessionId: 'x3', label: 'Gone' }],
      record: [],
    }
    expect(accountsInUse(sources).size).toBe(0)
  })
})
