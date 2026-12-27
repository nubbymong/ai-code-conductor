/**
 * P3.9 (rows 39, 42): Sentinel for Codex, through the REAL Sentinel service.
 *
 *  - While Codex is on, the start-up check and a Re-run check the installed
 *    Codex's version against the supported range, compare the model registry
 *    with the list that CLI offers (the live read), and analyse Codex's
 *    release notes when its version is newer than the last one checked
 *    (fixer 10: a lower one is not analysed at start, for both providers, so
 *    versions installed in turn stay within the cap). While it is off or not
 *    set up, nothing of it runs and nothing about it is said.
 *  - 2.1.3-beta.36 (lane SVS): each update is analysed on its own assistant
 *    and account (the one set in Settings, else Auto's). Codex's runs as a
 *    prepared reviewer launch running a text-only analysis in a fresh empty
 *    folder that is its own project root, in Sentinel's own runs folder, and
 *    removed after (round 1). Before, one assistant analysed both: the one
 *    Ask Conductor runs on.
 *  - Sentinel's Codex runs count as Codex in use while they run.
 *
 * The accounts service, the Codex package's reviewer, the headless Claude
 * spawner, the network fetches and the settings are faked: no process
 * starts, no request leaves, and the only folders made are this suite's own
 * state folder and what the service makes (and removes) inside it. The
 * cases where the runs folder is a link plant junctions, so they live in a
 * suite of their own that runs in CI and on the VM only:
 * sentinel-analysis-folders-links.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import { harnessLabel, harnessResult, sentinelDot } from '../../../src/shared/sentinel-result'
import { logInfo } from '../../../src/main/debug-logger'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  app: { getPath: () => os.tmpdir() },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

type Pref = 'on' | 'off' | 'undecided' | 'unknown'
const svc = vi.hoisted(() => ({
  pref: { claude: 'on', codex: 'on' } as Record<string, 'on' | 'off' | 'undecided' | 'unknown'>,
  installation: { discoveryState: 'found', version: '0.155.1', compatibility: 'supported' } as Record<string, unknown>,
  catalogue: null as null | Record<string, unknown>,
  discovers: 0,
  catalogueReads: 0,
  // CXF38 (ADR-052): what was read, in order: an account's own list, the bundled list.
  reads: [] as string[],
  holdRead: null as null | Promise<void>,
  prepares: [] as Array<Record<string, unknown>>,
  prepareAnswer: null as null | ((input: Record<string, unknown>) => Record<string, unknown> | null),
  released: 0,
  poisoned: false,
  // The Codex accounts listed (each one Settings offers for the analysis unless a case says otherwise).
  accounts: [] as Array<Record<string, unknown>>,
}))
const codexAccount = (id: string, extra: Record<string, unknown> = {}) => ({
  id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', unverified: false, external: false, identityId: 'id-1', providerLabel: 'work@example.com', ...extra,
})
/** Claude's own accounts as the analysis sees them: the one its runs use, and the list. */
const claudeAccounts = vi.hoisted(() => ({ used: null as string | null, list: [] as Array<{ id: string; accountEmail: string; isPrimary?: boolean; active?: boolean }>, asked: [] as Array<string | null> }))
/** 2.1.3-beta.36: the readings the app holds, by account (Claude Code's
 *  newest figures; the accounts service's kept Codex readings). Reading them
 *  is all a pick may do: the usage module offers nothing else here, and the
 *  accounts service is asked with `read: false` only. */
const held = vi.hoisted(() => ({
  profiles: [] as Array<{ profileId: string; buckets: unknown[] }>,
  accounts: {} as Record<string, unknown[]>,
  usageAsks: [] as Array<{ accountId: string; opts: unknown }>,
}))
vi.mock('../../../src/main/usage/account-usage', () => ({ lastKnownUsage: () => held.profiles }))
const review = vi.hoisted(() => ({
  runs: [] as Array<{ executable: string; env: Record<string, string>; cwd: string; prompt: string; timeoutMs: number; purpose?: string; listing: string[]; markerEmptyFile: boolean }>,
  answer: null as null | (() => Record<string, unknown>),
  hold: null as null | Promise<void>,
}))
// An installation whose facts cannot even be read (round 1, Q1): the Codex
// half fails outright, on the look discovery took or on the one at start.
const installationOf = (id: string): Record<string, unknown> => svc.poisoned
  ? Object.defineProperty({ providerId: id }, 'discoveryState', { enumerable: true, get() { throw new Error('boom') } })
  : { providerId: id, ...svc.installation }
const refusal = (id: string) => {
  const p = svc.pref[id]
  const name = id === 'codex' ? 'Codex' : 'Claude Code'
  if (p === 'off') return { code: 'provider-off', providerId: id, message: `${name} is off. Turn it on in Settings, Accounts.` }
  if (p === 'undecided') return { code: 'provider-not-set-up', providerId: id, message: `${name} is not set up.` }
  // The saved on/off could not be read now (the launch rule fails closed).
  if (p === 'unknown') return { code: 'provider-state-unknown', providerId: id, message: `This app could not read whether ${name} is on.` }
  return null
}
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    launchRefusal: (id: string) => refusal(id),
    discover: async (id: string) => {
      svc.discovers++
      if (refusal(id)) return { ok: false, code: 'provider-disabled', message: 'off' }
      return { ok: true, installation: installationOf(id) }
    },
    readAccountModelList: async (id: string) => { svc.reads.push(`account:${id}`); return true },
    readModelCatalogue: async (id: string) => {
      svc.catalogueReads++
      svc.reads.push(`bundled:${id}`)
      if (svc.holdRead) await svc.holdRead
      if (refusal(id)) return { ok: false, code: 'provider-disabled', message: 'off' }
      return { ok: true, catalogue: svc.catalogue ?? { ok: false, code: 'failed', detail: 'x' } }
    },
    prepareLaunch: async (input: Record<string, unknown>) => {
      svc.prepares.push(input)
      const a = svc.prepareAnswer ? svc.prepareAnswer(input) : null
      if (a) return a
      return {
        ok: true, lease: { release: () => { svc.released++ } }, binding: { providerAccountId: 'acct-work', authRealmId: 'realm-1' }, realmOnly: false,
        home: 'C:\\realms\\realm-1', executable: 'C:\\Tools\\codex.exe', env: { CODEX_HOME: 'C:\\realms\\realm-1' }, sessionsDir: 'C:\\realms\\realm-1\\sessions',
      }
    },
    snapshot: () => ({
      providers: [installationOf('codex')],
      accounts: svc.accounts,
      identities: [{ id: 'id-1', friendlyName: 'Work' }],
    }),
    readAccountUsage: async (input: { accountId: string }, opts?: unknown) => {
      held.usageAsks.push({ accountId: input.accountId, opts })
      const buckets = held.accounts[input.accountId]
      return buckets ? { ok: true, usage: { accountId: input.accountId, providerId: 'codex', status: 'ok', buckets } } : { ok: false, code: 'not-found', message: 'none' }
    },
  }),
}))
vi.mock('../../../src/main/providers/core', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/providers/core')>()),
  tryGetProviderPackage: (id: string) => id === 'claude' ? (transport.pick ? { id, managedLaunch: { transportSettingsEnv: (raw: string) => transport.pick!(raw) } } : null) : id !== 'codex' ? null : {
    id, displayName: 'Codex',
    setup: { supportedVersions: { minimum: '0.153.4', maximumTested: '0.156.1' } },
    review: {
      run: async (input: { executable: string; env: Record<string, string>; cwd: string; prompt: string; timeoutMs: number; purpose?: string }) => {
        const marker = path.join(input.cwd, '.git')
        review.runs.push({ ...input, listing: fs.readdirSync(input.cwd), markerEmptyFile: fs.statSync(marker).isFile() && fs.statSync(marker).size === 0 })
        if (review.hold) await review.hold
        return review.answer ? review.answer() : { ok: true, text: JSON.stringify({ breakingChanges: [] }) }
      },
    },
  },
}))
const settings = vi.hoisted(() => ({ value: null as null | Record<string, unknown>, onRead: null as null | (() => void) }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: () => { settings.onRead?.(); return settings.value },
  readConfigChecked: () => ({ value: settings.value, outcome: settings.value ? 'ok' : 'absent' }),
}))
vi.mock('../../../src/main/account-profiles', () => ({
  // 2.1.3-beta.36: each account a home was asked for (the one the check picked).
  resolveHeadlessProfileHome: (preferred?: string | null) => { claudeAccounts.asked.push(preferred ?? null); return { home: null, profileId: claudeAccounts.used ?? preferred ?? null } },
  // No start steps pending and every sign-in folder checked (the waits a launch makes first).
  startProfileStepsPending: () => false,
  startProfileStepsSettled: async () => {},
  profileCredentialFoldersChecked: () => true,
  checkProfileCredentialFolders: async () => {},
  listProfiles: () => claudeAccounts.list,
  // No account here is switched off (the refusal has its own case in sentinel-unreachable-timing).
  inactiveAccountRefusal: () => null,
  // Round 3: the default account's Claude folder is this suite's own.
  sharedRoot: () => path.join(dir, 'shared-claude'),
}))
/** Round 2: where each Claude analysis ran, as it started. */
const claudeRuns: Array<{ cwd: string; listing: string[]; env: Record<string, string> | undefined; transportEnv?: Record<string, string> }> = []
/** Round 3: the Claude package's transport picker (none unless a case sets it). */
const transport = vi.hoisted(() => ({ pick: null as null | ((raw: string) => Record<string, string>) }))
const versionThrows = vi.hoisted(() => ({ on: false, value: undefined as unknown }))
/** Fixer 10: the Claude Code version installed, and its analysis's reply (none: no findings). */
/** Fixer 13: `versionCode`, the exit code of `claude --version` (not 0: the version is unavailable). */
/** `failWith`: an analysis run fails with this as the error envelope's reason. */
const claude = vi.hoisted(() => ({ version: '2.1.300', answer: null as null | string, versionCode: 0, failWith: null as null | string }))
const spawnClaudeHeadless = vi.fn(async (args: string[], _t?: number, _stdin?: string, _home?: string | null, _signal?: AbortSignal, opts?: { cwd?: string; env?: Record<string, string>; transportEnv?: Record<string, string> }) => {
  if (args[0] === '--version') {
    if (versionThrows.on) throw (versionThrows.value ?? new Error('the version check broke'))
    return { code: claude.versionCode, stdout: claude.versionCode === 0 ? `${claude.version} (Claude Code)` : '', stderr: '' }
  }
  if (opts?.cwd) claudeRuns.push({ cwd: opts.cwd, listing: fs.readdirSync(opts.cwd), env: opts.env, transportEnv: opts.transportEnv })
  if (claude.failWith !== null) return { code: 1, stdout: JSON.stringify({ type: 'result', is_error: true, result: claude.failWith }), stderr: '' }
  return { code: 0, stdout: JSON.stringify({ type: 'result', result: claude.answer ?? JSON.stringify({ breakingChanges: [] }) }), stderr: '' }
})
vi.mock('../../../src/main/claude-headless', () => ({ spawnClaudeHeadless: (...a: unknown[]) => spawnClaudeHeadless(...(a as [string[], number, string])) }))
/** The model list page's read; `p` holds it until released, and `unread` makes it one that could not be read (else it lists the shipped copy's models). */
const articleHold = vi.hoisted(() => ({ p: null as null | Promise<void>, unread: false }))
vi.mock('../../../src/main/sentinel/sentinel-model-article', () => ({
  fetchArticleModelIds: async () => {
    if (articleHold.p) await articleHold.p
    return articleHold.unread ? null : (await import('../../../resources/claude-code-model-configuration.json')).default.models.map((m) => m.id)
  },
}))
const fetchChangelog = vi.fn(async () => null as string | null)
vi.mock('../../../src/main/sentinel/sentinel-changelog', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/sentinel/sentinel-changelog')>()),
  fetchChangelog: () => fetchChangelog(),
}))
type Notes = { text: string; versions: string[]; cut: string | null } | null
const NOTES_TEXT = '## 0.155.1\n- The rollout file format changed.\n\n## 0.154.0\n- Various older fixes and improvements.'
const fetchCodexReleaseNotes = vi.fn(async (_last: string | null, _installed: string): Promise<Notes> => ({ text: NOTES_TEXT, versions: ['0.155.1', '0.154.0'], cut: null }))
vi.mock('../../../src/main/sentinel/sentinel-codex-changelog', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/sentinel/sentinel-codex-changelog')>()),
  fetchCodexReleaseNotes: (last: string | null, installed: string) => fetchCodexReleaseNotes(last, installed),
}))

// What each supported Codex lists (resources/codex-model-catalogue.json): 0.153.4
// these six, 0.155.1 the same less gpt-5.2, and 0.156.1 adds gpt-6-sol and gpt-6-luna.
const V0153 = ['gpt-6-astra', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.2']
const V0156 = ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5']
// The "possibly retired" notices a check without the S18 review fix raised for
// the two models a Codex before 0.156.1 has not listed yet (new, not retired).
const GPT6_NOT_LISTED = ['models:codex-retired:gpt-6-sol', 'models:codex-retired:gpt-6-luna']
const liveList = (version: string, ids: string[]) => ({ ok: true, version, models: ids.map((id) => ({ id, label: id.toUpperCase() })) })
const PREFIX = 'ccc-sentinel-codex-svc-'
let dir = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  svc.pref = { claude: 'on', codex: 'on' }
  svc.installation = { discoveryState: 'found', version: '0.155.1', compatibility: 'supported' }
  svc.catalogue = liveList('0.155.1', V0153.filter((id) => id !== 'gpt-5.2'))
  svc.discovers = 0
  svc.catalogueReads = 0
  svc.reads = []
  svc.holdRead = null
  svc.prepares = []
  svc.prepareAnswer = null
  svc.released = 0
  svc.poisoned = false
  svc.accounts = [codexAccount('acct-work')]
  claudeAccounts.used = null
  claudeAccounts.list = []
  claudeAccounts.asked = []
  held.profiles = []
  held.accounts = {}
  held.usageAsks = []
  review.runs = []
  review.answer = null
  review.hold = null
  articleHold.p = null
  articleHold.unread = false
  settings.value = null
  settings.onRead = null
  spawnClaudeHeadless.mockClear()
  claudeRuns.length = 0
  transport.pick = null
  versionThrows.on = false
  versionThrows.value = undefined
  claude.version = '2.1.300'
  claude.answer = null
  claude.versionCode = 0
  claude.failWith = null
  fetchChangelog.mockClear()
  fetchChangelog.mockImplementation(async () => null)
  fetchCodexReleaseNotes.mockClear()
})
afterEach(() => {
  // TEST CLEANUP GUARD: only this suite's own state folder, by its prefix and parent.
  if (path.basename(dir).startsWith(PREFIX) && path.dirname(dir) === os.tmpdir()) fs.rmSync(dir, { recursive: true, force: true })
})

async function sentinel(seed?: Record<string, unknown>) {
  if (seed) {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: null, analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [], ...seed }))
  }
  const { _initRegistryForTest } = await import('../../../src/main/model-registry-service')
  _initRegistryForTest(dir)
  const mod = await import('../../../src/main/sentinel/index')
  mod.initSentinel(dir)
  return mod
}
const ids = (s: Awaited<ReturnType<typeof sentinel>>) => s.getSentinelState()!.snapshot().findings.map((f) => f.id)
const claudeAnalyses = () => spawnClaudeHeadless.mock.calls.filter((c) => c[0][0] === '-p')
const runsDir = () => path.join(dir, 'sentinel', 'runs')
const reply = (evidence: string) => ({ ok: true, text: JSON.stringify({ breakingChanges: [{ title: 'Rollout format changed', evidence, surface: 3, whatBreaks: 'status line readouts die' }] }) })

describe('the Codex checks at start (rows 39, 42)', () => {
  it('Codex on: its version (the look the app took at start) and its live model list; the first check is a baseline, with no analysis', async () => {
    const s = await sentinel()
    await s.sentinelStartupCheck()
    // Round 1: the start-up check does not run a second --version; the read
    // uses (or, when there is none, makes) the app's own look.
    expect(svc.discovers).toBe(0)
    expect(svc.catalogueReads).toBe(1)
    // The read is the Codex picker's list too. 0.155.1 no
    // longer lists gpt-5.2, so the picker no longer offers it, and nothing is
    // said about it.
    const { getRegistry } = await import('../../../src/main/model-registry-service')
    const { buildModelPickerRows } = await import('../../../src/shared/model-registry')
    expect(buildModelPickerRows(getRegistry(), 'codex').map((r) => r.value)).toEqual(V0153.filter((id) => id !== 'gpt-5.2'))
    expect(ids(s).some((i) => i.startsWith('models:codex-'))).toBe(false)
    expect(s.getSentinelState()!.snapshot().lastSeenCodexVersion).toBe('0.155.1')
    expect(fetchCodexReleaseNotes).not.toHaveBeenCalled()
  })

  it('2.1.3-beta.37 (SENTVER): a version newer than tested raises nothing, as a newer Claude Code raises nothing; too old is a finding; one inside the range is not', async () => {
    svc.installation = { discoveryState: 'found', version: '0.157.1', compatibility: 'too-new' }
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(ids(s).filter((i) => i.startsWith('codex-version:'))).toEqual([])
    // The Checks line still shows it against the newest tested, and calm.
    expect(s.getSentinelState()!.snapshot().harnesses?.codex).toMatchObject({ installed: '0.157.1', tested: '0.156.1', versionState: 'newer' })
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ state: 'ok', warn: 0, high: 0 })
    svc.installation = { discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }
    await s.sentinelStartupCheck()
    expect(ids(s).filter((i) => i.startsWith('codex-version:'))).toEqual(['codex-version:too-old:0.150.0'])
    const old = s.getSentinelState()!.snapshot().findings.find((x) => x.id === 'codex-version:too-old:0.150.0')!
    expect(old).toMatchObject({ severity: 'high', provider: 'codex', status: 'open' })
    expect(old.evidence).toContain('The app needs Codex 0.153.4 or newer.')
  })

  // 2.1.3-beta.37 (SENTVER): a newer-than-tested finding an earlier version
  // stored (beta and stable upgraders share the one state file) is closed at
  // the next start, before any check, and on disk; the user's own choice on
  // one (muted, dismissed) is kept, and nothing raises one again.
  const storedNewer = (version: string, status: string) => ({
    id: `codex-version:too-new:${version}`, kind: 'compat', severity: 'warn', provider: 'codex', status, createdAt: 1,
    title: `Codex ${version} is newer than AI Code Conductor was tested with`, affectedFeature: 'sessions',
    evidence: `The installed Codex CLI reports version ${version}. AI Code Conductor was tested with Codex up to 0.172.0.`, badgeText: `Tested up to Codex 0.172.0, currently ${version}`,
  })
  const versionStatuses = (s: Awaited<ReturnType<typeof sentinel>>) => Object.fromEntries(s.getSentinelState()!.snapshot().findings.filter((f) => f.id.startsWith('codex-version:')).map((f) => [f.id, f.status]))
  const onDisk = () => (JSON.parse(fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf8')) as SentinelStateSnapshot).findings.map((f) => `${f.id} ${f.status}`)

  it('upgrade: an open newer-than-tested finding an earlier version stored is gone after the next run; a muted one stays muted, a dismissed one dismissed', async () => {
    svc.installation = { discoveryState: 'found', version: '0.177.1', compatibility: 'too-new' }
    const s = await sentinel({ lastSeenCodexVersion: '0.177.1', highestCheckedCodexVersion: '0.177.1', findings: [storedNewer('0.177.1', 'open'), storedNewer('0.176.0', 'muted'), storedNewer('0.175.0', 'dismissed')] })
    const kept = { 'codex-version:too-new:0.176.0': 'muted', 'codex-version:too-new:0.175.0': 'dismissed' }
    expect(versionStatuses(s)).toEqual(kept)
    expect(onDisk()).toEqual(['codex-version:too-new:0.176.0 muted', 'codex-version:too-new:0.175.0 dismissed'])
    await s.sentinelStartupCheck()
    expect(versionStatuses(s)).toEqual(kept)
    await s.sentinelRerun('codex')
    expect(versionStatuses(s)).toEqual(kept)
    // Codex's row counts nothing for them: the muted one is listed, dimmed, not counted.
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ high: 0, warn: 0 })
  })

  it('upgrade: the start closes it whether or not Codex is on (no Codex check needed), and a later start finds nothing to close', async () => {
    svc.pref.codex = 'off'
    const s = await sentinel({ findings: [storedNewer('0.177.1', 'open'), storedNewer('0.176.0', 'muted')] })
    expect(versionStatuses(s)).toEqual({ 'codex-version:too-new:0.176.0': 'muted' })
    const before = fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf8')
    const again = await sentinel()
    expect(versionStatuses(again)).toEqual({ 'codex-version:too-new:0.176.0': 'muted' })
    expect(fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf8')).toBe(before)
  })

  // 2.1.3-beta.37 (SENTVER, review round): a too-old finding is the one
  // version finding Codex has left, so it must close once Codex is updated:
  // nothing did, and it stayed as "1 breaking" until dismissed by hand. The
  // start-up check and a Re-run close it; a muted or dismissed one is kept.
  const storedOld = (version: string, status: string) => ({
    id: `codex-version:too-old:${version}`, kind: 'compat', severity: 'high', provider: 'codex', status, createdAt: 1,
    title: `Codex ${version} is older than the app supports`, affectedFeature: 'sessions',
    evidence: `The installed Codex CLI reports version ${version}. The app needs Codex 0.153.4 or newer.`, badgeText: `Needs Codex 0.153.4 or newer, currently ${version}`,
  })

  it('a Codex updated past the minimum closes its too-old finding at the next Re-run, in the panel and on disk', async () => {
    svc.installation = { discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(versionStatuses(s)).toEqual({ 'codex-version:too-old:0.150.0': 'open' })
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ high: 1 })
    svc.installation = { discoveryState: 'found', version: '0.155.1', compatibility: 'supported' }
    await s.sentinelRerun('codex')
    expect(versionStatuses(s)).toEqual({})
    expect(onDisk().filter((x) => x.startsWith('codex-version:'))).toEqual([])
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ high: 0, warn: 0, state: 'ok' })
  })

  it('the start-up check closes it too; a muted or dismissed one stays as the user left it; a Codex still too old keeps its own', async () => {
    svc.installation = { discoveryState: 'found', version: '0.155.1', compatibility: 'supported' }
    const s = await sentinel({ lastSeenCodexVersion: '0.155.1', highestCheckedCodexVersion: '0.155.1', findings: [storedOld('0.150.0', 'open'), storedOld('0.149.0', 'muted'), storedOld('0.148.0', 'dismissed')] })
    await s.sentinelStartupCheck()
    expect(versionStatuses(s)).toEqual({ 'codex-version:too-old:0.149.0': 'muted', 'codex-version:too-old:0.148.0': 'dismissed' })
    svc.installation = { discoveryState: 'found', version: '0.151.0', compatibility: 'too-old' }
    const t = await sentinel({ findings: [storedOld('0.150.0', 'open')] })
    await t.sentinelStartupCheck()
    expect(versionStatuses(t)).toEqual({ 'codex-version:too-old:0.151.0': 'open' })
  })

  it('a finding beta.44 stored under the former name takes the words of the check in hand, in the panel and on disk', async () => {
    svc.installation = { discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }
    const beta44 = {
      ...storedOld('0.150.0', 'open'),
      title: 'Codex 0.150.0 is older than AI Code Conductor supports',
      evidence: 'The installed Codex CLI reports version 0.150.0. AI Code Conductor needs Codex 0.153.4 or newer.',
    }
    const s = await sentinel({ findings: [beta44] })
    await s.sentinelStartupCheck()
    const [kept] = s.getSentinelState()!.snapshot().findings.filter((f) => f.id === beta44.id)
    expect(kept.title).toBe('Codex 0.150.0 is older than the app supports')
    expect(kept.evidence).toContain('The app needs Codex 0.153.4 or newer.')
    expect(kept.status).toBe('open')
    const onFile = fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf8')
    expect(onFile).not.toContain('AI Code Conductor')
    const saved = (JSON.parse(onFile) as SentinelStateSnapshot).findings.filter((f) => f.id === beta44.id)
    expect(saved.map((f) => [f.status, f.title])).toEqual([['open', 'Codex 0.150.0 is older than the app supports']])
  })

  // The user's own choice outlives the change of words: a muted or dismissed finding under the former name is not
  // dropped and raised again, which would show it as open once more after the update.
  for (const status of ['muted', 'dismissed'] as const) {
    it(`a ${status} finding beta.44 stored under the former name stays ${status} as it was, and so does an unrelated open one`, async () => {
      svc.installation = { discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }
      const beta44 = {
        ...storedOld('0.150.0', status),
        title: 'Codex 0.150.0 is older than AI Code Conductor supports',
        evidence: 'The installed Codex CLI reports version 0.150.0. AI Code Conductor needs Codex 0.153.4 or newer.',
      }
      const unrelated = { id: 'note:unrelated', kind: 'info', severity: 'info', title: 'A note of another subject', evidence: 'x', provider: 'codex', status: 'open', createdAt: 1 }
      const s = await sentinel({ lastSeenCodexVersion: '0.150.0', highestCheckedCodexVersion: '0.150.0', findings: [beta44, unrelated] })
      await s.sentinelStartupCheck()
      const said = (list: ReadonlyArray<{ id: string; status: string; title: string }>) => list.map((f) => [f.id, f.status, f.title])
      const want = [[beta44.id, status, beta44.title], [unrelated.id, 'open', unrelated.title]]
      expect(said(s.getSentinelState()!.snapshot().findings)).toEqual(want)
      expect(said((JSON.parse(fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf8')) as SentinelStateSnapshot).findings)).toEqual(want)
    })
  }

  it('a Codex that was not found or whose version could not be read closes nothing (it cannot be told whether the cause is gone)', async () => {
    svc.installation = { discoveryState: 'missing', compatibility: 'unknown' }
    svc.catalogue = { ok: false, code: 'not-proven', detail: 'x' }
    const s = await sentinel({ findings: [storedOld('0.150.0', 'open')] })
    await s.sentinelStartupCheck()
    await s.sentinelRerun('codex')
    expect(versionStatuses(s)).toEqual({ 'codex-version:too-old:0.150.0': 'open' })
  })

  it('a muted newer-than-tested finding an earlier version stored that the user unmutes closes at the next Re-run, not only at the next start', async () => {
    svc.installation = { discoveryState: 'found', version: '0.177.1', compatibility: 'too-new' }
    const s = await sentinel({ lastSeenCodexVersion: '0.177.1', highestCheckedCodexVersion: '0.177.1', findings: [storedNewer('0.176.0', 'muted')] })
    expect(versionStatuses(s)).toEqual({ 'codex-version:too-new:0.176.0': 'muted' })
    s.getSentinelState()!.setStatus('codex-version:too-new:0.176.0', 'open')
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ warn: 1 })
    await s.sentinelRerun('codex')
    expect(versionStatuses(s)).toEqual({})
    expect(onDisk().filter((x) => x.startsWith('codex-version:'))).toEqual([])
    expect(harnessResult(s.getSentinelState()!.snapshot(), 'codex')).toMatchObject({ high: 0, warn: 0 })
  })

  // #844: the same for a notice about the age of the shipped Codex list, which
  // no build raises now.
  it('a muted notice about the Codex list\'s age that the user unmutes closes at the next Re-run', async () => {
    const id = 'models:codex-list-stale:2026-10-12'
    const s = await sentinel({ findings: [{ id, kind: 'info', severity: 'info', title: 'The Codex model list has not been re-checked in a while', evidence: 'x', provider: 'codex', status: 'muted', createdAt: 1 }] })
    s.sentinelSetStatus(id, 'open')
    expect(ids(s)).toEqual([id])
    await s.sentinelRerun('codex')
    expect(ids(s)).not.toContain(id)
  })

  // CXF38 (2.1.3-beta.38, ADR-052): a Re-run asks for a closed account's own
  // list first (the accounts service reads one only in an idle account), then
  // reads the bundled list, over which what is kept is laid. The start-up
  // check reads no account.
  it('a Re-run reads an account\'s own list before the bundled one; the start-up check reads no account', async () => {
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(svc.reads).toEqual(['bundled:codex'])
    await s.sentinelRerun('codex')
    expect(svc.reads).toEqual(['bundled:codex', 'account:codex', 'bundled:codex'])
  })

  it('a live read that fails falls back to the shipped list (nothing about gpt-5.2, which the shipped list keeps)', async () => {
    svc.catalogue = { ok: false, code: 'failed', detail: 'exit 2' }
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(svc.catalogueReads).toBe(1)
    expect(ids(s).some((i) => i.startsWith('models:codex-'))).toBe(false)
  })

  it('a CLI that was not found gives no model list and no version finding (the Accounts row says it)', async () => {
    svc.installation = { discoveryState: 'missing', compatibility: 'unknown' }
    svc.catalogue = { ok: false, code: 'not-proven', detail: 'x' }
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(ids(s).some((i) => i.startsWith('codex-'))).toBe(false)
    expect(s.getSentinelState()!.snapshot().lastSeenCodexVersion).toBeNull()
  })

  for (const pref of ['off', 'undecided'] as Pref[]) {
    it(`Codex ${pref}: nothing of it runs and nothing about it is said`, async () => {
      svc.pref.codex = pref
      const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
      await s.sentinelStartupCheck()
      expect(svc.discovers + svc.catalogueReads).toBe(0)
      expect(fetchCodexReleaseNotes).not.toHaveBeenCalled()
      expect(svc.prepares).toEqual([])
      expect(ids(s).some((i) => i.startsWith('codex-') || i.startsWith('models:codex-'))).toBe(false)
    })
  }

  it("the Codex half failing never stops Claude Code's check (round 1)", async () => {
    svc.poisoned = true
    const s = await sentinel()
    await expect(s.sentinelStartupCheck()).resolves.toBeUndefined()
    expect(spawnClaudeHeadless).toHaveBeenCalledWith(['--version'], 15000, undefined, null)
    expect(s.getSentinelState()!.snapshot().lastSeenCcVersion).toBe('2.1.300')
    expect(s.sentinelCodexRunsInFlight()).toBe(0)
  })
})

// 2.1.3-beta.36 (lane SVS): each update on its own assistant. A Claude Code
// update needs its changelog (fetchChangelog) and a version newer than the
// last one checked.
const claudeUpdateNotes = () => fetchChangelog.mockImplementation(async () => '## 2.1.300\n- A change to the hooks.\n')
const CLAUDE_UPDATE = { lastSeenCcVersion: '2.1.299' }

describe("the analysis of a Codex update, on Codex (row 42; 2.1.3-beta.36)", () => {
  it('both on: the Codex update is analysed on Codex, never on Claude Code', async () => {
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(fetchCodexReleaseNotes).toHaveBeenCalledTimes(1)
    expect(fetchCodexReleaseNotes).toHaveBeenCalledWith('0.153.4', '0.155.1')
    expect(claudeAnalyses()).toHaveLength(0)
    expect(review.runs).toHaveLength(1)
    expect(review.runs[0].prompt).toContain('OpenAI Codex CLI')
    expect(review.runs[0].prompt).toMatch(/--- BEGIN RELEASE NOTES [0-9a-f]{16} ---\n## 0\.155\.1\n- The rollout file format changed\./)
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ lastSeenCodexVersion: '0.155.1', analyzing: false, lastAnalysisError: null })
  })

  it("a Claude Code update is analysed on Claude Code, with no tools", async () => {
    svc.pref.codex = 'off'
    claudeUpdateNotes()
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(claudeAnalyses()).toHaveLength(1)
    expect(claudeAnalyses()[0][0]).toContain('--strict-mcp-config')
    expect(claudeAnalyses()[0][0]).toContain('--disallowedTools')
    expect(String(claudeAnalyses()[0][2])).toMatch(/--- BEGIN CHANGELOG [0-9a-f]{16} ---/)
    expect(svc.prepares).toEqual([])
  })

  it('failure text hides credentials inside a url', async () => {
    svc.pref.codex = 'off'
    claudeUpdateNotes()
    claude.failWith = 'API Error: 500 upstream failure via http://alice:hunter2Secret@proxy.corp.example:8080'
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(claudeAnalyses().length).toBeGreaterThan(0)
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toContain('upstream failure via http://')
    expect(err).not.toContain('hunter2Secret')
    expect(err).not.toContain('alice:')
    const file = fs.readFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), 'utf-8')
    expect(file).toContain('upstream failure via')
    expect(file).not.toContain('hunter2Secret')
    expect(file).not.toContain('alice:')
  })

  it("round 2: Claude Code's analysis runs in a fresh empty folder of its own in Sentinel's runs folder, with its switches; the folder goes after", async () => {
    svc.pref.codex = 'off'
    claudeUpdateNotes()
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(claudeRuns).toHaveLength(1)
    const run = claudeRuns[0]
    expect(path.dirname(run.cwd)).toBe(path.resolve(runsDir()))
    expect(path.basename(run.cwd)).toMatch(/^ccc-sentinel-claude-/)
    expect(run.listing).toEqual([])
    expect(run.env).toEqual({ CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1', CLAUDE_CODE_MAX_RETRIES: '8' })
    expect(fs.existsSync(run.cwd)).toBe(false)
    // The version check is not an analysis: it runs as before.
    expect(spawnClaudeHeadless).toHaveBeenCalledWith(['--version'], 15000, undefined, null)
  })

  it("round 2: a Claude Code check that breaks is said, and the Codex update is still analysed", async () => {
    versionThrows.on = true
    svc.pref.claude = 'on'
    settings.value = { askConductorProvider: 'codex' }
    review.answer = () => reply('- The rollout file format changed.')
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.153.4' })
    await expect(s.sentinelStartupCheck()).resolves.toBeUndefined()
    expect(review.runs).toHaveLength(1)
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastSeenCodexVersion).toBe('0.155.1')
    expect(snap.lastAnalysisError).toContain('the version check broke')
    expect(snap.findings.some((f) => f.id.startsWith('codex-update:0.155.1:'))).toBe(true)
  })

  it('a text-only run on Codex, on the account Auto picked, in a fresh folder that is its own project root in Sentinel\'s runs folder, removed after; no Claude analysis', async () => {
    review.answer = () => reply('- The rollout file format changed.')
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(claudeAnalyses()).toHaveLength(0)
    expect(svc.prepares).toHaveLength(1)
    expect(svc.prepares[0]).toMatchObject({ kind: 'review', providerId: 'codex', remote: false })
    expect(String(svc.prepares[0].ownerId)).toMatch(/^sentinel:\d+$/)
    // 2.1.3-beta.36: nothing set, so Auto's account (the only one offered).
    expect(svc.prepares[0].providerAccountId).toBe('acct-work')
    // Never on an unverified sign-in: no launch is acknowledged for it.
    expect(svc.prepares[0].acknowledgeRealmOnly).toBeUndefined()
    expect(review.runs).toHaveLength(1)
    const run = review.runs[0]
    expect(run.purpose).toBe('analysis')
    expect(run.executable).toBe('C:\\Tools\\codex.exe')
    // Round 2: any git the CLI runs stops at the runs folder and never prompts.
    expect(run.env).toEqual({ CODEX_HOME: 'C:\\realms\\realm-1', GIT_CEILING_DIRECTORIES: runsDir(), GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' })
    // Round 1: in the app's own runs folder, never the shared temp folder.
    expect(path.dirname(run.cwd)).toBe(path.resolve(runsDir()))
    expect(path.basename(run.cwd)).toMatch(/^ccc-sentinel-codex-/)
    // Empty but for the project-root marker, made before the run started.
    expect(run.listing).toEqual(['.git'])
    expect(run.markerEmptyFile).toBe(true)
    expect(run.prompt).toContain('OpenAI Codex CLI')
    expect(run.timeoutMs).toBe(180000)
    // Gone after the run, and the account let go.
    expect(fs.existsSync(run.cwd)).toBe(false)
    expect(svc.released).toBe(1)
    const f = s.getSentinelState()!.snapshot().findings.find((x) => x.id.startsWith('codex-update:0.155.1:'))
    expect(f).toMatchObject({ provider: 'codex', surface: 3, severity: 'warn' })
  })

  it('a finding that does not quote the notes sent is dropped; round 3: the version is then not checked, and the panel says why', async () => {
    svc.pref.claude = 'off'
    review.answer = () => reply('{"tokens":{"refresh_token":"FAKE"}}')
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(ids(s).some((i) => i.startsWith('codex-update:'))).toBe(false)
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastSeenCodexVersion).toBe('0.153.4')
    expect(snap.lastAnalysisError).toBe('One finding from the analysis of Codex 0.155.1 could not be matched to its release notes, so it is not shown and the update will be analysed again at the next check.')
  })

  // 2.1.3-beta.39 (SENT39): a finding of a change the app is proven to handle
  // (sentinel-handled.ts) is not raised. It is not an unmatched finding either
  // (it was matched to the notes), so an update whose only findings are handled
  // is recorded as checked, as one with none; the log says once what was left out.
  const HANDLED_LINE = 'Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)'
  const notRaisedLines = () => vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((m) => m.includes('not raised'))

  it('SENT39: a reply whose only finding is of a change the app handles raises nothing, is no unmatched finding (the update is recorded as checked) and is logged once', async () => {
    svc.pref.claude = 'off'
    fetchCodexReleaseNotes.mockImplementationOnce(async () => ({ text: `## 0.155.1\n- ${HANDLED_LINE}`, versions: ['0.155.1'], cut: null }))
    review.answer = () => reply(`- ${HANDLED_LINE}`)
    vi.mocked(logInfo).mockClear()
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(1)
    expect(ids(s).some((i) => i.startsWith('codex-update:'))).toBe(false)
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastSeenCodexVersion).toBe('0.155.1')
    expect(snap.lastAnalysisError).toBeNull()
    expect(snap.unverifiedTries ?? {}).toEqual({})
    expect(notRaisedLines()).toEqual(['[sentinel] not raised: 1 finding of a change the app handles (config-overrides-legacy-keys)'])
    // Recorded as checked: the next start runs no analysis of it and logs nothing more.
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(1)
    expect(notRaisedLines()).toHaveLength(1)
  })

  it('SENT39: beside a handled finding, another finding of the same reply is raised as before', async () => {
    svc.pref.claude = 'off'
    fetchCodexReleaseNotes.mockImplementationOnce(async () => ({ text: `## 0.155.1\n- ${HANDLED_LINE}\n- The rollout file format changed.`, versions: ['0.155.1'], cut: null }))
    review.answer = () => ({
      ok: true,
      text: JSON.stringify({ breakingChanges: [
        { title: 'CLI configuration overrides restrict the keys', evidence: `- ${HANDLED_LINE}`, surface: 1, whatBreaks: 'launches stop applying the settings' },
        { title: 'Rollout format changed', evidence: '- The rollout file format changed.', surface: 3, whatBreaks: 'status line readouts die' },
      ] }),
    })
    vi.mocked(logInfo).mockClear()
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    const raised = s.getSentinelState()!.snapshot().findings.filter((f) => f.id.startsWith('codex-update:'))
    expect(raised.map((f) => f.title)).toEqual(['Rollout format changed'])
    expect(raised[0].severity).toBe('warn')
    expect(s.getSentinelState()!.snapshot().lastSeenCodexVersion).toBe('0.155.1')
    expect(notRaisedLines()).toEqual(['[sentinel] not raised: 1 finding of a change the app handles (config-overrides-legacy-keys)'])
  })

  it("round 3: the analysis account's network settings (proxy, certificates) reach the Claude run; nothing else of its settings file", async () => {
    transport.pick = (raw: string) => {
      const env = (JSON.parse(raw) as { env: Record<string, string> }).env
      return { HTTPS_PROXY: env.HTTPS_PROXY, NODE_EXTRA_CA_CERTS: env.NODE_EXTRA_CA_CERTS }
    }
    fs.mkdirSync(path.join(dir, 'shared-claude'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'shared-claude', 'settings.json'), JSON.stringify({ env: { HTTPS_PROXY: 'http://proxy.example:8080', NODE_EXTRA_CA_CERTS: '/etc/ca.pem', ANTHROPIC_API_KEY: 'x' } }))
    svc.pref.codex = 'off'
    claudeUpdateNotes()
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(claudeRuns).toHaveLength(1)
    expect(claudeRuns[0].transportEnv).toEqual({ HTTPS_PROXY: 'http://proxy.example:8080', NODE_EXTRA_CA_CERTS: '/etc/ca.pem' })
  })

  it('round 4: an update whose findings never match is analysed at most 3 times, then recorded as checked with a note', async () => {
    svc.pref.claude = 'off'
    review.answer = () => reply('{"tokens":{"refresh_token":"FAKE"}}')
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    for (let i = 1; i <= 2; i++) {
      await s.sentinelStartupCheck()
      const snap = s.getSentinelState()!.snapshot()
      expect(snap.lastSeenCodexVersion, `start ${i}`).toBe('0.153.4')
      expect(snap.lastAnalysisError, `start ${i}`).toContain('will be analysed again at the next check')
    }
    await s.sentinelStartupCheck()
    const snap = s.getSentinelState()!.snapshot()
    expect(review.runs).toHaveLength(3)
    expect(snap.lastSeenCodexVersion).toBe('0.155.1')
    expect(snap.lastAnalysisError).toBeNull()
    expect(snap.lastAnalysisNote).toBe('One finding from the analysis of Codex 0.155.1 could not be matched to its release notes after 3 analyses, so it is not shown and the update is recorded as checked.')
    expect(snap.unverifiedTries ?? {}).toEqual({})
    // Checked now: the next start runs no analysis of it.
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(3)
  })

  it('Codex only: the Codex update runs on Codex and no Claude process starts at all', async () => {
    svc.pref.claude = 'off'
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(spawnClaudeHeadless).not.toHaveBeenCalled()
    expect(review.runs).toHaveLength(1)
    expect(s.getSentinelState()!.snapshot().lastSeenCodexVersion).toBe('0.155.1')
  })

  // 2.1.3-beta.36 (lane SVS): a set account that cannot run is said, never
  // swapped for another (the row offers the swap); nothing is acknowledged.
  it("the account set for it is used; one that cannot run is said and no other account is tried; neither is ever acknowledged", async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-work'), codexAccount('acct-chosen')]
    settings.value = { sentinelCodexAccountId: 'acct-chosen' }
    svc.prepareAnswer = (input) => input.providerAccountId === 'acct-chosen' ? { ok: false, code: 'not-found', message: 'That account is not available.' } : null
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-chosen'])
    expect(svc.prepares.map((p) => p.acknowledgeRealmOnly)).toEqual([undefined])
    expect(review.runs).toHaveLength(0)
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastAnalysisError).toBe("Sentinel's analysis could not run on Codex: That account is not available.")
    expect(snap.lastSeenCodexVersion).toBe('0.153.4')
    expect(snap.harnesses?.codex).toMatchObject({ failed: 'failed', running: false, account: { id: 'acct-chosen', auto: false } })
  })

  it('the account set for it at its usage limit: one attempt, said with the account named as chosen, and the record says limit', async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-work'), codexAccount('acct-chosen')]
    settings.value = { sentinelCodexAccountId: 'acct-chosen' }
    svc.prepareAnswer = (input) => ({
      ok: true, lease: { release: () => { svc.released++ } }, binding: { providerAccountId: input.providerAccountId, authRealmId: 'realm-1' }, realmOnly: false,
      home: 'C:\\realms\\realm-1', executable: 'C:\\Tools\\codex.exe', env: {}, sessionsDir: 'C:\\realms\\realm-1\\sessions',
    })
    review.answer = () => ({ ok: false, code: 'failed', message: "Codex exited with code 1: You've hit your usage limit." })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-chosen'])
    expect(review.runs).toHaveLength(1)
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastAnalysisError).toContain('usage limit')
    expect(snap.lastAnalysisError).toContain('Work, the account chosen in Settings')
    expect(snap.harnesses?.codex).toMatchObject({ failed: 'limit', account: { id: 'acct-chosen', auto: false } })
    expect(svc.released).toBe(1)
  })

  // Owner findings 2026-10-11: an account that must be confirmed at each
  // launch is never confirmed for an unattended analysis, so the panel names
  // the way forward (the real Settings labels), never the confirm text.
  const NEEDS_ACCOUNT = "Sentinel's analysis could not run on Codex: the Codex account it would use must be confirmed at each launch, and a background analysis has nobody to confirm it. Choose another Codex account under Account in Settings, General, Sentinel, or add a Codex account on the Accounts page with Add account, then choose it there."
  const CONFIRM_TEXT = 'This sign-in is unverified: confirm that this launch may use it.'

  it('no Codex account can run it unattended: the panel names the way forward, not the confirm text, and nothing runs', async () => {
    svc.pref.claude = 'off'
    svc.prepareAnswer = () => ({ ok: false, code: 'acknowledgement-required', message: CONFIRM_TEXT })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(0)
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toBe(NEEDS_ACCOUNT)
    expect(err).not.toContain('confirm that this launch')
    expect(svc.prepares.map((p) => p.acknowledgeRealmOnly)).toEqual([undefined])
  })

  it("the account set for it must be confirmed at each launch: the way forward, not the confirm text, and no other account is tried", async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-work'), codexAccount('acct-chosen')]
    settings.value = { sentinelCodexAccountId: 'acct-chosen' }
    svc.prepareAnswer = (input) => input.providerAccountId === 'acct-chosen'
      ? { ok: false, code: 'acknowledgement-required', message: CONFIRM_TEXT }
      : null
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-chosen'])
    expect(svc.prepares.map((p) => p.acknowledgeRealmOnly)).toEqual([undefined])
    expect(review.runs).toHaveLength(0)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toBe(NEEDS_ACCOUNT)
    expect(s.getSentinelState()!.snapshot().lastSeenCodexVersion).toBe('0.153.4')
  })

  it('any other refusal is said as before, with its own reason', async () => {
    svc.pref.claude = 'off'
    svc.prepareAnswer = () => ({ ok: false, code: 'not-found', message: 'no account of this provider is set up to review' })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(0)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toBe("Sentinel's analysis could not run on Codex: no account of this provider is set up to review")
  })

  it("Codex's release notes unavailable: a calm note, and the version is analysed again next time", async () => {
    fetchCodexReleaseNotes.mockImplementationOnce(async () => null)
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ analyzing: false, lastAnalysisError: "Codex's release notes could not be read from GitHub. Use Re-run in the Sentinel panel.", lastSeenCodexVersion: '0.153.4' })
  })

  it('notes read only in part: the analysis completes and the panel is told so (round 1)', async () => {
    fetchCodexReleaseNotes.mockImplementationOnce(async () => ({ text: NOTES_TEXT, versions: ['0.155.1'], cut: 'Some notes were cut.' }))
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ analyzing: false, lastAnalysisError: null, lastAnalysisNote: 'Some notes were cut.', lastSeenCodexVersion: '0.155.1' })
  })

  it('round 2: notes read only in part are said even when the analysis does not complete', async () => {
    svc.pref.claude = 'off'
    fetchCodexReleaseNotes.mockImplementationOnce(async () => ({ text: NOTES_TEXT, versions: ['0.155.1'], cut: 'Some notes were cut.' }))
    review.answer = () => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: unexpected status 400 Bad Request.' })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastAnalysisNote).toBe('Some notes were cut.')
    expect(snap.lastAnalysisError).toContain('unexpected status 400')
    expect(snap.lastAnalysisError).not.toMatch(/busy|rate limited/)
  })

  it('Codex switched off while its notes were fetched: not analysed, and the panel says why', async () => {
    fetchCodexReleaseNotes.mockImplementationOnce(async () => { svc.pref.codex = 'off'; return { text: NOTES_TEXT, versions: ['0.155.1'], cut: null } })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(claudeAnalyses()).toHaveLength(0)
    expect(review.runs).toHaveLength(0)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toBe('Codex is off. Turn it on in Settings, Accounts.')
  })

  // [host] WP2 PR 4, P4.3: the Settings row "Ask Conductor runs on" says
  // Codex but Codex is off: Sentinel checks Claude Code on Claude Code (it
  // no longer follows the row), and the saved choice is left as it was.
  it('P4.3: the row says Codex but Codex is switched off: Claude Code\'s update is analysed on Claude Code, no Codex run, and the setting is left as it was', async () => {
    settings.value = { askConductorProvider: 'codex' }
    svc.pref.codex = 'off'
    fetchChangelog.mockImplementation(async () => '## 2.1.300\n- claude change')
    const s = await sentinel({ lastSeenCcVersion: '2.1.200', lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    fetchChangelog.mockImplementation(async () => null)
    expect(claudeAnalyses()).toHaveLength(1)
    expect(String(claudeAnalyses()[0][2])).toMatch(/--- BEGIN CHANGELOG [0-9a-f]{16} ---/)
    expect(review.runs).toHaveLength(0)
    expect(svc.prepares).toEqual([])
    expect(settings.value).toEqual({ askConductorProvider: 'codex' })
  })

  it('both updated at once: each is analysed on its own assistant, Claude Code first, and each version is recorded', async () => {
    fetchChangelog.mockImplementation(async () => '## 2.1.300\n- claude change')
    let claudeFirst = false
    review.answer = () => { claudeFirst = claudeAnalyses().length === 1; return { ok: true, text: JSON.stringify({ breakingChanges: [] }) } }
    const s = await sentinel({ lastSeenCcVersion: '2.1.200', lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    fetchChangelog.mockImplementation(async () => null)
    const prompts = claudeAnalyses().map((c) => String(c[2]))
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toMatch(/--- BEGIN CHANGELOG [0-9a-f]{16} ---/)
    expect(review.runs).toHaveLength(1)
    expect(review.runs[0].prompt).toMatch(/--- BEGIN RELEASE NOTES [0-9a-f]{16} ---/)
    expect(claudeFirst).toBe(true)
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1', lastAnalysisError: null })
  })
})

// 2.1.3-beta.36 (lane SVS; Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): each assistant is checked on its own account
// and keeps a record of its last check.
describe("each assistant's own account and record (2.1.3-beta.36)", () => {
  const weekly = (used: number) => [{ key: 'weekly', label: 'Weekly', group: 'weekly', percent: used, resetsAt: new Date(Date.now() + 30 * 3600_000).toISOString(), severity: 'normal' }]
  const usageLimit = () => ({ ok: false, code: 'failed', message: "Codex exited with code 1: You've hit your usage limit." })
  const snap = (s: Awaited<ReturnType<typeof sentinel>>) => s.getSentinelState()!.snapshot()

  /** Runs `fn` with process.platform reading `platform`, then puts the real one back. */
  async function asPlatform(platform: NodeJS.Platform, fn: () => Promise<void>): Promise<void> {
    const real = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try { await fn() } finally { Object.defineProperty(process, 'platform', real) }
  }
  /** Runs `fn` off a Mac. On a Mac, Claude Code's Auto is the primary sign-in
   *  only (sentinel/index.ts; the Mac case below): a headless run there cannot
   *  use another profile's sign-in. A case about Auto's ranking by weekly room
   *  is a case off a Mac, so it says so: on a macOS runner it runs as Linux,
   *  the other POSIX platform, so the Mac rule is the only thing that changes
   *  (whether the runs folder is checked the POSIX way follows
   *  process.getuid, not the platform's name). Before, it took the runner's
   *  platform, and the macOS leg ran it under the Mac rule. */
  const offAMac = (fn: () => Promise<void>): Promise<void> => asPlatform(process.platform === 'darwin' ? 'linux' : process.platform, fn)

  /** The ranking case, whole: its check run off a Mac. The Mac case below
   *  runs this same function, so it checks the ranking case's own use of
   *  offAMac, not the helper alone: take offAMac out of here and the Mac
   *  case fails on every runner. */
  const rankingCase = (): Promise<void> => offAMac(autoPicksByRoom)

  it('Auto picks the account with the most weekly room from the readings held, for each assistant, and never asks for a fresh read', () => rankingCase())

  it('the same when the tests run on a Mac: the case says which platform it runs on, never the runner\'s', () => asPlatform('darwin', rankingCase))

  async function autoPicksByRoom(): Promise<void> {
    claudeUpdateNotes()
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'A', isPrimary: true }, { id: 'profile-b', accountEmail: 'B' }]
    held.profiles = [{ profileId: 'profile-a', buckets: weekly(80) }, { profileId: 'profile-b', buckets: weekly(10) }]
    svc.accounts = [codexAccount('acct-work'), codexAccount('acct-roomy')]
    held.accounts = { 'acct-work': weekly(70), 'acct-roomy': weekly(5) }
    svc.prepareAnswer = (input) => ({
      ok: true, lease: { release: () => { svc.released++ } }, binding: { providerAccountId: input.providerAccountId, authRealmId: 'realm-1' }, realmOnly: false,
      home: 'C:\\realms\\realm-1', executable: 'C:\\Tools\\codex.exe', env: {}, sessionsDir: 'C:\\realms\\realm-1\\sessions',
    })
    const s = await sentinel({ ...CLAUDE_UPDATE, lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    // Each update on its own assistant and on its own Auto account.
    expect(claudeAnalyses()).toHaveLength(1)
    expect(claudeAccounts.asked).toContain('profile-b')
    expect(claudeAccounts.asked).not.toContain('profile-a')
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-roomy'])
    expect(snap(s).harnesses?.claude?.account).toEqual({ id: 'profile-b', auto: true })
    expect(snap(s).harnesses?.codex?.account).toEqual({ id: 'acct-roomy', auto: true })
    // The held readings only: every ask says not to read afresh.
    expect(held.usageAsks.length).toBeGreaterThan(0)
    for (const a of held.usageAsks) expect(a.opts).toEqual({ read: false })
  }

  // F2 (owner, 12 Dec 2026): a weekly window past its reset is not known,
  // never 0%: Auto ranks it after every account with a known figure, for
  // each assistant, and asks for no fresh read to find out.
  it('Auto ranks an account whose week is past its reset after a known 96%, for each assistant', () => offAMac(async () => {
    claudeUpdateNotes()
    const past = (used: number) => [{ key: 'weekly', label: 'Weekly', group: 'weekly', percent: used, resetsAt: new Date(Date.now() - 90 * 60_000).toISOString(), severity: 'normal' }]
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'A', isPrimary: true }, { id: 'profile-b', accountEmail: 'B' }]
    held.profiles = [{ profileId: 'profile-b', buckets: past(100) }, { profileId: 'profile-a', buckets: weekly(96) }]
    svc.accounts = [codexAccount('acct-past'), codexAccount('acct-known')]
    held.accounts = { 'acct-past': past(100), 'acct-known': weekly(96) }
    svc.prepareAnswer = (input) => ({
      ok: true, lease: { release: () => { svc.released++ } }, binding: { providerAccountId: input.providerAccountId, authRealmId: 'realm-1' }, realmOnly: false,
      home: 'C:\\realms\\realm-1', executable: 'C:\\Tools\\codex.exe', env: {}, sessionsDir: 'C:\\realms\\realm-1\\sessions',
    })
    const s = await sentinel({ ...CLAUDE_UPDATE, lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.claude?.account).toEqual({ id: 'profile-a', auto: true })
    expect(snap(s).harnesses?.codex?.account).toEqual({ id: 'acct-known', auto: true })
    for (const a of held.usageAsks) expect(a.opts).toEqual({ read: false })
  }))

  it('an account set in Settings is used as set, whatever Auto would pick', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'A', isPrimary: true }, { id: 'profile-b', accountEmail: 'B' }]
    held.profiles = [{ profileId: 'profile-a', buckets: weekly(90) }, { profileId: 'profile-b', buckets: weekly(10) }]
    settings.value = { sentinelAccountProfileId: 'profile-a' }
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(claudeAccounts.asked).not.toContain('profile-b')
    expect(snap(s).harnesses?.claude?.account).toEqual({ id: 'profile-a', auto: false })
  })

  it('on a Mac, Claude Code\'s Auto is the primary sign-in only', async () => {
    const real = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    try {
      claudeUpdateNotes()
      svc.pref.codex = 'off'
      claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'A', isPrimary: true }, { id: 'profile-b', accountEmail: 'B' }]
      held.profiles = [{ profileId: 'profile-a', buckets: weekly(90) }, { profileId: 'profile-b', buckets: weekly(10) }]
      const s = await sentinel(CLAUDE_UPDATE)
      await s.sentinelStartupCheck()
      expect(claudeAccounts.asked).not.toContain('profile-b')
      expect(snap(s).harnesses?.claude?.account).toEqual({ id: 'profile-a', auto: true })
    } finally {
      Object.defineProperty(process, 'platform', { value: real, configurable: true })
    }
  })

  it('an Auto check that fails for an account reason tries the next usable account once, then stops', async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-1'), codexAccount('acct-2'), codexAccount('acct-3')]
    held.accounts = { 'acct-1': weekly(10), 'acct-2': weekly(20), 'acct-3': weekly(30) }
    svc.prepareAnswer = (input) => ({
      ok: true, lease: { release: () => { svc.released++ } }, binding: { providerAccountId: input.providerAccountId, authRealmId: 'realm-1' }, realmOnly: false,
      home: 'C:\\realms\\realm-1', executable: 'C:\\Tools\\codex.exe', env: {}, sessionsDir: 'C:\\realms\\realm-1\\sessions',
    })
    review.answer = usageLimit
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-1', 'acct-2'])
    expect(review.runs).toHaveLength(2)
    expect(svc.released).toBe(2)
    expect(snap(s).harnesses?.codex).toMatchObject({ failed: 'limit', account: { id: 'acct-2', auto: true } })
  })

  it('the next account that runs: the check completes on it, and the record names it', async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-1'), codexAccount('acct-2')]
    held.accounts = { 'acct-1': weekly(10), 'acct-2': weekly(20) }
    svc.prepareAnswer = (input) => input.providerAccountId === 'acct-1'
      ? { ok: false, code: 'not-signed-in', message: 'Sign in to this account first.' }
      : null
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-1', 'acct-2'])
    expect(snap(s).lastSeenCodexVersion).toBe('0.155.1')
    expect(snap(s).harnesses?.codex).toMatchObject({ failed: null, account: { id: 'acct-work', auto: true } })
  })

  it('a failure that is not the account\'s is not tried on another account', async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-1'), codexAccount('acct-2')]
    review.answer = () => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: unexpected status 400 Bad Request.' })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares).toHaveLength(1)
    expect(snap(s).harnesses?.codex?.failed).toBe('failed')
  })

  it('every failure reason is its own code, taken where the run failed', async () => {
    svc.pref.claude = 'off'
    // A switched-off account (the launch rule's lifecycle refusal).
    svc.prepareAnswer = () => ({ ok: false, code: 'lifecycle', message: 'This account is switched off.' })
    let s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.codex?.failed).toBe('inactive')
    // Release notes that could not be read.
    svc.prepareAnswer = null
    fetchCodexReleaseNotes.mockImplementationOnce(async () => null)
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.codex?.failed).toBe('notes')
    // Claude Code's service not reached.
    svc.pref = { claude: 'on', codex: 'off' }
    claudeUpdateNotes()
    claude.failWith = 'API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com'
    s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.claude?.failed).toBe('unreachable')
  })

  it('a check that could not run keeps the time of the last check that ran: only a check that ran moves it (UX review of the shots, 12 Dec)', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelStartupCheck()
    const ranAt = snap(s).harnesses!.claude!.checkedAt!
    expect(ranAt).toBeGreaterThan(0)
    // Its service not reached: the Re-run could not check.
    claude.failWith = 'API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com'
    await new Promise((r) => setTimeout(r, 5))
    await s.sentinelRerun('claude')
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: 'unreachable', running: false, checkedAt: ranAt })
    // A check that threw is the same.
    claude.failWith = null
    versionThrows.on = true
    await s.sentinelRerun('claude')
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: 'failed', running: false, checkedAt: ranAt })
    // The next check that runs moves it.
    versionThrows.on = false
    await new Promise((r) => setTimeout(r, 5))
    await s.sentinelRerun('claude')
    const after = snap(s).harnesses!.claude!
    expect(after.failed).toBeNull()
    expect(after.checkedAt!).toBeGreaterThan(ranAt)
  })

  it('a failed check before any ran has no time at all', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    claude.failWith = 'API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com'
    const s = await sentinel(CLAUDE_UPDATE)
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: 'unreachable', checkedAt: null })
  })

  it('a Re-run the launch rule refuses because it cannot read whether the assistant is on says so on its record, and keeps the time of its last check', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelStartupCheck()
    const ranAt = snap(s).harnesses!.claude!.checkedAt!
    svc.pref.claude = 'unknown'
    await s.sentinelRerun('claude')
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: 'unreadable', running: false, checkedAt: ranAt })
    // The panel's note says it too, as before.
    expect(snap(s).lastAnalysisError).toContain('could not read whether Claude Code is on')
    // Once the rule can answer, the next Re-run clears it.
    svc.pref.claude = 'on'
    await new Promise((r) => setTimeout(r, 5))
    await s.sentinelRerun('claude')
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: null, running: false })
  })

  it('a Re-run refused with no record yet (the start-up check could not read it either) leaves one that says so', async () => {
    svc.pref = { claude: 'unknown', codex: 'off' }
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.claude).toBeUndefined()
    await s.sentinelRerun()
    expect(snap(s).harnesses?.claude).toMatchObject({ failed: 'unreadable', running: false })
    // The one that is off has none.
    expect(snap(s).harnesses?.codex).toBeUndefined()
  })

  for (const pref of ['off', 'undecided'] as Pref[]) {
    it(`a Re-run for an assistant that is ${pref} shows nothing on its record: it has no row, and a check it was running only stops`, async () => {
      claudeUpdateNotes()
      svc.pref.codex = 'off'
      const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
      await s.sentinelStartupCheck()
      const before = snap(s).harnesses!.claude!
      svc.pref.claude = pref
      await s.sentinelRerun('claude')
      expect(snap(s).harnesses?.claude).toEqual(before)
    })
  }

  // #844: one rule for both assistants' Models check.
  it('a model list that could not be read is said on that assistant\'s record, with no figures, until a read works', async () => {
    articleHold.unread = true
    svc.catalogue = { ok: false, code: 'failed', detail: 'exit 2' }
    const s = await sentinel({ lastSeenCodexVersion: '0.155.1' })
    await s.sentinelStartupCheck()
    for (const h of ['claude', 'codex'] as const) {
      expect(snap(s).harnesses?.[h], h).toMatchObject({ modelsFound: null, modelsKnown: null, modelsUnread: true })
    }
    articleHold.unread = false
    svc.catalogue = liveList('0.155.1', V0153.filter((id) => id !== 'gpt-5.2'))
    await s.sentinelRerun()
    for (const h of ['claude', 'codex'] as const) {
      expect(snap(s).harnesses?.[h]?.modelsUnread, h).toBeFalsy()
      expect(snap(s).harnesses?.[h]?.modelsFound, h).toBeGreaterThan(0)
    }
  })

  it('after a check: what is installed, the newest tested, the Version word, the model figures, when, and not running', async () => {
    claudeUpdateNotes()
    const s = await sentinel({ ...CLAUDE_UPDATE, lastSeenCodexVersion: '0.153.4' })
    const before = Date.now()
    await s.sentinelStartupCheck()
    const rec = snap(s).harnesses!
    // Codex: tested is the package's newest tested version.
    expect(rec.codex).toMatchObject({ installed: '0.155.1', tested: '0.156.1', versionState: 'in range', running: false, failed: null })
    expect(rec.codex!.modelsFound).toBe(5)
    expect(rec.codex!.modelsKnown).toBeGreaterThan(0)
    expect(rec.codex!.checkedAt!).toBeGreaterThanOrEqual(before)
    // Claude Code: tested is the highest version Sentinel has checked.
    expect(rec.claude).toMatchObject({ installed: '2.1.300', tested: '2.1.300', versionState: 'in range', running: false, failed: null })
    expect(rec.claude!.modelsFound).toBeGreaterThan(0)
  })

  it('a Codex newer than tested is "newer"; an update whose findings could not be matched is "untested"', async () => {
    svc.pref.claude = 'off'
    svc.installation = { discoveryState: 'found', version: '0.157.0', compatibility: 'supported' }
    let s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.codex).toMatchObject({ installed: '0.157.0', tested: '0.156.1', versionState: 'newer' })
    review.answer = () => reply('{"tokens":{"refresh_token":"FAKE"}}')
    s = await sentinel({ lastSeenCodexVersion: '0.153.4', highestCheckedCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.codex).toMatchObject({ installed: '0.157.0', versionState: 'untested', failed: null })
  })

  it('checking: running while its own check runs, and the other assistant not', async () => {
    svc.pref.claude = 'off'
    let release!: () => void
    review.hold = new Promise<void>((r) => { release = r })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    const done = s.sentinelStartupCheck()
    let during: [boolean | undefined, boolean | undefined] = [undefined, undefined]
    try {
      for (let i = 0; i < 200 && review.runs.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
      during = [snap(s).harnesses?.codex?.running, snap(s).harnesses?.claude?.running]
    } finally {
      // Released whatever was seen: a held run never outlives this case.
      release()
      await done
    }
    expect(during[0]).toBe(true)
    expect(during[1] ?? false).toBe(false)
    expect(snap(s).harnesses?.codex?.running).toBe(false)
  })

  it('a Re-run of one assistant checks that one alone and leaves the other\'s record as it was', async () => {
    claudeUpdateNotes()
    const s = await sentinel({ ...CLAUDE_UPDATE, lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    const claudeBefore = snap(s).harnesses!.claude
    const codexBefore = snap(s).harnesses!.codex!
    const analysesBefore = claudeAnalyses().length
    await new Promise((r) => setTimeout(r, 5))
    await s.sentinelRerun('codex')
    expect(claudeAnalyses()).toHaveLength(analysesBefore)
    expect(snap(s).harnesses!.claude).toEqual(claudeBefore)
    expect(snap(s).harnesses!.codex!.checkedAt!).toBeGreaterThan(codexBefore.checkedAt!)
    expect(review.runs).toHaveLength(2)
  })

  it("a Re-run of one pressed while the start-up check analyses the other waits for it: that analysis completes and its record ends, then the Re-run runs", async () => {
    claudeUpdateNotes()
    let release!: () => void
    review.hold = new Promise<void>((r) => { release = r })
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.153.4' })
    const start = s.sentinelStartupCheck()
    let rerun: Promise<void> | null = null
    let during: { analyses: number; codexRunning: boolean | undefined } = { analyses: -1, codexRunning: undefined }
    try {
      for (let i = 0; i < 200 && review.runs.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
      const analysesBefore = claudeAnalyses().length
      rerun = s.sentinelRerun('claude')
      await new Promise((r) => setTimeout(r, 20))
      during = { analyses: claudeAnalyses().length - analysesBefore, codexRunning: snap(s).harnesses?.codex?.running }
    } finally {
      release()
      await start
      await rerun
    }
    // Nothing of the Re-run ran while the Codex analysis was held.
    expect(during).toEqual({ analyses: 0, codexRunning: true })
    expect(review.runs).toHaveLength(1)
    expect(snap(s).harnesses?.codex).toMatchObject({ running: false, failed: null, installed: '0.155.1' })
    expect(snap(s).lastSeenCodexVersion).toBe('0.155.1')
    expect(claudeAnalyses().length).toBeGreaterThan(0)
    expect(snap(s).harnesses?.claude).toMatchObject({ running: false, failed: null })
    expect(snap(s).analyzing).toBe(false)
  })

  it("a Re-run whose version check throws ends Claude Code's run, and fails only the assistant reached: the other's record is left as it was", async () => {
    claudeUpdateNotes()
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    const codexBefore = snap(s).harnesses!.codex!
    expect(codexBefore.failed).toBeNull()
    versionThrows.on = true
    await s.sentinelRerun()
    expect(s.sentinelClaudeRunsInFlight()).toBe(0)
    expect(snap(s).harnesses?.claude).toMatchObject({ running: false, failed: 'failed' })
    expect(snap(s).harnesses!.codex).toEqual(codexBefore)
    expect(snap(s)).toMatchObject({ analyzing: false, lastAnalysisError: 'the version check broke', lastAnalysisFailed: true })
  })

  it('a second Re-run asked while one that covers it waits to begin joins it: one analysis each, not two', async () => {
    claudeUpdateNotes()
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1' })
    const before = { claude: claudeAnalyses().length, codex: review.runs.length }
    const first = s.sentinelRerun()
    const again = s.sentinelRerun()
    const one = s.sentinelRerun('claude')
    expect(again).toBe(first)
    expect(one).toBe(first)
    await first
    expect(claudeAnalyses().length - before.claude).toBe(1)
    expect(review.runs.length - before.codex).toBe(1)
    // Once it has ended, a Re-run runs again.
    await s.sentinelRerun('claude')
    expect(claudeAnalyses().length - before.claude).toBe(2)
  })

  it('a Re-run marks its assistants checking at its first step, before the press is answered, so the window never offers Re-run or Use between', async () => {
    claudeUpdateNotes()
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.claude?.running).toBe(false)
    const p = s.sentinelRerun('claude')
    await null
    const at = snap(s).harnesses?.claude?.running
    await p
    expect(at).toBe(true)
    expect(snap(s).harnesses?.claude?.running).toBe(false)
  })

  it("a Re-run's model read holds no one's turn: once its records have ended, the next Re-run runs while that read still waits", async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelStartupCheck()
    let release!: () => void
    articleHold.p = new Promise<void>((r) => { release = r })
    const before = claudeAnalyses().length
    const first = s.sentinelRerun('claude')
    let second: Promise<void> | null = null
    let ranMeanwhile = -1
    try {
      for (let i = 0; i < 200 && claudeAnalyses().length === before; i++) await new Promise((r) => setTimeout(r, 5))
      for (let i = 0; i < 200 && snap(s).harnesses?.claude?.running; i++) await new Promise((r) => setTimeout(r, 5))
      second = s.sentinelRerun('claude')
      for (let i = 0; i < 200 && claudeAnalyses().length < before + 2; i++) await new Promise((r) => setTimeout(r, 5))
      ranMeanwhile = claudeAnalyses().length - before
    } finally {
      release()
      await first
      await second
    }
    expect(ranMeanwhile).toBe(2)
  })

  it('a Re-run of every assistant gives one never in use no record', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelStartupCheck()
    await s.sentinelRerun()
    expect(snap(s).harnesses?.codex).toBeUndefined()
  })

  it('Codex only: Claude Code gets no record at start or after a Re-run; once turned on, its figures come with its next check', async () => {
    svc.pref.claude = 'off'
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).harnesses?.codex).toBeDefined()
    expect(snap(s).harnesses?.claude).toBeUndefined()
    await s.sentinelRerun()
    expect(snap(s).harnesses?.claude).toBeUndefined()
    claudeUpdateNotes()
    svc.pref.claude = 'on'
    await s.sentinelRerun('claude')
    expect(snap(s).harnesses?.claude?.modelsFound).toBeGreaterThan(0)
  })

  it('a Use press after a Re-run has begun is not joined to it: it runs after, on the account set then', async () => {
    claudeUpdateNotes()
    svc.pref.codex = 'off'
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'A', isPrimary: true }, { id: 'profile-b', accountEmail: 'B' }]
    settings.value = { sentinelAccountProfileId: 'profile-a' }
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    const first = s.sentinelRerun('claude')
    await null
    settings.value = { sentinelAccountProfileId: 'profile-b' }
    const second = s.sentinelRerun('claude')
    expect(second).not.toBe(first)
    await second
    expect(claudeAnalyses()).toHaveLength(2)
    expect(snap(s).harnesses?.claude?.account).toEqual({ id: 'profile-b', auto: false })
  })

  it('a Re-run of every assistant asked while a Re-run of one runs is not covered by it: it runs after', async () => {
    claudeUpdateNotes()
    const s = await sentinel({ lastSeenCcVersion: '2.1.300', lastSeenCodexVersion: '0.155.1' })
    const before = { claude: claudeAnalyses().length, codex: review.runs.length }
    const one = s.sentinelRerun('claude')
    const all = s.sentinelRerun()
    expect(all).not.toBe(one)
    await all
    expect(claudeAnalyses().length - before.claude).toBe(2)
    expect(review.runs.length - before.codex).toBe(1)
  })

  it('a Re-run of every assistant checks each one after the other', async () => {
    claudeUpdateNotes()
    const order: string[] = []
    review.answer = () => { order.push('codex'); return { ok: true, text: JSON.stringify({ breakingChanges: [] }) } }
    spawnClaudeHeadless.mockImplementationOnce(async () => { order.push('claude-version'); return { code: 0, stdout: '2.1.300 (Claude Code)', stderr: '' } })
    const s = await sentinel({ ...CLAUDE_UPDATE, lastSeenCodexVersion: '0.153.4' })
    await s.sentinelRerun()
    expect(order[0]).toBe('claude-version')
    expect(order).toContain('codex')
    expect(snap(s).harnesses?.claude?.checkedAt).not.toBeNull()
    expect(snap(s).harnesses?.codex?.checkedAt).not.toBeNull()
  })

  it("Unmute: 'open' returns a muted finding to the count; a dismissed one is left as it is", async () => {
    const s = await sentinel({})
    const st = s.getSentinelState()!
    st.upsertFinding({ id: 'x:muted', kind: 'compat', severity: 'warn', title: 'T', evidence: 'e', status: 'muted', createdAt: 1 })
    st.upsertFinding({ id: 'x:gone', kind: 'compat', severity: 'warn', title: 'T', evidence: 'e', status: 'dismissed', createdAt: 1 })
    s.sentinelSetStatus('x:muted', 'open')
    s.sentinelSetStatus('x:gone', 'open')
    expect(st.snapshot().findings.map((f) => [f.id, f.status])).toEqual([['x:muted', 'open'], ['x:gone', 'dismissed']])
  })
})

describe("the title-bar chip's failed-analysis mark (owner answers review, E-S6) [host]", () => {
  const snap = (s: Awaited<ReturnType<typeof sentinel>>) => s.getSentinelState()!.snapshot()
  it('an analysis that ran and failed is marked failed [host]', async () => {
    svc.pref.claude = 'off'
    review.answer = () => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: unexpected status 400 Bad Request.' })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s)).toMatchObject({ lastAnalysisFailed: true })
    expect(snap(s).lastAnalysisError).toContain('unexpected status 400')
  })
  it('release notes that could not be read, or a launch Codex could not prepare, mark it failed [host]', async () => {
    fetchCodexReleaseNotes.mockImplementationOnce(async () => null)
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s)).toMatchObject({ lastAnalysisFailed: true })
    svc.pref.claude = 'off'
    svc.prepareAnswer = () => ({ ok: false, code: 'acknowledgement-required', message: 'This sign-in is unverified: confirm that this launch may use it.' })
    await s.sentinelRerun()
    expect(snap(s)).toMatchObject({ lastAnalysisFailed: true })
    expect(snap(s).lastAnalysisError).toContain('must be confirmed at each launch')
  })
  it('unmatched findings (the analysis completed) are not a failure [host]', async () => {
    svc.pref.claude = 'off'
    review.answer = () => reply('{"tokens":{"refresh_token":"FAKE"}}')
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).lastAnalysisError).toMatch(/could not be matched/)
    expect(snap(s).lastAnalysisFailed).toBe(false)
  })
  it('an assistant switched off while its notes were fetched, or a Re-run with every assistant off, is not a failure [host]', async () => {
    fetchCodexReleaseNotes.mockImplementationOnce(async () => { svc.pref.codex = 'off'; return { text: NOTES_TEXT, versions: ['0.155.1'], cut: null } })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(snap(s).lastAnalysisError).toBe('Codex is off. Turn it on in Settings, Accounts.')
    expect(snap(s).lastAnalysisFailed).toBe(false)
    svc.pref = { claude: 'off', codex: 'off' }
    await s.sentinelRerun()
    expect(snap(s).lastAnalysisError).toMatch(/Claude Code is off/)
    expect(snap(s).lastAnalysisFailed).toBe(false)
  })
  it('the launch rule refusing the runner itself (its provider switched off as it starts) is not a failure [host]', async () => {
    svc.pref.claude = 'off'
    // Codex is switched off after the runner was chosen and before it starts.
    fetchCodexReleaseNotes.mockImplementationOnce(async () => {
      settings.onRead = () => { svc.pref.codex = 'off'; settings.onRead = null }
      return { text: NOTES_TEXT, versions: ['0.155.1'], cut: null }
    })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(0)
    expect(snap(s).lastAnalysisError).toBe('Codex is off. Turn it on in Settings, Accounts.')
    expect(snap(s).lastAnalysisFailed).toBe(false)
  })
  it('an unexpected error in the start-up check or a Re-run is a failed check (polish pass, E-S8) [host]', async () => {
    svc.pref.codex = 'off'
    fetchChangelog.mockImplementationOnce(async () => { throw new Error('the changelog read broke') })
    const s = await sentinel({ lastSeenCcVersion: '2.1.290' })
    await s.sentinelStartupCheck()
    expect(snap(s)).toMatchObject({ analyzing: false, lastAnalysisError: 'the changelog read broke', lastAnalysisFailed: true })
    versionThrows.on = true
    await s.sentinelRerun()
    expect(snap(s)).toMatchObject({ analyzing: false, lastAnalysisError: 'the version check broke', lastAnalysisFailed: true })
  })
  it('a thrown value that is not an Error still marks the check failed with its text, so the chip says it did not complete (final nits, E-Q15) [host]', async () => {
    svc.pref.codex = 'off'
    // Not an Error: the reason has no .message, only its own text.
    fetchChangelog.mockImplementationOnce(async () => { throw 'the changelog read broke, as a plain value' })
    const s = await sentinel({ lastSeenCcVersion: '2.1.290' })
    await s.sentinelStartupCheck()
    expect(snap(s)).toMatchObject({ analyzing: false, lastAnalysisError: 'the changelog read broke, as a plain value', lastAnalysisFailed: true })
    // 2.1.3-beta.36: the part's dot says the assistant was not checked.
    expect(sentinelDot(snap(s), ['claude'])).toMatchObject({ state: 'void' })
    versionThrows.on = true
    versionThrows.value = 'the version check broke, as a plain value'
    await s.sentinelRerun()
    expect(snap(s)).toMatchObject({ analyzing: false, lastAnalysisError: 'the version check broke, as a plain value', lastAnalysisFailed: true })
    // 2.1.3-beta.36: the part's dot says the assistant was not checked.
    expect(sentinelDot(snap(s), ['claude'])).toMatchObject({ state: 'void' })
  })
  it('a problem carried beside an analysis that completed is not a failure [host]', async () => {
    svc.installation = { discoveryState: 'error', compatibility: 'unknown' }
    fetchChangelog.mockImplementationOnce(async () => '## 2.1.300\n- x')
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelRerun()
    expect(snap(s).lastAnalysisError).toMatch(/The installed Codex could not be checked/)
    expect(snap(s).lastAnalysisFailed).toBe(false)
  })
})

describe("Sentinel's Codex runs are Codex in use while they run", () => {
  it('the version check and model list read: counted from the launch check to the end of the read, then not', async () => {
    let release!: () => void
    svc.holdRead = new Promise<void>((r) => { release = r })
    const s = await sentinel()
    const pending = s.sentinelStartupCheck()
    for (let i = 0; i < 20 && svc.catalogueReads === 0; i++) await new Promise<void>((r) => setTimeout(r, 0))
    expect(s.sentinelCodexRunsInFlight()).toBe(1)
    release()
    await pending
    expect(s.sentinelCodexRunsInFlight()).toBe(0)
  })

  it('an analysis on Codex: counted while it runs, then not; the folder and the lease go with it', async () => {
    svc.pref.claude = 'off'
    let release!: () => void
    review.hold = new Promise<void>((r) => { release = r })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    const pending = s.sentinelStartupCheck()
    for (let i = 0; i < 40 && review.runs.length === 0; i++) await new Promise<void>((r) => setTimeout(r, 0))
    expect(review.runs).toHaveLength(1)
    expect(s.sentinelCodexRunsInFlight()).toBe(1)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(true)
    release()
    await pending
    expect(s.sentinelCodexRunsInFlight()).toBe(0)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(false)
    expect(svc.released).toBe(1)
  })

  it('a stopped run whose kill is still under way keeps its folder and lease until that kill has finished', async () => {
    svc.pref.claude = 'off'
    let finishKill!: () => void
    const killSettled = new Promise<void>((r) => { finishKill = r })
    review.answer = () => ({ ok: false, code: 'timed-out', message: 'The review timed out.', killSettled })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(2)                        // a timeout is retried once, as Claude's
    expect(svc.released).toBe(0)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(true)
    expect(s.sentinelCodexRunsInFlight()).toBe(1)
    finishKill()
    await killSettled
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(svc.released).toBe(1)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(false)
    expect(s.sentinelCodexRunsInFlight()).toBe(0)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toMatch(/could not finish in time/)
  })

  it('an analysis that completed while what it left is still being ended keeps its folder and lease until that has ended', async () => {
    svc.pref.claude = 'off'
    let finishKill!: () => void
    const killSettled = new Promise<void>((r) => { finishKill = r })
    review.answer = () => ({ ok: true, text: JSON.stringify({ breakingChanges: [] }), killSettled })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(review.runs).toHaveLength(1)
    expect(svc.released).toBe(0)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(true)
    expect(s.sentinelCodexRunsInFlight()).toBe(1)
    finishKill()
    await killSettled
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(svc.released).toBe(1)
    expect(fs.existsSync(review.runs[0].cwd)).toBe(false)
    expect(s.sentinelCodexRunsInFlight()).toBe(0)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toBeNull()
  })
})

describe('a Re-run (P3.9)', () => {
  it('Claude Code off, Codex on: no Claude process; Codex is checked afresh and its own notes analysed again', async () => {
    svc.pref.claude = 'off'
    const s = await sentinel({ lastSeenCodexVersion: '0.155.1' })
    await s.sentinelRerun()
    expect(spawnClaudeHeadless).not.toHaveBeenCalled()
    expect(svc.discovers).toBe(1)
    expect(fetchCodexReleaseNotes).toHaveBeenCalledWith('0.155.1', '0.155.1')
    expect(review.runs).toHaveLength(1)
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ analyzing: false, lastAnalysisError: null })
  })

  it('an installed Codex that cannot be checked is said; Claude Code is still analysed', async () => {
    svc.installation = { discoveryState: 'error', compatibility: 'unknown' }
    fetchChangelog.mockImplementationOnce(async () => '## 2.1.300\n- x')
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelRerun()
    expect(claudeAnalyses()).toHaveLength(1)
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toBe('The installed Codex could not be checked, so its update was not analysed. Check it in Settings, Accounts, then use Re-run.')
  })

  it('a Claude-only user: Codex, not set up, is never looked at, and nothing is said about it', async () => {
    svc.pref.codex = 'undecided'
    fetchChangelog.mockImplementationOnce(async () => '## 2.1.300\n- x')
    const s = await sentinel({ lastSeenCcVersion: '2.1.300' })
    await s.sentinelRerun()
    expect(svc.discovers + svc.catalogueReads).toBe(0)
    expect(spawnClaudeHeadless).toHaveBeenCalledWith(['--version'], 15000, undefined, null)
    expect(claudeAnalyses()).toHaveLength(1)
    // A provider that is off shows nothing: not even why it was not checked.
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ analyzing: false, lastAnalysisError: null })
  })
})

// Fixer 10 (gate 3 F9, ADR-009 C1 and D1, row 42): the cap of
// UNVERIFIED_MAX_TRIES analyses holds for versions installed in turn (two
// installs, or two machines sharing one resources folder), for both
// providers. A start analyses only a version higher than the highest one
// checked, and a version's count of unmatched analyses is dropped only once
// a version at or above it is recorded. Fixer 11 (gate 3 F10, ADR-009 D1
// round 2, R2-1): no start and no analysis of a lower version lowers the
// highest version checked, the panel names the version installed at the last
// completed check, and a recorded version that is not a string loads as none.
// Fixer 12 (ADR-009 R3-1): a Re-run's record, the user's own act, sets the
// highest version checked to its version. Each start below is a relaunch:
// Sentinel is read again from its file, the real start-up check runs.
for (const p of ['codex', 'claude'] as const) {
  const name = p === 'codex' ? 'Codex' : 'Claude Code'
  const [LAST, A, B, C] = p === 'codex' ? ['0.153.4', '0.155.1', '0.156.0', '0.157.0'] : ['2.1.300', '2.1.301', '2.1.302', '2.1.303']
  /** Only `p` is on; its notes cover every version used here. */
  function only(): void {
    svc.pref = p === 'codex' ? { claude: 'off', codex: 'on' } : { claude: 'on', codex: 'off' }
    fetchChangelog.mockImplementation(async () => `## ${C}\n- c change\n\n## ${B}\n- b change\n\n## ${A}\n- a change\n`)
  }
  /** Every analysis from now on has a finding that quotes nothing in its notes. */
  function unmatched(): void {
    const text = JSON.stringify({ breakingChanges: [{ title: 'Rollout format changed', evidence: '{"tokens":{"refresh_token":"FAKE"}}', surface: 3, whatBreaks: 'status line readouts die' }] })
    if (p === 'codex') review.answer = () => ({ ok: true, text })
    else claude.answer = text
  }
  /** From now on every analysis's findings match its notes (it finds none). */
  function matched(): void {
    if (p === 'codex') review.answer = null
    else claude.answer = null
  }
  const install = (version: string) => {
    if (p === 'codex') svc.installation = { discoveryState: 'found', version, compatibility: 'supported' }
    else claude.version = version
  }
  const analyses = () => (p === 'codex' ? review.runs.length : claudeAnalyses().length)
  type Start = { version: string; analysed: number; shown: string | null; checked: string | null }
  const shownOf = (snap: SentinelStateSnapshot) => (p === 'codex' ? snap.lastSeenCodexVersion : snap.lastSeenCcVersion) ?? null
  const checkedOf = (snap: SentinelStateSnapshot) => (p === 'codex' ? snap.highestCheckedCodexVersion : snap.highestCheckedCcVersion) ?? null
  /** One start of the app with `version` installed: whether it ran an
   *  analysis, the version the panel then names, and the highest checked. */
  async function startOn(version: string): Promise<Start> {
    install(version)
    const before = analyses()
    const s = await sentinel()
    await s.sentinelStartupCheck()
    const snap = s.getSentinelState()!.snapshot()
    return { version, analysed: analyses() - before, shown: shownOf(snap), checked: checkedOf(snap) }
  }
  const seed = (last: unknown) => sentinel(p === 'codex' ? { lastSeenCodexVersion: last } : { lastSeenCcVersion: last })

  describe(`fixer 10: ${name} versions installed in turn stay within the cap`, () => {
    it('40 starts taking two versions in turn, findings never matched: each is analysed three times, recorded at its third, then never again', async () => {
      only()
      unmatched()
      await seed(LAST)
      const trace: Start[] = []
      for (let i = 0; i < 40; i++) trace.push(await startOn(i % 2 === 0 ? A : B))
      const runs = (v: string) => trace.filter((t) => t.version === v && t.analysed > 0).length
      expect(trace.every((t) => t.analysed <= 1)).toBe(true)
      expect([runs(A), runs(B)]).toEqual([3, 3])
      // Each recorded at its own third analysis: A at start 5, B at start 6.
      expect(trace.slice(0, 6).map((t) => t.checked)).toEqual([LAST, LAST, LAST, LAST, A, B])
      expect(trace.at(-1)!.checked).toBe(B)
      // Once both are checked, the panel names the version installed.
      expect(trace.slice(6).every((t) => t.shown === t.version)).toBe(true)
    })

    it('the same 40 starts with findings that match: each version analysed once, two in all', async () => {
      only()
      await seed(LAST)
      const trace: Start[] = []
      for (let i = 0; i < 40; i++) trace.push(await startOn(i % 2 === 0 ? A : B))
      expect(trace.filter((t) => t.analysed > 0).map((t) => t.version)).toEqual([A, B])
      expect(trace.at(-1)!.checked).toBe(B)
      expect(trace.every((t) => t.shown === t.version)).toBe(true)
    })

    it('A, A, B taken in turn (ADR-009 D1): A is recorded at its third analysis, B at its third, six in all', async () => {
      only()
      unmatched()
      await seed(LAST)
      const trace: Start[] = []
      for (const v of [A, A, B, A, A, B, A, A, B, A, A, B]) trace.push(await startOn(v))
      expect(trace.map((t) => t.analysed)).toEqual([1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0])
      // A's third analysis (start 4) records it; B's third (start 9) records B.
      expect(trace.map((t) => t.checked)).toEqual([LAST, LAST, LAST, A, A, A, A, A, B, B, B, B])
      // The panel names the installed version once it is checked; B, while
      // its analysis has not finished (starts 3 and 6), is not named yet.
      expect(trace.map((t) => t.shown)).toEqual([LAST, LAST, LAST, A, A, A, A, A, B, A, A, B])
    })

    it('real updates are still analysed: the same version again, a lower one never recorded, then a newer one', async () => {
      only()
      unmatched()
      await seed(LAST)
      const trace: Start[] = []
      for (const v of [B, B, A, B, C]) trace.push(await startOn(v))
      expect(trace.map((t) => t.analysed)).toEqual([1, 1, 1, 1, 1])
      // B recorded at its third analysis (start 4); C, newer, analysed after it.
      expect(trace.map((t) => t.checked)).toEqual([LAST, LAST, LAST, B, B])
      expect(trace.map((t) => t.shown)).toEqual([LAST, LAST, LAST, B, B])
    })

    it('a downgrade, even to a version never seen, is not analysed at start; the panel names the version installed (gate 3 F10); the next higher one is analysed from the highest version checked', async () => {
      only()
      await seed(B)
      expect(await startOn(A)).toEqual({ version: A, analysed: 0, shown: A, checked: B })
      const snap = (await sentinel()).getSentinelState()!.snapshot()
      // 2.1.3-beta.36: its row names the version installed.
      expect(harnessLabel(snap, p)).toBe(`${name} ${A}`)
      expect(await startOn(LAST)).toEqual({ version: LAST, analysed: 0, shown: LAST, checked: B })
      expect(await startOn(C)).toEqual({ version: C, analysed: 1, shown: C, checked: C })
      // The update is analysed from the highest version checked, not the one
      // shown: the notes after B up to C, nothing of B or below.
      if (p === 'codex') expect(fetchCodexReleaseNotes).toHaveBeenLastCalledWith(B, C)
      else {
        const prompt = String(claudeAnalyses().at(-1)![2])
        expect(prompt).toMatch(/- c change/)
        expect(prompt).not.toMatch(/- b change/)
      }
    })

    // Fixer 11 (ADR-009 D1 round 2, lens D finding 1) and fixer 12 (R3-1): a
    // Re-run of the lower install, the user's own act, makes it the highest
    // version checked. The higher one is then an update again at start, at
    // most UNVERIFIED_MAX_TRIES analyses, and recorded; no start re-opens it
    // after that. That cost comes only from the Re-run.
    it('two installs at the cap, then a Re-run of the lower one: the higher one is analysed again at start at most three times, then never again', async () => {
      only()
      unmatched()
      await seed(LAST)
      for (const v of [A, B, A, B, A, B]) await startOn(v)
      expect(checkedOf((await sentinel()).getSentinelState()!.snapshot())).toBe(B)
      matched()
      install(A)
      const s = await sentinel()
      const before = analyses()
      await s.sentinelRerun()
      expect(analyses() - before).toBe(1)
      expect(checkedOf(s.getSentinelState()!.snapshot())).toBe(A)
      unmatched()
      const trace: Start[] = []
      for (const v of [B, A, B, A, B, A, B, A, B, A, B, A, B, A]) trace.push(await startOn(v))
      expect(trace.map((t) => t.analysed)).toEqual([1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
      expect(trace.map((t) => t.checked)).toEqual([A, A, A, A, B, B, B, B, B, B, B, B, B, B])
      expect(trace.slice(4).every((t) => t.shown === t.version)).toBe(true)
    })

    // Fixer 12 (ADR-009 R3-1): a highest version checked stuck far ahead (a
    // hand-edited file, or a prerelease once installed and gone back from)
    // keeps every real update from being analysed at start; a Re-run sets it
    // to the installed version, and the next update is analysed again.
    for (const [what, stuck] of [['far ahead', '9999.0.0'], ['a prerelease far ahead', p === 'codex' ? '0.200.0-alpha.1' : '2.9.0-alpha.1']] as const) {
      it(`a highest version checked stuck ${what}: no update is analysed at start until a Re-run sets it to the installed version`, async () => {
        only()
        await sentinel(p === 'codex' ? { lastSeenCodexVersion: A, highestCheckedCodexVersion: stuck } : { lastSeenCcVersion: A, highestCheckedCcVersion: stuck })
        expect(await startOn(B)).toEqual({ version: B, analysed: 0, shown: B, checked: stuck })
        const s = await sentinel()
        const before = analyses()
        await s.sentinelRerun()
        expect(analyses() - before).toBe(1)
        expect(checkedOf(s.getSentinelState()!.snapshot())).toBe(B)
        expect(await startOn(C)).toEqual({ version: C, analysed: 1, shown: C, checked: C })
      })
    }

    // Fixer 13 (fixer 12 quality NIT 1): an unmatched analysis of a version a
    // start does not analyse (at or below the highest checked) says to Re-run
    // again; one of a version above it still says the next check analyses it.
    it('an unmatched Re-run of a version no start analyses says to Re-run again; one of a newer version says the next check', async () => {
      only()
      unmatched()
      await seed(B)
      install(A)
      let s = await sentinel()
      await s.sentinelRerun()
      let err = s.getSentinelState()!.snapshot().lastAnalysisError ?? ''
      expect(err).toBe(`One finding from the analysis of ${name} ${A} could not be matched to its ${p === 'codex' ? 'release notes' : 'changelog'}, so it is not shown. Use Re-run in the Sentinel panel to analyse it again.`)
      install(C)
      s = await sentinel()
      await s.sentinelRerun()
      err = s.getSentinelState()!.snapshot().lastAnalysisError ?? ''
      expect(err).toContain('the update will be analysed again at the next check')
      expect(err).not.toMatch(/Use Re-run/)
    })

    it('an unmatched Re-run before any version was checked says to Re-run again (the next start only takes a baseline)', async () => {
      only()
      unmatched()
      install(A)
      const s = await sentinel()
      await s.sentinelRerun()
      expect(s.getSentinelState()!.snapshot().lastAnalysisError ?? '').toMatch(/Use Re-run in the Sentinel panel to analyse it again\.$/)
    })

    it('a Re-run whose findings never match records the installed version at its third analysis, as the highest checked too', async () => {
      only()
      await sentinel(p === 'codex' ? { lastSeenCodexVersion: A, highestCheckedCodexVersion: '9999.0.0' } : { lastSeenCcVersion: A, highestCheckedCcVersion: '9999.0.0' })
      unmatched()
      install(B)
      const s = await sentinel()
      for (let i = 1; i <= 3; i++) {
        await s.sentinelRerun()
        expect(checkedOf(s.getSentinelState()!.snapshot()), `Re-run ${i}`).toBe(i < 3 ? '9999.0.0' : B)
      }
      matched()
      expect(await startOn(C)).toEqual({ version: C, analysed: 1, shown: C, checked: C })
    })

    // Fixer 11 (ADR-009 R2-1): a recorded version that is not a string (a
    // damaged or hand-edited file) no longer stops the check for good: it
    // loads as none, the next start takes the installed version as its
    // baseline, and a newer one is analysed after it.
    for (const [what, bad] of [['a number', 155], ['an object', { v: '1.0.0' }]] as const) {
      it(`a recorded version that is ${what}: the next start takes a new baseline, says nothing wrong, and a newer version is analysed`, async () => {
        only()
        await seed(bad)
        expect(await startOn(A)).toEqual({ version: A, analysed: 0, shown: A, checked: A })
        expect((await sentinel()).getSentinelState()!.snapshot().lastAnalysisError ?? null).toBeNull()
        expect(await startOn(B)).toEqual({ version: B, analysed: 1, shown: B, checked: B })
      })
    }
  })
}

// Fixer 13 (ADR-009 lens D round 3, MINOR 1): a Re-run's record sets the
// highest version checked whatever else the Re-run met: with both providers
// analysed, and with a problem carried from the other provider.
describe('fixer 13: a Re-run undoes a highest version checked stuck far ahead, with both providers on', () => {
  const STUCK = { lastSeenCcVersion: '2.1.301', highestCheckedCcVersion: '9999.0.0', lastSeenCodexVersion: '0.155.1', highestCheckedCodexVersion: '9999.0.0' }
  const changelog = '## 2.1.302\n- b change\n\n## 2.1.301\n- a change\n'
  it('both analysed in one Re-run: each provider\'s highest version checked is its installed version', async () => {
    fetchChangelog.mockImplementation(async () => changelog)
    claude.version = '2.1.302'
    svc.installation = { discoveryState: 'found', version: '0.156.0', compatibility: 'supported' }
    const s = await sentinel(STUCK)
    await s.sentinelRerun()
    // 2.1.3-beta.36: each on its own assistant.
    expect(claudeAnalyses()).toHaveLength(1)
    expect(review.runs).toHaveLength(1)
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ highestCheckedCcVersion: '2.1.302', highestCheckedCodexVersion: '0.156.0', lastSeenCcVersion: '2.1.302', lastSeenCodexVersion: '0.156.0' })
  })

  it('Claude Code\'s version unavailable (a problem carried): Codex\'s highest version checked is still its installed version', async () => {
    fetchChangelog.mockImplementation(async () => changelog)
    claude.versionCode = 1
    svc.installation = { discoveryState: 'found', version: '0.156.0', compatibility: 'supported' }
    const s = await sentinel(STUCK)
    await s.sentinelRerun()
    const snap = s.getSentinelState()!.snapshot()
    expect(snap.lastAnalysisError).toContain('claude --version unavailable')
    expect(snap).toMatchObject({ highestCheckedCodexVersion: '0.156.0', lastSeenCodexVersion: '0.156.0', highestCheckedCcVersion: '9999.0.0' })
  })
})

describe('fixer 10: a Codex downgrade still raises its version finding', () => {
  it('a version older than the app supports, lower than the last checked: the finding, and no analysis', async () => {
    svc.pref.claude = 'off'
    const s = await sentinel({ lastSeenCodexVersion: '0.155.1' })
    svc.installation = { discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }
    await s.sentinelStartupCheck()
    expect(ids(s)).toContain('codex-version:too-old:0.150.0')
    expect(review.runs).toHaveLength(0)
    expect(fetchCodexReleaseNotes).not.toHaveBeenCalled()
    // Fixer 11: the panel names what is installed; the highest checked stays.
    expect(s.getSentinelState()!.snapshot()).toMatchObject({ lastSeenCodexVersion: '0.150.0', highestCheckedCodexVersion: '0.155.1' })
  })
})

// O8: the Codex model check closes a Codex model finding whose cause is gone
// (sentinel-models.ts, staleCodexModelFindingIds), at start and on a Re-run,
// as the Claude half closes the owner's three stale 5.5 notices
// (sentinel-model-findings-retire.test.ts). Only on evidence that the claim
// is false now: a read that fails (the shipped list answers) closes nothing.
describe('stale Codex model findings close (O8)', () => {
  const modelFinding = (id: string) => ({ id, kind: 'compat', severity: 'warn', title: id, evidence: 'e', provider: 'codex', status: 'open', createdAt: 1 })
  const openModelIds = (s: Awaited<ReturnType<typeof sentinel>>) => s.getSentinelState()!.snapshot().findings.filter((f) => f.status === 'open' && f.id.startsWith('models:')).map((f) => f.id)

  it('a start closes a codex-missing notice (no build raises it now) and a failed check that now completes', async () => {
    const s = await sentinel({ findings: [modelFinding('models:codex-missing:gpt-5.5'), modelFinding('models:codex-check-failed')] })
    await s.sentinelStartupCheck()
    expect(openModelIds(s)).toEqual([])
  })

  // With the installed Codex's list read, the picker is
  // that list, so the gpt-5.2 notice a 0.155.1 read raised before is closed;
  // offline the registry alone answers, against the shipped list, which keeps
  // gpt-5.2, so it is not raised again either.
  it('the gpt-5.2 notice an earlier build raised closes on a live read, and nothing is raised while the read fails or on 0.153.4', async () => {
    const s = await sentinel({ findings: [modelFinding('models:codex-retired:gpt-5.2')] })
    await s.sentinelStartupCheck()
    expect(openModelIds(s)).toEqual([])
    svc.catalogue = { ok: false, code: 'failed', detail: 'exit 2' }
    await s.sentinelRerun()
    expect(openModelIds(s)).toEqual([])
    svc.installation = { discoveryState: 'found', version: '0.153.4', compatibility: 'supported' }
    svc.catalogue = liveList('0.153.4', V0153)
    await s.sentinelRerun()
    expect(openModelIds(s)).toEqual([])
  })

  // S18 review (2026-10-12): the registry carries gpt-6-sol and gpt-6-luna,
  // which Codex lists from 0.156.1. A supported Codex before that has not
  // listed them yet, so they are new there, not retired: no "possibly retired"
  // notice is raised for either, and one an earlier check raised closes at the
  // next start. A Re-run on 0.156.1 lists both. The
  // picker offers each version's own list, so no live read raises such a
  // notice at all.
  it('on a supported Codex before 0.156.1, GPT-6-Sol and GPT-6-Luna are not called retired, and a notice that called them so closes', async () => {
    const s = await sentinel({ findings: GPT6_NOT_LISTED.map(modelFinding) })
    await s.sentinelStartupCheck()
    expect(openModelIds(s)).toEqual([])
    svc.installation = { discoveryState: 'found', version: '0.156.1', compatibility: 'supported' }
    svc.catalogue = liveList('0.156.1', V0156)
    await s.sentinelRerun()
    expect(openModelIds(s)).toEqual([])
  })

  // Only the Codex check closes a Codex finding, and it runs only while Codex
  // is on (a provider that is off is never checked).
  it('with Codex off, its check does not run, so a Codex model finding is not touched', async () => {
    svc.pref.codex = 'off'
    const s = await sentinel({ findings: [modelFinding('models:codex-missing:gpt-5.5')] })
    await s.sentinelStartupCheck()
    await s.sentinelRerun()
    expect(svc.catalogueReads).toBe(0)
    expect(openModelIds(s)).toEqual(['models:codex-missing:gpt-5.5'])
  })
})

// Owner report, 2.1.3-beta.1: what the panel says when the analysis account
// fails. The pure rules are in sentinel-account-message.test.ts; these run
// the REAL service. ACCOUNT stands in for an account address.
describe('the analysis account message (owner report, 2.1.3-beta.1)', () => {
  const EXPIRED_LOGIN = 'Failed to authenticate: this login reached its time limit and cannot be renewed. Run claude auth login to sign in again, or use claude setup-token and set CLAUDE_CODE_OAUTH_TOKEN for a long-lived login.'
  const times = (text: string, part: string) => text.split(part).length - 1
  const bothUpdates = { lastSeenCcVersion: '2.1.299', lastSeenCodexVersion: '0.153.4' }
  const withClaudeNotes = () => fetchChangelog.mockImplementation(async () => '## 2.1.300\n- A change to the hooks.\n\n## 2.1.299\n- An older change.\n')

  it('an expired login: said once, as a sign-in problem, with the remedy whole; the record says signed out', async () => {
    svc.pref.codex = 'off'
    withClaudeNotes()
    claude.failWith = EXPIRED_LOGIN
    claudeAccounts.used = 'profile-a'
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'ACCOUNT', isPrimary: true }]
    const s = await sentinel(bothUpdates)
    await s.sentinelStartupCheck()
    // Tried once (an expired login is not retried, and Auto has no other account).
    expect(claudeAnalyses()).toHaveLength(1)
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(times(err, 'The Sentinel analysis account')).toBe(1)
    expect(times(err, 'The deterministic checks still ran.')).toBe(1)
    expect(err).toMatch(/signed out/)
    expect(err).not.toMatch(/usage limit/)
    expect(err).not.toContain('(cut short)')
    expect(err).not.toContain('claude auth login')
    // 2.1.3-beta.36: nothing set, so Auto picked it, and the label says so.
    expect(err).toContain('(ACCOUNT, picked by Auto)')
    expect(err.endsWith('The deterministic checks still ran.')).toBe(true)
    expect(s.getSentinelState()!.snapshot().lastAnalysisFailed).toBe(true)
    expect(s.getSentinelState()!.snapshot().harnesses?.claude).toMatchObject({ failed: 'signed-out', account: { id: 'profile-a', auto: true } })
  })

  it('a Re-run that fails on a usage limit says it once too', async () => {
    svc.pref.codex = 'off'
    withClaudeNotes()
    claude.failWith = "You've hit your weekly limit · resets 4am"
    const s = await sentinel(bothUpdates)
    await s.sentinelRerun()
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(times(err, 'has hit its usage limit')).toBe(1)
    expect(err).toContain('resets 4am')
    expect(s.getSentinelState()!.snapshot().harnesses?.claude?.failed).toBe('limit')
  })

  it('two different problems in one run are both still said', async () => {
    // Claude Code's changelog cannot be read; the Codex update's analysis fails.
    review.answer = () => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: unexpected status 401 Unauthorized' })
    const s = await sentinel(bothUpdates)
    await s.sentinelStartupCheck()
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toContain('Changelog unavailable')
    expect(times(err, 'The Sentinel analysis account')).toBe(1)
  })

  it('the owner\'s case: a saved choice whose account was removed is Auto (as Settings shows it), and says so, never "auto-picked"', async () => {
    svc.pref.codex = 'off'
    withClaudeNotes()
    claude.failWith = EXPIRED_LOGIN
    settings.value = { sentinelAccountProfileId: 'profile-removed' }
    claudeAccounts.used = 'profile-a'
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'ACCOUNT', isPrimary: true }]
    const s = await sentinel(bothUpdates)
    await s.sentinelStartupCheck()
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toContain('(ACCOUNT, picked by Auto)')
    expect(err).not.toMatch(/auto-picked|no longer available/)
  })

  it('a chosen account that is still listed but cannot be used: the run\'s home falls back as before, and the label says the choice could not be used', async () => {
    svc.pref.codex = 'off'
    withClaudeNotes()
    claude.failWith = EXPIRED_LOGIN
    settings.value = { sentinelAccountProfileId: 'profile-b' }
    claudeAccounts.used = 'profile-a'
    claudeAccounts.list = [{ id: 'profile-a', accountEmail: 'ACCOUNT', isPrimary: true }, { id: 'profile-b', accountEmail: 'OTHER' }]
    const s = await sentinel(bothUpdates)
    await s.sentinelStartupCheck()
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toContain('(ACCOUNT; auto-picked — your chosen analysis account is no longer available)')
  })

  it('Codex: a saved choice Settings no longer offers is Auto there, so Auto\'s account runs it and is named as that', async () => {
    svc.pref.claude = 'off'
    settings.value = { sentinelCodexAccountId: 'acct-gone' }
    review.answer = () => ({ ok: false, code: 'failed', message: "Codex exited with code 1: You've hit your usage limit." })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    // The removed account is not tried: Settings shows Auto.
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-work'])
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toContain('(Work, picked by Auto)')
    expect(err).not.toMatch(/auto-picked/)
  })

  it('Codex: an account that is listed but not offered (archived) is not a choice either', async () => {
    svc.pref.claude = 'off'
    svc.accounts = [codexAccount('acct-work'), codexAccount('acct-old', { lifecycle: 'archived' })]
    settings.value = { sentinelCodexAccountId: 'acct-old' }
    review.answer = () => ({ ok: false, code: 'failed', message: "Codex exited with code 1: You've hit your usage limit." })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-work'])
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toContain('(Work, picked by Auto)')
  })

  it('Codex: Auto had no account to pick (none offered): the review account runs it and is named as that', async () => {
    svc.pref.claude = 'off'
    svc.accounts = []
    review.answer = () => ({ ok: false, code: 'failed', message: "Codex exited with code 1: You've hit your usage limit." })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual([undefined])
    // Not listed, so not named: the account Codex reviews run on.
    expect(s.getSentinelState()!.snapshot().lastAnalysisError).toContain('(your Codex account, the Codex review account)')
  })

  it('Codex: the chosen account, used, is said as chosen', async () => {
    svc.pref.claude = 'off'
    settings.value = { sentinelCodexAccountId: 'acct-work' }
    review.answer = () => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: unexpected status 401 Unauthorized' })
    const s = await sentinel({ lastSeenCodexVersion: '0.153.4' })
    await s.sentinelStartupCheck()
    expect(svc.prepares.map((p) => p.providerAccountId)).toEqual(['acct-work'])
    const err = s.getSentinelState()!.snapshot().lastAnalysisError!
    expect(err).toContain('(Work, the account chosen in Settings)')
    expect(err).toMatch(/signed out/)
    expect(review.runs).toHaveLength(1)
  })
})
