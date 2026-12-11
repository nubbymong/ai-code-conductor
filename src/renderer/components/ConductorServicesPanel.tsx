import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import { useSessionStore } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { HELPER_HEALTH_READ_EVERY_MS, SERVICE_ID } from '../../shared/service-health'
import type { DiagnosticsSnapshot, HelperHealthSnapshot } from '../../shared/service-health'
import type { MachineStatus } from '../../shared/machines'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { SERVICES_CSS } from './services/servicesCss'
import { HELPER_ACTION, SERVICES_MACHINES_EVERY_READS, endedTabsByMachine, helperCards, helperKey, logLines, restartOf, serviceKey, servicesViewOf, waitStarts, type HelperCardModel } from './services/servicesModel'
import { AdvancedColumn, DotsButton, HelperCard, ItemMenu, ServiceRow, type MenuItemSpec } from './services/ServicesParts'

// The Services overlay, under the title bar's Conductor pill.
//
// 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2, planning #552), rebuilt from
// the approved mockup Services v3 (canvas 3a630ec365a28249cda4d8c6, R3). The
// owner's direction: "the helpers should be reporting back their usage etc to
// the main app and that should be visible in the uplifted services overlay -
// the health of the helpers etc is key, we need to decide on a simple/advanced
// view for services popup, and helper integration there."
//  - Simple, the default: one line per service of the app, one card per
//    machine's session helper (This computer, then each added machine by its
//    own name), each a state word and at most one short action.
//  - Advanced: every item open (its counters, or its helper's half hour,
//    uptime, errors and report), and a second column with PTY integrity, the
//    Watchdog's list and the event log. The panel grows to the right.
//  - A click on an item opens it (its light on); in Advanced the log shows
//    that item's lines alone.
// The helpers' figures are what main read of their own reports
// (src/main/helper-health.ts): the figures held at once as it opens, then
// asked every 10 s while it is open. The states follow the live reads: This
// computer's the Session helper row main pushes, each machine's the reports'
// links and its record (status every read, the machines' list every third).

/** The width of each view (the mockup's --svc-w and --svc-wide). */
const SIMPLE_W = 380
const ADVANCED_W = 692

/** What a Restart says after the press, and what the MCP server's Relaunch says. */
const RESTART_SAY = { ok: 'Restarting', failed: 'Not restarted' } as const
const RELAUNCH_SAY = { ok: 'Relaunching', failed: 'Not relaunched' } as const

interface MenuState { key: string; label: string; items: MenuItemSpec[]; x: number; y: number; alignRight: boolean }

export default function ConductorServicesPanel({ open = true, onClose, onOpenMachine, returnFocusTo }: {
  open?: boolean
  onClose: () => void
  /** Shows a machine on the Machines page (its device id; null: This
   *  computer). Absent: no Open machine is drawn, never one that does nothing. */
  onOpenMachine?: (did: string | null) => void
  /** The control the overlay opened from (the title bar's Services part):
   *  Escape gives focus back to it. */
  returnFocusTo?: React.RefObject<HTMLElement | null>
}) {
  useMenuOccludesNativePanes(open)
  const [snap, setSnap] = useState<DiagnosticsSnapshot | null>(null)
  const [helpers, setHelpers] = useState<HelperHealthSnapshot | null>(null)
  const [status, setStatus] = useState<MachineStatus | null>(null)
  const [machines, setMachines] = useState<RemoteMachineView[]>([])
  // The view it opens in: what the user chose last, kept in the settings
  // (servicesView; absent or anything else reads Simple).
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const [view, setViewState] = useState<'simple' | 'advanced'>(() => servicesViewOf(useSettingsStore.getState().settings.servicesView))
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set())
  const [entered, setEntered] = useState(false)
  const [shift, setShift] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  const noteTimer = useRef<number | null>(null)
  const sessions = useSessionStore((s) => s.sessions)
  // When this panel first read each machine with tabs open and no link to its
  // helper (waitStarts): the wait for a first link counts from there.
  const waits = useRef<ReadonlyMap<string, number>>(new Map())

  useEffect(() => {
    alive.current = true
    const api = window.electronAPI
    api.serviceHealth.get().then((s) => { if (alive.current) setSnap(s) }).catch(() => { /* the snapshot stays as it was */ })
    const unsub = api.serviceHealth.onUpdate((s) => { if (alive.current) setSnap(s) })
    return () => {
      alive.current = false
      unsub()
      if (noteTimer.current != null) window.clearTimeout(noteTimer.current)
    }
  }, [])

  const readStatus = useCallback(() => {
    const api = window.electronAPI
    void Promise.resolve().then(() => api.machines?.status?.()).then((s) => { if (alive.current && s) setStatus(s) }).catch(() => { /* not read */ })
  }, [])
  const readMachines = useCallback(() => {
    const api = window.electronAPI
    readStatus()
    void Promise.resolve().then(() => api.machines?.remote?.state?.()).then((s) => { if (alive.current && s && Array.isArray(s.machines)) setMachines(s.machines) }).catch(() => { /* not read */ })
  }, [readStatus])

  // While open: the figures held at once, then the helpers' reports (and
  // This computer's status) every 10 s, and the machines' list every third.
  useEffect(() => {
    if (!open) return
    const api = window.electronAPI
    let reads = 0
    // A read answered after a later one is not drawn over it.
    let drawn = 0
    const ask = (wait: boolean) => {
      const n = ++reads
      void Promise.resolve().then(() => api.serviceHealth.helpers?.(true, wait)).then((h) => {
        if (!alive.current || !h || n < drawn) return
        drawn = n
        setHelpers(h)
      }).catch(() => { /* no report this time */ })
    }
    let ticks = 0
    ask(false)
    ask(true)
    readMachines()
    const t = window.setInterval(() => {
      ticks++
      ask(true)
      if (ticks % SERVICES_MACHINES_EVERY_READS === 0) readMachines()
      else readStatus()
    }, HELPER_HEALTH_READ_EVERY_MS)
    return () => window.clearInterval(t)
  }, [open, readMachines, readStatus])

  // TitleBar keeps the panel mounted a moment after `open` turns false, so it
  // fades out as it faded in.
  useEffect(() => {
    if (open) { const t = setTimeout(() => setEntered(true), 0); return () => clearTimeout(t) }
    setEntered(false)
    setMenu(null)
  }, [open])

  // 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 14): the
  // overlay is dismissed like a menu (the approved Services v3). Opened by
  // a click, focus moves into it, so Escape reaches it; Escape closes it and
  // gives focus back to the part it opened from. Escape pressed while focus
  // is still on the page itself, or on that part, closes it too.
  const escape = useCallback(() => {
    if (menu) { setMenu(null); return }
    onClose()
    returnFocusTo?.current?.focus({ preventScroll: true })
  }, [menu, onClose, returnFocusTo])
  // Once it is shown (a hidden panel cannot take focus), unless focus is
  // already inside it.
  useEffect(() => {
    if (!open || !entered) return
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: true })
  }, [open, entered])
  // The title bar draws it outside every tab, so it is always on screen; asked
  // all the same, as every key listener is (paneOcclusionStore).
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (!open || !onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // A key pressed inside the panel is its own handler's (onKeyDown below).
      if (ref.current?.contains(e.target as Node)) return
      const at = document.activeElement
      const here = !at || at === document.body || at === returnFocusTo?.current
      if (!here) return
      e.preventDefault()
      escape()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onScreen, escape, returnFocusTo])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      // The pill toggles the panel itself; a menu of the panel stands beside it.
      if (target.closest?.('[data-conductor-pill]') || target.closest?.('[data-services-menu]')) return
      if (ref.current && !ref.current.contains(target)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  // Advanced grows to the right; where the window ends first, the panel moves left by what it lacks.
  useLayoutEffect(() => {
    const host = (ref.current?.offsetParent as HTMLElement | null)?.getBoundingClientRect()
    if (!host) { setShift(0); return }
    const width = view === 'advanced' ? ADVANCED_W : SIMPLE_W
    const left = host.right - SIMPLE_W
    const over = left + width - (window.innerWidth - 8)
    setShift(Math.max(0, Math.min(over, left - 8)))
  }, [view, entered])

  const say = useCallback((text: string) => {
    setNote(text)
    if (noteTimer.current != null) window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNote(null), 2200)
  }, [])

  const copy = useCallback(async (value: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2))
      say('Copied')
    } catch (err) {
      console.error('[services] copy failed', err)
      say('Not copied')
    }
  }, [say])

  const setView = (v: 'simple' | 'advanced') => {
    if (v === view) return
    setViewState(v)
    // config-saver retries a failed write and records it itself; the switch holds either way.
    void updateSettings({ servicesView: v })
  }

  const services = useMemo(() => (snap?.services ?? []).filter((s) => s.id !== SERVICE_ID.helper), [snap])
  const cards = useMemo(() => {
    // The same reads give the same result (a read already noted keeps its time), so a second pass of this is harmless.
    waits.current = waitStarts(waits.current, helpers, machines)
    return helperCards({
      helpers,
      status,
      machines,
      helperRow: snap?.services.find((s) => s.id === SERVICE_ID.helper),
      platform: window.electronPlatform,
      waitingSince: waits.current,
      endedTabs: endedTabsByMachine(sessions, machines),
    })
  }, [helpers, status, machines, snap, sessions])
  const names = useMemo(() => new Map(cards.map((c) => [c.key, c.name] as const)), [cards])
  const lines = useMemo(() => logLines(snap?.log ?? [], helpers?.events ?? [], names), [snap, helpers, names])
  const sessionName = useCallback((id: string) => {
    const s = sessions.find((x) => x.id === id)
    const name = s ? (s.customName?.trim() || s.label) : ''
    return name || id.slice(0, 8)
  }, [sessions])

  const scope = useMemo(() => {
    if (!openKey) return null
    const svc = services.find((s) => serviceKey(s.id) === openKey)
    if (svc) return { key: openKey, name: svc.label }
    const card = cards.find((c) => helperKey(c.key) === openKey)
    return card ? { key: openKey, name: card.name } : null
  }, [openKey, services, cards])

  // A service's Restart, and the MCP server's Relaunch (2.1.3-beta.34): one
  // route in main (serviceHealth:restart; for the MCP server it starts that
  // server again while it is down, and a press while one runs starts nothing,
  // main answering busy). Only the words said after differ.
  const restart = (id: string, words: { ok: string; failed: string } = RESTART_SAY) => {
    void window.electronAPI.serviceHealth.restart(id).then((r) => say(r?.ok ? words.ok : words.failed)).catch(() => say(words.failed))
  }

  // Check now, Start and Reconnect: This computer's self-test (it brings a
  // failed helper back), a machine's Check (it reaches the machine again).
  const check = (c: HelperCardModel, asAction: boolean) => {
    const key = c.key
    setChecking((s) => new Set(s).add(key))
    const api = window.electronAPI
    const words = asAction && c.lead ? HELPER_ACTION[c.lead] : { done: c.remote ? 'Reachable' : 'Healthy', failed: 'Check failed' }
    const done = (ok: boolean) => {
      if (!alive.current) return
      setChecking((s) => { const n = new Set(s); n.delete(key); return n })
      say(ok ? words.done : words.failed)
      readMachines()
    }
    const run: Promise<{ ok: boolean }> = c.remote ? api.machines.remote.check(key) : api.machines.runSelfTest()
    void Promise.resolve(run).then((r) => done(!!r?.ok)).catch(() => done(false))
  }

  const toggle = (key: string) => {
    setMenu(null)
    setOpenKey((k) => (k === key ? null : key))
  }
  const showLog = (key: string) => {
    setView('advanced')
    setOpenKey(key)
  }

  const openMenu = (key: string, label: string, items: MenuItemSpec[], at: { x: number; y: number } | HTMLElement) => {
    if (menu?.key === key && at instanceof HTMLElement) { setMenu(null); return }
    // The menu stands in the panel's own box (its offset parent), beside the panel.
    const box = (ref.current?.offsetParent as HTMLElement | null)?.getBoundingClientRect()
    if (at instanceof HTMLElement) {
      const b = at.getBoundingClientRect()
      setMenu({ key, label, items, x: b.right - (box?.left ?? 0), y: b.bottom - (box?.top ?? 0) + 4, alignRight: true })
    } else {
      setMenu({ key, label, items, x: at.x - (box?.left ?? 0), y: at.y - (box?.top ?? 0), alignRight: false })
    }
  }

  const advanced = view === 'advanced'
  const panelMenu: MenuItemSpec[] = [
    { label: 'Copy diagnostics', run: () => { if (snap) void copy(helpers ? { ...snap, helpers } : snap) } },
    { label: 'Open logs', run: () => { void Promise.resolve().then(() => window.electronAPI.debug?.openFolder?.()).catch(() => say('Not opened')) } },
  ]

  return (
    <>
      <style>{SERVICES_CSS}</style>
      <div
        ref={ref}
        role="dialog"
        aria-label="Services"
        tabIndex={-1}
        className="svc-panel"
        data-testid="services-panel"
        data-view={view}
        data-open={entered ? 'true' : 'false'}
        style={{ left: `calc(100% - ${SIMPLE_W}px - ${shift}px)` }}
        onMouseDown={(e) => {
          if (menu && !(e.target as HTMLElement).closest?.('.svc-dots')) setMenu(null)
        }}
        onScroll={() => { if (menu) setMenu(null) }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          // Prevented too, so no other listener acts on it.
          e.preventDefault()
          escape()
        }}
      >
        <div className="svc-a">
          <div className="svc-head">
            <div className="svc-switch" role="tablist" aria-label="View">
              <button type="button" role="tab" className="svc-seg" aria-selected={!advanced} onClick={() => setView('simple')} data-testid="services-view-simple">Simple</button>
              <button type="button" role="tab" className="svc-seg" aria-selected={advanced} onClick={() => setView('advanced')} data-testid="services-view-advanced">Advanced</button>
            </div>
            <div className="svc-note" role="status" aria-live="polite" data-on={note ? '' : undefined}>
              <span className="svc-note-in" data-testid="services-note">{note ?? ''}</span>
            </div>
            <DotsButton
              label="Services actions"
              expanded={menu?.key === 'panel'}
              onOpen={(b) => openMenu('panel', 'Services actions', panelMenu, b)}
              testId="services-panel-menu"
            />
          </div>

          <section className="svc-sec" aria-label="App">
            <div className="svc-label"><span className="svc-label-t">App</span><span className="svc-label-n">{services.length}</span></div>
            <div className="svc-tray">
              {services.map((s) => {
                const key = serviceKey(s.id)
                const r = restartOf(s)
                const items: MenuItemSpec[] = [
                  r.enabled ? { label: 'Restart', run: () => restart(s.id) } : { label: 'Restart', why: r.why ?? 'Not now' },
                  { label: 'Show log', run: () => showLog(key) },
                  { label: 'Copy details', run: () => { void copy(s) } },
                ]
                return (
                  <ServiceRow
                    key={s.id}
                    s={s}
                    now={Date.now()}
                    open={openKey === key}
                    advanced={advanced}
                    menuOpen={menu?.key === key}
                    onToggle={() => toggle(key)}
                    onMenu={(at) => openMenu(key, `${s.label} actions`, items, at)}
                    onRestart={() => restart(s.id)}
                    onRelaunch={() => restart(s.id, RELAUNCH_SAY)}
                  />
                )
              })}
            </div>
          </section>

          <section className="svc-sec" aria-label="Session helpers">
            <div className="svc-label"><span className="svc-label-t">Session helpers</span><span className="svc-label-n">{cards.length}</span></div>
            <div className="svc-cards">
              {cards.map((c) => {
                const key = helperKey(c.key)
                // v3: the state's action while it is not ok (needs you, or on its way), else Check now; then Open machine, Show log, Copy report.
                const items: MenuItemSpec[] = [
                  c.lead ? { label: HELPER_ACTION[c.lead].label, run: () => check(c, true) } : { label: 'Check now', run: () => check(c, false) },
                  ...(onOpenMachine ? [{ label: 'Open machine', run: () => { onClose(); onOpenMachine(c.remote ? c.key : null) } }] : []),
                  { label: 'Show log', run: () => showLog(key) },
                  { label: 'Copy report', run: () => { void copy({ name: c.name, state: c.state.word, sessions: c.sessions, report: c.report, unreported: c.unreported }) } },
                ]
                return (
                  <HelperCard
                    key={c.key}
                    c={c}
                    busy={checking.has(c.key)}
                    open={openKey === key}
                    advanced={advanced}
                    menuOpen={menu?.key === key}
                    onToggle={() => toggle(key)}
                    onMenu={(at) => openMenu(key, `${c.name} actions`, items, at)}
                    onAct={() => check(c, true)}
                  />
                )
              })}
            </div>
          </section>
        </div>

        <AdvancedColumn snap={snap} lines={lines} scope={advanced ? scope : null} sessionName={sessionName} />
      </div>
      {menu && <ItemMenu label={menu.label} items={menu.items} x={menu.x} y={menu.y} alignRight={menu.alignRight} onClose={() => setMenu(null)} />}
    </>
  )
}
