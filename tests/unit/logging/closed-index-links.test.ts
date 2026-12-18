// HOST QUARANTINE: plants a real directory junction (a symlink off Windows) in a temp folder to prove a linked data folder is refused and never followed. [CI] [VM] only -- never run on the owner's machine.
/**
 * LOGSDEL40: the one closed-index test that needs a REAL link. A data folder that is a junction (or a symlink off
 * Windows) is refused by Size and by Delete all, and what it points to is never touched. The injected-lstat cases
 * (a link or a hard link at a name, a link as the folder) are in closed-index.test.ts, which plants nothing and
 * runs anywhere; this one proves that what Node's lstat says of a real junction on this system is what the check reads.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readdirSync } from 'fs'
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
})
