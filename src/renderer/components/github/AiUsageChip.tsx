import React, { useCallback, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useGitHubStore } from '../../stores/githubStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { AI_USAGE_NAME, AI_USAGE_NAME_WORDS, selectAiChip, selectUsagePool, formatCredits } from '../../lib/ai-usage-format'
import {
  STRIP_CHIP_CLASS,
  STRIP_CHIP_BUTTON_CLASS,
  STRIP_CHIP_LABEL_CLASS,
  STRIP_CHIP_NAME_WRAP_CLASS,
  STRIP_CHIP_NAME_CLASS,
  STRIP_CHIP_LINE_CLASS,
  STRIP_PIECES_CLASS,
  STRIP_FIGURES_HOLD_CLASS,
  STRIP_CHIP_FIGURE_CLASS,
  STRIP_CHIP_BAR_WRAP_CLASS,
  STRIP_CHIP_BAR_CLASS,
} from '../session-strip-layout'
import { formatResetTime } from '../../utils/terminalFormatting'
import AiUsagePopover from '../AiUsagePopover'
import { PortalOnScreen } from '../../stores/paneOcclusionStore'

// U+26A0 WARNING SIGN. No \u{...} escapes in JSX (esbuild). Rendered via
// String.fromCodePoint and interpolated into the label.
const WARN_GLYPH = String.fromCodePoint(0x26a0)

/** The popover's width in rem: AiUsagePopover's `w-80`. */
const POPOVER_WIDTH_REM = 20

// Per-model + totals tooltip for the AI-usage chip. Plain text (title attr) so
// it works without a portal. When a plan cycle is set, the cycle's included-
// credit total leads (it's the headline number), then the whole-month per-model
// breakdown, then covered/billed totals and the fetch time.
function buildAiTooltip(
  report: import('../../../shared/github-types').AiUsageReport,
  cycle?: import('../../../shared/github-types').CycleCredits | null,
): string {
  const lines: string[] = []
  if (cycle) {
    lines.push(`Included credits used since ${cycle.since}: ${formatCredits(cycle.creditsUsed)}`)
    if (cycle.billedUsd > 0) lines.push(`Additional usage this cycle: $${cycle.billedUsd.toFixed(2)}`)
    lines.push('') // blank separator before the whole-month breakdown
    lines.push('This month, by model:')
  }
  for (const it of report.items) {
    const name = it.model || it.sku || it.product || 'usage'
    lines.push(
      `${name}: ${formatCredits(it.grossQuantity)} credits, covered $${it.coveredAmount.toFixed(2)}, billed $${it.billedAmount.toFixed(2)}`,
    )
  }
  lines.push(`Covered total: $${report.totals.coveredAmount.toFixed(2)}`)
  lines.push(`Billed total: $${report.totals.billedAmount.toFixed(2)}`)
  lines.push(`as of ${formatResetTime(new Date(report.fetchedAt).toISOString())}`)
  return lines.join('\n')
}

// Placeholder-chip tooltip copy, varied by why there is no report yet. Keeps
// the enabled-but-empty chip honest instead of always blaming the token scope.
function placeholderTooltip(status: import('../../../shared/github-types').AiUsageStatus): string {
  switch (status) {
    case 'no-auth':
      return 'Connect a GitHub account first, then this meter reads your billed AI-credit usage. Click for details.'
    case 'error':
      return "Couldn't reach GitHub for your AI-credit usage. It will retry. Click for details."
    case 'scope-missing':
      return 'No usage data yet. The GitHub token needs the user scope (classic) or the Plan: read permission (fine-grained). Click for details.'
    default:
      return 'Loading your AI-credit usage from GitHub. Click for details.'
  }
}

/**
 * The name before its figure, a word a piece, each whole or not at all: the name
 * gives way first in a tight strip (session-strip-layout.ts). The line before
 * the meter is drawn with the first word.
 */
function NameAndFigure({ figure }: { figure: string }) {
  return (
    <span className={STRIP_CHIP_LABEL_CLASS}>
      <span className={STRIP_CHIP_NAME_WRAP_CLASS}>
        <span className={STRIP_PIECES_CLASS} data-chip-name>
          <span className={STRIP_FIGURES_HOLD_CLASS} aria-hidden="true" />
          {AI_USAGE_NAME_WORDS.map((word, i) => (
            <span key={word} className={STRIP_CHIP_NAME_CLASS}>
              {i === 0 && <span data-copilot-line aria-hidden="true" className={STRIP_CHIP_LINE_CLASS} style={{ background: 'var(--border-subtle)' }} />}
              {`${word} `}
            </span>
          ))}
        </span>
      </span>
      <span className={STRIP_CHIP_FIGURE_CLASS}>{figure}</span>
    </span>
  )
}

// Shared compact AI-usage chip. Mirrors github.com's AI-usage card idiom
// ("GitHub Copilot X / Y" + billed budget) condensed to fit a strip. Rendered in the
// per-session status strip, with the strip's classes: where the strip is short of
// room the name goes first and the figure, bar and warning mark stay
// (session-strip-layout.ts). Shown only when the meter is enabled. Clicking it
// toggles the unified usage popover.
//
// No-report states render a placeholder so an enabled meter never fails
// silently (review nit on cd96a71):
//   - needs-auth (scope-missing / no-auth) -> actionable warning chip:
//       "GitHub Copilot {warn} Fix auth"
//   - loading / error -> muted "GitHub Copilot" placeholder
function AiUsageChip({ onOpenSettings }: { onOpenSettings?: (tab?: 'github' | 'statusline') => void }) {
  const enabled = useSettingsStore((s) => s.settings.githubAiUsageEnabled)
  const aiUsage = useGitHubStore((s) => s.aiUsage)
  const aiUsageStatus = useGitHubStore((s) => s.aiUsageStatus)
  const aiUsageCycle = useGitHubStore((s) => s.aiUsageCycle)
  const cap = useSettingsStore((s) => s.settings.copilotIncludedCredits)
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ right: number; bottom: number } | null>(null)
  const chipRef = useRef<HTMLButtonElement>(null)

  // P3.16 final-head VM finding D2: the chip sits in the status strip's
  // telemetry zone at the bottom of the window, one line high and clipping what
  // does not fit on it (STRIP_TELEMETRY_CLASS), so the popover is portalled
  // onto document.body and fixed off the chip's on-screen rect,
  // opening upward (IdentityOverflow's formula, right-aligned to the chip).
  // Outside the strip it is clipped by nothing, and the strip's region zoom
  // (the Status bars scale) does not scale its offsets. Fixer 8b: `right` is
  // clamped so the popover (20rem at the root font size the global UI scale
  // sets) stays 8px inside the window's left edge, as IdentityOverflow clamps.
  const togglePopover = () => {
    if (popoverOpen) {
      setPopoverOpen(false)
      return
    }
    const r = chipRef.current?.getBoundingClientRect()
    const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const maxRight = window.innerWidth - POPOVER_WIDTH_REM * remPx - 8
    setAnchor(r ? {
      right: Math.max(8, Math.min(window.innerWidth - r.right, maxRight)),
      bottom: Math.max(8, window.innerHeight - r.top + 6),
    } : null)
    setPopoverOpen(true)
  }
  // Fixer 8b (IdentityOverflow's keyboard handling): Escape hands focus back
  // to the chip; an outside click leaves it where the click put it.
  const closePopover = useCallback((refocus?: boolean) => {
    setPopoverOpen(false)
    if (refocus) chipRef.current?.focus()
  }, [])
  // Fixer 8b: a Settings link closes the popover first. The sessions view
  // stays mounted, hidden, under Settings, and the portalled popover would
  // otherwise float over the Settings page.
  const openSettings = useCallback((tab?: 'github' | 'statusline') => {
    setPopoverOpen(false)
    onOpenSettings?.(tab)
  }, [onOpenSettings])

  // Feature off = invisible.
  if (!enabled) return null

  // Prefer the cycle-scoped figure (matches GitHub's billing card) when present;
  // selectAiChip falls back to the whole-month report when no cycle is set.
  const chip = aiUsage ? selectAiChip(aiUsage, cap, aiUsageCycle) : null
  // Pool drives the inline progress bar (cap percentage + over flag).
  const pool = aiUsage ? selectUsagePool(aiUsage, cap, aiUsageCycle) : null
  // No report + a token/auth problem -> the placeholder is actionable, so it
  // adopts the warning treatment and reads "Fix auth". Loading/error stay muted.
  const needsAuth = !chip && (aiUsageStatus === 'scope-missing' || aiUsageStatus === 'no-auth')
  const warning = chip ? chip.tone === 'warning' : needsAuth
  const color = warning ? 'var(--status-warning)' : 'var(--text-muted)'

  let content: React.ReactNode
  let ariaLabel: string
  if (chip) {
    // The credit count leads; when a cap is set a slim inline progress bar trails
    // it, mirroring the status line's RateLimitBar / context-bar idiom so the
    // GitHub Copilot meter reads as one family with the other meters. The over-allowance
    // glyph follows the bar (rendered via String.fromCodePoint -- never a \u{...}
    // escape in JSX). The data layer stays ASCII-clean: glyph + bar live here.
    content = (
      <>
        <NameAndFigure figure={chip.figure} />
        {pool?.capSet && (
          <span className={STRIP_CHIP_BAR_WRAP_CLASS}>
            <span
              data-copilot-bar
              role="progressbar"
              aria-valuenow={Math.round(pool.pct)}
              aria-valuemin={0}
              aria-valuemax={100}
              className={STRIP_CHIP_BAR_CLASS}
              style={{ height: '6px', background: 'var(--surface-overlay)' }}
            >
              <span
                className="block h-full rounded-sm transition-[width] duration-300 ease-out"
                style={{
                  width: `${pool.pct}%`,
                  background: pool.over ? 'var(--status-warning)' : 'var(--status-success)',
                }}
              />
            </span>
          </span>
        )}
        {chip.tone === 'warning' && <span aria-hidden>{WARN_GLYPH}</span>}
      </>
    )
    ariaLabel = chip.ariaLabel
  } else if (needsAuth) {
    content = <NameAndFigure figure={`${WARN_GLYPH} Fix auth`} />
    ariaLabel = `${AI_USAGE_NAME} usage: re-authentication needed`
  } else {
    content = AI_USAGE_NAME
    ariaLabel = `${AI_USAGE_NAME} usage: no data yet`
  }

  return (
    <span className={STRIP_CHIP_CLASS}>
      <button
        ref={chipRef}
        type="button"
        data-ai-usage-chip
        data-testid="ai-usage-chip"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={popoverOpen}
        title={`${AI_USAGE_NAME}\n${chip ? buildAiTooltip(aiUsage!, aiUsageCycle) : placeholderTooltip(aiUsageStatus)}`}
        onClick={togglePopover}
        className={STRIP_CHIP_BUTTON_CLASS}
        style={{
          color,
          opacity: chip ? 1 : warning ? 1 : 0.6,
          border: `1px solid ${warning ? 'color-mix(in srgb, var(--status-warning) 50%, transparent)' : 'var(--border-subtle)'}`,
          background: warning ? 'color-mix(in srgb, var(--status-warning) 12%, transparent)' : 'transparent',
        }}
      >
        {content}
      </button>
      {/* PortalOnScreen: on document.body the popover stays on screen when
          the session area is hidden, so its hold stays with it. */}
      {createPortal(
        <PortalOnScreen>
          <AiUsagePopover
            open={popoverOpen}
            anchor={anchor}
            onClose={closePopover}
            onOpenSettings={openSettings}
          />
        </PortalOnScreen>,
        document.body,
      )}
    </span>
  )
}

export default AiUsageChip
