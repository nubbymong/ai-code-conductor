/**
 * ADR-030 probe P3 on a clean-up host: FAIL, and its decided
 * fallback: a machine whose logind ends the user's processes when the login
 * that started them ends (KillUserProcesses yes). Its review (MAJOR): a
 * machine whose logind gave the Check no answer is not one, and keeps what it
 * had before (the one-shot hold; SSH Persistent on the usual path).
 *
 * P3 found every holder the one-shot `hold` started there gone 10 s after
 * that exec ended, so no tab of any kind could start through the helper on
 * such a machine. Every tab's holder there now starts from the `anchor`
 * exec, which stays open until the tab's holder has ended and its folder
 * went; one that ends first ends the tab's session, saying so. An SSH
 * Persistent tab there goes through the helper not kept ("no re-attach"):
 * the away clock, no machine named as keeping it, and its next start
 * carries on its conversation (--continue) once it showed it, was restored,
 * or is a Re-attach. A restored tab with no mark goes through the helper
 * there too (no tmux session the app started outlived its connection), as
 * does a new tab of its config while it has not started; one started on the
 * usual path this run still holds its config there.
 *
 * Mutants this must catch: the one-shot hold on such a machine (no anchor);
 * the anchor closed before the holder ended or its folder went, or never; a
 * lost anchor left unnoticed; an SSH Persistent tab there kept, or on the
 * usual path; its next start with no --continue; a restored tab there held
 * to tmux; an anchor, or an SSH Persistent tab through the helper, on a
 * machine whose logind gave no answer.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperFlowState, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import { ANCHOR_HELD, REMOTE_AWAY_SECS } from '../../../src/main/remote-helper/scripts'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { IPC } from '../../../src/shared/ipc-channels'
import type { SSHOptions } from '../../../src/main/ssh-options'
import type { DetachedRemote } from '../../../src/shared/types'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { restoreUsualPaths, takeTheUsualPath } from './old-path-seam'
import { FakeSsh, result, type FakeChild } from './fake-ssh'

const SHA = 'a'.repeat(64)
const OFF: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
/** KillUserProcesses yes, the user not excluded, no linger: P3's clean-up host. */
const ON: RemoteMachineRecord = { ...OFF, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
/** This build's Check got no answer from logind. */
const UNREAD: RemoteMachineRecord = { ...OFF, logind: { kill: '', exclude: '', linger: '' } }
/** SSH Persistent: a config with no `detachable` value. */
const PERSISTENT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let machine: RemoteMachineRecord = ON
let registry: DetachedRemote[] = []
let logs: string[] = []
const flows = new Map<string, unknown[]>()
const win = {
  webContents: { send: (ch: string, msg: unknown) => { const m = new RegExp(`^${IPC.SSH_FLOW_STATE}:(.+)$`).exec(ch); if (m) flows.set(m[1], [...(flows.get(m[1]) ?? []), msg]) } },
  isDestroyed: () => false,
}

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    registry: () => registry,
  })
}

const recordLine = (holder: FakeHolder, over: Record<string, unknown> = {}): string =>
  JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...over })

/** The host for one holder: the anchored hold prints its record, then the anchor's line, and stays open. */
function host(holder: FakeHolder, anchor: (n: string) => { stdout: string; code?: number; stderr?: string } = (n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n${recordLine(holder)}\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` })): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'anchor') return anchor(n)
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${recordLine(holder)}\n` }
      if (c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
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

/** The app's own start of a helper tab, as the session it makes (index.ts remoteHelperPty). */
const rhPty = (...a: Parameters<typeof remoteHelperPty>): RemoteHelperPty | null => remoteHelperPty(...a) as RemoteHelperPty | null
const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv
const anchorChild = (): FakeChild => ssh.children[ssh.calls.findIndex((c) => c.script === 'anchor')]
const open = (c: FakeChild): boolean => c.exitCode === null && c.signalCode === null

/** Starts tab `id` against a new holder and waits for its launch and attach. */
async function started(id: string, s: SSHOptions = PERSISTENT, extra: Record<string, unknown> = {}): Promise<{ holder: FakeHolder; pty: RemoteHelperPty; shown: () => string }> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  host(holder)
  const pty = rhPty(win, id, { ssh: s, configId: 'cfg-rocky', ...extra }, 100, 30)
  expect(pty, 'the tab goes through the helper').not.toBeNull()
  let out = ''
  pty!.onData((d) => { out += d })
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty!, shown: () => out }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-no-reattach-'))
  registerProvider(provider)
  machine = ON
  registry = []
  logs = []
  flows.clear()
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('an SSH Persistent tab on a machine whose logind ends your processes at logout', () => {
  it('goes through the helper not kept: its holder from the anchor (no one-shot hold), the away clock, no machine named as keeping it, and the log says so', async () => {
    const id = 'nr-new'
    forgetRemoteHelperTab(id)
    const tab = await started(id)
    try {
      expect(ssh.scripts()).toContain('anchor')
      expect(ssh.scripts()).not.toContain('hold')
      // The anchor's hold is the away kind's: its script carries the away clock, and no kind value.
      const call = ssh.calls.find((c) => c.script === 'anchor')!
      expect(call.values).toHaveLength(7)
      expect(tab.pty.untilEnded).toBe(false)
      // Its flow state says how the helper
      // holds it (pushed, and the catch-up the same), so its header pill and
      // its config's chip can say it is not kept.
      expect(flows.get(id)).toEqual([{ state: 'through-helper', anchored: true, noReattach: true }])
      expect(remoteHelperFlowState(id)).toEqual({ state: 'through-helper', anchored: true, noReattach: true })
      expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper on dev@rocky.lan:22`) && l.includes(', not kept (no re-attach: on its machine a session lasts only as long as the connection that started it)'))).toBe(true)
      expect(REMOTE_AWAY_SECS).toBe(120)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('its anchor stays open while the tab runs, and closes only once the holder ended and its folder went', async () => {
    const id = 'nr-close'
    forgetRemoteHelperTab(id)
    const tab = await started(id)
    const child = anchorChild()
    // At the anchor's close: had the holder ended, and had its folder's removal (its files were sent) ended?
    let atClose: { holderEnded: boolean; folderGone: boolean } | null = null
    child.stdin.on('finish', () => {
      atClose = { holderEnded: tab.holder.ended, folderGone: ssh.calls.some((c, i) => c.script === 'unsession' && ssh.children[i].exitCode !== null) }
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(open(child)).toBe(true)
    expect(tab.pty.anchorPid).toBe(child.pid)
    tab.pty.kill()
    await until('the anchor closed', () => !open(child))
    expect(tab.holder.ended).toBe(true)
    expect(atClose).toEqual({ holderEnded: true, folderGone: true })
    expect(child.exitCode).toBe(0)
    expect(tab.pty.anchorPid).toBeUndefined()
    // A close it asked for is not a lost connection.
    expect(logs.some((l) => l.includes('the connection that holds its session'))).toBe(false)
    forgetRemoteHelperTab(id)
  })

  // An anchor that ends while a close the
  // app asked for runs its ending chain (after kill(), before closeAnchor)
  // is no lost connection: nothing says it was.
  it('an anchor that ends after the tab was closed, before the close let go of it, is not called a lost connection', async () => {
    const id = 'nr-close-race'
    forgetRemoteHelperTab(id)
    const tab = await started(id)
    const child = anchorChild()
    let out = ''
    tab.pty.onData((d) => { out += d })
    tab.pty.kill()
    // The host's side ends it at once: before the holder's end and the folder's removal let go of it.
    child.finish(255)
    await tab.pty.ended
    await until('the holder ended', () => tab.holder.ended)
    await new Promise((r) => setTimeout(r, 30))
    expect(logs.some((l) => l.includes('the connection that holds its session'))).toBe(false)
    expect(out).not.toContain('the connection that held it there was lost')
    forgetRemoteHelperTab(id)
  })

  it('an anchor that ends while the tab runs ends the session, and the tab says so', async () => {
    const id = 'nr-lost'
    forgetRemoteHelperTab(id)
    const tab = await started(id)
    let exited = false
    tab.pty.onExit(() => { exited = true })
    // The host's side ends it (the login closed there).
    anchorChild().finish(255)
    await until('the tab ended', () => exited)
    expect(tab.holder.ended).toBe(true)
    expect(tab.shown()).toContain('[This tab\'s session on rocky.lan has ended: the connection that held it there was lost')
    expect(tab.shown()).toContain('Restart starts it again.]')
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${remoteSessionId(id)}: the connection that holds its session on rocky.lan ended (`))).toBe(true)
    forgetRemoteHelperTab(id)
  })

  it('a Restart after it showed its session carries on its conversation (--continue); a close and a new start does not', async () => {
    const id = 'nr-restart'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    expect(argv(first.holder)).not.toContain('--continue')
    first.pty.kill()
    forgetRemoteHelperTab(id, true)
    await until('the first holder ended', () => first.holder.ended)
    const second = await started(id)
    expect(argv(second.holder)).toContain('--continue')
    second.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the second holder ended', () => second.holder.ended)
    const third = await started(id)
    expect(argv(third.holder)).not.toContain('--continue')
    third.pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a restored one with no mark goes through the helper there (no tmux session the app started outlived its connection) and carries on its conversation', async () => {
    const id = 'nr-restored'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id, tmuxConfigId: 'cfg-rocky' }])
    const tab = await started(id)
    try {
      expect(argv(tab.holder)).toContain('--continue')
      expect(ssh.scripts()).toContain('anchor')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux holds no new tab of
  // its config to the usual path; it is attached to by its own tab (by its
  // session id), through the helper, not kept.
  it('a new tab of a config whose restored tab has not started, or with a left-running tmux entry of another session, goes through the helper there, as one started on the usual path this run does', async () => {
    forgetRemoteHelperTab('nr-unshown')
    noteRestoredRemoteTabs([{ id: 'nr-unshown', tmuxConfigId: 'cfg-rocky' }])
    registry = [{ sessionId: 'left-1', configId: 'cfg-rocky', host: 'rocky.lan', username: 'dev', remotePath: '~/work', port: 22, mux: 'tmux', label: 'Rocky', detachedAt: 1 }]
    const tab = await started('nr-fresh')
    tab.pty.kill()
    forgetRemoteHelperTab('nr-fresh')
    // A tab of the config started on the usual path this run. Nothing the route gives takes that path now (the NOT-YET list is empty,
    // LEG39 PR 4 and PR 5), so a saved password the app cannot sign in with takes it for this one start (old-path-seam.ts); the
    // switch off took it until 2.1.3-beta.38, a command that opens a shell until LEG39 PR 4.
    takeTheUsualPath('password')
    try {
      expect(rhPty(win, 'nr-usual', { ssh: { ...PERSISTENT, password: 'pw' }, configId: 'cfg-rocky' }, 100, 30)).toBeNull()
    } finally {
      restoreUsualPaths()
    }
    logs = []
    const after = await started('nr-after')
    expect(after.pty.untilEnded).toBe(false)
    after.pty.kill()
    expect(logs.some((l) => l.includes('the usual SSH path') && l.includes('nr-after'))).toBe(false)
    for (const id of ['nr-unshown', 'nr-usual', 'nr-after']) forgetRemoteHelperTab(id)
  })

  // No loginctl there, or no logind, where
  // processes outlive a logout and nothing measured a holder: as before,
  // the usual path, where tmux keeps it.
  // 2.1.3-beta.38 (the remote cutover): the usual path, saying why, until
  // then; now through the helper not kept, on the one-shot hold (no anchor:
  // nothing measured one there), as a helper-only tab went. A restored tab with no
  // mark is attached to through the helper (2.1.3-beta.39: the same hold).
  it('on a machine whose logind gave the Check no answer: through the helper not kept, on the one-shot hold; a restored tab with no mark too, to attach to its session under tmux', async () => {
    machine = UNREAD
    const tab = await started('nr-unread')
    try {
      expect(ssh.scripts()).toContain('hold')
      expect(ssh.scripts()).not.toContain('anchor')
      expect(tab.pty.untilEnded).toBe(false)
      expect(remoteHelperFlowState('nr-unread')).toMatchObject({ state: 'through-helper', noReattach: true })
      expect(remoteHelperFlowState('nr-unread')).not.toMatchObject({ anchored: true })
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab('nr-unread')
    }
    noteRestoredRemoteTabs([{ id: 'nr-unread-restored' }])
    const restored = await started('nr-unread-restored', PERSISTENT, { configId: 'cfg-other' })
    try {
      expect(argv(restored.holder)[3]).toContain('has-session')
      expect(restored.pty.untilEnded).toBe(false)
      expect(remoteHelperFlowState('nr-unread-restored')).toMatchObject({ state: 'through-helper', noReattach: true })
      expect(logs.some((l) => l.includes('nr-unread-restored') && l.includes('the usual SSH path'))).toBe(false)
    } finally {
      restored.pty.kill()
      forgetRemoteHelperTab('nr-unread-restored')
    }
  })
})

describe('every tab on such a machine starts its holder from the anchor', () => {
  // A session kept until it is ended
  // outlives every connection, so an anchor (which ends it with its exec) is
  // never asked for one.
  it('a holder kept until it is ended is never anchored: such a terminal is refused at once', () => {
    const spec = remoteLaunchSpec(ON, { program: ON.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
    const make = (kind: 'away' | 'until-ended', anchored: boolean) => () => new RemoteHelperPty({ appPtyId: 'nr-kind-check', machine: ON, installId: 'f'.repeat(32), runner: ssh, spec, kind, ...(anchored ? { anchored: true } : {}), log: () => {} })
    expect(make('until-ended', true)).toThrow('a holder kept until it is ended is never anchored')
    expect(ssh.calls).toHaveLength(0)
    // Either alone is a terminal (closed at once: nothing of it is started here).
    for (const ok of [make('until-ended', false), make('away', true)]) ok().kill()
  })

  it('a plain SSH tab (Connection SSH): anchored, with the away clock', async () => {
    const tab = await started('nr-plain', PLAIN)
    expect(ssh.scripts()).toContain('anchor')
    expect(ssh.scripts()).not.toContain('hold')
    expect(logs.some((l) => l.startsWith('[remote-helper] nr-plain: through the session helper') && l.includes(', held by a connection kept open for it'))).toBe(true)
    // Anchored, and kept by nothing else (it is no SSH Persistent tab).
    expect(flows.get('nr-plain')).toEqual([{ state: 'through-helper', anchored: true }])
    expect(remoteHelperFlowState('nr-plain')).toEqual({ state: 'through-helper', anchored: true })
    tab.pty.kill()
    forgetRemoteHelperTab('nr-plain', true)
    // A Restart forgets it until the next start says it again.
    expect(remoteHelperFlowState('nr-plain')).toBeNull()
    forgetRemoteHelperTab('nr-plain')
  })

  it('a Terminal only tab: anchored', async () => {
    const holder = new FakeHolder(remoteSessionId('nr-shell'), 'nr-shell', store)
    host(holder)
    const pty = rhPty(win, 'nr-shell', { ssh: PERSISTENT, shellOnly: true }, 100, 30)!
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(ssh.scripts()).toContain('anchor')
    expect(logs.some((l) => l.startsWith('[remote-helper] nr-shell: a Terminal only tab through the session helper') && l.endsWith(', held by a connection kept open for it'))).toBe(true)
    expect(flows.get('nr-shell')).toEqual([{ state: 'through-helper', anchored: true }])
    expect(remoteHelperFlowState('nr-shell')).toEqual({ state: 'through-helper', anchored: true })
    pty.kill()
    forgetRemoteHelperTab('nr-shell')
  })

  // A dropped connection there comes back
  // within two minutes, as before; an anchored one would end the tab.
  it('on a machine whose logind gave the Check no answer: a plain SSH tab and a Terminal only tab take the one-shot hold, as before', async () => {
    machine = UNREAD
    const tab = await started('nr-unread-plain', PLAIN)
    expect(ssh.scripts()).toContain('hold')
    expect(ssh.scripts()).not.toContain('anchor')
    expect(tab.pty.anchorPid).toBeUndefined()
    expect(logs.some((l) => l.startsWith('[remote-helper] nr-unread-plain: through the session helper') && !l.includes('held by a connection') && !l.includes('not kept'))).toBe(true)
    expect(flows.get('nr-unread-plain')).toEqual([{ state: 'through-helper' }])
    tab.pty.kill()
    forgetRemoteHelperTab('nr-unread-plain')
    const holder = new FakeHolder(remoteSessionId('nr-unread-shell'), 'nr-unread-shell', store)
    host(holder)
    const calls = ssh.calls.length
    const pty = rhPty(win, 'nr-unread-shell', { ssh: PERSISTENT, shellOnly: true }, 100, 30)!
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(ssh.calls.slice(calls).map((c) => c.script)).toContain('hold')
    expect(ssh.calls.slice(calls).map((c) => c.script)).not.toContain('anchor')
    expect(logs.some((l) => l.startsWith('[remote-helper] nr-unread-shell: a Terminal only tab through the session helper') && !l.includes('held by a connection'))).toBe(true)
    expect(flows.get('nr-unread-shell')).toEqual([{ state: 'through-helper' }])
    pty.kill()
    forgetRemoteHelperTab('nr-unread-shell')
  })

  it('on a machine whose logind does not end processes at logout: the one-shot hold, as before, and SSH Persistent kept until it is ended', async () => {
    machine = OFF
    const holder = new FakeHolder(remoteSessionId('nr-off'), 'nr-off', store)
    host(holder)
    const base = ssh.host.answer
    ssh.host = { ...ssh.host, answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${recordLine(holder, { away: null, lifetime: 'until-ended' })}\n` } : base(c)) }
    const pty = rhPty(win, 'nr-off', { ssh: PERSISTENT, configId: 'cfg-rocky' }, 100, 30)!
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(ssh.scripts()).toContain('hold')
    expect(ssh.scripts()).not.toContain('anchor')
    expect(pty.untilEnded).toBe(true)
    // Kept: its machine named, and neither held by a connection nor not kept.
    expect(flows.get('nr-off')).toEqual([{ state: 'through-helper', kept: { did: OFF.did } }])
    pty.kill()
    forgetRemoteHelperTab('nr-off')
  })

  it('a hold the anchor could not make: the start fails saying why, and no anchor is left open', async () => {
    const holder = new FakeHolder(remoteSessionId('nr-fail'), 'nr-fail', store)
    host(holder, (n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 1, stderr: 'no room' }))
    const pty = rhPty(win, 'nr-fail', { ssh: PLAIN }, 100, 30)!
    let out = ''
    pty.onData((d) => { out += d })
    await until('the note', () => out.includes('could not start through the session helper'))
    expect(out).toContain('could not start a holder (exit 1: no room)')
    expect(open(anchorChild())).toBe(false)
    pty.kill()
    forgetRemoteHelperTab('nr-fail')
  })

  it('a holder an earlier run left for the session (the anchored hold exits 3): ended first, then a new one held by a new anchor, the first exec gone', async () => {
    const id = 'nr-left'
    forgetRemoteHelperTab(id)
    const old = new FakeHolder(remoteSessionId(id), id, store)
    old.launch = { t: 'term.launch' }
    old.child = 'running'
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    let anchors = 0
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
        if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
        if (c.script === 'anchor') {
          anchors++
          if (anchors === 1) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
          return { stdout: `AICC-HASH ${n} ok ${SHA}\n${recordLine(fresh)}\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` }
        }
        if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: old.ended ? [] : [JSON.parse(recordLine(old))], removed: 0, skipped: 0 })}\n` }
        return { code: 1 }
      },
      bridge: () => (old.ended ? fresh.connect() : old.connect()),
    }
    const pty = rhPty(win, id, { ssh: PERSISTENT, configId: 'cfg-rocky' }, 100, 30)!
    await until('the new launch', () => fresh.launch !== null && fresh.attached !== null)
    expect(old.endsAsked).toBe(1)
    expect(logs).toContain(`[remote-helper] ${remoteSessionId(id)}: a holder an earlier run left for this tab is ended first`)
    const execs = ssh.calls.map((c, i) => [c.script, ssh.children[i]] as const).filter(([s]) => s === 'anchor').map(([, c]) => c)
    expect(execs).toHaveLength(2)
    expect(execs[0].exitCode).toBe(3)
    expect(open(execs[1])).toBe(true)
    expect(pty.anchorPid).toBe(execs[1].pid)
    pty.kill()
    await until('the anchor closed', () => !open(execs[1]))
    forgetRemoteHelperTab(id)
  })

  it('a hold whose record does not read: the start fails saying so, and its anchor is closed', async () => {
    const holder = new FakeHolder(remoteSessionId('nr-unread-record'), 'nr-unread-record', store)
    host(holder, (n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\nnot a record\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` }))
    const pty = rhPty(win, 'nr-unread-record', { ssh: PLAIN }, 100, 30)!
    let out = ''
    pty.onData((d) => { out += d })
    await until('the note', () => out.includes('could not start through the session helper'))
    expect(out).toContain('started a holder whose record does not read')
    await until('the anchor closed', () => !open(anchorChild()))
    expect(pty.anchorPid).toBeUndefined()
    pty.kill()
    forgetRemoteHelperTab('nr-unread-record')
  })

  it('a holder of another kind than asked: ended, then its anchor closed, and nothing is launched', async () => {
    const holder = new FakeHolder(remoteSessionId('nr-kind'), 'nr-kind', store)
    host(holder, (n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n${recordLine(holder, { away: null, lifetime: 'until-ended' })}\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` }))
    const pty = rhPty(win, 'nr-kind', { ssh: PLAIN }, 100, 30)!
    let out = ''
    pty.onData((d) => { out += d })
    await until('the note', () => out.includes('could not start through the session helper'))
    expect(out).toContain('a holder of another kind than this tab asked for')
    // The note's own next step says to press Check; the sentence before it does not say it too.
    expect(out.match(/press Check/gi)).toHaveLength(1)
    await until('the anchor closed', () => !open(anchorChild()))
    expect(holder.launch).toBeNull()
    pty.kill()
    forgetRemoteHelperTab('nr-kind')
  })
})
