// @vitest-environment jsdom
/**
 * [host] What of an element shows (scripts/guide-walks/lib/shown.cjs): the
 * recorder's check that a part's words show whole (`uncut`), and the box of a
 * part laid out as its children alone. The status strip leaves a reset time on
 * a second line that its row clips, with no ellipsis: that is a time left out,
 * and no part of the meter's box.
 *
 * jsdom lays nothing out, so each element says where it stands (data-at) and
 * its own words where they do (data-words): left, top, width, height.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
type Shown = { box: { x: number; y: number; width: number; height: number } | null; cut: boolean }
const lib = createRequire(join(WALKS, 'lib', 'shown.cjs'))('./shown.cjs') as { shownOf: (el: Element) => Shown; saidOf: (el: Element) => { name: string; title: string } }
// The page gets the function's text alone, so it is run from its text here.
const shownOf = new Function(`return (${lib.shownOf.toString()})`)() as typeof lib.shownOf
const saidOf = new Function(`return (${lib.saidOf.toString()})`)() as typeof lib.saidOf

const rect = (at: string | null): DOMRect => {
  const [left, top, width, height] = (at ?? '0,0,0,0').split(',').map(Number)
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} } as DOMRect
}
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return rect(this.getAttribute('data-at')) })
  Range.prototype.getClientRects = function (this: Range) { return [rect((this.startContainer.parentElement ?? this.startContainer as Element).getAttribute('data-words'))] as unknown as DOMRectList }
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (Range.prototype as { getClientRects?: unknown }).getClientRects
  document.body.innerHTML = ''
})

const draw = (html: string): Element => {
  document.body.innerHTML = html
  return document.querySelector('#part')!
}
/** A limit's meter as the strip lays it out: its own box is none, and the row of the reset time clips a second line. */
const meter = (time: string): Element => draw(`<div style="overflow: hidden" data-at="0,0,600,28"><span id="part" style="display: contents">
  <span style="display: block" data-at="100,6,40,16" data-words="100,6,40,16">Weekly:</span>
  <span style="display: block" data-at="150,6,30,16" data-words="150,6,30,16">63%</span>
  <span id="row" style="display: flex; overflow-y: clip" data-at="180,6,120,16"><span style="display: block" data-at="${time}" data-words="${time}">resets Jan 2</span></span>
</span></div>`)

describe('what of a part shows', () => {
  it('a meter with its reset time on the line: whole, and the box is all of it', () => {
    expect(shownOf(meter('186,6,70,16'))).toEqual({ cut: false, box: { x: 100, y: 6, width: 200, height: 16 } })
  })

  it('a reset time on the second line its row clips is left out: cut, and no part of the box', () => {
    const el = meter('186,22,70,16')
    expect(getComputedStyle(el.querySelector('#row')!).overflowY, 'jsdom reads the clip').toBe('clip')
    expect(shownOf(el)).toEqual({ cut: true, box: { x: 100, y: 6, width: 200, height: 16 } })
  })

  it('words that run past a box that clips, with no ellipsis, are cut', () => {
    expect(shownOf(draw('<div id="part" style="overflow: hidden" data-at="0,0,60,16" data-words="0,0,110,16">a long line</div>')).cut).toBe(true)
    expect(shownOf(draw('<div id="part" style="overflow: hidden" data-at="0,0,60,16" data-words="0,0,60.6,16">a line</div>')).cut, 'a part of a pixel is not').toBe(false)
  })

  it('words an ellipsis shortens are cut, though the page gives their box as their room', () => {
    const el = draw('<div id="part" style="overflow: hidden; text-overflow: ellipsis" data-at="0,0,60,16" data-words="0,0,60,16">a long line</div>')
    expect(shownOf(el).cut).toBe(false)
    Object.defineProperty(el, 'scrollWidth', { value: 110 })
    Object.defineProperty(el, 'clientWidth', { value: 60 })
    expect(shownOf(el).cut).toBe(true)
  })

  it('a box above it that is laid out as its children alone, or in a line, clips nothing', () => {
    for (const display of ['contents', 'inline']) {
      expect(shownOf(draw(`<div style="display: ${display}; overflow: hidden" data-at="0,0,10,10"><div id="part" data-at="20,0,40,16" data-words="20,0,40,16">words</div></div>`)).cut, display).toBe(false)
    }
  })

  it('a box above it that clips cuts its words on the axis it clips, on either side, and on no other', () => {
    const cut = (axis: 'x' | 'y', words: string): boolean =>
      shownOf(draw(`<div style="overflow-${axis}: clip" data-at="100,100,60,16"><div id="part" data-at="${words}" data-words="${words}">words</div></div>`)).cut
    expect(cut('x', '80,100,60,16'), 'past its left').toBe(true)
    expect(cut('x', '120,100,60,16'), 'past its right').toBe(true)
    expect(cut('y', '100,92,60,16'), 'past its top').toBe(true)
    expect(cut('y', '100,108,60,16'), 'past its bottom').toBe(true)
    expect(cut('y', '80,100,120,16'), 'past both sides of a box that clips up and down only').toBe(false)
    expect(cut('x', '100,92,60,32'), 'past the top and bottom of a box that clips at the sides only').toBe(false)
  })

  it('a part with nothing drawn has no box', () => {
    expect(shownOf(draw('<div id="part" style="display: contents"><span></span></div>')).box).toBeNull()
  })
})

describe('what a part says', () => {
  const { judge } = createRequire(join(WALKS, 'lib', 'shown.cjs'))('./private-text.cjs') as { judge: (where: string, text: string, terms: string[], more: string[]) => { rules: string[] } }

  it('its name and its title are one line each, a title of the box above it too', () => {
    const el = draw('<div title="alex@example.dev&#10;Switch account"><button id="part" aria-label=" Personal\n account ">P</button></div>')
    expect(saidOf(el)).toEqual({ name: 'Personal account', title: 'alex@example.dev Switch account' })
    expect(saidOf(draw('<i id="part"></i>'))).toEqual({ name: '', title: '' })
  })

  it('an address of the examples on a line of its own is not taken for a real one', () => {
    const title = 'alex@example.dev\nSwitch account'
    expect(judge('steps', '', [], [title]).rules, 'its line end taken out, the two lines read as one address').toHaveLength(1)
    expect(judge('steps', '', [], [saidOf(draw(`<i id="part" title="${title}"></i>`)).title]).rules).toEqual([])
  })
})

describe('the recorder', () => {
  const text = readFileSync(join(WALKS, 'record.cjs'), 'utf8')
  it('stops a walk on it where a part is to show whole, and takes the box from it where a part has none', () => {
    expect(text).toContain('if (t.uncut && (await one.evaluate(shownOf)).cut) {')
    expect(text).toContain('(await one.boundingBox()) || (await one.evaluate(shownOf)).box')
    expect(text).toContain('const said = await one.evaluate(saidOf)')
  })
})
