// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Mock the windowing hook so the transcript view renders without real IPC reads.
vi.mock('../../../src/renderer/hooks/useWindowedTurns', () => ({
  useWindowedTurns: () => ({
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
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: any) => sel({ settings: { loggingEnabled: globalLogging } }),
}))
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
const onNewMessages = vi.fn(() => () => {})
const bridge = () => { ;(globalThis as any).window.electronAPI = { logs2: { ingestStatus, setFollow, onNewMessages } } }

beforeEach(() => {
  session = { id: 's1', status: 'working', label: 'APP', provider: 'claude', configId: 'c1', workingDirectory: 'C:/work' }
  config = { id: 'c1', label: 'APP', provider: 'claude', workingDirectory: 'C:/work', claudeOptions: {} }
  globalLogging = true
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
