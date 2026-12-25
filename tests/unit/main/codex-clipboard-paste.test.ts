// Codex's own clipboard image paste (ADR-032; plan 2.1.3-beta.21 phase 2,
// 2.1.3): src/main/providers/codex/session-screen.ts,
// pasteClipboardIntoCodexComposer, against a simulated Codex composer. The
// simulation takes Codex's paste key (ESC v, or Ctrl+V) as ONE write and,
// when its clipboard holds a picture, draws "[Image #N]" a moment later; any
// other write is typed text (a bracketed write included), and a lone ESC is
// Escape. Enter sends the composer; Ctrl+U clears it. Time is a fake clock.
//  - A press from outside the terminal (a sentence): the ready, empty
//    composer first, then the key alone, then the sentence after the
//    placeholder, then Enter once; the turn carries the picture.
//  - Busy through the wait: nothing written.
//  - No picture on Codex's clipboard read: the key only; no sentence, no
//    Enter, no Ctrl+U (nothing taken back).
//  - A press in the terminal (no sentence): the key at once, whatever the
//    composer holds; then a placeholder more than before; nothing more.
//  - Never Ctrl+C, never a path, never a bracketed paste.
//  - Review round 2 (R2-1): the sentence typed but not drawn within the
//    primitive's confirm bound: `sentence-not-sent`, no Ctrl+U, and the
//    picture still in the composer (ADR-032 decision 6: no take-back); a
//    prompt up after the sentence: `prompt-on-screen`, whose hint does not
//    ask for Enter. Both red on 713c585f (Ctrl+U cleared the picture; the
//    prompt answered `sentence-not-sent`).
//  - Review round 3 (R3-1): a prompt up after the key, before the
//    placeholder, with a sentence or without: `prompt-on-screen`, the key
//    only (the `no-placeholder` hint asks for Alt+V, and ESC v at an
//    approval form can act on it). Red on 55b75e70 (`no-placeholder`).
//  - 2.1.3-beta.23, a screen not recorded: once the
//    sentence draws, the picture is gone, the composer row shows the prompt
//    glyph alone and the whole sentence sits on a row under it, above the
//    footer. `sentence-not-sent`, no Enter, no turn. Red on beta 82c146fd
//    (`sent`, Enter, a turn without the picture): the screen past the
//    placeholder took an empty composer as it is once the sentence was
//    written (its `typed` case), and the primitive read the row under it as
//    the whole sentence.
// Red on 0c54a1c6: no such rule. Mutants this must catch: the key split over
// two writes; the key sent inside a bracketed paste; a take-back after no
// placeholder; the sentence handed to the primitive without `takeBack: false`;
// the `typed` case put back, in whichever argument position.
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { pasteClipboardIntoCodexComposer } = await import('../../../src/main/providers/codex/session-screen')
const { TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY, PASTE_START, PASTE_END, TURN_ENTER, waitHeldBy } = await import('../../../src/main/providers/codex/composer-submit')
type Deps = Parameters<typeof pasteClipboardIntoCodexComposer>[2]
type Line = { text: string; typed: string }

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const ENTER = '\r'
const CTRL_C = String.fromCharCode(3)
const ESC_V = '\u001bv'
const CTRL_V = '\u0016'
const SENTENCE = 'I just snapped a region of my screen, please view it.'
const PICTURE = 'picture-1'
const plain = (text: string): Line => ({ text, typed: text })

interface SimOptions {
  /** What Codex's clipboard read finds: a picture (the default) or nothing. */
  clipboard?: string | null
  drawMs?: number
  busyUntil?: number
  /** Text in the composer before the press (the user is writing). */
  typed?: string
  /** The user's text stands in the composer until then. */
  typedUntil?: number
  /** In a turn, the queue hint in the footer's place once the box holds text (0.153.4, 0.155.1). */
  queueHint?: boolean
  /** A trust prompt comes up this long after the key. */
  promptAfterKeyMs?: number
  /** #868: every read after the key shows a screen Codex has half drawn (its
   *  last sent message, no footer). */
  halfAfterKey?: boolean
  /** How long typed text (not the key) takes to draw; default drawMs. */
  textDrawMs?: number
  /** A trust prompt comes up this long after typed text (not the key). */
  promptAfterTextMs?: number
  /** Not recorded: once typed text draws, the picture is gone, the composer
   *  row shows the prompt glyph alone, and the text sits whole on a row
   *  under it, above the footer. */
  pictureGoneTextUnder?: boolean
  /** CODEX177 round 4: every Enter is a line break, however late (Codex 0.174.0
   *  and later's paste burst window, taken as keys): the text stays. */
  enterBreaksLine?: boolean
}

function sim(opts: SimOptions = {}) {
  let t = 0
  let alive = true
  let pending: { data: string; at: number } | null = null
  const images: string[] = []
  let text = opts.typed ?? ''
  let textUnder = false
  let promptFrom = Number.POSITIVE_INFINITY
  const writes: Array<{ at: number; data: string }> = []
  const turns: Array<{ text: string; images: string[] }> = []
  const clip = opts.clipboard === undefined ? PICTURE : opts.clipboard
  const draw = (): void => {
    if (!pending || t < pending.at) return
    const d = pending.data
    pending = null
    if (d === ESC_V || d === CTRL_V) {
      if (clip) { images.push(clip); text += `${text && !text.endsWith(' ') ? ' ' : ''}[Image #${images.length}] ` }
      return
    }
    if (d === '\u001b') return // Escape: nothing drawn
    if (d.startsWith(TAKE_BACK_JOIN_KEY)) text = text.slice(0, -1)
    text += d.split(TAKE_BACK_JOIN_KEY).join('').split(PASTE_START).join('').split(PASTE_END).join('')
    if (opts.pictureGoneTextUnder && d !== '/') { images.length = 0; text = text.replace(/\[Image #\d+\]\s*/g, ''); textUnder = true }
  }
  const readScreen = (): Line[] => {
    draw()
    const head = [plain('  Tip: New Build faster with Codex.')]
    if (opts.halfAfterKey && writes.length > 0) return [...head, plain(''), plain(`${P} carry on please`), plain('')]
    if (t >= promptFrom) return [...head, plain('  Do you trust the contents of this directory?'), plain(`${P} 1. Yes, continue`), plain('  Press enter to continue')]
    const busy = (opts.busyUntil ?? 0) > t
    const shown = (opts.typedUntil ?? 0) > t ? 'half a thought' : text.replace(/\s+$/, '')
    const footer = plain(opts.queueHint && busy && shown !== '' ? `  tab to queue message${' '.repeat(60)}97% context left` : `  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
    if (textUnder && shown !== '') return [...head, plain(`${P} `), plain(`  ${shown}`), footer]
    const row = shown === '' ? { text: `${P} Ask Codex to do anything`, typed: P } : plain(`${P} ${shown}`)
    return [...head, ...(busy ? [plain('\u2022 Working (2s \u2022 esc to interrupt)')] : []), row, footer]
  }
  const deps: Deps = {
    readScreen,
    size: () => ({ cols: 120, rows: 40 }),
    write: (data) => {
      writes.push({ at: t, data })
      draw()
      if (data === ENTER || data === TURN_ENTER) {
        if (pending || opts.enterBreaksLine) return
        turns.push({ text: text.replace(/\s+$/, ''), images: [...images] })
        images.length = 0
        text = ''
        return
      }
      if (data === TAKE_BACK_KEY) { pending = null; images.length = 0; text = ''; return }
      const isKey = data === ESC_V || data === CTRL_V
      if (isKey && opts.promptAfterKeyMs !== undefined) promptFrom = t + opts.promptAfterKeyMs
      if (!isKey && data !== '/' && opts.promptAfterTextMs !== undefined) promptFrom = t + opts.promptAfterTextMs
      pending = { data, at: t + (isKey || data === '/' ? (opts.drawMs ?? 200) : (opts.textDrawMs ?? opts.drawMs ?? 200)) }
    },
    live: () => alive,
    now: () => t,
    sleep: async (ms) => { t += Math.max(0, ms) },
    log: () => {},
  }
  return {
    deps, writes, turns, end: () => { alive = false }, get now() { return t },
    /** The pictures the simulated composer holds now. */
    get images() { return [...images] },
  }
}

const datas = (w: Array<{ data: string }>): string[] => w.map((x) => x.data)
/** What the turn rule writes for `text`: the "/", Backspace with the text as one paste, Delete with Enter. */
const intoTurn = (text: string): string[] => ['/', `${TAKE_BACK_JOIN_KEY}${PASTE_START}${text}${PASTE_END}`, TURN_ENTER]
const OPTS = { readyWaitMs: 5_000, placeholderWaitMs: 5_000 }

// #880: a running turn is no reason to hold the sentence back: the picture and the sentence go into it.
describe('a press from outside the terminal, and Snap, while a turn runs', () => {
  it.each([['the footer under the box', false], ['the queue hint in the footer\'s place', true]] as const)('%s: the key, the placeholder, then the sentence typed into the turn', async (_what, queueHint) => {
    const s = sim({ busyUntil: 600_000, queueHint })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sent' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`)])
    expect(s.turns).toEqual([{ text: `[Image #1]  ${SENTENCE}`, images: [PICTURE] }])
  })
})

describe('a press from outside the terminal, and Snap', () => {
  it('the key alone, then the sentence once the placeholder shows, then Enter once; the turn carries the picture', async () => {
    const s = sim()
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sent' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`)])
    expect(s.turns).toEqual([{ text: `[Image #1]  ${SENTENCE}`, images: [PICTURE] }])
    expect(s.writes[1].at - s.writes[0].at).toBeGreaterThanOrEqual(200)
  })

  it('Ctrl+V as the key (macOS and Linux) the same', async () => {
    const s = sim()
    expect(await pasteClipboardIntoCodexComposer(CTRL_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sent' })
    expect(datas(s.writes)[0]).toBe(CTRL_V)
  })

  it('the user\'s text at the prompt through the wait: nothing written; there for part of it: it waits, then pastes', async () => {
    const held = sim({ typedUntil: 60_000 })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, held.deps, OPTS)).toEqual({ outcome: 'busy' })
    expect(held.writes).toEqual([])
    const part = sim({ typedUntil: 2_000 })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, part.deps, OPTS)).toEqual({ outcome: 'sent' })
    expect(part.writes[0].at).toBeGreaterThanOrEqual(2_000)
  })

  it('no picture where Codex reads: the key only, then nothing; no sentence, no Enter, nothing taken back', async () => {
    const s = sim({ clipboard: null })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'no-placeholder' })
    expect(datas(s.writes)).toEqual([ESC_V])
    expect(s.now).toBeGreaterThanOrEqual(5_000)
    expect(s.turns).toEqual([])
  })

  it('a prompt after the key: prompt-on-screen (its hint asks for no Alt+V), nothing more typed', async () => {
    const s = sim({ promptAfterKeyMs: 50 })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'prompt-on-screen' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('the sentence typed but not drawn within the confirm bound: sentence-not-sent, no Ctrl+U, the picture still in the composer', async () => {
    const s = sim({ textDrawMs: 8_000 })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sentence-not-sent' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`).slice(0, 2)])
    expect(s.images).toEqual([PICTURE])
    expect(s.turns).toEqual([])
  })

  it('the picture gone once the sentence draws, the composer row the glyph alone and the whole sentence on a row under it (not recorded): sentence-not-sent, no Enter, no turn', async () => {
    const s = sim({ pictureGoneTextUnder: true })
    const result = await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)
    // One comparison, so a failure shows the answer, the keys and the turn together.
    expect({ result, writes: datas(s.writes), turns: s.turns }).toEqual({ result: { outcome: 'sentence-not-sent' }, writes: [ESC_V, ...intoTurn(` ${SENTENCE}`).slice(0, 2)], turns: [] })
  })

  it('a prompt after the sentence is typed: prompt-on-screen (its hint asks for no Enter), nothing more written', async () => {
    const s = sim({ promptAfterTextMs: 50 })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'prompt-on-screen' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`).slice(0, 2)])
    expect(s.images).toEqual([PICTURE])
    expect(s.turns).toEqual([])
  })

  it('the run ends after the key: session-gone, nothing more', async () => {
    const s = sim({ drawMs: 1_000 })
    const p = pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)
    s.end()
    expect(await p).toEqual({ outcome: 'session-gone' })
    expect(datas(s.writes)).toEqual([])
  })
})

// CODEX177 round 4 (the round 3 recheck, NIT): the door's check after its
// Enter reads the composer. The sentence after a picture is read past the
// placeholder (codexScreenPastPlaceholder), which reads nothing once the
// composer is emptied, so a sentence that really went could never read as
// cleared: the answer came after the whole 2 s wait, with a line that read as
// a failure. The check after the Enter now reads the raw screen. Red first:
// the first case failed on fa3bd3cac (the answer 2 s after the Enter).
describe('CODEX177 round 4: the sentence after a picture, checked after its Enter', () => {
  it('a sentence that went reads as cleared at once: sent, a turn with the picture, the answer within a poll or two of the Enter', async () => {
    const s = sim()
    const logs: string[] = []
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, { ...s.deps, log: (m) => logs.push(m) }, OPTS)).toEqual({ outcome: 'sent' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`)])
    expect(s.turns).toEqual([{ text: `[Image #1]  ${SENTENCE}`, images: [PICTURE] }])
    const enterAt = s.writes[3].at
    expect(s.now - enterAt).toBeLessThan(500)
    expect(logs.filter((m) => /could not be read|no composer on screen/.test(m))).toEqual([])
  })

  it('an Enter taken as a line break leaves the picture and the sentence in the composer: sentence-not-sent, nothing taken back, no second Enter', async () => {
    const s = sim({ enterBreaksLine: true })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sentence-not-sent' })
    expect(datas(s.writes)).toEqual([ESC_V, ...intoTurn(` ${SENTENCE}`)])
    expect(s.images).toEqual([PICTURE])
    expect(s.turns).toEqual([])
  })
})

describe('a press in the terminal (the user is writing)', () => {
  it('the key at once whatever the composer holds, then a placeholder more than before; nothing more', async () => {
    const s = sim({ typed: 'look at this ' })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, OPTS)).toEqual({ outcome: 'placeholder' })
    expect(datas(s.writes)).toEqual([ESC_V])
    expect(s.writes[0].at).toBe(0)
  })

  it('a second picture in a composer that already shows one: counted from the one before', async () => {
    const s = sim({ typed: '[Image #1] and ' })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, OPTS)).toEqual({ outcome: 'placeholder' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('no picture: the key only, and the answer says so', async () => {
    const s = sim({ clipboard: null, typed: 'look ' })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, OPTS)).toEqual({ outcome: 'no-placeholder' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('a prompt after the key: prompt-on-screen, the key only', async () => {
    const s = sim({ promptAfterKeyMs: 50, typed: 'look ' })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, OPTS)).toEqual({ outcome: 'prompt-on-screen' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })
})

describe('#868: a screen Codex has half drawn when the wait for the picture ends', () => {
  it.each([['with a sentence', SENTENCE, 'sentence-not-sent'], ['a press in the terminal', null, 'placeholder']] as const)('%s: it is no prompt to tell by, so the picture is not said to be missing', async (_name, sentence, outcome) => {
    const s = sim({ halfAfterKey: true })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, sentence, s.deps, { readyWaitMs: 5_000, placeholderWaitMs: 1_000 })).toEqual({ outcome, unsure: true })
    expect(s.writes.map((w) => w.data)).toEqual([ESC_V])
  })
})

// One of Codex's lists takes the key, not the composer: the picture cannot have arrived, and the user is told what
// a question on the screen is told.
describe('a press in the terminal while one of Codex\'s lists is open', () => {
  const HINT = (verb: string): string => `  enter ${verb} ${DOT} esc back`
  it.each([
    ['the model picker', ['  Select Model and Effort', '', `${P} 1. gpt-5.5 (current)`, '  2. gpt-5.4', '', HINT('select')]],
    ['the resume picker', ['  Resume a previous session', '', `${P} just now   carry on please`, '  2h ago     fix the build', '', HINT('resume')]],
  ])('%s: prompt-on-screen, the key only', async (_what, rows) => {
    const s = sim()
    const open: Deps = { ...s.deps, readScreen: () => rows.map(plain) }
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, open, { readyWaitMs: 5_000, placeholderWaitMs: 1_000 })).toEqual({ outcome: 'prompt-on-screen' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })
})

describe('what the rule never writes', () => {
  it('no Ctrl+C, no take-back, no bracketed paste, no path, in any case above', async () => {
    for (const o of [{}, { clipboard: null }, { busyUntil: 60_000 }, { promptAfterKeyMs: 10 }, { typed: 'x ' }, { textDrawMs: 8_000 }, { promptAfterTextMs: 50 }, { pictureGoneTextUnder: true }] as SimOptions[]) {
      for (const sentence of [SENTENCE, null]) {
        const s = sim(o)
        await pasteClipboardIntoCodexComposer(ESC_V, sentence, s.deps, OPTS)
        for (const d of datas(s.writes)) {
          expect(d).not.toBe(CTRL_C)
          expect(d).not.toBe(TAKE_BACK_KEY)
          // The "/" and the one paste are the turn rule's own keys; a picture goes by the key alone.
          if (d !== '/' && !d.startsWith(TAKE_BACK_JOIN_KEY)) expect(d).not.toContain('\u001b[200~')
          if (d !== '/') expect(d).not.toMatch(/[\\/]/)
        }
      }
    }
  })
})

// Lane MACP41 (stage 2, issue 813): on a tab through the session helper on another machine the key is
// not typed: it goes through the one-use press of the picture just stored (session-helper/picture-press.ts),
// which writes it to the connection that got `file.stored`, or says it could not. The placeholder wait
// starts once the key is written; the sentence and Enter go as before.
describe('the key through a press (a tab on another machine)', () => {
  it('with a press: the key is pressed, never typed by the rule; the sentence and Enter go through write as before', async () => {
    const s = sim()
    const rule: string[] = []
    const pressed: string[] = []
    const deps: Deps = { ...s.deps, write: (d) => { rule.push(d); s.deps.write(d) } }
    const pressKey = async (k: string) => { pressed.push(k); s.deps.write(k); return 'sent' as const }
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, deps, { ...OPTS, pressKey })).toEqual({ outcome: 'sent' })
    expect(pressed).toEqual([ESC_V])
    expect(rule).toEqual(intoTurn(` ${SENTENCE}`))
  })

  it('the placeholder wait starts once the key is written, not when it was handed over', async () => {
    const s = sim()
    // The press waits 3 s behind a ping; the wait is 1 s from the key being written.
    const pressKey = async (k: string) => { await s.deps.sleep(3_000); s.deps.write(k); return 'sent' as const }
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, { readyWaitMs: 5_000, placeholderWaitMs: 1_000, pressKey })).toEqual({ outcome: 'placeholder' })
  })

  it('a key that expired (past its window) is never typed: busy, nothing written', async () => {
    const s = sim()
    const pressKey = async () => 'expired' as const
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, { ...OPTS, pressKey })).toEqual({ outcome: 'busy' })
    expect(s.writes).toEqual([])
  })

  it('a link that changed before the key: not connected, nothing written', async () => {
    const s = sim()
    const pressKey = async () => 'link-changed' as const
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, { ...OPTS, pressKey })).toEqual({ outcome: 'not-connected' })
    expect(s.writes).toEqual([])
  })

  // Review of stage 2, finding 1: the program ends while the key still waits behind a ping. Its press then says
  // the link changed (or that the window is over), but the session is gone and will not come back: the rule says
  // that, never "not connected, retry once back".
  for (const answer of ['link-changed', 'expired'] as const) {
    it(`the run ends while the key waits and the press says ${answer}: session-gone, nothing written`, async () => {
      const s = sim()
      const pressKey = async () => { s.end(); return answer }
      expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, { ...OPTS, pressKey })).toEqual({ outcome: 'session-gone' })
      expect(s.writes).toEqual([])
    })
  }

  it('without a press the key is typed as it was', async () => {
    const s = sim()
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'sent' })
    expect(datas(s.writes)[0]).toBe(ESC_V)
  })
})

// Lane MACP41, stage 3 (fix round 2): the key was pressed and the wait for the placeholder ended with none seen. The
// answer is `no-placeholder` either way, and its hint says "the session did not show it, press Alt+V" (Alt+V again
// can put a second copy of a picture that IS at the prompt). That is true when the prompt was read to the end of the
// wait and showed no picture. It is not true when there was no prompt to read then (a read that failed, another view
// open): the picture may be at it, so the door answers `placeholder` and nothing is said (#880), as Claude Code's
// door does. Nothing else changes: the key only, no sentence, no take-back.
describe('the key was pressed and no placeholder was seen: what the answer says about the picture', () => {
  /** The simulated composer, read normally until the key is written, and then through `after`. */
  function readAfterKey(s: ReturnType<typeof sim>, after: (read: () => Line[]) => Line[]): Deps {
    return { ...s.deps, readScreen: () => (s.writes.length === 0 ? s.deps.readScreen() : after(() => s.deps.readScreen())) }
  }

  // Snap owes a sentence: where it stops with no way to tell, it says the sentence was not sent. A plain paste says nothing.
  it('the prompt cannot be read after the key (every read fails), with a sentence owed: said as not sent', async () => {
    const s = sim({ clipboard: null })
    const deps = readAfterKey(s, () => { throw new Error('the connection closed') })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, deps, OPTS)).toEqual({ outcome: 'sentence-not-sent', unsure: true })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('the same for a press in the terminal, which has no sentence', async () => {
    const s = sim({ clipboard: null })
    const deps = readAfterKey(s, () => { throw new Error('the connection closed') })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, deps, OPTS)).toEqual({ outcome: 'placeholder', unsure: true })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('a turn running over the prompt when the wait ends, the composer still read and empty: the session did not show it', async () => {
    const s = sim({ clipboard: null })
    const deps = readAfterKey(s, (read) => [plain('\u2022 Working (2s \u2022 esc to interrupt)'), ...read()])
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, deps, OPTS)).toEqual({ outcome: 'no-placeholder' })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  // The recheck of fix round 2: for a press in the terminal (no sentence) the word was added only when the read gave no rows. Rows
  // that came with no prompt on them (Codex's transcript view open at the end of the wait) were an unread prompt all the same.
  it('a press in the terminal, rows read at the end of the wait but no prompt on them (the transcript view is open): nothing is said', async () => {
    const s = sim({ clipboard: null })
    const deps = readAfterKey(s, () => [plain('  Transcript (ctrl + t to close)'), plain('  user: look at this'), plain('  assistant: I will')])
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, deps, OPTS)).toEqual({ outcome: 'placeholder', unsure: true })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('the same screen with a sentence owed is said as not sent', async () => {
    const s = sim({ clipboard: null })
    const deps = readAfterKey(s, () => [plain('  Transcript (ctrl + t to close)'), plain('  user: look at this'), plain('  assistant: I will')])
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, deps, OPTS)).toEqual({ outcome: 'sentence-not-sent', unsure: true })
    expect(datas(s.writes)).toEqual([ESC_V])
  })

  it('the prompt read at the end of the wait, empty, with no picture in it: the session did not show it (no word added)', async () => {
    const s = sim({ clipboard: null })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, s.deps, OPTS)).toEqual({ outcome: 'no-placeholder' })
  })

  it('a press in the terminal, the prompt read to the end and no more pictures in it than before: the session did not show it (no word added)', async () => {
    const s = sim({ clipboard: null, typed: 'look ' })
    expect(await pasteClipboardIntoCodexComposer(ESC_V, null, s.deps, OPTS)).toEqual({ outcome: 'no-placeholder' })
  })
})

// 2.1.3-beta.42 (#859): a wait for a ready prompt that gives up says what held
// it, and never a word of the screen.
describe('what held a wait that gave up (#859)', () => {
  const gaveUp = async (deps: Deps): Promise<string> => {
    const logs: string[] = []
    expect(await pasteClipboardIntoCodexComposer(ESC_V, SENTENCE, { ...deps, log: (m) => logs.push(m) }, OPTS)).toEqual({ outcome: 'busy' })
    const lines = logs.filter((m) => m.startsWith('the wait for a ready prompt gave up: '))
    expect(lines).toHaveLength(1)
    for (const word of ['Working', 'Tip', 'gpt-5.5', 'Ask Codex']) expect(lines[0]).not.toContain(word)
    return lines[0]
  }
  const SPIN = `${String.fromCharCode(0x280b)} work`

  // #880: a turn no longer holds a picture; a door that does wait for one to end still says so in these words.
  it('the busy row, and a spinner title with how long it has stood and whether it stands alone', () => {
    const lines = sim({ busyUntil: 60_000 }).deps.readScreen()
    expect(waitHeldBy({ lines, title: null }, null)).toBe('its busy row')
    const idle = sim().deps.readScreen()
    expect(waitHeldBy({ lines: idle, title: SPIN }, null, { sinceSetMs: 1_200, alone: true })).toBe('a spinner title, set 1.2 s ago, left behind a title at rest')
    expect(waitHeldBy({ lines: idle, title: SPIN }, null, { sinceSetMs: 90, alone: false })).toBe('a spinner title, set 0.1 s ago')
    expect(waitHeldBy({ lines: idle, title: SPIN }, null)).toBe('a spinner title')
  })

  it('a screen it could not read, no reading at all, text at the prompt, a question', async () => {
    expect(await gaveUp({ ...sim().deps, readScreen: () => [plain('something else entirely')] }))
      .toBe('the wait for a ready prompt gave up: no prompt on its screen (no-prompt); no key pressed')
    expect(await gaveUp({ ...sim().deps, settle: async () => false })).toBe('the wait for a ready prompt gave up: no reading of its screen; no key pressed')
    expect(await gaveUp(sim({ typed: 'half a thought' }).deps)).toBe('the wait for a ready prompt gave up: text at its prompt; no key pressed')
    const asked = sim({ promptAfterTextMs: 0 })
    asked.deps.write('x')
    expect(await gaveUp(asked.deps)).toBe('the wait for a ready prompt gave up: a question on its screen; no key pressed')
  })
})

// #869 (2.1.3-beta.42): a picture pasted in the terminal while Codex works, on
// the rows Codex draws then. As the conformance job recorded them: on 0.179.0
// 'tab to queue message' alone under the footer (Windows, job 157963105824),
// and the warning count at rest at the right of the row under it, where a
// launch line draws one; on 0.153.4 and 0.155.1 the queue hint in the footer's
// place. The hint with 'esc to interrupt' after it, with and without the
// count, comes from Codex's source (bottom_pane/chat_composer/passive_hints.rs
// at rust-v0.179.0), not from a recording.
describe('a press in the terminal at rest and in a turn, on the rows Codex draws', () => {
  const ARROW = String.fromCharCode(0x2190)
  const WARNING = `${String.fromCharCode(0x26a0)} 1 warning ${DOT} f2 to view`
  const W = 120
  const rows = (text: string, typed = text): Line & { width: number; end: number } => ({ text, typed, width: W, end: text.length })
  const atEdge = (left: string, right: string): Line => rows(`${left}${' '.repeat(W - 1 - left.length - right.length)}${right}`)
  const FOOTER = rows(`  GPT-5.5 default ${DOT} /tmp/work`)
  const WORKING = rows(`${String.fromCharCode(0x2022)} Working (2s ${String.fromCharCode(0x2022)} esc to interrupt)`)
  const EMPTY = { ...rows(`${P} Ask Codex to do anything`, P), end: 26 }
  interface Rows { turn: boolean; count: boolean; inFooterPlace?: boolean; alone?: boolean }
  function screenOf(draft: string, how: Rows): Line[] {
    const box = draft === '' ? EMPTY : rows(`${P} ${draft}`)
    const head = [rows('  Tip: New Build faster with Codex.'), ...(how.turn ? [WORKING] : []), box]
    if (how.turn && draft !== '') {
      if (how.inFooterPlace) return [...head, rows(`  tab to queue message${' '.repeat(W - 40)}97% context left`)]
      if (how.alone) return [...head, FOOTER, rows('  tab to queue message')]
      const hint = `  tab to queue message ${DOT} esc to interrupt`
      return [...head, FOOTER, how.count ? atEdge(hint, WARNING) : rows(hint)]
    }
    const hint = how.turn ? `  ${ARROW} for agents ${DOT} esc to interrupt` : draft === '' ? '  ? for shortcuts' : null
    if (hint === null) return [...head, FOOTER, ...(how.count ? [atEdge('', WARNING)] : [])]
    return [...head, FOOTER, how.count ? atEdge(hint, WARNING) : rows(hint)]
  }

  /** The press into a box holding `before`: the placeholder is drawn `drawMs` after the key (never: no picture), and the
   *  user's Enter, at `enterAt`, sends what the box holds. */
  function run(how: Rows, o: { before?: string; drawMs?: number | null; enterAt?: number }) {
    let t = 0
    let keyAt: number | null = null
    let sent: string | null = null
    let box = o.before ?? ''
    const writes: string[] = []
    const step = () => {
      const draw = o.drawMs === undefined ? 300 : o.drawMs
      if (keyAt !== null && draw !== null && sent === null && !box.includes('[Image #1]') && t >= keyAt + draw) box = `${box === '' ? '' : `${box} `}[Image #1]`
      if (keyAt !== null && o.enterAt !== undefined && sent === null && t >= keyAt + o.enterAt) { sent = box; box = '' }
    }
    const deps: Deps = {
      readScreen: () => { step(); return screenOf(box, how) },
      size: () => ({ cols: W, rows: 40 }),
      write: (data) => { writes.push(data); keyAt = t },
      live: () => true,
      now: () => t,
      sleep: async (ms) => { t += Math.max(0, ms) },
      log: () => {},
    }
    return { paste: () => pasteClipboardIntoCodexComposer(ESC_V, null, deps, { readyWaitMs: 5_000, placeholderWaitMs: 10_000 }), writes, after: () => { t += 1_000; step(); return { sent, box } } }
  }

  const SCREENS: Array<[string, Rows, string]> = [
    ['at rest', { turn: false, count: false }, ''],
    ['at rest, with the warning count', { turn: false, count: true }, ''],
    ['at rest, text in the box, with the warning count', { turn: false, count: true }, 'look at this'],
    ['in a turn, the queue hint alone under the footer', { turn: true, count: false, alone: true }, 'look at this'],
    ['in a turn', { turn: true, count: false }, 'look at this'],
    ['in a turn, with the warning count', { turn: true, count: true }, 'look at this'],
    ['in a turn, the queue hint in the footer\'s place', { turn: true, count: false, inFooterPlace: true }, 'look at this'],
  ]

  it.each(SCREENS)('%s: the placeholder read, and the message sent after it carries the picture', async (_what, how, before) => {
    const s = run(how, { before, enterAt: 600 })
    expect(await s.paste()).toEqual({ outcome: 'placeholder' })
    expect(s.writes).toEqual([ESC_V])
    expect(s.after()).toEqual({ sent: `${before === '' ? '' : `${before} `}[Image #1]`, box: '' })
  })

  it.each(SCREENS)('%s: a picture that never comes is still no-placeholder', async (_what, how, before) => {
    const s = run(how, { before, drawMs: null })
    expect(await s.paste()).toEqual({ outcome: 'no-placeholder' })
    expect(s.writes).toEqual([ESC_V])
  })
})
