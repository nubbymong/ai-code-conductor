/**
 * LOGSDEL40: Size and Delete all with NO log service (the app was started with Logging off).
 *
 * With no log service, main measures and deletes the index files itself, from the one path it owns: four fixed
 * names beside each other (the database, and its -wal, -shm and -journal files), plain file calls, no SQLite, no
 * worker. Every test runs in a temp folder of its own and never touches a real path. The rules pinned here:
 *   - only the four names: never logging-gaps.json (a privacy guard), settings, exports, a backup, or anything else;
 *   - a link is refused and never followed (the folder, a name, a hard link), as is a directory where a file is
 *     expected, anything under ~/.claude, and a path that is not the index's own;
 *   - every check runs before the first delete, so a refusal deletes nothing;
 *   - the database goes first; a file in use stops the delete there, and what is left is said by name only;
 *   - no error carries a path.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'fs'
import { lstat as realLstat, realpath as realRealpath, unlink as realUnlink } from 'fs/promises'
import { basename, join } from 'path'
import { tmpdir } from 'os'
import { INDEX_NAMES, ClosedIndexError, closedIndexBytes, deleteClosedIndex } from '../../../src/main/logging/closed-index'

const DB = 'transcripts.db'
const WAL = 'transcripts.db-wal'
const SHM = 'transcripts.db-shm'
const JOURNAL = 'transcripts.db-journal'

const bytes = (p: string, n: number): void => { writeFileSync(p, Buffer.alloc(n, 0x61)) }
const errno = (code: string): Error => Object.assign(new Error(`${code}: operation failed, unlink '<a path>'`), { code })

describe('closed-index: Size and Delete all with no log service (LOGSDEL40)', () => {
  let root: string
  let dir: string
  let dbPath: string
  /** The folder the injected `homedir` names: a place of its own, never the real home. */
  let home: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'closed-index-'))
    dir = join(root, 'data')
    home = join(root, 'home')
    mkdirSync(dir)
    mkdirSync(home)
    dbPath = join(dir, DB)
  })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  /** Real files, a fake `unlink` that records and (unless told) really deletes. */
  const deps = (over: { unlink?: (p: string) => Promise<void>; lstat?: typeof realLstat; realpath?: (p: string) => Promise<string> } = {}) => ({
    lstat: over.lstat ?? (realLstat as never),
    realpath: over.realpath ?? ((p: string) => realRealpath(p)),
    unlink: over.unlink ?? realUnlink,
    homedir: () => home,
  })
  const seed = () => {
    bytes(join(dir, DB), 1000)
    bytes(join(dir, WAL), 100)
    bytes(join(dir, SHM), 50)
    bytes(join(dir, JOURNAL), 25)
  }
  /** The files that must stay whatever happens: what is beside the index but is not the index. */
  const seedNeighbours = () => {
    bytes(join(dir, 'logging-gaps.json'), 7)
    bytes(join(dir, 'settings.json'), 9)
    bytes(join(dir, 'transcripts.db.bak'), 11)
    mkdirSync(join(dir, 'exports'))
    bytes(join(dir, 'exports', 'one.md'), 13)
  }
  const names = () => readdirSync(dir).sort()
  const NEIGHBOURS = ['exports', 'logging-gaps.json', 'settings.json', 'transcripts.db.bak']

  it('the four names, in the order they are deleted: the database first, then its -wal, -shm and -journal', () => {
    expect([...INDEX_NAMES]).toEqual([DB, WAL, SHM, JOURNAL])
  })

  // ---- Size ----
  it('Size is the sum of the four names that are there, and nothing else is counted', async () => {
    seed()
    seedNeighbours()
    expect(await closedIndexBytes(dbPath, deps())).toBe(1000 + 100 + 50 + 25)
    rmSync(join(dir, JOURNAL))
    rmSync(join(dir, SHM))
    expect(await closedIndexBytes(dbPath, deps())).toBe(1100)
  })

  it('Size is 0 with none of the names there, and with no folder at all', async () => {
    seedNeighbours()
    expect(await closedIndexBytes(dbPath, deps())).toBe(0)
    rmSync(dir, { recursive: true, force: true })
    expect(await closedIndexBytes(dbPath, deps())).toBe(0)
  })

  it('Size reads with lstat only: it never opens a file and never calls unlink', async () => {
    seed()
    const unlink = vi.fn(async () => {})
    const lstat = vi.fn(realLstat)
    await closedIndexBytes(dbPath, deps({ lstat: lstat as never, unlink }))
    expect(unlink).not.toHaveBeenCalled()
    expect(lstat).toHaveBeenCalled()
  })

  // ---- Delete all ----
  it('removes exactly the four names and answers which, and keeps the neighbours: logging-gaps.json, settings, a backup, exports', async () => {
    seed()
    seedNeighbours()
    const out = await deleteClosedIndex(dbPath, deps())
    expect(out.removed).toEqual([DB, WAL, SHM, JOURNAL])
    expect(names()).toEqual(NEIGHBOURS)
    expect(existsSync(join(dir, 'exports', 'one.md'))).toBe(true)
    expect(await closedIndexBytes(dbPath, deps())).toBe(0)
  })

  it('removes only the names that are there (a WAL-mode file at rest has no -journal), and does nothing, without a throw, when none is', async () => {
    bytes(join(dir, DB), 10)
    expect((await deleteClosedIndex(dbPath, deps())).removed).toEqual([DB])
    expect((await deleteClosedIndex(dbPath, deps())).removed).toEqual([])
    rmSync(dir, { recursive: true, force: true })
    expect((await deleteClosedIndex(dbPath, deps())).removed).toEqual([])
  })

  it('deletes the database FIRST, then -wal, -shm, -journal (a stale WAL beside a missing database is dropped by SQLite, never read back)', async () => {
    seed()
    const order: string[] = []
    await deleteClosedIndex(dbPath, deps({ unlink: async (p) => { order.push(basename(p)) } }))
    expect(order).toEqual([DB, WAL, SHM, JOURNAL])
  })

  it('an unlink that finds the file already gone counts as removed, and the delete goes on (a double click is harmless)', async () => {
    seed()
    const out = await deleteClosedIndex(dbPath, deps({ unlink: async (p) => { await realUnlink(p); if (basename(p) === DB) throw errno('ENOENT') } }))
    expect(out.removed).toEqual([DB, WAL, SHM, JOURNAL])
    expect(names()).toEqual([])
  })

  // ---- refusals: nothing is deleted, nothing is sized ----
  const refuses = async (path: string, d = deps()) => {
    const unlink = vi.fn(d.unlink)
    const run = async (fn: () => Promise<unknown>) => {
      const err = await fn().then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(ClosedIndexError)
      expect((err as ClosedIndexError).reason).toBe('refused')
      expect((err as Error).message).not.toContain(root)
    }
    await run(() => deleteClosedIndex(path, { ...d, unlink }))
    expect(unlink).not.toHaveBeenCalled()
    await run(() => closedIndexBytes(path, { ...d, unlink }))
  }

  // (The same refusal against a REAL junction is in closed-index-links.test.ts, which plants one and so runs in CI only.)
  it('a data folder that is a link is refused and never followed: nothing in it is deleted or sized (the folder is the one that lstat says is a link)', async () => {
    seed()
    const lstat = (async (p: string) => {
      const st = await realLstat(p)
      return p === dir ? Object.assign(Object.create(st), { isSymbolicLink: () => true }) : st
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
  })

  it('a symlink at the database name is refused on its own (the folder is plain, the name is a link, whatever else lstat says of it)', async () => {
    seed()
    const real = realLstat
    const lstat = (async (p: string) => {
      const st = await real(p)
      return basename(p) === DB ? Object.assign(Object.create(st), { isSymbolicLink: () => true }) : st
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
  })

  it('a link at any other name is refused too, and the database that comes before it is NOT deleted (every check runs before the first delete)', async () => {
    seed()
    const lstat = (async (p: string) => {
      const st = await realLstat(p)
      return basename(p) === SHM ? Object.assign(Object.create(st), { isSymbolicLink: () => true }) : st
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(existsSync(dbPath)).toBe(true)
    expect(existsSync(join(dir, WAL))).toBe(true)
  })

  it('a directory where a file is expected is refused, never removed, and so is a data "folder" that is a file', async () => {
    bytes(dbPath, 10)
    mkdirSync(join(dir, WAL))
    bytes(join(dir, WAL, 'inside.txt'), 3)
    await refuses(dbPath)
    expect(existsSync(dbPath)).toBe(true)
    expect(existsSync(join(dir, WAL, 'inside.txt'))).toBe(true)
    const asFile = join(root, 'a-file')
    bytes(asFile, 4)
    await refuses(join(asFile, DB))
    expect(existsSync(asFile)).toBe(true)
  })

  // A folder or a name that lstat cannot answer for (anything but "not there") is a refusal: it is not read as empty and it is not skipped,
  // or Size would undercount and Delete all would report success with a file left behind (a delete-pending file, an ACL).
  it('a data folder that lstat cannot inspect (EPERM) is refused, not read as empty: nothing is sized and nothing is deleted', async () => {
    seed()
    const lstat = (async (p: string) => {
      if (p === dir) throw errno('EPERM')
      return realLstat(p)
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
  })

  it('a name that lstat cannot inspect (EACCES on the -wal) is refused, not skipped: Size does not undercount, and Delete all does not say it is done with the file left', async () => {
    seed()
    const lstat = (async (p: string) => {
      if (basename(p) === WAL) throw errno('EACCES')
      return realLstat(p)
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
  })

  it('a hard link is refused (a second name would keep the content): nlink above 1 at any of the names', async () => {
    seed()
    const lstat = (async (p: string) => {
      const st = await realLstat(p)
      return basename(p) === WAL ? Object.assign(Object.create(st), { nlink: 2 }) : st
    }) as never
    await refuses(dbPath, deps({ lstat }))
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
  })

  it('anything at or under <home>/.claude is refused, whatever the case of the folder name', async () => {
    for (const claude of ['.claude', '.CLAUDE']) {
      const where = join(home, claude, 'projects')
      mkdirSync(where, { recursive: true })
      bytes(join(where, DB), 10)
      await refuses(join(where, DB))
      expect(existsSync(join(where, DB))).toBe(true)
    }
    mkdirSync(join(home, 'notes'))
    bytes(join(home, 'notes', DB), 10)
    expect((await deleteClosedIndex(join(home, 'notes', DB), deps())).removed).toEqual([DB])
  })

  // (The same with REAL links is in closed-index-links.test.ts, which plants them and so runs in CI only: here the real path is what the test says it is.)
  describe('the folder is compared by its real path', () => {
    const refusedBoth = async (p: string, d = deps()): Promise<void> => {
      const before = readdirSync(inClaude).sort()
      await expect(closedIndexBytes(p, d)).rejects.toMatchObject({ reason: 'refused' })
      await expect(deleteClosedIndex(p, d)).rejects.toMatchObject({ reason: 'refused' })
      expect(readdirSync(inClaude).sort()).toEqual(before)
    }
    let inClaude: string
    beforeEach(() => {
      inClaude = join(home, '.claude', 'data')
      mkdirSync(inClaude, { recursive: true })
      bytes(join(inClaude, DB), 10)
    })

    it('one whose real path is under <home>/.claude is refused, whatever folder it is reached through', async () => {
      const alias = join(root, 'alias')
      const at = (p: string): string => p.replace(alias, home)
      await refusedBoth(join(alias, '.claude', 'data', DB), deps({ lstat: ((p: string) => realLstat(at(p))) as never, realpath: async (p) => at(p) }))
    })

    it('and so is one in the place <home>/.claude really is', async () => {
      const claude = join(home, '.claude')
      inClaude = join(root, 'dotfiles', 'data')
      mkdirSync(inClaude, { recursive: true })
      bytes(join(inClaude, DB), 10)
      await refusedBoth(join(inClaude, DB), deps({ realpath: async (p) => p.replace(claude, join(root, 'dotfiles')) }))
    })

    it.skipIf(process.platform !== 'win32')('on Windows the other spellings of a path are read as the path they name', async () => {
      for (const p of ['\\\\?\\', '\\\\.\\', '//?/']) await refusedBoth(p + join(inClaude, DB))
      // A folder that may be used is, however it is spelled.
      seed()
      expect(await closedIndexBytes('\\\\?\\' + dbPath, deps())).toBe(1175)
    })

    it('a folder on the network stays allowed, also where its real path cannot be read', async () => {
      const share = process.platform === 'win32' ? '\\\\server\\share\\data' : '/mnt/share/data'
      const at = (p: string): string => p.replace(share, dir)
      const lstat = ((p: string) => realLstat(at(p))) as never
      seed()
      for (const realpath of [async (p: string) => p, async () => { throw errno('EISDIR') }]) {
        expect(await closedIndexBytes(join(share, DB), deps({ lstat, realpath }))).toBe(1175)
      }
      expect((await deleteClosedIndex(join(share, DB), deps({ lstat, realpath: async (p) => p, unlink: (p) => realUnlink(at(p)) }))).removed).toHaveLength(4)
    })
  })

  it('a path that is not the index\'s own is refused: relative, :memory:, another name (and that file stays)', async () => {
    bytes(join(dir, 'logging-gaps.json'), 7)
    bytes(join(dir, 'transcripts.db.bak'), 7)
    for (const p of ['transcripts.db', join('data', DB), ':memory:', '', join(dir, 'logging-gaps.json'), join(dir, 'transcripts.db.bak'), join(dir, 'transcripts.db-wal')]) await refuses(p)
    expect(names()).toEqual(['logging-gaps.json', 'transcripts.db.bak'])
  })

  // ---- a file in use (Windows: SQLite opens without delete sharing, so an unlink of a file a process holds fails) ----
  it('a database in use (EBUSY): nothing is deleted, and the error says the code and the names, never a path', async () => {
    seed()
    const attempts: string[] = []
    const unlink = async (p: string) => { attempts.push(basename(p)); if (basename(p) === DB) throw errno('EBUSY'); await realUnlink(p) }
    const err = await deleteClosedIndex(dbPath, deps({ unlink })).then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(ClosedIndexError)
    const e = err as ClosedIndexError
    expect(e.reason).toBe('in-use')
    expect(e.code).toBe('EBUSY')
    expect(e.removed).toEqual([])
    expect(e.left).toEqual([DB, WAL, SHM, JOURNAL])
    expect(attempts).toEqual([DB])
    expect(names()).toEqual([DB, JOURNAL, SHM, WAL].sort())
    for (const text of [e.message, String(e), JSON.stringify({ ...e, message: e.message })]) {
      expect(text).not.toContain(root)
      expect(text).not.toContain(dir)
      expect(text).not.toContain('<a path>')
    }
  })

  it('the -wal in use after the database is gone (EPERM): the bulk is gone, the rest is said by name, Size shows the bytes left, and a second Delete all removes them', async () => {
    seed()
    let busy = true
    const unlink = async (p: string) => { if (busy && basename(p) === WAL) throw errno('EPERM'); await realUnlink(p) }
    const err = await deleteClosedIndex(dbPath, deps({ unlink })).then(() => null, (e: unknown) => e) as ClosedIndexError
    expect(err).toBeInstanceOf(ClosedIndexError)
    expect(err.reason).toBe('in-use')
    expect(err.code).toBe('EPERM')
    expect(err.removed).toEqual([DB])
    expect(err.left).toEqual([WAL, SHM, JOURNAL])
    expect(names()).toEqual([JOURNAL, SHM, WAL].sort())
    expect(await closedIndexBytes(dbPath, deps())).toBe(100 + 50 + 25)
    busy = false
    expect((await deleteClosedIndex(dbPath, deps({ unlink }))).removed).toEqual([WAL, SHM, JOURNAL])
    expect(names()).toEqual([])
    expect(await closedIndexBytes(dbPath, deps())).toBe(0)
  })

  it('a Delete all that stops on a file in use does not go on to the files after it', async () => {
    seed()
    const attempts: string[] = []
    const unlink = async (p: string) => { attempts.push(basename(p)); if (basename(p) === SHM) throw errno('EACCES'); await realUnlink(p) }
    await expect(deleteClosedIndex(dbPath, deps({ unlink }))).rejects.toBeInstanceOf(ClosedIndexError)
    expect(attempts).toEqual([DB, WAL, SHM])
    expect(existsSync(join(dir, JOURNAL))).toBe(true)
  })
})
