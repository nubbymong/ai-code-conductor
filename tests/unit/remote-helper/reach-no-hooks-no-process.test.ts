/**
 * 2.1.3-beta.42 (lane REACH41, PR 6, review round): the owner of the tries starts a ping, resolves a name or opens a socket ONLY
 * where the app's own wiring (ipc/remote-machines-handlers.ts) hands the remote helper `reachPing` and `reachAddress`. A test
 * that plugs the remote helper in without them, which is every test that registers a machine and lets a try read silent or a
 * success reach its record, starts nothing and resolves nothing, however the machine answers.
 *
 * The spies sit on child_process, dns and dgram themselves (what the ping and the address would have to go through); each only
 * records and refuses, so even a failure of this guard starts no process and resolves no name on the computer that runs it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { setRemoteHelperDeps } from '../../../src/main/remote-helper'
import type { Reach } from '../../../src/main/remote-helper/reach'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { FakeSsh } from './fake-ssh'
import { FakeClock, fakeWaiter, settle } from './reach-fixtures'

const touched: string[] = []
vi.mock('child_process', async (orig) => {
  const m = await orig<typeof import('child_process')>()
  const refuse = (name: string) => (): never => { touched.push(`child_process.${name}`); throw new Error(`no process in a unit test (${name})`) }
  return { ...m, execFile: refuse('execFile'), execFileSync: refuse('execFileSync'), exec: refuse('exec'), execSync: refuse('execSync'), spawn: refuse('spawn'), spawnSync: refuse('spawnSync'), fork: refuse('fork') }
})
vi.mock('dns', async (orig) => {
  const m = await orig<typeof import('dns')>()
  const lookup = (): Promise<never> => { touched.push('dns.promises.lookup'); return Promise.reject(new Error('no name lookup in a unit test')) }
  return { ...m, lookup: (): never => { touched.push('dns.lookup'); throw new Error('no name lookup in a unit test') }, promises: { ...m.promises, lookup } }
})
vi.mock('dgram', async (orig) => {
  const m = await orig<typeof import('dgram')>()
  return { ...m, createSocket: (): never => { touched.push('dgram.createSocket'); throw new Error('no socket in a unit test') } }
})
const made: Reach[] = []
const depsSeen: Array<{ ping?: unknown; address?: unknown; succeeded?: unknown }> = []
vi.mock('../../../src/main/remote-helper/reach', async (orig) => {
  const m = await orig<typeof import('../../../src/main/remote-helper/reach')>()
  return { ...m, createReach: (deps: Parameters<typeof m.createReach>[0]) => { depsSeen.push(deps); const r = m.createReach(deps); made.push(r); return r } }
})

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const clock = new FakeClock()

function plugIn(extra: Record<string, unknown> = {}): void {
  const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out' }) })
  const machines = {
    findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32),
    noteLookAnswered: () => {}, noteSeenFrom: () => {},
  }
  setRemoteHelperDeps({
    platform: 'win32', settings: () => ({}), machines: machines as unknown as RemoteMachines, runner: ssh, bundledSha256: () => SHA,
    systemPrefersDark: () => true, log: () => {}, reachClock: clock, ...extra,
  })
}

beforeEach(() => { touched.length = 0; made.length = 0; depsSeen.length = 0 })
afterEach(() => { setRemoteHelperDeps(null) })

describe('the remote helper plugged in without the ping and the address', () => {
  it('a silent outage and a success start no process, resolve no name and open no socket', async () => {
    plugIn()
    const reach = made[made.length - 1]
    expect(reach).toBeDefined()
    // The tab's own first try reads silent: the moment a ping and an address read are owed.
    const tab = fakeWaiter(clock, { id: 'tab-a', did: MACHINE.did, script: [{ kind: 'machine', how: 'silent' }] })
    void reach.wait(tab).catch(() => {})
    await settle()
    await clock.advance(5 * 60 * 1000)
    // A success of the machine (a link that came up) is the moment its address would be remembered.
    reach.linked(MACHINE.did)
    await settle()
    expect(touched).toEqual([])
    expect(reach.machines().find((m) => m.did === MACHINE.did)?.changed).toBeUndefined()
  })

  it('the owner is made with no ping, no address read and no success hook', () => {
    plugIn()
    expect(depsSeen).toHaveLength(1)
    expect(depsSeen[0].ping).toBeUndefined()
    expect(depsSeen[0].address).toBeUndefined()
    expect(depsSeen[0].succeeded).toBeUndefined()
    expect(touched).toEqual([])
  })
})

describe('where the real ping and the real address reader are plugged in', () => {
  it('only the app\'s own wiring (ipc/remote-machines-handlers.ts) imports them; the remote helper and its owner never do', () => {
    const root = path.resolve(__dirname, '../../../src/main')
    const importers: string[] = []
    for (const rel of fs.readdirSync(root, { recursive: true }) as string[]) {
      if (!/\.ts$/.test(rel)) continue
      const text = fs.readFileSync(path.join(root, rel), 'utf8')
      if (/from '[^']*\/(host-ping|reach-address)'/.test(text)) importers.push(rel.split(path.sep).join('/'))
    }
    // (reach-address.ts reads the host through host-ping's own boundary rule; nothing else imports either.)
    expect(importers.sort()).toEqual(['ipc/remote-machines-handlers.ts', 'remote-helper/reach-address.ts'])
  })
})
