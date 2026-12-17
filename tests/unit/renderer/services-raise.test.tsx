// @vitest-environment jsdom
// 2.1.3-beta.40 (FRZ40 PR 4): a cause that keeps coming back reaches the title
// bar. The Services part says Slow in amber when the snapshot carries a raised
// cause it has not shown (a freeze cause seen 3 times or 60 s in the week, or a
// background process over 5 % of a core for six hours), and a press opens
// Services in Advanced at This week. It says it once per cause until Services
// is opened; a cause new after that says it again. It is never a toast. A worse
// state of its own (Degraded, Down) decides the part as it did.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type ServiceState } from '../../../src/shared/service-health'
import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { requestWeekFocus, takeWeekFocus, unseenRaise } from '../../../src/renderer/lib/week-raise'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: ConductorHealthPill } = await import('../../../src/renderer/components/ConductorHealthPill')
const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

const WEEK = [
  { cause: 'readFileSync of settings.json from tick', times: 13, ms: 178_000 },
  { cause: 'Not tracked', times: 4, ms: 19_000 },
]
function snap(over: Partial<DiagnosticsSnapshot> = {}, state: ServiceState = 'listening'): DiagnosticsSnapshot {
  return { capturedAt: 1, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state }], log: [], ...over }
}

let pushed: Array<(s: DiagnosticsSnapshot) => void> = []
let root: Root | null = null
let container: HTMLElement | null = null
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
function mockApi(first: DiagnosticsSnapshot): void {
  pushed = []
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(first),
      restart: vi.fn(),
      onUpdate: vi.fn().mockImplementation((cb: (s: DiagnosticsSnapshot) => void) => { pushed.push(cb); return () => {} }),
    },
    config: { save: vi.fn().mockResolvedValue(true) },
  }
}
async function mountPill(first: DiagnosticsSnapshot, onOpen: () => void = () => {}, open = false) {
  mockApi(first)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const show = async (o: boolean) => { await act(async () => { root!.render(React.createElement(ConductorHealthPill, { open: o, onOpen })) }); await settle() }
  await show(open)
  const btn = () => container!.querySelector('[data-conductor-pill]') as HTMLButtonElement
  const push = async (s: DiagnosticsSnapshot) => { await act(async () => { for (const cb of pushed) cb(s) }); await settle() }
  return { btn, show, push }
}
/** The word the part says now (a shut word is kept in the DOM, hidden: not said). */
const said = (b: HTMLElement) => b.querySelector('.cap-word[data-on]')?.textContent ?? null

beforeEach(() => { takeWeekFocus() })
afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.restoreAllMocks()
})

describe('the Services part of the title bar', () => {
  it('a raised cause: amber, the word Slow, a hover in the same word', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(p.btn().getAttribute('data-tone')).toBe('warn')
    expect(said(p.btn())).toBe('Slow')
    expect(p.btn().title).toBe('Services: slow')
    expect(p.btn().querySelector('.cap-dot')!.className).toContain('bg-yellow')
  })

  it('nothing raised: as it was (green, no word)', async () => {
    const p = await mountPill(snap({ week: WEEK }))
    expect(p.btn().getAttribute('data-tone')).toBeNull()
    expect(said(p.btn())).toBeNull()
    expect(p.btn().title).toBe('Services: all running')
  })

  it('opening Services clears it, and it stays clear after it closes', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(said(p.btn())).toBe('Slow')
    await p.show(true)
    expect(said(p.btn())).toBeNull()
    expect(p.btn().getAttribute('data-tone')).toBeNull()
    await p.show(false)
    expect(said(p.btn())).toBeNull()
    // The same cause on a later snapshot is not said again.
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(said(p.btn())).toBeNull()
  })

  it('a cause that is new after it was seen says it again; the old one does not', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    await p.show(true)
    await p.show(false)
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause] }))
    expect(said(p.btn())).toBe('Slow')
    await p.show(true)
    await p.show(false)
    expect(said(p.btn())).toBeNull()
  })

  it('a snapshot that arrives while Services is open is seen as it comes', async () => {
    const p = await mountPill(snap(), () => {}, true)
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(said(p.btn())).toBeNull()
    await p.show(false)
    expect(said(p.btn())).toBeNull()
  })

  it('a worse state of its own decides it: Degraded and Down are not hidden by Slow', async () => {
    const degraded = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }, 'degraded'))
    expect(said(degraded.btn())).toBe('Degraded')
    act(() => root!.unmount())
    container!.remove()
    const down = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }, 'crashed'))
    expect(said(down.btn())).toBe('Down')
    expect(down.btn().getAttribute('data-tone')).toBe('down')
  })

  it('never a toast: nothing is said in a tab', async () => {
    const notify = vi.spyOn(usePasteHintStore.getState(), 'notify')
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause] }))
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause] }))
    expect(notify).not.toHaveBeenCalled()
  })

  it('a press with a cause unseen asks Services to open at This week; with none, it asks nothing', async () => {
    const onOpen = vi.fn()
    const raised = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }), onOpen)
    await act(async () => { raised.btn().click() })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(takeWeekFocus()).toBe(true)
    expect(takeWeekFocus()).toBe(false)
    act(() => root!.unmount())
    container!.remove()
    const quiet = await mountPill(snap({ week: WEEK }), onOpen)
    await act(async () => { quiet.btn().click() })
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press that closes Services asks nothing', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }), () => {}, true)
    await act(async () => { p.btn().click() })
    expect(takeWeekFocus()).toBe(false)
  })
})

describe('what is unseen', () => {
  it('the raised causes not in the seen set, in the order sent', () => {
    expect(unseenRaise(snap({ raise: ['a', 'b', 'c'] }), new Set(['b']))).toEqual(['a', 'c'])
    expect(unseenRaise(snap(), new Set())).toEqual([])
    expect(unseenRaise(null, new Set())).toEqual([])
    expect(unseenRaise(snap({ raise: ['a'] }), new Set(['a']))).toEqual([])
  })
})

describe('Services opened from a raise', () => {
  const stored = (extra: Record<string, unknown> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, ...extra }) as AppSettings
  const viewOf = (c: HTMLElement) => c.querySelector('[role="dialog"]')?.getAttribute('data-view')
  async function mountPanel(first: DiagnosticsSnapshot): Promise<HTMLElement> {
    mockApi(first)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} })) })
    await settle()
    return container
  }

  it('opens Advanced at This week, without changing the view the user chose', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    requestWeekFocus()
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(viewOf(c)).toBe('advanced')
    expect(c.querySelector('[data-testid="services-week"]')).not.toBeNull()
    expect(scroll).toHaveBeenCalled()
    expect((scroll.mock.contexts[0] as Element).getAttribute('data-testid')).toBe('services-week')
    expect((window as any).electronAPI.config.save).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.servicesView).toBe('simple')
  })

  it('without the ask it opens as it always did, and the ask is used once', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(viewOf(c)).toBe('simple')
    expect(takeWeekFocus()).toBe(false)
  })

  it('Copy in the panel puts the rows on the clipboard and says Copied', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const c = await mountPanel(snap({ week: WEEK }))
    const btn = c.querySelector('[data-testid="services-week"] button') as HTMLButtonElement
    await act(async () => { btn.click() })
    await settle()
    expect(write).toHaveBeenCalledWith('readFileSync of settings.json from tick\t13\t2m 58s\nNot tracked\t4\t19s')
    expect(c.textContent).toContain('Copied')
  })
})
