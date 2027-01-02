/**
 * A Restart of a helper tab whose Connection is SSH keeps its conversation
 * (2.1.3-beta.25 plan phase 6).
 *
 * Such a tab's holder has the away clock: a Restart ends it (term.end) and
 * starts a new holder. Its CLI used to launch with no --continue, so the
 * Restart started a new conversation, where a usual SSH tab's Restart (and
 * an SSH Persistent tab's, which re-attaches) keeps it. Now, as on the usual
 * path once its Claude ran, the Restart of a tab whose session this run
 * showed launches with --continue:
 *
 * - a Restart after the tab showed its session: --continue;
 * - a Restart after its CLI ended by itself (its holder over): --continue;
 * - a Restart after a first start that failed: no --continue (no
 *   conversation of its own to come back to);
 * - a close, then the same tab id started again: no --continue (a close
 *   forgets the tab, as it forgets a kept tab's).
 *
 * Mutant this must catch: a Restart of a tab with the away clock reading no
 * conversation to come back to (the first two tests).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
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
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A config whose Connection is SSH: the holder has the away clock. */
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
  })
}

/** The host for one holder with the away clock: a hold starts it (its record printed). */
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

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv

/** Starts tab `id` against a new holder and waits for its launch and attach. */
/** A conversation a restored tab was saved on, which the start keeps for its next launch (2.1.3-beta.42: a launch carries on by id, never by being the newest). */
const SAVED = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: '/home/dev/work' }
async function started(id: string, extra: Record<string, unknown> = {}): Promise<{ holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-ssh-restart-'))
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Restart of a helper tab whose Connection is SSH', () => {
  it('after the tab showed its session: the new launch carries on its own conversation, by id', async () => {
    const id = 'ssh-restart-shown'
    forgetRemoteHelperTab(id)
    const first = await started(id, { resume: SAVED })
    expect(argv(first.holder)).not.toContain('--resume')
    // The Restart: the renderer's kill (the PTY manager's), then the kill door's forget.
    first.pty.kill()
    forgetRemoteHelperTab(id, true)
    await until('the first holder ended', () => first.holder.ended)
    const second = await started(id)
    expect(argv(second.holder)).toContain(SAVED.uuid)
    expect(argv(second.holder)).not.toContain('--continue')
    second.pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('after its CLI ended by itself (its holder over): the new launch carries on its own conversation, by id', async () => {
    const id = 'ssh-restart-exited'
    forgetRemoteHelperTab(id)
    const first = await started(id, { resume: SAVED })
    let over = false
    first.pty.onExit(() => { over = true })
    // The CLI ends (/exit typed in the tab): its holder reports the exit and ends.
    first.holder.exitChild(0)
    await until('the tab is over', () => over)
    // The Restart: its terminal is over already, so no kill reaches it.
    forgetRemoteHelperTab(id, true)
    const second = await started(id)
    expect(argv(second.holder)).toContain(SAVED.uuid)
    expect(argv(second.holder)).not.toContain('--continue')
    second.pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('after a first start that failed: a new conversation (no --resume, no --continue), the saved one too', async () => {
    const id = 'ssh-restart-failed'
    forgetRemoteHelperTab(id)
    // The first start: the host cannot be reached.
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, resume: SAVED }, 100, 30)!
    let out = ''
    pty.onData((d) => { out += d })
    await until('the note', () => out.includes('could not start through the session helper'))
    pty.kill()
    forgetRemoteHelperTab(id, true)
    const second = await started(id)
    expect(argv(second.holder)).not.toContain('--continue')
    expect(argv(second.holder)).not.toContain('--resume')
    second.pty.kill()
    forgetRemoteHelperTab(id)
  })

  it('a close, then the same tab started again: a new conversation (no --resume, no --continue)', async () => {
    const id = 'ssh-restart-closed'
    forgetRemoteHelperTab(id)
    const first = await started(id, { resume: SAVED })
    first.pty.kill()
    forgetRemoteHelperTab(id)
    await until('the first holder ended', () => first.holder.ended)
    const second = await started(id)
    expect(argv(second.holder)).not.toContain('--continue')
    expect(argv(second.holder)).not.toContain('--resume')
    second.pty.kill()
    forgetRemoteHelperTab(id)
  })
})
