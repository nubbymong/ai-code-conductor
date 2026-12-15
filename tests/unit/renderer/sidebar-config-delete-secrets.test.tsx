// @vitest-environment jsdom
/**
 * Deleting a saved config sweeps the secrets of the command buttons that go
 * with it (ADR-018: "config delete sweeps its buttons' secrets"), 2.1.3-beta.38.
 *
 * The Sidebar's delete removes the buttons first (the command store's
 * forgetConfig hands back the ones that went) and then deletes each one's
 * keychain secret. A delete that fails (the keychain refuses, a torn
 * credentials file) must not stop the sweep: the buttons are already gone, so
 * a secret skipped here has nothing left that could delete it later.
 *
 * Driven on a mounted Sidebar, from the row's right-click menu, with the real
 * command store: what is pinned is the keys deleted, in order, and that a
 * rejected delete is survived.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { commandSecretKey } from '../../../src/shared/command-secret'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined, sessionsPanelDefaultTab: 'saved', quickStartCollapsed: false }
const SETTINGS_STATE: any = { settings, updateSettings: () => {}, isLoaded: true }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(SETTINGS_STATE)
  useSettingsStore.getState = () => SETTINGS_STATE
  return { useSettingsStore }
})

const SESSION_STATE: any = {
  sessions: [] as any[],
  activeSessionId: null,
  setActiveSession: () => {},
  removeSession: () => {},
  addSession: vi.fn(),
  updateSession: () => {},
  getSession: () => undefined,
}
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const useSessionStore: any = (sel?: any) => (sel ? sel(SESSION_STATE) : SESSION_STATE)
  useSessionStore.getState = () => SESSION_STATE
  return { useSessionStore }
})

const removeConfig = vi.fn()
const CONFIG_STATE: any = { configs: [], groups: [], sections: [], updateConfig: vi.fn() }
vi.mock('../../../src/renderer/stores/configStore', () => {
  ;['addConfig', 'addGroup', 'renameGroup', 'removeGroup', 'toggleGroupCollapsed', 'moveConfigToGroup', 'addSection', 'renameSection', 'removeSection', 'toggleSectionCollapsed', 'moveGroupToSection', 'moveConfigToSection', 'togglePinned', 'duplicateConfig', 'reorderConfigs'].forEach((k) => { CONFIG_STATE[k] = () => {} })
  CONFIG_STATE.removeConfig = removeConfig
  const useConfigStore: any = (sel?: any) => (sel ? sel(CONFIG_STATE) : CONFIG_STATE)
  useConfigStore.getState = () => CONFIG_STATE
  return { useConfigStore }
})
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => {
  const STATE = { meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }
  const useAppMetaStore: any = (sel: any) => sel(STATE)
  useAppMetaStore.getState = () => STATE
  return { useAppMetaStore }
})
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ markSessionForResumePicker: vi.fn() }))
vi.mock('../../../src/renderer/components/SessionDialog', () => ({ default: () => React.createElement('div', { 'data-testid': 'session-dialog' }) }))

const credDelete = vi.fn((_key: string) => Promise.resolve(true))
;(globalThis as any).window.electronAPI = {
  update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') },
  github: { notifyFocusChanged: () => {} },
  credentials: { delete: credDelete },
}

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { useCommandStore } = await import('../../../src/renderer/stores/commandStore')
type CustomCommand = import('../../../src/renderer/stores/commandStore').CustomCommand

const cfg = (id: string) => ({ id, label: id, workingDirectory: `/x/${id}`, color: '', sessionType: 'local', provider: 'claude' })
const cmd = (id: string, over: Partial<CustomCommand> = {}): CustomCommand => ({ id, label: id, prompt: 'x', scope: 'config', configId: 'cfgA', hasSecretArg: true, ...over })

describe('Sidebar: deleting a config sweeps the secrets of the buttons that go with it', () => {
  let container: HTMLDivElement
  let root: Root
  /** Rejections nobody awaited: a delete that throws out of the handler. */
  const unhandled: unknown[] = []
  const onUnhandled = (e: unknown) => { unhandled.push(e) }

  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    SESSION_STATE.sessions = []
    CONFIG_STATE.configs = [cfg('cfgA')]
    credDelete.mockReset()
    credDelete.mockImplementation(() => Promise.resolve(true))
    removeConfig.mockClear()
    unhandled.length = 0
    process.on('unhandledRejection', onUnhandled)
    useCommandStore.getState().hydrate([
      cmd('aaa111'),
      cmd('bbb222'),
      cmd('ccc333', { hasSecretArg: undefined }),
      cmd('ddd444', { configIds: ['cfgA', 'cfgB'] }),
      cmd('eee555', { scope: 'global', configId: undefined }),
      // Named secrets (2.1.3-beta.38): each its own key, swept with the button.
      cmd('fff666', { hasSecretArg: undefined, secrets: [{ id: 'nnn001', name: 'API' }, { id: 'nnn002', name: 'DB' }] }),
    ])
  })
  afterEach(() => { process.off('unhandledRejection', onUnhandled); act(() => root.unmount()); container.remove() })

  const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
  /** Right-click the config's row and press Delete, then let the handler's awaits settle. */
  const deleteConfigA = async () => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    const row = q('[data-testid="config-row"]')!
    await act(async () => { row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })) })
    // The row's menu is the one menu part, drawn on the page, not in the sidebar's tree.
    const item = document.querySelector('[data-testid="ctx-delete"]') as HTMLElement | null
    expect(item, 'context-menu Delete item').toBeTruthy()
    await act(async () => { item!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }

  it('deletes the config\'s own keys, then the secret of each button that went, and keeps a Selected configs button\'s', async () => {
    await deleteConfigA()
    expect(credDelete.mock.calls.map((c) => c[0])).toEqual([
      'cfgA', 'cfgA_sudo', 'cfgA_argsecret',
      commandSecretKey('aaa111'), commandSecretKey('bbb222'),
      commandSecretKey('nnn001'), commandSecretKey('nnn002'),
    ])
    // The Selected configs button lists cfgB too: it stays, with its secret.
    expect(useCommandStore.getState().commands.map((c) => c.id)).toEqual(['ddd444', 'eee555'])
    expect(useCommandStore.getState().commands[0]).toMatchObject({ configId: 'cfgB' })
  })

  it('a delete that fails does not skip the secrets after it, and throws out of nothing', async () => {
    credDelete.mockImplementation((key: string) => key === commandSecretKey('aaa111') || key === commandSecretKey('nnn001') ? Promise.reject(new Error('keychain refused')) : Promise.resolve(true))
    await deleteConfigA()
    expect(credDelete.mock.calls.map((c) => c[0])).toContain(commandSecretKey('bbb222'))
    // One named secret's failed delete does not skip the button's next one.
    expect(credDelete.mock.calls.map((c) => c[0])).toContain(commandSecretKey('nnn002'))
    expect(unhandled).toEqual([])
  })
})
