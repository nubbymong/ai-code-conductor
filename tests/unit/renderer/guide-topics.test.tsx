// @vitest-environment jsdom
// The Feature Guide's list by topic (2.2.0; src/renderer/guide/Names.tsx and
// GuideView.tsx): eight topics always in view and one of them unfolded, what a
// press on a topic does, a guide chosen any other way, the keys across topics,
// the found list under its topics with the right side left as it was, and a row
// that comes to stand under a still pointer.
import React, { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { GuideView, type GuideViewProps } from '../../../src/renderer/guide/GuideView'
import { NOTHING_FITS, PRESS_ENTER } from '../../../src/renderer/guide/Names'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { GUIDE_NAMES, GUIDE_TOPICS, GUIDE_WALKS, guideRowName, type GuideName, type GuideTopicId } from '../../../src/shared/guide'
import '../../helpers/window-providers'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/guide/pictures', async (original) => ({
  ...(await original<typeof import('../../../src/renderer/guide/pictures')>()),
  loadPack: vi.fn(async () => null),
}))

let container: HTMLDivElement
let root: Root
const scrolled = vi.fn()

const props = (more: Partial<GuideViewProps> = {}): GuideViewProps => ({ theme: 'dark', query: '', onShow: vi.fn(), onFocusField: vi.fn(), ...more })
const draw = async (more: Partial<GuideViewProps> = {}) => {
  await act(async () => { root.render(<GuideView {...props(more)} />) })
  await act(async () => {})
}
const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byId = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)!
const list = () => byId('guide-names')
const head = (id: GuideTopicId) => byId<HTMLButtonElement>(`guide-topic-${id}`)
const heads = () => [...list().querySelectorAll<HTMLButtonElement>('.fg-th')]
const rows = () => [...list().querySelectorAll<HTMLElement>('.fg-nm')].map((e) => e.getAttribute('data-testid')!.replace('guide-name-', ''))
const unfolded = () => heads().filter((h) => h.getAttribute('aria-expanded') === 'true').map((h) => h.getAttribute('data-testid')!.replace('guide-topic-', ''))
const heading = () => q('h2')!.textContent
const caption = () => byId('guide-caption').querySelector('.fg-capn')!.textContent
const step = (n: number, name: GuideName) => `Step ${n} of ${GUIDE_WALKS[name].steps.length}`
const topic = (id: GuideTopicId) => GUIDE_TOPICS.find((t) => t.id === id)!
const press = async (testid: string, init: MouseEventInit = {}) => {
  await act(async () => { byId(testid).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })) })
}
const key = (k: string) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
const setProviders = (over: { claudeEnabled?: boolean; codexEnabled?: boolean }) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...over }, isLoaded: true })

beforeEach(() => {
  setProviders({})
  scrolled.mockClear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  // jsdom lays nothing out, so what is kept in view is told by which row asked to be.
  Element.prototype.scrollIntoView = function (this: Element, how?: boolean | ScrollIntoViewOptions) { scrolled(this.getAttribute('data-testid'), how) }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  // A press by a person: what the page asked for while the press was on its way down is drawn before the row
  // hears it. A press sent by a script alone would have both drawn at once.
  container.addEventListener('click', () => flushSync(() => {}), true)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the eight topics', () => {
  it('stand in their order, the first one unfolded on Your first config with its steps, the other seven folded and empty', async () => {
    await draw()
    expect(heads().map((h) => h.textContent)).toEqual(GUIDE_TOPICS.map((t) => t.name))
    expect(unfolded()).toEqual(['first-steps'])
    expect(rows()).toEqual([...topic('first-steps').guides])
    expect(byId('guide-name-first-config').getAttribute('aria-current')).toBe('true')
    expect(heading()).toBe(GUIDE_WALKS['first-config'].name)
    expect(list().querySelectorAll('.fg-st')).toHaveLength(GUIDE_WALKS['first-config'].steps.length)
    for (const t of GUIDE_TOPICS.slice(1)) {
      expect(head(t.id).parentElement!.querySelectorAll('button'), t.id).toHaveLength(1)
      // A screen reader hears a folded topic by its name alone, as closed.
      expect(head(t.id).textContent).toBe(t.name)
      expect(head(t.id).getAttribute('aria-expanded')).toBe('false')
    }
    expect(heads().map((h) => h.getAttribute('data-here'))).toEqual(['1', '0', '0', '0', '0', '0', '0', '0'])
  })

  it('carry the rows\' short names, and the guide at the right keeps its own', async () => {
    await draw()
    expect(byId('guide-name-saved-configs').textContent).toBe(guideRowName('saved-configs'))
    expect(guideRowName('saved-configs')).not.toBe(GUIDE_WALKS['saved-configs'].name)
    await press('guide-name-saved-configs')
    expect(heading()).toBe(GUIDE_WALKS['saved-configs'].name)
  })

  it('keep the ids the page had, and say which list is shown', async () => {
    await draw()
    expect(list().getAttribute('data-ux-id')).toBe('guide-topics')
    expect(byId('guide-list').getAttribute('data-ux-id')).toBe('guide-list')
    for (const t of GUIDE_TOPICS) expect(head(t.id).getAttribute('data-ux-id')).toBe(`guide-group-${t.id}`)
    expect(q('[data-ux-id="guide-name-first-config"]')).not.toBeNull()
    expect(q('[data-ux-id="guide-steps"]')).not.toBeNull()
    expect(q('[data-ux-id="guide-step-first-config-2"]')).not.toBeNull()
  })

  it('a press on a folded topic unfolds it alone and opens its first guide at step 1', async () => {
    await draw()
    await press('guide-step-first-config-3')
    await press('guide-topic-accounts-and-usage')
    expect(unfolded()).toEqual(['accounts-and-usage'])
    expect(rows()).toEqual([...topic('accounts-and-usage').guides])
    expect(heading()).toBe(GUIDE_WALKS.accounts.name)
    expect(caption()).toBe(step(1, 'accounts'))
    expect(byId('guide-name-accounts').getAttribute('aria-current')).toBe('true')
    expect(head('accounts-and-usage').getAttribute('data-here')).toBe('1')
    expect(head('first-steps').getAttribute('data-here')).toBe('0')
  })

  it('a press on the open topic folds it and leaves the guide at the right, and the next brings it back as it was', async () => {
    await draw()
    await press('guide-step-first-config-3')
    await press('guide-topic-first-steps')
    expect(unfolded()).toEqual([])
    expect(rows()).toEqual([])
    expect(head('first-steps').getAttribute('data-here'), 'it still holds the guide at the right').toBe('1')
    expect([heading(), caption()]).toEqual([GUIDE_WALKS['first-config'].name, step(3, 'first-config')])
    await press('guide-topic-first-steps')
    expect(unfolded()).toEqual(['first-steps'])
    expect(caption()).toBe(step(3, 'first-config'))
    expect(byId('guide-step-first-config-3').getAttribute('aria-current')).toBe('step')
  })
})

describe('a guide chosen another way unfolds its topic', () => {
  it('a link', async () => {
    await draw()
    await press('guide-topic-first-steps')
    await draw({ ask: { name: 'memory', step: 1, n: 1 } })
    expect(unfolded()).toEqual(['looking-back'])
    expect(byId('guide-name-memory').getAttribute('aria-current')).toBe('true')
    expect(caption()).toBe(step(2, 'memory'))
  })

  it('a link on the first drawing', async () => {
    await draw({ ask: { name: 'machines', step: 0, n: 1 } })
    expect(unfolded()).toEqual(['other-machines'])
  })

  it('the keys, also with every topic folded', async () => {
    await draw()
    await press('guide-topic-first-steps')
    await key('ArrowDown')
    expect(unfolded()).toEqual(['first-steps'])
    expect(document.activeElement).toBe(byId('guide-name-saved-configs'))
    // At the first guide there is nothing above: its topic unfolds and its row takes the focus.
    await key('ArrowUp')
    await press('guide-topic-first-steps')
    await key('ArrowUp')
    expect(unfolded()).toEqual(['first-steps'])
    expect(document.activeElement).toBe(byId('guide-name-first-config'))
  })

  it('a link that comes as the field is emptied: the topics come back on the linked guide\'s own', async () => {
    await draw()
    await draw({ query: 'canvas' })
    await draw({ query: '', ask: { name: 'memory', step: 0, n: 1 } })
    expect(unfolded()).toEqual(['looking-back'])
    expect(byId('guide-name-memory').getAttribute('aria-current')).toBe('true')
  })

  it('the field: emptying it brings the topics back, with the open guide\'s own unfolded', async () => {
    await draw()
    await draw({ query: 'transcripts' })
    await press('guide-name-transcripts')
    await draw({ query: '' })
    expect(unfolded()).toEqual(['looking-back'])
    // And with the guide left as it was, its own topic, whatever was folded before.
    await press('guide-topic-looking-back')
    await draw({ query: 'canvas' })
    await draw({ query: '' })
    expect(unfolded()).toEqual(['looking-back'])
  })
})

describe('Up and Down go across the topics', () => {
  it('from the last guide of one topic into the next, and back', async () => {
    await draw({ ask: { name: 'tips', step: 0, n: 1 } })
    await key('ArrowDown')
    expect(unfolded()).toEqual(['in-a-session'])
    expect(document.activeElement).toBe(byId('guide-name-status-line'))
    expect(heading()).toBe(GUIDE_WALKS['status-line'].name)
    await key('ArrowUp')
    expect(unfolded()).toEqual(['first-steps'])
    expect(document.activeElement).toBe(byId('guide-name-tips'))
  })

  it('through all 32 in the topics\' order, one press each', async () => {
    await draw()
    const seen: string[] = []
    for (let i = 0; i < GUIDE_NAMES.length; i++) {
      seen.push(list().querySelector('.fg-nm[aria-current="true"]')!.getAttribute('data-testid')!.replace('guide-name-', ''))
      await key('ArrowDown')
    }
    expect(seen).toEqual([...GUIDE_NAMES])
  })
})

describe('the found list', () => {
  it('stands in the topics\' place under their names, without steps, and the right side stays', async () => {
    await draw()
    const before = [heading(), caption()]
    await draw({ query: 'account' })
    expect(list().getAttribute('data-ux-id')).toBe('guide-results')
    expect(heads()).toHaveLength(0)
    const groups = [...list().querySelectorAll('.fg-rs')].map((g) => `${g.querySelector('.fg-rh')!.textContent}: ${[...g.querySelectorAll('.fg-nm')].map((e) => e.getAttribute('data-testid')!.replace('guide-name-', '')).join(' ')}`)
    expect(groups).toEqual(['In a session: status-line', 'Accounts and usage: accounts switch-account tokenomics'])
    expect(list().querySelectorAll('.fg-st')).toHaveLength(0)
    expect([heading(), caption()]).toEqual(before)
    // A label is no button: nothing to press or to tab to.
    expect(list().querySelectorAll('.fg-rh button')).toHaveLength(0)
    await press('guide-name-tokenomics')
    expect(heading()).toBe(GUIDE_WALKS.tokenomics.name)
    expect(list().getAttribute('data-ux-id'), 'the list stays while the field holds words').toBe('guide-results')
    expect(byId('guide-name-tokenomics').getAttribute('aria-current')).toBe('true')
  })

  it('a name still being written is listed by its start, and where nothing can be matched yet the topics stay', async () => {
    await draw()
    await draw({ query: 'acc' })
    expect([...list().querySelectorAll('.fg-nm')].map((e) => e.getAttribute('data-testid'))).toEqual(['guide-name-accounts', 'guide-name-switch-account'])
    for (const query of ['ss', 'how do i']) {
      await draw({ query })
      expect(list().getAttribute('data-ux-id'), query).toBe('guide-topics')
      expect(heads(), query).toHaveLength(8)
      expect(unfolded(), query).toEqual(['first-steps'])
      expect(q('.fg-none'), query).toBeNull()
    }
  })

  it('says so where nothing fits, with the second line only while asking is on, and keeps the guide', async () => {
    await draw()
    await draw({ query: 'kubernetes' })
    expect([...list().querySelectorAll('.fg-none')].map((e) => e.textContent)).toEqual([NOTHING_FITS, PRESS_ENTER])
    expect(heading()).toBe(GUIDE_WALKS['first-config'].name)
    await act(async () => { setProviders({ claudeEnabled: false, codexEnabled: false }) })
    await draw({ query: 'kubernetes' })
    expect([...list().querySelectorAll('.fg-none')].map((e) => e.textContent)).toEqual([NOTHING_FITS])
  })

  it('starts at its top, and so do the topics when they come back', async () => {
    await draw()
    await draw({ query: 'transcripts' })
    list().scrollTop = 40
    await draw({ query: 'account' })
    expect(list().scrollTop).toBe(0)
    list().scrollTop = 40
    await draw({ query: '' })
    expect(list().scrollTop).toBe(0)
  })
})

describe('the open guide\'s shown step is kept in view', () => {
  const nearest = { block: 'nearest' }

  it('a step chosen in the open topic brings its row into view', async () => {
    await draw()
    scrolled.mockClear()
    await press('guide-step-first-config-9')
    expect(scrolled.mock.calls).toEqual([['guide-step-first-config-9', nearest]])
  })

  it('a link to a guide low in a folded topic brings its step into view as the topic unfolds', async () => {
    await draw()
    scrolled.mockClear()
    await draw({ ask: { name: 'sentinel', step: 2, n: 1 } })
    expect(scrolled.mock.calls).toEqual([['guide-step-sentinel-3', nearest]])
  })

  it('a guide chosen in the found list is brought into view there', async () => {
    await draw()
    await draw({ query: 'account' })
    scrolled.mockClear()
    await press('guide-name-tokenomics')
    expect(scrolled.mock.calls).toEqual([['guide-name-tokenomics', nearest]])
  })
})

describe('the chevrons', () => {
  const more = async (box: HTMLElement) => {
    Object.defineProperties(box, { scrollHeight: { value: 2000, configurable: true }, clientHeight: { value: 200, configurable: true } })
    await act(async () => { box.dispatchEvent(new Event('scroll')) })
  }

  it('stand on the open topic\'s list, inside that topic', async () => {
    await draw()
    await more(byId('guide-list'))
    expect(byId('list-edge-down').parentElement).toBe(head('first-steps').parentElement)
    await press('guide-topic-first-steps')
    expect(q('[data-testid="list-edge-down"]')).toBeNull()
  })

  it('and on the found list', async () => {
    await draw({ query: 'transcripts' })
    await more(list())
    expect(byId('list-edge-down')).not.toBeNull()
  })
})

describe('a row that comes to stand under a still pointer', () => {
  /** Each row where the given rows say it is; a row the list does not name stands far below. */
  function layout(tops: () => Record<string, number>): void {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = tops()[this.getAttribute('data-ux-id') ?? ''] ?? 900
      return { top, bottom: top + 27, left: 0, right: 200, width: 200, height: 27, x: 0, y: top, toJSON() {} } as DOMRect
    })
  }
  const at = { clientX: 40, clientY: 110 }
  const still = () => list().getAttribute('data-still')
  const move = (x: number, y: number) => act(async () => { list().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })) })

  it('is not lit, and the second press of a double press does not open it', async () => {
    // The topic pressed moves up as the one above it folds.
    layout(() => ({ 'guide-group-in-a-session': unfolded().includes('first-steps') ? 100 : 40 }))
    await draw()
    await press('guide-topic-in-a-session', { detail: 1, ...at })
    expect(still()).toBe('1')
    await press('guide-name-command-buttons', { detail: 2, ...at })
    expect(heading(), 'the second press opens nothing').toBe(GUIDE_WALKS['status-line'].name)
    await move(at.clientX + 1, at.clientY)
    expect(still(), 'a tremble is not a move').toBe('1')
    await move(at.clientX + 6, at.clientY)
    expect(still()).toBeNull()
    await press('guide-name-command-buttons', { detail: 1, ...at })
    expect(heading()).toBe(GUIDE_WALKS['command-buttons'].name)
  })

  it('a guide pressed whose row moves up as the steps above it go: the same', async () => {
    layout(() => ({ 'guide-name-tips': byId('guide-name-tips').getAttribute('aria-current') === 'true' ? 40 : 100 }))
    await draw()
    await press('guide-name-tips', { detail: 1, ...at })
    expect(heading()).toBe(GUIDE_WALKS.tips.name)
    expect(still()).toBe('1')
  })

  it('a step pressed is done with there: a press by a key after it puts no light out', async () => {
    layout(() => ({ 'guide-step-first-config-3': 100 }))
    await draw()
    await press('guide-step-first-config-3', { detail: 1, ...at })
    expect(caption()).toBe(step(3, 'first-config'))
    await press('guide-topic-in-a-session')
    expect(unfolded()).toEqual(['in-a-session'])
    expect(still()).toBeNull()
  })

  it('has the rules that put the light out under that mark: the ground and the brighter words', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/guide/guide.css'), 'utf8')
    for (const rule of [
      '.fg-names[data-still] :is(.fg-th, .fg-nm, .fg-st:not([aria-current])):hover { background: none; }',
      '.fg-names[data-still] :is(.fg-th[data-here="0"]:hover, .fg-nm:not([aria-current]):hover) { color: var(--text-secondary); }',
      '.fg-names[data-still] :is(.fg-th[data-here="0"]:hover .fg-tw, .fg-st:not([aria-current]):hover) { color: var(--text-muted); }',
    ]) expect(css, rule).toContain(rule)
  })

  it('is as before after a turn of the wheel, which moves what is under the pointer', async () => {
    layout(() => ({ 'guide-group-in-a-session': unfolded().includes('first-steps') ? 100 : 40 }))
    await draw()
    await press('guide-topic-in-a-session', { detail: 1, ...at })
    expect(still()).toBe('1')
    await act(async () => { list().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 })) })
    expect(still()).toBeNull()
    await press('guide-name-command-buttons', { detail: 2, ...at })
    expect(heading()).toBe(GUIDE_WALKS['command-buttons'].name)
  })

  it('is as before after the next single press, on a row that then stays under the pointer', async () => {
    layout(() => ({ 'guide-group-in-a-session': unfolded().includes('first-steps') ? 100 : 40, 'guide-name-command-buttons': 100 }))
    await draw()
    await press('guide-topic-in-a-session', { detail: 1, ...at })
    expect(still()).toBe('1')
    await press('guide-name-command-buttons', { detail: 1, ...at })
    expect(still()).toBeNull()
  })

  it('a single press on it is taken, and a row that stayed under the pointer is as it always was', async () => {
    layout(() => ({ 'guide-group-first-steps': 100 }))
    await draw()
    await press('guide-topic-first-steps', { detail: 1, ...at })
    expect(still()).toBeNull()
    await press('guide-topic-first-steps', { detail: 2, ...at })
    expect(unfolded(), 'the second press of a double press on the same row').toEqual(['first-steps'])
  })

  it('a press by a key moves no pointer', async () => {
    await draw()
    await press('guide-topic-in-a-session')
    expect(still()).toBeNull()
  })
})
