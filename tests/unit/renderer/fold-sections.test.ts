// 2.1.3-beta.44, lane SIDE44: the left panel has groups only. foldSections maps the sections a person has into groups, so
// that no config, group or card is lost, and none moves or changes its name but as the plan says. The cases are files
// (tests/fixtures/sidebar-sections): their ids and names are compared whole.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { foldSections, type SavedSection } from '../../../src/renderer/utils/foldSections'
import { sidebarSessionOrder } from '../../../src/renderer/lib/sessionOrder'
import type { ConfigGroup, TerminalConfig } from '../../../src/renderer/stores/configStore'

interface Lists { configs: TerminalConfig[]; groups: ConfigGroup[] }
interface Case { about: string; input: Lists & { sections: SavedSection[] }; expected: Lists }

const DIR = resolve(__dirname, '../../fixtures/sidebar-sections')
const CASES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
const load = (file: string): Case => JSON.parse(readFileSync(join(DIR, file), 'utf8')) as Case

describe('foldSections, case by case', () => {
  it('there are cases to read', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(12)
  })

  for (const file of CASES) {
    const c = load(file)
    it(`${file.replace('.json', '')}: ${c.about}`, () => {
      const given = JSON.stringify(c.input)
      const out = foldSections(c.input.configs, c.input.groups, c.input.sections)
      expect(out.groups).toEqual(c.expected.groups)
      expect(out.configs).toEqual(c.expected.configs)
      // Pure: what it was given is as it was.
      expect(JSON.stringify(c.input)).toBe(given)
      // Run again over its own answer, the same answer.
      expect(foldSections(out.configs, out.groups, c.input.sections)).toEqual(out)
    })

    it(`${file.replace('.json', '')}: a mapping saved half is finished by the next start`, () => {
      const out = foldSections(c.input.configs, c.input.groups, c.input.sections)
      // The groups reached the disk, the configs did not.
      expect(foldSections(c.input.configs, out.groups, c.input.sections)).toEqual(out)
    })
  }
})

describe('no card and no tab moves: a section with two groups and two loose configs', () => {
  const sections: SavedSection[] = [{ id: 's1', name: 'Platform' }]
  const groups: ConfigGroup[] = [{ id: 'gx', name: 'Other' }, { id: 'g1', name: 'Api', sectionId: 's1' }, { id: 'g2', name: 'Web', sectionId: 's1' }]
  const cfg = (id: string, extra: Partial<TerminalConfig> = {}) => ({ id, label: id, ...extra }) as TerminalConfig
  const configs = [
    cfg('l1', { sectionId: 's1' }), cfg('g2a', { groupId: 'g2' }), cfg('g1a', { groupId: 'g1' }), cfg('u1'),
    cfg('g1b', { groupId: 'g1' }), cfg('l2', { sectionId: 's1' }), cfg('x', { groupId: 'gx' }),
  ]
  // One session a config, in an order of its own.
  const sessions = ['u1', 'l2', 'g2a', 'x', 'g1b', 'l1', 'g1a'].map((id) => ({ id: `s-${id}`, configId: id }))

  // What the panel of sections drew, kept as plain data: the section's groups, then its loose configs, then the groups of
  // no section, then the loose ones.
  const SAVED_BEFORE = ['g1a', 'g1b', 'g2a', 'l1', 'l2', 'x', 'u1']
  const TABS_BEFORE = ['s-g1b', 's-g1a', 's-g2a', 's-l2', 's-l1', 's-x', 's-u1']

  /** Saved as the panel of groups draws it: each group's configs in their order, then the ones in no group. */
  const savedOrder = (l: Lists): string[] => [
    ...l.groups.flatMap((g) => l.configs.filter((c) => c.groupId === g.id).map((c) => c.id)),
    ...l.configs.filter((c) => !c.groupId || !l.groups.some((g) => g.id === c.groupId)).map((c) => c.id),
  ]

  it('Saved draws the rows in the order it did', () => {
    expect(savedOrder(foldSections(configs, groups, sections))).toEqual(SAVED_BEFORE)
  })

  it('Running, and the tabs with it, draw the cards in the order they did', () => {
    const out = foldSections(configs, groups, sections)
    const drawn = sidebarSessionOrder(sessions, { configs: out.configs, groups: out.groups, sections: [] }).map((s) => s.id)
    expect(drawn).toEqual(TABS_BEFORE)
  })
})
