// @vitest-environment jsdom
//
// The approved "Accounts page" mockup v1 (2.1.3-beta.32,
// canvas 583a78fb501131b78882fb78),
// and its v2 (2.1.3-beta.33 lane V2, canvas ba7f756cc922d4c5915f4098: one
// card width in two left-aligned columns, the week as one pie, the 5h mark,
// a card that answers the pointer, a round colour dot),
// its eight changes to beta.31's page, each on the real page drawn from the
// owner's seed (tests/unit/renderer/fixtures/accounts-page-seeds.ts) with
// fake actions:
//  1. no overview tiles and no graphs;
//  2. cards, two to a row, and no column header row (the card grid in each
//     group, v2's one card width, the keyboard's reading order);
//  3. each card's reset as one big number of hours, rounded up; a past one
//     "Reset 22h ago";
//  4. beta.31's groups, each in the weekly order (#564), with a 5h window
//     used up (the blocker);
//  5. a group's heading is its title and count;
//  6. the bar's sentences gone;
//  7. the Machines row: the count, its list by each machine's own name, and
//     Sign in on another machine by D54's table (each action's test is red
//     with that action missing);
//  8. Add account and the view editor without their sentences.
// And no sentence anywhere on the page or the bar (no-sentence-harness.ts),
// in every state a beta.31 row the mockup does not draw said one in (review
// F3, second round): a name or colour changed in two places, a sign-in on
// another account, a Reviews row, this computer's own sign-in signed out, an
// old sign-in left, a blocked account, one that cannot be checked, the SSO
// browser note, and every account of the trouble seed.
//
// The real widths are the e2e spec's (tests/e2e/accounts-page.spec.ts): jsdom
// lays nothing out, so here a card's classes are the layout's constants.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { AccountsPage, resetAccountsPageMemory } from '../../../src/renderer/components/accounts/AccountsPage'
import type { AccountsPageActions, AccountsPageData, ActionResult } from '../../../src/renderer/components/accounts/model'
import type { AccountMachinesData } from '../../../src/renderer/components/accounts/machineRows'
import { ACCOUNTS_PAGE_CONTAINER, CARD_GRID, CARD_PAD, CARD_ROWS, CARD_TRACKS } from '../../../src/renderer/components/accounts/layout'
import { CARD_HOVER_CLASS, machineCardStyle } from '../../../src/renderer/components/MachineRows'
import type { AccountRunningSession, AccountView as SavedView } from '../../../src/shared/account-views'
import type { HostAccountSignIn, HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import type { AccountView as RegistryAccount } from '../../../src/shared/providers'
import { PAGE_NAMES as PROVIDER_NAMES } from '../../helpers/page-names'
import { harnessName } from '../../../src/renderer/components/sidebar/Badges'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { DAY, DEC, HOUR, MIN, NOW, PROFILES, REGISTRY, emptySeed, on, ownerSeed, pid, profileKey, registryKey, rid, session, troubleSeed, weekly, type Seed } from './fixtures/accounts-page-seeds'
import { sentencesIn, wordsOf } from './no-sentence-harness'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const OK: ActionResult = { ok: true }
function fakeActions(over: Partial<AccountsPageActions> = {}): AccountsPageActions {
  return {
    setContext: vi.fn(), saveView: vi.fn(async () => null), deleteView: vi.fn(async () => {}), setThrowaway: vi.fn(async () => null),
    addWith: vi.fn(async () => null), addAccount: vi.fn(), signInAgain: vi.fn(),
    setActive: vi.fn(async () => OK), rename: vi.fn(async () => null), recolour: vi.fn(async () => null),
    makeReviewer: vi.fn(async () => OK), makeDefault: vi.fn(async () => OK), checkSignIn: vi.fn(async () => OK),
    signOut: vi.fn(async () => OK), remove: vi.fn(async () => OK), setAuthMethod: vi.fn(async () => OK),
    webSignIn: vi.fn(async () => OK), webSignOut: vi.fn(async () => OK), openArtifacts: vi.fn(async () => OK),
    openTokenomics: vi.fn(), openAccountsSettings: vi.fn(), reload: vi.fn(),
    reconcileSignIn: vi.fn(async () => OK), setAuthBrowser: vi.fn(async () => OK), detectBrowsers: vi.fn(async () => []),
    webCancel: vi.fn(), goToSession: vi.fn(), resolveConflict: vi.fn(async () => OK),
    signInOnMachine: vi.fn(() => null), adoptOnMachine: vi.fn(), openMachine: vi.fn(), setSettingsChoice: vi.fn(async () => OK),
    ...over,
  }
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetAccountsPageMemory()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  vi.useRealTimers()
})

/** The owner's seed on the All context, no account's details open. */
function seed(over: Partial<Seed> = {}): Seed {
  return { ...ownerSeed(), initialOpen: null, context: { kind: 'all' }, ...over }
}

async function draw(s: Seed, actions: AccountsPageActions = fakeActions()) {
  const { initialOpen, reloadProfiles: _r, ...data } = s
  await act(async () => {
    root.render(<TabOnScreen shown><AccountsPage data={data as Omit<AccountsPageData, 'now'>} actions={actions} initialOpen={initialOpen ?? undefined} /></TabOnScreen>)
  })
  await act(async () => { await Promise.resolve() })
}

const all = (testId: string, r: ParentNode = document) => Array.from(r.querySelectorAll(`[data-testid="${testId}"]`)) as HTMLElement[]
const one = (testId: string, r: ParentNode = document) => r.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
const cards = () => all('accounts-row')
const card = (key: string) => cards().find((l) => l.dataset.accountKey === key) ?? null
const bandIds = () => Array.from(document.querySelectorAll('section[data-testid^="accounts-band-"]')).map((b) => b.getAttribute('data-testid')!.replace('accounts-band-', ''))
const bandKeys = (id: string) => all('accounts-row', one(`accounts-band-${id}`) ?? document.createElement('div')).map((l) => l.dataset.accountKey)
/** The cards of accounts being added, first in their group (the seed's unfinished setup is one). */
const pendingKeys = (id: string) => all('accounts-pending-card', one(`accounts-band-${id}`) ?? document.createElement('div')).map((l) => l.dataset.accountKey)
const click = async (el: Element | null) => {
  expect(el).not.toBeNull()
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}
const classes = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/)
const hasAll = (el: Element | null, wanted: string) => wanted.split(/\s+/).every((c) => classes(el).includes(c))

const RESEARCH = profileKey('res3arch')
const WORK = profileKey('w0rk')
const CLIENT_A = profileKey('cl1enta')
const FAMILY = profileKey('fam1ly')
const BUILD = registryKey(1)
const RESEARCH_ID = pid('res3arch')

/** The seed's own tabs (Work, Studio and the registry's account), as the
 *  page's merged sessions (#534). */
function merged(s: Seed): Map<string, AccountRunningSession[]> {
  const out = new Map<string, AccountRunningSession[]>()
  for (const [key, titles] of Object.entries(s.running)) {
    const at = key.indexOf(':')
    out.set(key, titles.map((title, i) => ({ key: `${key}#${i}`, sessionId: `${key}#${i}`, providerId: key.slice(0, at) as AccountRunningSession['providerId'], accountId: key.slice(at + 1), title, from: 'tab' as const })))
  }
  return out
}

/** A seed with one profile's buckets replaced. */
function withBuckets(s: Seed, slug: string, buckets: ReturnType<typeof weekly>[]): Seed {
  const id = pid(slug)
  const row = s.profiles.usage[id]
  return { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [id]: { ...row, buckets } } } }
}

// --- machines (#540, D37, D54) -------------------------------------------

const did = (c: string) => c.repeat(32)
const SIGNED = did('b')
const NOT_SIGNED = did('c')
const OTHER = did('e')
const EARLIER = did('a')
const ELSEWHERE = did('f')
const UNREAD = did('d')
/** A machine as the Machines page lists it. Its `name` is a saved config's
 *  ("Old config (dev@...)"), so a row that names it so is wrong:
 *  machineLabel names it by its label. */
function machine(d: string, label: string): RemoteMachineView {
  return {
    did: d, label, name: `Old config (dev@${label.toLowerCase().replace(/\s+/g, '-')}.example:22)`, target: `dev@${label.toLowerCase().replace(/\s+/g, '-')}.example:22`,
    kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, checked: true, lastCheck: { at: NOW, ok: true }, helperVersion: '0.1.0', inUse: 0,
  } as unknown as RemoteMachineView
}
const signIn = (state: HostAccountSignIn['state']): HostAccountSignIn => ({ profileId: RESEARCH_ID, state, facts: null, folder: state === 'signed-in-here' || state === 'someone-else' })
function read(d: string, state: HostAccountSignIn['state'] | null, more: Partial<HostMachineAccounts> = {}): HostMachineAccounts {
  return { did: d, readAt: NOW - 5 * MIN, ok: true, own: null, others: [], accounts: state ? [signIn(state)] : [], ...more }
}
/** Six machines, one for each of D54's states of Research there. */
function machinesData(over: Partial<AccountMachinesData> = {}): AccountMachinesData {
  return {
    machines: [machine(SIGNED, 'Build box'), machine(NOT_SIGNED, 'Studio box'), machine(OTHER, 'Shared box'), machine(EARLIER, 'Old box'), machine(ELSEWHERE, 'Lab box'), machine(UNREAD, 'Fresh box')],
    reads: {
      claude: {
        [SIGNED]: read(SIGNED, 'signed-in-here'),
        [NOT_SIGNED]: read(NOT_SIGNED, 'not-signed-in'),
        [OTHER]: read(OTHER, 'someone-else'),
        [EARLIER]: read(EARLIER, 'not-signed-in', { elsewhere: [RESEARCH_ID], mayBeEarlierInstall: true }),
        [ELSEWHERE]: read(ELSEWHERE, 'not-signed-in', { elsewhere: [RESEARCH_ID] }),
      },
    },
    signingIn: [],
    ...over,
  }
}
const menuItem = (action: 'sign-in' | 'adopt', d: string) => document.body.querySelector(`[data-testid="accounts-machines-menu-${action}-${d}"]`) as HTMLElement | null
async function openMachinesMenu() {
  await click(one('accounts-machines-menu'))
}

/** The data a surface draws: every account's name and email, and every
 *  machine's name. */
function dataOf(s: Seed): string[] {
  const names = (s.profiles.list ?? []).flatMap((p) => [p.name, p.accountEmail ?? ''])
  const machines = machinesData().machines.map((m) => m.label)
  return [...names, ...machines, 'Build', 'b***@example.com', 'Ultra', 'Max 5x', 'Pro', 'Team', 'Free', 'Plus', 'claude.ai', 'chatgpt.com', ...Object.values(PROVIDER_NAMES)]
}

/** dataOf, with every registry account's name and e-mail too (the trouble
 *  seed's Metered and Fresh), and what a test adds. */
function dataWith(s: Seed, more: string[] = []): string[] {
  const registry = (s.accounts?.accounts ?? []).map((a) => a.providerLabel ?? '')
  const names = (s.accounts?.identities ?? []).map((i) => i.friendlyName ?? '')
  return [...dataOf(s), ...registry, ...names, ...more]
}

/** A seed with the registry's Build changed, on the All context, the bar
 *  closed. */
function withBuild(s: Seed, over: Partial<RegistryAccount>): Seed {
  const accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, ...over } : a))
  return { ...s, initialOpen: null, context: { kind: 'all' }, accounts: { ...s.accounts!, accounts } }
}
/** This computer's own sign-in (2.1.1-beta.2's), as the legacy connectivity
 *  left it for a stable user arriving now. */
const EXTERNAL: Partial<RegistryAccount> = { external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only', isProviderDefault: true }

describe('change 1: no overview tiles and no graphs', () => {
  it('the page opens on the contexts and the groups, with no tile, no tile chart and no tile column', async () => {
    await draw(seed())
    expect(one('accounts-overview')).toBeNull()
    expect(document.querySelectorAll('[data-testid^="accounts-tile"]')).toHaveLength(0)
    expect(cards().length).toBeGreaterThan(0)
  })
})

describe('change 2: cards, two to a row; no column header row', () => {
  it('no column header row: no Account, Sessions, Last 7 days, Usage or Sign-in heading over the cards', async () => {
    await draw(seed())
    expect(one('accounts-columns')).toBeNull()
    expect(document.querySelectorAll('[data-testid^="accounts-column-"]')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('Last 7 days')
  })

  it('every group\'s cards are the card grid: one 360 px column, two from 1136 px of PAGE, left aligned; the page is the container, so the bar never moves a card', async () => {
    await draw(seed())
    expect(hasAll(one('accounts-page'), ACCOUNTS_PAGE_CONTAINER)).toBe(true)
    expect(classes(one('accounts-list')).some((k) => k.startsWith('@container'))).toBe(false)
    expect(bandIds()).toEqual(['in-use', 'free', 'not'])
    for (const id of bandIds()) {
      const grid = one('accounts-band-rows', one(`accounts-band-${id}`)!)
      expect(hasAll(grid, CARD_GRID), id).toBe(true)
      expect(classes(grid)).toContain('grid-cols-[360px]')
      expect(classes(grid)).toContain('@min-[1136px]/apage:grid-cols-[repeat(2,360px)]')
      expect(classes(grid)).toContain('justify-start')
      expect(classes(grid).some((k) => /1fr|grid-cols-2$/.test(k)), id).toBe(false)
      // Every card sits in its group's grid, nothing between.
      expect(Array.from(grid!.children).every((c) => ['accounts-row', 'accounts-pending-card'].includes((c as HTMLElement).dataset.testid!)), id).toBe(true)
      expect(pendingKeys(id), id).toHaveLength(id === 'free' ? 1 : 0)
    }
  })

  it('every card is the same two rows, the pie\'s row 30 px, on one padding; its figures are the week, the reset and the sign-in, and nothing else', async () => {
    await draw(seed())
    for (const c of cards()) {
      expect(hasAll(c, CARD_PAD)).toBe(true)
      expect(hasAll(c, CARD_ROWS)).toBe(true)
      expect(classes(c)).toContain('grid-rows-[20px_30px]')
      expect(classes(c).some((k) => k.includes('/accts'))).toBe(false)
      const figures = one('accounts-card-figures', c)!
      expect(hasAll(figures, CARD_TRACKS)).toBe(true)
      expect(figures.children).toHaveLength(3)
      expect(one('accounts-card-spark', c)).toBeNull()
      expect(Array.from(c.children).map((x) => (x as HTMLElement).dataset.testid)).toEqual(['accounts-card-head', 'accounts-card-figures'])
    }
  })

  it('the keyboard reads two columns row by row: each card one tab stop (and its "sign in" button, the one control a card holds), in the group\'s order, nothing reordered by its styles', async () => {
    await draw(seed())
    for (const id of bandIds()) {
      const grid = one('accounts-band-rows', one(`accounts-band-${id}`)!)!
      const inGrid = Array.from(grid.children) as HTMLElement[]
      // The DOM order is the reading order (left, right, then the next row):
      // the grid flows by row and no card is moved by an order class.
      expect(classes(grid).some((k) => /grid-flow-col|flex-col-reverse|flex-row-reverse/.test(k)), id).toBe(false)
      for (const c of inGrid) {
        expect(c.tabIndex).toBe(0)
        expect(classes(c).some((k) => /^order-|:order-/.test(k))).toBe(false)
        // The mockup's "sign in" button on a card whose sign-in has ended
        // (review F2) is the one control a card holds; so is the one on the
        // card of an account being added.
        const controls = Array.from(c.querySelectorAll<HTMLElement>('[tabindex]:not([tabindex="-1"]), button, a, input'))
        expect(controls.filter((x) => !['accounts-card-sign-in-now', 'accounts-pending-sign-in'].includes(x.dataset.testid!))).toHaveLength(0)
      }
      expect(inGrid.map((c) => c.dataset.accountKey)).toEqual([...pendingKeys(id), ...bandKeys(id)])
    }
  })
})

describe('change 3: one big number of hours to the reset, rounded up; a past reset', () => {
  it('"Resets", then the hours to the weekly reset, rounded up, and "h"; the exact time is its tooltip', async () => {
    await draw(seed())
    const reset = one('accounts-card-reset', card(RESEARCH)!)!
    const hours = Math.ceil((on(DEC, 9, 2, 0) - NOW) / HOUR)
    expect(reset.dataset.kind).toBe('hours')
    expect(one('accounts-card-reset-hours', reset)?.textContent).toBe(String(hours))
    expect(reset.textContent).toBe(`Resets${hours}h`)
    expect(reset.title.length).toBeGreaterThan(0)
  })

  it('a 5h window used up while the week is not: the card\'s pie stays the week, the small red "5h" mark says the blocker, and the hours are until it is back', async () => {
    await draw(seed())
    const c = card(CLIENT_A)!
    expect(one('accounts-used', c)?.textContent).toBe('45%')
    expect(one('accounts-card-5h', c)?.textContent).toBe('5h')
    expect(one('accounts-card-5h', c)?.getAttribute('aria-label')).toBe('5h 100% used')
    const reset = one('accounts-card-reset', c)!
    expect(reset.dataset.kind).toBe('back')
    expect(one('accounts-card-reset-hours', reset)?.textContent).toBe(String(Math.ceil((on(DEC, 3, 18, 40) - NOW) / HOUR)))
  })

  // F2 (owner, 12 Dec 2026): never 0% for a window past its reset.
  it('a week past its reset: No reading since reset, a grey pie with no figure, the age of the last reading where the hours sit', async () => {
    await draw(withBuckets(seed(), 'fam1ly', [session(10, NOW + 2 * HOUR), weekly(18, NOW - 22 * HOUR - 5 * MIN)]))
    const reset = one('accounts-card-reset', card(FAMILY)!)!
    expect(reset.dataset.kind).toBe('past')
    expect(reset.textContent).toBe('3h ago')
    expect(one('accounts-used', card(FAMILY)!)).toBeNull()
    expect(one('accounts-line-past', card(FAMILY)!)?.textContent).toBe('No reading since reset')
    expect(card(FAMILY)!.textContent).not.toMatch(/\b0%/)
  })

  // Owner, 12 Dec 2026: Refresh on the card, only in that state.
  it('the card in that state offers Refresh, which asks for that account; while it reads, the pending figure and no Refresh', async () => {
    const refreshUsage = vi.fn(async () => OK)
    const s = withBuckets(seed(), 'fam1ly', [session(10, NOW + 2 * HOUR), weekly(18, NOW - 22 * HOUR - 5 * MIN)])
    await draw(s, fakeActions({ refreshUsage }))
    expect(one('accounts-card-refresh', card(WORK)!)).toBeNull()
    // Quiet: nothing is wrong with the account, so not Sign in's amber.
    expect(one('accounts-card-refresh', card(FAMILY)!)?.dataset.tone).toBe('quiet')
    await click(one('accounts-card-refresh', card(FAMILY)!))
    expect(refreshUsage).toHaveBeenCalledTimes(1)
    expect(refreshUsage).toHaveBeenCalledWith(expect.objectContaining({ source: 'profile', id: pid('fam1ly') }))
    await draw({ ...s, refreshing: new Set([`profile:${pid('fam1ly')}`]) }, fakeActions({ refreshUsage }))
    expect(one('accounts-card-refresh', card(FAMILY)!)).toBeNull()
    expect(one('accounts-line-past', card(FAMILY)!)).toBeNull()
  })

  // 2.1.3-beta.45 (#904): an old reading's Refresh stands in the Usage heading's line, after its age.
  it('the bar of an old reading offers Refresh in the Usage heading\'s line, after "Last reading N ago", and nowhere else', async () => {
    const refreshUsage = vi.fn(async () => OK)
    const s = withBuckets(seed(), 'fam1ly', [weekly(40, NOW + 2 * DAY)])
    s.profiles.usage[pid('fam1ly')] = { ...s.profiles.usage[pid('fam1ly')], fetchedAt: NOW - 8 * HOUR, stale: true }
    await draw({ ...s, initialOpen: FAMILY }, fakeActions({ refreshUsage }))
    const usage = one('accounts-bar-usage')!
    const age = one('accounts-usage-read', usage)!
    expect(age.textContent).toBe('Last reading 8 h ago')
    const buttons = all('accounts-refresh', usage)
    expect(buttons).toHaveLength(1)
    const line = usage.querySelector('h3')!.parentElement!
    expect(line).not.toBe(usage)
    expect(line.contains(buttons[0])).toBe(true)
    expect(age.compareDocumentPosition(buttons[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(one('accounts-usage', usage)!.contains(buttons[0])).toBe(false)
    await click(buttons[0])
    expect(refreshUsage).toHaveBeenCalledWith(expect.objectContaining({ source: 'profile', id: pid('fam1ly') }))
  })

  it('the bar offers Refresh in its Usage section; an answer that is not a reading is said there in a few words', async () => {
    const refreshUsage = vi.fn(async () => ({ ok: false as const, message: 'Tried just now' }))
    const s = withBuckets(seed(), 'fam1ly', [session(10, NOW + 2 * HOUR), weekly(18, NOW - 22 * HOUR - 5 * MIN)])
    await draw({ ...s, initialOpen: FAMILY }, fakeActions({ refreshUsage }))
    const usage = one('accounts-bar-usage')!
    expect(one('accounts-no-reading-since-reset', usage)).not.toBeNull()
    await click(one('accounts-refresh', usage))
    await act(async () => { await Promise.resolve() })
    expect(refreshUsage).toHaveBeenCalledWith(expect.objectContaining({ source: 'profile', id: pid('fam1ly') }))
    expect(one('accounts-bar-usage')!.textContent).toContain('Tried just now')
  })
})

describe('change 4: beta.31\'s groups, each by its weekly used (#564)', () => {
  it('Available: least of the week used first, never the 5h window\'s order', async () => {
    await draw(seed())
    // Weekly 3, 18, 20, 27, 59 (their 5h windows: none, 64, 52, 42, 23).
    expect(bandKeys('free')).toEqual(['res3arch', 'fam1ly', 'pers0nal', 'h0bby', 'l4b'].map(profileKey))
  })

  it('In use: the same order, whatever the provider', async () => {
    const s = seed()
    await draw({ ...s, sessions: merged(s) })
    // Studio 29, the registry's Build 30, Work 36.
    expect(bandKeys('in-use')).toEqual([profileKey('stud10'), BUILD, WORK])
  })

  it('a 5h window at 100 with the week not full blocks: the card leaves Available for Not usable now, first there, before sign-in and inactive', async () => {
    // Hobby, the 4th of Available by its week (27), has the least week of
    // all once its 5h window is used up (5): it is out until that comes back.
    await draw(withBuckets(seed(), 'h0bby', [session(100, NOW + 3 * HOUR), weekly(5, NOW + 3 * DAY)]))
    expect(bandKeys('free')).toEqual(['res3arch', 'fam1ly', 'pers0nal', 'l4b'].map(profileKey))
    // Out (Hobby 5, Client A 45: the least week first), then to sign in
    // (Client C), then inactive (Teaching).
    expect(bandKeys('not')).toEqual(['h0bby', 'cl1enta', 'cl1entc', 't3ach'].map(profileKey))
  })
})

describe('change 5: a group\'s heading is its title and its count', () => {
  it('nothing else in it: no note, no sentence', async () => {
    await draw(seed())
    for (const [id, title] of [['in-use', 'In use'], ['free', 'Available'], ['not', 'Not usable now']] as const) {
      const heading = one(`accounts-band-heading-${id}`)!
      const counted = bandKeys(id).length + pendingKeys(id).length
      expect(heading.textContent).toBe(`${title}${counted}`)
      expect(one('accounts-band-title', heading)?.textContent).toBe(title)
      expect(one('accounts-band-count', heading)?.textContent).toBe(String(counted))
    }
    expect(one('accounts-band-note')).toBeNull()
  })
})

// The Accounts page v1 draws the card light the Machines cards draw, in the
// account's own colour (its .acard lamp): lit while its bar is open, else its
// colour's faint line down the left edge; the others step back while one is
// open. One style, MachineRows machineCardStyle and stepBackClass, for both.
describe('the card light, shared with the Machines cards (F3n finding 7)', () => {
  const pieces = (el: HTMLElement) => ({ background: el.style.background, border: el.style.border })
  it('off, a card keeps the colour of its account as a faint line down its left edge; none is lit, none steps back', async () => {
    await draw(seed())
    for (const c of cards()) {
      expect(c.getAttribute('data-selected'), c.dataset.accountKey).toBe('false')
      expect(c.getAttribute('data-step-back'), c.dataset.accountKey).toBe('false')
      expect(pieces(c).border, c.dataset.accountKey).toContain('var(--border-subtle)')
      expect(pieces(c).background, c.dataset.accountKey).toContain('2.5px')
      expect(pieces(c).background, c.dataset.accountKey).toContain('30%')
      expect(pieces(c).background, c.dataset.accountKey).not.toContain('--text-secondary')
    }
  })

  // Lane V2, review finding 3: a card answers the pointer (the mockups'
  // .acard:hover and .mcard:hover): its surface lifts to the raised one at
  // 36%, its outline firms, its colour's line goes from 30% to 60%, eased on
  // the card's own 220 ms curve. jsdom has no :hover, so the class, the
  // style's variables and the rule itself are read.
  it('every card answers the pointer: the shared hover class, its surface, outline and edge read the variables the rule eases, and it sets no transition of its own', async () => {
    await draw(seed())
    for (const c of cards()) {
      expect(classes(c), c.dataset.accountKey).toContain(CARD_HOVER_CLASS)
      expect(c.style.transition, c.dataset.accountKey).toBe('')
      expect(c.style.background, c.dataset.accountKey).toContain('var(--mc-edge, 30%)')
      expect(c.style.background, c.dataset.accountKey).toContain('var(--mc-surface, var(--surface-panel))')
      expect(c.style.border, c.dataset.accountKey).toContain('var(--mc-line, var(--border-subtle))')
    }
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    expect(css).toContain("@property --mc-edge { syntax: '<percentage>'; inherits: false; initial-value: 30%; }")
    expect(css).toContain("@property --mc-lift { syntax: '<percentage>'; inherits: false; initial-value: 0%; }")
    expect(css).toContain('--mc-surface: color-mix(in srgb, var(--surface-raised) var(--mc-lift), var(--surface-panel));')
    expect(css).toContain('.card-lift:hover { --mc-lift: 36%; --mc-edge: 60%; --mc-line: var(--card-line); }')
    expect(css).toContain('transition: --mc-lift var(--m) var(--m-ease), --mc-edge var(--m) var(--m-ease), border-color var(--m) var(--m-ease), box-shadow var(--m) var(--m-ease);')
    expect(CARD_HOVER_CLASS).toBe('card-lift')
  })

  // Round F4n finding 3: the style is the `background` shorthand alone. A
  // `backgroundRepeat` set beside it (every layer is a gradient the size of its
  // own box, so it did nothing) made React log "Updating a style property
  // during rerender (background) when a conflicting property is set
  // (backgroundRepeat)" at each change between lit and off, on every card of
  // this page and of the Machines page.
  it('the style sets no backgroundRepeat beside its background, in any state; a card going lit and off logs no style conflict', async () => {
    for (const [current, attention, edge] of [[false, false, false], [false, false, true], [true, false, false], [true, false, true], [false, true, false], [true, true, true]] as const) {
      const style = machineCardStyle(current, attention, 'rgb(1, 2, 3)', edge)
      expect(typeof style.background, JSON.stringify({ current, attention, edge })).toBe('string')
      expect(Object.keys(style).filter((k) => /^background/.test(k)), JSON.stringify({ current, attention, edge })).toEqual(['background'])
    }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await draw(seed())
      await click(card(WORK))
      await click(card(RESEARCH))
      await click(card(RESEARCH))
      expect(card(WORK)!.style.background).not.toBe('')
      expect(logged.mock.calls.map((c) => c.map(String).join(' ')).filter((l) => /conflicting property|shorthand/i.test(l))).toEqual([])
    } finally {
      logged.mockRestore()
    }
  })

  it('the card its bar is open on is lit in its own colour, with no brand ring; the others step back, and a click on another moves the light', async () => {
    await draw(seed())
    await click(card(WORK))
    const lit = card(WORK)!
    expect(lit.getAttribute('data-selected')).toBe('true')
    expect(lit.getAttribute('data-step-back')).toBe('false')
    expect(lit.style.border).toContain('transparent')
    expect(lit.style.background).toContain('radial-gradient')
    expect(lit.getAttribute('style')).not.toContain('--brand')
    // Its own colour, not the neutral light a machine has (--text-secondary).
    expect(lit.style.background).not.toContain('--text-secondary')
    const others = cards().filter((c) => c !== lit)
    expect(others.length).toBeGreaterThan(0)
    for (const c of others) {
      expect(c.getAttribute('data-step-back'), c.dataset.accountKey).toBe(c.querySelector('[data-testid="accounts-card-sign-in-now"]') ? 'false' : 'true')
      expect(c.getAttribute('data-selected'), c.dataset.accountKey).toBe('false')
    }
    const stepping = others.find((c) => c.getAttribute('data-step-back') === 'true')!
    expect(classes(stepping.querySelector('[data-testid="accounts-card-head"]')).join(' ')).toContain('opacity-[.72]')
    expect(classes(stepping)).toContain('group/card')
    await click(card(RESEARCH))
    expect(card(RESEARCH)!.getAttribute('data-selected')).toBe('true')
    expect(card(WORK)!.getAttribute('data-selected')).toBe('false')
  })
})

describe('change 6: the bar says states, not sentences', () => {
  it('the primary account: "Always active"; Running: "None"', async () => {
    await draw(seed())
    await click(card(WORK))
    expect(one('accounts-bar-active-state')?.textContent).toBe('Always active')
    expect(document.body.textContent).not.toContain('Primary account, always active.')
    await click(card(RESEARCH))
    expect(one('accounts-bar-running-none')?.textContent).toBe('None')
    expect(document.body.textContent).not.toContain('No session runs on it now.')
  })

  it('the Usage heading carries the reading\'s age ("Live · N ago" or "Last reading N ago"); no "Usage read" row', async () => {
    const s = seed()
    await draw({ ...s, sessions: merged(s) })
    await click(card(RESEARCH))
    const usage = one('accounts-bar-usage')!
    expect(one('accounts-usage-read', usage)?.textContent).toBe('Last reading 6 min ago')
    expect(one('accounts-readings-row')).toBeNull()
    expect(usage.textContent).not.toContain('Usage read')
    await click(card(WORK))
    expect(one('accounts-usage-read')?.textContent).toMatch(/^Live · /)
  })

  it('the web session row: the email alone (who and since when is its tooltip)', async () => {
    await draw(seed())
    await click(card(WORK))
    const email = one('accounts-web-email')!
    expect(email.textContent).toBe('w***@example.com')
    expect(email.title).toMatch(/^Signed in as w\*\*\*@example\.com since /)
  })

  it('Throwaway: "Throwaway account", and its day on a "Drops to free" row, with no warning', async () => {
    const s = seed()
    const list = s.profiles.list!.map((p) => (p.id === RESEARCH_ID ? { ...p, throwaway: true, throwawayUntil: '2026-12-20' } : p))
    await draw({ ...s, profiles: { ...s.profiles, list } })
    await click(card(RESEARCH))
    const tick = one('accounts-bar-throwaway-tick')!
    expect(tick.closest('label')?.textContent).toBe('Throwaway account')
    const day = one('accounts-bar-throwaway-day')!
    expect(day.textContent).toContain('Drops to free')
    expect(one('accounts-bar-throwaway-date', day)).not.toBeNull()
    expect(one('accounts-bar-throwaway-warning')).toBeNull()
    expect(document.body.textContent).not.toContain('cannot detect')
  })

  it('the "..." menu: "Sign in again…" with no sentence under it', async () => {
    await draw(seed())
    await click(card(RESEARCH))
    await click(one('accounts-bar-menu'))
    const item = document.body.querySelector('[data-testid="accounts-bar-menu-sign-in-now"]')
    expect(item?.textContent).toBe('Sign in again…')
  })
})

describe('change 7: the Machines row (#540, D37, D54)', () => {
  it('a count of the machines it is signed in on, a list by each machine\'s own name, and Open on each', async () => {
    const actions = fakeActions()
    await draw(seed({ machines: machinesData() }), actions)
    await click(card(RESEARCH))
    expect(one('accounts-other-machines')).toBeNull()
    const toggle = one('accounts-machines-toggle')!
    expect(one('accounts-machines-count')?.textContent).toBe('2 signed in')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(one('accounts-machines-list')).toBeNull()
    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const rows = all('accounts-machine-row')
    // This computer (signed in here), then the one machine it is signed in
    // on, by the machine's label, never its saved config's name; then the
    // machine whose folder the app on another computer uses (not counted).
    expect(rows.map((r) => one('accounts-machine-name', r)?.textContent)).toEqual(['This computer', 'Build box', 'Lab box'])
    expect(document.body.textContent).not.toContain('Old config')
    expect(one('accounts-machine-end', rows[1])?.textContent).toBe('Signed in')
    await click(one('accounts-machine-open', rows[1]))
    expect(actions.openMachine).toHaveBeenLastCalledWith(SIGNED)
    await click(one('accounts-machine-open', rows[0]))
    expect(actions.openMachine).toHaveBeenLastCalledWith(null)
    await click(toggle)
    expect(one('accounts-machines-list')).toBeNull()
  })

  it('D54, not signed in there: Sign in on that machine, which opens its sign-in tab', async () => {
    const actions = fakeActions()
    await draw(seed({ machines: machinesData() }), actions)
    await click(card(RESEARCH))
    await openMachinesMenu()
    const item = menuItem('sign-in', NOT_SIGNED)
    expect(item?.textContent).toBe('Sign in on Studio box')
    await click(item)
    expect(actions.signInOnMachine).toHaveBeenCalledWith({ providerId: 'claude', id: RESEARCH_ID, source: 'profile' }, NOT_SIGNED)
  })

  it('D54, another account signed in there: Sign in, with its word', async () => {
    const actions = fakeActions()
    await draw(seed({ machines: machinesData() }), actions)
    await click(card(RESEARCH))
    await openMachinesMenu()
    const item = menuItem('sign-in', OTHER)
    expect(item?.textContent).toBe('Sign in on Shared boxOther account')
    await click(item)
    expect(actions.signInOnMachine).toHaveBeenCalledWith({ providerId: 'claude', id: RESEARCH_ID, source: 'profile' }, OTHER)
  })

  it('D54, an earlier install\'s folder there: Adopt, with its word', async () => {
    const actions = fakeActions()
    await draw(seed({ machines: machinesData() }), actions)
    await click(card(RESEARCH))
    await openMachinesMenu()
    const item = menuItem('adopt', EARLIER)
    expect(item?.textContent).toBe('Adopt on Old boxEarlier install')
    expect(menuItem('sign-in', EARLIER)).toBeNull()
    await click(item)
    expect(actions.adoptOnMachine).toHaveBeenCalledWith({ providerId: 'claude', id: RESEARCH_ID, source: 'profile' }, EARLIER)
    expect(actions.signInOnMachine).not.toHaveBeenCalled()
  })

  it('D54, used by the app on another computer, or not read: no action; used elsewhere is a row that says so, its reason the hover, never counted', async () => {
    await draw(seed({ machines: machinesData() }))
    await click(card(RESEARCH))
    await openMachinesMenu()
    const items = Array.from(document.body.querySelectorAll('[data-testid^="accounts-machines-menu-"]')).map((e) => e.getAttribute('data-testid'))
    expect(items.filter((t) => t !== 'accounts-machines-menu-menu')).toEqual([`accounts-machines-menu-sign-in-${NOT_SIGNED}`, `accounts-machines-menu-sign-in-${OTHER}`, `accounts-machines-menu-adopt-${EARLIER}`])
    expect(items.some((t) => t!.endsWith(ELSEWHERE) || t!.endsWith(UNREAD))).toBe(false)
    expect(one('accounts-machines-count')?.textContent).toBe('2 signed in')
    await click(one('accounts-machines-toggle'))
    const lab = all('accounts-machine-row').find((r) => r.dataset.did === ELSEWHERE)!
    expect(lab.dataset.kind).toBe('elsewhere')
    expect(one('accounts-machine-name', lab)?.textContent).toBe('Lab box')
    const end = one('accounts-machine-end', lab)!
    expect(end.textContent).toBe('Used elsewhere')
    expect(end.title).toBe('Used by the app on another computer')
    expect(all('accounts-machine-row').some((r) => r.dataset.did === UNREAD)).toBe(false)
  })

  it('a machine refusing the sign-in tab: one short line under the row, the whole reason its hover', async () => {
    const why = 'No saved SSH config that the session helper can use reaches Studio box, so no sign-in tab can open there. Save one for it (no container), then try again.'
    await draw(seed({ machines: machinesData() }), fakeActions({ signInOnMachine: vi.fn(() => ({ text: 'No SSH config for Studio box', title: why })) }))
    await click(card(RESEARCH))
    await openMachinesMenu()
    await click(menuItem('sign-in', NOT_SIGNED))
    const notice = one('accounts-machines-notice')!
    expect(notice.textContent).toBe('No SSH config for Studio box')
    expect(notice.title).toBe(why)
    expect(notice.hasAttribute('data-reason')).toBe(false)
    expect(sentencesIn(one('accounts-bar')!, dataOf(seed()))).toEqual([])
  })

  it('Open on a machine only where the app can show it: no openMachine, each name is plain text and no button does nothing', async () => {
    const { openMachine: _gone, ...rest } = fakeActions()
    await draw(seed({ machines: machinesData() }), rest as AccountsPageActions)
    await click(card(RESEARCH))
    await click(one('accounts-machines-toggle'))
    const rows = all('accounts-machine-row')
    expect(rows.map((r) => one('accounts-machine-name', r)?.textContent)).toEqual(['This computer', 'Build box', 'Lab box'])
    expect(all('accounts-machine-open')).toHaveLength(0)
    for (const r of rows) expect(r.querySelectorAll('button')).toHaveLength(0)
  })

  it('the count is the machines it is signed in on as itself: a sign-in here shared with another profile is a row, never the count', async () => {
    const s = seed({ machines: machinesData() })
    const auth = { ...s.profiles.auth, [RESEARCH_ID]: { ...s.profiles.auth[RESEARCH_ID], duplicateOfProfileIds: [pid('w0rk')] } }
    const sessions = new Map<string, AccountRunningSession[]>([[RESEARCH, [{ key: 'r#0', sessionId: 'r#0', providerId: 'claude', accountId: RESEARCH_ID, title: 'notes', from: 'tab' }]]])
    await draw({ ...s, profiles: { ...s.profiles, auth }, sessions })
    await click(card(RESEARCH))
    // Its sign-in here reads "Same as Work" (amber): This computer is a row
    // for its session, and only Build box counts.
    expect(one('accounts-machines-count')?.textContent).toBe('1 signed in')
    await click(one('accounts-machines-toggle'))
    const here = all('accounts-machine-row').find((r) => r.dataset.kind === 'here')!
    expect(one('accounts-machine-end', here)?.textContent).toBe('1 session')
  })

  it('a sign-in tab open there: "Signing in" on its row, the list open by itself, and not in the count', async () => {
    await draw(seed({ machines: machinesData({ signingIn: [{ did: NOT_SIGNED, providerId: 'claude', accountId: RESEARCH_ID }] }) }))
    await click(card(RESEARCH))
    expect(one('accounts-machines-count')?.textContent).toBe('2 signed in')
    const rows = all('accounts-machine-row')
    expect(rows.map((r) => [one('accounts-machine-name', r)?.textContent, one('accounts-machine-end', r)?.textContent])).toEqual([['This computer', expect.any(String)], ['Build box', 'Signed in'], ['Studio box', 'Signing in'], ['Lab box', 'Used elsewhere']])
    expect(menuItem('sign-in', NOT_SIGNED)).toBeNull()
  })

  it('used on a machine but signed in nowhere: "0 signed in", never "None" over a list, and the list opens on it (review F3, second round)', async () => {
    const s = seed({ machines: machinesData() })
    const clientC = profileKey('cl1entc')
    const sessions = new Map<string, AccountRunningSession[]>([[clientC, [{ key: 'c#0', sessionId: 'c#0', providerId: 'claude', accountId: pid('cl1entc'), title: 'notes', from: 'tab' }]]])
    await draw({ ...s, sessions })
    // Client C: its sign-in here has run out, no machine read names it, and
    // a session runs on it here: its one row is This computer, in use.
    await click(card(clientC))
    expect(one('accounts-machines-count')?.textContent).toBe('0 signed in')
    const toggle = one('accounts-machines-toggle') as HTMLButtonElement
    expect(toggle.disabled).toBe(false)
    expect(toggle.querySelector('svg')).not.toBeNull()
    await click(toggle)
    expect(all('accounts-machine-row').map((r) => [r.dataset.kind, one('accounts-machine-name', r)?.textContent, one('accounts-machine-end', r)?.textContent])).toEqual([['here', 'This computer', '1 session']])
  })

  // 2.1.3-beta.38 (the remote cutover): its first part, the menu greyed
  // with remote sessions off, went with the switch.
  it('signed in nowhere: "None", nothing to open', async () => {
    await draw(seed())
    // Client C: its sign-in here has run out, and no machine read names it.
    await click(card(profileKey('cl1entc')))
    expect(one('accounts-machines-count')?.textContent).toBe('None')
    expect((one('accounts-machines-toggle') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('change 8: Add account and the view editor, without sentences', () => {
  it('Add account: "Throwaway account", its day a "Drops to free" row, no warning', async () => {
    await draw(seed())
    await click(one('accounts-add'))
    const tick = one('accounts-add-throwaway') as HTMLInputElement
    expect(tick.closest('label')?.textContent).toBe('Throwaway account')
    expect(one('accounts-add-throwaway-day')).toBeNull()
    await click(tick)
    expect(one('accounts-add-throwaway-day')?.textContent).toContain('Drops to free')
    expect(one('accounts-add-throwaway-date')).not.toBeNull()
    const panel = one('accounts-add-form')!.closest('[data-testid="accounts-bar"]') ?? document.body
    expect(panel.textContent).not.toContain('cannot detect')
    expect(panel.textContent).not.toContain('it drops to the free plan on a day')
    expect((one('accounts-add-name') as HTMLInputElement).placeholder).toBe('Name')
  })

  it('the view editor: no "All must hold", no "No rules" line', async () => {
    await draw(seed())
    await click(one('accounts-new-view'))
    const rules = one('accounts-view-rules')!
    expect(rules.textContent).not.toContain('All must hold')
    expect(rules.textContent).not.toContain('every account matches')
    expect((one('accounts-view-name') as HTMLInputElement).placeholder).toBe('Name')
    expect(one('accounts-view-count')?.textContent).toMatch(/^\d+ accounts? match(es)?$/)
  })

  it('a saved view: the same', async () => {
    const view: SavedView = { id: 'v-9', name: 'Spare ones', rules: [{ kind: 'throwaway', is: true }] }
    await draw(seed({ views: [view], context: { kind: 'view', viewId: 'v-9' } }))
    await click(one('accounts-context-view-v-9'))
    expect(one('accounts-view-rules')!.textContent).not.toContain('All must hold')
  })
})

describe('no sentence on the page or in the bar', () => {
  it('the check finds a sentence: more than four words, or a full stop; a reason line and the data are not words', () => {
    const div = document.createElement('div')
    div.innerHTML = '<p data-testid="a">The app cannot detect the day</p><p data-testid="b">Inactive: not read.</p><p data-testid="c" data-reason="">EBUSY: resource busy or locked, try again later.</p><p data-testid="d">Live · 22 min ago</p><p data-testid="e">Sign in on Build box</p><p data-testid="f">Open...</p>'
    expect(sentencesIn(div, ['Build box']).map((r) => [r.at, r.why])).toEqual([['a', 'words'], ['b', 'full stop']])
    expect(wordsOf('Resets 132 h')).toEqual(['Resets'])
    expect(wordsOf('Last reading 4 min ago')).toEqual(['Last', 'reading', 'ago'])
  })

  it('the page: the contexts, the group headings and every card', async () => {
    const s = seed()
    await draw({ ...s, sessions: merged(s), machines: machinesData() })
    expect(sentencesIn(one('accounts-scroll')!, dataOf(s))).toEqual([])
  })

  it('the bar, for an account of every kind: in use, available, out, to sign in, inactive, throwaway, the registry\'s', async () => {
    const s = seed()
    const list = s.profiles.list!.map((p) => (p.id === pid('fam1ly') ? { ...p, throwaway: true, throwawayUntil: '2026-12-06' } : p))
    const t = { ...s, profiles: { ...s.profiles, list } }
    await draw({ ...t, sessions: merged(t), machines: machinesData() })
    for (const key of [WORK, RESEARCH, FAMILY, CLIENT_A, profileKey('cl1entc'), profileKey('t3ach'), BUILD]) {
      await click(card(key))
      const toggle = one('accounts-machines-toggle') as HTMLButtonElement | null
      if (toggle && !toggle.disabled && toggle.getAttribute('aria-expanded') === 'false') await click(toggle)
      const bar = one('accounts-bar')!
      expect(sentencesIn(bar, dataOf(t)), key).toEqual([])
    }
  })

  it('a web sign-in in flight, at each phase, with the notice main gave as data; and the answer once it opened in a pane, its sentence the hover', async () => {
    const s = seed()
    const notice = 'No session is open, so the sign-in window is used.'
    for (const phase of ['launching', 'awaiting-user', 'harvesting'] as const) {
      await draw({ ...s, initialOpen: WORK, profiles: { ...s.profiles, webSignIn: { profileId: pid('w0rk'), phase, notice } } })
      expect(one('accounts-web-signing-in')?.textContent, phase).toBeTruthy()
      expect(one('accounts-web-notice')?.textContent).toBe(notice)
      expect(sentencesIn(one('accounts-bar')!, dataOf(s)), phase).toEqual([])
    }
    await draw({ ...s, initialOpen: BUILD, registry: { ...s.registry, webSigningIn: rid(1) } })
    await click(card(BUILD))
    expect(one('accounts-web-signing-in')?.textContent).toBe('Signing in')
    expect(sentencesIn(one('accounts-bar')!, dataOf(s))).toEqual([])
    const title = 'The sign-in opened in that session’s browser pane: sign in there once, and this line updates itself.'
    await draw({ ...s, initialOpen: RESEARCH }, fakeActions({ webSignIn: vi.fn(async () => ({ ok: true as const, note: 'Opened in pane', title })) }))
    await click(card(RESEARCH))
    await click(one('accounts-web-sign-in'))
    expect(one('accounts-row-message-text')?.textContent).toBe('Opened in pane')
    expect(one('accounts-row-message-text')?.title).toBe(title)
    expect(sentencesIn(one('accounts-bar')!, dataOf(s))).toEqual([])
  })

  it('the beta.31 rows the mockup does not draw, in each state that said a sentence (review F3, second round)', async () => {
    const s = seed()
    const work = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!
    const conflict = (field: 'friendlyName' | 'colourKey', registryValue: string, legacyValue: string) =>
      ({ identityId: work.identityId, field, providerId: work.providerId, legacyId: pid('w0rk'), registryValue, legacyValue, detectedAt: NOW })
    // A name and a colour changed in two places: the page's banners.
    await draw({ ...s, accounts: { ...s.accounts!, conflicts: [conflict('friendlyName', 'Work', 'Day job'), conflict('colourKey', 'mauve', 'rose')] } })
    expect(all(`identity-conflict-${work.identityId}-friendlyName-state`).map((e) => e.firstElementChild?.textContent)).toEqual(['Name differs'])
    expect(sentencesIn(one('accounts-scroll')!, dataWith(s, ['Day job']))).toEqual([])
    // Work signed in on another account than its label's, and unable to run
    // reviews: its bar.
    const auth = { ...s.profiles.auth, [pid('w0rk')]: { ...s.profiles.auth[pid('w0rk')], identityMismatch: true, accountEmail: 'w***@example.com', oauthEmail: 'x***@example.org' } }
    const accounts = s.accounts!.accounts.map((a) => (a.id === work.id ? { ...a, reviewRefusal: { reason: 'unknown' as const, message: 'x' } } : a))
    await draw({ ...s, profiles: { ...s.profiles, auth }, accounts: { ...s.accounts!, accounts } })
    await click(card(WORK))
    expect(one('accounts-mismatch')?.textContent).toBe('Other account')
    expect(one('accounts-mismatch')?.title).toBe('Labelled w***@example.com but signed in as x***@example.org.')
    expect(one('accounts-reviews')?.textContent).toBe('Cannot run reviews')
    expect(sentencesIn(one('accounts-bar')!, dataWith(s, ['x***@example.org']))).toEqual([])
    // The registry's Build in each state its rows said a sentence in.
    const states: ReadonlyArray<readonly [string, Partial<RegistryAccount>]> = [
      ['its own sign-in on this computer, signed out', { ...EXTERNAL, lastKnownAuthState: 'signed-out' }],
      ['an old sign-in kept', { oldSignInLeft: 'kept' }],
      ['an old sign-in not removed', { oldSignInLeft: 'failed' }],
      ['an old sign-in its provider cannot sign out yet', { oldSignInLeft: 'unavailable' }],
      ['blocked', { operationalState: 'blocked' }],
      ['cannot be checked here', { lastKnownAuthState: 'unsupported' }],
    ]
    for (const [what, over] of states) {
      await draw(withBuild(s, over))
      await click(card(BUILD))
      expect(sentencesIn(one('accounts-bar')!, dataWith(s)), what).toEqual([])
    }
    // The SSO browser beside the flow.
    await draw({ ...s, profiles: { ...s.profiles, cliAuthMethod: { ...s.profiles.cliAuthMethod, [pid('w0rk')]: 'sso' } } }, fakeActions({ detectBrowsers: vi.fn(async () => ['edge', 'chrome'] as const) }))
    await click(card(WORK))
    await click(one('accounts-auth-method-change'))
    expect(one('accounts-auth-browser-note')?.textContent).toBeTruthy()
    expect(sentencesIn(one('accounts-bar')!, dataWith(s))).toEqual([])
    // Group and links, with its editor open (it draws into the page's body, beside the bar): no sentence, the one it said is the hover (review F8, round F2n).
    await draw(withBuild(s, {}))
    await click(card(BUILD))
    await click(one('accounts-edit-identity'))
    const editor = document.body.querySelector<HTMLElement>(`[data-testid="accounts-identity-${BUILD}"]`)
    expect(editor).not.toBeNull()
    expect(sentencesIn(editor!, dataWith(s))).toEqual([])
    expect(editor!.textContent).not.toContain('show on every linked account')
    expect(one('accounts-edit-identity')?.title).toBe('Name, colour and group show on every linked account.')
    // Every account of the trouble seed: the page, and each one's bar.
    const t: Seed = { ...troubleSeed(), initialOpen: null, context: { kind: 'all' } }
    await draw(t)
    expect(sentencesIn(one('accounts-scroll')!, dataWith(t))).toEqual([])
    const keys = cards().map((c) => c.dataset.accountKey!)
    expect(keys).toHaveLength(10)
    for (const key of keys) {
      await click(card(key))
      expect(sentencesIn(one('accounts-bar')!, dataWith(t)), key).toEqual([])
    }
  })

  it('Add account and a new view', async () => {
    const s = seed()
    await draw(s)
    await click(one('accounts-add'))
    await click(one('accounts-add-throwaway'))
    expect(sentencesIn(one('accounts-bar')!, dataOf(s))).toEqual([])
    // The other assistant's form: its ways and their second lines (the later
    // states of its sign-in are held by sign-in-parts.test.tsx).
    await click(one('accounts-add-provider-codex'))
    expect(one('accounts-add-ways')).not.toBeNull()
    expect(sentencesIn(one('accounts-bar')!, dataOf(s))).toEqual([])
    await click(one('accounts-new-view'))
    expect(sentencesIn(one('accounts-bar')!, dataOf(s))).toEqual([])
  })
})

// Review F2 (lane L7 fix round): what the approved mockup v1 draws, built as
// it draws it (plan D4: the mockup wins); lane V2: the mockup v2's pie.
describe('the mockup\u2019s pieces: the week\u2019s pie, the role, the sign-in button, the Add panel\u2019s providers', () => {
  const pie = (el: Element) => { const p = one('accounts-card-pie', el)!; return [p.dataset.used, p.dataset.band] }

  it('a card\u2019s figure starts with one pie of the WEEK, in the one band rule\u2019s colour, then "N%"; the 5h mark only while the 5h window blocks; no rail, no dot', async () => {
    await draw(seed())
    const lab = card(profileKey('l4b'))!
    // Lab: 5h 23%, Weekly 59% (amber from 50), Opus 92%.
    expect(pie(lab)).toEqual(['59', 'amber'])
    expect(one('accounts-card-pie', lab)!.getAttribute('aria-label')).toBe('Weekly 59% used')
    expect(one('accounts-line-figure', lab)!.title).toBe('Weekly 59% used · Opus 92% used')
    expect(one('accounts-used', lab)!.textContent).toBe('59%')
    expect(one('accounts-card-5h', lab)).toBeNull()
    expect(all('account-usage-dot', lab)).toHaveLength(0)
    expect(all('accounts-meter-rail', lab)).toHaveLength(0)
    // Client A: its 5h window used up (the blocker): the pie is its week, 45,
    // green; the red mark after the figure.
    expect(pie(card(CLIENT_A)!)).toEqual(['45', 'green'])
    expect(one('accounts-card-5h', card(CLIENT_A)!)).not.toBeNull()
    // Research reports only a week: 3, green. Teaching is inactive: a grey pie.
    expect(pie(card(RESEARCH)!)).toEqual(['3', 'green'])
    await click(one('accounts-context-all'))
    expect(pie(card(profileKey('t3ach'))!)).toEqual(['0', 'none'])
    // One pie on every card, whatever it says.
    for (const c of cards()) expect(all('accounts-card-pie', c), c.dataset.accountKey).toHaveLength(1)
  })

  it('the pie is 30 px, a plate in its band\u2019s tint and a filled share from 12 o\u2019clock that eases when it changes', async () => {
    await draw(seed())
    const p = one('accounts-card-pie', card(profileKey('l4b'))!)!
    expect([p.getAttribute('width'), p.getAttribute('height'), p.getAttribute('viewBox')]).toEqual(['30', '30', '0 0 32 32'])
    expect(p.style.transform).toBe('rotate(-90deg)')
    const used = p.querySelector('[data-part="used"]') as SVGElement
    expect(used.style.strokeDasharray).toBe('59 100')
    expect(used.style.stroke).toBe('var(--color-yellow)')
    expect(used.style.transition).toContain('stroke-dasharray')
    const plate = p.querySelector('[data-part="plate"]') as SVGElement
    expect(plate.style.fill).toContain('var(--color-yellow) 16%')
  })

  it('the account\u2019s colour is a round 8 px dot, on the card and at the head of its bar', async () => {
    await draw(seed())
    for (const c of cards()) {
      const chip = c.querySelector('[data-chip]')!
      expect(classes(chip), c.dataset.accountKey).toEqual(expect.arrayContaining(['w-2', 'h-2', 'rounded-full']))
      expect(classes(chip).some((k) => k.startsWith('rounded-[')), c.dataset.accountKey).toBe(false)
    }
    await click(card(WORK))
    const head = one('accounts-bar-chip')!
    expect(classes(head)).toEqual(expect.arrayContaining(['w-2', 'h-2', 'rounded-full']))
  })

  it('the role beside the name: Primary, or a provider\u2019s Default, and in the card\u2019s name; no other role', async () => {
    await draw(seed())
    const role = (key: string) => one('accounts-card-role', card(key)!)?.textContent ?? null
    expect(role(WORK)).toBe('Primary')
    expect(card(WORK)!.getAttribute('aria-label')).toBe('Claude, Work, Primary: open details')
    expect(role(BUILD)).toBe('Default')
    expect(card(BUILD)!.getAttribute('aria-label')).toBe(`${PROVIDER_NAMES[REGISTRY]}, Build, Default: open details`)
    expect(role(RESEARCH)).toBeNull()
    expect(card(RESEARCH)!.getAttribute('aria-label')).toBe('Claude, Research: open details')
  })

  // 2.1.3-beta.40: the owner (10 Dec 2026) found the two assistants not easy
  // to tell apart on this page, and the logos too small to do it (the exact
  // words are in the lane's CONTEXT.d fragment). A card's harness pill names
  // its assistant, and the card's own name says it too (a screen reader reads
  // the card's name in place of what is inside it).
  it('every card\u2019s harness pill names its assistant: the logo, then its one-word name, a picture to a screen reader', async () => {
    await draw(seed())
    expect(cards().length).toBeGreaterThan(2)
    const seen = new Set<string>()
    for (const c of cards()) {
      const key = c.dataset.accountKey!
      const pills = all('accounts-harness', c)
      expect(pills, key).toHaveLength(1)
      const pill = pills[0]
      expect(classes(pill), key).toEqual(expect.arrayContaining(['hpill', 'hpill--named']))
      expect(classes(pill), key).not.toContain('hpill--mark')
      expect(pill.getAttribute('aria-hidden'), key).toBe('true')
      expect(pill.hasAttribute('title'), key).toBe(false)
      expect(pill.querySelector('svg'), key).not.toBeNull()
      const provider = pill.dataset.provider!
      seen.add(provider)
      expect(one('accounts-harness-name', pill)!.textContent, key).toBe(harnessName(provider))
      expect(c.getAttribute('aria-label'), key).toMatch(new RegExp(`^${harnessName(provider)}, `))
    }
    // Not vacuous: both assistants are on the page.
    expect(Array.from(seen).sort()).toEqual([PROFILES, REGISTRY].sort())
  })

  it('one address with a Claude Code account and a registry account: two cards that read as two, by the pill and by the card\u2019s name', async () => {
    // Build, the registry's default, on Work's identity (a linked pair shares
    // one name and one colour), under Work's masked address.
    const s = seed()
    const work = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!
    await draw(withBuild(s, { identityId: work.identityId, providerLabel: work.providerLabel }))
    const claude = card(WORK)!
    const second = card(BUILD)!
    expect(claude).not.toBeNull()
    expect(second).not.toBeNull()
    // The same name and the same colour: the pair the owner read as one account twice.
    expect(one('accounts-line-name', claude)!.textContent).toBe('Work')
    expect(one('accounts-line-name', second)!.textContent).toBe('Work')
    expect(second.dataset.colour).toBe(claude.dataset.colour)
    // The pill is what tells them apart: each its own word and its own data-provider.
    expect(one('accounts-harness-name', claude)!.textContent).toBe('Claude')
    expect(one('accounts-harness', claude)!.dataset.provider).toBe('claude')
    expect(one('accounts-harness-name', second)!.textContent).toBe(PROVIDER_NAMES[REGISTRY])
    expect(one('accounts-harness', second)!.dataset.provider).toBe(REGISTRY)
    // With the role taken out, the two heads still differ in their words.
    const head = (c: HTMLElement) => {
      const el = one('accounts-card-head', c)!.cloneNode(true) as HTMLElement
      el.querySelector('[data-testid="accounts-card-role"]')?.remove()
      return el.textContent
    }
    expect(head(claude)).not.toBe(head(second))
    // A screen reader hears the assistant first.
    expect(claude.getAttribute('aria-label')).toBe('Claude, Work, Primary: open details')
    expect(second.getAttribute('aria-label')).toBe(`${PROVIDER_NAMES[REGISTRY]}, Work, Default: open details`)
  })

  it('a chip that leaves the open card out of the list closes its details: no bar headed by a card that is not there; its own chip keeps both', async () => {
    const s = seed()
    const work = s.accounts!.accounts.find((a) => a.legacyId === pid('w0rk'))!
    await draw(withBuild(s, { identityId: work.identityId, providerLabel: work.providerLabel }))
    // The registry's account of the pair is open: the bar is headed by the one name the pair shares.
    await click(card(BUILD))
    expect(one('accounts-bar-host')?.dataset.mode).toBe('details')
    expect(one('accounts-bar-title')?.textContent).toBe('Work')
    // Its own assistant's chip: the card stays, so does its bar.
    await click(one(`accounts-harness-filter-${REGISTRY}`))
    expect(card(BUILD)).not.toBeNull()
    expect(card(WORK)).toBeNull()
    expect(one('accounts-bar-host')?.dataset.mode).toBe('details')
    // The other's: the card is out of the list, and the bar goes with it.
    await click(one('accounts-harness-filter-claude'))
    expect(card(BUILD)).toBeNull()
    expect(card(WORK)).not.toBeNull()
    expect(one('accounts-bar-host')).toBeNull()
    // Releasing the pressed chip lists both again, and the bar stays closed.
    await click(one('accounts-harness-filter-claude'))
    expect(card(BUILD)).not.toBeNull()
    expect(card(WORK)).not.toBeNull()
    expect(one('accounts-bar-host')).toBeNull()
  })

  it('a sign-in that has ended: a "sign in" button in place of the dot, which signs in without opening the card; one ending soon keeps its dot', async () => {
    const s = seed()
    // Research's sign-in ended an hour ago (its last reading is still there);
    // Teaching's too, but it is inactive.
    const auth = {
      ...s.profiles.auth,
      [RESEARCH_ID]: { ...s.profiles.auth[RESEARCH_ID], refreshTokenExpiresAt: NOW - HOUR },
      [pid('t3ach')]: { ...s.profiles.auth[pid('t3ach')], refreshTokenExpiresAt: NOW - HOUR },
    }
    const actions = fakeActions()
    await draw({ ...s, profiles: { ...s.profiles, auth } }, actions)
    for (const key of [RESEARCH, profileKey('cl1entc')]) {
      const cell = one('accounts-card-sign-in', card(key)!)!
      expect(cell.dataset.need, key).toBe('true')
      expect(one('accounts-card-sign-in-now', cell)?.textContent, key).toBe('sign in')
      expect(one('accounts-signin-dot', cell), key).toBeNull()
      expect(cell.title, key).toMatch(/^Sign-in: /)
    }
    await click(one('accounts-card-sign-in-now', card(RESEARCH)!))
    expect(actions.signInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: RESEARCH_ID, source: 'profile' }, null)
    expect(one('accounts-bar')?.dataset.mode ?? null).not.toBe('details')
    expect(card(RESEARCH)!.dataset.selected).toBe('false')
    // Inactive, and one that is fine: the word and the dot.
    for (const key of [profileKey('t3ach'), WORK, FAMILY]) {
      const cell = one('accounts-card-sign-in', card(key)!)!
      expect(cell.dataset.need, key).toBe('false')
      expect(one('accounts-signin-dot', cell), key).not.toBeNull()
    }
  })

  it('a registry account waiting on a sign-in: the button only where the app may sign it in again; this computer\u2019s own sign-in and a blocked one keep their dot, and their bar offers no Sign in again (review F2c, second round)', async () => {
    const actions = fakeActions()
    // The trouble seed's Build: added in the app, signed out.
    await draw(withBuild(troubleSeed(), {}), actions)
    const managed = one('accounts-card-sign-in', card(BUILD)!)!
    expect(managed.dataset.need).toBe('true')
    await click(one('accounts-card-sign-in-now', managed))
    expect(actions.signInAgain).toHaveBeenCalledWith({ providerId: REGISTRY, id: rid(1), source: 'registry' }, null)
    await click(card(BUILD))
    expect(one('accounts-signin-action')).not.toBeNull()
    const kept: ReadonlyArray<readonly [string, Partial<RegistryAccount>]> = [['this computer\u2019s own sign-in', EXTERNAL], ['blocked', { operationalState: 'blocked' }]]
    for (const [what, over] of kept) {
      await draw(withBuild(troubleSeed(), over))
      const cell = one('accounts-card-sign-in', card(BUILD)!)!
      expect(card(BUILD)!.dataset.state, what).toBe('sign-in')
      expect(cell.dataset.need, what).toBe('false')
      expect(one('accounts-card-sign-in-now', cell), what).toBeNull()
      expect(one('accounts-signin-dot', cell), what).not.toBeNull()
      await click(card(BUILD))
      expect(one('accounts-signin-action'), what).toBeNull()
      expect(one('accounts-signed-out')?.textContent, what).toBe('Signed out')
      expect(one('accounts-sign-in-again'), what).toBeNull()
    }
  })

  it('a sign-in cut to a few words keeps its sentence: the card\u2019s hover, the dot\u2019s name and what a screen reader hears, and the bar\u2019s hover (review F4, round F2n)', async () => {
    // [state, its account, the words drawn, its sentence, is its dot drawn on the card (not the sign in button)]
    const states: ReadonlyArray<readonly [string, Partial<RegistryAccount>, string, string, boolean]> = [
      ['blocked', { operationalState: 'blocked' }, 'Needs attention', 'Needs attention: signed in a different way or as another account', true],
      ['an old sign-in kept', { oldSignInLeft: 'kept' }, 'Needs attention', 'Needs attention: the old sign-in is kept', false],
      ['an old sign-in not removed', { oldSignInLeft: 'failed' }, 'Needs attention', 'Needs attention: the old sign-in was not removed', false],
      ['cannot be checked here', { lastKnownAuthState: 'unsupported' }, 'Can\u2019t check here', 'Can\'t check the sign-in here', false],
    ]
    for (const [what, over, word, sentence, dotDrawn] of states) {
      await draw(withBuild(troubleSeed(), over))
      const cell = one('accounts-card-sign-in', card(BUILD)!)!
      expect(cell.title, what).toBe(`Sign-in: ${sentence}`)
      const dot = one('accounts-signin-dot', cell)
      expect(dot !== null, what).toBe(dotDrawn)
      if (dot) {
        expect(dot.title, what).toBe(`Sign-in: ${sentence}`)
        expect(dot.getAttribute('aria-label'), what).toBe(`Sign-in: ${sentence}`)
      }
      await click(card(BUILD))
      expect(one('accounts-bar-signin-text')?.textContent, what).toBe(word)
      expect(one('accounts-bar-signin-text')?.title, what).toBe(sentence)
      expect(one('accounts-bar-signin-dot')?.title, what).toBe(`Sign-in: ${sentence}`)
      expect(one('accounts-bar-signin-dot')?.getAttribute('aria-label'), what).toBe(`Sign-in: ${sentence}`)
    }
    // A state that is already its own words has no sentence behind it: the hover is the words.
    await draw(withBuild(troubleSeed(), {}))
    expect(one('accounts-card-sign-in', card(BUILD)!)!.title).toBe('Sign-in: Signed out')
  })

  it('Add account: each provider\u2019s button carries its harness pill\u2019s logo, then its name; the one chosen raised', async () => {
    await draw(seed())
    await click(one('accounts-add'))
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('button[data-testid^="accounts-add-provider-"]'))
    expect(buttons.length).toBe(2)
    for (const b of buttons) {
      const pill = one('accounts-harness', b)!
      expect(pill.getAttribute('aria-hidden')).toBe('true')
      expect(pill.dataset.provider).toBe(b.dataset.testid!.replace('accounts-add-provider-', ''))
      expect(b.textContent).toBe(PROVIDER_NAMES[pill.dataset.provider as keyof typeof PROVIDER_NAMES])
    }
    const chosen = buttons.find((b) => b.getAttribute('aria-checked') === 'true')!
    const other = buttons.find((b) => b.getAttribute('aria-checked') === 'false')!
    expect(chosen.style.background).toBe('var(--surface-overlay)')
    expect(other.style.background).toBe('var(--surface-sunken)')
    // The mockup's `.segc.on` is raised by the app's top highlight (review F5).
    expect(chosen.style.boxShadow).toBe('var(--highlight-inset)')
    expect(other.style.boxShadow).toBe('')
    expect(one('accounts-add-provider-pill', other)!.style.opacity).toBe('0.6')
  })
})

describe("a group of the user's own settings, on or off for one account (ADR-068)", () => {
  const CHOICE = { id: 'tools', label: 'Use the tools from your own settings', help: 'A tool runs with this account. A token in your settings is copied with it.', on: true }
  const offering = (on: boolean): Seed => {
    const s = seed()
    const accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, settingsChoices: [{ ...CHOICE, on }] } : a))
    return { ...s, accounts: { ...s.accounts!, accounts } }
  }

  it('a switch with the words it was given; turning it asks for that account and that choice', async () => {
    const actions = fakeActions()
    await draw(offering(true), actions)
    await click(card(registryKey(1)))
    const toggle = one('accounts-bar-choice-tools')!
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(toggle.getAttribute('aria-label')).toBe(CHOICE.label)
    const section = one('accounts-bar-own-settings')!
    expect(section.textContent).toContain(CHOICE.label)
    expect(section.textContent).toContain(CHOICE.help)
    await click(toggle)
    expect(actions.setSettingsChoice).toHaveBeenCalledWith(expect.objectContaining({ source: 'registry', id: rid(1) }), 'tools', false)
  })

  it('off reads as off, and the words are the only sentences in the bar', async () => {
    await draw(offering(false))
    await click(card(registryKey(1)))
    expect(one('accounts-bar-choice-tools')!.getAttribute('aria-checked')).toBe('false')
    expect(sentencesIn(one('accounts-bar')!, dataOf(seed()))).toEqual([])
  })

  it('an account that is offered none draws nothing, whatever its program', async () => {
    await draw(offering(true))
    await click(card(RESEARCH))
    expect(one('accounts-bar-own-settings')).toBeNull()
    await draw(seed())
    await click(card(registryKey(1)))
    expect(one('accounts-bar-own-settings')).toBeNull()
  })
})

describe('an account of an assistant this version does not have (2.1.3-beta.43)', () => {
  it('is named with the sentence, and nothing else is drawn for it', async () => {
    const s = seed()
    await draw({ ...s, accounts: { ...s.accounts!, unavailable: [{ name: 'Workshop', assistant: 'futureai' }] } })
    expect(all('accounts-unknown-assistant').map((l) => l.textContent)).toEqual(['Workshop. This version of the app does not have futureai. Update the app to use this account.'])
    expect(cards().some((c) => (c.textContent ?? '').includes('Workshop'))).toBe(false)
  })

  it('when it is the only account: named, never said there are none, and Add account stays', async () => {
    const s = { ...emptySeed(), initialOpen: null }
    await draw({ ...s, accounts: { ...s.accounts!, unavailable: [{ name: 'Workshop', assistant: 'futureai' }] } })
    expect(all('accounts-unknown-assistant')).toHaveLength(1)
    expect(one('accounts-empty')).toBeNull()
    expect(all('accounts-add')).toHaveLength(1)
  })
})
