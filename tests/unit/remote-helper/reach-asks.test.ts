/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the others who ask about a machine go through the same one owner of the tries as the
 * tabs that wait on it (src/main/remote-helper/reach.ts), and a user's press or a passed Check tells it.
 *
 * - the start-up list and the Machines page's list (listRemoteSessions) and the update notice's question
 *   (remoteHelperLiveness) join the look in flight, or take an answer less than 10 s old: one list exec, not one for each
 *   asker; each look reaches the machine's session list once (session-accounts' noteMachineListing);
 * - remoteHelperLiveness keeps its answers: verified with the ids the machine lists, unverified when the list did not
 *   answer, and nothing for a machine that is not added;
 * - a look that listed tells the record the machine answered (noteLookAnswered), a look that did not tells it nothing;
 * - a user opening a tab at a machine (or its Retry) is a press on the owner; a tab a restore brought back is not;
 * - a Check that passed tells the owner (RemoteMachines' `checked`), one that failed does not;
 * - a record whose last Check only could not reach its machine reads reachable again when a look listed there, and no other
 *   record is touched;
 * - what a press changed is not answered from an old answer: the list asked for right after an End, or a Check, is a new look.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { endRemoteSession, forgetMachineReach, forgetRemoteHelperTab, listRemoteSessions, noteMachineChecked, noteRestoredRemoteTabs, remoteHelperLiveness, remoteHelperPty, setRemoteHelperDeps, suspendMachineReach } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { Reach } from '../../../src/main/remote-helper/reach'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

// The owners the app made, to see what is told them; the machine's own list is counted where it is told.
const made: Reach[] = []
const listed: Array<[string, string[]]> = []
vi.mock('../../../src/main/remote-helper/reach', async (orig) => {
  const m = await orig<typeof import('../../../src/main/remote-helper/reach')>()
  return { ...m, createReach: (deps: Parameters<typeof m.createReach>[0]) => { const r = m.createReach(deps); made.push(r); return r } }
})
vi.mock('../../../src/main/session-accounts', async (orig) => {
  const m = await orig<typeof import('../../../src/main/session-accounts')>()
  return { ...m, noteMachineListing: (did: string, ids: string[]) => { listed.push([did, ids]); return m.noteMachineListing(did, ids) } }
})

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const PERSISTENT: SSHOptions = { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }
const INSTALL = 'f'.repeat(32)
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

let logs: string[] = []
let ssh: FakeSsh
let answered: string[] = []
let store = ''

beforeEach(() => { made.length = 0; listed.length = 0; logs = []; answered = []; store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-asks-')) })
afterEach(() => { setRemoteHelperDeps(null); setLinkRetryNotice(undefined); fs.rmSync(store, { recursive: true, force: true }) })

function plugIn(over: { machine?: RemoteMachineRecord; noteLookAnswered?: boolean } = {}): void {
  const machine = over.machine ?? MACHINE
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  const machines = {
    findByTarget: (t: { host: string; port: number; username: string }) => (t.host === machine.host ? machine : undefined),
    get: (did: string) => (did === machine.did ? machine : undefined),
    list: () => [machine],
    installId: () => INSTALL,
    ...(over.noteLookAnswered === false ? {} : { noteLookAnswered: (did: string) => { answered.push(did) } }),
  }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: machines as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {} },
  })
}

/** A machine that answers list mode with the sessions named (each a record of an until-ended holder). */
function listing(ids: string[]): void {
  const sessions = ids.map((id) => ({ v: 1, session: `rm${id}`, label: id, lifetime: 'until-ended', away: null, child: 'running', started: 1, attached: false }))
  ssh.host = { answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` } : { code: 1 }) }
}
const lists = (): number => ssh.scripts().filter((s) => s === 'list').length

describe('the other askers join the one owner of the looks', () => {
  it('two askers at once share one list exec, and the machine\'s list is told once', async () => {
    plugIn()
    listing([])
    const [a, b] = await Promise.all([listRemoteSessions(), listRemoteSessions()])
    expect(lists()).toBe(1)
    expect(a).toEqual(b)
    expect(a[0]).toMatchObject({ did: MACHINE.did, ok: true })
    expect(listed).toHaveLength(1)
  })

  it('the update notice\'s question takes the answer of the list that was asked for less than 10 s ago', async () => {
    plugIn()
    listing([])
    await listRemoteSessions()
    expect(lists()).toBe(1)
    expect(await remoteHelperLiveness({ host: 'pi.lan', port: 22, username: 'dev' }, ['gone-one'])).toEqual({ outcome: 'verified', liveSessionIds: [] })
    expect(lists()).toBe(1)
    expect(listed).toHaveLength(1)
  })

  it('a look that did not answer is given as it was: the row says why, the update notice\'s question says unverified', async () => {
    plugIn()
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out\r\n' }) }
    const [m] = await listRemoteSessions()
    expect(m.ok).toBe(false)
    expect(await remoteHelperLiveness({ host: 'pi.lan', port: 22, username: 'dev' }, ['x'])).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(lists()).toBe(1)
    expect(listed).toEqual([])
  })

  it('a machine that is not added is unverified, with no look', async () => {
    plugIn()
    expect(await remoteHelperLiveness({ host: 'other.lan', port: 22, username: 'dev' }, ['x'])).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(ssh.calls).toEqual([])
  })

  it('before the app\'s machines are plugged in nothing is asked and the answer is empty', async () => {
    expect(await listRemoteSessions()).toEqual([])
    expect(await remoteHelperLiveness({ host: 'pi.lan', port: 22, username: 'dev' }, ['x'])).toEqual({ outcome: 'unverified', liveSessionIds: [] })
  })
})

describe('a list cut as the PC goes to sleep', () => {
  /** The first list exec is held open (the fake's own hang hook), as it is when the PC sleeps under it. */
  const holdFirstList = (): void => {
    let n = 0
    ssh.host = { answer: ssh.host.answer, hang: (c: ExecCall) => c.script === 'list' && ++n === 1 }
  }
  const until = async (ok: () => boolean, ms = 3000): Promise<void> => {
    const start = Date.now()
    while (!ok()) {
      if (Date.now() - start > ms) throw new Error('timed out')
      await new Promise((r) => setTimeout(r, 5))
    }
  }

  it('the Machines page\'s list says it was not listed, and makes no list exec of its own', async () => {
    plugIn()
    listing([])
    holdFirstList()
    const asked = listRemoteSessions()
    await until(() => lists() === 1)
    suspendMachineReach()
    const answer = await Promise.race([asked, new Promise<string>((r) => setTimeout(() => r('no answer'), 3000))])
    expect(answer).not.toBe('no answer')
    expect((answer as Array<{ ok: boolean }>)[0].ok).toBe(false)
    await new Promise((r) => setTimeout(r, 50))
    expect(lists()).toBe(1)
  })

  it('the update notice\'s question is unverified, and makes no list exec of its own', async () => {
    plugIn()
    listing([])
    holdFirstList()
    const asked = remoteHelperLiveness({ host: 'pi.lan', port: 22, username: 'dev' }, ['x'])
    await until(() => lists() === 1)
    suspendMachineReach()
    expect(await Promise.race([asked, new Promise((r) => setTimeout(() => r('no answer'), 3000))])).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    await new Promise((r) => setTimeout(r, 50))
    expect(lists()).toBe(1)
  })
})

describe('a look that listed tells the machine\'s record', () => {
  it('once for the look, with the machine\'s id; a look that did not answer tells it nothing', async () => {
    plugIn()
    listing([])
    await listRemoteSessions()
    await remoteHelperLiveness({ host: 'pi.lan', port: 22, username: 'dev' }, [])
    expect(answered).toEqual([MACHINE.did])
    setRemoteHelperDeps(null)
    answered = []
    plugIn()
    ssh.host = { answer: () => ({ code: 255, stderr: 'Connection refused' }) }
    await listRemoteSessions()
    expect(answered).toEqual([])
  })

  it('a record that does not know the call (an older store) does not stop the look', async () => {
    plugIn({ noteLookAnswered: false })
    listing([])
    const [m] = await listRemoteSessions()
    expect(m.ok).toBe(true)
  })
})

describe('a press tells the owner', () => {
  const press = (): string[] => {
    const calls: string[] = []
    for (const r of made) {
      const orig = r.press.bind(r)
      r.press = (did: string) => { calls.push(did); orig(did) }
    }
    return calls
  }
  const open = (id: string): void => {
    const pty = remoteHelperPty(win as never, id, { ssh: PERSISTENT }, 100, 30)
    try { pty?.kill() } catch { /* the tab did not start */ }
    forgetRemoteHelperTab(id)
  }

  it('a user opening a tab at the machine is a press; a tab a restore brought back is not', async () => {
    plugIn()
    const calls = press()
    open('asks-opened')
    expect(calls).toEqual([MACHINE.did])
    noteRestoredRemoteTabs([{ id: 'asks-restored' }])
    open('asks-restored')
    expect(calls).toEqual([MACHINE.did])
    await new Promise((r) => setTimeout(r, 20))
  })
})

describe('a removed machine', () => {
  it('ends the waits on it: the owner is told it was removed, and a look of it after that is not shared', async () => {
    plugIn()
    listing([])
    const told: string[] = []
    const orig = made[0].forget.bind(made[0])
    made[0].forget = (did: string) => { told.push(did); orig(did) }
    await listRemoteSessions()
    forgetMachineReach(MACHINE.did)
    expect(told).toEqual([MACHINE.did])
    // Nothing waits on it, and a later ask makes a new look.
    expect(made[0].snapshot().waiters).toBe(0)
    await listRemoteSessions()
    expect(lists()).toBe(2)
  })
})

describe('a Check tells the owner', () => {
  const DID = MACHINE.did
  function host(passes: boolean): { answer: (c: ExecCall) => FakeAnswer } {
    return {
      answer: (c) => {
        if (!passes) return { code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out\r\n' }
        const n = c.values[0]
        switch (c.script) {
          case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'aarch64', 'host-name': Buffer.from('Pi').toString('hex'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': '/usr/bin:/bin', 'il-claude': '/home/dev/.local/bin/claude' }) }
          case 'install': return { stdout: result(n, { hash: SHA }) }
          case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
          case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
          case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
          case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
          default: return { code: 1 }
        }
      },
    }
  }
  const memoryStore = (): MachineStore => {
    const s: { value: unknown; read: () => unknown; write: (v: unknown) => void } = { value: { v: 1, installId: INSTALL, machines: [MACHINE] }, read: () => s.value, write: (v) => { s.value = JSON.parse(JSON.stringify(v)) } }
    return s
  }
  const machinesWith = (passes: boolean, told: string[]): RemoteMachines => {
    const runner = new FakeSsh(host(passes))
    const helper = { id: 'linux-arm64', path: 'linux-arm64/aicc-helper', file: '/x/linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: MACHINE.helper.folder }
    return new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {}, checked: (did: string, passed: boolean) => { told.push(passed ? did : `${did} failed`) } })
  }

  it('a Check that passed tells it so, and one that did not reach the machine tells it that it ended', async () => {
    const told: string[] = []
    const ok = await machinesWith(true, told).check(DID)
    expect(ok.ok).toBe(true)
    expect(told).toEqual([DID])
    const failed: string[] = []
    const no = await machinesWith(false, failed).check(DID)
    expect(no.ok).toBe(false)
    expect(failed).toEqual([`${DID} failed`])
  })
})

describe('a record whose last Check only did not reach its machine', () => {
  const UNREACHABLE = { at: 5, ok: false, detail: 'ssh: connect to host pi.lan port 22: Connection timed out', unreachable: true as const }
  function machines(records: RemoteMachineRecord[]): { m: RemoteMachines; writes: () => number; records: () => RemoteMachineRecord[] } {
    const s: { value: unknown; writes: number } = { value: { v: 1, installId: INSTALL, machines: records }, writes: 0 }
    const memory: MachineStore = { read: () => s.value, write: (v) => { s.writes++; s.value = JSON.parse(JSON.stringify(v)) } }
    const m = new RemoteMachines({ runner: undefined as never, store: memory, bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: () => {} })
    return { m, writes: () => s.writes, records: () => (s.value as { machines: RemoteMachineRecord[] }).machines }
  }

  it('reads reachable again when a look listed there: it keeps when it was last checked and nothing else changes', () => {
    const t = machines([{ ...MACHINE, check: UNREACHABLE }])
    t.m.noteLookAnswered(MACHINE.did)
    expect(t.writes()).toBe(1)
    expect(t.m.get(MACHINE.did)?.check).toEqual({ at: 5, ok: true })
    t.m.noteLookAnswered(MACHINE.did)
    expect(t.writes()).toBe(1)
    expect(t.m.list()[0]).toMatchObject({ did: MACHINE.did, host: MACHINE.host, helper: MACHINE.helper, check: { at: 5, ok: true } })
    expect(t.m.list()[0].check).not.toHaveProperty('unreachable')
    expect(t.m.list()[0].check).not.toHaveProperty('detail')
  })

  it('a machine whose Check failed for any other reason, one that passed, and one that is not listed are left as they are', () => {
    const REFUSED = { at: 5, ok: false, detail: 'its self-test failed' }
    const other: RemoteMachineRecord = { ...MACHINE, did: 'e'.repeat(32), host: 'other.lan', check: REFUSED }
    const t = machines([MACHINE, other])
    t.m.noteLookAnswered(MACHINE.did)
    t.m.noteLookAnswered(other.did)
    t.m.noteLookAnswered('9'.repeat(32))
    t.m.noteLookAnswered('not an id')
    expect(t.writes()).toBe(0)
    expect(t.m.get(other.did)?.check).toEqual(REFUSED)
    expect(t.m.get(MACHINE.did)?.check).toEqual({ at: 1, ok: true })
  })
})

describe('a press that changes a machine lets go of the answer kept for it', () => {
  const sessionsOf = (r: Awaited<ReturnType<typeof listRemoteSessions>>): number | undefined => (r[0] as { sessions?: unknown[] }).sessions?.length

  it('End on the Machines card: the list asked for right after no longer shows the session', async () => {
    plugIn()
    const holder = new FakeHolder(remoteSessionId('left-running'), 'left-running', store)
    holder.caps = ['core', 'local', 'away', 'screen', 'title']
    ;(holder as unknown as { launch: unknown }).launch = { t: 'term.launch' }
    const rec = () => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended', child: 'running' })
    ssh.host = {
      answer: (c) => (c.script === 'list'
        ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.ended ? [] : [rec()], removed: 0, skipped: 0 })}\n` }
        : { stdout: result(c.values[0], {}) }),
      bridge: () => (holder.ended ? null : holder.connect()),
    }
    expect(sessionsOf(await listRemoteSessions())).toBe(1)
    const ended = await endRemoteSession(MACHINE.did, holder.sid)
    expect(ended.ok).toBe(true)
    expect(holder.ended).toBe(true)
    expect(sessionsOf(await listRemoteSessions())).toBe(0)
  })

  it('a Check that passed: a list that did not reach the machine, asked for just before, is not given again', async () => {
    plugIn()
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out\r\n' }) }
    expect((await listRemoteSessions())[0].ok).toBe(false)
    listing([])
    noteMachineChecked(MACHINE.did)
    expect((await listRemoteSessions())[0].ok).toBe(true)
  })

  it('a Check that did not pass: a list that reached the machine, asked for just before, is not given again', async () => {
    plugIn()
    listing([])
    expect((await listRemoteSessions())[0].ok).toBe(true)
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out\r\n' }) }
    noteMachineChecked(MACHINE.did, false)
    expect((await listRemoteSessions())[0].ok).toBe(false)
  })
})
