// HOST QUARANTINE: changes ACLs on temp folders (through the app's own folder hardening). [CI] [VM] only -- never run on the owner's machine.
// 2.1.3-beta.37 (canvas decisions lane, review round): the chain behind
// canvas_version_verdict reopen of a canvas an approval completed, through the
// REAL stores (temp resources dir): render -> approve -> complete -> the tool's
// reopen with the canvas id -> the canvas is back as the session's open canvas
// with the version awaiting review.
//
// The unit tests of the tool (canvas-tools-by-canvas-id.test.ts) build it with
// stand-ins that ASSUME the brought-back canvas becomes the session's open
// one; the real store does that only when the session has no open canvas
// (canvas-store.ts reopenCompletedCanvas, sessionIndex). This pins it against
// the real thing, with the tool's deps wired as conductor-mcp-server.ts wires
// them (that wiring itself is pinned by conductor-mcp-canvas-reopen-wiring.test.ts):
//  - the approved, completed canvas comes back, is the session's open canvas,
//    and its version is open for review again, the approval kept in the audit
//    trail;
//  - with another canvas of the session open, nothing changes: the completed
//    canvas stays completed and the other stays open;
//  - another session's canvas is refused and stays as it was.
// Mutants this must catch: the canvas not brought back before the version; a
// completed canvas brought back while another is open; the owner check
// dropped (another session's canvas comes back).
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })

import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { z } from 'zod'
import type { CanvasToolDeps } from '../../../src/main/canvas-mcp-tool'

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-reopen-chain-'))
  return { getResourcesDirectory: () => dir }
})

const { getResourcesDirectory } = await import('../../../src/main/ipc/setup-handlers')
const canvasStore = await import('../../../src/main/canvas/canvas-store')
const reviewStore = await import('../../../src/main/canvas/canvas-review-store')
const completion = await import('../../../src/main/canvas/canvas-completion')
const { registerCanvasTools } = await import('../../../src/main/canvas-mcp-tool')

const SID = 'f37baaaaaaaaaaaaaaaaaaaa'
const OTHER_SID = 'f37bbbbbbbbbbbbbbbbbbbbb'
let seq = 0

beforeEach(() => {
  canvasStore._resetCanvasStoreForTest()
  reviewStore._resetCanvasReviewStoreForTest()
  fs.rmSync(path.join(getResourcesDirectory(), 'canvas'), { recursive: true, force: true })
})
afterAll(() => {
  try {
    fs.rmSync(getResourcesDirectory(), { recursive: true, force: true })
  } catch {
    /* best-effort */
  }
})

/** Render -> one general note -> submit as an APPROVAL -> complete (the pane's
 *  auto-complete path lands on the same store call). */
function approvedAndCompleted(sessionId: string): { canvasId: string } {
  const r = canvasStore.renderVersion(sessionId, { mode: 'design', html: '<!doctype html><p>page</p>', title: `Approved subject ${++seq}` })
  reviewStore.upsertAnnotation(sessionId, { scope: 'general', note: 'looks right', versionId: r.versionId })
  reviewStore.submitReview(sessionId, reviewStore.getReviewStateForSession(sessionId)!.reviews[0].id, [], 'approve')
  const done = canvasStore.setCanvasCompleted(r.canvasId, 'user', sessionId)
  expect('error' in done).toBe(false)
  return { canvasId: r.canvasId }
}

/** canvas_version_verdict as the conductor server registers it: the session is
 *  the connection's, and the deps are the real store's. */
function verdictTool(sessionId: string) {
  const tools: Record<string, (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>> = {}
  const deps = {
    getCanvasState: (s: string) => canvasStore.getCanvasStateForSession(s),
    getOwnCanvasState: (s: string, c: string) => canvasStore.getOwnCanvasStateById(s, c),
    reopenVersion: (s: string, v: string) => canvasStore.reopenVersionForReview(s, v, 'agent-chat'),
    reopenCompleted: (s: string, c: string) => completion.reopenCanvasGuarded(c, s),
    settleSuperseded: (c: string, ids: string[]) => reviewStore.settleReviewsForSupersededVersions(c, ids),
  } as unknown as CanvasToolDeps
  registerCanvasTools({ tool: (name: string, _d: string, _s: unknown, h: (a: unknown) => Promise<never>) => { tools[name] = h } }, z, () => sessionId, deps)
  return tools.canvas_version_verdict
}

describe('canvas_version_verdict reopen of an approved, completed canvas, through the real stores', () => {
  it('the canvas comes back as the session\'s open canvas, with the version awaiting review and the approval in the audit trail', async () => {
    const { canvasId } = approvedAndCompleted(SID)
    // The state an approval leaves: no open canvas, the canvas completed.
    expect(canvasStore.getCanvasStateForSession(SID)).toBeNull()
    expect(canvasStore.getOwnCanvasStateById(SID, canvasId)?.completed).toBeDefined()

    const r = await verdictTool(SID)({ action: 'reopen', versionId: 'v1', canvasId })
    expect(r.isError).toBeFalsy()
    expect(r.content[0].text).toMatch(/is back in play/)
    expect(r.content[0].text).toMatch(/v1 is open for review again/)

    const open = canvasStore.getCanvasStateForSession(SID)
    expect(open?.canvasId).toBe(canvasId)
    expect(open?.completed).toBeUndefined()
    expect(open?.awaitingReview?.versionId).toBe('v1')
    const v1 = open?.versions.find((v) => v.id === 'v1')
    expect(v1?.verdict).toBeUndefined()
    expect(v1?.priorVerdicts?.some((p) => p.state === 'approved')).toBe(true)
    expect(canvasStore.getLastCompletedCanvasStateForSession(SID)).toBeNull()
  })

  it('with another canvas of the session open: refused with what the user clicks, and nothing changes', async () => {
    const { canvasId } = approvedAndCompleted(SID)
    // The agent starts new work: a new canvas, now the session's open one.
    const next = canvasStore.renderVersion(SID, { mode: 'design', html: '<!doctype html><p>next</p>', title: 'Next subject' })
    expect(canvasStore.getCanvasStateForSession(SID)?.canvasId).toBe(next.canvasId)

    const r = await verdictTool(SID)({ action: 'reopen', versionId: 'v1', canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Reopen on its row in the Canvas library/)
    expect(canvasStore.getCanvasStateForSession(SID)?.canvasId).toBe(next.canvasId)
    expect(canvasStore.getOwnCanvasStateById(SID, canvasId)?.completed).toBeDefined()
  })

  it('another session\'s canvas is refused, and stays completed', async () => {
    const theirs = approvedAndCompleted(OTHER_SID)
    const r = await verdictTool(SID)({ action: 'reopen', versionId: 'v1', canvasId: theirs.canvasId })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toBe('That canvasId does not belong to this session.')
    expect(canvasStore.getOwnCanvasStateById(OTHER_SID, theirs.canvasId)?.completed).toBeDefined()
    expect(canvasStore.getCanvasStateForSession(OTHER_SID)).toBeNull()
  })
})
