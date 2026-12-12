/**
 * S2.7 (plan section S2.7): the session directory's run part and tab slot, on
 * their own. A run's provider part is made by its spawn before the adoption
 * and placed at it; a release by the tab's id reaches it while its end is
 * walked; the tab's slot keeps each provider's bounded tab facts, each fact
 * in its own order, through the tab's runs, its kill and its close, and a
 * record holding only them is kept and never live. The door that replaces the
 * process comparisons answers whether a process is its tab's current run.
 */
import { describe, expect, it } from 'vitest'
import * as dir from '../../../src/main/sessions/session-directory'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
let n = 0
const fresh = (): string => `part-test-${++n}`
const proc = (pid: number) => ({ pid }) as never
const win = {} as never
const fields = (p: object) => ({ ptyProcess: p as never, window: win, agent: null, appStartedCli: false })

describe('the run\'s provider part', () => {
  it('made by the spawn under way, held by its record, placed on the run at the adoption, the run\'s from then on', () => {
    const id = fresh()
    const part = { mine: true }
    expect(dir.spawnPartOf(id, SECOND, () => part)).toBe(part)
    expect(dir.spawnPartOf(id, SECOND, () => ({ another: true })), 'made once').toBe(part)
    expect(dir.spawnPartOf(id, DEFAULT_PROVIDER_ID, () => ({})), 'one part a spawn: another provider\'s gets none').toBeUndefined()
    expect(dir.session(id), 'a spawn part keeps its record').toBeDefined()
    expect(dir.partOf(id)).toEqual({ id: SECOND, part })
    const run = dir.adoptRun(id, fields(proc(1)))
    expect(run.provider).toEqual({ id: SECOND, part })
    expect(dir.partOf(id)?.part).toBe(part)
    const next = dir.adoptRun(id, fields(proc(2)))
    expect(next.provider, 'a run its spawn made no part for carries none').toBeNull()
    expect(run.provider?.part, 'the replaced run keeps its own').toBe(part)
    dir.dropRun(id, 'ended')
    dir.runGone(run)
  })

  it('a spawn that fails before its adoption drops its part with its claims; the record goes when nothing else holds it', () => {
    const id = fresh()
    dir.spawnSeq(id)
    dir.spawnPartOf(id, SECOND, () => ({}))
    dir.dropSpawnClaims(id)
    expect(dir.partOf(id)).toBeNull()
    expect(dir.session(id)).toBeUndefined()
  })

  // Review round 1 (NIT): the part is let go of with the spawn's claims, under the same rule: a spawn that deferred
  // itself (a pending start holds its identity) keeps both, and the record is let go of last, once nothing is left.
  it('a spawn that deferred itself keeps its part with its claims; once its start is gone, both go and so does the record', () => {
    const id = fresh()
    const part = {}
    const seq = dir.spawnSeq(id)
    dir.setPendingStart(id, { seq, cancel: () => {}, window: win, agent: SECOND })
    dir.spawnPartOf(id, SECOND, () => part)
    dir.dropSpawnClaims(id)
    expect(dir.partOf(id)?.part, 'kept with the deferred spawn\'s identity').toBe(part)
    expect(dir.spawnSeq(id), 'its identity kept').toBe(seq)
    dir.clearPendingStart(id)
    dir.dropSpawnClaims(id)
    expect(dir.partOf(id)).toBeNull()
    expect(dir.session(id), 'nothing left: the record goes').toBeUndefined()
  })

  it('a release by the tab\'s id reaches the part of the run whose end is walked, after the run was dropped', () => {
    const id = fresh()
    const part = {}
    dir.spawnPartOf(id, SECOND, () => part)
    const run = dir.adoptRun(id, fields(proc(3)))
    dir.walkingEnd(run, () => {
      dir.dropRun(id, 'ended')
      expect(dir.currentRun(id)).toBeNull()
      expect(dir.partOf(id)?.part, 'the walked run\'s').toBe(part)
    })
    expect(dir.partOf(id), 'once the walk returned, none').toBeNull()
    expect(dir.walkingEnd(null, () => 7), 'a walk answers its walk\'s answer').toBe(7)
  })

  it('every current run\'s part of a provider, then every spawn under way\'s; and the parts a tab\'s runs still carry', () => {
    const a = fresh(); const b = fresh(); const c = fresh()
    const pa = { a: 1 }; const pb = { b: 1 }; const pc = { c: 1 }
    dir.spawnPartOf(a, SECOND, () => pa); dir.adoptRun(a, fields(proc(4)))
    dir.spawnPartOf(b, DEFAULT_PROVIDER_ID, () => pb); dir.adoptRun(b, fields(proc(5)))
    dir.spawnPartOf(c, SECOND, () => pc)
    const mine = dir.partsOf(SECOND).filter(([id]) => [a, b, c].includes(id))
    expect(mine).toEqual([[a, pa], [c, pc]])
    const killed = dir.currentRun(a)!
    dir.dropRun(a, 'ending')
    expect(dir.tabPartsOf(a, SECOND), 'an ending run\'s part until its exit is walked').toEqual([pa])
    dir.runGone(killed)
    expect(dir.tabPartsOf(a, SECOND)).toEqual([])
    dir.dropRun(b, 'ended')
    dir.dropSpawnClaims(c)
  })
})

describe('the door: is this process its tab\'s current run', () => {
  it('false before its adoption, true after, false once it is ending, false for another tab', () => {
    const id = fresh()
    const p = proc(6)
    dir.processEnd(p)
    expect(dir.isCurrentProcess(id, p), 'before its adoption').toBe(false)
    const run = dir.adoptRun(id, fields(p))
    expect(dir.isCurrentProcess(id, p)).toBe(true)
    expect(dir.isCurrentProcess(fresh(), p), 'another tab\'s id').toBe(false)
    const other = fresh()
    const q = proc(7)
    dir.adoptRun(other, fields(q))
    expect(dir.isCurrentProcess(id, q), 'another tab\'s process').toBe(false)
    dir.dropRun(id, 'ending')
    expect(dir.isCurrentProcess(id, p), 'ending').toBe(false)
    dir.runGone(run)
    dir.dropRun(other, 'ended')
  })
})

describe('the tab\'s slot: bounded tab facts, one slot per provider', () => {
  it('kept through the runs, the kill and the close; a record holding only them is kept, never live', () => {
    const id = fresh()
    dir.setTabFact(id, SECOND, 'kept', { v: 1 }, 3)
    expect(dir.session(id), 'a tab fact keeps its record').toBeDefined()
    expect(dir.isLive(id)).toBe(false)
    expect(dir.isLiveOrStarting(id)).toBe(false)
    expect(dir.runningIds()).not.toContain(id)
    const run = dir.adoptRun(id, fields(proc(8)))
    dir.dropRun(id, 'ending')
    dir.runGone(run)
    dir.openScopes(id, () => ({ add: () => true, take: () => true, held: () => [], release: () => {} }))
    dir.releaseSessionScope(id)
    dir.releaseTabScope(id)
    expect(dir.tabFact(id, SECOND, 'kept')).toEqual({ v: 1 })
    dir.dropTabFact(id, SECOND, 'kept')
    expect(dir.tabFact(id, SECOND, 'kept')).toBeUndefined()
    expect(dir.session(id), 'its last fact let go: the record goes').toBeUndefined()
  })

  it('one slot per provider: another provider\'s fact of the same name is its own', () => {
    const id = fresh()
    dir.setTabFact(id, SECOND, 'kept', 'second', 3)
    dir.setTabFact(id, DEFAULT_PROVIDER_ID, 'kept', 'default', 3)
    expect([dir.tabFact(id, SECOND, 'kept'), dir.tabFact(id, DEFAULT_PROVIDER_ID, 'kept')]).toEqual(['second', 'default'])
    dir.dropTabFact(id, DEFAULT_PROVIDER_ID, 'kept')
    expect(dir.tabFact(id, SECOND, 'kept')).toBe('second')
    dir.dropTabFact(id, SECOND, 'kept')
    expect(dir.session(id)).toBeUndefined()
  })

  it('a take reads and lets go of the fact, its place in the order too, and leaves the record to the spawn that holds it; a drop settles the record', () => {
    const id = fresh()
    const fact = `take-${id}`
    dir.setTabFact(id, SECOND, fact, { v: 2 }, 3)
    expect(dir.takeTabFact(id, SECOND, fact)).toEqual({ v: 2 })
    expect(dir.tabFact(id, SECOND, fact)).toBeUndefined()
    expect(dir.tabFacts(SECOND, fact)).toEqual([])
    expect(dir.session(id), 'not settled by the take').toBeDefined()
    expect(dir.takeTabFact(id, SECOND, fact), 'taken once').toBeUndefined()
    dir.setTabFact(id, SECOND, fact, 'again', 3)
    dir.dropTabFact(id, SECOND, fact)
    expect(dir.tabFacts(SECOND, fact)).toEqual([])
    expect(dir.session(id), 'a drop of the last fact settles the record').toBeUndefined()
  })

  it('past its bound the oldest goes; set again, a tab is the newest; each fact\'s order is its own', () => {
    const fact = `bound-${fresh()}`
    const other = `${fact}-other`
    const ids = [fresh(), fresh(), fresh()]
    for (const id of ids) dir.setTabFact(id, SECOND, fact, id, 3)
    for (const id of [...ids].reverse()) dir.setTabFact(id, SECOND, other, id, 3)
    dir.setTabFact(ids[0], SECOND, fact, 'again', 3)
    const extra = fresh()
    dir.setTabFact(extra, SECOND, fact, extra, 3)
    dir.setTabFact(extra, SECOND, other, extra, 3)
    expect(dir.tabFacts(SECOND, fact).map(([id]) => id), 'the oldest of the first went; the one set again is kept').toEqual([ids[2], ids[0], extra])
    expect(dir.tabFact(ids[0], SECOND, fact)).toBe('again')
    expect(dir.tabFacts(SECOND, other).map(([id]) => id), 'the other fact\'s oldest went').toEqual([ids[1], ids[0], extra])
    expect(dir.tabFact(ids[1], SECOND, fact)).toBeUndefined()
    expect(dir.session(ids[1]), 'still holds its other fact').toBeDefined()
    for (const id of [...ids, extra]) { dir.dropTabFact(id, SECOND, fact); dir.dropTabFact(id, SECOND, other) }
    for (const id of [...ids, extra]) expect(dir.session(id)).toBeUndefined()
  })
})
