// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D11, place 1 of 3): a page button, and the page watch of a command, do not take an address of this
 * computer's own for a tab on ANOTHER machine.
 *
 * A page button opens its address in the app's browser pane, and a command with a page to watch has the app poll that address (a
 * request from this computer) until something answers and then offer the pane. Both are this computer's: for a tab on another machine an
 * address such as localhost:3000 means that machine's dev server, so the pane would show this computer's own service (or nothing) and the
 * watch would report a server this computer has, not the one the command started. Now:
 *
 *  - a page button for such an address, on a tab on a machine, opens no pane and says the words (the tab's toast: "On the other machine");
 *  - a command's page watch for such an address starts no poll, opens no pane and says the words once at the press; the probe the bar makes
 *    when it appears, and at every press, leaves such an address out (silently: nothing was pressed to say it to);
 *  - on a tab on this computer nothing changes: the button opens its own localhost, the watch polls it;
 *  - any other address is as it was on both.
 *
 * The rule is the one in src/shared/terminal-link.ts (no second table of hosts) and where a tab runs is the window's own record of the
 * tab, the one the GitHub hooks read (hooks/useRunsOnAMachine.ts); main's pane doors refuse it too and never rest on this.
 * Red before the change: the bar took any address for any tab.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let COMMANDS: Array<Record<string, unknown>> = []
const ONE_SESSION = [{ id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet' }]
let SESSIONS: Array<Record<string, unknown>> = ONE_SESSION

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
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: { collapsedSectionIds: [] }, toggleSection: vi.fn() }),
}))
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
let SUBMIT_ANSWER: unknown = { outcome: 'sent' }
let SUBMIT_FAILS = false
const submitPrompt = vi.fn(async () => {
  if (SUBMIT_FAILS) throw new Error('no handler')
  return SUBMIT_ANSWER
})
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, pty: { write: ptyWrite, submitPrompt } }

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { registerTmuxWheelScroll } = await import('../../../src/renderer/components/terminal/tmuxWheelScroll')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')

let container: HTMLDivElement
let root: Root
let focusEvents: Array<{ sessionId?: string }>
const captureFocusEvent = (ev: Event) => {
  focusEvents.push((ev as CustomEvent<{ sessionId?: string }>).detail ?? {})
}

beforeEach(() => {
  COMMANDS = []
  SESSIONS = ONE_SESSION
  ptyWrite.mockClear()
  submitPrompt.mockClear()
  SUBMIT_ANSWER = { outcome: 'sent' }
  SUBMIT_FAILS = false
  ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite, submitPrompt }
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  focusEvents = []
  window.addEventListener('ccc:focus-terminal', captureFocusEvent)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  window.removeEventListener('ccc:focus-terminal', captureFocusEvent)
  act(() => { root.unmount() })
  container.remove()
})
const render = () => {
  act(() => { root.render(React.createElement(CommandBar, { sessionId: 'pty-1', parentSessionId: 's-1', configId: 'cfg' } as never)) })
}
const buttonNamed = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined


const FAR_TAB = [{ id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'ssh', provider: 'claude', model: 'sonnet' }]
const NOTE = () => usePasteHintStore.getState().hints['s-1']
const { pollUrlForContent, probeWebviewUrls } = await import('../../../src/renderer/stores/webviewStore')
const { TOAST_WORDS } = await import('../../../src/renderer/lib/tab-toast-words')
const { trackUsage } = await import('../../../src/renderer/stores/tipsStore')

const page = (url: string) => ({ id: 'p1', label: 'Dev server', prompt: '', scope: 'global', kind: 'page', pageUrl: url })
const watcher = (url: string) => ({ id: 'w1', label: 'Run dev', prompt: 'npm run dev', scope: 'global', webView: { enabled: true, url } })
const press = async (label: string) => {
  render()
  await act(async () => { buttonNamed(label)!.click(); await Promise.resolve(); await Promise.resolve() })
}

beforeEach(() => {
  for (const f of [webviewState.startActivation, webviewState.markAvailable, webviewState.markFailed, webviewState.navigate, pollUrlForContent, probeWebviewUrls, trackUsage]) (f as ReturnType<typeof vi.fn>).mockClear()
})

const OWN = ['http://localhost:3000/', 'http://127.0.0.1:5173/x', 'http://[::1]:8080/', 'https://localhost:8443/', 'http://0.0.0.0:3000/']

describe('D11: a page button on a tab on another machine', () => {
  it.each(OWN)('%s: no pane is opened, and the tab says On the other machine', async (url) => {
    SESSIONS = FAR_TAB
    COMMANDS = [page(url)]
    await press('Dev server')
    expect(webviewState.navigate).not.toHaveBeenCalled()
    expect(NOTE()).toBe(TOAST_WORDS.linkOtherMachine)
    expect(trackUsage).not.toHaveBeenCalledWith('webview.opened')
  })

  it('any other address opens the pane as it did', async () => {
    SESSIONS = FAR_TAB
    COMMANDS = [page('https://docs.example.com/')]
    await press('Dev server')
    expect(webviewState.navigate).toHaveBeenCalledWith('s-1', 'https://docs.example.com/')
    expect(NOTE()).toBeUndefined()
  })

  it.each(OWN)('a tab on this computer opens its own %s', async (url) => {
    COMMANDS = [page(url)]
    await press('Dev server')
    expect(webviewState.navigate).toHaveBeenCalledWith('s-1', url)
    expect(NOTE()).toBeUndefined()
  })
})

describe('D11: the page watch of a command on a tab on another machine', () => {
  it('an own address starts no poll and no pane, and the press says the words once', async () => {
    SESSIONS = FAR_TAB
    COMMANDS = [watcher('http://localhost:3000')]
    await press('Run dev')
    expect(webviewState.startActivation).not.toHaveBeenCalled()
    expect(pollUrlForContent).not.toHaveBeenCalled()
    expect(NOTE()).toBe(TOAST_WORDS.linkOtherMachine)
  })

  it('the probe leaves an own address out, in silence, at the bar\'s mount and at the press', async () => {
    SESSIONS = FAR_TAB
    COMMANDS = [{ id: 'w2', label: 'Other', prompt: 'make', scope: 'global', webView: { enabled: true, url: 'https://preview.example.com/' } }, watcher('http://127.0.0.1:3000')]
    render()
    await act(async () => { await Promise.resolve() })
    for (const call of (probeWebviewUrls as ReturnType<typeof vi.fn>).mock.calls) expect(call[1]).toEqual(['https://preview.example.com/'])
    expect((probeWebviewUrls as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0)
    expect(NOTE()).toBeUndefined()
  })

  it('a probe of only own addresses is not made at all', async () => {
    SESSIONS = FAR_TAB
    COMMANDS = [watcher('http://localhost:3000')]
    render()
    await act(async () => { await Promise.resolve() })
    expect(probeWebviewUrls).not.toHaveBeenCalled()
  })

  it('any other address is polled as it was', async () => {
    SESSIONS = FAR_TAB
    COMMANDS = [watcher('https://preview.example.com/')]
    await press('Run dev')
    expect(webviewState.startActivation).toHaveBeenCalledWith('s-1', 'https://preview.example.com/')
    expect(pollUrlForContent).toHaveBeenCalledWith('https://preview.example.com/')
    expect(NOTE()).toBeUndefined()
  })

  it('a tab on this computer watches its own localhost, as ever', async () => {
    COMMANDS = [watcher('http://localhost:3000')]
    await press('Run dev')
    expect(webviewState.startActivation).toHaveBeenCalledWith('s-1', 'http://localhost:3000')
    expect(pollUrlForContent).toHaveBeenCalledWith('http://localhost:3000')
    expect(probeWebviewUrls).toHaveBeenCalled()
    expect(NOTE()).toBeUndefined()
  })
})
