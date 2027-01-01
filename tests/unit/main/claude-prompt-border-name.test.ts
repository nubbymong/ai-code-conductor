// 2.1.3-beta.32, lane L18: the owner's report on beta.31,
// "Another bug cant send a command prompt now". The tab's prompt box was up
// and took keys, but the session's name in its top border was 108 characters,
// past the 80 the screen reading took, so the screen read as no prompt box:
// every prompt button and Announce was refused, and the command bar said a
// question was on the screen, which none was.
//
// Every way the app types into a Claude Code session is driven here against
// the owner's screen (tests/unit/shared/claude-screens.ts
// OWNER_LONG_NAME_TYPED): a prompt button's Send and "Type it only" read on
// the terminal view and on a held tab's holder's screen, an Announce, a
// canvas marker (the renderer's answer and the holder's reading) and the
// clipboard paste's reading. Red with the 80-character bound put back.
//
// Then the refusal itself: a reading that is not a question carries its why
// word beside `prompt-on-screen` (the bar names it), a question is the bare
// reason, and each refusal logs its why word and row counts, never screen
// text.
//
// Over fake ports, as tests/unit/main/claude-dev-channels-gate.test.ts: the
// REAL session input module, the REAL Claude Code run screen behind the
// registry, the REAL marker chain, and the REAL renderer half
// (answerClaudeMarkerAsk reading src/shared/claude-screen.ts) over a fake IPC
// hop.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClaudeMarkerAsk } from '../../../src/shared/types'

const { logs } = vi.hoisted(() => ({ logs: [] as string[] }))

vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_RUN_SCREEN } = await import('../../../src/main/providers/claude/run-screen')
  return { getProvider: () => ({ runScreen: CLAUDE_RUN_SCREEN }) }
})
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: () => false, remoteTabScreen: () => undefined }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { logs.push(m) }, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => null }))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const input = await import('../../../src/main/session-input')
const typing = await import('../../../src/main/canvas/claude-marker-typing')
const { holderMarkerReader } = await import('../../../src/main/providers/claude/run-screen')
const { answerClaudeMarkerAsk, typeAtClaudePrompt, CLAUDE_NOT_AT_PROMPT, CLAUDE_TEXT_IN_PROMPT } = await import('../../../src/renderer/providers/claude/prompt')
const { broadcastPrompt, missedCount } = await import('../../../src/renderer/lib/commandBroadcast')
const { readClaudeScreenWhy } = await import('../../../src/shared/claude-screen')
const S = await import('../shared/claude-screens')

const NB = ' '
const MARKER = 'Approved v2 on the canvas · canvas_version_verdict recorded'
const OWNER = S.OWNER_LONG_NAME_TYPED
/** The owner's screen with the prompt empty: a marker types only there, and so
 *  does a Send, whose Enter would take unsent text along (#880). */
const OWNER_EMPTY: S.Row[] = OWNER.map((r) => (r.text === `❯${NB}${S.OWNER_PROMPT_TEXT}` ? S.plain('❯') : r))

class FakeRun {
  readonly writes: string[] = []
  screenRead?: () => Promise<{ cols: number; rows: number; cut: boolean; title: string | null; lines: S.Row[] }>
  write(data: string): void { this.writes.push(data) }
}

const runs = new Map<string, FakeRun>()
const screens = new Map<string, S.Row[] | null>()
let windowUp = true

const ports = {
  write: (sessionId: string, data: string): void => { runs.get(sessionId)?.write(data) },
  run: (sessionId: string) => runs.get(sessionId) as never,
  tmuxWrapped: () => false,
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
const held = (run: FakeRun, rows: S.Row[]): void => {
  run.screenRead = async () => ({ cols: 160, rows: 40, cut: false, title: null, lines: rows })
}
const settling = new Set<string>()
const typedMarkers = new Set<string>()
const viewDeps = (rows: S.Row[] | null) => ({
  readScreen: () => rows, write: () => {}, setTimeout: () => 0, settling: new Set<string>(), typedMarkers: new Set<string>(),
})

beforeAll(() => { input.setSessionInputPorts(ports) })
beforeEach(() => {
  vi.useFakeTimers()
  typing._resetClaudeMarkerTypingForTest()
  windowUp = true
  logs.length = 0
  typing.setClaudeMarkerSender((ask: ClaudeMarkerAsk) => {
    if (!windowUp) return false
    queueMicrotask(() => {
      const answer = answerClaudeMarkerAsk(ask, {
        readScreen: (sessionId) => screens.get(sessionId) ?? null,
        write: (sessionId, data) => { runs.get(sessionId)?.write(data) },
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

describe('the owner\'s screen: the session\'s 108-character name in the prompt box\'s top border', () => {
  for (const mode of ['send', 'type'] as const) {
    it(`a prompt button, ${mode}, read on the terminal view: typed`, async () => {
      const id = fresh(`own-${mode}-`)
      const run = startRun(id, mode === 'send' ? OWNER_EMPTY : OWNER)
      const answer = input.submitPrompt(id, 'explain this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual(mode === 'send' ? { outcome: 'sent' } : { outcome: 'typed' })
      expect(run.writes).toEqual(mode === 'send' ? ['explain this', '\r'] : ['explain this'])
    })
    it(`a prompt button, ${mode}, a held tab read on its holder's screen: typed`, async () => {
      const id = fresh(`ownh-${mode}-`)
      const run = startRun(id, null)
      held(run, mode === 'send' ? OWNER_EMPTY : OWNER)
      const answer = input.submitPrompt(id, 'explain this', mode)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual(mode === 'send' ? { outcome: 'sent' } : { outcome: 'typed' })
      expect(run.writes[0]).toBe('explain this')
    })
  }

  for (const where of ['view', 'holder'] as const) {
    it(`a Send over unsent text, read on the ${where}: nothing typed, and it says why`, async () => {
      const id = fresh(`draft-${where}-`)
      const run = startRun(id, where === 'view' ? OWNER : null)
      if (where === 'holder') held(run, OWNER)
      const answer = input.submitPrompt(id, 'explain this', 'send')
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'text-at-prompt' })
      expect(run.writes).toEqual([])
    })
  }

  it('an Announce: that session gets the message', async () => {
    const id = fresh('own-ann')
    const run = startRun(id, OWNER_EMPTY)
    const tally = broadcastPrompt('Lunch at noon', [id], (args) => input.submitPrompt(args.sessionId, args.text, 'send'))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await tally).toMatchObject({ total: 1, sent: 1 })
    expect(missedCount(await tally)).toBe(0)
    // Lane L19 recheck NIT 7: no miss is named for it, by any cause.
    expect((await tally).misses).toEqual([])
    expect(run.writes).toEqual(['Lunch at noon', '\r'])
  })

  it('a canvas marker at its empty prompt: the terminal view\'s answer and the held tab\'s holder reading take it', async () => {
    const probe = answerClaudeMarkerAsk({ requestId: 'r1', sessionId: 's1', markerId: 'm1', mode: 'probe', line: MARKER }, viewDeps(OWNER_EMPTY))
    expect(probe?.ok).toBe(true)
    const writes: string[] = []
    const reader = holderMarkerReader(MARKER, {
      leave: '', wholeWrites: true, live: () => true, write: (d) => { writes.push(d) }, settled: async () => {},
      heldScreen: async () => ({ cols: 160, rows: 40, cut: false, title: null, lines: OWNER_EMPTY }),
    }, true)
    expect((await reader.probe())?.ok).toBe(true)
    expect((await reader.type())?.ok).toBe(true)
    expect(writes).toEqual([MARKER])
  })

  it('a canvas marker with text at the prompt waits, as at any prompt holding text', () => {
    const probe = answerClaudeMarkerAsk({ requestId: 'r2', sessionId: 's1', markerId: 'm2', mode: 'probe', line: MARKER }, viewDeps(OWNER))
    expect(probe?.ok).toBe(false)
    expect(probe?.reason).toMatch(/\(why: text-at-prompt \(\d+ rows read, 2 under the prompt box\)\)$/)
  })

  it('the clipboard paste\'s reading finds the prompt (ok, no placeholder yet)', () => {
    const read = answerClaudeMarkerAsk({ requestId: 'r3', sessionId: 's1', markerId: 'm3', mode: 'read', line: '' }, viewDeps(OWNER))
    expect(read).toEqual({ requestId: 'r3', ok: true, images: 0, draft: true })
  })

  it("the status strip's Compact, model and effort (typeAtClaudePrompt): typed at the empty prompt, held back at one holding text", () => {
    const typed: string[] = []
    const deps = (rows: S.Row[]) => ({ ...viewDeps(rows), write: (_id: string, data: string) => { typed.push(data) } })
    // Its Enter is a carriage return: Claude Code takes a line feed as a new row of the composer, and the command stays there unsent.
    const ENTER = String.fromCharCode(13)
    expect(typeAtClaudePrompt('s-strip-1', '/compact', deps(OWNER_EMPTY))).toEqual({ typed: true })
    expect(typeAtClaudePrompt('s-strip-2', '/model opus', deps(OWNER_EMPTY))).toEqual({ typed: true })
    expect(typed).toEqual([`/compact${ENTER}`, `/model opus${ENTER}`])
    // The prompt holding text is held back as at any prompt, with its own words, not the not-found ones.
    expect(typeAtClaudePrompt('s-strip-3', '/compact', deps(OWNER))).toEqual({ typed: false, reason: CLAUDE_TEXT_IN_PROMPT })
    expect(typed).toHaveLength(2)
    expect(CLAUDE_NOT_AT_PROMPT).not.toBe(CLAUDE_TEXT_IN_PROMPT)
  })

  it('nothing is logged as not up', async () => {
    const id = fresh('own-log')
    startRun(id, OWNER_EMPTY)
    const answer = input.submitPrompt(id, 'explain this', 'send')
    await vi.advanceTimersByTimeAsync(5_000)
    await answer
    expect(logs.some((l) => /prompt box was not up/.test(l))).toBe(false)
  })
})

describe('a refusal names what was read: its why word beside the reason, and in the log line', () => {
  /** Readings that are not a question: the answer carries the why word. */
  const notQuestion: Array<[string, S.Row[], string]> = [
    ['no prompt box (the shell after Claude Code exited)', S.SHELL, 'no-prompt-box'],
    ['a shell row under an earlier frame\'s box', S.OLD_FRAME_ABOVE_SHELL, 'not-footer-row'],
    ['vim mode\'s normal mode', S.VIM_NORMAL, 'vim-mode'],
  ]
  for (const [what, rows, why] of notQuestion) {
    for (const where of ['view', 'holder'] as const) {
      it(`${what}, read on the ${where === 'view' ? 'terminal view' : 'holder\'s screen'}: not sent, why ${why}, nothing typed`, async () => {
        expect(readClaudeScreenWhy(rows).why).toBe(why)
        const id = fresh(`nq-${where}-`)
        const run = startRun(id, where === 'view' ? rows : S.READY)
        if (where === 'holder') held(run, rows)
        const answer = input.submitPrompt(id, 'explain this', 'send')
        await vi.advanceTimersByTimeAsync(5_000)
        expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why })
        expect(run.writes).toEqual([])
        const line = logs.find((l) => l.includes(id) && /prompt box was not up/.test(l))
        expect(line).toMatch(new RegExp(`: ${why} \\(${rows.length} rows read, \\d+ under the prompt box\\)$`))
        // Never a row's text.
        for (const r of rows) {
          const t = r.text.trim()
          if (t.length > 3) expect(line).not.toContain(t)
        }
      })
    }
  }

  /** Readings that are a question or a picker: the bare reason says so. */
  const question: Array<[string, S.Row[], string]> = [
    ['a permission question', S.TOOL_QUESTION, 'blocking-words'],
    ['a question under an earlier frame\'s box', S.QUESTION_UNDER_OLD_PROMPT, 'blocking-row'],
  ]
  for (const [what, rows, why] of question) {
    it(`${what}: not sent, the bare reason (a question), and ${why} in the log line`, async () => {
      expect(readClaudeScreenWhy(rows).why).toBe(why)
      const id = fresh('q-')
      const run = startRun(id, rows)
      const answer = input.submitPrompt(id, 'explain this', 'send')
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
      expect(run.writes).toEqual([])
      expect(logs.find((l) => l.includes(id) && /prompt box was not up/.test(l))).toMatch(new RegExp(`: ${why} \\(`))
    })
  }

  it('no window to read the view: not sent, why no-rows (nothing read), and the log says no answer', async () => {
    const id = fresh('nw-')
    const run = startRun(id, S.READY)
    windowUp = false
    const answer = input.submitPrompt(id, 'hello', 'send')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-rows' })
    expect(run.writes).toEqual([])
    expect(logs.find((l) => l.includes(id) && /prompt box was not up/.test(l))).toMatch(/: no-rows \(no answer from the session's view\)$/)
  })

  it("a held tab whose holder's screen cannot be read: not sent, why no-rows, and the log names the holder, not the view", async () => {
    const id = fresh('hz-')
    const run = startRun(id, S.READY)
    run.screenRead = async () => { throw new Error('the holder is gone') }
    const answer = input.submitPrompt(id, 'hello', 'send')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-rows' })
    expect(run.writes).toEqual([])
    const line = logs.find((l) => l.includes(id) && /prompt box was not up/.test(l))
    expect(line).toMatch(/: no-rows \(no reading of its holder's screen\)$/)
    expect(line).not.toMatch(/view/)
  })

  it('a view that never shows a screen: not sent, why no-rows', async () => {
    const id = fresh('none-')
    const run = startRun(id, null)
    const answer = input.submitPrompt(id, 'hello', 'send')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-rows' })
    expect(run.writes).toEqual([])
    expect(logs.find((l) => l.includes(id) && /prompt box was not up/.test(l))).toMatch(/: no-rows \(0 rows read, 0 under the prompt box\)$/)
  })

  it('a scrollback view no leave key closes: not sent, why scrolled-back', async () => {
    const id = fresh('sb-')
    const run = startRun(id, S.SCROLLED_BACK)
    const answer = input.submitPrompt(id, 'hello', 'send')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen', why: 'scrolled-back' })
    expect(run.writes).toEqual([])
  })

  it('an Announce counts a session whose prompt was not found among those missed', async () => {
    const id = fresh('ann-np')
    const run = startRun(id, S.SHELL)
    const tally = broadcastPrompt('Lunch at noon', [id], (args) => input.submitPrompt(args.sessionId, args.text, 'send'))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await tally).toMatchObject({ total: 1, sent: 0 })
    expect(run.writes).toEqual([])
  })
})
