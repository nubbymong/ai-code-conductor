// 2.1.3-beta.42, lane MACP41 stage 3: a spinner title that a session left standing.
//
// What the live runs showed (the Windows legs of the picture check, run 50574675586 on arm64 and run 50587885101 on
// x64): a Codex session idle at its empty composer, its answer "ok" above it, read as busy for as long as the check
// waited, because its window title was a spinner frame. The x64 run kept the stream's titles: the turn's own spinner
// frames, the title reset to the folder's name at the turn's end, and then one more spinner frame after it, with no
// output of any kind for the 366 seconds that followed. A title that starts with a braille spinner is Codex's busy sign
// while a reply streams (codexTitleBusy, 2.1.3-beta.13 B2), so the one stale frame held the session busy for good.
//
// The rule: a title counts as the busy sign only while the session keeps SETTING its title. A turn that runs sets it again
// every few hundred milliseconds (its spinner); a frame left standing is never set again. `codexTitleStanding(title, sinceSetMs)`
// is the title the reader is given: the title, or none once CODEX_TITLE_STALE_MS has passed since a title was set. (The first
// version of the rule counted from the last output of any kind, which the screen Codex draws after the app's own key undid:
// tests/unit/main/codex-held-screen.test.ts section 7.) Not checked here: the clock itself (tests/unit/shared/codex-title-watch.test.ts),
// and where each caller gets it (tests/unit/main/codex-held-screen.test.ts for the app's door;
// tests/unit/scripts/remote-helper-e2e-job.test.ts for the live check).
import { describe, it, expect } from 'vitest'
import { codexTitleStanding, createCodexTitleWatch, CODEX_TITLE_STALE_MS, CODEX_TITLE_LONE_MS, codexTitleBusy, readCodexScreen, type ScreenLine } from '../../../src/shared/codex-screen'
import { CLIPBOARD_READY_WAIT_MS } from '../../../src/main/session-input'
import { codexImagePlaceholderShown } from '../../../src/shared/codex-image-screen'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const spin = (code: number, rest: string): string => `${String.fromCharCode(code)}${rest}`
const plain = (text: string): ScreenLine => ({ text, typed: text })
const FOLDER = 'project'
const FOOTER = plain(`  gpt-5.5 default ${DOT} ~\\${FOLDER}`)
/** Codex idle at its empty composer: the answer above it, the placeholder, the footer. */
const IDLE: ScreenLine[] = [
  plain(`${String.fromCharCode(0x2022)} ok`), plain(''),
  { text: `${P} Ask Codex to do anything`, typed: P },
  plain(''), FOOTER, plain('  ? for shortcuts'),
]

/** The last titles of run 50587885101's Windows x64 stream, as the check wrote them (a spinner frame as its code point). */
const STREAM_END = [
  `${String.fromCharCode(0x2826)} ${FOLDER}`,
  `${spin(0x2826, ' ')}${spin(0x2826, ` | ${FOLDER}`)}`,
  `${spin(0x2827, ' ')}${spin(0x2827, ` | ${FOLDER}`)}`,
  `${spin(0x2807, ' ')}${spin(0x2807, ` | ${FOLDER}`)}`,
  spin(0x280f, ` | ${FOLDER}`),
  spin(0x2819, ` | ${FOLDER}`),
  spin(0x280f, ` | ${FOLDER}`),
  spin(0x280f, ` | ${FOLDER}`),
  FOLDER, // the title reset at the turn's end
  spin(0x280f, ` | ${FOLDER}`), // one more frame, after the reset: what the holder's screen carried for the next six minutes
]

describe('codexTitleStanding: a spinner title counts only while the session keeps setting its title', () => {
  const SPIN = spin(0x280b, ` ${FOLDER}`)

  it('keeps a spinner title for as long as the time since a title was set is under the limit', () => {
    for (const since of [0, 1, 250, 1_000, CODEX_TITLE_STALE_MS - 1]) expect(codexTitleStanding(SPIN, since), String(since)).toBe(SPIN)
  })

  it('has none from the limit on', () => {
    for (const since of [CODEX_TITLE_STALE_MS, CODEX_TITLE_STALE_MS + 1, 60_000, 366_301]) expect(codexTitleStanding(SPIN, since), String(since)).toBeNull()
  })

  it('leaves every title that is not a spinner as it is, however long it has stood', () => {
    for (const title of [FOLDER, '', ' ', 'work', spin(0x27ff, ' work'), spin(0x280b, 'work')]) {
      expect(codexTitleStanding(title, 10 * 60_000), JSON.stringify(title)).toBe(title)
    }
  })

  it('has no title for no title', () => {
    expect(codexTitleStanding(null, 0)).toBeNull()
    expect(codexTitleStanding(undefined, 10 * 60_000)).toBeNull()
  })

  it('does not guess when the time is not known: the title as it is (the safe side)', () => {
    for (const since of [null, undefined, Number.NaN, -5]) expect(codexTitleStanding(SPIN, since as never), String(since)).toBe(SPIN)
  })

  it('the limit is long against a running spinner (a frame every few hundred milliseconds) and short against a wait', () => {
    expect(CODEX_TITLE_STALE_MS).toBeGreaterThanOrEqual(10_000)
    expect(CODEX_TITLE_STALE_MS).toBeLessThanOrEqual(30_000)
  })
})

describe('run 50587885101: the stream of titles that ended on a stale spinner frame', () => {
  const models = null
  const last = STREAM_END.at(-1) as string

  it('the recorded stream ends on a spinner frame, after the title reset', () => {
    expect(codexTitleBusy(last)).toBe(true)
    expect(STREAM_END.at(-2)).toBe(FOLDER)
  })

  it('read raw, the idle screen is busy for ever: the fault', () => {
    expect(readCodexScreen(IDLE, models, { title: last }).screen).toBe('busy')
    expect(readCodexScreen(IDLE, models, { title: last }).screen).toBe('busy')
  })

  it('read through the standing title, it is busy while titles are still being set, and ready once the limit has passed since the last one', () => {
    expect(readCodexScreen(IDLE, models, { title: codexTitleStanding(last, 400) }).screen).toBe('busy')
    expect(readCodexScreen(IDLE, models, { title: codexTitleStanding(last, CODEX_TITLE_STALE_MS - 1) }).screen).toBe('busy')
    const ready = readCodexScreen(IDLE, models, { title: codexTitleStanding(last, 366_301) })
    expect(ready.screen).toBe('ready')
    expect(ready.text).toBe('')
  })

  it('and no picture placeholder is read there either, which the check asks as well', () => {
    expect(codexImagePlaceholderShown(IDLE, models, codexTitleStanding(last, 366_301))).toBeNull()
  })

  it('a screen that shows the turn itself is busy whatever the title: the screen is not overruled', () => {
    const working: ScreenLine[] = [plain(`${String.fromCharCode(0x25e6)} Working (12s ${DOT} esc to interrupt)`), ...IDLE]
    expect(readCodexScreen(working, models, { title: codexTitleStanding(last, 366_301) }).screen).toBe('busy')
  })
})

// 2.1.3-beta.42 (#859): one frame alone after a title at rest.
describe('a lone frame after a title at rest', () => {
  const frame = spin(0x280f, ` | ${FOLDER}`)

  it('is none sooner than a picture stops waiting for its prompt, and later than a running spinner\'s next frame', () => {
    expect(CODEX_TITLE_LONE_MS).toBeGreaterThanOrEqual(1_000)
    expect(CODEX_TITLE_LONE_MS).toBeLessThan(CLIPBOARD_READY_WAIT_MS)
  })

  it('codexTitleStanding with `alone` takes the short limit, and without it the long one', () => {
    expect(codexTitleStanding(frame, CODEX_TITLE_LONE_MS - 1, true)).toBe(frame)
    expect(codexTitleStanding(frame, CODEX_TITLE_LONE_MS, true)).toBeNull()
    expect(codexTitleStanding(frame, CODEX_TITLE_LONE_MS, false)).toBe(frame)
    expect(codexTitleStanding(FOLDER, 10 * 60_000, true)).toBe(FOLDER)
    expect(codexTitleStanding(frame, Number.NaN, true)).toBe(frame)
  })

  it('the recorded end of the stream: the idle screen reads ready once the lone frame has stood for the short limit', () => {
    let t = 0
    const watch = createCodexTitleWatch(() => t)
    for (const title of STREAM_END) watch.feed(`\x1b]0;${title}\x07`)
    const last = STREAM_END.at(-1) as string
    expect(readCodexScreen(IDLE, null, { title: watch.read(last) }).screen).toBe('busy')
    t += CODEX_TITLE_LONE_MS
    expect(readCodexScreen(IDLE, null, { title: watch.read(last) })).toEqual({ screen: 'ready', text: '' })
  })

  it('a turn\'s own row stays a busy sign whatever the title says', () => {
    let t = 0
    const watch = createCodexTitleWatch(() => t)
    watch.feed(`\x1b]0;${FOLDER}\x07\x1b]0;${frame}\x07`)
    t += CODEX_TITLE_LONE_MS
    const working: ScreenLine[] = [plain(`${String.fromCharCode(0x25e6)} Working (1s ${DOT} esc to interrupt)`), ...IDLE]
    expect(watch.read(frame)).toBeNull()
    expect(readCodexScreen(working, null, { title: watch.read(frame) }).screen).toBe('busy')
  })
})
