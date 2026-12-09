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
 * The script runs here inside a function with stand-ins for require, fs,
 * process and the timers: nothing is started, read from or written to disk
 * (content.js and fake-mode.js are the real modules).
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import path from 'path'

const STAGE_DIR = path.resolve(__dirname, '..', '..', '..', 'scripts', 'readme-shots', 'stage')
const SRC = readFileSync(path.join(STAGE_DIR, 'fake-claude.js'), 'utf8')
const real = createRequire(path.join(STAGE_DIR, 'fake-claude.js'))
const CONTENT = real('./content.js')
type Knobs = { statusPerSec: number; chunksPerSec: number; profileJsonBytes: number; profileJsonEverySec: number; root: string; fillLines: number }
const MODE = real('./fake-mode.js') as {
  modeReader: (file: string, initial?: string, fsx?: unknown) => () => string
  loadKnobs: (raw: unknown) => Knobs
  chunksDue: (elapsedMs: number, perSec: number, emitted: number, max?: number) => number
  chunkKind: (i: number) => string
  insideRoot: (child: string, root: string, platform?: string) => boolean
  profileJsonText: (base: string, bytes: number, stamp: number) => string | null
  profileJsonRewriter: (o: Record<string, unknown>) => () => string
  fillLine: (i: number) => string
  FILL_LINES: number
}
const PROMO = '6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f'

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
function runFake(stage: string | null, { resume = PROMO, env = {} as Record<string, string>, files = {} as Record<string, string> } = {}): Fake {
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
    if (id.endsWith('content.js')) return CONTENT
    if (id.endsWith('fake-mode.js')) return { ...MODE, modeReader: (file: string, initial: string) => MODE.modeReader(file, initial, fsStub) }
    throw new Error('unexpected require ' + id)
  }
  const proc = {
    argv: ['node', path.join(STAGE_DIR, 'fake-claude.js'), '--resume', resume],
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
    expect(MODE.loadKnobs(undefined)).toEqual({ statusPerSec: 0, chunksPerSec: 0, profileJsonBytes: 0, profileJsonEverySec: 0, root: '', fillLines: 10000 })
    expect(MODE.loadKnobs({ statusPerSec: '2', chunksPerSec: 1000, profileJsonBytes: 10, profileJsonEverySec: 0, fillLines: -1 })).toEqual({ statusPerSec: 0, chunksPerSec: 0, profileJsonBytes: 0, profileJsonEverySec: 0, root: '', fillLines: 10000 })
    expect(MODE.loadKnobs({ statusPerSec: 2, chunksPerSec: 30, profileJsonBytes: 2_621_440, profileJsonEverySec: 10, root: 'R', fillLines: 50 })).toEqual({ statusPerSec: 2, chunksPerSec: 30, profileJsonBytes: 2_621_440, profileJsonEverySec: 10, root: 'R', fillLines: 50 })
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
