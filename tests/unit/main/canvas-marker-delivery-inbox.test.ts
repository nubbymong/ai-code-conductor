// The canvas marker wiring and the app's record of each tab's decisions
// (src/main/canvas/canvas-marker-delivery.ts with canvas/decision-inbox.ts;
// 2.1.3-beta.31, plan section 3.4, D6 and D9):
//  - every decision filed goes into the record first, then to the queue;
//  - a marker whose write answered not delivered (the composer door of a
//    provider that reads no hook reply) is kept and written again at the
//    session's next Stop, never dropped, and the record keeps the reason
//    (2.1.3-beta.37: a "not now" answer in a session whose main agent has
//    sent no hook event is not written again: no Stop will come, and the
//    record says so);
//  - a session's end keeps what was not delivered, with the reason, ENDED:
//    its next SessionStart (a Restart's new conversation under the same tab)
//    hands none of it to the typing (fix round 1, review BLOCKER 2: the
//    session teardown invariant of sessions/launch-bindings.ts); only the
//    user's Send again, or the holder of a take-over of the session kept
//    running that still lists it (fix round 2: that holder's list only),
//    brings it back;
//  - Send again hands one kept decision to the typing again, and for the
//    composer door it is written once (fix round 1, review MINOR);
//  - a marker the queue's cap pushed out keeps its reason and goes again at
//    the next Stop; a Stop writes again none the record has delivered (fix
//    round 1, review MINOR).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const delivery = await import('../../../src/main/canvas/canvas-marker-delivery')
const inboxMod = await import('../../../src/main/canvas/decision-inbox')
const { decisionNoticesFor } = await import('../../../src/main/canvas/decision-notices')
const { decisionNoticeText } = await import('../../../src/shared/canvas-decision-notice')

/** 2.1.3-beta.37 (recheck round 4, MINOR): what the record keeps for a "not
 *  now" answer in a session whose turn events are heard: its own reason per
 *  answer, never the shared busy-timeout (the typing chain's, whose words say
 *  the line goes in as soon as the prompt reads ready). */
const HEARD_REASON = { 'busy-timeout': 'busy-turn-end', 'prompt-on-screen': 'question-turn-end' } as const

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

function started(write: (sessionId: string, line: string) => void | Promise<{ delivered: boolean; reason?: string; typed?: boolean }>, takes = true, live?: (sessionId: string) => boolean) {
  const inbox = inboxMod.startDecisionInbox({ route: () => ({ route: 'none', why: 'gateway-off' }), takesHookReply: () => takes })
  const told: Array<Record<string, unknown>> = []
  /** #880: the word each tab got of a note that waits, and of one that no longer does. */
  const said: Array<['waits' | 'over', string]> = []
  delivery.startCanvasMarkerQueue({
    write: (s, l) => write(s, l) as never,
    subscribe: (cb) => { emit = cb },
    onUndelivered: (u) => { told.push({ ...u }) },
    onWaiting: (_s, l) => { said.push(['waits', l]) },
    onOver: (_s, l) => { said.push(['over', l]) },
    ...(live ? { live } : {}),
  })
  return { inbox, told, said }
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
    // The session sends hook events (2.1.3-beta.37: only such a session waits for a Stop).
    emit!(SID, 'SessionStart')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    // 2.1.3-beta.37: not told to the canvas (it waits for this Stop); the record has the reason.
    expect(told).toEqual([])
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'busy-turn-end' })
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

  // 2.1.3-beta.37 (review round): the record is how the user and the agent
  // learn it waits; the canvas is not also told it was not sent, which ended
  // "you can type it into the session yourself" and reached the agent twice.
  // The agent's own pull settles it: the Stop then writes nothing more.
  for (const reason of ['busy-timeout', 'prompt-on-screen'] as const) {
    it(`${reason}: the canvas is not told it was not sent; the record keeps it waiting, the agent's pull lists it once, and the next Stop writes nothing more`, async () => {
      const out: string[] = []
      const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve({ delivered: false, reason }) }, false)
      emit!(SID, 'SessionStart')
      delivery.deliverCanvasMarker(SID, R1, CANVAS)
      await tick()
      expect(told).toEqual([])
      expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: HEARD_REASON[reason] })
      const pulled = await inboxMod.pullDecisions(SID)
      expect(pulled.listed).toEqual([{ key: `${CANVAS}:R1`, line: R1 }])
      emit!(SID, 'Stop')
      await tick()
      expect(out).toEqual([R1])
      expect(inbox.get(SID, `${CANVAS}:R1`)?.state).toBe('pulled')
      expect((await inboxMod.pullDecisions(SID)).listed).toEqual([])
      expect(told).toEqual([])
    })
  }

  // 2.1.3-beta.37 (recheck MAJOR): a session whose main agent has sent no
  // hook event gets no Stop, so nothing writes a "not now" answer again. The
  // record says that (no-turn-events), never that it still waits; its canvas
  // is told (the canvas's words say to type it in); Send again writes it once.
  // Mutant: drop the heard check: the record says busy-timeout ("still
  // waiting") and the canvas is told nothing.
  for (const reason of ['busy-timeout', 'prompt-on-screen'] as const) {
    it(`${reason} in a session that sent no hook event: the record says nothing sends it again, the canvas is told, and only Send again writes it`, async () => {
      const out: string[] = []
      let answer: { delivered: boolean; reason?: string } = { delivered: false, reason }
      const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve(answer) }, false)
      delivery.deliverCanvasMarker(SID, R1, CANVAS)
      await tick()
      expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'no-turn-events' })
      expect(told).toEqual([{ sessionId: SID, canvasId: CANVAS, line: R1, reason }])
      emit!(SID, 'Stop')
      await tick()
      expect(out).toEqual([R1])
      answer = { delivered: true }
      expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
      await tick()
      expect(out).toEqual([R1, R1])
      expect(inbox.get(SID, `${CANVAS}:R1`)?.state).toBe('typed')
    })
  }

  // 2.1.3-beta.37 (recheck round 4, MINOR): the composer door reads an input
  // box holding the user's own draft as "not free", so in a session whose
  // turn events are heard a decision can wait the whole two minutes with the
  // turn already closed. Only the next turn's end writes it again, so the
  // record's words must never promise "as soon as the prompt reads ready" or
  // "when the prompt is free": they say it goes in when the next turn ends, or
  // to clear the box and press Send again. Mutant: map the answer back to
  // busy-timeout / prompt-on-screen (the shared reasons, whose words promise
  // that): the reason and the words go red.
  for (const reason of ['busy-timeout', 'prompt-on-screen'] as const) {
    it(`${reason} after a Stop in a session whose turn events are heard: its own reason; the words say it goes in when the next turn ends, or to press Send again, never as soon as the prompt is ready`, async () => {
      const out: string[] = []
      let answer: { delivered: boolean; reason?: string } = { delivered: false, reason }
      const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve(answer) }, false)
      emit!(SID, 'SessionStart')
      emit!(SID, 'Stop')
      delivery.deliverCanvasMarker(SID, R1, CANVAS)
      await tick()
      expect(out).toEqual([R1])
      expect(told).toEqual([])
      expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: HEARD_REASON[reason] })
      const [notice] = decisionNoticesFor(SID)
      const words = decisionNoticeText(notice)
      expect(words).not.toMatch(/as soon as the prompt|when the prompt is free|reads ready/)
      expect(words).toMatch(/when the next turn ends/)
      expect(words).toMatch(/press Send again/)
      // What the words say is what happens: the next turn's end writes it again, once.
      answer = { delivered: true }
      emit!(SID, 'Stop')
      await tick()
      expect(out).toEqual([R1, R1])
      expect(inbox.get(SID, `${CANVAS}:R1`)?.state).toBe('typed')
    })
  }

  // 2.1.3-beta.37 (recheck round 5, MINOR; exactly once wins): a question that
  // came up AFTER the line was written into the input box (the composer door
  // answers prompt-on-screen with `typed`) leaves the line in the box. It is
  // the user's then, as a line that was not drawn is: not written again at the
  // next Stop (the agent would get it twice once the user submits the one in the
  // box), and the record never promises "when the next turn ends". A question
  // that was up BEFORE anything was written still waits for the next Stop (the
  // loop above). Mutant: drop the typed check in writeThrough: the Stop writes
  // it again, and the record keeps question-turn-end.
  it('prompt-on-screen after the line was typed (a heard session): not written again at the next Stop, the record hands it to the user, the canvas is told', async () => {
    const out: string[] = []
    const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve({ delivered: false, reason: 'prompt-on-screen', typed: true }) }, false)
    emit!(SID, 'SessionStart')
    emit!(SID, 'Stop')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    expect(out).toEqual([R1])
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'not-drawn' })
    expect(told).toEqual([{ sessionId: SID, canvasId: CANVAS, line: R1, reason: 'not-drawn' }])
    const [notice] = decisionNoticesFor(SID)
    const words = decisionNoticeText(notice)
    expect(words).toMatch(/If it is still there, send it or clear it in the session/)
    expect(words).not.toMatch(/when the next turn ends|as soon as the prompt|when the prompt is free/)
    // The next turn's end writes nothing: the user's copy in the box is the one.
    emit!(SID, 'Stop')
    await tick()
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1])
    // Send again is the user's own word, and writes it once.
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    await tick()
    expect(out).toEqual([R1, R1])
  })

  it('prompt-on-screen after the line was typed (a session that sent no hook event): the record says it may still be in the box, never that nothing sends it again', async () => {
    const out: string[] = []
    const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve({ delivered: false, reason: 'prompt-on-screen', typed: true }) }, false)
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'not-drawn' })
    expect(told).toEqual([{ sessionId: SID, canvasId: CANVAS, line: R1, reason: 'not-drawn' }])
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1])
  })

  // 2.1.3-beta.37 (recheck round 4, NIT): a main-agent event that arrives after
  // its session's run ended (no run is held for it) is not that session
  // being heard, or the NEXT run of the same tab id would count as heard
  // before it sent anything, and a not-now answer would wait for a Stop that
  // never comes. Mutant: drop the live check in the subscribe callback: the
  // late event re-adds the id and the record says busy-turn-end.
  it('a main-agent event after its run ended does not make the next run heard; the next run is heard once it sends one itself', async () => {
    const runs = new Set<string>([SID])
    const out: string[] = []
    const { inbox, told } = started((_s, l) => { out.push(l); return Promise.resolve({ delivered: false, reason: 'busy-timeout' }) }, false, (s) => runs.has(s))
    emit!(SID, 'SessionStart')
    // The run ends: its run is gone, then its markers are cleared.
    runs.delete(SID)
    delivery.forgetCanvasMarkers(SID)
    // A late event of the ended run, with no run held.
    emit!(SID, 'UserPromptSubmit')
    emit!(SID, 'Stop')
    // The next run of the same tab id starts and has sent nothing yet.
    runs.add(SID)
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'no-turn-events' })
    expect(told).toEqual([{ sessionId: SID, canvasId: CANVAS, line: R1, reason: 'busy-timeout' }])
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1])
    // Once that run sends an event itself, it is heard.
    emit!(SID, 'SessionStart')
    delivery.deliverCanvasMarker(SID, R2, CANVAS)
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R2`)).toMatchObject({ state: 'waiting', reason: 'busy-turn-end' })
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
  // Fix round 1 (review BLOCKER 2). Mutant: hand what the record keeps to the
  // typing at a SessionStart (the builder's handAgain there): a Restart's new
  // conversation, under the same tab id, is typed a decision on work it has
  // never seen.
  it('the end keeps what was not delivered, ENDED, with the reason; the next SessionStart hands none of it on, and claims none', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    emit!(SID, 'UserPromptSubmit')
    expect(delivery.deliverCanvasMarker(SID, R1, CANVAS)).toBe('queued')
    expect(delivery.deliverCanvasMarker(SID, R2, CANVAS)).toBe('queued')
    delivery.forgetCanvasMarkers(SID)
    expect(inbox.list(SID).map((i) => [i.key, i.state, i.reason, i.ended])).toEqual([[`${CANVAS}:R1`, 'waiting', 'session-gone', true], [`${CANVAS}:R2`, 'waiting', 'session-gone', true]])
    expect(out).toEqual([])
    emit!(SID, 'SessionStart')
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([])
    await expect(inbox.claim(SID, `${CANVAS}:R1`)).resolves.toBe('wait')
  })

  it('Send again for one that ended: written into the run now, once; the other stays ended', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    emit!(SID, 'UserPromptSubmit')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    delivery.deliverCanvasMarker(SID, R2, CANVAS)
    delivery.forgetCanvasMarkers(SID)
    emit!(SID, 'SessionStart')
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R2`)).toBe(true)
    expect(out).toEqual([R2])
    await expect(inbox.claim(SID, `${CANVAS}:R2`)).resolves.toBe('go')
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ ended: true, reason: 'session-gone' })
  })

  // Fix round 2 (recheck MAJOR): the take-over's holder's list is the only
  // proof a decision is that conversation's. Mutants: no hand-on at the
  // take-over (R1 never reaches the typing); a take-over bringing back what
  // its holder does not list (R2, typed into what may be another
  // conversation).
  it('a take-over of the session kept running brings back to the typing the ended decisions its holder lists, and only those', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    emit!(SID, 'UserPromptSubmit')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    delivery.deliverCanvasMarker(SID, R2, CANVAS)
    delivery.forgetCanvasMarkers(SID)
    expect(out).toEqual([])
    // The take-over's holder lists R1 (put there before the app quit); R2,
    // with the app then, it does not list.
    const items = new Map<string, string>([[`${CANVAS}:R1`, R1]])
    const port: inboxMod.InboxHolderPort = {
      put: async (key, line) => { items.set(key, line); return [...items.keys()].map((k) => ({ key: k, state: 'held' as const, offers: 0 })) },
      take: async (keys) => keys.map((key) => ({ key, was: 'none' as const })),
      list: async () => [...items.keys()].map((k) => ({ key: k, state: 'held' as const, offers: 0 })),
      routed: () => true,
      adopted: true,
    }
    await inbox.attachHolder(SID, port)
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R1`)?.ended).toBeUndefined()
    expect(inbox.get(SID, `${CANVAS}:R2`)).toMatchObject({ ended: true, reason: 'session-gone' })
    expect(items.has(`${CANVAS}:R2`)).toBe(false)
    expect(out).toEqual([R1])
  })
})

describe('Send again', () => {
  it('hands one kept decision to the typing again, whose claim lets one typing through; refused for one delivered or not kept', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    // The typing chain folds a line it holds into the one it holds (its own
    // tests); this stand-in write counts the hand-ons. The record's claim
    // lets one of them type.
    expect(out).toEqual([R1, R1])
    await expect(inbox.claim(SID, `${CANVAS}:R1`)).resolves.toBe('go')
    await expect(inbox.claim(SID, `${CANVAS}:R1`)).resolves.toBe('wait')
    inbox.delivered(SID, `${CANVAS}:R1`, 'typed')
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(false)
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R9`)).toBe(false)
  })

  // Fix round 1 (review MINOR). Mutant: the composer door writes whatever it
  // is handed (no claimHere): a Send again while the first write is on its
  // way submits the decision twice.
  it('the composer door: a Send again while the write is on its way writes nothing more; one after it answered not delivered writes once', async () => {
    const out: string[] = []
    const answers: Array<(v: { delivered: boolean; reason?: string }) => void> = []
    const { inbox } = started((_s, l) => { out.push(l); return new Promise((r) => { answers.push(r) }) }, false)
    emit!(SID, 'SessionStart')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    expect(out).toEqual([R1])
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    expect(out).toEqual([R1])
    answers[0]({ delivered: false, reason: 'busy-timeout' })
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'busy-turn-end' })
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    expect(out).toEqual([R1, R1])
    answers[1]({ delivered: true })
    await tick()
    expect(inbox.get(SID, `${CANVAS}:R1`)?.state).toBe('typed')
    // The Stop's write again for the first answer: delivered since, so not written.
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1, R1])
  })
})

describe('the queue\'s cap (fix round 1, review MINOR)', () => {
  // Mutant: drop the overflowed wiring: the decision waits with no reason in
  // the record and nothing hands it on again.
  it('a marker the cap pushed out keeps its decision in the record with the reason, and goes again at the main agent\'s next Stop', async () => {
    const out: string[] = []
    const { inbox } = started((_s, l) => { out.push(l) })
    const { MARKER_QUEUE_MAX } = await import('../../../src/main/canvas/canvas-marker-queue')
    emit!(SID, 'UserPromptSubmit')
    const lines = Array.from({ length: MARKER_QUEUE_MAX + 1 }, (_, i) => `Review #${i + 1} - 1 note · canvas_review R${i + 1}`)
    for (const l of lines) delivery.deliverCanvasMarker(SID, l, CANVAS)
    expect(inbox.get(SID, `${CANVAS}:R1`)).toMatchObject({ state: 'waiting', reason: 'queue-full' })
    emit!(SID, 'Stop')
    await tick()
    expect(out.slice(0, MARKER_QUEUE_MAX)).toEqual(lines.slice(1))
    expect(out.filter((l) => l === lines[0])).toEqual([lines[0]])
  })
})

// #880: a tab keeps its "Waiting for ..." word until main says each of its
// notes is over. These ways a note ends tell no canvas and type nothing, so
// each says so itself. Mutants: say nothing there, one at a time: its test
// goes red; say "over" for every claim refused, the one below on its way goes
// red.
describe('#880: a note that ends with nothing typed and no canvas told says it no longer waits', () => {
  const busy = () => Promise.resolve({ delivered: false, reason: 'busy-timeout' })

  it('pulled by the agent while it waited for a Stop: the Stop writes nothing, and the tab is told', async () => {
    const out: string[] = []
    const { said } = started((_s, l) => { out.push(l); return busy() }, false)
    emit!(SID, 'SessionStart')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    expect(said).toEqual([['waits', R1]])
    await inboxMod.pullDecisions(SID)
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([R1])
    expect(said).toEqual([['waits', R1], ['over', R1]])
  })

  it('pulled by the agent while the queue held it for the turn: its write is refused by the record, and the tab is told', async () => {
    const out: string[] = []
    const { said } = started((_s, l) => { out.push(l); return busy() }, false)
    emit!(SID, 'UserPromptSubmit')
    expect(delivery.deliverCanvasMarker(SID, R1, CANVAS)).toBe('queued')
    await inboxMod.pullDecisions(SID)
    emit!(SID, 'Stop')
    await tick()
    expect(out).toEqual([])
    expect(said).toEqual([['over', R1]])
  })

  it('its session ends while it waits for a Stop: the tab is told', async () => {
    const { said, told } = started(() => busy(), false)
    emit!(SID, 'SessionStart')
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    await tick()
    delivery.forgetCanvasMarkers(SID)
    expect(said).toEqual([['waits', R1], ['over', R1]])
    expect(told).toEqual([])
  })

  it('a write refused because another write of it is on its way says nothing: that write says its own end', async () => {
    const out: string[] = []
    const { said } = started((_s, l) => { out.push(l); return new Promise(() => {}) }, false)
    delivery.deliverCanvasMarker(SID, R1, CANVAS)
    expect(delivery.sendDecisionAgain(SID, `${CANVAS}:R1`)).toBe(true)
    expect(out).toEqual([R1])
    expect(said).toEqual([])
  })
})
