/**
 * beta.34 S2.2 (planning #307 phase 3): isPtySessionLive pinned at the moments
 * plan S2.2 names, written on the base before the session directory takes the
 * fact over (plan risk 7: the canvas must not lose or keep an owner wrongly
 * when liveness moves).
 *
 * The fact is "the session has not ended": a stored mark with exactly two
 * writers in pty-manager.ts, set where a run is adopted and cleared by the
 * session's end. It is NOT "a process is registered" (isSessionWritable), and
 * the two differ at the kill, between the kill and the exit, after a write
 * error, with a parked session end, and in the window between a process's
 * registration and its exit handler (H3). Each moment below also pins the two
 * answers beside it (isSessionWritable, isSessionLiveOrStarting) and how many
 * exits the window was sent, so a step that moves the stores cannot move one
 * answer and leave another.
 *
 * The real pty-manager and session registry, a terminal tab on this computer
 * (node-pty and electron faked; nothing is started).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir, homedir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ throwMetaFor: null as string | null }))

class FakePty {
  pid = 4343
  cols = 80
  rows = 24
  process = 'sh'
  handleFlowControl = false
  dataCbs: Array<(d: string) => void> = []
  exitCbs: Array<(e: { exitCode: number; signal?: number }) => void> = []
  writeError: string | null = null
  resizeError: string | null = null
  kills = 0
  onData(cb: (d: string) => void) { this.dataCbs.push(cb); return { dispose() {} } }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void) { this.exitCbs.push(cb); return { dispose() {} } }
  write(_d: string) { if (this.writeError) throw Object.assign(new Error(this.writeError), { code: this.writeError }) }
  resize() { if (this.resizeError) throw Object.assign(new Error(this.resizeError), { code: this.resizeError }) }
  kill() { this.kills++ }
  pause() {}
  resume() {}
  clear() {}
  /** Its exit is reported: every exit listener, in order. */
  exit(code = 0) { for (const cb of [...this.exitCbs]) cb({ exitCode: code }) }
}
const ptys: FakePty[] = []
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  app: { getPath: () => process.env.TEMP ?? '/tmp' },
}))
vi.mock('node-pty', () => ({ spawn: () => { const p = new FakePty(); ptys.push(p); return p } }))
// The registry is real; its metadata write can be made to throw for one id, to open H3's window (it runs after the
// process is registered and before the exit handler is armed).
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    updateSessionMeta: (meta: { id: string }) => {
      if (meta.id === h.throwMetaFor) throw new Error('something between the registration and the exit handler threw')
      return real.updateSessionMeta(meta as never)
    },
  }
})

const { _setRootsForTest } = await import('../../../src/main/account-profiles')
const { spawnPty, killPty, writePty, resizePty, beginSpawnPreparation, isSessionWritable, isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
// The terminal tab starts no provider, but the spawn path reads the default one: a real one, its spawn surface faked.
const fakeProvider = Object.assign(Object.create(ClaudeProvider.prototype) as object, {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null,
  buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  getSshSettingsPath: () => '', getSshMcpConfigPath: () => '', configureRemoteSettings: () => '',
}) as unknown as import('../../../src/main/providers/types').SessionProvider

const sent: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, payload: unknown) => { sent.push([ch, payload]) } }, isDestroyed: () => false } as never
let sandbox = ''
let seq = 0
let id = ''
const TERMINAL = { shellOnly: true, cwd: homedir() } as const

const exits = (sid: string): unknown[] => sent.filter(([ch]) => ch === `pty:exit:${sid}`).map(([, code]) => code)
/** The three answers at one moment: live (the session has not ended), writable (a process is registered), live or starting. */
function expectAt(moment: string, live: boolean, writable: boolean, liveOrStarting: boolean, exitsSent: number): void {
  expect(isPtySessionLive(id), `${moment}: isPtySessionLive`).toBe(live)
  expect(isSessionWritable(id), `${moment}: isSessionWritable`).toBe(writable)
  expect(isSessionLiveOrStarting(id), `${moment}: isSessionLiveOrStarting`).toBe(liveOrStarting)
  expect(exits(id).length, `${moment}: exits sent to the window`).toBe(exitsSent)
}
/** A started terminal tab whose launch hold has gone (its typed input reaches the process). */
function startTerminal(): FakePty {
  spawnPty(win, id, TERMINAL)
  vi.advanceTimersByTime(400)
  return ptys[ptys.length - 1]
}

beforeEach(() => {
  vi.useFakeTimers()
  sandbox = mkdtempSync(join(tmpdir(), 'ccc-vitest-liveness-'))
  _setRootsForTest({ resourcesDir: sandbox, sharedRoot: join(sandbox, '.claude') })
  registerProvider(fakeProvider)
  ptys.length = 0
  sent.length = 0
  h.throwMetaFor = null
  id = `live-pin-${++seq}`
})
afterEach(() => {
  try { killPty(id, { reason: 'close' }) } catch { /* already gone */ }
  for (const p of ptys) p.exit(0)
  vi.clearAllTimers()
  vi.useRealTimers()
  _setRootsForTest(null)
  try { rmSync(sandbox, { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('isPtySessionLive: the session has not ended (a stored fact, not "a process is registered")', () => {
  it('a close: live from the adoption, through the kill and the wait for the exit, until the exit ends the session', () => {
    const proc = startTerminal()
    expectAt('adopted', true, true, true, 0)
    killPty(id, { reason: 'close' })
    expectAt('at the kill', true, false, false, 0)
    vi.advanceTimersByTime(5_000)
    expectAt('between the kill and the exit', true, false, false, 0)
    proc.exit(0)
    expectAt('after the exit', false, false, false, 1)
  })

  it('a process that ends by itself: its exit is the session\'s end', () => {
    const proc = startTerminal()
    proc.exit(3)
    expectAt('after its own exit', false, false, false, 1)
    expect(exits(id)).toEqual([3])
  })

  it('P3.1, a Restart whose old exit arrives after the next process is adopted: stale, the session stays live', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    expectAt('at the Restart\'s kill', true, false, false, 0)
    const next = startTerminal()
    expectAt('the next process adopted', true, true, true, 0)
    old.exit(0)
    expectAt('the old exit, stale', true, true, true, 0)
    next.exit(0)
    expectAt('the next process\'s exit', false, false, false, 1)
  })

  it('P3.2, a Restart whose old exit arrives before the next spawn: the session ends, then the next spawn makes it live again', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    old.exit(0)
    expectAt('the old exit, before the next spawn', false, false, false, 1)
    startTerminal()
    expectAt('the next process adopted', true, true, true, 1)
  })

  it('P3.3, a Restart whose old exit arrives while the next start is pending: the end is parked, live until the start lands', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, null)
    expectAt('a start pending', true, false, true, 0)
    old.exit(0)
    expectAt('the session end parked on the pending start', true, false, true, 0)
    prep.spawn(TERMINAL)
    expectAt('the start landed (the parked end dropped)', true, true, true, 0)
  })

  it('a parked session end that is let go (the pending start abandoned): the session ends then, once', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, null)
    old.exit(0)
    prep.abandon()
    expectAt('the parked end ran', false, false, false, 1)
  })

  it('two pending starts in a row: the second inherits the parked end, and abandoning it ends the session once', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    beginSpawnPreparation(win, id, null)
    old.exit(0)
    const second = beginSpawnPreparation(win, id, null)
    expectAt('the second start pending, the end handed over', true, false, true, 0)
    second.abandon()
    expectAt('the inherited end ran', false, false, false, 1)
  })

  it('a fresh pending start: not live (nothing was adopted), but live or starting', () => {
    const prep = beginSpawnPreparation(win, id, null)
    expectAt('a fresh start pending', false, false, true, 0)
    prep.spawn(TERMINAL)
    expectAt('it landed', true, true, true, 0)
  })

  it('P8, a write error: the process is no longer the session\'s and is not killed, the session stays live, and its exit is still the session\'s end', () => {
    const proc = startTerminal()
    proc.writeError = 'EPIPE'
    writePty(id, 'ls\r')
    expectAt('after the write error', true, false, false, 0)
    expect(proc.kills, 'the process is not killed').toBe(0)
    proc.exit(0)
    expectAt('its exit', false, false, false, 1)
  })

  it('P8, a resize error: as a write error', () => {
    const proc = startTerminal()
    proc.resizeError = 'EIO'
    resizePty(id, 100, 30)
    expectAt('after the resize error', true, false, false, 0)
    expect(proc.kills, 'the process is not killed').toBe(0)
    proc.exit(0)
    expectAt('its exit', false, false, false, 1)
  })

  it('H3\'s window, as today: a throw after the registration and before the exit handler leaves a registered process that is not live', () => {
    h.throwMetaFor = id
    expect(() => spawnPty(win, id, TERMINAL)).toThrow(/between the registration and the exit handler/)
    expectAt('in H3\'s window', false, true, true, 0)
    killPty(id, { reason: 'close' })
    expectAt('a close of it', false, false, false, 0)
  })
})
