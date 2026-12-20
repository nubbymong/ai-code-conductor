/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): the press on a tab of another machine (remote-helper/index.ts pressRemoteTab, the owner's half of
 * pty:reconnectHeld). It only attaches, or says what the tab's own control is; it never starts a program. Through the real
 * remoteHelperPty with a fake holder and a fake ssh: one test for each standing a tab can be in.
 *
 * Answers: started (the tab waits for its machine: the owner tries it now), linked, ended, restart, gone.
 *
 * - waiting (its start did not reach the machine; its link dropped): `started`, and the owner tries the machine at once;
 * - linked: `linked`, nothing asked of the machine;
 * - taken by another connection: it stays, `restart`, and the Restart that follows only attaches to the SAME holder (no new launch);
 *   when that holder has ended by then the tab is Ended, not started;
 * - refused at its start: `restart` (nothing is held to attach to);
 * - launch not made (a new tab whose machine came back with no session of it): `restart`, never Ended;
 * - ended (a session of it ran there and is gone): `ended`, and nothing is started;
 * - not kept (a plain terminal): `gone`, and it is never in the lists the window reads, beside a kept tab of the same machine;
 * - closed: `gone`, and it leaves the lists.
 *
 * THE DOT: the start reports how it ended in the flow state it pushes: `nothing` with `unreached` where the machine was not reached (red), `nothing`
 * alone where it answered and refused (a ring), `clear` when the tab attached after it waited.
 *
 * The facts live on the tab's transport part (TransportPart.standing / attachNext), so a close lets go of both.
 *
 * Mutants this must catch: a press that starts a program (a launch, a hold with no session to attach); `taken` answered `started`;
 * the attach-only start of a taken tab that launches; a not kept tab in a list; a closed tab that keeps its standing or its one
 * attach-only start; Ended said for a tab that never ran.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperPty, remoteReachView, remoteTabStoresForTest, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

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
/** Every flow state main pushed for a tab (ssh:flowState:<id>), in order. */
let flows: Array<{ id: string; msg: Record<string, unknown> }> = []
const win = {
  webContents: { send: (ch: string, d: unknown) => { const m = /^ssh:flowState:(.+)$/.exec(ch); if (m) flows.push({ id: m[1], msg: d as Record<string, unknown> }) } },
  isDestroyed: () => false,
}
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

function linuxRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

const holderFor = (id: string): FakeHolder => {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

/** The machine answers for each holder given (a hold starts one; list mode lists the one that was launched and not ended). */
function host(holders: FakeHolder[], o: { holds?: (c: ExecCall) => FakeAnswer | undefined } = {}): void {
  const of = (c: ExecCall): FakeHolder | undefined => holders.find((h) => c.values.includes(h.sid)) ?? (holders.length === 1 ? holders[0] : undefined)
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      const h = of(c)
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\ndev@example.com\n` }
      if (c.script === 'hold') {
        const own = o.holds?.(c)
        if (own) return own
        if (h?.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(h ?? holders[0]))}\n` }
      }
      if (c.script === 'list') {
        const sessions = holders.filter((x) => x.launch && !x.ended).map(linuxRecord)
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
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
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}: ${diag()}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const diag = (): string => `${JSON.stringify(remoteReachView())} calls=${ssh.scripts().slice(-14).join(',')} logs=${logs.slice(-6).join(' | ')}`
/** The tab attached and showed its session (the proof that one ran there). */
async function shows(pty: { onData(cb: (d: string) => void): unknown }, holder: FakeHolder): Promise<void> {
  let shown = ''
  pty.onData((d) => { shown += d })
  await until('attached', () => holder.attached !== null)
  holder.output('A SESSION RAN HERE\r\n')
  await until('shown', () => shown.includes('A SESSION RAN HERE'))
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length
const holds = () => ssh.calls.filter((c) => c.script === 'hold').length

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-door-'))
  logs = []
  flows = []
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('the press on a tab of another machine', () => {
  it('waiting (its start did not reach the machine): started, and the owner tries the machine at once; nothing is launched', async () => {
    const id = 'door-waiting'
    forgetRemoteHelperTab(id)
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('it waits', () => pressRemoteTab(id) === 'started')
    expect(remoteReachView().waiting).toContain(id)
    await pause(100)
    const before = ssh.calls.length
    expect(pressRemoteTab(id)).toBe('started')
    await until('a try at once', () => ssh.calls.length > before, 800)
    expect(ssh.calls.some((c) => c.script === 'launch')).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('waiting after its link dropped with the machine silent: started; the machine back, it attaches again by itself and launches nothing', async () => {
    const id = 'door-dropped'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    expect(launches(holder)).toBe(1)
    silent()
    holder.dropAll()
    await until('it waits', () => pressRemoteTab(id) === 'started')
    host([holder])
    await pressWait(() => holder.attached !== null, id)
    expect(launches(holder)).toBe(1)
    expect(pressRemoteTab(id)).toBe('linked')
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('linked: it answers linked and asks nothing of the machine', async () => {
    const id = 'door-linked'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    await pause(50)
    const calls = ssh.calls.length
    expect(pressRemoteTab(id)).toBe('linked')
    expect(ssh.calls.length).toBe(calls)
    expect(remoteReachView().waiting).not.toContain(id)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('taken by another connection: it stays, the press answers restart, and the Restart that follows attaches to the SAME holder with no new launch', async () => {
    const id = 'door-taken'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    // Another connection takes the terminal: the holder tells the tab so and closes its link.
    const conn = holder.attached!
    conn.sendJson({ t: 'error', code: 'replaced', text: 'a newer connection attached to this terminal' })
    conn.close()
    await until('taken', () => remoteReachView().taken.includes(id))
    expect(pressRemoteTab(id)).toBe('restart')
    // The window runs the tab's own Restart: a close that is a Restart, then a start; it only attaches.
    first.kill()
    forgetRemoteHelperTab(id, true)
    const holdsBefore = holds()
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('attached again', () => holder.attached !== null)
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    // The one attach-only start is spent.
    expect(remoteTabStoresForTest(id).attachNext).toBe(false)
    expect(remoteReachView().taken).not.toContain(id)
    second.kill()
    forgetRemoteHelperTab(id)
  })

  it('taken, and its holder ended meanwhile: its attach-only start finds nothing, so the tab is Ended and nothing is launched', async () => {
    const id = 'door-taken-ended'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    const conn = holder.attached!
    conn.sendJson({ t: 'error', code: 'replaced', text: 'a newer connection attached to this terminal' })
    conn.close()
    await until('taken', () => remoteReachView().taken.includes(id))
    expect(pressRemoteTab(id)).toBe('restart')
    holder.ended = true
    first.kill()
    forgetRemoteHelperTab(id, true)
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('ended', () => pressRemoteTab(id) === 'ended')
    expect(launches(holder)).toBe(1)
    expect(remoteReachView().ended).toContain(id)
    second.kill()
    forgetRemoteHelperTab(id)
  })

  it('a start the machine refused (its sign-in): nothing is held to attach to, so the press answers restart and starts nothing', async () => {
    const id = 'door-refused'
    forgetRemoteHelperTab(id)
    ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : { code: 255, stderr: 'dev@pi.lan: Permission denied (publickey).' }) }
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('it is over', () => pressRemoteTab(id) !== 'gone')
    expect(pressRemoteTab(id)).toBe('restart')
    expect(remoteReachView().waiting).not.toContain(id)
    expect(ssh.calls.some((c) => c.script === 'launch')).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a new tab on a silent machine that comes back with no session of it: Launch not made, never Ended; the press answers restart', async () => {
    const id = 'door-notmade'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('it waits', () => pressRemoteTab(id) === 'started')
    // The machine answers, with no holder launched for it.
    host([holder])
    await until('launch not made', () => remoteReachView().notMade.includes(id), 12_000)
    expect(remoteReachView().ended).not.toContain(id)
    expect(pressRemoteTab(id)).toBe('restart')
    expect(launches(holder)).toBe(0)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 20_000)

  it('ended: a session of it ran here and is gone there; the press answers ended and starts nothing', async () => {
    const id = 'door-ended'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    // The app is closed and opened again with its machine silent; its session ended there meanwhile.
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id, true)
    noteRestoredRemoteTabs([{ id }])
    silent()
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('it waits', () => pressRemoteTab(id) === 'started')
    holder.ended = true
    host([holder])
    await pressWait(() => pressRemoteTab(id) === 'ended', id)
    expect(remoteReachView().ended).toContain(id)
    expect(launches(holder)).toBe(1)
    second.kill()
    forgetRemoteHelperTab(id)
  }, 20_000)

  it('not kept (a plain terminal): the press answers gone, and it is in no list, beside a kept tab of the same machine that waits', async () => {
    const kept = 'door-kept-beside'
    const plain = 'door-plain'
    forgetRemoteHelperTab(kept)
    forgetRemoteHelperTab(plain)
    silent()
    const a = remoteHelperPty(win, kept, { ssh: KEPT }, 100, 30)!
    const b = remoteHelperPty(win, plain, { ssh: KEPT, shellOnly: true }, 100, 30)!
    await until('the kept tab waits', () => pressRemoteTab(kept) === 'started')
    await pause(200)
    expect(pressRemoteTab(plain)).toBe('gone')
    const view = remoteReachView()
    expect(view.waiting).toContain(kept)
    for (const list of [view.waiting, view.taken, view.ended, view.notMade]) expect(list).not.toContain(plain)
    expect(remoteTabStoresForTest(plain).standings).toBe(false)
    a.kill(); b.kill()
    forgetRemoteHelperTab(kept)
    forgetRemoteHelperTab(plain)
  })

  it('closed: the press answers gone, and the tab leaves the lists; its attach-only start is not left for a tab opened under the same id', async () => {
    const id = 'door-closed'
    forgetRemoteHelperTab(id)
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('it waits', () => pressRemoteTab(id) === 'started')
    pty.kill()
    forgetRemoteHelperTab(id)
    expect(pressRemoteTab(id)).toBe('gone')
    expect(remoteReachView().waiting).not.toContain(id)
    expect(remoteTabStoresForTest(id)).toMatchObject({ standings: false, attachNext: false })
  })

  it('a tab that was never started, or an id of nothing: gone', () => {
    expect(pressRemoteTab('door-nothing')).toBe('gone')
  })
})

describe('the dot: what the flow state says of a start that waits or started nothing', () => {
  const of = (id: string) => flows.filter((f) => f.id === id).map((f) => f.msg)

  it('a new tab that waits for a machine that does not answer says nothing started and the machine was not reached; the machine back with no session of it, nothing started and it answered (a ring)', async () => {
    const id = 'dot-flow-wait'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('unreached', () => of(id).some((m) => m.nothing === true && m.unreached === true))
    host([holder])
    await pressWait(() => of(id).filter((m) => m.nothing === true).length >= 2, id)
    expect(of(id).filter((m) => m.nothing === true).map((m) => m.unreached === true)).toEqual([true, false])
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 20_000)

  it('a restored tab that waits and is attached when the machine answers says clear, and nothing after', async () => {
    const id = 'dot-flow-clear'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id, true)
    noteRestoredRemoteTabs([{ id }])
    flows = []
    silent()
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('unreached', () => of(id).some((m) => m.unreached === true))
    host([holder])
    await pressWait(() => holder.attached !== null, id)
    await until('clear', () => of(id).some((m) => m.clear === true))
    expect(of(id).at(-1)).toMatchObject({ clear: true })
    second.kill()
    forgetRemoteHelperTab(id)
  }, 25_000)

  it('a refused sign-in says nothing started, with no word of not reaching it (a ring)', async () => {
    const id = 'dot-flow-refused'
    forgetRemoteHelperTab(id)
    ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : { code: 255, stderr: 'dev@pi.lan: Permission denied (publickey).' }) }
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('refused', () => of(id).some((m) => m.nothing === true))
    expect(of(id).some((m) => m.unreached === true)).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a tab that attaches normally says neither', async () => {
    const id = 'dot-flow-ok'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    await pause(100)
    expect(of(id).some((m) => m.nothing === true || m.unreached === true)).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})

/** The machine's answer is waited for by the owner's own tries (a real clock here): the quick tries, then each minute. */
async function pressWait(ok: () => boolean, id: string): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > 15_000) throw new Error(`timed out waiting for the tab to attach again: ${diag()}`)
    // The user's press tries the machine now, which is how a tab that waits is brought back at once.
    if (pressRemoteTab(id) !== 'started') await pause(0)
    await pause(100)
  }
}
