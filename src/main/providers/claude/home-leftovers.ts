/**
 * The files Claude Code leaves at the top of a home folder it ran in when a write of its own did not finish (2.1.3-beta.43,
 * SWEP43). It writes its settings file by way of `.claude.json.tmp.<pid>.<12 hex>`, in older versions `.<pid>.<milliseconds>`,
 * and renames that into place. One that is still there is normally a write that did not finish. After a write that failed,
 * though, Claude Code can keep the new content there, so it may be the only copy of it: the app keeps one as long as the copies
 * it sets aside itself (leftover-sweep.ts).
 *
 * Only this name. What Claude Code keeps for itself (conversations, file history and the rest) is its own to remove
 * (its `cleanupPeriodDays` setting).
 */
export const CLAUDE_HOME_LEFTOVERS: readonly RegExp[] = [/^\.claude\.json\.tmp\.\d{1,10}\.(?:[0-9a-f]{12}|\d{13})$/]
