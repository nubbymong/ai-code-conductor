// @vitest-environment jsdom
/**
 * A tab on another machine that takes its session over at another size (2.1.3-beta.43, #877) does what a tab on this computer does: its holder's
 * size is read before the attach, the tab is told that size and its replay's length just before the replay, and the Restoring cover counts it back
 * at what its program draws after that, not at the old screen. A holder that offers no screen reads cannot say its size: its replay is shown as it
 * comes, as before.
 *
 * The app's own remote tab (remoteHelperPty) with a fake holder and a fake ssh, and, for the cover, the app's own restore runner: what the tab
 * sends the window is handed to the runner's listeners as the window's channels would, and the start is marked as the view marks it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { setReplayAtHolderSizeNotice } from '../../../src/main/session-helper/helper-pty'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { ReplayAtHolderSize } from '../../../src/shared/replay-at-holder-size'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

// The window's channels the restore runner listens on, and a way to say something on each.
const dataListeners = new Map<string, Set<(data: string) => void>>()
const replayListeners = new Map<string, Set<(notice: unknown) => void>>()
const listen = <T,>(map: Map<string, Set<(v: T) => void>>) => (id: string, cb: (v: T) => void) => {
  const set = map.get(id) ?? new Set<(v: T) => void>()
  map.set(id, set)
  set.add(cb)
  return () => { set.delete(cb) }
}
const say = <T,>(map: Map<string, Set<(v: T) => void>>, id: string, v: T): void => { for (const cb of [...(map.get(id) ?? [])]) cb(v) }
;(window as unknown as { electronAPI: unknown }).electronAPI = {
  pty: { onData: listen(dataListeners), onReplayAtHolderSize: listen(replayListeners), resize: () => {} },
  ssh: { onFlowState: () => () => {} },
  machines: { remote: { onHelperUpdate: () => () => {} } },
}

const app = await import('../../../src/renderer/lib/restore-run-app')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { markSpawned, markTakenOver, clearSpawned } = await import('../../../src/renderer/ptyTracker')

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'picture']
const PERSISTENT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }
const OLD_SCREEN = 'the screen it had\r\n'

let store = ''
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
/** What the tab sent the window, in order: each notice and each chunk. */
let sent: Array<{ notice?: ReplayAtHolderSize; data?: string }> = []

/** `readsScreen`: the launch names how its CLI reads a picture, so its connections read the screen for the paste too. */
function plugIn(readsScreen: boolean): void {
  const remoteLaunch = readsScreen ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), pictures: undefined }) }
  registerProvider({
    id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
    detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch,
  } as unknown as SessionProvider)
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

/** The host: a session that is kept until it is ended, listed once launched. */
function host(holder: FakeHolder): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      return { stdout: result(n, {}) }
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

/** A tab's session started at 100x30 and left running on its machine, which then printed a screen. */
async function keptAt100x30(id: string, caps: readonly string[]): Promise<FakeHolder> {
  forgetRemoteHelperTab(id)
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  holder.caps = [...caps]
  host(holder)
  const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  first.kill()
  await until('let go', () => holder.attached === null)
  forgetRemoteHelperTab(id)
  holder.output(OLD_SCREEN)
  return holder
}

/** The tab again, at 150x30, taking the session over; what it sends the window is noted and handed to the window's channels. */
function takeOver(id: string): RemoteHelperPty {
  const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 150, 30) as unknown as RemoteHelperPty
  second.onData((d) => { sent.push({ data: d }); say(dataListeners, id, d) })
  return second
}

const screenSent = () => sent.some((s) => s.data?.includes('the screen it had'))

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-take-over-size-'))
  sent = []
  setReplayAtHolderSizeNotice((id, notice) => { sent.push({ notice }); say(replayListeners, id, notice); return true })
})
afterEach(() => {
  app.restoreRunner.release()
  app.resetRestoreRunForTests()
  setReplayAtHolderSizeNotice(undefined)
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a take-over on another machine at another size than its holder', () => {
  it.each([['a launch that reads no screen', false], ['a launch that reads the screen for a paste', true]] as const)(
    '%s: the holder\'s size is read, and the tab is told it with the replay\'s length just before the replay',
    async (_what, readsScreen) => {
      plugIn(readsScreen)
      const id = `remote-size-${readsScreen ? 'paste' : 'plain'}`
      const holder = await keptAt100x30(id, OFFERS)
      const second = takeOver(id)
      await until('the old screen', screenSent)
      const at = sent.findIndex((s) => s.data?.includes('the screen it had'))
      expect(sent[at - 1]?.notice).toEqual({ cols: 100, rows: 30, length: sent[at].data!.length })
      expect(holder.screenReads).toBe(1)
      // Its title is asked for only where the launch reads the screen.
      expect(holder.attached!.ackedCaps.includes('title')).toBe(readsScreen)
      second.kill()
      await until('let go again', () => holder.attached === null)
    })

  it('a holder that offers no screen reads cannot say its size: the replay is shown as it comes, with no notice', async () => {
    plugIn(false)
    const id = 'remote-size-none'
    const holder = await keptAt100x30(id, OFFERS.filter((c) => c !== 'screen' && c !== 'title'))
    const second = takeOver(id)
    await until('the old screen', screenSent)
    expect(sent.filter((s) => s.notice)).toEqual([])
    expect(holder.screenReads).toBe(0)
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  /** The Restoring cover's run over the one tab `id`, its start marked as the view marks it; `end` is what the run ended with. */
  function coverRun(id: string): { done: Promise<void>; end: () => unknown } {
    useSessionStore.setState({
      sessions: [{ id, label: id, workingDirectory: '~/work', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'ssh', remoteVia: 'helper', provider: 'claude', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }] as never,
      activeSessionId: id,
    })
    app.hearFirstOutput([id])
    let end: unknown
    const done = app.restoreRunner.run({ ids: [id], front: id }).then((e) => { end = e })
    markSpawned(id)
    markTakenOver(id)
    return { done, end: () => end }
  }

  it('under the Restoring cover: the run stays open at the old screen and ends at what the program draws at the tab\'s size', async () => {
    plugIn(false)
    const id = 'remote-size-cover'
    const holder = await keptAt100x30(id, OFFERS)
    const run = coverRun(id)
    const second = takeOver(id)
    await until('the old screen', screenSent)
    await new Promise((r) => setTimeout(r, 300))
    expect(run.end(), 'the old screen is not the tab\'s own').toBeUndefined()
    // The view has written the replay at the holder's size and gives the tab's.
    second.resize(150, 30)
    await until('the tab\'s size at the holder', () => holder.size?.cols === 150)
    holder.output('drawn at 150\r\n')
    await run.done
    expect(run.end()).toMatchObject({ total: 1, ready: 1, kept: 0 })
    clearSpawned(id)
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  // main shows what has come of an old screen after 2 s; the rest follows as ordinary output.
  it('an old screen still coming when main shows the first of it: the run stays open at the rest of it and ends at what the program draws at the tab\'s size', async () => {
    plugIn(false)
    const id = 'remote-size-cut'
    const holder = await keptAt100x30(id, OFFERS)
    holder.stallReplay = { at: 9 }
    const run = coverRun(id)
    const second = takeOver(id)
    await until('the first of the old screen', () => sent.some((s) => s.data === OLD_SCREEN.slice(0, 9)))
    // The view has written that and gives the tab's size.
    second.resize(150, 30)
    await until('the tab\'s size at the holder', () => holder.size?.cols === 150)
    holder.attached!.sendRaw(Buffer.from(OLD_SCREEN.slice(9)))
    await until('the rest of the old screen', () => sent.some((s) => s.data === OLD_SCREEN.slice(9)))
    await new Promise((r) => setTimeout(r, 300))
    expect(run.end(), 'the rest of the old screen is not the tab\'s own').toBeUndefined()
    holder.output('drawn at 150\r\n')
    await run.done
    expect(run.end()).toMatchObject({ total: 1, ready: 1, kept: 0 })
    clearSpawned(id)
    second.kill()
    await until('let go again', () => holder.attached === null)
  }, 15_000)
})
