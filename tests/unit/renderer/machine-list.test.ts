/**
 * The Machines page's list of other machines (2.1.3-beta.23,
 * aicc_planning#464; the approved mockup "machines-464" v3's toolbar): the
 * words of when a machine was last seen, how the list filters (name or
 * address, kind, status) and sorts (last seen by default, name, kind), what
 * its count says, and the one line a card's accounts fold to.
 *
 * PURE: machineList.ts. Times and dates are compared with the locale's own
 * words for them, so nothing here depends on this computer's settings.
 */
import { describe, it, expect } from 'vitest'
import {
  accountMark, accountsSummary, familyOf, filtering, listCountText, matchesFilter, NO_FILTER, seenText, shortAddress, sortMachines,
  type ListedMachine,
} from '../../../src/renderer/utils/machineList'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
// A fixed noon, so "today" and "yesterday" are the calendar's whatever the zone.
const NOW = new Date(2026, 10, 30, 12, 0, 0).getTime()
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const date = (t: number, year = false) => new Date(t).toLocaleDateString([], year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })

describe('when a machine was last seen', () => {
  it('just now within two minutes, the time today, yesterday, days ago within a week, then the date', () => {
    expect(seenText(NOW, NOW)).toBe('just now')
    expect(seenText(NOW - 90_000, NOW)).toBe('just now')
    expect(seenText(NOW - 2 * MIN, NOW)).toBe(time(NOW - 2 * MIN))
    expect(seenText(NOW - 3 * HOUR, NOW)).toBe(time(NOW - 3 * HOUR))
    expect(seenText(NOW - DAY, NOW)).toBe('yesterday')
    expect(seenText(NOW - 3 * DAY, NOW)).toBe('3 days ago')
    expect(seenText(NOW - 6 * DAY, NOW)).toBe('6 days ago')
    expect(seenText(NOW - 16 * DAY, NOW)).toBe(date(NOW - 16 * DAY))
  })

  it('a day before midnight is yesterday, not hours ago', () => {
    const justAfterMidnight = new Date(2026, 10, 30, 0, 30).getTime()
    expect(seenText(justAfterMidnight - 2 * HOUR, justAfterMidnight)).toBe('yesterday')
  })

  it('another year names its year; a time that is not one reads as unknown', () => {
    const lastYear = new Date(2025, 10, 14, 9, 0).getTime()
    expect(seenText(lastYear, NOW)).toBe(date(lastYear, true))
    expect(seenText(Number.NaN, NOW)).toBe('at an unknown time')
    expect(seenText(0, NOW)).toBe('at an unknown time')
  })
})

const machine = (over: Partial<ListedMachine> & Pick<ListedMachine, 'key'>): ListedMachine => ({
  name: over.key, address: `dev@${over.key}.lan:22`, kind: 'linux', os: 'Linux', status: 'ok', ...over,
})
const LIST: ListedMachine[] = [
  machine({ key: 'build-box', kind: 'rocky', os: 'Rocky Linux 9.5', lastSeen: NOW }),
  machine({ key: 'studio-mac', kind: 'macos', os: 'macOS 15.1', lastSeen: NOW - 1000 }),
  machine({ key: 'garage-pi', kind: 'pi', os: 'Raspberry Pi OS 12', address: 'pi@192.0.2.33:22', lastSeen: NOW - HOUR }),
  machine({ key: 'attic-server', kind: 'ubuntu', os: 'Ubuntu 24.04', status: 'down', lastSeen: NOW - 3 * DAY }),
  machine({ key: 'old-tower', kind: 'debian', os: 'Debian 11', status: 'down' }),
  machine({ key: 'render-node', kind: 'unknown', os: '', status: 'new', address: 'dev@198.51.100.7:22' }),
  machine({ key: 'win-box', kind: 'windows', os: 'Windows', lastSeen: NOW - 2 * HOUR }),
]
const keys = (l: ListedMachine[]) => l.map((m) => m.key)

describe('the sort', () => {
  it('Last seen: the most recent first, one never seen after every seen one, the machine being added last', () => {
    expect(keys(sortMachines(LIST, 'seen'))).toEqual(['build-box', 'studio-mac', 'garage-pi', 'win-box', 'attic-server', 'old-tower', 'render-node'])
  })

  it('Name: by name, numbers as numbers, any case; the machine being added still last', () => {
    expect(keys(sortMachines(LIST, 'name'))).toEqual(['attic-server', 'build-box', 'garage-pi', 'old-tower', 'studio-mac', 'win-box', 'render-node'])
    const named = [machine({ key: 'b', name: 'box 10' }), machine({ key: 'a', name: 'Box 9' })]
    expect(keys(sortMachines(named, 'name'))).toEqual(['a', 'b'])
  })

  it('Kind: Windows, macOS, Linux, Raspberry Pi, in the Kind filter\'s order, then by system, then by name', () => {
    expect(keys(sortMachines(LIST, 'kind'))).toEqual(['win-box', 'studio-mac', 'old-tower', 'build-box', 'attic-server', 'garage-pi', 'render-node'])
  })

  it('leaves the list it was given as it was', () => {
    const before = keys(LIST)
    sortMachines(LIST, 'name')
    expect(keys(LIST)).toEqual(before)
  })
})

describe('the filters', () => {
  const only = (f: Partial<typeof NO_FILTER>) => keys(LIST.filter((m) => matchesFilter(m, { ...NO_FILTER, ...f })))

  it('none set: every card, and Clear is not offered', () => {
    expect(only({})).toEqual(keys(LIST))
    expect(filtering(NO_FILTER)).toBe(false)
    expect(filtering({ ...NO_FILTER, text: '   ' })).toBe(false)
  })

  it('the search finds a name or an address, in any case', () => {
    expect(only({ text: 'PI' })).toEqual(['garage-pi'])
    expect(only({ text: '192.0.2.33' })).toEqual(['garage-pi'])
    expect(only({ text: ' DEV@198.51.100.7 ' })).toEqual(['render-node'])
    // An address written in capitals is found in any case too (the name here does not match).
    expect(matchesFilter(machine({ key: 'x', address: 'dev@Box.LAN:22' }), { ...NO_FILTER, text: 'box.lan' })).toBe(true)
    expect(only({ text: 'nothing like it' })).toEqual([])
    expect(filtering({ ...NO_FILTER, text: 'x' })).toBe(true)
  })

  it('Kind: Linux is every distribution, a Raspberry Pi is its own, macOS and Windows theirs; a machine not known yet is in none', () => {
    expect(only({ family: 'linux' })).toEqual(['build-box', 'attic-server', 'old-tower'])
    expect(only({ family: 'pi' })).toEqual(['garage-pi'])
    expect(only({ family: 'macos' })).toEqual(['studio-mac'])
    expect(only({ family: 'windows' })).toEqual(['win-box'])
    expect(familyOf('unknown')).toBeNull()
    expect(filtering({ ...NO_FILTER, family: 'pi' })).toBe(true)
  })

  it('Status: reachable, not reachable, not added yet; and the filters together', () => {
    expect(only({ status: 'ok' })).toEqual(['build-box', 'studio-mac', 'garage-pi', 'win-box'])
    expect(only({ status: 'down' })).toEqual(['attic-server', 'old-tower'])
    expect(only({ status: 'new' })).toEqual(['render-node'])
    expect(only({ status: 'down', family: 'linux', text: 'attic' })).toEqual(['attic-server'])
    expect(filtering({ ...NO_FILTER, status: 'down' })).toBe(true)
  })
})

// Planning #518 (section 6): the count joins the section's title ("Other
// machines 3"), and reads "3 of 12" while a filter hides some.
describe('the count', () => {
  it('every card, or how many of them show', () => {
    expect(listCountText(12, 12)).toBe('12')
    expect(listCountText(1, 1)).toBe('1')
    expect(listCountText(3, 12)).toBe('3 of 12')
    expect(listCountText(0, 12)).toBe('0 of 12')
  })
})

describe('a card\'s address', () => {
  it('user@host, with its port only when it is not 22', () => {
    expect(shortAddress('dev@192.0.2.10:22')).toBe('dev@192.0.2.10')
    expect(shortAddress('dev@192.0.2.10:2222')).toBe('dev@192.0.2.10:2222')
  })
})

describe('the one line a card\'s accounts fold to', () => {
  const read = (ok = true): HostMachineAccounts => ({ did: 'd'.repeat(32), readAt: 1, ok, own: null, accounts: [], others: [] })

  it('as the mockup words it', () => {
    expect(accountsSummary([{ name: 'Work', mark: 'in' }, { name: 'Personal', mark: 'out' }])).toBe('Work signed in, Personal not')
    expect(accountsSummary([{ name: 'Personal', mark: 'in' }, { name: 'Work', mark: 'out' }])).toBe('Personal signed in, Work not')
    expect(accountsSummary([{ name: 'Work', mark: 'in' }, { name: 'Personal', mark: 'in' }])).toBe('Work and Personal signed in')
    expect(accountsSummary([{ name: 'Work', mark: 'out' }, { name: 'Personal', mark: 'out' }])).toBe('No account signed in')
    expect(accountsSummary([{ name: 'Work', mark: 'unknown' }, { name: 'Personal', mark: 'unknown' }])).toBe('Accounts unknown')
  })

  it('three or more names, one not read while others were, and none at all', () => {
    expect(accountsSummary([{ name: 'A', mark: 'in' }, { name: 'B', mark: 'in' }, { name: 'C', mark: 'in' }])).toBe('A, B and C signed in')
    expect(accountsSummary([{ name: 'A', mark: 'in' }, { name: 'B', mark: 'out' }, { name: 'C', mark: 'unknown' }])).toBe('A signed in, B not, C not read yet')
    expect(accountsSummary([{ name: 'B', mark: 'out' }, { name: 'C', mark: 'unknown' }])).toBe('B not signed in, C not read yet')
    expect(accountsSummary([])).toBe('Accounts unknown')
  })

  it('each sign-in state as the line counts it', () => {
    expect(accountMark({ state: 'signed-in-here' }, read())).toBe('in')
    expect(accountMark({ state: 'machine-own' }, read())).toBe('in')
    expect(accountMark({ state: 'not-signed-in' }, read())).toBe('out')
    expect(accountMark({ state: 'someone-else' }, read())).toBe('out')
    expect(accountMark({ state: 'not-read' }, read())).toBe('unknown')
    // Recheck of the fixes: the state alone decides, as the row does. A
    // folder the app on another computer made changes nothing here: not
    // signed in reads out, and the machine's own sign-in as the account
    // reads in (its row says Signed in, with Sign out).
    const elsewhere = { ...read(), elsewhere: ['p1'] }
    expect(accountMark({ state: 'not-signed-in' }, elsewhere)).toBe('out')
    expect(accountMark({ state: 'machine-own' }, elsewhere)).toBe('in')
    // The machine's accounts were not read, or not this run.
    expect(accountMark({ state: 'signed-in-here' }, read(false))).toBe('unknown')
    expect(accountMark({ state: 'signed-in-here' }, undefined)).toBe('unknown')
    expect(accountMark(undefined, read())).toBe('unknown')
  })
})
