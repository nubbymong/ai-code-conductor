// @vitest-environment jsdom
//
// Usage track MP5 (the approved canvas, usage footer option B): the
// multi-account footer shows one pill per IDENTITY, with a meter group per
// provider it has live sessions of, each group led by its provider's mark when
// the identity is linked or the group is Codex's; groups are never merged.
// A pill with only Claude Code sessions reads exactly as before (the regression
// case: its email with meters, its name with dots, the name from the aliases,
// the colour from the email overrides, the order and the "+N"). D2: a window
// past its reset shows a static no-reading meter. D3: a Codex group that will
// never report says "per token" or "no reading". The overflow counts
// "identities" once Codex is in use.
//
// PURE: the real component and stores, set directly; no IPC.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { UsageBucket } from '../../../src/shared/usage-types'
import type { AccountsSnapshot, AccountView, IdentityView } from '../../../src/shared/providers'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => {} }))

const {
  default: MultiAccountStatusline, liveIdentityUsage, preferBucket,
} = await import('../../../src/renderer/components/MultiAccountStatusline')
const { formatResetTime } = await import('../../../src/renderer/utils/terminalFormatting')
const { SCENARIO } = await import('../../fixtures/footer/claude-only-scenario')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })
const { resolveAccountColourKey } = await import('../../../src/shared/account-chip-color')
const { resolveIdentityColor } = await import('../../../src/shared/identity-colors')
const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')

// ---------------------------------------------------------------- fixtures --

const profiles: AccountProfile[] = [
  { id: 'p1', accountEmail: 'a@x.com', name: '', isPrimary: true, createdAt: 0 },
  { id: 'p2', accountEmail: 'b@x.com', name: '', createdAt: 0 },
  { id: 'p3', accountEmail: 'c@x.com', name: '', createdAt: 0 },
]
const aliases = { 'a@x.com': 'Alpha', 'b@x.com': 'Bravo', 'c@x.com': 'Charlie' }
const overrides = { 'b@x.com': 'rose' as const }

const identity = (id: string, friendlyName: string, colourKey: string): IdentityView => ({ id, friendlyName, colourKey })
const account = (id: string, providerId: 'claude' | 'codex', identityId: string, over: Partial<AccountView> = {}): AccountView => ({
  id, providerId, identityId, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
})
// Every Claude profile is mirrored to an identity whose name and colour are
// NOT the aliases and overrides: a plain pill must keep the latter.
const snapshot: AccountsSnapshot = {
  revision: 1, registry: { mode: 'ready' } as AccountsSnapshot['registry'],
  providers: [{ providerId: 'claude', displayName: 'Claude Code' }, { providerId: 'codex', displayName: 'Codex' }] as AccountsSnapshot['providers'],
  identities: [identity('i-a', 'Ann', 'plum'), identity('i-b', 'Bob', 'indigo'), identity('i-c', 'Cat', 'violet'), identity('i-d', 'Dee', 'orchid'), identity('i-e', 'Eve', 'pink')],
  groups: [],
  accounts: [
    account('cl-1', 'claude', 'i-a', { legacyId: 'p1', legacyLinked: true, providerLabel: 'a@x.com' }),
    account('cl-2', 'claude', 'i-b', { legacyId: 'p2', legacyLinked: true, providerLabel: 'b@x.com' }),
    account('cl-3', 'claude', 'i-e', { legacyId: 'p3', legacyLinked: true, providerLabel: 'c@x.com' }),
    account('cx-1', 'codex', 'i-a', { isProviderDefault: true }),
    account('cx-2', 'codex', 'i-c', { authMethod: 'apiKey' }),
    account('cx-3', 'codex', 'i-d'),
    account('cx-4', 'codex', 'i-e', { authMethod: 'device' }),
    account('cx-5', 'codex', 'i-a', { authMethod: 'apiKey', providerLabel: 'Team key' }),
    account('cx-6', 'codex', 'i-a', { authMethod: 'device' }),
    account('cx-7', 'codex', 'i-a', { authMethod: 'apiKey' }),
    account('cl-9', 'claude', 'i-b', { legacyId: 'p9', legacyLinked: true }),
  ],
  pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
}

const future = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
const bucket = (label: string, percent: number, over: Partial<UsageBucket> = {}): UsageBucket =>
  ({ key: label.toLowerCase(), label, group: label === '5h' ? 'session' : 'weekly', percent, resetsAt: future(3), severity: 'normal', ...over })
const cxBuckets = (p5: number, pw: number): UsageBucket[] => [
  bucket('5h', p5, { key: 'codex/300:' }), bucket('Weekly', pw, { key: 'codex/10080:' }),
]
let seq = 0
const claude = (email: string, over: Partial<Session> = {}): Session =>
  ({ id: `s${++seq}`, label: 'x', status: 'working', provider: 'claude', accountEmail: email, ...over }) as Session
const codex = (over: Partial<Session> = {}): Session =>
  ({ id: `s${++seq}`, label: 'x', status: 'working', provider: 'codex', ...over }) as Session

// ------------------------------------------------------------ pure grouping --

describe('liveIdentityUsage (usage track MP5)', () => {
  it('Claude Code only: named from the aliases and coloured from the email overrides, whatever the registry calls them', () => {
    const sessions = [
      claude('b@x.com', { usageBuckets: [bucket('5h', 10), bucket('Weekly', 20), bucket('Fable', 30, { key: 'weekly:Fable' })] }),
      claude('a@x.com', { rateLimitCurrent: 30, rateLimitWeekly: 12 }),
      claude('a@x.com', { rateLimitCurrent: 55, rateLimitWeekly: 4 }),
      // An SSH session reports its remote account (#571).
      claude('', { accountEmail: undefined, sshRemoteAccount: 'C@X.com', sessionType: 'ssh', rateLimitCurrent: 5 } as Partial<Session>),
    ]
    const out = liveIdentityUsage(sessions, profiles, aliases, overrides, snapshot)
    expect(out.map((i) => [i.name, i.email, i.count, i.isPrimary])).toEqual([['Alpha', 'a@x.com', 2, true], ['Bravo', 'b@x.com', 1, false], ['Charlie', 'C@X.com', 1, false]])
    expect(out.map((i) => i.colourKey)).toEqual([resolveAccountColourKey('a@x.com', overrides, undefined), 'rose', resolveAccountColourKey('C@X.com', overrides, undefined)])
    expect(out.every((i) => i.plain && i.groups.length === 1)).toBe(true)
  })

  // MP5 review Q1: an idle session's passed window never hides the current one.
  it('of two readings of one label, the one whose reset is still ahead wins, whatever its percentage', () => {
    const past = new Date(Date.now() - 60_000).toISOString()
    const ahead = future(2)
    const out = liveIdentityUsage([
      claude('a@x.com', { status: 'idle', usageBuckets: [bucket('5h', 95, { resetsAt: past })] }),
      claude('a@x.com', { usageBuckets: [bucket('5h', 5, { resetsAt: ahead })] }),
    ], profiles, aliases, overrides, snapshot)
    expect(out[0].groups[0].buckets.map((b) => [b.percent, b.resetsAt])).toEqual([[5, ahead]])
  })

  it('within one window the worst case; of two windows ahead, the later', () => {
    const at = future(2)
    const soon = new Date(Date.parse(at) + 2 * 60_000).toISOString() // the same window, reported a little apart
    const n = Date.now()
    expect(preferBucket(bucket('5h', 30, { resetsAt: at }), bucket('5h', 60, { resetsAt: soon }), n)).toBe(true)
    expect(preferBucket(bucket('5h', 60, { resetsAt: at }), bucket('5h', 30, { resetsAt: soon }), n)).toBe(false)
    expect(preferBucket(bucket('5h', 60, { resetsAt: future(1) }), bucket('5h', 10, { resetsAt: future(6) }), n)).toBe(true)
    expect(preferBucket(bucket('5h', 10, { resetsAt: future(6) }), bucket('5h', 60, { resetsAt: future(1) }), n)).toBe(false)
    // No reset time to compare: the worst case, as before.
    expect(preferBucket(bucket('5h', 10, { resetsAt: '' }), bucket('5h', 60, { resetsAt: '' }), n)).toBe(true)
    // A reading known to be past its reset loses to one not known to be.
    const gone = new Date(n - 60_000).toISOString()
    expect(preferBucket(bucket('5h', 95, { resetsAt: gone }), bucket('5h', 5, { resetsAt: '' }), n)).toBe(true)
    expect(preferBucket(bucket('5h', 5, { resetsAt: '' }), bucket('5h', 95, { resetsAt: gone }), n)).toBe(false)
  })

  // MP5 review Q2.
  it('an email no profile has is its own pill, never merged into the session\'s profile', () => {
    const out = liveIdentityUsage([
      claude('new@x.com', { profileId: 'p1', rateLimitCurrent: 3 }),
      claude('a@x.com', { profileId: 'p1', rateLimitCurrent: 4 }),
    ], profiles, aliases, overrides, snapshot)
    expect(out.map((i) => i.key).sort()).toEqual(['email:new@x.com', 'identity:i-a'])
    // A profile with no email of its own still takes its session's email.
    const noEmail = [...profiles, { id: 'p9', accountEmail: '', name: 'Nine', createdAt: 0 } as AccountProfile]
    const nine = liveIdentityUsage([claude('z@x.com', { profileId: 'p9', rateLimitCurrent: 1 })], noEmail, aliases, overrides, snapshot)
    expect(nine[0].key).toBe('identity:i-b')
  })

  // MP5 spec review (Q1.2, as approved): one group per provider. Two Codex
  // accounts on one identity feed one Codex group: the worst case of each
  // window across both, the sign-in method from the account behind the worst
  // bucket, the same whichever session was seen first.
  it('two Codex accounts on one identity: one Codex group, the worst case per window, the method of the account behind the worst bucket', () => {
    const a = codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(20, 30) })
    const b = codex({ providerAccountId: 'cx-6', usageBuckets: cxBuckets(70, 10) })
    for (const order of [[a, b], [b, a]]) {
      const out = liveIdentityUsage([...order, claude('b@x.com', { rateLimitCurrent: 1 })], profiles, aliases, overrides, snapshot)
      const ann = out.find((i) => i.name === 'Ann')!
      expect(ann.groups.map((g) => g.key)).toEqual(['codex'])
      expect(ann.groups[0].buckets.map((x) => [x.label, x.percent])).toEqual([['5h', 70], ['Weekly', 30]])
      expect(ann.groups[0].method).toBe('Device code')
      expect(ann.count).toBe(2)
    }
  })

  // 2.1.3-beta.42 (PARI42 PR 5, D37): one counting rule. A Claude Code session on another machine is counted under the account
  // it runs on (its email names it); a Codex session on another machine is counted under the account it runs on too: the one its
  // record names, in whose own folder there it runs. One that names none runs on the machine's own sign-in, which no account of
  // this computer is (as a Claude Code one with no email), so it is counted under none: never the default's.
  it('a Codex session on another machine is counted as a Claude Code one is: under the account it runs on, and under none on the machine\'s own sign-in', () => {
    const out = liveIdentityUsage([
      codex({ sessionType: 'ssh', usageBuckets: cxBuckets(90, 90) } as Partial<Session>),
      codex({ sessionType: 'ssh', providerAccountId: 'cx-3', usageBuckets: cxBuckets(80, 70) } as Partial<Session>),
      claude('b@x.com', { rateLimitCurrent: 1 }),
    ], profiles, aliases, overrides, snapshot)
    expect(out.map((i) => i.name)).toEqual(['Bravo', 'Dee'])
    const dee = out.find((i) => i.name === 'Dee')!
    expect(dee.count).toBe(1)
    expect(dee.groups.map((g) => g.providerId)).toEqual(['codex'])
    expect(dee.groups[0].buckets.map((b) => [b.label, b.percent])).toEqual([['5h', 80], ['Weekly', 70]])
    // Two sessions on one account, here and there, are one pill: the worst of the two (the rule of the footer, whichever the place).
    const both = liveIdentityUsage([
      codex({ sessionType: 'ssh', providerAccountId: 'cx-3', usageBuckets: cxBuckets(80, 70) } as Partial<Session>),
      codex({ sessionType: 'local', providerAccountId: 'cx-3', usageBuckets: cxBuckets(30, 90) } as Partial<Session>),
    ], profiles, aliases, overrides, snapshot)
    expect(both.map((i) => [i.name, i.count])).toEqual([['Dee', 2]])
    expect(both[0].groups[0].buckets.map((b) => [b.label, b.percent])).toEqual([['5h', 80], ['Weekly', 90]])
    // The same session on this computer, with no account named, is the default's, as before.
    const here = liveIdentityUsage([codex({ sessionType: 'local', usageBuckets: cxBuckets(90, 90) } as Partial<Session>)], profiles, aliases, overrides, snapshot)
    expect(here.map((i) => [i.name, i.count])).toEqual([['Ann', 1]])
  })

  it('a Codex session on another machine whose account this computer does not list, or lists as another provider\'s, is counted under none', () => {
    const out = liveIdentityUsage([
      codex({ sessionType: 'ssh', providerAccountId: 'cx-unlisted', usageBuckets: cxBuckets(80, 80) } as Partial<Session>),
      // A Claude Code account's id is not a Codex account's.
      codex({ sessionType: 'ssh', providerAccountId: 'cl-1', usageBuckets: cxBuckets(80, 80) } as Partial<Session>),
    ], profiles, aliases, overrides, snapshot)
    expect(out).toEqual([])
  })

  it('two Codex accounts with nothing reported: "per token" only when both are; "no reading" when neither will report; none while one still may', () => {
    const word = (sessions: Session[]) => liveIdentityUsage(sessions, profiles, aliases, overrides, snapshot).find((i) => i.name === 'Ann')!.groups[0].word
    expect(word([codex({ providerAccountId: 'cx-5' }), codex({ providerAccountId: 'cx-7' })])).toBe('per token')
    expect(word([codex({ providerAccountId: 'cx-5' }), codex({ providerAccountId: 'cx-1', usageUnavailable: 'no-reading' } as Partial<Session>)])).toBe('no reading')
    expect(word([codex({ providerAccountId: 'cx-1', usageUnavailable: 'no-reading' } as Partial<Session>), codex({ providerAccountId: 'cx-5' })])).toBe('no reading')
    expect(word([codex({ providerAccountId: 'cx-5' }), codex({ providerAccountId: 'cx-1' })])).toBeUndefined()
    // With no bucket to go by, the method is the lowest account id's, whatever came first.
    const m = (sessions: Session[]) => liveIdentityUsage(sessions, profiles, aliases, overrides, snapshot).find((i) => i.name === 'Ann')!.groups[0].method
    expect(m([codex({ providerAccountId: 'cx-6' }), codex({ providerAccountId: 'cx-1' })])).toBe('ChatGPT sign-in')
    expect(m([codex({ providerAccountId: 'cx-1' }), codex({ providerAccountId: 'cx-6' })])).toBe('ChatGPT sign-in')
  })

  it('a tie for the worst bucket goes to the lower account id, within a label and across labels', () => {
    const out = liveIdentityUsage([codex({ providerAccountId: 'cx-6', usageBuckets: cxBuckets(40, 5) }), codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(40, 5) })], profiles, aliases, overrides, snapshot)
    expect(out[0].groups[0].method).toBe('ChatGPT sign-in')
    const across = liveIdentityUsage([codex({ providerAccountId: 'cx-6', usageBuckets: cxBuckets(40, 5) }), codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(10, 40) })], profiles, aliases, overrides, snapshot)
    expect(across[0].groups[0].buckets.map((x) => x.percent)).toEqual([40, 40])
    expect(across[0].groups[0].method).toBe('ChatGPT sign-in')
  })

  it('the account behind a current window speaks before one behind a window past its reset', () => {
    const past = new Date(Date.now() - 60_000).toISOString()
    const out = liveIdentityUsage([
      codex({ providerAccountId: 'cx-1', usageBuckets: [bucket('5h', 95, { key: 'codex/300:', resetsAt: past })] }),
      codex({ providerAccountId: 'cx-6', usageBuckets: [bucket('Weekly', 30, { key: 'codex/10080:' })] }),
    ], profiles, aliases, overrides, snapshot)
    expect(out[0].groups[0].method).toBe('Device code')
  })

  it('one identity, both providers live: one pill with a group per provider, named and coloured from the identity', () => {
    const out = liveIdentityUsage([
      claude('a@x.com', { usageBuckets: [bucket('5h', 30), bucket('Weekly', 40)] }),
      codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(60, 5) }),
      claude('b@x.com', { rateLimitCurrent: 1 }),
    ], profiles, aliases, overrides, snapshot)
    const ann = out.find((i) => i.name === 'Ann')!
    expect(ann).toMatchObject({ colourKey: 'plum', count: 2, plain: false, isPrimary: true })
    expect(ann.groups.map((g) => g.providerId)).toEqual(['claude', 'codex'])
    // Worst case per label per provider: never merged across providers.
    expect(ann.groups.map((g) => g.buckets.find((b) => b.label === '5h')?.percent)).toEqual([30, 60])
    expect(ann.groups[0].email).toBe('a@x.com')
    expect(ann.groups[1].method).toBe('ChatGPT sign-in')
    expect(out.map((i) => i.name)).toEqual(['Ann', 'Bravo'])
  })

  it('a Codex session with no account named runs under the provider default', () => {
    const out = liveIdentityUsage([codex({ usageBuckets: cxBuckets(9, 9) }), claude('b@x.com')], profiles, aliases, overrides, snapshot)
    expect(out.find((i) => i.key === 'identity:i-a')?.groups.map((g) => g.providerId)).toEqual(['codex'])
  })

  it('an SSH session\'s remote account joins its identity\'s Codex group (#571)', () => {
    const out = liveIdentityUsage([
      claude('', { accountEmail: undefined, sshRemoteAccount: 'a@x.com', sessionType: 'ssh', rateLimitCurrent: 5 } as Partial<Session>),
      codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(1, 1) }),
    ], profiles, aliases, overrides, snapshot)
    expect(out).toHaveLength(1)
    expect(out[0].groups.map((g) => g.providerId)).toEqual(['claude', 'codex'])
  })

  it('D3: an API-key Codex account says "per token"; one that will never report says "no reading"; a reading clears the word', () => {
    const out = liveIdentityUsage([
      codex({ providerAccountId: 'cx-2' }),
      codex({ providerAccountId: 'cx-3', usageUnavailable: 'no-reading' } as Partial<Session>),
    ], profiles, aliases, overrides, snapshot)
    expect(out.find((i) => i.name === 'Cat')?.groups[0].word).toBe('per token')
    expect(out.find((i) => i.name === 'Dee')?.groups[0].word).toBe('no reading')
    const read = liveIdentityUsage([codex({ providerAccountId: 'cx-3', usageUnavailable: 'no-reading', usageBuckets: cxBuckets(3, 3) } as Partial<Session>)], profiles, aliases, overrides, snapshot)
    expect(read[0].groups[0].word).toBeUndefined()
  })

  it('without a registry, or with an account it does not know, a Codex session is left out; Claude Code is keyed by email as before', () => {
    const sessions = [codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(1, 1) }), claude('a@x.com'), claude('b@x.com')]
    expect(liveIdentityUsage(sessions, profiles, aliases, overrides, null).map((i) => i.key)).toEqual(['email:a@x.com', 'email:b@x.com'])
    expect(liveIdentityUsage([codex({ providerAccountId: 'nope' })], profiles, aliases, overrides, snapshot)).toEqual([])
  })
})

// ------------------------------------------------------------------ render --

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  useAccountProfilesStore.setState({ profiles })
  useProviderAccountsStore.setState({ snapshot, loaded: true })
  settings({})
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  useSessionStore.setState({ sessions: [] })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function settings(over: Record<string, unknown>, withCodex = true) {
  useSettingsStore.setState({
    settings: { ...DEFAULT_SETTINGS, ...choiceSettings(withCodex ? 'both' : 'claude'), codexAnswered: true, accountAliases: aliases, accountColourOverrides: overrides, ...over },
    isLoaded: true,
  })
}
function show(sessions: Session[]) {
  useSessionStore.setState({ sessions })
  act(() => { root.render(<MultiAccountStatusline />) })
}
const pills = () => Array.from(container.querySelectorAll('[data-testid="multi-account-pill"]')) as HTMLElement[]
const labels = () => pills().map((p) => p.querySelector('[data-testid="multi-account-pill-label"]')?.textContent)
const pillOf = (label: string) => pills().find((p) => p.querySelector('[data-testid="multi-account-pill-label"]')?.textContent === label)!
const marks = (el: Element) => Array.from(el.querySelectorAll('[data-testid^="provider-mark-"]')).map((m) => m.getAttribute('data-testid'))

/** jsdom does no layout: give the strip and each pill a width. The footer is
 *  one row (lane V3, finding 15): TWO_PILLS is room for two 200px pills and
 *  the "+N" control beside them (200 + 12 + 200 + 12 + 40 = 464), as two
 *  rows of one each gave before. */
const TWO_PILLS = 470
function measure(available: number, pill: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const tid = this.getAttribute('data-testid')
    const width = tid === 'multi-account-statusline' ? available : tid === 'multi-account-pill' ? pill : 0
    return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON() { return {} } } as DOMRect
  })
}

describe('MultiAccountStatusline, one pill per identity (usage track MP5)', () => {
  // MP5 review Q5: the footer before MP5 (895ee237) rendered this scenario to
  // HTML recorded once in 02c1280b (tests/fixtures/footer), which proved the
  // footer since renders it byte for byte the same. The standing check is what
  // a user sees: each pill's text, tooltip, order and colours, and its meters,
  // as the footer before MP5 drew them, beside a registry whose identities
  // have other names and colours.
  it('Claude Code only: each pill\'s text, tooltip, order, colours and meters as before MP5, in both display modes', () => {
    const D = String.fromCharCode(0x2014)
    // The pill sets color-mix(in srgb, <accent> 26%, transparent); jsdom 31
    // writes the style back with the second colour's share spelled out.
    const tint = (rgb: string) => `border-color: color-mix(in srgb, ${rgb} 26%, transparent 74%); background: color-mix(in srgb, ${rgb} 6%, transparent 94%);`
    const MAUVE = 'rgb(154, 140, 240)'
    const ROSE = 'rgb(239, 95, 126)'
    const expected = {
      meters: {
        labels: ['a@x.com', 'b@x.com', 'C@X.com'],
        titles: [`Alpha ${D} 2 live sessions\na@x.com`, `Bravo ${D} 1 live session\nb@x.com`, `Charlie ${D} 1 live session\nC@X.com`],
        bars: ['55', '40', '92', '10', '20', '75'],
        dots: [] as string[],
      },
      dots: {
        labels: ['Alpha', 'Bravo', 'Charlie'],
        titles: [
          `Alpha ${D} 2 live sessions\na@x.com\n5h ${D} 55%\nWeekly ${D} 40%\nFable ${D} 92%`,
          `Bravo ${D} 1 live session\nb@x.com\n5h ${D} 10%\nWeekly ${D} 20%`,
          `Charlie ${D} 1 live session\nC@X.com\n5h ${D} 75%`,
        ],
        bars: [] as string[],
        // The app's one band rule (2.1.3-beta.33 lane V2, usage-dots ragFor): yellow from 50,
        // so Alpha's worse window, 55%, is amber; its Fable 92% red; Charlie's 75% amber.
        dots: ['amber', 'red', 'green', 'amber'],
      },
    }
    useAccountProfilesStore.setState({ profiles: SCENARIO.profiles as AccountProfile[] })
    for (const mode of ['meters', 'dots'] as const) {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...SCENARIO.settings, footerAccountDisplay: mode } as typeof DEFAULT_SETTINGS, isLoaded: true })
      useSessionStore.setState({ sessions: SCENARIO.sessions as unknown as Session[] })
      act(() => { root.render(<MultiAccountStatusline />) })
      expect(labels(), mode).toEqual(expected[mode].labels)
      expect(pills().map((p) => p.title), mode).toEqual(expected[mode].titles)
      expect(pills().map((p) => p.getAttribute('style')), mode).toEqual([tint(MAUVE), tint(ROSE), tint(MAUVE)])
      expect(Array.from(container.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuenow')), mode).toEqual(expected[mode].bars)
      expect(Array.from(container.querySelectorAll('[data-testid="account-usage-dot"]')).map((d) => d.getAttribute('data-rag')), mode).toEqual(expected[mode].dots)
      expect(marks(container), mode).toEqual([])
    }
  })

  it('Claude Code only: the pills read as before (emails with meters, names with dots, no marks, the same order)', () => {
    settings({}, false)
    const sessions = [claude('b@x.com', { rateLimitCurrent: 10, rateLimitWeekly: 20 }), claude('a@x.com', { rateLimitCurrent: 30, rateLimitWeekly: 12 })]
    show(sessions)
    expect(labels()).toEqual(['a@x.com', 'b@x.com'])
    expect(marks(container)).toEqual([])
    expect(container.querySelector('[data-testid^="multi-account-group-"]')).toBeNull()
    settings({ footerAccountDisplay: 'dots' }, false)
    show(sessions)
    expect(labels()).toEqual(['Alpha', 'Bravo'])
  })

  it('Claude Code only, overflowing: "+N more accounts", each row coloured from the email override', () => {
    settings({}, false)
    measure(TWO_PILLS, 200)
    show([claude('a@x.com', { rateLimitCurrent: 1 }), claude('b@x.com', { rateLimitCurrent: 2 }), claude('c@x.com', { rateLimitCurrent: 3 })])
    const toggle = container.querySelector('[data-testid="multi-account-overflow-toggle"]') as HTMLElement
    expect(toggle.textContent).toBe('+1')
    expect(toggle.getAttribute('aria-label')).toBe('Show 1 more account')
    act(() => { toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    const row = container.querySelector('[data-testid="multi-account-overflow-row"]') as HTMLElement
    expect(row.textContent).toContain('c@x.com')
    const dot = row.querySelector('span > span') as HTMLElement
    expect(dot.style.background).toBe(hexToRgb(resolveIdentityColor(resolveAccountColourKey('c@x.com', overrides, undefined), 'dark')))
  })

  it('a linked identity is one pill: its name, a Claude Code group and a Codex group, each led by its mark, a rule between', () => {
    show([
      claude('a@x.com', { usageBuckets: [bucket('5h', 30), bucket('Weekly', 40)] }),
      codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(60, 5) }),
      claude('b@x.com', { rateLimitCurrent: 1 }),
    ])
    expect(labels()).toEqual(['Ann', 'b@x.com'])
    const ann = pillOf('Ann')
    expect(Array.from(ann.querySelectorAll('[data-testid^="multi-account-group-"]')).map((g) => g.getAttribute('data-testid')))
      .toEqual(['multi-account-group-claude', 'multi-account-group-rule', 'multi-account-group-codex'])
    expect(marks(ann)).toEqual(['provider-mark-claude', 'provider-mark-codex'])
    expect(ann.querySelectorAll('[role="progressbar"]')).toHaveLength(4)
    expect(ann.title).toContain(`Codex ${String.fromCharCode(0xb7)} ChatGPT sign-in`)
    // The plain Claude Code pill beside it keeps no mark.
    expect(marks(pillOf('b@x.com'))).toEqual([])
  })

  it('a Codex-only identity: its name, the Codex mark, its meters', () => {
    show([codex({ providerAccountId: 'cx-3', usageBuckets: cxBuckets(18, 47) }), claude('b@x.com')])
    const dee = pillOf('Dee')
    expect(marks(dee)).toEqual(['provider-mark-codex'])
    expect(Array.from(dee.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['18', '47'])
  })

  it('D3: "per token" and "no reading" instead of a placeholder, with no shimmer', () => {
    show([codex({ providerAccountId: 'cx-2' }), codex({ providerAccountId: 'cx-3', usageUnavailable: 'no-reading' } as Partial<Session>)])
    expect(pillOf('Cat').querySelector('[data-testid="multi-account-word"]')?.textContent).toBe('per token')
    expect(pillOf('Dee').querySelector('[data-testid="multi-account-word"]')?.textContent).toBe('no reading')
    expect(container.querySelector('[data-testid="rate-limit-pending"]')).toBeNull()
    expect(container.querySelector('.statusline-pending-track')).toBeNull()
  })

  it('a Codex group waiting for its first reading shows the placeholder only while the status line is on', () => {
    show([codex({ providerAccountId: 'cx-3' }), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(pillOf('Dee').querySelectorAll('[data-testid="rate-limit-pending"]')).toHaveLength(2)
    settings({ statusLineEnabled: false })
    show([codex({ providerAccountId: 'cx-3' }), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(pillOf('Dee').querySelector('[data-testid="rate-limit-pending"]')).toBeNull()
  })

  // CXF38 part 2's open point, fixed at the beta.38 merge: the strip's rule on
  // the bottom bar. A Codex account whose report came with no window is not
  // waiting: its credits, or "Limits: not reported" once, never a waiting
  // meter (ADR-042: never a zero bar); its credits follow its meters, as on
  // the strip. Only the provider whose report it is: a Claude Code session's
  // fields are never read.
  const FIGURE = { hasCredits: true, unlimited: false, balance: 1250 }
  const count = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n)
  const creditsOf = (el: Element) => el.querySelector('[data-testid="multi-account-credits"]')?.textContent ?? null
  const notReported = (el: Element) => Array.from(el.querySelectorAll('[data-testid="rate-limit-not-reported"]')).map((n) => n.textContent)
  it('a Codex group whose report came with no window: its credits, or Limits: not reported once, never a waiting meter', () => {
    show([codex({ providerAccountId: 'cx-3', allowanceReported: true, allowanceCredits: FIGURE } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    let dee = pillOf('Dee')
    expect(dee.querySelector('[data-testid="rate-limit-pending"]')).toBeNull()
    expect(creditsOf(dee)).toBe(`credits: ${count(1250)}`)
    expect(notReported(dee)).toEqual([])
    expect(dee.title).toContain(`credits: ${count(1250)}`)
    expect(dee.title).not.toContain('No reading yet')
    show([codex({ providerAccountId: 'cx-3', allowanceReported: true } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    dee = pillOf('Dee')
    expect(dee.querySelector('[data-testid="rate-limit-pending"]')).toBeNull()
    expect(creditsOf(dee)).toBeNull()
    expect(notReported(dee)).toEqual(['Limits:not reported'])
    expect(dee.title).toContain('Codex reported no 5-hour or weekly window for this account')
    // Dots: no waiting dot either; the credits, or a no-reading dot that says why.
    settings({ footerAccountDisplay: 'dots' })
    show([codex({ providerAccountId: 'cx-3', allowanceReported: true, allowanceCredits: FIGURE } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    dee = pillOf('Dee')
    expect(dee.querySelector('[data-testid="account-usage-dot-pending"]')).toBeNull()
    expect(creditsOf(dee)).toBe(`credits: ${count(1250)}`)
    show([codex({ providerAccountId: 'cx-3', allowanceReported: true } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    dee = pillOf('Dee')
    expect(dee.querySelector('[data-testid="account-usage-dot-pending"]')).toBeNull()
    expect((dee.querySelector('[data-testid="account-usage-dot-no-reading"]') as HTMLElement | null)?.title).toBe('Codex reported no 5-hour or weekly window for this account')
  })

  it('a Codex group\'s credits follow its meters; a value of the wrong shape and a Claude Code session\'s fields are never read', () => {
    show([codex({ providerAccountId: 'cx-3', usageBuckets: cxBuckets(18, 47), allowanceReported: true, allowanceCredits: { hasCredits: false, unlimited: true, balance: null } } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    const dee = pillOf('Dee')
    expect(Array.from(dee.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['18', '47'])
    expect(creditsOf(dee)).toBe('credits: Unlimited')
    show([codex({ providerAccountId: 'cx-3', allowanceReported: true, allowanceCredits: { hasCredits: 'yes', unlimited: false, balance: 5 } } as unknown as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(creditsOf(pillOf('Dee'))).toBeNull()
    expect(notReported(pillOf('Dee'))).toEqual(['Limits:not reported'])
    settings({}, false)
    show([claude('a@x.com', { allowanceReported: true, allowanceCredits: FIGURE } as Partial<Session>), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(pillOf('a@x.com').querySelectorAll('[data-testid="rate-limit-pending"]')).toHaveLength(2)
    expect(creditsOf(pillOf('a@x.com'))).toBeNull()
  })

  it('D2: a window past its reset shows a static no-reading meter, and the others keep their figures', () => {
    const past = new Date(Date.now() - 60_000).toISOString()
    show([codex({ providerAccountId: 'cx-3', usageBuckets: [bucket('5h', 70, { key: 'codex/300:', resetsAt: past }), bucket('Weekly', 40, { key: 'codex/10080:' })] }), claude('b@x.com', { rateLimitCurrent: 1 })])
    const dee = pillOf('Dee')
    const still = dee.querySelector('[data-testid="rate-limit-no-reading"]') as HTMLElement
    expect(still).not.toBeNull()
    expect(still.querySelector('.statusline-pending-track')).toBeNull()
    // PARI42 PR 2: it says Not read, with no bar and no percent.
    expect(still.title).toMatch(/Not read, reset /)
    expect(still.textContent).toMatch(/Not read$/)
    expect(Array.from(dee.querySelectorAll('[role="progressbar"][aria-valuenow]')).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['40'])
  })

  it('D2 in dots mode: a window past its reset is a static hollow dot, one group per provider each led by its mark', () => {
    settings({ footerAccountDisplay: 'dots' })
    const past = new Date(Date.now() - 60_000).toISOString()
    show([
      claude('a@x.com', { usageBuckets: [bucket('5h', 95)] }),
      codex({ providerAccountId: 'cx-1', usageBuckets: [bucket('5h', 10, { key: 'codex/300:', resetsAt: past })] }),
      claude('b@x.com', { rateLimitCurrent: 1 }),
    ])
    const ann = pillOf('Ann')
    expect(marks(ann)).toEqual(['provider-mark-claude', 'provider-mark-codex'])
    expect(ann.querySelector('[data-testid="multi-account-group-claude"] [data-testid="account-usage-dot"]')?.getAttribute('data-rag')).toBe('red')
    expect(ann.querySelector('[data-testid="multi-account-group-codex"] [data-testid="account-usage-dot-no-reading"]')).not.toBeNull()
    expect(ann.querySelector('[data-testid="multi-account-group-codex"] [data-testid="account-usage-dot"]')).toBeNull()
  })

  it('a window that resets while the footer is on screen turns to no reading on time', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const soon = new Date(Date.now() + 60_000).toISOString()
    show([codex({ providerAccountId: 'cx-3', usageBuckets: [bucket('5h', 70, { key: 'codex/300:', resetsAt: soon })] }), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(pillOf('Dee').querySelector('[data-testid="rate-limit-no-reading"]')).toBeNull()
    act(() => { vi.advanceTimersByTime(61_000) })
    expect(pillOf('Dee').querySelector('[data-testid="rate-limit-no-reading"]')).not.toBeNull()
  })

  it('with Codex in use the overflow counts identities, with a sub-row per provider group', () => {
    measure(TWO_PILLS, 200)
    show([
      claude('a@x.com', { rateLimitCurrent: 5 }), codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(6, 7) }),
      claude('b@x.com', { rateLimitCurrent: 1 }), codex({ providerAccountId: 'cx-3', usageBuckets: cxBuckets(8, 9) }), codex({ providerAccountId: 'cx-2' }),
      claude('c@x.com', { rateLimitCurrent: 2 }), codex({ providerAccountId: 'cx-4', usageBuckets: cxBuckets(3, 4) }),
    ])
    const toggle = container.querySelector('[data-testid="multi-account-overflow-toggle"]') as HTMLElement
    expect(toggle.getAttribute('aria-label')).toBe('Show 3 more identities')
    act(() => { toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    const rows = Array.from(container.querySelectorAll('[data-testid="multi-account-overflow-row"]')) as HTMLElement[]
    expect(rows.map((r) => r.querySelector('.font-medium')?.textContent)).toEqual(['Cat', 'Dee', 'Eve'])
    expect(rows[0].querySelector('[data-testid="multi-account-overflow-group-codex"]')?.textContent).toContain('per token')
    expect(marks(rows[1])).toEqual(['provider-mark-codex'])
    // A linked identity: a sub-row per provider, each led by its mark.
    expect(Array.from(rows[2].querySelectorAll('[data-testid^="multi-account-overflow-group-"]')).map((g) => g.getAttribute('data-testid')))
      .toEqual(['multi-account-overflow-group-claude', 'multi-account-overflow-group-codex'])
    expect(marks(rows[2])).toEqual(['provider-mark-claude', 'provider-mark-codex'])
  })

  it('the footer\'s hidden labels: a bare label is Claude Code\'s (as it always was); "codex:<label>" is Codex\'s', () => {
    settings({ footerHiddenUsageBuckets: ['Weekly', 'codex:5h'] })
    show([
      claude('a@x.com', { usageBuckets: [bucket('5h', 30), bucket('Weekly', 40)] }),
      codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(60, 5) }),
      claude('b@x.com', { rateLimitCurrent: 1 }),
    ])
    const ann = pillOf('Ann')
    const bars = (p: string) => Array.from(ann.querySelectorAll(`[data-testid="multi-account-group-${p}"] [role="progressbar"]`)).map((b) => b.getAttribute('aria-label'))
    expect(bars('claude')).toEqual(['5h rate limit used'])
    expect(bars('codex')).toEqual(['Weekly rate limit used'])
  })

  // Usage track MP6 (as drawn): a pill still waiting for its first reading
  // says so in its tooltip, a plain Claude Code one too, while the status line
  // is on.
  it('a pill waiting for its first reading says so in its tooltip, only while the status line is on', () => {
    settings({}, false)
    show([claude('a@x.com'), claude('b@x.com', { rateLimitCurrent: 1 })])
    // L5.5: in the meter's own words, which claim no wait for the status line.
    const PENDING = 'No reading yet; it shows once the session reports one'
    expect(pillOf('a@x.com').title).toContain(PENDING)
    expect(pillOf('a@x.com').title).not.toContain('Waiting for the status line')
    expect(pillOf('b@x.com').title).not.toContain(PENDING)
    settings({ statusLineEnabled: false }, false)
    show([claude('a@x.com'), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect(pillOf('a@x.com').title).not.toContain(PENDING)
  })

  // MP5 review S1.
  it('a linked pill\'s tooltip says the reset time; a plain pill keeps its text as before', () => {
    const at = future(3)
    show([
      claude('a@x.com', { usageBuckets: [bucket('5h', 30, { resetsAt: at })] }),
      codex({ providerAccountId: 'cx-1', usageBuckets: [bucket('5h', 60, { key: 'codex/300:', resetsAt: at })] }),
      claude('b@x.com', { usageBuckets: [bucket('5h', 10, { resetsAt: at })] }),
    ])
    expect(pillOf('Ann').title).toContain(`resets ${formatResetTime(at)}`)
    expect(pillOf('Ann').title).not.toContain(at)
    expect(pillOf('b@x.com').title).toContain(`resets ${at}`)
  })

  // MP5 review S2: a waiting account in the "+N" popover shows the placeholder
  // bars while the status line is on (as drawn), and none while it is off.
  it('the overflow shows a waiting account\'s placeholder bars only while the status line is on', () => {
    for (const on of [true, false]) {
      settings({ statusLineEnabled: on }, false)
      measure(TWO_PILLS, 200)
      show([claude('a@x.com', { rateLimitCurrent: 1 }), claude('b@x.com', { rateLimitCurrent: 2 }), claude('c@x.com')])
      const toggle = container.querySelector('[data-testid="multi-account-overflow-toggle"]') as HTMLElement
      act(() => { toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      const row = container.querySelector('[data-testid="multi-account-overflow-row"]') as HTMLElement
      expect(row.textContent, String(on)).toContain('c@x.com')
      expect(row.querySelectorAll('[data-testid="rate-limit-pending"]').length, String(on)).toBe(on ? 2 : 0)
      act(() => { toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      vi.restoreAllMocks()
    }
  })

  // MP5 review S3: a dot's title in the drawn form, no dash.
  it('a no-reading dot\'s title reads "5h Not read, reset <time>"', () => {
    settings({ footerAccountDisplay: 'dots' })
    const past = new Date(Date.now() - 60_000).toISOString()
    show([codex({ providerAccountId: 'cx-3', usageBuckets: [bucket('5h', 10, { key: 'codex/300:', resetsAt: past })] }), claude('b@x.com', { rateLimitCurrent: 1 })])
    expect((pillOf('Dee').querySelector('[data-testid="account-usage-dot-no-reading"]') as HTMLElement).title).toBe(`5h Not read, reset ${formatResetTime(past)}`)
  })

  it('two Codex accounts on one identity: one Codex group in the pill, its meters the worst case, its tooltip the method behind it', () => {
    show([codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(20, 30) }), codex({ providerAccountId: 'cx-6', usageBuckets: cxBuckets(70, 10) }), claude('b@x.com', { rateLimitCurrent: 1 })])
    const ann = pillOf('Ann')
    expect(Array.from(ann.querySelectorAll('[data-testid^="multi-account-group-"]')).map((g) => g.getAttribute('data-testid'))).toEqual(['multi-account-group-codex'])
    expect(Array.from(ann.querySelectorAll('[role="progressbar"]')).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['70', '30'])
    expect(ann.title).toContain(`Codex ${String.fromCharCode(0xb7)} Device code`)
  })

  it('shows nothing with fewer than two identities live, however many sessions', () => {
    show([claude('a@x.com', { rateLimitCurrent: 1 }), codex({ providerAccountId: 'cx-1', usageBuckets: cxBuckets(1, 1) })])
    expect(container.querySelector('[data-testid="multi-account-statusline"]')).toBeNull()
  })
})

function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

// PARI42 PR 2: the footer says how old each limit is, by the same rule as the strip.
describe('the footer says how old each limit is', () => {
  it('a window read three hours ago shows its age; one with no time of its own takes its session\'s', () => {
    const read = Date.now() - 3 * 3_600_000
    show([
      claude('a@x.com', { usageReadAt: read, usageBuckets: [bucket('5h', 10), bucket('Weekly', 20), bucket('Fable', 30, { key: 'weekly:Fable', readingAt: Date.now() - 50 * 3_600_000 })] }),
      claude('b@x.com', { usageReadAt: Date.now() - 1_000, rateLimitCurrent: 1, rateLimitWeekly: 2 }),
    ])
    const ann = pillOf('a@x.com')
    expect(Array.from(ann.querySelectorAll('[data-testid="rate-limit-age"]')).map((e) => e.textContent)).toEqual(['3h old', '3h old', '2d old'])
    expect(pillOf('b@x.com').querySelectorAll('[data-testid="rate-limit-age"]')).toHaveLength(0)
  })

  it('the pill\'s tooltip says the age of an old figure, and so do the dots\' own titles in dots mode; a figure read just now says none', () => {
    const DASH = String.fromCharCode(0x2014)
    const MIDDOT = String.fromCharCode(0xb7)
    const sessions = () => [
      claude('a@x.com', { usageReadAt: Date.now() - 3 * 3_600_000, usageBuckets: [bucket('5h', 10), bucket('Weekly', 20), bucket('Fable', 30, { key: 'weekly:Fable' })] }),
      claude('b@x.com', { usageReadAt: Date.now() - 1_000, rateLimitCurrent: 1, rateLimitWeekly: 2 }),
    ]
    show(sessions())
    const lines = pillOf('a@x.com').title.split('\n')
    expect(lines.filter((l) => l.includes('3h old'))).toHaveLength(3)
    expect(lines.find((l) => l.startsWith('5h'))).toContain(` ${DASH} 3h old`)
    expect(pillOf('b@x.com').title).not.toContain('old')
    act(() => root.render(null))
    settings({ footerAccountDisplay: 'dots' })
    show(sessions())
    // A pill of dots is named by its alias.
    const dots = Array.from(pillOf('Alpha').querySelectorAll('[data-testid="account-usage-dot"]')) as HTMLElement[]
    expect(dots.map((d) => d.title)).toEqual([`5h 10% 3h old ${MIDDOT} Weekly 20% 3h old`, 'Fable 30% 3h old'])
    expect(pillOf('Alpha').title).toContain(`5h ${DASH} 10% ${DASH} 3h old`)
    expect(Array.from(pillOf('Bravo').querySelectorAll('[data-testid="account-usage-dot"]')).map((d) => (d as HTMLElement).title)).toEqual([`5h 1% ${MIDDOT} Weekly 2%`])
  })

  it('a footer of dots with a figure that has a time redraws once a minute, so the age in their titles moves', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    const spy = vi.spyOn(globalThis, 'setInterval')
    settings({ footerAccountDisplay: 'dots' })
    show([claude('a@x.com', { usageReadAt: Date.now() - 9 * 60_000, usageBuckets: [bucket('5h', 10)] }), claude('b@x.com', { usageReadAt: Date.now(), rateLimitCurrent: 1 })])
    expect(spy.mock.calls.filter((c) => c[1] === 60_000).length).toBe(1)
    const title = () => (pillOf('Alpha').querySelector('[data-testid="account-usage-dot"]') as HTMLElement).title
    expect(title()).toBe('5h 10%')
    act(() => { vi.advanceTimersByTime(2 * 60_000) })
    expect(title()).toBe('5h 10% 11m old')
  })

  it('at an equal percent of one window the known time wins, then the newest, whichever session is listed first', () => {
    const n = Date.now()
    const at = future(2)
    const read = (ago: number) => bucket('Weekly', 40, { resetsAt: at, readingAt: n - ago })
    const unknown = bucket('Weekly', 40, { resetsAt: at, timeUnknown: true })
    expect(preferBucket(read(3 * 3_600_000), read(1_000), n)).toBe(true)
    expect(preferBucket(read(1_000), read(3 * 3_600_000), n)).toBe(false)
    expect(preferBucket(unknown, read(3 * 3_600_000), n)).toBe(true)
    expect(preferBucket(read(3 * 3_600_000), unknown, n)).toBe(false)
    // A higher percent still decides first, whatever the times.
    expect(preferBucket(bucket('Weekly', 40, { resetsAt: at, readingAt: n - 1_000 }), bucket('Weekly', 41, { resetsAt: at, readingAt: n - 3 * 3_600_000 }), n)).toBe(true)
    const idle = claude('a@x.com', { usageReadAt: n - 3 * 3_600_000, usageBuckets: [bucket('Weekly', 40, { resetsAt: at })] })
    const busy = claude('a@x.com', { usageReadAt: n - 1_000, usageBuckets: [bucket('Weekly', 40, { resetsAt: at })] })
    const stale = claude('a@x.com', { usageTimeUnknown: true, usageBuckets: [bucket('Weekly', 40, { resetsAt: at })] })
    for (const sessions of [[idle, busy], [busy, idle], [stale, idle, busy], [idle, busy, stale], [busy, stale, idle]]) {
      const out = liveIdentityUsage(sessions, profiles, aliases, overrides, snapshot, n)
      expect(out[0].groups[0].buckets.map((b) => [b.percent, b.readingAt, b.timeUnknown])).toEqual([[40, n - 1_000, undefined]])
    }
  })

  it('a footer with a limit on it redraws once a minute, so the age moves; one with none starts no such timer', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    const spy = vi.spyOn(globalThis, 'setInterval')
    show([claude('a@x.com', { usageReadAt: Date.now() - 9 * 60_000, rateLimitCurrent: 5 }), claude('b@x.com', { usageReadAt: Date.now(), rateLimitCurrent: 1 })])
    expect(spy.mock.calls.filter((c) => c[1] === 60_000).length).toBe(1)
    expect(container.querySelectorAll('[data-testid="rate-limit-age"]')).toHaveLength(0)
    act(() => { vi.advanceTimersByTime(2 * 60_000) })
    expect(Array.from(container.querySelectorAll('[data-testid="rate-limit-age"]')).map((e) => e.textContent)).toEqual(['11m old'])
    spy.mockClear()
    show([claude('a@x.com', {}), claude('b@x.com', {})])
    expect(spy.mock.calls.filter((c) => c[1] === 60_000).length).toBe(0)
  })
})

describe('the statusline subscription stamps the time a status came (PARI42 PR 2)', () => {
  const run = (ticks: Array<Record<string, unknown>>) => {
    let cb: ((d: unknown) => void) | null = null
    ;(window as any).electronAPI = { statusline: { onUpdate: (fn: (d: unknown) => void) => { cb = fn; return () => { cb = null } } } }
    act(() => { root.render(null) })
    useSessionStore.setState({ sessions: [{ id: 's-time', label: 'a', status: 'idle', provider: 'claude' } as Session] })
    const Host: React.FC = () => { useStatuslineSubscription('s-time'); return null }
    act(() => { root.render(<Host />) })
    for (const t of ticks) act(() => { cb!({ sessionId: 's-time', ...t }) })
    return useSessionStore.getState().sessions[0] as Session & { usageReadAt?: number; usageTimeUnknown?: boolean }
  }

  it('a status with windows is stamped with the time it came', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    expect(run([{ rateLimitCurrent: 10 }]).usageReadAt).toBe(Date.parse('2026-12-20T12:00:00.000Z'))
  })

  it('a status with none leaves the stamp as it was', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const first = Date.now()
    vi.setSystemTime(first + 5 * 60_000)
    expect(run([{ rateLimitCurrent: 10 }, { model: 'm' }, { usageBuckets: [] }]).usageReadAt).toBe(first + 5 * 60_000)
    vi.setSystemTime(first + 99 * 60_000)
    expect(useSessionStore.getState().sessions[0].usageReadAt).toBe(first + 5 * 60_000)
  })

  it('windows main marks as of a time not known are not stamped, and a later status with a time clears the mark', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const s = run([{ rateLimitCurrent: 10, windowsTimeUnknown: true }])
    expect(s.usageReadAt).toBeUndefined()
    expect(s.usageTimeUnknown).toBe(true)
    const again = run([{ rateLimitCurrent: 10, windowsTimeUnknown: true }, { rateLimitCurrent: 12 }])
    expect(again.usageTimeUnknown).toBeUndefined()
    expect(again.usageReadAt).toBe(Date.parse('2026-12-20T12:00:00.000Z'))
  })

  it('extra usage is stamped with the time it came, or the time main says it was read; a status with none leaves the stamp', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const extra = { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }
    const readAt = Date.now() - 3 * 3_600_000
    expect((run([{ rateLimitExtra: extra }]) as { rateLimitExtraAt?: number }).rateLimitExtraAt).toBe(Date.now())
    expect((run([{ rateLimitExtra: extra, rateLimitExtraAt: readAt }]) as { rateLimitExtraAt?: number }).rateLimitExtraAt).toBe(readAt)
    expect((run([{ rateLimitExtra: extra, rateLimitExtraAt: readAt }, { model: 'm' }]) as { rateLimitExtraAt?: number }).rateLimitExtraAt).toBe(readAt)
  })

  it('a status that says when its reading was made is stamped with that time, and not with the time it came', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const wasAt = Date.now() - 20 * 3_600_000
    // A resumed conversation's rollout is read from its start: the last reading in it can be a day old.
    expect(run([{ rateLimitCurrent: 10, rateLimitsAt: wasAt }]).usageReadAt).toBe(wasAt)
    // A window with no time of its own takes it when stored, and the session's own figures have none to take.
    const withBuckets = run([{ usageBuckets: [bucket('5h', 10)], rateLimitsAt: wasAt }])
    expect(withBuckets.usageBuckets!.map((b) => b.readingAt)).toEqual([wasAt])
    expect(withBuckets.usageReadAt).toBeUndefined()
    // Not a time: the time it came.
    expect(run([{ rateLimitCurrent: 10, rateLimitsAt: 'soon' }]).usageReadAt).toBe(Date.now())
  })

  // The rule of a window's time (usage-labels.ts withWindowTime): its own time or mark first; the status's only for a
  // window with none; and with no time of the status either, the mark that it is not known.
  it('buckets main gave a time or a mark of their own keep it; buckets with neither take the time the status came, or the mark when that is not known', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const now = Date.now()
    const times = (s: Session) => (s.usageBuckets ?? []).map((b) => [b.label, b.readingAt, b.timeUnknown])
    const own = run([{ usageBuckets: [bucket('5h', 10, { readingAt: 5 }), bucket('Weekly', 20, { timeUnknown: true }), bucket('Fable', 30)] }])
    expect(times(own)).toEqual([['5h', 5, undefined], ['Weekly', undefined, true], ['Fable', now, undefined]])
    expect(own.usageReadAt).toBeUndefined()
    expect(times(run([{ usageBuckets: [bucket('Fable', 30)], windowsTimeUnknown: true }]))).toEqual([['Fable', undefined, true]])
  })

  it('a later status\'s time is never laid over the windows of an earlier one: the windows stored at one time keep it, the session\'s own figures take the later', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'))
    const first = Date.now()
    let cb: ((d: unknown) => void) | null = null
    ;(window as any).electronAPI = { statusline: { onUpdate: (fn: (d: unknown) => void) => { cb = fn; return () => { cb = null } } } }
    act(() => { root.render(null) })
    useSessionStore.setState({ sessions: [{ id: 's-later', label: 'a', status: 'idle', provider: 'claude' } as Session] })
    const Host: React.FC = () => { useStatuslineSubscription('s-later'); return null }
    act(() => { root.render(<Host />) })
    act(() => { cb!({ sessionId: 's-later', usageBuckets: [bucket('Fable', 30)] }) })
    vi.setSystemTime(first + 3 * 3_600_000)
    act(() => { cb!({ sessionId: 's-later', rateLimitCurrent: 61 }) })
    const s = useSessionStore.getState().sessions[0] as Session & { usageReadAt?: number }
    expect(s.usageBuckets!.map((b) => b.readingAt)).toEqual([first])
    expect(s.usageReadAt).toBe(first + 3 * 3_600_000)
  })
})

// ------------------------------------------------ the statusline subscription --

describe('a helper tab whose session is not on the account its machine names now', () => {
  it('counts nothing under the address the start read once main says no account is named', () => {
    let cb: ((d: unknown) => void) | null = null
    ;(window as any).electronAPI = { statusline: { onUpdate: (fn: (d: unknown) => void) => { cb = fn; return () => { cb = null } } } }
    useSessionStore.setState({ sessions: [{ id: 's-other', label: 'a', status: 'idle', provider: 'claude', sessionType: 'ssh', profileId: 'p2' } as Session] })
    const Host: React.FC = () => { useStatuslineSubscription('s-other'); return null }
    act(() => { root.render(<Host />) })
    const count = () => liveIdentityUsage(useSessionStore.getState().sessions, profiles, aliases, overrides, snapshot)
    act(() => { cb!({ sessionId: 's-other', accountEmail: 'b@x.com', rateLimitCurrent: 9 }) })
    expect(count().map((i) => [i.email, i.count])).toEqual([['b@x.com', 1]])
    act(() => { cb!({ sessionId: 's-other', remoteAccountNotShown: 'other-account', rateLimitCurrent: 9, rateLimitWeekly: 40 }) })
    expect(count()).toEqual([])
  })
})

describe('useStatuslineSubscription carries the reading time and D3 (usage track MP5)', () => {
  it('copies usageUnavailable onto the session', () => {
    let cb: ((d: unknown) => void) | null = null
    ;(window as any).electronAPI = { statusline: { onUpdate: (fn: (d: unknown) => void) => { cb = fn; return () => { cb = null } } } }
    useSessionStore.setState({ sessions: [{ id: 's-sub', label: 'a', status: 'idle', provider: 'codex' } as Session] })
    const Host: React.FC = () => { useStatuslineSubscription('s-sub'); return null }
    act(() => { root.render(<Host />) })
    act(() => { cb!({ sessionId: 's-sub', usageUnavailable: 'no-reading' }) })
    const s = useSessionStore.getState().sessions[0]
    expect(s.usageUnavailable).toBe('no-reading')
  })
})
