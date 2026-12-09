import { create } from 'zustand'
import { saveConfigNow } from '../utils/config-saver'
import type { SnapEngine } from '../../shared/snap-engine'

// The Snap button's colour (screenshotColor) went in 2.1.3-beta.22: nothing
// drew the button in it. A saved magic-buttons.json may still carry the key;
// it is kept as it is and read by nothing.
//
// "Delete screenshots automatically" and its day count (autoDeleteDays) went
// in 2.1.3-beta.32 (planning #554, plan D17): the app keeps no picture now,
// and the pictures an earlier build kept go only on the user's Clear
// (Settings, Custom Commands, Snap). The key leaves a saved file the first
// time it is read (hydrate).
export interface MagicButtonSettings {
  /** Snap on Windows: the user's own choice, saved only when made (no
   *  default here: src/shared/snap-engine.ts holds it, so a later default
   *  reaches everyone who never chose). Main reads it at each press. */
  snapEngineWindows?: SnapEngine
}

interface MagicButtonState {
  settings: MagicButtonSettings
  isLoaded: boolean
  hydrate: (settings: MagicButtonSettings) => void
  updateSettings: (updates: Partial<MagicButtonSettings>) => void
}

export const MAGIC_BUTTON_DEFAULTS: MagicButtonSettings = {}

/** The keys 2.1.3-beta.32 took out of the saved settings (plan D17). */
const REMOVED_KEYS = ['autoDeleteDays'] as const

export const useMagicButtonStore = create<MagicButtonState>((set) => ({
  settings: { ...MAGIC_BUTTON_DEFAULTS },
  isLoaded: false,

  hydrate: (settings) => {
    const loaded: Record<string, unknown> = { ...MAGIC_BUTTON_DEFAULTS, ...(settings && typeof settings === 'object' ? settings : {}) }
    const migrated = REMOVED_KEYS.some((k) => Object.prototype.hasOwnProperty.call(loaded, k))
    for (const k of REMOVED_KEYS) delete loaded[k]
    set({ settings: loaded as MagicButtonSettings, isLoaded: true })
    // The one-time migration, persisted so the saved file drops the key.
    if (migrated) saveConfigNow('magicButtons', loaded).catch(() => {})
  },

  updateSettings: (updates) =>
    set((state) => {
      const settings = { ...state.settings, ...updates }
      saveConfigNow('magicButtons', settings)
      return { settings }
    })
}))
