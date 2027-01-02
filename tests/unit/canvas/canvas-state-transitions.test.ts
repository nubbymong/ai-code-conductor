// THE TRANSITIONS of the one-state-per-row model (CANV39 PR 1): T1 to T16 and
// X1 to X7, through the REAL canvas store, review store, completion guard,
// session link and IPC handlers in a temp folder.
//
// WHAT THIS PINS. The row state (`deriveRowState`) is derived, never stored, so
// a transition is an edge of the real stores that moves a canvas from one
// derived state to another. Each test below asserts the derived state before and
// after the edge it names. Each REFUSED edge asserts the refusal words AND that
// the canvas's files (canvas.json and reviews.json, byte for byte) and its
// derived state are exactly what they were: a refusal that still wrote
// something is not a refusal.
//
// These pin today's store: PR 1 changes no behaviour. Each edge was shown red
// once against a mutant of the store line it pins (the mutants are named in the
// CONTEXT.d fragment) and is green on the base. T17 to T20 and X8 to X10 belong
// to the PRs that add the edges (close from Paused, questions as data).
//
// Not a quarantined test (no folder ACL is touched): the canvas records' signing key is fixed in the
// mock below, so the first canvas write does not create the install secret or
// change a folder's ACL (the pattern of canvas-readonly-boundary.test.ts).

import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { IPC } from '../../../src/shared/ipc-channels'
import type { CanvasModelRecord, CanvasRowState } from '../../../src/shared/canvas'
import { resumeRefusalText } from '../../../src/renderer/lib/canvasQueue'

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-canvas-transitions-'))
  return { getResourcesDirectory: () => dir }
})

vi.mock('../../../src/main/install-secret', async (importOriginal) => {
  const { createHmac } = await import('node:crypto')
  return {
    ...(await importOriginal<typeof import('../../../src/main/install-secret')>()),
    deriveInstallKey: (purpose: string) => createHmac('sha256', 'canvas-state-transitions').update(`ccc:${purpose}`, 'utf8').digest(),
  }
})

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn),
    on: () => undefined,
  },
  BrowserWindow: { fromWebContents: () => null },
}))

vi.mock('../../../src/main/canvas/canvas-snapshot-broker', () => ({
  resolveCanvasSnapshot: vi.fn(),
  setSnapshotSender: vi.fn(),
}))

// The sessions that are running now: the registry's answer, which is the ONLY
// liveness signal the store reads (canvas-session-link.ts isSessionLive).
const running = vi.hoisted(() => new Set<string>())
vi.mock('../../../src/main/session-registry', () => ({
  isPtySessionLive: (id: string) => running.has(id),
  getSessionMeta: () => undefined,
}))
vi.mock('../../../src/main/logging/logging-service', () => ({ getTranscriptBinder: () => null }))

const { getResourcesDirectory } = await import('../../../src/main/ipc/setup-handlers')
const store = await import('../../../src/main/canvas/canvas-store')
const reviews = await import('../../../src/main/canvas/canvas-review-store')
const completion = await import('../../../src/main/canvas/canvas-completion')
const link = await import('../../../src/main/canvas/canvas-session-link')
const { registerCanvasHandlers } = await import('../../../src/main/ipc/canvas-handlers')
const { deriveRowState, deriveLibraryModel } = await import('../../../src/main/canvas/library-model')
const { reviewDebtOfSnapshot } = await import('../../../src/main/canvas/canvas-rules')

/** The sessions: A is the asking session and the owner unless a case says
 *  otherwise; B is another session of the same workspace; C is one of another
 *  project and another config. */
const A = 'aaaa1111aaaa1111aaaa1111'
const B = 'bbbb2222bbbb2222bbbb2222'
const C = 'cccc3333cccc3333cccc3333'
const ROOT = getResourcesDirectory()
const PROJECT = path.join(ROOT, 'project-alpha')
const ELSEWHERE = path.join(ROOT, 'project-beta')
const CONFIG = 'cfg-main'
const OTHER_CONFIG = 'cfg-other'
const TITLE = 'Subject Alpha'

const APP_FRAME = {}
const APP_WIN = { isDestroyed: () => false, webContents: { mainFrame: APP_FRAME, send: () => {} } }
const APP_EVENT = { sender: APP_WIN.webContents, senderFrame: APP_FRAME }
registerCanvasHandlers(() => APP_WIN as never)
const invoke = async (channel: string, args: unknown): Promise<any> => handlers.get(channel)!(APP_EVENT as never, args)

const spawned = new Map<string, { cwd: string; configId: string }>()
function spawn(sessionId: string, cwd: string, configId: string, live = true): void {
  link.noteSessionSpawnForCanvas(sessionId, { cwd, configId })
  spawned.set(sessionId, { cwd, configId })
  if (live) running.add(sessionId)
}

beforeEach(() => {
  store._resetCanvasStoreForTest()
  reviews._resetCanvasReviewStoreForTest()
  link._resetCanvasSessionLinkForTest()
  link.installCanvasSessionLink()
  fs.rmSync(path.join(ROOT, 'canvas'), { recursive: true, force: true })
  fs.mkdirSync(PROJECT, { recursive: true })
  fs.mkdirSync(ELSEWHERE, { recursive: true })
  running.clear()
  spawned.clear()
  spawn(A, PROJECT, CONFIG)
  spawn(B, PROJECT, CONFIG)
  spawn(C, ELSEWHERE, OTHER_CONFIG)
})
afterAll(() => {
  try {
    fs.rmSync(ROOT, { recursive: true, force: true })
  } catch {
    /* best-effort temp cleanup */
  }
})

// ── Reading the world the way the Library does ──────────────────────────────

const askingOf = (sessionId: string) => ({ sessionId, ...spawned.get(sessionId)! })

function recordOf(canvasId: string): CanvasModelRecord | undefined {
  const row = store.listCanvasesForLibrary({ askingSessionId: A, isSessionLive: () => false }).find((c) => c.state.canvasId === canvasId)
  return row ? { ...row.state, createdAt: row.createdAt, ...(row.cwd ? { cwd: row.cwd } : {}) } : undefined
}

function snapshotOf(canvasId: string) {
  return reviews.getReviewSnapshotForCanvas(canvasId) ?? undefined
}

/**
 * The derived state of one canvas, as the given session sees it.
 *
 * QUEUE PARITY, on every read of a canvas the asking session OWNS: the row says
 * needs-you exactly when the record carries the `awaitingReview` slot, which is
 * what the Canvas button's queue counts (canvasTotalsStore: `if (e.awaitingReview)
 * t.queue++`). The slot is set and cleared by the REAL store in the edges below
 * (a ready render sets it, a verdict on that version clears it), so this is a
 * comparison of two independent derivations, not of a value the test wrote. The
 * one canvas shape where they part is pinned by name in "the Canvas button's
 * count and the row's needs-you" and read with `queue: false`.
 */
function stateAs(sessionId: string, canvasId: string, o: { queue?: false } = {}): CanvasRowState | undefined {
  const record = recordOf(canvasId)
  if (!record) return undefined
  const state = deriveRowState(record, snapshotOf(canvasId), askingOf(sessionId), (s) => running.has(s))
  if (o.queue !== false && state.kind !== 'not-listed' && record.sessionId === sessionId) {
    expect(
      state.kind === 'needs-you',
      `queue parity: the row reads ${state.kind} and the record's awaitingReview slot is ${record.awaitingReview ? 'set' : 'empty'}`,
    ).toBe(!!record.awaitingReview)
  }
  return state
}

/** Every canvas file of the store, byte for byte. */
function disk(): Record<string, string> {
  const out: Record<string, string> = {}
  const root = path.join(ROOT, 'canvas')
  if (!fs.existsSync(root)) return out
  for (const id of fs.readdirSync(root).sort()) {
    for (const file of ['canvas.json', 'reviews.json']) {
      const p = path.join(root, id, file)
      if (fs.existsSync(p)) out[`${id}/${file}`] = fs.readFileSync(p, 'utf8')
    }
  }
  return out
}

/** Run a call that must be refused and assert it changed NOTHING: the files, the
 *  in-memory record and the derived state are all what they were. */
async function refused<T>(
  sessionId: string,
  canvasId: string,
  run: () => T | Promise<T>,
  o: { queue?: false } = {},
): Promise<{ result: T | { threw: string } }> {
  const before = { disk: disk(), record: recordOf(canvasId), state: stateAs(sessionId, canvasId, o) }
  let result: T | { threw: string }
  try {
    result = await run()
  } catch (err) {
    result = { threw: (err as Error).message }
  }
  expect(disk(), 'the files changed').toEqual(before.disk)
  expect(recordOf(canvasId), 'the record changed').toEqual(before.record)
  expect(stateAs(sessionId, canvasId, o), 'the derived state changed').toEqual(before.state)
  return { result }
}

const page = (n: number | string) => `<!doctype html><p data-ux-id="p">v ${n}</p>`

function render(sessionId: string, o: { ready?: boolean; intent?: 'review' | 'show'; title?: string; n?: number } = {}) {
  return store.renderVersion(sessionId, {
    mode: 'design',
    html: page(o.n ?? Math.random()),
    title: o.title ?? TITLE,
    ...(o.ready !== undefined ? { ready: o.ready } : {}),
    ...(o.intent ? { intent: o.intent } : {}),
  })
}

/** A canvas of the session that needs the user: one ready version, unreviewed. */
function needsYou(sessionId: string, title = TITLE) {
  return render(sessionId, { title, ready: true })
}

/** One note on a version, submitted as a REJECTION: a live round the agent owes. */
function liveRound(sessionId: string, versionId: string, text = 'the header wraps'): { reviewId: string; annotationId: string } {
  const { state, annotationId } = reviews.upsertAnnotation(sessionId, { scope: 'general', note: text, versionId })
  const reviewId = state.reviews.find((r) => r.status === 'draft')!.id
  reviews.submitReview(sessionId, reviewId, [], 'reject')
  return { reviewId, annotationId }
}

const kindOf = (s: CanvasRowState | undefined) => s?.kind

// ═══ ALLOWED EDGES ══════════════════════════════════════════════════════════

describe('T1 nothing to not-listed (draft-only): a draft render', () => {
  it('the session has no canvas, then a draft render makes one that is never listed', () => {
    expect(store.getCanvasStateForSession(A)).toBeNull()
    const r = render(A, { ready: false })
    expect(r.draft).toBe(true)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'not-listed', why: 'draft-only' })
    const model = deriveLibraryModel({
      records: [recordOf(r.canvasId)!],
      reviewOf: () => undefined,
      asking: askingOf(A),
      isSessionLive: (s) => running.has(s),
      now: Date.now(),
      timeZone: 'UTC',
    })
    expect(model.facts.draftOnly).toBe(1)
    expect(model.inProgress.items).toEqual([])
    expect(model.signedOff.canvases).toBe(0)
  })
})

describe('T2 and T3 draft-only to needs-you or to nothing-owed (shown)', () => {
  it('T2: a ready render promotes it, and the canvas needs the user', () => {
    const draft = render(A, { ready: false })
    expect(stateAs(A, draft.canvasId)).toEqual({ kind: 'not-listed', why: 'draft-only' })
    const ready = render(A, { ready: true })
    expect(ready.canvasId).toBe(draft.canvasId)
    expect(stateAs(A, draft.canvasId)).toEqual({ kind: 'needs-you', versionId: ready.versionId, openQuestions: 0 })
  })

  it('T3: a show render makes it nothing-owed, shown', () => {
    const draft = render(A, { ready: false })
    expect(kindOf(stateAs(A, draft.canvasId))).toBe('not-listed')
    const shown = render(A, { intent: 'show' })
    expect(shown.canvasId).toBe(draft.canvasId)
    expect(stateAs(A, draft.canvasId)).toEqual({ kind: 'nothing-owed', versionId: shown.versionId, anchor: 'shown' })
  })
})

describe('T4 needs-you to needs-you: a newer ready render supersedes the old version', () => {
  it('v2 is the open version and v1 is history', () => {
    const v1 = needsYou(A)
    expect(stateAs(A, v1.canvasId)).toMatchObject({ kind: 'needs-you', versionId: v1.versionId })
    const v2 = render(A, { ready: true })
    expect(v2.canvasId).toBe(v1.canvasId)
    expect(v2.superseded).toEqual([v1.versionId])
    expect(stateAs(A, v1.canvasId)).toEqual({ kind: 'needs-you', versionId: v2.versionId, openQuestions: 0 })
    expect(recordOf(v1.canvasId)!.versions.find((v) => v.id === v1.versionId)?.verdict?.state).toBe('superseded')
  })
})

describe('T5 needs-you to with-agent: you reject in the pane, submit revisions, or the agent records your rejection', () => {
  it('you reject in the pane', async () => {
    const r = needsYou(A)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('needs-you')
    const res = await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: r.versionId, state: 'rejected', note: 'the header is wrong' })
    expect(res.error).toBeUndefined()
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'with-agent', versionId: r.versionId })
  })

  it('you submit revisions: the round is live and its open note is counted', async () => {
    const r = needsYou(A)
    const { state, annotationId } = reviews.upsertAnnotation(A, { scope: 'general', note: 'the header wraps', versionId: r.versionId })
    const reviewId = state.reviews.find((x) => x.status === 'draft')!.id
    expect(annotationId).toBeTruthy()
    expect(kindOf(stateAs(A, r.canvasId))).toBe('needs-you')
    await invoke(IPC.CANVAS_REVIEW_SUBMIT, { sessionId: A, reviewId, sketches: [], decision: 'reject' })
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'with-agent', openNotes: 1, answeredNotes: 0, delivered: true })
  })

  it('the agent records your rejection from chat', () => {
    const r = needsYou(A)
    const res = store.setVersionVerdict(A, r.versionId, { state: 'rejected', note: 'the header is wrong' }, 'agent-chat')
    expect('error' in res).toBe(false)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'with-agent', versionId: r.versionId })
  })
})

describe('T6 needs-you to signed-off by you: you approve with nothing owed', () => {
  it('the approval signs the subject off at once', async () => {
    const r = needsYou(A)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('needs-you')
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: r.versionId, state: 'approved' })
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'signed-off', by: 'user', onRejection: false, viewOnly: false })
    expect(recordOf(r.canvasId)!.completed?.by).toBe('user')
  })
})

describe('T7 needs-you to nothing-owed (approved): the agent records your approval from chat', () => {
  it('approved, and not signed off: there is no auto sign-off on the agent\'s word', () => {
    const r = needsYou(A)
    const res = store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    expect('error' in res).toBe(false)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'nothing-owed', versionId: r.versionId, anchor: 'approved' })
    expect(recordOf(r.canvasId)!.completed).toBeUndefined()
  })
})

describe('T8 with-agent to needs-you: the agent renders the next version, or you reopen the rejected one', () => {
  it('the agent renders the next ready version', () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'rejected', note: 'wrong' }, 'agent-chat')
    expect(kindOf(stateAs(A, r.canvasId))).toBe('with-agent')
    const next = render(A, { ready: true })
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'needs-you', versionId: next.versionId, openQuestions: 0 })
  })

  it('you reopen the rejected version', async () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'rejected', note: 'wrong' }, 'agent-chat')
    expect(kindOf(stateAs(A, r.canvasId))).toBe('with-agent')
    const res = await invoke(IPC.CANVAS_VERSION_REOPEN, { sessionId: A, versionId: r.versionId })
    expect(res.error).toBeUndefined()
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'needs-you', versionId: r.versionId, openQuestions: 0 })
  })
})

describe('T9 with-agent to signed-off: you Mark complete, and its force names what it closes', () => {
  it('a plain Mark complete is refused; the force names the note, closes it as stale, and signs off', async () => {
    const r = needsYou(A)
    const { reviewId, annotationId } = liveRound(A, r.versionId)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'with-agent', openNotes: 1 })

    // The plain button refuses, and changes nothing.
    const plain = await refused(A, r.canvasId, () => invoke(IPC.CANVAS_COMPLETE, { sessionId: A, canvasId: r.canvasId }))
    expect(plain.result).toMatchObject({ ok: false })

    // The armed confirm names each closure first.
    const named = await invoke(IPC.CANVAS_DESCRIBE_FORCE_CLOSURES, { sessionId: A, canvasId: r.canvasId })
    expect(named).toMatchObject({ openNotes: 1, addressedNotes: 0, unsentNotes: 0 })

    const forced = await invoke(IPC.CANVAS_COMPLETE_FORCE, { sessionId: A, canvasId: r.canvasId })
    expect(forced.ok).toBe(true)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'signed-off', by: 'user', viewOnly: false })
    const snap = reviews.getReviewSnapshotForCanvas(r.canvasId)!
    expect(snap.annotations.find((a) => a.id === annotationId)?.state).toBe('stale')
    expect(snap.reviews.find((x) => x.id === reviewId)?.status).toBe('resolved')
  })
})

describe('T10 nothing-owed to signed-off: Mark complete, or canvas_complete on your word', () => {
  it('you Mark complete an approved canvas', async () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    expect(kindOf(stateAs(A, r.canvasId))).toBe('nothing-owed')
    const res = await invoke(IPC.CANVAS_COMPLETE, { sessionId: A, canvasId: r.canvasId })
    expect(res.ok).toBe(true)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'signed-off', by: 'user' })
  })

  it('the agent completes a canvas it only showed, on your word', () => {
    const shown = render(A, { intent: 'show' })
    expect(stateAs(A, shown.canvasId)).toMatchObject({ kind: 'nothing-owed', anchor: 'shown' })
    const done = completion.completeCanvasGuarded(shown.canvasId, 'agent', A)
    expect('error' in done).toBe(false)
    expect(stateAs(A, shown.canvasId)).toMatchObject({ kind: 'signed-off', by: 'agent' })
  })
})

describe('T11 nothing-owed to needs-you: a new ready render', () => {
  it('the next version opens for review', () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    expect(kindOf(stateAs(A, r.canvasId))).toBe('nothing-owed')
    const next = render(A, { ready: true })
    expect(next.canvasId).toBe(r.canvasId)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'needs-you', versionId: next.versionId, openQuestions: 0 })
  })
})

describe('T12 and T13 the owner session ends: held by a live session, then Paused', () => {
  const makers: Array<[string, 'needs-you' | 'with-agent' | 'nothing-owed', (canvasId: string, versionId: string) => void]> = [
    ['needs-you', 'needs-you', () => undefined],
    ['with-agent', 'with-agent', (_c, v) => void store.setVersionVerdict(B, v, { state: 'rejected', note: 'wrong' }, 'agent-chat')],
    ['nothing-owed', 'nothing-owed', (_c, v) => void store.setVersionVerdict(B, v, { state: 'approved' }, 'agent-chat')],
  ]
  for (const [name, was, shape] of makers) {
    it(`${name}: not listed to another session while B runs (T13), Paused once B ends (T12)`, () => {
      const r = render(B, { ready: true })
      shape(r.canvasId, r.versionId)
      expect(kindOf(stateAs(B, r.canvasId))).toBe(was)
      // Another live session: the privacy rule (T13's before).
      expect(stateAs(A, r.canvasId)).toEqual({ kind: 'not-listed', why: 'held-by-a-live-session' })
      expect(store.listCanvasesForLibrary({ askingSessionId: A, isSessionLive: (s) => running.has(s) }).some((c) => c.state.canvasId === r.canvasId)).toBe(false)

      running.delete(B)
      expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'paused', was, openQuestions: 0, canResume: was !== 'nothing-owed' })
      expect(store.listCanvasesForLibrary({ askingSessionId: A, isSessionLive: (s) => running.has(s) }).some((c) => c.state.canvasId === r.canvasId)).toBe(true)
    })
  }
})

describe('T14 paused to its earlier state, now this session\'s: Resume', () => {
  it('the owner moves to the resuming session, and the row reads what it was', async () => {
    const r = render(B, { ready: true })
    running.delete(B)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'paused', was: 'needs-you', canResume: true })
    const res = await invoke(IPC.CANVAS_RESUME, { sessionId: A, canvasId: r.canvasId, expectedOwnerSessionId: B })
    expect(res.ok).toBe(true)
    expect(recordOf(r.canvasId)!.sessionId).toBe(A)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'needs-you', versionId: r.versionId, openQuestions: 0 })
  })

  it('a canvas the agent owes (a rejection) comes back with-agent', async () => {
    const r = render(B, { ready: true })
    store.setVersionVerdict(B, r.versionId, { state: 'rejected', note: 'wrong' }, 'agent-chat')
    running.delete(B)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'paused', was: 'with-agent' })
    const res = await invoke(IPC.CANVAS_RESUME, { sessionId: A, canvasId: r.canvasId, expectedOwnerSessionId: B })
    expect(res.ok).toBe(true)
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'with-agent', versionId: r.versionId })
  })
})

describe('T15 signed-off to its earlier state: Reopen by the owner, or by the agent on your word', () => {
  it('you Reopen: the canvas is as it was before it was signed off', async () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    await invoke(IPC.CANVAS_COMPLETE, { sessionId: A, canvasId: r.canvasId })
    expect(kindOf(stateAs(A, r.canvasId))).toBe('signed-off')
    const res = await invoke(IPC.CANVAS_COMPLETE_REOPEN, { sessionId: A, canvasId: r.canvasId })
    expect(res.ok).toBe(true)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'nothing-owed', versionId: r.versionId, anchor: 'approved' })
  })

  it('the agent reopens a canvas this session completed (the tool path)', () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    completion.completeCanvasGuarded(r.canvasId, 'user', A)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('signed-off')
    const back = completion.reopenCanvasGuarded(r.canvasId, A)
    expect('error' in back).toBe(false)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'nothing-owed', versionId: r.versionId, anchor: 'approved' })
  })
})

describe('T16 any listed state to gone: Dismiss deletes the folder (gone is not a state)', () => {
  it('an ownerless unfinished canvas is dismissed by a session of its workspace', async () => {
    const r = render(B, { ready: true })
    running.delete(B)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('paused')
    const res = await invoke(IPC.CANVAS_DISMISS, { sessionId: A, canvasId: r.canvasId, openTileSessionIds: [] })
    expect(res).toEqual({ ok: true })
    expect(recordOf(r.canvasId)).toBeUndefined()
    expect(fs.existsSync(path.join(ROOT, 'canvas', r.canvasId))).toBe(false)
  })

  it('the owner dismisses its own in-flight canvas', async () => {
    const r = needsYou(A)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('needs-you')
    const res = await invoke(IPC.CANVAS_DISMISS, { sessionId: A, canvasId: r.canvasId, openTileSessionIds: [] })
    expect(res).toEqual({ ok: true })
    expect(recordOf(r.canvasId)).toBeUndefined()
  })
})

// ═══ REFUSED EDGES ══════════════════════════════════════════════════════════

describe('X1 signed-off to needs-you by a render: a render to a finished canvas starts a new canvas', () => {
  it('the finished canvas stays exactly as it was; the render lands on a new one', async () => {
    const r = needsYou(A)
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: r.versionId, state: 'approved' })
    const before = { disk: disk(), state: stateAs(A, r.canvasId), record: recordOf(r.canvasId) }
    expect(before.state).toMatchObject({ kind: 'signed-off' })

    const next = render(A, { ready: true })
    expect(next.canvasId).not.toBe(r.canvasId)
    expect(stateAs(A, r.canvasId)).toEqual(before.state)
    expect(recordOf(r.canvasId)).toEqual(before.record)
    const file = `${r.canvasId}/canvas.json`
    expect(disk()[file]).toBe(before.disk[file])
    expect(stateAs(A, next.canvasId)).toMatchObject({ kind: 'needs-you' })
  })

  it('a signed-off canvas opened to look at (it is the pane\'s current canvas) is not rendered onto either', async () => {
    const r = needsYou(A)
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: r.versionId, state: 'approved' })
    const opened = await invoke(IPC.CANVAS_RECLAIM, { sessionId: A, canvasId: r.canvasId })
    expect(opened.ok).toBe(true)
    expect(store.getCanvasStateForSession(A)?.canvasId).toBe(r.canvasId)
    const before = { disk: disk(), state: stateAs(A, r.canvasId), record: recordOf(r.canvasId) }

    // The same subject, rendered while the signed-off canvas is the pane's own.
    const next = render(A, { ready: true })
    expect(next.canvasId).not.toBe(r.canvasId)
    expect(stateAs(A, r.canvasId)).toEqual(before.state)
    expect(recordOf(r.canvasId)).toEqual(before.record)
    expect(disk()[`${r.canvasId}/canvas.json`]).toBe(before.disk[`${r.canvasId}/canvas.json`])
  })

  it('a verdict on the finished canvas is refused in words, with nothing written', async () => {
    const r = needsYou(A)
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: r.versionId, state: 'approved' })
    const { result } = await refused(A, r.canvasId, () => store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat'))
    // The session has no current canvas once it signed off; the refusal says so.
    expect(result).toMatchObject({ error: expect.stringMatching(/no canvas for this session|signed off/) })
  })
})

describe('X2 a settled round is never woken by a render, a resolve, a supersede, a reload or any agent call', () => {
  /** A round R1 settled by the user's approval of v2, with the canvas reopened
   *  so it is unfinished and the round's settlement is the only thing in it. */
  async function settledRound() {
    const v1 = needsYou(A)
    const { reviewId, annotationId } = liveRound(A, v1.versionId)
    const v2 = render(A, { ready: true })
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: v2.versionId, state: 'approved' })
    const reopened = await invoke(IPC.CANVAS_COMPLETE_REOPEN, { sessionId: A, canvasId: v1.canvasId })
    expect(reopened.ok).toBe(true)
    const round = () => reviews.getReviewSnapshotForCanvas(v1.canvasId)!.reviews.find((x) => x.id === reviewId)!
    expect(round().status).toBe('resolved')
    return { canvasId: v1.canvasId, v1: v1.versionId, v2: v2.versionId, reviewId, annotationId, round }
  }

  it('the premise: the settled round reads as no debt, not with-agent', async () => {
    const s = await settledRound()
    const state = stateAs(A, s.canvasId)
    expect(kindOf(state)).toBe('nothing-owed')
    expect(reviewDebtOfSnapshot(reviews.getReviewSnapshotForCanvas(s.canvasId)!)).toEqual({ draftNotes: 0, openNotes: 0, addressedNotes: 0, liveRounds: 0 })
  })

  it('a ready render, a show render and a draft render do not wake it', async () => {
    const s = await settledRound()
    for (const o of [{ ready: true }, { intent: 'show' as const }, { ready: false }]) {
      render(A, o)
      expect(s.round().status, JSON.stringify(o)).toBe('resolved')
      expect(stateAs(A, s.canvasId)?.kind).not.toBe('with-agent')
    }
  })

  it('canvas_resolve, canvas_verdict and canvas_pick are refused, and the files do not change', async () => {
    const s = await settledRound()
    const calls: Array<[string, () => unknown]> = [
      ['resolve', () => reviews.markAnnotationsAddressed(A, s.reviewId, [s.annotationId])],
      ['verdict', () => reviews.closeAnnotationsByAgent(A, s.reviewId, null, 'rejected' as never)],
      ['pick', () => reviews.recordChatPick(A, s.reviewId, s.annotationId, 'A')],
    ]
    for (const [name, call] of calls) {
      const { result } = await refused(A, s.canvasId, async () => call())
      const threw = (result as { threw?: string }).threw
      const refusals = (result as { refused?: unknown[] }).refused
      expect(threw !== undefined || (refusals?.length ?? 0) > 0, `${name} was not refused`).toBe(true)
      expect(s.round().status, name).toBe('resolved')
    }
  })

  it('the supersede settle cannot reach it', async () => {
    const s = await settledRound()
    await refused(A, s.canvasId, () => reviews.settleReviewsForSupersededVersions(s.canvasId, [s.v1]))
    expect(s.round().status).toBe('resolved')
  })

  it('an agent-chat version verdict wakes nothing', async () => {
    const s = await settledRound()
    const next = render(A, { ready: true })
    store.setVersionVerdict(A, next.versionId, { state: 'approved' }, 'agent-chat')
    expect(s.round().status).toBe('resolved')
    expect(stateAs(A, s.canvasId)?.kind).not.toBe('with-agent')
  })

  it('a cold reload from disk wakes nothing', async () => {
    const s = await settledRound()
    const before = stateAs(A, s.canvasId)
    store._resetCanvasStoreForTest()
    reviews._resetCanvasReviewStoreForTest()
    link.installCanvasSessionLink()
    expect(s.round().status).toBe('resolved')
    expect(stateAs(A, s.canvasId)).toEqual(before)
  })
})

describe('X3 needs-you or with-agent to signed-off by the agent: canvas_complete is refused while anything is owed', () => {
  it('refused for an open version, in words, with nothing written', async () => {
    const r = needsYou(A)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('needs-you')
    const { result } = await refused(A, r.canvasId, () => completion.completeCanvasGuarded(r.canvasId, 'agent', A))
    expect(result).toMatchObject({ error: expect.stringMatching(/not everything is settled/) })
  })

  it('refused for a live round, in words, with nothing written', async () => {
    const r = needsYou(A)
    liveRound(A, r.versionId)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('with-agent')
    const { result } = await refused(A, r.canvasId, () => completion.completeCanvasGuarded(r.canvasId, 'agent', A))
    expect(result).toMatchObject({ error: expect.stringMatching(/not everything is settled/) })
  })

  it('refused for an approval the agent itself recorded from chat', async () => {
    const r = needsYou(A)
    store.setVersionVerdict(A, r.versionId, { state: 'approved' }, 'agent-chat')
    expect(kindOf(stateAs(A, r.canvasId))).toBe('nothing-owed')
    const { result } = await refused(A, r.canvasId, () => completion.completeCanvasGuarded(r.canvasId, 'agent', A))
    expect(result).toMatchObject({ error: expect.stringMatching(/not everything is settled|awaiting/) })
  })
})

describe('X4 no tool moves a note to approved, and none moves an observation', () => {
  it('the agent\'s close accepts only its two words; "approved" in any spelling is refused before anything is read', async () => {
    const r = needsYou(A)
    const { reviewId, annotationId } = liveRound(A, r.versionId)
    reviews.markAnnotationsAddressed(A, reviewId, [annotationId])
    for (const word of ['approved', 'APPROVED', 'Approved ', '__proto__', 'constructor', '']) {
      const { result } = await refused(A, r.canvasId, async () => reviews.closeAnnotationsByAgent(A, reviewId, null, word as never))
      expect((result as { threw?: string }).threw, `"${word}"`).toMatch(/invalid verdict/)
    }
    expect(reviews.getReviewSnapshotForCanvas(r.canvasId)!.annotations.map((a) => a.state)).not.toContain('approved')
  })

  it('an observation note (an approval\'s note) is moved by no agent tool', async () => {
    const r = needsYou(A)
    const { state, annotationId } = reviews.upsertAnnotation(A, { scope: 'general', note: 'looks right, one nit', versionId: r.versionId })
    const reviewId = state.reviews.find((x) => x.status === 'draft')!.id
    await invoke(IPC.CANVAS_REVIEW_SUBMIT, { sessionId: A, reviewId, sketches: [], decision: 'approve' })
    // The approval signed the canvas off; the user reopens it, so the agent's
    // tools reach the round and its note instead of refusing the whole canvas.
    expect(kindOf(stateAs(A, r.canvasId))).toBe('signed-off')
    expect((await invoke(IPC.CANVAS_COMPLETE_REOPEN, { sessionId: A, canvasId: r.canvasId })).ok).toBe(true)
    const note = () => reviews.getReviewSnapshotForCanvas(r.canvasId)!.annotations.find((a) => a.id === annotationId)!
    expect(note().state).toBe('observation')
    const calls: Array<[string, () => unknown]> = [
      ['addressed', () => reviews.markAnnotationsAddressed(A, reviewId, [annotationId])],
      ['close', () => reviews.closeAnnotationsByAgent(A, reviewId, [annotationId], 'rejected' as never)],
      ['pick', () => reviews.recordChatPick(A, reviewId, annotationId, 'A')],
    ]
    for (const [name, call] of calls) {
      const { result } = await refused(A, r.canvasId, async () => call())
      const threw = (result as { threw?: string }).threw
      const refusals = (result as { refused?: unknown[] }).refused
      expect(threw !== undefined || (refusals?.length ?? 0) > 0, `${name} was not refused`).toBe(true)
      expect(note().state, name).toBe('observation')
    }
  })
})

describe('X5 paused to this session\'s by Resume is refused: owner live, owner moved, signed off meanwhile, another project or config', () => {
  const resume = (sessionId: string, canvasId: string, expectedOwnerSessionId: string) =>
    invoke(IPC.CANVAS_RESUME, { sessionId, canvasId, expectedOwnerSessionId, openTileSessionIds: [] })

  it('the owner is live: "Another session picked that up first."', async () => {
    const r = render(B, { ready: true })
    const { result } = await refused(A, r.canvasId, () => resume(A, r.canvasId, B))
    expect(result).toEqual({ ok: false, reason: 'owner-live' })
    expect(resumeRefusalText('owner-live')).toBe('Another session picked that up first.')
  })

  it('the owner moved since the list: "Another session picked that up first."', async () => {
    const r = render(B, { ready: true })
    running.delete(B)
    const { result } = await refused(A, r.canvasId, () => resume(A, r.canvasId, 'dddd4444dddd4444dddd4444'))
    expect(result).toEqual({ ok: false, reason: 'changed' })
    expect(resumeRefusalText('changed')).toBe('Another session picked that up first.')
  })

  it('signed off meanwhile: "That canvas was signed off."', async () => {
    const r = render(B, { ready: true })
    store.setVersionVerdict(B, r.versionId, { state: 'approved' }, 'agent-chat')
    completion.completeCanvasGuarded(r.canvasId, 'user', B)
    running.delete(B)
    const { result } = await refused(A, r.canvasId, () => resume(A, r.canvasId, B))
    expect(result).toEqual({ ok: false, reason: 'completed' })
    expect(resumeRefusalText('completed')).toBe('That canvas was signed off.')
  })

  it('another project: "That canvas is no longer there."', async () => {
    const r = render(B, { ready: true })
    running.delete(B)
    const { result } = await refused(C, r.canvasId, () => resume(C, r.canvasId, B))
    expect(result).toEqual({ ok: false, reason: 'gone' })
    expect(resumeRefusalText('gone')).toBe('That canvas is no longer there.')
  })

  it('another config of the same project: refused the same way', async () => {
    const D = 'eeee5555eeee5555eeee5555'
    spawn(D, PROJECT, OTHER_CONFIG)
    const r = render(B, { ready: true })
    running.delete(B)
    const { result } = await refused(D, r.canvasId, () => resume(D, r.canvasId, B))
    expect(result).toEqual({ ok: false, reason: 'gone' })
    // The model says the same before anyone clicks: no Resume is offered.
    expect(stateAs(D, r.canvasId)).toMatchObject({ kind: 'paused', canResume: false })
  })
})

describe('X6 signed-off reopened by a session that is not the owner', () => {
  it('refused in words, with nothing written', async () => {
    const r = needsYou(B)
    store.setVersionVerdict(B, r.versionId, { state: 'approved' }, 'agent-chat')
    completion.completeCanvasGuarded(r.canvasId, 'user', B)
    expect(kindOf(stateAs(A, r.canvasId))).toBe('signed-off')
    const viaTool = await refused(A, r.canvasId, () => completion.reopenCanvasGuarded(r.canvasId, A))
    expect(viaTool.result).toEqual({ error: 'not this session’s canvas' })
    const viaPane = await refused(A, r.canvasId, () => invoke(IPC.CANVAS_COMPLETE_REOPEN, { sessionId: A, canvasId: r.canvasId }))
    expect(viaPane.result).toEqual({ ok: false, reason: 'not this session’s canvas' })
    expect(stateAs(A, r.canvasId)).toMatchObject({ kind: 'signed-off', viewOnly: true })
  })
})

describe('X7 not-listed is shown to nobody else: the privacy rule, and a draft-only canvas counted nowhere', () => {
  it('another live session\'s unfinished canvas is in no list and no count', () => {
    const r = needsYou(B)
    expect(stateAs(A, r.canvasId)).toEqual({ kind: 'not-listed', why: 'held-by-a-live-session' })
    expect(store.listCanvasesForLibrary({ askingSessionId: A, isSessionLive: (s) => running.has(s) }).map((c) => c.state.canvasId)).not.toContain(r.canvasId)
    expect(link.listResumableRows(A).map((x) => x.canvasId)).not.toContain(r.canvasId)
    const model = deriveLibraryModel({
      records: [recordOf(r.canvasId)!],
      reviewOf: () => undefined,
      asking: askingOf(A),
      isSessionLive: (s) => running.has(s),
      now: Date.now(),
      timeZone: 'UTC',
    })
    expect(model.facts.heldByLiveSession).toBe(1)
    expect(model.facts.visible).toBe(0)
    expect(model.inProgress.items).toEqual([])
  })

  it('a draft-only canvas is in no list, no resume row and no count, whoever asks', () => {
    const r = render(B, { ready: false })
    running.delete(B)
    for (const asking of [A, B]) {
      expect(stateAs(asking, r.canvasId)).toEqual({ kind: 'not-listed', why: 'draft-only' })
    }
    expect(link.listResumableRows(A).map((x) => x.canvasId)).not.toContain(r.canvasId)
    const model = deriveLibraryModel({
      records: [recordOf(r.canvasId)!],
      reviewOf: () => undefined,
      asking: askingOf(A),
      isSessionLive: (s) => running.has(s),
      now: Date.now(),
      timeZone: 'UTC',
    })
    expect(model.facts.draftOnly).toBe(1)
    expect(model.facts.visible).toBe(0)
    expect(model.inProgress.items.length + model.signedOff.rows + model.noProject.rows).toBe(0)
  })
})

describe('the Canvas button\'s count and the row\'s needs-you', () => {
  // The Canvas button counts the `awaitingReview` slot of each canvas the session
  // owns; the row reads the open versions of every live run (the same definition
  // the completion guard and the resume gate read). stateAs() above compares the
  // two on every edge of this file. They part on exactly one shape, which is
  // PINNED here so that a change on either side is a decision made on purpose:
  // the open version of an earlier run still owes the user a verdict, but the slot
  // follows the newest ready render, and a verdict on that render clears it.
  it('PINNED DIVERGENCE: a mockup still open under a plan the user approved: the row says needs-you, the queue says nothing', async () => {
    const mockup = needsYou(A)
    const plan = store.renderVersion(A, { mode: 'plan', html: page('plan'), title: TITLE, ready: true })
    expect(plan.canvasId).toBe(mockup.canvasId)
    expect(plan.superseded ?? []).toEqual([])
    // The slot follows the newest ready render, the plan.
    expect(recordOf(mockup.canvasId)!.awaitingReview?.versionId).toBe(plan.versionId)
    const approved = await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: plan.versionId, state: 'approved' })
    expect(approved.error).toBeUndefined()

    const record = recordOf(mockup.canvasId)!
    expect(record.completed, 'the approval did not sign off: the mockup is still owed').toBeUndefined()
    // The queue: nothing waiting.
    expect(record.awaitingReview).toBeUndefined()
    // The row: the mockup is the user's to decide.
    expect(stateAs(A, mockup.canvasId, { queue: false })).toEqual({ kind: 'needs-you', versionId: mockup.versionId, openQuestions: 0 })
    // And the completion guard agrees with the row, not with the queue.
    const { result } = await refused(A, mockup.canvasId, () => completion.completeCanvasGuarded(mockup.canvasId, 'agent', A), { queue: false })
    expect(result).toMatchObject({ error: expect.stringMatching(/not everything is settled/) })
  })

  it('a canvas of one run agrees with the queue through render, reject, rework, approve and reopen', async () => {
    const v1 = needsYou(A)
    expect(stateAs(A, v1.canvasId)?.kind).toBe('needs-you')
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: v1.versionId, state: 'rejected', note: 'no' })
    expect(stateAs(A, v1.canvasId)?.kind).toBe('with-agent')
    const v2 = render(A, { ready: true })
    expect(stateAs(A, v2.canvasId)?.kind).toBe('needs-you')
    store.setVersionVerdict(A, v2.versionId, { state: 'approved' }, 'agent-chat')
    expect(stateAs(A, v2.canvasId)?.kind).toBe('nothing-owed')
    const v3 = render(A, { ready: true })
    expect(stateAs(A, v3.canvasId)?.kind).toBe('needs-you')
    await invoke(IPC.CANVAS_VERSION_VERDICT, { sessionId: A, versionId: v3.versionId, state: 'approved' })
    expect(stateAs(A, v3.canvasId)?.kind).toBe('signed-off')
  })
})

describe('the review debt: one function, read by the review store and the model', () => {
  // getReviewCountsForCanvas takes its four debt fields from reviewDebtOfSnapshot,
  // so equality between the two is no longer evidence of anything. What proves the
  // function is the ABSOLUTE numbers below, on data the real stores made.
  it('counts a draft note, an answered note on a live round and the live round, then nothing once the force has closed them', async () => {
    const r = needsYou(A)
    // A draft note, an open note on a live round, an addressed one, a settled round.
    const first = liveRound(A, r.versionId, 'one')
    reviews.markAnnotationsAddressed(A, first.reviewId, [first.annotationId])
    reviews.upsertAnnotation(A, { scope: 'general', note: 'unsent draft', versionId: r.versionId })
    const counts = reviews.getReviewCountsForCanvas(r.canvasId)!
    const snap = reviews.getReviewSnapshotForCanvas(r.canvasId)!
    expect(reviewDebtOfSnapshot(snap)).toEqual({ draftNotes: 1, openNotes: 0, addressedNotes: 1, liveRounds: 1 })
    expect({ d: counts.draftNotes, o: counts.openNotes, a: counts.addressedNotes, l: counts.liveRounds }).toEqual({ d: 1, o: 0, a: 1, l: 1 })
    await invoke(IPC.CANVAS_COMPLETE_FORCE, { sessionId: A, canvasId: r.canvasId })
    const after = reviews.getReviewCountsForCanvas(r.canvasId)!
    expect(reviewDebtOfSnapshot(reviews.getReviewSnapshotForCanvas(r.canvasId)!)).toEqual({ draftNotes: 0, openNotes: 0, addressedNotes: 0, liveRounds: 0 })
    expect({ d: after.draftNotes, o: after.openNotes, a: after.addressedNotes, l: after.liveRounds }).toEqual({ d: 0, o: 0, a: 0, l: 0 })
  })
})
