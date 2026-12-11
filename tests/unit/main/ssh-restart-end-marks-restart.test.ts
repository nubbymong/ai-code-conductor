// 2.1.3-beta.34 (FL2): a Restart of an SSH tab under tmux, as the Services
// count reads it.
//
// The Restart ends the tab's tmux session there first (restartRun.ts, the
// End with `restart`), then kills and starts the tab again. Ending the tmux
// session ends the ssh client attached to it, and that client exits on its
// own, before the Restart's kill marks the session (killPty): its exit read
// as the session's end, and the Services count logged an end, where a
// Restart's kill restarts it quietly. endSshRemoteForRestart marks the
// Restart before End runs, and takes the mark back when End did not end the
// remote session (the Restart does not go on then): by an outcome other than
// completed, and by End throwing, which the renderer reads as not ended too.
//
// The real spawnPty SSH branch, End and the exit path; node-pty and
// child_process faked, nothing is dialled; the Services count recorded.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), platform: () => 'linux' }))
const h = vi.hoisted(() => ({
  ptys: [] as Array<{ writes: string[]; feed: (d: string) => void; exit: (code: number) => void }>,
  execs: [] as Array<{ args: string[] }>,
  /** The End exec's own error (a host that refuses it); null: it completes. */
  execError: null as Error | null,
  /** The Services count's calls: `${call} ${id}`. */
  integrity: [] as string[],
}))
vi.mock('node-pty', () => ({
  spawn: () => {
    const { EventEmitter } = require('events') as typeof import('events')
    const out = new EventEmitter()
    out.on('error', () => {})
    const dataCbs: Array<(d: string) => void> = []
    const exitCbs: Array<(e: { exitCode: number }) => void> = []
    const rec = {
      writes: [] as string[],
      feed: (d: string) => { for (const cb of dataCbs) cb(d) },
      /** The ssh client exits on its own (its tmux session ended there). */
      exit: (code: number) => { for (const cb of exitCbs) cb({ exitCode: code }) },
    }
    h.ptys.push(rec)
    return {
      pid: 7171, process: 'ssh',
      onData: (cb: (d: string) => void) => { dataCbs.push(cb); return { dispose: () => {} } },
      onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose: () => {} } },
      write: (d: string) => { rec.writes.push(String(d)) }, resize: () => {}, kill: () => {},
      on: (ev: string, l: (...a: unknown[]) => void) => { out.on(ev, l) },
      _agent: { inSocket: new EventEmitter() },
    }
  },
}))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (_bin: string, args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
    h.execs.push({ args: [...args] })
    const err = h.execError
    queueMicrotask(() => cb?.(err, ''))
    return { unref: () => {} }
  },
}))
vi.mock('electron', () => ({
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  app: { getPath: () => '/tmp' },
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({ getWatchdogManager: () => null }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, {
    get: (_t, k) => (k === 'then' ? undefined : (id: unknown) => { if (k === 'resetSession' || k === 'endSession') h.integrity.push(`${String(k)} ${String(id)}`) }),
  }),
}))

const { spawnPty, killPty, getSshFlow, endSshRemoteDetailed, endSshRemoteForRestart, _getSshNonceForTest } = await import('../../../src/main/pty-manager')
const { restartPending } = await import('../../../src/main/sessions/session-directory')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const claude = new ClaudeProvider()
registerProvider(claude)

const fakeWin = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
let seq = 0
let SID = ''
/** ssh's last argument: the remote command. */
const last = (args: string[]): string => args[args.length - 1]
/** How often the Services count was ENDED for this session ("session ended"
 *  there). Its quiet restarts (resetSession) come from every cleanup of a
 *  process too, so they are not what tells a Restart from an end. */
const ends = (): number => h.integrity.filter((l) => l === `endSession ${SID}`).length
/** The quiet restarts of the count from a process's own exit: the exit path's call, after the set-up's. */
const resets = (): number => h.integrity.filter((l) => l === `resetSession ${SID}`).length
/** A tab whose session runs in tmux on its host (its launch wrapped). */
const setUpUnderTmux = (): void => {
  spawnPty(fakeWin, SID, { ssh: SSH } as never)
  getSshFlow(SID)!.launchClaude()
  vi.advanceTimersByTime(300)
  h.ptys[0].feed(`setup ok ${_getSshNonceForTest(SID)} tmux=path\r\n`)
  vi.advanceTimersByTime(1500)
  vi.advanceTimersByTime(300)
  expect(h.ptys[0].writes.join('')).toContain('has-session')
}

beforeEach(() => {
  vi.useFakeTimers()
  SID = `rsend${String(++seq).padStart(19, '0')}`
  h.ptys = []; h.execs = []; h.execError = null; h.integrity = []
})
afterEach(() => {
  vi.restoreAllMocks()
  try { killPty(SID, { reason: 'close' }) } catch { /* gone */ }
  vi.useRealTimers()
})

describe('a Restart\'s End, then the ssh client exits on its own', () => {
  // Mutations to prove this can fail: drop the mark in endSshRemoteForRestart
  // (the client's exit then ends the count, the fault); set it only once End
  // has answered (the exit before the answer still ends it).
  for (const when of ['before End answers', 'after End answers'] as const) {
    it(`the exit ${when} restarts the count quietly, and the Restart's kill and start end nothing`, async () => {
      setUpUnderTmux()
      const resetsBefore = resets()
      const end = endSshRemoteForRestart(SID)
      expect(h.execs).toHaveLength(1)
      expect(last(h.execs[0].args)).toContain('kill-session')
      if (when === 'before End answers') h.ptys[0].exit(0)
      await expect(end).resolves.toEqual({ outcome: 'completed' })
      if (when === 'after End answers') h.ptys[0].exit(0)
      expect(ends(), 'the exit is not the session\'s end').toBe(0)
      expect(resets(), 'the exit restarts the count').toBeGreaterThan(resetsBefore)
      // The Restart goes on (restartRun.ts): its kill, then its start, which takes any mark left.
      killPty(SID, { reason: 'restart' })
      spawnPty(fakeWin, SID, { ssh: SSH } as never)
      expect(restartPending(SID)).toBe(false)
      expect(ends()).toBe(0)
    })
  }

  // The fault, kept as the plain End's reading: End alone (End and close, the
  // End-vs-Leave dialog) is the session's end, and its count ends.
  it('the plain End, then the same exit: the session\'s end, as before', async () => {
    setUpUnderTmux()
    await expect(endSshRemoteDetailed(SID)).resolves.toEqual({ outcome: 'completed' })
    h.ptys[0].exit(0)
    expect(ends()).toBe(1)
  })
})

describe('a Restart\'s End that does not end the remote session', () => {
  // Mutation to prove this can fail: keep the mark whatever End answers (the
  // session's later end then reads as a restart).
  it('takes its mark back: the Restart does not go on, and the session\'s own later end is its end', async () => {
    setUpUnderTmux()
    h.execError = new Error('Command failed: ssh (exit 255)')
    const end = endSshRemoteForRestart(SID)
    expect(restartPending(SID)).toBe(true)
    await expect(end).resolves.toEqual({ outcome: 'failed' })
    expect(restartPending(SID)).toBe(false)
    h.ptys[0].exit(0)
    expect(ends()).toBe(1)
  })

  // Mutation to prove this can fail: take the mark back only for an outcome
  // (nothing for a throw: the mark stays, and the session's own later exit
  // reads as a restart). The throw is End's own build of its command, before
  // anything is dialled; a rejection takes the same path (one handler).
  it('takes its mark back when End throws, and the throw reaches the caller', async () => {
    setUpUnderTmux()
    vi.spyOn(claude, 'remoteTmuxKillCommand').mockImplementation(() => { throw new Error('the command could not be built') })
    const end = endSshRemoteForRestart(SID)
    await expect(end).rejects.toThrow('the command could not be built')
    expect(h.execs, 'nothing was dialled').toHaveLength(0)
    expect(restartPending(SID)).toBe(false)
    h.ptys[0].exit(0)
    expect(ends(), 'the session\'s own later end is its end').toBe(1)
  })

  // Mutation to prove this can fail: mark whatever the session holds (a mark
  // with no process to take it waits for the next exit of the id).
  it('marks nothing for a session with no run (a tab left running, ended from the list)', async () => {
    setUpUnderTmux()
    killPty(SID)
    h.ptys[0].exit(0)
    h.integrity = []
    const end = endSshRemoteForRestart(SID)
    expect(restartPending(SID)).toBe(false)
    await end
    expect(restartPending(SID)).toBe(false)
  })
})
