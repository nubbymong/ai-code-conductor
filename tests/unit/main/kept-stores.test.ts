/**
 * Three small stores answer from memory (FRZ40 pull request 2, 2.1.3-beta.40), by the rules of
 * config-kept.ts (a) to (f): the account web sessions (account-web-sessions.json, through
 * channel-storage.ts), the remote machines (remote-machines.json, remote-helper/machines.ts
 * fileStore) and the saved configs (configs.json, a second key of KEPT_CONFIG_KEYS).
 *
 * Why: about 223 reads an hour of account-web-sessions.json (asked by the window per account),
 * 66 of remote-machines.json on C: and 51 of configs.json were file calls on the main thread,
 * and a drive that does not answer holds the window for the length of the stall. Each read here
 * after the first is answered from the text the last good read or the app's own write left.
 *
 * WHO ELSE MAY WRITE THE FILE (each block says it, as the plan asks):
 *  - account-web-sessions.json: only session-store.ts, through writeJsonFile. A second running
 *    copy of the app on the same resources folder may write it, so the outside-change check stays
 *    (an asynchronous stat, then a read on the file thread). A WRITE never trusts the memory: the
 *    version rule (a store a NEWER build wrote is left as it is) reads what is on the disk.
 *  - remote-machines.json: only fileStore, in this install's own data folder. A copy of the app
 *    run beside this one with the same data folder may write it: the check stays.
 *  - configs.json: only config-manager.ts writeConfig (the renderer saves it through
 *    config:save, the migrations through writeConfig). The two other mentions of the name in
 *    src/main are checked below (a list of names to mask in a log, and the table of names).
 *
 * `fs` is wrapped as in config-checked-kept.test.ts: every synchronous call is counted, and while
 * `h.stalled` is set each one throws.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'

const h = vi.hoisted(() => ({
  stalled: false,
  watch: false,
  calls: [] as string[],
  pending: 0,
  failWrite: false,
}))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (!name.endsWith('Sync') || typeof fn !== 'function') continue
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push(name)
      if (h.stalled) throw Object.assign(new Error(`the drive did not answer (${name})`), { code: 'EIO' })
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  // fileStore's own write runs on fs.promises: a failure is made there.
  const promises = {
    ...real.promises,
    rename: (...a: Parameters<typeof real.promises.rename>) => {
      if (h.failWrite) return Promise.reject(Object.assign(new Error('the save did not land'), { code: 'EIO' }))
      return real.promises.rename(...a)
    },
  }
  return { ...wrapped, promises, default: { ...wrapped, promises } }
})

function track<T>(p: Promise<T>): Promise<T> {
  h.pending++
  return p.finally(() => { h.pending-- })
}

vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs/promises')>()
  const stat = (...a: Parameters<typeof real.stat>) => track(real.stat(...a))
  return { ...real, default: { ...real, stat }, stat }
})

// The CONFIG check's read runs on a worker thread in the app (config-read-offthread.ts), which the
// test isolation guard refuses: here it is a plain asynchronous read of the same file. (The other two
// stores read on the file thread, whose default in a unit test is the in-process reader.)
vi.mock('../../../src/main/config-read-offthread', async () => {
  const real = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  return { readTextOffThread: (file: string) => track(real.readFile(file, 'utf-8')) }
})

// The atomic write the channel store and the config writer call: stage, then rename (the real one
// sleeps on a lost race, which a unit test has no use for). A write that fails throws.
vi.mock('../../../src/main/atomic-write', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  const write = (file: string, data: string | Uint8Array) => {
    if (h.failWrite) throw Object.assign(new Error('the save did not land'), { code: 'EIO' })
    const staged = `${file}.stub.tmp`
    fs.writeFileSync(staged, data, { flag: 'w' })
    fs.renameSync(staged, file)
  }
  return { atomicWriteFileSync: write }
})

vi.mock('../../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      if (h.failWrite) throw Object.assign(new Error('the save did not land'), { code: 'EIO' })
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data, { flag: 'w' })
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
    getProfileConfigDir: () => '',
  }
})

import { getResourcesDirectory } from '../../../src/main/ipc/setup-handlers'
import { KEPT_CHECK_EVERY_MS } from '../../../src/main/config-kept'
import { readConfig, writeConfig } from '../../../src/main/config-manager'
import {
  claudeWebStoreIsNewer, getAuthMethod, getWebSession, loadWebSessions, NEWER_WEB_STORE_REASON,
  removeWebSession, saveWebSession, setAuthMethod, viewFor,
} from '../../../src/main/account-web/session-store'
import { fileStore } from '../../../src/main/remote-helper/machines'
import { keptFileIo } from '../../../src/main/kept-file-io'

const realFs = await vi.importActual<typeof import('fs')>('fs')
const T0 = 5_000_000_000_000

let roots: string[] = []
let fileTime = 1_900_000_000

function makeRoot(): string {
  const root = realFs.mkdtempSync(join(tmpdir(), 'kept-stores-'))
  roots.push(root)
  realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
  realFs.mkdirSync(join(root, 'conductor-channels'), { recursive: true })
  return root
}
function use(root: string): void {
  vi.mocked(getResourcesDirectory).mockReturnValue(root)
}
function editOutside(file: string, text: string): void {
  realFs.writeFileSync(file, text)
  fileTime += 60
  realFs.utimesSync(file, fileTime, fileTime)
}
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setImmediate(r))
    while (h.pending > 0) await new Promise((r) => setTimeout(r, 2))
  }
}
/** One check's time passes: the next read starts the asynchronous check. */
function oneCheckLater(): void {
  vi.setSystemTime(Date.now() + KEPT_CHECK_EVERY_MS)
}

beforeEach(() => {
  h.stalled = false
  h.watch = false
  h.calls = []
  h.failWrite = false
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
})

afterEach(() => {
  vi.useRealTimers()
  for (const r of roots) { try { realFs.rmSync(r, { recursive: true, force: true }) } catch { /* the temp root is swept */ } }
  roots = []
})

// ---- account-web-sessions.json ------------------------------------------------------------------

describe('account-web-sessions.json answers from memory', () => {
  const rec = (profileId: string, expiresAt: number | null = null) => ({ profileId, accountEmail: null, acquiredAt: 1, expiresAt, origin: 'system-browser' as const })
  const v4 = (sessions: unknown[] = [], extra: Record<string, unknown> = {}) => JSON.stringify({ schemaVersion: 4, sessions, authMethods: {}, authBrowsers: {}, webSignInModes: {}, ...extra }, null, 2)
  const fileOf = (root: string) => join(root, 'conductor-channels', 'account-web-sessions.json')
  function start(text: string): { root: string; file: string } {
    const root = makeRoot()
    use(root)
    const file = fileOf(root)
    realFs.writeFileSync(file, text)
    return { root, file }
  }

  it('50 reads after the first make no file call (today 50 reads of the file)', () => {
    start(v4([rec('profile-a')]))
    expect(getWebSession('profile-a')?.profileId).toBe('profile-a')
    h.watch = true
    for (let i = 0; i < 50; i++) {
      expect(getWebSession('profile-a')?.profileId).toBe('profile-a')
      expect(getAuthMethod('profile-a')).toBeTruthy()
      expect(viewFor('profile-a').status).toBe('active')
    }
    expect(h.calls).toEqual([])
  })

  it('and a drive that does not answer holds none of them', () => {
    start(v4([rec('profile-a')]))
    loadWebSessions()
    h.stalled = true
    h.watch = true
    for (let i = 0; i < 500; i++) expect(loadWebSessions()).toHaveLength(1)
    expect(h.calls).toEqual([])
  })

  it('the app\'s own write is seen at once, with no file call to read it', () => {
    start(v4([]))
    expect(loadWebSessions()).toEqual([])
    expect(saveWebSession(rec('profile-b', 99))).toBe(true)
    h.watch = true
    expect(getWebSession('profile-b')?.expiresAt).toBe(99)
    expect(h.calls).toEqual([])
  })

  it('a write that failed is not seen: what was kept is what the disk holds', () => {
    start(v4([rec('profile-a')]))
    expect(loadWebSessions()).toHaveLength(1)
    h.failWrite = true
    expect(saveWebSession(rec('profile-b'))).toBe(false)
    h.failWrite = false
    expect(loadWebSessions().map((s) => s.profileId)).toEqual(['profile-a'])
  })

  it('a hand edit is seen after one check, read off the main thread', async () => {
    const { file } = start(v4([rec('profile-a')]))
    expect(loadWebSessions()).toHaveLength(1)
    await settle()
    editOutside(file, v4([rec('profile-a'), rec('profile-c')], { pad: 'xxxxxxxx' }))
    oneCheckLater()
    h.watch = true
    expect(loadWebSessions()).toHaveLength(1) // starts the check, answers at once
    await settle()
    expect(loadWebSessions().map((s) => s.profileId)).toEqual(['profile-a', 'profile-c'])
    expect(h.calls).toEqual([])
  })

  it('a file that is gone is dropped: the next read answers as the file does (no records)', async () => {
    const { file } = start(v4([rec('profile-a')]))
    expect(loadWebSessions()).toHaveLength(1)
    await settle()
    realFs.rmSync(file)
    oneCheckLater()
    loadWebSessions()
    await settle()
    expect(loadWebSessions()).toEqual([])
  })

  it('a caller that changes what it got changes nothing else (a fresh parse each time)', () => {
    start(v4([rec('profile-a')]))
    const first = loadWebSessions()
    first.push(rec('profile-zz'))
    first[0].profileId = 'changed'
    expect(loadWebSessions().map((s) => s.profileId)).toEqual(['profile-a'])
  })

  it('an unparseable file is quarantined as before, never kept, and read again', () => {
    const { root, file } = start('{ this is not json')
    expect(loadWebSessions()).toEqual([])
    expect(realFs.readdirSync(join(root, 'conductor-channels')).some((n) => n.startsWith('account-web-sessions.json.corrupt-'))).toBe(true)
    realFs.writeFileSync(file, v4([rec('profile-a')]))
    expect(loadWebSessions()).toHaveLength(1)
  })

  it('a file a NEWER build wrote still refuses every write: the version rule reads the disk, not the memory', () => {
    const { file } = start(v4([rec('profile-a')]))
    expect(loadWebSessions()).toHaveLength(1) // kept: a version 4 file
    // A newer build replaces the file within the check interval: the memory still says version 4.
    const newer = JSON.stringify({ schemaVersion: 99, sessions: [rec('profile-n')], future: true })
    editOutside(file, newer)
    expect(() => setAuthMethod('profile-a', 'sso')).toThrow(NEWER_WEB_STORE_REASON)
    expect(saveWebSession(rec('profile-b'))).toBe(false)
    expect(removeWebSession('profile-a')).toBe(true) // a removal counts as done, and writes nothing
    expect(claudeWebStoreIsNewer()).toBe(true)
    expect(realFs.readFileSync(file, 'utf-8')).toBe(newer)
  })
})

// ---- remote-machines.json -----------------------------------------------------------------------

describe('remote-machines.json answers from memory (fileStore)', () => {
  const doc = (n: number) => ({ v: 1 as const, installId: 'a'.repeat(32), machines: [], n })
  function open(text?: string) {
    const root = makeRoot()
    const file = join(root, 'remote-machines.json')
    if (text !== undefined) realFs.writeFileSync(file, text)
    return { file, store: fileStore(file, keptFileIo('remote-machines')) }
  }

  it('50 reads after the first make no file call (today 50 reads)', () => {
    const { store } = open(JSON.stringify(doc(1)))
    expect(store.read()).toMatchObject({ n: 1 })
    h.watch = true
    for (let i = 0; i < 50; i++) expect(store.read()).toMatchObject({ n: 1 })
    expect(h.calls).toEqual([])
  })

  it('a drive that does not answer holds none of them', () => {
    const { store } = open(JSON.stringify(doc(1)))
    store.read()
    h.stalled = true
    h.watch = true
    for (let i = 0; i < 500; i++) expect(store.read()).toMatchObject({ n: 1 })
    expect(h.calls).toEqual([])
  })

  it('the app\'s own write is seen at once, and after it landed too, with no file call', async () => {
    const { store, file } = open(JSON.stringify(doc(1)))
    store.read()
    const done = store.write(doc(2) as never)
    expect(store.read()).toMatchObject({ n: 2 }) // while it is on its way: as written
    await done
    h.watch = true
    expect(store.read()).toMatchObject({ n: 2 })
    expect(h.calls).toEqual([])
    expect(JSON.parse(realFs.readFileSync(file, 'utf-8'))).toMatchObject({ n: 2 })
  })

  it('a write that failed is not seen: a read answers the file again', async () => {
    const { store } = open(JSON.stringify(doc(1)))
    store.read()
    h.failWrite = true
    await expect(Promise.resolve(store.write(doc(2) as never))).rejects.toThrow('did not land')
    h.failWrite = false
    expect(store.read()).toMatchObject({ n: 1 })
  })

  it('a hand edit is seen after one check', async () => {
    const { store, file } = open(JSON.stringify(doc(1)))
    store.read()
    await settle()
    editOutside(file, JSON.stringify({ ...doc(5), pad: 'xxxxxxxxxx' }))
    oneCheckLater()
    h.watch = true
    expect(store.read()).toMatchObject({ n: 1 })
    await settle()
    expect(store.read()).toMatchObject({ n: 5 })
    expect(h.calls).toEqual([])
  })

  it('a file that is gone is dropped: the next read says none yet (null), as the file does', async () => {
    const { store, file } = open(JSON.stringify(doc(1)))
    store.read()
    await settle()
    realFs.rmSync(file)
    oneCheckLater()
    store.read()
    await settle()
    expect(store.read()).toBeNull()
  })

  it('a fresh parse each time', () => {
    const { store } = open(JSON.stringify({ ...doc(1), machines: [{ a: 1 }] }))
    const first = store.read() as { machines: Array<{ a: number }> }
    first.machines[0].a = 9
    first.machines.push({ a: 2 })
    expect((store.read() as { machines: unknown[] }).machines).toEqual([{ a: 1 }])
  })

  it('records that do not parse still throw, are never kept, and are read again at the next call', () => {
    const { store, file } = open('{ not json')
    expect(() => store.read()).toThrow()
    realFs.writeFileSync(file, JSON.stringify(doc(3)))
    expect(store.read()).toMatchObject({ n: 3 })
  })

  it('no file reads as null, as before, and is never kept', () => {
    const { store, file } = open()
    expect(store.read()).toBeNull()
    realFs.writeFileSync(file, JSON.stringify(doc(4)))
    expect(store.read()).toMatchObject({ n: 4 })
  })

  it('a store made without a reader of its own reads the file every time (the control)', () => {
    const root = makeRoot()
    const file = join(root, 'remote-machines.json')
    realFs.writeFileSync(file, JSON.stringify(doc(1)))
    const store = fileStore(file)
    store.read()
    h.watch = true
    for (let i = 0; i < 5; i++) store.read()
    expect(h.calls.filter((c) => c === 'readFileSync')).toHaveLength(5)
  })
})

// ---- configs.json -------------------------------------------------------------------------------

describe('configs.json answers from memory (a second key of KEPT_CONFIG_KEYS)', () => {
  const list = (n: number) => [{ id: 'c1', label: `config ${n}` }]
  const fileOf = (root: string) => join(root, 'CONFIG', 'configs.json')
  function start(value?: unknown): { root: string; file: string } {
    const root = makeRoot()
    use(root)
    const file = fileOf(root)
    if (value !== undefined) realFs.writeFileSync(file, JSON.stringify(value))
    return { root, file }
  }

  it('50 reads after the first make no file call (today 50 reads)', () => {
    start(list(1))
    expect(readConfig('configs')).toEqual(list(1))
    h.watch = true
    for (let i = 0; i < 50; i++) expect(readConfig('configs')).toEqual(list(1))
    expect(h.calls).toEqual([])
  })

  it('the app\'s own write is seen at once, and a write that failed is not', () => {
    start(list(1))
    readConfig('configs')
    expect(writeConfig('configs', list(2))).toBe(true)
    h.watch = true
    expect(readConfig('configs')).toEqual(list(2))
    expect(h.calls).toEqual([])
    h.failWrite = true
    expect(writeConfig('configs', list(3))).toBe(false)
    expect(readConfig('configs')).toEqual(list(2))
  })

  it('a hand edit is seen after one check; a file that is gone is dropped', async () => {
    const { file } = start(list(1))
    readConfig('configs')
    await settle()
    editOutside(file, JSON.stringify([...list(7), { id: 'c2', label: 'more' }]))
    oneCheckLater()
    readConfig('configs')
    await settle()
    expect(readConfig('configs')).toEqual([...list(7), { id: 'c2', label: 'more' }])
    realFs.rmSync(file)
    oneCheckLater()
    readConfig('configs')
    await settle()
    expect(readConfig('configs')).toBeNull()
  })

  it('a fresh parse each time, and `fresh` reads the file', () => {
    const { file } = start(list(1))
    const first = readConfig<Array<{ label: string }>>('configs')!
    first[0].label = 'changed'
    first.push({ label: 'x' })
    expect(readConfig('configs')).toEqual(list(1))
    editOutside(file, JSON.stringify(list(9)))
    expect(readConfig('configs')).toEqual(list(1)) // inside the check interval: the kept text
    expect(readConfig('configs', { fresh: true })).toEqual(list(9)) // the guard's read sees the file
  })

  it('the save guard reads the file itself (config:save compares the new list with what is on the disk)', () => {
    const src = realFs.readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'ipc', 'config-handlers.ts'), 'utf-8')
    expect(src).toMatch(/sshCredentialKeysToInvalidate\(readConfig\('configs', \{ fresh: true \}\), data\)/)
  })

  it('the only writer of configs.json is config-manager.ts writeConfig: no other main-process file writes the name', () => {
    const SRC = join(__dirname, '..', '..', '..', 'src', 'main')
    const hits: string[] = []
    const walk = (dir: string): void => {
      for (const e of realFs.readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) { walk(p); continue }
        if (!/\.(ts|cjs|mjs)$/.test(e.name)) continue
        const text = realFs.readFileSync(p, 'utf-8')
        // The quoted name, as a string in code (a comment's mention is prose).
        const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
        if (/['"`]configs\.json['"`]/.test(code)) hits.push(p.slice(SRC.length + 1).replace(/\\/g, '/'))
      }
    }
    walk(SRC)
    // config-manager.ts holds the table of names; freeze-week.ts lists names to mask in a record.
    expect(hits.sort()).toEqual(['config-manager.ts', 'freeze-week.ts'])
  })
})
