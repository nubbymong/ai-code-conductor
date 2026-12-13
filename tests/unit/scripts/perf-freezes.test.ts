// beta.34 freeze tracking, item 6: the harness counts a run's freezes from
// the staged app's freezes.jsonl (the lines that began in the run; the
// newest rotated file too) and the report shows them in its clean-up table.
// Stand-in lines and a stand-in file system: nothing is read from disk.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type Counts = { count: number; over5s: number; longestMs: number; window: number }
const F = req('./lib/freezes.cjs') as {
  countFreezes: (text: string, from: number, to: number) => Counts
  readFreezes: (dir: string, from: number, to: number, fsImpl: { readFileSync: (p: string, enc: string) => string }) => Counts | { error: string }
  freezeCell: (f: Counts | { error: string } | null | undefined) => string
}
const line = (atMs: number, ms: number, kind = 'main') => JSON.stringify({ v: 1, at: new Date(atMs).toISOString(), atMs, kind, ms, what: 'x', window: {}, poolwatch: null, app: '2.1.3-beta.34' })

describe('a run\'s freezes', () => {
  it('counts the lines that began in the run: how many, 5 s or more, the longest, the window\'s', () => {
    const text = [line(500, 9_000), line(1_000, 2_200), line(2_000, 8_800), line(3_000, 6_000, 'window'), 'not json', '{"v":2}', line(9_000, 30_000), ''].join('\n')
    expect(F.countFreezes(text, 1_000, 5_000)).toEqual({ count: 3, over5s: 2, longestMs: 8_800, window: 1 })
    expect(F.countFreezes('', 0, 1)).toEqual({ count: 0, over5s: 0, longestMs: 0, window: 0 })
  })

  it('G5 (2.1.3-beta.37): the watchdog worker\'s own lines (v 2: hang, drive, gap) are not counted as freezes', () => {
    const hang = JSON.stringify({ v: 2, kind: 'hang', at: new Date(2_000).toISOString(), atMs: 2_000, n: 1, ms: 9_000, call: 'fsyncSync', file: 'a.json', drive: 'F:', ops: [], drives: [], stack: 'off (a stable build)', saidAtMs: 4_000, app: '2.1.3', pid: 1 })
    const drive = JSON.stringify({ v: 2, kind: 'drive', at: new Date(2_500).toISOString(), atMs: 2_500, drive: 'F:', ok: false, mainHeld: true, app: '2.1.3' })
    const gap = JSON.stringify({ v: 2, kind: 'gap', at: new Date(3_000).toISOString(), atMs: 3_000, ms: 60_000, call: '', file: '', drive: '', ops: [], failed: [], app: '2.1.3' })
    expect(F.countFreezes([hang, drive, gap, line(2_000, 9_000)].join('\n'), 1_000, 5_000)).toEqual({ count: 1, over5s: 1, longestMs: 9_000, window: 0 })
  })

  it('reads the file and the newest rotated one; none written is no freeze; another error is said', () => {
    const files: Record<string, string> = { [join('D', 'freezes.jsonl.1')]: line(1_500, 7_000), [join('D', 'freezes.jsonl')]: line(2_500, 3_000) }
    const fsOk = { readFileSync: (p: string) => { if (p in files) return files[p]; throw Object.assign(new Error('gone'), { code: 'ENOENT' }) } }
    expect(F.readFreezes('D', 1_000, 5_000, fsOk)).toEqual({ count: 2, over5s: 1, longestMs: 7_000, window: 0 })
    expect(F.readFreezes('E', 1_000, 5_000, fsOk)).toEqual({ count: 0, over5s: 0, longestMs: 0, window: 0 })
    const fsBad = { readFileSync: () => { throw Object.assign(new Error('no'), { code: 'EACCES' }) } }
    expect(F.readFreezes('D', 1_000, 5_000, fsBad)).toEqual({ error: 'freezes.jsonl.1: EACCES' })
  })

  it('the clean-up table\'s cell', () => {
    expect(F.freezeCell(undefined)).toBe('-')
    expect(F.freezeCell({ error: 'freezes.jsonl: EACCES' })).toBe('not read (freezes.jsonl: EACCES)')
    expect(F.freezeCell({ count: 0, over5s: 0, longestMs: 0, window: 0 })).toBe('0')
    expect(F.freezeCell({ count: 3, over5s: 2, longestMs: 8_800, window: 1 })).toBe("3 (2 of 5 s or more; longest 8.8 s; 1 the window's)")
  })
})

describe('the report', () => {
  const R = req('./report.cjs') as { renderCleanup: (cleanup: Array<Record<string, unknown>>) => string[] }
  it('prints each run\'s freezes in the clean-up table', () => {
    const md = R.renderCleanup([
      { id: 'n8-busy', stopWarning: null, stopNote: null, treeAtStop: 12, leftovers: [], freezes: { count: 2, over5s: 1, longestMs: 6_100, window: 0 } },
      { id: 'n16-busy', stopWarning: null, stopNote: null, treeAtStop: 20, leftovers: [], freezes: null },
    ]).join('\n')
    expect(md).toContain('| Freezes |')
    expect(md).toContain('2 (1 of 5 s or more; longest 6.1 s)')
    expect(md).toMatch(/n16-busy[^\n]*\| - \|/)
  })
})
