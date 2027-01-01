// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// The settings the bar reads: stable, with Sentinel off unless a case turns it on.
const bar = vi.hoisted(() => ({ settings: { updateChannel: 'stable' } as Record<string, unknown> }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (selector: (s: any) => any) =>
    selector({ settings: bar.settings }),
}))

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({
  default: () => createElement('div', { 'data-testid': 'theme-toggle' }),
}))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as any).window.electronAPI = {
    window: {
      isMaximized: vi.fn().mockResolvedValue(false),
      onMaximizedChanged: vi.fn().mockReturnValue(() => {}),
      minimize: vi.fn(),
      maximize: vi.fn(),
      close: vi.fn(),
    },
    serviceStatus: {
      get: vi.fn().mockResolvedValue(null),
      onUpdate: vi.fn().mockReturnValue(() => {}),
    },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(null),
      restart: vi.fn(),
      onUpdate: vi.fn().mockReturnValue(() => {}),
    },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  bar.settings = { updateChannel: 'stable' }
  act(() => useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }))
})

describe('TitleBar surface tier (U1 shell chrome)', () => {
  it('uses --surface-panel (aligned to the side panel/rails), not the near-black --surface-chrome', () => {
    act(() => {
      root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} }))
    })
    const bar = container.firstChild as HTMLElement
    // Aligned to --surface-panel so the top chrome matches the panel/rail depth
    // instead of floating at the lighter --surface-raised card tier.
    expect(bar.style.background).toContain('var(--surface-panel)')
    expect(bar.style.background).not.toContain('var(--surface-chrome)')
  })
})

describe('TitleBar: one surface in every state (#275, then 2.1.3-beta.33 lane V3)', () => {
  // The bar used to tint its middle with the worst status (#275 fixed that
  // tint when it had become invalid CSS and the bar fell to TRANSPARENT). The
  // approved "Sidebar and title bar" mockup v8 draws no tint in any state of
  // its strip, an outage included: the part that is not well is tinted and
  // says its word (its API part eases in for it). So the bar is the panel,
  // a valid value, whatever the status pages say.
  it('keeps the panel fill, never a tint, when a status is degraded', () => {
    ;(globalThis as any).window.electronAPI.serviceStatus.get = vi.fn().mockResolvedValue({
      worst: 'degraded_performance',
      api: { status: 'degraded_performance' },
      updatedAt: new Date().toISOString(),
      // P3.4: Claude's pills (and their tint) show once its page has been read.
      claudeReadAt: new Date().toISOString(),
    })
    act(() => {
      root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} }))
    })
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      const bar = container.firstChild as HTMLElement
      const bg = bar.style.background
      // The panel fill, a value jsdom accepts (an empty style here is the
      // #275 failure: a declaration a browser cannot parse).
      expect(bg).toBe('var(--surface-panel)')
      expect(bg).not.toContain('gradient')
      expect(bg).not.toContain('color-mix')
      // The degraded API is said by its own part, tinted, with its word.
      const api = container.querySelector('[data-testid="status-pill-API"]') as HTMLElement
      expect(api.hasAttribute('data-gone')).toBe(false)
      expect(api.getAttribute('data-tone')).toBe('warn')
    })
  })

  // 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4): a
  // breaking finding raises a count on its assistant's logo and tints nothing
  // else: the bar keeps the panel fill.
  it('keeps the panel fill, never a tint, when Sentinel raises a mark', async () => {
    ;(globalThis as any).window.electronAPI.serviceStatus.get = vi.fn().mockResolvedValue({
      worst: 'operational', fetchedAt: new Date().toISOString(), claudeReadAt: new Date().toISOString(),
    })
    const settle = () => act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 0)) })
    bar.settings = { updateChannel: 'stable', sentinelEnabled: true }
    act(() => useSentinelStore.setState({
      snap: {
        lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
        findings: [{ id: 'cc:2.1.300:1', kind: 'compat', severity: 'high', title: 'Field renamed', evidence: 'model.id removed', affectedFeature: 'statusline', surface: 3, status: 'open', createdAt: 1, provider: 'claude' }],
        harnesses: { claude: { installed: '2.1.300', tested: '2.1.300', versionState: 'in range', modelsFound: null, modelsKnown: null, checkedAt: 1, running: false, failed: null, account: null } },
      },
    }))
    act(() => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
    const mark = container.querySelector('[data-sen-mark="claude"]') as HTMLElement
    expect(mark.hasAttribute('data-off')).toBe(false)
    expect(mark.textContent).toBe('1')
    const el = container.firstChild as HTMLElement
    expect(el.style.background).toBe('var(--surface-panel)')
    expect(el.style.background).not.toContain('color-mix')
    // The mark stands inside its assistant's logo (out of the flow, styles.css .cap-mark), not beside it.
    expect(container.querySelector('.cap-logo[data-harness="claude"]')!.contains(mark)).toBe(true)
  })
})
