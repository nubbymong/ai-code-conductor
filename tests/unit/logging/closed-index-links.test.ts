// HOST QUARANTINE: plants a real directory junction (a symlink off Windows) in a temp folder to prove a linked data folder is refused and never followed. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * LOGSDEL40: the closed-index tests that need a REAL link. A data folder that is a junction (or a symlink off
 * Windows) is refused by Size and by Delete all, and what it points to is never touched. The injected-lstat cases
 * (a link or a hard link at a name, a link as the folder) are in closed-index.test.ts, which plants nothing and
 * runs anywhere; this one proves that what Node's lstat says of a real junction on this system is what the check reads.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readdirSync } from 'fs'
import { lstat, realpath, unlink } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { ClosedIndexError, closedIndexBytes, deleteClosedIndex } from '../../../src/main/logging/closed-index'

describe('closed-index: a real linked data folder (LOGSDEL40)', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'closed-index-link-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('is refused by Size and by Delete all, and what it points to stays', async () => {
    const target = join(root, 'elsewhere')
    mkdirSync(target)
    for (const [name, n] of [['transcripts.db', 500], ['transcripts.db-wal', 50], ['logging-gaps.json', 5]] as const) writeFileSync(join(target, name), Buffer.alloc(n, 0x61))
    const link = join(root, 'linked')
    symlinkSync(target, link, 'junction')
    const dbPath = join(link, 'transcripts.db')
    for (const run of [() => closedIndexBytes(dbPath), () => deleteClosedIndex(dbPath)]) {
      const err = await run().then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(ClosedIndexError)
      expect((err as ClosedIndexError).reason).toBe('refused')
      expect((err as Error).message).not.toContain(root)
    }
    expect(readdirSync(target).sort()).toEqual(['logging-gaps.json', 'transcripts.db', 'transcripts.db-wal'])
  })

  // The folder itself is plain here; a link above it, or the home's own .claude being one, must not hide where it is.
  it('a folder under <home>/.claude is refused by its real path: through a link above it, and where .claude is itself a link', async () => {
    const home = join(root, 'home')
    const deps = { lstat, realpath: (p: string) => realpath(p), unlink, homedir: () => home }
    const refused = async (dbPath: string, real: string): Promise<void> => {
      await expect(closedIndexBytes(dbPath, deps)).rejects.toMatchObject({ reason: 'refused' })
      await expect(deleteClosedIndex(dbPath, deps)).rejects.toMatchObject({ reason: 'refused' })
      expect(readdirSync(real)).toEqual(['transcripts.db'])
    }
    const data = join(home, '.claude', 'data')
    mkdirSync(data, { recursive: true })
    writeFileSync(join(data, 'transcripts.db'), 'x')
    symlinkSync(home, join(root, 'alias'), 'junction')
    await refused(join(root, 'alias', '.claude', 'data', 'transcripts.db'), data)

    rmSync(join(home, '.claude'), { recursive: true })
    const other = join(root, 'dotfiles')
    mkdirSync(join(other, 'data'), { recursive: true })
    writeFileSync(join(other, 'data', 'transcripts.db'), 'x')
    symlinkSync(other, join(home, '.claude'), 'junction')
    await refused(join(other, 'data', 'transcripts.db'), join(other, 'data'))
  })
})
