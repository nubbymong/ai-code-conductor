/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): a kept tab that waits for its machine stays when the machine's tries are
 * stopped (a refused sign-in, a changed host key, a helper that refuses its attach three times in a row): its terminal does not
 * exit, nothing is tried by itself, and a press goes on through the owner (it attaches to the SAME holder; it never answers
 * `restart`, which the window runs as a Restart that could launch a new program). A program that exited under a kept tab while it
 * was linked shows as on this computer (the press answers `ended`; the window is told nothing more), and nothing is held or launched.
 * A kept tab whose session is over by its attach (again, or a take-over's first: the holder gone, or its answer not-found because it
 * is ending) stands Ended and its press answers `ended`; a partner terminal of a kept config, which does not wait on the owner, keeps
 * PR 2's way for the same three answers.
 *
 * Through the real remoteHelperPty with a fake holder and a fake ssh, and the owner's own clock (the quick tries are seconds).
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
import { partnerPtyIdOf } from '../../../src/shared/multi-spawn-rule'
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

/** ssh signs in no more: the machine's sign-in is refused (a final answer: Needs Check). */
const refuseSignIn = (): void => { const d = { code: 255, stderr: 'dev@pi.lan: Permission denied (publickey).' }; ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : d), bridgeCut: () => d } }
const needsCheck = (): boolean => remoteReachView().machines.some((m) => m.state === 'needs-check')

describe('a kept tab whose machine stopped the tries: it stays, with no tries, and a press goes on through the owner', () => {
  it('its sign-in is refused while it waits: no exit, still waiting, nothing tried by itself; the sign-in mended and a press, it attaches to the SAME holder and launches nothing', async () => {
    const id = 'stays-signin'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    silent()
    holder.dropAll()
    await until('it waits', () => pressRemoteTab(id) === 'started')
    refuseSignIn()
    pressRemoteTab(id)
    await until('needs a Check', needsCheck, 12_000)
    await pause(1300)
    // The terminal stays: it did not exit, and it stands in the list of the tabs that wait.
    expect(exit).toBeNull()
    expect(remoteReachView().waiting).toContain(id)
    // The view the window is given for it: this tab waiting, its machine Needs Check (the shape tests/unit/renderer/reach-words.test.tsx reads).
    expect(remoteReachView()).toMatchObject({ waiting: [id], machines: [{ did: MACHINE.did, state: 'needs-check' }], taken: [], ended: [], notMade: [] })
    // Nothing is tried by itself while the machine needs a Check.
    const calls = ssh.calls.length
    await pause(1500)
    expect(ssh.calls.length).toBe(calls)
    // The press goes on through the owner (never a Restart), and the machine back, the tab attaches to the same holder.
    host([holder])
    expect(pressRemoteTab(id)).toBe('started')
    await pressWait(() => holder.attached !== null, id)
    expect(exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    expect(ssh.calls.some((c) => c.script === 'launch')).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)

  it('the helper refuses its attach three times in a row while the machine lists its session: it stays, Needs Check; a press tries again and starts nothing', async () => {
    const id = 'stays-refused'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    ssh.host!.bridgeRefused = () => 'folder-mode'
    holder.dropAll()
    await until('needs a Check', needsCheck, 20_000)
    await pause(300)
    expect(exit).toBeNull()
    expect(remoteReachView().waiting).toContain(id)
    // The helper is mended and the press goes on: the same holder is attached to.
    delete ssh.host!.bridgeRefused
    expect(pressRemoteTab(id)).toBe('started')
    await pressWait(() => holder.attached !== null, id)
    expect(exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 40_000)

  it('its program exits (the tab saw it): the press answers ended, the window is told nothing more of it, and nothing is held or launched', async () => {
    const id = 'stays-exit'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    holder.exitChild(0)
    await until('it exited', () => exit !== null)
    expect(exit).toMatchObject({ exitCode: 0 })
    expect(pressRemoteTab(id)).toBe('ended')
    expect(remoteReachView().ended).not.toContain(id)
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('a kept tab whose own attach fails three times in a row while its machine lists its session: it stays, for that tab alone', () => {
  /** The bridge reaches the machine and exits 1 before its holder says hello: a failure on the tab's own account, not the machine's. */
  const bridgeFails = (): void => { ssh.host!.bridge = () => null; ssh.host!.bridgeExit = 1 }
  /** That tab alone needs a Check: it still waits, and its machine is not marked. */
  const parked = (id: string): boolean => (remoteReachView().check ?? []).includes(id)

  it('an attached tab: no exit, still waiting, Needs Check for that tab only and nothing tried by itself; the press answers started, and the SAME holder is attached once it can be, with no hold and no launch', async () => {
    const id = 'stays-own-attached'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    bridgeFails()
    holder.dropAll()
    await until('it stops trying, or ends', () => exit !== null || parked(id), 20_000)
    expect(exit).toBeNull()
    expect(remoteReachView().waiting).toContain(id)
    expect(remoteReachView().check).toEqual([id])
    expect(needsCheck()).toBe(false)
    // Nothing is tried for it by itself.
    const bridges = ssh.calls.filter((c) => c.script === 'bridge').length
    await pause(2500)
    expect(ssh.calls.filter((c) => c.script === 'bridge').length).toBe(bridges)
    expect(exit).toBeNull()
    // The press goes on through the owner: never a Restart, nothing held or launched.
    expect(pressRemoteTab(id)).toBe('started')
    host([holder])
    await pressWait(() => holder.attached !== null, id)
    expect(exit).toBeNull()
    expect(parked(id)).toBe(false)
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 40_000)

  it('a start that waited, whose machine is back and lists its session: the same, and its first attach is never a Restart', async () => {
    const id = 'stays-own-start'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    // The tab ran there and was let go of (the app was closed): its session stays, kept.
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    const holdsBefore = holds()
    // Opened again with its machine silent: its first start waits.
    noteRestoredRemoteTabs([{ id }])
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await until('it waits', () => remoteReachView().waiting.includes(id))
    // The machine is back and lists the session; the tab's attach fails on its own account.
    host([holder])
    bridgeFails()
    await until('it stops trying, or ends', () => exit !== null || parked(id), 20_000).catch(() => { /* the asserts say what it did */ })
    expect(exit).toBeNull()
    expect(remoteReachView().waiting).toContain(id)
    expect(remoteReachView().check).toEqual([id])
    expect(needsCheck()).toBe(false)
    expect(pressRemoteTab(id)).toBe('started')
    host([holder])
    await pressWait(() => holder.attached !== null, id)
    expect(exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 40_000)

  it('a start that waited, whose first attach loses its connection before the holder answers it: it waits on, nothing is ended, and the press attaches the SAME holder', async () => {
    const id = 'stays-own-adopt-lost'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    const holdsBefore = holds()
    noteRestoredRemoteTabs([{ id }])
    silent()
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await until('it waits', () => remoteReachView().waiting.includes(id))
    // The machine is back and lists the session; the holder takes the connection and leaves the attach unanswered, then the link drops.
    holder.answerAttach = false
    const attachesBefore = holder.requests.filter((r) => r.t === 'term.attach').length
    host([holder])
    await pressWait(() => holder.requests.filter((r) => r.t === 'term.attach').length > attachesBefore, id)
    // The link drops under the attach, and the machine is out again.
    silent()
    holder.dropAll()
    await until('it waits again, or ends', () => exit !== null || remoteReachView().waiting.includes(id)).catch(() => { /* the asserts say what it did */ })
    expect(exit).toBeNull()
    expect(remoteReachView().waiting).toContain(id)
    expect(holder.endsAsked).toBe(0)
    expect(pressRemoteTab(id)).toBe('started')
    holder.answerAttach = true
    host([holder])
    await pressWait(() => holder.attached !== null, id)
    expect(exit).toBeNull()
    expect(holder.endsAsked).toBe(0)
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 40_000)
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

describe('a program that ends: as on this computer while the tab is linked, Ended with Restart only for a session that ended out of its sight', () => {
  it('a linked tab whose program exits by itself: the press answers ended, and the window is told nothing of it (no Ended notice, no ring), as a tab on this computer shows the same exit', async () => {
    const id = 'stays-exit-linked'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    holder.exitChild(0)
    await until('it exited', () => exit !== null)
    expect(exit).toMatchObject({ exitCode: 0 })
    expect(pressRemoteTab(id)).toBe('ended')
    const v = remoteReachView()
    for (const list of [v.waiting, v.taken, v.ended, v.notMade, v.check ?? []]) expect(list).not.toContain(id)
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a session that ended while its tab was not linked: Ended, with the window told (its Restart), the press answers ended, and nothing is held or launched', async () => {
    const id = 'stays-ended-away'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    silent()
    holder.dropAll()
    await until('it waits', () => remoteReachView().waiting.includes(id))
    // Its session ends there while the link is down: the machine answers again and no longer lists it.
    host([])
    await pressWait(() => remoteReachView().ended.includes(id), id)
    expect(pressRemoteTab(id)).toBe('ended')
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    await until('it exited', () => exit !== null)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)
})

describe('a holder that is ending as a linked kept tab attaches it again: the session is over, so the tab stands Ended and the press starts nothing', () => {
  it('the holder answers the attach not-found (it is ending) while it is still listed: Ended, with Restart; the press answers ended; nothing is held or launched', async () => {
    const id = 'stays-holder-ending'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    pty.onData((d: string) => { shown += d })
    const holdsBefore = holds()
    // Its holder is ending (its away clock ran out just as the attach came) and the machine still lists it.
    holder.endingNow = true
    holder.dropAll()
    await until('it exited', () => exit !== null, 15_000)
    // The session is over there: the tab stands as Ended (the window's Restart is live), and says so in its own words.
    expect(remoteReachView().ended).toContain(id)
    expect(remoteReachView().waiting).not.toContain(id)
    expect(shown).toContain('is over')
    // The press answers ended, and no CLI is started while the holder is still listed.
    expect(pressRemoteTab(id)).toBe('ended')
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    expect(holder.ended).toBe(false)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)
})

describe('a restored tab whose look listed its session, and whose holder is gone by its first attach: Ended, as a start that found no session says it', () => {
  it('the look is a few seconds old and no holder runs any more: Ended with the words of a session that is over, the press answers ended, and nothing is held or launched', async () => {
    const id = 'stays-restored-stale'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    // The tab ran there (its session was shown once) and was let go of: its session stays, kept.
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    const holdsBefore = holds()
    noteRestoredRemoteTabs([{ id }])
    // The machine's list still names the session; by the attach no holder runs for it (the bridge finds none and exits 3).
    ssh.host!.bridge = () => null
    delete ssh.host!.bridgeExit
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onData((d: string) => { shown += d })
    pty.onExit((e: unknown) => { exit = e })
    await until('it exited', () => exit !== null, 10_000)
    // Ended, in the words of a session that is over there; not the note of a start that failed, which sends the user to a Check.
    expect(remoteReachView().ended).toContain(id)
    expect(shown).toContain('is over')
    expect(shown).not.toContain('Press Check on the Machines page')
    expect(pressRemoteTab(id)).toBe('ended')
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)
})

describe('a restored tab whose look listed its session, and whose holder is ending at its first attach: Ended, as the two above', () => {
  it('the holder answers the first attach not-found (it is ending) while it is still listed: Ended with the words of a session that is over, the press answers ended, and nothing is held or launched', async () => {
    const id = 'stays-restored-ending'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    // The tab ran there (its session was shown once) and was let go of: its session stays, kept.
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    const holdsBefore = holds()
    noteRestoredRemoteTabs([{ id }])
    // The machine's list still names the session; by the tab's first attach its holder is ending (its away clock ran out), so it
    // answers the attach not-found.
    holder.endingNow = true
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onData((d: string) => { shown += d })
    pty.onExit((e: unknown) => { exit = e })
    await until('it exited', () => exit !== null, 10_000)
    // Ended, in the words of a session that is over there; not the note of a start the machine did not answer.
    expect(remoteReachView().ended).toContain(id)
    expect(shown).toContain('is over')
    expect(shown).not.toContain('it did not answer')
    expect(shown).not.toContain('Press Check on the Machines page')
    // The press answers ended, and no CLI is started.
    expect(pressRemoteTab(id)).toBe('ended')
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)
})

describe('a start whose hold finds its session kept (a tab not restored), and whose holder is gone or ending by its first attach: Ended, as a restored tab\'s', () => {
  for (const how of ['gone', 'ending'] as const) {
    it(`its holder is ${how} by the attach (${how === 'gone' ? 'the bridge finds none' : 'the attach is answered not-found'}): Ended with the words of a session that is over, the press answers ended, and nothing is launched`, async () => {
      const id = `stays-hold-found-${how}`
      forgetRemoteHelperTab(id)
      const holder = holderFor(id)
      host([holder])
      // The tab ran there (its session was shown once) and was let go of: its session stays, kept.
      const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
      await shows(first, holder)
      first.kill()
      forgetRemoteHelperTab(id)
      await pause(100)
      // Its hold finds the session kept (the machine lists it); by the attach no holder runs for it, or its holder is ending.
      if (how === 'gone') { ssh.host!.bridge = () => null; delete ssh.host!.bridgeExit } else holder.endingNow = true
      const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
      let exit: unknown = null
      let shown = ''
      pty.onData((d: string) => { shown += d })
      pty.onExit((e: unknown) => { exit = e })
      await until('it exited', () => exit !== null, 10_000)
      expect(remoteReachView().ended).toContain(id)
      expect(shown).toContain('is over')
      expect(shown).not.toContain('Press Check on the Machines page')
      expect(pressRemoteTab(id)).toBe('ended')
      expect(launches(holder)).toBe(1)
      pty.kill()
      forgetRemoteHelperTab(id)
    }, 30_000)
  }
})

describe('a partner terminal of a kept config, which its machine does not keep for it (it does not wait on the owner): an ending or gone holder is not said to be over, as PR 2 left it', () => {
  it('its holder answers its attach again not-found (it is ending): it ends with no words of a session that is over, in no list, and nothing is held or launched', async () => {
    const id = partnerPtyIdOf('stays-partner-again')
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    pty.onData((d: string) => { shown += d })
    const holdsBefore = holds()
    holder.endingNow = true
    holder.dropAll()
    await until('it exited', () => exit !== null, 15_000)
    expect(remoteReachView().ended).not.toContain(id)
    expect(shown).not.toContain('is over')
    expect(pressRemoteTab(id)).not.toBe('ended')
    expect(holds()).toBe(holdsBefore)
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)

  it('its start finds its session kept and its holder gone by its first attach (the bridge finds none): no words of a session that is over, in no list, and nothing is launched', async () => {
    const id = partnerPtyIdOf('stays-partner-gone')
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    // Its hold finds the session kept (the machine lists it); by the attach no holder runs for it (the bridge exits 3).
    ssh.host!.bridge = () => null
    delete ssh.host!.bridgeExit
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onData((d: string) => { shown += d })
    pty.onExit((e: unknown) => { exit = e })
    await until('it exited', () => exit !== null, 10_000)
    expect(remoteReachView().ended).not.toContain(id)
    expect(shown).not.toContain('is over')
    expect(pressRemoteTab(id)).not.toBe('ended')
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)

  it('its start finds its session kept and its holder ending at its first attach (not-found): no words of a session that is over, in no list, and nothing is launched', async () => {
    const id = partnerPtyIdOf('stays-partner-adopt-ending')
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    first.kill()
    forgetRemoteHelperTab(id)
    await pause(100)
    // Its hold finds the session kept (the machine lists it); by the attach its holder is ending.
    holder.endingNow = true
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    let shown = ''
    pty.onData((d: string) => { shown += d })
    pty.onExit((e: unknown) => { exit = e })
    await until('it exited', () => exit !== null, 10_000)
    expect(remoteReachView().ended).not.toContain(id)
    expect(shown).not.toContain('is over')
    expect(pressRemoteTab(id)).not.toBe('ended')
    expect(launches(holder)).toBe(1)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 30_000)
})
