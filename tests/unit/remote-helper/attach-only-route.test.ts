/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): the spawn flag `attachOnly` in main's route (remote-helper/index.ts startThroughHelper).
 *
 * The flag is taken ONLY on the route of a tab its machine keeps (the tab's kept mark, a holder that runs until it is ended, on the
 * machine itself, not a partner terminal); on any other route the start makes nothing and says why, whatever the window sent: a container
 * tab and its step, a Terminal only tab, a partner terminal, a tab with no kept mark (a tab under tmux is one), a sign-in tab. What the tab
 * says is its route's own: a tab with no kept mark says its state (Launch not made), a tab with one says the kept tab's note and its step.
 * The door's own schema refuses most of these before main (tests/unit/main/spawn-attach-only.test.ts); main does not rely on it, because
 * the door hands main the raw options. A value that is not exactly `true` is no flag: the start is the user's own.
 *
 * Against remoteHelperPty with a fake ssh: a refused start sends NO exec at all (nothing was asked of any machine).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, platform: vi.fn(() => 'win32') }
})

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { setRemoteHelperDeps, forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'

const fakeProvider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: claudeRemoteLaunch,
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'ops', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  containers: [{ name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 1 }],
}
const KEPT_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'ops', remotePath: '~', detachable: true }

let logs: string[] = []
let ssh: FakeSsh
let sent: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
const recordingSignals: RemoteSignalDeps = {
  toolsServed: () => true, status: () => {}, event: () => {}, serve: () => false, ended: () => {},
}

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals: recordingSignals,
  })
}

beforeEach(() => { logs = []; sent = []; registerProvider(fakeProvider); plugIn() })
afterEach(() => { setRemoteHelperDeps(null) })

const shown = (id: string): string => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
const flow = (id: string): unknown[] => sent.filter(([ch]) => ch === `ssh:flowState:${id}`).map(([, d]) => d)

/** Starts a tab with the flag as the door hands it over, and answers what the start sent: nothing at all, or a driver that only attaches. */
function start(id: string, options: Record<string, unknown>) {
  forgetRemoteHelperTab(id)
  const pty = remoteHelperPty(win, id, { ssh: KEPT_TAB, remoteVia: 'helper', ...options } as never, 100, 30)
  return pty
}

async function settle(): Promise<void> { await new Promise((r) => setTimeout(r, 30)) }

describe('main takes the spawn flag only on the route of a tab its machine keeps', () => {
  it('a kept tab with the flag starts through the helper, and its driver only attaches: it asks for its machine\'s list and never holds', async () => {
    const pty = start('aor-kept', { attachOnly: true })
    expect(pty).toBeInstanceOf(RemoteHelperPty)
    expect((pty as unknown as { driver: { attachOnly: boolean } }).driver.attachOnly).toBe(true)
    await settle()
    expect(ssh.scripts()).not.toContain('hold')
    pty.kill()
    forgetRemoteHelperTab('aor-kept')
  })

  it('the same tab without the flag is the user\'s own start: its driver is not attach-only', async () => {
    const pty = start('aor-own', {})
    expect(pty).toBeInstanceOf(RemoteHelperPty)
    expect((pty as unknown as { driver: { attachOnly: boolean } }).driver.attachOnly).toBe(false)
    pty.kill()
    forgetRemoteHelperTab('aor-own')
  })

  it('a value that is not exactly true is no flag, however it was sent', async () => {
    for (const [i, v] of ([false, 'true', 1, null, {}] as unknown[]).entries()) {
      const id = `aor-odd-${i}`
      const pty = start(id, { attachOnly: v })
      expect(pty, JSON.stringify(v)).toBeInstanceOf(RemoteHelperPty)
      expect((pty as unknown as { driver: { attachOnly: boolean } }).driver.attachOnly).toBe(false)
      pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  const refused: Array<[string, Record<string, unknown>, () => void, string?]> = [
    ['a container tab (its session is in the container, and a step of its own may run first)', { ssh: { ...KEPT_TAB, containerRef: 'maps-dev' } }, () => {}],
    ['a Terminal only tab', { shellOnly: true }, () => {}],
    ['a tab with no kept mark (the door requires it; main does too)', { remoteVia: undefined }, () => {}],
    ['a restored tab with no kept mark, which the route would attach to under tmux', { remoteVia: undefined }, () => noteRestoredRemoteTabs([{ id: 'aor-refused-3' }])],
    ['a sign-in tab', { remoteAccountSignIn: true, profileId: 'profile-x' }, () => {}],
    // A partner terminal waits on no owner (the driver refuses to be built attach-only for one): the route's own gate says so first, as for any other route.
    ['a partner terminal that carries the kept mark', {}, () => {}, '-partner'],
  ]
  for (const [i, [what, over, prep, idSuffix]] of refused.entries()) {
    it(`${what} starts nothing and says why: no exec, a note on the tab`, async () => {
      const id = `aor-refused-${i}${idSuffix ?? ''}`
      prep()
      const pty = start(id, { attachOnly: true, ...over })
      await settle()
      expect(pty).not.toBeInstanceOf(RemoteHelperPty)
      expect(ssh.calls, 'nothing is asked of any machine').toEqual([])
      expect(flow(id)).toContainEqual({ state: 'through-helper', nothing: true })
      expect(shown(id).length).toBeGreaterThan(0)
      // It says why, on the tab (the note and its toast's title) or in the log: the refusal is the flag's, not another reason's.
      const said = [...logs, shown(id), ...sent.filter(([ch]) => ch === `pty:usualPathNote:${id}`).map(([, d]) => JSON.stringify(d))].join('\n')
      expect(said).toContain('only attaches to a session its machine keeps')
      pty.kill()
      forgetRemoteHelperTab(id)
    })
  }
})
