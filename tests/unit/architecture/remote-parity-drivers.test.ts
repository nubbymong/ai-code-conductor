// The controls of the provider drivers of the remote parity test (2.1.3-beta.42, ADR-067): what must be held about the drivers
// (tests/wp1/remote-parity-drivers.ts) apart from the scans themselves (tests/unit/architecture/remote-parity.test.ts). Like the
// scans it names no assistant, so it stays out of the legacy-assistant manifest; and it lives here, not in tests/wp1, whose test
// files the WP1 traceability manifest names one by one.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, parseSource } from './renderer-scan'
import { START_DRIVERS, secondRemoteStartNames, secondLocalStartNames, localLaunchFinishNames, localAccountNames, ownLaunchNamesOf, stringConstantsOf, variablesSetBy } from '../../wp1/remote-parity-drivers'

const drivers = readFileSync(join(ROOT, 'tests/wp1/remote-parity-drivers.ts'), 'utf8')
const parityTest = readFileSync(join(ROOT, 'tests/unit/architecture/remote-parity.test.ts'), 'utf8')
// Line ends as the repository holds them, so a check of a function's text reads the same on every checkout.
const places = readFileSync(join(ROOT, 'tests/unit/architecture/remote-places.ts'), 'utf8').replace(/\r\n/g, '\n')

/** The shape of a tree walked by hand: a loop over the keys, values or entries of a variable named like a node, or a for-in over one. */
const BY_HAND = /Object\.(?:keys|values|entries)\(\s*(?:n|node|ast|tree|child)\s*\)|for\s*\(\s*(?:const|let|var)\s+\w+\s+in\s+(?:n|node|ast|tree|child)\b/g

describe('the drivers and the scans read syntax trees through the walker the architecture tests have, but for the one the finder of places keeps', () => {
  it('walk and keyName come from renderer-scan, in one import line, and no second keyName is written', () => {
    const imports = drivers.match(/from '\.\.\/unit\/architecture\/renderer-scan'/g) ?? []
    expect(imports, 'the drivers import from renderer-scan in one line').toHaveLength(1)
    expect(drivers, 'walk is imported from renderer-scan').toMatch(/import \{[^}]*\bwalk\b[^}]*\} from '\.\.\/unit\/architecture\/renderer-scan'/)
    expect(drivers, 'keyName is imported from renderer-scan').toMatch(/import \{[^}]*\bkeyName\b[^}]*\} from '\.\.\/unit\/architecture\/renderer-scan'/)
    expect(drivers.match(/(?:const|function)\s+keyName\b/g) ?? [], 'a second keyName is written here').toEqual([])
  })

  // A tree walked by hand is one more copy of the walker to keep right (nine were found and removed, a tenth stood in scan C, and the
  // eleventh, walkUp, is kept on purpose: see the next check). What this reads is the shape of the source: a loop over the keys, values
  // or entries of a variable named like a node, or a for-in over one. A copy under another variable name is not seen here; the review
  // of the pull request that adds it is the check.
  it('no reader walks a tree by hand (a loop over the keys of a node), in the drivers or in the scans', () => {
    for (const [name, text] of [['the drivers', drivers], ['the scans', parityTest]] as const) {
      expect(text.match(BY_HAND) ?? [], `${name}: a reader walks a syntax tree by hand: write it as a walk callback`).toEqual([])
    }
  })

  // The finder of places (scan D) is the one reader that keeps a walker of its own: walkUp. It has a reason to: the architecture tests'
  // walk gives a node its parent only, never the chain of parents a place needs to name the function around it and to see what it is
  // asked in, and it walks the declarations that only describe a type, where nothing asks; its walkWithin (the functions around a node)
  // is not exported either. So the finder is read here too: walkUp is the one hand walker kept, it says so and says why, and a second
  // one in that file (or a copy of it) is the failure this names.
  it('the finder of places keeps one hand walker, walkUp, which says why; a second one there fails', () => {
    const start = places.search(/^function walkUp\(/m)
    expect(start, 'walkUp is not in remote-places.ts: the one hand walker kept was renamed or taken out; name the reader that walks by hand now').toBeGreaterThanOrEqual(0)
    const end = places.indexOf('\n}\n', start) + 3
    const own = places.slice(start, end)
    const outside = places.slice(0, start) + places.slice(end)
    expect(outside.match(BY_HAND) ?? [], 'remote-places.ts: a second reader walks a syntax tree by hand: walk with the architecture tests\' walker, or make the case for it in walkUp\'s own comment').toEqual([])
    expect(own.match(BY_HAND)?.length, 'walkUp is the one hand walker: one loop over the keys of a node').toBe(1)
    const before = places.slice(0, start)
    const doc = before.slice(before.lastIndexOf('*/') + 2).trim() === '' ? before.slice(before.lastIndexOf('/**')) : ''
    expect(doc, 'walkUp says it is the one hand walker kept').toMatch(/one hand walker/)
    expect(doc, 'walkUp says why: the architecture tests\' walk gives no chain of parents').toMatch(/chain of parents/)
    expect(doc, 'walkUp says why: it leaves the declarations that only describe a type out').toMatch(/type-only/)
  })

  it('the scans find the files that declare a list with the architecture tests\' finder and walk with their walker, not folders and trees of their own', () => {
    expect(parityTest, 'sourceFiles is imported from renderer-scan').toMatch(/import \{[^}]*\bsourceFiles\b[^}]*\} from '\.\/renderer-scan'/)
    expect(parityTest, 'walk is imported from renderer-scan').toMatch(/import \{[^}]*\bwalk\b[^}]*\} from '\.\/renderer-scan'/)
    expect(parityTest.match(/\breaddirSync\b/g) ?? [], 'the scans read a folder by hand').toEqual([])
    expect(places, 'the finder of places finds its files with the architecture tests\' finder').toMatch(/import \{[^}]*\bsourceFiles\b[^}]*\} from '\.\/renderer-scan'/)
    expect(places.match(/\breaddirSync\b/g) ?? [], 'the finder of places reads a folder by hand').toEqual([])
  })
})

describe('a local -c key names a remote one only on a boundary', () => {
  /** A launch with only the arguments the reader looks at. */
  const launchOf = (args: string[]): Parameters<typeof secondRemoteStartNames>[0] => ({ first: { args }, spec: { env: {} } }) as never

  it('the same key, and a key under a local one (a dot after it), take the local key; a key that only starts with it keeps its own', () => {
    const flags = secondRemoteStartNames(
      launchOf(['-c', 'project_root_markers=[]', '-c', 'mcp_servers.tool.url=x', '-c', 'model_reasoning_effort=high', '-c', 'model=m']),
      ['project_root_markers', 'mcp_servers', 'model'],
    ).flags
    expect(flags, 'the same key').toContain('-c project_root_markers')
    expect(flags, 'a key under a local one: its first part, then a dot').toContain('-c mcp_servers')
    expect(flags, 'a longer name that merely starts with a local key is its own key').toContain('-c model_reasoning_effort')
    expect(flags, 'the local key itself').toContain('-c model')
  })

  it('a local key built from a name (it ends in a dot) takes every remote key under it', () => {
    const flags = secondRemoteStartNames(launchOf(['-c', 'mcp_servers.alpha.url=x', '-c', 'mcp_servers_other.url=y']), ['mcp_servers.']).flags
    expect(flags).toContain('-c mcp_servers.')
    expect(flags, 'a different name that shares the letters before the dot').toContain('-c mcp_servers_other.url')
  })
})

describe('the variables that keep an account apart on a local start are read from the functions that set them', () => {
  /** The four functions of the account's launch, made up, with one more line wherever a test puts it. */
  const accountSource = (inRealmSet = ''): ReturnType<typeof parseSource> => parseSource(`
    function withProfileHome(env, home) { const next = { ...env, USERPROFILE: home }; if (linux) next.HOME = home; return realmEnvForProvider('x', next, { set: realmSet }) }
    function profileHomeLaunchBase(env, home) { const next = { ...env, ...sharedConfigPins(home) }; next[pathKey] = 'p'; return next }
    function profileRealmSet(home) { const realmSet = { USERPROFILE: home }; realmSet.ANTHROPIC_CONFIG_DIR = 'a'; ${inRealmSet} return realmSet }
    function sharedConfigPins(home) { const pins = {}; pins.GIT_CONFIG_GLOBAL = 'g'; pins.npm_config_userconfig = 'n'; pins[\`GIT_CONFIG_KEY_\${count}\`] = 'k'; pins['GIT_CONFIG_COUNT'] = '1'; return pins }
  `, 'made-up.ts')

  it('reads a key, a member, a name in quotes, a family built in a template, a lower-case name and the one key held by hand (PATH); not a camel-case key', () => {
    expect(localAccountNames(accountSource())).toEqual(['ANTHROPIC_CONFIG_DIR', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_KEY_*', 'HOME', 'PATH', 'USERPROFILE', 'npm_config_userconfig'])
  })

  it('a key held by hand is held for its own function and its own name only: the same name in another function is reported as unreadable', () => {
    const program = parseSource("function profileHomeLaunchBase(env) { env[pathKey] = 'p' } function profileRealmSet(home) { const realmSet = {}; realmSet[pathKey] = home; return realmSet }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'profileHomeLaunchBase')).toEqual(['PATH'])
    expect(ownLaunchNamesOf(program, 'profileRealmSet')).toEqual(['<unreadable realmSet[pathKey]>'])
  })

  it('mutant 17 on made-up source: a variable added to the realm set is found', () => {
    expect(localAccountNames(accountSource(`realmSet.CCC_NEW_ACCOUNT_VARIABLE = home;`))).toContain('CCC_NEW_ACCOUNT_VARIABLE')
  })

  it('a function of the launch that is gone ends the scan, named', () => {
    expect(() => localAccountNames(parseSource('function withProfileHome() {}', 'made-up.ts'))).toThrow(/profileHomeLaunchBase was not found/)
  })

  it('variablesSetBy ignores what is not named like a variable', () => {
    const fn = parseSource("function f(x) { x.set = 1; x.pinnedCli = 2; x.ID = 3; return { launchId: 1, set: x, A_B: 2 } }", 'made-up.ts')
    expect(variablesSetBy(fn)).toEqual([])
  })

  it('a name held in a variable that no constant gives is reported as one the scan cannot read, never skipped in silence', () => {
    expect(localAccountNames(accountSource('realmSet[someKey] = home;')), 'a computed key the scan cannot name').toContain('<unreadable realmSet[someKey]>')
  })

  it('the account folder of Claude Code is not exempted as one both sides have: its two sides keep an account apart in different ways (N2)', () => {
    expect(START_DRIVERS.claude.inherited).not.toContain('CLAUDE_CONFIG_DIR')
    expect(START_DRIVERS.claude.local().env).toEqual(expect.arrayContaining(['USERPROFILE', 'ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR']))
    expect(START_DRIVERS.claude.remote().env).toContain('CLAUDE_CONFIG_DIR')
    expect(START_DRIVERS.claude.local().env).not.toContain('CLAUDE_CONFIG_DIR')
  })
})

describe('the variables pty-manager finishes a start with are those of one start, not of every start', () => {
  // pty-manager finishes the environment of the start that has a row (Claude Code's `claude-shell`; the finish sets CCC_CONFIG_DIR,
  // GIT_CEILING_DIRECTORIES, CCC_GATED_DIRS and CCC_SESSION_WORKTREE) and only then calls its package's start. A start with no row (the
  // second assistant's) is called first by pty-manager and does not pass through the finish: its start function sets what it sets
  // itself, so the finish is not read for it. Both packages have a local launch group; the difference is the row.
  it('the start that pty-manager finishes carries all four finishing variables on its local side', () => {
    expect(START_DRIVERS.claude.local().env).toEqual(expect.arrayContaining(localLaunchFinishNames()))
  })

  it('a start that leaves through its package\'s own launch is not given a variable only the finish sets (CCC_GATED_DIRS, set for the gated start alone)', () => {
    expect(secondLocalStartNames().env, 'the finish of pty-manager was counted for a start that does not pass through it').not.toContain('CCC_GATED_DIRS')
  })

  it('that start is read where it sets its own: the worktree it designates is on its side, found in its launch function', () => {
    expect(secondLocalStartNames().env).toContain('CCC_SESSION_WORKTREE')
    expect(START_DRIVERS.claude.local().env, 'the finish of pty-manager is read for the start that passes through it').toContain('CCC_SESSION_WORKTREE')
  })

  it('a launch function is read by its own name: a member, a key and a name in quotes; not a lower-case name or another function', () => {
    const program = parseSource(`
      function startSecondLaunch(request, core) { const env = { CCC_FROM_KEY: 1 }; (env as Record<string, string>).CCC_SESSION_WORKTREE = w; env['CCC_QUOTED_NAME'] = 'x'; env.lower = 1 }
      function startOtherLaunch(request) { env.CCC_NOT_THIS_ONE = 1 }
    `, 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startSecondLaunch')).toEqual(['CCC_FROM_KEY', 'CCC_QUOTED_NAME', 'CCC_SESSION_WORKTREE'])
  })

  it('a launch function that is gone ends the scan, named', () => {
    expect(() => ownLaunchNamesOf(parseSource('function startOtherLaunch() {}', 'made-up.ts'), 'startSecondLaunch')).toThrow(/startSecondLaunch was not found/)
  })
})

describe('the start function a package names is read for the variables it sets, for each provider that has one', () => {
  // Both packages have a local launch group. What differs is the row: Claude Code keeps its `claude-shell` row, so pty-manager runs
  // its prologue and finish and then calls its package's start with the finished environment; the second assistant has no row, and
  // pty-manager calls its package's start first. Each start sets variables of its own on the environment it spawns with, so each
  // driver reads its own start function (as well as the builder and, for Claude Code, the finish and the account's launch).
  it('Claude Code\'s own start sets the agent templates\' variable and the tab name\'s: both are on its local side', () => {
    expect(START_DRIVERS.claude.local().env, 'startClaudeLocalLaunch sets both on the spawn\'s environment').toEqual(expect.arrayContaining(['CCC_AGENTS', 'CCC_SESSION_NAME']))
  })

  it('the control of Claude Code\'s local side names both, so a scan that stopped reading its own start fails at once', () => {
    expect(START_DRIVERS.claude.control.localEnv).toEqual(expect.arrayContaining(['CCC_AGENTS', 'CCC_SESSION_NAME']))
  })

  it('a key that names a constant of the program is read as the constant\'s text, with a member beside it', () => {
    const program = parseSource(`
      const NAME_ENV = 'CCC_NAME'
      export const AGENTS_ENV = 'CCC_AGENTS'
      function startMadeUp(request) { finalSpawnEnv[NAME_ENV] = 'x'; finalSpawnEnv[AGENTS_ENV] = 'y'; finalSpawnEnv.CCC_PLAIN = 'z' }
    `, 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startMadeUp')).toEqual(['CCC_AGENTS', 'CCC_NAME', 'CCC_PLAIN'])
  })

  it('a key that names no constant is a finding named by its text, not left out', () => {
    const program = parseSource("function startMadeUp(request) { finalSpawnEnv[someKey] = 'x' }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startMadeUp')).toEqual(['<unreadable finalSpawnEnv[someKey]>'])
  })

  it('a constant of another file is read when its text is given, and is a finding when it is not (the file was not named)', () => {
    const program = parseSource("function startMadeUp(request) { finalSpawnEnv[IMPORTED_ENV] = 'x' }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startMadeUp', { IMPORTED_ENV: 'CCC_IMPORTED' })).toEqual(['CCC_IMPORTED'])
    expect(ownLaunchNamesOf(program, 'startMadeUp')).toEqual(['<unreadable finalSpawnEnv[IMPORTED_ENV]>'])
  })

  it('a key in an object literal, a key that is a call or a template with no family, and an index are read the same way; an index is no variable', () => {
    const program = parseSource("const KEY_ENV = 'CCC_KEYED'; function startMadeUp(request) { const o = { [KEY_ENV]: 1, [other]: 2 }; finalSpawnEnv[nameOf(id)] = 'x'; finalSpawnEnv[`${head}_TAIL`] = 'y'; list[0] = 'z' }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startMadeUp')).toEqual(['<unreadable [other]>', '<unreadable finalSpawnEnv[TemplateLiteral]>', '<unreadable finalSpawnEnv[nameOf()]>', 'CCC_KEYED'])
  })

  it('the top-level const strings of a program are its constants, exported or not; a number, a computed value or a let is none', () => {
    const program = parseSource("const A_ENV = 'CCC_A'; export const B_ENV = 'CCC_B'; const COUNT = 5; const C_ENV = prefix + 'x'; let D_ENV = 'CCC_D'", 'made-up.ts')
    expect(stringConstantsOf(program)).toEqual({ A_ENV: 'CCC_A', B_ENV: 'CCC_B' })
  })
})
