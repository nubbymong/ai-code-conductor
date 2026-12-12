// The updater is made ready for the repository's next rename
// (nubbymong/ai-code-conductor to nubbymong/ai-dev-conductor) before it
// happens (2.1.3-beta.36, lane RNU). Installed builds must follow the
// repository across the rename, so this build:
//
//   - knows three names: the first (claude-command-center), the current
//     (ai-code-conductor) and the next (ai-dev-conductor); all three stay
//     allowed as the GitHubRepo setting, and with none saved it reads the
//     current one, so a first check needs no redirect;
//   - adopts the next name at start only when GitHub answers it with THIS
//     repository's id (1154156419), so a placeholder of that name can never
//     capture updates; the probe never follows a redirect;
//   - follows GitHub's rename redirect on a release fetch, one hop, only to
//     https://api.github.com/repositories/1154156419/<the same path and query>,
//     and runs the start-up probe once more after it has followed one;
//   - accepts the next installer names and, when a release holds two, takes
//     the newest name;
//   - never says Up to date for a check that could not ask GitHub: such a
//     check fails with a reason (UpdateCheckFailedError).
//
// Nothing here reaches the real registry, the network or gh: the registry
// module, https and child_process are replaced, and gh is started by name.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

type Answer = { status: number; body?: unknown; headers?: Record<string, string> }

const h = vi.hoisted(() => ({
  setting: null as string | null,
  writes: [] as Array<[string, string]>,
  requests: [] as Array<{ url: string; auth: string | null }>,
  destroyed: [] as string[],
  answer: (_url: string, _auth: string | null): Answer | Error => new Error('connect EACCES'),
  ghToken: null as string | null,
  ghList: null as string | null,
  ghView: new Map<string, string>(),
  logs: [] as string[],
}))

vi.mock('../../../src/main/registry', () => ({
  readRegistry: (name: string) => (name === 'GitHubRepo' ? h.setting : null),
  writeRegistry: (name: string, value: string) => { h.writes.push([name, value]); return true },
}))

vi.mock('https', async () => {
  const { EventEmitter } = await import('node:events')
  const get = (url: string, opts: { headers?: Record<string, string> } | undefined, cb?: (res: unknown) => void): unknown => {
    const u = String(url)
    const auth = opts?.headers?.Authorization ?? null
    h.requests.push({ url: u, auth })
    const req = new EventEmitter() as InstanceType<typeof EventEmitter> & { destroy: (e?: Error) => void }
    req.destroy = (e?: Error) => { if (e) queueMicrotask(() => req.emit('error', e)) }
    const a = h.answer(u, auth)
    queueMicrotask(() => {
      if (a instanceof Error) { req.emit('error', a); return }
      const res = new EventEmitter() as InstanceType<typeof EventEmitter> & {
        statusCode: number; headers: Record<string, string>; destroy: () => void; resume: () => void
      }
      let destroyed = false
      res.statusCode = a.status
      res.headers = a.headers ?? {}
      res.destroy = () => { destroyed = true; h.destroyed.push(u) }
      res.resume = () => {}
      cb?.(res)
      // A destroyed response delivers nothing more.
      if (destroyed) return
      if (a.body !== undefined) res.emit('data', Buffer.from(JSON.stringify(a.body)))
      res.emit('end')
    })
    return req
  }
  return { default: { get }, get }
})

vi.mock('child_process', () => {
  const execFile = (_file: string, args: string[], _opts: unknown, cb?: (e: unknown, out?: unknown) => void): unknown => {
    const answer = (stdout: string | null | undefined): void => {
      if (stdout === null || stdout === undefined) cb?.(new Error('gh: command not found'))
      else cb?.(null, { stdout, stderr: '' })
    }
    if (args[0] === 'auth') answer(h.ghToken)
    else if (args[0] === 'release' && args[1] === 'list') answer(h.ghList)
    else if (args[0] === 'release' && args[1] === 'view') answer(h.ghView.get(args[2]) ?? null)
    else answer(null)
    return { pid: 1 }
  }
  return { execFile, default: { execFile } }
})
vi.mock('../../../src/main/github/gh-program', () => ({
  ghStartCommand: async (args: readonly string[]) => ({ file: 'gh', args: [...args], windowsVerbatimArguments: false }),
}))
vi.mock('electron', () => ({ app: { getVersion: () => '2.1.3-beta.35', getPath: () => '/mock/userData' } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({ updateChannel: 'beta' }) }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => '/mock/dataDir' }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: unknown) => { h.logs.push(String(m)) },
  logError: (m: unknown) => { h.logs.push(String(m)) },
  logWarn: () => {},
  logDebug: () => {},
}))

const ORIGINAL = 'nubbymong/claude-command-center'
const PREVIOUS = 'nubbymong/ai-code-conductor'
const NEW = 'nubbymong/ai-dev-conductor'
const ID = 1154156419
const API = 'https://api.github.com'
const releasesUrl = (slug: string): string => `${API}/repos/${slug}/releases?per_page=100`
const PINNED = `${API}/repositories/${ID}/releases?per_page=100`
const repoUrl = (slug: string): string => `${API}/repos/${slug}`

function rel(tag: string, names: string[]) {
  return {
    tag_name: tag,
    draft: false,
    prerelease: tag.includes('-'),
    assets: names.map((name) => ({ name, browser_download_url: `https://github.com/${PREVIOUS}/releases/download/${tag}/${name}` })),
  }
}
const OFFER = rel('v9.9.9', ['AI-Code-Conductor-9.9.9.exe'])

const proc = process as unknown as { getSystemVersion?: () => string }
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const realGetSystemVersion = proc.getSystemVersion

/** The updater, loaded fresh as on `platform` (the installer extension is read at load). */
async function load(platform: NodeJS.Platform = 'win32', macos = '15.0') {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  proc.getSystemVersion = () => macos
  vi.resetModules()
  return import('../../../src/main/github-update')
}

/** Lets a check's fire-and-forget work (the re-probe) finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
}

const urls = (): string[] => h.requests.map((r) => r.url)

beforeEach(() => {
  h.setting = null
  h.writes.length = 0
  h.requests.length = 0
  h.destroyed.length = 0
  h.answer = () => new Error('connect EACCES')
  h.ghToken = null
  h.ghList = null
  h.ghView = new Map()
  h.logs.length = 0
})
afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
  else delete proc.getSystemVersion
})

describe('the names the updater knows', () => {
  it('pins this repository\'s id, the current name and the next name', async () => {
    const u = await load()
    expect(u.REPO_ID).toBe(1154156419)
    expect(u.PREVIOUS_REPO).toBe(PREVIOUS)
    expect(u.RENAMED_REPO).toBe(NEW)
  })

  it.each([ORIGINAL, PREVIOUS, NEW])('the old names stay allowed: a GitHubRepo setting of %s is used', async (slug) => {
    h.setting = slug
    const u = await load()
    expect(u.activeRepo()).toBe(slug)
    expect(h.logs.filter((l) => l.includes('Ignoring GitHubRepo'))).toEqual([])
  })

  it('no setting: the current name, so a check before the start-up probe answers needs no redirect', async () => {
    const u = await load()
    expect(u.activeRepo()).toBe(PREVIOUS)
  })

  it.each(['someorg/ai-dev-conductor', 'nubbymong/AI-Dev-Conductor', 'nubbymong/ai-dev-conductor/', 'not a slug'])('a setting of %s is still ignored, logged, and the current name used', async (value) => {
    h.setting = value
    const u = await load()
    expect(u.activeRepo()).toBe(PREVIOUS)
    expect(h.logs.some((l) => l.includes('Ignoring GitHubRepo') && l.includes(JSON.stringify(value)))).toBe(true)
  })
})

describe('the start-up probe adopts the next name only when GitHub answers it with this repository\'s id', () => {
  /** Every repository answers as live by the old rule (a release list with a
   *  tag the updater understands), and as a repository with `id`. */
  const everyRepoLive = (id: unknown) => (url: string): Answer => {
    const p = new URL(url).pathname
    if (/^\/repos\/[^/]+\/[^/]+\/releases$/.test(p)) return { status: 200, body: [{ tag_name: 'v9.9.9' }] }
    if (/^\/repos\/[^/]+\/[^/]+$/.test(p)) return { status: 200, body: id === 'LIST' ? [{ id: ID }] : { id, full_name: p.slice('/repos/'.length) } }
    return { status: 404 }
  }

  it('a live repository of the new name with a different id is NOT adopted, and nothing is saved', async () => {
    h.answer = everyRepoLive(999)
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(PREVIOUS)
    expect(h.writes).toEqual([])
    expect(u.activeRepo()).toBe(PREVIOUS)
  })

  it.each([
    ['the id as text', String(ID)],
    ['no id', undefined],
    ['a list, not a repository', 'LIST'],
  ])('an answer with %s is not this repository: not adopted', async (_label, id) => {
    h.answer = everyRepoLive(id)
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(PREVIOUS)
    expect(h.writes).toEqual([])
  })

  it('the new name answering with this repository\'s id is adopted, saved and used at once, from one request', async () => {
    h.answer = everyRepoLive(ID)
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(NEW)
    expect(h.writes).toEqual([['GitHubRepo', NEW]])
    expect(u.activeRepo()).toBe(NEW)
    expect(urls()).toEqual([repoUrl(NEW)])
  })

  it.each([ORIGINAL, PREVIOUS])('a saved older name (%s) no longer stops the probe: the new name is adopted over it', async (slug) => {
    h.setting = slug
    h.answer = everyRepoLive(ID)
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(NEW)
    expect(h.writes).toEqual([['GitHubRepo', NEW]])
  })

  it.each([ORIGINAL, PREVIOUS])('a saved older name (%s) is kept while the new name is not live', async (slug) => {
    h.setting = slug
    h.answer = () => ({ status: 404 })
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(slug)
    expect(h.writes).toEqual([])
    expect(u.activeRepo()).toBe(slug)
  })

  it('a saved new name wins and nothing is probed', async () => {
    h.setting = NEW
    h.answer = everyRepoLive(999)
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(NEW)
    expect(urls()).toEqual([])
    expect(h.writes).toEqual([])
  })

  it('the probe never follows a redirect: the new name answering 301 to this repository\'s id is not live, and the 3xx is destroyed', async () => {
    h.answer = (url) => (url === repoUrl(NEW)
      ? { status: 301, headers: { location: `${API}/repositories/${ID}` } }
      : { status: 200, body: { id: ID } })
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(PREVIOUS)
    expect(urls()).toEqual([repoUrl(NEW)])
    expect(h.destroyed).toEqual([repoUrl(NEW)])
    expect(h.writes).toEqual([])
  })

  it('a probe error leaves the app on the current name', async () => {
    h.answer = () => new Error('getaddrinfo ENOTFOUND api.github.com')
    const u = await load()
    expect(await u.adoptRenamedRepoIfLive()).toBe(PREVIOUS)
    expect(h.writes).toEqual([])
  })
})

describe('a release fetch follows GitHub\'s rename redirect, pinned to this repository\'s id, one hop', () => {
  it('a saved old name answering 301 to /repositories/<id>/releases is followed, and the release read there is offered', async () => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL)
      ? { status: 301, headers: { location: PINNED } }
      : url === PINNED ? { status: 200, body: [OFFER] } : { status: 404 })
    const u = await load('win32')
    const got = await u.checkGitHubRelease()
    expect(got?.tagName).toBe('v9.9.9')
    expect(got?.installerName).toBe('AI-Code-Conductor-9.9.9.exe')
    expect(urls().slice(0, 2)).toEqual([releasesUrl(ORIGINAL), PINNED])
    // The redirect response is destroyed, not drained.
    expect(h.destroyed).toContain(releasesUrl(ORIGINAL))
  })

  it.each([301, 302, 307, 308])('status %i is followed', async (status) => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL) ? { status, headers: { location: PINNED } } : url === PINNED ? { status: 200, body: [OFFER] } : { status: 404 })
    const u = await load('win32')
    expect((await u.checkGitHubRelease())?.tagName).toBe('v9.9.9')
  })

  it('after a followed redirect the start-up probe runs once more, and a live new name is used from then on', async () => {
    h.setting = ORIGINAL
    h.answer = (url) => {
      if (url === releasesUrl(ORIGINAL)) return { status: 301, headers: { location: PINNED } }
      if (url === PINNED || url === releasesUrl(NEW)) return { status: 200, body: [OFFER] }
      if (url === repoUrl(NEW)) return { status: 200, body: { id: ID } }
      return { status: 404 }
    }
    const u = await load('win32')
    await u.checkGitHubRelease()
    await settle()
    expect(h.writes).toEqual([['GitHubRepo', NEW]])
    expect(u.activeRepo()).toBe(NEW)
    h.requests.length = 0
    expect((await u.checkGitHubRelease())?.tagName).toBe('v9.9.9')
    expect(urls()).toEqual([releasesUrl(NEW)])
  })

  it('the re-probe runs once in a session, not after every followed redirect', async () => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL)
      ? { status: 301, headers: { location: PINNED } }
      : url === PINNED ? { status: 200, body: [OFFER] } : { status: 404 })
    const u = await load('win32')
    await u.checkGitHubRelease()
    await settle()
    await u.checkGitHubRelease()
    await settle()
    expect(urls().filter((x) => x === repoUrl(NEW))).toHaveLength(1)
    expect(u.activeRepo()).toBe(ORIGINAL)
  })

  // Each would find an offer if followed: every URL but the first answers a release list.
  it.each([
    ['another host', `https://evil.example/repositories/${ID}/releases?per_page=100`],
    ['a host that starts like GitHub\'s', `https://api.github.com.evil.example/repositories/${ID}/releases?per_page=100`],
    ['a trailing dot on the host', `https://api.github.com./repositories/${ID}/releases?per_page=100`],
    ['user info before another host', `https://api.github.com@evil.example/repositories/${ID}/releases?per_page=100`],
    ['a protocol-relative address', `//evil.example/repositories/${ID}/releases?per_page=100`],
    ['an IP address', `https://140.82.112.6/repositories/${ID}/releases?per_page=100`],
    ['an IPv6 address', `https://[::1]/repositories/${ID}/releases?per_page=100`],
    ['a port', `https://api.github.com:8443/repositories/${ID}/releases?per_page=100`],
    ['a user name', `https://user@api.github.com/repositories/${ID}/releases?per_page=100`],
    ['a user name and password', `https://user:pw@api.github.com/repositories/${ID}/releases?per_page=100`],
    ['another id', `${API}/repositories/999/releases?per_page=100`],
    ['http', `http://api.github.com/repositories/${ID}/releases?per_page=100`],
    ['an encoded slash', `${API}/repositories/${ID}%2Freleases?per_page=100`],
    ['a double-encoded slash', `${API}/repositories/${ID}%252Freleases?per_page=100`],
    ['a ; parameter', `${API}/repositories/${ID};x/releases?per_page=100`],
    ['a trailing slash', `${API}/repositories/${ID}/releases/?per_page=100`],
    ['an extra path part', `${API}/repositories/${ID}/releases/latest?per_page=100`],
    ['dot segments that leave the id', `${API}/repositories/${ID}/../999/releases?per_page=100`],
    ['another query', `${API}/repositories/${ID}/releases?per_page=1`],
    ['no query', `${API}/repositories/${ID}/releases`],
    ['a fragment', `${API}/repositories/${ID}/releases?per_page=100#x`],
    ['the path under another name (GitHub changing its redirect form)', releasesUrl(NEW)],
    ['a file address', `file:///repositories/${ID}/releases`],
    ['an empty Location', ''],
  ])('a redirect to %s is not followed: one request, and the check fails as moved, not Up to date', async (_label, location) => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL) ? { status: 301, headers: { location } } : { status: 200, body: [OFFER] })
    const u = await load('win32')
    await expect(u.checkGitHubRelease()).rejects.toMatchObject({ name: 'UpdateCheckFailedError', reason: 'moved' })
    expect(urls()).toEqual([releasesUrl(ORIGINAL)])
    expect(h.logs.some((l) => l.includes('Up to date'))).toBe(false)
  })

  it.each([300, 303, 304, 305, 306])('status %i is not followed, even to the pinned address', async (status) => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL) ? { status, headers: { location: PINNED } } : { status: 200, body: [OFFER] })
    const u = await load('win32')
    await expect(u.checkGitHubRelease()).rejects.toMatchObject({ reason: 'moved' })
    expect(urls()).toEqual([releasesUrl(ORIGINAL)])
  })

  it('a second redirect is never followed: two requests, both 3xx destroyed, and the check fails as moved', async () => {
    h.setting = ORIGINAL
    h.answer = (url) => (url === releasesUrl(ORIGINAL) || url === PINNED
      ? { status: 301, headers: { location: PINNED } }
      : { status: 200, body: [OFFER] })
    const u = await load('win32')
    await expect(u.checkGitHubRelease()).rejects.toMatchObject({ reason: 'moved' })
    expect(urls()).toEqual([releasesUrl(ORIGINAL), PINNED])
    expect(h.destroyed).toEqual([releasesUrl(ORIGINAL), PINNED])
  })

  it('the token of the authenticated leg goes only to api.github.com, on the asked path and the pinned one', async () => {
    h.setting = ORIGINAL
    h.ghToken = 'gho_not_a_real_token'
    h.answer = (url, auth) => {
      // Without a token: a redirect it must not follow. With one: GitHub's own.
      if (url === releasesUrl(ORIGINAL)) return { status: 301, headers: { location: auth ? PINNED : `https://evil.example/repositories/${ID}/releases?per_page=100` } }
      if (url === PINNED) return { status: 200, body: [OFFER] }
      return { status: 404 }
    }
    const u = await load('win32')
    expect((await u.checkGitHubRelease())?.tagName).toBe('v9.9.9')
    const withToken = h.requests.filter((r) => r.auth !== null)
    expect(withToken.map((r) => r.url)).toEqual([releasesUrl(ORIGINAL), PINNED])
    for (const r of withToken) expect(new URL(r.url).host).toBe('api.github.com')
    expect(urls().some((x) => x.includes('evil.example'))).toBe(false)
  })

  it('the token never follows a redirect to another host', async () => {
    h.setting = ORIGINAL
    h.ghToken = 'gho_not_a_real_token'
    h.answer = (url) => (url === releasesUrl(ORIGINAL)
      ? { status: 301, headers: { location: `https://evil.example/repositories/${ID}/releases?per_page=100` } }
      : { status: 200, body: [OFFER] })
    const u = await load('win32')
    await expect(u.checkGitHubRelease()).rejects.toMatchObject({ reason: 'moved' })
    expect(urls()).toEqual([releasesUrl(ORIGINAL), releasesUrl(ORIGINAL)])
  })
})

describe('pinnedRenameRedirect: the one rule for where a release fetch may follow', () => {
  const REQ = releasesUrl(ORIGINAL)
  it.each([
    ['the exact address', PINNED, PINNED],
    ['a path relative to the request', `/repositories/${ID}/releases?per_page=100`, PINNED],
    ['the host in capitals (the same host)', `https://API.GITHUB.COM/repositories/${ID}/releases?per_page=100`, PINNED],
    ['the default port spelled out (the same address)', `https://api.github.com:443/repositories/${ID}/releases?per_page=100`, PINNED],
  ])('accepts %s', async (_label, location, want) => {
    const u = await load()
    expect(u.pinnedRenameRedirect(REQ, 301, location)).toBe(want)
  })

  it.each([
    ['no Location', 301, undefined],
    ['a Location that is not text', 301, ['a', 'b']],
    ['a 200', 200, PINNED],
    ['a 404', 404, PINNED],
  ])('refuses %s', async (_label, status, location) => {
    const u = await load()
    expect(u.pinnedRenameRedirect(REQ, status as number, location)).toBeNull()
  })

  it.each([
    ['a request to another host', `https://evil.example/repos/${ORIGINAL}/releases?per_page=100`],
    ['a request for a repository the updater does not read', releasesUrl('someorg/fork')],
    ['a request that is already by id', PINNED],
    ['a request over http', `http://api.github.com/repos/${ORIGINAL}/releases?per_page=100`],
  ])('refuses to follow from %s', async (_label, requestUrl) => {
    const u = await load()
    expect(u.pinnedRenameRedirect(requestUrl, 301, PINNED)).toBeNull()
  })

  it('keeps the request\'s own path and query after the repository', async () => {
    const u = await load()
    expect(u.pinnedRenameRedirect(`${API}/repos/${PREVIOUS}/releases?per_page=30`, 301, `${API}/repositories/${ID}/releases?per_page=30`))
      .toBe(`${API}/repositories/${ID}/releases?per_page=30`)
    expect(u.pinnedRenameRedirect(`${API}/repos/${PREVIOUS}/releases?per_page=30`, 301, PINNED)).toBeNull()
  })
})

describe('installer names: the next names are accepted, and the newest name wins when a release holds two', () => {
  it.each([
    ['win32', ['AI-Code-Conductor-9.9.9.exe', 'AI-Dev-Conductor-9.9.9.exe'], 'AI-Dev-Conductor-9.9.9.exe'],
    ['win32', ['AI-Dev-Conductor-9.9.9.exe', 'AI-Code-Conductor-9.9.9.exe'], 'AI-Dev-Conductor-9.9.9.exe'],
    ['win32', ['ClaudeCommandCenter-9.9.9.exe', 'AI-Code-Conductor-9.9.9.exe'], 'AI-Code-Conductor-9.9.9.exe'],
    ['win32', ['AI-Dev-Conductor-9.9.9.exe'], 'AI-Dev-Conductor-9.9.9.exe'],
    ['linux', ['AI-Code-Conductor-9.9.9-linux-x86_64.AppImage', 'AI-Dev-Conductor-9.9.9-linux-x86_64.AppImage'], 'AI-Dev-Conductor-9.9.9-linux-x86_64.AppImage'],
    ['darwin', ['AICodeConductor-9.9.9-macos13.dmg', 'AIDevConductor-9.9.9-macos13.dmg'], 'AIDevConductor-9.9.9-macos13.dmg'],
    ['darwin', ['AIDevConductor-9.9.9-macos13.dmg', 'AICodeConductor-9.9.9-macos13.dmg'], 'AIDevConductor-9.9.9-macos13.dmg'],
  ] as const)('on %s, a release holding %j offers %s', async (platform, names, want) => {
    h.answer = () => ({ status: 200, body: [rel('v9.9.9', [...names])] })
    const u = await load(platform)
    expect((await u.checkGitHubRelease())?.installerName).toBe(want)
  })

  it('on a Mac the macOS a download needs still comes first: the newest name only breaks a tie', async () => {
    const names = ['AIDevConductor-9.9.9-macos14.dmg', 'AICodeConductor-9.9.9-macos13.dmg']
    h.answer = () => ({ status: 200, body: [rel('v9.9.9', names)] })
    expect((await (await load('darwin', '13.6')).checkGitHubRelease())?.installerName).toBe('AICodeConductor-9.9.9-macos13.dmg')
    expect((await (await load('darwin', '15.0')).checkGitHubRelease())?.installerName).toBe('AIDevConductor-9.9.9-macos14.dmg')
  })

  it('macInstallers reads the macOS a download of the next name needs', async () => {
    const u = await load()
    const got = u.macInstallers([{ name: 'AIDevConductor-9.9.9-macos14.dmg' }, { name: 'AIDevConductorX-9.9.9-macos14.dmg' }], 'v9.9.9')
    expect(got.map((d) => [d.asset.name, d.floor])).toEqual([['AIDevConductor-9.9.9-macos14.dmg', 14]])
  })

  it('a name that only starts like the next prefix is not an installer', async () => {
    h.answer = () => ({ status: 200, body: [rel('v9.9.9', ['AI-Dev-ConductorX.exe.txt', 'Setup-AI-Dev-Conductor-9.9.9.exe'])] })
    const u = await load('win32')
    expect(await u.checkGitHubRelease()).toBeNull()
  })
})

describe('a check that could not ask GitHub never reports Up to date', () => {
  it.each([
    ['no network on any leg', 'unreachable', (): Answer | Error => new Error('getaddrinfo ENOTFOUND api.github.com')],
    ['GitHub\'s hourly limit', 'rate-limited', (): Answer | Error => ({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '0' } })],
    ['a 403 that is not the limit, and no gh', 'unreachable', (): Answer | Error => ({ status: 403 })],
    ['a 404, and no gh', 'not-found', (): Answer | Error => ({ status: 404 })],
    ['a 502, and no gh', 'unreachable', (): Answer | Error => ({ status: 502 })],
    ['a redirect it does not follow, and no gh', 'moved', (): Answer | Error => ({ status: 301, headers: { location: 'https://example.com/' } })],
    ['an empty release list', 'empty', (): Answer | Error => ({ status: 200, body: [] })],
  ] as const)('%s: the check fails with reason %s, and the log never says Up to date', async (_label, reason, answer) => {
    h.answer = answer
    const u = await load('win32')
    const err = await u.checkGitHubRelease().then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(u.UpdateCheckFailedError)
    expect(err).toMatchObject({ reason })
    expect(h.logs.some((l) => l.includes('Up to date'))).toBe(false)
  })

  it('the authenticated leg answering an empty list is not Up to date either', async () => {
    h.ghToken = 'gho_not_a_real_token'
    h.answer = (_url, auth) => (auth ? { status: 200, body: [] } : { status: 404 })
    const u = await load('win32')
    await expect(u.checkGitHubRelease()).rejects.toMatchObject({ reason: 'empty' })
  })

  it('a check that really ran and found nothing newer is Up to date (null)', async () => {
    h.answer = () => ({ status: 200, body: [rel('v2.1.3-beta.34', ['AI-Code-Conductor-2.1.3-beta.34.exe'])] })
    const u = await load('win32')
    expect(await u.checkGitHubRelease()).toBeNull()
    expect(h.logs).toContain('[github-update] Up to date (channel: beta)')
  })

  it('the gh leg saying nothing is newer is a check that ran: Up to date', async () => {
    h.answer = () => ({ status: 404 })
    h.ghList = JSON.stringify([{ tagName: 'v2.1.3-beta.34', isPrerelease: true, isDraft: false }])
    const u = await load('win32')
    expect(await u.checkGitHubRelease()).toBeNull()
    expect(h.logs).toContain('[github-update] Up to date (channel: beta)')
  })

  it('the gh leg (gh follows renames itself) still finds an offer when the API answers a redirect the updater does not follow', async () => {
    h.answer = () => ({ status: 301, headers: { location: 'https://example.com/' } })
    h.ghList = JSON.stringify([{ tagName: 'v9.9.9', isPrerelease: false, isDraft: false }])
    h.ghView.set('v9.9.9', JSON.stringify({ tagName: 'v9.9.9', isPrerelease: false, isDraft: false, assets: [{ name: 'AI-Code-Conductor-9.9.9.exe', url: 'https://github.com/x/AI-Code-Conductor-9.9.9.exe', size: 1 }] }))
    const u = await load('win32')
    expect((await u.checkGitHubRelease())?.installerName).toBe('AI-Code-Conductor-9.9.9.exe')
  })

  it('the reason never carries the response: a hostile Location stays out of the error and the log', async () => {
    const location = 'https://evil.example/<script>alert(1)</script>'
    h.answer = () => ({ status: 301, headers: { location } })
    const u = await load('win32')
    const err = await u.checkGitHubRelease().then(() => null, (e: unknown) => e as Error)
    expect(err?.message).not.toContain('evil')
    expect(h.logs.some((l) => l.includes('evil'))).toBe(false)
  })
})
