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
type AppSettings = Parameters<typeof migrateAccountViews>[0]

const [, SECOND] = PROVIDER_IDS
const VIEW = { id: 'v1', name: 'Fresh', rules: [{ kind: 'weeklyLeft', op: 'atLeast', percent: 50 }] }

beforeEach(() => { saveConfigNow.mockClear() })

describe('migrateAccountViews', () => {
  it('drops the old sort and provider filter', () => {
    const r = migrateAccountViews({ ...DEFAULT_SETTINGS, accountUsageSort: 'weekly', accountUsageProvider: SECOND })
    expect(r.changed).toBe(true)
    expect(Object.hasOwn(r.settings, 'accountUsageSort')).toBe(false)
    expect(Object.hasOwn(r.settings, 'accountUsageProvider')).toBe(false)
    // Nothing is added that was not saved.
    expect(Object.hasOwn(r.settings, 'accountViews')).toBe(false)
    expect(Object.hasOwn(r.settings, 'accountContext')).toBe(false)
  })

  it('keeps saved views and a context that read, and changes nothing more', () => {
    const settings = { ...DEFAULT_SETTINGS, accountViews: [VIEW], accountContext: { kind: 'view', viewId: 'v1' } } as AppSettings
    const r = migrateAccountViews(settings)
    expect(r.changed).toBe(false)
    expect(r.settings).toBe(settings)
  })

  it('drops a rule this build does not read (never its view), and reads a context naming a view that is gone as Availability', () => {
    const r = migrateAccountViews({
      ...DEFAULT_SETTINGS,
      accountViews: [{ ...VIEW, rules: [...VIEW.rules, { kind: 'mystery' }] }],
      accountContext: { kind: 'view', viewId: 'gone', hideInUse: true },
    } as unknown as AppSettings)
    expect(r.changed).toBe(true)
    expect(r.settings.accountViews).toEqual([VIEW])
    expect(r.settings.accountContext).toEqual({ kind: 'availability', hideInUse: true })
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
})
