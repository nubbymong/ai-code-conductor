import React from 'react'
import { useSentinelStore } from '../../stores/sentinelStore'
import { useSettingsStore, type AppSettings } from '../../stores/settingsStore'
import { isSentinelEnabled } from '../../../shared/sentinel-enabled'
import { SENTINEL_PROVIDERS, isSentinelProvider, type SentinelProvider } from '../../../shared/sentinel-types'
import { sentinelDot } from '../../../shared/sentinel-result'
import { usesClaude, usesCodex } from '../../onboarding/provider-choice'

// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): Sentinel, the last part of the title bar's AI
// Code Conductor group, says its result with its dot alone (no word): the
// worst result of the assistants in use (Claude Code, Codex), its hover the
// result in a few words (shared/sentinel-result.ts sentinelDot: checking,
// N breaking, one not checked, N warnings, one untested, N info, no
// issues). A press opens and closes its overlay (SentinelPanel.tsx), beside
// the Services one, never both. It never opens itself.

/** Whether each assistant is in use, by the settings' own rule. */
const IN_USE: Readonly<Record<SentinelProvider, (settings: AppSettings) => boolean>> = { claude: usesClaude, codex: usesCodex }

/** The assistants in use, in the title bar's order: Sentinel's rows, its
 *  dot, the title bar and Settings read these, by this one rule. */
export function useSentinelInUse(): SentinelProvider[] {
  // One string, so the list is a new array only when it changes.
  const key = useSettingsStore((s) => SENTINEL_PROVIDERS.filter((h) => IN_USE[h](s.settings)).join(' '))
  return React.useMemo(() => key.split(' ').filter(isSentinelProvider), [key])
}

export default function SentinelDot({ buttonRef, gone = false, flyout = false, red = false }: {
  buttonRef?: React.Ref<HTMLButtonElement>
  /** The part is folded away (2.1.3-beta.40, the title bar's fold): shut in its place, out of the Tab order and of assistive
   *  technology, as the capsule's other parts are (styles.css .cap-part[data-gone]). */
  gone?: boolean
  /** The fly-out's copy of the part: its own test id (each part is in one place, but both are in the page). */
  flyout?: boolean
  /** A check that could not run is drawn red (2.1.3-beta.40), as the approved slide-out table says and as the Statuses button
   *  counts it, not as the grey ring of a part that has nothing to say. The title bar says when: on the fold, for as long as it
   *  stands; never on a pinned bar, which draws what it always drew. A check that has not been made yet is never red. */
  red?: boolean
}) {
  const snap = useSentinelStore((s) => s.snap)
  const open = useSentinelStore((s) => s.panelOpen)
  const setPanelOpen = useSentinelStore((s) => s.setPanelOpen)
  const enabled = useSettingsStore((s) => isSentinelEnabled(s.settings.sentinelEnabled))
  const inUse = useSentinelInUse()

  // 2.1.3-beta.33 (lane V3; the approved mockup v8's title bar): it stays in
  // its place when it is switched off, its dot a ring, nothing to press. Until
  // its first reading it is its grey dot alone.
  if (!enabled || !snap) {
    return (
      <span className="cap-part" data-s={enabled ? 'wait' : 'off'} data-gone={gone ? '' : undefined} aria-hidden={gone || undefined} inert={gone || undefined} title={enabled ? 'Sentinel' : SENTINEL_OFF_TIP} data-testid={flyout ? 'status-sentinel' : 'sentinel-cap'} data-state={enabled ? 'wait' : 'off'}>
        <span className="cap-dot" aria-hidden />
        <span>Sentinel</span>
      </span>
    )
  }

  const dot = sentinelDot(snap, inUse)
  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={() => setPanelOpen(!open)}
      title={dot.tip}
      aria-label="Sentinel"
      aria-haspopup="dialog"
      aria-expanded={open}
      className="cap-part titlebar-no-drag"
      data-gone={gone ? '' : undefined}
      aria-hidden={gone || undefined}
      inert={gone || undefined}
      data-s={red && dot.state === 'void' ? 'down' : dot.state}
      data-testid={flyout ? 'status-sentinel' : 'sentinel-cap'}
      data-state={dot.state}
      data-sentinel-part={flyout ? undefined : ''}
      data-opens="sentinel"
    >
      <span className="cap-dot" aria-hidden />
      <span>Sentinel</span>
    </button>
  )
}

/** The part's hover while Sentinel is switched off (the mockup's words). */
export const SENTINEL_OFF_TIP = 'Sentinel: off'
