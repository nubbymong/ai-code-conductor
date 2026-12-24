/**
 * TKST43: the usage worker makes its store smaller while it lives. It does so
 * after its first pass over the transcripts, a step at a time: queries are
 * answered between the steps with the same figures; stopped part way (the page
 * closed), the next worker goes on; with no free room it leaves the store as it
 * is and says so; and a store with no turns is compact from the start. The one
 * long step (the VACUUM) waits until the page has gone, and a question asked
 * while it runs is answered after it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createTokenomicsWorker, type TkWorkerDeps } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport, type FromTkWorker, type ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { TokenomicsSupervisor } from '../../../src/main/tokenomics/tk-supervisor'
import { openTkDb } from '../../../src/main/tokenomics/tk-db'

// The service's own lines in the main debug log, kept out of the real logger.
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }
/** More than two steps' worth of turns. */
const TURNS = 12_000

describe('the usage worker makes its store smaller (TKST43)', () => {
  let tmp: string
  let dbPath: string
  let workers: Array<{ stop: () => void }> = []
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tkwc-'))
    dbPath = path.join(tmp, 'tk.db')
    workers = []
  })
  afterEach(() => {
    for (const w of workers) w.stop()
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  const seed = (): void => {
    const db = openTkDb(dbPath)
    db.insertEvents(Array.from({ length: TURNS }, (_, i) => ({
      dedupKey: `c:msg_${i}:req_${i}`, sessionId: `s-${i % 7}`, provider: 'claude' as const, model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8',
      ts: Date.parse('2026-06-01T00:00:00Z') + i * 60_000, cwd: 'F:\\proj', inTok: i % 500, outTok: i % 70, cacheReadTok: i, cacheCreateTok: 1,
    })))
    db.close()
  }

  const shape = (): string => {
    const raw = new Database(dbPath, { readonly: true })
    try { return (raw.prepare("SELECT type FROM sqlite_master WHERE name = 'tk_events'").get() as { type: string }).type } finally { raw.close() }
  }

  const state = (): string | undefined => {
    const raw = new Database(dbPath, { readonly: true })
    try { return (raw.prepare("SELECT value FROM tk_meta WHERE key = 'compactState'").get() as { value?: string } | undefined)?.value } finally { raw.close() }
  }

  function start(deps: TkWorkerDeps = {}, open: { onScreen?: boolean } = {}) {
    const fake = new FakeTkWorkerTransport()
    const msgs: FromTkWorker[] = []
    fake.onMessage((m) => msgs.push(m))
    const w = createTokenomicsWorker(fake.asWorkerSide(), deps)
    workers.push(w)
    fake.post({ type: 'open', dbPath, pricing: PRICING, configs: [], claudeProjectsDir: path.join(tmp, 'claude'), codexSessionsDir: path.join(tmp, 'codex'), codexRealmSessionsDirs: [], ...open })
    let qid = 0
    /** The fake transport answers at once. */
    const ask = (kind: string): any => {
      const id = ++qid
      fake.post({ type: 'query', id, kind, args: {} })
      return (msgs.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows[0]
    }
    const said = (): string[] => msgs.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))
    /** What it said of being able to answer, in order, with the line that says the space is given back. */
    const words = (): string[] => msgs.flatMap((m) => (m.type === 'away' || m.type === 'back' ? [m.type]
      : m.type === 'log' && m.entry.message.startsWith('stored usage made smaller') ? ['made smaller'] : []))
    const send = (m: ToTkWorker): void => fake.post(m)
    return { w, ask, said, words, send }
  }

  /** Lets the worker run until `done`, a turn of the event loop at a time. */
  async function until(done: () => boolean, each?: () => void): Promise<void> {
    for (let i = 0; i < 5000; i++) {
      if (done()) return
      each?.()
      await new Promise<void>((r) => setImmediate(r))
    }
    throw new Error('the worker did not get there')
  }

  it('changes an existing store after its first pass, answering queries with the same figures between the steps', async () => {
    seed()
    const a = start()
    const figures = (): unknown => [a.ask('summary'), a.ask('sessions'), a.ask('index-status').eventsTotal]
    const before = figures()
    expect(shape()).toBe('table')
    let answeredWhileCopying = 0
    await until(() => a.said().some((s) => s.startsWith('stored usage made smaller')), () => {
      if (shape() === 'table') answeredWhileCopying++
      expect(figures()).toEqual(before)
    })
    expect(answeredWhileCopying).toBeGreaterThan(2)
    expect(shape()).toBe('view')
    expect(figures()).toEqual(before)
  })

  it('stopped part way, the next worker goes on from there', async () => {
    seed()
    const a = start()
    const watch = new Database(dbPath, { readonly: true })
    const copied = (): number => Number((watch.prepare("SELECT value FROM tk_meta WHERE key = 'compactRowid'").get() as { value?: string } | undefined)?.value ?? 0)
    await until(() => copied() > 0)
    a.w.stop()
    const at = copied()
    watch.close()
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(TURNS)
    expect(shape()).toBe('table')
    const b = start()
    const total = b.ask('index-status').eventsTotal
    await until(() => b.said().some((s) => s.startsWith('stored usage made smaller')))
    expect(shape()).toBe('view')
    expect(b.ask('index-status').eventsTotal).toBe(total)
    expect(total).toBe(TURNS)
  })

  it('with no free room it leaves the store as it is, and says so once', async () => {
    seed()
    const full = { ...fs, statfsSync: () => ({ bavail: 1, bsize: 4096 }) } as unknown as typeof fs
    const a = start({ fs: full })
    await until(() => a.said().some((s) => s.includes('not enough free disk space')))
    for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r))
    expect(shape()).toBe('table')
    expect(a.said().filter((s) => s.includes('not enough free disk space'))).toHaveLength(1)
    expect(a.ask('index-status').eventsTotal).toBe(TURNS)
  })

  it('a store with no turns is compact before the first pass, so the first index is written into it', () => {
    const a = start({}, { onScreen: true })
    expect(shape()).toBe('view')
    // Nothing to give back that takes time: it is done, and nothing is said of it.
    expect(state()).toBe('done')
    expect(a.words()).toEqual([])
  })

  it('with the page on screen the space is not given back; once the page has gone it says it cannot answer, gives it back and says it is back', async () => {
    seed()
    const a = start({}, { onScreen: true })
    await until(() => shape() === 'view')
    for (let i = 0; i < 50; i++) await new Promise<void>((r) => setImmediate(r))
    expect(state()).toBe('vacuum')
    expect(a.words()).toEqual([])
    a.send({ type: 'page', onScreen: false })
    await until(() => state() === 'done')
    expect(a.words()).toEqual(['away', 'made smaller', 'back'])
    expect(a.ask('index-status').eventsTotal).toBe(TURNS)
  })

  it('the page gone while only a reported transcript is read, the space is still given back then', async () => {
    seed()
    const dir = path.join(tmp, 'claude', 'F--proj')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 's.jsonl')
    const line = (n: number): string => JSON.stringify({ type: 'assistant', timestamp: '2026-06-01T10:00:00Z', sessionId: 's', requestId: `r${n}`, cwd: 'F:\\proj', message: { id: `m${n}`, model: 'claude-opus-4-8', usage: { input_tokens: 1, output_tokens: 1 } } }) + '\n'
    fs.writeFileSync(file, line(1))
    // The watcher's report is made by the test; the read of it is where the page goes.
    let report: ((event: string, name: string) => void) | undefined
    let duringRead: (() => void) | undefined
    const hooked = {
      ...fs,
      watch: (_dir: string, _o: unknown, cb: (event: string, name: string) => void) => { report ??= cb; return { on: () => {}, close: () => {} } },
      statSync: ((p: string, o?: never) => { if (p.endsWith('s.jsonl')) { const f = duringRead; duringRead = undefined; f?.() } return fs.statSync(p, o) }) as unknown,
    } as unknown as typeof fs
    const a = start({ fs: hooked, watchDebounceMs: 1 }, { onScreen: true })
    const wait = async (done: () => boolean): Promise<void> => {
      for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
      expect(done()).toBe(true)
    }
    await wait(() => state() === 'vacuum')
    fs.appendFileSync(file, line(2))
    let read = false
    duringRead = () => { read = true; a.send({ type: 'page', onScreen: false }) }
    report!('change', path.join('F--proj', 's.jsonl'))
    await wait(() => read)
    await wait(() => state() === 'done')
    expect(a.ask('index-status').eventsTotal).toBe(TURNS + 2)
  })

  it('a question asked while the space is given back is answered after it, with no error', async () => {
    seed()
    const toWorker: ToTkWorker[] = []
    let toMain: (m: FromTkWorker) => void = () => {}
    let handle: (m: ToTkWorker) => void = () => {}
    let during: Promise<unknown[]> | undefined
    let slowStep: (() => void) | undefined
    // The room check comes just before the VACUUM: the slow step is stood for there.
    const slow = { ...fs, statfsSync: (dir: string) => { const b = slowStep; slowStep = undefined; b?.(); return fs.statfsSync(dir) } } as unknown as typeof fs
    // As two processes: what main posts waits until the worker is free, and
    // main's own clocks run while the worker is in its step (fake clocks, so
    // that they can be run from inside it).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const sup = new TokenomicsSupervisor({
      forkChild: () => {
        workers.push(createTokenomicsWorker({ post: (m) => toMain(m), onMessage: (h) => { handle = h } }, { fs: slow }))
        return { transport: { post: (m: ToTkWorker) => { toWorker.push(m) }, onMessage: (h: (m: FromTkWorker) => void) => { toMain = h }, kill: () => {} }, kill: () => {}, onExit: () => {} }
      },
      dbPath, pricing: PRICING, configs: [], claudeProjectsDir: path.join(tmp, 'claude'), codexSessionsDir: path.join(tmp, 'codex'), codexRealmSessionsDirs: [],
      watching: true, queryTimeoutMs: 500, emit: () => {},
    })
    const deliver = (): void => { while (toWorker.length) handle(toWorker.shift()!) }
    const turn = (): void => { vi.advanceTimersByTime(1); deliver() }
    try {
      sup.start()
      await until(() => shape() === 'view', turn)
      slowStep = () => {
        during = sup.query('summary', {})
        during.catch(() => {})
        // Three times the time a question is given.
        vi.advanceTimersByTime(1500)
      }
      sup.setOnScreen(false)
      await until(() => during !== undefined, turn)
      deliver()
      await expect(during).resolves.toHaveLength(1)
      expect(state()).toBe('done')
    } finally {
      sup.shutdown()
      vi.useRealTimers()
    }
  })
})
