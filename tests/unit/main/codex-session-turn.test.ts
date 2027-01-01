// [host] 2.1.3-beta.42 (#853, #851): the run's reading of its screen while a
// turn runs (src/main/providers/codex/session-screen.ts). A text that waits
// for the turn to end gives the run's keys to the ones behind it, and keeps
// its place among those that wait; a second model or permission line takes
// the place of one still waiting; and what may be typed into a turn follows
// the system the run's Codex is on. A real @xterm/headless pane; a fake Codex
// that draws a turn and echoes what it is sent.
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
/** The keys the user has pressed, as the window counts them for a run. */
const theirKeys = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../src/main/sessions/run-input', async (original) => ({
  ...(await original<typeof import('../../../src/main/sessions/run-input')>()),
  userKeysOf: () => theirKeys.n,
}))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { Terminal } = await import('@xterm/headless')
const { readXtermScreen } = await import('../../../src/shared/codex-screen')
const { PASTE_START, PASTE_END } = await import('../../../src/main/providers/codex/composer-submit')
const { clampAnsiChunk } = await import('../../../src/main/watchdog/watchdog-manager')
const { codexDoorMembers } = await import('../../../src/main/providers/codex/run-screen-doors')
const { tallyBroadcast, broadcastNote, resendIdsOf } = await import('../../../src/renderer/lib/commandBroadcast')
const { sendCodexCommand, SENDING_ALREADY } = await import('../../../src/renderer/providers/codex/composer')

const P = '\u203a'
const DOT = '\u00b7'
const BULLET = '\u2022'
const CLEAR = '\x1b[2J\x1b[H'
const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
const FOOTER = `  gpt-5.5 medium ${DOT} C:\\dev\\demo`
const DELETE = '\x1b[3~'
/** The key the clipboard paste presses here: Codex takes the picture into its prompt. */
const PICTURE = '\x16'
const SID = 'turn2222turn2222turn2222'

/** A fake Codex in a turn until `end()`: it draws what it holds, takes each
 *  write as keys, and submits on Enter. On another machine (`remote`) its
 *  screen is read there, as the session helper's holder gives it. */
function fakeCodex(opts: { running?: boolean; remote?: 'windows' | 'posix'; sid?: string; asks?: boolean; asksAfterEnter?: boolean; version?: string; unseen?: boolean; lateText?: number } = {}) {
  const SID_OF = opts.sid ?? SID
  const sent: string[] = []
  const submitted: Array<{ text: string; inTurn: boolean }> = []
  let running = opts.running ?? true
  let composer = ''
  let asked = opts.asks === true
  const rows = (): string[] => {
    if (asked) return ['  p11', '  Would you like to run the following command?', `${P} 1. Yes, proceed`, '  2. No']
    // `unseen`: a streaming reply as macOS draws it, no status row and no spinner: the queue hint under a draft is all.
    const status = running && !opts.unseen ? [`${BULLET} Working (2s ${BULLET} esc to interrupt)`] : []
    const row = composer === '' ? `${P} ${DIM('Ask Codex to do anything')}` : `${P} ${composer}`
    if (/^\/[a-z]*$/.test(composer)) return ['  p11', ...status, row, '  /model  choose the model', '  /permissions  choose']
    return ['  p11', ...status, row, FOOTER, ...(running && composer ? ['  tab to queue message'] : [])]
  }
  const title = (): string => (running && !opts.unseen ? '\u2839 work' : 'work')
  // The holder's own terminal on the other machine.
  const there = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => {
    const frame = `${CLEAR}${rows().join('\r\n')}`
    if (opts.remote) there.write(frame)
    else screen.feedCodexScreen(SID_OF, `\x1b]0;${title()}\x07${frame}`)
  }
  const take = (data: string): void => {
    let i = 0
    while (i < data.length) {
      if (data.startsWith(PASTE_START, i)) {
        const end = data.indexOf(PASTE_END, i)
        composer += data.slice(i + PASTE_START.length, end)
        i = end + PASTE_END.length
      } else if (data.startsWith(DELETE, i)) i += DELETE.length
      else if (data[i] === '\r') {
        if (composer) submitted.push({ text: composer, inTurn: running })
        composer = ''
        i++
        // A question of Codex's comes up just after the Enter.
        if (opts.asksAfterEnter) setTimeout(() => { asked = true; redraw() }, 50)
      }
      else if (data[i] === '\x7f') { composer = composer.slice(0, -1); i++ }
      else if (data[i] === '\x15') { composer = ''; i++ }
      else if (data[i] === PICTURE) { composer += '[Image #1]'; i++ }
      else composer += data[i++]
    }
  }
  screen.openCodexScreen(SID_OF, {
    ...(opts.version ? { startedVersion: () => opts.version } : {}),
    cols: 100,
    rows: 30,
    current: () => true,
    clamp: clampAnsiChunk,
    write: (data) => { sent.push(data); take(data); setTimeout(redraw, 10) },
    ...(opts.remote
      ? {
          remote: {
            system: opts.remote,
            models: () => null,
            read: async () => {
              // CDXB45: a busy computer: late while the text of one of the first `lateText` tries stands written.
              if (opts.lateText && sent.at(-1)?.includes(PASTE_START) && sent.filter((w) => w.includes(PASTE_START)).length <= opts.lateText) await new Promise((r) => setTimeout(r, 850))
              await new Promise<void>((r) => there.write('', r))
              return { cols: 100, rows: 30, cut: false, title: title(), lines: readXtermScreen(there) }
            },
          },
        }
      : {}),
  } as Parameters<typeof screen.openCodexScreen>[1])
  redraw()
  return {
    sent, submitted,
    endTurn: () => { running = false; redraw() },
    /** A question of Codex's comes up, or is answered. */
    setAsked: (on: boolean) => { asked = on; redraw() },
    /** The user's own Enter at the prompt. */
    userSends: () => { theirKeys.n++; take('\r'); redraw() },
  }
}

afterEach(() => {
  screen._resetCodexScreensForTest()
  theirKeys.n = 0
})

const drawn = (): Promise<void> => new Promise((r) => setTimeout(r, 40))
const submit = (text: string, opts: Record<string, unknown> = {}) => screen.submitCodexText(SID, text, { readyWaitMs: 4_000, whileWorking: 'take', ...opts })

// CDXB45: a text taken back because its reads were late is tried again inside the turn; its pause gives the run's keys up.
describe('a text taken back for late reads', () => {
  it('goes into the running turn, past a text that waits for the turn to end', async () => {
    const codex = fakeCodex({ remote: 'posix', lateText: 1 })
    await drawn()
    const note = submit('after the turn', { whileWorking: 'after' })
    await new Promise((r) => setTimeout(r, 600))
    expect(await submit('carry on')).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'carry on', inTurn: true }])
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.at(-1)).toEqual({ text: 'after the turn', inTurn: false })
  }, 20_000)
})

// The version a run was started with decides what may go into its turn where Codex reads a paste as keys.
describe('a text with a digit on a Windows machine', () => {
  it.each([['0.179.0', true], ['0.155.1', false], [undefined, false]] as const)('a run started as %s: into the turn %s', async (version, inTurn) => {
    const codex = fakeCodex({ remote: 'windows', ...(version ? { version } : {}) })
    await drawn()
    const sent = submit('take 2 of them')
    if (!inTurn) setTimeout(() => codex.endTurn(), 1_500)
    expect(await sent).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'take 2 of them', inTurn }])
  }, 20_000)
})

describe('a text that waits for the turn', () => {
  it('lets one that may go into the turn pass it, and goes once the turn ends', async () => {
    const codex = fakeCodex()
    await drawn()
    let told = 0
    const waiting = submit('after the turn', { whileWorking: 'after', onWaiting: () => { told++ } })
    const into = submit('into the turn')
    expect(await into).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'into the turn', inTurn: true }])
    expect(told).toBe(1)
    codex.endTurn()
    expect(await waiting).toEqual({ delivered: true })
    expect(codex.submitted.at(-1)).toEqual({ text: 'after the turn', inTurn: false })
  }, 20_000)

  it('two that wait go in the order they were sent', async () => {
    const codex = fakeCodex()
    await drawn()
    const first = submit('the first one', { whileWorking: 'after' })
    const second = submit('the second one', { whileWorking: 'after' })
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect([await first, await second]).toEqual([{ delivered: true }, { delivered: true }])
    expect(codex.submitted.map((s) => s.text)).toEqual(['the first one', 'the second one'])
  }, 20_000)

  it('the caller of a command line that waits is told as the line is written', async () => {
    const codex = fakeCodex()
    await drawn()
    const told: number[] = []
    const line = submit('/permissions :workspace', { whileWorking: 'after', command: true, stillWanted: (writing?: boolean) => { if (writing) told.push(codex.sent.length); return true } })
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect(await line).toEqual({ delivered: true })
    expect(told).toEqual([codex.sent.findIndex((w) => w.includes('/permissions'))])
  }, 20_000)

  it('a second model line takes the place of one still waiting, and answers for both; another kind of line does not', async () => {
    const codex = fakeCodex()
    await drawn()
    const opts = { whileWorking: 'after', command: true }
    const first = submit('/model --reasoning=low', opts)
    const other = submit('/permissions :workspace', opts)
    const second = submit('/model --reasoning=high', opts)
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect([await first, await other, await second]).toEqual([{ delivered: true }, { delivered: true }, { delivered: true }])
    expect(codex.submitted.map((x) => x.text)).toEqual(['/permissions :workspace', '/model --reasoning=high'])
  }, 20_000)
})

// 2.1.3-beta.43: a note written into a reply the screen does not show is held in the prompt until it ends,
// and makes way for what the user sends meanwhile.
describe('a note held in a reply the screen does not show (macOS)', () => {
  const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const soon = <T,>(p: Promise<T>): Promise<T | 'held back'> => Promise.race([p, pause(8_000).then(() => 'held back' as const)])

  it('makes way for a message, and goes after the reply', async () => {
    const codex = fakeCodex({ unseen: true })
    await drawn()
    const note = submit('after the turn', { whileWorking: 'after' })
    await pause(1_200)
    expect(codex.sent).toEqual(['after the turn'])
    expect(await soon(submit('into the turn'))).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'into the turn', inTurn: true }])
    // The reply goes on: with the message gone, the note is typed once more and stays.
    await pause(3_000)
    expect(codex.sent.filter((w) => w === 'after the turn')).toHaveLength(2)
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.at(-1)).toEqual({ text: 'after the turn', inTurn: false })
  }, 30_000)

  it('two notes keep their order when a message passes them', async () => {
    const codex = fakeCodex({ unseen: true })
    await drawn()
    const first = submit('the first one', { whileWorking: 'after' })
    const second = submit('the second one', { whileWorking: 'after' })
    await pause(1_200)
    expect(await soon(submit('into the turn'))).toEqual({ delivered: true })
    await pause(1_200)
    codex.endTurn()
    expect([await first, await second]).toEqual([{ delivered: true }, { delivered: true }])
    expect(codex.submitted.map((s) => s.text)).toEqual(['into the turn', 'the first one', 'the second one'])
    // The later note never typed ahead of the earlier one's turn at the prompt.
    const beforeTheMessage = codex.sent.slice(0, codex.sent.findIndex((w) => w.includes('into the turn'))).join('')
    expect(beforeTheMessage).toContain('the first one')
    expect(beforeTheMessage).not.toContain('the second one')
  }, 30_000)

  // The note alone waits: whatever else is asked of the run is answered in its usual time, whatever stands on screen.
  /** A note held at the prompt of a reply the screen does not show, with a long wait of its own. */
  async function noteHeld(codex: ReturnType<typeof fakeCodex>) {
    await drawn()
    const note = submit('after the turn', { whileWorking: 'after', readyWaitMs: 60_000 })
    await pause(1_200)
    expect(codex.sent).toEqual(['after the turn'])
    return { note }
  }

  it('Compact gets the prompt, and the note follows', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    expect(await soon(submit('/compact', { whileWorking: undefined, command: true, explain: true, readyWaitMs: 2_000 }))).toEqual({ delivered: true })
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.map((s) => s.text)).toEqual(['/compact', 'after the turn'])
  }, 30_000)

  it('a button\'s "/" line that waits for no turn is answered as it is with no note held', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    expect(await soon(press(SID, '/review x'))).toEqual({ outcome: 'not-sent', reason: 'not-drawn' })
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.map((s) => s.text)).toEqual(['after the turn'])
  }, 30_000)

  // Also with the message straight behind: a line that waits for no turn counts as waiting while it asks for the keys back.
  it.each([50, 1_500])('a "/" line that a message comes in %d ms behind is answered while the reply still runs', async (behind) => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    const line = press(SID, '/review x')
    await pause(behind)
    const message = submit('into the turn')
    // The reply is not ended: a line that waits for no turn never stands behind the note.
    expect(await Promise.race([line, pause(20_000).then(() => 'held back' as const)])).toMatchObject({ outcome: 'not-sent' })
    expect(await soon(message)).toEqual({ delivered: true })
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.map((s) => s.text)).toEqual(['into the turn', 'after the turn'])
  }, 60_000)

  it('after a key of the user\'s the note stays, and a message is told its text is at the prompt', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    theirKeys.n++
    expect(await soon(press(SID, 'carry on'))).toEqual({ outcome: 'not-sent', reason: 'busy-timeout', why: 'text-at-prompt' })
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'after the turn', inTurn: false }])
  }, 30_000)

  it('with a question up over the note, a message is told of the question', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    codex.setAsked(true)
    expect(await soon(press(SID, 'carry on'))).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
    codex.setAsked(false)
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'after the turn', inTurn: false }])
  }, 30_000)

  it('a question met while something waits for the keys: the user\'s answer is not held against the note', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    codex.setAsked(true)
    // Asked for before the note reads the question, so the note meets both at once.
    const first = press(SID, 'carry on')
    await pause(600)
    theirKeys.n++ // their answer to the question
    codex.setAsked(false)
    expect(await soon(first)).toMatchObject({ outcome: 'not-sent' })
    await pause(1_000)
    expect(await soon(submit('into the turn'))).toEqual({ delivered: true })
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.map((s) => s.text)).toEqual(['into the turn', 'after the turn'])
  }, 60_000)

  it('a pasted picture gets the prompt at once, and the note goes once the user has sent it', async () => {
    const codex = fakeCodex({ unseen: true })
    const { note } = await noteHeld(codex)
    expect(await soon(screen.submitCodexClipboard(SID, PICTURE, null, { readyWaitMs: 2_000, placeholderWaitMs: 2_000 }))).toEqual({ outcome: 'placeholder' })
    codex.userSends()
    await pause(1_200)
    codex.endTurn()
    expect(await note).toEqual({ delivered: true })
    expect(codex.submitted.map((s) => s.text)).toEqual(['[Image #1]', 'after the turn'])
  }, 30_000)
})

describe('a model and a reasoning level picked while a turn runs go as one line, the last pick of each', () => {
  const run = async (lines: string[]) => {
    const codex = fakeCodex()
    await drawn()
    const sent = lines.map((line) => submit(line, { whileWorking: 'after', command: true }))
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    const results = await Promise.all(sent)
    return { results, typed: codex.submitted.map((x) => x.text) }
  }

  it.each([
    ['a model waits, a level is picked', ['/model gpt-5.5 --reasoning=medium', '/model --reasoning=high'], '/model gpt-5.5 --reasoning=high'],
    ['a level waits, a model is picked', ['/model --reasoning=high', '/model gpt-5.5 --reasoning=medium'], '/model gpt-5.5 --reasoning=high'],
    ['a level picked, then a model that does not run it', ['/model --reasoning=ultra', '/model gpt-5.5 --reasoning=medium'], '/model gpt-5.5 --reasoning=medium'],
    ['a model waits, a level it does not run is picked', ['/model gpt-5.5', '/model --reasoning=ultra'], '/model gpt-5.5'],
    ['two models', ['/model gpt-5.5', '/model gpt-5.2 --reasoning=low'], '/model gpt-5.2 --reasoning=low'],
    ['a level, a model, then a level', ['/model --reasoning=low', '/model gpt-5.5', '/model --reasoning=xhigh'], '/model gpt-5.5 --reasoning=xhigh'],
    ['the model list asked for last', ['/model gpt-5.5', '/model'], '/model'],
  ])('%s', async (_name, lines, want) => {
    const { results, typed } = await run(lines)
    expect(typed).toEqual([want])
    // No pick is told it was refused: each answers as the line that went did.
    expect(results).toEqual(lines.map(() => ({ delivered: true })))
  }, 20_000)
})

describe('picks made in the window while a turn runs (sendCodexCommand), the last one winning', () => {
  const A = '/model gpt-5.5 --reasoning=medium'
  const B = '/model gpt-5.2 --reasoning=medium'

  it('A, B, then A again leaves Codex with A, and a double click on one pick sends once', async () => {
    const codex = fakeCodex()
    await drawn()
    const asked: string[] = []
    const pick = (line: string) => sendCodexCommand(SID, line, {
      submit: (args) => { asked.push(args.command); return submit(args.command, { whileWorking: 'after', command: true }) },
    })
    const sent = [pick(A), pick(B), pick(A)]
    expect(await pick(A)).toBe(SENDING_ALREADY)
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect(await Promise.all(sent)).toEqual([null, null, null])
    expect(asked).toEqual([A, B, A])
    expect(codex.submitted.map((x) => x.text)).toEqual([A])
  }, 20_000)
})

const door = codexDoorMembers({ has: (id) => screen.hasCodexScreen(id), submit: (id, text, o) => screen.submitCodexText(id, text, o), submitClipboard: undefined })
const typing = {} as Parameters<typeof door.prompt>[3]
const press = (sid: string, text: string, readyWaitMs = 3_000) => door.prompt(sid, text, { readyWaitMs, maxCodePoints: 8_000, enterDelayMs: 100 }, typing)

describe('the doors of a session while it works', () => {
  it('a message to two working tabs and one with a question on screen: two take it, one says why not', async () => {
    const one = fakeCodex({ sid: 'turnAAAAturnAAAAturnAAAA' })
    const two = fakeCodex({ sid: 'turnBBBBturnBBBBturnBBBB' })
    const asked = fakeCodex({ sid: 'turnCCCCturnCCCCturnCCCC', asks: true })
    await drawn()
    const ids = ['turnAAAAturnAAAAturnAAAA', 'turnBBBBturnBBBBturnBBBB', 'turnCCCCturnCCCCturnCCCC']
    const results = await Promise.all(ids.map((id) => press(id, 'carry on')))
    expect(results).toEqual([{ outcome: 'sent' }, { outcome: 'sent' }, { outcome: 'not-sent', reason: 'prompt-on-screen' }])
    expect([...one.submitted, ...two.submitted]).toEqual([{ text: 'carry on', inTurn: true }, { text: 'carry on', inTurn: true }])
    expect(asked.sent).toEqual([])
    expect(broadcastNote(tallyBroadcast(results, ids))).toEqual({ text: 'Not delivered to 1 session', hint: '1 question on screen', tone: 'needs' })
  }, 20_000)

  it('a "/" line Codex does not run in a turn is not typed in one, and says Codex is working', async () => {
    const codex = fakeCodex()
    await drawn()
    const lines = ['/compact', '/review x', '/plan', '/new', '/clear', '/fork']
    for (const line of [...lines, ...lines.map((l) => ` ${l}`)]) {
      expect(await press(SID, line, 150), line).toEqual({ outcome: 'not-sent', reason: 'busy-timeout', why: 'working' })
    }
    expect(codex.sent).toEqual([])
  }, 30_000)

  it('the same canvas line filed twice in a turn is typed twice once the turn ends, in order', async () => {
    const codex = fakeCodex()
    await drawn()
    const first = door.marker(SID, 'Review R3', { readyWaitMs: 300 })
    const second = door.marker(SID, 'Review R3', { readyWaitMs: 300 })
    await new Promise((r) => setTimeout(r, 600))
    expect(codex.sent).toEqual([])
    codex.endTurn()
    expect([await first, await second]).toEqual([{ delivered: true }, { delivered: true }])
    expect(codex.submitted).toEqual([{ text: 'Review R3', inTurn: false }, { text: 'Review R3', inTurn: false }])
  }, 20_000)
})

describe('what goes into a turn follows the system the run\'s Codex is on', () => {
  it('on a Windows machine a text with a digit waits for the turn; on another system it goes in', async () => {
    const win = fakeCodex({ remote: 'windows' })
    const waiting = submit('take 2 of them')
    await new Promise((r) => setTimeout(r, 600))
    expect(win.sent).toEqual([])
    win.endTurn()
    expect(await waiting).toEqual({ delivered: true })
    expect(win.submitted).toEqual([{ text: 'take 2 of them', inTurn: false }])
    screen._resetCodexScreensForTest()

    const posix = fakeCodex({ remote: 'posix' })
    expect(await submit('take 2 of them')).toEqual({ delivered: true })
    expect(posix.submitted).toEqual([{ text: 'take 2 of them', inTurn: true }])
  }, 20_000)

  it('on a tab on either kind of machine, a prompt that reads ready gets the "/" first (#880)', async () => {
    for (const remote of ['posix', 'windows'] as const) {
      const codex = fakeCodex({ running: false, remote })
      expect(await submit('carry on')).toEqual({ delivered: true })
      expect(codex.sent[0]).toBe('/')
      screen._resetCodexScreensForTest()
    }
  }, 20_000)
})

describe('an answer that says the text was written (2.1.3-beta.42, #853)', () => {
  it('a question 50 ms after the Enter: the door says the text may be there, and a send to many offers it no second time', async () => {
    const codex = fakeCodex({ asksAfterEnter: true })
    await drawn()
    const result = await press(SID, 'carry on')
    expect(result).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', typed: true })
    expect(codex.submitted).toEqual([{ text: 'carry on', inTurn: true }])
    expect(resendIdsOf(tallyBroadcast([result], [SID]))).toEqual([])
  }, 20_000)
})

describe('the prompt door and a text taken back (2.1.3-beta.42, #853)', () => {
  it('the caller\'s "still wanted" goes with the text to the one that types it', async () => {
    const seen: Array<{ stillWanted?: () => boolean }> = []
    const own = codexDoorMembers({ has: () => true, submit: async (_id, _t, o) => { seen.push(o as never); return { delivered: true } }, submitClipboard: undefined })
    const stillWanted = (): boolean => false
    await own.prompt('s', 'carry on', { readyWaitMs: 1, maxCodePoints: 8_000, enterDelayMs: 1, stillWanted }, typing)
    expect(seen[0]!.stillWanted).toBe(stillWanted)
  })
})
