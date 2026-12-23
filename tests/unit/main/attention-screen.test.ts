// #861: neither assistant sends an event when a permission is given, so an
// approved command that still runs would read Needs you until it ends. A
// question also ends once the session's screen shows it no longer does: read
// only while one is open and something can have ended it (a key into the
// session, or an event that names no answer), at the next output, at most once
// in 500 ms. The reading is a member of the assistant's package.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: vi.fn() }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

const { routeAttentionEvent, startAttentionSource, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { questionScreenKey, watchKeptScreen, watchQuestionScreen, QUESTION_READ_DELAY_MS } = await import('../../../src/main/question-watch')
const { openSession, markTabClosed } = await import('../../../src/main/sessions/session-directory')
const { pendingQuestions } = await import('../../../src/main/attention-state')
const { pushAttention } = await import('../../../src/main/ipc/channel-handlers')
const { emitSessionOutput } = await import('../../../src/main/session-output')
const { walkCleanup } = await import('../../../src/main/sessions/release-table')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { CodexProvider } = await import('../../../src/main/providers/codex')
const { setClaudeMarkerSender, resolveClaudeMarkerAnswer } = await import('../../../src/main/canvas/claude-marker-typing')
const screens = await import('../shared/claude-screens')
const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
import type { AttentionFacts } from '../../../src/main/attention-source'
import type { ScreenQuestionReading } from '../../../src/main/providers/types'
import type { HookEvent } from '../../../src/shared/hook-types'

const SID = 'screen-1'
const TURN = 't-1'
const Q: ScreenQuestionReading = { shows: 'question' }
const GONE: ScreenQuestionReading = { shows: 'none', composer: true }
const NEITHER: ScreenQuestionReading = { shows: null }

let clock = 0
const ev = (event: string, o: { agent?: string; call?: string; tool?: string; turn?: string | null } = {}): HookEvent => {
  const turn = o.turn === null ? undefined : o.turn
  const payload = { ...(o.tool ? { tool_name: o.tool } : {}), ...(o.call ? { tool_use_id: o.call } : {}), ...(turn ? { turn_id: turn } : {}), ...(o.agent ? { agent_id: o.agent } : {}) }
  return { sessionId: SID, event: event as HookEvent['event'], ...(o.tool ? { toolName: o.tool } : {}), ...(o.agent ? { agentId: o.agent } : {}), payload, ts: ++clock }
}

const win = { webContents: { send: () => {} }, isDestroyed: () => false }
/** The session's terminal draws something, as the app's one output pipeline sends it. */
const draw = (): void => { emitSessionOutput(win, SID, 'x') }
const later = (ms = QUESTION_READ_DELAY_MS + 50): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
/** Draws, then lets the read that follows happen. */
const drawn = async (): Promise<void> => { draw(); await later() }

function session(facts: AttentionFacts) {
  let reading: ScreenQuestionReading | null = null
  let reads = 0
  let mark = false
  let slow = 0
  let busy = false
  const opts = {
    assistantOf: () => facts,
    push: (_s: string, on: boolean) => { mark = on },
    readScreen: async () => {
      reads++
      if (busy) draw()
      const seen = reading
      if (slow) await new Promise((r) => setTimeout(r, slow))
      return seen
    },
    setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>,
    clearTimer: () => {},
  }
  return {
    send: (...events: HookEvent[]) => { for (const e of events) routeAttentionEvent(e, opts) },
    shows: (r: ScreenQuestionReading | null) => { reading = r },
    /** Each read from now on takes this long (a far machine). */
    takes: (ms: number) => { slow = ms },
    /** The terminal draws during every read from now on. */
    drawsWhileRead: () => { busy = true },
    reads: () => reads,
    marked: () => mark,
    key: (data = '1') => questionScreenKey(SID, data),
  }
}

const ASSISTANTS: Array<[name: string, facts: AttentionFacts, turn: string | null]> = [
  ['Claude Code', new ClaudeProvider(), null],
  ['Codex', new CodexProvider(), TURN],
]

beforeEach(() => { vi.useFakeTimers(); clock = 0 })
afterEach(() => { _resetAttentionSourceForTest(); vi.useRealTimers() })

describe.each(ASSISTANTS)('a question ends once the screen no longer shows it: %s', (_name, facts, turn) => {
  const asks = (call: string, agent?: string): HookEvent[] => [
    ev('PreToolUse', { agent, tool: 'Bash', call, turn }),
    ev('PermissionRequest', { agent, tool: 'Bash', turn }),
  ]

  it('an approved command still running: the mark goes with the question, not with the command', async () => {
    const s = session(facts)
    s.send(...asks('c1'))
    s.shows(Q)
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(GONE)
    s.key('\r')
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('the question is read once when it comes, and then only after a key or an event, at the next output', async () => {
    const s = session(facts)
    await drawn()
    s.key()
    await drawn()
    expect(s.reads()).toBe(0)
    s.shows(Q)
    s.send(...asks('c1'))
    await later()
    expect(s.reads(), 'read when it comes, whether or not more is drawn').toBe(1)
    await drawn()
    await drawn()
    expect(s.reads(), 'nothing can have ended it').toBe(1)
    s.key()
    await later(5_000)
    expect(s.reads(), 'a key alone reads nothing: the next output does').toBe(1)
    for (let i = 0; i < 4; i++) { draw(); await later(100) }
    await later()
    expect(s.reads(), 'at most one read in 500 ms').toBe(2)
    await drawn()
    expect(s.reads(), 'the screen said: a question').toBe(2)
  })

  it('a screen that has not yet shown the question ends nothing', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1'))
    await drawn()
    s.key()
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(Q)
    await drawn()
    s.shows(GONE)
    s.key()
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('an event that names no answer brings a read: another agent\'s, a Stop with an agent still at work, a SubagentStop', async () => {
    for (const event of [ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }), ev('SubagentStop', { agent: 'a2' }), { ...ev('Stop', { turn }), payload: { background_tasks: [{ type: 'workflow' }] } }]) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.shows(Q)
      s.send(...asks('c1', 'a1'))
      await drawn()
      s.shows(GONE)
      s.send(event)
      await drawn()
      expect(s.marked(), event.event).toBe(false)
    }
  })

  it('with two questions, one screen without one may be the moment between them: one more reading, on its own, ends them', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    await drawn()
    s.shows(GONE)
    s.key()
    draw()
    await later()
    expect(s.marked(), 'one screen without a question').toBe(true)
    const reads = s.reads()
    await later()
    expect(s.marked(), 'a second one, with nothing new drawn').toBe(false)
    expect(s.reads()).toBe(reads + 1)
  })

  it('the second question shows after the first is answered: the mark stands, and goes when it is answered too', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    await drawn()
    s.shows(GONE)
    s.key()
    await drawn()
    s.shows(Q)
    await drawn()
    expect(s.marked()).toBe(true)
    const reads = s.reads()
    await later(5_000)
    expect(s.reads(), 'one more reading, not a timer that repeats').toBe(reads)
    s.shows(GONE)
    s.key()
    await drawn()
    await later()
    expect(s.marked()).toBe(false)
  })

  it('three questions answered one after the other: the mark stands at the second and the third, and goes with the last', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'), ...asks('c3', 'a3'))
    await drawn()
    for (const next of ['the second', 'the third']) {
      // The one answered leaves the screen before the next is drawn.
      s.shows(GONE)
      s.key('\r')
      await drawn()
      s.shows(Q)
      await drawn()
      expect(s.marked(), next).toBe(true)
    }
    s.shows(GONE)
    s.key('\r')
    await drawn()
    await later()
    expect(s.marked()).toBe(false)
  })

  it('a question that comes between the two readings, drawn after the second, is read at the next output', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    await drawn()
    s.shows(GONE)
    s.key('\r')
    await drawn()
    s.send(...asks('c3', 'a3'))
    // The second reading ends the first two: the third is not on the screen yet.
    await later()
    expect(s.marked()).toBe(true)
    s.shows(Q)
    await drawn()
    s.shows(GONE)
    s.key('\r')
    await drawn()
    await later()
    // At its answer, not at the end of a key's own reads.
    expect(s.marked()).toBe(false)
  })

  it('a screen that says neither, and no reading, keep the mark and are read again', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1'))
    await drawn()
    s.shows(NEITHER)
    s.key()
    await drawn()
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(GONE)
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('a screen that says neither is read ten times at most for each key or event, and still ends the question', async () => {
    for (const ms of [20, 200]) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.takes(ms)
      /** The reads in a minute of a screen that draws ten times a second. */
      const minute = async (): Promise<number> => {
        const from = s.reads()
        for (let i = 0; i < 600; i++) { draw(); await later(100) }
        return s.reads() - from
      }
      s.shows(NEITHER)
      s.send(...asks('c1', 'a1'))
      expect(await minute(), `${ms} ms, a question nobody touches`).toBe(10)
      expect(await minute(), `${ms} ms, and then none`).toBe(0)
      s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
      expect(await minute(), `${ms} ms, after an event`).toBe(10)
      // The question is seen, then something else is drawn over it.
      s.shows(Q)
      s.key('\x1b[B')
      await drawn()
      await later()
      s.shows(NEITHER)
      s.key('\x0f')
      expect(await minute(), `${ms} ms, after a key`).toBe(10)
      expect(s.marked()).toBe(true)
      s.shows(GONE)
      s.key('\r')
      await drawn()
      await later()
      expect(s.marked()).toBe(false)
    }
  })

  it('a screen that gives no reading is read ten times at most for each key or event, also while it keeps drawing', async () => {
    const s = session(facts)
    /** The reads in a minute of a screen that draws ten times a second. */
    const minute = async (): Promise<number> => {
      const from = s.reads()
      for (let i = 0; i < 600; i++) { draw(); await later(100) }
      return s.reads() - from
    }
    s.shows(null)
    s.send(...asks('c1', 'a1'))
    expect(await minute(), 'a question nobody touches').toBe(10)
    expect(await minute(), 'and then none').toBe(0)
    s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
    expect(await minute(), 'after an event').toBe(10)
    s.key('\x0f')
    expect(await minute(), 'after a key').toBe(10)
    expect(s.marked()).toBe(true)
    // The screen can be read again: a key finds the question, the next one its answer.
    s.shows(Q)
    s.key('\x1b[B')
    await drawn()
    s.shows(GONE)
    s.key('\r')
    await drawn()
    await later()
    expect(s.marked()).toBe(false)
  })

  it('a read that gave nothing after the answer is asked again, with nothing more drawn', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1'))
    await drawn()
    s.shows(null)
    s.key('\r')
    draw()
    await later()
    s.shows(GONE)
    await later(2_000)
    expect(s.marked()).toBe(false)
  })

  it('a session whose screen gives no reading keeps the rule of its events, and is not read for ever', async () => {
    const s = session(facts)
    s.send(...asks('c1'))
    await later(60_000)
    const reads = s.reads()
    expect(reads).toBeLessThanOrEqual(8)
    await later(60_000)
    expect(s.reads()).toBe(reads)
    expect(s.marked()).toBe(true)
  })

  it('once the screen has ended the last question, a key brings no reading', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1'))
    await drawn()
    s.shows(GONE)
    s.key('\r')
    await drawn()
    expect(s.marked()).toBe(false)
    const reads = s.reads()
    for (let i = 0; i < 10; i++) { s.key(); await drawn() }
    expect(s.reads()).toBe(reads)
  })

  it('something drawn while the screen is read is read in turn, also where that read still showed the question', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'))
    await drawn()
    s.takes(200)
    s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
    draw()
    await later(600)
    // The read is out, and shows the question; the answered screen is drawn meanwhile.
    s.shows(GONE)
    draw()
    await later(2_000)
    expect(s.marked()).toBe(false)
  })

  it('a reading asked before a question came does not count as having shown it', async () => {
    const s = session(facts)
    s.takes(200)
    s.shows(Q)
    s.send(...asks('c1', 'a1'))
    await later(600)
    // The first one's read is out; the second comes, and the first one's call ends.
    s.send(...asks('c2', 'a2'), ev('PostToolUse', { agent: 'a1', tool: 'Bash', call: 'c1', turn }))
    s.shows(GONE)
    await later(5_000)
    expect(s.marked(), 'the second one has not been on the screen').toBe(true)
  })

  it('a screen that keeps drawing while it is read brings one more read for each key or event, not one after every read', async () => {
    for (const ms of [20, 100, 200]) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.takes(ms)
      s.drawsWhileRead()
      s.shows(Q)
      s.send(...asks('c1', 'a1'))
      /** The reads in a minute of a screen that draws ten times a second. */
      const minute = async (): Promise<number> => {
        const from = s.reads()
        for (let i = 0; i < 600; i++) { draw(); await later(100) }
        return s.reads() - from
      }
      expect(await minute(), `${ms} ms, a question nobody touches`).toBe(2)
      s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
      expect(await minute(), `${ms} ms, after an event`).toBe(2)
      // A key brings its reads of the next two seconds, then the one more.
      s.key('\x1b[B')
      expect(await minute(), `${ms} ms, after a key`).toBeLessThanOrEqual(6)
      expect(await minute(), `${ms} ms, and then none`).toBe(0)
      expect(s.marked()).toBe(true)
    }
  })

  it('a key gives that one more read again: an answer drawn during a later read is read', async () => {
    const s = session(facts)
    s.takes(200)
    s.shows(Q)
    s.send(...asks('c1'))
    await later(600)
    // Drawn during the first read: the one more, and it is used up.
    draw()
    await later(2_000)
    s.key('\x1b[B')
    await later(2_500)
    draw()
    await later(600)
    // This read is out and shows the question; the answered screen is drawn meanwhile.
    s.shows(GONE)
    draw()
    await later(1_000)
    expect(s.marked()).toBe(false)
  })

  it('the reads a key brings do not use up that one more: an answer drawn during the last of them is read', async () => {
    const s = session(facts)
    s.takes(400)
    s.shows(Q)
    s.send(...asks('c1'))
    /** The terminal draws ten times a second, for so long. */
    const busy = async (ms: number): Promise<void> => { for (let t = 0; t < ms; t += 100) { draw(); await later(100) } }
    await busy(3_000)
    const before = s.reads()
    s.key('\r')
    for (let i = 0; i < 50 && s.reads() < before + 3; i++) await busy(100)
    expect(s.reads(), 'the third read after the key is out').toBe(before + 3)
    // It shows the question; the answered screen is drawn while it is out.
    s.shows(GONE)
    await busy(3_000)
    expect(s.marked()).toBe(false)
  })

  it('an event that comes while the screen is being read is followed by a read at the next output', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1', 'a1'))
    await drawn()
    s.takes(200)
    s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
    draw()
    await later(600)
    s.send(ev('PostToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
    await later(200)
    s.shows(GONE)
    draw()
    await later(1_000)
    expect(s.marked()).toBe(false)
  })

  it('for two seconds after a key a screen still showing the question is read again at the next output, and no longer', async () => {
    for (const [wait, stays] of [[0, false], [2_500, true]] as const) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.shows(Q)
      s.send(...asks('c1'))
      await drawn()
      s.key('\r')
      await later(wait)
      // The key's answer is not on the screen yet (a slow link).
      await drawn()
      s.shows(GONE)
      await drawn()
      expect(s.marked(), `${wait} ms after the key`).toBe(stays)
    }
  })

  it('a question never seen is read ten times at most, also on a screen that draws while it is read', async () => {
    const s = session(facts)
    s.takes(200)
    s.shows(GONE)
    s.send(...asks('c1'))
    for (let i = 0; i < 200; i++) { draw(); await later(100) }
    expect(s.reads()).toBe(10)
    expect(s.marked()).toBe(true)
    s.send(ev('SubagentStop', { agent: 'a9' }))
    draw()
    await later(1_000)
    expect(s.reads(), 'something else happened').toBe(11)
  })

  it('the run ending takes its watch with it', async () => {
    const s = session(facts)
    s.shows(Q)
    s.send(...asks('c1'))
    await drawn()
    walkCleanup(new Proxy({}, { get: () => () => {} }) as never, SID)
    s.key()
    await drawn()
    expect(s.reads()).toBe(1)
  })
})

// #861: a question answered before any read showed it (Esc in its first half
// second) is read for on its own after that key, so it does not stand until the
// approved command ends, or for ever.
describe.each(ASSISTANTS)('a key while a question has not been seen on the screen: %s', (_name, facts, turn) => {
  const asks = (call: string, agent?: string): HookEvent[] => [
    ev('PreToolUse', { agent, tool: 'Bash', call, turn }),
    ev('PermissionRequest', { agent, tool: 'Bash', turn }),
  ]

  it('Esc 300 ms after the question: the screen is read on its own, and the mark goes within about 3.5 s', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1'))
    await later(300)
    s.key('\x1b')
    await later(3_200)
    expect(s.marked()).toBe(false)
    expect(s.reads()).toBeLessThanOrEqual(6)
    const reads = s.reads()
    await later(10_000)
    expect(s.reads()).toBe(reads)
  })

  it('a key typed just as the question comes, the question drawn a second later: the mark stays, and the usual rule holds', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1'))
    s.key('y')
    await later(1_000)
    s.shows(Q)
    await later(1_000)
    const reads = s.reads()
    await later(5_000)
    expect(s.marked()).toBe(true)
    expect(s.reads(), 'seen: no more reads on their own').toBe(reads)
    s.shows(GONE)
    s.key('\r')
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('a reading that says nothing (a hidden tab with no helper) or neither keeps the mark, after six reads and no more', async () => {
    for (const says of [null, NEITHER]) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.shows(says)
      s.send(...asks('c1'))
      await later(400)
      s.key('y')
      await later(60_000)
      expect(s.marked(), JSON.stringify(says)).toBe(true)
      expect(s.reads(), JSON.stringify(says)).toBe(6)
    }
  })

  it('a later key starts those reads again', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1'))
    s.key('y')
    await later(2_500)
    s.key('y')
    await later(2_000)
    expect(s.marked()).toBe(true)
    s.shows(Q)
    await later(1_500)
    expect(s.marked()).toBe(true)
  })

  it('a question asked after the key is not ended by that key\'s reads', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1', 'a1'))
    s.key('\r')
    await later(1_000)
    s.send(...asks('c2', 'a2'))
    await later(3_000)
    expect(s.marked()).toBe(true)
    s.send(ev('PostToolUse', { agent: 'a2', tool: 'Bash', call: 'c2', turn }))
    expect(s.marked(), 'only the first one had ended').toBe(false)
  })

  it('two questions answered before any read showed either both end with those reads', async () => {
    const s = session(facts)
    s.shows(GONE)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    s.key('\r')
    s.key('\r')
    await later(3_600)
    expect(s.marked()).toBe(false)
  })

  it('a reading asked before the key says nothing of a question raised since: that key\'s reads go on', async () => {
    const s = session(facts)
    s.takes(200)
    s.shows(Q)
    s.send(...asks('c1', 'a1'))
    await later(600)
    // The first one's read is out; the second comes and is answered before it is ever drawn.
    s.send(...asks('c2', 'a2'))
    s.key('\x1b')
    s.shows(GONE)
    await later(8_000)
    expect(s.marked()).toBe(false)
  })

  it('a key that comes while the last of those reads is out has its own reads', async () => {
    const s = session(facts)
    s.takes(50)
    s.shows(GONE)
    s.send(...asks('c1'))
    await later(400)
    s.key('y')
    // The sixth read after that key is out now.
    await later(2_870)
    s.key('y')
    await later(60)
    expect(s.marked()).toBe(true)
    s.shows(Q)
    await later(5_000)
    expect(s.marked()).toBe(true)
  })

  it('on a slow link the reads after a key stop once three seconds have passed', async () => {
    const s = session(facts)
    s.takes(2_000)
    s.shows(GONE)
    s.send(...asks('c1'))
    s.key('\x1b')
    await later(12_000)
    expect(s.marked()).toBe(false)
    expect(s.reads()).toBe(2)
  })
})

describe('a focus report is no key', () => {
  it('leaves the watch as it was', async () => {
    const s = session(new ClaudeProvider())
    s.shows(Q)
    s.send(ev('PermissionRequest', { tool: 'Bash' }))
    await drawn()
    s.key('\x1b[I')
    s.key('\x1b[O')
    await drawn()
    expect(s.reads()).toBe(1)
  })
})

describe('each package reads its own screen', () => {
  const row = (text: string) => ({ text, typed: text })
  const G = String.fromCharCode(0x203a)
  const D = String.fromCharCode(0xb7)
  const COMPOSER = [`${G} Explain this codebase`, '', `  gpt-6-astra medium ${D} /work/project`]
  const APPROVAL = ['  Would you like to run the following command?', '  $ rm x', `${G} 1. Yes, proceed (y)`, '  2. No, and tell Codex what to do differently (esc)', '  Press enter to confirm or esc to cancel']
  const FOLDER = ['  Folder access', '  /work/project', `${G} 1. Open restricted`, '  2. Quit', `  enter continue ${D} esc back`]

  it('Codex, on the screen it reads for the run', async () => {
    const codex = new CodexProvider()
    const screen = codex.runScreen
    screen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })
    const read = async (rows: string[]): Promise<ScreenQuestionReading | null> => {
      screen.feed(SID, '\x1b[2J\x1b[H' + rows.join('\r\n'))
      const got = screen.readQuestion!(SID)
      await vi.advanceTimersByTimeAsync(10)
      return got
    }
    expect(await read(APPROVAL)).toEqual({ shows: 'question' })
    expect(await read(COMPOSER)).toEqual({ shows: 'none', composer: true })
    // A reply that quotes the words of a question, over a prompt that takes keys: the composer is on screen.
    expect(await read(['  Would you like to run the following command?', '', ...COMPOSER])).toEqual({ shows: 'question', composer: true })
    // #880: a prompt row with no footer under it is no composer to go by here either.
    expect(await read(['  Would you like to run the following command?', '', COMPOSER[0]])).toEqual({ shows: 'question' })
    expect(await read(FOLDER)).toEqual({ shows: 'question', unhooked: true })
    // #880: a composer on its footer is a composer, whatever stands under the footer: no question.
    expect(await read([...COMPOSER, '  a row under it', '  and another'])).toEqual({ shows: 'none', composer: true })
    expect(await read(['just some text'])).toEqual({ shows: null })
    screen.close(SID)
    expect(await screen.readQuestion!(SID)).toBeNull()
  })

  const held = (rows: Array<{ text: string; typed: string }>, cut = false) => async () => ({ cols: 120, rows: rows.length, cut, title: null, lines: rows })

  it('Claude Code, on the holder\'s screen where a helper holds the run', async () => {
    const screen = new ClaudeProvider().runScreen!
    expect(await screen.readQuestion!(SID, held(screens.TOOL_QUESTION))).toEqual({ shows: 'question' })
    expect(await screen.readQuestion!(SID, held(screens.READY))).toEqual({ shows: 'none', composer: true })
    expect(await screen.readQuestion!(SID, held([row('nothing of it')]))).toEqual({ shows: null })
    expect(await screen.readQuestion!(SID, held(screens.READY, true))).toBeNull()
    expect(await screen.readQuestion!(SID, async () => { throw new Error('gone') })).toBeNull()
  })

  it('Claude Code, else on the session\'s own terminal view, asked as its other reads are', async () => {
    const screen = new ClaudeProvider().runScreen!
    let answer: { ok: boolean; reason?: string } | null = null
    const asked: string[] = []
    setClaudeMarkerSender((ask) => {
      asked.push(ask.mode)
      if (!answer) return false
      const reply = answer
      queueMicrotask(() => resolveClaudeMarkerAnswer({ requestId: ask.requestId, ...reply }))
      return true
    })
    try {
      answer = { ok: true }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: 'none', composer: true })
      answer = { ok: false, reason: 'not at the prompt (why: blocking-words (20 rows read, 0 under the prompt box))' }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: 'question' })
      // Rows under the prompt box tell that one is drawn (#871), so the words are a draft's or a hint's.
      answer = { ok: false, reason: 'not at the prompt (why: blocking-words (20 rows read, 2 under the prompt box))' }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: 'question', composer: true })
      answer = { ok: false, reason: 'not at the prompt (why: no-prompt-box (20 rows read, 0 under the prompt box))' }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: null })
      answer = { ok: false, reason: 'not at the prompt (why: no-rows (0 rows read, 0 under the prompt box))' }
      expect(await screen.readQuestion!(SID)).toBeNull()
      answer = null
      expect(await screen.readQuestion!(SID)).toBeNull()
      expect(new Set(asked)).toEqual(new Set(['read']))
    } finally { setClaudeMarkerSender(null) }
  })
})

describe('the app\'s wiring', () => {
  it('a new run of a CLI that asks before its hooks is read at its output until its composer is seen', async () => {
    const codex = new CodexProvider()
    let mark = false
    let reads = 0
    startAttentionSource({
      assistantOf: () => codex,
      push: (_s, on) => { mark = on },
      readScreen: async (id) => { reads++; return codex.runScreen.readQuestion!(id) },
      screenRuns: (sink) => codex.runScreen.onRun!(sink),
    })
    const G = String.fromCharCode(0x203a)
    const D = String.fromCharCode(0xb7)
    const show = async (rows: string[]): Promise<void> => {
      emitSessionOutput(win, SID, '\x1b[2J\x1b[H' + rows.join('\r\n'), { screen: codex.runScreen })
      await later(2_000)
    }
    const open = (): void => codex.runScreen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })
    open()
    await show(['  Folder access', '  /work/project', `${G} 1. Open restricted`, '  2. Quit', `  enter continue ${D} esc back`])
    expect(mark).toBe(true)
    await show([`${G} Explain this codebase`, '', `  gpt-6-astra medium ${D} /work/project`])
    expect(mark).toBe(false)
    const n = reads
    questionScreenKey(SID, 'h')
    await show([`${G} Explain this codebase`, '', `  gpt-6-astra medium ${D} /work/project`])
    expect(reads, 'nothing more is read after the composer, keys or not').toBe(n)
    codex.runScreen.close(SID)
  })

  // Codex draws its start screen (its header, then "loading", the folder or what it resumes) before its questions, and
  // the screen under it is no composer yet: the run's start stays watched until a composer is seen.
  const G = String.fromCharCode(0x203a)
  const D = String.fromCharCode(0xb7)
  const DIM = (words: string): string => `${G} \x1b[2m${words}\x1b[22m`
  const header = (second: string): string[] => ['', '  >_ OpenAI Codex (v0.179.0)', `     ${second}`, '', '', DIM('Ask Codex to do anything'), '', '  ? for shortcuts']
  const START: Array<[string, string[]]> = [
    ['"loading"', header('loading')],
    ['the folder, its placeholder dim', header('~\\demo')],
    [`"Resuming session${String.fromCharCode(0x2026)}"`, header(`Resuming session${String.fromCharCode(0x2026)}`)],
    ['"Waiting for startup"', ['  >_ OpenAI Codex (v0.179.0)', '     loading', '', `${G} first line`, '', `  Waiting for startup  ${D} esc cancel`]],
  ]
  // "Resume paused goal?": Codex centres it over the prompt and its footer (72 columns at most, here from column 29 of 130).
  const goal = ['Resume paused goal?', 'Goal: keep the change small', '', `${G} 1. Resume goal   Mark it active and continue when idle`, '  2. Leave paused  Keep it paused; use /goal resume later', '', `enter select ${D} esc back`]
  const ASKS: Array<[string, string[]]> = [
    ['the folder question', ['  Folder access', '  /work/project', `${G} 1. Open restricted`, '  2. Quit', `  enter continue ${D} esc back`]],
    ['"Resume paused goal?"', [...goal.map((row) => (row ? ' '.repeat(29) + row : '')), '', DIM('Ask Codex to do anything'), '', `  gpt-6-astra medium ${D} /work/project`]],
  ]
  it.each(START.flatMap(([start, rows]) => ASKS.map(([ask, question]) => [start, ask, rows, question] as const)))(
    'the start screen %s shown for longer than the read delay, then %s: Needs you comes', async (_start, _ask, rows, question) => {
      const codex = new CodexProvider()
      let mark = false
      startAttentionSource({
        assistantOf: () => codex,
        push: (_s, on) => { mark = on },
        readScreen: async (id) => codex.runScreen.readQuestion!(id),
        screenRuns: (sink) => codex.runScreen.onRun!(sink),
      })
      const show = async (lines: readonly string[]): Promise<void> => {
        emitSessionOutput(win, SID, '\x1b[2J\x1b[H' + lines.join('\r\n'), { screen: codex.runScreen })
        await later(2_000)
      }
      codex.runScreen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })
      await show(rows)
      expect(mark, 'the start screen alone raises nothing').toBe(false)
      await show(question)
      expect(mark).toBe(true)
      codex.runScreen.close(SID)
    })

  it('a new run is still read at its output while its screen gives no reading', async () => {
    let reads = 0
    let runs!: (sessionId: string, open: boolean) => void
    startAttentionSource({
      assistantOf: () => new CodexProvider(),
      push: () => {},
      readScreen: async () => { reads++; return null },
      screenRuns: (sink) => { runs = sink },
    })
    runs(SID, true)
    for (let i = 0; i < 600; i++) { draw(); await later(100) }
    expect(reads).toBeGreaterThan(50)
    runs(SID, false)
  })

  it('a new run whose composer is seen at once is not read again for the keys of its first prompt', async () => {
    const codex = new CodexProvider()
    let reads = 0
    startAttentionSource({
      assistantOf: () => codex,
      push: () => {},
      readScreen: async (id) => { reads++; return codex.runScreen.readQuestion!(id) },
      screenRuns: (sink) => codex.runScreen.onRun!(sink),
    })
    const show = async (): Promise<void> => {
      emitSessionOutput(win, SID, '\x1b[2J\x1b[H' + [`${String.fromCharCode(0x203a)} Explain this codebase`, '', `  gpt-6-astra medium ${String.fromCharCode(0xb7)} /work/project`].join('\r\n'), { screen: codex.runScreen })
      await later(2_000)
    }
    codex.runScreen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })
    await show()
    const n = reads
    for (let i = 0; i < 10; i++) { questionScreenKey(SID, 'h'); await show() }
    expect(reads).toBe(n)
    codex.runScreen.close(SID)
  })
})

// The way round the guide gives for a mark left by a permission decided with no
// question shown: a key that does nothing else in either CLI. A letter could
// answer a question, so it says when.
describe('the way round the guide gives for a mark with no question on the screen', () => {
  it('is a letter typed and deleted, with no question up, and names no key that leaves the session', () => {
    const known = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
    expect(known).toContain('Workaround: with no question on the screen, type a letter in the tab and delete it; the mark goes a few seconds later.')
    expect(known).not.toMatch(/left arrow/i)
  })
})

describe('the reads in a row that gave no screen', () => {
  it('are counted again from a reading that says something of the question', async () => {
    const replies: Array<ScreenQuestionReading | null> = [...Array<null>(9).fill(null), Q, ...Array<null>(9).fill(null), GONE]
    let reads = 0
    watchQuestionScreen(SID, { read: async () => { reads++; return replies.shift() ?? null }, asOf: () => 0, unseen: () => false, apply: () => 'again' })
    for (let i = 0; i < 60; i++) await drawn()
    // Nine that gave nothing, one that said something, nine more, one more, and then ten before it is left alone.
    expect([reads, replies.length]).toEqual([30, 0])
  })
})

// #871: a session this app did not start (taken over after an update or a crash, or attached to on another machine) may
// stand at a question that no event of this run will tell of. Its screen is read for one.
describe.each(ASSISTANTS)('a session this app did not start: %s', (_name, facts, turn) => {
  const closed = (): void => { walkCleanup(new Proxy({}, { get: () => () => {} }) as never, SID) }
  function kept() {
    let reading: ScreenQuestionReading | null = null
    let reads = 0
    let mark = false
    let raised = 0
    let slow = 0
    let runs: (sessionId: string, open: boolean) => void = () => {}
    const opts = {
      assistantOf: () => facts,
      push: (_s: string, on: boolean) => { if (on) raised++; mark = on },
      readScreen: async () => {
        reads++
        const seen = reading
        if (slow) await new Promise((r) => setTimeout(r, slow))
        return seen
      },
      screenRuns: (sink: (sessionId: string, open: boolean) => void) => { runs = sink },
      setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimer: () => {},
    }
    // What an earlier case held for this tab is let go of, so each case stands on its own holds.
    closed()
    openSession(SID)
    startAttentionSource(opts)
    return {
      send: (...events: HookEvent[]) => { for (const e of events) routeAttentionEvent(e, opts) },
      shows: (r: ScreenQuestionReading | null) => { reading = r },
      takes: (ms: number) => { slow = ms },
      run: (open: boolean) => runs(SID, open),
      reads: () => reads,
      marked: () => mark,
      raised: () => raised,
      key: () => questionScreenKey(SID, '\r'),
    }
  }
  const call = (event: string): HookEvent => ev(event, { tool: 'Bash', call: 'c1', turn })
  const asked = (): HookEvent[] => [call('PreToolUse'), ev('PermissionRequest', { tool: 'Bash', turn })]

  it('a question on its screen raises Needs you once; the screen alone ends it, not a hook event', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    await drawn()
    await drawn()
    expect(s.marked()).toBe(true)
    expect(s.raised()).toBe(1)
    // Events of the run, none of them of this question.
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c9', turn }), ev('PostToolUse', { tool: 'Bash', call: 'c9', turn }), ev('Stop', { turn }))
    expect(s.marked()).toBe(true)
    s.shows(GONE)
    s.key()
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('the same question told by an event its holder queued is kept once, whichever of the two comes first', async () => {
    for (const eventFirst of [true, false]) {
      const s = kept()
      s.shows(Q)
      if (eventFirst) s.send(...asked())
      watchKeptScreen(SID)
      await drawn()
      if (!eventFirst) s.send(...asked())
      await drawn()
      expect(s.marked(), String(eventFirst)).toBe(true)
      // One question, the event's: none is left beside it from the screen.
      expect(pendingQuestions.get(SID)?.map((q) => q.kind), String(eventFirst)).toEqual(['approval'])
      // The mark is sent once where the event tells of it first; where the screen does, the event sends the same state again.
      expect(s.raised(), String(eventFirst)).toBe(eventFirst ? 1 : 2)
      _resetAttentionSourceForTest()
    }
  })

  it('a tab closed while its screen still says nothing leaves no watch', async () => {
    const s = kept()
    s.shows(NEITHER)
    watchKeptScreen(SID)
    await drawn()
    expect(s.reads()).toBe(1)
    closed()
    s.shows(Q)
    await drawn()
    s.key()
    await drawn()
    expect([s.reads(), s.marked()]).toEqual([1, false])
  })

  it('a tab closed while the question is up leaves no watch and no mark', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    expect(s.marked()).toBe(true)
    closed()
    expect(pushAttention).toHaveBeenLastCalledWith(SID, false)
    expect(pendingQuestions.has(SID)).toBe(false)
    const n = s.reads()
    await drawn()
    s.key()
    await drawn()
    expect(s.reads()).toBe(n)
  })

  it('a tab closed before its screen is asked for gets no watch', async () => {
    const s = kept()
    markTabClosed(SID)
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    expect([s.reads(), s.marked()]).toEqual([0, false])
  })

  it('a session that draws nothing after it is asked for is read all the same', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await later()
    expect([s.reads(), s.marked()]).toEqual([1, true])
  })

  it('at its prompt it is read once and left alone', async () => {
    const s = kept()
    s.shows(GONE)
    watchKeptScreen(SID)
    await drawn()
    s.key()
    await drawn()
    await drawn()
    expect([s.reads(), s.marked()]).toEqual([1, false])
  })

  it.each([['says nothing', NEITHER], ['gives no reading', null]] as const)('a screen that %s raises nothing, and is read a few times and then left alone', async (_how, reading) => {
    const s = kept()
    s.shows(reading)
    watchKeptScreen(SID)
    for (let i = 0; i < 40; i++) await drawn()
    expect([s.reads(), s.marked()]).toEqual([10, false])
  })

  // A Codex take-over and a tab that attaches both open the run's screen first, and only then ask for it to be read as kept.
  it('a run\'s own start watch, opened before, gives way to it', async () => {
    const s = kept()
    s.shows(Q)
    s.run(true)
    watchKeptScreen(SID)
    await drawn()
    await drawn()
    expect([s.marked(), s.raised()]).toEqual([true, 1])
    s.run(false)
    expect(s.marked()).toBe(false)
  })

  it('a session this app starts is not touched: a question on a new run\'s screen is still its hooks\' to tell', async () => {
    const s = kept()
    s.shows(Q)
    s.run(true)
    await drawn()
    await drawn()
    expect(s.marked()).toBe(false)
    s.run(false)
  })

  // However the session draws, its screen is not read for as long as nobody is there: a reading that says neither counts, and a
  // question the screen has shown waits for a key or an event.
  const forty = async (): Promise<void> => { for (let i = 0; i < 40; i++) await drawn() }

  it('after its screen raised a question, a screen that says neither is read only when a key asks, ten times at most', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    s.shows(NEITHER)
    await forty()
    expect([s.reads(), s.marked()], 'nothing can have ended it').toEqual([1, true])
    s.key()
    await forty()
    expect([s.reads(), s.marked()]).toEqual([11, true])
  })

  it('with a hook\'s question open, a screen that says neither is read as in any session: ten times, then left alone', async () => {
    for (const eventFirst of [true, false]) {
      const s = kept()
      s.shows(NEITHER)
      if (eventFirst) s.send(...asked())
      watchKeptScreen(SID)
      if (!eventFirst) s.send(...asked())
      await forty()
      expect([s.reads(), s.marked()], String(eventFirst)).toEqual([10, true])
      _resetAttentionSourceForTest()
    }
  })

  it('a question that stands on its screen is read once, until a key or an event', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await forty()
    expect([s.reads(), s.marked()]).toEqual([1, true])
    s.send(call('PostToolUse'))
    await forty()
    expect([s.reads(), s.marked()]).toEqual([2, true])
    s.key()
    await later(3_000)
    await forty()
    expect([s.reads(), s.marked()]).toEqual([3, true])
  })

  it('a mark its screen raised goes once the question does, after reads that gave no screen', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    s.shows(null)
    for (let i = 0; i < 12; i++) await drawn()
    s.shows(GONE)
    for (let i = 0; i < 10; i++) await drawn()
    s.send(call('PostToolUse'))
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('once a hook has told of a question, the screen raises none of its own: not from a reading asked before the answer, nor later', async () => {
    for (const eventFirst of [true, false]) {
      const s = kept()
      s.takes(300)
      s.shows(Q)
      if (eventFirst) s.send(...asked())
      watchKeptScreen(SID)
      draw()
      await later(QUESTION_READ_DELAY_MS)
      expect(s.reads(), String(eventFirst)).toBe(1)
      if (!eventFirst) s.send(...asked())
      s.send(call('PostToolUse'))
      expect(s.marked(), String(eventFirst)).toBe(false)
      await later()
      await drawn()
      expect([s.marked(), pendingQuestions.has(SID)], String(eventFirst)).toEqual([false, false])
      _resetAttentionSourceForTest()
    }
  })

  // A holder that comes late over a slow link can hand over the request and its answer in one go, before the next reading.
  it('an event that tells of the question takes the screen\'s place at once: its answer ends the mark, whatever is read next', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(NEITHER)
    s.send(...asked(), call('PostToolUse'))
    await drawn()
    expect([s.marked(), pendingQuestions.has(SID)]).toEqual([false, false])
  })

  it('an event reads the screen for a mark of the screen\'s own, drawn before the event or after it', async () => {
    const s = kept()
    s.shows(Q)
    watchKeptScreen(SID)
    await drawn()
    s.shows(GONE)
    // The event ends nothing by itself, and no more is drawn after it.
    s.send(ev('Stop', { turn }))
    expect(s.marked()).toBe(true)
    await later()
    expect(s.marked()).toBe(false)
  })
})

// #871: the same, through each package's own reading of a screen. A reply that only quotes the words of a question, above a
// prompt that takes keys, is no question: the CLI's own questions take its prompt's place.
describe('a session this app did not start, its screen read by its package', () => {
  const G = String.fromCharCode(0x203a)
  const D = String.fromCharCode(0xb7)
  const BULLET = String.fromCharCode(0x2022)
  const CODEX_FOOTER = `  gpt-6-astra medium ${D} /work/project`
  const codexReply = (quoted: string): string[] => [`${G} what did you do`, '', `${BULLET} Here is what I found.`, quoted, '', `${G} Explain this codebase`, '', CODEX_FOOTER]
  /** Each phrase the typing rule reads as a question, as a row of a reply. */
  const CODEX_PHRASES = [
    '  Do you trust the contents of this directory?',
    '  Trust this folder?',
    '  Press enter to continue',
    '  Press enter to confirm or esc to go back',
    '  Would you like to run the following command?',
    '  Would you like to send input to the existing terminal?',
    '  Do you want to approve network access?',
    '  Would you like to grant these permissions?',
    '  Would you like to make the following edits?',
    '  The deploy step needs your approval before it runs.',
    '  Hooks need review',
    '  1 hook needs review before it can run',
    '  Press t to trust all',
    '  Enable full access?',
    '  Question 1/1 (1 unanswered)',
    '  enter to submit answer',
    '  Submit with unanswered questions?',
    '  Allow the conductor MCP server to run tool "canvas_render"?',
    '  Set up the Codex agent sandbox',
    '  1. Try new model',
  ]
  const CODEX_COMMAND_APPROVAL = [`${G} remove the stale file`, '', `${BULLET} I will run the command.`, '', '  Would you like to run the following command?', '', '  $ rm stale.txt', '', `${G} 1. Yes, proceed (y)`, '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']
  const CODEX_TOOL_APPROVAL = [`${G} use the canvas`, '', `${BULLET} Calling conductor.canvas_render({"note":"x"})`, '  Field 1/1', '  Allow the conductor MCP server to run tool "canvas_render"?', `  ${G} 1. Allow                   Run the tool and continue.`, '    4. Cancel                  Cancel this tool call', '  enter to submit | esc to cancel']
  const POINTER = String.fromCharCode(0x276f)
  const CLAUDE_PHRASES = [
    '  Is this a project you created or one you trust?',
    '  Yes, I trust this folder',
    '  No, continue without these permissions',
    '  Do you trust the files in this folder?',
    '  No, and tell Claude what to do differently',
    '  WARNING: Loading development channels',
    '  I am using this for local development',
    '  Enter to confirm',
    '  Esc to cancel',
    '  Do you want to proceed?',
    `  ${POINTER} 1. Yes`,
  ]

  function kept(facts: AttentionFacts, read: () => Promise<ScreenQuestionReading | null>) {
    let reads = 0
    let mark = false
    let raised = 0
    walkCleanup(new Proxy({}, { get: () => () => {} }) as never, SID)
    openSession(SID)
    startAttentionSource({
      assistantOf: () => facts,
      push: (_s, on) => { if (on) raised++; mark = on },
      readScreen: async () => { reads++; return read() },
      setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>,
      clearTimer: () => {},
    })
    return { seen: (): [reads: number, marked: boolean, raised: number] => [reads, mark, raised], key: () => questionScreenKey(SID, '\r') }
  }

  /** A Codex run's own screen, fed by its output as the app feeds it. */
  function codex() {
    const provider = new CodexProvider()
    const screen = provider.runScreen
    screen.onRun!(() => {})
    screen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })
    return {
      ...kept(provider, () => screen.readQuestion!(SID)),
      show: async (rows: string[]): Promise<void> => { emitSessionOutput(win, SID, '\x1b[2J\x1b[H' + rows.join('\r\n'), { screen }); await later() },
      end: () => screen.close(SID),
    }
  }

  /** Claude Code's screen, as its holder keeps it. */
  function claude() {
    const provider = new ClaudeProvider()
    let rows = screens.READY
    return {
      ...kept(provider, () => provider.runScreen!.readQuestion!(SID, async () => ({ cols: 120, rows: rows.length, cut: false, title: null, lines: rows }))),
      show: async (next: typeof rows): Promise<void> => { rows = next; await drawn() },
    }
  }

  it.each(CODEX_PHRASES)('Codex: an answer that quotes "%s" above a ready prompt raises nothing and is read once', async (phrase) => {
    const s = codex()
    await s.show(codexReply(phrase))
    watchKeptScreen(SID)
    await s.show(codexReply(phrase))
    s.key()
    await s.show(codexReply(phrase))
    expect(s.seen()).toEqual([1, false, 0])
    s.end()
  })

  // A resumed conversation can be taken over while its tool servers start: the start-up row stands above the composer.
  it('Codex: an answer that quotes the words of a question above its start-up row raises nothing', async () => {
    const s = codex()
    const phrase = '  The deploy step needs your approval before it runs.'
    const starting = [`${G} what did you do`, '', `${BULLET} Here is what I found.`, phrase, '', `${BULLET} Starting MCP servers (0/2)`, '', `${G} Explain this codebase`, '', CODEX_FOOTER]
    await s.show(starting)
    watchKeptScreen(SID)
    await s.show(starting)
    await s.show(codexReply(phrase))
    expect(s.seen().slice(1)).toEqual([false, 0])
    s.end()
  })

  // Taken over at Codex's folder question: once it is answered the tool servers start, for longer than the reads allow.
  it('Codex: the folder question answered, its mark ends at the start-up row, however long the tool servers take', async () => {
    const s = codex()
    await s.show(['  Folder access', '  /work/project', `${G} 1. Open restricted`, '  2. Quit', `  enter continue ${D} esc back`])
    watchKeptScreen(SID)
    await later()
    expect(s.seen().slice(1)).toEqual([true, 1])
    s.key()
    for (let i = 0; i < 12; i++) await s.show([`${BULLET} Starting MCP servers (0/2)`, '', `${G} Explain this codebase`, '', CODEX_FOOTER])
    await s.show(codexReply('Done.'))
    expect(s.seen().slice(1)).toEqual([false, 1])
    s.end()
  })

  it.each([
    ['a turn runs', [`${BULLET} Working (3s ${D} esc to interrupt)`, '', `${G} Explain this codebase`, '', CODEX_FOOTER]],
    ['a draft is wrapped onto two rows', [`${G} a long draft that the pane`, '  wraps onto a second row', '', CODEX_FOOTER]],
  ])('Codex: a quoted phrase above the composer while %s raises nothing', async (_when, under) => {
    const s = codex()
    const reply = [`${G} what did you do`, '', `${BULLET} Here is what I found.`, '  The deploy step needs your approval before it runs.', '', ...under]
    await s.show(reply)
    watchKeptScreen(SID)
    await s.show(reply)
    expect(s.seen().slice(1)).toEqual([false, 0])
    s.end()
  })

  it.each(CLAUDE_PHRASES)('Claude Code: an answer that quotes "%s" above a ready prompt raises nothing and is read once', async (phrase) => {
    const s = claude()
    const reply = [screens.plain(`${BULLET} Here is what I found.`), screens.plain(phrase), screens.plain(''), ...screens.READY]
    await s.show(reply)
    watchKeptScreen(SID)
    await s.show(reply)
    s.key()
    await s.show(reply)
    expect(s.seen()).toEqual([1, false, 0])
  })

  it.each(['press Enter to confirm', 'Esc to cancel'])('Claude Code: a draft left at its prompt that holds "%s" raises nothing: the prompt is on the screen', async (draft) => {
    const s = claude()
    const left = screens.READY.map((row) => (row.text === POINTER ? screens.plain(`${POINTER} ${draft}`) : row))
    await s.show(left)
    watchKeptScreen(SID)
    await s.show(left)
    expect(s.seen().slice(1)).toEqual([false, 0])
  })

  it('Claude Code: a draft with such words and no row under its box raises nothing', async () => {
    const s = claude()
    const box = screens.READY.findIndex((row) => row.text === POINTER)
    const left = [...screens.READY.slice(0, box), screens.plain(`${POINTER} press Enter to confirm`), screens.READY[box + 1]]
    await s.show(left)
    watchKeptScreen(SID)
    await s.show(left)
    expect(s.seen().slice(1)).toEqual([false, 0])
  })

  it.each([['vim\'s normal mode', screens.VIM_NORMAL], ['a footer too tall to read as one', screens.TALL_TAIL]])('Claude Code: a permission answered onto a prompt box in %s ends Needs you', async (_what, after) => {
    const s = claude()
    await s.show(screens.TOOL_QUESTION)
    watchKeptScreen(SID)
    await later()
    expect(s.seen().slice(1)).toEqual([true, 1])
    s.key()
    await s.show(after)
    expect(s.seen().slice(1)).toEqual([false, 1])
  })

  it.each([['a command', CODEX_COMMAND_APPROVAL], ['a tool', CODEX_TOOL_APPROVAL]])('Codex: the approval of %s raises Needs you, and its answer ends it', async (_what, approval) => {
    const s = codex()
    await s.show(approval)
    watchKeptScreen(SID)
    await later()
    expect(s.seen().slice(1)).toEqual([true, 1])
    s.key()
    await s.show(codexReply('Done.'))
    expect(s.seen().slice(1)).toEqual([false, 1])
    s.end()
  })

  it('Claude Code: a permission it asks for raises Needs you, and its answer ends it', async () => {
    const s = claude()
    await s.show(screens.TOOL_QUESTION)
    watchKeptScreen(SID)
    await later()
    expect(s.seen().slice(1)).toEqual([true, 1])
    s.key()
    await s.show(screens.READY)
    expect(s.seen().slice(1)).toEqual([false, 1])
  })
})
