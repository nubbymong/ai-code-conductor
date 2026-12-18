// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 3; the approved "Title bar statuses" v1): the setup page that asks the one question the
 * fold leaves open, and the two words it is asked in.
 *
 * The migration (PR 2) asks nothing: an upgrader's pins become `{'*': true}` (the bar they know) and a new install's
 * `{'*': false}` (the fold). This page is the one place the choice is asked, so it must reach an upgrader (a step that is
 * new since their version, after What's New) and a new install (the full setup), show the value they hold now as chosen,
 * and write the answer as `{'*': choice}` with no pin of a group left over.
 *
 * What this pins:
 *  - the step is new for a lastSeenVersion before 2.1.3-beta.40 and for none at or after it; it is in the full setup;
 *  - the preselect is the current value (Always shown for an upgrader's migrated pins, Hidden for a new install's, neither
 *    for a user's own mix of pins), and Continue on a mix that was not touched writes nothing;
 *  - Continue writes `{'*': choice}`, replacing the pins of the groups, and then moves on;
 *  - the strip plays (all inside, one part slides out, it goes back) and is still under reduced motion, with no timer;
 *  - the page holds a title, the strip and two choices, and no paragraph;
 *  - the pure pair behind the page and the Settings row: choiceOfPins and pinsOfChoice.
 *
 * Mutants this must catch (each red): the step marked freshInstallOnly; the step stamped with another version; Hidden
 * preselected for an upgrader; the groups' pins left after Continue; a choice pressed for a mix.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const saves: Array<{ key: string; data: any }> = []
const save = vi.fn((key: string, data: unknown) => { saves.push({ key, data }); return Promise.resolve(true) })
;(window as any).electronAPI = { config: { save } }

const { StatusesStep } = await import('../../../src/renderer/onboarding/StatusesStep')
const { STEPS } = await import('../../../src/renderer/onboarding/steps')
const { deriveOnboarding, stepsNewSince } = await import('../../../src/renderer/onboarding/gate')
const { useSettingsStore, DEFAULT_SETTINGS, migrateStatusPins } = await import('../../../src/renderer/stores/settingsStore')
const { choiceOfPins, pinsOfChoice, statusGroupIdsOn } = await import('../../../src/renderer/lib/titleStatus')

let container: HTMLDivElement
let root: Root

const reduceMotion = (on: boolean) => {
  ;(window as any).matchMedia = (q: string) => ({ matches: on && q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} })
}

beforeEach(() => {
  saves.length = 0
  save.mockClear()
  reduceMotion(false)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

const setPins = (statusPins: Record<string, boolean> | undefined) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, statusPins }, isLoaded: true })
const pinsNow = () => useSettingsStore.getState().settings.statusPins
const settingsWrites = () => saves.filter((c) => c.key === 'settings')
const mount = (props: { onNext?: () => void; onBack?: () => void; isLast?: boolean } = {}) => {
  const p = { onNext: vi.fn(), ...props }
  act(() => { root.render(React.createElement(StatusesStep, p)) })
  return p
}
const byTest = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const checked = (id: string) => byTest(`statuses-choice-${id}`)!.getAttribute('aria-checked')
const press = (id: string) => act(() => { byTest(id)!.click() })

describe('the step in the flow', () => {
  it('is new to an upgrader from before 2.1.3-beta.40, and to none at or after it', () => {
    expect(stepsNewSince('2.1.3-beta.39', {}).map((s) => s.id)).toContain('statuses')
    expect(stepsNewSince('2.1.2', {}).map((s) => s.id)).toContain('statuses')
    expect(stepsNewSince('2.1.0-beta.15', {}).map((s) => s.id)).toContain('statuses')
    expect(stepsNewSince('2.1.3-beta.40', {}).map((s) => s.id)).not.toContain('statuses')
    expect(stepsNewSince('2.1.3-beta.41', {}).map((s) => s.id)).not.toContain('statuses')
    expect(stepsNewSince('2.1.3', {}).map((s) => s.id)).not.toContain('statuses')
  })

  it('comes after the notes (whatsNewV2 leads every upgrade run) and the command bar page, and is in the full setup of a new install', () => {
    const ids = STEPS.map((s) => s.id)
    expect(ids.indexOf('statuses')).toBeGreaterThan(ids.indexOf('whatsNewV2'))
    expect(ids.indexOf('statuses')).toBe(ids.indexOf('commandBar') + 1)
    const full = deriveOnboarding({}, {})
    expect(full.due).toBe(true)
    expect(full.steps.map((s) => s.id)).toContain('statuses')
  })

  it('makes nobody due who finished setup (it asks for no setup)', () => {
    const done = { onboardingCompletedVersion: '3', completedSteps: Object.fromEntries(STEPS.filter((s) => s.id !== 'statuses').map((s) => [s.id, '2.1.3-beta.39'])) }
    expect(deriveOnboarding(done, {}).due).toBe(false)
  })
})

describe('the choice it opens on', () => {
  it("is Always shown for an upgrader's migrated pins (the bar they know)", () => {
    setPins(migrateStatusPins({ ...DEFAULT_SETTINGS, statusPins: undefined }, { upgrader: true }).settings.statusPins)
    mount()
    expect(checked('shown')).toBe('true')
    expect(checked('hidden')).toBe('false')
  })

  it("is Hidden for a new install's pins (the fold from the first screen), and when none is saved", () => {
    setPins(migrateStatusPins({ ...DEFAULT_SETTINGS, statusPins: undefined }, { upgrader: false }).settings.statusPins)
    mount()
    expect(checked('hidden')).toBe('true')
    expect(checked('shown')).toBe('false')
    act(() => { root.unmount() })
    root = createRoot(container)
    setPins(undefined)
    mount()
    expect(checked('hidden')).toBe('true')
  })

  it("is neither, for a user's own mix of pins, and Continue then writes nothing", () => {
    setPins({ '*': true, claude: false })
    const p = mount()
    expect(checked('hidden')).toBe('false')
    expect(checked('shown')).toBe('false')
    press('statuses-continue')
    expect(settingsWrites()).toEqual([])
    expect(pinsNow()).toEqual({ '*': true, claude: false })
    expect(p.onNext).toHaveBeenCalledTimes(1)
  })

  it('reads every group at its own pin: one pinned group over a hidden default is a mix, and all pinned is Always shown', () => {
    setPins({ '*': false, claude: true })
    mount()
    expect(checked('hidden')).toBe('false')
    expect(checked('shown')).toBe('false')
    act(() => { root.unmount() })
    root = createRoot(container)
    setPins({ '*': true, claude: true })
    mount()
    expect(checked('shown')).toBe('true')
  })

  // The groups are what the bar draws (the app's own, and each assistant in use), not every key the pins happen to hold: the
  // default ('*') is no group, and a pin kept for a group that is not on is ignored.
  it('is Hidden when every group the bar has is un-pinned one by one over an Always shown default (the fly-out left it so)', () => {
    setPins({ '*': true, aicc: false, claude: false })
    mount()
    expect(checked('hidden')).toBe('true')
    expect(checked('shown')).toBe('false')
  })

  it('is Always shown when every group the bar has is pinned one by one over a Hidden default', () => {
    setPins({ '*': false, aicc: true, claude: true })
    mount()
    expect(checked('shown')).toBe('true')
    expect(checked('hidden')).toBe('false')
  })

  it('ignores a pin kept for a group that is not on (an assistant since switched off): the bar it leaves reads as it looks', () => {
    setPins({ '*': true, alpha: false })
    mount()
    expect(checked('shown')).toBe('true')
    act(() => { root.unmount() })
    root = createRoot(container)
    setPins({ '*': false, alpha: true })
    mount()
    expect(checked('hidden')).toBe('true')
  })
})

describe('Continue', () => {
  it("writes {'*': choice} and clears the pin of every group, then moves on", () => {
    setPins({ '*': true, claude: false, aicc: true })
    const p = mount()
    press('statuses-choice-hidden')
    expect(settingsWrites()).toEqual([])
    press('statuses-continue')
    expect(pinsNow()).toEqual({ '*': false })
    expect(settingsWrites()).toHaveLength(1)
    expect(settingsWrites()[0].data.statusPins).toEqual({ '*': false })
    expect(p.onNext).toHaveBeenCalledTimes(1)
  })

  it('clears the pins of groups under a default that is already the choice (all pinned is Always shown, written as the one default)', () => {
    setPins({ '*': true, aicc: true, claude: true })
    const p = mount()
    expect(checked('shown')).toBe('true')
    press('statuses-continue')
    expect(pinsNow()).toEqual({ '*': true })
    expect(p.onNext).toHaveBeenCalledTimes(1)
  })

  it('writes Always shown over a new install\'s fold when that is pressed', () => {
    setPins({ '*': false })
    mount()
    press('statuses-choice-shown')
    expect(checked('shown')).toBe('true')
    expect(checked('hidden')).toBe('false')
    press('statuses-continue')
    expect(pinsNow()).toEqual({ '*': true })
  })

  it('keeps the rest of the settings as they were', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: 'light', statusPins: { '*': true } }, isLoaded: true })
    mount()
    press('statuses-choice-hidden')
    press('statuses-continue')
    expect(settingsWrites()[0].data.theme).toBe('light')
  })

  it('has a Back that goes back, and none in a notes-only run (no onBack)', () => {
    setPins({ '*': false })
    const onBack = vi.fn()
    mount({ onBack })
    act(() => { container.querySelector<HTMLButtonElement>('.back')!.click() })
    expect(onBack).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
    root = createRoot(container)
    mount()
    expect(container.querySelector('.back')).toBeNull()
  })
})

describe('the two choices, by keyboard', () => {
  it('are one Tab stop, the chosen one, and the arrow keys move the choice (and focus) between them', () => {
    setPins({ '*': false })
    mount()
    const group = byTest('statuses-choices')!
    expect(group.getAttribute('role')).toBe('radiogroup')
    expect(byTest('statuses-choice-hidden')!.tabIndex).toBe(0)
    expect(byTest('statuses-choice-shown')!.tabIndex).toBe(-1)
    act(() => { byTest('statuses-choice-hidden')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(checked('shown')).toBe('true')
    expect(byTest('statuses-choice-shown')!.tabIndex).toBe(0)
    expect(document.activeElement).toBe(byTest('statuses-choice-shown'))
    act(() => { byTest('statuses-choice-shown')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })) })
    expect(checked('hidden')).toBe('true')
  })

  // The arrow keys step from the card that has focus. With a mix nothing is chosen and the Tab stop is the first card, so the
  // first press must move to the other card, in either direction (two cards: forwards and backwards meet), never always to Hidden.
  it('step from the card that has focus: with a mix, an arrow key from the first card takes Always shown', () => {
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      setPins({ '*': true, claude: false })
      mount()
      byTest('statuses-choice-hidden')!.focus()
      act(() => { byTest('statuses-choice-hidden')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })
      expect(checked('shown'), key).toBe('true')
      expect(checked('hidden'), key).toBe('false')
      expect(document.activeElement, key).toBe(byTest('statuses-choice-shown'))
      act(() => { root.unmount() })
      root = createRoot(container)
    }
  })

  it('step from the card that has focus, not from the one chosen: a card focused ahead of the choice moves on from itself', () => {
    setPins({ '*': false })
    mount()
    // Hidden is chosen; focus is on Always shown (as after a click away and back); the next arrow goes on from it, to Hidden.
    byTest('statuses-choice-shown')!.focus()
    act(() => { byTest('statuses-choice-shown')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(checked('hidden')).toBe('true')
    expect(document.activeElement).toBe(byTest('statuses-choice-hidden'))
  })

  it('give a mix a Tab stop on the first choice, so the group can be reached', () => {
    setPins({ '*': true, claude: false })
    mount()
    expect(byTest('statuses-choice-hidden')!.tabIndex).toBe(0)
  })
})

describe('the strip', () => {
  const at = () => byTest('statuses-strip')!.getAttribute('data-at')

  it('plays: all inside, one part slides out, it goes back, and again', () => {
    vi.useFakeTimers()
    setPins({ '*': false })
    mount()
    const strip = byTest('statuses-strip')!
    expect(strip.getAttribute('data-play')).toBe('true')
    expect(at()).toBe('in')
    const seen: string[] = [at()!]
    for (let i = 0; i < 40; i++) {
      act(() => { vi.advanceTimersByTime(500) })
      if (seen[seen.length - 1] !== at()) seen.push(at()!)
    }
    expect(seen.slice(0, 4)).toEqual(['in', 'out', 'in', 'out'])
    // The part is the capsule's own: shut while all is inside, drawn when it is out.
    const capsule = strip.querySelector('.cap')!
    expect(capsule.hasAttribute('data-gone')).toBe(at() !== 'out')
  })

  it('is one still frame under reduced motion: it never changes, and holds no timer', () => {
    vi.useFakeTimers()
    // The page's own timers, by what it asks of setTimeout (the renderer holds others of its own).
    const asked = vi.spyOn(globalThis, 'setTimeout')
    reduceMotion(true)
    setPins({ '*': false })
    mount()
    const strip = byTest('statuses-strip')!
    expect(strip.getAttribute('data-play')).toBe('false')
    const first = at()
    expect(asked).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(at()).toBe(first)
    asked.mockRestore()
  })

  it('stops with the page: no timer is left running once it is gone', () => {
    vi.useFakeTimers()
    const asked = vi.spyOn(globalThis, 'setTimeout')
    const cleared = vi.spyOn(globalThis, 'clearTimeout')
    setPins({ '*': false })
    mount()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(cleared).not.toHaveBeenCalled()
    act(() => { root.unmount() })
    expect(cleared).toHaveBeenCalledTimes(1)
    asked.mockRestore()
    cleared.mockRestore()
    root = createRoot(container)
  })

  it('is for the eye only: hidden from assistive technology, with nothing in it to focus', () => {
    setPins({ '*': false })
    mount()
    const strip = byTest('statuses-strip')!
    expect(strip.getAttribute('aria-hidden')).toBe('true')
    expect(strip.querySelectorAll('button, a, input, [tabindex]').length).toBe(0)
  })

  it('says only the bar\'s own words, and names no assistant (a made-up machine and its state)', () => {
    setPins({ '*': false })
    mount()
    expect(byTest('statuses-strip')!.textContent).toBe('build-boxUnreachable')
  })
})

describe('the page', () => {
  it('is a title, the strip and the two choices: no paragraph, no sentence', () => {
    setPins({ '*': false })
    mount()
    expect(container.querySelector('h2.h2')!.textContent).toBe('Title bar statuses')
    expect(container.querySelectorAll('p').length).toBe(0)
    const inner = container.querySelector('.p2-inner')!
    expect(Array.from(inner.children).map((c) => c.getAttribute('data-ux-id'))).toEqual(['statuses-heading', 'statuses-strip', 'statuses-choices'])
    expect(byTest('statuses-choices')!.textContent).toBe('HiddenAlways shown')
    expect(Array.from(byTest('statuses-choices')!.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['Hidden', 'Always shown'])
    expect(container.querySelector('.cta')!.textContent).toBe('Continue →')
  })

  it('has the choices named by the page title, not by a second copy of its words, and the strip is not among its labels', () => {
    setPins({ '*': false })
    mount()
    const heading = container.querySelector('h2.h2')!
    expect(heading.id).not.toBe('')
    expect(byTest('statuses-choices')!.getAttribute('aria-labelledby')).toBe(heading.id)
    expect(byTest('statuses-choices')!.hasAttribute('aria-label')).toBe(false)
  })

  // The strip is the page's only picture of what the choice is about, and it is for the eye. A screen reader hears the choices
  // and must hear what each does, in words that are not on the page (the page has no sentence).
  it('says what each choice does to assistive technology only: in aria-description, with no visible word added', () => {
    setPins({ '*': false })
    mount()
    const described = Object.fromEntries(Array.from(byTest('statuses-choices')!.querySelectorAll('[role="radio"]')).map((b) => [b.textContent, b.getAttribute('aria-description')]))
    expect(described).toEqual({
      Hidden: 'Folded into the Statuses button. News slides out.',
      'Always shown': 'Every group stays on the bar.',
    })
    expect(byTest('statuses-choices')!.textContent).toBe('HiddenAlways shown')
  })

  it('says Continue, with no arrow, when it ends the run, and Continue → when a page follows', () => {
    setPins({ '*': false })
    mount({ isLast: true })
    expect(container.querySelector('.cta')!.textContent).toBe('Continue')
    act(() => { root.unmount() })
    root = createRoot(container)
    mount({ isLast: false })
    expect(container.querySelector('.cta')!.textContent).toBe('Continue →')
    act(() => { root.unmount() })
    root = createRoot(container)
    mount()
    expect(container.querySelector('.cta')!.textContent).toBe('Continue →')
  })
})

describe('choiceOfPins and pinsOfChoice (the pair behind this page and the Settings row)', () => {
  it('a choice is the one default, nothing else', () => {
    expect(pinsOfChoice('hidden')).toEqual({ '*': false })
    expect(pinsOfChoice('shown')).toEqual({ '*': true })
  })

  // Three groups, as the bar has them with both assistants on (the pair names none: ids are data).
  const GROUPS = ['aicc', 'one', 'two']

  it('reads the pins as one choice only when every group the bar has reads the same, and as none for a mix', () => {
    expect(choiceOfPins(undefined, GROUPS)).toBe('hidden')
    expect(choiceOfPins({}, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': false, one: false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': true, one: true, aicc: true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': true, one: false }, GROUPS)).toBeNull()
    expect(choiceOfPins({ '*': false, one: true }, GROUPS)).toBeNull()
    expect(choiceOfPins({ one: true }, GROUPS)).toBeNull()
    expect(choiceOfPins({ one: false }, GROUPS)).toBe('hidden')
  })

  it('reads each group by its own pin over a default that says the other: every one un-pinned is Hidden, every one pinned is Always shown', () => {
    expect(choiceOfPins({ '*': true, aicc: false, one: false, two: false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': false, aicc: true, one: true, two: true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': true, aicc: false, one: false }, GROUPS)).toBeNull()
    expect(choiceOfPins({ '*': false, aicc: true, one: true }, GROUPS)).toBeNull()
  })

  it('leaves out the default as a group of its own, and a pin kept for a group that is not on', () => {
    // Two groups on: the third's pin, kept from when it was on, says nothing about the bar.
    expect(choiceOfPins({ '*': true, two: false }, ['aicc', 'one'])).toBe('shown')
    expect(choiceOfPins({ '*': false, two: true }, ['aicc', 'one'])).toBe('hidden')
    expect(choiceOfPins({ '*': false, aicc: true, one: true }, ['aicc', 'one'])).toBe('shown')
    expect(choiceOfPins({ '*': true, aicc: false, one: false }, ['aicc', 'one'])).toBe('hidden')
  })

  it('reads the default alone when no group is given, as a bar with no group asks nothing else', () => {
    expect(choiceOfPins({ '*': true }, [])).toBe('shown')
    expect(choiceOfPins({ '*': false }, [])).toBe('hidden')
    expect(choiceOfPins(undefined, [])).toBe('hidden')
  })

  it('names the groups on: the app\'s own first, then the first assistant, which is on unless it is switched off', () => {
    expect(statusGroupIdsOn({})).toEqual(['aicc', 'claude'])
    expect(statusGroupIdsOn({ claudeEnabled: true })).toEqual(['aicc', 'claude'])
    expect(statusGroupIdsOn({ claudeEnabled: false })).toEqual(['aicc'])
  })

  it('round-trips: what a choice writes reads back as that choice', () => {
    for (const c of ['hidden', 'shown'] as const) expect(choiceOfPins(pinsOfChoice(c), GROUPS)).toBe(c)
  })

  it('ignores a saved value that is not a pin', () => {
    expect(choiceOfPins({ '*': true, one: 'yes' } as any, GROUPS)).toBe('shown')
    expect(choiceOfPins('nope' as any, GROUPS)).toBe('hidden')
  })
})
