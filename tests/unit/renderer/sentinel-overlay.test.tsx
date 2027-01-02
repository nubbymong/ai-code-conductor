// @vitest-environment jsdom
// The Sentinel overlay (2.1.3-beta.36, lane SVS; the approved Services and
// Sentinel v4, canvas 2db7e0ab91292cecba6c3577): one row for each assistant
// in use (its mark, name, version, one result, a chevron); one row open at a
// time; open, a row shows why its check could not run (with Use <account>
// only for an account reason, on an account set in Settings, when another
// can run it), its findings (Mute, Dismiss and the chevron for what was found,
// one open at a time), its checks and the account it ran on. States, not sentences.
//
// The rows here are the assistants of SENTINEL_PROVIDERS in order, named by
// position (A, B), so the overlay is pinned for every one of them alike.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { SentinelAccountRow } from '../../../src/renderer/components/sentinel/sentinelAccounts'
import {
  SENTINEL_ACCOUNT_SETTING, SENTINEL_HARNESS_NAME, SENTINEL_PROVIDERS,
  type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider, type SentinelStateSnapshot,
} from '../../../src/shared/sentinel-types'

;(globalThis as never as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const [A, B] = SENTINEL_PROVIDERS

// The accounts each row may name: the Accounts page's lines are read in the
// app; here each assistant's rows are given.
const accts = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]> }))
vi.mock('../../../src/renderer/components/sentinel/sentinelAccounts', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/components/sentinel/sentinelAccounts')>()
  return { ...real, useSentinelLedger: () => [], sentinelAccountRows: (_items: unknown, h: string) => accts.rows[h] ?? [] }
})

const panelModule = await import('../../../src/renderer/components/sentinel/SentinelPanel')
const SentinelPanel = panelModule.default
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { formatSentinelReportText } = await import('../../../src/renderer/components/sentinel/sentinel-report-text')
const { SEN_HOURS_NUMBER, SEN_HOURS_UNIT, SENTINEL_CSS } = await import('../../../src/renderer/components/sentinel/sentinelCss')
const { ResetHours } = await import('../../../src/renderer/components/switch-account/SwitchRows')

const row = (id: string, name: string, over: Partial<SentinelAccountRow> = {}): SentinelAccountRow => ({
  id, name, role: null, colourKey: 'blue', used: 20, approx: false, band: 'green', usedTitle: 'Weekly 20% used', hours: 30, hoursTitle: 'Resets in 30 h', order: 0, usable: true, primary: false, ...over,
})
const rec = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({
  installed: '2.1.300', tested: '2.1.300', versionState: 'in range', modelsFound: 4, modelsKnown: 4, checkedAt: new Date(2026, 11, 11, 14, 2).getTime(),
  running: false, failed: null, account: null, ...over,
})
// A finding that reaches the setup (it meets the status line).
const finding = (id: string, severity: SentinelFinding['severity'], over: Partial<SentinelFinding> = {}): SentinelFinding => ({
  id, kind: severity === 'info' ? 'info' : 'compat', severity, title: `Statusline field ${id} renamed`, evidence: `model.id removed from the statusline JSON payload (${id})`,
  affectedFeature: 'statusline', surface: 3, status: 'open', createdAt: 1, ccVersionTo: '2.1.300', ...over,
})
const snapOf = (over: Partial<SentinelStateSnapshot> = {}): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null, findings: [], harnesses: { [A]: rec(), [B]: rec({ installed: '0.130.0', tested: '0.130.0' }) }, ...over,
})

let container: HTMLDivElement
let root: Root
let calls: Array<[string, unknown]>
let writeText: ReturnType<typeof vi.fn>
let settingsBefore: ReturnType<typeof useSettingsStore.getState>

beforeEach(() => {
  calls = []
  accts.rows = {}
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  ;(window as never as { electronAPI: unknown }).electronAPI = {
    sentinel: {
      rerun: vi.fn(async (h?: SentinelProvider) => { calls.push(['rerun', h]) }),
      setStatus: vi.fn(async (id: string, status: string) => { calls.push(['setStatus', [id, status]]) }),
    },
    debug: { openFolder: vi.fn(async () => { calls.push(['openFolder', null]) }) },
  }
  settingsBefore = useSettingsStore.getState()
  useSettingsStore.setState({ updateSettings: (async (u: Record<string, unknown>) => { calls.push(['save', u]) }) as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useSettingsStore.setState({ updateSettings: settingsBefore.updateSettings, settings: settingsBefore.settings })
  act(() => useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }))
})

const tick = async (ms = 5) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }
async function show(snap: SentinelStateSnapshot, inUse: readonly SentinelProvider[] = [A, B]) {
  act(() => useSentinelStore.setState({ snap, panelOpen: true }))
  act(() => root.render(<SentinelPanel open onClose={() => calls.push(['close', null])} inUse={inUse} />))
  await tick()
}
const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
const rowEl = (h: SentinelProvider) => q(`[data-testid="sentinel-row-${h}"]`)!
const toggle = (h: SentinelProvider) => q(`[data-testid="sentinel-row-${h}-toggle"]`)!
const stateOf = (h: SentinelProvider) => q(`[data-testid="sentinel-row-${h}-state"]`)!
const press = (el: Element | null) => { expect(el).toBeTruthy(); act(() => { (el as HTMLElement).click() }) }
const isOpen = (h: SentinelProvider) => toggle(h).getAttribute('aria-expanded') === 'true'

describe('the rows: one for each assistant in use', () => {
  it('each in order: its mark, name, version, one result and a chevron; nothing open at first', async () => {
    await show(snapOf())
    const rows = [...container.querySelectorAll('[data-sen-h]')].map((e) => e.getAttribute('data-sen-h'))
    expect(rows).toEqual([A, B])
    for (const h of [A, B]) {
      const r = rowEl(h)
      expect(r.querySelector('.svc-name')!.textContent).toBe(SENTINEL_HARNESS_NAME[h])
      expect(r.querySelector('.sen-ver')!.textContent).toBe(h === A ? '2.1.300' : '0.130.0')
      expect(r.querySelectorAll('.svc-st')).toHaveLength(1)
      expect(r.querySelector('.svc-exp')).not.toBeNull()
      expect(isOpen(h)).toBe(false)
      expect(q(`[data-testid="sentinel-row-${h}-detail"]`)!.hasAttribute('inert')).toBe(true)
    }
  })

  it('the panel\'s module exports its component alone (a default export is the file\'s sole export)', () => {
    expect(Object.keys(panelModule)).toEqual(['default'])
  })

  it('only the assistants in use', async () => {
    await show(snapOf(), [B])
    expect([...container.querySelectorAll('[data-sen-h]')].map((e) => e.getAttribute('data-sen-h'))).toEqual([B])
  })

  it('every result word, on its tone', async () => {
    const cases: Array<[Partial<SentinelHarnessRecord>, SentinelFinding[], string, string]> = [
      [{ running: true }, [], 'busy', 'checking'],
      [{ failed: 'limit' }, [], 'void', 'not checked'],
      [{}, [finding('h1', 'high'), finding('h2', 'high'), finding('w1', 'warn')], 'high', '2 breaking'],
      [{}, [finding('w1', 'warn')], 'warn', '1 warning'],
      [{}, [finding('w1', 'warn'), finding('w2', 'warn')], 'warn', '2 warnings'],
      [{ installed: '2.1.301', versionState: 'untested' }, [], 'warn', 'untested'],
      [{}, [finding('i1', 'info')], 'info', '1 info'],
      [{}, [], 'ok', 'no issues'],
    ]
    for (const [r, findings, tone, word] of cases) {
      await show(snapOf({ harnesses: { [A]: rec(r) }, findings }), [A])
      expect(stateOf(A).getAttribute('data-tone'), word).toBe(tone)
      expect(stateOf(A).textContent, word).toBe(word)
      expect(toggle(A).getAttribute('aria-label')).toBe(`${SENTINEL_HARNESS_NAME[A]} ${r.installed ?? '2.1.300'}, ${word}`)
    }
    // No record yet: not checked.
    await show(snapOf({ harnesses: {} }), [A])
    expect(stateOf(A).textContent).toBe('not checked')
  })

  it('one row open at a time; a press on the open one closes it', async () => {
    await show(snapOf())
    press(toggle(A))
    expect(isOpen(A)).toBe(true)
    expect(rowEl(A).getAttribute('aria-current')).toBe('true')
    expect(q(`[data-testid="sentinel-row-${A}-detail"]`)!.hasAttribute('inert')).toBe(false)
    press(toggle(B))
    expect(isOpen(A)).toBe(false)
    expect(isOpen(B)).toBe(true)
    expect(rowEl(A).hasAttribute('aria-current')).toBe(false)
    press(toggle(B))
    expect(isOpen(B)).toBe(false)
  })

  it("opened from an assistant's mark: that row is open, and each press asks again", async () => {
    await show(snapOf())
    act(() => useSentinelStore.getState().openAt(B))
    await tick()
    expect(isOpen(B)).toBe(true)
    press(toggle(B))
    expect(isOpen(B)).toBe(false)
    act(() => useSentinelStore.getState().openAt(B))
    await tick()
    expect(isOpen(B)).toBe(true)
  })
})

describe('the findings', () => {
  const snap = () => snapOf({
    findings: [
      finding('w1', 'warn'), finding('h1', 'high'), finding('i1', 'info'),
      finding('m1', 'warn', { status: 'muted' }),
      // Reaching nothing here (a managed-only setting): not listed, not counted.
      finding('n1', 'warn', { title: 'enforceAvailableModels', evidence: 'Added enforceAvailableModels managed setting', affectedFeature: undefined, surface: undefined }),
      finding('d1', 'high', { status: 'dismissed' }),
      finding('b1', 'high', { provider: B }),
    ],
  })

  it('breaking first, then warnings, then info; muted ones dimmed and not counted; those reaching nothing not listed', async () => {
    await show(snap())
    press(toggle(A))
    const list = [...rowEl(A).querySelectorAll('[data-testid="sentinel-finding"]')]
    expect(list.map((e) => e.getAttribute('data-find'))).toEqual(['h1', 'w1', 'm1', 'i1'])
    expect(list.map((e) => e.getAttribute('data-sev'))).toEqual(['high', 'warn', 'warn', 'info'])
    expect(list.map((e) => e.hasAttribute('data-muted'))).toEqual([false, false, true, false])
    expect(q(`[data-testid="sentinel-row-${A}-count"]`)!.textContent).toBe('3')
    expect(stateOf(A).textContent).toBe('1 breaking')
    // Each assistant's own: B's finding is on B's row alone.
    expect(rowEl(B).querySelectorAll('[data-testid="sentinel-finding"]')).toHaveLength(1)
    // The name is cut with its whole on hover; the severity is its dot.
    expect(list[0].querySelector('.sen-find-n')!.getAttribute('title')).toBe('Statusline field h1 renamed')
    expect(list[0].querySelector('.sen-sev')!.getAttribute('aria-label')).toBe('Breaking')
  })

  it('Mute and Unmute set the status', async () => {
    await show(snap())
    press(toggle(A))
    const mute = (id: string) => q(`[data-find="${id}"] [data-testid="sentinel-finding-mute"]`)!
    expect(mute('h1').textContent).toBe('Mute')
    expect(mute('m1').textContent).toBe('Unmute')
    press(mute('h1'))
    press(mute('m1'))
    await tick()
    expect(calls.filter((c) => c[0] === 'setStatus').map((c) => c[1])).toEqual([['h1', 'muted'], ['m1', 'open']])
  })

  it('Dismiss sets the status: a button on every finding row, after Mute, and a dismissed finding leaves the list and the count (SENT39)', async () => {
    await show(snap())
    press(toggle(A))
    const dismiss = (id: string) => q(`[data-find="${id}"] [data-testid="sentinel-finding-dismiss"]`)!
    for (const id of ['h1', 'w1', 'm1', 'i1']) {
      expect(dismiss(id), id).toBeTruthy()
      expect(dismiss(id).textContent, id).toBe('Dismiss')
      expect(dismiss(id).className, id).toContain('sen-quiet')
      const line = q(`[data-find="${id}"] .sen-find-line`)!
      const names = [...line.children].map((e) => e.getAttribute('data-testid') ?? e.className)
      expect(names.indexOf('sentinel-finding-dismiss'), id).toBe(names.indexOf('sentinel-finding-mute') + 1)
    }
    expect(rowEl(B).querySelector('[data-testid="sentinel-finding-dismiss"]')!.textContent).toBe('Dismiss')
    press(dismiss('h1'))
    press(dismiss('m1'))
    await tick()
    expect(calls.filter((c) => c[0] === 'setStatus').map((c) => c[1])).toEqual([['h1', 'dismissed'], ['m1', 'dismissed']])
    // Main sets the status and pushes the state: the finding is gone from the list and the count.
    await show(snapOf({ findings: [finding('w1', 'warn'), finding('h1', 'high', { status: 'dismissed' }), finding('m1', 'warn', { status: 'dismissed' })] }))
    press(toggle(A))
    expect([...rowEl(A).querySelectorAll('[data-testid="sentinel-finding"]')].map((e) => e.getAttribute('data-find'))).toEqual(['w1'])
    expect(q(`[data-testid="sentinel-row-${A}-count"]`)!.textContent).toBe('1')
    expect(stateOf(A).textContent).toBe('1 warning')
  })

  it('the evidence toggle is the row\'s chevron: no words, Details for its label and tip, aria-expanded for its state (SENT39)', async () => {
    await show(snap())
    press(toggle(A))
    const open = (id: string) => q(`[data-find="${id}"] [data-testid="sentinel-finding-open"]`)!
    const b = open('h1')
    expect(b.textContent).toBe('')
    expect(b.getAttribute('aria-label')).toBe('Details')
    expect(b.getAttribute('title')).toBe('Details')
    expect(b.className).toContain('svc-exp')
    expect(b.querySelector('svg path')).not.toBeNull()
    expect(b.getAttribute('aria-controls')).toBe('sen-ev-h1')
    expect(b.getAttribute('aria-expanded')).toBe('false')
    press(b)
    expect(open('h1').getAttribute('aria-expanded')).toBe('true')
    expect(open('h1').getAttribute('aria-label')).toBe('Details')
    press(open('h1'))
    expect(open('h1').getAttribute('aria-expanded')).toBe('false')
    // No word in a finding's own line reads as closing it.
    for (const e of container.querySelectorAll('[data-testid="sentinel-finding"] .sen-find-line button')) expect(['Open', 'Close']).not.toContain(e.textContent)
  })

  // SENT39 review round: Dismiss is for good, and the row says so and says what it acted on.
  const dismissOf = (id: string) => q(`[data-find="${id}"] [data-testid="sentinel-finding-dismiss"]`)!
  const noteText = () => q('[data-testid="sentinel-note"]')!.textContent

  it('Dismiss says on hover that it is for good, and the finding row names itself once for a screen reader', async () => {
    await show(snap())
    press(toggle(A))
    expect(dismissOf('h1').getAttribute('title')).toBe('Remove for good')
    expect(q('[data-testid="sentinel-finding-mute"]')!.hasAttribute('title')).toBe(false)
    const fr = q('[data-find="h1"]')!
    expect(fr.getAttribute('role')).toBe('group')
    expect(fr.getAttribute('aria-label')).toBe('Statusline field h1 renamed')
  })

  // main's snapshot that leaves the dismissed finding out, as it comes after a real Dismiss (the mocked setStatus leaves the
  // rows in place): the rows are keyed by the finding's id, so the focus moved on to the neighbour stays on it through the re-render.
  const pushFindings = async (ids: Array<[string, SentinelFinding['severity']]>) => {
    act(() => useSentinelStore.setState({ snap: snapOf({ findings: ids.map(([id, sev]) => finding(id, sev)) }) }))
    await tick()
  }

  it('Dismiss moves the focus on before its row goes, and the focus stays there when the snapshot without it comes: the next finding\'s Dismiss, else the previous one\'s, else the assistant\'s row', async () => {
    await show(snapOf({ findings: [finding('h1', 'high'), finding('w1', 'warn'), finding('i1', 'info')] }))
    press(toggle(A))
    dismissOf('h1').focus()
    press(dismissOf('h1'))
    await tick()
    expect(document.activeElement).toBe(dismissOf('w1'))
    await pushFindings([['w1', 'warn'], ['i1', 'info']])
    expect(q('[data-find="h1"]')).toBeNull()
    expect(document.activeElement).toBe(dismissOf('w1'))
    press(dismissOf('w1'))
    await tick()
    expect(document.activeElement).toBe(dismissOf('i1'))
    await pushFindings([['i1', 'info']])
    expect(q('[data-find="w1"]')).toBeNull()
    expect(document.activeElement).toBe(dismissOf('i1'))
    // The last one: the one before it.
    await show(snapOf({ findings: [finding('w1', 'warn'), finding('i1', 'info')] }))
    dismissOf('i1').focus()
    press(dismissOf('i1'))
    await tick()
    expect(document.activeElement).toBe(dismissOf('w1'))
    await pushFindings([['w1', 'warn']])
    expect(q('[data-find="i1"]')).toBeNull()
    expect(document.activeElement).toBe(dismissOf('w1'))
    // The only one: the assistant's own row.
    await show(snapOf({ findings: [finding('w1', 'warn')] }))
    expect(isOpen(A)).toBe(true)
    dismissOf('w1').focus()
    press(dismissOf('w1'))
    await tick()
    expect(document.activeElement).toBe(toggle(A))
    await pushFindings([])
    expect(q('[data-find="w1"]')).toBeNull()
    expect(document.activeElement).toBe(toggle(A))
  })

  it('Dismiss leaves the focus where it was when the press did not come from that finding\'s own Dismiss', async () => {
    await show(snapOf({ findings: [finding('h1', 'high'), finding('w1', 'warn')] }))
    press(toggle(A))
    const rerun = q('[data-testid="sentinel-rerun"]')!
    rerun.focus()
    press(dismissOf('h1'))
    await tick()
    expect(document.activeElement).toBe(rerun)
  })

  it('Dismiss says Dismissed in the head\'s note; a press main refuses says Not dismissed', async () => {
    await show(snap())
    press(toggle(A))
    expect(noteText()).toBe('')
    press(dismissOf('h1'))
    await tick()
    expect(noteText()).toBe('Dismissed')
    ;(window.electronAPI.sentinel.setStatus as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'))
    press(dismissOf('w1'))
    await tick()
    expect(noteText()).toBe('Not dismissed')
  })

  it('a Dismiss main refuses puts the focus back on that finding\'s own Dismiss, not the neighbour\'s it moved to: a press of Enter again must not dismiss another', async () => {
    await show(snapOf({ findings: [finding('h1', 'high'), finding('w1', 'warn'), finding('i1', 'info')] }))
    press(toggle(A))
    ;(window.electronAPI.sentinel.setStatus as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'))
    dismissOf('w1').focus()
    press(dismissOf('w1'))
    await tick()
    expect(noteText()).toBe('Not dismissed')
    expect(document.activeElement).toBe(dismissOf('w1'))
    // The press that was taken: the focus stays on the neighbour, as there is nothing to put back.
    dismissOf('w1').focus()
    press(dismissOf('w1'))
    await tick()
    expect(noteText()).toBe('Dismissed')
    expect(document.activeElement).toBe(dismissOf('i1'))
    // A press that did not come from the focused Dismiss, refused, takes no focus.
    ;(window.electronAPI.sentinel.setStatus as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'))
    const rerun = q('[data-testid="sentinel-rerun"]')!
    rerun.focus()
    press(dismissOf('h1'))
    await tick()
    expect(noteText()).toBe('Not dismissed')
    expect(document.activeElement).toBe(rerun)
  })

  it('when its assistant starts checking, a finding control that holds the focus hands it to the assistant\'s row first (the group goes inert); a focus elsewhere stays', async () => {
    await show(snapOf({ findings: [finding('w1', 'warn')] }))
    press(toggle(A))
    const checking = (running: boolean) => snapOf({ findings: [finding('w1', 'warn')], harnesses: { [A]: rec({ running }), [B]: rec() } })
    const group = () => q(`[data-testid="sentinel-row-${A}-findings"]`)!
    for (const sel of ['[data-testid="sentinel-finding-dismiss"]', '[data-testid="sentinel-finding-mute"]', '[data-testid="sentinel-finding-open"]']) {
      await show(checking(false))
      expect(group().hasAttribute('inert')).toBe(false)
      q(`[data-find="w1"] ${sel}`)!.focus()
      expect(document.activeElement).toBe(q(`[data-find="w1"] ${sel}`))
      await show(checking(true))
      expect(group().hasAttribute('inert'), sel).toBe(true)
      expect(document.activeElement, sel).toBe(toggle(A))
    }
    // The head's Re-run keeps the focus it has when the check starts.
    await show(checking(false))
    const rerun = q('[data-testid="sentinel-rerun"]')!
    rerun.focus()
    await show(checking(true))
    expect(document.activeElement).toBe(rerun)
  })

  it('the finding\'s name is read whole while its details are open, and a press on the name opens them too; a press that ends a text selection does not', async () => {
    await show(snap())
    press(toggle(A))
    const fr = () => q('[data-find="h1"]')!
    const name = () => q('[data-find="h1"] .sen-find-n')!
    const chevron = () => q('[data-find="h1"] [data-testid="sentinel-finding-open"]')!
    expect(fr().hasAttribute('data-open')).toBe(false)
    press(name())
    expect(chevron().getAttribute('aria-expanded')).toBe('true')
    expect(fr().hasAttribute('data-open')).toBe(true)
    press(name())
    expect(chevron().getAttribute('aria-expanded')).toBe('false')
    expect(fr().hasAttribute('data-open')).toBe(false)
    // Selecting the name to copy it is not a press on it.
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Statusline field' } as unknown as Selection)
    press(name())
    expect(chevron().getAttribute('aria-expanded')).toBe('false')
    selection.mockRestore()
    // The CSS lets the open finding's name wrap, and keeps it one cut line when it is closed.
    expect(SENTINEL_CSS).toMatch(/\.sen-find\[data-open\] \.sen-find-n \{[^}]*white-space: normal/)
    expect(SENTINEL_CSS).toMatch(/\.sen-find\[data-open\] \.sen-find-line \{[^}]*height: auto/)
  })

  it('while its assistant is checking, the findings take no key press either (the dimmed rows are inert)', async () => {
    await show(snapOf({ findings: [finding('w1', 'warn')], harnesses: { [A]: rec({ running: true }), [B]: rec() } }))
    press(toggle(A))
    const group = () => q(`[data-testid="sentinel-row-${A}-findings"]`)!
    expect(group().hasAttribute('inert')).toBe(true)
    await show(snapOf({ findings: [finding('w1', 'warn')] }))
    expect(group().hasAttribute('inert')).toBe(false)
  })

  it('one evidence open at a time: At, Since, the text and Copy', async () => {
    await show(snap())
    press(toggle(A))
    const open = (id: string) => q(`[data-find="${id}"] [data-testid="sentinel-finding-open"]`)!
    press(open('h1'))
    expect(open('h1').getAttribute('aria-expanded')).toBe('true')
    const ev = q('[data-find="h1"] .svc-fold')!
    expect(ev.getAttribute('data-open')).toBe('true')
    expect(ev.querySelector('.svc-kv')!.textContent).toContain('At')
    expect(ev.querySelector('.svc-kv')!.textContent).toContain('Since2.1.300')
    press(open('w1'))
    expect(open('h1').getAttribute('aria-expanded')).toBe('false')
    expect(q('[data-find="h1"] .svc-fold')!.getAttribute('data-open')).toBe('false')
    expect(q('[data-find="w1"] .svc-fold')!.getAttribute('data-open')).toBe('true')
    press(q('[data-find="w1"] [data-testid="sentinel-finding-copy"]'))
    await tick()
    expect(writeText.mock.calls[0][0]).toContain('model.id removed from the statusline JSON payload (w1)')
    // Another row opening closes it.
    press(toggle(B))
    press(toggle(A))
    expect(open('w1').getAttribute('aria-expanded')).toBe('false')
  })
})

describe('the checks and the account line', () => {
  it('Checked at, Version Found/Tested/state, Models Found/Known/state', async () => {
    await show(snapOf({ harnesses: { [A]: rec({ installed: '2.1.301', tested: '2.1.300', versionState: 'untested', modelsFound: 6, modelsKnown: 4 }) } }), [A])
    press(toggle(A))
    const checks = rowEl(A).querySelector('[aria-label="Checks"]')!
    expect(checks.querySelector('.sen-at')!.textContent).toBe('14:02')
    const lines = [...checks.querySelectorAll('.sen-check')]
    expect(lines.map((l) => l.querySelector('.sen-check-n')!.textContent)).toEqual(['Version', 'Models'])
    expect(lines[0].textContent).toBe('VersionFound2.1.301Tested2.1.300untested')
    expect(lines[0].querySelector('.sen-check-s')!.getAttribute('data-state')).toBe('warn')
    expect(lines[0].querySelector('[data-hot]')!.textContent).toBe('2.1.301')
    expect(lines[1].textContent).toBe('ModelsFound6Known42 new')
    expect(lines[1].querySelector('.sen-check-s')!.getAttribute('data-state')).toBe('warn')
  })

  it('a model list that could not be read says so on the Models line, with no figures, in the not-checked tone', async () => {
    await show(snapOf({ harnesses: { [A]: rec({ modelsFound: null, modelsKnown: null, modelsUnread: true }) } }), [A])
    press(toggle(A))
    const line = [...rowEl(A).querySelectorAll('.sen-check')][1]
    expect(line.textContent).toBe('Modelscould not be read')
    expect(line.querySelector('.sen-check-s')!.getAttribute('data-state')).toBe('void')
  })

  it('a new model takes the tone of the model finding it comes with: breaking red, a warning amber, none amber; covered is green', async () => {
    const models = (found: number, known: number) => ({ harnesses: { [A]: rec({ modelsFound: found, modelsKnown: known }) } })
    const word = () => rowEl(A).querySelectorAll('.sen-check')[1].querySelector('.sen-check-s')!
    await show(snapOf({ ...models(6, 4), findings: [finding('models:missing:opus-9', 'high')] }), [A])
    press(toggle(A))
    expect(word().textContent).toBe('2 new')
    expect(word().getAttribute('data-state')).toBe('high')
    await show(snapOf({ ...models(6, 4), findings: [finding('models:missing:opus-9', 'warn')] }), [A])
    expect(word().getAttribute('data-state')).toBe('warn')
    // A breaking finding that is not a model one does not colour it.
    await show(snapOf({ ...models(6, 4), findings: [finding('cc:2.1.300:1', 'high')] }), [A])
    expect(word().getAttribute('data-state')).toBe('warn')
    await show(snapOf({ ...models(6, 4), findings: [] }), [A])
    expect(word().getAttribute('data-state')).toBe('warn')
    await show(snapOf({ ...models(4, 4), findings: [finding('models:missing:opus-9', 'high')] }), [A])
    expect(word().textContent).toBe('covered')
    expect(word().getAttribute('data-state')).toBe('ok')
    expect(SENTINEL_CSS).toMatch(/\.sen-check-s\[data-state="high"\] \{ --tone: var\(--status-danger\)/)
  })

  it('the account line\'s hours are found by their place in the real ResetHours, not by its utility classes', async () => {
    // The overlay's own Account line.
    accts.rows = { [A]: [row('acc-1', 'Home')] }
    await show(snapOf({ harnesses: { [A]: rec({ account: { id: 'acc-1', auto: true } }) } }), [A])
    press(toggle(A))
    const line = q(`[data-testid="sentinel-row-${A}-account"]`)!
    expect(line.querySelector(SEN_HOURS_NUMBER)!.textContent).toBe('30')
    expect(line.querySelector(SEN_HOURS_UNIT)!.textContent).toBe('h')
    // The rule that styles them is written with those very selectors; a dash (one span) has neither.
    expect(SENTINEL_CSS).toContain(`.sen-acct-line ${SEN_HOURS_NUMBER} {`)
    expect(SENTINEL_CSS).toContain(`.sen-acct-line ${SEN_HOURS_UNIT} {`)
    expect(SENTINEL_CSS).not.toMatch(/text-\\\[/)
    act(() => root.render(<span data-sen-hours><ResetHours row={{ hours: null, hoursTitle: '' }} /></span>))
    expect(container.querySelector(SEN_HOURS_NUMBER)).toBeNull()
    expect(container.querySelector(SEN_HOURS_UNIT)).toBeNull()
  })

  it('the account it ran on: its dot, name, Auto when Auto picked it, share and hours', async () => {
    accts.rows = { [A]: [row('acc-1', 'Home'), row('acc-2', 'Work', { order: 1 })] }
    await show(snapOf({ harnesses: { [A]: rec({ account: { id: 'acc-1', auto: true } }) } }), [A])
    press(toggle(A))
    const line = q(`[data-testid="sentinel-row-${A}-account"]`)!
    expect(line.querySelector('.svc-use-l')!.textContent).toBe('Account')
    expect(line.querySelector('[data-testid="switch-row-name"]')!.textContent).toBe('Home')
    expect(line.querySelector('[data-testid="switch-row-role"]')!.textContent).toBe('Auto')
    expect(line.textContent).toContain('20%')
    expect(line.textContent).toContain('30')
    // Set in Settings: no role.
    await show(snapOf({ harnesses: { [A]: rec({ account: { id: 'acc-2', auto: false } }) } }), [A])
    expect(q(`[data-testid="sentinel-row-${A}-account"] [data-testid="switch-row-role"]`)).toBeNull()
  })
})

describe('a check that could not run is said inside the row (UX review of the shots, 12 Dec)', () => {
  const head = () => rowEl(A).querySelector('[aria-label="Checks"] .sen-g-head')!
  const voidWord = () => q(`[data-testid="sentinel-row-${A}"] [data-testid="sentinel-checks-void"]`)

  it('findings kept: the pill names them, so the row and its list agree; the Checks head says not checked where the time stands', async () => {
    await show(snapOf({ harnesses: { [A]: rec({ failed: 'limit' }) }, findings: [finding('h1', 'high'), finding('w1', 'warn')] }), [A])
    expect(stateOf(A).textContent).toBe('1 breaking')
    expect(stateOf(A).getAttribute('data-tone')).toBe('high')
    press(toggle(A))
    expect(q(`[data-testid="sentinel-row-${A}-findings"]`)).not.toBeNull()
    expect(voidWord()!.textContent).toBe('not checked')
    expect(voidWord()!.getAttribute('data-state')).toBe('void')
    // The time is that of the last check that ran: it is not shown while the last one could not run.
    expect(head().querySelector('.sen-at')).toBeNull()
    // Warnings alone: the same.
    await show(snapOf({ harnesses: { [A]: rec({ failed: 'limit' }) }, findings: [finding('w1', 'warn'), finding('w2', 'warn')] }), [A])
    expect(stateOf(A).textContent).toBe('2 warnings')
  })

  it('nothing counted: the pill says not checked, and so does the head', async () => {
    await show(snapOf({ harnesses: { [A]: rec({ failed: 'unreachable' }) }, findings: [finding('w1', 'warn', { status: 'muted' })] }), [A])
    expect(stateOf(A).textContent).toBe('not checked')
    expect(stateOf(A).getAttribute('data-tone')).toBe('void')
    press(toggle(A))
    expect(voidWord()!.textContent).toBe('not checked')
  })

  it('a check that ran shows its time and never the not checked word', async () => {
    await show(snapOf(), [A])
    press(toggle(A))
    expect(voidWord()).toBeNull()
    expect(head().querySelector('.sen-at')!.textContent).toBe('14:02')
  })

  it('the head\'s not checked is drawn as the pill\'s ring, muted', () => {
    expect(SENTINEL_CSS).toMatch(/\.sen-check-s\[data-state="void"\] \{ --tone: var\(--text-muted\)/)
    expect(SENTINEL_CSS).toMatch(/\.sen-check-s\[data-state="void"\] \.svc-dot \{ background-color: transparent; box-shadow: inset 0 0 0 1\.5px var\(--tone\)/)
  })

  it('a Re-run main could not start because it could not read whether the assistant is on: its row says why in three words, with no offer', async () => {
    await show(snapOf({ harnesses: { [A]: rec({ failed: 'unreadable' }) } }), [A])
    expect(stateOf(A).textContent).toBe('not checked')
    press(toggle(A))
    expect(q(`[data-testid="sentinel-row-${A}-why"] [data-reason]`)!.textContent).toBe('Setting unread')
    expect(q(`[data-testid="sentinel-row-${A}-use"]`)).toBeNull()
  })
})

describe('Use <account>: only for an account reason, on a set account, with another to use', () => {
  const failedOn = (failed: SentinelHarnessRecord['failed'], account: SentinelHarnessRecord['account']) =>
    snapOf({ harnesses: { [A]: rec({ failed, account, checkedAt: null }) } })
  const set = (id: string | null) => useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, [SENTINEL_ACCOUNT_SETTING[A]]: id } })
  const offer = () => q(`[data-testid="sentinel-row-${A}-use"]`)
  beforeEach(() => {
    accts.rows = { [A]: [row('acc-1', 'Home', { used: 100, usable: false }), row('acc-2', 'Work', { used: 40, order: 1, usedTitle: 'Weekly 40% used' }), row('acc-3', 'Spare', { used: 10, order: 2, usedTitle: 'Weekly 10% used', hours: 12 })] }
  })

  it('a limit on the set account offers the best other (least weekly used), with its tip', async () => {
    set('acc-1')
    await show(failedOn('limit', { id: 'acc-1', auto: false }), [A])
    press(toggle(A))
    expect(q(`[data-testid="sentinel-row-${A}-why"] [data-reason]`)!.textContent).toBe('Limit reached')
    expect(offer()!.textContent).toBe('UseSpare')
    expect(offer()!.getAttribute('aria-label')).toBe('Use Spare')
    expect(offer()!.getAttribute('title')).toBe('Use Spare · weekly 10% used · 12 h to reset')
  })

  it('signed out and inactive offer too; an unreachable service, unread notes and a failed check do not', async () => {
    set('acc-1')
    for (const code of ['signed-out', 'inactive'] as const) {
      await show(failedOn(code, { id: 'acc-1', auto: false }), [A])
      expect(offer(), code).not.toBeNull()
    }
    for (const code of ['unreachable', 'notes', 'failed'] as const) {
      await show(failedOn(code, { id: 'acc-1', auto: false }), [A])
      expect(q(`[data-testid="sentinel-row-${A}-why"]`), code).not.toBeNull()
      expect(offer(), code).toBeNull()
    }
  })

  it('Auto (nothing set) never offers: Auto moves by itself', async () => {
    set(null)
    await show(failedOn('limit', { id: 'acc-1', auto: true }), [A])
    expect(q(`[data-testid="sentinel-row-${A}-why"]`)).not.toBeNull()
    expect(offer()).toBeNull()
  })

  it('nothing set now (Auto), though the check ran on an account set before: no offer', async () => {
    set(null)
    await show(failedOn('limit', { id: 'acc-1', auto: false }), [A])
    expect(q(`[data-testid="sentinel-row-${A}-why"]`)).not.toBeNull()
    expect(offer()).toBeNull()
    // A set account no longer listed reads as Auto too.
    set('gone')
    await show(failedOn('limit', { id: 'acc-1', auto: false }), [A])
    expect(offer()).toBeNull()
  })

  it('a check Auto ran never offers, even with an account set since', async () => {
    set('acc-1')
    await show(failedOn('limit', { id: 'acc-2', auto: true }), [A])
    expect(q(`[data-testid="sentinel-row-${A}-why"]`)).not.toBeNull()
    expect(offer()).toBeNull()
  })

  it('no other usable account: no offer', async () => {
    accts.rows = { [A]: [row('acc-1', 'Home', { usable: false }), row('acc-2', 'Work', { usable: false, order: 1 })] }
    set('acc-1')
    await show(failedOn('limit', { id: 'acc-1', auto: false }), [A])
    expect(offer()).toBeNull()
  })

  it('a press saves the setting first, then checks that assistant again; focus moves to Re-run', async () => {
    set('acc-1')
    await show(failedOn('limit', { id: 'acc-1', auto: false }), [A])
    press(toggle(A))
    offer()!.focus()
    await act(async () => { offer()!.click() })
    await tick()
    expect(calls.filter((c) => c[0] === 'save' || c[0] === 'rerun')).toEqual([['save', { [SENTINEL_ACCOUNT_SETTING[A]]: 'acc-3' }], ['rerun', A]])
    expect(document.activeElement).toBe(q('[data-testid="sentinel-rerun"]'))
  })
})

describe('the head', () => {
  it('Re-run checks every assistant in use, says so while it runs, and says Checked once the check has ended', async () => {
    await show(snapOf())
    let finish: () => void = () => {}
    ;(window.electronAPI.sentinel.rerun as ReturnType<typeof vi.fn>).mockImplementationOnce((h?: SentinelProvider) => { calls.push(['rerun', h]); return new Promise<void>((r) => { finish = r }) })
    await act(async () => { q('[data-testid="sentinel-rerun"]')!.click() })
    expect(q('[data-testid="sentinel-rerun"]')!.getAttribute('aria-busy')).toBe('true')
    expect(q('[data-testid="sentinel-panel"]')!.hasAttribute('data-running')).toBe(true)
    // Main answers at once; the check runs on, pushed as it goes.
    await act(async () => { finish() })
    act(() => useSentinelStore.setState({ snap: snapOf({ harnesses: { [A]: rec({ running: true }), [B]: rec({ running: true }) } }) }))
    await tick()
    expect(calls.filter((c) => c[0] === 'rerun')).toEqual([['rerun', undefined]])
    expect(q('[data-testid="sentinel-rerun"]')!.getAttribute('aria-busy')).toBe('true')
    expect(q('[data-testid="sentinel-note"]')!.textContent).toBe('')
    act(() => useSentinelStore.setState({ snap: snapOf() }))
    await tick()
    expect(q('[data-testid="sentinel-rerun"]')!.hasAttribute('aria-busy')).toBe(false)
    expect(q('[data-testid="sentinel-note"]')!.textContent).toBe('Checked')
  })

  it('a Re-run that leaves an assistant not checked says nothing (its row says why); one main refuses says Not checked', async () => {
    await show(snapOf())
    await act(async () => { q('[data-testid="sentinel-rerun"]')!.click() })
    act(() => useSentinelStore.setState({ snap: snapOf({ harnesses: { [A]: rec({ running: true }), [B]: rec() } }) }))
    await tick()
    act(() => useSentinelStore.setState({ snap: snapOf({ harnesses: { [A]: rec({ failed: 'unreachable' }), [B]: rec() } }) }))
    await tick()
    expect(q('[data-testid="sentinel-note"]')!.textContent).toBe('')
    ;(window.electronAPI.sentinel.rerun as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'))
    await act(async () => { q('[data-testid="sentinel-rerun"]')!.click() })
    await tick()
    expect(q('[data-testid="sentinel-note"]')!.textContent).toBe('Not checked')
  })

  it('Copy report puts the open row first; Open logs opens the folder', async () => {
    const snap = snapOf({ findings: [finding('h1', 'high'), finding('b1', 'warn', { provider: B })] })
    await show(snap)
    press(toggle(B))
    press(q('[data-testid="sentinel-panel-menu"]'))
    // Its menu has an id of its own: the Services panel's is services-menu.
    expect(document.querySelectorAll('[data-testid="sentinel-menu"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-testid="services-menu"]')).toHaveLength(0)
    const item = (label: string) => [...document.querySelectorAll('[data-item-menu] [role="menuitem"]')].find((e) => e.textContent === label) as HTMLElement
    expect([...document.querySelectorAll('[data-item-menu] [role="menuitem"]')].map((e) => e.textContent)).toEqual(['Copy report', 'Open logs'])
    await act(async () => { item('Copy report').click() })
    await tick()
    const text = writeText.mock.calls[0][0] as string
    expect(text).toBe(formatSentinelReportText(snap, [A, B], { first: B }))
    expect(text.indexOf(SENTINEL_HARNESS_NAME[B])).toBeLessThan(text.indexOf(SENTINEL_HARNESS_NAME[A]))
    press(q('[data-testid="sentinel-panel-menu"]'))
    await act(async () => { item('Open logs').click() })
    await tick()
    expect(calls.some((c) => c[0] === 'openFolder')).toBe(true)
  })
})

// 2.1.3-beta.42 (#845): the details of an info finding show its note (a mild finding's: what the release notes
// call it), which before stood in the copied report alone. A warning's details are as they were.
describe('a mild finding shows its note in its details (#845)', () => {
  const NOTE = 'The release notes call this a deprecation that still works. An update of the app moves off it once there is another way.'
  const texts = (id: string) => [...q(`[data-find="${id}"] .svc-fold`)!.querySelectorAll('.sen-ev-t')].map((e) => e.textContent)

  it('an info finding shows its note above the evidence; a warning shows its evidence alone; no note, no line', async () => {
    await show(snapOf({ findings: [finding('i1', 'info', { badgeText: NOTE }), finding('w1', 'warn', { badgeText: 'Sessions will not start.' }), finding('i2', 'info')] }))
    press(toggle(A))
    expect(texts('i1')).toEqual([NOTE, finding('i1', 'info').evidence])
    expect(texts('w1')).toEqual([finding('w1', 'warn').evidence])
    expect(texts('i2')).toEqual([finding('i2', 'info').evidence])
    expect(q('[data-find="w1"]')!.textContent).not.toContain('Sessions will not start.')
    // Copy stays with the evidence.
    expect(q('[data-find="i1"] [data-testid="sentinel-finding-evidence"] .sen-ev-t')!.textContent).toBe(finding('i1', 'info').evidence)
  })
})

describe('states, not sentences', () => {
  it('no text in the overlay runs past 3 words, evidence, a mild finding\'s note and finding names aside', async () => {
    accts.rows = { [A]: [row('acc-1', 'Home'), row('acc-2', 'Work', { order: 1 })] }
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, [SENTINEL_ACCOUNT_SETTING[A]]: 'acc-1' } })
    await show(snapOf({
      harnesses: { [A]: rec({ failed: 'signed-out', account: { id: 'acc-1', auto: false } }), [B]: rec({ installed: '0.131.0', versionState: 'untested', modelsFound: 5, modelsKnown: 4 }) },
      findings: [finding('h1', 'high'), finding('w1', 'warn', { status: 'muted' }), finding('b1', 'info', { provider: B, badgeText: 'The release notes call this a deprecation that still works.' })],
    }))
    for (const h of [A, B]) {
      press(toggle(h))
      const walk = document.createTreeWalker(q('[data-testid="sentinel-panel"]')!, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement!
        if (el.closest('.sen-ev, .sen-find-n')) continue
        const t = (n.textContent ?? '').trim()
        if (!t) continue
        expect(t.split(/\s+/).length, `"${t}"`).toBeLessThanOrEqual(3)
      }
    }
  })
})
