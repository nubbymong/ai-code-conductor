import { useMemo } from 'react'
import { useSettingsStore, type AppSettings } from '../../stores/settingsStore'
import { SENTINEL_PROVIDERS, isSentinelProvider, type SentinelProvider } from '../../../shared/sentinel-types'
import { usesClaude, usesCodex } from '../../onboarding/provider-choice'

// 2.1.3-beta.36 (lane SVS): which assistants Sentinel reads as in use, once,
// for everything that draws them: the part's dot, the overlay's rows, the
// title bar and Settings. In a module of its own so a surface that only needs
// the list does not pull in the dot.

/** Whether each assistant is in use, by the settings' own rule. */
const IN_USE: Readonly<Record<SentinelProvider, (settings: AppSettings) => boolean>> = { claude: usesClaude, codex: usesCodex }

/** The assistants in use, in the title bar's order: Sentinel's rows, its
 *  dot and its marks read these. */
export function useSentinelInUse(): SentinelProvider[] {
  // One string, so the list is a new array only when it changes.
  const key = useSettingsStore((s) => SENTINEL_PROVIDERS.filter((h) => IN_USE[h](s.settings)).join(' '))
  return useMemo(() => key.split(' ').filter(isSentinelProvider), [key])
}
