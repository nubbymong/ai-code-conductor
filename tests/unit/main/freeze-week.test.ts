// 2.1.3-beta.40 (FRZ40 PR 4): the week's freezes, grouped by cause.
//
// The records had the freezes and nothing said which one kept coming back: in
// four days settings.json from one timer froze the app 13 times for 178 s, and
// it took a person reading the file to see it. main's freeze-week.ts groups
// seven days of freezes.jsonl by cause (what was in flight and where it was
// called from; the CPU's word when nothing was in flight), says which causes
// repeat (3 times or 60 s in the week) and which are new (the week before had
// none), and finds a background process that used over 5 % of a core for six
// hours in a row from freeze-counts.jsonl. Labels are base names with ids
// masked: never a folder, an account, a machine or a session.
//
// The fixture is made up, with the shapes of one real list: 27 freezes in 8
// causes.
import { describe, it, expect, beforeEach } from 'vitest'
import * as W from '../../../src/main/freeze-week'
import type { FreezeRecord } from '../../../src/main/freeze-record'

const H = 3_600_000
const DAY = 24 * H
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0)

let seq = 0
function rec(o: Partial<FreezeRecord> & { agoMs?: number }): FreezeRecord {
  const { agoMs, ...rest } = o
  const atMs = NOW - (agoMs ?? DAY) - seq++ * 1_000
  return {
    v: 1, at: new Date(atMs).toISOString(), atMs, kind: 'main', ms: 3_000, what: 'x',
    window: { unresponsive: false, unresponsiveMs: 0, longTasks: null }, poolwatch: null, app: '2.1.3-beta.40',
    ...rest,
  }
}
const fsOp = (call: string, file: string, ms: number, frames: string[] | undefined, agoMs?: number): FreezeRecord =>
  rec({ ms, agoMs, inFlight: [{ label: `fs.${call} of ${file}`, ms, overlapMs: ms }], stack: frames ? { frames } : { error: 'not taken' } })
const N = (n: number, f: (i: number) => FreezeRecord): FreezeRecord[] => Array.from({ length: n }, (_, i) => f(i))

/** 27 freezes in 8 causes: the shapes of the list the scope gave. */
function fixture(): FreezeRecord[] {
  const timer = ['readFileSync (fs:400)', 'readSettings (index.js:90)', 'tick (index.js:12)']
  return [
    // settings.json from the watchdog's timer: 13 x, 178 s
    ...N(13, (i) => fsOp('readFileSync', 'settings.json', i === 12 ? 10_000 : 14_000, timer, (1 + (i % 6)) * DAY - 5 * H)),
    // settings.json, no stack: 2 x, 56 s
    ...N(2, (i) => fsOp('readFileSync', 'settings.json', 28_000, undefined, (2 + i) * DAY)),
    // the rollout reader: 4 x, 50 s, a file named by date and id
    ...N(4, (i) => fsOp('readFileSync', `rollout-2026-12-1${i}T10-20-30-0198aa11-2222-3333-4444-55556666777${i}.jsonl`, i === 3 ? 12_500 : 12_500, ['readFileSync (fs:400)', 'readRollout (index.js:7)'], (1 + i) * DAY + 2 * H)),
    rec({ ms: 37_300, agoMs: 3 * DAY + H, inFlight: [{ label: 'start of git.exe', ms: 37_300, overlapMs: 37_300 }], stack: { frames: ['spawn (node:child_process:1)', 'runGit (index.js:55)'] } }),
    rec({ ms: 22_900, agoMs: 4 * DAY + H, inFlight: [{ label: 'icacls.exe on one folder', ms: 22_900, overlapMs: 22_900 }], stack: { frames: ['spawnSync (node:child_process:2)', 'hardenDir (index.js:60)'] } }),
    fsOp('readFileSync', 'settings.json', 22_100, ['readFileSync (fs:400)', 'machinesState (index.js:70)'], 5 * DAY + H),
    // nothing in flight: 4 x, 19 s
    ...N(4, (i) => rec({ ms: i === 0 ? 4_000 : 5_000, agoMs: (1 + i) * DAY + 7 * H, what: 'tick (no tracked app operation in flight)' })),
    rec({ ms: 5_900, agoMs: 6 * DAY, inFlight: [{ label: 'start of session-helper.exe', ms: 5_900, overlapMs: 5_900 }], stack: { frames: ['spawn (node:child_process:1)', 'startHelper (index.js:80)'] } }),
  ]
}
const light = (rs: FreezeRecord[]) => rs.map(W.lightOf)

beforeEach(() => { seq = 0; W._resetFreezeWeekForTest() })

describe('the cause of a freeze', () => {
  it('names what was in flight and where it was called from; no stack says so; nothing in flight reads as the short form does', () => {
    expect(W.causeOf(fsOp('readFileSync', 'settings.json', 9_000, ['readFileSync (fs:400)', 'tick (index.js:12)']))).toBe('readFileSync of settings.json from tick')
    expect(W.causeOf(fsOp('readFileSync', 'settings.json', 9_000, undefined))).toBe('readFileSync of settings.json, no stack')
    // Only the app's own frames name the origin (not Node's, not a line number), and by the outermost:
    // the entry the work came in by, not the helper every caller shares.
    expect(W.causeOf(fsOp('statSync', 'a.db', 9_000, ['statSync (node:internal/fs/utils:9)', 'statSync (fs:3)', 'checkDb (main.js:200)', 'run (main.js:5)', 'listOnTimeout (node:internal/timers:5)']))).toBe('statSync of a.db from run')
    // An anonymous entry is read by its script's name.
    expect(W.causeOf(fsOp('statSync', 'a.db', 9_000, ['statSync (fs:3)', 'checkDb (main.js:200)', '(anonymous) (main.js:5)']))).toBe('statSync of a.db from checkDb')
    expect(W.causeOf(fsOp('statSync', 'a.db', 9_000, ['statSync (fs:3)', '(anonymous) (main.js:5)']))).toBe('statSync of a.db from main.js')
    expect(W.causeOf(rec({}))).toBe('Not tracked')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 3_500 } }))).toBe('App')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 100, lateMs: 1_500, pcPct: 40 } }))).toBe('PC busy')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 100, lateMs: 5, pcPct: 10 } }))).toBe('Not tracked')
    expect(W.causeOf(rec({ kind: 'window', what: 'the window (its page did not answer)' }))).toBe('Window')
  })

  it('a slowest call alone names it, without its length', () => {
    expect(W.causeOf(rec({ slowest: { label: 'ipc pty:resize', ms: 40, overlapMs: 40 } }))).toBe('ipc pty:resize, no stack')
  })

  it('ids are masked and no folder, profile or account name is kept', () => {
    const labels = [
      'fs.readdirSync of profile-mt4okz66-147e4a',
      'fs.readFileSync of C:\\Users\\Someone Real\\AppData\\Roaming\\app\\accounts.json',
      'fs.statSync of /home/someone/.config/some.person@example.com.json',
      'fs.readFileSync of 0198aa11-2222-3333-4444-555566667777.json',
      'fs.readFileSync of session-0198aa11bb.jsonl',
      'ipc session:save:4f9a2c1d7e',
      'make of 12 blanks',
      'fs.readdirSync of AcmeCorp',
    ]
    const out = labels.map((l) => W.causeOf(rec({ inFlight: [{ label: l, ms: 5_000, overlapMs: 5_000 }], stack: { frames: ['f (index.js:1)'] } })))
    expect(out).toEqual([
      'readdirSync of a folder from f',
      'readFileSync of accounts.json from f',
      'statSync of a file from f',
      'readFileSync of #.json from f',
      'readFileSync of session-#.jsonl from f',
      'ipc session:save:# from f',
      'make of # blanks from f',
      'readdirSync of a folder from f',
    ])
    const text = out.join('|')
    for (const bad of ['profile', 'Someone', 'someone', 'example', 'Acme', '0198', '4f9a', '\\', '/home']) expect(text).not.toContain(bad)
    // The origin is a name in the app's own code, masked the same way.
    expect(W.causeOf(rec({ inFlight: [{ label: 'start of git.exe', ms: 1, overlapMs: 1 }], stack: { frames: ['run4f9a2c1d7e (index.js:1)'] } }))).toBe('start of git.exe from run#')
  })
})

describe('the week', () => {
  it('27 freezes group into the 8 causes, with their times and lengths, longest first', () => {
    const recs = fixture()
    expect(recs).toHaveLength(27)
    const w = W.weekOf(light(recs), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.ms])).toEqual([
      ['readFileSync of settings.json from tick', 13, 178_000],
      ['readFileSync of settings.json, no stack', 2, 56_000],
      ['readFileSync of rollout-#.jsonl from readRollout', 4, 50_000],
      ['start of git.exe from runGit', 1, 37_300],
      ['icacls.exe on one folder from hardenDir', 1, 22_900],
      ['readFileSync of settings.json from machinesState', 1, 22_100],
      ['Not tracked', 4, 19_000],
      ['start of session-helper.exe from startHelper', 1, 5_900],
    ])
  })

  it('a cause is raised at 3 times or 60 s in the week: not at 2 times, not at 59.9 s', () => {
    const w = W.weekOf(light(fixture()), [], NOW)
    expect(w.raise).toEqual(['readFileSync of settings.json from tick', 'readFileSync of rollout-#.jsonl from readRollout', 'Not tracked'])
    const at = (rs: FreezeRecord[]) => W.weekOf(light(rs), [], NOW).raise
    expect(at(N(2, () => fsOp('readFileSync', 'a.json', 10_000, undefined)))).toEqual([])
    expect(at(N(3, () => fsOp('readFileSync', 'a.json', 2_000, undefined)))).toEqual(['readFileSync of a.json, no stack'])
    expect(at([fsOp('readFileSync', 'a.json', 59_900, undefined)])).toEqual([])
    expect(at([fsOp('readFileSync', 'a.json', 60_000, undefined)])).toEqual(['readFileSync of a.json, no stack'])
    // Two freezes of 30 s each reach the 60 s with only two times.
    expect(at(N(2, () => fsOp('readFileSync', 'a.json', 30_000, undefined)))).toEqual(['readFileSync of a.json, no stack'])
  })

  it("'Not tracked' and 'App' count as causes; 'PC busy' and a window freeze never raise", () => {
    const at = (rs: FreezeRecord[]) => W.weekOf(light(rs), [], NOW)
    expect(at(N(3, () => rec({ ms: 2_500 })) ).raise).toEqual(['Not tracked'])
    expect(at(N(3, () => rec({ ms: 2_500, cpu: { mainMs: 2_400 } }))).raise).toEqual(['App'])
    const busy = at(N(20, () => rec({ ms: 9_000, cpu: { mainMs: 50, lateMs: 2_000, pcPct: 95 } })))
    expect(busy.rows.map((r) => [r.cause, r.times])).toEqual([['PC busy', 20]])
    expect(busy.raise).toEqual([])
    const win = at(N(20, () => rec({ kind: 'window', ms: 9_000 })))
    expect(win.rows.map((r) => [r.cause, r.times])).toEqual([['Window', 20]])
    expect(win.raise).toEqual([])
  })

  it('only a freeze in the 7 days counts; a cause is new when the week before had none', () => {
    const recent = [fsOp('readFileSync', 'a.json', 5_000, undefined, DAY), rec({ ms: 3_000, agoMs: 2 * DAY })]
    const before = [rec({ ms: 3_000, agoMs: 9 * DAY }), rec({ ms: 3_000, agoMs: 20 * DAY })]
    const w = W.weekOf(light([...recent, ...before]), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.isNew === true])).toEqual([
      ['readFileSync of a.json, no stack', 1, true],
      ['Not tracked', 1, false],
    ])
    // A freeze 8 days ago is the week before's; one 15 days ago is neither.
    expect(W.weekOf(light(before), [], NOW).rows).toEqual([])
  })

  it('with nothing from the week before, nothing is new (there is no baseline to be new against)', () => {
    const w = W.weekOf(light(fixture()), [], NOW)
    expect(w.rows.some((r) => r.isNew)).toBe(false)
    const withBase = W.weekOf(light([...fixture(), rec({ ms: 3_000, agoMs: 10 * DAY })]), [], NOW)
    // The record of the week before is a 'Not tracked': that cause is not new, the other 7 are.
    expect(withBase.rows.filter((r) => r.isNew).map((r) => r.cause)).not.toContain('Not tracked')
    expect(withBase.rows.filter((r) => r.isNew)).toHaveLength(7)
  })

  it('at most 8 rows: a raised cause is never cut for a longer one that is not', () => {
    const many = N(12, (i) => fsOp('readFileSync', `f${String.fromCharCode(97 + i)}.json`, 5_000 + i * 1_000, undefined))
    // A short cause seen three times is raised.
    const small = N(3, () => fsOp('readFileSync', 'tiny.json', 1_000, undefined))
    const w = W.weekOf(light([...many, ...small]), [], NOW)
    expect(w.rows).toHaveLength(8)
    expect(w.rows.some((r) => r.cause === 'readFileSync of tiny.json, no stack')).toBe(true)
    expect(w.raise).toEqual(['readFileSync of tiny.json, no stack'])
    // Longest first on show.
    const ms = w.rows.map((r) => r.ms)
    expect(ms).toEqual([...ms].sort((a, b) => b - a))
  })
})

describe('a background process over 5 % of a core for six hours', () => {
  /** `n` hourly lines ending `endAgo` ago: `cpu` seconds for one label each. */
  const hours = (n: number, rows: Array<[string, number, number]>, endAgo = H, skip: number[] = []): W.HourlyProcs[] =>
    Array.from({ length: n }, (_, k) => k).filter((k) => !skip.includes(k)).map((k) => {
      const atMs = NOW - endAgo - (n - 1 - k) * H
      return { atMs, fromMs: atMs - H, rows }
    })
  const raiseOf = (hs: W.HourlyProcs[]) => W.weekOf([], hs, NOW).raise

  it('six hours in a row raise; five do not; 4.7 % does not', () => {
    expect(raiseOf(hours(6, [['Utility tokenomics', 200, 150]]))).toEqual(['Utility tokenomics CPU'])
    expect(raiseOf(hours(5, [['Utility tokenomics', 200, 150]]))).toEqual([])
    expect(raiseOf(hours(8, [['Utility tokenomics', 170, 150]]))).toEqual([])
  })

  it('a missing hour breaks the run; two runs of five do not add up', () => {
    expect(raiseOf(hours(11, [['Utility tokenomics', 200, 150]], H, [5]))).toEqual([])
    expect(raiseOf(hours(12, [['Utility tokenomics', 200, 150]], H, [5]))).toEqual(['Utility tokenomics CPU'])
  })

  it('an hour the label is missing from, or cool in, breaks the run', () => {
    const hot = hours(3, [['Utility tokenomics', 200, 150]], 4 * H)
    const cool = hours(1, [['Utility tokenomics', 20, 150]], 3 * H)
    const after = hours(3, [['Utility tokenomics', 200, 150]], H)
    expect(raiseOf([...hot, ...cool, ...after])).toEqual([])
  })

  it('the table names it by label with the hours it was hot: Times in hours, Length their sum', () => {
    const w = W.weekOf([], hours(7, [['Utility tokenomics', 200, 150], ['Utility other', 10, 50]]), NOW)
    expect(w.rows).toEqual([{ cause: 'Utility tokenomics CPU', times: 7, ms: 7 * H }])
  })

  it('the window, the GPU and the main process never raise (they are listed, not raised)', () => {
    const rows: Array<[string, number, number]> = [['Browser', 900, 300], ['GPU', 900, 300], ['Tab', 900, 300]]
    const w = W.weekOf([], hours(12, rows), NOW)
    expect(w.raise).toEqual([])
    expect(w.rows.map((r) => r.cause).sort()).toEqual(['Browser CPU', 'GPU CPU', 'Tab CPU'])
  })

  it('a span that is not an hour is measured by its own length', () => {
    // 100 s in 30 minutes is 5.6 %: hot; six of them in a row are 3 hours, not 6.
    const half = Array.from({ length: 6 }, (_, k) => ({ atMs: NOW - H - (5 - k) * H / 2, fromMs: NOW - H - (6 - k) * H / 2, rows: [['Utility tokenomics', 100, 1]] as Array<[string, number, number]> }))
    expect(raiseOf(half)).toEqual([])
    expect(raiseOf([...half, ...hours(3, [['Utility tokenomics', 200, 1]], H + 3 * H)])).toEqual(['Utility tokenomics CPU'])
  })

  it('a line older than 7 days is not read', () => {
    expect(raiseOf(hours(6, [['Utility tokenomics', 200, 150]], 8 * DAY))).toEqual([])
  })
})

// ── Reading the files ────────────────────────────────────────────────────────

type Tail = { text: string; truncated: boolean } | null
function files(map: Record<string, string>) {
  const asked: Array<{ file: string; maxBytes: number }> = []
  const readTail = async (file: string, maxBytes: number): Promise<Tail> => {
    const name = file.split(/[\\/]/).pop() as string
    asked.push({ file: name, maxBytes })
    return name in map ? { text: map[name], truncated: false } : null
  }
  return { asked, readTail }
}
const lines = (rs: FreezeRecord[]) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n'
const hourLine = (atMs: number, rows: Array<[string, number, number]>) => JSON.stringify({ v: 1, at: new Date(atMs).toISOString(), hourMs: atMs - H, app: 'x', procs: { fromMs: atMs - H, rows } })

describe('reading seven days of the files, off the main thread', () => {
  it('reads the file and its rotations, the counts file and its rotations; groups what it finds', async () => {
    const recs = fixture()
    const f = files({
      'freezes.jsonl': lines(recs.slice(0, 10)),
      'freezes.jsonl.1': lines(recs.slice(10, 20)),
      'freezes.jsonl.2': lines(recs.slice(20)),
      'freeze-counts.jsonl': Array.from({ length: 7 }, (_, k) => hourLine(NOW - H - k * H, [['Utility tokenomics', 200, 150]])).reverse().join('\n') + '\n',
    })
    let changed = 0
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: f.readTail, changed: () => { changed++ } })
    const s = W.freezeWeekNow()!
    // The freezes longest first, then the process; the 9 are cut to 8 by dropping the shortest that is not raised.
    expect(s.week.map((r) => r.cause)).toEqual([
      'readFileSync of settings.json from tick',
      'readFileSync of settings.json, no stack',
      'readFileSync of rollout-#.jsonl from readRollout',
      'start of git.exe from runGit',
      'icacls.exe on one folder from hardenDir',
      'readFileSync of settings.json from machinesState',
      'Not tracked',
      'Utility tokenomics CPU',
    ])
    expect(s.raise).toEqual(['readFileSync of settings.json from tick', 'readFileSync of rollout-#.jsonl from readRollout', 'Not tracked', 'Utility tokenomics CPU'])
    expect(changed).toBe(1)
    const names = f.asked.map((a) => a.file)
    expect(names).toEqual(expect.arrayContaining(['freezes.jsonl', 'freezes.jsonl.1', 'freezes.jsonl.2', 'freezes.jsonl.3', 'freeze-counts.jsonl', 'freeze-counts.jsonl.1']))
  })

  it('is bounded: each read asks for a tail of at most 4 MB, the first line of a cut tail is dropped, a broken line is skipped', async () => {
    const cutOff = fsOp('readFileSync', 'cut.json', 5_000, undefined)
    const good = fsOp('readFileSync', 'a.json', 5_000, undefined)
    const text = lines([cutOff]) + `{"v":1,"atMs":${NOW - H},"ms":5000,"kind":"ma\n` + 'not json at all\n' + `{"v":2,"atMs":${NOW - H},"ms":1,"kind":"main","what":"x","at":"x","window":{}}\n` + lines([good])
    const f = files({ 'freezes.jsonl': text })
    const cut = async (file: string, maxBytes: number): Promise<Tail> => { const r = await f.readTail(file, maxBytes); return r ? { ...r, truncated: true } : r }
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: cut })
    // Cut: the first line starts inside a record, so it is dropped; the broken and the foreign-version lines are skipped.
    expect(W.freezeWeekNow()!.week.map((r) => [r.cause, r.times])).toEqual([['readFileSync of a.json, no stack', 1]])
    for (const a of f.asked) expect(a.maxBytes).toBeLessThanOrEqual(4 * 1024 * 1024)
    expect(f.asked.length).toBeGreaterThan(0)
    // Whole: the same file gives both.
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: f.readTail })
    expect(W.freezeWeekNow()!.week.map((r) => r.cause).sort()).toEqual(['readFileSync of a.json, no stack', 'readFileSync of cut.json, no stack'])
  })

  it('a line older than 14 days is not parsed (the prefilter reads its time alone)', async () => {
    const old = rec({ ms: 9_000, agoMs: 20 * DAY })
    const bad = JSON.stringify(old).replace('"v":1', '"v":1,"x":' + '9'.repeat(10)) // still valid JSON
    const f = files({ 'freezes.jsonl': bad + '\n' + lines([fsOp('readFileSync', 'a.json', 5_000, undefined)]) })
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: f.readTail })
    expect(W.freezeWeekNow()!.week).toHaveLength(1)
  })

  it('a stable build reads nothing and sends nothing', async () => {
    const f = files({ 'freezes.jsonl': lines(fixture()) })
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: false, wallNow: () => NOW, readTail: f.readTail })
    expect(f.asked).toEqual([])
    expect(W.freezeWeekNow()).toBeNull()
    W.noteFreezeForWeek(fsOp('readFileSync', 'a.json', 5_000, undefined))
    expect(W.freezeWeekNow()).toBeNull()
  })

  it('a freeze recorded after the start joins the week once; the file read does not count it again', async () => {
    const early = fsOp('readFileSync', 'a.json', 5_000, undefined)
    const f = files({ 'freezes.jsonl': lines([early]) })
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: f.readTail })
    W.noteFreezeForWeek(early)
    const later = rec({ ms: 6_000, agoMs: 0 })
    W.noteFreezeForWeek(later)
    W.noteFreezeForWeek(later)
    expect(W.freezeWeekNow()!.week.map((r) => [r.cause, r.times, r.ms])).toEqual([
      ['Not tracked', 1, 6_000],
      ['readFileSync of a.json, no stack', 1, 5_000],
    ])
  })

  it('a freeze noted before the read has finished is kept, and counted once', async () => {
    const early = fsOp('readFileSync', 'a.json', 5_000, undefined)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const f = files({ 'freezes.jsonl': lines([early]) })
    const slow = async (file: string, max: number) => { await gate; return f.readTail(file, max) }
    const done = W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: slow })
    W.noteFreezeForWeek(early)
    expect(W.freezeWeekNow()!.week).toHaveLength(1)
    release()
    await done
    expect(W.freezeWeekNow()!.week.map((r) => r.times)).toEqual([1])
  })

  it('a read that fails leaves the week as it was, and says nothing is wrong', async () => {
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: async () => { throw new Error('EBUSY') } })
    expect(W.freezeWeekNow()).toEqual({ week: [], raise: [] })
  })

  it('an hour of processes noted live joins the run, and tells the panel', async () => {
    let changed = 0
    await W.startFreezeWeek({ logDir: () => 'LOG', showFreezes: true, wallNow: () => NOW, readTail: async () => null, changed: () => { changed++ } })
    for (let k = 6; k >= 1; k--) W.noteHourlyProcs({ atMs: NOW - k * H + H, fromMs: NOW - k * H, rows: [['Utility tokenomics', 200, 150]] })
    expect(W.freezeWeekNow()!.raise).toEqual(['Utility tokenomics CPU'])
    expect(changed).toBeGreaterThan(0)
  })
})
