/**
 * A tab through the session helper on another machine keeps its canvas
 * decisions with its holder (2.1.3-beta.31, planning #536; plan section 3.4,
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
 *   not attached.
 *
 * Mutants this must catch: the launch not asking for the inbox; the
 * connection not attached after the launch; the close not detaching it; the
 * frames sent to a holder that did not offer `inbox`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { _resetDecisionInboxForTest, startDecisionInbox, type DecisionInbox } from '../../../src/main/canvas/decision-inbox'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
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

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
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

async function started(id: string, caps: string[]): Promise<{ holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  holder.caps = caps
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}

const inboxFrames = (h: FakeHolder) => h.requests.filter((m) => String(m.t).startsWith('inbox.')).map((m) => m.t)

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-inbox-'))
  logs.length = 0
  registerProvider(provider)
  plugIn()
  _resetDecisionInboxForTest()
  inbox = startDecisionInbox({ route: () => ({ route: 'gateway' }), takesHookReply: () => true })
})
afterEach(() => {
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
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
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
    t.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the holder ended', () => t.holder.ended)
  })
})
