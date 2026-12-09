import React, { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { useIsDev } from '../hooks/useIsDev'
import ThemeToggle from './ThemeToggle'
import { BrandMark } from './BrandMark'
import ConductorHealthPill from './ConductorHealthPill'
import ConductorServicesPanel from './ConductorServicesPanel'
import SentinelDot from './sentinel/SentinelDot'
import { WindowControls } from './WindowControls'
import { PrereleaseChip } from './PrereleaseChip'
import { usesClaude, usesCodex } from '../onboarding/provider-choice'
import { CardGlyph } from './sidebar/Badges'
import { CapWord } from './ui/Cap'

interface Props {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  /** Shows a machine on the Machines page (its device id; null: This
   *  computer), for the Services overlay's Open machine. Absent: the overlay
   *  draws no Open machine. */
  onOpenMachine?: (did: string | null) => void
}

interface ComponentStatus {
  id: string
  label: string
  status: string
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

const SEVERITY: Record<string, number> = {
  operational: 0,
  under_maintenance: 1,
  degraded_performance: 2,
  partial_outage: 3,
  major_outage: 4,
}

/** The highest-severity status among the pills shown. */
function worstOf(statuses: (string | undefined)[]): string {
  let worst = 'operational'
  for (const s of statuses) if (s && (SEVERITY[s] ?? 0) > (SEVERITY[worst] ?? 0)) worst = s
  return worst
}

const STATUS_COLORS: Record<string, string> = {
  operational: 'bg-green',
  under_maintenance: 'bg-blue',
  degraded_performance: 'bg-yellow',
  partial_outage: 'bg-peach',
  major_outage: 'bg-red',
}

/** planning #567 (mockup v7): a part that is not operational is tinted in
 *  its tone and says its word in it (styles.css .cap-part[data-tone]). */
const STATUS_TONES: Record<string, string> = {
  under_maintenance: 'info',
  degraded_performance: 'warn',
  partial_outage: 'partial',
  major_outage: 'down',
}

const STATUS_LABELS: Record<string, string> = {
  operational: 'OK',
  under_maintenance: 'Maint.',
  degraded_performance: 'Degraded',
  partial_outage: 'Partial',
  major_outage: 'Outage',
}

const STATUS_LONG_LABELS: Record<string, string> = {
  operational: 'Operational',
  under_maintenance: 'Under Maintenance',
  degraded_performance: 'Degraded Performance',
  partial_outage: 'Partial Outage',
  major_outage: 'Major Outage',
}

// The bar's degraded-state tint. Each is a full CSS colour VALUE — a token
// reference, never a bare hex — because it goes into color-mix() below. It used
// to be hex with an alpha suffix appended (`${hex}18`); when the hex became a
// var() token that suffix made the whole background declaration invalid, and
// the bar silently fell to transparent for every non-green status from June
// until #275. partial_outage takes the same warm peach as its chip dot rather
// than the brand blue it had drifted to.
const STATUS_GRADIENT_COLORS: Record<string, string> = {
  degraded_performance: 'var(--status-warning)',
  partial_outage: 'var(--color-peach)',
  major_outage: 'var(--status-danger)',
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000) return 'just now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  return `${hours}h ago`
}

interface StatusPillProps {
  /** The part's name in its tooltip and test id ("Code", "Claude.ai"). */
  label: string
  /** What the part says, when it is not its name: the logo beside it says
   *  whose it is (the Codex CLI's part says "CLI"). */
  word?: string
  status: string | undefined
  /** A part that is there only while it is not operational (an API): shut
   *  in its place while it is, and eased open when it is not (the approved
   *  mockup v8's API part, .jg-part[data-gone]). */
  onlyWhenNotWell?: boolean
}

/**
 * One part of a provider's cap (planning #567, the approved sidebar mockup
 * v7's title bar): a dot in its status's colour and its word. While it is
 * not operational it is tinted in its tone and says how (styles.css .cap);
 * the word eases in and out (CapWord).
 */
function StatusPill({ label, word = label, status, onlyWhenNotWell = false }: StatusPillProps) {
  const dot = status ? STATUS_COLORS[status] || 'bg-overlay0' : 'bg-overlay0'
  const say = status ? STATUS_LONG_LABELS[status] || status : 'status unknown'
  const well = !status || status === 'operational'
  const gone = onlyWhenNotWell && well
  return (
    <span
      className="cap-part"
      data-tone={status ? STATUS_TONES[status] : undefined}
      data-gone={gone ? '' : undefined}
      aria-hidden={gone || undefined}
      title={`${label}: ${say}`}
      data-testid={`status-pill-${label}`}
    >
      <span className={`cap-dot ${dot}`} />
      <span>{word}</span>
      <CapWord word={well ? null : STATUS_LABELS[status] || status} />
    </span>
  )
}

export default function TitleBar({ sidebarOpen, onToggleSidebar, onOpenMachine }: Props) {
  const isDev = useIsDev()
  const [serviceStatus, setServiceStatus] = useState<ServiceStatusPayload | null>(null)
  // panelOpen drives the open/closed visual state; panelMounted keeps the panel in
  // the DOM through its ~200ms closing transition before unmount (so close is animated).
  const [panelOpen, setPanelOpen] = useState(false)
  const [panelMounted, setPanelMounted] = useState(false)
  const panelCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The Services part: the overlay gives focus back to it when Escape closes it.
  const servicesRef = useRef<HTMLButtonElement | null>(null)

  const openPanel = () => {
    if (panelCloseTimer.current) { clearTimeout(panelCloseTimer.current); panelCloseTimer.current = null }
    setPanelMounted(true)
    setPanelOpen(true)
  }
  const closePanel = () => {
    setPanelOpen(false)
    panelCloseTimer.current = setTimeout(() => { setPanelMounted(false); panelCloseTimer.current = null }, 200)
  }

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
  const claudeReadAt = claudeOn ? serviceStatus?.claudeReadAt ?? null : null
  const codexReadAt = codexOn ? serviceStatus?.codexReadAt ?? null : null
  const claudeShown = [serviceStatus?.claudeCode, serviceStatus?.claudeAi, serviceStatus?.api]
  const codexShown = [serviceStatus?.codexCli, serviceStatus?.codexApi]
  const worst = worstOf([...(claudeReadAt ? claudeShown : []), ...(codexReadAt ? codexShown : [])].map((c) => c?.status))
  const gradientColor = STATUS_GRADIENT_COLORS[worst]
  const apiStatus = serviceStatus?.api?.status
  const codexApiStatus = serviceStatus?.codexApi?.status
  const tooltipOf = (lines: [string, ComponentStatus | null | undefined][], readAt: string): string => [
    ...lines.flatMap(([name, c]) => (c ? [`${name}: ${STATUS_LONG_LABELS[c.status] || c.status}`] : [])),
    `Last checked ${formatRelative(readAt)}`,
  ].join(' · ')
  const claudeTooltip = claudeReadAt ? tooltipOf([['Claude Code', serviceStatus?.claudeCode], ['Claude.ai', serviceStatus?.claudeAi], ['API', serviceStatus?.api]], claudeReadAt) : ''
  const codexTooltip = codexReadAt ? tooltipOf([['Codex CLI', serviceStatus?.codexCli], ['Codex API', serviceStatus?.codexApi]], codexReadAt) : ''

  // macOS keeps its native traffic lights (main window uses
  // titleBarStyle:'hiddenInset'): left-pad the bar so our controls clear them,
  // and WindowControls draws no minimize/maximize/close cluster there.
  const isMac = window.electronPlatform === 'darwin'

  return (
    <div
      className="titlebar-drag flex items-center h-10 px-3 shrink-0 relative"
      style={{
        ...(isMac ? { paddingLeft: 84 } : {}),
        ...(gradientColor ? {
          background: `linear-gradient(90deg, var(--surface-panel) 0%, color-mix(in srgb, ${gradientColor} 9%, var(--surface-panel)) 30%, color-mix(in srgb, ${gradientColor} 15%, var(--surface-panel)) 50%, color-mix(in srgb, ${gradientColor} 9%, var(--surface-panel)) 70%, var(--surface-panel) 100%)`,
          color: 'var(--text-on-chrome)',
        } : {
          background: 'var(--surface-panel)',
          color: 'var(--text-on-chrome)',
        }),
        // DEV instance accent: an unmistakable amber underline so a dev window is
        // obvious next to a prod window. Composes with the status gradient above.
        ...(isDev ? { boxShadow: 'inset 0 -2px 0 var(--status-warning)' } : {}),
      }}
    >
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
          then the theme): the container gap is the ONLY spacing — no
          per-chip margins, which produced alternating 4px/12px gaps. Every
          group is one capsule of one height, baseline and font (styles.css
          .cap), as the approved mockup v8 draws the title bar. */}
      <div className="titlebar-no-drag flex items-center gap-2">
        {/* 2.1.3-beta.33 (lane V3; the owner, 2026-12-09: "We can join it
            with sentintel and tag the AICC logo on it like you ahve done with
            claude"; the approved mockup v8): the app's own group, its logo,
            then Services (it opens the Services overlay) and Sentinel. The
            overlay stands under the group, right-aligned to it, outside the
            capsule (which clips). */}
        <div className="relative flex items-center">
          <span className="cap" role="group" aria-label="AI Code Conductor" data-testid="status-group-aicc">
            <span className="cap-logo" data-brand="aicc" aria-hidden data-testid="status-group-aicc-logo">
              <BrandMark />
            </span>
            <ConductorHealthPill open={panelOpen} onOpen={() => (panelOpen ? closePanel() : openPanel())} buttonRef={servicesRef} />
            <SentinelDot />
          </span>
          {panelMounted && <ConductorServicesPanel open={panelOpen} onClose={closePanel} onOpenMachine={onOpenMachine} returnFocusTo={servicesRef} />}
        </div>
        {/* Claude service status, while Claude Code is on: one cap, its
            logo and two parts (Claude Code + Claude.ai), with the API in the
            tooltip and as a part of its own only when it is not operational
            (shut in its place otherwise, so it eases in and out). */}
        {claudeReadAt && (
          <span className="cap" role="group" aria-label="Claude" title={claudeTooltip} data-testid="status-group-claude">
            {/* Its logo, in the harness colour (styles.css [data-harness]). */}
            <span className="cap-logo" data-harness="claude" role="img" aria-label="Claude Code" title="Claude Code">
              <CardGlyph name="h-claude" />
            </span>
            <StatusPill label="Code" status={serviceStatus?.claudeCode?.status} />
            <StatusPill label="Claude.ai" status={serviceStatus?.claudeAi?.status} />
            <StatusPill label="API" status={apiStatus} onlyWhenNotWell />
          </span>
        )}
        {/* Codex service status from OpenAI's page, while Codex is on: one
            pill (the Codex CLI), with the Codex API in the tooltip and as its
            own pill only when it is not operational, as Claude's API is. */}
        {codexReadAt && (
          <span className="cap" role="group" aria-label="Codex" title={codexTooltip} data-testid="status-group-codex">
            <span className="cap-logo" data-harness="codex" role="img" aria-label="Codex" title="Codex">
              <CardGlyph name="h-codex" />
            </span>
            <StatusPill label="Codex" word="CLI" status={serviceStatus?.codexCli?.status} />
            <StatusPill label="Codex API" word="API" status={codexApiStatus} onlyWhenNotWell />
          </span>
        )}
        <ThemeToggle />
        {/* The window's own minimize, maximize and close (none on macOS, which
            keeps its native traffic lights). */}
        <WindowControls />
      </div>
    </div>
  )
}
