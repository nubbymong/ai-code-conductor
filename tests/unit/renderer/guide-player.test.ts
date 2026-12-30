// A recorded step as a line of times, and the playing of a feature
// (2.1.3-beta.45, GUIDE45; src/renderer/guide/player.ts). The timings are the
// approved page's: the same beats give the same rest and the same end.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import {
  compileSteps, stateAt, viewAt, pointerAt, pressAt, ringsAt, holdOf, layerRange, neededLayers,
  openStep, pressStep, togglePlay, tick, playLabel, restsOn, ringsOf,
  type PackStep, type PackAct, type PackLayer, type PlayState,
} from '../../../src/renderer/guide/player'
import { inside, type PackView } from '../../../src/renderer/guide/view'

const LIB = resolve(__dirname, '../../../scripts/guide-walks/lib')
const boxes = createRequire(join(LIB, 'boxes.cjs'))('./boxes.cjs') as {
  aim: (box: number[], how?: string) => [number, number]
  restsOn: (step: unknown) => string
  ringsOf: (step: unknown) => unknown[]
}

type Box = [number, number, number, number]
const WINDOW = { width: 1500, height: 940 }
const SMALL = { w: 576, h: 400.8125 }
const CANVAS_VIEWS: Record<string, PackView> = {
  bar: { b: [256, 400, 958, 540], max: 1, min: 0.9 }, barS: { b: [262, 560, 700, 360], max: 1 },
  canvas: { b: [256, 118, 1244, 716], min: 0.7 }, left: { b: [262, 196, 880, 634] },
}
const STATUS_VIEWS: Record<string, PackView> = { strip: { b: [256, 400, 1244, 540], min: 0.7 }, whole: { b: [256, 700, 1244, 220], min: 0, max: 1 }, left: { b: [256, 560, 930, 380], pad: 6 } }
const MARK_VIEWS: Record<string, PackView> = { panel: { b: [0, 268, 256, 526] } }

const act = (a: Partial<PackAct> & { do: PackAct['do'] }): PackAct => a as PackAct
const press = (box: Box, over: number, before: number, after: number, more: Partial<PackAct> = {}): PackAct =>
  act({ do: 'press', point: boxes.aim(box), target: { box }, before, over, after, frames: [], ...more })
const step = (s: Partial<PackStep> & { still: number }): PackStep => ({ view: ['panel'], acts: [{ do: 'wait' }], ...s }) as PackStep
const says = (title: string, text = 'x') => ({ title, says: text })

describe('a step is a line of times, as the approved page\'s', () => {
  it('rings what it shows and rests a tenth of a second after the last beat', () => {
    const words = says('Every session has a card', 'Each running session has a card here. The mark at its top right says what the session is doing.')
    const [plan] = compileSteps([step({ still: 1, shows: [{ name: 'panel', box: [6, 281, 243, 505] }] })], [words], MARK_VIEWS, SMALL, WINDOW)
    expect(Math.round(plan.h0)).toBe(680)
    expect(Math.round(plan.end)).toBe(6260)
    expect(plan.end - plan.h0).toBe(holdOf(words.title, words.says))
    expect(ringsAt(plan, plan.h0).map((r) => r.box)).toEqual([[6, 281, 243, 505]])
    expect(pointerAt(plan, plan.h0)).toBeNull()
  })

  it('holds a step for as long as its words take, between 2.8 and 7 seconds', () => {
    expect(holdOf('a', 'b')).toBe(2800)
    expect(holdOf('a'.repeat(400), 'b')).toBe(7000)
    expect(holdOf('a'.repeat(60), 'b'.repeat(39))).toBe(1500 + 100 * 34)
  })

  it('brings the pointer in, lights the part, presses and rests on the press', () => {
    const button: Box = [420.4, 874, 78.2, 28]
    const first = step({ view: ['bar', 'barS'], acts: [press(button, 2, 1, 3)], still: 2 })
    const next = step({ view: ['canvas', 'left'], shows: [{ name: 'page', box: [266, 203, 872, 622] }], still: 4 })
    const [a, b] = compileSteps([first, next], [says('Open the canvas'), says('The page Claude made')], CANVAS_VIEWS, SMALL, WINDOW)
    expect(Math.round(a.h0)).toBe(1782)
    expect([stateAt(a, 0), stateAt(a, a.presses[0]), stateAt(a, a.h0)]).toEqual([1, 2, 2])
    expect(pressAt(a, a.presses[0] + 10).down).toBe(true)
    expect(pressAt(a, a.presses[0] + 200)).toEqual({ down: false, ripple: expect.closeTo(200 / 460, 5) })
    expect(pointerAt(a, 0)![2]).toBe(0)
    expect(pointerAt(a, a.h0)).toEqual([...boxes.aim(button), 1])
    expect(ringsAt(a, a.h0).map((r) => r.box)).toEqual([button])
    // The next step moves the view first, then shows what the press did, with the pointer gone.
    expect(Math.round(b.skip)).toBe(700)
    expect(Math.round(b.h0)).toBe(1710)
    expect([stateAt(b, b.skip), stateAt(b, b.skip + 151), stateAt(b, b.h0)]).toEqual([2, 3, 4])
    expect(viewAt(b, 0, SMALL).name).toBe('barS')
    expect(viewAt(b, b.h0, SMALL).name).toBe('left')
    expect(pointerAt(b, b.h0)).toBeNull()
  })

  it('moves the view of a step before its pointer', () => {
    const a = step({ view: ['strip', 'whole'], still: 1, shows: [{ name: 'strip', box: [262, 836, 1232, 26] }] })
    const b = step({ view: ['strip', 'left'], acts: [act({ do: 'rest', point: boxes.aim([484.6, 841, 67.4, 16], 'under'), target: { box: [484.6, 841, 67.4, 16] } })], still: 1, shows: [{ name: 'full', box: [410, 837, 146, 24] }] })
    const plans = compileSteps([a, b], [says('a'), says('b')], STATUS_VIEWS, SMALL, WINDOW)
    expect(Math.round(plans[1].h0)).toBe(2050)
    expect(plans[1].moves[0][0]).toBe(700)
    expect(plans[1].presses).toEqual([])
  })

  it('types within three seconds and plays a result within two', () => {
    const field: Box = [459, 331, 399, 28]
    const typed = act({ do: 'type', point: boxes.aim(field, 'type'), target: { box: field }, before: 1, over: 2, after: 9, frames: [{ ms: 100, end: 3 }, { ms: 6000, end: 4 }] })
    const [plan] = compileSteps([step({ acts: [typed], still: 9 })], [says('Give it a name')], MARK_VIEWS, SMALL, WINDOW)
    const at = plan.states.find(([, k]) => k === 2)![0]
    expect(plan.states.filter(([, k]) => k > 2).map(([t, k]) => [Math.round(t - at), k])).toEqual([[50, 3], [3000, 4], [3150, 9], [3330, 9]])
  })

  it('rests after a press where the walk says so, with the pointer gone from the part pressed', () => {
    const button: Box = [100, 100, 60, 20]
    const open = step({ rest: 'after', acts: [press(button, 2, 1, 3)], still: 3, shows: [{ name: 'list', box: [100, 130, 200, 200] }] })
    const [plan] = compileSteps([open], [says('Open More')], MARK_VIEWS, SMALL, WINDOW)
    expect([stateAt(plan, plan.presses[0]), stateAt(plan, plan.h0)]).toEqual([2, 3])
    expect(pointerAt(plan, plan.h0)).toBeNull()
  })

  it('rings parts one after the other, all of them at rest, and drops those a new view would cut', () => {
    const views: Record<string, PackView> = { all: { b: [0, 0, 1500, 940], min: 0 }, top: { b: [0, 0, 300, 200] } }
    const shows = [{ name: 'a', box: [10, 10, 50, 20] as Box }, { name: 'b', box: [1200, 800, 100, 40] as Box }, { name: 'c', box: [20, 40, 50, 20] as Box, view: 'top' }]
    const [plan] = compileSteps([step({ view: ['all'], still: 1, shows })], [says('t')], views, SMALL, WINDOW)
    const [one, two, three] = plan.rings.map((r) => r.t)
    expect(ringsAt(plan, one + 300).map((r) => r.box)).toEqual([shows[0].box])
    expect(ringsAt(plan, two + 300).map((r) => r.box)).toEqual([shows[0].box, shows[1].box])
    expect(ringsAt(plan, plan.h0).map((r) => r.box)).toEqual([shows[0].box, shows[2].box])
    expect(viewAt(plan, three, SMALL).name).toBe('top')
    expect(ringsAt(plan, one + 120)[0].opacity).toBeCloseTo(0.5, 5)
  })

  it('goes to another screen at once where the step cuts, after what the press before it did', () => {
    const views: Record<string, PackView> = { a: { b: [0, 0, 300, 300] }, b: { b: [900, 500, 500, 400] } }
    const plans = compileSteps([
      step({ view: ['a'], acts: [press([10, 10, 20, 20], 2, 1, 3)], still: 2 }),
      step({ view: ['b'], cut: true, rest: 'after', still: 5 }),
    ], [says('a'), says('b')], views, SMALL, WINDOW)
    const b = plans[1]
    expect(b.skip).toBe(0)
    expect(viewAt(b, 0, SMALL).name).toBe('a')
    expect(viewAt(b, b.h0, SMALL).name).toBe('b')
    const shown = b.states.find(([, k]) => k === 3)![0]
    expect(viewAt(b, shown - 1, SMALL).name).toBe('a')
    expect(viewAt(b, shown, SMALL).name).toBe('b')
    expect(pointerAt(b, b.h0)).toBeNull()
    expect(ringsAt(b, b.h0)).toEqual([])
  })

  it('holds what a step points at in the picture at the smallest window too, and the next step goes on from there', () => {
    const stage = { w: 738, h: 420 }
    const views: Record<string, PackView> = { pane: { b: [200, 200, 1000, 600], pad: 10 } }
    const low: Box = [600, 800, 100, 40]
    const open: Box = [600, 780, 150, 60]
    const [a, b] = compileSteps([
      step({ view: ['pane'], still: 1, shows: [{ name: 'low', box: low }] }),
      step({ view: ['pane'], still: 1, lists: [{ box: open }], shows: [{ name: 'high', box: [600, 450, 50, 20] }] }),
    ], [says('a'), says('b')], views, stage, WINDOW)
    expect(inside(low, viewAt(a, a.h0, stage), stage)).toBe(true)
    expect(inside(open, viewAt(b, b.h0, stage), stage)).toBe(true)
  })

  it('chooses the rest picture and the rings by the recorder\'s own rule', () => {
    const target = { box: [1, 2, 3, 4] as Box, name: 't' }
    const cases = [
      step({ acts: [act({ do: 'press', over: 2, target })], still: 2 }),
      step({ acts: [act({ do: 'press', target })], still: 2 }),
      step({ acts: [act({ do: 'press', over: 2, target })], rest: 'after', still: 2 }),
      step({ acts: [act({ do: 'type', over: 2, target })], still: 2 }),
      step({ cut: true, acts: [act({ do: 'press', target }), act({ do: 'wait' })], still: 2 }),
      step({ acts: [act({ do: 'press', over: 2, target })], shows: [{ name: 's', box: [5, 5, 5, 5] }], still: 2 }),
    ]
    for (const s of cases) {
      const theirs = { ...s, after: 'a', acts: s.acts.map((a) => ({ ...a, over: a.over === undefined ? undefined : 'o' })) }
      expect(restsOn(s)).toBe(boxes.restsOn(theirs))
      expect(ringsOf(s).length).toBe(boxes.ringsOf(theirs).length)
    }
  })
})

describe('playing a feature', () => {
  const plans = compileSteps(
    [step({ acts: [press([10, 10, 20, 20], 2, 1, 3)], still: 2 }), step({ still: 3 }), step({ still: 4 })],
    [says('a'), says('b'), says('c')], MARK_VIEWS, SMALL, WINDOW,
  )
  const run = (from: PlayState, ms: number, calm = false): PlayState => {
    let s = from
    for (let t = 0; t < ms; t += 50) s = tick(plans, s, 50, calm)
    return s
  }

  it('plays through by itself the first time a feature is opened, and stops at its end', () => {
    const s = openStep(plans, 0, { through: true, calm: false })
    expect(s).toMatchObject({ step: 0, t: 0, playing: true, through: true })
    expect(run(s, plans[0].end + 100).step).toBe(1)
    const end = run(s, 60_000)
    expect(end).toMatchObject({ step: 2, playing: false, ended: true })
    expect(end.t).toBe(plans[2].end)
    expect(playLabel(plans, end)).toBe('Play again')
  })

  it('plays a step that is pressed once, then rests', () => {
    const s = pressStep(plans, 1, false)
    expect(s).toMatchObject({ step: 1, t: plans[1].skip, playing: true, through: false })
    expect(run(s, 60_000)).toMatchObject({ step: 1, t: plans[1].h0, playing: false })
    expect(pressStep(plans, 7, false).step).toBe(2)
    expect(pressStep(plans, -1, false).step).toBe(0)
  })

  it('pauses, and from rest goes on to the next step, round to the first', () => {
    const playing = openStep(plans, 0, { through: true, calm: false })
    const paused = togglePlay(plans, playing, false)
    expect(paused).toMatchObject({ playing: false, t: 0 })
    expect(playLabel(plans, paused)).toBe('Play')
    expect(playLabel(plans, playing)).toBe('Pause')
    const rest = run(pressStep(plans, 0, false), 60_000)
    expect(togglePlay(plans, rest, false)).toMatchObject({ step: 1, t: 0, playing: true, through: true })
    const last = run(pressStep(plans, 2, false), 60_000)
    expect(togglePlay(plans, last, false)).toMatchObject({ step: 0, t: plans[0].skip, playing: true })
  })

  it('moves a long frame by no more than 64 ms', () => {
    const s = openStep(plans, 0, { through: true, calm: false })
    expect(tick(plans, s, 5000, false).t).toBe(64)
  })

  it('stands at rest with less motion, however a step is reached', () => {
    for (const s of [openStep(plans, 1, { through: true, calm: true }), pressStep(plans, 1, true), togglePlay(plans, pressStep(plans, 1, true), true)]) {
      expect(s).toMatchObject({ step: 1, t: plans[1].h0, playing: false })
    }
    const s = openStep(plans, 0, { through: true, calm: false })
    expect(tick(plans, s, 16, true)).toMatchObject({ t: plans[0].h0, playing: false })
  })
})

describe('the layers of a picture', () => {
  const layer = (i: number, plate?: number): PackLayer => ({ i, x: 0, y: 0, w: 1, h: 1, ...(plate ? { plate } : {}) })
  const layers = [layer(0, 1), layer(1), layer(2), layer(3, 1), layer(4)]

  it('are those from the last whole window before it', () => {
    expect(layerRange(layers, 3)).toEqual([0, 3])
    expect(layerRange(layers, 4)).toEqual([3, 4])
    expect(layerRange(layers, 5)).toEqual([3, 5])
  })

  it('are only those a step needs', () => {
    const [plan] = compileSteps([step({ acts: [press([10, 10, 20, 20], 5, 4, 5)], still: 5 })], [says('a')], MARK_VIEWS, SMALL, WINDOW)
    expect(neededLayers(plan, layers)).toEqual([3, 4])
  })
})
