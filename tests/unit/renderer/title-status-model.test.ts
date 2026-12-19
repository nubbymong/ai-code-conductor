/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the model of the fold, pure
 * (lib/titleStatus.ts): which groups are on the bar, where each part is (the bar or the fly-out, never both), what the
 * Statuses button's dot says, and what the live region says once. Groups are DATA (an id, a label, whether it is on, its
 * parts), so the model knows no group by name: these tests use made-up ids ('aicc', 'one', 'two').
 *
 * Mutants this must catch: a pin read from the wrong key; '*' not the default; a group that is off drawn on the bar;
 * a part drawn in both places or in none; the dot counting a part that is out on the bar (it would say the news twice) or
 * clearing a state that is only in the fly-out; a machine without a tab counted; an incident said again on every render,
 * or never again after it has cleared.
 */
import { describe, it, expect } from 'vitest'
import {
  announcementsOf, buttonTitle, dotOf, groupOnBar, insideParts, isPinned, newAnnouncements, partOnBar,
  type StatusGroup, type StatusPart,
} from '../../../src/renderer/lib/titleStatus'

const part = (id: string, over: Partial<StatusPart> = {}): StatusPart => ({ id, tone: 'ok', news: false, word: null, ...over })
const group = (id: string, parts: StatusPart[], over: Partial<StatusGroup> = {}): StatusGroup => ({ id, label: id.toUpperCase(), on: true, parts, ...over })

describe('a pin: per group, with a default for the rest', () => {
  it('is hidden when nothing says otherwise', () => {
    expect(isPinned(undefined, 'one')).toBe(false)
    expect(isPinned({}, 'one')).toBe(false)
  })

  it("'*' is the default for a group that has no pin of its own", () => {
    expect(isPinned({ '*': true }, 'one')).toBe(true)
    expect(isPinned({ '*': false }, 'one')).toBe(false)
  })

  it("a group's own pin wins over '*', both ways", () => {
    expect(isPinned({ '*': true, one: false }, 'one')).toBe(false)
    expect(isPinned({ '*': true, one: false }, 'two')).toBe(true)
    expect(isPinned({ '*': false, one: true }, 'one')).toBe(true)
    expect(isPinned({ '*': false, one: true }, 'two')).toBe(false)
  })
})

describe('which groups are on the bar', () => {
  const groups = [group('aicc', [part('a1')]), group('one', [part('o1'), part('o2', { news: true, tone: 'down', word: 'Down' })]), group('two', [part('t1')])]

  it('a pinned group is, and a group with a part that is news is, and the others are not', () => {
    const pins = { '*': false, aicc: true }
    expect(groups.filter((g) => groupOnBar(g, pins)).map((g) => g.id)).toEqual(['aicc', 'one'])
  })

  it('nothing pinned and nothing news: no group on the bar, the fold alone', () => {
    const quiet = groups.map((g) => ({ ...g, parts: g.parts.map((p) => ({ ...p, news: false })) }))
    expect(quiet.filter((g) => groupOnBar(g, { '*': false }))).toEqual([])
  })

  it('a group that is off (its provider is) is never on the bar, pinned or not, news or not', () => {
    const off = group('one', [part('o1', { news: true, tone: 'down', word: 'Down' })], { on: false })
    expect(groupOnBar(off, { '*': true })).toBe(false)
    expect(groupOnBar(off, { '*': false })).toBe(false)
  })
})

describe('each part is in ONE place, the bar or the fly-out', () => {
  const cases: [string, boolean, boolean][] = [
    ['pinned, no news', true, false],
    ['pinned, news', true, true],
    ['not pinned, news', false, true],
    ['not pinned, no news', false, false],
  ]
  it.each(cases)('%s', (_name, pinned, news) => {
    const p = part('one-part', { news, tone: news ? 'down' : 'ok', word: news ? 'Down' : null })
    const g = group('one', [p, part('other')])
    const pins = { '*': false, one: pinned }
    const onBar = partOnBar(g, p, pins)
    const inside = insideParts([g], pins).some((x) => x.id === 'one-part')
    expect(onBar).toBe(pinned || news)
    expect(inside).toBe(!onBar)
  })

  it('a part of a group that is off is in neither', () => {
    const g = group('one', [part('o1')], { on: false })
    expect(insideParts([g], { '*': false })).toEqual([])
    expect(insideParts([g], { '*': true })).toEqual([])
  })
})

describe("the Statuses button's dot: the worst state that is still inside", () => {
  it('is green when everything is well, and says no word', () => {
    const groups = [group('aicc', [part('a1'), part('a2')]), group('one', [part('o1')])]
    expect(dotOf(groups, { '*': false })).toEqual({ tone: 'ok', word: null })
    expect(buttonTitle(dotOf(groups, { '*': false }))).toBe('Statuses')
  })

  it('takes the worst part inside: down over warn over wait', () => {
    const groups = [group('aicc', [part('a1', { tone: 'wait', word: 'checking' }), part('a2', { tone: 'warn', word: '2 warnings' })]), group('one', [part('o1', { tone: 'down', word: '1 breaking' })])]
    expect(dotOf(groups, { '*': false })).toEqual({ tone: 'down', word: '1 breaking' })
    expect(buttonTitle(dotOf(groups, { '*': false }))).toBe('Statuses: 1 breaking')
    expect(dotOf(groups.slice(0, 1), { '*': false })).toEqual({ tone: 'warn', word: '2 warnings' })
  })

  it('does not count a part that is out on the bar: it is said there, not twice', () => {
    const groups = [group('aicc', [part('a1', { tone: 'down', word: 'Down', news: true })])]
    expect(dotOf(groups, { '*': false })).toEqual({ tone: 'ok', word: null })
  })

  it('does not count a pinned group: its parts are on the bar', () => {
    const groups = [group('aicc', [part('a1', { tone: 'warn', word: 'Slow' })]), group('one', [part('o1', { tone: 'warn', word: 'Degraded' })])]
    expect(dotOf(groups, { '*': false, aicc: true })).toEqual({ tone: 'warn', word: 'Degraded' })
    expect(dotOf(groups, { '*': true })).toEqual({ tone: 'ok', word: null })
  })

  it('keeps a state that is not news, as red as it is: a breaking finding already seen has gone back, and the dot carries it', () => {
    const seen = group('aicc', [part('watch', { tone: 'down', word: '1 breaking', news: false })])
    expect(dotOf([seen], { '*': false })).toEqual({ tone: 'down', word: '1 breaking' })
    const fresh = group('aicc', [part('watch', { tone: 'down', word: '1 breaking', news: true })])
    expect(dotOf([fresh], { '*': false })).toEqual({ tone: 'ok', word: null })
  })

  it('leaves out a machine without a tab: its part does not exist, so the dot stays green', () => {
    // The model is handed only the machine parts of machines with a tab open there (lib/linkRetry.ts machinePartsOf).
    const groups = [group('aicc', [part('services')])]
    expect(dotOf(groups, { '*': false })).toEqual({ tone: 'ok', word: null })
  })

  it('does not count a part that is switched off, and a group that is off adds nothing', () => {
    const groups = [group('aicc', [part('watch', { tone: 'off' })]), group('one', [part('o1', { tone: 'down', word: 'Down' })], { on: false })]
    expect(dotOf(groups, { '*': false })).toEqual({ tone: 'ok', word: null })
  })
})

describe('the live region says each incident once', () => {
  const news = (id: string, say: string, over: Partial<StatusPart> = {}) => part(id, { news: true, tone: 'down', word: 'Down', say, ...over })

  it('lists the parts that are news, of the groups that are on, with what to say', () => {
    const groups = [group('aicc', [news('services', 'Services Down'), part('quiet')]), group('one', [news('o1', 'ONE Outage')], { on: false })]
    expect(announcementsOf(groups)).toEqual([{ key: 'services|Down', say: 'Services Down' }])
  })

  it('says an incident when it starts, and not again on a later read of it', () => {
    const now = [{ key: 'services|Down', say: 'Services Down' }]
    const first = newAnnouncements(new Set(), now)
    expect(first.say).toEqual(now)
    const again = newAnnouncements(first.spoken, now)
    expect(again.say).toEqual([])
  })

  it('says each of two incidents once, and a new one when it comes', () => {
    const a = { key: 'machine|Unreachable', say: 'build-box Unreachable' }
    const b = { key: 'services|Down', say: 'Services Down' }
    const first = newAnnouncements(new Set(), [a])
    expect(first.say).toEqual([a])
    const second = newAnnouncements(first.spoken, [a, b])
    expect(second.say).toEqual([b])
    expect(newAnnouncements(second.spoken, [a, b]).say).toEqual([])
  })

  it('says it again when it has cleared and comes back: that is a new incident', () => {
    const a = { key: 'services|Down', say: 'Services Down' }
    const first = newAnnouncements(new Set(), [a])
    const cleared = newAnnouncements(first.spoken, [])
    expect(cleared.say).toEqual([])
    expect(newAnnouncements(cleared.spoken, [a]).say).toEqual([a])
  })

  it('a part that is news without words is not said', () => {
    expect(announcementsOf([group('aicc', [part('x', { news: true, tone: 'down', word: 'Down' })])])).toEqual([])
  })
})
