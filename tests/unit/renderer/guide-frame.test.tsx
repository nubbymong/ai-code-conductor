// @vitest-environment jsdom
// The Feature Guide's page as the app places it (2.1.3-beta.45, GUIDE45;
// components/FeatureGuidePage.tsx, guide/Field.tsx): the field in its head is
// Ask Conductor's box, a feature asked for from elsewhere is shown, and a
// button goes to the thing itself.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import FeatureGuidePage from '../../../src/renderer/components/FeatureGuidePage'
import { FIELD_NAME, FIELD_WORDS } from '../../../src/renderer/guide/Field'
import { openReal } from '../../../src/renderer/guide/opens'
import { launchAskConductor } from '../../../src/renderer/lib/askConductor'
import { ASK_CLAUDE_OFF } from '../../../src/renderer/lib/askConductorGate'
import { useAskAnswerStore } from '../../../src/renderer/stores/askAnswerStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { ASK_NOT_FOUND } from '../../../src/shared/ask-answer'
import { guideFind } from '../../../src/shared/guide/search'
import { GUIDE_TOPICS, GUIDE_WALKS, guideRowName } from '../../../src/shared/guide'
import '../../helpers/window-providers'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/guide/pictures', async (original) => ({
  ...(await original<typeof import('../../../src/renderer/guide/pictures')>()),
  loadPack: vi.fn(async () => null),
}))
vi.mock('../../../src/renderer/guide/opens', () => ({ openReal: vi.fn() }))
vi.mock('../../../src/renderer/lib/askConductor', async (original) => ({
  ...(await original<typeof import('../../../src/renderer/lib/askConductor')>()),
  launchAskConductor: vi.fn(async () => 'session-1'),
}))

const answer = vi.fn(async () => ({ ok: true as const, answer: 'Press New, then pick a folder.' }))

let container: HTMLDivElement
let root: Root
const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byId = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)!
const field = () => byId<HTMLInputElement>('ask-input')
const heading = () => q('h2')!.textContent
const names = () => [...container.querySelectorAll('.fg-nm')].map((e) => e.textContent)
const topics = () => container.querySelectorAll('.fg-th').length
/** The rows of the topic the page opens on. */
const FIRST_ROWS = GUIDE_TOPICS[0].guides.map(guideRowName)
const answerShown = () => byId('guide-ask').getAttribute('data-answer')

const draw = async (node: React.ReactNode) => { await act(async () => { root.render(node) }) }
const page = (more: Partial<React.ComponentProps<typeof FeatureGuidePage>> = {}) => draw(<FeatureGuidePage onNavigateToSessions={vi.fn()} {...more} />)
const type = (words: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words)
  field().dispatchEvent(new Event('input', { bubbles: true }))
})
const key = (k: string, target: Element = field()) => act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
const setProviders = (over: { claudeEnabled?: boolean; codexEnabled?: boolean }) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...over }, isLoaded: true })

beforeEach(() => {
  vi.clearAllMocks()
  setProviders({})
  useAskAnswerStore.getState().reset()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { ask: { answer, cancel: vi.fn() } }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.unstubAllGlobals()
})

const QUESTION = 'How do I start my first session?'

describe('the field in the page head', () => {
  it('stands with the page own words, and keeps them when it is drawn again', async () => {
    await page()
    expect(field().placeholder).toBe(FIELD_WORDS)
    expect(field().getAttribute('aria-label')).toBe(FIELD_NAME)
    await type('colour')
    await page()
    expect(field().placeholder).toBe(FIELD_WORDS)
    expect(field().getAttribute('aria-label')).toBe(FIELD_NAME)
  })

  it('typing leaves the features that fit', async () => {
    await page()
    await type('transcripts')
    expect(names()).toContain(GUIDE_WALKS.transcripts.name)
    expect(names()).not.toContain(GUIDE_WALKS.memory.name)
    await type('')
    expect(topics()).toBe(8)
    expect(names()).toEqual(FIRST_ROWS)
  })

  it('Enter opens the step that answers, keeps the question and asks it', async () => {
    await page()
    expect(answerShown()).toBe('0')
    await type(QUESTION)
    await key('Enter')
    const hit = guideFind(QUESTION)![0]
    expect(heading()).toBe(GUIDE_WALKS[hit.name].name)
    expect(q('.fg-capn')!.textContent).toBe(`Step ${(hit.step ?? 0) + 1} of ${GUIDE_WALKS[hit.name].steps.length}`)
    expect(field().value, 'the question stays in the field').toBe(QUESTION)
    expect(answer).toHaveBeenCalledExactlyOnceWith(QUESTION)
    expect(answerShown()).toBe('1')
    expect(byId('ask-answer').textContent).toContain('Press New, then pick a folder.')
  })

  it('a press elsewhere puts the answer away, and the field brings it back', async () => {
    await page()
    await type(QUESTION)
    await key('Enter')
    await act(async () => { byId('guide-names').dispatchEvent(new Event('pointerdown', { bubbles: true })) })
    expect(answerShown()).toBe('0')
    await act(async () => { field().blur(); field().focus() })
    expect(answerShown()).toBe('1')
  })

  it('Escape empties the field and puts the answer away', async () => {
    await page()
    await type(QUESTION)
    await key('Enter')
    await key('Escape')
    expect(field().value).toBe('')
    expect(answerShown()).toBe('0')
    expect(topics()).toBe(8)
    expect(names()).toEqual(FIRST_ROWS)
  })

  it('where nothing fits, the box own sentence, and no run', async () => {
    await page()
    await type('zebra quagga')
    await key('Enter')
    expect(answer).not.toHaveBeenCalled()
    expect(byId('ask-answer').textContent).toContain(ASK_NOT_FOUND)
    expect(answerShown()).toBe('1')
  })

  it('Down goes from the field to the list', async () => {
    await page()
    await key('ArrowDown')
    expect(document.activeElement?.getAttribute('data-testid')).toMatch(/^guide-name-/)
  })

  it('Down goes to the open guide\'s topic where it is folded and there is no row', async () => {
    await page()
    await act(async () => { byId<HTMLButtonElement>('guide-topic-first-steps').click() })
    await key('ArrowDown')
    expect(document.activeElement?.getAttribute('data-testid')).toBe('guide-topic-first-steps')
  })

  it('Open as a session starts the Ask tab with the question asked here, and shows the sessions', async () => {
    const onNavigateToSessions = vi.fn()
    await page({ onNavigateToSessions })
    await type(QUESTION)
    await key('Enter')
    await act(async () => { byId<HTMLButtonElement>('ask-open-session').click() })
    expect(launchAskConductor).toHaveBeenCalledExactlyOnceWith(QUESTION)
    expect(onNavigateToSessions).toHaveBeenCalledTimes(1)
  })

  it('with Claude Code off and Codex on, a session is still offered (Ask runs on Codex)', async () => {
    setProviders({ claudeEnabled: false, codexEnabled: true })
    await page()
    expect(q('[data-testid="ask-open-session"]')).not.toBeNull()
  })

  it('with neither assistant on, Enter still finds, asks nothing and says why', async () => {
    setProviders({ claudeEnabled: false, codexEnabled: false })
    await page()
    expect(q('[data-testid="ask-open-session"]')).toBeNull()
    await type(QUESTION)
    await key('Enter')
    expect(answer).not.toHaveBeenCalled()
    expect(heading()).toBe(GUIDE_WALKS[guideFind(QUESTION)![0].name].name)
    expect(byId('guide-ask-off').textContent).toBe(ASK_CLAUDE_OFF)
    expect(answerShown()).toBe('0')
    expect(field().value).toBe(QUESTION)
  })

  it('the key / goes to the field', async () => {
    await page()
    await key('/', document.body)
    expect(document.activeElement).toBe(field())
  })
})

describe('a second question while the first is being answered', () => {
  const SECOND = 'what does the bell mean'
  const shownQuestion = () => byId('ask-answer').querySelector('.askbox-q')?.textContent
  const openSession = () => act(async () => { byId<HTMLButtonElement>('ask-open-session').click() })
  /** The first answer is held back until the test lets it come. */
  function held(): (text: string) => Promise<void> {
    let give: (text: string) => void = () => {}
    answer.mockImplementationOnce(() => new Promise((done) => { give = (text) => done({ ok: true, answer: text }) }))
    return (text) => act(async () => { give(text) })
  }

  it('leaves the panel and the first question as they are, keeps the new words, and asks them once the answer is there', async () => {
    const come = held()
    await page()
    await type(QUESTION)
    await key('Enter')
    const first = heading()
    await type(SECOND)
    await key('Enter')
    expect(answer).toHaveBeenCalledExactlyOnceWith(QUESTION)
    expect(shownQuestion()).toBe(`> ${QUESTION}`)
    expect(field().value).toBe(SECOND)
    expect(heading()).toBe(first)
    await openSession()
    expect(launchAskConductor, 'the question the panel shows').toHaveBeenLastCalledWith(QUESTION)

    await come('Press New, then pick a folder.')
    expect(byId('ask-answer').textContent).toContain('Press New, then pick a folder.')
    expect(field().value, 'the new words are still there').toBe(SECOND)
    await key('Enter')
    expect(answer).toHaveBeenLastCalledWith(SECOND)
    expect(answer).toHaveBeenCalledTimes(2)
    expect(shownQuestion()).toBe(`> ${SECOND}`)
    expect(heading()).toBe(GUIDE_WALKS[guideFind(SECOND)![0].name].name)
  })

  it('shows the panel again for an Enter while it is asking, whoever asked', async () => {
    held()
    await page()
    await act(async () => { useAskAnswerStore.getState().ask(QUESTION) })
    await type(SECOND)
    expect(answerShown()).toBe('0')
    await key('Enter')
    expect(answerShown()).toBe('1')
    expect(shownQuestion()).toBe(`> ${QUESTION}`)
    expect(field().value).toBe(SECOND)
    expect(answer).toHaveBeenCalledTimes(1)
    await openSession()
    expect(launchAskConductor, 'the question the panel shows, though another place asked it').toHaveBeenLastCalledWith(QUESTION)
  })

  it('takes the question another place asked after this page asked its own, the one the panel now shows', async () => {
    await page()
    await type(QUESTION)
    await key('Enter')
    await act(async () => { useAskAnswerStore.getState().ask(SECOND) })
    expect(shownQuestion()).toBe(`> ${SECOND}`)
    expect(field().value, 'the page keeps its own words in the field').toBe(QUESTION)
    await openSession()
    expect(launchAskConductor, 'the question the panel shows, not the one this page asked').toHaveBeenLastCalledWith(SECOND)
  })

  it('once its own question is answered, hands on the one another place asked next', async () => {
    const come = held()
    await page()
    await type(QUESTION)
    await key('Enter')
    await come('Press New, then pick a folder.')
    expect(byId('ask-answer').textContent).toContain('Press New, then pick a folder.')
    await act(async () => { useAskAnswerStore.getState().ask(SECOND) })
    expect(shownQuestion()).toBe(`> ${SECOND}`)
    await openSession()
    expect(launchAskConductor).toHaveBeenCalledExactlyOnceWith(SECOND)
  })

  it('Escape closes the panel and cancels the run this page started, and the next Enter asks', async () => {
    const come = held()
    const cancel = vi.fn()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { ask: { answer, cancel } }
    await page()
    await type(QUESTION)
    await key('Enter')
    await key('Escape')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(answerShown()).toBe('0')
    await type(SECOND)
    await key('Enter')
    expect(answer).toHaveBeenLastCalledWith(SECOND)
    expect(shownQuestion()).toBe(`> ${SECOND}`)
    await come('an answer to the first, too late')
    expect(byId('ask-answer').textContent).not.toContain('too late')
    await openSession()
    expect(launchAskConductor).toHaveBeenLastCalledWith(SECOND)
  })

  it('Escape leaves a run this page did not start', async () => {
    held()
    const cancel = vi.fn()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { ask: { answer, cancel } }
    await page()
    await act(async () => { useAskAnswerStore.getState().ask(QUESTION) })
    await key('Escape')
    expect(cancel).not.toHaveBeenCalled()
    expect(useAskAnswerStore.getState().phase).toBe('asking')
  })

  it('Escape leaves a run another place started, with an earlier question of this page still in the field', async () => {
    const cancel = vi.fn()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { ask: { answer, cancel } }
    await page()
    await type(QUESTION)
    await key('Enter')
    held()
    await act(async () => { useAskAnswerStore.getState().ask(SECOND) })
    await key('Escape')
    expect(cancel).not.toHaveBeenCalled()
    expect(useAskAnswerStore.getState().phase).toBe('asking')
  })

  it('Try again pressed here is a run this page started, so Escape cancels it too', async () => {
    const cancel = vi.fn()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { ask: { answer, cancel } }
    answer.mockImplementationOnce(async () => ({ ok: false, reason: 'no-answer' }) as never)
    await page()
    await type(QUESTION)
    await key('Enter')
    held()
    await act(async () => { byId<HTMLButtonElement>('ask-again').click() })
    expect(useAskAnswerStore.getState().phase).toBe('asking')
    await key('Escape')
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})

describe('a feature asked for from elsewhere', () => {
  it('is shown, and the ask is used up', async () => {
    const onCardShown = vi.fn()
    await page({ openCard: { id: 'machines' }, onCardShown })
    expect(heading()).toBe(GUIDE_WALKS.machines.name)
    expect(onCardShown).toHaveBeenCalledTimes(1)
  })

  it('is shown over what is open, each time it is asked', async () => {
    const onCardShown = vi.fn()
    await page({ onCardShown })
    const first = heading()
    await page({ openCard: { id: 'machines' }, onCardShown })
    expect(heading()).toBe(GUIDE_WALKS.machines.name)
    await act(async () => { byId<HTMLButtonElement>('guide-topic-first-steps').click() })
    expect(heading()).toBe(first)
    await page({ openCard: { id: 'machines' }, onCardShown })
    expect(heading()).toBe(GUIDE_WALKS.machines.name)
    expect(onCardShown).toHaveBeenCalledTimes(2)
  })

  it('that the guide does not have leaves what is open as it was', async () => {
    const onCardShown = vi.fn()
    await page({ onCardShown })
    // Another feature than the first, so that going back to the first would show.
    await act(async () => { byId<HTMLButtonElement>('guide-name-saved-configs').click() })
    await page({ openCard: { id: 'no-such-thing' }, onCardShown })
    expect(heading()).toBe(GUIDE_WALKS['saved-configs'].name)
    expect(onCardShown).toHaveBeenCalledTimes(1)
  })
})

describe('the button to the thing itself', () => {
  it('goes where the walk says, with the guide own field for a question', async () => {
    await page()
    await act(async () => { byId<HTMLButtonElement>('guide-open-real').click() })
    expect(openReal).toHaveBeenCalledExactlyOnceWith(GUIDE_WALKS['first-config'].button.opens, expect.any(Function))
    await act(async () => { vi.mocked(openReal).mock.calls[0][1]() })
    expect(document.activeElement).toBe(field())
  })
})
