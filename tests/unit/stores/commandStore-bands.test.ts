/**
 * The store rules the one-row bar leans on (ADR-018 D6, D7):
 *   - moveCommand rewrites ONLY the target band's ordinals, `beforeId` null
 *     means the end of the band, and a move INTO the other band is the scope
 *     change the bar has already confirmed (config band takes `configId`,
 *     Global clears it); it persists at once -- a drag is a deliberate act;
 *   - setCommandSection is the only path that writes `sectionId`, and clears it;
 *   - togglePinned flips and UN-sets (never leaves `pinned: false` litter);
 *   - clearReview drops the upgrade tag and writes nothing when there was none.
 * The bar's own tests mock this store wholesale, so these rules live here.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(() => Promise.resolve(true)), saveConfigDebounced: vi.fn() }))

const { useCommandStore, bandMembers } = await import('../../../src/renderer/stores/commandStore')
const { saveConfigNow } = await import('../../../src/renderer/utils/config-saver')
type CustomCommand = import('../../../src/renderer/stores/commandStore').CustomCommand

const cmd = (id: string, over: Partial<CustomCommand> = {}): CustomCommand => ({ id, label: id, prompt: 'x', scope: 'global', ...over })
const byId = (id: string) => useCommandStore.getState().commands.find((c) => c.id === id)!
const orderOf = (ids: string[]) => ids.map((id) => [id, byId(id).order])

beforeEach(() => {
  useCommandStore.setState({
    commands: [
      cmd('g1', { order: 0 }), cmd('g2', { order: 1 }), cmd('g3', { order: 2 }),
      cmd('c1', { scope: 'config', configId: 'cfg', order: 0 }), cmd('c2', { scope: 'config', configId: 'cfg', order: 1 }),
      cmd('o1', { scope: 'config', configId: 'other', order: 0 }),
    ],
    sections: [],
    isLoaded: true,
  })
  vi.mocked(saveConfigNow).mockClear()
})

describe('moveCommand -- within a band', () => {
  it('puts the moved chip before the named one and renumbers only that band', () => {
    useCommandStore.getState().moveCommand('g3', 'g1', 'global')
    expect(orderOf(['g3', 'g1', 'g2'])).toEqual([['g3', 0], ['g1', 1], ['g2', 2]])
    // The Session bands are untouched -- their ordinals and scope as before.
    expect(orderOf(['c1', 'c2', 'o1'])).toEqual([['c1', 0], ['c2', 1], ['o1', 0]])
    expect(byId('g3').scope).toBe('global')
  })

  it('beforeId null means the end of the band', () => {
    useCommandStore.getState().moveCommand('g1', null, 'global')
    expect(orderOf(['g2', 'g3', 'g1'])).toEqual([['g2', 0], ['g3', 1], ['g1', 2]])
  })

  it('persists at once, once, under the commands key', () => {
    useCommandStore.getState().moveCommand('g1', null, 'global')
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    expect(vi.mocked(saveConfigNow).mock.calls[0][0]).toBe('commands')
  })

  it('an unknown id changes nothing and writes nothing', () => {
    const before = useCommandStore.getState().commands
    useCommandStore.getState().moveCommand('nope', null, 'global')
    expect(useCommandStore.getState().commands).toBe(before)
    expect(saveConfigNow).not.toHaveBeenCalled()
  })
})

describe('moveCommand -- across bands is the confirmed scope change', () => {
  it('Session → Global: becomes global, loses its configId, takes its place in the Global band', () => {
    useCommandStore.getState().moveCommand('c1', 'g2', 'global', 'cfg')
    const c1 = byId('c1')
    expect(c1.scope).toBe('global')
    expect(c1.configId).toBeUndefined()
    expect(orderOf(['g1', 'c1', 'g2', 'g3'])).toEqual([['g1', 0], ['c1', 1], ['g2', 2], ['g3', 3]])
    // The band it left keeps its own ordinals; nothing else re-scoped.
    expect(byId('c2').scope).toBe('config')
    expect(byId('c2').order).toBe(1)
  })

  it('Global → Session: becomes config-scoped TO THAT CONFIG and joins the end of its band', () => {
    useCommandStore.getState().moveCommand('g2', null, 'config', 'cfg')
    const g2 = byId('g2')
    expect(g2.scope).toBe('config')
    expect(g2.configId).toBe('cfg')
    expect(orderOf(['c1', 'c2', 'g2'])).toEqual([['c1', 0], ['c2', 1], ['g2', 2]])
    // Another config's band is not touched.
    expect(byId('o1').order).toBe(0)
    expect(byId('o1').configId).toBe('other')
  })

  it('#399: Global → Session ends "Send to every open session", so a move back to Global does not bring it back unasked', () => {
    useCommandStore.getState().updateCommand('g2', { broadcast: true })
    useCommandStore.getState().moveCommand('g2', null, 'config', 'cfg')
    expect(byId('g2').broadcast).toBeUndefined()
    useCommandStore.getState().moveCommand('g2', null, 'global')
    expect(byId('g2').broadcast).toBeUndefined()
  })

  it('#399: a move within the Global band keeps it', () => {
    useCommandStore.getState().updateCommand('g2', { broadcast: true })
    useCommandStore.getState().moveCommand('g2', 'g1', 'global')
    expect(byId('g2').broadcast).toBe(true)
  })
})

describe('setCommandSection', () => {
  it('is the one writer of sectionId, and undefined clears it', () => {
    useCommandStore.getState().setCommandSection('g1', 'sec-a')
    expect(byId('g1').sectionId).toBe('sec-a')
    useCommandStore.getState().setCommandSection('g1', undefined)
    expect(byId('g1').sectionId).toBeUndefined()
    expect(saveConfigNow).toHaveBeenCalledTimes(2)
  })
})

describe('togglePinned', () => {
  it('pins, then UN-sets rather than writing pinned:false', () => {
    useCommandStore.getState().togglePinned('g1')
    expect(byId('g1').pinned).toBe(true)
    useCommandStore.getState().togglePinned('g1')
    expect(byId('g1').pinned).toBeUndefined()
    expect('pinned' in byId('g1') ? byId('g1').pinned : undefined).toBeUndefined()
  })
})

describe('clearReview', () => {
  it('drops the tag and persists; with no tag it changes nothing and writes nothing', () => {
    useCommandStore.setState({ commands: [cmd('r1', { needsReview: ['secret-like-arg'] }), cmd('r2')] })
    useCommandStore.getState().clearReview('r1')
    expect(byId('r1').needsReview).toBeUndefined()
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    const before = useCommandStore.getState().commands
    useCommandStore.getState().clearReview('r2')
    expect(useCommandStore.getState().commands).toBe(before)
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
  })
})

describe('addCommand', () => {
  it('goes to the END of its own band', () => {
    useCommandStore.getState().addCommand(cmd('c3', { scope: 'config', configId: 'cfg' }))
    expect(byId('c3').order).toBe(2)
    useCommandStore.getState().addCommand(cmd('g4'))
    expect(byId('g4').order).toBe(3)
  })
})

describe('Selected configs (2.1.3-beta.38): the store reads the show rule', () => {
  it('getCommandsForSession holds a Selected configs button on each config it lists, and on no other', () => {
    useCommandStore.getState().hydrate([...useCommandStore.getState().commands, cmd('l1', { scope: 'config', configId: 'other', configIds: ['other', 'cfg'] })])
    const ids = (c?: string) => useCommandStore.getState().getCommandsForSession(c).map((x) => x.id)
    expect(ids('cfg')).toContain('l1')
    expect(ids('other')).toContain('l1')
    expect(ids('elsewhere')).not.toContain('l1')
    expect(ids(undefined)).toEqual(['g1', 'g2', 'g3'])
  })

  it('a new Selected configs button goes to the END of every band it shows in, with one order number', () => {
    useCommandStore.getState().addCommand(cmd('c3', { scope: 'config', configId: 'cfg' }))
    expect(byId('c3').order).toBe(2)
    useCommandStore.getState().addCommand(cmd('l1', { scope: 'config', configId: 'other', configIds: ['other', 'cfg'] }))
    expect(byId('l1').order).toBe(3)
    expect(bandMembers(useCommandStore.getState().commands, 'config', 'other').map((c) => c.id)).toEqual(['o1', 'l1'])
  })
})

describe('Selected configs (2.1.3-beta.38): moveCommand', () => {
  /** A button for `other` and `cfg`, last in cfg's band. */
  const listed = () => cmd('l1', { scope: 'config', configId: 'other', configIds: ['other', 'cfg'], order: 2 })
  beforeEach(() => { useCommandStore.getState().hydrate([...useCommandStore.getState().commands, listed()]) })

  it('a move inside a band the button already shows in only reorders: a list button keeps its list and its first config', () => {
    useCommandStore.getState().moveCommand('l1', 'c1', 'config', 'cfg')
    expect(byId('l1')).toMatchObject({ scope: 'config', configId: 'other', configIds: ['other', 'cfg'] })
    expect(orderOf(['l1', 'c1', 'c2'])).toEqual([['l1', 0], ['c1', 1], ['c2', 2]])
    // One order number: the drag in cfg's band moved it in other's band too,
    // from after o1 (2) to beside it (0, o1's own; array position breaks the tie).
    expect(bandMembers(useCommandStore.getState().commands, 'config', 'other').map((c) => [c.id, c.order])).toEqual([['o1', 0], ['l1', 0]])
  })

  it('a move inside its own band leaves a This config only button as it was', () => {
    useCommandStore.getState().moveCommand('c2', 'c1', 'config', 'cfg')
    expect(byId('c2')).toMatchObject({ scope: 'config', configId: 'cfg' })
    expect('configIds' in byId('c2')).toBe(false)
  })

  it('to All configs: both configId and the list are cleared', () => {
    useCommandStore.getState().moveCommand('l1', null, 'global', 'cfg')
    expect(byId('l1').scope).toBe('global')
    expect(byId('l1').configId).toBeUndefined()
    expect(byId('l1').configIds).toBeUndefined()
  })

  it('from All configs into a config\'s band: This config only there, any list cleared', () => {
    useCommandStore.getState().updateCommand('g1', { configIds: ['other', 'cfg'] })
    useCommandStore.getState().moveCommand('g1', null, 'config', 'cfg')
    expect(byId('g1')).toMatchObject({ scope: 'config', configId: 'cfg' })
    expect(byId('g1').configIds).toBeUndefined()
  })
})

describe('Selected configs (2.1.3-beta.38): a config\'s delete', () => {
  beforeEach(() => {
    useCommandStore.getState().hydrate([
      ...useCommandStore.getState().commands,
      cmd('l3', { scope: 'config', configId: 'other', configIds: ['other', 'cfg', 'third'], order: 3 }),
      cmd('l2', { scope: 'config', configId: 'cfg', configIds: ['cfg', 'third'], order: 4 }),
    ])
    vi.mocked(saveConfigNow).mockClear()
  })

  it('a button only in it goes, and is handed back so its secret goes too', () => {
    const removed = useCommandStore.getState().forgetConfig('other')
    expect(removed.map((c) => c.id)).toEqual(['o1'])
    expect(useCommandStore.getState().commands.some((c) => c.id === 'o1')).toBe(false)
  })

  it('a list loses that id, configId moving to the next', () => {
    useCommandStore.getState().forgetConfig('other')
    expect(byId('l3')).toMatchObject({ scope: 'config', configId: 'cfg', configIds: ['cfg', 'third'] })
  })

  it('a list left with one is This config only for it', () => {
    useCommandStore.getState().forgetConfig('cfg')
    expect(byId('l2')).toMatchObject({ scope: 'config', configId: 'third' })
    expect(byId('l2').configIds).toBeUndefined()
    expect(byId('l3')).toMatchObject({ configId: 'other', configIds: ['other', 'third'] })
    // cfg's own buttons went; the All configs buttons stay as they were.
    expect(useCommandStore.getState().commands.map((c) => c.id)).toEqual(['g1', 'g2', 'g3', 'o1', 'l3', 'l2'])
  })

  it('writes once, and nothing when no button names the config', () => {
    useCommandStore.getState().forgetConfig('cfg')
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
    const before = useCommandStore.getState().commands
    expect(useCommandStore.getState().forgetConfig('nowhere')).toEqual([])
    expect(useCommandStore.getState().commands).toBe(before)
    expect(saveConfigNow).toHaveBeenCalledTimes(1)
  })

  it('the sidebar\'s config delete goes through it, and deletes the secrets of the buttons it hands back only', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/Sidebar.tsx'), 'utf8')
    const body = src.slice(src.indexOf('const handleDeleteConfig'), src.indexOf('/** Returns the new session\'s id'))
    expect(body).toMatch(/forgetConfig\(configId\)/)
    expect(body).not.toMatch(/removeCommand\(/)
    expect(body).not.toMatch(/c\.configId === configId/)
  })
})

// 2.1.3-beta.42 (lane ASKS41, #819): a broadcast button's saved side. The
// field is `broadcastTo`, 'local' or 'remote', absent for all; one reader
// (lib/commandBroadcast savedBroadcastSide) and every path that copies or
// rewrites a button below. Not in this build: an export or import of buttons
// (Settings > Commands lists none; commands.json is the one carrier, read
// whole by hydrateStores), and a copy of a config's buttons with the config.
describe('a broadcast button\'s saved side (#819): every path that writes or copies a button', () => {
  const payload = (): CustomCommand[] => vi.mocked(saveConfigNow).mock.calls.filter((c) => c[0] === 'commands').at(-1)![1] as CustomCommand[]
  /** What commands.json would hold: the saved list as JSON, read back. */
  const onDisk = (id: string): Record<string, unknown> => (JSON.parse(JSON.stringify(payload())) as Array<Record<string, unknown>>).find((c) => c.id === id)!

  it('add: a new button that names its side is saved and read back with it', () => {
    useCommandStore.getState().addCommand(cmd('n1', { broadcast: true, broadcastTo: 'remote' }))
    expect(onDisk('n1')).toMatchObject({ broadcast: true, broadcastTo: 'remote' })
  })

  it('edit (the dialog\'s save merges): a new side replaces the old, and all (absent) removes it from the saved file', () => {
    useCommandStore.getState().updateCommand('g1', { broadcast: true, broadcastTo: 'local' })
    expect(onDisk('g1')).toMatchObject({ broadcast: true, broadcastTo: 'local' })
    useCommandStore.getState().updateCommand('g1', { broadcast: true, broadcastTo: 'remote' })
    expect(onDisk('g1').broadcastTo).toBe('remote')
    useCommandStore.getState().updateCommand('g1', { broadcast: true, broadcastTo: undefined })
    expect(onDisk('g1')).not.toHaveProperty('broadcastTo')
    expect(onDisk('g1').broadcast).toBe(true)
  })

  it('an edit of something else leaves the side as it was', () => {
    useCommandStore.getState().updateCommand('g1', { broadcast: true, broadcastTo: 'remote' })
    useCommandStore.getState().updateCommand('g1', { label: 'Renamed', color: '#A6E3A1' })
    expect(onDisk('g1')).toMatchObject({ label: 'Renamed', broadcast: true, broadcastTo: 'remote' })
  })

  it('a move within the Global band keeps the side; a drag only reorders', () => {
    useCommandStore.getState().updateCommand('g2', { broadcast: true, broadcastTo: 'local' })
    useCommandStore.getState().moveCommand('g2', 'g1', 'global')
    expect(onDisk('g2')).toMatchObject({ broadcast: true, broadcastTo: 'local' })
  })

  it('a move to the Session band ends the option and its side together, and a move back does not bring either back unasked', () => {
    useCommandStore.getState().updateCommand('g2', { broadcast: true, broadcastTo: 'remote' })
    useCommandStore.getState().moveCommand('g2', null, 'config', 'cfg')
    expect(onDisk('g2')).not.toHaveProperty('broadcast')
    expect(onDisk('g2')).not.toHaveProperty('broadcastTo')
    useCommandStore.getState().moveCommand('g2', null, 'global')
    expect(onDisk('g2')).not.toHaveProperty('broadcast')
    expect(onDisk('g2')).not.toHaveProperty('broadcastTo')
  })

  it('a move of another button never touches this one\'s side', () => {
    useCommandStore.getState().updateCommand('g1', { broadcast: true, broadcastTo: 'remote' })
    useCommandStore.getState().moveCommand('g3', null, 'config', 'cfg')
    expect(onDisk('g1')).toMatchObject({ broadcast: true, broadcastTo: 'remote' })
  })

  describe('load: commands.json read by hydrateStores', () => {
    const saves: Array<{ key: string; data: unknown }> = []
    beforeEach(() => {
      saves.length = 0
      ;(globalThis as any).window.electronAPI = {
        config: { save: vi.fn((key: string, data: unknown) => { saves.push({ key, data }); return Promise.resolve(true) }) },
      }
    })

    it('a stored side loads as stored, an unknown value is kept as it is for the reader to refuse, and nothing is written', async () => {
      const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')
      const { savedBroadcastSide } = await import('../../../src/renderer/lib/commandBroadcast')
      const base = { prompt: 'review the diff', scope: 'global', kind: 'prompt', target: 'claude', broadcast: true }
      hydrateStores({
        commands: [
          { ...base, id: 'a', label: 'A', order: 0, broadcastTo: 'remote' },
          { ...base, id: 'b', label: 'B', order: 1, broadcastTo: 'local' },
          { ...base, id: 'c', label: 'C', order: 2 },
          { ...base, id: 'd', label: 'D', order: 3, broadcastTo: 'both' },
          { ...base, id: 'e', label: 'E', order: 4, broadcastTo: ['remote'] },
        ],
        commandBarUi: { upgradeReviewVersion: 1 },
      })
      await Promise.resolve()
      expect(saves.filter((s) => s.key === 'commands')).toEqual([])
      const loaded = useCommandStore.getState().commands
      expect(loaded.map((c) => savedBroadcastSide(c))).toEqual(['remote', 'local', 'all', 'all', 'all'])
    })
  })
})
