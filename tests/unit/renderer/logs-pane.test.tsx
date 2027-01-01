// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
// The window's providers, composed as the app composes them at load: each one's options are its own part's.
import '../../../src/renderer/providers/compose-at-load'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Mock the windowing hook so the transcript view renders without real IPC reads; it records the scope it is asked for.
const hookScopes: unknown[] = []
vi.mock('../../../src/renderer/hooks/useWindowedTurns', () => ({
  useWindowedTurns: (scope: unknown) => (hookScopes.push(scope), {
    messages: [{ runId: 1, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }],
    pageCount: 1, follow: true, loading: false, loadingOlder: false, error: null,
    setFollow: vi.fn(), loadOlder: vi.fn().mockResolvedValue(undefined), jumpTo: vi.fn(), prependToken: 0,
  }),
}))

vi.mock('../../../src/renderer/stores/useLogsStore', () => ({
  useLogsStore: (sel: any) => sel({ togglePane: vi.fn() }),
}))

// Per-test controllable session + config + settings.
let session: any = { id: 's1', status: 'working', label: 'APP', provider: 'claude', configId: 'c1', workingDirectory: 'C:/work' }
let config: any = { id: 'c1', label: 'APP', provider: 'claude', workingDirectory: 'C:/work', claudeOptions: {} }
let globalLogging: boolean | undefined = true

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: session ? [session] : [] }),
}))
vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({ configs: config ? [config] : [] }),
}))
// The saved Chat or Plain choice: the store tells the pane when it changes, as the real one does.
let logsView: 'chat' | 'plain' | undefined
// The assistants Settings turned off (the Index rows of the Logs group): provider ids, as saved.
let offProviders: string[] | undefined
let machinesOff: string[] = []
const updateSettings = vi.fn()
const settingsListeners = new Set<() => void>()
vi.mock('../../../src/renderer/stores/settingsStore', async () => {
  const react = await import('react')
  let cache: any = null
  let cacheKey = ''
  const state = () => {
    const key = `${globalLogging}|${logsView}|${JSON.stringify(offProviders)}|${machinesOff}`
    if (key !== cacheKey) { cacheKey = key; cache = { settings: { loggingEnabled: globalLogging, logsView, loggingOffProviders: offProviders, transcriptsMachinesOff: machinesOff }, updateSettings } }
    return cache
  }
  const subscribe = (l: () => void) => { settingsListeners.add(l); return () => { settingsListeners.delete(l) } }
  return { useSettingsStore: Object.assign((sel: any) => react.useSyncExternalStore(subscribe, () => sel(state())), { getState: state }) }
})
// The machines the user added: a session on another machine is named by its machine's
// own name (LG1). build-box is a made-up machine at a made-up address.
let machines: any[] = []
vi.mock('../../../src/renderer/stores/hostAccountsStore', () => ({
  useHostAccountsStore: (sel: any) => sel({ machines }),
}))

let ingestStatus = vi.fn().mockResolvedValue({ transcripts: [{ path: 'p', status: 'tailing', ord: 0 }], messageCount: 5 })
// LG1: the pane asks ingestStatus once when it shows and then listens for the first
// stored line of its session (no 2 s poll), and holds the Logs follow while it is on
// screen, so its bridge carries those two as well.
const setFollow = vi.fn().mockResolvedValue(undefined)
// A push the worker sends: the pane hears it as it hears the page's own.
let pushed: (e: Record<string, unknown>) => void = () => {}
const onNewMessages = vi.fn((cb: (e: Record<string, unknown>) => void) => { pushed = cb; return () => {} })
const conversationForSession = vi.fn().mockResolvedValue({ conversationId: 7, title: 'A title', live: true })
const bridge = () => { ;(globalThis as any).window.electronAPI = { logs2: { ingestStatus, setFollow, onNewMessages, conversationForSession } } }

beforeEach(() => {
  session = { id: 's1', status: 'working', label: 'APP', provider: 'claude', configId: 'c1', workingDirectory: 'C:/work' }
  config = { id: 'c1', label: 'APP', provider: 'claude', workingDirectory: 'C:/work', claudeOptions: {} }
  globalLogging = true
  logsView = undefined
  offProviders = undefined
  hookScopes.length = 0
  updateSettings.mockReset()
  updateSettings.mockImplementation(async (patch: Record<string, unknown>) => {
    if ('logsView' in patch) { logsView = patch.logsView as 'chat' | 'plain'; settingsListeners.forEach((l) => l()) }
  })
  conversationForSession.mockClear()
  conversationForSession.mockResolvedValue({ conversationId: 7, title: 'A title', live: true })
  machines = []
  ingestStatus = vi.fn().mockResolvedValue({ transcripts: [{ path: 'p', status: 'tailing', ord: 0 }], messageCount: 5 })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  // jsdom doesn't implement Element.scrollTo; the transcript view auto-sticks to
  // the bottom while following, so stub it.
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  setFollow.mockClear()
  onNewMessages.mockClear()
  bridge()
})

import LogsPane from '../../../src/renderer/components/LogsPane'

const mount = async (el: React.ReactElement) => {
  const container = document.createElement('div')
  Object.defineProperty(container, 'getBoundingClientRect', { value: () => ({ width: 600, height: 400 }) })
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(el) })
  await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
  return { container, cleanup: () => { root.unmount(); container.remove() } }
}

const emptyReason = (c: HTMLElement) => (c.querySelector('[data-testid="log-empty-state"]') as HTMLElement | null)?.getAttribute('data-reason')

describe('LogsPane chrome and the GitHub button (P3.16a, U1)', () => {
  // The GitHub button floats over the pane's top-right corner (GitHubPanel's
  // gh-fab: absolute top-2 right-2, an 18px icon in p-1.5 with a 1px border, so
  // 32px wide from 8px in) whenever the GitHub rail is collapsed or not set up.
  // The chrome's Close sits at the same corner, so the chrome keeps pr-12
  // (48px = 8 + 32 + 8) clear there, as the partner strip and the switch note
  // do. jsdom cannot hit-test, so both halves of the rule were pinned.
  // 2.1.3-beta.33 (lane V3; the approved mockup v8): the floating button is
  // gone (GitHub is a group in the tab header now), so nothing covers Close;
  // the chrome keeps its corner clear all the same.
  it('keeps its corner clear, and no floating GitHub button sits over Close any more', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const chrome = container.querySelector('[data-testid="logs-pane-chrome"]') as HTMLElement
    expect(chrome, 'the pane chrome').toBeTruthy()
    const classes = chrome.className.split(/\s+/)
    expect(classes).toContain('pr-12')
    expect(classes.filter((c) => /^(px|pr)-/.test(c))).toEqual(['pr-12'])
    const close = [...chrome.querySelectorAll('button')].find((b) => b.textContent === 'Close')
    expect(close, 'the Close button is in the chrome').toBeTruthy()
    cleanup()
    const gh = readFileSync(resolve(__dirname, '../../../src/renderer/components/github/GitHubPanel.tsx'), 'utf8')
    expect(gh).not.toMatch(/gh-fab|absolute top-2 right-2/)
  })
})

describe('LogsPane (logs2)', () => {
  it('renders the chat transcript when a transcript is detected', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(ingestStatus).toHaveBeenCalledWith({ sessionId: 's1' })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(emptyReason(container)).toBeUndefined()
    cleanup()
  })

  it('shell-only session shows the shell empty state (no ingest probe)', async () => {
    session = { ...session, shellOnly: true }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('shell-only')
    expect(ingestStatus).not.toHaveBeenCalled()
    cleanup()
  })

  it('ssh session shows the remote empty state', async () => {
    session = { ...session, sessionType: 'ssh' }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('ssh')
    cleanup()
  })

  it('an ssh session whose conversation is copied here shows it, with no line about a bound', async () => {
    session = { ...session, sessionType: 'ssh', remoteConversations: true }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(ingestStatus).toHaveBeenCalledWith({ sessionId: 's1' })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(emptyReason(container)).toBeUndefined()
    expect(container.textContent).not.toContain('Too large to copy')
    cleanup()
  })

  it('a copy that reached its bound says so where Live stands, and keeps showing what is here', async () => {
    session = { ...session, sessionType: 'ssh', remoteConversations: true, remoteCopyFull: true }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const chrome = container.querySelector('[data-testid="logs-pane-chrome"]') as HTMLElement
    expect(chrome.textContent).toContain('Too large to copy')
    expect(chrome.textContent).not.toContain('Live')
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    cleanup()
  })

  it('an ssh session whose machine is left out says so, with the way to the Machines page', async () => {
    machinesOff = ['m1']
    session = { ...session, sessionType: 'ssh', remoteDid: 'm1', remoteConversations: false }
    const asked: unknown[] = []
    const heard = (e: Event) => asked.push((e as CustomEvent).detail)
    window.addEventListener('app:openMachines', heard)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const state = container.querySelector('[data-testid="log-empty-state"]') as HTMLElement
    expect(state.textContent).toContain('Left out on the Machines page')
    expect(state.textContent).not.toContain('Not read')
    const open = [...state.querySelectorAll('button')].find((b) => b.textContent === 'Open Machines')!
    await act(async () => { open.click() })
    expect(asked).toEqual([{ did: 'm1' }])
    window.removeEventListener('app:openMachines', heard)
    cleanup()
    machinesOff = []
  })

  it('an ssh session with no line copied yet waits for one, and names no folder of the machine', async () => {
    session = { ...session, sessionType: 'ssh', remoteConversations: true }
    ingestStatus = vi.fn().mockResolvedValue({ transcripts: [], messageCount: 0 })
    conversationForSession.mockResolvedValue(null)
    bridge()
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('no-transcript')
    expect(container.textContent).not.toContain('C:/work')
    cleanup()
  })

  // LG1: the machine's own name over Not read, not a sentence about SSH.
  describe('a session on another machine names its machine and says Not read', () => {
    const OLD_WORDS = /SSH sessions|remote host|can't index|no local transcript/i
    const onBuildBox = { sessionType: 'ssh', sshConfig: { host: '10.0.0.5', port: 22, username: 'dev' } }
    const stateOf = (c: HTMLElement) => c.querySelector('[data-testid="log-empty-state"]') as HTMLElement

    it('by the name of the machine the user added', async () => {
      machines = [{ did: 'm1', name: 'build-box', label: 'build-box', target: 'dev@10.0.0.5:22' }]
      session = { ...session, ...onBuildBox }
      const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
      expect(emptyReason(container)).toBe('ssh')
      expect(stateOf(container).querySelector('h3')!.textContent).toBe('build-box')
      expect(stateOf(container).querySelector('p')!.textContent).toBe('Not read')
      expect(container.textContent).not.toMatch(OLD_WORDS)
      expect(container.textContent).not.toMatch(/10\.0\.0\.5/)
      cleanup()
    })

    it('by its host when the machine is not one the user added', async () => {
      session = { ...session, ...onBuildBox }
      const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
      expect(stateOf(container).querySelector('h3')!.textContent).toBe('10.0.0.5')
      expect(stateOf(container).querySelector('p')!.textContent).toBe('Not read')
      cleanup()
    })

    it('by a machine label that has been cleared of control characters', async () => {
      machines = [{ did: 'm1', name: 'build-box', label: 'build\u202Ebox', target: 'dev@10.0.0.5:22' }]
      session = { ...session, ...onBuildBox }
      const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
      expect(stateOf(container).querySelector('h3')!.textContent).toBe('build box')
      cleanup()
    })
  })

  it('P3.12: a local Codex session shows its transcript, as a Claude one does', async () => {
    session = { ...session, provider: 'codex' }
    config = { ...config, provider: 'codex', claudeOptions: undefined, codexOptions: { permissionsPreset: 'read-only' } }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(ingestStatus).toHaveBeenCalledWith({ sessionId: 's1' })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(emptyReason(container)).toBeUndefined()
    cleanup()
  })

  it('P3.12: a Codex config\'s own logging opt-out shows the logging-off state (its Claude field is not read)', async () => {
    session = { ...session, provider: 'codex' }
    config = { ...config, provider: 'codex', claudeOptions: { loggingEnabled: true }, codexOptions: { permissionsPreset: 'read-only', loggingEnabled: false } }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('logging-off')
    cleanup()
    config = { ...config, provider: 'codex', claudeOptions: { loggingEnabled: false }, codexOptions: { permissionsPreset: 'read-only' } }
    const again = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(again.container)).toBeUndefined()
    again.cleanup()
  })

  it('P3.12: a Codex session with no conversation yet says it is watching for Codex\'s transcript', async () => {
    session = { ...session, provider: 'codex' }
    config = { ...config, provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } }
    ingestStatus = vi.fn().mockResolvedValue({ transcripts: [], messageCount: 0 })
    bridge()
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('no-transcript')
    expect(container.textContent).toMatch(/Codex's transcript/)
    cleanup()
  })

  it('global logging off shows the logging-off empty state', async () => {
    globalLogging = false
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('logging-off')
    cleanup()
  })

  // LOGS40 PR 4: main refuses a harness the Logs group's Index row turned off (shouldRegisterRun) and stops a run of it that is going
  // (applyLoggingSwitches), so the pane's rule, which mirrors it, says the same: Indexing is off, never a watch for a transcript that
  // will not come, and never a Live mark over lines nothing follows.
  it('a session whose harness is turned off in Settings shows the logging-off state, with a Turn on that turns that harness back on and keeps the others off', async () => {
    offProviders = ['claude', 'some-later-one']
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('logging-off')
    expect(conversationForSession).not.toHaveBeenCalled()
    expect(ingestStatus).not.toHaveBeenCalled()
    expect(container.textContent).not.toMatch(/Watching/)
    expect(container.querySelector('[title="Live-following the conversation"]')).toBeNull()
    const state = container.querySelector('[data-testid="logs-state"]') as HTMLElement
    expect(state.querySelector('span')!.textContent).toBe('Indexing is off')
    await act(async () => { (state.querySelector('button') as HTMLElement).click(); await new Promise((r) => setTimeout(r, 10)) })
    expect(updateSettings).toHaveBeenCalledWith({ loggingOffProviders: ['some-later-one'] })
    cleanup()
  })

  it('a harness that is off holds back only its own sessions', async () => {
    offProviders = ['some-other-harness']
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBeUndefined()
    expect(container.querySelector('[title="Live-following the conversation"]')).not.toBeNull()
    cleanup()
  })

  it('a pane that shows the conversation gives way to the off state, with no Live mark, when its harness is turned off', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBeUndefined()
    expect(container.querySelector('[title="Live-following the conversation"]')).not.toBeNull()
    offProviders = ['claude']
    await act(async () => { settingsListeners.forEach((l) => l()); await new Promise((r) => setTimeout(r, 10)) })
    expect(emptyReason(container)).toBe('logging-off')
    expect(container.querySelector('[title="Live-following the conversation"]')).toBeNull()
    cleanup()
  })

  it('per-config logging off shows the logging-off empty state', async () => {
    config = { ...config, claudeOptions: { loggingEnabled: false } }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('logging-off')
    cleanup()
  })

  it('no transcript detected shows the no-transcript state with the watched cwd', async () => {
    ingestStatus = vi.fn().mockResolvedValue({ transcripts: [], messageCount: 0 })
    bridge()
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(emptyReason(container)).toBe('no-transcript')
    expect(container.textContent).toMatch(/C:\/work/)
    cleanup()
  })
})

// LOGS40 PR 2: the pane reads the tab's conversation, as the Logs page reads one, in the same view.
describe('LogsPane: the tab\'s conversation, in the page\'s own view', () => {
  const REF = { conversationId: 7, title: 'A title', live: true }
  const scopesAsked = () => hookScopes.map((s) => JSON.stringify(s))
  const tabOf = (c: HTMLElement, v: 'chat' | 'plain') => c.querySelector(`[data-testid="logs-view-${v}"]`) as HTMLElement
  const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); await new Promise((r) => setTimeout(r, 20)) }) }

  beforeEach(() => {
    conversationForSession.mockReset()
    conversationForSession.mockResolvedValue(REF)
  })

  it('opens the conversation of the tab\'s session, by its conversation, and never by the session', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(conversationForSession).toHaveBeenCalledWith({ sessionId: 's1' })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(scopesAsked()).toContain(JSON.stringify({ conversationId: 7 }))
    expect(scopesAsked().some((s) => s.includes('sessionId'))).toBe(false)
    cleanup()
  })

  it('while the conversation is not known yet there is the waiting line, no words in its first 300 ms, and the window is not read', async () => {
    conversationForSession.mockResolvedValue(null)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="logs-pane-wait"]')).toBeTruthy()
    await act(async () => { await new Promise((r) => setTimeout(r, 330)) })
    { const w = container.querySelector('[data-testid="logs-pane-wait"]')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('output')!.textContent).toBe('Loading') }
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeNull()
    expect(hookScopes).toEqual([])
    cleanup()
  })

  it('a conversation that was not stored yet when the pane opened is taken up when its first line is stored (the push names it)', async () => {
    conversationForSession.mockResolvedValue(null)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeNull()
    await act(async () => { pushed({ sessionId: 's1', configId: null, count: 1, conversationId: 12 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(scopesAsked()).toContain(JSON.stringify({ conversationId: 12 }))
    cleanup()
  })

  it('a rotation moves the pane on to the conversation the push names; another session\'s push does not', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    await act(async () => { pushed({ sessionId: 'other', configId: null, count: 1, conversationId: 99 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(scopesAsked()).not.toContain(JSON.stringify({ conversationId: 99 }))
    await act(async () => { pushed({ sessionId: 's1', configId: null, count: 1, conversationId: 9 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(scopesAsked()[scopesAsked().length - 1]).toBe(JSON.stringify({ conversationId: 9 }))
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    // rows joined this conversation into an older one: the pane goes on in the one that took it
    await act(async () => { pushed({ sessionId: 's1', configId: null, count: 1, conversationId: 3, mergedFrom: 9 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(scopesAsked()[scopesAsked().length - 1]).toBe(JSON.stringify({ conversationId: 3 }))
    cleanup()
  })

  it('the same view switch as the page: Chat and Plain in the chrome, the page\'s choice, and a press is saved for the page too', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const chrome = container.querySelector('[data-testid="logs-pane-chrome"]') as HTMLElement
    const sw = chrome.querySelector('[data-testid="logs-view"]') as HTMLElement
    expect(sw.getAttribute('aria-label')).toBe('View')
    expect(sw.getAttribute('role')).toBe('group')
    expect(tabOf(container, 'chat').getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('[data-testid="chat-transcript"]')!.getAttribute('data-mview')).toBe('chat')
    await press(tabOf(container, 'plain'))
    expect(updateSettings).toHaveBeenCalledWith({ logsView: 'plain' })
    expect(container.querySelector('[data-testid="chat-transcript"]')!.getAttribute('data-mview')).toBe('plain')
    const close = [...chrome.querySelectorAll('button')].find((b) => b.textContent === 'Close')!
    expect(sw.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()
  })

  it('a pane opened with Plain saved is Plain', async () => {
    logsView = 'plain'
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="chat-transcript"]')!.getAttribute('data-mview')).toBe('plain')
    expect(tabOf(container, 'plain').getAttribute('aria-pressed')).toBe('true')
    cleanup()
  })

  it('no switch while there is no transcript to switch (an empty state draws none)', async () => {
    globalLogging = false
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="logs-view"]')).toBeNull()
    cleanup()
  })

  it('logging off is said in the page\'s words, and with the page\'s Turn on when it is the global switch that is off', async () => {
    globalLogging = false
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const state = container.querySelector('[data-testid="logs-state"]') as HTMLElement
    expect(state.querySelector('span')!.textContent).toBe('Indexing is off')
    expect(container.textContent).not.toMatch(/\bindexing\b(?! is off)/i)
    expect(emptyReason(container)).toBe('logging-off')
    expect(conversationForSession).not.toHaveBeenCalled()
    await act(async () => { (state.querySelector('button') as HTMLElement).click(); await new Promise((r) => setTimeout(r, 10)) })
    expect(updateSettings).toHaveBeenCalledWith({ loggingEnabled: true })
    cleanup()
  })

  it('a session whose own configuration has logging off says so with no Turn on (the switch is not the page\'s)', async () => {
    config = { ...config, claudeOptions: { loggingEnabled: false } }
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const state = container.querySelector('[data-testid="logs-state"]') as HTMLElement
    expect(state.querySelector('span')!.textContent).toBe('Indexing is off')
    expect(state.querySelector('button')).toBeNull()
    cleanup()
  })
})

// Added with the code, after it (not red first): the two edges of the pane's one read of its conversation.
describe('LogsPane: the edges of its read of the tab\'s conversation', () => {
  const scopesAsked = () => hookScopes.map((s) => JSON.stringify(s))

  it('a read that is rejected says Could not load with Retry, and Retry asks again', async () => {
    conversationForSession.mockReset()
    conversationForSession.mockRejectedValue(new Error('busy'))
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    const state = container.querySelector('[data-testid="logs-state"]') as HTMLElement
    expect(state.textContent).toBe('Could not loadRetry')
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeNull()
    expect(container.querySelector('[data-testid="logs-view"]')).toBeNull()
    conversationForSession.mockResolvedValue({ conversationId: 7, title: 'A title', live: true })
    await act(async () => { (state.querySelector('button') as HTMLElement).click(); await new Promise((r) => setTimeout(r, 20)) })
    expect(conversationForSession).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(scopesAsked()).toContain(JSON.stringify({ conversationId: 7 }))
    cleanup()
  })

  it('a pane opened during the one-time build gets its conversation when the build ends (the end is announced with no session)', async () => {
    conversationForSession.mockReset()
    conversationForSession.mockResolvedValueOnce(null)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeNull()
    expect(container.querySelector('[data-testid="logs-pane-wait"]')).toBeTruthy()
    conversationForSession.mockResolvedValue({ conversationId: 7, title: 'A title', live: true })
    await act(async () => { pushed({ sessionId: '', configId: null, count: 0, built: true }); await new Promise((r) => setTimeout(r, 20)) })
    expect(conversationForSession).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(scopesAsked().at(-1)).toBe(JSON.stringify({ conversationId: 7 }))
    cleanup()
  })

  it('the end of the build changes nothing for a pane that already has its conversation', async () => {
    conversationForSession.mockClear()
    const { cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(conversationForSession).toHaveBeenCalledTimes(1)
    await act(async () => { pushed({ sessionId: '', configId: null, count: 0, built: true }); await new Promise((r) => setTimeout(r, 20)) })
    expect(conversationForSession).toHaveBeenCalledTimes(1)
    cleanup()
  })

  it('an answer that was on its way when a push named the conversation does not take it back', async () => {
    let answer: (v: unknown) => void = () => {}
    conversationForSession.mockReset()
    conversationForSession.mockImplementation(() => new Promise((r) => { answer = r }))
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    await act(async () => { pushed({ sessionId: 's1', configId: null, count: 1, conversationId: 9 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(scopesAsked().at(-1)).toBe(JSON.stringify({ conversationId: 9 }))
    await act(async () => { answer({ conversationId: 7, title: 'The one before', live: false }); await new Promise((r) => setTimeout(r, 20)) })
    expect(scopesAsked().at(-1)).toBe(JSON.stringify({ conversationId: 9 }))
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    cleanup()
  })
})

// WAIT42 PR 4 (#823): the pane that has no conversation to show says when Transcripts does not answer, in the page's words.
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'
import { createInitialHealth } from '../../../src/shared/service-health'
import type { ServiceHealth } from '../../../src/shared/service-health'

describe('LogsPane: Transcripts not answering (WAIT42 PR 4)', () => {
  const restart = vi.fn().mockResolvedValue({ ok: true })
  const say = async (state: ServiceHealth['state']) => {
    await act(async () => {
      useTitleStatusStore.setState({ snap: { capturedAt: 1, services: [{ ...createInitialHealth('logging', 'Transcripts', 'utility-process'), state, pid: 4242, ...(state === 'not-answering' ? { silentSince: 1_000 } : {}) }], log: [] } })
      await new Promise((r) => setTimeout(r, 20))
    })
  }
  beforeEach(() => {
    restart.mockClear()
    ;(globalThis as any).window.electronAPI.serviceHealth = { restart }
  })
  afterEach(() => { useTitleStatusStore.setState({ snap: null }) })

  it('with no conversation yet, the pane says Transcripts not answering and offers Restart, which restarts Transcripts', async () => {
    conversationForSession.mockResolvedValue(null)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    await say('not-answering')
    const w = container.querySelector('[data-testid="logs-pane-wait"]') as HTMLElement
    expect(w.getAttribute('data-wait-form')).toBe('column')
    expect(w.getAttribute('data-s')).toBe('stuck')
    expect(w.querySelector('output')!.textContent).toBe('Transcripts not answering')
    await act(async () => { (w.querySelector('[data-testid="wait-action"]') as HTMLElement).click(); await new Promise((r) => setTimeout(r, 10)) })
    expect(restart).toHaveBeenCalledWith('logging')
    cleanup()
  })

  it('after the press it says Restarting transcripts, and a failed read does not hide it behind Could not load', async () => {
    conversationForSession.mockRejectedValue(new Error('not answering'))
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    await say('restarting')
    await act(async () => { await new Promise((r) => setTimeout(r, 330)) })
    const w = container.querySelector('[data-testid="logs-pane-wait"]') as HTMLElement
    expect(w.querySelector('output')!.textContent).toBe('Restarting transcripts')
    expect(container.textContent).not.toContain('Could not load')
    cleanup()
  })

  it('a conversation already on screen stays: the transcript is not taken away by the state', async () => {
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    await say('not-answering')
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="logs-pane-wait"]')).toBeNull()
    cleanup()
  })

  it('when it listens again the pane asks for its conversation again', async () => {
    conversationForSession.mockResolvedValue(null)
    const { container, cleanup } = await mount(<LogsPane sessionId="s1" />)
    await say('not-answering')
    const asked = conversationForSession.mock.calls.length
    conversationForSession.mockResolvedValue({ conversationId: 7, title: 'A title', live: true })
    await say('listening')
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    expect(conversationForSession.mock.calls.length).toBeGreaterThan(asked)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    cleanup()
  })
})
