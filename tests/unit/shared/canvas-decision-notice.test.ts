// 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the words of
// the visible failure and of Resume's warning, and the check of what main
// sends. Every word shown is the app's: the marker line it built and its own
// sentence for each reason; an unknown reason is never shown as itself.
// Mutants this must catch: the busy-timeout words telling the user to type the
// line in as well (a second copy would reach the agent); an ENDED notice
// without what Send again does; Resume's warning without "does not know its
// plan", or shown with nothing in flight.
import { describe, it, expect } from 'vitest'
import {
  DECISION_FAILURE_REASONS,
  DECISION_REASON_WORDS,
  decisionNoticeText,
  decisionTabMarkText,
  parseDecisionNotices,
  resumeWarningText,
} from '../../../src/shared/canvas-decision-notice'

const LINE = 'Approved v3 · canvas 0123456789abcdef01234567'
const KEY = '0123456789abcdef01234567:v3:approved'

describe('what main sends, checked', () => {
  it('keeps well-formed notices and drops the rest', () => {
    const out = parseDecisionNotices([
      { key: KEY, line: LINE, reason: 'session-gone', ended: true, canvasId: '0123456789abcdef01234567' },
      { key: 'bad key!', line: LINE, ended: false },
      { key: KEY, line: `two${String.fromCharCode(10)}lines`, ended: false },
      { key: KEY, line: 'x'.repeat(401), ended: false },
      { key: KEY, line: LINE, reason: 'Not A Word', ended: 'yes', canvasId: '../x' },
      null,
      7,
    ])
    expect(out).toEqual([
      { key: KEY, line: LINE, reason: 'session-gone', ended: true, canvasId: '0123456789abcdef01234567' },
      { key: KEY, line: LINE, ended: false },
    ])
    expect(parseDecisionNotices({ key: KEY })).toEqual([])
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
