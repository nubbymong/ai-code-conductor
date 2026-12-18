// The words and times of the Logs list (LOGS40, PR 1): what a day, a group, an age
// and a count are called, and where a match's marked words are. Pure functions: a
// fixed "now" (noon on Wednesday 16 December 2026, local time) and made-up folders.
import { describe, it, expect } from 'vitest'
import {
  ageOf, CLOCK_TICK_MS, countOf, dayName, FIRST_ROWS, groupLabel, hoursOf, isFresh, LIST_REFRESH_MS, monthName, MORE_ROWS, pathTail, projectName, projectWords, RECENT_DAYS, SEARCH_LIMIT, shortDate, splitMarks, timeOf,
} from '../../../../src/renderer/components/logs/list-words'
import { SNIPPET_MARK_CLOSE as C, SNIPPET_MARK_OPEN as O } from '../../../../src/shared/logs-conversations'

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min, 0).getTime()
const group = (over: Record<string, unknown>) => ({ key: '', name: null, count: 1, live: 0, lastTs: NOW, ...over }) as never

describe('the numbers the list keeps', () => {
  it('the first screen of a group is five rows, a More is fifty, a week is fresh, a push is waited on for two seconds', () => {
    expect(FIRST_ROWS).toBe(5)
    expect(MORE_ROWS).toBe(50)
    expect(MORE_ROWS).toBeLessThanOrEqual(200)
    expect(RECENT_DAYS).toBe(7)
    expect(LIST_REFRESH_MS).toBe(2000)
    expect(CLOCK_TICK_MS).toBe(60_000)
    expect(SEARCH_LIMIT).toBe(100)
  })
})

describe('monthName', () => {
  it('the month in full, with the year only for another year; a key that is not a month is given back', () => {
    expect(monthName('2026-11', NOW)).toBe('November')
    expect(monthName('2026-12', NOW)).toBe('December')
    expect(monthName('2025-12', NOW)).toBe('December 2025')
    expect(monthName('2026-13', NOW)).toBe('2026-13')
    expect(monthName('2026-12-01', NOW)).toBe('2026-12-01')
    expect(monthName('live', NOW)).toBe('live')
  })
})

describe('dayName', () => {
  it('Today and Yesterday, then the weekday, the day and the month; the year only for another year', () => {
    expect(dayName('2026-12-16', NOW)).toBe('Today')
    expect(dayName('2026-12-15', NOW)).toBe('Yesterday')
    expect(dayName('2026-12-14', NOW)).toBe('Mon 14 Dec')
    expect(dayName('2026-01-02', NOW)).toBe('Fri 2 Jan')
    expect(dayName('2025-12-14', NOW)).toBe('Sun 14 Dec 2025')
  })

  it('names a day by the clock on the wall, not by 24-hour distance: just after midnight, the day before is still Yesterday', () => {
    const justAfterMidnight = at(2026, 12, 16, 0, 5)
    expect(dayName('2026-12-15', justAfterMidnight)).toBe('Yesterday')
    expect(dayName('2026-12-14', justAfterMidnight)).toBe('Mon 14 Dec')
  })

  it('a key that is not a day is given back as it is', () => {
    expect(dayName('live', NOW)).toBe('live')
  })
})

describe('time words', () => {
  it('timeOf: two digits of hour and of minute', () => {
    expect(timeOf(at(2026, 12, 16, 9, 5))).toBe('09:05')
    expect(timeOf(at(2026, 12, 16, 23, 59))).toBe('23:59')
  })

  it('shortDate: the day and the month', () => {
    expect(shortDate(at(2026, 12, 4))).toBe('4 Dec')
    expect(shortDate(at(2026, 1, 21))).toBe('21 Jan')
  })

  it('ageOf: now under a minute, then minutes, hours and days', () => {
    expect(ageOf(NOW - 30_000, NOW)).toBe('now')
    expect(ageOf(NOW + 5_000, NOW)).toBe('now')
    expect(ageOf(NOW - 3 * 60_000, NOW)).toBe('3 min')
    expect(ageOf(NOW - 59 * 60_000, NOW)).toBe('59 min')
    expect(ageOf(NOW - 60 * 60_000, NOW)).toBe('1 h')
    expect(ageOf(NOW - 23 * 3_600_000, NOW)).toBe('23 h')
    expect(ageOf(NOW - 26 * 3_600_000, NOW)).toBe('1 d')
  })

  it('isFresh: something in the last seven days', () => {
    expect(isFresh(NOW - 6.9 * 86_400_000, NOW)).toBe(true)
    expect(isFresh(NOW - 7.1 * 86_400_000, NOW)).toBe(false)
    expect(isFresh(NOW, NOW)).toBe(true)
  })
})

describe('projectName', () => {
  it('the last part of a folder, on either kind of path, with or without a closing slash', () => {
    expect(projectName('/work/alpha')).toBe('alpha')
    expect(projectName('/work/alpha/')).toBe('alpha')
    expect(projectName('C:\\work\\alpha')).toBe('alpha')
    expect(projectName('alpha')).toBe('alpha')
  })

  it('no folder, or only a root: nothing to say', () => {
    expect(projectName(null)).toBeNull()
    expect(projectName('')).toBeNull()
    expect(projectName('/')).toBeNull()
  })
})

describe('projectWords', () => {
  it('the folder\'s own name; Home folder for the home folder, as the list\'s group says it; nothing for none', () => {
    expect(projectWords('/work/alpha', false)).toBe('alpha')
    expect(projectWords('/work/alpha', undefined)).toBe('alpha')
    expect(projectWords('/home/someone', true)).toBe('Home folder')
    expect(projectWords(null, false)).toBeNull()
  })
})

describe('hoursOf', () => {
  it('minutes in min, hours in a short h (as the mockup\'s facts row), a tenth under ten, whole above', () => {
    expect(hoursOf(30_000)).toEqual({ n: '<1', word: 'min' })
    expect(hoursOf(42 * 60_000)).toEqual({ n: '42', word: 'min' })
    expect(hoursOf(2.5 * 3_600_000)).toEqual({ n: '2.5', word: 'h' })
    expect(hoursOf(3_600_000)).toEqual({ n: '1', word: 'h' })
    expect(hoursOf(112 * 3_600_000)).toEqual({ n: '112', word: 'h' })
  })
})

describe('pathTail', () => {
  it('a path that fits is as it is', () => {
    expect(pathTail('src/a.ts', 40)).toBe('src/a.ts')
  })
  it('a path too long loses its start: the name and the folders nearest it stay, whole folders only', () => {
    const p = 'src/renderer/components/logs/very/deeply/nested/ConversationParts.tsx'
    const out = pathTail(p, 40)
    expect(out.length).toBeLessThanOrEqual(40)
    expect(out.startsWith('\u2026/')).toBe(true)
    expect(out.endsWith('/nested/ConversationParts.tsx')).toBe(true)
    expect(p.endsWith(out.slice(2))).toBe(true)
  })
  it('a name that alone is too long is cut at its start, so its end (the extension) is read', () => {
    const out = pathTail('dir/' + 'x'.repeat(80) + '.ts', 30)
    expect(out.length).toBeLessThanOrEqual(30)
    expect(out.startsWith('\u2026')).toBe(true)
    expect(out.endsWith('xxx.ts')).toBe(true)
  })
  it('a Windows path is read by its own slashes', () => {
    const out = pathTail('C:\\work\\alpha\\src\\renderer\\components\\ConversationParts.tsx', 36)
    expect(out.length).toBeLessThanOrEqual(36)
    expect(out.endsWith('ConversationParts.tsx')).toBe(true)
  })
})

describe('groupLabel', () => {
  it('Recent: Live for the live tray, then the day; Dates: the day', () => {
    expect(groupLabel('recent', group({ key: 'live' }), NOW)).toBe('Live')
    expect(groupLabel('recent', group({ key: '2026-12-15' }), NOW)).toBe('Yesterday')
    expect(groupLabel('dates', group({ key: '2026-12-14' }), NOW)).toBe('Mon 14 Dec')
  })

  it('Recent ends in Earlier; Dates names a month where it has folded the days of one', () => {
    expect(groupLabel('recent', group({ key: 'earlier' }), NOW)).toBe('Earlier')
    expect(groupLabel('dates', group({ key: '2026-11' }), NOW)).toBe('November')
    expect(groupLabel('dates', group({ key: '2025-06' }), NOW)).toBe('June 2025')
  })

  it('Projects: the folder\'s own name, Home folder for the home folder, No project for none', () => {
    expect(groupLabel('projects', group({ key: 'a', name: '/work/alpha' }), NOW)).toBe('alpha')
    expect(groupLabel('projects', group({ key: 'h', name: '/home/someone', isHome: true }), NOW)).toBe('Home folder')
    expect(groupLabel('projects', group({ key: '', name: null }), NOW)).toBe('No project')
  })

  it('Machines: This computer for the one this is, else the machine\'s name', () => {
    expect(groupLabel('machines', group({ key: '' }), NOW)).toBe('This computer')
    expect(groupLabel('machines', group({ key: 'pi', name: 'pi' }), NOW)).toBe('pi')
  })

  it('Accounts: the account\'s own name where it has one, else the address; No account for none', () => {
    expect(groupLabel('accounts', group({ key: 'dev@example.test', name: 'dev@example.test' }), NOW)).toBe('dev@example.test')
    expect(groupLabel('accounts', group({ key: 'dev@example.test', name: 'dev@example.test' }), NOW, (e) => (e === 'dev@example.test' ? 'Work' : null))).toBe('Work')
    expect(groupLabel('accounts', group({ key: '', name: null }), NOW)).toBe('No account')
  })
})

describe('splitMarks', () => {
  it('cuts a match\'s line at the words the search marked', () => {
    expect(splitMarks(`a ${O}needle${C} here`)).toEqual([{ text: 'a ', mark: false }, { text: 'needle', mark: true }, { text: ' here', mark: false }])
    expect(splitMarks(`${O}one${C} and ${O}two${C}`)).toEqual([{ text: 'one', mark: true }, { text: ' and ', mark: false }, { text: 'two', mark: true }])
  })

  it('brackets in the text are the text\'s own: they are never a mark, with or without a mark beside them', () => {
    expect(splitMarks('set arr[0] and [config] now')).toEqual([{ text: 'set arr[0] and [config] now', mark: false }])
    expect(splitMarks(`set arr[0] then fix the ${O}needle${C} in [config]`)).toEqual([
      { text: 'set arr[0] then fix the ', mark: false }, { text: 'needle', mark: true }, { text: ' in [config]', mark: false },
    ])
    expect(splitMarks(`${O}[x]${C}`)).toEqual([{ text: '[x]', mark: true }])
  })

  it('a line with nothing marked, a mark left open or an empty pair is plain, and no control character is drawn', () => {
    expect(splitMarks('plain')).toEqual([{ text: 'plain', mark: false }])
    expect(splitMarks(`a ${O}b`)).toEqual([{ text: 'a b', mark: false }])
    expect(splitMarks(`x ${O}${C} y`).filter((p) => p.mark)).toEqual([])
    expect(splitMarks(`x ${O}${C} y`).map((p) => p.text).join('')).toBe('x  y')
    expect(splitMarks('')).toEqual([])
  })
})

describe('countOf', () => {
  it('the number with its thousands apart, and the noun in the singular for one', () => {
    expect(countOf(1, 'conversation')).toBe('1 conversation')
    expect(countOf(0, 'conversation')).toBe('0 conversations')
    expect(countOf(2493, 'conversation')).toBe('2,493 conversations')
    expect(countOf(1, 'prompt')).toBe('1 prompt')
    expect(countOf(184, 'prompt')).toBe('184 prompts')
  })
})
