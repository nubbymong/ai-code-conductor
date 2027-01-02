// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (lane WEBS43): a web sign-in started from a session that finds
 * the page closed opens that account's own page over the session, where the
 * words and what can be done stand. One rule for every assistant that has web
 * pages, from the session's menu and from the header.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import '../../helpers/window-providers'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined, sessionsPanelDefaultTab: 'running' }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings, updateSettings: () => {}, isLoaded: true }
  const useSettingsStore: any = (sel: any) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: async () => true, saveConfigDebounced: () => {} }))
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => {
  const STATE = { meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }
  const useAppMetaStore: any = (sel: any) => sel(STATE)
  useAppMetaStore.getState = () => STATE
  return { useAppMetaStore }
})
vi.mock('../../../src/renderer/components/ConfigEditor', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const CLOSED = "This computer's key store did not answer, so the page stays closed."
const CODEX = `acct-${'a'.repeat(32)}`
const refused = vi.fn(async () => ({ ok: false, error: CLOSED }))
const api = {
  update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') },
  pty: { kill: () => {} },
  accountWeb: {
    status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })),
    webStatus: vi.fn(async () => ({ ok: true, web: { status: 'none' } })),
    signIn: refused,
  },
  codexWeb: {
    status: vi.fn(async () => ({ ok: true, web: { status: 'none' } })),
    signIn: vi.fn(async () => ({ ok: false, error: CLOSED })),
  },
}
;(globalThis as any).window.electronAPI = api

const harness = await import('./accounts-snapshot-harness')
const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { PROVIDER_IDS } = await import('../../../src/shared/providers/ids')

/** Every assistant with web pages of its own: its session, its menu item and header button, and the page that opens. */
const PAGES = [
  { assistant: 'claude', session: { provider: 'claude', profileId: 'profile-abc' }, menu: 'session-ctx-web', header: 'session-claudeai-sign-in', opens: { profileId: 'profile-abc' } },
  { assistant: 'codex', session: { provider: 'codex', providerAccountId: CODEX }, menu: 'session-ctx-codex-web', header: 'session-chatgpt-sign-in', opens: { service: 'codex', accountId: CODEX } },
] as const
/** Assistants that keep no web page of an account. */
const NO_WEB_PAGES: readonly string[] = []

let container: HTMLDivElement
let root: Root
const sessionOf = (over: Record<string, unknown>) =>
  ({ id: 's1', configId: 'cfg-1', label: 'a tab', workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', ...over }) as any
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)) }) }
const press = async (testId: string) => {
  const button = document.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement | null
  expect(button, testId).not.toBeNull()
  await act(async () => { button!.click() })
  await flush()
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useWebviewStore.setState({ bySessionId: {} })
  useAccountProfilesStore.setState({ profiles: [{ id: 'profile-abc', label: 'Work', accountEmail: 'alex@work.example' }] as any })
  useProviderAccountsStore.setState({
    snapshot: harness.snapshot({ accounts: [harness.account({ id: CODEX, providerId: 'codex', identityId: 'id-work', isProviderDefault: true }), harness.claudeMain] }),
  })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('a web sign-in from a session that finds the page closed', () => {
  it('the table has every assistant that has web pages', () => {
    expect(PAGES.map((p) => p.assistant).concat(NO_WEB_PAGES as never[]).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it.each(PAGES)("$assistant: from the session's menu, its account's own page opens over that session", async ({ session, menu, opens }) => {
    useSessionStore.setState({ sessions: [sessionOf(session), sessionOf({ id: 's0', provider: 'claude' })], activeSessionId: 's0' })
    const onViewChange = vi.fn()
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange } as any)))
    await flush()
    const row = container.querySelector('[data-session-id="s1"]')!
    await act(async () => { row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    await flush()
    await press(menu)
    expect(useWebviewStore.getState().bySessionId['s1']?.accountPane).toMatchObject(opens)
    // It is brought to the front, so what the page says is seen.
    expect(useSessionStore.getState().activeSessionId).toBe('s1')
    expect(onViewChange).toHaveBeenCalledWith('sessions')
  })

  it.each(PAGES)("$assistant: from the header, its account's own page opens over that session", async ({ session, header, opens }) => {
    const s = sessionOf(session)
    useSessionStore.setState({ sessions: [s], activeSessionId: 's1' })
    act(() => root.render(React.createElement(SessionHeader, { session: s })))
    await flush()
    await press(header)
    expect(useWebviewStore.getState().bySessionId['s1']?.accountPane).toMatchObject(opens)
  })
})
