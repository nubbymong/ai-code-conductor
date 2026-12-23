// 2.1.3-beta.31, lane L16.4: nothing the app
// types reaches Claude Code's development channels warning.
//
// Claude Code (2.1.332) shows that warning before a session that loads
// --dangerously-load-development-channels: a dialog whose options are "I am
// using this for local development" and "Exit" (its DevChannelsDialog; in
// screen-reader mode a y/n question). A typed digit, y or Enter there chooses
// an option, so a prompt typed into it, and the Enter after it, would accept
// the warning for the user. Every way the app types into a Claude Code
// session is driven here against the warning's screens
// (tests/unit/shared/claude-screens.ts DEV_CHANNELS_*):
//  - an Agent Canvas marker, read on the tab's terminal view (the renderer's
//    answerClaudeMarkerAsk) and on a held tab's holder's screen
//    (holderMarkerReader), and through the door (submitMarker);
//  - a command bar prompt button, its Send and its "Type it only", through
//    the door (submitPrompt), read on the terminal view and on the holder's
//    screen;
//  - an Announce (commandBroadcast's broadcastPrompt, which goes through the
//    same door for each session).
// Markers were already held off it (they type only into a ready, empty
// prompt). Prompt buttons and Announce were not: until 2.1.3-beta.31 the
// Claude Code package typed a prompt button's text and its Enter with no
// reading at all (red with the reading taken out: every send and type case
// below that should type nothing wrote the text). The warning's own words are
// in the screen reader's blocking words since this lane, so the warning reads
// as a question in any layout, as the folder trust question does (red without
// them: the screen-reader warning under an earlier frame's prompt box read
// "no prompt", for a row under the box, rather than a question).
// The last block holds the other side: a session started with --agent (the
// agent's name in the prompt box's top border) still takes all of them.
//
// Over fake ports: the REAL session input module, the REAL Claude Code run
// screen behind the registry, the REAL marker chain, and the REAL renderer
// half (answerClaudeMarkerAsk reading src/shared/claude-screen.ts) over a
// fake IPC hop.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClaudeMarkerAsk } from '../../../src/shared/types'

vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_RUN_SCREEN } = await import('../../../src/main/providers/claude/run-screen')
  return { getProvider: () => ({ runScreen: CLAUDE_RUN_SCREEN }) }
})
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: () => false, remoteTabScreen: () => undefined }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
// The renderer half's own reader and write path are the app's; here the
// sender below hands each its session's screen and records its writes.
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => null }))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const input = await import('../../../src/main/session-input')
const typing = await import('../../../src/main/canvas/claude-marker-typing')
const { holderMarkerReader, CLAUDE_PROMPT_READS, CLAUDE_PROMPT_READ_GAP_MS } = await import('../../../src/main/providers/claude/run-screen')
const { answerClaudeMarkerAsk } = await import('../../../src/renderer/lib/claudePrompt')
const { broadcastPrompt, missedCount } = await import('../../../src/renderer/lib/commandBroadcast')
const { readClaudeScreen, readClaudeScreenWhy } = await import('../../../src/shared/claude-screen')
const { TMUX_WHEEL_EXIT_KEY } = await import('../../../src/shared/tmux-wheel')
const S = await import('../shared/claude-screens')

/** The warning's screens. */
const WARNINGS: Array<[string, S.Row[]]> = [
  ['the warning as the session starts', S.DEV_CHANNELS_WARNING],
  ['the warning with no key hint, under an earlier prompt box', S.DEV_CHANNELS_WARNING_UNDER_OLD_PROMPT],
  ['the screen-reader warning, under an earlier prompt box', S.DEV_CHANNELS_WARNING_SCREEN_READER_UNDER_OLD_PROMPT],
]
const MARKER = 'Approved v2 on the canvas · canvas_version_verdict recorded'

/** A terminal process: what reached it. A held run hands its holder's screen. */
class FakeRun {
  readonly writes: string[] = []
  screenRead?: () => Promise<{ cols: number; rows: number; cut: boolean; title: string | null; lines: S.Row[] }>
  write(data: string): void { this.writes.push(data) }
}

const runs = new Map<string, FakeRun>()
const tmux = new Set<string>()
/** What each session's terminal view shows now. */
const screens = new Map<string, S.Row[] | null>()
/** What the renderer half typed (a marker's line), by session. */
const rendererWrites: Array<{ sessionId: string; data: string }> = []
/** Whether the renderer answers at all (a window to ask). */
let windowUp = true
/** How many answers the renderer still gives with no screen (a hidden tab's
 *  batch still being parsed). */
let noScreenAnswers = 0

const ports = {
  write: (sessionId: string, data: string): void => { runs.get(sessionId)?.write(data) },
  run: (sessionId: string) => runs.get(sessionId) as never,
  tmuxWrapped: (sessionId: string) => tmux.has(sessionId),
  providerOf: () => 'claude' as const,
  isAskSession: () => false,
}

let n = 0
const fresh = (prefix: string): string => `${prefix}${String(++n).padStart(4, '0')}`
const startRun = (sessionId: string, screen: S.Row[] | null): FakeRun => {
  const run = new FakeRun()
  runs.set(sessionId, run)
  screens.set(sessionId, screen)
  return run
}
const settling = new Set<string>()
const typedMarkers = new Set<string>()

beforeAll(() => { input.setSessionInputPorts(ports) })
beforeEach(() => {
  vi.useFakeTimers()
  typing._resetClaudeMarkerTypingForTest()
  rendererWrites.length = 0
  windowUp = true
  noScreenAnswers = 0
  // The renderer: answers from the session's screen, one IPC hop later, and
  // types a marker through the pty:write handler's own call.
  typing.setClaudeMarkerSender((ask: ClaudeMarkerAsk) => {
    if (!windowUp) return false
    queueMicrotask(() => {
      const blank = noScreenAnswers > 0
      if (blank) noScreenAnswers--
      const answer = answerClaudeMarkerAsk(ask, {
        readScreen: (sessionId) => (blank ? null : screens.get(sessionId) ?? null),
        write: (sessionId, data) => { rendererWrites.push({ sessionId, data }); runs.get(sessionId)?.write(data) },
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        settling,
        typedMarkers,
      })
      if (answer) typing.resolveClaudeMarkerAnswer(answer)
    })
    return true
  })
})
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(60_000)
  typing.setClaudeMarkerSender(null)
  vi.useRealTimers()
})

describe('the warning reads as a question, never as the prompt', () => {
  for (const [name, rows] of WARNINGS) {
    it(`${name}: blocked, by its own words`, () => {
      const read = readClaudeScreenWhy(rows)
      expect(read.screen).toBe('blocked')
      expect(readClaudeScreen(rows).screen).not.toBe('ready')
    })
  }
  it('its words alone hold it: the screen-reader warning reads blocking-words', () => {
    expect(readClaudeScreenWhy(S.DEV_CHANNELS_WARNING_SCREEN_READER_UNDER_OLD_PROMPT).why).toBe('blocking-words')
    expect(readClaudeScreenWhy(S.DEV_CHANNELS_WARNING_UNDER_OLD_PROMPT).why).toBe('blocking-words')
  })
})

describe('an Agent Canvas marker', () => {
  for (const [name, rows] of WARNINGS) {
    it(`${name}: the terminal view's answer refuses it and types nothing`, () => {
      const writes: string[] = []
      const deps = { readScreen: () => rows, write: (_s: string, d: string) => { writes.push(d) }, setTimeout: () => 0, settling: new Set<string>(), typedMarkers: new Set<string>() }
      for (const mode of ['probe', 'type', 'read'] as const) {
        const answer = answerClaudeMarkerAsk({ requestId: `r-${mode}`, sessionId: 's1', markerId: 'm1', mode, line: MARKER }, deps)
        expect(answer?.ok, mode).toBe(false)
      }
      expect(writes).toEqual([])
    })
    it(`${name}: a held tab's holder reading refuses it and types nothing`, async () => {
      const writes: string[] = []
      const reader = holderMarkerReader(MARKER, {
        leave: '', wholeWrites: true, live: () => true, write: (d) => { writes.push(d) }, settled: async () => {},
        heldScreen: async () => ({ cols: 120, rows: 40, cut: false, title: null, lines: rows }),
      }, true)
      expect((await reader.probe())?.ok).toBe(false)
      expect((await reader.type())?.ok).toBe(false)
      expect(writes).toEqual([])
    })
  }
  // #880: the canvas note says that it waits for the turn: the holder's screen reading answers `turn`.
  it('a held tab whose turn runs: not ready, and the answer says a turn runs', async () => {
    const reader = holderMarkerReader(MARKER, {
      leave: '', wholeWrites: true, live: () => true, write: () => {}, settled: async () => {},
      heldScreen: async () => ({ cols: 120, rows: 40, cut: false, title: null, lines: S.BUSY }),
    }, true)
    expect(await reader.probe()).toMatchObject({ ok: false, turn: true })
  })
  it('through the door: held while the warning shows, typed once the prompt is up', async () => {
    const id = fresh('marker')
    const run = startRun(id, S.DEV_CHANNELS_WARNING)
    void input.submitMarker(id, MARKER, 'c1c2c3c4c5c6c7c8c9c0d1d2')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(run.writes).toEqual([])
    screens.set(id, S.READY)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(run.writes.join('')).toContain(MARKER)
  })
})

describe('a prompt button, Send and Type it only, through the door', () => {
  for (const mode of ['send', 'type'] as const) {
    for (const [name, rows] of WARNINGS) {
      it(`${mode}, ${name}: not sent, nothing typed`, async () => {
        const id = fresh(`pb-${mode}-`)
        const run = startRun(id, rows)
        const answer = input.submitPrompt(id, '1', mode)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
        expect(run.writes).toEqual([])
      })
      it(`${mode}, ${name}, a held tab read on its holder's screen: not sent, nothing typed`, async () => {
        const id = fresh(`pbh-${mode}-`)
        const run = startRun(id, null)
        run.screenRead = async () => ({ cols: 120, rows: 40, cut: false, title: null, lines: rows })
        // Its terminal view would say ready: the holder's screen decides.
        screens.set(id, S.READY)
        const answer = input.submitPrompt(id, 'y', mode)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
        expect(run.writes).toEqual([])
      })
    }
    it(`${mode}, the prompt up: typed, as before`, async () => {
      const id = fresh(`pbok-${mode}-`)
      const run = startRun(id, S.READY)
      const answer = input.submitPrompt(id, 'explain this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual(mode === 'send' ? { outcome: 'sent' } : { outcome: 'typed' })
      expect(run.writes).toEqual(mode === 'send' ? ['explain this', '\r'] : ['explain this'])
    })
    it(`${mode}, a turn running: typed (Claude Code queues it), as before`, async () => {
      const id = fresh(`pbbusy-${mode}-`)
      const run = startRun(id, S.BUSY)
      const answer = input.submitPrompt(id, 'and then this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect((await answer).outcome).toBe(mode === 'send' ? 'sent' : 'typed')
      expect(run.writes[0]).toBe('and then this')
    })
    it(`${mode}, a permission question: not sent, nothing typed`, async () => {
      const id = fresh(`pbq-${mode}-`)
      const run = startRun(id, S.TOOL_QUESTION)
      const answer = input.submitPrompt(id, '2', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
      expect(run.writes).toEqual([])
    })
    it(`${mode}, no window to read the view: not sent (fails closed)`, async () => {
      const id = fresh(`pbnw-${mode}-`)
      const run = startRun(id, S.READY)
      windowUp = false
      const answer = input.submitPrompt(id, 'hello', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-rows' })
      expect(run.writes).toEqual([])
    })
    it(`${mode}, a hidden view with no screen yet: read again, then typed`, async () => {
      const id = fresh(`pbhid-${mode}-`)
      const run = startRun(id, S.READY)
      noScreenAnswers = CLAUDE_PROMPT_READS - 1
      const answer = input.submitPrompt(id, 'hello again', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect((await answer).outcome).toBe(mode === 'send' ? 'sent' : 'typed')
      expect(run.writes[0]).toBe('hello again')
    })
    it(`${mode}, a view that never shows a screen: not sent after ${CLAUDE_PROMPT_READS} reads`, async () => {
      const id = fresh(`pbnone-${mode}-`)
      const run = startRun(id, null)
      const t0 = Date.now()
      const answer = input.submitPrompt(id, 'hello there', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-rows' })
      expect(run.writes).toEqual([])
      expect(Date.now() - t0).toBeGreaterThanOrEqual((CLAUDE_PROMPT_READS - 1) * CLAUDE_PROMPT_READ_GAP_MS)
    })
    it(`${mode}, tmux's scrollback view over the warning: the view is closed, read again, and nothing else is typed`, async () => {
      const id = fresh(`pbsb-${mode}-`)
      const run = startRun(id, S.SCROLLED_BACK)
      tmux.add(id)
      const answer = input.submitPrompt(id, '1', mode)
      // The leave key closes the view; under it, the warning.
      await vi.advanceTimersByTimeAsync(0)
      expect(run.writes).toEqual([TMUX_WHEEL_EXIT_KEY])
      screens.set(id, S.DEV_CHANNELS_WARNING)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
      expect(run.writes).toEqual([TMUX_WHEEL_EXIT_KEY])
    })
    it(`${mode}, tmux's scrollback view over the prompt: closed, read again, then typed`, async () => {
      const id = fresh(`pbsbok-${mode}-`)
      const run = startRun(id, S.SCROLLED_BACK)
      tmux.add(id)
      const answer = input.submitPrompt(id, 'carry on', mode)
      await vi.advanceTimersByTimeAsync(0)
      screens.set(id, S.READY)
      await vi.advanceTimersByTimeAsync(5_000)
      expect((await answer).outcome).toBe(mode === 'send' ? 'sent' : 'typed')
      expect(run.writes.slice(0, 2)).toEqual([TMUX_WHEEL_EXIT_KEY, `${TMUX_WHEEL_EXIT_KEY}carry on`])
    })
    it(`${mode}, a scrollback view where no leave key closes it: not sent`, async () => {
      const id = fresh(`pbsbn-${mode}-`)
      const run = startRun(id, S.SCROLLED_BACK)
      const answer = input.submitPrompt(id, 'carry on', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'scrolled-back' })
      expect(run.writes).toEqual([])
    })
    it(`${mode}, the run restarted while the prompt was read: session-gone, nothing typed`, async () => {
      const id = fresh(`pbre-${mode}-`)
      const first = startRun(id, null)
      const answer = input.submitPrompt(id, 'hello', mode)
      const next = startRun(id, S.READY)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
      expect(first.writes).toEqual([])
      expect(next.writes).toEqual([])
    })
  }
})

describe('an Announce: each session through the same door', () => {
  beforeEach(() => { tmux.clear() })
  for (const [name, rows] of WARNINGS) {
    it(`${name}: that session gets nothing; the others get the message`, async () => {
      const atWarning = fresh('ann-w')
      const atPrompt = fresh('ann-p')
      const warned = startRun(atWarning, rows)
      const ready = startRun(atPrompt, S.READY)
      const tally = broadcastPrompt('Lunch at noon', [atWarning, atPrompt], (args) => input.submitPrompt(args.sessionId, args.text, 'send'))
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await tally).toMatchObject({ total: 2, sent: 1 })
      expect(missedCount(await tally)).toBe(1)
      // Lane L19 recheck NIT 7: the tally names the cause the warning's why
      // word maps to (a question on screen), through the real door, so a
      // cause named wrongly is red here.
      expect((await tally).misses).toEqual([{ id: atWarning, cause: 'question' }])
      expect(warned.writes).toEqual([])
      expect(ready.writes).toEqual(['Lunch at noon', '\r'])
    })
  }
})

// Review recheck (lane L16): Claude Code 2.1.332 started with --agent, which
// the rule takes, draws the agent's name at the right end of the prompt box's
// top border (tests/unit/shared/claude-screens.ts
// READY_AGENT_NAME_IN_TOP_BORDER, the screen the remote helper e2e job's
// linux-x64 leg read, row for row). The screen read as no prompt box, so on
// such a tab every prompt button's Send and "Type it only" and every Announce
// was refused, with a note that the assistant was showing a question of its
// own, and every canvas marker was held for ever. Red with the top border
// read as plain only.
describe("a session started with --agent: the agent's name in the prompt box's top border", () => {
  const AGENT = S.READY_AGENT_NAME_IN_TOP_BORDER
  beforeEach(() => { tmux.clear() })
  for (const mode of ['send', 'type'] as const) {
    it(`${mode}, read on the terminal view: typed`, async () => {
      const id = fresh(`ag-${mode}-`)
      const run = startRun(id, AGENT)
      const answer = input.submitPrompt(id, 'explain this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual(mode === 'send' ? { outcome: 'sent' } : { outcome: 'typed' })
      expect(run.writes).toEqual(mode === 'send' ? ['explain this', '\r'] : ['explain this'])
    })
    it(`${mode}, a held tab read on its holder's screen: typed`, async () => {
      const id = fresh(`agh-${mode}-`)
      const run = startRun(id, null)
      run.screenRead = async () => ({ cols: 120, rows: 40, cut: false, title: null, lines: AGENT })
      const answer = input.submitPrompt(id, 'explain this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect((await answer).outcome).toBe(mode === 'send' ? 'sent' : 'typed')
      expect(run.writes[0]).toBe('explain this')
    })
  }
  it('an Announce: that session gets the message', async () => {
    const id = fresh('ag-ann')
    const run = startRun(id, AGENT)
    const tally = broadcastPrompt('Lunch at noon', [id], (args) => input.submitPrompt(args.sessionId, args.text, 'send'))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await tally).toMatchObject({ total: 1, sent: 1 })
    expect(run.writes).toEqual(['Lunch at noon', '\r'])
  })
  it('a canvas marker: typed through the door, and a held tab\'s holder reading takes it', async () => {
    const id = fresh('ag-marker')
    const run = startRun(id, AGENT)
    void input.submitMarker(id, MARKER, 'c1c2c3c4c5c6c7c8c9c0d1d3')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(run.writes.join('')).toContain(MARKER)
    const writes: string[] = []
    const reader = holderMarkerReader(MARKER, {
      leave: '', wholeWrites: true, live: () => true, write: (d) => { writes.push(d) }, settled: async () => {},
      heldScreen: async () => ({ cols: 120, rows: 40, cut: false, title: null, lines: AGENT }),
    }, true)
    expect((await reader.probe())?.ok).toBe(true)
    expect((await reader.type())?.ok).toBe(true)
    expect(writes).toEqual([MARKER])
  })
})
