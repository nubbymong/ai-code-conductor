// 2.1.3-beta.44, lane SIDE44: when the mapping of sections into groups is written. Nothing at the start. The first change to
// the configs or the groups writes what the panel shows first (the groups, then the configs, then the mark in the app's own
// file), each only when the one before is on the disk, and the change after them. A stop anywhere is finished by the next
// start; a start that finds the mark reads no section; config-sections.json is never written.
import { describe, it, expect, beforeEach, vi } from 'vitest'

/** The files of the configuration folder, as text. */
const disk = new Map<string, string>()
const WATCHED = ['configGroups', 'configs', 'appMeta', 'configSections']
/** Each write of a watched file, in the order it was asked for. */
let asked: Array<{ key: string; data: unknown }> = []
/** How many writes of the watched files still reach the disk: after that, the app is as good as stopped. */
let reaching = Number.POSITIVE_INFINITY

const save = vi.fn(async (key: string, data: unknown): Promise<boolean> => {
  if (WATCHED.includes(key)) {
    asked.push({ key, data: structuredClone(data) })
    if (reaching <= 0) return false
    reaching -= 1
  }
  disk.set(key, JSON.stringify(data))
  return true
})
;(globalThis as any).window = { electronAPI: { config: { save } } }

const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')
const { flushPendingConfigSaves } = await import('../../../src/renderer/utils/config-saver')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useConfigWriteLockStore } = await import('../../../src/renderer/stores/configWriteLockStore')

const cfg = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, workingDirectory: 'F:/made-up', color: '#89b4fa', sessionType: 'local', ...extra })
const SECTIONS = [{ id: 's1', name: 'Platform' }, { id: 's2', name: 'Website', collapsed: true }]
const GROUPS = [{ id: 'gx', name: 'Other' }, { id: 'g1', name: 'Api', sectionId: 's1' }]
const CONFIGS = [cfg('l1', { sectionId: 's1' }), cfg('a', { groupId: 'g1' }), cfg('w', { sectionId: 's2' }), cfg('x', { groupId: 'gx' }), cfg('u')]

function put(files: Record<string, unknown>): void {
  disk.clear()
  for (const [k, v] of Object.entries(files)) disk.set(k, JSON.stringify(v))
}
const filesWithSections = () => put({ configs: CONFIGS, configGroups: GROUPS, configSections: SECTIONS, appMeta: { lastSeenVersion: '2.1.3-beta.43' } })

/** A start of the app over the folder as it is. */
function start(): void {
  reaching = Number.POSITIVE_INFINITY
  hydrateStores(Object.fromEntries([...disk].map(([k, v]) => [k, JSON.parse(v)])))
  asked = []
}
const read = (key: string): any => JSON.parse(disk.get(key) ?? 'null')
/** What the panel shows: the groups, and which group each config stands in. */
const panel = () => ({
  groups: useConfigStore.getState().groups.map((g) => [g.id, g.name, g.collapsed === true]),
  configs: useConfigStore.getState().configs.map((c) => [c.id, c.groupId ?? null]),
})
const SHOWN = {
  groups: [['g1', 'Api', false], ['section-s1', 'Platform', false], ['section-s2', 'Website', true], ['gx', 'Other', false]],
  configs: [['l1', 'section-s1'], ['a', 'g1'], ['w', 'section-s2'], ['x', 'gx'], ['u', null]],
}
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) }

beforeEach(() => {
  useConfigWriteLockStore.getState().unlock()
  useAppMetaStore.getState().hydrate({})
  asked = []
  filesWithSections()
})

describe('at a start', () => {
  it('the panel shows the mapped lists and no file is written', async () => {
    const before = new Map(disk)
    start()
    await settle()
    expect(panel()).toEqual(SHOWN)
    for (const key of WATCHED) expect(disk.get(key), key).toBe(before.get(key))
  })

  it('with the mark, no section is read', () => {
    put({ configs: CONFIGS, configGroups: GROUPS, configSections: SECTIONS, appMeta: { sectionsFolded: true } })
    start()
    expect(panel().groups.map((g) => g[0])).toEqual(['gx', 'g1'])
  })
})

describe('the first change writes what the panel shows, then itself', () => {
  it('the groups, the configs, the mark and then the change, and nothing more the second time', async () => {
    start()
    const shown = structuredClone({ configs: useConfigStore.getState().configs, groups: useConfigStore.getState().groups })
    useConfigStore.getState().updateConfig('u', { label: 'Renamed' })
    await settle()
    expect(asked.map((w) => w.key)).toEqual(['configGroups', 'configs', 'appMeta', 'configs'])
    expect(asked[0].data).toEqual(JSON.parse(JSON.stringify(shown.groups)))
    expect(asked[1].data).toEqual(JSON.parse(JSON.stringify(shown.configs)))
    expect(read('appMeta')).toEqual({ lastSeenVersion: '2.1.3-beta.43', sectionsFolded: true })
    expect(read('configs').find((c: any) => c.id === 'u').label).toBe('Renamed')
    asked = []
    useConfigStore.getState().renameGroup('gx', 'Again')
    await settle()
    expect(asked.map((w) => w.key)).toEqual(['configGroups'])
  })

  it('a second change made while those are under way is written after them, in its turn', async () => {
    start()
    useConfigStore.getState().updateConfig('u', { label: 'First' })
    useConfigStore.getState().updateConfig('x', { label: 'Second' })
    await settle()
    expect(asked.map((w) => w.key)).toEqual(['configGroups', 'configs', 'appMeta', 'configs', 'configs'])
    const labels = Object.fromEntries(read('configs').map((c: any) => [c.id, c.label]))
    expect([labels.u, labels.x]).toEqual(['First', 'Second'])
  })

  it('a change that writes both files', async () => {
    start()
    useConfigStore.getState().removeGroup('section-s1')
    await settle()
    expect(asked.map((w) => w.key)).toEqual(['configGroups', 'configs', 'appMeta', 'configs', 'configGroups'])
    start()
    expect(panel().groups.map((g) => g[0])).toEqual(['g1', 'section-s2', 'gx'])
    expect(panel().configs.find((c) => c[0] === 'l1')).toEqual(['l1', null])
  })

  it('a quit at once waits for them: the change is on the disk when the writes are flushed', async () => {
    start()
    useConfigStore.getState().toggleGroupCollapsed('gx')
    await flushPendingConfigSaves()
    expect(read('appMeta').sectionsFolded).toBe(true)
    expect(read('configGroups').find((g: any) => g.id === 'gx').collapsed).toBe(true)
  })
})

describe('a stop part way, and the next start', () => {
  for (const [after, what] of [[0, 'before the first write'], [1, 'after the groups'], [2, 'after the configs'], [3, 'after the mark']] as const) {
    it(`${what}: the same panel, and nothing loose that was not`, async () => {
      start()
      reaching = after
      useConfigStore.getState().updateConfig('u', { label: 'Lost with the stop' })
      await settle()
      start()
      await settle()
      expect(panel()).toEqual(SHOWN)
      expect(read('appMeta').sectionsFolded === true).toBe(after === 3)
    })
  }

  it('a write that fails does not drop the change, marks nothing, and the next change writes it all', async () => {
    start()
    save.mockImplementationOnce(async () => false).mockImplementationOnce(async () => false)
    useConfigStore.getState().updateConfig('u', { label: 'Kept' })
    await settle()
    expect(read('configs').find((c: any) => c.id === 'u').label).toBe('Kept')
    expect(read('appMeta').sectionsFolded).toBeUndefined()
    start()
    expect(panel()).toEqual(SHOWN)
    useConfigStore.getState().renameGroup('gx', 'Then')
    await settle()
    expect(read('appMeta').sectionsFolded).toBe(true)
  })
})

describe('what is never written', () => {
  it('while the configs may not be written, nothing is written and nothing is marked', async () => {
    start()
    const before = new Map(disk)
    useConfigWriteLockStore.getState().lock('a read failed')
    useConfigStore.getState().updateConfig('u', { label: 'Not saved' })
    await settle()
    expect(asked).toEqual([])
    expect(useAppMetaStore.getState().meta.sectionsFolded).toBeUndefined()
    for (const key of WATCHED) expect(disk.get(key), key).toBe(before.get(key))
    useConfigWriteLockStore.getState().unlock()
    useConfigStore.getState().updateConfig('u', { label: 'Saved' })
    await settle()
    expect(asked.map((w) => w.key).slice(0, 3)).toEqual(['configGroups', 'configs', 'appMeta'])
  })

  it('config-sections.json has the same bytes after everything, and every record keeps its sectionId', async () => {
    const bytes = disk.get('configSections')
    start()
    useConfigStore.getState().updateConfig('u', { label: 'One' })
    useConfigStore.getState().removeGroup('section-s1')
    await settle()
    start()
    useConfigStore.getState().renameGroup('gx', 'Two')
    await settle()
    expect(disk.get('configSections')).toBe(bytes)
    expect(read('configs').filter((c: any) => c.sectionId).map((c: any) => [c.id, c.sectionId])).toEqual([['l1', 's1'], ['w', 's2']])
    expect(read('configGroups').find((g: any) => g.id === 'g1').sectionId).toBe('s1')
  })

  it('no file of sections: a change is written as ever, and nothing is marked', async () => {
    put({ configs: [cfg('u')], configGroups: [], appMeta: {} })
    start()
    useConfigStore.getState().updateConfig('u', { label: 'One' })
    await settle()
    expect(asked.map((w) => w.key)).toEqual(['configs'])
  })
})
