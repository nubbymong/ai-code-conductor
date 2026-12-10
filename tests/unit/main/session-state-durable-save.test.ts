// beta.34 freeze tracking, item 7 (stall fix): session:save's disk flush is
// off the main thread. The staged file is written and flushed on the
// threadpool (fs.promises), then renamed in on the main thread, and the save
// answers only once the file is in place: durability as before (flushed
// before the rename, success never said before it is on the disk). A clear,
// a synchronous save or a later durable save that came first makes it
// stale: it is not renamed in, so it never undoes a clear or overwrites a
// newer state.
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
  /** Held until a test lets it go: the flush on the threadpool, still running. */
  hold: null as null | Promise<void>,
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
      return {
        writeFile: (d: any, o: any) => fh.writeFile(d, o),
        sync: async () => {
          const told = h.onSync
          h.onSync = null
          told?.()
          if (h.hold) await h.hold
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
  h.hold = null
  h.onSync = null
})
afterEach(() => {
  release()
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

  it('two durable saves: the later one wins whatever order their flushes end in', async () => {
    const flushing = holdFlush()
    const first = SS.saveSessionStateDurable(state('A'))
    await flushing
    // The first flush is held; the second's runs and lands first.
    h.hold = null
    const second = SS.saveSessionStateDurable(state('B'))
    expect(await second).toBe(true)
    release()
    expect(await first).toBe('superseded')
    expect(saved()).toBe('B')
  })
})
