// Where the Feature Guide's stage looks at a recorded window (2.1.3-beta.45,
// GUIDE45): the approved page's rule, held to the numbers that page chose on a
// window of 1100 by 700 and of 1500 by 940, and to the recorder's own rule
// (scripts/guide-walks/lib/boxes.cjs), which faults a step that does not fit.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pickView, sameView, mixView, wholeView, inside, stepViews, type Box, type PackView } from '../../../src/renderer/guide/view'

const LIB = resolve(__dirname, '../../../scripts/guide-walks/lib')
const boxes = createRequire(join(LIB, 'boxes.cjs'))('./boxes.cjs') as {
  STAGE: { w: number; h: number }
  WINDOW: { width: number; height: number }
  pickView: (names: string[], views: Record<string, PackView>, stage: { w: number; h: number }) => unknown
  STAGE_SMALL: { w: number; h: number }
  stepViews: (step: unknown, views: Record<string, PackView>, stage: { w: number; h: number }) => unknown
}

const WINDOW = { width: 1500, height: 940 }
/** The stage inside its border, as the approved page measured it. */
const SMALL = { w: 576, h: 400.8125 }
const LARGE = { w: 948, h: 618.421875 }

const VIEWS: Record<string, Record<string, PackView>> = {
  'session-marks': {"panel":{"b":[0,268,256,526]},"top":{"b":[0,20,256,526]}},
  'first-config': {"side":{"b":[0,60,520,380],"max":1},"dlg":{"b":[440,140,620,690],"max":1,"min":0.75},"dlgA":{"b":[440,215,620,615],"max":0.6,"pad":4},"dlgB":{"b":[440,140,620,660],"max":0.6,"pad":1},"start":{"b":[542,367,416,208]},"all":{"b":[0,40,1500,860],"max":1},"tabv":{"b":[270,40,750,420],"max":0.76},"cardv":{"b":[0,640,760,300],"max":0.76},"stripv":{"b":[400,640,870,300],"max":0.76}},
  'canvas': {"bar":{"b":[256,400,958,540],"max":1,"min":0.9},"barS":{"b":[262,560,700,360],"max":1},"canvas":{"b":[256,118,1244,716],"min":0.7},"left":{"b":[262,196,880,634]},"right":{"b":[620,196,880,634]},"lines":{"b":[262,420,760,330],"max":0.8}},
  'command-buttons': {"one":{"b":[0,316,1056,590],"max":1,"min":0.8},"main":{"b":[262,318,790,588]},"work":{"b":[0,470,760,260],"max":0.76}},
  'status-line': {"strip":{"b":[256,400,1244,540],"min":0.7},"whole":{"b":[256,700,1244,220],"min":0,"max":1},"left":{"b":[256,560,930,380],"pad":6},"right":{"b":[570,560,930,380],"pad":6},"lines":{"b":[262,440,700,400],"max":0.8}},
  'transcripts': {"nav":{"b":[0,40,520,380],"max":1},"page":{"b":[256,84,1244,830],"min":0.65,"pad":3},"tl":{"b":[256,84,940,640],"pad":3},"tr":{"b":[560,84,940,640],"pad":3},"launch":{"b":[440,250,620,440],"max":1}},
}
/** What the approved page chose: a step's view names, then [name, size, x, y] at 1100 by 700 and at 1500 by 940. */
const PICKS: Record<string, [string[], [string, number, number, number], [string, number, number, number]][]> = {
  'session-marks': [
    [["panel"],["panel",0.7316,0,-188.1],["panel",1.1453,0,-298.9]],
    [["top"],["top",0.7316,0,-6.6],["top",1.1453,0,-14.9]],
  ],
  'first-config': [
    [["side"],["side",1,0,-49.6],["side",1,0,0]],
    [["dlg","dlgA"],["dlgA",0.6,-162,-113.1],["dlg",0.8731,-180.8,-114.2]],
    [["dlg","dlgB"],["dlgB",0.6,-162,-81.6],["dlg",0.8731,-180.8,-114.2]],
    [["start"],["start",1.25,-649.5,-388.3],["start",1.25,-463.5,-279.5]],
    [["all","tabv"],["tabv",0.7467,-193.6,0],["all",0.6213,8,17.2]],
  ],
  'canvas': [
    [["bar","barS"],["barS",0.8,-201.6,-351.2],["bar",0.9729,-241.1,-296.1]],
    [["canvas","left"],["left",0.607,-138.1,-111],["canvas",0.7492,-175.8,-47.4]],
    [["canvas","right"],["right",0.607,-334.4,-111],["canvas",0.7492,-175.8,-47.4]],
    [["canvas","lines"],["lines",0.7368,-185.1,-230.6],["canvas",0.7492,-175.8,-47.4]],
  ],
  'command-buttons': [
    [["one","main"],["main",0.6544,-142,-200.1],["one",0.8826,0,-211.2]],
    [["one","work"],["work",0.7368,0,-241.7],["one",0.8826,0,-211.2]],
  ],
  'status-line': [
    [["strip","whole"],["whole",0.4502,-99.2,-22.3],["strip",0.7492,-175.8,-85.8]],
    [["strip","left"],["left",0.6065,-149.3,-169.3],["strip",0.7492,-175.8,-85.8]],
    [["strip","right"],["right",0.6065,-333.7,-169.3],["strip",0.7492,-175.8,-85.8]],
    [["strip","lines"],["lines",0.8,-201.6,-311.6],["strip",0.7492,-175.8,-85.8]],
  ],
  'transcripts': [
    [["nav"],["nav",1,0,-29.6],["nav",1,0,0]],
    [["page","tl"],["tl",0.6064,-152.2,-44.6],["page",0.7379,-158.8,-59]],
    [["page","tr"],["tr",0.6064,-333.6,-44.6],["page",0.7379,-158.8,-59]],
  ],
}

describe('the view a step is looked at through', () => {
  for (const [feature, rows] of Object.entries(PICKS)) {
    it(`${feature}: the approved page's choice at both sizes`, () => {
      for (const [names, small, large] of rows) {
        for (const [stage, [name, s, tx, ty]] of [[SMALL, small], [LARGE, large]] as const) {
          const v = pickView(names, VIEWS[feature], stage, WINDOW)!
          expect([v.name, Number(v.s.toFixed(4))], `${names.join('/')} at ${stage.w}`).toEqual([name, s])
          expect(Math.abs(v.tx - tx), `${names.join('/')} x at ${stage.w}`).toBeLessThan(0.11)
          expect(Math.abs(v.ty - ty), `${names.join('/')} y at ${stage.w}`).toBeLessThan(0.11)
        }
      }
    })
  }

  it('is the recorder\'s own rule: the same view for the same names, at its stage', () => {
    for (const [feature, rows] of Object.entries(PICKS)) {
      for (const [names] of rows) {
        const theirs = boxes.pickView(names, VIEWS[feature], boxes.STAGE)
        const ours = pickView(names, VIEWS[feature], boxes.STAGE, boxes.WINDOW)!
        expect(ours).toEqual(theirs)
      }
    }
  })

  it('skips a view whose parts were not on screen, and has none when no name has a box', () => {
    const views: Record<string, PackView> = { gone: {}, side: { b: [0, 0, 300, 300] } }
    expect(pickView(['gone', 'side'], views, LARGE, WINDOW)!.name).toBe('side')
    expect(pickView(['gone', 'other'], views, LARGE, WINDOW)).toBeNull()
  })

  it('shows the whole window where a step has no view to take', () => {
    const v = wholeView(LARGE, WINDOW)
    expect(v.s).toBeCloseTo(Math.min(948 / 1500, 618.421875 / 940), 6)
    for (const box of [[0, 0, 1, 1], [1499, 939, 1, 1]] as const) expect(inside(box, v, LARGE)).toBe(true)
  })

  it('goes from one view to another by the middle of what is seen, never leaving the window', () => {
    const a = pickView(['nav'], VIEWS.transcripts, LARGE, WINDOW)!
    const b = pickView(['tr'], VIEWS.transcripts, LARGE, WINDOW)!
    expect(mixView(a, b, 0, LARGE)).toBe(a)
    expect(mixView(a, b, 1, LARGE)).toBe(b)
    const mid = mixView(a, b, 0.5, LARGE)
    expect(mid.s).toBeCloseTo(Math.sqrt(a.s * b.s), 6)
    expect(sameView(a, b)).toBe(false)
    expect(sameView(a, { ...a })).toBe(true)
  })
})

/** The stage at the smallest window the app takes, 1280 by 720, as the built page measures it. */
const MIN = { w: 738, h: 420 }
const HELD: Record<string, PackView> = {
  pane: { b: [200, 200, 1000, 600], pad: 10 },
  side: { b: [0, 40, 256, 800] },
  wide: { b: [0, 0, 1600, 300], min: 0 },
}
type HeldStep = Parameters<typeof stepViews>[0]
const shows = (box: Box, more: Partial<HeldStep> = {}): HeldStep => ({ view: ['pane'], acts: [{ do: 'wait' }], shows: [{ box }], ...more })
const picked = (name = 'pane') => pickView([name], HELD, MIN, WINDOW)!
const held = (step: HeldStep) => stepViews(step, HELD, MIN, WINDOW)

describe('what a step points at is always in the picture', () => {
  it('changes nothing, to the pixel, where everything it points at is inside already', () => {
    const at = held(shows([600, 450, 100, 40]))
    expect(at.view).toEqual(picked())
    expect(at.ofRing).toEqual([picked()])
  })

  it('moves the picture by the least that brings a cut ring in, with the view\'s edge, at the same size', () => {
    const ring: Box = [600, 800, 100, 40]
    expect(inside(ring, picked(), MIN)).toBe(false)
    const v = held(shows(ring)).view
    expect([v.s, v.tx, v.name]).toEqual([picked().s, picked().tx, 'pane'])
    expect(v.ty + (ring[1] + ring[3]) * v.s).toBeCloseTo(MIN.h - 10, 6)
  })

  it('goes down in size until a ring wider than the stage fits it', () => {
    const ring: Box = [60, 400, 1400, 40]
    const v = held(shows(ring)).view
    expect(v.s).toBeCloseTo((MIN.w - 20) / 1400, 6)
    expect(inside(ring, v, MIN)).toBe(true)
  })

  it('never goes under half the real size: there the upper left of what it points at is shown', () => {
    const v = held(shows([0, 0, 1500, 940])).view
    expect(v).toEqual({ s: 0.5, tx: 0, ty: 0, name: 'pane' })
  })

  it('leaves a view that is smaller than half already at its size', () => {
    const low: Box = [0, 930, 100, 10]
    const before = picked('wide')
    expect(before.s).toBeLessThan(0.5)
    const v = held(shows(low, { view: ['wide'] })).view
    expect(v.s).toBe(before.s)
    expect(inside(low, v, MIN)).toBe(true)
  })

  it('holds an open list and the part the pointer goes to, but not the part pressed where the step cuts or rests after', () => {
    const list: Box = [600, 780, 150, 60]
    expect(inside(list, held(shows([600, 450, 50, 20], { lists: [{ box: list }] })).view, MIN)).toBe(true)
    const press: Box = [600, 820, 80, 30]
    const pressing = (more: Partial<HeldStep>) => held(shows([600, 450, 50, 20], { acts: [{ do: 'press', over: 2, target: { box: press } }], ...more })).view
    expect(inside(press, pressing({}), MIN)).toBe(true)
    expect(pressing({ cut: true })).toEqual(picked())
    expect(pressing({ rest: 'after' })).toEqual(picked())
  })

  it('takes a ring where it stands in the picture at rest', () => {
    const moved = { box: [1400, 900, 10, 10] as Box, boxBefore: [600, 450, 10, 10] as Box }
    // A step that rests on a press is looked at before it: the ring's place then.
    const onPress = held({ view: ['pane'], acts: [{ do: 'press', over: 2, target: { box: [600, 450, 10, 10] } }], shows: [moved] })
    expect(onPress.view).toEqual(picked())
    expect(held({ view: ['pane'], rest: 'after', acts: [{ do: 'wait' }], shows: [moved] }).view).not.toEqual(picked())
  })

  it('holds each ring that has a view of its own in that view, rings of one view together', () => {
    const at = held({ view: ['pane'], acts: [{ do: 'wait' }], shows: [{ box: [600, 450, 50, 20] }, { box: [10, 500, 100, 40], view: 'side' }, { box: [10, 820, 100, 40], view: 'side' }] })
    expect(at.view).toEqual(picked())
    expect(at.ofRing[0]).toEqual(picked())
    expect(at.ofRing[1]).toEqual(at.ofRing[2])
    for (const box of [[10, 500, 100, 40], [10, 820, 100, 40]] as Box[]) expect(inside(box, at.ofRing[1], MIN)).toBe(true)
    expect(at.ofRing[1].s).toBe(picked('side').s)
  })

  it('is the recorder\'s own rule at both of its stages, on many made-up steps', () => {
    expect(boxes.STAGE_SMALL).toEqual(MIN)
    let seed = 7
    const rand = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    const box = (): Box => [rand(1400), rand(860), 20 + rand(rand(2) ? 200 : 1400), 12 + rand(rand(2) ? 120 : 900)]
    const views: Record<string, PackView> = { a: { b: [0, 0, 1500, 940], min: 0, max: 1 }, b: { b: [262, 318, 790, 588] }, c: { b: [0, 316, 1056, 590], max: 1, min: 0.8, pad: 2 }, d: { b: [600, 500, 40, 20] }, gone: {} }
    const names = ['a', 'b', 'c', 'd', 'gone']
    for (let i = 0; i < 600; i++) {
      const step = {
        view: [names[rand(4)], names[rand(5)]],
        ...(rand(4) === 0 ? { cut: true } : {}),
        ...(rand(3) === 0 ? { rest: 'after' as const } : {}),
        acts: Array.from({ length: 1 + rand(3) }, () => ({ do: (['press', 'wait', 'type', 'right-press'] as const)[rand(4)], ...(rand(2) ? { over: 'o.webp' } : {}), ...(rand(3) ? { target: { box: box() } } : {}) })),
        shows: Array.from({ length: rand(4) }, () => ({ box: box(), ...(rand(3) === 0 ? { boxBefore: box() } : {}), ...(rand(3) === 0 ? { view: names[rand(5)] } : {}) })),
        ...(rand(5) === 0 ? { lists: [{ box: box() }] } : {}),
      }
      for (const stage of [boxes.STAGE, boxes.STAGE_SMALL]) {
        expect(boxes.stepViews(step, views, stage), JSON.stringify(step)).toEqual(stepViews(step, views, stage, boxes.WINDOW))
      }
    }
  })
})
