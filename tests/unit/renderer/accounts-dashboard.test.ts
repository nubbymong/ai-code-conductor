// The Accounts dashboard's pure rules (2.1.3-beta.31,
// nubbymong/aicc_planning#534, plan 3.1): which lines a context shows, what
// an overview tile counts, the tile's column width, a throwaway's days-left
// mark, the spark's seven days and its one fixed scale, and the add mode's
// first colour. PURE: the page's own functions over the owner's seed.
import { describe, it, expect } from 'vitest'
import { ledgerItems } from '../../../src/renderer/components/accounts/ledger'
import { availableWords, contextShows, contextView, firstUnusedColour, newViewId, throwawayMark, tileSlot, tileStats } from '../../../src/renderer/components/accounts/dashboard'
import { dayBefore, sparkDays, sparkShare } from '../../../src/renderer/components/accounts/Spark'
import { SPARK_FULL_RISE, THROWAWAY_RED_DAYS, THROWAWAY_SHOWN_DAYS, TILE_COLUMN_MAX_PX, TILE_SLOT_MAX_PX, TILE_SLOT_MIN_PX } from '../../../src/renderer/components/accounts/layout'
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

  it('a pressed tile keeps its provider\'s lines only', () => {
    expect(keysShown({ kind: 'all', providerId: PROFILES })).toEqual(items().map((i) => i.key))
    expect(keysShown({ kind: 'all', providerId: 'opencode' as never })).toEqual([])
  })
})

describe('an overview tile', () => {
  it('counts its Available accounts, and draws a column per account as tall as its week left', () => {
    const all = items()
    const tile = tileStats(all, PROFILES)
    expect(tile.available).toBe(all.filter((i) => bandOf(i.entry) === 'free').length)
    expect(tile.columns.map((c) => c.key)).toEqual(all.map((i) => i.key))
    const research = tile.columns.find((c) => c.key === profileKey('res3arch'))!
    expect(research.left).toBe(97)
    expect(availableWords(tile.available)).toBe(`${tile.available} available now`)
  })

  it('one slot for every tile: as wide as fits the tile with the most accounts, within its bounds; the column half of it', () => {
    expect(tileSlot(1, 360)).toEqual({ slot: TILE_SLOT_MAX_PX, column: TILE_COLUMN_MAX_PX })
    expect(tileSlot(10, 360)).toEqual({ slot: 36, column: 18 })
    expect(tileSlot(100, 360)).toEqual({ slot: TILE_SLOT_MIN_PX, column: TILE_SLOT_MIN_PX / 2 })
    expect(tileSlot(0, 360).slot).toBe(TILE_SLOT_MAX_PX)
  })
})

describe('a throwaway\'s days left on its line', () => {
  const mark = (until: string | undefined, throwaway = true) => throwawayMark({ throwaway, throwawayUntil: until }, TODAY)

  it(`shows from ${THROWAWAY_SHOWN_DAYS} days out, red from ${THROWAWAY_RED_DAYS}; the day itself says Free plan`, () => {
    expect(mark('2026-12-11')).toBeNull()
    expect(mark('2026-12-10')).toEqual({ text: '7d left', title: '7 days until it drops to the free plan', red: false })
    expect(mark('2026-12-05')).toMatchObject({ text: '2d left', red: false })
    expect(mark('2026-12-04')).toEqual({ text: '1d left', title: '1 day until it drops to the free plan', red: true })
    expect(mark('2026-12-03')).toMatchObject({ text: 'Free plan', red: true })
  })

  it('nothing with no day entered, or for an account that is not a throwaway', () => {
    expect(mark(undefined)).toBeNull()
    expect(mark('2026-12-04', false)).toBeNull()
  })
})

describe('the spark', () => {
  it('seven days, oldest to today, across a month\'s end; a kept rise, or none for a day with no reading', () => {
    expect(dayBefore('2026-12-03', 3)).toBe('2026-11-30')
    const days = sparkDays({ days: [{ day: '2026-12-01', rise: 0 }, { day: '2026-12-03', rise: 12 }, { day: '2026-11-20', rise: 5 }] }, TODAY)
    expect(days.map((d) => d.day)).toEqual(['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'])
    expect(days.map((d) => d.rise)).toEqual([null, null, null, null, 0, null, 12])
    expect(sparkDays(undefined, TODAY).every((d) => d.rise === null)).toBe(true)
  })

  it(`one fixed scale: ${SPARK_FULL_RISE}% of the week in a day fills the height, more is drawn full`, () => {
    expect(sparkShare(0)).toBe(0)
    expect(sparkShare(SPARK_FULL_RISE / 2)).toBe(0.5)
    expect(sparkShare(SPARK_FULL_RISE)).toBe(1)
    expect(sparkShare(80)).toBe(1)
    expect(sparkShare(-4)).toBe(0)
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
