// @vitest-environment jsdom
//
// The title bar's AI Code Conductor group (2.1.3-beta.33, lane V3), as the
// approved "Sidebar and title bar" mockup v8 draws it (canvas
// 5b62f2d2c19a90a247b94b0e): ONE joined group led by the app's logo,
// [AICC | Services | Sentinel], each part one height in one capsule, and
// Services still opens the overlay. The Fable review of beta.32:
//   finding 14: Escape did not close the overlay opened from the pill. Focus
//     now moves into it as it opens, Escape closes it, and focus goes back to
//     the Services part.
//   (b) the Services pill sat out of line: it was a capsule of its own in a
//     block wrapper (a line box), so its baseline was not the others'.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { APP_NAME } from '../../../src/shared/app-name'
import type { MachineStatus } from '../../../src/shared/machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')

const NOW = 1_765_200_000_000
const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }],
  log: [],
}
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus

let container: HTMLDivElement
let root: Root

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  // The panel is shown a tick after it mounts (its entrance), and takes focus then.
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve() })
}
async function bar(): Promise<void> {
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
  await settle()
}
const group = () => container.querySelector('[data-testid="status-group-aicc"]') as HTMLElement
const pill = () => container.querySelector('[data-conductor-pill]') as HTMLButtonElement
const panel = () => container.querySelector('[data-testid="services-panel"]') as HTMLElement | null
const shown = () => panel()?.getAttribute('data-open') === 'true'
async function escapeOn(target: EventTarget): Promise<void> {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  await settle()
}

beforeEach(() => {
  // The bar as it was before the fold: every group pinned, so its parts are on it (the fold's own cases: statuses-flyout).
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, statusPins: { '*': true } }, isLoaded: true })
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(DIAG),
      restart: vi.fn(),
      onUpdate: vi.fn().mockReturnValue(() => {}),
      helpers: vi.fn().mockResolvedValue(HELPERS),
    },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.clearAllMocks()
})

describe('the title bar: one AI Code Conductor group (mockup v8)', () => {
  it('is one capsule led by the app logo, then Services, then Sentinel, each a part of it', async () => {
    await bar()
    const g = group()
    expect(g).not.toBeNull()
    // Moved (STAT40, 2.1.3-beta.40): the group is one capsule, with a class of its own (cap-aicc) that the
    // lost-session part's shrinking is scoped to, so Services and Sentinel are never pushed out of it.
    expect(g.className).toBe('cap cap-aicc')
    expect(g.getAttribute('role')).toBe('group')
    expect(g.getAttribute('aria-label')).toBe(APP_NAME)
    const kids = Array.from(g.children) as HTMLElement[]
    expect(kids.map((k) => k.className.split(' ')[0])).toEqual(['cap-logo', 'cap-part', 'cap-part'])
    expect(kids[0].getAttribute('data-brand')).toBe('aicc')
    expect(kids[0].getAttribute('aria-hidden')).toBe('true')
    expect(kids[1]).toBe(pill())
    expect(kids[2].getAttribute('data-testid')).toBe('sentinel-cap')
    // Services is a part, never a capsule of its own inside the group.
    expect(g.querySelectorAll('.cap')).toHaveLength(0)
  })

  it('(b) sits in a flex row, not a line box: the wrapper centres it with the other groups', async () => {
    await bar()
    const wrap = group().parentElement as HTMLElement
    expect(wrap.className.split(' ')).toEqual(expect.arrayContaining(['relative', 'flex', 'items-center']))
  })

  it('Sentinel switched off keeps its place in the group: a ring, nothing to press', async () => {
    const before = useSettingsStore.getState().settings
    act(() => { useSettingsStore.setState({ settings: { ...before, sentinelEnabled: false } }) })
    try {
      await bar()
      const s = group().querySelector('[data-testid="sentinel-cap"]') as HTMLElement
      expect(s.tagName).toBe('SPAN')
      expect(s.getAttribute('data-s')).toBe('off')
      expect(s.getAttribute('title')).toBe('Sentinel: off')
    } finally {
      act(() => { useSettingsStore.setState({ settings: before }) })
    }
  })
})

describe('finding 14: the Services overlay is dismissed like a menu', () => {
  it('opened from the Services part, focus moves into it; Escape closes it and gives focus back to the part', async () => {
    await bar()
    pill().focus()
    await act(async () => { pill().click() })
    await settle()
    expect(shown()).toBe(true)
    expect(pill().getAttribute('aria-expanded')).toBe('true')
    expect(panel()!.contains(document.activeElement)).toBe(true)
    await escapeOn(document.activeElement as HTMLElement)
    expect(shown()).toBe(false)
    expect(pill().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(pill())
  })

  it('Escape with focus still on the Services part closes it too', async () => {
    await bar()
    await act(async () => { pill().click() })
    await settle()
    pill().focus()
    await escapeOn(pill())
    expect(shown()).toBe(false)
    expect(document.activeElement).toBe(pill())
  })

  it('an Escape meant for something else (focus in another field) leaves it open', async () => {
    await bar()
    await act(async () => { pill().click() })
    await settle()
    const field = document.createElement('textarea')
    document.body.appendChild(field)
    try {
      field.focus()
      await escapeOn(field)
      expect(shown()).toBe(true)
    } finally {
      field.remove()
    }
  })
})

// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): Sentinel opens beside Services, under the same
// group, in the same frame; one of the two is open at a time.
describe('Sentinel opens where Services opens, one of the two at a time', () => {
  const sentinelPart = () => container.querySelector('[data-testid="sentinel-cap"]') as HTMLButtonElement
  const sentinelPanel = () => container.querySelector('[data-testid="sentinel-panel"]') as HTMLElement | null
  const sentinelShown = () => sentinelPanel()?.getAttribute('data-open') === 'true'
  let before: ReturnType<typeof useSettingsStore.getState>['settings']
  beforeEach(() => {
    before = useSettingsStore.getState().settings
    act(() => { useSettingsStore.setState({ settings: { ...before, sentinelEnabled: true } }) })
    const record = { installed: '2.1.300', tested: '2.1.300', versionState: 'in range' as const, modelsFound: null, modelsKnown: null, checkedAt: 1, running: false, failed: null, account: null }
    act(() => { useSentinelStore.setState({ snap: { lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null, findings: [], harnesses: { claude: record } }, panelOpen: false, focus: null }) })
  })
  afterEach(() => {
    act(() => { useSettingsStore.setState({ settings: before }) })
    act(() => { useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }) })
  })
  const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }

  it('a press on the Sentinel part opens its overlay under the group, as Services stands, and focus moves into it', async () => {
    await bar()
    sentinelPart().focus()
    await act(async () => { sentinelPart().click() })
    await settle()
    expect(sentinelShown()).toBe(true)
    expect(sentinelPart().getAttribute('aria-expanded')).toBe('true')
    // The same place as Services: beside the group, in its wrapper.
    expect(sentinelPanel()!.parentElement).toBe(group().parentElement)
    expect(sentinelPanel()!.className).toBe('svc-panel sen-panel')
    expect(sentinelPanel()!.contains(document.activeElement)).toBe(true)
    // Escape closes it and gives focus back to the part.
    await escapeOn(document.activeElement as HTMLElement)
    expect(sentinelShown()).toBe(false)
    expect(document.activeElement).toBe(sentinelPart())
    await wait(250)
    expect(sentinelPanel()).toBeNull()
  })

  it('opening Services closes Sentinel, and opening Sentinel closes Services', async () => {
    await bar()
    await act(async () => { sentinelPart().click() })
    await settle()
    expect(sentinelShown()).toBe(true)
    await act(async () => { pill().click() })
    await settle()
    expect(shown()).toBe(true)
    expect(useSentinelStore.getState().panelOpen).toBe(false)
    expect(sentinelShown()).toBe(false)
    await act(async () => { sentinelPart().click() })
    await settle()
    expect(sentinelShown()).toBe(true)
    expect(shown()).toBe(false)
    expect(pill().getAttribute('aria-expanded')).toBe('false')
    await wait(250)
    expect(panel()).toBeNull()
  })

  it('a state push never opens it', async () => {
    await bar()
    const snap = useSentinelStore.getState().snap!
    act(() => { useSentinelStore.getState().applyUpdate({ ...snap, lastAnalysisAt: 2, findings: [{ id: 'cc:2.1.300:1', kind: 'compat', severity: 'high', title: 'Hooks changed', evidence: 'e', status: 'open', createdAt: 2 }] }) })
    await settle()
    expect(sentinelPanel()).toBeNull()
    expect(useSentinelStore.getState().panelOpen).toBe(false)
  })
})

