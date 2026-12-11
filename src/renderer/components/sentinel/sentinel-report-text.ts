/**
 * Pure helpers for the Sentinel overlay: the words a finding's evidence
 * shows (where the app meets it), and the plain-text report the head's Copy
 * report and a finding's Copy put on the clipboard. Kept pure and
 * framework-free so it is unit-tested without rendering. No default export
 * (project convention).
 *
 * 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): one row for each assistant in use (Claude
 * Code, Codex), so the report is one section for each, the assistant first:
 * its name and version, its result, its checks, then its findings. A finding
 * that does not reach this setup is neither listed nor counted in the
 * overlay; the report keeps it, under its assistant, apart.
 */
import { SENTINEL_HARNESS_NAME, type SentinelFinding, type SentinelProvider, type SentinelStateSnapshot } from '../../../shared/sentinel-types'
import type { ReachabilityContext } from '../../../shared/sentinel-reachability'
import {
  failWords, findingHarness, findingListed, harnessFindings, harnessFindingsShown, harnessLabel, harnessRecord, harnessResult, modelsWord,
} from '../../../shared/sentinel-result'

const SURFACE_LABEL: Record<number, string> = {
  1: 'session launch',
  2: 'terminal embedding',
  3: 'statusline hook',
  4: 'config & account files',
}

/** Codex's four surfaces (P3.9): its session (rollout) files take the place
 *  of Claude Code's statusline hook. */
const CODEX_SURFACE_LABEL: Record<number, string> = {
  1: 'session launch',
  2: 'terminal embedding',
  3: 'session files',
  4: 'config & account files',
}

const SURFACES: Readonly<Record<SentinelProvider, Record<number, string>>> = { claude: SURFACE_LABEL, codex: CODEX_SURFACE_LABEL }

/** Where a finding meets the app (its surface, 1-4), in the words of its
 *  own assistant; null with none. */
export function surfaceLabel(surface?: number, provider?: SentinelProvider): string | null {
  if (surface == null) return null
  return SURFACES[findingHarness({ provider })][surface] ?? null
}

/** Which assistants are in use, for the Transparency card's line. */
export interface SentinelScope { claudeOn: boolean; codexOn: boolean }

/** A finding's severity, as the report tags it. */
const SEVERITY_TAG: Readonly<Record<SentinelFinding['severity'], string>> = { high: '[BREAKING]', warn: '[WARNING]', info: '[INFO]' }

/** Whose a finding is, as its copy tags it: none for Claude Code's (its
 *  copy reads as before P3.9). */
const OWNER_TAG: Readonly<Record<SentinelProvider, string | null>> = { claude: null, codex: SENTINEL_HARNESS_NAME['codex'] }

/** One finding as copyable plain text: its severity and title (whose it is
 *  when not Claude Code's, where it meets the app, and muted when it is),
 *  what breaks, then the evidence. */
export function formatFindingText(finding: SentinelFinding): string {
  const tags = [OWNER_TAG[findingHarness(finding)], surfaceLabel(finding.surface, finding.provider), finding.status === 'muted' ? 'muted' : null].filter((t): t is string => !!t)
  const lines = [`${SEVERITY_TAG[finding.severity] ?? '[INFO]'} ${finding.title}${tags.length ? ` (${tags.join(', ')})` : ''}`]
  if (finding.badgeText) lines.push(finding.badgeText)   // whatBreaks
  if (finding.evidence) lines.push(finding.evidence)
  return lines.join('\n')
}

/** One assistant's section of the report: the assistant first. */
function harnessSection(snap: SentinelStateSnapshot | null, h: SentinelProvider, ctx: ReachabilityContext): string[] {
  const r = harnessRecord(snap, h)
  const out = [`${harnessLabel(snap, h)}: ${harnessResult(snap, h, ctx).word}`]
  const why = failWords(r?.failed)
  if (why) out.push(`Not checked: ${why}`)
  if (r?.checkedAt) out.push(`Checked ${new Date(r.checkedAt).toISOString()}`)
  if (r?.installed || r?.tested) out.push(`Version ${r.installed ?? '-'}, tested ${r.tested ?? '-'}${r.versionState ? `: ${r.versionState}` : ''}`)
  const models = modelsWord(r?.modelsFound ?? null, r?.modelsKnown ?? null)
  if (models) out.push(`Models ${r!.modelsFound} found, ${r!.modelsKnown} known: ${models.word}`)
  for (const f of harnessFindings(snap, h, ctx)) out.push('', formatFindingText(f))
  // Not checked: an older check's findings are not said (the overlay shows none).
  const apart = harnessFindingsShown(snap, h) ? (snap?.findings ?? []).filter((f) => findingHarness(f) === h && (f.status === 'open' || f.status === 'muted') && f.kind !== 'registry-proposal' && !findingListed(f, ctx)) : []
  if (apart.length) {
    out.push('', 'Not reaching this setup:')
    for (const f of apart) out.push('', formatFindingText(f))
  }
  return out
}

/** The whole report as copyable plain text: a section for each assistant in
 *  use, the assistant first; `first` (the row open, if any) leads. The last
 *  check's notes, when it left any (a finding that could not be matched, a
 *  refusal, an update recorded as checked unverified), close it: the overlay
 *  says states, the report says why. */
export function formatSentinelReportText(
  snap: SentinelStateSnapshot | null,
  inUse: readonly SentinelProvider[],
  opts: { first?: SentinelProvider | null; ctx?: ReachabilityContext } = {},
): string {
  const lead = opts.first && inUse.includes(opts.first) ? [opts.first] : []
  const order = [...lead, ...inUse.filter((h) => !lead.includes(h))]
  const sections = order.map((h) => harnessSection(snap, h, opts.ctx ?? {}).join('\n'))
  // Its problem, then what it recorded as checked with a note (an update
  // whose findings never matched; the old overlay's callout).
  for (const said of [snap?.lastAnalysisError, snap?.lastAnalysisNote]) {
    const note = said?.trim()
    if (note) sections.push(`Note: ${note}`)
  }
  return sections.join('\n\n').trim() + '\n'
}

/** The onboarding Transparency page's Sentinel card: what it watches and
 *  what it spends (P3.9, left there by P3.4). 2.1.3-beta.36: each assistant
 *  is checked on its own account. Claude Code alone reads as before. */
export function sentinelTransparencyText(scope: SentinelScope): string {
  if (scope.codexOn && !scope.claudeOn) return 'Watches Codex updates for changes that could break your setup and proposes fixes. Off by default because it spends Codex usage when Codex updates. Takes effect after a restart.'
  if (!scope.codexOn) return 'Watches Claude Code updates for changes that could break your setup and proposes fixes. Off by default because it spends Claude tokens when Claude updates. Takes effect after a restart.'
  return 'Watches Claude Code and Codex updates for changes that could break your setup and proposes fixes. Each is checked on its own account: Claude tokens when Claude Code updates, Codex usage when Codex updates. Off by default. Takes effect after a restart.'
}
