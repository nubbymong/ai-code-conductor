/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 4): the left-running cards through main, from a saved state to the press on a card.
 * The real remote-helper module with a fake holder and a fake ssh (as reach-press-door.test.ts): a state is noted as the app's save
 * (and first load) notes it, the owner's look settles each card, the window's view lists them, and the press door
 * (pty:reconnectHeld, pressRemoteTab) takes a card id.
 *
 * - a card whose machine lists its session is Ready, and one whose machine answers with no such session is Ended; nothing is held,
 *   launched or attached for either;
 * - Ended stays Ended whatever a later list says; the press answers `ended` and makes no ssh;
 * - a card whose machine is silent waits (it is in no tab list), and the press answers `started` and the owner looks at once;
 * - an id main did not read (not a card, a tab's, another form of it) answers `gone`, and so does a card of a machine this app has not
 *   added, which also makes no try; the window sends nothing that names a machine;
 * - a card that is removed (or opened as a tab) from the next saved state leaves the lists and the owner.
 *
 * Time is a fake clock plugged into the owner (the deps' reachClock) and moved by tickOwner, never waited for: the only real waiting is the
 * few milliseconds the fake ssh's own I/O takes between two steps of it.
 *
 * Mutants this must catch: a card that launches or holds; a press that answers started for an id main never read; Ended brought back by a
 * list; a card of an unknown machine that makes a try; a card kept after its save dropped it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { listRemoteSessions, noteMachineChecked, pressRemoteTab, remoteReachView, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { noteSavedCards } from '../../../src/main/remote-helper/cards-note'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeClock, tickOwner } from './reach-fixtures'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const OTHER_DID = 'fedcba9876543210fedcba9876543210'
const INSTALL = 'f'.repeat(32)

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let clock: FakeClock
let ssh: FakeSsh
let logs: string[] = []
const signalDeps: RemoteSignalDeps = { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {} }

function plugIn(): void {
  clock = new FakeClock()
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32', settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: (did: string) => (did === MACHINE.did ? MACHINE : undefined), list: () => [MACHINE], installId: () => INSTALL, noteLookAnswered: () => {} } as unknown as RemoteMachines,
    runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: (m) => logs.push(m), signals: signalDeps, reachClock: clock,
  })
}

function linuxRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

/** A holder that runs its program (a session kept for the card). */
function running(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.launch = { t: 'term.launch' } as never
  h.child = 'running'
  return h
}

/** The machine answers a list with these holders (and nothing else is asked of it). */
function host(holders: FakeHolder[]): void {
  ssh.host = {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'list') {
        const sessions = holders.filter((x) => x.launch && !x.ended).map(linuxRecord)
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      return { code: 1 }
    },
  }
}

const silent = (): void => {
  const timedOut = { code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out' }
  ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : timedOut) }
}

const card = (id: string, did = MACHINE.did, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  sessionId: id, host: 'pi.lan', username: 'dev', remotePath: '~/work', mux: 'helper', did, label: id, detachedAt: 1, ...extra,
})
const save = (cards: unknown[], sessions: unknown[] = []): void => noteSavedCards({ sessions, detachedRemotes: cards, activeSessionId: null, savedAt: 1 })

/** Fake time passes, step by step, with the fake ssh's own I/O settled between the steps (reach-fixtures tickOwner). */
const pause = (ms: number): Promise<void> => tickOwner(clock, ms)
/** Until `ok`, at most `ms` of fake time, a few steps at a time. */
async function until(what: string, ok: () => boolean, ms = 60_000): Promise<void> {
  for (let spent = 0; !ok(); spent += 100) {
    if (spent > ms) throw new Error(`gave up waiting for ${what} after ${ms} ms of fake time: ${JSON.stringify(remoteReachView())} calls=${ssh.scripts().slice(-10).join(',')} logs=${logs.slice(-4).join(' | ')}`)
    await pause(100)
  }
}
const cardsNow = () => remoteReachView().cards
const nothingStarted = () => !ssh.calls.some((c) => c.script === 'hold' || c.script === 'launch')

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-cards-'))
  logs = []
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  save([])
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a card by what its machine lists', () => {
  it('the machine lists its session: Ready; one it answers it does not hold: Ended; nothing is held, launched or attached', async () => {
    host([running('c-ready')])
    save([card('c-ready'), card('c-ended')])
    await until('both settled', () => (cardsNow()?.ready.length ?? 0) + (cardsNow()?.ended.length ?? 0) === 2)
    expect(cardsNow()).toEqual({ ready: ['c-ready'], ended: ['c-ended'] })
    expect(remoteReachView().waiting).toEqual([])
    expect(nothingStarted()).toBe(true)
    // One look for the machine, whatever the number of its cards.
    expect(ssh.scripts().filter((s) => s === 'list')).toHaveLength(1)
  })

  it('Ended stays Ended: a later list that holds the session does not bring the card back, and the press answers ended with no ssh', async () => {
    host([])
    save([card('c-gone')])
    await until('ended', () => cardsNow()?.ended.includes('c-gone') === true)
    host([running('c-gone')])
    save([card('c-gone')])
    // A later list is taken for real: what this app did to the machine makes the kept answer old, and the Machines page's list is a new look.
    noteMachineChecked(MACHINE.did, false)
    const lists = ssh.scripts().filter((x) => x === 'list').length
    const sessions = await listRemoteSessions([MACHINE.did])
    expect(ssh.scripts().filter((x) => x === 'list').length).toBe(lists + 1)
    expect(JSON.stringify(sessions)).toContain('c-gone')
    await pause(200)
    const calls = ssh.calls.length
    expect(pressRemoteTab('c-gone')).toBe('ended')
    await pause(100)
    expect(cardsNow()).toEqual({ ready: [], ended: ['c-gone'] })
    expect(ssh.calls.length).toBe(calls)
  })

  it('a machine that does not answer: the card waits, in no tab list, and the press answers started with a look at once', async () => {
    silent()
    save([card('c-wait')])
    await until('it looked', () => ssh.scripts().includes('list') || ssh.calls.length > 0)
    await pause(100)
    expect(cardsNow()).toBeUndefined()
    expect(remoteReachView().waiting).toEqual([])
    const before = ssh.calls.length
    expect(pressRemoteTab('c-wait')).toBe('started')
    await until('a look at once', () => ssh.calls.length > before, 500)
    // The machine is back and lists it: Ready.
    host([running('c-wait')])
    expect(pressRemoteTab('c-wait')).toBe('started')
    await until('ready', () => cardsNow()?.ready.includes('c-wait') === true, 8000)
    expect(nothingStarted()).toBe(true)
  }, 15_000)
})

describe('the owner runs on the clock it is given', () => {
  it('a card whose machine is silent is tried again at the owner\'s quick times, on that clock: one second after the first look', async () => {
    silent()
    save([card('c-wait')])
    await until('it looked', () => ssh.calls.length > 0)
    const before = ssh.calls.length
    await pause(1_100)
    expect(ssh.calls.length).toBeGreaterThan(before)
  })
})

describe('what main refuses', () => {
  it('an id main did not read is gone: a tab\'s id, a made-up one, the waiter\'s own form of a card\'s', async () => {
    host([running('c-ok')])
    save([card('c-ok')])
    await until('ready', () => cardsNow()?.ready.includes('c-ok') === true)
    for (const id of ['nope', 'card:c-ok', 'c-ok ', 'C-OK', '', 'x'.repeat(201)]) expect(pressRemoteTab(id), id).toBe('gone')
  })

  it('a card of a machine this app has not added: gone, no state, and no try for it', async () => {
    silent()
    save([card('c-unknown', OTHER_DID)])
    await pause(300)
    expect(pressRemoteTab('c-unknown')).toBe('gone')
    expect(ssh.calls).toHaveLength(0)
    expect(cardsNow()).toBeUndefined()
  })

  it('a card that is not a helper card, or has a device id that is not one, is not read at all', async () => {
    silent()
    save([card('t-1', MACHINE.did, { mux: 'tmux' }), card('bad-did', 'nope'), card('no-did', null as never)])
    await pause(300)
    for (const id of ['t-1', 'bad-did', 'no-did']) expect(pressRemoteTab(id)).toBe('gone')
    expect(ssh.calls).toHaveLength(0)
  })
})

describe('a card that leaves', () => {
  it('removed from the next save, or opened as a tab there, it leaves the lists and the owner stops trying for it', async () => {
    silent()
    save([card('c-a'), card('c-b')])
    await pause(200)
    save([card('c-a')], [{ id: 'c-a' }]) // c-a is a tab now; c-b is removed
    await pause(100)
    const calls = ssh.calls.length
    await pause(1500)
    expect(ssh.calls.length).toBe(calls)
    expect(pressRemoteTab('c-b')).toBe('gone')
  }, 10_000)

  it('a card Ready then removed leaves the view', async () => {
    host([running('c-r')])
    save([card('c-r')])
    await until('ready', () => cardsNow()?.ready.includes('c-r') === true)
    save([])
    await until('left', () => cardsNow() === undefined)
    expect(pressRemoteTab('c-r')).toBe('gone')
  })
})
