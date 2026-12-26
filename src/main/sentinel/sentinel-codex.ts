// Sentinel's deterministic Codex check (P3.9, row 42): the installed Codex
// CLI's version against the minimum the app's managed flows need. Pure, as
// minVersionFindings is for Claude Code; the caller runs the version check
// (the accounts service's discovery, a `codex --version` in an empty home)
// and upserts. Finding ids name the version, so a dismissed finding stays
// dismissed for that version and a new version is said afresh.
//
// One rule for both assistants (2.1.3-beta.37, SENTVER; the owner's call of
// 13 Dec): a version is judged by a minimum alone. Too old is a severe
// break: a Codex session will not start with it. A version newer than the
// newest tested raises nothing, as a newer Claude Code raises nothing: the
// analysis of its release notes says whether anything in it breaks the app,
// and Sentinel's Checks show the version found against the newest tested
// (newer, or untested until its notes were analysed). Before, a newer Codex
// was a warning of its own (`codex-version:too-new:<v>`) at every release;
// retiredCodexVersionFindingIds names the ones an earlier version stored, for
// the start to close. The too-old finding closes by itself once its cause is
// gone (staleCodexVersionFindingIds), as it is the one version finding left.
// A CLI that was not found or whose version could not be
// read is the Accounts row's business (it says so and offers Check again),
// not a drift.
import type { SentinelFinding } from '../../shared/sentinel-types'
import type { Compatibility, DiscoveryState } from '../../shared/providers'

export interface CodexVersionFacts {
  discoveryState: DiscoveryState
  version?: string
  compatibility: Compatibility
}

export interface SupportedVersions {
  minimum: string
  maximumTested: string
}

/** A version as the version check parsed it: digits, dots and a plain
 *  pre-release tag, nothing else (it lands in a finding's text). */
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/

export function codexVersionFindings(
  facts: CodexVersionFacts | null | undefined,
  range: Pick<SupportedVersions, 'minimum'> | null | undefined,
  now: number = Date.now(),
  onMachine = false,
): SentinelFinding[] {
  if (!facts || facts.discoveryState !== 'found' || typeof facts.version !== 'string' || !VERSION_RE.test(facts.version)) return []
  const v = facts.version
  const min = range && VERSION_RE.test(range.minimum) ? range.minimum : null
  if (facts.compatibility === 'too-old') {
    return [{
      id: `codex-version:too-old:${v}`,
      kind: 'compat',
      severity: 'high',
      title: `Codex ${v} is older than AI Code Conductor supports`,
      evidence: `The installed Codex CLI reports version ${v}.${min ? ` AI Code Conductor needs Codex ${min} or newer.` : ''} Codex sessions and sign-ins will not start with it until Codex is updated ${onMachine ? 'there' : '(Settings, Accounts lists the update command)'}.`,
      affectedFeature: 'sessions',
      badgeText: min ? `Needs Codex ${min} or newer, currently ${v}` : `Codex ${v} is too old`,
      surface: 1,
      provider: 'codex',
      status: 'open',
      createdAt: now,
    }]
  }
  return []
}

/** The id an earlier version gave its newer-than-tested finding. */
const RETIRED_NEWER_ID = /^codex-version:too-new:/

/** 2.1.3-beta.37 (SENTVER): the stored findings an earlier version raised
 *  for a Codex newer than the newest tested, which nothing raises any more.
 *  The start hands them to SentinelState.retireOpen, which drops the open
 *  ones (in beta and stable upgraders' files alike: one file) and keeps a
 *  muted or dismissed one as the user left it. */
export function retiredCodexVersionFindingIds(findings: readonly SentinelFinding[]): string[] {
  return findings.filter((f) => typeof f?.id === 'string' && RETIRED_NEWER_ID.test(f.id)).map((f) => f.id)
}

/** 2.1.3-beta.37 (SENTVER, review round): the too-old findings whose cause is
 *  gone. The id names the version, so nothing replaced one once Codex was
 *  updated, and it stayed as "1 breaking" until dismissed by hand. With the
 *  version found and read: at or above the minimum (supported, or newer than
 *  tested) every too-old finding goes; still too old, those that named
 *  another version go and the one for this version stays. When nothing can
 *  be told (not found, no readable version, an unknown reading) none goes.
 *  The caller hands them to SentinelState.retireOpen, which drops the open
 *  ones and keeps a muted or dismissed one as the user left it. */
export function staleCodexVersionFindingIds(findings: readonly SentinelFinding[], facts: CodexVersionFacts | null | undefined): string[] {
  if (!facts || facts.discoveryState !== 'found' || typeof facts.version !== 'string' || !VERSION_RE.test(facts.version)) return []
  if (facts.compatibility !== 'too-old' && facts.compatibility !== 'supported' && facts.compatibility !== 'too-new') return []
  const current = facts.compatibility === 'too-old' ? `codex-version:too-old:${facts.version}` : null
  return findings.filter((f) => typeof f?.id === 'string' && f.id.startsWith('codex-version:too-old:') && f.id !== current).map((f) => f.id)
}
