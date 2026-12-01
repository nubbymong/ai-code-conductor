import { useSettingsStore } from '../stores/settingsStore'

// Baked at build time by electron-vite's `define`; absent under vitest unless a
// test sets it, hence the typeof guard in prereleaseChipLabel.
declare const __APP_VERSION__: string

/** The chip's label, tracking the RUNNING build: an -rc.N build reads "RC";
 *  anything else on the beta channel keeps "Beta". */
function prereleaseChipLabel(): string {
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.includes('-rc')) return 'RC'
  return 'Beta'
}

/**
 * The Beta (or RC) chip beside the app's name. The title bar shows it, and so
 * does the first-run walkthrough's own top bar, which covers the title bar
 * (aicc_planning#472): one component, so the two cannot drift apart.
 *
 * Shown only while the update channel in effect is beta. The settings store
 * holds that channel: it applies effectiveUpdateChannel when settings load
 * (aicc_planning#469), so a beta or rc build with no saved choice shows the
 * chip from the first screen, and a chosen "Stable only" shows none.
 *
 * Its fill is the brand colour mixed over an opaque --surface-panel, not over
 * whatever is beneath it, as the attention pill does (ui/StatusPill). While a
 * service is degraded the title bar tints its middle, where the chip sits,
 * with amber, peach or red, and over that tint a see-through wash measured
 * 3.6:1. Mixed over the panel it clears 4.5:1 on every surface it is drawn on,
 * pinned in tests/unit/renderer/token-contrast.test.ts.
 */
export function PrereleaseChip({ className }: { className?: string }) {
  const onBeta = useSettingsStore((s) => s.settings.updateChannel) === 'beta'
  if (!onBeta) return null
  return (
    <span
      className={`px-1.5 py-px rounded-full text-[10px] font-semibold align-middle${className ? ` ${className}` : ''}`}
      style={{ color: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 16%, var(--surface-panel))' }}
      data-testid="prerelease-chip"
    >
      {prereleaseChipLabel()}
    </span>
  )
}
