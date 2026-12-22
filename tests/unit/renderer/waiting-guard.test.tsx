// @vitest-environment jsdom
//
// The guard that no test file ends with a moment of a waiting part registered (tests/helpers/waiting-guard.ts, #836): what it counts, that the
// count of a part that waits goes down to 0 only when it unmounts, and that the check each file's afterAll runs (assertNoWaitingLeft) throws
// while such a part is mounted and not after. The file's own afterAll of the guard then runs here too: this file ends clean.

import { describe, it, expect, afterEach, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { WaitColumn, WaitCover, waitDeadlinesLeft } from '../../../src/renderer/components/ui/Waiting'
import { assertNoWaitingLeft, waitingMomentsLeft } from '../../helpers/waiting-guard'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<{ root: Root; box: HTMLElement }> = []

async function mount(node: React.ReactElement): Promise<Root> {
  const box = document.createElement('div')
  document.body.appendChild(box)
  const root = createRoot(box)
  roots.push({ root, box })
  await act(async () => { root.render(node) })
  return root
}

afterEach(async () => {
  for (const { root, box } of roots.splice(0)) {
    await act(async () => root.unmount())
    box.remove()
  }
})

describe('the count the guard reads', () => {
  it('is 0 with nothing mounted', async () => {
    expect(waitDeadlinesLeft()).toBe(0)
    expect(await waitingMomentsLeft()).toBe(0)
  })

  it('counts the moments of a part that waits, and is the same number the guard reads', async () => {
    await mount(<WaitColumn word="Loading" />)
    // Drawn at 300 ms and late at 5 s: two moments, none of them yet.
    expect(waitDeadlinesLeft()).toBeGreaterThan(0)
    expect(await waitingMomentsLeft()).toBe(waitDeadlinesLeft())
  })

  it('goes back to 0 when the part unmounts, and only then', async () => {
    const first = await mount(<WaitColumn word="Loading" />)
    const second = await mount(<WaitCover word="Closing" />)
    const both = waitDeadlinesLeft()
    expect(both).toBeGreaterThan(0)
    await act(async () => first.unmount())
    const rest = waitDeadlinesLeft()
    expect(rest, 'the second part still holds its moments').toBeGreaterThan(0)
    expect(rest).toBeLessThan(both)
    await act(async () => second.unmount())
    expect(waitDeadlinesLeft()).toBe(0)
    expect(await waitingMomentsLeft()).toBe(0)
  })

  it('a part whose moments have all passed holds none, mounted or not', async () => {
    // A cover with a known state is drawn from the start and is not late: nothing is left to fire.
    await mount(<WaitColumn word="Done" state="done" />)
    expect(waitDeadlinesLeft()).toBe(0)
  })
})

describe('the check each file ends with (assertNoWaitingLeft)', () => {
  it('passes with nothing mounted', async () => {
    await expect(assertNoWaitingLeft()).resolves.toBeUndefined()
  })

  it('throws while a part is mounted, naming how many moments are left, and passes again once it is unmounted', async () => {
    const root = await mount(<WaitColumn word="Loading" />)
    await expect(assertNoWaitingLeft()).rejects.toThrow(/ends with a waiting part still mounted: \d+ of its moments/)
    await act(async () => root.unmount())
    await expect(assertNoWaitingLeft()).resolves.toBeUndefined()
  })

  it('reads the copy an import gets now: after vi.resetModules() a part left on the earlier copy is counted by that copy only (the one limit)', async () => {
    const root = await mount(<WaitColumn word="Loading" />)
    // vi.resetModules() makes the next import a fresh copy of Waiting.tsx with no moments of its own. The part above is on the copy this file's
    // static import got: its own waitDeadlinesLeft counts it, and the guard, which reads the copy loaded last, does not. A file that resets its
    // modules and mounts a waiting part therefore checks its own copy in an afterEach (logs-follow.test.tsx). The guard cannot take the first copy
    // at the start of every file: importing Waiting.tsx starts the window's listeners (lib/windowMotion.ts), which changed what every jsdom file saw.
    vi.resetModules()
    expect(waitDeadlinesLeft(), "the file's own copy still holds the part's moments").toBeGreaterThan(0)
    expect(await waitingMomentsLeft(), 'the guard reads the copy loaded last').toBe(0)
    await act(async () => root.unmount())
    expect(waitDeadlinesLeft()).toBe(0)
  })
})
