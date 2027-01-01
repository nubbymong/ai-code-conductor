// @vitest-environment jsdom
/**
 * Ask Conductor's answer where it is asked (components/ask/AskBox.tsx, in the
 * sidebar's card): one press opens the field with the cursor in it, Enter asks,
 * the answer stands under it, Escape closes it and gives the focus back. The
 * box's words, what it sends (nothing for a question the guide does not match),
 * how it ends, and Open as a session doing what the card did.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))
const launched = vi.fn(async () => 'ask-tab')
vi.mock('../../../src/renderer/lib/askConductor', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/lib/askConductor')>()),
  launchAskConductor: (...args: unknown[]) => launched(...(args as [])),
}))

const { default: AskConductorDock } = await import('../../../src/renderer/components/sidebar/AskConductorDock')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAskAnswerStore } = await import('../../../src/renderer/stores/askAnswerStore')
const { AskBox } = await import('../../../src/renderer/components/ask/AskBox')
const { ASK_NOT_FOUND } = await import('../../../src/shared/ask-answer')
const { shortDate } = await import('../../../src/renderer/components/accounts/ledger')

let container: HTMLDivElement
let root: Root
const calls: string[] = []
let settle!: (v: unknown) => void
const answer = vi.fn((question: string) => { calls.push(question); return new Promise((resolve) => { settle = resolve }) })
const cancel = vi.fn(async () => true)

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  calls.length = 0
  answer.mockClear(); cancel.mockClear(); launched.mockClear()
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    ask: { answer, cancel },
    askConductor: { onNotice: () => () => {}, handOff: vi.fn(), cancel: vi.fn() },
  }
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useAskAnswerStore.getState().reset()
  useSettingsStore.setState({
    settings: { ...useSettingsStore.getState().settings, showTips: false, showAskConductor: true, claudeEnabled: true, codexEnabled: false },
  } as never)
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const render = (props: Partial<React.ComponentProps<typeof AskConductorDock>> = {}) =>
  act(() => { root.render(<AskConductorDock onOpened={() => {}} isActive={false} {...props} />) })
const ux = (id: string) => document.querySelector<HTMLElement>(`[data-ux-id="${id}"]`)
const t = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const card = () => ux('sidebar-ask-pill')!
const input = () => t('ask-input') as HTMLInputElement
const pane = () => t('ask-answer')!.textContent
const said = () => document.querySelector('[data-testid="ask-said"]')!.textContent
const click = (el: HTMLElement) => act(() => { el.click() })
function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => { setter.call(input(), value); input().dispatchEvent(new Event('input', { bubbles: true })) })
}
const key = (el: HTMLElement, name: string, extra: Record<string, unknown> = {}) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...extra })) })
const ask = (value: string) => { type(value); key(input(), 'Enter') }
const end = async (v: unknown) => { await act(async () => { settle(v); await Promise.resolve() }) }
const Q = 'How do I start another session?'
/** The clock of the cases that say a day: a Monday morning. */
const NOW = new Date(2026, 11, 7, 6, 0)

describe('one press on the card', () => {
  it('opens the field with the cursor in it, and opens no tab', () => {
    render()
    expect(t('ask-box')).toBeNull()
    expect(card().getAttribute('aria-expanded')).toBe('false')
    click(card())
    expect(card().getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(input())
    expect(launched).not.toHaveBeenCalled()
  })

  it('shows the drawn words of the empty field: the placeholder, three questions to try and the pane\'s hint', () => {
    render()
    click(card())
    expect(input().getAttribute('placeholder')).toBe('Ask anything about this app')
    expect(input().getAttribute('aria-label')).toBe('Ask a question')
    expect(input().maxLength).toBe(2000)
    expect(t('ask-go')!.textContent).toBe('Ask')
    expect([...document.querySelectorAll('[data-testid^="ask-question-"]')].map((b) => b.textContent)).toEqual([
      'How do I start another session?', 'What does Needs you mean?', 'How do I use another computer?',
    ])
    expect(t('ask-answer')!.getAttribute('aria-label')).toBe('Ask Conductor\'s answer')
    expect(pane()).toBe('The answer shows here.')
    expect(t('ask-open-session')!.textContent).toBe('Open as a session')
    expect(t('ask-cancel')).toBeNull()
    expect(t('ask-again')).toBeNull()
  })

  it('closes the field again on a second press', () => {
    render()
    click(card())
    click(card())
    expect(t('ask-box')).toBeNull()
  })

  it('Escape closes the field and gives the focus back to the card', () => {
    render()
    click(card())
    key(input(), 'Escape')
    expect(t('ask-box')).toBeNull()
    expect(document.activeElement).toBe(card())
  })

  it('with no assistant on, the card says what it says today and opens nothing', () => {
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, claudeEnabled: false, codexEnabled: false } } as never)
    render()
    click(card())
    expect(t('ask-box')).toBeNull()
    expect(ux('sidebar-ask-off')).not.toBeNull()
    expect(launched).not.toHaveBeenCalled()
  })

  it('hidden by the person, neither the card nor the field is drawn', () => {
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, showAskConductor: false } } as never)
    render()
    expect(card()).toBeNull()
    expect(t('ask-box')).toBeNull()
  })

  it('on the collapsed rail, which has no room for it, the press opens a session as before', () => {
    render({ collapsed: true })
    click(card())
    expect(launched).toHaveBeenCalledTimes(1)
    expect(t('ask-box')).toBeNull()
  })
})

describe('asking', () => {
  it('Enter asks, the question stands in the pane, and the answer under it, announced once when it is whole', async () => {
    render()
    click(card())
    ask(Q)
    expect(calls).toEqual([Q])
    expect(input().value).toBe('')
    expect(pane()).toBe(`> ${Q}`)
    expect(said()).toBe('')
    expect(t('ask-cancel')!.textContent).toBe('Cancel')
    expect(t('ask-go')).toBeNull()
    await end({ ok: true, answer: 'Press New, at the top of the sidebar.' })
    expect(pane()).toBe(`> ${Q}\n\nPress New, at the top of the sidebar.`)
    expect(said()).toBe('Press New, at the top of the sidebar.')
    expect(t('ask-go')).not.toBeNull()
    expect(document.querySelectorAll('[aria-live="polite"][data-testid="ask-said"]')).toHaveLength(1)
    expect(t('ask-answer')!.getAttribute('aria-live')).toBeNull()
  })

  it('shows something on the press itself, then the app\'s waiting line, which says Asking to a reader', async () => {
    vi.useFakeTimers()
    try {
      render()
      click(card())
      ask(Q)
      expect(pane()).toBe(`> ${Q}`)
      expect(t('ask-cancel')).not.toBeNull()
      await act(async () => { vi.advanceTimersByTime(400) })
      const part = t('ask-wait')!
      expect(part.getAttribute('data-wait-form')).toBe('edge')
      expect(part.querySelector('.wt-light')).not.toBeNull()
      expect(part.querySelector('output')!.textContent).toBe('Asking')
    } finally {
      vi.useRealTimers()
    }
  })

  it('one of the questions to try asks itself', () => {
    render()
    click(card())
    click(t('ask-question-needs-you')!)
    expect(calls).toEqual(['What does Needs you mean?'])
  })

  it('a question nothing in the guide matches gets the drawn answer, with no run', () => {
    render()
    click(card())
    ask('quokka saxophone marmalade')
    expect(calls).toEqual([])
    expect(answer).toHaveBeenCalledTimes(0)
    expect(pane()).toBe(`> quokka saxophone marmalade\n\n${ASK_NOT_FOUND}`)
    expect(said()).toBe(ASK_NOT_FOUND)
  })

  it('takes one question at a time, and nothing blank', () => {
    render()
    click(card())
    ask('   ')
    expect(calls).toEqual([])
    ask(Q)
    ask('What is effort?')
    expect(calls).toEqual([Q])
  })

  it('a box that is given something to do for Enter on the empty field does it, and asks nothing', () => {
    const onEnterEmpty = vi.fn()
    act(() => { root.render(<AskBox place="setup" onEnterEmpty={onEnterEmpty} />) })
    key(input(), 'Enter')
    ask('   ')
    expect(onEnterEmpty).toHaveBeenCalledTimes(2)
    expect(calls).toEqual([])
    ask(Q)
    expect(calls).toEqual([Q])
    expect(onEnterEmpty).toHaveBeenCalledTimes(2)
  })

  it('and not while a question is being answered', async () => {
    const onEnterEmpty = vi.fn()
    act(() => { root.render(<AskBox place="setup" onEnterEmpty={onEnterEmpty} />) })
    ask(Q)
    key(input(), 'Enter')
    expect(onEnterEmpty).not.toHaveBeenCalled()
    await end({ ok: true, answer: 'Press New.' })
    key(input(), 'Enter')
    expect(onEnterEmpty).toHaveBeenCalledTimes(1)
  })

  it('Enter while an input method is still composing asks nothing', () => {
    render()
    click(card())
    type(Q)
    key(input(), 'Enter', { isComposing: true })
    expect(calls).toEqual([])
  })

  it('a refusal says its words with Try again, which asks the same question', async () => {
    render()
    click(card())
    ask(Q)
    await end({ ok: false, reason: 'limit-reached' })
    expect(pane()).toBe(`> ${Q}\n\nLimit reached`)
    expect(said()).toBe('Limit reached')
    click(t('ask-again')!)
    expect(calls).toEqual([Q, Q])
    await end({ ok: false, reason: 'not-signed-in' })
    expect(pane()).toContain('Not signed in')
  })

  // A whole sentence in the box. The day and the clock are the Accounts page's own
  // (one time style in the app), so the far day reads as the machine writes it.
  it.each<[string, Date, () => string]>([
    ['today', new Date(2026, 11, 7, 8, 42), () => 'today at 08:42'],
    ['tomorrow', new Date(2026, 11, 8, 8, 42), () => 'tomorrow at 08:42'],
    ['a later day', new Date(2026, 11, 10, 8, 0), () => `on ${shortDate(new Date(2026, 11, 10, 8, 0).getTime(), NOW.getTime())} at 08:00`],
  ])('a limit that ends %s says whose it is and when it resets, in one sentence', async (_day, ends, when) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(NOW)
      render()
      click(card())
      ask(Q)
      await end({ ok: false, reason: 'limit-reached', resetsAt: ends.toISOString() })
      const words = `This account's limit is reached. It resets ${when()}.`
      expect(pane()).toBe(`> ${Q}\n\n${words}`)
      expect(said()).toBe(words)
      // The next one, with nothing known of its end, says the two words again.
      click(t('ask-again')!)
      await end({ ok: false, reason: 'limit-reached' })
      expect(pane()).toBe(`> ${Q}\n\nLimit reached`)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a limit whose end has passed, or cannot be read, says the two words', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(NOW)
      render()
      click(card())
      ask(Q)
      await end({ ok: false, reason: 'limit-reached', resetsAt: new Date(NOW.getTime() - 60_000).toISOString() })
      expect(pane()).toBe(`> ${Q}\n\nLimit reached`)
      click(t('ask-again')!)
      await end({ ok: false, reason: 'limit-reached', resetsAt: 'not a time' })
      expect(pane()).toBe(`> ${Q}\n\nLimit reached`)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['not-installed', 'Not installed'],
    ['update-needed', 'Update needed'],
    ['program-unavailable', 'The assistant could not be started. Check it in Settings, Accounts.'],
  ])('a program refused as %s says so, with Try again', async (reason, words) => {
    render()
    click(card())
    ask(Q)
    await end({ ok: false, reason })
    expect(pane()).toBe(`> ${Q}\n\n${words}`)
    expect(t('ask-again')).not.toBeNull()
  })

  it('a sign-in that must be confirmed names the way out, and offers no Try again for it', async () => {
    render()
    click(card())
    ask(Q)
    await end({ ok: false, reason: 'unverified' })
    const words = 'This sign-in needs your confirmation each time. Open as a session to confirm it.'
    expect(pane()).toBe(`> ${Q}\n\n${words}`)
    expect(said()).toBe(words)
    expect(t('ask-again')).toBeNull()
    expect(t('ask-open-session')).not.toBeNull()
  })

  it('a box with no Open as a session does not tell the person to press it', async () => {
    act(() => { root.render(<AskBox place="guide" />) })
    ask(Q)
    await end({ ok: false, reason: 'unverified' })
    expect(pane()).toBe(`> ${Q}\n\nThis sign-in needs your confirmation each time.`)
    expect(t('ask-again')).toBeNull()
    expect(t('ask-open-session')).toBeNull()
  })

  it('a reply that never comes back is no answer', async () => {
    answer.mockImplementationOnce(() => Promise.reject(new Error('gone')))
    render()
    click(card())
    await act(async () => { ask(Q) })
    expect(pane()).toContain('No answer came')
  })

  it('Cancel ends it at once and leaves the field ready; a reply that comes after is not shown', async () => {
    render()
    click(card())
    ask(Q)
    click(t('ask-cancel')!)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(pane()).toBe('The answer shows here.')
    await end({ ok: true, answer: 'too late' })
    expect(pane()).toBe('The answer shows here.')
    expect(document.activeElement).toBe(input())
  })

  it('keeps the question and answer while the app runs: closed and opened again, they are still there', async () => {
    render()
    click(card())
    ask(Q)
    key(input(), 'Escape')
    await end({ ok: true, answer: 'Press New.' })
    click(card())
    expect(pane()).toBe(`> ${Q}\n\nPress New.`)
    expect(cancel).not.toHaveBeenCalled()
  })

  it('Open as a session does what the card did', async () => {
    const opened = vi.fn()
    render({ onOpened: opened })
    click(card())
    await act(async () => { t('ask-open-session')!.click() })
    expect(launched).toHaveBeenCalledTimes(1)
    expect(launched.mock.calls[0]).toEqual([])
    expect(opened).toHaveBeenCalledTimes(1)
    expect(t('ask-box')).toBeNull()
  })

  it('every button and field of the box has a test id and a ux id', () => {
    render()
    click(card())
    for (const el of t('ask-box')!.querySelectorAll('button, input')) {
      expect(el.getAttribute('data-testid'), el.textContent ?? '').toBeTruthy()
      expect(el.getAttribute('data-ux-id'), el.textContent ?? '').toBeTruthy()
    }
  })
})

describe('the questions to try make way for the answer, in the sidebar alone', () => {
  const chips = () => [...document.querySelectorAll('[data-testid^="ask-question-"]')]
  const group = () => document.querySelector('[aria-label="Questions to try"]')
  const asked = () => t('ask-box')!.classList.contains('askbox--asked')
  const open = () => { render(); click(card()) }
  const reopen = () => { key(input(), 'Escape'); click(card()) }

  it('stand until the first question of this opening is sent, then are not drawn and the answer takes their room', async () => {
    open()
    type('How do')
    expect(chips()).toHaveLength(3)
    expect(asked()).toBe(false)
    ask(Q)
    expect(group()).toBeNull()
    expect(chips()).toHaveLength(0)
    expect(asked()).toBe(true)
    await end({ ok: true, answer: 'Press New.' })
    expect(group()).toBeNull()
    expect(asked()).toBe(true)
  })

  it('leave the cursor in the field when one of them is the question, never on something that is gone', () => {
    open()
    const chip = t('ask-question-needs-you')!
    act(() => { chip.focus() })
    click(chip)
    expect(calls).toEqual(['What does Needs you mean?'])
    expect(chips()).toHaveLength(0)
    expect(document.activeElement).toBe(input())
  })

  it('are back when the card is closed and opened again, with the answer still there', async () => {
    open()
    ask(Q)
    await end({ ok: true, answer: 'Press New.' })
    reopen()
    expect(chips()).toHaveLength(3)
    expect(asked()).toBe(false)
    expect(pane()).toBe(`> ${Q}\n\nPress New.`)
  })

  it('count a question refused at once as sent, with no run or from the app', async () => {
    open()
    ask('quokka saxophone marmalade')
    expect(calls).toEqual([])
    expect(chips()).toHaveLength(0)
    reopen()
    ask(Q)
    await end({ ok: false, reason: 'not-signed-in' })
    expect(chips()).toHaveLength(0)
  })

  it('count Try again as a question sent, and leave the cursor in the field', async () => {
    open()
    ask(Q)
    await end({ ok: false, reason: 'no-answer' })
    reopen()
    expect(chips()).toHaveLength(3)
    click(t('ask-again')!)
    expect(chips()).toHaveLength(0)
    expect(document.activeElement).toBe(input())
  })

  it('stay where nothing was sent: blanks, or Ask with an empty field', () => {
    open()
    ask('   ')
    click(t('ask-go')!)
    expect(calls).toEqual([])
    expect(chips()).toHaveLength(3)
    expect(asked()).toBe(false)
  })

  it.each(['setup', 'guide'] as const)('stay in the %s place, asked or not', async (place) => {
    act(() => { root.render(<AskBox place={place} />) })
    ask(Q)
    expect(chips()).toHaveLength(3)
    await end({ ok: true, answer: 'Press New.' })
    expect(chips()).toHaveLength(3)
    expect(asked()).toBe(false)
  })
})
