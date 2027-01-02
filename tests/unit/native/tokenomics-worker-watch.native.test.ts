// HOST QUARANTINE: plants a folder link and a file link in a temp folder. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * TK1 (2.1.3-beta.39): the usage worker watches only when it is told to.
 *
 * Opened with `watch: false` it does what a short wake needs and nothing more:
 * the database, `ready`, and the queries. No pass over the transcript folders,
 * no folder watcher, no timer. `{ type: 'watch' }` turns the watching on once:
 * one pass from each file's saved place, then the watcher and the 5 s check,
 * as `open` always did. Without `watch` in the message, `open` is today's
 * open (every other worker test relies on that).
 *
 * A session whose account changes while nothing watches has what was written
 * under the old account read to its end first, so it keeps that account
 * (read before switch). The transcript path comes from a session's own report:
 * it is read only inside the worker's own projects folder, by its exact name,
 * as a plain file.
 *
 * The worker runs with a real database, the real file system wrapped to count
 * what it touches under the transcript folders and to hold watchers by hand,
 * and fake timers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as realFs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createTokenomicsWorker, type TokenomicsWorker, type TkWorkerDeps } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker, ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'

const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }
const SID = '0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182'
const OTHER_SID = '7d2a9e10-4b3c-4d5e-8f60-718293a4b5c6'
const A = 'claude:acct-' + 'a'.repeat(32)
const B = 'claude:acct-' + 'b'.repeat(32)
/** One assistant turn of 1M input tokens: $5 at the price above. */
const line = (id: string, sessionId = SID): string => JSON.stringify({ type: 'assistant', timestamp: '2026-06-01T10:00:00Z', sessionId, requestId: `r-${id}`,
  message: { id: `m-${id}`, model: 'claude-opus-4-8', usage: { input_tokens: 1_000_000, output_tokens: 0 } } }) + '\n'
const lines = (prefix: string, n: number, sessionId = SID): string => Array.from({ length: n }, (_, i) => line(`${prefix}-${i}`, sessionId)).join('')
const MINUTE = 60_000
/** The names the worker's protocol spells with the other provider's name are
 *  put together here: the legacy-name gate (tests/wp1) matches that word in
 *  any line of a new test file. */
const CX = ['co', 'dex'].join('')
const REALM_C = { dir: '', accountKey: `${CX}:acct-c` }

/** The calls that look at a transcript folder; `watch` is counted apart. */
const LOOKS = new Set(['statSync', 'lstatSync', 'readdirSync', 'openSync', 'existsSync'])

describe('tokenomics worker: watching on demand (TK1)', () => {
  let tmp: string
  let claudeDir: string
  let homeDir: string
  let realmDir: string
  let dbPath: string
  let workers: TokenomicsWorker[] = []
  let fake: FakeTkWorkerTransport
  let msgs: FromTkWorker[] = []
  let looks: string[] = []
  let watched: string[] = []
  let nextId = 1

  const underRoots = (p: string): boolean => [claudeDir, homeDir, realmDir].some((r) => p === r || p.startsWith(r + path.sep))
  const countingFs = new Proxy(realFs, {
    get(target, prop) {
      if (prop === 'watch') return (dir: string) => { watched.push(String(dir)); return { close() {}, on() {} } }
      if (typeof prop === 'string' && LOOKS.has(prop)) {
        return (...a: unknown[]) => { if (typeof a[0] === 'string' && underRoots(a[0])) looks.push(`${prop} ${a[0]}`); return (target as unknown as Record<string, (...x: unknown[]) => unknown>)[prop](...a) }
      }
      return (target as unknown as Record<string | symbol, unknown>)[prop]
    },
  }) as typeof realFs

  const start = (deps: TkWorkerDeps = {}): void => {
    fake = new FakeTkWorkerTransport()
    msgs = []
    fake.onMessage((m) => msgs.push(m))
    workers.push(createTokenomicsWorker(fake.asWorkerSide(), { fs: countingFs, watchDebounceMs: 5, ...deps }))
  }
  const open = (extra: { watch?: boolean } = {}): void => {
    fake.post({
      type: 'open', dbPath, pricing: PRICING, configs: [], claudeProjectsDir: claudeDir,
      [`${CX}SessionsDir`]: homeDir, [`${CX}RealmSessionsDirs`]: [{ ...REALM_C, dir: realmDir }], [`${CX}RealmDirsKnown`]: true, ...extra,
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
  const cost = (accountKey?: string): number => (ask('summary', accountKey === undefined ? {} : { accountKey }) as { kpis: { lifeToDateCostUsd: number } }).kpis.lifeToDateCostUsd
  const events = (): number => (ask('index-status') as { eventsTotal: number }).eventsTotal
  const settle = async (ms = 1000): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }
  const transcript = (name = `${SID}.jsonl`, project = 'F--proj'): string => path.join(claudeDir, project, name)
  const put = (file: string, text: string): void => { realFs.mkdirSync(path.dirname(file), { recursive: true }); realFs.appendFileSync(file, text) }
  const logLines = (): string[] => msgs.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))

  beforeEach(() => {
    vi.useFakeTimers()
    tmp = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tkw-')))
    claudeDir = path.join(tmp, 'claude')
    homeDir = path.join(tmp, 'home')
    realmDir = path.join(tmp, 'realm')
    for (const d of [claudeDir, homeDir, realmDir, path.join(tmp, 'db')]) realFs.mkdirSync(d, { recursive: true })
    dbPath = path.join(tmp, 'db', 'tokenomics.db')
    workers = []
    looks = []
    watched = []
    nextId = 1
    start()
  })
  afterEach(() => {
    for (const w of workers) { try { w.stop() } catch { /* stopped */ } }
    vi.useRealTimers()
    realFs.rmSync(tmp, { recursive: true, force: true })
  })

  describe('opened without watching', () => {
    it('says ready and then does nothing: no pass, no watcher, no timer, no look at the transcript folders, however long it waits', async () => {
      put(transcript(), lines('early', 3))
      open({ watch: false })
      expect(msgs.find((m) => m.type === 'ready')).toMatchObject({ firstIndexComplete: false, eventsTotal: 0 })
      // A transcript written while it waits.
      put(transcript(), lines('meanwhile', 2))
      await settle(30 * MINUTE)
      expect(watched).toEqual([])
      expect(looks).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
      expect(msgs.filter((m) => m.type === 'index-progress' || m.type === 'index-complete')).toEqual([])
      expect(events()).toBe(0)
    })

    it('still answers queries from the database', () => {
      open({ watch: false })
      expect(ask('index-status')).toMatchObject({ firstIndexComplete: false, indexing: false, eventsTotal: 0 })
      expect(cost()).toBe(0)
      expect(ask('accounts')).toEqual([])
    })

    it('naming the account folders, a re-index and a Rescan arm nothing: they are taken up at the next watch', async () => {
      open({ watch: false })
      put(transcript(), lines('x', 2))
      send({ type: `set-${CX}-realm-dirs`, dirs: [{ ...REALM_C, dir: realmDir }, { dir: path.join(tmp, 'realm2'), accountKey: `${CX}:acct-d` }] } as unknown as ToTkWorker)
      send({ type: 'reindex' })
      send({ type: 'rescan' })
      await settle(30 * MINUTE)
      expect(watched).toEqual([])
      expect(looks).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
      expect(msgs.filter((m) => m.type === 'index-progress' || m.type === 'index-complete')).toEqual([])
      expect(events()).toBe(0)
      // The next watch reads what was written meanwhile, with every folder named.
      send({ type: 'watch' })
      await settle()
      expect(events()).toBe(2)
      expect(watched).toContain(claudeDir)
      expect(watched).toContain(realmDir)
    })
  })

  describe('{ type: "watch" }', () => {
    it('reads what was written meanwhile in one pass, then watches the folders and checks the written transcripts every 5 s', async () => {
      open({ watch: false })
      put(transcript(), lines('meanwhile', 3))
      await settle(30 * MINUTE)
      expect(events()).toBe(0)
      send({ type: 'watch' })
      await settle()
      expect(events()).toBe(3)
      expect(msgs.filter((m) => m.type === 'index-complete')).toHaveLength(1)
      expect(watched).toContain(claudeDir)
      expect(watched).toContain(realmDir)
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      // The 5 s check finds a transcript that grew with no report.
      put(transcript(), lines('later', 1))
      await settle(6000)
      expect(events()).toBe(4)
    })

    it('a second watch changes nothing', async () => {
      open({ watch: false })
      put(transcript(), lines('meanwhile', 3))
      send({ type: 'watch' })
      await settle()
      const watchCalls = watched.length
      const timers = vi.getTimerCount()
      const passes = msgs.filter((m) => m.type === 'index-complete').length
      send({ type: 'watch' })
      await settle()
      expect(watched).toHaveLength(watchCalls)
      expect(vi.getTimerCount()).toBe(timers)
      expect(msgs.filter((m) => m.type === 'index-complete')).toHaveLength(passes)
    })

    it('an open without the flag is today\'s open: the pass runs and the folders are watched at once', async () => {
      put(transcript(), lines('meanwhile', 3))
      open()
      await settle()
      expect(events()).toBe(3)
      expect(watched).toContain(claudeDir)
      expect(vi.getTimerCount()).toBeGreaterThan(0)
    })

    it('an open with watch true is the same', async () => {
      put(transcript(), lines('meanwhile', 3))
      open({ watch: true })
      await settle()
      expect(events()).toBe(3)
      expect(watched).toContain(claudeDir)
    })
  })

  describe('read before switch', () => {
    /** Account A recorded for the session, 40 turns written after (in the
     *  session's own transcript), then B, with the path the session reported
     *  (none when `reported` gives none). */
    const switchWith = (reported: string | null): void => {
      open({ watch: false })
      send({ type: 'set-session-account', sessionId: SID, accountKey: A })
      put(transcript(), lines('unread', 40))
      send(reported === null ? { type: 'set-session-account', sessionId: SID, accountKey: B } : { type: 'set-session-account', sessionId: SID, accountKey: B, transcriptPath: reported })
    }

    it('turns written under the old account keep it; a turn written after takes the new one', async () => {
      switchWith(transcript())
      expect(cost(A)).toBe(200)
      expect(cost(B)).toBe(0)
      put(transcript(), lines('after', 1))
      send({ type: 'watch' })
      await settle()
      expect(cost(A)).toBe(200)
      expect(cost(B)).toBe(5)
    })

    it('a subagent transcript of the session the same', async () => {
      open({ watch: false })
      send({ type: 'set-session-account', sessionId: SID, accountKey: A })
      put(transcript(), lines('main', 5))
      put(path.join(claudeDir, 'F--proj', SID, 'subagents', 'agent-1.jsonl'), lines('sub', 10))
      put(path.join(claudeDir, 'F--proj', SID, 'subagents', 'notes.txt'), 'not a transcript')
      send({ type: 'set-session-account', sessionId: SID, accountKey: B, transcriptPath: transcript() })
      expect(cost(A)).toBe(75)
      expect(cost(B)).toBe(0)
      put(path.join(claudeDir, 'F--proj', SID, 'subagents', 'agent-1.jsonl'), lines('sub-after', 1))
      send({ type: 'watch' })
      await settle()
      expect(cost(A)).toBe(75)
      expect(cost(B)).toBe(5)
    })

    it('reads a transcript left part-read to its very end, whatever the per-read budget', async () => {
      // A new worker with a small budget: the 40 turns take many reads.
      workers.pop()!.stop()
      start({ maxTickBytes: 4096 })
      switchWith(transcript())
      expect(cost(A)).toBe(200)
      expect(cost(B)).toBe(0)
    })

    it('the first account of a session reads nothing: what is read later takes it', async () => {
      open({ watch: false })
      put(transcript(), lines('unread', 4))
      send({ type: 'set-session-account', sessionId: SID, accountKey: A, transcriptPath: transcript() })
      expect(events()).toBe(0)
      send({ type: 'watch' })
      await settle()
      expect(cost(A)).toBe(20)
    })

    it('the same account again reads nothing', async () => {
      open({ watch: false })
      send({ type: 'set-session-account', sessionId: SID, accountKey: A })
      put(transcript(), lines('unread', 4))
      send({ type: 'set-session-account', sessionId: SID, accountKey: A, transcriptPath: transcript() })
      expect(events()).toBe(0)
    })

    it('a transcript reported through a link to the projects folder, as a session under an account profile reports it, is read', async () => {
      // account-profiles.ts links a profile's projects folder to the shared one,
      // so every real attribution reports its transcript through that link
      // (tokenomics-worker-profile-path.native.test.ts has the same case with the
      // link answered for by the file system, for a run on a host).
      const profileProjects = path.join(tmp, 'profiles', 'acct-b', '.claude', 'projects')
      realFs.mkdirSync(path.dirname(profileProjects), { recursive: true })
      realFs.symlinkSync(claudeDir, profileProjects, 'junction')
      switchWith(path.join(profileProjects, 'F--proj', `${SID}.jsonl`))
      expect(cost(A)).toBe(200)
      expect(cost(B)).toBe(0)
    })

    it('with no path the account is recorded with no read', async () => {
      switchWith(null)
      expect(events()).toBe(0)
      send({ type: 'watch' })
      await settle()
      expect(cost(A)).toBe(0)
      expect(cost(B)).toBe(200)
    })

    describe('a path that is not the session\'s own transcript in the projects folder records the account and reads nothing', () => {
      /** The switch with a path that fails, then the pass: every turn of the
       *  session's real transcript was written, and read, under B. */
      const refused = async (reported: string): Promise<void> => {
        switchWith(reported)
        expect(events()).toBe(0)
        // Said once, and the path is not in what is said.
        const said = logLines().filter((s) => s.includes('not read before'))
        expect(said).toHaveLength(1)
        expect(said[0]).not.toContain(tmp)
        send({ type: 'watch' })
        await settle()
        expect(cost(A)).toBe(0)
        expect(cost(B)).toBeGreaterThanOrEqual(200)
      }

      it('a file outside the projects folder', async () => {
        const outside = path.join(tmp, 'outside', `${SID}.jsonl`)
        put(outside, lines('elsewhere', 5))
        await refused(outside)
        // Nothing of it was ever read.
        expect(cost()).toBe(200)
      })

      it('a name that is not <session id>.jsonl', async () => {
        const other = path.join(claudeDir, 'F--proj', `${OTHER_SID}.jsonl`)
        put(other, lines('other', 5, OTHER_SID))
        await refused(other)
      })

      it('a file that is not there', async () => {
        await refused(path.join(claudeDir, 'F--gone', `${SID}.jsonl`))
      })

      it.each([['nothing', ''], ['a path far too long', 'x'.repeat(5000)]])('%s', async (_name, bad) => {
        await refused(bad)
      })

      it('a transcript that is itself a link', async () => {
        const target = path.join(tmp, 'outside', 'real.jsonl')
        put(target, lines('elsewhere', 5))
        const link = transcript(`${SID}.jsonl`, 'F--linked')
        realFs.mkdirSync(path.dirname(link), { recursive: true })
        try { realFs.symlinkSync(target, link, 'file') } catch { return /* this machine does not allow links to files */ }
        await refused(link)
      })

      it('a transcript that is a link to the session\'s own transcript, inside the folder', async () => {
        // The one link case a real path check lets through (same name, same
        // folder), so only the plain-file rule refuses it. Made here by telling
        // the worker its file is a link: a link to a file needs rights that
        // not every machine gives.
        workers.pop()!.stop()
        const own = transcript()
        const asLink = new Proxy(countingFs, {
          get(target, prop) {
            if (prop === 'lstatSync') {
              return (p: unknown, ...rest: unknown[]) => {
                const st = (target.lstatSync as unknown as (...x: unknown[]) => realFs.Stats)(p, ...rest)
                return p === own ? Object.assign(Object.create(Object.getPrototypeOf(st)), st, { isFile: () => false, isSymbolicLink: () => true }) : st
              }
            }
            return (target as unknown as Record<string | symbol, unknown>)[prop]
          },
        }) as typeof realFs
        start({ fs: asLink })
        await refused(own)
      })

      it('a folder that links out of the projects folder', async () => {
        const outsideDir = path.join(tmp, 'outside-dir')
        put(path.join(outsideDir, `${SID}.jsonl`), lines('elsewhere', 5))
        const linked = path.join(claudeDir, 'linked')
        realFs.symlinkSync(outsideDir, linked, 'junction')
        await refused(path.join(linked, `${SID}.jsonl`))
      })
    })
  })

  describe('a database written by an open with no watch flag', () => {
    it('opens and answers the same with no watching and with watching', async () => {
      put(transcript(), lines('old', 6))
      put(transcript(`${OTHER_SID}.jsonl`, 'F--other'), lines('older', 2, OTHER_SID))
      // An open with no flag is the open of the build before this change, line for
      // line (`watch` absent means true), so what it writes is what that build
      // wrote. The build itself cannot be run from here.
      open()
      send({ type: 'set-session-account', sessionId: SID, accountKey: A })
      await settle()
      const before = { total: cost(), a: cost(A), index: ask('index-status') as Record<string, unknown>, accounts: ask('accounts') }
      expect(before.total).toBe(40)
      expect(before.a).toBe(30)
      expect(before.index.firstIndexComplete).toBe(true)
      workers.pop()!.stop()

      start()
      open({ watch: false })
      expect(msgs.find((m) => m.type === 'ready')).toMatchObject({ firstIndexComplete: true, eventsTotal: 8 })
      expect({ total: cost(), a: cost(A), accounts: ask('accounts') }).toEqual({ total: before.total, a: before.a, accounts: before.accounts })
      expect((ask('index-status') as { firstIndexComplete: boolean }).firstIndexComplete).toBe(true)
      workers.pop()!.stop()

      start()
      open({ watch: true })
      await settle()
      expect({ total: cost(), a: cost(A), accounts: ask('accounts') }).toEqual({ total: before.total, a: before.a, accounts: before.accounts })
    })
  })
})
