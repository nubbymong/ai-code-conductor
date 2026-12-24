/**
 * TKST43: the usage worker makes its store smaller while it lives. It does so
 * after its first pass over the transcripts, a step at a time: queries are
 * answered between the steps with the same figures; stopped part way (the page
 * closed), the next worker goes on; with no free room it leaves the store as it
 * is and says so; and a store with no turns is compact from the start.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createTokenomicsWorker, type TkWorkerDeps } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport, type FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { openTkDb } from '../../../src/main/tokenomics/tk-db'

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

  function start(deps: TkWorkerDeps = {}) {
    const fake = new FakeTkWorkerTransport()
    const msgs: FromTkWorker[] = []
    fake.onMessage((m) => msgs.push(m))
    const w = createTokenomicsWorker(fake.asWorkerSide(), deps)
    workers.push(w)
    fake.post({ type: 'open', dbPath, pricing: PRICING, configs: [], claudeProjectsDir: path.join(tmp, 'claude'), codexSessionsDir: path.join(tmp, 'codex'), codexRealmSessionsDirs: [] })
    let qid = 0
    /** The fake transport answers at once. */
    const ask = (kind: string): any => {
      const id = ++qid
      fake.post({ type: 'query', id, kind, args: {} })
      return (msgs.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows[0]
    }
    const said = (): string[] => msgs.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))
    return { w, ask, said }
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
    start()
    expect(shape()).toBe('view')
  })
})
