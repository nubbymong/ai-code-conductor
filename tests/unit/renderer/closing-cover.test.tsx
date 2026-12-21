// @vitest-environment jsdom
/**
 * The cover of a close and of an update says what they are doing and how far they got (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * The waiting part's cover (closing-wait) takes its words from the steps main sends on app:step: a close reads Saving sessions, then
 * "Sessions, 1 of 3 closed, 2 kept" with the seconds; an update reads Saving sessions, Checking release, "Downloading, 76 of 152 MB",
 * Checking download, Sessions with the number it keeps, Opening Setup, and the part's late word if Setup is slow to answer. Every step is
 * a part of its own (the light and the seconds start again with it), and the cover is drawn at once. The words are one to three; no sentence.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import React, { act } from 'react'
import { expectPart, startKit, type Kit } from './waiting-places-kit'
import type { AppStep } from '../../../src/shared/app-steps'
import { ClosingCover } from '../../../src/renderer/components/ClosingCover'

let kit: Kit
let heard: Set<(s: AppStep) => void>
let last: AppStep | null
let forgotten: number

function putSteps(offered: string | null = '2.1.3-beta.41'): void {
  heard = new Set()
  last = null
  forgotten = 0
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    steps: {
      on: (cb: (s: AppStep) => void) => { heard.add(cb); if (last) cb(last); return () => { heard.delete(cb) } },
      forget: () => { forgotten++ },
    },
    update: { getVersion: () => Promise.resolve(offered) },
  }
  ;(window as unknown as { electronPlatform?: string }).electronPlatform = 'win32'
}
/** Main says a step (the preload keeps it and hands it to every subscriber). */
const say = async (step: AppStep): Promise<void> => {
  last = step
  await act(async () => { for (const cb of [...heard]) cb(step) })
}
const show = async (el: React.ReactElement): Promise<void> => { await kit.draw(el) }

const cover = (): HTMLElement => kit.q('[data-testid="closing-wait"]')!
const words = (): string[] => [...cover().querySelectorAll('output')].map((o) => o.textContent ?? '')
const sub = (): HTMLElement | null => cover().querySelector('.wt-sub')
const stepText = (): string => sub()?.querySelector('span')?.textContent ?? ''
const number = (): string | null => cover().querySelector('[data-wait-number]')?.textContent ?? null
const note = (): string | null => cover().querySelector('[data-wait-note]')?.textContent ?? null
const hasSeconds = (): boolean => cover().querySelector('.wt-sec') !== null

beforeEach(() => { kit = startKit(); putSteps() })
afterEach(() => { kit.end() })

describe('a close', () => {
  it('is the part, in its cover form, named closing-wait, and says Closing; an update says Updating (the registry of the places draws it here)', async () => {
    await show(<ClosingCover updating={false} saves />)
    expectPart(kit.host, 'cover', 'Closing', 'closing-wait')
    await show(<ClosingCover updating saves />)
    expectPart(kit.host, 'cover', 'Updating', 'closing-wait')
  })

  it('is the waiting part\'s cover with its light, drawn at once, and says Closing and Saving sessions while the window saves', async () => {
    await show(<ClosingCover updating={false} saves />)
    expect(cover().getAttribute('data-wait-form')).toBe('cover')
    expect(cover().querySelector('.wt-light')).not.toBeNull()
    await kit.tick(0)
    expect(words()).toContain('Closing')
    expect(stepText()).toBe('Saving sessions')
    expect(cover().querySelector('.wt-ver')).toBeNull()
  })

  it('says only Closing when nothing is saved (Close sessions): no step the window has not taken', async () => {
    await show(<ClosingCover updating={false} saves={false} />)
    await kit.tick(0)
    expect(words()).toContain('Closing')
    expect(sub()).toBeNull()
  })

  it('"Sessions, 1 of 3 closed, 2 kept" and the seconds, and the line fills by the sessions closed', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 1, kept: 2, total: 3 })
    expect(stepText()).toBe('Sessions')
    expect(number()).toBe('1 of 3 closed')
    expect(note()).toBe('2 kept')
    expect(hasSeconds()).toBe(true)
    const fill = cover().querySelector<HTMLElement>('.wt-fill')!
    expect(fill.style.getPropertyValue('--wt-f')).toBe(String(1 / 3))
  })

  it('a count that moves is the same part: the seconds go on counting, the light is not restarted', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 0, kept: 0, total: 3 })
    const sec = cover().querySelector('.wt-sec')
    await say({ step: 'sessions', closed: 2, kept: 0, total: 3 })
    expect(number()).toBe('2 of 3 closed')
    expect(cover().querySelector('.wt-sec')).toBe(sec)
  })

  it('sessions that are all kept: Sessions and the kept count, no number of closed and no line to fill', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 0, kept: 2, total: 0 })
    expect(stepText()).toBe('Sessions')
    expect(number()).toBeNull()
    expect(note()).toBe('2 kept')
  })

  it('when every session is closed the part is done: its line whole and green, the number as it was (design: the line ends whole and green)', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 2, kept: 1, total: 3 })
    expect(cover().getAttribute('data-s')).toBe('work')
    await say({ step: 'sessions', closed: 3, kept: 1, total: 3 })
    expect(cover().getAttribute('data-s')).toBe('done')
    expect(cover().querySelector<HTMLElement>('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe('1')
    expect(number()).toBe('3 of 3 closed')
    expect(note()).toBe('1 kept')
    // A window that stays, or comes back, after every session has ended shows it whole: it is still the same part.
    expect(cover().querySelector('.wt-sec')).toBeNull()
  })

  it('sessions that are all kept have nothing left to close: the part is done at once; a count that has not reached its total never is', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 0, kept: 2, total: 0 })
    expect(cover().getAttribute('data-s')).toBe('done')
    await say({ step: 'sessions', closed: 0, kept: 0, total: 3 })
    expect(cover().getAttribute('data-s')).toBe('work')
  })

  it('no other step is ever done by itself: an update\'s Opening Setup and the download stay working until main says the next word', async () => {
    await show(<ClosingCover updating saves />)
    for (const step of [{ step: 'saving' }, { step: 'checking-release' }, { step: 'downloading', done: 1_000_000, total: 1_000_000 }, { step: 'checking-download' }, { step: 'keeping', kept: 3 }, { step: 'opening-setup' }] as AppStep[]) {
      await say(step)
      expect(cover().getAttribute('data-s'), step.step).not.toBe('done')
    }
  })

  it('no kept count is said when none is kept', async () => {
    await show(<ClosingCover updating={false} saves />)
    await say({ step: 'sessions', closed: 1, kept: 0, total: 2 })
    expect(note()).toBeNull()
  })
})

describe('an update', () => {
  it('says Updating with the version it installs, and Saving sessions first', async () => {
    await show(<ClosingCover updating saves />)
    await kit.tick(0)
    expect(words()).toContain('Updating')
    expect(stepText()).toBe('Saving sessions')
    expect(cover().querySelector('.wt-ver')?.textContent).toBe('2.1.3-beta.41')
  })

  it('shows no version pill when none is offered, and no step when nothing was saved (an update with no session open)', async () => {
    putSteps(null)
    await show(<ClosingCover updating saves={false} />)
    await kit.tick(0)
    expect(cover().querySelector('.wt-ver')).toBeNull()
    expect(sub()).toBeNull()
  })

  it('walks the steps in their order, each in the word the design gives it', async () => {
    await show(<ClosingCover updating saves />)
    const read: string[] = []
    const seen = (): void => { read.push([stepText(), number(), note()].filter(Boolean).join(' | ')) }
    await say({ step: 'checking-release' }); seen()
    await say({ step: 'downloading', done: 0, total: 152_000_000 }); seen()
    await say({ step: 'downloading', done: 76_000_000, total: 152_000_000 }); seen()
    await say({ step: 'checking-download' }); seen()
    await say({ step: 'keeping', kept: 5 }); seen()
    await say({ step: 'opening-setup' }); seen()
    expect(read).toEqual([
      'Checking release',
      'Downloading | 0 of 152 MB',
      'Downloading | 76 of 152 MB',
      'Checking download',
      'Sessions | 5 kept',
      'Opening Setup',
    ])
  })

  it('a download with no length says the megabytes read and fills no line', async () => {
    await show(<ClosingCover updating saves />)
    await say({ step: 'downloading', done: 12_400_000, total: null })
    expect(stepText()).toBe('Downloading')
    expect(number()).toBeNull()
    expect(note()).toBe('12 MB')
    expect(cover().querySelector<HTMLElement>('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe('0')
  })

  it('the line fills to the download', async () => {
    await show(<ClosingCover updating saves />)
    await say({ step: 'downloading', done: 38_000_000, total: 152_000_000 })
    expect(cover().querySelector<HTMLElement>('.wt-fill')!.style.getPropertyValue('--wt-f')).toBe('0.25')
  })

  it('Sessions with nothing kept says Sessions alone (macOS and Linux end every session)', async () => {
    await show(<ClosingCover updating saves />)
    await say({ step: 'keeping', kept: 0 })
    expect(stepText()).toBe('Sessions')
    expect(note()).toBeNull()
  })

  it('Opening Setup becomes "Still opening Setup" with the seconds counting when Setup is slow to answer, and stays there', async () => {
    await show(<ClosingCover updating saves />)
    await say({ step: 'opening-setup' })
    expect(stepText()).toBe('Opening Setup')
    expect(hasSeconds()).toBe(false)
    await kit.tick(5_000)
    expect(stepText()).toBe('Still opening Setup')
    expect(hasSeconds()).toBe(true)
    await kit.tick(25_000)
    expect(stepText()).toBe('Still opening Setup')
    expect(words()).toContain('Updating')
    expect(cover().querySelector('.wt-light')).not.toBeNull()
  })

  it('a step that is not the last of the update keeps its light and its word while it works, and a later step starts its own clock', async () => {
    await show(<ClosingCover updating saves />)
    await say({ step: 'checking-download' })
    await kit.tick(4_000)
    await say({ step: 'keeping', kept: 1 })
    await kit.tick(4_000)
    expect(stepText(), 'the 8 s are not one wait: the step before had its own 4 s').toBe('Sessions')
  })

  it('the cover fades in once: the first step is drawn with the fade, a later step does not fade in again', async () => {
    await show(<ClosingCover updating saves />)
    expect(cover().classList.contains('wt--again'), 'the first step').toBe(false)
    await say({ step: 'checking-release' })
    expect(cover().classList.contains('wt--again'), 'a later step').toBe(true)
    await say({ step: 'downloading', done: 1, total: 2 })
    expect(cover().classList.contains('wt--again'), 'and the next').toBe(true)
  })
})

describe('what the cover keeps and lets go of', () => {
  it('opens on the last step main said before it was drawn (the preload kept it)', async () => {
    last = { step: 'downloading', done: 76_000_000, total: 152_000_000 }
    await show(<ClosingCover updating saves />)
    await kit.tick(0)
    expect(number()).toBe('76 of 152 MB')
  })

  it('stops listening when it goes, and forgets the step it kept, so the next close does not open on this one\'s last word', async () => {
    await show(<ClosingCover updating saves />)
    expect(heard.size).toBe(1)
    await show(<></>)
    expect(heard.size).toBe(0)
    expect(forgotten).toBe(1)
  })

  it('every word it can say is one to three words: no sentence on a cover', async () => {
    const said: string[] = []
    await show(<ClosingCover updating saves />)
    for (const step of [
      { step: 'checking-release' }, { step: 'downloading', done: 1, total: 2 }, { step: 'checking-download' }, { step: 'keeping', kept: 1 }, { step: 'opening-setup' },
    ] as AppStep[]) { await say(step); said.push(stepText()) }
    await kit.tick(5_000)
    said.push(stepText())
    for (const w of [...said, 'Closing', 'Updating', 'Saving sessions']) expect(w.split(/\s+/).length, w).toBeLessThanOrEqual(3)
  })
})
