// HOST QUARANTINE: this suite writes a temp directory and plants junctions or
// symbolic links in it. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// 2.1.3-beta.43 (SWEP43): removing left files never goes through a link: not a link in its folder, not a folder that is one, and
// a folder that is a link is not removed (leftover-files.test.ts has the other rules).
import { describe, it, expect, afterAll, vi } from 'vitest'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { removeEmptyFolder, removeLeftoverFiles } from '../../../src/main/leftover-files'

const DAY = 86_400_000
const RULE = { name: /^left-\d+\.tmp$/, olderThanMs: DAY }
const made: string[] = []
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

describe('removing left files never goes through a link', () => {
  it('a link in the folder stays and its target is kept; a folder that is a link is left alone', async () => {
    const base = mkdtempSync(join(tmpdir(), 'leftover-links-'))
    made.push(base)
    const own = join(base, 'own')
    const outside = join(base, 'outside')
    const empty = join(base, 'empty')
    for (const d of [own, outside, empty]) mkdirSync(d)
    writeFileSync(join(outside, 'left-1.tmp'), 'theirs')
    symlinkSync(outside, join(own, 'left-2.tmp'), 'junction')

    expect(await removeLeftoverFiles(own, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 0, failed: 0 })
    expect(readdirSync(own)).toEqual(['left-2.tmp'])
    expect(readdirSync(outside)).toEqual(['left-1.tmp'])

    const linked = join(base, 'linked')
    symlinkSync(outside, linked, 'junction')
    expect(await removeLeftoverFiles(linked, [RULE], Date.now() + 2 * DAY)).toEqual({ removed: 0, failed: 0 })
    expect(readdirSync(outside)).toEqual(['left-1.tmp'])

    const emptyLink = join(base, 'empty-link')
    symlinkSync(empty, emptyLink, 'junction')
    expect(await removeEmptyFolder(emptyLink)).toBe('kept')
    expect(lstatSync(emptyLink).isSymbolicLink()).toBe(true)
  })
})
