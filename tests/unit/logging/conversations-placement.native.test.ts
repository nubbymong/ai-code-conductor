/**
 * Native test of the placement rules of the conversation model (lane LOGS40, PR 1, review
 * round): where a row goes when it comes live and when the one-time build places it, how the
 * groups of the list are cut, what search places and leaves out, what a build that throws
 * does, and how a page of a conversation is read. Must run under Electron-as-Node (the
 * runner of the native tests): better-sqlite3 is built for Electron's ABI.
 *
 * Every row, folder, id and account here is made up. A fresh tmp dir per test.
 */
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import type { TranscriptsDb, NewMessage } from '../../../src/main/logging/transcripts-db'
import { SNIPPET_MARK_CLOSE, SNIPPET_MARK_OPEN } from '../../../src/shared/logs-conversations'

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const fileOf = (n: number): string => `/home/dev/.claude/projects/alpha/${ID(n)}.jsonl`
const keyOf = (p: string): string => p.split('/').pop()!.replace(/\.jsonl$/, '')
const classify = (_p: string, t: string): string => (t.startsWith('<system-reminder>') ? 'context' : t.startsWith('<command-name>') ? 'command' : 'message')
const DEPS = { classify, fileKey: keyOf }

const T = 1_700_000_000_000
const DAY = 86_400_000
type Row = [number, string, string, string]
const rowsOf = (list: Row[], from = 0): NewMessage[] => list.map(([t, role, kind, content], i) => ({ idx: from + i, ts: T + t, role, kind, content }))

const P0 = 'Please add a login form to the settings page now'

describe('placement of rows into conversations (LOGS40 review round)', () => {
  let dir: string
  let dbPath: string
  let db: TranscriptsDb

  const inspect = <X>(fn: (raw: InstanceType<typeof Database>) => X): X => {
    const raw = new Database(dbPath)
    try { return fn(raw) } finally { raw.close() }
  }
  const all = <X>(sql: string, ...a: unknown[]): X[] => inspect((raw) => raw.prepare(sql).all(...a) as X[])
  const one = <X>(sql: string, ...a: unknown[]): X => inspect((raw) => raw.prepare(sql).get(...a) as X)
  const buildAll = (d: TranscriptsDb = db): void => {
    for (let i = 0; i < 100 && d.buildStep(3, DEPS).state !== 'done'; i++) { /* step */ }
    expect(d.conversationsBuilt()).toBe(true)
  }
  /** A run bound to files, as an older build stored it: rows with no span (the build places them). */
  function seed(o: { sessionId: string; at: number; files: number[]; rows: Row[]; cwd?: string; live?: boolean; provider?: string; label?: string }): number {
    const runId = db.insertRun({ sessionId: o.sessionId, configLabel: o.label ?? `CFG_${o.sessionId}`, projectCwd: o.cwd ?? '/work/alpha', accountEmail: 'dev@example.test', provider: o.provider ?? 'claude', startedAt: T + o.at })
    for (const f of o.files) db.bindTranscript(runId, fileOf(f), { confidence: 'exact', parserVersion: 3 })
    db.appendMessages(runId, rowsOf(o.rows))
    if (!o.live) db.closeRun(o.sessionId, T + o.at + 900, 'exited')
    return runId
  }
  /** What a conversation shows, in reading order (no synthesized relaunch row). */
  const shownOf = (convId: number, limit = 500): Array<{ runId: number; idx: number; ts: number; content: string }> =>
    db.readMessagesPage({ conversationId: convId }, { anchor: 'tail', dir: 'older', limit })
      .filter((m) => m.kind !== 'relaunch')
      .map((m) => ({ runId: m.runId, idx: m.idx, ts: m.ts - T, content: m.content }))
  const convOfFile = (n: number): number => one<{ convId: number }>('SELECT convId FROM conversation_files WHERE fileKey = ?', keyOf(fileOf(n))).convId

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'conversations-placement-'))
    dbPath = join(dir, 'transcripts.db')
    db = openTranscriptsDb(dbPath)
  })
  afterEach(() => {
    try { db.close() } catch { /* closed by the test */ }
    rmSync(dir, { recursive: true, force: true })
  })

  // -------------------------------------------------------------------------
  describe('a divider takes no time', () => {
    // One run writes file A, rotates to file B (a divider at 500, a time later than anything B holds
    // of its own), and B replays A's three rows and goes on with a prompt at 400 and a reply at 450.
    const A: Row[] = [[100, 'user', 'message', P0], [110, 'assistant', 'message', 'Sure, I will add it'], [120, 'user', 'message', 'ok thanks for that']]
    const B: Row[] = [...A, [400, 'user', 'message', 'now add the tests for the form'], [450, 'assistant', 'message', 'tests are added']]
    const OWN = ['now add the tests for the form', 'tests are added']

    it('built: the rows B goes on with are shown, and the conversation ends at its last reply, not at the divider', () => {
      seed({ sessionId: 's1', at: 50, files: [1, 2], rows: [...A, [500, 'system', 'clear', ''], ...B] })
      buildAll()
      const c = convOfFile(1)
      expect(convOfFile(2)).toBe(c)
      expect(shownOf(c).map((m) => m.content).filter((x) => OWN.includes(x))).toEqual(OWN)
      expect(one<{ lastTs: number; nPrompt: number }>('SELECT lastTs, nPrompt FROM conversations WHERE convId = ?', c)).toEqual({ lastTs: T + 450, nPrompt: 3 })
    })

    it('live: the same rows give the same conversation as the build', () => {
      // the build's
      seed({ sessionId: 's1', at: 50, files: [1, 2], rows: [...A, [500, 'system', 'clear', ''], ...B] })
      buildAll()
      const built = { shown: shownOf(convOfFile(1)).map((m) => [m.ts, m.content]), conv: one<{ lastTs: number; firstTs: number; nPrompt: number; nReply: number }>('SELECT lastTs, firstTs, nPrompt, nReply FROM conversations WHERE convId = ?', convOfFile(1)) }
      db.close()
      rmSync(dir, { recursive: true, force: true })

      // the same rows as the tail loop stores them: file A, the rotation's divider (closing A's span), file B
      dir = mkdtempSync(join(tmpdir(), 'conversations-placement-'))
      dbPath = join(dir, 'transcripts.db')
      db = openTranscriptsDb(dbPath)
      buildAll() // nothing stored yet: built at once, so rows are placed as they come
      const runId = db.insertRun({ sessionId: 's1', configLabel: 'L', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T + 50 })
      const ta = db.bindTranscript(runId, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      db.appendBatch(runId, ta, rowsOf(A), 100, undefined, { fileKey: keyOf(fileOf(1)) })
      const dividerIdx = db.nextIdx(runId)
      db.appendMessages(runId, [{ idx: dividerIdx, ts: T + 500, role: 'system', kind: 'clear', content: '' }])
      db.closeRunSpans(runId, dividerIdx)
      const tb = db.bindTranscript(runId, fileOf(2), { confidence: 'exact', parserVersion: 3 }).transcriptId
      db.appendBatch(runId, tb, rowsOf(B, dividerIdx + 1), 100, undefined, { fileKey: keyOf(fileOf(2)) })
      const c = convOfFile(1)
      expect(convOfFile(2)).toBe(c)
      expect({
        shown: shownOf(c).map((m) => [m.ts, m.content]),
        conv: one('SELECT lastTs, firstTs, nPrompt, nReply FROM conversations WHERE convId = ?', c),
      }).toEqual(built)
    })

    it('a conversation whose last reply was long before its /clear is on the day of the reply', () => {
      seed({ sessionId: 's1', at: 50, files: [1], rows: [[100, 'user', 'message', P0], [110, 'assistant', 'message', 'Sure'], [4 * DAY, 'system', 'clear', '']] })
      buildAll()
      expect(one<{ lastTs: number }>('SELECT lastTs FROM conversations WHERE convId = ?', convOfFile(1)).lastTs).toBe(T + 110)
      // and it is listed under that day, not the day of the divider
      expect(db.conversations({ by: 'machines', key: '', limit: 5 })[0].lastTs).toBe(T + 110)
    })
  })

  // -------------------------------------------------------------------------
  describe('two live runs on one file', () => {
    it('show a line once, whichever stored it first', () => {
      buildAll() // an empty file: built at once, rows are placed as they come
      const mk = (sessionId: string, at: number) => {
        const runId = db.insertRun({ sessionId, configLabel: sessionId, projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T + at })
        const transcriptId = db.bindTranscript(runId, fileOf(1), { confidence: 'heuristic', parserVersion: 3 }).transcriptId
        return { runId, transcriptId }
      }
      const r1 = mk('s1', 1)
      const r2 = mk('s2', 2)
      const put = (r: { runId: number; transcriptId: number }, list: Row[], from: number) =>
        db.appendBatch(r.runId, r.transcriptId, rowsOf(list, from), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      const line = (t: number, role: string, content: string): Row => [t, role, 'message', content]
      put(r1, [line(10, 'user', P0), line(20, 'assistant', 'first reply')], 0)
      // run 2 stores the lines run 1 has, and one more that run 1 has not stored yet
      put(r2, [line(10, 'user', P0), line(20, 'assistant', 'first reply'), line(30, 'assistant', 'second reply')], 0)
      // run 1 then stores that line too, and one of its own
      put(r1, [line(30, 'assistant', 'second reply'), line(40, 'assistant', 'third reply')], 2)
      // and run 2 stores that one
      put(r2, [line(40, 'assistant', 'third reply')], 3)

      const c = convOfFile(1)
      expect(shownOf(c).map((m) => [m.ts, m.content])).toEqual([[10, P0], [20, 'first reply'], [30, 'second reply'], [40, 'third reply']])
      expect(one<{ nPrompt: number; nReply: number; lastTs: number }>('SELECT nPrompt, nReply, lastTs FROM conversations WHERE convId = ?', c)).toEqual({ nPrompt: 1, nReply: 3, lastTs: T + 40 })
      // each line is found once
      expect(db.searchMessages('second').length).toBe(1)
      // the shown spans are in time order and never overlap
      const spans = all<{ startTs: number; runId: number; fromIdx: number; toIdx: number | null }>(
        'SELECT startTs, runId, fromIdx, toIdx FROM conversation_spans WHERE convId = ? AND shown = 1 ORDER BY startTs, runId, fromIdx', c)
      for (let i = 1; i < spans.length; i++) expect(spans[i].startTs).toBeGreaterThan(spans[i - 1].startTs)
    })

    it('a run that goes on after its own rows makes no copies, whatever the times of one message\'s rows', () => {
      buildAll()
      const runId = db.insertRun({ sessionId: 's1', configLabel: 'L', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T })
      const transcriptId = db.bindTranscript(runId, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      const same: Row[] = [[10, 'user', 'message', P0], [20, 'assistant', 'message', 'a reply'], [20, 'assistant', 'tool_call', ''], [20, 'assistant', 'tool_call', '']]
      db.appendBatch(runId, transcriptId, rowsOf(same.slice(0, 2)), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      db.appendBatch(runId, transcriptId, rowsOf(same.slice(2), 2), 2, undefined, { fileKey: keyOf(fileOf(1)) })
      expect(shownOf(convOfFile(1)).length).toBe(4)
      expect(one<{ c: number }>('SELECT COUNT(*) AS c FROM conversation_spans WHERE shown = 0').c).toBe(0)
    })
  })

  // -------------------------------------------------------------------------
  describe('a file joined into an older conversation', () => {
    it('answers which conversation it was merged from, once', () => {
      buildAll()
      const first = db.insertRun({ sessionId: 's1', configLabel: 'L1', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T })
      const t1 = db.bindTranscript(first, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      const a: Row[] = [[10, 'user', 'message', P0], [20, 'assistant', 'message', 'Sure'], [30, 'user', 'message', 'and then the tests please']]
      const r1 = db.appendBatch(first, t1, rowsOf(a), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      expect(r1.mergedFrom).toBeNull()
      db.closeRun('s1', T + 40, 'exited')
      db.closeRunSpans(first)

      // a tab resumes it: a new file whose first rows are the same ones
      const second = db.insertRun({ sessionId: 's2', configLabel: 'L2', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T + 100 })
      const t2 = db.bindTranscript(second, fileOf(2), { confidence: 'exact', parserVersion: 3 }).transcriptId
      const r2 = db.appendBatch(second, t2, rowsOf([...a, [200, 'user', 'message', 'one more thing about it please']]), 1, undefined, { fileKey: keyOf(fileOf(2)) })
      expect(r2.conversationId).toBe(r1.conversationId)
      expect(r2.mergedFrom).not.toBeNull()
      expect(r2.mergedFrom).not.toBe(r2.conversationId)
      // the conversation that was merged away is gone
      expect(one<{ c: number }>('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', r2.mergedFrom).c).toBe(0)
      const r3 = db.appendBatch(second, t2, rowsOf([[300, 'assistant', 'message', 'done']], 4), 2, undefined, { fileKey: keyOf(fileOf(2)) })
      expect(r3).toEqual({ conversationId: r1.conversationId, mergedFrom: null })
    })
  })

  // -------------------------------------------------------------------------
  describe('where a conversation lives (what Resume reads)', () => {
    it('its harness files newest first: the file a resume wrote comes before the one it took up', () => {
      buildAll()
      const first = db.insertRun({ sessionId: 's1', configId: 'cfg-one', configLabel: 'L1', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T })
      const t1 = db.bindTranscript(first, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      const a: Row[] = [[10, 'user', 'message', P0], [20, 'assistant', 'message', 'Sure'], [30, 'user', 'message', 'and then the tests please']]
      const r1 = db.appendBatch(first, t1, rowsOf(a), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      db.closeRun('s1', T + 40, 'exited')
      db.closeRunSpans(first)
      expect(db.conversationPlace(r1.conversationId!, keyOf)).toMatchObject({ configId: 'cfg-one', files: [{ key: keyOf(fileOf(1)), path: fileOf(1) }] })

      // a tab resumes it on another config: a new file whose first rows are the same ones
      const second = db.insertRun({ sessionId: 's2', configId: 'cfg-two', configLabel: 'L2', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T + 100 })
      const t2 = db.bindTranscript(second, fileOf(2), { confidence: 'exact', parserVersion: 3 }).transcriptId
      const r2 = db.appendBatch(second, t2, rowsOf([...a, [200, 'user', 'message', 'one more thing about it please']]), 1, undefined, { fileKey: keyOf(fileOf(2)) })
      expect(r2.conversationId).toBe(r1.conversationId)
      expect(db.conversationPlace(r1.conversationId!, keyOf)).toMatchObject({
        configId: 'cfg-two',
        files: [{ key: keyOf(fileOf(2)), path: fileOf(2) }, { key: keyOf(fileOf(1)), path: fileOf(1) }],
      })
    })
  })

  // -------------------------------------------------------------------------
  describe('naming a live conversation', () => {
    it('answers whether there was a live conversation to take the name', () => {
      buildAll()
      expect(db.nameLiveConversation('s1', 'My work')).toBe(false)
      const runId = db.insertRun({ sessionId: 's1', configLabel: 'L1', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T })
      const t = db.bindTranscript(runId, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      expect(db.nameLiveConversation('s1', 'My work')).toBe(false) // bound, but no row yet
      db.appendBatch(runId, t, rowsOf([[10, 'user', 'message', P0], [20, 'assistant', 'message', 'ok']]), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      expect(db.nameLiveConversation('s1', 'My work')).toBe(true)
      expect(db.conversationForSession('s1')?.title).toBe('My work')
    })
  })

  // -------------------------------------------------------------------------
  describe('search', () => {
    it('marks the matched words with control characters, so brackets in the text are the text\'s own', () => {
      seed({ sessionId: 's1', at: 10, files: [1], rows: [[10, 'user', 'message', 'set arr[0] then fix the needle in [config] please'], [20, 'assistant', 'message', 'ok']] })
      buildAll()
      const [hit] = db.searchMessages('needle')
      expect(hit.snippet).toBe(`set arr[0] then fix the ${SNIPPET_MARK_OPEN}needle${SNIPPET_MARK_CLOSE} in [config] please`)
    })

    it('leaves out the text the harness added (context rows), and says the title and whether it is live', () => {
      seed({
        sessionId: 's1', at: 10, files: [1], label: 'My config',
        rows: [[10, 'user', 'message', '<system-reminder>hooknoise from the harness</system-reminder>'], [11, 'user', 'message', 'hooknoise in what I typed too'], [20, 'assistant', 'message', 'ok']],
      })
      buildAll()
      const hits = db.searchMessages('hooknoise')
      expect(hits.map((h) => h.idx)).toEqual([1])
      expect(hits[0]).toMatchObject({ title: 'hooknoise in what I typed too', live: false })
    })

    it('says live for a conversation being written', () => {
      buildAll()
      const runId = db.insertRun({ sessionId: 's1', configLabel: 'L1', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T })
      const t = db.bindTranscript(runId, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      db.appendBatch(runId, t, rowsOf([[10, 'user', 'message', 'a prompt about hedgehogs please'], [20, 'assistant', 'message', 'hedgehogs noted']]), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      const hits = db.searchMessages('hedgehogs')
      expect(hits.length).toBe(2)
      expect(hits.every((h) => h.live && h.title === 'a prompt about hedgehogs please')).toBe(true)
    })
  })

  // -------------------------------------------------------------------------
  describe('the groups of the list', () => {
    // now: 17 Dec 2026, 13:00 local
    const NOW = new Date(2026, 11, 17, 13, 0, 0).getTime()
    const at = (y: number, m: number, d: number, h = 10): number => new Date(y, m - 1, d, h, 0, 0).getTime() - T
    let n = 0
    const conv = (when: number, o: { cwd?: string } = {}): void => {
      n++
      seed({ sessionId: `g${n}`, at: when, files: [n], cwd: o.cwd ?? '/work/alpha', rows: [[when + 10, 'user', 'message', `a prompt number ${n} with enough words in it`], [when + 20, 'assistant', 'message', 'ok']] })
    }
    beforeEach(() => {
      n = 0
      conv(at(2026, 12, 17)) // today
      conv(at(2026, 12, 16)) // yesterday
      conv(at(2026, 12, 12)) // five days back: in the last seven days
      conv(at(2026, 12, 8)) // this month, older than seven days
      conv(at(2026, 12, 2))
      conv(at(2026, 11, 28)) // last month, but within seven days of 3 December
      conv(at(2026, 11, 20))
      conv(at(2026, 11, 3))
      conv(at(2026, 6, 9)) // months ago
      conv(at(2025, 12, 30)) // last year
      buildAll()
    })
    const total = (g: Array<{ count: number }>): number => g.reduce((s, x) => s + x.count, 0)

    it('recent: the last seven days a day each, then one group for the rest', () => {
      const g = db.conversationGroups('recent', NOW)
      expect(g.map((x) => [x.key, x.count])).toEqual([['2026-12-17', 1], ['2026-12-16', 1], ['2026-12-12', 1], ['earlier', 7]])
      expect(total(g)).toBe(10)
    })

    it('recent: a group read by its key is the rows of that group, and the earlier ones are the rest', () => {
      const earlier = db.conversations({ by: 'recent', key: 'earlier', limit: 50, now: NOW })
      expect(earlier).toHaveLength(7)
      expect(earlier[0].lastTs).toBeLessThan(T + at(2026, 12, 12) + 1000)
      expect(db.conversations({ by: 'recent', key: '2026-12-16', limit: 50, now: NOW })).toHaveLength(1)
    })

    it('dates: the last seven days and the rest of this month a day each, an older month one group', () => {
      const g = db.conversationGroups('dates', NOW)
      expect(g.map((x) => [x.key, x.count])).toEqual([
        ['2026-12-17', 1], ['2026-12-16', 1], ['2026-12-12', 1], ['2026-12-08', 1], ['2026-12-02', 1], ['2026-11', 3], ['2026-06', 1], ['2025-12', 1],
      ])
      expect(total(g)).toBe(10)
    })

    it('dates: a month is read by its key and holds that month\'s conversations only', () => {
      expect(db.conversations({ by: 'dates', key: '2026-11', limit: 50, now: NOW })).toHaveLength(3)
      expect(db.conversations({ by: 'dates', key: '2025-12', limit: 50, now: NOW })).toHaveLength(1)
      expect(db.conversations({ by: 'dates', key: '2026-12-08', limit: 50, now: NOW })).toHaveLength(1)
      // a key that is neither a day nor a month is nothing, not everything
      expect(db.conversations({ by: 'dates', key: '', limit: 50, now: NOW })).toEqual([])
      expect(db.conversations({ by: 'dates', key: '2026', limit: 50, now: NOW })).toEqual([])
    })

    it('dates: early in a month the last seven days still name their days', () => {
      const early = new Date(2026, 11, 3, 13, 0, 0).getTime() // 3 Dec: the seven days reach back into November
      const g = db.conversationGroups('dates', early)
      expect(g.map((x) => [x.key, x.count])).toEqual([
        ['2026-12-17', 1], ['2026-12-16', 1], ['2026-12-12', 1], ['2026-12-08', 1], ['2026-12-02', 1], ['2026-11-28', 1], ['2026-11', 2], ['2026-06', 1], ['2025-12', 1],
      ])
      expect(total(g)).toBe(10)
      // the month holds what the days do not: no conversation twice
      expect(db.conversations({ by: 'dates', key: '2026-11', limit: 50, now: early })).toHaveLength(2)
    })

    it('every grouping counts each conversation once', () => {
      for (const by of ['recent', 'dates', 'projects', 'machines', 'accounts'] as const) expect(total(db.conversationGroups(by, NOW))).toBe(10)
    })

    it('machines: this computer first, though another machine was active more lately', () => {
      inspect((raw) => raw.prepare("UPDATE conversations SET machineId = 'Pi', lastTs = ? WHERE convId = 1").run(T + at(2027, 1, 1)))
      expect(db.conversationGroups('machines', NOW).map((x) => x.key)).toEqual(['', 'Pi'])
    })
  })

  // -------------------------------------------------------------------------
  describe('a build that throws', () => {
    it('steps past the run that throws, builds the rest, and says which', () => {
      seed({ sessionId: 's1', at: 10, files: [1], rows: [[10, 'user', 'message', 'a prompt about the first topic please'], [20, 'assistant', 'message', 'ok']] })
      seed({ sessionId: 's2', at: 20, files: [2], rows: [[10, 'user', 'message', 'a prompt that the classifier cannot read'], [20, 'assistant', 'message', 'ok']] })
      seed({ sessionId: 's3', at: 30, files: [3], rows: [[10, 'user', 'message', 'a prompt about the third topic please'], [20, 'assistant', 'message', 'ok']] })
      const deps = { classify: (p: string, t: string) => { if (t.includes('cannot read')) throw new Error('classifier broke'); return classify(p, t) }, fileKey: keyOf }
      const failed: Array<{ runId: number; message: string }> = []
      let last = db.buildStep(2, deps)
      for (let i = 0; i < 20 && last.state !== 'done'; i++) { failed.push(...(last.failedRuns ?? [])); last = db.buildStep(2, deps) }
      failed.push(...(last.failedRuns ?? []))
      expect(last.state).toBe('done')
      expect(failed).toEqual([{ runId: 2, message: 'classifier broke' }])
      expect(last.totals).toMatchObject({ conversations: 2, runs: 3, failed: 1 })
      expect(db.conversationsBuilt()).toBe(true)
      // the run that threw is as it was: no span, no conversation, no kind changed
      expect(one<{ c: number }>('SELECT COUNT(*) AS c FROM conversation_spans WHERE runId = 2').c).toBe(0)
      expect(one<{ c: number }>('SELECT COUNT(*) AS c FROM conversation_files WHERE fileKey = ?', keyOf(fileOf(2))).c).toBe(0)
      expect(db.conversationGroups('machines').reduce((s, g) => s + g.count, 0)).toBe(2)
    })

    it('a step that throws as a whole changes nothing and can be tried again', () => {
      seed({ sessionId: 's1', at: 10, files: [1], rows: [[10, 'user', 'message', 'a prompt about the first topic please'], [20, 'assistant', 'message', 'ok']] })
      // the table the build keeps its place in is out of reach: the step throws, as a failing disk would make it
      inspect((raw) => raw.exec('ALTER TABLE meta RENAME TO meta_away'))
      expect(() => db.buildStep(2, DEPS)).toThrow()
      inspect((raw) => raw.exec('ALTER TABLE meta_away RENAME TO meta'))
      expect(one<{ c: number }>('SELECT COUNT(*) AS c FROM conversation_spans').c).toBe(0)
      buildAll()
      expect(db.conversationGroups('machines').reduce((s, g) => s + g.count, 0)).toBe(1)
    })
  })

  // -------------------------------------------------------------------------
  describe('paging a conversation', () => {
    it('reads the same rows in the same order whatever the page size, from either end', () => {
      // three runs: run 1 writes 0..9; run 2 replays 0..9 (copies) and goes on; run 3 is a later span of the first file
      const rows1: Row[] = Array.from({ length: 10 }, (_, i) => [10 + i, i % 2 === 0 ? 'user' : 'assistant', 'message', `line one ${i} ${P0}`])
      seed({ sessionId: 's1', at: 1, files: [1], rows: rows1 })
      const rows2: Row[] = [...rows1, ...Array.from({ length: 7 }, (_, i) => [100 + i, i % 2 === 0 ? 'user' : 'assistant', 'message', `line two ${i} ${P0}`] as Row)]
      seed({ sessionId: 's2', at: 50, files: [1], rows: rows2 })
      seed({ sessionId: 's3', at: 200, files: [1], rows: Array.from({ length: 5 }, (_, i) => [300 + i, i % 2 === 0 ? 'user' : 'assistant', 'message', `line three ${i} ${P0}`] as Row) })
      buildAll()
      const c = convOfFile(1)
      const reference = shownOf(c).map((m) => `${m.runId}:${m.idx}`)
      expect(reference.length).toBe(10 + 7 + 5)

      for (const limit of [1, 2, 3, 7, 10, 22, 100]) {
        // from the tail, back with older pages
        const back: string[] = []
        let anchor: { runId: number; idx: number } | 'tail' = 'tail'
        for (let guard = 0; guard < 60; guard++) {
          const page = db.readMessagesPage({ conversationId: c }, { anchor, dir: 'older', limit }).filter((m) => m.kind !== 'relaunch')
          if (page.length === 0) break
          back.unshift(...page.map((m) => `${m.runId}:${m.idx}`))
          anchor = { runId: page[0].runId, idx: page[0].idx }
        }
        expect(back, `older pages of ${limit}`).toEqual(reference)
        // from the first row, forward with newer pages
        const fwd: string[] = [reference[0]]
        const [r0, i0] = reference[0].split(':').map(Number)
        let a: { runId: number; idx: number } = { runId: r0, idx: i0 }
        for (let guard = 0; guard < 60; guard++) {
          const page = db.readMessagesPage({ conversationId: c }, { anchor: a, dir: 'newer', limit }).filter((m) => m.kind !== 'relaunch')
          if (page.length === 0) break
          fwd.push(...page.map((m) => `${m.runId}:${m.idx}`))
          a = { runId: page[page.length - 1].runId, idx: page[page.length - 1].idx }
        }
        expect(fwd, `newer pages of ${limit}`).toEqual(reference)
      }
    })

    it('reads a page of a very long conversation without reading the rest of it', { timeout: 60_000 }, () => {
      // one span of 50,000 rows: a page of 5 takes the rows at its end by (runId, idx) and stops
      const rows: Row[] = Array.from({ length: 50_000 }, (_, i) => [10 + i, i % 2 === 0 ? 'user' : 'assistant', 'message', `row ${i}`])
      seed({ sessionId: 's1', at: 1, files: [1], rows })
      buildAll()
      const c = convOfFile(1)
      const t0 = process.hrtime.bigint()
      for (let i = 0; i < 20; i++) db.readMessagesPage({ conversationId: c }, { anchor: 'tail', dir: 'older', limit: 5 })
      const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20
      // measured: about 0.04 ms a page; a statement that sorts every row of the span takes about 12 ms
      expect(ms).toBeLessThan(2)
      expect(db.readMessagesPage({ conversationId: c }, { anchor: 'tail', dir: 'older', limit: 5 }).map((m) => m.idx)).toEqual([49_995, 49_996, 49_997, 49_998, 49_999])
    })
  })

  // -------------------------------------------------------------------------
  describe('the title', () => {
    it('is never empty: the first prompt of any length names a short conversation', () => {
      seed({ sessionId: 's1', at: 1, files: [1], label: '', cwd: '/work/zeta', rows: [[10, 'user', 'message', 'Hello'], [20, 'assistant', 'message', 'Hi there']] })
      buildAll()
      expect(db.conversations({ by: 'machines', key: '', limit: 5 })[0].title).toBe('Hello')
    })

    it('a prompt of six words wins over an earlier short one', () => {
      seed({ sessionId: 's1', at: 1, files: [1], rows: [[10, 'user', 'message', 'Hello'], [20, 'assistant', 'message', 'Hi'], [30, 'user', 'message', 'now please add a login form to it'], [40, 'assistant', 'message', 'ok']] })
      buildAll()
      expect(db.conversations({ by: 'machines', key: '', limit: 5 })[0].title).toBe('now please add a login form to it')
    })
  })
})
