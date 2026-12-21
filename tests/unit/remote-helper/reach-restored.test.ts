/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): the first start of a tab the app restored. Before it makes its own try it asks the
 * machine's one owner of the tries for a look (joined with the looks of the other tabs of that machine, or an answer less than
 * 10 s old), so ten restored tabs on one dead machine make ONE look between them; and it waits only when that look did not reach the
 * machine. It is the first start only: a Restart the user presses later is the user's own start and is tried at once, whatever came
 * before it; and no memory of "this machine was not reached" outlives the look it came from.
 *
 * Through the real remoteHelperPty (the door the app's pty manager uses) against a fake ssh and a fake holder.
 *
 * - ten restored tabs on one dead machine: one list exec, no hold exec, all of them waiting;
 * - ten restored tabs whose machine lists their sessions: one list exec, no hold exec, ten attaches from that list, nothing launched;
 * - a restored tab that waited and was closed, then restarted by the user once its machine answers: the start is tried and starts its
 *   program once (nothing of the earlier wait is remembered);
 * - a restored tab started while its machine is up, after an earlier restored tab of that machine found it silent and was closed: tried,
 *   not held back;
 * - a restored tab whose machine answers and lists no session of it: the user's own start goes on as it always did (the look holds nothing back).
 *
 * Mutants this must catch: a memory of "not reached" that holds back a later start of the machine; the first-start rule read for every
 * start of a restored tab; ten tabs making ten tries.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperPty, remoteReachView, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const KEPT: SSHOptions = { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }
const INSTALL = 'f'.repeat(32)

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signalDeps: RemoteSignalDeps = {
  toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {},
}

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32', settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: (m) => logs.push(m), signals: signalDeps,
  })
}

const linuxRecord = (h: FakeHolder): Record<string, unknown> => ({ ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })

const holderFor = (id: string): FakeHolder => {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

/** The machine answers for each holder given (a hold starts one; list mode lists the one that was launched and not ended). */
function host(holders: FakeHolder[]): void {
  const of = (c: ExecCall): FakeHolder | undefined => holders.find((h) => c.values.includes(h.sid)) ?? (holders.length === 1 ? holders[0] : undefined)
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      const h = of(c)
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\ndev@example.com\n` }
      if (c.script === 'hold') {
        if (h?.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(h ?? holders[0]))}\n` }
      }
      if (c.script === 'list') {
        const sessions = holders.filter((x) => x.launch && !x.ended).map(linuxRecord)
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: (c) => { const h = of(c as ExecCall); return h && !h.ended ? h.connect() : null },
  }
}

/** Every ssh to the machine fails: it does not answer. */
const silent = (): void => {
  const timedOut = { code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out' }
  ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : timedOut), bridgeCut: () => timedOut }
}

async function until(what: string, ok: () => boolean, ms = 6000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(remoteReachView())} calls=${ssh.scripts().slice(-14).join(',')} logs=${logs.slice(-6).join(' | ')}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const launches = (h: FakeHolder): number => h.requests.filter((r) => r.t === 'term.launch').length
const count = (script: string): number => ssh.calls.filter((c) => c.script === script).length

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-restored-'))
  logs = []
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('the first start of a restored tab asks the owner for one look, shared with the others of its machine', () => {
  it('ten restored tabs on one dead machine make one list between them and no hold, and all of them wait', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `restored-ten-${i}`)
    for (const id of ids) forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs(ids.map((id) => ({ id })))
    silent()
    const ptys = ids.map((id) => remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!)
    await until('all of them wait', () => remoteReachView().waiting.length === ids.length)
    // One look between them (the tabs joined it) and the first waiting tab's own first attach, the machine's first try: never one list for each tab.
    expect(count('list')).toBeLessThanOrEqual(2)
    expect(count('hold')).toBe(0)
    for (const p of ptys) p.kill()
    for (const id of ids) forgetRemoteHelperTab(id)
  })

  it('ten restored tabs whose machine lists their sessions: one list between them, no hold exec, and each attached to its own session from that list, nothing launched', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `restored-listed-${i}`)
    for (const id of ids) forgetRemoteHelperTab(id)
    const holders = ids.map((id) => {
      const h = holderFor(id)
      // Its program runs there: launched by the run before the app was closed.
      h.launch = { t: 'term.launch' }
      h.child = 'running'
      return h
    })
    host(holders)
    noteRestoredRemoteTabs(ids.map((id) => ({ id })))
    const ptys = ids.map((id) => remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!)
    await until('all of them attached', () => holders.every((h) => h.attached !== null), 10_000)
    expect(count('hold')).toBe(0)
    expect(count('list')).toBe(1)
    expect(count('bridge')).toBe(10)
    expect(holders.map(launches)).toEqual(ids.map(() => 0))
    for (const p of ptys) p.kill()
    for (const id of ids) forgetRemoteHelperTab(id)
  })

  it('a restored tab that waited, closed, and restarted by the user once its machine answers: the Restart is tried and starts its program once', async () => {
    const id = 'restored-restart'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id }])
    silent()
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('it waits', () => pressRemoteTab(id) === 'started')
    // The machine answers now, and the user's own Restart comes before the owner's next try.
    const fresh = holderFor(id)
    first.kill()
    forgetRemoteHelperTab(id, true)
    host([fresh])
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the Restart starts its program', () => launches(fresh) === 1)
    expect(remoteReachView().notMade).not.toContain(id)
    second.kill()
    forgetRemoteHelperTab(id)
  })

  it('a restored tab started while its machine is up, after an earlier restored tab of that machine found it silent and was closed: it is tried, not held back', async () => {
    const a = 'restored-a'
    const b = 'restored-b'
    forgetRemoteHelperTab(a)
    forgetRemoteHelperTab(b)
    noteRestoredRemoteTabs([{ id: a }, { id: b }])
    silent()
    const ta = remoteHelperPty(win, a, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the first waits', () => pressRemoteTab(a) === 'started')
    ta.kill()
    forgetRemoteHelperTab(a)
    // The machine is up, and a new tab of the user's is attached there.
    const hb = holderFor(b)
    const hn = holderFor('restored-new')
    host([hb, hn])
    const tn = remoteHelperPty(win, 'restored-new', { ssh: KEPT }, 100, 30)!
    await until('the new tab attached', () => hn.attached !== null)
    // Well after, the second restored tab starts for the first time.
    const tb = remoteHelperPty(win, b, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('it is tried and starts', () => launches(hb) === 1)
    expect(remoteReachView().notMade).not.toContain(b)
    tb.kill()
    tn.kill()
    forgetRemoteHelperTab(b)
    forgetRemoteHelperTab('restored-new')
  })

  it('a restored tab whose machine answers and lists no session of it: the user\'s own start goes on as it always did, and launches once', async () => {
    const id = 'restored-nothing-listed'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id }])
    const h = holderFor(id)
    host([h])
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('it launches', () => launches(h) === 1)
    expect(count('list')).toBeGreaterThanOrEqual(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})
