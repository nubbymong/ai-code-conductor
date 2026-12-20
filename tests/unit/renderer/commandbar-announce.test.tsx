// @vitest-environment jsdom
/**
 * 2.1.3-beta.31, changes 1 to 4: Announce, the command
 * row's fixed first button, and its send.
 *
 *  - It is the first child of the Global band, a megaphone and nothing else,
 *    and never a saved command (no command id, so the band's folding, which
 *    measures only `[data-fold-band][data-command-id]`, never folds it); on
 *    every bar but Ask Conductor's, a terminal-only tab's included.
 *  - Its compose box holds ONE draft for the whole app: kept when the box
 *    closes unsent (Cancel, Escape) and across a remount (a tab switch), cut
 *    at 8,000 code points with a note, and cleared by a send.
 *  - Send asks first, in the broadcast chooser titled "Send announcement to"
 *    (each line: the tab, its host badge, then its agent, last); All sends
 *    the text, line breaks and all, once to each open agent session through
 *    main's prompt path, from any tab, and the pressed tab shows one note
 *    with the count; with no open agent session the tab says so, nothing
 *    asks and the draft stays. Cancel in the chooser goes back to the box,
 *    the text kept.
 *  - "Type it only": the box's button reads Type, its hint promises no
 *    send, and the note says "Typed into".
 *  - Plan D24 (fix round 1): a session sent the rest of the text without the
 *    characters its prompt dropped is named in the note; red on 2da16e413.
 *  - Fix round 1: Announce is the Global band's one tab stop, and the band's
 *    arrow keys reach it (Left or Home from a button) and leave it (Right or
 *    End); red on 2da16e413, where it and the first button were two stops.
 *
 * Red on b522f332f: there was no Announce.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sentenceProblems } from '../../helpers/no-sentence'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let SESSIONS: Array<Record<string, unknown>> = []
let COMMANDS: Array<Record<string, unknown>> = []

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: SESSIONS, activeSessionId: 's-1', updateSession: () => {} })
  return { useSessionStore: Object.assign((sel: any) => sel(state()), { getState: state }) }
})
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    commands: COMMANDS, sections: [],
    addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(),
    updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
  }),
}))
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigDebounced: vi.fn(), saveConfigNow: vi.fn() }))
const webviewState = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), bySessionId: {} }
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: Object.assign((sel: any) => sel(webviewState), { getState: () => webviewState }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/LogsButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({ default: () => null }))

const ptyWrite = vi.fn()
let ANSWERS: Record<string, unknown> = {}
const submitPrompt = vi.fn(async ({ sessionId }: { sessionId: string; text: string }) => ANSWERS[sessionId] ?? { outcome: 'sent' })
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, pty: { write: ptyWrite, submitPrompt } }

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { ANNOUNCE_MAX_CODE_POINTS } = await import('../../../src/renderer/lib/commandBroadcast')
const { ANNOUNCE_WORDS } = await import('../../../src/renderer/components/command-bar/AnnounceBox')

/** Two agent tabs (one over SSH), a terminal-only tab, Ask Conductor and an ended tab. */
const OPEN = [
  { id: 's-1', label: 'here', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: 'sonnet' },
  { id: 's-2', label: 'remote', workingDirectory: '/', color: '#89b4fa', sessionType: 'ssh', model: 'sonnet', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' } },
  { id: 'sh', label: 'shell', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', shellOnly: true },
  { id: 'ask', label: 'Ask', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', kind: 'ask' },
  { id: 'gone', label: 'ended', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', ptyExited: true },
]
const TWO_LINES = 'Stand-up in five minutes.\nBring the release notes.'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  SESSIONS = OPEN
  COMMANDS = []
  ANSWERS = {}
  ptyWrite.mockClear()
  submitPrompt.mockClear()
  ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite, submitPrompt }
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  useCommandBarStore.setState({ announceDraft: '' })
  useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, commandPromptButtons: 'send' } }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const settle = () => new Promise((r) => setTimeout(r, 0))
const render = (sessionId = 's-1') => {
  act(() => { root.render(React.createElement(CommandBar, { key: sessionId, sessionId, parentSessionId: sessionId, partnerSessionId: `${sessionId}-partner`, configId: 'cfg' } as never)) })
}
const byTest = <T extends HTMLElement = HTMLElement>(id: string) => document.body.querySelector<T>(`[data-testid="${id}"]`)
const click = async (id: string) => { await act(async () => { byTest(id)!.click(); await settle() }) }
const type = (text: string) => {
  const field = byTest<HTMLTextAreaElement>('announce-text')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => { setter.call(field, text); field.dispatchEvent(new Event('input', { bubbles: true })) })
}
const key = async (k: string, target: EventTarget, init: KeyboardEventInit = {}) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); await settle() })
}
const sentTo = () => submitPrompt.mock.calls.map((c) => [c[0].sessionId, c[0].text])
const draft = () => useCommandBarStore.getState().announceDraft

describe('Announce on the bar (change 1)', () => {
  it('is the Global band\'s first child: a megaphone alone, in the accent outline, with no command id, so it never folds', () => {
    COMMANDS = [{ id: 'p1', label: 'Resume', prompt: 'resume', scope: 'global', kind: 'prompt', target: 'claude' }]
    render()
    const band = byTest('command-band-global')!
    const first = band.firstElementChild as HTMLElement
    expect(first.dataset.testid).toBe('command-announce')
    expect(first.textContent).toBe('')
    expect(first.querySelector('svg')).not.toBeNull()
    expect(first.getAttribute('aria-label')).toBe('Announce')
    expect(first.style.borderColor).toBe('var(--brand)')
    expect(first.hasAttribute('data-command-id')).toBe(false)
    expect(first.hasAttribute('data-fold-band')).toBe(false)
    expect(band.querySelectorAll('[data-testid="command-announce"]')).toHaveLength(1)
    // The saved button comes after it.
    expect(band.querySelector('[data-testid="command-chip"]')!.textContent).toContain('Resume')
  })

  it('shows on an empty Global band, an SSH tab and a terminal-only tab, and never on Ask Conductor\'s bar', () => {
    for (const id of ['s-1', 's-2', 'sh']) {
      render(id)
      expect(byTest('command-band-global')!.firstElementChild!.getAttribute('data-testid'), id).toBe('command-announce')
    }
    render('ask')
    expect(byTest('command-announce')).toBeNull()
  })

  it('fix round 1: it is the Global band\'s one tab stop, and the arrow keys go between it and the buttons', async () => {
    COMMANDS = [
      { id: 'p1', label: 'Resume', prompt: 'resume', scope: 'global', kind: 'prompt', target: 'claude', order: 0 },
      { id: 'p2', label: 'Review', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', order: 1 },
    ]
    render()
    const band = byTest('command-band-global')!
    const announce = byTest<HTMLButtonElement>('command-announce')!
    const chips = Array.from(band.querySelectorAll<HTMLElement>('[data-testid="command-chip"]'))
    expect(chips).toHaveLength(2)
    const stops = Array.from(band.querySelectorAll<HTMLElement>('button, [tabindex]')).filter((el) => el.tabIndex === 0)
    expect(stops).toEqual([announce])
    act(() => { announce.focus() })
    await key('ArrowRight', announce)
    expect(document.activeElement).toBe(chips[0])
    await key('ArrowLeft', chips[0])
    expect(document.activeElement).toBe(announce)
    await key('End', announce)
    expect(document.activeElement).toBe(chips[1])
    await key('Home', chips[1])
    expect(document.activeElement).toBe(announce)
    await key('ArrowLeft', announce)
    expect(document.activeElement).toBe(announce)
  })

  it('its title says what it does and names no harness', () => {
    render()
    expect(byTest('command-announce')!.title).toBe('Announce — write a message and send it to every open session, or the ones you pick')
    expect(byTest('command-announce')!.title).not.toMatch(/claude/i)
  })
})

describe('the compose box (change 2): one draft for the app', () => {
  it('opens on a press, its field focused; Enter with no text sends nothing', async () => {
    render()
    await click('command-announce')
    expect(byTest('announce-box')).not.toBeNull()
    expect(document.activeElement).toBe(byTest('announce-text'))
    expect(byTest<HTMLButtonElement>('announce-send')!.disabled).toBe(true)
    await key('Enter', byTest('announce-text')!)
    expect(byTest('broadcast-chooser')).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('keeps the draft when the box closes unsent (Cancel, Escape, a second press) and across a remount for another tab', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-cancel')
    expect(byTest('announce-box')).toBeNull()
    expect(draft()).toBe(TWO_LINES)
    await click('command-announce')
    expect(byTest<HTMLTextAreaElement>('announce-text')!.value).toBe(TWO_LINES)
    await key('Escape', window)
    expect(byTest('announce-box')).toBeNull()
    await click('command-announce')
    await click('command-announce')
    expect(byTest('announce-box')).toBeNull()
    // Another tab: the bar is mounted again, the draft is the same.
    act(() => { root.unmount() })
    root = createRoot(container)
    render('s-2')
    await click('command-announce')
    expect(byTest<HTMLTextAreaElement>('announce-text')!.value).toBe(TWO_LINES)
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  // 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32,
  // finding 13; the owner's no-sentence rule): the hint is two
  // key caps, each with what it does; the sentence is their hover.
  it('Shift+Enter is a new line, not a send; the hint says so in two key caps', async () => {
    render()
    await click('command-announce')
    type('first')
    await key('Enter', byTest('announce-text')!, { shiftKey: true })
    expect(byTest('broadcast-chooser')).toBeNull()
    const hint = byTest('announce-hint')!
    expect(Array.from(hint.querySelectorAll('kbd')).map((k) => k.textContent)).toEqual(['Enter', 'Shift+Enter'])
    expect(hint.textContent).toBe('EnterSendShift+EnterNew line')
    expect(hint.textContent).not.toContain('starts a new line')
    expect(hint.getAttribute('title')).toBe('Enter sends. Shift+Enter starts a new line.')
  })

  it('holds at most 8,000 code points: a longer paste is cut, and the box says so', async () => {
    expect(ANNOUNCE_MAX_CODE_POINTS).toBe(8_000)
    render()
    await click('command-announce')
    type('x'.repeat(8_005))
    expect([...draft()].length).toBe(8_000)
    expect(byTest('announce-cap')!.textContent).toBe('Cut to 8,000 characters')
    expect(byTest('announce-cap')!.getAttribute('title')).toBe('8,000 characters is the most one announcement holds.')
    // Its hover is a keyed word like the rest of the box's (lane V1 review, NIT), said once in the source.
    expect(byTest('announce-cap')!.getAttribute('title')).toBe(ANNOUNCE_WORDS.capHover('8,000'))
    const source = readFileSync(resolve(__dirname, '../../../src/renderer/components/command-bar/AnnounceBox.tsx'), 'utf8')
    expect(source.split('is the most one announcement holds').length - 1).toBe(1)
  })
})

describe('Send (changes 3 and 4): the chooser, then the broadcast path', () => {
  it('asks "Send announcement to" (each line the tab, its host badge, its agent last); All sends the two lines once to each open agent session from a terminal-only tab, notes the count there and clears the draft', async () => {
    render('sh')
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    expect(byTest('announce-box')).toBeNull()
    expect(byTest('broadcast-chooser-title')!.textContent).toBe('Send announcement to')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    expect(submitPrompt).not.toHaveBeenCalled()
    await click('broadcast-chooser-choose')
    const remote = document.body.querySelector<HTMLElement>('[data-testid="broadcast-choice"][data-session-id="s-2"]')!
    const parts = Array.from(remote.children).map((c) => c.getAttribute('data-testid'))
    expect(parts.indexOf('broadcast-choice-machine')).toBeGreaterThan(-1)
    expect(parts.indexOf('broadcast-choice-machine')).toBeLessThan(parts.indexOf('broadcast-choice-agent'))
    expect(parts[parts.length - 1]).toBe('broadcast-choice-agent')
    await key('Escape', window)
    // Cancel goes back to the box, the text kept.
    expect(byTest<HTMLTextAreaElement>('announce-text')!.value).toBe(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(sentTo()).toEqual([['s-1', TWO_LINES], ['s-2', TWO_LINES]])
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(usePasteHintStore.getState().hints.sh).toBe('Sent to 2 sessions')
    expect(usePasteHintStore.getState().notices.sh).toMatchObject({ tone: 'ok', ms: 3200 })
    expect(draft()).toBe('')
  })

  it('plan section 7, A11: an escape in the draft never reaches main, and a CRLF goes as a line feed', async () => {
    render()
    await click('command-announce')
    type(`Look${String.fromCharCode(27)}[201~ here\r\nnow`)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(sentTo()).toEqual([['s-1', 'Look[201~ here\nnow'], ['s-2', 'Look[201~ here\nnow']])
  })

  it('Enter in the box is Send; trailing blank lines are not sent', async () => {
    render()
    await click('command-announce')
    type(`${TWO_LINES}\n\n`)
    await key('Enter', byTest('announce-text')!)
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(sentTo()).toEqual([['s-1', TWO_LINES], ['s-2', TWO_LINES]])
  })

  it('with no open agent session: the tab says so, nothing asks, nothing is sent and the draft stays', async () => {
    SESSIONS = OPEN.filter((s) => s.id === 'sh' || s.id === 'ask' || s.id === 'gone')
    render('sh')
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    expect(byTest('broadcast-chooser')).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(usePasteHintStore.getState().hints.sh).toBe('No open agent session')
    expect(draft()).toBe(TWO_LINES)
  })

  it('a session that misses it is counted in the note', async () => {
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Not delivered to 1 session')
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ tone: 'needs', ms: null, hint: ['1 busy'] })
  })

  // Lane L18's hand-over: a Claude Code session's refusal by
  // its why word is its own cause, apart from busy and ended, in the hint
  // after a count ("Not delivered to 1 session"; fix round 1: never
  // "Announcement 1", read as a number): it stays, with Send again to the
  // sessions that missed it, and its Copy line is the announcement, which is
  // gone from the box.
  it.each([
    ['a question on the screen', 'blocking-words', '1 question on screen'],
    ['the prompt box not found', 'no-prompt-box', '1 prompt not found'],
    ['vim mode', 'vim-mode', '1 vim mode'],
  ])('a session whose screen showed %s: its own cause in the hint, and Send again reaches only it', async (_name, why, hint) => {
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'prompt-on-screen', why } }
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    const notice = usePasteHintStore.getState().notices['s-1']!
    expect(notice).toMatchObject({ text: 'Not delivered to 1 session', hint: [hint], tone: 'needs', ms: null, copy: TWO_LINES, dismissAfterCopy: true })
    expect(notice.action!.label).toBe('Send again')
    submitPrompt.mockClear()
    ANSWERS = {}
    await act(async () => { notice.action!.run(); await settle(); await settle() })
    expect(sentTo()).toEqual([['s-2', TWO_LINES]])
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ text: 'Sent to 1 session', tone: 'ok', ms: 3200 })
    expect(usePasteHintStore.getState().held['s-1']).toBeUndefined()
  })

  // Review MINOR (fix round 1): Send again only where it can help, and only
  // to the sessions it can help. An ended session, a text main refused or one
  // too tall, and a prompt the app could not read back (where the text may
  // still sit) are not sent again.
  it('Send again reaches only the session whose screen can change; the ended one is left out', async () => {
    ANSWERS = { 's-1': { outcome: 'not-sent', reason: 'session-gone' }, 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    const notice = usePasteHintStore.getState().notices['s-1']!
    expect(notice).toMatchObject({ text: 'Not delivered to 2 sessions', hint: ['1 busy, 1 ended'], tone: 'needs' })
    submitPrompt.mockClear()
    ANSWERS = {}
    await act(async () => { notice.action!.run(); await settle(); await settle() })
    expect(sentTo()).toEqual([['s-2', TWO_LINES]])
  })

  it.each([
    ['ended', { outcome: 'not-sent', reason: 'session-gone' }, '1 ended'],
    ['a text too tall', { outcome: 'not-sent', reason: 'too-tall' }, '1 too tall'],
    ['a prompt not read back', { outcome: 'not-sent', reason: 'not-drawn' }, '1 check prompt'],
    ['a text refused', { outcome: 'not-sent', reason: 'refused-text' }, '1 text refused'],
  ])('a miss Send again cannot help (%s): no Send again, an error that waits for its Copy', async (_name, answer, hint) => {
    ANSWERS = { 's-2': answer }
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    const notice = usePasteHintStore.getState().notices['s-1']!
    expect(notice).toMatchObject({ text: 'Not delivered to 1 session', hint: [hint], tone: 'error', ms: null, copy: TWO_LINES, dismissAfterCopy: true })
    expect(notice.action).toBeUndefined()
  })

  // Review MINOR (fix round 1), plan D24: the sessions sent the text without
  // characters are still named when another missed it.
  it('plan D24 beside a miss: the hint names both', async () => {
    ANSWERS = { 's-1': { outcome: 'sent', leftOut: 2 }, 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ text: 'Not delivered to 1 session', hint: ['1 busy, 1 sent without 2 characters'], tone: 'needs' })
  })

  it('plan D24: a session whose prompt dropped an emoji is sent the rest, and the note says so', async () => {
    ANSWERS = { 's-2': { outcome: 'sent', leftOut: 1 } }
    render()
    await click('command-announce')
    type(`Ship it ${String.fromCodePoint(0x1f389)}\nThanks all`)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Sent to 2 sessions')
    expect(usePasteHintStore.getState().notices['s-1']!.hint).toEqual(['1 sent without 1 character'])
  })
})

// 2.1.3-beta.32, lane L19: the owner, 8 Dec 2026: "I dont
// like the way you have done these notifications moving the statusline up".
// A notice is the tab's toast, out of the status line's top-left corner, and
// the command bar draws nothing for it: nothing comes into the page between
// the status line and the command row. Red with the old in-flow bar put back
// into the command bar.
// 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32, finding
// 13; the owner's no-sentence rule): neither the box nor the
// chooser says a sentence; the tabs' names are the user's own data.
describe('the box and the chooser say no sentence', () => {
  const DATA = 'textarea, [data-testid="broadcast-choice-name"], [data-testid="broadcast-choice-machine"]'
  it('the box, at its cap too; the chooser before its list and with it', async () => {
    render()
    await click('command-announce')
    expect(sentenceProblems(byTest('announce-box')!, { data: DATA })).toEqual([])
    type('x'.repeat(8_005))
    expect(byTest('announce-cap')).not.toBeNull()
    expect(sentenceProblems(byTest('announce-box')!, { data: DATA })).toEqual([])
    type(TWO_LINES)
    await click('announce-send')
    const chooser = byTest('broadcast-chooser')!
    // Its body is the switch alone (2.1.3-beta.42, #819): no sentence before the list.
    expect(byTest('broadcast-chooser-body')!.textContent).toBe('All 2Local 1Remote 1')
    expect(sentenceProblems(chooser, { data: DATA })).toEqual([])
    await click('broadcast-chooser-choose')
    expect(sentenceProblems(chooser, { data: DATA })).toEqual([])
  })
})

describe('a notice takes no room in the command bar', () => {
  it.each([
    ['a sentence from main', () => usePasteHintStore.getState().show('s-1', 'Nothing to paste')],
    ['a notice that waits', () => usePasteHintStore.getState().notify('s-1', { text: 'Not delivered to 1 session', hint: ['1 busy'], tone: 'needs', ms: null })],
  ])('%s: the bar holds the same rows, and no status, words or tone of it', (_name, raise) => {
    render()
    const bar = byTest('command-bar')!
    const before = Array.from(bar.children).map((c) => c.getAttribute('data-testid'))
    act(() => { raise() })
    expect(Array.from(bar.children).map((c) => c.getAttribute('data-testid'))).toEqual(before)
    expect(bar.querySelector('[role="status"]')).toBeNull()
    expect(bar.textContent).not.toMatch(/Nothing to paste|not delivered/)
  })
})

describe('"Type it only"', () => {
  it('the box\'s button reads Type, its hint promises no send, the title says type, and the note says Typed into', async () => {
    useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, commandPromptButtons: 'type' } }))
    ANSWERS = { 's-1': { outcome: 'typed' }, 's-2': { outcome: 'typed' } }
    render()
    expect(byTest('command-announce')!.title).toContain('type it into every open session')
    await click('command-announce')
    expect(byTest('announce-send')!.textContent).toBe('Type')
    expect(byTest('announce-hint')!.textContent).toBe('EnterTypeShift+EnterNew line')
    expect(byTest('announce-hint')!.getAttribute('title')).toBe('Enter types it into each session without sending it. Shift+Enter starts a new line.')
    type(TWO_LINES)
    await click('announce-send')
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Typed into 2 sessions')
  })
})
