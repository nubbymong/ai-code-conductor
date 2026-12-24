/**
 * The update dialog's question to main and main's answer
 * (src/shared/update-keep.ts). Each side reads the other's message through
 * these parsers: main never trusts the renderer's lists, and the renderer
 * never shows a count that is not a whole number.
 */
import { describe, it, expect } from 'vitest'
import { NOTHING_KEPT, UPDATE_KEEP_MAX_TABS, updateKeepCountsFrom, updateKeepTabsFrom, updateKeptFrom } from '../../../src/shared/update-keep'

const A = 'abcdef0123456789abcdef01'
const B = 'abcdef0123456789abcdef02'
const C = 'abcdef0123456789abcdef03'

describe("updateKeepTabsFrom: main's read of the renderer's question", () => {
  it('keeps the two id lists, each id once', () => {
    expect(updateKeepTabsFrom({ agents: [A, B, A], terminals: [C, C] })).toEqual({ agents: [A, B], terminals: [C] })
  })

  it('an id named as both kinds is read as an agent session only', () => {
    expect(updateKeepTabsFrom({ agents: [A], terminals: [A, B] })).toEqual({ agents: [A], terminals: [B] })
  })

  it('drops anything that is not a tab id: a path, an empty or too long string, a number, an object', () => {
    const odd = ['C:\\Users\\someone', '../x', '', 'x'.repeat(129), 7, { id: A }, null, `${A} `]
    expect(updateKeepTabsFrom({ agents: [...odd, A], terminals: odd })).toEqual({ agents: [A], terminals: [] })
  })

  it('a question that is not two lists is a question about no tab', () => {
    for (const raw of [undefined, null, 'x', 5, [], [A], { agents: A }, { agents: { 0: A } }, { terminals: 'abc' }]) {
      expect(updateKeepTabsFrom(raw), JSON.stringify(raw)).toEqual({ agents: [], terminals: [] })
    }
  })

  it(`reads at most ${UPDATE_KEEP_MAX_TABS} ids of each kind`, () => {
    const many = Array.from({ length: UPDATE_KEEP_MAX_TABS + 40 }, (_, i) => `tab-${i}`)
    const read = updateKeepTabsFrom({ agents: many, terminals: many.map((id) => `t${id}`) })
    expect(read.agents).toHaveLength(UPDATE_KEEP_MAX_TABS)
    expect(read.terminals).toHaveLength(UPDATE_KEEP_MAX_TABS)
  })
})

describe("updateKeepCountsFrom: the renderer's read of main's answer", () => {
  it('two whole numbers of 0 or more, and nothing else is passed on', () => {
    expect(updateKeepCountsFrom({ agents: 4, terminals: 0, ids: [A] })).toEqual({ agents: 4, terminals: 0 })
  })

  it('anything else is null (the dialog then says nothing is kept)', () => {
    for (const raw of [undefined, null, 3, 'x', {}, { agents: 1 }, { agents: -1, terminals: 0 }, { agents: 1.5, terminals: 0 }, { agents: '2', terminals: 0 }, { agents: Number.NaN, terminals: 0 }]) {
      expect(updateKeepCountsFrom(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('NOTHING_KEPT is none of either, and cannot be changed', () => {
    expect(NOTHING_KEPT).toEqual({ agents: 0, terminals: 0 })
    expect(Object.isFrozen(NOTHING_KEPT)).toBe(true)
  })
})

describe('updateKeptFrom: the ids main answers, read against what was asked (2.1.3-beta.43, FLT43 PR 7)', () => {
  const asked = { agents: [A, B], terminals: [C] }
  const read = (raw: unknown): string[] => [...updateKeptFrom(raw, asked)].sort()

  it('the ids of the answer, each under the kind it was asked as', () => {
    expect(read({ agents: [A], terminals: [C] })).toEqual([A, C])
    expect(read({ agents: [B, A, B], terminals: [] })).toEqual([A, B])
  })

  it('an id that was not asked is dropped, and so is one answered as the other kind', () => {
    expect(read({ agents: [A, 'never-asked'], terminals: ['also-never'] })).toEqual([A])
    expect(read({ agents: [C], terminals: [A, B] })).toEqual([])
  })

  it('a malformed answer keeps none: not two lists, or the two counts of an older main', () => {
    for (const raw of [undefined, null, 'x', 5, [], [A], { agents: A }, { agents: { 0: A } }, { agents: 2, terminals: 1 }]) {
      expect(read(raw), JSON.stringify(raw)).toEqual([])
    }
  })
})
