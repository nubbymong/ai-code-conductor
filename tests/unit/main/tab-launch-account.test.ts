// @vitest-environment node
//
// The account each tab through the session helper was launched on
// (remote-helper/tab-launch-account.ts; owner, 12 Dec 2026), kept so a
// later attach to the same kept session files the tab's usage under that
// account:
//  - a launch writes its entry, an attach reads it, the tab's end drops it;
//  - ids, a time and a one-way digest of the address: never an email;
//  - past 200 entries the oldest launch goes;
//  - a file that cannot be read is not written over until it can be; a file
//    from an older build, or a malformed entry, loads as nothing;
//  - the agreement flag of an attach with no entry is the start's own, in
//    memory.
// Host-safe: only a file in a temp folder of the test's own.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import { join } from 'path'
import {
  TAB_LAUNCH_ACCOUNTS_FILE, TAB_LAUNCH_MAX, _resetTabLaunchAccountsForTest, filesOnAgreement, forgetTabLaunch, initTabLaunchAccounts,
  launchAddressDigest, noteTabLaunch, setFilesOnAgreement, tabLaunchRecord,
} from '../../../src/main/remote-helper/tab-launch-account'

const DID = '0123456789abcdef0123456789abcdef'
const OTHER_DID = 'fedcba9876543210fedcba9876543210'
const PREFIX = 'ccc-tab-launch-'
let dir = ''
let file = ''
let clock = 1_000
const logs: string[] = []

function plug(): void {
  initTabLaunchAccounts({ file: () => file, now: () => clock, log: (m) => logs.push(m) })
}
const onDisk = (): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))

beforeEach(() => {
  dir = fs.mkdtempSync(join(os.tmpdir(), PREFIX))
  file = join(dir, 'CONFIG', TAB_LAUNCH_ACCOUNTS_FILE)
  clock = 1_000
  logs.length = 0
  plug()
})
afterEach(() => {
  _resetTabLaunchAccountsForTest()
  // TEST CLEANUP GUARD: this suite's own temp folder only.
  if (dir && dir.includes(PREFIX)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('a launch is kept, an attach reads it, the end drops it', () => {
  it('a launch writes its machine, its account (or none) and its time; ids only', () => {
    noteTabLaunch('tab-1', DID, 'acct-a')
    noteTabLaunch('tab-2', DID, null)
    expect(tabLaunchRecord('tab-1')).toEqual({ machineId: DID, profileId: 'acct-a', at: 1_000 })
    expect(tabLaunchRecord('tab-2')).toEqual({ machineId: DID, profileId: null, at: 1_000 })
    expect(onDisk()).toEqual({ version: 1, tabs: [{ tabId: 'tab-1', machineId: DID, profileId: 'acct-a', at: 1_000 }, { tabId: 'tab-2', machineId: DID, profileId: null, at: 1_000 }] })
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/@/)
  })

  it('read back by the next run (an attach after a restart of the app)', () => {
    noteTabLaunch('tab-1', DID, 'acct-a')
    _resetTabLaunchAccountsForTest()
    plug()
    expect(tabLaunchRecord('tab-1')).toEqual({ machineId: DID, profileId: 'acct-a', at: 1_000 })
  })

  it('a later launch of the same tab replaces its entry', () => {
    noteTabLaunch('tab-1', DID, 'acct-a')
    clock = 2_000
    noteTabLaunch('tab-1', OTHER_DID, 'acct-b')
    expect(tabLaunchRecord('tab-1')).toEqual({ machineId: OTHER_DID, profileId: 'acct-b', at: 2_000 })
  })

  it('the tab\'s end drops its entry and its agreement flag', () => {
    noteTabLaunch('tab-1', DID, 'acct-a')
    setFilesOnAgreement('tab-1', true)
    forgetTabLaunch('tab-1')
    expect(tabLaunchRecord('tab-1')).toBeUndefined()
    expect(filesOnAgreement('tab-1')).toBe(false)
    expect(onDisk()).toEqual({ version: 1, tabs: [] })
  })

  it('an id, a machine or an account that does not check is never kept (an email is no account id)', () => {
    noteTabLaunch('tab 1', DID, 'acct-a')
    noteTabLaunch('tab-1', 'not-a-did', 'acct-a')
    noteTabLaunch('tab-1', DID, 'someone@example.com')
    expect(tabLaunchRecord('tab-1')).toBeUndefined()
    expect(fs.existsSync(file)).toBe(false)
  })
})

describe('bounded, and safe to load', () => {
  it(`past ${TAB_LAUNCH_MAX} entries the oldest launch goes`, () => {
    for (let i = 0; i <= TAB_LAUNCH_MAX; i++) { clock = 1_000 + i; noteTabLaunch(`tab-${i}`, DID, 'acct-a') }
    expect(tabLaunchRecord('tab-0')).toBeUndefined()
    expect(tabLaunchRecord('tab-1')).toBeDefined()
    expect((onDisk() as { tabs: unknown[] }).tabs).toHaveLength(TAB_LAUNCH_MAX)
  })

  it('a file from an older build, one that does not parse, or a malformed entry loads as nothing, and nothing throws', () => {
    fs.mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    for (const text of ['{"version":0}', 'not json', JSON.stringify({ version: 1, tabs: [{ tabId: 'tab-1', machineId: DID, profileId: 'x@example.com', at: 1 }, { tabId: 'tab-2', machineId: DID, at: 1 }, 'tab-3'] })]) {
      fs.writeFileSync(file, text)
      _resetTabLaunchAccountsForTest()
      plug()
      expect(tabLaunchRecord('tab-1')).toBeUndefined()
      expect(tabLaunchRecord('tab-2')).toBeUndefined()
    }
  })

  it('the address is kept as a one-way digest of its canonical form, and nothing else is written for it', () => {
    const digest = launchAddressDigest(' Me@Example.com ')
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(digest).toBe(launchAddressDigest('me@example.com'))
    expect(digest).not.toBe(launchAddressDigest('you@example.com'))
    noteTabLaunch('tab-1', DID, null, digest)
    expect(tabLaunchRecord('tab-1')).toEqual({ machineId: DID, profileId: null, at: 1_000, addressDigest: digest })
    expect(onDisk()).toEqual({ version: 1, tabs: [{ tabId: 'tab-1', machineId: DID, profileId: null, at: 1_000, addressDigest: digest }] })
    // An address handed where the digest goes is never written.
    noteTabLaunch('tab-2', DID, null, 'me@example.com')
    expect(tabLaunchRecord('tab-2')).toEqual({ machineId: DID, profileId: null, at: 1_000 })
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/@/)
    // A record on disk whose digest does not read keeps its account and no digest.
    fs.writeFileSync(file, JSON.stringify({ version: 1, tabs: [{ tabId: 'tab-3', machineId: DID, profileId: 'acct-a', at: 1, addressDigest: 'me@example.com' }] }))
    _resetTabLaunchAccountsForTest()
    plug()
    expect(tabLaunchRecord('tab-3')).toEqual({ machineId: DID, profileId: 'acct-a', at: 1 })
  })

  it('a file that cannot be read is not written over until it can be', () => {
    // A folder where the file should be: the read fails, not ENOENT.
    fs.mkdirSync(file, { recursive: true })
    noteTabLaunch('tab-1', DID, 'acct-a')
    expect(fs.statSync(file).isDirectory()).toBe(true)
    expect(logs.some((m) => m.includes('could not be read'))).toBe(true)
  })
})

describe('the agreement flag: a start\'s own, in memory', () => {
  it('set and cleared per tab; a launch clears it', () => {
    setFilesOnAgreement('tab-1', true)
    expect(filesOnAgreement('tab-1')).toBe(true)
    expect(filesOnAgreement('tab-2')).toBe(false)
    noteTabLaunch('tab-1', DID, 'acct-a')
    expect(filesOnAgreement('tab-1')).toBe(false)
    setFilesOnAgreement('tab-2', true)
    setFilesOnAgreement('tab-2', false)
    expect(filesOnAgreement('tab-2')).toBe(false)
  })
})
