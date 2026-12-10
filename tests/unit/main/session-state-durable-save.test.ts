// beta.34 freeze tracking, item 7 (stall fix): session:save's disk flush is
// off the main thread. The staged file is written and flushed on the
// threadpool (fs.promises), then renamed in on the main thread, and the save
// answers only once the file is in place: durability as before (flushed
// before the rename, success never said before it is on the disk). A clear,
// or a synchronous save that WROTE, coming first makes it stale: it is not
// renamed in, so it never undoes a clear or overwrites a newer state.
//
// Fix round (review MAJOR 2): durable saves run one at a time, and those
// asked for while one is written fold into the newest, so a save answers only
// once its own state or a newer one is on the disk; a synchronous save that
// FAILED supersedes nothing.
//
// Host-safe: CONFIG is a fresh temp folder this file makes and removes; the
// config manager (and its folder hardening) is replaced.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'

const h = vi.hoisted(() => ({
  dir: '',
  events: [] as string[],
  syncFails: false,
  /** The synchronous writes' flush (fsyncSync) fails: a sync save fails. */
  fsyncSyncFails: false,
  /** A read of the session file fails (not absent): the load sets its latch. */
  readFails: false,
  /** Held until a test lets it go: the flush on the threadpool, still running. */
  hold: null as null | Promise<void>,
  /** Only flushes whose data holds this are held (null: every one). */
  holdOnly: null as null | string,
  /** Told when a flush begins. */
  onSync: null as null | (() => void),
}))

const nameOf = (p: unknown) => basename(String(p)).replace(/\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/, '.TMP')

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const promises = {
    ...real.promises,
    open: async (p: any, flags?: any, mode?: any) => {
      const fh = await real.promises.open(p, flags, mode)
      h.events.push(`open ${nameOf(p)} ${flags}`)
      const name = nameOf(p)
      let data = ''
      return {
        writeFile: (d: any, o: any) => { data = String(d); return fh.writeFile(d, o) },
        sync: async () => {
          const told = h.onSync
          h.onSync = null
          told?.()
          if (h.hold && (h.holdOnly === null || data.includes(h.holdOnly))) await h.hold
          if (h.syncFails) throw Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' })
          await fh.sync()
          h.events.push(`fsync ${name}`)
        },
        close: async () => { await fh.close(); h.events.push(`close ${name}`) },
      }
    },
  }
  const patched = {
    ...real,
    promises,
    renameSync: (from: any, to: any) => {
      real.renameSync(from, to)
      h.events.push(`rename ${nameOf(from)} -> ${nameOf(to)}`)
    },
    fsyncSync: (fd: any) => {
      if (h.fsyncSyncFails) throw Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' })
      return real.fsyncSync(fd)
    },
    readFileSync: (p: any, o?: any) => {
      if (h.readFails && basename(String(p)) === 'session-state.json') throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' })
      return real.readFileSync(p, o)
    },
  }
  return { ...patched, default: patched }
})
vi.mock('../../../src/main/config-manager', () => ({
  getConfigDir: () => h.dir,
  ensureConfigDir: () => {},
  migrateConfigToProviderShape: (x: unknown) => x,
}))
vi.mock('../../../src/main/account-profiles', () => ({ forgetHardenedDir: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }))

const { atomicWriteFileDurable, isRenameStageFailure } = await import('../../../src/main/atomic-write')
const SS = await import('../../../src/main/session-state')

const state = (id: string) => ({ sessions: [{ id, provider: 'claude' }], activeSessionId: id, savedAt: 1 }) as never
const saved = () => JSON.parse(readFileSync(join(h.dir, 'session-state.json'), 'utf-8')).sessions[0]?.id
let release: () => void = () => {}
/** The next flush waits until release(); resolves once it has begun. */
const holdFlush = () => {
  h.hold = new Promise<void>((r) => { release = () => { h.hold = null; r() } })
  return new Promise<void>((r) => { h.onSync = r })
}

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'ccc-durable-save-'))
  h.events = []
  h.syncFails = false
  h.fsyncSyncFails = false
  h.readFails = false
  h.hold = null
  h.holdOnly = null
  h.onSync = null
})
afterEach(async () => {
  release()
  h.readFails = false
  // Every save asked for is settled before the folder goes; a load that
  // finds the file lifts the read latch for the next test.
  await (SS as { durableSavesSettled?: (ms: number) => Promise<boolean> }).durableSavesSettled?.(5_000)
  SS.loadSessionState()
  try { rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ }
})

describe('atomicWriteFileDurable', () => {
  it('stages, flushes and closes off the main thread, then renames; answers only once the file is in place', async () => {
    const file = join(h.dir, 'state.json')
    let ran = false
    setImmediate(() => { ran = true })
    const p = atomicWriteFileDurable(file, '{"a":1}')
    // The call returned with the write still on its way: the loop runs on.
    expect(existsSync(file)).toBe(false)
    expect(await p).toBe(true)
    expect(ran).toBe(true)
    expect(h.events).toEqual(['open state.json.TMP wx', 'fsync state.json.TMP', 'close state.json.TMP', 'rename state.json.TMP -> state.json'])
    expect(readFileSync(file, 'utf-8')).toBe('{"a":1}')
    expect(readdirSync(h.dir)).toEqual(['state.json'])
  })

  it('no longer wanted when the flush ends: not renamed in, the staging file removed, the file as it was', async () => {
    const file = join(h.dir, 'state.json')
    writeFileSync(file, 'before')
    expect(await atomicWriteFileDurable(file, 'after', { stillWanted: () => false })).toBe(false)
    expect(readFileSync(file, 'utf-8')).toBe('before')
    expect(readdirSync(h.dir)).toEqual(['state.json'])
    expect(h.events.some((e) => e.startsWith('rename'))).toBe(false)
  })

  it('a flush that fails: rejected with the write stage, the file kept, no staging file left', async () => {
    const file = join(h.dir, 'state.json')
    writeFileSync(file, 'before')
    h.syncFails = true
    const err = await atomicWriteFileDurable(file, 'after').catch((e) => e)
    expect((err as NodeJS.ErrnoException).code).toBe('EIO')
    expect(isRenameStageFailure(err)).toBe(false)
    expect(readFileSync(file, 'utf-8')).toBe('before')
    expect(readdirSync(h.dir)).toEqual(['state.json'])
  })
})

describe('saveSessionStateDurable (session:save)', () => {
  it('saves as saveSessionState does: flushed before the rename, the .bak mirrored, true once in place', async () => {
    expect(await SS.saveSessionStateDurable(state('A'))).toBe(true)
    expect(saved()).toBe('A')
    expect(JSON.parse(readFileSync(join(h.dir, 'session-state.json.bak'), 'utf-8')).sessions[0].id).toBe('A')
    const mine = h.events.filter((e) => e.includes('session-state.json'))
    expect(mine).toEqual([
      'open session-state.json.TMP wx',
      'fsync session-state.json.TMP',
      'close session-state.json.TMP',
      'rename session-state.json.TMP -> session-state.json',
    ])
  })

  it('a clear while it flushes: superseded, and the clear stands', async () => {
    expect(SS.saveSessionState(state('OLD'))).toBe(true)
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('A'))
    await flushing
    expect(SS.clearSessionState().ok).toBe(true)
    release()
    expect(await p).toBe('superseded')
    expect(existsSync(join(h.dir, 'session-state.json'))).toBe(false)
    expect(readdirSync(h.dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('a synchronous save (the exit flush) while it flushes: superseded, the newer state kept', async () => {
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('A'))
    await flushing
    expect(SS.saveSessionState(state('EXIT'))).toBe(true)
    release()
    expect(await p).toBe('superseded')
    expect(saved()).toBe('EXIT')
  })

  it('a save answers only once its own state, or a newer one, is on the disk (a later save still flushing)', async () => {
    expect(SS.saveSessionState(state('OLD'))).toBe(true)
    // The later save's flush is held; the first one's is not.
    h.holdOnly = '"B"'
    void holdFlush()
    const first = SS.saveSessionStateDurable(state('A'))
    const second = SS.saveSessionStateDurable(state('B'))
    const answer = await first
    // What a reader finds the moment the first save has answered.
    const onDisk = saved()
    expect(answer).toBe(true)
    expect(onDisk).toBe('A')
    release()
    expect(await second).toBe(true)
    expect(saved()).toBe('B')
  })

  it('a synchronous save that FAILS while it flushes supersedes nothing: this save still lands', async () => {
    expect(SS.saveSessionState(state('OLD'))).toBe(true)
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('A'))
    await flushing
    // The move of a tab's conversation writes, and its write fails.
    h.fsyncSyncFails = true
    expect(SS.saveSessionState(state('MOVE'))).toBe(false)
    h.fsyncSyncFails = false
    release()
    expect(await p).toBe(true)
    expect(saved()).toBe('A')
  })

  it('saves asked for while one flushes fold into the newest: one more write, and each answers once it is on the disk', async () => {
    const flushing = holdFlush()
    const a = SS.saveSessionStateDurable(state('A'))
    await flushing
    const b = SS.saveSessionStateDurable(state('B'))
    const c = SS.saveSessionStateDurable(state('C'))
    release()
    expect(await a).toBe(true)
    expect(await b).toBe(true)
    expect(await c).toBe(true)
    expect(saved()).toBe('C')
    const renames = h.events.filter((e) => e === 'rename session-state.json.TMP -> session-state.json')
    expect(renames).toHaveLength(2)
  })

  it('a save waiting behind one that flushes, then the exit flush: both superseded, the exit flush\'s state kept', async () => {
    const flushing = holdFlush()
    const a = SS.saveSessionStateDurable(state('A'))
    await flushing
    const b = SS.saveSessionStateDurable(state('B'))
    expect(SS.saveSessionState(state('EXIT'))).toBe(true)
    release()
    expect(await a).toBe('superseded')
    expect(await b).toBe('superseded')
    expect(saved()).toBe('EXIT')
  })

  it('a load that fails to read while it flushes: refused at the rename, the file as it was', async () => {
    expect(SS.saveSessionState(state('OLD'))).toBe(true)
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('A'))
    await flushing
    h.readFails = true
    expect(SS.loadSessionState()).toBeNull()
    h.readFails = false
    release()
    expect(await p).toBe(false)
    expect(saved()).toBe('OLD')
  })

  it('durableSavesSettled: settles once every save asked for is on the disk, or at its bound', async () => {
    expect(await SS.durableSavesSettled(1_000)).toBe(true)
    const flushing = holdFlush()
    void SS.saveSessionStateDurable(state('A'))
    await flushing
    let done = false
    const settled = SS.durableSavesSettled(60_000).then((v) => { done = true; return v })
    await new Promise((r) => setTimeout(r, 20))
    expect(done).toBe(false)
    expect(await SS.durableSavesSettled(10)).toBe(false)
    release()
    expect(await settled).toBe(true)
    expect(saved()).toBe('A')
  })
})

// The order the session:load handler (index.ts) keeps: it waits for the
// durable saves, then loads. The load's own writes (the recovery from .bak,
// the migration of a legacy-shaped file) count as writes that landed and hold
// the state the load READ, so one that ran while a save was flushing would
// leave that older state on the disk and the save answered 'superseded'.
describe('a load while a durable save is in flight (session:load waits first)', () => {
  const OLD = { sessions: [{ id: 'OLD', provider: 'claude' }], activeSessionId: 'OLD', savedAt: 1 }
  const cases: Array<[string, () => void]> = [
    ['a legacy-shaped file (migrated)', () => {
      writeFileSync(join(h.dir, 'session-state.json'), JSON.stringify({ sessions: [{ id: 'OLD' }], activeSessionId: 'OLD', savedAt: 1 }))
    }],
    ['a damaged file with a .bak (recovered)', () => {
      writeFileSync(join(h.dir, 'session-state.json'), 'not json{')
      writeFileSync(join(h.dir, 'session-state.json.bak'), JSON.stringify(OLD))
    }],
  ]

  it.each(cases)('without the wait, %s: its write supersedes the save and the older state stays on the disk', async (_name, arrange) => {
    arrange()
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('NEW'))
    await flushing
    expect(SS.loadSessionState()?.sessions[0]?.id).toBe('OLD')
    release()
    expect(await p).toBe('superseded')
    expect(saved()).toBe('OLD')
  })

  it.each(cases)('with the wait, %s: the save lands first, the load reads it and writes nothing', async (_name, arrange) => {
    arrange()
    const flushing = holdFlush()
    const p = SS.saveSessionStateDurable(state('NEW'))
    await flushing
    let loaded = false
    const loading = SS.durableSavesSettled(5_000).then(() => { loaded = true; return SS.loadSessionState() })
    await new Promise((r) => setTimeout(r, 20))
    expect(loaded).toBe(false)
    release()
    expect(await p).toBe(true)
    expect((await loading)?.sessions[0]?.id).toBe('NEW')
    expect(saved()).toBe('NEW')
    expect(h.events.filter((e) => e.startsWith('rename'))).toEqual(['rename session-state.json.TMP -> session-state.json'])
  })
})
