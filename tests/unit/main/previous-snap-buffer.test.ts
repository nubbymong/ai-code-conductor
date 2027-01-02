// The previous Snap under Electron 45 (plan 2.1.3-beta.33, lane DB;
// src/main/previous-snap-buffer.ts).
//
// electron-screenshots' own preload (node_modules/electron-screenshots/lib/
// preload.js, the real file) is run here the way Electron 45 runs a sandboxed
// preload: compiled as a function of require, process, exports, module and
// global, in a context with no Buffer (Electron 45's
// shell/renderer/preload_environment.cc). Without the code main gives its
// world, its OK and Save throw (the check is shown red); with it, they send
// the picture's bytes as a Uint8Array over the same memory, as the earlier
// preload's Buffer did. Then the wiring: a press of the previous Snap gives
// the package's page that code, in Electron's context-isolation world, each
// time the page loads, and a page without the calls is left alone.
//
// Stand-ins only: no window, page, capture or file is real.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'
import * as vm from 'vm'
import { EventEmitter } from 'events'

const page = vi.hoisted(() => ({ made: [] as Array<{ emit: (e: string, ...a: unknown[]) => boolean; $view: { webContents: unknown } }>, shape: 'electron' as 'electron' | 'bare' }))

vi.mock('electron', () => ({
  BrowserWindow: class {},
  desktopCapturer: { getSources: async () => [] },
  dialog: { showMessageBox: async () => ({ response: 1 }) },
  ipcMain: { removeAllListeners: () => {} },
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
  shell: { openExternal: async () => {} },
  systemPreferences: { getMediaAccessStatus: () => 'granted' },
}))
vi.mock('electron-screenshots', async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  class FakeScreenshots extends Emitter {
    $win = null
    $view: { webContents: unknown }
    constructor() {
      super()
      if (page.shape === 'electron') {
        const wc = new Emitter() as Emitter & { calls: Array<[number, Array<{ code: string }>]>; executeJavaScriptInIsolatedWorld: (w: number, s: Array<{ code: string }>) => Promise<unknown>; isDestroyed: () => boolean; close: () => void }
        wc.calls = []
        wc.executeJavaScriptInIsolatedWorld = async (w, s) => { wc.calls.push([w, s]); return undefined }
        wc.isDestroyed = () => false
        wc.close = () => {}
        this.$view = { webContents: wc }
      } else {
        // The shape the other previous-Snap tests use: no on, no isolated world.
        this.$view = { webContents: { isDestroyed: () => false, close: () => {} } }
      }
      page.made.push(this)
    }
    async startCapture(): Promise<void> { this.emit('cancel', {}) }
  }
  return { default: FakeScreenshots }
})
vi.mock('../../../src/main/data-paths', () => ({ getResourcesDirectory: () => '' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { givePreviousSnapItsBuffer, PRELOAD_WORLD_ID, PREVIOUS_SNAP_BUFFER_CODE } = await import('../../../src/main/previous-snap-buffer')
const { captureRectangle } = await import('../../../src/main/screenshot-capture')

const ROOT = resolve(__dirname, '..', '..', '..')
const PRELOAD = join(ROOT, 'node_modules', 'electron-screenshots', 'lib', 'preload.js')

interface Sent { channel: string; args: unknown[] }
type ScreenshotsApi = Record<string, (...a: unknown[]) => unknown>

/** The package's preload, run as Electron 45 runs a sandboxed one, in a fresh
 *  context; `withBuffer` runs it as Electron 44 did (Buffer passed in). */
function runPreload(opts: { withBuffer?: boolean; giveCode?: boolean } = {}) {
  const sent: Sent[] = []
  let api: ScreenshotsApi | undefined
  const electron = {
    contextBridge: { exposeInMainWorld: (name: string, value: ScreenshotsApi) => { if (name === 'screenshots') api = value } },
    ipcRenderer: { send: (channel: string, ...args: unknown[]) => { sent.push({ channel, args }) }, on: () => {}, off: () => {} },
  }
  const required: string[] = []
  const requireFn = (id: string) => {
    required.push(id)
    if (id === 'electron') return electron
    throw new Error(`a sandboxed preload cannot require ${id}`)
  }
  const ctx = vm.createContext({ console: { log: () => {} } })
  const global = vm.runInContext('globalThis', ctx)
  if (opts.giveCode) vm.runInContext(PREVIOUS_SNAP_BUFFER_CODE, ctx)
  const params = opts.withBuffer ? ['require', 'process', 'exports', 'module', 'global', 'Buffer'] : ['require', 'process', 'exports', 'module', 'global']
  const fn = vm.compileFunction(readFileSync(PRELOAD, 'utf8'), params, { parsingContext: ctx })
  const mod = { exports: {} }
  fn(requireFn, { platform: process.platform }, mod.exports, mod, global, ...(opts.withBuffer ? [Buffer] : []))
  if (!api) throw new Error('the preload exposed no screenshots API')
  return { api, sent, required, ctx }
}

const picture = () => {
  const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  return { ab: bytes.buffer, bytes: [...bytes] }
}
const tag = (v: unknown) => Object.prototype.toString.call(v)

describe('the previous Snap\'s preload under Electron 45 (lane DB)', () => {
  it('needs only electron, and its OK and Save throw with no Buffer in scope (the breakage, shown)', () => {
    const { api, sent, required } = runPreload()
    expect(required).toEqual(['electron'])
    const { ab } = picture()
    expect(() => api.ok(ab, { x: 1 })).toThrow(/Buffer is not defined/)
    expect(() => api.save(ab, { x: 1 })).toThrow(/Buffer is not defined/)
    expect(sent).toEqual([])
  })

  it('with the code main gives its world, OK and Save send the picture\'s bytes as a Uint8Array over the same memory', () => {
    const { api, sent } = runPreload({ giveCode: true })
    const { ab, bytes } = picture()
    api.ok(ab, { x: 1 })
    api.save(ab, { y: 2 })
    expect(sent.map((s) => s.channel)).toEqual(['SCREENSHOTS:ok', 'SCREENSHOTS:save'])
    for (const s of sent) {
      const [data] = s.args as [Uint8Array]
      expect(tag(data)).toBe('[object Uint8Array]')
      expect([...data]).toEqual(bytes)
      expect(data.buffer).toBe(ab)
    }
    expect(sent[0].args[1]).toEqual({ x: 1 })
    expect(sent[1].args[1]).toEqual({ y: 2 })
  })

  it('sends what the Electron 44 preload sent: the same bytes, a Uint8Array over the same memory', () => {
    const before = runPreload({ withBuffer: true })
    const after = runPreload({ giveCode: true })
    const { ab } = picture()
    before.api.ok(ab, {})
    after.api.ok(ab, {})
    const [old] = before.sent[0].args as [Uint8Array]
    const [now] = after.sent[0].args as [Uint8Array]
    expect(Buffer.isBuffer(old)).toBe(true)
    expect(tag(old)).toBe(tag(now))
    expect([...now]).toEqual([...old])
    expect([now.buffer, now.byteOffset, now.byteLength]).toEqual([old.buffer, old.byteOffset, old.byteLength])
  })

  it('leaves a world that has a Buffer of its own as it is, and cannot be replaced after', () => {
    const ctx = vm.createContext({})
    vm.runInContext('globalThis.Buffer = { own: true }', ctx)
    vm.runInContext(PREVIOUS_SNAP_BUFFER_CODE, ctx)
    expect(vm.runInContext('Buffer.own', ctx)).toBe(true)
    const fresh = vm.createContext({})
    vm.runInContext(PREVIOUS_SNAP_BUFFER_CODE, fresh)
    vm.runInContext('try { globalThis.Buffer = 1 } catch {}', fresh)
    expect(vm.runInContext('typeof Buffer.from', fresh)).toBe('function')
  })
})

describe('main gives the previous Snap\'s page that code (lane DB)', () => {
  afterEach(() => { page.made.length = 0; page.shape = 'electron' })

  it('in the context-isolation world, each time the page loads', async () => {
    const wc = new EventEmitter() as EventEmitter & { executeJavaScriptInIsolatedWorld: ReturnType<typeof vi.fn> }
    wc.executeJavaScriptInIsolatedWorld = vi.fn(async () => undefined)
    expect(givePreviousSnapItsBuffer(wc)).toBe(true)
    expect(wc.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    wc.emit('dom-ready')
    wc.emit('dom-ready')
    expect(PRELOAD_WORLD_ID).toBe(999)
    expect(wc.executeJavaScriptInIsolatedWorld.mock.calls).toEqual([[999, [{ code: PREVIOUS_SNAP_BUFFER_CODE }]], [999, [{ code: PREVIOUS_SNAP_BUFFER_CODE }]]])
  })

  it('never throws: a page without the calls is left alone, and a call that fails is swallowed', async () => {
    expect(givePreviousSnapItsBuffer(null)).toBe(false)
    expect(givePreviousSnapItsBuffer(undefined)).toBe(false)
    expect(givePreviousSnapItsBuffer({ isDestroyed: () => false } as never)).toBe(false)
    const gone = new EventEmitter() as EventEmitter & { executeJavaScriptInIsolatedWorld: () => Promise<unknown> }
    gone.executeJavaScriptInIsolatedWorld = () => Promise.reject(new Error('Render frame was disposed'))
    expect(givePreviousSnapItsBuffer(gone)).toBe(true)
    expect(() => gone.emit('dom-ready')).not.toThrow()
    const throws = new EventEmitter() as EventEmitter & { executeJavaScriptInIsolatedWorld: () => Promise<unknown> }
    throws.executeJavaScriptInIsolatedWorld = () => { throw new Error('destroyed') }
    expect(givePreviousSnapItsBuffer(throws)).toBe(true)
    expect(() => throws.emit('dom-ready')).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
  })

  it('a press of the previous Snap gives the package\'s page the code when it loads', async () => {
    const windows = { platform: 'win32', status: () => 'granted', prompt: async () => {}, ask: async () => false, open: () => {} } as never
    expect(await captureRectangle({ isDestroyed: () => false } as never, windows)).toBeNull()
    expect(page.made).toHaveLength(1)
    const wc = page.made[0].$view.webContents as EventEmitter & { calls: Array<[number, Array<{ code: string }>]> }
    expect(wc.listenerCount('dom-ready')).toBe(1)
    wc.emit('dom-ready')
    expect(wc.calls).toEqual([[999, [{ code: PREVIOUS_SNAP_BUFFER_CODE }]]])
  })

  it('a press with a page of the bare shape still answers (cancelled: nothing)', async () => {
    page.shape = 'bare'
    const windows = { platform: 'win32', status: () => 'granted', prompt: async () => {}, ask: async () => false, open: () => {} } as never
    expect(await captureRectangle({ isDestroyed: () => false } as never, windows)).toBeNull()
    expect(page.made).toHaveLength(1)
  })
})
