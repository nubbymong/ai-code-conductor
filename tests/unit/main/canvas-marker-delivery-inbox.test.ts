// The canvas marker wiring and the app's record of each tab's decisions
// (src/main/canvas/canvas-marker-delivery.ts with canvas/decision-inbox.ts;
// 2.1.3-beta.31, planning #536, plan section 3.4, D6 and D9):
//  - every decision filed goes into the record first, then to the queue;
//  - a marker whose write answered not delivered (the composer door of a
//    provider that reads no hook reply) is kept and written again at the
//    session's next Stop, never dropped, and the record keeps the reason;
//  - a session's end keeps what was not delivered, with the reason, and its
//    next SessionStart hands it to the typing again;
//  - Send again hands one kept decision to the typing again.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const delivery = await import('../../../src/main/canvas/canvas-marker-delivery')
const inboxMod = await import('../../../src/main/canvas/decision-inbox')

const SID = 'tab-delivery'
const CANVAS = 'c0ffee34'
const R1 = 'Review #1 - 1 note · canvas_review R1'
const R2 = 'Review #2 - 2 notes · canvas_review R2'

let emit: ((sessionId: string, event: string, from?: { agentId?: string }) => void) | null = null

beforeEach(() => {
  delivery._resetCanvasMarkerQueueForTest()
  inboxMod._resetDecisionInboxForTest()
  emit = null
})
afterEach(() => {
  delivery._resetCanvasMarkerQueueForTest()
  inboxMod._resetDecisionInboxForTest()
})

function started(write: (sessionId: string, line: string) => void | Promise<{ delivered: boolean; reason?: string }>, takes = true) {
  const inbox = inboxMod.startDecisionInbox({ route: () => ({ route: 'none', why: 'gateway-off' }), takesHookReply: () => takes })
  const told: Array<Record<string, unknown>> = []
  delivery.startCanvasMarkerQueue({
    write: (s, l) => write(s, l) as never,
    subscribe: (cb) => { emit = cb },
    onUndelivered: (u) => { told.push({ ...u }) },
  })
  return { inbox, told }
}

const tick = () => new Promise<void>((r) => setImmediate(r))

describe('every decision goes into the record first', () => {
  it('filed, keyed by its canvas and review, then handed to the queue', () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    expect(delivery.deliverCanvasMarker(SID, R1, CANVAS)).toBe('sent')
    expect(out).toEqual([R1])
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ line: R1, place: 'app', state: 'waiting', canvasId: CANVAS })
  })
})

describe('a marker whose write answered not delivered is never dropped', () => {
  it('kept, with the reason, and written again at the main agent\'s next Stop (not a subagent\'s)', async () => {
    const out: string[] = []
    let answer: { delivered: boolean; reason?: string } = { delivered: false, reason: 'busy-timeout' }
    const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve(answer) }, false)
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    expect(told).toEqual([{ sessionId: SID, canvasId: CANVAS, line: R1, reason: 'busy-timeout' }])
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'busy-timeout' })
    emit!(SID, 'Stop', { agentId: 'agent-1' })
    await tick()
    expect(out).toEqual([R1])
    answer = { delivered: true }
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1, R1])
    expect(inbox.get(SID, `${CANVAS}:R1`)?.state).toBe('typed')
    // Delivered: nothing more at the next Stop.
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1, R1])
  })

  it('a session that ended before its write answered is not written again; the record keeps it with the reason', async () => {
    const out: string[] = []
    let answer: (v: { delivered: boolean; reason?: string }) => void = () => {}
    const { inbox } = started((_s, l) => { out.push(l); return new Promise((r) => { answer = r }) }, false)
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    delivery.forgetCanvasMarkers(SID)
    answer({ delivered: false, reason: 'session-gone' })
    await tick()
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1])
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'session-gone' })
  })
})

describe('a session\'s end and its next start', () => {
  it('the end keeps what was not delivered, with the reason; the next SessionStart hands it to the typing again', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    emit!(SID, 'UserPromptSubmit')
    expect(delivery.deliverCanvasMarker(SID, R1, CANVAS)).toBe('queued')
    expect(delivery.deliverCanvasMarker(SID, R2, CANVAS)).toBe('queued')
    delivery.forgetCanvasMarkers(SID)
    expect(inbox.list(SID).map((i) => [i.key, i.state, i.reason])).toEqual([[`${CANVAS}:R1`, 'waiting', 'session-gone'], [`${CANVAS}:R2`, 'waiting', 'session-gone']])
    expect(out).toEqual([])
    emit!(SID, 'SessionStart')
    expect(out).toEqual([R1, R2])
  })

  it('a delivered decision is not handed again at the next SessionStart', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await inbox.claim(SID, `${CANVAS}:R1`)
    inbox.delivered(SID, `${CANVAS}:R1`, 'typed')
    emit!(SID, 'SessionStart')
    expect(out).toEqual([R1])
  })
})

describe('Send again', () => {
  it('hands one kept decision to the typing again; refused for one delivered or not kept', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    expect(out).toEqual([R1, R1])
    await inbox.claim(SID, `${CANVAS}:R1`)
    inbox.delivered(SID, `${CANVAS}:R1`, 'typed')
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(false)
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R9`)).toBe(false)
  })
})
