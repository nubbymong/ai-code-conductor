// ADR-045 (changed 2.1.3-beta.43, #874): how a terminal feels is part of what a harness answers for. Every registered
// assistant answers here for the wheel, the right press and the copy keys, with the facts its renderer package states.
// "None" is an answer: the terminal's own way. A new assistant is red until its answers are written here, and a fact
// changed in a package is red until it is changed here too.
import { describe, it, expect } from 'vitest'
import '../../../src/renderer/providers/compose-at-load'
import { listRendererProviders } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const FEEL: Record<string, { wheelScroll?: unknown; rightPress?: unknown; copyKeys?: unknown }> = {
  // Its default screen is the terminal's own history, so the wheel, the right press and the copy are the terminal's.
  // In its own fullscreen (classic copy and paste off) it takes the wheel itself; how far it moves for a report has
  // not been read, so none is stated.
  claude: {},
  codex: {
    // 0.157.1 to 0.161.0 move three rows a report themselves, about a notch already: only from 0.162.0 is it one.
    wheelScroll: { rowsPerReport: 1, from: '0.162.0' },
    rightPress: { copiesFrom: '0.156.0', pastes: { from: '0.158.0', platforms: ['win32', 'linux'] } },
    copyKeys: ['o'],
  },
}

describe('how a terminal feels, per assistant', () => {
  it('every registered assistant has an answer', () => {
    expect(Object.keys(FEEL).sort()).toEqual([...PROVIDER_IDS].sort())
    expect(listRendererProviders().map((d) => d.id).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it.each(Object.keys(FEEL))('%s: its package states what is written here', (id) => {
    const d = listRendererProviders().find((p) => p.id === id)!
    expect({ wheelScroll: d.wheelScroll, rightPress: d.rightPress, copyKeys: d.copyKeys })
      .toEqual({ wheelScroll: undefined, rightPress: undefined, copyKeys: undefined, ...FEEL[id] })
  })
})
