/**
 * #844: the Claude model check reads the page that lists the models by id
 * (the "Model status" table of the model deprecations page), and says so when
 * it cannot.
 *
 * Two halves. The read itself (sentinel-model-article.ts): the one address, no
 * credentials, one host, a size and a time limit, a redirect followed only on
 * that host. And the check through the REAL Sentinel service: a new id on the
 * page is said; a page with no ids, a page of another shape and no network are
 * "could not be read" on Sentinel's own Models line and in the log, never
 * "nothing new", and raise nothing.
 *
 * Saved copies of the public pages stand in for the network. The accounts
 * service, the headless Claude spawner, the changelog read, the settings and
 * the account profiles are faked: no process starts, no request leaves, and
 * the only folder made is this suite's own state folder.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { fetchArticleModelIds, MODEL_ARTICLE_URL, MODEL_ARTICLE_MAX_BYTES } from '../../../src/main/sentinel/sentinel-model-article'
import { formatSentinelReportText } from '../../../src/renderer/components/sentinel/sentinel-report-text'
import { logInfo } from '../../../src/main/debug-logger'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  app: { getPath: () => os.tmpdir() },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

// Claude Code on; every other provider off, so nothing of it runs.
const ON = new Set(['claude'])
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    launchRefusal: (id: string) => ON.has(id) ? null : { code: 'provider-off', providerId: id, message: 'off' },
  }),
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: () => null,
  readConfigChecked: () => ({ value: null, outcome: 'absent' }),
}))
vi.mock('../../../src/main/account-profiles', () => ({
  resolveHeadlessProfileHome: () => ({ home: null, profileId: null }),
  startProfileStepsPending: () => false,
  startProfileStepsSettled: async () => {},
  profileCredentialFoldersChecked: () => true,
  checkProfileCredentialFolders: async () => {},
  listProfiles: () => [],
  sharedRoot: () => path.join(dir, 'shared-claude'),
}))
vi.mock('../../../src/main/claude-headless', () => ({
  spawnClaudeHeadless: async (args: string[]) => args[0] === '--version'
    ? { code: 0, stdout: '2.1.300 (Claude Code)', stderr: '' }
    : { code: 1, stdout: '', stderr: 'no analysis runs in this suite' },
}))
vi.mock('../../../src/main/sentinel/sentinel-changelog', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/sentinel/sentinel-changelog')>()),
  fetchChangelog: async () => null,
}))

const SAVED = path.join(__dirname, '..', '..', 'fixtures', 'model-article')
const PAGE = fs.readFileSync(path.join(SAVED, 'model-deprecations.trimmed.md'), 'utf8')
const OLD_ARTICLE = fs.readFileSync(path.join(SAVED, 'support-article-no-ids.trimmed.html'), 'utf8')
const withRow = (id: string) => PAGE.replace('| claude-fable-5-2 |', `| ${id} | Active | N/A | Not sooner than 2028 |\n| claude-fable-5-2 |`)
const CHANGED_SHAPE = PAGE.replace('| API model name | Current state |', '| Model | Status |')

// --- the read alone ----------------------------------------------------------

type Init = Parameters<Parameters<typeof fetchArticleModelIds>[1] & object>[1]
/** A stand-in for fetch: each answer in turn (the last repeats), every ask recorded. */
function net(...answers: Array<() => Response>) {
  const calls: Array<{ url: string; init: Init }> = []
  const fetchImpl = async (url: string, init: Init) => {
    calls.push({ url, init })
    return (answers[Math.min(calls.length, answers.length) - 1])()
  }
  return { calls, fetchImpl }
}
const page = (body: string = PAGE, headers: Record<string, string> = {}) => () => new Response(body, { status: 200, headers })
const redirect = (to: string) => () => new Response(null, { status: 307, headers: { location: to } })

describe('the read of the model list page (#844)', () => {
  it('asks the one address, with no credentials and nothing about this computer or its user', async () => {
    const { calls, fetchImpl } = net(page())
    const ids = await fetchArticleModelIds(10_000, fetchImpl)
    expect(ids).toContain('claude-opus-5-6')
    expect(MODEL_ARTICLE_URL).toBe('https://platform.claude.com/docs/en/about-claude/model-deprecations.md')
    expect(calls.map((c) => c.url)).toEqual([MODEL_ARTICLE_URL])
    expect(calls[0].init.redirect).toBe('manual')
    expect(calls[0].init.credentials).toBe('omit')
    expect(Object.keys(calls[0].init.headers).sort()).toEqual(['accept', 'user-agent'])
    expect(calls[0].init.headers['user-agent']).toBe('ai-code-conductor-sentinel')
  })

  it('follows a redirect on the same host within the documentation', async () => {
    const { calls, fetchImpl } = net(redirect('/docs/en/models/model-deprecations.md'), page())
    expect(await fetchArticleModelIds(10_000, fetchImpl)).toContain('claude-opus-5-6')
    expect(calls.map((c) => c.url)).toEqual([MODEL_ARTICLE_URL, 'https://platform.claude.com/docs/en/models/model-deprecations.md'])
  })

  it('a redirect to another host, with a sign-in part, out of the documentation, or without end is not followed: could not be read', async () => {
    for (const to of ['https://example.com/docs/model-deprecations.md', 'http://platform.claude.com/docs/x.md', 'https://user:pass@platform.claude.com/docs/x.md', 'https://platform.claude.com/login']) {
      const { calls, fetchImpl } = net(redirect(to), page())
      expect(await fetchArticleModelIds(10_000, fetchImpl), to).toBeNull()
      expect(calls.map((c) => c.url), to).toEqual([MODEL_ARTICLE_URL])
    }
    const loop = net(redirect('/docs/en/again.md'))
    expect(await fetchArticleModelIds(10_000, loop.fetchImpl)).toBeNull()
    expect(loop.calls.length).toBeLessThanOrEqual(4)
  })

  it('a reply over the size limit, any answer but 200, and no answer in time are could not be read', async () => {
    expect(MODEL_ARTICLE_MAX_BYTES).toBe(256 * 1024)
    const big = PAGE + ' '.repeat(MODEL_ARTICLE_MAX_BYTES)
    expect(await fetchArticleModelIds(10_000, net(page(big)).fetchImpl)).toBeNull()
    expect(await fetchArticleModelIds(10_000, net(page(PAGE, { 'content-length': String(MODEL_ARTICLE_MAX_BYTES + 1) })).fetchImpl)).toBeNull()
    for (const status of [204, 403, 404, 503]) {
      expect(await fetchArticleModelIds(10_000, net(() => new Response(null, { status })).fetchImpl), String(status)).toBeNull()
    }
    expect(await fetchArticleModelIds(30, () => new Promise<Response>(() => {}))).toBeNull()
    expect(await fetchArticleModelIds(10_000, async () => { throw new TypeError('fetch failed') })).toBeNull()
  })

  it('a page with fewer models than a read needs is could not be read, and the log carries the count, not the page', async () => {
    vi.mocked(logInfo).mockClear()
    const two = '| API model name | Current state |\n| :-- | :-- |\n| claude-opus-9 | Active |\n| claude-sonnet-9 | Active |\n'
    expect(await fetchArticleModelIds(10_000, net(page(two)).fetchImpl)).toBeNull()
    const said = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).join('\n')
    expect(said).toContain('could not be read')
    expect(said).toContain('2 model ids')
    expect(said).not.toContain('claude-opus-9')
  })
})

// --- the check, through the service ---------------------------------------------

const PREFIX = 'ccc-sentinel-list-'
let dir = ''
let served: () => Response | Promise<Response>
const asked: string[] = []

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  served = page()
  asked.length = 0
  vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return served() })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  ;(await import('../../../src/main/providers/core'))._resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this suite's own state folder, by its prefix and parent.
  if (path.basename(dir).startsWith(PREFIX) && path.dirname(dir) === os.tmpdir()) fs.rmSync(dir, { recursive: true, force: true })
})

async function sentinel(findings: unknown[] = []) {
  fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: null, analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings }))
  const { _initRegistryForTest } = await import('../../../src/main/model-registry-service')
  _initRegistryForTest(dir)
  const core = await import('../../../src/main/providers/core')
  core._resetProviderRegistryForTest()
  core.registerProviderPackage((await import('../../../src/main/providers/claude')).createClaudePackage({ review: {} as never }))
  const mod = await import('../../../src/main/sentinel/index')
  mod.initSentinel(dir)
  return mod
}
type Sentinel = Awaited<ReturnType<typeof sentinel>>
const snap = (s: Sentinel) => s.getSentinelState()!.snapshot()
const openIds = (s: Sentinel) => snap(s).findings.filter((f) => f.status === 'open').map((f) => f.id)
const record = (s: Sentinel) => snap(s).harnesses!.claude!
const report = (s: Sentinel) => formatSentinelReportText(snap(s), ['claude'])

describe('the Claude model check reads the page and says so when it cannot (#844)', () => {
  it('a new id on the page is said, as a model the app does not offer yet', async () => {
    served = page(withRow('claude-opus-6'))
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(asked).toEqual([MODEL_ARTICLE_URL])
    expect(openIds(s)).toEqual(['models:missing:claude-opus-6'])
    expect(record(s)).toMatchObject({ modelsFound: 16, modelsKnown: 15 })
    expect(record(s).modelsUnread).toBeFalsy()
  })

  it('the page as it is today raises nothing, and the check counts what it lists', async () => {
    const s = await sentinel()
    await s.sentinelStartupCheck()
    expect(openIds(s)).toEqual([])
    expect(record(s)).toMatchObject({ modelsFound: 15, modelsKnown: 15 })
    expect(report(s)).toContain('Models 15 found, 15 known: covered')
  })

  const UNREADABLE: Array<[string, () => Response | Promise<Response>]> = [
    ['a page with no ids (the article read before)', page(OLD_ARTICLE)],
    ['a page whose table changed shape', page(CHANGED_SHAPE)],
    ['no network', async () => { throw new TypeError('fetch failed') }],
  ]
  for (const [what, answer] of UNREADABLE) {
    it(`${what}: could not be read, on Sentinel's own line and in the log, and nothing is raised`, async () => {
      vi.mocked(logInfo).mockClear()
      served = answer
      const s = await sentinel()
      await s.sentinelStartupCheck()
      expect(openIds(s)).toEqual([])
      expect(record(s)).toMatchObject({ modelsFound: null, modelsKnown: null, modelsUnread: true })
      expect(report(s)).toContain('Models: could not be read')
      expect(report(s)).not.toContain('covered')
      expect(vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).join('\n')).toContain('could not be read')
      // The next read that works says what it lists again.
      served = page()
      await s.sentinelRerun('claude')
      expect(record(s).modelsUnread).toBeFalsy()
      expect(record(s)).toMatchObject({ modelsFound: 15, modelsKnown: 15 })
    })
  }

  // The notice about the age of the list shipped with a build (from 7 January
  // 2027 on the builds that raise it) is closed at the first start of one
  // that does not, before any read.
  const old = (id: string, status: string) => ({ id, kind: 'info', severity: 'info', title: 'The published model list has not been re-checked in a while', evidence: 'x', status, createdAt: 1 })

  it('a notice an earlier build raised about the list\'s age is closed at start', async () => {
    const s = await sentinel([old('models:fixture-stale:2026-10-08', 'open'), old('models:codex-list-stale:2026-10-12', 'open'), old('models:fixture-stale:2026-01-01', 'muted')])
    expect(openIds(s)).toEqual([])
    expect(snap(s).findings.map((f) => `${f.id}=${f.status}`)).toEqual(['models:fixture-stale:2026-01-01=muted'])
  })

  // A muted one is kept at start. Unmuted, it is open again, and a completed
  // check closes it as a start does.
  it('a muted one the user unmutes is closed by the next completed check, a Re-run included', async () => {
    const ids = ['models:fixture-stale:2026-01-01', 'models:codex-list-stale:2026-09-29']
    const s = await sentinel(ids.map((id) => old(id, 'muted')))
    for (const id of ids) s.sentinelSetStatus(id, 'open')
    expect(openIds(s)).toEqual(ids)
    await s.sentinelRerun('claude')
    expect(snap(s).findings).toEqual([])
  })
})
