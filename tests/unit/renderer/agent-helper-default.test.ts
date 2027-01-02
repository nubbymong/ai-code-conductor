import { describe, it, expect, vi, beforeEach } from 'vitest'
// hydrate() persists its one-time migrations; the writer is a spy, so these
// tests touch no disk and no IPC, and can read what was saved.
const saved = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(async (_key: string, value: Record<string, unknown>) => { saved.push(value); return true }) }))

import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'

/**
 * 2.1.3-beta.44: every terminal on this computer is held by the session
 * helper, and the two settings earlier builds saved (plain terminals, and
 * since beta.38 agent sessions, with its one-time guard) are neither read nor
 * written. What is in the file stays in the file, so an earlier build opened
 * afterwards finds its own choice again. The real hydrate() and
 * updateSettings() run, and what they save is read.
 */
const hydrate = (s: Record<string, unknown>) => useSettingsStore.getState().hydrate(s as unknown as AppSettings)
const lastSaved = () => saved[saved.length - 1]
const KEYS = ['plainTerminalsThroughHelper', 'agentSessionsThroughHelper', 'agentHelperDefaultOnMigrated'] as const
/** The three keys of `from`, as the bytes a settings file would hold. */
const bytes = (from: object) => JSON.stringify(KEYS.map((k) => (Object.hasOwn(from, k) ? [k, (from as Record<string, unknown>)[k]] : [k])))

beforeEach(() => {
  saved.length = 0
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
})

describe('the two helper settings of earlier builds', () => {
  it('have no default, so a new install saves none', () => {
    for (const key of KEYS) expect(Object.hasOwn(DEFAULT_SETTINGS, key), key).toBe(false)
    hydrate({})
    void useSettingsStore.getState().updateSettings({ theme: 'light' })
    for (const key of KEYS) expect(Object.hasOwn(lastSaved(), key), key).toBe(false)
  })

  it.each([
    ['both saved off', { plainTerminalsThroughHelper: false, agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true }],
    ['both saved on', { plainTerminalsThroughHelper: true, agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true }],
    ['an off from before the one-time move', { agentSessionsThroughHelper: false }],
  ])('%s: the file keeps the same bytes for those keys through a start and a later save', (_what, file) => {
    hydrate({ ...file })
    // Whatever a one-time migration saved at this start kept them.
    for (const s of saved) expect(bytes(s)).toBe(bytes(file))
    void useSettingsStore.getState().updateSettings({ theme: 'light' })
    expect(bytes(lastSaved())).toBe(bytes(file))
  })
})
