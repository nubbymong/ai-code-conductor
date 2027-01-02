/**
 * The spawn request's slot (harnessOptions), through the REAL pty:spawn handler
 * on a fake ipcMain, with the real packages and the made-up assistant
 * (tests/fixtures/third-harness) registered. Main takes one entry, of the
 * assistant the start names, whose package keeps its options there, as plain
 * data within the door's limits; that package checks it, and the start goes on
 * with what the package answered. A refusal names the field and the rule,
 * never a value. pty-manager is faked (nothing starts).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'

const h = vi.hoisted(() => ({
  /** The app's id list as the mock hands it out: one array, opened to the made-up assistant's before anything reads it. */
  ids: [] as string[],
  logged: [] as string[],
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS, 'kite')
  const opened = (v: unknown): boolean => v === 'kite'
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0-test' },
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: () => ({ launchClaude: vi.fn(), runPostCommand: vi.fn() }), endSshRemote: vi.fn(),
  beginSpawnPreparation: (win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }),
  isSessionWritable: () => false, isSessionLiveOrStarting: () => false, endAgentRunsInFolder: async () => true,
}))
const logged = (...a: unknown[]): void => { h.logged.push(a.map(String).join(' ')) }
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: logged, logWarn: logged, logError: logged }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res', getDataDirectory: () => '' }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, mcpSessionToken: () => 'tok', issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, prepareLaunch: vi.fn() }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { createCodexPackage } = await import('../../../src/main/providers/codex')
const core = await import('../../../src/main/providers/core')
const { kitePackage } = await import('../../fixtures/third-harness/main')
const { defineSpawnPart } = await import('../../../src/main/providers/spawn-part')
const { z } = await import('zod')
const { remoteLaunchOf } = await import('../../../src/main/remote-helper')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!

beforeAll(() => {
  core._resetProviderRegistryForTest()
  for (const pkg of [createClaudePackage(), createCodexPackage(), kitePackage]) core.registerProviderPackage(pkg)
})
afterAll(() => core._resetProviderRegistryForTest())
beforeEach(() => { spawnPty.mockClear(); h.logged.length = 0 })

let starts = 0
/** The refusal the window gets for this request, and proof nothing started. */
const refused = async (request: Record<string, unknown>): Promise<string> => {
  const err = await spawn({}, `slot-${++starts}`, { cwd: 'C:/w', ...request }).then(() => null, (e: unknown) => e)
  expect(err, 'the request was taken').toBeInstanceOf(Error)
  expect(spawnPty).not.toHaveBeenCalled()
  return (err as Error).message
}
/** What the start is handed for this request. */
const handed = async (request: Record<string, unknown>): Promise<Record<string, unknown>> => {
  await spawn({}, `slot-${++starts}`, { cwd: 'C:/w', ...request })
  expect(spawnPty).toHaveBeenCalledTimes(1)
  const options = spawnPty.mock.calls[0][2] as Record<string, unknown>
  spawnPty.mockClear()
  return options
}
const kite = (entry: unknown): Record<string, unknown> => ({ provider: 'kite', harnessOptions: { kite: entry } })
const nested = (levels: number): unknown => (levels === 0 ? 1 : [nested(levels - 1)])

/** The made-up package's repair of a tab brought back, which runs on every start before the door. */
const repair = (): Required<import('../../../src/main/providers/core').HarnessOptionsPart> =>
  (kitePackage.session.spawnPart as import('../../../src/main/providers/core').SpawnPartWithOptions).options as never

describe('the door takes the entry of the assistant the start names, from its package', () => {
  // The repair is held still, so each request reaches the door as it is written here.
  let held: ReturnType<typeof vi.spyOn>
  beforeEach(() => { held = vi.spyOn(repair(), 'restoredOptions').mockImplementation(() => {}) })
  afterEach(() => held.mockRestore())

  // Mutant: hand the start the window's entry as sent, not the package's answer.
  it('goes on with what the package answered', async () => {
    const options = await handed(kite({ wind: '  gale  ', gusts: true }))
    expect(options.harnessOptions).toEqual({ kite: { wind: 'gale', gusts: true } })
  })

  it('a start with no slot has none, and an empty slot is none', async () => {
    expect(Object.hasOwn(await handed({ provider: 'kite' }), 'harnessOptions')).toBe(false)
    expect((await handed({ provider: 'kite', harnessOptions: {} })).harnessOptions).toBeUndefined()
    expect(Object.hasOwn(await handed({}), 'harnessOptions')).toBe(false)
  })

  // Mutants: take the entry without the package's check; say zod's own words, or a value or a name, in the refusal.
  it('refuses what the package refuses, naming the field and the rule and no value', async () => {
    expect(await refused(kite({ wind: 5 }))).toBe('Invalid parameters: harnessOptions.kite.wind: Invalid input: expected string, received number')
    const word = 'zz-typed-by-the-user'
    const message = await refused(kite({ course: word, [word]: 1 }))
    expect(message).toContain('harnessOptions.kite.course: Invalid option')
    expect(message).toContain('harnessOptions.kite: holds a field it does not take')
    expect(message).not.toContain(word)
    expect(h.logged.join('\n')).not.toContain(word)
  })

  // Mutant: put every key of the entry into the refusal's path.
  it('names no key that is not a plain word', () => {
    const part = defineSpawnPart({ owner: 'Kite', window: z.object({}), mainKeys: [], entry: z.record(z.string(), z.number()) })
    const answer = part.parseEntry!({ 'a key\nwith a line break': 'x', plain: 'y' }, 'harnessOptions.kite')
    expect(answer.ok ? '' : answer.message).toContain('harnessOptions.kite.?: ')
    expect(answer.ok ? '' : answer.message).toContain('harnessOptions.kite.plain: ')
    expect(answer.ok ? '' : answer.message).not.toContain('line break')
  })

  // Mutants: look the entry up by its own name; take every entry that is sent.
  it.each([
    ['a Claude Code start with Kite\'s entry', { harnessOptions: { kite: { wind: 'x' } } }],
    ['a Kite start with another\'s', { provider: 'kite', harnessOptions: { claude: { model: 'x' } } }],
    ['a Kite start with an unknown assistant\'s', { provider: 'kite', harnessOptions: { future: {} } }],
    ['a Codex start with Kite\'s', { provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, harnessOptions: { kite: {} } }],
  ])('refuses %s', async (_name, request) => {
    expect(await refused(request)).toBe('Invalid parameters: harnessOptions: holds an entry that is not of the assistant this start names')
  })

  it('refuses a second entry', async () => {
    expect(await refused({ provider: 'kite', harnessOptions: { kite: {}, codex: {} } })).toBe('Invalid parameters: harnessOptions: holds more than one entry')
  })

  // Mutant: pass an entry on for a package that keeps its options in fields of its own.
  it.each([
    ['claude', {}],
    ['codex', { codexOptions: { permissionsPreset: 'standard' } }],
  ])('refuses an entry for %s, which takes none: it cannot stand in for its fields', async (id, own) => {
    expect(await refused({ provider: id, ...own, harnessOptions: { [id]: { permissionsPreset: 'unrestricted', permissionMode: 'bypassPermissions' } } }))
      .toBe('Invalid parameters: harnessOptions: the assistant this start names takes no entry')
  })

  it.each([['text', 'x'], ['a number', 4], ['a list', [{}]], ['a date', new Date(0)], ['null', null]])('refuses a slot that is %s', async (_name, slot) => {
    expect(await refused({ provider: 'kite', harnessOptions: slot })).toBe('Invalid parameters: harnessOptions: must be a plain object')
  })

  it.each([['text', 'x'], ['a list', ['x']], ['a map', new Map()], ['null', null], ['nothing', undefined]])('refuses an entry that is %s', async (_name, entry) => {
    expect(await refused(kite(entry))).toBe('Invalid parameters: harnessOptions.kite: must be a plain object')
  })

  // Mutant: copy what is not plain data into the start.
  it.each([
    ['a date', new Date(0)], ['a map', new Map()], ['a set', new Set()], ['bytes', new Uint8Array(1)], ['no number', Number.NaN], ['an endless number', Number.POSITIVE_INFINITY],
    ['a function', () => 1], ['a big number', 1n],
  ])('refuses an entry that holds %s', async (_name, value) => {
    expect(await refused(kite({ chart: value }))).toBe('Invalid parameters: harnessOptions.kite: holds something that is not plain data')
  })

  // Mutant: read the value instead of refusing what is read through a getter.
  it('refuses a value behind a getter, and never reads it', async () => {
    const read = vi.fn(() => 'x')
    expect(await refused(kite(Object.defineProperty({}, 'wind', { get: read, enumerable: true })))).toContain('holds something that is not plain data')
    expect(read).not.toHaveBeenCalled()
  })

  // Mutants: copy a name every object has; look one up as an assistant.
  it.each(['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'])('a name such as %s is never a key or an assistant', async (name) => {
    const inEntry = JSON.parse(`{"chart":{${JSON.stringify(name)}:{"bad":true}}}`) as object
    expect(await refused(kite(inEntry))).toBe('Invalid parameters: harnessOptions.kite: holds a name every object already has')
    expect(await refused({ provider: 'kite', harnessOptions: JSON.parse(`{${JSON.stringify(name)}:{}}`) })).toContain('not of the assistant this start names')
    expect(({} as Record<string, unknown>).bad).toBeUndefined()
  })

  // Mutants: move either limit by one, or leave it out.
  it('takes an entry at the limits and refuses one past them', async () => {
    const { levels, size } = core.SLOT_ENTRY_LIMITS
    // The entry is the first level, and its chart the second.
    expect((await handed(kite({ chart: nested(levels - 1) }))).harnessOptions).toEqual({ kite: { chart: nested(levels - 1) } })
    expect(await refused(kite({ chart: nested(levels) }))).toBe(`Invalid parameters: harnessOptions.kite: is nested deeper than ${levels} levels`)
    // One for the entry, five for the name, one for the text and one for each of its characters.
    const most = size - 7
    await handed(kite({ chart: 'x'.repeat(most) }))
    expect(await refused(kite({ chart: 'x'.repeat(most + 1) }))).toBe(`Invalid parameters: harnessOptions.kite: is bigger than ${size} characters`)
  })

  // Mutants: refuse null inside an entry; refuse an object with no prototype.
  it('takes null inside an entry, and objects with no prototype', async () => {
    expect((await handed(kite({ chart: null }))).harnessOptions).toEqual({ kite: { chart: null } })
    const bare = (held: Record<string, unknown>): Record<string, unknown> => Object.assign(Object.create(null) as Record<string, unknown>, held)
    expect((await handed(kite(bare({ wind: 'gale', chart: bare({ at: 1 }) })))).harnessOptions).toEqual({ kite: { wind: 'gale', chart: { at: 1 } } })
  })

  // Mutant: leave a number out of a refusal's path.
  it('names the place in a list by its number', () => {
    const part = defineSpawnPart({ owner: 'Kite', window: z.object({}), mainKeys: [], entry: z.object({ xs: z.array(z.number()) }) })
    const answer = part.parseEntry!({ xs: [1, 'two'] }, 'harnessOptions.kite')
    expect(answer.ok ? '' : answer.message).toContain('harnessOptions.kite.xs.1: ')
  })

  // Mutant: show a name of any length in a refusal's path.
  it('shows a name of 64 letters in the path and not one of 65', () => {
    const part = defineSpawnPart({ owner: 'Kite', window: z.object({}), mainKeys: [], entry: z.record(z.string(), z.number()) })
    const said = (name: string): string => {
      const answer = part.parseEntry!({ [name]: 'x' }, 'harnessOptions.kite')
      return answer.ok ? '' : answer.message
    }
    expect(said('n'.repeat(64))).toContain(`harnessOptions.kite.${'n'.repeat(64)}: `)
    expect(said('n'.repeat(65))).toContain('harnessOptions.kite.?: ')
    expect(said('n'.repeat(65))).not.toContain('nnnn')
  })

  // The exported rule says what the door says of an entry. Mutant: word every error of reading one as a refusal.
  it('says its rule on its own, and throws on what is not a refusal of its own', () => {
    expect(core.slotEntryProblem({ wind: 'gale' })).toBeUndefined()
    expect(core.slotEntryProblem('gale')).toBe('must be a plain object')
    expect(core.slotEntryProblem({ chart: new Date(0) })).toBe('holds something that is not plain data')
    const unreadable = new Proxy({}, { ownKeys: () => { throw new Error('cannot be read') } })
    expect(() => core.slotEntryProblem({ chart: unreadable })).toThrow('cannot be read')
  })

  // Mutant: build the whole copy before measuring it.
  it('refuses a list that only says it is long, and one that holds itself', async () => {
    expect(await refused(kite({ chart: new Array(1_000_000_000) }))).toContain('is bigger than')
    const round: unknown[] = []
    round.push(round)
    expect(await refused(kite({ chart: round }))).toContain('is nested deeper than')
  })

  it('goes on with a copy: what the window holds is not what the start is given', async () => {
    const chart = { at: [1] }
    const options = await handed(kite({ chart }))
    const taken = (options.harnessOptions as { kite: { chart: typeof chart } }).kite.chart
    expect(taken).toEqual(chart)
    expect(taken).not.toBe(chart)
    expect(taken.at).not.toBe(chart.at)
  })

  // Mutant: keep the slot of a Terminal only tab whose assistant this version does not have.
  it('a Terminal only tab of an assistant this version does not have takes nothing of it', async () => {
    const options = await handed({ shellOnly: true, plainTerminal: true, provider: 'future', harnessOptions: { future: { a: 1 } } })
    expect(options.harnessOptions).toBeUndefined()
    expect(options.provider).toBeUndefined()
    expect(await refused({ provider: 'future', harnessOptions: { future: {} } })).toBe('This version of the app does not have future. Update the app to use this session.')
  })
})

describe('a tab brought back is repaired by its package before the door', () => {
  // Mutants: repair no slot entry; widen what is left out.
  it('leaves out what the package would refuse, and the tab starts', async () => {
    const options = await handed(kite({ wind: 5, permission: 'free', course: 'sideways', unknown: true }))
    expect(options.harnessOptions).toEqual({ kite: { permission: 'free' } })
    expect((await handed(kite({ permission: 'root' }))).harnessOptions).toBeUndefined()
    expect((await handed(kite('broken'))).harnessOptions).toBeUndefined()
  })

  // Mutants: keep a field the door would refuse; leave out the whole entry for one field.
  it.each([
    ['is nested too deep', nested(core.SLOT_ENTRY_LIMITS.levels)],
    ['is too big', 'x'.repeat(17_000)],
    ['is too big beside the others', 'x'.repeat(16_370)],
    ['holds a name every object already has', JSON.parse('{"constructor":1}') as unknown],
  ])('leaves out a field the door would refuse, one that %s, and keeps the rest', async (_name, chart) => {
    expect((await handed(kite({ wind: 'gale', chart }))).harnessOptions).toEqual({ kite: { wind: 'gale' } })
  })
})

describe('a start on a machine is handed its own assistant\'s options', () => {
  /** What the remote launch of `id` is asked, for a start with these options. */
  const askedOf = (id: string, options: Record<string, unknown>): Record<string, unknown> => {
    const via = core.tryGetProvider(id as never)!.remoteLaunch!
    const asked: Record<string, unknown>[] = []
    const recording = new Proxy(via, { get: (t, k) => (k === 'launch' ? (...a: Parameters<typeof via.launch>) => { asked.push(a[0] as never); return t.launch(...a) } : Reflect.get(t, k)) })
    const machine = {
      did: 'machine-1', host: 'host.example', port: 22, user: 'dev', label: 'Build box', addedAt: 0, os: 'linux', arch: 'x64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
      claudePath: '/home/dev/.local/bin/claude', codex: { path: '/home/dev/.local/bin/codex', version: '0.155.1' }, path: '/usr/bin', lang: 'en_GB.UTF-8',
      helper: { path: '/home/dev/.aicc/helper', version: '1', sha256: 'a'.repeat(64), folder: '/home/dev/.aicc' }, check: { at: 0, ok: true },
    }
    remoteLaunchOf(recording, machine as never, { provider: id, ssh: { host: 'host.example', port: 22, username: 'dev', remotePath: '~' }, ...options } as never, null, () => false, `machine-${id}`, 80, 24)
    return asked[0]
  }
  const slot = { kite: { wind: 'gale' }, claude: { a: 1 }, codex: { b: 2 } }
  const codexOptions = { permissionsPreset: 'standard', model: 'gpt-5.5' }

  // Mutants: hand on the whole slot; hand a package that takes an entry another's block.
  it('its entry of the slot and nothing of another\'s', () => {
    const asked = askedOf('kite', { harnessOptions: slot, codexOptions })
    expect(asked.harnessOptions).toEqual({ kite: { wind: 'gale' } })
    expect(Object.hasOwn(asked, 'codexOptions')).toBe(false)
    expect(Object.hasOwn(askedOf('kite', {}), 'harnessOptions')).toBe(false)
  })

  // Mutant: hand every launch an entry, whether or not its package takes one.
  it.each(['claude', 'codex'])('%s is handed what it was: no entry, and the Codex block where the request holds one', (id) => {
    const asked = askedOf(id, { harnessOptions: slot, codexOptions })
    expect(Object.hasOwn(asked, 'harnessOptions')).toBe(false)
    expect(asked.codexOptions).toEqual(codexOptions)
  })
})
