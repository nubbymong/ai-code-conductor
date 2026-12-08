// @vitest-environment jsdom
/**
 * Plan 2.1.3-beta.32 D53 (planning #563): smart copy, from fact F15's frames.
 *
 * Each F15 recording (tests/fixtures/b32-capture/, run 48072645785: Claude
 * Code in linux-x64/, the second CLI in second-linux-pinned/, each at 80 and
 * 120 columns) is replayed into the app's own xterm (@xterm/xterm 6.0.0, in
 * jsdom, its cell measured as terminal-line-selection.test.ts does) up to the
 * mark `reply-drawn`; the replay must give back the recorded screen. Then rows
 * are selected with xterm's own select(), and copied as the tab's copy paths
 * copy them (lib/smartCopy.ts). The text each CLI was sent is the stand-in's
 * reply (scripts/ci/b32-capture.cjs, `F15`), so the copied text is compared
 * with what the agent printed.
 *
 * The rows each recording puts where (both CLIs draw the reply the same way;
 * the second CLI's rows sit lower by the rows noted):
 *   Claude Code, 80:  prose 11-14, block 16-19, `!` 23-26, token 28-30
 *   Claude Code, 120: prose 12-14, block 16-19, `!` 23-24, token 26-27
 *   second CLI, 80:   prose 11-14, block 16-19, `!` 23-25, token 27-30
 *   second CLI, 120:  prose 14-16, block 18-21, `!` 25-26, token 28-30
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Terminal } from '@xterm/xterm'
import {
  smartCopy, oneLine, copySelection, copySelectionOneLine, selectedRows,
  CLAUDE_CODE_WRAP, SECOND_CLI_WRAP, type CopyRow, type CopyTerminal, type TuiWrap,
} from '../../../src/renderer/lib/smartCopy'

// The stand-in's reply (scripts/ci/b32-capture.cjs, F15 and REPLY_F15).
const PROSE = 'Get-ChildItem -Path C:\\b32\\prose\\logs -Recurse -Filter b32.log | Where-Object Length -gt 1048576 | Sort-Object -Property Length -Descending | Select-Object -First 20 -Property FullName,Length,LastWriteTime | Format-Table -AutoSize'
const BLOCK = 'Get-ChildItem -Path C:\\b32\\block\\logs -Recurse -Filter b32.log | Where-Object Length -gt 1048576 | Sort-Object -Property Length -Descending | Select-Object -First 20 -Property FullName,Length,LastWriteTime | Format-Table -AutoSize'
const BLOCK_TWO = 'Write-Output b32-block-line-two'
const BANG = '! git log --since=2026-12-01 --until=2026-12-08 --author=b32-capture --pretty=format:%h-%s --name-only --no-merges --max-count=40 -- src/renderer/components/TerminalView.tsx src/renderer/components/terminal b32-bang'
const TOKEN = `b32token-${'abcdefghij0123456789'.repeat(9)}-end`

const FIXTURES = resolve(__dirname, '../../fixtures/b32-capture')
const CLAUDE_80 = 'linux-x64/f15-claude-80.json'
const CLAUDE_120 = 'linux-x64/f15-claude-120.json'
const SECOND_80 = 'second-linux-pinned/f15-openai-80.json'
const SECOND_120 = 'second-linux-pinned/f15-openai-120.json'

interface Recording {
  cols: number
  rows: number
  chunks: { t: number; hex: string }[]
  events: { t: number; ev: string; label?: string; screen?: string }[]
}

const stubbed: Array<{ proto: object; key: string; was: PropertyDescriptor | undefined }> = []
function stub(proto: object, key: string, value: PropertyDescriptor): void {
  stubbed.push({ proto, key, was: Object.getOwnPropertyDescriptor(proto, key) })
  Object.defineProperty(proto, key, { configurable: true, ...value })
}
beforeAll(() => {
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => 9 * 32 })
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => 17 })
  stub(HTMLCanvasElement.prototype, 'getContext', { value: () => null, writable: true })
  if (!window.matchMedia) {
    stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true })
  }
})
afterAll(() => {
  for (const { proto, key, was } of stubbed.reverse()) {
    if (was) Object.defineProperty(proto, key, was)
    else delete (proto as Record<string, unknown>)[key]
  }
})

const opened: Terminal[] = []
afterEach(() => {
  for (const t of opened.splice(0)) t.dispose()
  document.body.innerHTML = ''
})

function newTerminal(cols: number, rows: number): Terminal {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const term = new Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true })
  term.open(host)
  opened.push(term)
  return term
}

const write = (term: Terminal, data: string | Uint8Array) => new Promise<void>((done) => term.write(data, done))

interface Replay { term: Terminal; top: number; screen: string[] }

const screenOf = (term: Terminal, rows: number): string[] => {
  const buf = term.buffer.active
  return Array.from({ length: rows }, (_, i) => buf.getLine(buf.baseY + i)?.translateToString(true) ?? '')
}

/** The recording replayed up to its `reply-drawn` mark: every chunk before
 *  the mark's time, then those of the mark's own millisecond one at a time
 *  until the screen is the one the run recorded there (the second CLI's
 *  answer to the Ctrl+C sent at the mark can share that millisecond). */
async function replay(file: string): Promise<Replay> {
  const rec = JSON.parse(readFileSync(resolve(FIXTURES, file), 'utf8')) as Recording
  const mark = rec.events.find((e) => e.label === 'reply-drawn')
  expect(mark?.screen, `${file} has no reply-drawn screen`).toBeTypeOf('string')
  const term = newTerminal(rec.cols, rec.rows)
  const bytes = (cs: Recording['chunks']) => new Uint8Array(Buffer.concat(cs.map((c) => Buffer.from(c.hex, 'hex'))))
  await write(term, bytes(rec.chunks.filter((c) => c.t < mark!.t)))
  for (const c of rec.chunks.filter((c) => c.t === mark!.t)) {
    if (screenOf(term, rec.rows).join('\n') === mark!.screen) break
    await write(term, bytes([c]))
  }
  const screen = screenOf(term, rec.rows)
  expect(screen.join('\n')).toBe(mark!.screen)
  return { term, top: term.buffer.active.baseY, screen }
}

/** Select from screen row `from[0]`, column `from[1]`, to row `to[0]`,
 *  column `to[1]` (not included), with xterm's own select(). */
function select(r: Replay, from: [number, number], to: [number, number]): void {
  const cols = r.term.cols
  r.term.select(from[1], r.top + from[0], (to[0] - from[0]) * cols + (to[1] - from[1]))
}

/** The column `text` starts at on screen row `row` (each of those rows is one
 *  cell a character up to there). */
function at(r: Replay, row: number, text: string): [number, number] {
  const col = r.screen[row].indexOf(text)
  expect(col, `"${text}" on row ${row}: ${r.screen[row]}`).toBeGreaterThanOrEqual(0)
  return [row, col]
}
const rowEnd = (r: Replay, row: number): [number, number] => [row, r.term.cols]

/** A row as a terminal of one cell a character holds it. */
function row(line: string, cols = 80, wrapped = false): CopyRow {
  return { cells: line.padEnd(cols, ' ').slice(0, cols).split(''), text: line, wrapped }
}

describe('smart copy from F15: a long command the CLI wrapped copies as the one line it printed', () => {
  const cases: Array<[string, string, TuiWrap, number, number]> = [
    ['Claude Code at 80 columns', CLAUDE_80, CLAUDE_CODE_WRAP, 11, 14],
    ['Claude Code at 120 columns', CLAUDE_120, CLAUDE_CODE_WRAP, 12, 14],
    ['the second CLI at 80 columns', SECOND_80, SECOND_CLI_WRAP, 11, 14],
    ['the second CLI at 120 columns', SECOND_120, SECOND_CLI_WRAP, 14, 16],
  ]
  for (const [name, file, wrap, first, last] of cases) {
    it(`a long PowerShell command in prose, ${name}`, async () => {
      const r = await replay(file)
      select(r, at(r, first, 'Get-ChildItem'), rowEnd(r, last))
      // Today's copy: the pieces, each with the CLI's indent.
      expect(r.term.getSelection().split('\n')).toHaveLength(last - first + 1)
      expect(copySelection(r.term, wrap)).toBe(PROSE)
    })
  }

  const bang: Array<[string, string, TuiWrap, number, number]> = [
    ['Claude Code at 80 columns', CLAUDE_80, CLAUDE_CODE_WRAP, 23, 26],
    ['Claude Code at 120 columns', CLAUDE_120, CLAUDE_CODE_WRAP, 23, 24],
    // Its second row ends after the `/` of src/renderer/ at column 79.
    ['the second CLI at 80 columns, broken after a mark', SECOND_80, SECOND_CLI_WRAP, 23, 25],
    ['the second CLI at 120 columns', SECOND_120, SECOND_CLI_WRAP, 25, 26],
  ]
  for (const [name, file, wrap, first, last] of bang) {
    it(`a \`!\` command, ${name}`, async () => {
      const r = await replay(file)
      select(r, at(r, first, '! git log'), rowEnd(r, last))
      expect(r.term.getSelection().split('\n')).toHaveLength(last - first + 1)
      expect(copySelection(r.term, wrap)).toBe(BANG)
    })
  }

  const token: Array<[string, string, TuiWrap, number, number]> = [
    ['Claude Code at 80 columns', CLAUDE_80, CLAUDE_CODE_WRAP, 28, 30],
    ['Claude Code at 120 columns', CLAUDE_120, CLAUDE_CODE_WRAP, 26, 27],
    // Its first row ends after the token's `-` at column 11.
    ['the second CLI at 80 columns, broken after a mark', SECOND_80, SECOND_CLI_WRAP, 27, 30],
    ['the second CLI at 120 columns, broken after a mark', SECOND_120, SECOND_CLI_WRAP, 28, 30],
  ]
  for (const [name, file, wrap, first, last] of token) {
    it(`one long token cut inside the word takes no space where it was cut, ${name}`, async () => {
      const r = await replay(file)
      select(r, at(r, first, 'b32token-'), rowEnd(r, last))
      expect(copySelection(r.term, wrap)).toBe(TOKEN)
    })
  }
})

describe('smart copy from F15: what stays as it is', () => {
  const reply = (block: string) => [
    `\u25cf Run this in PowerShell: ${PROSE}`, '', `  ${BLOCK}`, block, '', '  Or from the prompt:', '', `  ${BANG}`, '', `  ${TOKEN}`, '', '  b32-end-of-reply',
  ]

  it('the whole reply at 120 columns, Claude Code: a code block of several lines stays several lines, blank lines stay', async () => {
    const r = await replay(CLAUDE_120)
    select(r, [12, 0], rowEnd(r, 29))
    expect(copySelection(r.term, CLAUDE_CODE_WRAP).split('\n')).toEqual(reply(`  ${BLOCK_TWO}`))
  })

  it('the whole reply at 120 columns, the second CLI: the same', async () => {
    const r = await replay(SECOND_120)
    select(r, [14, 0], rowEnd(r, 32))
    expect(copySelection(r.term, SECOND_CLI_WRAP).split('\n')).toEqual(reply(`  ${BLOCK_TWO}`).map((l) => l.replace('\u25cf', '\u2022')))
  })

  it('a code block of several lines stays several lines at 120 columns, both CLIs', async () => {
    const a = await replay(CLAUDE_120)
    select(a, [16, 0], rowEnd(a, 19))
    expect(copySelection(a.term, CLAUDE_CODE_WRAP)).toBe(`  ${BLOCK}\n  ${BLOCK_TWO}`)
    const b = await replay(SECOND_120)
    select(b, [18, 0], rowEnd(b, 21))
    expect(copySelection(b.term, SECOND_CLI_WRAP)).toBe(`  ${BLOCK}\n  ${BLOCK_TWO}`)
  })

  it('a blank line stays: the prose command, the blank row, the code block', async () => {
    const r = await replay(CLAUDE_80)
    select(r, at(r, 11, 'Get-ChildItem'), rowEnd(r, 18))
    expect(copySelection(r.term, CLAUDE_CODE_WRAP)).toBe(`${PROSE}\n\n  ${BLOCK}`)
  })

  it('the limit, at 80 columns: the block\'s second line starts at the indent with a word too long for the gap its first line leaves, so it joins (the rows are the same as one line wrapped)', async () => {
    // Row 18 ends at column 76 and `Write-Output` is 12 cells: the screen
    // cannot tell this from one line wrapped. Pinned so a change to it is
    // seen; "Copy one line" and a wider window are the ways round.
    for (const [file, wrap] of [[CLAUDE_80, CLAUDE_CODE_WRAP], [SECOND_80, SECOND_CLI_WRAP]] as const) {
      const r = await replay(file)
      expect(r.screen[18].trimEnd()).toHaveLength(76)
      select(r, [16, 0], rowEnd(r, 19))
      expect(copySelection(r.term, wrap)).toBe(`  ${BLOCK} ${BLOCK_TWO}`)
    }
  })

  it('a long row followed by rows with no continuation indent stays apart: the rule under the reply and the prompt row', async () => {
    // Row 35 ends at column 78, row 36 is the rule (80 cells, no indent),
    // row 37 the prompt. Each next row's first word would not have fitted.
    const r = await replay(CLAUDE_80)
    select(r, [35, 0], rowEnd(r, 37))
    const raw = r.term.getSelection()
    expect(raw.split('\n')).toHaveLength(3)
    expect(copySelection(r.term, CLAUDE_CODE_WRAP)).toBe(raw)
  })

  it('a tab with no provider row copies as today: xterm\'s own text', async () => {
    const r = await replay(CLAUDE_80)
    select(r, at(r, 11, 'Get-ChildItem'), rowEnd(r, 14))
    const raw = r.term.getSelection()
    expect(raw).not.toBe(PROSE)
    expect(copySelection(r.term, undefined)).toBe(raw)
  })

  it('one row selected copies that row', async () => {
    const r = await replay(CLAUDE_80)
    select(r, at(r, 12, 'b32.log'), rowEnd(r, 12))
    expect(copySelection(r.term, CLAUDE_CODE_WRAP)).toBe(r.screen[12].trimEnd().slice(2))
  })
})

describe('"Copy one line": every selected line, trimmed, joined with single spaces, whatever the table says', () => {
  it('joins a code block of two lines into one', async () => {
    const r = await replay(CLAUDE_120)
    select(r, [16, 0], rowEnd(r, 19))
    expect(copySelectionOneLine(r.term)).toBe(`${BLOCK} ${BLOCK_TWO}`)
  })

  it('puts a space even where the CLI cut a word: the user\'s own choice', async () => {
    const r = await replay(CLAUDE_80)
    select(r, at(r, 28, 'b32token-'), rowEnd(r, 30))
    expect(copySelectionOneLine(r.term)).toBe([28, 29, 30].map((i) => r.screen[i].trim()).join(' '))
  })

  it('leaves blank lines out and takes the line breaks of any platform', () => {
    expect(oneLine('  a b\r\n\r\n  c  \n\nd')).toBe('a b c d')
    expect(oneLine('')).toBe('')
  })
})

describe('D53\'s two conditions, each needed', () => {
  it('condition 1: a short row followed by a row at the indent whose first word would have fitted stays apart', () => {
    const rows = [row('  Or from the prompt: run the command below, then the second one.'), row('  next')]
    expect(smartCopy(rows, 80, CLAUDE_CODE_WRAP)).toBe('  Or from the prompt: run the command below, then the second one.\n  next')
  })

  it('condition 2: a long line followed by a line that merely starts with a long word, with no continuation indent, stays two lines', () => {
    const first = 'Get-ChildItem -Path C:\\logs -Recurse | Where-Object Length -gt 1048576 | Sort-Ob'
    expect(first).toHaveLength(80)
    const rows = [row(first.slice(0, 78)), row('Select-Object -First 20')]
    expect(smartCopy(rows, 80, CLAUDE_CODE_WRAP)).toBe(`${first.slice(0, 78)}\nSelect-Object -First 20`)
    // The continuation indent is matched exactly: deeper is a line of its own.
    expect(smartCopy([row(first.slice(0, 78)), row('    Select-Object -First 20')], 80, CLAUDE_CODE_WRAP)).toBe(`${first.slice(0, 78)}\n    Select-Object -First 20`)
  })

  it('the wrap width is the terminal\'s width less the CLI\'s margin: a row the CLI broke at its margin, short of the edge, joins', () => {
    const margin2: TuiWrap = { margin: 2, indent: 2, breaksAfterMark: false }
    const head = `  ${'word '.repeat(14)}end-of-row-75`.slice(0, 75)
    expect(head.trimEnd()).toHaveLength(75)
    // `abc` would fit the bare 80 columns (75 + 1 + 3 = 79), not the 78 the CLI wraps at.
    expect(smartCopy([row(head), row('  abc def')], 80, margin2)).toBe(`${head} abc def`)
    expect(smartCopy([row(head), row('  abc def')], 80, CLAUDE_CODE_WRAP)).toBe(`${head}\n  abc def`)
  })
})

describe('where the joined rows meet', () => {
  it('a row filled to the width by a word that ended there keeps its space (F15: `-Filter` at column 80)', () => {
    const r1 = `\u25cf Run this in PowerShell: Get-ChildItem -Path C:\\b32\\prose\\logs -Recurse -Filter`
    expect(r1).toHaveLength(80)
    expect(smartCopy([row(r1), row('  b32.log | Where-Object')], 80, CLAUDE_CODE_WRAP)).toBe(`${r1} b32.log | Where-Object`)
  })

  it('a mark ends a cut word only right after a letter or a digit: a row ending in a bare `--` keeps its space', () => {
    const r1 = `  ${'a'.repeat(74)} --`
    expect(r1).toHaveLength(79)
    expect(smartCopy([row(r1), row('  src/x')], 80, SECOND_CLI_WRAP)).toBe(`${r1} src/x`)
    expect(smartCopy([row(`  ${'a'.repeat(74)} b-`), row('  src/x')], 80, SECOND_CLI_WRAP)).toBe(`  ${'a'.repeat(74)} b-src/x`)
  })

  it('a CLI that does not break after a mark joins a row ending in one with a space, when its next word did not fit', () => {
    expect(smartCopy([row(`  ${'a'.repeat(70)} src/`), row('  components/x')], 80, CLAUDE_CODE_WRAP)).toBe(`  ${'a'.repeat(70)} src/ components/x`)
  })

  it('trailing spaces of the first row and the indent of the next are dropped; a selection ending inside the indent adds nothing', () => {
    const r1 = `  ${'w '.repeat(36)}word `
    expect(smartCopy([row(r1), row('  more')], 80, CLAUDE_CODE_WRAP)).toBe(`${r1.trimEnd()} more`)
    expect(smartCopy([row(r1), { ...row('  more'), text: ' ' }], 80, CLAUDE_CODE_WRAP)).toBe(r1.trimEnd())
  })

  it('xterm\'s own wrapped rows are one line, as xterm copies them, and never take the CLI\'s join', () => {
    const rows = [row('x'.repeat(80)), row('  y', 80, true), row('  z')]
    expect(smartCopy(rows, 80, CLAUDE_CODE_WRAP)).toBe(`${'x'.repeat(80)}  y\n  z`)
    expect(smartCopy(rows, 80, undefined)).toBe(`${'x'.repeat(80)}  y\n  z`)
  })
})

describe('the reader', () => {
  it('reads exactly what xterm\'s own copy reads, for selections that start and end inside rows', async () => {
    for (const file of [CLAUDE_80, CLAUDE_120, SECOND_80, SECOND_120]) {
      const r = await replay(file)
      for (const [from, to] of [[[11, 5], [14, 9]], [[16, 0], [19, 3]], [[0, 3], [39, 7]], [[23, 40], [23, 60]], [[20, 0], [22, 0]]] as Array<[[number, number], [number, number]]>) {
        select(r, from, to)
        const rows = selectedRows(r.term)
        expect(rows).not.toBeNull()
        expect(smartCopy(rows!, r.term.cols, undefined), `${file} ${from} ${to}`).toBe(r.term.getSelection())
      }
    }
  })

  it('counts cells, not characters: a wide character takes two', async () => {
    const term = newTerminal(80, 6)
    // 39 two-cell characters fill a row of 80 after the indent; the CLI went
    // on with the rest of the same text on the next row.
    await write(term, `  ${'\u4e2d'.repeat(39)}\r\n  \u6587\u5b57\r\n`)
    term.selectLines(0, 1)
    const rows = selectedRows(term)!
    expect(rows[0].cells.filter((c) => c === '')).toHaveLength(39)
    expect(copySelection(term, CLAUDE_CODE_WRAP)).toBe(`  ${'\u4e2d'.repeat(39)}\u6587\u5b57`)
  })

  it('a long line xterm wrapped itself (a shell\'s) copies as xterm copies it', async () => {
    const term = newTerminal(80, 6)
    await write(term, `PS C:\\> ${'x'.repeat(100)}\r\n  next\r\n`)
    term.selectLines(0, 2)
    expect(term.buffer.active.getLine(1)?.isWrapped).toBe(true)
    expect(copySelection(term, CLAUDE_CODE_WRAP)).toBe(term.getSelection())
  })

  function fake(lines: string[], selection: string, wrapped: boolean[] = []): CopyTerminal {
    return {
      cols: 80,
      buffer: {
        active: {
          getLine: (y: number) => (y < lines.length ? {
            isWrapped: !!wrapped[y],
            translateToString: (trim?: boolean, from = 0, to?: number) => {
              const s = lines[y].padEnd(80, ' ').slice(from, to ?? 80)
              return trim ? s.trimEnd() : s
            },
            getCell: (x: number) => ({ getChars: () => (lines[y][x] ?? ''), getWidth: () => 1 }),
          } : undefined),
        },
      },
      getSelection: () => selection,
      getSelectionPosition: () => ({ start: { x: 0, y: 0 }, end: { x: 80, y: lines.length - 1 } }),
    }
  }

  it('keeps the line break xterm\'s own copy uses (\\r\\n on Windows)', () => {
    const lines = [`  ${'a '.repeat(38)}ab`, '  cd', '', '  e']
    expect(copySelection(fake(lines, lines.join('\r\n')), CLAUDE_CODE_WRAP)).toBe(`  ${'a '.repeat(38)}ab cd\r\n\r\n  e`)
    expect(copySelection(fake(lines, lines.join('\n')), CLAUDE_CODE_WRAP)).toBe(`  ${'a '.repeat(38)}ab cd\n\n  e`)
  })

  it('gives xterm\'s own text when the rows read are not what xterm copies (a column selection, say)', () => {
    const lines = [`  ${'a '.repeat(38)}ab`, '  cd']
    expect(copySelection(fake(lines, 'a a\ncd'), CLAUDE_CODE_WRAP)).toBe('a a\ncd')
    expect(copySelection(fake(lines, ''), CLAUDE_CODE_WRAP)).toBe('')
    const gone: CopyTerminal = { ...fake(lines, 'x'), getSelectionPosition: () => undefined }
    expect(copySelection(gone, CLAUDE_CODE_WRAP)).toBe('x')
  })
})
