// What a start after an update shows, from the stored app-meta.json of real releases (tests/fixtures/upgrade).
import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { markDone, markShown, updateDue, type UpdateDue } from '../../../src/renderer/setup/update-due'

const RELEASES = [
  '2.2.0-beta.1', '2.1.3-beta.45', '2.1.3-beta.44', '2.1.3-beta.43', '2.1.3-beta.42', '2.1.2', '2.1.1', '2.1.0',
].map((version) => ({ version }))

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, '../../fixtures/upgrade', name, 'app-meta.json'), 'utf8'))

const at = (meta: object, current = '2.1.3-beta.45', savedConfigs = 2): UpdateDue | null =>
  updateDue({ meta, current, releases: RELEASES, savedConfigs })

const stored = (version: string) => ({ setupVersion: version, lastSeenVersion: version, lastRunVersion: version, onboardingCompletedVersion: '3' })

describe('what an update shows', () => {
  it.each([
    ['stable 2.1.2', fixture('stable-2.1.2'), 'stable', '2.1.2'],
    ['stable 2.1.1', stored('2.1.1'), 'stable', '2.1.1'],
    ['beta 42', stored('2.1.3-beta.42'), 'beta', '2.1.3-beta.42'],
    ['beta 43', fixture('beta-43'), 'beta', '2.1.3-beta.43'],
    ['beta 44', fixture('beta-44'), 'beta', '2.1.3-beta.44'],
  ])('%s: what is new, then the rest', (_n, meta, road, seen) => {
    expect(at(meta as object)).toEqual({ page: 'new', road, seen, again: false })
  })

  it('a computer the app was never used on has the setup, never this', () => {
    expect(at({}, '2.1.3-beta.45', 0)).toBeNull()
    // The setup it then finished stamps the version: no update page after it.
    expect(at({ setupDone: '2.1.3-beta.45', lastSeenVersion: '2.1.3-beta.45' }, '2.1.3-beta.45', 1)).toBeNull()
  })

  it.each([
    ['2.1.2', fixture('stable-2.1.2'), 'stable'],
    ['2.1.3-beta.42', stored('2.1.3-beta.42'), 'beta'],
    ['2.1.3-beta.44', fixture('beta-44'), 'beta'],
  ])('2.2.0-beta.1 installed over %s reads the road from the order of versions', (_n, meta, road) => {
    expect(at(meta as object, '2.2.0-beta.1')?.road).toBe(road)
  })

  it('shows once for each version', () => {
    const meta = { ...fixture('beta-44'), ...markDone('2.1.3-beta.45') }
    expect(at(meta)).toBeNull()
    // The next version is a new one.
    expect(at(meta, '2.2.0-beta.1')?.page).toBe('new')
  })

  it.each(['new', 'finish'] as const)('closed on page %s: that page once more, then never', (page) => {
    // The first start of the new version has stamped lastRunVersion; lastSeenVersion still says the old one.
    const open = { ...fixture('beta-43'), lastRunVersion: '2.1.3-beta.45', setupVersion: '2.1.3-beta.45', ...markShown('2.1.3-beta.45', page, false) }
    expect(at(open)).toEqual({ page, road: 'beta', seen: '2.1.3-beta.43', again: true })
    expect(at({ ...open, ...markShown('2.1.3-beta.45', page, true) })).toBeNull()
  })

  it('a stamp newer than any build that ran is not believed', () => {
    const meta = { lastSeenVersion: '2.1.3-beta.45', lastRunVersion: '2.1.3-beta.44', onboardingCompletedVersion: '3' }
    expect(at(meta)?.seen).toBe('2.1.3-beta.44')
  })

  it('a downgrade and an unchanged version show nothing', () => {
    expect(at(stored('2.1.3-beta.45'))).toBeNull()
    expect(at(stored('2.2.0-beta.1'))).toBeNull()
  })

  it('a computer in use with no readable stamp is shown what is new, as from a stable release', () => {
    expect(at({ onboardingCompletedVersion: '3' })).toEqual({ page: 'new', road: 'stable', seen: undefined, again: false })
  })
})
