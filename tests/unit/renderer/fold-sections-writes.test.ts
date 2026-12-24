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

// The way back. What 2.1.2 and the older betas draw from a folder, as the rules they read it by: each section of
// config-sections.json with the groups that name it and the configs in no group that name it; then the groups that name
// none of them; then the rest. Their hydration takes the three files as they are.
describe('an older build reads the same folder', () => {
  const olderBuild = () => {
    const sections: Array<{ id: string; name: string }> = read('configSections')
    const groups: Array<{ id: string; name: string; sectionId?: string }> = read('configGroups')
    const configs: Array<{ id: string; groupId?: string; sectionId?: string }> = read('configs')
    const known = new Set(sections.map((x) => x.id))
    const inGroup = (id: string) => configs.filter((c) => c.groupId === id).map((c) => c.id)
    const loose = (c: { groupId?: string }) => !c.groupId || !groups.some((g) => g.id === c.groupId)
    return {
      sections: sections.map((x) => ({
        name: x.name,
        groups: groups.filter((g) => g.sectionId === x.id).map((g) => [g.name, inGroup(g.id)]),
        loose: configs.filter((c) => !c.groupId && c.sectionId === x.id).map((c) => c.id),
      })),
      outside: groups.filter((g) => !g.sectionId || !known.has(g.sectionId)).map((g) => [g.name, inGroup(g.id)]),
      rest: configs.filter((c) => loose(c) && !(c.sectionId && known.has(c.sectionId))).map((c) => c.id),
    }
  }
  const BEFORE = {
    sections: [
      { name: 'Platform', groups: [['Api', ['a']]], loose: ['l1'] },
      { name: 'Website', groups: [], loose: ['w'] },
    ],
    outside: [['Other', ['x']]],
    rest: ['u'],
  }

  it('before this build, after its first change, and back again', async () => {
    expect(olderBuild()).toEqual(BEFORE)

    start()
    useConfigStore.getState().renameGroup('gx', 'Kept')
    await settle()
    // Every group that had a section is still in it; the new groups stand beside them, outside any section, and hold the
    // configs that were loose in one: nothing is lost.
    expect(olderBuild()).toEqual({
      sections: [
        { name: 'Platform', groups: [['Api', ['a']]], loose: [] },
        { name: 'Website', groups: [], loose: [] },
      ],
      outside: [['Platform', ['l1']], ['Website', ['w']], ['Kept', ['x']]],
      rest: ['u'],
    })

    // The older build moves a group and a loose config into a section, and saves as it does.
    disk.set('configGroups', JSON.stringify(read('configGroups').map((g: any) => (g.id === 'gx' ? { ...g, sectionId: 's2' } : g))))
    disk.set('configs', JSON.stringify(read('configs').map((c: any) => (c.id === 'u' ? { ...c, sectionId: 's2' } : c))))

    // Back in this build: the mark is there, so the groups are as they were left, and nothing is mapped again.
    start()
    expect(panel()).toEqual({
      groups: [['g1', 'Api', false], ['section-s1', 'Platform', false], ['section-s2', 'Website', true], ['gx', 'Kept', false]],
      configs: [['l1', 'section-s1'], ['a', 'g1'], ['w', 'section-s2'], ['x', 'gx'], ['u', null]],
    })
  })
})
