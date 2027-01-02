/**
 * #843: a turn of a model read before the price list held it was stored under
 * the closest older price name (claude-opus-5-6 under claude-opus-5), and the
 * events, the daily and hourly totals and the per-session models kept it, so
 * it took the older price for good. When the worker is given a price list it
 * now puts a stored name right where the list matches the model more closely
 * (its own name, or a longer name it starts with), and only there.
 *
 * The worker-level cases go through the worker's own messages (open, then
 * set-pricing when a newer list arrives). Every database is a file of its own
 * in a temporary folder.
 *
 * Native: better-sqlite3 is built for Electron, so this runs under
 * `npm run test:unit:native` (CI and the test VM), not in the host's vitest run.
 */
import { it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { openTkDb as openTkDbRaw } from '../../../src/main/tokenomics/tk-db'
import { describeBothShapes, isCompact, openShaped, workerDeps } from './tk-store-shapes'
import { closerPriceModel } from '../../../src/main/tokenomics/tk-parse'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import type { TkEvent, TkPricing } from '../../../src/main/tokenomics/tk-types'
import { tkFolders } from '../../helpers/tk-folders'

const OLD: Record<string, TkPricing> = {
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
}
const NEW: Record<string, TkPricing> = {
  ...OLD,
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
}
/** One million input and one million cache read tokens: what each name costs. */
const COST = { 'claude-opus-5': 5.5, 'claude-opus-5-6': 4.2, 'claude-sonnet-5': 2.2, 'claude-sonnet-5-6': 2.1 } as const

const T0 = Date.UTC(2026, 11, 22, 10, 0, 0)
const NOW = T0 + 86_400_000

let tmp: string
let dbPath: string
let opened: Array<{ close(): void }>
let workers: Array<{ stop(): void }>

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tkname-')))
  dbPath = path.join(tmp, 'tk.db')
  opened = []
  workers = []
})
afterEach(() => {
  for (const w of workers) { try { w.stop() } catch { /* already stopped */ } }
  for (const db of opened) { try { db.close() } catch { /* already closed */ } }
  // Only the folder this test made: its own prefix, directly in the temp folder.
  if (path.basename(tmp).startsWith('tkname-') && path.dirname(tmp) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(tmp, { recursive: true, force: true })
})

const openTkDb = (opts?: Parameters<typeof openTkDbRaw>[1]) => { const db = openShaped(dbPath, opts); opened.push(db); return db }

// ── the worker, through its messages ──

const line = (n: number, sessionId: string, model: string, minute: number): string => JSON.stringify({
  type: 'assistant', timestamp: new Date(T0 + minute * 60_000).toISOString(), sessionId, requestId: `r${n}`, cwd: 'F:\\proj',
  message: { id: `m${n}`, model, usage: { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 1_000_000 } },
})

function projects(): string {
  const dir = path.join(tmp, 'claude', 'F--proj')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'opus.jsonl'), line(1, 'opus', 'claude-opus-5-6', 0) + '\n')
  fs.writeFileSync(path.join(dir, 'sonnet.jsonl'), line(2, 'sonnet', 'claude-sonnet-5-6', 1) + '\n')
  return path.join(tmp, 'claude')
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (done()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('the worker did not get there')
}

async function startWorker(claudeDir: string, pricing: Record<string, TkPricing>) {
  const fake = new FakeTkWorkerTransport()
  const msgs: FromTkWorker[] = []
  fake.onMessage((m) => msgs.push(m))
  const worker = createTokenomicsWorker(fake.asWorkerSide(), workerDeps())
  workers.push(worker)
  let ids = 0
  const completed = (): number => msgs.filter((m) => m.type === 'index-complete').length
  const ask = <T>(kind: string, args: Record<string, unknown> = {}): T => {
    const id = ++ids
    fake.post({ type: 'query', id, kind, args })
    const answer = msgs.find((m) => m.type === 'query-result' && m.id === id)
    if (!answer || answer.type !== 'query-result') throw new Error(`no answer to ${kind}: ${JSON.stringify(msgs.slice(-3))}`)
    return answer.rows[0] as T
  }
  fake.post({ type: 'open', dbPath, pricing, configs: [{ configId: 'a', label: 'App', workingDirectory: 'F:\\proj' }], ...tkFolders(claudeDir, path.join(tmp, 'codex'))})
  return { fake, msgs, ask, completed, worker }
}

const cents = (n: number | null | undefined): number | null => (n === null || n === undefined ? null : Math.round(n * 1e6) / 1e6)

/** Every figure with a price in it, as the page reads them. */
function views(ask: <T>(kind: string, args?: Record<string, unknown>) => T) {
  const s = ask<any>('summary')
  const sessions = ask<any>('sessions')
  const detail = (id: string) => ask<any>('session-detail', { sessionId: id }).byModel.map((m: any) => [m.model, cents(m.costUsd)])
  return {
    lifetime: cents(s.kpis.lifeToDateCostUsd),
    daily: cents(s.dailySeries.reduce((a: number, d: any) => a + d.costUsd, 0)),
    models: Object.fromEntries(s.modelSplit.map((m: any) => [m.model, cents(m.costUsd)])),
    cacheReadUsd: cents(s.cacheSplit.cacheReadUsd),
    byConfig: cents(s.costByConfig.reduce((a: number, c: any) => a + (c.costUsd ?? 0), 0)),
    sessions: Object.fromEntries(sessions.rows.map((r: any) => [r.sessionId, cents(r.costUsd)])),
    opusDetail: detail('opus'),
    sonnetDetail: detail('sonnet'),
  }
}

const at = (opus: number, sonnet: number, cacheRead: number) => ({
  lifetime: cents(opus + sonnet), daily: cents(opus + sonnet), byConfig: cents(opus + sonnet),
  models: { 'claude-opus-5-6': cents(opus), 'claude-sonnet-5-6': cents(sonnet) },
  cacheReadUsd: cents(cacheRead),
  sessions: { opus: cents(opus), sonnet: cents(sonnet) },
  opusDetail: [['claude-opus-5-6', cents(opus)]],
  sonnetDetail: [['claude-sonnet-5-6', cents(sonnet)]],
})

describeBothShapes('the worker puts stored price names right when a list arrives (#843)', () => {
  it('turns read before the list held their model take its own price once it does, in every view, and an open page is told', async () => {
    const w = await startWorker(projects(), OLD)
    await until(() => w.completed() > 0)
    // Read with the older list: each model under the closest older name.
    expect(views(w.ask)).toEqual(at(COST['claude-opus-5'], COST['claude-sonnet-5'], 0.5 + 0.2))
    const before = w.completed()

    w.fake.post({ type: 'set-pricing', pricing: NEW })

    expect(views(w.ask)).toEqual(at(COST['claude-opus-5-6'], COST['claude-sonnet-5-6'], 0.2 + 0.1))
    // One message, and not a drained sweep: an open page reads again, and a
    // first index still running is not called complete by it.
    expect(w.msgs.filter((m) => m.type === 'index-complete').slice(before)).toEqual([expect.objectContaining({ drained: false, firstIndex: false })])

    // The same list again changes nothing and says nothing.
    const after = w.completed()
    w.fake.post({ type: 'set-pricing', pricing: { ...NEW } })
    expect(w.completed()).toBe(after)
  })

  it('a turn stored after the list arrived, in the same session and on the same day, takes that price with the older one', async () => {
    const claudeDir = projects()
    const w = await startWorker(claudeDir, OLD)
    await until(() => w.completed() > 0)
    w.fake.post({ type: 'set-pricing', pricing: NEW })
    const before = w.completed()

    fs.appendFileSync(path.join(claudeDir, 'F--proj', 'opus.jsonl'), line(3, 'opus', 'claude-opus-5-6', 2) + '\n')
    w.fake.post({ type: 'reindex' })
    await until(() => w.completed() > before && w.ask<any>('session-detail', { sessionId: 'opus' }).msgCount === 2)

    expect(views(w.ask)).toEqual(at(2 * COST['claude-opus-5-6'], COST['claude-sonnet-5-6'], 2 * 0.2 + 0.1))
  })

  it('a worker started with the newer list puts right what an earlier run stored, before it answers', async () => {
    const claudeDir = projects()
    const first = await startWorker(claudeDir, OLD)
    await until(() => first.completed() > 0)
    first.worker.stop()

    const second = await startWorker(claudeDir, NEW)
    // `ready` has been said and nothing else has run: the names are right already.
    expect(second.msgs.some((m) => m.type === 'ready')).toBe(true)
    expect(views(second.ask)).toEqual(at(COST['claude-opus-5-6'], COST['claude-sonnet-5-6'], 0.2 + 0.1))
  })
})

describeBothShapes('the worker does not read the tables again for the list it last re-keyed (#843)', () => {
  const BOTH_OLD = ['claude-opus-5-6 under claude-opus-5', 'claude-sonnet-5-6 under claude-sonnet-5']
  const BOTH_NEW = ['claude-opus-5-6 under claude-opus-5-6', 'claude-sonnet-5-6 under claude-sonnet-5-6']

  it('the same list again reads nothing, and a different one reads again', async () => {
    const w = await startWorker(projects(), OLD)
    await until(() => w.completed() > 0)
    w.fake.post({ type: 'set-pricing', pricing: NEW })
    // A row under an older name, written beside the worker: a read would move it.
    const other = openTkDb()
    other.insertEvents([ev(9, 'planted', 'claude-opus-5-6', 'claude-opus-5')])

    w.fake.post({ type: 'set-pricing', pricing: { ...NEW } })
    expect(names(other, 'tk_events')).toContain('claude-opus-5-6 under claude-opus-5')

    w.fake.post({ type: 'set-pricing', pricing: { ...NEW, 'claude-haiku-6': NEW['claude-opus-5'] } })
    expect(names(other, 'tk_events')).toEqual(BOTH_NEW)

    // The usual case at a start and when the fetch answers: a list that moves
    // nothing. It is remembered all the same.
    const unmoving = { ...NEW, 'claude-haiku-7': NEW['claude-opus-5'] }
    w.fake.post({ type: 'set-pricing', pricing: unmoving })
    other.insertEvents([ev(10, 'planted-later', 'claude-opus-5-6', 'claude-opus-5')])
    w.fake.post({ type: 'set-pricing', pricing: { ...unmoving } })
    expect(names(other, 'tk_events')).toContain('claude-opus-5-6 under claude-opus-5')
  })

  it('after a re-key that failed, the same list is read again', async () => {
    const w = await startWorker(projects(), OLD)
    await until(() => w.completed() > 0)
    const other = openTkDb()
    other.raw.exec("CREATE TRIGGER no_name BEFORE UPDATE OF priceModel ON tk_session_models BEGIN SELECT RAISE(ABORT, 'read-only'); END")
    w.fake.post({ type: 'set-pricing', pricing: NEW })
    expect(names(other, 'tk_events')).toEqual(BOTH_OLD)

    other.raw.exec('DROP TRIGGER no_name')
    w.fake.post({ type: 'set-pricing', pricing: { ...NEW } })
    expect(names(other, 'tk_events')).toEqual(BOTH_NEW)
  })
})

// ── a dated id at its undated name's rates ──

/** The shipped table holds undated names only; a fetched list also holds the
 *  dated id of the same model, at the same price. */
const DATED = 'claude-haiku-4-5-20251001'
const HAIKU: TkPricing = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }
const SHIPPED: Record<string, TkPricing> = { 'claude-haiku-4-5': HAIKU }
const listing = (own: TkPricing): Record<string, TkPricing> => ({ ...SHIPPED, [DATED]: own })
/** One million tokens of each kind: the cost of a turn is the four rates added. */
const HAIKU_COST = 1 + 5 + 0.1 + 1.25

function haikuProjects(): string {
  const dir = path.join(tmp, 'claude', 'F--proj')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'haiku.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: new Date(T0).toISOString(), sessionId: 'haiku', requestId: 'r1', cwd: 'F:\\proj',
    message: { id: 'm1', model: DATED, usage: { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 } },
  }) + '\n')
  return path.join(tmp, 'claude')
}

function haikuFigures(ask: <T>(kind: string, args?: Record<string, unknown>) => T) {
  const s = ask<any>('summary')
  return {
    lifetime: cents(s.kpis.lifeToDateCostUsd),
    unpriced: s.unpriced.map((u: any) => u.model),
    session: ask<any>('session-detail', { sessionId: 'haiku' }).byModel.map((m: any) => cents(m.costUsd)),
  }
}

const haikuAt = (cost: number) => ({ lifetime: cents(cost), unpriced: [], session: [cents(cost)] })

describeBothShapes('a name at the same four rates is not moved (#843)', () => {
  it('a turn keeps its price through the shipped table, a list with its dated id, and the shipped table again', async () => {
    const claudeDir = haikuProjects()
    const first = await startWorker(claudeDir, SHIPPED)
    await until(() => first.completed() > 0)
    expect(haikuFigures(first.ask)).toEqual(haikuAt(HAIKU_COST))

    first.fake.post({ type: 'set-pricing', pricing: listing({ ...HAIKU }) })
    expect(haikuFigures(first.ask)).toEqual(haikuAt(HAIKU_COST))
    first.worker.stop()

    // A later start before the fetch has answered: the shipped table alone.
    const second = await startWorker(claudeDir, SHIPPED)
    expect(haikuFigures(second.ask)).toEqual(haikuAt(HAIKU_COST))
  })

  it('a stored name the list does not hold is left for the dated id it does: the turn has its price', async () => {
    const w = await startWorker(haikuProjects(), SHIPPED)
    await until(() => w.completed() > 0)
    const other = openTkDb()
    expect(names(other, 'tk_events')).toEqual([`${DATED} under claude-haiku-4-5`])

    // The dated id alone: nothing in this list charges for the undated name.
    w.fake.post({ type: 'set-pricing', pricing: { [DATED]: { ...HAIKU } } })

    expect(haikuFigures(w.ask)).toEqual(haikuAt(HAIKU_COST))
    expect(names(other, 'tk_events')).toEqual([`${DATED} under ${DATED}`])
  })

  it.each(['input', 'output', 'cacheRead', 'cacheWrite'] as const)(
    'a later list in which the two names differ in %s moves the turn to its own', async (rate) => {
      const w = await startWorker(haikuProjects(), SHIPPED)
      await until(() => w.completed() > 0)
      w.fake.post({ type: 'set-pricing', pricing: listing({ ...HAIKU }) })

      // The same names, one rate changed.
      w.fake.post({ type: 'set-pricing', pricing: listing({ ...HAIKU, [rate]: HAIKU[rate] * 2 }) })

      expect(haikuFigures(w.ask)).toEqual(haikuAt(HAIKU_COST + HAIKU[rate]))
    })
})

// ── the database ──

const ev = (i: number, sessionId: string, model: string, priceModel: string, provider = 'claude'): TkEvent & { configId: string } => ({
  dedupKey: `${provider}:${sessionId}:${i}`, sessionId, provider: provider as TkEvent['provider'], model, priceModel,
  ts: T0 + i * 60_000, cwd: 'F:\\proj', inTok: 1_000_000, outTok: 0, cacheReadTok: 1_000_000, cacheCreateTok: 0, configId: 'cfgA',
})
const closer = (list: Record<string, TkPricing> | string[]) => {
  const keys = Array.isArray(list) ? list : Object.keys(list)
  return (model: string, stored: string) => closerPriceModel(model, stored, keys)
}
type Db = ReturnType<typeof openTkDbRaw>
const names = (db: Db, table: string): string[] =>
  (db.raw.prepare(`SELECT DISTINCT model || ' under ' || priceModel AS n FROM ${table} ORDER BY n`).all() as Array<{ n: string }>).map((r) => r.n)
const written = (db: Db): number => (db.raw.prepare('SELECT total_changes() AS n').get() as { n: number }).n
const LIVE_TABLES = ['tk_events', 'tk_daily2', 'tk_heatmap2', 'tk_session_models']
const OLD_NAME = ['claude-opus-5-6 under claude-opus-5']
const NEW_NAME = ['claude-opus-5-6 under claude-opus-5-6']

describeBothShapes('putting stored price names right in the database (#843)', () => {
  it('the events, the daily and hourly totals and the per-session models take the name, and the older versions’ totals are left', () => {
    const db = openTkDb()
    db.insertEvents([ev(1, 's1', 'claude-opus-5-6', 'claude-opus-5')])
    expect(db.querySummary(NEW, {}, NOW).kpis.lifeToDateCostUsd).toBeCloseTo(COST['claude-opus-5'], 6)

    expect(db.rekeyPriceModels(closer(NEW))).toBe(1)

    for (const t of LIVE_TABLES) expect(names(db, t), t).toEqual(NEW_NAME)
    // Those are an older build's own: none opens a compact store, so none is written there.
    for (const t of ['tk_daily', 'tk_heatmap']) expect(names(db, t), t).toEqual(isCompact(db) ? [] : OLD_NAME)
    // The price keys a query binds are read again: the new figure at once.
    expect(db.querySummary(NEW, {}, NOW).kpis.lifeToDateCostUsd).toBeCloseTo(COST['claude-opus-5-6'], 6)
    expect(db.querySessions(NEW).rows[0].costUsd).toBeCloseTo(COST['claude-opus-5-6'], 6)
  })

  it('a turn stored under the newer name after it lands in the rows that hold it, not under the older one', () => {
    const db = openTkDb()
    db.insertEvents([ev(1, 's1', 'claude-opus-5-6', 'claude-opus-5')])
    db.rekeyPriceModels(closer(NEW))
    db.insertEvents([ev(2, 's1', 'claude-opus-5-6', 'claude-opus-5-6')])
    for (const t of ['tk_daily2', 'tk_session_models']) {
      expect(db.raw.prepare(`SELECT priceModel, msgCount FROM ${t}`).all(), t).toEqual([{ priceModel: 'claude-opus-5-6', msgCount: 2 }])
    }
    expect(db.querySummary(NEW, {}, NOW).kpis.lifeToDateCostUsd).toBeCloseTo(2 * COST['claude-opus-5-6'], 6)
  })

  // 2.1.3-beta.44: a turn filed under a longer name its model does not start with goes back to the model's own, in the events
  // and in every total, once, and a second start moves nothing.
  it('a turn under a longer name that was never its model’s goes back to it in every total', () => {
    const db = openTkDb()
    const list = ['claude-fable-5', 'claude-fable-5-2']
    db.insertEvents([ev(1, 's1', 'claude-fable-5-20260101', 'claude-fable-5-2')])
    expect(db.rekeyPriceModels(closer(list))).toBe(1)
    for (const t of LIVE_TABLES) expect(names(db, t), t).toEqual(['claude-fable-5-20260101 under claude-fable-5'])
    expect(db.rekeyPriceModels(closer(list))).toBe(0)
  })

  it('an empty, shorter or unrelated list moves nothing and writes nothing', () => {
    const db = openTkDb()
    db.insertEvents([
      ev(1, 'a', 'claude-opus-5-6', 'claude-opus-5-6'),
      ev(2, 'b', 'claude-opus-5-6-20261001', 'claude-opus-5-6'),
      ev(3, 'c', 'claude-opus-5-6', 'claude-opus-5'),
      // No name matched at all: stored under its own.
      ev(4, 'd', 'claude-haiku-6-20270101', 'claude-haiku-6-20270101'),
    ])
    const before = written(db)
    for (const list of [[], ['claude-opus-5'], ['claude-sonnet-5'], ['claude-opus-4-8', 'claude-opus-5'], ['claude-haiku-6']]) {
      expect(db.rekeyPriceModels(closer(list)), list.join()).toBe(0)
    }
    expect(written(db)).toBe(before)
  })

  it('a row whose stored name is right is not written', () => {
    const db = openTkDb()
    db.insertEvents([ev(1, 's1', 'claude-opus-5-6', 'claude-opus-5'), ev(2, 's2', 'claude-opus-5', 'claude-opus-5')])
    expect(db.rekeyPriceModels(closer(NEW))).toBe(1)
    const before = written(db)
    expect(db.rekeyPriceModels(closer(NEW))).toBe(0)
    expect(written(db)).toBe(before)
  })

  it('a turn priced by its model’s own id is never written', () => {
    const db = openTkDb()
    db.insertEvents([ev(1, 'x', 'gpt-5.3-codex-spark', 'gpt-5.3-codex-spark', 'codex')])
    const before = written(db)
    expect(db.rekeyPriceModels(closer(['gpt-5', 'gpt-5.3-codex']))).toBe(0)
    expect(written(db)).toBe(before)
  })

  it('a rebuild of the totals under way cannot bring an older name back', () => {
    const db = openTkDb()
    db.insertEvents([1, 2, 3].map((i) => ev(i, `s${i}`, 'claude-opus-5-6', 'claude-opus-5')))
    db.beginRollupRebuild()
    expect(db.stepRollupRebuild(1).finished).toBe(false)

    expect(db.rekeyPriceModels(closer(NEW))).toBe(1)
    for (let i = 0; i < 10 && !db.stepRollupRebuild(1).finished; i++) { /* page on */ }

    for (const t of LIVE_TABLES) expect(names(db, t), t).toEqual(NEW_NAME)
    expect(db.querySummary(NEW, {}, NOW).kpis.lifeToDateCostUsd).toBeCloseTo(3 * COST['claude-opus-5-6'], 6)
  })

  it('a write that fails moves nothing, is logged once, and the next set of the list tries again', () => {
    const log: string[] = []
    const db = openTkDb({ log: (m) => log.push(m) })
    db.insertEvents([ev(1, 's1', 'claude-opus-5-6', 'claude-opus-5')])
    // The last of the four tables refuses: the three before it go back too.
    db.raw.exec("CREATE TRIGGER no_name BEFORE UPDATE OF priceModel ON tk_session_models BEGIN SELECT RAISE(ABORT, 'read-only'); END")

    // null: not run to its end, which is not the same as nothing to move.
    expect(db.rekeyPriceModels(closer(NEW))).toBeNull()
    expect(db.rekeyPriceModels(closer(NEW))).toBeNull()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(/price names.*read-only/)
    for (const t of LIVE_TABLES) expect(names(db, t), t).toEqual(OLD_NAME)

    db.raw.exec('DROP TRIGGER no_name')
    expect(db.rekeyPriceModels(closer(NEW))).toBe(1)
    for (const t of LIVE_TABLES) expect(names(db, t), t).toEqual(NEW_NAME)
  })
})
