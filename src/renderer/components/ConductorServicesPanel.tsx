import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMenuOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useSessionStore } from '../stores/sessionStore'
import { useReachStore } from '../stores/reachStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useConductorMcpStore } from '../stores/conductorMcpStore'
import { HELPER_HEALTH_READ_EVERY_MS, SERVICE_ID } from '../../shared/service-health'
import { visionBrowserOffReason } from '../../shared/agent-tools'
import type { AppUsage, DiagnosticsSnapshot, HelperHealthSnapshot, MachineUsage } from '../../shared/service-health'
import type { MachineStatus } from '../../shared/machines'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { SERVICES_CSS } from './services/servicesCss'
import {
  HELPER_ACTION, SERVICES_MACHINES_EVERY_READS, appUsageGroups, endedTabsByMachine, helperCards, helperKey, machineUsageGroups, reachStatesOf, restartOf, serviceKey, servicesViewOf, terminalName, uniqueSlugs, usageSlug, waitStarts,
  type HelperCardModel, type UsageName,
} from './services/servicesModel'
import { HelperCard, ServiceRow, WeekLine, type HelperCardUsage } from './services/ServicesParts'
import { DotsButton, ItemMenu, type MenuAt, type MenuEntry } from './ui/ItemMenu'
import { helperCardMenu, serviceRowMenu, servicesHeadMenu } from './services/servicesMenus'
import { UsageBlock, UsageChevron } from './services/UsageBlock'
import { useOverlayFrame } from './services/useOverlayFrame'
import { useRemoteHeldIds, useUsageReads } from './services/useUsageRead'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { useResolvedTheme } from '../hooks/useThemeController'
import { sessionMachine } from '../utils/hostAccounts'
import { partnerPtyIdOf } from '../../shared/multi-spawn-rule'
import { unavailableAssistantOf } from '../../shared/providers/ids'
import { hasSpawned } from '../ptyTracker'
import { takeWeekFocus } from '../lib/week-raise'
import { setWeekDrawn } from '../stores/titleStatusStore'

// The Services overlay, under the title bar's Conductor pill.
//
// 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2), rebuilt from
// the approved mockup Services v3 (canvas 3a630ec365a28249cda4d8c6, R3). The
// owner's direction: "the helpers should be reporting back their usage etc to
// the main app and that should be visible in the uplifted services overlay -
// the health of the helpers etc is key, we need to decide on a simple/advanced
// view for services popup, and helper integration there."
//  - Simple, the default: one line per service of the app, one card per
//    machine's session helper (This computer, then each added machine by its
//    own name), each a state word and at most one short action.
//  - Advanced: every item open (its counters, or its helper's half hour,
//    uptime, errors and report), and under the two sections the week in one
//    line: how often the app froze, for how long, and Copy. The panel keeps
//    its width.
//  - A click on an item opens it (its light on).
// The helpers' figures are what main read of their own reports
// (src/main/helper-health.ts): the figures held at once as it opens, then
// asked every 10 s while it is open. The states follow the live reads: This
// computer's the Session helper row main pushes, each machine's the reports'
// links and its record (status every read, the machines' list every third).
//
// 2.1.3-beta.36 (lane SVB), the approved Services and Sentinel v4 (canvas
// 2db7e0ab91292cecba6c3577; owner: "I was thikning in advanced mode perhaps
// yes but obviously only when clciked so its not slamming stats int he
// background - also would be good to sepaarte the main AICC app as well on
// this machine?", and R3: "IM really confused where do i see the app usage vs
// helper usage here?"). In Advanced, the App head's chevron opens the app's
// own usage under the head, and each machine card's chevron opens that
// machine's on its card: its helper, then the sessions it holds. Each open is
// one read (useUsageRead.ts); nothing polls. The sections scroll under the
// head when the window is short.

/** The panel's width, the same in both views (the mockup's --svc-w). */
const PANEL_W = 380

/** The app's own read's place, and a machine's (by its card's key). */
const APP_READ = 'app'
const machineRead = (key: string) => `m:${key}`

/** What a press may land on without closing the panel: the pill that
 *  toggles it, the machine part that opens it (2.1.3-beta.40; it toggles it
 *  too, so a press while it is open closes it rather than closing and reopening
 *  it), and a menu of the panel beside it. */
const SERVICES_KEEP = ['[data-conductor-pill]', '[data-services-opener]', '[data-item-menu]'] as const

/** What a Restart says after the press, and what the MCP server's Relaunch says. */
const RESTART_SAY = { ok: 'Restarting', failed: 'Not restarted' } as const
const RELAUNCH_SAY = { ok: 'Relaunching', failed: 'Not relaunched' } as const
/** What the MCP server row's Start browser and Stop browser say after the press. */
const BROWSER_SAY = { start: { ok: 'Started', failed: 'Not started' }, stop: { ok: 'Stopped', failed: 'Not stopped' } } as const

/** A rejected press's reason as main gave it, without the wrapper a rejected
 *  `invoke` puts in front (the same strip as githubStore's refusalText). */
function rejectionReason(err: unknown): string | undefined {
  if (!(err instanceof Error) || !err.message) return undefined
  return err.message
    .replace(/^Error invoking remote method '[^']*':\s*/i, '')
    .replace(/^(Uncaught )?Error:\s*/i, '')
    .trim() || undefined
}

/** How long the note shows what a press did; one that carries a reason stays long enough to be read. */
const NOTE_MS = 2200
const NOTE_WHY_MS = Math.max(NOTE_MS, 6000)

interface MenuState { key: string; label: string; items: MenuEntry[]; at: MenuAt }

/** The week's line, wherever in the panel it stands (none in Simple). */
const lineOf = (within: HTMLElement | null): HTMLElement | null => within?.querySelector<HTMLElement>('[data-testid="services-week"]') ?? null

/** Whether the line is on show in the scrolling box: whole inside it, and not still being moved by a row unfolding above
 *  it (a running height transition; its end is measured). */
function lineOnShow(box: HTMLElement | null): boolean {
  const line = lineOf(box)
  if (!box || !line) return false
  if (box.getAnimations?.({ subtree: true }).some((a) => (a as CSSTransition).transitionProperty === 'grid-template-rows' && a.playState === 'running')) return false
  const b = box.getBoundingClientRect()
  const l = line.getBoundingClientRect()
  return l.top >= b.top - 0.5 && l.bottom <= b.bottom + 0.5
}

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
  // 2.1.3-beta.39: Start browser is refused with its reason while Vision is off
  // (the one rule main's launch also answers by, shared/agent-tools.ts).
  const startBrowserWhy = useSettingsStore((s) => visionBrowserOffReason(s.settings.conductorToolsEnabled !== false, s.settings.conductorTools?.vision))
  const [view, setViewState] = useState<'simple' | 'advanced'>(() => servicesViewOf(useSettingsStore.getState().settings.servicesView))
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  // The note says what a press did: its words, whether it worked (a tick draws
  // only for a success), and whether it shows now (the words stay while it fades).
  // It stands just under the head, over the content, and takes no press. A press
  // that failed with a reason of its own has it under the words, in the note.
  // Each note is its own: `seq` keys the words, so a second note with the same
  // words is a new text node and the status region says it again.
  const [note, setNote] = useState<{ text: string; ok: boolean; why?: string; seq: number } | null>(null)
  const noteSeq = useRef(0)
  const [noteOn, setNoteOn] = useState(false)
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set())
  const ref = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const usage = useUsageReads()
  // The read just opened, to bring into view once it has drawn.
  const reveal = useRef<string | null>(null)
  // How many session lines each open read showed while it was under way: the
  // answer can change how many there are.
  const lineCounts = useRef(new Map<string, number>())
  const theme = useResolvedTheme()
  const alive = useRef(true)
  const noteTimer = useRef<number | null>(null)
  const sessions = useSessionStore((s) => s.sessions)
  const reach = useReachStore((s) => s.view.machines)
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
    return Promise.resolve().then(() => api.machines?.status?.()).then((s) => { if (alive.current && s) setStatus(s) }).catch(() => { /* not read */ })
  }, [])
  const readMachines = useCallback(() => {
    const api = window.electronAPI
    return Promise.all([
      readStatus(),
      Promise.resolve().then(() => api.machines?.remote?.state?.()).then((s) => { if (alive.current && s && Array.isArray(s.machines)) setMachines(s.machines) }).catch(() => { /* not read */ }),
    ])
  }, [readStatus])

  // Whether the first reads that draw above the week's line have answered (or have nothing to answer with): until then it
  // can stand in the box only to be pushed out of it, so it is not counted as seen.
  const [answered, setAnswered] = useState(false)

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
      return Promise.resolve().then(() => api.serviceHealth.helpers?.(true, wait)).then((h) => {
        if (!alive.current || !h || n < drawn) return
        drawn = n
        setHelpers(h)
      }).catch(() => { /* no report this time */ })
    }
    let ticks = 0
    const held = ask(false)
    void ask(true)
    void Promise.all([held, readMachines()]).then(() => { if (alive.current) setAnswered(true) })
    const t = window.setInterval(() => {
      ticks++
      ask(true)
      if (ticks % SERVICES_MACHINES_EVERY_READS === 0) readMachines()
      else readStatus()
    }, HELPER_HEALTH_READ_EVERY_MS)
    return () => window.clearInterval(t)
  }, [open, readMachines, readStatus])

  // 2.1.3-beta.36 (lane SVS): the frame (fade, focus, Escape, a press
  // outside) is the one Sentinel's overlay has too (services/useOverlayFrame).
  const closeMenu = useCallback(() => setMenu(null), [])
  const { entered, escape } = useOverlayFrame({
    open, onClose, returnFocusTo, panelRef: ref,
    // The pill toggles the panel itself; a menu of the panel stands beside it.
    keep: SERVICES_KEEP,
    menuOpen: !!menu, closeMenu,
  })

  const say = useCallback((text: string, ok = true, why?: string) => {
    setNote({ text, ok, why, seq: ++noteSeq.current })
    setNoteOn(true)
    if (noteTimer.current != null) window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNoteOn(false), why ? NOTE_WHY_MS : NOTE_MS)
  }, [])

  /** Text as it is, to the clipboard (This week's Copy). */
  const copyText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say('Copied')
    } catch (err) {
      console.error('[services] copy failed', err)
      say('Not copied', false)
    }
  }, [say])

  const copy = useCallback(async (value: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2))
      say('Copied')
    } catch (err) {
      console.error('[services] copy failed', err)
      say('Not copied', false)
    }
  }, [say])

  const setView = (v: 'simple' | 'advanced') => {
    if (v === view) return
    dropLine()
    setViewState(v)
    // config-saver retries a failed write and records it itself; the switch holds either way.
    void updateSettings({ servicesView: v })
  }

  // 2.1.3-beta.40: opened from Slow (the title bar), for either reason (a freeze that is slow now, STAT40; a cause the week
  // raised, FRZ40 PR 4), it opens in Advanced with the week's line in view and focused (2.1.3-beta.43, #850). The view is not
  // kept: it is the user's to choose.
  // The cards and rows arrive after the panel is shown and push the line down, so the ask to have it in view stays open
  // (keepLine, told of each growth by the observer below) until the first press, key or scroll in the panel, a change of
  // view, or the panel shutting. No timer judges the content settled. Focus goes to the line once.
  const [toLine, setToLine] = useState(false)
  const lineAsked = useRef(false)
  const keepLine = useCallback(() => { if (lineAsked.current) lineOf(scrollRef.current)?.scrollIntoView?.({ block: 'nearest' }) }, [])
  const dropLine = useCallback(() => { lineAsked.current = false }, [])
  useEffect(() => {
    if (!open) { dropLine(); return }
    if (!takeWeekFocus()) return
    lineAsked.current = true
    setViewState('advanced')
    setToLine(true)
  }, [open, dropLine])
  useEffect(() => {
    // Once it is shown: a hidden panel cannot take focus, and the frame gives the panel its own first.
    if (!toLine || !entered || view !== 'advanced') return
    const line = lineOf(scrollRef.current)
    if (!line) return
    setToLine(false)
    if (!lineAsked.current) return
    keepLine()
    // Never away from something the user has focused since.
    const at = document.activeElement
    if (at === ref.current || !ref.current?.contains(at)) line.focus({ preventScroll: true })
  }, [toLine, entered, view, keepLine])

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
      reach: reachStatesOf(reach),
    })
  }, [helpers, status, machines, snap, sessions, reach])
  // Each card's id part, unique in this list (the usage block's id and test ids).
  const slugs = useMemo(() => uniqueSlugs(cards.map((c) => usageSlug(c.name) || usageSlug(c.key) || 'machine')), [cards])

  // ── Usage (2.1.3-beta.36, lane SVB) ──
  const advancedView = view === 'advanced'
  const { reads: usageReads, close: closeRead, closeAll: closeReads, toggle: toggleRead } = usage
  // Simple, or the panel closed: no read stays open.
  useEffect(() => { if (!advancedView || !open) closeReads() }, [advancedView, open, closeReads])
  // A machine lost while its read is under way: the read is dropped and its
  // block closes. One that has read keeps its figures.
  useEffect(() => {
    for (const c of cards) {
      const r = usageReads.get(machineRead(c.key))
      if (r && r.data === null && c.state.tone !== 'ok') closeRead(machineRead(c.key))
    }
  }, [cards, usageReads, closeRead])
  // A remote tab's own terminal and its partner's: the helper holds each.
  // This computer's partner of a remote tab (Command buttons v1) runs here, so
  // no helper holds it: only the partner on the tab's machine is asked.
  const sshIds = useMemo(() => sessions.filter((s) => s.sessionType === 'ssh').flatMap((s) => [s.id, partnerPtyIdOf(s.id, 'session')]), [sessions])
  const heldIds = useRemoteHeldIds(sshIds)
  /** The sidebar's name and colour for each session a machine's read names,
   *  the sessions the app has there that no holder answered for, and every
   *  session the app knows there (what a read under way lists, no figure yet). */
  const usageNames = useCallback((c: HelperCardModel, u: MachineUsage | null): { nameOf: (sid: string) => UsageName | null; missing: UsageName[]; known: UsageName[] } => {
    // A partner terminal reads as its tab's name and "terminal".
    const named = (id: string): UsageName | null => {
      const t = terminalName(id, sessions)
      return t ? { name: t.name, color: resolveIdentityColor(t.tab.identityColorKey ?? bucketLegacyColorToKey(t.tab.color), theme) } : null
    }
    const answered = new Set((u?.sessions ?? []).map((x) => x.session))
    const bySid = new Map<string, UsageName>()
    const missing: UsageName[] = []
    const known: UsageName[] = []
    if (!c.remote) {
      for (const h of status?.sessions ?? []) {
        const n = (h.tabId ? named(h.tabId) : null) ?? { name: h.label }
        bySid.set(h.id, n)
        known.push(n)
        if (u && !answered.has(h.id)) missing.push(n)
      }
    } else {
      for (const s of sessions) {
        // A tab of an assistant this version does not have runs nothing there, so it is in no list of what runs.
        if (s.sessionType !== 'ssh' || s.ptyExited === true || unavailableAssistantOf(s) !== undefined || sessionMachine(s, machines)?.did !== c.key) continue
        const n = named(s.id)
        if (!n) continue
        // The tab, then its partner terminal when that runs: a partner is started when the user first opens it
        // (App mounts it lazily), so a tab may have none. The renderer's record of the terminals it has started
        // (ptyTracker: set at the spawn, cleared at an exit or a close) says which; it is read at each render.
        const partnerId = partnerPtyIdOf(s.id, 'session')
        const pn = named(partnerId)
        known.push(n)
        if (pn && hasSpawned(partnerId)) known.push(pn)
        const sid = heldIds.get(s.id)
        if (!sid) continue
        bySid.set(sid, n)
        if (u && !answered.has(sid)) missing.push(n)
        // Its partner, when the helper holds one: named, never missed.
        const psid = heldIds.get(partnerId)
        if (psid && pn) bySid.set(psid, pn)
      }
    }
    return { nameOf: (sid) => bySid.get(sid) ?? null, missing, known }
  }, [sessions, status, machines, heldIds, theme])
  const openRead = useCallback((key: string, read: () => Promise<unknown>, failed: () => unknown) => {
    if (!usageReads.has(key)) reveal.current = key
    else if (reveal.current === key) reveal.current = null
    toggleRead(key, read, failed)
  }, [usageReads, toggleRead])
  const readApp = useCallback(() => {
    const api = window.electronAPI
    openRead(APP_READ, () => api.serviceHealth.appUsage(), (): AppUsage => ({ at: Date.now(), main: { cpu: null, mem: null }, window: { cpu: null, mem: null }, gpu: { cpu: null, mem: null } }))
  }, [openRead])
  const readMachine = useCallback((key: string) => {
    const api = window.electronAPI
    openRead(machineRead(key), () => api.serviceHealth.machineUsage(key), (): MachineUsage => ({ machine: key, at: Date.now(), helper: { cpu: null, mem: null }, sessions: [], unread: 0 }))
  }, [openRead])

  // 2.1.3-beta.42 (#827): a raised cause is SEEN when the week was on show, so the title bar's store is told which causes
  // the line on show stands for: this snapshot's week while the panel is shown and the line stands inside its box
  // (2.1.3-beta.43), none otherwise (Simple draws no line), and none once this is gone.
  const standsFor = useRef<{ shown: boolean; causes: string[] }>({ shown: false, causes: [] })
  // The sections scroll under the head: a fade while more is below. Both are read from the page as it is laid out now.
  const measure = useCallback(() => {
    const sc = scrollRef.current
    setMore(!!sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1)
    setWeekDrawn(standsFor.current.shown && lineOnShow(sc) ? standsFor.current.causes : [])
  }, [])
  useLayoutEffect(() => {
    standsFor.current = { shown: open && entered && answered, causes: (snap?.week ?? []).map((w) => w.cause) }
    measure()
  }, [open, entered, answered, snap, view, measure])
  useEffect(() => () => setWeekDrawn([]), [])
  // What is below changes without a render of ours: a window made shorter or
  // taller, a section that grows or shrinks (a block opening, a card coming or
  // going). Measured then, and on a scroll, not on every render.
  useEffect(() => {
    window.addEventListener('resize', measure)
    const sc = scrollRef.current
    const watch = sc && typeof ResizeObserver === 'function' ? new ResizeObserver(() => { keepLine(); measure() }) : null
    if (sc && watch) {
      watch.observe(sc)
      for (const child of Array.from(sc.children)) watch.observe(child)
    }
    return () => {
      window.removeEventListener('resize', measure)
      watch?.disconnect()
    }
  }, [measure, keepLine])
  /** A read's place, and its usage fold. */
  const placeOf = useCallback((key: string): { host: HTMLElement; fold: HTMLElement | null } | null => {
    const sc = scrollRef.current
    const card = key.slice(2)
    const host = key === APP_READ
      ? sc?.querySelector<HTMLElement>('[data-usage-host]')
      : Array.from(sc?.querySelectorAll<HTMLElement>('[data-helper]') ?? []).find((el) => el.getAttribute('data-helper') === card)
    return host ? { host, fold: host.querySelector<HTMLElement>('[data-fold="usage"]') } : null
  }, [])
  /** An opened read comes into view, once, after its block has opened (the
   *  design's "the list moves once, after the block has opened"): a card
   *  whole, the app's read with its head. */
  const revealNow = useCallback((key: string) => {
    const sc = scrollRef.current
    const at = placeOf(key)
    if (!sc || !at || typeof sc.scrollTo !== 'function') return
    const box = sc.getBoundingClientRect()
    const top = (key === APP_READ ? at.host.querySelector<HTMLElement>('[data-usage-head]') ?? at.host : at.host).getBoundingClientRect().top
    const bottom = (key === APP_READ ? at.fold ?? at.host : at.host).getBoundingClientRect().bottom
    const over = bottom - (box.bottom - 12)
    if (over <= 0) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    sc.scrollTo({ top: sc.scrollTop + Math.min(over, top - box.top - 4), behavior: still ? 'auto' : 'smooth' })
  }, [placeOf])
  // Once the reads, the cards or the view change (the places a block can
  // open in), not on every render: measure, show a read whose answer changed
  // how many lines it has, and start a reveal just asked for.
  useLayoutEffect(() => {
    measure()
    for (const [read, state] of usageReads) {
      const lines = placeOf(read)?.host.querySelectorAll('.svc-use-r[data-session]').length ?? 0
      const was = lineCounts.current.get(read)
      if (state.data === null) { lineCounts.current.set(read, lines); continue }
      lineCounts.current.delete(read)
      // The block opened with the lines the app knew; the answer has a different number, so its end can
      // now be below the box: shown once more (not while its first reveal is still to come, which is
      // after its block has opened and will see the lines).
      if (was !== undefined && was !== lines && reveal.current !== read) revealNow(read)
    }
    const key = reveal.current
    if (!key) return
    // The block opens with a transition: the list moves when it ends
    // (onTransitionEnd below). With none (reduced motion), now.
    const fold = placeOf(key)?.fold
    const moving = !!fold && Number.parseFloat(window.getComputedStyle(fold).transitionDuration) > 0
    if (moving) return
    reveal.current = null
    revealNow(key)
  }, [usageReads, cards, services, advancedView, measure, placeOf, revealNow])
  // A block opened or closed: what is below changed, and an opened read is shown.
  const folded = useCallback((e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.propertyName !== 'grid-template-rows') return
    measure()
    const key = reveal.current
    const target = e.target as HTMLElement
    if (!key || target.getAttribute('data-open') !== 'true' || placeOf(key)?.fold !== target) return
    reveal.current = null
    revealNow(key)
  }, [measure, placeOf, revealNow])
  // A service's Restart, and the MCP server's Relaunch (2.1.3-beta.34): one
  // route in main (serviceHealth:restart; for the MCP server it starts that
  // server again while it is down, and a press while one runs starts nothing,
  // main answering busy). Only the words said after differ.
  const restart = (id: string, words: { ok: string; failed: string } = RESTART_SAY) => {
    void window.electronAPI.serviceHealth.restart(id).then((r) => say(r?.ok ? words.ok : words.failed, !!r?.ok)).catch(() => say(words.failed, false))
  }

  // Vision's browser, from the MCP server row's menu (2.1.3-beta.38): the
  // store's own Start and Stop, which the page that is now Agent tools called.
  // Start resolves whether it started (a failure's words are the store's
  // error); Stop rejects when main could not stop it. A failure's reason is
  // written in the note.
  const browser = (which: 'start' | 'stop') => {
    const words = BROWSER_SAY[which]
    const store = useConductorMcpStore.getState()
    const run: Promise<boolean> = which === 'start' ? store.launchBrowser() : store.stopBrowser().then(() => true)
    void run
      .then((ok) => (ok ? say(words.ok, true) : say(words.failed, false, useConductorMcpStore.getState().error ?? undefined)))
      .catch((err: unknown) => say(words.failed, false, rejectionReason(err)))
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
      say(ok ? words.done : words.failed, ok)
      readMachines()
    }
    const run: Promise<{ ok: boolean }> = c.remote ? api.machines.remote.check(key) : api.machines.runSelfTest()
    void Promise.resolve(run).then((r) => done(!!r?.ok)).catch(() => done(false))
  }

  const toggle = (key: string) => {
    setMenu(null)
    setOpenKey((k) => (k === key ? null : key))
  }
  // A press on the dots of the open menu closes it (the one menu part).
  const openMenu = (key: string, label: string, items: MenuEntry[], at: MenuAt) => {
    if (menu?.key === key && at instanceof HTMLElement) { setMenu(null); return }
    setMenu({ key, label, items, at })
  }

  const advanced = view === 'advanced'
  const panelMenu = servicesHeadMenu({
    copyReport: () => { if (snap) void copy(helpers ? { ...snap, helpers } : snap) },
  })
  // The app's log folder, by the same door Settings uses (#850): a refusal is said, a folder that opens is its own answer.
  const openLogs = () => { void Promise.resolve().then(() => window.electronAPI.debug?.openFolder?.()).catch(() => say('Not opened', false)) }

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
        style={{ left: `calc(100% - ${PANEL_W}px)` }}
        onPointerDownCapture={dropLine}
        onWheelCapture={dropLine}
        onKeyDownCapture={dropLine}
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
            <div className="svc-note" role="status" aria-live="polite" data-on={noteOn ? '' : undefined}>
              <span className="svc-note-in" data-testid="services-note" data-tick={note?.ok ? '' : undefined} data-why={note?.why ? '' : undefined}>
                {note?.ok ? <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /></svg> : null}
                <span key={note?.seq ?? 0} className="svc-note-t">{note?.text ?? ''}</span>
                {note?.why ? <span key={`why-${note.seq}`} className="svc-note-why">{note.why}</span> : null}
              </span>
            </div>
            <button type="button" className="svc-act" data-testid="services-open-logs" onClick={openLogs}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>
              Open logs folder
            </button>
            <DotsButton
              label="Services actions"
              expanded={menu?.key === 'panel'}
              onOpen={(b) => openMenu('panel', 'Services actions', panelMenu, b)}
              testId="services-panel-menu"
            />
          </div>

          <div className="svc-scroll" ref={scrollRef} data-testid="svc-main-scroll" data-more={more ? '' : undefined} onScroll={measure} onTransitionEnd={folded}>
          <section className="svc-sec" aria-label="App" data-usage-host data-usage-open={advanced && usageReads.has(APP_READ) ? '' : undefined}>
            <div
              className="svc-label"
              data-usage-head
              data-testid="svc-app-head"
              onClick={(e) => {
                // In Advanced the head's whole line is its chevron's target.
                if (!advanced || (e.target as HTMLElement).closest?.('button')) return
                readApp()
              }}
            >
              <span className="svc-label-t">App</span><span className="svc-label-n">{services.length}</span>
              <UsageChevron open={usageReads.has(APP_READ)} controls="svc-use-app" label="App usage" onToggle={readApp} testId="svc-app-expand" />
            </div>
            <UsageBlock
              id="svc-use-app"
              testId="svc-app-usage"
              open={usageReads.has(APP_READ)}
              at={(usageReads.get(APP_READ)?.data as AppUsage | null | undefined)?.at ?? null}
              groups={appUsageGroups((usageReads.get(APP_READ)?.data as AppUsage | null | undefined) ?? null)}
            />
            <div className="svc-tray">
              {services.map((s) => {
                const key = serviceKey(s.id)
                const r = restartOf(s)
                const items = serviceRowMenu(r, {
                  restart: () => restart(s.id),
                  copyReport: () => { void copy(s) },
                  ...(s.id === SERVICE_ID.mcp ? { browser: { start: () => browser('start'), stop: () => browser('stop'), startWhy: startBrowserWhy } } : {}),
                })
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
              {cards.map((c, i) => {
                const key = helperKey(c.key)
                // v3: the state's action while it is not ok (needs you, or on its way), else Check now; then Open machine, Copy report.
                const items = helperCardMenu(c.lead ? HELPER_ACTION[c.lead].label : null, {
                  lead: () => check(c, true),
                  checkNow: () => check(c, false),
                  openMachine: onOpenMachine ? () => { onClose(); onOpenMachine(c.remote ? c.key : null) } : null,
                  copyReport: () => { void copy({ name: c.name, state: c.state.word, sessions: c.sessions, report: c.report, unreported: c.unreported }) },
                })
                const read = usageReads.get(machineRead(c.key))
                const answer = (read?.data as MachineUsage | null | undefined) ?? null
                const named = usageNames(c, answer)
                const cardUsage: HelperCardUsage = {
                  open: !!read,
                  at: answer?.at ?? null,
                  groups: machineUsageGroups(answer, named.nameOf, named.missing, named.known),
                  off: c.state.tone !== 'ok',
                  onToggle: () => readMachine(c.key),
                  slug: slugs[i],
                }
                return (
                  <HelperCard
                    key={c.key}
                    c={c}
                    usage={cardUsage}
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

          {advanced && <WeekLine snap={snap} onCopyText={(t) => void copyText(t)} />}
          </div>
        </div>
      </div>
      {menu && <ItemMenu label={menu.label} items={menu.items} at={menu.at} onClose={closeMenu} testId="services-menu" />}
    </>
  )
}
