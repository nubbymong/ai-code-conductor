// @vitest-environment jsdom
/**
 * P5.5: a Codex session's model and permissions preset pills.
 *
 * 2.1.3-beta.31: the Permissions and Model pills
 * moved from the command row to the session's status strip, beside Compact,
 * where Claude Code's Model pill is, each with its note. The command row is
 * then the same row in every harness: a Codex session's draws no pill, and
 * the same Global buttons as a Claude Code session's, Announce first. The
 * pills' own rules (P3.8 rounds 1 to 3, J4, PM1, PB1, #481) are unchanged and
 * checked here on the strip. The strip shows a Codex session's model once,
 * in its Model pill, not in the telemetry as well. Red on b522f332f (the
 * pills on the command row, none on the strip).
 *
 * 2.1.3-beta.38 (lane PICKM38; ADR-053): the Codex Model pill and its native
 * model select give way to the Model and Effort controls every harness has
 * (strip/ModelEffortControls.tsx, fed by the Codex package's model control):
 * the cases that held the pill and the select hold the controls now, with
 * the same words and the same sends; a live Codex 0.164.0 or later takes a
 * /model line, an older or unknown one its own picker.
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
const { composeRendererProviders } = await import('../../../src/renderer/providers')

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
  composeRendererProviders()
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

/** The strip's Model or Effort control (2.1.3-beta.38). */
const control = (which: 'model' | 'effort') => container.querySelector(`[data-testid="strip-${which}"]`) as HTMLButtonElement | null
/** The values of an open menu's rows, in order, a fold's after its row (open it first: openFold). */
const menuValues = (which: 'model' | 'effort') => Array.from(document.querySelectorAll(`[data-testid="${which}-menu"] [data-value]`)).map((b) => b.getAttribute('data-value'))
/** The value of the open menu's ticked row, or null. */
const ticked = (which: 'model' | 'effort') => document.querySelector(`[data-testid="${which}-menu"] [aria-checked="true"]`)?.getAttribute('data-value') ?? null
const openFold = () => { if (!document.querySelector('[data-testid="model-menu-more-list"]')) act(() => { (document.querySelector('[data-testid="model-menu-more"]') as HTMLElement).click() }) }
/** Open the control's menu and press the row of `value` (in More versions too). */
const pickIn = (which: 'model' | 'effort', value: string) => {
  act(() => { control(which)!.click() })
  const row = () => document.querySelector(`[data-testid="${which}-menu"] [data-value="${CSS.escape(value)}"]`) as HTMLElement | null
  if (!row() && which === 'model') openFold()
  expect(row(), `a row for ${value}`).not.toBeNull()
  act(() => { row()!.click() })
}
/** The strip's one note (why a command was not sent). */
const stripNote = () => container.querySelector('[data-testid="codex-command-note"]')?.textContent ?? null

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
  ])('#539: Snap\'s menu names no harness in %s: its name, its own item, Hide this tool (the phrase under its name is gone, 2.1.3-beta.38)', (_name, mk) => {
    mockSessions = [mk()]
    mockActiveSessionId = 's-1'
    bar()
    const snap = container.querySelector<HTMLElement>('[data-testid="core-tool-snap"]')!
    act(() => { snap.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })) })
    const menu = document.body.querySelector<HTMLElement>('[data-testid="core-tool-menu"]')!
    expect(menu.querySelector(':scope > .svc-ml')!.textContent).toBe('Snap')
    expect(menu.textContent).toBe('SnapScreenshot settings…Hide this tool')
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

  it("Codex sessions: the model is shown once, in the strip's Model control, not in the telemetry too", () => {
    mockSessions = [{ ...mkCodex(), createdAt: 1000, modelName: 'gpt-6-astra', reasoningEffort: 'low' }]
    strip()
    // CXF38: by its registry name; the level in Effort, by its registry label.
    expect(control('model')!.textContent).toBe('GPT-6-Astra')
    expect(control('effort')!.textContent).toBe('Low')
    expect(container.textContent!.split('GPT-6-Astra')).toHaveLength(2)
    expect(container.querySelector('[data-testid="codex-model-pill"], [data-testid="codex-model-select"]')).toBeNull()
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

  // P3.8 (row 39): the Model menu's rows are the registry's Codex catalogue,
  // as the session dialog's are (src/renderer/codex-models.ts); with no live
  // run, Default first and a pick saved for the next start.
  it("Codex sessions: the Model menu offers Default, the newest of each line, then the older under More versions; the session's ticked", () => {
    mockSessions = [mkStopped()]
    mockActiveSessionId = 's-1'
    strip()
    expect(control('model')!.textContent).toBe('GPT-5.5')
    act(() => { control('model')!.click() })
    openFold()
    expect(menuValues('model')).toEqual(['', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.5',
      'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.2'])
    expect(ticked('model')).toBe('gpt-5.5')
    expect(menuValues('model')).not.toContain('gpt-5.3-codex')
    expect(container.querySelectorAll('select option[value="gpt-5.2"]')).toHaveLength(0)
  })

  it("Codex sessions: a session on a model the list no longer offers shows it; one with none ticks Default", () => {
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-5.3-codex-spark', permissionsPreset: 'standard' as const } }]
    mockActiveSessionId = 's-1'
    strip()
    act(() => { control('model')!.click() })
    expect(ticked('model')).toBe('gpt-5.3-codex-spark')
    act(() => { root.unmount() })
    root = createRoot(container)
    mockSessions = [{ ...mkStopped(), codexOptions: { permissionsPreset: 'standard' as const } }]
    strip()
    expect(control('model')!.textContent).toBe('Model')
    act(() => { control('model')!.click() })
    expect(ticked('model')).toBe('')
  })

  it('Codex sessions: choosing Default clears the model (no flag at the next start), and a model sets it', () => {
    mockSessions = [mkStopped()]
    mockActiveSessionId = 's-1'
    strip()
    pickIn('model', '')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: undefined, permissionsPreset: 'standard' } })
    pickIn('model', 'gpt-6-astra')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-6-astra', permissionsPreset: 'standard' } })
  })

  it('Codex sessions: a model the session effort does not run drops that effort to Default; one it runs keeps it', () => {
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-6-astra', reasoningEffort: 'ultra' as const, permissionsPreset: 'standard' as const } }]
    mockActiveSessionId = 's-1'
    strip()
    pickIn('model', 'gpt-5.6-terra')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.6-terra', reasoningEffort: 'ultra', permissionsPreset: 'standard' } })
    pickIn('model', 'gpt-5.5')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.5', reasoningEffort: undefined, permissionsPreset: 'standard' } })
  })

  it("Codex sessions: with no live run the Effort menu lists Default, then the levels the saved model runs; a pick is saved for the next start", () => {
    mockSessions = [{ ...mkStopped(), codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high' as const, permissionsPreset: 'standard' as const } }]
    mockActiveSessionId = 's-1'
    strip()
    expect(control('effort')!.textContent).toBe('High')
    act(() => { control('effort')!.click() })
    expect(menuValues('effort')).toEqual(['', 'low', 'medium', 'high', 'xhigh'])
    expect(ticked('effort')).toBe('high')
    act(() => { control('effort')!.click() })
    pickIn('effort', 'xhigh')
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.5', reasoningEffort: 'xhigh', permissionsPreset: 'standard' } })
    expect(container.textContent).toContain('Restart session to apply')
    pickIn('effort', '')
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

// P3.8 round 1 (L1, row 41): before Codex 0.164.0 there is no one-line
// command for a model or an effort (the VM probe: `/model <slug>` is sent as
// a message, there is no /effort), so on a live session of an older or
// unknown version either control opens Codex's own picker (a bare /model,
// typed only at its ready prompt, lib/codexComposer.ts), and the strip then
// follows what Codex reports. From 0.164.0 a pick types a /model line
// (2.1.3-beta.38, lane PICKM38). (J4) A "Restart session to apply" goes with
// the Restart.
describe('the Codex Model and Effort controls on a live session (P3.8 round 1)', () => {
  let off: (() => void) | null = null
  let screen: unknown = null
  afterEach(() => { off?.(); off = null; clearSpawned('s-1'); vi.useRealTimers() })
  const pill = () => control('model')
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
    expect(document.querySelector('[data-testid="model-menu"]'), 'no menu of ours: Codex\'s own picker').toBeNull()
    expect(write.mock.calls.map((c) => c[1])).toEqual(['/model'])
    act(() => { vi.advanceTimersByTime(300) })
    expect(write.mock.calls.map((c) => c[1])).toEqual(['/model', '\r'])
  })

  it("Effort opens Codex's own picker too, on a version older than 0.164.0 or one not known", async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    for (const launchedCliVersion of [undefined, '0.163.9', 'not-a-version']) {
      screen = S.READY
      off?.()
      off = registerScreenReader('s-1', () => screen as never)
      markSpawned('s-1')
      const write = vi.fn((_id: string, d: string) => { if (d === '/model') screen = [...S.READY.slice(0, 10), { text: '\u203a /model', typed: '\u203a /model' }, { text: '', typed: '' }, { text: '  /model  choose', typed: '  /model  choose' }] })
      ;(globalThis as any).window.electronAPI = { pty: { write } }
      mockSessions = [liveCodex({ launchedCliVersion })]
      show()
      act(() => { control('effort')!.click() })
      expect(document.querySelector('[data-testid="effort-menu"]'), String(launchedCliVersion)).toBeNull()
      act(() => { vi.advanceTimersByTime(300) })
      expect(write.mock.calls.map((c) => c[1]), String(launchedCliVersion)).toEqual(['/model', '\r'])
      act(() => { root.unmount() })
      root = createRoot(container)
    }
  })

  // 2.1.3-beta.38 (lane PICKM38, test B for Codex): from 0.164.0 the menus
  // draw, and a pick types the /model line (shared/codex-screen.ts
  // codexModelLine) through the composer door, its gates unchanged: typed at
  // the ready, empty composer, Enter once it shows exactly the line.
  const typedScreen = (S: any, line: string) => [...S.READY.slice(0, 10), { text: `\u203a ${line}`, typed: `\u203a ${line}` }, ...S.READY.slice(11)]
  it('on Codex 0.164.0 or later, a model pick types /model <slug> --reasoning=<level> while the record reads a level the model runs, then Enter', async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    for (const launchedCliVersion of ['0.164.0', '0.177.4']) {
      screen = S.READY
      off?.()
      off = registerScreenReader('s-1', () => screen as never)
      markSpawned('s-1')
      const write = vi.fn((_id: string, d: string) => { if (d.startsWith('/model')) screen = typedScreen(S, d) })
      ;(globalThis as any).window.electronAPI = { pty: { write } }
      mockSessions = [liveCodex({ launchedCliVersion, modelName: 'gpt-6.2-sol', reasoningEffort: 'ultra' })]
      show()
      act(() => { control('model')!.click() })
      expect(ticked('model'), launchedCliVersion).toBe('gpt-6.2-sol')
      expect(menuValues('model')).toEqual(['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.5'])
      act(() => { (document.querySelector('[data-testid="model-menu"] [data-value="gpt-6.3-astra"]') as HTMLElement).click() })
      act(() => { vi.advanceTimersByTime(300) })
      expect(write.mock.calls.map((c) => c[1]), launchedCliVersion).toEqual(['/model gpt-6.3-astra --reasoning=ultra', '\r'])
      // A model that does not run the record's level: the model alone.
      screen = S.READY
      write.mockClear()
      pickIn('model', 'gpt-5.5')
      act(() => { vi.advanceTimersByTime(300) })
      expect(write.mock.calls.map((c) => c[1]), launchedCliVersion).toEqual(['/model gpt-5.5', '\r'])
      // The control shows what Codex next reports, never the pick.
      expect(control('model')!.textContent).toBe('GPT-6.2-Sol')
      act(() => { root.unmount() })
      root = createRoot(container)
    }
  })

  it('on Codex 0.164.0 or later, the Effort menu lists the levels the running model runs, its level ticked; a pick types /model --reasoning=<level>', async () => {
    vi.useFakeTimers()
    const S = await import('./codex-composer-screens')
    screen = S.TRUST
    off = registerScreenReader('s-1', () => screen as never)
    markSpawned('s-1')
    const write = vi.fn((_id: string, d: string) => { if (d.startsWith('/model')) screen = typedScreen(S, d) })
    ;(globalThis as any).window.electronAPI = { pty: { write } }
    mockSessions = [liveCodex({ launchedCliVersion: '0.170.0', modelName: 'gpt-5.5', reasoningEffort: 'high' })]
    show()
    expect(control('effort')!.textContent).toBe('High')
    act(() => { control('effort')!.click() })
    expect(menuValues('effort')).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(ticked('effort')).toBe('high')
    act(() => { control('effort')!.click() })
    // Not at its prompt: nothing typed, the door's own reason.
    pickIn('effort', 'xhigh')
    expect(write).not.toHaveBeenCalled()
    expect(stripNote()).toMatch(/not at its prompt/)
    screen = S.READY
    pickIn('effort', 'xhigh')
    act(() => { vi.advanceTimersByTime(300) })
    expect(write.mock.calls.map((c) => c[1])).toEqual(['/model --reasoning=xhigh', '\r'])
    expect(mockUpdate.mock.calls.filter((c) => 'reasoningEffort' in c[1] || 'codexOptions' in c[1])).toEqual([])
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
    expect(write).not.toHaveBeenCalled()
    expect(stripNote()).toMatch(/not at its prompt/)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(stripNote()).toBeNull()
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

  // 2.1.3-beta.25 plan phase 3: on a Codex session on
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
    mockSessions = [liveCodex({ sessionType: 'ssh', sshConfig: { host: 'example.test', username: 'dev' }, launchedCliVersion: '0.177.4' })]
    show()
    act(() => { pill()!.click() })
    expect(document.querySelector('[data-testid="model-menu"]')).toBeNull()
    expect(submitCommand.mock.calls).toEqual([[{ sessionId: 's-1', command: '/model' }]])
    await act(async () => { answer({ delivered: false, reason: 'prompt-on-screen' }); for (let i = 0; i < 6; i++) await Promise.resolve() })
    expect(stripNote()).toMatch(/not at its prompt/)
    expect(write).not.toHaveBeenCalled()
  })

  it('a stopped session\'s pick is saved for the next start; its note goes with the Restart (J4)', () => {
    mockSessions = [{ ...mkStopped(), createdAt: 1000 }]
    show()
    expect(container.querySelector('select option[value="gpt-5.2"]')).toBeNull()
    pickIn('model', 'gpt-6-astra')
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [{ ...mkStopped(), createdAt: 2000 }]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
  })

  it("the permissions pill's hint goes with the Restart too (J4), and it offers Plan mode", () => {
    mockSessions = [liveCodex()]
    show()
    const sel = Array.from(container.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === 'unrestricted')) as HTMLSelectElement
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['default', 'read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted'])
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => { setter.call(sel, 'auto'); sel.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(container.textContent).toContain('Restart session to apply')
    mockSessions = [liveCodex({ createdAt: 2000 })]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
  })

  // 2.1.3-beta.42 (#852): a Restart does apply config.toml's sandbox to the
  // conversation that is there, so 'default' has the note of every choice.
  it("the permissions pill on 'default' has the note of every choice: Restart session to apply", () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    const sel = () => container.querySelector('[data-testid="codex-permissions-pill"]') as HTMLSelectElement
    // A live run that launched with Standard, set to Default since.
    mockSessions = [liveCodex({ launchedCodexPreset: 'standard', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } })]
    show()
    expect(sel().value).toBe('default')
    expect(container.textContent).toContain('Restart session to apply')
    expect(sel().title).toBe('Permissions. Restart session to apply')
    // A live run that launched with Default, still on it: no note.
    mockSessions = [liveCodex({ createdAt: 2000, launchedCodexPreset: 'default', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } })]
    show()
    expect(container.textContent).not.toContain('Restart session to apply')
    expect(sel().title).toBe('Permissions')
    // A stopped session: the pick saves it for the next start.
    mockSessions = [{ ...mkStopped(), createdAt: 3000, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' } }]
    show()
    act(() => { setter.call(sel(), 'default'); sel().dispatchEvent(new Event('change', { bubbles: true })) })
    expect(mockUpdate).toHaveBeenLastCalledWith('s-1', { codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } })
  })

  it("the hints say what Default is, and recommend no choice over the one a new config starts on", async () => {
    const { getRendererProvider } = await import('../../../src/renderer/providers/core')
    const hint = (value: string) => getRendererProvider('codex').configForm!.permissions.find((p) => p.value === value)!.hint
    expect(hint('default')).toBe("Codex's own settings (config.toml)")
    expect(hint('standard')).toBe('Workspace writes, prompts on tool use')
  })

  it("on 'default', a tab the app gave full access says the conversation restarts as Standard", () => {
    const sel = () => container.querySelector('[data-testid="codex-permissions-pill"]') as HTMLSelectElement
    mockSessions = [liveCodex({ launchedCodexPreset: 'unrestricted', fullAccessGiven: true, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } })]
    show()
    expect(sel().title).toBe('Permissions. This conversation restarts as Standard')
    mockSessions = [liveCodex({ createdAt: 2000, launchedCodexPreset: 'standard', fullAccessGiven: false, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } })]
    show()
    expect(sel().title).not.toContain('restarts as Standard')
  })

  it('both hints go with a session that started again on its own, its view alone mounted again (the same createdAt, a new sessionGeneration)', () => {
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
    // The stopped session's Model menu.
    mockSessions = [{ ...mkStopped(), createdAt: 1000 }]
    show()
    pickIn('model', 'gpt-6-astra')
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
    // The reading lands on the record, which the controls read.
    show()
    expect(pill()!.textContent).toBe('GPT-6.3-Astra')
    expect(control('effort')!.textContent).toBe('Extra high')
    act(() => { vi.advanceTimersByTime(3000) })
    expect(mockUpdate.mock.calls.filter((c) => 'codexFooter' in c[1])).toEqual([['s-1', { codexFooter: { model: 'GPT-6.3-Astra', level: 'xhigh', planMode: false } }]])
    settingsState.settings.statusLine.showEffort = false
    show()
    expect(pill()!.textContent).toBe('GPT-6.3-Astra')
    expect(control('effort')!.textContent).toBe('Effort')
    settingsState.settings.statusLine.showEffort = true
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
    expect(pill()!.textContent).toBe('GPT-6.2-Sol')
    expect(control('effort')!.textContent).toBe('Max')
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('GPT-5.5')
    expect(control('effort')!.textContent).toBe('High')
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { permissionsPreset: 'standard' } })]
    show()
    // No model read: the control says Model (2.1.3-beta.38), as Claude's does.
    expect(pill()!.textContent).toBe('Model')
    expect(control('effort')!.textContent).toBe('Effort')
    // Each control reads its own: a level read with no model named shows in Effort.
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: undefined, codexOptions: { reasoningEffort: 'high', permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('Model')
    expect(control('effort')!.textContent).toBe('High')
    mockSessions = [liveCodex({ modelName: undefined, reasoningEffort: 'max', codexOptions: { permissionsPreset: 'standard' } })]
    show()
    expect(pill()!.textContent).toBe('Model')
    expect(control('effort')!.textContent).toBe('Max')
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
    expect([pill()!.textContent, control('effort')!.textContent]).toEqual(['GPT-5.5', 'High'])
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
