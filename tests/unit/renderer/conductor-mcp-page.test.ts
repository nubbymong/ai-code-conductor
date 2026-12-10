// @vitest-environment jsdom
/**
 * P7.4 regression: ConductorMcpPage renders the umbrella header
 * + every sub-tool card (Vision, Agent Canvas, Codex review, Claude review,
 * Host transfer). Each sub-tool card is independent -- the page does not
 * gate the review tools or host transfer on browser state; the review cards
 * follow their own conditions (tests/unit/renderer/codex-review-sub-tool.test.ts).
 *
 * The Agent Canvas card landed with the canvas phases; this file is the
 * only place that pins it to the *page*, so a card that stops being
 * mounted fails here rather than passing on its own isolated render test.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const mockState = {
  serverRunning: true,
  mcpPort: 19333,
  visionConfig: { browser: 'chrome', debugPort: 9222, headless: true },
  browserRunning: false,
  browserConnected: false,
  error: null,
  loadConfig: vi.fn(),
  saveConfig: vi.fn(),
  launchBrowser: vi.fn(),
  stopBrowser: vi.fn(),
  fetchStatus: vi.fn(),
  handleStatusChanged: vi.fn(),
}

// Selector-aware mock: the page now reads via `useConductorMcpStore((s) => s.x)`
// (Zustand selector form), while child sub-tools still call it with no
// selector. Support both: apply the selector when given, else return the
// whole state object (real Zustand behaviour).
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({
  useConductorMcpStore: (sel?: (s: typeof mockState) => unknown) =>
    sel ? sel(mockState) : mockState,
}))

const { default: ConductorMcpPage } = await import('../../../src/renderer/components/ConductorMcpPage')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')

describe('ConductorMcpPage umbrella (P7.4)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  it('renders the Conductor MCP header with server status + port', () => {
    act(() => { root.render(React.createElement(ConductorMcpPage)) })
    const text = container.textContent ?? ''
    expect(text).toContain('Conductor MCP')
    expect(text).toContain('Running on port 19333')
    expect(text).not.toContain('Running -- port')
  })

  it('renders all five sub-tool cards', () => {
    act(() => { root.render(React.createElement(ConductorMcpPage)) })
    const text = container.textContent ?? ''
    expect(text).toContain('Vision (browser automation)')
    expect(text).toContain('Agent Canvas')
    expect(text).toContain('Codex review (Claude-driven)')
    expect(text).toContain('Claude review (Codex-driven)')
    expect(text).toContain('Host transfer')
  })

  it('shows host transfer as Available even when browser is stopped', () => {
    act(() => { root.render(React.createElement(ConductorMcpPage)) })
    const html = container.innerHTML
    expect(html).toContain('Available')
  })

  it('names every tool the server takes down with it when it is not running', () => {
    // The degraded state used to list three tools while four ship, so the
    // canvas looked like it had failed for some other reason.
    mockState.serverRunning = false
    try {
      act(() => { root.render(React.createElement(ConductorMcpPage)) })
      const text = container.textContent ?? ''
      expect(text).toContain('Conductor MCP server is not running')
      expect(text).toContain('Vision')
      expect(text).toContain('Codex review')
      expect(text).toContain('Claude review')
      expect(text).toContain('host transfer')
      expect(text).toContain('Agent Canvas')
    } finally {
      mockState.serverRunning = true
    }
  })
})

// 2.1.3-beta.34 (TK, B2/B3): no page shows a Sentinel finding. The header used
// to carry a badge with the finding's own sentence for any open finding tagged
// mcp, the leftovers the Sentinel panel no longer lists among them; the
// title-bar Sentinel part is now the one place a finding shows.
describe('ConductorMcpPage header: no Sentinel badge', () => {
  it('names no Sentinel finding tagged for this page, a leftover or a breaking one, with Sentinel on', () => {
    const settingsBefore = useSettingsStore.getState().settings
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true } as typeof DEFAULT_SETTINGS })
    useSentinelStore.setState({ snap: {
      lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
      findings: [
        { id: 'cc:2.1.187:3', kind: 'compat', severity: 'info', title: 'MCP config note', evidence: '- An MCP note', affectedFeature: 'mcp', badgeText: 'A leftover sentence about MCP.', status: 'open', createdAt: 1 },
        { id: 'minver:mcp-x', kind: 'compat', severity: 'high', title: 'Older than required for: mcp', evidence: 'mcp contract', affectedFeature: 'mcp', badgeText: 'Needs a newer Claude Code for MCP.', status: 'open', createdAt: 2 },
      ],
    } })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      act(() => { root.render(React.createElement(ConductorMcpPage)) })
      const text = container.textContent ?? ''
      expect(text).toContain('Running on port 19333')
      expect(text).not.toContain('A leftover sentence about MCP.')
      expect(text).not.toContain('Needs a newer Claude Code for MCP.')
      expect(text).not.toContain('Older than required')
    } finally {
      act(() => { root.unmount() })
      container.remove()
      useSentinelStore.setState({ snap: null })
      useSettingsStore.setState({ settings: settingsBefore })
    }
  })
})
