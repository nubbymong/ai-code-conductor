import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigDebounced: vi.fn(),
  saveConfigNow: vi.fn(),
}))

import { useCommandBarStore, coerceCommandBarUi } from '../../../src/renderer/stores/commandBarStore'
import { saveConfigDebounced, saveConfigNow } from '../../../src/renderer/utils/config-saver'

describe('useCommandBarStore', () => {
  beforeEach(() => {
    useCommandBarStore.setState({
      state: { collapsedSectionIds: [] },
      isLoaded: false,
    })
    vi.mocked(saveConfigDebounced).mockClear()
  })

  it('2.1.3-beta.42 (#819): Announce\'s side starts on All, changes in memory, and never reaches the disk', () => {
    expect(useCommandBarStore.getState().announceSide).toBe('all')
    vi.mocked(saveConfigNow).mockClear()
    useCommandBarStore.getState().setAnnounceSide('remote')
    expect(useCommandBarStore.getState().announceSide).toBe('remote')
    useCommandBarStore.getState().setAnnounceSide('local')
    expect(useCommandBarStore.getState().announceSide).toBe('local')
    expect(saveConfigDebounced).not.toHaveBeenCalled()
    expect(saveConfigNow).not.toHaveBeenCalled()
    // Not a part of what is hydrated or written: a load leaves it where it was.
    useCommandBarStore.getState().hydrate({ collapsedSectionIds: [], announceSide: 'remote' } as never)
    expect(useCommandBarStore.getState().announceSide).toBe('local')
    expect('announceSide' in useCommandBarStore.getState().state).toBe(false)
    useCommandBarStore.getState().setAnnounceSide('all')
  })

  it('hydrate seeds collapsedSectionIds from disk and sets isLoaded', () => {
    useCommandBarStore.getState().hydrate({ collapsedSectionIds: ['a', 'b'] })
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual(['a', 'b'])
    expect(useCommandBarStore.getState().isLoaded).toBe(true)
  })

  it('hydrate with missing field defaults to empty array', () => {
    useCommandBarStore.getState().hydrate({})
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual([])
    expect(useCommandBarStore.getState().isLoaded).toBe(true)
  })

  it('hydrate normalises non-array collapsedSectionIds (corrupted config)', () => {
    // Simulating a hand-edited / corrupted commandBarUi.json where the
    // field came back as a string. Without the Array.isArray guard
    // toggleSection's later .filter() would throw at runtime.
    useCommandBarStore.getState().hydrate({ collapsedSectionIds: 'not-an-array' as unknown as string[] })
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual([])
    expect(useCommandBarStore.getState().isLoaded).toBe(true)
    // Confirm the now-normalised state survives a toggle without throwing.
    expect(() => useCommandBarStore.getState().toggleSection('sec-1')).not.toThrow()
  })

  it('toggleSection adds id when not present, removes when present', () => {
    useCommandBarStore.getState().toggleSection('sec-1')
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual(['sec-1'])

    useCommandBarStore.getState().toggleSection('sec-2')
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual(['sec-1', 'sec-2'])

    useCommandBarStore.getState().toggleSection('sec-1')
    expect(useCommandBarStore.getState().state.collapsedSectionIds).toEqual(['sec-2'])
  })

  it('toggleSection persists via debounced save on each change', () => {
    useCommandBarStore.getState().toggleSection('sec-x')
    expect(saveConfigDebounced).toHaveBeenCalledWith('commandBarUi', { collapsedSectionIds: ['sec-x'] })

    useCommandBarStore.getState().toggleSection('sec-x')
    expect(saveConfigDebounced).toHaveBeenLastCalledWith('commandBarUi', { collapsedSectionIds: [] })
  })

  it('isCollapsed reflects current set membership', () => {
    expect(useCommandBarStore.getState().isCollapsed('foo')).toBe(false)
    useCommandBarStore.getState().toggleSection('foo')
    expect(useCommandBarStore.getState().isCollapsed('foo')).toBe(true)
    useCommandBarStore.getState().toggleSection('foo')
    expect(useCommandBarStore.getState().isCollapsed('foo')).toBe(false)
  })
})

// 2.1.3-beta.37 (lane CBC): the command bar's Compact view, one switch in the
// bar's own menu, kept with the bar's other view state. Off is the shape the
// state had before Compact existed: the field is there only while it is on,
// so a file that never had it loads, and is written back, as it always was.
describe('useCommandBarStore: Compact', () => {
  const lastWrite = () => vi.mocked(saveConfigNow).mock.calls.at(-1)?.[1] as Record<string, unknown> | undefined

  beforeEach(() => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: false })
    vi.mocked(saveConfigNow).mockClear()
    vi.mocked(saveConfigDebounced).mockClear()
  })

  it('is off unless the file says true: a file with no compact field (or a damaged one) loads with nothing added', () => {
    expect('compact' in coerceCommandBarUi({ overflow: 'wrap2' })).toBe(false)
    for (const bad of ['yes', 1, null, {}, []]) expect('compact' in coerceCommandBarUi({ compact: bad } as never), String(bad)).toBe(false)
    expect(coerceCommandBarUi({ compact: true }).compact).toBe(true)
  })

  it('setCompact(true) turns it on and writes the whole state at once', () => {
    useCommandBarStore.getState().hydrate({ overflow: 'wrap2', collapsedSectionIds: ['a'], upgradeReviewVersion: 1 })
    useCommandBarStore.getState().setCompact(true)
    const state = useCommandBarStore.getState().state
    expect(state.compact).toBe(true)
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    expect(lastWrite()).toEqual({ ...state })
    expect(lastWrite()).toMatchObject({ compact: true, collapsedSectionIds: ['a'], upgradeReviewVersion: 1 })
  })

  it('is kept across a reload of the state: what was written loads as on', () => {
    useCommandBarStore.getState().setCompact(true)
    const onDisk = JSON.parse(JSON.stringify(lastWrite()))
    useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: false })
    expect(useCommandBarStore.getState().state.compact).toBeUndefined()
    useCommandBarStore.getState().hydrate(onDisk)
    expect(useCommandBarStore.getState().state.compact).toBe(true)
  })

  it('the bar\'s other writes keep it', () => {
    useCommandBarStore.getState().setCompact(true)
    useCommandBarStore.getState().setLastButtonKind('shell')
    expect(lastWrite()).toMatchObject({ compact: true, lastButtonKind: 'shell' })
    useCommandBarStore.getState().toggleSection('s-1')
    expect(vi.mocked(saveConfigDebounced).mock.calls.at(-1)?.[1]).toMatchObject({ compact: true, collapsedSectionIds: ['s-1'] })
  })

  it('setCompact(false) turns it off, back to the shape it had before it was ever on; the same value again writes nothing', () => {
    useCommandBarStore.getState().setCompact(false)
    expect(saveConfigNow).not.toHaveBeenCalled()
    useCommandBarStore.getState().setCompact(true)
    useCommandBarStore.getState().setCompact(false)
    expect('compact' in useCommandBarStore.getState().state).toBe(false)
    expect(saveConfigNow).toHaveBeenCalledTimes(2)
    expect(lastWrite()).toEqual(coerceCommandBarUi({}))
    useCommandBarStore.getState().hydrate(JSON.parse(JSON.stringify(lastWrite())))
    expect(useCommandBarStore.getState().state.compact).toBeUndefined()
  })
})

// 2.1.3-beta.38 (MENU38, PR 3): the bar is one row. The choice of one row or
// two rows (in Settings and in the bar's own menu) is gone. A file saved with
// two rows loads with everything else it holds; the choice is not kept, so
// that bar shows as one row with the rest in its band's "N more", and the
// next write leaves the old choice out of the file.
describe('useCommandBarStore: one row, no row choice', () => {
  const lastWrite = () => vi.mocked(saveConfigNow).mock.calls.at(-1)?.[1] as Record<string, unknown> | undefined

  beforeEach(() => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: false })
    vi.mocked(saveConfigNow).mockClear()
  })

  it('a file saved with two rows loads with everything else in it, and keeps no row choice', () => {
    const saved = { compact: true, collapsedSectionIds: ['a'], barCollapsed: true, upgradeReviewVersion: 1, hiddenCoreTools: { everywhere: ['logs'], bySession: { 's-1': ['snap'] } }, lastButtonKind: 'page' }
    useCommandBarStore.getState().hydrate({ ...saved, overflow: 'wrap2' })
    expect(useCommandBarStore.getState().isLoaded).toBe(true)
    expect('overflow' in useCommandBarStore.getState().state).toBe(false)
    expect(useCommandBarStore.getState().state).toEqual(saved)
    expect('overflow' in coerceCommandBarUi({ overflow: 'fold' })).toBe(false)
  })

  it('the next write leaves the old choice out of the file', () => {
    useCommandBarStore.getState().hydrate({ overflow: 'wrap2', collapsedSectionIds: ['a'] })
    useCommandBarStore.getState().setCompact(true)
    expect(lastWrite()).toEqual({ ...coerceCommandBarUi({}), collapsedSectionIds: ['a'], compact: true })
    expect('overflow' in lastWrite()!).toBe(false)
  })

  it('there is no row choice to set', () => {
    expect('setOverflow' in useCommandBarStore.getState()).toBe(false)
  })
})

// 2.1.3-beta.38 (CMD38, PR 1): the kind a NEW button opens on is the one
// picked last, kept with the bar's other preferences in command-bar-ui.json.
// Like Compact, the field is there only once a kind was picked, so a file that
// never had it loads, and is written back, as it always was; a value this
// build does not know is dropped (the dialog then opens on Prompt).
describe('useCommandBarStore: the last button kind', () => {
  const lastWrite = () => vi.mocked(saveConfigNow).mock.calls.at(-1)?.[1] as Record<string, unknown> | undefined

  beforeEach(() => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: false })
    vi.mocked(saveConfigNow).mockClear()
    vi.mocked(saveConfigDebounced).mockClear()
  })

  it('is absent unless the file holds one of the three kinds: a file without it (or with any other value) loads with nothing added', () => {
    expect('lastButtonKind' in coerceCommandBarUi({ overflow: 'wrap2' })).toBe(false)
    for (const bad of ['command', 'Prompt', '', 1, true, null, {}, ['prompt']]) {
      expect('lastButtonKind' in coerceCommandBarUi({ lastButtonKind: bad } as never), String(bad)).toBe(false)
    }
    for (const kind of ['prompt', 'shell', 'page'] as const) expect(coerceCommandBarUi({ lastButtonKind: kind }).lastButtonKind).toBe(kind)
  })

  it('setLastButtonKind writes the whole state at once, the bar\'s other fields kept', () => {
    useCommandBarStore.getState().hydrate({ overflow: 'wrap2', compact: true, collapsedSectionIds: ['a'], upgradeReviewVersion: 1 })
    useCommandBarStore.getState().setLastButtonKind('shell')
    const state = useCommandBarStore.getState().state
    expect(state.lastButtonKind).toBe('shell')
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    expect(lastWrite()).toEqual({ ...state })
    expect(lastWrite()).toMatchObject({ lastButtonKind: 'shell', compact: true, collapsedSectionIds: ['a'], upgradeReviewVersion: 1 })
  })

  it('the same kind again writes nothing; another kind replaces it', () => {
    useCommandBarStore.getState().setLastButtonKind('page')
    useCommandBarStore.getState().setLastButtonKind('page')
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    useCommandBarStore.getState().setLastButtonKind('prompt')
    expect(saveConfigNow).toHaveBeenCalledTimes(2)
    expect(lastWrite()).toMatchObject({ lastButtonKind: 'prompt' })
  })

  it('is kept across a reload of the state, and by the bar\'s other writes', () => {
    useCommandBarStore.getState().setLastButtonKind('shell')
    const onDisk = JSON.parse(JSON.stringify(lastWrite()))
    useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: false })
    expect(useCommandBarStore.getState().state.lastButtonKind).toBeUndefined()
    useCommandBarStore.getState().hydrate(onDisk)
    expect(useCommandBarStore.getState().state.lastButtonKind).toBe('shell')
    useCommandBarStore.getState().setCompact(true)
    expect(lastWrite()).toMatchObject({ lastButtonKind: 'shell', compact: true })
    useCommandBarStore.getState().toggleSection('s-1')
    expect(vi.mocked(saveConfigDebounced).mock.calls.at(-1)?.[1]).toMatchObject({ lastButtonKind: 'shell', collapsedSectionIds: ['s-1'] })
  })
})
