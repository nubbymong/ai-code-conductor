// Sentinel model-registry check (#385).
//
// The owner's rule: the model options we offer follow what Anthropic lists, and
// the list must be GUARDED so a model Anthropic retired never stays selectable
// and a new one is not missed. Since #844 the list is the model status table of
// the model deprecations page (sentinel-model-article.ts).
//
// This is the runtime half. The release-gate half (scripts/release-gate.mjs)
// refuses to cut a build whose registry disagrees with the shipped copy of that
// list; this one watches an INSTALLED build, where the page can move underneath
// a registry that is frozen in the package.
//
// Two modes, because the shipped copy alone cannot answer the owner's question
// (review S1). The copy and the registry ship together and the gate guarantees
// the registry covers it at cut time, so "Anthropic added a model" is empty by
// construction from the copy. That arm therefore reads the LIVE page when the
// network allows:
//
//   live      page read and parsed -> "Anthropic lists X, we don't offer it"
//   snapshot  offline/unreadable   -> compare against the shipped copy; the
//             Models line says the page could not be read (index.ts)
//
// Every finding says which mode produced it, so a user is never shown a claim
// about "currently" that came from a file baked in months ago. No finding is
// raised about the age of the shipped copy (#844): a user can do nothing about
// it; the release gate says it to the person cutting a release.
//
// The RETIRED arm always uses the shipped copy: it is human-verified, whereas a
// page that silently stops matching would otherwise accuse every model we ship
// of having been retired.
import { evaluateModelCoverage, evaluateCodexModelCoverage, isOverlaySourced, withInstalledCodexModels, type ModelRegistry, type ExpectedModelSet } from '../../shared/model-registry'
import type { SentinelFinding } from '../../shared/sentinel-types'
import expectedJson from '../../../resources/claude-code-model-configuration.json'
import codexExpectedJson from '../../../resources/codex-model-catalogue.json'

export const EXPECTED_MODEL_SET = expectedJson as unknown as ExpectedModelSet

/** The models the supported Codex CLI lists in its own model picker, shipped
 *  with this build (P3.8, row 39): the Codex half's reference, as the copy
 *  of Anthropic's list is the Claude half's. `cliVersions` names the CLIs it was read from;
 *  a model's own `cliVersions`, when it has one, names the ones that list it. */
export type CodexExpectedModelSet = ExpectedModelSet & { cliVersions?: string[] }
export const CODEX_EXPECTED_MODEL_SET = codexExpectedJson as unknown as CodexExpectedModelSet

/** The fewest model ids a read of the model page may yield and still count as
 *  read (sentinel-model-article.ts re-exports it for its read). Fewer means
 *  the page changed, not that Anthropic dropped models, so such a read is
 *  never live and closes nothing (O8). */
export const MIN_PLAUSIBLE_IDS = 3

/** The ids of the findings raised when a model check throws (each half's). */
export const MODEL_CHECK_FAILED_ID = 'models:check-failed'
export const CODEX_MODEL_CHECK_FAILED_ID = 'models:codex-check-failed'

export type CoverageMode = 'live' | 'snapshot'

/**
 * Compare the live (baseline + overlay) registry against what the model page
 * lists.
 *
 * Pure — mirrors minVersionFindings(): the caller fetches and upserts. Finding
 * ids are stable and prefixed `models:` so a dismissed finding stays dismissed
 * and a repeat run never duplicates.
 *
 * @param liveIds ids read from the page just now, or null when it could not be
 *                read. Null selects snapshot mode.
 *
 * Severities are deliberately not `high`: neither arm breaks a running session,
 * and `high` would light the alarm dot on every launch for a model the owner
 * knowingly carries. `warn` still surfaces in the panel.
 */
export function modelCoverageFindings(
  registry: ModelRegistry,
  expected: ExpectedModelSet | null | undefined,
  now: number = Date.now(),
  liveIds: string[] | null = null,
): SentinelFinding[] {
  const out: SentinelFinding[] = []
  const source = expected?.source ?? 'the model deprecations page'
  const snapshotResult = evaluateModelCoverage(registry, expected)

  // A torn/empty snapshot fails closed in evaluateModelCoverage. Report that
  // rather than a wall of "missing" findings for models we cannot verify.
  if (!snapshotResult.ok && snapshotResult.missing.length === 0) {
    out.push({
      id: 'models:fixture-unreadable',
      kind: 'compat',
      severity: 'warn',
      title: 'The Claude Code model list could not be verified',
      evidence: snapshotResult.reason ?? 'the expected-models snapshot is empty or missing',
      badgeText: 'Model list unverified',
      status: 'open',
      createdAt: now,
    })
    return out
  }

  // ── "Anthropic offers it, we don't" — live when we could read the page.
  const mode: CoverageMode = liveIds && liveIds.length ? 'live' : 'snapshot'
  const addedResult = mode === 'live'
    ? evaluateModelCoverage(registry, { ...expected, models: liveIds!.map((id) => ({ id })) })
    : snapshotResult
  const provenance = mode === 'live'
    ? `read online from ${source}`
    : `from the model list shipped with this build (${expected?.fetchedAt ?? 'undated'}) — the model page could not be read`

  for (const m of addedResult.missing) {
    out.push({
      id: `models:missing:${m.id}`,
      kind: 'compat',
      severity: 'warn',
      title: `Anthropic lists ${m.label ?? m.id}, but it is not in the model picker`,
      evidence: `${m.id} is a current Claude model (${provenance}); resources/model-registry.json has no entry covering it.`,
      affectedFeature: 'sessions',
      badgeText: `New model: ${m.label ?? m.id}`,
      status: 'open',
      createdAt: now,
    })
  }

  // ── "We offer it, the list doesn't" — always the human-verified shipped copy.
  for (const m of snapshotResult.extra) {
    out.push({
      id: `models:retired:${m.id}`,
      kind: 'compat',
      severity: 'warn',
      title: `${m.label ?? m.id} is still selectable but Anthropic no longer lists it as current`,
      evidence: `resources/model-registry.json carries ${m.id}; the model list shipped with this build (${expected?.fetchedAt ?? 'undated'}) does not — retired or renamed?`,
      affectedFeature: 'sessions',
      badgeText: `Possibly retired: ${m.label ?? m.id}`,
      status: 'open',
      createdAt: now,
    })
  }

  return out
}

/**
 * The Codex half (P3.8, row 39): the registry's Codex models against the list
 * the supported Codex CLI offers. Pure, as modelCoverageFindings; finding ids
 * are stable and prefixed `models:codex-`.
 *
 * Two modes, as the Claude half (P3.9, row 39):
 *
 *   live      the installed CLI's own list, read from it
 *             (`codex debug models --bundled`, see the Codex package's
 *             model-catalogue.ts). The Codex picker offers exactly that list
 *             (withInstalledCodexModels), so no model can
 *             be missing from the picker and none the list drops is still
 *             offered: no model notice is raised, only a registry that lists
 *             a Codex id twice;
 *   snapshot  no live list (Codex not proven, a version this app cannot use,
 *             or a read that failed): the registry alone is the picker, and
 *             it is compared with the list shipped with this build, whose
 *             every finding names it and its date. A Codex model the registry
 *             still offers that the list no longer names is said.
 *
 * Neither mode says that a listed model is missing from the registry:
 * the picker takes Codex's models from the installed Codex
 * itself, and the release gate (scripts/release-gate.mjs, check 3) no longer
 * asks for a registry row per listed model either.
 */
export interface CodexLiveModelList {
  /** The version that printed the list. */
  version: string
  models: ReadonlyArray<{ id: string; label: string }>
  /** CXF38 (2.1.3-beta.38, ADR-052): when the list is the bundled one
   *  overlaid with a signed-in account's own list, the time of the newest
   *  account read that added or changed a model; absent or null, the bundled
   *  list alone. */
  accountReadAt?: number | null
}

/** CXF38: where a live list came from, as a finding names it: the account's
 *  own list (and when it was read) over the installed CLI's bundled one, or
 *  the bundled one alone. */
function liveListSource(live: CodexLiveModelList, long: boolean): string {
  const at = typeof live.accountReadAt === 'number' && Number.isFinite(live.accountReadAt) ? new Date(live.accountReadAt).toISOString().slice(0, 10) : null
  const bundled = long
    ? `the model list bundled in the installed Codex ${live.version} (its own catalogue, read with debug models --bundled)`
    : `the list bundled in the installed Codex ${live.version}`
  return at ? `the model list of a signed-in Codex account (read ${at}, with debug models), over ${bundled}` : bundled
}

/** A live list the check may use: a version and at least one model. */
function usableCodexLiveList(live: CodexLiveModelList | null | undefined): CodexLiveModelList | null {
  return live && typeof live.version === 'string' && Array.isArray(live.models) && live.models.length > 0 ? live : null
}

/** Versions as a sentence names them: "a", "a and b", "a, b and c".
 */
function versionList(versions: readonly string[]): string {
  return versions.length > 1 ? `${versions.slice(0, -1).join(', ')} and ${versions[versions.length - 1]}` : versions.join('')
}

/** The registry as the Codex picker sees it: with a live list, the installed
 *  Codex's own models; without one, the registry alone. */
function pickerRegistry(registry: ModelRegistry, liveList: CodexLiveModelList | null): ModelRegistry {
  return liveList ? withInstalledCodexModels(registry, liveList) : registry
}

export function codexModelCoverageFindings(
  registry: ModelRegistry,
  expected: CodexExpectedModelSet | null | undefined,
  now: number = Date.now(),
  live: CodexLiveModelList | null = null,
): SentinelFinding[] {
  const out: SentinelFinding[] = []
  // An empty live list is no list: the snapshot answers instead (fail closed).
  const liveList = usableCodexLiveList(live)
  const reference: ExpectedModelSet | null | undefined = liveList
    ? { source: liveListSource(liveList, false), models: liveList.models.map((m) => ({ id: m.id, label: m.label })) }
    : expected
  const result = evaluateCodexModelCoverage(pickerRegistry(registry, liveList), reference)
  const duplicated = new Set(result.duplicates ?? [])
  // Only an empty or missing list gives no verdict at all: a list whose ids
  // a Claude model has (`taken`) is the release gate's to refuse, not a
  // notice (the Codex picker leaves such an id out).
  if (!result.ok && duplicated.size === 0 && (result.taken ?? []).length === 0) {
    out.push({
      id: 'models:codex-list-unreadable',
      kind: 'compat',
      severity: 'warn',
      title: 'The Codex model list could not be verified',
      evidence: result.reason ?? 'the Codex model list is empty or missing',
      badgeText: 'Codex model list unverified',
      provider: 'codex',
      status: 'open',
      createdAt: now,
    })
    return out
  }
  const versions = Array.isArray(expected?.cliVersions) && expected!.cliVersions.length ? `Codex ${versionList(expected!.cliVersions)}, ` : ''
  const shipped = liveList
    ? liveListSource(liveList, true)
    : `the Codex model list shipped with this build (${versions}${expected?.fetchedAt ?? 'undated'})`
  // P3.8 round 2 (GS): an id the registry lists more than once covers
  // nothing (the pickers would disagree about it); said as such.
  for (const id of duplicated) {
    out.push({
      id: `models:codex-duplicate:${id}`,
      kind: 'compat',
      severity: 'warn',
      title: `${id} is in the model registry more than once`,
      evidence: `resources/model-registry.json (with any overlay) lists ${id} more than once, so which picker offers it is ambiguous; keep one entry, in the codex family.`,
      affectedFeature: 'sessions',
      badgeText: `Model listed twice: ${id}`,
      provider: 'codex',
      status: 'open',
      createdAt: now,
    })
  }
  // A Codex model the picker still offers that the list no longer names. With
  // a live list the picker is that list, so there is none, unless the list
  // held no model the picker can offer (then the registry alone is offered).
  for (const m of result.extra) {
    const name = m.label ?? m.id
    out.push({
      id: `models:codex-retired:${m.id}`,
      kind: 'compat',
      severity: 'warn',
      title: liveList ? `${name} is still selectable but Codex ${liveList.version} no longer lists it` : `${name} is still selectable but Codex no longer lists it`,
      evidence: `resources/model-registry.json carries ${m.id} as a Codex model; ${shipped} does not. Retired or renamed?`,
      affectedFeature: 'sessions',
      badgeText: `Possibly retired: ${name}`,
      provider: 'codex',
      status: 'open',
      createdAt: now,
    })
  }
  return out
}

/** The finding raised when the check itself throws, so it cannot fail silently. */
export function modelCheckFailedFinding(message: string, now: number = Date.now()): SentinelFinding {
  return {
    id: MODEL_CHECK_FAILED_ID,
    kind: 'compat',
    severity: 'warn',
    title: 'The Claude Code model list could not be verified',
    evidence: `The model-registry check did not complete: ${message}`,
    badgeText: 'Model list unverified',
    status: 'open',
    createdAt: now,
  }
}

// -- Closing model findings the check no longer stands behind (O8) ----------
//
// A model finding is raised once and kept by its id (SentinelState.upsertFinding
// never replaces one; it only refreshes an open one's evidence), so nothing
// used to close it when its cause went away:
// the "not in the model picker" notices an earlier build raised for Opus,
// Sonnet and Haiku 5.5 stayed open after an update added all three, keeping
// the chip amber at every launch. These pure helpers name the OPEN model
// findings to close; the caller hands them to SentinelState.retireOpen, which
// keeps a muted or dismissed one (the user's choice holds). Nothing here closes
// a finding the run in hand has just raised.
//
// A notice a live read can raise (Claude's "not in the model picker", a Codex
// model "no longer listed") closes only on evidence that its claim is now
// false (the registry covers it, the picker no longer offers it, or a live
// read says otherwise), never because an offline run did not repeat it, so it
// does not come and go with the network. A finding that comes from the list
// shipped with this build alone (unreadable, and the Claude half's retired
// arm) closes once a completed check no longer raises it: that list is fixed
// for a build, so it cannot flap. Codex's "not in the model picker" is raised
// by no build, and closes at once; so are the notices about a list's age
// (retiredModelNoticeIds, closed at start and after each completed check,
// which is where one the user unmuted goes).

const MISSING = 'models:missing:'
const RETIRED = 'models:retired:'
const FIXTURE_UNREADABLE = 'models:fixture-unreadable'
const CODEX_MISSING = 'models:codex-missing:'
const CODEX_DUPLICATE = 'models:codex-duplicate:'
const CODEX_RETIRED = 'models:codex-retired:'
const CODEX_LIST_UNREADABLE = 'models:codex-list-unreadable'
/** #844: notices an earlier build raised about a shipped list's age. No build
 *  raises them now: a user could do nothing about them. */
const LIST_AGE_NOTICES = ['models:fixture-stale:', 'models:codex-list-stale:']

type FindingLike = Pick<SentinelFinding, 'id' | 'status'>

/** The open notices about a list's age, which no build raises now. */
export function retiredModelNoticeIds(findings: readonly FindingLike[]): string[] {
  return findings.filter((f) => f.status === 'open' && LIST_AGE_NOTICES.some((p) => f.id.startsWith(p))).map((f) => f.id)
}

/** The ids after `prefix` of the open findings that carry it. */
function openModelIds(findings: readonly FindingLike[], prefix: string): string[] {
  return findings.filter((f) => f.status === 'open' && f.id.startsWith(prefix)).map((f) => f.id.slice(prefix.length))
}

/**
 * The open `models:missing:<id>` findings that an entry of `registry` now
 * covers (registryIdCovers, the check's own rule): the model is in the picker,
 * so "it is not in the model picker" is false. Needs the registry only, not the
 * model page, so the caller runs it BEFORE the page's read (up to 10 s): the
 * first start of a build that added a model, and a Re-run, close its notice at
 * once.
 */
export function registryCoveredModelFindingIds(findings: readonly FindingLike[], registry: ModelRegistry): string[] {
  const ids = openModelIds(findings, MISSING)
  if (ids.length === 0) return []
  const covered = new Set(evaluateModelCoverage(registry, { models: ids.map((id) => ({ id })) }).covered.map((c) => c.id))
  return ids.filter((id) => covered.has(id)).map((id) => `${MISSING}${id}`)
}

/**
 * After a COMPLETED check of the Claude half: the open model findings it no
 * longer stands behind. `current` is what the run raised; `liveIds` the
 * ids it read from the model page (null: snapshot mode).
 *
 *  - models:missing:<id>  the registry covers <id> now; or, in live mode only,
 *                         the page no longer lists <id> as current and the
 *                         list shipped with this build does not hold it (an
 *                         id dropped before the app ever added it).
 *  - models:retired:<id>  not raised again, by a run that compared (a run that
 *                         found the snapshot unreadable never reached that arm).
 *  - models:fixture-unreadable, models:check-failed  not raised again.
 */
export function staleModelFindingIds(
  findings: readonly FindingLike[],
  registry: ModelRegistry,
  current: readonly FindingLike[],
  expected: ExpectedModelSet | null | undefined,
  liveIds: readonly string[] | null,
): string[] {
  const raised = new Set(current.map((f) => f.id))
  const compared = !raised.has(FIXTURE_UNREADABLE)
  const live = compared && Array.isArray(liveIds) && liveIds.length >= MIN_PLAUSIBLE_IDS ? new Set(liveIds) : null
  const shipped = new Set((Array.isArray(expected?.models) ? expected!.models : []).map((m) => m?.id))
  const covered = new Set(registryCoveredModelFindingIds(findings, registry))
  const stale = (id: string): boolean => {
    if (id.startsWith(MISSING)) {
      const model = id.slice(MISSING.length)
      return covered.has(id) || (live !== null && !live.has(model) && !shipped.has(model))
    }
    if (id.startsWith(RETIRED)) return compared
    if (id === FIXTURE_UNREADABLE || id === MODEL_CHECK_FAILED_ID) return true
    return false
  }
  return findings.filter((f) => f.status === 'open' && !raised.has(f.id) && stale(f.id)).map((f) => f.id)
}

/**
 * The Codex half, by the same rule, after a COMPLETED check. `live` is the
 * installed CLI's own list read this run (null: the shipped list answered).
 *
 *  - models:codex-missing:<id>    always: no build
 *                                 raises it (the picker offers the installed
 *                                 Codex's own list), so one an earlier build
 *                                 raised closes at the first completed check.
 *  - models:codex-duplicate:<id>  the registry no longer lists <id> twice.
 *  - models:codex-retired:<id>    the picker no longer offers <id> as a Codex
 *                                 model of the registry's own (with a live
 *                                 list, the picker is that list); or a live
 *                                 list was read and names <id> (that version
 *                                 offers it).
 *  - models:codex-list-unreadable, models:codex-check-failed  not raised again.
 */
export function staleCodexModelFindingIds(
  findings: readonly FindingLike[],
  registry: ModelRegistry,
  current: readonly FindingLike[],
  expected: ExpectedModelSet | null | undefined,
  live: CodexLiveModelList | null,
): string[] {
  const raised = new Set(current.map((f) => f.id))
  const compared = !raised.has(CODEX_LIST_UNREADABLE)
  const liveList = compared ? usableCodexLiveList(live) : null
  const liveIds = liveList ? new Set(liveList.models.map((m) => m?.id)) : null
  // The picker's own answer for every model these findings name, by the
  // check's rule (evaluateCodexModelCoverage): offered by one pickable Codex
  // entry, or listed more than once. With a live list the picker is that
  // list.
  const picker = pickerRegistry(registry, liveList)
  const named = [...new Set([CODEX_DUPLICATE, CODEX_RETIRED].flatMap((p) => openModelIds(findings, p)))]
  const answer = named.length ? evaluateCodexModelCoverage(picker, { models: named.map((id) => ({ id })) }) : null
  const covered = new Set(answer?.covered.map((c) => c.id) ?? [])
  const duplicated = new Set(answer?.duplicates ?? [])
  const overlay = new Set((Array.isArray(registry?.models) ? registry.models : []).filter((m) => !!m && isOverlaySourced(m)).map((m) => m.id))
  const stale = (id: string): boolean => {
    if (id.startsWith(CODEX_MISSING)) return true
    if (id.startsWith(CODEX_DUPLICATE)) return !duplicated.has(id.slice(CODEX_DUPLICATE.length))
    if (id.startsWith(CODEX_RETIRED)) {
      const model = id.slice(CODEX_RETIRED.length)
      return !covered.has(model) || overlay.has(model) || (liveIds !== null && liveIds.has(model))
    }
    if (id === CODEX_LIST_UNREADABLE || id === CODEX_MODEL_CHECK_FAILED_ID) return true
    return false
  }
  return findings.filter((f) => f.status === 'open' && !raised.has(f.id) && stale(f.id)).map((f) => f.id)
}
