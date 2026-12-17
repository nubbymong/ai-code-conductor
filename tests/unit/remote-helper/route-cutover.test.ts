/**
 * The remote cutover (2.1.3-beta.38, lane CUT38): no tab has the old path
 * to choose. Red on the base, green from the cutover (2.1.3-beta.40, lane LEG39,
 * PR 6: the old path is deleted, so the door can only answer with a tab):
 *
 * - no fallback: a Claude Code tab whose machine is not added, not checked,
 *   or whose helper update failed lately starts nothing, makes no exec, and
 *   its start is a note;
 * - all the same: a tab whose saved sudo password its command does not call
 *   by name (a Linux and a Windows machine) and an SSH Persistent tab on a
 *   machine whose logind gave the Check no answer go through the helper;
 * - no switch: a start with the remote sessions switch saved false, saved
 *   true, absent, or settings that do not read gives the same route (a
 *   ready machine: through the helper; a command that opens a shell the
 *   table does not take, and a saved password the app cannot sign in with:
 *   nothing; a machine not added: nothing).
 * - its fix round: a run with no remote machines starts no SSH tab, and a
 *   sign-in tab that starts nothing says the one map's state and action.
 *
 * Driven through the real remoteHelperPty with stand-in deps, and the real
 * routeSshTab.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperFlowState, remoteHelperPty, setRemoteHelperDeps, setRemoteMachinesUnavailable } from '../../../src/main/remote-helper'
import { resetHelperUpdates, updateHelperOnce } from '../../../src/main/remote-helper/helper-update'
import { ROUTE_WHY, routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import { routeNoteOf, routeStateLine } from '../../../src/shared/remote-machines'
import { ptyUsualPathNoteChannel } from '../../../src/shared/ipc-channels'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'

const SHA = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows',
}
const PLAIN: SSHOptions = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT: SSHOptions = { ...PLAIN, detachable: undefined }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let sends: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, d: unknown) => { sends.push([ch, d]) } }, isDestroyed: () => false } as never

function plugIn(machine: RemoteMachineRecord | undefined, settings: () => Record<string, unknown> | null = () => ({})): FakeSsh {
  const runner = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings,
    machines: { findByTarget: () => machine, get: () => machine, installId: () => 'f'.repeat(32), updateHelper: async () => ({ ok: false, code: 'self-test-failed' }), sweepEarlier: async () => ({ swept: false, kept: 0 }) } as unknown as RemoteMachines,
    runner,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    registry: () => [],
  })
  return runner
}

beforeEach(() => {
  sends = []
  resetHelperUpdates()
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  resetHelperUpdates()
})

describe('no fallback: a Claude Code tab whose machine is not ready starts nothing and makes no exec', () => {
  const cases: Array<[string, RemoteMachineRecord | undefined]> = [
    ['its machine is not added', undefined],
    ['its machine is not checked', { ...MACHINE, check: { at: 1, ok: false, detail: 'its self-test failed' } }],
  ]
  for (const [name, machine] of cases) {
    it(`${name}: a note, and no exec`, () => {
      const id = `cut-${name.length}`
      forgetRemoteHelperTab(id)
      const runner = plugIn(machine)
      const pty = remoteHelperPty(win, id, { ssh: PLAIN }, 100, 30)
      expect(remoteHelperFlowState(id)).toMatchObject({ nothing: true })
      expect(runner.calls).toHaveLength(0)
      pty?.kill()
      forgetRemoteHelperTab(id)
    })
  }

  it('its machine\'s helper update failed lately: a note, and no exec', async () => {
    const id = 'cut-update-failed'
    forgetRemoteHelperTab(id)
    const machine = { ...MACHINE, helper: { ...MACHINE.helper, sha256: OTHER } }
    const runner = plugIn(machine)
    // An update there failed a moment ago (helper-update.ts updateFailedLately).
    await updateHelperOnce({ machines: { updateHelper: async () => ({ ok: false, code: 'self-test-failed' }), sweepEarlier: async () => ({ swept: false, kept: 0 }), get: () => machine } as never, bundledSha256: () => SHA, log: () => {} }, machine.did)
    const pty = remoteHelperPty(win, id, { ssh: PLAIN }, 100, 30)
    expect(remoteHelperFlowState(id)).toMatchObject({ nothing: true })
    expect(runner.calls).toHaveLength(0)
    pty?.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('all the same: what once kept the old path goes through the session helper', () => {
  const route = (o: Partial<RouteInput>) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, ...o })

  it('a saved sudo password its post-connect command does not call by that name, on a Linux and a Windows machine', () => {
    expect(route({ ssh: { ...PLAIN, postCommand: './start.sh', sudoPassword: 'pw' } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'away' })
    expect(route({ ssh: { ...PLAIN, postCommand: 'cd C:\\work', sudoPassword: 'pw' }, machine: WINDOWS })).toEqual({ via: 'helper', machine: WINDOWS, kind: 'away' })
  })

  it('an SSH Persistent tab on a machine whose logind gave the Check no answer: not kept, on the one-shot hold', () => {
    const unread = { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } }
    expect(route({ ssh: PERSISTENT, machine: unread, standing: { marked: false, configUnderTmux: false } })).toEqual({ via: 'helper', machine: unread, kind: 'away', noReattach: true })
  })
})

describe('no switch: the remote sessions switch an earlier build saved changes no route', () => {
  const SAVED: Array<[string, () => Record<string, unknown> | null]> = [
    ['saved false', () => ({ remoteSessionsThroughHelper: false })],
    ['saved true', () => ({ remoteSessionsThroughHelper: true })],
    ['absent', () => ({})],
    ['settings that do not read', () => { throw new Error('settings.json could not be read') }],
  ]
  /** What one start of `ssh` on `machine` does: nothing, or the helper. */
  function outcome(id: string, ssh: SSHOptions, machine: RemoteMachineRecord | undefined, settings: () => Record<string, unknown> | null): string {
    forgetRemoteHelperTab(id)
    plugIn(machine, settings)
    const pty = remoteHelperPty(win, id, { ssh }, 100, 30)
    const flow = remoteHelperFlowState(id)
    const out = flow?.nothing ? 'nothing' : 'helper'
    pty?.kill()
    forgetRemoteHelperTab(id)
    return out
  }
  const shapes: Array<[string, SSHOptions, RemoteMachineRecord | undefined, string]> = [
    ['a ready machine', PLAIN, MACHINE, 'helper'],
    // A saved password the app cannot sign in with starts nothing (2.1.3-beta.39, lane LEG39, PR 5).
    ['a config with a saved password the app cannot sign in with', { ...PLAIN, password: 'pw' }, MACHINE, 'nothing'],
    // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell the table does not take starts nothing; one the table takes goes through the helper.
    ['a config whose command opens a shell the table does not take', { ...PLAIN, postCommand: 'su -' }, MACHINE, 'nothing'],
    ['a config whose command opens a shell of the table', { ...PLAIN, postCommand: 'nix develop' }, MACHINE, 'helper'],
    ['a machine not added', PLAIN, undefined, 'nothing'],
  ]
  for (const [name, ssh, machine, want] of shapes) {
    it(`${name}: the same route whatever was saved`, () => {
      const got = SAVED.map(([saved, settings]) => [saved, outcome(`cut-sw-${name.length}`, ssh, machine, settings)])
      expect(got).toEqual(SAVED.map(([saved]) => [saved, want]))
    })
  }
})

/** What tab `id` was sent: its terminal's text, and its route notes (its toast's). */
const shownOf = (id: string): string => sends.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
const notesOf = (id: string): string[] => sends.filter(([ch]) => ch === ptyUsualPathNoteChannel(id)).map(([, d]) => String(d))
async function until(ok: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}

// The cutover's fix round (review MINOR 3): with no deps, a Claude Code SSH
// tab got a null answer, with no state and no note. A run whose remote
// machines have no records file (ipc/remote-machines-handlers.ts, which marks
// it) starts nothing and says so; so does a run whose remote machines'
// handlers never registered (the app never is one: they register at start-up,
// before the window can ask for a spawn). 2.1.3-beta.40 (lane LEG39, PR 6):
// the old path's null is gone, so that run says it too.
describe('a run with no remote machines: nothing starts', () => {
  afterEach(() => setRemoteMachinesUnavailable(null))

  it('a Claude Code tab, a Terminal only tab and a sign-in tab start nothing and say Launch not made, with Check; no exec', async () => {
    setRemoteHelperDeps(null)
    setRemoteMachinesUnavailable('this run of the app has no folder to keep the list of other machines in')
    const why = `${ROUTE_WHY.launch}: this run of the app has no folder to keep the list of other machines in`
    const starts: Array<[string, Record<string, unknown>]> = [
      ['cut-none-cli', { ssh: PLAIN }],
      ['cut-none-plain', { ssh: PLAIN, shellOnly: true }],
      ['cut-none-sign-in', { ssh: PLAIN, profileId: 'profile-personal', remoteAccountSignIn: true }],
    ]
    for (const [id, options] of starts) {
      forgetRemoteHelperTab(id)
      const pty = remoteHelperPty(win, id, options as never, 100, 30)
      expect(remoteHelperFlowState(id), id).toMatchObject({ nothing: true })
      await until(() => shownOf(id) !== '')
      expect(shownOf(id), id).toContain(`[${routeStateLine('launch')}]`)
      expect(notesOf(id), id).toEqual([routeNoteOf('launch', why)])
      forgetRemoteHelperTab(id)
    }
  })

  it('with no such mark (the handlers never registered), the tab starts nothing too: its terminal says it cannot start, with no route note', async () => {
    setRemoteHelperDeps(null)
    forgetRemoteHelperTab('cut-none-unwired')
    const pty = remoteHelperPty(win, 'cut-none-unwired', { ssh: PLAIN }, 100, 30)
    expect(remoteHelperFlowState('cut-none-unwired')).toMatchObject({ nothing: true })
    await until(() => shownOf('cut-none-unwired') !== '')
    expect(shownOf('cut-none-unwired')).toContain('This tab cannot start')
    expect(notesOf('cut-none-unwired')).toEqual([])
    pty.kill()
    forgetRemoteHelperTab('cut-none-unwired')
  })
})

// The cutover's fix round (review NIT 7): a sign-in tab that starts nothing
// for a reason the one map has a true state for says that state and its
// action, in its terminal and its toast, as every other tab that started
// nothing does; never a sentence built from the reason's words.
describe('a sign-in tab says the state from the one map', () => {
  it('its machine not added: Needs helper, with Install; its machine not checked: Not checked, with Check; no exec', async () => {
    const cases: Array<[string, RemoteMachineRecord | undefined, 'notAdded' | 'notChecked']> = [
      ['cut-sign-in-added', undefined, 'notAdded'],
      ['cut-sign-in-checked', { ...MACHINE, check: { at: 1, ok: false, detail: 'its self-test failed' } }, 'notChecked'],
    ]
    for (const [id, machine, reason] of cases) {
      forgetRemoteHelperTab(id)
      const runner = plugIn(machine)
      const pty = remoteHelperPty(win, id, { ssh: PLAIN, profileId: 'profile-personal', remoteAccountSignIn: true } as never, 100, 30)
      expect(pty, id).not.toBeNull()
      await until(() => shownOf(id) !== '')
      expect(shownOf(id), id).toContain(`[${routeStateLine(reason)}]`)
      expect(shownOf(id), id).not.toContain('did not start')
      expect(notesOf(id), id).toEqual([routeNoteOf(reason, ROUTE_WHY[reason])])
      expect(runner.calls, id).toHaveLength(0)
      forgetRemoteHelperTab(id)
    }
  })
})
