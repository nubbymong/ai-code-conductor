// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, the one short setup: while it covers the window the shortcuts for a new config, a rename, a tab and a
 * capture do nothing, or they would act on an app nobody can see. Once it is done they work, in the same run, with no
 * mark of the older setup in the file.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ConfigEditor', () => ({ default: () => React.createElement('div', { 'data-testid': 'config-editor' }) }))
const captureGlyphDiagnostic = vi.fn(async () => ({ ok: true }))
vi.mock('../../../src/renderer/utils/glyphDiagnostic', () => ({
  captureGlyphDiagnostic: (...args: unknown[]) => captureGlyphDiagnostic(...args as []),
}))

/** Every call main would answer: a promise of nothing, and a subscription that can be let go. */
const stub = (): any => new Proxy(function () {} as any, {
  get: (_t, key) => (key === 'then' ? undefined : typeof key === 'string' && /^on[A-Z]/.test(key) ? () => () => {} : stub()),
  apply: () => Promise.resolve(undefined),
})
;(globalThis as any).window.electronAPI = stub()
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { useKeyboardShortcuts } = await import('../../../src/renderer/hooks/useKeyboardShortcuts')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { DEFAULT_SHORTCUTS } = await import('../../../src/renderer/utils/shortcuts')

const sess = (id: string) => ({ id, label: `name-of-${id}`, workingDirectory: `/x/${id}`, color: '#888888', status: 'idle', createdAt: 0, sessionType: 'local', provider: 'claude' })

function Host() {
  const active = useSessionStore((s) => s.activeSessionId)
  useKeyboardShortcuts(active, () => {}, () => {}, 'sessions', [], () => {})
  return <Sidebar currentView="sessions" onViewChange={() => {}} />
}

let container: HTMLDivElement
let root: Root

const press = (key: string, mods: Partial<KeyboardEventInit> = {}) =>
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods })) })
const newConfig = () => press('t', { ctrlKey: true })
const rename = () => press('F2')
const firstTab = () => press('1', { ctrlKey: true })
const capture = () => press('g', { ctrlKey: true, altKey: true })
const editorShown = () => container.querySelector('[data-testid="config-editor"]') !== null
const renameShown = () => Array.from(container.querySelectorAll('input')).some((i) => (i as HTMLInputElement).value === 'name-of-s2')

beforeEach(async () => {
  captureGlyphDiagnostic.mockClear()
  useAppMetaStore.setState({ meta: {}, isLoaded: true })
  useConfigStore.setState({ configs: [], groups: [] })
  useSessionStore.setState({ sessions: [sess('s1'), sess('s2')], activeSessionId: 's2' } as any)
  useSettingsStore.setState({ settings: { keyboardShortcuts: DEFAULT_SHORTCUTS, sessionsPanelDefaultTab: 'running' } as any, isLoaded: true } as any)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<Host />) })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the shortcuts under the setup', () => {
  it('do nothing while the setup covers the window', () => {
    newConfig()
    expect(editorShown(), 'new config').toBe(false)
    rename()
    expect(renameShown(), 'rename').toBe(false)
    firstTab()
    expect(useSessionStore.getState().activeSessionId, 'tab').toBe('s2')
    capture()
    expect(captureGlyphDiagnostic).not.toHaveBeenCalled()
  })

  it('work once it is done, in the same run, with no mark of the older setup in the file', () => {
    expect(editorShown()).toBe(false)
    act(() => { useAppMetaStore.setState({ meta: { setupDone: '2.1.3-beta.45' } as any }) })
    newConfig()
    expect(editorShown(), 'new config').toBe(true)
    capture()
    expect(captureGlyphDiagnostic).toHaveBeenCalledTimes(1)
    firstTab()
    expect(useSessionStore.getState().activeSessionId, 'tab').toBe('s1')
    act(() => { useSessionStore.setState({ activeSessionId: 's2' } as any) })
    rename()
    expect(renameShown(), 'rename').toBe(true)
  })
})
