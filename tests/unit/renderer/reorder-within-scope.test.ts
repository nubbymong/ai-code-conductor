// planning #542: drag to reorder inside one list of the sidebar (a group, a
// section's loose list, the unsectioned loose list).
//
// The store's flat array is the one source of order, and each list is that
// array filtered. reorderWithinScope permutes only the slots one scope's
// members hold, so every row outside the scope keeps its INDEX and no other
// list can change. The property test at the end proves that over random lists,
// scopes, drags and drop places; the cases above it pin the null cases the
// caller relies on to leave the store alone.

import { describe, it, expect } from 'vitest'
import {
  reorderWithinScope,
  neighbourInScope,
  moveWithinScope,
  scopeIndex,
  dropPlaceAt,
  nextDropMark,
  leaveDropMark,
  type DropPlace,
} from '../../../src/renderer/utils/reorderWithinScope'

const r = (id: string) => ({ id })
const ids = (xs: readonly { id: string }[] | null) => (xs ? xs.map((x) => x.id) : null)

// Group "home" holds h1..h3, group "work" holds w1..w2, two loose rows; the
// array interleaves them, as launches in any order do.
const list = [r('h1'), r('w1'), r('l1'), r('h2'), r('w2'), r('h3'), r('l2')]
const home = new Set(['h1', 'h2', 'h3'])
const work = new Set(['w1', 'w2'])

describe('reorderWithinScope: inside one scope', () => {
  it('drops a row above another of its group; only that group\'s slots change', () => {
    expect(ids(reorderWithinScope(list, home, 'h3', 'h1', 'before'))).toEqual(['h3', 'w1', 'l1', 'h1', 'w2', 'h2', 'l2'])
  })

  it('drops a row below another of its group', () => {
    expect(ids(reorderWithinScope(list, home, 'h1', 'h2', 'after'))).toEqual(['h2', 'w1', 'l1', 'h1', 'w2', 'h3', 'l2'])
  })

  it('with no place, takes the target\'s position: below it moving down, above it moving up', () => {
    expect(ids(reorderWithinScope(list, home, 'h1', 'h3'))).toEqual(['h2', 'w1', 'l1', 'h3', 'w2', 'h1', 'l2'])
    expect(ids(reorderWithinScope(list, home, 'h3', 'h1'))).toEqual(['h3', 'w1', 'l1', 'h1', 'w2', 'h2', 'l2'])
  })

  it('reorders the other group by its own drag, leaving the first alone', () => {
    expect(ids(reorderWithinScope(list, work, 'w2', 'w1', 'before'))).toEqual(['h1', 'w2', 'l1', 'h2', 'w1', 'h3', 'l2'])
  })

  it('keeps the very objects: a row is moved, never copied', () => {
    const next = reorderWithinScope(list, home, 'h3', 'h1', 'before')!
    expect(next[0]).toBe(list[5])
    expect(next[1]).toBe(list[1])
  })

  it('does not mutate the input', () => {
    const before = ids(list)
    reorderWithinScope(list, home, 'h3', 'h1', 'before')
    expect(ids(list)).toEqual(before)
  })
})

describe('reorderWithinScope: the drops it ignores (null, so the store is left alone)', () => {
  it('across scopes: the target is in another group', () => {
    expect(reorderWithinScope(list, home, 'h1', 'w1', 'before')).toBeNull()
    expect(reorderWithinScope(list, work, 'h1', 'w1', 'before')).toBeNull()
  })

  it('across scopes: a loose row onto a grouped one, and back', () => {
    const loose = new Set(['l1', 'l2'])
    expect(reorderWithinScope(list, loose, 'l1', 'h2', 'after')).toBeNull()
    expect(reorderWithinScope(list, home, 'l1', 'h2', 'after')).toBeNull()
  })

  it('a stale group id: the scope the drag started in no longer exists', () => {
    // The sidebar looks the drag's scope up by its key; a removed group gives
    // no scope at all.
    const scopes = scopeIndex([['group:home', ['h1', 'h2', 'h3']]])
    expect(scopes.idsOf.get('group:gone')).toBeUndefined()
    expect(reorderWithinScope(list, scopes.idsOf.get('group:gone'), 'h1', 'h2', 'after')).toBeNull()
  })

  it('a stale member: an id in the scope but not in the list holds no slot', () => {
    expect(reorderWithinScope(list, new Set(['h1', 'gone']), 'h1', 'gone', 'after')).toBeNull()
    expect(reorderWithinScope(list, new Set(['h1', 'gone']), 'gone', 'h1', 'before')).toBeNull()
  })

  it('a drop on itself', () => {
    expect(reorderWithinScope(list, home, 'h2', 'h2', 'before')).toBeNull()
    expect(reorderWithinScope(list, home, 'h2', 'h2', 'after')).toBeNull()
  })

  it('a drop that would change nothing: above the row below it, below the row above it', () => {
    expect(reorderWithinScope(list, home, 'h1', 'h2', 'before')).toBeNull()
    expect(reorderWithinScope(list, home, 'h2', 'h1', 'after')).toBeNull()
  })
})

describe('neighbourInScope and moveWithinScope (Alt+Up, Alt+Down)', () => {
  it('finds the next member of the scope in array order, skipping rows of other scopes', () => {
    expect(neighbourInScope(list, home, 'h2', -1)).toBe('h1')
    expect(neighbourInScope(list, home, 'h2', 1)).toBe('h3')
    expect(neighbourInScope(list, home, 'h1', -1)).toBeNull()
    expect(neighbourInScope(list, home, 'h3', 1)).toBeNull()
    expect(neighbourInScope(list, home, 'w1', 1)).toBeNull()
    expect(neighbourInScope(list, undefined, 'h1', 1)).toBeNull()
  })

  it('moves one place up and one place down inside the group', () => {
    expect(ids(moveWithinScope(list, home, 'h2', -1))).toEqual(['h2', 'w1', 'l1', 'h1', 'w2', 'h3', 'l2'])
    expect(ids(moveWithinScope(list, home, 'h2', 1))).toEqual(['h1', 'w1', 'l1', 'h3', 'w2', 'h2', 'l2'])
  })

  it('does nothing at either end of the group', () => {
    expect(moveWithinScope(list, home, 'h1', -1)).toBeNull()
    expect(moveWithinScope(list, home, 'h3', 1)).toBeNull()
  })
})

describe('scopeIndex', () => {
  it('maps each drawn row to its list, and each list to its rows', () => {
    const s = scopeIndex([['group:home', ['h1', 'h2']], ['loose', ['l1']], ['group:empty', []]])
    expect(s.keyOf.get('h2')).toBe('group:home')
    expect(s.keyOf.get('l1')).toBe('loose')
    expect([...s.idsOf.get('group:home')!]).toEqual(['h1', 'h2'])
    // An empty list is no scope.
    expect(s.idsOf.has('group:empty')).toBe(false)
    // A row not drawn has no scope.
    expect(s.keyOf.get('w1')).toBeUndefined()
  })

  it('a row listed twice keeps its first scope only', () => {
    const s = scopeIndex([['a', ['x']], ['b', ['x', 'y']]])
    expect(s.keyOf.get('x')).toBe('a')
    expect([...s.idsOf.get('b')!]).toEqual(['y'])
  })
})

describe('dropPlaceAt', () => {
  it('the top half of the row drops above it, the bottom half below', () => {
    expect(dropPlaceAt(10, { top: 0, height: 40 })).toBe('before')
    expect(dropPlaceAt(19.9, { top: 0, height: 40 })).toBe('before')
    expect(dropPlaceAt(20, { top: 0, height: 40 })).toBe('after')
    expect(dropPlaceAt(139, { top: 100, height: 40 })).toBe('after')
  })
})

// ---------------------------------------------------------------------------
// The property test: for random lists and scopes, no row outside the scope
// changes index. Seeded, so a failure names a case that can be run again.

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('reorderWithinScope: property', () => {
  it('over 5000 random cases: rows outside the scope keep their index; the scope is a permutation with only the dragged row moved', () => {
    const rand = mulberry32(542)
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]
    let moved = 0
    for (let n = 0; n < 5000; n++) {
      const size = 1 + Math.floor(rand() * 14)
      const rows = Array.from({ length: size }, (_, i) => r(`r${n}-${i}`))
      // Each row in one of up to four scopes; some scope ids are stale (not in
      // the list) and some drags name an id that is not in the list at all.
      const scopeCount = 1 + Math.floor(rand() * 4)
      const scopeOf = rows.map(() => Math.floor(rand() * scopeCount))
      const scopeNo = Math.floor(rand() * scopeCount)
      const scope = new Set(rows.filter((_, i) => scopeOf[i] === scopeNo).map((x) => x.id))
      if (rand() < 0.2) scope.add(`stale-${n}`)
      // Most drags stay inside the scope (the case that moves rows); the rest
      // name any id, a stale one included (the cases that must be refused).
      const anyIds = [...rows.map((x) => x.id), `stale-${n}`]
      const members = rows.filter((x) => scope.has(x.id)).map((x) => x.id)
      const pool = members.length >= 2 && rand() < 0.6 ? members : anyIds
      const dragId = pick(pool)
      const targetId = pick(pool)
      const place: DropPlace | undefined = pick(['before', 'after', undefined] as const)
      const label = `case ${n}: [${ids(rows)}] scope {${[...scope]}} ${dragId} ${place ?? 'slot'} ${targetId}`

      const next = reorderWithinScope(rows, scope, dragId, targetId, place)
      if (next === null) continue
      moved++
      // Never a no-op result: null is how "nothing would change" is said.
      expect(ids(next), label).not.toEqual(ids(rows))
      expect(next.length, label).toBe(rows.length)
      // 1. Every row outside the scope keeps its index (the same object).
      rows.forEach((row, i) => { if (!scope.has(row.id)) expect(next[i], label).toBe(row) })
      // 2. The scope's slots hold exactly the scope's rows: a permutation.
      const slotsBefore = rows.filter((x) => scope.has(x.id)).map((x) => x.id).sort()
      const slotsAfter = next.filter((x) => scope.has(x.id)).map((x) => x.id).sort()
      expect(slotsAfter, label).toEqual(slotsBefore)
      // 3. Only the dragged row moved: the other members keep their order.
      const othersBefore = rows.filter((x) => scope.has(x.id) && x.id !== dragId).map((x) => x.id)
      const othersAfter = next.filter((x) => scope.has(x.id) && x.id !== dragId).map((x) => x.id)
      expect(othersAfter, label).toEqual(othersBefore)
      // 4. The dragged row sits next to the target on the side asked for.
      const order = next.filter((x) => scope.has(x.id)).map((x) => x.id)
      const d = order.indexOf(dragId)
      const t = order.indexOf(targetId)
      const before = rows.filter((x) => scope.has(x.id)).map((x) => x.id)
      const side = place ?? (before.indexOf(dragId) < before.indexOf(targetId) ? 'after' : 'before')
      expect(d, label).toBe(side === 'before' ? t - 1 : t + 1)
    }
    // The generator must reach the interesting branch often, or the property
    // proves nothing.
    expect(moved).toBeGreaterThan(1500)
  })

  it('over 2000 random cases: moveWithinScope keeps every row outside the scope at its index', () => {
    const rand = mulberry32(543)
    let moved = 0
    for (let n = 0; n < 2000; n++) {
      const size = 1 + Math.floor(rand() * 12)
      const rows = Array.from({ length: size }, (_, i) => r(`m${n}-${i}`))
      const scope = new Set(rows.filter(() => rand() < 0.5).map((x) => x.id))
      const id = rows[Math.floor(rand() * rows.length)].id
      const step = rand() < 0.5 ? -1 : 1
      const next = moveWithinScope(rows, scope, id, step)
      if (!next) continue
      moved++
      rows.forEach((row, i) => { if (!scope.has(row.id)) expect(next[i]).toBe(row) })
      const before = rows.filter((x) => scope.has(x.id)).map((x) => x.id)
      const after = next.filter((x) => scope.has(x.id)).map((x) => x.id)
      expect(after.indexOf(id)).toBe(before.indexOf(id) + step)
    }
    expect(moved).toBeGreaterThan(300)
  })
})

describe('nextDropMark (the drop line, planning #542)', () => {
  it('puts the line on the row and side a drop would land on', () => {
    expect(nextDropMark(null, 'a', 'before')).toEqual({ id: 'a', place: 'before' })
    expect(nextDropMark({ id: 'a', place: 'before' }, 'a', 'after')).toEqual({ id: 'a', place: 'after' })
    expect(nextDropMark({ id: 'a', place: 'before' }, 'b', 'after')).toEqual({ id: 'b', place: 'after' })
  })

  it('gives back the same mark when nothing changed, so a dragover redraws nothing', () => {
    const mark = { id: 'a', place: 'after' as const }
    expect(nextDropMark(mark, 'a', 'after')).toBe(mark)
  })

  it('a row under the pointer that takes no drop clears the line, wherever it was', () => {
    const mark = { id: 'b', place: 'after' as const }
    expect(nextDropMark(mark, 'b', null)).toBeNull()
    expect(nextDropMark(mark, 'a', null)).toBeNull()
    expect(nextDropMark(null, 'a', null)).toBeNull()
  })

  it('leaving a row clears the line only when it is on that row', () => {
    const mark = { id: 'b', place: 'after' as const }
    expect(leaveDropMark(mark, 'b')).toBeNull()
    expect(leaveDropMark(mark, 'a')).toBe(mark)
    expect(leaveDropMark(null, 'a')).toBeNull()
  })
})
