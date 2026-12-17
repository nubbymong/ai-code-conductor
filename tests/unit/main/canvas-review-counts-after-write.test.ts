/**
 * A write of a canvas's reviews.json is in the counts at once, whatever the counts had kept of it
 * (FRZ40 pull request 2, 2.1.3-beta.40).
 *
 * The counts (getReviewCountsForCanvas) answer from a small memo of the file's TEXT after the first
 * read (canvas-review-counts-memo.test.ts holds the memo itself). What keeps the counts true is that
 * every write of the file (persist) drops the canvas from the memo. The memo test reaches persist only
 * through a rebind or a settle, which drop it themselves; here the writes are the ones the store makes
 * on its own API on a real canvas: a note added and a round sent (a loaded canvas is answered from its
 * record, so these hold the figures true whatever the memo says), and the owner re-stamp of the session
 * reader (loadRecord), which writes the file without any drop of its own: only persist forgets the
 * canvas there, so the case that shows it is the one that looks at what the memo still holds.
 *
 * The folder-hardening writers stand in with what they do for these paths (stage, then rename): the
 * real ones change access lists, which a unit test must not.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-counts-after-write-'))
  return { getResourcesDirectory: () => dir }
})
vi.mock('../../../src/main/account-profiles', async () => {
  const real = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      const staged = `${file}.stub.tmp`
      real.writeFileSync(staged, data, { flag: 'w' })
      real.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { real.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => true,
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
  }
})

const { getResourcesDirectory } = await import('../../../src/main/ipc/setup-handlers')
const canvasStore = await import('../../../src/main/canvas/canvas-store')
const store = await import('../../../src/main/canvas/canvas-review-store')

const OWNER = 'a1b2c3d4e5f6a7b8c9d0e1f2'

function seed(): { canvasId: string; versionId: string } {
  const { canvasId, versionId } = canvasStore.renderVersion(OWNER, { mode: 'design', html: '<!doctype html><p>page</p>' })
  return { canvasId, versionId }
}
const note = (versionId: string, text: string) => ({ scope: 'general' as const, note: text, versionId })

beforeEach(() => {
  store._resetCanvasReviewStoreForTest()
  canvasStore._resetCanvasStoreForTest()
  fs.rmSync(path.join(getResourcesDirectory(), 'canvas'), { recursive: true, force: true })
})
afterAll(() => {
  try { fs.rmSync(getResourcesDirectory(), { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('the counts follow every write of reviews.json', () => {
  it('a note added after the counts were read is counted at once, and so is each one after it', () => {
    const { canvasId, versionId } = seed()
    store.upsertAnnotation(OWNER, note(versionId, 'first'))
    expect(store.getReviewCountsForCanvas(canvasId)?.draftNotes).toBe(1)
    store.upsertAnnotation(OWNER, note(versionId, 'second'))
    expect(store.getReviewCountsForCanvas(canvasId)?.draftNotes).toBe(2)
    store.upsertAnnotation(OWNER, note(versionId, 'third'))
    expect(store.getReviewCountsForCanvas(canvasId)?.draftNotes).toBe(3)
  })

  it('a round sent after the counts were read moves the draft notes to open ones at once', () => {
    const { canvasId, versionId } = seed()
    store.upsertAnnotation(OWNER, note(versionId, 'first'))
    const state = store.upsertAnnotation(OWNER, note(versionId, 'second')).state
    expect(store.getReviewCountsForCanvas(canvasId)).toMatchObject({ draftNotes: 2, openNotes: 0 })
    const draftId = state.reviews.find((r) => r.status === 'draft')?.id as string
    store.submitReview(OWNER, draftId, [], 'reject')
    expect(store.getReviewCountsForCanvas(canvasId)).toMatchObject({ draftNotes: 0, openNotes: 2 })
  })

  it('the owner re-stamp of the session reader writes the file, and the canvas is no longer held in the memo (only persist forgets it there)', () => {
    const { canvasId, versionId } = seed()
    store.upsertAnnotation(OWNER, note(versionId, 'first'))
    store.upsertAnnotation(OWNER, note(versionId, 'second'))
    // The canvas moves to another session and its reviews have not caught up (a resume, before the rebind).
    const OTHER = 'f9e8d7c6b5a4f3e2d1c0b9a8'
    expect(canvasStore.resumeCanvasForSession(OTHER, canvasId, OWNER, { isSessionLive: () => false })).toMatchObject({ ok: true, canvasId })
    store._resetCanvasReviewStoreForTest() // a restart: nothing loaded, nothing kept
    expect(store.getReviewCountsForCanvas(canvasId)?.draftNotes).toBe(2) // the memo holds the file's text now
    expect(store._reviewStoreHeldForTest().memo).toEqual([canvasId])
    const before = JSON.parse(fs.readFileSync(path.join(getResourcesDirectory(), 'canvas', canvasId, 'reviews.json'), 'utf8')).sessionId
    expect(before).toBe(OWNER)
    expect(store.getReviewStateForSession(OTHER)?.canvasId).toBe(canvasId) // loadRecord: re-stamps and writes
    expect(JSON.parse(fs.readFileSync(path.join(getResourcesDirectory(), 'canvas', canvasId, 'reviews.json'), 'utf8')).sessionId).toBe(OTHER)
    expect(store._reviewStoreHeldForTest().memo, 'the write of the file dropped what the counts kept of it').toEqual([])
  })

  it('the file on disk and the counts say the same after each write (a restart reads what was kept)', () => {
    const { canvasId, versionId } = seed()
    store.upsertAnnotation(OWNER, note(versionId, 'first'))
    store.getReviewCountsForCanvas(canvasId)
    store.upsertAnnotation(OWNER, note(versionId, 'second'))
    const kept = store.getReviewCountsForCanvas(canvasId)
    store._resetCanvasReviewStoreForTest() // a restart: nothing kept, the file read afresh
    expect(store.getReviewCountsForCanvas(canvasId)).toEqual(kept)
  })
})
