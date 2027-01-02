/**
 * Sentinel's result rules, one pure file (2.1.3-beta.36, lane SVS; the
 * approved Services and Sentinel v4, canvas 2db7e0ab91292cecba6c3577, its
 * rules word for word): an assistant's result (its row's one pill), the
 * Sentinel part's dot and tip (the worst of them all), and an assistant's
 * mark on its own title-bar group. Main and the window read the same rules,
 * so the row, the dot and the mark are one reading.
 *
 * An assistant's result, first that holds:
 *  - checking, only while that assistant's check runs;
 *  - N breaking, a finding of severity high;
 *  - N warning(s);
 *  - not checked, when its check could not run (or it has none yet) and it
 *    counts neither of those;
 *  - untested, the installed version newer than the newest tested and its
 *    changes not analysed;
 *  - N info;
 *  - no issues.
 * Counted findings reach this install (sentinel-reachability.ts) and are not
 * muted; a muted one stays listed and is not counted. Info raises nothing
 * outside the panel: no mark, and the Sentinel part's dot stays green.
 *
 * One rule kept from before this design (owner answers review: a finding
 * that reaches the setup still raises its colour after a check that did not
 * complete): an assistant whose check could not run keeps its findings
 * listed, counted and marked. They still reach the setup (a version below
 * the minimum, a model the app cannot run, an earlier update's break). So
 * its row names them first (N breaking, N warnings) and says not checked
 * only when it counts neither, the Checks head says not checked where the
 * time stands (the time is that of the last check that ran), and the dot
 * says not checked only for a row whose pill does: the row, the dot and the
 * mark never disagree. The design's shown() hid them instead; the owner's
 * call between the two stays open (the UX review of the shots, 12 Dec,
 * proposed this wording).
 */
import {
  SENTINEL_HARNESS_NAME, SENTINEL_LEGACY_PROVIDER, SENTINEL_ACCOUNT_FAIL_CODES, isSentinelProvider,
  type SentinelFailCode, type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider, type SentinelStateSnapshot, type SentinelVersionState,
} from './sentinel-types'
import { findingReachesUser, type ReachabilityContext } from './sentinel-reachability'
import { compareVersions } from './version-order'

/** A row's pill: the states of the design's .svc-st (busy is checking). */
export type SentinelResultState = 'busy' | 'void' | 'high' | 'warn' | 'info' | 'ok'

export interface SentinelCounts { high: number; warn: number; info: number }

export interface SentinelResult extends SentinelCounts {
  state: SentinelResultState
  /** The pill's words: "1 breaking", "2 warnings", "untested", "no issues". */
  word: string
}

/** "1 warning", "2 warnings". */
function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** Whose a finding is: its own provider, else (one made before P3.9) the
 *  legacy one's. */
export function findingHarness(f: Pick<SentinelFinding, 'provider'>): SentinelProvider {
  return isSentinelProvider(f.provider) ? f.provider : SENTINEL_LEGACY_PROVIDER
}

/** A finding the panel lists: open or muted, and it reaches this install.
 *  An info finding is listed when it would reach it were it a warning (the
 *  reachability gate keeps info off the alarm; here it is a quiet line). A
 *  registry proposal is never listed. */
export function findingListed(f: SentinelFinding, ctx: ReachabilityContext = {}): boolean {
  if (f.status !== 'open' && f.status !== 'muted') return false
  if (f.kind === 'registry-proposal') return false
  return f.severity === 'info'
    ? findingReachesUser({ ...f, kind: 'compat', severity: 'warn' }, ctx)
    : findingReachesUser(f, ctx)
}

/** A finding that counts: listed and not muted. */
export function findingCounted(f: SentinelFinding, ctx: ReachabilityContext = {}): boolean {
  return f.status === 'open' && findingListed(f, ctx)
}

const SEVERITY_RANK: Readonly<Record<SentinelFinding['severity'], number>> = { high: 0, warn: 1, info: 2 }

/** An assistant's listed findings, breaking first, then warnings, then info,
 *  each in the order they were raised. */
export function harnessFindings(snap: SentinelStateSnapshot | null, h: SentinelProvider, ctx: ReachabilityContext = {}): SentinelFinding[] {
  return (snap?.findings ?? [])
    .filter((f) => findingHarness(f) === h && findingListed(f, ctx))
    .map((f, i) => ({ f, i }))
    .sort((a, b) => SEVERITY_RANK[a.f.severity] - SEVERITY_RANK[b.f.severity] || a.i - b.i)
    .map(({ f }) => f)
}

/** How many of an assistant's findings count, by severity. */
export function harnessCounts(snap: SentinelStateSnapshot | null, h: SentinelProvider, ctx: ReachabilityContext = {}): SentinelCounts {
  const out: SentinelCounts = { high: 0, warn: 0, info: 0 }
  for (const f of snap?.findings ?? []) if (findingHarness(f) === h && findingCounted(f, ctx)) out[f.severity]++
  return out
}

/** An assistant's last check, or null before its first. */
export function harnessRecord(snap: SentinelStateSnapshot | null, h: SentinelProvider): SentinelHarnessRecord | null {
  const r = snap?.harnesses?.[h]
  return r && typeof r === 'object' ? r : null
}

/** Its check runs now (its own record, or an older reader's analysing flag). */
export function harnessRunning(snap: SentinelStateSnapshot | null, h: SentinelProvider): boolean {
  if (!snap) return false
  return harnessRecord(snap, h)?.running === true || (snap.analyzing === true && snap.analyzingProvider === h)
}

/** Its check could not run, or it has none yet. */
export function harnessNotChecked(snap: SentinelStateSnapshot | null, h: SentinelProvider): boolean {
  const r = harnessRecord(snap, h)
  return !r || r.failed !== null || r.checkedAt === null
}

/** Its version is newer than the newest tested, its changes not analysed. */
export function harnessUntested(snap: SentinelStateSnapshot | null, h: SentinelProvider): boolean {
  return harnessRecord(snap, h)?.versionState === 'untested'
}

/** An assistant's result: its pill's state and words (the rules above). */
export function harnessResult(snap: SentinelStateSnapshot | null, h: SentinelProvider, ctx: ReachabilityContext = {}): SentinelResult {
  const c = harnessCounts(snap, h, ctx)
  if (harnessRunning(snap, h)) return { ...c, state: 'busy', word: 'checking' }
  if (c.high) return { ...c, state: 'high', word: `${c.high} breaking` }
  if (c.warn) return { ...c, state: 'warn', word: plural(c.warn, 'warning') }
  if (harnessNotChecked(snap, h)) return { ...c, state: 'void', word: 'not checked' }
  if (harnessUntested(snap, h)) return { ...c, state: 'warn', word: 'untested' }
  if (c.info) return { ...c, state: 'info', word: `${c.info} info` }
  return { ...c, state: 'ok', word: 'no issues' }
}

/** An assistant's name and installed version, as the tips say it. */
export function harnessLabel(snap: SentinelStateSnapshot | null, h: SentinelProvider): string {
  const v = harnessRecord(snap, h)?.installed
  return v ? `${SENTINEL_HARNESS_NAME[h]} ${v}` : SENTINEL_HARNESS_NAME[h]
}

/** The Sentinel part's dot: the design's five states. */
export type SentinelDotState = 'ok' | 'wait' | 'down' | 'void' | 'warn'

/** The Sentinel part says it with its dot and tip only: the worst result of
 *  the assistants in use, first that holds: checking; N breaking; one whose
 *  row says not checked (it counts no breaking or warning); N warning(s); one
 *  untested; N info (the dot stays green); no issues. */
export function sentinelDot(snap: SentinelStateSnapshot | null, inUse: readonly SentinelProvider[], ctx: ReachabilityContext = {}): { state: SentinelDotState; tip: string } {
  const all = inUse.map((h) => ({ h, c: harnessCounts(snap, h, ctx) }))
  const sum = (k: keyof SentinelCounts) => all.reduce((n, x) => n + x.c[k], 0)
  if (inUse.some((h) => harnessRunning(snap, h))) return { state: 'wait', tip: 'Sentinel: checking' }
  const high = sum('high')
  if (high) return { state: 'down', tip: `Sentinel: ${high} breaking` }
  const lost = inUse.find((h) => harnessResult(snap, h, ctx).state === 'void')
  if (lost) return { state: 'void', tip: `Sentinel: ${harnessLabel(snap, lost)} not checked` }
  const warn = sum('warn')
  if (warn) return { state: 'warn', tip: `Sentinel: ${plural(warn, 'warning')}` }
  const raw = inUse.find((h) => harnessUntested(snap, h))
  if (raw) return { state: 'warn', tip: `Sentinel: ${harnessLabel(snap, raw)} untested` }
  const info = sum('info')
  if (info) return { state: 'ok', tip: `Sentinel: ${info} info` }
  return { state: 'ok', tip: 'Sentinel: no issues' }
}

/** An assistant's mark on its title-bar group: a count, red while a finding
 *  of it is breaking, amber while its worst is a warning; none otherwise
 *  (info raises none). */
export function harnessMark(snap: SentinelStateSnapshot | null, h: SentinelProvider, ctx: ReachabilityContext = {}): { tone: 'down' | 'warn'; count: number; tip: string } | null {
  const c = harnessCounts(snap, h, ctx)
  if (c.high) return { tone: 'down', count: c.high, tip: `${harnessLabel(snap, h)} · ${c.high} breaking` }
  if (c.warn) return { tone: 'warn', count: c.warn, tip: `${harnessLabel(snap, h)} · ${plural(c.warn, 'warning')}` }
  return null
}

/** The Version check's word: in range (no newer than the newest tested),
 *  newer (newer, and its changes were analysed), untested (newer, and they
 *  were not). Null when either version is not known. */
export function versionStateOf(installed: string | null, tested: string | null, analysed: boolean): SentinelVersionState | null {
  if (!installed || !tested) return null
  if (compareVersions(installed, tested) <= 0) return 'in range'
  return analysed ? 'newer' : 'untested'
}

/** The Models check's word: could not be read for a list the check could not
 *  read (`unread`), else covered when every model found is known, else how
 *  many are new. Null with no count. */
export function modelsWord(found: number | null, known: number | null, unread?: boolean): { word: string; ok: boolean; unread?: true } | null {
  if (unread) return { word: 'could not be read', ok: false, unread: true }
  if (found === null || known === null) return null
  return known >= found ? { word: 'covered', ok: true } : { word: `${found - known} new`, ok: false }
}

/** The Models check's tone when a model is new: that of the model findings it
 *  comes with (their ids start `models:`), the worst of them that is open (a
 *  muted one is dimmed and not counted, here as everywhere); amber when none
 *  is. Today these are warnings (sentinel-models.ts keeps them off `high`),
 *  so it reads amber, and it follows the finding if that changes. */
export function modelsTone(listed: readonly Pick<SentinelFinding, 'id' | 'severity' | 'status'>[]): 'high' | 'warn' {
  return listed.some((f) => f.status === 'open' && f.id.startsWith('models:') && f.severity === 'high') ? 'high' : 'warn'
}

/** Why a check could not run, in a few words. */
const FAIL_WORDS: Readonly<Record<SentinelFailCode, string>> = {
  limit: 'Limit reached',
  'signed-out': 'Signed out',
  inactive: 'Inactive',
  unreachable: 'Unreachable',
  notes: 'Notes unread',
  failed: 'Check failed',
  unreadable: 'Setting unread',
}

export function failWords(code: SentinelFailCode | null | undefined): string | null {
  return code && Object.hasOwn(FAIL_WORDS, code) ? FAIL_WORDS[code] : null
}

/** A failure that is the account's (a limit, signed out, made inactive):
 *  only these offer another account. */
export function isAccountFailure(code: SentinelFailCode | null | undefined): boolean {
  return !!code && SENTINEL_ACCOUNT_FAIL_CODES.includes(code)
}
