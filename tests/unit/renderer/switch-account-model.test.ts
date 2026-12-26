// The Switch Account list's rules (2.1.3-beta.33;
// the approved "Switch Account menu and dialog" mockup v3 and the
// owner's direction it implements: two groups, "Not in use at top, and they
// should be organised by least usage first - getting its datab from the same
// source as the fixed acccounts page", "a RAG pill and a percentage ... and
// number of hours to reset").
//  - The figures are the Accounts page's own: the share of the window the
//    page judges by (#564: the week; the 5h window only while it is used up
//    and the week is not) and the hours to its reset, one number rounded up.
//  - The band is the app's one rule (ragFor, 2.1.3-beta.33 lane V2: the
//    rule the mockup draws): green below 50, amber to 89, red from 90; no
//    share, no band.
//  - Two groups, Not in use then In use, each the least used first, an
//    account with no share after every share.
//  - Primary and Default tell apart two accounts that share an address.
//  - Each account's action on the tab's machine; no Adopt, no state words.
// PURE: the model's functions over the owner's seed
// (tests/unit/renderer/fixtures/accounts-page-seeds.ts) and hand-made reads.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { ledgerItems, type LedgerItem } from '../../../src/renderer/components/accounts/ledger'
import { ragFor } from '../../../src/renderer/components/usage-dots'
import type { AccountsPageData } from '../../../src/renderer/components/accounts/model'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import { mergeUsage, switchAction, switchBand, switchFigure, switchGroups, switchOrder, switchRows, type SwitchAllowed, type SwitchPlace, type SwitchRow } from '../../../src/renderer/components/switch-account/model'
import { HOUR, MIN, NOW, PROFILES, REGISTRY, ownerSeed, pid, rid, weekly, session as fiveHour } from './fixtures/accounts-page-seeds'
import { ACCOUNT_ACTION_WORDS, ACCOUNT_STATE_WORDS } from '../../../src/shared/account-state-words'
import { NOT_READ, SIGN_IN, USED_BY_ANOTHER_INSTALL } from '../../../src/renderer/components/accounts/words'

const data = (over: (d: AccountsPageData) => void = () => {}): AccountsPageData => {
  const { initialOpen: _o, reloadProfiles: _r, ...seed } = ownerSeed()
  const d = { ...seed, now: NOW } as AccountsPageData
  over(d)
  return d
}
const here = (signingIn: string[] = []): SwitchPlace => ({ kind: 'here', signingIn: new Set(signingIn) })
const machine = (read: HostMachineAccounts | undefined, signingIn: string[] = []): SwitchPlace => ({ kind: 'machine', read, signingIn: new Set(signingIn) })

/** The rows of the seed's profiles, every one offered. */
function profileRows(d: AccountsPageData, place: SwitchPlace = here(), current = pid('w0rk')): SwitchRow[] {
  const items = ledgerItems(d).filter((it) => it.providerId === PROFILES)
  const allowed = d.profiles.list.map((p) => ({ id: p.id, label: p.name, current: p.id === current, disabled: p.active === false }))
  return switchRows({ allowed, items, providerId: PROFILES, source: 'profile', place, now: d.now })
}
const names = (rows: readonly SwitchRow[]) => rows.map((r) => r.name)
const rowOf = (rows: readonly SwitchRow[], slug: string) => rows.find((r) => r.id === pid(slug))!

// CXF38 part 2 (2.1.3-beta.38): a registry account whose reading is its
// credits alone (no window) has no share: a dash, and its credits as the
// hover, as its card says them; never a 0%.
describe('a reading of credits alone', () => {
  it('no share, the credits count as the hover', () => {
    const d = data((x) => { x.registry.usage[rid(1)] = { ...x.registry.usage[rid(1)]!, buckets: [] } })
    const item = ledgerItems(d).find((it) => it.providerId === REGISTRY && it.account.id === rid(1))!
    expect(switchFigure(item, NOW)).toMatchObject({ used: null, band: 'none', hours: null, usedTitle: `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(412)} credits` })
  })
})

describe('the band: the app\'s one rule (ragFor), its edges', () => {
  it('green to 49, amber from 50 to 89, red from 90; no share, none', () => {
    expect(switchBand(0)).toBe('green')
    expect(switchBand(49)).toBe('green')
    expect(switchBand(50)).toBe('amber')
    expect(switchBand(69)).toBe('amber')
    expect(switchBand(70)).toBe('amber')
    expect(switchBand(89)).toBe('amber')
    expect(switchBand(90)).toBe('red')
    expect(switchBand(100)).toBe('red')
    expect(switchBand(null)).toBe('none')
    // The same as the page's dot, at every share.
    for (let p = 0; p <= 100; p++) expect(switchBand(p)).toBe(ragFor(p))
  })
})

describe('the figures are the Accounts page\'s', () => {
  it('the share of the judged window and the hours to its reset, rounded up', () => {
    const rows = profileRows(data())
    // Research: the week, 3%, its reset 5 d 11 h 42 min away: 132 h.
    expect(rowOf(rows, 'res3arch')).toMatchObject({ used: 3, band: 'green', hours: 132, approx: false })
    // Client A: its 5h window used up and its week not: the 5h window, at 100.
    expect(rowOf(rows, 'cl1enta')).toMatchObject({ used: 100, band: 'red' })
    // Family: a projected reading, shown with "~".
    expect(rowOf(rows, 'fam1ly').approx).toBe(true)
  })

  it('99 h and a minute is 100 h; 59 minutes is 1 h', () => {
    const at = (ms: number) => profileRows(data((d) => { d.profiles.usage[pid('res3arch')] = { ...d.profiles.usage[pid('res3arch')], buckets: [weekly(10, NOW + ms)] } }))
    expect(rowOf(at(99 * HOUR + MIN), 'res3arch').hours).toBe(100)
    expect(rowOf(at(59 * MIN), 'res3arch').hours).toBe(1)
  })

  it('the 5h window is never the figure while the week is not used up beside it', () => {
    const rows = profileRows(data((d) => { d.profiles.usage[pid('res3arch')] = { ...d.profiles.usage[pid('res3arch')], buckets: [fiveHour(95, NOW + HOUR), weekly(12, NOW + 30 * HOUR)] } }))
    expect(rowOf(rows, 'res3arch')).toMatchObject({ used: 12, hours: 30 })
  })

  // F2 (owner, 12 Dec 2026): a week past its reset with no newer reading is
  // not known, never 0%: a dash, the words and the age as the hover, and it
  // sorts after every account with a known figure.
  it('a week past its reset: no share (a dash), "No reading since reset" and the age as the hover, never 0% and never its 5h window', () => {
    const rows = profileRows(data((d) => {
      d.profiles.usage[pid('res3arch')] = { ...d.profiles.usage[pid('res3arch')], fetchedAt: NOW - 4 * 24 * HOUR, buckets: [fiveHour(7, NOW + HOUR), weekly(100, NOW - HOUR)] }
    }))
    const r = rowOf(rows, 'res3arch')
    expect(r).toMatchObject({ used: null, band: 'none', hours: null, approx: false })
    expect(r.usedTitle).toBe('No reading since reset · 4 days ago')
    const free = switchGroups(rows).find((g) => g.id === 'free')!
    const at = names(free.rows).indexOf('Research')
    expect(at).toBeGreaterThan(0)
    // After every row with a known share; only rows with none come after it.
    expect(free.rows.slice(0, at).every((x) => x.used !== null)).toBe(true)
    expect(free.rows.slice(at).every((x) => x.used === null)).toBe(true)
  })
})

describe('two groups, each the least used first', () => {
  it('Not in use first, then In use; within each, the least of its share first, no share last', () => {
    const groups = switchGroups(profileRows(data()))
    expect(groups.map((g) => g.id)).toEqual(['free', 'used'])
    expect(names(groups[0].rows)).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Lab', 'Client A', 'Client C', 'Teaching'])
    expect(names(groups[1].rows)).toEqual(['Studio', 'Work'])
  })

  it('a tie in share: the sooner reset first, then the page\'s order', () => {
    const a = { used: 20, hours: 30, order: 5 }
    expect(switchOrder({ used: 20, hours: 10, order: 9 }, a)).toBeLessThan(0)
    expect(switchOrder({ used: 20, hours: 30, order: 1 }, a)).toBeLessThan(0)
    expect(switchOrder({ used: 20, hours: null, order: 1 }, a)).toBeGreaterThan(0)
    expect(switchOrder({ used: null, hours: 1, order: 0 }, a)).toBeGreaterThan(0)
  })

  it('a group with no row is left out', () => {
    const rows = profileRows(data(), machine({ did: 'd', readAt: 1, ok: true, own: null, others: [], accounts: [
      { profileId: pid('stud10'), state: 'signed-in-here', facts: null, folder: true },
      { profileId: pid('res3arch'), state: 'not-signed-in', facts: null, folder: false },
    ] }))
    const used = rows.filter((r) => r.inUse)
    expect(used.length).toBeGreaterThan(0)
    expect(switchGroups(used).map((g) => g.id)).toEqual(['used'])
  })
})

describe('the words are D54\'s one table, never a second copy', () => {
  it('Sign in and Not read are the table\'s words, and words.ts holds no literal of either', () => {
    expect(SIGN_IN).toBe(ACCOUNT_ACTION_WORDS['sign-in'])
    expect(NOT_READ).toBe(ACCOUNT_STATE_WORDS['not-read'].label)
    const text = readFileSync(new URL('../../../src/renderer/components/accounts/words.ts', import.meta.url), 'utf8')
    expect(text).toContain("from '../../../shared/account-state-words'")
    expect(text).not.toContain("= 'Sign in'")
    expect(text).not.toContain("= 'Not read'")
  })
})

describe('Primary and Default tell apart two accounts on one address', () => {
  it('two profiles on one address: the primary one says Primary, the other says nothing', () => {
    const d = data((x) => {
      const work = x.profiles.list.find((p) => p.id === pid('w0rk'))!
      x.profiles.list = x.profiles.list.map((p) => (p.id === pid('pers0nal') ? { ...p, name: '', accountEmail: work.accountEmail } : p.id === pid('w0rk') ? { ...p, name: '' } : p))
    })
    const rows = profileRows(d)
    expect(rowOf(rows, 'w0rk').role).toBe('Primary')
    expect(rowOf(rows, 'pers0nal').role).toBeNull()
  })

  it('a provider\'s Default says Default', () => {
    const d = data()
    const items = ledgerItems(d).filter((it) => it.providerId === REGISTRY)
    const rows = switchRows({ allowed: [{ id: rid(1), label: 'Build', current: false, disabled: false }], items, providerId: REGISTRY, source: 'registry', place: here(), now: NOW })
    expect(rows[0]).toMatchObject({ role: 'Default', used: 30, source: 'registry' })
  })
})

describe('each account\'s action on the tab\'s machine', () => {
  const allowed = (id: string, over: Partial<SwitchAllowed> = {}): SwitchAllowed => ({ id, current: false, disabled: false, ...over })
  const read = (state: string, marks: Partial<HostMachineAccounts> = {}): HostMachineAccounts => ({ did: 'd', readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p', state: state as never, facts: null, folder: state === 'signed-in-here' }], ...marks })

  it('another machine: signed in there, a press; not signed in there, Sign in, then Signing in while its sign-in tab runs', () => {
    expect(switchAction(undefined, allowed('p'), machine(read('signed-in-here')), NOW)).toEqual({ action: 'switch' })
    expect(switchAction(undefined, allowed('p'), machine(read('not-signed-in')), NOW)).toEqual({ action: 'sign-in' })
    expect(switchAction(undefined, allowed('p'), machine(read('not-signed-in'), ['p']), NOW)).toEqual({ action: 'signing-in' })
    expect(switchAction(undefined, allowed('p'), machine(read('someone-else')), NOW)).toEqual({ action: 'sign-in', reason: 'Other account' })
  })

  it('another machine: an account ticked there for a setup token a start would take is a press, signed in there or not; one signed in there as another stays as it is', () => {
    const token = (state: string): SwitchPlace => ({ kind: 'machine', read: read(state), signingIn: new Set(), token: new Set(['p']) })
    expect(switchAction(undefined, allowed('p'), token('not-signed-in'), NOW)).toEqual({ action: 'switch' })
    expect(switchAction(undefined, allowed('p'), token('someone-else'), NOW)).toEqual({ action: 'sign-in', reason: 'Other account' })
  })

  it('another machine: a folder there that is another computer\'s: nothing to press, D54\'s one reason line', () => {
    const elsewhere = switchAction(undefined, allowed('p'), machine(read('not-signed-in', { elsewhere: ['p'] })), NOW)
    expect(elsewhere).toEqual({ action: 'none', reason: 'Used by the app on another computer' })
  })

  it('another machine: a folder that carries an earlier install\'s mark: nothing to press, no Adopt, and a line that is true either way (it may be this computer\'s own), with no earlier-install or migration word', () => {
    const earlier = switchAction(undefined, allowed('p'), machine(read('not-signed-in', { elsewhere: ['p'], mayBeEarlierInstall: true })), NOW)
    expect(earlier).toEqual({ action: 'none', reason: USED_BY_ANOTHER_INSTALL })
    expect(USED_BY_ANOTHER_INSTALL).toBe('Used by another install')
    expect(USED_BY_ANOTHER_INSTALL).not.toMatch(/earlier|migrat|adopt|another computer/i)
  })

  it('another machine: the machine\'s own sign-in as that account is a switch, like a sign-in in its own folder', () => {
    expect(switchAction(undefined, allowed('p'), machine(read('machine-own')), NOW)).toEqual({ action: 'switch' })
    expect(switchAction(undefined, allowed('p'), machine(read('machine-own', { elsewhere: ['p'] })), NOW)).toEqual({ action: 'switch' })
  })

  it('another machine not read (an upgrader\'s first run, or a machine that did not answer): the switch\'s own route, "Not read"', () => {
    expect(switchAction(undefined, allowed('p'), machine(undefined), NOW)).toEqual({ action: 'open', reason: 'Not read' })
    expect(switchAction(undefined, allowed('p'), machine({ did: 'd', readAt: 1, ok: false, own: null, others: [], accounts: [] } as HostMachineAccounts), NOW)).toEqual({ action: 'open', reason: 'Not read' })
  })

  it('an account the switch refuses (inactive, needs attention): drawn, nothing to press, its state as the hover', () => {
    expect(switchAction(undefined, allowed('p', { disabled: true, state: 'needs attention' }), machine(read('signed-in-here')), NOW)).toEqual({ action: 'none', reason: 'Needs attention' })
    expect(switchAction(undefined, allowed('p', { disabled: true }), here(), NOW)).toMatchObject({ action: 'none' })
  })

  it('This computer: the Accounts page\'s rule for signed in here', () => {
    const rows = profileRows(data(), here([pid('cl1entc')]))
    expect(rowOf(rows, 'res3arch')).toMatchObject({ action: 'switch' })
    // Client C's sign-in ended: Sign in; its sign-in tab running: Signing in.
    expect(rowOf(rows, 'cl1entc')).toMatchObject({ action: 'signing-in' })
    expect(rowOf(profileRows(data()), 'cl1entc')).toMatchObject({ action: 'sign-in' })
  })

  it('a registry account signed out or expired here has Sign in where it can sign in again; else it switches as before', () => {
    const item = ledgerItems(data()).find((it) => it.providerId === REGISTRY && it.account.id === rid(1))!
    const as = (over: Partial<NonNullable<LedgerItem['registry']>>): LedgerItem => ({ ...item, registry: { ...item.registry!, ...over } })
    for (const state of ['signed-out', 'expired'] as const) {
      expect(switchAction(as({ lastKnownAuthState: state }), allowed(rid(1)), here(), NOW)).toEqual({ action: 'sign-in' })
      // A sign-in that is not the app's to make: the list's way as it was, and the launch asks.
      expect(switchAction(as({ lastKnownAuthState: state, external: true }), allowed(rid(1)), here(), NOW)).toEqual({ action: 'open' })
      expect(switchAction(as({ lastKnownAuthState: state, operationalState: 'blocked' }), allowed(rid(1)), here(), NOW)).toEqual({ action: 'open' })
    }
  })

  it('the current account carries the tick, whatever its state', () => {
    const rows = profileRows(data(), here(), pid('cl1entc'))
    expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual([pid('cl1entc')])
  })
})

// The owner's rule for upgraders (2026-12-08): what beta.31/32 stored, and a
// stable 2.1.x user arriving from the legacy connectivity, must neither
// crash, hide an account, nor show a made-up figure.
describe('upgraders: no account hidden, no figure made up', () => {
  it('no weekly reading yet: the row is drawn, with no share, no band, no hours, and its reason as the hover', () => {
    const rows = profileRows(data((d) => { delete d.profiles.usage[pid('res3arch')] }))
    expect(rowOf(rows, 'res3arch')).toMatchObject({ used: null, band: 'none', hours: null })
    expect(rowOf(rows, 'res3arch').usedTitle).not.toBe('')
    expect(rows).toHaveLength(10)
  })

  it('an account known only from the legacy record (no registry mirror, no snapshot): drawn by its own name, its figure the page\'s', () => {
    const rows = profileRows(data((d) => { d.accounts = null }))
    expect(rows).toHaveLength(10)
    expect(rowOf(rows, 'res3arch')).toMatchObject({ name: 'Research', used: 3, hours: 132 })
  })

  it('an account the page has no line for yet: drawn by the switch list\'s name for it, with no figure', () => {
    const rows = switchRows({ allowed: [{ id: 'p-new', label: 'New one', current: false, disabled: false }], items: [] as LedgerItem[], providerId: PROFILES, source: 'profile', place: here(), now: NOW })
    expect(rows).toEqual([expect.objectContaining({ id: 'p-new', name: 'New one', used: null, band: 'none', hours: null, action: 'open' })])
    // No colour is known for it: none is made up (the dot is drawn neutral).
    expect(rows[0].colourKey).toBeNull()
  })
})

// The fix round after the first review (2.1.3-beta.33, #550).
describe('the line\'s reason to sign in again travels with the row (the page\'s own sign-in again)', () => {
  const PROBLEM = { kind: 'wrong-account', signedInAs: 'other@example.net', labelledAs: 'c***@example.net' } as const
  it('a duplicate or wrong-account line carries its reason; a line with none, or a malformed one, carries none', () => {
    const withProblem = (problem: unknown) => profileRows(data((d) => { d.profiles.usage[pid('cl1entc')] = { ...d.profiles.usage[pid('cl1entc')], signInProblem: problem as never } }))
    expect(rowOf(withProblem(PROBLEM), 'cl1entc').signInProblem).toEqual(PROBLEM)
    expect(rowOf(withProblem({ kind: 'duplicate', account: 'w***@example.com', profileIds: [pid('w0rk')] }), 'cl1entc').signInProblem).toMatchObject({ kind: 'duplicate' })
    expect(rowOf(withProblem(undefined), 'cl1entc').signInProblem).toBeNull()
    expect(rowOf(withProblem({ kind: 'wrong-account' }), 'cl1entc').signInProblem).toBeNull()
    // An account the page has no line for: none.
    const none = switchRows({ allowed: [{ id: 'p-new', label: 'New one', current: false, disabled: false }], items: [] as LedgerItem[], providerId: PROFILES, source: 'profile', place: here(), now: NOW })
    expect(none[0].signInProblem).toBeNull()
  })
})

describe('mergeUsage: the page\'s reading, or main\'s where that is newer', () => {
  const u = (fetchedAt: number, status = 'ok') => ({ profileId: 'p', email: null, name: 'P', isPrimary: false, status, buckets: [], fetchedAt }) as never
  it('main\'s reading newer than the page\'s (a sign-in just made): main\'s; older, or the same time: the page\'s; none on the page: main\'s', () => {
    const page = { a: u(100, 'needs-login'), b: u(500), c: u(300) }
    const known = { a: u(200), b: u(400), c: u(300), d: u(50) }
    const merged = mergeUsage(page, known)
    expect(merged.a).toBe(known.a)
    expect(merged.b).toBe(page.b)
    expect(merged.c).toBe(page.c)
    expect(merged.d).toBe(known.d)
    expect(Object.keys(merged).sort()).toEqual(['a', 'b', 'c', 'd'])
  })
})
