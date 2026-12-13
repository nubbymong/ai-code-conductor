// 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the words of
// the visible failure and of Resume's warning, and the check of what main
// sends. Every word shown is the app's: the marker line it built and its own
// sentence for each reason; an unknown reason is never shown as itself.
// Fix round 1 (review MAJOR 1): a decision on its way is shown too, with why it
// waits: each route's word (S21, S25) and the holder's two have their own
// sentence; one offered says it is on its way and is not sendable.
// Mutants this must catch: the busy-timeout words telling the user to type the
// line in as well (a second copy would reach the agent); an ENDED notice
// without what Send again does; Resume's warning without "does not know its
// plan", or shown with nothing in flight; a route word with no sentence of
// its own; the gateway-off words without "restart"; an offered notice
// sendable; a waiting notice counted as a failure.
import { describe, it, expect } from 'vitest'
import {
  BUSY_TURN_END_REASON,
  DECISION_FAILURE_REASONS,
  DECISION_REASON_WORDS,
  DECISION_WAITING_REASONS,
  NO_TURN_EVENTS_REASON,
  QUESTION_TURN_END_REASON,
  decisionNoticeFailed,
  decisionNoticeSendable,
  decisionNoticeText,
  closedTabNoticeText,
  decisionTabMarkText,
  parseClosedTabDecisionNotices,
  parseDecisionNotices,
  resumeWarningText,
} from '../../../src/shared/canvas-decision-notice'

const LINE = 'Approved v3 · canvas 0123456789abcdef01234567'
const KEY = '0123456789abcdef01234567:v3:approved'

describe('what main sends, checked', () => {
  it('keeps well-formed notices and drops the rest', () => {
    const out = parseDecisionNotices([
      { key: KEY, line: LINE, reason: 'session-gone', ended: true, canvasId: '0123456789abcdef01234567' },
      { key: KEY, line: LINE, ended: false, offered: true, withHolder: true },
      { key: KEY, line: LINE, ended: false, offered: 'yes', withHolder: 1 },
      { key: 'bad key!', line: LINE, ended: false },
      { key: KEY, line: `two${String.fromCharCode(10)}lines`, ended: false },
      { key: KEY, line: 'x'.repeat(401), ended: false },
      { key: KEY, line: LINE, reason: 'Not A Word', ended: 'yes', canvasId: '../x' },
      null,
      7,
    ])
    expect(out).toEqual([
      { key: KEY, line: LINE, reason: 'session-gone', ended: true, canvasId: '0123456789abcdef01234567' },
      { key: KEY, line: LINE, ended: false, offered: true, withHolder: true },
      { key: KEY, line: LINE, ended: false },
      { key: KEY, line: LINE, ended: false },
    ])
    expect(parseDecisionNotices({ key: KEY })).toEqual([])
  })
})

describe("a closed tab's notices, checked", () => {
  it('keeps an ENDED one with a well-formed session id; drops one not ENDED or with a bad id', () => {
    const ok = { key: KEY, line: LINE, reason: 'session-gone', ended: true, sessionId: 'tab-2' }
    expect(parseClosedTabDecisionNotices([ok, { ...ok, ended: false }, { ...ok, sessionId: '../x' }, { ...ok, sessionId: 7 }, null]))
      .toEqual([{ key: KEY, line: LINE, reason: 'session-gone', ended: true, sessionId: 'tab-2' }])
    expect(parseClosedTabDecisionNotices('x')).toEqual([])
  })

  it('says the tab was closed, or the app closed, and what Copy and Dismiss are for', () => {
    expect(closedTabNoticeText({ line: LINE, reason: 'session-gone' }))
      .toBe(`A closed tab's agent did not get "${LINE}": its tab was closed before it got there. Copy it to give it to an agent yourself; Dismiss once you have it.`)
    expect(closedTabNoticeText({ line: LINE, reason: 'app-restarted' })).toContain('the app closed, or was updated, before it got there.')
  })
})

describe('the words', () => {
  it('every failure reason has its own sentence', () => {
    for (const r of DECISION_FAILURE_REASONS) expect(DECISION_REASON_WORDS[r], r).toBeTruthy()
  })

  it('busy-timeout: still waiting, goes in when the prompt is ready, and never "type it yourself"', () => {
    const t = decisionNoticeText({ key: KEY, line: LINE, reason: 'busy-timeout', ended: false })
    expect(t).toBe(`The agent has not got "${LINE}": ${DECISION_REASON_WORDS['busy-timeout']}.`)
    expect(t).toMatch(/still waiting, and goes in as soon as the prompt reads ready/)
    expect(t).not.toMatch(/type it/i)
  })

  // 2.1.3-beta.37 (canvas decisions lane, recheck MAJOR): a session that sends
  // no turn events gets no turn's end to write a decision again, so its words
  // never say it still waits or goes in later; it is a failure (Send again).
  it('no-turn-events: a failure, and never says it still waits or goes in on its own', () => {
    expect(NO_TURN_EVENTS_REASON).toBe('no-turn-events')
    const n = { key: KEY, line: LINE, reason: NO_TURN_EVENTS_REASON, ended: false }
    const t = decisionNoticeText(n)
    expect(t).toBe(`The agent has not got "${LINE}": ${DECISION_REASON_WORDS[NO_TURN_EVENTS_REASON]}.`)
    expect(t).toMatch(/nothing sends it again on its own\.$/)
    expect(t).not.toMatch(/still waiting|goes in|when the prompt/)
    expect(decisionNoticeFailed(n)).toBe(true)
    expect(decisionNoticeSendable(n)).toBe(true)
    expect(parseDecisionNotices([n])).toEqual([n])
  })

  // 2.1.3-beta.37 (recheck round 4, MINOR): the composer door's wait in a
  // session whose turn events are heard. The input box can hold the user's own
  // draft at the idle prompt, so nothing writes the line "as soon as the
  // prompt reads ready": only the next turn's end does, or Send again. The
  // words say the state and the action, and never the shared busy-timeout's
  // promise. Mutant: give either reason the busy-timeout or prompt-on-screen
  // words: the promise comes back and this goes red.
  it('busy-turn-end and question-turn-end: failures with Send again; the state and the action, never "as soon as the prompt reads ready"', () => {
    expect(BUSY_TURN_END_REASON).toBe('busy-turn-end')
    expect(QUESTION_TURN_END_REASON).toBe('question-turn-end')
    expect(DECISION_REASON_WORDS[BUSY_TURN_END_REASON]).toBe('the session\'s input box was not free for two minutes. It goes in when the next turn ends, or clear the input box and press Send again')
    expect(DECISION_REASON_WORDS[QUESTION_TURN_END_REASON]).toBe('the session was showing a question. Answer it there. It goes in when the next turn ends, or press Send again once it is answered')
    for (const reason of [BUSY_TURN_END_REASON, QUESTION_TURN_END_REASON]) {
      const n = { key: KEY, line: LINE, reason, ended: false }
      const t = decisionNoticeText(n)
      expect(t, reason).toBe(`The agent has not got "${LINE}": ${DECISION_REASON_WORDS[reason]}.`)
      expect(t, reason).toMatch(/It goes in when the next turn ends/)
      expect(t, reason).toMatch(/press Send again/)
      expect(t, reason).not.toMatch(/as soon as|when the prompt|reads ready|type it/i)
      expect(DECISION_FAILURE_REASONS.has(reason), reason).toBe(true)
      expect(decisionNoticeFailed(n), reason).toBe(true)
      expect(decisionNoticeSendable(n), reason).toBe(true)
      expect(parseDecisionNotices([n]), reason).toEqual([n])
    }
  })

  it('an ENDED one says what Send again does', () => {
    const t = decisionNoticeText({ key: KEY, line: LINE, reason: 'app-restarted', ended: true })
    expect(t).toMatch(/the app closed, or was updated, before it got there\./)
    expect(t).toMatch(/Send again gives it to the session running in this tab now, once its prompt is ready\.$/)
  })

  it('an unknown reason is not shown as itself', () => {
    const t = decisionNoticeText({ key: KEY, line: LINE, reason: 'some-new-word', ended: false })
    expect(t).toBe(`The agent has not got "${LINE}": it has not been delivered yet.`)
    expect(decisionNoticeText({ key: KEY, line: LINE, reason: 'constructor', ended: false })).toContain('it has not been delivered yet')
  })

  it('the tab mark counts', () => {
    expect(decisionTabMarkText(1)).toMatch(/^A canvas decision has not reached the agent\./)
    expect(decisionTabMarkText(3)).toMatch(/^3 canvas decisions have not reached the agent\./)
    expect(decisionTabMarkText(1, false)).toMatch(/^A canvas decision is on its way to the agent\./)
    expect(decisionTabMarkText(2, false)).toMatch(/^2 canvas decisions are on their way to the agent\./)
  })
})

describe('a decision on its way (S21, S25)', () => {
  it('every waiting reason has its own sentence, and none is a failure', () => {
    for (const r of DECISION_WAITING_REASONS) {
      expect(DECISION_REASON_WORDS[r], r).toBeTruthy()
      expect(DECISION_FAILURE_REASONS.has(r), r).toBe(false)
      const t = decisionNoticeText({ key: KEY, line: LINE, reason: r, ended: false })
      expect(t, r).toBe(`The agent has not got "${LINE}" yet: ${DECISION_REASON_WORDS[r]}.`)
      expect(decisionNoticeFailed({ reason: r, ended: false }), r).toBe(false)
    }
  })

  it('the usual SSH path: no delivery at the turn\'s end, and the helper gives it', () => {
    expect(DECISION_REASON_WORDS['usual-ssh']).toMatch(/usual SSH path, which has no delivery at the turn's end/)
    expect(DECISION_REASON_WORDS['usual-ssh']).toMatch(/remote sessions through the session helper get it at the turn's end/)
  })

  it('the gateway off at the start: the gateway on, and the tab restarted', () => {
    expect(DECISION_REASON_WORDS['gateway-off']).toMatch(/hooks gateway was off when this tab started/)
    expect(DECISION_REASON_WORDS['gateway-off']).toMatch(/turn the hooks gateway on and restart the tab/)
  })

  it('an older holder: restart once; one of the app\'s own version: the plain reason, no restart', () => {
    expect(DECISION_REASON_WORDS['restart-once']).toMatch(/restart this session once/)
    expect(DECISION_REASON_WORDS['holder-no-inbox']).not.toMatch(/restart/i)
    expect(DECISION_REASON_WORDS['no-gateway-hooks']).toMatch(/neither its session helper nor the app's hooks gateway/)
  })

  it('the holder\'s two: not answered, and not taken', () => {
    expect(DECISION_REASON_WORDS['holder-unconfirmed']).toMatch(/kept until the helper says whether it has it/)
    expect(DECISION_REASON_WORDS['holder-put-failed']).toMatch(/did not take it, so it goes in at the session's idle prompt/)
  })

  it('offered: on its way, not sendable; with the holder, or with the app, with no reason', () => {
    const offered = { key: KEY, line: LINE, ended: false, offered: true }
    expect(decisionNoticeText(offered)).toBe(`The agent has not got "${LINE}" yet: it is on its way: a reply that carries it to the agent is open now.`)
    expect(decisionNoticeSendable(offered)).toBe(false)
    expect(decisionNoticeSendable({ offered: false })).toBe(true)
    expect(decisionNoticeText({ key: KEY, line: LINE, ended: false, withHolder: true })).toMatch(/yet: the session helper has it, and hands it in at the turn's end\.$/)
    // With the app and no reason: the gateway route, whose Stop reply hands it
    // in at the turn's end, named first (lane L7 recheck NIT 5).
    expect(decisionNoticeText({ key: KEY, line: LINE, ended: false })).toMatch(/yet: it goes in at the turn's end, or when the session's prompt is ready\.$/)
  })

  it('failures and ENDED ones are failures', () => {
    expect(decisionNoticeFailed({ reason: 'busy-timeout', ended: false })).toBe(true)
    expect(decisionNoticeFailed({ reason: 'session-gone', ended: true })).toBe(true)
    expect(decisionNoticeFailed({ ended: false })).toBe(false)
  })
})

describe('Resume\'s warning', () => {
  it('nothing in flight here: no warning', () => {
    expect(resumeWarningText({ resumeTitle: 'Login flow', inFlightTitle: null, undelivered: 0 })).toBeNull()
  })

  it('a canvas in flight: names it, and says the conversation here does not know the plan', () => {
    const t = resumeWarningText({ resumeTitle: 'Login flow', inFlightTitle: 'Machines page', undelivered: 0 })!
    expect(t).toMatch(/^This tab still has "Machines page" in flight\./)
    expect(t).toMatch(/Resuming "Login flow" puts it on this tab, and the conversation running here does not know its plan/)
  })

  it('a decision not reached: says so too', () => {
    expect(resumeWarningText({ resumeTitle: 'Login flow', inFlightTitle: 'Machines page', undelivered: 2 }))
      .toMatch(/^This tab still has "Machines page" in flight and 2 decisions that have not reached its agent\./)
    expect(resumeWarningText({ resumeTitle: 'Login flow', undelivered: 1 }))
      .toMatch(/^This tab still has a decision that has not reached its agent\./)
  })
})
