// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the app's reading
// of Claude Code's screen (src/shared/claude-screen.ts) is unaffected by what
// the Ask Conductor mod draws: the AICC mark and its lines in place of the
// welcome, the band above the prompt box (every width step), the "Ask
// Conductor" placeholder and the "Conducting" spinner word. The rows are the
// mod's own output (mod/view.mjs), laid out as Claude Code lays them.
import { describe, it, expect } from 'vitest'
import { readClaudeScreen, readClaudeScreenWhy } from '../../../src/shared/claude-screen'
import * as view from '../../../src/main/ask-conductor/mod/view.mjs'
import type { Row } from './claude-screens'

const POINTER = '❯'
const NB = ' '
const H = '─'
const plain = (text: string): Row => ({ text, typed: text })
const dim = (text: string): Row => ({ text, typed: '' })
const rule = (width: number): Row => plain(H.repeat(width))
const STATUS = plain('  Opus 5.5 | demo@main | 5h 12% | v2.1.341')
const SHORTCUTS = plain('  ? for shortcuts')

/** The mark as the terminal shows it: its cells' characters, row by row. */
function markRows(): string[] {
  const bytes = Buffer.from(view.MARK_CELLS, 'base64')
  const rows: string[] = []
  for (let r = 0; r < view.MARK_ROWS; r++) {
    let s = ''
    for (let c = 0; c < view.MARK_COLUMNS; c++) s += String.fromCodePoint(bytes.readUInt32LE((r * view.MARK_COLUMNS + c) * 12))
    rows.push(s)
  }
  return rows
}

/** The welcome as the mod draws it: one column of padding, the mark, two
 *  columns, then the lines beside it from its second row. */
function welcome(): Row[] {
  const side = view.welcomeLines({ version: '2.1.341', model: 'Opus 5.5', plan: 'Claude Max' }, '2.1.3-beta.34').map((r: Parameters<typeof view.rowText>[0]) => view.rowText(r))
  return [...markRows().map((m, i) => plain(` ${m}  ${i >= 1 && i <= side.length ? side[i - 1] : ''}`.trimEnd())), plain('')]
}

function state(need: boolean) {
  return view.stateOf({
    ok: true, live: true,
    machines: [
      { name: 'This computer', state: 'ready', helper: 'healthy', sessions: [] },
      { name: 'box', state: 'reachable', helper: need ? 'needs-check' : 'healthy', sessions: [] },
    ],
    accounts: [{ name: 'a', weekly: 20 }, { name: 'b', weekly: 60 }, { name: 'c', weekly: 95 }],
  })
}

/** The band's rows for a terminal `cols` wide: the mod's text, with the
 *  engine's [-] at the first row's right end. */
function band(cols: number, need: boolean): Row[] {
  const rows = (view.bandRows(state(need), cols, true) ?? []).map((r: Parameters<typeof view.rowText>[0]) => view.rowText(r))
  return rows.map((t: string, i: number) => plain(i === 0 ? `${t.padEnd(cols - view.ENGINE_CELLS)}  [-]` : t))
}

/** The empty prompt with the mod's placeholder: the cursor block on its first
 *  character, the rest dim (as Claude Code draws a placeholder). */
const placeholder = (): Row => {
  const text = `${POINTER}${NB}${view.PLACEHOLDER}`
  return { text, typed: `${POINTER}${NB}${view.PLACEHOLDER.charAt(0)}`, inverse: `  ${view.PLACEHOLDER.charAt(0)}` }
}

const WIDTHS = [120, 106, 86, 77, 69, 56, 44]

describe('the screen reader is unaffected by the Ask Conductor mod', () => {
  it.each(WIDTHS.flatMap((cols) => [[cols, false], [cols, true]] as const))('%i columns (a helper needing a check: %s): the new session\'s empty prompt reads ready and empty', (cols, need) => {
    const screen = [...welcome(), ...band(cols, need), rule(cols), placeholder(), rule(cols), SHORTCUTS]
    expect(readClaudeScreen(screen)).toEqual({ screen: 'ready', text: '' })
    // The same with no placeholder drawn (a terminal not focused draws none).
    const bare = [...welcome(), ...band(cols, need), rule(cols), plain(POINTER), rule(cols), SHORTCUTS, plain('')]
    expect(readClaudeScreen(bare)).toEqual({ screen: 'ready', text: '' })
  })

  it.each(WIDTHS)('%i columns: a running turn with the Conducting spinner reads busy', (cols) => {
    const screen = [
      plain(`${POINTER} which machines are online?`), plain(''),
      plain(`✻ ${view.SPINNER_WORD}… (4s · esc to interrupt)`), plain(''),
      ...band(cols, true), rule(cols), dim(POINTER), rule(cols), STATUS,
    ]
    expect(readClaudeScreen(screen).screen).toBe('busy')
  })

  // The busy rules read only next to the prompt box (a retry's "attempt N/M",
  // a wait for background agents): the band's rows are passed over, so the
  // status row the band pushes up is still read. With no "esc to interrupt"
  // on screen and the pointer drawn, these words are all that say busy.
  const NEAR = [
    plain('  ⎿  API Error (overloaded) · Retrying in 4 seconds… (attempt 2/10)'),
    plain('  ⎿  Waiting for 1 background agent to finish'),
  ]
  const ready = (cols: number) => [rule(cols), plain(POINTER), rule(cols), STATUS]

  it.each(WIDTHS.flatMap((cols) => [[cols, false], [cols, true]] as const))('%i columns (a helper needing a check: %s): a retry or a wait for background agents under the band reads busy', (cols, need) => {
    for (const status of NEAR) {
      // Without the band, as the reader always read it; with the band, the same.
      expect(readClaudeScreen([plain('● done'), plain(''), status, plain(''), ...ready(cols)]).screen, status.text).toBe('busy')
      expect(readClaudeScreen([plain('● done'), plain(''), status, plain(''), ...band(cols, need), ...ready(cols)]).screen, status.text).toBe('busy')
    }
  })

  it('a status row wrapped onto a second row, its words on the first, under a one-row and a two-row band: busy', () => {
    const wrapped = [plain('  ⎿  API Error (overloaded) · Retrying in 4 seconds… (attempt 2/10) · the'), plain('     request is sent again')]
    for (const [cols, need] of [[106, true], [86, false], [77, true], [69, false]] as const) {
      expect(band(cols, need).length, String(cols)).toBe(cols >= (need ? 84 : 67) ? 1 : 2)
      expect(readClaudeScreen([plain('● done'), ...wrapped, plain(''), ...band(cols, need), ...ready(cols)]).screen, String(cols)).toBe('busy')
    }
  })

  it('the rows passed over are the band\'s alone: the window is three rows of the screen\'s own, as before', () => {
    // Older words further up are a command's output, not a turn running.
    const screen = [plain('  attempt 2/10 was logged'), plain('● One'), plain('● Two'), plain(''), ...band(69, true), ...ready(69)]
    expect(band(69, true)).toHaveLength(2)
    expect(readClaudeScreen(screen)).toEqual({ screen: 'ready', text: '' })
    // Rows led as the band's are passed over two at most (the band's own
    // height): four of them leave the older words outside the window.
    const quotes = [plain('  attempt 2/10 was logged'), plain('▎ one'), plain('▎ two'), plain('▎ three'), plain('▎ four'), plain(''), ...ready(69)]
    expect(readClaudeScreen(quotes)).toEqual({ screen: 'ready', text: '' })
  })

  it('typed text after the band reads as typed', () => {
    const screen = [...welcome(), ...band(106, true), rule(106), plain(`${POINTER}${NB}hello`), rule(106), SHORTCUTS]
    expect(readClaudeScreen(screen)).toEqual({ screen: 'ready', text: 'hello' })
  })

  it('the band adds no reason for "not ready": the reading\'s footer is the shortcuts row alone', () => {
    const screen = [...welcome(), ...band(86, true), rule(86), placeholder(), rule(86), SHORTCUTS]
    const read = readClaudeScreenWhy(screen)
    expect(read.screen).toBe('ready')
    expect(read.footerRows).toBe(1)
  })
})
