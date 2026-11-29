import { describe, it, expect, beforeEach } from 'vitest'
import { useMagicButtonStore, MAGIC_BUTTON_DEFAULTS } from '../../../src/renderer/stores/magicButtonStore'

describe('magicButtonStore', () => {
  beforeEach(() => {
    useMagicButtonStore.setState({ settings: { ...MAGIC_BUTTON_DEFAULTS }, isLoaded: false })
  })

  describe('MAGIC_BUTTON_DEFAULTS', () => {
    // 2.1.3-beta.22: the Snap button's colour (screenshotColor) went, since
    // nothing drew the button in it. Mutation to prove this can fail: put
    // screenshotColor back in the defaults.
    it('has expected defaults, and no button colour', () => {
      expect(MAGIC_BUTTON_DEFAULTS).toEqual({ autoDeleteDays: null })
    })
  })

  describe('hydrate', () => {
    it('merges with defaults', () => {
      useMagicButtonStore.getState().hydrate({ snapEngineWindows: 'previous' } as any)
      const state = useMagicButtonStore.getState()
      expect(state.isLoaded).toBe(true)
      expect(state.settings.snapEngineWindows).toBe('previous')
      expect(state.settings.autoDeleteDays).toBeNull() // default preserved
    })

    it('a file saved by an earlier version, with the old button colour in it, still loads', () => {
      useMagicButtonStore.getState().hydrate({ screenshotColor: '#FF0000', autoDeleteDays: 7 } as any)
      const state = useMagicButtonStore.getState()
      expect(state.isLoaded).toBe(true)
      expect(state.settings.autoDeleteDays).toBe(7)
    })
  })

  describe('updateSettings', () => {
    it('patches settings', () => {
      useMagicButtonStore.getState().hydrate(MAGIC_BUTTON_DEFAULTS)
      useMagicButtonStore.getState().updateSettings({ autoDeleteDays: 7 })
      expect(useMagicButtonStore.getState().settings.autoDeleteDays).toBe(7)
      useMagicButtonStore.getState().updateSettings({ snapEngineWindows: 'new' })
      expect(useMagicButtonStore.getState().settings).toEqual({ autoDeleteDays: 7, snapEngineWindows: 'new' })
    })
  })
})
