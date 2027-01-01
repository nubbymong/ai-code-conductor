// @vitest-environment jsdom
/**
 * #399 (2.1.3-beta.16, plan section B4) and 2.1.3-beta.17
 * (plan section C2): a Global prompt button can send to every open agent
 * session, and every broadcast press asks first: All, or the sessions picked.
 * The CommandBar's wiring and the chooser (command-bar/BroadcastChooser); the
 * rules themselves are in command-broadcast.test.ts.
 *
 *  - a broadcast press (a plain press of a button with "Send to every open
 *    session" on, or a Shift+click on any simple Global prompt) opens the
 *    chooser and sends nothing yet: 'Send "<label>" to', All (N) and Choose
 *    sessions;
 *  - All (or Enter) reaches every open agent tab once each (SSH, Codex and
 *    background tabs included), each through main's prompt path
 *    (pty.submitPrompt), and never a terminal-only tab, Ask Conductor or an
 *    ended session; the pressed tab shows one note with the count;
 *  - Choose sessions lists those tabs (the tab's name, its agent, an SSH
 *    badge) with tick boxes, and Send (or Enter, once the list is open)
 *    reaches only the ticked ones, once each;
 *  - Cancel and Escape send nothing; a held Enter's repeat answers nothing; a
 *    second Enter sends nothing more; a session that ends while the chooser
 *    is up gets nothing;
 *  - a button without the option still reaches only its own tab on a plain
 *    press; a Shift+click on any other button (arguments, a shell line, a
 *    Session button) is a plain press of its own tab; a button folded into
 *    its band's overflow list asks the same way
 *    (commandbar-broadcast-overflow.test.tsx);
 *  - a broadcast button carries a subtle "all" pill, on the bar and in its
 *    band's overflow list, only while its option is on and it is a simple
 *    prompt.
 *  - 2.1.3-beta.31: the chooser's sentence names no
 *    harness, each line puts the tab's host badge before its agent, and
 *    Announce (commandbar-announce.test.tsx) reaches a Codex tab as it does
 *    a Claude Code tab.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let COMMANDS: Array<Record<string, unknown>> = []
let SESSIONS: Array<Record<string, unknown>> = []

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: SESSIONS, activeSessionId: 's-1', updateSession: () => {} })
  return { useSessionStore: Object.assign((sel: any) => sel(state()), { getState: state }) }
})
/** The store's writers, shared, so a test can say a press wrote nothing to a button. */
const commandWrites = { addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(), moveCommand: vi.fn() }
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    commands: COMMANDS, sections: [],
    ...commandWrites,
    updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
  }),
}))
/** Announce's one draft, as the store would hold it. */
let ANNOUNCE_DRAFT = ''
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: { collapsedSectionIds: [] }, toggleSection: vi.fn(), announceDraft: ANNOUNCE_DRAFT, setAnnounceDraft: (t: string) => { ANNOUNCE_DRAFT = t } }),
}))
const webviewState = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), bySessionId: {} }
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: Object.assign((sel: any) => sel(webviewState), { getState: () => webviewState }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
const trackUsage = vi.fn()
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: (id: string) => trackUsage(id) }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/LogsButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({ default: () => null }))

const ptyWrite = vi.fn()
/** Each session's answer, by id; anything not listed is sent. */
let ANSWERS: Record<string, unknown> = {}
const submitPrompt = vi.fn(async ({ sessionId }: { sessionId: string; text: string }) => ANSWERS[sessionId] ?? { outcome: 'sent' })
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, pty: { write: ptyWrite, submitPrompt } }

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { default: BandOverflow } = await import('../../../src/renderer/components/command-bar/BandOverflow')
const { planBand } = await import('../../../src/renderer/components/command-bar/layout')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

/** The pressed tab (local, shown), an SSH tab in the background, a Codex tab
 *  with a work name, and the tabs a broadcast never reaches. */
const OPEN = [
  { id: 's-1', label: 'here', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: 'sonnet' },
  { id: 's-2', label: 'remote', workingDirectory: '/', color: '#89b4fa', sessionType: 'ssh', model: 'sonnet', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' } },
  { id: 's-3', label: 'cx-config', customName: 'cx work', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', provider: 'codex' },
  { id: 'sh', label: 'shell', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', shellOnly: true },
  { id: 'ask', label: 'Ask', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', kind: 'ask' },
  { id: 'gone', label: 'ended', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: '', ptyExited: true },
]
const BROADCAST = { id: 'b1', label: 'Review all', prompt: 'review the open diff', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }
const PLAIN = { id: 'p1', label: 'Resume', prompt: 'resume from the handoff', scope: 'global', kind: 'prompt', target: 'claude' }

let container: HTMLDivElement
let root: Root
let focusEvents: Array<{ sessionId?: string }>
const captureFocus = (ev: Event) => { focusEvents.push((ev as CustomEvent<{ sessionId?: string }>).detail ?? {}) }

beforeEach(() => {
  COMMANDS = []
  ANNOUNCE_DRAFT = ''
  SESSIONS = OPEN
  ANSWERS = {}
  Object.values(commandWrites).forEach((f) => f.mockClear())
  useHostAccountsStore.setState({ machines: [] })
  ptyWrite.mockClear()
  submitPrompt.mockClear()
  trackUsage.mockClear()
  ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite, submitPrompt }
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  focusEvents = []
  window.addEventListener('ccc:focus-terminal', captureFocus)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  window.removeEventListener('ccc:focus-terminal', captureFocus)
  act(() => { root.unmount() })
  container.remove()
})

const render = (props: Record<string, unknown> = {}) => {
  act(() => { root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', partnerSessionId: 's-1-partner', configId: 'cfg', ...props } as never)) })
}
const chip = (label: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="command-chip"]')).find((b) => b.textContent?.includes(label))!
const settle = () => new Promise((r) => setTimeout(r, 0))
const press = async (label: string, init: MouseEventInit = {}) => {
  await act(async () => { chip(label).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })); await settle() })
}
const sentTo = () => submitPrompt.mock.calls.map((c) => c[0])
const note = () => usePasteHintStore.getState().hints['s-1']
const byTest = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const chooser = () => byTest('broadcast-chooser')
const click = async (id: string) => { await act(async () => { byTest(id)!.click(); await settle() }) }
const key = async (k: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); await settle() })
}
const rows = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="broadcast-choice"]'))
const listed = () => rows().map((r) => r.dataset.sessionId)
const tickBox = (id: string) => container.querySelector<HTMLInputElement>(`[data-testid="broadcast-choice"][data-session-id="${id}"] [data-testid="broadcast-choice-tick"]`)!
const ticked = () => rows().filter((r) => r.querySelector<HTMLInputElement>('[data-testid="broadcast-choice-tick"]')!.checked).map((r) => r.dataset.sessionId)
/** Leave exactly `ids` ticked, whatever the list started with. */
const tickOnly = async (ids: string[]) => {
  for (const r of rows()) {
    const box = r.querySelector<HTMLInputElement>('[data-testid="broadcast-choice-tick"]')!
    if (box.checked !== ids.includes(r.dataset.sessionId!)) await act(async () => { box.click(); await settle() })
  }
  expect(ticked()).toEqual(ids)
}
const EVERY = [
  { sessionId: 's-1', text: 'review the open diff' },
  { sessionId: 's-2', text: 'review the open diff' },
  { sessionId: 's-3', text: 'review the open diff' },
]

describe('a button set to "Send to every open session" asks first: All, or the sessions picked (#413)', () => {
  it('a plain press opens the chooser and sends nothing yet', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(chooser()).not.toBeNull()
    expect(byTest('broadcast-chooser-title')!.textContent).toBe('Send "Review all" to')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    expect(byTest('broadcast-chooser-choose')!.textContent).toBe('Choose sessions')
    // 2.1.3-beta.31: the sentence names no harness.
    // 2.1.3-beta.33 (lane V1, finding 13): it is no paragraph
    // in the chooser any more, only All's hover; the buttons state the choice.
    // 2.1.3-beta.42 (#819): its body holds the switch and nothing else; All's hover is on its segment.
    expect(byTest('broadcast-chooser-body')!.textContent).toBe('All 3Local 2Remote 1')
    expect(chooser()!.textContent).not.toContain('All sends it once')
    expect(byTest('broadcast-side-all')!.title).toContain('each open agent session, SSH and background tabs included')
    expect(byTest('broadcast-side-all')!.title).not.toMatch(/claude|codex/i)
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(ptyWrite).not.toHaveBeenCalled()
  })

  it('All reaches every open agent tab once, SSH, Codex and background included, and nothing else', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-send')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual(EVERY)
    // The shell tab, Ask Conductor and the ended session get nothing at all.
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(note()).toBe('Sent to 3 sessions')
    expect(focusEvents).toEqual([{ sessionId: 's-1' }])
    expect(trackUsage).toHaveBeenCalledWith('commands.broadcast')
  })

  it('Choose sessions lists each open agent tab by its name, its agent and an SSH badge, and never a shell tab, Ask Conductor or an ended tab', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    expect(listed()).toEqual(['s-1', 's-2', 's-3'])
    const cell = (id: string, what: string) => container.querySelector(`[data-testid="broadcast-choice"][data-session-id="${id}"] [data-testid="broadcast-choice-${what}"]`)?.textContent ?? null
    expect(['s-1', 's-2', 's-3'].map((id) => cell(id, 'name'))).toEqual(['here', 'remote', 'cx work'])
    expect(['s-1', 's-2', 's-3'].map((id) => cell(id, 'agent'))).toEqual(['Claude Code', 'Claude Code', 'Codex'])
    expect(['s-1', 's-2', 's-3'].map((id) => cell(id, 'machine'))).toEqual([null, 'build-box', null])
    expect(['s-1', 's-2', 's-3'].map((id) => cell(id, 'this-tab'))).toEqual(['this tab', null, null])
    // The list takes the keyboard: its first tick box is focused.
    expect(document.activeElement).toBe(tickBox('s-1'))
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('Choose sessions starts with every listed tab ticked, so a pick is unticking the ones to skip (design point 1, its default)', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    expect(ticked()).toEqual(['s-1', 's-2', 's-3'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    // Codex unticked: Send reaches the two Claude Code tabs only.
    await act(async () => { tickBox('s-3').click(); await settle() })
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([
      { sessionId: 's-1', text: 'review the open diff' },
      { sessionId: 's-2', text: 'review the open diff' },
    ])
  })

  it('the next press starts from the default again: the button does not remember the last pick (design point 2, its default)', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([{ sessionId: 's-1', text: 'review the open diff' }])
    await press('Review all')
    // The first view again (All and Choose sessions), and every tab ticked.
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    expect(rows()).toEqual([])
    await click('broadcast-chooser-choose')
    expect(ticked()).toEqual(['s-1', 's-2', 's-3'])
  })

  it('a press while the chooser is still up starts from the default too: each press gets its own chooser', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    // Not answered: the card does not hold focus, so a chip can be pressed again from the keyboard.
    await press('Review all')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    expect(rows()).toEqual([])
    await click('broadcast-chooser-choose')
    expect(ticked()).toEqual(['s-1', 's-2', 's-3'])
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('a pick reaches only the ticked tabs, once each', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1', 's-2'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    await click('broadcast-chooser-send')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([
      { sessionId: 's-1', text: 'review the open diff' },
      { sessionId: 's-2', text: 'review the open diff' },
    ])
    expect(note()).toBe('Sent to 2 sessions')
  })

  it('with nothing ticked, Send is off and neither it nor Enter sends', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly([])
    const send = byTest('broadcast-chooser-send') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    await click('broadcast-chooser-send')
    await key('Enter')
    expect(chooser()).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('each tab\'s own path decides, and the pressed tab\'s one note counts the outcomes', async () => {
    COMMANDS = [BROADCAST]
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    render()
    await press('Review all')
    await click('broadcast-chooser-send')
    expect(submitPrompt).toHaveBeenCalledTimes(3)
    // How many did not get it, as a count (fix round 1: never
    // "Review all 1", read as a number), and why; it waits, with Send again
    // to that session.
    expect(note()).toBe('Not delivered to remote')
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ tone: 'needs', ms: null, hint: ['1 busy'] })
    expect(usePasteHintStore.getState().notices['s-1']!.action!.label).toBe('Send again')
  })

  it('a Shift+click asks the same way', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all', { shiftKey: true })
    expect(chooser()).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('the pressed tab\'s agent pane is shown only when the pressed tab is one of those it goes to, and the pane it shows takes the keyboard', async () => {
    COMMANDS = [BROADCAST]
    const onTogglePartner = vi.fn()
    render({ isPartnerActive: true, onTogglePartner })
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-2'])
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([{ sessionId: 's-2', text: 'review the open diff' }])
    expect(onTogglePartner).not.toHaveBeenCalled()
    // Not picked: its partner shell stays up, so the keyboard goes there.
    expect(focusEvents).toEqual([{ sessionId: 's-1-partner' }])
    await press('Review all')
    await click('broadcast-chooser-send')
    expect(onTogglePartner).toHaveBeenCalledTimes(1)
    // Picked: its agent pane is shown and takes the keyboard. That pane takes
    // the request only once it is shown (TerminalView listens while active), so
    // the hand-off waits for the switch, as a single press does: sent at once,
    // it would be dropped.
    expect(focusEvents).toEqual([{ sessionId: 's-1-partner' }])
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(focusEvents).toEqual([{ sessionId: 's-1-partner' }, { sessionId: 's-1' }])
  })

  it('with no open agent session to send to, the pressed tab says so and nothing asks', async () => {
    COMMANDS = [BROADCAST]
    SESSIONS = [{ ...OPEN[0], ptyExited: true }, OPEN[3], OPEN[4]]
    render()
    await press('Review all')
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(note()).toBe('No open agent session')
  })

  it('a record with the option that is not a simple prompt (it has arguments) presses as a single button', async () => {
    COMMANDS = [{ ...BROADCAST, defaultArgs: ['--strict'] }]
    render()
    await press('Review all')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([{ sessionId: 's-1', text: 'review the open diff --strict' }])
  })

  it('a preload with no prompt path presses as a single button (the line and its Enter, as before)', async () => {
    ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite }
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(chooser()).toBeNull()
    expect(ptyWrite).toHaveBeenCalledTimes(1)
    expect(ptyWrite).toHaveBeenCalledWith('s-1', 'review the open diff\r')
  })
})

describe('Announce reaches every open agent session, whichever harness', () => {
  it('All sends the announcement once to the Claude Code, SSH and Codex tabs, never to a terminal-only tab, Ask Conductor or an ended one; nothing in its box or the chooser\'s sentence names a harness', async () => {
    ANNOUNCE_DRAFT = 'Stand-up in five minutes.\nBring the release notes.'
    render()
    await click('command-announce')
    expect(byTest('announce-box')!.textContent).not.toMatch(/claude|codex/i)
    // 2.1.3-beta.42 (#819): the box carries the switch and its counts; Choose sessions opens the list.
    expect(byTest('announce-side')!.textContent).toBe('All 3Local 2Remote 1')
    expect(byTest('announce-side-all')!.title).not.toMatch(/claude|codex/i)
    await click('announce-choose')
    expect(byTest('broadcast-chooser-title')!.textContent).toBe('Send announcement to')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    expect(listed()).toEqual(['s-1', 's-2', 's-3'])
    // Each line: the tab, its host badge, then its agent, last.
    const ssh = rows().find((r) => r.dataset.sessionId === 's-2')!
    const parts = Array.from(ssh.children).map((c) => c.getAttribute('data-testid'))
    expect(parts.indexOf('broadcast-choice-machine')).toBeLessThan(parts.indexOf('broadcast-choice-agent'))
    expect(parts[parts.length - 1]).toBe('broadcast-choice-agent')
    expect(rows().find((r) => r.dataset.sessionId === 's-3')!.lastElementChild!.textContent).toBe('Codex')
    await tickOnly(['s-1', 's-2', 's-3'])
    await click('broadcast-chooser-send')
    await act(async () => { await settle(); await settle() })
    expect(sentTo()).toEqual([
      { sessionId: 's-1', text: 'Stand-up in five minutes.\nBring the release notes.' },
      { sessionId: 's-2', text: 'Stand-up in five minutes.\nBring the release notes.' },
      { sessionId: 's-3', text: 'Stand-up in five minutes.\nBring the release notes.' },
    ])
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(note()).toBe('Sent to 3 sessions')
    expect(ANNOUNCE_DRAFT).toBe('')
  })

  it('Send in the box goes to every one of them at once, with no chooser', async () => {
    ANNOUNCE_DRAFT = 'Stand-up in five minutes.'
    render()
    await click('command-announce')
    await click('announce-send')
    await act(async () => { await settle(); await settle() })
    expect(chooser()).toBeNull()
    expect(sentTo().map((c) => c.sessionId)).toEqual(['s-1', 's-2', 's-3'])
    expect(note()).toBe('Sent to 3 sessions')
  })
})

describe('answering the chooser (#413)', () => {
  const ask = async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(chooser()).not.toBeNull()
  }

  it('Cancel sends nothing', async () => {
    await ask()
    await click('broadcast-chooser-cancel')
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(ptyWrite).not.toHaveBeenCalled()
  })

  it('Cancel with the list open sends nothing', async () => {
    await ask()
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    await click('broadcast-chooser-cancel')
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('Escape sends nothing, and an Enter after it sends nothing either', async () => {
    await ask()
    await key('Escape')
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    await key('Enter')
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('Escape with the list open sends nothing', async () => {
    await ask()
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    await key('Escape', tickBox('s-1'))
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('Enter is All', async () => {
    await ask()
    await key('Enter')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual(EVERY)
  })

  it('once the list is open, Enter is Send: it reaches only the ticked tabs', async () => {
    await ask()
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    await key('Enter', tickBox('s-1'))
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([{ sessionId: 's-1', text: 'review the open diff' }])
  })

  it('Enter sends once, even when a second Enter comes before the chooser has gone', async () => {
    await ask()
    await act(async () => {
      for (let i = 0; i < 2; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await settle()
    })
    await key('Enter')
    expect(sentTo()).toEqual(EVERY)
  })

  it('a held Enter\'s repeat answers nothing; the next fresh Enter sends once to each tab', async () => {
    // Holding Enter on a chip opens the chooser on the first keydown; the
    // key's auto-repeats reach it before the user has read it.
    await ask()
    await key('Enter', document.body, { repeat: true })
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(chooser()).not.toBeNull()
    await key('Enter')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual(EVERY)
  })

  it('a held Enter\'s repeat answers nothing with the list open either', async () => {
    await ask()
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    await key('Enter', tickBox('s-1'), { repeat: true })
    expect(chooser()).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('an Enter on the chooser\'s own focused Cancel is left to that button: it does not send', async () => {
    await ask()
    const cancel = byTest('broadcast-chooser-cancel')!
    cancel.focus()
    await key('Enter', cancel)
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('a session that ends while the chooser is up is not sent to, by All or by a pick', async () => {
    await ask()
    // s-2 ends while the chooser is up; the chooser has not redrawn yet.
    SESSIONS = OPEN.map((s) => (s.id === 's-2' ? { ...s, ptyExited: true } : s))
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([
      { sessionId: 's-1', text: 'review the open diff' },
      { sessionId: 's-3', text: 'review the open diff' },
    ])

    submitPrompt.mockClear()
    SESSIONS = OPEN
    await press('Review all')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-2', 's-3'])
    SESSIONS = OPEN.map((s) => (s.id === 's-3' ? { ...s, ptyExited: true } : s))
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([{ sessionId: 's-2', text: 'review the open diff' }])
  })

  it('a session that ends while the chooser is up leaves its list when the chooser redraws, and All counts what is left', async () => {
    await ask()
    SESSIONS = OPEN.map((s) => (s.id === 's-2' ? { ...s, ptyExited: true } : s))
    render()
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    await click('broadcast-chooser-choose')
    expect(listed()).toEqual(['s-1', 's-3'])
  })

  // 2.1.3-beta.33 (lane V1, finding 13): every listed session
  // ended: the chooser says the state, the tab toast's words, no sentence.
  it('every session it listed ended: it says No open agent session, and All and Choose sessions are off', async () => {
    await ask()
    SESSIONS = OPEN.map((s) => ({ ...s, ptyExited: true }))
    render()
    expect(byTest('broadcast-chooser-body')!.textContent).toBe('No open agent session')
    expect(byTest('broadcast-side')).toBeNull()
    expect(chooser()!.textContent).not.toContain('to send to.')
    expect((byTest('broadcast-chooser-send') as HTMLButtonElement).disabled).toBe(true)
    expect((byTest('broadcast-chooser-choose') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('a Global button without the option (#399)', () => {
  it('still reaches only its own tab on a plain press, without asking', async () => {
    COMMANDS = [PLAIN]
    render()
    await press('Resume')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([{ sessionId: 's-1', text: 'resume from the handoff' }])
    expect(note()).toBeUndefined()
  })

  it('a Shift+click on it is a broadcast press: the same chooser, and All reaches every open agent tab once', async () => {
    COMMANDS = [PLAIN]
    render()
    await press('Resume', { shiftKey: true })
    expect(byTest('broadcast-chooser-title')!.textContent).toBe('Send "Resume" to')
    expect(submitPrompt).not.toHaveBeenCalled()
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([
      { sessionId: 's-1', text: 'resume from the handoff' },
      { sessionId: 's-2', text: 'resume from the handoff' },
      { sessionId: 's-3', text: 'resume from the handoff' },
    ])
    expect(note()).toBe('Sent to 3 sessions')
  })

  it.each([
    ['a prompt with arguments', { ...PLAIN, defaultArgs: ['--verbose'] }, [{ sessionId: 's-1', text: 'resume from the handoff --verbose' }]],
    ['a Session prompt', { ...PLAIN, scope: 'config', configId: 'cfg' }, [{ sessionId: 's-1', text: 'resume from the handoff' }]],
  ])('Shift+click on %s is a plain press of its own tab', async (_name, cmd, sent) => {
    COMMANDS = [cmd]
    render()
    await press('Resume', { shiftKey: true })
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual(sent)
  })

  it('Shift+click on a shell-line button types into its own tab\'s shell only', async () => {
    COMMANDS = [{ id: 'sh1', label: 'Run tests', prompt: 'npm test', scope: 'global', kind: 'shell', target: 'partner' }]
    render()
    await press('Run tests', { shiftKey: true })
    expect(chooser()).toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(ptyWrite.mock.calls).toEqual([['s-1-partner', 'npm test\r']])
  })
})

describe('the pill on a broadcast button (#399: "somehting subtle")', () => {
  const pillOn = (el: Element) => el.querySelector('[data-testid="command-broadcast-pill"]')

  it('shows on a button with the option on, saying what it means to a tooltip and a screen reader', () => {
    COMMANDS = [BROADCAST]
    render()
    const pill = pillOn(chip('Review all'))!
    expect(pill).not.toBeNull()
    expect(pill.getAttribute('aria-label')).toBe('Sends to every open session, or the ones you pick')
    expect(pill.getAttribute('title')).toBe('Sends to every open session, or the ones you pick')
    expect(pill.getAttribute('role')).toBe('img')
    // Drawn, not typed: an SVG mark and a tiny word.
    expect(pill.querySelector('svg')).not.toBeNull()
    expect(pill.textContent).toBe('all')
  })

  it.each([
    ['local', 'Sends to every open session on this computer, or the ones you pick'],
    ['remote', 'Sends to every open session on another machine, or the ones you pick'],
  ] as const)('2.1.3-beta.42 (#819): a button saved for %s says so, never "all"', (side, words) => {
    COMMANDS = [{ ...BROADCAST, broadcastTo: side }]
    render()
    const pill = pillOn(chip('Review all'))!
    expect(pill.textContent).toBe(side)
    expect(pill.getAttribute('aria-label')).toBe(words)
    expect(pill.getAttribute('title')).toBe(words)
  })

  it('a side that is none of ours reads as all, in the pill too', () => {
    COMMANDS = [{ ...BROADCAST, broadcastTo: 'both' }]
    render()
    expect(pillOn(chip('Review all'))!.textContent).toBe('all')
  })

  it.each([
    ['without the option', PLAIN, 'Resume'],
    ['with the option but not a simple prompt (it has arguments)', { ...BROADCAST, defaultArgs: ['--strict'] }, 'Review all'],
  ])('does not show %s', (_name, cmd, label) => {
    COMMANDS = [cmd]
    render()
    expect(pillOn(chip(label))).toBeNull()
  })

  it('shows on the button\'s row in its band\'s overflow list too, and only there', () => {
    const caps = sessionCapabilities(OPEN[0] as never)
    const cmds = [BROADCAST, PLAIN] as never[]
    act(() => {
      root.render(React.createElement(BandOverflow, {
        plan: planBand('global', cmds, [], caps), folded: cmds, caps, anchor: new DOMRect(0, 0, 1, 1),
        onRun: vi.fn(), onContextMenu: vi.fn(), onManage: vi.fn(), onClose: vi.fn(),
      }))
    })
    const row = (id: string) => container.querySelector(`[data-testid="command-overflow-item"][data-command-id="${id}"]`)!
    expect(pillOn(row('b1'))).not.toBeNull()
    expect(pillOn(row('p1'))).toBeNull()
  })
})

describe('making a broadcast button Session-only says the option ends (#399)', () => {
  it('the scope confirmation names it for a button with the option, and not for one without', async () => {
    for (const [cmd, says] of [[BROADCAST, true], [PLAIN, false]] as const) {
      COMMANDS = [cmd]
      render()
      // Alt+Shift+Arrow moves a chip to the other band, through the same confirmation as a drop.
      await act(async () => { chip(cmd.label).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, shiftKey: true, bubbles: true, cancelable: true })); await settle() })
      const body = container.querySelector('[data-testid="confirm-scope-body"]')!.textContent
      expect(body.includes('It also stops sending to every open session.')).toBe(says)
      await act(async () => { container.querySelector<HTMLElement>('[data-testid="confirm-scope-cancel"]')!.click(); await settle() })
    }
  })
})

// 2.1.3-beta.42 (lane ASKS41, #819): a broadcast goes to all, local or remote
// sessions. The chooser's switch (All, Local, Remote, each with the number it
// covers now), a button's saved side, and the side filtered again at the press.
describe('the chooser\'s switch: All, Local, Remote (#819)', () => {
  /** The three tabs of OPEN (two here, one over SSH) and a second remote one. */
  const FOUR = [
    ...OPEN,
    { id: 's-4', label: 'edge', workingDirectory: '/', color: '#89b4fa', sessionType: 'ssh', model: '', provider: 'codex', sshConfig: { host: 'edge-host', port: 22, username: 'u', remotePath: '/' } },
  ]
  const REMOTE_BTN = { ...BROADCAST, broadcastTo: 'remote' }
  const LOCAL_BTN = { ...BROADCAST, broadcastTo: 'local' }
  const seg = (side: string) => byTest(`broadcast-side-${side}`) as HTMLButtonElement
  const lit = () => ['all', 'local', 'remote'].filter((s) => seg(s).getAttribute('aria-checked') === 'true')
  const pick = async (side: string) => click(`broadcast-side-${side}`)
  const text = (id: string) => ({ sessionId: id, text: 'review the open diff' })

  it('is a radio group of All, Local, Remote in that order, each with the number of sessions it covers, above the buttons', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    const group = byTest('broadcast-side')!
    expect(group.getAttribute('role')).toBe('radiogroup')
    expect(Array.from(group.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All 3', 'Local 2', 'Remote 1'])
    expect(lit()).toEqual(['all'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    // The switch is above the buttons of the card.
    const card = chooser()!
    expect(group.compareDocumentPosition(byTest('broadcast-chooser-send')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card.textContent).not.toMatch(/\.\s|sentence/)
  })

  it('the segments are real buttons the keyboard reaches: a visible focus ring, and the arrow keys move between them', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    for (const s of ['all', 'local', 'remote']) expect(seg(s).className).toContain('focus-ring')
    expect(seg('all').tabIndex).toBe(0)
    expect(seg('local').tabIndex).toBe(-1)
    seg('all').focus()
    await act(async () => { seg('all').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await settle() })
    expect(lit()).toEqual(['local'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
  })

  it('a button with no saved side opens on All; Send reaches every session', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(lit()).toEqual(['all'])
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual(EVERY)
  })

  it('a button saved for Local opens on Local with Send (2), and reaches the two local tabs only', async () => {
    COMMANDS = [LOCAL_BTN]
    render()
    await press('Review all')
    expect(lit()).toEqual(['local'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-1'), text('s-3')])
    expect(note()).toBe('Sent to 2 sessions')
  })

  it('a button saved for Remote opens on Remote and reaches the SSH tab only', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    expect(lit()).toEqual(['remote'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (1)')
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-2')])
    expect(note()).toBe('Sent to 1 session')
  })

  it('Enter answers the primary button of the side chosen', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    await key('Enter')
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([text('s-2')])
  })

  it('a held Enter answers nothing, on any side', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    await key('Enter', document.body, { repeat: true })
    expect(chooser()).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  // Review finding 1 (MAJOR): a click or an arrow key on a segment leaves the
  // focus on it, and a segment is a button, so the card's "a focused button
  // answers its own Enter" left Enter with nothing to do after a side was
  // picked: it pressed the same segment again. Pick, then Enter, is the natural
  // order; Enter on a segment of the switch answers the primary button, as the
  // owner's Enter does anywhere else in the card. Space and the arrow keys still
  // pick. Red on e00b4b826, where none of these sent.
  const pressOn = async (el: Element, k: string, init: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
    await act(async () => { el.dispatchEvent(ev); await settle() })
    return ev
  }
  const enterOn = (el: Element, init: KeyboardEventInit = {}) => pressOn(el, 'Enter', init)

  it('Enter with the focus on the segment just clicked sends to that side, and the browser is kept from pressing the segment again', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await pick('local')
    // A real click leaves the focus on the segment; jsdom's does not.
    seg('local').focus()
    expect(document.activeElement).toBe(seg('local'))
    const ev = await enterOn(document.activeElement!)
    expect(ev.defaultPrevented).toBe(true)
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([text('s-1'), text('s-3')])
  })

  it('Enter after an arrow key moved the switch (the focus follows it) sends to the side it moved to', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    seg('all').focus()
    await key('ArrowRight', seg('all'))
    await key('ArrowRight', seg('local'))
    expect(lit()).toEqual(['remote'])
    expect(document.activeElement).toBe(seg('remote'))
    await enterOn(document.activeElement!)
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([text('s-2')])
  })

  it('Enter on a segment with the list open is Send: it reaches only the ticked sessions of that side', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await pick('local')
    await click('broadcast-chooser-choose')
    await tickOnly(['s-1'])
    seg('local').focus()
    await enterOn(seg('local'))
    expect(chooser()).toBeNull()
    expect(sentTo()).toEqual([text('s-1')])
  })

  it('a held Enter on a segment answers nothing; the next fresh Enter sends once', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await pick('remote')
    seg('remote').focus()
    const held = await enterOn(seg('remote'), { repeat: true })
    expect(held.defaultPrevented).toBe(true)
    expect(chooser()).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    await enterOn(seg('remote'))
    expect(sentTo()).toEqual([text('s-2')])
  })

  it('Enter on a segment never widens: a side asked for with no session stays Send off, the focus on a segment that is on', async () => {
    SESSIONS = OPEN.filter((s) => s.id !== 's-2')
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    expect(lit()).toEqual(['remote'])
    seg('all').focus()
    await enterOn(seg('all'))
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(chooser()).not.toBeNull()
    expect(lit()).toEqual(['remote'])
  })

  it('Space on a segment is left to the segment (it picks the side), and Enter on the card\'s own Cancel is still left to that button', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    seg('local').focus()
    const space = await pressOn(seg('local'), ' ')
    expect(space.defaultPrevented).toBe(false)
    expect(submitPrompt).not.toHaveBeenCalled()
    const cancel = byTest('broadcast-chooser-cancel')!
    const onCancel = await enterOn(cancel)
    expect(onCancel.defaultPrevented).toBe(false)
    expect(submitPrompt).not.toHaveBeenCalled()
  })

  it('changing the switch is for this press only: the button is never written, and the next press opens on its saved side again', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    await pick('all')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (3)')
    await pick('local')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-1'), text('s-3')])
    for (const f of Object.values(commandWrites)) expect(f).not.toHaveBeenCalled()
    submitPrompt.mockClear()
    await press('Review all')
    expect(lit()).toEqual(['remote'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (1)')
  })

  it('cancelling after a change leaves the button as it was and sends nothing', async () => {
    COMMANDS = [LOCAL_BTN]
    render()
    await press('Review all')
    await pick('remote')
    await click('broadcast-chooser-cancel')
    expect(submitPrompt).not.toHaveBeenCalled()
    for (const f of Object.values(commandWrites)) expect(f).not.toHaveBeenCalled()
    await press('Review all')
    expect(lit()).toEqual(['local'])
  })

  it('Choose sessions opens the list of the side chosen, each ticked; Send counts the ticked ones of that side', async () => {
    SESSIONS = FOUR
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    expect(Array.from(byTest('broadcast-side')!.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All 4', 'Local 2', 'Remote 2'])
    await click('broadcast-chooser-choose')
    expect(listed()).toEqual(['s-2', 's-4'])
    expect(ticked()).toEqual(['s-2', 's-4'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
    await tickOnly(['s-4'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (1)')
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-4')])
  })

  it('changing the switch while the list is open shows that side\'s list and keeps what was unticked', async () => {
    SESSIONS = FOUR
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    expect(listed()).toEqual(['s-1', 's-2', 's-3', 's-4'])
    await act(async () => { tickBox('s-1').click(); tickBox('s-4').click(); await settle() })
    expect(ticked()).toEqual(['s-2', 's-3'])
    await pick('remote')
    expect(listed()).toEqual(['s-2', 's-4'])
    expect(ticked()).toEqual(['s-2'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (1)')
    await pick('local')
    expect(listed()).toEqual(['s-1', 's-3'])
    expect(ticked()).toEqual(['s-3'])
    await pick('all')
    expect(listed()).toEqual(['s-1', 's-2', 's-3', 's-4'])
    expect(ticked()).toEqual(['s-2', 's-3'])
    await pick('local')
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-3')])
  })

  it('a side with no session is off; the others stay on', async () => {
    SESSIONS = OPEN.filter((s) => s.id !== 's-2')
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(Array.from(byTest('broadcast-side')!.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All 2', 'Local 2', 'Remote 0'])
    expect(seg('remote').disabled).toBe(true)
    expect(seg('all').disabled).toBe(false)
    expect(seg('local').disabled).toBe(false)
    // Off: a press on it changes nothing.
    await pick('remote')
    expect(lit()).toEqual(['all'])
  })

  it('a button saved for Remote with no remote session open opens on Remote with Send off: it never falls back to all', async () => {
    SESSIONS = OPEN.filter((s) => s.id !== 's-2')
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    expect(chooser()).not.toBeNull()
    expect(lit()).toEqual(['remote'])
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (0)')
    expect((byTest('broadcast-chooser-send') as HTMLButtonElement).disabled).toBe(true)
    expect((byTest('broadcast-chooser-choose') as HTMLButtonElement).disabled).toBe(true)
    expect(byTest('broadcast-chooser-body')!.textContent).toContain('No remote session')
    await click('broadcast-chooser-send')
    await key('Enter')
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(chooser()).not.toBeNull()
    // The way out is the user's: pick All, and it sends to all.
    await pick('all')
    expect(byTest('broadcast-chooser-send')!.textContent).toBe('Send (2)')
  })

  it('a saved side that has a session still draws the other sides to pick from, and none of them is lit by the saved side', async () => {
    SESSIONS = OPEN.filter((s) => s.id !== 's-2')
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    // The group still has a way in for the keyboard: the lit segment is off, so the first one that is on takes the tab stop.
    expect(seg('remote').tabIndex).toBe(-1)
    expect(seg('all').tabIndex).toBe(0)
  })

  it('an arrow key from a lit segment that is off goes to the first or the last one that is on', async () => {
    SESSIONS = OPEN.filter((s) => s.id !== 's-2')
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    const arrow = async (k: string) => act(async () => { byTest('broadcast-side')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await settle() })
    await arrow('ArrowRight')
    expect(lit()).toEqual(['all'])
    await pick('remote')
    expect(lit()).toEqual(['all'])
  })

  it('the counts follow the sessions while the chooser is up: one that ends drops out of its side and of All', async () => {
    SESSIONS = FOUR
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    SESSIONS = FOUR.map((s) => (s.id === 's-4' ? { ...s, ptyExited: true } : s))
    render()
    expect(Array.from(byTest('broadcast-side')!.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All 3', 'Local 2', 'Remote 1'])
    // A tab opened since is not added: All answers what the chooser showed.
    SESSIONS = [...SESSIONS, { id: 's-5', label: 'late', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: 'sonnet' }]
    render()
    expect(seg('all').textContent).toBe('All 3')
  })

  it('NEVER WIDER: when the last session of the side ends while the chooser is up, Send goes to nobody, not to all', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    SESSIONS = OPEN.map((s) => (s.id === 's-2' ? { ...s, ptyExited: true } : s))
    await click('broadcast-chooser-send')
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(note()).toBe('No open agent session')
  })

  it('a session that changed side between the choice and the press gets nothing on the side it left', async () => {
    COMMANDS = [REMOTE_BTN]
    render()
    await press('Review all')
    // s-2 is a local tab by the press (the chooser has not redrawn), and s-3 became remote.
    SESSIONS = OPEN.map((s) => (s.id === 's-2' ? { ...s, sessionType: 'local', sshConfig: undefined } : s.id === 's-3' ? { ...s, sessionType: 'ssh', sshConfig: { host: 'other', port: 22, username: 'u', remotePath: '/' } } : s))
    await click('broadcast-chooser-send')
    // The chooser showed s-2 on Remote: it left the side, so it gets nothing. s-3 was not on the side when the chooser showed
    // it, so it is not added by a change of side either: the answer is what the chooser showed, read again.
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(note()).toBe('No open agent session')
  })

  it('a pick on Local never reaches a session that is remote at the press, nor the other way', async () => {
    COMMANDS = [LOCAL_BTN]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    SESSIONS = OPEN.map((s) => (s.id === 's-1' ? { ...s, sessionType: 'ssh', sshConfig: { host: 'other', port: 22, username: 'u', remotePath: '/' } } : s))
    await click('broadcast-chooser-send')
    expect(sentTo()).toEqual([text('s-3')])
  })

  it('a Shift+click on a button with no option opens on All; on a broadcast button saved for Remote it opens on Remote', async () => {
    COMMANDS = [PLAIN, { ...REMOTE_BTN, id: 'b2', label: 'Ping remote' }]
    render()
    await press('Resume', { shiftKey: true })
    expect(lit()).toEqual(['all'])
    await click('broadcast-chooser-cancel')
    await press('Ping remote', { shiftKey: true })
    expect(lit()).toEqual(['remote'])
  })

  it('a record that names a side it should not (the option off) opens on All', async () => {
    COMMANDS = [{ ...PLAIN, broadcastTo: 'remote' }]
    render()
    await press('Resume', { shiftKey: true })
    expect(lit()).toEqual(['all'])
  })

  it('a remote row names its machine by the name the user gave it, not its address', async () => {
    useHostAccountsStore.setState({ machines: [{ did: 'd1', name: 'Build box (u@build-box:22)', target: 'u@build-box:22', label: 'Build box' }] as never })
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-choose')
    const badge = (id: string) => container.querySelector(`[data-testid="broadcast-choice"][data-session-id="${id}"] [data-testid="broadcast-choice-machine"]`)?.textContent ?? null
    expect(badge('s-2')).toBe('Build box')
    expect(badge('s-1')).toBeNull()
    expect(chooser()!.textContent).not.toContain('build-box')
  })

  it('what a session receives, and how, is the same on both sides: one text through the same prompt path', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    await click('broadcast-chooser-send')
    const sent = sentTo()
    expect(new Set(sent.map((c) => c.text))).toEqual(new Set(['review the open diff']))
    expect(Object.keys(sent[0]).sort()).toEqual(Object.keys(sent[1]).sort())
    expect(ptyWrite).not.toHaveBeenCalled()
  })
})

// The switch's contrast and focus ring, in both themes, read off the stylesheet
// the app ships: its words (muted on the track, primary on the lit segment) are
// 4.5:1 or more, and its focus ring is 3:1 or more against the track and the
// lit segment (WCAG 1.4.3 and 1.4.11).
describe('the switch is legible and shows its focus in both themes (#819)', () => {
  const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
  const lightAt = css.indexOf('[data-theme="light"] {')
  const blocks = { dark: css.slice(css.indexOf(':root {'), lightAt), light: css.slice(lightAt, css.indexOf('\n}\n', lightAt)) }
  const hex = (theme: 'dark' | 'light', name: string): [number, number, number] => {
    const m = new RegExp(`--${name}:\\s*#([0-9a-fA-F]{6})\\s*;`).exec(blocks[theme])
    expect(m, `--${name} is a hex colour in the ${theme} theme`).not.toBeNull()
    const n = parseInt(m![1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const lum = ([r, g, b]: number[]) => {
    const f = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const rule = (selector: string): string => {
    const at = css.indexOf(`\n${selector} {`)
    expect(at, `${selector} is in styles.css`).toBeGreaterThan(-1)
    return css.slice(at, css.indexOf('}', at))
  }

  it.each(['dark', 'light'] as const)('%s: the words and the focus ring clear their grounds', (theme) => {
    const muted = hex(theme, 'text-muted'), primary = hex(theme, 'text-primary'), track = hex(theme, 'surface-sunken'), lit = hex(theme, 'surface-raised'), accent = hex(theme, 'accent')
    expect(ratio(muted, track), 'a segment at rest').toBeGreaterThanOrEqual(4.5)
    expect(ratio(primary, lit), 'the lit segment').toBeGreaterThanOrEqual(4.5)
    expect(ratio(accent, track), 'the ring on the track').toBeGreaterThanOrEqual(3)
    expect(ratio(accent, lit), 'the ring on the lit segment').toBeGreaterThanOrEqual(3)
  })

  it('the stylesheet gives the switch exactly those tokens and a full-strength inset accent ring', () => {
    expect(rule('.cb-kind')).toContain('background: var(--surface-sunken)')
    expect(rule('.cb-kind::before')).toContain('background: var(--surface-raised)')
    expect(rule('.cb-seg')).toContain('color: var(--text-muted)')
    expect(css).toContain('.cb-seg:hover:not(:disabled), .cb-seg[aria-checked="true"] { color: var(--text-primary); }')
    expect(rule('.bc-side .cb-seg:focus-visible, .cb-kind--row .cb-seg:focus-visible')).toMatch(/outline: 2px solid var\(--accent\);\s*outline-offset: -2px;\s*box-shadow: none/)
  })

  it('the button dialog\'s row switch is the same switch, smaller, with the same inset full-strength ring', () => {
    // It is KindSwitch (compact): the track, the lit segment and the words are the ones above, drawn smaller.
    expect(rule('.cb-kind--row')).toContain('height: 22px')
    expect(rule('.cb-kind--row .cb-seg')).not.toMatch(/color:|background:/)
  })

  it('the chooser puts its switch under that rule', async () => {
    COMMANDS = [BROADCAST]
    render()
    await press('Review all')
    expect(byTest('broadcast-side')!.closest('.bc-side')).not.toBeNull()
  })
})

// 2.1.3-beta.42 (#853): a text that waits for a session's turn to end.
describe('a text that waits for a session\'s turn to end', () => {
  /** s-3 (Codex) says it waits, and answers when `go` is called. */
  const waitingCodex = () => {
    let go: (r: unknown) => void = () => {}
    submitPrompt.mockImplementation(async (args: { sessionId: string }, ...more: unknown[]) => {
      if (args.sessionId !== 's-3') return { outcome: 'sent' }
      ;(more[0] as (() => void) | undefined)?.()
      return new Promise((resolve) => { go = resolve })
    })
    return (result: unknown) => act(async () => { go(result); await settle() })
  }
  afterEach(() => {
    submitPrompt.mockImplementation(async ({ sessionId }: { sessionId: string; text: string }) => ANSWERS[sessionId] ?? { outcome: 'sent' })
  })

  it('a broadcast says what the others did at once, and the whole count once the waiting one has gone', async () => {
    COMMANDS = [BROADCAST]
    const go = waitingCodex()
    render()
    await press('Review all')
    await click('broadcast-chooser-send')
    expect(usePasteHintStore.getState().notices['s-1']).toMatchObject({ text: 'Waiting for Codex', hint: ['2 sent'], tone: 'info', ms: null })
    await go({ outcome: 'sent' })
    expect(note()).toBe('Sent to 3 sessions')
  })

  it('a waiting one that ends before its turn does is counted not delivered', async () => {
    COMMANDS = [BROADCAST]
    const go = waitingCodex()
    render()
    await press('Review all')
    await click('broadcast-chooser-send')
    await go({ outcome: 'not-sent', reason: 'session-gone' })
    expect(note()).toBe('Not delivered to cx work')
  })

  /** s-3's first send waits and `go` answers it; every other send answers from ANSWERS. */
  const waitingFirst = () => {
    let go: (r: unknown) => void = () => {}
    let asked = 0
    submitPrompt.mockImplementation(async (args: { sessionId: string }, ...more: unknown[]) => {
      if (args.sessionId !== 's-3' || asked++ > 0) return ANSWERS[args.sessionId] ?? { outcome: 'sent' }
      ;(more[0] as (() => void) | undefined)?.()
      return new Promise((resolve) => { go = resolve })
    })
    return (result: unknown) => act(async () => { go(result); await settle() })
  }
  const toast = () => usePasteHintStore.getState().notices['s-1']
  const sendToAll = async () => { await press('Review all'); await click('broadcast-chooser-send') }
  const sendAgain = async () => { await act(async () => { toast()!.action!.run(); await settle(); await settle() }) }

  it('one record per broadcast: a miss sent again, then the waiting one going, is offered once and ends with no miss', async () => {
    COMMANDS = [BROADCAST]
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'prompt-on-screen' } }
    const go = waitingFirst()
    render()
    await sendToAll()
    expect(toast()).toMatchObject({ text: 'Not delivered to remote', hint: ['1 question on screen, 1 waiting'] })
    ANSWERS = {}
    await sendAgain()
    expect(toast()).toMatchObject({ text: 'Waiting for Codex', hint: ['2 sent'] })
    expect(toast()!.action).toBeUndefined()
    await go({ outcome: 'sent' })
    expect(toast()).toMatchObject({ text: 'Sent to 3 sessions', tone: 'ok' })
    expect(toast()!.action).toBeUndefined()
    expect(usePasteHintStore.getState().held['s-1']).toBeUndefined()
  })

  it('Send again that misses as before says so again, also when its toast was dismissed while the send was under way', async () => {
    COMMANDS = [BROADCAST]
    let go: (r: unknown) => void = () => {}
    let asked = 0
    submitPrompt.mockImplementation(async (args: { sessionId: string }) => {
      if (args.sessionId !== 's-3') return { outcome: 'sent' }
      if (asked++ === 0) return { outcome: 'not-sent', reason: 'busy-timeout' }
      return new Promise((resolve) => { go = resolve })
    })
    render()
    await sendToAll()
    expect(toast()).toMatchObject({ text: 'Not delivered to cx work', hint: ['1 busy'] })
    await sendAgain()
    act(() => { usePasteHintStore.getState().dismiss('s-1', toast()!.key) })
    expect(toast()).toBeUndefined()
    await act(async () => { go({ outcome: 'not-sent', reason: 'busy-timeout' }); await settle() })
    expect(toast()).toMatchObject({ text: 'Not delivered to cx work', hint: ['1 busy'] })
    expect(toast()!.action!.label).toBe('Send again')
  })

  it('an older broadcast\'s late miss waits behind a newer one\'s toast: both offers stay', async () => {
    COMMANDS = [BROADCAST]
    const go = waitingFirst()
    render()
    await sendToAll()
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    await sendToAll()
    const newer = toast()!
    expect(newer).toMatchObject({ text: 'Not delivered to remote', hint: ['1 busy'] })
    await go({ outcome: 'not-sent', reason: 'busy-timeout', why: 'working' })
    expect(toast()!.key).toBe(newer.key)
    act(() => { usePasteHintStore.getState().dismiss('s-1', newer.key) })
    expect(toast()).toMatchObject({ text: 'Not delivered to cx work', hint: ['1 working'], tone: 'needs' })
    // It is held as any notice that waits for an answer is: a timed note over it gives way to it again.
    expect(usePasteHintStore.getState().held['s-1']?.key).toBe(toast()!.key)
    submitPrompt.mockClear()
    ANSWERS = {}
    await sendAgain()
    expect(sentTo()).toEqual([{ sessionId: 's-3', text: 'review the open diff' }])
  })

  it('an older broadcast\'s late miss stays behind a newer one\'s toast that a timed note covered', async () => {
    COMMANDS = [BROADCAST]
    const go = waitingFirst()
    render()
    await sendToAll()
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    await sendToAll()
    const newer = toast()!
    act(() => { usePasteHintStore.getState().show('s-1', 'Pasted') })
    await go({ outcome: 'not-sent', reason: 'busy-timeout', why: 'working' })
    // The timed note goes: the newer one's toast is back, and the older one's comes after it.
    act(() => { usePasteHintStore.getState().clear('s-1') })
    expect(toast()!.key).toBe(newer.key)
    act(() => { usePasteHintStore.getState().dismiss('s-1', newer.key) })
    expect(toast()).toMatchObject({ text: 'Not delivered to cx work', hint: ['1 working'] })
  })

  it('an older broadcast\'s late count with no miss says nothing after a newer one', async () => {
    COMMANDS = [BROADCAST]
    const go = waitingFirst()
    render()
    await sendToAll()
    await sendToAll()
    const newer = toast()!
    expect(newer.text).toBe('Sent to 3 sessions')
    await go({ outcome: 'sent' })
    expect(toast()!.key).toBe(newer.key)
    expect(usePasteHintStore.getState().held['s-1']).toBeUndefined()
  })

  it('a prompt button on the waiting tab says it waits, then that the prompt was sent', async () => {
    COMMANDS = [PLAIN]
    const go = waitingCodex()
    render({ sessionId: 's-3', parentSessionId: 's-3', partnerSessionId: 's-3-partner' })
    await press('Resume')
    expect(usePasteHintStore.getState().notices['s-3']).toMatchObject({ text: 'Waiting for Codex', tone: 'info', ms: null })
    await go({ outcome: 'sent' })
    expect(usePasteHintStore.getState().hints['s-3']).toBe('Prompt sent')
  })

  // "Type it only": the text stands at the prompt, so nothing says it was sent.
  it('a prompt button that waited and was typed only takes the waiting words away and says nothing was sent', async () => {
    COMMANDS = [PLAIN]
    const go = waitingCodex()
    render({ sessionId: 's-3', parentSessionId: 's-3', partnerSessionId: 's-3-partner' })
    await press('Resume')
    expect(usePasteHintStore.getState().notices['s-3']).toMatchObject({ text: 'Waiting for Codex' })
    await go({ outcome: 'typed' })
    expect(usePasteHintStore.getState().notices['s-3']).toBeUndefined()
    expect(usePasteHintStore.getState().hints['s-3']).toBeUndefined()
  })

  it.each([
    ['working', 'Not sent: Codex is working'],
    ['text-at-prompt', 'Text at the prompt: send or clear it'],
    ['starting', 'Codex is still starting'],
    ['no-prompt', 'Not sent: no prompt on screen'],
    ['list', 'A list is open: close it first'],
  ])('a prompt not sent for %s says so, and can be sent again', async (why, words) => {
    COMMANDS = [PLAIN]
    ANSWERS = { 's-3': { outcome: 'not-sent', reason: 'busy-timeout', why } }
    render({ sessionId: 's-3', parentSessionId: 's-3', partnerSessionId: 's-3-partner' })
    await press('Resume')
    expect(usePasteHintStore.getState().notices['s-3']).toMatchObject({ text: words, tone: 'needs' })
    expect(usePasteHintStore.getState().notices['s-3']!.action!.label).toBe('Send again')
  })
})

// #880: a broadcast told its misses only in the tab it was pressed in, after the
// last session had answered. Whoever looked at the tab that got nothing saw
// nothing there. Each such tab now says it as a single press does.
describe('a session that got nothing says so in its own tab (#880)', () => {
  const at = (id: string) => usePasteHintStore.getState().notices[id]
  const sendToAll = async () => { await press('Review all'); await click('broadcast-chooser-send') }
  const pressAction = async (id: string) => { await act(async () => { at(id)!.action!.run(); await settle(); await settle() }) }
  afterEach(() => {
    vi.useRealTimers()
    submitPrompt.mockImplementation(async ({ sessionId }: { sessionId: string; text: string }) => ANSWERS[sessionId] ?? { outcome: 'sent' })
  })

  it('in the words of a single press, with Send again for that session alone, which the first tab then counts', async () => {
    COMMANDS = [BROADCAST]
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'prompt-on-screen' } }
    render()
    await sendToAll()
    expect(at('s-2')).toMatchObject({ text: 'A question is open: answer it first', tone: 'needs', ms: null, copy: 'review the open diff' })
    expect(at('s-2')!.action!.label).toBe('Send again')
    expect(at('s-3')).toBeUndefined()
    expect(at('s-1')).toMatchObject({ text: 'Not delivered to remote' })
    ANSWERS = {}
    submitPrompt.mockClear()
    await pressAction('s-2')
    expect(sentTo()).toEqual([{ sessionId: 's-2', text: 'review the open diff' }])
    expect(at('s-2')).toMatchObject({ text: 'Prompt sent', tone: 'ok' })
    expect(at('s-1')).toMatchObject({ text: 'Sent to 3 sessions' })
    expect(focusEvents.at(-1)).toEqual({ sessionId: 's-2' })
  })

  it('Send again from the first tab clears what each missed tab says', async () => {
    COMMANDS = [BROADCAST]
    ANSWERS = { 's-2': { outcome: 'not-sent', reason: 'busy-timeout' } }
    render()
    await sendToAll()
    expect(at('s-2')).toMatchObject({ text: 'Not sent: session busy' })
    ANSWERS = {}
    await pressAction('s-1')
    expect(at('s-2')).toMatchObject({ text: 'Prompt sent' })
    expect(at('s-1')).toMatchObject({ text: 'Sent to 3 sessions' })
  })

  it('the pressed tab keeps its count alone; a miss nothing can change offers no Send again', async () => {
    COMMANDS = [BROADCAST]
    ANSWERS = { 's-1': { outcome: 'not-sent', reason: 'prompt-on-screen' }, 's-2': { outcome: 'not-sent', reason: 'refused-text' } }
    render()
    await sendToAll()
    expect(at('s-1')).toMatchObject({ text: 'Not delivered to 2 sessions' })
    expect(at('s-2')).toMatchObject({ text: 'Not sent: text refused', tone: 'needs' })
    expect(at('s-2')!.action).toBeUndefined()
  })

  it('a session whose text waits says so in its own tab, then that it went', async () => {
    COMMANDS = [BROADCAST]
    let go: (r: unknown) => void = () => {}
    submitPrompt.mockImplementation(async (args: { sessionId: string }, ...more: unknown[]) => {
      if (args.sessionId !== 's-3') return { outcome: 'sent' }
      ;(more[0] as (() => void) | undefined)?.()
      return new Promise((resolve) => { go = resolve })
    })
    render()
    await sendToAll()
    expect(at('s-3')).toMatchObject({ text: 'Waiting for Codex', ms: null })
    await act(async () => { go({ outcome: 'sent' }); await settle() })
    expect(at('s-3')).toMatchObject({ text: 'Prompt sent' })
  })

  it('one of seven misses, another tab opened and closed in between: the first tab still says so long after', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    COMMANDS = [BROADCAST]
    const extra = ['s-4', 's-5', 's-6', 's-7'].map((id) => ({ ...OPEN[0], id, label: id }))
    SESSIONS = [...OPEN.slice(0, 3), ...extra]
    ANSWERS = { 's-5': { outcome: 'not-sent', reason: 'refused-text' } }
    render()
    await sendToAll()
    expect(at('s-1')).toMatchObject({ text: 'Not delivered to s-5' })
    SESSIONS = [...SESSIONS, { ...OPEN[0], id: 's-8' }]
    render()
    SESSIONS = SESSIONS.slice(0, -1)
    render()
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(at('s-1')).toMatchObject({ text: 'Not delivered to s-5' })
    expect(at('s-5')).toMatchObject({ text: 'Not sent: text refused' })
  })
})
