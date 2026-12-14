// @vitest-environment jsdom
/**
 * P5.5: a Codex session's model and permissions preset pills.
 *
 * 2.1.3-beta.31 (aicc_planning#538 change 8): the Permissions and Model pills
 * moved from the command row to the session's status strip, beside Compact,
 * where Claude Code's Model pill is, each with its note. The command row is
 * then the same row in every harness: a Codex session's draws no pill, and
 * the same Global buttons as a Claude Code session's, Announce first. The
 * pills' own rules (P3.8 rounds 1 to 3, J4, PM1, PB1, #481) are unchanged and
 * checked here on the strip. The strip shows a Codex session's model once,
 * in its Model pill, not in the telemetry as well. Red on b522f332f (the
 * pills on the command row, none on the strip).
 *
 * The 1024 px guard (the plan's L8 tests; Q23 parked, so the folding rule in
 * useBandFolding.ts is unchanged): a Codex session and a Claude Code session
 * with the same twelve Global buttons, on a 1024 px row, show the same
 * buttons. jsdom lays nothing out, so the row's items are given widths here
 * (each core tool, Announce and any other control before the buttons 28 px,
 * each button 110 px, 4 px gaps), the folding hook measuring them as it would
 * the real row. The widths are chosen so that the base's two pills cross a
 * fold step: the row's eight fixed items take 256 px, six buttons fit with
 * 10 px to spare, and two more items (64 px, the pills b522f332f drew on a
 * Codex row) fold a seventh. The test re-renders the Codex row with that
 * 64 px added to prove it: five buttons, not six, so the same-buttons
 * comparison is the assertion that goes red on b522f332f (fix round 1; it
 * was checked first, before the count of fixed items). A pixel measure of
 * the real row is the e2e spec's (CI only).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// --- store mocks (must precede component import) ---

let mockSessions: Array<any> = []
let mockActiveSessionId: string | null = null
const mockUpdate = vi.fn()
const settingsState: any = { settings: {} }

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: mockSessions, activeSessionId: mockActiveSessionId, updateSession: mockUpdate })
  return { useSessionStore: Object.assign((sel: any) => sel(state()), { getState: state }) }
})

let COMMANDS: Array<Record<string, unknown>> = []
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    commands: COMMANDS,
    sections: [],
    addCommand: vi.fn(),
    updateCommand: vi.fn(),
    removeCommand: vi.fn(),
    reorderCommands: vi.fn(),
    updateSection: vi.fn(),
    removeSection: vi.fn(),
    reorderSections: vi.fn(),
  }),
}))

vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) =>
    sel({
      state: { collapsedSectionIds: [] },
      toggleSection: vi.fn(),
    }),
}))

vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: (sel: any) =>
    sel({
      startActivation: vi.fn(() => 0),
      markAvailable: vi.fn(),
      markFailed: vi.fn(),
      bySessionId: {},
    }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))

vi.mock('../../../src/renderer/stores/tipsStore', () => ({
  trackUsage: vi.fn(),
}))

vi.mock('../../../src/renderer/utils/id', () => ({
  generateId: () => 'test-id',
}))

// The strip's own stores and hooks, as session-status-strip-codex-controls.test.tsx has them.
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({ useCodexReviewUsage: () => null }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, isClaudeCodeTab: () => false }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

// Stub child components that would need full Electron context
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({
  default: () => null,
}))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({
  default: () => null,
}))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({
  default: () => null,
}))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({
  default: () => null,
}))
vi.mock('../../../src/renderer/components/ToolbarPopup', () => ({
  default: () => null,
}))

// Mock window.electronAPI
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  pty: { write: vi.fn() },
}

// Import components AFTER all mocks
const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')

// --- Session factories ---

const mkClaude = () => ({
  id: 's-1',
  label: 't',
  workingDirectory: '/',
  color: '#89b4fa',
  sessionType: 'local' as const,
  provider: 'claude' as const,
  model: 'claude-opus-4-5',
})

const mkCodex = () => ({
  id: 's-1',
  label: 't',
  workingDirectory: '/',
  color: '#89b4fa',
  sessionType: 'local' as const,
  provider: 'codex' as const,
  model: 'codex',
  codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const },
})

// P3.8 round 1 (L1): the model select is for a session with no live run (it
// applies at the next start); a live session's pill opens Codex's own picker.
const mkStopped = () => ({ ...mkCodex(), ptyExited: true })

// --- Test setup ---

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mockUpdate.mockClear()
  COMMANDS = [{ id: 'g1', label: 'Review', prompt: 'review the diff', scope: 'global', kind: 'prompt', target: 'claude' }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11, showModel: true, showEffort: true }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

/** The session's status strip, where the pills are since 2.1.3-beta.31. */
const strip = (sessionId = 's-1') => act(() => { root.render(React.createElement(SessionStatusStrip, { sessionId })) })
const bar = (sessionId = 's-1') => act(() => { root.render(React.createElement(CommandBar, { sessionId, parentSessionId: sessionId, configId: 'cfg' })) })

// --- Tests ---

describe('the pills are on the status strip, not the command row (#538 change 8)', () => {
  it("a Codex session's command row draws no Permissions or Model pill, and no Mode button", () => {
    mockSessions = [{ ...mkCodex(), createdAt: 1000, modelName: 'gpt-6-astra' }]
    mockActiveSessionId = 's-1'
    bar()
    expect(container.querySelectorAll('select')).toHaveLength(0)
    expect(container.querySelector('[data-testid="codex-model-pill"]')).toBeNull()
    expect(container.querySelector('[data-testid="codex-permissions-pill"]')).toBeNull()
    expect(container.textContent).not.toContain('Restart session to apply')
    expect(container.textContent ?? '').not.toContain('Mode')
  })

  it('a Codex session and a Claude Code session with the same Global buttons show the same command row, Announce first', () => {
    const row = () => Array.from(container.querySelector('[data-testid="command-band-global"]')!.children).map((c) => `${c.getAttribute('data-testid')}:${c.textContent}`)
    mockSessions = [mkCodex()]
    bar()
    const codexRow = row()
    act(() => { root.unmount() })
    root = createRoot(container)
    mockSessions = [mkClaude()]
    bar()
    expect(codexRow[0]).toBe('command-announce:')
    expect(codexRow).toEqual(row())
  })

  it.each([
    ['a Claude Code session', mkClaude],
    ['a Codex session', mkCodex],
  ])('aicc_planning#539: Snap\'s menu line names no harness in %s: "a screenshot, sent to the agent" (red on b522f332f)', (_name, mk) => {
    mockSessions = [mk()]
    mockActiveSessionId = 's-1'
    bar()
    const snap = container.querySelector<HTMLElement>('[data-testid="core-tool-snap"]')!
    act(() => { snap.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })) })
    const menu = document.body.querySelector<HTMLElement>('[data-testid="core-tool-menu"]')!
    expect(menu.querySelector('[data-testid="menu-title"]')!.textContent).toBe('Snap')
    expect(menu.querySelector('[data-testid="menu-sub"]')!.textContent).toBe('a screenshot, sent to the agent')
  })

  it('the 1024 px guard: a Codex session and a Claude Code session with the same twelve Global buttons show the same buttons', () => {
    COMMANDS = Array.from({ length: 12 }, (_, i) => ({ id: `g${i + 1}`, label: `Global ${i + 1}`, prompt: `say ${i + 1}`, scope: 'global', kind: 'prompt', target: 'claude', order: i }))
    const TOOL = 28, CHIP = 110, GAP = 4, ROW = 1024
    // The base's two pills on a Codex row, as two more fixed items.
    const PILLS = 2 * (TOOL + GAP)
    const zero = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }
    let fixed = 0
    let extra = 0
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('data-testid') === 'command-row') return { ...zero, right: ROW, width: ROW, bottom: 28, height: 28 } as DOMRect
      if (this.hasAttribute('data-command-id') && this.hasAttribute('data-fold-band')) {
        const row = this.closest('[data-testid="command-row"]')!
        // Every item on the row before the buttons: each core tool, and each
        // other control there (Announce; on b522f332f the Codex pills).
        const items = Array.from(row.querySelectorAll('[data-testid^="core-tool-"], button, select')).filter((el) =>
          !el.closest('[data-command-id]')
          && !(el.matches('button, select') && el.closest('[data-testid^="core-tool-"]'))
          && !!(el.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING))
        fixed = items.length * (TOOL + GAP)
        const i = Array.from(row.querySelectorAll('[data-command-id][data-fold-band]')).indexOf(this)
        const left = fixed + extra + i * (CHIP + GAP)
        return { ...zero, left, x: left, right: left + CHIP, width: CHIP, bottom: 28, height: 28 } as DOMRect
      }
      return zero as DOMRect
    })
    try {
      const shown = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="command-band-global"] [data-testid="command-chip"]')).map((c) => c.dataset.commandId)
      mockSessions = [mkClaude()]
      bar()
      const claude = shown()
      const claudeFixed = fixed
      act(() => { root.unmount() })
      root = createRoot(container)
      mockSessions = [mkCodex()]
      bar()
      const codex = shown()
      const codexFixed = fixed
      expect(claude.length).toBeGreaterThan(0)
      expect(claude.length).toBeLessThan(12)
      expect(codex.length).toBe(claude.length)
      expect(codex).toEqual(claude)
      // The rows' fixed parts: the Codex row has no item the Claude Code row lacks.
      expect(codexFixed).toBeLessThanOrEqual(claudeFixed)
      // The comparison is sensitive to the pills at these widths: the same
      // Codex row with the base's two pills' room taken shows fewer buttons.
      act(() => { root.unmount() })
      root = createRoot(container)
      extra = PILLS
      bar()
      expect(shown().length).toBeLessThan(claude.length)
    } finally {
      spy.mockRestore()
    }
  })

  it("Codex sessions: the strip's permissions pill sits in the controls, before Compact", () => {
    mockSessions = [mkCodex()]
    strip()
    const controls = container.querySelector('[data-testid="strip-controls"]')!
    const pill = controls.querySelector('[data-testid="codex-permissions-pill"]') as HTMLSelectElement
    expect(pill).not.toBeNull()
    expect(pill.value).toBe('standard')
    const compact = controls.querySelector('[title="Compact the conversation"]')!
    expect(pill.compareDocumentPosition(compact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("Codex sessions: the model is shown once, in the strip's Model pill, not in the telemetry too", () => {
    mockSessions = [{ ...mkCodex(), createdAt: 1000, modelName: 'gpt-6-astra', reasoningEffort: 'low' }]
    strip()
    // CXF38: by its registry name, the level after it as on Claude's pill.
    const pill = container.querySelector('[data-testid="codex-model-pill"]')!
    expect(pill.firstChild!.textContent).toBe('GPT-6-Astra')
    expect(pill.querySelector('span')!.textContent).toBe('low')
    expect(container.textContent!.split('GPT-6-Astra')).toHaveLength(2)
  })

  it('Claude sessions: the strip draws no Codex pill, and the bar no Mode button (moved to BottomBar in P4b)', () => {
    mockSessions = [mkClaude()]
    strip()
    expect(container.querySelector('[data-testid="codex-permissions-pill"]')).toBeNull()
    expect(container.querySelector('[data-testid="codex-model-pill"]')).toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    bar()
    const modeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === 'Mode',
    )
    expect(modeBtn).toBeUndefined()
  })

  // P3.8 (row 39): the pill's list is the registry's Codex catalogue, as the
  // session dialog's is (src/renderer/codex-models.ts).
  const modelSelect = () => Array.from(container.querySelectorAll('select')).find((s) =>
    Array.from(s.options).some((o) => o.value === 'gpt-5.2')) as HTMLSelectElement | undefined

  it("Codex sessions: model dropdown offers the registry's Codex models, the session's selected", () => {
    mockSessions = [mkStopped()]
    mockActiveSessionId = 's-1'
    strip()
    const sel = modelSelect()!
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.2'])
    expect(sel.value).toBe('gpt-5.5')
    expect(Array.from(sel.options).map((o) => o.value)).not.toContain('gpt-5.3-codex')
  })

  it("Codex sessions: a session on a model the list no longer offers shows it; one with none shows Default", () => {
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-5.3-codex-spark', permissionsPreset: 'standard' as const } }]
    mockActiveSessionId = 's-1'
    strip()
    expect(modelSelect()!.value).toBe('gpt-5.3-codex-spark')
    act(() => { root.unmount() })
    root = createRoot(container)
    mockSessions = [{ ...mkStopped(), codexOptions: { permissionsPreset: 'standard' as const } }]
    strip()
    expect(modelSelect()!.value).toBe('')
  })

  it('Codex sessions: choosing Default clears the model (no flag at the next start), and a model sets it', () => {
    mockSessions = [mkStopped()]
    mockActiveSessionId = 's-1'
    strip()
    const choose = (v: string) => {
      const sel = modelSelect()!
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      act(() => { setter.call(sel, v); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    choose('')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: undefined, permissionsPreset: 'standard' } })
    choose('gpt-6-astra')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-6-astra', permissionsPreset: 'standard' } })
  })

  it('Codex sessions: a model the session effort does not run drops that effort to Default; one it runs keeps it', () => {
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-6-astra', reasoningEffort: 'ultra' as const, permissionsPreset: 'standard' as const } }]
    mockActiveSessionId = 's-1'
    strip()
    const choose = (v: string) => {
      const sel = modelSelect()!
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      act(() => { setter.call(sel, v); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    choose('gpt-5.6-terra')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.6-terra', reasoningEffort: 'ultra', permissionsPreset: 'standard' } })
    choose('gpt-5.5')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.5', reasoningEffort: undefined, permissionsPreset: 'standard' } })
  })

  it('Codex sessions: permissions-preset selector visible', () => {
    mockSessions = [mkCodex()]
    mockActiveSessionId = 's-1'
    strip()
    const text = container.textContent ?? ''
    const hasPreset = ['read-only', 'standard', 'auto', 'unrestricted'].some((p) =>
      text.includes(p),
    )
    expect(hasPreset).toBe(true)
  })
})

// P3.8 round 1 (L1, row 41; the default pending the owner's decision): Codex
// has no one-line command for a model or an effort (the VM probe: `/model
// <slug>` is sent as a message, there is no /effort), so on a live session the
// model pill opens Codex's own picker (a bare /model, typed only at its ready
// prompt, lib/codexComposer.ts), and the strip then follows what Codex
// reports. (J4) A pill's "Restart session to apply" goes with the Restart.
describe('the Codex model pill on a live session (P3.8 round 1)', () => {
  let off: (() => void) | null = null
  let screen: unknown = null
  afterEach(() => { off?.(); off = null; clearSpawned('s-1'); vi.useRealTimers() })
  const pill = () => container.querySelector('[data-testid="codex-model-pill"]') as HTMLButtonElement | null
  const liveCodex = (over: Record<string, unknown> = {}) => ({ ...mkCodex(), createdAt: 1000, modelName: 'gpt-6-astra', reasoningEffort: 'low', ...over })
  const show = () => act(() => { root.render(React.createElement(SessionStatusStrip, { sessionId: 's-1' })) })

  it("shows the running model, and a press opens Codex's own picker: /model, then Enter", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.READY
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const write = vi.fn((_id: string, d: string) => { if (d === '/model') screen = [...S.READY.slice(0, 10), { text: '\u203a /model', typed: '\u203a /model' }, { text: '', typed: '' }, { text: '  /model  choose', typed: '  /model  choose' }] })
    ;(globalThis as any).window.electronAPI = { pty: { write } }
    mockSessions = [liveCodex()]
    show()
    expect(pill()!.textContent).toContain('GPT-6-Astra')
    expect(container.querySelectorAll('select option[value="gpt-5.2"]')).toHaveLength(0)
    act(() => { pill()!.click() })
    expect(write.mock.calls.map((c) => c[1])).toEqual(['/model'])
    act(() => { vi.advanceTimersByTime(300) })
    expect(write.mock.calls.map((c) => c[1])).toEqual(['/model', '\r'])
  })

  it('types nothing when Codex is not at its prompt, and says why', async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.TRUST
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const write = vi.fn()
    ;(globalThis as any).window.electronAPI = { pty: { write } }
    mockSessions = [liveCodex()]
    show()
    act(() => { pill()!.click() })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(write).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="codex-model-note"]')!.textContent).toMatch(/not at its prompt/)
  })

  it("a press's pending Enter is dropped when the bar is re-pointed at another tab or goes away", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    for (const leave of ['re-point', 'unmount'] as const) {
      screen = S.READY
      off?.()
      off = registerScreenReader('s-1', () => screen as never)
      markSpawned('s-1')
      const write = vi.fn((_id: string, d: string) => { if (d === '/model') screen = [...S.READY.slice(0, 10), { text: '\u203a /model', typed: '\u203a /model' }, { text: '', typed: '' }, { text: '  /model  choose', typed: '  /model  choose' }] })
      ;(globalThis as any).window.electronAPI = { pty: { write } }
      mockSessions = [liveCodex(), liveCodex({ id: 's-2' })]
      show()
      act(() => { pill()!.click() })
      if (leave === 're-point') act(() => { root.render(React.createElement(SessionStatusStrip, { sessionId: 's-2' })) })
      else { act(() => { root.unmount() }); root = createRoot(container) }
      act(() => { vi.advanceTimersByTime(300) })
      expect(write.mock.calls.map((c) => [c[0], c[1]])).toEqual([['s-1', '/model']])
    }
  })

  // 2.1.3-beta.25 plan phase 3 (aicc_planning#481): on a Codex session on
  // another machine through the session helper, the pill has main type
  // /model by the run screen's rule, reading the holder's screen there with
  // the stricter check (pty:submitCommand); nothing is written from this
  // computer's copy of the screen, and a not sent answer is said.
  it('on a session on another machine, a press asks main for /model and writes nothing itself', async () => {
    const S = await import('./codex-composer-screens')
    screen = S.TRUST
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const write = vi.fn()
    let answer: (r: unknown) => void = () => {}
    const submitCommand = vi.fn(() => new Promise((resolve) => { answer = resolve }))
    ;(globalThis as any).window.electronAPI = { pty: { write, submitCommand } }
    mockSessions = [liveCodex({ sessionType: 'ssh', sshConfig: { host: 'example.test', username: 'dev' } })]
    show()
    act(() => { pill()!.click() })
    expect(submitCommand.mock.calls).toEqual([[{ sessionId: 's-1', command: '/model' }]])
    await act(async () => { answer({ delivered: false, reason: 'prompt-on-screen' }); for (let i = 0; i < 6; i++) await Promise.resolve() })
    expect(container.querySelector('[data-testid="codex-model-note"]')!.textContent).toMatch(/not at its prompt/)
    expect(write).not.toHaveBeenCalled()
  })

  it('a stopped session keeps the select, applied at the next start; its hint goes with the Restart (J4)', () => {
    mockSessions = [{ ...mkStopped(), createdAt: 1000 }]
    show()
    expect(pill()).toBeNull()
    const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === 'gpt-5.2')) as HTMLSelectElement
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => { setter.call(sel, 'gpt-6-astra'); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [{ ...mkStopped(), createdAt: 2000 }]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
  })

  it("the permissions pill's hint goes with the Restart too (J4), and it offers Plan mode", () => {
    mockSessions = [liveCodex()]
    show()
    const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === 'unrestricted')) as HTMLSelectElement
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['read-only', 'standard', 'plan', 'auto', 'unrestricted'])
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => { setter.call(sel, 'auto'); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [liveCodex({ createdAt: 2000 })]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
  })

  it('both hints go with a session that started again on its own, its view alone mounted again (the recheck of aicc_planning#473: the same createdAt, a new sessionGeneration)', () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    const pick = (option: string, value: string) => {
      const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === option)) as HTMLSelectElement
      act(() => { setter.call(sel, value); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    // The permissions pill of a run that has not said what it launched with.
    mockSessions = [liveCodex()]
    show()
    pick('unrestricted', 'auto')
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [liveCodex({ sessionGeneration: 1 })]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
    // The stopped session's model select.
    mockSessions = [{ ...mkStopped(), createdAt: 1000 }]
    show()
    pick('gpt-5.2', 'gpt-6-astra')
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [{ ...mkStopped(), createdAt: 1000, sessionGeneration: 1 }]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
  })

  // CXF38 (2.1.3-beta.38): the pill names the model and the level Codex's own
  // footer shows, read once a second, with the Claude pill's parts; with no
  // footer to go by, the reported model by its registry name and the reported
  // level; then the config's; then Default. The status line's showEffort
  // hides the level, as on Claude's. The reading goes to the tab's record
  // once, while it does not change.
  it("names the model and level Codex's footer shows, with the Claude pill's parts, and writes the reading once", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.READY.map((l) => (l.text.includes('gpt-6-astra low') ? { text: l.text.replace('gpt-6-astra low', 'GPT-6.3-Astra xhigh'), typed: l.text.replace('gpt-6-astra low', 'GPT-6.3-Astra xhigh') } : l))
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    // The store's own updateSession: the reading lands on the record.
    mockUpdate.mockImplementation((id: string, patch: Record<string, unknown>) => { mockSessions = mockSessions.map((x) => (x.id === id ? { ...x, ...patch } : x)) })
    mockSessions = [liveCodex()]
    show()
    expect(pill()!.firstChild!.textContent).toBe('GPT-6.3-Astra')
    const level = pill()!.querySelector('span') as HTMLElement
    expect(level.textContent).toBe('xhigh')
    expect(level.className).toBe('ml-1 font-normal')
    expect(level.style.color).toBe('var(--text-muted)')
    act(() => { vi.advanceTimersByTime(3000) })
    expect(mockUpdate.mock.calls.filter((c) => 'codexFooter' in c[1])).toEqual([['s-1', { codexFooter: { model: 'GPT-6.3-Astra', level: 'xhigh', planMode: false } }]])
    settingsState.settings.statusLine.showEffort = false
    show()
    expect(pill()!.textContent).toBe('GPT-6.3-Astra')
    expect(pill()!.querySelector('span')).toBeNull()
    mockUpdate.mockReset()
  })

  it("with no footer to go by: the reported model by its registry name and its level, then the config's, then Default", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.TRUST
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    mockSessions = [liveCodex({ modelName: 'gpt-6.2-sol', reasoningEffort: 'max' })]
    show()
    expect(pill()!.firstChild!.textContent).toBe('GPT-6.2-Sol')
    expect(pill()!.querySelector('span')!.textContent).toBe('max')
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.firstChild!.textContent).toBe('GPT-5.5')
    expect(pill()!.querySelector('span')!.textContent).toBe('high')
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('Default')
    // As Claude's pill (hasModelLabel): no model named, no level after
    // "Default", even with the config's level or a reported one.
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { reasoningEffort: 'high', permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('Default')
    expect(pill()!.querySelector('span')).toBeNull()
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: 'max', codexOptions: { permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('Default')
  })

  // CXF38: the card reads the pill's rule, but shows a level only from a live
  // reading: with only the config's model and level, the pill shows both and
  // the card the model alone.
  it("the card names the config's model as the pill does, and never shows the config's level alone", async () => {
    const S = await import('./codex-composer-screens')
    screen = S.TRUST
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const tab = liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' } })
    mockSessions = [tab]
    show()
    expect([pill()!.firstChild!.textContent, pill()!.querySelector('span')!.textContent]).toEqual(['GPT-5.5', 'high'])
    const card = document.createElement('div')
    document.body.appendChild(card)
    const cardRoot = createRoot(card)
    const noop = () => {}
    act(() => { cardRoot.render(React.createElement(SessionRow, { session: tab, isActive: false, needsAttention: false, isRenaming: false, renameValue: '', renameRef: { current: null }, onRenameChange: noop, onRenameFinish: noop, onRenameCancel: noop, onClick: noop, onContextMenu: noop } as never)) })
    expect(card.querySelector('[data-testid="harness-model"]')!.textContent).toBe('GPT-5.5')
    expect(card.querySelector('[data-testid="effort-pill"]')).toBeNull()
    act(() => { cardRoot.unmount() })
    card.remove()
  })

  // P3.8 round 2 (PM1): the pill says what is true. A live Plan mode session
  // runs read-only; it reads "plan" only while Codex's own footer shows its
  // Plan mode. A stopped session's choice reads "plan" (applied at its start).
  it("a live Plan mode session's pill reads read-only until Codex's footer shows Plan mode", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.READY
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const planOption = () => {
      const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === 'unrestricted')) as HTMLSelectElement
      return Array.from(sel.options).find((o) => o.value === 'plan')!.textContent
    }
    mockSessions = [liveCodex({ codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' }, launchedCodexPreset: 'plan' })]
    show()
    expect(planOption()).toMatch(/read-only/)
    screen = S.READY_PLAN
    act(() => { vi.advanceTimersByTime(1000) })
    expect(planOption()).toBe('plan')
    screen = S.TYPED_PLAN // a popup is up: no footer to go by, the last reading holds
    act(() => { vi.advanceTimersByTime(1000) })
    expect(planOption()).toBe('plan')
    screen = S.READY // Codex left Plan mode (the plan accepted): read-only still
    act(() => { vi.advanceTimersByTime(1000) })
    expect(planOption()).toMatch(/read-only/)
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' } }]
    show()
    expect(planOption()).toBe('plan')
  })

  // P3.8 round 3 (PB1): the pill compares the choice for the next start with
  // the preset the run launched with (main's record), not with its own record
  // of a change, so a tab switch loses nothing: a Standard run with Plan mode
  // picked for its next start reads "plan", with "Restart session to apply".
  it('a Standard run with Plan mode picked for the next start reads plan, keeps its Restart hint across a remount, and loses it once the run is Plan mode', async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.READY
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const selected = () => {
      const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === 'unrestricted')) as HTMLSelectElement
      return sel.options[sel.selectedIndex].textContent
    }
    mockSessions = [liveCodex({ codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' }, launchedCodexPreset: 'standard' })]
    show()
    expect(selected()).toBe('plan')
    expect(container.textContent).toContain('Restart session to apply')
    act(() => { root.unmount() })
    root = createRoot(container)
    show() // the tab shown again (the bar remounted)
    expect(selected()).toBe('plan')
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [liveCodex({ createdAt: 2000, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' }, launchedCodexPreset: 'plan' })]
    show()
    expect(selected()).toMatch(/read-only/)
    expect(container.textContent).not.toContain('Restart session to apply')
  })
})
