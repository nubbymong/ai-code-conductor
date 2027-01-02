// The app log's canvas marks (#849, LEFT44): the canvas opened and closed (said
// by the window), a page rendered, a review sent and a version approved or
// rejected (all known in main) each write their mark once, on the next minute
// line, with no word of a note, of a canvas's title or of a name. Real stores
// over a temporary folder; made-up sessions, pages and notes.
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-canvas-marks-'))
  return { getResourcesDirectory: () => dir }
})
// Plain writes: no folder's permissions are changed by this file.
vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string | Uint8Array) => { nodeFs.writeFileSync(file, data) },
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
  }
})

const { getResourcesDirectory } = await import('../../../src/main/ipc/setup-handlers')
const store = await import('../../../src/main/canvas/canvas-store')
const reviews = await import('../../../src/main/canvas/canvas-review-store')
const { _resetLogMarksForTest, noteWindowMark, takeMarks } = await import('../../../src/main/log-marks')
const { runCanvasRender } = await import('../../../src/main/canvas-mcp-tool')

const SID = 'a1b2c3d4e5f6a7b8c9d0e1f2'
const TITLE = 'Umbrella stand'
const NOTE = 'the pelican is upside down'

const render = () => store.renderVersion(SID, { mode: 'design', html: '<!doctype html><p data-ux-id="p">x</p>', title: TITLE })
const note = (versionId: string) => reviews.upsertAnnotation(SID, { scope: 'general', note: NOTE, versionId })

beforeEach(() => {
  _resetLogMarksForTest()
  store._resetCanvasStoreForTest()
  reviews._resetCanvasReviewStoreForTest()
  fs.rmSync(path.join(getResourcesDirectory(), 'canvas'), { recursive: true, force: true })
})
afterAll(() => {
  try { fs.rmSync(getResourcesDirectory(), { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('the canvas\'s five steps, each a mark once', () => {
  it('open and close are the window\'s own, and nothing else is taken for them', () => {
    noteWindowMark('canvas', 1)
    noteWindowMark('canvas closed', 1)
    noteWindowMark('canvas closed', 'x')
    noteWindowMark('canvas closed', 2)
    noteWindowMark('canvas approved', 1)
    noteWindowMark('canvas review', 3)
    expect(takeMarks()).toEqual(['canvas 1', 'canvas closed 1'])
  })

  it('a render', async () => {
    const deps = { renderVersion: (sid: string, source: Parameters<typeof store.renderVersion>[1]) => store.renderVersion(sid, source), getReviewCounts: () => null, canvasRootsForSession: () => ({ project: null, worktree: null, worktreePending: false }) } as never
    const done = await runCanvasRender({ mode: 'design', html: '<!doctype html><p>hi</p>', title: TITLE }, SID, deps)
    expect(done.isError).toBe(false)
    expect(takeMarks()).toEqual(['canvas 1'])
  })

  it('a review sent says how many notes it has, and its decision is the rejection', () => {
    const { versionId } = render()
    note(versionId)
    const { state } = note(versionId)
    const draft = state.reviews.find((r) => r.status === 'draft')!
    takeMarks()
    reviews.submitReview(SID, draft.id, [], 'reject')
    const said = takeMarks()
    expect(said.sort()).toEqual(['canvas rejected 1', 'canvas review 1 (2 notes)'])
    expect(said.join(' ')).not.toContain('pelican')
    expect(said.join(' ')).not.toContain('Umbrella')
  })

  it('a review of one note says note', () => {
    const { versionId } = render()
    const { state } = note(versionId)
    takeMarks()
    reviews.submitReview(SID, state.reviews.find((r) => r.status === 'draft')!.id, [], 'approve')
    expect(takeMarks().sort()).toEqual(['canvas approved 1', 'canvas review 1 (1 note)'])
  })

  it('a version approved or rejected, by the person or relayed from the chat; a dismissed one is neither', () => {
    render()
    store.setVersionVerdict(SID, 'v1', { state: 'approved' }, 'user')
    expect(takeMarks()).toEqual(['canvas approved 1'])
    render()
    store.setVersionVerdict(SID, 'v2', { state: 'rejected', note: NOTE }, 'agent-chat')
    const rejected = takeMarks()
    expect(rejected).toEqual(['canvas rejected 1'])
    render()
    store.setVersionVerdict(SID, 'v3', { state: 'dismissed' }, 'user')
    expect(takeMarks()).toEqual([])
  })

  it('a refused verdict and a refused submit write nothing', () => {
    render()
    expect(store.setVersionVerdict(SID, 'v1', { state: 'rejected' }, 'user')).toHaveProperty('error')
    expect(() => reviews.submitReview(SID, 'R9', [], 'reject')).toThrow()
    expect(takeMarks()).toEqual([])
  })
})
