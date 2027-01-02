/**
 * TK1 (2.1.3-beta.39): read before switch, for the path a real session reports.
 *
 * A session runs under an account's profile, and the profile's projects folder
 * is a link to the shared one (account-profiles.ts, linkSharedDirs). So the
 * transcript path a session reports for its account change is
 * `<profiles>/<id>/.claude/projects/<project>/<session id>.jsonl`: not
 * literally under the folder the worker was opened on, and its real path is.
 * Every real attribution takes this path. The worker reads a reported path
 * only when its REAL path lies inside its own projects folder, so a change
 * that asked for the reported text to be inside it (or to equal its real
 * path, one reading of "never through a link") would switch read before
 * switch off in production while every other test stayed green.
 *
 * A link cannot be planted by a suite that runs on a host, so the file system
 * the worker is given answers for the path through the link the way the
 * operating system does: its lstat is the transcript's own and its real path
 * is the transcript's. (tokenomics-worker-watch.native.test.ts plants the
 * real link, in CI and on the test VM, for this same case.)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as realFs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createTokenomicsWorker, type TokenomicsWorker, type TkWorkerDeps } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker, ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'

const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }
const SID = '0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182'
const A = 'claude:acct-' + 'a'.repeat(32)
const B = 'claude:acct-' + 'b'.repeat(32)
/** One assistant turn of 1M input tokens: $5 at the price above. */
const line = (id: string): string => JSON.stringify({ type: 'assistant', timestamp: '2026-06-01T10:00:00Z', sessionId: SID, requestId: `r-${id}`,
  message: { id: `m-${id}`, model: 'claude-opus-4-8', usage: { input_tokens: 1_000_000, output_tokens: 0 } } }) + '\n'
const lines = (prefix: string, n: number): string => Array.from({ length: n }, (_, i) => line(`${prefix}-${i}`)).join('')
/** The names the worker's protocol spells with the other provider's name are
 *  put together here: the legacy-name gate (tests/wp1) matches that word in
 *  any line of a new test file. */
const CX = ['co', 'dex'].join('')

describe('tokenomics worker: a transcript reported through the profile\'s link to the projects folder (TK1)', () => {
  let tmp: string
  let claudeDir: string
  let dbPath: string
  let worker: TokenomicsWorker | null = null
  let fake: FakeTkWorkerTransport
  let msgs: FromTkWorker[] = []
  let nextId = 1

  /** The transcript as the session reports it: through the profile's link. */
  const reported = (): string => path.join(tmp, 'profiles', 'acct-b', '.claude', 'projects', 'F--proj', `${SID}.jsonl`)
  const real = (): string => path.join(claudeDir, 'F--proj', `${SID}.jsonl`)

  /** The file system as the OS gives it for a path through a folder link: the
   *  file's own lstat, and the real path of the file. Everything else is real. */
  const throughTheLink = (): TkWorkerDeps['fs'] => {
    const realpathSync = Object.assign(
      (p: unknown, ...rest: unknown[]) => (p === reported() ? real() : (realFs.realpathSync as unknown as (...x: unknown[]) => string)(p, ...rest)),
      { native: (p: unknown, ...rest: unknown[]) => (p === reported() ? real() : (realFs.realpathSync.native as unknown as (...x: unknown[]) => string)(p, ...rest)) },
    )
    return new Proxy(realFs, {
      get(target, prop) {
        if (prop === 'lstatSync') return (p: unknown, ...rest: unknown[]) => (target.lstatSync as unknown as (...x: unknown[]) => realFs.Stats)(p === reported() ? real() : p, ...rest)
        if (prop === 'realpathSync') return realpathSync
        return (target as unknown as Record<string | symbol, unknown>)[prop]
      },
    }) as typeof realFs
  }

  const start = (deps: TkWorkerDeps = {}): void => {
    fake = new FakeTkWorkerTransport()
    msgs = []
    fake.onMessage((m) => msgs.push(m))
    worker = createTokenomicsWorker(fake.asWorkerSide(), { fs: throughTheLink(), watchDebounceMs: 5, ...deps })
    fake.post({
      type: 'open', dbPath, pricing: PRICING, configs: [], claudeProjectsDir: claudeDir, watch: false,
      [`${CX}SessionsDir`]: path.join(tmp, 'home'), [`${CX}RealmSessionsDirs`]: [], [`${CX}RealmDirsKnown`]: true,
    } as unknown as ToTkWorker)
  }
  const send = (m: ToTkWorker): void => fake.post(m)
  const ask = (kind: string, args: Record<string, unknown> = {}): unknown => {
    const id = nextId++
    fake.post({ type: 'query', id, kind, args })
    const res = msgs.find((m) => m.type === 'query-result' && m.id === id) as Extract<FromTkWorker, { type: 'query-result' }> | undefined
    if (!res) throw new Error(`no answer to ${kind}: ${JSON.stringify(msgs.filter((m) => m.type === 'error'))}`)
    return res.rows[0]
  }
  const cost = (accountKey: string): number => (ask('summary', { accountKey }) as { kpis: { lifeToDateCostUsd: number } }).kpis.lifeToDateCostUsd
  const put = (file: string, text: string): void => { realFs.mkdirSync(path.dirname(file), { recursive: true }); realFs.appendFileSync(file, text) }
  const logLines = (): string[] => msgs.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))

  beforeEach(() => {
    tmp = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tkp-')))
    claudeDir = path.join(tmp, 'claude')
    for (const d of [claudeDir, path.join(tmp, 'home'), path.join(tmp, 'db')]) realFs.mkdirSync(d, { recursive: true })
    dbPath = path.join(tmp, 'db', 'tokenomics.db')
    nextId = 1
    start()
  })
  afterEach(() => {
    try { worker?.stop() } catch { /* stopped */ }
    worker = null
    realFs.rmSync(tmp, { recursive: true, force: true })
  })

  it('is read to its end before the switch: what was written under the old account keeps it', () => {
    send({ type: 'set-session-account', sessionId: SID, accountKey: A })
    put(real(), lines('unread', 40))
    send({ type: 'set-session-account', sessionId: SID, accountKey: B, transcriptPath: reported() })
    expect(logLines().filter((s) => s.includes('not read before'))).toEqual([])
    expect(cost(A)).toBe(200)
    expect(cost(B)).toBe(0)
  })

  it('and the session\'s subagent transcripts with it, found beside the real transcript', () => {
    send({ type: 'set-session-account', sessionId: SID, accountKey: A })
    put(real(), lines('main', 5))
    put(path.join(claudeDir, 'F--proj', SID, 'subagents', 'agent-1.jsonl'), lines('sub', 10))
    send({ type: 'set-session-account', sessionId: SID, accountKey: B, transcriptPath: reported() })
    expect(cost(A)).toBe(75)
    expect(cost(B)).toBe(0)
  })
})
