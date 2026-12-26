/**
 * A config's New conversation each time, on another machine. The window sends
 * the saved conversation along with `freshConversation: 'when-started'` and
 * forgets nothing; main leaves it out of the launch and lets go of it only when
 * the machine has really started a new session. A session the machine kept is
 * attached to and keeps its conversation; a machine that is not reached lets go
 * of nothing; an event that names the new conversation is kept, whenever it
 * comes.
 *
 * Against remoteHelperPty with a fake ssh and a fake holder, as
 * conversation-resumed.test.ts, for both assistants.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { endRemoteTab, forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty, remoteTabConversation, setRemoteHelperDeps, type RemoteSpawnOptions } from '../../../src/main/remote-helper'
import type { RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
const KEPT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }

const base = {
  displayName: 'An assistant', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
}

const HARNESSES = [
  { name: 'Claude Code', id: DEFAULT_PROVIDER_ID, remote: claudeRemoteLaunch, saved: '0f8fad5b-d9cb-469f-a165-70867728950e', next: '7c9e6679-7425-40de-944b-e07fc1f90ae7', options: {} },
  { name: 'Codex', id: 'codex', remote: codexRemoteLaunch, saved: '019dd000-0001-7000-8000-0000000000c1', next: '019dd000-0002-7000-8000-0000000000c2', options: { codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' } } },
] as const

let store = ''
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-newconv-'))
  for (const h of HARNESSES) registerProvider({ ...base, id: h.id, remoteLaunch: h.remote } as unknown as SessionProvider)
  // No holder answers until machineOf: a machine that is not reached.
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    // So the hook events a holder sends reach the tab.
    signals: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} },
  })
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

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
const settle = () => new Promise((r) => setTimeout(r, 150))
const argvOf = (h: FakeHolder): string => JSON.stringify((h.launch as { argv?: unknown } | null)?.argv ?? [])

for (const h of HARNESSES) {
  describe(`${h.name}: a start with New conversation each time on another machine`, () => {
    const savedTarget = { uuid: h.saved, cwd: '/home/dev/work' }
    /** As the window sends it for a tab that comes back: the saved conversation, and nothing forgotten. */
    const whenStarted = (): RemoteSpawnOptions => ({ ssh: { ...KEPT, reconnect: true }, remoteVia: 'helper', provider: h.id, ...h.options, resume: savedTarget, freshConversation: 'when-started' } as unknown as RemoteSpawnOptions)
    const done = async (id: string, pty: { kill(): void }) => {
      pty.kill()
      await endRemoteTab(id)
      forgetRemoteHelperTab(id)
    }

    it('is attached to the session its machine kept, and the conversation stays the tab\'s', async () => {
      const id = `new-kept-${h.id}`
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper', provider: h.id, ...h.options } as RemoteSpawnOptions, 100, 30)!
      await until('the first attach', () => holder.attached !== null)
      first.kill()
      await until('let go', () => holder.attached === null)
      forgetRemoteHelperTab(id)
      noteRestoredRemoteTabs([{ id }])
      const pty = remoteHelperPty(win, id, whenStarted(), 100, 30) as RemoteHelperPty
      await until('the attach to the kept session', () => holder.attached !== null)
      await settle()
      expect(pty.attachedToKept).toBe(true)
      expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
      expect(remoteTabConversation(id)).toBe(h.saved)
      await done(id, pty)
    })

    it('a real start resumes nothing, and the old conversation is gone from the tab', async () => {
      const id = `new-real-${h.id}`
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      const pty = remoteHelperPty(win, id, whenStarted(), 100, 30)!
      await until('the attach', () => holder.attached !== null)
      await settle()
      expect(argvOf(holder)).not.toContain(h.saved)
      expect(remoteTabConversation(id)).toBeUndefined()
      await done(id, pty)
    })

    it('without the switch the same start carries the conversation on', async () => {
      const id = `new-off-${h.id}`
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      const off = { ...whenStarted() } as Record<string, unknown>
      delete off.freshConversation
      const pty = remoteHelperPty(win, id, off as unknown as RemoteSpawnOptions, 100, 30)!
      await until('the attach', () => holder.attached !== null)
      await settle()
      expect(argvOf(holder)).toContain(h.saved)
      expect(remoteTabConversation(id)).toBe(h.saved)
      await done(id, pty)
    })

    it('a machine that is not reached lets go of nothing', async () => {
      const id = `new-unreached-${h.id}`
      const pty = remoteHelperPty(win, id, whenStarted(), 100, 30)!
      await settle()
      expect(remoteTabConversation(id)).toBe(h.saved)
      await done(id, pty)
    })

    /** A Restart in the same run: the window sends no saved conversation along, and main holds the tab's. */
    const inRun = (): RemoteSpawnOptions => ({ ssh: { ...KEPT, reconnect: true }, remoteVia: 'helper', provider: h.id, ...h.options, freshConversation: 'when-started' } as unknown as RemoteSpawnOptions)
    /** A tab that ran on the saved conversation this run, its session then ended by a Restart. */
    const endedByRestart = async (id: string): Promise<void> => {
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper', provider: h.id, ...h.options, resume: savedTarget } as unknown as RemoteSpawnOptions, 100, 30)!
      await until('the first attach', () => holder.attached !== null)
      await settle()
      expect(remoteTabConversation(id)).toBe(h.saved)
      first.kill()
      await endRemoteTab(id)
    }

    it('a Restart in this run on a machine that is not reached lets go of nothing', async () => {
      const id = `new-run-unreached-${h.id}`
      await endedByRestart(id)
      ssh.host = { answer: () => ({ code: 255, stderr: 'Connection refused' }) } as never
      const pty = remoteHelperPty(win, id, inRun(), 100, 30)!
      await settle()
      expect(remoteTabConversation(id)).toBe(h.saved)
      await done(id, pty)
    })

    it('a Restart in this run that starts: nothing of the old conversation on its line, the newest is not continued, and it is let go of', async () => {
      const id = `new-run-real-${h.id}`
      await endedByRestart(id)
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      const pty = remoteHelperPty(win, id, inRun(), 100, 30)!
      await until('the attach', () => holder.attached !== null)
      await settle()
      expect(argvOf(holder)).not.toContain(h.saved)
      expect(argvOf(holder)).not.toMatch(/--continue|--last/)
      expect(remoteTabConversation(id)).toBeUndefined()
      await done(id, pty)
    })

    it('an event that names the new conversation before the start\'s first word is kept', async () => {
      const id = `new-event-${h.id}`
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      machineOf(holder)
      // Waits at the holder until the tab attaches, and comes with the attach's answer.
      holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: h.next, cwd: '/home/dev/work' })
      const pty = remoteHelperPty(win, id, whenStarted(), 100, 30)!
      await until('the attach', () => holder.attached !== null)
      await settle()
      expect(remoteTabConversation(id)).toBe(h.next)
      await done(id, pty)
    })
  })
}
