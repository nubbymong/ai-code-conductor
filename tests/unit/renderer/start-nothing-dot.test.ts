/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): how a start that started nothing ended,
 * kept beside the tab's link (stores/tabLinkStore.ts `nothing`), and the dot
 * the header draws from the two (`dotOf`).
 *
 * A start that main refused is never green. The header's dot is a ring
 * (hollow) for a refusal: a provider that is off, a refusal of the route,
 * another start in the way. It is red when the machine was not reached. A
 * start that failed at its hold reaches the window as a note and an exit; since
 * PR 3 main also says how it ended in the flow state it pushes (red where the
 * machine was not reached, a ring where it answered and refused: tested in
 * tests/unit/remote-helper/reach-dot.test.ts and terminalview-start-nothing-dot.test.tsx),
 * and a tab that is already running reads main's view of it (reach-header-dot.test.tsx).
 * The store and the dot are tested for both readings here. The next start clears the reading, so a tab
 * that is tried again is not drawn from the last try; the tab's link keeps its
 * own priority (off is red, attaching or restarting is grey: a start in
 * flight).
 *
 * Mutants this must catch: a refusal that reads green; a reach reading
 * softened to a ring by a refusal said after it; a reading kept after the next
 * start; a link that is off read as a refusal's ring; the reading shared
 * between tabs.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { dotOf, noteStartIssued, useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'

const reset = () => useTabLinkStore.setState({ links: {}, nothing: {} })
const nothing = (id: string) => useTabLinkStore.getState().nothing[id]

describe('dotOf: the header\'s dot from the tab\'s link and how its last start ended', () => {
  it('a live tab is green, and a link keeps the words it had', () => {
    expect(dotOf(undefined, undefined)).toBe('ok')
    expect(dotOf('attaching', undefined)).toBe('wait')
    expect(dotOf('restarting', undefined)).toBe('wait')
    expect(dotOf('off', undefined)).toBe('down')
  })

  it('a start that started nothing: red when the machine was not reached, a ring for any other refusal, never green', () => {
    expect(dotOf(undefined, 'unreached')).toBe('down')
    expect(dotOf(undefined, 'refused')).toBe('off')
    for (const how of ['unreached', 'refused'] as const) expect(dotOf(undefined, how)).not.toBe('ok')
  })

  it('a link that is off is red whatever the last start said; a start in flight is grey, but a reach reading is still red', () => {
    expect(dotOf('off', 'refused')).toBe('down')
    expect(dotOf('off', 'unreached')).toBe('down')
    expect(dotOf('attaching', 'refused')).toBe('wait')
    expect(dotOf('restarting', 'refused')).toBe('wait')
    expect(dotOf('attaching', 'unreached')).toBe('down')
  })
})

describe('the store: one reading for each tab, cleared by the tab\'s next start', () => {
  beforeEach(reset)

  it('is kept for the tab it was said for, and no other', () => {
    useTabLinkStore.getState().noteNothing('s1', 'refused')
    expect(nothing('s1')).toBe('refused')
    expect(nothing('s2')).toBeUndefined()
  })

  it('a reading that the machine was not reached is not softened by a refusal said after it, and a refusal is made stronger by it', () => {
    useTabLinkStore.getState().noteNothing('s1', 'unreached')
    useTabLinkStore.getState().noteNothing('s1', 'refused')
    expect(nothing('s1')).toBe('unreached')
    useTabLinkStore.getState().noteNothing('s2', 'refused')
    useTabLinkStore.getState().noteNothing('s2', 'unreached')
    expect(nothing('s2')).toBe('unreached')
  })

  it('the next start clears it (the spawn call: noteStartIssued), the link\'s own set does not', () => {
    useTabLinkStore.getState().noteNothing('s1', 'refused')
    useTabLinkStore.getState().set('s1', null)
    expect(nothing('s1')).toBe('refused')
    noteStartIssued('s1', 7)
    expect(nothing('s1')).toBeUndefined()
  })

  it('a start of another tab leaves it', () => {
    useTabLinkStore.getState().noteNothing('s1', 'unreached')
    noteStartIssued('s2', 1)
    expect(nothing('s1')).toBe('unreached')
  })

  it('says nothing new when it is the same reading', () => {
    useTabLinkStore.getState().noteNothing('s1', 'refused')
    const before = useTabLinkStore.getState()
    useTabLinkStore.getState().noteNothing('s1', 'refused')
    expect(useTabLinkStore.getState().nothing).toBe(before.nothing)
  })
})
