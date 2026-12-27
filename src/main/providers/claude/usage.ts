// Claude Code's usage operations (HDEF39 PR 2: the weeklyUsage item). The
// package says what an account's usage is without a request: `live`, the
// figure an open session delivered, and `lastSeen`, the newest reading the app
// holds. Neither starts a process or sends anything, and the package offers
// no fresh read of its own: an idle account's read is the app's background
// check (usage/usage-checker.ts), through the Anthropic read in usage-read.ts.
//
// The figures themselves are the neutral usage module's (the status lines'
// readings and the kept ones live in src/main/usage), handed in by the
// composition root. The realm is held to the check a launch makes: a Claude
// profile-home realm whose reference names a valid profile, else nothing is
// read. A reading is a windows reading: no kind and no budget, and no credits
// (Claude's are money; a reading's are a count).
import type { ProviderUsageOperations, RealmRef, UsageLookup, UsageReading } from '../core'
import type { AuthRealm } from '../../../shared/providers'
import type { UsageBucket } from '../../../shared/usage-types'
import { claudeProfileOfRealm } from './review-launch'

/** What the composition root hands the package for usage. */
export interface ClaudeUsagePorts {
  /** The registry's record of a live realm (a snapshot read, never the lock). */
  lookupRealm(ref: RealmRef): Promise<{ ok: true; realm: AuthRealm } | { ok: false }>
  /** The newest figure the profile's open sessions delivered, from memory only, or undefined. */
  liveFigure(profileId: string): { buckets: UsageBucket[]; fetchedAt: number } | undefined
  /** The newest reading the app holds for the profile, whatever brought it, or undefined. */
  lastSeenFigure(profileId: string): { buckets: UsageBucket[]; fetchedAt: number } | undefined
}

export function createClaudeUsageOperations(ports: ClaudeUsagePorts): ProviderUsageOperations {
  /** The profile a realm names, looked up by exactly its id; anything else (a throw included) is null. */
  const profileOf = async (ref: RealmRef): Promise<string | null> => {
    try {
      const id = ref && typeof ref === 'object' ? (ref as { authRealmId?: unknown }).authRealmId : undefined
      if (typeof id !== 'string' || !id) return null
      const found = await ports.lookupRealm({ authRealmId: id })
      if (!found || found.ok !== true || !found.realm || found.realm.id !== id) return null
      return claudeProfileOfRealm(found.realm)
    } catch {
      return null
    }
  }
  const answer = async (ref: RealmRef, figureOf: (profileId: string) => { buckets: UsageBucket[]; fetchedAt: number } | undefined): Promise<UsageLookup> => {
    const profileId = await profileOf(ref)
    if (!profileId) return { ok: false }
    try {
      const f = figureOf(profileId)
      if (!f) return { ok: true, reading: null }
      const reading: UsageReading = { buckets: f.buckets, readingAt: f.fetchedAt, planLabel: null }
      return { ok: true, reading }
    } catch {
      return { ok: true, reading: null }
    }
  }
  return {
    live: (ref) => answer(ref, ports.liveFigure),
    lastSeen: (ref) => answer(ref, ports.lastSeenFigure),
    lastSeenHeld: true,
  }
}
