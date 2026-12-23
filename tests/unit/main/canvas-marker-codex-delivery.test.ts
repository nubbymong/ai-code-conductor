// [host] WP2 PR 4, P4.1 (row 51): the canvas marker queue's wiring for a
// Codex session (src/main/canvas/canvas-marker-delivery.ts). A Codex
// session's marker goes through the submit primitive, whose answer comes
// later; a marker it did not deliver is handed on with the canvas it was
// filed on, so the canvas can show it on its review. Claude's markers keep
// their synchronous write and raise nothing. The queue's own rule (held while
// a turn is open, flushed at the boundary) is unchanged: Codex's hook events
// drive it once its hooks are trusted, and until then the primitive holds
// the marker until Codex's prompt is ready (codex-composer-submit.test.ts).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { CanvasMarkerUndelivered, SubmitTextResult } from '../../../src/shared/types'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const marker = await import('../../../src/main/canvas/canvas-marker-delivery')

const SID = 'mkcx1111mkcx1111mkcx1111'
const CID = 'cnv-0123456789abcdef'
const LINE = `Review #3 ${String.fromCharCode(0x2014)} 5 notes ${String.fromCharCode(0xb7)} canvas_review R3`
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

let undelivered: CanvasMarkerUndelivered[]
let waiting: string[][]
let emit: (sessionId: string, event: string, from?: { agentId?: string }) => void
let answer: (sessionId: string, line: string) => void | Promise<SubmitTextResult>

beforeEach(() => {
  undelivered = []
  waiting = []
  marker._resetCanvasMarkerQueueForTest()
  marker.startCanvasMarkerQueue({
    write: (sessionId, line) => answer(sessionId, line),
    subscribe: (cb) => { emit = cb },
    onUndelivered: (u) => { undelivered.push(u) },
    onWaiting: (...note) => { waiting.push(note) },
  })
})

describe('a Codex marker the primitive did not deliver is shown on its canvas', () => {
  it('hands on the session, the canvas, the line and the reason (one that will not clear by waiting)', async () => {
    answer = () => Promise.resolve({ delivered: false, reason: 'too-tall' })
    expect(marker.deliverCanvasMarker(SID, LINE, CID)).toBe('sent')
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'too-tall' }])
  })

  it('a delivered marker raises nothing', async () => {
    answer = () => Promise.resolve({ delivered: true })
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    expect(undelivered).toEqual([])
  })

  it('a marker queued over an open turn is answered when it is flushed at the boundary', async () => {
    const results: Array<(r: SubmitTextResult) => void> = []
    answer = () => new Promise((resolve) => { results.push(resolve) })
    emit(SID, 'UserPromptSubmit')
    expect(marker.deliverCanvasMarker(SID, LINE, CID)).toBe('queued')
    expect(results).toHaveLength(0)
    emit(SID, 'Stop')
    expect(results).toHaveLength(1)
    results[0]({ delivered: false, reason: 'too-tall' })
    await flush()
    expect(undelivered.map((u) => u.reason)).toEqual(['too-tall'])
  })

  it('without the canvas it was filed on, nothing is raised (it cannot be placed)', async () => {
    answer = () => Promise.resolve({ delivered: false, reason: 'not-drawn' })
    marker.deliverCanvasMarker(SID, LINE)
    await flush()
    expect(undelivered).toEqual([])
  })

  // The composer answers within one read of the session's end, after the session's markers were cleared, so the answer
  // itself is what tells the canvas: nothing is said at the end of the session, when the note may still be going in.
  it('a session that ends while its write waits: the late "not delivered" tells the canvas, once', async () => {
    let resolveLater: (r: SubmitTextResult) => void = () => {}
    answer = () => new Promise((resolve) => { resolveLater = resolve })
    marker.deliverCanvasMarker(SID, LINE, CID)
    marker.forgetCanvasMarkers(SID)
    expect(undelivered).toEqual([])
    resolveLater({ delivered: false, reason: 'session-gone' })
    await flush()
    marker.forgetCanvasMarkers(SID)
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'session-gone' }])
    expect(waiting).toEqual([])
  })

  it('a session that ends while its write waits: a late "delivered" tells nothing, the note arrived', async () => {
    let resolveLater: (r: SubmitTextResult) => void = () => {}
    answer = () => new Promise((resolve) => { resolveLater = resolve })
    marker.deliverCanvasMarker(SID, LINE, CID)
    marker.forgetCanvasMarkers(SID)
    resolveLater({ delivered: true })
    await flush()
    expect(undelivered).toEqual([])
  })

  it('a session that ends while its write waits: a write that fails is told once', async () => {
    let failLater: (e: Error) => void = () => {}
    answer = () => new Promise((_resolve, reject) => { failLater = reject })
    marker.deliverCanvasMarker(SID, LINE, CID)
    marker.forgetCanvasMarkers(SID)
    failLater(new Error('the composer went away'))
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'session-gone' }])
  })

  // A promise that fails is read as the answer the Codex door gives for an error of its own: the canvas is told, and
  // the note is kept and written again like any session-gone answer. Nothing ends without a word.
  it('a write that fails while its session lives is told once, as the session gone, and written again at the next Stop', async () => {
    let failLater: (e: Error) => void = () => {}
    const written: string[] = []
    answer = (_s, line) => { written.push(line); return new Promise((_resolve, reject) => { failLater = reject }) }
    marker.deliverCanvasMarker(SID, LINE, CID)
    failLater(new Error('the composer went away'))
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'session-gone' }])
    answer = (_s, line) => { written.push(line); return Promise.resolve({ delivered: true }) }
    emit(SID, 'Stop')
    await flush()
    expect(written).toEqual([LINE, LINE])
  })

  // A "not now" answer is only written again in the run it was given in. After the end of that run, a new one heard or
  // not, it is told as not sent and no tab is given a waiting word.
  it('a late "busy" answer of a forgotten note is told as the session gone, and no tab waits for it, though the next run is heard', async () => {
    let resolveLater: (r: SubmitTextResult) => void = () => {}
    const written: string[] = []
    answer = (_s, line) => { written.push(line); return new Promise((resolve) => { resolveLater = resolve }) }
    emit(SID, 'SessionStart')
    marker.deliverCanvasMarker(SID, LINE, CID)
    marker.forgetCanvasMarkers(SID)
    emit(SID, 'SessionStart')
    resolveLater({ delivered: false, reason: 'busy-timeout' })
    await flush()
    emit(SID, 'Stop')
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'session-gone' }])
    expect(waiting).toEqual([])
    expect(written).toEqual([LINE])
  })

  it('a marker the queue still holds when its session ends is told once, the session gone, and never submitted', async () => {
    const results: Array<(r: SubmitTextResult) => void> = []
    answer = () => new Promise((resolve) => { results.push(resolve) })
    emit(SID, 'UserPromptSubmit')
    expect(marker.deliverCanvasMarker(SID, LINE, CID)).toBe('queued')
    marker.forgetCanvasMarkers(SID)
    marker.forgetCanvasMarkers(SID)
    emit(SID, 'SessionStart')
    emit(SID, 'Stop')
    await flush()
    expect(results).toHaveLength(0)
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'session-gone' }])
  })

  it('a Claude session\'s synchronous write raises nothing', async () => {
    const written: string[] = []
    answer = (_s, line) => { written.push(line) }
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    expect(written).toEqual([LINE])
    expect(undelivered).toEqual([])
  })
})

// 2.1.3-beta.37 (canvas decisions lane, review round): a marker the composer
// door could not deliver while its session lives, in a session whose main
// agent's hook events have been heard, is written again at the session's next
// Stop (canvas-marker-delivery.ts, writeAgainLater). For the two reasons that
// only mean "not now" (a busy session, a question on screen) the canvas is NOT
// told the agent did not get it: that report ends "you can type it into the
// session yourself", and a hand-typed copy plus the Stop's write reached the
// agent twice. The decision record keeps the reason, and its notices (the
// tab's, the canvas's) say the decision still waits. The reasons that will not
// clear by waiting (a line too tall for the prompt, text the prompt cannot
// take) and the one that says the line may still be in the prompt (not drawn)
// are told, as before.
describe('a marker the composer door did not deliver: written again at the next Stop, or handed to the user', () => {
  for (const reason of ['busy-timeout', 'prompt-on-screen'] as const) {
    it(`${reason}: no canvas is told it was not sent, and the next Stop writes it again, once`, async () => {
      const written: string[] = []
      let result: SubmitTextResult = { delivered: false, reason }
      answer = (_s, line) => { written.push(line); return Promise.resolve(result) }
      // The session sends hook events: its main agent's SessionStart was heard.
      emit(SID, 'SessionStart')
      marker.deliverCanvasMarker(SID, LINE, CID)
      await flush()
      expect(undelivered).toEqual([])
      expect(written).toEqual([LINE])
      // #880: and its tab is told it waits, by its line and canvas.
      expect(waiting).toEqual([[SID, LINE, CID]])
      result = { delivered: true }
      emit(SID, 'Stop')
      await flush()
      expect(written).toEqual([LINE, LINE])
      emit(SID, 'Stop')
      await flush()
      expect(written).toEqual([LINE, LINE])
      expect(undelivered).toEqual([])
    })
  }

  for (const reason of ['too-tall', 'not-drawn', 'refused-text'] as const) {
    it(`${reason}: still told to its canvas`, async () => {
      answer = () => Promise.resolve({ delivered: false, reason })
      marker.deliverCanvasMarker(SID, LINE, CID)
      await flush()
      expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason }])
    })
  }

  // 2.1.3-beta.37 (canvas decisions lane, recheck MINOR; exactly once wins):
  // a not-drawn answer's notice says to send it or clear it in the session,
  // and a too-tall one's to type it in yourself. The line is the user's then:
  // written again at the next Stop as well, the agent got it twice (and a
  // too-tall line fits once the pane is taller). Send again and canvas_inbox
  // remain. A refused-text answer is still written again: its retry fails the
  // same way every time, so it never doubles. Mutant: write every answer
  // again at the Stop (the round 2 rule): not-drawn and too-tall go red.
  for (const reason of ['not-drawn', 'too-tall'] as const) {
    it(`${reason}: handed to the user, and not written again at the next Stop`, async () => {
      const written: string[] = []
      answer = (_s, line) => { written.push(line); return Promise.resolve(written.length === 1 ? { delivered: false, reason } : { delivered: true }) }
      emit(SID, 'SessionStart')
      marker.deliverCanvasMarker(SID, LINE, CID)
      await flush()
      expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason }])
      // The user sends it, or clears it, in the session; then the turn ends.
      emit(SID, 'UserPromptSubmit')
      emit(SID, 'Stop')
      await flush()
      expect(written).toEqual([LINE])
    })
  }

  // 2.1.3-beta.37 (canvas decisions lane, recheck round 5): the composer door
  // answers prompt-on-screen with `typed` when the line was already written
  // into the input box as the question came up, so the line may still be there.
  // It is handed to the user as a not-drawn line is: told to its canvas as not
  // drawn, and not written again at the next Stop. A prompt-on-screen answer
  // without `typed` (a question up before anything was written) is the
  // waiting one above. Mutant: drop the typed check in writeThrough: this goes
  // red (written again at the Stop, and no canvas told).
  it('prompt-on-screen with typed: handed to the user (told as not drawn), and not written again at the next Stop', async () => {
    const written: string[] = []
    answer = (_s, line) => { written.push(line); return Promise.resolve(written.length === 1 ? { delivered: false, reason: 'prompt-on-screen', typed: true } : { delivered: true }) }
    emit(SID, 'SessionStart')
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason: 'not-drawn' }])
    emit(SID, 'UserPromptSubmit')
    emit(SID, 'Stop')
    await flush()
    expect(written).toEqual([LINE])
  })

  it('refused-text: still written again at the next Stop (it fails the same way)', async () => {
    const written: string[] = []
    answer = (_s, line) => { written.push(line); return Promise.resolve({ delivered: false, reason: 'refused-text' }) }
    emit(SID, 'SessionStart')
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    emit(SID, 'Stop')
    await flush()
    expect(written).toEqual([LINE, LINE])
  })
})

// 2.1.3-beta.37 (canvas decisions lane, recheck MAJOR): only a session whose
// main agent's hook events have been heard gets the Stop that writes a marker
// again. One that has sent none (the app's Hooks gateway off, or its hooks
// not trusted for the account) gets no Stop, so a busy or question-on-screen
// answer is told to its canvas, whose words say to type it in, and nothing
// writes it again later: typed by hand and written at a Stop, it would reach
// the agent twice. Mutant: drop the heard check (every session waits for a
// Stop): these go red.
describe('a session whose main agent has sent no hook event', () => {
  for (const reason of ['busy-timeout', 'prompt-on-screen'] as const) {
    it(`${reason}: told to its canvas, and not written again at a later Stop`, async () => {
      const written: string[] = []
      answer = (_s, line) => { written.push(line); return Promise.resolve({ delivered: false, reason }) }
      marker.deliverCanvasMarker(SID, LINE, CID)
      await flush()
      expect(undelivered).toEqual([{ sessionId: SID, canvasId: CID, line: LINE, reason }])
      emit(SID, 'Stop')
      await flush()
      expect(written).toEqual([LINE])
    })
  }

  it('an event of one of its agents alone does not count as heard', async () => {
    answer = () => Promise.resolve({ delivered: false, reason: 'busy-timeout' })
    emit(SID, 'PreToolUse', { agentId: 'agent-1' })
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    expect(undelivered.map((u) => u.reason)).toEqual(['busy-timeout'])
  })

  it('one heard before its session ended or restarted is not heard in the next run until it sends one', async () => {
    const written: string[] = []
    answer = (_s, line) => { written.push(line); return Promise.resolve({ delivered: false, reason: 'busy-timeout' }) }
    emit(SID, 'SessionStart')
    marker.forgetCanvasMarkers(SID)
    marker.deliverCanvasMarker(SID, LINE, CID)
    await flush()
    expect(undelivered.map((u) => u.reason)).toEqual(['busy-timeout'])
    emit(SID, 'Stop')
    await flush()
    expect(written).toEqual([LINE])
  })
})

describe('two canvases of one session filing the same line (ADR-009 round 1, L2-1)', () => {
  // Version and review numbers are counted per canvas, so two canvases of one
  // session can file the very same marker line. Each marker carries its own
  // canvas with its write, never looked up by the line. The reasons used here
  // are ones that are still told to a canvas (2.1.3-beta.37: a busy or
  // question-on-screen answer is not, see above).
  const CANVAS_A = 'cnv-aaaaaaaaaaaaaaaa'
  const CANVAS_B = 'cnv-bbbbbbbbbbbbbbbb'
  const APPROVAL = `Approved v1 on the canvas ${String.fromCharCode(0xb7)} canvas_version_verdict recorded`

  it('[host] canvas A\'s undelivered marker is raised on canvas A only, while B\'s same line was delivered', async () => {
    const results: Array<(r: SubmitTextResult) => void> = []
    answer = () => new Promise((resolve) => { results.push(resolve) })
    marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_A)
    marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_B)
    expect(results).toHaveLength(2)
    results[0]({ delivered: false, reason: 'too-tall' })
    await flush()
    results[1]({ delivered: true })
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CANVAS_A, line: APPROVAL, reason: 'too-tall' }])
  })

  it('[host] and the other way round: B\'s is raised on B', async () => {
    const results: Array<(r: SubmitTextResult) => void> = []
    answer = () => new Promise((resolve) => { results.push(resolve) })
    marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_A)
    marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_B)
    results[1]({ delivered: false, reason: 'refused-text' })
    results[0]({ delivered: true })
    await flush()
    expect(undelivered).toEqual([{ sessionId: SID, canvasId: CANVAS_B, line: APPROVAL, reason: 'refused-text' }])
  })

  it('[host] held over an open turn: neither is folded into the other, and each is answered for its own canvas', async () => {
    const results: Array<(r: SubmitTextResult) => void> = []
    answer = () => new Promise((resolve) => { results.push(resolve) })
    emit(SID, 'UserPromptSubmit')
    expect(marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_A)).toBe('queued')
    expect(marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_B)).toBe('queued')
    // The same line about the SAME canvas again is still folded into the first.
    expect(marker.deliverCanvasMarker(SID, APPROVAL, CANVAS_A)).toBe('queued')
    emit(SID, 'Stop')
    expect(results).toHaveLength(2)
    results[0]({ delivered: true })
    results[1]({ delivered: false, reason: 'not-drawn' })
    await flush()
    expect(undelivered.map((u) => u.canvasId)).toEqual([CANVAS_B])
  })
})
