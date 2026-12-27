// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, page 1 after an update as a view (src/renderer/setup/look/WhatsNewLook.tsx, AppPicture.tsx, LookFrame.tsx): what it shows to each
 * person, what it calls, what a screen reader hears and where the keys go. The view takes plain values: nothing in it touches the bridge.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronPlatform = 'win32'
/** Every reach for the bridge is written down: a view makes none. */
const bridge: string[] = []
;(globalThis as any).window.electronAPI = new Proxy({}, {
  get: (_t, k) => { bridge.push(String(k)); return new Proxy(function () {}, { get: () => () => () => {}, apply: () => Promise.resolve(undefined) }) },
})

const { WhatsNewLook, REST_MS } = await import('../../../src/renderer/setup/look/WhatsNewLook')
const { growth, DRAWN_SMALL, DRAWN_LARGE } = await import('../../../src/renderer/setup/look/LookFrame')
const W = await import('../../../src/renderer/setup/update-words')
const { isNow, pageOf, BACK } = W
const { APP_NAME } = await import('../../../src/shared/app-name')
const { COMPUTER, MACHINE, ACCOUNT, MODEL, MAIN, OTHER } = await import('../../../src/renderer/setup/look/demo')

type Props = React.ComponentProps<typeof WhatsNewLook>
const FROM_STABLE = W.picksFor('stable', undefined)

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  bridge.length = 0
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const calls = () => ({ onPress: vi.fn(), onFullList: vi.fn(), onPick: vi.fn(), onBack: vi.fn() })
function show(o: Partial<Props> = {}, c = calls()) {
  act(() => {
    root.render(
      <WhatsNewLook
        oldLine={isNow(W.APP_WAS)} sub={W.SAME_APP} picks={FROM_STABLE} dots={{ at: 1, of: 2 }}
        main={{ word: W.CONTINUE, onPress: c.onPress }} onFullList={c.onFullList} onPick={c.onPick} {...o}
      />,
    )
  })
  return c
}
const $ = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const need = (id: string): HTMLElement => { const el = $(id); if (!el) throw new Error(`no ${id}`); return el }
const text = (id: string) => need(id).textContent
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
/** Where Tab stops, in order: what can take the focus and is not inside a picture. */
const stops = () => Array.from(container.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex]'))
  .filter((el) => !el.closest('[inert], [aria-hidden="true"]') && el.getAttribute('tabindex') !== '-1')
  .map((el) => el.getAttribute('data-testid'))
const picture = () => need('look-picture')

describe('page 1 shows what is new, as written', () => {
  it('a person from the stable version: the old name, the label, the sentence, the heading and five lines', () => {
    show()
    expect(text('look-old-name')).toBe(`${W.APP_WAS} is now`)
    expect(need('look-new-heading').querySelector('img')!.getAttribute('alt')).toBe(APP_NAME)
    expect(text('look-new-sub')).toBe(W.SAME_APP)
    expect(container.querySelector('#look-new-changes')!.textContent).toBe("What's new")
    expect(FROM_STABLE.map((p) => p.id)).toEqual(['needs', 'machines', 'away', 'switch', 'back'])
    for (const p of FROM_STABLE) {
      const b = need(`look-pick-${p.id}`)
      expect(b.querySelector('b')!.textContent).toBe(p.title)
      expect(b.querySelector('span')!.textContent).toBe(p.words)
    }
    expect(text('look-full-list')).toBe(W.FULL_LIST_LINK)
    expect(text('look-main')).toBe(W.CONTINUE)
  })

  it('the first line is chosen, and the picture shows its part and says it', () => {
    show()
    expect(need('look-pick-needs').getAttribute('aria-pressed')).toBe('true')
    expect(FROM_STABLE.slice(1).every((p) => need(`look-pick-${p.id}`).getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(picture().getAttribute('role')).toBe('img')
    expect(picture().getAttribute('aria-label')).toBe(W.PICKS.needs.say)
    expect(picture().getAttribute('data-on')).toBe('needs')
  })

  it('a person from a beta has the lines that came since, and from this name on no line about the old one', () => {
    const since = W.picksFor('beta', '2.1.3-beta.44')
    expect(since.length).toBeGreaterThan(0)
    show({ picks: since, oldLine: undefined })
    expect($('look-old-name')).toBeNull()
    expect(container.querySelectorAll('[data-pick]').length).toBe(since.length)
    expect(need(`look-pick-${since[0].id}`).getAttribute('aria-pressed')).toBe('true')
    expect(picture().getAttribute('aria-label')).toBe(since[0].say)
    // Three lines and fewer stand apart as the drawing has them.
    expect(container.querySelector('.lk-wn-list')!.hasAttribute('data-few')).toBe(since.length <= 3)
  })

  it('the line chosen at first can be given', () => {
    show({ first: 'switch' })
    expect(need('look-pick-switch').getAttribute('aria-pressed')).toBe('true')
    expect(picture().getAttribute('data-on')).toBe('switch')
  })

  it('a way on that waits for an answer says so, shows that it waits, and cannot be pressed', () => {
    const run = vi.fn()
    show({ main: { word: W.CONTINUE, onPress: run, busy: true } })
    expect(need('look-main').getAttribute('aria-disabled')).toBe('true')
    expect(need('look-main').getAttribute('aria-busy')).toBe('true')
    expect(need('look-main-wait').getAttribute('data-wait-form')).toBe('edge')
    press(need('look-main'))
    expect(run).not.toHaveBeenCalled()
  })

  it('the sentence of an ordinary update is not announced as a status', () => {
    show()
    expect(need('look-new-sub').hasAttribute('role')).toBe(false)
  })
})

describe('page 1 calls out and keeps nothing', () => {
  it('the way on, the full list and Back each call once', () => {
    const c = calls()
    show({ onBack: c.onBack }, c)
    press(need('look-main')); press(need('look-full-list')); press(need('look-back'))
    expect(c.onPress).toHaveBeenCalledTimes(1)
    expect(c.onFullList).toHaveBeenCalledTimes(1)
    expect(c.onBack).toHaveBeenCalledTimes(1)
    expect(text('look-back')).toBe(BACK)
  })

  it('there is no Back where there is no page before, and no dots where there is one page', () => {
    show({ dots: undefined })
    expect($('look-back')).toBeNull()
    expect($('look-dots')).toBeNull()
  })

  it('pressing a line chooses it: the picture follows and the page is told once', () => {
    const c = show()
    press(need('look-pick-machines'))
    expect(need('look-pick-machines').getAttribute('aria-pressed')).toBe('true')
    expect(need('look-pick-needs').getAttribute('aria-pressed')).toBe('false')
    expect(picture().getAttribute('data-on')).toBe('machines')
    expect(picture().getAttribute('aria-label')).toBe(W.PICKS.machines.say)
    expect(c.onPick.mock.calls).toEqual([['machines']])
    press(need('look-pick-machines'))
    expect(c.onPick).toHaveBeenCalledTimes(1)
  })

  it('a pointer that rests on a line chooses it; one that only passes over chooses nothing', () => {
    vi.useFakeTimers()
    const c = show()
    const over = (el: Element, type: string) => act(() => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body })) })
    over(need('look-pick-away'), 'pointerover')
    act(() => { vi.advanceTimersByTime(REST_MS - 20) })
    over(need('look-pick-away'), 'pointerout')
    act(() => { vi.advanceTimersByTime(REST_MS * 3) })
    expect(c.onPick).not.toHaveBeenCalled()
    expect(picture().getAttribute('data-on')).toBe('needs')
    over(need('look-pick-away'), 'pointerover')
    act(() => { vi.advanceTimersByTime(REST_MS) })
    expect(c.onPick.mock.calls).toEqual([['away']])
    expect(picture().getAttribute('data-on')).toBe('away')
  })

  it('nothing chooses for the person: the picture stays where it is as time passes', () => {
    vi.useFakeTimers()
    const c = show()
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(c.onPick).not.toHaveBeenCalled()
    expect(picture().getAttribute('data-on')).toBe('needs')
  })

  it('the view never reaches for the bridge', () => {
    show({ onBack: () => {} })
    press(need('look-pick-back')); press(need('look-pick-switch')); press(need('look-pick-machines')); press(need('look-pick-away'))
    expect(bridge).toEqual([])
  })
})

describe('page 1 for a screen reader and the keys', () => {
  it('the lines are a named group of buttons, each saying whether it is the chosen one', () => {
    show()
    const group = container.querySelector('.lk-wn-list')!
    expect(group.getAttribute('role')).toBe('group')
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe(W.WHATS_NEW)
    expect(Array.from(group.children).every((b) => b.tagName === 'BUTTON' && b.hasAttribute('aria-pressed'))).toBe(true)
  })

  it('the picture is one image with words; what it is made of is hidden and cannot take the focus', () => {
    show()
    const inner = picture().firstElementChild as HTMLElement
    expect(inner.getAttribute('aria-hidden')).toBe('true')
    expect(inner.hasAttribute('inert')).toBe(true)
    // Everything the picture draws is inside that one hidden part: nothing of it is read twice.
    expect(Array.from(picture().children)).toEqual([inner])
    expect(inner.querySelector('[data-testid="title-bar-part"]')).not.toBeNull()
  })

  it('the dots say which page of how many, and the brand label has the app name', () => {
    show()
    expect(need('look-dots').getAttribute('role')).toBe('img')
    expect(need('look-dots').getAttribute('aria-label')).toBe(pageOf(1, 2))
    expect(need('look-dots').querySelectorAll('i').length).toBe(2)
    expect(need('look-dots').querySelector('i.lk-on')).toBe(need('look-dots').firstElementChild)
    expect(need('look-brand').getAttribute('alt')).toBe(APP_NAME)
  })

  it('Tab goes down the lines, to the full list, to Back and last to the way on', () => {
    show({ onBack: () => {}, windowControls: <button type="button" data-testid="window-button">x</button> })
    expect(stops()).toEqual(['window-button', ...FROM_STABLE.map((p) => `look-pick-${p.id}`), 'look-full-list', 'look-back', 'look-main'])
    expect(container.querySelector('[tabindex]:not([tabindex="-1"]):not([tabindex="0"])')).toBeNull()
  })

  it('the arrow keys move along the lines and stop at the ends; the line that has the focus is the chosen one', () => {
    const c = show()
    const at = (id: string) => need(`look-pick-${id}`)
    act(() => at('needs').focus())
    key(at('needs'), 'ArrowDown')
    expect(document.activeElement).toBe(at('machines'))
    expect(at('machines').getAttribute('aria-pressed')).toBe('true')
    expect(picture().getAttribute('data-on')).toBe('machines')
    key(at('machines'), 'ArrowUp'); key(at('needs'), 'ArrowUp')
    expect(document.activeElement).toBe(at('needs'))
    act(() => at('back').focus())
    key(at('back'), 'ArrowDown')
    expect(document.activeElement).toBe(at('back'))
    expect(c.onPick.mock.calls.map((x) => x[0])).toEqual(['machines', 'needs', 'back'])
  })

  it('the heading has the focus as the page opens, and is no Tab stop', () => {
    show()
    expect(need('look-new-heading').tagName).toBe('H1')
    expect(need('look-new-heading').getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(need('look-new-heading'))
  })

  it('the top of the page moves the window, as the app\'s own title bar does, and its buttons are no part of that', () => {
    show({ windowControls: <button type="button" data-testid="window-button">x</button> })
    expect(container.querySelector('.lk-top')!.classList.contains('titlebar-drag')).toBe(true)
  })

  it('Enter on the page is the way on; on a button it is that button\'s own; Escape closes nothing', () => {
    const c = show()
    key(need('look-new-heading'), 'Enter')
    expect(c.onPress).toHaveBeenCalledTimes(1)
    key(need('look-pick-needs'), 'Enter')
    expect(c.onPress).toHaveBeenCalledTimes(1)
    const outside = vi.fn()
    window.addEventListener('keydown', outside)
    key(need('look-new-heading'), 'Escape')
    window.removeEventListener('keydown', outside)
    expect(outside).not.toHaveBeenCalled()
    expect(c.onPress).toHaveBeenCalledTimes(1)
  })

  it('Tab stays on the page: from the last stop it goes round to the first', () => {
    show({ onBack: () => {} })
    act(() => need('look-main').focus())
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(need(`look-pick-${FROM_STABLE[0].id}`))
  })
})

describe('the picture is the app, with the drawing\'s example names', () => {
  it('shows the window with its parts, the example account, computer and machine, and the model from the app\'s own list', () => {
    show()
    const p = picture()
    for (const part of ['title-bar-part', 'icon-row-part', 'side-top-part', 'tab-strip-part', 'session-head-part', 'ask-card-part']) {
      expect(p.querySelector(`[data-testid="${part}"]`), part).not.toBeNull()
    }
    expect(p.textContent).toContain(ACCOUNT.name)
    expect(p.textContent).toContain(COMPUTER)
    expect(MODEL[MAIN]).not.toBe('')
    expect(MODEL[OTHER]).not.toBe('')
    expect(p.textContent).toContain(MODEL[MAIN])
    expect(ACCOUNT.name.endsWith('@example.com')).toBe(true)
  })

  it('every line has its lifted part ready, and only the chosen one is up', () => {
    show()
    const lifts = Array.from(picture().querySelectorAll<HTMLElement>('[data-lift]'))
    expect(lifts.map((l) => l.dataset.lift).sort()).toEqual(['away', 'back', 'here', 'machines', 'needs', 'switch'])
    expect(lifts.filter((l) => l.hasAttribute('data-up')).map((l) => l.dataset.lift)).toEqual(['needs'])
    press(need('look-pick-back'))
    expect(lifts.filter((l) => l.hasAttribute('data-up')).map((l) => l.dataset.lift)).toEqual(['back'])
    expect(picture().querySelector('[data-testid="restoring-part"]')).not.toBeNull()
  })

  it('the Machines line shows the Machines page with the example machine, and the other assistant\'s line its session there', () => {
    show({ first: 'machines' })
    expect(picture().getAttribute('data-pv')).toBe('machines')
    // This computer's card with its sessions on their own line, the other machine's, and the lifted copy with each session by name in its colour.
    const cards = [...picture().querySelectorAll('[data-testid="machine-card-part"]')].map((c) => c.textContent ?? '')
    expect(cards[0]).toContain('This computer')
    expect(cards[0]).toContain('4 sessions')
    expect(cards[1]).toContain(MACHINE)
    const bars = picture().querySelectorAll<HTMLElement>('[data-lift="machines"] .lk-lf-bar')
    expect(bars).toHaveLength(2)
    expect([...bars].every((b) => b.style.background !== '')).toBe(true)
    expect(bars[0].style.background).not.toBe(bars[1].style.background)
    press(need('look-pick-away'))
    expect(picture().getAttribute('data-pv')).toBe('away')
    expect(picture().querySelector('[data-lift="away"]')!.textContent).toContain(MODEL[OTHER])
  })

  it('on a Mac the picture has the three lights and the page draws no window buttons; the computer\'s name is the one given', () => {
    show({ mac: true, computer: 'Example MacBook', windowControls: <button type="button" data-testid="window-button">x</button> })
    expect(picture().querySelector('[data-testid="title-bar-part-lights"]')).not.toBeNull()
    expect($('window-button')).toBeNull()
    expect(need('look-frame').hasAttribute('data-mac')).toBe(true)
    expect(picture().textContent).toContain('Example MacBook')
    expect(picture().textContent).not.toContain(COMPUTER)
  })

  it('with no name of its own, the picture on a Mac names this computer as the Mac drawing does, and elsewhere as the other does', () => {
    show({ mac: true })
    // Every header of this computer's session that the picture draws, the lifted copy among them.
    const heads = () => Array.from(picture().querySelectorAll('[data-testid="session-head-part"]'), (h) => h.textContent ?? '').filter((t) => t.startsWith('Checkout flow'))
    expect(heads()).toHaveLength(2)
    for (const head of heads()) expect(head).toContain("Jane's MacBook Pro")
    expect(picture().textContent).not.toContain(COMPUTER)
    show({ mac: false })
    for (const head of heads()) expect(head).toContain('STUDIO-PC')
    expect(picture().textContent).not.toContain("Jane's MacBook Pro")
  })
})

describe('the page grows evenly between the two drawn sizes', () => {
  it('is as drawn at 1100 by 700 and at 1500 by 940, and never past either', () => {
    expect(growth(DRAWN_SMALL.width, DRAWN_SMALL.height)).toBe(0)
    expect(growth(DRAWN_LARGE.width, DRAWN_LARGE.height)).toBe(1)
    expect(growth(900, 600)).toBe(0)
    expect(growth(2560, 1440)).toBe(1)
    expect(growth(0, 0)).toBe(0)
  })

  it('follows the tighter of width and height, so nothing is cut at 1280 by 720', () => {
    expect(growth(1280, 720)).toBeCloseTo(20 / 240, 6)
    expect(growth(1500, 700)).toBe(0)
    expect(growth(1100, 940)).toBe(0)
  })

  it('never steps back as the window gets larger', () => {
    let last = 0
    for (let i = 0; i <= 40; i++) {
      const k = growth(1100 + i * 10, 700 + i * 6)
      expect(k).toBeGreaterThanOrEqual(last)
      last = k
    }
    expect(last).toBe(1)
  })

  it('the frame writes how far it has grown onto itself', () => {
    show()
    expect(need('look-frame').style.getPropertyValue('--lk-k')).toBe('0.0000')
    expect(need('look-frame').getAttribute('data-at')).toBe('new')
  })
})
