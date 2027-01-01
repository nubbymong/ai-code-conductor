// The controls of the provider drivers of the remote parity test (2.1.3-beta.42, ADR-067): what must be held about the drivers
// (tests/wp1/remote-parity-drivers.ts) apart from the scans themselves (tests/unit/architecture/remote-parity.test.ts). Like the
// scans it names no assistant, so it stays out of the legacy-assistant manifest; and it lives here, not in tests/wp1, whose test
// files the WP1 traceability manifest names one by one.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, parseSource, walk } from './renderer-scan'
import { START_DRIVERS, claudeLocalStartNames, secondRemoteStartNames, secondLocalStartNames, localLaunchFinishNames, localAccountNames, ownLaunchNamesOf, stringConstantsOf, variablesSetBy, callRowsMissing, namesSetAlong, CALLS_HELD, type CallRow } from '../../wp1/remote-parity-drivers'
import { commandSecretEnvName } from '../../../src/shared/command-secret'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { composeProviders } from '../../../src/main/providers/compose'
import { providerMembers, _resetProviderRegistryForTest } from '../../../src/main/providers/core'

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

describe('the settings a local start of Claude Code writes are read from both functions that write them (PARI42 PR 6, found by the review of the pull request)', () => {
  const WRITER = 'src/main/hooks/per-session-settings.ts'
  /** The repository's own source, with one line more after the local writer's call of the shared function, where `sesCfg` is in scope. */
  const withOneMoreLine = (line: string) => (file: string): ReturnType<typeof parseSource> => {
    const text = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')
    return parseSource(file === WRITER ? text.replace(/(const sesCfg = sessionSettings\([^\n]*\)\n)/, `$1${line}\n`) : text, file)
  }

  it('the control: the shared function\'s own keys are found', () => {
    expect(claudeLocalStartNames().settings).toEqual(expect.arrayContaining(['disableWorkflows', 'statusLine', 'permissions', 'hooks']))
  })

  it('mutant 3 inside the local writer: a setting set on the file after the shared function is called is found, not only a key of the shared function', () => {
    expect(claudeLocalStartNames(withOneMoreLine('  sesCfg.newSetting = true')).settings).toContain('newSetting')
  })

  it('the one more line is put where the writer calls the shared function: a writer renamed or reshaped fails here instead of passing', () => {
    expect(readFileSync(join(ROOT, WRITER), 'utf8')).toMatch(/const sesCfg = sessionSettings\([^\n]*\)\r?\n/)
  })
})

describe('the variables that keep an account apart on a local start are read from the functions that set them', () => {
  /** The four functions of the account's launch, made up, with one more line wherever a test puts it. */
  const accountSource = (inRealmSet = ''): ReturnType<typeof parseSource> => parseSource(`
    import { realmEnvForProvider } from './providers'
    function withProfileHome(env, home) { const next = { ...env, USERPROFILE: home }; if (linux) next.HOME = home; return realmEnvForProvider('x', next, { set: realmSet }) }
    function profileHomeLaunchBase(env, home) { const next = { ...env, ...sharedConfigPins(home) }; const pathKey = Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'; next[pathKey] = 'p'; return next }
    function profileRealmSet(home) { const realmSet = { USERPROFILE: home }; realmSet.ANTHROPIC_CONFIG_DIR = 'a'; ${inRealmSet} return realmSet }
    function sharedConfigPins(home) { const pins = {}; pins.GIT_CONFIG_GLOBAL = 'g'; pins.npm_config_userconfig = 'n'; pins[\`GIT_CONFIG_KEY_\${count}\`] = 'k'; pins['GIT_CONFIG_COUNT'] = '1'; return pins }
  `, 'made-up.ts')

  it('reads a key, a member, a name in quotes, a family built in a template, a lower-case name and the one key held by hand (PATH); not the options of a call', () => {
    expect(localAccountNames(accountSource())).toEqual(['ANTHROPIC_CONFIG_DIR', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_KEY_*', 'HOME', 'PATH', 'USERPROFILE', 'npm_config_userconfig'])
  })

  it('a key held by hand is held for its own function and its own name only: the same name in another function is reported as unreadable', () => {
    const program = parseSource("function profileHomeLaunchBase(next) { const pathKey = Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'; next[pathKey] = 'p' } function profileRealmSet(next) { const realmSet = {}; const pathKey = Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'; realmSet[pathKey] = 'p'; return realmSet }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'profileHomeLaunchBase')).toEqual(['PATH'])
    expect(ownLaunchNamesOf(program, 'profileRealmSet')).toEqual(['<unreadable realmSet[pathKey]>'])
  })

  it('mutant 17 on made-up source: a variable added to the realm set is found', () => {
    expect(localAccountNames(accountSource(`realmSet.CCC_NEW_ACCOUNT_VARIABLE = home;`))).toContain('CCC_NEW_ACCOUNT_VARIABLE')
  })

  it('a function of the launch that is gone ends the scan, named', () => {
    expect(() => localAccountNames(parseSource('function withProfileHome() {}', 'made-up.ts'))).toThrow(/profileHomeLaunchBase was not found/)
  })

  it('a write its call row holds as a record of the launch is no variable, and the options of a call are not read; every other write is read', () => {
    const fn = parseSource("function f(x) { x.set = 1; x.pinnedCli = 2; return { launchId: 1, set: x } }", 'made-up.ts')
    expect(variablesSetBy(fn, { records: { 'x.set': 'a record', 'x.pinnedCli': 'a record' } })).toEqual([])
    // Not held: every object a function of a start writes is taken for an environment, so a write onto another one is a finding a person reads.
    expect(variablesSetBy(fn).sort()).toEqual(['pinnedCli', 'set'])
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

  it('a launch function is read by its own name: a member, a key, a name in quotes and a lower-case name; not another function', () => {
    const program = parseSource(`
      function startSecondLaunch(request, core) { const env = { CCC_FROM_KEY: 1 }; (env as Record<string, string>).CCC_SESSION_WORKTREE = w; env['CCC_QUOTED_NAME'] = 'x'; env.lower = 1 }
      function startOtherLaunch(request) { env.CCC_NOT_THIS_ONE = 1 }
    `, 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startSecondLaunch')).toEqual(['CCC_FROM_KEY', 'CCC_QUOTED_NAME', 'CCC_SESSION_WORKTREE', 'lower'])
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

  it('a key in an object literal, a key that is a call or a template with no family, and an index are read the same way; an index is read as its text', () => {
    const program = parseSource("const KEY_ENV = 'CCC_KEYED'; function startMadeUp(request) { const o = { [KEY_ENV]: 1, [other]: 2 }; finalSpawnEnv[nameOf(id)] = 'x'; finalSpawnEnv[`${head}_TAIL`] = 'y'; list[0] = 'z' }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'startMadeUp')).toEqual(['0', '<unreadable [other]>', '<unreadable finalSpawnEnv[TemplateLiteral]>', '<unreadable finalSpawnEnv[nameOf()]>', 'CCC_KEYED'])
  })

  it('the top-level const strings of a program are its constants, exported or not; a number, a computed value or a let is none', () => {
    const program = parseSource("const A_ENV = 'CCC_A'; export const B_ENV = 'CCC_B'; const COUNT = 5; const C_ENV = prefix + 'x'; let D_ENV = 'CCC_D'", 'made-up.ts')
    expect(stringConstantsOf(program)).toEqual({ A_ENV: 'CCC_A', B_ENV: 'CCC_B' })
  })
})

// ---- One reader of the variables a start sets (2.1.3-beta.42, PARI42 PR 3, fifth round) ------------------------------------------
// Four rounds found a reader of the variables a start sets beside the shared one, which left a write out without saying so: first the
// start function of a package, then a computed key in the builders and the finish, a lower-case or short name, a function of the start
// nobody read. These hold that the drivers decide which names a function sets in ONE place, and that every function a start passes its
// environment through is read by it or says why not.
// What the check of one reader reads is the shape of the drivers' source: a top-level function that names the node kind of an
// assignment, of an object's keys or of a call is a reader of writes, and it must be the one reader, one of its named steps (used by
// it alone), or a reader of other names that says its one object. A reader that tells a write by another way (a node kind it builds
// from pieces, a helper in another file) is not seen here; the review of the pull request that adds it is the check.

/** The node kinds a reader of writes looks at, named in its source: an assignment, an object's keys, a call. */
const LOOKS_AT_WRITES = new Set(['AssignmentExpression', 'ObjectProperty', 'ObjectExpression', 'CallExpression'])
/** The one reader of variables, and its own steps: each step is used by the one reader and its steps only. */
const ONE_READER = 'variablesSetBy'
const ITS_STEPS = [
  'computedKeyNames', 'settersOf', 'isEnvironmentLiteral', 'literalKeyNames', 'heldAt', 'copiedAsHeld', 'recordAt', 'mentionsAnEnvironment',
  'bindingsIn', 'namesBound', 'setAgain', 'writeTarget', 'membersWritten', 'parentsIn', 'sitsIn', 'rootName', 'sameShape', 'shapeOf', 'writtenAs',
  'namesAnEnvironment', 'spelledAsVariable', 'bare',
  // The allow-list (the seventh round): every use of an environment, proven or a finding, and the calls it proves by their one binding.
  'handedOn', 'unprovenSource', 'literalsOf', 'reached', 'heldCallAt', 'onTheCallList', 'ownFunctionAt', 'globalObjectCall', 'rootOf',
  'functionAt', 'isFunction', 'fileDeclaring', 'bindingIndex', 'declaredIn', 'bindingOf', 'topLevelIn',
]
/** The other functions that look at writes, each reading names that are no variable, of the one object it names. */
const OTHER_READERS: Readonly<Record<string, string>> = {
  claudeLocalStatusNames: 's',
  settingsKeysSet: 'sesCfg',
  dashCKeysIn: '-c',
}

/** The top-level functions of a program (a declaration, exported or not, or a const that holds a function), by name. */
function topLevelFunctions(program: ReturnType<typeof parseSource>): Map<string, ReturnType<typeof parseSource>> {
  const out = new Map<string, ReturnType<typeof parseSource>>()
  for (const s of program.body) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (decl?.type === 'FunctionDeclaration' && decl.id) out.set(decl.id.name, decl)
    if (decl?.type === 'VariableDeclaration') for (const d of decl.declarations) if (d.id?.type === 'Identifier' && /Function/.test(d.init?.type ?? '')) out.set(d.id.name, d.init)
  }
  return out
}

/** What a driver source's functions look at, and which of the named ones each refers to. */
function readersOf(source: string): { looking: string[]; uses: Map<string, Set<string>>; strings: Map<string, Set<string>> } {
  const fns = topLevelFunctions(parseSource(source, 'remote-parity-drivers.ts'))
  const looking: string[] = []
  const uses = new Map<string, Set<string>>()
  const strings = new Map<string, Set<string>>()
  for (const [name, fn] of fns) {
    const used = new Set<string>()
    const said = new Set<string>()
    walk(fn, (n, parent) => {
      if (n.type === 'StringLiteral') said.add(n.value)
      if (n.type === 'Identifier' && fns.has(n.name) && n.name !== name && !(parent?.type === 'MemberExpression' && parent.property === n && !parent.computed)) used.add(n.name)
    })
    if ([...said].some((s) => LOOKS_AT_WRITES.has(s))) looking.push(name)
    uses.set(name, used)
    strings.set(name, said)
  }
  return { looking, uses, strings }
}

/** What is wrong with the readers of writes of a driver source: a reader beside the one, a step used elsewhere, a reader of other names
 *  that does not name its object. Empty when the source has one reader of variables. */
function secondReaders(source: string): string[] {
  const { looking, uses, strings } = readersOf(source)
  const problems: string[] = []
  if (!looking.includes(ONE_READER)) problems.push(`${ONE_READER}, the one reader, is gone`)
  for (const name of looking) if (name !== ONE_READER && !ITS_STEPS.includes(name) && !(name in OTHER_READERS)) problems.push(`${name} looks at writes and is not the one reader`)
  for (const [name, used] of uses) {
    if (name === ONE_READER || ITS_STEPS.includes(name)) continue
    for (const step of ITS_STEPS) if (used.has(step)) problems.push(`${name} uses ${step}, a step of the one reader`)
  }
  for (const [name, object] of Object.entries(OTHER_READERS)) if (looking.includes(name) && !strings.get(name)?.has(object)) problems.push(`${name} reads other names than those of its one object ${object}`)
  return problems
}

describe('the drivers have one reader of the variables a function sets', () => {
  it('variablesSetBy decides which names a function sets, alone: no second function of the drivers looks at writes for variables', () => {
    expect(secondReaders(drivers), 'a function of the drivers decides which variables a function sets beside variablesSetBy: read with it, or name what else it reads (its one object)').toEqual([])
  })

  it('control: a made-up second reader of variables, as an assignment or a call, and the one reader gone, are found', () => {
    expect(secondReaders(`${drivers}\nfunction moreNames(fn: N): string[] { const out: string[] = []; walk(fn, (n) => { if (n.type === 'AssignmentExpression') out.push('x') }); return out }`)).toEqual(['moreNames looks at writes and is not the one reader'])
    expect(secondReaders(`${drivers}\nconst setterNames = (fn: N): string[] => { const out: string[] = []; walk(fn, (n) => { if (n.type === 'CallExpression') out.push('x') }); return out }`)).toEqual(['setterNames looks at writes and is not the one reader'])
    expect(secondReaders(drivers.replace(/\bfunction variablesSetBy\(/, 'function variablesSetByOld('))).toContain(`${ONE_READER}, the one reader, is gone`)
  })
})

describe('the one reader reads every name a start can set', () => {
  it('a name of any case and any length written onto an environment is a variable (Windows reads a name in any case)', () => {
    const fn = parseSource("function f(env, out) { env.npm_config_cache = '1'; env.CCCX = '1'; env.X = '1'; env.Path = '1'; out.NoDefaultCurrentDirectoryInExePath = '1' }", 'made-up.ts')
    expect(variablesSetBy(fn).sort()).toEqual(['CCCX', 'NoDefaultCurrentDirectoryInExePath', 'Path', 'X', 'npm_config_cache'])
  })

  it('the finish: every write is read but the records its call row names, each found at its write with a root no environment gives', () => {
    const records = { 'input.launchPending': 'the held input', 'input.pending.length': 'the held writes' }
    const fn = parseSource("function spawnPtyResolved(input) { input.launchPending = true; input.pending.length = 0; finalSpawnEnv.CCC_A = '1'; finalSpawnEnv['CCC_LIT'] = 'x'; finalSpawnEnv[someKey] = 'y'; finalSpawnEnv.lower = 'z'; other.CCC_SPELLED = 1 }", 'made-up.ts')
    expect(variablesSetBy(fn, { records }).sort()).toEqual(['<unreadable finalSpawnEnv[someKey]>', 'CCC_A', 'CCC_LIT', 'CCC_SPELLED', 'lower'])
  })

  it('a setter of the file (a function that writes the key it is handed) is read at each call, its key read as any computed key', () => {
    const program = parseSource("const KEY_ENV = 'CCC_KEYED'; function setVar(env, name, value) { env[name] = value } function build(env) { setVar(env, 'CCC_SET', '1'); setVar(env, KEY_ENV, '1'); setVar(env, other, '1') }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'build')).toEqual(['<unreadable env[other]>', 'CCC_KEYED', 'CCC_SET'])
  })

  it('an object literal is read when it is an environment (a key spelled as a variable, a spread of one, where one goes), not when it is a call\'s options', () => {
    const fn = parseSource("function f(source, claudeEnv, env) { const a = { ...source, CLAUDE_MULTI_SESSION_ID: 1 }; const spawnEnv = { Path: 'p' }; const b = { cmd: 'x', args: [], env: { ...claudeEnv, PATH: 'p', lower: 1 } }; Object.assign(env, { Other: 1 }); const opts = { sessionId: 1, useResumePicker: true } }", 'made-up.ts')
    expect(variablesSetBy(fn).sort()).toEqual(['CLAUDE_MULTI_SESSION_ID', 'Other', 'PATH', 'Path', 'lower'])
  })

  it('a family held by hand is read for its own function, and only where the key is made by the call it names', () => {
    const family = `${commandSecretEnvName('id')!.slice(0, -2)}*`
    const file = 'src/main/providers/claude/made-up.ts'
    const program = parseSource(`
      import { commandSecretEnvName } from '../../../shared/command-secret'
      function buildClaudeLocalSpawn(opts) { for (const [id] of Object.entries(opts.commandSecrets)) { const name = commandSecretEnvName(id); env[name] = 'x' } }
      function otherFunction(opts) { const name = commandSecretEnvName('a'); env[name] = 'x' }
    `, file)
    expect(ownLaunchNamesOf(program, 'buildClaudeLocalSpawn', {}, file)).toEqual([family])
    expect(ownLaunchNamesOf(program, 'otherFunction', {}, file)).toEqual(['<unreadable env[name]>'])
    const madeOtherwise = parseSource("function buildClaudeLocalSpawn(opts) { const name = pick(opts); env[name] = 'x' }", file)
    expect(ownLaunchNamesOf(madeOtherwise, 'buildClaudeLocalSpawn', {}, file), 'the key\'s one binding is made by another call: not held').toEqual(['<unreadable env[name]>'])
  })

  // The sixth round: a family or a copy hold is checked AT THE WRITE, not once for the whole function. A second key of the same
  // variable name in the same function (P12, P13, P14), a write outside the block or the loop of the one binding, a binding that can
  // be set again, or a key made by a call that is not the one the hold names, is reported as unreadable.
  it('a family hold holds a write only where the key\'s ONE binding in its function is `const name = <its call>(...)`, in whose block the write is (P12)', () => {
    const family = `${commandSecretEnvName('id')!.slice(0, -2)}*`
    const file = 'src/main/providers/claude/made-up.ts'
    const imported = "import { commandSecretEnvName } from '../../../shared/command-secret'\n"
    const read = (body: string, head = imported): string[] => ownLaunchNamesOf(parseSource(`${head}function buildClaudeLocalSpawn(opts) { ${body} }`, file), 'buildClaudeLocalSpawn', {}, file)
    const real = "for (const [id, value] of Object.entries(opts.commandSecrets)) { const name = commandSecretEnvName(id); if (name) env[name] = value }"
    expect(read(real), 'the one binding, made by the imported call: the family').toEqual([family])
    expect(read(`${real} { const name = pickName(opts); env[name] = '1' }`), 'P12: a second key of the same name made another way').toEqual(['<unreadable env[name]>'])
    expect(read(`${real} const f = (name) => { env[name] = '1' }`), 'a parameter of the same name is a second binding').toEqual(['<unreadable env[name]>'])
    expect(read(`${real} try { go() } catch (name) { env[name] = '1' }`), 'a catch binding of the same name is a second binding').toEqual(['<unreadable env[name]>'])
    expect(read(`${real} for (const name in opts) env[name] = '1'`), 'a for-in binding of the same name is a second binding').toEqual(['<unreadable env[name]>'])
    expect(read("{ const name = commandSecretEnvName(opts.id) } env[name] = 'x'"), 'the write is outside the block of the one binding').toEqual(['<unreadable env[name]>'])
    expect(read("let name = commandSecretEnvName(opts.id); name = pick(opts); env[name] = 'x'"), 'a let can be set again').toEqual(['<unreadable env[name]>'])
    expect(read("const commandSecretEnvName = pick; const name = commandSecretEnvName(opts.id); env[name] = 'x'"), 'the call is shadowed in the function').toEqual(['<unreadable env[name]>'])
    expect(read("const name = commandSecretEnvName(opts.id); env[name] = 'x'", ''), 'the call is not imported from the file the hold names').toEqual(['<unreadable env[name]>'])
    expect(read("const name = commandSecretEnvName(opts.id); env[name] = 'x'", "import { commandSecretEnvName } from './elsewhere'\n"), 'imported from another file').toEqual(['<unreadable env[name]>'])
  })

  it('a copy hold holds a write only where the key\'s ONE binding is the const loop over the names of the object it names, and the write is in that loop\'s body (P13, P14)', () => {
    const read = (fn: string, src: string): string[] => ownLaunchNamesOf(parseSource(src, 'made-up.ts'), fn)
    const lookup = (body: string, params = 'env'): string[] => read('withoutCurrentFolderLookup', `function withoutCurrentFolderLookup(${params}) { const out = {}; ${body} return out }`)
    expect(lookup("for (const [k, v] of Object.entries(env)) if (k !== 'X') out[k] = v; out.NoDefaultCurrentDirectoryInExePath = '1';"), 'the one loop over the object the hold names').toEqual(['NoDefaultCurrentDirectoryInExePath'])
    expect(lookup("for (const [k, v] of Object.entries(env)) out[k] = v; out.NoDefaultCurrentDirectoryInExePath = '1'; for (const [k, v] of Object.entries(extraLookup)) out[k] = v;", 'env, extraLookup'), 'P13: a second loop of the same variable over another object').toEqual(['<unreadable out[k]>', 'NoDefaultCurrentDirectoryInExePath'])
    expect(lookup("for (const k of Object.keys(env)) {} out[k] = 'v';"), 'the write is outside the loop\'s body').toEqual(['<unreadable out[k]>'])
    expect(lookup("for (let k of Object.keys(env)) { k = 'NEW'; out[k] = 'v' }"), 'a let loop variable can be set again').toEqual(['<unreadable out[k]>'])
    expect(lookup("for (const [k] of Object.keys(env)) out[k] = 'v';"), 'a pattern over the keys is a letter of a name').toEqual(['<unreadable out[k]>'])
    expect(lookup("env = extra; for (const [k, v] of Object.entries(env)) out[k] = v;", 'env, extra'), 'the parameter copied is set again').toEqual(['<unreadable out[k]>'])
    // The direct start's file, with the direct launch a top-level function of it, as the hold names it.
    const directFile = 'src/main/providers/claude/direct-launch.ts'
    const launch = 'function buildClaudeDirectLaunch(o) { return { file: o.bin } }'
    const readDirect = (src: string): string[] => ownLaunchNamesOf(parseSource(`${launch} ${src}`, directFile), 'claudeDirectStart', {}, directFile)
    const direct = (body: string): string[] => readDirect(`function claudeDirectStart(i) { const direct = buildClaudeDirectLaunch(i); let env = {}; ${body} return env }`)
    expect(direct("for (const [name, value] of Object.entries(direct.env)) { env[name] = value }"), 'the one loop over the direct launch\'s own environment').toEqual([])
    expect(direct("for (const [name, value] of Object.entries(direct.env)) { env[name] = value } for (const [name, value] of Object.entries(i.extra)) env[name] = value;"), 'P14: a second loop of the same variable over another object').toEqual(['<unreadable env[name]>'])
    expect(readDirect("function claudeDirectStart(i) { const direct = otherLaunch(i); let env = {}; for (const [name, value] of Object.entries(direct.env)) env[name] = value; return env }"), 'the object copied is made by another call than the hold names').toEqual(['<unreadable env[name]>'])
  })

  it('a for-of variable named like a held family key is reported as unreadable, not a crash (its declarator has no initialiser)', () => {
    const program = parseSource("function buildClaudeLocalSpawn(opts) { for (const name of ['A']) env[name] = '1' }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'buildClaudeLocalSpawn')).toEqual(['<unreadable env[name]>'])
  })

  it('a copy held by hand adds no name where its key is the variable of a loop over the names it copies, and is unread anywhere else', () => {
    const program = parseSource("function withoutCurrentFolderLookup(env) { const out = {}; for (const [k, v] of Object.entries(env)) if (k !== 'X') out[k] = v; out.NoDefaultCurrentDirectoryInExePath = '1'; return out }", 'made-up.ts')
    expect(ownLaunchNamesOf(program, 'withoutCurrentFolderLookup')).toEqual(['NoDefaultCurrentDirectoryInExePath'])
    const noLoop = parseSource("function withoutCurrentFolderLookup(env) { const out = {}; const k = pick(env); out[k] = 'v'; return out }", 'made-up.ts')
    expect(ownLaunchNamesOf(noLoop, 'withoutCurrentFolderLookup'), 'the key unread, and the environment handed to a function that is not proven').toEqual(['<unreadable env in pick() at line 1>', '<unreadable out[k]>'])
  })
})

// The sixth round's general rule: the one reader FAILS CLOSED. Every hold, exemption or shortcut it takes is taken only where its
// condition is proven at the write; anything it cannot prove there is a finding of its own. Each control below is a write the reader
// took on a condition it did not prove at that write.
describe('the one reader fails closed: every shortcut it takes is proven at the write', () => {
  it('a key that names a constant is its text only where no binding in the function, or around it, shadows the constant', () => {
    const shadowed = parseSource("const NAME_ENV = 'CCC_NAME'; function startMadeUp(r) { const NAME_ENV = pick(r); finalSpawnEnv[NAME_ENV] = 'x' }", 'made-up.ts')
    expect(ownLaunchNamesOf(shadowed, 'startMadeUp'), 'a const of the function of the same name').toEqual(['<unreadable finalSpawnEnv[NAME_ENV]>'])
    const around = parseSource("const NAME_ENV = 'CCC_NAME'; function outer(NAME_ENV) { function startMadeUp() { finalSpawnEnv[NAME_ENV] = 'x' } }", 'made-up.ts')
    expect(ownLaunchNamesOf(around, 'startMadeUp'), 'a parameter of a function around it').toEqual(['<unreadable finalSpawnEnv[NAME_ENV]>'])
    const given = parseSource("function startMadeUp(IMPORTED_ENV) { finalSpawnEnv[IMPORTED_ENV] = 'x' }", 'made-up.ts')
    expect(ownLaunchNamesOf(given, 'startMadeUp', { IMPORTED_ENV: 'CCC_IMPORTED' }), 'a parameter named like a given constant').toEqual(['<unreadable finalSpawnEnv[IMPORTED_ENV]>'])
    const plain = parseSource("const NAME_ENV = 'CCC_NAME'; function startMadeUp(r) { finalSpawnEnv[NAME_ENV] = 'x' }", 'made-up.ts')
    expect(ownLaunchNamesOf(plain, 'startMadeUp'), 'the constant itself').toEqual(['CCC_NAME'])
  })

  it('the one name held by hand (PATH) is held only where its key\'s one binding is the lookup of PATH\'s spelling the hold names', () => {
    const lookup = "const pathKey = Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'"
    const read = (body: string): string[] => ownLaunchNamesOf(parseSource(`function profileHomeLaunchBase(next) { ${body} }`, 'made-up.ts'), 'profileHomeLaunchBase')
    expect(read(`${lookup}; next[pathKey] = 'p'`)).toEqual(['PATH'])
    expect(read("const pathKey = pick(next); next[pathKey] = 'p'"), 'made another way (and the environment handed to a function that is not proven)').toEqual(['<unreadable next in pick() at line 1>', '<unreadable next[pathKey]>'])
    expect(read(`${lookup}; next[pathKey] = 'p'; { const pathKey = 'CCC_OTHER'; next[pathKey] = 'q' }`), 'a second binding of the same name').toEqual(['<unreadable next[pathKey]>'])
    expect(read("next[pathKey] = 'p'"), 'no binding in the function').toEqual(['<unreadable next[pathKey]>'])
  })

  it('a record of the launch is held only at a write of exactly its text, whose root no environment gives; any other write is read; a record not written is a finding', () => {
    const records = { 'run.logSup': 'the run\'s logging supervisor' }
    const read = (src: string, held: Record<string, string> = records): string[] => variablesSetBy(parseSource(src, 'made-up.ts'), { records: held }).sort()
    expect(read("function spawnPtyResolved(o) { let run = null; run = adopt(o); run.logSup = 1 }"), 'the record at its write').toEqual([])
    expect(read("function spawnPtyResolved(o) { let run = null; run = adopt(o); run.logSup = 1; run.logLater = 2; other.lowername = 3 }"), 'a write no record names, onto any object (and what the object so written is made of, by a call that is not proven)').toEqual(['<unreadable adopt() in run at line 1>', 'logLater', 'lowername'])
    expect(read("function spawnPtyResolved(o, finalSpawnEnv) { const run = finalSpawnEnv; run.logSup = 1 }"), 'its root is an environment').toEqual(['logSup'])
    expect(read("function spawnPtyResolved(o, finalSpawnEnv) { let run = null; run = finalSpawnEnv; run.logSup = 1 }"), 'its root is set from an environment').toEqual(['logSup'])
    expect(read("function spawnPtyResolved(o) { run.logSup = 1 }"), 'its root is not bound in the function').toEqual(['logSup'])
    expect(read("function spawnPtyResolved(o) { let run = null; run = adopt(o) }"), 'a record the function no longer writes').toEqual(['<record run.logSup is not written>'])
  })

  it('a record is tied to the binding its own write uses, not to every binding of its name (NIT 3)', () => {
    const records = { 'run.logSup': 'the run\'s logging supervisor', 'failed.sessionEnded': 'the caller\'s mark (a parameter)' }
    const read = (body: string): string[] => {
      const program = parseSource(`function spawnPtyResolved(o, finalSpawnEnv, failed = {}) { const run = adopt(o); run.logSup = 1; failed.sessionEnded = true; ${body} }`, 'made-up.ts')
      return variablesSetBy(program.body[0], { program, records, name: 'spawnPtyResolved' }).sort()
    }
    expect(read(''), 'the records at their writes, one on a parameter of the function read').toEqual([])
    expect(read('[finalSpawnEnv].forEach((run) => { run.logSup = 2 })'), 'd: a parameter of a function inside, of the record\'s name, handed the environment').toContain('logSup')
    expect(read('const tag = (run) => { run.logSup = 2 }; tag(finalSpawnEnv)'), 'the same through a function of its own, which the allow-list lets the environment into').toEqual(['logSup'])
    expect(read('{ const run = finalSpawnEnv; run.logSup = 2 }'), 'a binding of the record\'s name in a block, made from the environment').toEqual(['logSup'])
    expect(read('{ const run = finalSpawnEnv; void run }'), 'that binding, with no write of the record: the record\'s own write is held still').toEqual([])
  })

  it('a setter is read at its calls only where it is proven to write the one key it is handed: its key never set again, no other write in it, called by its own name', () => {
    const read = (src: string): string[] => ownLaunchNamesOf(parseSource(src, 'made-up.ts'), 'build')
    const setter = 'function setVar(env, name, value) { env[name] = value }'
    expect(read(`${setter} function build(env) { setVar(env, 'CCC_SET', '1') }`)).toEqual(['CCC_SET'])
    expect(read("function setVar(env, name, value) { name = 'CCC_X'; env[name] = value } function build(env) { setVar(env, 'CCC_SET', '1') }"), 'its key is set again').toEqual(['<unreadable setVar()>'])
    expect(read("function setVar(env, name, value) { env[name] = value; env.CCC_ALSO = '1' } function build(env) { setVar(env, 'CCC_SET', '1') }"), 'it writes another name too').toEqual(['<unreadable setVar()>'])
    expect(read(`${setter} function build(env, setVar) { setVar(env, 'CCC_SET', '1') }`), 'shadowed in the function').toEqual(['<unreadable setVar()>'])
    expect(read(`${setter} function build(env) { const put = setVar; put(env, 'CCC_SET', '1') }`), 'handed on as a value (and the environment handed to it)').toEqual(['<unreadable env in put() at line 1>', '<unreadable setVar>'])
    expect(read(`${setter} function build(env) { setVar.call(null, env, 'CCC_SET', '1') }`), 'called another way (and the environment handed to it)').toEqual(['<unreadable env in setVar.call() at line 1>', '<unreadable setVar>'])
  })

  it('a setter written as a top-level const arrow or function expression is read at each call, like a declaration (P15)', () => {
    const arrow = parseSource("const putVar = (env, name, value) => { env[name] = value }; function build(env) { putVar(env, 'CCC_ARROW', '1') }", 'made-up.ts')
    expect(ownLaunchNamesOf(arrow, 'build'), 'an arrow setter').toEqual(['CCC_ARROW'])
    const expression = parseSource("export const putVar = function (env, name, value) { env[name] = value }; function build(env) { putVar(env, 'CCC_EXPRESSION', '1') }", 'made-up.ts')
    expect(ownLaunchNamesOf(expression, 'build'), 'a function expression setter').toEqual(['CCC_EXPRESSION'])
    const unclean = parseSource("const putVar = (env, name, value) => { env[name] = value; env.CCC_ALSO = '1' }; function build(env) { putVar(env, 'CCC_ARROW', '1') }", 'made-up.ts')
    expect(ownLaunchNamesOf(unclean, 'build'), 'an arrow setter that writes another name').toEqual(['<unreadable putVar()>'])
  })

  it('a function of a call list written as a top-level const arrow or function expression is found and read by its own name, its holds too', () => {
    const listed = parseSource("const startMadeUp = (env) => { env.CCC_FROM_ARROW = '1' }; export const startOther = function (env) { env.CCC_FROM_EXPRESSION = '1' }", 'made-up.ts')
    expect(ownLaunchNamesOf(listed, 'startMadeUp')).toEqual(['CCC_FROM_ARROW'])
    expect(ownLaunchNamesOf(listed, 'startOther')).toEqual(['CCC_FROM_EXPRESSION'])
    expect(callRowsMissing([{ file: 'made-up.ts', fn: 'startMadeUp', read: 'all' }, { file: 'made-up.ts', fn: 'startOther', read: 'all' }], () => listed)).toEqual([])
    const heldArrow = parseSource("const withoutCurrentFolderLookup = (env) => { const out = {}; for (const [k, v] of Object.entries(env)) out[k] = v; return out }", 'made-up.ts')
    expect(ownLaunchNamesOf(heldArrow, 'withoutCurrentFolderLookup'), 'a copy hold keyed by the const\'s name').toEqual([])
  })

  it('every way a name is written is read: a pattern, ++, a for-of target, a private field, a method or a number or an empty string in an environment', () => {
    expect(variablesSetBy(parseSource("function f(env, obj, list) { ({ a: env.CCC_DESTRUCTURED } = obj); [env.CCC_ARRAY] = list; env.CCC_COUNT++; for (env.CCC_LOOP of list) {} }", 'made-up.ts')).sort())
      .toEqual(['CCC_ARRAY', 'CCC_COUNT', 'CCC_DESTRUCTURED', 'CCC_LOOP'])
    expect(ownLaunchNamesOf(parseSource('class A { #secret = 0; m(env) { this.#secret = 1 } }', 'made-up.ts'), 'm'), 'a private field').toEqual(['<unreadable this.#secret>'])
    expect(variablesSetBy(parseSource("function f() { const env = { PATH() { return 'p' }, 0: 'x', '': 'y' }; return env }", 'made-up.ts')).sort(), 'a method, a number, an empty string')
      .toEqual(['0', '<unreadable {""}>', 'PATH'])
  })

  it('an object literal with a key whose first letter is upper-case is an environment (Path, SystemRoot), handed back with no other sign; an options literal is not', () => {
    expect(variablesSetBy(parseSource("function f(x) { return { Path: x, SystemRoot: 'c' } }", 'made-up.ts')).sort()).toEqual(['Path', 'SystemRoot'])
    expect(variablesSetBy(parseSource("function f(x) { return { cmd: x, args: [], sessionId: 1 } }", 'made-up.ts'))).toEqual([])
  })
})

// The seventh round: the one reader reads by an ALLOW-LIST. An object a function of a start writes, names as an environment, builds
// empty or as an environment, or hands to Object or Reflect, is an environment, and so is what holds it. Every use of one, and every
// use of a held key, is one of the forms the reader proves (a member, a spread, a key read, a test, handed back, handed to a setter,
// to Object.keys or to Object.assign of what is proven, or to a function proven by its one binding: one on the start's call list,
// one of its own, or a call held by hand), or it is a finding of its own, by name and line. A call the reader holds (a setter, the
// call a copy is made from, a function of the call list) is proven by its ONE binding in the whole program, never by its text.
describe('the one reader reads by an allow-list: a use it cannot prove is a finding by name and line', () => {
  it('a write through a call of Reflect or Object is a finding, never skipped: Reflect.set, Reflect.defineProperty, Object.defineProperty, Object.defineProperties', () => {
    const read = (body: string): string[] => variablesSetBy(parseSource(`function f(env, o) {\n${body}\n}`, 'made-up.ts'))
    expect(read("Reflect.set(env, 'CCC_REFLECTED', '1')")).toEqual(['<unreadable env in Reflect.set() at line 2>'])
    expect(read("Reflect.defineProperty(env, 'CCC_DEFINED', { value: '1' })")).toEqual(['<unreadable env in Reflect.defineProperty() at line 2>'])
    expect(read("Object.defineProperty(env, 'CCC_DEFINED', { value: '1', enumerable: true })")).toEqual(['<unreadable env in Object.defineProperty() at line 2>'])
    expect(read("Object.defineProperties(env, { windir: { value: '1' } })")).toEqual(['<unreadable env in Object.defineProperties() at line 2>'])
    expect(read("Reflect.set(o, 'CCC_ON_ANY_OBJECT', '1')"), 'an object with no other sign of an environment').toEqual(['<unreadable o in Reflect.set() at line 2>'])
  })

  it('a form nobody had named: an environment handed to a function that is not proven, directly, in an options object, built empty, or through Object.assign of an unproven call', () => {
    const read = (src: string): string[] => variablesSetBy(parseSource(src, 'made-up.ts')).sort()
    expect(read("function f(env) { tagEnvironment(env); env.CCC_PLAIN = '1' }")).toEqual(['<unreadable env in tagEnvironment() at line 1>', 'CCC_PLAIN'])
    expect(read("function f(env) { tagEnvironment({ env }) }"), 'in an options object').toEqual(['<unreadable env in tagEnvironment() at line 1>'])
    expect(read("function f() { const out = {}; tagEnvironment(out); return { cmd: 'x', env: out } }"), 'built empty, then handed on').toEqual(['<unreadable out in tagEnvironment() at line 1>'])
    expect(read("function f(env) { Object.assign(env, moreVariables()) }"), 'a source of Object.assign made by a function that is not proven').toEqual(['<unreadable moreVariables() in Object.assign() at line 1>'])
    const handsOn = parseSource("function tagEnvironment(env) { env.CCC_HIDDEN = '1' } function setVar(env, name, value) { env[name] = value; tagEnvironment(env) } function build(env) { setVar(env, 'CCC_SET', '1') }", 'made-up.ts')
    expect(ownLaunchNamesOf(handsOn, 'build'), 'a setter that hands its object on is not clean').toEqual(['<unreadable setVar()>'])
  })

  it('an environment handed to a function on the start\'s call list (by its one binding), to a function of its own, to Object.keys, to Object.assign of a literal, or handed back, is no finding', () => {
    const program = parseSource("function build(env) { const own = (e) => { e.CCC_OWN = '1' }; own(env); withLookup(env); for (const k of Object.keys(env)) if (k === 'X') delete env[k]; Object.assign(env, { CCC_ASSIGNED: '1' }); return { cmd: 'x', env } } function withLookup(env) { return env }", 'made-up.ts')
    const rows: CallRow[] = [{ file: 'made-up.ts', fn: 'build', read: 'all' }, { file: 'made-up.ts', fn: 'withLookup', read: 'no', why: 'a made-up function on the list, which hands the environment back' }]
    expect(namesSetAlong(rows, () => program)).toEqual(['CCC_ASSIGNED', 'CCC_OWN'])
    expect(namesSetAlong(rows.slice(0, 1), () => program), 'the same call, its function off the list').toEqual(['<unreadable env in withLookup() at line 1>', 'CCC_ASSIGNED', 'CCC_OWN'])
  })

  it('a call a hold or a setter names is proven by its one binding in the program, not by its text: the direct launch shadowed or made locally, the lookup shadowed by a parameter, a setter shadowed around the function', () => {
    const directFile = 'src/main/providers/claude/direct-launch.ts'
    const readDirect = (src: string): string[] => ownLaunchNamesOf(parseSource(src, directFile), 'claudeDirectStart', {}, directFile)
    const copy = 'const direct = buildClaudeDirectLaunch(i); let env = {}; for (const [name, value] of Object.entries(direct.env)) env[name] = value; return env'
    const launch = 'function buildClaudeDirectLaunch(o) { return { file: o.bin } }'
    expect(readDirect(`${launch} function claudeDirectStart(i) { ${copy} }`), 'the top-level function of the file the hold names').toEqual([])
    expect(readDirect(`${launch} function claudeDirectStart(i) { const buildClaudeDirectLaunch = i.other; ${copy} }`), 'shadowed by a const').toEqual(['<unreadable env[name]>'])
    expect(readDirect(`${launch} function claudeDirectStart(i, buildClaudeDirectLaunch) { ${copy} }`), 'shadowed by a parameter').toEqual(['<unreadable env[name]>'])
    expect(readDirect(`function claudeDirectStart(i) { function buildClaudeDirectLaunch(o) { return { file: o.bin } } ${copy} }`), 'made in the function').toEqual(['<unreadable env[name]>'])
    expect(readDirect(`function claudeDirectStart(i) { ${copy} }`), 'not in the program at all').toEqual(['<unreadable env[name]>'])
    const lookups = 'src/main/windows-programs.ts'
    const without = "function withoutCurrentFolderLookup(env) { const out = {}; for (const [k, v] of Object.entries(env)) out[k] = v; out.NoDefaultCurrentDirectoryInExePath = '1'; return out }"
    const fq = (params: string): string => `function withFullyQualifiedProgramLookup(${params}) { const out = withoutCurrentFolderLookup(env); for (const key of Object.keys(out)) { if (key.toUpperCase() !== 'PATH') continue; out[key] = 'p' } return out }`
    const rows: CallRow[] = [{ file: lookups, fn: 'withFullyQualifiedProgramLookup', read: 'all' }, { file: lookups, fn: 'withoutCurrentFolderLookup', read: 'all' }]
    expect(namesSetAlong(rows, () => parseSource(`${without} ${fq('env')}`, lookups)), 'the lookup the hold names').toEqual(['NoDefaultCurrentDirectoryInExePath'])
    expect(namesSetAlong(rows, () => parseSource(`${without} ${fq('env, withoutCurrentFolderLookup = (e) => e')}`, lookups)), 'the lookup shadowed by a parameter').toContain('<unreadable out[key]>')
    const setter = 'function setVar(env, name, value) { env[name] = value }'
    const around = parseSource(`${setter} function outer(setVar) { function build(env) { setVar(env, 'CCC_SET', '1') } return build }`, 'made-up.ts')
    expect(ownLaunchNamesOf(around, 'build'), 'a setter shadowed by a parameter of a function around the one read').toEqual(['<unreadable setVar()>'])
  })

  it('what carries an environment is held to the same list: an alias, a field of a literal, a parameter of its own function, what that function hands back; and what one is made of', () => {
    const read = (src: string): string[] => variablesSetBy(parseSource(src, 'made-up.ts')).sort()
    expect(read('function f(env) { const alias = env; tagEnvironment(alias) }'), 'an alias').toEqual(['<unreadable alias in tagEnvironment() at line 1>'])
    expect(read('function f(env) { const opts = { env }; tagEnvironment(opts) }'), 'a field of a literal').toEqual(['<unreadable opts in tagEnvironment() at line 1>'])
    expect(read('function f(env) { const own = (e) => tagEnvironment(e); own(env) }'), 'a parameter of a function of its own').toEqual(['<unreadable e in tagEnvironment() at line 1>'])
    expect(read('function f(env) { const own = () => env; tagEnvironment(own()) }'), 'handed back by a function of its own').toEqual(['<unreadable env in tagEnvironment() at line 1>'])
    expect(read("function f(env) { env.assign('X', '1') }"), 'a method called on it').toEqual(['<unreadable env in env.assign() at line 1>'])
    expect(read("function f() { const env = Object.fromEntries([['CCC_X', '1']]); return { cmd: 'x', env } }"), 'made by a call that is not proven').toEqual(['<unreadable Object.fromEntries() in env at line 1>'])
    expect(read("function f(env) { return { cmd: 'x', env: { ...env, ...extra() } } }"), 'a spread of a call that is not proven into an environment').toEqual(['<unreadable ...extra() at line 1>'])
    expect(read("function f() { const out = { lower: 1 }; out.CCC_X = '1'; return out }"), 'a literal a binding written as an environment is made of is one: its keys are read').toEqual(['CCC_X', 'lower'])
    const direct = 'src/main/providers/claude/direct-launch.ts'
    const rows = (withRule: boolean): CallRow[] => [{ file: direct, fn: 'claudeDirectStart', read: 'all' }, ...(withRule ? [{ file: direct, fn: 'askGitEnvironment', read: 'no' as const, why: 'a made-up row for the function the held call stands for, which sets the git ceiling' }] : [])]
    const start = (body: string): string[] => namesSetAlong(rows(true), () => parseSource(`function claudeDirectStart(i) { let env = {}; ${body} return { cmd: 'x', env } }`, direct))
    expect(start('env = i.askGit(env);'), 'a call held by hand, its root the function\'s own parameter').toEqual([])
    expect(start('{ const i = other; env = i.askGit(env) }'), 'its root bound twice').toEqual(['<unreadable env in i.askGit() at line 1>', '<unreadable i.askGit() in env at line 1>'])
    expect(namesSetAlong(rows(false), () => parseSource("function claudeDirectStart(i) { let env = {}; env = i.askGit(env); return { cmd: 'x', env } }", direct)), 'the function it stands for off the list').toEqual(['<unreadable env in i.askGit() at line 1>', '<unreadable i.askGit() in env at line 1>'])
  })

  it('a call held by hand is held where its function calls it, by that text, and stands for a function of the same start\'s call list', () => {
    /** The text of a callee as the holds write it (`provider.localLaunch.start`), or nothing for another shape. */
    const textOf = (n: ReturnType<typeof parseSource> | undefined): string | undefined =>
      n?.type === 'Identifier' ? n.name : n?.type === 'MemberExpression' && n.computed !== true && n.property?.type === 'Identifier' ? (textOf(n.object) === undefined ? undefined : `${textOf(n.object)}.${n.property.name}`) : undefined
    /** Whether the function a row names calls `callee` by that text. */
    const calls = (row: CallRow, callee: string): boolean => {
      let fn: ReturnType<typeof parseSource> | undefined
      walk(parseSource(readFileSync(join(ROOT, row.file), 'utf8'), row.file), (n) => {
        if (fn === undefined && ((n.type === 'FunctionDeclaration' && n.id?.name === row.fn) || (n.type === 'VariableDeclarator' && n.id?.name === row.fn && /Function/.test(n.init?.type ?? '')))) fn = n
      })
      let found = false
      if (fn !== undefined) walk(fn, (n) => { if (n.type === 'CallExpression' && textOf(n.callee) === callee) found = true })
      return found
    }
    const stale = Object.entries(CALLS_HELD).filter(([key, held]) => {
      const fn = key.slice(0, key.indexOf(':'))
      const callee = key.slice(key.indexOf(':') + 1)
      return !Object.values(START_DRIVERS).map((driver) => driver.calls).some((rows) => rows.some((row) => row.fn === fn && row.read === 'all' && rows.some((r) => r.fn === held.is) && calls(row, callee)))
    }).map(([key]) => key)
    expect(stale, 'a call held for a function no start reads, a call it no longer makes, or one standing for a function off its list').toEqual([])
  })
})

describe('every function a start passes its environment through is read by the one reader or says why not', () => {
  it('each driver names its call list, each function on it is in its file, and one not read has a reason', () => {
    for (const [id, driver] of Object.entries(START_DRIVERS)) {
      const calls = (driver as { calls?: ReadonlyArray<{ file: string; fn: string; read: string; why?: string }> }).calls
      expect(calls, `${id}: the driver names no call list of its local start`).toBeDefined()
      expect(callRowsMissing(calls as never), `${id}: a function on the call list is not in its file (renamed or gone): read the start again`).toEqual([])
      for (const row of calls!) if (row.read === 'no') expect((row.why ?? '').length, `${id}: ${row.fn} is not read and gives no reason`).toBeGreaterThanOrEqual(40)
      expect(calls!.filter((row) => row.read !== 'no').length, `${id}: the call list reads nothing`).toBeGreaterThanOrEqual(2)
      expect(driver.local().env, `${id}: the local side's variables are not the names its call list sets`).toEqual(namesSetAlong(calls as never))
    }
  })

  // P17: pty-manager hands a builder the terminal tab's variables, merged by terminalTabEnvOf from every registered package that offers
  // terminalTabEnv. Neither was on a call list, so a package that adds terminalTabEnv would add variables to every terminal tab unseen.
  /** Whether a package's index offers terminalTabEnv: `offers`, `none`, or why the file cannot be read for it. An offer is any form a
   *  package can give the member in: a method or a field of a class, a method or a member of an object literal (also written short), a
   *  property assigned (`p.terminalTabEnv = ...`), each by its name or a string. It FAILS CLOSED: any other mention of the name (a key
   *  through a variable, a string handed to a call, an export of that name) and a class that inherits members the file does not show,
   *  where the file offers none of its own, make the index unreadable, never `none`. A mention that offers nothing is read: a type, a
   *  member read, a binding of that name (what a member written short holds). What no mention shows at all (a member mixed in from
   *  another file) is caught by the check of the registered packages as they run (providerMembers), below. */
  const terminalTabEnvOffer = (program: ReturnType<typeof parseSource>): string => {
    const NAME = 'terminalTabEnv'
    type Node = ReturnType<typeof parseSource>
    const named = (k: Node | undefined, computed: boolean): boolean => (computed ? k?.type === 'StringLiteral' && k.value === NAME : (k?.type === 'Identifier' && k.name === NAME) || (k?.type === 'StringLiteral' && k.value === NAME))
    const read = new Set<Node>()
    let offers = false
    let inherits = false
    walk(program, (n, parent) => {
      if (/^(?:ClassMethod|ClassProperty|ObjectMethod|ObjectProperty)$/.test(n.type) && named(n.key, n.computed === true)) {
        if (n.type === 'ObjectProperty' && parent?.type === 'ObjectPattern') return
        offers = true
        read.add(n.key)
        if (n.type === 'ObjectProperty' && n.shorthand === true) read.add(n.value)
      }
      if (n.type === 'AssignmentExpression' && (n.left?.type === 'MemberExpression' || n.left?.type === 'OptionalMemberExpression') && named(n.left.property, n.left.computed === true)) { offers = true; read.add(n.left.property) }
      if ((n.type === 'ClassDeclaration' || n.type === 'ClassExpression') && n.superClass != null) inherits = true
      // A mention that offers nothing: a member read (not written), a type's member, a binding of that name, a key of a pattern.
      if ((n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') && n.computed !== true && n.property?.name === NAME && !(parent?.type === 'AssignmentExpression' && parent.left === n)) read.add(n.property)
      if (/^(?:TSPropertySignature|TSMethodSignature)$/.test(n.type) && named(n.key, n.computed === true)) read.add(n.key)
      if (n.type === 'ObjectProperty' && parent?.type === 'ObjectPattern' && named(n.key, n.computed === true)) { read.add(n.key); read.add(n.value) }
      if (n.type === 'VariableDeclarator' || n.type === 'FunctionDeclaration') { const id = n.id; if (id?.type === 'Identifier' && id.name === NAME) read.add(id) }
      if (n.type === 'ImportSpecifier' && n.local?.name === NAME) { read.add(n.local); read.add(n.imported) }
    })
    const unread: string[] = []
    walk(program, (n, parent) => {
      if (((n.type === 'Identifier' && n.name === NAME) || (n.type === 'StringLiteral' && n.value === NAME)) && !read.has(n)) unread.push(`<unreadable ${NAME} in ${parent?.type ?? 'the file'} at line ${n.loc?.start.line ?? 0}>`)
    })
    if (unread.length > 0) return unread[0]
    if (inherits && !offers) return '<unreadable: a class inherits members the file does not show>'
    return offers ? 'offers' : 'none'
  }
  /** What is missing for the terminal tab's variables: the merge, or a package that offers terminalTabEnv, on a call list beside it. */
  const tabEnvRowsMissing = (lists: ReadonlyArray<ReadonlyArray<{ file: string; fn: string }>>): string[] => {
    const merge = 'src/main/providers/core/spawn-part.ts terminalTabEnvOf'
    const withMerge = lists.filter((calls) => calls.some((r) => `${r.file} ${r.fn}` === merge))
    const missing = withMerge.length === 0 ? [merge] : []
    for (const id of PROVIDER_IDS) {
      const file = `src/main/providers/${id}/index.ts`
      const offer = terminalTabEnvOffer(parseSource(readFileSync(join(ROOT, file), 'utf8'), file))
      if (offer !== 'offers' && offer !== 'none') missing.push(`${file} ${offer}`)
      else if (offer === 'offers' && !withMerge.some((calls) => calls.some((r) => r.file === file && r.fn === 'terminalTabEnv'))) missing.push(`${file} terminalTabEnv`)
    }
    return missing
  }

  it('the terminal tab\'s variables: terminalTabEnvOf and the terminalTabEnv of every package that offers one are on the call list that hands them to its builder (P17)', () => {
    const lists = Object.values(START_DRIVERS).map((d) => d.calls)
    expect(tabEnvRowsMissing(lists), 'put the merge and each package\'s terminalTabEnv on the call list of the start whose builder takes them').toEqual([])
    const without = lists.map((calls) => calls.filter((r) => r.fn !== 'terminalTabEnv'))
    expect(tabEnvRowsMissing(without).length, 'control: a call list without a package\'s terminalTabEnv is found').toBeGreaterThan(0)
  })

  it('P17 reads every form a package can offer terminalTabEnv in, and fails closed on an index it cannot read for it (NIT 4)', () => {
    const offer = (src: string): string => terminalTabEnvOffer(parseSource(src, 'src/main/providers/made-up/index.ts'))
    expect(offer('class P { terminalTabEnv(s) { return {} } }'), 'a method').toBe('offers')
    expect(offer('class P { terminalTabEnv = (s) => ({}) }'), 'a class field that holds an arrow').toBe('offers')
    expect(offer("const p = { id: 'x' }; p.terminalTabEnv = (s) => ({})"), 'a property assigned').toBe('offers')
    expect(offer('export const p = { terminalTabEnv: (s) => ({}) }'), 'a member of an object literal').toBe('offers')
    expect(offer('const terminalTabEnv = (s) => ({}); export const p = { terminalTabEnv }'), 'a member of an object literal, written short').toBe('offers')
    expect(offer('export const p = { terminalTabEnv(s) { return {} } }'), 'a method of an object literal').toBe('offers')
    expect(offer("class P { id = 'x' }"), 'no offer').toBe('none')
    expect(offer("const k = 'terminalTabEnv'; class P { [k]() { return {} } }"), 'a key the file names through a variable').toMatch(/^<unreadable/)
    expect(offer("class P {} Object.defineProperty(P.prototype, 'terminalTabEnv', { value: () => ({}) })"), 'a member defined by a call').toMatch(/^<unreadable/)
    expect(offer("class P extends Base { id = 'x' }"), 'a class that inherits members the file does not show').toMatch(/^<unreadable/)
    expect(offer('interface S { terminalTabEnv?(s: unknown): Record<string, string> } class P { id = 1; tab(s) { return this.terminalTabEnv?.(s) } }'), 'a mention that offers nothing: a type, a member read').toBe('none')
  })

  it('P17: what the package files are read to offer is what the registered packages offer as they run (providerMembers)', () => {
    /** The ids in one list and not the other, both ways. */
    const differ = (read: readonly string[], running: readonly string[]): string[] => [...read.filter((id) => !running.includes(id)), ...running.filter((id) => !read.includes(id))]
    _resetProviderRegistryForTest()
    try {
      composeProviders()
      const running = providerMembers(['terminalTabEnv']).map((m) => m.id)
      const read = PROVIDER_IDS.filter((id) => terminalTabEnvOffer(parseSource(readFileSync(join(ROOT, `src/main/providers/${id}/index.ts`), 'utf8'), id)) === 'offers')
      expect(running.length, 'control: at least one registered package offers terminalTabEnv').toBeGreaterThanOrEqual(1)
      expect(differ(read, running), 'a package offers terminalTabEnv in a form its file is not read for, or is read to offer one it does not').toEqual([])
      expect(differ(read.slice(1), running).length, 'control: one package\'s offer left out is found').toBeGreaterThan(0)
    } finally {
      _resetProviderRegistryForTest()
    }
  })

  it('Claude Code\'s local side has the four names its start\'s small functions set: the lookup setting, the resume list\'s Claude Code, the Ask mod\'s plugin folders, the Button secrets\' family', () => {
    const four = ['NoDefaultCurrentDirectoryInExePath', 'CCC_CLAUDE_BIN', 'CLAUDE_CODE_PLUGIN_DIRS', `${commandSecretEnvName('id')!.slice(0, -2)}*`]
    expect(START_DRIVERS.claude.local().env, 'withFullyQualifiedProgramLookup, buildClaudeDirectLaunch, withAskModPluginDir and buildClaudeLocalSpawn are read').toEqual(expect.arrayContaining(four))
    expect(START_DRIVERS.claude.control.localEnv, 'the control of Claude Code\'s local side names them').toEqual(expect.arrayContaining(four))
  })
})
