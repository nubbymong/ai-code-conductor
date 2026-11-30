// aicc_planning#466 (fix direction 3): session-state.json is written crash-
// safely. The staged file is flushed to the disk (fsync) before the rename
// that replaces session-state.json, so an OS crash or power loss right after a
// save cannot leave it empty or partial. atomic-write.ts does it only for a
// writer that asks (`fsync: true`); every other writer is unchanged.
//
// Host-safe: CONFIG is a fresh temp folder this file makes and removes; the
// config manager (and its folder hardening) is replaced.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'

const h = vi.hoisted(() => ({
  dir: '',
  events: [] as string[],
  fdNames: new Map<number, string>(),
  fsyncFails: false,
}))

/** A staging name with its random part replaced, so the events read the same every run. */
const nameOf = (p: unknown) => basename(String(p)).replace(/\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/, '.TMP')

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const patched = {
    ...real,
    openSync: (p: any, flags?: any, mode?: any) => {
      const fd = real.openSync(p, flags, mode)
      h.fdNames.set(fd, nameOf(p))
      h.events.push(`open ${nameOf(p)} ${flags}`)
      return fd
    },
    fsyncSync: (fd: number) => {
      if (h.fsyncFails) {
        const err = new Error('EIO: i/o error, fsync') as NodeJS.ErrnoException
        err.code = 'EIO'
        throw err
      }
      real.fsyncSync(fd)
      h.events.push(`fsync ${h.fdNames.get(fd)}`)
    },
    closeSync: (fd: number) => {
      real.closeSync(fd)
      h.events.push(`close ${h.fdNames.get(fd)}`)
    },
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

const { atomicWriteFileSync, isRenameStageFailure } = await import('../../../src/main/atomic-write')
const { saveSessionState } = await import('../../../src/main/session-state')

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'ccc-crash-safe-write-'))
  h.events = []
  h.fdNames.clear()
  h.fsyncFails = false
})
afterEach(() => {
  try { rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ }
})

describe('session-state.json is flushed to the disk before it replaces the saved file (aicc_planning#466)', () => {
  it('a save stages the file, fsyncs it, closes it, and only then renames it over session-state.json', () => {
    const state = { sessions: [{ id: 'T', provider: 'claude' }], activeSessionId: 'T', savedAt: 1 } as never
    expect(saveSessionState(state)).toBe(true)
    const mine = h.events.filter((e) => e.includes('session-state.json'))
    expect(mine).toEqual([
      'open session-state.json.TMP wx',
      'fsync session-state.json.TMP',
      'close session-state.json.TMP',
      'rename session-state.json.TMP -> session-state.json',
    ])
    expect(JSON.parse(readFileSync(join(h.dir, 'session-state.json'), 'utf-8')).sessions[0].id).toBe('T')
  })
})

describe('atomicWriteFileSync with fsync (aicc_planning#466)', () => {
  it('flushes the staged file before the rename, and writes what was given', () => {
    const file = join(h.dir, 'state.json')
    atomicWriteFileSync(file, '{"a":1}', { fsync: true })
    expect(h.events).toEqual([
      'open state.json.TMP wx',
      'fsync state.json.TMP',
      'close state.json.TMP',
      'rename state.json.TMP -> state.json',
    ])
    expect(readFileSync(file, 'utf-8')).toBe('{"a":1}')
  })

  it('without the option nothing is flushed: the other writers are unchanged', () => {
    const file = join(h.dir, 'other.json')
    atomicWriteFileSync(file, 'x')
    expect(h.events.some((e) => e.startsWith('fsync'))).toBe(false)
    expect(h.events).toContain('rename other.json.TMP -> other.json')
    expect(readFileSync(file, 'utf-8')).toBe('x')
  })

  it('a flush that fails: the saved file is kept, no staging file is left, and the error says the write stage', () => {
    const file = join(h.dir, 'state.json')
    writeFileSync(file, 'before')
    h.fsyncFails = true
    let caught: unknown = null
    try { atomicWriteFileSync(file, 'after', { fsync: true }) } catch (err) { caught = err }
    expect((caught as NodeJS.ErrnoException)?.code).toBe('EIO')
    expect(isRenameStageFailure(caught)).toBe(false)
    expect(readFileSync(file, 'utf-8')).toBe('before')
    expect(readdirSync(h.dir)).toEqual(['state.json'])
    expect(h.events.some((e) => e.startsWith('rename'))).toBe(false)
  })
})
