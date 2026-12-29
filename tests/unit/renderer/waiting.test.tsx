// @vitest-environment jsdom
/**
 * The one waiting part (#823, WAIT42 PR 3).
 *
 * src/renderer/components/ui/Waiting.tsx draws every wait of the app in three
 * forms on one line of light: a cover (the window, a pane), a column (a list or
 * a page) and an edge (a row, a card). This file holds what it must do on a fake
 * clock, with nothing waited for in real time:
 *  - the three forms;
 *  - nothing drawn for the first 300 ms, except on a cover;
 *  - the late word at 5 s (8 s where it is asked), and the seconds beside it;
 *  - one timer in all, none left after the last part is gone;
 *  - the seconds read from the clock again when the window is shown after being
 *    hidden (a paused animation lost that time);
 *  - the words, numbers and seconds are the same under reduced motion; only the
 *    light stands still (the stylesheet's rule);
 *  - one live region, announcing a change of word and never the seconds.
 * The motion itself (the two loops) is held by window-motion.test.ts and
 * motion-census.test.ts; every place that waits is held by waiting-part.test.ts.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import fs from 'fs'
import path from 'path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  WaitColumn, WaitCover, WaitEdge, WAIT_APPEAR_MS, WAIT_LATE_MS, WAIT_LATE_SPLASH_MS, waitNumber,
} from '../../../src/renderer/components/ui/Waiting'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STYLES = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')

let host: HTMLElement
let root: Root
let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => visibility === 'hidden' })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const show = (el: React.ReactElement): void => { act(() => { root.render(el) }) }
const tick = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms) }) }
const q = <T extends Element = HTMLElement>(sel: string): T | null => host.querySelector<T>(sel)
const word = (): string | null => q('output')?.textContent ?? null
const since = (): number => Number(q('.wt-sec')?.style.getPropertyValue('--wt-since'))

describe('the three forms', () => {
  it('a column: the line across the top, the word under it, the number at the far end', () => {
    show(<WaitColumn word="Building list" done={339} total={1380} unit="sessions" testId="x-column" appearAfterMs={0} />)
    const el = q('[data-testid="x-column"]')!
    expect(el.getAttribute('data-wait-form')).toBe('column')
    const parts = [...el.children].map((c) => c.className)
    expect(parts[0]).toMatch(/\bwt-line\b/)
    expect(parts[1]).toMatch(/\bwt-text\b/)
    expect(word()).toBe('Building list')
    expect(q('.wt-n')!.textContent).toBe('339 of 1,380 sessions')
    // A real number fills the line under the light.
    expect(el.hasAttribute('data-num')).toBe(true)
    expect(q('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe(String(339 / 1380))
    expect(q('.wt-light')).not.toBeNull()
  })

  it('a column in the middle of a form\'s step: the cover\'s line and the word centred under it, still a column', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} centred testId="mid" />)
    const part = q('[data-testid="mid"]')!
    expect([...part.classList]).toEqual(['wt', 'wt--col', 'wt--mid'])
    expect(part.getAttribute('data-wait-form')).toBe('column')
    const rule = (selector: string) => STYLES.split(`\n${selector} {`)[1]?.split('}')[0] ?? ''
    expect(rule('.wt--mid .wt-line')).toContain('width: 230px')
    expect(rule('.wt--mid')).toContain('justify-items: center')
    for (const part of ['justify-content: center', 'margin-top: 12px', 'padding: 0;', 'font-size: 13px']) expect(rule('.wt--mid .wt-text')).toContain(part)
    expect(rule('.wt--mid .wt-w')).toContain('font-weight: 500')
    show(<WaitColumn word="Loading" appearAfterMs={0} testId="mid" />)
    expect(q('[data-testid="mid"]')!.classList.contains('wt--mid')).toBe(false)
  })

  it('an edge: the line alone on the lower edge, with the word the row has', () => {
    show(<WaitEdge word="Loading" testId="x-edge" appearAfterMs={0} />)
    const el = q('[data-testid="x-edge"]')!
    expect(el.getAttribute('data-wait-form')).toBe('edge')
    expect(q('.wt-line.wt-edge')).not.toBeNull()
    expect(q('.wt-text')).toBeNull()
    expect(word()).toBe('Loading')
    // No number was given: the line only travels, nothing fills it.
    expect(el.hasAttribute('data-num')).toBe(false)
  })

  it('an edge can keep its word out of sight and still announce it', () => {
    show(<WaitEdge word="Restarting" showWord={false} appearAfterMs={0} />)
    expect(q('output')!.className).toMatch(/\bsr-only\b/)
    expect(word()).toBe('Restarting')
  })

  it('an edge on a button that changes to its own busy word draws the line alone: no second word, no seconds', () => {
    show(<WaitEdge word="Deleting" lineOnly appearAfterMs={0} testId="x-line" />)
    expect(q('[data-testid="x-line"]')!.getAttribute('data-wait-form')).toBe('edge')
    expect(q('.wt-line.wt-edge')).not.toBeNull()
    expect(q('output')).toBeNull()
    expect(q('.wt-light')).not.toBeNull()
  })

  it('a cover: the mark, a 230 px line, the word, the step line; it is there at once', () => {
    show(<WaitCover word="Updating" version="2.1.3-beta.42" step="Downloading" done={76} total={152} unit="MB" testId="x-cover" />)
    const el = q('[data-testid="x-cover"]')!
    expect(el.getAttribute('data-wait-form')).toBe('cover')
    expect(q('svg.wt-mark')).not.toBeNull()
    expect(q('.wt-line')).not.toBeNull()
    expect(word()).toBe('Updating')
    expect(q('.wt-ver')!.textContent).toBe('2.1.3-beta.42')
    expect(q('.wt-sub')!.textContent).toBe('Downloading76 of 152 MB')
  })

  it('a number is a real one: none given, none drawn; a total of 0 is not a number', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    expect(q('.wt-n')).toBeNull()
    show(<WaitColumn word="Loading" done={0} total={0} appearAfterMs={0} />)
    expect(q('.wt-n')).toBeNull()
    expect(waitNumber(2, 3, 'closed')).toBe('2 of 3 closed')
    expect(waitNumber(1, 1380, undefined)).toBe('1 of 1,380')
    // Past its total, or below nothing, it is held to the total.
    expect(waitNumber(9, 3, undefined)).toBe('3 of 3')
    expect(waitNumber(-2, 3, undefined)).toBe('0 of 3')
  })

  it('the states: not answering is whole, still, and carries its one action; done is whole', () => {
    const onClick = vi.fn()
    show(<WaitColumn word="Transcripts not answering" state="not-answering" action={{ label: 'Restart', onClick }} />)
    // A state that is already known is said at once.
    expect(q('[data-s="stuck"]')).not.toBeNull()
    expect(q('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe('1')
    const button = q<HTMLButtonElement>('button[data-testid="wait-action"]')!
    expect(button.textContent).toBe('Restart')
    act(() => { button.click() })
    expect(onClick).toHaveBeenCalledTimes(1)
    show(<WaitCover word="Closing" state="done" done={3} total={3} unit="closed" />)
    expect(q('[data-s="done"]')).not.toBeNull()
    expect(q('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe('1')
    expect(q('button')).toBeNull()
  })
})

describe('nothing for the first 300 ms, except on a cover', () => {
  it('a column and an edge draw nothing until 300 ms, then draw', () => {
    show(<><WaitColumn word="Loading" testId="c" /><WaitEdge word="Loading" testId="e" /></>)
    expect(WAIT_APPEAR_MS).toBe(300)
    for (const id of ['c', 'e']) {
      const el = q(`[data-testid="${id}"]`)!
      expect(el.textContent, id).toBe('')
      expect(el.querySelector('.wt-line'), id).toBeNull()
    }
    tick(299)
    expect(q('[data-testid="c"]')!.textContent).toBe('')
    tick(1)
    expect(q('[data-testid="c"]')!.textContent).toBe('Loading')
    expect(q('[data-testid="e"]')!.textContent).toBe('Loading')
    expect(q('[data-testid="c"] .wt-line')).not.toBeNull()
  })

  it('a cover is there at once; a state already known (not answering) is said at once', () => {
    show(<WaitCover word="Closing" testId="cv" />)
    expect(q('[data-testid="cv"]')!.textContent).toBe('Closing')
    show(<WaitColumn word="Transcripts not answering" state="not-answering" testId="na" />)
    expect(q('[data-testid="na"]')!.textContent).toBe('Transcripts not answering')
  })

  it('a wait that ends before 300 ms never drew anything', () => {
    show(<WaitColumn word="Loading" testId="c" />)
    tick(200)
    act(() => { root.render(<div data-testid="the-list">rows</div>) })
    tick(1000)
    expect(host.querySelector('.wt-line')).toBeNull()
    expect(host.textContent).toBe('rows')
  })
})

describe('the late word and the seconds', () => {
  it('at 5 s the word turns late and the seconds count beside it; before, neither', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    expect(WAIT_LATE_MS).toBe(5000)
    expect(word()).toBe('Loading')
    expect(q('.wt-sec')).toBeNull()
    tick(4999)
    expect(word()).toBe('Loading')
    expect(q('.wt-sec')).toBeNull()
    tick(1)
    expect(word()).toBe('Still loading')
    expect(q('[data-s="late"]')).not.toBeNull()
    // The seconds start from the time that has passed, as a negative delay of a stepped column of digits.
    expect(since()).toBeCloseTo(5, 1)
    expect(q('.wt-sec')!.getAttribute('aria-hidden')).toBe('true')
    // Ten digits in the units column, and the tens.
    expect(q('.wt-sec .wt-d:not(.wt-d10) i')!.children).toHaveLength(10)
    expect(q('.wt-sec .wt-d10 i')!.children).toHaveLength(10)
  })

  it('the late word is the part\'s own when it is given, and 8 s on the splash', () => {
    show(<WaitColumn word="Starting" late="Still starting up" lateAfterMs={WAIT_LATE_SPLASH_MS} appearAfterMs={0} />)
    expect(WAIT_LATE_SPLASH_MS).toBe(8000)
    tick(5000)
    expect(word()).toBe('Starting')
    tick(2999)
    expect(word()).toBe('Starting')
    tick(1)
    expect(word()).toBe('Still starting up')
  })

  it('with a real number there is no late word: the number is the answer, and the word stays', () => {
    show(<WaitColumn word="Building list" done={10} total={100} unit="sessions" appearAfterMs={0} />)
    tick(60_000)
    expect(word()).toBe('Building list')
    expect(q('.wt-sec')).toBeNull()
  })

  it('a cover that counts shows its seconds from the start, when it is asked to', () => {
    show(<WaitCover word="Closing" step="Sessions" done={1} total={3} unit="closed" seconds />)
    expect(q('.wt-sec')).not.toBeNull()
    expect(since()).toBe(0)
    tick(3000)
    // A column that steps carries the time that has passed from its own start: it was set once, not once a second.
    expect(since()).toBe(0)
  })

  it('past 99 seconds the digits do not wrap back to nothing: it says 99+', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(99_999)
    expect(q('.wt-sec .wt-d')).not.toBeNull()
    tick(1)
    expect(q('.wt-sec')!.textContent).toBe('99+ s')
    expect(q('.wt-sec .wt-d')).toBeNull()
  })

  it('a number that arrives after the late word ends it: the late word is only for a wait with no number to show for it', () => {
    show(<WaitColumn word="Building list" appearAfterMs={0} />)
    tick(6000)
    expect(word()).toBe('Still building list')
    expect(q('.wt-sec')).not.toBeNull()
    // The count comes in at 6 s: the word, the seconds and the number never stand together.
    show(<WaitColumn word="Building list" done={3} total={10} unit="files" appearAfterMs={0} />)
    expect(word()).toBe('Building list')
    expect(q('.wt-sec')).toBeNull()
    expect(q('.wt-n')!.textContent).toBe('3 of 10 files')
    expect(q('[data-s="late"]')).toBeNull()
    expect(q('[data-s="work"]')).not.toBeNull()
    // It stays so while the number is there, however long.
    tick(30_000)
    expect(word()).toBe('Building list')
    expect(q('.wt-sec')).toBeNull()
  })

  it('a number that goes again after the late point finds the wait late again, counting from its own start', () => {
    show(<WaitColumn word="Building list" appearAfterMs={0} />)
    tick(6000)
    show(<WaitColumn word="Building list" done={3} total={10} appearAfterMs={0} />)
    tick(2000)
    show(<WaitColumn word="Building list" appearAfterMs={0} />)
    expect(word()).toBe('Still building list')
    // 8 s have passed since the wait began, not the 5 s at which it first turned late.
    expect(since()).toBeCloseTo(8, 1)
  })

  it('a word that changes with the part still mounted keeps the clock of the wait', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(4000)
    show(<WaitColumn word="Building list" appearAfterMs={0} />)
    tick(1000)
    expect(word()).toBe('Still building list')
  })
})

describe('one timer in all', () => {
  it('any number of parts share one timer, and none is left when the last is gone', () => {
    expect(vi.getTimerCount()).toBe(0)
    show(<><WaitColumn word="Loading" /><WaitColumn word="Building list" /><WaitEdge word="Loading" /><WaitCover word="Closing" /></>)
    expect(vi.getTimerCount()).toBe(1)
    tick(300)
    expect(vi.getTimerCount()).toBe(1)
    tick(5000)
    expect(vi.getTimerCount()).toBe(1)
    // One part goes; the rest keep the one timer.
    show(<WaitColumn word="Loading" />)
    expect(vi.getTimerCount()).toBe(1)
    act(() => { root.unmount() })
    expect(vi.getTimerCount()).toBe(0)
    root = createRoot(host)
  })

  it('a part that has nothing more to say holds no timer: not answering, done, and a number that answers', () => {
    show(<><WaitColumn word="Not answering" state="not-answering" /><WaitCover word="Closing" state="done" /><WaitColumn word="Building" done={1} total={3} appearAfterMs={0} /></>)
    // The one deadline left is the 100 s mark of the part that has a number? No: a number needs no late word; no timer at all.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('no timer per second and none per frame: a minute passes with the one timer', () => {
    show(<WaitColumn word="Loading" />)
    let fired = 0
    const real = globalThis.setTimeout
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => { fired++; return real(fn, ms) }) as typeof setTimeout)
    tick(60_000)
    spy.mockRestore()
    // The deadlines: 300 ms (drawn), 5 s (late), 100 s is not reached. Two re-arms at most.
    expect(fired).toBeLessThanOrEqual(2)
  })
})

describe('the seconds after a hidden spell', () => {
  const setVisibility = (v: DocumentVisibilityState): void => {
    visibility = v
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  }

  it('a paused animation lost the hidden time: on the way back the start is read from the clock again', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(6000)
    expect(since()).toBeCloseTo(5, 1)
    setVisibility('hidden')
    tick(14_000)
    setVisibility('visible')
    // Not the 5 s of before, nor the 6: the 20 s that have passed.
    expect(since()).toBeCloseTo(20, 1)
    expect(word()).toBe('Still loading')
  })

  it('a window that is only blurred is not a hidden spell: the column keeps running and is not set again', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(6000)
    const column = q('.wt-sec')
    act(() => { window.dispatchEvent(new Event('blur')) })
    tick(3000)
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(q('.wt-sec')).toBe(column)
    expect(since()).toBeCloseTo(5, 1)
  })

  it('a part that has gone listens no more', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(6000)
    act(() => { root.unmount() })
    root = createRoot(host)
    setVisibility('hidden')
    setVisibility('visible')
    expect(host.textContent).toBe('')
  })
})

describe('reduced motion', () => {
  it('only the light stands still: the words, the numbers and the seconds are the same', () => {
    const asked: string[] = []
    vi.stubGlobal('matchMedia', (query: string) => { asked.push(query); return { matches: /reduce/.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined } })
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    tick(5000)
    // The part never branches on the setting itself: the stylesheet does.
    expect(word()).toBe('Still loading')
    expect(q('.wt-sec')).not.toBeNull()
    expect(asked).toEqual([])
    vi.unstubAllGlobals()
    const media = /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.wt-light[^}]*\}/.exec(STYLES)?.[0] ?? ''
    expect(media).toMatch(/\.wt-light\s*\{[^}]*animation:\s*none/)
    // The light is centred on the line, a lit line, still.
    expect(media).toMatch(/transform:\s*translateX\(-50%\)/)
    // Nothing of the digits is in that rule: the seconds still step.
    expect(media).not.toMatch(/\.wt-d\b/)
  })
})

describe('the live region', () => {
  it('one polite region per part, holding the word alone; a change of word is one announcement; the seconds are never in it', () => {
    show(<WaitColumn word="Loading" appearAfterMs={0} />)
    const regions = host.querySelectorAll('output, [role="status"], [aria-live]')
    expect(regions).toHaveLength(1)
    const region = regions[0]
    // An <output> is a status region by its own meaning (polite, atomic).
    expect(region.tagName).toBe('OUTPUT')
    const seen: string[] = []
    const watch = new MutationObserver(() => { seen.push(region.textContent ?? '') })
    watch.observe(region, { childList: true, characterData: true, subtree: true })
    tick(5000)
    const announced = watch.takeRecords()
    watch.disconnect()
    expect(announced.length).toBeGreaterThan(0)
    expect(region.textContent).toBe('Still loading')
    // The seconds sit beside it, hidden from a reader, never inside it.
    expect(region.querySelector('.wt-sec')).toBeNull()
    expect(region.textContent).not.toMatch(/\d/)
    expect(q('.wt-sec')!.closest('output')).toBeNull()
    expect(q('.wt-sec')!.getAttribute('aria-hidden')).toBe('true')
    // The line and the light are drawn, not read.
    expect(q('.wt-line')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('the region is there before its word: a reader that announces only what changes in a region that already exists says the first word too', () => {
    // A region created holding its word is not a change of anything; it is created empty and the word is put in it.
    for (const [form, el] of [
      ['column', <WaitColumn key="c" word="Loading" />],
      ['edge', <WaitEdge key="e" word="Loading" />],
      ['cover', <WaitCover key="v" word="Loading" />],
    ] as const) {
      act(() => { root.unmount() })
      host.replaceChildren()
      root = createRoot(host)
      const records: MutationRecord[] = []
      const watch = new MutationObserver((r) => { records.push(...r) })
      watch.observe(host, { childList: true, subtree: true, characterData: true })
      show(el)
      tick(300)
      records.push(...watch.takeRecords())
      watch.disconnect()
      const region = q('output')!
      expect(region.textContent, form).toBe('Loading')
      // The word came into a region that was already in the page: a change inside it, seen by a reader.
      expect(records.some((r) => r.target === region && (r.type === 'characterData' || r.addedNodes.length > 0)), form).toBe(true)
    }
  })

  it('a count that changes four times a second is not announced: the number is outside the region', () => {
    show(<WaitColumn word="Building list" done={1} total={10} appearAfterMs={0} />)
    expect(q('output')!.textContent).toBe('Building list')
    expect(q('output')!.contains(q('.wt-n'))).toBe(false)
    show(<WaitColumn word="Building list" done={2} total={10} appearAfterMs={0} />)
    expect(q('output')!.textContent).toBe('Building list')
  })
})
