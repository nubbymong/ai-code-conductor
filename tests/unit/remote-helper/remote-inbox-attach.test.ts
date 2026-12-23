/**
 * A tab through the session helper on another machine keeps its canvas
 * decisions with its holder (2.1.3-beta.31; plan section 3.4,
 * src/main/remote-helper/session.ts attachInbox), with a fake holder and a
 * fake ssh:
 *
 * - a Claude Code tab's own connection asks for `inbox` when its holder
 *   offers it, its launch asks the holder to keep the session's decisions,
 *   and the launch's connection is attached to the app's record: a decision
 *   filed then is put into the holder, on the holder's route;
 * - the holder's list is read at the attach, before any put;
 * - the connection's close takes that holder port away again, and the
 *   tab's next connection over a new link is attached in its place;
 * - a holder that does not offer `inbox` sees no inbox frame, and the tab is
 *   not attached;
 * - fix round 1 (review BLOCKER 1): the holder takes the inbox frames from
 *   the connection attached to the terminal alone (the fake holder answers
 *   any other `not-connected`, as helper serve.rs inbox_app does), so a
 *   connection is attached to the record only once its term.attach is
 *   answered: at the launch, at an attach again, and at a take-over of the
 *   session kept running, whose port is `adopted`: what its holder still
 *   lists comes back from the last run;
 * - fix round 2 (recheck MAJOR): nothing else comes back at a take-over. A
 *   decision with the app when the run ended, and one filed in a session a
 *   Restart ended before it, stay ENDED and are put nowhere (the user's Send
 *   again brings them back).
 *
 * Mutants this must catch: the launch not asking for the inbox; the
 * connection attached before its term.attach is answered (at the launch, or
 * at its open: each connection's first inbox frame is checked to follow its
 * term.attach, and each list to be answered, fix round 2); the close not
 * detaching it; the frames sent to a holder that did not offer `inbox`; a
 * take-over's port not adopted; a take-over bringing back every ENDED item
 * of the tab.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { forgetRemoteHelperTab, remoteHelperPty, restartRemoteProgram, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { _resetDecisionInboxForTest, startDecisionInbox, type DecisionInbox } from '../../../src/main/canvas/decision-inbox'
import { FakeConn, FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
/** An SSH Persistent tab through the helper: kept running until it is ended,
 *  on a machine whose check read that logind keeps a session's processes. */
const KEPT_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work' }
const KEPT_MACHINE: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: 'root', linger: 'no' } }
const CANVAS = 'c0ffee12'
const R1 = 'Review #1 - 1 note · canvas_review R1'
const R2 = 'Review #2 - 2 notes · canvas_review R2'

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
  // Claude Code's own run screen: its package says it reads a hook's reply.
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let inbox: DecisionInbox
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

function plugIn(machine: RemoteMachineRecord = MACHINE): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals,
  })
}

function host(holder: FakeHolder): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

/** The fake host for a session kept running until it is ended: a hold
 *  starts it until it is launched; from then on a hold exits 3, as a holder
 *  for that session runs, and list mode lists it, until it has ended. */
function hostKept(holder: FakeHolder): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') {
        const sessions = holder.launch && !holder.ended ? [record()] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function started(id: string, caps: string[], helperVersion?: string): Promise<{ holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  holder.caps = caps
  if (helperVersion !== undefined) holder.helperVersion = helperVersion
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}

const inboxFrames = (h: FakeHolder) => h.requests.filter((m) => String(m.t).startsWith('inbox.')).map((m) => m.t)

/** Fix round 2 (recheck MINOR): every frame each fake connection wrote back
 *  to the app, by connection (a closed one included). */
let answers = new Map<FakeConn, Array<Record<string, unknown>>>()

/**
 * Fix round 2 (recheck MINOR): on every connection to `holders` that sent an
 * inbox frame, its term.attach came first, and each of its lists was
 * answered with the holder's state (never refused `not-connected`), as the
 * local manager's check reads it. Returns how many lists were sent.
 */
function listsAfterAttach(...holders: FakeHolder[]): number {
  let lists = 0
  for (const [conn, back] of answers) {
    if (!holders.includes(conn.holder)) continue
    const sent = conn.frames.map((f) => String(f.t))
    const first = sent.findIndex((t) => t.startsWith('inbox.'))
    if (first < 0) continue
    const attach = sent.indexOf('term.attach')
    expect(attach, `a term.attach before the first inbox frame (${sent.join(' ')})`).toBeGreaterThanOrEqual(0)
    expect(attach, `a term.attach before the first inbox frame (${sent.join(' ')})`).toBeLessThan(first)
    for (const f of conn.frames.filter((x) => x.t === 'inbox.list')) {
      lists++
      expect(back.find((a) => a.re === f.id)?.t, `the answer to inbox.list ${String(f.id)} (sent: ${conn.frames.map((x) => `${String(x.t)}#${String(x.id)}`).join(' ')}; answered: ${back.map((a) => `${String(a.t)}#${String(a.re)}`).join(' ')})`).toBe('inbox.state')
    }
  }
  return lists
}

/**
 * The fake host for one SSH Persistent tab's sessions, one holder each: a
 * hold, once the holder it last started has ended, starts a new one; while
 * one runs, a hold exits 3 and list mode lists it (as restart-program.test.ts
 * reads it). `holders` are every holder it started, in order.
 */
function hostKeptSeq(id: string): { holders: FakeHolder[]; current: () => FakeHolder } {
  const make = (): FakeHolder => {
    const h = new FakeHolder(remoteSessionId(id), id, store)
    h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'inbox']
    return h
  }
  const holders = [make()]
  const current = (): FakeHolder => holders[holders.length - 1]
  const record = (): Record<string, unknown> => ({ ...current().record(), endpoint: `/tmp/aicc-1000/${current().sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (current().launch && !current().ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        if (current().ended) holders.push(make())
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') {
        const sessions = current().launch && !current().ended ? [record()] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (current().ended ? null : current().connect()),
  }
  return { holders, current }
}

const RECORD_DEPS = { route: () => ({ route: 'gateway' as const }), takesHookReply: () => true }

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-inbox-'))
  logs.length = 0
  registerProvider(provider)
  plugIn()
  _resetDecisionInboxForTest()
  inbox = startDecisionInbox(RECORD_DEPS)
  answers = new Map()
  const send = FakeConn.prototype.sendJson
  vi.spyOn(FakeConn.prototype, 'sendJson').mockImplementation(function (this: FakeConn, v: Record<string, unknown>) {
    const back = answers.get(this) ?? []
    back.push(v)
    answers.set(this, back)
    send.call(this, v)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  setRemoteHelperDeps(null)
  _resetDecisionInboxForTest()
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Claude Code tab through the session helper on its machine', () => {
  it('its launch asks the holder for the inbox, the holder is attached with its list read first, and a decision filed then is put there', async () => {
    const id = 'rh-inbox-attach'
    forgetRemoteHelperTab(id)
    const t = await started(id, ['core', 'local', 'hooks', 'mcp', 'inbox'])
    expect(t.holder.attached!.ackedCaps).toContain('inbox')
    expect((t.holder.launch as { inbox?: unknown }).inbox).toBe(true)
    await until('the holder attached', () => inbox.hasHolder(id))
    await until('the list read', () => inboxFrames(t.holder).length > 0)
    expect(inboxFrames(t.holder)[0]).toBe('inbox.list')
    expect(inbox.routeOf(id)).toEqual({ route: 'holder' })
    const { key, settled } = inbox.file(id, R1, CANVAS)
    await settled
    expect(t.holder.inbox.get(key)).toMatchObject({ line: R1, state: 'held' })
    expect(inbox.get(id, key)).toMatchObject({ place: 'holder', state: 'waiting' })

    // The connection closes: that holder port is taken away; the tab attaches
    // again over a new link, and that connection is attached in its place,
    // its list read again before anything else.
    const detach = vi.spyOn(inbox, 'detachHolder')
    const first = t.holder.attached!
    first.close()
    await until('the old port detached', () => detach.mock.calls.length === 1)
    await until('attached again', () => t.holder.attached !== null && t.holder.attached !== first)
    await until('the new port attached', () => inbox.hasHolder(id) && inboxFrames(t.holder).filter((f) => f === 'inbox.list').length === 2)
    expect(t.holder.attached!.ackedCaps).toContain('inbox')
    expect(inbox.routeOf(id)).toEqual({ route: 'holder' })
    const second = inbox.file(id, R2, CANVAS)
    await second.settled
    expect(t.holder.inbox.get(second.key)).toMatchObject({ line: R2, state: 'held' })
    // Fix round 2 (recheck MINOR): on both connections the term.attach came
    // first, and both lists were answered.
    expect(listsAfterAttach(t.holder)).toBe(2)
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
  })

  it('a take-over of the session kept running: its port is adopted and read after its attach; a decision its holder still lists comes back, one taken back to the app stays ENDED and is put nowhere', async () => {
    const id = 'rh-inbox-kept'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'inbox']
    plugIn(KEPT_MACHINE)
    hostKept(holder)
    const first = remoteHelperPty(win, id, { ssh: KEPT_TAB }, 100, 30)!
    await until('the launch', () => holder.launch !== null && holder.attached !== null).catch((e: Error) => { throw new Error(`${e.message}\n${logs.slice(-12).join('\n')}`) })
    await until('the holder attached', () => inbox.hasHolder(id))
    expect((holder.launch as { inbox?: unknown }).inbox).toBe(true)
    const { key, settled } = inbox.file(id, R1, CANVAS)
    const kept = inbox.file(id, R2, CANVAS)
    await Promise.all([settled, kept.settled])
    expect(holder.inbox.get(key)?.state).toBe('held')
    expect(holder.inbox.get(kept.key)?.state).toBe('held')
    // R1 taken back to be typed (the app's now), then the app quits before
    // it is typed: the session is let go of, kept running there, and the
    // quit's teardown ends what was not delivered.
    await expect(inbox.claim(id, key)).resolves.toBe('go')
    expect(holder.inbox.has(key)).toBe(false)
    first.kill()
    await until('let go', () => holder.attached === null)
    inbox.sessionEnded(id)
    expect(inbox.get(id, key)).toMatchObject({ place: 'app', state: 'waiting', ended: true, reason: 'session-gone' })
    expect(inbox.get(id, kept.key)).toMatchObject({ place: 'holder', ended: true, reason: 'session-gone' })
    // The next start: the restored tab takes the session kept running over.
    forgetRemoteHelperTab(id)
    const listsBefore = inboxFrames(holder).filter((f) => f === 'inbox.list').length
    const second = remoteHelperPty(win, id, { ssh: KEPT_TAB, remoteVia: 'helper' }, 100, 30)!
    await until('attached again', () => holder.attached !== null)
    await until('its list read', () => inboxFrames(holder).filter((f) => f === 'inbox.list').length === listsBefore + 1)
    // What its holder lists is that conversation's: it comes back.
    await until('the decision its holder lists back', () => inbox.get(id, kept.key)?.ended === undefined)
    expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(inbox.get(id, kept.key)).toMatchObject({ place: 'holder', state: 'waiting' })
    expect(inbox.routeOf(id)).toEqual({ route: 'holder' })
    // Fix round 2 (recheck MAJOR): R1 its holder does not list stays ENDED,
    // with the app, and is put nowhere; the user's Send again brings it back.
    await new Promise((r) => setTimeout(r, 50))
    expect(inbox.get(id, key)).toMatchObject({ place: 'app', state: 'waiting', ended: true, reason: 'session-gone' })
    expect(holder.inbox.has(key)).toBe(false)
    expect(holder.requests.filter((r) => r.t === 'inbox.put' && r.key === key)).toHaveLength(1)
    await expect(inbox.claim(id, key)).resolves.toBe('wait')
    expect(listsAfterAttach(holder)).toBe(2)
    second.kill()
    forgetRemoteHelperTab(id)
    await until('let go', () => holder.attached === null)
  })

  // Fix round 2 (recheck MAJOR): a Restart, then an update that keeps the
  // next session, then its take-over. Mutant: the take-over brings back
  // every ENDED item of the tab, so D1 (filed in the session the Restart
  // ended) is put into the next session's holder and handed at its Stop.
  it('a take-over after an update brings back nothing of a session a Restart ended before it: D1 stays ENDED and is put nowhere, D2 comes back', async () => {
    const id = 'rh-inbox-restart-kept'
    forgetRemoteHelperTab(id)
    plugIn(KEPT_MACHINE)
    const h = hostKeptSeq(id)
    // P1, launched; D1 filed and put there.
    const first = remoteHelperPty(win, id, { ssh: KEPT_TAB }, 100, 30)!
    await until('the launch', () => h.current().launch !== null && h.current().attached !== null).catch((e: Error) => { throw new Error(`${e.message}\n${logs.slice(-12).join('\n')}`) })
    await until('P1 attached', () => inbox.hasHolder(id))
    const p1 = h.current()
    const d1 = inbox.file(id, R1, CANVAS)
    await d1.settled
    expect(p1.inbox.get(d1.key)?.state).toBe('held')
    // Restart of its CLI on the machine: the session there is ended, and
    // the PTY manager's kill ends the tab's decisions (sessionEnded).
    expect(restartRemoteProgram(id).ok).toBe(true)
    first.kill()
    inbox.sessionEnded(id)
    forgetRemoteHelperTab(id, true)
    await until('P1 ended', () => p1.ended)
    // P2, launched in the same tab: a fresh attach puts none of what ended.
    const second = remoteHelperPty(win, id, { ssh: KEPT_TAB, remoteVia: 'helper' }, 100, 30)!
    await until('P2 launched', () => h.holders.length === 2 && h.current().launch !== null && h.current().attached !== null)
    const p2 = h.current()
    await until('P2 attached and its list read', () => inbox.hasHolder(id) && inboxFrames(p2).includes('inbox.list'))
    await until('D1 the app\'s, still ENDED', () => inbox.get(id, d1.key)?.place === 'app')
    expect(inbox.get(id, d1.key)).toMatchObject({ ended: true, reason: 'session-gone' })
    const d2 = inbox.file(id, R2, CANVAS)
    await d2.settled
    expect(p2.inbox.get(d2.key)?.state).toBe('held')
    // The update keeps P2: let go of, the quit's teardown ends what was not
    // delivered, and the next run reads the saved record back.
    second.kill()
    await until('P2 let go', () => p2.attached === null)
    inbox.sessionEnded(id)
    const saved = inbox.all()
    _resetDecisionInboxForTest()
    inbox = startDecisionInbox(RECORD_DEPS, saved)
    forgetRemoteHelperTab(id)
    const listsBefore = inboxFrames(p2).filter((f) => f === 'inbox.list').length
    const third = remoteHelperPty(win, id, { ssh: KEPT_TAB, remoteVia: 'helper' }, 100, 30)!
    await until('P2 taken over', () => p2.attached !== null)
    await until('its list read', () => inboxFrames(p2).filter((f) => f === 'inbox.list').length === listsBefore + 1)
    await until('D2 back', () => inbox.get(id, d2.key)?.ended === undefined)
    expect(h.holders).toHaveLength(2)
    expect(inbox.get(id, d2.key)).toMatchObject({ place: 'holder', state: 'waiting' })
    await new Promise((r) => setTimeout(r, 50))
    expect(inbox.get(id, d1.key)).toMatchObject({ place: 'app', state: 'waiting', ended: true })
    expect(p2.inbox.has(d1.key)).toBe(false)
    expect(p2.requests.filter((r) => r.t === 'inbox.put' && r.key === d1.key)).toEqual([])
    await expect(inbox.claim(id, d1.key)).resolves.toBe('wait')
    expect(listsAfterAttach(p1, p2)).toBe(3)
    third.kill()
    forgetRemoteHelperTab(id)
    await until('P2 let go again', () => p2.attached === null)
  })

  it('a holder that does not offer inbox sees no inbox frame, and the tab is not attached: its decisions stay with the app', async () => {
    const id = 'rh-inbox-older'
    forgetRemoteHelperTab(id)
    const t = await started(id, ['core', 'local', 'hooks', 'mcp'])
    expect(t.holder.attached!.ackedCaps).not.toContain('inbox')
    expect((t.holder.launch as { inbox?: unknown }).inbox).toBeUndefined()
    const { key, settled } = inbox.file(id, R2, CANVAS)
    await settled
    expect(inbox.hasHolder(id)).toBe(false)
    expect(inbox.get(id, key)).toMatchObject({ place: 'app', state: 'waiting' })
    expect(inboxFrames(t.holder)).toEqual([])
    // The same version as the app's copy: restarting would not help.
    expect(inbox.routeOf(id)).toEqual({ route: 'none', why: 'holder-no-inbox' })
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
  })

  // Fix round 1 (review MINOR): the remote side says restart-once too, and
  // only for a holder older than the app's copy for its machine. Mutant: no
  // note at all on the remote side (the builder's), or one by `!==`.
  it('a holder older than the copy of the app that does not offer inbox: the note says restart once', async () => {
    const id = 'rh-inbox-oldest'
    forgetRemoteHelperTab(id)
    const t = await started(id, ['core', 'local', 'hooks', 'mcp'], '0.0.9')
    await until('the note', () => inbox.routeOf(id).route === 'none')
    expect(inbox.routeOf(id)).toEqual({ route: 'none', why: 'restart-once' })
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
  })

  it('a holder newer than the copy of the app that does not offer inbox: the plain reason, not restart once', async () => {
    const id = 'rh-inbox-newer'
    forgetRemoteHelperTab(id)
    const t = await started(id, ['core', 'local', 'hooks', 'mcp'], '0.2.0')
    await until('the note', () => inbox.routeOf(id).route === 'none')
    expect(inbox.routeOf(id)).toEqual({ route: 'none', why: 'holder-no-inbox' })
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
  })
})
