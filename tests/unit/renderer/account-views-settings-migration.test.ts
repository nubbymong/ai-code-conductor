// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1):
// the Accounts page's saved views and context (`accountViews`,
// `accountContext`) replace its sort and provider filter
// (`accountUsageSort`, `accountUsageProvider`). The migration drops the two
// old keys at load, once, reads the new ones as shared/account-views.ts reads
// them, and leaves settings with nothing to change alone.
//
// PURE: the real settings store with its disk writer stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const saveConfigNow = vi.fn(async (_name: string, _value: unknown) => true)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: (n: string, v: unknown) => saveConfigNow(n, v) }))

const { migrateAccountViews, useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
const { accountContextOf, accountViewsOf } = await import('../../../src/shared/account-views')
type AppSettings = Parameters<typeof migrateAccountViews>[0]

const [, SECOND] = PROVIDER_IDS
const VIEW = { id: 'v1', name: 'Fresh', rules: [{ kind: 'weeklyLeft', op: 'atLeast', percent: 50 }] }

beforeEach(() => { saveConfigNow.mockClear() })

describe('migrateAccountViews', () => {
  it('drops the old sort and provider filter; nothing is added that was not saved', () => {
    const r = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageSort: 'weekly', accountUsageProvider: 'all' })
    expect(r.changed).toBe(true)
    expect(Object.hasOwn(r.settings, 'accountUsageSort')).toBe(false)
    expect(Object.hasOwn(r.settings, 'accountUsageProvider')).toBe(false)
    // 'all' was no filter: no context is made of it.
    expect(Object.hasOwn(r.settings, 'accountViews')).toBe(false)
    expect(Object.hasOwn(r.settings, 'accountContext')).toBe(false)
  })

  it("carries a chosen provider over as the new context's pressed tile", () => {
    const r = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageSort: 'weekly', accountUsageProvider: SECOND })
    expect(r.changed).toBe(true)
    expect(r.settings.accountContext).toEqual({ kind: 'availability', providerId: SECOND })
    expect(Object.hasOwn(r.settings, 'accountUsageProvider')).toBe(false)
    expect(Object.hasOwn(r.settings, 'accountViews')).toBe(false)
  })

  it('carries over nothing that names no provider, and never writes over a context already saved', () => {
    const none = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageProvider: 'not-a-provider' })
    expect(none.changed).toBe(true)
    expect(Object.hasOwn(none.settings, 'accountContext')).toBe(false)
    const saved = { kind: 'all', hideInUse: true }
    const kept = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageProvider: SECOND, accountContext: saved } as AppSettings)
    expect(kept.settings.accountContext).toBe(saved)
  })

  it('keeps saved views and a context that read, and changes nothing more', () => {
    const settings = { ...DEFAULT_SETTINGS, accountViews: [VIEW], accountContext: { kind: 'view', viewId: 'v1' } } as AppSettings
    const r = migrateAccountViews(settings)
    expect(r.changed).toBe(false)
    expect(r.settings).toBe(settings)
  })

  it('leaves the views and the context exactly as saved: what this build does not read is read through the shared readers, never lost here', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      accountUsageSort: 'name',
      accountViews: [{ ...VIEW, rules: [...VIEW.rules, { kind: 'mystery' }] }],
      accountContext: { kind: 'view', viewId: 'gone', hideInUse: true },
    } as unknown as AppSettings
    const r = migrateAccountViews(settings)
    expect(r.changed).toBe(true)
    // A rule a newer build saved survives this build opening the file.
    expect(r.settings.accountViews).toBe(settings.accountViews)
    expect(r.settings.accountContext).toBe(settings.accountContext)
    // And the readers still make the page safe to show.
    expect(accountViewsOf(r.settings.accountViews)).toEqual([VIEW])
    expect(accountContextOf(r.settings.accountContext, accountViewsOf(r.settings.accountViews))).toEqual({ kind: 'availability', hideInUse: true })
  })

  it('is idempotent', () => {
    const once = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageSort: 'name', accountViews: [VIEW] } as AppSettings)
    const twice = migrateAccountViews(once.settings)
    expect(twice.changed).toBe(false)
    expect(twice.settings).toBe(once.settings)
  })

  it('runs at hydrate, and the result is saved once', () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, accountUsageSort: 'reset' } as AppSettings)
    const s = useSettingsStore.getState().settings
    expect(Object.hasOwn(s, 'accountUsageSort')).toBe(false)
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    expect(Object.hasOwn(saveConfigNow.mock.calls[0][1] as object, 'accountUsageSort')).toBe(false)
  })

  it("at hydrate, the chosen provider becomes the context's tile, and a rule this build does not read is saved back as it was", () => {
    const views = [{ ...VIEW, rules: [...VIEW.rules, { kind: 'mystery' }] }]
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, accountUsageProvider: SECOND, accountViews: views } as unknown as AppSettings)
    const s = useSettingsStore.getState().settings
    expect(s.accountContext).toEqual({ kind: 'availability', providerId: SECOND })
    expect(s.accountViews).toEqual(views)
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    const saved = saveConfigNow.mock.calls[0][1] as AppSettings
    expect(saved.accountViews).toEqual(views)
    expect(saved.accountContext).toEqual({ kind: 'availability', providerId: SECOND })
    // Hydrated again from what was saved: nothing more to migrate, nothing saved.
    saveConfigNow.mockClear()
    useSettingsStore.getState().hydrate(saved)
    expect(saveConfigNow).not.toHaveBeenCalled()
  })
})
