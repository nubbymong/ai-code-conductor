// logs-export.ts: what Export and "Start from this" write, and the name an export file gets (LOGS40 PR 3).
// Pure text in, pure text out. Times are built in local time, as the lines read them.
import { describe, it, expect } from 'vitest'
import { buildPlainLines, type LogRow, type PlainLine } from '../../../src/shared/logs-plain'
import {
  EXPORT_NAME_MAX, JSON_TAIL, START_FROM_LAST, START_FROM_MAX, exportFileName, jsonHead, jsonRows, markdownBody, markdownHead, startFromText,
} from '../../../src/shared/logs-export'

const at = (d: number, h: number, m: number, month = 11): number => new Date(2026, month, d, h, m, 0).getTime()
const NOW = at(17, 12, 0)
const names = (): string => 'Claude'
let n = 0
function row(p: Partial<LogRow> & { ts: number }): LogRow {
  return { runId: 1, idx: n++, role: 'assistant', kind: 'message', content: '', toolName: null, toolMeta: null, provider: 'claude', ...p }
}
const lines = (rows: LogRow[]): PlainLine[] => buildPlainLines(rows, { harnessName: names, now: NOW })
const SAMPLE = [
  row({ ts: at(14, 9, 5), role: 'user', content: 'fix the # heading bug' }),
  row({ ts: at(14, 9, 6), content: 'done\nsecond line' }),
  row({ ts: at(14, 9, 7), kind: 'tool_call', toolName: 'Bash', toolMeta: JSON.stringify({ command: 'ls -la' }) }),
  row({ ts: at(14, 9, 8), role: 'user', kind: 'command', content: '<command-name>/clear</command-name>' }),
  row({ ts: at(15, 8, 0), kind: 'relaunch', role: 'system', idx: -1 }),
  row({ ts: at(15, 8, 1), role: 'user', content: 'and now?' }),
]

describe('exportFileName: the name a conversation is written under', () => {
  it('is the day, then the title', () => {
    expect(exportFileName(at(14, 9, 0), 'Fix the login')).toBe('2026-12-14 Fix the login')
  })

  it('has no character a path is made of, whatever the title says', () => {
    for (const title of ['../../x', '..\\..\\x', 'a/b\\c', 'C:\\Windows\\x', 'what?*"<>|', 'line\nbreak\ttab', '\u0000nul']) {
      const name = exportFileName(at(14, 9, 0), title)
      expect(name, title).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/)
      expect(name.startsWith('2026-12-14 ')).toBe(true)
    }
  })

  it('a name that is a Windows device name is still a plain file name (the day comes first)', () => {
    expect(exportFileName(at(14, 9, 0), 'con')).toBe('2026-12-14 con')
    expect(exportFileName(at(14, 9, 0), 'nul.txt')).toBe('2026-12-14 nul.txt')
  })

  it('a title that is nothing but marks is called Conversation; a trailing dot or space is dropped', () => {
    expect(exportFileName(at(14, 9, 0), ':')).toBe('2026-12-14 Conversation')
    expect(exportFileName(at(14, 9, 0), '   ')).toBe('2026-12-14 Conversation')
    expect(exportFileName(at(14, 9, 0), 'ends with a dot. ')).toBe('2026-12-14 ends with a dot')
  })

  it('is cut to 80 characters, never in the middle of a pair', () => {
    expect(exportFileName(at(14, 9, 0), 'a'.repeat(200))).toBe(`2026-12-14 ${'a'.repeat(EXPORT_NAME_MAX - 11)}`)
    const name = exportFileName(at(14, 9, 0), `${'a'.repeat(EXPORT_NAME_MAX - 12)}\u{1F600}\u{1F600}`)
    expect(name.length).toBeLessThanOrEqual(EXPORT_NAME_MAX)
    expect(/[\ud800-\udbff]$/.test(name)).toBe(false)
  })

  it('keeps letters and digits of any script', () => {
    expect(exportFileName(at(14, 9, 0), 'Fix \u00fcber caf\u00e9 \u65e5\u672c\u8a9e 42')).toBe('2026-12-14 Fix \u00fcber caf\u00e9 \u65e5\u672c\u8a9e 42')
  })
})

describe('Markdown: the head and the lines', () => {
  it('the head is the title, and the body is one block a line, the words as written', () => {
    expect(markdownHead('Fix it')).toBe('# Fix it\n\n')
    const md = markdownBody(lines(SAMPLE))
    expect(md).toContain('## Mon 14 Dec\n')
    expect(md).toContain('**You** 09:05\n\nfix the # heading bug\n')
    expect(md).toContain('**Claude** 09:06\n\ndone\nsecond line\n')
    expect(md).toContain('- 09:07 `Bash` ls -la\n')
    expect(md).toContain('- 09:08 `Command`\n')
    expect(md).toContain('*Resumed 08:00*\n')
    expect(md).toContain('## Tue 15 Dec\n')
  })

  it('the body of two parts is the body of both together (a chunk of lines ends where the next begins)', () => {
    const all = lines(SAMPLE)
    expect(markdownBody(all.slice(0, 3)) + markdownBody(all.slice(3))).toBe(markdownBody(all))
  })

  it('no lines is nothing', () => {
    expect(markdownBody([])).toBe('')
  })

  it('a file is read years later: with yearAlways every day heading names its year, the page (and Copy text) leave it out for this year', () => {
    const page = markdownBody(buildPlainLines(SAMPLE, { harnessName: names, now: NOW }))
    expect(page).toContain('## Mon 14 Dec\n')
    const file = markdownBody(buildPlainLines(SAMPLE, { harnessName: names, now: NOW, yearAlways: true }))
    expect(file).toContain('## Mon 14 Dec 2026\n')
    expect(file).toContain('## Tue 15 Dec 2026\n')
    expect(file).not.toContain('## Mon 14 Dec\n')
  })
})

describe('JSON: the head, the rows, the tail', () => {
  it('is one document: the title and the provider, then the rows in order, kept as stored', () => {
    const rows = SAMPLE.filter((r) => r.kind !== 'relaunch')
    const text = jsonHead('Fix it', 'claude') + jsonRows(rows.slice(0, 2), true) + jsonRows(rows.slice(2), false) + JSON_TAIL
    const doc = JSON.parse(text) as { title: string; provider: string; messages: Array<Record<string, unknown>> }
    expect(doc.title).toBe('Fix it')
    expect(doc.provider).toBe('claude')
    expect(doc.messages.map((m) => [m.ts, m.role, m.kind, m.content, m.toolName ?? null])).toEqual(rows.map((r) => [r.ts, r.role, r.kind, r.content, r.toolName]))
    expect(doc.messages[2].toolMeta).toBe(JSON.stringify({ command: 'ls -la' }))
  })

  it('a row the page made up (a resume mark, idx below 0) is not a row as stored: left out', () => {
    const made = row({ ts: at(15, 8, 0), kind: 'relaunch', role: 'system', idx: -1 })
    const kept = row({ ts: at(15, 8, 1), role: 'user', content: 'and now?' })
    const doc = JSON.parse(jsonHead('T', 'claude') + jsonRows([made, kept], true) + JSON_TAIL) as { messages: Array<Record<string, unknown>> }
    expect(doc.messages.map((m) => m.content)).toEqual(['and now?'])
    // a part that is only such a row adds nothing
    expect(jsonRows([made], true)).toBe('')
  })

  it('no rows is an empty list, and a part with none adds nothing (no stray comma)', () => {
    expect(JSON.parse(jsonHead('T', undefined) + jsonRows([], true) + JSON_TAIL)).toEqual({ title: 'T', messages: [] })
    const rows = [row({ ts: 1, role: 'user', content: 'a' })]
    expect(() => JSON.parse(jsonHead('T', 'claude') + jsonRows(rows, true) + jsonRows([], false) + JSON_TAIL)).not.toThrow()
  })
})

describe('startFromText: what a new tab opens with when the harness file is gone', () => {
  const talk = (count: number, words = (i: number): string => `message number ${i}`): PlainLine[] =>
    lines(Array.from({ length: count }, (_, i) => row({ ts: at(14, 9, 0) + i * 60_000, role: i % 2 === 0 ? 'user' : 'assistant', content: words(i + 1) })))

  it('the summary the harness kept, and nothing else of the conversation', () => {
    const text = startFromText({ summary: 'We moved the settings store to Zustand.', firstPrompt: 'the first words', lines: talk(6) })
    expect(text).toContain('We moved the settings store to Zustand.')
    expect(text).not.toContain('message number')
    expect(text).not.toContain('the first words')
  })

  it('without one: the first prompt and the last 20 prompts and replies, as Plain lines', () => {
    const text = startFromText({ summary: null, firstPrompt: 'Please add a login form', lines: talk(30) })
    expect(text).toContain('Please add a login form')
    expect(text).toContain('message number 30')
    expect(text).toContain('message number 11')
    expect(text).not.toMatch(/message number 10(?!\d)/)
    expect(text.match(/message number/g)).toHaveLength(START_FROM_LAST)
    expect(text).toContain('09:29 Claude message number 30')
  })

  it('a tool call, a quiet line and a boundary are not part of the last messages', () => {
    const text = startFromText({
      summary: '   ',
      firstPrompt: 'start',
      lines: lines([
        row({ ts: at(14, 9, 0), role: 'user', content: 'a prompt' }),
        row({ ts: at(14, 9, 1), kind: 'tool_call', toolName: 'Bash', toolMeta: JSON.stringify({ command: 'ls' }) }),
        row({ ts: at(14, 9, 2), role: 'user', kind: 'command', content: '<command-name>/x</command-name>' }),
        row({ ts: at(14, 9, 3), content: 'a reply' }),
      ]),
    })
    expect(text).toContain('a prompt')
    expect(text).toContain('a reply')
    expect(text).not.toContain('Bash')
    expect(text).not.toContain('Command')
    expect(text).not.toMatch(/Mon 14 Dec/)
  })

  it('is at most 8,000 characters: the oldest of the last messages go first, the newest stays', () => {
    const text = startFromText({ summary: null, firstPrompt: 'start', lines: talk(20, (i) => `line ${i} ${'w'.repeat(900)}`) })
    expect(text.length).toBeLessThanOrEqual(START_FROM_MAX)
    expect(text).toContain('line 20 ')
    expect(text).not.toContain('line 1 ')
  })

  it('a summary, a first prompt or one message longer than 8,000 characters is cut to the limit, not in the middle of a pair', () => {
    for (const src of [
      { summary: 'x'.repeat(20_000), firstPrompt: null, lines: [] as PlainLine[] },
      { summary: null, firstPrompt: 'y'.repeat(20_000), lines: talk(2) },
      { summary: null, firstPrompt: null, lines: talk(1, () => 'z'.repeat(20_000)) },
      { summary: `${'x'.repeat(START_FROM_MAX - 71)}${'\u{1F600}'.repeat(40)}`, firstPrompt: null, lines: [] as PlainLine[] },
    ]) {
      const text = startFromText(src)
      expect(text.length).toBeLessThanOrEqual(START_FROM_MAX)
      expect(/[\ud800-\udbff]$/.test(text)).toBe(false)
    }
  })

  it('nothing to say is nothing', () => {
    expect(startFromText({ summary: null, firstPrompt: null, lines: [] })).toBe('')
  })

  // The opening text rides the question's route on either harness, and neither takes a control character: the
  // typed route refuses a line break at the first one, and nothing is typed. So the text is ONE line, joined by a
  // visible mark, whatever the words held (a summary and a prompt are written over many lines).
  describe('one line, the way the question route takes it', () => {
    const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
    const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
    const messy = 'first line\nsecond line\r\n\tthird\u0000 line\u2028 fourth\u0085 end \ud800 lone'
    const sources = {
      summary: { summary: messy, firstPrompt: 'x', lines: [] as PlainLine[] },
      'first prompt and last messages': { summary: null, firstPrompt: messy, lines: talk(6, () => messy) },
      'last messages only': { summary: null, firstPrompt: null, lines: talk(4, () => messy) },
    }
    for (const [name, src] of Object.entries(sources)) {
      it(`${name}: no control character, no line break, no lone half of a pair, and no run of spaces`, () => {
        const text = startFromText(src)
        expect(text).not.toBe('')
        expect(text).not.toMatch(FORBIDDEN)
        expect(text).not.toMatch(LONE)
        expect(text).not.toMatch(/ {2,}/)
        expect(text).toBe(text.trim())
      })
    }

    it('the words survive the flattening, in order, and the last messages stay apart by a mark', () => {
      const text = startFromText({ summary: null, firstPrompt: 'a\nb', lines: talk(3, (i) => `row${i}\ncontinued${i}`) })
      expect(text).toContain('a b')
      expect(text).toMatch(/row1 continued1 \| .*row2 continued2 \| .*row3 continued3/)
    })

    it('a summary on several lines is the same words on one', () => {
      expect(startFromText({ summary: 'We did A.\n\nThen B.\n', firstPrompt: null, lines: [] })).toBe('Continuing an earlier conversation. Its summary: We did A. Then B.')
    })

    it('the cut is still at 8,000 characters and between two characters of a pair', () => {
      const text = startFromText({ summary: `${'x'.repeat(START_FROM_MAX - 70)}${'\n\u{1F600}'.repeat(40)}`, firstPrompt: null, lines: [] })
      expect(text.length).toBeLessThanOrEqual(START_FROM_MAX)
      expect(text).not.toMatch(LONE)
    })
  })
})
