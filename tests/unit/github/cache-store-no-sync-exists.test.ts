/**
 * github-cache.json is saved without a synchronous existence check (FRZ40 pull request 2,
 * 2.1.3-beta.40): CacheStore.save and writeUnlocked asked `existsSync` before choosing between a copy
 * over the file and a rename, a stat on the main thread at every save of the sync. They ask the file
 * system asynchronously now, with the same answers (any error is "not there").
 *
 * `node:fs` is wrapped to count existsSync and statSync calls; the files are real, in a temp folder.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ sync: [] as string[] }))

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const wrapped = {
    ...real,
    existsSync: (...a: Parameters<typeof real.existsSync>) => { h.sync.push('existsSync'); return real.existsSync(...a) },
    statSync: (...a: Parameters<typeof real.statSync>) => { h.sync.push('statSync'); return (real.statSync as (...x: unknown[]) => unknown)(...a) },
  }
  return { ...wrapped, default: wrapped }
})

import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { CacheStore } from '../../../src/main/github/cache/cache-store'

let tmp = ''
beforeEach(async () => {
  h.sync = []
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ghcache-async-'))
})

describe('CacheStore makes no synchronous existence check', () => {
  it('a first save (a rename) and a second (a copy over the file) ask nothing on the main thread, and land whole', async () => {
    const store = new CacheStore(tmp)
    const c = await store.load()
    c.repos['a/b'] = { etags: {}, lastSynced: 1, accessedAt: 1 }
    c.lru = ['a/b']
    await store.save(c)
    c.repos['a/c'] = { etags: {}, lastSynced: 2, accessedAt: 2 }
    c.lru.push('a/c')
    await store.save(c)
    const back = await store.load()
    expect(Object.keys(back.repos).sort()).toEqual(['a/b', 'a/c'])
    expect(h.sync).toEqual([])
    // No staging file is left behind.
    expect((await fs.readdir(tmp)).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('a folder that is not there is the save\'s own error, as before (any stat error reads as "not there", then the rename fails)', async () => {
    const store = new CacheStore(path.join(tmp, 'gone', 'deeper'))
    const c = await store.load()
    await expect(store.save(c)).rejects.toThrow()
    expect(h.sync).toEqual([])
  })
})
