// @vitest-environment node
//
// nubbymong/aicc_planning#509: the status line script's own usage read (the
// shared gather, statusline-gather.ts SHIM_GATHER_JS, embedded by the local
// bridge and both SSH shims) is made at most once per 5 minutes per account,
// and not at all while the app's rate limit pause holds: main writes the
// pause's end to ccc-usage-pause.json beside the cache files.
//
// The snippet runs here as the scripts run it, in a sandbox: a temp home, a
// faked https that counts requests and answers nothing real, and synthetic
// values only. Nothing goes on the network.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as nodeOs from 'node:os'
import * as path from 'node:path'
import * as vm from 'node:vm'
import { SHIM_GATHER_JS } from '../../../../src/main/providers/claude/statusline-gather'

const EMAIL = 'cadence@example.test'
const KEY = EMAIL.toLowerCase().replace(/[^a-z0-9]/g, '_')
const MIN = 60_000

let home = ''
let requests = 0

const dir = () => path.join(home, '.claude')
const cacheFile = () => path.join(dir(), `ccc-usage-cache-${KEY}.json`)
const pauseFile = () => path.join(dir(), 'ccc-usage-pause.json')

function writeAged(file: string, body: string, ageMs: number): void {
  fs.writeFileSync(file, body)
  const at = new Date(Date.now() - ageMs)
  fs.utimesSync(file, at, at)
}

/** Run the snippet's fetchUsage once, as a script would; what it handed back. */
function gather(): Promise<unknown> {
  const fakeHttps = {
    request: (_opts: unknown, cb: (res: unknown) => void) => {
      requests++
      const body = JSON.stringify({ five_hour: { utilization: 7, resets_at: null } })
      const res = { on: (ev: string, fn: (arg?: unknown) => void) => { if (ev === 'data') fn(body); if (ev === 'end') fn(); return res } }
      const req = { on: () => req, end: () => { cb(res) }, destroy: () => {} }
      return req
    },
  }
  return new Promise((resolve) => {
    const ctx = vm.createContext({
      fs, path, process, JSON, String, Object, Math, Number,
      os: { homedir: () => home },
      s: { accountEmail: EMAIL },
      require: (m: string) => { if (m === 'https') return fakeHttps; throw new Error('unexpected module') },
      done: resolve,
    })
    vm.runInContext(`${SHIM_GATHER_JS}\nfetchUsage(function(l){ done(l) })`, ctx)
  })
}

beforeEach(() => {
  home = fs.realpathSync.native(fs.mkdtempSync(path.join(nodeOs.tmpdir(), 'ccc-sl-cadence-')))
  fs.mkdirSync(dir(), { recursive: true })
  fs.writeFileSync(path.join(dir(), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'at-synthetic', expiresAt: Date.now() + 3_600_000 } }))
  requests = 0
})
afterEach(() => { try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* ignore */ } })

const CACHED = JSON.stringify({ five_hour: { utilization: 3, resets_at: null } })

describe('the status line script reads usage at most every 5 minutes', () => {
  it('a cache 4 minutes old is used: nothing is sent', async () => {
    writeAged(cacheFile(), CACHED, 4 * MIN)
    const lim = await gather()
    expect(requests).toBe(0)
    expect(lim).toEqual(JSON.parse(CACHED))
  })

  it('a cache over 5 minutes old is read again, once', async () => {
    writeAged(cacheFile(), CACHED, 5 * MIN + 30_000)
    await gather()
    expect(requests).toBe(1)
  })

  it('with no cache, one read; the next run within 5 minutes uses what it wrote', async () => {
    await gather()
    await gather()
    expect(requests).toBe(1)
  })
})

describe('the app\'s rate limit pause holds the script too', () => {
  it('while the pause file names a time to come, nothing is sent and an old cache is not used', async () => {
    writeAged(cacheFile(), CACHED, 30 * MIN)
    fs.writeFileSync(pauseFile(), JSON.stringify({ pausedUntil: Date.now() + 20 * MIN }))
    const lim = await gather()
    expect(requests).toBe(0)
    expect(lim).toBeNull()
  })

  it('a fresh cache is still used while it holds', async () => {
    writeAged(cacheFile(), CACHED, 2 * MIN)
    fs.writeFileSync(pauseFile(), JSON.stringify({ pausedUntil: Date.now() + 20 * MIN }))
    expect(await gather()).toEqual(JSON.parse(CACHED))
    expect(requests).toBe(0)
  })

  it('a pause whose time has passed holds nothing', async () => {
    fs.writeFileSync(pauseFile(), JSON.stringify({ pausedUntil: Date.now() - MIN }))
    await gather()
    expect(requests).toBe(1)
  })

  it('a pause "file" that is not a regular file, or not a pause, is ignored', async () => {
    fs.mkdirSync(pauseFile())
    await gather()
    expect(requests).toBe(1)
    fs.rmSync(pauseFile(), { recursive: true, force: true })
    fs.rmSync(cacheFile(), { force: true })
    fs.writeFileSync(pauseFile(), JSON.stringify({ pausedUntil: 'tomorrow' }))
    await gather()
    expect(requests).toBe(2)
  })
})
