// 2.1.3-beta.31 (planning #536, RC3 and the fetching lead; plan section 3.4,
// lane L7): canvas_review, canvas_version_verdict and canvas_snapshot take the
// canvas id the marker line names, and answer for a completed canvas too.
// The losses of 6 Dec: an approval completed the canvas and detached the
// session's pointer, so canvas_version_verdict and canvas_snapshot answered
// "no canvas" and no tool could see "v3 approved"; and canvas_review R1 fell
// back to the session's NEWEST completed canvas, which after the owner
// completed a second canvas was another canvas's R1.
// Here: by id, the named canvas answers (the store reads only a canvas the
// session owns: getOwnCanvasState); another session's id is refused; the
// review reply names the canvas that answered; a status read lists the
// versions' verdicts of a completed canvas; a write to a completed canvas is
// refused with its verdicts read instead.
// Mutants this must catch: the review read through the newest-completed
// fallback when an id is named; the id not passed to the store; a write
// recorded on a completed canvas; a status that records.
import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  registerCanvasTools,
  runCanvasReview,
  runCanvasSnapshot,
  type CanvasToolDeps,
} from '../../../src/main/canvas-mcp-tool'
import type { CanvasSnapshotResult, CanvasState, CanvasVersion } from '../../../src/shared/canvas'

const SID = 'sess-mine'
const version = (id: string, verdict?: CanvasVersion['verdict']): CanvasVersion => ({
  id, mode: 'design', createdAt: '2026-12-06T00:00:00Z', source: { mode: 'design', entry: 'index.html' }, ...(verdict ? { verdict } : {}),
})
/** The Machines canvas: R1 rejected on it, then completed by the owner. */
const MACHINES: CanvasState = {
  canvasId: 'cb62c42e6367e49333d8ba7e', sessionId: SID, activeVersionId: 'v1',
  versions: [version('v1', { state: 'rejected', at: '2026-12-06T12:56:38Z', by: 'user', note: 'NOTE-TEXT-NEVER-LISTED' })],
  completed: { at: '2026-12-06T14:45:02Z', by: 'user' } as CanvasState['completed'],
}
/** The Identities canvas: completed four seconds later, so the NEWEST one. */
const IDENTITIES: CanvasState = {
  canvasId: 'a0b1c2d3e4f5a6b7c8d9e0f1', sessionId: SID, activeVersionId: 'v3',
  versions: [version('v1', { state: 'superseded', at: 'x', by: 'system' }), version('v3', { state: 'approved', at: 'y', by: 'user' })],
  completed: { at: '2026-12-06T14:45:06Z', by: 'user' } as CanvasState['completed'],
}
const FOREIGN = 'ffffffffffffffffffffffff'
/** What this session owns, by id (canvas-store getOwnCanvasStateById). */
const owned = new Map([[MACHINES.canvasId, MACHINES], [IDENTITIES.canvasId, IDENTITIES]])

function payloadFor(canvasId: string, reviewId: string) {
  return {
    payload: {
      review: { id: reviewId, status: 'submitted', versionId: 'v1', decision: 'reject', canvas: { canvasId, sessionId: SID } },
      annotations: [],
      generalNotes: [{ id: 'a1', scope: 'general', state: 'open', note: `the note on ${canvasId}` }],
      attachments: [],
    },
    attachmentFiles: [],
    evidenceFiles: [],
    submittedReviewIds: [reviewId],
  }
}

function deps(over: Partial<CanvasToolDeps> = {}): CanvasToolDeps & { reads: Array<[string, string, string | undefined]>; snaps: string[]; verdicts: string[] } {
  const reads: Array<[string, string, string | undefined]> = []
  const snaps: string[] = []
  const verdicts: string[] = []
  const d = {
    // Both canvases completed: the session has no current canvas.
    getCanvasState: () => null,
    getLastCompletedCanvasState: () => IDENTITIES,
    getOwnCanvasState: (sessionId: string, canvasId: string) => (sessionId === SID ? owned.get(canvasId) ?? null : null),
    requestSnapshot: async (args: { canvasId: string }) => { snaps.push(args.canvasId); return { viewport: { width: 10, height: 10, dpr: 1 }, root: { ref: 'e0', role: 'document', name: 'x', box: { x: 0, y: 0, width: 10, height: 10 }, children: [] } } as CanvasSnapshotResult },
    renderVersion: () => ({ canvasId: 'x', versionId: 'v1' }),
    getReviewPayload: (sessionId: string, reviewId: string, canvasId?: string) => {
      reads.push([sessionId, reviewId, canvasId])
      // The store's own fallback with no id: the newest completed canvas.
      return payloadFor(canvasId ?? IDENTITIES.canvasId, reviewId)
    },
    readAttachment: () => { throw new Error('none') },
    readDesignFile: () => { throw new Error('none') },
    markAddressed: () => ({ addressed: [], skipped: [], refused: [] }),
    closeByAgent: () => ({ closed: [], skipped: [], reviewClosed: false }),
    getReviewCounts: () => null,
    canvasRootsForSession: () => ({ project: null, worktree: null, worktreePending: false }),
    setVersionVerdict: (_s: string, v: string | undefined, dec: { state: string }) => { verdicts.push(`${v}:${dec.state}`); return IDENTITIES },
    ...over,
  } as unknown as CanvasToolDeps
  return Object.assign(d, { reads, snaps, verdicts })
}

describe('canvas_review by canvas id, after both canvases were completed', () => {
  it('reads R1 of the canvas the marker names, not the newest completed canvas\'s R1, and names the canvas that answered', async () => {
    const d = deps()
    const r = await runCanvasReview({ reviewId: 'R1', canvasId: MACHINES.canvasId }, SID, d)
    expect(r.isError).toBe(false)
    expect(d.reads).toEqual([[SID, 'R1', MACHINES.canvasId]])
    expect(r.text).toContain(`the note on ${MACHINES.canvasId}`)
    expect(r.text).toContain(`canvas ${MACHINES.canvasId}, completed`)
  })

  it('with no id, the newest completed canvas as before (#573), and the reply says which', async () => {
    const d = deps()
    const r = await runCanvasReview({ reviewId: 'R1' }, SID, d)
    expect(d.reads).toEqual([[SID, 'R1', undefined]])
    expect(r.text).toContain(`canvas ${IDENTITIES.canvasId}, completed`)
  })

  it('another session\'s canvas id is refused, and no review is read', async () => {
    const d = deps()
    const r = await runCanvasReview({ reviewId: 'R1', canvasId: FOREIGN }, SID, d)
    expect(r).toMatchObject({ isError: true, text: 'That canvasId does not belong to this session.' })
    expect(d.reads).toEqual([])
  })

  it('an id of another shape is refused, never followed', async () => {
    for (const canvasId of [['x'], { id: MACHINES.canvasId }, 7]) {
      const d = deps()
      const r = await runCanvasReview({ reviewId: 'R1', canvasId }, SID, d)
      expect(r.isError).toBe(true)
      expect(d.reads).toEqual([])
    }
  })
})

describe('canvas_snapshot by canvas id', () => {
  it('captures a completed canvas this session owns', async () => {
    const d = deps()
    const r = await runCanvasSnapshot({ canvasId: IDENTITIES.canvasId }, SID, d)
    expect(r.isError).toBe(false)
    expect(d.snaps).toEqual([IDENTITIES.canvasId])
  })

  it('refuses another session\'s, and captures nothing', async () => {
    const d = deps()
    const r = await runCanvasSnapshot({ canvasId: FOREIGN }, SID, d)
    expect(r).toEqual({ text: 'That canvasId does not belong to this session.', isError: true })
    expect(d.snaps).toEqual([])
  })
})

describe('canvas_version_verdict by canvas id', () => {
  function verdictTool(d: CanvasToolDeps) {
    const tools: Record<string, (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>> = {}
    registerCanvasTools({ tool: (name: string, _d: string, _s: unknown, h: (a: unknown) => Promise<never>) => { tools[name] = h } }, z, () => SID, d)
    return tools.canvas_version_verdict
  }

  it('status on a completed canvas lists each version\'s verdict, store words only, and records nothing', async () => {
    const d = deps()
    const r = await verdictTool(d)({ action: 'status', canvasId: IDENTITIES.canvasId })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).toBe(`canvas ${IDENTITIES.canvasId} (completed): v1 superseded, v3 approved.`)
    expect(d.verdicts).toEqual([])
    const m = await verdictTool(d)({ action: 'status', canvasId: MACHINES.canvasId, versionId: 'v1' })
    expect(m.content[0].text).toBe(`canvas ${MACHINES.canvasId} (completed): v1 rejected.`)
    expect(m.content[0].text).not.toContain('NOTE-TEXT-NEVER-LISTED')
  })

  it('a write naming a completed canvas is refused with its verdicts, and nothing is recorded', async () => {
    const d = deps()
    const r = await verdictTool(d)({ action: 'approved', canvasId: IDENTITIES.canvasId, versionId: 'v3' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toBe(`Nothing was recorded: that canvas is completed. Its verdicts, canvas ${IDENTITIES.canvasId} (completed): v3 approved.`)
    expect(d.verdicts).toEqual([])
  })

  it('status with no canvas open and no id says to pass the id', async () => {
    const r = await verdictTool(deps())({ action: 'status' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Pass the canvasId the chat marker names/)
  })

  it('another session\'s canvas is refused', async () => {
    const d = deps()
    const r = await verdictTool(d)({ action: 'status', canvasId: FOREIGN })
    expect(r).toMatchObject({ isError: true, content: [{ text: 'That canvasId does not belong to this session.' }] })
  })

  it('a write naming the canvas open in this session goes on as before', async () => {
    const open: CanvasState = { ...IDENTITIES, completed: undefined }
    const d = deps({ getCanvasState: () => open })
    const r = await verdictTool(d)({ action: 'approved', canvasId: open.canvasId, versionId: 'v3' })
    expect(r.isError).toBeFalsy()
    expect(d.verdicts).toEqual(['v3:approved'])
  })
})

// beta.37 CANVASFIX (the canvas tickets on decisions reaching the session): an
// approval completes the canvas and takes it off the session, so a reopen on
// the user's word ("that approval was a mistake, reopen it") was refused with
// "no canvas for this session", or with the canvas's verdicts and nothing
// done. Now a reopen naming a canvas this session completed brings it back
// and opens the version again, when no other canvas of the session is open;
// otherwise the refusal says what the user clicks. Never another session's.
// Mutants this must catch: the completed canvas not brought back first; a
// completed canvas brought back while another one is open; the refusal with
// no id still the store's "no canvas for this session".
describe('canvas_version_verdict reopen of a canvas an approval completed', () => {
  function verdictTool(d: CanvasToolDeps) {
    const tools: Record<string, (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>> = {}
    registerCanvasTools({ tool: (name: string, _d: string, _s: unknown, h: (a: unknown) => Promise<never>) => { tools[name] = h } }, z, () => SID, d)
    return tools.canvas_version_verdict
  }
  /** The store's own two steps, recorded: the canvas back in play (it is the
   *  session's open canvas from then on), then the version reopened on the
   *  session's open canvas. */
  function reopening(open: CanvasState | null = null) {
    const calls: string[] = []
    let current = open
    const d = deps({
      getCanvasState: () => current,
      reopenCompleted: (sessionId: string, canvasId: string) => {
        calls.push(`canvas ${sessionId} ${canvasId}`)
        const named = owned.get(canvasId)
        if (sessionId !== SID || !named) return { error: 'not this session’s canvas' }
        current = { ...named, completed: undefined }
        return current
      },
      reopenVersion: (sessionId: string, versionId: string) => {
        calls.push(`version ${sessionId} ${versionId}`)
        return current ? { state: current, withdrawn: [] } : { error: 'no canvas for this session' }
      },
    } as unknown as Partial<CanvasToolDeps>)
    return { d, calls }
  }

  it('named by id, with no canvas open in this session: the canvas comes back, then the version is open for review again', async () => {
    const { d, calls } = reopening()
    const r = await verdictTool(d)({ action: 'reopen', versionId: 'v3', canvasId: IDENTITIES.canvasId })
    expect(r.isError).toBeFalsy()
    expect(calls).toEqual([`canvas ${SID} ${IDENTITIES.canvasId}`, `version ${SID} v3`])
    expect(r.content[0].text).toMatch(/v3 is open for review again/)
  })

  it('with no id and no canvas open: says to pass the id the chat line names, and reopens nothing', async () => {
    const { d, calls } = reopening()
    const r = await verdictTool(d)({ action: 'reopen', versionId: 'v3' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Pass the canvasId the chat line names/)
    expect(r.content[0].text).not.toContain('no canvas for this session')
    expect(calls).toEqual([])
  })

  it('named by id while another canvas of this session is open: refused with what the user clicks, and nothing reopened', async () => {
    const other: CanvasState = { ...MACHINES, canvasId: 'b0b1b2b3b4b5b6b7b8b9c0c1', completed: undefined }
    const { d, calls } = reopening(other)
    const r = await verdictTool(d)({ action: 'reopen', versionId: 'v3', canvasId: IDENTITIES.canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Canvas library/)
    expect(r.content[0].text).toMatch(/Reopen on its row/)
    expect(calls).toEqual([])
  })

  it('named by id, not completed and not the one open (filed earlier): refused with what the user clicks, and nothing reopened', async () => {
    const filed: CanvasState = { ...MACHINES, completed: undefined }
    const { d, calls } = reopening()
    const r = await verdictTool({ ...d, getOwnCanvasState: (s: string, c: string) => (s === SID && c === filed.canvasId ? filed : null) } as CanvasToolDeps)({ action: 'reopen', versionId: 'v1', canvasId: filed.canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Open on its row in the Canvas library/)
    expect(calls).toEqual([])
  })

  it("another session's canvas: refused as not this session's, and nothing reopened", async () => {
    const { d, calls } = reopening()
    const r = await verdictTool(d)({ action: 'reopen', versionId: 'v1', canvasId: FOREIGN })
    expect(r).toMatchObject({ isError: true, content: [{ text: 'That canvasId does not belong to this session.' }] })
    expect(calls).toEqual([])
  })

  it('naming the canvas open in this session, or no id with one open: the version is reopened there, and no canvas is brought back', async () => {
    const open: CanvasState = { ...IDENTITIES, completed: undefined }
    for (const args of [{ action: 'reopen', versionId: 'v3', canvasId: open.canvasId }, { action: 'reopen', versionId: 'v3' }]) {
      const { d, calls } = reopening(open)
      const r = await verdictTool(d)(args)
      expect(r.isError).toBeFalsy()
      expect(calls).toEqual([`version ${SID} v3`])
      expect(r.content[0].text).not.toMatch(/back in play/)
    }
  })

  it('a canvas brought back whose version then cannot be reopened: says the canvas is back and why the version is not', async () => {
    const { d, calls } = reopening()
    const r = await verdictTool({ ...d, reopenVersion: (sid: string, vid: string) => { calls.push(`version ${sid} ${vid}`); return { error: 'that version is not part of a reviewable artifact' } } } as CanvasToolDeps)({ action: 'reopen', versionId: 'v3', canvasId: IDENTITIES.canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toBe(`Canvas ${IDENTITIES.canvasId} is back in play, but v3 could not be reopened: that version is not part of a reviewable artifact`)
    expect(calls).toEqual([`canvas ${SID} ${IDENTITIES.canvasId}`, `version ${SID} v3`])
  })

  it('a wiring without the completed-canvas reopen: refused with what the user clicks, and nothing reopened', async () => {
    const { d, calls } = reopening()
    const r = await verdictTool({ ...d, reopenCompleted: undefined } as CanvasToolDeps)({ action: 'reopen', versionId: 'v3', canvasId: IDENTITIES.canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Reopen on its row in the Canvas library/)
    expect(calls).toEqual([])
  })
})

// beta.37 CANVASFIX: canvas_snapshot with no id, once an approval completed the
// session's canvas, said "no rendered canvas yet. Render one first", which
// sends the agent to render again. It says to pass the id the line names.
describe('canvas_snapshot with no id after a completion', () => {
  it('says to pass the canvasId the chat line names, never to render one first', async () => {
    const r = await runCanvasSnapshot({}, SID, deps())
    expect(r.isError).toBe(true)
    expect(r.text).toMatch(/Pass the canvasId the chat line names/)
    expect(r.text).not.toMatch(/Render one first/)
    // Review round: nor is the agent left to read "pass the id" as the only
    // way on; new work still starts with a new canvas.
    expect(r.text).toMatch(/for new work, render a new canvas/)
  })

  it('no canvas completed, or a read that throws: the words are as before (render one first)', async () => {
    for (const last of [() => null, () => { throw new Error('unreadable') }]) {
      const r = await runCanvasSnapshot({}, SID, deps({ getLastCompletedCanvasState: last }))
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(/Render one first/)
    }
  })
})
