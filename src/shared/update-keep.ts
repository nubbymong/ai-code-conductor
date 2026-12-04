/**
 * aicc_planning#514: the update dialog's one question to main, and its answer.
 *
 * The dialog says what each choice does to the tabs open now, and how many of
 * them an app update keeps running is main's to say: the session helper's own
 * rule, the one the install lets go of held sessions by (update-handlers.ts,
 * session-helper/manager.ts keptThroughUpdate). So the renderer names its open
 * local tabs, split as it shows them (agent sessions and Terminal only tabs),
 * and main answers how many of each it would keep. Counts only: main sends
 * back no id and no path. Both sides read the other's message through the
 * parsers here, so a malformed one reads as nothing kept.
 */

/** The local tabs the dialog asks about, by id: a Claude Code or Codex
 *  session's tab, and a Terminal only tab. */
export interface UpdateKeepTabs {
  agents: string[]
  terminals: string[]
}

/** How many of each an app update now would keep running. */
export interface UpdateKeepCounts {
  agents: number
  terminals: number
}

export const NOTHING_KEPT: Readonly<UpdateKeepCounts> = Object.freeze({ agents: 0, terminals: 0 })

/** At most this many ids of each kind are read; more is not a real window. */
export const UPDATE_KEEP_MAX_TABS = 512

/** A tab id as the session helper carries it (protocol.ts APP_PTY_ID_RE). */
const TAB_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

function idsFrom(raw: unknown, skip: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return []
  const out = new Set<string>()
  for (const v of raw.slice(0, UPDATE_KEEP_MAX_TABS)) {
    if (typeof v === 'string' && TAB_ID_RE.test(v) && !skip.has(v)) out.add(v)
  }
  return [...out]
}

/** Main's read of the renderer's question: ids of the tab id shape only, each
 *  once, and an id named as both kinds is an agent's. Anything else is none. */
export function updateKeepTabsFrom(raw: unknown): UpdateKeepTabs {
  const o = raw !== null && typeof raw === 'object' ? (raw as { agents?: unknown; terminals?: unknown }) : {}
  const agents = idsFrom(o.agents, new Set())
  return { agents, terminals: idsFrom(o.terminals, new Set(agents)) }
}

/** The renderer's read of main's answer: two whole numbers of 0 or more, or
 *  null when it is not that. */
export function updateKeepCountsFrom(raw: unknown): UpdateKeepCounts | null {
  if (raw === null || typeof raw !== 'object') return null
  const { agents, terminals } = raw as { agents?: unknown; terminals?: unknown }
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0
  return whole(agents) && whole(terminals) ? { agents, terminals } : null
}
