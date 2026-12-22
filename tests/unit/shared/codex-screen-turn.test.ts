// 2.1.3-beta.42 (#853, #851): what the reader reads of Codex's screen while a
// turn runs, so the app can type into a working Codex and confirm what it
// typed.
//
//  - A footer wrapped between the folder and the thread's title, as the
//    conformance job recorded it (Codex 0.179.0 on macOS, 120 columns): the
//    folder fills row one, and the title starts row two with its dot.
//  - `working`: a busy screen also says whether its composer stands on the
//    footer, and the three readers that confirm a typed text take a screen
//    with a turn running: its status row, its title's spinner and its queue
//    hint are what a turn draws, not something in the way.
//  - The question Codex asks before it gives full access is a question:
//    nothing is typed into it.
//
// The turn screens are the last screen of probe P19's queue-hint recordings
// (helper/fixtures/screens/), where a draft was typed while a reply streamed.
// A command and a paste placeholder typed then are built from them by the
// composer row's text, since no recording holds one.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  readCodexScreen, codexComposerDraft, codexComposerRows, codexCommandTyped, codexTextTyped, codexPastedContentShown, type ScreenLine,
} from '../../../src/shared/codex-screen'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const ARROW = String.fromCharCode(0x2190)
const RULE = String.fromCharCode(0x2500).repeat(120)
const W = 120
const plain = (text: string): ScreenLine => ({ text, typed: text, inverse: '', width: W, end: text.length })
const EMPTY: ScreenLine = { text: `${P} Ask Codex to do anything`, typed: P, inverse: '', width: W, end: 26 }

const FOLDER = '/private/var/folders/td/609dj45d7gl546wl1mn7dsbh0000gn/T/ccc-vitest-0d9a1e3d-z2gmmp/ccc-f6-UiPBAu/work'
const FOOTER_ONE = plain(`  GPT-5.5 high ${DOT} ${FOLDER}`)
const TITLE = 'p11 probe ann-plain-lf-1 first line second line'
const HINT = plain(`  ${ARROW} for agents ${DOT} ? for shortcuts`)
/** The recorded screen, its composer row given. */
const recorded = (composer: ScreenLine, one: ScreenLine = FOOTER_ONE, two: ScreenLine = plain(`  ${DOT} ${TITLE}`)): ScreenLine[] =>
  [plain(`${String.fromCharCode(0x2022)} Model changed to gpt-5.5 high for this session only`), plain(RULE), composer, plain(RULE), one, two, HINT]

describe('a footer wrapped between the folder and the title', () => {
  it('reads ready, with an empty composer of one row', () => {
    const screen = recorded(EMPTY)
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerDraft(screen)).toBe('')
    expect(codexComposerRows(screen)).toBe(1)
  })

  it('confirms a text typed over it (Codex hides its hint row once a text is typed)', () => {
    const typed = (composer: ScreenLine) => recorded(composer).slice(0, -1)
    expect(codexTextTyped(typed(plain(`${P} carry on please`)), 'carry on please')).toBe(true)
    expect(codexCommandTyped(typed(plain(`${P} /model`)), '/model')).toBe(true)
  })

  it('refuses a second row where the first had room for the dot', () => {
    const short = plain(`  GPT-5.5 high ${DOT} /tmp/work`)
    expect(readCodexScreen(recorded(EMPTY, short), null, { title: 'work' }).screen).toBe('unrecognised')
  })
})

function lastScreen(name: string): { lines: ScreenLine[]; title: string | null } {
  const rows = JSON.parse(readFileSync(resolve(__dirname, `../../../helper/fixtures/screens/${name}.rows.json`), 'utf-8')) as { title: string | null; screens: Array<{ lines: ScreenLine[] }> }
  return { lines: rows.screens[rows.screens.length - 1].lines, title: rows.title }
}
const DRAFT = 'p19 queued draft'
/** The recording with its draft's row holding `text` instead. */
const holding = (lines: ScreenLine[], text: string): ScreenLine[] =>
  lines.map((l) => (l.text === `${P} ${DRAFT}` ? { ...l, text: `${P} ${text}`, typed: `${P} ${text}`, end: text.length + 2 } : l))

describe.each([
  'codex-windows-bundled-queue-hint', 'codex-macos-queue-hint', 'codex170-macos-queue-hint', 'codex170-windows-bundled-queue-hint',
])('a turn running, a draft typed (%s)', (name) => {
  const { lines, title } = lastScreen(name)

  it('reads busy, and says the composer stands on the footer only when asked', () => {
    expect(readCodexScreen(lines, null, { title })).toEqual({ screen: 'busy', text: DRAFT })
    expect(readCodexScreen(lines, null, { title, working: true })).toMatchObject({ screen: 'busy', text: DRAFT })
  })

  it('confirms the typed text only when a turn may run', () => {
    expect(codexTextTyped(lines, DRAFT, null, title)).toBe(false)
    expect(codexTextTyped(lines, DRAFT, null, title, { working: true })).toBe(true)
    expect(codexTextTyped(lines, `${DRAFT} and more`, null, title, { working: true })).toBe(false)
  })

  it('confirms a command and a paste placeholder the same way', () => {
    const command = holding(lines, '/compact')
    expect(codexCommandTyped(command, '/compact', null, title)).toBe(false)
    expect(codexCommandTyped(command, '/compact', null, title, { working: true })).toBe(true)
    const pasted = holding(lines, '[Pasted Content 1200 chars]')
    expect(codexPastedContentShown(pasted, 1200, null, title)).toBe(false)
    expect(codexPastedContentShown(pasted, 1200, null, title, { working: true })).toBe(true)
  })

  it('confirms nothing while a question is up', () => {
    const asked = [plain('Would you like to run the following command?'), ...holding(lines, '/compact')]
    expect(codexCommandTyped(asked, '/compact', null, title, { working: true })).toBe(false)
    expect(codexTextTyped(asked, '/compact', null, title, { working: true })).toBe(false)
  })
})

describe('a busy screen, when asked whether the composer stands on the footer', () => {
  it('says so for the composer row, and not where the footer is further down', () => {
    const { lines, title } = lastScreen('codex-windows-bundled-queue-hint')
    expect(readCodexScreen(lines, null, { title, working: true })).toEqual({ screen: 'busy', text: DRAFT, composer: true })
    const at = lines.findIndex((l) => l.text === `${P} ${DRAFT}`)
    const wrapped = [...lines.slice(0, at + 1), plain('  and a second row of the draft'), ...lines.slice(at + 1)]
    expect(readCodexScreen(wrapped, null, { title, working: true })).toEqual({ screen: 'busy', text: DRAFT, composer: false })
  })
})

describe('the question before full access', () => {
  it('is a question: nothing is typed or confirmed over it', () => {
    const screen = [plain('  Enable full access?'), plain(`${P} 1. Yes, continue anyway`), plain('  2. Go back')]
    expect(readCodexScreen(screen)).toEqual({ screen: 'blocked', text: '' })
    expect(codexCommandTyped([plain('  Enable full access?'), ...recorded(plain(`${P} /model`))], '/model')).toBe(false)
  })
})
