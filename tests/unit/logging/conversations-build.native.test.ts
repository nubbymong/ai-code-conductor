/**
 * Native test for the conversation model of the logs index (lane LOGS40, PR 1):
 * the one-time build that turns what older builds stored (runs, their files and
 * their rows) into conversations, spans and counts, and the marker LOG1's
 * clean-up reads. Must run under Electron-as-Node (npm run test:unit:native)
 * because better-sqlite3 is built for Electron's ABI.
 *
 * Every row, folder, id and account here is made up. A fresh tmp dir per test;
 * nothing outside it is touched.
 *
 * The file the build reads is made as an older build made it: runs, bound files
 * and rows, with no span, no conversation and no kind but 'message' for a user
 * row. The seed:
 *   file A (project alpha): run 1 (rows, a tool call, a not-indexed divider
 *     inside it), run 2 of the same session carries on (no copies), run 3 of
 *     another session replays all of it from the start (copies, same times) and
 *     adds two rows;
 *   file B (alpha): the file after a compaction, whose first rows repeat three
 *     of A's (two prompts and a reply), then two rows of its own;
 *   file C (project beta): repeats three of A's rows at the same times (the
 *     control for the project guard: another project, not joined);
 *   file E (project alpha): repeats only TWO of A's rows (the control for the
 *     threshold: too few, not joined);
 *   run 6 rotates from A to file D (a divider, content ''), run 7 goes A, D, A
 *     (a third part with no file of its own, which belongs to A and is counted);
 *   a run of a second provider (a rollout-named file) whose first prompt is
 *     short, and one conversation of its own.
 */
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import type { TranscriptsDb, NewMessage } from '../../../src/main/logging/transcripts-db'

type Raw = InstanceType<typeof Database>

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const FILE = {
  A: `/home/dev/.claude/projects/alpha/${ID(1)}.jsonl`,
  B: `/home/dev/.claude/projects/alpha/${ID(2)}.jsonl`,
  C: `/home/dev/.claude/projects/beta/${ID(3)}.jsonl`,
  D: `/home/dev/.claude/projects/alpha/${ID(4)}.jsonl`,
  E: `/home/dev/.claude/projects/alpha/${ID(6)}.jsonl`,
  G: `/home/dev/sessions/2026/12/01/rollout-2026-12-01T10-00-00-${ID(5)}.jsonl`,
}
const keyOf = (p: string): string => p.split('/').pop()!.replace(/\.jsonl$/, '').replace(/^rollout-.*T[0-9-]+-/, '').toLowerCase()

const T = 1_000_000 // times are T + n
const PROMPT0 = 'Please add a login form to the settings page now'
const REPLY0 = 'Sure, I will add it'

/** One made-up row. */
const row = (idx: number, ts: number, role: string, kind: string, content: string, over: Partial<NewMessage> = {}): NewMessage => ({ idx, ts: T + ts, role, kind, content, ...over })
/** Rows from a list of [ts, role, kind, content]; idx from `from`. */
const rows = (list: Array<[number, string, string, string]>, from = 0): NewMessage[] => list.map(([ts, role, kind, content], i) => row(from + i, ts, role, kind, content))

// file A, run 1: two prompts, three replies, a tool call, a not-indexed divider inside it
const A_RUN1: Array<[number, string, string, string]> = [
  [10, 'user', 'message', PROMPT0],
  [20, 'assistant', 'message', REPLY0],
  [21, 'assistant', 'tool_call', ''],
  [30, 'assistant', 'message', 'Done'],
  [35, 'system', 'clear', 'Not indexed while logging was off'],
  [40, 'user', 'message', 'ok thanks'],
  [50, 'assistant', 'message', 'welcome'],
]
// run 2 carries on: a prompt, a reply, a tool call, then one row of each other kind of user row and a pasted block
const A_RUN2: Array<[number, string, string, string]> = [
  [2010, 'user', 'message', 'now add tests for it please thanks'],
  [2020, 'assistant', 'message', 'added the tests'],
  [2021, 'assistant', 'tool_call', ''],
  [2030, 'user', 'message', '<command-name>/clear</command-name>'],
  [2031, 'user', 'message', '<task-notification>build finished</task-notification>'],
  [2032, 'user', 'message', '[Request interrupted by user]'],
  [2033, 'user', 'message', 'This session is being continued from a previous conversation'],
  [2034, 'user', 'message', '<system-reminder>hook feedback</system-reminder>'],
  [2035, 'user', 'message', 'Here is the error log from the test run:\n```\nfailed\n```'],
]
const A_RUN3_NEW: Array<[number, string, string, string]> = [
  [3010, 'user', 'message', 'continue with the docs for the form component'],
  [3020, 'assistant', 'message', 'docs written'],
]
const B_RUN4: Array<[number, string, string, string]> = [
  [10, 'user', 'message', PROMPT0],
  [20, 'assistant', 'message', REPLY0],
  [40, 'user', 'message', 'ok thanks'],
  [4010, 'user', 'message', 'summary of the session so far, now continue'],
  [4020, 'assistant', 'message', 'continuing'],
]
const C_RUN5: Array<[number, string, string, string]> = [
  [10, 'user', 'message', PROMPT0],
  [20, 'assistant', 'message', REPLY0],
  [40, 'user', 'message', 'ok thanks'],
  [5020, 'assistant', 'message', 'a different answer in another project'],
  [5030, 'user', 'message', 'and now the beta project needs its own thing'],
  [5040, 'assistant', 'message', 'ok beta'],
]
// run 6: A rows, a divider (content ''), D rows
const RUN6: Array<[number, string, string, string]> = [
  [6010, 'user', 'message', 'one more thing about the form validation'],
  [6020, 'assistant', 'message', 'ok validation'],
  [6030, 'system', 'clear', ''],
  [6040, 'user', 'message', 'start a fresh topic about the database migration plan'],
  [6050, 'assistant', 'message', 'ok migration'],
]
// run 7: A, divider, D, divider, A (a return to the first file)
const RUN7: Array<[number, string, string, string]> = [
  [7010, 'user', 'message', 'back to the form once more please'],
  [7020, 'assistant', 'message', 'ok form'],
  [7025, 'system', 'clear', ''],
  [7030, 'user', 'message', 'also the migration needs a rollback step'],
  [7040, 'assistant', 'message', 'ok rollback'],
  [7045, 'system', 'clear', ''],
  [7050, 'user', 'message', 'final check of the form now please'],
  [7060, 'assistant', 'message', 'all good'],
]
const E_RUN9: Array<[number, string, string, string]> = [
  [10, 'user', 'message', PROMPT0],
  [20, 'assistant', 'message', REPLY0],
  [9010, 'user', 'message', 'a separate topic about the caching layer please'],
  [9020, 'assistant', 'message', 'ok caching'],
]
const G_RUN8: Array<[number, string, string, string]> = [
  [8010, 'user', 'message', 'hi there'],
  [8020, 'assistant', 'message', 'hello'],
  [8030, 'user', 'message', 'please summarise the open questions in the notes'],
  [8040, 'assistant', 'message', 'two questions remain'],
]

/** What the injected classifier says of a stored user row, by its text alone (the harnesses own the real ones). */
const classify = (_provider: string, text: string): string => {
  if (text.startsWith('<command-name>')) return 'command'
  if (text.startsWith('<task-notification>')) return 'background'
  if (text.startsWith('[Request interrupted')) return 'interrupt'
  if (text.startsWith('This session is being continued')) return 'compaction'
  if (text.startsWith('<system-reminder>')) return 'context'
  return 'message'
}

describe('the conversation build (LOGS40)', () => {
  let dir: string
  let dbPath: string
  let db: TranscriptsDb
  const runIds: Record<string, number> = {}
  const deps = { classify: vi.fn(classify), fileKey: keyOf }

  const inspect = <T>(fn: (raw: Raw) => T): T => {
    const raw = new Database(dbPath)
    try {
      return fn(raw)
    } finally {
      raw.close()
    }
  }
  const all = <T>(sql: string, ...args: unknown[]): T[] => inspect((raw) => raw.prepare(sql).all(...args) as T[])
  const one = <T>(sql: string, ...args: unknown[]): T => inspect((raw) => raw.prepare(sql).get(...args) as T)
  const meta = (key: string): string | undefined => one<{ value: string } | undefined>(`SELECT value FROM meta WHERE key = ?`, key)?.value
  const convOf = (path: string): number => one<{ convId: number }>(`SELECT convId FROM conversation_files WHERE fileKey = ?`, keyOf(path)).convId

  /** One run, as an older build stored it: the run, its files in order, its rows. */
  function seedRun(name: string, o: { sessionId: string; startedAt: number; cwd: string; provider?: string; account?: string; files: string[]; rows: NewMessage[] }): void {
    const runId = db.insertRun({
      sessionId: o.sessionId, configLabel: `CFG_${name}`, projectCwd: o.cwd, accountEmail: o.account ?? 'dev@example.test',
      provider: o.provider ?? 'claude', startedAt: T + o.startedAt,
    })
    for (const f of o.files) db.bindTranscript(runId, f, { confidence: 'exact', parserVersion: 2 })
    db.appendMessages(runId, o.rows)
    db.closeRun(o.sessionId, T + o.startedAt + 900, 'exited')
    runIds[name] = runId
  }

  /** Run the build to its end, a few runs a step. */
  function buildAll(d = db): { steps: number; last: ReturnType<TranscriptsDb['buildStep']> } {
    let last = d.buildStep(2, deps)
    let steps = 1
    while (last.state !== 'done') {
      expect(steps).toBeLessThan(60)
      last = d.buildStep(2, deps)
      steps++
    }
    return { steps, last }
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'conversations-build-'))
    dbPath = join(dir, 'transcripts.db')
    db = openTranscriptsDb(dbPath)
    deps.classify.mockClear()
    const alpha = '/work/alpha'
    seedRun('r1', { sessionId: 's1', startedAt: 100, cwd: alpha, files: [FILE.A], rows: rows(A_RUN1) })
    seedRun('r2', { sessionId: 's1', startedAt: 2000, cwd: alpha, files: [FILE.A], rows: rows(A_RUN2) })
    // run 3: another session opens file A again and it is read from its start: every row of runs 1 and 2, then two of its own
    seedRun('r3', { sessionId: 's2', startedAt: 3000, cwd: alpha, files: [FILE.A], rows: rows([...A_RUN1, ...A_RUN2, ...A_RUN3_NEW]) })
    seedRun('r4', { sessionId: 's3', startedAt: 4000, cwd: alpha, files: [FILE.B], rows: rows(B_RUN4) })
    seedRun('r5', { sessionId: 's5', startedAt: 5000, cwd: '/work/beta', files: [FILE.C], rows: rows(C_RUN5) })
    seedRun('r6', { sessionId: 's6', startedAt: 6000, cwd: alpha, files: [FILE.A, FILE.D], rows: rows(RUN6) })
    seedRun('r7', { sessionId: 's7', startedAt: 7000, cwd: alpha, files: [FILE.A, FILE.D], rows: rows(RUN7) })
    seedRun('r8', { sessionId: 's8', startedAt: 8000, cwd: '/work/gamma', provider: 'other', account: 'other@example.test', files: [FILE.G], rows: rows(G_RUN8) })
    seedRun('r9', { sessionId: 's9', startedAt: 9000, cwd: alpha, files: [FILE.E], rows: rows(E_RUN9) })
  })

  afterEach(() => {
    try { db.close() } catch { /* closed by the test */ }
    rmSync(dir, { recursive: true, force: true })
  })

  it('starts pending on a file with no conversation record', () => {
    expect(meta('conversations')).toBeUndefined()
    expect(db.buildStep(1, deps).state).toBe('pending')
  })

  describe('a step sized by time', () => {
    /** A clock that moves 10 ms each time it is read; a step reads it at its start and after each run. */
    const ticking = (): (() => number) => { let t = 0; return () => (t += 10) }

    it('takes runs until its time is used (the run it is in is finished), and at most as many as it is given', () => {
      const now = ticking()
      // start 10; after run 1: 10 ms used, run 2: 20, run 3: 30 (over 25): three runs
      expect(db.buildStep(64, deps, { budgetMs: 25, now })).toMatchObject({ state: 'pending', runs: 3 })
      // the cap on runs still holds: two runs although time is left
      expect(db.buildStep(2, deps, { budgetMs: 1000, now })).toMatchObject({ state: 'pending', runs: 2 })
    })

    it('always builds one run, so a step with no time still moves on', () => {
      const now = ticking()
      expect(db.buildStep(64, deps, { budgetMs: 0, now })).toMatchObject({ state: 'pending', runs: 1 })
      expect(db.buildStep(64, deps, { budgetMs: 0, now })).toMatchObject({ state: 'pending', runs: 1 })
    })

    it('goes on from where the last step stopped and ends in the same conversations as steps of a count', () => {
      const now = ticking()
      const states: string[] = []
      let last = db.buildStep(64, deps, { budgetMs: 25, now })
      states.push(last.state)
      for (let i = 0; i < 20 && last.state !== 'done'; i++) { last = db.buildStep(64, deps, { budgetMs: 25, now }); states.push(last.state) }
      // nine runs, three a step; the third step has read them all and fewer than its cap: the index, then done
      expect(states).toEqual(['pending', 'pending', 'index', 'done'])
      expect(last.totals).toMatchObject({ conversations: 5, runs: 9 })
      expect(convOf(FILE.B)).toBe(convOf(FILE.A))
      expect(one<{ c: number }>(`SELECT COUNT(*) AS c FROM conversation_spans`).c).toBeGreaterThan(8)
    })
  })

  it('makes one conversation for A with B joined, and one each for C, D, E and the second provider', () => {
    buildAll()
    expect(one<{ c: number }>(`SELECT COUNT(*) AS c FROM conversations`).c).toBe(5)
    expect(convOf(FILE.B)).toBe(convOf(FILE.A))
    const ids = new Set([convOf(FILE.A), convOf(FILE.C), convOf(FILE.D), convOf(FILE.E), convOf(FILE.G)])
    expect(ids.size).toBe(5)
    // the controls: C repeats three of A's rows in another project: the project guard; E repeats two in the same project: the threshold
    expect(convOf(FILE.C)).not.toBe(convOf(FILE.A))
    expect(convOf(FILE.E)).not.toBe(convOf(FILE.A))
    expect(one<{ provider: string; projectCwd: string }>(`SELECT provider, projectCwd FROM conversations WHERE convId = ?`, convOf(FILE.G))).toEqual({ provider: 'other', projectCwd: '/work/gamma' })
  })

  it('shows each row of A once, in time order, with the replay in a span that is not shown', () => {
    buildAll()
    const a = convOf(FILE.A)
    const shown = all<{ runId: number; idx: number; ts: number; role: string; kind: string; content: string }>(
      `SELECT m.runId, m.idx, m.ts, m.role, m.kind, m.content FROM conversation_spans s
       JOIN messages m ON m.runId = s.runId AND m.idx BETWEEN s.fromIdx AND COALESCE(s.toIdx, 1000000000)
       WHERE s.convId = ? AND s.shown = 1 ORDER BY s.startTs, s.runId, m.idx`, a)
    const prompts = shown.filter((m) => m.role === 'user' && m.kind === 'message').map((m) => m.content)
    // each prompt once: run 1, run 2 (and the pasted block), run 3's own, B's own, run 6, run 7 (twice for A's two parts)
    expect(prompts).toEqual([
      PROMPT0, 'ok thanks',
      'now add tests for it please thanks', 'Here is the error log from the test run:\n```\nfailed\n```',
      'continue with the docs for the form component',
      'summary of the session so far, now continue',
      'one more thing about the form validation',
      'back to the form once more please', 'final check of the form now please',
    ])
    for (let i = 1; i < shown.length; i++) expect(shown[i].ts).toBeGreaterThanOrEqual(shown[i - 1].ts)
    // run 3's replay (its first 16 rows) is a span that is not shown; its two rows of its own are shown
    const r3 = all<{ fromIdx: number; toIdx: number | null; shown: number; convId: number }>(`SELECT fromIdx, toIdx, shown, convId FROM conversation_spans WHERE runId = ? ORDER BY fromIdx`, runIds.r3)
    expect(r3).toEqual([
      { fromIdx: 0, toIdx: 15, shown: 0, convId: a },
      { fromIdx: 16, toIdx: 17, shown: 1, convId: a },
    ])
    // B's three repeated rows are not shown either, its own two are
    const r4 = all<{ fromIdx: number; toIdx: number | null; shown: number; convId: number }>(`SELECT fromIdx, toIdx, shown, convId FROM conversation_spans WHERE runId = ? ORDER BY fromIdx`, runIds.r4)
    expect(r4).toEqual([
      { fromIdx: 0, toIdx: 2, shown: 0, convId: a },
      { fromIdx: 3, toIdx: 4, shown: 1, convId: a },
    ])
    // a continuation in the same session makes no copies
    expect(all<{ shown: number }>(`SELECT shown FROM conversation_spans WHERE runId = ?`, runIds.r2)).toEqual([{ shown: 1 }])
  })

  it('ends A\'s span at the divider when a run rotates, and counts a return to the first file', () => {
    const { last } = buildAll()
    const a = convOf(FILE.A)
    const d = convOf(FILE.D)
    // run 6: the divider (idx 2) is the last row of A's span; D's span starts after it
    expect(all(`SELECT fromIdx, toIdx, shown, convId FROM conversation_spans WHERE runId = ? ORDER BY fromIdx`, runIds.r6)).toEqual([
      { fromIdx: 0, toIdx: 2, shown: 1, convId: a },
      { fromIdx: 3, toIdx: 4, shown: 1, convId: d },
    ])
    // run 7: A, D, A: its third part has no file of its own and goes to the first (ord 0), A; counted
    expect(all(`SELECT fromIdx, toIdx, shown, convId FROM conversation_spans WHERE runId = ? ORDER BY fromIdx`, runIds.r7)).toEqual([
      { fromIdx: 0, toIdx: 2, shown: 1, convId: a },
      { fromIdx: 3, toIdx: 5, shown: 1, convId: d },
      { fromIdx: 6, toIdx: 7, shown: 1, convId: a },
    ])
    expect(last.totals?.defaulted).toBe(1)
  })

  it('counts shown rows only, and names the first prompt of six words or more', () => {
    buildAll()
    const a = one<Record<string, unknown>>(`SELECT nPrompt, nReply, nTool, firstPrompt, firstTs, lastTs, lastRunId FROM conversations WHERE convId = ?`, convOf(FILE.A))
    // prompts: 9 (the list above); replies: run 1 three, run 2 one, run 3 one, B one, run 6 one, run 7 two; tools: run 1 one, run 2 one
    expect(a).toMatchObject({ nPrompt: 9, nReply: 9, nTool: 2, firstPrompt: PROMPT0, firstTs: T + 10, lastTs: T + 7060, lastRunId: runIds.r7 })
    const g = one<Record<string, unknown>>(`SELECT nPrompt, nReply, firstPrompt FROM conversations WHERE convId = ?`, convOf(FILE.G))
    // 'hi there' is two words: the first prompt that says something is the second
    expect(g).toEqual({ nPrompt: 2, nReply: 2, firstPrompt: 'please summarise the open questions in the notes' })
    // D has the rows of run 6 and run 7's middle part
    expect(one<Record<string, unknown>>(`SELECT nPrompt, nReply FROM conversations WHERE convId = ?`, convOf(FILE.D))).toEqual({ nPrompt: 2, nReply: 2 })
  })

  it('stores the kind of each user row, and a pasted block stays a message', () => {
    buildAll()
    const kinds = all<{ idx: number; kind: string }>(`SELECT idx, kind FROM messages WHERE runId = ? AND role = 'user' ORDER BY idx`, runIds.r2).map((m) => m.kind)
    expect(kinds).toEqual(['message', 'command', 'background', 'interrupt', 'compaction', 'context', 'message'])
    // the replay of the same rows in run 3 is read the same way
    expect(all<{ kind: string }>(`SELECT kind FROM messages WHERE runId = ? AND idx IN (10, 11, 12, 13, 14) ORDER BY idx`, runIds.r3).map((m) => m.kind)).toEqual(['command', 'background', 'interrupt', 'compaction', 'context'])
  })

  it('writes no FTS row when it reclassifies (the trigger follows content only)', () => {
    expect(inspect((raw) => (raw.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'messages_au'`).get() as { sql: string }).sql)).toMatch(/AFTER UPDATE OF content ON messages/)
    // A row the build reclassifies (a /clear command typed as a prompt), with a word of its own that
    // the index holds. The index entry is taken out first: if the build wrote an FTS row when it
    // changed the row's kind, the word would be found again afterwards.
    const word = 'zzcommandword'
    const id = inspect((raw) => {
      const r = raw.prepare(`SELECT id, content FROM messages WHERE content LIKE '<command-name>/clear%' LIMIT 1`).get() as { id: number; content: string }
      raw.prepare(`UPDATE messages SET content = ? WHERE id = ?`).run(`<command-name>/clear</command-name> ${word}`, r.id)
      raw.prepare(`INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', ?, ?)`).run(r.id, `<command-name>/clear</command-name> ${word}`)
      return r.id
    })
    const found = (): number => one<{ c: number }>(`SELECT COUNT(*) AS c FROM messages_fts WHERE messages_fts MATCH '"${word}"'`).c
    const loginBefore = one<{ c: number }>(`SELECT COUNT(*) AS c FROM messages_fts WHERE messages_fts MATCH '"login"'`).c
    expect(found()).toBe(0)
    buildAll()
    expect(one<{ kind: string }>(`SELECT kind FROM messages WHERE id = ?`, id).kind).toBe('command') // it was reclassified
    expect(found()).toBe(0) // and no FTS row was written for it
    expect(one<{ c: number }>(`SELECT COUNT(*) AS c FROM messages_fts WHERE messages_fts MATCH '"login"'`).c).toBe(loginBefore)
    expect(loginBefore).toBeGreaterThan(0)
  })

  it('builds the prompt index, marks done once, and a second open runs no step', () => {
    const { last } = buildAll()
    expect(last).toMatchObject({ state: 'done', totals: { conversations: 5, runs: 9, defaulted: 1 } })
    expect(inspect((raw) => (raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_messages_prompt'`).get() as { name: string } | undefined)?.name)).toBe('idx_messages_prompt')
    expect(meta('conversations')).toBe('done')
    const spans = one<{ c: number }>(`SELECT COUNT(*) AS c FROM conversation_spans`).c
    db.close()
    const again = openTranscriptsDb(dbPath)
    try {
      deps.classify.mockClear()
      expect(again.buildStep(5, deps)).toMatchObject({ state: 'done', runs: 0 })
      expect(deps.classify).not.toHaveBeenCalled()
      expect(one<{ c: number }>(`SELECT COUNT(*) AS c FROM conversation_spans`).c).toBe(spans)
    } finally {
      again.close()
    }
  })

  it('skips a run whose spans exist, so a step repeated after a crash changes nothing', () => {
    // five runs are built (a step that is not the last), then the cursor is lost (a crash after
    // the rows, before the cursor was saved): the same runs are offered again, and are skipped
    expect(db.buildStep(5, deps).state).toBe('pending')
    const early = `SELECT * FROM conversation_spans WHERE runId <= ${runIds.r5} ORDER BY runId, fromIdx`
    const before = all(early)
    expect(before.length).toBeGreaterThan(0)
    inspect((raw) => raw.prepare(`DELETE FROM meta WHERE key = 'conversationsCursor'`).run())
    buildAll()
    expect(all(early)).toEqual(before)
    // and the conversations come out as a clean build's: A's counts are not doubled
    expect(one<{ nPrompt: number }>(`SELECT nPrompt FROM conversations WHERE convId = ?`, convOf(FILE.A)).nPrompt).toBe(9)
  })
})

describe('LOG1\'s first-open marker (LOGS40)', () => {
  let dir: string
  let dbPath: string
  const meta = (key: string): string | undefined => {
    const raw = new Database(dbPath)
    try {
      return (raw.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined)?.value
    } finally {
      raw.close()
    }
  }
  const raw = <T>(fn: (r: Raw) => T): T => {
    const r = new Database(dbPath)
    try {
      return fn(r)
    } finally {
      r.close()
    }
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'conversations-marker-'))
    dbPath = join(dir, 'transcripts.db')
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('marks a file with rows and no clean-up marker pending, once', () => {
    const db = openTranscriptsDb(dbPath)
    const runId = db.insertRun({ sessionId: 's', configLabel: 'X', provider: 'claude', startedAt: 1 })
    db.appendMessages(runId, [row(0, 1, 'user', 'message', 'hello there')])
    db.close()
    raw((r) => r.prepare(`DELETE FROM meta WHERE key IN ('cleanup', 'cleanupCursor')`).run())
    const reopened = openTranscriptsDb(dbPath)
    reopened.close()
    expect(meta('cleanup')).toBe('pending')
    expect(meta('cleanupCursor')).toBe('2')
    // a second open does not mark it again
    raw((r) => r.prepare(`UPDATE meta SET value = '1' WHERE key = 'cleanupCursor'`).run())
    openTranscriptsDb(dbPath).close()
    expect(meta('cleanupCursor')).toBe('1')
  })

  it('narrows the FTS trigger an earlier build made on any column to the text', () => {
    openTranscriptsDb(dbPath).close()
    raw((r) => {
      r.exec(`DROP TRIGGER messages_au;
              CREATE TRIGGER messages_au AFTER UPDATE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.id, old.content);
                INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
              END;`)
    })
    openTranscriptsDb(dbPath).close()
    expect(raw((r) => (r.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'messages_au'`).get() as { sql: string }).sql)).toMatch(/AFTER UPDATE OF content ON messages/)
  })

  it('leaves a done file done after the rail table is dropped, and drops the table and its trigger', () => {
    openTranscriptsDb(dbPath).close()
    raw((r) => {
      r.prepare(`INSERT OR REPLACE INTO meta(key, value) VALUES ('cleanup', 'done')`).run()
      // what beta.39 left: the rail table and its trigger
      r.exec(`CREATE TABLE IF NOT EXISTS rail_buckets (runId INTEGER, bucket INTEGER, PRIMARY KEY (runId, bucket)) WITHOUT ROWID;
              CREATE TRIGGER IF NOT EXISTS messages_rail AFTER INSERT ON messages BEGIN SELECT 1; END;`)
    })
    openTranscriptsDb(dbPath).close()
    expect(meta('cleanup')).toBe('done')
    expect(raw((r) => r.prepare(`SELECT name FROM sqlite_master WHERE name IN ('rail_buckets', 'messages_rail')`).all())).toEqual([])
    // and a reopen after that does not start the clean-up again
    openTranscriptsDb(dbPath).close()
    expect(meta('cleanup')).toBe('done')
  })
})
