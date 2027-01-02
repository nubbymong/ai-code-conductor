// The Accounts dashboard's pure rules (2.1.3-beta.31,
// plan 3.1): which cards a context shows, a
// throwaway's days-left mark, and the add mode's first colour (2.1.3-beta.32:
// the overview tiles went with the approved "Accounts page" mockup v1;
// 2.1.3-beta.33 lane V2: the spark went with mockup v2). PURE: the page's
// own functions over the owner's seed.
import { describe, it, expect } from 'vitest'
import { ledgerItems } from '../../../src/renderer/components/accounts/ledger'
import { contextShows, contextView, firstUnusedColour, newViewId, throwawayMark } from '../../../src/renderer/components/accounts/dashboard'
import { THROWAWAY_RED_DAYS, THROWAWAY_SHOWN_DAYS } from '../../../src/renderer/components/accounts/layout'
import { bandOf } from '../../../src/renderer/utils/accountUsageGrid'
import { ACCOUNT_VIEW_ID_RE, type AccountView as SavedView } from '../../../src/shared/account-views'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { NOW, PROFILES, ownerSeed, profileKey } from './fixtures/accounts-page-seeds'

const TODAY = '2026-12-03'
const items = () => {
  const { initialOpen: _o, reloadProfiles: _r, ...data } = ownerSeed()
  return ledgerItems({ ...data, now: NOW }).filter((i) => i.providerId === PROFILES)
}
const keysShown = (context: Parameters<typeof contextShows>[1], views: readonly SavedView[] = [], editing?: Pick<SavedView, 'rules'>) =>
  items().filter((i) => contextShows(i, context, views, TODAY, editing)).map((i) => i.key)

describe('the contexts', () => {
  it('Availability: the available and in-use lines; Hide in use leaves the in-use out; All: every line', () => {
    const all = items()
    const shown = keysShown({ kind: 'availability' })
    expect(shown).toEqual(all.filter((i) => bandOf(i.entry) !== 'not').map((i) => i.key))
    expect(shown).not.toContain(profileKey('t3ach'))
    expect(keysShown({ kind: 'availability', hideInUse: true })).toEqual(all.filter((i) => bandOf(i.entry) === 'free').map((i) => i.key))
    expect(keysShown({ kind: 'all' })).toEqual(all.map((i) => i.key))
  })

  it('a saved view: the lines all its rules hold for; a view no longer saved shows every line', () => {
    const view: SavedView = { id: 'v-1', name: 'Inactive', rules: [{ kind: 'active', is: false }] }
    expect(keysShown({ kind: 'view', viewId: 'v-1' }, [view])).toEqual([profileKey('t3ach')])
    expect(contextView({ kind: 'view', viewId: 'v-1' }, [view])).toBe(view)
    expect(keysShown({ kind: 'view', viewId: 'v-gone' }, [view])).toEqual(items().map((i) => i.key))
  })

  it('the rules being built show as they are built, whatever the context', () => {
    expect(keysShown({ kind: 'availability' }, [], { rules: [{ kind: 'active', is: false }] })).toEqual([profileKey('t3ach')])
  })

  it('a provider context (a beta.31 tile press, still saved) keeps only the cards of that provider', () => {
    expect(keysShown({ kind: 'all', providerId: PROFILES })).toEqual(items().map((i) => i.key))
    expect(keysShown({ kind: 'all', providerId: 'opencode' as never })).toEqual([])
  })
})

describe('a throwaway\'s days left on its line', () => {
  const mark = (until: string | undefined, throwaway = true) => throwawayMark({ throwaway, throwawayUntil: until }, TODAY)

  it(`shows from ${THROWAWAY_SHOWN_DAYS} days out, red from ${THROWAWAY_RED_DAYS}; the day itself says Last day, a passed one Free plan`, () => {
    expect(mark('2026-12-11')).toBeNull()
    expect(mark('2026-12-10')).toEqual({ text: '7d left', title: '7 days until it drops to the free plan', red: false })
    expect(mark('2026-12-05')).toMatchObject({ text: '2d left', red: false })
    expect(mark('2026-12-04')).toEqual({ text: '1d left', title: '1 day until it drops to the free plan', red: true })
    expect(mark('2026-12-03')).toEqual({ text: 'Last day', title: 'It drops to the free plan at midnight', red: true })
    expect(mark('2026-12-02')).toMatchObject({ text: 'Free plan', red: true })
  })

  it('nothing with no day entered, or for an account that is not a throwaway', () => {
    expect(mark(undefined)).toBeNull()
    expect(mark('2026-12-04', false)).toBeNull()
  })
})

describe('the add mode\'s defaults', () => {
  it('the first colour no account uses, else the first; a view id the settings accept', () => {
    expect(firstUnusedColour(new Set())).toBe(IDENTITY_COLOR_KEYS[0])
    expect(firstUnusedColour(new Set(IDENTITY_COLOR_KEYS.slice(0, 3)))).toBe(IDENTITY_COLOR_KEYS[3])
    expect(firstUnusedColour(new Set(IDENTITY_COLOR_KEYS))).toBe(IDENTITY_COLOR_KEYS[0])
    const id = newViewId()
    expect(id).toMatch(/^v-[0-9a-f]{16}$/)
    expect(ACCOUNT_VIEW_ID_RE.test(id)).toBe(true)
    expect(newViewId()).not.toBe(id)
  })
})
