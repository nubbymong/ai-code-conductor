/**
 * beta.34 S2.4: a tab's input, pinned on the base
 * before it moves onto the run (plan S2.4). What writePty does with a write,
 * as the user meets it:
 *
 *  - the launch line's hold: a write in the 300 ms before the launch line is
 *    held, not typed into the bare shell, and given once the line is written;
 *  - replay in order: the held writes start in the order they were typed;
 *  - chunking at 256: a write longer than 256 is given in 256-unit chunks
 *    12 ms apart, held or not; 256 or less is one write;
 *  - the 300 ms repeat check: a submitted write (two or more characters
 *    ending in a carriage return or a line feed) the same as the last one,
 *    within 300 ms, is suppressed; keystrokes never are;
 *  - the dropped write during a refresh wait: a spawn waiting for its
 *    account's refresh has no process, and a write meanwhile is dropped,
 *    logged by its size, and never given to the process that follows.
 *  - a run that is not its tab's process any more (killed, replaced, ended,
 *    its pipe closed) lets go of its input: nothing it held, and not the last
 *    line the user submitted, stays behind it.
 *
 * The real pty-manager, a terminal tab on this computer (node-pty and
 * electron faked; nothing is started), as tests/unit/sessions/session-liveness.test.ts
 * drives it. The log is read in memory (debug-logger faked): what a line
 * says about a write is its size, never its text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir, homedir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({
  /** Every line logged, in order. */
  logs: [] as string[],
  /** What the screen's question read was told of, in order: a tab's id and what went in. */
  questionKeys: [] as Array<[string, string]>,
  /** What the CLI setup terminal was given. */
  cliSetup: [] as string[],
}))

class FakePty {
  pid = 4545
  cols = 80
  rows = 24
  process = 'sh'
  handleFlowControl = false
  dataCbs: Array<(d: string) => void> = []
  exitCbs: Array<(e: { exitCode: number; signal?: number }) => void> = []
  written: string[] = []
  /** An error code the next writes fail with (a closed pipe: EPIPE), or null. */
  failWith: string | null = null
  onData(cb: (d: string) => void) { this.dataCbs.push(cb); return { dispose() {} } }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void) { this.exitCbs.push(cb); return { dispose() {} } }
  write(d: string) { if (this.failWith) throw Object.assign(new Error('write failed'), { code: this.failWith }); this.written.push(d) }
  resize() {}
  kill() {}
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
vi.mock('../../../src/main/question-watch', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/question-watch')>()
  return { ...real, questionScreenKey: (sid: string, data: string) => { h.questionKeys.push([sid, data]); real.questionScreenKey(sid, data) } }
})
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  const keep = (...args: unknown[]): void => { h.logs.push(args.map(String).join(' ')) }
  return { ...real, logInfo: keep, logWarn: keep, logError: keep, logDebug: () => {} }
})
// The setup screen's CLI terminal (not a tab): what it is given. The rest as the unit setup's own stand-in.
vi.mock('../../../src/main/ipc/setup-handlers', async () => {
  const { MOCK_RESOURCES } = await import('../../helpers/test-tmp')
  return { getResourcesDirectory: () => MOCK_RESOURCES, getDataDirectory: () => MOCK_RESOURCES, registerSetupHandlers: () => {}, writeCliSetupPty: (data: string) => { h.cliSetup.push(data) } }
})
// A launch on an account only (the refresh-wait case): its wait is superseded before it ends, so the project check
// is never answered, and the account's folder is not linked or checked. A terminal with no account reaches none of these.
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  gateManagedLaunchDirs: () => new Promise<never>(() => {}),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/account-profiles')>()
  return {
    ...real,
    setupProfileLinks: () => {},
    checkProfileCredentialFolders: () => Promise.resolve(),
    withProfileHome: (...args: Parameters<typeof real.withProfileHome>) => {
      const [env, home] = args
      if (!home) return real.withProfileHome(...args)
      return { ...env }
    },
  }
})

const { _setRootsForTest, getProfileConfigDir } = await import('../../../src/main/account-profiles')
const { spawnPty, killPty, writePty, beginSpawnPreparation, isSessionWritable, isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { sessionStoresForTest, lifecycleCore } = await import('../../../src/main/sessions/launch-bindings')
const { currentRun } = await import('../../../src/main/sessions/session-directory')
const { repeatOf, noteUserKeys, userKeysOf } = await import('../../../src/main/sessions/run-input')
const consumers = await import('../../../src/main/profile-consumers')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
// The terminal tab starts no provider, but the spawn path reads the default one: a real one, its spawn surface faked.
const fakeProvider = Object.assign(Object.create(ClaudeProvider.prototype) as object, {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null,
  buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
}) as unknown as import('../../../src/main/providers/types').SessionProvider

const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
let sandbox = ''
let seq = 0
let id = ''
const TERMINAL = { shellOnly: true, cwd: homedir() } as const
/** A terminal whose launch line runs a program once its shell opens. */
const WITH_LINE = { ...TERMINAL, terminalOptions: { command: 'mytool' } } as const

const last = (): FakePty => ptys[ptys.length - 1]
/** A started terminal tab whose launch hold has gone (its typed input reaches the process). */
function startTerminal(): FakePty {
  spawnPty(win, id, TERMINAL)
  vi.advanceTimersByTime(400)
  return last()
}
/** What the tab's input holds now, as the teardown ledger reads it. */
const held = (sid: string): { hold: boolean | null; writes: boolean | null; lastSubmit: boolean | null } => {
  const s = sessionStoresForTest(sid)
  return { hold: s.launchPendingSessions, writes: s.pendingWrites, lastSubmit: s.recentWrites }
}
/** What the process was given from its `from`th write on. */
const givenFrom = (p: FakePty, from: number): string[] => p.written.slice(from)

beforeEach(() => {
  vi.useFakeTimers()
  sandbox = mkdtempSync(join(tmpdir(), 'ccc-vitest-run-input-'))
  _setRootsForTest({ resourcesDir: sandbox, sharedRoot: join(sandbox, '.claude') })
  registerProvider(fakeProvider)
  ptys.length = 0
  h.logs.length = 0
  h.cliSetup.length = 0
  id = `input-pin-${++seq}`
})
afterEach(() => {
  try { killPty(id, { reason: 'close' }) } catch { /* already gone */ }
  for (const p of ptys) p.exit(0)
  consumers._resetProfileConsumersForTest()
  vi.clearAllTimers()
  vi.useRealTimers()
  _setRootsForTest(null)
  try { rmSync(sandbox, { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('the launch line\'s hold: typed before the launch line is written, held, then given after it', () => {
  it('nothing reaches the bare shell; at the hold\'s end the launch line goes first, then the held writes in the order typed', () => {
    spawnPty(win, id, WITH_LINE)
    const proc = last()
    writePty(id, 'one\r')
    writePty(id, 'tw')
    writePty(id, 'o\r')
    expect(proc.written, 'nothing typed into the bare shell').toEqual([])
    expect(held(id), 'held behind the launch line').toEqual({ hold: true, writes: true, lastSubmit: true })
    vi.advanceTimersByTime(299)
    expect(proc.written, 'still held at 299 ms').toEqual([])
    vi.advanceTimersByTime(1)
    const line = proc.written.indexOf('mytool\r')
    expect(line, 'the launch line was written').toBeGreaterThanOrEqual(0)
    expect(givenFrom(proc, line), 'the launch line, then the held writes in order').toEqual(['mytool\r', 'one\r', 'tw', 'o\r'])
    expect(held(id), 'the hold is over and nothing is held').toEqual({ hold: false, writes: false, lastSubmit: true })
    writePty(id, 'three\r')
    expect(proc.written.at(-1), 'after the hold a write goes straight in').toBe('three\r')
  })

  it('a terminal with no launch command holds too, until its folder line is written', () => {
    spawnPty(win, id, TERMINAL)
    const proc = last()
    writePty(id, 'ls\r')
    expect(proc.written).toEqual([])
    vi.advanceTimersByTime(300)
    expect(proc.written.at(-1)).toBe('ls\r')
    expect(proc.written.filter((s) => s === 'ls\r')).toHaveLength(1)
  })

  // Red on the base: the hold and the held writes were keyed by the tab, so the first launch's timer, finding its run
  // replaced, let go of the second run's hold and dropped its held write, and the next write went to the bare shell.
  it('a Restart inside the 300 ms: the first launch\'s timer leaves the new run\'s hold and held writes alone', () => {
    spawnPty(win, id, WITH_LINE)
    vi.advanceTimersByTime(100)
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, WITH_LINE)
    const next = last()
    writePty(id, 'asked\r')
    vi.advanceTimersByTime(250)
    expect(held(id), 'at 350 ms, after the first launch\'s timer: still held').toEqual({ hold: true, writes: true, lastSubmit: true })
    writePty(id, 'second\r')
    expect(next.written, 'nothing typed into the new bare shell').toEqual([])
    vi.advanceTimersByTime(50)
    const line = next.written.indexOf('mytool\r')
    expect(givenFrom(next, line), 'its own launch line, then both held writes').toEqual(['mytool\r', 'asked\r', 'second\r'])
  })

  it('a hold whose run is killed inside the 300 ms gives nothing to anyone', () => {
    spawnPty(win, id, WITH_LINE)
    const proc = last()
    writePty(id, 'lost\r')
    killPty(id, { reason: 'close' })
    vi.advanceTimersByTime(400)
    expect(proc.written, 'not the launch line, not the held write').toEqual([])
  })
})

describe('replay in order, and chunking at 256', () => {
  // Each held write STARTS in the order typed: a long one's first chunk at once, its later chunks 12 ms apart, so a
  // short write typed after it lands between its first and second chunk (as on the live path).
  it('held writes around a long paste: each starts in the order typed, the paste in chunks of 256', () => {
    spawnPty(win, id, WITH_LINE)
    const proc = last()
    writePty(id, 'a\r')
    writePty(id, 'p'.repeat(600))
    writePty(id, 'b\r')
    vi.advanceTimersByTime(300)
    const line = proc.written.indexOf('mytool\r')
    expect(givenFrom(proc, line + 1), 'at the hold\'s end').toEqual(['a\r', 'p'.repeat(256), 'b\r'])
    vi.advanceTimersByTime(12)
    vi.advanceTimersByTime(12)
    expect(givenFrom(proc, line + 1), 'and the paste\'s rest, 12 ms apart').toEqual(['a\r', 'p'.repeat(256), 'b\r', 'p'.repeat(256), 'p'.repeat(88)])
  })

  it('held: 256 is one write, 257 is a chunk of 256 and then one of 1', () => {
    spawnPty(win, id, WITH_LINE)
    const proc = last()
    writePty(id, 'q'.repeat(256))
    writePty(id, 'r'.repeat(257))
    vi.advanceTimersByTime(300)
    const line = proc.written.indexOf('mytool\r')
    expect(givenFrom(proc, line + 1)).toEqual(['q'.repeat(256), 'r'.repeat(256)])
    vi.advanceTimersByTime(12)
    expect(givenFrom(proc, line + 1)).toEqual(['q'.repeat(256), 'r'.repeat(256), 'r'])
  })

  it('live: 256 is one write, 257 is a chunk of 256 and then one of 1', () => {
    const proc = startTerminal()
    const from = proc.written.length
    writePty(id, 's'.repeat(256))
    expect(givenFrom(proc, from)).toEqual(['s'.repeat(256)])
    writePty(id, 't'.repeat(257))
    expect(givenFrom(proc, from)).toEqual(['s'.repeat(256), 't'.repeat(256)])
    vi.advanceTimersByTime(12)
    expect(givenFrom(proc, from)).toEqual(['s'.repeat(256), 't'.repeat(256), 't'])
  })
})

describe('the 300 ms repeat check', () => {
  it('the same submitted write within 300 ms is suppressed, and the log names its size, not its text', () => {
    const proc = startTerminal()
    const from = proc.written.length
    writePty(id, 'deploy\r')
    writePty(id, 'deploy\r')
    expect(givenFrom(proc, from)).toEqual(['deploy\r'])
    const line = h.logs.find((l) => l.includes(`DUPLICATE SUBMIT SUPPRESSED for ${id}`))
    expect(line, 'the suppression is logged').toBeDefined()
    expect(line).toContain('7 bytes')
    expect(h.logs.some((l) => l.includes('deploy')), 'the text is never logged').toBe(false)
    vi.advanceTimersByTime(299)
    writePty(id, 'deploy\r')
    expect(givenFrom(proc, from), 'at 299 ms: still a repeat').toEqual(['deploy\r'])
    vi.advanceTimersByTime(1)
    writePty(id, 'deploy\r')
    expect(givenFrom(proc, from), 'at 300 ms: given').toEqual(['deploy\r', 'deploy\r'])
  })

  // Review round 1 (NIT): the dropped-write line counts bytes (Buffer.byteLength); this one counted UTF-16 units under the same word.
  it('the log counts bytes, as the dropped-write line does: a write with an accent is more bytes than characters', () => {
    startTerminal()
    writePty(id, 'caf\u00e9\r')
    writePty(id, 'caf\u00e9\r')
    const line = h.logs.find((l) => l.includes(`DUPLICATE SUBMIT SUPPRESSED for ${id}`))
    expect(line, 'the suppression is logged').toBeDefined()
    expect(line).toContain('6 bytes')
    // A logged temp folder's name is random (CI run 48714809074: ccc-vitest-caf83d09), so it is left out before the check.
    expect(h.logs.some((l) => l.replace(/ccc-[\w-]+/g, '').includes('caf')), 'the text is never logged').toBe(false)
  })

  it('only the last submitted write is compared; keystrokes and a lone carriage return always pass', () => {
    const proc = startTerminal()
    const from = proc.written.length
    writePty(id, 'ls\r')
    writePty(id, 'pwd\n')
    writePty(id, 'ls\r')
    writePty(id, 'l')
    writePty(id, 'l')
    writePty(id, '\r')
    writePty(id, '\r')
    expect(givenFrom(proc, from)).toEqual(['ls\r', 'pwd\n', 'ls\r', 'l', 'l', '\r', '\r'])
  })

  it('a write held behind the launch line counts: its repeat inside 300 ms is suppressed, not held twice', () => {
    spawnPty(win, id, WITH_LINE)
    const proc = last()
    writePty(id, 'ask\r')
    writePty(id, 'ask\r')
    vi.advanceTimersByTime(300)
    expect(proc.written.filter((s) => s === 'ask\r')).toHaveLength(1)
  })

  it('a Restart\'s next process takes the same line at once: the check does not carry over to it', () => {
    const old = startTerminal()
    writePty(id, 'again\r')
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, TERMINAL)
    const next = last()
    writePty(id, 'again\r')
    vi.advanceTimersByTime(300)
    expect(old.written.filter((s) => s === 'again\r'), 'the old process had it once').toHaveLength(1)
    expect(next.written.filter((s) => s === 'again\r'), 'the next process has it too').toHaveLength(1)
  })

  it('the CLI setup terminal (the setup screen\'s, not a tab): its writes go to it, and a repeat within 300 ms is suppressed there too', () => {
    writePty('__cli_setup__', 'y\r')
    writePty('__cli_setup__', 'y\r')
    writePty('__cli_setup__', 'n')
    writePty('__cli_setup__', 'n')
    expect(h.cliSetup).toEqual(['y\r', 'n', 'n'])
    vi.advanceTimersByTime(300)
    writePty('__cli_setup__', 'y\r')
    expect(h.cliSetup, 'at 300 ms it passes').toEqual(['y\r', 'n', 'n', 'y\r'])
  })
})

describe('the dropped write during a refresh wait', () => {
  it('a spawn waiting for its account\'s refresh: a write meanwhile is dropped, logged by its size, and never given to the process that follows', () => {
    const profileId = `input-acct-${seq}`
    mkdirSync(getProfileConfigDir(profileId), { recursive: true })
    consumers.noteProfileRefreshInFlight(profileId, new Promise<void>(() => {}))
    spawnPty(win, id, { shellOnly: true, profileId, cwd: sandbox })
    expect(isSessionWritable(id), 'no process yet').toBe(false)
    expect(isSessionLiveOrStarting(id), 'its start is pending').toBe(true)
    writePty(id, 'whoami\r')
    const line = h.logs.find((l) => l.includes(`Dropped write for ${id}`))
    expect(line, 'the drop is logged').toBeDefined()
    expect(line).toContain('7 bytes')
    expect(h.logs.some((l) => l.includes('whoami')), 'the text is never logged').toBe(false)
    expect(held(id).writes, 'nothing is held for it').toBe(false)
    expect(ptys, 'no process while it waits').toHaveLength(0)
    // The next spawn of the tab takes the wait's place (a newer spawn supersedes a wait), and its process starts.
    const proc = startTerminal()
    expect(proc.written.includes('whoami\r'), 'the dropped write is not given to the process that follows').toBe(false)
    writePty(id, 'whoami\r')
    expect(proc.written.at(-1), 'the user\'s own resend is given').toBe('whoami\r')
  })
})

// Plan 1.5 H6, the deciding test: is a write made when the tab has no process ever given to a process? Read from the
// code it is not: every spawn opens with its own kill, whose cleanup drops what was buffered, and only the launch
// line's hold is replayed. Each way a tab can be without a process, then a process for it.
describe('H6: a write made when the tab has no process is never given to the process that follows', () => {
  const ofMark = (p: FakePty, mark: string): string[] => p.written.filter((s) => s.length > 0 && [...s].every((c) => c === mark))

  it('before the tab\'s first spawn (a partner terminal not shown yet)', () => {
    writePty(id, 'early\r')
    writePty(id, 'e'.repeat(300))
    const proc = startTerminal()
    vi.advanceTimersByTime(1_000)
    expect(proc.written.includes('early\r')).toBe(false)
    expect(ofMark(proc, 'e')).toEqual([])
  })

  it('while its spawn is being prepared', () => {
    const prep = beginSpawnPreparation(win, id, null)
    writePty(id, 'prepared\r')
    prep.spawn(TERMINAL)
    vi.advanceTimersByTime(1_000)
    expect(last().written.includes('prepared\r')).toBe(false)
  })

  it('after its process ended, the tab left open, and then started again', () => {
    const first = startTerminal()
    first.exit(0)
    writePty(id, 'late\r')
    writePty(id, 'l'.repeat(300))
    const next = startTerminal()
    vi.advanceTimersByTime(1_000)
    for (const proc of [first, next]) {
      expect(proc.written.includes('late\r')).toBe(false)
      expect(ofMark(proc, 'l')).toEqual([])
    }
  })

  it('after a Restart\'s kill, before its next spawn', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    writePty(id, 'between\r')
    const next = startTerminal()
    vi.advanceTimersByTime(1_000)
    expect(old.written.includes('between\r')).toBe(false)
    expect(next.written.includes('between\r')).toBe(false)
  })
})

// Plan 1.5 H6, the fix the verdict above asks for: a write that would never be given is not kept. It is dropped at
// once, and one plain line names the tab and the byte count, never the text.
describe('H6: such a write is dropped at once and logged by its size, never held', () => {
  const dropLine = (): string | undefined => h.logs.find((l) => l.includes(`Dropped write for ${id} `))
  const expectDropped = (why: string): void => {
    expect(held(id).writes, 'nothing is held for the tab').toBe(false)
    expect(dropLine(), 'one line says it was dropped').toBe(`[pty] Dropped write for ${id} (8 bytes): ${why}`)
    expect(h.logs.filter((l) => l.includes(`Dropped write for ${id} `)), 'one line a write').toHaveLength(1)
    expect(h.logs.some((l) => l.includes('zebra')), 'the text is never logged').toBe(false)
  }

  it('before the tab\'s first spawn', () => {
    writePty(id, 'zebra\u00e9\r')
    expectDropped('it has no process')
  })

  it('while its spawn is being prepared', () => {
    beginSpawnPreparation(win, id, null)
    writePty(id, 'zebra\u00e9\r')
    expectDropped('its spawn has not started')
  })

  it('after its process ended, the tab left open', () => {
    startTerminal().exit(0)
    writePty(id, 'zebra\u00e9\r')
    expectDropped('it has no process')
  })

  it('after a Restart\'s kill, before its next spawn', () => {
    startTerminal()
    killPty(id, { reason: 'restart' })
    writePty(id, 'zebra\u00e9\r')
    expectDropped('it has no process')
  })
})

// Review round 1 (MINOR): the input moved onto the run, so a run that stops being its tab's process (dropRun, or a
// replacement) must let it go itself. Before the move the kill's cleanup emptied the tab's stores; a run object whose
// exit is never reported (plan 1.5 H2) is kept by its listeners, and would keep the user's last submitted line with it.
describe('a run that is not its tab\'s process any more lets go of its input', () => {
  const EMPTY = { launchPending: false, pending: [], lastSubmit: null, userKeys: 0 }
  const lateDrops = (): string[] => h.logs.filter((l) => l.includes('held write(s)') && l.includes(id))

  it('killed inside the 300 ms: its held writes and last submit go at the kill, and its timer has nothing left to drop', () => {
    spawnPty(win, id, WITH_LINE)
    const run = currentRun(id)!
    writePty(id, 'lost\r')
    expect(run.input, 'held while the line is queued').toEqual({ launchPending: true, pending: ['lost\r'], lastSubmit: { data: 'lost\r', at: expect.any(Number) }, userKeys: 0 })
    noteUserKeys(id, 'lost\r')
    expect(run.input.userKeys, 'the key is counted before the drop').toBe(1)
    killPty(id, { reason: 'close' })
    expect(run.input, 'let go at the kill').toEqual(EMPTY)
    vi.advanceTimersByTime(400)
    expect(lateDrops(), 'the timer found nothing held, as before the move: it logs nothing').toEqual([])
  })

  it('replaced by a Restart\'s next run: the old run keeps nothing, the new one has its own', () => {
    const old = startTerminal()
    const oldRun = currentRun(id)!
    writePty(id, 'before\r')
    expect(oldRun.input.lastSubmit?.data).toBe('before\r')
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, WITH_LINE)
    expect(currentRun(id)).not.toBe(oldRun)
    expect(oldRun.input).toEqual(EMPTY)
    writePty(id, 'after\r')
    expect(currentRun(id)?.input.pending, 'the new run\'s own').toEqual(['after\r'])
    expect(old.written.includes('after\r')).toBe(false)
  })

  it('its process ended: the line the user submitted last is not kept behind it', () => {
    const proc = startTerminal()
    const run = currentRun(id)!
    writePty(id, 'secret\r')
    expect(run.input.lastSubmit?.data).toBe('secret\r')
    proc.exit(0)
    expect(currentRun(id), 'no longer the tab\'s').toBeNull()
    expect(run.input).toEqual(EMPTY)
  })

  it('its pipe closed (a write failed): it is no longer the tab\'s, and keeps nothing', () => {
    const proc = startTerminal()
    const run = currentRun(id)!
    writePty(id, 'secret\r')
    expect(run.input.lastSubmit?.data).toBe('secret\r')
    proc.failWith = 'EPIPE'
    expect(() => writePty(id, 'x')).not.toThrow()
    expect(currentRun(id), 'dropped, not killed').toBeNull()
    expect(run.input).toEqual(EMPTY)
  })
})

describe('the repeat check on its own (sessions/run-input.ts repeatOf)', () => {
  it('a submitted write is two or more characters ending in a carriage return or a line feed; a repeat is the same one within 300 ms', () => {
    const input = { lastSubmit: null as { data: string; at: number } | null }
    expect(repeatOf(input, 'go\r', 1_000)).toBeNull()
    expect(input.lastSubmit).toEqual({ data: 'go\r', at: 1_000 })
    expect(repeatOf(input, 'go\r', 1_299), 'how far apart').toBe(299)
    expect(input.lastSubmit, 'a suppressed repeat does not move the window').toEqual({ data: 'go\r', at: 1_000 })
    expect(repeatOf(input, 'go\r', 1_300)).toBeNull()
    expect(repeatOf(input, 'go\n', 1_301), 'another line').toBeNull()
    for (const keystroke of ['g', '\r', '\n', '\x1b[A', 'go']) expect(repeatOf(input, keystroke, 1_302), JSON.stringify(keystroke)).toBeNull()
    expect(input.lastSubmit, 'a keystroke is never the last submit').toEqual({ data: 'go\n', at: 1_301 })
  })
})

// 2.1.3-beta.42: a key of the user's and the app's own typing, as the Needs you question read (#861) and the count of the
// user's keys (#853) see them. The count is the window's channel's (pty:write); the question read is writePty's.
describe('a write into a tab, and what main\'s Codex door types', () => {
  it('a write into a tab is told to the screen\'s question read and is no key of the user\'s by itself; the door\'s writer goes straight into the process and is told to neither', () => {
    const proc = startTerminal()
    h.questionKeys.length = 0
    writePty(id, 'y')
    expect(h.questionKeys).toEqual([[id, 'y']])
    expect(userKeysOf(id)).toBe(0)
    // The writer a Codex run's screen is opened with, and so the one the app types through.
    lifecycleCore().codexRunWriters(proc as never).write('typed by the app')
    expect(proc.written.at(-1)).toBe('typed by the app')
    expect(h.questionKeys).toEqual([[id, 'y']])
    expect(userKeysOf(id)).toBe(0)
  })
})
