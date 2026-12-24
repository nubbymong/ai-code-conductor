import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

/**
 * 2.1.3-beta.43 (lane WEBS43): how the one save of the browser's stores of an
 * earlier version meets Electron: a hidden page of its own on each store, the
 * engine's own reading and writing of each value, the key asked for first, and
 * only in the packaged app (the switch is not in the development program).
 *
 * The key store's stand-in answers for every system, and each test names the
 * one it runs as, so it runs the same on every machine.
 */

const dir = mkdtempSync(join(tmpdir(), 'aicc-store-wiring-'))
const platform = process.platform
const runOn = (name: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: name, configurable: true })
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
  runOn(platform)
})

interface Page { partition: string | undefined; session: object; isDestroyed(): boolean; loadURL: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; debugger: { attach: ReturnType<typeof vi.fn>; detach: ReturnType<typeof vi.fn>; sendCommand: ReturnType<typeof vi.fn> } }
const held = { name: 'sessionKey', value: 'made-up', domain: '.example.test', path: '/', expires: 4_000_000_000, httpOnly: true, secure: true, session: false }
const state = vi.hoisted(() => ({
  packaged: true,
  pages: [] as unknown[],
  others: [] as unknown[],
  sent: [] as unknown[],
  key: true,
  /** The mark on what the key store encrypts: v10 is the engine's own key, v11 a Linux key store's. */
  tag: 'v10',
  signingIn: false,
  lines: [] as string[],
  followed: [] as string[],
  data: '',
  quit: [] as Array<() => void>,
  /** While set, a folder's removal waits for it. */
  removal: null as Promise<void> | null,
  sessions: new Map<string, { partition: string; cookies: { flushStore: () => Promise<void> } }>(),
  /** Each view made, known only weakly, so the test holds none of them. */
  views: [] as Array<WeakRef<object>>,
  /** While set, a page's load and each reading of its values clean up memory and note whether its view is there. */
  cleanUp: null as null | ((view: WeakRef<object>) => Promise<void>),
  alive: [] as boolean[],
  /** While set, a page's load never ends. */
  stuck: false,
}))

setFlagsFromString('--expose-gc')
const collectGarbage = runInNewContext('gc') as () => void
/** The real one: the fake timers take over the global. */
const realImmediate = setImmediate
/** A clean-up of memory, after the queue has turned once (a WeakRef keeps its object for the rest of the job that made or read it). */
async function cleanUpMemory(): Promise<void> {
  await new Promise<void>((done) => { realImmediate(done) })
  collectGarbage()
}

const sessionOf = (partition: string) => {
  let s = state.sessions.get(partition)
  if (!s) state.sessions.set(partition, (s = { partition, cookies: { flushStore: vi.fn(async () => {}) } }))
  return s
}

vi.mock('electron', () => ({
  app: { get isPackaged() { return state.packaged }, getPath: () => state.data, once: (_event: string, fn: () => void) => { state.quit.push(fn) } },
  safeStorage: {
    encryptStringAsync: vi.fn(async () => { if (!state.key) throw new Error('Encryption is not available'); return Buffer.from(`${state.tag}cipher`) }),
    getSelectedStorageBackend: () => 'gnome_libsecret',
  },
  session: { fromPartition: (p: string) => sessionOf(p), get defaultSession() { return sessionOf('') } },
  webContents: { getAllWebContents: () => [...(state.pages as Page[]).filter((p) => !p.close.mock.calls.length), ...state.others] },
  WebContentsView: class {
    webContents: Page
    constructor(options: { webPreferences: Record<string, unknown> }) {
      const partition = options.webPreferences.partition as string | undefined
      const self = new WeakRef<object>(this)
      state.views.push(self)
      this.webContents = {
        partition,
        session: sessionOf(partition ?? ''),
        isDestroyed: () => false,
        loadURL: vi.fn(async () => { if (state.stuck) await new Promise<void>(() => {}); await state.cleanUp?.(self) }),
        close: vi.fn(),
        debugger: {
          attach: vi.fn(), detach: vi.fn(),
          sendCommand: vi.fn(async (method: string, params?: unknown) => {
            state.sent.push([partition ?? '', method, params])
            if (method === 'Network.getAllCookies') await state.cleanUp?.(self)
            return method === 'Network.getAllCookies' ? { cookies: [held] } : { success: true }
          }),
        },
      }
      ;(state.pages as Page[]).push(this.webContents)
      expect(options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false })
    }
  },
}))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return { ...real, rm: async (...args: Parameters<typeof real.rm>) => { await state.removal; return real.rm(...args) } }
})
vi.mock('../../src/main/debug-logger', () => ({ logInfo: (l: string) => { state.lines.push(l) }, logError: (l: string) => { state.lines.push(l) } }))
vi.mock('../../src/main/account-web/sign-in-flight', () => ({ signInInFlight: () => state.signingIn }))
vi.mock('../../src/main/account-web/web-session-expiry', () => ({ refreshClaudeWebExpiry: async (id: string) => { state.followed.push(id) } }))

let { startBrowserStoreRewrite, SETTLE_MS, SILENT_MS } = await import('../../src/main/browser-store/wiring')

let n = 0
function seed(): void {
  state.data = join(dir, `run-${++n}`)
  for (const parts of [['Network'], ['Partitions', 'account-a', 'Network']]) {
    mkdirSync(join(state.data, ...parts), { recursive: true })
    writeFileSync(join(state.data, ...parts, 'Cookies'), 'x')
  }
}
const record = () => JSON.parse(readFileSync(join(state.data, 'browser-store.json'), 'utf8'))
async function start(): Promise<void> {
  const word = startBrowserStoreRewrite()
  word(false)
  await vi.advanceTimersByTimeAsync(SETTLE_MS)
  vi.useRealTimers()
  await vi.waitFor(() => expect(state.lines.length).toBeGreaterThan(0))
}

beforeEach(async () => {
  // A new run of the app: the door has not opened.
  vi.resetModules()
  ;({ startBrowserStoreRewrite, SETTLE_MS, SILENT_MS } = await import('../../src/main/browser-store/wiring'))
  Object.assign(state, { packaged: true, pages: [], others: [], sent: [], key: true, tag: 'v10', signingIn: false, lines: [], followed: [], quit: [], removal: null, views: [], cleanUp: null, alive: [], stuck: false })
  runOn('win32')
  state.sessions.clear()
  seed()
  vi.useFakeTimers()
})

describe('the save of the stores, in the app', () => {
  it('opens a hidden page on each store, reads and writes through the engine, and records it', async () => {
    await start()
    expect((state.pages as Page[]).map((p) => p.partition)).toEqual([undefined, 'persist:account-a'])
    for (const page of state.pages as Page[]) {
      expect(page.loadURL).toHaveBeenCalledWith('about:blank')
      expect(page.debugger.attach).toHaveBeenCalled()
      expect(page.debugger.detach).toHaveBeenCalled()
      expect(page.close).toHaveBeenCalled()
    }
    const { session: _session, ...written } = held
    expect(state.sent).toContainEqual(['persist:account-a', 'Network.setCookie', written])
    expect(state.sessions.get('persist:account-a')!.cookies.flushStore).toHaveBeenCalled()
    expect(record()).toEqual({ version: 1, done: ['', 'account-a'], complete: true })
  })

  it('holds each hidden page until it has closed it, through a clean-up of memory', async () => {
    state.cleanUp = async (view) => {
      await cleanUpMemory()
      state.alive.push(view.deref() !== undefined)
    }
    await start()
    expect(record().complete).toBe(true)
    // Two stores, each cleaned up at its load, its reading and its reading back.
    expect(state.alive).toEqual([true, true, true, true, true, true])
    // Once closed, a view is held no longer.
    await cleanUpMemory()
    expect(state.views.map((view) => view.deref())).toEqual([undefined, undefined])
  })

  it('gives up on a page whose load never ends: closed after the time limit of one answer, and held no longer', async () => {
    state.stuck = true
    startBrowserStoreRewrite()(false)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    // waitFor turns the fake clock a little at each look, while the store list is read for real.
    await vi.waitFor(() => expect(state.pages).toHaveLength(1))
    const first = (state.pages as Page[])[0]
    await vi.advanceTimersByTimeAsync(14_000)
    expect(first.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(first.close).toHaveBeenCalledOnce()
    await cleanUpMemory()
    expect(state.views[0].deref()).toBeUndefined()
    // The next store goes the same way, and the run ends.
    await vi.waitFor(() => expect(state.pages).toHaveLength(2))
    await vi.advanceTimersByTimeAsync(15_000)
    expect((state.pages as Page[])[1].close).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(state.lines.join('\n')).toContain('0 of 2 store(s) saved again'))
    expect(record()).toEqual({ version: 1, done: [], complete: false })
  })

  // The close of a page refers to its view too, so no clean-up of memory in a test can tell `add` missing from `add` there.
  // The build drops a view that only `webContents` is read from, so the pin is on the words that hold it.
  it('puts each view it makes into the held set, and takes it out at the close', () => {
    const wiring = readFileSync(resolve(__dirname, '../../src/main/browser-store/wiring.ts'), 'utf8')
    expect(wiring).toContain('held.add(view)')
    expect(wiring).toContain('held.delete(view)')
  })

  it('saves the stores on Linux under a key store of its own', async () => {
    runOn('linux')
    state.tag = 'v11'
    await start()
    expect((state.pages as Page[]).map((p) => p.partition)).toEqual([undefined, 'persist:account-a'])
    expect(record()).toEqual({ version: 1, done: ['', 'account-a'], complete: true })
  })

  it("brings the saved end of a claude.ai session up once it has read that account's store", async () => {
    mkdirSync(join(state.data, 'Partitions', 'claude-web-profile-abc', 'Network'), { recursive: true })
    writeFileSync(join(state.data, 'Partitions', 'claude-web-profile-abc', 'Network', 'Cookies'), 'x')
    await start()
    await vi.waitFor(() => expect(record().complete).toBe(true))
    expect(state.followed).toEqual(['profile-abc'])
  })

  it('leaves a store of another key store unopened, and saves the others', async () => {
    runOn('linux')
    state.tag = 'v11'
    writeFileSync(join(state.data, 'browser-store-key'), JSON.stringify({ version: 1, kinds: { 'account-a': 'kwallet5' } }))
    await start()
    expect((state.pages as Page[]).map((p) => p.partition)).toEqual([undefined])
    expect(state.sessions.has('persist:account-a')).toBe(false)
    await vi.waitFor(() => expect(record()).toEqual({ version: 1, done: [''], complete: false }))
  })

  it('leaves a store that has a page of its own open, and any store while a sign-in runs', async () => {
    state.others = [{ session: sessionOf('persist:account-a'), isDestroyed: () => false }]
    await start()
    expect((state.pages as Page[]).map((p) => p.partition)).toEqual([undefined])
    expect(record()).toEqual({ version: 1, done: [''], complete: false })

    Object.assign(state, { pages: [], others: [], lines: [], signingIn: true })
    seed()
    vi.useFakeTimers()
    await start()
    expect(state.pages).toEqual([])
  })

  it('leaves a store that is being removed unopened', async () => {
    const door = await import('../../src/main/browser-store/door')
    const word = startBrowserStoreRewrite()
    let gone!: () => void
    state.removal = new Promise<void>((done) => { gone = done })
    const removal = door.removeKeptStore('persist:account-a')
    word(false)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    vi.useRealTimers()
    await vi.waitFor(() => expect(state.lines.length).toBeGreaterThan(0))
    gone()
    await removal
    expect(state.sessions.has('persist:account-a')).toBe(false)
    expect((state.pages as Page[]).map((p) => p.partition)).toEqual([undefined])
  })

  it('opens nothing when no key can be had, and says so in one line', async () => {
    state.key = false
    await start()
    expect(state.pages).toEqual([])
    expect(state.sessions.has('persist:account-a')).toBe(false)
    expect(state.lines).toHaveLength(1)
    expect(() => record()).toThrow()
  })

  it('does nothing in the development app, whose program does not have the switch', async () => {
    state.packaged = false
    const word = startBrowserStoreRewrite()
    word(false)
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2)
    expect(state.pages).toEqual([])
    expect(state.lines).toEqual([])
  })

  it('starts nothing once the app is quitting', async () => {
    const word = startBrowserStoreRewrite()
    word(false)
    for (const quit of state.quit) quit()
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 50))
    expect(state.pages).toEqual([])
  })

  it('starts in a run whose window says no word', async () => {
    startBrowserStoreRewrite()
    await vi.advanceTimersByTimeAsync(SILENT_MS - 1)
    expect(state.pages).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    vi.useRealTimers()
    await vi.waitFor(() => expect(record().complete).toBe(true))
  })

  it('is started by the app, on the same word that ends the splash', () => {
    const index = readFileSync(resolve(__dirname, '../../src/main/index.ts'), 'utf8')
    expect(index).toContain('registerAppReadyHandlers(() => mainWindow, startBrowserStoreRewrite())')
  })
})
