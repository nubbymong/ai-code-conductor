// @vitest-environment jsdom
// #857: the commands Codex keeps running in the background count for the close,
// quit and restart warnings. Codex says their number on its own line (codex-rs
// tui/src/bottom_pane/unified_exec_footer.rs, the same at 0.153.4, 0.155.1,
// 0.177.1 and 0.179.0): under its prompt's status area as a dim row of its own,
// "  N background terminals running · /ps to view · /stop to close", or, while
// a turn runs, inside the status row. Read by its descriptor
// (backgroundTasksOnScreen), so the one reader (lib/sessionSign.ts) counts them
// as it counts Claude Code's. A wrong number is worse than none: a sentence of
// the conversation with the same words never counts, and a narrow pane that
// cuts or wraps the line gives the number it still shows, or none.
import { describe, it, expect } from 'vitest'
import { codexBackgroundTerminals, codexRunningOnScreen, type ScreenLine } from '../../../src/shared/codex-screen'
import { stateChipWords } from '../../../src/renderer/lib/restartControl'

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { signOf } = await import('../../../src/renderer/lib/sessionSign')
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const BULLET = String.fromCharCode(0x2022)
const P = String.fromCharCode(0x203a)
const RULE = String.fromCharCode(0x2500)
const ELLIPSIS = String.fromCharCode(0x2026)
const HOOK = String.fromCharCode(0x21b3)
const ELBOW = String.fromCharCode(0x2514)

/** A row in normal weight: every cell typed. */
const plain = (text: string, width = 100): ScreenLine => ({ text, typed: text.trimEnd(), width, end: text.trimEnd().length })
/** A wholly dim row. */
const dim = (text: string, width = 100): ScreenLine => ({ text, typed: '', width, end: text.length })
/** The line Codex draws while nothing runs (its footer, dim, cut at the pane's width). */
const summary = (n: number) => `${n} background terminal${n === 1 ? '' : 's'} running ${DOT} /ps to view ${DOT} /stop to close`
const idle = (n: number, width = 100): ScreenLine => dim(`  ${summary(n)}`.slice(0, width).trimEnd(), width)
/** The status row while a turn runs: the header and the interrupt key typed, the rest dim. */
const status = (n: number, elapsed = '12s', width = 120, key = true): ScreenLine => {
  const interrupt = key ? ` ${BULLET} esc to interrupt` : ''
  const full = `${BULLET} Working (${elapsed}${interrupt}) ${DOT} ${summary(n)}`
  const head = `${BULLET} Working`
  const typed = key ? head.padEnd(full.indexOf('esc')) + 'esc' : head
  return { text: full, typed, width, end: full.length }
}
/** The bare status row: a turn runs and no background terminal does. */
const bareStatus: ScreenLine = { text: `${BULLET} Working (3s ${BULLET} esc to interrupt)`, typed: `${BULLET} Working`, width: 100, end: 30 }

const composer = [{ text: `${P} Ask Codex to do anything`, typed: P, width: 100, end: 26 }, plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)]
/** A screen: the rows above the composer, then the composer and Codex's row under it. */
const screen = (...above: ScreenLine[]): ScreenLine[] => [plain(`${BULLET} Done.`), ...above, plain(''), ...composer]

const count = (lines: ScreenLine[]) => codexBackgroundTerminals(lines)

describe('the idle line under Codex\'s status area', () => {
  it('counts one and several', () => {
    expect(count(screen(idle(1)))).toBe(1)
    expect(count(screen(idle(3)))).toBe(3)
    expect(count(screen(idle(12)))).toBe(12)
  })

  it('counts where the composer is drawn between two rules, and under the rows Codex draws above it', () => {
    const rules = [plain(RULE.repeat(100)), composer[0], plain(RULE.repeat(100)), composer[1]]
    expect(count([plain(`${BULLET} Done.`), idle(2), plain(''), ...rules])).toBe(2)
    expect(count(screen(idle(2), plain(''), plain('  ! Approval needed in Robie [explorer]'), plain('    /subagents to review requests')))).toBe(2)
    expect(count(screen(idle(1), plain(''), plain('  ? 1 question'), plain('    shift + tab to answer')))).toBe(1)
    expect(count(screen(idle(1), plain('  [Image #1]')))).toBe(1)
  })
})

describe('the status row while a turn runs', () => {
  it('counts the terminals it names, at every elapsed form, with the interrupt key or without', () => {
    expect(count(screen(status(1)))).toBe(1)
    expect(count(screen(status(4, '1m 05s')))).toBe(4)
    expect(count(screen(status(2, '1h 02m 05s')))).toBe(2)
    expect(count(screen(status(2, '0s', 120, false)))).toBe(2)
  })

  it('counts under the previews of what waits to be sent, and the tip row', () => {
    const preview = [
      plain(''),
      plain(`${BULLET} Messages to be submitted after next tool call (press esc to interrupt and send`),
      plain('  immediately)'),
      plain(`  ${HOOK} also run the tests`),
      plain('    and the lint'),
      plain(`    ${ELLIPSIS}`),
      plain(`${BULLET} Queued follow-up inputs`),
      plain(`  ${HOOK} then open the page`),
      plain('    shift + left edit last queued message'),
    ]
    expect(count(screen(status(1), ...preview))).toBe(1)
    expect(count(screen(status(1), dim(`  ${ELBOW} running cargo test`), dim('    with all features')))).toBe(1)
    expect(count(screen(status(1), dim(`  ${ELBOW} Tip: press ? for shortcuts`)))).toBe(1)
  })

  it('counts under the header Codex shows while it waits for one, which holds the same words', () => {
    const full = `${BULLET} Waiting for background terminal (3s ${BULLET} esc to interrupt) ${DOT} ${summary(1)}`
    const typed = `${BULLET} Waiting for background terminal`.padEnd(full.indexOf('esc')) + 'esc'
    expect(count(screen({ text: full, typed, width: 120, end: full.length }, dim(`  ${ELBOW} cargo test`)))).toBe(1)
  })

  it('a turn with no background terminal counts none', () => {
    expect(count(screen(bareStatus))).toBe(0)
  })
})

describe('a sentence of the conversation that holds the same words never counts', () => {
  it('normal text: a reply\'s first line, its next lines, and what you typed', () => {
    expect(count(screen(plain(`${BULLET} ${summary(1)}`)))).toBe(0)
    expect(count(screen(plain(`${BULLET} I left it running:`), plain(`  ${summary(1)}`)))).toBe(0)
    expect(count(screen(plain(`  ${summary(2)}`)))).toBe(0)
    expect(count(screen(plain(`${P} there are 2 background terminals running`)))).toBe(0)
    expect(count(screen(plain(`${BULLET} Working (3s ${BULLET} esc to interrupt) ${DOT} 1 background terminal running`)))).toBe(0)
  })

  it('dim text that is not the line itself: a thought about it, and one above the reply it came before', () => {
    expect(count(screen(dim(`  I see 1 background terminal running in the log.`)))).toBe(0)
    expect(count(screen(dim(`  1 background terminal running`)))).toBe(0)
    expect(count(screen(idle(1), plain(`${BULLET} Done.`)))).toBe(0)
  })
})

describe('a dim row is Codex\'s line only when what it says from the number on is Codex\'s own summary', () => {
  it('a dim row that ends another way counts none: other words after the number, a quoted start of a status row', () => {
    expect(count(screen(dim(`Report (3s) ${DOT} 7 background terminal errors`)))).toBe(0)
    expect(count(screen(dim(`${BULLET} Working (3s ${BULLET} esc to interrupt) ${DOT} 2 background terminals running`)))).toBe(0)
  })

  it('a dim row cut with an ellipsis that is not the start of Codex\'s summary counts none', () => {
    expect(count(screen(dim(`Report (3s) ${DOT} 7 background terminal err${ELLIPSIS}`)))).toBe(0)
  })

  it('a number that is not dim is somebody\'s: none, in the status row and on the line of its own', () => {
    const typedRow = `${BULLET} Working (3s) ${DOT} ${summary(7)}`
    expect(count(screen({ text: typedRow, typed: typedRow.slice(0, typedRow.indexOf('7') + 1), width: 120, end: typedRow.length }))).toBe(0)
    expect(count(screen({ text: `  ${summary(7)}`, typed: '  7', width: 100, end: summary(7).length + 2 }))).toBe(0)
  })

  it('a hook\'s message after the summary in the status row does not hide the number', () => {
    const s = status(2)
    const text = `${s.text} ${DOT} Checking the policy`
    expect(count(screen({ ...s, text, end: text.length }))).toBe(2)
  })

  it('a hook\'s message that itself holds an elapsed time and the same words does not give its number', () => {
    const s = status(2)
    const text = `${s.text} ${DOT} (3s) ${DOT} ${summary(7)}`
    expect(count(screen({ ...s, text, width: 200, end: text.length }))).toBe(2)
  })
})

describe('the model offer Codex 0.179.0 draws above its composer on a resumed conversation', () => {
  const offer = plain(`${String.fromCharCode(0x2736)} GPT-6.1 ${DOT} Try in this thread`)

  it('does not hide the line above it, or the status row', () => {
    expect(count(screen(idle(2), offer))).toBe(2)
    expect(count(screen(status(1), offer))).toBe(1)
    expect(count(screen(idle(3), plain(''), offer))).toBe(3)
  })

  it('is not a line of its own: with nothing above it, none', () => {
    expect(count(screen(offer))).toBe(0)
  })
})

describe('a narrow pane gives the number it still shows, or none', () => {
  it('the idle line cut at the edge', () => {
    expect(count(screen(idle(12, 30)))).toBe(12)
    expect(count(screen(idle(1, 24)))).toBe(1)
    for (const width of [3, 4, 8, 16]) expect(count(screen(idle(12, width))), `width ${width}`).toBe(0)
  })

  it('the idle line wrapped onto two rows: none, never the digits of the second row', () => {
    expect(count(screen(dim('  1 background terminals running · /ps to', 40), dim('view · /stop to close', 40)))).toBe(0)
    expect(count(screen(dim('  1', 3), dim('2 background terminals running · /ps', 40)))).toBe(0)
  })

  it('the status row truncated with an ellipsis', () => {
    const cutAt = (s: ScreenLine, n: number): ScreenLine => ({ text: `${s.text.slice(0, n - 1)}${ELLIPSIS}`, typed: s.typed, width: n, end: n })
    const full = status(3)
    expect(count(screen(cutAt(full, full.text.indexOf('/ps') + 1)))).toBe(3)
    expect(count(screen(cutAt(full, full.text.indexOf('background') + 5)))).toBe(0)
    expect(count(screen(cutAt(full, full.text.indexOf(' 3 ') + 2)))).toBe(0)
  })
})

describe('no composer, no screen', () => {
  it('counts nothing', () => {
    expect(codexBackgroundTerminals(null)).toBe(0)
    expect(codexBackgroundTerminals(undefined)).toBe(0)
    expect(codexBackgroundTerminals([])).toBe(0)
    expect(count([plain('Would you like to run the following command?'), idle(1), plain('  Press enter to confirm')])).toBe(0)
  })
})

describe('the warnings\' one reader (signOf), for a Codex tab', () => {
  const codexTab = { provider: 'codex' as const }
  const NONE = { title: null, moving: false }

  it('says the background terminals as it says Claude Code\'s background tasks', () => {
    const sign = signOf(codexTab, { ...NONE, lines: screen(idle(2)) })
    expect(sign).toMatchObject({ kind: 'live', working: false, background: 2, screen: true })
    expect(stateChipWords(false, 2)).toBe('idle + 2 background tasks')
  })

  it('a turn running is working, with its count beside it', () => {
    expect(signOf(codexTab, { ...NONE, lines: screen(status(1)) })).toMatchObject({ kind: 'live', working: true, background: 1 })
  })

  it('Claude Code\'s words on a Codex screen are not Codex\'s line', () => {
    expect(signOf(codexTab, { ...NONE, lines: screen(plain('  ? for shortcuts   2 background tasks')) })).toMatchObject({ background: 0 })
  })
})

describe('a pane too narrow for the line', () => {
  /** The composer and Codex's row under it, at `width` columns. */
  const narrow = (width: number, ...above: ScreenLine[]): ScreenLine[] => [
    plain(`${BULLET} Done.`, width), ...above, plain('', width),
    { text: `${P} Ask Codex to do`.slice(0, width), typed: P, width, end: width - 1 },
    plain(`  gpt-5.5 ${DOT} C:\\dev`.slice(0, width), width),
  ]

  it('says nothing of the terminals where their line is cut too short to read: a count held stands', () => {
    for (const width of [20, 16, 8]) {
      expect(codexRunningOnScreen(narrow(width, idle(2, width))), `${width} columns`).toEqual({ agents: null, shells: null, watchers: null, total: 0 })
    }
  })

  it('and while a turn runs, where the status row is cut before the number is whole', () => {
    for (const text of [`${BULLET} Working (12s ${BULLET} esc to inte${ELLIPSIS}`, `${BULLET} Working (12s) ${DOT} 2 backgr${ELLIPSIS}`, `${BULLET} Working (12s) ${DOT}${ELLIPSIS}`]) {
      const row: ScreenLine = { text, typed: `${BULLET} Working`, width: text.length, end: text.length }
      expect(codexRunningOnScreen(narrow(40, row))?.shells, text).toBeNull()
    }
  })

  it('still says none where the pane is wide and no line is there', () => {
    expect(codexRunningOnScreen(screen())?.shells).toBe(0)
    expect(codexRunningOnScreen(narrow(20))?.shells).toBe(0)
  })
})
