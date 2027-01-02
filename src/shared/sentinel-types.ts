import type { OverlayModelEntry } from './model-registry'

export type FindingKind = 'registry-proposal' | 'compat' | 'info'
export type FindingSeverity = 'info' | 'warn' | 'high'
export type FindingStatus = 'open' | 'applied' | 'dismissed' | 'muted'

/** The assistant a finding or an analysis is about (P3.9). */
export type SentinelProvider = 'claude' | 'codex'

export interface SentinelFinding {
  id: string                       // stable: `obs:model:<value>` / `obs:effort:<value>` / `cc:<ver>:<n>` / `codex-update:<ver>:<n>`
  kind: FindingKind
  severity: FindingSeverity
  title: string
  evidence: string                 // quoted changelog line(s) or observation source
  proposedPatch?: OverlayModelEntry
  affectedFeature?: string         // the manifest's feature key: 'logs' | 'tokenomics' | 'sessions' | ... (no page shows it since 2.1.3-beta.34)
  badgeText?: string
  /** Analysis findings only (a warning, or from 2.1.3-beta.42 the mild note of
   *  a deprecation that still works, info): which CCC surface the change meets --
   *  1 session launch, 2 terminal embedding, 3 statusline hook (Codex: its
   *  session files), 4 config/account.
   *  Absent on the deterministic backstop (keyed off the manifest area instead). */
  surface?: number
  /** P3.9: the assistant whose update or check the finding is about. Absent
   *  on findings made before Codex had any (Claude Code's). */
  provider?: SentinelProvider
  status: FindingStatus
  /** 2.1.3-beta.39 (SENT39): the id of the entry of the list of upstream changes the
   *  app is proven to handle (main/sentinel/sentinel-handled.ts) that closed
   *  this finding at load. Absent on every other finding. A mild note of the
   *  same passage takes such a finding's place (sentinel-state.ts). */
  closedBy?: string
  createdAt: number
  ccVersionFrom?: string
  ccVersionTo?: string
}

export interface SentinelStateSnapshot {
  /** The Claude Code version the panel names: the one installed at the last
   *  completed check (fixer 11). An update not analysed to the end yet is not
   *  named; a version at or below the highest one checked is, with no
   *  analysis (a downgrade has nothing newer to check). */
  lastSeenCcVersion: string | null
  /** P3.9: the same for Codex; absent in a state file written before Codex
   *  had one. */
  lastSeenCodexVersion?: string | null
  /** Fixer 11 (gate 3 F10, ADR-009 D1 round 2): the highest Claude Code
   *  version recorded as checked, which the start-up rule and the cap go by
   *  (only a version above it is analysed at start). No start-up analysis
   *  lowers it; a Re-run's record, the user's own act, sets it to the version
   *  the Re-run checked (fixers 12 and 13). Absent in a file written before it: the
   *  recorded version (lastSeen*) is taken then. */
  highestCheckedCcVersion?: string | null
  /** Fixer 11: the same for Codex. */
  highestCheckedCodexVersion?: string | null
  analyzing: boolean
  /** P3.9: whose update the analysis in flight is about (while `analyzing`). */
  analyzingProvider?: SentinelProvider | null
  lastAnalysisAt: number | null
  lastAnalysisError: string | null
  /** PR 4 (owner answers review): the last check's message is a failed
   *  analysis (one attempted for an update that did not complete: its notes
   *  unreadable, its run unable to start, or the run itself failed), not a
   *  refusal, a carried problem or unmatched findings. Absent in a file
   *  written before it: read as not failed. */
  lastAnalysisFailed?: boolean
  /** P3.9 round 1: said beside a completed analysis that did not read all of
   *  the notes in full (some were cut, or not every version could be read). */
  lastAnalysisNote?: string | null
  /** P3.9 round 4: per `<provider>:<version>`, how many analyses of that
   *  update had findings that could not be matched to its notes (it is
   *  recorded as checked, with a note, after UNVERIFIED_MAX_TRIES). */
  unverifiedTries?: Record<string, number>
  /** 2.1.3-beta.36 (lane SVS): each assistant's last check. Absent in a file
   *  written before it: every assistant then reads as not checked yet. */
  harnesses?: Partial<Record<SentinelProvider, SentinelHarnessRecord>>
  findings: SentinelFinding[]
}

// ── 2.1.3-beta.36 (lane SVS, PR 2 of the Services and Sentinel v4 build;
// the approved mockup v4, canvas 2db7e0ab91292cecba6c3577): one record per
// assistant, the result its row, its title-bar mark and the Sentinel part
// read. It rides the state push; a file written before it has none, and an
// assistant with none reads as not checked yet.

/** Every assistant Sentinel checks, in the title bar's order. */
export const SENTINEL_PROVIDERS: readonly SentinelProvider[] = Object.freeze(['claude', 'codex'] as SentinelProvider[])

/** Each assistant's name, as its row and its mark say it. */
export const SENTINEL_HARNESS_NAME: Readonly<Record<SentinelProvider, string>> = Object.freeze({ claude: 'Claude Code', codex: 'Codex' })

/** Whose a finding made before P3.9 is: those carry no provider, and every
 *  one of them is Claude Code's (SentinelFinding.provider). */
export const SENTINEL_LEGACY_PROVIDER: SentinelProvider = 'claude'

/** The setting that holds each assistant's Sentinel account (unset: Auto). */
export const SENTINEL_ACCOUNT_SETTING: Readonly<Record<SentinelProvider, 'sentinelAccountProfileId' | 'sentinelCodexAccountId'>> = Object.freeze({
  claude: 'sentinelAccountProfileId',
  codex: 'sentinelCodexAccountId',
})

/** Whether a value names an assistant Sentinel checks. */
export function isSentinelProvider(v: unknown): v is SentinelProvider {
  return typeof v === 'string' && Object.hasOwn(SENTINEL_HARNESS_NAME, v)
}

/** Why an assistant's check could not run, as a short code: derived where
 *  the run fails (never parsed from a sentence). `limit`, `signed-out` and
 *  `inactive` are the account's; `unreachable`, `notes` and `failed` are not,
 *  and `unreadable` is a Re-run the launch rule refused because main could not
 *  read whether the assistant is on. */
export type SentinelFailCode = 'limit' | 'signed-out' | 'inactive' | 'unreachable' | 'notes' | 'failed' | 'unreadable'
export const SENTINEL_FAIL_CODES: readonly SentinelFailCode[] = Object.freeze(['limit', 'signed-out', 'inactive', 'unreachable', 'notes', 'failed', 'unreadable'] as SentinelFailCode[])
/** The codes that are the account's: only these offer another account. */
export const SENTINEL_ACCOUNT_FAIL_CODES: readonly SentinelFailCode[] = Object.freeze(['limit', 'signed-out', 'inactive'] as SentinelFailCode[])

/** The Version check's word: no newer than the newest tested; newer, and its
 *  changes were analysed; newer, and they were not. */
export type SentinelVersionState = 'in range' | 'newer' | 'untested'

/** One assistant's last check. */
export interface SentinelHarnessRecord {
  /** The version installed at its last check; null when it could not be read. */
  installed: string | null
  /** The newest version tested: the package's for an assistant that has one,
   *  else the highest version Sentinel has checked. */
  tested: string | null
  versionState: SentinelVersionState | null
  /** The models the assistant offers, and how many of them the app knows. */
  modelsFound: number | null
  modelsKnown: number | null
  /** #844: true when the last check could not read the assistant's list of
   *  models; no figures then. Absent otherwise. */
  modelsUnread?: boolean
  /** When its check last ended (epoch ms); null before its first. */
  checkedAt: number | null
  /** Its check runs now. */
  running: boolean
  /** Why its check could not run, or null. */
  failed: SentinelFailCode | null
  /** The account its check ran on: `auto`, picked by Auto (none set in
   *  Settings). An id only: never an address, a token or a path. */
  account: { id: string; auto: boolean } | null
}

/** A record with nothing read yet. */
export function emptyHarnessRecord(): SentinelHarnessRecord {
  return { installed: null, tested: null, versionState: null, modelsFound: null, modelsKnown: null, checkedAt: null, running: false, failed: null, account: null }
}
