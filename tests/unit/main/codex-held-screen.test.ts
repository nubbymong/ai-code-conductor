// 2.1.3-beta.14 B2: a held Codex session's composer rule
// reads the holder's screen (src/main/providers/codex/session-screen.ts).
// A run opened with `held` is decided at its first byte: a read of the
// holder's screen and no pane, or (no read: the terminal started the usual
// way, or its holder reads no screen) main's own pane, opened before that
// byte is fed. The rule (src/shared/codex-screen.ts, composer-submit.ts) is
// the same for both; only where its rows and title come from differs.
//
// The cases:
//  1. every Codex recording in helper/fixtures/screens, as the holder answers
//     it (the last screen and title committed in its .rows.json, which
//     helper/tests/screen.rs holds the holder's screen to; no title is ''),
//     gives the composer rule the same state as main's pane fed the
//     recording; and the title matters (a recording read without it moves);
//  2. a held run opens no pane: it reads nothing before its first byte, `has`
//     is true, its reads are the holder's, and the log says so;
//  3. no read at the first byte: the pane opens then, and holds that byte;
//  4. a read that fails, or a screen cut to its bottom rows, is no reading:
//     nothing is typed, and a text already typed is not taken back;
//  5. a submission through the holder: typed, confirmed on the holder's
//     screen, then Enter; a spinner title in the holder's answer holds it
//     back; each submission's log line names where the rule read the screen.
//
// Not checked here: the one corpus row the holder's screen shows apart from
// the committed rows (helper/tests/screen.rs WIDTH_ROWS: codex-macos-ready
// row 1, the update notice's sparkle counted two cells), read here as
// xterm.js gives it; whether a session's terminal is held and asks for the
// screen (tests/unit/main/session-helper-agent-screen.test.ts), the binding
// that hands `held` in (tests/unit/main/launch-bindings-held-screen.test.ts),
// the holder's own screen (helper/tests/screen.rs, run by the Helper job),
// and the rule itself (codex-composer-submit.test.ts, codex-title-busy.test.ts).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { Terminal } from '@xterm/headless'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY, PASTE_START, PASTE_END, TURN_ENTER } = await import('../../../src/main/providers/codex/composer-submit')
const { clampAnsiChunk } = await import('../../../src/main/watchdog/watchdog-manager')
const { readCodexScreen, readXtermScreen, codexTitleBusy } = await import('../../../src/shared/codex-screen')
const { logInfo } = await import('../../../src/main/debug-logger')
type HeldScreenRows = import('../../../src/main/providers/types').HeldScreenRows
type ScreenLine = import('../../../src/shared/codex-screen').ScreenLine

const SID = 'held1111held1111held1111'
const PANE = 'pane2222pane2222pane2222'
const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const SPIN = `${String.fromCharCode(0x280b)} work`
const CLEAR = '\x1b[2J\x1b[H'
const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
const FOOTER = `  gpt-5.5 medium ${DOT} C:\\dev\\demo`
const draw = (composer: string): string => CLEAR + ['  Tip: New Build faster with Codex.', '', composer, '', FOOTER].join('\r\n')
const READY = draw(`${P} ${DIM('Ask Codex to do anything')}`)
const NOTE = 'Review #3: 5 notes, canvas_review R3'

const infos = (): string[] => vi.mocked(logInfo).mock.calls.map((c) => String(c[0]))
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

afterEach(() => {
  screen._resetCodexScreensForTest()
  vi.mocked(logInfo).mockClear()
})

// ── 1. the corpus ───────────────────────────────────────────────────────────
const DIR = resolve(__dirname, '../../../helper/fixtures/screens')
/** Every Codex recording: the corpus names one program per Codex version (codex, codex170, codex172). */
const CODEX = readdirSync(DIR).filter((f) => /^codex\d*-.+\.json$/.test(f) && !f.endsWith('.rows.json')).map((f) => f.slice(0, -'.json'.length)).sort()

interface RecEvent { text?: string; ev?: string; cols?: number; rows?: number }
interface Recording { cols: number; rows: number; events: RecEvent[] }
interface RowsFile { title: string | null; screens: Array<{ cols: number; rows: number; lines: ScreenLine[] }> }

/** A recording's holder answer: its committed last screen and title, as
 *  `screen.read` gives them on a connection that acked `title` ('' for none). */
function holderAnswer(name: string): HeldScreenRows {
  const r = JSON.parse(readFileSync(resolve(DIR, `${name}.rows.json`), 'utf-8')) as RowsFile
  const last = r.screens[r.screens.length - 1]
  return {
    cols: last.cols, rows: last.rows, cut: false, title: r.title ?? '',
    lines: last.lines.map((l) => ({ text: l.text, typed: l.typed, inverse: l.inverse ?? '', width: l.width ?? last.cols, end: l.end ?? 0 })),
  }
}

/** The state the composer rule reads, as composer-submit.ts reads it. */
const stateOf = (shot: { lines: ScreenLine[]; title: string | null } | null) => readCodexScreen(shot?.lines ?? null, null, { title: shot?.title ?? null })

describe('1. every Codex recording: the holder\'s answer gives the composer rule the pane\'s state', () => {
  it('holds Codex recordings, some ending with a spinner title (a vacuous pass is no pass)', () => {
    expect(CODEX.length).toBeGreaterThan(30)
    expect(CODEX.filter((n) => codexTitleBusy(holderAnswer(n).title)).length).toBeGreaterThan(0)
  })

  it.each(CODEX)('%s', async (name) => {
    const rec = JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf-8')) as Recording
    // Main's own pane, fed the recording as the PTY manager feeds it.
    screen.openCodexScreen(PANE, { cols: rec.cols, rows: rec.rows, write: () => {}, current: () => true, clamp: clampAnsiChunk })
    // The held run: its first chunk decides, and its reads are the holder's.
    const answer = holderAnswer(name)
    screen.openCodexScreen(SID, { cols: rec.cols, rows: rec.rows, write: () => {}, current: () => true, clamp: clampAnsiChunk, held: () => async () => answer })
    for (const e of rec.events) {
      if (typeof e.text === 'string') { screen.feedCodexScreen(PANE, e.text); screen.feedCodexScreen(SID, e.text) }
      else if (e.ev === 'resize') { screen.resizeCodexScreen(PANE, e.cols as number, e.rows as number); screen.resizeCodexScreen(SID, e.cols as number, e.rows as number) }
    }
    const pane = await screen.readCodexScreenOnce(PANE)
    const held = await screen.readCodexScreenOnce(SID)
    expect(pane).not.toBeNull()
    expect(held).not.toBeNull()
    expect(screen.readCodexSessionScreen(SID)).toBeNull()
    expect(held!.title).toBe(answer.title)
    expect(stateOf(held)).toEqual(stateOf(pane))
  }, 30_000)

  it('the title moves the state: a spinner recording read from its holder without the title reads otherwise', async () => {
    const name = CODEX.find((n) => codexTitleBusy(holderAnswer(n).title)) as string
    const answer = holderAnswer(name)
    screen.openCodexScreen(SID, { cols: answer.cols, rows: answer.rows, write: () => {}, current: () => true, clamp: clampAnsiChunk, held: () => async () => answer })
    screen.feedCodexScreen(SID, 'x')
    const held = await screen.readCodexScreenOnce(SID)
    expect(stateOf(held).screen).toBe('busy')
    expect(stateOf({ lines: held!.lines, title: null }).screen).not.toBe('busy')
  })
})

// ── 2 and 3. the first byte decides ─────────────────────────────────────────
/** A holder's answer for a screen drawn into a headless terminal. */
async function answerOf(term: Terminal, title = ''): Promise<HeldScreenRows> {
  await new Promise<void>((r) => term.write('', r))
  return { cols: term.cols, rows: term.rows, cut: false, title, lines: readXtermScreen(term) }
}

describe('2. a held run opens no pane', () => {
  it('reads nothing before its first byte, `has` is true, and from that byte its reads are the holder\'s; the log says so', async () => {
    const holder = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
    holder.write(READY)
    let reads = 0
    screen.openCodexScreen(SID, { cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk, held: () => async () => { reads++; return answerOf(holder) } })
    expect(screen.hasCodexScreen(SID)).toBe(true)
    expect(await screen.readCodexScreenOnce(SID)).toBeNull()
    expect(reads).toBe(0)
    screen.feedCodexScreen(SID, READY)
    expect(screen.readCodexSessionScreen(SID)).toBeNull()
    expect(await screen.settleCodexScreen(SID)).toBe(false)
    const shot = await screen.readCodexScreenOnce(SID)
    expect(reads).toBe(1)
    expect(stateOf(shot)).toEqual({ screen: 'ready', text: '' })
    expect(shot!.title).toBe('')
    expect(infos()).toContain(`[codex-screen] ${SID}: held by the session helper, so its composer rule reads the holder's screen and no pane is opened`)
    expect(screen.hasCodexScreen(SID)).toBe(true)
    holder.dispose()
  })

  it('the decision is made once: a later byte does not ask again, and a resize opens no pane', async () => {
    let asked = 0
    screen.openCodexScreen(SID, { cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk, held: () => { asked++; return async () => ({ cols: 100, rows: 30, cut: false, title: '', lines: Array.from({ length: 30 }, () => ({ text: '', typed: '' })) }) } })
    screen.feedCodexScreen(SID, 'one')
    screen.feedCodexScreen(SID, 'two')
    screen.resizeCodexScreen(SID, 80, 24)
    expect(asked).toBe(1)
    expect(screen.readCodexSessionScreen(SID)).toBeNull()
  })
})

describe('3. no holder read at the first byte: the pane, opened before that byte is fed', () => {
  it.each([
    ['the terminal started the usual way, or its holder reads no screen', () => undefined],
    ['asking threw', () => { throw new Error('gone') }],
  ])('%s', async (_why, held) => {
    screen.openCodexScreen(SID, { cols: 90, rows: 26, write: () => {}, current: () => true, clamp: clampAnsiChunk, held: held as () => undefined })
    screen.resizeCodexScreen(SID, 100, 30)
    screen.feedCodexScreen(SID, READY)
    expect(await screen.settleCodexScreen(SID)).toBe(true)
    const lines = screen.readCodexSessionScreen(SID)!
    // At the size the PTY manager gave last, with the first byte on it.
    expect(lines).toHaveLength(30)
    expect(lines[0].text).toBe('  Tip: New Build faster with Codex.')
    expect(stateOf(await screen.readCodexScreenOnce(SID))).toEqual({ screen: 'ready', text: '' })
    expect(infos()).toContain(`[codex-screen] ${SID}: not on a holder that reads its screen (started the usual way, or its holder reads none), so main's own pane is opened before its first byte`)
  })

  it('a run opened with no `held` has its pane at once, as before', () => {
    screen.openCodexScreen(PANE, { cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk })
    expect(screen.readCodexSessionScreen(PANE)).toHaveLength(30)
    expect(infos()).toEqual([])
  })
})

// ── 4. no reading is never a ready one ──────────────────────────────────────
describe('4. a read that fails, or a cut screen, is no reading', () => {
  it.each([
    ['every read fails', (): Promise<HeldScreenRows> => Promise.reject(new Error('the connection closed'))],
    ['every screen comes back cut', async (): Promise<HeldScreenRows> => ({ ...(await readyAnswer()), cut: true })],
    ['the rows do not fill the screen', async (): Promise<HeldScreenRows> => { const a = await readyAnswer(); return { ...a, lines: a.lines.slice(1) } }],
  ])('%s: nothing is typed, and the answer is not delivered', async (_why, read) => {
    const sent: string[] = []
    screen.openCodexScreen(SID, { cols: 100, rows: 30, write: (d) => { sent.push(d) }, current: () => true, clamp: clampAnsiChunk, held: () => read })
    screen.feedCodexScreen(SID, READY)
    expect(await screen.readCodexScreenOnce(SID)).toBeNull()
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(sent).toEqual([])
    expect(infos().some((l) => l.startsWith(`[codex-submit] ${SID}: not delivered (busy-timeout), ${NOTE.length} code points; the rule read the holder's screen, and `) && l.endsWith(' of its reads gave no screen'))).toBe(true)
  })

  it('a ready read, then reads that fail: never typed on the strength of the earlier one', async () => {
    const sent: string[] = []
    let n = 0
    const ready = await readyAnswer()
    screen.openCodexScreen(SID, { cols: 100, rows: 30, write: (d) => { sent.push(d) }, current: () => true, clamp: clampAnsiChunk, held: () => async () => { n++; if (n === 1) return ready; throw new Error('the connection closed') } })
    screen.feedCodexScreen(SID, READY)
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 1_200 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(n).toBeGreaterThan(2)
    expect(sent).toEqual([])
  })

  it('reads that fail once the text is typed: no Enter, and nothing taken back', async () => {
    const sent: string[] = []
    let typed = false
    const ready = await readyAnswer()
    screen.openCodexScreen(SID, { cols: 100, rows: 30, write: (d) => { sent.push(d); typed = true }, current: () => true, clamp: clampAnsiChunk, held: () => async () => { if (typed) throw new Error('the connection closed'); return ready } })
    screen.feedCodexScreen(SID, READY)
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 2_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(sent).toEqual([NOTE])
  }, 15_000)
})

async function readyAnswer(): Promise<HeldScreenRows> {
  const t = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  t.write(READY)
  const a = await answerOf(t)
  t.dispose()
  return a
}

// ── 5. a submission through the holder ──────────────────────────────────────
/** A fake held Codex: its holder's screen is a headless terminal it draws
 *  into; it echoes typed text into its composer, submits on Enter and clears
 *  on Ctrl+U. `title` is the title the holder answers with. */
function heldCodex(sessionId: string) {
  const sent: string[] = []
  const submitted: string[] = []
  let composer = ''
  const state = { title: '' }
  const term = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => { term.write(composer ? draw(`${P} ${composer}`) : READY) }
  screen.openCodexScreen(sessionId, {
    cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
    held: () => () => answerOf(term, state.title),
    write: (data) => {
      sent.push(data)
      if (data === '\r') { if (composer) submitted.push(composer); composer = '' }
      else if (data === TAKE_BACK_KEY) composer = ''
      else composer += data
      setTimeout(redraw, 20)
    },
  })
  redraw()
  // The run's first byte, as the PTY manager feeds it.
  screen.feedCodexScreen(sessionId, READY)
  return { sent, submitted, state, dispose: () => term.dispose() }
}

describe('5. a submission through the holder', () => {
  it('is typed, confirmed on the holder\'s screen, then Enter; the log line says the holder\'s screen', async () => {
    const codex = heldCodex(SID)
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(codex.sent).toEqual([NOTE, '\r'])
    expect(codex.submitted).toEqual([NOTE])
    expect(screen.readCodexSessionScreen(SID)).toBeNull()
    expect(infos()).toContain(`[codex-submit] ${SID}: delivered, ${NOTE.length} code points; the rule read the holder's screen`)
    codex.dispose()
  })

  it('a spinner title in the holder\'s answer holds it back; once it stops, the note goes', async () => {
    const codex = heldCodex(SID)
    codex.state.title = SPIN
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(codex.sent).toEqual([])
    codex.state.title = 'work'
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([NOTE])
    codex.dispose()
  }, 15_000)

  it('a run that closes while its submission waits types nothing, and answers the session gone', async () => {
    const codex = heldCodex(SID)
    codex.state.title = SPIN
    const waiting = screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })
    await wait(300)
    screen.closeCodexScreen(SID)
    expect(await waiting).toEqual({ delivered: false, reason: 'session-gone' })
    expect(codex.sent).toEqual([])
    codex.dispose()
  })

  it('the pane\'s submission says the pane in its log line', async () => {
    const sent: string[] = []
    let composer = ''
    screen.openCodexScreen(PANE, {
      cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
      write: (d) => { sent.push(d); if (d === '\r') composer = ''; else composer += d; setTimeout(() => screen.feedCodexScreen(PANE, composer ? draw(`${P} ${composer}`) : READY), 20) },
    })
    screen.feedCodexScreen(PANE, READY)
    expect(await screen.submitCodexText(PANE, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(sent).toEqual([NOTE, '\r'])
    expect(infos()).toContain(`[codex-submit] ${PANE}: delivered, ${NOTE.length} code points; the rule read main's own pane`)
  })
})

// ── 6. a spinner title left standing (lane MACP41 stage 3) ───────────────────
// The Windows legs of the picture check (runs 50574675586 and 50587885101) showed a Codex session idle at its empty
// composer whose title was one spinner frame, set after the turn's end and followed by no output at all: read as busy
// for the six minutes the check waited. A spinner title is a turn running only while the session keeps SETTING its
// title (src/shared/codex-screen.ts createCodexTitleWatch): a turn that runs sets it again every few hundred
// milliseconds, a frame left standing is never set again. The clock is the last title set, not the last output: the
// screen Codex draws after the app's key (its placeholder, the text) is output too, and counting that made the first
// mend undo itself at the first key (the fix round's recheck).
describe('6. a spinner title left standing', () => {
  /** The clock a title's age is read from, jumped forward; real time goes on, so the waits end as they do. */
  function skewClock(): { jump: (ms: number) => void; restore: () => void } {
    const real = Date.now.bind(Date)
    let skew = 0
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + skew)
    return { jump: (ms) => { skew += ms }, restore: () => spy.mockRestore() }
  }
  const limit = async (): Promise<number> => (await import('../../../src/shared/codex-screen')).CODEX_TITLE_STALE_MS

  it('holds a submission back while a title was set a moment ago, and lets it go once the limit has passed with none set', async () => {
    const clock = skewClock()
    try {
      const codex = heldCodex(SID)
      codex.state.title = SPIN
      // The run opened a moment ago: the title is a turn running.
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      // Well under the limit (real time goes on while a submission waits, so the margin is a few seconds): still a turn running.
      clock.jump((await limit()) - 6_000)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      // Past it, with no title set since: the frame is stale, and the screen (ready) says what the session is.
      clock.jump(9_000)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
      expect(codex.submitted).toEqual([NOTE])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 20_000)

  it('a title set again makes it count again', async () => {
    const clock = skewClock()
    try {
      const codex = heldCodex(SID)
      codex.state.title = SPIN
      clock.jump((await limit()) + 5_000)
      // A spinner frame of a turn that runs: the session gives output, so the title is its busy sign again.
      screen.feedCodexScreen(SID, `\x1b]0;${SPIN}\x07`)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 20_000)

  it('a run opened a moment ago counts its time from its opening, so a title a session on another machine is reattached with is not read as stale at once, before any output comes', async () => {
    const clock = skewClock()
    try {
      const holder = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
      holder.write(READY)
      // A run on another machine: the holder's screen from its open. Nothing is fed: no chunk has come yet.
      screen.openCodexScreen(SID, { cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk, remote: { read: () => answerOf(holder, SPIN), models: () => null } })
      const shot = await screen.readCodexScreenOnce(SID)
      expect(shot?.title).toBe(SPIN)
      holder.dispose()
    } finally {
      clock.restore()
    }
  })

  // The review of fix round 3: a session the app takes back after it was away is timed from its run's opening (the clock starts
  // there, and the first read stamps nothing: it has no earlier title to differ from), not from the first time the app reads its
  // title. So a run opened with a spinner title the output never showed, whose first read comes after the limit, reads none.
  it.each(['a held run', 'a run on another machine'] as const)('%s opened with a spinner title the output never showed: its first read, after the limit, gives no title (counted from its opening, not from that read)', async (kind) => {
    const clock = skewClock()
    try {
      const holder = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
      holder.write(READY)
      screen.openCodexScreen(SID, {
        cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk,
        ...(kind === 'a held run' ? { held: () => () => answerOf(holder, SPIN) } : { remote: { read: () => answerOf(holder, SPIN), models: () => null } }),
      })
      screen.feedCodexScreen(SID, READY) // output that sets no title
      clock.jump((await limit()) + 1_000)
      const shot = await screen.readCodexScreenOnce(SID)
      expect(shot?.title).toBeNull()
      holder.dispose()
    } finally {
      clock.restore()
    }
  })

  it('reads a title that is not a spinner as it is, however long it has stood', async () => {
    const clock = skewClock()
    try {
      const codex = heldCodex(SID)
      codex.state.title = 'work'
      clock.jump((await limit()) * 40)
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe('work')
      codex.dispose()
    } finally {
      clock.restore()
    }
  })
})

// ── 7. a title the app's own typing does not bring back (the fix round's recheck) ──
// The recheck's fake Codex: the holder's screen is a headless terminal; each key and each typed text is drawn into it a
// moment later, and what is drawn is ALSO fed through feedCodexScreen, as the remote helper's output path feeds a tab's
// output (emitSessionOutput). The title stands at one spinner frame since the turn ended and nothing sets it again. Real
// Codex sets no title as it draws a picture's placeholder or a typed text (the recorded stream of run 50587885101 sets
// none between the first paste's key and the start of its turn).
const KEY = '\u0016'
const SENTENCE = 'I just pasted an image, please view it.'
const SPIN_B = `${String.fromCharCode(0x2819)} work`
/** What the one way into a turn writes for `text`: the "/", Backspace with the text as one paste, Delete with Enter. */
const inTurn = (text: string): string[] => ['/', `${TAKE_BACK_JOIN_KEY}${PASTE_START}${text}${PASTE_END}`, TURN_ENTER]

function pictureCodex(sessionId: string) {
  const sent: string[] = []
  const submitted: string[] = []
  let composer = ''
  let images = 0
  const state = { title: '' }
  const term = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => {
    const frame = composer ? draw(`${P} ${composer}`) : READY
    term.write(frame)
    // The tab's output, fed to the run as the app's output path does.
    screen.feedCodexScreen(sessionId, frame)
  }
  screen.openCodexScreen(sessionId, {
    cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
    held: () => () => answerOf(term, state.title),
    write: (data) => {
      sent.push(data)
      if (data === KEY) { images++; composer += `${composer && !composer.endsWith(' ') ? ' ' : ''}[Image #${images}] ` }
      else if (data === '\r' || data === TURN_ENTER) { if (composer) submitted.push(composer); composer = ''; images = 0 }
      else if (data === TAKE_BACK_KEY) { composer = ''; images = 0 }
      // The door's typing into a turn: a Backspace, the text as one paste (in one write or each in its own), then its Enter.
      else if (data.startsWith(TAKE_BACK_JOIN_KEY) || data.startsWith(PASTE_START)) {
        if (data.startsWith(TAKE_BACK_JOIN_KEY)) composer = composer.slice(0, -1)
        composer += data.split(TAKE_BACK_JOIN_KEY).join('').split(PASTE_START).join('').split(PASTE_END).join('')
      }
      else composer += data
      setTimeout(redraw, 20)
    },
  })
  term.write(READY)
  screen.feedCodexScreen(sessionId, READY)
  return { sent, submitted, state, composer: () => composer, dispose: () => term.dispose() }
}

describe('7. a stale spinner title, then the app\'s own key and text', () => {
  /** The clock the title's age is read from, jumped forward; real time goes on, so the waits end as they do. */
  function skewClock(): { jump: (ms: number) => void; restore: () => void } {
    const real = Date.now.bind(Date)
    let skew = 0
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + skew)
    return { jump: (ms) => { skew += ms }, restore: () => spy.mockRestore() }
  }
  const limit = async (): Promise<number> => (await import('../../../src/shared/codex-screen')).CODEX_TITLE_STALE_MS

  it('a picture with its sentence goes whole: the placeholder drawn after the key is not a title set, so the stale frame stays set aside, and nothing is left typed and unsent', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      codex.state.title = SPIN
      clock.jump((await limit()) + 3_000)
      // Under the limit the picture's own wait is 10 s in the app; here 4 s of real time stand for it, under the 15 s the first mend counted from the key.
      const result = await screen.submitCodexClipboard(SID, KEY, SENTENCE, { readyWaitMs: 5_000, placeholderWaitMs: 4_000 })
      expect(result).toEqual({ outcome: 'sent' })
      expect(codex.sent).toEqual([KEY, ...inTurn(` ${SENTENCE}`)])
      expect(codex.submitted).toEqual([`[Image #1]  ${SENTENCE}`])
      expect(codex.composer()).toBe('')
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it('a text is delivered the same way: typed, shown, Enter, and never taken back', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      codex.state.title = SPIN
      clock.jump((await limit()) + 3_000)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
      expect(codex.sent).toEqual([NOTE, '\r'])
      expect(codex.submitted).toEqual([NOTE])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it('the same title still holds a note back while it stands under the limit; a picture goes, into the turn', async () => {
    const codex = pictureCodex(SID)
    codex.state.title = SPIN
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(codex.sent).toEqual([])
    expect(await screen.submitCodexClipboard(SID, KEY, SENTENCE, { readyWaitMs: 900, placeholderWaitMs: 1_000 })).toEqual({ outcome: 'sent' })
    expect(codex.sent).toEqual([KEY, ...inTurn(` ${SENTENCE}`)])
    codex.dispose()
  }, 15_000)
})

// 2.1.3-beta.42 (#859): the recorded end of a turn on Windows: the title at rest, one spinner frame, and no more.
describe('7. a turn that ends on one lone frame', () => {
  const OSC = (title: string): string => `\x1b]0;${title}\x07`
  const ended = (): ReturnType<typeof pictureCodex> => {
    const codex = pictureCodex(SID)
    screen.feedCodexScreen(SID, `${OSC('work')}${OSC(SPIN)}`)
    codex.state.title = SPIN
    return codex
  }

  it('a picture asked right away goes whole within its own 5 s wait', async () => {
    const codex = ended()
    expect(await screen.submitCodexClipboard(SID, KEY, SENTENCE, { readyWaitMs: 5_000, placeholderWaitMs: 4_000 })).toEqual({ outcome: 'sent' })
    expect(codex.sent).toEqual([KEY, ...inTurn(` ${SENTENCE}`)])
    codex.dispose()
  }, 30_000)

  // #853 with #859, #880: a message Codex would take in a turn goes the same soon after one, typed as into a turn
  // ("/", then Backspace and the text as one paste) on every system. The system is set for each case, so every rule
  // runs wherever the tests do.
  it.each([
    ['win32', 'plain words', NOTE], ['win32', 'words with a digit', 'run step 2'],
    ['linux', 'plain words', NOTE], ['darwin', 'plain words', NOTE],
  ])('on %s, a message the door takes while Codex works, %s, is sent once within its own 5 s wait', async (system, _what, text) => {
    const real = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: system, configurable: true })
    // A clock of the test's own, set before the run opens: every wait is a step of it, so a slow runner changes nothing.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      const codex = ended()
      // The door does not count a turn's time in its wait, so the 5 s of the name are held here, on the clock.
      let result: unknown
      const sending = screen.submitCodexText(SID, text, { readyWaitMs: 5_000, whileWorking: 'take' }).then((r) => { result = r })
      for (let waited = 0; result === undefined && waited < 5_000; waited += 50) await vi.advanceTimersByTimeAsync(50)
      expect(result, 'sent within 5 s of the clock').toMatchObject({ delivered: true })
      await sending
      expect(codex.sent).toEqual(inTurn(text))
      expect(codex.submitted).toEqual([text])
      expect(infos().filter((l) => l.includes('the wait for a ready prompt gave up'))).toEqual([])
      codex.dispose()
    } finally {
      vi.useRealTimers()
      Object.defineProperty(process, 'platform', real)
    }
  }, 30_000)

  it('a wait too short for it gives up, and the log says a spinner title stood alone, with no word of the screen', async () => {
    const codex = ended()
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 300 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    const gaveUp = infos().filter((l) => l.includes('the wait for a ready prompt gave up'))
    expect(gaveUp).toHaveLength(1)
    for (const line of gaveUp) {
      expect(line).toMatch(/gave up: a spinner title, set \d+\.\d s ago, left behind a title at rest; /)
      expect(line).not.toContain('Tip')
    }
    expect(codex.sent).toEqual([])
    codex.dispose()
  }, 30_000)
})

describe('7. a turn that really runs is never read as idle', () => {
  function skewClock(): { jump: (ms: number) => void; restore: () => void } {
    const real = Date.now.bind(Date)
    let skew = 0
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + skew)
    return { jump: (ms) => { skew += ms }, restore: () => spy.mockRestore() }
  }
  const OSC = (title: string, end = '\x07'): string => `\x1b]0;${title}${end}`

  it('its spinner set every second, for six minutes of moved clock: every read is the spinner, and nothing is typed', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      for (let s = 1; s <= 360; s++) {
        clock.jump(1_000)
        // The frame changes, as a running spinner does; the holder's title follows.
        codex.state.title = s % 2 ? SPIN : SPIN_B
        screen.feedCodexScreen(SID, `${OSC(codex.state.title)}`)
        expect((await screen.readCodexScreenOnce(SID))?.title, `at ${s} s`).toBe(codex.state.title)
      }
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it('also when its titles are the only output, and the same glyph is set twice running (the holder\'s title is the same at every read)', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      codex.state.title = SPIN
      for (let s = 1; s <= 150; s++) {
        clock.jump(2_000)
        // Ended by ST this time, and split in two chunks at a different byte each round.
        const whole = `${OSC(SPIN, '\x1b\\')}`
        const cut = 1 + (s % (whole.length - 1))
        screen.feedCodexScreen(SID, whole.slice(0, cut))
        screen.feedCodexScreen(SID, whole.slice(cut))
        expect((await screen.readCodexScreenOnce(SID))?.title, `at ${s * 2} s`).toBe(SPIN)
      }
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it('a turn that then stops is read as idle once its title has stood for the limit', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      codex.state.title = SPIN
      clock.jump(60_000)
      screen.feedCodexScreen(SID, OSC(SPIN))
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe(SPIN)
      clock.jump(((await import('../../../src/shared/codex-screen')).CODEX_TITLE_STALE_MS) + 1_000)
      expect((await screen.readCodexScreenOnce(SID))?.title).toBeNull()
      codex.dispose()
    } finally {
      clock.restore()
    }
  })

  it('a title set where the app saw no output (the holder\'s own title changes between two reads) counts as set', async () => {
    const clock = skewClock()
    try {
      const codex = pictureCodex(SID)
      codex.state.title = SPIN
      const limit = (await import('../../../src/shared/codex-screen')).CODEX_TITLE_STALE_MS
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe(SPIN)
      clock.jump(limit - 2_000)
      codex.state.title = SPIN_B
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe(SPIN_B)
      clock.jump(limit - 2_000)
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe(SPIN_B)
      clock.jump(4_000)
      expect((await screen.readCodexScreenOnce(SID))?.title).toBeNull()
      codex.dispose()
    } finally {
      clock.restore()
    }
  })

  it('a read that fails in between is no title and does not make the next read of the same title count as new', async () => {
    // The behaviour, not one guard: every reader returns before it asks for the title when the settle gave no screen, so the guard
    // beside title() in session-screen.ts is the second line and this test does not reach it alone.
    const clock = skewClock()
    try {
      const holder = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
      holder.write(READY)
      let failing = false
      screen.openCodexScreen(SID, { cols: 100, rows: 30, write: () => {}, current: () => true, clamp: clampAnsiChunk, remote: { read: () => (failing ? Promise.reject(new Error('the connection closed')) : answerOf(holder, SPIN)), models: () => null } })
      const limit = (await import('../../../src/shared/codex-screen')).CODEX_TITLE_STALE_MS
      expect((await screen.readCodexScreenOnce(SID))?.title).toBe(SPIN)
      clock.jump(limit + 1_000)
      failing = true
      expect(await screen.readCodexScreenOnce(SID)).toBeNull()
      failing = false
      expect((await screen.readCodexScreenOnce(SID))?.title).toBeNull()
      holder.dispose()
    } finally {
      clock.restore()
    }
  })
})

// ── 8. a second paste and a second message after a turn that ended on a spinner frame (fix round 3) ──
// The recheck of fix round 2: the clock stamped a title that differed from the one read last, even when the output had
// shown that title being set. After a first paste the last title the app had read was the one from that moment; the turn
// then ran and ended on one spinner frame (Codex sets none after it); minutes later the next paste read a different
// title, counted it as set just now, and held the tab busy for 15 s, where the door waits 5 s: 'busy', and for a
// message 'busy-timeout'. The clock holds the moment the title was SET: the output knows it, and a read only helps where
// the output never showed the change (src/shared/codex-screen.ts createCodexTitleWatch, by the title's text).
// The fake Codex: each key and typed text is drawn a moment later and fed through feedCodexScreen as the tab's output is;
// Enter sends the composer; the test then runs the turn (`turn`), which sets its title a frame at a time in the output
// and ends on a frame, and nothing sets it after. The turn runs after the door's last look, as the recheck's did.
type Mode = 'held' | 'remote' | 'pane'
const MODES: ReadonlyArray<[string, Mode]> = [
  ['a held run (the holder\'s screen on this computer)', 'held'],
  ['a run on another machine (its holder\'s screen)', 'remote'],
  ['main\'s own pane', 'pane'],
]

function turnCodex(sessionId: string, mode: Mode) {
  const sent: string[] = []
  const submitted: string[] = []
  let composer = ''
  let images = 0
  // The title a holder's screen carries; main's own pane carries its own, from the output.
  const state = { title: '' }
  const term = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => {
    const frame = composer ? draw(`${P} ${composer}`) : READY
    term.write(frame)
    screen.feedCodexScreen(sessionId, frame)
  }
  const opts = {
    cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
    write: (data: string) => {
      sent.push(data)
      if (data === KEY) { images++; composer += `${composer && !composer.endsWith(' ') ? ' ' : ''}[Image #${images}] ` }
      else if (data === '\r' || data === TURN_ENTER) { if (composer) submitted.push(composer); composer = ''; images = 0 }
      else if (data === TAKE_BACK_KEY) { composer = ''; images = 0 }
      // The door's typing into a turn: a Backspace, then the text as one paste.
      else if (data.startsWith(TAKE_BACK_JOIN_KEY) || data.startsWith(PASTE_START)) {
        if (data.startsWith(TAKE_BACK_JOIN_KEY)) composer = composer.slice(0, -1)
        composer += data.split(TAKE_BACK_JOIN_KEY).join('').split(PASTE_START).join('').split(PASTE_END).join('')
      }
      else composer += data
      setTimeout(redraw, 20)
    },
  }
  if (mode === 'held') screen.openCodexScreen(sessionId, { ...opts, held: () => () => answerOf(term, state.title) })
  else if (mode === 'remote') screen.openCodexScreen(sessionId, { ...opts, remote: { read: () => answerOf(term, state.title), models: () => null } })
  else screen.openCodexScreen(sessionId, opts)
  term.write(READY)
  screen.feedCodexScreen(sessionId, READY)
  let last = ''
  return {
    sent, submitted,
    /** The title the turn ended on. */
    lastFrame: () => last,
    /** The turn Codex runs after Enter: its spinner, a frame a moment, the title set in the output each time and ended on the last frame. */
    turn: async (frames = 5): Promise<void> => {
      for (let i = 0; i < frames; i++) {
        last = i % 2 ? SPIN_B : SPIN
        state.title = last
        screen.feedCodexScreen(sessionId, `\x1b]0;${last}\x07`)
        await wait(25)
      }
      // The turn is over; the prompt is back. Nothing sets the title again.
      redraw()
      await wait(60)
    },
    dispose: () => term.dispose(),
  }
}

describe('8. a second paste and a second message into a tab the app has typed into already', () => {
  /** The clock a title's age is read from, jumped forward; real time goes on, so the waits end as they do. */
  function skewClock(): { jump: (ms: number) => void; restore: () => void } {
    const real = Date.now.bind(Date)
    let skew = 0
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + skew)
    return { jump: (ms) => { skew += ms }, restore: () => spy.mockRestore() }
  }

  it.each(MODES)('%s: a second picture a minute after a turn that ended on a spinner frame goes whole, the key once', async (_name, mode) => {
    const clock = skewClock()
    try {
      const codex = turnCodex(SID, mode)
      expect(await screen.submitCodexClipboard(SID, KEY, SENTENCE, { readyWaitMs: 5_000, placeholderWaitMs: 4_000 })).toEqual({ outcome: 'sent' })
      await codex.turn()
      expect(codexTitleBusy(codex.lastFrame()), 'the turn ended on a spinner frame').toBe(true)
      clock.jump(60_000)
      // The door's wait is 5 s in the app; here 1.5 s of real time stand for it: a title counted from this look would hold it for 15 s.
      expect(await screen.submitCodexClipboard(SID, KEY, SENTENCE, { readyWaitMs: 1_500, placeholderWaitMs: 4_000 })).toEqual({ outcome: 'sent' })
      expect(codex.sent).toEqual([KEY, ...inTurn(` ${SENTENCE}`), KEY, ...inTurn(` ${SENTENCE}`)])
      expect(codex.submitted).toEqual([`[Image #1]  ${SENTENCE}`, `[Image #1]  ${SENTENCE}`])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it.each(MODES)('%s: a second message a minute after a turn that ended on a spinner frame is delivered, the text once', async (_name, mode) => {
    const clock = skewClock()
    try {
      const codex = turnCodex(SID, mode)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
      await codex.turn()
      expect(codexTitleBusy(codex.lastFrame()), 'the turn ended on a spinner frame').toBe(true)
      clock.jump(60_000)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 1_500 })).toEqual({ delivered: true })
      expect(codex.sent).toEqual([NOTE, '\r', NOTE, '\r'])
      expect(codex.submitted).toEqual([NOTE, NOTE])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)

  it.each(MODES)('%s: the turn that has just ended is still a turn running: nothing is typed under it, and the same title a minute on is not', async (_name, mode) => {
    const clock = skewClock()
    try {
      const codex = turnCodex(SID, mode)
      await codex.turn()
      // The last frame was set a moment ago.
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.sent).toEqual([])
      clock.jump(60_000)
      expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 1_500 })).toEqual({ delivered: true })
      expect(codex.sent).toEqual([NOTE, '\r'])
      codex.dispose()
    } finally {
      clock.restore()
    }
  }, 30_000)
})
