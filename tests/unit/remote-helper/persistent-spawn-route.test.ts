/**
 * An SSH Persistent tab in the PTY manager's SSH branch (plan 2.1.3-beta.19
 * section 1.2; D13), with node-pty's spawn captured as
 * pty-manager-route.test.ts captures it:
 *
 * - switch on, a new SSH Persistent tab on a machine whose logind does not
 *   end processes at logout goes through the helper, kept until it is ended;
 * - 2.1.3-beta.39 (lane LEG39, PR 1): a restored SSH Persistent tab with no
 *   mark, and a tab whose own session is in the left-running registry, go
 *   through the helper, not kept, to attach to their session under tmux
 *   (tmux-reattach-tab.test.ts has the launch and the mark); their Restart
 *   starts them new, kept; the usual path (node-pty with exactly the
 *   arguments it gets with no remote helper) is for a NOT-YET shape only;
 * - a marked tab with another helper, a failed Check or the switch off starts
 *   nothing: no node-pty (no tmux), no hold, and its note says the step;
 * - switch off: for every unmarked config, plain and persistent, node-pty
 *   gets cc36c7f3's file, argv and options (those it gets with no remote
 *   helper), and no ssh exec runs.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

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
// Lane L8 part 1's fix round: the Windows table, less the scripts a test
// names in `table.lacking` (a table without them, as an earlier build's).
const table = vi.hoisted(() => ({ lacking: new Set<string>() }))
vi.mock('../../../src/main/remote-helper/scripts-windows', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/scripts-windows')>()
  return { ...real, hasWindowsScript: (n: Parameters<typeof real.hasWindowsScript>[0]) => !table.lacking.has(n) && real.hasWindowsScript(n) }
})

import type { SessionProvider } from '../../../src/main/providers/types'
import { spawnPty } from '../../../src/main/pty-manager'
import { registerProvider } from '../../../src/main/providers'
import { setRemoteHelperDeps, forgetRemoteHelperTab, noteRestoredRemoteTabs, isRemoteHelperTab, readRemoteAccounts, remoteAccountsState, signOutRemoteAccount, adoptRemoteAccounts, WINDOWS_LAUNCH_LATER_STEP } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { ROUTE_WHY, MARKED_STEP, HELPER_ONLY_STEP, PASSWORD_SIGN_IN_ABSENT } from '../../../src/main/remote-helper/route'
import { routeStateLine } from '../../../src/shared/remote-machines'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import type { DetachedRemote } from '../../../src/shared/types'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { restoreUsualPaths, takeTheUsualPath } from './old-path-seam'
import { FakeSsh } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const fakeProvider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, getSshSettingsPath: () => '', getSshMcpConfigPath: () => '', configureRemoteSettings: () => '',
  remoteLaunch: claudeRemoteLaunch,
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

let shown = new Map<string, string>()
const win = { webContents: { send(ch: string, d: unknown) { const m = /^pty:data:(.+)$/.exec(ch); if (m) shown.set(m[1], (shown.get(m[1]) ?? '') + String(d)) } }, isDestroyed: () => false } as never

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'ubuntu.lan', port: 22, user: 'ops', label: 'Ubuntu', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const PERSISTENT: SSHOptions = { host: 'ubuntu.lan', port: 22, username: 'ops', remotePath: '~' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }

let logs: string[] = []
let ssh: FakeSsh
let registry: DetachedRemote[] = []

// Its first argument is the remote sessions switch's old place: nothing reads it since 2.1.3-beta.38 (no switch).
function plugIn(_switchOn: boolean, machine: RemoteMachineRecord = MACHINE, runner?: FakeSsh): void {
  ssh = runner ?? new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    registry: () => registry,
  })
}

function spawnSsh(id: string, s: SSHOptions, extra: Record<string, unknown> = {}) {
  captured = null
  try {
    spawnPty(win, id, { ssh: s, cols: 100, rows: 30, ...extra })
  } catch (err) {
    if ((err as Error).message !== '__spawn_captured__') throw err
  }
  return captured
}

/** What node-pty gets for this tab with no remote helper at all. */
function usualOf(id: string, s: SSHOptions, extra: Record<string, unknown> = {}) {
  setRemoteHelperDeps(null)
  const before = spawnSsh(id, s, extra)
  expect(before, 'the usual path reached node-pty').not.toBeNull()
  return before
}

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const tmuxEntry = (o: Partial<DetachedRemote>): DetachedRemote => ({ sessionId: 'left-1', configId: 'cfg-ubuntu', host: 'ubuntu.lan', username: 'ops', remotePath: '~', port: 22, mux: 'tmux', label: 'Ubuntu', detachedAt: 1, ...o })

beforeEach(() => {
  logs = []
  shown = new Map()
  registry = []
  registerProvider(fakeProvider)
})
afterEach(() => setRemoteHelperDeps(null))

describe('switch on: an SSH Persistent tab', () => {
  it('a new one goes through the helper, kept until it is ended: no node-pty, a hold of the until-ended kind', async () => {
    forgetRemoteHelperTab('psr-new')
    plugIn(true)
    ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: `AICC-RESULT ${c.values[0]} end ok\n` } : { code: 255, stderr: 'Connection refused' }) }
    expect(spawnSsh('psr-new', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    await until(() => ssh.calls.some((c) => c.script === 'hold'))
    expect(ssh.calls.find((c) => c.script === 'hold')!.values.at(-1)).toBe('until-ended')
    expect(isRemoteHelperTab('psr-new')).toBe(true)
    forgetRemoteHelperTab('psr-new')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux is attached to by the
  // helper (tmux-reattach.ts), not kept: the away clock, its tmux session its own.
  /** The host that answers the start as far as the hold: its kind is what the hold asks for. */
  const holdKind = async (): Promise<string> => {
    await until(() => ssh.calls.some((c) => c.script === 'hold'))
    return ssh.calls.find((c) => c.script === 'hold')!.values.at(-1)!
  }
  const answers = (): void => { ssh.host = { answer: (c) => (c.script === 'reads' ? { stdout: `AICC-RESULT ${c.values[0]} end ok\n` } : { code: 255, stderr: 'Connection refused' }) } }

  it('a restored one with no mark goes through the helper, not kept, to attach to its session under tmux; its Restart starts it new, kept', async () => {
    forgetRemoteHelperTab('psr-restored')
    plugIn(true)
    answers()
    noteRestoredRemoteTabs([{ id: 'psr-restored' }])
    try {
      expect(spawnSsh('psr-restored', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
      expect(await holdKind()).toBe('away')
      expect(logs.some((l) => l.startsWith('[remote-helper] psr-restored: through the session helper') && l.includes('attaches to its session under tmux'))).toBe(true)
      expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
      // Its Restart: a new start through the helper, kept as a new tab is; it never attaches.
      forgetRemoteHelperTab('psr-restored', true)
      ssh.calls.length = 0
      logs = []
      expect(spawnSsh('psr-restored', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
      expect(await holdKind()).toBe('until-ended')
      expect(logs.some((l) => l.includes('attaches to its session under tmux'))).toBe(false)
    } finally {
      forgetRemoteHelperTab('psr-restored')
    }
  })

  it('a Restart of a tab whose own session was left running starts it new, kept, also once the entry is gone', async () => {
    forgetRemoteHelperTab('psr-restart')
    plugIn(true)
    answers()
    registry = [tmuxEntry({ sessionId: 'psr-restart' })]
    expect(spawnSsh('psr-restart', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('away')
    forgetRemoteHelperTab('psr-restart', true)
    registry = []
    ssh.calls.length = 0
    expect(spawnSsh('psr-restart', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('until-ended')
    forgetRemoteHelperTab('psr-restart')
  })

  it('a new tab of a config beside a restored tab goes through the helper, kept: one config no longer holds one path', async () => {
    forgetRemoteHelperTab('psr-open-a')
    forgetRemoteHelperTab('psr-open-b')
    plugIn(true)
    answers()
    noteRestoredRemoteTabs([{ id: 'psr-open-a' }])
    expect(spawnSsh('psr-open-a', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    await until(() => ssh.calls.some((c) => c.script === 'hold'))
    ssh.calls.length = 0
    logs = []
    expect(spawnSsh('psr-open-b', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('until-ended')
    expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
    forgetRemoteHelperTab('psr-open-a')
    forgetRemoteHelperTab('psr-open-b')
  })

  // D13: a restored unmarked tab not on screen spawns only once shown, so main
  // learns its config at the restore (tmuxConfigId), not at its spawn. Since
  // 2.1.3-beta.39 that holds no new tab of the config to anything.
  it('a new tab of a config whose restored unmarked tab has not spawned yet goes through the helper, kept', async () => {
    forgetRemoteHelperTab('psr-unshown')
    forgetRemoteHelperTab('psr-unshown-new')
    plugIn(true)
    answers()
    noteRestoredRemoteTabs([{ id: 'psr-unshown', tmuxConfigId: 'cfg-ubuntu' }])
    logs = []
    expect(spawnSsh('psr-unshown-new', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('until-ended')
    expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
    forgetRemoteHelperTab('psr-unshown')
    forgetRemoteHelperTab('psr-unshown-new')
  })

  const entries: Array<[string, DetachedRemote]> = [
    ['by its session id', tmuxEntry({ sessionId: 'psr-entry' })],
    ['by its session id, with no config id', tmuxEntry({ sessionId: 'psr-entry', configId: undefined })],
    ['from before the mux field had another value (psmux counts as not the helper\'s)', tmuxEntry({ sessionId: 'psr-entry', mux: 'psmux' })],
  ]
  for (const [name, entry] of entries) {
    it(`a tab with a left-running tmux entry of its own, ${name}, goes through the helper, not kept, to attach to it`, async () => {
      forgetRemoteHelperTab('psr-entry')
      plugIn(true)
      answers()
      registry = [entry]
      expect(spawnSsh('psr-entry', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
      expect(await holdKind()).toBe('away')
      expect(logs.some((l) => l.startsWith('[remote-helper] psr-entry: through the session helper') && l.includes('attaches to its session under tmux'))).toBe(true)
      forgetRemoteHelperTab('psr-entry')
    })
  }

  it('an entry of another session of the config holds nothing: a new tab is kept', async () => {
    forgetRemoteHelperTab('psr-entry-other')
    plugIn(true)
    answers()
    registry = [tmuxEntry({ sessionId: 'left-elsewhere' })]
    expect(spawnSsh('psr-entry-other', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('until-ended')
    forgetRemoteHelperTab('psr-entry-other')
  })

  it('a helper entry for the tab does not count as tmux', async () => {
    forgetRemoteHelperTab('psr-helper-entry')
    plugIn(true)
    answers()
    registry = [tmuxEntry({ sessionId: 'psr-helper-entry', mux: 'helper', did: MACHINE.did })]
    expect(spawnSsh('psr-helper-entry', PERSISTENT, { configId: 'cfg-ubuntu' })).toBeNull()
    expect(await holdKind()).toBe('until-ended')
    forgetRemoteHelperTab('psr-helper-entry')
  })
})

describe('a marked tab never starts on the usual path', () => {
  // 2.1.3-beta.32 (lane L15): another helper hash there no
  // longer stops it with a step for the user: it waits while the app updates
  // the helper (helper-update.test.ts), still never on the usual path.
  it('another helper hash on its machine: no node-pty, no usual path; the tab waits for the update', () => {
    forgetRemoteHelperTab('psr-marked')
    plugIn(true, { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } })
    expect(spawnSsh('psr-marked', PERSISTENT, { configId: 'cfg-ubuntu', remoteVia: 'helper' })).toBeNull()
    expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
    expect(logs.some((l) => l.includes('psr-marked: waits while the session helper on'))).toBe(true)
    forgetRemoteHelperTab('psr-marked')
  })
  const cases: Array<[string, boolean, RemoteMachineRecord, string, string]> = [
    ['a failed Check', true, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } }, ROUTE_WHY.notChecked, MARKED_STEP.check],
  ]
  for (const [name, on, machine, why, step] of cases) {
    it(`${name}: nothing starts (no node-pty, so no tmux; no hold), and the tab says the step`, async () => {
      forgetRemoteHelperTab('psr-marked')
      plugIn(on, machine)
      expect(spawnSsh('psr-marked', PERSISTENT, { configId: 'cfg-ubuntu', remoteVia: 'helper' })).toBeNull()
      expect(ssh.calls).toHaveLength(0)
      expect(logs).toContain(`[remote-helper] psr-marked: nothing started, because its session is kept by the session helper and ${why}`)
      expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
      // The step is framed as the next thing to do (End does not open it).
      await until(() => (shown.get('psr-marked') ?? '').includes(step))
      expect(shown.get('psr-marked')).toContain(`it cannot be opened now: ${why}. Next: ${step}.`)
      forgetRemoteHelperTab('psr-marked')
    })
  }
})

// 2.1.3-beta.38 (the remote cutover): the switch off took every unmarked
// config here until then; then only a shape on the NOT-YET list did, a
// saved password the app cannot sign in with (the other shapes go through the
// helper, above; 2.1.3-beta.39: a container too, placed in it; LEG39 PR 4: a command that opens a shell starts nothing; LEG39 PR 5:
// the saved password starts nothing too, so the list is empty and the shape takes the usual path only through old-path-seam.ts).
describe('the usual path, taken for one start (old-path-seam.ts): an unmarked config with a saved password takes cc36c7f3\'s spawn exactly', () => {
  const table: Array<[string, SSHOptions, Record<string, unknown>]> = [
    ['a saved password the app cannot sign in with', { ...PERSISTENT, password: 'pw' }, {}],
  ]
  for (const [name, s, extra] of table) {
    it(`${name}: node-pty gets the same file, argv and options as with no remote helper, and no ssh exec runs`, () => {
      forgetRemoteHelperTab('psr-off')
      const before = usualOf('psr-off', s, extra)
      plugIn(true)
      // Nothing the route gives takes the usual path now (the NOT-YET list is empty, LEG39 PR 4 and PR 5): the shape takes it for this
      // one start (old-path-seam.ts), so the path's own spawn stays pinned until the deletion lane removes it.
      takeTheUsualPath('password')
      try {
        expect(spawnSsh('psr-off', s, extra)).toEqual(before)
        expect(ssh.calls).toHaveLength(0)
        expect(logs).toContain(`[remote-helper] psr-off: the usual SSH path, because ${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`)
      } finally {
        restoreUsualPaths()
      }
      forgetRemoteHelperTab('psr-off')
    })
  }
})

// 2.1.3-beta.30 (plan step L5.6; fix round, review MAJOR): a Windows machine
// has no tmux (the usual path starts its tabs with none, ssh-tmux.ts), so no
// session of its is under tmux to keep a tab on the usual path for: a restored
// tab with no mark, and a Restart of a tab started on the usual path, are
// routed past the three standing rules there. From plan lane L6 (L5's
// hand-off 5), which builds the Windows launch, the route sends such a tab to
// the helper. Lane L6's fix round (review MAJOR): its Claude Code launch reads
// settings files there and writes the session's files, scripts the Windows
// table did not have then (session.ts windowsStartGap), so the tab kept the
// usual path for exactly that reason, said before anything starts there, and
// for no other. Lane L8 part 1 added both scripts (`files`, then `reads` in
// its fix round), so in this build the one reason is the record's: it keeps
// no local folder (a Check of this build fills it); a record that keeps one
// starts the tab through the helper.
describe('a Windows machine: no session there is under tmux', () => {
  const { logind: _none, ...posix } = MACHINE
  const WINDOWS: RemoteMachineRecord = {
    ...posix, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
    claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '', flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
  }
  const LOCAL = 'C:\\Users\\ops\\AppData\\Local'
  const STANDING = [ROUTE_WHY.sessionUnderTmux, ROUTE_WHY.restoredUnmarked, ROUTE_WHY.configUnderTmux]
  /** The one reason the tab keeps the usual path (the fake provider's name
   *  is Claude) in this build: the record keeps no local folder. */
  const GAP = 'Claude\'s launch names files in the session helper\'s folder on ubuntu.lan, and its record does not keep where that folder is (its local application data folder); press Check on its card'
  /** The reason with a table that has no host reads (`table.lacking`), a
   *  launch this build would not do there, which no Check mends. */
  const LATER_GAP = 'Claude\'s launch needs the session helper to read its settings files on the machine, which it does not do on a Windows machine in this preview'
  afterEach(() => { table.lacking.clear() })
  /** The tab was routed past the standing rules, to the helper, whose
   *  launch there refused it for GAP alone: no exec ran on the machine, and
   *  (2.1.3-beta.38, the remote cutover; node-pty got the usual path until
   *  then) nothing started, node-pty included. */
  const pastStanding = (id: string, got: unknown): void => {
    const said = logs.filter((l) => l.startsWith(`[remote-helper] ${id}: `)).join('\n')
    for (const why of STANDING) expect(said, said).not.toContain(why)
    expect(said.split('\n'), said).toEqual([`[remote-helper] ${id}: nothing started, because ${GAP}`])
    expect(got, said).toBeNull()
    expect(ssh.calls, said).toHaveLength(0)
    expect(isRemoteHelperTab(id), said).toBe(true)
  }

  // Lane L8 part 1 (step L8.2): a CLI tab whose launch reads no settings
  // file there, only writes the session's own files, now goes through the
  // helper on a Windows machine whose record keeps its local folder; with no
  // such folder it keeps the usual path, naming the Check.
  it('a CLI tab with no host reads goes through the helper there once its record keeps its local folder', async () => {
    const id = 'psr-win-cli'
    const noReads = { ...fakeProvider, remoteLaunch: { ...claudeRemoteLaunch, hostReads: () => [], accounts: undefined, accountField: undefined } } as unknown as SessionProvider
    for (const local of [undefined, 'C:\\Users\\ops\\AppData\\Local']) {
      forgetRemoteHelperTab(id)
      logs = []
      plugIn(true, { ...WINDOWS, ...(local ? { local } : {}) })
      registerProvider(noReads)
      try {
        const got = spawnSsh(id, PERSISTENT, { configId: 'cfg-win' })
        const said = logs.filter((l) => l.startsWith(`[remote-helper] ${id}: `)).join('\n')
        // 2.1.3-beta.38 (the remote cutover): with no such folder it kept the usual path until then; it starts nothing now.
        if (!local) {
          expect(got, said).toBeNull()
          expect(said, said).toContain('its record does not keep where that folder is (its local application data folder); press Check on its card')
          expect(said, said).toContain('nothing started')
          continue
        }
        expect(got, said).toBeNull()
        expect(said, said).not.toContain('the usual SSH path')
        expect(isRemoteHelperTab(id), said).toBe(true)
        // Its first exec on the machine is the Windows table's: this fake reads only the sh one, so it gets no further.
        await until(() => logs.some((l) => l.includes(id) && /could not|was not|did not/.test(l)) || ssh.calls.length > 0, 2000).catch(() => {})
        expect(ssh.calls.filter((c) => c.script === 'reads'), said).toHaveLength(0)
      } finally {
        forgetRemoteHelperTab(id)
        registerProvider(fakeProvider)
      }
    }
  })

  // Lane L8 part 1's fix round (review MAJOR 1): the Windows table's `reads`,
  // so a Claude Code tab, whose launch reads its settings files there, goes
  // through the helper on a Windows machine whose record keeps its local
  // folder; its first exec there is the Windows table's host reads. With no
  // such folder it keeps the usual path, naming the Check, and runs nothing.
  it('a Claude Code tab, which reads its settings files there, goes through the helper once its record keeps its local folder: its first exec is the Windows host reads', async () => {
    const id = 'psr-win-claude'
    for (const local of [undefined, LOCAL]) {
      forgetRemoteHelperTab(id)
      logs = []
      const runner = new FakeWindowsSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
      plugIn(true, { ...WINDOWS, ...(local ? { local } : {}) }, runner)
      try {
        const got = spawnSsh(id, PERSISTENT, { configId: 'cfg-win' })
        const said = logs.filter((l) => l.startsWith(`[remote-helper] ${id}: `)).join('\n')
        // 2.1.3-beta.38 (the remote cutover): with no such folder it kept the usual path until then; it starts nothing now.
        if (!local) {
          expect(said.split('\n'), said).toEqual([`[remote-helper] ${id}: nothing started, because ${GAP}`])
          expect(got, said).toBeNull()
          expect(runner.calls, said).toHaveLength(0)
          continue
        }
        expect(got, said).toBeNull()
        expect(said, said).not.toContain('the usual SSH path')
        expect(isRemoteHelperTab(id), said).toBe(true)
        await until(() => runner.calls.length > 0, 2000)
        expect(runner.windows[0], said).toBe(true)
        expect(runner.calls[0].script, said).toBe('reads')
      } finally {
        forgetRemoteHelperTab(id)
      }
    }
  })

  it('a restored SSH Persistent tab with no mark is not kept on the usual path for a tmux session', () => {
    forgetRemoteHelperTab('psr-win-restored')
    plugIn(true, WINDOWS)
    noteRestoredRemoteTabs([{ id: 'psr-win-restored' }])
    try {
      pastStanding('psr-win-restored', spawnSsh('psr-win-restored', PERSISTENT, { configId: 'cfg-win' }))
    } finally {
      forgetRemoteHelperTab('psr-win-restored')
    }
  })

  // Lane L6's second fix round (review item 6a): the gate's refusal of a
  // launch this build does not do on a Windows machine names a step that
  // mends it for a tab with no usual path, never Press Check, which would
  // not; a sign-in tab and the Accounts read say why in the user's words,
  // never the script table's own sentence. Lane L8 part 1's fix round: with
  // this build's table that refusal comes only from a table without a script
  // (`table.lacking`); the record's gap names the Check, which mends it.
  it('a marked tab, and a helper-only one, refused by the Windows gate: its words and a step that mends it, Press Check only for the record\'s gap', async () => {
    const cases: Array<[string, Record<string, unknown>, string, string, boolean, boolean]> = [
      ['psr-win-marked', { configId: 'cfg-win', remoteVia: 'helper' }, MARKED_STEP.end, 'it cannot be opened now', false, true],
      ['psr-win-only', { configId: 'cfg-win' }, WINDOWS_LAUNCH_LATER_STEP, 'it cannot start now', true, true],
      ['psr-win-marked-local', { configId: 'cfg-win', remoteVia: 'helper' }, HELPER_ONLY_STEP.notChecked, 'it cannot be opened now', false, false],
      ['psr-win-only-local', { configId: 'cfg-win' }, HELPER_ONLY_STEP.notChecked, 'it cannot start now', true, false],
    ]
    for (const [id, extra, step, framing, helperOnly, later] of cases) {
      forgetRemoteHelperTab(id)
      plugIn(true, WINDOWS)
      if (later) table.lacking.add('reads')
      if (helperOnly) registerProvider({ ...fakeProvider, remoteLaunch: { ...claudeRemoteLaunch, helperOnly: true } } as unknown as SessionProvider)
      try {
        expect(spawnSsh(id, PERSISTENT, extra), id).toBeNull()
        expect(ssh.calls, id).toHaveLength(0)
        // 2.1.3-beta.38 fix round (the remote cutover): a helper-only tab
        // whose step is the launch's own (Press Check, for the record's gap)
        // says the one map's state, Launch not made with Check, as any other
        // tab that is not kept; the refusal no Check mends keeps its step.
        if (helperOnly && !later) {
          await until(() => (shown.get(id) ?? '') !== '')
          expect(shown.get(id), id).toContain(routeStateLine('launch'))
          expect(shown.get(id), id).not.toContain('Next:')
          continue
        }
        await until(() => (shown.get(id) ?? '').includes('Next:'))
        expect(shown.get(id), id).toContain(`${framing}: ${later ? LATER_GAP : GAP}. Next: ${step}.`)
        if (later) expect(shown.get(id), id).not.toMatch(/press Check/i)
      } finally {
        forgetRemoteHelperTab(id)
        registerProvider(fakeProvider)
        table.lacking.clear()
      }
    }
    expect(WINDOWS_LAUNCH_LATER_STEP).toBe('set its config to a Linux or macOS machine, then Restart')
    expect(HELPER_ONLY_STEP.notChecked).toBe('press Check on the Machines page, then Restart')
  })

  // Lane L8 part 2 (step L8.1): the Windows table has the account scripts, so a
  // sign-in tab, the Accounts read, a sign-out and an Adopt on a Windows
  // machine run them there, as on a POSIX machine (lane L6's fix rounds said
  // they were not available yet, and ran no exec). Never the sh text, and
  // never the script table's own sentence.
  it('a sign-in tab and the Accounts read on a Windows machine run the Windows table\'s scripts there; never the sh text or a sentence that they are not available', async () => {
    const id = 'psr-win-sign-in'
    forgetRemoteHelperTab(id)
    const refused = (): FakeWindowsSsh => new FakeWindowsSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    plugIn(true, WINDOWS, refused())
    try {
      spawnSsh(id, PLAIN, { profileId: 'profile-personal', remoteAccountSignIn: true })
      await until(() => ssh.calls.length > 0 && (shown.get(id) ?? '') !== '')
      // The sign-in's first step there is the Windows table's accounts read
      // (an exec, here refused), and the tab says why it did not start.
      expect(ssh.calls.map((c) => c.script)).toEqual(['accounts'])
      expect((ssh as FakeWindowsSsh).windows).toEqual([true])
      expect(shown.get(id)).toContain('This tab could not start through the session helper')
      expect(shown.get(id)).not.toMatch(/not available yet|remote-helper script|L8\.1/)
    } finally {
      forgetRemoteHelperTab(id)
    }
    const W = { ...WINDOWS, did: 'e'.repeat(32) }
    const all = [W, MACHINE]
    const both = refused()
    ssh = both
    setRemoteHelperDeps({
      platform: 'win32', settings: () => ({}),
      machines: { list: () => all, get: (did: string) => all.find((m) => m.did === did), findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: (m) => logs.push(m),
    })
    const reads = await readRemoteAccounts()
    // Both machines are read, each from its own table, and each says it was not reached.
    expect(both.calls.map((c) => c.script)).toEqual(['accounts', 'accounts'])
    expect([...both.windows].sort()).toEqual([false, true])
    for (const did of [W.did, MACHINE.did]) expect(reads.find((r) => r.did === did)?.why, did).toMatch(/could not be reached/)
    for (const x of reads) expect(x.why ?? '').not.toMatch(/remote-helper script|L8\.1|not available yet/)
    // The state the Accounts page shows says the same for each machine.
    const state = await remoteAccountsState()
    for (const did of [W.did, MACHINE.did]) expect(state.machines.find((r) => r.did === did)?.why, did).toMatch(/could not be reached/)
    expect(logs.join('\n')).not.toMatch(/remote-helper script accounts/)
  })

  it('a sign-out and an Adopt on a Windows machine run as on a POSIX machine: a sign-out lists its kept sessions first, from the Windows table', async () => {
    const W = { ...WINDOWS, did: 'e'.repeat(32) }
    const all = [W, MACHINE]
    const fake = new FakeWindowsSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    ssh = fake
    setRemoteHelperDeps({
      platform: 'win32', settings: () => ({}),
      machines: { list: () => all, get: (did: string) => all.find((m) => m.did === did), findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: (m) => logs.push(m),
    })
    const out = await signOutRemoteAccount({ did: W.did, profileId: 'profile-personal' })
    expect(out.ok).toBe(false)
    expect(out.message).toMatch(/^Nothing was signed out: the sessions on .* could not be listed \(.*could not be reached/)
    expect(fake.calls.map((c) => c.script), 'a Windows sign-out lists its kept sessions first').toEqual(['list'])
    expect(fake.windows).toEqual([true])
    const adopt = await adoptRemoteAccounts({ did: W.did, profileIds: ['profile-personal'] })
    expect(adopt).toEqual({ ok: false, message: expect.stringMatching(/^Nothing was adopted: only a folder the machine's last read names/), adopted: [] })
    expect(fake.calls, 'an Adopt with no read naming a folder runs no exec').toHaveLength(1)
    for (const x of [out.message, adopt.message, ...logs]) expect(x).not.toMatch(/remote-helper script|L8\.1|not available yet/)
    // The POSIX machine beside it goes on as before, from its own table: a
    // sign-out lists its kept sessions first (an exec, here refused), and an
    // Adopt with no read naming a folder is refused by the same rule.
    const posixOut = await signOutRemoteAccount({ did: MACHINE.did, profileId: 'profile-personal' })
    expect(posixOut.ok).toBe(false)
    expect(posixOut.message).toMatch(/could not be listed/)
    expect(fake.calls.map((c) => c.script), 'a POSIX sign-out runs its exec').toEqual(['list', 'list'])
    expect(fake.windows).toEqual([true, false])
    const posixAdopt = await adoptRemoteAccounts({ did: MACHINE.did, profileIds: ['profile-personal'] })
    expect(posixAdopt).toEqual({ ok: false, message: adopt.message, adopted: [] })
    expect(fake.calls).toHaveLength(2)
  })

  // 2.1.3-beta.38 (the remote cutover): its first start reaches the usual
  // path with a saved password the app cannot sign in with (a container on a Windows
  // machine itself goes through the helper from 2.1.3-beta.39, CON39 PR 4, a container config's own
  // command runs on the machine as a step from CPC39, a command that opens a shell starts nothing from LEG39 PR 4,
  // and the saved password starts nothing from LEG39 PR 5, so none is a way to the usual path any more: the first start takes it
  // through old-path-seam.ts for its own length), as the switch off did until then.
  it('a Restart of a tab started on the usual path (a saved password the app cannot sign in with) is not kept there for a tmux session', () => {
    forgetRemoteHelperTab('psr-win-restart')
    plugIn(true, WINDOWS)
    takeTheUsualPath('password')
    try {
      expect(spawnSsh('psr-win-restart', { ...PERSISTENT, password: 'pw' }, { configId: 'cfg-win' })).not.toBeNull()
    } finally {
      restoreUsualPaths()
    }
    forgetRemoteHelperTab('psr-win-restart', true)
    plugIn(true, WINDOWS)
    registry = [tmuxEntry({ configId: 'cfg-win', sessionId: 'left-win' })]
    logs = []
    try {
      pastStanding('psr-win-restart', spawnSsh('psr-win-restart', PERSISTENT, { configId: 'cfg-win' }))
    } finally {
      forgetRemoteHelperTab('psr-win-restart')
    }
  })
})
