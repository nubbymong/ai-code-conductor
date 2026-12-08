// tests/unit/main/watchdog/subflow-rows.test.ts
//
// 2.1.3-beta.32 D52 (aicc_planning #562), the pure half: which rows of a
// Claude Code pane are background task rows, what is kept of them, and the
// flag's step from one Watchdog scan to the next. The screens are the beta.32
// capture run's own (fact F14, tests/fixtures/b32-capture/linux-x64/
// f13-claude-120.json, Claude Code 2.1.332 at 120x40); the per-minute format
// past the hour was not recorded, so the owner's row ("1/2 · 2h17m ·
// ↓ 657.1k tokens", #562) is drawn into a captured screen in its place.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  readSubflowRows, nextSubflowTrack, NO_SUBFLOWS, SUBFLOW_WINDOW_MS, SUBFLOW_TAIL_LINES,
  MAX_SUBFLOW_ROWS, MAX_SUBFLOW_TIME_CHARS, MAX_SUBFLOW_ROW_CHARS, isRateLimited, contentTail,
} from '../../../../src/main/watchdog/patterns'
import type { SubflowTrack } from '../../../../src/main/watchdog/patterns'

interface Recording { events: Array<{ t: number; ev: string; label?: string; screen?: string }> }
const rec: Recording = JSON.parse(
  readFileSync(resolve(__dirname, '../../../fixtures/b32-capture/linux-x64/f13-claude-120.json'), 'utf8'),
)
function screen(label: string): string {
  const e = rec.events.find((x) => x.label === label && typeof x.screen === 'string')
  if (!e?.screen) throw new Error(`no screen marked ${label} in the recording`)
  return e.screen
}
/** A captured screen with its last row (the task row) replaced. */
function withLastRow(label: string, row: string): string {
  const rows = screen(label).split('\n')
  rows[rows.length - 1] = row
  return rows.join('\n')
}
const ownerRow = (time: string) => `  ◯ x2-copying  ▬▬▬▬▬▭▭▭  1/2 · ${time} · ↓ 657.1k tokens`

describe('readSubflowRows: the captured screens (F14)', () => {
  it('reads the background agent row under the prompt, and not "● main"', () => {
    const rows = readSubflowRows(screen('main-turn-ended'))
    expect(rows).toHaveLength(1)
    expect(rows[0].time).toBe('0s')
    expect(rows[0].key).toContain('general-purpose capture agent')
  })

  it('reads the workflow row, running and finished', () => {
    expect(readSubflowRows(screen('workflow-main-ended')).map((r) => r.time)).toEqual(['0s'])
    expect(readSubflowRows(screen('workflow-done')).map((r) => r.time)).toEqual(['2m10s'])
  })

  it('reads no row once the agent has finished and its row is gone', () => {
    // The screen at "agent-done" holds "● Agent \"capture agent\" finished · 2m 30s"
    // and the spinner "✶ Nesting… (running Stop hook · 0s · ↓ 2 tokens)",
    // both above the box: content and chrome, neither a task row.
    const s = screen('agent-done')
    expect(s).toContain('✶ Nesting')
    expect(s).toContain('finished · 2m 30s')
    expect(readSubflowRows(s)).toEqual([])
    expect(readSubflowRows(screen('after-agent'))).toEqual([]) // "✻ Crunched for 2m 31s"
  })

  it('the row keeps its key while its time, token count and bar move', () => {
    const a = readSubflowRows(screen('workflow-main-ended'))[0]
    const b = readSubflowRows(screen('workflow-done'))[0] // ▰ bar, 1/1, 2m10s
    expect(a.key).toBe(b.key)
    expect(a.time).not.toBe(b.time)
    const c = readSubflowRows(withLastRow('main-turn-ended', '  ◯ general-purpose  capture agent                                                               2m 30s · ↓ 2.4k tokens'))[0]
    expect(c.key).toBe(readSubflowRows(screen('main-turn-ended'))[0].key)
    expect(c.time).toBe('2m 30s')
  })
})

describe('readSubflowRows: spinner chrome and look-alikes never count', () => {
  // F14: spinner rows opening with U+2736 or U+273B are chrome to the
  // Watchdog; the same kind of row opening with a plain "*" is content. All
  // carry a ticking time, and none is a task row.
  const spinners = [
    '✶ Nesting… (running Stop hook · 0s · ↓ 2 tokens)',
    '✻ Crunched for 2m 31s · done 1:46 PM',
    '* Nesting… (running UserPromptSubmit hook · 0s)',
    '  ✶ Germinating… (running UserPromptSubmit hook · 12s)',
    '  * Baked for 2m 10s',
  ]
  for (const row of spinners) {
    it(`"${row}" is not a task row, above or below the box`, () => {
      expect(readSubflowRows(withLastRow('main-turn-ended', row))).toEqual([])
      const rows = screen('main-turn-ended').split('\n')
      rows.splice(30, 1, row) // above the box's top rule
      rows[rows.length - 1] = ''
      expect(readSubflowRows(rows.join('\n'))).toEqual([])
    })
  }

  it('a task-shaped row above the box is not read (the region is under the bottom rule)', () => {
    const rows = screen('agent-done').split('\n')
    rows[20] = ownerRow('2h17m')
    expect(readSubflowRows(rows.join('\n'))).toEqual([])
  })

  it('a flush-left "●" row with a time is content, not a task row', () => {
    expect(readSubflowRows(withLastRow('main-turn-ended', '● Agent "capture agent" finished · 2m 30s'))).toEqual([])
  })

  it('no rule row in the pane\'s last rows: no rows (a shell, a pager)', () => {
    expect(readSubflowRows(`$ ls\n${ownerRow('2h17m')}`)).toEqual([])
  })
})

describe('readSubflowRows: time shapes', () => {
  const cases: Array<[string, string]> = [
    ['0s', '0s'], ['41s', '41s'], ['2m 30s', '2m 30s'], ['2m10s', '2m10s'], ['41m31s', '41m31s'],
    ['2h17m', '2h17m'], ['3h', '3h'], ['1d 3h', '1d 3h'],
  ]
  for (const [shown, read] of cases) {
    it(`"${shown}" is read as "${read}"`, () => {
      expect(readSubflowRows(withLastRow('workflow-main-ended', ownerRow(shown))).map((r) => r.time)).toEqual([read])
    })
  }
  it('a clock time, a token count and a progress count are not times', () => {
    expect(readSubflowRows(withLastRow('workflow-main-ended', '  ◯ b32-capture  0/1 · done 1:46 PM · ↓ 657.1k tokens'))).toEqual([])
  })
})

describe('readSubflowRows: bounds (A13)', () => {
  const base = screen('workflow-main-ended').split('\n')
  it(`keeps at most ${MAX_SUBFLOW_ROWS} rows`, () => {
    const many = Array.from({ length: 25 }, (_, i) => `  ◯ task-${i}  ▱▱▱  0/1 · ${i}s · ↓ 1 tokens`)
    const rows = readSubflowRows([...base.slice(0, -1), ...many].join('\n'))
    expect(rows).toHaveLength(MAX_SUBFLOW_ROWS)
  })
  it(`looks at the pane's last ${SUBFLOW_TAIL_LINES} rows only`, () => {
    // The box and its rows pushed up by a tall run of rows that are not task rows.
    const filler = Array.from({ length: SUBFLOW_TAIL_LINES }, () => '  ● main')
    expect(readSubflowRows([...base, ...filler].join('\n'))).toEqual([])
  })
  it(`cuts a time text to ${MAX_SUBFLOW_TIME_CHARS} characters and a row to ${MAX_SUBFLOW_ROW_CHARS}`, () => {
    const times = Array.from({ length: 20 }, (_, i) => `${i}s`).join(' · ')
    const [row] = readSubflowRows(withLastRow('workflow-main-ended', `  ◯ odd  ${times}`))
    expect(row.time.length).toBeLessThanOrEqual(MAX_SUBFLOW_TIME_CHARS)
    const late = readSubflowRows(withLastRow('workflow-main-ended', `  ◯ wide  ${'x'.repeat(MAX_SUBFLOW_ROW_CHARS)} 9s`))
    expect(late).toEqual([]) // its only time lies past the cut
  })
  it('two rows of one shape are two rows, sharing one key', () => {
    const two = [...base.slice(0, -1), '  ◯ x2-copying  ▬▬▬  1/2 · 5s · ↓ 1 tokens', '  ◯ x2-copying  ▬▬▬  1/2 · 9s · ↓ 1 tokens']
    const rows = readSubflowRows(two.join('\n'))
    expect(rows.map((r) => r.time)).toEqual(['5s', '9s'])
    expect(rows[0].key).toBe(rows[1].key)
  })
})

// A status line of the user's own sits between the box's bottom rule and the
// mode footer, and Claude Code draws it as it is given. One that opens with a
// circle and holds a minute count ("  ● feat/login · last commit 12m ago") is
// shaped as a task row, and its count changes once a minute: read as a task row
// it held a card's working mark forever (the review of lane L13). The task
// block is the run of blank and circle rows at the pane's bottom, which the mode
// footer ends.
describe('readSubflowRows: the task block, not the whole region under the box', () => {
  const statusRow = '  ● feat/login · last commit 12m ago'
  /** A captured screen with its status line ("  b32-status") replaced. */
  function withStatusLine(label: string, row: string): string {
    const rows = screen(label).split('\n')
    const at = rows.findIndex((r) => r.includes('b32-status'))
    expect(at, 'the captured screen has no status line').toBeGreaterThan(0)
    rows[at] = row
    return rows.join('\n')
  }

  it('a status line that opens with a circle and holds a minute count is not a task row', () => {
    expect(readSubflowRows(withStatusLine('ready', statusRow))).toEqual([])
    expect(readSubflowRows(withStatusLine('after-agent', statusRow))).toEqual([])
  })

  it('beside real task rows, only they are read', () => {
    const rows = readSubflowRows(withStatusLine('workflow-main-ended', statusRow))
    expect(rows.map((r) => r.time)).toEqual(['0s'])
    expect(rows[0].key).toContain('b32-capture')
  })

  it('a block that starts right under the rule is the status line\'s place, not the list: not read', () => {
    const rows = screen('ready').split('\n')
    rows.splice(rows.findIndex((r) => r.includes('b32-status')), 2, statusRow) // no footer under it
    expect(readSubflowRows(rows.join('\n'))).toEqual([])
    const bare = [...screen('ready').split('\n').slice(0, -2), '  ◯ task  ▱▱▱  0/1 · 5s · ↓ 1 tokens']
    expect(readSubflowRows(bare.join('\n'))).toEqual([])
  })

  it('the block ends at the first row that is neither blank nor a circle row', () => {
    const rows = screen('workflow-main-ended').split('\n')
    rows.push('  note: a row that is not a circle row', '', '  ◯ later  ▱▱▱  0/1 · 9s · ↓ 1 tokens')
    expect(readSubflowRows(rows.join('\n')).map((r) => r.key)).toEqual([expect.stringContaining('later')])
  })

  it('a row without a time stays in the block: the rows above it are still read', () => {
    const rows = screen('workflow-main-ended').split('\n')
    rows.push('  ◯ queued  ▱▱▱  0/1', '  ◯ later  ▱▱▱  0/1 · 9s · ↓ 1 tokens')
    expect(readSubflowRows(rows.join('\n')).map((r) => r.time)).toEqual(['0s', '9s'])
  })

  // The L9c recheck's NIT (lane L13): a status line of two lines or more whose
  // later line opens with a circle and holds a minute count, and no mode
  // footer drawn under it. The walk up from the bottom goes through that row
  // and stops at the line above it, so the run is not at the rule; but it does
  // not open with a blank row either, as every recorded screen's block does
  // (footer, blank row, block). Not a block.
  describe('a status line of several lines with no footer under it', () => {
    /** The 'ready' screen cut at its status line: two status lines, then `under`. */
    function twoLines(under: string[]): string {
      const rows = screen('ready').split('\n')
      rows.splice(rows.findIndex((r) => r.includes('b32-status')), 2, '  repo main', statusRow, ...under)
      return rows.join('\n')
    }

    it('reads no row, with nothing under it or with blank rows under it', () => {
      expect(readSubflowRows(twoLines([]))).toEqual([])
      expect(readSubflowRows(twoLines(['']))).toEqual([])
      expect(readSubflowRows(twoLines(['', '', '']))).toEqual([])
    })

    it('reads no row when a second circle row follows it', () => {
      expect(readSubflowRows(twoLines(['  ● wip · 3m ago']))).toEqual([])
    })

    it('with the mode footer, a blank row and a task under it, only the task is read', () => {
      const rows = readSubflowRows(twoLines(['  ⏸ manual mode on · ← for agents', '', '  ◯ b32-capture  ▱▱▱▱▱  0/1 · 7s · ↓ 11 tokens']))
      expect(rows.map((r) => r.time)).toEqual(['7s'])
      expect(rows[0].key).toContain('b32-capture')
    })

    it('a task row straight under the footer, no blank row between: not read (an unrecorded layout reads fewer rows)', () => {
      const rows = screen('ready').split('\n')
      rows.push('  ◯ task  ▱▱▱  0/1 · 5s · ↓ 1 tokens')
      expect(readSubflowRows(rows.join('\n'))).toEqual([])
    })
  })
})

describe('readSubflowRows: the row key keeps the name\'s digits and masks the moving fields', () => {
  const key = (row: string) => readSubflowRows(withLastRow('workflow-main-ended', row))[0].key

  it('rows told apart by a digit in their name have different keys', () => {
    expect(key('  ◯ task-1  ▱▱▱  0/1 · 5s · ↓ 1 tokens')).not.toBe(key('  ◯ task-2  ▱▱▱  0/1 · 5s · ↓ 1 tokens'))
    expect(key('  ◯ b32-capture  ▱▱▱  0/1 · 5s · ↓ 1 tokens')).not.toBe(key('  ◯ b33-capture  ▱▱▱  0/1 · 5s · ↓ 1 tokens'))
  })

  it('the time, the progress count, the token count and the bar move without moving the key', () => {
    const a = key('  ◯ task-1  ▱▱▱▱▱▱  0/1 · 5s · ↓ 1 tokens')
    expect(key('  ◯ task-1  ▰▰▰▱▱▱  1/3 · 2m 31s · ↓ 12.5k tokens')).toBe(a)
    expect(key('  ◯ task-1  ▰▰▰▰▰▰  3/3 · 2h17m · ↓ 657.1k tokens')).toBe(a)
    expect(key('  ● task-1  ▰▰▰▰▰▰  3/3 · 41m31s · ↓ 3 tokens')).toBe(a) // the row being viewed
    expect(key('  ◯ task-1  ▰▰▰▰▰▰  3/3 · 41m31s · 1,204 tokens')).toBe(key('  ◯ task-1  ▰▰▰▰▰▰  2/3 · 5s · 31 tokens'))
  })
})

// The chrome walk (patterns.ts TASK_LIST_ROW) and the reader must see the same
// task rows: a row the reader reads but the walk keeps as content would sit in
// the 12-row window the usage-limit check reads.
describe('the chrome walk and the reader agree on what a task row is', () => {
  const table: Array<[string, boolean]> = [
    ['  ◯ b32-capture  ▱▱▱  0/1 · 0s · ↓ 11 tokens', true],
    ['  ◯ x2-copying  ▬▬▬▬▬▭▭▭  1/2 · 2h17m · ↓ 657.1k tokens', true],
    ['  ● task-3  ▰▰▰  1/1 · 2m10s · ↓ 11 tokens', true],
    ['  ◯ 5s task', true], // the time opens the row's text
    ['  ◯ 2m 30s', true],
    ['  ◯ task 5s', true],
    ['  ◯ task  0/1 · done 1:46 PM · ↓ 657.1k tokens', false], // no time
    ['  ◯ queued  ▱▱▱  0/1', false],
    ['  ● main', false], // the main row holds no time (furniture by its own entry)
    ['● Agent "capture agent" finished · 2m 30s', false], // flush-left: content
    ['  ✶ Germinating… (running UserPromptSubmit hook · 12s)', false],
    ['         ◯ task indented too far for the list  9s', false],
  ]
  for (const [row, isTask] of table) {
    it(`"${row}": ${isTask ? 'read, and furniture' : 'not read'}`, () => {
      const read = readSubflowRows(withLastRow('workflow-main-ended', row)).length === 1
      const furniture = contentTail([row], 1).length === 0
      expect(read).toBe(isTask)
      if (isTask) expect(furniture).toBe(true)
      else if (!/^\s{1,8}● main\s*$/.test(row) && !/^\s*✶/.test(row)) expect(furniture).toBe(false)
    })
  }
})

describe('nextSubflowTrack: the flag from one scan to the next', () => {
  const row = (time: string) => readSubflowRows(withLastRow('workflow-main-ended', ownerRow(time)))
  const step = (prev: SubflowTrack, time: string | null, now: number) => nextSubflowTrack(prev, time === null ? [] : row(time), now)

  it('rows that appear set the flag at once; no rows, no flag', () => {
    expect(step(NO_SUBFLOWS, null, 0).active).toBe(false)
    expect(step(NO_SUBFLOWS, '2h17m', 0).active).toBe(true)
  })

  it('rows gone drop it at once', () => {
    const on = step(NO_SUBFLOWS, '41m31s', 0)
    expect(step(on, null, 5_000).active).toBe(false)
  })

  it('rows unchanged drop it 120 s after the last change, not sooner', () => {
    let t = step(NO_SUBFLOWS, '2h17m', 0)
    t = step(t, '2h17m', SUBFLOW_WINDOW_MS)
    expect(t.active).toBe(true)
    t = step(t, '2h17m', SUBFLOW_WINDOW_MS + 1)
    expect(t.active).toBe(false)
  })

  it('a time change restarts the window; rows that come back count as appearing', () => {
    let t = step(NO_SUBFLOWS, '2h17m', 0)
    t = step(t, '2h18m', 100_000)
    expect(step(t, '2h18m', 100_000 + SUBFLOW_WINDOW_MS).active).toBe(true)
    t = step(t, null, 230_000)
    expect(t.active).toBe(false)
    t = step(t, '2h18m', 235_000) // the same row and time, back after a gap
    expect(t.active).toBe(true)
  })

  // The owner's case (D52's reason): a row past the hour changes once a
  // minute, the Watchdog scans every 5 s and every 30 s under load. Ten
  // minutes at each interval, and at several phases of the minute against
  // the scans: the flag never drops. v1's rule (a change between two scans)
  // drops it on most scans of the same schedule: the fixture tells the two
  // apart.
  for (const scanMs of [5_000, 30_000]) {
    for (const phaseMs of [0, 1_000, scanMs - 1]) {
      it(`a once-a-minute row ("2h17m"), scanned every ${scanMs / 1000} s (phase ${phaseMs} ms), keeps the flag for ten minutes`, () => {
        const timeAt = (now: number) => `2h${17 + Math.floor((now + phaseMs) / 60_000)}m`
        let t = NO_SUBFLOWS
        let prevTime: string | null = null
        let v1Drops = 0
        let scans = 0
        for (let now = 0; now <= 600_000; now += scanMs) {
          const time = timeAt(now)
          t = nextSubflowTrack(t, row(time), now)
          expect(t.active, `dropped at ${now} ms`).toBe(true)
          if (prevTime !== null && prevTime === time) v1Drops++
          prevTime = time
          scans++
        }
        expect(v1Drops / scans).toBeGreaterThan(0.45)
      })
    }
  }

  // The window's own arithmetic (D52): one minute, plus a 30 s scan, plus a
  // scan 30 s late, still inside it.
  it('a change seen 120 s after the one before (a minute, a 30 s scan, a late scan) keeps the flag', () => {
    let t = nextSubflowTrack(NO_SUBFLOWS, row('2h17m'), 0)
    t = nextSubflowTrack(t, row('2h17m'), 90_000)
    t = nextSubflowTrack(t, row('2h18m'), 120_000)
    expect(t.active).toBe(true)
  })

  // Rows that read the same (two agents of one name) share a key. When one
  // goes, the other's unchanged time is not a change: it is compared with the
  // times the last scan saw on rows of that key, not with the first of them.
  describe('rows that share a key, and rows told apart by a digit in their name', () => {
    const list = (...rows: Array<[string, string]>) =>
      readSubflowRows([...screen('workflow-main-ended').split('\n').slice(0, -1), ...rows.map(([name, time]) => `  ◯ ${name}  ▱▱▱  0/1 · ${time} · ↓ 1 tokens`)].join('\n'))
    const dropsAfterWindow = (names: [string, string]) => {
      // The first row ticks and the second stands at 2m10s; the first goes.
      let t = nextSubflowTrack(NO_SUBFLOWS, list([names[0], '5s'], [names[1], '2m10s']), 0)
      t = nextSubflowTrack(t, list([names[0], '6s'], [names[1], '2m10s']), 5_000)
      t = nextSubflowTrack(t, list([names[1], '2m10s']), 10_000) // the first row is gone
      expect(t.active).toBe(true)
      return nextSubflowTrack(t, list([names[1], '2m10s']), 5_000 + SUBFLOW_WINDOW_MS + 1).active
    }

    it('two rows of one name: one goes, the one left stands still, and the flag drops 120 s after the last change', () => {
      expect(dropsAfterWindow(['agent', 'agent'])).toBe(false)
    })

    it('two rows told apart by a digit ("task-1", "task-2"): the same', () => {
      expect(dropsAfterWindow(['task-1', 'task-2'])).toBe(false)
      expect(dropsAfterWindow(['task-2', 'task-1'])).toBe(false)
    })

    it('rows that reorder, with no time changed, are no change', () => {
      let t = nextSubflowTrack(NO_SUBFLOWS, list(['task-1', '2m10s'], ['task-2', '9s']), 0)
      t = nextSubflowTrack(t, list(['task-2', '9s'], ['task-1', '2m10s']), 5_000)
      expect(nextSubflowTrack(t, list(['task-2', '9s'], ['task-1', '2m10s']), SUBFLOW_WINDOW_MS + 1).active).toBe(false)
    })

    it('a new row of a key that shows the time another row of it showed is a change', () => {
      let t = nextSubflowTrack(NO_SUBFLOWS, list(['agent', '5s']), 0)
      t = nextSubflowTrack(t, list(['agent', '5s'], ['agent', '5s']), 100_000)
      expect(nextSubflowTrack(t, list(['agent', '5s'], ['agent', '5s']), 100_000 + SUBFLOW_WINDOW_MS).active).toBe(true)
    })
  })
})

// Fact F14 found the Watchdog kept the task list as content. As content its
// rows took the 12-row window the usage-limit check reads (session-watchdog's
// USAGE_TAIL_LINES), so a live limit banner right above the box was missed
// once a session ran three sub-flows (four with no status line). They are
// chrome now, as the mode footer under them is.
describe('the task list under the box is chrome to the limit check', () => {
  const USAGE_TAIL_LINES = 12
  const banner = ["⚠ You've hit your session limit · resets 3pm (Europe/London)", "  /usage-credits to finish what you're working on."]
  /** The captured screen ("main-turn-ended"): a live banner above the box, and
   *  `n` task rows under it in place of the captured one. */
  function liveBanner(n: number, statusLine = true): string {
    const rows = screen('main-turn-ended').split('\n')
    rows.splice(28, 2, ...banner) // two blank rows above the box's top rule
    rows.pop() // the captured task row
    if (!statusLine) rows.splice(rows.findIndex((r) => r.includes('b32-status')), 1)
    for (let i = 0; i < n; i++) rows.push(`  ◯ task-${i}  ▬▬▬▬▬▭▭▭  1/2 · 2h1${i}m · ↓ 65${i}.1k tokens`)
    return rows.join('\n')
  }

  for (const statusLine of [true, false]) {
    for (const n of [0, 1, 3, 5, MAX_SUBFLOW_ROWS]) {
      it(`a live banner with ${n} task row(s)${statusLine ? '' : ', no status line'}: read`, () => {
        expect(isRateLimited(liveBanner(n, statusLine), [], USAGE_TAIL_LINES)).toBe(true)
      })
    }
  }

  it('the window ends above the task list, at the last row that is not furniture', () => {
    const lines = liveBanner(5).split('\n')
    expect(contentTail(lines, USAGE_TAIL_LINES).at(-1)).toBe('  b32-status')
  })

  it('a stale banner behind later work stays out, task list or not', () => {
    const rows = screen('main-turn-ended').split('\n')
    rows.splice(14, 2, ...banner)
    for (let r = 17; r < 31; r++) rows[r] = `● Fixed step ${r} of the refactor.`
    rows.pop()
    for (let i = 0; i < 5; i++) rows.push(`  ◯ task-${i}  ▬▬▬▬▬▭▭▭  1/2 · 2h1${i}m · ↓ 65${i}.1k tokens`)
    expect(isRateLimited(rows.join('\n'), [], USAGE_TAIL_LINES)).toBe(false)
  })

  it('a flush-left "●" row with a time is still content', () => {
    const lines = [...banner, '', '● Agent "capture agent" finished · 2m 30s']
    expect(contentTail(lines, 1)).toEqual(['● Agent "capture agent" finished · 2m 30s'])
  })
})
