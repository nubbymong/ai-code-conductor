// 2.1.3-beta.37 (crash recovery, phase 2): each saved config's record of the
// account it last ran on (config-accounts.ts), a record of its own beside
// session-accounts.json: by config, place and provider. Written at a launch
// (a Switch account's restart is one), removed only with its config or its
// account; Don't open, the zero-tab clear and the tab clean-ups never reach it.
//
// Host-safe: only files in a temp folder of the test's own are written.
// Nothing starts a program, opens a connection or makes a link.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  initConfigAccounts, _resetConfigAccountsForTest, noteConfigLaunch, seedConfigAccounts, seedConfigAccountsOnLoad, forgetConfigAccounts,
  forgetConfigsNotIn, forgetAccountEverywhere, configAccountEntries, onConfigAccountsChanged,
  CONFIG_ACCOUNTS_FILE, CONFIG_ACCOUNTS_MAX, type ConfigAccountsDeps,
} from '../../../src/main/config-accounts'
import {
  initSessionAccounts, _resetSessionAccountsForTest, noteSavedSessions, noteThisComputerListing, sessionAccountEntries,
} from '../../../src/main/session-accounts'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

/** The provider whose accounts are the app's own profiles, and one whose
 *  accounts are registry accounts (named from the list, in its order). */
const [PROFILES, REGISTRY] = PROVIDER_IDS
const A = 'profile-alpha1'
const B = 'profile-bravo2'
const C = 'profile-charlie3'
const PRIMARY = 'profile-primary0'
const ACCT_A = 'acct-0123456789abcdef'
const ACCT_B = 'acct-fedcba9876543210'
const DID = '0123456789abcdef0123456789abcdef'
const OTHER_DID = 'fedcba9876543210fedcba9876543210'
const X = 'cfgX1'
const Y = 'cfgY2'
const TAB = 'tab1'

let dir = ''
let file = ''
let clock = 1_000_000
let logs: string[] = []

const deps = (over: Partial<ConfigAccountsDeps> = {}): ConfigAccountsDeps => ({
  file: () => file, profileProviderId: () => PROFILES, now: () => clock, log: (m) => { logs.push(m) }, ...over,
})
/** Plug the record in, as index.ts does at start-up (and again after a kill). */
const plugIn = (over: Partial<ConfigAccountsDeps> = {}): void => { _resetConfigAccountsForTest(); initConfigAccounts(deps(over)) }
const on = (configId: string, providerId: string = PROFILES, machineId?: string) =>
  configAccountEntries().find((e) => e.configId === configId && e.providerId === providerId && e.machineId === machineId)?.accountId
const onDisk = (): { version: number; configs: Array<Record<string, unknown>> } => JSON.parse(readFileSync(file, 'utf8'))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'config-accounts-'))
  file = join(dir, 'CONFIG', CONFIG_ACCOUNTS_FILE)
  clock = 1_000_000
  logs = []
  plugIn()
})
afterEach(() => {
  _resetConfigAccountsForTest()
  _resetSessionAccountsForTest()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('R1: start on A, switch to B, kill, Don\'t open, a listing of This computer: B is kept', () => {
  it('the record keeps B where the tab record\'s clean-up has run', () => {
    const sessionsFile = join(dir, 'CONFIG', 'session-accounts.json')
    const plugSessions = () => { _resetSessionAccountsForTest(); initSessionAccounts({ file: () => sessionsFile, primaryProfileId: () => PRIMARY, profileProviderId: () => PROFILES, now: () => clock }) }
    plugSessions()
    // Start on A: the launch, then the app's save of its tabs.
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteSavedSessions({ sessions: [{ id: TAB, label: 'web', sessionType: 'local', provider: PROFILES, profileId: A, configId: X }], activeSessionId: null, savedAt: clock })
    // Switch to B: the tab is pinned and restarted, and the restart's spawn names B.
    clock += 1000
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: B })
    noteSavedSessions({ sessions: [{ id: TAB, label: 'web', sessionType: 'local', provider: PROFILES, profileId: B, configId: X }], activeSessionId: null, savedAt: clock })
    expect(sessionAccountEntries().map((e) => e.accountId)).toEqual([B])
    // The kill: both records start again from their files.
    plugIn()
    plugSessions()
    // Don't open: a save of no tabs (and the saved tabs' file cleared).
    noteSavedSessions({ sessions: [], activeSessionId: null, savedAt: clock })
    // An Accounts listing of This computer: the tab's entry goes.
    noteThisComputerListing({ helper: { state: 'ready' }, sessions: [] })
    expect(sessionAccountEntries(), 'the clean-up really ran').toEqual([])
    expect(configAccountEntries()).toEqual([{ configId: X, providerId: PROFILES, accountId: B }])
  })
})

describe('R2: two configs keep their own', () => {
  it('X on A and Y on C, in either order; starting one never changes the other', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    expect(on(X)).toBe(A)
    expect(on(Y)).toBe(C)
    plugIn()
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: B })
    expect(on(X)).toBe(A)
    expect(on(Y)).toBe(B)
  })
})

describe('R3: This computer and a machine keep one each', () => {
  it('the same config id with no machine and with a device id: two entries, each for its own place', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES, machineId: DID, accountId: B })
    expect(on(X)).toBe(A)
    expect(on(X, PROFILES, DID)).toBe(B)
    expect(on(X, PROFILES, OTHER_DID)).toBeUndefined()
    noteConfigLaunch({ configId: X, providerId: PROFILES, machineId: OTHER_DID, accountId: C })
    expect(configAccountEntries()).toHaveLength(3)
    expect(on(X)).toBe(A)
  })

  it('and each provider keeps its own: a registry provider takes its registry account', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A, providerAccountId: ACCT_B })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, profileId: A, providerAccountId: ACCT_A })
    expect(on(X)).toBe(A)
    expect(on(X, REGISTRY)).toBe(ACCT_A)
  })
})

describe('R4 (main half): a switched registry-provider config keeps its new account', () => {
  it('a launch on A, then on B; the kill and Don\'t open leave B', () => {
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_A })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_B })
    plugIn()
    expect(on(X, REGISTRY)).toBe(ACCT_B)
  })
})

describe('what writes, and what does not', () => {
  it('a start that names no account writes nothing, and leaves a record as it is', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES })
    noteConfigLaunch({ configId: Y, providerId: REGISTRY })
    expect(configAccountEntries()).toEqual([])
    expect(existsSync(file)).toBe(false)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES })
    expect(on(X)).toBe(A)
  })

  it('a start on the account already recorded touches no file', () => {
    const write = vi.fn()
    plugIn({ write })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    expect(write).toHaveBeenCalledTimes(1)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A, seedOnly: true })
    expect(write).toHaveBeenCalledTimes(1)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: B })
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('a seed (a restored tab\'s first start, a kept tab\'s re-attach) fills an empty key and never changes one', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A, seedOnly: true })
    expect(on(X)).toBe(A)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: B, seedOnly: true })
    expect(on(X)).toBe(A)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: B })
    expect(on(X)).toBe(B)
  })

  // Review round 1, MINOR 2: with Resuming sessions set to Ask each time, the
  // Start picker of a restored tab can start it on another account than the
  // one its saved tab named. That is a choice made at the restore, and the
  // record follows it; the same restore confirmed on its own account is not.
  it('a restored tab\'s first start on another account than its saved tab named is a choice; on its own, a seed', () => {
    const tab = (id: string, profileId: string) => ({ id, label: 'x', sessionType: 'local', provider: PROFILES, configId: X, profileId })
    seedConfigAccounts({ sessions: [tab('t1', A), tab('t2', A)] })
    expect(on(X)).toBe(A)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A, seedOnly: true, sessionId: 't2' })
    expect(on(X), 'confirmed on its own account: a seed').toBe(A)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: B, seedOnly: true, sessionId: 't1' })
    expect(on(X), 'picked another account at the restore: a choice').toBe(B)
    // Read once: the same tab's later seed-only note, and a tab the load did
    // not hold, are seeds as before.
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: C, seedOnly: true, sessionId: 't1' })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: C, seedOnly: true, sessionId: 't9' })
    expect(on(X)).toBe(B)
  })

  // Review round 2, MAJOR: that rule is This computer's only. A tab on a
  // machine never gets the Start picker, so a first start there on another
  // account than its saved tab named is a re-attach built with the config's
  // own stored account, not a choice: it stays a seed, even given the tab id.
  it('a machine tab\'s first start on another account than its saved tab named stays a seed', () => {
    seedConfigAccounts({ sessions: [{ id: 't1', label: 'x', sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID, provider: PROFILES, configId: X, profileId: B }] })
    expect(on(X, PROFILES, DID)).toBe(B)
    noteConfigLaunch({ configId: X, providerId: PROFILES, machineId: DID, accountId: A, seedOnly: true, sessionId: 't1' })
    expect(on(X, PROFILES, DID)).toBe(B)
  })

  it('the file holds ids and a time only', () => {
    noteConfigLaunch({ configId: X, providerId: REGISTRY, machineId: DID, accountId: ACCT_A })
    expect(onDisk()).toEqual({ version: 1, configs: [{ configId: X, providerId: REGISTRY, accountId: ACCT_A, machineId: DID, at: clock }] })
  })

  it.each([
    ['a config id with a path in it', { configId: '../x', providerId: PROFILES, profileId: A }],
    ['a config id past 64', { configId: 'a'.repeat(65), providerId: PROFILES, profileId: A }],
    ['no config id', { providerId: PROFILES, profileId: A }],
    ['a provider it does not know', { configId: X, providerId: 'other', profileId: A }],
    ['a profile id with a path in it', { configId: X, providerId: PROFILES, profileId: '..\\..\\.x' }],
    ['a registry account that is no registry id', { configId: X, providerId: REGISTRY, providerAccountId: A }],
    ['a machine that is no device id', { configId: X, providerId: PROFILES, machineId: 'rocky.lan', accountId: A }],
    ['an account named as an object', { configId: X, providerId: PROFILES, profileId: { toString: () => A } }],
  ])('drops %s, writing nothing', (_what, note) => {
    noteConfigLaunch(note as never)
    expect(configAccountEntries()).toEqual([])
    expect(existsSync(file)).toBe(false)
  })

  it('never throws: not plugged in, or a write that fails', () => {
    _resetConfigAccountsForTest()
    expect(() => noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })).not.toThrow()
    expect(configAccountEntries()).toEqual([])
    plugIn({ write: () => { throw new Error('disk full') } })
    expect(() => noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })).not.toThrow()
    expect(logs.some((l) => l.includes('was not written'))).toBe(true)
    expect(() => seedConfigAccounts(null)).not.toThrow()
    expect(() => forgetConfigsNotIn('x')).not.toThrow()
    expect(() => forgetAccountEverywhere(42 as never)).not.toThrow()
    expect(() => forgetConfigAccounts(null as never)).not.toThrow()
  })
})

describe('what removes an entry', () => {
  it('a config that leaves the saved list takes its entries, every place and provider; another config keeps its own', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES, machineId: DID, accountId: B })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_A })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    forgetConfigsNotIn([{ id: Y, label: 'y' }, { id: 'cfgZ', label: 'z' }])
    expect(configAccountEntries()).toEqual([{ configId: Y, providerId: PROFILES, accountId: C }])
    plugIn()
    expect(configAccountEntries()).toEqual([{ configId: Y, providerId: PROFILES, accountId: C }])
  })

  it('an empty list, or one that is not a list of configs, removes nothing', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    forgetConfigsNotIn([])
    forgetConfigsNotIn(undefined)
    forgetConfigsNotIn([{ id: Y }, 'cfgZ'])
    forgetConfigsNotIn([{ id: Y }, { label: 'no id' }])
    expect(on(X)).toBe(A)
  })

  it('an account that goes takes its entries, everywhere; another account keeps its own', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, machineId: DID, accountId: A })
    noteConfigLaunch({ configId: 'cfgZ', providerId: PROFILES, profileId: C })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_A })
    forgetAccountEverywhere(A)
    forgetAccountEverywhere(ACCT_A)
    expect(configAccountEntries()).toEqual([{ configId: 'cfgZ', providerId: PROFILES, accountId: C }])
  })

  it('a config\'s own forget: one provider, or every one', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_A })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, machineId: DID, accountId: ACCT_B })
    noteConfigLaunch({ configId: Y, providerId: REGISTRY, providerAccountId: ACCT_A })
    forgetConfigAccounts(X, REGISTRY)
    expect(configAccountEntries().map((e) => [e.configId, e.providerId])).toEqual([[X, PROFILES], [Y, REGISTRY]])
    forgetConfigAccounts(X)
    expect(configAccountEntries().map((e) => e.configId)).toEqual([Y])
  })

  it('a config\'s own forget of this computer only: the machine entries and the other provider stay', () => {
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES, machineId: DID, accountId: B })
    noteConfigLaunch({ configId: X, providerId: REGISTRY, providerAccountId: ACCT_A })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: A })
    forgetConfigAccounts(X, PROFILES, true)
    expect(on(X, PROFILES)).toBeUndefined()
    expect(on(X, PROFILES, DID)).toBe(B)
    expect(on(X, REGISTRY)).toBe(ACCT_A)
    expect(on(Y, PROFILES)).toBe(A)
  })

  it(`past ${CONFIG_ACCOUNTS_MAX}, the entry written longest ago goes first`, () => {
    // In memory: a write per launch here would be thousands of files on disk.
    plugIn({ read: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }) }, write: () => {} })
    for (let i = 0; i < CONFIG_ACCOUNTS_MAX; i++) {
      clock += 1
      noteConfigLaunch({ configId: `cfg${i}`, providerId: PROFILES, profileId: A })
    }
    // cfg0, added first, is written again on another account: now the newest
    // written, so the next entry past the cap takes cfg1 (written longest ago).
    clock += 1
    noteConfigLaunch({ configId: 'cfg0', providerId: PROFILES, profileId: B })
    expect(configAccountEntries()).toHaveLength(CONFIG_ACCOUNTS_MAX)
    clock += 1
    noteConfigLaunch({ configId: `cfg${CONFIG_ACCOUNTS_MAX}`, providerId: PROFILES, profileId: A })
    const ids = configAccountEntries().map((e) => e.configId)
    expect(ids).toHaveLength(CONFIG_ACCOUNTS_MAX)
    expect(ids).not.toContain('cfg1')
    expect(ids).toContain('cfg0')
    expect(ids).toContain(`cfg${CONFIG_ACCOUNTS_MAX}`)
  })
})

describe('the seed from the saved tabs (a first run of this build)', () => {
  const tab = (over: Record<string, unknown>) => ({ id: 't', label: 'x', sessionType: 'local', provider: PROFILES, ...over })

  it('each key with no record takes the account its saved tab names; where copies differ, the last in the list', () => {
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    seedConfigAccounts({
      sessions: [
        tab({ id: 't1', configId: X, profileId: A }),
        tab({ id: 't2', configId: X, profileId: B }),
        tab({ id: 't3', configId: Y, profileId: A }),
        tab({ id: 't4', configId: X, provider: REGISTRY, providerAccountId: ACCT_A }),
        tab({ id: 't5', configId: X, sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID, profileId: A }),
        tab({ id: 't6', configId: X, sessionType: 'ssh', remoteVia: 'helper', remoteDid: OTHER_DID, provider: REGISTRY, providerAccountId: ACCT_B }),
      ],
      activeSessionId: null,
      savedAt: clock,
    })
    expect(on(X)).toBe(B)
    expect(on(Y), 'a key that has a record is never changed').toBe(C)
    expect(on(X, REGISTRY)).toBe(ACCT_A)
    expect(on(X, PROFILES, DID)).toBe(A)
    expect(on(X, REGISTRY, OTHER_DID)).toBe(ACCT_B)
  })

  it('a tab that names no account, a terminal only tab, Ask Conductor, a tab with no config and the usual SSH path seed nothing', () => {
    seedConfigAccounts({
      sessions: [
        tab({ id: 't1', configId: X }),
        tab({ id: 't2', configId: X, profileId: A, shellOnly: true }),
        tab({ id: 't3', configId: X, profileId: A, kind: 'ask' }),
        tab({ id: 't4', profileId: A }),
        tab({ id: 't5', configId: X, sessionType: 'ssh', profileId: A }),
        tab({ id: 't6', configId: X, sessionType: 'ssh', remoteVia: 'helper', profileId: A }),
      ],
    })
    expect(configAccountEntries()).toEqual([])
    expect(existsSync(file)).toBe(false)
  })

  it('at session:load: the wrapped load answers the same state, seeded; a load that fails fails as it did', async () => {
    const state = { sessions: [tab({ id: 't1', configId: X, profileId: A })], activeSessionId: null, savedAt: clock }
    await expect(seedConfigAccountsOnLoad(async () => state)()).resolves.toBe(state)
    expect(on(X)).toBe(A)
    await expect(seedConfigAccountsOnLoad(async () => null)()).resolves.toBeNull()
    const gone = new Error('unreadable')
    await expect(seedConfigAccountsOnLoad(async () => { throw gone })()).rejects.toBe(gone)
    expect(on(X)).toBe(A)
  })
})

describe('the file', () => {
  it('is read once, at the first ask; every later ask is answered from memory', () => {
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, JSON.stringify({ version: 1, configs: [{ configId: X, providerId: PROFILES, accountId: A, at: 1 }] }))
    const read = vi.fn((f: string) => readFileSync(f, 'utf8'))
    plugIn({ read })
    expect(read).not.toHaveBeenCalled()
    expect(on(X)).toBe(A)
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    expect(on(Y)).toBe(C)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('the read and write deps are its only file access', () => {
    const elsewhere = join(dir, 'never-made', CONFIG_ACCOUNTS_FILE)
    const texts: string[] = []
    const read = vi.fn((_f: string): string => JSON.stringify({ version: 1, configs: [{ configId: X, providerId: PROFILES, accountId: A, at: 1 }] }))
    const write = vi.fn((_f: string, text: string) => { texts.push(text) })
    plugIn({ file: () => elsewhere, read, write })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    expect(read).toHaveBeenCalledWith(elsewhere)
    expect(write.mock.calls.map((c) => c[0])).toEqual([elsewhere])
    expect(JSON.parse(texts[0]).configs.map((e: { configId: string }) => e.configId)).toEqual([X, Y])
    expect(existsSync(join(dir, 'never-made')), 'no folder made, no file written by anything else').toBe(false)
  })

  it('one that could not be read is never written over until a read succeeds', () => {
    let fail = true
    const read = vi.fn((f: string): string => {
      if (fail) throw Object.assign(new Error('locked'), { code: 'EBUSY' })
      return readFileSync(f, 'utf8')
    })
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, JSON.stringify({ version: 1, configs: [{ configId: X, providerId: PROFILES, accountId: A, at: 1 }] }))
    plugIn({ read })
    noteConfigLaunch({ configId: Y, providerId: PROFILES, profileId: C })
    expect(onDisk().configs.map((e) => e.configId), 'the file is as it was').toEqual([X])
    expect(logs.some((l) => l.includes('could not be read'))).toBe(true)
    fail = false
    noteConfigLaunch({ configId: 'cfgZ', providerId: PROFILES, profileId: B })
    expect(onDisk().configs.map((e) => e.configId).sort()).toEqual([X, Y, 'cfgZ'].sort())
  })

  it('one that does not parse starts again, and says so in the log', () => {
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, '{ not json')
    plugIn()
    expect(configAccountEntries()).toEqual([])
    expect(logs.some((l) => l.includes('did not parse'))).toBe(true)
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    expect(onDisk().configs.map((e) => e.configId)).toEqual([X])
  })

  it('an entry that does not check is dropped at load, the rest kept', () => {
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, JSON.stringify({
      version: 1,
      configs: [
        { configId: X, providerId: PROFILES, accountId: A, at: 1 },
        { configId: '../y', providerId: PROFILES, accountId: A, at: 1 },
        { configId: Y, providerId: 'other', accountId: A, at: 1 },
        { configId: Y, providerId: REGISTRY, accountId: A, at: 1 },
        { configId: Y, providerId: PROFILES, accountId: A, machineId: 'host', at: 1 },
        { configId: Y, providerId: PROFILES, accountId: B, machineId: DID, at: 1, email: 'a@b.co' },
        'x',
      ],
    }))
    plugIn()
    expect(configAccountEntries()).toEqual([
      { configId: X, providerId: PROFILES, accountId: A },
      { configId: Y, providerId: PROFILES, accountId: B, machineId: DID },
    ])
  })
})

describe('the change hook (the push to the window)', () => {
  it('is told the list, ids only, on a change and only then', () => {
    const seen: unknown[] = []
    const off = onConfigAccountsChanged((list) => { seen.push(list) })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    noteConfigLaunch({ configId: X, providerId: PROFILES })
    forgetConfigsNotIn([{ id: X }])
    forgetAccountEverywhere(B)
    expect(seen).toEqual([[{ configId: X, providerId: PROFILES, accountId: A }]])
    for (const e of seen[0] as Array<Record<string, unknown>>) expect(Object.keys(e).sort()).toEqual(['accountId', 'configId', 'providerId'])
    forgetConfigAccounts(X)
    expect(seen).toHaveLength(2)
    expect(seen[1]).toEqual([])
    off()
    noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })
    expect(seen).toHaveLength(2)
  })

  it('a hook that throws stops neither the write nor another hook', () => {
    const seen: unknown[] = []
    onConfigAccountsChanged(() => { throw new Error('gone') })
    onConfigAccountsChanged((list) => { seen.push(list) })
    expect(() => noteConfigLaunch({ configId: X, providerId: PROFILES, profileId: A })).not.toThrow()
    expect(seen).toHaveLength(1)
    expect(onDisk().configs).toHaveLength(1)
  })
})
