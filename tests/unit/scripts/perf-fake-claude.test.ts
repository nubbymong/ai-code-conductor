/**
 * [host] The fake Claude CLI's performance-harness switch
 * (scripts/readme-shots/stage/fake-claude.js and fake-mode.js): with no
 * `mode` in its fake-stage.json (the README pipeline) it behaves exactly as
 * before the harness (status every 2 s, first frame on the first tick, the
 * file read once); with a mode, an idle CLI rests at its prompt, a switch to
 * busy is picked up from the file, a half-written file keeps the last mode,
 * and the file is read again only when it changed; a copy's status names
 * its own transcript, any other conversation keeps its own.
 *
 * The load knobs (the beta.33 probes, fake-mode.js): off unless the file has
 * `load` (a harness CLI without it keeps its timers and writes); with them,
 * the status file at its rate with its duration and tokens moving on every
 * write, the busy chunks at their rate in their three shapes and sizes, the
 * profile's .claude.json rewritten at its size and period inside the staging
 * root only (once a period between all the CLIs that share it, a late timer
 * and a slow write included), and the fill lines once each time fill begins.
 *
 * The hooks knob (OPT40 PR 1): off unless `load` has hooksPerSec; then, while busy, hooksPerSec
 * hook events a second POSTed as Claude Code posts them, to the address (loopback only) and with
 * the headers of the http hook in the session's own settings file (--settings), each a 6 KB JSON
 * body, PreToolUse and PostToolUse in turn; off when the file names no such address.
 *
 * The script runs here inside a function with stand-ins for require, fs,
 * process and the timers: nothing is started, read from or written to disk
 * (content.js and fake-mode.js are the real modules).
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import path from 'path'
import { helperHooksBlockFor } from '../../../src/main/hooks/helper-hook-commands'

const STAGE_DIR = path.resolve(__dirname, '..', '..', '..', 'scripts', 'readme-shots', 'stage')
const SRC = readFileSync(path.join(STAGE_DIR, 'fake-claude.js'), 'utf8')
const real = createRequire(path.join(STAGE_DIR, 'fake-claude.js'))
const CONTENT = real('./content.js')
type Knobs = { statusPerSec: number; chunksPerSec: number; hooksPerSec: number; profileJsonBytes: number; profileJsonEverySec: number; root: string; fillLines: number }
const MODE = real('./fake-mode.js') as {
  modeReader: (file: string, initial?: string, fsx?: unknown) => () => string
  loadKnobs: (raw: unknown) => Knobs
  chunksDue: (elapsedMs: number, perSec: number, emitted: number, max?: number) => number
  chunkKind: (i: number) => string
  insideRoot: (child: string, root: string, platform?: string) => boolean
  profileJsonText: (base: string, bytes: number, stamp: number) => string | null
  profileJsonRewriter: (o: Record<string, unknown>) => () => string
  fillLine: (i: number) => string
  hookTarget: (settingsText: string, root?: string, platform?: string) => { kind: string; url?: string; headers?: Record<string, string>; program?: string; args?: string[]; timeoutMs?: number } | null
  shellWords: (command: string) => string[] | null
  hookEvent: (i: number, o: { sessionId: string; cwd: string; transcriptPath: string }) => { kind: string; body: string }
  FILL_LINES: number
  HOOK_BYTES: number
}
const PROMO = '6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f'

/** A stand-in for http: each request is kept, with its options and the body it was ended with. */
type HttpCall = { options: Record<string, any>; body: string; destroyed: boolean }
type HttpStub = { request: (options: Record<string, any>, cb?: (res: { resume: () => void }) => void) => unknown; calls: HttpCall[] }
function httpStub(): HttpStub {
  const calls: HttpCall[] = []
  return {
    calls,
    request(options, cb) {
      const call: HttpCall = { options, body: '', destroyed: false }
      calls.push(call)
      const handlers: Record<string, () => void> = {}
      return {
        on: (e: string, h: () => void) => { handlers[e] = h },
        end: (body: string) => { call.body = String(body); if (cb) cb({ resume: () => undefined }) },
        destroy: () => { call.destroyed = true },
      }
    },
  }
}

/** A stand-in for child_process.spawn: each start is kept, with what it was given and the stdin it was ended with. */
type SpawnCall = { program: string; args: string[]; options: Record<string, any>; input: string }
type ChildStub = { spawn: (program: string, args: string[], options: Record<string, any>) => unknown; calls: SpawnCall[]; exitAll: () => void }
function childStub(): ChildStub {
  const calls: SpawnCall[] = []
  const exits: Array<() => void> = []
  return {
    calls,
    exitAll: () => { while (exits.length) exits.shift()!() },
    spawn(program, args, options) {
      const call: SpawnCall = { program, args, options, input: '' }
      calls.push(call)
      const handlers: Record<string, () => void> = {}
      exits.push(() => handlers.exit?.())
      return {
        on: (e: string, h: () => void) => { handlers[e] = h },
        stdin: { on: () => undefined, end: (body: string) => { call.input = String(body) } },
        kill: () => undefined,
      }
    },
  }
}

type Fake = {
  out: () => string
  chunks: string[]
  disk: Map<string, string>
  intervals: Array<{ ms: number; fn: () => void }>
  reads: () => number
  stats: () => number
  writes: Array<{ file: string; text: string }>
  setStage: (text: string | null) => void
  settle: () => Promise<void>
}

/** Run fake-claude.js with stand-ins; `stage` is fake-stage.json's text (null: no file). */
function runFake(stage: string | null, { resume = PROMO, env = {} as Record<string, string>, files = {} as Record<string, string>, args = [] as string[], http = null as HttpStub | null, child = null as ChildStub | null } = {}): Fake {
  const out: string[] = []
  const intervals: Array<{ ms: number; fn: () => void }> = []
  const timeouts: Array<() => void> = []
  const writes: Array<{ file: string; text: string }> = []
  let stageText = stage
  let mtime = 1
  let reads = 0
  let stats = 0
  const isStage = (p: string) => path.basename(p) === 'fake-stage.json'
  // Other files a case gives (a profile's .claude.json, written long ago), what renames put in
  // their place, and their modification times (the clock's when written, as utimes sets them).
  const disk = new Map(Object.entries(files))
  const diskMtime = new Map([...disk.keys()].map((k) => [k, 0]))
  const fsStub = {
    readFileSync: (p: string) => { if (disk.has(p)) return disk.get(p); if (!isStage(p) || stageText === null) throw new Error('ENOENT ' + p); reads++; return stageText },
    statSync: (p: string) => {
      if (disk.has(p)) return { mtimeMs: diskMtime.get(p) ?? 0, size: disk.get(p)!.length }
      stats++
      if (!isStage(p) || stageText === null) throw new Error('ENOENT ' + p)
      return { mtimeMs: mtime, size: stageText.length }
    },
    mkdirSync: () => undefined,
    writeFileSync: (file: string, text: string) => { writes.push({ file, text }); if (disk.has(file) || file.endsWith('.perf-tmp')) { disk.set(file, text); diskMtime.set(file, Date.now()) } },
    renameSync: (from: string, to: string) => { if (disk.has(from)) { disk.set(to, disk.get(from)!); diskMtime.set(to, diskMtime.get(from) ?? Date.now()); disk.delete(from); diskMtime.delete(from) } },
    unlinkSync: (p: string) => { disk.delete(p); diskMtime.delete(p) },
    utimesSync: (p: string, _atime: number, mtimeSec: number) => { if (!disk.has(p)) throw new Error('ENOENT ' + p); diskMtime.set(p, mtimeSec * 1000) },
  }
  const req = (id: string) => {
    if (id === 'fs') return fsStub
    if (id === 'path') return path
    if (id === 'http') { if (!http) throw new Error('unexpected require http'); return http }
    if (id === 'child_process') { if (!child) throw new Error('unexpected require child_process'); return child }
    if (id.endsWith('content.js')) return CONTENT
    if (id.endsWith('fake-mode.js')) return { ...MODE, modeReader: (file: string, initial: string) => MODE.modeReader(file, initial, fsStub) }
    throw new Error('unexpected require ' + id)
  }
  const proc = {
    argv: ['node', path.join(STAGE_DIR, 'fake-claude.js'), '--resume', resume, ...args],
    env,
    stdout: { columns: 120, write: (s: string) => { out.push(s); return true } },
    stdin: { isTTY: false, setRawMode: () => undefined, resume: () => undefined, on: () => undefined },
    exit: (c: number) => { throw new Error('exit ' + c) },
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const script = new Function('require', 'process', 'setTimeout', 'setInterval', '__dirname', SRC)
  script(req, proc, (cb: () => void) => { timeouts.push(cb) }, (fn: () => void, ms: number) => { intervals.push({ fn, ms }) }, STAGE_DIR)
  return {
    out: () => out.join(''),
    chunks: out,
    disk,
    intervals,
    reads: () => reads,
    stats: () => stats,
    writes,
    setStage: (text) => { stageText = text; mtime++ },
    // Runs the scenario's sleeps one by one until nothing is waiting.
    settle: async () => {
      for (let i = 0; i < 200_000; i++) {
        await new Promise((r) => setImmediate(r))
        const next = timeouts.shift()
        if (!next) return
        next()
      }
      throw new Error('the scenario never finished')
    },
  }
}
const tick = (f: Fake, ms: number) => { for (const i of f.intervals) if (i.ms === ms) i.fn() }
const WORKING = 'esc to interrupt'
const PROMPT = 'accept edits on'

describe('the README pipeline: no mode in fake-stage.json', () => {
  it('writes its status on a plain 2 s timer, reads the file once, and draws its first frame on the first tick', async () => {
    const f = runFake(JSON.stringify({ statusDir: '', home: '' }))
    await f.settle()
    expect(f.intervals.map((i) => i.ms)).toEqual([2000, 120])
    expect(f.intervals[0].fn.name).toBe('writeStatus')
    expect(f.out()).not.toContain(WORKING)
    tick(f, 120)
    expect(f.out()).toContain(WORKING)
    tick(f, 2000)
    // Never looked at again, and no mode module loaded.
    expect([f.reads(), f.stats()]).toEqual([1, 0])
  })
})

describe('the harness: a mode in fake-stage.json', () => {
  it('draws an idle CLI resting at its prompt at once, and nothing more while idle', async () => {
    const f = runFake(JSON.stringify({ statusDir: '', home: '', mode: 'idle' }))
    await f.settle()
    expect(f.out()).toContain(PROMPT)
    expect(f.out()).not.toContain(WORKING)
    const before = f.out().length
    for (let i = 0; i < 5; i++) tick(f, 120)
    expect(f.out().length).toBe(before)
  })

  it('picks a switch to busy up from the file, and reads the file only when it changed', async () => {
    const f = runFake(JSON.stringify({ statusDir: '', home: '', mode: 'idle' }))
    await f.settle()
    tick(f, 2000)
    tick(f, 2000)
    const reads = f.reads()
    f.setStage(JSON.stringify({ statusDir: '', home: '', mode: 'busy' }))
    tick(f, 2000)
    expect(f.reads()).toBe(reads + 1)
    tick(f, 120)
    expect(f.out()).toContain(WORKING)
    tick(f, 2000)
    expect(f.reads()).toBe(reads + 1)
  })

  it('keeps its mode when the file is caught half written', async () => {
    const f = runFake(JSON.stringify({ statusDir: '', home: '', mode: 'idle' }))
    await f.settle()
    const before = f.out().length
    f.setStage('{"statusDir": "", "home": "", "mo')
    tick(f, 2000)
    tick(f, 120)
    expect(f.out().length).toBe(before)
    // Once the write completes it is read again.
    f.setStage(JSON.stringify({ statusDir: '', home: '', mode: 'busy' }))
    tick(f, 2000)
    tick(f, 120)
    expect(f.out()).toContain(WORKING)
  })
})

describe('the status a copy writes', () => {
  const COPY = '0f4c2b1a-1111-4222-8333-444455556666'
  const OTHER = '0f4c2b1a-9999-4888-8777-666655554444'
  const statusOf = async (resume: string) => {
    const f = runFake(JSON.stringify({ statusDir: 'S', home: 'H', mode: 'busy', copies: { [COPY]: PROMO } }), { resume, env: { CLAUDE_MULTI_SESSION_ID: 'abc' } })
    await f.settle()
    return JSON.parse(f.writes[0].text) as { transcriptPath: string }
  }

  it("names the copy's own transcript", async () => {
    expect((await statusOf(COPY)).transcriptPath).toMatch(new RegExp(`${COPY}\\.jsonl$`))
  })

  it('leaves the transcript of a conversation that is not a copy as content.js has it', async () => {
    // Not a copy and not seeded: drawn as the promo session, whose own transcript it names.
    expect((await statusOf(OTHER)).transcriptPath).toMatch(new RegExp(`${PROMO}\\.jsonl$`))
  })
})

describe('the mode reader', () => {
  const file = 'C:\\x\\fake-stage.json'
  const fsOf = (state: { text: string | null; mtime: number }, counts: { read: number }) => ({
    statSync: () => { if (state.text === null) throw new Error('ENOENT'); return { mtimeMs: state.mtime, size: state.text.length } },
    readFileSync: () => { counts.read++; if (state.text === null) throw new Error('ENOENT'); return state.text },
  })

  it('starts from the mode it is given and keeps it while the file is missing', () => {
    const counts = { read: 0 }
    const read = MODE.modeReader(file, 'idle', fsOf({ text: null, mtime: 1 }, counts))
    expect(read()).toBe('idle')
    expect(MODE.modeReader(file, 'nonsense', fsOf({ text: null, mtime: 1 }, counts))()).toBe('busy')
  })

  it('reads again only when the time or size changed, and ignores a mode it does not know', () => {
    const counts = { read: 0 }
    const state = { text: JSON.stringify({ mode: 'busy' }) as string | null, mtime: 1 }
    const read = MODE.modeReader(file, 'idle', fsOf(state, counts))
    expect([read(), read(), read()]).toEqual(['busy', 'busy', 'busy'])
    expect(counts.read).toBe(1)
    state.text = JSON.stringify({ mode: 'sleepy' }); state.mtime = 2
    expect(read()).toBe('busy')
    state.text = '{"mode": "id'; state.mtime = 3
    expect(read()).toBe('busy')
    expect(read()).toBe('busy')
    expect(counts.read).toBe(4) // the half-written file is tried again
  })
})

describe('the load knobs: off unless fake-stage.json has `load`', () => {
  afterEach(() => { vi.useRealTimers() })
  // A staging root of this machine's own path shape: nothing is read from or written to it (fs is a stand-in).
  const ROOT = path.resolve('perf-knob-stage')
  const HOME = path.join(ROOT, 'account-profiles', 'acct-1')
  const PROFILE = path.join(HOME, '.claude.json')
  const SEEDED = JSON.stringify({ numStartups: 212, oauthAccount: { emailAddress: 'someone@example.invalid' }, projects: {} })
  const stageWith = (mode: string, load?: Record<string, unknown>) => JSON.stringify({ statusDir: 'S', home: 'H', mode, ...(load ? { load } : {}) })
  /** Runs the 'ms' timers `times` times, moving the clock on by `ms` before each run. */
  const advance = (f: Fake, ms: number, times: number) => { for (let i = 0; i < times; i++) { vi.setSystemTime(Date.now() + ms); tick(f, ms) } }

  it('keeps a harness CLI with no load on its own timers: no status, chunk or profile timer of the knobs, no profile write', async () => {
    const f = runFake(stageWith('busy'), { env: { CLAUDE_MULTI_SESSION_ID: 'abc', USERPROFILE: HOME }, files: { [PROFILE]: SEEDED } })
    await f.settle()
    expect(f.intervals.map((i) => i.ms)).toEqual([2000, 120])
    tick(f, 2000)
    tick(f, 120)
    expect(f.disk.get(PROFILE) === SEEDED, 'the file is as it was without load').toBe(true)
    expect(f.writes.every((w) => !w.file.endsWith('.perf-tmp'))).toBe(true)
  })

  it('writes the status file statusPerSec times a second while busy, its duration following the clock and its tokens moving on every write', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('busy', { statusPerSec: 2 }), { env: { CLAUDE_MULTI_SESSION_ID: 'abc' } })
    await f.settle()
    expect(f.intervals.map((i) => i.ms)).toContain(500)
    const before = f.writes.length
    advance(f, 500, 10)
    // The 2 s timer adds none while busy: the knob's own timer writes them all.
    tick(f, 2000)
    const status = f.writes.slice(before).map((w) => JSON.parse(w.text) as { totalDurationMs: number; outputTokens: number })
    expect(status).toHaveLength(10)
    for (let i = 1; i < status.length; i++) {
      expect(status[i].totalDurationMs - status[i - 1].totalDurationMs).toBe(500)
      expect(status[i].outputTokens).toBeGreaterThan(status[i - 1].outputTokens)
    }
  })

  it('moves the duration and the tokens even when two writes come 100 ms apart (a late timer)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('busy', { statusPerSec: 2 }), { env: { CLAUDE_MULTI_SESSION_ID: 'abc' } })
    await f.settle()
    const before = f.writes.length
    for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + 100); tick(f, 500) }
    const status = f.writes.slice(before).map((w) => JSON.parse(w.text) as { totalDurationMs: number; outputTokens: number })
    expect(status).toHaveLength(3)
    for (let i = 1; i < status.length; i++) {
      expect(status[i].totalDurationMs).toBeGreaterThan(status[i - 1].totalDurationMs)
      expect(status[i].outputTokens).toBeGreaterThan(status[i - 1].outputTokens)
    }
  })

  it('writes no status on the knob timer while idle, and idle keeps its 30 s status', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('idle', { statusPerSec: 2 }), { env: { CLAUDE_MULTI_SESSION_ID: 'abc' } })
    await f.settle()
    const before = f.writes.length
    advance(f, 500, 8)
    expect(f.writes.length).toBe(before)
  })

  /** The busy chunks of `seconds` at `perSec`, each write a chunk. */
  const busyChunks = async (perSec: number, seconds: number) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('busy', { chunksPerSec: perSec }))
    await f.settle()
    const period = Math.max(5, Math.floor(1000 / perSec / 2))
    expect(f.intervals.map((i) => i.ms)).toEqual([2000, period])
    const from = f.chunks.length
    // The first tick starts the busy clock; each later one is `period` on.
    advance(f, period, Math.round((seconds * 1000) / period) + 1)
    return f.chunks.slice(from)
  }
  const kindOf = (c: string) => (c.includes('Read(src/perf/module-') ? 'tool' : c.includes('\x1b[6A\r\x1b[2K') ? 'spinner' : c.includes('\x1b[6A\x1b[J') ? 'text' : 'other')
  const bytes = (c: string) => Buffer.byteLength(c, 'utf8')

  it('writes chunksPerSec chunks a second while busy, one write each, in the three shapes', async () => {
    const chunks = await busyChunks(30, 4)
    expect(chunks.length).toBeGreaterThanOrEqual(4 * 30 - 1)
    expect(chunks.length).toBeLessThanOrEqual(4 * 30 + 1)
    const kinds = chunks.map(kindOf)
    expect(kinds).not.toContain('other')
    const per = (k: string) => kinds.filter((x) => x === k).length / 4
    expect([per('tool'), per('text'), per('spinner')]).toEqual([1, 9, 20])
    // Every chunk leaves the working line on screen.
    expect(chunks.every((c) => c.includes('esc to interrupt'))).toBe(true)
  })

  it('keeps each shape to its size, about 13 to 17 KB a second at 30 chunks a second', async () => {
    const chunks = await busyChunks(30, 2)
    const sizes = (k: string) => chunks.filter((c) => kindOf(c) === k).map(bytes)
    for (const b of sizes('spinner')) { expect(b).toBeGreaterThan(80); expect(b).toBeLessThan(200) }
    for (const b of sizes('text')) { expect(b).toBeGreaterThan(700); expect(b).toBeLessThan(1400) }
    for (const b of sizes('tool')) { expect(b).toBeGreaterThan(1800); expect(b).toBeLessThan(3000) }
    const perSec = chunks.map(bytes).reduce((a, b) => a + b, 0) / 2
    expect(perSec).toBeGreaterThan(13000)
    expect(perSec).toBeLessThan(17000)
  })

  it('writes no chunk while idle', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('idle', { chunksPerSec: 30 }))
    await f.settle()
    const from = f.chunks.length
    advance(f, 16, 60)
    expect(f.chunks.length).toBe(from)
  })

  const profileLoad = { profileJsonBytes: 2_621_440, profileJsonEverySec: 10, root: ROOT }

  it('rewrites the profile .claude.json at its size every profileJsonEverySec while busy, keeping what was there', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('busy', profileLoad), { env: { USERPROFILE: HOME }, files: { [PROFILE]: SEEDED } })
    await f.settle()
    expect(f.intervals.map((i) => i.ms)).toContain(10000)
    advance(f, 10000, 1)
    const first = f.disk.get(PROFILE)!
    expect(Math.abs(first.length - 2_621_440) / 2_621_440).toBeLessThan(0.02)
    const parsed = JSON.parse(first)
    expect(parsed.oauthAccount).toEqual({ emailAddress: 'someone@example.invalid' })
    expect(parsed.projects).toEqual({})
    advance(f, 10000, 1)
    const second = JSON.parse(f.disk.get(PROFILE)!)
    expect(second.perfFillAt).toBeGreaterThan(parsed.perfFillAt)
    expect(Math.abs(f.disk.get(PROFILE)!.length - 2_621_440) / 2_621_440).toBeLessThan(0.02)
    // Through a temporary file beside it, renamed over it, never left behind.
    expect([...f.disk.keys()].some((k) => k.endsWith('.perf-tmp'))).toBe(false)
  })

  it("leaves the profile's file alone when another CLI on the profile has written it this period", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const f = runFake(stageWith('busy', profileLoad), { env: { USERPROFILE: HOME }, files: { [PROFILE]: SEEDED } })
    await f.settle()
    const rewrites = () => f.writes.filter((w) => w.file.endsWith('.perf-tmp')).length
    advance(f, 10000, 1)
    expect(rewrites()).toBe(1)
    // The same period again (as a second CLI on the profile reaches it): nothing written.
    vi.setSystemTime(Date.now() + 4000)
    tick(f, 10000)
    expect(rewrites()).toBe(1)
    // The next period: written again.
    vi.setSystemTime(Date.now() + 6000)
    tick(f, 10000)
    expect(rewrites()).toBe(2)
  })

  it('never writes a .claude.json outside the staging root, nor one while idle', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const outside = path.join(path.resolve('elsewhere-home'), '.claude.json')
    const f = runFake(stageWith('busy', profileLoad), { env: { USERPROFILE: path.dirname(outside) }, files: { [outside]: SEEDED } })
    await f.settle()
    advance(f, 10000, 2)
    expect(f.disk.get(outside) === SEEDED, 'the file outside the root is as it was').toBe(true)
    const g = runFake(stageWith('idle', profileLoad), { env: { USERPROFILE: HOME }, files: { [PROFILE]: SEEDED } })
    await g.settle()
    advance(g, 10000, 2)
    expect(g.disk.get(PROFILE) === SEEDED, 'the file is as it was while idle').toBe(true)
  })

  it('prints the fill lines once each time fill begins, in writes of 500 lines, then rests at its prompt', async () => {
    const f = runFake(stageWith('idle'))
    await f.settle()
    f.setStage(stageWith('fill'))
    tick(f, 2000)
    const from = f.chunks.length
    tick(f, 120)
    tick(f, 120)
    const written = f.chunks.slice(from).join('')
    const lines = written.match(/src\/perf\/fill-\d{5}\.ts/g) || []
    expect(lines).toHaveLength(10000)
    expect(lines[0]).toBe('src/perf/fill-00001.ts')
    expect(lines[9999]).toBe('src/perf/fill-10000.ts')
    expect(Math.max(...f.chunks.slice(from).map((c) => (c.match(/fill-\d{5}/g) || []).length))).toBe(500)
    expect(written.endsWith(`(shift+tab to cycle)\x1b[0m\n`)).toBe(true)
    expect(written).not.toContain('esc to interrupt')
    // Idle, then fill again: printed again.
    f.setStage(stageWith('idle'))
    tick(f, 2000)
    tick(f, 120)
    f.setStage(stageWith('fill'))
    tick(f, 2000)
    tick(f, 120)
    expect((f.chunks.join('').match(/src\/perf\/fill-00001\.ts/g) || []).length).toBe(2)
  })

  it("prints the knob's fill lines when load names them", async () => {
    const f = runFake(stageWith('fill', { fillLines: 1200 }))
    await f.settle()
    tick(f, 120)
    expect((f.out().match(/src\/perf\/fill-\d{5}\.ts/g) || []).length).toBe(1200)
  })
})

describe('the load knobs, read', () => {
  it('turns every knob off that is missing, not a number or out of its range, and fill to 10,000 lines', () => {
    expect(MODE.loadKnobs(undefined)).toEqual({ statusPerSec: 0, chunksPerSec: 0, hooksPerSec: 0, profileJsonBytes: 0, profileJsonEverySec: 0, root: '', fillLines: 10000 })
    expect(MODE.loadKnobs({ statusPerSec: '2', chunksPerSec: 1000, hooksPerSec: 21, profileJsonBytes: 10, profileJsonEverySec: 0, fillLines: -1 })).toEqual({ statusPerSec: 0, chunksPerSec: 0, hooksPerSec: 0, profileJsonBytes: 0, profileJsonEverySec: 0, root: '', fillLines: 10000 })
    expect(MODE.loadKnobs({ statusPerSec: 2, chunksPerSec: 30, hooksPerSec: 2, profileJsonBytes: 2_621_440, profileJsonEverySec: 10, root: 'R', fillLines: 50 })).toEqual({ statusPerSec: 2, chunksPerSec: 30, hooksPerSec: 2, profileJsonBytes: 2_621_440, profileJsonEverySec: 10, root: 'R', fillLines: 50 })
  })

  it('counts the chunks due from when busy began, never negative and never more than four at once', () => {
    expect(MODE.chunksDue(1000, 30, 0)).toBe(4)
    expect(MODE.chunksDue(1000, 30, 28)).toBe(2)
    expect(MODE.chunksDue(1000, 30, 30)).toBe(0)
    expect(MODE.chunksDue(1000, 30, 40)).toBe(0)
    expect(MODE.chunksDue(100, 30, 2)).toBe(1)
    expect(MODE.chunksDue(1000, 0, 0)).toBe(0)
  })

  it('reads a rewrite inside the root only, and only over a JSON object', () => {
    const win = 'win32'
    expect(MODE.insideRoot('C:\\Stage\\home\\.claude.json', 'c:\\stage', win)).toBe(true)
    expect(MODE.insideRoot('C:\\stage', 'C:\\stage', win)).toBe(false)
    expect(MODE.insideRoot('C:\\stage-other\\.claude.json', 'C:\\stage', win)).toBe(false)
    expect(MODE.insideRoot('C:\\stage\\..\\x\\.claude.json', 'C:\\stage', win)).toBe(false)
    expect(MODE.insideRoot('C:\\stage\\.claude.json', '', win)).toBe(false)
    expect(MODE.profileJsonText('{"a": 1', 4096, 1)).toBeNull()
    expect(MODE.profileJsonText('[1, 2]', 4096, 1)).toBeNull()
    const t = MODE.profileJsonText('{"a": 1, "perfFill": [], "perfFillAt": 0}', 4096, 7)!
    expect(JSON.parse(t)).toMatchObject({ a: 1, perfFillAt: 7 })
    expect(t.length).toBeGreaterThanOrEqual(4096 - 600)
    expect(t.length).toBeLessThanOrEqual(4096 + 600)
  })

  /** One profile's file shared by several rewriters: a stand-in fs with modification times, where a
   *  write takes `writeMs` (the rename's time is the clock plus that), and the clock. */
  const sharedProfile = (writeMs: number) => {
    const file = 'C:\\stage\\h\\.claude.json'
    const clock = { now: 1_800_000_000_000 - 30_000 }
    const text = new Map<string, string>([[file, '{"a":1}']])
    const mtime = new Map<string, number>([[file, 0]])
    let written = 0
    const fsx = {
      statSync: (p: string) => ({ mtimeMs: mtime.get(p)!, size: text.get(p)!.length }),
      readFileSync: (p: string) => text.get(p),
      writeFileSync: (p: string, t: string) => { text.set(p, t) },
      renameSync: (from: string, to: string) => { text.set(to, text.get(from)!); text.delete(from); mtime.set(to, clock.now + writeMs); written++ },
      unlinkSync: (p: string) => { text.delete(p) },
      utimesSync: (p: string, _a: number, m: number) => { mtime.set(p, m * 1000) },
    }
    const rewriter = (pid: number) => MODE.profileJsonRewriter({ file, root: 'C:\\stage', bytes: 2048, everyMs: 10_000, fsx, now: () => clock.now, platform: 'win32', pid })
    return { clock, rewriter, written: () => written }
  }

  it("rewrites a profile's file once a period however many CLIs share it, not once per CLI", () => {
    const p = sharedProfile(30)
    // Eight CLIs on one profile, each on its own 10 s timer, their phases spread over the period.
    const clis = Array.from({ length: 8 }, (_, i) => ({ at: p.clock.now + 1 + i * 1237, rewrite: p.rewriter(i + 1) }))
    const end = clis[0].at + 10 * 10_000
    const said: Record<string, number> = {}
    for (;;) {
      const next = clis.reduce((a, b) => (b.at < a.at ? b : a))
      if (next.at >= end) break
      p.clock.now = next.at
      const r = next.rewrite()
      said[r] = (said[r] || 0) + 1
      next.at += 10_000
    }
    // 80 calls in 10 periods: one write a period, the rest found it written.
    expect(said).toEqual({ written: 10, recent: 70 })
    expect(p.written()).toBe(10)
  })

  it('keeps one CLI on its period when its timer runs late and the write is slow, near the turn of a period', () => {
    const p = sharedProfile(40)
    const rewrite = p.rewriter(1)
    // 10 ms before a period turns; each call 2 ms later than a period after the last, each write 40 ms.
    p.clock.now = 1_800_000_000_000 - 10
    const said: string[] = []
    for (let i = 0; i < 50; i++) { said.push(rewrite()); p.clock.now += 10_002 }
    expect(said.every((r) => r === 'written')).toBe(true)
  })

  it('drops a rewrite whose write fails, leaving no temporary file', () => {
    const left = new Map<string, string>([['C:\\stage\\h\\.claude.json', '{}']])
    const fsx = {
      readFileSync: (p: string) => left.get(p),
      writeFileSync: (p: string, t: string) => { left.set(p, t) },
      renameSync: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) },
      unlinkSync: (p: string) => { left.delete(p) },
    }
    const rewrite = MODE.profileJsonRewriter({ file: 'C:\\stage\\h\\.claude.json', root: 'C:\\stage', bytes: 2048, fsx, platform: 'win32', pid: 1 })
    expect(rewrite()).toBe('failed')
    expect([...left.keys()]).toEqual(['C:\\stage\\h\\.claude.json'])
    expect(left.get('C:\\stage\\h\\.claude.json')).toBe('{}')
  })
})

describe('the hooks knob: hook events as Claude Code posts them', () => {
  afterEach(() => { vi.useRealTimers() })
  const SETTINGS = path.resolve('perf-hooks-stage', 'settings-abc.json')
  const URL_OK = 'http://localhost:47811/hook/abc'
  const TOKEN = 'perf-token-not-a-secret'
  const entry = (url: string, extra: Record<string, unknown> = {}) => ({ matcher: '', hooks: [{ type: 'http', url, headers: { 'X-CCC-Hook-Token': TOKEN }, ...extra }] })
  const settings = (url = URL_OK) => JSON.stringify({ model: 'x', hooks: { PreToolUse: [entry(url)], PostToolUse: [entry(url)], Stop: [entry(url)] } })
  const stageWith = (mode: string, load?: Record<string, unknown>) => JSON.stringify({ statusDir: 'S', home: 'H', mode, ...(load ? { load } : {}) })
  const run = async (stage: string, o: { files?: Record<string, string>; args?: string[]; http?: HttpStub | null } = {}) => {
    const http = o.http === undefined ? httpStub() : o.http
    const f = runFake(stage, { env: { CLAUDE_MULTI_SESSION_ID: 'abc' }, files: o.files ?? { [SETTINGS]: settings() }, args: o.args ?? ['--settings', SETTINGS], http })
    await f.settle()
    return { f, http: http as HttpStub }
  }

  it('posts hooksPerSec events a second while busy, to the address in its settings file, with that file\'s header and a 6 KB body', async () => {
    const { f, http } = await run(stageWith('busy', { hooksPerSec: 2 }))
    expect(f.intervals.map((i) => i.ms)).toContain(500)
    tick(f, 500)
    tick(f, 500)
    tick(f, 500)
    expect(http.calls).toHaveLength(3)
    const [a, b] = http.calls
    expect(a.options).toMatchObject({ method: 'POST', path: '/hook/abc', port: '47811' })
    expect(['localhost', '127.0.0.1']).toContain(a.options.hostname)
    expect(a.options.headers).toMatchObject({ 'X-CCC-Hook-Token': TOKEN, 'content-type': 'application/json' })
    const pa = JSON.parse(a.body)
    const pb = JSON.parse(b.body)
    expect([pa.hook_event_name, pb.hook_event_name]).toEqual(['PreToolUse', 'PostToolUse'])
    expect(pa.session_id).toBe('abc')
    expect(Buffer.byteLength(a.body)).toBeGreaterThan(5800)
    expect(Buffer.byteLength(a.body)).toBeLessThan(6500)
    expect(a.options.headers['content-length']).toBe(Buffer.byteLength(a.body))
    // A request that hangs is given up, never piled up.
    expect(a.options.timeout).toBeGreaterThan(0)
  })

  it('is off unless `load` names it: no timer and no http module asked for, whatever the settings file holds', async () => {
    // A require of http with no stand-in given would throw.
    const { f } = await run(stageWith('busy'), { http: null })
    expect(f.intervals.map((i) => i.ms)).toEqual([2000, 120])
    const g = await run(stageWith('busy', { statusPerSec: 2 }), { http: null })
    expect(g.f.intervals.map((i) => i.ms)).toContain(500)
  })

  it('is off while idle, and off when the file names no http hook, none on this machine, or cannot be read', async () => {
    const idle = await run(stageWith('idle', { hooksPerSec: 2 }))
    tick(idle.f, 500)
    expect(idle.http.calls).toHaveLength(0)
    const cases: Array<[string, Record<string, string>, string[]]> = [
      ['a file with no hooks', { [SETTINGS]: JSON.stringify({ model: 'x' }) }, ['--settings', SETTINGS]],
      ['a command hook only', { [SETTINGS]: JSON.stringify({ hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: 'hook.exe' }] }] } }) }, ['--settings', SETTINGS]],
      ['an address on another machine', { [SETTINGS]: settings('http://example.invalid:80/hook/abc') }, ['--settings', SETTINGS]],
      ['a file that is not JSON', { [SETTINGS]: '{"hooks": ' }, ['--settings', SETTINGS]],
      ['no file at that path', {}, ['--settings', SETTINGS]],
      ['no --settings at all', { [SETTINGS]: settings() }, []],
    ]
    for (const [name, files, args] of cases) {
      const r = await run(stageWith('busy', { hooksPerSec: 2 }), { files, args })
      tick(r.f, 500)
      tick(r.f, 500)
      expect(r.http.calls, name).toHaveLength(0)
    }
  })

  it('reads the settings file again when it was not there at first, as Claude Code is started before the app writes it', async () => {
    const r = await run(stageWith('busy', { hooksPerSec: 2 }), { files: {} })
    tick(r.f, 500)
    expect(r.http.calls).toHaveLength(0)
    ;(r.f.disk as Map<string, string>).set(SETTINGS, settings())
    tick(r.f, 500)
    expect(r.http.calls).toHaveLength(1)
  })

  it('names its own session, working folder and transcript in each event, and gives a request that fails no second thought', async () => {
    const r = await run(stageWith('busy', { hooksPerSec: 2 }))
    tick(r.f, 500)
    const p = JSON.parse(r.http.calls[0].body)
    expect(p).toMatchObject({ session_id: 'abc', hook_event_name: 'PreToolUse', tool_name: expect.any(String) })
    expect(typeof p.cwd).toBe('string')
    // A path the app keeps (an empty one is dropped with a warning on every event: sanitiseTranscriptPath),
    // the same one its status file names.
    expect(p.transcript_path).toMatch(/\.claude\\projects\\[^\\]+\\[^\\]+\.jsonl$/)
    expect(p.transcript_path).not.toMatch(/[\u0000-\u001f\u007f]/)
    const status = JSON.parse(r.f.writes.find((w: { text: string }) => w.text.includes('"transcriptPath"'))!.text) as { transcriptPath: string }
    expect(p.transcript_path).toBe(status.transcriptPath)
  })
})

// Review finding: a build that holds its sessions through the session helper (beta.39 and after) swaps the http hooks of
// the settings file for the helper's hook command (session-hooks-writer.ts switchHooksToHelper), so an http-only stand-in
// gave those builds no hook load while 2.1.2 got 20 a second. Claude Code runs a command hook by starting its command once
// per event with the event as JSON on its stdin; the stand-in does the same for the one command it can recognise.
describe('the hooks knob: the helper\'s hook command, as a held session has it', () => {
  afterEach(() => { vi.useRealTimers() })
  const WIN = process.platform === 'win32'
  const ROOT = WIN ? 'C:\\perf-stage' : '/perf-stage'
  const slash = (p: string) => p.replace(/\\/g, '/')
  const HELPER = WIN ? 'C:\\perf-stage\\data\\helper\\0.4.0-abc123\\aicc-helper.exe' : '/perf-stage/data/helper/0.4.0-abc123/aicc-helper'
  const STORE = WIN ? 'C:\\perf-stage\\data\\helper\\store' : '/perf-stage/data/helper/store'
  const SID = 'ag11d9f1360e0f0b20514d5f69fc277a'
  const launcher = WIN ? 'git-bash' : 'sh'
  const block = (o: Partial<{ helperPath: string; store: string; sid: string }> = {}) => helperHooksBlockFor({ helperPath: HELPER, store: STORE, sid: SID, launcher, ...o }, ['PreToolUse', 'PostToolUse', 'Stop'])!
  const file = (hooks: Record<string, unknown>) => JSON.stringify({ model: 'x', hooks })
  const SETTINGS = path.resolve('perf-hooks-stage', 'settings-cmd.json')
  const stageWith = (mode: string, load?: Record<string, unknown>) => JSON.stringify({ statusDir: 'S', home: 'H', mode, ...(load ? { load } : {}) })
  const run = async (settings: string, o: { load?: Record<string, unknown>; child?: ChildStub | null } = {}) => {
    const child = o.child === undefined ? childStub() : o.child
    const f = runFake(stageWith('busy', o.load ?? { hooksPerSec: 2, root: ROOT }), { env: { CLAUDE_MULTI_SESSION_ID: SID }, files: { [SETTINGS]: settings }, args: ['--settings', SETTINGS], child })
    await f.settle()
    return { f, child: child as ChildStub }
  }

  it('reads the command the app writes for a held session, quoted for its launcher, as the program and arguments it runs', () => {
    const t = MODE.hookTarget(file(block()), ROOT)
    expect(t).toEqual({ kind: 'command', program: WIN ? slash(HELPER) : HELPER, args: ['hook', '--store', WIN ? slash(STORE) : STORE, '--session', SID], timeoutMs: 10_000 })
  })

  it('reads the same command when the path has a space and an apostrophe in it', () => {
    const root = WIN ? 'C:\\Users\\Sean O\'Brien\\perf stage' : '/home/sean o\'brien/perf stage'
    const helper = (WIN ? root + '\\data\\helper\\0.4.0-abc\\aicc-helper.exe' : root + '/data/helper/0.4.0-abc/aicc-helper')
    const store = (WIN ? root + '\\data\\helper\\store' : root + '/data/helper/store')
    const t = MODE.hookTarget(file(block({ helperPath: helper, store })), root)
    expect(t).toMatchObject({ kind: 'command', program: WIN ? slash(helper) : helper, args: ['hook', '--store', WIN ? slash(store) : store, '--session', SID] })
  })

  it("takes the entry's timeout in seconds, at most ten, and ten when it has none", () => {
    const entry = (timeout?: unknown) => {
      const b = block()
      const h = (b.PreToolUse[0] as { hooks: Array<Record<string, unknown>> }).hooks[0]
      if (timeout === undefined) delete h.timeout; else h.timeout = timeout
      return file(b)
    }
    expect([entry(3), entry(10), entry(99), entry(undefined), entry('x'), entry(0)].map((t) => MODE.hookTarget(t, ROOT)!.timeoutMs)).toEqual([3000, 10_000, 10_000, 10_000, 10_000, 10_000])
  })

  it('splits a command as the shell reads it, and refuses what a shell would do something with', () => {
    expect(MODE.shellWords("'C:/a b/x.exe' hook --store 'C:/s' --session s1")).toEqual(['C:/a b/x.exe', 'hook', '--store', 'C:/s', '--session', 's1'])
    expect(MODE.shellWords("C:/Users/'Sean O'\"'\"'Brien'/x.exe hook")).toEqual(["C:/Users/Sean O'Brien/x.exe", 'hook'])
    expect(MODE.shellWords("'it'\\''s' x")).toEqual(["it's", 'x'])
    expect(MODE.shellWords('"a b" c')).toEqual(['a b', 'c'])
    expect(MODE.shellWords('')).toEqual([])
    for (const bad of ['x; calc', 'x | y', 'x & y', 'x > f', 'x < f', 'x $(y)', 'x ' + String.fromCharCode(96) + 'y' + String.fromCharCode(96), 'x $HOME', 'x "$HOME"', 'x *', 'x ~', "x 'open", 'x "open', 'x\ny', 'x\\']) {
      expect(MODE.shellWords(bad), bad).toBeNull()
    }
  })

  it('refuses a command that is not exactly the helper\'s hook mode inside the staging root', () => {
    const w = (command: string) => file({ PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command }] }] })
    const ok = "'C:/perf-stage/data/helper/0.4.0-abc/aicc-helper.exe' hook --store 'C:/perf-stage/data/helper/store' --session " + SID
    expect(MODE.hookTarget(w(ok), 'C:\\perf-stage', 'win32')).toMatchObject({ kind: 'command' })
    const bad: Record<string, string> = {
      'a program outside the root': ok.replace("'C:/perf-stage/data/helper/0.4.0-abc/aicc-helper.exe'", "'C:/elsewhere/aicc-helper.exe'"),
      'a root\'s sibling that starts with the same letters': ok.replace('C:/perf-stage/data', 'C:/perf-stage-other/data'),
      'a program that climbs out of the root': ok.replace("'C:/perf-stage/data/helper/0.4.0-abc/aicc-helper.exe'", "'C:/perf-stage/../x/aicc-helper.exe'"),
      'another program': ok.replace('aicc-helper.exe', 'calc.exe'),
      'the status mode': ok.replace(' hook ', ' status '),
      'the hold mode': ok.replace(' hook ', ' hold '),
      'a store outside the root': ok.replace("--store 'C:/perf-stage/data/helper/store'", "--store 'C:/elsewhere/store'"),
      'an extra argument': ok + ' --open x',
      'a missing session': ok.replace(' --session ' + SID, ''),
      'a session id that breaks the helper\'s pattern': ok.replace(SID, 'x;y'),
      'a command chained after it': ok + '; calc',
      'a substitution in it': ok.replace('--store', '$(calc) --store'),
    }
    for (const [name, command] of Object.entries(bad)) expect(MODE.hookTarget(w(command), 'C:\\perf-stage', 'win32'), name).toBeNull()
    // Without a staging root nothing is inside it.
    expect(MODE.hookTarget(w(ok), '', 'win32')).toBeNull()
    expect(MODE.hookTarget(w(ok), undefined, 'win32')).toBeNull()
  })

  it('takes the first hook it can run, an http one or the helper\'s command, in the order the file gives them', () => {
    const http = { type: 'http', url: 'http://localhost:1234/hook/' + SID, headers: { 'X-CCC-Hook-Token': 't' } }
    const cmd = (block().PreToolUse[0] as { hooks: unknown[] }).hooks[0]
    expect(MODE.hookTarget(file({ PreToolUse: [{ matcher: '', hooks: [cmd] }], PostToolUse: [{ matcher: '', hooks: [http] }] }), ROOT)!.kind).toBe('command')
    expect(MODE.hookTarget(file({ PreToolUse: [{ matcher: '', hooks: [http] }], PostToolUse: [{ matcher: '', hooks: [cmd] }] }), ROOT)!.kind).toBe('http')
    expect(MODE.hookTarget(file({ PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: 'calc.exe' }, cmd] }] }), ROOT)!.kind).toBe('command')
  })

  it('starts the helper once for each event, with no shell, the 6 KB event on its stdin, hidden, and a time limit', async () => {
    const { f, child } = await run(file(block()))
    expect(f.intervals.map((i) => i.ms)).toContain(500)
    tick(f, 500)
    tick(f, 500)
    tick(f, 500)
    expect(child.calls).toHaveLength(3)
    const [a, b] = child.calls
    expect(a.program).toBe(WIN ? slash(HELPER) : HELPER)
    expect(a.args).toEqual(['hook', '--store', WIN ? slash(STORE) : STORE, '--session', SID])
    expect(a.options).toMatchObject({ windowsHide: true })
    expect(a.options.shell).toBeFalsy()
    expect(a.options.stdio[0]).toBe('pipe')
    expect(a.options.timeout).toBe(10_000)
    const pa = JSON.parse(a.input)
    const pb = JSON.parse(b.input)
    expect([pa.hook_event_name, pb.hook_event_name]).toEqual(['PreToolUse', 'PostToolUse'])
    expect(pa.session_id).toBe(SID)
    expect(Buffer.byteLength(a.input)).toBeGreaterThan(5800)
    expect(Buffer.byteLength(a.input)).toBeLessThan(6500)
  })

  it('needs no http module for it, and no child_process for an http hook', async () => {
    // A require of http with no stand-in given would throw; so would one of child_process.
    const { f, child } = await run(file(block()))
    tick(f, 500)
    expect(child.calls).toHaveLength(1)
    const http = await (async () => {
      const h = httpStub()
      const f2 = runFake(stageWith('busy', { hooksPerSec: 2, root: ROOT }), { env: { CLAUDE_MULTI_SESSION_ID: 'abc' }, files: { [SETTINGS]: file({ PreToolUse: [{ matcher: '', hooks: [{ type: 'http', url: 'http://localhost:1/hook/abc', headers: {} }] }] }) }, args: ['--settings', SETTINGS], http: h })
      await f2.settle()
      tick(f2, 500)
      return h
    })()
    expect(http.calls).toHaveLength(1)
  })

  it('never has more than eight of the helper\'s processes running: an event that finds eight is dropped, not queued', async () => {
    const { f, child } = await run(file(block()))
    for (let i = 0; i < 12; i++) tick(f, 500)
    expect(child.calls).toHaveLength(8)
    // One ends: the next event is started.
    child.exitAll()
    tick(f, 500)
    expect(child.calls).toHaveLength(9)
  })

  it('gives a start that throws no second thought, and keeps going', async () => {
    const boom: ChildStub = { calls: [], exitAll: () => undefined, spawn: () => { throw new Error('spawn EPERM') } }
    const { f } = await run(file(block()), { child: boom })
    expect(() => { tick(f, 500); tick(f, 500) }).not.toThrow()
  })

  it('is off for a command it cannot recognise, and off while idle', async () => {
    const other = file({ PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: 'calc.exe' }] }] })
    const r = await run(other)
    tick(r.f, 500)
    expect(r.child.calls).toHaveLength(0)
    const c2 = childStub()
    const idle = runFake(stageWith('idle', { hooksPerSec: 2, root: ROOT }), { env: { CLAUDE_MULTI_SESSION_ID: SID }, files: { [SETTINGS]: file(block()) }, args: ['--settings', SETTINGS], child: c2 })
    await idle.settle()
    tick(idle, 500)
    expect(c2.calls).toHaveLength(0)
  })
})

describe('the hooks knob, read', () => {
  it('turns hooksPerSec on from 0.1 to 20 a second, off outside that', () => {
    expect([0.1, 2, 20].map((v) => MODE.loadKnobs({ hooksPerSec: v }).hooksPerSec)).toEqual([0.1, 2, 20])
    expect([0, 0.05, 21, '2', null].map((v) => MODE.loadKnobs({ hooksPerSec: v }).hooksPerSec)).toEqual([0, 0, 0, 0, 0])
  })

  it('finds the first http hook of a settings file on this machine, and nothing else', () => {
    const e = (hooks: unknown[]) => ({ matcher: '', hooks })
    const file = (hooks: Record<string, unknown>) => JSON.stringify({ hooks })
    expect(MODE.hookTarget(file({ PreToolUse: [e([{ type: 'http', url: 'http://localhost:1234/hook/s1', headers: { 'X-CCC-Hook-Token': 't', n: 3 } }])] }))).toEqual({ kind: 'http', url: 'http://localhost:1234/hook/s1', headers: { 'X-CCC-Hook-Token': 't' } })
    expect(MODE.hookTarget(file({ Stop: [e([{ type: 'command', command: 'x' }, { type: 'http', url: 'http://127.0.0.1:9/hook/s', headers: {} }])] }))?.url).toBe('http://127.0.0.1:9/hook/s')
    for (const bad of ['', '{', '[]', 'null', file({}), file({ PreToolUse: 'x' }), file({ PreToolUse: [e([{ type: 'http', url: 'https://localhost:1/hook/s' }])] }), file({ PreToolUse: [e([{ type: 'http', url: 'http://evil.invalid/hook/s' }])] }), file({ PreToolUse: [e([{ type: 'http', url: 'http://localhost:1234@evil.invalid/hook/s' }])] }), file({ PreToolUse: [e([{ type: 'http', url: 'not a url' }])] })]) {
      expect(MODE.hookTarget(bad), bad).toBeNull()
    }
  })

  it('writes a PreToolUse then a PostToolUse event of 6 KB, each carrying its own tool call, with nothing a JSON writer would escape', () => {
    const ctx = { sessionId: 'abc', cwd: 'C:\\dev\\web', transcriptPath: 'C:\\h\\.claude\\projects\\x\\u.jsonl' }
    const a = MODE.hookEvent(0, ctx)
    const b = MODE.hookEvent(1, ctx)
    const c = MODE.hookEvent(2, ctx)
    expect([a.kind, b.kind, c.kind]).toEqual(['PreToolUse', 'PostToolUse', 'PreToolUse'])
    for (const x of [a, b, c]) {
      expect(Buffer.byteLength(x.body)).toBeGreaterThanOrEqual(MODE.HOOK_BYTES - 64)
      expect(Buffer.byteLength(x.body)).toBeLessThanOrEqual(MODE.HOOK_BYTES + 64)
      expect(JSON.parse(x.body)).toMatchObject({ session_id: 'abc', cwd: ctx.cwd, transcript_path: ctx.transcriptPath, hook_event_name: x.kind })
    }
    expect(JSON.parse(a.body).tool_use_id).toBe(JSON.parse(b.body).tool_use_id)
    expect(JSON.parse(a.body).tool_use_id).not.toBe(JSON.parse(c.body).tool_use_id)
    expect(JSON.parse(b.body).tool_response).toBeDefined()
    expect(MODE.HOOK_BYTES).toBe(6144)
  })
})
