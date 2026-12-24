import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * 2.1.3-beta.43 (lane WEBS43): the one door to the built-in browser's kept
 * stores (an account's web sign-in, a tab's browser). The computer's key store
 * is asked before the first of them is opened; in a run where it gives no key,
 * none is opened, so each stays as it is on the disk.
 */

const dir = mkdtempSync(join(tmpdir(), 'aicc-door-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const state = vi.hoisted(() => ({
  packaged: true,
  data: '',
  asked: 0,
  answer: (): Promise<Buffer> => Promise.resolve(Buffer.from('v10x')),
  backend: 'gnome_libsecret',
  opened: [] as string[],
  lines: [] as string[],
}))

vi.mock('electron', () => ({
  app: { get isPackaged() { return state.packaged }, getPath: () => state.data },
  safeStorage: {
    encryptStringAsync: () => { state.asked++; return state.answer() },
    getSelectedStorageBackend: () => state.backend,
  },
  session: { fromPartition: (p: string) => { state.opened.push(p); return { of: p } } },
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: (l: string) => { state.lines.push(l) }, logError: (l: string) => { state.lines.push(l) } }))

const CLOSED = "This computer's key store did not answer, so the page stays closed."
const PARTITION = 'persist:claude-web-profile-abc'
const platform = process.platform
let n = 0

/** A new run of the app over the same or a new data folder. */
async function run(on: NodeJS.Platform = 'win32') {
  Object.defineProperty(process, 'platform', { value: on, configurable: true })
  vi.resetModules()
  return import('../../src/main/browser-store/door')
}
const refuse = (): Promise<Buffer> => Promise.reject(new Error('Encryption is not available'))
const says = (tag: string) => (): Promise<Buffer> => Promise.resolve(Buffer.from(`${tag}cipher`))
const settle = () => new Promise((r) => setTimeout(r, 50))

beforeEach(() => {
  Object.assign(state, { packaged: true, data: join(dir, `run-${++n}`), asked: 0, answer: says('v10'), backend: 'gnome_libsecret', opened: [], lines: [] })
  mkdirSync(state.data, { recursive: true })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  vi.useRealTimers()
})

describe('the door to the kept stores', () => {
  it('opens no store before the key store has answered', async () => {
    const door = await run()
    expect(door.keyDoorOpen(PARTITION)).toBe(false)
    expect(() => door.keptSession(PARTITION)).toThrow(CLOSED)
    expect(() => door.keptPartition(PARTITION)).toThrow(CLOSED)
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it('asks once for callers at the same time, and a yes holds for the run', async () => {
    const door = await run()
    expect(await Promise.all([door.openKeyStore(), door.openKeyStore()])).toEqual(['open', 'open'])
    expect(await door.openKeyStore()).toBe('open')
    expect(state.asked).toBe(1)
    expect(door.keyDoorOpen(PARTITION)).toBe(true)
    expect(door.keptSession(PARTITION)).toEqual({ of: PARTITION })
    expect(door.keptPartition(PARTITION)).toEqual({ partition: PARTITION })
    expect(state.opened).toEqual([PARTITION])
    expect(state.lines).toEqual([])
  })

  it('a refusal holds for the run; a question still standing is asked again, and a yes given late opens', async () => {
    mkdirSync(join(state.data, 'Partitions', 'claude-web-profile-abc', 'Network'), { recursive: true })
    writeFileSync(join(state.data, 'Partitions', 'claude-web-profile-abc', 'Network', 'Cookies'), 'x')
    // Refused: this run gets no other answer.
    let door = await run()
    state.answer = refuse
    expect(await door.openKeyStore()).toBe('refused')
    state.answer = says('v10')
    expect(await door.openKeyStore()).toBe('refused')
    expect(state.asked).toBe(1)
    expect(() => door.keptSession(PARTITION)).toThrow(CLOSED)
    expect(state.opened).toEqual([])
    await settle()
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toContain('stores left closed: 1')
    expect(state.lines[0]).not.toMatch(/claude-web|profile-abc|aicc-door|Encryption is not/)

    // Nothing came in time: the question stands, and the next call asks it again.
    door = await run()
    state.asked = 0
    vi.useFakeTimers()
    let yes!: (cipher: Buffer) => void
    const question = new Promise<Buffer>((done) => { yes = done })
    state.answer = () => question
    let first: string | undefined
    void door.openKeyStore().then((s) => { first = s })
    await vi.advanceTimersByTimeAsync(door.KEY_MS - 1)
    expect(first).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(first).toBe('waiting')
    expect(door.keyDoorOpen(PARTITION)).toBe(false)
    vi.useRealTimers()
    yes(Buffer.from('v10cipher'))
    expect(await door.openKeyStore()).toBe('open')
    expect(state.asked).toBe(2)
    expect(door.keyDoorOpen(PARTITION)).toBe(true)
  })

  it('is open without asking in the development app, whose program does not encrypt', async () => {
    state.packaged = false
    const door = await run()
    expect(door.keyDoorOpen(PARTITION)).toBe(true)
    expect(await door.openKeyStore()).toBe('open')
    door.keptSession(PARTITION)
    expect(state.asked).toBe(0)
  })
})

describe('Linux: the kind of key store', () => {
  const answered = async (tag: string, backend = 'gnome_libsecret'): Promise<boolean> => {
    state.answer = says(tag)
    state.backend = backend
    return (await (await run('linux')).openKeyStore()) === 'open'
  }
  const kept = () => (existsSync(join(state.data, 'browser-store-key')) ? readFileSync(join(state.data, 'browser-store-key'), 'utf8') : null)

  it("opens with no key store, under the engine's own key, and records no kind", async () => {
    expect(await answered('v10')).toBe(true)
    expect(kept()).toBeNull()
  })

  it('records the kind of the key store, and opens under the same kind', async () => {
    expect(await answered('v11')).toBe(true)
    expect(kept()).toBe('gnome_libsecret')
    expect(await answered('v11')).toBe(true)
  })

  it('stays closed under another kind, and with the key store gone', async () => {
    expect(await answered('v11')).toBe(true)
    expect(await answered('v11', 'kwallet5')).toBe(false)
    expect(await answered('v10')).toBe(false)
    expect(kept()).toBe('gnome_libsecret')
  })

  it("opens when a key store appears where there was none (the engine's own key is still held), and records it", async () => {
    expect(await answered('v10')).toBe(true)
    expect(await answered('v11')).toBe(true)
    expect(kept()).toBe('gnome_libsecret')
    expect(await answered('v10')).toBe(false)
  })

  it('stays closed when the kind cannot be read', async () => {
    mkdirSync(join(state.data, 'browser-store-key'))
    expect(await answered('v11')).toBe(false)
  })

  it('records nothing and compares nothing elsewhere', async () => {
    writeFileSync(join(state.data, 'browser-store-key'), 'gnome_libsecret')
    expect(await (await run('darwin')).openKeyStore()).toBe('open')
  })
})

describe('a clear in a run whose door has not opened', () => {
  it("removes the store's folder without opening it", async () => {
    const door = await run()
    const folder = join(state.data, 'Partitions', 'webview-tab1')
    mkdirSync(join(folder, 'Network'), { recursive: true })
    writeFileSync(join(folder, 'Network', 'Cookies'), 'x')
    await door.removeKeptStore('persist:webview-Tab1')
    expect(existsSync(folder)).toBe(false)
    await expect(door.removeKeptStore('persist:webview-gone')).resolves.toBeUndefined()
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it('opens nothing on a store until its removal has ended', async () => {
    const door = await run()
    expect(await door.openKeyStore()).toBe('open')
    const removal = door.removeKeptStore(PARTITION)
    expect(door.keyDoorOpen(PARTITION)).toBe(false)
    expect(() => door.keptSession(PARTITION)).toThrow()
    expect(() => door.keptPartition(PARTITION)).toThrow()
    expect(state.opened).toEqual([])
    await removal
    expect(door.keyDoorOpen(PARTITION)).toBe(true)
    expect(door.keptSession(PARTITION)).toEqual({ of: PARTITION })
  })

  it('refuses a name that is not a kept store', async () => {
    const door = await run()
    for (const bad of ['persist:../x', 'persist:a/b', 'persist:', 'claude-web-x']) {
      await expect(door.removeKeptStore(bad), bad).rejects.toThrow()
    }
  })
})
