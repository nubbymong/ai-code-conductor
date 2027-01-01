// @vitest-environment jsdom
// Sentinel's mark on an assistant's own group in the title bar (2.1.3-beta.36,
// lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577, its .jg-mark): a count, red while a finding of
// that assistant is breaking, amber while its worst is a warning, nothing
// otherwise (info raises none; muted findings are not counted). It sits over
// the group's logo and takes no room; its hover names the result; a press
// opens Sentinel at that assistant's row.
//
// The assistants are those of SENTINEL_PROVIDERS, by position (A, B).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import {
  SENTINEL_HARNESS_NAME, SENTINEL_PROVIDERS,
  type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider, type SentinelStateSnapshot,
} from '../../../src/shared/sentinel-types'
import '../../helpers/window-providers'
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })

;(globalThis as never as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))

const { default: HarnessMark } = await import('../../../src/renderer/components/sentinel/HarnessMark')
const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')

const [A, B] = SENTINEL_PROVIDERS

const rec = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({
  installed: '2.1.300', tested: '2.1.300', versionState: 'in range', modelsFound: null, modelsKnown: null, checkedAt: 1, running: false, failed: null, account: null, ...over,
})
// A finding that reaches the setup (it meets the status line).
const finding = (id: string, severity: SentinelFinding['severity'], over: Partial<SentinelFinding> = {}): SentinelFinding => ({
  id, kind: severity === 'info' ? 'info' : 'compat', severity, title: `Field ${id} renamed`, evidence: 'model.id removed from the statusline JSON payload',
  affectedFeature: 'statusline', surface: 3, status: 'open', createdAt: 1, ...over,
})
const snapOf = (findings: SentinelFinding[], harnesses: SentinelStateSnapshot['harnesses'] = { [A]: rec(), [B]: rec({ installed: '0.130.0', tested: '0.130.0' }) }): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null, findings, harnesses,
})

let container: HTMLDivElement
let root: Root
let before: ReturnType<typeof useSettingsStore.getState>['settings']

beforeEach(() => {
  before = useSettingsStore.getState().settings
  useSettingsStore.setState({ settings: { ...before, ...choiceSettings('both'), sentinelEnabled: true } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useSettingsStore.setState({ settings: before })
  act(() => useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }))
})

const mark = (h: SentinelProvider) => container.querySelector(`[data-testid="sentinel-mark-${h}"]`) as HTMLButtonElement
function marks(snap: SentinelStateSnapshot | null): void {
  act(() => useSentinelStore.setState({ snap }))
  act(() => root.render(createElement('div', null, ...SENTINEL_PROVIDERS.map((h) => createElement(HarnessMark, { key: h, harness: h })))))
}
const shut = (el: HTMLElement) => el.hasAttribute('data-off') && el.getAttribute('tabindex') === '-1' && el.getAttribute('aria-hidden') === 'true'

describe("an assistant's mark", () => {
  it('breaking: red, the count of its breaking findings, its hover the result', () => {
    marks(snapOf([finding('h1', 'high'), finding('h2', 'high'), finding('w1', 'warn')]))
    const m = mark(A)
    expect(m.className).toBe('cap-mark titlebar-no-drag')
    expect(m.hasAttribute('data-off')).toBe(false)
    expect(m.hasAttribute('data-tone')).toBe(false)
    expect(m.textContent).toBe('2')
    expect(m.title).toBe(`${SENTINEL_HARNESS_NAME[A]} 2.1.300 · 2 breaking`)
    expect(m.getAttribute('aria-label')).toBe(m.title)
    expect(m.getAttribute('tabindex')).toBe('0')
    expect(m.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('a warning at worst: amber, the count of its warnings', () => {
    marks(snapOf([finding('w1', 'warn'), finding('w2', 'warn'), finding('i1', 'info')]))
    expect(mark(A).getAttribute('data-tone')).toBe('warn')
    expect(mark(A).textContent).toBe('2')
    expect(mark(A).title).toBe(`${SENTINEL_HARNESS_NAME[A]} 2.1.300 · 2 warnings`)
  })

  it('info alone raises none', () => {
    marks(snapOf([finding('i1', 'info'), finding('i2', 'info')]))
    expect(shut(mark(A))).toBe(true)
    expect(mark(A).hasAttribute('title')).toBe(false)
  })

  it('muted findings are not counted', () => {
    marks(snapOf([finding('h1', 'high', { status: 'muted' }), finding('w1', 'warn')]))
    expect(mark(A).getAttribute('data-tone')).toBe('warn')
    expect(mark(A).textContent).toBe('1')
    marks(snapOf([finding('h1', 'high', { status: 'muted' })]))
    expect(shut(mark(A))).toBe(true)
  })

  it("each assistant's own: one's findings raise no mark on the other", () => {
    marks(snapOf([finding('b1', 'high', { provider: B })]))
    expect(shut(mark(A))).toBe(true)
    expect(mark(B).textContent).toBe('1')
    expect(mark(B).title).toBe(`${SENTINEL_HARNESS_NAME[B]} 0.130.0 · 1 breaking`)
  })

  it('Sentinel off: none', () => {
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, sentinelEnabled: false } })
    marks(snapOf([finding('h1', 'high')]))
    expect(shut(mark(A))).toBe(true)
  })

  it('a press opens Sentinel at its row; a shut one does nothing', () => {
    marks(snapOf([finding('b1', 'warn', { provider: B })]))
    act(() => mark(A).click())
    expect(useSentinelStore.getState().panelOpen).toBe(false)
    act(() => mark(B).click())
    expect(useSentinelStore.getState().panelOpen).toBe(true)
    expect(useSentinelStore.getState().focus?.harness).toBe(B)
  })

  it('takes no room: it stands out of the flow, over the logo', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rule = css.match(/\n\.cap-mark \{([^}]*)\}/)
    expect(rule, '.cap-mark rule').toBeTruthy()
    expect(rule![1]).toMatch(/position:\s*absolute/)
    // Shut, nothing of it shows or takes a press.
    expect(css).toMatch(/\.cap-mark\[data-off\] \{[^}]*visibility:\s*hidden[^}]*pointer-events:\s*none/)
  })

  // The mark stands over the group's top edge and is clipped by nothing only
  // because neither the group (.cap, which clips its own children) nor its
  // logo is a containing block for it: a positioned one would hold the mark
  // inside the group's clip. Every rule that styles either stays unpositioned.
  it('its group and its logo stay unpositioned, so the group\'s clip does not reach the mark', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // Each innermost rule: its selectors, and its declarations.
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1].trim().split(',').map((x) => x.trim()), body: m[2] }))
    const ofGroup = (sel: string) => /(^|[\s>+~])\.cap(-logo)?(\[[^\]]*\]|:[a-z-]+(\([^)]*\))?)*$/.test(sel)
    const styled = rules.filter((r) => r.selectors.some(ofGroup))
    // The rules that style the group and the logo are found at all (the guard cannot pass on an empty set).
    expect(styled.some((r) => r.selectors.includes('.cap')), '.cap rule').toBe(true)
    expect(styled.some((r) => r.selectors.includes('.cap-logo')), '.cap-logo rule').toBe(true)
    expect(styled.some((r) => r.selectors.includes('.cap') && /overflow:\s*hidden/.test(r.body)), '.cap clips').toBe(true)
    for (const r of styled) expect(r.body, r.selectors.join(', ')).not.toMatch(/(^|[;\s])position\s*:/)
  })
})

// The title bar's own groups: each assistant's mark beside its logo's
// picture, and a press opening Sentinel there with that row open.
const NOW = 1_765_200_000_000
const DIAG: DiagnosticsSnapshot = { capturedAt: NOW, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }], log: [] }
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus

const READ_AT = '2026-12-11T12:00:00Z'

describe('in the title bar', () => {
  beforeEach(() => {
    ;(window as never as { electronAPI: unknown }).electronAPI = {
      window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
      // Both assistants' service status read: each has its group.
      serviceStatus: { get: vi.fn().mockResolvedValue({ fetchedAt: READ_AT, worst: 'operational', ...Object.fromEntries(SENTINEL_PROVIDERS.map((h) => [`${h}ReadAt`, READ_AT])) }), onUpdate: vi.fn().mockReturnValue(() => {}) },
      serviceHealth: { get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(HELPERS) },
      machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
      sentinel: { rerun: vi.fn(), setStatus: vi.fn() },
    }
  })
  const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
    await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  }

  it("each sits in its assistant's logo, after the picture, never inside it", async () => {
    act(() => useSentinelStore.setState({ snap: snapOf([finding('h1', 'high'), finding('b1', 'warn', { provider: B })]) }))
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
    for (const h of [A, B]) {
      const logo = container.querySelector(`.cap-logo[data-harness="${h}"]`) as HTMLElement
      expect(logo, h).not.toBeNull()
      const kids = Array.from(logo.children) as HTMLElement[]
      expect(kids.map((k) => k.className.split(' ')[0])).toEqual(['cap-glyph', 'cap-mark'])
      expect(kids[0].getAttribute('role')).toBe('img')
      expect(kids[0].getAttribute('aria-label')).toBe(SENTINEL_HARNESS_NAME[h])
    }
  })

  it('neither a group nor its logo carries a utility class that positions it', async () => {
    act(() => useSentinelStore.setState({ snap: snapOf([finding('h1', 'high')]) }))
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
    const parts = [...container.querySelectorAll('.cap, .cap-logo')]
    // The app's group and each assistant's, a group and its logo each.
    expect(parts.length).toBeGreaterThanOrEqual(2 * (1 + SENTINEL_PROVIDERS.length))
    for (const el of parts) expect(el.className, el.className).not.toMatch(/(^|\s)(relative|absolute|fixed|sticky)(\s|$)/)
  })

  it("a press on a mark opens Sentinel where Services opens, that assistant's row open", async () => {
    act(() => useSentinelStore.setState({ snap: snapOf([finding('b1', 'warn', { provider: B })]) }))
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
    await act(async () => { mark(B).click() })
    await settle()
    const panel = container.querySelector('[data-testid="sentinel-panel"]') as HTMLElement
    expect(panel.getAttribute('data-open')).toBe('true')
    expect(container.querySelector(`[data-testid="sentinel-row-${B}-toggle"]`)!.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector(`[data-testid="sentinel-row-${A}-toggle"]`)!.getAttribute('aria-expanded')).toBe('false')
    // A press on the other mark while it is open: its row opens, it stays.
    act(() => useSentinelStore.setState({ snap: snapOf([finding('h1', 'high'), finding('b1', 'warn', { provider: B })]) }))
    await act(async () => { mark(A).dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); mark(A).click() })
    await settle()
    expect(panel.getAttribute('data-open')).toBe('true')
    expect(container.querySelector(`[data-testid="sentinel-row-${A}-toggle"]`)!.getAttribute('aria-expanded')).toBe('true')
  })
})
