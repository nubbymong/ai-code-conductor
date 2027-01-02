/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): the pins an install starts with, decided ONCE.
 * Someone who updates already had the bar (every group on it), so their pins are `{'*': true}`: the bar they know. A new
 * install gets `{'*': false}`: the fold, from the first screen. The choice is written to the settings the first time, so
 * the second start changes nothing, and a pin someone has saved is never touched. A hydrate that is not told which kind of
 * install this is (a test, a caller from before the fold) does not migrate, and an absent pin reads as hidden.
 *
 * The upgrader flag is `appMeta.lastSeenVersion` being a non-empty string, as onboarding reads it (the same word for the
 * same fact); it is coerced before the settings hydrate, so the settings can be told.
 *
 * Mutants this must catch: the migration running again on the second start; a new install reading all pinned; an upgrader
 * reading all hidden; a saved pin overwritten; the choice not persisted; the flag read from the wrong place.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const calls: Array<{ key: string; data: any }> = []
function setupWindow(): void {
  calls.length = 0
  const save = vi.fn((key: string, data: unknown) => { calls.push({ key, data }); return Promise.resolve(true) })
  ;(globalThis as any).window = { electronAPI: { config: { save } } }
}
setupWindow()

const { migrateStatusPins, useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { isPinned } = await import('../../../src/renderer/lib/titleStatus')
const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')
const { useConfigWriteLockStore } = await import('../../../src/renderer/stores/configWriteLockStore')

const settingsWrites = () => calls.filter((c) => c.key === 'settings')
const pinsNow = () => (useSettingsStore.getState().settings as any).statusPins

beforeEach(() => {
  setupWindow()
  useConfigWriteLockStore.getState().unlock()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
})

describe('migrateStatusPins', () => {
  it("gives an upgrader every group on the bar, and a new install none, when none is saved", () => {
    expect(migrateStatusPins({ ...DEFAULT_SETTINGS }, { upgrader: true })).toMatchObject({ changed: true, settings: { statusPins: { '*': true } } })
    expect(migrateStatusPins({ ...DEFAULT_SETTINGS }, { upgrader: false })).toMatchObject({ changed: true, settings: { statusPins: { '*': false } } })
  })

  it('keeps what is saved, whatever kind of install this is', () => {
    const saved = { ...DEFAULT_SETTINGS, statusPins: { '*': false, claude: true } }
    expect(migrateStatusPins(saved, { upgrader: true })).toEqual({ settings: saved, changed: false })
    expect(migrateStatusPins(saved, { upgrader: false })).toEqual({ settings: saved, changed: false })
  })

  it('reads a saved value that is not a map of pins as absent', () => {
    for (const bad of ['yes', 3, ['*'], null]) {
      const out = migrateStatusPins({ ...DEFAULT_SETTINGS, statusPins: bad as never }, { upgrader: true })
      expect(out.changed).toBe(true)
      expect(out.settings.statusPins).toEqual({ '*': true })
    }
  })

  it('does nothing the second time', () => {
    const first = migrateStatusPins({ ...DEFAULT_SETTINGS }, { upgrader: true })
    expect(migrateStatusPins(first.settings, { upgrader: true }).changed).toBe(false)
    expect(migrateStatusPins(first.settings, { upgrader: false }).changed).toBe(false)
  })
})

describe('the settings hydrate', () => {
  it('writes the choice once, and the second start changes and writes nothing', async () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS } as never, { upgrader: true })
    await Promise.resolve()
    expect(pinsNow()).toEqual({ '*': true })
    expect(settingsWrites()).toHaveLength(1)
    expect(settingsWrites()[0].data.statusPins).toEqual({ '*': true })
    // The next start reads what was saved.
    const written = settingsWrites()[0].data
    calls.length = 0
    useSettingsStore.getState().hydrate(written, { upgrader: false })
    await Promise.resolve()
    expect(pinsNow()).toEqual({ '*': true })
    expect(settingsWrites()).toEqual([])
  })

  it('a new install is the fold, and is written', async () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS } as never, { upgrader: false })
    await Promise.resolve()
    expect(pinsNow()).toEqual({ '*': false })
    expect(settingsWrites().some((c) => c.data.statusPins?.['*'] === false)).toBe(true)
  })

  it('a hydrate that is not told does not migrate, and an absent pin reads as hidden', async () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS } as never)
    await Promise.resolve()
    expect(pinsNow()).toBeUndefined()
    expect(settingsWrites().every((c) => c.data.statusPins === undefined)).toBe(true)
    expect(isPinned(pinsNow(), 'aicc')).toBe(false)
  })

  it('a saved pin is kept by a hydrate that is told', () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, statusPins: { '*': false, aicc: true } } as never, { upgrader: true })
    expect(pinsNow()).toEqual({ '*': false, aicc: true })
  })
})

describe('the config hydration tells the settings which kind of install this is', () => {
  const hydrateWith = (appMeta: unknown, settings: Record<string, unknown> = {}) => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
    hydrateStores({ appMeta, settings } as never)
  }

  it('an install that has seen a version is an upgrader: every group on the bar', () => {
    hydrateWith({ lastSeenVersion: '2.1.3-beta.39' })
    expect(pinsNow()).toEqual({ '*': true })
  })

  it('an install with no version seen, or none that is text, is new: the fold', () => {
    for (const meta of [{}, { lastSeenVersion: '' }, { lastSeenVersion: 5 }, null, undefined]) {
      hydrateWith(meta)
      expect(pinsNow()).toEqual({ '*': false })
    }
  })

  it('a pin that was saved is kept, upgrader or not', () => {
    hydrateWith({ lastSeenVersion: '2.1.3-beta.39' }, { statusPins: { '*': false, claude: true } })
    expect(pinsNow()).toEqual({ '*': false, claude: true })
  })

  it('writes the choice, and nothing the second time', async () => {
    hydrateWith({ lastSeenVersion: '2.1.3-beta.39' })
    await Promise.resolve()
    const written = settingsWrites().pop()!.data
    calls.length = 0
    hydrateWith({ lastSeenVersion: '2.1.3-beta.39' }, written)
    await Promise.resolve()
    expect(pinsNow()).toEqual({ '*': true })
    expect(settingsWrites()).toEqual([])
  })
})
