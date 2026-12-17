// @vitest-environment jsdom
//
// The outline of an open conversation (LOGS40, PR 1): a thin strip with one tick for
// each of the reader's prompts, a longer tick for each resume and a line for each
// new day; a match in this conversation is marked on it, and a tick jumps to its
// place. It reads its ticks from the worker once the first page of messages is in
// (the page says so through `enabled`), and never more than the prompts' places.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { Outline, placeOutline } from '../../../../src/renderer/components/logs/Outline'

const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min, 0).getTime()
const ITEMS = [
  { kind: 'prompt', runId: 7, idx: 0, ts: at(14, 9) },
  { kind: 'prompt', runId: 7, idx: 4, ts: at(14, 10) },
  { kind: 'resume', runId: 8, idx: 6, ts: at(15, 9) },
  { kind: 'prompt', runId: 8, idx: 6, ts: at(15, 9, 1) },
] as const

describe('placeOutline', () => {
  it('each item has a place in reading order, evenly spaced along the strip', () => {
    const p = placeOutline([...ITEMS], [])
    expect(p.ticks.map((t) => t.kind)).toEqual(['prompt', 'prompt', 'resume', 'prompt'])
    expect(p.ticks.map((t) => Math.round(t.top * 10) / 10)).toEqual([12.5, 37.5, 62.5, 87.5])
    expect(p.ticks.map((t) => [t.runId, t.idx])).toEqual([[7, 0], [7, 4], [8, 6], [8, 6]])
  })

  it('a new day is a line between the item before it and the first of the day', () => {
    const p = placeOutline([...ITEMS], [])
    expect(p.days.map((d) => d.top)).toEqual([50])
  })

  it('a match stands where it falls in time among the items; before the first and after the last are the ends', () => {
    const p = placeOutline([...ITEMS], [{ ts: at(14, 10, 30) }, { ts: at(14, 8) }, { ts: at(16, 8) }])
    expect(p.hits.map((h) => h.top)).toEqual([50, 0.5, 99.5])
  })

  it('nothing to place is nothing drawn', () => {
    expect(placeOutline([], [{ ts: 1 }])).toEqual({ ticks: [], days: [], hits: [] })
  })
})

let container: HTMLDivElement
let root: Root
const outlineFn = vi.fn()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  outlineFn.mockReset()
  outlineFn.mockResolvedValue([...ITEMS])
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

describe('Outline', () => {
  it('reads nothing until it is enabled, then once; the same props again read nothing more', async () => {
    await render({ enabled: false })
    expect(outlineFn).not.toHaveBeenCalled()
    expect(container.querySelector('.lg-rail')?.children.length).toBe(0)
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
    const rail = container.querySelector('.lg-rail') as HTMLElement
    expect(rail.getAttribute('aria-hidden')).toBe('true')
    expect(rail.querySelectorAll('i[data-k="prompt"]')).toHaveLength(3)
    expect(rail.querySelectorAll('i[data-k="resume"]')).toHaveLength(1)
    expect(rail.querySelectorAll('i[data-k="day"]')).toHaveLength(1)
    expect((rail.querySelector('i[data-k="resume"]') as HTMLElement).style.top).toBe('62.5%')
  })

  it('a match is marked where it falls', async () => {
    await render({ hits: [{ ts: at(14, 10, 30) }] })
    const marks = container.querySelectorAll('.lg-rail i[data-k="hit"]')
    expect(marks).toHaveLength(1)
    expect((marks[0] as HTMLElement).style.top).toBe('50%')
  })

  it('a tick jumps to its place', async () => {
    const onJump = vi.fn()
    await render({ onJump })
    await act(async () => { (container.querySelectorAll('.lg-rail i[data-k="prompt"]')[1] as HTMLElement).click() })
    expect(onJump).toHaveBeenCalledWith({ runId: 7, idx: 4 })
    await act(async () => { (container.querySelector('.lg-rail i[data-k="resume"]') as HTMLElement).click() })
    expect(onJump).toHaveBeenLastCalledWith({ runId: 8, idx: 6 })
  })

  it('a failed read draws an empty strip and nothing else; a late answer for the conversation left is not drawn', async () => {
    outlineFn.mockRejectedValueOnce(new Error('worker down'))
    await render()
    expect(container.querySelector('.lg-rail')?.children.length).toBe(0)
    let late: (v: unknown) => void = () => {}
    outlineFn.mockImplementationOnce(() => new Promise((r) => { late = r }))
    await render({ conversationId: 9 })
    outlineFn.mockResolvedValueOnce([{ kind: 'prompt', runId: 1, idx: 0, ts: at(14, 9) }])
    await render({ conversationId: 10 })
    await act(async () => { late([...ITEMS]); await wait(5) })
    expect(container.querySelectorAll('.lg-rail i[data-k="prompt"]')).toHaveLength(1)
  })
})
