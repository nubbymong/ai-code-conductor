// logs-plain.ts: the lines of the Plain view, and the walk both views share (LOGS40 PR 2).
// Times are built in local time, as the lines read them, so the cases hold in any time zone.
import { describe, it, expect } from 'vitest'
import { buildPlainLines, clockTime, dayLabel, plainLineText, plainText, toolInputLine, walkRows, type LogRow } from '../../../src/shared/logs-plain'

const at = (d: number, h: number, m: number, month = 11): number => new Date(2026, month, d, h, m, 0).getTime()
const NOW = at(17, 12, 0)
const names = (p: string | undefined): string => (p === 'other' ? 'Other' : 'Claude')
let n = 0
function row(p: Partial<LogRow> & { ts: number }): LogRow {
  return { runId: 1, idx: n++, role: 'assistant', kind: 'message', content: '', toolName: null, toolMeta: null, provider: 'claude', ...p }
}
const lines = (rows: LogRow[], extra: { picked?: { runId: number; idx: number } | null } = {}) => buildPlainLines(rows, { harnessName: names, now: NOW, ...extra })

describe('clockTime, dayLabel, toolInputLine', () => {
  it('a time is hours and minutes, two digits each, in local time', () => {
    expect(clockTime(at(13, 9, 5))).toBe('09:05')
    expect(clockTime(at(13, 23, 59))).toBe('23:59')
  })

  it('a day is weekday, day and month; the year only when it is not this one', () => {
    expect(dayLabel(at(13, 9, 5), NOW)).toBe('Sun 13 Dec')
    expect(dayLabel(new Date(2025, 11, 13, 9, 5).getTime(), NOW)).toBe('Sat 13 Dec 2025')
    expect(dayLabel(at(13, 9, 5), NOW, true)).toBe('Sun 13 Dec 2026')
  })

  it('the first line of a tool input: the command, else the path, else the other words it has', () => {
    expect(toolInputLine('Bash', JSON.stringify({ command: 'ls -la\nrm x', description: 'list' }))).toBe('ls -la')
    expect(toolInputLine('Edit', JSON.stringify({ file_path: 'src/a.ts' }))).toBe('src/a.ts')
    expect(toolInputLine('Agent', JSON.stringify({ description: 'Plan the scope', prompt: 'long' }))).toBe('Plan the scope')
    expect(toolInputLine('Grep', JSON.stringify({ pattern: 'foo' }))).toBe('foo')
  })

  it('an input that is not the JSON the app keeps is its own first line; none is nothing; a long one is cut', () => {
    expect(toolInputLine('X', 'first\nsecond')).toBe('first')
    expect(toolInputLine('X', null)).toBe('')
    expect(toolInputLine('X', '{}')).toBe('')
    const cut = toolInputLine('Bash', JSON.stringify({ command: 'x'.repeat(1000) }))
    expect(cut.length).toBeLessThanOrEqual(241)
    expect(cut.endsWith('\u2026')).toBe(true)
  })
})

describe('the walk both views share', () => {
  it('a day line comes before the first row, and wherever the day changes', () => {
    const items = walkRows([
      row({ ts: at(13, 23, 50), role: 'user', content: 'a' }),
      row({ ts: at(13, 23, 55), content: 'b' }),
      row({ ts: at(14, 0, 5), role: 'user', content: 'c' }),
    ], NOW)
    expect(items.map((i) => i.type)).toEqual(['day', 'row', 'row', 'day', 'row'])
    expect(items.filter((i) => i.type === 'day').map((i) => (i as { label: string }).label)).toEqual(['Sun 13 Dec', 'Mon 14 Dec'])
  })

  it('a divider that falls on a new day is read after that day line, and a divider at the end is kept', () => {
    const items = walkRows([
      row({ ts: at(13, 23, 50), role: 'user', content: 'a' }),
      row({ ts: at(14, 0, 1), kind: 'relaunch', role: 'system', idx: -1 }),
      row({ ts: at(14, 0, 5), role: 'user', content: 'c' }),
      row({ ts: at(14, 0, 9), kind: 'clear', role: 'system' }),
    ], NOW)
    expect(items.map((i) => i.type)).toEqual(['day', 'row', 'day', 'divider', 'row', 'divider'])
  })

  it('a divider is dated by its own day: a tab reopened late one day whose first message is the next morning reads both days', () => {
    const items = walkRows([
      row({ ts: at(15, 9, 0), role: 'user', content: 'a' }),
      row({ ts: at(16, 23, 50), kind: 'relaunch', role: 'system', idx: -1 }),
      row({ ts: at(17, 8, 0), role: 'user', content: 'b' }),
    ], NOW)
    expect(items.map((i) => i.type)).toEqual(['day', 'row', 'day', 'divider', 'day', 'row'])
    expect(items.filter((i) => i.type === 'day').map((i) => (i as { label: string }).label)).toEqual(['Tue 15 Dec', 'Wed 16 Dec', 'Thu 17 Dec'])
  })

  it('a rotation that ends the conversation says nothing after it: Continued is only for a line that is followed by more', () => {
    const rows = [
      row({ ts: at(13, 9, 0), role: 'user', content: 'a' }),
      row({ ts: at(13, 9, 5), kind: 'clear', role: 'system' }),
    ]
    expect(walkRows(rows, NOW, { atEnd: true }).map((i) => i.type)).toEqual(['day', 'row'])
    // a window that does not hold the end cannot tell: something may follow, so it is kept
    expect(walkRows(rows, NOW, { atEnd: false }).map((i) => i.type)).toEqual(['day', 'row', 'divider'])
    expect(walkRows(rows, NOW).map((i) => i.type)).toEqual(['day', 'row', 'divider'])
    // a stretch that was not indexed is a fact, kept at the end too; so is a resume
    const note = [...rows.slice(0, 1), row({ ts: at(13, 9, 5), kind: 'clear', role: 'system', content: 'Not indexed while logging was off' })]
    expect(walkRows(note, NOW, { atEnd: true }).map((i) => i.type)).toEqual(['day', 'row', 'divider'])
  })

  it('the lines of Plain leave a trailing Continued out too, when the end is held', () => {
    const rows = [row({ ts: at(13, 9, 0), role: 'user', content: 'a' }), row({ ts: at(13, 9, 5), kind: 'clear', role: 'system' })]
    expect(buildPlainLines(rows, { harnessName: names, now: NOW, atEnd: true }).map((l) => l.boundary ?? l.type)).toEqual(['day', 'prompt'])
    expect(buildPlainLines(rows, { harnessName: names, now: NOW }).map((l) => l.boundary ?? l.type)).toEqual(['day', 'prompt', 'continued'])
  })

  it('no two items share a key, even when the rows step back across midnight', () => {
    const items = walkRows([
      row({ ts: at(14, 0, 5), role: 'user', content: 'a' }),
      row({ ts: at(13, 23, 59), content: 'b' }),
      row({ ts: at(14, 0, 10), role: 'user', content: 'c' }),
    ], NOW)
    const keys = items.map((i) => i.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(items.filter((i) => i.type === 'day')).toHaveLength(3)
  })

  it('a row of a kind the page does not know is not walked', () => {
    expect(walkRows([row({ ts: at(13, 9, 0), kind: 'unknown' })], NOW)).toEqual([])
  })
})

describe('the lines of Plain', () => {
  it('a prompt is one line: time, You, and the words as written, whole, with the Markdown marks as typed', () => {
    const text = '# Plan\n\n- **one**\n- `two`\n\nthird line that is quite long '.repeat(20)
    const [day, p] = lines([row({ ts: at(13, 9, 25), role: 'user', content: text })])
    expect(day).toMatchObject({ type: 'boundary', boundary: 'day', text: 'Sun 13 Dec' })
    expect(p).toMatchObject({ type: 'prompt', time: '09:25', who: 'You', text })
  })

  it('a reply is whole too, under the harness name of its run, with no clamp', () => {
    const long = 'word '.repeat(5000)
    const out = lines([
      row({ ts: at(13, 9, 25), role: 'user', content: 'q' }),
      row({ ts: at(13, 9, 26), content: long, provider: 'claude' }),
      row({ ts: at(13, 9, 27), content: 'from the other', provider: 'other' }),
    ])
    expect(out[2]).toMatchObject({ type: 'reply', who: 'Claude', text: long })
    expect(out[3]).toMatchObject({ type: 'reply', who: 'Other', text: 'from the other' })
  })

  it('a tool call is one quiet line: time, the tool, the first line of its input', () => {
    const out = lines([row({ ts: at(13, 9, 25), kind: 'tool_call', toolName: 'Bash', toolMeta: JSON.stringify({ command: 'git status\nmore' }) })])
    expect(out[1]).toMatchObject({ type: 'tool', time: '09:25', label: 'Bash', text: 'git status' })
  })

  it('a tool call with no input is its name alone; a subagent step is a tool line too', () => {
    const out = lines([
      row({ ts: at(13, 9, 25), kind: 'tool_call', toolName: 'canvas_render' }),
      row({ ts: at(13, 9, 26), kind: 'sidechain', toolName: 'Read', toolMeta: JSON.stringify({ file_path: 'a.ts' }) }),
    ])
    expect(out[1]).toMatchObject({ type: 'tool', label: 'canvas_render', text: '' })
    expect(out[2]).toMatchObject({ type: 'tool', label: 'Read', text: 'a.ts' })
  })

  it('a subagent step with no tool is its own quiet line, not a tool; with a tool it is a tool line', () => {
    const out = lines([
      row({ ts: at(13, 9, 25), kind: 'sidechain', content: 'subagent words' }),
      row({ ts: at(13, 9, 26), kind: 'sidechain', toolName: 'Read', toolMeta: JSON.stringify({ file_path: 'a.ts' }) }),
    ])
    expect(out[1]).toMatchObject({ type: 'quiet', label: 'Subagent', text: '' })
    expect(out[2]).toMatchObject({ type: 'tool', label: 'Read' })
  })

  it('a background result, a command, an interruption and a context row are one quiet line each, named by its kind, never the words', () => {
    const out = lines([
      row({ ts: at(13, 9, 25), role: 'user', kind: 'background', content: 'SECRET words of a task' }),
      row({ ts: at(13, 9, 26), role: 'user', kind: 'command', content: '/clear' }),
      row({ ts: at(13, 9, 27), role: 'user', kind: 'interrupt', content: '[Request interrupted]' }),
      row({ ts: at(13, 9, 28), role: 'user', kind: 'context', content: 'hook said' }),
    ])
    expect(out.slice(1).map((l) => [l.type, l.label, l.time])).toEqual([
      ['quiet', 'Background', '09:25'],
      ['quiet', 'Command', '09:26'],
      ['quiet', 'Interrupted', '09:27'],
      ['quiet', 'Context', '09:28'],
    ])
    expect(JSON.stringify(out)).not.toContain('SECRET')
  })

  it('a resume, a rotation and a compaction are boundary lines with their time; the words are kept', () => {
    const out = lines([
      row({ ts: at(13, 9, 25), role: 'user', content: 'q' }),
      row({ ts: at(13, 9, 52), kind: 'relaunch', role: 'system', idx: -1 }),
      row({ ts: at(13, 9, 53), kind: 'clear', role: 'system', content: 'Not indexed while logging was off' }),
      row({ ts: at(13, 9, 54), kind: 'clear', role: 'system' }),
      row({ ts: at(13, 9, 55), role: 'user', kind: 'compaction', content: 'summary words' }),
    ])
    expect(out.slice(2).map((l) => [l.boundary, l.text])).toEqual([
      ['resume', 'Resumed 09:52'],
      ['note', 'Not indexed while logging was off 09:53'],
      ['continued', 'Continued 09:54'],
      ['compaction', 'Compacted 09:55'],
    ])
  })

  it('a stretch that was not indexed is drawn with the row\'s own words: one stored before 2.1.3-beta.42 and one stored now both read as a note', () => {
    const out = lines([
      row({ ts: at(13, 9, 25), role: 'user', content: 'q' }),
      row({ ts: at(13, 9, 53), kind: 'clear', role: 'system', content: 'Not indexed while logging was off' }),
      row({ ts: at(13, 9, 54), role: 'user', content: 'r' }),
      row({ ts: at(13, 9, 55), kind: 'clear', role: 'system', content: 'Not indexed while Indexing was off' }),
    ])
    expect(out.filter((l) => l.boundary === 'note').map((l) => l.text)).toEqual([
      'Not indexed while logging was off 09:53',
      'Not indexed while Indexing was off 09:55',
    ])
  })

  it('the picked match is marked on its line, and only that one', () => {
    const a = row({ ts: at(13, 9, 25), role: 'user', content: 'a' })
    const b = row({ ts: at(13, 9, 26), content: 'b' })
    const out = lines([a, b], { picked: { runId: b.runId, idx: b.idx } })
    expect(out.filter((l) => l.marked).map((l) => l.key)).toEqual([`${b.runId}:${b.idx}`])
  })

  it('the lines come in the order of the rows, each with the key of its row for the page to find it by', () => {
    const a = row({ ts: at(13, 9, 25), role: 'user', content: 'a' })
    const t = row({ ts: at(13, 9, 26), kind: 'tool_call', toolName: 'Bash' })
    const out = lines([a, t])
    expect(out.map((l) => l.key)).toEqual([expect.stringMatching(/^day:/), `${a.runId}:${a.idx}`, `${t.runId}:${t.idx}`])
  })
})

describe('the walk can go on from a day that is already told (a long conversation read in parts)', () => {
  it('a part that begins on the day the one before ended on has no day line of its own', () => {
    const rows = [row({ ts: at(13, 9, 0), role: 'user', content: 'a' }), row({ ts: at(13, 9, 1), content: 'b' }), row({ ts: at(14, 9, 0), role: 'user', content: 'c' })]
    const whole = buildPlainLines(rows, { harnessName: names, now: NOW }).map((l) => l.text)
    const first = buildPlainLines(rows.slice(0, 2), { harnessName: names, now: NOW })
    const second = buildPlainLines(rows.slice(2), { harnessName: names, now: NOW, afterDay: dayKeyOf(first[first.length - 1].ts) })
    expect([...first, ...second].map((l) => l.text)).toEqual(whole)
    const same = buildPlainLines(rows.slice(1, 2), { harnessName: names, now: NOW, afterDay: dayKeyOf(rows[0].ts) })
    expect(same.map((l) => l.type)).toEqual(['reply'])
  })
})

function dayKeyOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('Copy text: the lines of Plain as text', () => {
  it('a line is its time, who or what, and the words, two spaces apart; a boundary is its own words', () => {
    const l = lines([
      row({ ts: at(13, 9, 5), role: 'user', content: 'fix it' }),
      row({ ts: at(13, 9, 6), content: 'done' }),
      row({ ts: at(13, 9, 7), kind: 'tool_call', toolName: 'Bash', toolMeta: JSON.stringify({ command: 'ls -la' }) }),
      row({ ts: at(13, 9, 8), kind: 'tool_call', toolName: 'Task' }),
      row({ ts: at(13, 9, 9), role: 'user', kind: 'command', content: '<command-name>/x</command-name>' }),
      row({ ts: at(13, 9, 10), kind: 'relaunch', role: 'system', idx: -1 }),
    ])
    expect(l.map(plainLineText)).toEqual([
      'Sun 13 Dec',
      '09:05  You  fix it',
      '09:06  Claude  done',
      '09:07  Bash  ls -la',
      '09:08  Task',
      '09:09  Command',
      'Resumed 09:10',
    ])
  })

  it('the words of a message keep their line breaks, each line after the first indented by two spaces', () => {
    const [, line] = lines([row({ ts: at(13, 9, 5), role: 'user', content: 'one\ntwo\n\nfour' })])
    expect(plainLineText(line)).toBe('09:05  You  one\n  two\n  \n  four')
  })

  it('the text of lines is one line after the other', () => {
    const l = lines([row({ ts: at(13, 9, 5), role: 'user', content: 'a' }), row({ ts: at(13, 9, 6), content: 'b' })])
    expect(plainText(l)).toBe('Sun 13 Dec\n09:05  You  a\n09:06  Claude  b')
    expect(plainText([])).toBe('')
  })
})
