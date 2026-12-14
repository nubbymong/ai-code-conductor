// @vitest-environment jsdom
/**
 * The bar's Delete card for a Selected configs button (2.1.3-beta.38).
 *
 * Deleting a button from the bar removes the button and its secret from every
 * config it lists, so the card says so: "It disappears from its N configs.",
 * as Settings > Custom Commands says it. It used to say "from this config.",
 * the This config only words, for every button that was not All configs.
 *
 * The command store is mocked wholesale, as in commandbar-menus: these tests
 * assert what the card says and what its OK calls, not what the store does.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { commandSecretKey } from '../../../src/shared/command-secret'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type Rec = Record<string, unknown>

let COMMANDS: Rec[] = []

const SEL3 = { id: 's3', label: 'Shared three', prompt: 'npm test', scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB', 'cfgC'], target: 'partner', hasSecretArg: true }
const SEL2 = { id: 's2', label: 'Shared two', prompt: 'npm run build', scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'], target: 'partner' }
const ONE = { id: 'c1', label: 'Only here', prompt: 'npm run lint', scope: 'config', configId: 'cfg', target: 'partner' }
const LOCAL_CLAUDE = { id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', configId: 'cfg' }
const BAR_STATE: Rec = { collapsedSectionIds: [], barCollapsed: false, overflow: 'fold', hiddenCoreTools: { everywhere: [], bySession: {} } }

const store = {
  addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(),
  moveCommand: vi.fn(), setCommandSection: vi.fn(), togglePinned: vi.fn(), clearReview: vi.fn(),
  addSection: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
}

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: [LOCAL_CLAUDE], activeSessionId: 's-1', updateSession: vi.fn() })
  const useSessionStore = Object.assign((sel: any) => sel(state()), { getState: state })
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/commandStore', () => {
  const snapshot = () => ({ commands: COMMANDS, sections: [], ...store })
  const useCommandStore = Object.assign(() => snapshot(), { getState: snapshot })
  return { useCommandStore }
})
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: BAR_STATE, toggleSection: vi.fn(), setOverflow: vi.fn(), hideCoreTool: vi.fn(), showCoreTool: vi.fn(), setBarCollapsed: vi.fn() }),
}))
const webviewState = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), setOpen: vi.fn(), bySessionId: {} }
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: Object.assign((sel: any) => sel(webviewState), { getState: () => webviewState }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/ToolbarPopup', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({ default: () => null }))

const credDelete = vi.fn(() => Promise.resolve(true))
const notesApi = { list: vi.fn(() => Promise.resolve([])), load: vi.fn(() => Promise.resolve('')), save: vi.fn(() => Promise.resolve(true)), delete: vi.fn(() => Promise.resolve(true)) }
const canvasApi = {
  listAll: vi.fn(() => Promise.resolve([])),
  getState: vi.fn(() => Promise.resolve(null)),
  reviewGetState: vi.fn(() => Promise.resolve(null)),
}
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: vi.fn() },
  credentials: { save: vi.fn(() => Promise.resolve(true)), delete: credDelete },
  notes: notesApi,
  canvas: { ...((globalThis as any).window.electronAPI?.canvas ?? {}), ...canvasApi },
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')

let container: HTMLDivElement
let root: Root

const mount = async () => {
  await act(async () => { root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', configId: 'cfg', partnerEnabled: true, partnerSessionId: 's-1-partner', onTogglePartner: () => {} } as never)) })
}
const byTestId = (id: string, within: ParentNode = container) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const chip = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-chip"][data-command-id="${id}"]`)
const rightClick = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to right-click')
  act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 20 })) })
}
const click = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to click')
  act(() => { el.click() })
}
/** The Delete card's body for a chip, opened as a user opens it. */
const deleteCardBody = async (id: string): Promise<string> => {
  await mount()
  rightClick(chip(id))
  click(byTestId('menu-delete'))
  const body = byTestId('confirm-delete-body')
  if (!body) throw new Error('expected the delete card')
  return body.textContent ?? ''
}

beforeEach(() => {
  COMMANDS = [SEL3, SEL2, ONE]
  vi.clearAllMocks()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the bar\'s Delete card, for a button that shows in more than one config', () => {
  it('says it disappears from every config it lists, as Settings says it', async () => {
    const body = await deleteCardBody('s3')
    expect(body).toContain('It disappears from its 3 configs.')
    expect(body).not.toContain('this config')
    expect(body).toContain('Its secret is removed from the keychain.')
  })

  it('counts the configs the list holds', async () => {
    expect(await deleteCardBody('s2')).toContain('It disappears from its 2 configs.')
  })

  it('and OK deletes the button and its secret, which is what the card says', async () => {
    await deleteCardBody('s3')
    click(byTestId('confirm-delete-ok'))
    expect(store.removeCommand).toHaveBeenCalledWith('s3')
    expect(credDelete).toHaveBeenCalledWith(commandSecretKey('s3'))
  })

  it('a This config only button still says it disappears from this config', async () => {
    const body = await deleteCardBody('c1')
    expect(body).toContain('It disappears from this config.')
    expect(body).not.toContain('its 1 configs')
  })

  it('a stale list (an older build left it; its first entry is not configId) is not a list: this config', async () => {
    COMMANDS = [{ ...SEL3, configId: 'cfg', configIds: ['cfgB', 'cfgC'] }]
    const body = await deleteCardBody('s3')
    expect(body).toContain('It disappears from this config.')
  })
})
