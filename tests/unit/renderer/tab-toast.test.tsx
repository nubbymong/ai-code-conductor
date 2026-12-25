// @vitest-environment jsdom
/**
 * 2.1.3-beta.32, lane L19: a tab's notices are its toast, a
 * lip out of the top-left corner of its status line
 * (src/renderer/components/TabToast.tsx), drawn from the approved "Notices
 * and dialogs" mockup v1 (canvas 08b4724ed85379c60447085e). The owner, 8 Dec
 * 2026: "I dont like the way you have done these notifications moving the
 * statusline up - notifications are good but the way you show them should be
 * a toast coming out of the top left of the status bar and should look more
 * blended with the app".
 *
 * Pinned here: the words of the mockup's NOTES table, one notice at a time in
 * a tab, a swap that fades the words while the lip keeps its place, each
 * time (paste 5 s, "May already be sent" 7 s, a send 3.2 s), a notice that
 * needs an answer and Disconnected staying, role="status" announced
 * politely, the action and the More menu on the keyboard, motion off, a tab
 * change in place, and that the toast takes no room: the command bar draws
 * no notice of its own (red with the old in-flow bar put back), and the
 * anchor and its clip take none (styles.css).
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const S = vi.hoisted(() => ({ sessions: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/stores/sessionStore', async () => {
  const { create: make } = await import('zustand')
  const useSessionStore = make(() => ({ sessions: S.sessions }))
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/paneOcclusionStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/stores/paneOcclusionStore')>()),
  useMenuOccludesNativePanes: () => {},
}))

const { TabToast, TOAST_HALF_MS, TOAST_MOTION_MS, tabRunStamp, shownTerminalOf } = await import('../../../src/renderer/components/TabToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { TOAST_MS, TOAST_WORDS, wordsOfNote, hintText } = await import('../../../src/renderer/lib/tab-toast-words')
const { noteForPlatform, notPasted } = await import('../../../src/shared/clipboard-paste')
const { PICTURE_ROWS } = await import('../../../src/shared/picture-words')
const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { _resetCanvasDecisionNoticesForTest, useCanvasDecisionNoticeStore } = await import('../../../src/renderer/stores/canvasDecisionNoticeStore')
const { decisionNoticeText } = await import('../../../src/shared/canvas-decision-notice')
const { broadcastNote, tallyBroadcast } = await import('../../../src/renderer/lib/commandBroadcast')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')

/** A canvas review's line, as the app builds it (shared/canvas-marker-line.ts). */
const LINE = 'Review R1 · 1 note · canvas abc123'
/** A decision main's record has not delivered: the prompt not ready in time. */
const BUSY = { key: 'abc123:R1', line: LINE, reason: 'busy-timeout', ended: false }
/** Main's canvas decision channels, as the preload gives them. */
function canvasApi(list: unknown[], over: Record<string, unknown> = {}) {
  const api = {
    decisionNotices: vi.fn(async () => list),
    decisionSendAgain: vi.fn(async () => ({ sent: true })),
    decisionDismiss: vi.fn(async () => ({ dismissed: true })),
    onDecisionNoticesChanged: vi.fn(),
    ...over,
  }
  ;(window as any).electronAPI = { canvas: api }
  return api
}
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve() })

const ROOT = path.resolve(__dirname, '../../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

let container: HTMLDivElement
let root: Root
let reduced = false

const st = () => usePasteHintStore.getState()
const q = <T extends HTMLElement = HTMLElement>(id: string) => document.body.querySelector<T>(`[data-testid="${id}"]`)
const toastEl = () => q('tab-toast')!
const isOpen = () => toastEl().hasAttribute('data-open')
const text = () => q('tab-toast-text')?.textContent ?? null
const hint = () => q('tab-toast-hint')?.textContent ?? null
const render = (sessionId = 's1') => act(() => { root.render(React.createElement(TabToast, { key: sessionId, sessionId })) })
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

beforeEach(() => {
  vi.useFakeTimers()
  reduced = false
  ;(window as any).matchMedia = (query: string) => ({ matches: reduced && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} })
  S.sessions = [{ id: 's1', createdAt: 1 }, { id: 's2', createdAt: 1 }]
  useSessionStore.setState({ sessions: S.sessions } as never)
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  _resetCanvasDecisionNoticesForTest()
  delete (window as any).electronAPI
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

/** The approved mockup's NOTES table, as written there. */
const NOTES = {
  paste: { tone: 'info', text: 'Image paste not available here', ms: 5000 },
  review: { tone: 'needs', text: 'Review 1 not delivered', hint: 'agent busy', act: 'Send again', more: true },
  sent: { tone: 'ok', text: 'Review 1 sent', ms: 3200 },
  all: { tone: 'ok', text: 'Sent to 8 sessions', ms: 3200 },
  off: { tone: 'error', ico: 'off', text: 'Disconnected', act: 'Reconnect' },
} as const

describe('the words of the approved mockup\'s NOTES table', () => {
  it('a picture\'s answer main gives is drawn in the mockup\'s words, with its times', () => {
    applyPasteResult('s1', notPasted('not-available'), { focused: false, textChord: false })
    expect(st().notices.s1).toMatchObject({ text: NOTES.paste.text, title: PICTURE_ROWS['not-available'].note, ms: NOTES.paste.ms })
    expect(TOAST_MS).toEqual({ paste: NOTES.paste.ms, mayBeSent: 7000, sent: NOTES.sent.ms })
  })

  it('any other note is shown as it was given', () => {
    expect(wordsOfNote('Nothing to paste')).toEqual({ text: 'Nothing to paste' })
  })

  // Review MAJOR (fix round 1): a sentence is drawn as its words, a state and
  // at most three, and the sentence is the toast's title (every sentence:
  // tab-toast-words.test.ts). Red with the toast drawing the sentence.
  it('a sentence from main is drawn as its words, and the sentence is its title', () => {
    render()
    act(() => { applyPasteResult('s1', notPasted('busy'), { focused: false, textChord: false }) })
    expect(text()).toBe('Not pasted: session busy')
    expect(hint()).toBe('press Alt+V')
    expect(toastEl().getAttribute('title')).toBe(PICTURE_ROWS.busy.note)
  })

  // Review MINOR (fix round 1): each row comes from the app's own giver, not
  // from this table: main's two sentences; a canvas decision main's record
  // has not delivered (the review row), and its Send again taken (the sent
  // row); a send to eight sessions as the bar words it (broadcastNote, the
  // bar's ok time). Disconnected's giver is TerminalView's, drawn through
  // this toast in terminalview-held-terminal-lost.test.tsx; here it is given
  // as that giver gives it, with no More (the mockup's row has none).
  it.each(Object.entries(NOTES))('the toast draws "%s" as the mockup does', async (key, n) => {
    if (key === 'review' || key === 'sent') canvasApi([BUSY])
    render()
    await settle()
    if (key === 'sent') await act(async () => { q('tab-toast-action')!.click(); for (let i = 0; i < 6; i++) await Promise.resolve() })
    act(() => {
      if (key === 'paste') applyPasteResult('s1', notPasted('not-available'), { focused: false, textChord: false })
      else if (key === 'all') {
        const note = broadcastNote(tallyBroadcast(Array.from({ length: 8 }, () => ({ outcome: 'sent' as const })), Array.from({ length: 8 }, (_, i) => `s${i}`)))!
        st().notify('s1', { text: note.text, tone: note.tone, ms: TOAST_MS.sent, origin: 'broadcast' })
      } else if (key === 'off') st().notify('s1', { text: TOAST_WORDS.disconnected, tone: 'error', icon: 'off', ms: null, origin: 'lost', action: { label: TOAST_WORDS.reconnect, run: () => {} } })
    })
    if (key === 'sent') {
      expect(st().notices.s1).toMatchObject({ ms: NOTES.sent.ms })
      tick(TOAST_HALF_MS)
    }
    expect(isOpen()).toBe(true)
    expect(text()).toBe(n.text)
    expect(hint()).toBe('hint' in n ? n.hint : null)
    expect(toastEl().getAttribute('data-tone')).toBe(n.tone)
    expect(q('tab-toast-icon')!.getAttribute('data-icon')).toBe('ico' in n ? n.ico : n.tone)
    expect(q('tab-toast-action')?.textContent ?? null).toBe('act' in n ? n.act : null)
    expect(!!q('tab-toast-more')).toBe('more' in n)
    // The needs-you light from the right edge, for tone needs only.
    expect(!!q('tab-toast-light')).toBe(n.tone === 'needs')
  })

  it('the words file holds no sentence: no full stop, nothing over 60 characters', () => {
    for (const w of Object.values(TOAST_WORDS)) {
      expect(w.length).toBeLessThanOrEqual(60)
      expect(w.trim().endsWith('.')).toBe(false)
    }
  })
})

describe('one notice at a time in a tab', () => {
  it('a tab draws only its own notice', () => {
    act(() => { st().show('s2', 'other tab') })
    render('s1')
    expect(text()).toBeNull()
    expect(isOpen()).toBe(false)
    act(() => { st().show('s1', 'this tab') })
    expect(text()).toBe('this tab')
  })

  it('it rises out of the line: drawn closed, then opened', () => {
    render()
    expect(isOpen()).toBe(false)
    act(() => { st().show('s1', 'first') })
    expect(isOpen()).toBe(true)
    expect(q('tab-toast-anchor')!.hasAttribute('data-instant')).toBe(false)
  })

  it('a newer notice swaps in: the words fade, the lip keeps its place, then the new words', () => {
    render()
    act(() => { st().show('s1', 'first') })
    act(() => { st().show('s1', 'second') })
    expect(isOpen()).toBe(true)
    expect(toastEl().hasAttribute('data-swap')).toBe(true)
    expect(toastEl().style.width).not.toBe('')
    expect(text()).toBe('first')
    tick(TOAST_HALF_MS)
    expect(text()).toBe('second')
    expect(toastEl().hasAttribute('data-swap')).toBe(false)
    expect(isOpen()).toBe(true)
  })

  it('a click on a notice with a time sends it back into the line', () => {
    render()
    act(() => { st().show('s1', 'first') })
    act(() => { toastEl().click() })
    expect(isOpen()).toBe(false)
    tick(TOAST_MOTION_MS)
    expect(text()).toBeNull()
  })
})

describe('the times', () => {
  it.each([
    ['a paste notice', () => st().show('s1', PICTURE_ROWS['not-available'].note), 5000],
    ['"May already be sent"', () => st().notify('s1', { text: TOAST_WORDS.mayBeSent, tone: 'error', ms: TOAST_MS.mayBeSent }), 7000],
    ['a send', () => st().notify('s1', { text: 'Sent to 8 sessions', tone: 'ok', ms: TOAST_MS.sent }), 3200],
  ])('%s stays its time, then goes back into the line', (_name, raise, ms) => {
    render()
    act(() => { raise() })
    tick(ms - 1)
    expect(isOpen()).toBe(true)
    tick(1)
    expect(isOpen()).toBe(false)
  })

  it('the pointer on it stops its time; it goes 2.2 s after the pointer leaves', () => {
    render()
    act(() => { st().show('s1', 'note') })
    act(() => { st().hold('s1') })
    tick(60_000)
    expect(isOpen()).toBe(true)
    act(() => { st().release('s1') })
    tick(2200)
    expect(isOpen()).toBe(false)
  })

  // Review MINOR (fix round 1): a keyboard tab change unmounts the toast with
  // the pointer still on it, and no pointerleave comes. The notice's time
  // must go on, or it stays in that tab for good.
  it.each([
    ['the pointer on it', () => { act(() => { toastEl().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) }) }],
    ['its menu open', () => { act(() => { q<HTMLButtonElement>('tab-toast-more')!.click() }) }],
  ])('a tab change with %s: its time goes on, and it goes 2.2 s later', (_name, holdIt) => {
    render()
    act(() => { st().notify('s1', { text: 'Image paste not available here', tone: 'info', ms: TOAST_MS.paste, copy: 'line' }) })
    holdIt()
    tick(60_000)
    expect(st().notices.s1).toBeDefined()
    act(() => { root.render(React.createElement('div')) })
    tick(2199)
    expect(st().notices.s1).toBeDefined()
    tick(1)
    expect(st().notices.s1).toBeUndefined()
  })

  it.each([
    ['needs', { text: 'Review 1 not delivered', hint: ['1 busy'], tone: 'needs' as const, ms: null }],
    ['Disconnected', { text: 'Disconnected', tone: 'error' as const, icon: 'off' as const, ms: null, action: { label: 'Reconnect', run: () => {} } }],
  ])('%s stays until it is answered or resolved', (_name, notice) => {
    render()
    act(() => { st().notify('s1', notice) })
    tick(10 * 60_000)
    expect(isOpen()).toBe(true)
    expect(text()).toBe(notice.text)
    // A timed notice shown over it gives way to it again.
    act(() => { st().show('s1', 'no image') })
    tick(TOAST_HALF_MS)
    expect(text()).toBe('no image')
    tick(5000)
    tick(TOAST_HALF_MS)
    expect(text()).toBe(notice.text)
    expect(isOpen()).toBe(true)
  })

  it('Disconnected is resolved by a Restart of the tab (its run changes)', () => {
    render()
    const run = tabRunStamp(S.sessions[0] as never)
    act(() => { st().notify('s1', { text: 'Disconnected', tone: 'error', icon: 'off', ms: null, run }) })
    expect(isOpen()).toBe(true)
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 2 }] } as never) })
    expect(isOpen()).toBe(false)
    expect(st().notices.s1).toBeUndefined()
    expect(st().held.s1).toBeUndefined()
  })

  // 2.1.3-beta.40 (owner report 19 Dec, issue 811): the refusal of a far tab's Restart
  // (lib/restartRun.ts "Not restarted") is said on the tab's run, so the tab starting
  // again resolves it as it does a Disconnected; it had no run and never left.
  it('the Not restarted notice a far tab\'s refused Restart raised (issue 811) goes once the tab starts again', async () => {
    const { runRestart } = await import('../../../src/renderer/lib/restartRun')
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 1 }] } as never) })
    render()
    const stub = {
      session: () => ({ id: 's1', provider: 'claude' }),
      runStamp: () => tabRunStamp((useSessionStore.getState().sessions as never as Array<Record<string, unknown>>)[0] as never),
      restartOnMachine: async () => ({ ok: false as const, message: 'Claude Code was not restarted on its machine: nothing answered' }),
      notify: (id: string, n: never) => st().notify(id, n),
      setTold: () => {},
    }
    await act(async () => { await runRestart({ sessionId: 's1', kind: 'remote', update: null, machine: 'Pi', endsFirst: false }, stub as never) })
    expect(st().notices.s1).toMatchObject({ text: 'Not restarted', ms: null, run: '1/1/0' })
    expect(isOpen()).toBe(true)
    // The tab starts again (its session's view restarts: its generation moves on).
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 2 }] } as never) })
    expect(isOpen()).toBe(false)
    expect(st().notices.s1).toBeUndefined()
    expect(st().held.s1).toBeUndefined()
  })

  // 2.1.3-beta.40 (issue 805, review NIT 5): a notice raised on the session's
  // run alone ("created at/session generation") is the tab's Disconnected, which a
  // partner terminal's restart does not end: the tab is still Disconnected.
  // A notice raised on the whole run (every other) still goes with a partner's.
  it('a notice raised on the session\'s run alone outlasts a partner\'s restart and goes with a restart of the session', () => {
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 1 }] } as never) })
    render()
    act(() => { st().notify('s1', { text: 'Disconnected', tone: 'error', icon: 'off', ms: null, run: '1/1' }) })
    expect(isOpen()).toBe(true)
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 1, partnerGeneration: 1 }] } as never) })
    expect(isOpen()).toBe(true)
    expect(st().notices.s1).toBeDefined()
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 1, partnerGeneration: 1, herePartnerGeneration: 2 }] } as never) })
    expect(isOpen()).toBe(true)
    expect(st().notices.s1).toBeDefined()
    // A restart of the session itself ends it; its generation 10 only starts with the run's 1 ("1/10/0" against "1/1"), and is not the run.
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, sessionGeneration: 10 }] } as never) })
    expect(isOpen()).toBe(false)
    expect(st().notices.s1).toBeUndefined()
  })

  it('a notice raised on the whole run goes with a partner\'s restart, as it did', () => {
    render()
    const run = tabRunStamp(S.sessions[0] as never)
    act(() => { st().notify('s1', { text: 'Update failed', tone: 'error', ms: null, run }) })
    expect(isOpen()).toBe(true)
    act(() => { useSessionStore.setState({ sessions: [{ id: 's1', createdAt: 1, partnerGeneration: 1 }] } as never) })
    expect(isOpen()).toBe(false)
    expect(st().notices.s1).toBeUndefined()
  })

  // Second recheck MINOR 2: App keeps the sessions column, and the tab's
  // toast in it, mounted with display: none while a page is shown
  // (TabOnScreen). Mutant: seen() whatever TabOnScreen says, so a start note
  // given while the Machines page is up is gone before the user is back.
  it('a start note drawn while a page hides the sessions column waits there; its time starts once the column is on screen', () => {
    const inColumn = (shown: boolean) => act(() => {
      root.render(React.createElement(TabOnScreen, { shown }, React.createElement(TabToast, { key: 's1', sessionId: 's1' })))
    })
    inColumn(false)
    act(() => { st().notify('s1', { text: 'Helper lost session', tone: 'info', ms: 7000, queue: true, untilSeen: true }) })
    expect(isOpen()).toBe(true)
    tick(60_000)
    expect(st().notices.s1?.text).toBe('Helper lost session')
    inColumn(true)
    tick(6999)
    expect(st().notices.s1?.text).toBe('Helper lost session')
    tick(1)
    expect(st().notices.s1).toBeUndefined()
  })
})

describe('announced, and on the keyboard', () => {
  it('role="status", announced politely, present before any notice so the first is heard', () => {
    render()
    expect(toastEl().getAttribute('role')).toBe('status')
    expect(toastEl().getAttribute('aria-live')).toBe('polite')
    act(() => { st().show('s1', 'heard') })
    expect(toastEl().textContent).toContain('heard')
    // It never takes the focus.
    expect(document.activeElement === toastEl() || toastEl().contains(document.activeElement)).toBe(false)
  })

  it('the action is a button the keyboard reaches, and it runs', () => {
    const run = vi.fn()
    render()
    act(() => { st().notify('s1', { text: 'Disconnected', tone: 'error', icon: 'off', ms: null, action: { label: 'Reconnect', run } }) })
    const action = q<HTMLButtonElement>('tab-toast-action')!
    expect(action.tagName).toBe('BUTTON')
    expect(action.tabIndex).toBe(0)
    action.focus()
    expect(document.activeElement).toBe(action)
    act(() => { action.click() })
    expect(run).toHaveBeenCalledTimes(1)
    expect(action.hasAttribute('data-press')).toBe(true)
  })

  it('More: Copy line, then Dismiss, offered only once the line is copied; Escape closes it and gives the focus back', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render()
    act(() => { st().notify('s1', { text: 'Announcement 1 not delivered', hint: ['1 busy'], tone: 'needs', ms: null, copy: 'Stand-up at ten', dismissAfterCopy: true }) })
    const more = q<HTMLButtonElement>('tab-toast-more')!
    expect(more.getAttribute('aria-label')).toBe('More')
    act(() => { more.click() })
    expect(q('tab-toast-menu')!.getAttribute('role')).toBe('menu')
    expect(document.activeElement).toBe(q('tab-toast-copy'))
    act(() => { q('tab-toast-dismiss')!.click() })
    expect(st().notices.s1).toBeDefined()
    expect(q('tab-toast-dismiss')!.getAttribute('aria-disabled')).toBe('true')
    await act(async () => { q('tab-toast-copy')!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(writeText).toHaveBeenCalledWith('Stand-up at ten')
    expect(q('tab-toast-copy')!.textContent).toBe('Copied')
    expect(q('tab-toast-dismiss')!.hasAttribute('aria-disabled')).toBe(false)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(q('tab-toast-menu')).toBeNull()
    expect(document.activeElement).toBe(more)
    act(() => { more.click() })
    // Copied again for this opening: the gate is per notice's menu.
    await act(async () => { q('tab-toast-copy')!.click(); await Promise.resolve(); await Promise.resolve() })
    const focusAsked = vi.fn()
    const onFocus = (e: Event) => focusAsked((e as CustomEvent<{ sessionId?: string }>).detail?.sessionId)
    window.addEventListener('ccc:focus-terminal', onFocus)
    act(() => { q('tab-toast-dismiss')!.click() })
    window.removeEventListener('ccc:focus-terminal', onFocus)
    expect(st().notices.s1).toBeUndefined()
    expect(st().held.s1).toBeUndefined()
    // Review NIT (fix round 1): the menu that held the focus is gone, so the
    // keyboard goes back to the tab's terminal, never to the page.
    expect(focusAsked).toHaveBeenCalledWith('s1')
  })

  // 2.1.3-beta.44: a giver that keeps the matter elsewhere too is told of the user's own Dismiss.
  it('the user\'s own Dismiss tells the notice\'s giver; resolve() does not', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(() => Promise.resolve()) }, configurable: true })
    const onDismiss = vi.fn()
    render()
    act(() => { st().notify('s1', { text: 'Not sent: session busy', tone: 'needs', ms: null, origin: 'ask', copy: 'a question', onDismiss }) })
    act(() => { q<HTMLButtonElement>('tab-toast-more')!.click() })
    act(() => { q('tab-toast-dismiss')!.click() })
    expect(st().notices.s1).toBeUndefined()
    expect(onDismiss).toHaveBeenCalledTimes(1)
    act(() => { st().notify('s1', { text: 'Not sent: session busy', tone: 'needs', ms: null, origin: 'ask', onDismiss }) })
    act(() => { st().resolve('s1', 'ask') })
    expect(st().notices.s1).toBeUndefined()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  // Lane L19 recheck NIT 4: with the tab's partner shell on show, the main
  // terminal's pane is hidden and does not listen, so the keyboard goes to
  // the partner (the command bar's keyboardTo rule), read from the pane that
  // marks itself shown.
  it('Dismiss with the partner shell on show gives the keyboard to the partner', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const main = document.createElement('div')
    main.setAttribute('data-terminal-session', 's1')
    const partner = document.createElement('div')
    partner.setAttribute('data-terminal-session', 's1-partner')
    partner.setAttribute('data-terminal-active', '')
    // Another tab's partner on show elsewhere is not this tab's.
    const other = document.createElement('div')
    other.setAttribute('data-terminal-session', 's2-partner')
    document.body.append(main, partner, other)
    try {
      render()
      act(() => { st().notify('s1', { text: 'Not delivered to 1 session', tone: 'needs', ms: null, copy: 'Stand-up at ten', dismissAfterCopy: true }) })
      act(() => { q<HTMLButtonElement>('tab-toast-more')!.click() })
      await act(async () => { q('tab-toast-copy')!.click(); await Promise.resolve(); await Promise.resolve() })
      const focusAsked = vi.fn()
      const onFocus = (e: Event) => focusAsked((e as CustomEvent<{ sessionId?: string }>).detail?.sessionId)
      window.addEventListener('ccc:focus-terminal', onFocus)
      act(() => { q('tab-toast-dismiss')!.click() })
      window.removeEventListener('ccc:focus-terminal', onFocus)
      expect(focusAsked.mock.calls).toEqual([['s1-partner']])
      // Back on the main pane: the tab's own terminal again.
      partner.removeAttribute('data-terminal-active')
      main.setAttribute('data-terminal-active', '')
      expect(shownTerminalOf('s1')).toBe('s1')
      other.setAttribute('data-terminal-active', '')
      expect(shownTerminalOf('s1')).toBe('s1')
    } finally {
      main.remove()
      partner.remove()
      other.remove()
    }
  })

  // Command buttons v1 (ADR-040): a tab on another machine has a second
  // partner, on this computer; with it on show, the keyboard goes there.
  it('this computer\'s partner of a far tab on show is the shown terminal; its run counts in the tab\'s', () => {
    const here = document.createElement('div')
    here.setAttribute('data-terminal-session', 's1-partner-here')
    here.setAttribute('data-terminal-active', '')
    const machine = document.createElement('div')
    machine.setAttribute('data-terminal-session', 's1-partner')
    document.body.append(here, machine)
    try {
      expect(shownTerminalOf('s1')).toBe('s1-partner-here')
      here.removeAttribute('data-terminal-active')
      machine.setAttribute('data-terminal-active', '')
      expect(shownTerminalOf('s1')).toBe('s1-partner')
    } finally {
      here.remove()
      machine.remove()
    }
    // A stamp of a tab with no second partner's count reads as it always did;
    // a Restart of that partner alone changes it.
    expect(tabRunStamp({ createdAt: 5, sessionGeneration: 1, partnerGeneration: 2 } as never)).toBe('5/1/2')
    expect(tabRunStamp({ createdAt: 5, sessionGeneration: 1, partnerGeneration: 2, herePartnerGeneration: 1 } as never)).toBe('5/1/2/1')
  })
})

// Review MAJOR (fix round 1): the approved mockup's "Review 1 not delivered"
// row is the canvas decision notice. A decision main's record
// has not delivered is the tab's toast: its reason in a few words, Send
// again, and More with Copy line and Dismiss after it; the full sentence is
// its title. One on its way needs nothing of the user and is not raised.
describe('a canvas decision that did not reach the agent is the toast of its tab', () => {
  it('drawn as the review row of the mockup, from the record of main', async () => {
    const api = canvasApi([BUSY])
    render()
    await settle()
    expect(api.decisionNotices).toHaveBeenCalledWith({ sessionId: 's1' })
    expect(isOpen()).toBe(true)
    expect(text()).toBe(NOTES.review.text)
    expect(hint()).toBe(NOTES.review.hint)
    expect(toastEl().getAttribute('data-tone')).toBe('needs')
    expect(q('tab-toast-action')!.textContent).toBe('Send again')
    expect(q('tab-toast-more')).not.toBeNull()
    expect(q('tab-toast-light')).not.toBeNull()
    expect(toastEl().getAttribute('title')).toBe(decisionNoticeText(BUSY))
  })

  it.each([
    ['an approval, its session ended', { key: 'abc123:v3:approved', line: 'Approved v3 · canvas abc123', ended: true }, 'Approval v3 not delivered', 'session ended', true],
    ['a reply that carries it open, with a failure reason', { ...BUSY, offered: true }, 'Review 1 not delivered', 'agent busy', false],
    ['a line too tall', { ...BUSY, reason: 'too-tall' }, 'Review 1 not delivered', 'too tall', true],
  ])('%s', async (_name, n, words, why, again) => {
    canvasApi([n])
    render()
    await settle()
    expect(text()).toBe(words)
    expect(hint()).toBe(why)
    expect(!!q('tab-toast-action')).toBe(again)
  })

  it.each([
    ['on its way at the idle prompt', { ...BUSY, reason: 'gateway-off' }],
    ['with the session helper', { key: 'abc123:R1', line: LINE, ended: false, withHolder: true }],
    ['offered, a reply open', { key: 'abc123:R1', line: LINE, ended: false, offered: true }],
  ])('one %s is not raised', async (_name, n) => {
    canvasApi([n])
    render()
    await settle()
    expect(isOpen()).toBe(false)
    expect(text()).toBeNull()
  })

  it('Send again: main hands it again; taken, "Review 1 sent"; not taken, "Not sent again"', async () => {
    const api = canvasApi([BUSY])
    render()
    await settle()
    await act(async () => { q('tab-toast-action')!.click(); for (let i = 0; i < 6; i++) await Promise.resolve() })
    expect(api.decisionSendAgain).toHaveBeenCalledWith({ sessionId: 's1', key: BUSY.key })
    expect(st().notices.s1).toMatchObject({ text: 'Review 1 sent', tone: 'ok', ms: 3200 })
    // The sent note's time is up: the decision, still not delivered, is back.
    tick(3200)
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 not delivered')
    api.decisionSendAgain.mockResolvedValueOnce({ sent: false })
    await act(async () => { q('tab-toast-action')!.click(); for (let i = 0; i < 6; i++) await Promise.resolve() })
    expect(st().notices.s1).toMatchObject({ text: 'Not sent again', hint: ['copy it'], tone: 'error' })
  })

  it('More: Copy line copies the line of the decision; Dismiss after it asks main; refused, "Not dismissed"', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const api = canvasApi([BUSY], { decisionDismiss: vi.fn(async () => ({ dismissed: false })) })
    render()
    await settle()
    act(() => { q('tab-toast-more')!.click() })
    expect(q('tab-toast-dismiss')!.getAttribute('aria-disabled')).toBe('true')
    await act(async () => { q('tab-toast-copy')!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(writeText).toHaveBeenCalledWith(LINE)
    await act(async () => { q('tab-toast-dismiss')!.click(); for (let i = 0; i < 6; i++) await Promise.resolve() })
    expect(api.decisionDismiss).toHaveBeenCalledWith({ sessionId: 's1', key: BUSY.key })
    expect(st().notices.s1).toMatchObject({ text: 'Not dismissed', hint: ['on its way'], tone: 'error' })
  })

  it('Dismiss taken: the record no longer lists it, and the toast goes back into the line', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const list: unknown[] = [BUSY]
    const api = canvasApi(list, { decisionDismiss: vi.fn(async () => { list.length = 0; return { dismissed: true } }) })
    render()
    await settle()
    act(() => { q('tab-toast-more')!.click() })
    await act(async () => { q('tab-toast-copy')!.click(); await Promise.resolve(); await Promise.resolve() })
    await act(async () => { q('tab-toast-dismiss')!.click(); for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect(api.decisionDismiss).toHaveBeenCalledTimes(1)
    expect(st().notices.s1).toBeUndefined()
    tick(TOAST_MOTION_MS)
    expect(isOpen()).toBe(false)
  })

  it('a notice of the tab itself is drawn over it, and the decision comes back when that one goes; a read again of the same decision swaps nothing', async () => {
    canvasApi([BUSY])
    render()
    await settle()
    act(() => { st().show('s1', 'Nothing to paste') })
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Nothing to paste')
    tick(5000)
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 not delivered')
    await act(async () => { await useCanvasDecisionNoticeStore.getState().refresh('s1') })
    expect(toastEl().hasAttribute('data-swap')).toBe(false)
    expect(text()).toBe('Review 1 not delivered')
  })
})

// 2.1.3-beta.44: a start's note with a time gives way to a canvas decision
// that is there, as it does to a notice of the tab's that needs an answer
// (pasteHintStore waitsBehind), and comes on show after it with its time whole.
describe('a start\'s note and a canvas decision not delivered', () => {
  const NOTE = {
    text: 'Not held by the session helper: the session helper could not be set up. This tab runs the usual way and ends when the app closes.',
    raw: true, tone: 'info' as const, ms: 7000, origin: 'start:s1', queue: true, behind: true, untilSeen: true,
  }
  const note = () => act(() => { st().notify('s1', NOTE) })
  /** Main's record changes and is read again, and the toast's swap ends. */
  const record = async (list: unknown[], now: unknown[]) => {
    list.splice(0, list.length, ...now)
    await act(async () => { await useCanvasDecisionNoticeStore.getState().refresh('s1') })
    tick(TOAST_HALF_MS)
  }
  /** The note is on show with its 7 s still to run. */
  const shownWithItsTimeWhole = () => {
    expect(text()).toBe('Not held')
    tick(6000)
    expect(st().notices.s1).toBeDefined()
    tick(1000)
    expect(st().notices.s1).toBeUndefined()
  }

  it('the decision first, then the note: the decision stays, and the note comes after it', async () => {
    const list: unknown[] = [BUSY]
    canvasApi(list)
    render()
    await settle()
    note()
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 not delivered')
    tick(60_000)
    expect(text()).toBe('Review 1 not delivered')
    await record(list, [])
    shownWithItsTimeWhole()
  })

  it('the note first, being read, then the decision: the note comes back after it', async () => {
    const list: unknown[] = []
    canvasApi(list)
    render()
    await settle()
    note()
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Not held')
    tick(3000)
    await record(list, [BUSY])
    expect(text()).toBe('Review 1 not delivered')
    tick(60_000)
    expect(text()).toBe('Review 1 not delivered')
    await record(list, [])
    shownWithItsTimeWhole()
  })

  it('Send again on the decision over it: "Review 1 sent", then the note', async () => {
    const list: unknown[] = [BUSY]
    canvasApi(list, { decisionSendAgain: vi.fn(async () => { list.length = 0; return { sent: true } }) })
    render()
    await settle()
    note()
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 not delivered')
    await act(async () => { q('tab-toast-action')!.click(); for (let i = 0; i < 8; i++) await Promise.resolve() })
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 sent')
    tick(3200)
    tick(TOAST_HALF_MS)
    shownWithItsTimeWhole()
  })

  it('the pointer on the decision and away again starts no time for the note under it', async () => {
    const list: unknown[] = [BUSY]
    canvasApi(list)
    render()
    await settle()
    note()
    tick(TOAST_HALF_MS)
    expect(text()).toBe('Review 1 not delivered')
    act(() => { toastEl().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) })
    act(() => { toastEl().dispatchEvent(new MouseEvent('pointerout', { bubbles: true })) })
    tick(60_000)
    await record(list, [])
    shownWithItsTimeWhole()
  })

  it('the decision gone and the note drawn, the pointer over it and away: the note leaves', async () => {
    const list: unknown[] = []
    canvasApi(list)
    render()
    await settle()
    note()
    tick(TOAST_HALF_MS)
    await record(list, [BUSY])
    expect(text()).toBe('Review 1 not delivered')
    await record(list, [])
    expect(text()).toBe('Not held')
    act(() => { toastEl().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) })
    act(() => { toastEl().dispatchEvent(new MouseEvent('pointerout', { bubbles: true })) })
    tick(2200)
    expect(st().notices.s1).toBeUndefined()
  })
})

describe('motion', () => {
  it('motion off: a swap is in place (no fade), and it goes at once', () => {
    reduced = true
    render()
    act(() => { st().show('s1', 'first') })
    act(() => { st().show('s1', 'second') })
    expect(toastEl().hasAttribute('data-swap')).toBe(false)
    expect(text()).toBe('second')
    act(() => { st().clear('s1') })
    tick(0)
    expect(text()).toBeNull()
  })

  it('motion off in the stylesheet: no rise, no fade, no ease; the needs-you light pulses only as the app\'s own, three times', () => {
    const css = read('src', 'renderer', 'styles.css').replace(/\r\n/g, '\n')
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .tab-toast'))
    expect(block).toMatch(/^@media \(prefers-reduced-motion: reduce\) \{\n  \.tab-toast, \.tab-toast\[data-open\], \.tab-toast-in, \.tab-toast-act, \.tab-toast-more \{ transition: none; \}\n  \.tab-toast \{ transform: none; \}\n\}/)
    // Forced colours: plain edges, and the light gives way to them.
    expect(css).toContain('@media (prefers-contrast: more), (forced-colors: active) {\n  .tab-toast { border-color: var(--border-strong); }\n  .tab-toast-lit { background: none; }\n}')
    // Its one animation of its own is the needs-you icon's beat (review NIT,
    // fix round 1): three beats, none with motion off, and an asking signal
    // (the motion census holds its count and the window rules); the light
    // is .attention-pulse-bg's.
    const toastRules = css.slice(css.indexOf('.tab-toast-anchor {'), css.indexOf('/* More contrast, and forced colours: the lip'))
    expect(toastRules.match(/animation:[^;]*;/g)).toEqual(['animation: tab-toast-beat 2s ease-in-out 3;', 'animation: none;'])
    expect(toastRules).not.toMatch(/infinite/)
    expect(css).toContain('@media (prefers-reduced-motion: reduce) {\n  .tab-toast-beat { animation: none; }\n}')
    render()
    act(() => { st().notify('s1', { text: 'Review 1 not delivered', tone: 'needs', ms: null }) })
    expect(q('tab-toast-light')!.className).toContain('attention-pulse-bg')
    expect(q('tab-toast-icon')!.getAttribute('class')).toBe('tab-toast-ico tab-toast-beat')
    act(() => { st().notify('s1', { text: 'Nothing to paste', tone: 'info', ms: 5000 }) })
    tick(TOAST_HALF_MS)
    expect(q('tab-toast-icon')!.getAttribute('class')).toBe('tab-toast-ico')
  })

  it('a tab change puts the other tab\'s notice in place, with no rise', () => {
    act(() => { st().notify('s2', { text: 'Review 1 not delivered', tone: 'needs', ms: null }) })
    render('s1')
    expect(isOpen()).toBe(false)
    render('s2')
    expect(isOpen()).toBe(true)
    expect(text()).toBe('Review 1 not delivered')
    expect(q('tab-toast-anchor')!.hasAttribute('data-instant')).toBe(true)
    tick(40)
    expect(q('tab-toast-anchor')!.hasAttribute('data-instant')).toBe(false)
  })
})

describe('it takes no room (the owner: never a notice that moves the status line up)', () => {
  it('the anchor is a line of no height; the clip it rises through is out of the flow and cut at the line\'s top edge', () => {
    const css = read('src', 'renderer', 'styles.css').replace(/\r\n/g, '\n')
    const rule = (sel: string) => {
      const at = css.indexOf(`\n${sel} {`)
      expect(at, sel).toBeGreaterThan(-1)
      return css.slice(at, css.indexOf('}', at))
    }
    expect(rule('.tab-toast-anchor')).toMatch(/position: relative;[^}]*flex: none; height: 0;/)
    expect(rule('.tab-toast-clip')).toMatch(/position: absolute; left: 0; right: 0; bottom: -1px; height: 64px;[^}]*overflow: hidden; pointer-events: none;/)
    expect(rule('.tab-toast')).toMatch(/height: 29px;/)
    expect(rule('.tab-toast')).not.toMatch(/margin/)
    render()
    act(() => { st().show('s1', 'note') })
    const anchor = q('tab-toast-anchor')!
    expect(anchor.className).toBe('tab-toast-anchor')
    expect(anchor.children).toHaveLength(1)
    expect(anchor.firstElementChild!.className).toBe('tab-toast-clip')
    expect(anchor.firstElementChild!.firstElementChild).toBe(toastEl())
  })

  it('the status line component draws the anchor just above the band, keyed by the tab', () => {
    const src = read('src', 'renderer', 'components', 'SessionStatusStrip.tsx')
    expect(src).toContain('<TabToast key={sessionId} sessionId={sessionId} />\n      <SessionStatusStripBand sessionId={sessionId} />'.replace(/\n/g, src.includes('\r\n') ? '\r\n' : '\n'))
  })

  it('the command bar draws no notice of its own: no in-flow bar between the status line and the command row', () => {
    const src = read('src', 'renderer', 'components', 'CommandBar.tsx')
    expect(src).not.toMatch(/import PasteHint|<PasteHint\b/)
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'components', 'PasteHint.tsx'))).toBe(false)
  })
})

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D5): a
 * restart's toasts. Updating carries the up mark; a toast of a tab on
 * another machine names it in a chip after its words; Update failed's More
 * menu holds its own item ("Restart without update") above Copy line, a
 * rule, then Dismiss.
 */
describe('a restart\'s toasts (2.1.3-beta.34)', () => {
  it('Updating: the up mark, its words, the machine chip, and it stays', () => {
    render()
    act(() => { st().notify('s1', { text: 'Updating Tool', tone: 'info', icon: 'up', ms: null, where: 'Pi' }) })
    expect(q('tab-toast-icon')!.getAttribute('data-icon')).toBe('up')
    expect(text()).toBe('Updating Tool')
    expect(q('tab-toast-where')!.textContent).toBe('Pi')
    tick(60_000)
    expect(text()).toBe('Updating Tool')
  })

  it('no machine: no chip', () => {
    render()
    act(() => { st().notify('s1', { text: 'Updated', hint: ['Tool 1.4.0'], tone: 'ok', ms: 3200 }) })
    expect(q('tab-toast-where')).toBeNull()
    expect(hint()).toBe('Tool 1.4.0')
  })

  it('Update failed: Retry, and More holds Restart without update, then Copy line, a rule and Dismiss', () => {
    const retry = vi.fn()
    const without = vi.fn()
    render()
    act(() => { st().notify('s1', { text: 'Update failed', hint: ['Permission denied'], tone: 'error', ms: null, where: 'Pi', action: { label: 'Retry', run: retry }, menu: [{ label: 'Restart without update', run: without }], copy: 'npm error code EACCES' }) })
    expect(q('tab-toast-action')!.textContent).toBe('Retry')
    act(() => { q<HTMLButtonElement>('tab-toast-more')!.click() })
    const items = Array.from(q('tab-toast-menu')!.children).map((c) => (c.getAttribute('role') === 'separator' ? '---' : c.textContent))
    expect(items).toEqual(['Restart without update', 'Copy line', '---', 'Dismiss'])
    // The menu opens on its first item.
    expect(document.activeElement?.textContent).toBe('Restart without update')
    act(() => { q<HTMLButtonElement>('tab-toast-menu-item')!.click() })
    expect(without).toHaveBeenCalledTimes(1)
    expect(q('tab-toast-menu')).toBeNull()
    expect(retry).not.toHaveBeenCalled()
  })
})
