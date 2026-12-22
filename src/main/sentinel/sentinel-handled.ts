// 2.1.3-beta.39 (SENT39): the upstream changes the app is PROVEN to handle.
//
// Sentinel's analysis reads release notes alone and cannot see what the app
// depends on (shared/sentinel-reachability.ts), so it reports a deprecation
// the app has already dealt with as a break (Codex 0.175.0's restriction of
// -c and --config to legacy keys: every key the app passes is on the list,
// which a real-CLI case in CI proves). This is the one reviewed list in CODE
// of such changes. A warning whose quote is a passage of a listed line is not
// raised (sentinel-analysis.ts) and one already stored is closed at the start
// (sentinel-state.ts). The list silences the claim that a change BREAKS the
// app, never a mild finding: a deprecation that still works is listed as info
// (2.1.3-beta.42, #845). Nothing here is read from the network or a file, so
// release notes cannot widen it; the match is containment in the listed lines,
// after the analysis's own check that the quote is in the notes sent.
//
// Each entry names its proof: the test, the case in it, the record it reads,
// the ADR and the CI run on the newest release. The guard test fails when one
// of them is gone, so the proof cannot rot silently.
import { analysisFindingKey, evidenceIsQuoted, withoutListMark } from './sentinel-quote'
import { findingHarness } from '../../shared/sentinel-result'
import type { SentinelFinding, SentinelProvider } from '../../shared/sentinel-types'

export interface HandledUpstream {
  /** Stable, holds no assistant's name: what a closed finding's closedBy keeps. */
  readonly id: string
  /** The assistant whose release notes carry the lines. */
  readonly harness: SentinelProvider
  /** The release and the upstream change number. */
  readonly upstream: string
  /** The upstream lines exactly as the release notes print them: no list
   *  mark, no trailing author's mention. */
  readonly lines: readonly string[]
  readonly proof: {
    /** A tracked test file. */
    readonly test: string
    /** The title (or the start of it) of the case in that file that proves the change handled. */
    readonly case: string
    /** The tracked record the case reads, when it reads one. */
    readonly record?: string
    /** The tracked ADR that records why the app is unaffected. */
    readonly adr: string
    /** The CI run that ran the case on the newest release. */
    readonly ci: string
  }
}

export const HANDLED_UPSTREAM: readonly HandledUpstream[] = Object.freeze([
  Object.freeze({
    id: 'config-overrides-legacy-keys',
    harness: 'codex',
    upstream: 'openai/codex #65357, release notes of 0.175.0 (2026-12-09)',
    lines: Object.freeze([
      'Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)',
      '#65357 Deprecate `--config` and limit it to legacy keys',
    ]),
    proof: Object.freeze({
      test: 'tests/integration/codex-real-cli-conformance.test.ts',
      case: 'every key the app keeps on -c loads',
      record: 'tests/fixtures/cli-config-routes.json',
      adr: 'architecture/decisions/2026-12-13-adr-049-the-apps-own-codex-keys-stay-on-c-on-a-closed-list-that-only-shrinks.md',
      ci: 'CI run 49240226541, 14 Dec 2026, dispatch at 7b7b0f1e0: the Codex 0.177.4 rc legs green on Windows, macOS and Linux',
    }),
  }),
  // 2.1.3-beta.42 (#845): the warning Codex 0.179.0 shows at startup for a -c
  // key that is on its way out. The keys still load, so it breaks nothing.
  Object.freeze({
    id: 'startup-notice-on-config-overrides',
    harness: 'codex',
    upstream: 'openai/codex #68347, release notes of 0.179.0 (2026-12-17)',
    lines: Object.freeze([
      '#68347 Warn once per TUI launch about deprecated `-c` overrides',
    ]),
    proof: Object.freeze({
      test: 'tests/integration/codex-real-cli-conformance.test.ts',
      case: 'every key the app keeps on -c loads',
      record: 'tests/fixtures/cli-config-routes.json',
      adr: 'architecture/decisions/2026-12-13-adr-049-the-apps-own-codex-keys-stay-on-c-on-a-closed-list-that-only-shrinks.md',
      ci: 'CI run 50975073687, 22 Dec 2026, dispatch at 08eec64ee: the Codex 0.179.0 rc legs green on Windows, macOS and Linux',
    }),
  }),
])

/** The one log line for findings of a change the app handles: `not raised`
 *  (a reply's, sentinel-analysis.ts) or `closed` (a stored one's, at the
 *  start). `ids` is the entry of each finding, so how many they are is its
 *  length, and the entries are named once. */
export function handledLogLine(did: 'not raised' | 'closed', ids: readonly string[]): string {
  const n = ids.length
  return `[sentinel] ${did}${did === 'closed' ? '' : ':'} ${n} finding${n === 1 ? '' : 's'} of a change the app handles (${[...new Set(ids)].join(', ')})`
}

/** A trailing author's mention (a space, @ and a name, at the very end) of a
 *  release note's change list. */
const TRAILING_MENTION = /\s+@[A-Za-z0-9][A-Za-z0-9-]*$/

/** The entry a finding is of, or null. Only an analysis finding of the
 *  entry's assistant is matched, and only by its EVIDENCE (never its title),
 *  which must be a passage of one of the entry's lines by the analysis's own
 *  quote rule (sentinel-quote.ts, evidenceIsQuoted): a quote that runs past
 *  the line (the next line quoted too) may say more, so it is not matched and
 *  stays a finding. */
export function handledBy(f: Pick<SentinelFinding, 'id' | 'evidence' | 'provider'>): HandledUpstream | null {
  if (!f || analysisFindingKey({ id: f.id, evidence: f.evidence }) === null) return null
  const harness = findingHarness(f)
  // A passage that keeps the line's list mark (the quote check takes a mark off a whole line only) is
  // read without it. A mark inside quotation marks stays: such a quote is not matched, and stays a finding.
  const evidence = withoutListMark(f.evidence.trim().replace(TRAILING_MENTION, ''))
  return HANDLED_UPSTREAM.find((e) => e.harness === harness && e.lines.some((line) => evidenceIsQuoted(evidence, line))) ?? null
}
