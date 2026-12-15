import { describe, it, expect, vi, beforeEach } from 'vitest'
// hydrate() persists its one-time migrations; the writer is a spy, so these
// tests touch no disk and no IPC, and can read what was saved.
const saved = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(async (_key: string, value: Record<string, unknown>) => { saved.push(value); return true }) }))

import { PROVIDER_IDS } from '../../../src/shared/providers'
import {
  DEFAULT_CONDUCTOR_TOOLS,
  DEFAULT_SETTINGS,
  migrateCanvasAlwaysOn,
  useSettingsStore,
  writeConductorToolSwitch,
  type AppSettings,
} from '../../../src/renderer/stores/settingsStore'

/**
 * 2.1.3-beta.39 (Agent tools, PR 1): Agent Canvas is always on while the
 * master is on, so its saved switch goes. A conductorTools.canvas saved by an
 * earlier build, whatever its value, is deleted once at hydrate and saved with
 * the other migrations. An absent key is its own guard: no flag is added, and
 * a second start finds nothing to do. Behavioural: the real hydrate() runs,
 * and what it saves is read. Main never reads the key (tests/unit/main/
 * canvas-always-on.test.ts), so the first start after the update is already
 * on before this save lands.
 */
const hydrate = (s: Partial<AppSettings>) => useSettingsStore.getState().hydrate(s as AppSettings)
const now = () => useSettingsStore.getState().settings
const lastSaved = () => saved[saved.length - 1]

/** The other migrations' guards, set, so a save in these tests is the Agent
 *  Canvas move's alone. */
const OTHERS_DONE = { fontMigratedV2: true, gpuDefaultOnMigrated: true, agentHelperDefaultOnMigrated: true } as Partial<AppSettings>
const tools = (s: unknown) => (s as { conductorTools?: Record<string, unknown> }).conductorTools ?? {}

beforeEach(() => {
  saved.length = 0
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
})

describe('the Agent Canvas switch is gone from the saved switches', () => {
  it('the defaults have no canvas key', () => {
    // The two review switches are named by their provider, as the saved keys are.
    expect(Object.keys(DEFAULT_CONDUCTOR_TOOLS).sort()).toEqual([...PROVIDER_IDS.map((p) => `${p}Review`), 'hostTransfer', 'vision'].sort())
    expect(Object.hasOwn(DEFAULT_SETTINGS.conductorTools ?? {}, 'canvas')).toBe(false)
  })

  it('a saved canvas off is deleted at hydrate: the loaded settings have no canvas key, the other switches stay, and one save is made', () => {
    hydrate({ ...OTHERS_DONE, conductorTools: { vision: false, canvas: false } as never })
    expect(Object.hasOwn(tools(now()), 'canvas')).toBe(false)
    expect(tools(now()).vision).toBe(false)
    expect(saved).toHaveLength(1)
    expect(Object.hasOwn(tools(lastSaved()), 'canvas')).toBe(false)
    expect(tools(lastSaved()).vision).toBe(false)
  })

  // A stable upgrader's file has none of the other migrations' guard flags, so
  // several migrations change in the same one save: the canvas key must be gone
  // from that save, and the other migrations' flags must still be in it (the
  // move is one more step of the chain, not a parallel read of the merged settings).
  it('a file with no guard flags at all (a stable upgrader\'s): one save, with no canvas key and the other migrations\' flags', () => {
    hydrate({ conductorTools: { canvas: false, claudeReview: false } as never })
    expect(saved).toHaveLength(1)
    expect(Object.hasOwn(tools(lastSaved()), 'canvas')).toBe(false)
    expect(Object.hasOwn(tools(now()), 'canvas')).toBe(false)
    expect(tools(lastSaved()).claudeReview).toBe(false)
    expect(lastSaved()).toMatchObject({ fontMigratedV2: true, gpuDefaultOnMigrated: true, agentHelperDefaultOnMigrated: true })
    // And a second start from what was saved has nothing left to do.
    const again = lastSaved()
    saved.length = 0
    hydrate(again as Partial<AppSettings>)
    expect(saved).toHaveLength(0)
  })

  it('a saved canvas on is deleted the same way', () => {
    hydrate({ ...OTHERS_DONE, conductorTools: { canvas: true } as never })
    expect(Object.hasOwn(tools(now()), 'canvas')).toBe(false)
    expect(saved).toHaveLength(1)
    expect(Object.hasOwn(tools(lastSaved()), 'canvas')).toBe(false)
  })

  it('a second hydrate from what was saved makes no save for it', () => {
    hydrate({ ...OTHERS_DONE, conductorTools: { vision: true, canvas: false } as never })
    expect(saved).toHaveLength(1)
    const again = lastSaved()
    saved.length = 0
    hydrate(again as Partial<AppSettings>)
    expect(saved).toHaveLength(0)
    expect(Object.hasOwn(tools(now()), 'canvas')).toBe(false)
  })

  it('nothing saved for the switches (a new install) saves nothing for it', () => {
    hydrate({ ...OTHERS_DONE })
    expect(saved).toHaveLength(0)
    expect(Object.hasOwn(tools(now()), 'canvas')).toBe(false)
  })

  it('the master and the master\'s own state are left alone', () => {
    hydrate({ ...OTHERS_DONE, conductorToolsEnabled: false, conductorTools: { canvas: false } as never })
    expect(now().conductorToolsEnabled).toBe(false)
    expect(lastSaved().conductorToolsEnabled).toBe(false)
  })

  it('the pure move: a key present is dropped and reported changed; an absent key changes nothing', () => {
    const had = { ...DEFAULT_SETTINGS, conductorTools: { vision: false, canvas: false } as never } as AppSettings
    const moved = migrateCanvasAlwaysOn(had)
    expect(moved.changed).toBe(true)
    expect(Object.hasOwn(tools(moved.settings), 'canvas')).toBe(false)
    expect(tools(moved.settings).vision).toBe(false)
    const clean = migrateCanvasAlwaysOn(moved.settings)
    expect(clean.changed).toBe(false)
    expect(clean.settings).toBe(moved.settings)
  })

  it('a switch written after the move never writes a canvas key', async () => {
    hydrate({ ...OTHERS_DONE, conductorTools: { canvas: false } as never })
    saved.length = 0
    await writeConductorToolSwitch('claudeReview', false)
    expect(Object.hasOwn(tools(lastSaved()), 'canvas')).toBe(false)
    expect(tools(lastSaved()).claudeReview).toBe(false)
  })
})
