/**
 * What the app asks of the session helper for a picture on a POSIX host (lane MACP41, stage 6, 2.1.3-beta.42; ADR-032;
 * docs/remote/helper-protocol.md section 15). Until 2.1.3-beta.41 the app wrote the clipboard stand-in itself: the `files`
 * exec carried the helper's folder and `clip`, and its answer said whether the scripts were there. Now the holder makes them,
 * and the app only says how the CLI reads a picture:
 *
 * - the Claude package's session launch says `programs`, its sign-in launch says nothing; remoteLaunchOf builds the spec with
 *   the session folder's bin/ as the wrapper's argument and the same word for the holder;
 * - the `files` exec carries the session and the layout, nothing more, and an answer of `clip ok` from a host is not read;
 * - a launch that changes how its CLI reads a picture once the host is read (or its hook kinds) fails the start before
 *   anything is held or written.
 *
 * The forms of the PATH step are picture-launch-forms.test.ts's; the tab's answers by what its holder offers are
 * linux-picture-tab.test.ts's; what the holder writes is helper/tests/standin.rs's.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteLaunchOptions, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { remoteHelperPty, remoteLaunchOf, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { CLIP_STAND_IN_WRAPPER, PLAIN_WRAPPER, remoteHelperCommands, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const FISH: RemoteMachineRecord = { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false }
const SID = remoteSessionId('tab-1')

describe('the Claude package says how its CLI reads a picture for a session, never for a sign-in', () => {
  const o: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev', settings: null, tools: true }
  it('its session launch says `programs`; remoteLaunchOf builds the spec with the session folder\'s bin/ and the same word', () => {
    const helper = remoteHelperCommands(MACHINE, SID)
    expect(claudeRemoteLaunch.launch(o, MACHINE, helper, []).pictures).toBe('programs')
    expect(claudeRemoteLaunch.launch({ ...o, configDir: '/home/dev/.aicc/accounts/p1', signIn: {} }, MACHINE, helper, []).pictures).toBeUndefined()
    const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false } }, null, () => true, SID, 100, 30, true)
    expect(plan.first.pictures).toBe('programs')
    expect(plan.spec.argv.slice(0, 6)).toEqual(['/bin/bash', '-il', '-c', CLIP_STAND_IN_WRAPPER, MACHINE.claudePath, `${helper.folder}/bin`])
    expect(plan.spec.argv.slice(6, 8)).toEqual(['--settings', `${helper.folder}/settings.json`])
    expect(plan.spec.pictures).toBe('programs')
  })
})

// ── the driver: the files exec, the launch, and what the host said ──────────

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }

function plugIn(machine: RemoteMachineRecord): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

/** The host for `holder`: `files` answers the files exec, `reads` the reads exec's lines (none read by default). */
function answering(holder: FakeHolder, files: (c: ExecCall) => FakeAnswer, reads: Record<string, string> = {}): void {
  const record = (): HolderRecord => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, reads) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      if (c.script === 'files') return files(c)
      if (c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => holder.connect(),
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** The default provider with `remoteLaunch` as its remote launch. */
function provider(remoteLaunch: typeof claudeRemoteLaunch): SessionProvider {
  return {
    id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
    detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch,
  } as unknown as SessionProvider
}

/** Starts tab `id` on `machine` with the files exec answered by `files`, and waits for its launch. */
async function start(id: string, machine: RemoteMachineRecord, files: (c: ExecCall) => FakeAnswer, asks = true) {
  registerProvider(provider(asks ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), pictures: undefined }) }))
  plugIn(machine)
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  answering(holder, files)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  const call = ssh.calls.find((c) => c.script === 'files') as ExecCall
  return { pty, holder, call, folder: remoteHelperCommands(machine, remoteSessionId(id)).folder }
}

describe('a helper tab\'s start: the files exec carries the session and the layout, and the CLI starts with bin/ first on PATH where it is there', () => {
  beforeEach(() => {
    store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-pic-'))
    logs = []
  })
  afterEach(() => {
    setRemoteHelperDeps(null)
    fs.rmSync(store, { recursive: true, force: true })
  })

  it('asked: the files exec gets the session and the layout and no more, whatever the host answers; the launch\'s wrapper has the folder', async () => {
    const { pty, holder, call, folder } = await start('pic-ok', MACHINE, (c) => ({ stdout: result(c.values[0], { clip: 'ok' }) }))
    expect(call.values.slice(3)).toEqual([remoteSessionId('pic-ok'), call.values[4]])
    expect(call.values[4]).toMatch(/^settings\.json:\d+,mcp\.json:\d+$|^settings\.json:\d+$/)
    const argv = (holder.launch as { argv: string[] }).argv
    expect(argv.slice(0, 6)).toEqual(['/bin/bash', '-il', '-c', CLIP_STAND_IN_WRAPPER, MACHINE.claudePath, `${folder}/bin`])
    expect((holder.launch as { env: Record<string, string> }).env.PATH).toBe(MACHINE.path)
    expect(logs.filter((l) => l.includes('stand-in'))).toEqual([])
    pty.kill()
  })

  it('a login shell outside the sh family: no wrapper, the PATH the CLI starts with is the host account\'s, and the holder is told to put bin/ first', async () => {
    const { pty, holder } = await start('pic-fish', FISH, (c) => ({ stdout: result(c.values[0], {}) }))
    const launch = holder.launch as { argv: string[]; env: Record<string, string> }
    expect(launch.argv[0]).toBe(MACHINE.claudePath)
    expect(launch.argv).not.toContain(CLIP_STAND_IN_WRAPPER)
    expect(launch.env.PATH).toBe(MACHINE.path)
    pty.kill()
  })

  it('a launch that says nothing of pictures: the files exec as before and the plain wrapper', async () => {
    const { pty, holder, call } = await start('pic-none', MACHINE, (c) => ({ stdout: result(c.values[0], {}) }), false)
    expect(call.values.slice(3)).toEqual([remoteSessionId('pic-none'), call.values[4]])
    expect((holder.launch as { argv: string[] }).argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, MACHINE.claudePath])
    pty.kill()
  })

  it('a launch that changes how its CLI reads a picture once the host is read: the start fails, saying so, and no files exec or holder runs', async () => {
    // Asks while nothing is read (the plan's first launch, which the spec's text was built from), and not once a read has content.
    const flips = { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), pictures: a[3].every((r) => r.content === null) ? ('programs' as const) : undefined }) }
    registerProvider(provider(flips))
    plugIn(MACHINE)
    const id = 'pic-flip'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    answering(holder, (c) => ({ stdout: result(c.values[0], {}) }), { f0: 'ok 7b7d' })
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    let shown = ''
    pty.onData((d) => { shown += d })
    await until('the note', () => shown.includes('could not start through the session helper'))
    expect(ssh.calls.map((c) => c.script)).toContain('reads')
    expect(shown).toContain('its provider\'s launch changed how its CLI reads a picture with what was read on the host')
    expect(ssh.calls.map((c) => c.script)).not.toContain('files')
    expect(ssh.calls.map((c) => c.script)).not.toContain('hold')
    expect(holder.launch).toBeNull()
    pty.kill()
  })

  // 2.1.3-beta.25 phase 2, fix round 1: the holder takes the first launch's hook kinds (RemoteLaunch.hookKinds) and the tab's
  // connections report the read launch's, so a launch whose kinds change once the host is read is refused the same way.
  it('a launch that changes its hook kinds once the host is read: the start fails, saying so, and no files exec or holder runs', async () => {
    const flips = { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), ...(a[3].every((r) => r.content === null) ? {} : { hookKinds: ['Stop'] }) }) }
    registerProvider(provider(flips))
    plugIn(MACHINE)
    const id = 'kinds-flip'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    answering(holder, (c) => ({ stdout: result(c.values[0], {}) }), { f0: 'ok 7b7d' })
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    let shown = ''
    pty.onData((d) => { shown += d })
    await until('the note', () => shown.includes('could not start through the session helper'))
    expect(shown).toContain('its provider\'s launch changed the hook kinds of its CLI with what was read on the host')
    expect(ssh.calls.map((c) => c.script)).not.toContain('files')
    expect(ssh.calls.map((c) => c.script)).not.toContain('hold')
    expect(holder.launch).toBeNull()
    pty.kill()
  })
})
