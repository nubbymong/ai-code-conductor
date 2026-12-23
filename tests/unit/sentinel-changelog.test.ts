import { describe, it, expect, vi, afterEach } from 'vitest'
import { sliceChangelog, fetchChangelog, CHANGELOG_DEADLINE_MS, CHANGELOG_MAX_BYTES } from '../../src/main/sentinel/sentinel-changelog'
import { logInfo } from '../../src/main/debug-logger'

const md = `# Changelog\n\n## 2.1.0\n- Hooks now require matcher-wrapped arrays\n\n## 2.0.14\n- Fix foo\n\n## 2.0.13\n- Old entry\n`

describe('sliceChangelog', () => {
  it('returns entries newer than lastSeen up to and including current', () => {
    const s = sliceChangelog(md, '2.0.13', '2.1.0')
    expect(s).toContain('## 2.1.0'); expect(s).toContain('## 2.0.14'); expect(s).not.toContain('Old entry')
  })
  it('unknown versions -> whole changelog head, capped', () => {
    expect(sliceChangelog(md, '9.9.9', '9.9.10').length).toBeGreaterThan(0)
  })
  it('versions with v prefix in headings are handled', () => {
    const md2 = '## v2.1.0\n- New\n\n## v2.0.13\n- Old\n'
    const s = sliceChangelog(md2, '2.0.13', '2.1.0')
    expect(s).toContain('v2.1.0'); expect(s).not.toContain('Old')
  })
})

// #844: the changelog is read through the one reader for the pages of
// Anthropic that Sentinel reads (public-text-read.ts), here with a stand-in
// for fetch: each answer in turn (the last repeats), every ask recorded. No
// network, and no other way out either.
vi.mock('https', () => ({ request: () => { throw new Error('the changelog is not read this way') } }))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

type Init = Parameters<Parameters<typeof fetchChangelog>[1] & object>[1]
function net(...answers: Array<() => Response | Promise<Response>>) {
  const calls: Array<{ url: string; init: Init }> = []
  vi.stubGlobal('fetch', async (url: string, init: Init) => {
    calls.push({ url, init })
    return answers[Math.min(calls.length, answers.length) - 1]()
  })
  return calls
}
const reply = (body: string, headers: Record<string, string> = {}) => () => new Response(body, { status: 200, headers })
const said = () => vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).join('\n')
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.mocked(logInfo).mockClear()
})

describe('fetchChangelog: only the changelog itself, within a deadline (PR 4, the Sentinel chase)', () => {
  it('200: the changelog text, from the one place it is read, with no credentials [host]', async () => {
    const calls = net(reply(md))
    expect(await fetchChangelog()).toBe(md)
    expect(calls.map((c) => c.url)).toEqual(['https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md'])
    expect(calls[0].init).toMatchObject({ redirect: 'manual', credentials: 'omit' })
    expect(calls[0].init.headers['user-agent']).toBe('ai-code-conductor-sentinel')
  })

  it('any other answer (a proxy refusing, a limit, a server error, a redirect elsewhere) is "could not be read", never notes to analyse [host]', async () => {
    for (const status of [301, 403, 404, 407, 429, 500, 503]) {
      net(() => new Response('<html><body>Access denied by proxy</body></html>', { status }))
      expect(await fetchChangelog(), String(status)).toBeNull()
      expect(said()).toContain(`changelog could not be read: ${status < 400 ? 'a redirect with no address' : `HTTP ${status}`}`)
    }
    for (const to of ['https://example.com/anthropics/claude-code/main/CHANGELOG.md', '/someone-else/claude-code/main/CHANGELOG.md']) {
      const calls = net(() => new Response(null, { status: 302, headers: { location: to } }), reply(md))
      expect(await fetchChangelog(), to).toBeNull()
      expect(calls, to).toHaveLength(1)
    }
    expect(said()).not.toContain('Access denied')
  })

  it('any other answer closes its connection at once; its body is not read on with no deadline [host]', async () => {
    let closed = 0
    net(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('<html><body>Proxy authentication required</body></html>')) },
      cancel() { closed++ },
    }), { status: 407 }))
    expect(await fetchChangelog()).toBeNull()
    expect(closed).toBe(1)
  })

  it('the file as it is today fits several times over [host]', async () => {
    const grown = 'x'.repeat(4 * 1024 * 1024)
    net(reply(grown))
    expect(await fetchChangelog()).toBe(grown)
    expect(CHANGELOG_MAX_BYTES).toBe(8 * 1024 * 1024)
    net(reply(md, { 'content-length': String(CHANGELOG_MAX_BYTES + 1) }))
    expect(await fetchChangelog()).toBeNull()
  })

  it('a reply that keeps trickling in is given up at the deadline, not waited on forever [host]', async () => {
    vi.useFakeTimers()
    let timer: ReturnType<typeof setInterval> | undefined
    net(() => new Response(new ReadableStream({
      start(c) { timer = setInterval(() => c.enqueue(new TextEncoder().encode('- one more line\n')), 5000) },
      cancel() { clearInterval(timer) },
    }), { status: 200 }))
    const p = fetchChangelog()
    await vi.advanceTimersByTimeAsync(CHANGELOG_DEADLINE_MS + 1)
    expect(await Promise.race([p, Promise.resolve('still waiting')])).toBeNull()
    expect(CHANGELOG_DEADLINE_MS).toBeLessThanOrEqual(30_000)
    clearInterval(timer)
  })

  it('no network: null [host]', async () => {
    net(async () => { throw new TypeError('fetch failed') })
    expect(await fetchChangelog()).toBeNull()
  })

  it('a 200 reply cut off before its end is "could not be read", never part of the text [host]', async () => {
    net(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('## 2.1.0\n- Hooks now req')) },
      pull(c) { c.error(new TypeError('terminated')) },
    }), { status: 200 }))
    expect(await fetchChangelog()).toBeNull()
  })
})

// 2.1.3-beta.42 (#845): a cut of the versions in range keeps the lines further down that say a deprecation.
describe('sliceChangelog: a cut keeps the deprecation lines of the versions in range (#845)', () => {
  const LINE = '- The --old-switch option is deprecated and still works.'
  const filled = (chars: number) => { const l = '- A change of this release, written by hand for this test.\n'; return l.repeat(Math.ceil(chars / l.length)).slice(0, chars) }
  const long = `# Changelog\n\n## 2.2.0\n${filled(25_000)}\n## 2.1.9\n${LINE}\n`

  it('a first version of 25,000 characters and an older one in range: the older line is in the slice', () => {
    const s = sliceChangelog(long, '2.1.8', '2.2.0')
    expect(s.startsWith('## 2.2.0\n- A change')).toBe(true)
    expect(s.endsWith(`\n${LINE}`)).toBe(true)
    expect(s.length).toBeLessThanOrEqual(20_000 + 6_020)
    // Short versions are as before.
    expect(sliceChangelog(md, '2.0.13', '2.1.0')).toBe('## 2.1.0\n- Hooks now require matcher-wrapped arrays\n\n\n## 2.0.14\n- Fix foo\n\n')
  })

  it('a line end that is not near the cut is not gone back to: one very long line keeps its start, and what is left of it is not kept as a line', () => {
    // Going back to the heading would send "## 2.2.0" and nothing of what the release says.
    const line = `Removed the --sandbox flag. ${'and more '.repeat(2700)}It was deprecated.`
    const s = sliceChangelog(`# Changelog\n\n## 2.2.0\n${line}\n## 2.1.9\n${LINE}\n`, '2.1.8', '2.2.0')
    expect(s.startsWith('## 2.2.0\nRemoved the --sandbox flag. and more ')).toBe(true)
    expect(s).toBe(`${`## 2.2.0\n${line}`.slice(0, 20_000)}\n${LINE}`)
  })

  it('with the bounds not known the slice is the head of the file as before: a newer release\'s line is not told as this one\'s', () => {
    const s = sliceChangelog(long, '9.9.9', '9.9.10')
    expect(s).toBe(`## 2.2.0\n${filled(25_000)}\n`.slice(0, 20_000))
    expect(s).not.toContain(LINE)
  })
})
