// The launch part of a harness (the harness definition, SpawnOptions split).
//
// A launch is the part every harness shares (the keys below, SPAWN_SHARED_KEYS)
// and one field the harness's own part rides in (SpawnOptions.harnessPart),
// which the core never reads: the session's package checks it
// (SessionProvider.spawnPart). This file holds, over the two real packages the
// composition root registers:
//   - the shared part's exact keys, and each package's exact keys (all of them,
//     and the ones the window may send);
//   - a field of one harness on a launch of the other is refused by the
//     package's parse, by name, both ways round;
//   - a field the app builds itself is refused when the window sent it, and is
//     stripped from the window's request before the part is folded;
//   - the variables a terminal tab carries come from the registered providers
//     (terminalTabEnv), and the launch's shared part names none;
//   - the characterisation record of a local launch is the one it was recorded
//     as (its file is never edited by this split).
//
// This file names no provider by its word (the WP1 gate): `<second>` stands for
// the second provider's id, as PROVIDER_IDS lists it after the default.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// The host's platform, for the cases that say which they are on (what a tab carries
// differs off Windows, and an elevated shell there starts through sudo); every other
// case reads this computer's own.
const host = vi.hoisted(() => ({ platform: process.platform }))
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  return { ...real, platform: () => host.platform, default: { ...real, platform: () => host.platform } }
})
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  return { ...real, existsSync: (p: string) => (String(p).startsWith('/bin/') ? p === '/bin/bash' : real.existsSync(p)) }
})

// The second provider's spawn module reads the live MCP port and the resources
// directory at call time; keep both inert.
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '', getDataDirectory: () => '' }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, mcpSessionToken: () => 'tok', issueMcpSessionToken: () => 'tok' }))

import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { SPAWN_SHARED_KEYS, foldFlatSpawn } from '../../../src/main/providers/spawn-part'
import { requestPartProblems, terminalTabEnvOf, terminalTabKeepsOf, windowPartOf, tryGetProvider, registerProvider, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import { buildTerminalShell } from '../../../src/main/terminal-tab'
import { composeProviders } from '../../../src/main/providers/compose'
import type { SessionProvider, SpawnPartContract } from '../../../src/main/providers/types'

const FIRST = DEFAULT_PROVIDER_ID
const SECOND = PROVIDER_IDS.find((p) => p !== FIRST) as string
const named = (s: string): string => s.split('<second>').join(SECOND)
const ROOT = resolve(__dirname, '..', '..', '..')

/** What a launch shares, whatever the program. */
const SHARED = [
  'sessionId', 'provider', 'cwd', 'cols', 'rows', 'ssh',
  'configLabel', 'useResumePicker', 'model', 'effortLevel', 'hostColorScheme', 'askPrompt',
]
/** The default provider's part: three fields the window sends, three the app builds from its settings. */
const FIRST_WINDOW = ['legacyVersion', 'agentsConfig', 'disableAutoMemory']
const FIRST_APP = ['classicTerminalCopyPaste', 'clickableQuestions', 'disableBackgroundTasks']
/** The second provider's part: one field the window sends, six the app builds for one launch. */
const SECOND_WINDOW = [named('<second>Options')]
const SECOND_APP = ['realmLaunch', 'resume', named('<second>Hooks'), named('<second>OpenElsewhere'), 'askProjectDocMaxBytes', named('<second>Sandbox')]

const contractOf = (id: string): SpawnPartContract => {
  const provider = tryGetProvider(id as never)
  if (!provider) throw new Error(`no provider registered for ${id}`)
  return provider.spawnPart
}
const sorted = (xs: readonly string[]): string[] => [...xs].sort()

beforeAll(() => {
  _resetProviderRegistryForTest()
  composeProviders()
})
afterAll(() => _resetProviderRegistryForTest())

describe('the shared part of a launch', () => {
  it('is exactly these keys', () => {
    expect(sorted(SPAWN_SHARED_KEYS)).toEqual(sorted(SHARED))
    expect(SPAWN_SHARED_KEYS).toHaveLength(12)
  })

  it('names no key of any harness part', () => {
    for (const id of PROVIDER_IDS) {
      for (const k of contractOf(id).keys) expect(SPAWN_SHARED_KEYS as readonly string[], `${k} is in the ${id} part`).not.toContain(k)
    }
  })

  it('holds no variable a terminal tab carries (those come from each provider)', () => {
    for (const k of SPAWN_SHARED_KEYS) expect(k).not.toMatch(/mouse|background|clickable|classic/i)
  })
})

describe('each harness\'s own part', () => {
  it('is exactly these keys, and the window may send exactly these of them', () => {
    const first = contractOf(FIRST)
    expect(sorted(first.keys)).toEqual(sorted([...FIRST_WINDOW, ...FIRST_APP]))
    expect(sorted(first.windowKeys)).toEqual(sorted(FIRST_WINDOW))
    const second = contractOf(SECOND)
    expect(sorted(second.keys)).toEqual(sorted([...SECOND_WINDOW, ...SECOND_APP]))
    expect(sorted(second.windowKeys)).toEqual(sorted(SECOND_WINDOW))
  })

  it('shares no key with the other harness\'s part', () => {
    const first = contractOf(FIRST).keys
    for (const k of contractOf(SECOND).keys) expect(first, k).not.toContain(k)
  })

  it('every provider the app registers has one, and says whose it is', () => {
    for (const id of PROVIDER_IDS) {
      const c = contractOf(id)
      expect(c.owner.length, id).toBeGreaterThan(0)
      expect(c.windowKeys.every((k) => c.keys.includes(k)), id).toBe(true)
      expect(c.requires.every((k) => c.windowKeys.includes(k)), id).toBe(true)
    }
  })

  it('takes the strict check whenever the origin is not the app\'s own: none given, or a word it does not know, is the window\'s', () => {
    // The type asks for an origin. A caller that leaves it out (or sends a wrong one) must never get
    // the permissive branch, which takes every key of the part and checks no value.
    const c = contractOf(FIRST)
    const parse = c.parse as (raw: unknown, origin?: unknown) => ReturnType<SpawnPartContract['parse']>
    for (const origin of [undefined, null, '', 'Main', 'app']) {
      const appOwn = parse({ [FIRST_APP[0]]: true }, origin)
      expect(appOwn.ok, `a key the app builds, origin ${String(origin)}`).toBe(false)
      if (!appOwn.ok) expect(appOwn.refused).toEqual([FIRST_APP[0]])
      expect(parse({ [FIRST_WINDOW[2]]: 'yes' }, origin).ok, `a value of the wrong type, origin ${String(origin)}`).toBe(false)
      expect(parse({ [FIRST_WINDOW[2]]: true }, origin), `a key the window may send, origin ${String(origin)}`).toEqual({ ok: true, part: { [FIRST_WINDOW[2]]: true } })
    }
    expect(parse({ [FIRST_APP[0]]: true }, 'main')).toEqual({ ok: true, part: { [FIRST_APP[0]]: true } })
  })

  it('takes nothing and an empty part as an empty part', () => {
    for (const id of PROVIDER_IDS) {
      expect(contractOf(id).parse(undefined, 'main')).toEqual({ ok: true, part: {} })
      expect(contractOf(id).parse({}, 'window')).toEqual({ ok: true, part: {} })
    }
  })
})

describe('a field of the other harness is refused by the package\'s parse, by name', () => {
  const pairs = PROVIDER_IDS.flatMap((a) => PROVIDER_IDS.filter((b) => b !== a).map((b) => [a, b] as const))
  it('has the two harnesses to refuse each other', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(2)
  })
  for (const [own, other] of pairs) {
    it(`${own}'s parse refuses each key of ${other}'s part, from main and from the window`, () => {
      const mine = contractOf(own)
      for (const key of contractOf(other).keys) {
        for (const origin of ['main', 'window'] as const) {
          const r = mine.parse({ [key]: 'x' }, origin)
          expect(r.ok, `${own} took ${key} from ${origin}`).toBe(false)
          if (!r.ok) {
            expect(r.refused, key).toEqual([key])
            expect(r.message, key).toContain(`"${key}"`)
          }
        }
      }
    })
  }

  it('names every foreign key at once, and still refuses with one of its own beside them', () => {
    const mine = contractOf(FIRST)
    const r = mine.parse({ [FIRST_WINDOW[0]]: { enabled: false, version: '' }, [SECOND_WINDOW[0]]: {}, realmLaunch: {} }, 'window')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(sorted(r.refused)).toEqual(sorted([SECOND_WINDOW[0], 'realmLaunch']))
  })

  it('refuses a part that is not an object', () => {
    for (const bad of ['x', 7, ['a'], true]) expect(contractOf(FIRST).parse(bad, 'main').ok, JSON.stringify(bad)).toBe(false)
  })
})

describe('a field the app builds itself', () => {
  const sample = (k: string): unknown => (k === 'askProjectDocMaxBytes' ? 4096 : k.endsWith('OpenElsewhere') ? [] : k === 'resume' ? { uuid: 'u', cwd: '/x' } : true)
  for (const id of PROVIDER_IDS) {
    it(`is refused by name when the window sends it (${id}), and taken from main`, () => {
      const c = contractOf(id)
      for (const key of c.keys.filter((k) => !c.windowKeys.includes(k))) {
        const fromWindow = c.parse({ [key]: sample(key) }, 'window')
        expect(fromWindow.ok, `${key} from the window`).toBe(false)
        if (!fromWindow.ok) {
          expect(fromWindow.refused).toEqual([key])
          expect(fromWindow.message).toContain(`"${key}"`)
        }
        expect(c.parse({ [key]: sample(key) }, 'main'), `${key} from main`).toEqual({ ok: true, part: { [key]: sample(key) } })
      }
    })
  }

  it('is stripped from the window\'s request before the part is folded', () => {
    const request: Record<string, unknown> = { sessionId: 's1', cwd: '/work' }
    for (const id of PROVIDER_IDS) for (const k of contractOf(id).keys) request[k] = sample(k)
    request[SECOND_WINDOW[0]] = { permissionsPreset: 'read-only' }
    const second = windowPartOf(contractOf(SECOND), request)
    expect(Object.keys(second)).toEqual(SECOND_WINDOW)
    for (const key of SECOND_APP) expect(second, key).not.toHaveProperty(key)
    const first = windowPartOf(contractOf(FIRST), request)
    expect(sorted(Object.keys(first))).toEqual(sorted(FIRST_WINDOW))
    for (const key of FIRST_APP) expect(first, key).not.toHaveProperty(key)
  })

  it('is never the window\'s: the realm launch (the proven program and its environment) is refused by name, and the door drops it', () => {
    const second = contractOf(SECOND)
    const realm = { executable: '/x', env: { ANY: '1' }, sessionsDir: '/y' }
    const refused = second.parse({ realmLaunch: realm }, 'window')
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.refused).toEqual(['realmLaunch'])
    expect(second.windowKeys).not.toContain('realmLaunch')
    expect(windowPartOf(second, { realmLaunch: realm })).toEqual({})
  })

  it('never reaches a launch through the door: a request that carries it is no more than a request without it', () => {
    const base = { provider: SECOND, [SECOND_WINDOW[0]]: { permissionsPreset: 'read-only' } }
    expect(requestPartProblems(base, SECOND)).toEqual([])
    expect(requestPartProblems({ ...base, realmLaunch: { executable: '/x', env: {}, sessionsDir: '/y' }, [named('<second>Hooks')]: { hookFile: '/z' } }, SECOND)).toEqual([])
  })
})

describe('the door\'s check of a request\'s harness fields', () => {
  it('holds each value to the harness\'s own schema', () => {
    const bad = requestPartProblems({ provider: SECOND, [SECOND_WINDOW[0]]: { permissionsPreset: 'bogus' } }, SECOND)
    expect(bad.length).toBeGreaterThan(0)
    expect(bad.join(' ')).toContain(SECOND_WINDOW[0])
    const pin = requestPartProblems({ [FIRST_WINDOW[0]]: { enabled: true, version: 'not-a-version' } }, FIRST)
    expect(pin.join(' ')).toContain(FIRST_WINDOW[0])
    expect(requestPartProblems({ [FIRST_WINDOW[0]]: { enabled: false, version: '' }, [FIRST_WINDOW[2]]: true }, FIRST)).toEqual([])
  })

  it('checks every registered harness\'s fields whichever the session is of (as the door always did)', () => {
    const bad = requestPartProblems({ provider: FIRST, [SECOND_WINDOW[0]]: { permissionsPreset: 'bogus' } }, FIRST)
    expect(bad.join(' ')).toContain(SECOND_WINDOW[0])
  })

  it('asks the session\'s own harness for what it cannot start without, and no other', () => {
    expect(requestPartProblems({ provider: SECOND }, SECOND).join(' ')).toContain(`${SECOND_WINDOW[0]} required when provider is "${SECOND}"`)
    expect(requestPartProblems({ provider: FIRST }, FIRST)).toEqual([])
    expect(requestPartProblems({}, FIRST)).toEqual([])
  })

  it('takes a request that is not an object as having no part', () => {
    for (const r of [undefined, null, 'x', 3]) expect(requestPartProblems(r, FIRST)).toEqual([])
  })
})

describe('the one adapter for today\'s flat fields', () => {
  it('keeps the shared keys, folds the harness\'s keys into the part, and drops the rest', () => {
    const flat = { sessionId: 's1', cwd: '/work', cols: 120, rows: 30, [FIRST_APP[0]]: false, [FIRST_WINDOW[2]]: true, [SECOND_WINDOW[0]]: { permissionsPreset: 'read-only' }, somethingElse: 1 }
    const launch = foldFlatSpawn(contractOf(FIRST), flat) as unknown as Record<string, unknown>
    expect(sorted(Object.keys(launch))).toEqual(sorted(['sessionId', 'cwd', 'cols', 'rows', 'harnessPart']))
    expect(launch.harnessPart).toEqual({ [FIRST_APP[0]]: false, [FIRST_WINDOW[2]]: true })
    expect(foldFlatSpawn(contractOf(SECOND), flat)).toEqual({ sessionId: 's1', cwd: '/work', cols: 120, rows: 30, harnessPart: { [SECOND_WINDOW[0]]: { permissionsPreset: 'read-only' } } })
  })

  it('leaves a field with no value out of the part, and keeps a shared one as given', () => {
    const launch = foldFlatSpawn(contractOf(FIRST), { sessionId: 's1', useResumePicker: undefined, [FIRST_WINDOW[0]]: undefined }) as unknown as Record<string, unknown>
    expect(Object.keys(launch)).toContain('useResumePicker')
    expect(launch.harnessPart).toEqual({})
  })
})

describe('the variables a terminal tab carries', () => {
  const FIRST_VARS = ['CLAUDE_CODE_DISABLE_MOUSE', 'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN', 'CLAUDE_CODE_DISABLE_MOUSE_CLICKS', 'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS']

  it.each(['win32', 'linux', 'darwin'] as const)('come from the registered providers, each by the settings it reads (%s)', (platform) => {
    host.platform = platform
    // No setting governs this one: it is carried wherever a tab's terminal is not a Windows console.
    const whole: Record<string, string> = platform === 'win32' ? {} : { CLAUDE_CODE_FORCE_SYNC_OUTPUT: '1' }
    try {
      expect(terminalTabEnvOf(null)).toEqual({ ...Object.fromEntries(FIRST_VARS.map((v) => [v, '1'])), ...whole })
      expect(terminalTabEnvOf({})).toEqual({ ...Object.fromEntries(FIRST_VARS.map((v) => [v, '1'])), ...whole })
      expect(terminalTabEnvOf({ classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false })).toEqual(whole)
      expect(terminalTabEnvOf({ clickableQuestions: true })).toEqual({ CLAUDE_CODE_DISABLE_MOUSE: '1', CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN: '1', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', ...whole })
    } finally {
      host.platform = process.platform
    }
  })

  it('are asked of every registered provider that offers them, in the registry\'s order', () => {
    _resetProviderRegistryForTest()
    try {
      const standIn = (id: string, env: Record<string, string> | null): SessionProvider => ({ id, displayName: id, spawnPart: { owner: id, keys: [], windowKeys: [], requires: [], parse: () => ({ ok: true, part: {} }) }, ...(env ? { terminalTabEnv: () => env } : {}) }) as unknown as SessionProvider
      registerProvider(standIn(FIRST, { SHARED_NAME: 'first', FIRST_ONLY: '1' }))
      registerProvider(standIn(SECOND, { SHARED_NAME: 'second', SECOND_ONLY: '1' }))
      expect(terminalTabEnvOf(null)).toEqual({ SHARED_NAME: 'second', FIRST_ONLY: '1', SECOND_ONLY: '1' })
      _resetProviderRegistryForTest()
      registerProvider(standIn(FIRST, { FIRST_ONLY: '1' }))
      registerProvider(standIn(SECOND, null))
      expect(terminalTabEnvOf(null)).toEqual({ FIRST_ONLY: '1' })
    } finally {
      _resetProviderRegistryForTest()
      composeProviders()
    }
  })

  // Mutation to prove this can fail: ask only the first provider for the words a tab keeps.
  it('keeps through sudo the words of every registered provider that offers them', () => {
    _resetProviderRegistryForTest()
    try {
      const standIn = (id: string): SessionProvider => ({ id, displayName: id, spawnPart: { owner: id, keys: [], windowKeys: [], requires: [], parse: () => ({ ok: true, part: {} }) }, terminalTabKeeps: (env: Record<string, string>) => [`${id.toUpperCase()}_KEPT=${env.A_TAB_VARIABLE}`] }) as unknown as SessionProvider
      registerProvider(standIn(FIRST))
      registerProvider(standIn(SECOND))
      expect(terminalTabKeepsOf({ A_TAB_VARIABLE: 'yes' })).toEqual([`${FIRST.toUpperCase()}_KEPT=yes`, `${SECOND.toUpperCase()}_KEPT=yes`])
    } finally {
      _resetProviderRegistryForTest()
      composeProviders()
    }
  })

  // Mutation to prove this can fail: hand the providers the settings alone.
  it('are told what the tab\'s own config says of auto-memory', () => {
    expect(terminalTabEnvOf(null, { disableAutoMemory: true }).CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1')
    expect(terminalTabEnvOf(null, { disableAutoMemory: false }).CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBeUndefined()
  })

  // Mutation to prove this can fail: have the tab's shell add a harness's defaults of its own where the caller handed none.
  it('reach a shell tab through the caller, never through the shared part', () => {
    const carried = { A_TAB_VARIABLE: 'yes' }
    const tab = buildTerminalShell({ sessionId: 'tab-1' }, { env: carried, keeps: () => [] })
    expect(tab.env.A_TAB_VARIABLE).toBe('yes')
    // The tab's shell carries what the caller hands it and nothing of a harness's own: an empty answer stays
    // empty (the user opted out of every one). The app's own environment, which a session may already hold
    // these in, is cleared for the look.
    for (const v of FIRST_VARS) vi.stubEnv(v, undefined as unknown as string)
    try {
      for (const signIn of [false, true]) {
        const optedOut = buildTerminalShell({ sessionId: 'tab-2', signIn }, { env: {}, keeps: () => [] })
        for (const v of FIRST_VARS) expect(optedOut.env[v], `${v} with an empty answer, signIn ${signIn}`).toBeUndefined()
      }
    } finally {
      vi.unstubAllEnvs()
    }
    const same = buildTerminalShell({ sessionId: 'tab-3' }, { env: terminalTabEnvOf(null), keeps: terminalTabKeepsOf })
    for (const v of FIRST_VARS) expect(same.env[v], v).toBe('1')
    expect(Object.keys(foldFlatSpawn(contractOf(FIRST), { sessionId: 'tab-4' }))).not.toContain(FIRST_APP[0])
  })

  it('reach an elevated shell\'s kept variables as before, on a POSIX host', () => {
    // An elevated Windows shell is gsudo's, found by its folder (launch-lookups-off-main-thread.test.ts), so
    // this case runs as a Linux host on every platform it is run on, and never skips.
    host.platform = 'linux'
    vi.stubEnv('SHELL', '/bin/bash')
    try {
      const tab = buildTerminalShell({ sessionId: 'tab-5', elevated: true }, { env: terminalTabEnvOf(null), keeps: terminalTabKeepsOf })
      expect(tab.cmd).toBe('sudo')
      for (const v of [...FIRST_VARS, 'CLAUDE_CODE_FORCE_SYNC_OUTPUT']) expect(tab.args).toContain(`${v}=1`)
    } finally {
      host.platform = process.platform
      vi.unstubAllEnvs()
    }
  })
})

describe('a local launch\'s characterisation record', () => {
  it('is the one it was recorded as: this split edits neither it nor the lines it holds', () => {
    // The record (tests/fixtures/local-launch-characterisation.json) holds what a
    // local launch asked the program's builder for, started the terminal with,
    // wrote, registered and logged, for each case. The split changes the shape of
    // what the builder is asked for (the shared part and the part), never what it
    // builds, so every line is the same and the file is not edited. Line endings
    // are normalised (a checkout may hold either).
    // 2.1.3-beta.42 (#847): the record was edited once, on purpose, for a change of what a launch does: three
    // take-overs name how the mode's reading begins, and a kept session's description carries when its run began.
    const text = readFileSync(resolve(ROOT, 'tests', 'fixtures', 'local-launch-characterisation.json'), 'utf8').replace(/\r\n/g, '\n')
    expect(createHash('sha256').update(text).digest('hex')).toBe('ad787f89419c7790c9227d869f733416f27c1f8c8e34f2ea4562ebed4509de00')
  })
})
