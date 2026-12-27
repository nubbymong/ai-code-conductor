// What a start after an update shows, decided once from the marks of app-meta.json (2.1.3-beta.45, the approved
// drawing "After an update"). ONE rule. A computer the app was never used on has the short setup (due.ts) and never
// this. A release line is every prerelease since the last stable release, so who a person comes from is read from the
// order of versions, never from the text of one. The app closed on a page of this flow shows that page once more.
import { compareVersions, finalRelease, isPrerelease } from '../../shared/version-order'
import { setupDue } from './due'

export interface VersionedEntry {
  version: string
}

/** The rows of page 2 that open it by themselves only the first time they are shown. */
export type OnceRow = 'logs' | 'screen'
/** For each of them that page 2 has shown, the version that first showed it. */
export type ToldRows = Partial<Record<OnceRow, string>>

/** Where the flow was when the app last ran (app-meta.json `updateFlow`). `again`: that page has been shown a second time.
 *  `told` is kept from version to version. */
export interface UpdateMark {
  version: string
  page: 'new' | 'finish' | 'done'
  again?: true
  told?: ToldRows
}

export interface UpdateMarks {
  lastSeenVersion?: string
  lastRunVersion?: string
  setupVersion?: string
  updateFlow?: unknown
}

/** `beta`: the person ran a beta of this release line. `stable`: they come from a stable release, or from an older line. */
export type Road = 'stable' | 'beta'

export interface UpdateDue {
  page: 'new' | 'finish'
  road: Road
  /** The version whose notes the person last saw; absent where no mark says. */
  seen?: string
  /** The page was open when the app was closed, and is shown this once more. */
  again: boolean
}

/** The build that last actually ran, as well as the marks can say (metas before lastRunVersion have setupVersion). */
export function lastRunVersionOf(meta: { lastRunVersion?: string; setupVersion?: string }): string | undefined {
  return meta.lastRunVersion ?? meta.setupVersion
}

/** The version whose notes can have been seen: a stamp newer than the last build that ran was written by an earlier
 *  build naming a version it had not shipped, and is read as the last run (#369). */
export function seenVersionFor(input: { lastSeenVersion?: string; lastRunVersion?: string }): string | undefined {
  const { lastSeenVersion, lastRunVersion } = input
  if (!lastSeenVersion || !lastRunVersion) return lastSeenVersion
  return compareVersions(lastSeenVersion, lastRunVersion) > 0 ? lastRunVersion : lastSeenVersion
}

/** The entries newer than `from`, up to and including `current`, newest first. No `from`: none. */
export function entriesSince<T extends VersionedEntry>(entries: readonly T[], from: string | undefined, current: string): T[] {
  if (!from) return []
  return entries
    .filter((e) => compareVersions(e.version, from) > 0 && compareVersions(e.version, current) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
}

/** The newest stable release of `releases` older than `version`; prereleases and unreadable entries are skipped. */
export function lastFinalBefore(version: string, releases: readonly VersionedEntry[]): string | undefined {
  let best: string | undefined
  for (const { version: v } of releases) {
    if (isPrerelease(v) || finalRelease(v) === null) continue
    if (compareVersions(v, version) >= 0) continue
    if (best === undefined || compareVersions(v, best) > 0) best = v
  }
  return best
}

export function roadOf(seen: string | undefined, current: string, releases: readonly VersionedEntry[]): Road {
  const line = finalRelease(current)
  const stable = line === null ? undefined : lastFinalBefore(line, releases)
  return seen !== undefined && stable !== undefined && isPrerelease(seen) && compareVersions(seen, stable) > 0 ? 'beta' : 'stable'
}

export function readUpdateMark(v: unknown): UpdateMark | undefined {
  const m = v as Partial<UpdateMark> | null | undefined
  if (!m || typeof m !== 'object' || typeof m.version !== 'string') return undefined
  if (m.page !== 'new' && m.page !== 'finish' && m.page !== 'done') return undefined
  const told: ToldRows = {}
  for (const row of ['logs', 'screen'] as const) if (typeof m.told?.[row] === 'string') told[row] = m.told[row]
  return { version: m.version, page: m.page, ...(m.again === true ? { again: true as const } : {}), ...kept(told) }
}

const kept = (told: ToldRows | undefined): { told?: ToldRows } => (told && Object.keys(told).length ? { told } : {})

export interface UpdateInput {
  meta: UpdateMarks & object
  current: string
  releases: readonly VersionedEntry[]
  savedConfigs: number
}

/** The page this start shows, or null. Read it before this launch stamps lastRunVersion. */
export function updateDue({ meta, current, releases, savedConfigs }: UpdateInput): UpdateDue | null {
  if (!current || setupDue(meta, savedConfigs)) return null
  const seen = seenVersionFor({ lastSeenVersion: meta.lastSeenVersion, lastRunVersion: lastRunVersionOf(meta) })
  const mark = readUpdateMark(meta.updateFlow)
  if (mark && compareVersions(mark.version, current) === 0) {
    if (mark.page === 'done' || mark.again) return null
    return { page: mark.page, road: roadOf(seen, current, releases), seen, again: true }
  }
  // A start at the version already seen (or an older one, after a downgrade) has nothing new.
  if (seen !== undefined && compareVersions(seen, current) >= 0) return null
  return { page: 'new', road: roadOf(seen, current, releases), seen, again: false }
}

/** The mark written as `page` is shown: once shown again, it is never shown a third time. */
export function markShown(current: string, page: 'new' | 'finish', again: boolean, told?: ToldRows): { updateFlow: UpdateMark } {
  return { updateFlow: { version: current, page, ...(again ? { again: true as const } : {}), ...kept(told) } }
}

/** The flow is over (or had nothing left): the notes are seen and this version's pages never come again. */
export function markDone(current: string, told?: ToldRows): { lastSeenVersion: string; updateFlow: UpdateMark } {
  return { lastSeenVersion: current, updateFlow: { version: current, page: 'done', ...kept(told) } }
}
