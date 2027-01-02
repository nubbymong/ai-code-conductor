// [host] 2.1.3-beta.42 (#853, #851): the submit primitive's rule while a turn
// runs (src/main/providers/codex/composer-submit.ts, `whileWorking`), against
// a simulated Codex that draws what the reader reads: a turn's status row and
// title spinner, the queue hint under a draft typed then, the popup of a "/"
// command, and a question. A question holds keys for a second after it comes
// up, and each key starts that second again, so only a key that arrives later
// answers it; the tool approval form takes a digit at once. The real Codex's
// behaviour is proven by the codex-conformance job's held-turn cases; this
// holds the app's side of the rule: what it writes, in which order, and when
// it writes nothing more.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { submitToCodexComposer, submitIngestionWindowMs, PASTE_START, PASTE_END, TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY, SUBMIT_CLEAR_VERIFY_MS, SUBMIT_EXACT_CONFIRM_MS, CODEX_TEXT_LONGEST_MS, type ComposerSubmitDeps } from '../../../src/main/providers/codex/composer-submit'
import { codexDoorMembers } from '../../../src/main/providers/codex/run-screen-doors'
import type { ScreenLine } from '../../../src/shared/codex-screen'

// The Ask question cases below go through the session input, which finds a session's run screen through the providers.
const ask = vi.hoisted(() => ({ screen: undefined as unknown }))
vi.mock('../../../src/main/providers', () => ({ getProvider: () => ({ runScreen: ask.screen }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const BULLET = String.fromCharCode(0x2022)
const DELETE = `${String.fromCharCode(27)}[3~`
const ENTER = '\r'
const SEND = `${DELETE}${ENTER}`
const paste = (text: string): string => `${PASTE_START}${text}${PASTE_END}`
const plain = (text: string): ScreenLine => ({ text, typed: text })

interface Options {
  /** The turn runs until then (default: all the way through). */
  turnEndsAt?: number
  /** A streaming reply as macOS draws it: no status row and no spinner, so
   *  the screen reads ready; the queue hint under a draft is all it shows. */
  unseen?: boolean
  /** The app's next wait after write `n` takes this much longer (its own
   *  process stalled), so what it reads is that much older. */
  stall?: { after: number; ms: number }
  /** A question comes up right after the app's last read, so write `n`
   *  (counted from 0) is the first that arrives at it. */
  questionAt?: number
  question?: 'command' | 'tool'
  /** The user presses Enter as write `n` is drawn, before the app reads it. */
  userEntersWith?: number
  /** The run ends once write `n` is made. */
  endsAt?: number
  /** The user types this as write `n` is drawn. */
  userTypes?: { with: number; text: string }
  /** What the composer holds at the start. */
  draft?: string
  /** How long Codex takes to act on the app's Delete and Enter. */
  enterTakes?: number
  /** A command question is up from the start. */
  askedAtStart?: boolean
  /** A question Codex asks as a command line runs. */
  asksOnEnter?: 'full access' | 'approval'
  /** Codex is in its Plan mode: the footer says so at its right. */
  planMode?: boolean
  /** Write `write` takes this long, and so does the read after it. */
  slow?: { write: number; ms: number }
  /** No composer is drawn on any read once write `n` is made. */
  noComposerAfter?: number
  /** As measured on Linux: of a write that starts with a key and is longer than
   *  1,024 bytes, only the key is read until the next write comes. */
  stallsAfterAKey?: boolean
  /** #868: the reads numbered `from` to `to` after write `write` (from 1) show
   *  a screen Codex has half drawn: no box and no footer, and last a row of the
   *  history with the prompt glyph (a windows-2025 run of the real CLI).
   *  `rows`: that screen, where it is not HALF. */
  half?: { write: number; from: number; to: number; rows?: ScreenLine[] }
  /** #864: how long Codex takes to draw a write past 1,000 characters. */
  longDrawMs?: number
  /** How long Codex takes to act on the app's Backspace sent on its own. */
  backspaceTakes?: number
  /** TYPE44: a write whose first key, into an empty composer, is a "/" with
   *  another "/" after it meets the gap a real Codex has where it takes that
   *  first key alone: its command list opens and the later "/" takes the
   *  list's first command (this name), that "/" gone. */
  firstKeyAlone?: string
  /** SLSH44: how long Codex takes over the app's nth "/" written on its own
   *  (from 0); every key behind it waits for it, as keys are taken in order. */
  slashTakes?: number[]
  /** SLSH44: Codex's command list takes a "/" typed while it is up as the pick
   *  of its first command (this name): the box reads the name and a space, and
   *  that "/" is gone (handle_key_event_with_slash_popup, at 0.153.4 and 0.180.0). */
  slashPicks?: string
  /** SLSH44: how long Codex takes over a write that holds a paste, and over the take-back's key; every key behind waits. */
  pasteTakes?: number
  takeBackTakes?: number
  /** SLSH44: the first paste is drawn in this many parts, one every `every` ms (Codex still taking it in). */
  pasteInPieces?: { pieces: number; every: number }
  /** SLSH44: the first paste is drawn only as far as its first this many characters. */
  drawnShort?: number
  /** SLSH44: the `count` reads after a write of exactly `after` each take `ms` (the clock moves within the call). */
  slowReads?: { after: string; count: number; ms: number }
  /** CDXB45: a busy computer: a read takes `ms` wherever `when` says so, told what has been written. */
  lateReads?: { ms: number; when: (writes: readonly string[]) => boolean }
  /** SLSH44: Codex takes in this many keys a second and no more, all of them in one queue in the order they arrive: the
   *  "/", the Backspace, each character of a paste, Ctrl+U, Delete and Enter (a busy computer). */
  keysPerSecond?: number
  /** SLSH44: with `keysPerSecond`, after this many keys taken, none for `ms`. */
  keyPause?: { after: number; ms: number }
  /** #885: how Codex draws a long text it took in parts. */
  drawsLong?: (composer: string) => string
  /** The composer never shows the last character of a paste. */
  losesLast?: boolean
  /** Codex on Windows drops every character outside the BMP from a paste. */
  pasteDropsAstral?: boolean
  /** The row Codex draws in the footer's place once a draft stands in a turn (a narrow pane, 0.155.1). */
  queueRow?: string
  /** The rows of sent messages stand above the composer, wrapped at this many
   *  characters; `earlier` were sent before the test began. */
  history?: { wrap: number; earlier?: string[]; pending?: boolean; earlierGoneAt?: number }
}

// With the blank rows a real screen has round a row of the history.
const HALF: ScreenLine[] = ['  Tip: Use /mcp to list configured MCP tools.', '', `${P} p11 probe hold-line-1 go`, ''].map(plain)

function codex(o: Options = {}) {
  let t = 0
  let composer = o.draft ?? ''
  let pending: Array<{ at: number; run: () => void }> = []
  const writes: string[] = []
  const sent: Array<{ text: string; inTurn: boolean }> = []
  let question: { kind: 'command' | 'tool' | 'full access'; heldUntil: number } | null = o.askedAtStart ? { kind: 'command', heldUntil: 0 } : null
  let answered = false
  let turnEndsAt = o.turnEndsAt ?? Number.POSITIVE_INFINITY

  let stalled = false
  let slashes = 0
  let pieced = false
  let shorted = false
  let slowLeft = 0
  let slowRead = false
  let unread = ''
  /** The user's own key writes, as main counts them (not the app's). */
  let userKeys = 0
  let turnStartsAt = 0
  const running = (): boolean => t >= turnStartsAt && t < turnEndsAt
  /** SLSH44: when the last key in Codex's queue is taken, and how many it has been given. */
  let takenAt = 0
  let queued = 0
  const queueKey = (arrived: number, k: string): void => {
    takenAt = Math.max(takenAt, arrived) + 1_000 / o.keysPerSecond! + (o.keyPause?.after === queued ? o.keyPause.ms : 0)
    queued++
    pending.push({ at: takenAt, run: () => key(k) })
  }
  const settle = (): void => {
    const due = pending.filter((p) => p.at <= t)
    pending = pending.filter((p) => p.at > t)
    for (const p of due) p.run()
  }
  let halfReads = 0
  const readScreen = (): ScreenLine[] => {
    if (slowRead && o.slow) { slowRead = false; t += o.slow.ms }
    if (slowLeft > 0 && o.slowReads) { slowLeft--; t += o.slowReads.ms }
    if (o.lateReads?.when(writes)) t += o.lateReads.ms
    settle()
    if (o.half && writes.length === o.half.write + 1) {
      halfReads++
      if (halfReads >= o.half.from && halfReads <= o.half.to) return o.half.rows ?? HALF
    }
    const head = [plain('  p11 reply')]
    if (o.history?.pending) head.push(...sent.map((m) => plain(`  ${String.fromCharCode(0x21b3)} ${m.text}`)))
    else if (o.history) {
      const wrap = o.history.wrap
      const earlier = t < (o.history.earlierGoneAt ?? Number.POSITIVE_INFINITY) ? o.history.earlier ?? [] : []
      for (const message of [...earlier, ...sent.map((m) => m.text)]) {
        const words = message.split(' ')
        const rows = words.reduce<string[]>((all, w) => (all.length && `${all.at(-1)} ${w}`.length <= wrap ? [...all.slice(0, -1), `${all.at(-1)} ${w}`] : [...all, w]), [])
        head.push(plain(''), ...rows.map((r, i) => plain(i === 0 ? `${P} ${r}` : `  ${r}`)), plain(''))
      }
    }
    if (question) {
      const words = question.kind === 'command' ? '  Would you like to run the following command?'
        : question.kind === 'tool' ? '  Allow the p11tool MCP server to run tool "p11_touch"?'
          : '  Enable full access?'
      return [...head, plain(words), plain(`${P} 1. Yes, proceed`), plain('  2. No')]
    }
    if (o.noComposerAfter !== undefined && writes.length > o.noComposerAfter) return head
    const status = running() && !o.unseen ? [plain(`${BULLET} Working (2s ${BULLET} esc to interrupt)`)] : []
    // Past 1,000 code points Codex shows a paste as its placeholder.
    const shows = composer.length > 1_000 ? (o.drawsLong ?? ((c: string) => `[Pasted Content ${c.length} chars]`))(composer) : composer
    const [first = '', ...more] = shows.split('\n')
    const row = composer === '' ? { text: `${P} Ask Codex to do anything`, typed: P } : plain(`${P} ${first}`)
    const below = more.map((line) => plain(line === '' ? '' : `  ${line}`))
    if (/^\/[a-z]*$/.test(composer)) return [...head, ...status, row, plain('  /model        choose what model and reasoning effort to use'), plain('  /permissions  choose what Codex is allowed to do')]
    const hint = running() && composer !== '' ? [plain('  tab to queue message')] : []
    const mode = o.planMode ? `${' '.repeat(40)}Plan mode (shift+tab to cycle)` : ''
    if (o.queueRow && running() && composer !== '') return [...head, ...status, plain(''), row, plain(''), plain(o.queueRow)]
    return [...head, ...status, row, ...below, plain(`  gpt-5.5 medium ${DOT} /tmp/work${mode}`), ...hint]
  }

  /** One key as Codex takes it: at a question, or at the composer. */
  const key = (k: string): void => {
    if (question) {
      const answers = question.kind === 'tool' ? /^[0-9]$/.test(k) : /^[0-9ya]$/i.test(k) || k === ENTER
      if (answers && (question.kind === 'tool' || t >= question.heldUntil)) { answered = true; question = null; return }
      question.heldUntil = t + 1_000
      return
    }
    if (k.startsWith(`${String.fromCharCode(27)}[A`)) return
    if (k === TAKE_BACK_JOIN_KEY) composer = composer.slice(0, -1)
    else if (k === TAKE_BACK_KEY) {
      const bol = composer.lastIndexOf('\n') + 1
      composer = composer.length > 1_000 ? '' : composer.slice(0, bol < composer.length ? bol : Math.max(0, bol - 1))
    }
    else if (k === ENTER) {
      if (composer === '') return
      sent.push({ text: composer, inTurn: running() })
      if (composer.startsWith('/') && o.asksOnEnter) question = { kind: o.asksOnEnter === 'full access' ? 'full access' : 'command', heldUntil: t + 1_000 }
      composer = ''
    } else if (k === '/' && o.slashPicks && /^\/[a-z]*$/.test(composer)) composer = `${o.slashPicks} `
    else if (k !== DELETE) {
      const next = o.firstKeyAlone && composer === '' && k.startsWith('/') ? k.indexOf('/', 1) : -1
      composer += next > 0 ? `${o.firstKeyAlone} ${k.slice(1, next)}${k.slice(next + 1)}` : k
    }
  }
  /** The keys of one write: a paste is one event (its text), Delete one key. */
  const keys = (data: string): string[] => {
    const out: string[] = []
    let i = 0
    while (i < data.length) {
      if (data.startsWith(PASTE_START, i)) {
        const end = data.indexOf(PASTE_END, i)
        const pasted = data.slice(i + PASTE_START.length, end)
        out.push(o.pasteDropsAstral ? pasted.replace(/[\ud800-\udbff][\udc00-\udfff]/g, '') : o.losesLast ? pasted.slice(0, -1) : pasted)
        i = end + PASTE_END.length
      } else if (data.startsWith(DELETE, i)) { out.push(DELETE); i += DELETE.length }
      else if (data[i] === ENTER || data[i] === TAKE_BACK_KEY || data[i] === TAKE_BACK_JOIN_KEY) { out.push(data[i]); i++ }
      else {
        let j = i
        while (j < data.length && !'\r\x15\x7f\x1b'.includes(data[j])) j++
        out.push(data.slice(i, Math.max(j, i + 1)))
        i = Math.max(j, i + 1)
      }
    }
    return out
  }

  const deps: ComposerSubmitDeps = {
    readScreen,
    readTitle: () => (running() && !o.unseen ? `${String.fromCharCode(0x2839)} work` : 'work'),
    size: () => ({ cols: 120, rows: 36 }),
    write: (data) => {
      settle()
      const n = writes.length
      writes.push(data)
      if (o.questionAt === n) question = { kind: o.question ?? 'command', heldUntil: t + 1_000 }
      let taken = unread + data
      unread = ''
      if (o.stallsAfterAKey && data.startsWith(TAKE_BACK_JOIN_KEY) && Buffer.byteLength(data) > 1_024) {
        unread = data.slice(1)
        taken = data.slice(0, 1)
      }
      const run = (): void => {
        for (const k of keys(taken)) key(k)
        if (o.userTypes?.with === n) composer += o.userTypes.text
        if (o.userEntersWith === n) key(ENTER)
      }
      if (o.slowReads && data === o.slowReads.after) slowLeft = o.slowReads.count
      const queue = (after: number, act: () => void): void => { pending.push({ at: Math.max(pending.at(-1)?.at ?? 0, t + after), run: act }) }
      const pasting = data.includes(PASTE_START) && !question
      if (o.keysPerSecond !== undefined) for (const k of keys(taken).flatMap((k) => (k === DELETE ? [k] : [...k]))) queueKey(t, k)
      // A question takes its keys as they come; the composer draws a moment later.
      else if (question) run()
      else if (pasting && o.pasteInPieces && !pieced) {
        pieced = true
        const all = keys(taken)
        const text = all.pop()!
        const { pieces, every } = o.pasteInPieces
        const size = Math.ceil(text.length / pieces)
        queue(50, () => all.forEach(key))
        for (let i = 0; i < pieces; i++) queue((i + 1) * every, () => key(text.slice(i * size, (i + 1) * size)))
      } else if (pasting && o.drawnShort !== undefined && !shorted) {
        shorted = true
        const all = keys(taken)
        const text = all.pop()!
        queue(50, () => { all.forEach(key); key(text.slice(0, o.drawnShort)) })
      } else if (pasting && o.pasteTakes !== undefined) queue(o.pasteTakes, run)
      else if (data.startsWith(TAKE_BACK_KEY) && o.takeBackTakes !== undefined) queue(o.takeBackTakes, run)
      // Codex takes its keys in the order they came.
      else pending.push({ at: Math.max(pending.at(-1)?.at ?? 0, t + (o.longDrawMs !== undefined && data.length > 1_000 ? o.longDrawMs : data.startsWith(DELETE) || data === ENTER ? o.enterTakes ?? 50 : data === TAKE_BACK_JOIN_KEY ? o.backspaceTakes ?? 50 : data === '/' ? o.slashTakes?.[slashes++] ?? 50 : 50)), run })
      if (o.slow?.write === n) { t += o.slow.ms; slowRead = true }
    },
    live: () => o.endsAt === undefined || writes.length <= o.endsAt,
    userKeys: () => userKeys,
    now: () => t,
    sleep: async (ms) => {
      t += Math.max(0, ms)
      if (o.stall && !stalled && writes.length === o.stall.after + 1) { stalled = true; t += o.stall.ms }
    },
  }
  return {
    deps, writes, sent,
    get answered() { return answered },
    get asked() { return question !== null },
    get composer() { settle(); return composer },
    get now() { return t },
    endTurnAt: (at: number) => { turnEndsAt = at },
    startTurnAt: (at: number) => { turnStartsAt = at },
    /** SLSH44: with `keysPerSecond`, a key of the user's at `at`: main counts it, and Codex takes it when its turn in the queue comes. */
    userPressesQueued: (k: string, at: number) => { pending.push({ at, run: () => { userKeys++; queueKey(at, k) } }) },
    /** The user presses a key of their own at `at`: main counts it, then Codex takes it. */
    userPresses: (k: string, at: number) => { pending.push({ at, run: () => { userKeys++; key(k) } }) },
    userPressesNow: (k: string) => { settle(); userKeys++; key(k) },
    /** A key of the user's that main counts at `counted` and Codex draws only at `drawn`. */
    userPressesDrawnLate: (k: string, counted: number, drawn: number) => { pending.push({ at: counted, run: () => { userKeys++ } }, { at: drawn, run: () => key(k) }) },
    /** Codex puts up a command question at `at`. */
    asksAt: (at: number) => { pending.push({ at, run: () => { question = { kind: 'command', heldUntil: at + 1_000 } } }) },
  }
}

const TEXT = 'carry on please and keep the change small'
const take = (s: ReturnType<typeof codex>, text = TEXT, opts: Record<string, unknown> = {}, over: Partial<ComposerSubmitDeps> = {}) =>
  submitToCodexComposer(text, { ...s.deps, ...over }, { readyWaitMs: 5_000, whileWorking: 'take', ...opts })

describe('a text that may go while Codex works', () => {
  it('where Codex reads a paste as keys, 8,000 characters drawn after 9 s are waited for and sent into the turn (#864)', async () => {
    const text = 'word and '.repeat(900).slice(0, 7_999) + 'z'
    const s = codex({ longDrawMs: 9_000 })
    expect(await take(s, text, {}, { textReadsAsKeys: true })).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text, inTurn: true }])
  })

  it('is typed into the turn: "/" first, then Backspace and the text as one paste, then Delete and Enter in one write', async () => {
    const s = codex()
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it.each([['a turn runs', undefined, 'typed into a turn'], ['no turn runs', 0, 'typed, the "/" first']] as const)('the line that times the typing says what happened, under a tag of its own: %s', async (_what, turnEndsAt, words) => {
    const s = codex({ turnEndsAt })
    const said: Array<{ msg: string; tag?: string }> = []
    expect(await take(s, TEXT, {}, { log: (msg: string, tag?: string) => said.push({ msg, tag }) })).toEqual({ delivered: true })
    const typed = said.filter((l) => l.msg.startsWith('typed'))
    expect(typed.map((l) => [l.msg.split(': the text went ')[0], l.tag])).toEqual([[words, 'codex-typed']])
  })

  it('a command line goes the same way, confirmed with its popup', async () => {
    const s = codex()
    expect(await take(s, '/model --reasoning=high', { command: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste('/model --reasoning=high')}`, SEND])
    expect(s.sent).toEqual([{ text: '/model --reasoning=high', inTurn: true }])
  })

  // The list of conversations has its key hints on two rows (resume_picker.rs at rust-v0.180.0).
  it('a command that opens the list of conversations is delivered, the command still at the prompt on the first read', async () => {
    const s = codex()
    const list = ['    3m ago      p11 probe hold-late-1 go', '  \u2193 more', `${String.fromCharCode(0x2500).repeat(40)} 1 / 25 ${DOT} 100% ${String.fromCharCode(0x2500)}`,
      ' enter resume   \u2303a archive   esc exit   \u2303c exit   tab focus', ' \u2303o comfy   \u2303t preview   \u2303e exp   \u2191/\u2193 browse'].map(plain)
    let held: ScreenLine[] | null = null
    let reads = 0
    const write = (data: string): void => { if (data === SEND) held = s.deps.readScreen(); s.deps.write(data) }
    const readScreen = () => (held ? (reads++ === 0 ? held : list) : s.deps.readScreen())
    expect(await take(s, '/resume', { command: true }, { write, readScreen })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste('/resume')}`, SEND])
    expect(reads).toBe(2)
  })

  it('a command that Codex asks to confirm as it runs is delivered; another question after it is not', async () => {
    const full = codex({ asksOnEnter: 'full access' })
    expect(await take(full, '/permissions :danger-full-access', { command: true })).toEqual({ delivered: true })
    const other = codex({ asksOnEnter: 'approval' })
    expect(await take(other, '/permissions :workspace', { command: true })).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(other.answered).toBe(false)
  })

  it('at a prompt that reads ready goes the same way, the "/" first, on every system (#880)', async () => {
    const streaming = codex({ unseen: true })
    expect(await take(streaming)).toEqual({ delivered: true })
    expect(streaming.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(streaming.sent).toEqual([{ text: TEXT, inTurn: true }])
    const idle = codex({ turnEndsAt: 0 })
    expect(await take(idle)).toEqual({ delivered: true })
    expect(idle.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(idle.sent).toEqual([{ text: TEXT, inTurn: false }])
  })

  it('a turn that ends between the text and its Enter still gets the text, once', async () => {
    const s = codex()
    const write = s.deps.write
    s.deps.write = (d) => { write(d); if (d.includes(PASTE_START)) s.endTurnAt(s.now + 60) }
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })
})

// In a very narrow pane Codex draws a shorter queue hint in the footer's place once a draft stands in a turn.
describe('a narrow pane in a turn, the queue hint in place of the footer (40 columns)', () => {
  it.each([
    ['one space before the context left', '  tab to queue message 98% context left'],
    ['the short hint', '  tab to queue'],
    ['the short hint with Plan mode and the context left', `  tab to queue ${DOT} Plan mode 98% context left`],
  ])('%s: the text is read over it, and goes into the turn', async (_what, queueRow) => {
    const s = codex({ queueRow })
    expect(await take(s, TEXT, {}, { size: () => ({ cols: 40, rows: 36 }) })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })
})

describe('a question is never answered', () => {
  const positions = [[0, 'before the "/"'], [1, 'before the text'], [2, 'before the Enter']] as const
  for (const question of ['command', 'tool'] as const) {
    it.each(positions)(`(${question}) coming up before write %i, %s`, async (at) => {
      const s = codex({ questionAt: at, question })
      const result = await take(s)
      // `typed` once the text itself has been written.
      expect(result).toEqual({ delivered: false, reason: 'prompt-on-screen', ...(at === 0 ? {} : { typed: true }) })
      expect(s.writes.length, 'nothing is written after it is seen').toBe(at + 1)
      expect(s.answered).toBe(false)
      expect(s.asked, 'it is still there').toBe(true)
      expect(s.sent).toEqual([])
    })
  }

  // Where the app's own "/" is to be taken out and a question stands there instead, the answer says so, as every other does.
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  /** The question comes up as `when` is logged. */
  const askedAtLog = (s: ReturnType<typeof codex>, when: string): void => { s.deps.log = (msg) => { if (msg.includes(when)) s.asksAt(s.now) } }
  it.each([
    ['a short text, up as the screen is looked at to take the "/" back', TEXT, {}, (s: ReturnType<typeof codex>) => {
      // No screen for longer than the "/" is waited for, and the question comes up meanwhile.
      const write = s.deps.write
      let until = 0
      s.deps.write = (d) => { write(d); if (d === '/') { until = s.now + 6_000; s.asksAt(s.now + 1_000) } }
      s.deps.settle = async () => s.now >= until
    }, ['/']],
    ['a short text, up while the "/" is being taken back', TEXT, { stall: { after: 0, ms: 900 } }, (s: ReturnType<typeof codex>) => {
      const write = s.deps.write
      s.deps.write = (d) => { write(d); if (d === TAKE_BACK_JOIN_KEY) s.asksAt(s.now + 50) }
    }, ['/', TAKE_BACK_JOIN_KEY]],
    ['a long text whose "/" stays', LONG, { backspaceTakes: 900 }, (s: ReturnType<typeof codex>) => askedAtLog(s, 'was not shown gone in time'), ['/', TAKE_BACK_JOIN_KEY]],
    ['a long text whose "/" is read gone late', LONG, { slow: { write: 1, ms: 900 } }, (s: ReturnType<typeof codex>) => askedAtLog(s, 'read too long ago'), ['/', TAKE_BACK_JOIN_KEY]],
  ] as const)('met as the app takes its "/" back, it is said as a question: %s', async (_what, text, options, arrange, writes) => {
    const s = codex(options)
    arrange(s)
    expect(await take(s, text, { paste: true })).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual(writes)
    expect(s.answered).toBe(false)
    expect(s.asked, 'it is still there').toBe(true)
    expect(s.sent).toEqual([])
  })

  it('one already up at the start: nothing is typed', async () => {
    const s = codex({ askedAtStart: true })
    expect(await take(s)).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual([])
  })
})

describe('when the screen is slow, or the user types', () => {
  it('a "/" read too long after it was written is taken back, and the text is typed again into the turn', async () => {
    const s = codex({ stall: { after: 0, ms: 900 } })
    let waited = 0
    const result = take(s, TEXT, { onWaiting: () => { waited++ } })
    expect(await result).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(waited).toBe(1)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('a text read too long after it was written gets no Enter: taken back, and typed again into the turn', async () => {
    const s = codex({ stall: { after: 1, ms: 900 } })
    const result = await take(s)
    expect(result).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, TAKE_BACK_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('the user types beside the "/": nothing more is written and their text stays', async () => {
    const s = codex({ userTypes: { with: 0, text: 'and' } })
    expect(await take(s)).toEqual({ delivered: false, reason: 'busy-timeout', why: 'text-at-prompt' })
    expect(s.writes).toEqual(['/'])
    expect(s.composer).toBe('/and')
  })

  it('the user types between the text and its Enter: no Enter, and their text stays', async () => {
    const s = codex({ userTypes: { with: 1, text: ' x' } })
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', why: 'text-at-prompt', typed: true })
    expect(s.writes).toHaveLength(2)
    expect(s.composer).toBe(`${TEXT} x`)
    expect(s.sent).toEqual([])
  })

  it('the user sends the shown text themselves before the app\'s Enter: it is never typed a second time', async () => {
    const s = codex()
    const sleep = s.deps.sleep
    let theirs = false
    s.deps.sleep = async (ms) => {
      await sleep(ms)
      if (!theirs && s.composer === TEXT) { theirs = true; s.deps.write(ENTER) }
    }
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it.each([
    // Past the wait after the Enter: read gone at the take-back's second look, or only once its key has gone.
    ['seen gone before anything is taken back', 'x'.repeat(8_000), { delivered: true }, 5_050],
    ['seen gone only after the take-back key', TEXT, { delivered: false, reason: 'not-drawn', typed: true }, 5_600],
  ] as const)('an Enter Codex acts on late (%s) sends the text once: never typed again', async (_name, text, want, enterTakes) => {
    const s = codex({ enterTakes, turnEndsAt: 60_000 })
    expect(await take(s, text)).toEqual(want)
    expect(s.writes.filter((w) => w.includes(PASTE_START))).toHaveLength(1)
    expect(s.sent).toEqual([{ text, inTurn: true }])
  })

  it('text already at the prompt: nothing is typed, and the answer says why', async () => {
    const s = codex({ draft: 'half a thought' })
    expect(await take(s)).toEqual({ delivered: false, reason: 'busy-timeout', why: 'text-at-prompt' })
    expect(s.writes).toEqual([])
  })
})

// TYPE44 (2.1.3-beta.44): a text whose first word is no command's name is a
// plain message, whatever its first sign: a running turn never holds it back.
// It goes the turn's way ("/" first, Backspace, then the text as one paste),
// its space still in front, so Codex opens no command list for it.
describe('a text that starts with a folder path goes like any other text', () => {
  const PATHS = ['/demo/notes is a folder, carry on', '//demo/share is a folder', '/ demo/notes is a folder', '/demo.d/notes holds them', '/demo/my notes are here']
  const doorOver = (s: ReturnType<typeof codex>) => codexDoorMembers({ has: () => true, submit: (_id, text, opts) => submitToCodexComposer(text, s.deps, opts) })
  const press = (s: ReturnType<typeof codex>, text: string) => doorOver(s).prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)

  it.each([['while a turn runs', undefined, true], ['while none runs', 0, false]] as const)('a prompt button (Announce and a broadcast are the same door) sends it %s: its exact writes, once', async (_when, turnEndsAt, inTurn) => {
    for (const text of PATHS) {
      const s = codex({ turnEndsAt, firstKeyAlone: '/model' })
      expect(await press(s, text), text).toEqual({ outcome: 'sent' })
      expect(s.writes, text).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(` ${text}`)}`, SEND])
      expect(s.sent, text).toEqual([{ text: ` ${text}`, inTurn }])
    }
  })

  it('so does Ask Conductor\'s question', async () => {
    for (const text of PATHS) {
      const s = codex({ firstKeyAlone: '/model' })
      expect(await doorOver(s).ask('t', text, { readyWaitMs: 10_000, removed: () => {} }), text).toMatchObject({ delivered: true })
      expect(s.writes, text).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(` ${text}`)}`, SEND])
      expect(s.sent, text).toEqual([{ text: ` ${text}`, inTurn: true }])
    }
  })

  it('the Watchdog\'s retry types it as it types every text, at the ready prompt, with its space', async () => {
    for (const text of PATHS) {
      const s = codex({ turnEndsAt: 0, firstKeyAlone: '/model' })
      expect(await doorOver(s).retry('t', text, { readyWaitMs: 10_000, readyBy: 10_000 }), text).toMatchObject({ delivered: true })
      expect(s.writes, text).toEqual([` ${text}`, ENTER])
    }
  })

  it('a text whose first word is a command\'s name still waits for the ready prompt during a turn: nothing typed', async () => {
    for (const text of ['/status page is wrong', '/tmp is full', '/compact']) {
      const s = codex()
      expect(await press(s, text), text).toMatchObject({ outcome: 'not-sent', reason: 'busy-timeout' })
      expect(s.writes, text).toEqual([])
    }
  })
})

describe('a text that waits for the turn to end', () => {
  it('\'after\' waits, telling once, and the turn\'s time is not counted', async () => {
    const s = codex({ turnEndsAt: 60_000 })
    let told = 0
    const result = await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 5_000, whileWorking: 'after', onWaiting: () => { told++ } })
    expect(result).toEqual({ delivered: true })
    expect(told).toBe(1)
    expect(s.writes).toEqual([TEXT, ENTER])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })

  it('a canvas line in a turn of ten minutes is typed when it ends', async () => {
    const s = codex({ turnEndsAt: 600_000 })
    // The marker queue's own bound (its fallback flush) is two minutes.
    const result = await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 120_000, whileWorking: 'after' })
    expect(result).toEqual({ delivered: true })
    expect(s.now).toBeGreaterThanOrEqual(600_000)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })

  it('never past readyBy, and the answer says Codex was working', async () => {
    const s = codex()
    const result = await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 5_000, readyBy: 8_000, whileWorking: 'after' })
    expect(result).toEqual({ delivered: false, reason: 'busy-timeout', why: 'working' })
    expect(s.now).toBeGreaterThanOrEqual(8_000)
    expect(s.now).toBeLessThan(9_000)
    expect(s.writes).toEqual([])
  })

  it('a caller that takes it back while it waits: nothing typed', async () => {
    const s = codex()
    const result = await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 5_000, whileWorking: 'after', stillWanted: () => s.now < 10_000 })
    expect(result).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([])
  })

  it('a caller that takes it back between the Backspace and the paste of a long text: no paste', async () => {
    const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
    const s = codex({ turnEndsAt: 30_000 })
    const result = await take(s, long, { paste: true, stillWanted: () => !s.writes.includes(TAKE_BACK_JOIN_KEY) })
    expect(result).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
  })

  // What a caller can still take back ends where the text is written, so it is told just then.
  it.each([
    ['a short text', TEXT, {}],
    ['a long text', `carry on ${'abcdefghij '.repeat(110).trimEnd()}`, { paste: true }],
  ])('%s: the caller is told once, as the text itself is about to be written', async (_name, text, opts) => {
    const s = codex({ turnEndsAt: 30_000 })
    const told: number[] = []
    const result = await take(s, text, { ...opts, stillWanted: (writing?: boolean) => { if (writing) told.push(s.writes.length); return true } })
    expect(result).toEqual({ delivered: true })
    expect(told).toEqual([s.writes.findIndex((w) => w.includes(text))])
  })

  const KEYED = [['take 2 of them', {}], ['one line\nand two', { paste: true }], ['a tab\there', { paste: true }]] as const

  // Codex holds back both an approval and a question from 0.174.0; before it, or where the version is not known, such a text waits.
  it.each([undefined, '0.153.4', '0.173.9'])('a text with a digit, a line break or a tab, where Codex reads a paste as keys and was started as %s, waits too', async (version) => {
    const older: Partial<ComposerSubmitDeps> = { textReadsAsKeys: true, ...(version ? { startedVersion: () => version } : {}) }
    for (const [text, opts] of KEYED) {
      const s = codex({ turnEndsAt: 30_000 })
      let first = -1
      const write = s.deps.write
      s.deps.write = (d) => { if (first < 0) first = s.now; write(d) }
      const result = await take(s, text, opts, older)
      expect(result).toEqual({ delivered: true })
      expect(s.sent).toEqual([{ text, inTurn: false }])
      expect(first, 'nothing is written while the turn runs').toBeGreaterThanOrEqual(30_000)
    }
    const plainWords = codex()
    expect(await take(plainWords, TEXT, {}, older)).toEqual({ delivered: true })
    expect(plainWords.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it.each(['0.174.0', '0.179.0'])('started as %s it goes into the running turn there too, as on the other systems', async (version) => {
    for (const [text, opts] of KEYED) {
      const s = codex({ turnEndsAt: 30_000 })
      expect(await take(s, text, opts, { textReadsAsKeys: true, startedVersion: () => version })).toEqual({ delivered: true })
      expect(s.sent).toEqual([{ text, inTurn: true }])
    }
  })

  it('a long text goes into the turn too: its Backspace first, the paste once the "/" is gone', async () => {
    const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
    const s = codex({ stallsAfterAKey: true, turnEndsAt: 30_000 })
    expect(await take(s, long, { paste: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, paste(long), SEND])
    expect(s.sent).toEqual([{ text: long, inTurn: true }])
  })

  it('a question that comes up after that Backspace gets no paste, and nothing of the text is said to be there', async () => {
    const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
    const s = codex({ questionAt: 1 })
    expect(await take(s, long, { paste: true })).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    expect(s.answered).toBe(false)
  })

  it('a turn of Plan mode takes a text as every turn does: Codex takes it itself (#880)', async () => {
    const s = codex({ planMode: true, turnEndsAt: 30_000 })
    let told = 0
    expect(await take(s, TEXT, { onWaiting: () => { told++ } })).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(told).toBe(0)
  })

  it('the wait is handed to the caller of the door, who is asked when it is over', async () => {
    const s = codex({ turnEndsAt: 4_000 })
    let handed = 0
    const result = await submitToCodexComposer(TEXT, {
      ...s.deps,
      whileWaiting: async (over) => {
        handed++
        while (!(await over())) await s.deps.sleep(500)
      },
    }, { readyWaitMs: 5_000, whileWorking: 'after' })
    expect(result).toEqual({ delivered: true })
    expect(handed).toBe(1)
  })

  it('a caller with no rule for a turn is as before: it waits its own bound, and says why only when asked', async () => {
    const s = codex()
    expect(await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 5_000 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(await submitToCodexComposer(TEXT, s.deps, { readyWaitMs: 1_000, explain: true })).toEqual({ delivered: false, reason: 'busy-timeout', why: 'working' })
    expect(s.writes).toEqual([])
  })
})

describe('the turn rule\'s clock runs from the start of the read or write', () => {
  const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`

  it.each([
    ['"/"', 0, ['/', TAKE_BACK_JOIN_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND]],
    ['text', 1, ['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, TAKE_BACK_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND]],
  ] as const)('the %s step: a write and a read of 400 ms each, and no key goes on it: taken back, and typed again', async (_name, write, writes) => {
    const s = codex({ slow: { write, ms: 400 } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('a long text: a Backspace and a read of 400 ms each, and no paste goes on it: the "/" again, then the paste', async () => {
    const s = codex({ slow: { write: 1, ms: 400 } })
    expect(await take(s, long, { paste: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(long), SEND])
    expect(s.sent).toEqual([{ text: long, inTurn: true }])
  })

  it('a long text: with no composer on screen after its Backspace, no paste is typed', async () => {
    const s = codex({ noComposerAfter: 1 })
    expect(await take(s, long, { paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    expect(s.sent).toEqual([])
  })

  it('is shorter where Codex reads the text as keys', async () => {
    // Taken back and typed again where the hold is the shorter one.
    const keys = codex({ stall: { after: 0, ms: 450 } })
    expect(await take(keys, TEXT, {}, { textReadsAsKeys: true })).toEqual({ delivered: true })
    expect(keys.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(keys.sent).toEqual([{ text: TEXT, inTurn: true }])
    const other = codex({ stall: { after: 0, ms: 450 } })
    expect(await take(other)).toEqual({ delivered: true })
    expect(other.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(other.sent).toEqual([{ text: TEXT, inTurn: true }])
  })
})

describe('once the text is written, it is never typed a second time on a doubt', () => {
  it('the user sends it before the app has read it: not typed again, and said to be there perhaps', async () => {
    const s = codex({ userEntersWith: 1, turnEndsAt: 60_000 })
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(s.writes.filter((w) => w.includes(TEXT))).toHaveLength(1)
  })

  it('the run ends at the Enter, before a read shows the text gone: not said to be delivered', async () => {
    const s = codex({ endsAt: 2 })
    expect(await take(s)).toEqual({ delivered: false, reason: 'session-gone', typed: true })
    expect(s.writes).toHaveLength(3)
  })
})

describe('#868: a screen Codex has only half drawn says nothing about what the box holds', () => {
  it('between the "/" and its read: the "/" is not taken for the user typing', async () => {
    const s = codex({ half: { write: 0, from: 1, to: 2 } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('between the text and its Enter: the text is read again, and sent once', async () => {
    const s = codex({ half: { write: 1, from: 1, to: 2 } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  // Codex redraws in parts, and one read can catch its own dim placeholder half drawn (seen in the CI run of the real
  // CLI). That says nothing of the box: not the user's text, and not an empty prompt.
  const torn = (running: boolean): ScreenLine[] => [plain('  p11 reply'), ...(running ? [plain(`${BULLET} Working (2s ${BULLET} esc to interrupt)`)] : []), { text: `${P} Ask Codex t`, typed: P }, plain(`  gpt-5.5 medium ${DOT} /tmp/work`)]
  it.each([
    ['in a running turn', 'after the "/"', 0, true, TEXT],
    ['in a running turn', 'after the text', 1, true, TEXT],
    ['at an idle prompt', 'after the "/"', 0, false, TEXT],
    ['at an idle prompt', 'after the text', 1, false, TEXT],
    ['for a command', 'after the "/"', 0, false, '/goal pause'],
    ['for a command', 'after the text', 1, false, '/goal pause'],
  ] as const)('one read of a half-drawn placeholder %s, %s: the text goes, and nothing is left', async (_where, _when, write, running, text) => {
    const s = codex({ turnEndsAt: running ? 60_000 : 0, half: { write, from: 1, to: 1, rows: torn(running) } })
    expect(await take(s, text, text.startsWith('/') ? { command: true } : {})).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(text)}`, SEND])
    expect(s.sent).toEqual([{ text, inTurn: running }])
    expect(s.composer).toBe('')
  })

  // Two half screens seen on macOS: the banner box, the tip and the last message sent, its blank rows round it.
  const bar = String.fromCharCode(0x2502)
  const rule = (left: number, right: number): string => `${String.fromCharCode(left)}${String.fromCharCode(0x2500).repeat(44)}${String.fromCharCode(right)}`
  const seen = (version: string, tip: string): ScreenLine[] => [
    rule(0x256d, 0x256e),
    `${bar} >_ OpenAI Codex (v${version})                   ${bar}`,
    `${bar}                                            ${bar}`,
    `${bar} model:     gpt-5.5   /model to change      ${bar}`,
    `${bar} directory: /tmp/work                       ${bar}`,
    rule(0x2570, 0x256f),
    '', `  Tip: ${tip}`, '', `${P} p11 probe hold-command-text-1 go`, '',
  ].map(plain)

  it('the screen 0.155.1 showed between the "/" and its read: the text goes, and no "/" is left', async () => {
    const rows = seen('0.155.1', "New Build faster with the Desktop app. Run 'codex app' or visit https://chatgpt.com/codex")
    const s = codex({ half: { write: 0, from: 1, to: 2, rows } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(s.composer).toBe('')
  })

  it('the screen 0.153.4 showed between the text and its Enter: the Enter goes, and no text is left', async () => {
    const rows = seen('0.153.4', 'Use /status to see the current model, approvals, and token usage.')
    const s = codex({ half: { write: 1, from: 1, to: 2, rows } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(s.composer).toBe('')
  })

  it('for good after the text: no Enter, nothing is erased unread, and it is not said the user typed', async () => {
    const s = codex({ half: { write: 1, from: 1, to: 10_000 } })
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`])
    expect(s.sent).toEqual([])
  })

  it('as the "/" is taken back: the box is read again, and no "/" is left at the prompt', async () => {
    // The "/" is read too late, and the take-back's own read is half drawn.
    const s = codex({ stall: { after: 0, ms: 900 }, half: { write: 0, from: 2, to: 2 } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('as the text is taken back: the box is read again before Ctrl+U, and nothing is left at the prompt', async () => {
    const s = codex({ stall: { after: 1, ms: 900 }, half: { write: 1, from: 2, to: 2 } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, TAKE_BACK_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })
})

/** Runs `then` at the take-back's first look for TEXT: the first read at or after the time the wait for its paste
 *  ends. */
function atTheFirstLook(s: ReturnType<typeof codex>, then: () => void) {
  const { readScreen, write } = s.deps
  let wroteAt: number | null = null
  let done = false
  s.deps.write = (d) => { write(d); if (wroteAt === null && d.includes(PASTE_START)) wroteAt = s.now }
  s.deps.readScreen = () => {
    const lines = readScreen()
    if (!done && wroteAt !== null && s.now >= wroteAt + submitIngestionWindowMs(TEXT.length)) { done = true; then() }
    return lines
  }
}

describe('#853: a text the user sends as the app takes it back is never typed again', () => {
  it.each([1, 50, 99])('the Enter %i ms after the first look: sent once, no key after it, nothing typed again', async (after) => {
    // The text is read too late: taken back, and it would go after the turn.
    const s = codex({ stall: { after: 1, ms: 900 }, turnEndsAt: 30_000 })
    atTheFirstLook(s, () => s.userPresses(ENTER, s.now + after))
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('the Enter between the second look and the take-back\'s key: sent once, nothing typed again', async () => {
    const s = codex({ stall: { after: 1, ms: 900 }, turnEndsAt: 30_000 })
    const write = s.deps.write
    s.deps.write = (d) => { if (d === TAKE_BACK_KEY) s.userPressesNow(ENTER); write(d) }
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, TAKE_BACK_KEY])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('a key of the user\'s that sends nothing: the text is taken back and not typed again by itself', async () => {
    const s = codex({ stall: { after: 1, ms: 900 }, turnEndsAt: 30_000 })
    const write = s.deps.write
    s.deps.write = (d) => { if (d === TAKE_BACK_KEY) s.userPressesNow(`${String.fromCharCode(27)}[A`); write(d) }
    expect((await take(s)).delivered).toBe(false)
    expect(s.sent).toEqual([])
    expect(s.writes.filter((w) => w.includes(TEXT))).toHaveLength(1)
  })
})

describe('#853: a take-back erases nothing of the user\'s', () => {
  /** `ms` after the text is written the user sends it, and starts the next message with `next`. */
  const sendsThenTypes = (s: ReturnType<typeof codex>, ms: number, next: string): void => {
    const write = s.deps.write
    let done = false
    s.deps.write = (d) => {
      write(d)
      if (done || !d.includes(TEXT)) return
      done = true
      s.userPresses(ENTER, s.now + ms)
      for (const k of next) s.userPresses(k, s.now + ms)
    }
  }

  // Each is a part of TEXT too, so the box reads as holding only the app's own text.
  it.each(['ca', 'pl', 'k'])('in a turn, "%s" typed once the user sent the text stays, and no take-back key goes', async (next) => {
    const s = codex({ stall: { after: 1, ms: 900 }, turnEndsAt: 30_000 })
    sendsThenTypes(s, 500, next)
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`])
    expect(s.composer).toBe(next)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('at rest too, where the user sends it before the app has read it', async () => {
    const s = codex({ turnEndsAt: 0 })
    sendsThenTypes(s, 60, 'ca')
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`])
    expect(s.composer).toBe('ca')
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })
})

describe('the take-back of a text typed into a turn', () => {
  it('a question that comes up between its two looks is said as a question, and no key goes to it', async () => {
    const s = codex({ stall: { after: 1, ms: 900 }, turnEndsAt: 30_000 })
    atTheFirstLook(s, () => s.asksAt(s.now + 50))
    expect(await take(s)).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`])
    expect(s.asked).toBe(true)
    expect(s.answered).toBe(false)
  })

  it('where Codex reads a paste as keys, a long text is given longer to arrive before its take-back key', async () => {
    const text = `${'word and '.repeat(445).slice(0, 3_999)}z`
    // The paste (the third write of a long text's turn rule) is read too late.
    const s = codex({ stall: { after: 2, ms: 900 }, turnEndsAt: 60_000 })
    let pastedAt = 0
    let takenAt = 0
    const write = s.deps.write
    s.deps.write = (d) => { write(d); if (d.includes(PASTE_START)) pastedAt ||= s.now; else if (d === TAKE_BACK_KEY) takenAt ||= s.now }
    await take(s, text, {}, { textReadsAsKeys: true })
    expect(takenAt - pastedAt).toBeGreaterThanOrEqual(submitIngestionWindowMs(4_000, true))
    expect(submitIngestionWindowMs(4_000, true) - submitIngestionWindowMs(4_000)).toBeGreaterThan(5_000)
  })
})

describe('#853: the app\'s own "/" is not taken out once the user pressed a key since it was written', () => {
  const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  /** The first time the app writes `key`: a letter of the user's, counted `counted` ms later and drawn `drawn` ms after that. */
  const pressesAfter = (s: ReturnType<typeof codex>, key: string, counted: number, drawn: number): void => {
    const write = s.deps.write
    let done = false
    s.deps.write = (d) => {
      write(d)
      if (done || d !== key) return
      done = true
      s.userPressesDrawnLate('a', s.now + counted, s.now + counted + drawn)
    }
  }

  // The letter is counted before the read that shows the "/" and drawn after it: that read shows the "/" alone.
  it.each([
    ['a short text', TEXT, {}],
    ['a long text, whose Backspace goes alone', long, { paste: true }],
    ['a command line', '/model --reasoning=high', { command: true }],
  ] as const)('%s: no Backspace takes the letter, no text is typed, and the answer says text is at the prompt', async (_name, text, opts) => {
    for (const [counted, drawn] of [[60, 60], [90, 20]]) {
      const s = codex({ turnEndsAt: 30_000 })
      pressesAfter(s, '/', counted, drawn)
      expect(await take(s, text, opts)).toEqual({ delivered: false, reason: 'busy-timeout', why: 'text-at-prompt' })
      expect(s.writes).toEqual(['/'])
      await s.deps.sleep(200)
      expect(s.composer).toBe('/a')
      expect(s.sent).toEqual([])
    }
  })

  it.each([
    ['a short text', TEXT, {}],
    ['a long text', long, { paste: true }],
  ] as const)('%s: a key pressed before the "/" was written stops nothing', async (_name, text, opts) => {
    const s = codex()
    s.userPressesNow(`${String.fromCharCode(27)}[A`)
    expect(await take(s, text, opts)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text, inTurn: true }])
  })

  // Every other path that takes the "/" out: the letter is counted before that path's Backspace and drawn after its
  // read. Each answers that the text was not sent, types nothing more and sends nothing.
  it('the "/" is read too long after it was written: said not sent, and the letter stays', async () => {
    const s = codex({ stall: { after: 0, ms: 900 }, turnEndsAt: 30_000 })
    pressesAfter(s, '/', 960, 80)
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(['/'])
    await s.deps.sleep(200)
    expect(s.composer).toBe('/a')
    expect(s.sent).toEqual([])
  })

  it('its caller no longer wants it (a newer line takes its place): no Backspace either', async () => {
    const s = codex({ stall: { after: 0, ms: 900 }, turnEndsAt: 30_000 })
    pressesAfter(s, '/', 960, 80)
    expect(await take(s, TEXT, { stillWanted: () => s.writes.length === 0 })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual(['/'])
    await s.deps.sleep(200)
    expect(s.composer).toBe('/a')
    expect(s.sent).toEqual([])
  })

  // A long text's own Backspace is out, not yet acted on, and a second one would take the user's letter.
  it.each([
    ['the "/" of a long text is not shown gone in time', 2_000, () => ({})],
  ] as const)('%s: no second Backspace, said not sent, and the letter stays', async (_name, backspaceTakes, over) => {
    const s = codex({ backspaceTakes, turnEndsAt: 30_000 })
    pressesAfter(s, TAKE_BACK_JOIN_KEY, 50, backspaceTakes - 40)
    expect(await take(s, long, { paste: true }, over(s))).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    await s.deps.sleep(backspaceTakes + 100)
    expect(s.composer).toBe('a')
    expect(s.sent).toEqual([])
  })
})

// #885: Codex can take one paste of the app's in two parts, and then draws "[Pasted Content N chars]" and the rest of
// the text as it is, or two placeholders. That is all the app's own text, not the user's typing.
describe('#885: a long text Codex took in parts', () => {
  const long = Array.from({ length: 1_400 }, (_, i) => `w${i}`).join(' ').slice(0, 8_000)
  const placeholder = (n: number) => `[Pasted Content ${n} chars]`
  const headAndRest = (c: string) => `${placeholder(5_165)}${c.slice(5_165)}`
  const twoPlaceholders = (c: string) => `${placeholder(5_165)}${placeholder(c.length - 5_165)}`

  it.each([['a placeholder and the rest', headAndRest], ['two placeholders', twoPlaceholders]])('%s: it is the whole text, and its Enter goes', async (_name, drawsLong) => {
    for (const turnEndsAt of [60_000, 0]) {
      const s = codex({ drawsLong, turnEndsAt })
      expect(await take(s, long)).toEqual({ delivered: true })
      expect(s.sent).toEqual([{ text: long, inTurn: turnEndsAt > 0 }])
      expect(s.composer).toBe('')
    }
  })

  it('a letter the user typed after it holds the Enter back, and the box keeps it all', async () => {
    const s = codex({ drawsLong: headAndRest, turnEndsAt: 60_000, userTypes: { with: 2, text: 'X' } })
    expect(await take(s, long)).toMatchObject({ delivered: false, typed: true })
    expect(s.sent).toEqual([])
    expect(s.composer).toBe(`${long}X`)
  })

  it('two placeholders of one size, the second numbered "#2" as Codex numbers it: the whole text, and its Enter goes', async () => {
    const own = 'word and '.repeat(900).slice(0, 8_000)
    const s = codex({ drawsLong: () => `${placeholder(4_000)}${placeholder(4_000)}#2`, turnEndsAt: 60_000 })
    expect(await take(s, own)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: own, inTurn: true }])
  })

  it('"#2" the user types after the one whole placeholder is theirs: no Enter', async () => {
    const s = codex({ drawsLong: (c) => `${placeholder(long.length)}${c.slice(long.length)}`, turnEndsAt: 60_000, userTypes: { with: 2, text: '#2' } })
    expect(await take(s, long)).toMatchObject({ delivered: false, typed: true })
    expect(s.sent).toEqual([])
    expect(s.composer).toBe(`${long}#2`)
  })

  it('a rest of the app\'s own that begins "#12" is the text\'s, not a number of Codex\'s', async () => {
    const own = `${long.slice(0, 5_165)}#12 is the one to fix`
    const s = codex({ drawsLong: headAndRest, turnEndsAt: 60_000 })
    expect(await take(s, own)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: own, inTurn: true }])
  })

  it('and so after a second placeholder of another size, which Codex gives no number', async () => {
    const own = `${long.slice(0, 6_000)}#12 is the one to fix`
    const s = codex({ drawsLong: (c) => `${placeholder(4_000)}${placeholder(2_000)}${c.slice(6_000)}`, turnEndsAt: 60_000 })
    expect(await take(s, own)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: own, inTurn: true }])
  })

  it('a rest that is not the text\'s from that character on is not the app\'s: no Enter', async () => {
    const s = codex({ drawsLong: (c) => `${placeholder(5_100)}${c.slice(5_165)}`, turnEndsAt: 60_000 })
    expect(await take(s, long)).toMatchObject({ delivered: false, typed: true })
    expect(s.sent).toEqual([])
  })

  it('parts that stop short of the end are its own but not the whole text: no Enter, and they are taken back', async () => {
    const s = codex({ drawsLong: (c) => `${placeholder(5_165)}${c.slice(5_165, 7_000)}`, turnEndsAt: 60_000 })
    expect(await take(s, long)).toMatchObject({ delivered: false })
    expect(s.sent).toEqual([])
    expect(s.composer).toBe('')
  })
})

// #880: a canvas note in a tab that sends no turn events is held by the door itself, which says so.
describe('#880: a canvas note held by the door for a turn', () => {
  const NOTE = 'Review R1 on the canvas'
  const door = (s: ReturnType<typeof codex>) => codexDoorMembers({ has: () => true, submit: (_id, text, opts) => submitToCodexComposer(text, s.deps, opts) } as never)

  it('says it waits, then goes once the turn ends', async () => {
    const s = codex({ turnEndsAt: 6_000 })
    const said: number[] = []
    const answer = await door(s).marker('s', NOTE, { readyWaitMs: 60_000, onWaiting: () => said.push(s.now) })
    expect(answer).toEqual({ delivered: true })
    expect(said).toHaveLength(1)
    expect(said[0]).toBeLessThan(6_000)
    expect(s.sent).toEqual([{ text: NOTE, inTurn: false }])
  })

  it('says nothing where no turn runs', async () => {
    const s = codex({ turnEndsAt: 0 })
    const said: number[] = []
    expect(await door(s).marker('s', NOTE, { readyWaitMs: 60_000, onWaiting: () => said.push(s.now) })).toEqual({ delivered: true })
    expect(said).toEqual([])
  })
})

// 2.1.3-beta.43: a text that waits for the turn (a canvas note, a Watchdog retry) is written into a reply the
// screen does not show (macOS). Only the queue hint under it then says a turn runs.
describe('a text written into a reply the screen does not show (macOS)', () => {
  const HELD = 'Review R3: 5 notes on the canvas'
  const held = (s: ReturnType<typeof codex>, opts: Record<string, unknown> = {}, over: Partial<ComposerSubmitDeps> = {}) =>
    submitToCodexComposer(HELD, { ...s.deps, ...over }, { readyWaitMs: 5_000, whileWorking: 'after', ...opts })
  /** Things that happen once the app's text is in the prompt: each at its time, as the app waits. */
  const then = (s: ReturnType<typeof codex>, ...events: Array<[number, () => void]>): Partial<ComposerSubmitDeps> => {
    const left = [...events]
    return { sleep: async (ms) => { await s.deps.sleep(ms); while (left.length && s.now >= left[0][0]) left.shift()![1]() } }
  }

  it('a note waits for the reply to end, past its door\'s own wait, then goes once: nothing is taken back', async () => {
    const s = codex({ unseen: true, turnEndsAt: 60_000 })
    let told = 0
    expect(await held(s, { onWaiting: () => { told++ } })).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD, ENTER])
    expect(s.sent).toEqual([{ text: HELD, inTurn: false }])
    expect(s.now).toBeGreaterThanOrEqual(60_000)
    expect(told).toBe(1)
  })

  it('a retry waits to its own limit, and only then is taken back', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    expect(await held(s, { whileWorking: undefined, readyWaitMs: 20_000 })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY])
    expect(s.composer).toBe('')
    expect(s.now).toBeGreaterThanOrEqual(20_000)
    expect(s.now).toBeLessThan(25_000)
  })

  it('one its caller no longer wants is taken back, and no Enter ever goes', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    expect(await held(s, { stillWanted: () => s.now < 10_000 })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY])
    expect(s.sent).toEqual([])
  })

  it('the user typing beside it gets today\'s answer, and nothing of theirs is taken back', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    expect(await held(s, {}, then(s, [1_000, () => s.userPressesNow(' and more')]))).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([HELD])
    expect(s.composer).toBe(`${HELD} and more`)
  })

  // The user may send or delete the text while it is held: an empty prompt says neither.
  const history = { wrap: 20 }

  it('emptied by the user\'s Enter, the message on the screen: delivered, and no key of the app\'s after it', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(ENTER)]))).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD])
    expect(s.sent).toEqual([{ text: HELD, inTurn: true }])
    expect(s.now).toBeLessThan(4_000)
  })

  it('emptied by the user\'s deletion: not delivered within the clear wait, and no key into the empty prompt', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(TAKE_BACK_KEY)]))).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual([HELD])
    expect(s.now).toBeLessThan(2_000 + SUBMIT_CLEAR_VERIFY_MS + 1_000)
  })

  it('the same text sent before and still on the screen is no sign of this one', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history: { ...history, earlier: [HELD] } })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(TAKE_BACK_KEY)]))).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual([HELD])
  })

  it('and sent by the user beside that earlier one: delivered', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history: { ...history, earlier: [HELD] } })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(ENTER)]))).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD])
  })

  it('and sent by the user once that earlier one has scrolled off: delivered', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history: { ...history, earlier: [HELD], earlierGoneAt: 1_000 } })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(ENTER)]))).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD])
  })

  it('and so where the composer drops a character of it: delivered, saying how many were left out', async () => {
    // The earlier message reads as this one does once the character is gone.
    const text = `${HELD}${String.fromCodePoint(0x1f389)}`
    const s = codex({ unseen: true, turnEndsAt: 600_000, pasteDropsAstral: true, history: { ...history, earlier: [HELD], earlierGoneAt: 1_000 } })
    const sentByUser = then(s, [2_000, () => s.userPressesNow(ENTER)])
    expect(await submitToCodexComposer(text, { ...s.deps, ...sentByUser }, { readyWaitMs: 5_000, whileWorking: 'after', paste: true })).toEqual({ delivered: true, leftOut: 1 })
    expect(s.writes).toEqual([paste(text)])
    expect(s.sent).toEqual([{ text: HELD, inTurn: true }])
  })

  it('sent by the user into the running turn, drawn in the list of messages waiting: delivered', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history: { ...history, pending: true } })
    expect(await held(s, {}, then(s, [2_000, () => s.userPressesNow(ENTER)]))).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD])
  })

  it('a longer message that only begins with the text is no sign of it', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history })
    const typedMore = then(s, [2_000, () => { s.userPressesNow(' and more besides'); s.userPressesNow(ENTER) }])
    expect(await held(s, {}, typedMore)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(s.writes).toEqual([HELD])
  })

  // A reply often asks to run something while the text is held.
  const asked = (s: ReturnType<typeof codex>) => then(s, [2_000, () => s.asksAt(s.now)], [4_000, () => s.userPressesNow('y')])

  it('a question that comes and goes gets no key from the app, and one Enter follows after the reply', async () => {
    const s = codex({ unseen: true, turnEndsAt: 10_000 })
    expect(await held(s, {}, asked(s))).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD, ENTER])
    expect(s.answered).toBe(true)
    expect(s.sent).toEqual([{ text: HELD, inTurn: false }])
  })

  it('a question still up at the limit: no key at all', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    expect(await held(s, { readyWaitMs: 30_000 }, then(s, [2_000, () => s.asksAt(s.now)]))).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes).toEqual([HELD])
    expect(s.now).toBeGreaterThanOrEqual(30_000)
  })

  it('a question before the turn was seen keeps today\'s answer', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, questionAt: 0 })
    expect(await held(s)).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(s.writes).toEqual([HELD])
    expect(s.now).toBeLessThan(2_000)
  })

  it('after a question the user answered, the app still takes its own held text back at the limit', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    expect(await held(s, { whileWorking: undefined, readyWaitMs: 20_000 }, asked(s))).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY])
    expect(s.composer).toBe('')
  })

  // A text the user sends is never held back by a turn: the held one makes way for it.
  const OTHER = 'and check the tests too'

  it('makes way for a text that goes into the turn, and goes after the reply', async () => {
    const s = codex({ unseen: true, turnEndsAt: 30_000 })
    let queued = true
    const behind: Partial<ComposerSubmitDeps> = {
      keysWanted: () => queued && s.now >= 3_000,
      // As the run's keys do it: the one behind goes, then this one has them again.
      whileWaiting: async (over) => {
        if (queued) { queued = false; expect(s.composer).toBe(''); expect(await take(s, OTHER)).toEqual({ delivered: true }) }
        await over()
      },
    }
    expect(await held(s, {}, behind)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: OTHER, inTurn: true }, { text: HELD, inTurn: false }])
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(OTHER)}`, SEND, HELD, ENTER])
  })

  it('stays where the user pressed a key since it was written (nothing of theirs could be cleared), and the keys still go to the one behind', async () => {
    const s = codex({ unseen: true, turnEndsAt: 10_000 })
    let given = 0
    const behind: Partial<ComposerSubmitDeps> = { ...then(s, [1_000, () => s.userPressesNow(`${String.fromCharCode(27)}[A`)]), keysWanted: () => given === 0 && s.now >= 3_000, whileWaiting: async (over) => { given++; expect(s.composer).toBe(HELD); await over() } }
    expect(await held(s, {}, behind)).toEqual({ delivered: true })
    expect(s.writes).toEqual([HELD, ENTER])
    expect(given).toBe(1)
  })

  // Now that a text can stand at the prompt for a whole reply, the user is far likelier to be typing there.
  it('a key of the user\'s whose echo is not drawn yet when the reply ends is not sent with the text', async () => {
    const s = codex({ unseen: true, turnEndsAt: 10_000 })
    const read = s.deps.readScreen
    let pressed = false
    const late: Partial<ComposerSubmitDeps> = { readScreen: () => {
      const lines = read()
      // The first read without the turn: the key is counted 50 ms later and drawn 200 ms later.
      if (!pressed && s.now >= 10_000) { pressed = true; s.userPressesDrawnLate(' x', s.now + 50, s.now + 200) }
      return lines
    } }
    expect(await held(s, {}, late)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([HELD])
    expect(s.sent).toEqual([])
    expect(s.composer).toBe(`${HELD} x`)
  })

  // Something else asks for the keys from `from` on, for a few seconds: each time they are given up is counted.
  const askedFor = (s: ReturnType<typeof codex>, from: number) => {
    const seen = { gaveWay: 0 }
    return { seen, deps: { keysWanted: () => s.now >= from && s.now < from + 4_000, whileWaiting: async () => { seen.gaveWay++ } } satisfies Partial<ComposerSubmitDeps> }
  }

  it('asked for the keys as the user has just emptied the prompt: it is told gone first, and gives nothing up', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000, history })
    const other = askedFor(s, 2_000)
    expect(await held(s, {}, { ...then(s, [2_000, () => s.userPressesNow(TAKE_BACK_KEY)]), ...other.deps })).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
    expect(other.seen.gaveWay).toBe(0)
    expect(s.writes).toEqual([HELD])
  })

  it('asked for the keys as the reply ends: its Enter goes first, and nothing is taken back', async () => {
    const s = codex({ unseen: true, turnEndsAt: 10_000 })
    const other = askedFor(s, 10_000)
    expect(await held(s, {}, other.deps)).toEqual({ delivered: true })
    expect(other.seen.gaveWay).toBe(0)
    expect(s.writes).toEqual([HELD, ENTER])
  })

  it('asked for the keys at the end of its own wait: it gives up there, and does not wait on for the other', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    const other = askedFor(s, 8_000)
    expect(await held(s, { readyBy: 8_000 }, other.deps)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(other.seen.gaveWay).toBe(0)
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY])
    expect(s.now).toBeLessThan(11_000)
  })

  // What is not held answers within the confirm step's own wait, and no Enter goes when the reply ends.
  it.each([
    ['a text that is never taken back, as the clipboard\'s sentence', HELD, { takeBack: false }, [HELD]],
    ['a command line', '/model gpt-5.5', { command: true }, ['/model gpt-5.5', TAKE_BACK_KEY]],
  ])('%s is not held for a turn', async (_what, text, opts, writes) => {
    const s = codex({ unseen: true, turnEndsAt: 10_000 })
    expect(await submitToCodexComposer(text, s.deps, { readyWaitMs: 20_000, ...opts })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(writes)
    expect(s.sent).toEqual([])
    expect(s.now).toBeLessThan(10_000)
  })

  it('a first-prompt text is not held for a turn: it must never run after another one', async () => {
    const s = codex({ unseen: true, turnEndsAt: 600_000 })
    let interrupted = 0
    expect(await held(s, { whileWorking: undefined, firstReady: { interrupted: () => { interrupted++ } } })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([HELD, TAKE_BACK_KEY])
    expect(interrupted).toBe(1)
    expect(s.now).toBeLessThan(12_000)
  })
})

// 2.1.3-beta.44: Ask's question that was pasted into a turn and taken back waits for the turn to end; until it is
// typed again it can still be taken back (the session input's Cancel, by way of Codex's ask member).
describe('an Ask question taken back in a turn, then its Cancel', () => {
  type Press = (cancel: () => boolean, s: ReturnType<typeof codex>) => void
  // The session input takes its ports once, for a run that is the same process all along.
  const run = {} as never
  beforeAll(async () => {
    const input = await import('../../../src/main/session-input')
    input.setSessionInputPorts({ write: () => {}, run: () => run, providerOf: () => 'codex', isAskSession: () => true } as never)
  })

  /** TEXT handed to Ask while a turn runs: its first paste is read too late and is taken back. `waits` runs once the
   *  composer is empty and only the turn holds the question (the turn ends 20 s later); `again` as it is pasted a
   *  second time. */
  async function handedOff(on: { waits?: Press; again?: Press } = {}) {
    const input = await import('../../../src/main/session-input')
    const s = codex({ stall: { after: 1, ms: 900 } })
    const cancel = (): boolean => input.cancelAskQuestion('sid', TEXT)
    const pasted = (): number => s.writes.filter((w) => w.includes(paste(TEXT))).length
    const sleep = s.deps.sleep
    const seen = { polls: 0, waited: false, again: false }
    s.deps.sleep = async (ms) => {
      await sleep(ms)
      if (!seen.waited && s.writes.includes(TAKE_BACK_KEY) && s.composer === '' && ++seen.polls > 5) {
        seen.waited = true
        on.waits?.(cancel, s)
        s.endTurnAt(s.now + 20_000)
      }
      if (!seen.again && pasted() === 2) { seen.again = true; on.again?.(cancel, s) }
    }
    ask.screen = codexDoorMembers({ has: () => true, submit: (_sid: string, text: string, opts: object) => submitToCodexComposer(text, s.deps, opts as never) } as never)
    const notices: Array<{ kind: string }> = []
    const win = { isDestroyed: () => false, webContents: { send: (_channel: string, n: { kind: string }) => { notices.push(n) } } } as never
    const result = await input.handOffAskQuestion(win, 'sid', TEXT)
    return { s, result, seen, notSent: notices.filter((n) => n.kind === 'not-delivered') }
  }

  it('while it waits for the turn: accepted, and nothing is typed or sent after it', async () => {
    let accepted: boolean | undefined
    let writes = 0
    const { s, result, notSent } = await handedOff({ waits: (cancel, sim) => { writes = sim.writes.length; accepted = cancel() } })
    expect(accepted).toBe(true)
    expect(s.writes.slice(writes)).toEqual([])
    expect(s.sent).toEqual([])
    expect(result).toEqual({ delivered: false, reason: 'session-gone' })
    expect(notSent).toEqual([])
  })

  it('with no Cancel it is sent once', async () => {
    const { s, result } = await handedOff()
    expect(result).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('once it is typed again: refused, as it has gone', async () => {
    let accepted: boolean | undefined
    const { s, result } = await handedOff({ again: (cancel) => { accepted = cancel() } })
    expect(accepted).toBe(false)
    expect(result).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  // The other take-back: a question held at the prompt under a turn is taken out because something else wants the keys.
  // Only a question whose first word has the shape of a command's name is held so (every other, a folder path too,
  // goes into the turn by the turn rule).
  it('taken out because something else wants the keys: accepted while it waits, and nothing of it is sent', async () => {
    const input = await import('../../../src/main/session-input')
    const SLASH = '/tmp is full, say why'
    const s = codex({ unseen: true, turnEndsAt: 30_000 })
    let accepted: boolean | undefined
    let writes = 0
    s.deps.keysWanted = () => accepted === undefined && s.now >= 3_000
    s.deps.whileWaiting = async (over) => {
      if (accepted === undefined) {
        expect(s.composer).toBe('')
        writes = s.writes.length
        accepted = input.cancelAskQuestion('sid', SLASH)
      }
      await over()
    }
    ask.screen = codexDoorMembers({ has: () => true, submit: (_sid: string, text: string, opts: object) => submitToCodexComposer(text, s.deps, opts as never) } as never)
    const win = { isDestroyed: () => false, webContents: { send: () => {} } } as never
    const result = await input.handOffAskQuestion(win, 'sid', SLASH)
    expect(writes, 'it was written and taken back out').toBe(2)
    expect(accepted).toBe(true)
    expect(s.writes.slice(writes)).toEqual([])
    expect(s.sent).toEqual([])
    expect(result).toEqual({ delivered: false, reason: 'session-gone' })
  })
})

// SLSH44 (2.1.3-beta.44): the app's "/" that Codex has not drawn yet. Seen in
// the built app on a busy machine: the box read empty, the app took that for a
// "/" taken back and typed a second one, and the first was drawn late. The
// second then picked the first entry of the command list, so "/model" stood in
// front of the text, unsent, and every later press was refused.
describe('SLSH44: a "/" that Codex draws late is not gone because the box reads empty', () => {
  const PATH = '/demo/notes is a folder, carry on'
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  /** A prompt button's Send, as the command bar asks it. `told`: how often the tab was told that it waits. */
  const press = (s: ReturnType<typeof codex>, text: string, told = { waits: 0 }) =>
    codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, s.deps, o) })
      .prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0, onWaiting: () => { told.waits++ } }, {} as never)
  const slow = (o: Options) => codex({ turnEndsAt: 0, slashPicks: '/model', ...o })
  const logged = (s: ReturnType<typeof codex>): string[] => {
    const lines: string[] = []
    s.deps.log = (msg) => { lines.push(msg) }
    return lines
  }
  const short = (body: string) => ['/', TAKE_BACK_JOIN_KEY, '/', `${TAKE_BACK_JOIN_KEY}${paste(body)}`, SEND]

  // The wait for the "/" ends 5 s after its write: drawn just after the take-back looked, or only once the second try has
  // begun, or (the built app's case) once that try has written its own "/", which Codex takes later again.
  describe.each([['just after the take-back looked', [5_050]], ['once the second try has begun', [5_500]], ['as the second try\'s "/" is on its way', [5_500, 600]]] as const)('drawn %s', (_when, takes) => {
    it.each([
      ['a text that starts with a path', PATH, ` ${PATH}`, short(` ${PATH}`)],
      ['plain words', TEXT, TEXT, short(TEXT)],
      ['a long text', LONG, LONG, ['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND]],
    ] as const)('%s: a Backspace goes behind it, the text goes once, and nothing stays at the prompt', async (_what, text, body, writes) => {
      const s = slow({ slashTakes: [...takes] })
      const told = { waits: 0 }
      const lines = logged(s)
      expect(await press(s, text, told)).toEqual({ outcome: 'sent' })
      expect(s.writes).toEqual(writes)
      await s.deps.sleep(60_000)
      expect(s.composer).toBe('')
      expect(s.sent).toEqual([{ text: body, inTurn: false }])
      expect(told.waits, 'the tab said it waits').toBe(1)
      expect(lines).toContain('the "/" was not shown in time; taken back')
    })
  })

  it('drawn late in a running turn: the text goes once the turn has ended, once', async () => {
    const s = slow({ turnEndsAt: 20_000, slashTakes: [5_500] })
    expect(await press(s, PATH)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(short(` ${PATH}`))
    await s.deps.sleep(60_000)
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([{ text: ` ${PATH}`, inTurn: false }])
  })

  it('never drawn while the app waits: two tries, each "/" with its Backspace behind it, no text, and the tab is told', async () => {
    const s = slow({ slashTakes: [60_000] })
    const told = { waits: 0 }
    expect(await press(s, PATH, told)).toEqual({ outcome: 'not-sent', reason: 'busy-timeout', why: 'no-prompt' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY])
    expect(told.waits).toBe(1)
    await s.deps.sleep(120_000)
    expect(s.composer, 'nothing is left once Codex takes its keys').toBe('')
    expect(s.sent).toEqual([])
  })

  it('its caller no longer wants it while the "/" is not drawn: the Backspace goes behind it all the same', async () => {
    const s = slow({ slashTakes: [60_000] })
    const result = await submitToCodexComposer(PATH, s.deps, { readyWaitMs: 10_000, whileWorking: 'take', stillWanted: () => s.writes.length === 0 })
    expect(result).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    await s.deps.sleep(120_000)
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  })

  it('a key of the user\'s since a "/" not drawn: no Backspace, nothing more typed, and the log says it was not taken back', async () => {
    const s = slow({ slashTakes: [8_000] })
    const lines = logged(s)
    const write = s.deps.write
    let pressed = false
    s.deps.write = (d) => {
      write(d)
      if (pressed || d !== '/') return
      pressed = true
      s.userPressesDrawnLate('a', s.now + 700, s.now + 8_700)
    }
    expect(await press(s, PATH)).toEqual({ outcome: 'not-sent', reason: 'not-drawn' })
    expect(s.writes).toEqual(['/'])
    expect(lines).toContain('the "/" was not shown in time; not seen taken back')
    expect(lines).not.toContain('the "/" was not shown in time; taken back')
    await s.deps.sleep(10_000)
    expect(s.composer).toBe('/a')
    expect(s.sent).toEqual([])
  })
  it('a Backspace sent and the composer not read clear after it: not said taken back, and nothing typed again', async () => {
    const s = slow({ slashTakes: [5_050], backspaceTakes: 5_000 })
    const lines = logged(s)
    expect(await press(s, PATH)).toEqual({ outcome: 'not-sent', reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    expect(lines).toContain('the "/" was not shown in time; not seen taken back')
    expect(lines).not.toContain('the "/" was not shown in time; taken back')
    await s.deps.sleep(20_000)
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  })

  // The last read of the wait for the "/" showed no question; one is up by the take-back's own read. On screen it is read
  // as a question; known only from Codex's own report (`asking`), it is a composer with no footer under it.
  it.each(['on the screen', 'only through its report that it is asking'] as const)('a question that came up after the last read of the wait, %s: no Backspace', async (how) => {
    const s = slow({ slashTakes: [60_000] })
    const write = s.deps.write
    const read = s.deps.readScreen
    let until = Number.POSITIVE_INFINITY
    let asked = false
    s.deps.write = (d) => { if (d === '/' && until === Number.POSITIVE_INFINITY) until = s.now + SUBMIT_EXACT_CONFIRM_MS; write(d) }
    if (how === 'on the screen') s.deps.readScreen = () => { const lines = read(); if (!asked && s.now >= until) { asked = true; s.asksAt(s.now) } return lines }
    else {
      // A blank row stands above the composer, as on a real screen: without it a box with no footer is not read at all.
      s.deps.readScreen = () => { const lines = read(); const footerless = asked; if (s.now >= until) asked = true; return footerless && lines ? lines.filter((l) => !l.text.includes('/tmp/work')).flatMap((l) => l.text.startsWith(P) ? [plain(''), l] : [l]) : lines }
      s.deps.asking = () => asked
    }
    expect(await press(s, PATH)).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
    expect(s.writes).toEqual(['/'])
    expect(s.sent).toEqual([])
  })

  // One rule for a key of the user's, whether or not a Backspace already stands behind the / (the long text's own).
  it('a key of the user\'s once a Backspace stands behind the "/": the composer reads empty, and nothing is typed again', async () => {
    const s = codex({ turnEndsAt: 20_000, stall: { after: 1, ms: 1_000 } })
    const write = s.deps.write
    // Main counts the key just after the Backspace went; Codex draws it long after the turn has ended.
    s.deps.write = (d) => { write(d); if (d === TAKE_BACK_JOIN_KEY && s.writes.length === 2) s.userPressesDrawnLate('a', s.now + 50, s.now + 25_000) }
    expect(await press(s, LONG)).toEqual({ outcome: 'not-sent', reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY])
    expect(s.sent).toEqual([])
  })
})

// SLSH44 (R3): where a press ends unsent, none of its text stays at the prompt, as far as Codex takes its keys at all. A
// box that does not show the text yet is no proof it has not gone, so the take-back goes behind it; a box still drawing it
// is a prompt at work; and a text of several lines takes a counted number of the same key.
describe('SLSH44: a press that ends unsent leaves none of its text at the prompt', () => {
  const LINES = 'first line\nsecond line\n\nfourth line'
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  const CLEAR_LINES = TAKE_BACK_KEY.repeat(7)
  const withSlash = (text: string): string => `${TAKE_BACK_JOIN_KEY}${paste(text)}`
  const press = (s: ReturnType<typeof codex>, text: string) =>
    codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, s.deps, o) })
      .prompt('t', text, { readyWaitMs: 10_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)
  const UNSENT = { outcome: 'not-sent', reason: 'not-drawn', typed: true }
  const nothingStays = async (s: ReturnType<typeof codex>): Promise<void> => {
    await s.deps.sleep(60_000)
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  }

  it.each([['at a prompt at rest', 0], ['in a running turn', undefined]] as const)('the text not drawn in time, the box still reading the "/" (%s): the take-back goes behind it', async (_where, turnEndsAt) => {
    const s = codex({ turnEndsAt, pasteTakes: 8_000 })
    expect(await press(s, TEXT)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(TEXT), TAKE_BACK_KEY])
    await nothingStays(s)
  })

  it('a long text not drawn in time, the box reading empty once the "/" has gone: the take-back goes behind it', async () => {
    const s = codex({ turnEndsAt: 0, longDrawMs: 20_000 })
    expect(await press(s, LONG)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, paste(LONG), TAKE_BACK_KEY])
    await nothingStays(s)
  })

  it('a key of the user\'s since the text was written: no take-back key', async () => {
    const s = codex({ turnEndsAt: 0, pasteTakes: 8_000 })
    const write = s.deps.write
    s.deps.write = (d) => { write(d); if (d.includes(PASTE_START)) s.userPressesDrawnLate('a', s.now + 50, s.now + 30_000) }
    expect(await press(s, TEXT)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(TEXT)])
  })

  it('several lines not drawn in time, from a prompt button: two keys for each line less one clear them all', async () => {
    const s = codex({ turnEndsAt: 0, pasteTakes: 8_000 })
    expect(await press(s, LINES)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(LINES), CLEAR_LINES])
    await nothingStays(s)
  })

  it('several lines not drawn in time, typed the plain way: the same keys behind them', async () => {
    const s = codex({ turnEndsAt: 0, pasteTakes: 8_000 })
    expect(await submitToCodexComposer(LINES, s.deps, { readyWaitMs: 10_000, paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual([paste(LINES), CLEAR_LINES])
    await nothingStays(s)
  })

  it('the clear is waited for from the first read after the take-back key, not from the key', async () => {
    const s = codex({ turnEndsAt: 0, drawnShort: 10, takeBackTakes: 3_000, slowReads: { after: TAKE_BACK_KEY, count: 2, ms: 2_500 } })
    expect(await press(s, TEXT)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT), TAKE_BACK_KEY, '/', withSlash(TEXT), SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })

  it('a box still drawing the button\'s own text is a prompt at work: waited for while it draws, and the text goes at the first try', async () => {
    const s = codex({ turnEndsAt: 0, pasteInPieces: { pieces: 8, every: 1_000 } })
    expect(await press(s, TEXT)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT), SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })
  it('the Backspace behind the "/" is waited for from the first read after it as well, and the text then goes', async () => {
    const s = codex({ turnEndsAt: 0, slashTakes: [5_050], backspaceTakes: 3_000, slowReads: { after: TAKE_BACK_JOIN_KEY, count: 2, ms: 2_500 } })
    expect(await press(s, TEXT)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', withSlash(TEXT), SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
  })
})

// SLSH44 (R2): on a busy computer Codex takes its keys in a few a second, or one. The app waits as long as its text is
// still coming: each read that finds more of it in the box gives it 15 s more (a typed space shows nothing, so at 2 s and
// more a key a pause of over 5 s is an ordinary one), up to a longest wait for the text, five minutes whatever its length: only a stop for a box that never comes to rest. At a prompt at rest the
// "/" has that clock too; before the Enter, and in a running turn, the turn's hold stands as it was.
describe('SLSH44: the app waits as long as its text is still coming', () => {
  it('the longest wait for a text is five minutes', () => {
    expect(CODEX_TEXT_LONGEST_MS).toBe(300_000)
  })

  const words = (n: number): string => `${'carry on please and keep the change small '.repeat(12).slice(0, n - 1)}z`
  const TEXT86 = words(86)
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  const withSlash = (text: string): string => `${TAKE_BACK_JOIN_KEY}${paste(text)}`
  const UNSENT = { outcome: 'not-sent', reason: 'not-drawn', typed: true }
  const press = (s: ReturnType<typeof codex>, text: string) =>
    codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, s.deps, o) })
      .prompt('t', text, { readyWaitMs: 5_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)
  const plainWay = (s: ReturnType<typeof codex>, text: string, opts: Record<string, unknown> = {}) =>
    submitToCodexComposer(text, s.deps, { readyWaitMs: 5_000, ...opts })
  const atRest = (o: Options = {}) => codex({ turnEndsAt: 0, ...o })
  /** Codex has taken in everything it was given. */
  const drained = async (s: ReturnType<typeof codex>): Promise<string> => { await s.deps.sleep(600_000); return s.composer }

  describe.each([['Windows', true], ['the other systems', false]] as const)('%s', (_where, textReadsAsKeys) => {
    const slow = (o: Options) => { const s = atRest(o); s.deps.textReadsAsKeys = textReadsAsKeys; return s }

    it.each([['8 a second, 86 characters', 8, 86], ['2 a second, 86 characters', 2, 86], ['8 a second, 300 characters', 8, 300], ['1 a second, 86 characters', 1, 86], ['2 a second, 300 characters', 2, 300], ['1 every 2 seconds, 86 characters', 0.5, 86], ['1 every 4 seconds, 40 characters', 0.25, 40]] as const)('%s: sent once, whole', async (_what, keysPerSecond, n) => {
      const s = slow({ keysPerSecond })
      expect(await press(s, words(n))).toEqual({ outcome: 'sent' })
      expect(s.writes).toEqual(['/', withSlash(words(n)), SEND])
      expect(await drained(s)).toBe('')
      expect(s.sent).toEqual([{ text: words(n), inTurn: false }])
    })

    it('one key every 2 seconds, 200 characters: ends at the longest wait, not sent, and the box is empty once Codex has taken everything in', async () => {
      const s = slow({ keysPerSecond: 0.5 })
      expect(await press(s, words(200))).toEqual(UNSENT)
      expect(s.writes).toEqual(['/', withSlash(words(200)), TAKE_BACK_KEY])
      expect(s.now).toBeGreaterThan(300_000)
      expect(s.now).toBeLessThan(320_000)
      expect(await drained(s)).toBe('')
      expect(s.sent).toEqual([])
    })
  })

  it('the longest wait is never more than five minutes', async () => {
    const text = `carry on ${'abcdefghij '.repeat(55).trimEnd()}`
    const s = atRest({ keysPerSecond: 1.5 })
    expect(await press(s, text)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(text), TAKE_BACK_KEY])
    expect(s.now).toBeGreaterThan(300_000)
    expect(s.now).toBeLessThan(320_000)
    expect(await drained(s)).toBe('')
    expect(s.sent).toEqual([])
  })

  // All but the last few of 301 characters are in when the longest wait ends: the take-back is read clear.
  it('no second try once the longest wait of the text is over: taken back, and answered as not sent', async () => {
    const s = atRest({ keysPerSecond: 1 })
    expect(await press(s, words(301))).toEqual({ outcome: 'not-sent', reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', withSlash(words(301)), TAKE_BACK_KEY])
    expect(await drained(s)).toBe('')
    expect(s.sent).toEqual([])
  })

  it.each([4_000, 7_000, 13_000])('a stall of %i ms in the middle: sent', async (ms) => {
    const s = atRest({ keysPerSecond: 8, keyPause: { after: 45, ms } })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: false }])
  })

  it('a stall of 17 s in the middle: not sent, and nothing is left once Codex has taken everything in', async () => {
    const s = atRest({ keysPerSecond: 8, keyPause: { after: 45, ms: 17_000 } })
    expect(await press(s, TEXT86)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(TEXT86), TAKE_BACK_KEY])
    expect(await drained(s)).toBe('')
    expect(s.sent).toEqual([])
  })

  it('a stall of 17 s near the end: the take-back is waited for while Codex draws, and the second try sends the text, once', async () => {
    const s = atRest({ keysPerSecond: 8, keyPause: { after: 80, ms: 17_000 } })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT86), TAKE_BACK_KEY, '/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: false }])
  })

  it('8 a second into a running turn: sent into the turn', async () => {
    // The turn ends long after the text is in: a text that waited for its end would be typed outside it.
    const s = codex({ turnEndsAt: 100_000, keysPerSecond: 8 })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: true }])
  })

  it('a text taken back in a long turn, as nothing of it moved for 15 s, is typed again into that turn', async () => {
    const s = codex({ turnEndsAt: 400_000, keysPerSecond: 8, keyPause: { after: 80, ms: 17_000 } })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: true }])
  })

  // The first text is not drawn when its wait ends: its take-back goes behind it, and the next press comes after both.
  it.each([0.5, 0.25])('two presses in a row, %f keys a second and a pause of 4 s: nothing of the app is left at the prompt', async (keysPerSecond) => {
    const s = atRest({ keysPerSecond, keyPause: { after: 1, ms: 4_000 } })
    await press(s, 'carry on please')
    await press(s, 'then run the tests')
    expect(await drained(s)).toBe('')
    expect(s.sent.every((m) => m.text === 'carry on please' || m.text === 'then run the tests')).toBe(true)
  })

  it('a text not drawn in time keeps the keys until it has come and gone, and the ones behind it are not timed out by that', async () => {
    const s = atRest({ keysPerSecond: 0.5, keyPause: { after: 1, ms: 4_000 } })
    let late = 0
    s.deps.late = () => { late = s.now }
    expect(await press(s, 'carry on please')).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash('carry on please'), TAKE_BACK_KEY])
    expect(s.composer).toBe('')
    const at = s.now
    expect(await drained(s)).toBe('')
    expect(at).toBeGreaterThan(30_000)
    expect(at - late).toBeLessThan(1_000)
  })

  it('a text never drawn at all: the keys are held 15 s more, not longer', async () => {
    const s = atRest({ keysPerSecond: 8, keyPause: { after: 1, ms: 200_000 } })
    expect(await press(s, 'carry on please')).toEqual(UNSENT)
    expect(s.now).toBeGreaterThan(19_000)
    expect(s.now).toBeLessThan(24_000)
    expect(await drained(s)).toBe('')
  })

  it('that wait has its 15 s also where the text had used up its five minutes', async () => {
    const s = atRest({ keysPerSecond: 0.25 })
    const read = s.deps.readScreen
    const empty = read()
    // The box reads empty for a moment, just as the five minutes end.
    s.deps.readScreen = () => { const lines = read(); return s.now >= 303_000 && s.now < 312_000 ? empty : lines }
    expect(await press(s, TEXT86)).toMatchObject({ outcome: 'not-sent', typed: true })
    expect(s.writes.at(-1)).toBe(TAKE_BACK_KEY)
    expect(s.now).toBeGreaterThan(315_000)
  })

  it('a key of the user\'s, or a question, ends that wait at once', async () => {
    const keyed = atRest({ keysPerSecond: 8, keyPause: { after: 1, ms: 200_000 } })
    keyed.userPressesQueued('x', 9_000)
    expect(await press(keyed, 'carry on please')).toEqual(UNSENT)
    expect(keyed.now).toBeLessThan(9_500)
    const asked = atRest({ keysPerSecond: 8, keyPause: { after: 1, ms: 200_000 } })
    asked.asksAt(9_000)
    expect(await press(asked, 'carry on please')).toMatchObject({ outcome: 'not-sent', reason: 'prompt-on-screen', typed: true })
    expect(asked.now).toBeLessThan(9_500)
    expect(asked.writes).toEqual(['/', withSlash('carry on please'), TAKE_BACK_KEY])
    expect(asked.answered).toBe(false)
  })

  // No key of theirs is counted, but the prompt holds text the app did not type: the look ends there too.
  it('other text at the prompt, with no key of the user\'s counted, ends that wait at once', async () => {
    const s = atRest({ keysPerSecond: 8, keyPause: { after: 1, ms: 200_000 } })
    const read = s.deps.readScreen
    s.deps.readScreen = () => {
      const lines = read()
      if (s.now < 9_000 || !lines) return lines
      const at = lines.map((l) => l.text.startsWith(P)).lastIndexOf(true)
      return [...lines.slice(0, at), plain(`${P} words of someone else`), ...lines.slice(at + 1)]
    }
    expect(await press(s, 'carry on please')).toEqual(UNSENT)
    expect(s.now).toBeLessThan(9_500)
    expect(s.writes).toEqual(['/', withSlash('carry on please'), TAKE_BACK_KEY])
  })

  // The box reads whole, with a row of Codex's command list under it: a text is not confirmed over one.
  it('a text that comes slowly, stands there whole and is not confirmed is given up after the shorter wait', async () => {
    const s = atRest({ keysPerSecond: 4 })
    const read = s.deps.readScreen
    let wholeAt = 0
    s.deps.readScreen = () => {
      const lines = read()
      if (s.composer !== TEXT86 || !lines) return lines
      wholeAt ||= s.now
      const at = lines.map((l) => l.text.startsWith(P)).lastIndexOf(true)
      return [...lines.slice(0, at + 1), plain('  /model      choose what model and reasoning effort to use'), ...lines.slice(at + 2)]
    }
    let backAt = 0
    const write = s.deps.write
    s.deps.write = (d) => { if (d === TAKE_BACK_KEY) backAt ||= s.now; write(d) }
    await press(s, TEXT86)
    expect(wholeAt).toBeGreaterThan(20_000)
    expect(backAt - wholeAt).toBeGreaterThan(4_500)
    expect(backAt - wholeAt).toBeLessThan(6_500)
  })

  // One read that takes longer than a turn's hold, at a prompt at rest: the one after the first write of exactly `after`.
  const oneSlowRead = (after: string): ReturnType<typeof codex> => {
    const slowReads = { after, count: 1, ms: 900 }
    const s = atRest({ slowReads })
    const write = s.deps.write
    s.deps.write = (d) => { write(d); if (d === after) slowReads.after = 'none' }
    return s
  }
  it('a read that took longer than the hold is too old to type on: the "/" is taken back and the text goes on the next try', async () => {
    const s = oneSlowRead('/')
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: false }])
  })

  it('the same for a long text, at the read that shows its "/" gone', async () => {
    const s = oneSlowRead(TAKE_BACK_JOIN_KEY)
    expect(await press(s, LONG)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND])
    expect(s.sent).toEqual([{ text: LONG, inTurn: false }])
  })

  it('a long text taken in parts, 5.5 s after its first placeholder: sent at the first try', async () => {
    const long = `carry on ${'abcdefghij '.repeat(200).trimEnd()}`
    const s = atRest({ pasteInPieces: { pieces: 2, every: 5_500 }, drawsLong: (c) => `[Pasted Content ${c.length} chars]` })
    s.deps.textReadsAsKeys = false
    expect(await press(s, long)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, paste(long), SEND])
  })

  it('the "/" drawn after 2.7 s at rest: sent', async () => {
    const s = atRest({ slashTakes: [2_700] })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT86), SEND])
  })

  // The app's own wait after a write runs 800 ms over, so what it reads next is older than a turn's hold allows.
  it('at rest a read that old still shows the "/" soon enough: the text goes at the first try', async () => {
    const s = atRest({ stall: { after: 0, ms: 800 } })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', withSlash(TEXT86), SEND])
  })

  it('the same for a long text\'s Backspace', async () => {
    const s = atRest({ stall: { after: 1, ms: 800 } })
    expect(await press(s, LONG)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND])
  })

  it('in a running turn the turn\'s hold stands: that "/" is taken back and typed again', async () => {
    const s = codex({ turnEndsAt: 20_000, stall: { after: 0, ms: 800 } })
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: true }])
  })

  it('a turn that starts after the "/" was written brings its hold back', async () => {
    const s = codex({ turnEndsAt: 20_000, stall: { after: 0, ms: 800 } })
    s.startTurnAt(Number.POSITIVE_INFINITY)
    const write = s.deps.write
    let first = true
    s.deps.write = (d) => { write(d); if (first) { first = false; s.startTurnAt(s.now + 1) } }
    expect(await press(s, TEXT86)).toEqual({ outcome: 'sent' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', withSlash(TEXT86), SEND])
    expect(s.sent).toEqual([{ text: TEXT86, inTurn: true }])
  })

  it.each(['on the screen', 'only through its report that it is asking'] as const)('a question that comes up as the text is still coming, %s: no further key', async (how) => {
    const s = atRest({ keysPerSecond: 8 })
    if (how === 'on the screen') s.asksAt(7_000)
    else {
      // A blank row stands above the composer, as on a real screen: without it a box with no footer is not read at all.
      const read = s.deps.readScreen
      s.deps.readScreen = () => { const lines = read(); return s.now >= 7_000 && lines ? lines.filter((l) => !l.text.includes('/tmp/work')).flatMap((l) => l.text.startsWith(P) ? [plain(''), l] : [l]) : lines }
      s.deps.asking = () => s.now >= 7_000
    }
    expect(await press(s, TEXT86)).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', typed: true })
    expect(s.writes).toEqual(['/', withSlash(TEXT86)])
    expect(s.answered).toBe(false)
  })

  // Codex has not taken the key yet, so no read shows it: the Enter would go behind it and send it with the text.
  it.each([2_000, 7_000])('a key of the user\'s at %i ms, still waiting its turn in Codex: the wait ends, no Enter and no take-back key', async (at) => {
    const s = atRest({ keysPerSecond: 8 })
    s.userPressesQueued('x', at)
    expect(await press(s, TEXT86)).toEqual(UNSENT)
    expect(s.writes).toEqual(['/', withSlash(TEXT86)])
    expect(s.now).toBeLessThan(8_000)
    expect(await drained(s)).toBe(`${TEXT86}x`)
    expect(s.sent).toEqual([])
  })

  describe('typed the plain way (a canvas note)', () => {
    it('8 a second, 86 characters: sent once, whole', async () => {
      const s = atRest({ keysPerSecond: 8 })
      expect(await plainWay(s, TEXT86)).toEqual({ delivered: true })
      expect(s.writes).toEqual([TEXT86, ENTER])
      expect(await drained(s)).toBe('')
      expect(s.sent).toEqual([{ text: TEXT86, inTurn: false }])
    })

    it('one key every 2 seconds, 200 characters: not sent at the longest wait, and nothing is left', async () => {
      const s = atRest({ keysPerSecond: 0.5 })
      expect(await plainWay(s, words(200))).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
      expect(s.writes).toEqual([words(200), TAKE_BACK_KEY])
      expect(s.now).toBeGreaterThan(300_000)
      expect(await drained(s)).toBe('')
      expect(s.sent).toEqual([])
    })

    it('a key of the user\'s still waiting its turn in Codex: no Enter', async () => {
      const s = atRest({ keysPerSecond: 8 })
      s.userPressesQueued('x', 7_000)
      expect(await plainWay(s, TEXT86)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
      expect(s.writes).toEqual([TEXT86])
      expect(await drained(s)).toBe(`${TEXT86}x`)
      expect(s.sent).toEqual([])
    })

    it('a command whose name takes longer than the confirm clock to be drawn: the rest follows it, and it is sent', async () => {
      const s = atRest({ keysPerSecond: 1 })
      expect(await plainWay(s, '/review do it/now', { command: true })).toEqual({ delivered: true })
      expect(s.writes).toEqual(['/review ', 'do it/now', ENTER])
    })
  })

  describe('after the Enter', () => {
    it('Codex takes the Enter 4 s late: sent, and no further key', async () => {
      const button = atRest({ enterTakes: 4_000 })
      expect(await press(button, TEXT86)).toEqual({ outcome: 'sent' })
      expect(button.writes).toEqual(['/', withSlash(TEXT86), SEND])
      const note = atRest({ enterTakes: 4_000 })
      expect(await plainWay(note, TEXT86)).toEqual({ delivered: true })
      expect(note.writes).toEqual([TEXT86, ENTER])
    })

    it('the Enter is taken as the take-back looks: sent, and no take-back key', async () => {
      const button = atRest({ enterTakes: 5_050 })
      expect(await press(button, TEXT86)).toEqual({ outcome: 'sent' })
      expect(button.writes).toEqual(['/', withSlash(TEXT86), SEND])
      const note = atRest({ enterTakes: 5_050 })
      expect(await plainWay(note, TEXT86)).toEqual({ delivered: true })
      expect(note.writes).toEqual([TEXT86, ENTER])
    })

    it('the Enter is taken later still: never answered as nothing typed, so no caller types it again, and it goes once', async () => {
      const note = atRest({ enterTakes: 6_000 })
      expect(await plainWay(note, TEXT86)).toEqual({ delivered: false, reason: 'not-drawn', typed: true })
      expect(note.writes).toEqual([TEXT86, ENTER, TAKE_BACK_KEY.repeat(3)])
      expect(await drained(note)).toBe('')
      expect(note.sent).toEqual([{ text: TEXT86, inTurn: false }])
      const button = atRest({ enterTakes: 6_000 })
      expect(await press(button, TEXT86)).toEqual(UNSENT)
      expect(await drained(button)).toBe('')
      expect(button.sent).toEqual([{ text: TEXT86, inTurn: false }])
    })
  })

  // Past 1,000 code points Codex shows a paste as its placeholder; taken in too slowly to be seen as one paste, it draws
  // the text itself.
  it('a long text Codex draws as itself, not as its placeholder: confirmed and sent', async () => {
    const button = atRest({ drawsLong: (c) => c })
    expect(await press(button, LONG)).toEqual({ outcome: 'sent' })
    expect(button.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND])
    const note = atRest({ drawsLong: (c) => c })
    expect(await plainWay(note, LONG)).toEqual({ delivered: true })
    expect(note.writes).toEqual([paste(LONG), ENTER])
  })
})

// CDXB45 (2.1.3-beta.45): a text taken back only because the reads came late stays a text for this turn. It is tried
// again inside the turn, with a pause that grows, until it goes, something true stops it or its longest wait is over.
describe('reads that come late in a running turn', () => {
  const PASTED = `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`
  const pastes = (writes: readonly string[]): number => writes.filter((w) => w.includes(PASTE_START)).length
  /** Late while the text of one of the first `times` tries stands written and not taken back. */
  const lateText = (times: number) => (writes: readonly string[]): boolean => !!writes.at(-1)?.includes(PASTE_START) && pastes(writes) <= times
  /** Late while the "/" of one of the first `times` tries stands written. */
  const lateSlash = (times: number) => (writes: readonly string[]): boolean => writes.at(-1) === '/' && writes.filter((w) => w === '/').length <= times
  /** The text's first take-back, and `act` as it is written. */
  const atTakeBack = (s: ReturnType<typeof codex>, act: () => void, nth = 1): void => {
    const write = s.deps.write
    let n = 0
    s.deps.write = (d) => { write(d); if (d === TAKE_BACK_KEY && ++n === nth) act() }
  }

  it.each([
    ['the "/"', lateSlash, ['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, '/', PASTED, SEND], 2],
    ['the text', lateText, ['/', PASTED, TAKE_BACK_KEY, '/', PASTED, TAKE_BACK_KEY, '/', PASTED, SEND], 3],
  ] as const)('%s read late twice, then quickly: it goes into the turn, once, and the tab is told once', async (_what, late, writes, atFirstTakeBack) => {
    // The turn's end is a backstop: the text goes long before it.
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: late(2) } })
    const told: number[] = []
    expect(await take(s, TEXT, { onWaiting: () => told.push(s.writes.length) })).toEqual({ delivered: true })
    expect(s.writes).toEqual(writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(told).toEqual([atFirstTakeBack])
  })

  it('a command line behaves as a prompt does', async () => {
    const line = '/model --reasoning=high'
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(2) } })
    let told = 0
    expect(await take(s, line, { command: true, onWaiting: () => { told++ } })).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: line, inTurn: true }])
    expect([pastes(s.writes), told]).toEqual([3, 1])
  })

  it.each([['the "/"', lateSlash], ['the text', lateText]] as const)('%s read late for the whole of its longest wait: said not sent, the composer empty, no Enter written', async (_what, late) => {
    const s = codex({ turnEndsAt: 900_000, lateReads: { ms: 900, when: late(Number.POSITIVE_INFINITY) } })
    /** How long each pause was, and whether it was asked for as a pause. */
    const pauses: Array<[number, unknown]> = []
    const whileWaiting = async (over: () => Promise<boolean>, pause?: boolean): Promise<void> => {
      const from = s.now
      while (!(await over())) await s.deps.sleep(250)
      pauses.push([s.now - from, pause])
    }
    expect(await take(s, TEXT, {}, { whileWaiting })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.composer).toBe('')
    expect(s.writes.filter((w) => w.includes(ENTER))).toEqual([])
    expect(s.sent).toEqual([])
    expect(s.now).toBeGreaterThan(CODEX_TEXT_LONGEST_MS - 20_000)
    expect(s.now).toBeLessThan(CODEX_TEXT_LONGEST_MS + 20_000)
    // The pause grows to 15 s and stays there; each gives the run's keys up.
    expect(pauses.slice(0, 5).map(([ms]) => Math.round(ms / 1_000))).toEqual([1, 2, 4, 8, 15])
    expect(Math.max(...pauses.map(([ms]) => ms))).toBeLessThanOrEqual(15_250)
    expect(pauses.every(([, pause]) => pause === true)).toBe(true)
  })

  it('the turn ends while it pauses: it goes once, at the prompt', async () => {
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(2) } })
    atTakeBack(s, () => s.endTurnAt(s.now + 500), 2)
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
    expect(pastes(s.writes)).toBe(3)
    expect(s.now).toBeLessThan(60_000)
  })

  it('a long text whose "/" is read gone too late, twice: neither try counts, and it goes into the turn once', async () => {
    const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
    const backspaces = (writes: readonly string[]): number => writes.filter((w) => w === TAKE_BACK_JOIN_KEY).length
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: (writes) => writes.at(-1) === TAKE_BACK_JOIN_KEY && backspaces(writes) <= 2 } })
    expect(await take(s, long, { paste: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(long), SEND])
    expect(s.sent).toEqual([{ text: long, inTurn: true }])
  })

  it('a long text whose "/" a late read still shows after its Backspace, twice: neither try counts, and it goes into the turn once', async () => {
    const long = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
    const backspaces = (writes: readonly string[]): number => writes.filter((w) => w === TAKE_BACK_JOIN_KEY).length
    // Codex takes the Backspace after 1.1 s, so the late read that ends the wait for it still shows the "/".
    const o = { turnEndsAt: 600_000, backspaceTakes: 1_100, lateReads: { ms: 900, when: (writes: readonly string[]) => writes.at(-1) === TAKE_BACK_JOIN_KEY && backspaces(writes) <= 2 } }
    const s = codex(o)
    // Quick again from the second pause on.
    s.deps.log = (msg) => { if (msg.includes('after a pause of 2000')) o.backspaceTakes = 50 }
    expect(await take(s, long, { paste: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(long), SEND])
    expect(s.sent).toEqual([{ text: long, inTurn: true }])
  })

  it('the turn ends early in a long pause: it goes at the prompt well before that pause would be over', async () => {
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(5) } })
    // The fifth take-back is followed by the longest pause; the turn ends a little way into it.
    let takenBackAt = 0
    atTakeBack(s, () => { takenBackAt = s.now; s.endTurnAt(s.now + 2_000) }, 5)
    const pauses: string[] = []
    s.deps.log = (msg) => { if (msg.includes('after a pause of')) pauses.push(msg) }
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
    expect(pauses).toHaveLength(5)
    expect(pauses.at(-1)).toContain('15000 ms')
    expect(s.now - takenBackAt).toBeLessThan(10_000)
  })

  it('a question comes up in the pause: nothing is typed until it is gone', async () => {
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(1) } })
    let asked = 0
    let answered = 0
    atTakeBack(s, () => { asked = s.now + 500; answered = asked + 3_000; s.asksAt(asked); s.userPresses('y', answered) })
    const at: number[] = []
    const write = s.deps.write
    s.deps.write = (d) => { at.push(s.now); write(d) }
    expect(await take(s)).toEqual({ delivered: true })
    expect(at.filter((when) => when >= asked && when < answered)).toEqual([])
    expect(s.writes).toEqual(['/', PASTED, TAKE_BACK_KEY, '/', PASTED, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })

  it('the user types in the pause: their text is left alone and nothing more is typed', async () => {
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(1) } })
    atTakeBack(s, () => s.userPresses('hm', s.now + 500))
    expect(await take(s)).toEqual({ delivered: false, reason: 'busy-timeout', why: 'text-at-prompt' })
    expect(s.composer).toBe('hm')
    expect(s.writes).toEqual(['/', PASTED, TAKE_BACK_KEY])
    expect(s.now).toBeLessThan(30_000)
  })

  it('the press is taken back in the pause: nothing more is typed', async () => {
    const s = codex({ turnEndsAt: 600_000, lateReads: { ms: 900, when: lateText(1) } })
    let withdrawnAt = Number.POSITIVE_INFINITY
    atTakeBack(s, () => { withdrawnAt = s.now + 500 })
    expect(await take(s, TEXT, { stillWanted: () => s.now < withdrawnAt })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(s.writes).toEqual(['/', PASTED, TAKE_BACK_KEY])
    expect(s.now).toBeLessThan(10_000)
  })

  it('at a prompt at rest too: read late twice, then quickly, it goes once', async () => {
    const s = codex({ turnEndsAt: 0, lateReads: { ms: 900, when: lateText(2) } })
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.sent).toEqual([{ text: TEXT, inTurn: false }])
    expect(pastes(s.writes)).toBe(3)
  })
})

// CDXB45 review round, finding 1: a try counts only where the app looked in time and Codex did not show what it should.
// Where no read gives a screen (a pane not drawn in time, a helper's read that fails), nothing was learned about Codex:
// what was typed is taken back once a screen is read, and the text is typed again inside the turn.
describe('reads that give no screen in a running turn', () => {
  const PASTED = `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  /** No read gives a screen for `ms` from a write `when` names (the first `times` of them), or, with `good`, from the
   *  read after the first `good` reads that follow it. */
  const noScreen = (s: ReturnType<typeof codex>, how: 'pane' | 'holder', when: (data: string) => boolean, ms: number, { good = 0, times = 1 } = {}): void => {
    let gaps = 0
    let armed = false
    let left = 0
    let until: number | null = null
    const write = s.deps.write
    s.deps.write = (d) => {
      if (gaps < times && when(d)) { gaps++; armed = true; left = good; until = good ? null : s.now + ms }
      write(d)
    }
    const none = (): boolean => {
      if (!armed) return false
      if (left > 0) { left--; return false }
      until ??= s.now + ms
      return s.now < until
    }
    if (how === 'pane') s.deps.settle = async () => !none()
    else { const read = s.deps.readScreen; s.deps.readScreen = () => (none() ? null : read()) }
  }
  const slash = (d: string): boolean => d === '/'
  const pasted = (d: string): boolean => d.includes(PASTE_START)
  const backspace = (d: string): boolean => d === TAKE_BACK_JOIN_KEY

  it.each([
    ['after the "/", a pane not drawn for 5.6 s', 'pane', slash, 5_600],
    ['after the "/", a pane not drawn for 20 s', 'pane', slash, 20_000],
    ['after the "/", a helper read that fails for 5.6 s', 'holder', slash, 5_600],
    ['after the "/", a helper read that fails for 20 s', 'holder', slash, 20_000],
  ] as const)('%s: it goes into the turn once, before its end', async (_what, how, when, ms) => {
    const s = codex({ turnEndsAt: 600_000 })
    noScreen(s, how, when, ms)
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', PASTED, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(s.now).toBeLessThan(ms + 30_000)
  })

  it.each([['pane', 8_000], ['holder', 20_000]] as const)('after the text, a screen not read (%s) for %i ms: taken back once it is read, and it goes into the turn once', async (how, ms) => {
    const s = codex({ turnEndsAt: 600_000 })
    noScreen(s, how, pasted, ms)
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', PASTED, TAKE_BACK_KEY, '/', PASTED, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(s.now).toBeLessThan(ms + 30_000)
  })

  it('after a long text\'s own Backspace, a helper read that fails for 20 s: the "/" is seen gone once a screen is read, and it goes', async () => {
    const s = codex({ turnEndsAt: 600_000 })
    noScreen(s, 'holder', backspace, 20_000)
    expect(await take(s, LONG, { paste: true })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND])
    expect(s.sent).toEqual([{ text: LONG, inTurn: true }])
  })

  // A wait for the prompt to read clear, behind each of the two keys of a take-back: a read with no screen neither starts
  // nor ends its clock. Read late, the "/" is taken back by a Backspace and the text by Ctrl+U.
  const BACKSPACE = { after: 0, key: TAKE_BACK_JOIN_KEY, writes: ['/', TAKE_BACK_JOIN_KEY, '/', PASTED, SEND] }
  const CTRL_U = { after: 1, key: TAKE_BACK_KEY, writes: ['/', PASTED, TAKE_BACK_KEY, '/', PASTED, SEND] }
  it.each([
    ['the Backspace behind the "/", one read that still shows it and then no screen for 3 s', BACKSPACE, 1, 3_000, 'pane'],
    ['the Ctrl+U behind the text, one read that still shows it and then no screen for 3 s', CTRL_U, 1, 3_000, 'holder'],
    ['the Backspace behind the "/", no screen at all for 6 s', BACKSPACE, 0, 6_000, 'holder'],
    ['the Ctrl+U behind the text, no screen at all for 6 s', CTRL_U, 0, 6_000, 'pane'],
  ] as const)('after %s: it goes into the turn once, before its end', async (_what, k, good, ms, how) => {
    // Codex takes the key late, so the first read that gives a screen after it still shows what it takes back: 300 ms
    // late where one read comes before the gap, and only after the gap where none does.
    const takes = good ? 300 : ms + 400
    const s = codex({ turnEndsAt: 600_000, stall: { after: k.after, ms: 900 }, backspaceTakes: takes, takeBackTakes: takes })
    noScreen(s, how, (d) => d === k.key, ms, { good })
    let told = 0
    expect(await take(s, TEXT, { onWaiting: () => { told++ } })).toEqual({ delivered: true })
    expect(s.writes).toEqual(k.writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    expect(told).toBe(1)
    expect(s.now).toBeLessThan(ms + 30_000)
  })

  // The other end of those two waits: with no screen ever again, the longest wait ends each.
  it.each([['Backspace', BACKSPACE], ['Ctrl+U', CTRL_U]] as const)('no screen ever again after the %s: not sent once the longest wait is over', async (_what, k) => {
    const s = codex({ turnEndsAt: 900_000, stall: { after: k.after, ms: 900 } })
    noScreen(s, 'pane', (d) => d === k.key, Number.POSITIVE_INFINITY)
    // A step limit: a wait with no end fails here, and does not hang the run.
    let steps = 0
    const sleep = s.deps.sleep
    s.deps.sleep = async (ms) => {
      if (++steps > 20_000) throw new Error('a wait with no end')
      await sleep(ms)
    }
    expect(await take(s)).toMatchObject({ delivered: false, reason: 'not-drawn' })
    expect(s.now).toBeGreaterThan(CODEX_TEXT_LONGEST_MS - 20_000)
    expect(s.now).toBeLessThan(CODEX_TEXT_LONGEST_MS + 20_000)
    expect(s.sent).toEqual([])
  })

  // The look for a prompt box in front of a take-back: a screen with none says nothing, and nor does no screen after it.
  it('a screen with no prompt box and then none for 3 s, as the box is looked at for the take-back: looked at again once a screen is read', async () => {
    const s = codex({ turnEndsAt: 600_000, stall: { after: 1, ms: 900 } })
    let until: number | null = null
    let looked = false
    const read = s.deps.readScreen
    s.deps.readScreen = () => {
      if (until === null) return read()
      if (!looked) { looked = true; return [plain('  p11 reply')] }
      return s.now < until ? null : read()
    }
    s.deps.log = (msg) => { if (until === null && msg.includes('not shown in time; no Enter')) until = s.now + 3_000 }
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(CTRL_U.writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    // The gap took place: it starts from the words of that log line, at the take-back's own look.
    expect(until).not.toBeNull()
    expect(looked).toBe(true)
  })

  // The other order: the clock of that look starts at the first read that gives a screen, not at a read with none.
  it('no screen for 3 s and then one with no prompt box for 1 s, as the box is looked at for the take-back: it goes into the turn', async () => {
    const s = codex({ turnEndsAt: 600_000, stall: { after: 1, ms: 900 } })
    let until: number | null = null
    const read = s.deps.readScreen
    s.deps.readScreen = () => {
      if (until === null || s.now >= until + 1_000) return read()
      return s.now < until ? null : [plain('  p11 reply')]
    }
    s.deps.log = (msg) => { if (until === null && msg.includes('not shown in time; no Enter')) until = s.now + 3_000 }
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(CTRL_U.writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    // The gap took place: it starts from the words of that log line.
    expect(until).not.toBeNull()
  })

  // The second look, a poll after the first and just before the key that clears the box, waits out a read with no screen.
  it('one read with no screen at the second look before Ctrl+U: it is looked at again, and the text goes into the turn', async () => {
    const s = codex({ turnEndsAt: 600_000, stall: { after: 1, ms: 900 } })
    /** Reads since the text was given up as not shown; the second of them is the second look. */
    let looks = -1
    s.deps.log = (msg) => { if (msg.includes('not shown in time; no Enter')) looks = 0 }
    s.deps.settle = async () => looks < 0 || ++looks !== 2
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(CTRL_U.writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    // The second look took place: the count starts from the words of that log line.
    expect(looks).toBeGreaterThanOrEqual(2)
  })

  // A long text's own Backspace: its try counts only where the read that ends the wait for it shows the "/" still there.
  // A read before the Backspace, or one with no screen after it, says nothing of what Codex did with it.
  it.each([
    ['no screen for 1.5 s', 'pane', 0, undefined],
    ['a helper read that fails for 1.5 s', 'holder', 0, undefined],
    ['one read that still shows the "/" and then no screen for 1.5 s', 'pane', 1, 300],
  ] as const)('after each of a long text\'s first two Backspaces, %s: it goes into the turn once', async (_what, how, good, backspaceTakes) => {
    const s = codex({ turnEndsAt: 600_000, backspaceTakes })
    noScreen(s, how, backspace, 1_500, { good, times: 2 })
    let told = 0
    expect(await take(s, LONG, { paste: true, onWaiting: () => { told++ } })).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY, paste(LONG), SEND])
    expect(s.sent).toEqual([{ text: LONG, inTurn: true }])
    expect(told).toBe(1)
  })

  // The wait for the ready prompt that follows a pause is the door's own (5 s here): a read with no screen ends it no
  // more than it ends the others. The longest wait still does.
  it('no screen for 7 s in the wait that follows a pause: it goes into the turn once, before its end', async () => {
    const s = codex({ turnEndsAt: 600_000, stall: { after: 1, ms: 900 } })
    let until = 0
    s.deps.log = (msg) => { if (msg.includes('after a pause of')) until = s.now + 7_000 }
    s.deps.settle = async () => s.now >= until
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(CTRL_U.writes)
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
    // The gap took place: it starts from the words of that log line.
    expect(until).toBeGreaterThan(0)
  })

  it('no screen from a pause on: not sent once its longest wait is over, and no key meanwhile', async () => {
    const s = codex({ turnEndsAt: 900_000, stall: { after: 1, ms: 900 } })
    let none = false
    s.deps.log = (msg) => { if (msg.includes('after a pause of')) none = true }
    s.deps.settle = async () => !none
    expect(await take(s)).toMatchObject({ delivered: false, reason: 'busy-timeout' })
    expect(s.writes).toEqual(['/', PASTED, TAKE_BACK_KEY])
    expect(s.now).toBeGreaterThan(CODEX_TEXT_LONGEST_MS - 20_000)
    expect(s.now).toBeLessThan(CODEX_TEXT_LONGEST_MS + 20_000)
  })

  // The last reads of the wait give no screen, and the take-back's own read shows the "/" Codex drew meanwhile.
  it('a "/" the take-back reads standing was only read late: it goes into the turn, not after it', async () => {
    const s = codex({ turnEndsAt: 600_000, slashTakes: [2_000] })
    let wrote: number | null = null
    const write = s.deps.write
    s.deps.write = (d) => { if (wrote === null && d === '/') wrote = s.now; write(d) }
    s.deps.settle = async () => wrote === null || s.now < wrote + 1_000 || s.now > wrote + 5_000
    expect(await take(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', PASTED, SEND])
    expect(s.sent).toEqual([{ text: TEXT, inTurn: true }])
  })
})

// CDXB45 review round, finding 2: the other half of the one rule. Where the reads came in time and Codex did not show
// what it should, the try counts, as a "/" never read does: twice, then the text is said not sent.
describe('reads in time, and Codex does not show what it should', () => {
  const LONG = `carry on ${'abcdefghij '.repeat(110).trimEnd()}`
  const logged = (s: ReturnType<typeof codex>): string[] => {
    const lines: string[] = []
    s.deps.log = (msg) => { lines.push(msg) }
    return lines
  }
  const counted = /Codex did not show it though it was read in time/
  const late = /read late/

  it.each([['in a running turn', 600_000], ['at rest', 0]] as const)('%s, a text whose last character is never shown: typed twice, then not sent, long before its longest wait', async (_when, turnEndsAt) => {
    const s = codex({ turnEndsAt, losesLast: true })
    const lines = logged(s)
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.filter((w) => w.includes(PASTE_START))).toHaveLength(2)
    expect(s.writes.filter((w) => w.includes(ENTER))).toEqual([])
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
    expect(s.now).toBeLessThan(60_000)
    expect(lines.filter((l) => counted.test(l))).toHaveLength(2)
    expect(lines.filter((l) => late.test(l))).toEqual([])
  })

  it('a text whose view is too low as it is written: typed once in the turn, again once the turn has ended, then said not sent', async () => {
    const s = codex({ turnEndsAt: 30_000, losesLast: true })
    // The pane is low from the write of the text to its take-back: the text does not fit it, and is not shown whole.
    let rows = 36
    s.deps.size = () => ({ cols: 120, rows })
    const typedAt: number[] = []
    const write = s.deps.write
    s.deps.write = (d) => {
      if (d.includes(PASTE_START)) { typedAt.push(s.now); rows = 4 }
      if (d === TAKE_BACK_KEY) rows = 36
      write(d)
    }
    expect(await take(s)).toMatchObject({ delivered: false, reason: 'busy-timeout' })
    expect(typedAt).toHaveLength(2)
    expect(typedAt[0]).toBeLessThan(30_000)
    expect(typedAt[1]).toBeGreaterThanOrEqual(30_000)
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  })

  it('a text too tall for its view, taken back once its longest wait is over: said too tall then, with no wait for the turn to end', async () => {
    // The app's own wait after the text is written takes the whole of the longest wait.
    const s = codex({ turnEndsAt: 900_000, losesLast: true, stall: { after: 1, ms: CODEX_TEXT_LONGEST_MS } })
    let rows = 36
    s.deps.size = () => ({ cols: 120, rows })
    const write = s.deps.write
    s.deps.write = (d) => {
      if (d.includes(PASTE_START)) rows = 4
      if (d === TAKE_BACK_KEY) rows = 36
      write(d)
    }
    expect(await take(s)).toEqual({ delivered: false, reason: 'too-tall' })
    expect(s.writes).toEqual(['/', `${TAKE_BACK_JOIN_KEY}${paste(TEXT)}`, TAKE_BACK_KEY])
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
    expect(s.now).toBeLessThan(CODEX_TEXT_LONGEST_MS + 20_000)
  })

  it('a long text whose "/" stays after its Backspace, read in time: two tries, no paste, said not sent', async () => {
    const s = codex({ turnEndsAt: 600_000, backspaceTakes: 900 })
    const lines = logged(s)
    expect(await take(s, LONG, { paste: true })).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes.filter((w) => w === '/')).toHaveLength(2)
    expect(s.writes.filter((w) => w.includes(PASTE_START))).toEqual([])
    await s.deps.sleep(5_000)
    expect(s.composer).toBe('')
    expect(s.now).toBeLessThan(60_000)
    expect(lines.filter((l) => counted.test(l))).toHaveLength(2)
  })

  // The row under the "/" reads both as the command list's and as a panel's hint, so the app cannot take the "/" as typed.
  it('a "/" that stands in the box, read in time, and is never confirmed: two tries in the turn, then not sent', async () => {
    const s = codex({ turnEndsAt: 600_000 })
    const read = s.deps.readScreen
    s.deps.readScreen = () => {
      const lines = read()
      if (s.composer !== '/' || !lines) return lines
      return [...lines.filter((l) => !l.text.startsWith('  /') && !l.text.includes('/tmp/work')), plain(`  /exit  leave ${DOT} esc close`)]
    }
    const lines = logged(s)
    expect(await take(s)).toEqual({ delivered: false, reason: 'not-drawn' })
    expect(s.writes).toEqual(['/', TAKE_BACK_JOIN_KEY, '/', TAKE_BACK_JOIN_KEY])
    expect(s.composer).toBe('')
    expect(s.now).toBeLessThan(60_000)
    expect(lines.filter((l) => counted.test(l))).toHaveLength(2)
  })

  it('a read that comes late counts no try, and the log says which it was', async () => {
    const s = codex({ turnEndsAt: 600_000, stall: { after: 1, ms: 900 } })
    const lines = logged(s)
    expect(await take(s)).toEqual({ delivered: true })
    expect(lines.filter((l) => late.test(l))).toHaveLength(1)
    expect(lines.filter((l) => counted.test(l))).toEqual([])
  })
})
