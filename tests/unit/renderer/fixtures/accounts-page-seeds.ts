// The Accounts page's seven states as test data (nubbymong/aicc_planning#499),
// rewritten from the approved mockup's seeds (design head 29a9a08b7) in the
// page's own model: `profiles` (the app's account profiles) and `registry`
// (the accounts the provider registry manages itself).
//
// `owner` is eleven accounts across the three bands, each showing one thing
// the page must say well; `first` a first run (one account); `trouble` the
// sign-in and reading problems the page names; `empty` no accounts; and three
// whole-page states: `reading` the first drawing before any reading,
// `loadError` the account list failing to load, `off` the profiles' provider
// switched off.
//
// EVERY name, email and title here is invented. Emails are masked
// (w***@example.com) on example.* domains. Plans, figures and dates are
// assumed. The clock is NOW (3 Dec 2026, 2:18 pm, local time): a test sets it
// with vi.setSystemTime(NOW) before it draws a seed.
import type { AccountProfile } from '../../../../src/shared/account-types'
import type { ProfileAuthInfo } from '../../../../src/shared/account-auth'
import type { AccountUsage, UsageBucket } from '../../../../src/shared/usage-types'
import type { AccountWebSession, CliAuthMethod, CodexWebSessionView } from '../../../../src/shared/account-web-session'
import type { AccountView, AccountsSnapshot, CapabilityView, IdentityView, ProviderAccountUsageView, ProviderId, ProviderInstallationView, PendingSetupView } from '../../../../src/shared/providers'
import type { IdentityColorKey } from '../../../../src/shared/identity-colors'
import type { AccountsPageData } from '../../../../src/renderer/components/accounts/model'

export const MIN = 60_000
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR

/** The seeds' clock: 3 Dec 2026, 2:18 pm, local time. */
export const NOW = new Date(2026, 11, 3, 14, 18, 0).getTime()
/** A local date and time. */
export const on = (month: number, day: number, h = 9, m = 0, year = 2026) => new Date(year, month, day, h, m).getTime()
const iso = (ms: number) => new Date(ms).toISOString()
export const DEC = 11
export const NOV = 10
const JAN = 0
const OCT = 9

/** The two providers the seeds hold. The profiles' provider and the
 *  registry's, named once. */
export const PROFILES: ProviderId = 'claude'
export const REGISTRY: ProviderId = 'codex'

/** What the page takes: everything but the clock, which it reads itself.
 *  `initialOpen` is the line open first; `reloadProfiles` the list a failed
 *  load finds on its second try. */
export type Seed = Omit<AccountsPageData, 'now'> & { initialOpen?: string | null; reloadProfiles?: AccountProfile[] }

// --- Building blocks --------------------------------------------------------

const CAP: CapabilityView = { enabled: true, labelExperimental: false }

function provider(id: ProviderId, displayName: string, managed: boolean, inUse: number): ProviderInstallationView {
  return {
    providerId: id,
    displayName,
    enabled: true,
    preference: 'on',
    discoveryState: 'found',
    version: managed ? '0.172.0' : '2.1.4',
    compatibility: 'supported',
    lastCheckedAt: NOW - 40 * MIN,
    managedAccounts: managed,
    signInMethods: { browser: CAP, device: CAP, apiKey: CAP },
    status: CAP,
    logout: CAP,
    // Both providers run code reviews here, so Make reviewer is offered.
    review: { ready: true },
    inUse,
  }
}
const profilesProvider = (inUse: number) => provider(PROFILES, 'Claude Code', false, inUse)
const registryProvider = (inUse: number) => provider(REGISTRY, 'Codex', true, inUse)

const hex = (n: number, len = 8) => n.toString(16).padStart(len, '0')

/** One profile, as the seed states it. */
interface Seat {
  slug: string
  name: string
  email: string
  colour: IdentityColorKey
  /** The plan name the account reports (planDisplayName), as read. */
  plan?: string
  createdDaysAgo: number
  primary?: boolean
  parked?: boolean
  /** The sign-in on this computer ends then (local ms). */
  signInUntil?: number
  auth?: Partial<ProfileAuthInfo>
  buckets?: UsageBucket[]
  usage?: Partial<AccountUsage>
  web?: { acquiredAt: number; expiresAt: number | null }
  method?: CliAuthMethod
}

export const session = (percent: number, resetsAt: number): UsageBucket => ({ key: 'session:', label: '5h', group: 'session', percent, resetsAt: iso(resetsAt), severity: 'normal' })
export const weekly = (percent: number, resetsAt: number): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, resetsAt: iso(resetsAt), severity: 'normal' })
export const model = (label: string, percent: number, resetsAt: number): UsageBucket => ({ key: `weekly_model:${label}`, label, group: 'weekly', percent, resetsAt: iso(resetsAt), severity: 'normal' })

/** A profile's id from its slug. */
export const pid = (slug: string) => `profile-${slug}`
/** A registry account's id from its number. */
export const rid = (n: number) => `acct-${hex(0xc0de0000 + n, 16)}`
/** The `running` and `initialOpen` key of an account. */
export const profileKey = (slug: string) => `${PROFILES}:${pid(slug)}`
export const registryKey = (n: number) => `${REGISTRY}:${rid(n)}`

interface Built {
  list: AccountProfile[]
  auth: Record<string, ProfileAuthInfo>
  usage: Record<string, AccountUsage>
  web: Record<string, AccountWebSession | null>
  cliAuthMethod: Record<string, CliAuthMethod>
  identities: IdentityView[]
  accounts: AccountView[]
}

/** The profiles' side of a seed: the list, sign-ins, readings, web sessions,
 *  and each profile's mirrored registry account and identity. */
function profilesSide(seats: Seat[]): Built {
  const b: Built = { list: [], auth: {}, usage: {}, web: {}, cliAuthMethod: {}, identities: [], accounts: [] }
  seats.forEach((s, i) => {
    const id = pid(s.slug)
    b.list.push({ id, name: s.name, accountEmail: s.email, colourKey: s.colour, isPrimary: s.primary, active: s.parked ? false : undefined, createdAt: NOW - s.createdDaysAgo * DAY })
    b.auth[id] = {
      profileId: id,
      accountEmail: s.email,
      oauthEmail: s.email,
      hasRefreshToken: true,
      expiresAt: NOW + 3 * HOUR,
      refreshTokenExpiresAt: s.signInUntil,
      planDisplayName: s.plan,
      credentialsUpdatedAt: NOW - 6 * DAY,
      ...s.auth,
    }
    b.usage[id] = {
      profileId: id,
      email: s.email,
      name: s.name,
      isPrimary: !!s.primary,
      status: s.parked ? 'inactive' : 'ok',
      buckets: s.buckets ?? [],
      fetchedAt: NOW - 2 * MIN,
      active: !s.parked,
      ...s.usage,
    }
    b.web[id] = s.web ? { profileId: id, accountEmail: s.email, acquiredAt: s.web.acquiredAt, expiresAt: s.web.expiresAt, origin: 'in-pane' } : null
    b.cliAuthMethod[id] = s.method ?? 'claudeai'
    const identityId = `ident-${hex(i + 1)}`
    b.identities.push({ id: identityId, friendlyName: s.name || undefined, colourKey: s.colour })
    b.accounts.push({
      id: `acct-${hex(0xa11c0000 + i + 1, 16)}`,
      providerId: PROFILES,
      identityId,
      lifecycle: s.parked ? 'inactive' : 'active',
      isProviderDefault: !!s.primary,
      isReviewerDefault: !!s.primary,
      authMethod: 'browser',
      providerLabel: s.email,
      lastKnownAuthState: typeof s.signInUntil === 'number' && s.signInUntil <= NOW ? 'expired' : 'signed-in',
      operationalState: 'ready',
      identityAssurance: 'verified-subject',
      realmLifecycle: 'active',
      external: false,
      unverified: false,
      legacyLinked: true,
      legacyId: id,
      runningSessions: 0,
      runningReviews: 0,
      consumers: 0,
    })
  })
  return b
}

/** A registry account. */
function registryAccount(n: number, identityId: string, over: Partial<AccountView>): AccountView {
  return {
    id: rid(n),
    providerId: REGISTRY,
    identityId,
    lifecycle: 'active',
    isProviderDefault: false,
    isReviewerDefault: false,
    authMethod: 'browser',
    lastKnownAuthState: 'signed-in',
    operationalState: 'ready',
    identityAssurance: 'verified-subject',
    lastAuthenticatedAt: NOW - 9 * DAY,
    realmLifecycle: 'active',
    external: false,
    unverified: false,
    legacyLinked: false,
    runningSessions: 0,
    runningReviews: 0,
    consumers: 0,
    ...over,
  }
}

function snapshot(providers: ProviderInstallationView[], identities: IdentityView[], accounts: AccountView[], pendingSetups: PendingSetupView[] = []): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers,
    identities,
    groups: [{ id: 'group-clients', name: 'Clients', order: 0 }],
    accounts,
    pendingSetups,
    externalDefaults: [],
    conflicts: [],
    reviewerNotices: [],
  }
}

const base = {
  platform: 'win32' as const,
  reading: false,
  settled: true,
  sort: '5h' as unknown,
  provider: 'all' as unknown,
}

// --- owner -------------------------------------------------------------------

/** Eleven accounts across the three bands. */
export function ownerSeed(): Seed {
  const weekReset = on(DEC, 7, 7, 0)
  const seats: Seat[] = [
    {
      slug: 'w0rk', name: 'Work', email: 'w***@example.com', colour: 'slate-blue', plan: 'Ultra', primary: true, createdDaysAgo: 180,
      signInUntil: on(DEC, 22, 10, 4),
      // Its Sonnet window was not in the latest reading: it is kept from an
      // older one, with its own age.
      buckets: [session(9, on(DEC, 3, 16, 10)), weekly(36, weekReset), model('Opus', 41, weekReset), { ...model('Sonnet', 22, weekReset), readingAt: NOW - 3 * HOUR }],
      usage: { inSession: true, sessionReading: true, fetchedAt: NOW - 40 * 1000, credits: { currency: 'USD', remaining: 37.6, used: 12.4, limit: 50, enabled: true }, creditsFetchedAt: NOW - 12 * MIN },
      web: { acquiredAt: on(NOV, 15, 10, 4), expiresAt: on(JAN, 14, 10, 4, 2027) },
    },
    {
      slug: 'stud10', name: 'Studio', email: 's***@example.com', colour: 'violet', plan: 'Max 5x', createdDaysAgo: 150,
      signInUntil: on(DEC, 26, 16, 30),
      buckets: [session(16, on(DEC, 3, 17, 25)), weekly(29, on(DEC, 8, 11, 0)), model('Opus', 33, on(DEC, 8, 11, 0))],
      usage: { inSession: true, sessionReading: true, fetchedAt: NOW - 25 * 1000 },
    },
    {
      slug: 'res3arch', name: 'Research', email: 'r***@example.org', colour: 'rose', plan: 'Team', createdDaysAgo: 118,
      signInUntil: on(DEC, 28, 9, 0),
      buckets: [weekly(3, on(DEC, 9, 2, 0))],
      usage: { fetchedAt: NOW - 6 * MIN },
    },
    {
      slug: 'fam1ly', name: 'Family', email: 'f***@example.com', colour: 'indigo', plan: 'Pro', createdDaysAgo: 160,
      signInUntil: on(DEC, 19, 8, 0),
      // Its 5h window reset at 1:05 pm; the bars are projected from a
      // reading three hours old.
      buckets: [session(64, on(DEC, 3, 13, 5)), weekly(18, on(DEC, 6, 20, 0))],
      usage: { estimate: true, fetchedAt: NOW - 3 * HOUR - 5 * MIN },
    },
    {
      slug: 'pers0nal', name: 'Personal', email: 'p***@example.com', colour: 'pink', plan: 'Pro', createdDaysAgo: 176,
      signInUntil: NOW + 5 * DAY + 2 * HOUR,
      buckets: [session(52, on(DEC, 3, 15, 50)), weekly(20, on(DEC, 5, 12, 0))],
      web: { acquiredAt: on(NOV, 2, 18, 0), expiresAt: on(NOV, 30, 18, 0) },
    },
    {
      slug: 'l4b', name: 'Lab', email: 'l***@example.io', colour: 'lavender', plan: 'Ultra', createdDaysAgo: 365,
      signInUntil: on(DEC, 15, 12, 0),
      buckets: [session(23, on(DEC, 3, 18, 0)), weekly(59, on(DEC, 5, 9, 0)), model('Opus', 92, on(DEC, 5, 9, 0))],
      usage: { fetchedAt: NOW - 4 * MIN },
      web: { acquiredAt: on(NOV, 21, 9, 0), expiresAt: on(DEC, 21, 9, 0) },
      method: 'sso',
    },
    {
      slug: 'h0bby', name: 'Hobby', email: 'j***@example.com', colour: 'plum', plan: 'Pro', createdDaysAgo: 40,
      signInUntil: on(DEC, 18, 20, 0),
      buckets: [session(42, on(DEC, 3, 16, 45)), weekly(27, on(DEC, 4, 22, 0))],
      usage: { fetchedAt: NOW - 11 * MIN, rateLimitedUntil: NOW + 9 * MIN + 32 * 1000 },
    },
    {
      slug: 'cl1enta', name: 'Client A', email: 'a***@example.net', colour: 'orchid', plan: 'Max 5x', createdDaysAgo: 141,
      signInUntil: on(DEC, 14, 9, 30),
      buckets: [session(100, on(DEC, 3, 18, 40)), weekly(45, on(DEC, 7, 7, 0))],
      usage: { fetchedAt: NOW - 3 * MIN },
    },
    {
      slug: 'cl1entc', name: 'Client C', email: 'c***@example.net', colour: 'periwinkle', plan: 'Pro', createdDaysAgo: 95,
      signInUntil: on(NOV, 28, 9, 12),
      usage: { status: 'needs-login', detail: 'session expired', fetchedAt: NOW - 5 * DAY },
    },
    {
      slug: 't3ach', name: 'Teaching', email: 't***@example.org', colour: 'mauve', plan: 'Free', parked: true, createdDaysAgo: 9,
      signInUntil: on(DEC, 30, 9, 0),
    },
  ]
  const c = profilesSide(seats)
  const lastOkAt: Record<string, number> = { [pid('cl1entc')]: on(NOV, 28, 8, 50) }

  // The registry: one account in use (Build), two archived ones and an
  // unfinished setup, which Settings, Accounts manages.
  const buildIdentity: IdentityView = { id: 'ident-c0de0001', friendlyName: 'Build', colourKey: 'periwinkle' }
  const build = registryAccount(1, buildIdentity.id, { isProviderDefault: true, providerLabel: 'b***@example.com', planLabel: 'Plus' })
  const oldA = registryAccount(2, 'ident-c0de0002', { lifecycle: 'archived', archivedAt: NOW - 40 * DAY, providerLabel: 'o***@example.com' })
  const oldB = registryAccount(3, 'ident-c0de0003', { lifecycle: 'archived', archivedAt: NOW - 12 * DAY, providerLabel: 'q***@example.com' })
  const setup: PendingSetupView = { accountId: 'acct-c0de0099', providerId: REGISTRY, method: 'browser', state: 'pending', external: false, createdAt: NOW - 2 * DAY, signingIn: false }
  const buildUsage: ProviderAccountUsageView = {
    accountId: build.id,
    providerId: REGISTRY,
    status: 'ok',
    source: 'live',
    readingAt: NOW - 50 * 1000,
    planLabel: 'Plus',
    buckets: [
      { key: 'codex/300:', label: '5h', group: 'session', percent: 33, resetsAt: iso(on(DEC, 3, 17, 20)), severity: 'normal' },
      { key: 'codex/10080:', label: 'Weekly', group: 'weekly', percent: 30, resetsAt: iso(on(DEC, 8, 2, 0)), severity: 'normal' },
    ],
    credits: { hasCredits: true, unlimited: false, balance: 412 },
  }
  const buildWeb: CodexWebSessionView = { accountId: build.id, status: 'active', accountEmail: 'b***@example.com', acquiredAt: on(NOV, 10, 9, 0), expiresAt: on(JAN, 9, 9, 0, 2027), origin: 'in-pane' }

  return {
    ...base,
    profiles: { on: true, list: c.list, auth: c.auth, usage: c.usage, lastOkAt, web: c.web, cliAuthMethod: c.cliAuthMethod },
    registry: { on: true, usage: { [build.id]: buildUsage }, web: { [build.id]: buildWeb } },
    accounts: snapshot([profilesProvider(3), registryProvider(1)], [...c.identities, buildIdentity], [...c.accounts, build, oldA, oldB], [setup]),
    running: {
      [profileKey('w0rk')]: ['api-server', 'docs'],
      [profileKey('stud10')]: ['landing-page'],
      [registryKey(1)]: ['release-check'],
    },
    initialOpen: profileKey('w0rk'),
  }
}

// --- first -------------------------------------------------------------------

/** A first run: one profile, the registry's provider off. */
export function firstSeed(): Seed {
  const c = profilesSide([{
    slug: 'w0rk', name: 'Work', email: 'w***@example.com', colour: 'slate-blue', plan: 'Pro', primary: true, createdDaysAgo: 0,
    signInUntil: on(JAN, 2, 14, 10, 2027),
    buckets: [session(4, on(DEC, 3, 18, 10)), weekly(2, on(DEC, 10, 14, 0))],
    usage: { fetchedAt: NOW - MIN },
  }])
  return {
    ...base,
    profiles: { on: true, list: c.list, auth: c.auth, usage: c.usage, lastOkAt: {}, web: c.web, cliAuthMethod: c.cliAuthMethod },
    registry: { on: false, usage: {}, web: {} },
    accounts: snapshot([profilesProvider(0)], c.identities, c.accounts),
    running: {},
  }
}

// --- trouble -----------------------------------------------------------------

/** The sign-in and reading problems the page names. */
export function troubleSeed(): Seed {
  const work = pid('w0rk')
  const seats: Seat[] = [
    {
      slug: 'w0rk', name: 'Work', email: 'w***@example.com', colour: 'slate-blue', plan: 'Ultra', primary: true, createdDaysAgo: 180,
      signInUntil: on(DEC, 22, 10, 4),
      buckets: [session(12, on(DEC, 3, 16, 10)), weekly(38, on(DEC, 7, 7, 0))],
      usage: { inSession: true, sessionReading: false, fetchedAt: NOW - 14 * MIN },
    },
    {
      slug: 'stud10', name: 'Studio', email: 's***@example.com', colour: 'violet', plan: 'Max 5x', createdDaysAgo: 150,
      signInUntil: on(DEC, 26, 16, 30),
      auth: { duplicateOfProfileIds: [work], oauthEmail: 'w***@example.com' },
      usage: { status: 'needs-login', detail: 'duplicate account', signInProblem: { kind: 'duplicate', account: 'w***@example.com', profileIds: [work] }, fetchedAt: NOW - 2 * HOUR },
    },
    {
      slug: 'cl1entb', name: 'Client B', email: 'b***@example.net', colour: 'lavender', plan: 'Team', createdDaysAgo: 130,
      signInUntil: on(DEC, 20, 9, 0),
      auth: { identityMismatch: true, oauthEmail: 'x***@example.org' },
      usage: { status: 'needs-login', detail: 'wrong account', signInProblem: { kind: 'wrong-account', signedInAs: 'x***@example.org', labelledAs: 'b***@example.net' }, fetchedAt: NOW - 3 * HOUR },
    },
    {
      slug: 'res3arch', name: 'Research', email: 'r***@example.org', colour: 'rose', plan: 'Team', createdDaysAgo: 118,
      signInUntil: on(DEC, 28, 9, 0),
      buckets: [session(8, on(DEC, 3, 17, 0)), weekly(14, on(DEC, 9, 2, 0))],
      usage: { fetchedAt: NOW - 6 * MIN },
      // Signs in with an Anthropic Console account: the line says so short.
      method: 'console',
    },
    {
      slug: 'l4b', name: 'Lab', email: 'l***@example.io', colour: 'orchid', plan: 'Ultra', createdDaysAgo: 22,
      signInUntil: on(DEC, 15, 12, 0),
      usage: { status: 'error', detail: 'no reading yet', fetchedAt: NOW - 20 * MIN },
    },
    {
      slug: 'h0bby', name: 'Hobby', email: 'j***@example.com', colour: 'plum', plan: 'Pro', createdDaysAgo: 40,
      auth: { credentialsMissing: true, hasRefreshToken: false, refreshTokenExpiresAt: undefined },
      usage: { status: 'needs-login', detail: 'not signed in', fetchedAt: NOW - DAY },
    },
    {
      // A read that failed, with the reason main gives (HTTP status).
      slug: 'cl1entd', name: 'Client D', email: 'd***@example.net', colour: 'indigo', plan: 'Max 5x', createdDaysAgo: 60,
      signInUntil: on(DEC, 24, 11, 0),
      usage: { status: 'error', detail: 'HTTP 503', fetchedAt: NOW - 25 * MIN },
    },
  ]
  const c = profilesSide(seats)
  const lastOkAt: Record<string, number> = { [pid('stud10')]: NOW - 2 * HOUR - 10 * MIN, [pid('cl1entb')]: NOW - 3 * HOUR }

  const buildIdentity: IdentityView = { id: 'ident-c0de0001', friendlyName: 'Build', colourKey: 'periwinkle' }
  const build = registryAccount(1, buildIdentity.id, { isProviderDefault: true, providerLabel: 'b***@example.com', planLabel: 'Plus', lastKnownAuthState: 'signed-out' })
  const buildView: ProviderAccountUsageView = {
    accountId: build.id, providerId: REGISTRY, status: 'not-signed-in', source: 'last-seen', readingAt: NOW - 2 * DAY, planLabel: 'Plus',
    buckets: [
      { key: 'codex/300:', label: '5h', group: 'session', percent: 0, resetsAt: iso(on(DEC, 1, 17, 20)), severity: 'normal' },
      { key: 'codex/10080:', label: 'Weekly', group: 'weekly', percent: 61, resetsAt: iso(on(DEC, 8, 2, 0)), severity: 'normal' },
    ],
  }
  const buildWeb: CodexWebSessionView = { accountId: build.id, status: 'none', unavailable: 'Saved by a newer version of the app.' }
  // An API key account (billed per token, no plan allowance) and one just
  // added, with no session on it yet.
  const meterIdentity: IdentityView = { id: 'ident-c0de0002', friendlyName: 'Metered', colourKey: 'rose' }
  const metered = registryAccount(2, meterIdentity.id, { authMethod: 'apiKey', providerLabel: 'm***@example.com' })
  const meteredView: ProviderAccountUsageView = { accountId: metered.id, providerId: REGISTRY, status: 'per-token', buckets: [] }
  const freshIdentity: IdentityView = { id: 'ident-c0de0003', friendlyName: 'Fresh', colourKey: 'lavender' }
  const fresh = registryAccount(3, freshIdentity.id, { providerLabel: 'n***@example.com', lastAuthenticatedAt: NOW - 50 * MIN })
  const freshView: ProviderAccountUsageView = { accountId: fresh.id, providerId: REGISTRY, status: 'no-session-yet', buckets: [] }

  return {
    ...base,
    profiles: { on: true, list: c.list, auth: c.auth, usage: c.usage, lastOkAt, web: c.web, cliAuthMethod: c.cliAuthMethod },
    registry: {
      on: true,
      usage: { [build.id]: buildView, [metered.id]: meteredView, [fresh.id]: freshView },
      web: { [build.id]: buildWeb, [metered.id]: { accountId: metered.id, status: 'none' }, [fresh.id]: { accountId: fresh.id, status: 'none' } },
    },
    accounts: snapshot([profilesProvider(1), registryProvider(0)], [...c.identities, buildIdentity, meterIdentity, freshIdentity], [...c.accounts, build, metered, fresh]),
    running: { [profileKey('w0rk')]: ['api-server'] },
    initialOpen: profileKey('res3arch'),
  }
}

// --- empty -------------------------------------------------------------------

/** No accounts at all. */
export function emptySeed(): Seed {
  return {
    ...base,
    profiles: { on: true, list: [], auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {} },
    registry: { on: true, usage: {}, web: {} },
    accounts: snapshot([profilesProvider(0), registryProvider(0)], [], []),
    running: {},
  }
}

// --- whole-page states -----------------------------------------------------

/** The first drawing: the list is loaded and no reading has come yet, so
 *  every line shows its meters' placeholder and the page has not sorted. */
export function readingSeed(): Seed {
  const s = ownerSeed()
  return { ...s, reading: true, settled: false, profiles: { ...s.profiles, usage: {}, lastOkAt: {} }, registry: { ...s.registry, usage: {} }, initialOpen: null }
}

/** The account list failed to load. The registry's accounts still show; Try
 *  again loads the list. */
export function loadErrorSeed(): Seed {
  const s = ownerSeed()
  return {
    ...s,
    profiles: { ...s.profiles, list: null, loadError: 'EBUSY: resource busy or locked' },
    reloadProfiles: s.profiles.list ?? [],
    initialOpen: null,
  }
}

/** The profiles' provider is switched off: nothing of it is read; the
 *  registry's accounts show. */
export function profilesOffSeed(): Seed {
  const s = troubleSeed()
  const off: ProviderInstallationView = { ...profilesProvider(0), enabled: false, preference: 'off' }
  return {
    ...s,
    profiles: { on: false, list: [], auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {} },
    accounts: { ...s.accounts!, providers: [off, registryProvider(0)], accounts: s.accounts!.accounts.filter((a) => a.providerId !== PROFILES) },
    running: {},
    initialOpen: null,
  }
}

export type SeedName = 'owner' | 'first' | 'trouble' | 'empty' | 'reading' | 'load-error' | 'off'

export const SEEDS: Readonly<Record<SeedName, () => Seed>> = {
  owner: ownerSeed,
  first: firstSeed,
  trouble: troubleSeed,
  empty: emptySeed,
  reading: readingSeed,
  'load-error': loadErrorSeed,
  off: profilesOffSeed,
}

export function seed(name: string | null): Seed {
  return (name && name in SEEDS ? SEEDS[name as SeedName] : ownerSeed)()
}
