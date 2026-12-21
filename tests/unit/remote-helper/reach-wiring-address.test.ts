/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): what the app's one owner of the tries is plugged into (remote-helper/index.ts `remoteReach`):
 *
 * - `ping`: one echo to the machine's HOST as its record has it (host-ping.ts pingOnce, which refuses anything that is not a host),
 *   with the owner's signal; a machine that is not added, or whose record cannot be read, is not pinged;
 * - `address`: this computer's address towards the machine (reach-address.ts addressToward over the record's host and port), with the
 *   one its record remembers (`seenFrom`); none where it could not be read, or the machine is not added;
 * - `succeeded`: a look that listed, a Check that passed, tells the record the address now (noteSeenFrom), once at a time for a
 *   machine, and a failure of any kind costs nothing; a record store without the call (an older one) is left alone;
 * - the log never carries an address.
 *
 * The two hooks are the DEPS of the remote helper (reachPing, reachAddress), given here by the test: no ping, no name lookup and no socket is made
 * by this file (reach-no-hooks-no-process.test.ts proves that a remote helper plugged in without them makes none).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { listRemoteSessions, noteMachineChecked, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import type { ReachDeps } from '../../../src/main/remote-helper/reach'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { FakeSsh } from './fake-ssh'

const pings: Array<{ host: string; signal: AbortSignal | undefined }> = []
const reads: Array<{ host: unknown; port: unknown; signal: AbortSignal | undefined }> = []
let pingAnswer: boolean | null = true
let addressAnswer: Promise<string | null> | (() => Promise<string | null>) = Promise.resolve('198.51.100.9')
// What the app's own wiring (ipc/remote-machines-handlers.ts) hands the remote helper as reachPing and reachAddress: the test's own, which record
// what they were asked and never start a process, resolve a name or open a socket.
const reachPing = async (host: string, signal?: AbortSignal): Promise<boolean | null> => { pings.push({ host, signal }); return pingAnswer }
const reachAddress = (host: string, port: number, signal?: AbortSignal): Promise<string | null> => { reads.push({ host, port, signal }); return typeof addressAnswer === 'function' ? addressAnswer() : addressAnswer }
const owners: ReachDeps[] = []
vi.mock('../../../src/main/remote-helper/reach', async (orig) => {
  const m = await orig<typeof import('../../../src/main/remote-helper/reach')>()
  return { ...m, createReach: (deps: ReachDeps) => { owners.push(deps); return m.createReach(deps) } }
})

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 2222, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
let logs: string[] = []
let noted: Array<[string, string]> = []
let store = ''

function plugIn(over: { machine?: Partial<RemoteMachineRecord>; noteSeenFrom?: false | ((did: string, a: string) => void); getThrows?: boolean } = {}): void {
  const machine = { ...MACHINE, ...(over.machine ?? {}) } as RemoteMachineRecord
  const ssh = new FakeSsh({ answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` } : { code: 1 }) })
  const machines = {
    findByTarget: (t: { host: string; port: number; username: string }) => (t.host === machine.host ? machine : undefined),
    get: (did: string) => { if (over.getThrows) throw new Error('unreadable'); return did === machine.did ? machine : undefined },
    list: () => [machine],
    installId: () => INSTALL,
    noteLookAnswered: () => {},
    ...(over.noteSeenFrom === false ? {} : { noteSeenFrom: over.noteSeenFrom ?? ((did: string, a: string) => { noted.push([did, a]) }) }),
  }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: machines as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    reachPing,
    reachAddress,
    signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {} },
  })
}
const owner = (): ReachDeps => owners[owners.length - 1]
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) }

beforeEach(() => {
  pings.length = 0; reads.length = 0; owners.length = 0; logs = []; noted = []
  pingAnswer = true
  addressAnswer = Promise.resolve('198.51.100.9')
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-wire-'))
})
afterEach(() => { setRemoteHelperDeps(null); fs.rmSync(store, { recursive: true, force: true }) })

describe('ping', () => {
  it('asks host-ping for the record\'s host with the owner\'s signal, and gives its answer as it is', async () => {
    plugIn()
    await listRemoteSessions()
    const ac = new AbortController()
    for (const answer of [true, false, null]) {
      pingAnswer = answer
      expect(await owner().ping!(MACHINE.did, ac.signal)).toBe(answer)
    }
    expect(pings.map((p) => p.host)).toEqual(['pi.lan', 'pi.lan', 'pi.lan'])
    expect(pings[0].signal).toBe(ac.signal)
  })

  it('a machine that is not added, or whose record cannot be read, is not pinged', async () => {
    plugIn()
    await listRemoteSessions()
    expect(await owner().ping!('e'.repeat(32), new AbortController().signal)).toBeNull()
    expect(pings).toEqual([])
    setRemoteHelperDeps(null)
    plugIn({ getThrows: true })
    await listRemoteSessions().catch(() => {})
    expect(await owner()?.ping?.(MACHINE.did, new AbortController().signal)).toBeNull()
    expect(pings).toEqual([])
  })
})

describe('address', () => {
  it('reads this computer\'s address towards the record\'s host and port, with what the record remembers', async () => {
    plugIn({ machine: { seenFrom: '192.0.2.7' } })
    await listRemoteSessions()
    const ac = new AbortController()
    expect(await owner().address!(MACHINE.did, ac.signal)).toEqual({ now: '198.51.100.9', was: '192.0.2.7' })
    expect(reads.at(-1)).toMatchObject({ host: 'pi.lan', port: 2222 })
    expect(reads.at(-1)?.signal).toBe(ac.signal)
  })

  it('none remembered reads null for was; an address that could not be read, or a machine not added, reads none', async () => {
    plugIn()
    await listRemoteSessions()
    expect(await owner().address!(MACHINE.did, new AbortController().signal)).toEqual({ now: '198.51.100.9', was: null })
    addressAnswer = Promise.resolve(null)
    expect(await owner().address!(MACHINE.did, new AbortController().signal)).toBeNull()
    addressAnswer = () => Promise.reject(new Error('socket'))
    expect(await owner().address!(MACHINE.did, new AbortController().signal)).toBeNull()
    const before = reads.length
    expect(await owner().address!('e'.repeat(32), new AbortController().signal)).toBeNull()
    expect(reads.length).toBe(before)
  })
})

describe('a success remembers the address', () => {
  it('a look that listed tells the record the address now, once', async () => {
    plugIn()
    await listRemoteSessions()
    await flush()
    expect(noted).toEqual([[MACHINE.did, '198.51.100.9']])
    expect(reads.at(-1)).toMatchObject({ host: 'pi.lan', port: 2222 })
  })

  it('a Check that passed does too, and one that failed does not', async () => {
    plugIn()
    noteMachineChecked(MACHINE.did, true)
    await flush()
    expect(noted).toEqual([[MACHINE.did, '198.51.100.9']])
    noted.length = 0
    noteMachineChecked(MACHINE.did, false)
    await flush()
    expect(noted).toEqual([])
  })

  it('one read at a time for a machine: a second success while the first is reading makes none', async () => {
    plugIn()
    await listRemoteSessions()
    await flush()
    noted.length = 0
    reads.length = 0
    let release: (a: string | null) => void = () => {}
    addressAnswer = () => new Promise<string | null>((r) => { release = r })
    owner().succeeded!(MACHINE.did)
    owner().succeeded!(MACHINE.did)
    owner().succeeded!(MACHINE.did)
    await flush()
    expect(reads).toHaveLength(1)
    release('203.0.113.4')
    await flush()
    expect(noted).toEqual([[MACHINE.did, '203.0.113.4']])
    // Free again once it ended.
    addressAnswer = Promise.resolve('203.0.113.4')
    owner().succeeded!(MACHINE.did)
    await flush()
    expect(reads).toHaveLength(2)
  })

  it('an address that could not be read, a read that fails, a record that throws, a machine not added and a store without the call cost nothing', async () => {
    plugIn()
    await listRemoteSessions()
    await flush()
    noted.length = 0
    addressAnswer = Promise.resolve(null)
    owner().succeeded!(MACHINE.did)
    await flush()
    addressAnswer = () => Promise.reject(new Error('socket'))
    owner().succeeded!(MACHINE.did)
    await flush()
    owner().succeeded!('e'.repeat(32))
    await flush()
    expect(noted).toEqual([])
    setRemoteHelperDeps(null)
    plugIn({ noteSeenFrom: () => { throw new Error('disk') } })
    addressAnswer = Promise.resolve('198.51.100.9')
    await listRemoteSessions()
    await flush()
    setRemoteHelperDeps(null)
    plugIn({ noteSeenFrom: false })
    const before = reads.length
    await listRemoteSessions()
    await flush()
    expect(reads.length).toBe(before)
  })

  it('no log line carries an address', async () => {
    plugIn({ machine: { seenFrom: '192.0.2.7' } })
    await listRemoteSessions()
    await flush()
    noteMachineChecked(MACHINE.did, true)
    await flush()
    await owner().address!(MACHINE.did, new AbortController().signal)
    // (The owner's own log lines are checked in reach-ping.test.ts, and the record's write in machine-seen-from.test.ts.)
    for (const line of logs) {
      expect(line).not.toContain('198.51.100.9')
      expect(line).not.toContain('192.0.2.7')
    }
  })
})
