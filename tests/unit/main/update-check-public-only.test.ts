// 2.1.3-beta.40 (lane FRZ40, PR 3): the update check asks GitHub's public
// address and nothing else. It used to fall back, on a 404, a redirect it does
// not follow, a 403 or a network error, to a token read with `gh auth token`, an
// authenticated request, and `gh release list` / `gh release view`; the
// installer and CHECKSUMS.txt downloads had a `gh release download` leg too.
// Each of those starts a program from a timer, and on 15 Dec 2026 such a start
// held the main process for seconds. They are gone.
//
// What stays, and what changed:
//   - A timeout, a network error or a 5xx is asked ONCE more, 3 s after the
//     first request ended. Worst case 10 s + 3 s + 10 s = 23 s. That holds
//     for a response that starts and does not finish too: ONE deadline of 10 s
//     covers an ask (its followed redirect and its body), a body cut off part
//     way is a network error, and a body that dribbles is cut at the deadline.
//   - A failed check writes no error line from the updater (info lines only;
//     what update:check says is held by update-handlers-check-log.test.ts).
//   - 404, a redirect it does not follow, 403 and the hourly limit are answers,
//     not retried. So is an empty list.
//   - No request carries an Authorization header and no program is started.
//   - The checksum rule is untouched: no manifest, no install.
//
// https is faked (a script of answers, each one timed on a fake clock);
// child_process is replaced by a recorder, so a regression that starts gh fails
// here whether or not this host has it. Nothing reaches the network.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

type Answer = {
  status: number
  headers?: Record<string, string>
  /** JSON, for the release list. */
  body?: unknown
  /** The bytes of a download (CHECKSUMS.txt): piped into the file the updater is writing. */
  text?: string
  /** The answer comes this long after the request (a slow server), not at once. */
  delayMs?: number
  /** The response starts (status, headers, some bytes) and is cut off: no 'end', and the response closes incomplete. */
  cut?: boolean
  /** The response starts and then dribbles a byte a second, for ever. */
  drip?: boolean
}
/** One scripted step per request: an answer, a request that times out, or a network error. */
type Step = Answer | 'timeout' | Error

const h = vi.hoisted(() => ({
  script: [] as unknown[],
  /** Every request, with when it began and, once it ended, when. */
  requests: [] as Array<{ url: string; headers: Record<string, string>; at: number; endedAt: number | null }>,
  /** Every program start, by any route. Must stay empty. */
  started: [] as string[],
  dataDir: '',
}))

vi.mock('https', async () => {
  const { EventEmitter } = await import('node:events')
  const get = (url: string, opts: { headers?: Record<string, string>; timeout?: number } | undefined, cb?: (res: unknown) => void): unknown => {
    const entry = { url: String(url), headers: { ...(opts?.headers ?? {}) }, at: Date.now(), endedAt: null as number | null }
    h.requests.push(entry)
    const req = new EventEmitter() as InstanceType<typeof EventEmitter> & { destroy: (e?: Error) => void }
    req.destroy = (e?: Error) => { if (e) queueMicrotask(() => req.emit('error', e)) }
    const step = (h.script.shift() ?? { status: 500 }) as Step
    if (step === 'timeout') {
      // As the socket does: 'timeout' once the asked time has passed, and the
      // caller destroys the request.
      setTimeout(() => { entry.endedAt = Date.now(); req.emit('timeout') }, opts?.timeout ?? 0)
    } else if (step instanceof Error) {
      queueMicrotask(() => { entry.endedAt = Date.now(); req.emit('error', step) })
    } else {
      const deliver = (): void => {
        entry.endedAt = Date.now()
        const res = new EventEmitter() as InstanceType<typeof EventEmitter> & { statusCode: number; headers: Record<string, string>; complete: boolean; destroy: () => void; resume: () => void; pipe: (s: { end: (b: Buffer) => void }) => unknown }
        let torn = false
        res.statusCode = step.status
        res.headers = step.headers ?? {}
        res.complete = true
        res.destroy = () => { torn = true }
        res.resume = () => {}
        res.pipe = (stream) => {
          setImmediate(() => { const bytes = Buffer.from(step.text ?? ''); res.emit('data', bytes); stream.end(bytes) })
          return stream
        }
        cb?.(res)
        if (step.drip) {
          const dribble = (): void => { if (!torn) { res.emit('data', Buffer.from(' ')); setTimeout(dribble, 1_000) } }
          setTimeout(dribble, 1_000)
          return
        }
        if (step.cut) {
          res.emit('data', Buffer.from('[{"tag_na'))
          res.complete = false
          res.emit('close')
          return
        }
        if (step.body !== undefined) res.emit('data', Buffer.from(JSON.stringify(step.body)))
        res.emit('end')
      }
      if (step.delayMs) setTimeout(deliver, step.delayMs)
      else queueMicrotask(deliver)
    }
    return req
  }
  return { default: { get }, get }
})

function programRecorder(real: typeof import('child_process')): Record<string, unknown> {
  const record = (kind: string) => (file: unknown, ...rest: unknown[]) => {
    h.started.push(`${kind} ${String(file)}`)
    // Were it started, it would answer nothing usable.
    const cb = rest.find((r) => typeof r === 'function') as ((e: unknown) => void) | undefined
    cb?.(new Error('no program starts in this suite'))
    return { pid: 1, on: () => undefined, kill: () => true }
  }
  const mock = {
    ...real,
    execFile: record('execFile'),
    execFileSync: (file: unknown) => { h.started.push(`execFileSync ${String(file)}`); throw new Error('no program starts in this suite') },
    spawn: record('spawn'),
    spawnSync: (file: unknown) => { h.started.push(`spawnSync ${String(file)}`); throw new Error('no program starts in this suite') },
    exec: record('exec'),
  }
  return { ...mock, default: mock }
}
vi.mock('child_process', async (importOriginal) => programRecorder(await importOriginal<typeof import('child_process')>()))
vi.mock('node:child_process', async (importOriginal) => programRecorder(await importOriginal<typeof import('child_process')>()))
// Were the updater to reach for gh, this is the start it would make: the
// recorder above sees it whether or not this host has gh.
vi.mock('../../../src/main/github/gh-program', () => ({
  ghStartCommand: async (args: readonly string[]) => ({ file: 'gh', args: [...args], windowsVerbatimArguments: false }),
}))
vi.mock('electron', () => ({ app: { getVersion: () => '2.1.3-beta.39', getPath: () => h.dataDir } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({ updateChannel: 'beta' }) }))
vi.mock('../../../src/main/registry', () => ({ readRegistry: () => null, writeRegistry: () => true }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => h.dataDir }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn(), logWarn: vi.fn(), logDebug: vi.fn() }))

const { checkGitHubRelease, downloadGitHubRelease, InstallerIntegrityError } = await import('../../../src/main/github-update')
const { logError } = await import('../../../src/main/debug-logger')

/** A release newer than the running build, with an installer for every platform. */
const NEWER = {
  tag_name: 'v2.1.3-beta.40',
  draft: false,
  prerelease: true,
  assets: [
    { name: 'ClaudeCommandCenter-Beta-2.1.3-beta.40.exe', browser_download_url: 'https://github.com/o/r/releases/download/v2.1.3-beta.40/ClaudeCommandCenter-Beta-2.1.3-beta.40.exe' },
    { name: 'ClaudeCommandCenter-Beta-2.1.3-beta.40-mac.dmg', browser_download_url: 'https://github.com/o/r/releases/download/v2.1.3-beta.40/ClaudeCommandCenter-Beta-2.1.3-beta.40-mac.dmg' },
    { name: 'ClaudeCommandCenter-Beta-2.1.3-beta.40-linux-x86_64.AppImage', browser_download_url: 'https://github.com/o/r/releases/download/v2.1.3-beta.40/ClaudeCommandCenter-Beta-2.1.3-beta.40-linux-x86_64.AppImage' },
  ],
}
const OK: Answer = { status: 200, body: [NEWER] }
const RESET = 1_800_000_000
/** Where GitHub's rename redirect points: the repository by its id (pinnedRenameRedirect accepts only this). */
const PINNED = 'https://api.github.com/repositories/1154156419/releases?per_page=100'

/** Begins a check; its outcome is read from `.out` once the clock has run. */
function startCheck(): { out: Promise<{ ok: unknown } | { err: unknown }> } {
  return { out: checkGitHubRelease().then((ok) => ({ ok }), (err: unknown) => ({ err })) }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  h.script.length = 0
  h.requests.length = 0
  h.started.length = 0
  h.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-public-'))
  vi.mocked(logError).mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(h.dataDir, { recursive: true, force: true })
})

describe('a request that gets no answer is asked once more, 3 s after it ended', () => {
  it('a timeout, then an answer: the check finds the release, and the second request begins exactly 3 s after the first ended', async () => {
    h.script.push('timeout', OK)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.requests, 'the first request is out, and has ended').toHaveLength(1)
    expect(h.requests[0].endedAt).not.toBeNull()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(h.requests, '2 999 ms after it ended nothing more is asked').toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.requests).toHaveLength(2)
    expect(h.requests[1].at - h.requests[0].endedAt!).toBe(3_000)
    const out = await check.out
    expect(out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
    expect(h.started).toEqual([])
  })

  it('a network error is asked once more after the same 3 s', async () => {
    h.script.push(new Error('connect ECONNRESET'), OK)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(h.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.requests).toHaveLength(2)
    expect(h.requests[1].at - h.requests[0].endedAt!).toBe(3_000)
    expect(await check.out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
  })

  it('two timeouts: the check fails as unreachable, within 23 s, and no third request is ever made', async () => {
    h.script.push('timeout', 'timeout', OK)
    const began = Date.now()
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(23_000)
    const out = await check.out
    expect(out).toMatchObject({ err: { name: 'UpdateCheckFailedError', reason: 'unreachable' } })
    expect(Date.now() - began, 'worst case: 10 s + 3 s + 10 s').toBeLessThanOrEqual(23_000)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(h.requests, 'a first, a second, never a third').toHaveLength(2)
    expect(h.started).toEqual([])
  })

  it.each([500, 502, 503])('a %i is asked once more; a second one fails the check as unreachable', async (status) => {
    h.script.push({ status }, OK)
    const again = startCheck()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await again.out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
    expect(h.requests).toHaveLength(2)

    h.requests.length = 0
    h.script.push({ status }, { status })
    const twice = startCheck()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await twice.out).toMatchObject({ err: { name: 'UpdateCheckFailedError', reason: 'unreachable' } })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.requests).toHaveLength(2)
  })
})

describe('a response that starts and does not finish is an error, not a wait', () => {
  it('a body cut off part way is a network error: asked once more after 3 s, and the second answer is the check\'s', async () => {
    h.script.push({ status: 200, cut: true }, OK)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(h.requests, 'the cut is seen at once, not after a timeout').toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.requests, 'asked once more').toHaveLength(2)
    expect(await check.out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
    expect(h.started).toEqual([])
  })

  it('two bodies cut off part way fail the check as unreachable, with no third request', async () => {
    h.script.push({ status: 200, cut: true }, { status: 200, cut: true }, OK)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await check.out).toMatchObject({ err: { name: 'UpdateCheckFailedError', reason: 'unreachable' } })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.requests).toHaveLength(2)
  })

  it('a body that dribbles is cut at the ask\'s 10 s deadline and asked once more 3 s later; two of them fail the check within 23 s', async () => {
    h.script.push({ status: 200, drip: true }, { status: 200, drip: true }, OK)
    const began = Date.now()
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(h.requests, 'still waiting at 9.999 s').toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(2_999)
    expect(h.requests, '2.999 s after the deadline').toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.requests).toHaveLength(2)
    expect(h.requests[1].at - began, 'the second ask begins 10 s + 3 s in').toBe(13_000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await check.out).toMatchObject({ err: { name: 'UpdateCheckFailedError', reason: 'unreachable' } })
    expect(Date.now() - began, 'worst case: 10 s + 3 s + 10 s').toBeLessThanOrEqual(23_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.requests, 'a first, a second, never a third').toHaveLength(2)
  })

  it('a body that dribbles at the first ask, then an answer: the check finds the release', async () => {
    h.script.push({ status: 200, drip: true }, OK)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(13_000)
    expect(await check.out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
  })

  it('a followed rename redirect shares the ask\'s one deadline: 6 s to the redirect, then a body that dribbles, is over at 10 s and not at 16 s', async () => {
    h.script.push({ status: 301, headers: { location: PINNED }, delayMs: 6_000 }, { status: 200, drip: true }, OK)
    const began = Date.now()
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(6_000)
    expect(h.requests.map((r) => r.url), 'the redirect was followed to the pinned address').toHaveLength(2)
    expect(h.requests[1].url).toBe(PINNED)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(h.requests, '9.999 s in: the second hop has the 4 s that are left').toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.requests, 'asked once more 3 s after the deadline, 13 s in').toHaveLength(3)
    expect(h.requests[2].at - began).toBe(13_000)
    expect(await check.out).toMatchObject({ ok: { tagName: 'v2.1.3-beta.40' } })
  })
})

describe('a failed check writes no error line from the updater', () => {
  it.each<[string, Step[]]>([
    ['two timeouts', ['timeout', 'timeout']],
    ['two network errors', [new Error('connect ECONNRESET'), new Error('connect ECONNRESET')]],
    ['a body cut off twice', [{ status: 200, cut: true }, { status: 200, cut: true }]],
    ['a 404', [{ status: 404 }]],
    ['a 403 that is not the hourly limit', [{ status: 403 }]],
    ['the hourly limit', [{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(RESET) } }]],
    ['a 502 twice', [{ status: 502 }, { status: 502 }]],
  ])('%s', async (_what, steps) => {
    h.script.push(...steps)
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await check.out).toMatchObject({ err: { name: 'UpdateCheckFailedError' } })
    expect(logError).not.toHaveBeenCalled()
  })
})

describe('an answer is not asked again', () => {
  const hourlyLimit: Answer = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(RESET) } }
  it.each<[string, Answer, string]>([
    ['a 404', { status: 404 }, 'not-found'],
    ['a redirect it does not follow', { status: 301, headers: { location: 'https://example.com/elsewhere' } }, 'moved'],
    ['a 403 that is not the hourly limit', { status: 403 }, 'unreachable'],
    ['the hourly limit', hourlyLimit, 'rate-limited'],
    ['an empty release list', { status: 200, body: [] }, 'empty'],
  ])('%s: one request, no wait, no program, and the check fails with its reason', async (_what, answer, reason) => {
    h.script.push(answer, OK)
    const check = startCheck()
    // No timer was needed: the answer is in before any time passes.
    await vi.advanceTimersByTimeAsync(0)
    expect(await check.out).toMatchObject({ err: { name: 'UpdateCheckFailedError', reason } })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.requests).toHaveLength(1)
    expect(h.started).toEqual([])
  })

  it('the hourly limit carries the time it resets, as a number, and nothing else from the response', async () => {
    h.script.push({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(RESET) } })
    const out = await startCheck().out
    expect(out).toMatchObject({ err: { reason: 'rate-limited', resetAt: RESET } })
  })
})

describe('no request carries a credential and no program is started', () => {
  it.each([
    ['an answer', [OK]],
    ['a 404', [{ status: 404 }]],
    ['a redirect it does not follow', [{ status: 302, headers: { location: 'https://example.com/' } }]],
    ['a 403', [{ status: 403 }]],
    ['two network errors', [new Error('connect EACCES'), new Error('connect EACCES')]],
  ])('%s', async (_what, steps) => {
    h.script.push(...(steps as Step[]))
    const check = startCheck()
    await vi.advanceTimersByTimeAsync(30_000)
    await check.out
    expect(h.requests.length).toBeGreaterThan(0)
    for (const r of h.requests) {
      expect(Object.keys(r.headers).map((k) => k.toLowerCase()), r.url).not.toContain('authorization')
      expect(new URL(r.url).host).toBe('api.github.com')
    }
    expect(h.started).toEqual([])
  })
})

describe('the checksum rule is untouched: no manifest, no install', () => {
  const INSTALLER = 'https://github.com/o/r/releases/download/v2.1.3-beta.40/ClaudeCommandCenter-Beta-2.1.3-beta.40.exe'
  const NAME = 'ClaudeCommandCenter-Beta-2.1.3-beta.40.exe'

  it('a CHECKSUMS.txt that cannot be fetched stops the install before the installer is asked for, and starts no program', async () => {
    h.script.push({ status: 404 })
    const err = await downloadGitHubRelease('v2.1.3-beta.40', NAME, INSTALLER).then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(InstallerIntegrityError)
    expect(String((err as Error).message)).toContain('SHA-256')
    expect(h.requests.map((r) => r.url), 'only the manifest was asked for').toEqual([INSTALLER.replace(NAME, 'CHECKSUMS.txt')])
    expect(h.started).toEqual([])
  })

  it('a CHECKSUMS.txt that is empty or names another file stops the install the same way', async () => {
    for (const text of ['', `${'a'.repeat(64)}  Some-Other-File.exe\n`]) {
      h.requests.length = 0
      h.script.length = 0
      h.script.push({ status: 200, text })
      const err = await downloadGitHubRelease('v2.1.3-beta.40', NAME, INSTALLER).then(() => null, (e: unknown) => e)
      expect(err, JSON.stringify(text)).toBeInstanceOf(InstallerIntegrityError)
      expect(h.requests.map((r) => r.url), 'the installer was never asked for').toEqual([INSTALLER.replace(NAME, 'CHECKSUMS.txt')])
      expect(h.started).toEqual([])
    }
  })
})

describe('the updater holds no way to start a program or to carry a token', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../../src/main/github-update.ts'), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  it.each([
    ['child_process', /child_process/],
    ['the gh program lookup', /gh-program|ghStartCommand/],
    ['an Authorization header', /Authorization/],
    ['a token read', /getGhToken|authToken|GH_TOKEN|GITHUB_TOKEN/],
    ['gh release commands', /['"]release['"]\s*,\s*['"](list|view|download)['"]/],
  ])('no %s', (what, pattern) => {
    // The verdict, not the source, is what a failure prints.
    expect(pattern.test(code), `github-update.ts names ${what}`).toBe(false)
  })
})
