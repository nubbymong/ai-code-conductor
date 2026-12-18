/**
 * should-register-run.ts — the single pure predicate that decides whether a PTY
 * spawn produces a logged RUN (Logs v2).
 *
 * Kept as a tiny pure function (no I/O; its one import is the notice version)
 * so it can be unit-tested in
 * isolation and called O(1) on the spawn path. The pty-manager callsite reads
 * the live per-config + global `loggingEnabled` flags (default-true semantics,
 * the same pattern as channel-permissions.ts) and passes the needed fields in.
 *
 * This consolidates the registration decision used at EVERY run-registration
 * callsite — supervisor `runStart`, transcript-binder `registerRun`, and the
 * matching `runEnd`/`endRun` on exit — so there is one source of truth and no
 * duplicated inline gating.
 *
 * Register a run iff ALL of the following hold:
 *  - provider claude or codex           -- P3.12: a local Codex session is indexed
 *                                         too (its rollout, bound by the Codex
 *                                         log binder). Any other/unknown provider
 *                                         has no transcript to tail.
 *  - NOT shellOnly                      — plain shells + the add-account /login
 *                                         flow never produce a transcript.
 *  - NOT the SSH spawn path             — remote sessions write transcripts on
 *                                         the remote host; nothing local to tail
 *                                         (same `options.ssh` signal the OSC
 *                                         sentinel SSH statusline branch keys on).
 *  - NOT an Ask Conductor session       — the help session is an ephemeral
 *                                         utility surface (#465): its chatter
 *                                         must not fill the Logs index. Claude's
 *                                         own transcripts still exist, so the
 *                                         header's "Past discussions" resume
 *                                         path is unaffected.
 *  - a Codex run: the notice that names Codex's indexing was seen (P3.12
 *    round 2, W9: `loggingConsentSeen` and `loggingConsentVersion` at least
 *    LOGGING_CONSENT_VERSION); a Claude run keeps its rule.
 *  - the harness is not turned off in Settings (LOGS40: `loggingOffProviders`, a
 *    list of provider ids, none by default; providerIndexingOff).
 *  - per-config loggingEnabled !== false  — DEFAULT-TRUE (undefined => ON).
 *  - global  loggingEnabled !== false     — DEFAULT-TRUE (undefined => ON).
 *
 * No default export (project convention).
 */
import { LOGGING_CONSENT_VERSION } from '../../shared/logging-consent-version'

/**
 * LOGS40: whether Settings turned a harness's indexing off (its row of the Logs group). The list
 * is read from a saved file, so anything that is not a list of text names nothing. The one rule a
 * launch (shouldRegisterRun) and a session already running (pty-manager applyLoggingSwitches) share.
 */
export function providerIndexingOff(settings: { loggingOffProviders?: unknown }, provider: string | undefined): boolean {
  const off = settings.loggingOffProviders
  return provider !== undefined && Array.isArray(off) && off.some((id) => id === provider)
}

export function shouldRegisterRun(
  opts: {
    provider?: 'claude' | 'codex'
    shellOnly?: boolean
    ssh?: unknown
    /** The Ask Conductor help session (#465). Never logged. */
    isAsk?: boolean
    /** Per-config logging opt-out. DEFAULT-TRUE: only `false` disables. */
    loggingEnabled?: boolean
  },
  settings: { loggingEnabled?: boolean; loggingConsentSeen?: boolean; loggingConsentVersion?: number; loggingOffProviders?: unknown },
): boolean {
  // Claude or Codex (P3.12); any other or missing provider is excluded.
  if (opts.provider !== 'claude' && opts.provider !== 'codex') return false
  if (opts.shellOnly) return false
  if (opts.ssh) return false
  if (opts.isAsk === true) return false
  if (opts.provider === 'codex' && !(settings.loggingConsentSeen === true && typeof settings.loggingConsentVersion === 'number' && settings.loggingConsentVersion >= LOGGING_CONSENT_VERSION)) return false
  if (providerIndexingOff(settings, opts.provider)) return false
  if (opts.loggingEnabled === false) return false
  if (settings.loggingEnabled === false) return false
  return true
}
