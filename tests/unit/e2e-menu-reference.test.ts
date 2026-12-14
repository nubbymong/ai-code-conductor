/**
 * 2.1.3-beta.38: D12 of the Snap e2e (tests/e2e/snap-windows.spec.ts) reads
 * each press's picture of the Snap menu's box against two pictures the page
 * takes of that box, the menu open and the menu closed again. Run 49382108133
 * (windows-2025, d8695663c, the named secrets merge, which changes no Snap,
 * overlay or capture code) failed D12 on "every box read: its two page
 * pictures differ" for x20-whole-1 alone: its open and closed pictures did not
 * differ (0 pixels) while its Snap picture showed the bar, so the product held
 * and the reference was stale. In the same run control-whole-2's open picture
 * held Rectangle's hover further into its fade than the other boxes, and the
 * control's copy read seen false there (5261 pixels differing against 3337).
 * The e2e runs only in CI, so this runs the rule the spec now follows
 * (tests/e2e/helpers/menu-reference.ts imports no Playwright) and reads the
 * spec's source for its shape:
 *
 *  - the frames a page picture waits scale with the slowing its part read;
 *  - a reference is taken again until it is fit, at most 5 times: the closed
 *    picture until it differs from the open one, the open picture until two
 *    in a row agree; x20-whole-1's sequence is fit at the second closed
 *    picture, where one picture (the spec before) read 0;
 *  - the spec moves the pointer off the menu before the open picture, keeps
 *    every check D12 had, and fails a reference that never repainted or never
 *    settled by name, ahead of the box reads.
 *
 * Touches no file but the spec it reads: every picture here is made in memory.
 */
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { REFERENCE_FRAMES, REFERENCE_TRIES, pictureUntil, referenceFrames } from '../e2e/helpers/menu-reference'

/** D12's least count of differing pixels for a box to be read (the spec's MENU_MIN_PIXELS). */
const MENU_MIN_PIXELS = 50

/** A picture as the fakes take it: its count of pixels differing from the open picture. */
function taker(sequence: readonly number[]) {
  const log: string[] = []
  let at = 0
  return {
    log,
    take: async (): Promise<number> => { log.push('take'); return sequence[Math.min(at++, sequence.length - 1)] },
    settle: async (): Promise<void> => { log.push('settle') },
  }
}
const differsFromOpen = (differing: number): boolean => differing >= MENU_MIN_PIXELS

describe('the frames a page picture waits', () => {
  it('two on a page not slowed, and on a part slowed 10 times or less', () => {
    expect(REFERENCE_FRAMES).toBe(2)
    expect(referenceFrames(1)).toBe(2)
    expect(referenceFrames(4.65)).toBe(2)
    expect(referenceFrames(10)).toBe(2)
  })
  it('scaled by the slowing read past 10 (run 49382108133 read 37.2 at the 20), at most 6 times as many', () => {
    expect(referenceFrames(37.2)).toBe(7)
    expect(referenceFrames(27.02)).toBe(5)
    expect(referenceFrames(1000)).toBe(12)
  })
  it('two when the slowing is not a number', () => {
    expect(referenceFrames(Number.NaN)).toBe(2)
  })
})

describe('a closed picture is taken again until it differs from the open one', () => {
  it('run 49382108133, x20-whole-1: the first closed picture did not differ (0 pixels); one picture, as the spec took it, reads it as it was', async () => {
    const f = taker([0, 3337])
    const one = await pictureUntil(f.take, differsFromOpen, f.settle, 1)
    expect(one).toEqual({ picture: 0, tries: 1, met: false })
  })
  it('taken again, the second differs: fit at 2 tries, its picture the second', async () => {
    const f = taker([0, 3337])
    expect(await pictureUntil(f.take, differsFromOpen, f.settle)).toEqual({ picture: 3337, tries: 2, met: true })
    expect(f.log).toEqual(['settle', 'take', 'settle', 'take'])
  })
  it('one that differs at once is fit at 1 try (the other 17 boxes of that run)', async () => {
    const f = taker([3337])
    expect(await pictureUntil(f.take, differsFromOpen, f.settle)).toEqual({ picture: 3337, tries: 1, met: true })
  })
  it('one that never differs is taken 5 times, each after its frames, and answers not met, for the spec to fail by name', async () => {
    const f = taker([0])
    expect(REFERENCE_TRIES).toBe(5)
    expect(await pictureUntil(f.take, differsFromOpen, f.settle)).toEqual({ picture: 0, tries: 5, met: false })
    expect(f.log.filter((s) => s === 'take')).toHaveLength(5)
    expect(f.log.filter((s) => s === 'settle')).toHaveLength(5)
  })
})

describe('an open picture is taken again until two in a row agree', () => {
  /** The open pictures as names: two agree when they are the same. */
  const agrees = (picture: string, previous: string | undefined) => previous !== undefined && picture === previous
  function opens(sequence: readonly string[]) {
    let at = 0
    return { take: async () => sequence[Math.min(at++, sequence.length - 1)], settle: async () => undefined }
  }
  it('two at the least: the first has none to agree with', async () => {
    const f = opens(['menu', 'menu'])
    expect(await pictureUntil(f.take, agrees, f.settle)).toEqual({ picture: 'menu', tries: 2, met: true })
  })
  it('a picture from the frame before (x20-whole-1\'s open one) is followed until two agree', async () => {
    const f = opens(['before', 'menu', 'menu'])
    expect(await pictureUntil(f.take, agrees, f.settle)).toEqual({ picture: 'menu', tries: 3, met: true })
  })
  it('pictures that never agree stop at 5, not met', async () => {
    let n = 0
    const take = async () => `frame ${n++}`
    expect(await pictureUntil(take, agrees, async () => undefined)).toEqual({ picture: 'frame 4', tries: 5, met: false })
  })
})

describe('the spec takes its page pictures by the rule, and keeps every check D12 had', () => {
  const spec = fs.readFileSync(path.resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  // Read inside each case, so a part the spec lacks fails that case, not the file.
  const between = (from: string, to: string): string => {
    const a = spec.indexOf(from)
    const b = spec.indexOf(to, a + 1)
    expect(a, from).toBeGreaterThanOrEqual(0)
    expect(b, to).toBeGreaterThan(a)
    return spec.slice(a, b)
  }
  const pressReadingOf = () => between('async function pressReadingMenu(', '/** E2E_HEADLESS')
  const d12Of = () => between("test('D12 MENU OUT OF THE PICTURE", "test('D13 ")
  const menuReadOf = () => between('type MenuRead = {', '\n')

  it('imports the rule from the helper', () => {
    expect(spec).toMatch(/import \{[^}]*\bpictureUntil\b[^}]*\} from '\.\/helpers\/menu-reference'/)
    expect(spec).toMatch(/import \{[^}]*\breferenceFrames\b[^}]*\} from '\.\/helpers\/menu-reference'/)
    expect(spec).toMatch(/import \{[^}]*\bREFERENCE_TRIES\b[^}]*\} from '\.\/helpers\/menu-reference'/)
  })

  it('moves the pointer off the menu before the open picture, and hovers nothing until the closing press', () => {
    const press = pressReadingOf()
    const box = press.indexOf('const menu = await menuBox()')
    const off = press.indexOf('await pointerOffMenu()')
    const openAt = press.indexOf('const openTake = await pictureUntil(')
    const closing = press.indexOf('await snapButton().click()', box)
    expect(box).toBeGreaterThan(0)
    expect(off).toBeGreaterThan(box)
    expect(openAt).toBeGreaterThan(off)
    expect(closing).toBeGreaterThan(openAt)
    expect(press.slice(box, closing)).not.toContain('.hover()')
  })

  it('has the pointer leave by a move, and waits out the menu\'s own transitions, bounded', () => {
    const off = between('async function pointerOffMenu(', '\n}\n')
    expect(off).toContain('page.mouse.move(')
    expect(off).toContain('getAnimations({ subtree: true })')
    expect(off).toContain('const until = performance.now() + boundMs')
    expect(off).toContain('if (running.length === 0 || left <= 0) return')
    expect(off).toMatch(/\}, 1000\)\n/)
  })

  it('takes the closed picture only after the menu is gone, again until it differs from the open one', () => {
    const press = pressReadingOf()
    const gone = press.indexOf('await expect(rectangleItem()).toHaveCount(0, { timeout: CANCEL_MS })')
    const closedAt = press.indexOf('const closedTake = await pictureUntil(')
    expect(gone).toBeGreaterThan(0)
    expect(closedAt).toBeGreaterThan(gone)
    expect(press.slice(closedAt, press.indexOf('\n  )\n', closedAt))).toMatch(/>= MENU_MIN_PIXELS/)
    expect(press).not.toContain('twoFrames()')
  })

  it('waits its part\'s frames before each picture', () => {
    const press = pressReadingOf()
    expect(press).toContain('frames: number')
    expect(press.match(/\(\) => animationFrames\(frames\)/g)).toHaveLength(2)
    const d12 = d12Of()
    expect(d12).toContain('let frames = REFERENCE_FRAMES')
    expect(d12).toContain('frames = referenceFrames(slowed.factor)')
    expect(d12).toContain('answerWith, rate, copy, cpu.set, waitMs, frames')
  })

  it('records the tries of each reference in the box\'s reading, with whether it settled and repainted', () => {
    const read = menuReadOf()
    for (const field of ['frames: number', 'openTries: number', 'settled: boolean', 'tries: number', 'repainted: boolean']) expect(read).toContain(field)
    const press = pressReadingOf()
    expect(press).toContain('openTries: openTake.tries, settled: openTake.met, tries: closedTake.tries, repainted: closedTake.met')
  })

  it('fails a reference that never settled or never repainted by name, ahead of the box reads', () => {
    const d12 = d12Of()
    const settled = d12.indexOf("reads.filter((r) => !r.settled).map((r) => r.label), `every box's open page picture settled")
    const repainted = d12.indexOf("reads.filter((r) => !r.repainted).map((r) => r.label), `every box's closed page picture repainted")
    const read = d12.indexOf("'every box read: its two page pictures differ'")
    expect(settled).toBeGreaterThan(0)
    expect(repainted).toBeGreaterThan(settled)
    expect(read).toBeGreaterThan(repainted)
    expect(d12.slice(repainted, read)).toContain('never repainted, not the menu in a Snap')
  })

  it('keeps every check D12 had, word for word', () => {
    const d12 = d12Of()
    for (const check of [
      "expect(slowing.filter((s) => !s.reached).map(unreachedLine), 'the page slowed to at least 0.8 of each target, within 3 times the target').toEqual([])",
      "expect(reads.filter((r) => r.differing < MENU_MIN_PIXELS).map((r) => r.label), 'every box read: its two page pictures differ').toEqual([])",
      "expect(reads.filter((r) => !r.app).map((r) => r.label), 'every box shows the app, not another window').toEqual([])",
      "expect(reads.filter((r) => r.copy && !r.seen).map((r) => r.label), 'the control: the copy of the menu is seen').toEqual([])",
      "expect(reads.filter((r) => !r.copy && r.seen).map((r) => r.label), 'the menu is in no picture of the slowed page').toEqual([])",
    ]) expect(d12).toContain(check)
    expect(spec).toContain('const MENU_PIXEL_GAP = 48')
    expect(spec).toContain('const MENU_MIN_PIXELS = 50')
    expect(spec).toContain('seen: r.differing >= MENU_MIN_PIXELS && r.nearerOpen * 2 > r.differing')
  })
})
