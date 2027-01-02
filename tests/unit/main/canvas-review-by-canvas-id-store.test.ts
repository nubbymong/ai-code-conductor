// HOST QUARANTINE: changes ACLs on temp folders (through the app's own folder hardening). [CI] [VM] only -- never run on the owner's machine.
// 2.1.3-beta.31 (RC3 and the fetching lead; lane L7): the
// stores answer a review or a canvas by the id the marker line names, only
// for the session that owns it. The 6 Dec sequence: the owner completed the
// Machines canvas (its R1 a rejection with a note), then four seconds later
// the old Identities canvas (its own R1). `getReviewPayload(sid, 'R1')`
// falls back to the NEWEST completed canvas and answers Identities' R1;
// by id, Machines' R1 answers. Another session's id answers nothing.
// Mutants this must catch: getOwnCanvasStateById without its owner check;
// getReviewPayload ignoring the id (the fallback answers).
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-536-'))
  return { getResourcesDirectory: () => dir }
})

const canvasStore = await import('../../../src/main/canvas/canvas-store')
const reviewStore = await import('../../../src/main/canvas/canvas-review-store')

const SID = 'b536aaaaaaaaaaaaaaaaaaaa'
const OTHER_SID = 'b536bbbbbbbbbbbbbbbbbbbb'
let seq = 0

/** Render, one general note, submit with `decision`, then complete. */
function decidedAndCompleted(sessionId: string, note: string, decision: 'approve' | 'reject'): { canvasId: string; reviewId: string } {
  const r = canvasStore.renderVersion(sessionId, { mode: 'design', html: '<!doctype html><p>page</p>', title: `Subject ${++seq}` })
  reviewStore.upsertAnnotation(sessionId, { scope: 'general', note, versionId: r.versionId })
  const submitted = reviewStore.submitReview(sessionId, reviewStore.getReviewStateForSession(sessionId)!.reviews[0].id, [], decision)
  const reviewId = submitted.reviews.find((rv) => rv.status !== 'draft')!.id
  const done = canvasStore.setCanvasCompleted(r.canvasId, 'user', sessionId)
  expect('error' in done).toBe(false)
  return { canvasId: r.canvasId, reviewId }
}

const notesOf = (out: ReturnType<typeof reviewStore.getReviewPayload>): string => [...out.payload.generalNotes, ...out.payload.annotations].map((a) => a.note).join(' ')

describe('a review by the canvas the marker names, after a second canvas was completed', () => {
  it('answers the named canvas\'s R1, where the fallback answers the newest completed canvas\'s', () => {
    const machines = decidedAndCompleted(SID, 'MACHINES-NOTE', 'reject')
    const identities = decidedAndCompleted(SID, 'IDENTITIES-NOTE', 'approve')
    expect(machines.reviewId).toBe(identities.reviewId)
    expect(notesOf(reviewStore.getReviewPayload(SID, machines.reviewId))).toContain('IDENTITIES-NOTE')
    const byId = reviewStore.getReviewPayload(SID, machines.reviewId, machines.canvasId)
    expect(byId.payload.review.canvas.canvasId).toBe(machines.canvasId)
    expect(notesOf(byId)).toContain('MACHINES-NOTE')
    expect(notesOf(byId)).not.toContain('IDENTITIES-NOTE')
  })

  it('another session\'s canvas id answers nothing: no canvas, and none of its notes', () => {
    const victim = decidedAndCompleted(SID, 'VICTIM-PRIVATE-NOTE', 'reject')
    decidedAndCompleted(OTHER_SID, 'own note', 'reject')
    expect(() => reviewStore.getReviewPayload(OTHER_SID, victim.reviewId, victim.canvasId)).toThrowError(/no canvas for session/)
    expect(canvasStore.getOwnCanvasStateById(OTHER_SID, victim.canvasId)).toBeNull()
    expect(canvasStore.getOwnCanvasStateById(SID, victim.canvasId)?.canvasId).toBe(victim.canvasId)
  })

  it('reads by id never write: the completed canvas still refuses a new note', () => {
    const c = decidedAndCompleted(SID, 'n', 'approve')
    expect(canvasStore.getOwnCanvasStateById(SID, c.canvasId)?.completed).toBeTruthy()
    expect(() => reviewStore.upsertAnnotation(SID, { scope: 'general', note: 'late', versionId: 'v1' })).toThrowError(/no canvas for session/)
  })

  it('an unknown id, or an id of another shape, answers nothing', () => {
    expect(canvasStore.getOwnCanvasStateById(SID, 'f'.repeat(24))).toBeNull()
    expect(canvasStore.getOwnCanvasStateById(SID, '../x')).toBeNull()
    expect(canvasStore.getOwnCanvasStateById('not a session', 'f'.repeat(24))).toBeNull()
  })
})
