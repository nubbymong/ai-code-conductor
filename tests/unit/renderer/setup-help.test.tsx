// @vitest-environment jsdom
/** 2.1.3-beta.45, page five of the short setup: ask a question where it is, then the guide's cards. */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
const ask = { answer: vi.fn(async () => ({ ok: true, answer: 'Press New.' })), cancel: vi.fn() }
;(globalThis as any).window.electronAPI = { ask, window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

/** The words the guide's files give a feature, changed here for one test. */
const changed = vi.hoisted(() => ({ canvas: null as null | { name: string; since: string; small: string } }))
vi.mock('../../../src/shared/guide', async (actual) => {
  const real = await actual<typeof import('../../../src/shared/guide')>()
  return { ...real, GUIDE_WALKS: new Proxy(real.GUIDE_WALKS, { get: (walks, key: keyof typeof real.GUIDE_WALKS) => (key === 'canvas' && changed.canvas ? { ...walks.canvas, ...changed.canvas } : walks[key]) }) }
})

const { GUIDE_WALKS } = await import('../../../src/shared/guide')
const { HelpPage } = await import('../../../src/renderer/setup/HelpPage')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAskAnswerStore } = await import('../../../src/renderer/stores/askAnswerStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')

let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
beforeEach(() => {
  changed.canvas = null
  onNext.mockClear()
  ask.answer.mockClear()
  useAskAnswerStore.getState().reset()
  useProviderAccountsStore.setState({ snapshot: { providers: [{ providerId: 'claude', displayName: 'Claude Code' }, { providerId: 'codex', displayName: 'Codex' }] } as any })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const open = async () => { await act(async () => { root.render(<HelpPage step={5} steps={7} onNext={onNext} />) }) }
const get = <T extends Element = HTMLElement>(id: string) => container.querySelector<T>(`[data-testid="${id}"]`) as T
const all = (s: string) => Array.from(container.querySelectorAll(s))

describe('the page on where to ask', () => {
  it('has the words, and the answer box with the cursor in it', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('There is a lot more')
    expect(get('setup-line').textContent).toBe('You do not have to learn it. Ask.')
    expect(all('.setup-hl-verb').map((e) => e.textContent)).toEqual(['Ask a question', 'Browse every feature'])
    expect(all('.setup-hl-what').map((e) => e.textContent)).toEqual(["It answers from this app's own guide.", 'Each one shown in steps.'])
    expect(all('.setup-hl-where').map((e) => e.textContent)).toEqual(['Foot of the sidebar', 'Top of the sidebar'])
    expect(get<HTMLInputElement>('ask-input').placeholder).toBe('Ask anything about this app')
    expect(document.activeElement).toBe(get('ask-input'))
    expect(all('[data-testid^="ask-question-"]')).toHaveLength(3)
  })

  it('Enter in the empty field goes on, as Next does', async () => {
    await open()
    await act(async () => { get('ask-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(ask.answer).not.toHaveBeenCalled()
  })

  it('the card puts the cursor back in the field', async () => {
    await open()
    get<HTMLButtonElement>('setup-next').focus()
    await act(async () => { get<HTMLButtonElement>('setup-help-ask-card').click() })
    expect(document.activeElement).toBe(get('ask-input'))
  })

  it('answers a question in place', async () => {
    await open()
    await act(async () => { get<HTMLButtonElement>('ask-question-start').click() })
    expect(ask.answer).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
    expect(get('ask-answer').textContent).toContain('Press New.')
  })

  it('says which assistant answers only where there is a choice', async () => {
    await open()
    expect(container.querySelector('.ask-h')!.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Runs on Claude Code')
    await act(async () => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false } }) })
    expect(container.querySelector('.ask-h')).toBeNull()
  })

  it('shows four of the guide\'s features, with the version each came in', async () => {
    await open()
    expect(all('.setup-fgc-t b').map((e) => e.textContent)).toEqual(['Agent Canvas', 'Machines', 'Snap Screenshot', 'Tokenomics'])
    // Said to a screen reader as what the guide holds: features, not cards.
    expect(container.querySelector('.setup-hl-cards')!.getAttribute('aria-label')).toBe('Four of its features: Agent Canvas, Machines, Snap Screenshot, Tokenomics')
    expect(all('.setup-fgc-t em').map((e) => e.textContent)).toEqual(['since 2.1', 'since 2.2', 'since 1.3', 'since 1.3'])
    await act(async () => { get<HTMLButtonElement>('setup-next').click() })
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('takes each one\'s words and version from the guide\'s own files, with two titles worded as drawn', async () => {
    await open()
    const four = (['canvas', 'machines', 'snap', 'tokenomics'] as const).map((n) => GUIDE_WALKS[n])
    expect(all('.setup-fgc-s').map((e) => e.textContent)).toEqual(four.map((w) => w.small))
    expect(all('.setup-fgc-t em').map((e) => e.textContent)).toEqual(four.map((w) => `since ${w.since}`))
    expect(all('.setup-fgc-t b').map((e) => e.textContent)).toEqual([four[0].name, 'Machines', 'Snap Screenshot', four[3].name])
  })

  it('says what the guide\'s files say now, not a copy of it', async () => {
    changed.canvas = { name: 'Another name', since: '9.9', small: 'Other words.' }
    await open()
    expect(all('.setup-fgc-t b')[0].textContent).toBe('Another name')
    expect(all('.setup-fgc-t em')[0].textContent).toBe('since 9.9')
    expect(all('.setup-fgc-s')[0].textContent).toBe('Other words.')
  })
})
