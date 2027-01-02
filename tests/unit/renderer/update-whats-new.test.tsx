// @vitest-environment jsdom
// Page 1 of "after an update", against the words of the approved drawing (fixtures/update-drawing-words.json).
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import drawn from './fixtures/update-drawing-words.json'
import { $, all, click, install, mount, text, unmount } from './update-mount'
import { WhatsNewPage } from '../../../src/renderer/setup/WhatsNewPage'
import { fullListFor } from '../../../src/renderer/setup/FullListDialog'
import { APP_WAS, NAME_BROUGHT_IN, oldNameFor, picksFor } from '../../../src/renderer/setup/update-words'
import { changelog } from '../../../src/renderer/changelog'
import { compareVersions } from '../../../src/shared/version-order'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { updateDue, type Road } from '../../../src/renderer/setup/update-due'

const CURRENT = '2.2.0-beta.1'
const open = async (road: Road, seen: string, steps = 2) => {
  install()
  await mount(<WhatsNewPage road={road} seen={seen} current={CURRENT} step={1} steps={steps} onNext={() => {}} />)
}
const picks = () => all('look-whats-new')[0].querySelectorAll('button[data-pick]')
const rows = () => [...picks()].map((b) => [b.querySelector('b')!.textContent, b.querySelector('span')!.textContent])

afterEach(unmount)

describe('page 1', () => {
  it('from a stable release: the new name, five lines in the drawing order, and Continue', async () => {
    await open('stable', '2.1.2')
    expect($('look-old-name')!.textContent).toBe(`${drawn.nameWas} is now`)
    expect(text()).toContain(drawn.sub)
    expect(text()).toContain(drawn.label)
    expect($('look-full-list')!.textContent).toBe(drawn.link)
    const five = drawn.picks.filter((p) => p.id !== 'here').map((p) => [p.title, p.words])
    expect(rows()).toEqual(five)
    expect($('look-main')!.textContent).toBe('Continue')
  })

  it.each([
    ['2.1.3-beta.42', 'from-a-beta'],
    ['2.1.3-beta.43', 'from-one-back'],
    ['2.1.3-beta.44', 'from-the-last'],
  ] as const)('from %s: only what came after it (drawing: %s)', async (seen, key) => {
    await open('beta', seen)
    const want = (drawn.since as Record<string, string[][]>)[key]
    expect(rows()).toEqual(want.map(([id, words]) => [drawn.picks.find((p) => p.id === id)!.title, words]))
  })

  it('a person who has the new name already is not told it', async () => {
    await open('beta', '2.2.0-beta.1')
    expect($('look-old-name')).toBeNull()
    expect(text()).not.toContain(drawn.sub)
    expect(picksFor('beta', '2.2.0-beta.1')).toEqual([])
  })

  // The one thing the picture takes from the app is this computer's name, and nothing in it can be reached.
  it('the picture names this computer as it is named, a demo name where it is not, and has no control', async () => {
    const before = useSettingsStore.getState().settings
    try {
      useSettingsStore.setState({ settings: { ...before, localMachineName: 'DESK' } })
      await open('stable', '2.1.2')
      expect($('look-picture')!.textContent).toContain('DESK')
      expect($('look-picture')!.textContent).not.toContain('STUDIO-PC')
      expect($('look-picture')!.firstElementChild!.hasAttribute('inert')).toBe(true)
      expect($('look-picture')!.firstElementChild!.getAttribute('aria-hidden')).toBe('true')
      await unmount()
      useSettingsStore.setState({ settings: { ...before, localMachineName: '  ' } })
      await open('stable', '2.1.2')
      expect($('look-picture')!.textContent).toContain('STUDIO-PC')
    } finally {
      useSettingsStore.setState({ settings: before })
    }
  })

  it('a press on a line lifts its part in the picture, and one page goes straight on', async () => {
    await open('stable', '2.1.2', 1)
    expect($('look-main')!.textContent).toBe('Open my sessions')
    expect($('look-picture')!.getAttribute('data-on')).toBe('needs')
    await click($('look-pick-away'))
    expect($('look-picture')!.getAttribute('data-on')).toBe('away')
    expect($('look-pick-away')!.getAttribute('aria-pressed')).toBe('true')
    expect($('look-pick-needs')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('Everything that changed: a stable person reads one release in five groups, what works differently for them first, no beta number', async () => {
    await open('stable', '2.1.2')
    await click($('look-full-list'))
    const box = $('full-list')!
    expect(box.textContent).toContain('2.2.0')
    expect(box.textContent).not.toContain('beta')
    // Changed for you stands first: it is what a person from 2.1.2 has to know before the new things.
    expect(drawn.fullList[0].title).toBe('Changed for you')
    expect([...box.querySelectorAll('section')].map((s) => ({ title: s.querySelector('h3')!.textContent, lines: [...s.querySelectorAll('li')].map((l) => l.textContent) })))
      .toEqual(drawn.fullList.map((g) => ({ title: g.title, lines: g.lines })))
    await click($('full-list-close'))
    expect($('full-list')).toBeNull()
  })

  it('a beta person reads the entries since their version, and Settings reads them all', () => {
    const since = fullListFor({ road: 'beta', seen: '2.1.3-beta.43', current: CURRENT })
    expect(since.summary).toBeUndefined()
    expect(since.entries.map((e) => e.version)).toEqual(['2.2.0-beta.1', '2.1.3-beta.44'])
    expect(fullListFor({ road: 'stable', current: CURRENT, all: true }).entries.length).toBeGreaterThan(20)
  })

  it('the words that are a session status stand only in the line about that status', async () => {
    await open('stable', '2.1.2')
    const hits = [...document.querySelectorAll('button, p, h1, h2, span')].filter((e) => !e.children.length && /needs you/i.test(e.textContent ?? ''))
    expect(hits.map((e) => e.textContent)).toEqual([drawn.picks[0].words])
  })
})

// The release that was to be 2.1.3 ships as 2.2.0 (26 December 2026), so the betas published as 2.1.3 are the
// road to it. The same four people, taken to each thing 2.2.0 goes out as, with the releases the changelog holds.
describe('who reads what on the way to 2.2.0', () => {
  const person = (seen: string) => ({ setupVersion: seen, lastSeenVersion: seen, lastRunVersion: seen, onboardingCompletedVersion: '3' })
  /** The changelog as it stands at the cut of `version`: that release's own entry on top of only the entries older
   *  than it, so a row reads the same after a later entry is written. */
  const atCutOf = (version: string) => [
    changelog.find((e) => e.version === version) ?? { version, date: '2026-12-31', changes: [] },
    ...changelog.filter((e) => compareVersions(e.version, version) < 0),
  ]
  const ALL_FIVE = ['needs', 'machines', 'away', 'switch', 'back']

  it('the name the app has now came with a release the changelog holds', () => {
    expect(changelog.map((e) => e.version)).toContain(NAME_BROUGHT_IN)
  })

  it.each([
    ['2.1.2', '2.2.0-beta.1', 'stable', ALL_FIVE, APP_WAS],
    ['2.1.3-beta.42', '2.2.0-beta.1', 'beta', ['needs', 'switch', 'back'], APP_WAS],
    ['2.1.3-beta.44', '2.2.0-beta.1', 'beta', ['here'], APP_WAS],
    ['2.1.2', '2.2.0-rc.1', 'stable', ALL_FIVE, APP_WAS],
    ['2.1.3-beta.42', '2.2.0-rc.1', 'beta', ['needs', 'switch', 'back'], APP_WAS],
    ['2.1.3-beta.44', '2.2.0-rc.1', 'beta', ['here'], APP_WAS],
    ['2.2.0-beta.1', '2.2.0-rc.1', 'beta', [], null],
    ['2.1.2', '2.2.0', 'stable', ALL_FIVE, APP_WAS],
    ['2.1.3-beta.42', '2.2.0', 'beta', ['needs', 'switch', 'back'], APP_WAS],
    ['2.1.3-beta.44', '2.2.0', 'beta', ['here'], APP_WAS],
    ['2.2.0-beta.1', '2.2.0', 'beta', [], null],
  ] as const)('from %s to %s: the %s road', (seen, current, road, lines, oldName) => {
    const entries = atCutOf(current)
    expect(updateDue({ meta: person(seen), current, releases: entries, savedConfigs: 2 })).toEqual({ page: 'new', road, seen, again: false })
    expect(picksFor(road, seen).map((p) => p.id)).toEqual([...lines])
    expect(oldNameFor(seen)).toBe(oldName)
    const list = fullListFor({ road, seen, current }, entries)
    if (road === 'stable') {
      // One release in five groups, under its own number, whatever it goes out as.
      expect(list.summary?.version).toBe('2.2.0')
      expect(list.entries).toEqual([])
    } else {
      expect(list.summary).toBeUndefined()
      expect(list.entries.map((e) => e.version)).toEqual(entries.filter((e) => compareVersions(e.version, seen) > 0).map((e) => e.version))
      expect(list.entries[0].version).toBe(current)
    }
  })
})

describe('the warnings after an update', () => {
  const entry = (version: string, warnings?: string[]) => ({ version, date: '2026-12-01', highlights: 'x', changes: [], ...(warnings ? { warnings } : {}) })
  const entries = [entry('2.2.0-beta.1', ['Of this release.']), entry('2.1.3-beta.44', ['Of an earlier beta.']), entry('2.1.2')] as never

  it('a person from a beta of this line sees the warnings of the release being installed, and no earlier beta\'s', () => {
    const list = fullListFor({ road: 'beta', seen: '2.1.2', current: '2.2.0-beta.1' }, entries)
    expect(list.entries.map((e) => e.warnings ?? [])).toEqual([['Of this release.'], []])
  })

  it('the full changelog Settings opens keeps them all', () => {
    const list = fullListFor({ road: 'stable', current: '2.2.0-beta.1', all: true }, entries)
    expect(list.entries.flatMap((e) => e.warnings ?? [])).toEqual(['Of this release.', 'Of an earlier beta.'])
  })

  it('a person from another release line is shown none, and no beta is named', () => {
    const list = fullListFor({ road: 'stable', seen: '2.1.2', current: '2.2.0-beta.1' })
    expect(list.summary).toBeDefined()
    expect(list.entries).toEqual([])
    expect(JSON.stringify(list.summary)).not.toMatch(/beta/i)
  })
})
