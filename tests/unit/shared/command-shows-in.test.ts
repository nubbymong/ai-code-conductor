/**
 * Where a command button shows: ONE rule, read by the renderer (the bar's
 * bands, the store) and by main (which button secrets enter a shell's
 * environment), 2.1.3-beta.38 (Selected configs).
 *
 * A button shows in config C when its scope is 'global'; or its scope is
 * 'config', C is a string, and C is in its list when it has one, else C
 * equals its configId. A list is read only when it is an array of two or more
 * strings (the first 256 read) whose first entry is the button's configId, as
 * every record this build writes has it. A list whose first entry is not
 * configId was left by a build that does not know the list, when it moved or
 * edited the button: its configId is then the user's last pick, and decides.
 *
 * The table is run through the rule itself, and as the renderer and main
 * call it: a reader held to the table is held to every row of it, so the bar
 * and main cannot disagree on any record. Main reads the commands file from
 * disk, any shape, so the rows include shapes no build writes.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

const { showsInConfig, configListOf, configsShownIn, SHOWS_IN_LIST_MAX } = await import('../../../src/shared/command-shows-in')
const { bandMembers } = await import('../../../src/renderer/lib/command-bands')
const { useCommandStore } = await import('../../../src/renderer/stores/commandStore')
const { collectCommandSecrets } = await import('../../../src/main/command-secrets')
type CustomCommand = import('../../../src/renderer/stores/commandStore').CustomCommand

const LIST = { scope: 'config', configId: 'cfgA', configIds: ['cfgA', 'cfgB'] }
const filler = (n: number) => Array.from({ length: n }, (_, i) => `cfgX${i}`)

/** [what it is, the record's show fields, the tab's config, shows there?] */
type Row = [string, Record<string, unknown>, string | undefined, boolean]
const ROWS: Row[] = [
  ['All configs, on a config', { scope: 'global' }, 'cfgA', true],
  ['All configs, on a tab with no config', { scope: 'global' }, undefined, true],
  ['This config only, on its config', { scope: 'config', configId: 'cfgA' }, 'cfgA', true],
  ['This config only, on another config', { scope: 'config', configId: 'cfgA' }, 'cfgB', false],
  ['This config only, on a tab with no config', { scope: 'config', configId: 'cfgA' }, undefined, false],
  ['Selected configs, on its first config', LIST, 'cfgA', true],
  ['Selected configs, on its second config', LIST, 'cfgB', true],
  ['Selected configs, on a config it does not list', LIST, 'cfgC', false],
  ['Selected configs, on a tab with no config', LIST, undefined, false],
  ['a list whose configId is not its first entry (an older build re-picked it): its configId decides', { scope: 'config', configId: 'cfgA', configIds: ['cfgB', 'cfgC'] }, 'cfgA', true],
  ['… and the stale list shows it in none of its configs', { scope: 'config', configId: 'cfgA', configIds: ['cfgB', 'cfgC'] }, 'cfgC', false],
  ['an older build moved a list button into another config\'s band: only there', { scope: 'config', configId: 'cfgC', configIds: ['cfgA', 'cfgB'] }, 'cfgC', true],
  ['… and not in the configs its stale list names', { scope: 'config', configId: 'cfgC', configIds: ['cfgA', 'cfgB'] }, 'cfgA', false],
  ['a list that names its configId second is not a list', { scope: 'config', configId: 'cfgB', configIds: ['cfgA', 'cfgB'] }, 'cfgA', false],
  ['a list with no configId shows nowhere', { scope: 'config', configIds: ['cfgA', 'cfgB'] }, 'cfgA', false],
  ['a list on an All configs button is not read: it shows everywhere', { scope: 'global', configIds: ['cfgA'] }, 'cfgZ', true],
  ['an empty list: its configId', { scope: 'config', configId: 'cfgA', configIds: [] }, 'cfgA', true],
  ['an empty list is no wider than its configId', { scope: 'config', configId: 'cfgA', configIds: [] }, 'cfgB', false],
  ['a list of one entry is its configId', { scope: 'config', configId: 'cfgA', configIds: ['cfgA'] }, 'cfgA', true],
  ['… and no wider', { scope: 'config', configId: 'cfgA', configIds: ['cfgA'] }, 'cfgB', false],
  ['a list that is a string is not a list: its configId', { scope: 'config', configId: 'cfgA', configIds: 'cfgB' }, 'cfgA', true],
  ['… and the string names nothing', { scope: 'config', configId: 'cfgA', configIds: 'cfgB' }, 'cfgB', false],
  ['a list that is an object is not a list', { scope: 'config', configId: 'cfgA', configIds: { 0: 'cfgB', length: 1 } }, 'cfgB', false],
  ['a list entry that is a number never matches', { scope: 'config', configId: 'cfgA', configIds: ['cfgA', 42] }, '42', false],
  ['a list entry that is an array never matches', { scope: 'config', configId: 'cfgA', configIds: ['cfgA', ['cfgB']] }, 'cfgB', false],
  ['a list of one string among others is its configId', { scope: 'config', configId: 'cfgA', configIds: ['cfgA', 42] }, 'cfgA', true],
  ['a list of no strings is not a list: its configId', { scope: 'config', configId: 'cfgA', configIds: [null, 7, {}] }, 'cfgA', true],
  ['… and no wider', { scope: 'config', configId: 'cfgA', configIds: [null, 7, {}] }, 'cfgB', false],
  ['the 256th entry is read', { scope: 'config', configId: 'cfgA', configIds: ['cfgA', ...filler(254), 'cfgB'] }, 'cfgB', true],
  ['the 257th entry is not', { scope: 'config', configId: 'cfgA', configIds: ['cfgA', ...filler(255), 'cfgB'] }, 'cfgB', false],
  ['a configId that is not a string matches nothing', { scope: 'config', configId: 42 }, '42', false],
  ['a config button with no configId, on a tab with no config', { scope: 'config' }, undefined, false],
  ['a scope neither word names', { scope: 'session', configId: 'cfgA' }, 'cfgA', false],
  ['no scope', { configId: 'cfgA' }, 'cfgA', false],
]

/** A record built round the show fields (the renderer's readers take a CustomCommand). */
const record = (fields: Record<string, unknown>, id = 'abc123'): CustomCommand =>
  ({ id, label: 'B', prompt: 'x', hasSecretArg: true, ...fields }) as unknown as CustomCommand

/** Each reader, asked whether the record shows on a tab of config C. */
const READERS: Record<string, (cmd: CustomCommand, c: string | undefined) => boolean> = {
  // The bar's two bands (planBar draws the config band only on a tab with a config).
  bands: (cmd, c) => bandMembers([cmd], 'global').includes(cmd) || (c !== undefined && bandMembers([cmd], 'config', c).includes(cmd)),
  store: (cmd, c) => {
    useCommandStore.setState({ commands: [cmd], sections: [], isLoaded: true })
    return useCommandStore.getState().getCommandsForSession(c).includes(cmd)
  },
  // Main, on the commands file as read from disk: the secret enters the shell or not.
  main: (cmd, c) => 'abc123' in collectCommandSecrets([cmd], c, (k) => (k === 'abc123_cmdsecret' ? 'not-a-real-value' : null)),
}

describe('the show rule, one table', () => {
  for (const [name, fields, c, shows] of ROWS) {
    it(`${name}: ${shows ? 'shows' : 'does not show'}`, () => {
      expect(showsInConfig(fields, c)).toBe(shows)
    })
  }

  for (const reader of Object.keys(READERS)) {
    it(`${reader} agrees with the rule on every row`, () => {
      const wrong = ROWS.filter(([, fields, c, shows]) => READERS[reader](record(fields), c) !== shows).map((r) => r[0])
      expect(wrong).toEqual([])
    })
  }

  it('reads nothing that is not a record', () => {
    for (const bad of [null, undefined, 'global', 7, []]) expect(showsInConfig(bad as never, 'cfgA')).toBe(false)
  })
})

describe('the list, as read', () => {
  it('an array of two or more strings starting at configId, the first 256 read', () => {
    expect(SHOWS_IN_LIST_MAX).toBe(256)
    expect(configListOf({ configId: 'cfgA', configIds: ['cfgA', 7, 'cfgB'] })).toEqual(['cfgA', 'cfgB'])
    expect(configListOf({ configId: 'cfgA', configIds: ['cfgA', ...filler(256), 'cfgB'] })).toHaveLength(256)
    expect(configListOf({ configId: 'cfgA', configIds: [] })).toBeNull()
    expect(configListOf({ configId: 'cfgA', configIds: 'cfgA' })).toBeNull()
    expect(configListOf({ configId: 'cfgA' })).toBeNull()
  })

  it('only a list of two or more strings that starts at its configId is a list', () => {
    expect(configListOf({ configId: 'cfgA', configIds: ['cfgA'] })).toBeNull()
    expect(configListOf({ configId: 'cfgA', configIds: ['cfgA', 7] })).toBeNull()
    expect(configListOf({ configId: 'cfgA', configIds: ['cfgB', 'cfgA'] })).toBeNull()
    expect(configListOf({ configIds: ['cfgA', 'cfgB'] })).toBeNull()
    expect(configListOf({ configId: 42, configIds: [42, 'cfgB'] })).toBeNull()
  })

  it('the configs a button shows in by a pick: its list, or its one config; none for All configs', () => {
    expect(configsShownIn(LIST)).toEqual(['cfgA', 'cfgB'])
    expect(configsShownIn({ scope: 'config', configId: 'cfgA' })).toEqual(['cfgA'])
    expect(configsShownIn({ scope: 'config', configId: 'cfgA', configIds: [] })).toEqual(['cfgA'])
    // A stale list (its first entry is not configId) names nothing: configId is the pick.
    expect(configsShownIn({ scope: 'config', configId: 'cfgC', configIds: ['cfgA', 'cfgB'] })).toEqual(['cfgC'])
    expect(configsShownIn({ scope: 'config' })).toEqual([])
    expect(configsShownIn({ scope: 'global', configIds: ['cfgA'] })).toEqual([])
  })
})
