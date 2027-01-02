/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): the press on a kept tab of another machine that another connection took, and on
 * one that is attached.
 *
 * - TAKEN: the tab's terminal stays, its link off (it does not exit), and stands as taken. The press answers `started` and takes the
 *   session back in place: the SAME holder is attached to again by the tab's own terminal, no hold, no launch, no Restart by the window.
 *   A holder that is gone by then ends the tab as Ended (nothing is launched); a later press answers ended.
 * - LINKED: the press closes the tab's connection and attaches again to the same holder (a far tab's Reconnect), answering `started`.
 *
 * Through the real remoteHelperPty with a fake holder and a fake ssh.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import { forgetRemoteHelperTab, pressRemoteTab, remoteHelperPty, remoteReachView, remoteTabStoresForTest, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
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
  setLinkRetryNotice(undefined)
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

const attachesOf = (h: FakeHolder): number => h.requests.filter((r) => r.t === 'term.attach').length

/** Another connection takes the terminal: the holder tells the tab so and closes its link. */
const takeOver = (h: FakeHolder): void => {
  const conn = h.attached!
  conn.sendJson({ t: 'error', code: 'replaced', text: 'a newer connection attached to this terminal' })
  conn.close()
}

describe('a kept tab another connection took stays, and the press takes it back in place', () => {
  it('its terminal does not exit and it stands as taken; the press answers started and attaches the SAME holder again: no hold, no launch, no Restart', async () => {
    const id = 'taken-inplace'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    const attachesBefore = attachesOf(holder)
    const words: string[] = []
    setLinkRetryNotice((sid, w) => { if (sid === id) words.push(w) })
    takeOver(holder)
    await until('taken', () => remoteReachView().taken.includes(id))
    await pause(200)
    // With no retry open before it, the window still hears the tab is Disconnected (its link off, with Reconnect).
    expect(words).toEqual(['gaveup'])
    expect(exit).toBeNull()
    expect(pressRemoteTab(id)).toBe('started')
    await until('attached again, in place', () => attachesOf(holder) > attachesBefore && holder.attached !== null)
    await until('its notice closes', () => words[words.length - 1] === 'back')
    setLinkRetryNotice(undefined)
    expect(exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    expect(remoteReachView().taken).not.toContain(id)
    pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('its holder ended meanwhile: the press finds none, the tab stands as Ended with its exit, a later press answers ended, and nothing is held or launched', async () => {
    const id = 'taken-gone'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    const holdsBefore = holds()
    takeOver(holder)
    await until('taken', () => remoteReachView().taken.includes(id))
    holder.ended = true
    expect(pressRemoteTab(id)).toBe('started')
    await until('ended', () => remoteReachView().ended.includes(id), 12_000)
    await until('its exit', () => exit !== null)
    expect(pressRemoteTab(id)).toBe('ended')
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    expect(remoteReachView().taken).not.toContain(id)
    pty.kill()
    forgetRemoteHelperTab(id)
  }, 20_000)

  it('the tab\'s own Restart after it was taken is an ordinary start: it holds as any start does, and attaches to the session kept there (nothing is left set by the press)', async () => {
    const id = 'taken-restart'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const first = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    await shows(first, holder)
    takeOver(holder)
    await until('taken', () => remoteReachView().taken.includes(id))
    expect(pressRemoteTab(id)).toBe('started')
    await until('attached again', () => remoteReachView().taken.length === 0)
    // A Restart (a close that is a Restart, then a start of the same tab) is the user's own start, as ever.
    first.kill()
    forgetRemoteHelperTab(id, true)
    const holdsBefore = holds()
    const second = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    await until('its hold', () => holds() > holdsBefore)
    expect(launches(holder)).toBe(1)
    expect(remoteTabStoresForTest(id).standings).toBe(false)
    second.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('the press on a kept far tab that is attached: its connection is closed and made again to the same holder', () => {
  it('answers started, attaches the same holder again with a new connection, and holds and launches nothing', async () => {
    const id = 'linked-again'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host([holder])
    const pty = remoteHelperPty(win, id, { ssh: KEPT }, 100, 30)!
    let exit: unknown = null
    pty.onExit((e: unknown) => { exit = e })
    await shows(pty, holder)
    await pause(100)
    const holdsBefore = holds()
    const attachesBefore = attachesOf(holder)
    const first = holder.attached
    expect(pressRemoteTab(id)).toBe('started')
    await until('attached again', () => attachesOf(holder) > attachesBefore && holder.attached !== null && holder.attached !== first)
    expect(exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(holds()).toBe(holdsBefore)
    expect(ssh.calls.some((c) => c.script === 'launch')).toBe(false)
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
