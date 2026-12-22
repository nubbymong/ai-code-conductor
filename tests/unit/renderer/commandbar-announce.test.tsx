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
 *  - Send (2.1.3-beta.42, #819: it asked first until then) sends the text,
 *    line breaks and all, at once to the side the box's switch is on (All,
 *    Local or Remote), once to each open agent session of it through main's
 *    prompt path, from any tab, and the pressed tab shows one note with the
 *    count; with no open agent session the tab says so, nothing asks and the
 *    draft stays. Choose sessions, a quiet third button, opens the broadcast
 *    chooser ("Send announcement to"; each line: the tab, its host badge,
 *    then its agent, last) on the list of that side; its Cancel goes back to
 *    the box, the text kept.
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
const { saveConfigDebounced, saveConfigNow } = await import('../../../src/renderer/utils/config-saver')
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

describe('Send (changes 3 and 4; 2.1.3-beta.42: at once, to the side chosen): the broadcast path', () => {
  it('All sends the two lines once to each open agent session from a terminal-only tab at once, notes the count there and clears the draft', async () => {
    render('sh')
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-send')
    await act(async () => { await settle(); await settle() })
    expect(byTest('announce-box')).toBeNull()
    // The box said where it goes: nothing asks.
    expect(byTest('broadcast-chooser')).toBeNull()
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
    await act(async () => { await settle(); await settle() })
    expect(sentTo()).toEqual([['s-1', 'Look[201~ here\nnow'], ['s-2', 'Look[201~ here\nnow']])
  })

  it('Enter in the box is Send; trailing blank lines are not sent', async () => {
    render()
    await click('command-announce')
    type(`${TWO_LINES}\n\n`)
    await key('Enter', byTest('announce-text')!)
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
    await act(async () => { await settle(); await settle() })
    const notice = usePasteHintStore.getState().notices['s-1']!
    expect(notice).toMatchObject({ text: 'Not delivered to 1 session', hint: [hint], tone: 'needs', ms: null, copy: TWO_LINES, dismissAfterCopy: true })
    expect(notice.action!.label).toBe('Send again')
    submitPrompt.mockClear()
    ANSWERS = {}
    await act(async () => { notice.action!.run(); await settle(); await settle() })
    expect(sentTo()).toEqual([['s-2', TWO_LINES]])
    // Read from the broadcast's one record: all three have it now.
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ text: 'Sent to 3 sessions', tone: 'ok', ms: 3200 })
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
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ text: 'Not delivered to 1 session', hint: ['1 busy, 1 sent without 2 characters'], tone: 'needs' })
  })

  it('plan D24: a session whose prompt dropped an emoji is sent the rest, and the note says so', async () => {
    ANSWERS = { 's-2': { outcome: 'sent', leftOut: 1 } }
    render()
    await click('command-announce')
    type(`Ship it ${String.fromCodePoint(0x1f389)}\nThanks all`)
    await click('announce-send')
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Sent to 2 sessions')
    expect(usePasteHintStore.getState().notices['s-1']!.hint).toEqual(['1 sent without 1 character'])
  })
})

// 2.1.3-beta.42 (lane ASKS41, #819): Announce goes to all, local or remote
// sessions. The switch is in the box, above Cancel and Send, with live counts;
// Send (Type) sends to the side chosen at once; Choose sessions, a third quiet
// button, opens the chooser's list for that side, whose Cancel comes back here
// with the text kept. The switch starts on All each time the box opens with an
// empty draft and stays where it was left while a draft is kept.
describe('the side of an announcement (#819)', () => {
  const sideKeys = ['all', 'local', 'remote'] as const
  const lit = () => sideKeys.filter((k) => byTest(`announce-side-${k}`)!.getAttribute('aria-checked') === 'true')
  const off = () => sideKeys.filter((k) => byTest<HTMLButtonElement>(`announce-side-${k}`)!.disabled)
  const pick = (k: string) => click(`announce-side-${k}`)
  const sideNow = () => useCommandBarStore.getState().announceSide
  const note = (id = 's-1') => usePasteHintStore.getState().hints[id]
  const sent = async () => { await act(async () => { await settle(); await settle() }); return sentTo() }
  const here = OPEN[0], remote = OPEN[1]
  const local2 = { ...OPEN[0], id: 's-4', label: 'second' }

  beforeEach(() => { useCommandBarStore.setState({ announceSide: 'all' }); vi.mocked(saveConfigDebounced).mockClear(); vi.mocked(saveConfigNow).mockClear() })

  it('the switch is in the box, above Cancel and Send, a radio group of All, Local, Remote with the counts, All lit; the quiet third button is Choose sessions', async () => {
    render()
    await click('command-announce')
    const box = byTest('announce-box')!
    const sw = byTest('announce-side')!
    expect(sw.getAttribute('role')).toBe('radiogroup')
    expect(Array.from(sw.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All 2', 'Local 1', 'Remote 1'])
    expect(lit()).toEqual(['all'])
    expect(off()).toEqual([])
    const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(box.contains(sw)).toBe(true)
    for (const id of ['announce-choose', 'announce-cancel', 'announce-send']) expect(follows(sw, byTest(id)!), id).toBe(true)
    expect(byTest('announce-choose')!.textContent).toBe('Choose sessions')
    // Send is the primary button and says where it goes in the switch above it.
    expect(byTest('announce-send')!.textContent).toBe('Send')
    // The side is a thing of this run: choosing one writes no button, no setting, no file.
    await pick('remote')
    expect(saveConfigDebounced).not.toHaveBeenCalled()
    expect(saveConfigNow).not.toHaveBeenCalled()
  })

  it('a user with only local sessions: Remote is off, the rest as before; Send reaches the local sessions', async () => {
    SESSIONS = [here, OPEN[2], OPEN[3], OPEN[4]]
    render()
    await click('command-announce')
    expect(byTest('announce-side')!.textContent).toBe('All 1Local 1Remote 0')
    expect(off()).toEqual(['remote'])
    expect(lit()).toEqual(['all'])
    type(TWO_LINES)
    await click('announce-send')
    expect(await sent()).toEqual([['s-1', TWO_LINES]])
  })

  it('the counts are live: a session that opens or ends while the box is open is counted at once', async () => {
    render()
    await click('command-announce')
    expect(byTest('announce-side')!.textContent).toBe('All 2Local 1Remote 1')
    SESSIONS = [...OPEN, local2]
    render()
    expect(byTest('announce-side')!.textContent).toBe('All 3Local 2Remote 1')
    SESSIONS = OPEN.filter((x) => x.id !== 's-2')
    render()
    expect(byTest('announce-side')!.textContent).toBe('All 1Local 1Remote 0')
    expect(off()).toEqual(['remote'])
  })

  it.each([
    ['local', [['s-1']]],
    ['remote', [['s-2']]],
    ['all', [['s-1'], ['s-2']]],
  ] as const)('Send on %s reaches the sessions of that side at once, and no others', async (side, ids) => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick(side)
    expect(lit()).toEqual([side])
    expect(sideNow()).toBe(side)
    await click('announce-send')
    expect(byTest('broadcast-chooser')).toBeNull()
    expect(await sent()).toEqual(ids.map(([id]) => [id, TWO_LINES]))
    expect(note()).toBe(`Sent to ${ids.length} session${ids.length === 1 ? '' : 's'}`)
    expect(draft()).toBe('')
  })

  it('Enter sends to the side chosen too, and a held Enter sends once, not a second time', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick('remote')
    // A key held down repeats: a repeat answers nothing.
    await key('Enter', byTest('announce-text')!, { repeat: true })
    expect(submitPrompt).not.toHaveBeenCalled()
    await key('Enter', byTest('announce-text')!)
    expect(await sent()).toEqual([['s-2', TWO_LINES]])
    expect(byTest('announce-box')).toBeNull()
  })

  // Review finding 1 (MAJOR): write, pick Remote, press Enter. A click or an
  // arrow key leaves the focus on the segment, which is a button, and the box
  // heard Enter only in its field, so nothing was sent and the box stayed open
  // under a hint that says Enter sends. Enter on a segment of the switch is Send
  // (Type), as in the field: held, it sends once; Space and the arrow keys
  // still pick. Red on e00b4b826, where none of these sent.
  describe('Enter with the focus on the switch (review finding 1)', () => {
    const pressOn = async (el: Element, k: string, init: KeyboardEventInit = {}) => {
      const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
      await act(async () => { el.dispatchEvent(ev); await settle() })
      return ev
    }
    const enterOn = (el: Element, init: KeyboardEventInit = {}) => pressOn(el, 'Enter', init)
    const seg = (k: string) => byTest<HTMLButtonElement>(`announce-side-${k}`)!

    it('write, pick Remote (the focus on the segment), Enter: it goes to the remote session at once, and the browser is kept from pressing the segment again', async () => {
      render()
      await click('command-announce')
      type(TWO_LINES)
      await pick('remote')
      // A real click leaves the focus on the segment; jsdom's does not.
      seg('remote').focus()
      expect(document.activeElement).toBe(seg('remote'))
      const ev = await enterOn(document.activeElement!)
      expect(ev.defaultPrevented).toBe(true)
      expect(await sent()).toEqual([['s-2', TWO_LINES]])
      expect(byTest('announce-box')).toBeNull()
      expect(draft()).toBe('')
    })

    it('after an arrow key moved the switch (the focus follows it), Enter sends to the side it moved to', async () => {
      render()
      await click('command-announce')
      type(TWO_LINES)
      seg('all').focus()
      await key('ArrowRight', byTest('announce-side')!)
      expect(lit()).toEqual(['local'])
      expect(document.activeElement).toBe(seg('local'))
      await enterOn(document.activeElement!)
      expect(await sent()).toEqual([['s-1', TWO_LINES]])
    })

    it('a held Enter on a segment sends nothing; the next fresh Enter sends once', async () => {
      render()
      await click('command-announce')
      type(TWO_LINES)
      await pick('remote')
      seg('remote').focus()
      const held = await enterOn(seg('remote'), { repeat: true })
      expect(held.defaultPrevented).toBe(true)
      expect(submitPrompt).not.toHaveBeenCalled()
      expect(byTest('announce-box')).not.toBeNull()
      await enterOn(seg('remote'))
      expect(await sent()).toEqual([['s-2', TWO_LINES]])
    })

    // Review finding (MINOR): the box says "Shift+Enter, New line" and its field
    // ignores Enter with any modifier, so a segment must too. Someone who clicks
    // Remote (the focus stays on the segment) and presses Shift+Enter to go on
    // writing must not send half a message to every remote session.
    it.each([
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
      ['Ctrl', { ctrlKey: true }],
      ['Meta', { metaKey: true }],
    ] as const)('%s+Enter on a segment sends nothing; the draft and the box stay and the segment is not pressed again', async (_name, init) => {
      render()
      await click('command-announce')
      type(TWO_LINES)
      await pick('remote')
      seg('remote').focus()
      const ev = await enterOn(seg('remote'), init)
      expect(ev.defaultPrevented).toBe(true)
      expect(submitPrompt).not.toHaveBeenCalled()
      expect(byTest('announce-box')).not.toBeNull()
      expect(draft()).toBe(TWO_LINES)
      expect(lit()).toEqual(['remote'])
      // The plain Enter after it still sends once, to the side chosen.
      await enterOn(seg('remote'))
      expect(await sent()).toEqual([['s-2', TWO_LINES]])
    })

    it('under "Type it only" it is Type: the same one send, to the side chosen', async () => {
      useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, commandPromptButtons: 'type' } }))
      ANSWERS = { 's-1': { outcome: 'typed' } }
      render()
      await click('command-announce')
      type(TWO_LINES)
      await pick('local')
      seg('local').focus()
      await enterOn(seg('local'))
      expect(await sent()).toEqual([['s-1', TWO_LINES]])
      expect(note()).toBe('Typed into 1 session')
    })

    it('with no text, or a side with no session (never widened to All), Enter on a segment sends nothing and the box stays', async () => {
      render()
      await click('command-announce')
      seg('remote').focus()
      await enterOn(seg('remote'))
      expect(submitPrompt).not.toHaveBeenCalled()
      expect(byTest('announce-box')).not.toBeNull()
      act(() => { root.unmount() })
      root = createRoot(container)
      SESSIONS = [here, OPEN[2], OPEN[3], OPEN[4]]
      useCommandBarStore.setState({ announceDraft: TWO_LINES, announceSide: 'remote' })
      render()
      await click('command-announce')
      expect(lit()).toEqual(['remote'])
      seg('all').focus()
      await enterOn(seg('all'))
      expect(submitPrompt).not.toHaveBeenCalled()
      expect(byTest('announce-box')).not.toBeNull()
      expect(lit()).toEqual(['remote'])
      expect(draft()).toBe(TWO_LINES)
    })

    it('Space on a segment is left to the segment, and Enter on Cancel or Choose sessions is still left to that button', async () => {
      render()
      await click('command-announce')
      type(TWO_LINES)
      seg('remote').focus()
      expect((await pressOn(seg('remote'), ' ')).defaultPrevented).toBe(false)
      expect((await enterOn(byTest('announce-cancel')!)).defaultPrevented).toBe(false)
      expect((await enterOn(byTest('announce-choose')!)).defaultPrevented).toBe(false)
      expect(submitPrompt).not.toHaveBeenCalled()
      expect(byTest('announce-box')).not.toBeNull()
    })
  })

  it('the arrow keys move the switch, and the focus follows', async () => {
    render()
    await click('command-announce')
    const sw = byTest('announce-side')!
    await key('ArrowRight', sw)
    expect(lit()).toEqual(['local'])
    expect(document.activeElement).toBe(byTest('announce-side-local'))
    await key('ArrowRight', sw)
    expect(lit()).toEqual(['remote'])
    await key('ArrowRight', sw)
    expect(lit()).toEqual(['all'])
  })

  it('opens on All with an empty draft, whatever it was left on; with a draft kept it stays where it was left', async () => {
    useCommandBarStore.setState({ announceSide: 'remote' })
    render()
    await click('command-announce')
    expect(lit()).toEqual(['all'])
    expect(sideNow()).toBe('all')
    type(TWO_LINES)
    await pick('local')
    await click('announce-cancel')
    expect(draft()).toBe(TWO_LINES)
    await click('command-announce')
    expect(lit()).toEqual(['local'])
    await key('Escape', window)
    // Another tab: the same, the draft and the side are the app's.
    act(() => { root.unmount() })
    root = createRoot(container)
    render('s-2')
    await click('command-announce')
    expect(lit()).toEqual(['local'])
    // A send clears the draft, so the next box starts on All again.
    await click('announce-send')
    expect(await sent()).toEqual([['s-1', TWO_LINES]])
    await click('command-announce')
    expect(lit()).toEqual(['all'])
  })

  it('a draft of white space only is an empty draft: the box opens on All', async () => {
    useCommandBarStore.setState({ announceSide: 'remote', announceDraft: '  \n ' })
    render()
    await click('command-announce')
    expect(lit()).toEqual(['all'])
  })

  it('NEVER WIDER: Remote with no remote session open stays on Remote with Send off; Enter and Choose sessions send nothing, and it never falls back to All', async () => {
    SESSIONS = [here, OPEN[2], OPEN[3], OPEN[4]]
    useCommandBarStore.setState({ announceDraft: TWO_LINES, announceSide: 'remote' })
    render()
    await click('command-announce')
    expect(lit()).toEqual(['remote'])
    expect(byTest<HTMLButtonElement>('announce-send')!.disabled).toBe(true)
    expect(byTest<HTMLButtonElement>('announce-choose')!.disabled).toBe(true)
    await key('Enter', byTest('announce-text')!)
    await click('announce-send')
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(byTest('announce-box')).not.toBeNull()
    expect(draft()).toBe(TWO_LINES)
  })

  it('the moment between the choice and the send: a session that left the side, or ended, gets nothing, and the draft stays when none is left', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick('local')
    // The only local session turns out to be on another machine by the press (no re-draw in between).
    SESSIONS = [{ ...here, sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' } }, remote, OPEN[2], OPEN[3], OPEN[4]]
    await click('announce-send')
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(note()).toBe('No open agent session')
    expect(draft()).toBe(TWO_LINES)
  })

  it('a session that ended between the choice and the send is left out; the rest of the side still gets it', async () => {
    SESSIONS = [here, local2, remote, OPEN[2], OPEN[3], OPEN[4]]
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick('local')
    SESSIONS = [here, { ...local2, ptyExited: true }, remote, OPEN[2], OPEN[3], OPEN[4]]
    await click('announce-send')
    expect(await sent()).toEqual([['s-1', TWO_LINES]])
  })

  it('with no open agent session at all the tab says so, nothing is sent and the draft stays; the box shows every side off', async () => {
    SESSIONS = OPEN.filter((x) => x.id === 'sh' || x.id === 'ask' || x.id === 'gone')
    render('sh')
    await click('command-announce')
    type(TWO_LINES)
    expect(byTest('announce-side')!.textContent).toBe('All 0Local 0Remote 0')
    expect(off()).toEqual(['all', 'local', 'remote'])
    expect(byTest<HTMLButtonElement>('announce-choose')!.disabled).toBe(true)
    await click('announce-send')
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(note('sh')).toBe('No open agent session')
    expect(draft()).toBe(TWO_LINES)
  })

  it('Choose sessions opens the chooser on the list of the side chosen, each ticked; the box closes behind it', async () => {
    SESSIONS = [here, local2, remote, OPEN[2], OPEN[3], OPEN[4]]
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick('local')
    await click('announce-choose')
    expect(byTest('announce-box')).toBeNull()
    expect(byTest('broadcast-chooser-title')!.textContent).toBe('Send announcement to')
    expect(lit2()).toEqual(['local'])
    expect(rowsOf()).toEqual(['s-1', 's-4'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    expect(submitPrompt).not.toHaveBeenCalled()
    await click('broadcast-chooser-send')
    expect(await sent()).toEqual([['s-1', TWO_LINES], ['s-4', TWO_LINES]])
    expect(draft()).toBe('')
  })

  it('Choose sessions on All lists every session; unticking one sends to the rest only', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-choose')
    expect(rowsOf()).toEqual(['s-1', 's-2'])
    await act(async () => { tickOf('s-2').click(); await settle() })
    await click('broadcast-chooser-send')
    expect(await sent()).toEqual([['s-1', TWO_LINES]])
  })

  it('two steps of Escape: the chooser goes back to the box, the text and the side kept; the box closes, the draft kept; nothing is sent', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await pick('remote')
    await click('announce-choose')
    expect(byTest('broadcast-chooser')).not.toBeNull()
    await key('Escape', window)
    expect(byTest('broadcast-chooser')).toBeNull()
    expect(byTest<HTMLTextAreaElement>('announce-text')!.value).toBe(TWO_LINES)
    expect(lit()).toEqual(['remote'])
    await key('Escape', window)
    expect(byTest('announce-box')).toBeNull()
    expect(draft()).toBe(TWO_LINES)
    expect(sideNow()).toBe('remote')
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('a side picked inside the chooser is for that press only: it does not move the box', async () => {
    render()
    await click('command-announce')
    type(TWO_LINES)
    await click('announce-choose')
    await click('broadcast-side-local')
    expect(rowsOf()).toEqual(['s-1'])
    await key('Escape', window)
    expect(lit()).toEqual(['all'])
    expect(sideNow()).toBe('all')
  })

  it('Choose sessions needs a text, as Send does', async () => {
    render()
    await click('command-announce')
    expect(byTest<HTMLButtonElement>('announce-choose')!.disabled).toBe(true)
    type('hello')
    expect(byTest<HTMLButtonElement>('announce-choose')!.disabled).toBe(false)
  })

  it('Type it only: the box\'s button reads Type, the quiet one is unchanged, and Type goes to the side chosen', async () => {
    useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, commandPromptButtons: 'type' } }))
    ANSWERS = { 's-2': { outcome: 'typed' } }
    render()
    await click('command-announce')
    expect(byTest('announce-send')!.textContent).toBe('Type')
    expect(byTest('announce-choose')!.textContent).toBe('Choose sessions')
    type(TWO_LINES)
    await pick('remote')
    await click('announce-send')
    expect(await sent()).toEqual([['s-2', TWO_LINES]])
    expect(note()).toBe('Typed into 1 session')
  })

  it('the box and its switch say no sentence, and the switch keeps its focus ring', async () => {
    render()
    await click('command-announce')
    expect(sentenceProblems(byTest('announce-box')!, { data: 'textarea' })).toEqual([])
    expect(byTest('announce-side')!.closest('.bc-side')).not.toBeNull()
  })

  // helpers local to the chooser
  function lit2() { return sideKeys.filter((k) => byTest(`broadcast-side-${k}`)!.getAttribute('aria-checked') === 'true') }
  function rowsOf() { return Array.from(document.body.querySelectorAll<HTMLElement>('[data-testid="broadcast-choice"]')).map((r) => r.dataset.sessionId) }
  function tickOf(id: string) { return document.body.querySelector<HTMLInputElement>(`[data-testid="broadcast-choice"][data-session-id="${id}"] [data-testid="broadcast-choice-tick"]`)! }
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
    expect(byTest('announce-side')!.textContent).toBe('All 2Local 1Remote 1')
    expect(sentenceProblems(byTest('announce-box')!, { data: DATA })).toEqual([])
    await click('announce-choose')
    const chooser = byTest('broadcast-chooser')!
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
    await act(async () => { await settle(); await settle() })
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Typed into 2 sessions')
  })
})
