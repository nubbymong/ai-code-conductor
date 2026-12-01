// [host] 2.1.3-beta.19 section 6.1 (aicc_planning#440): an Agent Canvas
// marker line into a Claude Code tab that runs through the session helper on
// its machine goes as the line, then its Enter as its own write.
//
// The cause (measured for the Watchdog's retry in beta.18's fix round,
// session-input-helper-tab-retry.test.ts): Claude Code (2.1.332) makes a
// control character a key of its own only when the whole read it arrives in
// is shorter than 64 characters, and a helper tab's holder hands Claude Code
// each write as one read. The renderer typed a marker's line and its Enter in
// one write (answerClaudeMarkerAsk, src/renderer/lib/claudePrompt.ts), and the
// Claude Code package's marker member did not read RunScreenTyping.wholeWrites,
// so a marker of 63 characters or more was typed and not sent there (none has
// reached that yet: an approval line is 59 to 61 characters, v1 to v999).
//
// The fix: for a helper tab the marker's requests say enterApart, the renderer
// types the line alone, and the package types Enter as its own write
// PROMPT_ENTER_DELAY_MS after the line's last slice went, only while the run
// is still the one the line went to. Every other tab keeps cc36c7f3's bytes:
// the line and its Enter in one write.
//
// Driven end to end over fake ports: the REAL session input module's
// submitMarker, the REAL Claude Code run screen behind the registry, the REAL
// chain that holds the marker (canvas/claude-marker-typing.ts) and the REAL
// renderer half (answerClaudeMarkerAsk reading src/shared/claude-screen.ts)
// over a fake IPC hop; a stand-in for the remote helper's record of its tabs.
// Red at cc36c7f3: the helper tab got the line and its Enter in one write.
// Mutants this must catch: the marker member ignoring wholeWrites; the
// renderer ignoring enterApart; the Enter typed into a run started meanwhile;
// the split given to a tab that is not through the helper.
// PR 763 fix round 7: when the run ends between the line and its Enter, the
// canvas is told once that the note was not sent (session-gone). Red at
// 643f0cf3: it was told nothing, and showed the note as sent.
// 2.1.3-beta.25 plan phase 6 (aicc_planning#484): an SSH Persistent tab
// through the helper (its run takes owed writes: RemoteHelperPty) that is
// closed, restarted or quit in that gap lets go of its session only once the
// Enter went, so the note is sent, and the clear tells the canvas nothing
// about it; an Enter whose let-go gave up waiting is told once. A KeptRun
// below keeps RemoteHelperPty.owedWrite's contract (the real one is driven in
// tests/unit/remote-helper/kept-tab-owed-enter.test.ts). Mutants this must
// catch: the marker's Enter not owed (the line left at the prompt); the clear
// telling the canvas a note whose Enter still goes.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClaudeMarkerAsk } from '../../../src/shared/types'

const h = vi.hoisted(() => ({
  /** The tabs the remote helper says it started. */
  helperTabs: new Set<string>(),
  /** The sessions wrapped in tmux on their host (SSH Persistent). */
  wrapped: new Set<string>(),
  warns: [] as string[],
}))

vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_RUN_SCREEN } = await import('../../../src/main/providers/claude/run-screen')
  return { getProvider: () => ({ runScreen: CLAUDE_RUN_SCREEN }) }
})
// 2.1.3-beta.21: these tabs' connections read no holder screen (the paste's placeholder read is not theirs).
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: (sessionId: string) => h.helperTabs.has(sessionId), remoteTabScreen: () => undefined }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: (m: string) => { h.warns.push(m) }, logError: () => {}, logDebug: () => {} }))
// The renderer half's own reader and write path are the app's; here the
// screen is a fixture and the write is the port's (the pty:write handler's
// own call is writePty, the port's write).
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => null }))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const input = await import('../../../src/main/session-input')
const typing = await import('../../../src/main/canvas/claude-marker-typing')
const { answerClaudeMarkerAsk } = await import('../../../src/renderer/lib/claudePrompt')
const { WRITE_CHUNK_DELAY } = await import('../../../src/main/pty-chunked-write')
const { CANVAS_MARKER_MAX_LINE } = await import('../../../src/shared/canvas-marker-line')
const S = await import('../shared/claude-screens')

class FakeRun {
  readonly writes: string[] = []
  write(data: string): void { this.writes.push(data) }
}

/** 2.1.3-beta.25: an SSH Persistent tab's terminal through the helper, with
 *  RemoteHelperPty.owedWrite's contract: while open, an owed write goes
 *  through the port once its line has settled; while the tab lets go
 *  (`letGo` 'waiting', set by a test's close), straight into the holder
 *  (`straight`); once let go of ('done'), not at all. */
class KeptRun extends FakeRun {
  letGo: 'open' | 'waiting' | 'done' = 'open'
  readonly straight: string[] = []
  get lettingGo(): boolean { return this.letGo === 'waiting' }
  owedWrite(data: string, after: Promise<void>, port: () => boolean): Promise<boolean> {
    if (this.letGo !== 'open') return Promise.resolve(false)
    return after.then(() => {
      if (this.letGo === 'open') return port()
      if (this.letGo !== 'waiting') return false
      this.write(data)
      this.straight.push(data)
      return true
    }, () => false)
  }
}
const runs = new Map<string, FakeRun>()
/** What the write port was handed for a session with no run. The app's port (writePty) holds such a write and replays it into the tab's next start. */
let orphanWrites: Array<[string, string]> = []

let n = 0
const fresh = (): string => `helpermarker${++n}`
const startRun = (sessionId: string): FakeRun => { const r = new FakeRun(); runs.set(sessionId, r); return r }

/** A 70-character marker line: an approval line is 59 to 61 characters
 *  today (versions v1 to v999; 60 to 62 with its Enter), and anything of 63
 *  or more reached Claude Code with its Enter as one read of 64 or more. */
const LINE = 'Approved v2 on the canvas · canvas_version_verdict recorded · round 2!'
const SHORT = 'Review #3 — 5 notes · canvas_review R3'
const CANVAS = 'c1c2c3c4c5c6c7c8c9c0d1d2'

/** Every request main sent the renderer, in order. */
let asks: ClaudeMarkerAsk[] = []
/** The canvas wiring's not-delivered report, as a spy. */
let undelivered = vi.fn()
/** How many 'type' answers still to send late, after main stopped waiting. */
let lateTypeAnswers = 0

beforeAll(() => {
  input.setSessionInputPorts({
    write: (sessionId, data) => { const r = runs.get(sessionId); if (r) r.write(data); else orphanWrites.push([sessionId, data]) },
    run: (sessionId) => runs.get(sessionId) as never,
    tmuxWrapped: (sessionId) => h.wrapped.has(sessionId),
    providerOf: () => 'claude',
    isAskSession: () => false,
  })
})

beforeEach(() => {
  h.helperTabs.clear()
  h.wrapped.clear()
  h.warns = []
  orphanWrites = []
  asks = []
  lateTypeAnswers = 0
  typing._resetClaudeMarkerTypingForTest()
  undelivered = vi.fn()
  typing.setClaudeMarkerUndelivered(undelivered)
  vi.useFakeTimers()
  // The renderer: answers from the session's screen (the ready, empty
  // prompt), one IPC hop later, and types through the port's write.
  const settling = new Set<string>()
  const typedMarkers = new Set<string>()
  typing.setClaudeMarkerSender((ask) => {
    asks.push(ask)
    queueMicrotask(() => {
      const answer = answerClaudeMarkerAsk(ask, {
        readScreen: () => S.READY,
        write: (sessionId, data) => { runs.get(sessionId)?.write(data) },
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        settling,
        typedMarkers,
      })
      if (!answer) return
      if (ask.mode === 'type' && lateTypeAnswers > 0) {
        lateTypeAnswers--
        setTimeout(() => typing.resolveClaudeMarkerAnswer(answer), typing.CLAUDE_MARKER_ANSWER_MS + 1_000)
        return
      }
      typing.resolveClaudeMarkerAnswer(answer)
    })
    return true
  })
})

afterEach(() => {
  typing._resetClaudeMarkerTypingForTest()
  vi.useRealTimers()
})

/** The probe, the second-read wait, then the type: the line is typed this
 *  long after the marker is handed in. */
const TYPED_AFTER_MS = typing.CLAUDE_MARKER_SECOND_READ_MS

describe('a canvas marker into a Claude Code tab through the session helper: the Enter as its own write', () => {
  it('a 70-character line: two writes, the line, then Enter PROMPT_ENTER_DELAY_MS later, and nothing more', async () => {
    expect(LINE).toHaveLength(70)
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    expect(input.submitMarker(id, LINE, CANVAS)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS)
    expect(run.writes).toEqual([LINE])
    await vi.advanceTimersByTimeAsync(input.PROMPT_ENTER_DELAY_MS - 1)
    expect(run.writes).toEqual([LINE])
    await vi.advanceTimersByTimeAsync(1)
    expect(run.writes).toEqual([LINE, '\r'])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([LINE, '\r'])
    // Every request for the marker said so, and the renderer typed no Enter.
    expect(asks.map((a) => a.mode)).toEqual(['probe', 'type'])
    expect(asks.every((a) => a.enterApart === true)).toBe(true)
    expect(h.warns).toEqual([])
    // Its Enter was typed: the canvas is told nothing.
    expect(undelivered).not.toHaveBeenCalled()
  })

  it('a short line too: nothing in a helper tab rides with its Enter', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    input.submitMarker(id, SHORT, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + input.PROMPT_ENTER_DELAY_MS)
    expect(run.writes).toEqual([SHORT, '\r'])
  })

  it('the longest line a marker may be: its Enter waits for the line\'s last slice too', async () => {
    const long = 'x'.repeat(CANVAS_MARKER_MAX_LINE)
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    input.submitMarker(id, long, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + input.PROMPT_ENTER_DELAY_MS)
    // Two slices of the write port's 256: one more slice's delay to go.
    expect(run.writes).toEqual([long])
    await vi.advanceTimersByTimeAsync(WRITE_CHUNK_DELAY)
    expect(run.writes).toEqual([long, '\r'])
  })

  it('no Enter when the tab started again while it waited, neither into the old run nor the new one', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const before = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    expect(before.writes).toEqual([LINE])
    const after = startRun(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(before.writes).toEqual([LINE])
    expect(after.writes).toEqual([])
    expect(h.warns.some((w) => w.includes('its Enter was not'))).toBe(true)
    // The line was typed and not sent: the canvas is told so, once (PR 763
    // fix round 7; at 643f0cf3 it was told nothing and showed the note sent).
    expect(undelivered).toHaveBeenCalledTimes(1)
    expect(undelivered).toHaveBeenCalledWith({ sessionId: id, canvasId: CANVAS, line: LINE, reason: 'session-gone' })
  })

  it('no Enter when the tab was closed while it waited', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    runs.delete(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([LINE])
    // Nothing was handed to the write port for the closed tab either: the app's port would hold it and replay it into the tab's next start.
    expect(orphanWrites).toEqual([])
    expect(h.warns.some((w) => w.includes('its Enter was not'))).toBe(true)
    // The canvas is told the note was not sent, once.
    expect(undelivered).toHaveBeenCalledTimes(1)
    expect(undelivered).toHaveBeenCalledWith({ sessionId: id, canvasId: CANVAS, line: LINE, reason: 'session-gone' })
  })

  it('a type answer that came late: the line once, and one Enter once main reads it typed', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    lateTypeAnswers = 1
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS)
    expect(run.writes).toEqual([LINE])
    // Main stops waiting for the answer, reads the marker typed on its next
    // probe and type, and only then types its Enter.
    await vi.advanceTimersByTimeAsync(typing.CLAUDE_MARKER_ANSWER_MS + typing.CLAUDE_MARKER_POLL_MS + typing.CLAUDE_MARKER_SECOND_READ_MS + input.PROMPT_ENTER_DELAY_MS + 10_000)
    expect(run.writes).toEqual([LINE, '\r'])
  })

  it('two markers: each line, then its Enter, in the order handed in', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    input.submitMarker(id, SHORT, CANVAS)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(run.writes).toEqual([LINE, '\r', SHORT, '\r'])
  })

  // PR 763 fix round 8: the marker waiting for its Enter is told first when
  // the session's markers are cleared in that gap (a close, Leave running or
  // Restart), before every marker filed after it. Red at 2069d4e2: the canvas
  // was told [SHORT, LINE].
  it('a clear in the Enter gap tells the canvas in the order filed', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    input.submitMarker(id, SHORT, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    runs.delete(id)
    typing.forgetClaudeMarkers(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(undelivered.mock.calls.map(([u]) => u.line)).toEqual([LINE, SHORT])
    expect(undelivered).toHaveBeenCalledTimes(2)
  })

  // PR 763 fix round 11: once a note's Enter went, the note is no longer the
  // one waiting for its Enter, so a later close, Leave running or Restart
  // tells the canvas nothing about it (it was sent). Red with the clear after
  // the Enter (claude-marker-typing.ts, `mine.entering = null`) removed: the
  // canvas was told [LINE], session-gone, and its notice would have asked
  // for the sent note to be typed again.
  it('a clear after a note\'s Enter went tells the canvas nothing about it', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + input.PROMPT_ENTER_DELAY_MS + 100)
    expect(run.writes).toEqual([LINE, '\r'])
    runs.delete(id)
    typing.forgetClaudeMarkers(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(undelivered).not.toHaveBeenCalled()
  })
})

describe('an SSH Persistent tab through the session helper closed, restarted or quit in the Enter gap (aicc_planning#484)', () => {
  const startKept = (sessionId: string): KeptRun => { const r = new KeptRun(); runs.set(sessionId, r); return r }
  /** A close (or Leave running): the PTY manager drops the run and the kill
   *  starts the let-go, which waits for what is owed; then the kill door
   *  clears the session's markers (pty-handlers.ts forgetCanvasMarkers). */
  const close = (sessionId: string, run: KeptRun): void => {
    runs.delete(sessionId)
    run.letGo = 'waiting'
    typing.forgetClaudeMarkers(sessionId)
  }

  it('while open: the Enter goes through the write port, as before', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startKept(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + input.PROMPT_ENTER_DELAY_MS)
    expect(run.writes).toEqual([LINE, '\r'])
    expect(run.straight).toEqual([])
    expect(undelivered).not.toHaveBeenCalled()
  })

  it('a close in the gap: the Enter still goes into its session, the note is sent, and the canvas is told nothing', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startKept(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    expect(run.writes).toEqual([LINE])
    close(id, run)
    // The clear did not tell the canvas: the note's Enter still goes.
    expect(undelivered).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(input.PROMPT_ENTER_DELAY_MS)
    expect(run.writes).toEqual([LINE, '\r'])
    expect(run.straight).toEqual(['\r'])
    run.letGo = 'done'
    await vi.advanceTimersByTimeAsync(10_000)
    expect(undelivered).not.toHaveBeenCalled()
    expect(orphanWrites).toEqual([])
    expect(h.warns.some((w) => w.includes('its Enter was not'))).toBe(false)
  })

  it('a Restart in the gap: the Enter goes into the old run\'s session, never into the new run', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const before = startKept(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    close(id, before)
    const after = startKept(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(before.writes).toEqual([LINE, '\r'])
    expect(after.writes).toEqual([])
    expect(undelivered).not.toHaveBeenCalled()
  })

  it('a let-go that gave up waiting before the Enter: the canvas is told once, after the markers filed behind it', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startKept(id)
    input.submitMarker(id, LINE, CANVAS)
    input.submitMarker(id, SHORT, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    close(id, run)
    // The one filed behind it was held untyped: told at the clear.
    expect(undelivered.mock.calls.map(([u]) => u.line)).toEqual([SHORT])
    run.letGo = 'done'
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([LINE])
    expect(undelivered.mock.calls.map(([u]) => u.line)).toEqual([SHORT, LINE])
    expect(undelivered).toHaveBeenLastCalledWith({ sessionId: id, canvasId: CANVAS, line: LINE, reason: 'session-gone' })
  })

  it('a tab whose let-go does not wait (its session ends with it): the clear tells the canvas at once, in the order filed, as before', async () => {
    const id = fresh()
    h.helperTabs.add(id)
    const run = startKept(id)
    input.submitMarker(id, LINE, CANVAS)
    input.submitMarker(id, SHORT, CANVAS)
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS + 100)
    runs.delete(id)
    run.letGo = 'done'
    typing.forgetClaudeMarkers(id)
    expect(undelivered.mock.calls.map(([u]) => u.line)).toEqual([LINE, SHORT])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([LINE])
    expect(undelivered).toHaveBeenCalledTimes(2)
  })
})

describe('every other Claude Code tab keeps the marker\'s line and its Enter in one write, byte for byte', () => {
  it('a tab on this computer, or today\'s SSH tab (neither through the helper nor wrapped)', async () => {
    const id = fresh()
    const run = startRun(id)
    expect(input.submitMarker(id, LINE, CANVAS)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(TYPED_AFTER_MS)
    expect(run.writes).toEqual([`${LINE}\r`])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([`${LINE}\r`])
    // The requests are cc36c7f3's, field for field.
    expect(asks.map((a) => Object.keys(a).sort())).toEqual([
      ['line', 'markerId', 'mode', 'requestId', 'sessionId'],
      ['line', 'markerId', 'mode', 'requestId', 'sessionId'],
    ])
  })

  it('an SSH Persistent tab: the line and Enter, in one write (the renderer leaves copy-mode itself)', async () => {
    const id = fresh()
    h.wrapped.add(id)
    const run = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([`${LINE}\r`])
    expect(asks.some((a) => 'enterApart' in a)).toBe(false)
  })

  it('a tab the helper started for another session id does not split this one', async () => {
    const id = fresh()
    h.helperTabs.add(`${id}-other`)
    const run = startRun(id)
    input.submitMarker(id, LINE, CANVAS)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run.writes).toEqual([`${LINE}\r`])
  })
})
