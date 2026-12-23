// @vitest-environment jsdom
// 2.1.3-beta.40 (FRZ40 PR 4): a cause that keeps coming back reaches the title
// bar. The Services part says Slow in amber when the snapshot carries a raised
// cause it has not shown (a freeze cause seen 3 times or 60 s in the week, or a
// background process over 5 % of a core for six hours), and a press opens
// Services in Advanced at This week. It says it for a cause until its row of
// This week has been drawn (#827, below); a cause new after that says it again.
// It is never a toast. A worse state of its own (Degraded, Down) decides the
// part as it did.
//
// 2.1.3-beta.40 (STAT40): the same word says a freeze that is slow NOW, on every
// build, in place of the beta "Froze N s" toast (tests/unit/renderer/services-slow.test.ts
// holds the rule; the cases at the end of "the Services part" hold what the part and the
// overlay do with it).
//
// #827 (2.1.3-beta.42): a cause is SEEN when its row of This week was drawn while Services was open, in Advanced; not when
// Services opens in Simple, where This week is not drawn. The tests that open Services in Advanced mount the real panel beside
// the part (its feed reads what the panel tells the title bar's store); the cases for Simple, for a row that is not drawn, and for
// the heal after an update are at the end of "the Services part of the title bar".
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot, type ServiceState } from '../../../src/shared/service-health'
import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { nextSeen, requestFreezesFocus, requestWeekFocus, seenOf, takeFreezesFocus, takeWeekFocus, unseenRaise } from '../../../src/renderer/lib/week-raise'
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'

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
/** The pill mounted with the settings loaded (`seen`: the causes the saved settings hold as seen; `loaded` false: not loaded yet).
 *  `view` mounts the real panel beside the part while it is open, in the view the saved settings name: what the panel draws is
 *  what the part's feed reads as seen (#827); without it only the part and its feed are mounted. */
async function mountPill(first: DiagnosticsSnapshot, onOpen: () => void = () => {}, open = false, seen?: string[], loaded = true, view?: 'simple' | 'advanced') {
  mockApi(first)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
  if (loaded) useSettingsStore.getState().hydrate(stored({ ...(seen ? { servicesWeekSeen: seen } : {}), ...(view ? { servicesView: view } : {}) }))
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

beforeEach(() => { takeWeekFocus(); useTitleStatusStore.setState({ weekDrawn: [] }); useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false }) })
afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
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

  it('opening Services in Advanced, where This week is drawn, clears it, and it stays clear after it closes', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }), () => {}, false, undefined, true, 'advanced')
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
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }), () => {}, false, undefined, true, 'advanced')
    await p.show(true)
    await p.show(false)
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause] }))
    expect(said(p.btn())).toBe('Slow')
    await p.show(true)
    await p.show(false)
    expect(said(p.btn())).toBeNull()
  })

  it('a snapshot that arrives while Services is open in Advanced is seen as it comes', async () => {
    const p = await mountPill(snap(), () => {}, true, undefined, true, 'advanced')
    await p.push(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(said(p.btn())).toBeNull()
    await p.show(false)
    expect(said(p.btn())).toBeNull()
  })

  it('a cause seen before a restart is not said again; one that left the raise and came back is', async () => {
    const first = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true }), () => {}, false, undefined, true, 'advanced')
    expect(said(first.btn())).toBe('Slow')
    const saves = () => (window as any).electronAPI.config.save.mock.calls.length as number
    const before = saves()
    await first.show(true)
    // Kept in the settings, through the same save the view switch uses.
    expect(useSettingsStore.getState().settings.servicesWeekSeen).toEqual([WEEK[0].cause])
    expect(saves()).toBe(before + 1)
    const saved = useSettingsStore.getState().settings.servicesWeekSeen
    act(() => root!.unmount())
    container!.remove()
    // The app starts again: the settings are what was saved, the week is read again, the same cause is raised.
    const again = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true }), () => {}, false, saved)
    expect(said(again.btn())).toBeNull()
    expect(again.btn().getAttribute('data-tone')).toBeNull()
    // It leaves the raise (the week was read whole): dropped from the list. Back again: said again.
    await again.push(snap({ week: [WEEK[1]], raise: [], weekRead: true }))
    expect(useSettingsStore.getState().settings.servicesWeekSeen).toEqual([])
    await again.push(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true }))
    expect(said(again.btn())).toBe('Slow')
  })

  it('a snapshot from before the week was read whole drops nothing from the list', async () => {
    const p = await mountPill(snap(), () => {}, false, [WEEK[0].cause])
    const saves = () => (window as any).electronAPI.config.save.mock.calls.length as number
    const before = saves()
    await p.push(snap({ raise: [WEEK[1].cause] }))
    await p.push(snap())
    expect(useSettingsStore.getState().settings.servicesWeekSeen).toEqual([WEEK[0].cause])
    expect(saves()).toBe(before)
  })

  it('nothing is said before the settings are loaded (the list of what was seen is not known yet)', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true }), () => {}, false, undefined, false)
    expect(said(p.btn())).toBeNull()
    await act(async () => { useSettingsStore.getState().hydrate(stored({ servicesWeekSeen: [WEEK[0].cause] })) })
    await settle()
    expect(said(p.btn())).toBeNull()
  })

  // #827: a cause is seen when its row of This week was drawn while Services was open, not when Services opens in a view that
  // does not draw it.
  describe('seen means its row of This week was drawn', () => {
    const CAUSE = WEEK[0].cause
    const raised = (over: Partial<DiagnosticsSnapshot> = {}) => snap({ week: WEEK, raise: [CAUSE], weekRead: true, ...over })
    /** How many times the saved list of seen causes was replaced from here on. */
    const watchSeen = () => {
      let n = 0
      const stop = useSettingsStore.subscribe((s, p) => { if (s.settings.servicesWeekSeen !== p.settings.servicesWeekSeen) n++ })
      return { count: () => n, stop }
    }
    const drawn = () => useTitleStatusStore.getState().weekDrawn
    const seenList = () => useSettingsStore.getState().settings.servicesWeekSeen ?? []

    it('Services opened in Simple: the cause is still unseen, the part still says Slow, and nothing is saved', async () => {
      const p = await mountPill(raised(), () => {}, false, undefined, true, 'simple')
      expect(said(p.btn())).toBe('Slow')
      const w = watchSeen()
      await p.show(true)
      expect(drawn()).toEqual([])
      expect(said(p.btn())).toBe('Slow')
      expect(p.btn().getAttribute('data-tone')).toBe('warn')
      expect(seenList()).toEqual([])
      expect(w.count()).toBe(0)
      // Shut again, it is still said: nothing was shown.
      await p.show(false)
      expect(said(p.btn())).toBe('Slow')
      w.stop()
    })

    it('then Advanced, with the week drawn: seen, saved once, the part quiet; shut and opened again it stays quiet', async () => {
      const p = await mountPill(raised(), () => {}, true, undefined, true, 'simple')
      expect(said(p.btn())).toBe('Slow')
      const w = watchSeen()
      await act(async () => { (container!.querySelector('[data-testid="services-view-advanced"]') as HTMLButtonElement).click() })
      await settle()
      expect(drawn()).toEqual(WEEK.map((w) => w.cause))
      expect(seenList()).toEqual([CAUSE])
      expect(w.count()).toBe(1)
      expect(said(p.btn())).toBeNull()
      await p.show(false)
      expect(drawn()).toEqual([])
      expect(said(p.btn())).toBeNull()
      await p.show(true)
      expect(said(p.btn())).toBeNull()
      expect(w.count()).toBe(1)
      w.stop()
    })

    it('opened straight in Advanced (the view the user chose last) it is seen as it is drawn, and a switch back to Simple takes the drawing away', async () => {
      const p = await mountPill(raised(), () => {}, false, undefined, true, 'advanced')
      expect(said(p.btn())).toBe('Slow')
      await p.show(true)
      expect(drawn()).toEqual(WEEK.map((w) => w.cause))
      expect(seenList()).toEqual([CAUSE])
      expect(said(p.btn())).toBeNull()
      await act(async () => { (container!.querySelector('[data-testid="services-view-simple"]') as HTMLButtonElement).click() })
      await settle()
      expect(drawn()).toEqual([])
    })

    it('the line marks them, with no row drawn: the line is all of This week the page has', async () => {
      const p = await mountPill(raised(), () => {}, true, undefined, true, 'advanced')
      const line = container!.querySelector('[data-testid="services-week"]')!
      expect(line.querySelectorAll('.svc-kv-i')).toHaveLength(2)
      expect(container!.querySelector('.svc-tbl, [data-raised], [data-raised-mark]')).toBeNull()
      expect(seenList()).toEqual([CAUSE])
      expect(said(p.btn())).toBeNull()
    })

    it('a cause raised while the page is open in Simple is not marked', async () => {
      const p = await mountPill(snap(), () => {}, true, undefined, true, 'simple')
      await p.push(raised())
      expect(drawn()).toEqual([])
      expect(seenList()).toEqual([])
      expect(said(p.btn())).toBe('Slow')
    })

    it('a raised cause whose row This week does not draw is not seen, however open Services is', async () => {
      // Never sent by main (it keeps the raised rows first); the rule is that it takes the row to be drawn.
      const p = await mountPill(raised({ week: [WEEK[1]] }), () => {}, true, undefined, true, 'advanced')
      expect(drawn()).toEqual([WEEK[1].cause])
      expect(seenList()).toEqual([])
      expect(said(p.btn())).toBe('Slow')
    })

    it('the cause leaves the raise and returns: said again', async () => {
      const p = await mountPill(raised(), () => {}, true, undefined, true, 'advanced')
      expect(said(p.btn())).toBeNull()
      await p.show(false)
      await p.push(raised({ week: [WEEK[1]], raise: [] }))
      expect(seenList()).toEqual([])
      await p.push(raised())
      expect(said(p.btn())).toBe('Slow')
    })

    it('opened from the mark with an older seen cause and a new one: the line is scrolled to, and both are seen as it is shown', async () => {
      const scroll = vi.fn()
      ;(Element.prototype as any).scrollIntoView = scroll
      const both = raised({ raise: [WEEK[0].cause, WEEK[1].cause] })
      const p = await mountPill(both, () => {}, false, [WEEK[0].cause], true, 'simple')
      // The part says Slow for the new cause only; the older one was seen.
      expect(said(p.btn())).toBe('Slow')
      expect(seenList()).toEqual([WEEK[0].cause])
      requestWeekFocus()
      await p.show(true)
      expect(scroll.mock.contexts).toEqual([container!.querySelector('[data-testid="services-week"]')])
      expect(seenList()).toEqual([WEEK[0].cause, WEEK[1].cause])
      expect(said(p.btn())).toBeNull()
    })

    it('after an update the saved list heals by itself: a cause no longer raised is dropped, one still raised stays, no migration', async () => {
      const gone = ['existsSync of settings.json from silenceWindowMs', 'openSync of rollout-#.jsonl from readNew']
      // The list beta.41 saved: three causes, two of them fixed since. Until the week is read whole nothing is dropped.
      const p = await mountPill(snap({ week: [WEEK[1]], raise: [WEEK[1].cause] }), () => {}, false, [...gone, WEEK[1].cause])
      expect(seenList()).toEqual([...gone, WEEK[1].cause])
      const saves = () => (window as any).electronAPI.config.save.mock.calls.length as number
      const before = saves()
      const w = watchSeen()
      // The week is read whole: the two that are no longer raised go, the one still raised stays, in one save, and nothing is said.
      await p.push(snap({ week: [WEEK[1]], raise: [WEEK[1].cause], weekRead: true }))
      expect(seenList()).toEqual([WEEK[1].cause])
      expect(w.count()).toBe(1)
      expect(saves()).toBe(before + 1)
      expect(said(p.btn())).toBeNull()
      // The same snapshot again changes nothing.
      await p.push(snap({ week: [WEEK[1]], raise: [WEEK[1].cause], weekRead: true }))
      expect(saves()).toBe(before + 1)
      w.stop()
      // And the rule itself: dropped only once the week was read whole, kept as it is otherwise.
      expect(nextSeen([...gone, 'Not tracked'], snap({ raise: ['Not tracked'], weekRead: true }), [])).toEqual(['Not tracked'])
      expect(nextSeen([...gone, 'Not tracked'], snap({ raise: [], weekRead: true }), [])).toEqual([])
      expect(nextSeen([...gone, 'Not tracked'], snap({ raise: ['Not tracked'] }), [])).toBeNull()
    })
  })

  it('what is kept as seen is bounded, text only, each once', () => {
    expect(seenOf(['a', 'a', 7, '', null, 'b'])).toEqual(['a', 'b'])
    expect(seenOf('x')).toEqual([])
    expect(seenOf(Array.from({ length: 60 }, (_, i) => `c${i}`))).toHaveLength(32)
    expect(seenOf(['x'.repeat(101)])).toEqual([])
    // The rows This week drew: every raised cause among them joins; none drawn: none does; the oldest go past the bound.
    expect(nextSeen([], snap({ raise: ['a', 'b'] }), ['a', 'b'])).toEqual(['a', 'b'])
    expect(nextSeen([], snap({ raise: ['a', 'b'] }), [])).toBeNull()
    expect(nextSeen(['a'], snap({ raise: ['a'] }), ['a'])).toBeNull()
    expect(nextSeen(['a', 'x'], snap({ raise: ['a'], weekRead: true }), [])).toEqual(['a'])
    expect(nextSeen(['a', 'x'], snap({ raise: ['a'] }), [])).toBeNull()
    // A raised cause whose row was not drawn is not seen; a drawn row that is not raised is not either.
    expect(nextSeen([], snap({ raise: ['a', 'b'] }), ['a'])).toEqual(['a'])
    expect(nextSeen([], snap({ raise: ['a'] }), ['z'])).toBeNull()
    const full = Array.from({ length: 32 }, (_, i) => `c${i}`)
    expect(nextSeen(full, snap({ raise: ['new'] }), ['new'])).toEqual([...full.slice(1), 'new'])
  })

  // A service that is down or degraded is said after 10 s of it (2.1.3-beta.40, the news rule): these wait for it.
  const WRONG_FOR = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(10_000) }) }

  it('a worse state of its own decides it: Degraded and Down are not hidden by Slow', async () => {
    vi.useFakeTimers()
    const degraded = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }, 'degraded'))
    await WRONG_FOR()
    expect(said(degraded.btn())).toBe('Degraded')
    act(() => root!.unmount())
    container!.remove()
    const down = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }, 'crashed'))
    await WRONG_FOR()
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

  it('a press while a worse state decides the part asks nothing of Services: it opens as it always did', async () => {
    vi.useFakeTimers()
    const onOpen = vi.fn()
    const down = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }, 'crashed'), onOpen)
    await WRONG_FOR()
    expect(said(down.btn())).toBe('Down')
    await act(async () => { down.btn().click() })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press that closes Services asks nothing', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }), () => {}, true)
    await act(async () => { p.btn().click() })
    expect(takeWeekFocus()).toBe(false)
  })
})

describe('Slow now, from today\'s freezes (STAT40)', () => {
  const NOW = Date.UTC(2026, 11, 17, 9, 30, 0)
  const MIN = 60_000
  const frz = (end: number, ms: number) => ({ at: end - ms, ms, kind: 'main' as const, what: 'readFileSync of state.json', short: 'readFileSync', report: 'report' })
  const slowSnap = (over: Partial<DiagnosticsSnapshot> = {}, state: ServiceState = 'listening') => snap({ capturedAt: NOW, freezes: [frz(NOW - 1_000, 20_000)], ...over }, state)
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
  afterEach(() => { vi.useRealTimers(); useSessionStore.setState({ activeSessionId: null }) })

  it('a freeze of 20 s with no week and no raise: amber, the word Slow, a hover in the same word', async () => {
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

  it('open, a slow freeze is still said: it is a state, not news that opening Services marks as seen', async () => {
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
    expect(takeFreezesFocus()).toBe(false)
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press asks Services to open at the week\'s line, for a slow freeze as for a raised cause, and asks it once', async () => {
    const onOpen = vi.fn()
    const p = await mountPill(slowSnap(), onOpen)
    await act(async () => { p.btn().click() })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(takeWeekFocus()).toBe(true)
    expect(takeWeekFocus()).toBe(false)
  })

  it('a press for a raised cause alone still asks for This week', async () => {
    const p = await mountPill(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    await act(async () => { p.btn().click() })
    expect(takeFreezesFocus()).toBe(false)
    expect(takeWeekFocus()).toBe(true)
  })

  it('a press while Degraded decides the part asks nothing of Services', async () => {
    const p = await mountPill(slowSnap({}, 'degraded'))
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(said(p.btn())).toBe('Degraded')
    await act(async () => { p.btn().click() })
    expect(takeFreezesFocus()).toBe(false)
    expect(takeWeekFocus()).toBe(false)
  })

  it('a raised cause shown once does not bring the word back after the freezes have gone quiet', async () => {
    const p = await mountPill(slowSnap({ week: WEEK, raise: [WEEK[0].cause] }), () => {}, false, [WEEK[0].cause])
    expect(said(p.btn())).toBe('Slow')
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * MIN) })
    expect(said(p.btn())).toBeNull()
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

    it('with a freeze slow now and a cause raised it goes to the one line', async () => {
      useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
      const scroll = vi.fn()
      ;(Element.prototype as any).scrollIntoView = scroll
      requestWeekFocus()
      const c = await mountPanel(slowSnap({ week: WEEK, raise: [WEEK[0].cause] }))
      expect(viewOf(c)).toBe('advanced')
      expect(scroll.mock.contexts).toEqual([c.querySelector('[data-testid="services-week"]')])
    })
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
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(viewOf(c)).toBe('advanced')
    const line = c.querySelector('[data-testid="services-week"]')!
    expect(scroll.mock.contexts).toEqual([line])
    expect(document.activeElement).toBe(line)
    expect((window as any).electronAPI.config.save).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.servicesView).toBe('simple')
  })

  it('opened from the mark, the raised row is the one scrolled to and it carries the mark; a row that is not raised does not', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    requestWeekFocus()
    // The raised cause is the second row: neither the section's head nor the first row is where it goes.
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[1].cause] }))
    expect(scroll).toHaveBeenCalledTimes(1)
    const target = scroll.mock.contexts[0] as Element
    expect(target.hasAttribute('data-raised')).toBe(true)
    expect(target.textContent).toContain(WEEK[1].cause)
    expect(target.querySelector('[data-raised-mark]')).not.toBeNull()
    const rows = [...c.querySelectorAll('[data-testid="services-week"] .svc-tr:not(.svc-th)')]
    expect(rows.map((r) => r.hasAttribute('data-raised'))).toEqual([false, true])
    expect(rows[0].querySelector('[data-raised-mark]')).toBeNull()
  })

  it('opened from the mark with no raised row in the week, it goes to the head of This week and nothing is marked', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    requestWeekFocus()
    const c = await mountPanel(snap({ week: WEEK, raise: [] }))
    expect((scroll.mock.contexts[0] as Element).getAttribute('data-testid')).toBe('services-week')
    expect(c.querySelector('[data-raised], [data-raised-mark]')).toBeNull()
  })

  it('with two raised causes and the first already seen, it is the row Slow was said for that is scrolled to, and both stay marked', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple', servicesWeekSeen: [WEEK[0].cause] }))
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    requestWeekFocus()
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause], weekRead: true }))
    expect(scroll).toHaveBeenCalledTimes(1)
    const target = scroll.mock.contexts[0] as Element
    expect(target.hasAttribute('data-raised')).toBe(true)
    expect(target.textContent).toContain(WEEK[1].cause)
    expect(target.textContent).not.toContain(WEEK[0].cause)
    const rows = [...c.querySelectorAll('[data-testid="services-week"] .svc-tr:not(.svc-th)')]
    expect(rows.map((r) => r.hasAttribute('data-raised'))).toEqual([true, true])
  })

  it('with every raised cause already seen it goes to the first raised row of the table, and with none seen it goes to the first of them too', async () => {
    const scroll = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scroll
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple', servicesWeekSeen: [WEEK[1].cause, WEEK[0].cause] }))
    requestWeekFocus()
    await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause, WEEK[1].cause], weekRead: true }))
    expect(scroll).toHaveBeenCalledTimes(1)
    // The row itself, not the section that holds it: the whole of This week contains the cause's text too.
    expect((scroll.mock.contexts[0] as Element).getAttribute('data-raised')).toBe(WEEK[0].cause)
    await act(async () => { root!.unmount() })
    root = null
    container!.remove()
    scroll.mockClear()
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    requestWeekFocus()
    await mountPanel(snap({ week: WEEK, raise: [WEEK[1].cause, WEEK[0].cause], weekRead: true }))
    expect(scroll).toHaveBeenCalledTimes(1)
    // The row itself, not the section that holds it: the whole of This week contains the cause's text too.
    expect((scroll.mock.contexts[0] as Element).getAttribute('data-raised')).toBe(WEEK[0].cause)
  })

  it('the row stays marked for as long as the cause is raised, seen or not, and the mark goes when the cause leaves the raise', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced', servicesWeekSeen: [WEEK[0].cause] }))
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true }))
    expect(c.querySelectorAll('[data-testid="services-week"] [data-raised]')).toHaveLength(1)
    await act(async () => { for (const cb of pushed) cb(snap({ week: WEEK, raise: [WEEK[0].cause], weekRead: true })) })
    await settle()
    expect(c.querySelectorAll('[data-testid="services-week"] [data-raised]')).toHaveLength(1)
    await act(async () => { for (const cb of pushed) cb(snap({ week: WEEK, raise: [], weekRead: true })) })
    await settle()
    expect(c.querySelector('[data-raised], [data-raised-mark]')).toBeNull()
  })

  it('tells the title bar the causes of the rows it draws: open and in Advanced only, none in Simple, none once it is shut or gone', async () => {
    const drawn = () => useTitleStatusStore.getState().weekDrawn
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
    const c = await mountPanel(snap({ week: WEEK, raise: [WEEK[0].cause] }))
    expect(drawn()).toEqual(WEEK.map((w) => w.cause))
    await act(async () => { (c.querySelector('[data-testid="services-view-simple"]') as HTMLButtonElement).click() })
    await settle()
    expect(drawn()).toEqual([])
    await act(async () => { (c.querySelector('[data-testid="services-view-advanced"]') as HTMLButtonElement).click() })
    await settle()
    expect(drawn()).toEqual(WEEK.map((w) => w.cause))
    // Shut but still mounted (it fades out): not on show.
    await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: false, onClose: () => {} })) })
    await settle()
    expect(drawn()).toEqual([])
    await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} })) })
    await settle()
    expect(drawn()).toEqual(WEEK.map((w) => w.cause))
    await act(async () => { root!.unmount() })
    root = null
    expect(drawn()).toEqual([])
  })

  it('a week with no rows (a stable build) is none drawn, in either view', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
    await mountPanel(snap())
    expect(useTitleStatusStore.getState().weekDrawn).toEqual([])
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
    expect(write).toHaveBeenCalledWith('existsSync of settings.json from silenceWindowMs\t13\t2m 58s\nNot tracked\t4\t19s')
    expect(c.textContent).toContain('Copied')
  })
})
