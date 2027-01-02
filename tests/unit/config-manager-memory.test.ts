/**
 * Settings from memory (FRZ39): readConfig('settings') answers from the text kept
 * after its last good read or write (src/main/config-kept.ts), so a drive that
 * does not answer cannot hold the main thread in it.
 *
 * The REAL config-manager runs over a real temp folder. `fs` is wrapped: every
 * synchronous call is counted, and while `h.stalled` is set each one THROWS, as
 * the drive that did not answer on 17 Dec 2026 would have held it (here, at once).
 * The asynchronous side (`fs/promises` stat, and the worker-thread read of
 * config-read-offthread.ts, stood in for by a plain asynchronous read because the
 * test isolation guard refuses a worker thread) is counted and can be made to fail. The rules are (a) to (g) of the brief, each its
 * own case; the pure timing rules of the check are in config-kept.test.ts.
 *
 * The one reset between tests is tests/unit/setup.ts (resetKeptConfig, before each).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'

const h = vi.hoisted(() => ({
  /** While true, every synchronous fs call throws (the drive does not answer). */
  stalled: false,
  /** Every synchronous fs call made while `watch` is true, by name. */
  watch: false,
  calls: [] as string[],
  /** The asynchronous calls, counted; `asyncFail` makes both reject. */
  asyncStats: 0,
  asyncReads: 0,
  asyncFail: false,
  /** Every stat answers ENOENT, the root's too: a mapped drive that has not reconnected. */
  volumeDown: false,
  pending: 0,
  /** The write stand-in throws while true (a save that did not land). */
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
  return { ...wrapped, default: wrapped }
})

// Function declarations, so the mock factories below can use them whenever they run.
function track<T>(p: Promise<T>): Promise<T> {
  h.pending++
  return p.finally(() => { h.pending-- })
}
function didNotAnswer(): Error {
  return Object.assign(new Error('the drive did not answer'), { code: 'EIO' })
}

vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs/promises')>()
  const stat = (...a: Parameters<typeof real.stat>) => {
    h.asyncStats++
    if (h.volumeDown) return track(Promise.reject(Object.assign(new Error('no such file or directory'), { code: 'ENOENT' })))
    return track(h.asyncFail ? Promise.reject(didNotAnswer()) : real.stat(...a))
  }
  return { ...real, default: { ...real, stat }, stat }
})

// The check's read runs on a worker thread in the app (config-read-offthread.ts), which the
// test isolation guard refuses: here it is a plain asynchronous read of the same file.
vi.mock('../../src/main/config-read-offthread', async () => {
  const real = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  return {
    readTextOffThread: (file: string) => {
      h.asyncReads++
      return track(h.asyncFail ? Promise.reject(didNotAnswer()) : real.readFile(file, 'utf-8'))
    },
  }
})

// account-profiles' write helpers stand in with what they do for these paths: stage,
// then rename. (The real ones harden the folder's ACL, which a unit test must not.)
vi.mock('../../src/main/account-profiles', async () => {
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
  }
})

import { getResourcesDirectory } from '../../src/main/ipc/setup-handlers'
import { logError, logWarn } from '../../src/main/debug-logger'
import { KEPT_CHECK_EVERY_MS } from '../../src/main/config-kept'
import { readConfig, readConfigChecked, writeConfig } from '../../src/main/config-manager'

const realFs = await vi.importActual<typeof import('fs')>('fs')
const T0 = 5_000_000_000_000

let roots: string[] = []
let fileTime = 1_900_000_000 // seconds; each outside edit moves it on

/** A resources folder with a CONFIG folder, and (when given) a settings.json. */
function makeRoot(settings?: unknown): string {
  const root = realFs.mkdtempSync(join(tmpdir(), 'kept-'))
  roots.push(root)
  realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
  if (settings !== undefined) editOutside(root, settings)
  return root
}

/** A change made outside the app: a hand edit, another instance, a restore. */
function editOutside(root: string, value: unknown, rawText?: string): void {
  const file = join(root, 'CONFIG', 'settings.json')
  realFs.writeFileSync(file, rawText ?? JSON.stringify(value, null, 2))
  fileTime += 60
  realFs.utimesSync(file, fileTime, fileTime)
}

function use(root: string): void {
  vi.mocked(getResourcesDirectory).mockReturnValue(root)
}

/** Wait until the check a read started (asynchronous stat, then read) has finished. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setImmediate(r))
    while (h.pending > 0) await new Promise((r) => setTimeout(r, 2))
  }
}

/** Move the clock on past the check interval. */
function later(times = 1): void {
  vi.setSystemTime(Date.now() + times * KEPT_CHECK_EVERY_MS)
}

beforeEach(() => {
  h.stalled = false
  h.watch = false
  h.calls = []
  h.asyncStats = 0
  h.asyncReads = 0
  h.asyncFail = false
  h.failWrite = false
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  vi.mocked(logError).mockClear()
  vi.mocked(logWarn).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  for (const r of roots) { try { realFs.rmSync(r, { recursive: true, force: true }) } catch { /* the worker's temp root is swept */ } }
  roots = []
})

describe('(a) the first read in a run reads the file', () => {
  it('reads it once, with the calls readConfig always made, and answers with it', () => {
    use(makeRoot({ theme: 'dark', watchdog: { enabled: true } }))
    h.watch = true
    expect(readConfig('settings')).toEqual({ theme: 'dark', watchdog: { enabled: true } })
    expect(h.calls).toEqual(['existsSync', 'readFileSync'])
  })

  it('and every later read makes no file call at all', () => {
    use(makeRoot({ theme: 'dark' }))
    readConfig('settings')
    h.watch = true
    for (let i = 0; i < 50; i++) expect(readConfig('settings')).toEqual({ theme: 'dark' })
    expect(h.calls).toEqual([])
  })
})

describe('a drive that does not answer (17 Dec 2026)', () => {
  it('a thousand reads after the first make no synchronous file call, and none holds', () => {
    use(makeRoot({ theme: 'dark', watchdog: { enabled: true, silenceWindowMs: 7000 } }))
    readConfig('settings') // the first read: the drive is there
    h.stalled = true
    h.watch = true
    for (let i = 0; i < 1000; i++) {
      expect(readConfig<{ theme: string }>('settings')?.theme).toBe('dark')
    }
    expect(h.calls).toEqual([])
  })

  it('the stall stand-in bites: a key that is not kept makes its call and fails, as before', () => {
    use(makeRoot({ theme: 'dark' }))
    realFs.writeFileSync(join(roots[0], 'CONFIG', 'configs.json'), '[]')
    h.stalled = true
    h.watch = true
    expect(readConfig('configs')).toBeNull() // existsSync threw: caught, logged, null
    expect(h.calls).toContain('existsSync')
    expect(vi.mocked(logError)).toHaveBeenCalled()
  })

  it('the drive comes back and an outside edit made meanwhile is read, off the main thread', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    await settle() // the first read's stat of the file's time and size
    h.stalled = true
    later()
    h.watch = true
    expect(readConfig('settings')).toEqual({ n: 1 }) // starts the check; answers at once
    await settle()
    h.stalled = false
    editOutside(root, { n: 2, pad: 'xxxxxxxxxxxxxxxx' })
    later()
    expect(readConfig('settings')).toEqual({ n: 1 })
    await settle()
    expect(readConfig('settings')).toEqual({ n: 2, pad: 'xxxxxxxxxxxxxxxx' })
    expect(h.calls).toEqual([]) // not one synchronous call, through all of it
  })
})

describe('(b) the app\'s own write replaces it, in the same step, once it succeeded', () => {
  it('the next read answers with what was written, with no file call', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfig('settings')).toEqual({ n: 1 })
    expect(writeConfig('settings', { n: 2, list: [1, 2] })).toBe(true)
    h.watch = true
    expect(readConfig('settings')).toEqual({ n: 2, list: [1, 2] })
    expect(h.calls).toEqual([])
    expect(JSON.parse(realFs.readFileSync(join(root, 'CONFIG', 'settings.json'), 'utf-8'))).toEqual({ n: 2, list: [1, 2] })
  })

  it('what a read answers is what the file now holds, not the caller\'s object (a value that JSON drops is dropped)', () => {
    use(makeRoot({ n: 1 }))
    readConfig('settings')
    writeConfig('settings', { n: 2, gone: undefined, when: new Date(0) })
    expect(readConfig('settings')).toEqual({ n: 2, when: '1970-01-01T00:00:00.000Z' })
  })

  it('a write that did not land leaves what was kept as it was', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfig('settings')).toEqual({ n: 1 })
    h.failWrite = true
    expect(writeConfig('settings', { n: 2 })).toBe(false)
    expect(readConfig('settings')).toEqual({ n: 1 })
    expect(JSON.parse(realFs.readFileSync(join(root, 'CONFIG', 'settings.json'), 'utf-8'))).toEqual({ n: 1 })
  })

  it('a write before any read is kept too, and read back with no file call', () => {
    use(makeRoot())
    expect(writeConfig('settings', { first: true })).toBe(true)
    h.watch = true
    expect(readConfig('settings')).toEqual({ first: true })
    expect(h.calls).toEqual([])
  })

  it('a key that is not kept is still read from the file every time', () => {
    const root = makeRoot()
    use(root)
    writeConfig('commands', [{ id: 1 }])
    h.watch = true
    readConfig('commands')
    readConfig('commands')
    expect(h.calls.filter((c) => c === 'readFileSync').length).toBe(2)
  })

  it('a save that follows a read an outside edit made stale wins, as the later change', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    editOutside(root, { n: 'outside' })
    writeConfig('settings', { n: 'app' })
    await settle() // the write's stat of the file's time and size
    later()
    readConfig('settings') // a check starts; the file (the app's own write) matches what is kept
    await settle()
    expect(readConfig('settings')).toEqual({ n: 'app' })
    expect(h.asyncReads).toBe(0) // the app's own write is not read back
  })

  it('and the first check after it is a stat: the file\'s time and size were named at the write, so nothing is read again', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(writeConfig('settings', { n: 2 })).toBe(true)
    await settle()
    const statsAfterWrite = h.asyncStats
    expect(statsAfterWrite).toBe(1)
    later()
    readConfig('settings')
    await settle()
    expect(h.asyncStats).toBe(statsAfterWrite + 1) // the check's stat
    expect(h.asyncReads).toBe(0)
    // A change made outside after that is read, once.
    editOutside(root, { n: 3, longer: 'than before' })
    later()
    readConfig('settings')
    await settle()
    expect(h.asyncReads).toBe(1)
    expect(readConfig('settings')).toEqual({ n: 3, longer: 'than before' })
  })

  it('and so is the first check after a first read: one stat names the time and size, and nothing is read', async () => {
    use(makeRoot({ n: 1 }))
    readConfig('settings')
    await settle()
    later()
    readConfig('settings')
    await settle()
    expect(h.asyncStats).toBe(2) // the first read's stat, and the check's
    expect(h.asyncReads).toBe(0)
  })
})

describe('(c) a changed resources folder drops it', () => {
  it('reads the new folder\'s file, not the old one\'s', () => {
    const a = makeRoot({ where: 'A' })
    const b = makeRoot({ where: 'B' })
    use(a)
    expect(readConfig('settings')).toEqual({ where: 'A' })
    use(b) // setup chose another folder while the app ran
    expect(readConfig('settings')).toEqual({ where: 'B' })
  })

  it('the first-run bug does not come back: the chosen folder has no settings, so the answer is none', () => {
    const a = makeRoot({ where: 'default folder', onboarded: true })
    const chosen = makeRoot() // a CONFIG with no settings.json yet
    use(a)
    expect(readConfig('settings')).toEqual({ where: 'default folder', onboarded: true })
    use(chosen)
    expect(readConfig('settings')).toBeNull()
  })

  it('a write after the change is kept for the new folder', () => {
    const a = makeRoot({ where: 'A' })
    const b = makeRoot()
    use(a)
    readConfig('settings')
    use(b)
    expect(writeConfig('settings', { where: 'B' })).toBe(true)
    h.watch = true
    expect(readConfig('settings')).toEqual({ where: 'B' })
    expect(h.calls).toEqual([])
  })

  it('going back to the first folder reads its file, not what was kept before the move', () => {
    const a = makeRoot({ where: 'A' })
    const b = makeRoot({ where: 'B' })
    use(a)
    readConfig('settings')
    use(b)
    readConfig('settings')
    editOutside(a, { where: 'A, edited while away' })
    use(a)
    expect(readConfig('settings')).toEqual({ where: 'A, edited while away' })
  })
})

describe('(d) an outside change is noticed without holding the main thread', () => {
  it('replaces what is kept once the time or the size moved, and an answer never waits for it', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    await settle() // the first read's stat names the file's time and size
    later()
    readConfig('settings') // the check's first pass: a stat, unmoved
    await settle()
    expect(h.asyncReads).toBe(0)
    editOutside(root, { n: 2, longer: true })
    later()
    h.watch = true
    expect(readConfig('settings')).toEqual({ n: 1 }) // not yet: asked, answered from memory
    await settle()
    expect(readConfig('settings')).toEqual({ n: 2, longer: true })
    expect(h.calls).toEqual([])
    expect(h.asyncStats).toBe(3)
    expect(h.asyncReads).toBe(1) // the one change, read once
  })

  it('starts no check before the interval has passed', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    await settle() // the first read's stat of the file's time and size
    const statsAfterFirstRead = h.asyncStats
    editOutside(root, { n: 2 })
    vi.setSystemTime(T0 + KEPT_CHECK_EVERY_MS - 1)
    for (let i = 0; i < 100; i++) readConfig('settings')
    await settle()
    expect(h.asyncStats).toBe(statsAfterFirstRead) // no check
    expect(readConfig('settings')).toEqual({ n: 1 })
  })

  it('keeps the old one when the new file does not parse', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    await settle()
    later()
    readConfig('settings')
    await settle()
    editOutside(root, undefined, '{"n": ') // a half-written hand edit
    later()
    readConfig('settings')
    await settle()
    expect(readConfig('settings')).toEqual({ n: 1 })
    expect(vi.mocked(logWarn)).toHaveBeenCalled()
  })

  it('keeps the old one when the check cannot reach the file', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    await settle()
    editOutside(root, { n: 2 })
    h.asyncFail = true
    later()
    readConfig('settings')
    await settle()
    expect(readConfig('settings')).toEqual({ n: 1 })
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(1) // said once ...
    later()
    readConfig('settings')
    await settle()
    later()
    readConfig('settings')
    await settle()
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(1) // ... not at every check
    h.asyncFail = false
    later()
    readConfig('settings')
    await settle()
    expect(readConfig('settings')).toEqual({ n: 2 })
  })

  it('a file deleted while the app runs is not answered from memory for the rest of the run', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfig('settings')).toEqual({ n: 1 })
    await settle()
    realFs.rmSync(join(root, 'CONFIG', 'settings.json'))
    later()
    expect(readConfig('settings')).toEqual({ n: 1 }) // this read answers from memory and starts the check
    await settle()
    expect(readConfig('settings')).toBeNull() // the file is gone: so is the answer, as it was before the text was kept
    expect(readConfigChecked('settings')).toEqual({ value: null, outcome: 'absent' }) // and the two now agree
    editOutside(root, { n: 5 }) // and when it comes back it is read as a first read
    expect(readConfig('settings')).toEqual({ n: 5 })
  })

  it('an ENOENT because the whole drive is not there keeps the last copy, and says so once', async () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfig('settings')).toEqual({ n: 1 })
    await settle()
    h.volumeDown = true // every path answers ENOENT, the root too
    for (let i = 0; i < 4; i++) {
      later()
      expect(readConfig('settings')).toEqual({ n: 1 })
      await settle()
    }
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(1)
    h.volumeDown = false
    later()
    readConfig('settings')
    await settle()
    expect(readConfig('settings')).toEqual({ n: 1 }) // back: the file is as it was, still answered
    expect(h.asyncReads).toBe(0)
  })

  it('at most one check is in flight, and one in an interval, over a thousand reads', async () => {
    use(makeRoot({ n: 1 }))
    readConfig('settings')
    await settle()
    const statsAfterFirstRead = h.asyncStats
    later()
    for (let i = 0; i < 1000; i++) readConfig('settings')
    await settle()
    expect(h.asyncStats).toBe(statsAfterFirstRead + 1)
  })
})

describe('(e) a failed, absent or unparseable read is never kept as if it were good', () => {
  it('absent: the next read looks again, and finds the file once it is there', () => {
    const root = makeRoot()
    use(root)
    expect(readConfig('settings')).toBeNull()
    editOutside(root, { later: true })
    expect(readConfig('settings')).toEqual({ later: true })
  })

  it('unparseable: logged, answered as none, and the next read looks again', () => {
    const root = makeRoot()
    editOutside(root, undefined, '{"half": ')
    use(root)
    expect(readConfig('settings')).toBeNull()
    expect(vi.mocked(logError)).toHaveBeenCalled()
    editOutside(root, { mended: true })
    expect(readConfig('settings')).toEqual({ mended: true })
  })

  it('failed: a read that threw is not kept, and the next one reads', () => {
    use(makeRoot({ n: 1 }))
    h.stalled = true
    expect(readConfig('settings')).toBeNull()
    h.stalled = false
    expect(readConfig('settings')).toEqual({ n: 1 })
  })

  it('a first read that failed leaves nothing for a thousand later reads to answer from', () => {
    use(makeRoot({ n: 1 }))
    h.stalled = true
    h.watch = true
    for (let i = 0; i < 10; i++) expect(readConfig('settings')).toBeNull()
    expect(h.calls.filter((c) => c === 'existsSync').length).toBe(10) // each one asked the file
  })
})

describe('(f) a caller cannot change what is kept', () => {
  it('a value changed after it was read changes nothing for the next read', () => {
    use(makeRoot({ watchdog: { enabled: true, retryMessages: ['a'] }, list: [1, 2, 3] }))
    const first = readConfig<{ watchdog: { enabled: boolean; retryMessages: string[] }; list: number[]; added?: boolean }>('settings')!
    first.watchdog.enabled = false
    first.watchdog.retryMessages.push('b')
    first.list.length = 0
    first.added = true
    delete (first as Partial<typeof first>).watchdog
    const second = readConfig<typeof first>('settings')!
    expect(second).toEqual({ watchdog: { enabled: true, retryMessages: ['a'] }, list: [1, 2, 3] })
    expect(second).not.toBe(first)
  })

  it('a value changed and written back is the caller\'s own save, and the next read has it', () => {
    use(makeRoot({ n: 1 }))
    const s = readConfig<{ n: number; extra?: string }>('settings')!
    s.extra = 'x'
    expect(readConfig('settings')).toEqual({ n: 1 }) // not yet: nothing was written
    writeConfig('settings', s)
    expect(readConfig('settings')).toEqual({ n: 1, extra: 'x' })
  })
})

describe('(g) readConfigChecked and the quarantine keep their behaviour', () => {
  it('reads the file itself, not the kept copy: it sees an outside edit at once', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    editOutside(root, { n: 2 })
    expect(readConfig('settings')).toEqual({ n: 1 }) // kept, a few seconds behind
    expect(readConfigChecked('settings', { quarantineUnparseable: false })).toEqual({ value: { n: 2 }, outcome: 'ok' })
  })

  it('a drive that does not answer is a read failure to it, as before', () => {
    use(makeRoot({ n: 1 }))
    readConfig('settings')
    h.stalled = true
    expect(readConfigChecked('settings', { quarantineUnparseable: false }).outcome).toBe('failed')
  })

  it('absent and unparseable (not quarantined) read as before', () => {
    const root = makeRoot()
    use(root)
    expect(readConfigChecked('settings')).toEqual({ value: null, outcome: 'absent' })
    editOutside(root, undefined, 'not json')
    expect(readConfigChecked('settings', { quarantineUnparseable: false })).toEqual({ value: null, outcome: 'unparseable' })
    expect(realFs.existsSync(join(root, 'CONFIG', 'settings.json'))).toBe(true)
  })

  it('a file moved aside as unparseable is no longer answered from what was kept of it', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    expect(readConfig('settings')).toEqual({ n: 1 })
    editOutside(root, undefined, '{{{')
    expect(readConfigChecked('settings')).toEqual({ value: null, outcome: 'unparseable' }) // quarantined
    expect(realFs.existsSync(join(root, 'CONFIG', 'settings.json'))).toBe(false)
    expect(readConfig('settings')).toBeNull() // the file is gone from its place: so is the kept copy
  })

  it('a caller that must see the file passes fresh: it reads it, and what it read is kept', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    editOutside(root, { n: 2 })
    expect(readConfig('settings', { fresh: true })).toEqual({ n: 2 })
    h.watch = true
    expect(readConfig('settings')).toEqual({ n: 2 })
    expect(h.calls).toEqual([])
  })

  it('a fresh read that finds the file gone says none and keeps nothing', () => {
    const root = makeRoot({ n: 1 })
    use(root)
    readConfig('settings')
    realFs.rmSync(join(root, 'CONFIG', 'settings.json'))
    expect(readConfig('settings', { fresh: true })).toBeNull()
    expect(readConfig('settings')).toBeNull()
  })
})
