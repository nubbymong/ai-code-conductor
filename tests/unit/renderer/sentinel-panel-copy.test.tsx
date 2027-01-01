// @vitest-environment jsdom
// Wiring test for the Sentinel report Copy buttons (the modal previously had no
// way to get its text out). 2.1.3-beta.36 (lane SVS; the approved Services and
// Sentinel v4, canvas 2db7e0ab91292cecba6c3577): the overlay's menu holds
// Copy report, which writes the whole report with the open row's assistant
// first (Claude Code and Codex alike), and a finding's evidence holds a Copy
// that writes that finding, through the real component + store.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import SentinelPanel from '../../../src/renderer/components/sentinel/SentinelPanel'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { formatSentinelReportText, formatFindingText } from '../../../src/renderer/components/sentinel/sentinel-report-text'
import type { SentinelFinding, SentinelHarnessRecord, SentinelProvider, SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import { usesCodex } from '../../../src/renderer/onboarding/provider-choice'
import '../../helpers/window-providers'

;(globalThis as never as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A genuinely reaching finding (high severity, hits a CCC surface, not managed-only
// or an unused-model env) so it survives the reachability gate and the overlay
// lists it with its Copy.
const compat: SentinelFinding = {
  id: 'c1',
  kind: 'compat',
  severity: 'high',
  title: 'Statusline stdin fields renamed',
  evidence: 'model.id removed from the statusline JSON payload',
  affectedFeature: 'statusline',
  surface: 3,
  status: 'open',
  createdAt: 1,
}
const codexFinding: SentinelFinding = { ...compat, id: 'x1', provider: 'codex', severity: 'warn', title: 'Codex hook payload changed', evidence: 'the Stop hook payload drops turn_id' }
const record = (installed: string): SentinelHarnessRecord => ({ installed, tested: installed, versionState: 'in range', modelsFound: null, modelsKnown: null, checkedAt: 1, running: false, failed: null, account: null })
const snap: SentinelStateSnapshot = {
  lastSeenCcVersion: '2.1.177',
  analyzing: false,
  lastAnalysisAt: 1700000000000,
  lastAnalysisError: null,
  findings: [compat, codexFinding],
  harnesses: { claude: record('2.1.177'), codex: record('0.130.0') },
}
const BOTH: SentinelProvider[] = ['claude', 'codex']

let writeText: ReturnType<typeof vi.fn>
let container: HTMLDivElement
let root: Root
let before: ReturnType<typeof useSettingsStore.getState>['settings']

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  ;(window as never as { electronAPI: unknown }).electronAPI = { sentinel: { rerun: vi.fn(), setStatus: vi.fn() }, debug: { openFolder: vi.fn() } }
  before = useSettingsStore.getState().settings
  useSettingsStore.setState({ settings: { ...before, claudeEnabled: true, codexEnabled: true } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useSettingsStore.setState({ settings: before })
  act(() => useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }))
})

async function show(s: SentinelStateSnapshot) {
  expect(usesCodex(useSettingsStore.getState().settings), 'codexEnabled: both assistants in use').toBe(true)
  act(() => useSentinelStore.setState({ snap: s, panelOpen: true }))
  act(() => root.render(<SentinelPanel open onClose={() => {}} inUse={BOTH} />))
  await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}
function click(el: Element | null) {
  expect(el).toBeTruthy()
  act(() => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}
async function copyReport() {
  click(container.querySelector('[data-testid="sentinel-panel-menu"]'))
  const item = [...document.querySelectorAll('[data-item-menu] [role="menuitem"]')].find((e) => e.textContent === 'Copy report')
  await act(async () => { click(item ?? null) })
}

describe('SentinelPanel copy', () => {
  it('Copy report writes the whole report, Claude Code first with nothing open', async () => {
    await show(snap)
    await copyReport()
    const text = writeText.mock.calls[0][0] as string
    expect(text).toBe(formatSentinelReportText(snap, BOTH, { first: null }))
    expect(text.indexOf('Claude Code 2.1.177')).toBeLessThan(text.indexOf('Codex 0.130.0'))
  })

  it('with the Codex row open, the report puts Codex first', async () => {
    await show(snap)
    click(container.querySelector('[data-testid="sentinel-row-codex-toggle"]'))
    await copyReport()
    const text = writeText.mock.calls[0][0] as string
    expect(text).toBe(formatSentinelReportText(snap, BOTH, { first: 'codex' }))
    expect(text.indexOf('Codex 0.130.0')).toBeLessThan(text.indexOf('Claude Code 2.1.177'))
  })

  it("a finding's Copy writes just that finding", async () => {
    await show(snap)
    click(container.querySelector('[data-testid="sentinel-row-codex-toggle"]'))
    click(container.querySelector('[data-find="x1"] [data-testid="sentinel-finding-open"]'))
    await act(async () => { click(container.querySelector('[data-find="x1"] [data-testid="sentinel-finding-copy"]')) })
    expect(writeText).toHaveBeenCalledWith(formatFindingText(codexFinding))
  })

  it('Copy report is there with no findings too: the report says each was checked', async () => {
    const empty: SentinelStateSnapshot = { ...snap, findings: [] }
    await show(empty)
    await copyReport()
    expect(writeText).toHaveBeenCalledWith(formatSentinelReportText(empty, BOTH, { first: null }))
  })
})

// P3.9 (row 42): the same overlay for Codex, no parallel UI. 2.1.3-beta.36:
// one row for each assistant in use, its own version and result; one not
// checked yet says so on its row alone, and nothing calls it clear.
describe('SentinelPanel for Codex (P3.9)', () => {
  const rowText = (h: SentinelProvider) => container.querySelector(`[data-testid="sentinel-row-${h}-toggle"]`)?.textContent ?? null
  const word = (h: SentinelProvider) => container.querySelector(`[data-testid="sentinel-row-${h}-state"]`)?.textContent ?? null
  const render = async (s: SentinelStateSnapshot, inUse: SentinelProvider[]) => {
    act(() => useSentinelStore.setState({ snap: s, panelOpen: true }))
    act(() => root.render(<SentinelPanel open onClose={() => {}} inUse={inUse} />))
    await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  }

  it('both on: a row for each, its own version', async () => {
    await render({ ...snap, findings: [] }, BOTH)
    expect(rowText('claude')).toBe('Claude Code2.1.177no issues')
    expect(rowText('codex')).toBe('Codex0.130.0no issues')
  })

  it('Codex only: nothing about Claude Code', async () => {
    await render({ ...snap, findings: [] }, ['codex'])
    expect(rowText('claude')).toBeNull()
    expect(container.textContent).not.toMatch(/Claude/)
    expect(word('codex')).toBe('no issues')
  })

  it('Codex not checked yet: its row says so, and only Claude Code is called clear', async () => {
    await render({ ...snap, findings: [], harnesses: { claude: record('2.1.177') } }, BOTH)
    expect(word('codex')).toBe('not checked')
    expect(word('claude')).toBe('no issues')
    expect(container.textContent).not.toContain('unknown')
  })

  it('nothing checked yet: no row is called clear', async () => {
    await render({ ...snap, findings: [], harnesses: {} }, BOTH)
    expect(word('claude')).toBe('not checked')
    expect(word('codex')).toBe('not checked')
    expect(container.textContent).not.toContain('no issues')
  })

  it("while Codex's update is checked, its row says so (an older reader's flag too)", async () => {
    await render({ ...snap, findings: [], harnesses: { claude: record('2.1.177'), codex: { ...record('0.130.0'), running: true } } }, BOTH)
    expect(word('codex')).toBe('checking')
    expect(word('claude')).toBe('no issues')
    await render({ ...snap, findings: [], analyzing: true, analyzingProvider: 'codex' }, BOTH)
    expect(word('codex')).toBe('checking')
  })

  it("a Codex finding is on Codex's row, its At the surface as Codex's", async () => {
    const f: SentinelFinding = { ...compat, id: 'codex-update:0.156.1:0', provider: 'codex', surface: 3 }
    await render({ ...snap, findings: [f] }, BOTH)
    expect(container.querySelector('[data-testid="sentinel-row-claude"] [data-testid="sentinel-finding"]')).toBeNull()
    click(container.querySelector('[data-testid="sentinel-row-codex-toggle"]'))
    click(container.querySelector(`[data-find="${f.id}"] [data-testid="sentinel-finding-open"]`))
    const at = container.querySelector(`[data-find="${f.id}"] .svc-kv`)!.textContent
    expect(at).toContain('Atsession files')
  })
})
