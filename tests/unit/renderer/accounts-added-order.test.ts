/**
 * The order accounts are listed in: the order they were added
 * (aicc_planning#381). The pure selectors the Accounts page and the
 * choosers read.
 *
 * Verifies:
 *   - the Claude list is in the order the accounts were added, not the
 *     file's (up to 2.1.3-beta.12 main wrote a changed profile back at the
 *     end of profiles.json);
 *   - a provider's accounts keep the snapshot order, archived and other
 *     providers' accounts left out; selectProviderAccounts keeps active first
 *     for the choosers that use it;
 *   - which providers' own accounts are listed beside Claude's.
 *
 * Lane 1.2 of nubbymong/aicc_planning#499: this was
 * accounts-steady-order-filter.test.tsx. Settings, Accounts no longer lists
 * accounts, and the All / Active / Inactive filter went with its lists (the
 * page's In use, Not in use and Not usable now groups replace it, and a
 * line keeps its place while readings arrive: accounts-page.test.tsx). The
 * mapping is in the CONTEXT.d fragment.
 */
import { describe, it, expect } from 'vitest'
import type { AccountsSnapshot, AccountView, ProviderInstallationView } from '../../../src/shared/providers'
import type { AccountProfile } from '../../../src/shared/account-types'
import { selectAccountsInAddedOrder, selectProviderAccounts, managedListProviders } from '../../../src/renderer/stores/providerAccountsStore'
import { profilesInAddedOrder } from '../../../src/renderer/stores/accountProfilesStore'

function provider(over: Partial<ProviderInstallationView> & Pick<ProviderInstallationView, 'providerId' | 'displayName'>): ProviderInstallationView {
  const cap = { enabled: true, labelExperimental: false }
  return {
    enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported', managedAccounts: over.providerId === 'codex',
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
    ...over,
  }
}

function account(over: Partial<AccountView> & Pick<AccountView, 'id' | 'providerId' | 'identityId'>): AccountView {
  return {
    lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
    ...over,
  }
}

// Codex, in the order the registry holds them (the order they were added):
// an inactive account first, so "active first" would move it.
const parked = account({ id: 'acc-parked', providerId: 'codex', identityId: 'id-parked', lifecycle: 'inactive' })
const work = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', isProviderDefault: true })
const personal = account({ id: 'acc-personal', providerId: 'codex', identityId: 'id-personal' })
const gone = account({ id: 'acc-gone', providerId: 'codex', identityId: 'id-gone', lifecycle: 'archived', archivedAt: Date.UTC(2026, 8, 12) })
const claudeMain = account({ id: 'acc-claude-main', providerId: 'claude', identityId: 'id-me', legacyId: 'profile-primary', legacyLinked: true, isProviderDefault: true })

function snapshot(over: Partial<AccountsSnapshot> = {}): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code' }),
      provider({ providerId: 'codex', displayName: 'Codex' }),
    ],
    identities: [
      { id: 'id-parked', friendlyName: 'Parked', colourKey: 'plum' },
      { id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' },
      { id: 'id-personal', friendlyName: 'Personal', colourKey: 'pink' },
      { id: 'id-gone', friendlyName: 'Gone', colourKey: 'rose' },
      { id: 'id-me', friendlyName: 'Me', colourKey: 'mauve' },
    ],
    groups: [],
    accounts: [parked, work, personal, gone, claudeMain],
    pendingSetups: [],
    externalDefaults: [],
    conflicts: [],
    reviewerNotices: [],
    ...over,
  }
}

/** The snapshot main pushes once one Codex account's lifecycle changed: the
 *  registry changes it in place. */

const primary: AccountProfile = { id: 'profile-primary', name: 'Me', accountEmail: 'me@example.com', isPrimary: true, createdAt: 1 }
const home: AccountProfile = { id: 'profile-home', name: 'Home', accountEmail: 'home@example.com', createdAt: 2 }
const spare: AccountProfile = { id: 'profile-spare', name: 'Spare', accountEmail: 'spare@example.com', createdAt: 3 }


describe('selectors', () => {
  it('selectAccountsInAddedOrder keeps the snapshot order and hides archived and other providers\' accounts; selectProviderAccounts keeps active first for the choosers', () => {
    const s = snapshot()
    expect(selectAccountsInAddedOrder(s, 'codex').map((a) => a.id)).toEqual(['acc-parked', 'acc-work', 'acc-personal'])
    expect(selectProviderAccounts(s, 'codex').map((a) => a.id)).toEqual(['acc-work', 'acc-personal', 'acc-parked'])
    expect(selectAccountsInAddedOrder(null, 'codex')).toEqual([])
    // The providers whose own accounts the Accounts page lists beside Claude's.
    expect(managedListProviders(s).map((p) => p.providerId)).toEqual(['codex'])
    expect(managedListProviders(snapshot({ registry: { mode: 'unavailable' } as AccountsSnapshot['registry'] }))).toEqual([])
  })

  it('profilesInAddedOrder sorts by createdAt, puts undated profiles last by id, and never reads the input order', () => {
    const undatedB = { id: 'profile-b', createdAt: undefined as unknown as number }
    const undatedA = { id: 'profile-a', createdAt: Number.NaN }
    const input = [undatedB, spare, undatedA, home, primary]
    const out = profilesInAddedOrder(input).map((p) => p.id)
    expect(out).toEqual(['profile-primary', 'profile-home', 'profile-spare', 'profile-a', 'profile-b'])
    expect(profilesInAddedOrder([...input].reverse()).map((p) => p.id)).toEqual(out)
    // The store's array is not sorted in place.
    expect(input[0]).toBe(undatedB)
  })

})
