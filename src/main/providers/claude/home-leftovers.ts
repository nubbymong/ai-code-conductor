/**
 * The files Claude Code leaves at the top of a home folder it ran in when a write of its own did not finish (2.1.3-beta.43,
 * SWEP43). It writes its settings file by way of `.claude.json.tmp.<pid>.<12 hex>`, in older versions `.<pid>.<milliseconds>`,
 * and renames that into place, so one that is still there holds nothing the settings file is waiting for.
 *
 * Only this name. What Claude Code keeps for itself (conversations, file history and the rest) is its own to remove
 * (its `cleanupPeriodDays` setting).
 */
export const CLAUDE_HOME_LEFTOVERS: readonly RegExp[] = [/^\.claude\.json\.tmp\.\d{1,10}\.(?:[0-9a-f]{12}|\d{13})$/]
