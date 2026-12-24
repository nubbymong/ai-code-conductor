/**
 * What every tab's Canvas button shows (2.1.3-beta.44): the window asks main once for all its
 * tabs. The window's own store and main's own handlers, over real files in a temporary folder; a
 * made-up library of canvases.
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
vi.mock('../../../src/main/session-registry', () => ({ isPtySessionLive: (id: string) => h.live.has(id), getSessionMeta: () => undefined }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getTranscriptBinder: () => null }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: { getState: () => ({ sessions: h.tabs }) },
}))

const store = await import('../../../src/main/canvas/canvas-store')
const reviews = await import('../../../src/main/canvas/canvas-review-store')
const link = await import('../../../src/main/canvas/canvas-session-link')
const { registerCanvasHandlers } = await import('../../../src/main/ipc/canvas-handlers')
const { useCanvasTotalsStore } = await import('../../../src/renderer/stores/canvasTotalsStore')

const APP_FRAME = {}
const APP_WIN = { isDestroyed: () => false, webContents: { mainFrame: APP_FRAME, send: () => {} } }
const APP = { sender: APP_WIN.webContents, senderFrame: APP_FRAME }
registerCanvasHandlers(() => APP_WIN as never)

/** The calls main has served, by channel, in order. */
const served: string[] = []
function call(channel: string, args: unknown, event: unknown = APP): Promise<any> {
  served.push(channel)
  return Promise.resolve(h.handlers.get(channel)!(event, args))
}
// The window's side of the boundary: `canvas.<name>(args)` is main's `canvas:<name>`.
;(window as any).electronAPI.canvas = new Proxy({}, { get: (_t, name) => (args: unknown) => call(`canvas:${String(name)}`, args) })

const EIGHT = Array.from({ length: 8 }, (_, i) => `tab-${i}`)
const made: string[] = []

beforeEach(() => {
  h.live.clear()
  h.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-canvas-totals-'))
  made.push(h.dir)
  store._resetCanvasStoreForTest()
  reviews._resetCanvasReviewStoreForTest()
  link._resetCanvasSessionLinkForTest()
  useCanvasTotalsStore.getState().reset()
  h.tabs = EIGHT.map((id) => ({ id }))
  served.length = 0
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
})
