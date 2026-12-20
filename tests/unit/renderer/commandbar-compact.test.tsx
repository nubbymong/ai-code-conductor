// @vitest-environment jsdom
/**
 * The command bar's Compact view (2.1.3-beta.37, lane CBC). The owner, 12
 * Dec: a compact view for the command bar where each button shows its
 * symbol and its name is hidden, so more fit, the size of the Announce
 * button, which should stand out.
 *
 * Compact is one switch in the bar's own right-click menu, kept with the
 * bar's other view state (commandBarStore `compact`; the store's own test
 * pins it across a reload). On: every command button is its symbol alone
 * (its icon, its letter tile, a page's globe) in one square the size of
 * Announce, named by its aria-label and its hover; the all-sessions, secret
 * and This computer marks stay, as corner marks; Announce keeps its accent
 * and its place first. The row folds by the squares' own width, so more
 * buttons fit before "N more", whose list still names each; every press runs
 * as before. Off: the bar of today.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Mutable fixtures: a test sets them BEFORE rendering; the store mocks read
// them at call time.
let COMMANDS: Array<Record<string, unknown>> = []
let SESSIONS: Array<Record<string, unknown>> = []
let BAR_STATE: Record<string, unknown> = {}

const LOCAL = { id: 's-1', label: 'Box', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', configId: 'cfg', shellOnly: false }
const OTHER = { ...LOCAL, id: 's-2', label: 'Other', configId: 'cfg-2' }
const FAR = { ...LOCAL, sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' } }
const ASK = { id: 's-1', label: 'Ask Conductor', kind: 'ask', workingDirectory: '/help', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet' }
const freshBarState = (over: Record<string, unknown> = {}) => ({ collapsedSectionIds: [], barCollapsed: false, hiddenCoreTools: { everywhere: [], bySession: {} }, ...over })

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: SESSIONS, activeSessionId: 's-1', updateSession: vi.fn() })
  return { useSessionStore: Object.assign((sel: any) => sel(state()), { getState: state }) }
})

const storeFns = {
  addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(),
  moveCommand: vi.fn(), setCommandSection: vi.fn(), togglePinned: vi.fn(), clearReview: vi.fn(),
  addSection: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
}
vi.mock('../../../src/renderer/stores/commandStore', () => {
  const state = () => ({ commands: COMMANDS, sections: [], ...storeFns })
  return { useCommandStore: Object.assign((sel?: any) => (sel ? sel(state()) : state()), { getState: state }) }
})

const barFns = { toggleSection: vi.fn(), setCompact: vi.fn(), hideCoreTool: vi.fn(), showCoreTool: vi.fn(), setBarCollapsed: vi.fn() }
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: BAR_STATE, ...barFns, announceDraft: '', setAnnounceDraft: vi.fn() }),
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
vi.mock('../../../src/renderer/components/LogsButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({ default: () => null }))

const ptyWrite = vi.fn()
const submitPrompt = vi.fn(async () => ({ outcome: 'sent' }))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: ptyWrite },
  credentials: { save: vi.fn(), delete: vi.fn() },
  // The Notes tool in Core lists names on mount; a never-settling list keeps it quiet.
  notes: { list: vi.fn(() => new Promise(() => {})), save: vi.fn(), delete: vi.fn() },
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { CommandChip, CHIP_CLASS } = await import('../../../src/renderer/components/command-bar/chips')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { BROADCAST_PILL_LABEL } = await import('../../../src/renderer/lib/commandBroadcast')

let container: HTMLDivElement
let root: Root
let layoutSpy: ReturnType<typeof vi.spyOn> | null = null

const render = (props: Record<string, unknown> = {}) => {
  act(() => {
    root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', configId: 'cfg', ...props } as never))
  })
}
const remount = (props: Record<string, unknown> = {}) => {
  act(() => { root.unmount() })
  root = createRoot(container)
  render(props)
}
// A menu is the one menu part, drawn on the page itself (a portal): looked up on the whole document.
const byTestId = (id: string, within: ParentNode = document) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const allByTestId = (id: string, within: ParentNode = container) => Array.from(within.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`))
const chips = (within: ParentNode = container) => allByTestId('command-chip', within)
const chipById = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-chip"][data-command-id="${id}"]`)
const click = (el: Element | null | undefined, init: MouseEventInit = {}) => {
  expect(el, 'element to click').toBeTruthy()
  act(() => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })) })
}
const rightClick = (el: Element | null | undefined) => {
  expect(el, 'element to right-click').toBeTruthy()
  act(() => { el!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })) })
}
const tokens = (el: Element) => el.className.split(/\s+/).filter(Boolean)
const styleOf = (el: HTMLElement) => [el.style.color, el.style.background, el.style.backgroundColor, el.style.borderColor].join(' ')

/** n loose Global prompts g1..gn, "Global 1".. "Global n". */
const globals = (n: number) => Array.from({ length: n }, (_, k) => k + 1).map((i) => ({ id: `g${i}`, label: `Global ${i}`, prompt: `say ${i}`, scope: 'global', order: i }))

/**
 * jsdom lays nothing out, and the folding hook reads a zero-width row as
 * "nothing to fold". This stub gives the row a width and sits the chips left
 * to right in DOM order, each as wide as it is drawn: a square (a chip that
 * carries data-compact) 28 px, a chip with its name 110 px, 4 px apart, so
 * a folded chip leaves the DOM and the rest slide left as a flex row would.
 */
const SQUARE = 28
const WIDE = 110
const GAP = 4
const installLayout = (rowWidth = 600) => {
  const zero = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }
  const box = (left: number, width: number) => ({ ...zero, left, x: left, right: left + width, width, bottom: 28, height: 28 }) as DOMRect
  layoutSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const testid = this.getAttribute('data-testid')
    if (testid === 'command-row') return box(0, rowWidth)
    if (testid === 'command-chip') {
      const row = this.closest('[data-testid="command-row"]')
      const all = row ? Array.from(row.querySelectorAll('[data-testid="command-chip"]')) : []
      const i = all.indexOf(this)
      if (i === -1) return zero as DOMRect
      const width = (el: Element) => (el.hasAttribute('data-compact') ? SQUARE : WIDE)
      let left = 0
      for (let k = 0; k < i; k++) left += width(all[k]) + GAP
      return box(left, width(this))
    }
    return zero as DOMRect
  })
}

beforeEach(() => {
  COMMANDS = []
  SESSIONS = [LOCAL]
  BAR_STATE = freshBarState()
  ptyWrite.mockClear()
  submitPrompt.mockClear()
  ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite }
  for (const f of Object.values(storeFns)) f.mockClear()
  for (const f of Object.values(barFns)) f.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  layoutSpy?.mockRestore()
  layoutSpy = null
})

describe('the switch: Compact, in the bar\'s own menu', () => {
  it('sits after Add section and before Show hidden tools (the row choice that came before it is gone); unticked while off; a press turns it on and closes the menu', () => {
    COMMANDS = globals(2)
    render()
    rightClick(byTestId('command-bar'))
    const menu = byTestId('bar-menu')!
    const item = byTestId('bar-compact', menu)
    expect(item, 'the Compact item').not.toBeNull()
    expect(item!.getAttribute('role')).toBe('menuitemcheckbox')
    expect(item!.getAttribute('aria-checked')).toBe('false')
    expect(byTestId('menu-tick', item!)!.style.opacity, 'its tick is drawn and unseen').toBe('0')
    const order = Array.from(menu.querySelectorAll<HTMLElement>('[data-testid]')).map((e) => e.dataset.testid)
    expect(order).not.toContain('bar-overflow-fold')
    expect(order).not.toContain('bar-overflow-wrap2')
    expect(order.indexOf('bar-add-section')).toBeLessThan(order.indexOf('bar-compact'))
    expect(order.indexOf('bar-compact')).toBeLessThan(order.indexOf('bar-show-hidden'))
    click(item)
    expect(barFns.setCompact).toHaveBeenCalledWith(true)
    expect(byTestId('bar-menu')).toBeNull()
  })

  it('is named Compact view, as the sidebar\'s own switch is: the status strip\'s Compact compacts the conversation', () => {
    COMMANDS = globals(2)
    render()
    rightClick(byTestId('command-bar'))
    expect(byTestId('bar-compact')!.textContent).toBe('Compact view')
  })

  it('ticked while on; a press turns it off', () => {
    COMMANDS = globals(2)
    BAR_STATE = freshBarState({ compact: true })
    render()
    rightClick(byTestId('command-bar'))
    const item = byTestId('bar-compact')!
    expect(item.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('menu-tick', item)!.style.opacity, 'its tick is seen').toBe('1')
    click(item)
    expect(barFns.setCompact).toHaveBeenCalledWith(false)
  })

  it('the arrow keys of the menu reach it, as they reach the rest of its items', () => {
    COMMANDS = globals(2)
    render()
    rightClick(byTestId('command-bar'))
    const menu = byTestId('bar-menu')!
    const item = byTestId('bar-compact', menu)!
    for (let i = 0; i < 12 && document.activeElement !== item; i++) {
      act(() => { menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    }
    expect(document.activeElement).toBe(item)
  })

  it('the slim Ask Conductor bar draws no command buttons, so it does not offer Compact', () => {
    SESSIONS = [ASK]
    render({ configId: undefined })
    rightClick(byTestId('command-bar'))
    expect(byTestId('bar-menu')).not.toBeNull()
    expect(byTestId('bar-compact')).toBeNull()
  })
})

describe('Compact on: each button is its symbol, in a square the size of Announce', () => {
  it('the name leaves the chip, and stays its accessible name and its hover', () => {
    COMMANDS = [
      { id: 'r', label: 'Review the diff', prompt: 'review', scope: 'global', icon: 'search', color: '#89B4FA' },
      { id: 'b', label: 'Build it', prompt: 'npm run build', scope: 'config', configId: 'cfg', kind: 'shell', target: 'partner', color: '#F9E2AF' },
    ]
    BAR_STATE = freshBarState({ compact: true })
    render({ partnerEnabled: true, onTogglePartner: vi.fn(), partnerSessionId: 's-1-partner' })
    expect(chips()).toHaveLength(2)
    for (const [id, label] of [['r', 'Review the diff'], ['b', 'Build it']]) {
      const c = chipById(id)!
      expect(byTestId('command-chip-label', c), `${id}: no name drawn`).toBeNull()
      expect(c.textContent).not.toContain(label)
      expect(c.getAttribute('aria-label')).toBe(label)
      expect(c.getAttribute('title')).toBe(label)
    }
  })

  it('every chip is the one square Announce is: the same size classes, w-7 by h-7, nothing that grows with a name or a mark', () => {
    COMMANDS = [
      ...globals(2),
      { id: 'all', label: 'Review all', prompt: 'review the open diff', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true },
      { id: 'sec', label: 'Deploy', prompt: './deploy.sh', scope: 'global', kind: 'shell', target: 'partner', defaultArgs: ['-t {secret}'], hasSecretArg: true, pinned: true },
      { id: 'pg', label: 'Docs', prompt: '', scope: 'global', kind: 'page', pageUrl: 'https://example.com' },
    ]
    BAR_STATE = freshBarState({ compact: true })
    render({ partnerEnabled: true, onTogglePartner: vi.fn(), partnerSessionId: 's-1-partner' })
    const announce = byTestId('command-announce')!
    expect(tokens(announce)).toEqual(expect.arrayContaining(['w-7', 'h-7', 'justify-center']))
    expect(tokens(announce)).not.toContain('px-2')
    expect(chips()).toHaveLength(5)
    for (const c of chips()) {
      expect(c.className, c.dataset.commandId).toBe(announce.className)
      expect(c.hasAttribute('data-compact')).toBe(true)
    }
  })

  it('the symbol keeps the button\'s colour: its icon, its letter tile with no icon, a page\'s globe', () => {
    COMMANDS = [
      { id: 'ic', label: 'Find', prompt: 'find', scope: 'global', icon: 'search', color: '#A6E3A1' },
      { id: 'mo', label: 'Lint', prompt: 'lint', scope: 'global', color: '#F38BA8' },
      { id: 'pg', label: 'Docs', prompt: '', scope: 'global', kind: 'page', pageUrl: 'https://example.com', color: '#94E2D5' },
    ]
    BAR_STATE = freshBarState({ compact: true })
    render()
    const glyph = byTestId('command-icon-glyph', chipById('ic')!)!
    expect(glyph.getAttribute('stroke')).toBe('#A6E3A1')
    const tile = chipById('mo')!
    expect(byTestId('command-icon-glyph', tile)).toBeNull()
    expect(tile.textContent).toBe('L')
    expect(byTestId('command-page-glyph', chipById('pg')!)!.getAttribute('stroke')).toBe('#94E2D5')
  })

  it('the keyboard focus ring is the same in both modes', () => {
    COMMANDS = globals(1)
    render()
    expect(tokens(chipById('g1')!)).toContain('focus-ring')
    BAR_STATE = freshBarState({ compact: true })
    remount()
    expect(tokens(chipById('g1')!)).toContain('focus-ring')
    expect(tokens(byTestId('command-announce')!)).toContain('focus-ring')
  })
})

describe('Compact on: the marks that matter stay, in the corners', () => {
  const far = sessionCapabilities(FAR as never, 'build-box')
  const near = sessionCapabilities(LOCAL as never)
  const drawChip = (cmd: Record<string, unknown>, caps: ReturnType<typeof sessionCapabilities>) => {
    act(() => { root.render(React.createElement(CommandChip, { cmd: cmd as never, caps, compact: true, onClick: () => {}, onContextMenu: () => {} } as never)) })
    return byTestId('command-chip')!
  }

  it('a button with a secret, set to This computer on a far tab: the secret mark top right, This computer bottom right; its hover is its name, then its place', () => {
    const c = drawChip({ id: 'd', label: 'Deploy', prompt: './deploy.sh', scope: 'global', kind: 'shell', target: 'partner', place: 'here', defaultArgs: ['-t {secret}'], hasSecretArg: true }, far)
    const secret = byTestId('command-corner-secret', c)!
    expect(secret, 'the secret mark').not.toBeNull()
    expect(secret.getAttribute('data-corner')).toBe('top-right')
    const here = byTestId('command-here-mark', c)!
    expect(here, 'the This computer mark').not.toBeNull()
    expect(here.getAttribute('aria-label')).toBe('This computer')
    expect(here.getAttribute('data-corner')).toBe('bottom-right')
    expect(c.getAttribute('aria-label')).toBe('Deploy')
    expect(c.getAttribute('title')).toBe('Deploy · This computer')
  })

  it('a button holding named secrets only (2.1.3-beta.38) wears the secret mark too', () => {
    const c = drawChip({ id: 'n', label: 'Fetch', prompt: 'fetch --key {secret:KEY}', scope: 'global', kind: 'shell', target: 'partner', secrets: [{ id: 'bb22', name: 'KEY' }] }, near)
    expect(byTestId('command-corner-secret', c), 'the secret mark').not.toBeNull()
  })

  it('a button that sends to every open session: the all mark top left, named as the pill is, in place of the pill', () => {
    const c = drawChip({ id: 'a', label: 'Review all', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }, near)
    const all = byTestId('command-corner-all', c)!
    expect(all, 'the all-sessions mark').not.toBeNull()
    expect(all.getAttribute('data-corner')).toBe('top-left')
    expect(byTestId('command-broadcast-pill', c)).toBeNull()
    expect(c.textContent).not.toContain('all')
  })

  it('the all-sessions mark keeps its meaning: the chip\'s hover says it after the name, and it is the description a screen reader gets, since a button\'s children are not read', () => {
    const c = drawChip({ id: 'a', label: 'Review all', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }, near)
    expect(c.getAttribute('aria-label')).toBe('Review all')
    expect(c.getAttribute('title')).toBe(`Review all · ${BROADCAST_PILL_LABEL}`)
    // The mark is drawn, not spoken: a name of its own would be markup nothing reads.
    const all = byTestId('command-corner-all', c)!
    expect(all.getAttribute('aria-hidden')).toBe('true')
    expect(all.hasAttribute('role')).toBe(false)
    expect(all.hasAttribute('aria-label')).toBe(false)
  })

  it('2.1.3-beta.42 (#819): the hover of a button saved for one side says that side', () => {
    const base = { id: 'a', label: 'Review all', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true } as const
    expect(drawChip({ ...base, broadcastTo: 'remote' }, near).getAttribute('title')).toBe('Review all · Sends to every open session on another machine, or the ones you pick')
    expect(drawChip({ ...base, broadcastTo: 'local' }, near).getAttribute('title')).toBe('Review all · Sends to every open session on this computer, or the ones you pick')
    expect(drawChip({ ...base, broadcastTo: 'nowhere' as never }, near).getAttribute('title')).toBe(`Review all · ${BROADCAST_PILL_LABEL}`)
  })

  it('a button that does not send to every session has no such words in its hover', () => {
    const c = drawChip({ id: 'p', label: 'Lint', prompt: 'npm run lint', scope: 'global', kind: 'shell', target: 'partner' }, near)
    expect(c.getAttribute('title')).not.toContain(BROADCAST_PILL_LABEL)
  })

  it('a plain button on a tab on this computer has no corner marks, and no place in its hover', () => {
    const c = drawChip({ id: 'p', label: 'Lint', prompt: 'npm run lint', scope: 'global', kind: 'shell', target: 'partner' }, near)
    expect(c.querySelectorAll('[data-corner]')).toHaveLength(0)
    expect(c.getAttribute('title')).toBe('Lint')
  })
})

describe('Announce stands apart in both modes', () => {
  for (const compact of [false, true]) {
    it(`Compact ${compact ? 'on' : 'off'}: Announce leads the Global band in its accent outline and fill; no ordinary chip borrows the accent`, () => {
      COMMANDS = [...globals(2), { id: 'all', label: 'Review all', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }]
      BAR_STATE = freshBarState({ compact })
      render()
      const band = byTestId('command-band-global')!
      const announce = band.firstElementChild as HTMLElement
      expect(announce.dataset.testid).toBe('command-announce')
      expect(announce.style.color).toBe('var(--brand)')
      expect(announce.style.borderColor).toBe('var(--brand)')
      expect(announce.style.background).toContain('var(--brand)')
      expect(chips(band)).toHaveLength(3)
      for (const c of chips(band)) expect(styleOf(c), c.dataset.commandId).not.toContain('--brand')
    })
  }
})

describe('the row fits by the squares (D8)', () => {
  it('at one fixed width more buttons fit before "N more": eight with their names fold four, eight squares all fit', () => {
    installLayout(600)
    COMMANDS = globals(8)
    render()
    expect(chips(byTestId('command-band-global')!).map((c) => c.dataset.commandId)).toEqual(['g1', 'g2', 'g3', 'g4'])
    expect(byTestId('command-more-global')!.textContent).toContain('4 more')
    BAR_STATE = freshBarState({ compact: true })
    remount()
    expect(chips(byTestId('command-band-global')!)).toHaveLength(8)
    expect(byTestId('command-more-global')).toBeNull()
  })

  it('turning Compact on re-fits the row: the folds the wide chips needed are not kept', () => {
    installLayout(600)
    COMMANDS = globals(8)
    render()
    expect(chips()).toHaveLength(4)
    BAR_STATE = freshBarState({ compact: true })
    render()
    expect(chips()).toHaveLength(8)
    expect(byTestId('command-more-global')).toBeNull()
    // And off again: the wide chips fold as before.
    BAR_STATE = freshBarState({ compact: false })
    render()
    expect(chips()).toHaveLength(4)
  })

  it('"N more" still lists each folded button by its name', () => {
    installLayout(160)
    COMMANDS = globals(8)
    BAR_STATE = freshBarState({ compact: true })
    render()
    const shown = chips().map((c) => c.dataset.commandId)
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(8)
    click(byTestId('command-more-global'))
    const dlg = byTestId('command-overflow')!
    const items = allByTestId('command-overflow-item', dlg)
    expect(items.length).toBe(8 - shown.length)
    for (const item of items) expect(item.textContent).toContain(`Global ${item.dataset.commandId!.slice(1)}`)
  })
})

describe('every button runs as it did', () => {
  it('a click on a square types its line', () => {
    COMMANDS = globals(1)
    BAR_STATE = freshBarState({ compact: true })
    render()
    click(chipById('g1'))
    expect(ptyWrite).toHaveBeenCalledWith('s-1', 'say 1\r')
  })

  it('a button that sends to every open session asks first, as it does with its name', () => {
    ;(globalThis as any).window.electronAPI.pty = { write: ptyWrite, submitPrompt }
    SESSIONS = [LOCAL, OTHER]
    COMMANDS = [{ id: 'all', label: 'Review all', prompt: 'review the open diff', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }]
    BAR_STATE = freshBarState({ compact: true })
    render()
    click(chipById('all'))
    expect(byTestId('broadcast-chooser')).not.toBeNull()
    expect(submitPrompt).not.toHaveBeenCalled()
    expect(ptyWrite).not.toHaveBeenCalled()
  })

  it('a button with a secret types the reference to it, never the token', () => {
    COMMANDS = [{ id: 'abc123', label: 'Deploy', prompt: './deploy.sh', scope: 'global', kind: 'shell', target: 'partner', defaultArgs: ['-t {secret}'], hasSecretArg: true }]
    BAR_STATE = freshBarState({ compact: true })
    render({ partnerEnabled: true, onTogglePartner: vi.fn(), partnerSessionId: 's-1-partner', isPartnerActive: true })
    click(chipById('abc123'))
    expect(ptyWrite).toHaveBeenCalledTimes(1)
    const [, text] = ptyWrite.mock.calls[0]
    expect(text).toContain('CCC_CMD_SECRET_abc123')
    expect(text).not.toContain('{secret}')
  })
})

describe('Compact off is the bar of today', () => {
  it('a chip keeps its name and its chip class, Announce its chip class, and nothing carries a compact mark', () => {
    COMMANDS = [{ id: 'r', label: 'Review', prompt: 'review', scope: 'global', icon: 'search' }]
    render()
    const c = chipById('r')!
    expect(c.className).toBe(CHIP_CLASS)
    expect(byTestId('command-chip-label', c)!.textContent).toBe('Review')
    expect(c.hasAttribute('aria-label')).toBe(false)
    expect(c.hasAttribute('title')).toBe(false)
    expect(c.hasAttribute('data-compact')).toBe(false)
    expect(byTestId('command-announce')!.className).toBe(CHIP_CLASS)
    expect(byTestId('command-row')!.hasAttribute('data-compact')).toBe(false)
  })

  it('a saved state with no compact field draws the same row as Compact off', () => {
    COMMANDS = [...globals(3), { id: 'all', label: 'Review all', prompt: 'review', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }]
    render()
    const before = byTestId('command-row')!.innerHTML
    BAR_STATE = freshBarState({ compact: false })
    remount()
    expect(byTestId('command-row')!.innerHTML).toBe(before)
  })
})
