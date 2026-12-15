// What Sentinel reads of a harness's supported version range (HDEF39 PR 2):
// the package's own (`setup.supportedVersions`), through the registry, for
// every harness alike. Sentinel names no harness for it: it was a lookup of
// one harness's package and a table of tested versions with one empty row.
//
// What Sentinel reads of a harness's version backstop too (the floors it raises
// findings from): the package's (`setup.versionCheck`), through the same door.
//
// A range is the oldest version the app's managed flows are proven on, and
// (when the package states one) the newest it has been tested on. A package
// that states no tested version leaves the Version check its stand-in, the
// highest version Sentinel has checked.
import { tryGetProviderPackage } from '../providers/core'
import type { ProviderVersionCheck } from '../providers/core'
import type { ProviderId } from '../../shared/types'

/** The range `id`'s registered package says its managed flows support, or null
 *  (not registered, no range, or one that is not text). Never throws. */
export function supportedVersionsOf(id: ProviderId): { minimum: string; maximumTested?: string } | null {
  try {
    const r = tryGetProviderPackage(id)?.setup?.supportedVersions
    if (!r || typeof r.minimum !== 'string') return null
    if (r.maximumTested === undefined) return { minimum: r.minimum }
    return typeof r.maximumTested === 'string' ? { minimum: r.minimum, maximumTested: r.maximumTested } : null
  } catch {
    return null
  }
}

/** The newest version `id`'s package says it was tested on, or null when it states none. */
export function testedVersionOf(id: ProviderId): string | null {
  return supportedVersionsOf(id)?.maximumTested ?? null
}

/** What `id`'s registered package says of an installed version by itself, its
 *  deterministic backstop (`setup.versionCheck`: the findings the version
 *  raises, and the stored ones it has put right), or null (not registered, or
 *  it states none). Never throws. */
export function versionCheckOf(id: ProviderId): ProviderVersionCheck | null {
  try {
    const c = tryGetProviderPackage(id)?.setup?.versionCheck
    return c && typeof c.raised === 'function' && typeof c.retired === 'function' ? c : null
  } catch {
    return null
  }
}
