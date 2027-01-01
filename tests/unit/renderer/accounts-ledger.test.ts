// The Accounts page's ledger: one line per
// account in the list's own order, every date in one grammar ("Until 22 Dec",
// "Ends in 5 days", "Expired 28 Nov"), and each sign-in cell's words and tone.
// Yellow and red only for what stops a session starting (the neatness pass,
// item 7): a web session's end is never coloured.
import { describe, it, expect } from 'vitest'
import {
  claudeSignInCell, claudeWebCell, claudeWebState, codexSignInCell, codexWebCell, codexWebState, endDate, leftoversLine,
  ledgerItems, nameOfProfile, PROFILES_PROVIDER, shortDate, signInDateLine,
} from '../../../src/renderer/components/accounts/ledger'
import type { AccountsPageData } from '../../../src/renderer/components/accounts/model'
import type { AccountView } from '../../../src/shared/providers'
import { DAY, HOUR, NOW, DEC, NOV, on, ownerSeed, troubleSeed, emptySeed, profilesOffSeed, firstSeed, pid, rid, PROFILES, REGISTRY, type Seed } from './fixtures/accounts-page-seeds'

const page = (s: Seed): AccountsPageData => ({ ...s, now: NOW })

describe('ledgerItems: one line per account, in the list\'s own order', () => {
  it('the profiles first, in the order they were added, then each registry account that is not archived', () => {
    const items = ledgerItems(page(ownerSeed()))
    expect(items.map((i) => i.name)).toEqual(['Lab', 'Work', 'Personal', 'Family', 'Studio', 'Client A', 'Research', 'Client C', 'Hobby', 'Teaching', 'Build'])
    expect(items.map((i) => i.source)).toEqual([...Array(10).fill('profile'), 'registry'])
    // Each key is the provider and the id, as the grid and `running` key them.
    expect(items[1].key).toBe(`${PROFILES}:${pid('w0rk')}`)
    expect(items[1].account).toEqual({ providerId: PROFILES, id: pid('w0rk'), source: 'profile' })
    expect(items[10].account).toEqual({ providerId: REGISTRY, id: rid(1), source: 'registry' })
    expect(PROFILES_PROVIDER).toBe(PROFILES)
  })

  it('a line names its plan, its roles and the tabs running on it; the primary is never made inactive here', () => {
    const items = ledgerItems(page(ownerSeed()))
    const work = items.find((i) => i.name === 'Work')!
    expect(work.plan).toBe('Ultra')
    expect(work.roles).toEqual(['Primary', 'Reviewer'])
    expect(work.running).toEqual(['api-server', 'docs'])
    expect(work.primary).toBe(true)
    expect(work.email).toBe('w***@example.com')
    const build = items.find((i) => i.name === 'Build')!
    expect(build.roles).toEqual(['Default'])
    expect(build.plan).toBe('Plus')
    expect(build.running).toEqual(['release-check'])
    expect(build.primary).toBe(false)
  })

  it('a profile\'s line reads its own figures; a registry account\'s reads its view', () => {
    const items = ledgerItems(page(ownerSeed()))
    const work = items.find((i) => i.name === 'Work')!
    expect(work.row?.buckets.map((b) => b.label)).toEqual(['5h', 'Weekly', 'Opus', 'Sonnet'])
    expect(work.entry.state).toBe('in-use')
    const build = items.find((i) => i.name === 'Build')!
    expect(build.view?.buckets.map((b) => b.label)).toEqual(['5h', 'Weekly'])
    expect(build.entry.state).toBe('in-use')
    const teaching = items.find((i) => i.name === 'Teaching')!
    expect(teaching.entry.state).toBe('parked')
  })

  it('with the profiles\' provider off it lists none of them; with the registry off, none of its accounts', () => {
    expect(ledgerItems(page(profilesOffSeed())).every((i) => i.source === 'registry')).toBe(true)
    expect(ledgerItems(page(firstSeed())).map((i) => i.source)).toEqual(['profile'])
    expect(ledgerItems(page(emptySeed()))).toEqual([])
  })

  it('a line before its reading is drawn as reading while the page reads, never as failed', () => {
    const s = ownerSeed()
    const items = ledgerItems({ ...page(s), reading: true, profiles: { ...s.profiles, usage: {} } })
    expect(items.find((i) => i.name === 'Studio')!.entry.state).toBe('pending')
    const done = ledgerItems({ ...page(s), reading: false, profiles: { ...s.profiles, usage: {} } })
    expect(done.find((i) => i.name === 'Studio')!.entry.state).toBe('unread')
  })

  it('names a profile as other lines name it', () => {
    const items = ledgerItems(page(troubleSeed()))
    expect(nameOfProfile(items, pid('w0rk'))).toBe('Work')
    expect(nameOfProfile(items, 'profile-gone')).toBeUndefined()
  })

  it('a profile with no identity name and no own name leads with its email, and the email line is left out', () => {
    const s = firstSeed()
    const list = s.profiles.list!.map((p) => ({ ...p, name: '' }))
    const items = ledgerItems({ ...page(s), profiles: { ...s.profiles, list }, accounts: { ...s.accounts!, identities: s.accounts!.identities.map((i) => ({ ...i, friendlyName: undefined })) } })
    expect(items[0].name).toBe('w***@example.com')
    expect(items[0].email).toBeNull()
  })
})

describe('one date grammar', () => {
  it('a week or more away reads "Until <date>"; under a week "Ends in N days", then tomorrow and today; past "Expired <date>"', () => {
    expect(endDate(on(DEC, 22, 10, 4), NOW)).toEqual({ text: `Until ${shortDate(on(DEC, 22, 10, 4), NOW)}`, level: 'ok' })
    expect(endDate(NOW + 5 * DAY + 2 * HOUR, NOW)).toEqual({ text: 'Ends in 5 days', level: 'soon' })
    expect(endDate(on(DEC, 4, 20, 0), NOW)).toEqual({ text: 'Ends tomorrow', level: 'very-soon' })
    expect(endDate(on(DEC, 3, 20, 0), NOW)).toEqual({ text: 'Ends today', level: 'very-soon' })
    expect(endDate(on(NOV, 28, 9, 12), NOW)).toEqual({ text: `Expired ${shortDate(on(NOV, 28, 9, 12), NOW)}`, level: 'ended' })
  })

  it('a short date names its day and month, and its year only when it is far away', () => {
    // The day and the year come from the reader's locale: its digits (Latin,
    // Arabic-Indic, ...) and its calendar (Gregorian, Persian, Buddhist, ...).
    // So the expected parts are taken from a default-locale date, never pasted.
    const part = (ts: number, type: 'day' | 'month' | 'year') =>
      new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
        .formatToParts(ts)
        .find((p) => p.type === type)!.value
    const near = shortDate(on(DEC, 22), NOW)
    expect(near).toMatch(part(on(DEC, 22), 'day'))
    expect(near).toMatch(part(on(DEC, 22), 'month'))
    expect(near).not.toMatch(part(on(DEC, 22), 'year'))
    expect(shortDate(on(DEC, 22, 9, 0, 2027), NOW)).toMatch(part(on(DEC, 22, 9, 0, 2027), 'year'))
  })

  it('the open line says the same end as a sentence, in the same tone the cell has', () => {
    expect(signInDateLine(on(DEC, 22), NOW)).toEqual({ text: `Signed in until ${shortDate(on(DEC, 22), NOW)}`, tone: 'plain' })
    expect(signInDateLine(NOW + 5 * DAY, NOW)).toEqual({ text: 'Sign-in ends in 5 days', tone: 'warning' })
    expect(signInDateLine(on(NOV, 28), NOW)).toEqual({ text: `Sign-in expired ${shortDate(on(NOV, 28), NOW)}`, tone: 'danger' })
  })
})

describe('the Sign-in cell', () => {
  const s = troubleSeed()
  const nameOf = (id: string) => nameOfProfile(ledgerItems(page(s)), id)
  const cell = (slug: string) => claudeSignInCell(s.profiles.auth[pid(slug)], s.profiles.usage[pid(slug)], NOW, nameOf)

  it('a profile: its end date in the grammar, quiet while a week or more away', () => {
    expect(cell('w0rk')).toEqual({ text: `Until ${shortDate(on(DEC, 22, 10, 4), NOW)}`, tone: 'plain' })
  })

  it('names what is wrong instead of a date: a duplicate (by the other line\'s name), the wrong account, no sign-in', () => {
    expect(cell('stud10')).toEqual({ text: 'Same as Work', tone: 'danger' })
    expect(cell('cl1entb')).toEqual({ text: 'Wrong account', tone: 'danger' })
    expect(cell('h0bby')).toEqual({ text: 'Not signed in', tone: 'danger' })
  })

  it('an end under a week is yellow, under two days or past is red: they stop a session starting', () => {
    const o = ownerSeed()
    expect(claudeSignInCell(o.profiles.auth[pid('pers0nal')], o.profiles.usage[pid('pers0nal')], NOW, () => undefined)).toEqual({ text: 'Ends in 5 days', tone: 'warning' })
    expect(claudeSignInCell(o.profiles.auth[pid('cl1entc')], o.profiles.usage[pid('cl1entc')], NOW, () => undefined).tone).toBe('danger')
  })

  it('not read yet is quiet', () => {
    expect(claudeSignInCell(undefined, undefined, NOW, () => undefined)).toEqual({ text: 'Not read yet', tone: 'muted' })
  })

  it('a registry account: its state as Settings words it, red only while it keeps the account from being used', () => {
    const build = troubleSeed().accounts!.accounts.find((a) => a.id === rid(1))!
    expect(codexSignInCell(build)).toEqual({ text: 'Signed out', tone: 'warning' })
    expect(codexSignInCell(build, true)).toEqual({ text: 'Signed out', tone: 'danger' })
    expect(codexSignInCell({ ...build, lastKnownAuthState: 'signed-in' } as AccountView)).toEqual({ text: 'Signed in', tone: 'plain' })
    // Review F3 (second round): the store's sentence cut to a state, the
    // sentence its hover.
    expect(codexSignInCell({ ...build, operationalState: 'blocked' } as AccountView)).toEqual({ text: 'Needs attention', tone: 'warning', title: 'Needs attention: signed in a different way or as another account' })
    expect(codexSignInCell({ ...build, oldSignInLeft: 'kept' } as AccountView, true)).toEqual({ text: 'Needs attention', tone: 'danger', title: 'Needs attention: the old sign-in is kept' })
    expect(codexSignInCell({ ...build, lastKnownAuthState: 'unsupported' } as AccountView)).toEqual({ text: 'Can’t check here', tone: 'muted', title: "Can't check the sign-in here" })
  })
})

describe('the Web session cell: never coloured (it never stops a session starting)', () => {
  it('claude.ai: none is a quiet "None"; an end near or past reads quiet; unread says so', () => {
    const o = ownerSeed()
    expect(claudeWebCell(o.profiles.web[pid('w0rk')], false, NOW)).toEqual({ text: `Until ${shortDate(on(0, 14, 10, 4, 2027), NOW)}`, tone: 'plain' })
    expect(claudeWebCell(o.profiles.web[pid('pers0nal')], false, NOW)).toEqual({ text: `Expired ${shortDate(on(NOV, 30, 18, 0), NOW)}`, tone: 'muted' })
    expect(claudeWebCell({ profileId: 'p', accountEmail: null, acquiredAt: NOW, expiresAt: NOW + 3 * DAY, origin: 'in-pane' }, false, NOW)).toEqual({ text: 'Ends in 3 days', tone: 'muted' })
    expect(claudeWebCell(null, false, NOW)).toEqual({ text: 'None', tone: 'muted' })
    expect(claudeWebCell(null, true, NOW)).toEqual({ text: 'Couldn’t check', tone: 'muted' })
  })

  it('claude.ai: an account with no record is a view too, and its status says there is no session (#991)', () => {
    // What main answers for an account that never signed in to claude.ai.
    const none = { profileId: 'p', status: 'none' as const }
    expect(claudeWebCell(none, false, NOW)).toEqual({ text: 'None', tone: 'muted' })
    expect(claudeWebState(none, false, NOW)).toBe('none')
    // A session with no end date of its own is still a session.
    const endless = { profileId: 'p', status: 'active' as const, accountEmail: null, acquiredAt: NOW, expiresAt: null, origin: 'in-pane' as const }
    expect(claudeWebCell(endless, false, NOW)).toEqual({ text: 'Signed in', tone: 'plain' })
    expect(claudeWebState(endless, false, NOW)).toBe('active')
  })

  it('claude.ai: a record a newer version of the app wrote is not available, as the chatgpt.com line says it (#991)', () => {
    const newer = { profileId: 'p', status: 'none' as const, unavailable: 'x' }
    expect(claudeWebCell(newer, false, NOW)).toEqual({ text: 'Not available', tone: 'muted' })
    expect(claudeWebState(newer, false, NOW)).toBe('unavailable')
  })

  it('chatgpt.com: the same grammar; expired and unavailable are quiet', () => {
    expect(codexWebCell({ accountId: 'a', status: 'expired', expiresAt: on(NOV, 30) }, NOW)).toEqual({ text: `Expired ${shortDate(on(NOV, 30), NOW)}`, tone: 'muted' })
    expect(codexWebCell({ accountId: 'a', status: 'none', unavailable: 'x' }, NOW)).toEqual({ text: 'Not available', tone: 'muted' })
    expect(codexWebCell({ accountId: 'a', status: 'none' }, NOW)).toEqual({ text: 'None', tone: 'muted' })
    expect(codexWebCell(undefined, NOW)).toEqual({ text: 'Couldn’t check', tone: 'muted' })
    expect(codexWebCell({ accountId: 'a', status: 'active', expiresAt: on(0, 9, 9, 0, 2027) }, NOW).tone).toBe('plain')
  })

  it('the open line\'s state for each', () => {
    expect(claudeWebState(null, false, NOW)).toBe('none')
    expect(claudeWebState({ profileId: 'p', accountEmail: null, acquiredAt: 0, expiresAt: NOW - 1, origin: 'in-pane' }, false, NOW)).toBe('expired')
    expect(claudeWebState({ profileId: 'p', accountEmail: null, acquiredAt: 0, expiresAt: NOW + DAY, origin: 'in-pane' }, false, NOW)).toBe('active')
    expect(claudeWebState(null, true, NOW)).toBe('unread')
    expect(codexWebState(undefined)).toBe('unread')
    expect(codexWebState({ accountId: 'a', status: 'none', unavailable: 'x' })).toBe('unavailable')
    expect(codexWebState({ accountId: 'a', status: 'active' })).toBe('active')
  })
})

describe('the foot', () => {
  it('the archived accounts and unfinished setups Settings still manages', () => {
    expect(leftoversLine(ownerSeed().accounts)).toBe('2 archived.')
    // The one unfinished setup has a card of its own; one being discarded has none and is counted.
    const s = ownerSeed().accounts!
    expect(leftoversLine({ ...s, pendingSetups: s.pendingSetups.map((x) => ({ ...x, state: 'discarding' as const })) })).toBe('2 archived, 1 unfinished setup.')
    expect(leftoversLine(firstSeed().accounts)).toBeNull()
    expect(leftoversLine(null)).toBeNull()
  })
})
