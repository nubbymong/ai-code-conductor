/**
 * [host] The view rules of a recorded step (scripts/guide-walks/lib/boxes.cjs),
 * held on made-up boxes: the approved page's stage and its choice of a view,
 * the thing a step names wholly inside it and in the picture the step rests on,
 * a size between 0.6 and 1.25 of real, no nearly empty picture, the pointer's
 * way, and dark and light resting on the same moment. The recorder runs the
 * same checks on the real boxes, and a fault stops the walk by the step's name.
 *
 * Pure functions; no browser, no file.
 */
import { describe, it, expect } from 'vitest'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const LIB = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks', 'lib')
const req = createRequire(join(LIB, 'boxes.cjs'))
type Box = [number, number, number, number]
type Views = Record<string, { b: Box; pad?: number; min?: number; max?: number }>
type View = { s: number; tx: number; ty: number; name: string }
type Step = Record<string, unknown>
const B = req('./boxes.cjs') as {
  STAGE: { w: number; h: number }
  STAGE_SMALL: { w: number; h: number }
  faultsAt: (step: Step, views: Views) => string[]
  pickView: (names: string[], views: Views) => View | null
  inside: (box: Box, view: View) => boolean
  aim: (box: Box, how?: string) => [number, number]
  restsOn: (step: Step) => 'before' | 'over' | 'after'
  restPicture: (step: Step) => string
  faultsOf: (step: Step, views: Views) => string[]
  ringsOf: (step: Step) => unknown[]
  oneColourShare: (rgba: Uint8Array) => number
  stageShare: (rgba: Uint8Array, covered: number) => number
  themesAgree: (dark: Step[], light: Step[], views: { dark: Views; light: Views }) => string[]
  together: (parts: Step[]) => Step
  RING_GAP: number
}

const views: Views = {
  side: { b: [0, 40, 256, 800] },
  dialog: { b: [300, 140, 900, 600], min: 0.75, max: 1 },
  whole: { b: [0, 0, 1500, 940], min: 0, max: 1 },
  chip: { b: [600, 500, 40, 20] },
}
const press = (box: Box, extra: Record<string, unknown> = {}) => ({ do: 'press', target: { box, name: 'Launch' }, before: 'b.webp', over: 'o.webp', ...extra })
const step = (extra: Record<string, unknown> = {}) => ({ n: 1, title: 'Launch it', view: ['dialog'], acts: [press([400, 300, 100, 30])], after: 'a.webp', ...extra })

describe('the stage’s view, as the approved page takes it', () => {
  it('is 930 by 618 in a 1500 by 940 window', () => {
    expect(B.STAGE).toEqual({ w: 930, h: 618 })
  })

  it('is 738 by 420 at the smallest window the app takes, 1280 by 720', () => {
    expect(B.STAGE_SMALL).toEqual({ w: 738, h: 420 })
  })

  it('takes the first view that fits at a readable size, never larger than its own limit or 1.25', () => {
    expect(B.pickView(['dialog'], views)).toMatchObject({ name: 'dialog', s: 1 })
    expect(B.pickView(['chip'], views)!.s).toBe(1.25)
    expect(B.pickView(['whole', 'dialog'], views)!.name).toBe('whole')
    expect(B.pickView(['nothing', 'side'], views)!.name).toBe('side')
    expect(B.pickView(['nothing'], views)).toBeNull()
  })

  it('knows what is wholly inside it', () => {
    const view = B.pickView(['dialog'], views)!
    expect(B.inside([320, 150, 100, 30], view)).toBe(true)
    expect(B.inside([1190, 150, 60, 30], view)).toBe(false)
  })

  it('puts the pointer beside, under, in or at the part, never on its words', () => {
    const box: Box = [100, 100, 200, 40]
    expect(B.aim(box, 'at')).toEqual([100, 100])
    expect(B.aim(box, 'by')).toEqual([298, 139])
    expect(B.aim(box, 'under')).toEqual([200, 142])
    expect(B.aim(box, 'in')).toEqual([210, 124.8])
    expect(B.aim(box, 'type')).toEqual([260, 126])
    expect(B.aim(box)).toEqual([216, 125])
  })
})

describe('what a step rests on', () => {
  it('a press rests on the press, whether or not the pointer then leaves; everything else on the screen as it stands', () => {
    expect(B.restsOn(step())).toBe('over')
    expect(B.restPicture(step())).toBe('o.webp')
    expect(B.restsOn(step({ acts: [press([0, 0, 1, 1], { leave: true })] }))).toBe('over')
    // With no picture of the pointer on the part, the screen before the press.
    expect(B.restsOn(step({ acts: [press([0, 0, 1, 1], { over: undefined })] }))).toBe('before')
    expect(B.restsOn(step({ acts: [{ do: 'rest', leave: true, over: 'o.webp', target: { box: [0, 0, 1, 1] } }] }))).toBe('after')
    expect(B.restsOn(step({ rest: 'after' }))).toBe('after')
    expect(B.restsOn(step({ acts: [{ do: 'type', target: { box: [0, 0, 1, 1] } }] }))).toBe('after')
    expect(B.restsOn(step({ acts: [] }))).toBe('after')
    expect(B.restPicture(step({ rest: 'after' }))).toBe('a.webp')
  })
})

describe('the rules on a step’s boxes', () => {
  it('a step whose thing is in the stage at a readable size has no fault', () => {
    expect(B.faultsOf(step(), views)).toEqual([])
  })

  it('the thing named is wholly inside the stage', () => {
    expect(B.faultsOf(step({ acts: [press([1150, 300, 200, 30])] }), views).join()).toMatch(/"Launch" is not wholly inside/)
    expect(B.faultsOf(step({ shows: [{ box: [0, 0, 100, 30], name: 'New', in: ['before', 'after'] }] }), views).join()).toMatch(/"New" is not wholly inside/)
  })

  it('a show may look through a view of its own', () => {
    expect(B.faultsOf(step({ shows: [{ box: [20, 100, 100, 30], name: 'New', view: 'side', in: ['before', 'after'] }] }), views)).toEqual([])
  })

  it('the size is between 0.6 and 1.25 of real', () => {
    expect(B.faultsOf(step({ view: ['whole'], acts: [], shows: [] }), { whole: { b: [0, 0, 1900, 940], min: 0, max: 1 } }).join()).toMatch(/size 0\.48/)
  })

  it('a view no part of which was on the screen is a fault', () => {
    expect(B.faultsOf(step({ view: ['gone'] }), views).join()).toMatch(/no part of its views/)
  })

  it('what the step names is in the picture it rests on', () => {
    const onlyAfter = { box: [400, 300, 10, 10] as Box, name: 'Saved', in: ['after'] }
    expect(B.faultsOf(step({ shows: [onlyAfter] }), views).join()).toMatch(/"Saved" is not in the picture at rest/)
    const onlyBefore = { box: [400, 300, 10, 10] as Box, name: 'Draft', in: ['before'] }
    expect(B.faultsOf(step({ rest: 'after', shows: [onlyBefore] }), views).join()).toMatch(/"Draft" is not in the picture at rest/)
  })

  it('a list open in the picture at rest is wholly inside it', () => {
    expect(B.faultsOf(step({ lists: [{ name: 'Model', box: [400, 300, 150, 180] }] }), views)).toEqual([])
    expect(B.faultsOf(step({ lists: [{ name: 'Model', box: [400, 600, 150, 300] }] }), views).join()).toMatch(/the open list "Model" is not wholly inside/)
  })

  it('a press that rests on the press rings the part where it was before it', () => {
    const moved = { box: [1400, 900, 10, 10] as Box, boxBefore: [400, 300, 10, 10] as Box, name: 'Row', in: ['before', 'after'] }
    expect(B.faultsOf(step({ shows: [moved] }), views)).toEqual([])
  })

  it('an act’s part is in view, but not where the step cuts to another screen', () => {
    const out = [press([10, 10, 30, 10]), { do: 'wait' }]
    const shows = [{ box: [400, 300, 10, 10] as Box, name: 'Context', in: ['after'] }]
    expect(B.faultsOf(step({ acts: out, shows }), views).join()).toMatch(/pressed at step/)
    expect(B.faultsOf(step({ acts: out, shows, cut: true, rest: 'after' }), views)).toEqual([])
  })

  it('a step that cuts and names nothing rings nothing, the part pressed being gone', () => {
    const out = [press([10, 10, 30, 10])]
    expect(B.ringsOf(step({ acts: out, shows: [], cut: true, rest: 'after' }))).toEqual([])
    expect(B.faultsOf(step({ acts: out, shows: [], cut: true, rest: 'after' }), views)).toEqual([])
    // One that rests on the press still rings what is pressed.
    expect(B.ringsOf(step({ acts: out, shows: [], cut: true }))).toHaveLength(1)
  })
})

describe('no nearly empty picture', () => {
  const rgba = (dots: number, total = 1000) => {
    const out = new Uint8Array(total * 4)
    for (let i = 0; i < total; i++) out.set(i < dots ? [200, 120, 40, 255] : [30, 30, 46, 255], i * 4)
    return out
  }

  it('is the share of the stage that is one colour, the coding’s noise counted with it', () => {
    expect(B.oneColourShare(rgba(100))).toBeCloseTo(0.9)
    const noisy = rgba(0)
    for (let i = 0; i < noisy.length; i += 8) noisy[i] += 2
    expect(B.oneColourShare(noisy)).toBe(1)
  })

  it('counts the stage’s own ground round a window smaller than it', () => {
    expect(B.stageShare(rgba(500), 1)).toBeCloseTo(0.5)
    expect(B.stageShare(rgba(500), 0.1)).toBeCloseTo(0.9)
  })
})

describe('dark and light rest on the same moment', () => {
  const both = { dark: views, light: views }
  it('the same steps resting the same way', () => {
    expect(B.themesAgree([step()], [step()], both)).toEqual([])
  })

  it('a step that rests otherwise, or with another view, is named', () => {
    expect(B.themesAgree([step()], [step({ rest: 'after' })], both).join()).toMatch(/step 1/)
    expect(B.themesAgree([step()], [step()], { dark: views, light: { ...views, dialog: { b: [0, 0, 1500, 940], min: 0, max: 1 } } }).join()).toMatch(/step 1/)
    expect(B.themesAgree([step(), step({ n: 2 })], [step()], both).join()).toMatch(/2 steps in dark and 1 in light/)
  })
})

describe('one ring round several parts of the app', () => {
  const part = (name: string, box: Box, extra: Record<string, unknown> = {}) => ({ name, box, boxBefore: box, in: ['before', 'after'], ...extra })
  const ringed = (...parts: ReturnType<typeof part>[]) => step({ rest: 'after', shows: [B.together(parts)] })

  it('is their common frame, where it was before the acts too', () => {
    const ring = B.together([part('5h', [400, 300, 100, 16]), part('Weekly', [512, 300.2, 80, 16])])
    expect(ring).toMatchObject({ name: '5h', box: [400, 300, 192, 16.2], boxBefore: [400, 300, 192, 16.2], in: ['before', 'after'] })
    expect((ring.parts as { name: string }[]).map((p) => p.name)).toEqual(['5h', 'Weekly'])
    expect(B.faultsOf(ringed(part('5h', [400, 300, 100, 16]), part('Weekly', [512, 300, 80, 16])), views)).toEqual([])
    expect(B.ringsOf(ringed(part('Rows', [400, 300, 100, 32]), part('More rows', [400, 333, 100, 32])))).toHaveLength(1)
  })

  it('takes parts at most 64 pixels apart, each near one of the others, side by side or one under another', () => {
    expect(B.RING_GAP).toBe(64)
    // A chain: the first and the last are far apart, each step between them is not.
    expect(B.faultsOf(ringed(part('a', [400, 300, 50, 16]), part('b', [514, 300, 50, 16]), part('c', [628, 300, 50, 16])), views)).toEqual([])
    expect(B.faultsOf(ringed(part('a', [400, 300, 50, 16]), part('b', [400, 380, 50, 16])), views)).toEqual([])
    // Named in another order, the chain still holds.
    expect(B.faultsOf(ringed(part('a', [400, 300, 50, 16]), part('c', [628, 300, 50, 16]), part('b', [514, 300, 50, 16])), views)).toEqual([])
  })

  it.each([
    ['beside', [515, 300, 50, 16] as Box],
    ['below', [400, 381, 50, 16] as Box],
  ])('refuses a part that stands further off, %s the others, by its name', (_where, box) => {
    expect(B.faultsOf(ringed(part('Account', [400, 300, 50, 16]), part('Model', box)), views)).toEqual(['"Model" is more than 64 px from the rest of its ring'])
  })

  it('names the part that is not in the picture it rests on', () => {
    const gone = part('Saved', [452, 300, 50, 16], { in: ['before'], boxBefore: undefined })
    expect(B.faultsOf(ringed(part('Draft', [400, 300, 50, 16]), gone), views)).toEqual(['"Saved" is not in the picture at rest'])
  })

  it('has to stand wholly inside the picture as one', () => {
    expect(B.faultsOf(ringed(part('a', [1150, 300, 40, 16]), part('b', [1196, 300, 40, 16])), views).join()).toMatch(/"a" is not wholly inside/)
  })
})

describe('both sizes of the stage', () => {
  it('a step whose ring the small stage would cut passes: there the picture moves to it, as the page does', () => {
    const low = step({ acts: [{ do: 'wait' }], shows: [{ box: [600, 660, 100, 40] as Box, name: 'Row', in: ['before', 'after'] }] })
    expect(B.faultsOf(low, views)).toEqual([])
    expect(B.faultsAt(low, views)).toEqual([])
  })

  it('a part longer than the small stage even at half the real size stands by its upper left, which is no fault', () => {
    const panel = step({ view: ['side'], acts: [{ do: 'wait' }], shows: [{ box: [0, 0, 360, 940] as Box, name: 'Detail', in: ['before', 'after'] }] })
    expect(B.faultsOf(panel, { side: { b: [0, 0, 500, 940] } })).toEqual([])
    expect(B.faultsAt(panel, { side: { b: [0, 0, 500, 940] } })).toEqual([])
  })

  it('parts that cannot be held together at half the real size are a fault of the small stage, named', () => {
    const apart = step({ view: ['whole'], acts: [{ do: 'wait' }], shows: [{ box: [0, 0, 100, 40] as Box, name: 'Top', in: ['before', 'after'] }, { box: [1400, 900, 100, 40] as Box, name: 'Foot', in: ['before', 'after'] }] })
    const near = { whole: { b: [200, 100, 900, 600] as Box } }
    expect(B.faultsAt(apart, near).join()).toMatch(/at the small stage: "Foot" is not wholly inside/)
  })

  // A view that may show the whole window (min 0) is under half the real size on the small stage, and the page shows it
  // so, with everything in the picture. That is the view's own size, not one the page brought it down to.
  it('a whole window view with no floor is no fault of the small stage', () => {
    const all = { whole: { b: [0, 0, 1500, 940] as Box, min: 0 } }
    const s = step({ view: ['whole'], acts: [{ do: 'wait' }], shows: [{ box: [1400, 900, 100, 40] as Box, name: 'Foot', in: ['before', 'after'] }] })
    expect(B.faultsAt(s, all)).toEqual([])
  })

  it('the large stage is judged by the view as it is picked, so a walk still says where to look', () => {
    const out = step({ acts: [press([1150, 300, 200, 30])] })
    expect(B.faultsAt(out, views).join()).toMatch(/^"Launch" is not wholly inside the picture/)
  })
})
