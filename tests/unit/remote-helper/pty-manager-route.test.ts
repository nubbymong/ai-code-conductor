/**
 * Remote step 1's one entry in the PTY manager (plan 2.1.3-beta.17, section
 * A2): the real spawnPty SSH branch, with node-pty's spawn
 * captured (it throws once it has the argv, as ssh-spawn-callsite.test.ts
 * does). Every SSH tab whose route is on the NOT-YET list (from 2.1.3-beta.39,
 * lane LEG39, PR 5, that list is empty: a container, a post-connect command on a
 * login shell outside the sh family, a command that opens a shell and a password
 * sign-in the app cannot run have all left it, so the tests that need the old path
 * take it for one start, old-path-seam.ts, until the deletion lane) reaches node-pty with exactly
 * the file, argv and options it gets with no remote helper at all, and one
 * log line says why; a tab that goes through the helper starts no node-pty
 * and asks its machine for a holder; any other tab starts nothing
 * (2.1.3-beta.38, the remote cutover: no switch, and no usual path for a
 * machine not added or not checked, or records that do not read, which
 * are not written over). A tab through
 * the helper tells its SSH flow overlay at once, keeps no SSH flow after a
 * start that failed, and what it is sent reaches the PTY integrity count. The
 * launch carries the app's light or dark scheme. pty-manager.ts stays at or
 * under its cap (PTY_MANAGER_LINE_CAP, read from pr-numbers.mjs).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, platform: vi.fn(() => 'win32') }
})

let captured: { file: string; args: string[]; opts: Record<string, unknown> } | null = null
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[], opts: Record<string, unknown>) => {
    captured = { file, args, opts }
    throw new Error('__spawn_captured__')
  },
}))
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return {
    ...real,
    findOnWindowsPath: (...a: Parameters<typeof real.findOnWindowsPath>) => (a[0][0] === 'ssh.exe' ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' : real.findOnWindowsPath(...a)),
  }
})

import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { spawnPty, killPty, writePty, getSshFlow } from '../../../src/main/pty-manager'
import { submitPrompt } from '../../../src/main/session-input'
import { registerProvider } from '../../../src/main/providers'
import { setRemoteHelperDeps, isRemoteHelperTab, forgetRemoteHelperTab, updateRemoteProgram, noteRestoredRemoteTabs, remoteHelperPty, remoteTabsOn, remoteTerminalEnv, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { MACHINE_STEP_WRAPPER, remoteHelperCommands, remoteSessionId, stepPtyId } from '../../../src/main/remote-helper/session'
import { result } from './fake-ssh'
import { SSH_THROUGH_HELPER } from '../../../src/shared/remote-machines'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { CONTAINER_REF_WHY, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_WRAPPER } from '../../../src/main/remote-helper/session'
import { RemoteMachines, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { HelperUpdateWait, resetHelperUpdates } from '../../../src/main/remote-helper/helper-update'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { restoreUsualPaths, takeTheUsualPath } from './old-path-seam'
import { FakeSsh } from './fake-ssh'
import { hostHelperRow } from '../../../src/main/remote-helper/manifest'
import { containerDidOf } from '../../../src/main/remote-helper/container'
import { partnerSshOf } from '../../../src/shared/multi-spawn-rule'
import { AskpassBroker, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import { USER_SSH_REFUSED, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
// Plain ESM with main() behind an argv[1] check: importing it runs nothing.
import { PTY_MANAGER_LINE_CAP, countLines } from '../../../scripts/ci/pr-numbers.mjs'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { setClaudeMarkerSender, resolveClaudeMarkerAnswer } from '../../../src/main/canvas/claude-marker-typing'
import { recordOutputReaders, entriesOf, type OutputReaders } from '../../helpers/session-output-readers'

// runScreen: since 2.1.3-beta.18 section 4 a prompt button types a Claude
// Code tab through the Claude Code package's own run screen.
const fakeProvider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, getSshSettingsPath: () => '', getSshMcpConfigPath: () => '', configureRemoteSettings: () => '',
  // The Claude package's own remote launch (2.1.3-beta.18 section 2).
  remoteLaunch: claudeRemoteLaunch,
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider
const win = { webContents: { send() {} }, isDestroyed: () => false } as never

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'ops', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }

let logs: string[] = []
let ssh: FakeSsh
/** Each call the app's side of a helper tab got (2.1.3-beta.18 section 3.2):
 *  none on the usual path, whatever the tab. */
let signalCalls: string[] = []
const recordingSignals: RemoteSignalDeps = {
  toolsServed: () => { signalCalls.push('toolsServed'); return true },
  status: (id) => { signalCalls.push(`status ${id}`) },
  event: (id) => { signalCalls.push(`event ${id}`) },
  serve: (id) => { signalCalls.push(`serve ${id}`); return false },
  ended: (id) => { signalCalls.push(`ended ${id}`) },
}
/** What a test hands in place of the usual deps. */
interface DepsOver {
  settings?: () => Record<string, unknown> | null
  findByTarget?: () => RemoteMachineRecord | undefined
  bundledSha256?: () => string | null
  systemPrefersDark?: () => boolean
  /** The machine list itself, in place of the stub built from findByTarget. */
  machines?: RemoteMachines
}
// Its first argument is the remote sessions switch's old place: nothing reads it since 2.1.3-beta.38 (no switch).
function plugIn(_switchOn: boolean, machine: RemoteMachineRecord | null = MACHINE, over: DepsOver = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: over.settings ?? (() => ({})),
    machines: over.machines ?? ({ findByTarget: over.findByTarget ?? (() => machine ?? undefined), installId: () => 'f'.repeat(32) } as unknown as RemoteMachines),
    runner: ssh,
    bundledSha256: over.bundledSha256 ?? (() => SHA),
    systemPrefersDark: over.systemPrefersDark ?? (() => true),
    log: (m) => logs.push(m),
    signals: recordingSignals,
  })
}

/** What node-pty got for this spawn: its file, argv and options. */
function spawnSsh(id: string, ssh: SSHOptions, extra: Record<string, unknown> = {}) {
  captured = null
  try {
    spawnPty(win, id, { ssh, cols: 100, rows: 30, ...extra })
  } catch (err) {
    if ((err as Error).message !== '__spawn_captured__') throw err
  }
  return captured
}

beforeEach(() => {
  logs = []
  signalCalls = []
  registerProvider(fakeProvider)
})

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
/** Main's readers of a tab's output (the integrity count, the Watchdog's
 *  feed), recorded for one test. Every tab's output reaches them through the
 *  one output pipeline (session-output.ts; beta.33 lane S1), a tab through the
 *  session helper's as every other tab's. */
let readers: OutputReaders | null = null
function reading(): OutputReaders {
  readers = recordOutputReaders()
  return readers
}
afterEach(() => { setRemoteHelperDeps(null); readers?.restore(); readers = null })

describe('pty-manager SSH branch: the usual path is unchanged for every tab that does not go through the session helper', () => {
  // The app's side of a helper tab is plugged in for every case (2.1.3-beta.18
  // section 3.2) and nothing of it is asked: no status line, hook event, tool
  // stream, tools question or end of its hook state for a tab on the usual path.
  afterEach(() => { expect(signalCalls).toEqual([]) })

  const cases: Array<[string, SSHOptions, boolean, RemoteMachineRecord | null, string]> = [
    // SSH Persistent on a machine whose logind ends the user's
    // processes at logout goes through the helper, not kept (no-reattach-anchor.test.ts).
    // 2.1.3-beta.39 (containers under machines): a container goes through the helper placed in it (below). (2.1.3-beta.39, lane LEG39, PR 4: a post-connect command that opens a shell the table does not take starts nothing: nothingCases below.)
    // 2.1.3-beta.26 (ADR-030 D8): a post-connect command goes
    // through the helper (below), and so does one with a sudo
    // password saved for it too; from 2.1.3-beta.39 (lane LEG39, PR 2) on a login shell outside the sh family too (route-login-shells.test.ts).
  ]

  // 2.1.3-beta.38 (the remote cutover): each reached node-pty as with no
  // remote helper until then (the usual path, saying why); now nothing
  // starts, node-pty is not called, nothing is asked of the machine, and the
  // tab says why. A saved sudo password whose command calls no sudo by that
  // name (sudoNotByName) goes through the helper all the same now (route
  // tests), so its row here is gone.
  const nothingCases: Array<[string, SSHOptions, RemoteMachineRecord | null, string]> = [
    ['SSH Persistent (no detachable value) on a machine whose logind was not read', { ...SSH_TAB, detachable: undefined }, MACHINE, ROUTE_WHY.cleanUpUnknown],
    ['SSH Persistent (detachable true) on a machine whose logind was not read', { ...SSH_TAB, detachable: true }, MACHINE, ROUTE_WHY.cleanUpUnknown],
    ['Runtime settings the app does not compose', { ...SSH_TAB, runtime: { type: 'container', container: 'bad name' } }, MACHINE, ROUTE_WHY.containerUnread],
    // 2.1.3-beta.39 (containers under machines): a config that names a container under its machine never
    // runs on the host on the usual path: nothing starts, where the helper does not enter it yet.
    ['a config that names a container its machine keeps no entry for', { ...SSH_TAB, containerRef: 'maps-dev' }, MACHINE, ROUTE_WHY.containerNotFound],
    // 2.1.3-beta.39 (lane LEG39, PR 5): the password shape started on the usual path until now, so this one said its container's words; it starts nothing and says its own.
    ['a config that names a container its machine keeps, with a saved password the app cannot sign in with', { ...SSH_TAB, containerRef: 'maps-dev', password: 'pw' }, { ...MACHINE, containers: [{ name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 1 }] }, `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`],
    // 2.1.3-beta.26: here the runner has no password sign-in (below: one that has). 2.1.3-beta.39 (lane LEG39, PR 5): it started on the usual path until now.
    ['a password sign-in, with no password sign-in plugged in', { ...SSH_TAB, password: 'pw' }, MACHINE, `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`],
    ['a config that names a container whose name does not read', { ...SSH_TAB, containerRef: 'bad name' }, MACHINE, ROUTE_WHY.containerUnread],
    ['a machine not added', SSH_TAB, null, ROUTE_WHY.notAdded],
    // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell the table does not take (another user, another machine) is refused: nothing starts, and the tab says Opens a shell.
    ['a post-connect command that opens a shell the table does not take', { ...SSH_TAB, postCommand: 'su -' }, MACHINE, ROUTE_WHY.postCommandOpens],
    ['a machine not checked', SSH_TAB, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } }, ROUTE_WHY.notChecked],
  ]
  for (const [name, tab, machine, why] of nothingCases) {
    it(`${name}: node-pty is not started, nothing is asked of the machine, and the log says why`, () => {
      forgetRemoteHelperTab('route-nothing')
      plugIn(true, machine)
      expect(spawnSsh('route-nothing', tab)).toBeNull()
      expect(ssh.calls).toHaveLength(0)
      expect(logs).toContain(`[remote-helper] route-nothing: nothing started, because ${why}`)
      forgetRemoteHelperTab('route-nothing')
    })
  }

  // 2.1.3-beta.32 (lane L15): a machine with another helper
  // is updated by the tab's start first. 2.1.3-beta.38 (the remote cutover):
  // once that update failed the tab took the usual path, with node-pty's call
  // as with no helper, until then; now its Restart is Retry (it waits for the
  // update again), and another tab started there soon after starts nothing
  // (Helper update failed, Retry).
  it('a machine with another helper: the tab waits for its update (no node-pty); once it failed, never node-pty: its Restart waits again, and another tab there starts nothing and says why', async () => {
    forgetRemoteHelperTab('route-other')
    forgetRemoteHelperTab('route-other-2')
    plugIn(true, { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } })
    expect(spawnSsh('route-other', SSH_TAB)).toBeNull()
    expect(logs.some((l) => l.includes('route-other: waits while the session helper on'))).toBe(true)
    // This stub machine list has no update: it ends as a failure.
    await new Promise((r) => setTimeout(r, 0))
    killPty('route-other')
    logs = []
    expect(spawnSsh('route-other', SSH_TAB)).toBeNull()
    expect(logs.some((l) => l.includes('route-other: waits while the session helper on'))).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(spawnSsh('route-other-2', SSH_TAB)).toBeNull()
    expect(logs).toContain(`[remote-helper] route-other-2: nothing started, because ${ROUTE_WHY.oldHelper}`)
    for (const id of ['route-other', 'route-other-2']) { killPty(id); forgetRemoteHelperTab(id) }
    // Its failure is remembered for a while (helper-update.ts); later tests start afresh.
    resetHelperUpdates()
  })

  for (const [name, tab, on, machine, why] of cases) {
    it(`${name}: node-pty gets the same file, argv and options as with no remote helper, and the log says why`, () => {
      // Each case is a new tab (2.1.3-beta.19: main remembers a tab's last path until it is closed).
      forgetRemoteHelperTab('route-plain')
      setRemoteHelperDeps(null)
      const before = spawnSsh('route-plain', tab)
      expect(before, 'the usual path reached node-pty').not.toBeNull()
      plugIn(on, machine)
      const after = spawnSsh('route-plain', tab)
      expect(after).toEqual(before)
      expect(ssh.calls).toHaveLength(0)
      expect(logs).toContain(`[remote-helper] route-plain: the usual SSH path, because ${why}`)
      expect(isRemoteHelperTab('route-plain')).toBe(false)
    })
  }

  // 2.1.3-beta.38 (the remote cutover): node-pty got the same file, argv
  // and options until then (the usual path); now nothing starts.
  it('a tab whose provider has no remote launch (2.1.3-beta.18 section 2): node-pty is not started, nothing is asked of the machine, and the log says why', () => {
    forgetRemoteHelperTab('route-no-launch')
    registerProvider({ ...fakeProvider, remoteLaunch: undefined } as SessionProvider)
    plugIn(true)
    expect(spawnSsh('route-no-launch', SSH_TAB)).toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] route-no-launch: nothing started, because its provider (Claude) has no launch through the session helper`)
    forgetRemoteHelperTab('route-no-launch')
  })

  // 2.1.3-beta.26: a Terminal only tab goes through the
  // helper (below) except where the helper cannot take it; then it is
  // exactly as before, and the log says why in a plain terminal's words.
  // A container and a saved sudo password go through too (below).
  // 2.1.3-beta.38 (the remote cutover): Runtime settings the app does not
  // compose start nothing now (above), and a saved sudo password goes
  // through the helper whatever calls it (route tests), so their rows here
  // are gone.
  // 2.1.3-beta.39 (lane LEG39, PR 2 and PR 5): the two shapes a Terminal only tab kept on the usual path (a post-connect command on a login shell
  // outside the sh family, and a password the app could not sign in with) are lifted, so no Terminal only tab takes the usual path for its own
  // shape now (a post-connect command that opens a shell does not apply to a Terminal only tab). The password row is below.

  // 2.1.3-beta.39 (lane LEG39, PR 5): a Terminal only tab that signs in with a password the app cannot run started on the usual path until now.
  it('a Terminal only tab that signs in with a password, with no password sign-in plugged in: nothing starts, and the log says why', () => {
    forgetRemoteHelperTab('route-shell-password')
    plugIn(true, MACHINE)
    expect(spawnSsh('route-shell-password', { ...SSH_TAB, password: 'pw' }, { shellOnly: true })).toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] route-shell-password: nothing started, because ${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`)
    expect(logs.some((l) => l.includes('route-shell-password: the usual SSH path'))).toBe(false)
  })

  // 2.1.3-beta.38 (the remote cutover): the usual path until then (node-pty as with no helper); now nothing starts.
  it('the switch on and records that cannot be read: nothing starts, the log says why, and the records are not written over', () => {
    forgetRemoteHelperTab('route-on-records')
    // The real machine list, on a records file whose read fails (a busy file).
    const write = vi.fn()
    const store = { read: () => { throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' }) }, write }
    const machines = new RemoteMachines({ runner: new FakeSsh({ answer: () => ({ code: 1 }) }), store, bundled: async () => ({ ok: false, why: 'none' }), inUse: () => 0, log: () => {} })
    plugIn(true, MACHINE, { machines })
    expect(spawnSsh('route-on-records', SSH_TAB)).toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(write).not.toHaveBeenCalled()
    expect(logs).toContain(`[remote-helper] route-on-records: nothing started, because the session helper's records could not be read (EBUSY: resource busy or locked, open)`)
    forgetRemoteHelperTab('route-on-records')
  })
})

// Lane L7 part 2f, narrowed in part 2g (item F): the usual SSH path takes the
// folders every gate takes (shared/remote-names.ts remoteFolderProblem), quoted
// into its setup line's cd (ssh-shim.ts, which its own check guards by throwing
// from a timer). A tab whose folder is outside them (one the spawn's door would
// refuse, reaching the route another way) never reaches that path: node-pty is
// not started, and the tab says why, naming the character, with the next step,
// for a shape that takes the usual path and before the session helper's deps
// are plugged in. (The shape these tests take it with is a saved password: old-path-seam.ts.)
// 2.1.3-beta.39 (lane LEG39, PR 4 and PR 5): nothing the route gives takes the usual path now, so
// these tests take it for one start with a saved password (old-path-seam.ts) until the deletion lane
// removes the path and them.
describe('a folder or a login name the usual SSH path cannot take (lane L7 parts 2f and 2g)', () => {
  beforeEach(() => takeTheUsualPath('password'))
  afterEach(() => restoreUsualPaths())
  /** A window that keeps what each tab was sent. */
  function recordingWin(): { win: never; sent: Array<[string, unknown]> } {
    const sent: Array<[string, unknown]> = []
    return { sent, win: { webContents: { send: (ch: string, data: unknown) => { sent.push([ch, data]) } }, isDestroyed: () => false } as never }
  }
  const takes = 'it takes letters, digits, spaces, an apostrophe and . _ - ~ / only'
  const STEP = 'Next: edit the tab\'s config and change its remote directory, then Restart.'
  const REFUSED: Array<[string, string]> = [
    ['~/a&b', `the remote directory cannot hold & (U+0026): ${takes}`],
    ['~/$HOME', `the remote directory cannot hold $ (U+0024): ${takes}`],
    ['C:/Users/aicc sp/My Work', `the remote directory cannot hold : (U+003A): ${takes}`],
    [' ~/a', 'the remote directory cannot start or end with a space'],
  ]
  // 2.1.3-beta.38 (the remote cutover): a machine not added took the tab to
  // the usual path until then; now it starts nothing whatever the folder
  // (Needs helper), so the usual path was reached by a shape on the NOT-YET
  // list (an expected value of these cases is unchanged; 2.1.3-beta.39: a container went to the helper, so it is no longer the shape that
  // reaches it, a command that opens a shell is refused, LEG39 PR 4, and a password sign-in the app cannot answer, the last on the list,
  // starts nothing, LEG39 PR 5): here a password sign-in, with the usual path taken for the start (old-path-seam.ts).
  const PASSWORD_SIGN_IN: Partial<SSHOptions> = { password: 'pw' }
  const cases: Array<[string, () => void, string, Partial<SSHOptions>?]> = [
    ['a config with a saved password the app cannot sign in with', () => plugIn(true), `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`, PASSWORD_SIGN_IN],
  ]
  for (const [remotePath, sentence] of REFUSED) {
    for (const [name, plug, why, shape] of cases) {
      it(`${JSON.stringify(remotePath)}, ${name}: node-pty is not started, and the tab says why and what to do`, async () => {
        const id = `route-wide-${cases.findIndex((c) => c[0] === name)}`
        forgetRemoteHelperTab(id)
        plug()
        const { win: w, sent } = recordingWin()
        captured = null
        spawnPty(w, id, { ssh: { ...SSH_TAB, ...shape, remotePath }, cols: 100, rows: 30 })
        expect(captured, 'the usual path was not reached').toBeNull()
        expect(ssh.calls).toHaveLength(0)
        expect(logs).toContain(`[remote-helper] ${id}: nothing started: the usual SSH path (because ${why}) does not take its folder`)
        await until(() => sent.some(([ch]) => ch === `pty:data:${id}`))
        const text = sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
        expect(text).toContain(`This tab cannot start: ${sentence}. ${STEP}`)
        expect(text).not.toContain(remotePath)
        expect(isRemoteHelperTab(id)).toBe(true)
        forgetRemoteHelperTab(id)
      })
    }
  }

  it('before the session helper\'s deps are plugged in: the same, with no log of the helper', async () => {
    setRemoteHelperDeps(null)
    const { win: w, sent } = recordingWin()
    captured = null
    spawnPty(w, 'route-wide-early', { ssh: { ...SSH_TAB, remotePath: '~/a&b' }, cols: 100, rows: 30 })
    expect(captured).toBeNull()
    await until(() => sent.some(([ch]) => ch === 'pty:data:route-wide-early'))
    expect(sent.filter(([ch]) => ch === 'pty:data:route-wide-early').map(([, d]) => String(d)).join('')).toContain(`This tab cannot start: the remote directory cannot hold & (U+0026): ${takes}. ${STEP}`)
    forgetRemoteHelperTab('route-wide-early')
  })

  it('the control: a folder of the rule\'s set still reaches node-pty, a Windows config\'s drive path included', () => {
    const TAKEN: SSHOptions[] = [
      { ...SSH_TAB, remotePath: '~/proj-1/a_b.c' },
      { ...SSH_TAB, remotePath: '~/My Work' },
      { ...SSH_TAB, remotePath: "~/Sean's work" },
      { ...SSH_TAB, remotePath: '~/Zo\u00eb \u65e5\u672c\u8a9e' },
      { ...SSH_TAB, remoteOs: 'windows', remotePath: 'C:\\Users\\aicc sp\\My Work' },
    ]
    for (const [name, plug, , shape] of cases) {
      for (const tab of TAKEN) {
        forgetRemoteHelperTab('route-narrow')
        plug()
        expect(spawnSsh('route-narrow', { ...tab, ...shape }), `${name}: ${tab.remotePath}`).not.toBeNull()
      }
    }
  })

  // Lane L7 part 2g (item G): a login name the ssh on this computer refuses on
  // its command line (an apostrophe, a backtick, & ( ) { }) never reaches it on
  // the usual path: the tab gives the session helper's own sentence and a step.
  const USER_STEP = 'Next: edit the tab\'s config and name an account whose user name holds none of them, then Restart.'
  for (const username of ["Sean O'Brien", 'a`b', 'a&b', 'a(b)', 'a{b}']) {
    for (const [name, plug, why, shape] of cases) {
      it(`a login name ${JSON.stringify(username)}, ${name}: node-pty is not started, and the tab says why`, async () => {
        const id = `route-user-${cases.findIndex((c) => c[0] === name)}`
        forgetRemoteHelperTab(id)
        plug()
        const { win: w, sent } = recordingWin()
        captured = null
        spawnPty(w, id, { ssh: { ...SSH_TAB, ...shape, username }, cols: 100, rows: 30 })
        expect(captured, 'the usual path was not reached').toBeNull()
        expect(ssh.calls).toHaveLength(0)
        expect(logs).toContain(`[remote-helper] ${id}: nothing started: the usual SSH path (because ${why}) cannot name its user to ssh`)
        await until(() => sent.some(([ch]) => ch === `pty:data:${id}`))
        const text = sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
        expect(text).toContain(`This tab cannot start: ${USER_SSH_REFUSED}. ${USER_STEP}`)
        forgetRemoteHelperTab(id)
      })
    }
  }

  it('a login name the ssh refuses, before the session helper\'s deps are plugged in: the same', async () => {
    setRemoteHelperDeps(null)
    const { win: w, sent } = recordingWin()
    captured = null
    spawnPty(w, 'route-user-early', { ssh: { ...SSH_TAB, username: "Sean O'Brien" }, cols: 100, rows: 30 })
    expect(captured).toBeNull()
    await until(() => sent.some(([ch]) => ch === 'pty:data:route-user-early'))
    expect(sent.filter(([ch]) => ch === 'pty:data:route-user-early').map(([, d]) => String(d)).join('')).toContain(`This tab cannot start: ${USER_SSH_REFUSED}. ${USER_STEP}`)
    forgetRemoteHelperTab('route-user-early')
  })

  it('the control: a login name with a space, letters outside ASCII, + or $ still reaches node-pty ($ is left to ssh\'s own words)', () => {
    for (const [name, plug, , shape] of cases) {
      for (const username of ['aicc sp', 'Zoë', 'CORP+jdoe', 'a$b']) {
        forgetRemoteHelperTab('route-user-ok')
        plug()
        expect(spawnSsh('route-user-ok', { ...SSH_TAB, ...shape, username }), `${name}: ${username}`).not.toBeNull()
      }
    }
  })
})

describe('the launch carries the app\'s light or dark scheme, as the usual SSH launch line does (COLORFGBG)', () => {
  const dark = () => true
  const light = () => false
  it('light gives 0;15; dark and no theme give 15;0; system follows the system and is asked only then', () => {
    expect(remoteTerminalEnv({ theme: 'light' }, dark)).toEqual({ COLORFGBG: '0;15' })
    expect(remoteTerminalEnv({ theme: 'dark' }, light)).toEqual({ COLORFGBG: '15;0' })
    expect(remoteTerminalEnv({}, light)).toEqual({ COLORFGBG: '15;0' })
    expect(remoteTerminalEnv(null, light)).toEqual({ COLORFGBG: '15;0' })
    expect(remoteTerminalEnv({ theme: 'system' }, dark)).toEqual({ COLORFGBG: '15;0' })
    expect(remoteTerminalEnv({ theme: 'system' }, light)).toEqual({ COLORFGBG: '0;15' })
    const asked = vi.fn(() => false)
    remoteTerminalEnv({ theme: 'light' }, asked)
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('pty-manager SSH branch: a tab whose config keeps a password (2.1.3-beta.26)', () => {
  const PASSWORD_TAB: SSHOptions = { ...SSH_TAB, password: 'pw' }
  /** The app's password sign-in, answering `problem` for the route. */
  const signInOf = (problem: (t?: SshTarget) => string | null): SshSignIn => ({ problem, lease: async () => null, retry: () => {}, close: async () => {} })

  it('where the app can run its sign-in: through the session helper, as a key tab, and node-pty is not reached', async () => {
    forgetRemoteHelperTab('route-password')
    plugIn(true)
    const problem = vi.fn((_t?: SshTarget): string | null => null)
    ssh.signIn = signInOf(problem)
    expect(spawnSsh('route-password', PASSWORD_TAB)).toBeNull()
    // Asked about the tab's own machine, so its configs' own reasons count (askpass.ts problem).
    expect(problem).toHaveBeenCalledWith({ host: 'rocky.lan', port: 22, user: 'ops' })
    expect(isRemoteHelperTab('route-password')).toBe(true)
    expect(logs.some((l) => l.startsWith('[remote-helper] route-password: through the session helper on ops@rocky.lan:22'))).toBe(true)
    await until(() => ssh.calls.length > 0)
    killPty('route-password')
  })

  it('a tab the user opens lets its machine\'s ssh ask them for a passphrase or a password; one a restore brought back does not', async () => {
    plugIn(true)
    const asking = vi.fn()
    ssh.signIn = { ...signInOf(() => null), asking }
    forgetRemoteHelperTab('route-asking')
    expect(spawnSsh('route-asking', SSH_TAB)).toBeNull()
    expect(isRemoteHelperTab('route-asking')).toBe(true)
    expect(asking).toHaveBeenCalledWith({ host: 'rocky.lan', port: 22, user: 'ops' })
    await until(() => ssh.calls.length > 0)
    killPty('route-asking')
    asking.mockClear()
    forgetRemoteHelperTab('route-asking-restored')
    noteRestoredRemoteTabs([{ id: 'route-asking-restored' }])
    expect(spawnSsh('route-asking-restored', SSH_TAB)).toBeNull()
    expect(isRemoteHelperTab('route-asking-restored')).toBe(true)
    expect(asking).not.toHaveBeenCalled()
    killPty('route-asking-restored')
    // A restored tab the user re-attaches (reconnect) is theirs: it asks.
    forgetRemoteHelperTab('route-asking-reattach')
    noteRestoredRemoteTabs([{ id: 'route-asking-reattach' }])
    expect(spawnSsh('route-asking-reattach', { ...SSH_TAB, reconnect: true })).toBeNull()
    expect(isRemoteHelperTab('route-asking-reattach')).toBe(true)
    expect(asking).toHaveBeenCalledTimes(1)
    expect(asking).toHaveBeenCalledWith({ host: 'rocky.lan', port: 22, user: 'ops' })
    killPty('route-asking-reattach')
    forgetRemoteHelperTab('route-asking-reattach')
  })

  it('an account sign-in tab is the user\'s own too: its machine\'s ssh may ask them (the password sign-in recheck, F5)', async () => {
    plugIn(true)
    const asking = vi.fn()
    ssh.signIn = { ...signInOf(() => null), asking }
    forgetRemoteHelperTab('route-asking-signin')
    const pty = remoteHelperPty(win, 'route-asking-signin', { ssh: SSH_TAB, profileId: 'profile-x', remoteAccountSignIn: true }, 100, 30)
    expect(pty).not.toBeNull()
    expect(isRemoteHelperTab('route-asking-signin')).toBe(true)
    expect(asking).toHaveBeenCalledTimes(1)
    expect(asking).toHaveBeenCalledWith({ host: 'rocky.lan', port: 22, user: 'ops' })
    await until(() => ssh.calls.length > 0)
    pty?.kill()
    forgetRemoteHelperTab('route-asking-signin')
  })

  // 2.1.3-beta.32 (lane L15 review, MINOR): a sign-in tab on a machine with
  // another helper file waits for this build's, as any tab the helper takes
  // does, and never signs in through the earlier file its record names.
  it('an account sign-in tab on a machine with another helper waits for the update (asked first), and starts nothing through the earlier file', async () => {
    plugIn(true, { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } })
    const asking = vi.fn()
    ssh.signIn = { ...signInOf(() => null), asking }
    forgetRemoteHelperTab('route-signin-other')
    const pty = remoteHelperPty(win, 'route-signin-other', { ssh: SSH_TAB, profileId: 'profile-x', remoteAccountSignIn: true }, 100, 30)
    expect(pty).toBeInstanceOf(HelperUpdateWait)
    expect(asking).toHaveBeenCalledWith({ host: 'rocky.lan', port: 22, user: 'ops' })
    expect(logs.some((l) => l.includes('route-signin-other: waits while the session helper on ops@rocky.lan:22'))).toBe(true)
    expect(logs.some((l) => l.includes('route-signin-other: the sign-in of'))).toBe(false)
    await new Promise((r) => setTimeout(r, 0))
    // No helper was started there: no ssh at all from this tab.
    expect(ssh.calls).toEqual([])
    pty?.kill()
    forgetRemoteHelperTab('route-signin-other')
    resetHelperUpdates()
  })

  it('a Terminal only tab likewise', () => {
    forgetRemoteHelperTab('route-password-shell')
    plugIn(true)
    ssh.signIn = signInOf(() => null)
    expect(spawnSsh('route-password-shell', PASSWORD_TAB, { shellOnly: true })).toBeNull()
    expect(isRemoteHelperTab('route-password-shell')).toBe(true)
    killPty('route-password-shell')
  })

  const cannot: Array<[string, () => string | null, string]> = [
    ['why it cannot run its sign-in now', () => 'the reason', 'the reason'],
    ['the message of a sign-in that throws', () => { throw new Error('it broke') }, 'it broke'],
  ]
  // 2.1.3-beta.39 (lane LEG39, PR 5): a password sign-in the app cannot run started on the usual path until now; it starts nothing, and the tab says its state.
  for (const [name, problem, words] of cannot) {
    it(`where it cannot: nothing starts, node-pty is not reached, and the log names ${name}`, () => {
      forgetRemoteHelperTab('route-password-not')
      plugIn(true)
      ssh.signIn = signInOf(problem)
      expect(spawnSsh('route-password-not', PASSWORD_TAB)).toBeNull()
      expect(ssh.calls).toHaveLength(0)
      expect(logs).toContain(`[remote-helper] route-password-not: nothing started, because ${ROUTE_WHY.password}: ${words}`)
      expect(logs.some((l) => l.includes('route-password-not: the usual SSH path'))).toBe(false)
    })
  }

  it('where only its ssh is too old (the broker says so): nothing starts, and the log names the ssh\'s version, not the program', () => {
    forgetRemoteHelperTab('route-password-old')
    plugIn(true)
    ssh.signIn = { ...signInOf(() => 'the ssh is older than 8.4'), sshTooOld: () => true }
    expect(spawnSsh('route-password-old', PASSWORD_TAB)).toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] route-password-old: nothing started, because ${ROUTE_WHY.oldSsh}: the ssh is older than 8.4`)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5, fix round): the program's lookup (its short name, its owner-only copy) takes seconds at each start of the
  // app, and a tab restored or opened in that window is not "No password sign-in": it starts, and its sign-in waits for the lookup.
  it('a tab started while the askpass program\'s lookup still runs goes through the helper, and is not told it has no password sign-in', async () => {
    forgetRemoteHelperTab('route-password-looking')
    plugIn(true)
    const look: { end?: (c: { path: string; check: () => Promise<boolean> } | null) => void } = {}
    const broker = new AskpassBroker({
      platform: 'win32', program: () => `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\resources\\helper\\aicc-helper.exe`, exists: () => true, needsAsciiProgram: true,
      password: () => ({ password: 'pw' }), shortPath: async () => null, copyProgram: () => new Promise((resolve) => { look.end = resolve }), log: () => {},
    })
    ssh.signIn = broker
    void broker.warm()
    expect(spawnSsh('route-password-looking', PASSWORD_TAB)).toBeNull()
    expect(logs.some((l) => l.includes('route-password-looking: nothing started'))).toBe(false)
    expect(isRemoteHelperTab('route-password-looking')).toBe(true)
    expect(logs.some((l) => l.startsWith('[remote-helper] route-password-looking: through the session helper on ops@rocky.lan:22'))).toBe(true)
    // The lookup ends with none: the start that waited for it goes on, and its sign-in judges again.
    await until(() => look.end !== undefined)
    look.end?.(null)
    await until(() => ssh.calls.length > 0)
    killPty('route-password-looking')
    await broker.close()
  })

  it('a key tab is not asked about it', () => {
    forgetRemoteHelperTab('route-password-key')
    plugIn(true)
    const problem = vi.fn(() => 'the reason')
    ssh.signIn = signInOf(problem)
    // The sign-in is asked for every helper route; a key tab's route ignores it.
    expect(spawnSsh('route-password-key', SSH_TAB)).toBeNull()
    expect(isRemoteHelperTab('route-password-key')).toBe(true)
    killPty('route-password-key')
  })
})

describe('pty-manager SSH branch: a tab that goes through the session helper', () => {
  it('starts no node-pty, asks its machine first for the settings files its session keeps (2.1.3-beta.18 section 3.2), and ends with its tab', async () => {
    plugIn(true)
    const got = spawnSsh('route-helper', SSH_TAB)
    expect(got).toBeNull()
    expect(isRemoteHelperTab('route-helper')).toBe(true)
    expect(logs.some((l) => l.startsWith('[remote-helper] route-helper: through the session helper on ops@rocky.lan:22'))).toBe(true)
    await until(() => ssh.calls.length > 0)
    // The fake host refuses every connection: the start stops at its first
    // execs, the host reads and, beside them, the account field (2.1.3-beta.19 section 3).
    expect(ssh.scripts()).toEqual(['reads', 'field'])
    // Started again and closed while it starts: killPty reaches it, and it is forgotten.
    expect(spawnSsh('route-helper', SSH_TAB)).toBeNull()
    expect(isRemoteHelperTab('route-helper')).toBe(true)
    killPty('route-helper')
    expect(isRemoteHelperTab('route-helper')).toBe(false)
  })

  it('tells the tab\'s SSH flow overlay at once, and a start that fails at once still has no SSH flow until the tab is closed or started again', async () => {
    // The fake ssh refuses every connection: the hold fails, the tab shows why and its terminal ends.
    const { counted, fed } = reading()
    plugIn(true, MACHINE)
    const id = 'route-fails'
    const sent: Array<[string, unknown]> = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30 })
    expect(captured).toBeNull()
    // One push, so a card the usual path left on the tab is not kept over it.
    expect(sent.filter(([ch]) => ch === `ssh:flowState:${id}`)).toEqual([[`ssh:flowState:${id}`, { state: SSH_THROUGH_HELPER }]])
    await until(() => sent.some(([ch]) => ch === `pty:exit:${id}`))
    expect(sent.some(([ch, d]) => ch === `pty:data:${id}` && String(d).includes('could not start through the session helper on rocky.lan'))).toBe(true)
    // The log says nothing starts: the tab only shows why (A2 x B1, the aggregate's final-head review).
    expect(logs.some((l) => l.includes('nothing is started for this terminal, because'))).toBe(true)
    expect(logs.some((l) => l.includes('starting it the usual way'))).toBe(false)
    // What the tab was sent reaches the PTY integrity count, as the usual paths' output does.
    const shown = sent.filter(([ch]) => ch === `pty:data:${id}`).reduce((n, [, d]) => n + String(d).length, 0)
    expect(shown).toBeGreaterThan(0)
    expect(counted.every(([sid]) => sid === id)).toBe(true)
    expect(counted.reduce((n, [, len]) => n + len, 0)).toBe(shown)
    // And fed to the Watchdog once, as a local tab's output is (one output pipeline).
    expect(entriesOf(fed, id).join('')).toBe(sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join(''))
    expect(remoteTabsOn(MACHINE.did)).toBe(0)
    // Over, and still no SSH flow: the overlay's catch-up reads 'through-helper', not 'connecting'.
    expect(getSshFlow(id)).toBeUndefined()
    expect(isRemoteHelperTab(id)).toBe(true)
    // Started again on the usual path (a password sign-in the app cannot answer, taken for this one start: old-path-seam.ts, as nothing
    // the route gives takes that path since LEG39 PR 5; the NOT-YET list, and the switch off until 2.1.3-beta.38, did): forgotten.
    takeTheUsualPath('password')
    try {
      expect(spawnSsh(id, { ...SSH_TAB, password: 'pw' })).not.toBeNull()
    } finally {
      restoreUsualPaths()
    }
    expect(isRemoteHelperTab(id)).toBe(false)
    // Closed (the kill door forgets it; killPty does not reach a terminal that is over).
    plugIn(true)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30 })
    await until(() => sent.filter(([ch]) => ch === `pty:exit:${id}`).length === 2)
    expect(isRemoteHelperTab(id)).toBe(true)
    killPty(id)
    forgetRemoteHelperTab(id)
    expect(isRemoteHelperTab(id)).toBe(false)
  })
})

describe('a tab through the session helper: what goes to its host, and what it types (plan finding 6; 2.1.3-beta.18 section 3.2)', () => {
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

  it('only its own files go to the host, named on its launch, with no secret; a prompt button, a typed line and an image request of any length reach the CLI whole; no SSH flow', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-route-'))
    const id = 'route-what'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, MACHINE, { settings: () => ({ theme: 'light' }) })
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const shown: string[] = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) shown.push(String(d)) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, model: 'opus' })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    // Its own files, in its own folder on the host, and nothing else of the app: no secret goes with the launch.
    const launch = holder.launch as { argv?: string[]; env?: Record<string, string> }
    const folder = remoteHelperCommands(MACHINE, remoteSessionId(id)).folder
    // 2.1.3-beta.21: after the program, the clipboard stand-in's bin/ folder, the wrapper's one argument (its own folder too).
    expect(launch.argv?.slice(4, 10)).toEqual([MACHINE.claudePath, `${folder}/bin`, '--settings', `${folder}/settings.json`, '--mcp-config', `${folder}/mcp.json`])
    expect((launch.argv ?? []).join(' ')).not.toMatch(/--append-system-prompt|statusline|localhost|127\.0\.0\.1|token/i)
    expect(Object.keys(launch.env ?? {}).filter((k) => /TOKEN|SECRET|KEY|^CCC_|^ANTHROPIC/i.test(k))).toEqual([])
    expect(ssh.scripts()).toEqual(['reads', 'field', 'hold', 'files', 'bridge'])
    // The app's light theme reaches the CLI, as on the usual SSH launch line.
    expect(launch.env?.COLORFGBG).toBe('0;15')
    // A prompt button (Send) types by the usual rule for a Claude Code tab: its text, then Enter.
    // Since 2.1.3-beta.31 (L16.4) only once Claude
    // Code's prompt reads up: this holder reads no screen, so the tab's
    // terminal view is read through the renderer, which says it is up.
    setClaudeMarkerSender((ask) => {
      if (ask.mode === 'read') queueMicrotask(() => resolveClaudeMarkerAnswer({ requestId: ask.requestId, ok: true, images: 0 }))
      return true
    })
    let r: Awaited<ReturnType<typeof submitPrompt>>
    try { r = await submitPrompt(id, 'run the tests', 'send') } finally { setClaudeMarkerSender(null) }
    expect(r).toEqual({ outcome: 'sent' })
    await until(() => Buffer.concat(holder.input).toString() === 'run the tests\r')
    // A typed line goes as it is.
    writePty(id, 'ls\r')
    await until(() => Buffer.concat(holder.input).toString() === 'run the tests\rls\r')
    // The app's own image request, longer than one 256-byte slice: the tab has
    // the image fetch tool, so the request reaches the CLI whole, in order.
    const image = `${'I just pasted an image and I would like you to look at it carefully, '.repeat(3)}(use mcp__conductor__fetch_host_screenshot with filename="screenshot-2026-11-24T05-55-12-123Z.png" to load the image from the Conductor host)\r`
    expect(image.length).toBeGreaterThan(256)
    writePty(id, image)
    await until(() => Buffer.concat(holder.input).toString() === `run the tests\rls\r${image}`)
    expect(shown.join('')).not.toMatch(/nothing was typed/)
    // No SSH flow: the overlay reads none for this tab (pty-handlers answers 'through-helper').
    expect(getSshFlow(id)).toBeUndefined()
    killPty(id)
    await until(() => holder.ended)
  })
})

// beta.33 lane S1: a Claude Code tab through the session helper is one of the
// tab kinds whose output goes through the one output pipeline
// (src/main/session-output.ts): each chunk reaches the window once, is counted
// once, fed to the Watchdog once and fed to its provider's run screen once,
// as a local Claude Code tab's is. Its run screen had not been fed before.
describe('a Claude Code tab through the session helper: each chunk reaches the window once, counted once, fed once (one output pipeline)', () => {
  let store = ''
  // A failed assertion must not leave the tab open for the tests after it.
  afterEach(() => {
    try { killPty('route-output-once') } catch { /* already ended */ }
    forgetRemoteHelperTab('route-output-once')
    if (store) rmSync(store, { recursive: true, force: true })
    store = ''
  })
  const shownTo = (sent: Array<[string, unknown]>, id: string): string => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')

  it('the window, the integrity count, the Watchdog and its run screen each get every chunk once, in order; none after a close', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-output-'))
    const id = 'route-output-once'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    const { counted, fed } = reading()
    const screen: Array<[string, string]> = []
    registerProvider({ ...fakeProvider, runScreen: { ...CLAUDE_RUN_SCREEN, feed: (sid: string, d: string) => { screen.push([sid, d]) } } } as unknown as SessionProvider)
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const sent: Array<[string, unknown]> = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30 })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    holder.output('first line\r\n')
    await until(() => shownTo(sent, id).includes('first line'))
    holder.output('second line\r\n')
    await until(() => shownTo(sent, id).includes('second line'))
    const chunks = sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d))
    expect(chunks.join('')).toBe('first line\r\nsecond line\r\n')
    expect(entriesOf(counted, id)).toEqual(chunks.map((c) => c.length))
    expect(entriesOf(fed, id)).toEqual(chunks)
    expect(entriesOf(screen, id)).toEqual(chunks)
    killPty(id)
    await until(() => holder.ended)
    holder.output('after the close\r\n')
    await new Promise((r) => setTimeout(r, 50))
    expect(shownTo(sent, id)).not.toContain('after the close')
    expect(entriesOf(fed, id).join('')).not.toContain('after the close')
    expect(entriesOf(screen, id).join('')).not.toContain('after the close')
  })
})

describe('2.1.3-beta.26 (ADR-030 D8): a Claude Code tab whose config has a post-connect command', () => {
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

  it('goes through the session helper: the CLI wrapper in its login shell in the home folder, the command in a variable, never in the argv, a log line or typed; the log says it runs first', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-d8-'))
    const id = 'route-d8'
    const command = 'source ~/env-d8-e2e && cd /srv'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    captured = null
    spawnPty(win, id, { ssh: { ...SSH_TAB, remotePath: '/srv/app', postCommand: command }, cols: 100, rows: 30, model: 'opus' })
    // No node-pty: the usual path's overlay of buttons is not reached.
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = holder.launch as { argv: string[]; cwd: string; env: Record<string, string> }
    const folder = remoteHelperCommands(MACHINE, remoteSessionId(id)).folder
    // Its provider's name for the line a tab shows when the CLI is not started (this test's provider is called Claude).
    expect(launch.argv.slice(0, 9)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash', '/srv/app', `${folder}/bin`, 'Claude', MACHINE.claudePath])
    expect(launch.argv.slice(9, 13)).toEqual(['--settings', `${folder}/settings.json`, '--mcp-config', `${folder}/mcp.json`])
    expect(launch.cwd).toBe(MACHINE.home)
    expect(launch.env[POST_CONNECT_ENV]).toBe(command)
    expect(launch.argv.join(' ')).not.toContain('env-d8-e2e')
    expect(logs.join('\n')).not.toContain('env-d8-e2e')
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper on ops@rocky.lan:22`) && l.endsWith(', its post-connect command first'))).toBe(true)
    // What the host's settings files were read for is the session's folder, as without the command.
    expect(ssh.scripts()).toEqual(['reads', 'field', 'hold', 'files', 'bridge'])
    await new Promise((r) => setTimeout(r, 50))
    expect(Buffer.concat(holder.input).toString()).toBe('')
    killPty(id)
    await until(() => holder.ended)
  })

  it('a tab with no command logs no such words', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-d8-'))
    const id = 'route-d8-none'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    spawnPty(win, id, { ssh: { ...SSH_TAB, postCommand: '   ' }, cols: 100, rows: 30 })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { argv: string[] }).argv[3]).not.toBe(POST_CONNECT_CLI_WRAPPER)
    expect(logs.some((l) => l.includes('post-connect command'))).toBe(false)
    killPty(id)
    await until(() => holder.ended)
  })

  // 2.1.3-beta.26: a saved sudo password for the command.
  // Its window closing at the CLI's first hook event or status line: remote-sudo.test.ts (watchSudo).
  it('a saved sudo password: its launch carries a token, never the password; its connection acks sudo; the first ask with the token is answered, once; each start has its own token', async () => {
    const secret = 'correct horse battery'
    const start = async (id: string) => {
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      holder.caps = [...holder.caps, 'sudo']
      plugIn(true, MACHINE)
      ssh.host = {
        answer: (c) => {
          if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
          if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
          return { code: 1 }
        },
        bridge: () => holder.connect(),
      }
      spawnPty(win, id, { ssh: { ...SSH_TAB, postCommand: 'sudo -v && cd /srv', sudoPassword: secret }, cols: 100, rows: 30 })
      await until(() => holder.attached !== null && holder.launch !== null)
      return { holder, launch: holder.launch as { argv: string[]; env: Record<string, string> } }
    }
    store = mkdtempSync(join(tmpdir(), 'rh-d8-'))
    const id = 'route-d8-sudo'
    const { holder, launch } = await start(id)
    expect(launch.argv[3]).toBe(POST_CONNECT_CLI_WRAPPER)
    const token = launch.env.AICC_SUDO_TOKEN
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(launch.env.AICC_SUDO_SESSION).toBe(holder.sid)
    expect(launch.env.AICC_SUDO_STORE).toBe(remoteHelperCommands(MACHINE, holder.sid).store)
    expect(launch.env.AICC_SUDO_ASKPASS).toBe(remoteHelperCommands(MACHINE, holder.sid).helperPath)
    expect(JSON.stringify(launch)).not.toContain(secret)
    expect(holder.attached?.ackedCaps).toContain('sudo')
    const first = holder.sudoAsk(token, '[sudo] password for ops: ')
    await until(() => holder.sudoAnswers.length === 1)
    expect(holder.sudoAnswers[0]).toEqual({ ask: first, secret })
    const second = holder.sudoAsk(token, '[sudo] password for ops: ')
    await until(() => holder.sudoAnswers.length === 2)
    expect(holder.sudoAnswers[1]).toEqual({ ask: second, secret: undefined })
    expect(logs.join('\n')).not.toContain(secret)
    expect(logs.join('\n')).not.toContain(token)
    killPty(id)
    await until(() => holder.ended)
    // Another start: its own token.
    const again = await start('route-d8-sudo-again')
    try {
      expect(again.launch.env.AICC_SUDO_TOKEN).toMatch(/^[0-9a-f]{64}$/)
      expect(again.launch.env.AICC_SUDO_TOKEN).not.toBe(token)
    } finally {
      killPty('route-d8-sudo-again')
      await until(() => again.holder.ended)
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 2, recheck): the same row on a fish login shell. Its command does not run in sh text, so sudo asks in the
  // terminal: no token is made and no secret is kept for the start (sudoAnswerFor, at the Claude Code and Codex call site).
  it('a saved sudo password on a fish machine: the CLI tab\'s launch carries no sudo variable and its connection does not ack sudo; sudo asks in the terminal', async () => {
    const secret = 'correct horse battery'
    const FISH: RemoteMachineRecord = { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false }
    store = mkdtempSync(join(tmpdir(), 'rh-d8-fish-'))
    const id = 'route-d8-sudo-fish'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'sudo']
    plugIn(true, FISH)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    spawnPty(win, id, { ssh: { ...SSH_TAB, postCommand: 'sudo -v && cd /srv', sudoPassword: secret }, cols: 100, rows: 30 })
    try {
      await until(() => holder.attached !== null && holder.launch !== null)
      const launch = holder.launch as { argv: string[]; env: Record<string, string> }
      // The launch is fish's own (the command runs in fish), not the sh family's wrapper.
      expect(launch.argv.slice(0, 3)).toEqual(['/usr/bin/fish', '-il', '-c'])
      expect(launch.argv[3]).not.toBe(POST_CONNECT_CLI_WRAPPER)
      expect(Object.keys(launch.env).filter((k) => k.startsWith('AICC_SUDO_'))).toEqual([])
      expect(holder.attached?.ackedCaps).not.toContain('sudo')
      expect(holder.sudoAsk('c'.repeat(64), '[sudo] password for ops: ')).toBeNull()
      expect(JSON.stringify(launch)).not.toContain(secret)
      expect(logs.join('\n')).not.toContain(secret)
    } finally {
      // A failed assertion above must not leave the tab running into the next test.
      killPty(id)
      await until(() => holder.ended)
    }
  })
})

describe('2.1.3-beta.26: a plain terminal through the session helper', () => {
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })
  // Nothing of the app's side of an assistant tab is asked: no status line,
  // hook event, tool stream, tools question or end of its hook state.
  afterEach(() => { expect(signalCalls).toEqual([]) })

  /** A plain terminal's start against a holder that takes it: what the holder
   *  got, what the tab was sent, and what node-pty got (nothing). `over`: deps
   *  of the test's own; `prep`: the holder set up before it is reached. */
  async function startPlain(id: string, tab: SSHOptions, o: { over?: DepsOver; prep?: (h: FakeHolder) => void } = {}) {
    store = mkdtempSync(join(tmpdir(), 'rh-plain-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    o.prep?.(holder)
    plugIn(true, MACHINE, { settings: () => ({ theme: 'light' }), ...o.over })
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    const sent: Array<[string, unknown]> = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: tab, cols: 100, rows: 30, shellOnly: true })
    const nodePty = captured
    await until(() => holder.attached !== null && holder.launch !== null)
    return { holder, sent, nodePty, launch: holder.launch as { argv: string[]; cwd: string; env: Record<string, string> } }
  }

  // 2.1.3-beta.37 (the remote Terminal-only folder report): in its config's
  // folder there, as a Terminal only tab on this computer opens in its own.
  it('a Terminal only tab (its config SSH Persistent): no node-pty; its login shell in its config\'s folder there, held with the away clock; no host reads, account read or session files; typed input reaches it; closing it ends it', async () => {
    const id = 'route-plain-shell'
    const { holder, sent, nodePty, launch } = await startPlain(id, { ...SSH_TAB, detachable: undefined, remotePath: '~/work' })
    expect(nodePty).toBeNull()
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    expect(launch.cwd).toBe('/home/ops/work')
    expect(launch.env.COLORFGBG).toBe('0;15')
    expect(launch.env).not.toHaveProperty(POST_CONNECT_ENV)
    // Only the hold and its link: nothing read on the host, no files written there.
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    // Never kept: the hold asked for the away clock, whatever the config's Connection says.
    expect(ssh.calls[0].values.at(-1)).toBe('away')
    expect(sent.filter(([ch]) => ch === `ssh:flowState:${id}`)).toEqual([[`ssh:flowState:${id}`, { state: SSH_THROUGH_HELPER }]])
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: a Terminal only tab through the session helper on ops@rocky.lan:22`))).toBe(true)
    expect(isRemoteHelperTab(id)).toBe(true)
    expect(remoteTabsOn(MACHINE.did)).toBe(1)
    writePty(id, 'ls -la\r')
    await until(() => Buffer.concat(holder.input).toString() === 'ls -la\r')
    expect(getSshFlow(id)).toBeUndefined()
    killPty(id)
    await until(() => holder.ended)
    expect(remoteTabsOn(MACHINE.did)).toBe(0)
    expect(isRemoteHelperTab(id)).toBe(false)
  })

  it('a partner terminal: its login shell in the session\'s folder there, with no cd line typed into it', async () => {
    const id = 'route-plain-s1-partner'
    const { holder, launch } = await startPlain(id, { ...SSH_TAB, remotePath: '/srv/app' })
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    expect(launch.cwd).toBe('/srv/app')
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: a partner terminal through the session helper on ops@rocky.lan:22`))).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(Buffer.concat(holder.input).toString()).toBe('')
    killPty(id)
    await until(() => holder.ended)
  })

  it('a Terminal only tab with a post-connect command (D20, the attach shape): the fixed wrapper in its login shell, the command in a variable, never in the argv or the log', async () => {
    const id = 'route-plain-attach'
    const command = 'tmux attach -t work-e2e'
    const { holder, launch } = await startPlain(id, { ...SSH_TAB, postCommand: command })
    expect(launch.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_WRAPPER, '/bin/bash'])
    expect(launch.env[POST_CONNECT_ENV]).toBe(command)
    expect(launch.cwd).toBe('/home/ops')
    expect(launch.argv.join(' ')).not.toContain('work-e2e')
    expect(logs.join('\n')).not.toContain('work-e2e')
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: a Terminal only tab (its post-connect command first) through the session helper`))).toBe(true)
    // Nothing typed: the command is the launch's, not a line.
    expect(Buffer.concat(holder.input).toString()).toBe('')
    killPty(id)
    await until(() => holder.ended)
  })

  const SUDO_SECRET = 'correct horse battery'
  /** A Terminal only tab whose config saves a sudo password, its holder offering `sudo`. */
  const startSudo = (id: string, tab: Partial<SSHOptions> = {}) => startPlain(id, { ...SSH_TAB, postCommand: 'sudo -v && tmux attach', sudoPassword: SUDO_SECRET, ...tab }, { prep: (h) => { h.caps = [...h.caps, 'sudo'] } })

  it('a saved sudo password: its launch carries a new token, the store, the session and the helper\'s path, never the password; its connection acks sudo; the first ask with that token is answered with it, once; nothing secret is logged', async () => {
    const id = 'route-plain-sudo'
    const { holder, launch } = await startSudo(id)
    expect(launch.env[POST_CONNECT_ENV]).toBe('sudo -v && tmux attach')
    const token = launch.env.AICC_SUDO_TOKEN
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(launch.env.AICC_SUDO_SESSION).toBe(holder.sid)
    expect(launch.env.AICC_SUDO_STORE).toBe(remoteHelperCommands(MACHINE, holder.sid).store)
    expect(launch.env.AICC_SUDO_ASKPASS).toBe(remoteHelperCommands(MACHINE, holder.sid).helperPath)
    expect(JSON.stringify(launch)).not.toContain(SUDO_SECRET)
    expect(holder.attached?.ackedCaps).toContain('sudo')
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: a Terminal only tab (its post-connect command first, sudo answered with its saved sudo password) through the session helper`))).toBe(true)
    // An ask with another token is declined; the right one is answered; a second is declined.
    const wrong = holder.sudoAsk('b'.repeat(64), '[sudo] password for ops: ')
    await until(() => holder.sudoAnswers.length === 1)
    expect(holder.sudoAnswers[0]).toEqual({ ask: wrong, secret: undefined })
    const right = holder.sudoAsk(token, '[sudo] password for ops: ')
    await until(() => holder.sudoAnswers.length === 2)
    expect(holder.sudoAnswers[1]).toEqual({ ask: right, secret: SUDO_SECRET })
    const again = holder.sudoAsk(token, '[sudo] password for ops: ')
    await until(() => holder.sudoAnswers.length === 3)
    expect(holder.sudoAnswers[2]).toEqual({ ask: again, secret: undefined })
    expect(logs.filter((l) => l.includes('sudo in its post-connect command asked'))).toEqual([
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${MACHINE.host}; declined: the ask did not carry this launch's token; it is asked in the terminal`,
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${MACHINE.host}; the saved sudo password was given, once`,
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${MACHINE.host}; declined: its one answer was given already, or its CLI has started; it is asked in the terminal`,
    ])
    expect(logs.join('\n')).not.toContain(SUDO_SECRET)
    expect(logs.join('\n')).not.toContain(token)
    expect(logs.join('\n')).not.toContain('[sudo] password')
    killPty(id)
    await until(() => holder.ended)
  })

  it('each start makes its own token', async () => {
    const one = await startSudo('route-plain-sudo-1')
    killPty('route-plain-sudo-1')
    await until(() => one.holder.ended)
    rmSync(store, { recursive: true, force: true })
    const two = await startSudo('route-plain-sudo-2')
    expect(two.launch.env.AICC_SUDO_TOKEN).toMatch(/^[0-9a-f]{64}$/)
    expect(two.launch.env.AICC_SUDO_TOKEN).not.toBe(one.launch.env.AICC_SUDO_TOKEN)
    killPty('route-plain-sudo-2')
    await until(() => two.holder.ended)
  })

  it('no sudo answer where none can be given: a password with a line end, none saved, or no command; sudo then asks in the terminal, as before', async () => {
    for (const [i, tab] of ([
      { sudoPassword: 'two\nlines' },
      { sudoPassword: undefined },
      { postCommand: undefined, runtime: undefined },
    ] as Array<Partial<SSHOptions>>).entries()) {
      const id = `route-plain-nosudo-${i}`
      const { holder, launch } = await startSudo(id, tab)
      expect(Object.keys(launch.env).filter((k) => k.startsWith('AICC_SUDO_'))).toEqual([])
      expect(holder.attached?.ackedCaps).not.toContain('sudo')
      expect(holder.sudoAsk('c'.repeat(64), 'x')).toBeNull()
      killPty(id)
      await until(() => holder.ended)
      rmSync(store, { recursive: true, force: true })
    }
  })

  it('a launch the holder refuses (a partner\'s folder not there, say) names its login shell and the folder, never Claude Code, and ends the tab', async () => {
    const id = 'route-plain-refused-partner'
    store = mkdtempSync(join(tmpdir(), 'rh-plain-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      // Its hello says the session is new; then it refuses the launch.
      bridge: () => { const end = holder.connect(); holder.launch = { t: 'term.launch' }; return end },
    }
    let shown = ''
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) shown += String(d) } }, isDestroyed: () => false } as never
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, remotePath: '/srv/gone' }, cols: 100, rows: 30, shellOnly: true })
    await until(() => shown.includes('could not be started'))
    expect(shown).toContain(`its login shell could not be started in /srv/gone on ${MACHINE.host}: this holder has launched its session already`)
    expect(shown).not.toContain('Claude Code')
    await until(() => holder.ended)
  })

  // Review fix round: what reaches the tab, as for every tab
  // through the helper.
  const shownTo = (sent: Array<[string, unknown]>, id: string): string => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')

  it('what its terminal shows is counted for the Services page, and fed to the Watchdog, as every tab\'s output is', async () => {
    const id = 'route-plain-count'
    const { counted, fed } = reading()
    const { holder, sent } = await startPlain(id, SSH_TAB)
    holder.output('hello from the login shell\r\n')
    await until(() => shownTo(sent, id).includes('hello from the login shell'))
    const shown = shownTo(sent, id).length
    expect(shown).toBeGreaterThan(0)
    expect(counted.every(([sid]) => sid === id)).toBe(true)
    expect(counted.reduce((n, [, len]) => n + len, 0)).toBe(shown)
    // beta.33 lane S1: fed to the Watchdog once too, as a local terminal tab's
    // output always was (it had been counted here, never fed).
    expect(fed.every(([sid]) => sid === id)).toBe(true)
    expect(entriesOf(fed, id).join('')).toBe(shownTo(sent, id))
    killPty(id)
    await until(() => holder.ended)
  })

  it('a close (or a Restart): output its holder sends after it never reaches the tab', async () => {
    const id = 'route-plain-late'
    const { holder, sent } = await startPlain(id, SSH_TAB)
    holder.output('before the close\r\n')
    await until(() => shownTo(sent, id).includes('before the close'))
    killPty(id)
    holder.output('after the close\r\n')
    await until(() => holder.ended)
    await new Promise((r) => setTimeout(r, 50))
    expect(shownTo(sent, id)).not.toContain('after the close')
  })

  it('a partner whose folder is not on the machine: its launch is made again in the home folder, and the tab says so in one line, as the usual path\'s failed cd left it at home', async () => {
    const id = 'route-plain-gone-s1-partner'
    const why = 'could not start the program: No such file or directory (os error 2)'
    const { holder, sent, launch } = await startPlain(id, { ...SSH_TAB, remotePath: '/srv/gone' }, { prep: (h) => { h.launchRefusals.push({ code: 'io', text: why }) } })
    expect(holder.requests.filter((r) => r.t === 'term.launch').map((r) => r.cwd)).toEqual(['/srv/gone', '/home/ops'])
    expect(launch.cwd).toBe('/home/ops')
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    await until(() => shownTo(sent, id).includes('home folder'))
    expect(shownTo(sent, id)).toContain(`[/srv/gone could not be opened on ${MACHINE.host} (${why}), so this terminal opened in your home folder there.]`)
    expect(logs).toContain(`[remote-helper] ${remoteSessionId(id)}: its folder there could not be opened; it is launched again in the home folder`)
    // The folder is the tab's to show, not the log's.
    expect(logs.join('\n')).not.toContain('/srv/gone')
    writePty(id, 'pwd\r')
    await until(() => Buffer.concat(holder.input).toString() === 'pwd\r')
    killPty(id)
    await until(() => holder.ended)
  })

  // 2.1.3-beta.37 (the remote Terminal-only folder report): a Terminal only
  // tab whose folder is not on the machine opens in the home folder, saying
  // so in one line, as a partner does. Mutation to prove this can fail: give
  // the home folder to fall back on to a partner only (index.ts
  // plainTerminalPty), as before: the tab ends with its launch refused.
  it('a Terminal only tab whose folder is not on the machine: its launch is made again in the home folder, and the tab says so in one line', async () => {
    const id = 'route-plain-gone-shell-folder'
    const why = 'could not start the program: No such file or directory (os error 2)'
    const { holder, sent, launch } = await startPlain(id, { ...SSH_TAB, remotePath: '/srv/gone' }, { prep: (h) => { h.launchRefusals.push({ code: 'io', text: why }) } })
    expect(holder.requests.filter((r) => r.t === 'term.launch').map((r) => r.cwd)).toEqual(['/srv/gone', '/home/ops'])
    expect(launch.cwd).toBe('/home/ops')
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    await until(() => shownTo(sent, id).includes('home folder'))
    expect(shownTo(sent, id)).toContain(`[/srv/gone could not be opened on ${MACHINE.host} (${why}), so this terminal opened in your home folder there.]`)
    expect(logs.join('\n')).not.toContain('/srv/gone')
    killPty(id)
    await until(() => holder.ended)
  })

  // Only the holder's own answer that it could not
  // start the program sends a partner's launch to the home folder. A link
  // that closes under the launch fails it at once, with an `io` of this
  // computer's; such a launch is not made again, and the tab names the
  // session's folder, never the home folder.
  it('a partner whose link drops under its launch is not launched again in the home folder: one launch, and the tab names the session\'s folder', async () => {
    const id = 'route-plain-drop-s1-partner'
    store = mkdtempSync(join(tmpdir(), 'rh-plain-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.dropOnLaunch = true
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    let shown = ''
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) shown += String(d) } }, isDestroyed: () => false } as never
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, remotePath: '/srv/app' }, cols: 100, rows: 30, shellOnly: true })
    await until(() => shown.includes('could not be started'))
    expect(shown).toContain(`its login shell could not be started in /srv/app on ${MACHINE.host}: the connection closed`)
    expect(shown).not.toContain('home folder')
    expect(logs.some((l) => l.includes('launched again in the home folder'))).toBe(false)
    expect(holder.requests.filter((r) => r.t === 'term.launch').map((r) => r.cwd)).toEqual(['/srv/app'])
    killPty(id)
  })

  it('a Terminal only tab whose login shell cannot start in the home folder is not launched again: one launch, and the tab says why', async () => {
    const id = 'route-plain-gone-shell'
    store = mkdtempSync(join(tmpdir(), 'rh-plain-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launchRefusals.push({ code: 'io', text: 'could not start the program: No such file or directory (os error 2)' })
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    let shown = ''
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) shown += String(d) } }, isDestroyed: () => false } as never
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, shellOnly: true })
    await until(() => shown.includes('could not be started'))
    expect(shown).toContain(`its login shell could not be started in /home/ops on ${MACHINE.host}`)
    expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    await until(() => holder.ended)
  })

})

// Review fix round: a plain terminal is never under tmux, on
// either path, so it never holds its config there (D13: one config, one
// path): a new Claude Code tab of an SSH Persistent config beside it still
// goes through the helper on a machine that keeps it.
describe('2.1.3-beta.26: a plain terminal holds no config under tmux', () => {
  const KEEPS: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: 'root', linger: 'no' } }
  const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: undefined }
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

  /** A new Claude Code tab of config `configId`, SSH Persistent: does it go
   *  through the helper (no node-pty), and does the log name tmux? */
  function claudeTabOf(configId: string, id: string) {
    forgetRemoteHelperTab(id)
    plugIn(true, KEEPS)
    logs = []
    const nodePty = spawnSsh(id, PERSISTENT, { configId })
    const underTmux = logs.some((l) => l.includes(ROUTE_WHY.configUnderTmux))
    forgetRemoteHelperTab(id)
    return { nodePty, underTmux }
  }

  // 2.1.3-beta.38 (the remote cutover): this was a Terminal only tab on the usual path through a shape on the NOT-YET list, as the switch off put it there until then.
  // 2.1.3-beta.39 (lane LEG39, PR 2 and PR 5): no Terminal only tab takes the usual path for its own shape now (a post-connect command on fish and a password the app's
  // askpass cannot run are lifted), so the tab that is not started (a saved password with no sign-in the app can run) is what is checked: it still puts its config under tmux for no other tab.
  it('a Terminal only tab of an SSH Persistent config that starts nothing (a saved password the app cannot sign in with) puts its config under tmux for no other tab', () => {
    const id = 'route-plain-usual'
    forgetRemoteHelperTab(id)
    plugIn(true, KEEPS)
    expect(spawnSsh(id, { ...PERSISTENT, password: 'pw' }, { shellOnly: true, configId: 'cfg-plain-usual' }), 'nothing reached node-pty').toBeNull()
    expect(claudeTabOf('cfg-plain-usual', 'route-plain-usual-cc')).toEqual({ nodePty: null, underTmux: false })
    forgetRemoteHelperTab(id)
  })

  it('a restored plain tab the restore named under tmux (noteRestoredRemoteTabs) holds its config there no more once it starts through the helper', async () => {
    const id = 'route-plain-restored'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id, tmuxConfigId: 'cfg-plain-restored' }])
    // 2.1.3-beta.39 (lane LEG39, PR 1): the restore's word holds no new tab of the config to the usual path (only the restored tab itself attaches, by its own id).
    expect(claudeTabOf('cfg-plain-restored', 'route-plain-restored-before').underTmux).toBe(false)
    store = mkdtempSync(join(tmpdir(), 'rh-plain-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, KEEPS)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    captured = null
    spawnPty(win, id, { ssh: PERSISTENT, cols: 100, rows: 30, shellOnly: true, configId: 'cfg-plain-restored' })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(claudeTabOf('cfg-plain-restored', 'route-plain-restored-cc')).toEqual({ nodePty: null, underTmux: false })
    killPty(id)
    await until(() => holder.ended)
    forgetRemoteHelperTab(id)
  })
})

describe('pty-manager.ts: one entry, at the top of the SSH branch, and the cap', () => {
  const src = readFileSync(resolve(__dirname, '../../../src/main/pty-manager.ts'), 'utf8').replace(/\r\n/g, '\n')

  // 2.1.3-beta.25 plan phase 2: the branch no longer
  // refuses Codex before it asks; a Codex tab the helper did not answer (it
  // answers every one: pty-manager-route-codex.test.ts) stops right after, so
  // nothing of the usual path ever runs for it.
  it('asks remoteHelperPty once, first in the branch, and stops a Codex tab right after, before anything of the usual path', () => {
    expect(src.match(/remoteHelperPty\(/g)).toHaveLength(1)
    const branch = src.indexOf('  sshBranch: if (options?.ssh) {\n')
    const ask = src.indexOf('    const viaHelper = remoteHelperPty(win, sessionId, options, cols, rows)\n    if (viaHelper) { ptyProcess = viaHelper; break sshBranch }\n', branch)
    const stop = src.indexOf("    if ((options?.provider ?? 'claude') === 'codex') throw new Error('Codex runs on other machines through the session helper only; it was not started.')\n", branch)
    const usual = src.indexOf('    const sshBin = sshProgram()', branch)
    expect(branch).toBeGreaterThan(0)
    expect(ask).toBeGreaterThan(branch)
    expect(src.slice(branch, ask)).not.toMatch(/codex/i)
    expect(stop).toBeGreaterThan(ask)
    expect(usual).toBeGreaterThan(stop)
    expect(src.match(/break sshBranch/g)).toHaveLength(1)
    expect(src).not.toContain('Switch the session to local or pick the Claude provider.')
  })

  it('is at or under its cap (PTY_MANAGER_LINE_CAP in scripts/ci/pr-numbers.mjs, the one source of the number)', () => {
    expect(countLines(src)).toBeLessThanOrEqual(PTY_MANAGER_LINE_CAP)
  })
})

// 2.1.3-beta.39 (containers under machines, PR 2): a tab of a config that runs in a container, a
// Terminal only tab and a Claude Code tab alike, through the session helper placed in the container.
// The app's own composition from the route to the launch, against a fake ssh that answers each fixed
// script as the machine and the container would: nothing is placed on the machine for it, every
// exec after the machine's read of the container is the engine's exec by the container's id, the
// helper's folder in the container is removed when the tab's session ends, and a container that
// cannot run it says its state on the tab. The scripts' own run on sh, in a real container, is the
// remote helper e2e job's.
describe('2.1.3-beta.39: a tab in a container, through the session helper placed in it', () => {
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

  const BOX_ID = 'ab'.repeat(32)
  const BOX_SECRET = 'correct horse battery'
  const ROW = hostHelperRow('Linux', 'x86_64')!
  const BOX_HELPER = { id: ROW.id, path: ROW.path, file: '/x/aicc-helper', version: '0.1.0', sha256: SHA, size: 5, folder: `0.1.0-${SHA.slice(0, 12)}` }
  const IN_A_BOX: Partial<SSHOptions> = { runtime: { type: 'container', engine: 'podman', container: 'dev-box', containerDir: '/work' } }

  interface Box { state: string; placed: boolean; sessions: number; need: 'plain' | 'n' | 'stdin'; removed: boolean; noCli?: boolean }

  /** One tab against a machine that holds a container, and a container that holds the helper's holder. */
  async function startInBox(id: string, tab: SSHOptions, o: { box?: Partial<Box>; shellOnly?: boolean; model?: string; entries?: unknown; step?: true } = {}) {
    store = mkdtempSync(join(tmpdir(), 'rh-box-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    // 2.1.3-beta.39 (lane CPC39): the machine's own holder for the config's command, a step session of its own (`<tab id>:step`).
    const step = o.step ? new FakeHolder(remoteSessionId(stepPtyId(id)), stepPtyId(id), store) : undefined
    const box: Box = { state: 'running', placed: false, sessions: 0, need: 'plain', removed: false, ...o.box }
    const machine = { findByTarget: () => MACHINE, get: () => MACHINE, installId: () => 'f'.repeat(32), containerDeps: () => ({ runner: ssh, installId: () => 'f'.repeat(32), bundled: async () => ({ ok: true as const, helpers: [BOX_HELPER] }), log: (m: string) => logs.push(m), readFile: async () => Buffer.from('12345'), sleep: async () => {} }) } as unknown as RemoteMachines
    plugIn(true, MACHINE, { settings: () => ({ theme: 'light' }), machines: machine })
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'container') {
          if (box.need === 'stdin' && c.stdin.toString().split('\n')[0] !== BOX_SECRET) return { stdout: `AICC-RESULT ${n} end refused no-sudo\n` }
          return box.state === 'gone' ? { stdout: `AICC-RESULT ${n} end refused no-container\n` } : { stdout: result(n, { id: BOX_ID, state: box.state, platform: 'linux', sudo: box.need, mac: '0' }) }
        }
        // The step's own hold, on the machine (CPC39); everything else the tab asks of a machine reaches the container: a machine's own exec here would be a bug.
        if (!c.container && step && c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...step.record(), endpoint: `/tmp/aicc-0/${step.sid}-0123456789abcdef.sock` })}\n` }
        if (!c.container) return { code: 1, stderr: 'an exec on the machine itself' }
        switch (c.script) {
          case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', home: '/root', shell: '/bin/bash', path: '/usr/bin:/bin', 'il-path': '/usr/bin:/bin', ...(box.noCli ? {} : { 'il-claude': '/usr/local/bin/claude' }) }) }
          case 'version': return { stdout: box.placed ? `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` : `AICC-HASH ${n} missing\n` }
          case 'install': return { stdout: result(n, { hash: SHA }) }
          case 'commit': box.placed = true; return { stdout: result(n, {}) }
          case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} ${JSON.stringify({ ok: true, checks: [{ name: 'a', ok: true }] })}\n` }
          case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
          case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: Array.from({ length: box.sessions }, (_, i) => ({ sid: `s${i}` })), removed: 0, skipped: 0 })}\n` }
          case 'remove': box.placed = false; box.removed = true; return { stdout: result(n, {}) }
          case 'hold': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-0/${holder.sid}-0123456789abcdef.sock` })}\n` }
          case 'reads': case 'files': case 'field': return { stdout: result(n, {}) }
          default: return { code: 1 }
        }
      },
      bridge: (call) => (step && call.container === undefined ? step.connect() : holder.connect()),
    }
    const sent: Array<[string, unknown]> = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: tab, cols: 100, rows: 30, ...(o.shellOnly ? { shellOnly: true } : {}), ...(o.model ? { model: o.model } : {}) })
    return { holder, box, sent, step }
  }
  const launchOf = (h: FakeHolder): { argv: string[]; cwd: string; env: Record<string, string> } => h.launch as { argv: string[]; cwd: string; env: Record<string, string> }
  const shown = (sent: Array<[string, unknown]>, id: string): string => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')

  it('a Terminal only tab: the helper is placed in the container, its login shell runs there in the config\'s folder, no line about leaving; nothing is run on the machine but the read of the container', async () => {
    const id = 'route-box-shell'
    const { holder, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX }, { shellOnly: true })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(captured).toBeNull()
    const launch = launchOf(holder)
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    expect(launch.cwd).toBe('/work')
    // No command of the config's own (a config with one runs it on the machine first, as a step: the rows below), and no "Back on the machine" text.
    expect(launch.env[POST_CONNECT_ENV]).toBeUndefined()
    expect(JSON.stringify(launch)).not.toContain('Back on the machine')
    // The machine ran one thing, the read of the container; every other exec is the engine's by the container's id.
    const calls = ssh.calls
    expect(calls[0].script).toBe('container')
    expect(calls[0].container).toBeUndefined()
    expect(calls.slice(1).every((c) => c.container?.id === BOX_ID && c.container.engine === 'podman' && c.container.sudo === 'plain')).toBe(true)
    expect(calls.slice(1).every((c) => !c.command?.includes('dev-box') && !c.values.some((v) => v.includes('dev-box')))).toBe(true)
    expect(ssh.scripts().filter((s) => s === 'container')).toHaveLength(1)
    expect(ssh.scripts().slice(0, 7)).toEqual(['container', 'probe', 'version', 'install', 'commit', 'version', 'selftest'])
    expect(ssh.scripts()).toContain('hold')
    expect(ssh.scripts()).toContain('bridge')
    // No account, no session files, no host reads for a container tab.
    expect(ssh.scripts().filter((s) => ['accounts', 'account', 'reads', 'files', 'field'].includes(s))).toEqual([])
    expect(box.placed).toBe(true)
    expect(logs.some((l) => l.includes('a tab opens container dev-box'))).toBe(true)
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: a Terminal only tab in container dev-box through the session helper`))).toBe(true)
    expect(isRemoteHelperTab(id)).toBe(true)
    killPty(id)
    await until(() => holder.ended)
  })

  it('the tab\'s end removes the helper\'s folder from the container: `list` says none is left, then the folder goes', async () => {
    const id = 'route-box-end'
    const { holder, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX }, { shellOnly: true })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(box.placed).toBe(true)
    killPty(id)
    await until(() => holder.ended)
    await until(() => box.removed)
    const after = ssh.scripts().slice(ssh.scripts().lastIndexOf('bridge'))
    expect(after.slice(-2)).toEqual(['list', 'remove'])
    expect(box.placed).toBe(false)
    expect(logs.some((l) => l.includes('removed the session helper\'s folder from container dev-box'))).toBe(true)
  })

  it('a Claude Code tab: its CLI is the container\'s, started by the helper placed in it, in the config\'s folder; no host reads, no account, no session folder written on the machine', async () => {
    const id = 'route-box-cli'
    const { holder } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, remotePath: '/work' }, { model: 'opus' })
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = launchOf(holder)
    expect(launch.cwd).toBe('/work')
    // The container's own Claude Code, behind its login shell's PATH wrapper, and its session's folder is the container's own, under the container's home.
    expect(launch.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', expect.stringContaining('exec "$0"'), '/usr/local/bin/claude'])
    expect(launch.argv[5]).toMatch(new RegExp(`^/root/\\.aicc/${containerDidOf(MACHINE.did, 'dev-box')}/sessions/`))
    expect(launch.argv).toContain('opus')
    // Its session files are written into the container, and removed with its session.
    expect(ssh.scripts()).toContain('files')
    expect(ssh.calls.filter((c) => c.script === 'files').every((c) => c.container?.id === BOX_ID)).toBe(true)
    // Every exec after the machine's one read of the container is the container's: the host's own settings are never read for it.
    expect(ssh.calls.filter((c) => c.container === undefined).map((c) => c.script)).toEqual(['container'])
    expect(ssh.scripts()[0]).toBe('container')
    expect(ssh.calls.slice(1).every((c) => c.container?.id === BOX_ID)).toBe(true)
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper on ops@rocky.lan:22`) && l.includes(', in container dev-box,'))).toBe(true)
    killPty(id)
    await until(() => holder.ended)
  })

  it('a container the helper cannot start in says its state on the tab and starts nothing: Stopped, with Retry', async () => {
    const id = 'route-box-stopped'
    const { holder, sent } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX }, { shellOnly: true, box: { state: 'exited' } })
    await until(() => shown(sent, id).includes('Stopped'))
    expect(shown(sent, id)).toContain('Stopped: Retry')
    expect(ssh.scripts()).toEqual(['container'])
    expect(holder.attached).toBeNull()
    expect(sent.some(([ch, d]) => ch === `pty:usualPathNote:${id}` || String(d).startsWith('containerStopped:'))).toBe(true)
    expect(logs.some((l) => l.includes(`${id}: nothing started, because its container is exited`))).toBe(true)
    killPty(id)
  })

  it('a container its machine has none of says Not found, and one that needs a sudo password that is not saved says Needs sudo password, with Edit config', async () => {
    const one = 'route-box-gone'
    const gone = await startInBox(one, { ...SSH_TAB, ...IN_A_BOX }, { shellOnly: true, box: { state: 'gone' } })
    await until(() => shown(gone.sent, one).includes('Not found'))
    expect(shown(gone.sent, one)).toContain('Not found: Edit config')
    killPty(one)
    rmSync(store, { recursive: true, force: true })
    const two = 'route-box-noengine'
    const noengine = await startInBox(two, { ...SSH_TAB, runtime: { type: 'container', container: 'dev-box', sudo: true } }, { shellOnly: true, box: { need: 'stdin' } })
    await until(() => shown(noengine.sent, two).includes('Needs sudo password'))
    expect(shown(noengine.sent, two)).toContain('Needs sudo password: Edit config')
    killPty(two)
  })

  // 2.1.3-beta.39 (lane CPC39): a container config's own command runs on the MACHINE first, as a one-shot step session of the
  // session helper (the step's own holder, sid of `<tab id>:step`); only exit status 0 lets the tab enter the container. The
  // machine's helper runs the step (hold, bridge); nothing is read of the container until it ends well.
  const CMD = 'cd /srv && docker compose up -d'
  const stepOf = (h: FakeHolder | undefined): FakeHolder => { if (!h) throw new Error('no step holder'); return h }

  it('ORDER: a container config with a command of its own runs it on the machine first, as a step of its own, and reads and enters the container only once it ended with status 0', async () => {
    const id = 'route-box-step'
    const { holder, step: stepHolder, sent, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, postCommand: CMD }, { shellOnly: true, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    // The step is the machine's shell with the command in the variable, in the machine's own home; the container is not read, placed or entered.
    const stepLaunch = launchOf(step)
    expect(stepLaunch.argv).toEqual(['/bin/bash', '-il', '-c', MACHINE_STEP_WRAPPER, '/bin/bash'])
    expect(stepLaunch.env[POST_CONNECT_ENV]).toBe(CMD)
    expect(stepLaunch.cwd).toBe('/home/ops')
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    expect(ssh.calls.every((c) => c.container === undefined)).toBe(true)
    expect(holder.attached).toBeNull()
    expect(box.placed).toBe(false)
    expect(logs.some((l) => l.includes('a tab opens container'))).toBe(false)
    // What the step prints is the tab's output, and what is typed meanwhile reaches the step.
    step.output('Starting web\r\n')
    await until(() => shown(sent, id).includes('Starting web'))
    writePty(id, 'y\r')
    await until(() => step.input.length > 0)
    expect(Buffer.concat(step.input).toString()).toContain('y\r')
    expect(holder.input).toEqual([])
    // Status 0: the container is read, placed and entered, and its launch carries no command (it ran on the machine).
    step.exitChild(0)
    await until(() => holder.attached !== null && holder.launch !== null)
    const scripts = ssh.scripts()
    expect(scripts.slice(0, 3)).toEqual(['hold', 'bridge', 'container'])
    expect(scripts.indexOf('container')).toBeGreaterThan(scripts.indexOf('bridge'))
    expect(scripts.filter((s) => s === 'container')).toHaveLength(1)
    expect(ssh.calls.filter((c) => c.container === undefined).map((c) => c.script)).toEqual(['hold', 'bridge', 'container'])
    const launch = launchOf(holder)
    expect(launch.argv).toEqual(['/bin/bash', '-il'])
    expect(launch.cwd).toBe('/work')
    expect(launch.env[POST_CONNECT_ENV]).toBeUndefined()
    expect(JSON.stringify(launch)).not.toContain('docker compose')
    expect(box.placed).toBe(true)
    expect(logs).toContain(`[remote-helper] ${id}: its post-connect command ended on the machine with exit status 0`)
    const ended = logs.findIndex((l) => l.includes('its post-connect command ended on the machine'))
    const opened = logs.findIndex((l) => l.includes('a tab opens container dev-box'))
    expect(ended).toBeGreaterThanOrEqual(0)
    expect(opened).toBeGreaterThan(ended)
    expect(isRemoteHelperTab(id)).toBe(true)
    // Input after the step reaches the container, and the step's holder has ended by itself.
    writePty(id, 'ls\r')
    await until(() => holder.input.length > 0)
    killPty(id)
    await until(() => holder.ended)
  })

  it.each([
    ['exit status 3', 3, 'ended with exit status 3 on the machine'],
    ['exit status 1', 1, 'ended with exit status 1 on the machine'],
    ['Ctrl-C (130)', 130, 'was stopped (Ctrl-C) on the machine'],
  ] as const)('FAILURE, %s: Command failed with a Retry, the container is never read or entered, no shell of the machine opens, and the log says why', async (_name, code, words) => {
    const id = `route-box-fail-${code}`
    const { holder, step: stepHolder, sent, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, postCommand: 'exit 3' }, { shellOnly: true, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    step.output('step output stays above\r\n')
    step.exitChild(code)
    await until(() => shown(sent, id).includes('Command failed'))
    expect(shown(sent, id)).toContain('step output stays above')
    expect(shown(sent, id)).toContain('Command failed: Retry')
    // Nothing of the container was read, placed or entered; the machine ran the step's hold and bridge only.
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    expect(holder.attached).toBeNull()
    expect(box.placed).toBe(false)
    const note = String(sent.find(([ch]) => ch === `pty:usualPathNote:${id}`)?.[1] ?? '')
    expect(note).toMatch(/^containerCommandFailed: /)
    expect(logs).toContain(`[remote-helper] ${id}: its post-connect command ended on the machine with exit status ${code}`)
    expect(logs.some((l) => l.includes(`${id}: nothing started, because its config's post-connect command ${words}, so nothing was started in its container`))).toBe(true)
    expect(logs.some((l) => l.includes('a tab opens container'))).toBe(false)
    killPty(id)
  })

  it('FAILURE, an exit with no status: fail closed, the same state, nothing entered', async () => {
    const id = 'route-box-fail-nocode'
    const { holder, step: stepHolder, sent } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, postCommand: CMD }, { shellOnly: true, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    // The holder's exit frame carries no status (the program was killed by a signal the holder could not read).
    step.attached?.sendJson({ t: 'term.exit' })
    await until(() => shown(sent, id).includes('Command failed'))
    expect(shown(sent, id)).toContain('Command failed: Retry')
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    expect(holder.attached).toBeNull()
    expect(logs.some((l) => l.includes(`${id}: nothing started, because its config's post-connect command ended on the machine with no exit status, so nothing was started in its container`))).toBe(true)
    killPty(id)
  })

  // The lost link (its back-off runs about 95 s here) is read in machine-step-phase.test.ts with a short back-off.

  it('CLOSED during the step: the step is ended on the machine, nothing of the container is read, and no state is left', async () => {
    const id = 'route-box-step-closed'
    const { holder, step: stepHolder, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, postCommand: CMD }, { shellOnly: true, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    killPty(id)
    await until(() => step.ended)
    expect(ssh.scripts()).not.toContain('container')
    expect(holder.attached).toBeNull()
    expect(box.placed).toBe(false)
    expect(logs.some((l) => l.includes('a tab opens container'))).toBe(false)
  })

  it('a Claude Code tab: the same step first (the command on the machine), then the container\'s own Claude Code, its launch with no command', async () => {
    const id = 'route-box-step-cli'
    const { holder, step: stepHolder } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, remotePath: '/work', postCommand: CMD }, { step: true, model: 'opus' })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    expect(launchOf(step).argv).toEqual(['/bin/bash', '-il', '-c', MACHINE_STEP_WRAPPER, '/bin/bash'])
    expect(holder.attached).toBeNull()
    step.exitChild(0)
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = launchOf(holder)
    expect(launch.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', expect.stringContaining('exec "$0"'), '/usr/local/bin/claude'])
    expect(launch.env[POST_CONNECT_ENV]).toBeUndefined()
    expect(JSON.stringify(launch)).not.toContain('docker compose')
    killPty(id)
    await until(() => holder.ended)
  })

  it('a 2.1.2 docker exec line is the way in and is no command of its own: no step runs, and the route log does not claim one', async () => {
    const id = 'route-box-line'
    const { holder, step } = await startInBox(id, { ...SSH_TAB, postCommand: 'docker exec -it dev-box bash' }, { step: true })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.scripts()[0]).toBe('container')
    expect(step?.attached).toBeNull()
    const route = logs.find((l) => l.startsWith(`[remote-helper] ${id}: through the session helper`) && l.includes(', in container dev-box,'))
    expect(route).toBeDefined()
    expect(route).not.toMatch(/post-connect command/)
    expect(route).not.toMatch(/step of its own/)
    expect(logs.some((l) => l.includes('post-connect command ended on the machine'))).toBe(false)
    killPty(id)
    await until(() => holder.ended)
  })

  it('SUDO, a Claude Code tab: the CLI start\'s step carries no password or sudo variable either; the engine\'s exec reads the password first, once the step ended with 0', async () => {
    const id = 'route-box-step-cli-sudo'
    const { holder, step: stepHolder } = await startInBox(id, { ...SSH_TAB, runtime: { type: 'container', container: 'dev-box', sudo: true }, remotePath: '/work', sudoPassword: BOX_SECRET, postCommand: 'sudo -v && cd /srv' }, { model: 'opus', box: { need: 'stdin' }, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    const stepLaunch = launchOf(step)
    expect(JSON.stringify(stepLaunch)).not.toContain(BOX_SECRET)
    expect(Object.keys(stepLaunch.env).filter((k) => k.startsWith('AICC_SUDO_') || k === 'SUDO_ASKPASS')).toEqual([])
    expect(step.attached?.ackedCaps).not.toContain('sudo')
    expect(stepLaunch.env[POST_CONNECT_ENV]).toBe('sudo -v && cd /srv')
    for (const c of ssh.calls) {
      expect(c.stdin.toString()).not.toContain(BOX_SECRET)
      expect(c.command ?? '').not.toContain(BOX_SECRET)
      expect(c.args.join(' ')).not.toContain(BOX_SECRET)
      expect(JSON.stringify(c.env ?? {})).not.toContain(BOX_SECRET)
    }
    expect(holder.attached).toBeNull()
    step.exitChild(0)
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.calls.find((c) => c.script === 'container')?.stdin.toString()).toBe(`${BOX_SECRET}\n`)
    const firstContainer = ssh.calls.findIndex((c) => c.script === 'container')
    for (const c of ssh.calls.slice(0, firstContainer)) expect(c.stdin.toString()).not.toContain(BOX_SECRET)
    expect(JSON.stringify(launchOf(holder))).not.toContain(BOX_SECRET)
    expect(logs.join('\n')).not.toContain(BOX_SECRET)
    killPty(id)
    await until(() => holder.ended)
  })

  it('a config with no command of its own has no step: the container is read first, as before', async () => {
    const id = 'route-box-no-step'
    const { holder, step } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX, postCommand: '  ' }, { shellOnly: true, step: true })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.scripts()[0]).toBe('container')
    expect(step?.attached).toBeNull()
    expect(logs.some((l) => l.includes('post-connect command ended on the machine'))).toBe(false)
    killPty(id)
    await until(() => holder.ended)
  })

  it('SUDO: the saved sudo password never reaches the step (no argv, environment, line, file, input or variable of it); the engine\'s exec reads it as the first line of its input, once the step ended with 0', async () => {
    const id = 'route-box-step-sudo'
    const { holder, step: stepHolder } = await startInBox(id, { ...SSH_TAB, runtime: { type: 'container', container: 'dev-box', sudo: true }, sudoPassword: BOX_SECRET, postCommand: 'sudo -v && cd /srv' }, { shellOnly: true, box: { need: 'stdin' }, step: true })
    const step = stepOf(stepHolder)
    await until(() => step.attached !== null && step.launch !== null)
    const stepLaunch = launchOf(step)
    // The step has no sudo answer of its own: no token, no askpass, no variable; the holder is not offered the capability.
    expect(JSON.stringify(stepLaunch)).not.toContain(BOX_SECRET)
    expect(Object.keys(stepLaunch.env).filter((k) => k.startsWith('AICC_SUDO_') || k === 'SUDO_ASKPASS')).toEqual([])
    expect(step.attached?.ackedCaps).not.toContain('sudo')
    expect((stepLaunch as { files?: unknown }).files ?? []).toEqual([])
    expect(stepLaunch.env[POST_CONNECT_ENV]).toBe('sudo -v && cd /srv')
    // Every exec made so far (the machine's own hold and bridge) carries neither the password nor a line of it.
    for (const c of ssh.calls) {
      expect(c.stdin.toString()).not.toContain(BOX_SECRET)
      expect(c.command ?? '').not.toContain(BOX_SECRET)
      expect(c.args.join(' ')).not.toContain(BOX_SECRET)
      expect(JSON.stringify(c.env ?? {})).not.toContain(BOX_SECRET)
    }
    expect(holder.attached).toBeNull()
    step.exitChild(0)
    await until(() => holder.attached !== null && holder.launch !== null)
    // The engine ran under sudo -S by the saved password: the first line of the `container` exec's input, then each exec after it.
    const containerCall = ssh.calls.find((c) => c.script === 'container')
    expect(containerCall?.stdin.toString()).toBe(`${BOX_SECRET}\n`)
    for (const c of ssh.calls.filter((x) => x.container !== undefined && x.script !== 'bridge')) expect(c.stdin.toString().startsWith(`${BOX_SECRET}\n`)).toBe(true)
    // And only those: the step's own execs (before the container's read) never held it.
    const firstContainer = ssh.calls.findIndex((c) => c.script === 'container')
    for (const c of ssh.calls.slice(0, firstContainer)) expect(c.stdin.toString()).not.toContain(BOX_SECRET)
    expect(JSON.stringify(launchOf(holder))).not.toContain(BOX_SECRET)
    expect(logs.join('\n')).not.toContain(BOX_SECRET)
    killPty(id)
    await until(() => holder.ended)
  })

  it('the saved sudo password is the engine\'s: it reaches the machine\'s sudo as the first line of an exec\'s input, and never the container, a launch, an argv or the log; the tab gets no sudo answer of its own', async () => {
    const id = 'route-box-sudo'
    const { holder } = await startInBox(id, { ...SSH_TAB, runtime: { type: 'container', container: 'dev-box', sudo: true }, sudoPassword: BOX_SECRET }, { shellOnly: true, box: { need: 'stdin' } })
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = launchOf(holder)
    // The engine ran under sudo -S, by the password the config saved; each exec of the container read it first.
    expect(ssh.calls[0].stdin.toString()).toBe(`${BOX_SECRET}\n`)
    for (const c of ssh.calls.slice(1)) {
      expect(c.container?.sudo).toBe('stdin')
      // (The bridge's input is a stream; the fake ssh models sudo reading its first line off it.)
      if (c.script !== 'bridge') expect(c.stdin.toString().startsWith(`${BOX_SECRET}\n`)).toBe(true)
    }
    // The container's shell has no answer made for its sudo: none of sudo's variables, no sudo capability.
    expect(Object.keys(launch.env).filter((k) => k.startsWith('AICC_SUDO_'))).toEqual([])
    expect(holder.attached?.ackedCaps).not.toContain('sudo')
    expect(JSON.stringify(launch)).not.toContain(BOX_SECRET)
    expect(logs.join('\n')).not.toContain(BOX_SECRET)
    expect(ssh.calls.map((c) => c.command ?? '').join('\n')).not.toContain(BOX_SECRET)
    expect(logs.some((l) => l.includes('sudo answered with its saved sudo password'))).toBe(false)
    killPty(id)
    await until(() => holder.ended)
  })

  it('a Claude Code tab with the saved sudo password: the engine\'s alone; the container\'s launch has no sudo answer and no variable of it', async () => {
    const id = 'route-box-cli-sudo'
    const { holder } = await startInBox(id, { ...SSH_TAB, runtime: { type: 'container', container: 'dev-box', sudo: true }, sudoPassword: BOX_SECRET }, { box: { need: 'stdin' } })
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = launchOf(holder)
    expect(Object.keys(launch.env).filter((k) => k.startsWith('AICC_SUDO_') || k === 'SUDO_ASKPASS')).toEqual([])
    expect(holder.attached?.ackedCaps).not.toContain('sudo')
    expect(JSON.stringify(launch)).not.toContain(BOX_SECRET)
    expect(logs.join('\n')).not.toContain(BOX_SECRET)
    expect(ssh.calls[0].stdin.toString()).toBe(`${BOX_SECRET}\n`)
    expect(ssh.calls.slice(1).every((c) => c.container?.sudo === 'stdin')).toBe(true)
    killPty(id)
    await until(() => holder.ended)
  })

  it('a Claude Code tab in a container that has no Claude Code says so, naming the container: Not supported, nothing started, the helper taken out again', async () => {
    const id = 'route-box-nocli'
    const { holder, sent, box } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX }, { box: { noCli: true } })
    await until(() => shown(sent, id).includes('Not supported'))
    // The container's own CLI is the container's to install: no machine named, no Check to press (it would mend nothing).
    expect(shown(sent, id)).not.toMatch(/Check|its machine/)
    const note = String(sent.find(([ch]) => ch === `pty:usualPathNote:${id}`)?.[1] ?? '')
    expect(note).toMatch(/^containerNotSupported: /)
    expect(note).toMatch(/Claude Code/)
    expect(note).toMatch(/container/)
    expect(note).not.toMatch(/last Check|on its machine/)
    expect(logs.some((l) => l.includes(`${id}: nothing started, because`) && l.includes('Claude Code'))).toBe(true)
    expect(holder.attached).toBeNull()
    // The helper placed for the tab goes with it.
    await until(() => box.removed)
    killPty(id)
  })

  it('a program update asked of a container tab is refused, saying why: the CLI is the container\'s to install, and nothing is run on the machine', async () => {
    const id = 'route-box-update'
    const { holder } = await startInBox(id, { ...SSH_TAB, ...IN_A_BOX })
    await until(() => holder.attached !== null && holder.launch !== null)
    const before = ssh.calls.length
    const r = await updateRemoteProgram(id, 'claude', undefined, '2.1.0')
    expect(r).toMatchObject({ ok: false, reason: 'In a container' })
    expect(ssh.calls.length).toBe(before)
    expect(ssh.calls.filter((c) => c.container === undefined).map((c) => c.script)).toEqual(['container'])
    killPty(id)
    await until(() => holder.ended)
  })

  it('a partner terminal beside a container tab stays on the machine: its block names no container, so the machine\'s own login shell runs and no read of a container is made', async () => {
    const id = 'route-box-s1-partner'
    store = mkdtempSync(join(tmpdir(), 'rh-box-'))
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(true, MACHINE)
    ssh.host = {
      answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` } : { code: 1 }),
      bridge: () => holder.connect(),
    }
    spawnPty(win, id, { ssh: partnerSshOf({ ...SSH_TAB, ...IN_A_BOX, postCommand: 'cd /srv' }) as SSHOptions, cols: 100, rows: 30, shellOnly: true })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    expect(ssh.calls.every((c) => c.container === undefined)).toBe(true)
    expect(launchOf(holder).argv).toEqual(['/bin/bash', '-il'])
    killPty(id)
    await until(() => holder.ended)
  })
})
