import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMenuOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useSessionStore } from '../stores/sessionStore'
import { useReachStore } from '../stores/reachStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useConductorMcpStore } from '../stores/conductorMcpStore'
import { HELPER_HEALTH_READ_EVERY_MS, SERVICE_ID } from '../../shared/service-health'
import { visionBrowserOffReason } from '../../shared/agent-tools'
import type { DiagnosticsSnapshot, HelperHealthSnapshot, MachineUsage } from '../../shared/service-health'
import type { MachineStatus } from '../../shared/machines'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { SERVICES_CSS } from './services/servicesCss'
import {
  HELPER_ACTION, SERVICES_MACHINES_EVERY_READS, appUsageGroups, cardSum, endedTabsByMachine, figuresOf, helperCards, helperKey, isTabOn, machineAway, machineUsageGroups, pageStanding, reachStatesOf, restartOf, serviceKey, serviceState, servicesViewOf, terminalName, terminalRank, uniqueSlugs, usageSlug, waitStarts,
  type CardRead, type HelperCardModel, type UsageName,
} from './services/servicesModel'
import { ServiceRow, StatePill, WeekLine } from './services/ServicesParts'
import { MachineCard, type CardUsageView } from './services/MachineCard'
import { DotsButton, ItemMenu, type MenuAt, type MenuEntry } from './ui/ItemMenu'
import { helperCardMenu, serviceRowMenu, servicesHeadMenu } from './services/servicesMenus'
import { useOverlayFrame } from './services/useOverlayFrame'
import { useCardReads, useRemoteHeldIds, type CardAsk } from './services/useUsageRead'
import { dropPresent, dropRemoved, keepRead, keepReports, useLatestHelperCards } from './services/latestHelperCards'
import { worstService } from '../lib/services-reading'
import { sidebarSessionOrder } from '../lib/sessionOrder'
import { useConfigStore } from '../stores/configStore'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { useResolvedTheme } from '../hooks/useThemeController'
import { partnerPtyIdOf } from '../../shared/multi-spawn-rule'
import { unavailableAssistantOf } from '../../shared/providers/ids'
import { hasSpawned } from '../ptyTracker'
import { takeWeekFocus } from '../lib/week-raise'
import { setWeekDrawn } from '../stores/titleStatusStore'

// The Services overlay, under the title bar's Conductor pill.
//
// 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2), rebuilt from
// the approved mockup Services v3 (canvas 3a630ec365a28249cda4d8c6, R3), and
// again in 2.1.3-beta.43 (#850, the approved Services v2): one card for each
// machine, with everything that runs there.
//  - The head: the view, how everything stands in one word with its counts
//    (the services, the machines, their sessions), Open logs folder, the menu.
//  - This computer's card first, then each added machine's by its own name:
//    its state, its system line and what it spends on the app's work in one
//    line, or why it needs you with the one action.
//  - Advanced: each card's figures stand open (the app's own on this computer,
//    the helper's with its half hour, the sessions in the sidebar's order), and
//    this computer's card also holds the app's services and, at its foot, the
//    week in one line. It stands out to the window's edge.
//  - Simple, the default: the cards' heads alone, and under this computer's
//    any service that needs you.
// The helpers' reports are what main read of them (src/main/helper-health.ts):
// the figures held at once as it opens, then asked every 10 s while it is open.
// The states follow the live reads: This computer's the Session helper row main
// pushes, each machine's the reports' links and its record (status every read,
// the machines' list every third). What the app and each machine use is read
// once for each card as the page opens (useUsageRead.ts); nothing polls for
// it.

/** How far the Advanced page stands from the window's right edge (the drawing's 8px). */
const EDGE_PX = 8
/** A card with more session lines than this is a long one: its neighbours keep their own height. */
const LONG_LINES = 6
const NONE = { cpu: null, mem: null }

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
/** How often the open page reads its picture. */
const PICTURE_EVERY_MS = 1000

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
  const theme = useResolvedTheme()
  const alive = useRef(true)
  const noteTimer = useRef<number | null>(null)
  const sessions = useSessionStore((s) => s.sessions)
  const reach = useReachStore((s) => s.view.machines)
  const configs = useConfigStore((s) => s.configs)
  const groups = useConfigStore((s) => s.groups)
  const sections = useConfigStore((s) => s.sections)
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
      Promise.resolve().then(() => api.machines?.remote?.state?.()).then((s) => { if (alive.current && s && Array.isArray(s.machines)) { setMachines(s.machines); dropRemoved(s.machines.map((m) => m.did)) } }).catch(() => { /* not read */ }),
    ])
  }, [readStatus])

  // Whether the first reads that draw above the week's line have answered (or have nothing to answer with): until then it
  // can stand in the box only to be pushed out of it, so it is not counted as seen.
  const [answered, setAnswered] = useState(false)

  // While open: the picture every second (main pushes it only when something the
  // title bar shows flips, so the counters drawn here are this page's to read).
  useEffect(() => {
    if (!open) return
    const api = window.electronAPI
    const picture = () => { void api.serviceHealth.get().then((s) => { if (alive.current && s) setSnap(s) }).catch(() => { /* the snapshot stays as it was */ }) }
    picture()
    const t = window.setInterval(picture, PICTURE_EVERY_MS)
    return () => window.clearInterval(t)
  }, [open])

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
        keepReports(h)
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
  const computed = useMemo(() => {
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
  // Until the first reads answer, the title bar's cards (read the same way, always mounted) stand in, so the page
  // has its machines and its width from the start and nothing moves when the answers come.
  const known = useLatestHelperCards((s) => s.cards)
  const cards = answered || !known?.length ? computed : known
  // Each card's id part, unique in this list (the usage block's id and test ids).
  const slugs = useMemo(() => uniqueSlugs(cards.map((c) => usageSlug(c.name) || usageSlug(c.key) || 'machine')), [cards])

  // ── The figures: one read for each card (2.1.3-beta.43) ──
  // What was last read of each machine is kept beside the cards: one that is away (machineAway) shows it, also after the
  // page was shut.
  const lastKnown = useLatestHelperCards((s) => s.last)
  // What stands for each card with no link, as last drawn.
  const stood = useRef(new Map<string, MachineUsage | undefined>())
  const readCard = useCallback(async (c: CardAsk): Promise<CardRead> => {
    const api = window.electronAPI.serviceHealth
    const [app, machine] = await Promise.all([
      c.app
        ? Promise.resolve().then(() => api.appUsage()).catch(() => null).then((a) => a ?? { at: Date.now(), main: NONE, window: NONE, gpu: NONE, started: null })
        : Promise.resolve(null),
      c.linked
        ? Promise.resolve().then(() => api.machineUsage(c.key)).catch(() => null).then((m) => m ?? { machine: c.key, at: Date.now(), helper: NONE, sessions: [] })
        : Promise.resolve(null),
    ])
    return { app, machine }
  }, [])
  const asks = useMemo(() => cards.map((c) => ({ key: c.key, app: !c.remote, linked: c.running })), [cards])
  // Each read that is drawn is kept as it arrives (one that was dropped is not), and never kept again from the page's memory.
  // Once a card has no link the machine's part of its read goes: what is kept stands for it (below), and only that.
  const { reads, reread } = useCardReads(open, answered, asks, readCard, (c, d) => { if (d.machine) keepRead(c.key, d.machine) }, (d): CardRead | null => (d.app ? { app: d.app, machine: null } : null))
  // A machine here again keeps nothing. Not before the first reads answered: until then the cards are guesses.
  useEffect(() => { if (answered) dropPresent(cards, { status, sessions, machines }) }, [answered, cards, status, sessions, machines])

  // A remote tab's own terminal and its partner's: the helper holds each.
  // This computer's partner of a remote tab (Command buttons v1) runs here, so
  // no helper holds it: only the partner on the tab's machine is asked.
  const sshIds = useMemo(() => sessions.filter((s) => s.sessionType === 'ssh').flatMap((s) => [s.id, partnerPtyIdOf(s.id, 'session')]), [sessions])
  const heldIds = useRemoteHeldIds(sshIds)
  // Each tab's place in the sidebar's list, the order a machine's sessions stand in.
  const order = useMemo(() => new Map(sidebarSessionOrder(sessions, { configs, groups, sections }).map((s, i) => [s.id, i] as const)), [sessions, configs, groups, sections])
  /** The sidebar's name, colour and place for each session a machine's read
   *  names, the sessions the app has there that no holder answered for, and
   *  every session the app knows there (what a read under way lists). */
  const usageNames = useCallback((c: HelperCardModel, u: MachineUsage | null): { nameOf: (sid: string) => UsageName | null; missing: UsageName[]; known: UsageName[] } => {
    // A partner terminal reads as its tab's name and "terminal".
    const named = (id: string): UsageName | null => {
      const t = terminalName(id, sessions)
      return t ? { name: t.name, color: resolveIdentityColor(t.tab.identityColorKey ?? bucketLegacyColorToKey(t.tab.color), theme), rank: terminalRank(id, order) } : null
    }
    const answered = new Set((u?.sessions ?? []).map((x) => x.session))
    const bySid = new Map<string, UsageName>()
    const missing: UsageName[] = []
    const known: UsageName[] = []
    /** One terminal there: `listed` among those the app knows, `due` one a read must answer for. */
    const add = (sid: string | undefined, n: UsageName, listed = true, due = true) => {
      if (listed) known.push(n)
      if (!sid) return
      bySid.set(sid, n)
      if (due && u && !answered.has(sid)) missing.push(n)
    }
    if (!c.remote) for (const h of status?.sessions ?? []) add(h.id, (h.tabId ? named(h.tabId) : null) ?? { name: h.label })
    else for (const s of sessions) {
      // With no link a tab that has ended is named too (it is still open there); with one, it holds no session. A tab of an
      // assistant this version does not have runs nothing there, so it is in no list of what runs.
      const n = unavailableAssistantOf(s) === undefined && isTabOn(s, c.key, machines) && !(c.running && s.ptyExited === true) ? named(s.id) : null
      if (!n) continue
      add(heldIds.get(s.id), n)
      // Its partner terminal: listed when it runs (started at its first open; ptyTracker says so), never one that is due.
      const partnerId = partnerPtyIdOf(s.id, 'session')
      const pn = named(partnerId)
      if (pn) add(heldIds.get(partnerId), pn, hasSpawned(partnerId), false)
    }
    return { nameOf: (sid) => bySid.get(sid) ?? null, missing, known }
  }, [sessions, status, machines, heldIds, theme, order])

  /** A card's figures block and its sum, from what was read of it. */
  const figuresFor = (card: HelperCardModel): { usage: CardUsageView; data: CardRead | null } => {
    const read = reads.get(card.key)
    const data = read?.data ?? null
    const away = machineAway(card, { status, sessions, machines })
    // With no link, only what was kept of an away machine; it stands after the link's return until the new read answers.
    if (!card.running) stood.current.set(card.key, away ? lastKnown.get(card.key)?.read : undefined)
    const figures = (card.running ? data?.machine : undefined) ?? stood.current.get(card.key)
    // Another machine with a kept read has nothing to wait for; this computer still reads the app's own.
    const reading = data === null && !(card.remote && figures) && (!answered || (read ? read.pending : !card.remote || card.running))
    // A link whose first read is under way has no figure of the machine yet (this computer's card draws the app's beside it).
    const underWay = card.running && read?.pending === true && !figures
    // Nothing read and nothing to wait for: every figure is a dash, its sessions still named. It has no time of its own (0).
    const machine: MachineUsage | null = figures ?? (reading || underWay ? null : { machine: card.key, at: 0, helper: NONE, sessions: [] })
    const named = usageNames(card, machine)
    const times = [data?.app?.at, machine?.at].filter((x): x is number => !!x)
    return {
      data,
      usage: {
        at: times.length > 0 ? Math.min(...times) : null,
        reading,
        app: data?.app ?? null,
        report: card.report ?? figuresOf(away ? lastKnown.get(card.key)?.report : undefined, Date.now()),
        groups: [...(card.remote ? [] : appUsageGroups(data?.app ?? null)), ...machineUsageGroups(machine, named.nameOf, named.missing, named.known)],
      },
    }
  }

  // 2.1.3-beta.42 (#827): a raised cause is SEEN when the week was on show, so the title bar's store is told which causes
  // the line on show stands for: this snapshot's week while the panel is shown and the line stands inside its box
  // (2.1.3-beta.43), none otherwise (Simple draws no line), and none once this is gone.
  const standsFor = useRef<{ shown: boolean; causes: string[] }>({ shown: false, causes: [] })
  // The cards scroll under the head: a fade while more is below. Both are read from the page as it is laid out now.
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
  // taller, the cards growing or shrinking (a fold opening, a card coming or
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
  // Once the reads, the cards or the view change, not on every render.
  useLayoutEffect(() => { measure() }, [reads, cards, services, view, measure])
  // A fold opened or closed: what is below changed.
  const folded = useCallback((e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.propertyName === 'grid-template-rows') measure()
  }, [measure])

  // Where the panel stands: Simple under the part that opened it, as before; Advanced out to the window's edge.
  const [right, setRight] = useState(0)
  const place = useCallback(() => {
    const host = ref.current?.offsetParent
    setRight(view === 'advanced' && host ? Math.round(host.getBoundingClientRect().right - (window.innerWidth - EDGE_PX)) : 0)
  }, [view])
  useLayoutEffect(() => { if (open) place() }, [open, entered, place])
  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', place)
    // The part it hangs from moves when the title bar's own parts change.
    const host = ref.current?.offsetParent
    const watch = host && typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null
    if (watch && host) {
      watch.observe(host)
      if (host.parentElement) watch.observe(host.parentElement)
    }
    return () => {
      window.removeEventListener('resize', place)
      watch?.disconnect()
    }
  }, [open, place])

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
      void readMachines()
      // Check now reads that card's figures again.
      reread(key)
    }
    const run: Promise<{ ok: boolean }> = c.remote ? api.machines.remote.check(key) : api.machines.runSelfTest()
    void Promise.resolve(run).then((r) => done(!!r?.ok)).catch(() => done(false))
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

  const standing = snap && (answered || !!known?.length) ? pageStanding(worstService(services), services.length, cards) : null
  const count = (n: number, word: string) => <span><b>{n}</b> {n === 1 ? word : `${word}s`}</span>
  // In Simple a service that needs the user is shown on this computer's card; the others are not shown one by one.
  const needing = services.filter((s) => serviceState(s).tone === 'needs')
  const rows = advanced || needing.length === 0 ? services : needing
  const servicesBlock = (
    <div className="svc-blk">
      {(advanced || needing.length === 0) && <div className="svc-label"><span className="svc-label-t">Services</span></div>}
      <div className="svc-tray" data-testid="services-rows">
        {rows.map((s) => {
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
              advanced={advanced}
              menuOpen={menu?.key === key}
              onMenu={(at) => openMenu(key, `${s.label} actions`, items, at)}
              onRestart={() => restart(s.id)}
              onRelaunch={() => restart(s.id, RELAUNCH_SAY)}
            />
          )
        })}
      </div>
    </div>
  )
  const drawn = cards.map((c, i) => {
    const key = helperKey(c.key)
    // v3: the state's action while it is not ok (needs you, or on its way), else Check now; then Open machine, Copy report.
    const items = helperCardMenu(c.lead ? HELPER_ACTION[c.lead].label : null, {
      lead: () => check(c, true),
      checkNow: () => check(c, false),
      openMachine: onOpenMachine ? () => { onClose(); onOpenMachine(c.remote ? c.key : null) } : null,
      copyReport: () => { void copy({ name: c.name, state: c.state.word, sessions: c.sessions, report: c.report, unreported: c.unreported }) },
    })
    const { usage, data } = figuresFor(c)
    return { c, key, items, usage, sum: cardSum(c, data), slug: slugs[i] }
  })
  // With a long list on a card, its neighbours keep their own height.
  const long = drawn.some((d) => d.usage.groups.some((g) => g.key === 'sessions' && g.rows.length - 1 > LONG_LINES))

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
        data-solo={cards.every((c) => !c.remote) ? '' : undefined}
        style={{ right }}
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
            {/* How everything stands: beside the switch in Advanced, a tray under it in Simple. */}
            <div className="svc-now">
              {standing && (
                <>
                  <StatePill state={standing.state} testId="services-standing" />
                  <span className="svc-now-f svc-meta" data-testid="services-counts">
                    {count(standing.services, 'service')}<span className="svc-sep">, </span>{count(standing.machines, 'machine')}<span className="svc-sep">, </span>{count(standing.sessions, 'session')}
                  </span>
                </>
              )}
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
            <div className="svc-cards" data-long={long ? '' : undefined}>
              {drawn.map(({ c, key, items, usage, sum, slug }) => (
                <MachineCard
                  key={c.key}
                  c={c}
                  slug={slug}
                  advanced={advanced}
                  sum={sum}
                  usage={usage}
                  busy={checking.has(c.key)}
                  menuOpen={menu?.key === key}
                  onMenu={(at) => openMenu(key, `${c.name} actions`, items, at)}
                  onAct={() => check(c, true)}
                  services={c.remote ? undefined : servicesBlock}
                  showServices={!c.remote && needing.length > 0}
                  week={!c.remote && advanced ? <WeekLine snap={snap} onCopyText={(text) => void copyText(text)} /> : undefined}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      {menu && <ItemMenu label={menu.label} items={menu.items} at={menu.at} onClose={closeMenu} testId="services-menu" />}
    </>
  )
}
