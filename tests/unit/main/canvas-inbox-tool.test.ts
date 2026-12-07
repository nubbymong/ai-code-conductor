// 2.1.3-beta.31 (planning #536, plan section 3.4, lane L7): canvas_inbox, the
// agent's pull of its session's canvas decisions that have not reached it.
// Through the app's real record (decision-inbox.ts): each decision is claimed
// BEFORE it is listed, so a listed one is delivered ("pulled") and nothing
// types or hands it again; one whose offer is open (a hook reply carrying it,
// or a typing that holds its claim) is named as arriving, not listed and not
// lost. Only the bound session's decisions; the words are the app's lines.
// Fix round 1 (review NIT): a line is listed only when it reads as the
// canvas's own shape and names exactly the decision its key names; any other
// is listed by its key alone.
// Mutants this must catch: a list that does not claim (the item stays
// waiting, typed again later); an open offer listed as delivered; the tool
// reading another session; a line listed whatever it names.
import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { DecisionInbox, type DecisionInboxDeps } from '../../../src/main/canvas/decision-inbox'
import { registerCanvasTools, runCanvasInbox, type CanvasToolDeps } from '../../../src/main/canvas-mcp-tool'
import { reviewMarkerLineFor, approvalMarkerLineFor } from '../../../src/shared/canvas-marker-line'

const SID = 'tab-one'
const OTHER = 'tab-two'
const CANVAS = '0123456789abcdef01234567'

/** The app's record, on the gateway's route (a hook reply carries items). */
function gatewayInbox(): DecisionInbox {
  const deps: DecisionInboxDeps = { route: () => ({ route: 'gateway' }), takesHookReply: () => true }
  return new DecisionInbox(deps)
}

function toolDeps(inbox: DecisionInbox | null): CanvasToolDeps {
  return ({
    getCanvasState: () => null,
    ...(inbox ? { pullDecisions: (sid: string) => inbox.pull(sid) } : {}),
  } as unknown) as CanvasToolDeps
}

function inboxTool(deps: CanvasToolDeps, bound: string | null = SID) {
  const tools: Record<string, (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>> = {}
  registerCanvasTools({ tool: (name: string, _d: string, _s: unknown, h: (a: unknown) => Promise<never>) => { tools[name] = h } }, z, () => bound, deps)
  return tools.canvas_inbox
}

describe('canvas_inbox', () => {
  it('claims each decision before it lists it: a listed one is delivered and never typed or handed again', async () => {
    const inbox = gatewayInbox()
    const review = reviewMarkerLineFor('R3', 5, CANVAS)
    const approval = approvalMarkerLineFor('v3', CANVAS)
    const a = inbox.file(SID, review, CANVAS, undefined, { reviewId: 'R3' }).key
    const b = inbox.file(SID, approval, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' }).key
    const r = await inboxTool(toolDeps(inbox))({})
    expect(r.isError).toBeFalsy()
    const text = r.content[0].text
    expect(text).toContain(`- ${review}`)
    expect(text).toContain(`- ${approval}`)
    expect(text).toMatch(/Check each with the canvas-id tools before you act on it/)
    // Delivered by the pull: the typing's claim is refused and no hook reply carries them.
    expect(a).toBe(`${CANVAS}:R3`)
    expect(b).toBe(`${CANVAS}:v3:approved`)
    expect(inbox.get(SID, a)?.state).toBe('pulled')
    expect(inbox.get(SID, b)?.state).toBe('pulled')
    await expect(inbox.claim(SID, a)).resolves.toBe('done')
    expect(inbox.replyFor(SID, 'Stop')).toBeNull()
    // A second pull lists nothing: the same decision is one decision.
    expect((await inboxTool(toolDeps(inbox))({})).content[0].text).toBe('No canvas decision of this session is waiting for you.')
  })

  it('names one whose offer is open as arriving, and does not list it', async () => {
    const inbox = gatewayInbox()
    const a = inbox.file(SID, reviewMarkerLineFor('R1', 1, CANVAS), CANVAS, undefined, { reviewId: 'R1' }).key
    // A Stop's reply is carrying it right now.
    const reply = inbox.replyFor(SID, 'Stop')
    expect(reply?.keys).toEqual([a])
    const r = await inboxTool(toolDeps(inbox))({})
    const text = r.content[0].text
    expect(text).not.toContain('- Review R1')
    expect(text).toContain(`1 more being handed to you right now`)
    expect(text).toContain(a)
    expect(inbox.get(SID, a)?.state).toBe('offered')
  })

  it('lists only the bound session\'s decisions', async () => {
    const inbox = gatewayInbox()
    inbox.file(OTHER, reviewMarkerLineFor('R9', 2, CANVAS), CANVAS, undefined, { reviewId: 'R9' })
    const r = await inboxTool(toolDeps(inbox))({})
    expect(r.content[0].text).toBe('No canvas decision of this session is waiting for you.')
    expect(inbox.list(OTHER)[0].state).toBe('waiting')
  })

  it('with no bound session, or a wiring without the record, says so and lists nothing', async () => {
    const inbox = gatewayInbox()
    inbox.file(SID, reviewMarkerLineFor('R1', 1, CANVAS), CANVAS, undefined, { reviewId: 'R1' })
    expect((await inboxTool(toolDeps(inbox), null)({})).isError).toBe(true)
    expect(inbox.list(SID)[0].state).toBe('waiting')
    expect(await runCanvasInbox(SID, toolDeps(null))).toEqual({ text: 'This build cannot list canvas decisions.', isError: true })
  })

  it('lists a line only when it names its own decision; any other by its key alone', async () => {
    const own = reviewMarkerLineFor('R2', 1, CANVAS)
    const older = 'Review #4 - 2 notes - canvas_review R4'
    const deps = ({
      pullDecisions: async () => ({
        listed: [
          { key: `${CANVAS}:R2`, line: own },
          // Names another review than its key.
          { key: `${CANVAS}:R5`, line: reviewMarkerLineFor('R6', 1, CANVAS) },
          // Names another canvas.
          { key: `${CANVAS}:v3:approved`, line: approvalMarkerLineFor('v3', 'fedcba9876543210fedcba98') },
          // An older shape.
          { key: `${CANVAS}:R4`, line: older },
        ],
        arriving: [],
      }),
    } as unknown) as CanvasToolDeps
    const text = (await runCanvasInbox(SID, deps)).text
    expect(text).toContain(`- ${own}`)
    expect(text).toContain(`- decision ${CANVAS}:R5`)
    expect(text).not.toContain('Review R6')
    expect(text).toContain(`- decision ${CANVAS}:v3:approved`)
    expect(text).not.toContain('fedcba9876543210fedcba98')
    expect(text).toContain(`- decision ${CANVAS}:R4`)
    expect(text).not.toContain(older)
  })

  it('a record that throws is an error, not an empty inbox', async () => {
    const deps = ({ pullDecisions: async () => { throw new Error('boom') } } as unknown) as CanvasToolDeps
    expect(await runCanvasInbox(SID, deps)).toEqual({ text: 'Could not list the canvas decisions: the record could not be read.', isError: true })
  })
})
