// What a start in an account's home on this computer comes out as, for Windows, macOS and Linux: every variable of it
// in its order, what is recorded of it for the preflight, and the words of every refusal. The first half is the
// composition a session, a terminal tab and every probe start with; the second is the reviewer's. Records:
// tests/fixtures/account-home-record/composition-<platform>.json and review-<platform>.json.
// No link and no other program is made here: the calls that would make one are answered by the test.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { envTable, matchesRecord, placedBy } from '../../helpers/account-home-record'

const h = vi.hoisted(() => ({ resources: '', told: [] as unknown[][] }))
vi.mock('node:child_process', async (importOriginal) => {
  const none = (): never => { throw new Error('no program runs in this test') }
  return { ...(await importOriginal<typeof import('node:child_process')>()), execFile: none, execFileSync: none, spawn: none, spawnSync: none }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources, getDataDirectory: () => h.resources, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: () => {},
  logWarn: (line: string) => { if (/^\[managed-launch\]|primary/.test(line)) h.told.push(['warn', line]) },
  logError: () => {},
}))
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  recordManagedLaunchPreflight: (...a: unknown[]) => { h.told.push(['preflight', ...a]); return null },
}))
vi.mock('../../../src/main/managed-launch-state', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-state')>()),
  recordAmbientStrip: (home: string, names: readonly string[]) => { h.told.push(['ambient-strip', home, [...names]]) },
}))

type Platform = 'win32' | 'darwin' | 'linux'
type Env = Record<string, string>
const PLATFORMS: readonly Platform[] = ['win32', 'darwin', 'linux']
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }

const PRIMARY = 'profile-made-up-0'
const ACCOUNT = 'profile-made-up-1'
const UNCHECKED = 'profile-made-up-2'
const UNANSWERED = 'profile-made-up-3'
const NOT_A_FOLDER = 'profile-made-up-4'

let root = ''
beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'account-home-record-')))
  // No link is made in this file: a home's links are asked of these, which answer without making one.
  vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {})
  vi.spyOn(fs, 'linkSync').mockImplementation(() => {})
  vi.stubEnv('SystemRoot', 'C:\\Windows')
})
afterAll(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  if (realHome.HOME === undefined) delete process.env.HOME; else process.env.HOME = realHome.HOME
  if (realHome.USERPROFILE === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = realHome.USERPROFILE
  // Only this file's own folder directly under the temp folder.
  if (path.basename(root).startsWith('account-home-record-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true })
})

/** The app's modules as they are on `platform`, with its packages composed. */
async function loaded(platform: Platform) {
  vi.resetModules()
  Object.defineProperty(process, 'platform', { ...realPlatform, value: platform })
  const profiles = await import('../../../src/main/account-profiles')
  const core = await import('../../../src/main/providers/core')
  const compose = await import('../../../src/main/providers/compose')
  const accountHome = await import('../../../src/main/providers/claude/account-home')
  core._resetProviderRegistryForTest()
  compose.composeProviders()
  const claude = core.tryGetProviderPackage('claude')!
  return { profiles, core, compose, claude, composeStart: accountHome.withProfileHome, reviewLaunch: accountHome.profileRealmLaunch }
}

/** One test's accounts folder, and the ways a person's own home can be set up beside it. */
function layout(name: string) {
  const base = path.join(root, name)
  const resources = path.join(base, 'resources')
  const accounts = path.join(resources, 'account-profiles')
  const shared = path.join(base, 'shared')
  fs.mkdirSync(accounts, { recursive: true })
  fs.mkdirSync(shared, { recursive: true })
  const userHome = (name: string, files: readonly string[]): string => {
    const dir = path.join(base, name)
    fs.mkdirSync(dir, { recursive: true })
    for (const file of files) {
      const at = path.join(dir, ...file.split('/'))
      fs.mkdirSync(path.dirname(at), { recursive: true })
      fs.writeFileSync(at, '# made up\n')
    }
    return dir
  }
  const list = (value: unknown): void => { fs.writeFileSync(path.join(accounts, 'profiles.json'), typeof value === 'string' ? value : JSON.stringify(value)) }
  const row = (id: string, primary: boolean) => ({ id, name: 'Made up', accountEmail: `${id}@example.invalid`, createdAt: 0, ...(primary ? { isPrimary: true } : {}) })
  list({ profiles: [row(PRIMARY, true), row(ACCOUNT, false), row(UNCHECKED, false), row(UNANSWERED, false), row(NOT_A_FOLDER, false)] })
  return { base, resources, accounts, shared, userHome, list, row, home: (id: string) => path.join(accounts, id) }
}

/** The person's own home for one case: what os.homedir() answers, and what git and npm files it has. */
const livingIn = (dir: string): void => { process.env.HOME = dir; process.env.USERPROFILE = dir }

/** A sign-in folder rule that passes every folder it is asked about, making each one that is not there. */
const passing = (dirs: readonly string[]) => dirs.map((dir) => { fs.mkdirSync(dir, { recursive: true }); return { dir, ok: true, detail: 'owner-only' } })
const unanswered = (dirs: readonly string[]) => dirs.map((dir) => ({ dir, ok: false, detail: 'no answer', unread: true as const }))
const never = () => new Promise<never>(() => {})

const VERDICTS: Record<string, unknown> = {
  clean: { status: 'clean' },
  refused: { status: 'refused', keys: ['settings.json: apiKeyHelper', 'settings.local.json: env.ANTHROPIC_BASE_URL'] },
  'not-scanned': { status: 'not-scanned', reason: 'timed-out' },
  none: null,
}

describe.each(PLATFORMS)('a start in an account\'s home, as it is composed on %s', (platform) => {
  it('is every variable, record and refusal of the record', async () => {
    h.told.length = 0
    const app = await loaded(platform)
    const at = layout(platform)
    h.resources = at.resources
    app.profiles._setRootsForTest({ resourcesDir: at.resources, sharedRoot: at.shared })
    const plain = at.userHome('home-plain', [])
    livingIn(plain)
    const roots = [[at.base, '<root>']] as const
    const place = placedBy(roots)
    const envs = envTable(place)
    const cases: Record<string, unknown> = {}

    // Windows is the platform whose sign-in folders are checked owner-only before anything runs in them.
    if (platform === 'win32') app.profiles._setCredentialFolderRuleForTest(passing)
    for (const id of [PRIMARY, ACCOUNT]) {
      fs.mkdirSync(path.join(at.home(id), '.claude'), { recursive: true })
      await app.profiles.checkProfileCredentialFolders(id)
    }

    const cwd = path.join(at.base, 'project')
    const BASE: Env = {
      PATH: ['made-up-bin-a', 'made-up-bin-b'].join(path.delimiter), SystemRoot: 'C:\\Windows', EDITOR: 'made-up-editor',
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'Made Up', npm_config_userconfig: 'made-up-npmrc',
      npm_config_registry: 'https://registry.invalid', HOME: 'made-up-home', USERPROFILE: 'made-up-profile',
    }
    const run = (name: string, env: Env, home: string | null, context?: Record<string, unknown>, passPlatform = true): void => {
      const before = h.told.length
      const handed = { ...env }
      let result: unknown
      let returned: unknown
      try {
        returned = passPlatform ? app.composeStart(handed, home, context as never, platform) : app.composeStart(handed, home, context as never)
        result = returned === handed ? { same: envs.ref(returned) } : { env: envs.ref(returned) }
      } catch (err) {
        result = { refused: place((err as Error).message) }
      }
      expect(handed, `${name}: the environment handed in is left as it was`).toEqual(env)
      const told = h.told.slice(before).map((row) => {
        if (row[0] !== 'preflight') return place(row)
        const [, launchId, profileId, startHome, startEnv, ...rest] = row
        return place(['preflight', launchId, profileId, startHome, startEnv === returned ? 'the returned environment' : envs.ref(startEnv), ...rest])
      })
      cases[name] = { result, told }
    }

    // Every kind of caller, its directory's verdict clean and refused.
    const diagnostics = await import('../../../src/main/managed-launch-diagnostics')
    const CALLERS: ReadonlyArray<readonly [string, boolean]> = [
      ['tab-made-up', false], ['headless', true], ['cloud-agent', false], ['insights', false],
      [diagnostics.AUTH_STATUS_LAUNCH_ID, true], ['auth-logout', true], ['setup-token', true],
    ]
    for (const [launchId, probe] of CALLERS) {
      for (const verdict of ['clean', 'refused']) {
        run(`${launchId}, verdict ${verdict}`, BASE, at.home(ACCOUNT), { launchId, cwd, probe, projectGate: VERDICTS[verdict] })
      }
    }
    const tab = { launchId: 'tab-made-up', cwd, probe: false }
    run('tab, verdict not scanned', BASE, at.home(ACCOUNT), { ...tab, projectGate: VERDICTS['not-scanned'] })
    run('tab, verdict none', BASE, at.home(ACCOUNT), { ...tab, projectGate: VERDICTS.none })
    run('tab, a directory and no verdict', BASE, at.home(ACCOUNT), tab)
    run('probe, a directory and no verdict', BASE, at.home(ACCOUNT), { ...tab, launchId: 'headless', probe: true })
    run('tab, no directory and no verdict', BASE, at.home(ACCOUNT), { launchId: 'tab-made-up', probe: false })
    run('tab, no directory, verdict refused', BASE, at.home(ACCOUNT), { launchId: 'tab-made-up', probe: false, projectGate: VERDICTS.refused })
    run('tab, a pinned program', BASE, at.home(ACCOUNT), { ...tab, projectGate: VERDICTS.clean, pinnedCli: { version: '9.9.9', installed: true } })
    run('no context', BASE, at.home(ACCOUNT))
    run('the platform left to the process', BASE, at.home(ACCOUNT), { ...tab, projectGate: VERDICTS.clean }, false)

    // The homes a start can be handed.
    const clean = { ...tab, projectGate: VERDICTS.clean }
    run('no home', BASE, null, clean)
    run('an empty home', BASE, '', clean)
    run('no home and a refused verdict', BASE, null, { ...tab, projectGate: VERDICTS.refused })
    run('the primary account', BASE, at.home(PRIMARY), clean)
    run('a home outside the accounts folder', BASE, path.join(at.base, 'elsewhere', ACCOUNT), clean)
    run('a home no account id can be read from', BASE, path.join(at.accounts, 'Not An Id'), clean)
    run('a folder inside an account home', BASE, path.join(at.home(ACCOUNT), '.claude'), clean)

    // The variables the package removes or owns, and names an environment cannot carry.
    const inherited = [...app.claude.ambientAuthVariables, ...app.claude.ownedLaunchVariables]
    const everything: Env = { ...BASE }
    for (const name of inherited) everything[name] = `made-up ${name}`
    Object.assign(everything, {
      anthropic_api_key: 'made-up lower', Claude_Config_Dir: 'made-up mixed', userprofile: 'made-up lower profile', Home: 'made-up mixed home',
      'BAD=NAME': 'made-up', 'BAD\nNAME': 'made-up', MADE_UP_TWO_LINES: 'one\ntwo', MADE_UP_NUL: 'a\0b', MADE_UP_EMPTY: '',
    })
    run('everything inherited', everything, at.home(ACCOUNT), clean)

    // PATH present (above), absent, empty, under another spelling, twice, and already holding the home's own folder.
    const { PATH: _path, ...noPath } = BASE
    run('no PATH', noPath, at.home(ACCOUNT), clean)
    run('an empty PATH', { ...noPath, PATH: '' }, at.home(ACCOUNT), clean)
    run('PATH spelled Path', { ...noPath, Path: ['made-up-bin-a'].join(path.delimiter) }, at.home(ACCOUNT), clean)
    run('PATH under two spellings', { ...noPath, Path: 'made-up-bin-a', PATH: 'made-up-bin-b' }, at.home(ACCOUNT), clean)
    run('PATH already holding the folder', { ...noPath, PATH: ['made-up-bin-a', path.join(at.home(ACCOUNT), '.LOCAL', 'BIN'), 'made-up-bin-b'].join(path.delimiter) }, at.home(ACCOUNT), clean)

    // The person's own git and npm files, which a start keeps pointing at.
    const bare = { PATH: 'made-up-bin-a', SystemRoot: 'C:\\Windows' }
    livingIn(at.userHome('home-files', ['.gitconfig', '.npmrc']))
    run('own git and npm files', bare, at.home(ACCOUNT), clean)
    run('own git and npm files, and settings of the caller\'s', BASE, at.home(ACCOUNT), clean)
    livingIn(at.userHome('home-xdg', ['.gitconfig', '.config/git/config']))
    run('own git file beside a second one', bare, at.home(ACCOUNT), clean)
    const elsewhere = path.join(at.base, 'xdg-elsewhere')
    at.userHome('xdg-elsewhere', ['git/config'])
    livingIn(at.userHome('home-xdg-named', ['.gitconfig']))
    run('a second git file named by the caller', { ...bare, XDG_CONFIG_HOME: elsewhere }, at.home(ACCOUNT), clean)
    // A .gitconfig that is a link, answered as one: no link is made.
    const linked = at.userHome('home-linked', ['.gitconfig', '.config/git/config'])
    livingIn(linked)
    const lstat = fs.lstatSync
    const asLink = vi.spyOn(fs, 'lstatSync').mockImplementation(((p: fs.PathLike, ...rest: unknown[]) => {
      const found = (lstat as (...a: unknown[]) => fs.Stats)(p, ...rest)
      if (String(p) === path.join(linked, '.gitconfig')) found.isSymbolicLink = () => true
      return found
    }) as typeof fs.lstatSync)
    run('a linked git file beside a second one', bare, at.home(ACCOUNT), clean)
    run('a linked git file, after the caller\'s own entries', BASE, at.home(ACCOUNT), clean)
    run('a linked git file, and a count that cannot be read', { ...bare, GIT_CONFIG_COUNT: 'x' }, at.home(ACCOUNT), clean)
    asLink.mockRestore()
    livingIn(plain)

    // macOS: only the primary account starts. What the list says decides, and a list that cannot be read refuses.
    at.list('not a list')
    run('the list cannot be read', BASE, at.home(ACCOUNT), clean)
    run('the list cannot be read, no account id', BASE, path.join(at.base, 'elsewhere', ACCOUNT), clean)
    at.list({ profiles: [at.row(ACCOUNT, false)] })
    run('a list with no primary', BASE, at.home(ACCOUNT), clean)
    at.list({ profiles: [at.row(PRIMARY, true), at.row(ACCOUNT, false)] })

    // The sign-in folders: not checked yet, a check that gave no read, and a folder that is not one.
    if (platform === 'win32') {
      fs.mkdirSync(path.join(at.home(NOT_A_FOLDER)), { recursive: true })
      fs.writeFileSync(path.join(at.home(NOT_A_FOLDER), '.claude'), 'made up')
      run('a sign-in folder that is a file', BASE, at.home(NOT_A_FOLDER), clean)
      fs.mkdirSync(path.join(at.home(UNANSWERED), '.claude'), { recursive: true })
      app.profiles._setCredentialFolderRuleForTest(unanswered)
      await app.profiles.checkProfileCredentialFolders(UNANSWERED)
      run('folders whose check gave no read', BASE, at.home(UNANSWERED), clean)
      fs.mkdirSync(path.join(at.home(UNCHECKED), '.claude'), { recursive: true })
      app.profiles._setCredentialFolderRuleForTest(never)
      run('folders not checked yet', BASE, at.home(UNCHECKED), clean)
      run('folders not checked yet, verdict refused', BASE, at.home(UNCHECKED), { ...tab, projectGate: VERDICTS.refused })
      app.profiles._setCredentialFolderRuleForTest(null)
    }

    // With no package registered, the environment cannot be made safe.
    app.core._resetProviderRegistryForTest()
    run('no package registered', BASE, at.home(ACCOUNT), clean)
    app.compose.composeProviders()

    matchesRecord(`composition-${platform}`, { platform, inherited, envs: envs.all(), cases })
  })

  it('is every variable, record and refusal of the reviewer\'s record', async () => {
    h.told.length = 0
    const app = await loaded(platform)
    const at = layout(`${platform}-review`)
    h.resources = at.resources
    app.profiles._setRootsForTest({ resourcesDir: at.resources, sharedRoot: at.shared })
    const plain = at.userHome('home-plain', [])
    livingIn(plain)
    const place = placedBy([[at.base, '<root>']])
    const envs = envTable(place)
    const cases: Record<string, unknown> = {}
    const source: Env = {
      PATH: ['made-up-bin-a', 'made-up-bin-b'].join(path.delimiter), SystemRoot: 'C:\\Windows', EDITOR: 'made-up-editor',
      ANTHROPIC_API_KEY: 'made-up key', CLAUDE_CONFIG_DIR: 'made-up dir', USERPROFILE: 'made-up-profile',
    }
    const seen = (launch: Record<string, unknown>): unknown =>
      ('refused' in launch ? { refused: place(launch.refused) } : place({ ...launch, baseEnv: envs.ref(launch.baseEnv) }))
    const run = (name: string, profileId: string, env: Env = source): void => {
      const before = h.told.length
      let result: unknown
      try { result = seen(app.reviewLaunch(profileId, env) as unknown as Record<string, unknown>) } catch (err) { result = { threw: place((err as Error).message) } }
      cases[name] = { result, told: h.told.slice(before).map((row) => place(row)) }
    }

    if (platform === 'win32') app.profiles._setCredentialFolderRuleForTest(passing)
    for (const id of [PRIMARY, ACCOUNT]) {
      fs.mkdirSync(path.join(at.home(id), '.claude'), { recursive: true })
      await app.profiles.checkProfileCredentialFolders(id)
    }
    run('the primary account', PRIMARY)
    run('another account', ACCOUNT)
    run('not an account id', '../elsewhere')
    const everything: Env = { ...source }
    for (const name of [...app.claude.ambientAuthVariables, ...app.claude.ownedLaunchVariables]) everything[name] = `made-up ${name}`
    run('everything inherited', ACCOUNT, everything)
    livingIn(at.userHome('home-files', ['.gitconfig', '.npmrc']))
    run('own git and npm files', PRIMARY)
    run('own git and npm files, another account', ACCOUNT)
    livingIn(plain)
    at.list('not a list')
    run('the list cannot be read', ACCOUNT)
    at.list({ profiles: [at.row(ACCOUNT, false)] })
    run('a list with no primary', ACCOUNT)
    at.list({ profiles: [at.row(PRIMARY, true), at.row(ACCOUNT, false)] })
    if (platform === 'win32') {
      fs.mkdirSync(path.join(at.home(NOT_A_FOLDER)), { recursive: true })
      fs.rmSync(path.join(at.home(NOT_A_FOLDER), '.claude'), { recursive: true, force: true })
      fs.writeFileSync(path.join(at.home(NOT_A_FOLDER), '.claude'), 'made up')
      run('a sign-in folder that is a file', NOT_A_FOLDER)
      app.profiles._setCredentialFolderRuleForTest(never)
      run('folders not checked yet', UNCHECKED)
      app.profiles._setCredentialFolderRuleForTest(passing)
    }

    // The same launch through the port the package is handed, which starts from this process's own environment.
    const port = app.compose.claudeReviewPorts.profileRealmLaunch(ACCOUNT)
    if ('refused' in port) cases['through the port'] = { result: { refused: place(port.refused) } }
    else {
      const own = process.env as Record<string, string | undefined>
      cases['through the port'] = {
        result: place({
          home: port.home, sessionsDir: port.sessionsDir, realmEnv: port.realmEnv,
          changed: [...new Set([...Object.keys(own), ...Object.keys(port.baseEnv)])].filter((k) => own[k] !== port.baseEnv[k]).map((k) => k.toUpperCase()),
        }),
      }
    }
    app.profiles._setCredentialFolderRuleForTest(null)

    matchesRecord(`review-${platform}`, { platform, envs: envs.all(), cases })
  })
})
