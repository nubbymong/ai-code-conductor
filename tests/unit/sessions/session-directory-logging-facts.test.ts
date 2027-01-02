/**
 * S2.7, second part: the two logging facts of a tab in the session directory,
 * on their own. The indexed run (what the logging switches stop) and the
 * not-indexed mark (a run the switches and rules leave out) are the tab's:
 * kept across its runs, its kill and its Restart, each let go of only when
 * written so; the indexed runs are listed in the order each was first held,
 * as the map they replace iterated. A record holding either is kept.
 *
 * What pty-manager.ts does with them (the kill, the session's end, a switch
 * turned off) is pinned by tests/unit/sessions/claude-facts-pins.test.ts.
 */
import { describe, expect, it } from 'vitest'
import * as dir from '../../../src/main/sessions/session-directory'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers'

let n = 0
const fresh = (): string => `logfacts-${++n}`
const proc = (pid: number) => ({ pid }) as never
const fields = (pid: number) => ({ ptyProcess: proc(pid), window: {} as never, agent: null, appStartedCli: false })
const P = DEFAULT_PROVIDER_ID
const Q = PROVIDER_IDS.find((id) => id !== P) ?? P
const only = (ids: string[]): string[] => dir.indexedSessions().map(([id]) => id).filter((id) => ids.includes(id))

describe('the indexed run', () => {
  it('is the tab\'s fact as written; let go of, it is none', () => {
    const id = fresh()
    expect(dir.indexedOf(id)).toBeNull()
    dir.setIndexed(id, { configId: 'cfg', provider: P })
    expect(dir.indexedOf(id)).toEqual({ configId: 'cfg', provider: P })
    dir.setIndexed(id, { provider: Q })
    expect(dir.indexedOf(id), 'written again: the newer fact').toEqual({ provider: Q })
    dir.setIndexed(id, null)
    expect(dir.indexedOf(id)).toBeNull()
  })

  it('is listed in the order each tab was first indexed: written again it keeps its place, let go of and written again it is last', () => {
    const [a, b, c] = [fresh(), fresh(), fresh()]
    for (const id of [a, b, c]) dir.setIndexed(id, { provider: P })
    dir.setIndexed(a, { provider: Q })
    expect(only([a, b, c])).toEqual([a, b, c])
    expect(dir.indexedSessions().find(([id]) => id === a)?.[1]).toEqual({ provider: Q })
    dir.setIndexed(a, null)
    dir.setIndexed(a, { provider: P })
    expect(only([a, b, c])).toEqual([b, c, a])
    for (const id of [a, b, c]) dir.setIndexed(id, null)
    expect(only([a, b, c])).toEqual([])
  })

  it('outlives its run\'s kill and a Restart: the run is not the fact\'s', () => {
    const id = fresh()
    dir.adoptRun(id, fields(1))
    dir.setIndexed(id, { provider: P })
    dir.dropRun(id, 'ending')
    expect(dir.indexedOf(id)).toEqual({ provider: P })
    dir.adoptRun(id, fields(2))
    expect(dir.indexedOf(id)).toEqual({ provider: P })
    dir.dropRun(id, 'ended')
    expect(dir.indexedOf(id), 'the session\'s end row lets go of it, not the run\'s drop').toEqual({ provider: P })
    dir.setIndexed(id, null)
  })
})

describe('the not-indexed mark', () => {
  it('is the tab\'s fact as written; let go of, it is none; held with no run', () => {
    const id = fresh()
    expect(dir.notIndexedOf(id)).toBeNull()
    dir.setNotIndexed(id, { since: 5, provider: P })
    expect(dir.notIndexedOf(id)).toEqual({ since: 5, provider: P })
    expect(dir.currentRun(id)).toBeNull()
    dir.setNotIndexed(id, { since: 9, provider: Q })
    expect(dir.notIndexedOf(id)).toEqual({ since: 9, provider: Q })
    dir.setNotIndexed(id, null)
    expect(dir.notIndexedOf(id)).toBeNull()
  })

  it('outlives a Restart\'s adoption and an old run\'s end: only a write lets it go', () => {
    const id = fresh()
    const old = dir.adoptRun(id, fields(3))
    dir.setNotIndexed(id, { since: 1, provider: P })
    dir.adoptRun(id, fields(4))
    dir.runGone(old)
    expect(dir.notIndexedOf(id)).toEqual({ since: 1, provider: P })
    dir.dropRun(id, 'ended')
    dir.setNotIndexed(id, null)
    expect(dir.session(id)).toBeUndefined()
  })
})

describe('the record', () => {
  it('is kept while either fact is held, and goes with the last', () => {
    const id = fresh()
    dir.setIndexed(id, { provider: P })
    const record = dir.session(id)
    expect(record).toBeDefined()
    dir.setNotIndexed(id, { since: 2, provider: P })
    dir.setIndexed(id, null)
    expect(dir.session(id), 'the mark keeps it').toBe(record)
    expect(dir.isLive(id)).toBe(false)
    dir.setNotIndexed(id, null)
    expect(dir.session(id)).toBeUndefined()
  })

  it('a fact let go of on a tab with no record makes none', () => {
    const id = fresh()
    dir.setIndexed(id, null)
    dir.setNotIndexed(id, null)
    expect(dir.session(id)).toBeUndefined()
    expect(dir.indexedSessions().some(([held]) => held === id)).toBe(false)
  })
})
