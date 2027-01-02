/**
 * How long a session of the second assistant may go without anything that says it reports its allowance before its tab is told that
 * no limits are coming (`usageUnavailable: 'no-reading'`).
 *
 * One rule for both sides (2.1.3-beta.42, PARI42 PR 6, D35): the local tail gives up on a rollout it has not claimed after this long
 * (telemetry.ts armClaimDeadline; Codex 0.128.0 takes about 8 s to write its first rollout event on Windows once the wrapper has
 * warmed up, a cold start can run longer, and a session that is still not claimed at 30 s is `--ephemeral` or failed to launch), and
 * a tab on a machine is told after the same wait when no status line has come (ProviderRemoteLaunch.noReadingAfterMs, the tab's
 * signals: remote-helper/signals.ts).
 *
 * This file imports nothing, so the remote launch code that names it loads under plain Node as the rest of it does.
 */
export const CODEX_NO_CLAIM_DEADLINE_MS = 30_000
