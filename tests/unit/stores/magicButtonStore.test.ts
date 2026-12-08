import { describe, it, expect, beforeEach, vi } from 'vitest'

const saved = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]> }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: (key: string, data: unknown) => { saved.calls.push([key, JSON.parse(JSON.stringify(data))]); return Promise.resolve(true) },
}))

const { useMagicButtonStore, MAGIC_BUTTON_DEFAULTS } = await import('../../../src/renderer/stores/magicButtonStore')

describe('magicButtonStore', () => {
  beforeEach(() => {
    useMagicButtonStore.setState({ settings: { ...MAGIC_BUTTON_DEFAULTS }, isLoaded: false })
    saved.calls = []
  })

  describe('MAGIC_BUTTON_DEFAULTS', () => {
    // 2.1.3-beta.22: the Snap button's colour (screenshotColor) went, since
    // nothing drew the button in it. 2.1.3-beta.32 (planning #554, plan D17):
    // auto-delete (autoDeleteDays) went, since the app keeps no picture.
    // Mutation to prove this can fail: put either back in the defaults.
    it('has no default left: no button colour and no auto-delete', () => {
      expect(MAGIC_BUTTON_DEFAULTS).toEqual({})
    })
  })

  describe('hydrate', () => {
    it('loads what was saved, and saves nothing back when there is nothing to take out', () => {
      useMagicButtonStore.getState().hydrate({ snapEngineWindows: 'previous' })
      const state = useMagicButtonStore.getState()
      expect(state.isLoaded).toBe(true)
      expect(state.settings).toEqual({ snapEngineWindows: 'previous' })
      expect(saved.calls).toEqual([])
    })

    it('a file saved by an earlier version, with the old button colour in it, still loads', () => {
      useMagicButtonStore.getState().hydrate({ screenshotColor: '#FF0000', snapEngineWindows: 'new' } as never)
      const state = useMagicButtonStore.getState()
      expect(state.isLoaded).toBe(true)
      expect(state.settings.snapEngineWindows).toBe('new')
      expect(saved.calls).toEqual([])
    })

    // 2.1.3-beta.32 (planning #554, plan D17, L2.5): the one-time migration.
    // A saved autoDeleteDays (a number, or null for off) leaves the store and
    // the saved file, the first time it is read; the rest stays as it was.
    // Mutants this must catch: the key kept in the store; the cleaned file
    // never saved; a save on every read.
    it('takes autoDeleteDays out of a file an earlier beta saved, and saves the file once without it', () => {
      for (const days of [7, null]) {
        saved.calls = []
        useMagicButtonStore.getState().hydrate({ screenshotColor: '#FF0000', autoDeleteDays: days, snapEngineWindows: 'previous' } as never)
        const settings = useMagicButtonStore.getState().settings as Record<string, unknown>
        expect('autoDeleteDays' in settings).toBe(false)
        expect(settings).toEqual({ screenshotColor: '#FF0000', snapEngineWindows: 'previous' })
        expect(saved.calls).toEqual([['magicButtons', { screenshotColor: '#FF0000', snapEngineWindows: 'previous' }]])
      }
      saved.calls = []
      useMagicButtonStore.getState().hydrate(useMagicButtonStore.getState().settings)
      expect(saved.calls).toEqual([])
    })

    it('a saved file that is not an object loads as the defaults', () => {
      useMagicButtonStore.getState().hydrate(null as never)
      expect(useMagicButtonStore.getState().settings).toEqual({})
      expect(saved.calls).toEqual([])
    })
  })

  describe('updateSettings', () => {
    it('patches settings', () => {
      useMagicButtonStore.getState().hydrate(MAGIC_BUTTON_DEFAULTS)
      useMagicButtonStore.getState().updateSettings({ snapEngineWindows: 'new' })
      expect(useMagicButtonStore.getState().settings).toEqual({ snapEngineWindows: 'new' })
      expect(saved.calls).toEqual([['magicButtons', { snapEngineWindows: 'new' }]])
    })
  })
})
