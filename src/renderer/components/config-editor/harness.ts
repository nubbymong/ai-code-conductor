// The editor's harness tabs (2.1.3-beta.39): one per provider the app has
// (from the renderer registry, so a harness added there gets its tab) and the
// plain Terminal, each with its word, its glyph's harness name and, where it
// cannot be chosen, why. A tab is held, never hidden: the reason is its hover.
import { PROVIDER_IDS } from '../../../shared/providers'
import { listRendererProviders } from '../../providers/core'
import { launchBlockedReason, type LaunchGateSettings } from '../../hooks/useLaunchConfig'
import { PROVIDER_NAMES } from '../../provider-names'
import type { Harness } from './places'

export interface HarnessTab {
  key: Harness
  /** The tab's word (the harness's own name, short: the mockup's Claude Code, Codex, Terminal). */
  word: string
  /** The harness name the glyph is drawn for (HarnessPill). */
  glyph: string
  /** Why it cannot be chosen; undefined when it can. */
  held: string | undefined
}

export const TERMINAL_WORD = 'Terminal'

/** The tabs in order: every provider that has an editor part, then Terminal. */
export function harnessTabs(settings: LaunchGateSettings): HarnessTab[] {
  const providers = listRendererProviders().filter((d) => !!d.configForm && (PROVIDER_IDS as readonly string[]).includes(d.id))
  return [
    ...providers.map((d): HarnessTab => ({
      key: d.id as Harness,
      word: PROVIDER_NAMES[d.id] ?? d.shortName,
      glyph: d.id,
      held: launchBlockedReason({ provider: d.id as never, shellOnly: false }, settings),
    })),
    { key: 'terminal', word: TERMINAL_WORD, glyph: 'shell', held: undefined },
  ]
}

/** The harness a new config starts on: the asked-for one while it can be chosen, else the first that can; Terminal when none can. */
export function firstChoosable(tabs: readonly HarnessTab[], asked?: Harness): Harness {
  const askedTab = asked ? tabs.find((t) => t.key === asked && !t.held) : undefined
  return askedTab?.key ?? tabs.find((t) => !t.held)?.key ?? 'terminal'
}
