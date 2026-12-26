/**
 * What every tab's Canvas button shows (2.1.3-beta.44): the window asks main once for the tabs
 * asked about. The window's own store and main's own handlers, over real files in a temporary
 * folder; a made-up library of canvases.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  dir: '',
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  live: new Set<string>(),
  tabs: [] as { id: string }[],
  /** The canvases whose review counts were asked for, in order. */
  counted: [] as string[],
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => h.handlers.set(ch, fn), on: () => {} },
  BrowserWindow: { fromWebContents: () => null },
  protocol: { handle: () => {}, registerSchemesAsPrivileged: () => {} },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir }))
vi.mock('../../../src/main/install-secret', () => ({ deriveInstallKey: () => Buffer.alloc(32, 7) }))
// Plain writes: no folder's permissions are changed by this file.
vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string | Uint8Array) => { nodeFs.writeFileSync(file, data) },
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    listProfiles: () => [],
  }
})
vi.mock('../../../src/main/canvas/canvas-review-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/canvas-review-store')>()
  return { ...real, getReviewCountsForCanvas: (id: string) => { h.counted.push(id); return real.getReviewCountsForCanvas(id) } }
})
vi.mock('../../../src/main/session-registry', () => ({ isPtySessionLive: (id: string) => h.live.has(id), getSessionMeta: () => undefined }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getTranscriptBinder: () => null }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: { getState: () => ({ sessions: h.tabs }) },
}))

const store = await import('../../../src/main/canvas/canvas-store')
const reviews = await import('../../../src/main/canvas/canvas-review-store')
const link = await import('../../../src/main/canvas/canvas-session-link')
const { registerCanvasHandlers } = await import('../../../src/main/ipc/canvas-handlers')
const { useCanvasTotalsStore, totalsFromEntries } = await import('../../../src/renderer/stores/canvasTotalsStore')
const { IPC } = await import('../../../src/shared/ipc-channels')

const APP_FRAME = {}
const APP_WIN = { isDestroyed: () => false, webContents: { mainFrame: APP_FRAME, send: () => {} } }
const APP = { sender: APP_WIN.webContents, senderFrame: APP_FRAME }
registerCanvasHandlers(() => APP_WIN as never)

/** The calls main has served, by channel, in order, and what each asked. */
const served: string[] = []
const requests: unknown[] = []
function call(channel: string, args: unknown, event: unknown = APP): Promise<any> {
  served.push(channel)
  requests.push(args)
  return Promise.resolve(h.handlers.get(channel)!(event, args))
}
// The window's side of the boundary: `canvas.<name>(args)` is main's `canvas:<name>`.
;(window as any).electronAPI.canvas = new Proxy({}, { get: (_t, name) => (args: unknown) => call(`canvas:${String(name)}`, args) })

const FOREIGN = { sender: { mainFrame: {} }, senderFrame: {} }
const EIGHT = Array.from({ length: 8 }, (_, i) => `tab-${i}`)
const made: string[] = []

beforeEach(() => {
  h.live.clear()
  h.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-canvas-totals-'))
  made.push(h.dir)
  store._resetCanvasStoreForTest()
  reviews._resetCanvasReviewStoreForTest()
  link._resetCanvasSessionLinkForTest()
  link.installCanvasSessionLink()
  useCanvasTotalsStore.getState().reset()
  h.tabs = EIGHT.map((id) => ({ id }))
  served.length = 0
  requests.length = 0
  h.counted.length = 0
})

afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true })
})

describe('eight tabs', () => {
  it('ask main once at a start, and once when every tab\'s canvas has changed', async () => {
    for (const id of EIGHT) store.renderVersion(id, { mode: 'design', html: '<main>x</main>' })
    const totals = useCanvasTotalsStore.getState()
    await Promise.all(EIGHT.map((id) => totals.refresh(id)))
    expect(served).toEqual(['canvas:totals'])
    for (const id of EIGHT) expect(useCanvasTotalsStore.getState().bySessionId[id]?.canvases, id).toBe(1)

    served.length = 0
    vi.useFakeTimers()
    try {
      for (const id of EIGHT) totals.scheduleRefresh(id)
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    expect(served).toEqual(['canvas:totals'])
  })

  it('ask once at a start as the app asks: the Canvas button\'s own ask and each tab mark\'s', async () => {
    vi.useFakeTimers()
    try {
      const totals = useCanvasTotalsStore.getState()
      void totals.refresh(EIGHT[0])
      for (const id of EIGHT) totals.scheduleRefresh(id)
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    expect(served).toEqual(['canvas:totals'])
    expect(requests).toEqual([{ sessionIds: EIGHT, openTileSessionIds: EIGHT }])
  })

  it('ask about the tab that changed alone, every open tab named as on screen', async () => {
    for (const id of EIGHT) store.renderVersion(id, { mode: 'design', html: '<main>x</main>' })
    vi.useFakeTimers()
    try {
      useCanvasTotalsStore.getState().scheduleRefresh(EIGHT[3])
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    expect(requests).toEqual([{ sessionIds: [EIGHT[3]], openTileSessionIds: EIGHT }])
    expect(Object.keys(useCanvasTotalsStore.getState().bySessionId)).toEqual([EIGHT[3]])
  })
})

// ── A made-up library ────────────────────────────────────────────────────────

const ME = 'me-aaaa1111'
const PEER = 'peer-bbbb2222'
const GONE = 'gone-cccc3333'
const ELSEWHERE = 'else-dddd4444'

const spawn = (id: string, project = 'project'): void => link.noteSessionSpawnForCanvas(id, { cwd: path.join(h.dir, project) })

/** One canvas of `session`, under its own subject. */
function canvas(session: string, title: string): { canvasId: string; versionId: string } {
  return store.renderVersion(session, { mode: 'design', title, html: `<!doctype html><p>${title}</p>` })
}
function note(session: string, versionId: string): string {
  const { state } = reviews.upsertAnnotation(session, { scope: 'general', note: 'fix this', versionId })
  return state.reviews.find((r) => r.status === 'draft')!.id
}
const spoilRounds = (canvasId: string): void => fs.writeFileSync(path.join(h.dir, 'canvas', canvasId, 'reviews.json'), 'not json')

/**
 * ME and PEER are open and live; GONE and ELSEWHERE are over, so their canvases have no owner.
 * ME's last canvas is the one it is on.
 */
function library() {
  for (const id of [ME, PEER, GONE]) spawn(id)
  spawn(ELSEWHERE, 'other-project')
  h.live.add(ME).add(PEER)
  h.tabs = [{ id: ME }, { id: PEER }]

  const owned = canvas(ME, 'Checkout flow')
  reviews.submitReview(ME, note(ME, owned.versionId), [], 'reject')
  const completed = canvas(ME, 'Signed off page')
  store.setCanvasCompleted(completed.canvasId, 'user')
  const unreadable = canvas(ME, 'Broken rounds')
  const unnoted = canvas(ME, 'Never annotated')
  const active = canvas(ME, 'Billing settings')
  note(ME, active.versionId)
  const foreign = canvas(PEER, 'Peer only secret')
  // Ownerless and approved, with a rounds file: settled, which only its review debt can say.
  const approved = canvas(GONE, 'Approved and left')
  reviews.submitReview(GONE, note(GONE, approved.versionId), [], 'approve')
  store.setVersionVerdict(GONE, approved.versionId, { state: 'approved' }, 'user')
  const ownerless = canvas(GONE, 'Left behind')
  note(GONE, ownerless.versionId)
  const ownerlessUnreadable = canvas(GONE, 'Left behind, broken')
  const elsewhere = canvas(ELSEWHERE, 'Another project')
  for (const id of [unreadable.canvasId, ownerlessUnreadable.canvasId]) spoilRounds(id)
  reviews._resetCanvasReviewStoreForTest()
  h.counted.length = 0
  const ids = { owned, completed, unreadable, unnoted, active, foreign, approved, ownerless, ownerlessUnreadable, elsewhere }
  return Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, v.canvasId])) as Record<keyof typeof ids, string>
}

/**
 * What the two channels this read took over from answered: the listing with each canvas's
 * count joined where there is one, and the canvases to resume, folded as the store folds them.
 */
function asListed(sessionId: string, tabs: string[]) {
  const entries = store.listAllCanvases(tabs, link.canvasCwdForSession(sessionId), sessionId, link.isSessionLive)
  for (const e of entries) {
    const counts = reviews.getReviewCountsForCanvas(e.canvasId)
    if (counts) e.openReviewCount = counts.openReviewIds.length
    // The one difference: a canvas with no rounds file was never annotated, so nothing is owed on it.
    else if (!reviews.reviewStoreFileExists(e.canvasId)) e.openReviewCount = 0
  }
  const rows = link.listResumableRows(sessionId, tabs)
  // A signed-off canvas is no part of the count: main leaves those out.
  return { ...totalsFromEntries(entries.filter((e) => !e.completed)), resumables: rows.length, resumableRows: rows }
}

const totalsOf = async (sessionId: string) => {
  await useCanvasTotalsStore.getState().refresh(sessionId)
  return useCanvasTotalsStore.getState().bySessionId[sessionId]
}

describe('what a button shows', () => {
  it('is what the listing and the resumables said, for every kind of canvas', async () => {
    const lib = library()
    const tabs = [ME, PEER]
    // Canvases made in one millisecond get stamps a millisecond apart, so the last can lie ahead of the clock, and a read brings
    // such a stamp down to now: two reads on a moving clock can differ. The clock stands past every stamp for both (the date alone
    // is faked, the timers are real).
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 1000)
      for (const sessionId of tabs) expect(await totalsOf(sessionId), sessionId).toEqual(asListed(sessionId, tabs))
    } finally {
      vi.useRealTimers()
    }
    const mine = useCanvasTotalsStore.getState().bySessionId[ME]
    // Signed off is not counted; "could not tell" (one of them) is apart from "nothing owed".
    expect(mine).toMatchObject({ canvases: 4, unknown: 1, openReviews: 1, withOpenReviews: 1, onActive: 0, queue: 3, queueOnActive: 1 })
    expect(mine.resumableRows.map((r) => [r.canvasId, r.noteCount]).sort()).toEqual(
      [[lib.ownerless, 1], [lib.ownerlessUnreadable, 0]].sort(),
    )
  })

  it('says "could not tell" of a broken rounds file only, never of a canvas that was never annotated', async () => {
    const lib = library()
    const answer = await call(IPC.CANVAS_TOTALS, { sessionIds: [ME] })
    const counts = Object.fromEntries(
      answer.bySessionId[ME].entries.map((e: { canvasId: string; openReviewCount?: number }) => [e.canvasId, e.openReviewCount]),
    )
    expect(counts).toEqual({ [lib.owned]: 1, [lib.active]: 0, [lib.unnoted]: 0, [lib.unreadable]: undefined })
  })

  it('never names a canvas a live other session is working on', async () => {
    const lib = library()
    const answer = await call(IPC.CANVAS_TOTALS, { sessionIds: [ME, PEER] })
    const mine = JSON.stringify(answer.bySessionId[ME])
    const theirs = JSON.stringify(answer.bySessionId[PEER])
    expect(mine).not.toContain(lib.foreign)
    for (const id of [lib.owned, lib.active, lib.unreadable, lib.unnoted, lib.completed]) expect(theirs).not.toContain(id)
    expect(mine + theirs).not.toContain(lib.elsewhere)
    // Each tab's list holds its own canvases only; another's ownerless one is offered to resume.
    const listed = (id: string): string[] => answer.bySessionId[id].entries.map((e: { canvasId: string }) => e.canvasId).sort()
    expect(listed(ME)).toEqual([lib.owned, lib.active, lib.unreadable, lib.unnoted].sort())
    expect(listed(PEER)).toEqual([lib.foreign])
  })

  it('holds no folder, no path and no text of a note', async () => {
    library()
    const text = JSON.stringify(await call(IPC.CANVAS_TOTALS, { sessionIds: [ME, PEER] }))
    expect(text).not.toContain(JSON.stringify(h.dir).slice(1, -1))
    for (const key of ['"cwd"', '"note"', '"annotations"', '"path"', '"distRoot"', '"htmlPath"']) expect(text).not.toContain(key)
  })

  it('offers no canvas of a tab still on screen to resume, though its program has ended', async () => {
    const lib = library()
    const offered = async (openTileSessionIds: string[]): Promise<string[]> => {
      const answer = await call(IPC.CANVAS_TOTALS, { sessionIds: [ME], openTileSessionIds })
      return answer.bySessionId[ME].resumables.map((r: { canvasId: string }) => r.canvasId).sort()
    }
    expect(await offered([ME, GONE])).toEqual([])
    // Its tab closed: they are offered, all but the approved one.
    expect(await offered([ME])).toEqual([lib.ownerless, lib.ownerlessUnreadable].sort())
  })

  it('still offers a closed tab\'s other canvases after a change that names that tab', async () => {
    const lib = library()
    h.tabs = [{ id: ME }]
    expect((await totalsOf(ME)).resumables).toBe(2)
    vi.useFakeTimers()
    try {
      // As main pushes it when one of the gone session's canvases is deleted.
      useCanvasTotalsStore.getState().scheduleRefresh(GONE)
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    expect(useCanvasTotalsStore.getState().bySessionId[ME].resumableRows.map((r) => r.canvasId)).toContain(lib.ownerless)
    expect(useCanvasTotalsStore.getState().bySessionId[ME].resumables).toBe(2)
  })
})

describe('canvas:totals', () => {
  it('reads each canvas\'s review counts once for the whole call', async () => {
    library()
    await call(IPC.CANVAS_TOTALS, { sessionIds: [ME, PEER, ...EIGHT] })
    expect(h.counted.length).toBeGreaterThan(5)
    expect(h.counted).toEqual([...new Set(h.counted)])
  })

  it('refuses another sender, having read nothing', async () => {
    library()
    expect(await call(IPC.CANVAS_TOTALS, { sessionIds: [ME] }, FOREIGN)).toEqual({ bySessionId: {} })
    expect(h.counted).toEqual([])
  })

  it('refuses a request of any other shape', async () => {
    for (const bad of [
      {}, { sessionIds: 'x' }, { sessionIds: ['../x'] }, { sessionIds: [ME], cwd: '/' },
      { sessionIds: Array.from({ length: 257 }, () => ME) },
    ]) {
      await expect(call(IPC.CANVAS_TOTALS, bad), JSON.stringify(bad).slice(0, 60)).rejects.toThrow()
    }
  })
})
