// @vitest-environment jsdom
//
// The outline of an open conversation (LOGS40, PR 1): a thin strip with one tick for
// each of the reader's prompts, a longer tick for each resume and a line for each
// new day; a match in this conversation is marked on it; a band shows the part that is
// on screen; a tick or a match mark jumps to its own place, and a press on the strip goes
// to the nearest tick by height. It reads its ticks from the worker once the first page of
// messages is in (the page says so through `enabled`), and never more than the prompts' places.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { nearestTick, Outline, outlineItems, placeOutline } from '../../../../src/renderer/components/logs/Outline'

const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min, 0).getTime()
// what the worker answers: the two lists, each in its own order
const ANSWER = {
  prompts: [
    { runId: 7, idx: 0, ts: at(14, 9) },
    { runId: 7, idx: 4, ts: at(14, 10) },
    { runId: 8, idx: 6, ts: at(15, 9) },
  ],
  resumes: [{ runId: 8, idx: 6, ts: at(15, 9) }],
}
// the same in reading order: a resume comes before the prompt it opens when both stand on one time
const ITEMS = outlineItems(ANSWER)
const hit = (ts: number, runId = 7, idx = 0) => ({ ts, runId, idx })

describe('outlineItems', () => {
  it('merges the prompts and the resumes by time, a resume first on a tie, and each item says what it is', () => {
    expect(ITEMS.map((i) => [i.kind, i.runId, i.idx])).toEqual([['prompt', 7, 0], ['prompt', 7, 4], ['resume', 8, 6], ['prompt', 8, 6]])
    expect(outlineItems({ prompts: [], resumes: [] })).toEqual([])
    const m = outlineItems({ prompts: [{ runId: 1, idx: 0, ts: 10 }, { runId: 1, idx: 5, ts: 30 }], resumes: [{ runId: 2, idx: 0, ts: 20 }] })
    expect(m.map((i) => i.kind)).toEqual(['prompt', 'resume', 'prompt'])
  })
})

describe('placeOutline', () => {
  it('each item has a place in reading order, evenly spaced along the strip', () => {
    const p = placeOutline(ITEMS, [])
    expect(p.ticks.map((t) => t.kind)).toEqual(['prompt', 'prompt', 'resume', 'prompt'])
    expect(p.ticks.map((t) => Math.round(t.top * 10) / 10)).toEqual([12.5, 37.5, 62.5, 87.5])
    expect(p.ticks.map((t) => [t.runId, t.idx])).toEqual([[7, 0], [7, 4], [8, 6], [8, 6]])
  })

  it('a new day is a line between the item before it and the first of the day', () => {
    expect(placeOutline(ITEMS, []).days.map((d) => d.top)).toEqual([50])
  })

  it('a match stands where it falls in time among the items, and carries its own place; before the first and after the last are the ends', () => {
    const p = placeOutline(ITEMS, [hit(at(14, 10, 30), 7, 5), hit(at(14, 8), 7, 1), hit(at(16, 8), 8, 9)])
    expect(p.hits.map((h) => h.top)).toEqual([50, 0.5, 99.5])
    expect(p.hits.map((h) => [h.runId, h.idx])).toEqual([[7, 5], [7, 1], [8, 9]])
  })

  it('the part on screen is a band from the items before it to the items up to its end; never thinner than a mark, never off the strip', () => {
    const band = placeOutline(ITEMS, [], { startTs: at(14, 10), endTs: at(15, 9) }).view!
    expect(band.top).toBe(25)
    expect(band.height).toBe(75) // the item at 10:00 and the three on the 15th
    expect(placeOutline(ITEMS, [], { startTs: at(14, 9), endTs: at(14, 10) }).view).toEqual({ top: 0, height: 50 })
    // one item on screen: a band as tall as one item
    const one = placeOutline(ITEMS, [], { startTs: at(14, 10), endTs: at(14, 10) }).view!
    expect(one).toEqual({ top: 25, height: 25 })
    // before the first and past the last
    expect(placeOutline(ITEMS, [], { startTs: at(10, 1), endTs: at(10, 2) }).view).toEqual({ top: 0, height: 2 })
    const end = placeOutline(ITEMS, [], { startTs: at(20, 1), endTs: at(20, 2) }).view!
    expect(end.top + end.height).toBeLessThanOrEqual(100)
    expect(end.height).toBe(2)
    expect(placeOutline(ITEMS, [], null).view).toBeNull()
  })

  it('nothing to place is nothing drawn', () => {
    expect(placeOutline([], [hit(1)], { startTs: 1, endTs: 2 })).toEqual({ ticks: [], days: [], hits: [], view: null })
  })
})

describe('nearestTick', () => {
  it('the tick whose place is closest to the height pressed', () => {
    const ticks = [{ top: 12.5 }, { top: 37.5 }, { top: 62.5 }, { top: 87.5 }]
    expect([0, 20, 26, 40, 51, 75, 99].map((p) => nearestTick(ticks, p))).toEqual([0, 0, 1, 1, 2, 2, 3])
    expect(nearestTick(ticks, 37.6)).toBe(1)
    expect(nearestTick(ticks, 50.1)).toBe(2)
    expect(nearestTick([{ top: 50 }], 3)).toBe(0)
  })
})

let container: HTMLDivElement
let root: Root
const outlineFn = vi.fn()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  outlineFn.mockReset()
  outlineFn.mockResolvedValue(ANSWER)
  ;(globalThis as any).window.electronAPI = { logs2: { outline: outlineFn } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove() })

const render = async (props: Partial<React.ComponentProps<typeof Outline>> = {}) => {
  await act(async () => {
    root.render(<Outline conversationId={5} enabled version={0} hits={[]} onJump={() => {}} {...props} />)
    await wait(10)
  })
}
const strip = () => container.querySelector('.lg-rail') as HTMLElement
/** A strip 200 px tall at the top of the page: jsdom has no layout, so it is told. */
const sized = () => { strip().getBoundingClientRect = () => ({ top: 0, height: 200, bottom: 200, left: 0, right: 16, width: 16, x: 0, y: 0, toJSON: () => ({}) }) }
const pressAt = async (target: Element, clientY: number) => {
  await act(async () => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY })) })
}

describe('Outline', () => {
  it('reads nothing until it is enabled, then once; the same props again read nothing more', async () => {
    await render({ enabled: false })
    expect(outlineFn).not.toHaveBeenCalled()
    expect(strip().children.length).toBe(0)
    await render({ enabled: true })
    expect(outlineFn).toHaveBeenCalledTimes(1)
    expect(outlineFn).toHaveBeenCalledWith({ conversationId: 5 })
    await render({ enabled: true })
    expect(outlineFn).toHaveBeenCalledTimes(1)
  })

  it('reads again for another conversation, and when the page says the list moved on (version)', async () => {
    await render()
    await render({ conversationId: 6 })
    expect(outlineFn).toHaveBeenLastCalledWith({ conversationId: 6 })
    await render({ conversationId: 6, version: 1 })
    expect(outlineFn).toHaveBeenCalledTimes(3)
  })

  it('draws a tick for each prompt, a longer one for each resume and a line for the day; the strip is hidden from assistive technology', async () => {
    await render()
    expect(strip().getAttribute('aria-hidden')).toBe('true')
    expect(strip().querySelectorAll('i[data-k="prompt"]')).toHaveLength(3)
    expect(strip().querySelectorAll('i[data-k="resume"]')).toHaveLength(1)
    expect(strip().querySelectorAll('i[data-k="day"]')).toHaveLength(1)
    expect((strip().querySelector('i[data-k="resume"]') as HTMLElement).style.top).toBe('62.5%')
  })

  it('a match is marked where it falls', async () => {
    await render({ hits: [hit(at(14, 10, 30))] })
    const marks = container.querySelectorAll('.lg-rail i[data-k="hit"]')
    expect(marks).toHaveLength(1)
    expect((marks[0] as HTMLElement).style.top).toBe('50%')
  })

  it('draws the part that is on screen as a band, and none while it is not known', async () => {
    await render({ view: { startTs: at(14, 10), endTs: at(15, 9) } })
    const band = container.querySelector('[data-testid="logs-outline-view"]') as HTMLElement
    expect(band.style.top).toBe('25%')
    expect(band.style.height).toBe('75%')
    await render({ view: null })
    expect(container.querySelector('[data-testid="logs-outline-view"]')).toBeNull()
  })

  it('a tick jumps to its own place', async () => {
    const onJump = vi.fn()
    await render({ onJump })
    await act(async () => { (container.querySelectorAll('.lg-rail i[data-k="prompt"]')[1] as HTMLElement).click() })
    expect(onJump).toHaveBeenCalledWith({ runId: 7, idx: 4 })
    await act(async () => { (container.querySelector('.lg-rail i[data-k="resume"]') as HTMLElement).click() })
    expect(onJump).toHaveBeenLastCalledWith({ runId: 8, idx: 6 })
    expect(onJump).toHaveBeenCalledTimes(2)
  })

  it('a press on a match mark jumps to that match, and not to the tick nearest to it', async () => {
    const onJump = vi.fn()
    await render({ onJump, hits: [hit(at(14, 10, 30), 7, 5), hit(at(15, 9, 30), 8, 9)] })
    sized()
    const marks = container.querySelectorAll('.lg-rail i[data-k="hit"]')
    await pressAt(marks[1], 0)
    expect(onJump).toHaveBeenCalledTimes(1)
    expect(onJump).toHaveBeenCalledWith({ runId: 8, idx: 9 })
    await pressAt(marks[0], 200)
    expect(onJump).toHaveBeenLastCalledWith({ runId: 7, idx: 5 })
  })

  it('a press anywhere else on the strip goes to the tick nearest by height', async () => {
    const onJump = vi.fn()
    await render({ onJump })
    sized()
    await pressAt(strip(), 10) // 5 percent: the first tick (12.5)
    expect(onJump).toHaveBeenLastCalledWith({ runId: 7, idx: 0 })
    await pressAt(strip(), 80) // 40 percent: the second (37.5)
    expect(onJump).toHaveBeenLastCalledWith({ runId: 7, idx: 4 })
    await pressAt(strip(), 130) // 65 percent: the resume (62.5)
    expect(onJump).toHaveBeenLastCalledWith({ runId: 8, idx: 6 })
    await pressAt(strip(), 199) // the end: the last prompt
    expect(onJump).toHaveBeenLastCalledWith({ runId: 8, idx: 6 })
    // a line for the day is part of the strip too
    await pressAt(strip().querySelector('i[data-k="day"]') as Element, 20)
    expect(onJump).toHaveBeenLastCalledWith({ runId: 7, idx: 0 })
    expect(onJump).toHaveBeenCalledTimes(5)
  })

  it('a press on a strip with nothing on it, or that has no height yet, goes nowhere', async () => {
    const onJump = vi.fn()
    outlineFn.mockResolvedValue({ prompts: [], resumes: [] })
    await render({ onJump })
    sized()
    await pressAt(strip(), 50)
    expect(onJump).not.toHaveBeenCalled()
  })

  it('a failed read draws an empty strip and nothing else; a late answer for the conversation left is not drawn', async () => {
    outlineFn.mockRejectedValueOnce(new Error('worker down'))
    await render()
    expect(strip().children.length).toBe(0)
    let late: (v: unknown) => void = () => {}
    outlineFn.mockImplementationOnce(() => new Promise((r) => { late = r }))
    await render({ conversationId: 9 })
    outlineFn.mockResolvedValueOnce({ prompts: [{ runId: 1, idx: 0, ts: at(14, 9) }], resumes: [] })
    await render({ conversationId: 10 })
    await act(async () => { late(ANSWER); await wait(5) })
    expect(container.querySelectorAll('.lg-rail i[data-k="prompt"]')).toHaveLength(1)
  })

  it('an answer that is not the two lists draws an empty strip', async () => {
    outlineFn.mockResolvedValue([{ kind: 'prompt', runId: 1, idx: 0, ts: 1 }])
    await render()
    expect(strip().children.length).toBe(0)
  })
})
