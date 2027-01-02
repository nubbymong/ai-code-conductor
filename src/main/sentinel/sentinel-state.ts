// Persistent Sentinel state: lastSeenCcVersion + findings (spec §5). Atomic
// writes; corrupt file -> empty state (fail-open invariant, spec §7).
import * as fs from 'fs'
import * as path from 'path'
import { atomicWriteFileSync } from '../atomic-write'
import { analysisFindingKey } from './sentinel-quote'
import { handledBy } from './sentinel-handled'
import { compareVersions } from '../../shared/version-order'
import { findingReachesUser } from '../../shared/sentinel-reachability'
import type { SentinelFinding, SentinelStateSnapshot, FindingStatus, SentinelProvider, SentinelHarnessRecord } from '../../shared/sentinel-types'
import { SENTINEL_PROVIDERS, SENTINEL_FAIL_CODES, emptyHarnessRecord } from '../../shared/sentinel-types'

/** An analysis finding's id: a Claude Code update's or a Codex update's. */
const ANALYSIS_ID = /^(cc|codex-update):/

/** 2.1.3-beta.34 (TK, B1): an open analysis finding the Sentinel panel does
 *  not count, of a shape only the analysis before the July 2026 rebuild made:
 *  no surface, and either severity info or a page tag (affectedFeature).
 *  Today's analysis gives every finding a surface and no page tag (a warning,
 *  before beta.39 a breaking one of severity high, or from 2.1.3-beta.42 a
 *  mild note of a deprecation, info), so no current finding is one of these;
 *  nothing ever closed the old ones, and they lit the page badges the panel
 *  had stopped listing. The gate is the panel's and the title-bar dot's own
 *  (findingReachesUser, with no context, as they call it): a finding they
 *  count is never one of these. */
export function isUnlistedLeftover(f: SentinelFinding): boolean {
  if (!f || f.status !== 'open' || typeof f.id !== 'string' || !ANALYSIS_ID.test(f.id)) return false
  if (findingReachesUser(f)) return false
  return f.surface == null && (f.severity === 'info' || (typeof f.affectedFeature === 'string' && f.affectedFeature.length > 0))
}

/** 2.1.3-beta.42 (#845): the analysis's mild note of a deprecation that still
 *  works: info, with the surface it names. It gives way to a warning of the
 *  same passage, and takes the place of one the app closed (upsertFinding). */
const isMildNote = (f: SentinelFinding): boolean => f.severity === 'info' && f.surface != null

/** A warning the app itself closed, as a change it is proven to handle
 *  (repairAtLoad's closedBy): never one the user dismissed or muted. */
const isClosedByApp = (f: SentinelFinding): boolean => f.severity !== 'info' && f.status === 'dismissed' && typeof f.closedBy === 'string'

/** Fixer 10: the most versions of one provider whose counts of unmatched
 *  analyses the file keeps (countUnverified). */
export const UNVERIFIED_VERSIONS_KEPT = 8

/** Fixer 11 (ADR-009 R2-1): a stored version, only when it is a string;
 *  anything else (a damaged or hand-edited file) is none, so the next start
 *  takes the installed version as its baseline again. */
const storedVersion = (v: unknown): string | null => (typeof v === 'string' ? v : null)
/** The higher of two versions, either of which may be none. */
const higher = (a: string | null, b: string | null): string | null => (a === null ? b : b === null ? a : compareVersions(b, a) > 0 ? b : a)
/** Fixer 11: each provider's version the panel names, and its highest
 *  version checked, by field. */
const SHOWN_FIELD = { claude: 'lastSeenCcVersion', codex: 'lastSeenCodexVersion' } as const satisfies Record<SentinelProvider, keyof SentinelStateSnapshot>
const CHECKED_FIELD = { claude: 'highestCheckedCcVersion', codex: 'highestCheckedCodexVersion' } as const satisfies Record<SentinelProvider, keyof SentinelStateSnapshot>

/** 2.1.3-beta.36 (lane SVS): a stored version string, bounded. */
const shortText = (v: unknown, max = 64): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)
/** A stored count: a whole number from 0, bounded. */
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000 ? v : null)
const VERSION_STATES = new Set(['in range', 'newer', 'untested'])

/** 2.1.3-beta.36 (lane SVS): an assistant's record as a file holds it, each
 *  field taken only in its own shape (anything else is none) and nothing
 *  else kept, so only these fields ever ride the state push; never running
 *  after a load (no check outlives the app). */
export function storedHarnessRecord(v: unknown): SentinelHarnessRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const acct = o.account && typeof o.account === 'object' ? o.account as Record<string, unknown> : null
  const id = acct ? shortText(acct.id, 128) : null
  return {
    installed: shortText(o.installed),
    tested: shortText(o.tested),
    versionState: typeof o.versionState === 'string' && VERSION_STATES.has(o.versionState) ? o.versionState as SentinelHarnessRecord['versionState'] : null,
    modelsFound: count(o.modelsFound),
    modelsKnown: count(o.modelsKnown),
    ...(o.modelsUnread === true ? { modelsUnread: true } : {}),
    checkedAt: typeof o.checkedAt === 'number' && Number.isFinite(o.checkedAt) ? o.checkedAt : null,
    running: false,
    failed: typeof o.failed === 'string' && (SENTINEL_FAIL_CODES as readonly string[]).includes(o.failed) ? o.failed as SentinelHarnessRecord['failed'] : null,
    account: id ? { id, auto: acct!.auto === true } : null,
  }
}

/** The records of a file, by assistant; none when it holds none. */
function storedHarnesses(v: unknown): SentinelStateSnapshot['harnesses'] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: NonNullable<SentinelStateSnapshot['harnesses']> = {}
  for (const h of SENTINEL_PROVIDERS) {
    const r = storedHarnessRecord((v as Record<string, unknown>)[h])
    if (r) out[h] = r
  }
  return Object.keys(out).length ? out : undefined
}

export class SentinelState {
  private file: string
  private state: SentinelStateSnapshot = {
    lastSeenCcVersion: null, lastSeenCodexVersion: null, highestCheckedCcVersion: null, highestCheckedCodexVersion: null, analyzing: false, analyzingProvider: null, lastAnalysisAt: null, lastAnalysisError: null, findings: [],
  }
  private subs = new Set<(s: SentinelStateSnapshot) => void>()
  /** 2.1.3-beta.34 (TK, B1): how many leftover findings this load closed
   *  (isUnlistedLeftover); 0 when there were none, as at every later load. */
  readonly closedAtLoad: number
  /** 2.1.3-beta.39 (SENT39): how many open analysis findings of a change the app
   *  is proven to handle (sentinel-handled.ts) this load closed, and the entry
   *  each is of; 0 and none at every later load. */
  readonly handledAtLoad: number
  readonly handledIdsAtLoad: readonly string[]

  constructor(resourcesDir: string) {
    this.file = path.join(resourcesDir, 'sentinel', 'sentinel-state.json')
    try {
      if (fs.existsSync(this.file)) {
        const loaded = JSON.parse(fs.readFileSync(this.file, 'utf-8'))
        if (loaded && Array.isArray(loaded.findings)) {
          // Fixer 11: the versions are kept only when they are strings, and a
          // file from before fixer 11 has no highest version checked: its
          // recorded version is that (before, every check recorded the
          // version it saw). Neither is ever below the version shown.
          const cc = storedVersion(loaded.lastSeenCcVersion)
          const codex = storedVersion(loaded.lastSeenCodexVersion)
          this.state = {
            ...this.state, ...loaded, analyzing: false, analyzingProvider: null,
            lastSeenCcVersion: cc,
            lastSeenCodexVersion: codex,
            highestCheckedCcVersion: higher(storedVersion(loaded.highestCheckedCcVersion), cc),
            highestCheckedCodexVersion: higher(storedVersion(loaded.highestCheckedCodexVersion), codex),
            harnesses: storedHarnesses(loaded.harnesses),
          }
          if (!this.state.harnesses) delete this.state.harnesses
        }
      }
    } catch { /* corrupt -> empty (fail-open) */ }
    const repaired = this.repairAtLoad()
    this.closedAtLoad = repaired.closed
    this.handledAtLoad = repaired.handled.length
    this.handledIdsAtLoad = repaired.handled
  }

  /** At load, one pass over the stored findings, one write.
   *  2.1.3-beta.34 (TK, B1): the leftover findings the panel does not list
   *  (isUnlistedLeftover) are dismissed, never dropped: a finding kept stands
   *  for any later one with the same quote (analysisFindingKey), so none
   *  comes back (a warning still takes the place of a mild note, and a mild note
   *  that of a warning closed here as handled, upsertFinding).
   *  2.1.3-beta.39 (SENT39): an OPEN analysis finding of a change the app is
   *  proven to handle (handledBy) is dismissed the same way, with the entry's
   *  id as closedBy; a muted one is the user's choice and stays. So does a
   *  mild one (2.1.3-beta.42, #845): the list silences the claim that a change
   *  breaks, not the note that something the app uses is deprecated.
   *  One repair for a beta's file and a stable upgrader's alike (the same
   *  file). Only their status (and closedBy and, a closed analysis finding
   *  being a warning, its severity) changes (the file is written as
   *  the load read it: what the load fills in for an older file, such as the
   *  highest version checked, is written with it); written only when
   *  something changed, so a later load finds nothing and writes nothing. */
  private repairAtLoad(): { closed: number; handled: string[] } {
    try {
      let closed = 0
      let regraded = 0
      const handled: string[] = []
      const findings = this.state.findings.map((f) => {
        if (isUnlistedLeftover(f)) {
          closed++
          return { ...f, status: 'dismissed' as const }
        }
        const entry = f && f.status === 'open' && f.severity !== 'info' ? handledBy(f) : null
        if (entry) {
          handled.push(entry.id)
          // A closed analysis finding is a warning too (a beta stored it as breaking): none is left in the file as breaking.
          return { ...f, status: 'dismissed' as const, closedBy: entry.id, severity: f.severity === 'high' ? ('warn' as const) : f.severity }
        }
        // An analysis finding a beta stored as breaking (severity high) is a
        // warning: the analysis reads the notes alone. Open and muted ones only,
        // their status kept; a check's own high (not an analysis id) is never touched.
        if (f && (f.status === 'open' || f.status === 'muted') && f.severity === 'high' && typeof f.id === 'string' && ANALYSIS_ID.test(f.id)) {
          regraded++
          return { ...f, severity: 'warn' as const }
        }
        return f
      })
      if (closed === 0 && handled.length === 0 && regraded === 0) return { closed: 0, handled: [] }
      this.state = { ...this.state, findings }
      this.persist()
      return { closed, handled }
    } catch {
      return { closed: 0, handled: [] }
    }
  }

  snapshot(): SentinelStateSnapshot { return this.state }
  subscribe(fn: (s: SentinelStateSnapshot) => void): () => void { this.subs.add(fn); return () => this.subs.delete(fn) }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      // Retry left ON, deliberately. An earlier revision passed retry:false to
      // keep the boot loop (one persist per finding) off a blocking wait -- but
      // persist() is ALSO the user-click path: setStatus(id, 'dismissed') calls
      // it once per dismissal, and upsertFinding's "never resurrect dismissed"
      // dedup reads the file. Dropping that write silently resurrects a finding
      // the user dismissed, at the next boot. The retry only engages when a
      // rename has already failed, so the normal path costs nothing.
      atomicWriteFileSync(this.file, JSON.stringify(this.state, null, 2))
    } catch { /* persistence failure must not break the app */ }
    for (const fn of this.subs) { try { fn(this.state) } catch { /* subscriber */ } }
  }

  upsertFinding(f: SentinelFinding): void {
    const existing = this.state.findings.find((x) => x.id === f.id)
    // P3.9 round 2: an analysis finding of the same version with the same
    // quote is the same finding, whatever its id (one kept under an older id,
    // or one worded differently): it keeps that one's status.
    const key = analysisFindingKey(f)
    const met = existing ?? (key === null ? undefined : this.state.findings.find((x) => analysisFindingKey(x) === key))
    // 2.1.3-beta.42 (#845): a warning takes the place of a mild note of its
    // passage. What the user dismissed or muted was a note of a deprecation,
    // not of a break, so a dismissed one opens again; a mute stays. A mild note
    // takes the place of a warning only when the app closed that warning
    // (isClosedByApp): the user never chose to. Meeting any other, it changes nothing.
    if (met && ((isMildNote(met) && f.severity !== 'info') || (isMildNote(f) && isClosedByApp(met)))) {
      const taken: SentinelFinding = { ...f, id: met.id, status: met.status === 'muted' ? 'muted' : 'open' }
      this.state = { ...this.state, findings: this.state.findings.map((x) => (x === met ? taken : x)) }
      this.persist()
      return
    }
    if (existing) {
      // Dedup; never resurrect dismissed/applied/muted. A check's own finding
      // (not an analysis finding, which keeps the quote it was matched by)
      // that is still open and raised again takes the evidence of the check
      // in hand, so what it says it read is never older than the last check
      // that raised it. Everything else of it is kept; written only when the
      // evidence changed.
      if (existing.status === 'open' && analysisFindingKey(existing) === null && typeof f.evidence === 'string' && f.evidence !== existing.evidence) {
        this.state = { ...this.state, findings: this.state.findings.map((x) => (x === existing ? { ...x, evidence: f.evidence } : x)) }
        this.persist()
      }
      return
    }
    if (met) return
    this.state = { ...this.state, findings: [...this.state.findings, f] }
    this.persist()
  }
  setStatus(id: string, status: FindingStatus): void {
    this.state = { ...this.state, findings: this.state.findings.map((f) => f.id === id ? { ...f, status } : f) }
    this.persist()
  }
  /** O8: closes the OPEN findings among `ids`, whose cause a later check
   *  found gone (sentinel-models.ts, staleModelFindingIds and its Codex
   *  twin). They are dropped, so the same cause arising again is raised
   *  afresh. A muted, dismissed or applied one is kept, so the user's choice
   *  holds. Written only when something was dropped. */
  retireOpen(ids: readonly string[]): void {
    if (ids.length === 0) return
    const drop = new Set(ids)
    const kept = this.state.findings.filter((f) => !(f.status === 'open' && drop.has(f.id)))
    if (kept.length === this.state.findings.length) return
    this.state = { ...this.state, findings: kept }
    this.persist()
  }
  /** Drops the findings among `ids` whatever their status: what they are about
   *  is gone (a machine off the list). Written only when something was dropped. */
  forget(ids: readonly string[]): void {
    if (ids.length === 0) return
    const drop = new Set(ids)
    const kept = this.state.findings.filter((f) => !drop.has(f.id))
    if (kept.length === this.state.findings.length) return
    this.state = { ...this.state, findings: kept }
    this.persist()
  }
  /** A completed check of Claude Code `v`: the panel names it, and (fixer
   *  11) the highest version checked rises to it when it is higher, never
   *  going down for a start (a downgrade seen there) or a start-up analysis
   *  (fixer 13, gate 3 F17: a Re-run is an analysis too). Fixer 12
   *  (ADR-009 R3-1): a Re-run's record (`rerun`), the user's own act, sets it
   *  to `v`, down as well as up, so a highest stuck far ahead (a hand-edited
   *  file, a prerelease once installed) can be undone. */
  setLastSeenCcVersion(v: string, opts: { rerun?: boolean } = {}): void {
    this.state = { ...this.state, lastSeenCcVersion: v, highestCheckedCcVersion: opts.rerun === true ? v : higher(this.state.highestCheckedCcVersion ?? null, v) }
    this.persist()
  }
  /** P3.9: the same for Codex `v`. */
  setLastSeenCodexVersion(v: string, opts: { rerun?: boolean } = {}): void {
    this.state = { ...this.state, lastSeenCodexVersion: v, highestCheckedCodexVersion: opts.rerun === true ? v : higher(this.state.highestCheckedCodexVersion ?? null, v) }
    this.persist()
  }
  /** Fixer 11: the highest version of `provider` recorded as checked (none
   *  before its first check), which the start-up rule and the cap go by. */
  highestChecked(provider: SentinelProvider): string | null {
    return this.state[CHECKED_FIELD[provider]] ?? null
  }
  /** Fixer 11: the version of `provider` the panel names (none before its
   *  first check). */
  shownVersion(provider: SentinelProvider): string | null {
    return this.state[SHOWN_FIELD[provider]] ?? null
  }
  /** Round 4: one more analysis of `key` (`<provider>:<version>`) whose
   *  findings could not all be matched to its notes; the count so far.
   *  Fixer 10 (the cap for versions installed in turn): no other version's
   *  count is dropped here. A start analyses only a version higher than the
   *  highest one checked (sentinel/index.ts, isUpdateAtStart; fixer 11: no
   *  start-up analysis lowers it; fixer 12: a Re-run's record sets it to
   *  the version the Re-run checked, so after a Re-run of a lower version a
   *  higher one taken in turn is an update again, at most
   *  UNVERIFIED_MAX_TRIES analyses, a cost of that Re-run), so a count
   *  kept is of a version that may still be analysed, another install's taken
   *  in turn with this one; dropping it (as round 5 and fixer 9 did, for a
   *  lower version) let that version be analysed again from one, past the
   *  cap. Recording a version drops the counts it makes moot
   *  (clearUnverified). So the file stays small, a provider keeps the count
   *  made now and the counts of its UNVERIFIED_VERSIONS_KEPT - 1 highest
   *  other versions (versions installed one after another, each superseded
   *  before its third analysis, go from the lowest); only more versions than
   *  UNVERIFIED_VERSIONS_KEPT, all above the highest one checked, taken in
   *  turn with every analysis unmatched, could each be analysed more than
   *  UNVERIFIED_MAX_TRIES times at start between two Re-runs. */
  countUnverified(key: string): number {
    const tries: Record<string, number> = { ...(this.state.unverifiedTries ?? {}) }
    const now = (typeof tries[key] === 'number' && Number.isFinite(tries[key]) ? tries[key] : 0) + 1
    tries[key] = now
    const provider = key.slice(0, key.indexOf(':') + 1)
    if (provider) {
      const versionOf = (k: string) => k.slice(provider.length)
      const others = Object.keys(tries).filter((k) => k !== key && k.startsWith(provider))
      others.sort((a, b) => compareVersions(versionOf(b), versionOf(a)))
      for (const k of others.slice(UNVERIFIED_VERSIONS_KEPT - 1)) delete tries[k]
    }
    this.state = { ...this.state, unverifiedTries: tries }
    this.persist()
    return now
  }
  /** Round 4: forget `key`'s count (its version is recorded). Fixer 10: and
   *  the same provider's counts of versions at or below it, which a start no
   *  longer analyses; a higher version's count is kept, so a version taken
   *  in turn with the one recorded still stops at the cap. */
  clearUnverified(key: string): void {
    const tries = this.state.unverifiedTries
    const provider = key.slice(0, key.indexOf(':') + 1)
    const version = key.slice(provider.length)
    const moot = (k: string): boolean => k === key || (!!provider && k.startsWith(provider) && compareVersions(k.slice(provider.length), version) <= 0)
    if (!tries || !Object.keys(tries).some(moot)) return
    const rest: Record<string, number> = {}
    for (const [k, v] of Object.entries(tries)) if (!moot(k)) rest[k] = v
    this.state = { ...this.state, unverifiedTries: rest }
    this.persist()
  }
  /** `provider` (P3.9): whose update the analysis starting now is about.
   *  `note` (round 1): what to say beside a completed analysis that did not
   *  read everything in full; cleared when a new one starts. `failed` (PR 4,
   *  owner answers review): the error is a failed analysis (the title-bar
   *  chip says the analysis did not complete); cleared when a new one starts. */
  setAnalyzing(analyzing: boolean, error: string | null = null, provider: SentinelProvider | null = null, note: string | null = null, failed = false): void {
    // 2.1.3-beta.36 (lane SVS): a run that ends ends every assistant's check
    // with it (one superseded or cancelled left its own flag up).
    const harnesses = analyzing ? this.state.harnesses : this.stoppedHarnesses()
    this.state = { ...this.state, analyzing, analyzingProvider: analyzing ? provider : null, lastAnalysisError: error, lastAnalysisFailed: analyzing ? false : failed, lastAnalysisNote: analyzing ? null : note, lastAnalysisAt: analyzing ? this.state.lastAnalysisAt : Date.now(), ...(harnesses ? { harnesses } : {}) }
    this.persist()
  }
  /** 2.1.3-beta.36 (lane SVS): an assistant's last check, or null before its first. */
  harness(h: SentinelProvider): SentinelHarnessRecord | null {
    return this.state.harnesses?.[h] ?? null
  }
  /** 2.1.3-beta.36 (lane SVS): an assistant's record changed; every other
   *  assistant's is left as it is. */
  setHarness(h: SentinelProvider, patch: Partial<SentinelHarnessRecord>): void {
    const was = this.state.harnesses?.[h] ?? emptyHarnessRecord()
    this.state = { ...this.state, harnesses: { ...(this.state.harnesses ?? {}), [h]: { ...was, ...patch } } }
    this.persist()
  }
  /** The records with no check running. */
  private stoppedHarnesses(): SentinelStateSnapshot['harnesses'] {
    const all = this.state.harnesses
    if (!all || !Object.values(all).some((r) => r?.running)) return all
    const out: NonNullable<SentinelStateSnapshot['harnesses']> = {}
    for (const [h, r] of Object.entries(all) as Array<[SentinelProvider, SentinelHarnessRecord]>) out[h] = r.running ? { ...r, running: false } : r
    return out
  }
}
