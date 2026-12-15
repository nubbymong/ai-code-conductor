// @vitest-environment jsdom
/**
 * Command buttons v1 (approved 2026-12-11; ADR-040, PART 2.2 and 2.3): the
 * Partner tool on the command bar's row.
 *
 *   a far tab (a session on another machine), no partner in view: the tool
 *   opens the Partner menu, always (aria-haspopup="menu"); the menu names the
 *   machine by its own name with the card's connection mark, then This
 *   computer with its mark; a place whose terminal is open says "open"; arrow
 *   keys and Escape as every menu of the bar; picking a place shows it
 *   a This computer tab: the tool opens its partner, as it always did; no menu
 *   a partner in view: the tool is green, reads the agent's name, its title
 *   "Back to Claude", and goes back; no menu
 *   otherwise its title is "Partner terminal"; no "this PC" badge, no sentence
 *   a partner button types into the session's machine's partner, showing it
 *   first when this computer's is in view; the bar follows that partner's
 *   connection only
 */
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let COMMANDS: any[] = []
const SSH_SESSION = { sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '/srv/app' } }
let SESSION: Record<string, unknown> = {}
/** The session record's createdAt: each test is its own connection, as a Restart makes one. */
let GEN = 100

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) =>
    sel({ sessions: [{ id: 's-1', label: 't', workingDirectory: 'C:\\work', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', createdAt: 1, ...SESSION }],
      activeSessionId: 's-1', updateSession: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    commands: COMMANDS, sections: [], addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(),
    reorderCommands: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
  }),
}))
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: { collapsedSectionIds: [] }, toggleSection: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: (sel: any) => sel({ startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), bySessionId: {} }),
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
/** main's flow state per PTY id, as `ssh.getState` answers it. */
let FLOW: Record<string, string> = {}
/** The PTY ids main's catch-up answers with `nothing` (a start through the
 *  helper that started nothing, 2.1.3-beta.26 review fix round). */
let NOTHING: Record<string, boolean> = {}
const listeners = new Map<string, Set<(msg: { state: string; info?: string; nothing?: true }) => void>>()
const sshApi = {
  onFlowState: vi.fn((id: string, cb: (msg: { state: string; info?: string; nothing?: true }) => void) => {
    const set = listeners.get(id) ?? new Set()
    set.add(cb)
    listeners.set(id, set)
    return () => { set.delete(cb) }
  }),
  getState: vi.fn(async (id: string) => ({ state: FLOW[id] ?? 'connecting', ...(NOTHING[id] ? { nothing: true as const } : {}) })),
}
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: ptyWrite },
  ssh: sshApi,
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')

let container: HTMLDivElement
let root: Root
const onTogglePartner = vi.fn()
const onShowPartner = vi.fn()

const partnerCmd = { id: 'abc123', label: 'Build', prompt: 'make', scope: 'global', target: 'partner', kind: 'shell', defaultArgs: [] }

function render(props: { inView?: 'session' | 'here' | null; open?: Array<'session' | 'here'> } = {}) {
  const inView = props.inView ?? null
  act(() => {
    root.render(React.createElement(CommandBar, {
      sessionId: 's-1', parentSessionId: 's-1', partnerEnabled: true, partnerSessionId: 's-1-partner',
      isPartnerActive: inView !== null, onTogglePartner,
      partnerInView: inView, openPartners: props.open ?? [], onShowPartner,
    } as never))
  })
}
const tool = () => container.querySelector('[data-testid="partner-toggle"]') as HTMLButtonElement
// The one menu part draws on the page itself (a portal).
const menu = () => document.querySelector('[data-testid="partner-menu"]') as HTMLElement | null
const items = () => Array.from(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
const settle = async () => { await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }) }
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })

beforeEach(() => {
  vi.useFakeTimers()
  ptyWrite.mockClear(); onTogglePartner.mockClear(); onShowPartner.mockClear(); sshApi.onFlowState.mockClear(); sshApi.getState.mockClear()
  listeners.clear()
  FLOW = {}
  NOTHING = {}
  SESSION = { ...SSH_SESSION, createdAt: ++GEN }
  COMMANDS = []
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() }); container.remove()
  vi.useRealTimers()
})

describe('the Partner tool on a far tab, no partner in view', () => {
  it('opens the Partner menu, always: the machine by its own name, then This computer', () => {
    render()
    expect(tool().getAttribute('aria-haspopup')).toBe('menu')
    expect(tool().getAttribute('title')).toBe('Partner terminal')
    expect(tool().textContent).toBe('Partner'.repeat(2)) // ReservedLabel: the measurer and the label
    act(() => { tool().click() })
    expect(onTogglePartner).not.toHaveBeenCalled()
    expect(onShowPartner).not.toHaveBeenCalled()
    expect(menu()).not.toBeNull()
    expect(tool().getAttribute('aria-expanded')).toBe('true')
    expect(items().map((i) => i.dataset.testid)).toEqual(['partner-menu-machine', 'partner-menu-this-computer'])
    expect(items()[0].textContent).toContain('box')
    expect(items()[1].textContent).toContain('This computer')
    // Each place wears the card's mark: the connection's, and this computer's.
    expect(items()[0].querySelector('[data-testid^="place-mark-"]')!.getAttribute('data-testid')).toBe('place-mark-ssh')
    expect(items()[1].querySelector('[data-testid="place-mark-local"]')).not.toBeNull()
    expect(menu()!.hasAttribute('data-item-menu'), 'the one menu part').toBe(true)
  })

  it('opens up from the tool at the window\'s foot, as it did (Command buttons v1), and Escape gives the focus back to the tool', () => {
    render()
    const h = window.innerHeight
    tool().getBoundingClientRect = () => ({ left: 100, right: 180, top: h - 34, bottom: h - 6, width: 80, height: 28, x: 100, y: h - 34, toJSON: () => ({}) }) as DOMRect
    act(() => { tool().focus() })
    act(() => { tool().click() })
    expect(parseFloat(menu()!.style.top), 'above the tool').toBeLessThan(h - 34)
    key(items()[0], 'Escape')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(tool())
    expect(tool().getAttribute('aria-expanded')).toBe('false')
  })

  // One part for the card and the menu (sidebar/Badges.tsx CardConnMark), so a
  // change of the card's mark reaches the menu too: its markup is the card's own.
  it('each place wears the sidebar card\'s own connection mark: the same markup, from the one part', async () => {
    const { CardStatePill } = await import('../../../src/renderer/components/sidebar/Badges')
    const pill = document.createElement('div'); document.body.appendChild(pill)
    const pillRoot = createRoot(pill)
    const markOf = (conn: 'ssh' | 'local') => {
      act(() => { pillRoot.render(React.createElement(CardStatePill, { conn, state: 'idle' })) })
      return pill.querySelector('.st-conn')!.innerHTML
    }
    render()
    act(() => { tool().click() })
    expect(items()[0].querySelector('.st-conn')!.innerHTML).toBe(markOf('ssh'))
    expect(items()[1].querySelector('.st-conn')!.innerHTML).toBe(markOf('local'))
    act(() => { pillRoot.unmount() }); pill.remove()
    // Red before the one part: the menu drew its own copy of the card's markup,
    // which is equal today and drifts when the card's mark changes.
    const menus = readFileSync(resolve(__dirname, '../../../src/renderer/components/command-bar/menus.tsx'), 'utf8')
    expect(menus).toContain('<CardConnMark')
    expect(menus).not.toMatch(/CONN_GLYPH|st-ico-here|st-word/)
  })

  it('a place whose terminal is open says open; the other says nothing', () => {
    render({ open: ['here'] })
    act(() => { tool().click() })
    expect(items()[0].textContent).not.toContain('open')
    expect(items()[1].textContent).toContain('open')
  })

  it('the menu and its two rows keep the approved mockup\'s names', () => {
    render()
    act(() => { tool().click() })
    expect(menu()?.getAttribute('data-ux-id')).toBe('cb-partner-menu')
    expect(items().map((i) => i.getAttribute('data-ux-id'))).toEqual(['cb-partner-remote', 'cb-partner-local'])
  })

  it('picking a place shows it, and the menu closes', () => {
    render()
    act(() => { tool().click() })
    act(() => { items()[1].click() })
    expect(onShowPartner).toHaveBeenCalledWith('here')
    expect(menu()).toBeNull()
    act(() => { tool().click() })
    act(() => { items()[0].click() })
    expect(onShowPartner).toHaveBeenLastCalledWith('session')
  })

  it('arrow keys move between the places; Escape closes it and opens nothing', () => {
    render()
    act(() => { tool().click() })
    expect(document.activeElement).toBe(items()[0])
    key(items()[0], 'ArrowDown')
    expect(document.activeElement).toBe(items()[1])
    key(items()[1], 'ArrowDown')
    expect(document.activeElement).toBe(items()[0])
    key(items()[0], 'Escape')
    expect(menu()).toBeNull()
    expect(onShowPartner).not.toHaveBeenCalled()
  })

  it('no "this PC" badge and no sentence on the tool', () => {
    render()
    expect(container.querySelector('[data-testid="command-machine-badge"]')).toBeNull()
    expect(container.textContent).not.toMatch(/this PC/i)
  })
})

describe('the Partner tool with a partner in view', () => {
  for (const inView of ['session', 'here'] as const) {
    it(`(${inView}) is green, reads the agent's name, its title Back to Claude, and goes back: no menu`, () => {
      render({ inView, open: [inView] })
      expect(tool().hasAttribute('data-on')).toBe(true)
      expect(tool().className).toContain('text-green')
      expect(tool().getAttribute('title')).toBe('Back to Claude')
      expect(tool().textContent).toContain('Claude')
      expect(tool().hasAttribute('aria-haspopup')).toBe(false)
      act(() => { tool().click() })
      expect(onTogglePartner).toHaveBeenCalledTimes(1)
      expect(menu()).toBeNull()
    })
  }
})

describe('the Partner tool\'s right-click menu, in the row\'s own words', () => {
  const rightClick = () => act(() => { container.querySelector('[data-testid="core-tool-partner"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 20 })) })
  // The one menu part draws on the page itself (a portal).
  const coreMenu = () => document.querySelector('[data-testid="core-tool-menu"]') as HTMLElement | null
  const coreItems = () => Array.from(coreMenu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])

  it('a far tab lists its two places, the machine by its own name then This computer, and picking one shows it', () => {
    render()
    rightClick()
    expect(coreMenu()!.querySelector(':scope > .svc-ml')!.textContent).toBe('Partner')
    expect(coreMenu()!.textContent).not.toMatch(/partner shell|main terminal/i)
    expect(coreItems().slice(0, 2).map((i) => [i.dataset.testid, i.textContent])).toEqual([
      ['menu-partner-machine', 'box'],
      ['menu-partner-this-computer', 'This computer'],
    ])
    act(() => { coreItems()[1].click() })
    expect(onShowPartner).toHaveBeenCalledWith('here')
    expect(onTogglePartner).not.toHaveBeenCalled()
    expect(coreMenu()).toBeNull()
  })

  it('with a partner in view it offers the way back by the agent\'s name, as the tool\'s own title does', () => {
    render({ inView: 'here', open: ['here'] })
    rightClick()
    expect(coreItems()[0].dataset.testid).toBe('menu-partner-toggle')
    expect(coreItems()[0].textContent).toBe('Back to Claude')
    expect(tool().getAttribute('title')).toBe('Back to Claude')
  })
})

describe('the Partner tool on a This computer tab', () => {
  it('opens its partner as it always did: no menu, no aria-haspopup', () => {
    SESSION = { sessionType: 'local', createdAt: ++GEN }
    render()
    expect(tool().hasAttribute('aria-haspopup')).toBe(false)
    expect(tool().getAttribute('title')).toBe('Partner terminal')
    act(() => { tool().click() })
    expect(onTogglePartner).toHaveBeenCalledTimes(1)
    expect(menu()).toBeNull()
  })
})

describe('a partner button on a far tab with this computer\'s partner in view', () => {
  it('shows the session\'s machine\'s partner, then types into it once it is at its shell', async () => {
    COMMANDS = [partnerCmd]
    FLOW = { 's-1-partner': 'shell-only' }
    render({ inView: 'here', open: ['here', 'session'] })
    await settle()
    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Build')) as HTMLButtonElement
    act(() => { btn.click() })
    expect(onShowPartner).toHaveBeenCalledWith('session')
    act(() => { vi.advanceTimersByTime(500) })
    expect(ptyWrite.mock.calls.map((c) => c[0])).toEqual(['s-1-partner'])
  })

  it('the bar follows the connection of the session\'s machine\'s partner only', async () => {
    render({ inView: 'here', open: ['here'] })
    await settle()
    const followed = sshApi.onFlowState.mock.calls.map((c) => c[0])
    expect(followed).toContain('s-1-partner')
    expect(followed).not.toContain('s-1-partner-here')
  })
})
