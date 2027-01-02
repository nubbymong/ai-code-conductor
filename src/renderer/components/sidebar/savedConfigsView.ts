// Running-config detection for the sessions panel.
//
// History: this module held the pure half of the #362 cards/find views. The
// two-mode Sessions panel (design pass 2026-08-24) superseded those views and
// their helpers went with them; what remains is the one fact several surfaces
// still share — which saved configs have live sessions, and HOW MANY (owner
// revision 2026-08-24: a config may relaunch while running, so the surfaces
// show a count instead of locking).

import type { Session } from '../../stores/sessionStore'

/**
 * Live-session COUNT per saved config id. The Ask Conductor session is
 * deliberately config-less (see sessionStore.Session.kind) and is skipped, so
 * it can never mark a config running. So is a tab whose launch started
 * nothing (Session.neverStarted: refused by main, for any provider): it is
 * not running, so it blocks neither a launch nor a delete.
 */
export function runningConfigCounts(sessions: ReadonlyArray<Pick<Session, 'configId' | 'kind' | 'neverStarted'>>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const s of sessions) {
    if (s.kind === 'ask' || s.neverStarted) continue
    if (s.configId) counts.set(s.configId, (counts.get(s.configId) ?? 0) + 1)
  }
  return counts
}

/**
 * The saved configs whose last launch started nothing and that run nowhere
 * else (2.1.3-beta.33 lane SB, review finding 7; mockup v8's failed row): a
 * tab with Session.neverStarted is the app's own record of a start that
 * ended with no process (main refused it, or it ended first). Such a tab is
 * not running, so the row says so beside the name ("Not started", with a
 * mark) until the tab is closed or a copy runs. The reason itself is the
 * tab's own line; no store keeps it, so the row says no more than that.
 */
export function failedStartConfigIds(
  sessions: ReadonlyArray<Pick<Session, 'configId' | 'kind' | 'neverStarted'>>,
  running: ReadonlyMap<string, number> = runningConfigCounts(sessions),
): Set<string> {
  const failed = new Set<string>()
  for (const s of sessions) {
    if (s.kind === 'ask' || !s.neverStarted || !s.configId) continue
    if ((running.get(s.configId) ?? 0) === 0) failed.add(s.configId)
  }
  return failed
}

/**
 * The saved configs with a session on its way (mockup v8's starting row):
 * one the app holds back until its first output, a tab attaching to a kept
 * session or restarting (tabLinkStore). A launch adds its session in the
 * same moment as the click, so no row is ever left waiting for its session
 * to appear; what can still be on its way is the session's own link.
 */
export function startingConfigIds(
  sessions: ReadonlyArray<Pick<Session, 'id' | 'configId' | 'kind' | 'neverStarted'>>,
  links: Readonly<Record<string, string | undefined>>,
): Set<string> {
  const starting = new Set<string>()
  for (const s of sessions) {
    if (s.kind === 'ask' || s.neverStarted || !s.configId) continue
    const link = links[s.id]
    if (link === 'attaching' || link === 'restarting') starting.add(s.configId)
  }
  return starting
}

/**
 * A 1-based instance ordinal per session id, ONLY for sessions whose config has
 * two or more live instances (#454). Three sessions of "App Dev" become #1/#2/#3
 * so the otherwise-identical rows (same label, same identity colour) are
 * navigable; a config with a single live session gets no ordinal (nothing to
 * disambiguate).
 *
 * Ordered by ARRAY position, not createdAt: createdAt is not persisted and every
 * session restored on relaunch is stamped the same instant (App.tsx), so a
 * createdAt sort is non-deterministic after a restart, whereas array order is
 * creation order in-run and survives restore. (Known wart: an in-session
 * Restart removes+re-adds the record, moving it to the end — a restarted
 * instance renumbers to the highest ordinal. Acceptable: the numbers stay
 * unique and stable until the next Restart, and the pill's "open the latest"
 * already selects that same last-in-array instance.)
 *
 * Derived, never baked into `label`: the label is copied into logs, the SSH
 * close dialog and session-state.json, and is overridden by `customName` at
 * every display site — an ordinal belongs only in the row, computed live.
 */
export function sessionInstanceOrdinals(
  sessions: ReadonlyArray<Pick<Session, 'id' | 'configId' | 'kind'>>,
): Map<string, number> {
  const counts = new Map<string, number>()
  const running = sessions.filter((s) => s.kind !== 'ask' && !!s.configId)
  const totals = new Map<string, number>()
  for (const s of running) totals.set(s.configId!, (totals.get(s.configId!) ?? 0) + 1)
  const ordinals = new Map<string, number>()
  for (const s of running) {
    if ((totals.get(s.configId!) ?? 0) < 2) continue // single instance: no ordinal
    const n = (counts.get(s.configId!) ?? 0) + 1
    counts.set(s.configId!, n)
    ordinals.set(s.id, n)
  }
  return ordinals
}

