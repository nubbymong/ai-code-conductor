import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { useIsDev } from '../hooks/useIsDev'
import ThemeToggle from './ThemeToggle'
import { BrandMark } from './BrandMark'
import ConductorHealthPill from './ConductorHealthPill'
import MachineOutPart from './MachineOutPart'
import ConductorServicesPanel from './ConductorServicesPanel'
import SentinelDot, { useSentinelInUse } from './sentinel/SentinelDot'
import SentinelPanel from './sentinel/SentinelPanel'
import { useSentinelStore } from '../stores/sentinelStore'
import { WindowControls } from './WindowControls'
import { PrereleaseChip } from './PrereleaseChip'
import { usesClaude, usesCodex } from '../onboarding/provider-choice'
import { TitleStatusFeed } from './statuses/useTitleStatusFeed'
import { useTitleStatusStore, type SentinelNow } from '../stores/titleStatusStore'
import { StatusesButton } from './statuses/StatusesButton'
import { StatusFlyout, type FlyRow } from './statuses/StatusFlyout'
import { ProviderCap, ProviderLogo, ProviderParts, type ProviderSpec } from './statuses/ProviderCap'
import { STATUS_LONG_LABELS, STATUS_PART_TONE, statusIsWell, statusWord, type ComponentStatus } from './statuses/StatusPill'
import { useAnnouncer } from './statuses/useAnnouncer'
import { announcementsOf, APP_STATUS_GROUP, dotOf, groupOnBar, isPinned, partOnBar, type PartTone, type StatusGroup, type StatusPart } from '../lib/titleStatus'
import { isServicesNews, isServicesUnread, type Tone } from '../lib/services-reading'

interface Props {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  /** Shows a machine on the Machines page (its device id; null: This
   *  computer), for the Services overlay's Open machine. Absent: the overlay
   *  draws no Open machine. */
  onOpenMachine?: (did: string | null) => void
}

// Mirrors src/main/service-status.ts: a provider that is off has no reading
// (its components null, and its ...ReadAt null).
interface ServiceStatusPayload {
  fetchedAt: string
  claudeCode: ComponentStatus | null
  claudeAi: ComponentStatus | null
  api: ComponentStatus | null
  codexCli: ComponentStatus | null
  codexApi: ComponentStatus | null
  claudeReadAt: string | null
  codexReadAt: string | null
  worst: string
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000) return 'just now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  return `${hours}h ago`
}

// What a Services reading and a Sentinel dot are, as the fold counts them. A check that COULD NOT RUN (void, failed) is red, as
// the approved slide-out table says: the part slides out red, and the button's dot carries the same tone after it goes back.
// A check that has not been made yet (void, not failed: no record, or none with a time) is the grey waiting dot, as at launch.
const SERVICES_TONE: Record<Tone, PartTone> = { green: 'ok', amber: 'warn', red: 'down', grey: 'off' }
const SENTINEL_TONE = { ok: 'ok', wait: 'wait', down: 'down', warn: 'warn', off: 'off' } as const satisfies Record<string, PartTone>
const sentinelTone = (s: SentinelNow): PartTone => (s.state === 'void' ? (s.failed ? 'down' : 'wait') : SENTINEL_TONE[s.state])

/** The two closing fades of the overlays and the fly-out. */
const CLOSE_FADE_MS = 200

export default function TitleBar({ sidebarOpen, onToggleSidebar, onOpenMachine }: Props) {
  const isDev = useIsDev()
  const [serviceStatus, setServiceStatus] = useState<ServiceStatusPayload | null>(null)
  // panelOpen drives the open/closed visual state; panelMounted keeps the panel in
  // the DOM through its ~200ms closing transition before unmount (so close is animated).
  const [panelOpen, setPanelOpen] = useState(false)
  const [panelMounted, setPanelMounted] = useState(false)
  const panelCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the Statuses button's fly-out, kept
  // mounted only while it is open and through its closing fade (never at rest), and where the Services and Sentinel
  // overlays stand: under the app's group while it is on the bar, else under the button.
  const [flyOpen, setFlyOpen] = useState(false)
  const [flyMounted, setFlyMounted] = useState(false)
  const flyCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const statusButtonRef = useRef<HTMLButtonElement | null>(null)
  const flyoutId = useId()
  const overlayHost = useRef<'aicc' | 'anchor'>('aicc')
  const aiccShownNow = useRef(true)
  const servicesHeld = useRef(false)
  const sentinelHeld = useRef(false)

  // The Services part: the overlay gives focus back to it when Escape closes it, or to the machine
  // part when that is the button that opened it (2.1.3-beta.40).
  const servicesRef = useRef<HTMLButtonElement | null>(null)
  const servicesOpener = useRef<HTMLElement | null>(null)
  // Whether each part stays on the bar once its overlay has closed: pinned, or still news (set at each render, from what is
  // news now: opening Sentinel, or Services in Advanced with its row of This week drawn (#827), marks what brought its part
  // out as seen, so a part held out only by its overlay folds away as it closes; Services opened in Simple leaves the news as
  // it is). Focus given to a part that is about to fold is lost, so Escape does not give it there.
  const servicesStays = useRef(false)
  const sentinelStays = useRef(false)
  const sentinelOpener = useRef<HTMLElement | null>(null)
  // Focus given to something that is shut does nothing, and a browser drops it to the page: not to a part under an inert
  // ancestor, nor to a count that has nothing to say (an assistant's count is shut with data-off and aria-hidden, which
  // the stylesheet draws as visibility hidden, a thing jsdom does not apply).
  const usable = (el: HTMLElement | null | undefined): el is HTMLElement => (
    !!el && el.isConnected && !el.closest('[inert]') && el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('data-off')
  )
  // Where Escape gives focus back to: the button that opened Services while it is still on the page (and is not a part
  // that folds as the overlay closes), else the Services part while it stays on the bar, else the Statuses button, which
  // always is. The machine part comes and goes (its link comes back, or a second machine is lost and its key becomes the
  // folded one), and focus on a removed or folded element does nothing.
  const servicesReturn = useMemo<React.RefObject<HTMLElement | null>>(() => ({
    get current() {
      const part = servicesRef.current
      const folds = (el: HTMLElement) => el === part && !servicesStays.current
      const opener = servicesOpener.current
      if (usable(opener) && !folds(opener)) return opener
      return usable(part) && !folds(part) ? part : statusButtonRef.current
    },
  }), [])
  // 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4): Sentinel's
  // overlay opens here too, under the same group, from its part or from an
  // assistant's mark (sentinelStore.panelOpen), and kept mounted through its
  // closing fade as Services is. One of the two is open at a time.
  const sentinelOpen = useSentinelStore((s) => s.panelOpen)
  const setSentinelOpen = useSentinelStore((s) => s.setPanelOpen)
  const [sentinelMounted, setSentinelMounted] = useState(false)
  const sentinelRef = useRef<HTMLButtonElement | null>(null)
  // The same for Sentinel: the part or the assistant's count it was opened from, while it is on the page and stays; else the
  // Sentinel part while it stays on the bar; else the Statuses button (an overlay opened from the fly-out, whose copy of the
  // part is inert as soon as the fly-out closes, or from a part that folds as the overlay closes).
  const sentinelReturn = useMemo<React.RefObject<HTMLElement | null>>(() => ({
    get current() {
      const part = sentinelRef.current
      const folds = (el: HTMLElement) => el === part && !sentinelStays.current
      const opener = sentinelOpener.current
      // Opened from the fly-out (its copy of the part, or an assistant's count in its row): back to the button.
      if (opener?.closest('.st-fly')) return statusButtonRef.current
      if (usable(opener) && !folds(opener)) return opener
      return usable(part) && !folds(part) ? part : statusButtonRef.current
    },
  }), [])
  // What opened Sentinel, recorded as the press goes by (the parts and the counts say so with data-opens), before the press
  // is handled: the store opens the overlay and does not say from where.
  const noteSentinelOpener = (e: React.MouseEvent) => {
    const from = (e.target as HTMLElement | null)?.closest?.('[data-opens="sentinel"]')
    if (from) sentinelOpener.current = from as HTMLElement
  }

  const closeFlyout = (giveFocusBack: boolean) => {
    setFlyOpen(false)
    if (flyCloseTimer.current) clearTimeout(flyCloseTimer.current)
    flyCloseTimer.current = setTimeout(() => { setFlyMounted(false); flyCloseTimer.current = null }, CLOSE_FADE_MS)
    if (giveFocusBack) statusButtonRef.current?.focus()
  }
  const openFlyout = () => {
    if (flyCloseTimer.current) { clearTimeout(flyCloseTimer.current); flyCloseTimer.current = null }
    // One thing is open at a time: the fly-out and the overlays do not stand over each other.
    if (panelOpen) closePanel()
    if (sentinelOpen) setSentinelOpen(false)
    setFlyMounted(true)
    setFlyOpen(true)
  }
  const closeFlyoutNow = useRef(closeFlyout)
  closeFlyoutNow.current = closeFlyout
  const flyOpenNow = useRef(flyOpen)
  flyOpenNow.current = flyOpen

  const openPanel = () => {
    if (panelCloseTimer.current) { clearTimeout(panelCloseTimer.current); panelCloseTimer.current = null }
    setSentinelOpen(false)
    if (flyOpen) closeFlyout(false)
    overlayHost.current = aiccShownNow.current ? 'aicc' : 'anchor'
    setPanelMounted(true)
    setPanelOpen(true)
  }
  const closePanel = () => {
    setPanelOpen(false)
    panelCloseTimer.current = setTimeout(() => { setPanelMounted(false); panelCloseTimer.current = null }, CLOSE_FADE_MS)
  }
  const closeSentinel = () => setSentinelOpen(false)
  const toggleServices = (from?: HTMLElement | null) => {
    servicesOpener.current = from ?? servicesRef.current
    if (panelOpen) closePanel()
    else openPanel()
  }

  const servicesOpen = useRef(panelOpen)
  servicesOpen.current = panelOpen
  const closeServices = useRef(closePanel)
  closeServices.current = closePanel
  useEffect(() => {
    if (sentinelOpen) {
      overlayHost.current = aiccShownNow.current ? 'aicc' : 'anchor'
      setSentinelMounted(true)
      // Sentinel opening closes Services and the fly-out.
      if (servicesOpen.current) closeServices.current()
      if (flyOpenNow.current) closeFlyoutNow.current(false)
      return
    }
    const t = setTimeout(() => setSentinelMounted(false), CLOSE_FADE_MS)
    return () => clearTimeout(t)
  }, [sentinelOpen])
  useEffect(() => () => {
    if (panelCloseTimer.current) clearTimeout(panelCloseTimer.current)
    if (flyCloseTimer.current) clearTimeout(flyCloseTimer.current)
  }, [])

  useEffect(() => {
    let active = true
    // Seed from the cached payload so the pills appear immediately on mount,
    // rather than staying blank until the next 5-min poll push (the immediate
    // startup poll fires before this subscribes, behind the splash).
    window.electronAPI.serviceStatus.get().then((data: ServiceStatusPayload | null) => {
      if (active && data) setServiceStatus(data)
    })
    const unsub = window.electronAPI.serviceStatus.onUpdate((data: ServiceStatusPayload) => {
      setServiceStatus(data)
    })
    return () => { active = false; unsub() }
  }, [])

  // Each provider's pills only while it is on (rows 14 and 45), and once its
  // status page has been read. A reading taken before a provider was turned
  // off is neither shown nor counted in the tint.
  const claudeOn = useSettingsStore((s) => usesClaude(s.settings))
  const codexOn = useSettingsStore((s) => usesCodex(s.settings))
  // Sentinel's rows: the assistants in use, by the one rule its dot and
  // Settings read too.
  const sentinelInUse = useSentinelInUse()
  const claudeReadAt = claudeOn ? serviceStatus?.claudeReadAt ?? null : null
  const codexReadAt = codexOn ? serviceStatus?.codexReadAt ?? null : null
  const tooltipOf = (lines: [string, ComponentStatus | null | undefined][], readAt: string): string => [
    ...lines.flatMap(([name, c]) => (c ? [`${name}: ${STATUS_LONG_LABELS[c.status] || c.status}`] : [])),
    `Last checked ${formatRelative(readAt)}`,
  ].join(' · ')

  // The providers, as data: the fold draws any of them, and names none. Each is on only while it is, and once its status
  // page has been read; the API part is there only while it is not operational.
  // A provider's id is its harness.
  const provider = (harness: ProviderSpec['harness'], rest: Omit<ProviderSpec, 'id' | 'harness'>): ProviderSpec => ({ id: harness, harness, ...rest })
  const providers: ProviderSpec[] = [
    provider('claude', {
      label: 'Claude', glyphLabel: 'Claude Code', on: claudeOn, readAt: claudeReadAt,
      tooltip: claudeReadAt ? tooltipOf([['Claude Code', serviceStatus?.claudeCode], ['Claude.ai', serviceStatus?.claudeAi], ['API', serviceStatus?.api]], claudeReadAt) : '',
      parts: [
        { label: 'Code', name: 'Claude Code', ux: 'code', status: serviceStatus?.claudeCode?.status },
        { label: 'Claude.ai', name: 'Claude.ai', ux: 'ai', status: serviceStatus?.claudeAi?.status },
        { label: 'API', name: 'Claude API', ux: 'api', status: serviceStatus?.api?.status, onlyWhenNotWell: true },
      ],
    }),
    provider('codex', {
      label: 'Codex', glyphLabel: 'Codex', on: codexOn, readAt: codexReadAt,
      tooltip: codexReadAt ? tooltipOf([['Codex CLI', serviceStatus?.codexCli], ['Codex API', serviceStatus?.codexApi]], codexReadAt) : '',
      parts: [
        { label: 'Codex', name: 'Codex CLI', ux: 'cli', word: 'CLI', status: serviceStatus?.codexCli?.status },
        { label: 'Codex API', name: 'Codex API', ux: 'api', word: 'API', status: serviceStatus?.codexApi?.status, onlyWhenNotWell: true },
      ],
    }),
  ]

  // ── The fold (2.1.3-beta.40, lane STAT40, PR 2) ──
  // What each group says, as data (lib/titleStatus.ts): the app's own (the machines whose link is news, Services, Sentinel),
  // then each provider that is on.
  const pins = useSettingsStore((s) => s.settings.statusPins)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const services = useTitleStatusStore((s) => s.services)
  const machines = useTitleStatusStore((s) => s.machines)
  const sentinelNow = useTitleStatusStore((s) => s.sentinel)
  const servicesPart: StatusPart = {
    id: 'services',
    // Grey until Services has been read: the button is green only for "read and well".
    tone: isServicesUnread(services.reading) ? 'wait' : SERVICES_TONE[services.reading.tone],
    news: isServicesNews(services.reading),
    word: services.reading.word,
    say: `Services ${services.reading.word}`,
  }
  const sentinelPart: StatusPart = {
    id: 'sentinel',
    tone: sentinelTone(sentinelNow),
    news: sentinelNow.news.length > 0,
    word: sentinelNow.tip.replace(/^Sentinel: /, ''),
    say: `Sentinel ${sentinelNow.tip.replace(/^Sentinel: /, '')}`,
    key: `sentinel|${sentinelNow.news.join(',')}`,
  }
  const groups: StatusGroup[] = [
    {
      id: APP_STATUS_GROUP,
      label: 'AI Code Conductor',
      on: true,
      parts: [
        ...machines.map((m): StatusPart => ({
          id: `machine:${m.key}`, tone: m.state === 'unreachable' ? 'down' : 'warn', news: true, word: m.word, say: `${m.name} ${m.word}`, key: `machine:${m.key}|${m.state}`,
        })),
        servicesPart,
        sentinelPart,
      ],
    },
    ...providers.map((p): StatusGroup => ({
      id: p.id,
      label: p.label,
      // A provider that is on has its row and its pin before its status page has been read; the bar waits for the read.
      on: p.on,
      parts: p.parts.map((part): StatusPart => {
        const well = statusIsWell(part.status)
        return {
          id: `${p.id}:${part.label}`,
          // Not read yet: it says nothing, either way (no dot to count).
          tone: p.readAt === null ? 'off' : well ? 'ok' : STATUS_PART_TONE[part.status as string] ?? 'warn',
          news: !well,
          word: statusWord(part.status),
          say: `${part.name} ${statusWord(part.status)}`,
        }
      }),
    })),
  ]
  const [aicc, ...providerGroups] = groups
  const dot = dotOf(groups, pins)
  const said = useAnnouncer(announcementsOf(groups))
  // Where the app's group stands: on the bar while it is pinned or has news, and while an overlay that stands under it is
  // open (it does not slide out from under its own panel).
  const aiccShown = groupOnBar(aicc, pins) || (overlayHost.current === 'aicc' && (panelMounted || sentinelMounted))
  aiccShownNow.current = aiccShown
  // A part that slid out for news and was pressed stays out while the overlay it opened is open: opening Sentinel, or Services in
  // Advanced with its row of This week drawn (#827), marks what brought it out as seen, so the news is gone as the overlay opens,
  // and the part must not shut from under it (it is the button that closes it; Services opened in Simple leaves the news as it
  // is). Whether it was out is what it was while the overlay was closed; it goes back when it closes.
  const servicesNewsOut = partOnBar(aicc, servicesPart, pins)
  const sentinelNewsOut = partOnBar(aicc, sentinelPart, pins)
  if (!panelOpen) servicesHeld.current = servicesNewsOut
  if (!sentinelOpen) sentinelHeld.current = sentinelNewsOut
  const servicesOnBar = servicesNewsOut || (panelOpen && servicesHeld.current)
  const sentinelOnBar = sentinelNewsOut || (sentinelOpen && sentinelHeld.current)
  servicesStays.current = servicesNewsOut
  sentinelStays.current = sentinelNewsOut
  const togglePin = (id: string) => { void updateSettings?.({ statusPins: { ...(pins ?? {}), [id]: !isPinned(pins, id) } }) }

  const overlays = (
    <>
      {panelMounted && <ConductorServicesPanel open={panelOpen} onClose={closePanel} onOpenMachine={onOpenMachine} returnFocusTo={servicesReturn} />}
      {sentinelMounted && <SentinelPanel open={sentinelOpen} onClose={closeSentinel} returnFocusTo={sentinelReturn} inUse={sentinelInUse} />}
    </>
  )
  const aiccHostsOverlays = overlayHost.current === 'aicc'

  // The fly-out: a row for each group that is on, its parts as they are inside (those on the bar are shut in their place).
  const flyRows: FlyRow[] = groups.filter((g) => g.on).map((g) => {
    const provider = providers.find((p) => p.id === g.id)
    if (provider) {
      return {
        id: g.id,
        label: g.label,
        pinned: isPinned(pins, g.id),
        title: provider.tooltip || undefined,
        // Sentinel's count is in the row while the group is inside; on the bar while it is out (each in one place).
        logo: <ProviderLogo spec={provider} markTestId={`status-${g.id}-sentinel`} markShut={groupOnBar(g, pins)} testId={`status-${g.id}-logo`} />,
        parts: <ProviderParts spec={provider} inFlyout onBar={(label) => partOnBar(g, g.parts.find((p) => p.id === `${g.id}:${label}`) ?? { id: '', tone: 'ok', news: false, word: null }, pins)} />,
      }
    }
    return {
      id: g.id,
      label: g.label,
      pinned: isPinned(pins, g.id),
      logo: (
        <span className="cap-logo" data-brand="aicc" aria-hidden data-testid="status-aicc-logo">
          <BrandMark />
        </span>
      ),
      parts: (
        <>
          <ConductorHealthPill flyout open={panelOpen} onOpen={() => toggleServices(statusButtonRef.current)} gone={servicesOnBar} />
          {/* Red for a check that could not run for as long as it stands, as the button's dot counts it. */}
          <SentinelDot flyout gone={sentinelOnBar} red={sentinelNow.failed} />
        </>
      ),
    }
  })

  // macOS keeps its native traffic lights (main window uses
  // titleBarStyle:'hiddenInset'): left-pad the bar so our controls clear them,
  // and WindowControls draws no minimize/maximize/close cluster there.
  const isMac = window.electronPlatform === 'darwin'

  return (
    <div
      className="titlebar-drag flex items-center h-10 px-3 shrink-0 relative"
      style={{
        ...(isMac ? { paddingLeft: 84 } : {}),
        // One surface in every state (2.1.3-beta.33, lane V3; the approved
        // mockup v8 draws no tint of the bar, an outage included): a status
        // page that is not well is said by its own part, tinted, with its
        // word (the API part eases in for it).
        background: 'var(--surface-panel)',
        color: 'var(--text-on-chrome)',
        // DEV instance accent: an unmistakable amber underline so a dev window is
        // obvious next to a prod window.
        ...(isDev ? { boxShadow: 'inset 0 -2px 0 var(--status-warning)' } : {}),
      }}
    >
      {/* What the Services part reads (components/statuses/useTitleStatusFeed.ts): subscriptions, the helper
          cards' one interval, the timers. It draws nothing. */}
      <TitleStatusFeed servicesOpen={panelOpen} />
      <div className="titlebar-no-drag flex items-center gap-1 mr-3">
        <button
          onClick={onToggleSidebar}
          className="p-1.5 rounded hover:bg-surface0 text-overlay1 hover:text-text transition-colors focus-ring"
          title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <rect x="1" y="2" width="14" height="12" rx="1" stroke="currentColor" strokeWidth="1.2" />
            <line x1="5.5" y1="2" x2="5.5" y2="14" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
      </div>

      <div className="flex-1 text-center text-xs text-overlay1 font-medium flex items-center justify-center gap-0">
        {/* Brand mark, beside the name it belongs to rather than stranded at the
            far edge with the sidebar toggle between them — the two read as one
            lockup. Still INSIDE the drag region (this container never opts out
            with titlebar-no-drag), so the window is still draggable by it
            rather than presenting a dead click target. aria-hidden lives on the
            svg itself: the window title already names the app. */}
        <BrandMark className="w-[18px] h-[18px] shrink-0 mr-2 opacity-95" />
        <span>AI Code Conductor</span>
        {isDev && (
          <span
            className="ml-2 px-1.5 py-px rounded-full text-[10px] font-bold align-middle tracking-wide"
            style={{ color: 'var(--color-crust, #11111b)', background: 'var(--status-warning)' }}
            title="Development build — isolated data dir, separate ports"
          >
            DEV
          </span>
        )}
        <PrereleaseChip className="ml-2" />
      </div>

      {/* One uniform gap between every group (the app's, Claude's, Codex's,
          then the Statuses button and the theme): the container gap is the
          ONLY spacing — no per-chip margins, which produced alternating
          4px/12px gaps. Every group is one capsule of one height, baseline
          and font (styles.css .cap), as the approved mockup v8 draws the
          title bar. A group that is folded away is shut in its place and
          takes back its gap (styles.css the fold). */}
      <div className="titlebar-no-drag flex items-center gap-2" data-testid="status-bar" data-ux-id="status-bar" onClickCapture={noteSentinelOpener}>
        {/* 2.1.3-beta.33 (lane V3; the owner, 2026-12-09: "We can join it
            with sentintel and tag the AICC logo on it like you ahve done with
            claude"; the approved mockup v8): the app's own group, its logo,
            then Services (it opens the Services overlay) and Sentinel. The
            overlay stands under the group, right-aligned to it, outside the
            capsule (which clips); under the Statuses button instead while the
            group is not on the bar (2.1.3-beta.40). */}
        <div className="cap-slot relative flex items-center">
          <span
            className="cap cap-aicc"
            role="group"
            aria-label="AI Code Conductor"
            data-testid="status-group-aicc"
            data-ux-id="status-bar-aicc"
            data-gone={aiccShown ? undefined : ''}
            aria-hidden={aiccShown ? undefined : true}
            inert={aiccShown ? undefined : true}
          >
            <span className="cap-logo" data-brand="aicc" aria-hidden data-testid="status-group-aicc-logo" data-ux-id="status-bar-aicc-logo">
              <BrandMark />
            </span>
            <MachineOutPart onOpenServices={toggleServices} servicesOpen={panelOpen} />
            <ConductorHealthPill open={panelOpen} onOpen={() => toggleServices()} buttonRef={servicesRef} gone={!servicesOnBar} />
            {/* Red only on a bar that is folded (the part slid out for it); a pinned bar draws what it always drew. */}
            <SentinelDot buttonRef={sentinelRef} gone={!sentinelOnBar} red={sentinelNow.failed && !isPinned(pins, aicc.id)} />
          </span>
          {aiccHostsOverlays && overlays}
        </div>
        {/* Each provider's service status, while it is on: one cap, its logo and its parts (Claude Code + Claude.ai, or the
            CLI), with the API in the tooltip and as a part of its own only when it is not operational (shut in its place
            otherwise, so it eases in and out). Folded away unless it is pinned or a part of it is news. */}
        {providerGroups.map((g) => {
          const provider = providers.find((p) => p.id === g.id)!
          // On the bar once it is on and its status page has been read (the fly-out has its row before).
          if (!g.on || provider.readAt === null) return null
          return (
            <ProviderCap
              key={g.id}
              spec={provider}
              gone={!groupOnBar(g, pins)}
              onBar={(label) => partOnBar(g, g.parts.find((p) => p.id === `${g.id}:${label}`) ?? { id: '', tone: 'ok', news: false, word: null }, pins)}
            />
          )
        })}
        {/* The Statuses button (2.1.3-beta.40): what is folded away is one press from here. */}
        <div className="st-anchor relative flex items-center" data-testid="status-anchor" data-ux-id="status-anchor">
          <StatusesButton
            dot={dot}
            open={flyOpen}
            flyoutId={flyoutId}
            buttonRef={statusButtonRef}
            onToggle={() => (flyOpen ? closeFlyout(false) : openFlyout())}
            onEscape={() => closeFlyout(true)}
            onLeave={(next) => { if (!(next && document.getElementById(flyoutId)?.contains(next))) closeFlyout(false) }}
          />
          {flyMounted && (
            <StatusFlyout id={flyoutId} open={flyOpen} rows={flyRows} onTogglePin={togglePin} onClose={closeFlyout} buttonRef={statusButtonRef} />
          )}
          {!aiccHostsOverlays && overlays}
        </div>
        <ThemeToggle />
        {/* The window's own minimize, maximize and close (none on macOS, which
            keeps its native traffic lights). */}
        <WindowControls />
      </div>
      {/* What the bar says when it changes (2.1.3-beta.40): each incident once, politely, never a toast. */}
      <div role="status" aria-live="polite" className="sr-only" data-testid="status-live"><span key={said.n}>{said.text}</span></div>
    </div>
  )
}
