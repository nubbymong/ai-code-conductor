/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): "Conversation resumed".
 *
 * PARI42 PR 4 (D4): said only for a start that carried an id (the conversation the tab was on, by its id): a start meant to carry on with
 * no id carries nothing, begins a new conversation and says Conversation not found instead (conversation-word-start.test.ts).
 *
 * A tab its machine keeps whose start LAUNCHED its program on the tab's conversation (its kept session was over, so the start made a new
 * session that carries on the conversation: a restored tab, a start with reconnect (a Restart after the CLI ran, for example once the tab
 * reads Ended)) says so, in one flow-state
 * push of its own: `resumed: true`, once, at its first attach. It is a push and never the catch-up answer (remoteHelperFlowState), which a
 * window that reloads asks for: that would say it again. It is never said for a start that attached to the session the machine kept (nothing
 * was launched), for a tab that is new (no conversation to carry on), for a start that begins a new conversation, for the start after the
 * status line's Restart of the program (the user asked for it and watched it start; a local tab's Restart says nothing), or for a tab that
 * is not kept.
 *
 * Against remoteHelperPty with a fake ssh and a fake holder, as remote-watchdog.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { endRemoteTab, forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperFlowState, remoteHelperPty, restartRemoteProgram, setRemoteHelperDeps, type RemoteSpawnOptions } from '../../../src/main/remote-helper'
import type { RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { IPC } from '../../../src/shared/ipc-channels'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
/** The conversation a restored tab was saved on, which its start carries on by id. */
const SAVED = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: '/home/dev/work' }
/** A tab its machine keeps: its kept mark (`remoteVia: 'helper'`) with a destination that keeps its session. */
const KEPT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let sent: Array<[string, any]> = []
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }
const flowOf = (id: string) => sent.filter(([ch]) => ch === `${IPC.SSH_FLOW_STATE}:${id}`).map(([, m]) => m)
const resumedOf = (id: string) => flowOf(id).filter((m) => m?.resumed !== undefined)

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
  })
}

/** One machine and one tab's holder; `kept` (the session already runs there) says whether the tab's session is on the machine when the tab starts. */
function machineOf(holder: FakeHolder): void {
  const record = () => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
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
const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-resumed-'))
  sent = []
  registerProvider(provider)
  plugIn()
})
afterEach(async () => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

/** A kept tab that was started, showed its session, and was let go of (a quit): what a restored tab is. Leaves its session running on the machine. */
async function startedThenLeft(id: string, holder: FakeHolder): Promise<void> {
  machineOf(holder)
  const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
  await until('the first attach', () => holder.attached !== null)
  first.kill()
  await until('let go', () => holder.attached === null)
  expect(holder.endsAsked).toBe(0)
  forgetRemoteHelperTab(id)
  sent = []
}

describe('a kept tab whose start launched on its conversation says Conversation resumed', () => {
  it('a restored tab whose session ended while the app was closed: one push with resumed, at its first attach, and its launch is the one that carried on', async () => {
    const id = 'res-restored-ended'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    // The session ended meanwhile (its machine restarted): nothing of it is there.
    holder.vanish()
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    noteRestoredRemoteTabs([{ id }])
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper', resume: SAVED }, 100, 30)!
    await until('the attach', () => fresh.attached !== null)
    await until('the push', () => resumedOf(id).length > 0)
    expect(launches(fresh)).toBe(1)
    expect(resumedOf(id)).toHaveLength(1)
    expect(resumedOf(id)[0]).toMatchObject({ state: expect.any(String), resumed: true, kept: { did: MACHINE.did } })
    // The catch-up answer of a window that reloads is never the word: it would say it again.
    expect(remoteHelperFlowState(id)).not.toHaveProperty('resumed')
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a start with reconnect (a Restart after the CLI ran) whose session is gone launches on the conversation and says so', async () => {
    const id = 'res-reconnect-gone'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(holder)
    const pty = remoteHelperPty(win, id, { ssh: { ...KEPT, reconnect: true }, remoteVia: 'helper', resume: SAVED }, 100, 30)!
    await until('the attach', () => holder.attached !== null)
    await until('the push', () => resumedOf(id).length > 0)
    expect(launches(holder)).toBe(1)
    expect(resumedOf(id)[0]).toMatchObject({ resumed: true })
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })
})

describe('and says nothing where nothing was resumed', () => {
  it('a restored tab whose session still runs is attached to it: nothing was launched, nothing is said', async () => {
    const id = 'res-restored-kept'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const again = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30) as RemoteHelperPty
    await until('the attach to the kept session', () => holder.attached !== null)
    expect(again.attachedToKept).toBe(true)
    expect(launches(holder)).toBe(1)
    await new Promise((r) => setTimeout(r, 100))
    expect(resumedOf(id)).toEqual([])
    again.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a new tab has no conversation to carry on: its first start launches and says nothing', async () => {
    const id = 'res-new'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(holder)
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the attach', () => holder.attached !== null)
    await new Promise((r) => setTimeout(r, 100))
    expect(launches(holder)).toBe(1)
    expect(resumedOf(id)).toEqual([])
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a start that begins a new conversation (a Switch Account\'s Start a new conversation) carries none on, so it says nothing, though its session was over', async () => {
    const id = 'res-fresh'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    holder.vanish()
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    noteRestoredRemoteTabs([{ id }])
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper', freshConversation: true } as RemoteSpawnOptions & { freshConversation: true }, 100, 30)!
    await until('the attach', () => fresh.attached !== null)
    await new Promise((r) => setTimeout(r, 100))
    expect(launches(fresh)).toBe(1)
    expect(resumedOf(id)).toEqual([])
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a tab that is not kept (its holder is the connection\'s, not the machine\'s) says nothing, though its start launches', async () => {
    const id = 'res-not-kept'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    // As an away tab's machine answers: a hold always finds its fresh holder (nothing is kept across connections).
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'reads') return { stdout: result(n, {}) }
        if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { ssh: { ...KEPT, detachable: false } }, 100, 30)!
    await until('the attach', () => holder.attached !== null)
    await new Promise((r) => setTimeout(r, 100))
    expect(resumedOf(id)).toEqual([])
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  // A local tab's Restart says nothing, and the remote tab matches it (owner's rule: a remote tab shows and does what a local one does).
  it('a Restart of its program that the user pressed ends the session and launches on the conversation, and says nothing: the user asked for it and watched it start', async () => {
    const id = 'res-program-restart'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(holder)
    const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the first attach', () => holder.attached !== null)
    expect(restartRemoteProgram(id).ok).toBe(true)
    first.kill()
    await until('its session ended', () => holder.ended)
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    // The window's Restart: the tab's CLI was reached, so its start carries on the conversation.
    const again = remoteHelperPty(win, id, { ssh: { ...KEPT, reconnect: true }, remoteVia: 'helper' }, 100, 30) as RemoteHelperPty
    await until('the new launch', () => fresh.attached !== null)
    expect(again.attachedToKept).toBe(false)
    expect(launches(fresh)).toBe(1)
    await new Promise((r) => setTimeout(r, 100))
    expect(resumedOf(id)).toEqual([])
    again.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a start made attach-only never launches, so it never says it', async () => {
    const id = 'res-attach-only'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    holder.vanish()
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    noteRestoredRemoteTabs([{ id }])
    const pty = remoteHelperPty(win, id, { ssh: { ...KEPT, reconnect: true }, remoteVia: 'helper', attachOnly: true }, 100, 30)!
    await new Promise((r) => setTimeout(r, 200))
    expect(launches(fresh)).toBe(0)
    expect(resumedOf(id)).toEqual([])
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })
})

describe('the first attach of a restored tab says that its machine has answered (2.1.3-beta.42, #825)', () => {
  // The restore run reads it while the tab has printed nothing: the CLI runs there, so the machine is not a silent one.
  const runningOf = (id: string) => flowOf(id).filter((m) => m?.running !== undefined)

  it('attached to the session its machine kept: one push with running, never in the catch-up answer', async () => {
    const id = 'run-kept'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const again = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the attach to the kept session', () => holder.attached !== null)
    await until('its push', () => runningOf(id).length > 0)
    expect(runningOf(id)).toHaveLength(1)
    expect(runningOf(id)[0]).toMatchObject({ state: expect.any(String), running: true, kept: { did: MACHINE.did } })
    expect(remoteHelperFlowState(id)).not.toHaveProperty('running')
    again.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a session that was over, launched again on its conversation: the same one push carries running and resumed', async () => {
    const id = 'run-resumed'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    holder.vanish()
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    noteRestoredRemoteTabs([{ id }])
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper', resume: SAVED }, 100, 30)!
    await until('the attach', () => fresh.attached !== null)
    await until('the push', () => runningOf(id).length > 0)
    expect(runningOf(id)).toEqual([expect.objectContaining({ running: true, resumed: true })])
    expect(resumedOf(id)).toHaveLength(1)
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a tab that was not restored says nothing of it: no run reads it', async () => {
    const id = 'run-new'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(holder)
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the attach', () => holder.attached !== null)
    await new Promise((r) => setTimeout(r, 100))
    expect(runningOf(id)).toEqual([])
    pty.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })
})
