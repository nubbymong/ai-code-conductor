// @vitest-environment jsdom
/**
 * #848: WHO ASKS for the earlier lines. The real TerminalView, the real reader (terminal/terminalReader.ts) and main's
 * real copy (src/main/session-copy.ts), with @xterm/headless as the terminal, given the wheel and Shift+Page Up as the
 * app's xterm takes them. Only the person asks: their wheel, Shift+Page Up, the scroll bar or a drag. Output that
 * scrolls, a line trimmed at the top and a size change never do, though each moves a view too.
 *
 * Harness: terminalview-earlier-lines.test.tsx's stand-ins for what is not under test.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { beginCopy, copyOf, copyOutput, releaseCopy } from '../../../src/main/session-copy'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  const sessionState: any = { sessions: [] as any[], activeSessionId: 's-1', updateSession: () => {} }
  const settings: any = { settings: { terminal: {}, loggingEnabled: true } }
  const toasts: any[] = []
  const toggled: Array<[string, string]> = []
  /** Every terminal made: the tab's first, then one for each reading. */
  const terms: any[] = []
  return { sessionState, settings, toasts, toggled, terms }
})

vi.mock('@xterm/xterm', async () => {
  const { Terminal: Headless } = await import('@xterm/headless')
  class ViewTerminal extends Headless {
    element: HTMLElement | null = null
    gone = false
    keys: ((e: KeyboardEvent) => boolean) | null = null
    constructor(options: Record<string, unknown> = {}) {
      super({ ...options, allowProposedApi: true, logLevel: 'off' } as never)
      H.terms.push(this)
    }
    /** As xterm in the app: its own element moves its view by the wheel (a program that takes the mouse has the wheel)
     *  and by Shift+Page Up and Down, after whoever listens in front of it. */
    open(pane: HTMLElement): void {
      const el = pane.ownerDocument.createElement('div')
      el.className = 'terminal xterm'
      el.addEventListener('wheel', (e) => { if (this.modes.mouseTrackingMode === 'none') this.scrollLines(Math.sign((e as WheelEvent).deltaY) * 3) })
      el.addEventListener('keydown', (e) => {
        const k = e as KeyboardEvent
        if (this.keys && !this.keys(k)) return
        if (k.shiftKey && (k.key === 'PageUp' || k.key === 'PageDown')) this.scrollPages(k.key === 'PageUp' ? -1 : 1)
      })
      pane.appendChild(el)
      this.element = el
    }
    dispose(): void { this.gone = true; super.dispose() }
    attachCustomKeyEventHandler(cb: (e: KeyboardEvent) => boolean): void { this.keys = cb }
    attachCustomWheelEventHandler(): void {}
    registerLinkProvider(): { dispose(): void } { return { dispose() {} } }
    loadAddon(): void {}
    focus(): void {}
    refresh(): void {}
    paste(): void {}
    hasSelection(): boolean { return false }
    getSelection(): string { return '' }
    clearSelection(): void {}
  }
  return { Terminal: ViewTerminal }
})
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() { H.terms[0]?.resize(80, 24) }
    proposeDimensions() { return { cols: 80, rows: 24 } }
  },
}))
vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {} }))
vi.mock('../../../src/renderer/components/terminal/terminalWebgl', () => ({
  installWebglWithRecovery: () => ({ dispose() {}, clearTextureAtlas: () => false, isActive: () => false }),
  createAtlasResync: () => () => {},
}))
vi.mock('../../../src/renderer/components/terminal/atlasCoordinator', () => ({
  atlasCoordinator: { register: () => () => {}, notifyCleared: () => {}, resyncIfBehind: () => {} },
}))
vi.mock('../../../src/renderer/components/terminal/staleGlyphRepaint', () => ({
  createStaleGlyphRepainter: () => ({ schedule() {}, settle() {}, settleStrong() {}, strongIfStale() {}, dispose() {} }),
  shouldRepaintOnOutput: () => false,
  shouldSoftRepaintOnOutput: () => false,
  outputRepaintIntervalMs: () => 1000,
  ACTIVATION_MAX_STALE_MS: 1000,
  WHEEL_ACTIVE_MS: 100,
}))
vi.mock('../../../src/renderer/components/terminal/terminalTheme', () => ({ getTerminalTheme: () => ({ background: '#000000' }) }))
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({ installTerminalKeybindings: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/repaintRegistry', () => ({
  registerRepainter: () => () => {},
  requestResync: () => {},
  scheduleBleedRepaints: () => {},
}))
vi.mock('../../../src/renderer/components/terminal/geometryResync', () => ({
  createGeometryResync: () => ({ fire() {}, dispose() {} }),
}))
vi.mock('../../../src/renderer/stores/altPane', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toggleAltPane: (id: string, pane: string) => { H.toggled.push([id, pane]) },
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({ persistLastUsedAccount: () => {}, persistSessionProviderAccount: () => Promise.resolve() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: () => true,
  markSpawned: () => {},
  isCurrentSpawn: () => true,
  clearSpawned: () => {},
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
vi.mock('../../../src/renderer/utils/sessionLaunch', () => ({ shouldGateAccountChoice: () => false, formatSpawnError: () => '' }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: Object.assign((sel: any) => sel(H.settings), { getState: () => H.settings }),
  DEFAULT_TERMINAL_SETTINGS: {},
  gpuRenderingEnabled: () => false,
}))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, notice: unknown) => { H.toasts.push({ id, notice }) },
    resolve: (id: string, origin: string) => { H.toasts.push({ id, resolved: origin }) },
  }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', async () => {
  const R = await import('react')
  return { ScrollToBottomButton: (p: { onClick: () => void }) => R.createElement('button', { title: 'Scroll to bottom', onClick: p.onClick }) }
})
vi.mock('../../../src/renderer/components/terminal/lineSelectionKeep', () => ({ keepLineSelection: () => ({ dispose() {} }) }))
vi.mock('../../../src/renderer/components/terminal/lineStorage', () => ({ keepLinesAtWidth: () => ({ dispose() {} }) }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))

const dataListeners = new Map<string, (data: string) => void>()
const earlierListeners = new Map<string, (message: unknown) => void>()
/** Each question's `all`. */
const asked: boolean[] = []
let held = false
const deliver = (all: boolean): void => {
  const to = earlierListeners.get('s-1')
  const c = copyOf('s-1', all)!
  for (const p of c.parts) to?.({ kind: 'part', ...p })
  to?.({ kind: 'end', word: c.word, alternate: c.alternate })
}
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    earlier: (_id: string, all: boolean) => { asked.push(all); if (!held) setTimeout(() => deliver(all), 0) },
    onEarlier: (id: string, cb: (m: unknown) => void) => { earlierListeners.set(id, cb); return () => { earlierListeners.delete(id) } },
    spawn: vi.fn(async () => ({ started: true })),
    onData: (id: string, cb: (data: string) => void) => { dataListeners.set(id, cb); return () => { dataListeners.delete(id) } },
    onReplayAtHolderSize: () => () => {},
    onExit: () => () => {},
  },
  ptyIntegrity: { report: vi.fn() },
  clipboard: { readText: vi.fn(async () => ''), saveImage: vi.fn() },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const drawn = (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number
;(window as any).requestAnimationFrame = drawn
;(globalThis as any).requestAnimationFrame = drawn
;(window as any).cancelAnimationFrame = (id: number) => clearTimeout(id)
;(globalThis as any).cancelAnimationFrame = (id: number) => clearTimeout(id)

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')

let container: HTMLDivElement
let root: Root
const live = () => H.terms[0]
const element = () => live().element as HTMLElement
const at = () => live().buffer.active.viewportY as number
/** The readings started: each draws a terminal of its own. */
const readings = () => H.terms.length - 1
const loading = () => H.toasts.filter((t) => t.notice?.text === 'Loading').length
const row = () => container.querySelector('[data-testid="earlier-row"]')
const parsed = () => new Promise<void>((done) => live().write('', done))

async function until(what: () => boolean, message: string, ms = 60_000): Promise<void> {
  const end = performance.now() + ms
  while (!what()) {
    if (performance.now() > end) throw new Error(`timed out: ${message}`)
    await act(async () => { await sleep(1) })
  }
}
/** What was started by the last step has run: a question, a reading, a toast. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await act(async () => { await sleep(1) })
  await until(() => H.terms.slice(1).every((t) => t.gone) || container.querySelector('[data-testid="earlier-reader"]') !== null, 'the readings are over')
}

/** A chunk the tab is sent: main's copy takes it, then the view. */
async function send(data: string): Promise<void> {
  copyOutput('s-1', data)
  await act(async () => { dataListeners.get('s-1')!(data); await sleep(0) })
  await parsed()
}
const numbered = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}\r\n`).join('')
/** `count` lines, a chunk each, as a program at work prints them. */
async function print(count: number, from = 10_000): Promise<void> {
  for (let i = 0; i < count; i++) await send(`line ${from + i}\r\n`)
}

const wheel = async (deltaY = -100): Promise<void> => {
  await act(async () => { element().dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true })); await sleep(0) })
}
const shiftPageUp = async (held: KeyboardEventInit = {}): Promise<void> => {
  await act(async () => { element().dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', shiftKey: true, bubbles: true, ...held })); await sleep(0) })
}
const press = async (): Promise<void> => { await act(async () => { element().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })); await sleep(0) }) }
const release = async (): Promise<void> => { await act(async () => { window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 })); await sleep(0) }) }
/** The person turns the wheel up until the view is at its first row. */
async function wheelToTop(): Promise<void> {
  for (let i = 0; i < 600 && at() > 0; i++) await wheel()
  expect(at(), 'premise: at the first row').toBe(0)
  await settle()
}

beforeEach(async () => {
  H.terms.length = 0
  H.toasts.length = 0
  H.toggled.length = 0
  asked.length = 0
  held = false
  dataListeners.clear()
  earlierListeners.clear()
  ;(window as any).electronPlatform = 'linux'
  H.sessionState.sessions = [{ id: 's-1', label: 'one', workingDirectory: 'C:/proj', color: '#89b4fa', provider: 'claude', shellOnly: false, sessionType: 'local' }]
  beginCopy('s-1', 80, 24)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(React.createElement(TerminalView as any, { sessionId: 's-1', cwd: 'C:/proj', isActive: true, shellOnly: false, provider: 'claude' })) })
  await until(() => dataListeners.has('s-1') && earlierListeners.has('s-1') && live()?.element !== null, 'the terminal is built')
  await act(async () => { await sleep(20) })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  releaseCopy('s-1')
})

describe('only the person asks for the earlier lines', () => {
  it('the view at the top with nothing older held: 200 lines of output give no question, no hidden terminal and no Loading', async () => {
    await send(numbered(1, 300))
    await wheelToTop()
    expect([asked.length, readings()], 'premise: the person was answered once').toEqual([1, 1])
    const said = loading()
    await print(200)
    await settle()
    expect([asked.length, readings(), loading()]).toEqual([1, 1, said])
  }, 60_000)

  it('a wheel notch at the top asks once, a second one while nothing new came asks nothing, and after more came it asks again', async () => {
    await send(numbered(1, 300))
    await wheelToTop()
    await wheel()
    await settle()
    expect(asked).toEqual([false])
    await send('one more\r\n')
    await wheel()
    await settle()
    expect(asked).toEqual([false, false])
  }, 60_000)

  it('Shift+Page Up at the first row asks, though the view cannot move', async () => {
    await send(numbered(1, 10))
    expect([at(), live().buffer.active.baseY], 'premise: nothing above the screen').toEqual([0, 0])
    await shiftPageUp()
    await settle()
    expect(asked).toEqual([false])
  }, 60_000)

  // xterm moves a page on Shift with Page Up or Down whatever else is held, so those ask as well.
  it.each([['Ctrl', { ctrlKey: true }], ['Alt', { altKey: true }], ['the Windows or Command key', { metaKey: true }]])('Shift+Page Up with %s held as well asks too', async (_name, held) => {
    await send(numbered(1, 10))
    await shiftPageUp(held)
    await settle()
    expect(asked).toEqual([false])
  }, 60_000)

  it('the scroll bar or a drag asks at the release, when the view is above where it was pressed', async () => {
    await send(numbered(1, 300))
    await press()
    act(() => { live().scrollLines(-250) })
    await settle()
    expect(asked, 'not while it is held').toEqual([])
    await release()
    await settle()
    expect(asked).toEqual([false])
  }, 60_000)

  it('a click while a full terminal prints, and a size change, ask nothing', async () => {
    await send(numbered(1, 1300))
    // (Put there by hand, not by the person.)
    act(() => { live().scrollToLine(60) })
    await settle()
    const before = asked.length
    await press()
    await print(5)
    expect(at(), 'premise: each line trimmed takes the view up with its text').toBe(55)
    await release()
    await settle()
    act(() => { live().resize(70, 24) })
    await print(3)
    await settle()
    expect(asked.length).toBe(before)
    expect(before).toBe(0)
  }, 60_000)

  it('a program that takes the mouse keeps its wheel', async () => {
    await send(`\x1b[?1000h${numbered(1, 10)}`)
    await wheel()
    await settle()
    expect(asked).toEqual([])
  }, 60_000)
})

/** A working row drawn again `n` times where it stands, three rows above the cursor. */
const working = (n: number): string => Array.from({ length: n }, (_, i) => `\x1b[3A\r\x1b[38;2;215;119;87m\u273b\x1b[39m Working (${i % 100}s)\x1b[K\r\n\n\n`).join('')

describe('with earlier output no longer held, the row at the live top stays', () => {
  it('while output scrolls, and while a new reading is under way', async () => {
    await send(numbered(1, 1500))
    await send('working\r\n\r\n\r\n')
    // What fills main's copy past its bound: redraws of one row, which the terminal would keep nothing of.
    const redraws = working(2000)
    for (let i = 0; i < 100; i++) copyOutput('s-1', redraws)
    expect(copyOf('s-1')!.word, 'premise').toBe('dropped')
    await wheelToTop()
    await until(() => row() !== null, 'the row stands')
    expect(asked).toEqual([false, true])
    for (let i = 0; i < 20; i++) {
      await send(`more ${i}\r\n`)
      expect([row() !== null, at()], `after line ${i}`).toEqual([true, 0])
    }
    await settle()
    expect(asked).toEqual([false, true])
    held = true
    await wheel()
    await settle().catch(() => {})
    expect(asked).toEqual([false, true, false])
    expect(row(), 'while the new reading is under way').not.toBeNull()
    held = false
    await act(async () => { deliver(false); await sleep(0) })
    await until(() => asked.length === 4, 'the newest part holds nothing older, so the whole is asked')
    await settle()
    expect(row()).not.toBeNull()
  }, 180_000)
})
