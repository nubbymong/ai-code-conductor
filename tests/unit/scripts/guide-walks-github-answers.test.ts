/**
 * [host] The stand-in for GitHub the recordings of the GitHub panel and of the
 * Copilot credits walk use (scripts/guide-walks/stand-in/github-api.cjs): it
 * changes a machine (a certificate, a name in the hosts file, a server), so it
 * refuses every machine but a GitHub-hosted Windows runner, and puts back what
 * it changed. Of its answers, the usage report is read by the app's own reader
 * (normalizeAiUsage); the others are held to the fields the walks read. Nothing
 * here writes, listens or runs a program: the machine is fakes.
 */
import { describe, it, expect, vi } from 'vitest'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { normalizeAiUsage } from '../../../src/main/github/copilot-usage'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'stand-in', 'github-api.cjs'))
type Facts = { platform: string; env: Record<string, string | undefined>; user: string; exists: (p: string) => boolean }
type Answer = { status: number; headers: Record<string, string>; body: unknown }
const api = req('./github-api.cjs') as {
  refusal: (f: Facts) => string | null
  install: (env: Record<string, string>, deps: Record<string, unknown>) => unknown
  answer: (url: string, now: number) => Answer
  putBack: (deps: { writeFile: (file: string, text: string) => void; remove: (folder: string) => void }, hosts: string, folder: string) => void
}

const runner: Facts = {
  platform: 'win32',
  env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' },
  user: 'runneradmin',
  exists: () => true,
}

describe('the stand-in for GitHub changes a hosted runner and nothing else', () => {
  it('takes a GitHub-hosted Windows runner', () => {
    expect(api.refusal(runner)).toBeNull()
  })

  it.each([
    ['another system', { platform: 'darwin' }],
    ['Linux', { platform: 'linux' }],
    ['no Actions variable', { env: { RUNNER_ENVIRONMENT: 'github-hosted' } }],
    ['no runner variable', { env: { GITHUB_ACTIONS: 'true' } }],
    ['a runner of one\'s own', { env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' } }],
    ['another account, with both variables set', { user: 'someone' }],
    ['no runner image folder, with both variables set', { exists: () => false }],
  ])('refuses %s', (_name, change) => {
    expect(api.refusal({ ...runner, ...change })).toEqual(expect.any(String))
  })

  it('writes, runs and opens nothing where it refuses', () => {
    const done: string[] = []
    const touch = (what: string) => (..._args: unknown[]) => { done.push(what); throw new Error(what) }
    const deps = {
      facts: () => ({ ...runner, user: 'someone' }),
      exec: touch('a program was run'),
      readFile: touch('a file was read'),
      writeFile: touch('a file was written'),
      makeFolder: touch('a folder was made'),
      listen: touch('a port was opened'),
    }
    expect(() => api.install({}, deps)).toThrow(/refusing/)
    expect(done).toEqual([])
  })
})

// What it changed is undone when the recorder ends: the hosts file reads as it
// did, and the folder with the run's key is gone.
describe('the stand-in’s clean-up', () => {
  const old = '127.0.0.1 localhost\r\n'

  it('writes the old hosts text back and takes the run’s folder away', () => {
    const done: string[][] = []
    api.putBack({ writeFile: (file, text) => { done.push(['write', file, text]) }, remove: (folder) => { done.push(['remove', folder]) } }, old, 'run-folder')
    expect(done).toEqual([['write', 'C:\\Windows\\System32\\drivers\\etc\\hosts', old], ['remove', 'run-folder']])
  })

  it('takes the folder away even where the hosts file cannot be written, and says so', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const removed: string[] = []
    api.putBack({ writeFile: () => { throw new Error('held by another program') }, remove: (folder) => { removed.push(folder) } }, old, 'run-folder')
    expect(removed).toEqual(['run-folder'])
    expect(said.mock.calls.flat().join(' ')).toContain('the hosts file was not put back: held by another program')
    said.mockRestore()
  })
})

// The clean-up is registered with the process as soon as the run's folder is
// made, so a set-up that stops half way is undone too. Every part of the
// machine is a fake; only the process's own registration is watched.
describe('the stand-in’s clean-up is registered with the recorder’s process', () => {
  const HOSTS = 'C:\\Windows\\System32\\drivers\\etc\\hosts'
  const old = '127.0.0.1 localhost\r\n'

  /** A copy of the file with no set-up of its own yet, the machine as fakes,
   *  and what it registers to run when the process ends. */
  function setUp(change: Record<string, unknown> = {}) {
    delete req.cache[req.resolve('./github-api.cjs')]
    const fresh = req('./github-api.cjs') as typeof api
    const done: string[][] = []
    const deps = {
      facts: () => runner,
      makeFolder: () => 'run-folder',
      exec: () => {},
      readFile: (file: string) => Buffer.from(file === HOSTS ? old : 'key'),
      writeFile: (file: string, text: string) => { done.push(['write', file, text]) },
      remove: (folder: string) => { done.push(['remove', folder]) },
      listen: async () => ({}),
      ...change,
    }
    const atEnd: (() => void)[] = []
    const real = process.on.bind(process)
    const on = vi.spyOn(process, 'on').mockImplementation(((event: string, fn: () => void) => (event === 'exit' ? (atEnd.push(fn), process) : real(event, fn))) as typeof process.on)
    return { install: (env: Record<string, string>) => fresh.install(env, deps) as Promise<void>, atEnd, done, restore: () => on.mockRestore() }
  }

  it('runs after a set-up that failed, and writes no hosts file that was never changed', async () => {
    const run = setUp({ exec: () => { throw new Error('no openssl here') } })
    try {
      await expect(run.install({})).rejects.toThrow('no openssl here')
      expect(run.atEnd).toHaveLength(1)
      run.done.length = 0
      run.atEnd[0]()
      expect(run.done).toEqual([['remove', 'run-folder']])
    } finally {
      run.restore()
    }
  })

  it('puts the hosts file back and takes the folder away after a whole set-up', async () => {
    const run = setUp()
    try {
      const env: Record<string, string> = {}
      await run.install(env)
      expect(env.NODE_EXTRA_CA_CERTS).toBe(join('run-folder', 'ca.pem'))
      expect(run.atEnd).toHaveLength(1)
      run.done.length = 0
      run.atEnd[0]()
      expect(run.done).toEqual([['write', HOSTS, old], ['remove', 'run-folder']])
    } finally {
      run.restore()
    }
  })
})

describe('what it answers', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0)

  it('names the signed-in person and the scopes the walk needs', () => {
    const a = api.answer('/user', now)
    expect(a.status).toBe(200)
    expect((a.body as { login: string }).login).toBe('alex-larkspur')
    expect(a.headers['x-oauth-scopes'].split(',').map((s) => s.trim())).toEqual(expect.arrayContaining(['repo', 'user']))
  })

  it('gives a usage report the app reads, with invented models', () => {
    const a = api.answer('/users/alex-larkspur/settings/billing/ai_credit/usage', now)
    expect(a.status).toBe(200)
    const report = normalizeAiUsage(a.body, 'ai_credit', now)
    expect(report?.items.map((i) => i.grossQuantity)).toEqual([412, 238, 61])
    expect(report?.totals.billedAmount).toBe(0)
  })

  it('lists one open pull request, with no mergeable field, as GitHub\'s list does not have it', () => {
    const a = api.answer('/repos/larkspur-shop/storefront/pulls?head=larkspur-shop%3Apromo-codes&state=open', now)
    const [pr, ...rest] = a.body as Record<string, unknown>[]
    expect(rest).toEqual([])
    expect(pr.number).toBe(128)
    expect(Object.keys(pr)).not.toContain('mergeable')
  })

  it('answers the checks, the reviews and the repository, and 404 for the rest', () => {
    expect((api.answer('/repos/larkspur-shop/storefront/actions/runs?branch=promo-codes&per_page=10', now).body as { workflow_runs: unknown[] }).workflow_runs).toHaveLength(3)
    expect(api.answer('/repos/larkspur-shop/storefront/pulls/128/reviews', now).body).toHaveLength(2)
    expect(api.answer('/repos/larkspur-shop/storefront', now).status).toBe(200)
    expect(api.answer('/repos/larkspur-shop/storefront/issues/1', now).status).toBe(404)
    expect(api.answer('/anything-else', now).status).toBe(404)
  })
})
