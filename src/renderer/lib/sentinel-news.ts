/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1, trigger T5): what makes the Sentinel
 * part slide out of the fold, and what opening Sentinel marks as seen.
 *
 * News is a finding that is new, or a check that could not run:
 *  - a counted finding of the worst kind (`high`, breaking) whose id Sentinel has not been opened on yet;
 *  - an assistant's last check that could not run (its record says `failed`, and it is not running now),
 *    once per check (`<assistant>|failed|<checkedAt>`).
 * A warning is not news: it stays in the fly-out, in the dot, as it does while it is amber. An assistant that is
 * not in use is not news. Opening Sentinel marks every key that counts as seen (`markSeen`, the sentinel store);
 * the part goes back, and the dot stays as red as the finding is: the dot is the state, the slide-out is the news.
 *
 * Pure: the title bar's feed (components/statuses/useTitleStatusFeed.ts) reads the snapshot and the saved keys
 * and decides; this holds the rule.
 */
import { findingCounted, findingHarness, harnessRecord, harnessResult, harnessRunning } from '../../shared/sentinel-result'
import type { SentinelProvider, SentinelStateSnapshot } from '../../shared/sentinel-types'

/** How many seen keys are kept: the newest. */
export const SENTINEL_SEEN_MAX = 200

/** The key of a check of `harness` that could not run. */
export const failedKey = (harness: SentinelProvider, checkedAt: number | null): string => `${harness}|failed|${checkedAt}`

/** Every key that counts now, for the assistants given (the ones in use, which are the rows Sentinel shows): the ids of their
 *  counted findings and the keys of their failed checks. */
export function sentinelCountingKeys(snap: SentinelStateSnapshot | null | undefined, harnesses: readonly SentinelProvider[]): string[] {
  if (!snap) return []
  const keys = new Set<string>()
  for (const f of snap.findings ?? []) {
    if (findingCounted(f) && harnesses.includes(findingHarness(f)) && typeof f.id === 'string' && f.id !== '') keys.add(f.id)
  }
  for (const h of harnesses) {
    const r = harnessRecord(snap, h)
    if (r && r.failed !== null && !harnessRunning(snap, h)) keys.add(failedKey(h, r.checkedAt))
  }
  return [...keys]
}

/** The keys that are news now: new breaking findings and failed checks of the assistants in use, none of them in `seen`. */
export function sentinelNewsKeys(snap: SentinelStateSnapshot | null | undefined, inUse: readonly SentinelProvider[], seen: ReadonlySet<string>): string[] {
  if (!snap) return []
  const news: string[] = []
  for (const f of snap.findings ?? []) {
    if (f.severity === 'high' && findingCounted(f) && inUse.includes(findingHarness(f)) && !seen.has(f.id)) news.push(f.id)
  }
  for (const h of inUse) {
    const r = harnessRecord(snap, h)
    if (!r || r.failed === null || harnessRunning(snap, h)) continue
    const key = failedKey(h, r.checkedAt)
    if (!seen.has(key)) news.push(key)
  }
  return news
}

/** Whether the Sentinel part's "not checked" is the RED kind: an assistant in use whose last check could not run (its record
 *  says `failed`) and is not running now, and whose row says not checked. A check that has not been made yet (no record, or
 *  one with no time) is the grey waiting kind: that is "Starting" at launch, never news and never red. */
export function sentinelCheckFailed(snap: SentinelStateSnapshot | null | undefined, inUse: readonly SentinelProvider[]): boolean {
  if (!snap) return false
  return inUse.some((h) => {
    const r = harnessRecord(snap, h)
    return !!r && r.failed !== null && harnessResult(snap, h).state === 'void'
  })
}

/** The seen list after `counting` is marked, the newest kept, or null when it stays as it is. */
export function nextSentinelSeen(saved: readonly string[], counting: readonly string[]): string[] | null {
  const have = new Set(saved)
  const added = counting.filter((k) => !have.has(k))
  if (added.length === 0) return null
  const next = [...saved, ...added]
  return next.length > SENTINEL_SEEN_MAX ? next.slice(next.length - SENTINEL_SEEN_MAX) : next
}

/** The saved list as it may be trusted: text only, each once, within the bound. */
export function sentinelSeenOf(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const k of v) if (typeof k === 'string' && k !== '' && k.length <= 200 && !out.includes(k)) out.push(k)
  return out.length > SENTINEL_SEEN_MAX ? out.slice(out.length - SENTINEL_SEEN_MAX) : out
}
