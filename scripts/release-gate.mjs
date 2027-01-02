#!/usr/bin/env node
// Release gate (#375, #385): refuse to cut a release while its milestone still
// has open issues, or while the model registry disagrees with the copy of
// Anthropic's published list of models.
//
// Why: 2.1.0-beta.16 was cut with book-of-work items still open after an agent
// answered "no pending work on my side". The owner's rule is that no beta is
// cut with anything outstanding except what the owner has EXPLICITLY excluded,
// and that the models the app offers follow Anthropic's published list. Both
// are now machine-checked, and the check runs where a release is actually made:
//   - scripts/release.js, before anything is written or pushed, and
//   - .github/workflows/release.yml, as the first job of every dispatch, so the
//     workflow-dispatch path (where release.js never runs) is gated too.
//
// Checks
//   1. MILESTONE  The GitHub milestone titled exactly <version> (e.g.
//      "2.1.0-beta.17") must exist and have no open issue without the
//      `excluded`, `in-beta`, or `in-release` label (an open in-beta or
//      in-release issue is done for this release — the lifecycle keeps it
//      open until promotion auto-closes it).
//      Pull requests on the milestone are ignored (they are
//      not book-of-work items). A MISSING milestone fails closed: the gate
//      cannot tell "nothing outstanding" from "nobody made the list".
//   2. MODELS  Every id in the copy of the model list
//      (resources/claude-code-model-configuration.json: the models Anthropic's
//      model deprecations page lists as not retired, refreshed by hand — the
//      file says how) must be covered by resources/model-registry.json. The
//      same comparison runs at runtime as a Sentinel check over the same file
//      (src/main/sentinel/sentinel-models.ts, #385); tests/unit/model-coverage-
//      parity.test.ts holds the two implementations to identical verdicts.
//      A registry id covers a listed id when it is equal, or when the listed
//      id is that id plus a `-YYYYMMDD` date suffix (the app resolves dated ids
//      to the undated entry by prefix; the CLI accepts both). Missing = FAIL,
//      printed as a diff. A pickable registry Claude model the list no longer
//      names is a WARNING (flagged, not fatal): the owner decides whether it
//      leaves the picker.
//      A list copy (this one, or check 3's) older than MODEL_LIST_STALE_DAYS
//      days, or with no date, is a WARNING too (#844): read the source again.
//   3. CODEX MODELS  (P3.8, row 39) The list the supported
//      Codex CLI offers in its own model picker (resources/codex-model-catalogue.json,
//      read from the CLI's bundled catalogue; the file says how) must be read:
//      an empty or missing list fails closed. The app's Codex picker offers
//      the installed Codex's own list (src/main/installed-codex-models.ts), so
//      a listed id with no registry row is not a failure (printed as INFO);
//      the real-CLI conformance job checks that the app reads that list
//      (tests/integration/codex-real-cli-conformance.test.ts). A listed id
//      that a Claude model of the registry has as its id or alias FAILs (the
//      Codex picker never offers it), and so does an id the registry lists
//      twice; a pickable Codex model the list no longer names = WARNING.
//      Codex ids are matched exactly (no date suffix). The Sentinel Codex
//      model check uses the same rules (evaluateCodexModelCoverage in
//      src/shared/model-registry.ts); tests/unit/model-coverage-parity.test.ts
//      holds the two to identical verdicts.
//   4. MACOS FLOOR  The Electron the build installs (the exact version
//      package-lock.json resolves, never package.json's range) decides the
//      oldest macOS the build opens on (Electron 44 needs macOS 13). The tag
//      being cut must carry at least that floor in
//      resources/macos-release-floors.json, which the updater reads: otherwise
//      it would offer the release to Macs that cannot open it (a rolling
//      re-release of an earlier tag, or a version below the table's first
//      entry). A tag no updater offers (a dev cut) is not held to it. A
//      missing or empty table, an entry it cannot read, or an Electron version
//      that is not an exact one, FAILs (fail closed).
//   5. CARRY-FORWARD  (ADR-027) Only when tests/wp1/carry-forward.json, as
//      committed at HEAD (read from git, never the working tree), carries the
//      previous stable's WP1 evidence forward to the version being cut; a
//      no-op for every other cut. The suite's candidate case judges the
//      declaration itself; this check takes what only GitHub knows, on the
//      commit being released ($GITHUB_SHA, else HEAD): (a) ci.yml's newest
//      push run on that commit is completed, and its Test jobs for windows,
//      macos and ubuntu are each there and green (its other jobs do not
//      gate); (b) the declared PR
//      merged as that commit, a merge whose parents are the base commit and
//      the PR's final head, and the latest ADR-009 verdict marker an owner,
//      member or collaborator posted on it is a PASS at that head; (c) the
//      base tag is a published release (no draft, no prerelease) that
//      release.yml made (author github-actions[bot]), the repository's
//      latest, that points at the declared base commit (an annotated tag
//      dereferenced once). Apart from GitHub, on every stable cut and every
//      carried one, the gate reads the WP1 binding from git on its own
//      (outside the suite, which a test setup file could blind): with a
//      declaration, the manifest's boundHead must be the declared one and the
//      base manifest's, and the paths changed since it exactly the declared
//      ones, plus Markdown and the manifest; without one, no path that breaks
//      the binding may have changed.
//      Anything missing, red, in progress or unreadable refuses the cut, and
//      the declaration's path in another case, or a declaration that is not
//      JSON, cannot be evaluated.
//
// Usage
//   node scripts/release-gate.mjs                      # version from package.json
//   node scripts/release-gate.mjs --version 2.1.0-beta.17
//   node scripts/release-gate.mjs --repo owner/name    # default: $GITHUB_REPOSITORY, else package.json repository, else the origin remote
//   node scripts/release-gate.mjs --registry <path> --expected <path> --codex-expected <path>
//
// Auth: GITHUB_TOKEN or GH_TOKEN (read access is enough), else `gh auth token`.
//
// Exit codes: 0 = pass; 1 = REFUSED (a check failed); 2 = could not evaluate
// (network/auth/config) — also refuses, because an unevaluated gate is not a
// passed gate.
//
// Plain ESM, no dependencies: it runs on a bare CI runner before `npm ci`.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const EXIT_OK = 0
export const EXIT_REFUSED = 1
export const EXIT_CANNOT_EVALUATE = 2

export const EXCLUDED_LABEL = 'excluded'
/**
 * The issue-lifecycle labels (CONTRIBUTING.md): `in-beta` is applied when an
 * issue's fix MERGES TO BETA; `in-release` replaces it when an rc cut rolls
 * the issue into a release candidate (scripts/roll-issues-into-release.mjs).
 * Either way the issue stays open until promotion to main auto-closes it.
 * The gate TRUSTS these labels here: an open `in-beta`/`in-release` issue is
 * treated as done for the release being cut, because refusing on it would
 * make the gate and the lifecycle jointly forbid every cut. `in-beta` is
 * applied by hand on the beta merge, so this is a trust in the lifecycle
 * being followed, not a verification that a fix merged — the same trust
 * `excluded` already extends. Counted separately so the output still says
 * what is riding along.
 */
export const IN_BETA_LABEL = 'in-beta'
export const IN_RELEASE_LABEL = 'in-release'
export const DEFAULT_REGISTRY_PATH = path.join(ROOT, 'resources', 'model-registry.json')
// Lives under resources/ (not scripts/fixtures/) so the packaged app can read
// the SAME snapshot: the Sentinel model check imports it at runtime (#385).
export const DEFAULT_EXPECTED_PATH = path.join(ROOT, 'resources', 'claude-code-model-configuration.json')
// The Codex half's list (P3.8, row 39); the Sentinel Codex model check imports
// the same file.
export const DEFAULT_CODEX_EXPECTED_PATH = path.join(ROOT, 'resources', 'codex-model-catalogue.json')
// The macOS floor table (check 4); the updater imports the same file.
export const DEFAULT_MACOS_FLOORS_PATH = path.join(ROOT, 'resources', 'macos-release-floors.json')
// The lock file, which names the exact Electron version the build installs
// (check 4); it is tracked, so it is there before `npm ci`.
export const DEFAULT_LOCK_PATH = path.join(ROOT, 'package-lock.json')
// The carry-forward declaration (check 5), read as committed at HEAD;
// tests/wp1/binding.ts judges its shape.
export const CARRY_FORWARD_PATH = 'tests/wp1/carry-forward.json'
/** The workflow whose push run on the release commit check 5 reads. */
export const CI_WORKFLOW = 'ci.yml'
/** ci.yml's Test jobs (`Test (${{ matrix.os }})`), by OS family. */
export const TEST_JOB_RE = /^Test \((windows|macos|ubuntu)-[A-Za-z0-9.-]+\)$/
export const TEST_OS_FAMILIES = ['windows', 'macos', 'ubuntu']
/** Who may post an ADR-009 verdict marker that counts. */
export const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR']
/** Who publishes a release release.yml makes: the workflow's GITHUB_TOKEN.
 *  A release published by hand or through the API with a person's token has
 *  that person as its author, and is not a base a carry-forward accepts. */
export const RELEASE_AUTHOR = 'github-actions[bot]'
/** The first line of an ADR-009 verdict comment (.claude/skills/adversarial-review/adv-marker.sh); the PR number exactly, no leading zero. */
export const MARKER_RE = /^ADVERSARIAL-REVIEW v1 \| (PASS|FINDINGS) \| pr=#([1-9][0-9]*) \| head=([0-9a-f]{40}) \| content=[0-9a-f]{64} \|/
const SHA40_RE = /^[0-9a-f]{40}$/
/** The registry family whose models Codex sessions run (familyProvider in
 *  src/shared/model-registry.ts). */
export const CODEX_FAMILY = 'codex'
/** A Codex model id the picker offers and a launch takes (isCodexModelId in
 *  src/shared/model-registry.ts; the parity test holds the two together). */
export const CODEX_MODEL_ID_MAX = 64
export const CODEX_MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/-]*$/
export function isCodexModelId(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= CODEX_MODEL_ID_MAX && CODEX_MODEL_ID_RE.test(v)
}

// ── pure helpers (unit-tested) ──────────────────────────────────────

/** Label names from the REST `labels` shape ([{name}] or [string]). */
function labelNames(labels) {
  return (labels || []).map((l) => (typeof l === 'string' ? l : l && l.name)).filter(Boolean)
}

/** @typedef {{ ok: boolean, reason: string|null, milestone: {number:number,title:string,state?:string}|null, blocking: Array<{number:number,title:string,labels:string[]}>, excluded: Array<{number:number,title:string}>, shipped: Array<{number:number,title:string}> }} MilestoneVerdict */
/** @typedef {{ ok: boolean, reason: string|null, missing: Array<{id:string,label?:string}>, extra: Array<{id:string,label?:string}>, covered: Array<{id:string,by:string}>, duplicates?: string[], taken?: string[] }} ModelsVerdict */
/** @typedef {{ ok: boolean, reason: string|null, tag: string, offered: boolean, electronMajor: number|null, needed: number|null, floor: number|null }} MacosVerdict */

/**
 * Milestone verdict for one version.
 *
 * @param {object} input
 * @param {string} input.version          e.g. "2.1.0-beta.17" — must equal the milestone title
 * @param {Array<{number:number,title:string,state?:string}>|null} input.milestones
 * @param {Array<{number:number,title:string,labels?:any[],pull_request?:object,state?:string}>} input.issues
 *        open issues ON that milestone (already filtered by the API; re-filtered here defensively)
 * @param {string} [input.excludedLabel]
 * @param {string} [input.inBetaLabel]
 * @param {string} [input.inReleaseLabel]
 * @returns {MilestoneVerdict}
 */
export function evaluateMilestone({ version, milestones, issues, excludedLabel = EXCLUDED_LABEL, inBetaLabel = IN_BETA_LABEL, inReleaseLabel = IN_RELEASE_LABEL }) {
  const title = String(version || '').trim()
  const milestone = (milestones || []).find((m) => m && String(m.title).trim() === title) || null
  if (!milestone) {
    return {
      ok: false,
      reason: `no GitHub milestone titled "${title}" — create it (and put the release's issues on it) before cutting; the gate fails closed on a missing milestone`,
      milestone: null, blocking: [], excluded: [], shipped: [],
    }
  }
  const blocking = []
  const excluded = []
  const shipped = []
  for (const it of issues || []) {
    if (!it || it.pull_request) continue          // PRs are not book-of-work items
    if (it.state && it.state !== 'open') continue
    const labels = labelNames(it.labels)
    if (labels.includes(excludedLabel)) excluded.push({ number: it.number, title: it.title })
    // The lifecycle keeps a DONE issue open until promotion, marked `in-beta`
    // when its fix merged to beta and `in-release` once an rc cut rolled it
    // in. Either way it is the release being cut — shipping work, not
    // outstanding work.
    else if (labels.includes(inBetaLabel) || labels.includes(inReleaseLabel)) shipped.push({ number: it.number, title: it.title })
    else blocking.push({ number: it.number, title: it.title, labels })
  }
  blocking.sort((a, b) => a.number - b.number)
  excluded.sort((a, b) => a.number - b.number)
  shipped.sort((a, b) => a.number - b.number)
  return {
    ok: blocking.length === 0,
    reason: blocking.length === 0 ? null : `${blocking.length} open issue(s) on milestone "${title}" without the "${excludedLabel}", "${inBetaLabel}", or "${inReleaseLabel}" label`,
    milestone, blocking, excluded, shipped,
  }
}

/** A listed id is covered by a registry id when equal, or equal minus a -YYYYMMDD suffix. */
export function registryIdCovers(registryId, expectedId) {
  if (registryId === expectedId) return true
  const m = /^(.*)-(\d{8})$/.exec(expectedId)
  return !!m && m[1] === registryId
}

/**
 * Model-registry verdict.
 *
 * @param {object} input
 * @param {{models:Array<{id:string,family?:string,label?:string}>}} input.registry   resources/model-registry.json
 * @param {{models?:Array<{id:string,label?:string}>,source?:string,fetchedAt?:string}|null|undefined} input.expected   the fixture (missing or empty fails closed)
 * @returns {ModelsVerdict}
 */
export function evaluateModels({ registry, expected }) {
  const registryModels = (registry && registry.models) || []
  const expectedModels = (expected && expected.models) || []
  // Fail closed: an empty or missing expected-models fixture (a truncated file
  // from a bad merge, say) must NOT vacuously pass -- with nothing to check the
  // loop below would leave `missing` empty and report ok. A safety gate that
  // passes because it had nothing to compare is worse than no gate.
  if (expectedModels.length === 0) {
    return {
      ok: false,
      reason: 'the expected-models fixture is empty or missing — cannot verify the registry (fail closed)',
      missing: [], extra: [], covered: [],
    }
  }
  const missing = []
  const covered = []
  const usedRegistryIds = new Set()
  for (const exp of expectedModels) {
    const hit = registryModels.find((m) => registryIdCovers(m.id, exp.id))
    if (hit) { covered.push({ id: exp.id, by: hit.id }); usedRegistryIds.add(hit.id) }
    else missing.push({ id: exp.id, label: exp.label })
  }
  // Claude models we offer that the list no longer names — flagged, not fatal.
  // Excluded: non-Claude entries (the codex family, not the list's business),
  // entries no picker offers (`pickable: false`), `articleExempt` entries
  // (carried deliberately), and overlay entries carrying
  // `provenance` (Sentinel/user additions, necessarily absent from a snapshot
  // frozen before them). Mirrors evaluateModelCoverage in
  // src/shared/model-registry.ts — tests/unit/model-coverage-parity.test.ts
  // holds the two to identical verdicts (#385).
  const extra = registryModels
    .filter((m) => typeof m.id === 'string' && m.id.startsWith('claude-')
      && !usedRegistryIds.has(m.id) && m.pickable !== false && m.articleExempt !== true && !m.provenance)
    .map((m) => ({ id: m.id, label: m.label }))
  return {
    ok: missing.length === 0,
    reason: missing.length === 0 ? null : `${missing.length} model(s) of the Claude model list are not in the registry`,
    missing, extra, covered,
  }
}

/** How old a hand-copied model list may get before the gate says so (#844). */
export const MODEL_LIST_STALE_DAYS = 90

/** What is wrong with a copied list's date, for a warning line; else null. */
function modelListAge(fetchedAt, now) {
  const read = typeof fetchedAt === 'string' ? Date.parse(fetchedAt) : NaN
  if (!Number.isFinite(read)) return 'has no date (fetchedAt)'
  const days = Math.floor((now - read) / 86_400_000)
  return days > MODEL_LIST_STALE_DAYS ? `was last read ${days} days ago (${fetchedAt})` : null
}

/**
 * The Codex half's verdict (P3.8, row 39): the list the
 * supported Codex CLI offers against the registry's codex-family models; a
 * listed id with no registry row is reported, not fatal. A copy of
 * evaluateCodexModelCoverage in src/shared/model-registry.ts (this script runs
 * before `npm ci` and cannot import it); tests/unit/model-coverage-parity.test.ts
 * holds the two to identical verdicts.
 *
 * @param {object} input
 * @param {{models:Array<{id:string,family?:string,label?:string,pickable?:boolean,provenance?:object}>}} input.registry
 * @param {{models:Array<{id:string,label?:string}>,cliVersions?:string[],fetchedAt?:string}|null|undefined} input.expected
 * @returns {ModelsVerdict}
 */
export function evaluateCodexModels({ registry, expected }) {
  const usable = (m) => !!m && typeof m.id === 'string' && m.id.length > 0
  // Round 2 (GS): a file whose `models` is not a list reads as empty (fail
  // closed); an id listed twice covers nothing (the pickers would disagree
  // about it); only an id the Codex picker offers covers one.
  const entries = (registry && Array.isArray(registry.models) ? registry.models : []).filter(usable)
  const count = new Map()
  for (const m of entries) count.set(m.id, (count.get(m.id) || 0) + 1)
  const expectedModels = (expected && Array.isArray(expected.models) ? expected.models : []).filter(usable)
  const listed = new Set(expectedModels.map((m) => m.id))
  const duplicates = [...count].filter(([id, n]) => n > 1
    && (listed.has(id) || entries.some((m) => m.id === id && m.family === CODEX_FAMILY))).map(([id]) => id)
  const codexModels = entries.filter((m) => m.family === CODEX_FAMILY && m.pickable !== false
    && isCodexModelId(m.id) && count.get(m.id) === 1)
  // Fail closed, as the Claude half: a list with nothing in it must not pass.
  if (expectedModels.length === 0) {
    return {
      ok: false,
      reason: 'the expected Codex models list is empty or missing, so the registry cannot be verified (fail closed)',
      missing: [], extra: [], covered: [],
    }
  }
  // The names a Claude model answers to (its id and its
  // aliases); a listed id among them is one the Codex picker never offers.
  const claudeNames = new Set()
  for (const m of entries) {
    if (m.family === CODEX_FAMILY) continue
    claudeNames.add(m.id)
    if (Array.isArray(m.aliases)) for (const a of m.aliases) if (typeof a === 'string') claudeNames.add(a)
  }
  const missing = []
  const covered = []
  const taken = []
  for (const exp of expectedModels) {
    const hit = codexModels.find((m) => m.id === exp.id)
    if (hit) covered.push({ id: exp.id, by: hit.id })
    else missing.push({ id: exp.id, label: exp.label })
    if (claudeNames.has(exp.id) && !duplicates.includes(exp.id)) taken.push(exp.id)
  }
  // A pickable Codex model the list no longer names -- flagged, not fatal.
  // Overlay entries (they carry `provenance`) are never flagged: a model the
  // overlay just added is necessarily absent from a list read before it.
  const extra = codexModels
    .filter((m) => !listed.has(m.id) && !m.provenance)
    .map((m) => ({ id: m.id, label: m.label }))
  // A listed model with no registry row (`missing`) is not fatal: the Codex
  // picker offers the installed Codex's own list.
  return {
    ok: duplicates.length === 0 && taken.length === 0,
    reason: duplicates.length > 0 ? `${duplicates.length} Codex model id(s) are listed more than once in the registry`
      : taken.length > 0 ? `${taken.length} model(s) the Codex CLI lists have the id or alias of a Claude model in the registry` : null,
    missing, extra, covered, duplicates, taken,
  }
}

// -- the macOS floor (check 4) --

/** A release tag's ordering parts; a copy of parseTag in src/main/github-update.ts. */
function parseReleaseTag(tag) {
  const m = String(tag).replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-(beta|rc)(?:\.(\d+))?)?$/)
  if (!m) return null
  const [, maj, min, pat, pre, preN] = m
  const rank = pre === 'beta' ? 2 : pre === 'rc' ? 3 : Number.POSITIVE_INFINITY
  return [parseInt(maj, 10), parseInt(min, 10), parseInt(pat, 10), rank, pre && preN ? parseInt(preN, 10) : 0]
}

/** Tag order; a copy of compareTags in src/main/github-update.ts (an unparsable tag sorts first). */
function compareReleaseTags(a, b) {
  const x = parseReleaseTag(a)
  const y = parseReleaseTag(b)
  if (!x && !y) return 0
  if (!x) return -1
  if (!y) return 1
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/**
 * The macOS major the release `tag` needs under `floors` (the `floors` of
 * resources/macos-release-floors.json); 0 for none. A copy of macosFloorForTag
 * in src/main/github-update.ts (this script runs before `npm ci`);
 * tests/unit/main/update-macos-floor.test.ts holds the two to the same answer
 * for every tag. A bare `-beta` tag also carries its final version's floor:
 * release.yml cuts it from that version on the beta channel.
 */
export function macosFloorForTag(tag, floors) {
  const bare = /^v(\d+\.\d+\.\d+)-beta$/.exec(String(tag))
  const tags = bare ? [String(tag), `v${bare[1]}`] : [String(tag)]
  let floor = 0
  for (const t of tags) {
    for (const f of floors || []) {
      if (compareReleaseTags(t, f.fromTag) >= 0 && f.macosMajor > floor) floor = f.macosMajor
    }
  }
  return floor
}

/**
 * The Electron version the build installs: package-lock.json's resolved
 * `packages["node_modules/electron"].version`, an exact version, never the
 * range package.json allows. Undefined when the lock names none.
 *
 * @param {{packages?: Record<string, any>}|null|undefined} lock   package-lock.json
 * @returns {string|undefined}
 */
export function electronVersionOf(lock) {
  const entry = lock && lock.packages && lock.packages['node_modules/electron']
  return entry && typeof entry.version === 'string' ? entry.version : undefined
}

/**
 * The Electron version main hands check 4: read from the lock file at
 * `lockPath` (electronVersionOf); undefined when it cannot be read, which the
 * check refuses (fail closed).
 *
 * @param {string} [lockPath]
 * @returns {string|undefined}
 */
export function readElectronVersion(lockPath = DEFAULT_LOCK_PATH) {
  try { return electronVersionOf(JSON.parse(fs.readFileSync(lockPath, 'utf-8'))) } catch { return undefined }
}

/** An exact version (`44.5.1`, `45.0.0-beta.3`), never a range; group 1 is its major. */
const EXACT_VERSION = /^(\d+)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * The macOS floor verdict for cutting `version` (the tag without its `v`) with
 * `electronVersion` (the exact version package-lock.json resolves): the floor
 * its Electron needs (the highest `macosMajor` of the entries at or below its
 * major) against the floor the updater gives the tag. Only a stable, beta or
 * rc tag is offered by an updater; any other is not held to a floor. Every
 * entry of `floors` must be readable (a release tag, an Electron major and a
 * macOS major) and the version must be exact; anything else is refused (fail
 * closed).
 *
 * @param {object} input
 * @param {string} input.version
 * @param {string|null} [input.electronVersion]
 * @param {unknown} [input.floors]   resources/macos-release-floors.json
 * @returns {MacosVerdict}
 */
export function evaluateMacosFloor({ version, electronVersion, floors }) {
  const tag = `v${version}`
  const list = floors && typeof floors === 'object' && Array.isArray(floors.floors) ? floors.floors : []
  const base = { tag, offered: true, electronMajor: null, needed: null, floor: null }
  if (list.length === 0) {
    return { ...base, ok: false, reason: 'resources/macos-release-floors.json lists no floors, so the release cannot be checked (fail closed)' }
  }
  const bad = list.findIndex((f) => !(f && typeof f.fromTag === 'string' && parseReleaseTag(f.fromTag)
    && Number.isInteger(f.electronMajor) && f.electronMajor > 0 && Number.isInteger(f.macosMajor) && f.macosMajor > 0))
  if (bad >= 0) {
    return { ...base, ok: false, reason: `resources/macos-release-floors.json entry ${bad + 1} cannot be read (${JSON.stringify(list[bad] ?? null)}), so the release cannot be checked (fail closed)` }
  }
  const m = EXACT_VERSION.exec(String(electronVersion ?? ''))
  if (!m) {
    return { ...base, ok: false, reason: `cannot read the Electron version package-lock.json resolves (${JSON.stringify(electronVersion ?? null)}), so the release cannot be checked (fail closed)` }
  }
  const electronMajor = parseInt(m[1], 10)
  const needed = Math.max(0, ...list.filter((f) => f.electronMajor <= electronMajor).map((f) => f.macosMajor))
  if (!/^v\d+\.\d+\.\d+(?:-(?:beta|rc)(?:\.\d+)?)?$/.test(tag)) {
    return { ...base, ok: true, reason: null, offered: false, electronMajor, needed, floor: null }
  }
  const floor = macosFloorForTag(tag, list)
  const ok = floor >= needed
  return {
    ...base, ok, electronMajor, needed, floor,
    reason: ok ? null : `Electron ${electronMajor} needs macOS ${needed}, but ${tag} has ${floor ? `a macOS floor of ${floor}` : 'no macOS floor'} in resources/macos-release-floors.json`,
  }
}

// -- the WP1 binding's neutral paths (shared with tests/wp1/binding.ts) --

/** The WP1 traceability manifest. */
export const MANIFEST_PATH = 'tests/wp1/traceability.json'

// What may change after the WP1 binding without breaking it: the manifest
// (the commit that records boundHead edits it), and text that nothing in the
// app, its build or its packaged files reads: docs/ (the evidence files there
// are pinned again by each record's sha256), the running log, the ADRs and the
// top-level Markdown. Everything else breaks it: src, tests, scripts,
// resources, build, the workflows, package.json and its lockfile, every
// config, and any path added later, so a new kind of file is covered without
// anyone widening a list. The suite (tests/wp1/binding.ts) and this gate use
// this one list.
export const BINDING_NEUTRAL = [
  /^tests\/wp1\/traceability\.json$/,
  /^docs\//,
  /^CONTEXT\.d\//,
  /^architecture\/decisions\/[^/]+\.md$/,
  /^[^/]+\.md$/,
]

/** The changed paths that break the WP1 evidence binding. */
export function bindingBreaksOf(changed) {
  return changed.filter((p) => !BINDING_NEUTRAL.some((re) => re.test(p)))
}

/** The only binding-neutral paths a carry-forward lets change: Markdown, and
 *  the manifest. Any other file under a neutral prefix could be code nothing
 *  declares or counts. */
export const isCarryForwardNeutralFile = (p) => p === MANIFEST_PATH || /\.md$/.test(p)

// -- the carry-forward (check 5, ADR-027) --

/** @typedef {{ ok: boolean, applies: boolean, problems: string[], pr?: unknown, families?: Record<string, string[]>, head?: unknown, tag?: unknown, base?: unknown }} CarryForwardVerdict */

/** Check 5 applies only when the declaration carries forward to the version being cut. */
export function carryForwardApplies(version, declaration) {
  return !!declaration && typeof declaration === 'object' && declaration.targetVersion === version
}

/** A stable x.y.z version: the cuts the WP1 binding guards. */
const STABLE_VERSION_RE = /^\d+\.\d+\.\d+$/

/**
 * The WP1 binding as the gate reads it on its own, outside the suite, so a
 * test setup file cannot blind both (ADR-027). It applies to a stable cut, and
 * to any cut a committed declaration carries forward to. With that
 * declaration, the manifest's boundHead must be the declaration's
 * base.boundHead and the one the base's own manifest is bound to, every path
 * that breaks the binding since boundHead must be declared, every declared
 * path must have changed, and under a neutral path only Markdown and the
 * manifest may change. Without one, nothing that breaks the binding may have
 * changed. `binding` is what main read from git (readBinding).
 *
 * @param {{ version: string, declaration: any, binding?: { phase?: unknown, boundHead: string, changed: string[], baseBoundHead?: string|null } | null }} input
 * @returns {{ applies: boolean, ok: boolean, carried: boolean, problems: string[] }}
 */
export function evaluateBinding({ version, declaration, binding }) {
  const carried = carryForwardApplies(version, declaration)
  if (!carried && !STABLE_VERSION_RE.test(String(version))) return { applies: false, ok: true, carried, problems: [] }
  if (!binding || !Array.isArray(binding.changed)) return { applies: true, ok: false, carried, problems: ['the paths changed since the WP1 boundHead were not read'] }
  const breaks = bindingBreaksOf(binding.changed)
  const problems = []
  if (!carried) {
    if (breaks.length > 0) problems.push(`${breaks.length} path(s) that break the WP1 binding changed since boundHead ${binding.boundHead}, and no carry-forward declaration for this version is committed: ${breaks.join(', ')}`)
  } else {
    // The manifest's boundHead is a neutral field, so on its own it could be
    // moved to just before the declaration: it must be the one the
    // declaration names, and the one the base's own manifest is bound to.
    const base = declaration.base && typeof declaration.base === 'object' ? declaration.base : {}
    if (binding.boundHead !== base.boundHead) problems.push(`the manifest's boundHead ${binding.boundHead} is not the declaration's base.boundHead ${String(base.boundHead)}`)
    if (binding.baseBoundHead !== binding.boundHead) problems.push(`the manifest at the base ${String(base.commit)} is bound to ${binding.baseBoundHead || 'nothing'}, not ${binding.boundHead}`)
    const declared = (Array.isArray(declaration.paths) ? declaration.paths : []).map((e) => (e && typeof e === 'object' ? e.path : undefined))
    for (const p of breaks) if (!declared.includes(p)) problems.push(`${p} changed since boundHead and is not declared`)
    for (const p of declared) if (!breaks.includes(p)) problems.push(binding.changed.includes(p) ? `${p} is declared but is binding-neutral` : `${String(p)} is declared but did not change since boundHead`)
    for (const p of binding.changed) if (!breaks.includes(p) && !isCarryForwardNeutralFile(p)) problems.push(`${p} changed under a binding-neutral path but is not Markdown or the manifest`)
  }
  return { applies: true, ok: problems.length === 0, carried, problems }
}

/** The lines the binding check prints: a FAIL when it does not hold, an OK
 *  only for a carry-forward, and nothing for a cut it does not apply to or a
 *  qualified stable it passes, so those reports stay as they were. */
export function formatBinding(r) {
  if (!r || !r.applies) return []
  if (r.ok) return r.carried ? ['  OK    binding: every path that breaks the WP1 binding since boundHead is declared, and nothing else changed but Markdown and the manifest'] : []
  return ['  FAIL  binding: the paths changed since the WP1 boundHead do not hold (ADR-027)', ...r.problems.map((p) => `          - ${p}`)]
}

/**
 * What evaluateBinding needs, read from git at the commit being released:
 * the manifest's phase and boundHead, and every path changed since boundHead
 * (NUL-separated, renames unpaired); and, given the carried declaration, the
 * boundHead of the manifest at its base commit. A manifest that cannot be
 * read or names no 40-hex boundHead, or a diff git cannot give, throws
 * (cannot evaluate).
 *
 * @param {(args: string[]) => string} runGit   git's output; throws when git fails
 * @param {string|null} sha
 * @param {any} [declaration]   the committed declaration, when it carries this cut
 */
export function readBinding(runGit, sha, declaration = null) {
  const at = typeof sha === 'string' && SHA40_RE.test(sha) ? sha : 'HEAD'
  let manifest
  try {
    manifest = JSON.parse(String(runGit(['show', `${at}:${MANIFEST_PATH}`])))
  } catch (err) {
    throw new Error(`${MANIFEST_PATH} at ${at} cannot be read (${err && err.message ? err.message : err})`)
  }
  const boundHead = manifest && manifest.boundHead
  if (typeof boundHead !== 'string' || !SHA40_RE.test(boundHead)) throw new Error(`${MANIFEST_PATH} at ${at} names no 40-hex boundHead, so the WP1 binding cannot be read`)
  let diff
  try {
    diff = String(runGit(['diff', '--name-only', '--no-renames', '-z', `${boundHead}..${at}`]))
  } catch (err) {
    throw new Error(`the paths changed since the WP1 boundHead ${boundHead} cannot be read; run node scripts/wp1/fetch-ledger-commit.mjs first (${err && err.message ? err.message : err})`)
  }
  const out = { phase: manifest.phase, boundHead, changed: diff.split('\0').filter(Boolean) }
  // For a carried cut, the boundHead the base's own manifest is bound to (null
  // when the declaration names no 40-hex base commit, or that manifest none).
  if (declaration) {
    const baseCommit = declaration.base && typeof declaration.base === 'object' ? declaration.base.commit : undefined
    if (typeof baseCommit !== 'string' || !SHA40_RE.test(baseCommit)) out.baseBoundHead = null
    else {
      let baseManifest
      try {
        baseManifest = JSON.parse(String(runGit(['show', `${baseCommit}:${MANIFEST_PATH}`])))
      } catch (err) {
        throw new Error(`${MANIFEST_PATH} at the base ${baseCommit} cannot be read (${err && err.message ? err.message : err})`)
      }
      out.baseBoundHead = baseManifest && typeof baseManifest.boundHead === 'string' ? baseManifest.boundHead : null
    }
  }
  return out
}

/** The newest push run of ci.yml on this commit (by run number, then id), or null. */
export function latestCiRun(runs, sha) {
  const mine = (Array.isArray(runs) ? runs : []).filter((r) => r && r.head_sha === sha && r.event === 'push' && Number.isInteger(r.id))
  return mine.sort((a, b) => (a.run_number - b.run_number) || (a.id - b.id)).at(-1) ?? null
}

/**
 * The carry-forward verdict, over what GitHub answered (readCarryForwardApi).
 *
 * @param {object} input
 * @param {string} input.version
 * @param {string|null} input.sha          the commit being released
 * @param {any} input.declaration          tests/wp1/carry-forward.json as committed, or null
 * @param {any[]} [input.ciRuns]           actions/workflows/ci.yml/runs?head_sha={sha}&event=push, every page
 * @param {any[]} [input.ciJobs]           actions/runs/{newest run}/jobs?filter=latest, every page
 * @param {any} [input.releaseCommit]      git/commits/{sha}
 * @param {any} [input.pull]               pulls/{adversarial.pr}
 * @param {any[]} [input.comments]         issues/{adversarial.pr}/comments, every page
 * @param {any} [input.tagRef]             git/ref/tags/{base.tag}
 * @param {any} [input.tagObject]          git/tags/{sha}, when that tag is annotated
 * @param {any} [input.release]            releases/tags/{base.tag}
 * @param {any} [input.latestRelease]      releases/latest
 * @returns {CarryForwardVerdict}
 */
export function evaluateCarryForward({ version, sha, declaration, ciRuns, ciJobs, releaseCommit, pull, comments, tagRef, tagObject, release, latestRelease }) {
  if (!carryForwardApplies(version, declaration)) return { ok: true, applies: false, problems: [] }
  const problems = []
  const pr = declaration.adversarial && declaration.adversarial.pr
  const base = declaration.base && typeof declaration.base === 'object' ? declaration.base : {}
  if (typeof sha !== 'string' || !SHA40_RE.test(sha)) problems.push(`the release commit ${JSON.stringify(sha)} is not a 40-hex commit id`)
  // (a) ci.yml's newest push run on this commit, its latest attempt completed,
  // and its three Test jobs green; the run's other jobs do not gate.
  const run = latestCiRun(ciRuns, sha)
  const families = Object.fromEntries(TEST_OS_FAMILIES.map((f) => [f, []]))
  if (!run) problems.push(`no push run of ${CI_WORKFLOW} on ${sha}`)
  else {
    if (run.status !== 'completed') problems.push(`the ${CI_WORKFLOW} push run ${run.id} on ${sha} is ${run.status}, not completed`)
    const legs = (Array.isArray(ciJobs) ? ciJobs : []).filter((j) => j && j.run_id === run.id && TEST_JOB_RE.test(String(j.name)))
    for (const j of legs) families[TEST_JOB_RE.exec(j.name)[1]].push(j.name)
    for (const f of TEST_OS_FAMILIES) if (families[f].length === 0) problems.push(`no "Test (${f}-...)" job in the ${CI_WORKFLOW} push run ${run.id}`)
    for (const j of legs) if (j.status !== 'completed' || j.conclusion !== 'success') problems.push(`${j.name} in the ${CI_WORKFLOW} push run ${run.id} is ${j.status === 'completed' ? j.conclusion : j.status}, not green`)
  }
  // (b) the declared PR merged as this commit, a merge of its final head onto
  // the base, with a PASS at that head.
  const head = pull && pull.head ? pull.head.sha : undefined
  if (!Number.isInteger(pr) || pr <= 0) problems.push('the declaration names no ADR-009 PR (adversarial.pr)')
  else {
    if (!pull || pull.number !== pr || pull.merged !== true || pull.merge_commit_sha !== sha) problems.push(`PR #${pr} is not merged as ${sha}`)
    const parents = releaseCommit && releaseCommit.sha === sha && Array.isArray(releaseCommit.parents) ? releaseCommit.parents.map((p) => p && p.sha) : null
    if (!parents || parents.length !== 2 || parents[0] !== base.commit || typeof head !== 'string' || parents[1] !== head) {
      problems.push(`the release commit ${sha} is not a merge of PR #${pr}'s head ${head} onto the base ${base.commit}: its parents are ${parents ? parents.join(', ') || 'none' : 'unknown'}`)
    }
    const markers = (Array.isArray(comments) ? comments : [])
      .filter((c) => c && TRUSTED_ASSOCIATIONS.includes(c.author_association))
      .map((c) => ({ c, m: MARKER_RE.exec(String(c.body ?? '').split(/\r?\n/)[0]) }))
      .filter(({ m }) => m && m[2] === String(pr))
      .sort((a, b) => (Date.parse(a.c.created_at) - Date.parse(b.c.created_at)) || (a.c.id - b.c.id))
    const latest = markers.at(-1)
    if (!latest) problems.push(`PR #${pr} has no ADR-009 verdict marker from an owner, member or collaborator`)
    else if (latest.m[1] !== 'PASS') problems.push(`the latest ADR-009 verdict on PR #${pr} is ${latest.m[1]}`)
    else if (latest.m[3] !== head) problems.push(`the ADR-009 PASS on PR #${pr} is for ${latest.m[3]}, not its final head ${head}`)
  }
  // (c) the base tag is a published release that release.yml made (its
  // author is the workflow's token, not a person), the repository's latest
  // (so a release published on a fake base is not one unless it is the
  // newest), and it is the base commit.
  if (!release || release.tag_name !== base.tag || release.draft !== false || release.prerelease !== false) {
    problems.push(`${base.tag} is not a published release (a GitHub release of that tag that is neither a draft nor a prerelease)`)
  } else if (!release.author || typeof release.author !== 'object' || release.author.login !== RELEASE_AUTHOR) {
    problems.push(`${base.tag}'s release was not published by the release workflow (its author is ${release.author && release.author.login ? release.author.login : 'unknown'}, not ${RELEASE_AUTHOR})`)
  }
  if (!latestRelease || latestRelease.tag_name !== base.tag) {
    problems.push(`${base.tag} is not the repository's latest release (that is ${latestRelease && latestRelease.tag_name ? latestRelease.tag_name : 'unknown'})`)
  }
  const obj = tagRef && tagRef.ref === `refs/tags/${base.tag}` ? tagRef.object : null
  const commit = !obj ? null
    : obj.type === 'commit' ? obj.sha
      : obj.type === 'tag' && tagObject && tagObject.sha === obj.sha && tagObject.object && tagObject.object.type === 'commit' ? tagObject.object.sha : null
  if (typeof base.commit !== 'string' || !SHA40_RE.test(base.commit) || commit !== base.commit) problems.push(`${base.tag} is ${commit || 'not a tag of a commit'}, not the declared base ${base.commit}`)
  return { ok: problems.length === 0, applies: true, problems, pr, families, head, tag: base.tag, base: base.commit }
}

/** Versions as a sentence names them: "a", "a and b", "a, b and c". @param {string[]} versions */
function versionList(versions) {
  return versions.length > 1 ? `${versions.slice(0, -1).join(', ')} and ${versions[versions.length - 1]}` : versions.join('')
}

/**
 * Render the verdicts as the lines the gate prints; a verdict left out prints nothing.
 *
 * @param {object} input
 * @param {string} input.version
 * @param {string|null} [input.repo]
 * @param {MilestoneVerdict|null} [input.milestoneResult]
 * @param {ModelsVerdict|null} [input.modelsResult]
 * @param {{source?:string,fetchedAt?:string}|null} [input.expectedMeta]
 * @param {ModelsVerdict|null} [input.codexResult]
 * @param {{cliVersions?:string[],fetchedAt?:string}|null} [input.codexMeta]
 * @param {MacosVerdict|null} [input.macosResult]
 * @param {number} [input.now]   the time a list's age is measured at
 * @returns {string[]}
 */
export function formatReport({ version, repo, milestoneResult, modelsResult, expectedMeta, codexResult, codexMeta, macosResult, now = Date.now() }) {
  const out = []
  out.push(`Release gate for v${version}${repo ? ` (${repo})` : ''}`)
  out.push('')
  // ── milestone
  if (milestoneResult) {
    const mr = milestoneResult
    if (mr.ok) {
      out.push(`  OK    milestone "${version}" (#${mr.milestone.number}) has no outstanding issues` +
        ((mr.shipped || []).length ? ` (${mr.shipped.length} shipping in this release: ${mr.shipped.map((i) => `#${i.number}`).join(' ')})` : '') +
        (mr.excluded.length ? ` (${mr.excluded.length} excluded by the owner: ${mr.excluded.map((i) => `#${i.number}`).join(' ')})` : ''))
    } else {
      out.push(`  FAIL  milestone: ${mr.reason}`)
      for (const i of mr.blocking) out.push(`          #${i.number}  ${i.title}${i.labels.length ? `  [${i.labels.join(', ')}]` : ''}`)
      if ((mr.shipped || []).length) out.push(`          (in-beta/in-release, shipping in this release: ${mr.shipped.map((i) => `#${i.number}`).join(' ')})`)
      if (mr.excluded.length) out.push(`          (excluded, not counted: ${mr.excluded.map((i) => `#${i.number}`).join(' ')})`)
      if (mr.milestone) out.push(`          Merge their fixes (label "${IN_BETA_LABEL}"), close them, move them to a later milestone, or have the owner label them "${EXCLUDED_LABEL}".`)
    }
  }
  // ── models
  if (modelsResult) {
    const r = modelsResult
    const src = expectedMeta && expectedMeta.source ? ` per ${expectedMeta.source}` : ''
    const at = expectedMeta && expectedMeta.fetchedAt ? ` (fixture fetched ${expectedMeta.fetchedAt})` : ''
    if (r.ok) out.push(`  OK    model registry covers all ${r.covered.length} supported Claude Code models${at}`)
    else {
      out.push(`  FAIL  model registry: ${r.reason}${src}${at}`)
      for (const m of r.missing) out.push(`          - ${m.id}${m.label ? `  (${m.label})` : ''}   the list has it, resources/model-registry.json does not`)
      out.push('          Add the missing entries to resources/model-registry.json `models` (the pinned picker rows are derived')
      out.push('          from it, so no `dropdown` edit is needed) or refresh resources/claude-code-model-configuration.json')
      out.push('          if the source changed — that file says how.')
    }
    for (const m of r.extra) out.push(`  WARN  ${m.id}${m.label ? ` (${m.label})` : ''} is in the registry but the model list no longer names it — retired? (not fatal)`)
    const age = modelListAge(expectedMeta && expectedMeta.fetchedAt, now)
    if (age) out.push(`  WARN  the Claude model list ${age}: read the source again and refresh resources/claude-code-model-configuration.json (its $comment says how)`)
  }
  // -- Codex models (P3.8, row 39)
  if (codexResult) {
    const r = codexResult
    const versions = codexMeta && Array.isArray(codexMeta.cliVersions) && codexMeta.cliVersions.length
      ? ` Codex ${versionList(codexMeta.cliVersions)}` : ' the Codex CLI'
    const at = codexMeta && codexMeta.fetchedAt ? ` (list read ${codexMeta.fetchedAt})` : ''
    const listedCount = r.covered.length + r.missing.length
    if (r.ok) out.push(`  OK    Codex models: ${listedCount} model(s)${versions} lists${at}; the registry has a row for ${r.covered.length}, and the picker offers each model from the installed Codex's own list`)
    else out.push(`  FAIL  Codex models: ${r.reason}${at}`)
    for (const id of r.taken || []) out.push(`          - ${id}   a Claude model in resources/model-registry.json has this id or alias, so the Codex picker cannot offer it: rename or remove that entry`)
    for (const id of r.duplicates || []) out.push(`          ${id} is listed more than once in resources/model-registry.json: keep one entry, in the codex family`)
    if (r.ok) for (const m of r.missing) out.push(`  INFO  ${m.id}${m.label ? ` (${m.label})` : ''} has no registry row: the picker offers it from the installed Codex's own list`)
    for (const m of r.extra) out.push(`  WARN  ${m.id}${m.label ? ` (${m.label})` : ''} is a Codex model in the registry but the Codex list no longer names it: retired? (not fatal)`)
    const age = modelListAge(codexMeta && codexMeta.fetchedAt, now)
    if (age) out.push(`  WARN  the Codex model list ${age}: read the Codex CLI's model catalogue again and refresh resources/codex-model-catalogue.json`)
  }
  // -- the macOS floor (check 4)
  if (macosResult) {
    const r = macosResult
    if (!r.ok) {
      out.push(`  FAIL  macOS floor: ${r.reason}`)
      out.push('          The updater would offer this release to Macs that cannot open it. Cut it under a version at or')
      out.push('          after the entry for this Electron in resources/macos-release-floors.json, or add the entry.')
    } else if (!r.offered) out.push(`  OK    macOS floor: ${r.tag} is not a tag the updater offers`)
    else if (r.needed > 0) out.push(`  OK    macOS floor: ${r.tag} needs macOS ${r.floor} or later, as Electron ${r.electronMajor} does`)
    else out.push(`  OK    macOS floor: Electron ${r.electronMajor} needs no macOS floor`)
  }
  return out
}

/**
 * The lines check 5 prints after the others; nothing when it does not apply.
 *
 * @param {CarryForwardVerdict|null} carryResult
 * @returns {string[]}
 */
export function formatCarryForward(carryResult) {
  if (!carryResult || !carryResult.applies) return []
  const r = carryResult
  if (r.ok) return [`  OK    carry-forward: ${CI_WORKFLOW} push run completed, Test green on ${TEST_OS_FAMILIES.join(', ')}; PR #${r.pr} merged as this commit onto the base, ADR-009 PASS at its head ${String(r.head).slice(0, 12)}; ${r.tag} is the latest published release, at ${String(r.base).slice(0, 12)}`]
  return ['  FAIL  carry-forward: tests/wp1/carry-forward.json does not hold on GitHub (ADR-027)', ...r.problems.map((p) => `          - ${p}`)]
}

// ── GitHub access ───────────────────────────────────────────────────

export function resolveToken(env = process.env, runGh = (args) => execFileSync('gh', args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] })) {
  const fromEnv = env.GITHUB_TOKEN || env.GH_TOKEN
  if (fromEnv) return fromEnv
  try { return String(runGh(['auth', 'token'])).trim() || null } catch { return null }
}

/**
 * Minimal paginated GET against api.github.com. Throws on non-2xx.
 *
 * @param {string} pathAndQuery
 * @param {{ token?: string|null, fetchImpl?: typeof fetch, perPage?: number, maxPages?: number }} [options]
 * @returns {Promise<any[]>}
 */
export async function githubListAll(pathAndQuery, { token, fetchImpl = globalThis.fetch, perPage = 100, maxPages = 20 } = {}) {
  const all = []
  for (let page = 1; page <= maxPages; page++) {
    const sep = pathAndQuery.includes('?') ? '&' : '?'
    const chunk = await githubGet(`${pathAndQuery}${sep}per_page=${perPage}&page=${page}`, { token, fetchImpl })
    if (!Array.isArray(chunk)) throw new Error(`GitHub API returned a non-array for ${pathAndQuery}`)
    all.push(...chunk)
    if (chunk.length < perPage) break
  }
  return all
}

/**
 * One GET against api.github.com, parsed. Throws on non-2xx.
 *
 * @param {string} pathAndQuery
 * @param {{ token?: string|null, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<any>}
 */
export async function githubGet(pathAndQuery, { token, fetchImpl = globalThis.fetch } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ccc-release-gate', 'X-GitHub-Api-Version': '2022-11-28' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetchImpl(`https://api.github.com${pathAndQuery}`, { headers })
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${pathAndQuery.replace(/[?&]per_page=.*$/, '')}`)
  return res.json()
}

/**
 * Every item of a listing that GitHub pages with a total_count (workflow runs,
 * jobs): pages are read until exactly total_count items are in hand. A short
 * or empty page before that, more items than the count, a count that changes
 * between pages, or more pages than maxPages, throws (cannot evaluate).
 */
export async function listCounted(get, pathAndQuery, key, { perPage = 100, maxPages = 10 } = {}) {
  const items = []
  let total = null
  for (let page = 1; page <= maxPages; page++) {
    const r = await get(`${pathAndQuery}${pathAndQuery.includes('?') ? '&' : '?'}per_page=${perPage}&page=${page}`)
    if (!r || !Array.isArray(r[key]) || !Number.isInteger(r.total_count)) throw new Error(`GitHub API returned no ${key} list for ${pathAndQuery}`)
    if (total === null) total = r.total_count
    else if (r.total_count !== total) throw new Error(`GitHub API changed the ${key} total_count of ${pathAndQuery} between pages`)
    items.push(...r[key])
    if (items.length === total) return items
    if (items.length > total || r[key].length < perPage) throw new Error(`GitHub API listed ${items.length} ${key} for ${pathAndQuery}, but its total_count is ${total}`)
  }
  throw new Error(`more than ${perPage * maxPages} ${key} for ${pathAndQuery}`)
}

/**
 * Every item of a plain paged listing (an array per page, oldest first, such
 * as a PR's comments), until a short page. More than maxPages full pages
 * throws: the newest items could be missing, so the list is not read.
 */
export async function listPages(get, pathAndQuery, { perPage = 100, maxPages = 20 } = {}) {
  const all = []
  for (let page = 1; page <= maxPages; page++) {
    const chunk = await get(`${pathAndQuery}${pathAndQuery.includes('?') ? '&' : '?'}per_page=${perPage}&page=${page}`)
    if (!Array.isArray(chunk)) throw new Error(`GitHub API returned a non-array for ${pathAndQuery}`)
    all.push(...chunk)
    if (chunk.length < perPage) return all
  }
  throw new Error(`more than ${perPage * maxPages} items for ${pathAndQuery}: the newest could be missing, so the list is not read`)
}

/**
 * What check 5 reads from GitHub, for evaluateCarryForward. A value the
 * declaration gives in the wrong shape is never sent; the verdict refuses it.
 *
 * @param {{ repo: string, sha: string|null, declaration: any, get: (p: string) => Promise<any> }} input
 */
export async function readCarryForwardApi({ repo, sha, declaration, get }) {
  const pr = declaration && declaration.adversarial && declaration.adversarial.pr
  const tag = declaration && declaration.base && declaration.base.tag
  const out = {}
  if (typeof sha === 'string' && SHA40_RE.test(sha)) {
    out.ciRuns = await listCounted(get, `/repos/${repo}/actions/workflows/${CI_WORKFLOW}/runs?head_sha=${sha}&event=push`, 'workflow_runs')
    const run = latestCiRun(out.ciRuns, sha)
    if (run) out.ciJobs = await listCounted(get, `/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest`, 'jobs')
    out.releaseCommit = await get(`/repos/${repo}/git/commits/${sha}`)
  }
  if (Number.isInteger(pr) && pr > 0) {
    out.pull = await get(`/repos/${repo}/pulls/${pr}`)
    out.comments = await listPages(get, `/repos/${repo}/issues/${pr}/comments`)
  }
  if (typeof tag === 'string' && /^v\d+\.\d+\.\d+$/.test(tag)) {
    out.tagRef = await get(`/repos/${repo}/git/ref/tags/${tag}`)
    const o = out.tagRef && out.tagRef.object
    if (o && o.type === 'tag' && SHA40_RE.test(String(o.sha))) out.tagObject = await get(`/repos/${repo}/git/tags/${o.sha}`)
    out.release = await get(`/repos/${repo}/releases/tags/${tag}`)
    out.latestRelease = await get(`/repos/${repo}/releases/latest`)
  }
  return out
}

/**
 * The carry-forward declaration in HEAD's tree, read from git and never from
 * the working tree. Shared by this gate and the suite (tests/wp1/binding.ts),
 * so the two cannot drift. A path that is the declaration's in another case
 * (the full path compared ignoring case, as a case-insensitive file system
 * sees it) is a problem, and so is an entry at the path that is not a plain
 * file; a file of the same name in another folder is not the declaration and
 * is ignored. `present` says whether HEAD has the exact path; `text` is its
 * content when it is a plain file. A git that cannot list the tree throws.
 *
 * @param {(args: string[]) => { status: number|null, stdout: string, stderr?: string }} git
 * @returns {{ present: boolean, text: string|null, problems: string[] }}
 */
export function scanCommittedCarryForward(git) {
  const r = git(['ls-tree', '-r', '-z', '--full-tree', 'HEAD'])
  if (r.status !== 0) throw new Error(`git ls-tree HEAD exited ${r.status}: ${r.stderr ?? ''}`)
  const lower = CARRY_FORWARD_PATH.toLowerCase()
  const problems = []
  let entry = null
  for (const rec of r.stdout.split('\0').filter(Boolean)) {
    const tab = rec.indexOf('\t')
    const [mode, type] = rec.slice(0, tab).split(' ')
    const p = rec.slice(tab + 1)
    if (p === CARRY_FORWARD_PATH) entry = { mode, type }
    else if (p.toLowerCase() === lower) problems.push(`${p} at HEAD is ${CARRY_FORWARD_PATH} in another case: remove or rename it`)
  }
  if (entry === null) return { present: false, text: null, problems }
  if (entry.mode !== '100644' || entry.type !== 'blob') return { present: true, text: null, problems: [...problems, `${CARRY_FORWARD_PATH} at HEAD is not a plain file (mode ${entry.mode})`] }
  const s = git(['show', `HEAD:${CARRY_FORWARD_PATH}`])
  if (s.status !== 0) throw new Error(`git show HEAD:${CARRY_FORWARD_PATH} exited ${s.status}: ${s.stderr ?? ''}`)
  return { present: true, text: s.stdout, problems }
}

/**
 * The gate's reading of the committed declaration (scanCommittedCarryForward):
 * the parsed declaration, or null when HEAD has none. A problem the scan
 * finds, or text that is not JSON (a byte order mark, conflict markers),
 * throws, naming the file, so main cannot evaluate the cut.
 *
 * @param {(args: string[]) => string} [runGit]   git's output; throws when git fails
 */
export function readCommittedCarryForward(runGit = defaultRunGit) {
  const git = (args) => {
    try { return { status: 0, stdout: String(runGit(args)) } } catch (err) { return { status: 1, stdout: '', stderr: err && err.message ? err.message : String(err) } }
  }
  const { text, problems } = scanCommittedCarryForward(git)
  if (problems.length > 0) throw new Error(problems.join('; '))
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch (err) {
    throw new Error(`${CARRY_FORWARD_PATH} at HEAD is not valid JSON (${err && err.message ? err.message : err}): fix it, or delete a declaration left from an earlier release`)
  }
}

function defaultRunGit(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 })
}

/** `owner/name` from a GitHub URL (https, ssh, or git+https), else null. */
export function repoFromUrl(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s.]+?)(?:\.git)?(?:\/|$)/.exec(String(url || '').trim())
  return m ? `${m[1]}/${m[2]}` : null
}

export function repoFromPackageJson(pkg) {
  const r = pkg && pkg.repository
  return repoFromUrl(typeof r === 'string' ? r : r && r.url)
}

/** Local fallback: the checkout's origin remote (release.js runs from a clone; CI has $GITHUB_REPOSITORY). */
export function repoFromGitRemote(runGit = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] })) {
  try { return repoFromUrl(runGit(['remote', 'get-url', 'origin'])) } catch { return null }
}

// ── the gate ────────────────────────────────────────────────────────

/**
 * Run the checks. Everything external is injectable so the verdict logic is
 * testable with no network: `listAll(path)` must return the parsed JSON array
 * for a GitHub REST list endpoint. `codexExpected` is the Codex half's list
 * (resources/codex-model-catalogue.json); a caller that leaves it out is
 * refused, as an empty list is (fail closed). `electronVersion` (the exact
 * version package-lock.json resolves) and `macosFloors`
 * (resources/macos-release-floors.json) feed the macOS floor check; a caller
 * that leaves either out is refused too. `carryForward` (the declaration, or
 * null) decides whether check 5 applies; when it does, `readCarryForward`
 * reads GitHub for the commit `sha`, and a caller that gives no reader
 * cannot be evaluated (fail closed). Its verdict is printed after the others
 * and decides the exit code with them.
 *
 * @param {object} [input]
 * @param {string} [input.version]          the milestone title, e.g. "2.1.0-beta.17"
 * @param {string|null} [input.repo]        `owner/name`
 * @param {(path: string) => Promise<any[]>} [input.listAll]   a GitHub REST list call
 * @param {object|null} [input.registry]    resources/model-registry.json
 * @param {object|null} [input.expected]    resources/claude-code-model-configuration.json
 * @param {object|null} [input.codexExpected]   resources/codex-model-catalogue.json
 * @param {string} [input.electronVersion]
 * @param {unknown} [input.macosFloors]     resources/macos-release-floors.json
 * @param {any} [input.carryForward]        tests/wp1/carry-forward.json, or null
 * @param {string|null} [input.sha]         the commit being released
 * @param {(input: { repo: string, sha: string|null, declaration: any }) => Promise<object>} [input.readCarryForward]
 * @param {{ phase?: unknown, boundHead: string, changed: string[] }|null} [input.binding]   readBinding's answer, for evaluateBinding
 * @param {number} [input.now]              the time a model list's age is measured at
 * @param {(line: string) => void} [input.log]
 * @returns {Promise<{ exitCode: number, lines: string[], milestoneResult: MilestoneVerdict|null, modelsResult: ModelsVerdict|null, codexResult: ModelsVerdict|null, macosResult: MacosVerdict|null }>}
 */
export async function runGate({
  version,
  repo,
  listAll,
  registry,
  expected,
  codexExpected,
  electronVersion,
  macosFloors,
  carryForward = null,
  sha = null,
  readCarryForward,
  binding = null,
  now = Date.now(),
  log = (s) => console.log(s),
} = {}) {
  const bindingResult = evaluateBinding({ version, declaration: carryForward, binding })
  const lines = []
  let milestoneResult = null
  let modelsResult = null
  let codexResult = null
  let macosResult = null
  let carryResult = null
  let cannotEvaluate = null

  if (!version) cannotEvaluate = 'no version given and none readable from package.json'
  else if (!repo) cannotEvaluate = 'cannot determine the GitHub repo (set GITHUB_REPOSITORY, pass --repo, or run from a clone with an origin remote)'

  if (!cannotEvaluate) {
    try {
      const milestones = await listAll(`/repos/${repo}/milestones?state=all`)
      const ms = milestones.find((m) => m && String(m.title).trim() === String(version).trim())
      const issues = ms ? await listAll(`/repos/${repo}/issues?milestone=${ms.number}&state=open`) : []
      milestoneResult = evaluateMilestone({ version, milestones, issues })
    } catch (err) {
      cannotEvaluate = `could not read the milestone from GitHub: ${err && err.message ? err.message : err}`
    }
  }

  if (!cannotEvaluate) {
    try {
      modelsResult = evaluateModels({ registry, expected })
      codexResult = evaluateCodexModels({ registry, expected: codexExpected })
      macosResult = evaluateMacosFloor({ version, electronVersion, floors: macosFloors })
    } catch (err) {
      cannotEvaluate = `could not evaluate the model registry or the macOS floor: ${err && err.message ? err.message : err}`
    }
  }

  if (!cannotEvaluate && carryForwardApplies(version, carryForward)) {
    try {
      if (typeof readCarryForward !== 'function') throw new Error('no GitHub reader was given')
      carryResult = evaluateCarryForward({ version, sha, declaration: carryForward, ...(await readCarryForward({ repo, sha, declaration: carryForward })) })
    } catch (err) {
      cannotEvaluate = `could not read the carry-forward evidence from GitHub: ${err && err.message ? err.message : err}`
    }
  }

  if (cannotEvaluate) {
    lines.push(`Release gate for v${version || '?'}: CANNOT EVALUATE — ${cannotEvaluate}`)
    lines.push('An unevaluated gate is a refused gate. Fix the cause and re-run.')
    for (const l of lines) log(l)
    return { exitCode: EXIT_CANNOT_EVALUATE, lines, milestoneResult, modelsResult, codexResult, macosResult }
  }

  lines.push(...formatReport({ version, repo, milestoneResult, modelsResult, expectedMeta: expected, codexResult, codexMeta: codexExpected, macosResult, now }))
  lines.push(...formatCarryForward(carryResult))
  lines.push(...formatBinding(bindingResult))
  const ok = milestoneResult.ok && modelsResult.ok && codexResult.ok && macosResult.ok && (carryResult === null || carryResult.ok) && bindingResult.ok
  lines.push('')
  lines.push(ok ? `PASS  v${version} may be cut.` : `REFUSED  v${version} must not be cut until the FAIL lines above are cleared.`)
  for (const l of lines) log(l)
  return { exitCode: ok ? EXIT_OK : EXIT_REFUSED, lines, milestoneResult, modelsResult, codexResult, macosResult }
}

// ── CLI ─────────────────────────────────────────────────────────────

function argValue(argv, flag) {
  const i = argv.indexOf(flag)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf-8')) }

/**
 * The CLI. `io` is for tests: `runGit` (git's output, throwing on failure),
 * `run` (runGate) and `fetchImpl` (GitHub); each defaults to the real one.
 */
export async function main(argv = process.argv.slice(2), env = process.env, io = {}) {
  const { runGit = defaultRunGit, run = runGate, fetchImpl = globalThis.fetch } = io
  const pkg = readJson(path.join(ROOT, 'package.json'))
  const version = argValue(argv, '--version') || pkg.version
  const repo = argValue(argv, '--repo') || env.GITHUB_REPOSITORY || repoFromPackageJson(pkg) || repoFromGitRemote()
  const registryPath = argValue(argv, '--registry') || DEFAULT_REGISTRY_PATH
  const expectedPath = argValue(argv, '--expected') || DEFAULT_EXPECTED_PATH
  const codexExpectedPath = argValue(argv, '--codex-expected') || DEFAULT_CODEX_EXPECTED_PATH

  let registry, expected, codexExpected, macosFloors, carryForward
  try {
    registry = readJson(registryPath)
    expected = readJson(expectedPath)
    codexExpected = readJson(codexExpectedPath)
    macosFloors = readJson(DEFAULT_MACOS_FLOORS_PATH)
    carryForward = readCommittedCarryForward(runGit)
  } catch (err) {
    console.error(`Release gate: CANNOT EVALUATE — ${err.message}`)
    return EXIT_CANNOT_EVALUATE
  }

  const token = resolveToken(env)
  if (!token) console.error('Release gate: no GITHUB_TOKEN/GH_TOKEN and `gh auth token` gave nothing — trying unauthenticated (public repo, rate-limited)')
  const listAll = (p) => githubListAll(p, { token, fetchImpl })
  const get = (p) => githubGet(p, { token, fetchImpl })
  let sha = env.GITHUB_SHA || null
  if (!sha) try { sha = String(runGit(['rev-parse', 'HEAD'])).trim() } catch { sha = null }
  // The WP1 binding, read from git on its own, only for the cuts it applies
  // to (a stable cut, or one a declaration carries): every other cut makes no
  // new call.
  let binding = null
  if (evaluateBinding({ version, declaration: carryForward, binding: null }).applies) {
    try {
      binding = readBinding(runGit, sha, carryForwardApplies(version, carryForward) ? carryForward : null)
    } catch (err) {
      console.error(`Release gate: CANNOT EVALUATE — ${err.message}`)
      return EXIT_CANNOT_EVALUATE
    }
  }
  const readCarryForward = (input) => readCarryForwardApi({ ...input, get })
  const { exitCode } = await run({ version, repo, listAll, registry, expected, codexExpected, electronVersion: readElectronVersion(), macosFloors, carryForward, sha, readCarryForward, binding })
  return exitCode
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (invokedDirectly) {
  // exitCode, not process.exit(): a hard exit while undici's keep-alive handle is
  // still closing trips a libuv assertion on Windows (exit 127, noisy, and it
  // hides the real code). Nothing else keeps the loop alive, so draining is safe.
  main().then(
    (code) => { process.exitCode = code },
    (err) => { console.error(`Release gate: CANNOT EVALUATE — ${err && err.stack ? err.stack : err}`); process.exitCode = EXIT_CANNOT_EVALUATE },
  )
}
