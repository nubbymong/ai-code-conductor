// @vitest-environment jsdom
/**
 * 2.1.3-beta.43: the saved drawings (excalidraw.json) are read when a canvas is first opened, not at the start. Until they are read the store
 * holds what the panes tell it and writes nothing, so what is on disk is never written over with less than it holds; a read that fails holds
 * the config's writes, as a failed read at the start does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const SAVED = {
  bySessionId: {
    s1: { drawings: [{ id: 'd1', name: 'Untitled 1', scene: { x: 1 }, createdAt: 1, updatedAt: 1 }], activeDrawingId: 'd1' },
    gone: { drawings: [{ id: 'd9', name: 'Old', scene: null, createdAt: 1, updatedAt: 1 }], activeDrawingId: 'd9' },
  },
}

const load = vi.fn()
const save = vi.fn()
;(globalThis as any).window.electronAPI = { config: { load, save } }

const { useExcalidrawStore } = await import('../../../src/renderer/stores/excalidrawStore')
const { useConfigWriteLockStore } = await import('../../../src/renderer/stores/configWriteLockStore')
const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')
const { flushPendingConfigSaves } = await import('../../../src/renderer/utils/config-saver')

const store = () => useExcalidrawStore.getState()
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve() }
const drawingSaves = (): unknown[] => save.mock.calls.filter((c) => c[0] === 'excalidraw').map((c) => c[1])
const names = (sid: string): string[] => (store().bySessionId[sid]?.drawings ?? []).map((d) => d.name)

beforeEach(() => {
  useConfigWriteLockStore.getState().unlock()
  load.mockReset().mockResolvedValue({ value: structuredClone(SAVED), failed: false })
  save.mockReset().mockResolvedValue(true)
  store().forgetDrawings()
})
afterEach(async () => { await flushPendingConfigSaves() })

describe('the saved drawings are read when a canvas is first opened', () => {
  it('nothing is read at hydration, whatever the bulk load held', () => {
    hydrateStores({})
    expect(load).not.toHaveBeenCalled()
    expect(store().bySessionId).toEqual({})
  })

  it('the first open reads them once; the second open, and another session\'s, read nothing more', async () => {
    store().togglePane('s1')
    await settle()
    expect(load.mock.calls).toEqual([['excalidraw']])
    expect(names('s1')).toEqual(['Untitled 1'])
    expect(store().bySessionId.s1.isOpen).toBe(true)
    store().togglePane('s1')
    store().togglePane('s1')
    store().setOpen('s2', true)
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    expect(drawingSaves()).toEqual([])
  })

  it('closing a pane reads nothing', async () => {
    store().setOpen('s1', false)
    await settle()
    expect(load).not.toHaveBeenCalled()
  })

  it('a drawing made before the read ends is kept beside the saved ones, and nothing is written until then', async () => {
    let give!: (r: { value: unknown; failed: boolean }) => void
    load.mockReturnValue(new Promise((r) => { give = r }))
    store().setOpen('s1', true)
    store().newDrawing('s1', 'Mine')
    await settle()
    expect(drawingSaves()).toEqual([])
    give({ value: structuredClone(SAVED), failed: false })
    await settle()
    expect(names('s1')).toEqual(['Untitled 1', 'Mine'])
    expect(drawingSaves()).toHaveLength(1)
    const written = drawingSaves()[0] as typeof SAVED
    expect(written.bySessionId.s1.drawings.map((d) => d.name)).toEqual(['Untitled 1', 'Mine'])
    expect(written.bySessionId.gone.drawings).toHaveLength(1)
  })

  it('the sweep of closed sessions waits for the read, and writes nothing before it', async () => {
    store().reconcile(['s1'])
    await settle()
    expect(load).not.toHaveBeenCalled()
    expect(drawingSaves()).toEqual([])
    store().setOpen('s1', true)
    await settle()
    expect(Object.keys(store().bySessionId)).toEqual(['s1'])
    const written = drawingSaves()[0] as typeof SAVED
    expect(Object.keys(written.bySessionId)).toEqual(['s1'])
    expect(written.bySessionId.s1.drawings).toHaveLength(1)
  })

  it('a session dropped before the read is dropped from what is read', async () => {
    store().reset('gone')
    await settle()
    expect(Object.keys(store().bySessionId)).toEqual(['s1'])
    expect(Object.keys((drawingSaves().at(-1) as typeof SAVED).bySessionId)).toEqual(['s1'])
  })

  it('a read that fails holds the config\'s writes and writes nothing', async () => {
    load.mockResolvedValue({ value: null, failed: true })
    store().setOpen('s1', true)
    await settle()
    expect(useConfigWriteLockStore.getState().lockedReason).toContain('excalidraw')
    store().newDrawing('s1', 'Mine')
    await flushPendingConfigSaves()
    expect(save).not.toHaveBeenCalled()
  })

  it('a read that the app cannot make at all is a failed read', async () => {
    load.mockRejectedValue(new Error('no bridge'))
    store().setOpen('s1', true)
    await settle()
    expect(useConfigWriteLockStore.getState().lockedReason).toContain('excalidraw')
  })

  it('a start over (another config folder) forgets what was read, and the next open reads again', async () => {
    store().setOpen('s1', true)
    await settle()
    hydrateStores({})
    expect(store().bySessionId).toEqual({})
    load.mockResolvedValue({ value: null, failed: false })
    store().setOpen('s1', true)
    await settle()
    expect(load).toHaveBeenCalledTimes(2)
    expect(names('s1')).toEqual([])
  })
})
