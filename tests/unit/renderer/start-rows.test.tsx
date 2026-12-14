// The Start session dialog's rows and its Account menu, as pure functions
// (components/switch-account/startRows.tsx): one row for each account a
// start may pick, from its Switch account row, in Switch account's two
// groups; and the menu's entries. Every name is made up.
import { describe, it, expect, vi } from 'vitest'
import type { SwitchRow } from '../../../src/renderer/components/switch-account/model'
import { startGroups, startMenu, type StartRow } from '../../../src/renderer/components/switch-account/startRows'
import { NOT_READ } from '../../../src/renderer/components/accounts/words'

/** A Switch account row: signed in here, not in use, no figure. */
function row(id: string, name: string, over: Partial<SwitchRow> = {}): SwitchRow {
  return {
    key: `claude:${id}`, id, providerId: 'claude', source: 'profile', name, role: null, colourKey: 'mauve',
    used: null, approx: false, band: 'none', usedTitle: 'Waiting', hours: null, hoursTitle: '',
    signInProblem: null, current: false, inUse: false, ready: true, action: 'switch', order: 0, ...over,
  }
}
const week = (used: number, hours: number, band: SwitchRow['band']): Partial<SwitchRow> => ({ used, band, usedTitle: `Weekly ${used}% used`, hours, hoursTitle: 'Resets Tue 14:00' })
const accounts = (...rows: SwitchRow[]) => rows.map((r) => ({ id: r.id, label: `${r.name} (label)` }))
/** Each group as its id and its rows' names. */
const names = (groups: ReturnType<typeof startGroups>) => groups.map((g) => `${g.id}: ${g.rows.map((r) => r.name).join(', ')}`)

describe('startGroups: the rows of the accounts a start may pick', () => {
  it('in Switch account\'s groups and order: Not in use, then In use, each least used of its week first, no share last', () => {
    const a = row('a', 'Alpha', { ...week(60, 10, 'amber'), order: 0 })
    const b = row('b', 'Bravo', { ...week(5, 90, 'green'), order: 1 })
    const c = row('c', 'Charlie', { order: 2 })
    const d = row('d', 'Delta', { ...week(30, 40, 'green'), inUse: true, order: 3 })
    expect(names(startGroups(accounts(a, b, c, d), [a, b, c, d]))).toEqual(['free: Bravo, Alpha, Charlie', 'used: Delta'])
    // None in use: one group.
    expect(names(startGroups(accounts(a, b, c), [a, b, c]))).toEqual(['free: Bravo, Alpha, Charlie'])
  })

  it('a row takes only what a row draws from its Switch account row', () => {
    const a = row('a', 'Alpha', { ...week(20, 30, 'green'), role: 'Primary', colourKey: 'rose', approx: true, inUse: true, current: true, reason: 'why', signInProblem: { kind: 'duplicate' } as never })
    const [g] = startGroups(accounts(a), [a])
    expect(g.rows[0]).toEqual({
      key: 'claude:a', id: 'a', name: 'Alpha', role: 'Primary', colourKey: 'rose',
      used: 20, approx: true, band: 'green', usedTitle: 'Weekly 20% used', hours: 30, hoursTitle: 'Resets Tue 14:00', inUse: true, state: null,
    } satisfies StartRow)
  })

  it('an account not signed in here keeps its row, with Switch account\'s word for it where the share is', () => {
    const rows = [row('a', 'Alpha', { ready: false, action: 'sign-in' }), row('b', 'Bravo', { ready: false, action: 'signing-in', order: 1 }), row('c', 'Charlie', { ready: false, action: 'open', reason: NOT_READ, order: 2 }), row('d', 'Delta', { ready: false, action: 'none', reason: 'Inactive', order: 3 })]
    const [g] = startGroups(accounts(...rows), rows)
    expect(g.rows.map((r) => [r.name, r.state])).toEqual([['Alpha', 'Sign in'], ['Bravo', 'Signing in'], ['Charlie', null], ['Delta', null]])
  })

  it('never fewer accounts than the start may pick: one the list has no row for is drawn by its name alone, with no figure; one it may not pick is left out', () => {
    const a = row('a', 'Alpha', week(50, 5, 'amber'))
    const parked = row('p', 'Parked', week(1, 1, 'green'))
    const groups = startGroups([{ id: 'a', label: 'Alpha' }, { id: 'n', label: 'New one' }], [a, parked])
    expect(names(groups)).toEqual(['free: Alpha, New one'])
    expect(groups[0].rows[1]).toEqual({ key: 'claude:n', id: 'n', name: 'New one', role: null, colourKey: null, used: null, approx: false, band: 'none', usedTitle: NOT_READ, hours: null, hoursTitle: '', inUse: false, state: null })
    // With no list at all (no tab to read it for), every account by its name alone, in the order given.
    expect(names(startGroups([{ id: 'x', label: 'Xray' }, { id: 'y', label: 'Yankee' }], null))).toEqual(['free: Xray, Yankee'])
  })

  it('an account by its name alone comes after every listed row it ties with, whatever order the list gave its own rows', () => {
    // A listed row's own order can run past the list's size (the list's
    // place for an account its page has no line for): no share, no hours.
    const late = row('l', 'Late', { order: 7 })
    expect(names(startGroups([{ id: 'n', label: 'New one' }, { id: 'l', label: 'Late' }], [late]))).toEqual(['free: Late, New one'])
    const first = row('f', 'First', { order: 0 })
    expect(names(startGroups([{ id: 'n', label: 'New one' }, { id: 'm', label: 'Mute' }, { id: 'f', label: 'First' }, { id: 'l', label: 'Late' }], [first, late]))).toEqual(['free: First, Late, New one, Mute'])
  })

  it('an account by its name alone takes the colour the stores hold for it; a listed one keeps its row\'s', () => {
    const a = row('a', 'Alpha', { ...week(50, 5, 'amber'), colourKey: 'rose' })
    const groups = startGroups([{ id: 'a', label: 'Alpha', colourKey: 'indigo' }, { id: 'n', label: 'New one', colourKey: 'violet' }, { id: 'm', label: 'Mute' }], [a])
    expect(groups[0].rows.map((r) => `${r.name} ${r.colourKey}`)).toEqual(['Alpha rose', 'New one violet', 'Mute null'])
  })
})

describe('startMenu: the Account menu (41)', () => {
  const a = row('a', 'Alpha', week(60, 10, 'amber'))
  const b = row('b', 'Bravo', { ...week(5, 90, 'green'), order: 1 })
  const d = row('d', 'Delta', { ...week(30, 40, 'green'), inUse: true, order: 2 })
  const groups = startGroups(accounts(a, b, d), [a, b, d])

  it('a label per group, then its rows; one tick, on the selection', () => {
    const items = startMenu(groups, 'd', { pick: () => {}, colourOf: () => 'red' })
    expect(items.map((e) => (e.kind === 'label' ? `[${e.label}]` : `${'label' in e ? e.label : ''}${'tick' in e && e.tick ? ' · on' : ''}`))).toEqual(['[Not in use]', 'Bravo', 'Alpha', '[In use]', 'Delta · on'])
    // Every row is a tick-able item, so the part draws each as menuitemradio.
    expect(items.filter((e) => e.kind !== 'label').every((e) => 'tick' in e && typeof e.tick === 'boolean')).toBe(true)
  })

  it('no tick when the selection is not among them', () => {
    const items = startMenu(groups, 'gone', { pick: () => {}, colourOf: () => 'red' })
    expect(items.filter((e) => 'tick' in e && e.tick)).toEqual([])
  })

  it('a press picks the account, and nothing is refused: no row has a why', () => {
    const pick = vi.fn()
    const rows = [row('s', 'Signed out', { ready: false, action: 'sign-in' }), row('n', 'Nothing to offer', { ready: false, action: 'none', reason: 'Inactive', order: 1 })]
    const items = startMenu(startGroups(accounts(...rows), rows), 's', { pick, colourOf: () => 'red' })
    for (const e of items) {
      if (e.kind === 'label') continue
      expect('why' in e ? e.why : undefined, 'label' in e ? e.label : '').toBeUndefined()
      ;(e as { run: () => void }).run()
    }
    expect(pick.mock.calls).toEqual([['s'], ['n']])
  })
})
