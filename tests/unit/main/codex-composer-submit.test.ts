// [host] WP2 PR 4, P4.1 (row 51): the submit primitive's rule
// (src/main/providers/codex/composer-submit.ts), against a simulated Codex
// composer that behaves as the PR 4 VM probes measured the real 0.153.4 and
// 0.155.1 TUIs (PB3, PB9): a write is drawn only after a delay (the composer
// looks empty meanwhile); up to 1,000 code points the text is drawn (wrapped
// under the prompt, the composer at most the pane's rows minus 4 high, a
// taller text scrolled so its first rows are hidden); from 1,001 it is folded
// into "[Pasted Content N chars]"; an Enter before the draw is swallowed;
// Ctrl+U clears the composer; Ctrl+C would quit it. Time is a fake clock:
// every wait the rule makes advances it.
// PR #746 review (2.1.3-beta.10 section A2), the last three blocks: the
// composer's content as the take-back reads it (codexComposerDraft), Ctrl+U
// only into a composer holding nothing but the rule's own text, and a
// caller's readyBy and stillWanted stopping a submission before it types.
// Each case of the last two blocks was seen red on 8bbd33ad, but the two
// marked "green on 8bbd33ad too"; 8bbd33ad has no codexComposerDraft.
// 2.1.3-beta.31, the last block: the `paste`
// option, a text with line breaks, a tab or an emoji written as ONE
// bracketed paste and confirmed on the composer's rows (the simulated
// composer draws each line on a row of its own, as Codex does) or by its
// placeholder; the escape character still refused, so no paste end rides
// inside a text. Seen red on b522f332f (no `paste`: every such text was
// refused untyped), the refusal cases of the block above green there too.
// Its F6 cases (the CI run of the real CLI on three systems): Ctrl+U clears
// the line the cursor is on, to its start (on Windows a two-line draft kept
// its first line after one), and at a line's start the line break before it
// (Codex's textarea.rs, rust-v0.153.4 and 0.180.0), so since SLSH44 a
// take-back of several lines is a counted number of Ctrl+U in one write,
// two for each line less one, the spare ones doing nothing; Codex on Windows drops an emoji from a bracketed
// paste, and (plan D24) the rest, shown whole, is sent without it and the
// answer counts it (`leftOut`; red on 2da16e413, which left it unsent); and
// 0.157.1's trust prompt ("Trust this folder?") reads as a prompt on screen.
// CODEX177 (2.1.3-beta.37), the second last block: Codex 0.177.1's composer
// between two rules (`borders`), as the F6 check's CI run drew it on Linux and
// macOS, and (`narrowEmoji`) the cell after an emoji as xterm.js's default
// widths leave it there. The last block (CODEX177 round 3): Codex 0.174.0 and
// later's paste burst (`pasteBurst`), where an Enter that comes too soon after
// a text's last key is a line break, and the door's answer after its Enter.
import { describe, it, expect } from 'vitest'
import {
  submitToCodexComposer, submitIngestionWindowMs, submitTextRefusal, estimateComposerRows, TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY,
  SUBMIT_EXACT_CONFIRM_MS, SUBMIT_FOLDED_CONFIRM_MS, submitFoldedConfirmMs, PASTE_START, PASTE_END, needsBracketedPaste, pasteBody, TURN_ENTER,
  type ComposerSubmitDeps,
} from '../../../src/main/providers/codex/composer-submit'
import { codexComposerDraft, codexPickerShown, codexListShown, type ScreenLine } from '../../../src/shared/codex-screen'
import { STATUS_PANEL_ROWS } from '../../helpers/codex-status-panel'
import { codexDoorMembers } from '../../../src/main/providers/codex/run-screen-doors'
import { pasteClipboardIntoCodexComposer } from '../../../src/main/providers/codex/session-screen'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const EM = String.fromCharCode(0x2014)
const ENTER = '\r'
const CTRL_C = String.fromCharCode(3)
const plain = (text: string): ScreenLine => ({ text, typed: text })
const MARKER = `Review #3 ${EM} 5 notes ${DOT} canvas_review R3`
const WORDS = 'alpha beta gamma delta epsilon zeta theta kappa lambda canvas review notes 42 probe '
const EMOJI_RE = new RegExp('\\p{Emoji_Presentation}', 'u')
const ascii = (n: number): string => WORDS.repeat(Math.ceil(n / WORDS.length) + 1).slice(0, n).replace(/ $/, 'x')

/** `offer`: Codex 0.157.1's offer of a newer model, as the remote paste check's CI run drew it (2.1.3-beta.25). */
type Prompt = 'approval' | 'sandbox' | 'trust' | 'trust157' | 'offer' | null

interface SimOptions {
  cols?: number
  rows?: number
  /** How long a write takes to draw, by its code points. */
  drawMs?: (codePoints: number) => number
  /** The composer never draws the write (PB9's held-text event). */
  held?: boolean
  /** Codex runs a turn until this time. */
  busyUntil?: number
  /** A prompt is on screen between these times. */
  prompt?: { kind: Prompt; from: number; to: number }
  /** Codex wraps narrower than the pane says (to drive a taller composer). */
  wrapCols?: number
  /** The placeholder counts this many fewer code points than were written. */
  foldShortBy?: number
  /** A prompt comes up as the text is written (the race window between the
   *  second ready read and the write). */
  promptOnWrite?: Prompt
  /** How long that prompt stays up (default: for good). */
  promptOnWriteMs?: number
  /** The user types this beside the first write, as it is drawn. */
  drawnWith?: string
  /** A bracketed paste drops every character outside the BMP (PB3, PB4 on
   *  0.153.4 and 0.155.1). */
  pasteDropsAstral?: boolean
  /** A bracketed paste is not taken as one: its marks arrive as keys, and
   *  Codex types the printable part of them ("[200~" and "[201~"). */
  pasteNotTaken?: boolean
  /** A turn shows from the first text written on: the text is drawn, but
   *  never confirmed while it runs (fix round 1, a take-back of a drawn
   *  text). */
  busyFromWrite?: boolean
  /** With busyFromWrite: the turn ends as the first take-back key arrives, so
   *  the composer reads ready once it is empty (fix round 2). */
  busyEndsAtCtrlU?: boolean
  /** CODEX177: the composer between two rules, as Codex 0.177.1 draws it
   *  where the terminal does not say its background colour. */
  borders?: boolean
  /** CODEX177: the composer's rows as readXtermScreen reads them where
   *  xterm.js draws an emoji one cell wide: the cell after each emoji, which
   *  Codex never writes, keeps a rule cell of an earlier frame (the fix run's
   *  case d), marked as such (`staleCells`). */
  narrowEmoji?: boolean
  /** CODEX177 round 3: Codex 0.174.0 and later's paste burst
   *  (codex-rs/tui/src/bottom_pane/paste_burst.rs at rust-v0.177.1). A write
   *  that reaches Codex as keys, not as one paste event, is drawn only once
   *  no key came for `idleMs` (PASTE_BURST_ACTIVE_IDLE_TIMEOUT: 60 ms on
   *  Windows, 8 elsewhere; flush_if_due compares with `>`, so the draw is
   *  1 ms past it). An Enter no later than 120 ms after its last key
   *  (PASTE_ENTER_SUPPRESS_WINDOW; in_burst_window is `now <= until`) is a
   *  line break in the burst, which starts the window again
   *  (append_recent_paste_separator); since openai/codex PR 63785 (0.174.0)
   *  that window outlives the draw. A take-back key ends the burst, its keys
   *  drawn first (flush_before_modified_input). `keys`: which writes come as
   *  keys: 'plain' (a write with no paste marks, on every system) or 'all'
   *  (a bracketed paste too: Windows' console key records, where the
   *  terminal reports no Win32 input mode and framed paste is not set up).
   *  `lastKeyMs`: how long after the write Codex takes in its last key (a
   *  long text read in several chunks); 0 by default. */
  pasteBurst?: { idleMs: number; keys: 'plain' | 'all'; lastKeyMs?: number }
  /** CODEX177 round 3: every Enter is a line break, however late (the F6
   *  run's Windows case d: the whole text still in the composer after it). */
  enterBreaksLine?: boolean
  /** CODEX177 round 3: a prompt comes up as Enter is pressed, and stays. */
  promptOnEnter?: Prompt
  /** CODEX177 round 4: Enter on a text opens a picker of Codex's own that
   *  replaces the composer and its footer (a bare `/model`: "Select Model and
   *  Effort", as helper/fixtures/screens/codex172-windows-system-ready.json
   *  records it, event o:3324), and it stays. */
  pickerOnEnter?: boolean
  /** #864: a plain write past 1,000 code points comes as keys and Codex folds
   *  it in pieces, a placeholder each (run 51127835755: 8,000 through the
   *  app's door was not drawn whole on Linux, 0.153.4 and 0.155.1). */
  plainInPieces?: boolean
  /** Ctrl+U changes nothing. */
  ctrlUIgnored?: boolean
  /** Codex's slash popup: while the composer holds only a command's name, its
   *  rows stand where the footer does (tui-slash-popup.txt), the names that
   *  start so, or "no matches". */
  popup?: readonly string[]
  /** TYPE44: Codex takes more than its paste burst's 8 ms between the first
   *  key of a plain write and the next, as recorded on Windows with 0.180.0
   *  with the write split by a probe. A "/" first then stands in the box alone, the command list
   *  opens, and the next "/" takes the list's first command (this name) as a
   *  completion, that "/" gone: "/p11/notes" reads "/model p11notes". */
  firstKeyAlone?: string
  /** TYPE44: the command list as Codex 0.180.0 draws it, over the composer
   *  with the footer still under it; and, over "/goal " once its space is in,
   *  the list of the words that command takes (read off that Codex's screen
   *  by the probe of this change). */
  popupAbove?: boolean
  /** TYPE44: the command list stays up over a name whose space is in. */
  popupStays?: boolean
}

/** Codex 0.172.0's model picker rows as that recording draws them (the list
 *  shortened to three models; its hint row is the picker's own footer). */
const PICKER_ROWS: ScreenLine[] = [
  plain('  Select Model and Effort'),
  plain(`${P} 1. GPT-6.2-Sol    Fast, go-to model for coding and everyday work.`),
  plain('  2. GPT-6.2-Astra  Our most capable model for complex coding and professional work.'),
  plain('  3. GPT-6.1 Terra  Efficient model that excels at visual understanding and computer use.'),
  plain(String.fromCharCode(0x2193)),
  plain(`  enter select ${DOT} esc back`),
]

/** The list of conversations `/resume` opens: its key hints are TWO rows
 *  under a rule with a position (resume_picker.rs, footer_hint_lines, at
 *  rust-v0.180.0). Wide: as a macOS run of the real CLI drew it. Narrow (64
 *  columns): the same source's compact labels, the last hint dropped. The
 *  control key is "ctrl+" on Windows and "^" on Linux (key_hint.rs). */
const HINTS_WIDE: [string, string] = [' enter resume   \u2303a archive   esc exit   \u2303c exit   tab focus sort/filter   \u2190/\u2192 change option', ' \u2303o comfortable view   \u2303t transcript   \u2303e expand   \u2191/\u2193 browse']
const HINTS_NARROW: [string, string] = [' enter resume   \u2303a archive   esc exit   \u2303c exit   tab focus', ' \u2303o comfy   \u2303t preview   \u2303e exp   \u2191/\u2193 browse']
const RESUME_HINTS: Array<[string, [string, string]]> = [
  ['wide', HINTS_WIDE],
  ['narrow', HINTS_NARROW],
  ['Windows', [' enter resume   ctrl+a archive   esc exit   ctrl+c exit   tab focus', ' ctrl+o comfy   ctrl+t preview   ctrl+e exp   \u2191/\u2193 browse']],
  ['Linux, at startup', [' enter resume   ^a archive   esc start new   ^c quit   tab focus', ' ^o dense view   ^t transcript   ^e expand   \u2191/\u2193 browse']],
  ['a search typed', [' enter fork   esc clear search   ctrl+c exit', ' ctrl+o comfy   ctrl+t preview   ctrl+e exp   \u2191/\u2193 browse']],
  ['so narrow only the keys are left', [' enter   \u2303a   esc   \u2303c', ' \u2303o   \u2303t   \u2191/\u2193']],
]
const resumeList = (hints: [string, string]): ScreenLine[] => [
  plain('    3m ago      p11 probe hold-late-1 go'),
  plain('  \u2193 more'),
  plain(`${String.fromCharCode(0x2500).repeat(40)} 1 / 25 ${DOT} 100% ${String.fromCharCode(0x2500)}`),
  ...hints.map(plain),
]

/** A write of nothing but the take-back key, once or more. */
const onlyTakeBackKeys = (data: string): boolean => [...data].every((c) => c === TAKE_BACK_KEY)

/** A simulated Codex composer, with the rule's deps over it. */
function sim(opts: SimOptions = {}) {
  const cols = opts.cols ?? 80
  const rows = opts.rows ?? 24
  let t = 0
  let pending: { text: string; drawAt: number } | null = null
  let composer = ''
  let inPieces = false
  let quit = false
  let alive = true
  const writes: Array<{ at: number; data: string }> = []
  const submitted: string[] = []

  let userTyped = false
  const settle = (): void => {
    if (pending && !opts.held && t >= pending.drawAt) {
      composer += pending.text
      pending = null
      if (opts.drawnWith && !userTyped) { composer += opts.drawnWith; userTyped = true }
    }
  }
  const promptNow = (): Prompt => (opts.prompt && t >= opts.prompt.from && t < opts.prompt.to ? opts.prompt.kind : null)
  let firstWriteAt: number | null = null
  let ctrlUSeen = false
  // CODEX177 round 3 (pasteBurst): the end of the Enter window, while one is open.
  let burstUntil: number | null = null
  let picker = false
  const burstKey = (at: number, text: string): void => {
    const idle = opts.pasteBurst?.idleMs ?? 0
    pending = pending && burstUntil !== null && at <= burstUntil ? { text: pending.text + text, drawAt: at + idle + 1 } : { text, drawAt: at + idle + 1 }
    burstUntil = at + 120
  }
  const busy = (): boolean => (opts.busyUntil ?? 0) > t || (!!opts.busyFromWrite && firstWriteAt !== null && t >= firstWriteAt && !(opts.busyEndsAtCtrlU && ctrlUSeen))

  const composerRows = (): ScreenLine[] => {
    const n = [...composer].length
    if (composer === '') return [{ text: `${P} Ask Codex to do anything`, typed: P }]
    if (n > 1000 && inPieces) return [plain(`${P} [Pasted Content 1024 chars][Pasted Content ${n - 1024} chars]`)]
    if (n > 1000) return [plain(`${P} [Pasted Content ${n - (opts.foldShortBy ?? 0)} chars]`)]
    const width = Math.max(4, (opts.wrapCols ?? cols) - 2)
    // Each line of the text starts a row of its own (#538); a long one wraps.
    const chunks: string[] = []
    for (const line of composer.split('\n')) {
      if (line === '') { chunks.push(''); continue }
      for (let i = 0; i < line.length; i += width) chunks.push(line.slice(i, i + width))
    }
    // A tab reads as spaces on a terminal's screen.
    const lines = chunks.map((c, i) => plain(i === 0 ? `${P} ${c}` : `  ${c.replace(/\t/g, '    ').replace(/^ +/, '')}`))
    const max = rows - 4
    if (lines.length <= max) return lines
    const shown = lines.slice(lines.length - max)
    shown[0] = plain(`${P} ${shown[0].text.trimStart()}`)
    return shown
  }

  const narrowed = (row: ScreenLine): ScreenLine => {
    if (!opts.narrowEmoji) return row
    let text = ''
    const staleCells: Array<[number, number]> = []
    for (const ch of row.text) {
      text += ch
      if (EMOJI_RE.test(ch)) { staleCells.push([text.length, text.length + 1]); text += String.fromCharCode(0x2500) }
    }
    return staleCells.length === 0 ? row : Object.assign(plain(text), { staleCells })
  }

  const readScreen = (): ScreenLine[] => {
    settle()
    if (quit) return [plain('PS C:\\dev\\demo>')]
    if (picker) return PICKER_ROWS
    const head = [plain('  Tip: New Build faster with Codex.')]
    const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
    const kind = promptNow()
    if (kind === 'approval') return [...head, plain('  Allow the conductor MCP server to run tool "canvas_render"?'), plain(`  ${P} 1. Allow`), plain('  enter to submit | esc to cancel')]
    if (kind === 'sandbox') return [...head, plain('  Set up the Codex agent sandbox to protect your files and control network access.'), plain(`${P} 1. Set up default sandbox (requires Administrator permissions)`), plain('  Press enter to confirm or esc to go back')]
    if (kind === 'trust') return [...head, plain('  Do you trust the contents of this directory?'), plain(`${P} 1. Yes, continue`), plain('  Press enter to continue')]
    // As the F6 check's CI run on macOS drew 0.157.1's (2.1.3-beta.31).
    if (kind === 'trust157') return [plain('  Folder access'), plain('  /private/var/folders/demo/work'), plain('  Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder settings'), plain('  can run code automatically, even without a model request. Continue only if you trust these files. Your trust'), plain('  decision will be saved.'), plain(`${P} 1. Trust and continue`), plain('  2. Quit'), plain(`  enter continue ${DOT} esc quit`)]
    if (kind === 'offer') return [...head, plain('  Meet GPT-6 Sol'), plain(''), plain('  Our latest Sol is more intelligent and more efficient so your usage limits go further.'), plain(''), plain(`${P} 1. Try new model`), plain('  2. Use existing model'), plain(''), plain(`  enter/esc confirm ${DOT} ctrl+c quit`)]
    const rule = opts.borders ? [plain(String.fromCharCode(0x2500).repeat(cols))] : []
    if (opts.popup && (opts.popupStays ? /^\/[^\s/]* ?$/ : /^\/[^\s/]*$/).test(composer)) {
      const names = opts.popup.filter((n) => n.startsWith(composer.trimEnd()))
      const list = names.length > 0 ? names.map((n, i) => plain(`${opts.popupAbove && i === 0 ? `${P} ` : '  '}${n}  a command of Codex's own`)) : [plain('  no matches')]
      return opts.popupAbove ? [...head, ...list, ...composerRows(), footer] : [...head, ...composerRows(), plain(''), ...list]
    }
    if (opts.popupAbove && composer === '/goal ') return [...head, plain(`${P} clear`), plain('  edit'), plain('  pause'), plain('  resume'), plain(`${P} /goal`), footer]
    return [...head, ...(busy() ? [plain('\u2022 Working (2s \u2022 esc to interrupt)')] : []), ...rule, ...composerRows().map(narrowed), ...rule, footer]
  }

  const deps: ComposerSubmitDeps = {
    readScreen,
    size: () => ({ cols, rows }),
    write: (data) => {
      writes.push({ at: t, data })
      settle()
      if (data === ENTER) {
        if (opts.promptOnEnter) opts.prompt = { kind: opts.promptOnEnter, from: t, to: Number.POSITIVE_INFINITY }
        if (opts.enterBreaksLine || (opts.pasteBurst && burstUntil !== null && t <= burstUntil)) {
          // A line break in the burst, drawn with its next flush.
          burstKey(t, '\n')
          return
        }
        if (pending || composer === '') return // swallowed: nothing drawn yet
        submitted.push(composer)
        composer = ''
        if (opts.pickerOnEnter) picker = true
        return
      }
      // One write may hold the take-back key more than once: each is a key of its own.
      const takingBack = data !== '' && onlyTakeBackKeys(data)
      if ((opts.pasteBurst || opts.enterBreaksLine) && (takingBack || data === TAKE_BACK_JOIN_KEY)) {
        // A key that is no character ends the burst: its keys are drawn first.
        if (pending) { composer += pending.text; pending = null }
        burstUntil = null
      }
      if (takingBack && opts.ctrlUIgnored) return
      if (takingBack) {
        // F6: the line the cursor (at the end) is on, to its start, or at its start the line break before it; a folded
        // paste is one placeholder, cleared whole.
        ctrlUSeen = true
        pending = null
        for (let i = 0; i < data.length; i++) {
          if ([...composer].length > 1000) { composer = ''; continue }
          const bol = composer.lastIndexOf('\n') + 1
          composer = composer.slice(0, bol < composer.length ? bol : Math.max(0, bol - 1))
        }
        return
      }
      if (data === TAKE_BACK_JOIN_KEY) { composer = [...composer].slice(0, -1).join(''); return }
      if (data === CTRL_C) { if (composer === '') quit = true; return }
      let text = data
      if (firstWriteAt === null) firstWriteAt = t
      inPieces = !!opts.plainInPieces && !data.startsWith(PASTE_START) && [...data].length > 1000
      if (data.startsWith(PASTE_START) && data.endsWith(PASTE_END)) {
        text = opts.pasteNotTaken
          ? `[200~${data.slice(PASTE_START.length, -PASTE_END.length)}[201~`
          : data.slice(PASTE_START.length, -PASTE_END.length)
        if (opts.pasteDropsAstral) text = [...text].filter((ch) => (ch.codePointAt(0) ?? 0) <= 0xffff).join('')
      }
      // Into an empty box only: a later write's "/" finds no list open over words already there.
      if (opts.firstKeyAlone && data.startsWith('/') && composer === '' && !pending) {
        const next = data.indexOf('/', 1)
        if (next > 0) text = `${opts.firstKeyAlone} ${data.slice(1, next)}${data.slice(next + 1)}`
      }
      if (opts.pasteBurst && (opts.pasteBurst.keys === 'all' || !data.startsWith(PASTE_START))) burstKey(t + (opts.pasteBurst.lastKeyMs ?? 0), text)
      else {
        // An explicit paste ends any burst (clear_after_explicit_paste).
        burstUntil = null
        pending = { text, drawAt: t + (opts.drawMs ?? ((n) => 250 + n * 0.3))([...text].length) }
      }
      if (opts.promptOnWrite) opts.prompt = { kind: opts.promptOnWrite, from: t, to: t + (opts.promptOnWriteMs ?? Number.POSITIVE_INFINITY) }
    },
    live: () => alive && !quit,
    now: () => t,
    sleep: async (ms) => { t += Math.max(0, ms) },
  }
  return {
    deps, writes, submitted,
    end: () => { alive = false },
    get now() { return t },
    get composer() { settle(); return composer },
    advanceTo: (to: number) => { t = Math.max(t, to) },
  }
}

const noCtrlC = (writes: Array<{ data: string }>): void => {
  for (const w of writes) expect(w.data.includes(CTRL_C), 'no write ever holds Ctrl+C').toBe(false)
}

describe('the submit primitive: typed, confirmed, then Enter', () => {
  it('types the marker in one write and submits it once the screen shows it, byte for byte', async () => {
    const s = sim()
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(s.submitted).toEqual([MARKER])
    noCtrlC(s.writes)
  })

  it('a slow draw gets no early Enter: the poll waits for the whole text (PB9: 26 characters not drawn at 0.4 s)', async () => {
    const s = sim({ drawMs: () => 1_200 })
    const r = await submitToCodexComposer('P89-MARKER-0123456789abcde', s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    const typedAt = s.writes[0].at
    const enter = s.writes.find((w) => w.data === ENTER)!
    expect(enter.at - typedAt).toBeGreaterThanOrEqual(1_200)
    expect(s.submitted).toEqual(['P89-MARKER-0123456789abcde'])
  })

  it('a text wrapped over several rows is confirmed by codexTextTyped (exact mode, up to 1,000 code points)', async () => {
    const text = ascii(1_000)
    const s = sim({ cols: 200, rows: 38 })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.submitted).toEqual([text])
  })

  it('folded mode from 1,001 code points: Enter only once the placeholder names exactly N', async () => {
    const text = ascii(8_000)
    const s = sim({ drawMs: () => 2_850 })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${text}${PASTE_END}`, ENTER])
    expect(s.writes[1].at - s.writes[0].at).toBeGreaterThanOrEqual(2_850)
    expect(s.submitted).toEqual([text])
  })

  it('a placeholder naming another count is never this text: taken back, not delivered', async () => {
    const text = ascii(2_000)
    const s = sim({ foldShortBy: 1 })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${text}${PASTE_END}`, TAKE_BACK_KEY])
    expect(s.submitted).toEqual([])
    expect(s.composer).toBe('')
  })
})

describe('the band neither mode confirms: a visible text taller than the composer', () => {
  it('refused untyped when it cannot fit the composer at this pane size (1,000 code points at 80 by 16)', async () => {
    const s = sim({ cols: 80, rows: 16 })
    const r = await submitToCodexComposer(ascii(1_000), s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'too-tall' })
    expect(s.writes).toEqual([])
  })

  it('one that reached the composer\'s full height anyway is taken back and reported too tall', async () => {
    // Codex wraps narrower than the estimate assumed: the composer fills to
    // rows minus 4 and its first rows scroll out of sight.
    const s = sim({ cols: 80, rows: 24, wrapCols: 20 })
    const text = ascii(600)
    expect(estimateComposerRows(text, 80)).toBeLessThanOrEqual(20)
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'too-tall' })
    expect(s.writes.map((w) => w.data)).toEqual([text, TAKE_BACK_KEY])
    expect(s.composer).toBe('')
    noCtrlC(s.writes)
  })
})

describe('take-back: Ctrl+U only, after the ingestion window', () => {
  it('a write never drawn (PB9\'s held text) is taken back after its window and reported not delivered', async () => {
    const text = ascii(8_000)
    const s = sim({ held: true })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    const [typed, back] = s.writes
    expect(typed.data).toBe(`${PASTE_START}${text}${PASTE_END}`)
    expect(back.data).toBe(TAKE_BACK_KEY)
    expect(back.at - typed.at).toBeGreaterThanOrEqual(submitIngestionWindowMs(8_000))
    expect(back.at - typed.at).toBeGreaterThanOrEqual(SUBMIT_FOLDED_CONFIRM_MS)
    expect(s.writes).toHaveLength(2)
    noCtrlC(s.writes)
  })

  it('a short write never drawn: the exact mode\'s bound, then Ctrl+U', async () => {
    const s = sim({ held: true })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, TAKE_BACK_KEY])
    expect(s.writes[1].at - s.writes[0].at).toBeGreaterThanOrEqual(SUBMIT_EXACT_CONFIRM_MS)
  })

  it('takeBack false (the clipboard route, ADR-032 decision 6): a write never drawn is reported not drawn, and no Ctrl+U is sent', async () => {
    const s = sim({ held: true })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000, takeBack: false })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
    expect(s.now - s.writes[0].at).toBeGreaterThanOrEqual(SUBMIT_EXACT_CONFIRM_MS)
    noCtrlC(s.writes)
  })

  it('green on 713c585f too: takeBack true is the default for every other caller, so the same write is taken back', async () => {
    const s = sim({ held: true })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000, takeBack: true })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, TAKE_BACK_KEY])
  })

  it('the ingestion window grows with the text (PB9: up to about 2.9 s at 8,000 code points)', () => {
    expect(submitIngestionWindowMs(200)).toBeGreaterThanOrEqual(250)
    expect(submitIngestionWindowMs(8_000)).toBeGreaterThanOrEqual(2_900)
    expect(submitIngestionWindowMs(8_000)).toBeGreaterThan(submitIngestionWindowMs(1_000))
  })
})

describe('never into a prompt', () => {
  it.each(['approval', 'sandbox', 'trust', 'offer'] as const)('waits while the %s screen is up, and types only at the ready composer after it', async (kind) => {
    const s = sim({ prompt: { kind, from: 0, to: 3_000 } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes[0].at).toBeGreaterThanOrEqual(3_000)
  })

  // What the user is told: prompt-on-screen is "Codex was showing a question of
  // its own ... Answer it in the session first"; busy-timeout would say Codex
  // "was still working", which it is not while it waits for a model choice.
  it.each(['approval', 'offer'] as const)('a prompt that stays up past the wait (%s): not delivered as a prompt on screen, nothing typed', async (kind) => {
    const s = sim({ prompt: { kind, from: 0, to: 60_000 } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    // 2.1.3-beta.37 (recheck round 5): a question that was up for the whole
    // wait, before anything was written, carries no `typed` flag.
    expect(r).toStrictEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual([])
  })

  it('ready on two reads 300 ms apart: a prompt that comes up between them stops the write', async () => {
    // Ready at the first read, the approval form at the second.
    const s = sim({ prompt: { kind: 'approval', from: 100, to: 2_000 } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes[0].at).toBeGreaterThanOrEqual(2_000)
  })

  it('a prompt on the re-read right after the write: no further key, not delivered', async () => {
    // The approval form comes up as the text is written: the race window
    // between the second ready read and the write.
    // It is up only for a moment: the re-read catches it; a later poll would not.
    const s = sim({ promptOnWrite: 'approval', promptOnWriteMs: 50 })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    // 2.1.3-beta.37 (recheck round 5): the line was written before the prompt
    // came up, so it may still be in the input box: the answer says `typed`.
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
  })

  it('a prompt that comes up before the text is confirmed: no further key', async () => {
    const s = sim({ drawMs: () => 2_000, prompt: { kind: 'approval', from: 1_000, to: 60_000 } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
  })
})

describe('busy, gone, refused', () => {
  it('waits while a turn runs, then delivers', async () => {
    const s = sim({ busyUntil: 20_000 })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 120_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes[0].at).toBeGreaterThanOrEqual(20_000)
  })

  it('a turn longer than the wait: busy-timeout, nothing typed', async () => {
    const s = sim({ busyUntil: 200_000 })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 120_000 })
    expect(r).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toEqual([])
  })

  it('the session ends while it waits: session-gone, nothing more', async () => {
    const s = sim({ busyUntil: 200_000 })
    const run = submitToCodexComposer(MARKER, { ...s.deps, sleep: async (ms) => { await s.deps.sleep(ms); if (s.now > 5_000) s.end() } }, { readyWaitMs: 120_000 })
    expect(await run).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([])
  })

  it('something already typed at the composer is never added to', async () => {
    const s = sim()
    s.deps.write('half a thought')
    s.advanceTo(2_000)
    const writesBefore = s.writes.length
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 1_000 })
    expect(r).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toHaveLength(writesBefore)
  })

  it.each([
    ['a newline', `Review #3${String.fromCharCode(10)}rm -rf .`],
    ['a carriage return', `Review #3${String.fromCharCode(13)}`],
    ['an escape', `Review${String.fromCharCode(27)}[2J`],
    ['a DEL', `Review${String.fromCharCode(127)}`],
    ['a C1 control', `Review${String.fromCharCode(0x9b)}`],
    ['a character outside the BMP', `Review ${String.fromCodePoint(0x1f680)}`],
    ['a lone surrogate', `Review ${String.fromCharCode(0xd83d)}`],
    ['nothing', ''],
  ])('refuses a text holding %s, typing nothing', async (_name, text) => {
    expect(submitTextRefusal(text)).toBe('refused-text')
    const s = sim()
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 1_000 })).toEqual({ delivered: false, reason: 'refused-text' })
    expect(s.writes).toEqual([])
  })

  it('takes the canvas marker lines as written, U+2014 and U+00B7 included (PB3)', () => {
    expect(submitTextRefusal(MARKER)).toBeNull()
    expect(submitTextRefusal(`Approved v7 on the canvas ${DOT} canvas_version_verdict recorded`)).toBeNull()
  })
})

describe('every read waits for the screen to draw what the session has sent (ADR-009 round 1)', () => {
  // A pane parses the session's output a moment after main receives it: the
  // screen a read sees ("drawn") can be behind what has arrived ("received").
  // `settle` draws everything received; a read before it would be stale.
  const head = [plain('  Tip: New Build faster with Codex.')]
  const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
  const READY_SCREEN: ScreenLine[] = [...head, { text: `${P} Ask Codex to do anything`, typed: P }, footer]
  const TRUST_SCREEN: ScreenLine[] = [...head, plain('  Do you trust the contents of this directory?'), plain(`${P} 1. Yes, continue`), plain('  Press enter to continue')]

  function lagging(opts: { onSleep?: (ms: number) => void; onWrite?: (data: string) => void; drawn?: boolean } = {}) {
    let t = 0
    let received = READY_SCREEN
    let drawn = READY_SCREEN
    let staleReads = 0
    const writes: string[] = []
    const logs: string[] = []
    const deps: ComposerSubmitDeps = {
      readScreen: () => { if (drawn !== received) staleReads++; return drawn },
      settle: async () => {
        if (opts.drawn === false) return false
        drawn = received
        return true
      },
      size: () => ({ cols: 80, rows: 24 }),
      write: (data) => { writes.push(data); opts.onWrite?.(data) },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += Math.max(0, ms); opts.onSleep?.(ms) },
      log: (msg) => { logs.push(msg) },
    }
    return { deps, writes, logs, receive: (lines: ScreenLine[]) => { received = lines }, get staleReads() { return staleReads } }
  }

  it('[host] a trust prompt that arrived before the second ready read stops it: nothing is typed', async () => {
    let arrived = false
    const s = lagging({ onSleep: () => { if (!arrived) { arrived = true; s.receive(TRUST_SCREEN) } } })
    const r = await submitToCodexComposer('1 how do I add an account?', s.deps, { readyWaitMs: 2_000 })
    expect(r).toStrictEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual([])
    expect(s.staleReads).toBe(0)
  })

  it('[host] a prompt that arrived as the text was typed is read by the read after the write: no further key', async () => {
    const s = lagging({ onWrite: (data) => { if (data !== '\r') s.receive(TRUST_SCREEN) } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 2_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes).toEqual([MARKER])
    expect(s.logs).toContain('a prompt came up as the text was typed; no further key sent')
    expect(s.staleReads).toBe(0)
  })

  it('[host] a screen not drawn in time gives no reading: nothing is typed', async () => {
    const s = lagging({ drawn: false })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 1_000 })
    expect(r).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toEqual([])
  })
})

describe('the take-back key needs a reading of the screen (ADR-009 round 2)', () => {
  // The pane stops drawing once the text is written (an output flood, or a
  // prompt drawn meanwhile): with no reading nothing says no prompt is up, so
  // nothing is taken back, and the text is reported not drawn.
  const head = [plain('  Tip: New Build faster with Codex.')]
  const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
  const READY_SCREEN: ScreenLine[] = [...head, { text: `${P} Ask Codex to do anything`, typed: P }, footer]
  const TRUST_SCREEN: ScreenLine[] = [...head, plain('  Do you trust the contents of this directory?'), plain(`${P} 1. Yes, continue`), plain('  Press enter to continue')]

  function stalled(how: 'not-drawn' | 'unreadable') {
    let t = 0
    let written = false
    const writes: string[] = []
    const logs: string[] = []
    const deps: ComposerSubmitDeps = {
      // The real screen shows the trust prompt from the moment the text is written.
      readScreen: () => (written ? (how === 'unreadable' ? null : TRUST_SCREEN) : READY_SCREEN),
      settle: async () => (how === 'not-drawn' ? !written : true),
      size: () => ({ cols: 120, rows: 40 }),
      write: (data) => { writes.push(data); written = true },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += Math.max(0, ms) },
      log: (msg) => { logs.push(msg) },
    }
    return { deps, writes, logs }
  }

  it.each(['not-drawn', 'unreadable'] as const)('[host] the screen %s after the write: no take-back key, no Enter, reported not drawn', async (how) => {
    const s = stalled(how)
    const r = await submitToCodexComposer('1 how do I add an account', s.deps, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(['1 how do I add an account'])
    expect(s.writes).not.toContain(TAKE_BACK_KEY)
    expect(s.logs).toContain('the text was not confirmed and the screen cannot be read; nothing taken back')
  })

  // 2.1.3-beta.37 (recheck round 5): the text was written and never confirmed,
  // and a prompt comes up on the read that decides the take-back. Nothing is
  // taken back, so the line may still be in the input box: the answer says
  // `typed`, as the two post-write answers above do. Mutant: drop the flag at
  // this return: this goes red.
  it('[host] a prompt up at the take-back read, after the text was written and never confirmed: nothing taken back, answered prompt-on-screen with typed', async () => {
    let t = 0
    let wroteAt = -1
    let readsAfterWindow = 0
    const writes: string[] = []
    const logs: string[] = []
    const deps: ComposerSubmitDeps = {
      // Ready and empty (the text never drawn) until the confirm window has
      // run out; then the first read is still ready, the next is the prompt.
      readScreen: () => {
        if (wroteAt >= 0 && t >= wroteAt + SUBMIT_EXACT_CONFIRM_MS) readsAfterWindow++
        return readsAfterWindow >= 2 ? TRUST_SCREEN : READY_SCREEN
      },
      settle: async () => true,
      size: () => ({ cols: 120, rows: 40 }),
      write: (data) => { writes.push(data); if (wroteAt < 0) wroteAt = t },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += Math.max(0, ms) },
      log: (msg) => { logs.push(msg) },
    }
    const r = await submitToCodexComposer('1 how do I add an account', deps, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(writes).toEqual(['1 how do I add an account'])
    expect(logs).toContain('the text was not confirmed and a prompt is up; nothing taken back')
  })

  // The merge into beta.37 (merge check NIT): a prompt that comes up while
  // the take-back key is sent may take that key, and the text stays in the
  // input box. Unless the composer was read empty first, the answer says
  // `typed` as well, as a5b01dc55's answers after the write do. Red first:
  // answered { delivered: false, reason: 'not-drawn' } before.
  const takeBackMeetsPrompt = (emptyFirst: boolean) => {
    // Codex takes the Enter as a line break, so the text is taken back: a
    // round for that line break, then one for the text's own line.
    const s = sim({ enterBreaksLine: true })
    let started = false
    let shownEmpty = false
    const keys: string[] = []
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => {
        keys.push(data)
        const takingBack = onlyTakeBackKeys(data)
        if (takingBack) started = true
        // Not emptyFirst: the prompt takes the keys, and the text stays.
        if (!takingBack || emptyFirst) s.deps.write(data)
      },
      readScreen: () => {
        if (!started) return s.deps.readScreen()
        if (!emptyFirst) return TRUST_SCREEN
        if (s.composer !== '') return s.deps.readScreen()
        if (shownEmpty) return TRUST_SCREEN
        shownEmpty = true
        // Read empty while a turn's row shows (busy, so not yet ready).
        const rows = s.deps.readScreen()
        return [rows[0], plain('\u2022 Working (2s \u2022 esc to interrupt)'), ...rows.slice(1)]
      },
    }
    return { s, deps, keys }
  }

  it('a prompt that comes up as the text is taken back, the composer never read empty: not drawn, with typed', async () => {
    const { s, deps, keys } = takeBackMeetsPrompt(false)
    const logs: string[] = []
    const r = await submitToCodexComposer(MARKER, { ...deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(keys).toEqual([MARKER, ENTER, TAKE_BACK_KEY.repeat(3)])
    expect(s.submitted).toEqual([])
    expect(logs).toContain('a prompt came up as the text was taken back; no further key sent')
  })

  it('a prompt that comes up as the text is taken back, after the composer was read empty: not drawn, and typed, its Enter having gone', async () => {
    const { deps, keys } = takeBackMeetsPrompt(true)
    const logs: string[] = []
    const r = await submitToCodexComposer(MARKER, { ...deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(keys).toEqual([MARKER, ENTER, TAKE_BACK_KEY.repeat(3)])
    expect(logs).toContain('a prompt came up as the text was taken back; no further key sent')
  })

  it('[host] a composer grown to its full height, then a screen that cannot be read at the take-back: nothing taken back, reported not drawn', async () => {
    const s = sim({ cols: 80, rows: 24, wrapCols: 20 })
    const text = ascii(600)
    let wroteAt = -1
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => { if (wroteAt < 0) wroteAt = s.now; s.deps.write(data) },
      // Drawn until the exact mode's bound has run out, never after.
      settle: async () => wroteAt < 0 || s.now < wroteAt + SUBMIT_EXACT_CONFIRM_MS,
    }
    const r = await submitToCodexComposer(text, deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([text])
  })
})

describe('codexComposerDraft: what the composer holds, as the take-back reads it (PR #746 review)', () => {
  const head = plain('  Tip: New Build faster with Codex.')
  const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
  const empty: ScreenLine = { text: `${P} Ask Codex to do anything`, typed: P }

  it('nothing, or Codex\'s placeholder, reads empty; with the shortcuts hint under the footer too', () => {
    expect(codexComposerDraft([head, empty, footer])).toBe('')
    expect(codexComposerDraft([head, empty, footer, plain('  ? for shortcuts')])).toBe('')
  })

  it('a text wrapped onto indented rows reads whole, its spaces dropped', () => {
    expect(codexComposerDraft([head, plain(`${P} alpha beta`), plain('  gamma delta'), footer])).toBe('alphabetagammadelta')
  })

  it('a prompt on screen, no composer, or no footer under it: cannot be read', () => {
    expect(codexComposerDraft([head, plain('  Do you trust the contents of this directory?'), plain(`${P} 1. Yes, continue`), plain('  Press enter to continue')])).toBeNull()
    expect(codexComposerDraft([head, footer])).toBeNull()
    expect(codexComposerDraft([head, plain(`${P} alpha`)])).toBeNull()
    expect(codexComposerDraft(null)).toBeNull()
  })
})

describe('the take-back clears only what the rule typed (PR #746 review)', () => {
  // Ctrl+U clears the whole composer. On 8bbd33ad it went into any readable
  // screen with no prompt up, so the user's own typing beside the text was
  // cleared with it; the Watchdog's own rule before A2 left such a composer
  // alone. Ownership is read by codexComposerDraft (spaces dropped).
  it('the user typed beside the text before it was confirmed: nothing taken back, their text stays', async () => {
    const s = sim({ drawnWith: ' and mine' })
    const logs: string[] = []
    const r = await submitToCodexComposer(MARKER, { ...s.deps, log: (m) => { logs.push(m) } }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
    expect(s.composer).toBe(`${MARKER} and mine`)
    expect(s.submitted).toEqual([])
    expect(logs).toContain('the text was not confirmed and the composer holds more than it typed; nothing taken back')
    noCtrlC(s.writes)
  })

  it('a folded text with the user\'s typing after its placeholder: nothing taken back', async () => {
    const text = ascii(2_000)
    let t = 0
    let written = false
    const writes: string[] = []
    const head = plain('  Tip: New Build faster with Codex.')
    const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
    const deps: ComposerSubmitDeps = {
      readScreen: () => [head, written ? plain(`${P} [Pasted Content 2000 chars] and mine`) : { text: `${P} Ask Codex to do anything`, typed: P }, footer],
      size: () => ({ cols: 120, rows: 40 }),
      write: (data) => { writes.push(data); written = true },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += Math.max(0, ms) },
    }
    const r = await submitToCodexComposer(text, deps, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(writes).toEqual([`${PASTE_START}${text}${PASTE_END}`])
  })
})

describe('a caller\'s bound from its call, and its say before typing (PR #746 review)', () => {
  // The Watchdog's retry (session-input submitRetry) waits behind any other
  // submission for the run. Its 5 s counts from when it asked (readyBy), and
  // its incident must still be on when it is typed (stillWanted). 8bbd33ad
  // took neither option.
  it('readyBy already past when its turn comes (it waited behind another): nothing read, nothing typed, busy-timeout', async () => {
    const s = sim()
    s.advanceTo(8_000)
    let reads = 0
    const deps: ComposerSubmitDeps = { ...s.deps, readScreen: () => { reads++; return s.deps.readScreen() } }
    const r = await submitToCodexComposer(MARKER, deps, { readyWaitMs: 5_000, readyBy: 7_000 })
    expect(r).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toEqual([])
    expect(reads).toBe(0)
  })

  it('readyBy ends the wait before readyWaitMs would: a composer that comes free after it gets nothing', async () => {
    const s = sim({ busyUntil: 3_000 })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000, readyBy: 2_000 })
    expect(r).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toEqual([])
    expect(s.now).toBeLessThan(3_000)
  })

  it('green on 8bbd33ad too: without readyBy the same wait delivers (the bound is only a caller\'s that sets it)', async () => {
    const s = sim({ busyUntil: 3_000 })
    expect(await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    expect(s.submitted).toEqual([MARKER])
  })

  it('stillWanted no at the start: nothing read, nothing typed, answered session-gone', async () => {
    const s = sim()
    let reads = 0
    const logs: string[] = []
    const deps: ComposerSubmitDeps = { ...s.deps, readScreen: () => { reads++; return s.deps.readScreen() }, log: (m) => { logs.push(m) } }
    const r = await submitToCodexComposer(MARKER, deps, { readyWaitMs: 5_000, stillWanted: () => false })
    expect(r).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([])
    expect(reads).toBe(0)
    expect(logs).toContain('its caller no longer wants it; nothing typed')
  })

  it('stillWanted turning to no while it waits for a turn to end: nothing typed', async () => {
    const s = sim({ busyUntil: 3_000 })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000, stillWanted: () => s.now < 1_000 })
    expect(r).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([])
    expect(s.now).toBeLessThan(3_000)
  })

  it('stillWanted turning to no between the second ready read and the write: nothing typed', async () => {
    const s = sim()
    let asks = 0
    // The first ask is before the first read; the second, just before the write.
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 5_000, stillWanted: () => ++asks < 2 })
    expect(r).toEqual({ delivered: false, reason: 'session-gone' })
    expect(asks).toBe(2)
    expect(s.writes).toEqual([])
  })

  it('a stillWanted that throws is a no: nothing typed', async () => {
    const s = sim()
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 5_000, stillWanted: () => { throw new Error('gone') } })
    expect(r).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([])
  })

  it('at a ready prompt the caller is told once, as the text is about to be written', async () => {
    const s = sim()
    const told: number[] = []
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 5_000, stillWanted: (writing?: boolean) => { if (writing) told.push(s.writes.length); return true } })
    expect(r).toEqual({ delivered: true })
    expect(told).toEqual([0])
  })

  it('green on 8bbd33ad too: never asked once the text is typed, so what was typed is confirmed and submitted', async () => {
    const s = sim()
    let typed = false
    const deps: ComposerSubmitDeps = { ...s.deps, write: (data) => { typed = true; s.deps.write(data) } }
    const r = await submitToCodexComposer(MARKER, deps, { readyWaitMs: 5_000, stillWanted: () => !typed })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(s.submitted).toEqual([MARKER])
  })
})

describe('2.1.3-beta.31 (#538 change 4): a text with line breaks, a tab or an emoji, as one bracketed paste', () => {
  const LF = String.fromCharCode(10)
  const CRLF = String.fromCharCode(13, 10)
  const TAB = String.fromCharCode(9)
  const ESC = String.fromCharCode(27)
  const PARTY = String.fromCodePoint(0x1f389)
  const paste = (body: string): string => `${PASTE_START}${body}${PASTE_END}`
  const TWO_SHORT = `Stand-up in five minutes.${LF}Bring the release notes.`

  it('a two-line announcement under 64 characters: one bracketed paste, then Enter as its own write once the composer shows both lines', async () => {
    expect(TWO_SHORT.length).toBeLessThan(64)
    const s = sim()
    const r = await submitToCodexComposer(TWO_SHORT, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(TWO_SHORT), ENTER])
    expect(s.submitted).toEqual([TWO_SHORT])
    noCtrlC(s.writes)
  })

  it('a two-line announcement over 256 characters: the same, its lines wrapped over several rows', async () => {
    const text = `${ascii(180)}${LF}${ascii(140)}`
    expect(text.length).toBeGreaterThan(256)
    const s = sim()
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), ENTER])
    expect(s.submitted).toEqual([text])
  })

  it('line breaks go as LF: a CRLF and a lone CR are written as LF, so no CR can act as Enter', async () => {
    const s = sim()
    const r = await submitToCodexComposer(`one${CRLF}two${String.fromCharCode(13)}three`, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(r).toEqual({ delivered: true })
    expect(s.writes[0].data).toBe(paste(`one${LF}two${LF}three`))
    expect(s.writes[0].data.includes(String.fromCharCode(13))).toBe(false)
    expect(pasteBody(`a${CRLF}b`)).toBe(`a${LF}b`)
  })

  it('an empty line and a tab are kept, and confirmed on the composer rows', async () => {
    const text = `Agenda:${LF}${LF}${TAB}one${LF}${TAB}two`
    const s = sim()
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.submitted).toEqual([text])
  })

  it('an emoji the composer keeps is sent (F6: Linux and macOS)', async () => {
    const text = `Ship it ${PARTY}${LF}Thanks all`
    const kept = sim()
    expect(await submitToCodexComposer(text, kept.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(kept.submitted).toEqual([text])
  })

  it.each([
    ['a two-line text', `Ship it ${PARTY}${LF}Thanks all`, 1],
    ['a one-line text', `Ship it ${PARTY} now ${PARTY}`, 2],
    ['a folded text', `${ascii(600)} ${PARTY}${LF}${ascii(600)}`, 1],
  ])('plan D24: %s whose emoji the composer drops (F6: Windows) is sent without it once the rest is shown whole, and the answer counts what was left out', async (_name, text, count) => {
    const dropped = sim({ pasteDropsAstral: true, drawMs: () => 2_000 })
    expect(await submitToCodexComposer(text, dropped.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true, leftOut: count })
    expect(dropped.writes.map((w) => w.data)).toEqual([paste(text), ENTER])
    expect(dropped.submitted).toEqual([text.split(PARTY).join('')])
    noCtrlC(dropped.writes)
  })

  it('plan D24: a composer that keeps the emoji is answered sent with no count, even while it draws slowly', async () => {
    const s = sim({ drawMs: () => 2_000 })
    const text = `Ship it ${PARTY}${LF}Thanks all`
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.submitted).toEqual([text])
  })

  it('plan D24: a text holding nothing but emoji, all dropped, is never sent empty: not delivered, no Enter', async () => {
    const s = sim({ pasteDropsAstral: true })
    expect(await submitToCodexComposer(`${PARTY}${PARTY}`, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data).includes(ENTER)).toBe(false)
    expect(s.submitted).toEqual([])
  })

  it('a dropped emoji with the user\'s typing beside the rest is neither left as the app\'s nor taken back', async () => {
    const text = `Ship it ${PARTY}${LF}Thanks all`
    const s = sim({ pasteDropsAstral: true, drawnWith: ' mine' })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text)])
    expect(s.composer).toBe(`Ship it ${LF}Thanks all mine`)
  })

  it('a paste of several lines not confirmed is taken back by two Ctrl+U for each line less one, in one write (F6: one left the first line)', async () => {
    const s = sim({ pasteNotTaken: true })
    const text = `one${LF}two${LF}three`
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), TAKE_BACK_KEY.repeat(5)])
    expect(s.composer).toBe('')
    expect(s.submitted).toEqual([])
  })

  it('fix round 1: a paste with an empty line between two, not confirmed, is taken back whole', async () => {
    const s = sim({ pasteNotTaken: true })
    const text = `one${LF}${LF}three`
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.composer).toBe('')
    expect(s.submitted).toEqual([])
    noCtrlC(s.writes)
  })

  it('fix round 1: a paste that ends in a line break, drawn but never confirmed (a turn shows), is taken back whole', async () => {
    const s = sim({ busyFromWrite: true })
    const text = `one${LF}two${LF}`
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), TAKE_BACK_KEY.repeat(5)])
    expect(s.composer).toBe('')
    expect(s.submitted).toEqual([])
  })

  describe('fix round 2 (the recheck): the take-back leaves no line break and no line behind', () => {
    const EMPTY_LINES = `${LF}${LF}Hello`
    const SPACE_LINES = `  ${LF}${TAB}${LF}Hello`
    const sequence = (text: string, keys: string[]): string[] => [paste(text), ...keys]

    it.each([
      ['a turn on screen the whole time (the composer reads empty, never ready)', { busyFromWrite: true }],
      ['a turn that ends as the take-back starts (the composer reads ready once it is empty)', { busyFromWrite: true, busyEndsAtCtrlU: true }],
      ['the paste not taken (its marks typed first)', { pasteNotTaken: true }],
    ])('a paste that begins with blank lines, not confirmed, is taken back whole, the blank lines too: %s', async (_name, opts) => {
      for (const text of [EMPTY_LINES, SPACE_LINES]) {
        const s = sim(opts)
        expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
        expect(s.writes.map((w) => w.data), JSON.stringify(text)).toEqual(sequence(text, [TAKE_BACK_KEY.repeat(5)]))
        expect(s.composer, JSON.stringify(text)).toBe('')
        expect(s.submitted).toEqual([])
        noCtrlC(s.writes)
      }
    })

    it('a composer read empty right after the take-back gets no further key: the keys went in one write', async () => {
      // From the take-back on, the screen shows the composer empty.
      const s = sim({ busyFromWrite: true })
      const empty = [plain('  Tip: New Build faster with Codex.'), { text: `${P} Ask Codex to do anything`, typed: P }, plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)]
      const deps: ComposerSubmitDeps = { ...s.deps, readScreen: () => (s.writes.some((w) => onlyTakeBackKeys(w.data)) ? empty : s.deps.readScreen()) }
      const text = `one${LF}two`
      await submitToCodexComposer(text, deps, { readyWaitMs: 10_000, paste: true })
      expect(s.writes.map((w) => w.data)).toEqual(sequence(text, [TAKE_BACK_KEY.repeat(3)]))
    })

    it.each([
      ['its last line', `Hi${LF}${PARTY}`, [TAKE_BACK_KEY.repeat(3)]],
      ['a line between two', `Hi${LF}${PARTY}${LF}there`, [TAKE_BACK_KEY.repeat(5)]],
    ])('a line of nothing but emoji, dropped by the composer (Windows), is counted like any other: %s', async (_name, text, keys) => {
      const s = sim({ pasteDropsAstral: true, busyFromWrite: true })
      expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
      expect(s.writes.map((w) => w.data)).toEqual(sequence(text, keys))
      expect(s.composer).toBe('')
      expect(s.submitted).toEqual([])
    })

    it('the same text on a composer that keeps its emoji (Linux, macOS) is taken back whole too, by the same keys', async () => {
      const text = `Hi${LF}${PARTY}`
      const s = sim({ busyFromWrite: true })
      expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
      expect(s.writes.map((w) => w.data)).toEqual(sequence(text, [TAKE_BACK_KEY.repeat(3)]))
      expect(s.composer).toBe('')
    })
  })

  it('a paste the session does not take as one (its marks typed) is never confirmed, never sent, and taken back whole', async () => {
    const s = sim({ pasteNotTaken: true })
    expect(await submitToCodexComposer(TWO_SHORT, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([paste(TWO_SHORT), TAKE_BACK_KEY.repeat(3)])
    expect(s.composer).toBe('')
    expect(s.submitted).toEqual([])
  })

  it('what the user types as the take-back goes is kept: its keys are one write, so none of them comes after theirs', async () => {
    const s = sim({ pasteNotTaken: true })
    let typed = false
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => {
        s.deps.write(data)
        if (!typed && data.startsWith(TAKE_BACK_KEY)) { typed = true; s.deps.write(' mine'); s.advanceTo(s.now + 1_000) }
      },
    }
    await submitToCodexComposer(TWO_SHORT, deps, { readyWaitMs: 10_000, paste: true })
    expect(s.writes.map((w) => w.data).filter((d) => d.startsWith(TAKE_BACK_KEY))).toEqual([TAKE_BACK_KEY.repeat(3)])
    expect(s.composer).toBe(' mine')
  })

  // #853: a key of the user's since the take-back's keys may have sent the text ahead of them, and it is said so.
  it.each([
    ['two lines', TWO_SHORT, { pasteNotTaken: true }, 3],
    ['blank lines first', `${LF}${LF}Hello`, { busyFromWrite: true }, 5],
  ])('a key of the user\'s as the take-back of several lines goes: not said cleared (%s)', async (_name, text, opts, count) => {
    const s = sim(opts)
    let theirs = 0
    const deps: ComposerSubmitDeps = { ...s.deps, userKeys: () => theirs, write: (data) => { s.deps.write(data); if (data.startsWith(TAKE_BACK_KEY)) theirs = 1 } }
    expect(await submitToCodexComposer(text, deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), TAKE_BACK_KEY.repeat(count)])
  })

  it('a folded paste not confirmed is one placeholder: the first key clears it, the spare ones do nothing', async () => {
    const text = `${ascii(600)}${LF}${ascii(600)}`
    const s = sim({ foldShortBy: 1 })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), TAKE_BACK_KEY.repeat(3)])
    expect(s.composer).toBe('')
  })

  it('0.157.1\'s trust prompt ("Trust this folder?") is a prompt on screen: nothing is typed', async () => {
    const s = sim({ prompt: { kind: 'trust157', from: 0, to: Number.POSITIVE_INFINITY } })
    expect(await submitToCodexComposer(TWO_SHORT, s.deps, { readyWaitMs: 2_000, paste: true })).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual([])
  })

  it('an announcement of 8,000 code points with line breaks: folded into the placeholder, confirmed by its count, then sent', async () => {
    const text = Array.from({ length: 80 }, () => ascii(99)).join(LF)
    expect([...text].length).toBe(8_000 - 1)
    const s = sim({ drawMs: () => 2_850 })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), ENTER])
    expect(s.submitted).toEqual([text])
  })

  it('a multi-line text taller than the composer is refused untyped (too-tall), each line counted as a row', async () => {
    const text = Array.from({ length: 30 }, (_, i) => `line ${i}`).join(LF)
    expect(estimateComposerRows(text, 80)).toBe(31)
    expect(estimateComposerRows(`a${LF}b${LF}c`, 80)).toBe(4)
    const s = sim({ cols: 80, rows: 24 })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'too-tall' })
    expect(s.writes).toEqual([])
  })

  it.each([
    ['the paste end sequence', `Review${ESC}[201~${LF}rm -rf .`],
    ['an escape', `Review${ESC}[2J${LF}more`],
    ['a DEL', `Review${String.fromCharCode(127)}${LF}more`],
    ['a C1 control', `Review${String.fromCharCode(0x9b)}${LF}more`],
    ['a lone surrogate', `Review ${String.fromCharCode(0xd83d)}${LF}more`],
    ['a backspace', `Review${String.fromCharCode(8)}${LF}more`],
  ])('with paste, still refuses a text holding %s, typing nothing', async (_name, text) => {
    expect(submitTextRefusal(text, { paste: true })).toBe('refused-text')
    const s = sim()
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 1_000, paste: true })).toEqual({ delivered: false, reason: 'refused-text' })
    expect(s.writes).toEqual([])
  })

  it('without paste nothing changes: a line break is still refused untyped, and a plain text still goes as one plain write', async () => {
    const s = sim()
    expect(await submitToCodexComposer(TWO_SHORT, s.deps, { readyWaitMs: 1_000 })).toEqual({ delivered: false, reason: 'refused-text' })
    expect(s.writes).toEqual([])
    const p = sim()
    expect(await submitToCodexComposer(MARKER, p.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(p.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(needsBracketedPaste(MARKER)).toBe(false)
    expect(needsBracketedPaste(TWO_SHORT)).toBe(true)
    expect(needsBracketedPaste(`a ${PARTY}`)).toBe(true)
  })
})

// CODEX177 (2.1.3-beta.37): Codex 0.174.0 and later draw the composer between
// two gray rules where the terminal does not say its background colour
// (openai/codex PR 63741: the composer's top and bottom padding rows, U+2500
// across the pane). The F6 check's CI run drew them on Linux and macOS with
// Codex 0.177.1 (run 49065254875), and the shared reading refused that ready
// composer, so the door never typed: every case here is busy-timeout with
// nothing typed on a1ccfe7c8. The simulated composer draws the rules
// (`borders`) as that run captured them, the composer's rows between. Red
// first: each case failed on a1ccfe7c8 (marked it.fails in the commit
// before the fix). The last case is the fix run's (49068583569) case d: a
// two-line text holding an emoji, taken back unsent (not-drawn) on 35ccde5b6
// because the cell after the emoji kept a rule cell (`narrowEmoji`; marked
// it.fails in the commit before its fix).
describe('CODEX177: Codex 0.177.1\'s composer between two rules', () => {
  const LF = String.fromCharCode(10)
  const paste = (body: string): string => `${PASTE_START}${body}${PASTE_END}`

  it('a plain text is typed in one write, confirmed between the rules, then Enter', async () => {
    const s = sim({ borders: true })
    expect(await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(s.submitted).toEqual([MARKER])
    noCtrlC(s.writes)
  })

  it('a two-line paste is confirmed on its rows, and one of 8,000 code points by its placeholder, each then sent', async () => {
    const two = `Stand-up in five minutes.${LF}Bring the release notes.`
    const s = sim({ borders: true })
    expect(await submitToCodexComposer(two, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(two), ENTER])
    const long = Array.from({ length: 80 }, () => ascii(99)).join(LF)
    const f = sim({ borders: true, drawMs: () => 2_850 })
    expect(await submitToCodexComposer(long, f.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(f.writes.map((w) => w.data)).toEqual([paste(long), ENTER])
    expect([...s.submitted, ...f.submitted]).toEqual([two, long])
  })

  it('waits while a turn runs, then delivers', async () => {
    const s = sim({ borders: true, busyUntil: 20_000 })
    expect(await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 120_000 })).toEqual({ delivered: true })
    expect(s.writes[0].at).toBeGreaterThanOrEqual(20_000)
  })

  it('a write never drawn is taken back with Ctrl+U: the composer between the rules is read', async () => {
    const s = sim({ borders: true, held: true })
    expect(await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, TAKE_BACK_KEY])
  })

  it('a two-line text holding an emoji, the cell after it left as the rule was, is confirmed and sent whole (the fix run\'s case d)', async () => {
    const text = `p11 probe ann-door-emoji-1 party ${String.fromCodePoint(0x1f389)} done${LF}second line`
    const s = sim({ borders: true, narrowEmoji: true })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([paste(text), ENTER])
    expect(s.submitted).toEqual([text])
  })
})

// CODEX177 round 3: the F6 check's Windows reds on Codex 0.177.1 (runs
// 49065254875, 49068583569, 49073078273): the door said delivered, no turn
// came, and in case d the whole text was still in the composer after its
// Enter. The cause, from Codex's source (rust-v0.177.1): a text that reaches
// Codex as keys is a paste burst, drawn once no key came for 60 ms on
// Windows (8 elsewhere), and an Enter no later than 120 ms after its last key
// is a line break (paste_burst.rs: PASTE_ENTER_SUPPRESS_WINDOW,
// newline_should_insert_instead_of_submit; since openai/codex PR 63785, in
// 0.174.0, that window outlives the draw). On Windows Codex reads the
// console's key records, so even a bracketed paste comes as keys, unless the
// terminal reports the Win32 input mode (crossterm fork's framed-paste probe:
// xterm.js 6.0.0 answers mode 9001 with 0, not recognised). A plain write is
// keys on every system. The door sent its Enter at the first read that
// showed the text, 100 ms after the write: inside that window. The simulated
// composer models the rule (`pasteBurst`). Red first: each case but the
// last failed on the door before the fix (marked it.fails in this commit).
describe('CODEX177 round 3: Enter past the paste burst\'s window, and delivered only once the composer is empty', () => {
  const LF = String.fromCharCode(10)
  const paste = (body: string): string => `${PASTE_START}${body}${PASTE_END}`
  const LONG_TWO = `p11 probe ann-door-long-1 ${'the first line of a longer announcement '.repeat(4).trim()}${LF}${'and its second line, kept as its own line '.repeat(3).trim()}`
  const enterAt = (writes: Array<{ at: number; data: string }>): number => writes.find((w) => w.data === ENTER)!.at

  it('Windows: a bracketed paste taken in as keys is drawn, then its Enter goes past the window and submits it (F6\'s >256-character case)', async () => {
    const s = sim({ pasteBurst: { idleMs: 60, keys: 'all' } })
    const r = await submitToCodexComposer(LONG_TWO, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(s.submitted).toEqual([LONG_TWO])
    expect(r).toEqual({ delivered: true })
    expect(enterAt(s.writes) - s.writes[0].at).toBeGreaterThan(120)
    expect(s.composer).toBe('')
  })

  it('Linux and macOS: a plain write is keys too, so the same window holds its Enter back (a canvas note)', async () => {
    const s = sim({ pasteBurst: { idleMs: 8, keys: 'plain' } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(s.submitted).toEqual([MARKER])
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
  })

  it('the window runs from the LAST key: a text whose last key Codex takes in late, drawn just before a read, still gets its Enter past it', async () => {
    // Last key 91 ms after the write, drawn 9 ms later, at the door's first
    // read (100 ms): the window ends at 211 ms, so an Enter sent less than
    // 112 ms after that read is a line break.
    const s = sim({ pasteBurst: { idleMs: 8, keys: 'plain', lastKeyMs: 91 } })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(s.submitted).toEqual([MARKER])
    expect(r).toEqual({ delivered: true })
    expect(enterAt(s.writes) - s.writes[0].at).toBeGreaterThan(91 + 120)
  })

  it('a composer that still holds the text after Enter (F6 case d on Windows) is not delivered, and the text is taken back', async () => {
    const text = `p11 probe ann-door-emoji-1 party done${LF}second line`
    const s = sim({ enterBreaksLine: true })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.composer).toBe('')
    expect(s.writes[0].data).toBe(paste(text))
    expect(s.writes[1].data).toBe(ENTER)
    expect(s.writes.slice(2).every((w) => onlyTakeBackKeys(w.data))).toBe(true)
    noCtrlC(s.writes)
  })

  it('a placeholder still in the composer after Enter (F6\'s >1,000 code point case) is not delivered either, and taken back', async () => {
    const text = `p11 probe ann-door-folded-1 ${'a long first line '.repeat(10).trim()}${LF}${'x'.repeat(1_100)}`
    const s = sim({ enterBreaksLine: true })
    const r = await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.composer).toBe('')
  })

  it('a prompt that comes up as Enter is pressed hides the composer: delivered, as the door said before (nothing more is typed)', async () => {
    const s = sim({ promptOnEnter: 'approval' })
    const r = await submitToCodexComposer(MARKER, s.deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.submitted).toEqual([MARKER])
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
  })
})

// CODEX177 round 4 (the round 3 recheck, MINOR): the check after Enter decides
// on the last READABLE reading, not on the last read. Reads that held the text
// after the Enter, and then a last read that cannot be read (its settle not
// drawn in time, or a prompt just coming up), were answered delivered, as the
// door said before the check: a false "sent" for a text still in the
// composer, in a narrower window. Red first: each case failed on 7609a8b19.
describe('CODEX177 round 4: the check after Enter decides on the last readable reading', () => {
  const afterEnter = (s: ReturnType<typeof sim>) => {
    let enterAt = -1
    return {
      enterAt: () => enterAt,
      sinceEnter: () => (enterAt < 0 ? -1 : s.now - enterAt),
      write: (data: string) => { s.deps.write(data); if (data === ENTER && enterAt < 0) enterAt = s.now },
    }
  }
  const APPROVAL: ScreenLine[] = [
    plain('  Tip: New Build faster with Codex.'),
    plain('  Allow the conductor MCP server to run tool "canvas_render"?'),
    plain(`  ${P} 1. Allow`),
    plain('  enter to submit | esc to cancel'),
  ]

  it('every read holds the text but the last, which was not drawn in time: not delivered, and the text taken back', async () => {
    const s = sim({ enterBreaksLine: true })
    const a = afterEnter(s)
    let reads = 0
    let undrawn = false
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: a.write,
      // The loop's last read (2,000 ms after the Enter) is the one not drawn in time.
      settle: async () => { reads++; if (!undrawn && a.sinceEnter() >= 1_950) { undrawn = true; return false } return true },
    }
    const logs: string[] = []
    const r = await submitToCodexComposer(MARKER, { ...deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000 })
    expect(a.sinceEnter()).toBeGreaterThanOrEqual(2_000)
    expect(reads).toBeGreaterThan(20)
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.composer).toBe('')
    expect(s.writes[0].data).toBe(MARKER)
    expect(s.writes[1].data).toBe(ENTER)
    expect(s.writes.slice(2).length).toBeGreaterThan(0)
    expect(s.writes.slice(2).every((w) => onlyTakeBackKeys(w.data))).toBe(true)
    expect(logs.some((m) => /could not be read after Enter/.test(m))).toBe(false)
    noCtrlC(s.writes)
  })

  it('every read holds the text but the last, where an approval prompt came up: not delivered, no key past the Enter', async () => {
    const s = sim({ enterBreaksLine: true })
    const a = afterEnter(s)
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: a.write,
      readScreen: () => (a.sinceEnter() >= 1_950 ? APPROVAL : s.deps.readScreen()),
    }
    const r = await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
  })

  it('a composer that cannot be read after Enter on any read is still delivered, as before (a prompt that came up with the Enter)', async () => {
    const s = sim({ promptOnEnter: 'approval' })
    const a = afterEnter(s)
    const r = await submitToCodexComposer(MARKER, { ...s.deps, write: a.write }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
  })

  it('the first read after Enter that no longer holds the text answers delivered at once, whatever follows it', async () => {
    const s = sim()
    const a = afterEnter(s)
    const r = await submitToCodexComposer(MARKER, { ...s.deps, write: a.write }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(a.sinceEnter()).toBeLessThan(500)
  })
})

// CODEX177 round 4 (the round 3 recheck, NIT): a command whose own picker
// replaces the composer (the model pill's bare /model) leaves no composer to
// read after its Enter, and the check after the Enter waited its whole 2 s for
// one, with a line that read as a failure. A command ends the wait at the first
// read that shows Codex's picker (or a question of its own): the command ran.
// A plain text does not: whatever replaces its composer may be an answer to
// something else, and it waits as before (delivered, nothing more typed). Red
// first: the command case failed on fa3bd3cac (the answer 2 s after the Enter),
// and codexPickerShown did not exist.
describe('CODEX177 round 4: a command that opens a picker, checked after its Enter', () => {
  const NEUTRAL = /no composer on screen/
  const FAILURE = /could not be read/

  it('codexPickerShown reads Codex\'s selection list by its own hint row, and nothing else', () => {
    expect(codexPickerShown(PICKER_ROWS)).toBe(true)
    // The composer on its footer, a reply that quotes the hint above it, and no screen at all.
    const footer = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
    expect(codexPickerShown([plain(`${P} Ask Codex to do anything`), footer])).toBe(false)
    expect(codexPickerShown([plain(`  enter select ${DOT} esc back`), plain(`${P} Ask Codex to do anything`), footer])).toBe(false)
    expect(codexPickerShown([...PICKER_ROWS.slice(0, -1)])).toBe(false)
    expect(codexPickerShown([plain('  Select Model and Effort'), plain('  enter select, esc back')])).toBe(false)
    expect(codexPickerShown(null)).toBe(false)
    expect(codexPickerShown([])).toBe(false)
  })

  // The merge into beta.37 (the round 4 recheck, NIT): a list's hint row is
  // its selected item's own when that item has a second action
  // (ListSelectionView::active_footer_hint, list_selection_view.rs at
  // rust-v0.177.1), and the model picker opens on the current model. Every
  // model with one reasoning effort has one (model_popups.rs), worded by
  // session_model_shortcut (session_model_selection.rs): "enter default",
  // "s session", "esc back"; "enter apply" for an Ultra effort; "enter
  // session" alone where a selection is for the session only.
  const ONE_EFFORT_HINTS = [`enter default ${DOT} s session ${DOT} esc back`, `enter apply ${DOT} s session ${DOT} esc back`, `enter session ${DOT} esc back`]

  it('the list of conversations is a list, from its two hint rows at the bottom', () => {
    const composer = [plain(`${P} Ask Codex to do anything`), plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)]
    for (const [name, hints] of RESUME_HINTS) {
      expect(codexPickerShown(resumeList(hints)), name).toBe(true)
      expect(codexListShown(resumeList(hints)), name).toBe(true)
      // Quoted in a reply above a composer: no list.
      expect(codexPickerShown([...hints.map(plain), ...composer]), `${name}, quoted`).toBe(false)
      expect(codexListShown([...hints.map(plain), ...composer]), `${name}, quoted`).toBe(false)
      // Half of the footer, or the two rows the other way round: no list.
      expect(codexPickerShown(resumeList(hints).slice(0, -1)), `${name}, one row`).toBe(false)
      expect(codexPickerShown(resumeList([hints[1], hints[0]])), `${name}, swapped`).toBe(false)
    }
  })

  // The command is still at the prompt on the first read after its Enter, then
  // the list stands there (run 51907323532, macOS).
  it.each(RESUME_HINTS.slice(0, 2))('a command that opens the list of conversations is delivered, no further key (%s)', async (_name, hints) => {
    const s = sim()
    let held: ScreenLine[] | null = null
    let reads = 0
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => { if (data === ENTER) held = s.deps.readScreen(); s.deps.write(data) },
      readScreen: () => (held ? (reads++ === 0 ? held : resumeList(hints)) : s.deps.readScreen()),
    }
    expect(await submitToCodexComposer('/resume', deps, { readyWaitMs: 10_000, command: true })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/resume', ENTER])
    expect(reads).toBe(2)
  })

  it('codexPickerShown reads the hint rows the model picker draws for a model with one reasoning effort', () => {
    const list = PICKER_ROWS.slice(0, -1)
    const composer = [plain(`${P} Ask Codex to do anything`), plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)]
    for (const hint of ONE_EFFORT_HINTS) {
      expect(codexPickerShown([...list, plain(`  ${hint}`)]), hint).toBe(true)
      // Quoted above a composer, or a row alone: no picker.
      expect(codexPickerShown([plain(`  ${hint}`), ...composer]), hint).toBe(false)
      expect(codexPickerShown([plain(`  ${hint}`)]), hint).toBe(false)
      expect(codexPickerShown([...list, plain(hint)]), `${hint} at no indent`).toBe(false)
    }
    // Wordings the source does not draw, and keys the user rebound: no picker.
    for (const hint of [`enter default ${DOT} esc back`, `enter apply ${DOT} esc back`, `enter select ${DOT} s session ${DOT} esc back`, `s session ${DOT} esc back`, `enter default, s session, esc back`, `enter choose ${DOT} esc back`]) {
      expect(codexPickerShown([...list, plain(`  ${hint}`)]), hint).toBe(false)
    }
  })

  it('a bare /model whose picker opens on a model with one reasoning effort is delivered at the first read that shows it', async () => {
    for (const hint of ONE_EFFORT_HINTS) {
      const s = sim({ pickerOnEnter: true })
      const row = plain(`  ${hint}`)
      const deps: ComposerSubmitDeps = { ...s.deps, readScreen: () => { const rows = s.deps.readScreen(); return rows === PICKER_ROWS ? [...rows.slice(0, -1), row] : rows } }
      const r = await submitToCodexComposer('/model', deps, { readyWaitMs: 10_000, command: true })
      expect(r, hint).toEqual({ delivered: true })
      expect(s.writes.map((w) => w.data)).toEqual(['/model', ENTER])
      expect(s.now - s.writes[1].at, hint).toBeLessThan(500)
    }
  })

  it('a bare /model whose picker opens is delivered at the first read that shows the picker, with no further key', async () => {
    const s = sim({ pickerOnEnter: true })
    const logs: string[] = []
    const r = await submitToCodexComposer('/model', { ...s.deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000, command: true })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/model', ENTER])
    expect(s.submitted).toEqual(['/model'])
    expect(s.now - s.writes[1].at).toBeLessThan(500)
    expect(logs.filter((m) => FAILURE.test(m) || NEUTRAL.test(m))).toEqual([])
  })

  it('a prompt that comes up as a command is entered ends the wait the same way', async () => {
    const s = sim({ promptOnEnter: 'approval' })
    const r = await submitToCodexComposer('/model', s.deps, { readyWaitMs: 10_000, command: true })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/model', ENTER])
    expect(s.now - s.writes[1].at).toBeLessThan(500)
  })

  // The round 4 recheck (MINOR): a prompt on screen ends a command's wait as
  // delivered only while no readable read after its Enter has held the text.
  // Here every readable read held it (Codex took the Enter as a line break)
  // and the last read showed an approval prompt: the command never ran, and
  // the last readable reading decides. Red first: answered delivered on the
  // lane tip 8d3a37b84. typed: the text is still in the composer, nothing
  // taken back (a5b01dc55's answer for a prompt after the write).
  it('a command held on every readable read after its Enter, then a prompt: not delivered, no key past the Enter', async () => {
    const s = sim({ enterBreaksLine: true })
    let enterAt = -1
    const approval: ScreenLine[] = [
      plain('  Tip: New Build faster with Codex.'),
      plain('  Allow the conductor MCP server to run tool "canvas_render"?'),
      plain(`  ${P} 1. Allow`),
      plain('  enter to submit | esc to cancel'),
    ]
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => { s.deps.write(data); if (data === ENTER && enterAt < 0) enterAt = s.now },
      readScreen: () => (enterAt >= 0 && s.now - enterAt >= 1_950 ? approval : s.deps.readScreen()),
    }
    const logs: string[] = []
    const r = await submitToCodexComposer('/model', { ...deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000, command: true })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.writes.map((w) => w.data)).toEqual(['/model', ENTER])
    expect(logs.some((m) => /opened a picker or a question/.test(m))).toBe(false)
  })

  it('a command taken as a line break still holds the text: not delivered, not cut short by the picker rule', async () => {
    const s = sim({ enterBreaksLine: true })
    const r = await submitToCodexComposer('/model', s.deps, { readyWaitMs: 10_000, command: true })
    expect(r).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.submitted).toEqual([])
    expect(s.now - s.writes[1].at).toBeGreaterThanOrEqual(2_000)
  })

  it('a plain text whose composer is replaced by a picker waits as before: delivered after the wait, nothing more typed, and the line does not read as a failure', async () => {
    const s = sim({ pickerOnEnter: true })
    const logs: string[] = []
    const r = await submitToCodexComposer(MARKER, { ...s.deps, log: (m) => logs.push(m) }, { readyWaitMs: 10_000 })
    expect(r).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(s.now - s.writes[1].at).toBeGreaterThanOrEqual(2_000)
    expect(logs.filter((m) => FAILURE.test(m))).toEqual([])
    expect(logs.filter((m) => NEUTRAL.test(m)).length).toBe(1)
  })
})

describe('#864: a long one-line message at the empty prompt goes as one paste, and is waited for by its length and system', () => {
  it.each([1_200, 4_000, 6_000, 8_000])('%i code points: one bracketed paste, then its Enter, sent whole and once', async (n) => {
    const text = ascii(n)
    const s = sim({ plainInPieces: true })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${text}${PASTE_END}`, ENTER])
    expect(s.submitted).toEqual([text])
  })

  it('where Codex reads a paste as keys (Windows), 8,000 drawn after 9 s is waited for and sent', async () => {
    const text = ascii(8_000)
    const s = sim({ drawMs: () => 9_000 })
    s.deps.textReadsAsKeys = true
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.submitted).toEqual([text])
  })

  // The slowest draws measured on hosted runners: Codex 0.179.0 on Windows (run 51148685577).
  it.each([[1_200, 2_345], [4_000, 7_408], [6_000, 11_149], [8_000, 14_682]])(
    'where a paste is read as keys, %i code points (drawn after %i ms at the slowest): the wait is past twice that, the time before a take-back past 1.4 times it',
    (n, drawn) => {
      expect(submitFoldedConfirmMs(n, true)).toBeGreaterThanOrEqual(2 * drawn)
      expect(submitIngestionWindowMs(n, true)).toBeGreaterThanOrEqual(1.4 * drawn)
    })

  it('that is 30 s and 21 s at 8,000 there, and as it was elsewhere', () => {
    expect([submitFoldedConfirmMs(8_000, true), submitIngestionWindowMs(8_000, true)]).toEqual([30_000, 21_000])
    expect([submitFoldedConfirmMs(8_000, false), submitIngestionWindowMs(8_000, false)]).toEqual([SUBMIT_FOLDED_CONFIRM_MS, 4_600])
  })

  it('there the take-back comes only once that wait is over', async () => {
    const text = ascii(8_000)
    const s = sim({ held: true })
    s.deps.textReadsAsKeys = true
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    const [typed, back] = s.writes
    expect(back.data).toBe(TAKE_BACK_KEY)
    expect(back.at - typed.at).toBeGreaterThanOrEqual(submitFoldedConfirmMs(8_000, true))
  })

  it('a take-back whose clear is not seen says the text may still be in the box', async () => {
    const s = sim({ foldShortBy: 1, ctrlUIgnored: true })
    expect(await submitToCodexComposer(ascii(8_000), s.deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes.map((w) => w.data)).not.toContain(ENTER)
  })
})

// #880: the net under the rule. The text goes first and Enter as its own key;
// with no prompt box to read afterwards, and no question or list on screen,
// the Enter goes all the same. Where no footer stands under the composer,
// Codex's own report that it is asking stops the app.
describe('#880: the Enter over a prompt that cannot be read, and a prompt with no footer', () => {
  /** The simulated composer, its screen replaced by `after` once the text is written. */
  const thenShows = (after: ScreenLine[], extra: Partial<ComposerSubmitDeps> = {}) => {
    const s = sim()
    const deps: ComposerSubmitDeps = { ...s.deps, readScreen: () => (s.writes.length === 0 ? s.deps.readScreen() : after), ...extra }
    return { s, deps }
  }
  const UNREADABLE = [plain('  a redraw with no prompt box on it')]
  const OWN_STATUS = (row: ScreenLine): ScreenLine[] => [plain('  Tip: New Build faster with Codex.'), plain(''), row, plain(''), plain('  my own status line')]
  const EMPTY_ROW: ScreenLine = { text: `${P} Ask Codex to do anything`, typed: P }

  it('no prompt box to read, no question and no list: its Enter all the same', async () => {
    const { s, deps } = thenShows(UNREADABLE)
    expect(await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
  })

  it('a placeholder still drawn only in part when the wait ends is no reading, not a prompt that cannot be read: no Enter', async () => {
    const { s, deps } = thenShows([plain('  Tip: New Build faster with Codex.'), { text: `${P} Ask Codex t`, typed: P }, plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)])
    expect(await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
  })

  it('a list came up after the text: no Enter', async () => {
    const { s, deps } = thenShows(PICKER_ROWS)
    expect(await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
  })

  it('a question came up after the text: no Enter', async () => {
    const { s, deps } = thenShows([plain('  Would you like to run the following command?'), plain(`${P} 1. Yes, proceed`)])
    expect(await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER])
  })

  it('a key of the user\'s since the text was written: no Enter', async () => {
    const base = sim()
    const deps: ComposerSubmitDeps = { ...base.deps, readScreen: () => (base.writes.length === 0 ? base.deps.readScreen() : UNREADABLE), userKeys: () => base.writes.length }
    expect((await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).delivered).toBe(false)
    expect(base.writes.map((w) => w.data)).not.toContain(ENTER)
  })

  it('a composer with no footer: typed; with Codex saying it asks, nothing is typed', async () => {
    const free = sim()
    let typed = ''
    const screen = (): ScreenLine[] => OWN_STATUS(typed ? plain(`${P} ${typed}`) : EMPTY_ROW)
    const deps: ComposerSubmitDeps = { ...free.deps, readScreen: screen, write: (d) => { free.deps.write(d); typed = d === ENTER ? '' : d } }
    expect(await submitToCodexComposer(MARKER, deps, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    const asked = sim()
    expect(await submitToCodexComposer(MARKER, { ...asked.deps, readScreen: () => OWN_STATUS(EMPTY_ROW), asking: () => true }, { readyWaitMs: 1_000, explain: true }))
      .toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(asked.writes).toEqual([])
  })

  it('a footer on screen is read by itself: a report that Codex asks does not stop it', async () => {
    const s = sim()
    expect(await submitToCodexComposer(MARKER, { ...s.deps, asking: () => true }, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
  })

  it('says what is in the way: a list, or no prompt on screen', async () => {
    for (const [screen, why] of [[PICKER_ROWS, 'list'], [UNREADABLE, 'no-prompt']] as const) {
      const s = sim()
      expect(await submitToCodexComposer(MARKER, { ...s.deps, readScreen: () => screen }, { readyWaitMs: 1_000, explain: true }), why).toEqual({ delivered: false, reason: 'busy-timeout', why })
      expect(s.writes).toEqual([])
    }
  })

  // TYPE44: a command with a "/" in its words is typed name first. The same rule holds between the two writes: a
  // prompt that cannot be read holds its words back no more than it holds back its Enter.
  const UNKNOWN_UNDER = [plain('  Tip: New Build faster with Codex.'), plain(''), plain(`${P} /goal`), plain('a row the app does not know'), plain(''), plain('  my own status line')]

  it.each([['no prompt box at all', UNREADABLE], ['a row the app does not know under the composer', UNKNOWN_UNDER]] as const)('a command typed name first over %s: its words and its Enter all the same, through a button and a retry', async (_what, after) => {
    for (const text of ['/goal fix src/main', '/review check src/main']) {
      for (const way of ['button', 'retry'] as const) {
        const { s, deps } = thenShows(after)
        const door = codexDoorMembers({ has: () => true, submit: (_id, t, opts) => submitToCodexComposer(t, deps, opts) })
        if (way === 'button') expect(await door.prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never), `${way}: ${text}`).toEqual({ outcome: 'sent' })
        else expect(await door.retry('t', text, { readyWaitMs: 10_000, readyBy: 60_000 }), `${way}: ${text}`).toMatchObject({ delivered: true })
        const space = text.indexOf(' ') + 1
        expect(s.writes.map((w) => w.data), `${way}: ${text}`).toEqual([text.slice(0, space), text.slice(space), ENTER])
        expect(s.submitted, `${way}: ${text}`).toEqual([text])
      }
    }
  })

  it('with Codex saying it asks, or a list up, the words of a command are not typed', async () => {
    const opts = { readyWaitMs: 10_000, command: true }
    const asked = thenShows(UNREADABLE)
    expect(await submitToCodexComposer('/goal fix src/main', { ...asked.deps, asking: () => asked.s.writes.length > 0 }, opts)).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(asked.s.writes.map((w) => w.data)).toEqual(['/goal '])
    const listed = thenShows(PICKER_ROWS)
    expect(await submitToCodexComposer('/goal fix src/main', listed.deps, opts)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(listed.s.writes.map((w) => w.data)).toEqual(['/goal '])
    // Codex's own command list still drawn over the name is a list up too, also where a row the app does not know
    // stands under the composer and the prompt box cannot be read.
    const over = thenShows([plain('  Tip: New Build faster with Codex.'), plain(''), plain(`${P} /goal     set or view the goal`), plain('  /model    choose the model'),
      plain(`${P} /goal`), plain('a row the app does not know'), plain(''), plain('  my own status line')])
    expect(await submitToCodexComposer('/goal fix src/main', over.deps, opts)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(over.s.writes.map((w) => w.data)).toEqual(['/goal '])
  })
})

// #880: Codex draws a composer before its session takes anything. The door
// waits for that start, says so, and then types.
describe('Codex\'s start screen', () => {
  const HEAD = ['', '  >_ OpenAI Codex (v0.179.0)']
  const WIDTH = 100
  const rows = (texts: string[]): ScreenLine[] => texts.map((text) => (text === `${P} ` ? { text: `${P} Ask Codex to do anything`, typed: P } : plain(text)))
  const loading = (): ScreenLine[] => rows([...HEAD, '     loading', '', '', `${P} `, '', '  ? for shortcuts'])
  const bare = (): ScreenLine[] => rows([...HEAD, '     work', '', '', `${P} `, '', '  ? for shortcuts'])
  const up = (typed: string): ScreenLine[] => rows([...HEAD, '     work', '', typed ? `${P} ${typed}` : `${P} `, '', `  GPT-5.5 medium ${DOT} C:\\work`])

  /** A run whose screen is `start` until `upAt`, then the prompt. */
  const starting = (start: () => ScreenLine[], upAt: number) => {
    let t = 0
    let typed = ''
    const writes: Array<{ at: number; data: string }> = []
    const waited: number[] = []
    const deps: ComposerSubmitDeps = {
      readScreen: () => (t < upAt ? start() : up(typed)),
      write: (data) => { writes.push({ at: t, data }); typed = data === ENTER ? '' : typed + data },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += ms },
      size: () => ({ cols: WIDTH, rows: 30 }),
    }
    return { deps, writes, waited, time: () => t, opts: { readyWaitMs: 5_000, explain: true, onWaiting: () => { waited.push(t) } } }
  }

  it('a loading row: waited for past the door\'s own wait, said, then typed', async () => {
    const run = starting(loading, 8_000)
    expect(await submitToCodexComposer('carry on', run.deps, run.opts)).toEqual({ delivered: true })
    expect(run.writes[0]).toMatchObject({ data: 'carry on' })
    expect(run.writes[0].at).toBeGreaterThanOrEqual(8_000)
    expect(run.waited).toHaveLength(1)
    expect(run.waited[0]).toBeLessThan(500)
  })

  it('a loading row that never goes: given up after the start wait, as Codex still starting', async () => {
    const run = starting(loading, Number.POSITIVE_INFINITY)
    expect(await submitToCodexComposer('carry on', run.deps, run.opts)).toEqual({ delivered: false, reason: 'busy-timeout', why: 'starting' })
    expect(run.writes).toEqual([])
    expect(run.time()).toBeGreaterThanOrEqual(120_000)
  })

  it('no loading word and no footer (a model footer turned off): typed once it has stood', async () => {
    const run = starting(bare, Number.POSITIVE_INFINITY)
    let typed = ''
    run.deps.readScreen = () => (typed ? up(typed) : bare())
    run.deps.write = (data) => { run.writes.push({ at: run.time(), data }); typed = data === ENTER ? '' : typed + data }
    expect(await submitToCodexComposer('carry on', run.deps, run.opts)).toEqual({ delivered: true })
    expect(run.writes[0].at).toBeGreaterThanOrEqual(15_000)
    expect(run.writes[0].at).toBeLessThan(20_000)
    expect(run.waited).toHaveLength(1)
  })

  it('a picture press waits for the start as a text does', async () => {
    const run = starting(loading, 8_000)
    await pasteClipboardIntoCodexComposer('<key>', 'look at it', run.deps, { readyWaitMs: 5_000, placeholderWaitMs: 1_000 })
    expect(run.writes[0]).toMatchObject({ data: '<key>' })
    expect(run.writes[0].at).toBeGreaterThanOrEqual(8_000)
  })
})

// #880: a view the app cannot read, while Codex says it is asking.
describe('an Enter that would go unread, while Codex says it is asking', () => {
  const ready = (): ScreenLine[] => ['', '  >_ OpenAI Codex (v0.179.0)', '', `${P} Ask Codex to do anything`, '', `  GPT-5.5 medium ${DOT} C:\\work`]
    .map((text) => (text.startsWith(P) ? { text, typed: P } : plain(text)))
  const unknown = (): ScreenLine[] => ['', '  Zorbling wants a word with you', '', '  press something'].map(plain)

  const run = (askingFrom: number) => {
    let t = 0
    const writes: string[] = []
    const deps: ComposerSubmitDeps = {
      readScreen: () => (writes.length === 0 ? ready() : unknown()),
      write: (data) => { writes.push(data) },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += ms },
      size: () => ({ cols: 100, rows: 30 }),
      asking: () => writes.length > 0 && t >= askingFrom,
    }
    return { deps, writes, time: () => t }
  }

  it('the question is said at once: no Enter, and it is answered as a question', async () => {
    const r = run(0)
    expect(await submitToCodexComposer('carry on', r.deps, { readyWaitMs: 5_000 })).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(r.writes).toEqual(['carry on'])
  })

  it('no question said: the Enter goes all the same', async () => {
    const r = run(Number.POSITIVE_INFINITY)
    expect(await submitToCodexComposer('carry on', r.deps, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(r.writes).toEqual(['carry on', ENTER])
  })
})

// #880, the screen of a Codex tab that got nothing from a broadcast on
// beta.42: its title turning, no busy row, a goal under the footer.
describe('a turn with a goal that only the title shows', () => {
  const goalRun = (opts: { keys?: boolean; turn?: boolean } = {}) => {
    let t = 0
    let box = ''
    const writes: string[] = []
    const sent: string[] = []
    const row = (): ScreenLine => (box === '' ? { text: `${P} Ask Codex to do anything`, typed: P } : plain(`${P} ${box}`))
    const footer = `  GPT-5.5 medium ${DOT} C:\\work`
    const deps: ComposerSubmitDeps = {
      readScreen: () => ['', '  >_ OpenAI Codex (v0.179.0)', '', '\u2022 Working on the goal.', '', row(), '', footer, `${' '.repeat(60)}Pursuing goal (12m)`].map((l) => (typeof l === 'string' ? plain(l) : l)),
      readTitle: () => (opts.turn === false ? 'work' : '\u2839 work'),
      write: (data) => {
        writes.push(data)
        if (data === TURN_ENTER) { sent.push(box); box = ''; return }
        if (data === ENTER) { sent.push(box); box = ''; return }
        let rest = data
        if (rest.startsWith(TAKE_BACK_JOIN_KEY)) { box = box.slice(0, -1); rest = rest.slice(TAKE_BACK_JOIN_KEY.length) }
        box += rest.split(PASTE_START).join('').split(PASTE_END).join('')
      },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += ms },
      size: () => ({ cols: 100, rows: 30 }),
      textReadsAsKeys: opts.keys === true,
    }
    return { deps, writes, sent, time: () => t }
  }
  const door = { readyWaitMs: 5_000, whileWorking: 'take' as const, explain: true }

  it('is typed and sent into the turn, not given up as busy', async () => {
    const run = goalRun({ keys: true })
    expect(await submitToCodexComposer('carry on please', run.deps, door)).toEqual({ delivered: true })
    expect(run.writes[0]).toBe('/')
    expect(run.sent).toEqual(['carry on please'])
    expect(run.time()).toBeLessThan(5_000)
  })

  // One way to type: at a prompt that reads ready, on every system, the "/"
  // goes first and proves that keys reach the prompt.
  it.each([['where a paste reads as keys, a text with a digit', true, 'step 2 of 3'], ['elsewhere', false, 'carry on please']] as const)('a ready prompt, %s: the "/" first', async (_name, keys, text) => {
    const run = goalRun({ keys, turn: false })
    expect(await submitToCodexComposer(text, run.deps, door)).toEqual({ delivered: true })
    expect(run.writes[0]).toBe('/')
    expect(run.sent).toEqual([text])
  })

  it('a ready prompt that never shows the "/" gets slashes only, never the text', async () => {
    const run = goalRun({ turn: false })
    run.deps.write = (data) => { run.writes.push(data) }
    const result = await submitToCodexComposer('carry on please', run.deps, door)
    expect(result).toMatchObject({ delivered: false, reason: 'busy-timeout' })
    expect(run.writes.filter((w) => w.includes('carry'))).toEqual([])
    expect(run.writes.filter((w) => w === '/').length).toBeLessThanOrEqual(2)
  })
})

/** A text that is a slash and a name is Codex's own command whoever types it,
 *  and its popup stands where the footer does: a prompt button's Send, an
 *  Announce and the Watchdog's retry hand it to the composer as one. */
describe('a prompt button or retry text that is one of Codex\'s commands', () => {
  const COMMANDS = ['/status', '/statusline', '/review', '/compact', '/model']
  const doorOver = (s: ReturnType<typeof sim>, seen: Array<boolean | undefined> = []) => codexDoorMembers({
    has: () => true,
    submit: (_id, text, opts) => { seen.push(opts.command); return submitToCodexComposer(text, s.deps, opts) },
  })
  const send = (s: ReturnType<typeof sim>, text: string, seen?: Array<boolean | undefined>) =>
    doorOver(s, seen).prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)

  it('a prompt button sends a bare command: confirmed under its popup, one Enter', async () => {
    for (const text of ['/status', '/review', '/compact']) {
      const s = sim({ popup: COMMANDS })
      expect(await send(s, text), text).toEqual({ outcome: 'sent' })
      expect(s.submitted, text).toEqual([text])
      expect(s.writes.map((w) => w.data), text).toEqual([text, ENTER])
    }
  })

  it('the Watchdog\'s retry sends it too', async () => {
    const s = sim({ popup: COMMANDS })
    const r = await doorOver(s).retry('t', '/status', { readyWaitMs: 10_000, readyBy: 10_000 })
    expect(r).toMatchObject({ delivered: true })
    expect(s.submitted).toEqual(['/status'])
  })

  it('a command with words after it, wrapped in a narrow pane, is sent', async () => {
    const s = sim({ popup: COMMANDS, cols: 30 })
    expect(await send(s, '/review the last commit of this branch please')).toEqual({ outcome: 'sent' })
    expect(s.submitted).toEqual(['/review the last commit of this branch please'])
  })

  it('a slash and a name Codex has no command for ("no matches"), or a folder at the root, is sent as before', async () => {
    for (const text of ['/nosuchthing', '/tmp']) {
      const s = sim({ popup: COMMANDS })
      expect(await send(s, text), text).toEqual({ outcome: 'sent' })
      expect(s.submitted, text).toEqual([text])
    }
  })

  it('a path, two lines and a slash with a space are text, not commands', async () => {
    for (const text of ['/home/user/notes.txt', '/review this\nand that', '/ notes', ' /status', 'see /status']) {
      const seen: Array<boolean | undefined> = []
      const s = sim({ popup: COMMANDS })
      await send(s, text, seen)
      expect(seen, JSON.stringify(text)).toEqual([undefined])
    }
  })

  it('a command waits for a question to be answered: nothing is typed into it', async () => {
    const s = sim({ popup: COMMANDS, prompt: { kind: 'approval', from: 0, to: Number.POSITIVE_INFINITY } })
    expect(await send(s, '/status')).toMatchObject({ outcome: 'not-sent' })
    expect(s.writes).toEqual([])
  })
})

// 2.1.3-beta.44: a panel Codex opens over its composer (/status in 0.180.0) takes the keys: a text waits for it to close.
describe('a panel of Codex\'s own over the composer', () => {
  const PANEL = STATUS_PANEL_ROWS.map(plain)

  it('open: nothing typed, and the wait says a list is on its screen', async () => {
    const s = sim()
    expect(await submitToCodexComposer(MARKER, { ...s.deps, readScreen: () => PANEL }, { readyWaitMs: 1_000, explain: true })).toEqual({ delivered: false, reason: 'busy-timeout', why: 'list' })
    expect(s.writes).toEqual([])
  })

  it('closed again: the text goes on by itself', async () => {
    const s = sim()
    const readScreen = (): ScreenLine[] => (s.deps.now() < 3_000 ? PANEL : s.deps.readScreen())
    expect(await submitToCodexComposer(MARKER, { ...s.deps, readScreen }, { readyWaitMs: 10_000 })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([MARKER, ENTER])
    expect(s.writes[0].at).toBeGreaterThanOrEqual(3_000)
  })
})

// TYPE44 (2.1.3-beta.44): a text that starts with a folder path reaches Codex
// however its keys arrive. The simulated composer does what was recorded on
// Windows with Codex 0.180.0, the write split by a probe, when the first "/"
// landed alone (firstKeyAlone). Codex takes the space off again as it sends.
describe('a text that starts with a folder path, when Codex takes its first key alone', () => {
  const LIST = ['/model', '/status', '/review']
  const PATHS = ['/p11/notes the folder, not a command', '//demo/share is a folder', '/ demo/notes is a folder', '/demo.d/notes holds them', '/p11/my notes are here']
  const codex = () => sim({ popup: LIST, firstKeyAlone: '/model' })
  const doorOver = (s: { deps: ComposerSubmitDeps }) => codexDoorMembers({ has: () => true, submit: (_id, text, opts) => submitToCodexComposer(text, s.deps, opts) })

  it('the plain write (the Watchdog\'s retry) carries the space, and Codex gets its words as written', async () => {
    for (const text of PATHS) {
      const s = codex()
      expect(await doorOver(s).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 }), text).toMatchObject({ delivered: true })
      expect(s.submitted.map((t) => t.trim()), text).toEqual([text])
      expect(s.writes.map((w) => w.data), text).toEqual([` ${text}`, ENTER])
    }
  })

  it('two lines and a very long one go as one paste, the space inside it', async () => {
    for (const text of ['/p11/notes holds them\nread it first', `/p11/${ascii(1_200)}`]) {
      const s = sim()
      expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true }), text.slice(0, 40)).toEqual({ delivered: true })
      expect(s.writes[0].data, text.slice(0, 40)).toBe(`${PASTE_START} ${pasteBody(text)}${PASTE_END}`)
      expect(s.submitted.map((t) => t.trim()), text.slice(0, 40)).toEqual([text])
    }
  })

  // A command with a "/" in its words meets the same gap: the later "/" takes the list's first command. Its
  // name and space are written first, and the rest once the screen shows the name with no command list.
  const COMMANDS = ['/goal fix src/main', '/review check src/main', '/goal /demo/x', '/rename p11 src/main']
  const NAMES = ['/model', '/goal', '/review', '/rename']
  const parts = (text: string): string[] => [text.slice(0, text.indexOf(' ') + 1), text.slice(text.indexOf(' ') + 1), ENTER]
  const press = (s: { deps: ComposerSubmitDeps }, text: string) => doorOver(s).prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)

  it.each([['under the composer', false], ['over it, as 0.180.0 draws it', true]] as const)('a command with a "/" in its words, the list %s: the name first, then the rest, through a button and a retry', async (_where, popupAbove) => {
    for (const text of COMMANDS) {
      const pressed = sim({ popup: NAMES, popupAbove, firstKeyAlone: '/model' })
      expect(await press(pressed, text), text).toEqual({ outcome: 'sent' })
      expect(pressed.writes.map((w) => w.data), text).toEqual(parts(text))
      expect(pressed.submitted, text).toEqual([text])
      const retried = sim({ popup: NAMES, popupAbove, firstKeyAlone: '/model' })
      expect(await doorOver(retried).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 }), text).toMatchObject({ delivered: true })
      expect(retried.writes.map((w) => w.data), text).toEqual(parts(text))
      expect(retried.submitted, text).toEqual([text])
    }
  })

  it('a command of two lines: the name first, the rest as the paste it was', async () => {
    const s = sim({ popup: NAMES, firstKeyAlone: '/model' })
    expect(await press(s, '/goal fix src/main\nand src/shared')).toEqual({ outcome: 'sent' })
    expect(s.writes.map((w) => w.data)).toEqual(['/goal ', `${PASTE_START}fix src/main\nand src/shared${PASTE_END}`, ENTER])
    expect(s.submitted).toEqual(['/goal fix src/main\nand src/shared'])
  })

  it('while the list still stands over the name, the rest is not written: the name is taken back, not sent', async () => {
    for (const popupAbove of [false, true]) {
      const s = sim({ popup: NAMES, popupAbove, popupStays: true })
      const before = s.now
      expect(await press(s, '/goal fix src/main')).toMatchObject({ outcome: 'not-sent', reason: 'not-drawn' })
      expect(s.writes.map((w) => w.data)).toEqual(['/goal ', TAKE_BACK_KEY])
      expect(s.submitted).toEqual([])
      expect(s.now - before).toBeGreaterThanOrEqual(SUBMIT_EXACT_CONFIRM_MS)
    }
  })

  // Codex's own list is read off a row that was not on the screen before the name was written.
  it('a reply on screen that lists commands in columns is no list of Codex\'s: the command is sent; its own list beside it still holds the words back', async () => {
    const reply = [plain('  You can use these commands:'), plain('  /review   check my changes and find issues'), plain('')]
    const underReply = (s: ReturnType<typeof sim>) => ({ deps: { ...s.deps, readScreen: () => [...reply, ...(s.deps.readScreen() ?? [])] } })
    const text = '/review check src/main'
    const pressed = sim({ popup: NAMES, popupAbove: true, firstKeyAlone: '/model' })
    expect(await press(underReply(pressed), text)).toEqual({ outcome: 'sent' })
    expect(pressed.submitted).toEqual([text])
    const retried = sim({ popup: NAMES, popupAbove: true, firstKeyAlone: '/model' })
    expect(await doorOver(underReply(retried)).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 })).toMatchObject({ delivered: true })
    expect(retried.submitted).toEqual([text])
    const stays = sim({ popup: NAMES, popupAbove: true, popupStays: true })
    expect(await press(underReply(stays), text)).toMatchObject({ outcome: 'not-sent', reason: 'not-drawn' })
    expect(stays.writes.map((w) => w.data)).toEqual(['/review ', TAKE_BACK_KEY])
    // The whole name stands there and nothing more of it is coming: given up at the confirm step's clock.
    expect(stays.now).toBeLessThan(12_000)
  })

  it('a key of the user\'s after the name is written: the rest is not written, and nothing of theirs is cleared', async () => {
    const s = sim({ popup: NAMES })
    let theirs = 0
    const deps: ComposerSubmitDeps = { ...s.deps, userKeys: () => theirs, write: (data) => { s.deps.write(data); if (data === '/goal ') theirs = 1 } }
    expect(await submitToCodexComposer('/goal fix src/main', deps, { readyWaitMs: 10_000, command: true })).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/goal '])
  })

  it('a question that comes up as the name is written, even one soon gone: no further key', async () => {
    const s = sim({ popup: NAMES, promptOnWrite: 'approval', promptOnWriteMs: 150 })
    expect(await submitToCodexComposer('/goal fix src/main', s.deps, { readyWaitMs: 10_000, command: true })).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/goal '])
  })

  it('a key of the user\'s pressed once the name is drawn: the words are not written, and it is said at once', async () => {
    const s = sim({ popup: NAMES })
    let theirs = 0
    const deps: ComposerSubmitDeps = { ...s.deps, userKeys: () => theirs, readScreen: () => { if (s.composer === '/goal ') theirs = 1; return s.deps.readScreen() } }
    expect(await submitToCodexComposer('/goal fix src/main', deps, { readyWaitMs: 10_000, command: true })).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes.map((w) => w.data)).toEqual(['/goal '])
    expect(s.now).toBeLessThan(SUBMIT_EXACT_CONFIRM_MS)
  })

  it('the run ending once the name is written: nothing more is typed', async () => {
    const s = sim({ popup: NAMES })
    const deps: ComposerSubmitDeps = { ...s.deps, write: (data) => { s.deps.write(data); s.end() } }
    expect(await submitToCodexComposer('/goal fix src/main', deps, { readyWaitMs: 10_000, command: true })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes.map((w) => w.data)).toEqual(['/goal '])
  })

  it('a command, a slash and a name alone, and a Windows path are typed as written', async () => {
    // Through the retry door: a button's text that may go into a turn is typed
    // "/" first (#880), which this composer does not model (the turn file does).
    const typed = async (text: string) => {
      const s = sim({ popup: LIST })
      const result = await doorOver(s).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 })
      return { result, writes: s.writes.map((w) => w.data) }
    }
    for (const text of ['/status', '/review the last commit', '/status page is wrong', 'C:/demo/notes is a folder', 'read /p11/notes']) {
      const { result, writes } = await typed(text)
      expect(result, text).toMatchObject({ delivered: true })
      expect(writes, text).toEqual([text, ENTER])
    }
    // Names Codex has no command for: what is typed is what is read here, Codex itself refuses them.
    for (const text of ['/nosuchthing', '/tmp']) expect((await typed(text)).writes, text).toEqual([text, ENTER])
  })

  it('a path text of exactly 1,000 characters: with its space it is over what is typed whole, so it goes as one paste', async () => {
    const text = `/demo/notes ${ascii(988)}`
    expect([...text]).toHaveLength(1_000)
    const s = sim({ popup: LIST, firstKeyAlone: '/model' })
    expect(await doorOver(s).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 })).toMatchObject({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START} ${text}${PASTE_END}`, ENTER])
  })

  it('a command\'s name ended by a line break is a command: no space goes in front of it', async () => {
    const s = sim({ popup: LIST })
    const text = '/status\nand what is left'
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: true })
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${pasteBody(text)}${PASTE_END}`, ENTER])
  })
})

// 2.1.3-beta.45 (#907): Codex can draw a long text whole in place of its paste placeholder. These are the rows of a
// windows-2025 run of the real CLI (0.155.1, 120 columns): a two-line text of 1,308 code points, drawn whole. There
// the app waited its 6 s out, sent one Ctrl+U and left the first line at the prompt.
describe('a long text Codex draws whole is a text shown (#907, the recorded screen)', () => {
  const head = `p11 probe ann-door-folded-1 ${'a long first line '.repeat(10).trim()}`
  const text = `${head}\n${'x'.repeat(1_100)}`
  const footer = plain(`  gpt-5.5 medium ${DOT} ~\\AppData\\Local\\Temp\\work`)
  const before = [plain('\u2022 p11 ok'), plain('  done 7:23 AM')]
  const headRows = [plain(`${P} ${head.slice(0, 117)}`), plain(`  ${head.slice(118)}`)]
  const xRows = (count: number): ScreenLine[] => Array.from({ length: Math.ceil(count / 117) }, (_, i) => plain(`  ${'x'.repeat(Math.min(117, count - i * 117))}`))
  const drawings: Array<[string, ScreenLine[], boolean]> = [
    ['whole, with no placeholder', [...before, ...headRows, ...xRows(1_100), footer], true],
    ['as its placeholder', [...before, plain(`${P} [Pasted Content ${[...text].length} chars]`), footer], true],
    ['half of it', [...before, ...headRows, ...xRows(468), footer], false],
    ['taller than the box, its first rows hidden', [...before, plain(`${P} ${'x'.repeat(117)}`), ...xRows(351), footer], false],
  ]

  it.each(drawings)('%s', async (_name, drawn, shown) => {
    const s = sim({ cols: 120, rows: 40 })
    let box: 'sim' | 'drawn' = 'sim'
    const deps: ComposerSubmitDeps = {
      ...s.deps,
      write: (data) => { box = data.startsWith(PASTE_START) ? 'drawn' : 'sim'; s.deps.write(data) },
      readScreen: () => (box === 'drawn' ? drawn : s.deps.readScreen()),
    }
    const result = await submitToCodexComposer(text, deps, { readyWaitMs: 10_000, paste: true })
    if (shown) {
      expect(result).toEqual({ delivered: true })
      expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${text}${PASTE_END}`, ENTER])
      return
    }
    expect(result).toEqual({ delivered: false, reason: 'not-drawn' })
    // Two lines: three Ctrl+U in one write, and nothing of them stays.
    expect(s.writes.map((w) => w.data)).toEqual([`${PASTE_START}${text}${PASTE_END}`, TAKE_BACK_KEY.repeat(3)])
    expect(s.composer).toBe('')
  })
})
