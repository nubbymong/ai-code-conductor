// @vitest-environment jsdom
/**
 * The no-sentence rule (planning #565; 2.1.3-beta.32 plan section 5) on the
 * surfaces lane L16 redrew (planning #567): the session card in every state
 * it draws, the tab headers and Quick Start say their state and their
 * actions in a word or a few, never a sentence. The helper is
 * tests/helpers/no-sentence.ts; its own cases come first, so a helper that
 * could not fail would show here.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { sentenceProblems } from '../../helpers/no-sentence'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: Record<string, unknown> = { theme: 'dark', accountAliases: {}, accountColourOverrides: {}, quickStartCollapsed: false }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings, updateSettings: () => {} }
  const useSettingsStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const STATE = { profiles: [] }
  const useAccountProfilesStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useAccountProfilesStore.getState = () => STATE
  return { useAccountProfilesStore }
})
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  useActiveStore.setState({ activeIds: new Set<string>() })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the helper', () => {
  const html = (s: string) => {
    const el = document.createElement('div')
    el.innerHTML = s
    return el
  }

  it('finds a sentence, and text too long to be a state and its action', () => {
    expect(sentenceProblems(html('<p>No saved configs.</p>'))).toHaveLength(1)
    expect(sentenceProblems(html('<span>Click the button below to start one</span>'))).toHaveLength(1)
    expect(sentenceProblems(html('<span>Is it running?</span>'))).toHaveLength(1)
  })

  it('passes a state, an action, a count, a trailing ellipsis, and the user\'s own data', () => {
    const ok = html('<span>Watchdog gave up</span><span>42</span><span>analyzing…</span><b class="nm">A session name the user typed that is long.</b>')
    expect(sentenceProblems(ok, { data: '.nm' })).toEqual([])
    expect(sentenceProblems(ok)).toHaveLength(1)
  })
})

const DATA = '.cd-name, .cd-mach-n, .cd-acct-n, .hp-model, .tab-nm, .q2-name'
const base = {
  id: 's1', label: 'App Dev', model: 'opus', modelName: 'Opus 5.5', identityColorKey: 'mauve',
  color: '', status: 'idle', createdAt: 0, provider: 'claude', sessionType: 'local', workingDirectory: '/x',
  contextPercent: 42, accountEmail: 'dev@example.com', effortLevel: 'xhigh', effortLive: true,
}
const ssh = { host: 'build-box', port: 22, username: 'u', remotePath: '~' }

describe('the session card, in every state it draws', () => {
  const props = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const states: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['idle', {}, {}],
    ['selected', {}, { isActive: true }],
    ['needs you', {}, { needsAttention: true }],
    ['an error', { status: 'error' }, {}],
    ['a lost connection', { status: 'disconnected', sessionType: 'ssh', sshConfig: ssh }, {}],
    ['the Watchdog retrying', { watchdog: { status: 'rate-limit', waitUntil: Date.now() + 60_000, gaveUp: false } }, {}],
    ['the Watchdog giving up', { watchdog: { status: 'waiting', waitUntil: null, gaveUp: true } }, {}],
    ['ended', { ptyExited: true }, {}],
    ['SSH Persistent, kept by the helper', { sessionType: 'ssh', sshConfig: ssh, remoteVia: 'helper' }, {}],
    ['a container', { sessionType: 'ssh', sshConfig: { ...ssh, dockerContainer: 'box' } }, {}],
    ['a terminal', { shellOnly: true }, {}],
  ]
  for (const [what, session, over] of states) {
    it(what, () => {
      act(() => root.render(React.createElement(SessionRow, { ...(props as any), ...over, session: { ...base, ...session } })))
      expect(sentenceProblems(container, { data: DATA })).toEqual([])
    })
  }

  it('working and asleep', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    act(() => root.render(React.createElement(SessionRow, { ...(props as any), session: base })))
    expect(sentenceProblems(container, { data: DATA })).toEqual([])
    useActiveStore.setState({ activeIds: new Set<string>() })
    useSleepStore.setState({ silentSince: { s1: Date.now() - 600_000 } })
    act(() => root.render(React.createElement(SessionRow, { ...(props as any), session: base })))
    expect(container.querySelector('[data-testid="moon-badge"]')).not.toBeNull()
    expect(sentenceProblems(container, { data: DATA })).toEqual([])
  })
})

describe('the tab headers', () => {
  it('open, off, needs you, an alert and ended, and a page', () => {
    useSessionStore.setState({
      sessions: [
        { ...base, id: 'a', label: 'Open one' },
        { ...base, id: 'b', label: 'Asks', needsAttention: true },
        { ...base, id: 'c', label: 'Broken', status: 'error' },
        { ...base, id: 'd', label: 'Done', ptyExited: true },
      ] as any,
      activeSessionId: 'a',
      renamingSessionId: null,
    })
    act(() => root.render(React.createElement(TabBar, { activeView: 'sessions', openPageTabs: ['logs'], onActivateSession: () => {}, onActivatePage: () => {}, onClosePage: () => {} } as any)))
    expect(container.querySelectorAll('[data-testid="session-tab"]')).toHaveLength(4)
    expect(sentenceProblems(container, { data: DATA })).toEqual([])
  })
})

describe('Quick Start', () => {
  const cfg = (id: string, over: Record<string, unknown> = {}) => ({
    id, label: `Pin ${id}`, workingDirectory: `/x/${id}`, color: '', sessionType: 'local', provider: 'claude', pinned: true, ...over,
  })

  it('ready, running, remote, and a pin that cannot start', () => {
    settings.claudeEnabled = true
    act(() => root.render(React.createElement(QuickStartPanel, {
      configs: [cfg('a'), cfg('b'), cfg('c', { sessionType: 'ssh', sshConfig: ssh })],
      running: new Map([['b', 2]]), onLaunch: () => {}, onContextMenu: () => {}, onToggleSelectMode: () => {},
    } as any)))
    expect(sentenceProblems(container, { data: DATA })).toEqual([])
    settings.claudeEnabled = false
    try {
      act(() => root.render(React.createElement(QuickStartPanel, {
        configs: [cfg('d')], running: new Map(), onLaunch: () => {}, onContextMenu: () => {},
      } as any)))
      expect(container.querySelector('[data-testid="quick-start-why"]')).not.toBeNull()
      expect(sentenceProblems(container, { data: DATA })).toEqual([])
    } finally {
      settings.claudeEnabled = true
    }
  })
})
