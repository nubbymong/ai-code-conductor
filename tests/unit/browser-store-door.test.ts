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
const OTHER = 'This page was saved with another key store of this computer, so it stays closed.'
const ONE = 'persist:claude-web-profile-abc'
const TWO = 'persist:claude-web-profile-xyz'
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
const folder = (partition: string) => join(state.data, 'Partitions', partition.slice('persist:'.length).toLowerCase())
/** A store of this partition on the disk. */
function onDisk(partition: string): void {
  mkdirSync(join(folder(partition), 'Network'), { recursive: true })
  writeFileSync(join(folder(partition), 'Network', 'Cookies'), 'x')
}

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
    expect(door.keyDoorOpen(ONE)).toBe(false)
    expect(() => door.keptSession(ONE)).toThrow(CLOSED)
    expect(() => door.keptPartition(ONE)).toThrow(CLOSED)
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it('asks once for callers at the same time, and a yes holds for the run', async () => {
    const door = await run()
    expect(await Promise.all([door.openKeyStore(ONE), door.openKeyStore()])).toEqual(['open', 'open'])
    expect(await door.openKeyStore(TWO)).toBe('open')
    expect(state.asked).toBe(1)
    expect(door.keyDoorOpen(ONE)).toBe(true)
    expect(door.keptSession(ONE)).toEqual({ of: ONE })
    expect(door.keptPartition(ONE)).toEqual({ partition: ONE })
    expect(state.opened).toEqual([ONE])
    expect(state.lines).toEqual([])
  })

  it('a refusal holds for the run; a question still standing is asked again, and a yes given late opens', async () => {
    onDisk(ONE)
    // Refused: this run gets no other answer.
    let door = await run()
    state.answer = refuse
    expect(await door.openKeyStore(ONE)).toBe('refused')
    state.answer = says('v10')
    expect(await door.openKeyStore(ONE)).toBe('refused')
    expect(state.asked).toBe(1)
    expect(() => door.keptSession(ONE)).toThrow(CLOSED)
    await settle()
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toContain('stores left closed: 1')
    expect(state.lines[0]).not.toMatch(/claude-web|profile-abc|aicc-door|Encryption is not/)

    // Nothing came in time: the question stands, and the next press asks it again.
    door = await run()
    state.asked = 0
    vi.useFakeTimers()
    let yes!: (cipher: Buffer) => void
    const question = new Promise<Buffer>((done) => { yes = done })
    state.answer = () => question
    let first: string | undefined
    void door.openKeyStore(ONE).then((s) => { first = s })
    await vi.advanceTimersByTimeAsync(door.KEY_MS - 1)
    expect(first).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(first).toBe('waiting')
    expect(door.keyDoorOpen(ONE)).toBe(false)
    vi.useRealTimers()
    yes(Buffer.from('v10cipher'))
    expect(await door.openKeyStore(ONE)).toBe('open')
    expect(state.asked).toBe(2)
    expect(door.keyDoorOpen(ONE)).toBe(true)
  })

  it('is open without asking in the development app, whose program does not encrypt', async () => {
    state.packaged = false
    const door = await run()
    expect(door.keyDoorOpen(ONE)).toBe(true)
    expect(await door.openKeyStore(ONE)).toBe('open')
    door.keptSession(ONE)
    expect(state.asked).toBe(0)
  })
})

describe('Linux: the kind of key store, kept for each store', () => {
  /** A new run whose key is `tag` under `backend`, and how `partition` stands in it. */
  const at = async (tag: string, backend: string, partition = ONE) => {
    state.answer = says(tag)
    state.backend = backend
    const door = await run('linux')
    return { door, stands: await door.openKeyStore(partition) }
  }
  const record = () => join(state.data, 'browser-store-key')
  const kept = (): Record<string, string> => (existsSync(record()) ? JSON.parse(readFileSync(record(), 'utf8')).kinds : {})

  it("opens with no key store, under the engine's own key, and records no kind", async () => {
    onDisk(ONE)
    expect((await at('v10', 'basic_text')).stands).toBe('open')
    expect(kept()).toEqual({})
  })

  it('takes gnome_libsecret and basic_text for the one Secret Service', async () => {
    onDisk(ONE)
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'secret_service' })
    expect((await at('v11', 'basic_text')).stands).toBe('open')
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
  })

  it('keeps a store of another KWallet closed, and opens a store with no record under the new one', async () => {
    onDisk(ONE)
    expect((await at('v11', 'kwallet5')).stands).toBe('open')
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet5' })
    state.lines = []
    state.opened = []
    const { door, stands } = await at('v11', 'kwallet6')
    expect(stands).toBe('other-kind')
    expect(door.keyDoorOpen(ONE)).toBe(false)
    expect(() => door.keptSession(ONE)).toThrow(OTHER)
    expect(() => door.keptPartition(ONE)).toThrow(OTHER)
    expect(state.opened).toEqual([])
    expect(await door.openKeyStore(TWO)).toBe('open')
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet5', 'claude-web-profile-xyz': 'kwallet6' })
    await settle()
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toContain('stores left closed: 1')
    expect(state.lines[0]).not.toMatch(/claude-web|profile-|aicc-door/)
  })

  it('Start again on one store opens it, and leaves the others as they are', async () => {
    onDisk(ONE)
    onDisk(TWO)
    const first = await at('v11', 'kwallet5')
    expect(await first.door.openKeyStore(TWO)).toBe('open')
    const { door } = await at('v11', 'kwallet6')
    expect(await door.openKeyStore(TWO)).toBe('other-kind')
    await door.removeKeptStore(ONE)
    expect(existsSync(folder(ONE))).toBe(false)
    expect(await door.openKeyStore(ONE)).toBe('open')
    expect(await door.openKeyStore(TWO)).toBe('other-kind')
    expect(existsSync(folder(TWO))).toBe(true)
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet6', 'claude-web-profile-xyz': 'kwallet5' })
  })

  it('removes a store even where the record cannot be written', async () => {
    onDisk(ONE)
    const { door, stands } = await at('v11', 'kwallet5')
    expect(stands).toBe('open')
    rmSync(record())
    mkdirSync(record())
    await expect(door.removeKeptStore(ONE)).resolves.toBeUndefined()
    expect(existsSync(folder(ONE))).toBe(false)
  })

  it('takes the kind in use for a store whose folder is gone', async () => {
    onDisk(ONE)
    expect((await at('v11', 'kwallet5')).stands).toBe('open')
    rmSync(folder(ONE), { recursive: true, force: true })
    expect((await at('v11', 'kwallet6')).stands).toBe('open')
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet6' })
  })

  it('records a store made after the door opened, as it is made', async () => {
    state.answer = says('v11')
    state.backend = 'kwallet'
    const door = await run('linux')
    expect(await door.openKeyStore()).toBe('open')
    door.keptSession(ONE)
    await settle()
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet' })
  })

  it('opens a store used with no key store once one appears, and keeps it closed, sign-in and all, in a run that gets no key', async () => {
    onDisk(ONE)
    expect((await at('v10', 'basic_text')).stands).toBe('open')
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    state.lines = []
    state.opened = []
    const { door, stands } = await at('v10', 'basic_text')
    expect(stands).toBe('refused')
    expect(door.keyDoorOpen(ONE)).toBe(false)
    expect(() => door.keptSession(ONE)).toThrow(CLOSED)
    expect(() => door.keptPartition(ONE)).toThrow(CLOSED)
    expect(state.opened).toEqual([])
    expect(existsSync(folder(ONE))).toBe(true)
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'secret_service' })
    // A store with no record was never under a key store: it opens as before.
    expect(await door.openKeyStore(TWO)).toBe('open')
    await settle()
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toContain("no key from this computer's key store")
    expect(state.lines[0]).toContain('stores left closed: 1')
    expect(state.lines[0]).not.toContain('another key store')
    expect(state.lines[0]).not.toMatch(/claude-web|profile-|aicc-door/)
  })

  it('opens that store again in the next run that has the key, as it was', async () => {
    onDisk(ONE)
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    expect((await at('v10', 'basic_text')).stands).toBe('refused')
    const { door, stands } = await at('v11', 'gnome_libsecret')
    expect(stands).toBe('open')
    expect(door.keptSession(ONE)).toEqual({ of: ONE })
    expect(readFileSync(join(folder(ONE), 'Network', 'Cookies'), 'utf8')).toBe('x')
  })

  it('offers Start again to a run that has a key of another kind, and says so in the log', async () => {
    onDisk(ONE)
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    state.lines = []
    const { door, stands } = await at('v11', 'kwallet6')
    expect(stands).toBe('other-kind')
    expect(() => door.keptPartition(ONE)).toThrow(OTHER)
    await settle()
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toContain('saved with another key store of this computer')
    expect(state.lines[0]).not.toContain('no key from')
  })

  it('frees a store whose key store is gone for good: after a removal it opens with no key store', async () => {
    onDisk(ONE)
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    const { door } = await at('v10', 'basic_text')
    await door.removeKeptStore(ONE)
    expect(await door.openKeyStore(ONE)).toBe('open')
    expect(kept()).toEqual({})
  })

  it('says when a store is kept back by its own record alone, in a run that has a key', async () => {
    onDisk(ONE)
    expect((await at('v11', 'gnome_libsecret')).door.keptBackByItsRecord(ONE)).toBe(false)
    expect((await at('v11', 'kwallet6')).door.keptBackByItsRecord(ONE)).toBe(false)
    expect((await at('v11', 'gnome_libsecret')).stands).toBe('open')
    const { door, stands } = await at('v10', 'basic_text')
    expect(stands).toBe('refused')
    expect(door.keptBackByItsRecord(ONE)).toBe(true)
  })

  it('stays closed when the record cannot be read', async () => {
    mkdirSync(record())
    const { door, stands } = await at('v11', 'gnome_libsecret')
    expect(stands).toBe('waiting')
    expect(door.keyDoorOpen(ONE)).toBe(false)
  })

  it('reads an older single record as none', async () => {
    onDisk(ONE)
    writeFileSync(record(), 'gnome_libsecret')
    expect((await at('v11', 'kwallet6')).stands).toBe('open')
    expect(kept()).toEqual({ 'claude-web-profile-abc': 'kwallet6' })
  })

  it('records nothing and compares nothing elsewhere', async () => {
    const before = JSON.stringify({ version: 1, kinds: { 'claude-web-profile-abc': 'kwallet5' } })
    writeFileSync(record(), before)
    onDisk(ONE)
    expect(await (await run('darwin')).openKeyStore(ONE)).toBe('open')
    expect(readFileSync(record(), 'utf8')).toBe(before)
  })
})

describe('a clear in a run whose door has not opened', () => {
  it("removes the store's folder without opening it", async () => {
    const door = await run()
    const webview = 'persist:webview-Tab1'
    onDisk(webview)
    await door.removeKeptStore(webview)
    expect(existsSync(folder(webview))).toBe(false)
    await expect(door.removeKeptStore('persist:webview-gone')).resolves.toBeUndefined()
    expect(state.opened).toEqual([])
    expect(state.asked).toBe(0)
  })

  it('opens nothing on a store until its removal has ended', async () => {
    onDisk(ONE)
    const door = await run()
    expect(await door.openKeyStore()).toBe('open')
    const removal = door.removeKeptStore(ONE)
    expect(door.keyDoorOpen(ONE)).toBe(false)
    expect(() => door.keptSession(ONE)).toThrow()
    expect(state.opened).toEqual([])
    const asked = door.openKeyStore(ONE)
    await removal
    expect(await asked).toBe('open')
    expect(door.keyDoorOpen(ONE)).toBe(true)
  })

  it('refuses a name that is not a kept store', async () => {
    const door = await run()
    for (const bad of ['persist:../x', 'persist:a/b', 'persist:', 'claude-web-x']) {
      await expect(door.removeKeptStore(bad), bad).rejects.toThrow()
    }
  })
})
