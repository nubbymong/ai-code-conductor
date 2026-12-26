// @vitest-environment jsdom
// The title bar says Slow only while the app is slow (2.1.3-beta.45). Slow is
// read from today's freezes (slowOf; tests/unit/renderer/services-slow.test.ts
// holds the rule): a freeze of 20 s, or three of 5 s within 10 minutes, held for
// 10 minutes after the last. A cause that keeps coming back over the week is
// listed in Services, in the week's line with its counts, and puts no word on
// the title bar. Until then (2.1.3-beta.40 to beta.44) it did, until that line
// had been on show; a settings file may still hold the list of what was shown
// (servicesWeekSeen), which is ignored.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type ServiceState } from '../../../src/shared/service-health'
import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { requestWeekFocus, takeWeekFocus } from '../../../src/renderer/lib/services-slow'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: ConductorHealthPill } = await import('./fixtures/pill-with-feed')
const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

const WEEK = [
  { cause: 'existsSync of settings.json from silenceWindowMs', times: 13, ms: 178_000 },
  { cause: 'Not tracked', times: 4, ms: 19_000 },
]
function snap(over: Partial<DiagnosticsSnapshot> = {}, state: ServiceState = 'listening'): DiagnosticsSnapshot {
  return { capturedAt: 1, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state }], log: [], ...over }
}

/** The settings as a file from this build holds them. */
const stored = (extra: Record<string, unknown> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, ...extra }) as AppSettings

let pushed: Array<(s: DiagnosticsSnapshot) => void> = []
let root: Root | null = null
let container: HTMLElement | null = null
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  // The overlay's frame shows itself one task later (and only then can it give focus).
  await act(async () => { await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise<void>((r) => setTimeout(r, 0))) })
  await act(async () => { await Promise.resolve() })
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
/** The pill mounted with the settings loaded (`extra`: fields the settings file also holds). `view` mounts the real panel
 *  beside the part while it is open, in that view. */
async function mountPill(first: DiagnosticsSnapshot, onOpen: () => void = () => {}, open = false, extra: Record<string, unknown> = {}, view?: 'simple' | 'advanced') {
  mockApi(first)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
  useSettingsStore.getState().hydrate(stored({ ...extra, ...(view ? { servicesView: view } : {}) }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const show = async (o: boolean) => {
    await act(async () => {
      root!.render(React.createElement(React.Fragment, null,
        React.createElement(ConductorHealthPill, { open: o, onOpen }),
        view && o ? React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} }) : null))
    })
    await settle()
  }
  await show(open)
  const btn = () => container!.querySelector('[data-conductor-pill]') as HTMLButtonElement
  const push = async (s: DiagnosticsSnapshot) => { await act(async () => { for (const cb of pushed) cb(s) }); await settle() }
  return { btn, show, push }
}
/** The word the part says now (a shut word is kept in the DOM, hidden: not said). */
const said = (b: HTMLElement) => b.querySelector('.cap-word[data-on]')?.textContent ?? null

beforeEach(() => { takeWeekFocus(); useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false }) })
afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a cause that keeps coming back over the week is not a word on the title bar', () => {
  const NOW = Date.UTC(2026, 11, 17, 9, 30, 0)
  const HOUR = 3_600_000
  const CAUSE = WEEK[0].cause
  const frz = (end: number, ms: number) => ({ at: end - ms, ms, kind: 'main' as const, report: 'report' })
  // Three freezes of one cause, the last of them hours ago; an older main also names the cause as repeating.
  const repeated = (): DiagnosticsSnapshot => ({
    ...snap({
      capturedAt: NOW,
      week: [{ cause: CAUSE, times: 3, ms: 90_000 }],
      weekTotal: { times: 3, ms: 90_000 },
      freezes: [frz(NOW - 5 * HOUR, 30_000), frz(NOW - 4 * HOUR, 30_000), frz(NOW - 3 * HOUR, 30_000)],
    }),
    ...({ raise: [CAUSE], weekRead: true } as object),
  })
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })

  it('the part says nothing, and Services still lists the cause with its counts', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const p = await mountPill(repeated(), () => {}, false, {}, 'advanced')
    expect(said(p.btn())).toBeNull()
    expect(p.btn().getAttribute('data-tone')).toBeNull()
    expect(p.btn().title).toBe('Services: all running')
    await p.show(true)
    const line = container!.querySelector('[data-testid="services-week"]')!
    expect(line.textContent).toContain('1m 30s')
    await act(async () => { (line.querySelector('button') as HTMLButtonElement).click() })
    await settle()
    expect(write.mock.calls[0][0]).toContain(`${CAUSE}\t3\t1m 30s`)
    expect(said(p.btn())).toBeNull()
  })

  it('a settings file that still holds what was shown does no harm, and nothing is written for it', async () => {
    const p = await mountPill(repeated(), () => {}, false, { servicesWeekSeen: [CAUSE] })
    expect(said(p.btn())).toBeNull()
    await p.push(snap({ capturedAt: NOW, freezes: [frz(NOW - 1_000, 20_000)] }))
    expect(said(p.btn())).toBe('Slow')
    expect((window as any).electronAPI.config.save).not.toHaveBeenCalled()
  })
})

describe('Slow now, from today\'s freezes (STAT40)', () => {
  const NOW = Date.UTC(2026, 11, 17, 9, 30, 0)
  const MIN = 60_000
  const frz = (end: number, ms: number) => ({ at: end - ms, ms, kind: 'main' as const, report: 'report' })
  const slowSnap = (over: Partial<DiagnosticsSnapshot> = {}, state: ServiceState = 'listening') => snap({ capturedAt: NOW, freezes: [frz(NOW - 1_000, 20_000)], ...over }, state)
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
  afterEach(() => { vi.useRealTimers(); useSessionStore.setState({ activeSessionId: null }) })

  it('a freeze of 20 s with no week: amber, the word Slow, a hover in the same word', async () => {
    const p = await mountPill(slowSnap())
    expect(p.btn().getAttribute('data-tone')).toBe('warn')
    expect(said(p.btn())).toBe('Slow')
    expect(p.btn().title).toBe('Services: slow')
  })

  it('a freeze of 19 s is not slow', async () => {
    const p = await mountPill(slowSnap({ freezes: [frz(NOW - 1_000, 19_999)] }))
    expect(said(p.btn())).toBeNull()
    expect(p.btn().title).toBe('Services: all running')
  })

  it('it says Slow above Starting, and Degraded above Slow', async () => {
    const starting = await mountPill(slowSnap({}, 'starting'))
    expect(said(starting.btn())).toBe('Slow')
    act(() => root!.unmount())
    container!.remove()
    const degraded = await mountPill(slowSnap({}, 'degraded'))
    expect(said(degraded.btn())).toBe('Slow')
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(said(degraded.btn())).toBe('Degraded')
  })

  it('never a toast: a freeze of 20 s says nothing in the open tab', async () => {
    const notify = vi.spyOn(usePasteHintStore.getState(), 'notify')
    useSessionStore.setState({ activeSessionId: 't1' })
    const p = await mountPill(slowSnap())
    await p.push(slowSnap({ freezes: [frz(NOW - 1_000, 20_000), frz(NOW - 500, 30_000)] }))
    expect(notify).not.toHaveBeenCalled()
  })

  it('one timeout, at until, only while it is slow: the word goes at until and nothing is left armed', async () => {
    const p = await mountPill(snap({ capturedAt: NOW }))
    const base = vi.getTimerCount()
    await p.push(slowSnap())
    expect(said(p.btn())).toBe('Slow')
    expect(vi.getTimerCount()).toBe(base + 1)
    // until = the freeze's end (NOW - 1 s) + 10 min.
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * MIN - 1_000 - 1) })
    expect(said(p.btn())).toBe('Slow')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(said(p.btn())).toBeNull()
    expect(p.btn().title).toBe('Services: all running')
    expect(vi.getTimerCount()).toBe(base)
  })

  it('a later slow freeze moves the one timeout on, it does not add one', async () => {
    const p = await mountPill(snap({ capturedAt: NOW }))
    const base = vi.getTimerCount()
    await p.push(slowSnap())
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * MIN) })
    await p.push(slowSnap({ capturedAt: NOW + 5 * MIN, freezes: [frz(NOW - 1_000, 20_000), frz(NOW + 5 * MIN - 1_000, 25_000)] }))
    expect(vi.getTimerCount()).toBe(base + 1)
    await act(async () => { await vi.advanceTimersByTimeAsync(9 * MIN) })
    expect(said(p.btn())).toBe('Slow')
    await act(async () => { await vi.advanceTimersByTimeAsync(MIN) })
    expect(said(p.btn())).toBeNull()
    expect(vi.getTimerCount()).toBe(base)
  })

  it('no timeout is armed while nothing is slow', async () => {
    const p = await mountPill(snap({ capturedAt: NOW }))
    const base = vi.getTimerCount()
    await p.push(snap({ capturedAt: NOW, freezes: [frz(NOW - 1_000, 19_999)] }))
    expect(vi.getTimerCount()).toBe(base)
  })

  it('open, a slow freeze is still said', async () => {
    const p = await mountPill(slowSnap(), () => {}, true)
    expect(said(p.btn())).toBe('Slow')
    expect(p.btn().getAttribute('data-tone')).toBe('warn')
    // Shut and opened again, it does not come and go.
    await p.show(false)
    expect(said(p.btn())).toBe('Slow')
    await p.show(true)
    expect(said(p.btn())).toBe('Slow')
  })

  it('a press that closes Services, while a freeze is slow, asks it for nothing', async () => {
    const p = await mountPill(slowSnap(), () => {}, true)
    await act(async () => { p.btn().click() })
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press asks Services to open at the week\'s line, and asks it once', async () => {
    const onOpen = vi.fn()
    const p = await mountPill(slowSnap(), onOpen)
    await act(async () => { p.btn().click() })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(takeWeekFocus()).toBe(true)
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press while Degraded decides the part asks nothing of Services', async () => {
    const p = await mountPill(slowSnap({}, 'degraded'))
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(said(p.btn())).toBe('Degraded')
    await act(async () => { p.btn().click() })
    expect(takeWeekFocus()).toBe(false)
  })

  describe('the overlay', () => {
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

    it('opens Advanced with the week\'s line in view and focused, for a freeze that is slow now, without changing the view the user chose', async () => {
      useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
      const scroll = vi.fn()
      ;(Element.prototype as any).scrollIntoView = scroll
      requestWeekFocus()
      const c = await mountPanel(slowSnap())
      expect(viewOf(c)).toBe('advanced')
      const line = c.querySelector('[data-testid="services-week"]')!
      expect(scroll.mock.contexts).toEqual([line])
      expect(document.activeElement).toBe(line)
      expect((window as any).electronAPI.config.save).not.toHaveBeenCalled()
      expect(useSettingsStore.getState().settings.servicesView).toBe('simple')
      expect(takeWeekFocus()).toBe(false)
    })

    it('a stable build has the week\'s line in Advanced: it is on every build', async () => {
      useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
      const c = await mountPanel(slowSnap({ weekTotal: { times: 1, ms: 25_000 } }))
      expect(c.querySelector('[data-testid="services-week"]')!.textContent).toContain('25s')
    })

  })
})

describe('Services opened from Slow', () => {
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

  it('opens Advanced with the week\'s line in view and focused, without changing the view the user chose', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    requestWeekFocus()
    const c = await mountPanel(snap({ week: WEEK }))
    expect(viewOf(c)).toBe('advanced')
    const line = c.querySelector('[data-testid="services-week"]')!
    expect(scroll.mock.contexts).toEqual([line])
    expect(document.activeElement).toBe(line)
    expect((window as any).electronAPI.config.save).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.servicesView).toBe('simple')
  })

  it('without the ask it opens as it always did, and the ask is used once', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const c = await mountPanel(snap({ week: WEEK }))
    expect(viewOf(c)).toBe('simple')
    expect(takeWeekFocus()).toBe(false)
  })

  it('the line\'s Copy in the panel puts the rows on the clipboard and says Copied', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const c = await mountPanel(snap({ week: WEEK }))
    const btn = c.querySelector('[data-testid="services-week"] button') as HTMLButtonElement
    await act(async () => { btn.click() })
    await settle()
    expect(write).toHaveBeenCalledWith('existsSync of settings.json from silenceWindowMs\t13\t2m 58s\nNot tracked\t4\t19s')
    expect(c.textContent).toContain('Copied')
  })
})
