import { describe, it, expect, vi, beforeEach } from 'vitest'
// hydrate() persists its one-time migrations; the writer is a spy, so these
// tests touch no disk and no IPC, and can read what was saved.
const saved = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(async (_key: string, value: Record<string, unknown>) => { saved.push(value); return true }) }))

import { DEFAULT_SETTINGS, migrateAgentHelperDefaultOn, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'

/**
 * 2.1.3-beta.38 (RECP3 PR 3; crash recovery phase 7, moved into beta.38): the
 * window's side of the local default. The agent sessions' switch (Settings,
 * General) is ON by default, for new installs and upgraders. A
 * saved false cannot be told from the old baked default (the hydrate merge
 * persisted DEFAULT_SETTINGS' false on every save), so it is moved to on
 * exactly once, guarded by agentHelperDefaultOnMigrated, as GPU rendering's
 * flip did (#374); an off chosen after that stays, through every later start
 * and update. Behavioural: the real hydrate() runs, and what it saves is read.
 */
const hydrate = (s: Partial<AppSettings>) => useSettingsStore.getState().hydrate(s as AppSettings)
const now = () => useSettingsStore.getState().settings
const lastSaved = () => saved[saved.length - 1]

beforeEach(() => {
  saved.length = 0
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
})

describe('agent sessions through the session helper are on by default', () => {
  it('the default is on', () => {
    expect(DEFAULT_SETTINGS.agentSessionsThroughHelper).toBe(true)
  })

  it('nothing saved (a new install): on, and the guard is saved with it, so a later off stays', () => {
    hydrate({})
    expect(now().agentSessionsThroughHelper).toBe(true)
    expect(now().agentHelperDefaultOnMigrated).toBe(true)
    expect(lastSaved()).toMatchObject({ agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true })
  })

  it('a saved false without the guard (the old baked default, or an off under the preview) moves to on once, and the guard is saved', () => {
    hydrate({ agentSessionsThroughHelper: false })
    expect(now().agentSessionsThroughHelper).toBe(true)
    expect(lastSaved()).toMatchObject({ agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true })
  })

  it('a saved true without the guard stays on, and the guard is saved', () => {
    hydrate({ agentSessionsThroughHelper: true })
    expect(now().agentSessionsThroughHelper).toBe(true)
    expect(now().agentHelperDefaultOnMigrated).toBe(true)
  })

  it('the same false with the guard stays off, and this move saves nothing', () => {
    hydrate({ agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true, fontMigratedV2: true, gpuDefaultOnMigrated: true } as Partial<AppSettings>)
    expect(now().agentSessionsThroughHelper).toBe(false)
    // Whatever another migration saved, it kept the off.
    for (const s of saved) expect(s.agentSessionsThroughHelper).toBe(false)
  })

  it('a user\'s off survives the next update: the off chosen after the move, saved, reads off at the next start and the one after', () => {
    hydrate({})
    void useSettingsStore.getState().updateSettings({ agentSessionsThroughHelper: false })
    const afterOff = { ...lastSaved() }
    expect(afterOff).toMatchObject({ agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true })
    // The next start (an update) hydrates what was saved, twice over.
    for (let start = 0; start < 2; start++) {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
      hydrate(afterOff as Partial<AppSettings>)
      expect(now().agentSessionsThroughHelper).toBe(false)
    }
  })

  it('the move itself: once, by its guard', () => {
    const first = migrateAgentHelperDefaultOn({ ...DEFAULT_SETTINGS, agentSessionsThroughHelper: false })
    expect(first.changed).toBe(true)
    expect(first.settings).toMatchObject({ agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true })
    const off = { ...first.settings, agentSessionsThroughHelper: false }
    const again = migrateAgentHelperDefaultOn(off)
    expect(again.changed).toBe(false)
    expect(again.settings.agentSessionsThroughHelper).toBe(false)
  })

  it('the plain terminals\' setting keeps its own default (off)', () => {
    hydrate({})
    expect(DEFAULT_SETTINGS.plainTerminalsThroughHelper).toBe(false)
    expect(now().plainTerminalsThroughHelper).toBe(false)
  })
})
