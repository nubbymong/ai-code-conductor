// 2.1.3-beta.43 (SWEP43): the one module that removes left files. It removes, so each rule has its own case, on a real folder:
// by the whole name, once old enough, in that folder only. Links have their own file (leftover-files-links.test.ts).
import { describe, it, expect, afterAll, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const h = vi.hoisted(() => ({ refuse: '' }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  const unlink = async (p: string): Promise<void> => {
    if (h.refuse && String(p).endsWith(h.refuse)) throw Object.assign(new Error('refused'), { code: 'EPERM' })
    await real.unlink(p)
  }
  return { ...real, unlink, default: { ...real, unlink } }
})

import { removeEmptyFolder, removeLeftoverFiles } from '../../../src/main/leftover-files'

const DAY = 86_400_000
const RULE = { name: /^left-\d+\.tmp$/, olderThanMs: DAY }
const made: string[] = []
const folder = (): string => { const d = mkdtempSync(join(tmpdir(), 'leftover-')); made.push(d); return d }
const put = (dir: string, name: string): string => { const f = join(dir, name); writeFileSync(f, 'x'); return f }
const names = (dir: string): string[] => readdirSync(dir).sort()
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

describe('removing left files', () => {
  it('a file of the name goes once it is older than the age, and is counted', async () => {
    const dir = folder()
    put(dir, 'left-1.tmp')
    put(dir, 'left-2.tmp')
    expect(await removeLeftoverFiles(dir, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 2, failed: 0 })
    expect(names(dir)).toEqual([])
  })

  it('a younger one stays, and one written again after it was made counts from that writing', async () => {
    const dir = folder()
    put(dir, 'left-1.tmp')
    expect(await removeLeftoverFiles(dir, [RULE], Date.now() + DAY / 2)).toEqual({ removed: 0, failed: 0 })
    const later = new Date(Date.now() + 3 * DAY)
    utimesSync(join(dir, 'left-1.tmp'), later, later)
    expect(await removeLeftoverFiles(dir, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 0, failed: 0 })
    expect(names(dir)).toEqual(['left-1.tmp'])
  })

  // A file can be made now and carry an old time of writing (a copy that keeps its times): the newer of the two is its age.
  // Not on macOS, which moves the time of creation back with the time of writing, so the case cannot be made there.
  it.skipIf(process.platform === 'darwin')('a file made now whose time of writing is forty days back stays', async () => {
    const dir = folder()
    const long = new Date(Date.now() - 40 * DAY)
    utimesSync(put(dir, 'left-1.tmp'), long, long)
    expect(await removeLeftoverFiles(dir, [RULE], Date.now())).toEqual({ removed: 0, failed: 0 })
    expect(names(dir)).toEqual(['left-1.tmp'])
  })

  it('every other name stays: only the whole name counts', async () => {
    const dir = folder()
    const others = ['left-1.tmp.bak', 'xleft-1.tmp', 'left-.tmp', 'LEFT-1.TMP', 'notes.txt'].sort()
    for (const n of others) put(dir, n)
    await removeLeftoverFiles(dir, [RULE], Date.now() + 2 * DAY)
    expect(names(dir)).toEqual(others)
  })

  it('a folder of that name stays, and nothing below the folder is removed', async () => {
    const dir = folder()
    mkdirSync(join(dir, 'left-3.tmp'))
    put(join(dir, 'left-3.tmp'), 'left-4.tmp')
    mkdirSync(join(dir, 'sub'))
    put(join(dir, 'sub'), 'left-5.tmp')
    expect(await removeLeftoverFiles(dir, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 0, failed: 0 })
    expect(existsSync(join(dir, 'left-3.tmp', 'left-4.tmp'))).toBe(true)
    expect(existsSync(join(dir, 'sub', 'left-5.tmp'))).toBe(true)
  })

  it('a rule can take the time from the name; a name that states none is never old', async () => {
    const dir = folder()
    const now = Date.now()
    const rule = { name: /^set-(\d+|none)$/, olderThanMs: DAY, leftAt: (n: string): number | null => (n === 'set-none' ? null : Number(n.slice(4))) }
    put(dir, `set-${now - 2 * DAY}`)
    put(dir, `set-${now - DAY / 2}`)
    put(dir, `set-${now + 2 * DAY}`)
    put(dir, 'set-none')
    expect(await removeLeftoverFiles(dir, [rule], now)).toEqual({ removed: 1, failed: 0 })
    expect(names(dir)).toEqual([`set-${now - DAY / 2}`, `set-${now + 2 * DAY}`, 'set-none'].sort())
  })

  it('a folder that is not there, or is a file, is nothing', async () => {
    const dir = folder()
    expect(await removeLeftoverFiles(join(dir, 'absent'), [RULE])).toEqual({ removed: 0, failed: 0 })
    expect(await removeLeftoverFiles(put(dir, 'left-1.tmp'), [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 0, failed: 0 })
    expect(names(dir)).toEqual(['left-1.tmp'])
  })

  it('a file that cannot be removed is counted, and the others still go', async () => {
    const dir = folder()
    put(dir, 'left-1.tmp')
    put(dir, 'left-2.tmp')
    h.refuse = 'left-1.tmp'
    try {
      expect(await removeLeftoverFiles(dir, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 1, failed: 1 })
    } finally { h.refuse = '' }
    expect(names(dir)).toEqual(['left-1.tmp'])
  })

  it('a folder goes only when it is empty', async () => {
    const dir = folder()
    mkdirSync(join(dir, 'empty'))
    mkdirSync(join(dir, 'kept'))
    put(join(dir, 'kept'), 'mine.md')
    expect(await removeEmptyFolder(join(dir, 'empty'))).toBe('removed')
    expect(await removeEmptyFolder(join(dir, 'kept'))).toBe('kept')
    expect(await removeEmptyFolder(join(dir, 'absent'))).toBe('kept')
    expect(await removeEmptyFolder(put(dir, 'a-file'))).toBe('kept')
    expect(names(dir)).toEqual(['a-file', 'kept'])
    expect(existsSync(join(dir, 'kept', 'mine.md'))).toBe(true)
  })
})
