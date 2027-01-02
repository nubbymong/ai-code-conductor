// Usage track MP8 (ADR-022; the owner's scoped WP1.41 exception): the fresh
// read of a closed Codex account, wired into the usage port and the accounts
// service.
//
// Only an enabled, signed-in, managed ChatGPT account that nothing uses is
// read: never while Codex is off or unanswered, never an API-key account,
// this computer's own Codex folder, an open, signed-out or inactive account,
// and never on a CLI whose version is not `supported`. A CLI that answered
// `unsupported` is not asked again until the executable changes; a transient
// failure is. Reads run one at a time, apart, single-flight per account, a
// reading reused for a minute (a card's Retry reads again), and after three
// transient failures in one stream the rest are not tried. The page closing
// stops the read. A launch, sign-in again, sign-out or inactivate on an
// account with a read in flight stops it and waits for its process chain
// (#49), and never refuses because of it. Every failure shows the last-seen
// reading with its time. The plan a reading names is recorded when it
// changes.
//
// PURE: the port with injected seams, and the real Codex package on the WP1
// harness's fake CLI, whose scripted helper speaks the app-server protocol
// through the runner's openStdin and onChunk seams. No process starts.
import { describe, it, expect, vi } from 'vitest'
import nodeFs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { harness, addCodexAccount, managedHome, EXT_HOME } from '../../wp1/accounts-harness'
import type { Harness, CliRun, CliScript } from '../../wp1/accounts-harness'
import { createCodexLiveUsage, createCodexUsageOperations, codexExecutableKey, CODEX_DEFAULT_LIMIT_ID, CODEX_MAX_TESTED_VERSION } from '../../../src/main/providers/codex'
import type { CodexUsageFsPort, CodexRunResult, CodexUsageRead, CodexUsageReadOptions } from '../../../src/main/providers/codex'
import { USAGE_READ_TRANSIENT_LIMIT } from '../../../src/main/providers/core'
import { recordAuthCheck } from '../../../src/shared/providers'
import type { ProviderAccountUsageView, ProviderPreference } from '../../../src/shared/providers'
import type { AllowanceReading } from '../../../src/shared/usage-types'
import { createAskAnswers } from '../../../src/main/ask-conductor/answer'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const tick = () => new Promise<void>((r) => setTimeout(r, 0))
async function until(cond: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (cond()) return
    await tick()
  }
  throw new Error(`timed out waiting for ${what}`)
}

// ---------------------------------------------------------------------------
// The port (codex/usage.ts read): the version rule and the verdict cache.
// ---------------------------------------------------------------------------

const EMPTY_FS: CodexUsageFsPort = {
  platform: 'win32',
  lstat: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
  readdir: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
  readTail: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
}
const READING: AllowanceReading = {
  limits: [{ limitId: 'codex', limitName: null, readingAt: 5000, primary: { windowMinutes: 300, usedPercent: 44, resetsAt: null }, secondary: null }],
  planType: 'pro', readingAt: 5000,
}

function port(o: { version?: string | null; key?: string; answers?: CodexUsageRead[]; noRead?: boolean; throws?: boolean; log?: (message: string) => void } = {}) {
  const exe = { key: o.key ?? 'exe-1', version: o.version === undefined ? '0.155.1' : o.version }
  const calls: CodexUsageReadOptions[] = []
  const answers = [...(o.answers ?? [])]
  const ops = createCodexUsageOperations({
    sessionsDir: async () => null, fs: EMPTY_FS, live: createCodexLiveUsage('win32'),
    executable: () => exe,
    ...(o.log ? { log: o.log } : {}),
    ...(o.noRead ? {} : {
      readUsage: async (_realm, opts) => {
        calls.push(opts)
        if (o.throws) throw new Error('boom')
        return answers.shift() ?? { ok: true, reading: READING }
      },
    }),
  })
  return { ops, calls, exe }
}
const REALM = { authRealmId: 'realm-' + 'a'.repeat(32) }
const UNSUPPORTED: CodexUsageRead = { ok: false, kind: 'unsupported', reason: 'method-not-found' }
const TRANSIENT: CodexUsageRead = { ok: false, kind: 'transient', reason: 'exit' }

describe('the usage port\'s fresh read (MP8)', () => {
  it('a supported CLI is asked once, with the caller\'s stop and last word; its reading comes back as the page shows it', async () => {
    const t = port()
    const stop = new AbortController()
    const mayStart = () => true
    const r = await t.ops.read!(REALM, { signal: stop.signal, mayStart })
    expect(r.outcome).toEqual({ ok: true, reading: { buckets: [expect.objectContaining({ label: '5h', percent: 44 })], readingAt: 5000, planLabel: 'Pro' } })
    expect(t.calls).toHaveLength(1)
    expect(t.calls[0].signal).toBe(stop.signal)
    expect(t.calls[0].mayStart).toBe(mayStart)
    await expect(r.ended).resolves.toBeUndefined()
  })

  it('ended is the helper\'s own end: it settles when the auth operations say the chain has ended', async () => {
    let finish: () => void = () => {}
    const ops = createCodexUsageOperations({
      sessionsDir: async () => null, fs: EMPTY_FS, live: createCodexLiveUsage('win32'),
      executable: () => ({ key: 'k', version: '0.155.1' }),
      readUsage: async (_r, opts) => { opts.onEnded?.(new Promise<void>((res) => { finish = res })); return { ok: true, reading: READING } },
    })
    const r = await ops.read!(REALM)
    let settled = false
    void r.ended.then(() => { settled = true })
    await tick()
    expect(settled).toBe(false)
    finish()
    await tick()
    expect(settled).toBe(true)
  })

  // 2.1.3-beta.45 (#904): the newest tested Codex is read, and so is one newer
  // than the tested range.
  it('a CLI at the newest tested version or newer is asked', async () => {
    for (const version of [CODEX_MAX_TESTED_VERSION, '0.999.0']) {
      const t = port({ version })
      expect((await t.ops.read!(REALM)).outcome, version).toMatchObject({ ok: true })
      expect(t.calls, version).toHaveLength(1)
    }
  })

  it('a read refused for the version says so once, with no account and no figure', async () => {
    const said: string[] = []
    const t = port({ version: '0.153.3', log: (m) => said.push(m) })
    await t.ops.read!(REALM)
    await t.ops.read!(REALM)
    t.exe.key = 'exe-2'
    await t.ops.read!(REALM)
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('version')
    expect(said[0]).not.toContain(REALM.authRealmId)
    expect(said[0]).not.toMatch(/%|\b44\b/)
  })

  it('a refusal for the version that the auth operations give is said once too; another refusal says nothing', async () => {
    const said: string[] = []
    const t = port({ log: (m) => said.push(m), answers: [{ ok: false, kind: 'refused', reason: 'busy' }, { ok: false, kind: 'refused', reason: 'version' }, { ok: false, kind: 'refused', reason: 'version' }] })
    await t.ops.read!(REALM)
    expect(said).toEqual([])
    await t.ops.read!(REALM)
    await t.ops.read!(REALM)
    expect(said).toHaveLength(1)
  })

  for (const version of ['0.153.3', 'banana', null]) {
    it(`a CLI whose version is ${version === null ? 'not known' : version} is never asked`, async () => {
      const t = port({ version })
      expect((await t.ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'refused' })
      expect(t.calls).toEqual([])
    })
  }

  it('no proven executable: nothing is asked; no read wired: the port has no read at all', async () => {
    let asked = 0
    const none = createCodexUsageOperations({ sessionsDir: async () => null, fs: EMPTY_FS, live: createCodexLiveUsage('win32'), executable: () => null, readUsage: async () => { asked++; return { ok: true, reading: READING } } })
    expect((await none.read!(REALM)).outcome).toEqual({ ok: false, failure: 'refused' })
    expect(asked).toBe(0)
    expect(port({ noRead: true }).ops.read).toBeUndefined()
  })

  it('unsupported is kept for that executable: it is not asked again until the executable changes', async () => {
    const t = port({ answers: [UNSUPPORTED] })
    expect((await t.ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'unsupported' })
    expect((await t.ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'unsupported' })
    expect(t.calls).toHaveLength(1)
    t.exe.key = 'exe-2'
    expect((await t.ops.read!(REALM)).outcome.ok).toBe(true)
    expect(t.calls).toHaveLength(2)
  })

  it('an executable replaced during the read keeps no verdict: the new one is asked', async () => {
    let t: ReturnType<typeof port>
    t = port()
    const ops = createCodexUsageOperations({
      sessionsDir: async () => null, fs: EMPTY_FS, live: createCodexLiveUsage('win32'),
      executable: () => t.exe,
      readUsage: async () => { t.exe.key = 'exe-new'; return UNSUPPORTED },
    })
    expect((await ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'unsupported' })
    t.exe.key = 'exe-1'
    expect((await ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'unsupported' })
    // Asked again, so the first verdict was not kept.
    expect(t.exe.key).toBe('exe-new')
  })

  it('a transient failure is not kept: the next read asks again', async () => {
    const t = port({ answers: [TRANSIENT] })
    expect((await t.ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'transient' })
    expect((await t.ops.read!(REALM)).outcome.ok).toBe(true)
    expect(t.calls).toHaveLength(2)
  })

  it('a rate limit is a transient failure that says so', async () => {
    const t = port({ answers: [{ ok: false, kind: 'transient', reason: 'rate-limited' }] })
    expect((await t.ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'transient', rateLimited: true })
  })

  it('a refusal says refused; a read that throws is refused, never a rejection', async () => {
    expect((await port({ answers: [{ ok: false, kind: 'refused', reason: 'busy' }] }).ops.read!(REALM)).outcome).toEqual({ ok: false, failure: 'refused' })
    await expect(port({ throws: true }).ops.read!(REALM)).resolves.toMatchObject({ outcome: { ok: false, failure: 'refused' } })
  })

  it('the verdicts kept are bounded: the oldest executable is asked again once eight newer ones answered', async () => {
    const t = port({ answers: Array.from({ length: 10 }, () => UNSUPPORTED) })
    for (let i = 0; i < 9; i++) { t.exe.key = `exe-${i}`; await t.ops.read!(REALM) }
    expect(t.calls).toHaveLength(9)
    t.exe.key = 'exe-8'
    await t.ops.read!(REALM)
    expect(t.calls).toHaveLength(9)
    t.exe.key = 'exe-0'
    await t.ops.read!(REALM)
    expect(t.calls).toHaveLength(10)
  })

  it('the verdict key names the executable\'s identity and version, and nothing when none is proven', () => {
    const found = { state: 'found' as const, checkedAt: 1, compatibility: 'supported' as const, version: '0.155.1', identity: { path: 'C:\\Tools\\codex.exe', size: 1, mtimeMs: 2, ctimeMs: 3, dev: '4', ino: '5' } }
    const k = codexExecutableKey(found as never)!
    expect(k.version).toBe('0.155.1')
    for (const change of [{ size: 9 }, { mtimeMs: 9 }, { ctimeMs: 9 }, { ino: '9' }, { dev: '9' }, { path: 'C:\\x\\codex.exe' }]) {
      expect(codexExecutableKey({ ...found, identity: { ...found.identity, ...change } } as never)!.key, JSON.stringify(change)).not.toBe(k.key)
    }
    expect(codexExecutableKey({ ...found, version: '0.155.2' } as never)!.key).not.toBe(k.key)
    expect(codexExecutableKey(null)).toBeNull()
    expect(codexExecutableKey({ ...found, state: 'missing' } as never)).toBeNull()
    expect(codexExecutableKey({ ...found, identity: undefined } as never)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// The accounts service: who is read, when, and what waits for it.
// ---------------------------------------------------------------------------

interface HelperOpts {
  /** The version the helper reports itself (default 0.155.1, the harness's). */
  version?: string
  percent?: number
  plan?: string
  /** The answer's own rateLimits.credits (P3.14), as the helper writes it. */
  credits?: unknown
  /** A credits object on a per-limit map entry only (never shown). */
  mapCredits?: unknown
  /** Answer nothing: the read is under way until stopped. */
  hold?: boolean
  /** The read's answer is this JSON-RPC error. */
  error?: { code: number; message: string }
  /** A stopped run's kill still under way until this settles. */
  kill?: Promise<void>
  /** The read is answered only once this settles. */
  gate?: Promise<void>
  /** Stdin closed, the helper exits only once this settles (a stop ends it at once). */
  exitGate?: Promise<void>
}

/** A scripted `codex app-server`: answers initialize naming its CODEX_HOME,
 *  then the read; exits when stdin closes; a stop ends it (the kill chain). */
function appServer(o: HelperOpts = {}) {
  type Rec = { run: CliRun; at: number; endedAt?: number; stopped: boolean; stdinClosed: boolean }
  const seen: Rec[] = []
  const fn = (r: CliRun) => new Promise<Partial<CodexRunResult>>((resolve) => {
    const rec: Rec = { run: r, at: Date.now(), stopped: false, stdinClosed: false }
    seen.push(rec)
    let done = false
    const finish = (x: Partial<CodexRunResult>) => { if (!done) { done = true; rec.endedAt = Date.now(); resolve(x) } }
    const say = (obj: unknown) => { if (!done) r.opts.onChunk?.(JSON.stringify(obj) + '\n', 'stdout') }
    r.opts.signal?.addEventListener('abort', () => { rec.stopped = true; finish({ stopped: 'cancel', spawnError: 'cancelled', ...(o.kill ? { killSettled: o.kill } : {}) }) }, { once: true })
    r.opts.openStdin?.({
      write: (line: string) => {
        if (done) return false
        const m = JSON.parse(line) as { id?: number; method: string }
        if (o.hold) return true
        queueMicrotask(() => {
          if (m.method === 'initialize') say({ id: m.id, result: { codexHome: r.home, platformFamily: 'windows', platformOs: 'windows', userAgent: `codex_cli_rs/${o.version ?? '0.155.1'}` } })
          if (m.method === 'account/rateLimits/read') {
            const answer = () => say(o.error ? { id: m.id, error: o.error } : { id: m.id, result: { rateLimits: { limitId: CODEX_DEFAULT_LIMIT_ID, primary: { usedPercent: o.percent ?? 21, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, planType: o.plan ?? 'pro', ...(o.credits === undefined ? {} : { credits: o.credits }) }, ...(o.mapCredits === undefined ? {} : { rateLimitsByLimitId: { codex_spark: { limitId: 'codex_spark', primary: { usedPercent: 3, windowDurationMins: 300 }, credits: o.mapCredits } } }) } })
            if (o.gate) void o.gate.then(answer)
            else answer()
          }
        })
        return true
      },
      end: () => {
        rec.stdinClosed = true
        if (o.exitGate) void o.exitGate.then(() => finish({ exitCode: 0 }))
        else queueMicrotask(() => finish({ exitCode: 0 }))
      },
    })
  })
  return { fn, seen }
}

function rolloutFs() {
  const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase()
  const dirs = new Set<string>()
  const files = new Map<string, string>()
  const parent = (p: string) => norm(p).split('\\').slice(0, -1).join('\\')
  const ino = (p: string) => String([...norm(p)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7))
  const port: CodexUsageFsPort = {
    platform: 'win32',
    lstat: async (p) => {
      const n = norm(p)
      if (dirs.has(n)) return { kind: 'dir', dev: '9', ino: ino(p), nlink: 1, size: 0, mtimeMs: 1 }
      const t = files.get(n)
      if (t !== undefined) return { kind: 'file', dev: '9', ino: ino(p), nlink: 1, size: t.length, mtimeMs: 1 }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    },
    readdir: async (dir, visit) => {
      const n = norm(dir)
      if (!dirs.has(n)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      const names = [...new Set([...dirs, ...files.keys()].filter((x) => parent(x) === n).map((x) => x.slice(n.length + 1)))]
      for (const name of names) if (visit(name) === false) break
    },
    readTail: async (file) => {
      const t = files.get(norm(file))
      if (t === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return { text: t, whole: true }
    },
  }
  return {
    port,
    rollout: (sessions: string, pct: number, credits?: unknown) => {
      const d = `${sessions}\\2026\\09\\20`
      const parts = norm(d).split('\\')
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('\\'))
      files.set(norm(`${d}\\rollout-2026-09-20T09-00-00-a.jsonl`), JSON.stringify({
        timestamp: '2026-09-20T09:00:01Z', type: 'event_msg',
        payload: { type: 'token_count', info: null, rate_limits: { limit_id: CODEX_DEFAULT_LIMIT_ID, primary: { used_percent: pct, window_minutes: 300 }, plan_type: 'plus', ...(credits === undefined ? {} : { credits }) } },
      }) + '\n')
    },
  }
}

async function setup(o: { gapMs?: number; settleMaxMs?: number; now?: () => number; retryFloorMs?: number; script?: CliScript } = {}) {
  let helper = appServer()
  let pref: ProviderPreference = 'on'
  const fs = rolloutFs()
  const live = createCodexLiveUsage('win32')
  const h = await harness({
    usageFs: fs.port,
    liveUsage: live,
    preference: { codex: () => pref },
    script: { ...o.script, [HELPER_ARGS]: (r) => helper.fn(r) },
    // The Retry floor (MP8 round 2) is off unless a case asks for it.
    usageReads: { gapMs: o.gapMs ?? 0, retryFloorMs: o.retryFloorMs ?? 0, ...(o.settleMaxMs !== undefined ? { settleMaxMs: o.settleMaxMs } : {}), ...(o.now ? { now: o.now } : {}) },
  })
  return {
    h, fs, live,
    helper: () => helper,
    use: (next: ReturnType<typeof appServer>) => { helper = next },
    setCodex: (p: ProviderPreference) => { pref = p },
  }
}
type T = Awaited<ReturnType<typeof setup>>

const realmOf = (h: Harness, accountId: string) => h.doc().accounts.find((a) => a.id === accountId)!.authRealmId
const sessionsOf = (h: Harness, accountId: string) => `${managedHome(realmOf(h, accountId))}\\sessions`
/** The helper's constant argv (MP8 round 2: the remote plugin feature off). */
const HELPER_ARGS = 'app-server'
const helperRuns = (h: Harness) => h.runs.filter((r) => r.args === HELPER_ARGS)
/** A card's Retry (MP8 round 2): the page's own ask, so a fresh read may start. */
const READ = { read: true }
/** Whether a read ever took its operation lease on the account from now on. */
function readLeases(h: Harness, accountId: string): () => boolean {
  let seen = false
  h.leases.subscribe((id) => { if (id === accountId && h.leases.countKind(accountId, 'operation') > 0) seen = true })
  return () => seen
}

async function stream(t: T, opts: { signal?: AbortSignal } = {}) {
  const got: ProviderAccountUsageView[] = []
  // The page's own asks read afresh (MP8 round 2: opening it, Refresh).
  const r = await t.h.service.streamAccountUsage({ providerId: 'codex' }, (v) => got.push(v), { read: true, ...opts })
  return { r, got }
}

describe('who is read (ADR-022, bound 2)', () => {
  it('a closed, signed-in ChatGPT account is read afresh, in its own folder, and its reading is shown as a fresh one', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const before = Date.now()
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(r).toMatchObject({ ok: true, usage: { accountId: a, status: 'ok', source: 'read', planLabel: 'Pro' } })
    if (!r.ok) throw new Error(r.code)
    expect(r.usage.buckets.map((b) => b.percent)).toEqual([21])
    expect(r.usage.readingAt).toBeGreaterThanOrEqual(before)
    expect(helperRuns(t.h).map((x) => x.home)).toEqual([managedHome(realmOf(t.h, a))])
    // Its lease is let go once the helper has ended.
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
  })

  // P3.14 (ADR-023): the credits count of a fresh read is shown with it. The
  // read, the helper's messages and the schema checks are exactly as before.
  it('a fresh read shows the credits of the answer\'s own rateLimits, in the view the page draws', async () => {
    const t = await setup()
    t.use(appServer({ credits: { hasCredits: true, unlimited: false, balance: '1250.0000000000' } }))
    const a = await addCodexAccount(t.h, 'A')
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(r).toMatchObject({ ok: true, usage: { status: 'ok', source: 'read', credits: { hasCredits: true, unlimited: false, balance: 1250 } } })
    // The same one read, the same three messages.
    expect(helperRuns(t.h)).toHaveLength(1)
  })

  it('credits of the wrong shape are not shown, and the reading still is; a per-limit entry\'s credits are never shown', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    for (const helper of [appServer({ credits: { hasCredits: 'yes', unlimited: false, balance: '5' } }), appServer({ credits: 'junk' }), appServer({ mapCredits: { hasCredits: true, unlimited: true, balance: '999' } })]) {
      t.use(helper)
      const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
      if (!r.ok) throw new Error(r.code)
      expect(r.usage).toMatchObject({ status: 'ok', source: 'read' })
      expect(Object.prototype.hasOwnProperty.call(r.usage, 'credits')).toBe(false)
      // A Retry reads again (the floor is off here), so each helper is asked.
      await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    }
    expect(helperRuns(t.h)).toHaveLength(3)
  })

  it('a read whose answer has no credits shows a view with no credits key', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    if (!r.ok) throw new Error(r.code)
    expect(r.usage.source).toBe('read')
    expect(Object.prototype.hasOwnProperty.call(r.usage, 'credits')).toBe(false)
  })

  it('a failed read falls to the last-seen reading, and its credits come with it', async () => {
    const t = await setup()
    t.use(appServer({ error: { code: -32603, message: 'backend' } }))
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 37, { has_credits: true, unlimited: false, balance: '88.5' })
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(r).toMatchObject({ ok: true, usage: { source: 'last-seen', credits: { hasCredits: true, unlimited: false, balance: 88.5 } } })
  })

  it('Codex off or not answered: no helper, no discovery', async () => {
    for (const pref of ['off', 'undecided'] as const) {
      const t = await setup()
      const a = await addCodexAccount(t.h, 'A')
      t.setCodex(pref)
      const discoveries = t.h.discoveries()
      await stream(t)
      await t.h.service.readAccountUsage({ accountId: a }, READ)
      expect(helperRuns(t.h), pref).toEqual([])
      expect(t.h.discoveries(), pref).toBe(discoveries)
    }
  })

  it('an API-key account and this computer\'s own Codex folder are never read', async () => {
    const t = await setup()
    const k = await addCodexAccount(t.h, 'Key', 'apiKey')
    t.h.signedIn.set(EXT_HOME.toLowerCase(), 'chatgpt')
    const adopted = await t.h.service.adoptExternalDefault({ providerId: 'codex' })
    if (!adopted.ok) throw new Error(adopted.code)
    t.fs.rollout(`${EXT_HOME}\\sessions`, 64)
    const leasedExt = readLeases(t.h, adopted.accountId)
    const leasedKey = readLeases(t.h, k)
    const s = await stream(t)
    expect(s.got.map((v) => [v.accountId, v.status, v.source])).toEqual(expect.arrayContaining([[k, 'per-token', undefined], [adopted.accountId, 'ok', 'last-seen']]))
    expect(await t.h.service.readAccountUsage({ accountId: adopted.accountId }, READ)).toMatchObject({ ok: true, usage: { source: 'last-seen' } })
    // #904: its view says main reads it no afresh, so no Refresh is offered.
    expect(s.got.find((v) => v.accountId === adopted.accountId)).toMatchObject({ readable: false })
    expect(helperRuns(t.h)).toEqual([])
    // Not even tried: no lease was taken for a read of either.
    expect(leasedExt()).toBe(false)
    expect(leasedKey()).toBe(false)
    // Not even when its record says it signs in with ChatGPT: the folder is
    // the user's own, whatever the method on record.
    const r = await t.h.store.mutate((d) => ({ ok: true, doc: { ...d, accounts: d.accounts.map((x) => (x.id === adopted.accountId ? { ...x, authMethod: 'browser' as const, lastKnownAuthState: 'signed-in' as const } : x)) } }))
    expect(r.ok).toBe(true)
    await t.h.service.readAccountUsage({ accountId: adopted.accountId }, READ)
    expect(leasedExt()).toBe(false)
  })

  it('an open account (a session, a review or a sign-in on it) is never read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    for (const kind of ['session', 'review', 'sign-in'] as const) {
      const lease = t.h.leases.add(a, 'codex', { kind, ownerId: `${kind}-1` })
      if (!lease.ok) throw new Error('lease')
      await t.h.service.readAccountUsage({ accountId: a }, READ)
      await stream(t)
      lease.lease.release()
    }
    expect(helperRuns(t.h)).toEqual([])
  })

  it('a signed-out or inactive account is never read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const b = await addCodexAccount(t.h, 'B')
    t.h.signedIn.delete(managedHome(realmOf(t.h, a)).toLowerCase())
    expect((await t.h.service.refreshStatus({ accountId: a })).ok).toBe(true)
    expect((await t.h.service.setLifecycle({ accountId: b, lifecycle: 'inactive' })).ok).toBe(true)
    await stream(t)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toEqual([])
  })

  it('an account whose new sign-in could not be recorded is never read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    // Signed out, so the new sign-in runs in its own realm (P3.3: one that is
    // signed in is staged, and a record that cannot be written leaves it on
    // its own sign-in, unchanged). The login works; recording it does not.
    expect(await t.h.service.logout({ accountId: a })).toEqual({ ok: true, state: 'signed-out' })
    t.h.port.failWrites = [t.h.port.writes + 1]
    expect((await t.h.service.signInAgain({ sameAccount: true, accountId: a, method: 'browser' }, 1)).ok).toBe(false)
    // The record still says signed out, but the realm is signed in now: made
    // to say signed in by hand, the unrecorded sign-in still keeps it unread.
    const recorded = await t.h.store.mutate((d, now) => recordAuthCheck(d, a, { state: 'signed-in' }, now))
    expect(recorded.ok).toBe(true)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await stream(t)
    expect(helperRuns(t.h)).toEqual([])
  })

  it('an account whose sign-in method or state is not known is never read', async () => {
    for (const over of [{ authMethod: 'unknown' as const }, { lastKnownAuthState: 'unknown' as const }, { lastKnownAuthState: 'expired' as const }]) {
      const t = await setup()
      const a = await addCodexAccount(t.h, 'A')
      const r = await t.h.store.mutate((d) => ({ ok: true, doc: { ...d, accounts: d.accounts.map((x) => (x.id === a ? { ...x, ...over } : x)) } }))
      expect(r.ok).toBe(true)
      await t.h.service.readAccountUsage({ accountId: a }, READ)
      expect(helperRuns(t.h), JSON.stringify(over)).toEqual([])
    }
  })

  it('a package with no read is never asked (the port decides, not the provider\'s name)', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    delete (t.h.codex.usage as { read?: unknown }).read
    const leased = readLeases(t.h, a)
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { status: 'no-session-yet' } })
    expect(helperRuns(t.h)).toEqual([])
    expect(leased()).toBe(false)
  })

  it('a blocked account is never read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const blocked = await t.h.store.mutate((d) => ({ ok: true, doc: { ...d, accounts: d.accounts.map((x) => (x.id === a ? { ...x, operationalState: 'blocked' as const } : x)) } }))
    expect(blocked.ok).toBe(true)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toEqual([])
  })

  it('a CLI newer than the tested range is read like any other (#904)', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ version: '0.999.0', percent: 12 }))
    t.h.state.cliVersion = 'codex-cli 0.999.0'
    await t.h.service.discover('codex')
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(r).toMatchObject({ ok: true, usage: { status: 'ok', source: 'read', buckets: [expect.objectContaining({ percent: 12 })] } })
    expect(helperRuns(t.h)).toHaveLength(1)
  })

  it('a too-old or unknown CLI is never read: the last-seen reading, with its time', async () => {
    for (const version of ['codex-cli 0.100.0', 'codex-cli banana']) {
      const t = await setup()
      const a = await addCodexAccount(t.h, 'A')
      t.fs.rollout(sessionsOf(t.h, a), 33)
      t.h.state.cliVersion = version
      await t.h.service.discover('codex')
      const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
      expect(r, version).toMatchObject({ ok: true, usage: { status: 'ok', source: 'last-seen', readingAt: Date.parse('2026-09-20T09:00:01Z') } })
      expect(helperRuns(t.h), version).toEqual([])
    }
  })

  it('the rule is asked once more right before the helper starts: Codex switched off meanwhile starts nothing', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const has = t.h.state.envFile.has.bind(t.h.state.envFile)
    t.h.state.envFile.has = (home: string) => { t.setCodex('off'); return has(home) }
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toEqual([])
  })

  // MP7 round 1, C-F2: at the moment of the spawn, the record too.
  it('the rule is asked once more right before the helper starts: a record that no longer allows a read starts nothing', async () => {
    for (const over of [{ authMethod: 'apiKey' as const }, { lastKnownAuthState: 'signed-out' as const }, { operationalState: 'blocked' as const }]) {
      const t = await setup()
      const a = await addCodexAccount(t.h, 'A')
      const has = t.h.state.envFile.has.bind(t.h.state.envFile)
      const current = t.h.store.current.bind(t.h.store)
      t.h.state.envFile.has = (home: string) => {
        // Between the lease and the spawn, the record changes (a check that
        // did not settle the read).
        const doc = current()!
        t.h.store.current = () => ({ ...doc, accounts: doc.accounts.map((x) => (x.id === a ? { ...x, ...over } : x)) })
        return has(home)
      }
      await t.h.service.readAccountUsage({ accountId: a }, READ)
      expect(helperRuns(t.h), JSON.stringify(over)).toEqual([])
    }
  })

  it('the rule is asked once more right before the helper starts: an account opened meanwhile is not read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    // The package's own checks run between the lease and the spawn; a
    // session takes the account there.
    const has = t.h.state.envFile.has.bind(t.h.state.envFile)
    let taken = false
    t.h.state.envFile.has = (home: string) => {
      if (!taken) { taken = true; t.h.leases.add(a, 'codex', { kind: 'session', ownerId: 'late' }) }
      return has(home)
    }
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(taken).toBe(true)
    expect(r).toMatchObject({ ok: true, usage: { status: 'no-session-yet' } })
    expect(helperRuns(t.h)).toEqual([])
  })
})

describe('how often (ADR-022, bound 7)', () => {
  it('a stream reuses a reading under a minute old; a card\'s Retry reads again', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    await stream(t)
    await until(() => t.h.leases.count(a) === 0, 'the first read to end')
    const again = await stream(t)
    expect(again.got.map((v) => v.source)).toEqual(['read'])
    expect(helperRuns(t.h)).toHaveLength(1)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toHaveLength(2)
  })

  it('a reading older than a minute is read again', async () => {
    let now = 1_000_000
    const helper = appServer()
    const h = await harness({ script: { [HELPER_ARGS]: (r) => helper.fn(r) }, usageReads: { gapMs: 0, now: () => now } })
    const a = await addCodexAccount(h, 'A')
    const run = () => h.service.streamAccountUsage({ providerId: 'codex' }, () => {}, { read: true })
    await run()
    await until(() => h.leases.count(a) === 0, 'the read to end')
    now += 59_999
    await run()
    expect(helper.seen).toHaveLength(1)
    now += 1
    await run()
    expect(helper.seen).toHaveLength(2)
  })

  it('a clock that went back never shows a kept reading, and never makes a read wait more than one gap', async () => {
    let now = 5_000_000
    const t = await setup({ gapMs: 40, now: () => now })
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    now -= 1_000_000
    const started = Date.now()
    const s = await stream(t)
    expect(s.got.map((v) => v.source)).toEqual(['read'])
    expect(helperRuns(t.h)).toHaveLength(2)
    expect(Date.now() - started).toBeLessThan(1500)
  }, 3000)

  it('reads run one after another, the next one only after the gap since the last one ended', async () => {
    const t = await setup({ gapMs: 150 })
    await addCodexAccount(t.h, 'A')
    await addCodexAccount(t.h, 'B')
    await stream(t)
    const [first, second] = t.helper().seen
    expect(first.endedAt).toBeDefined()
    expect(second.at - first.endedAt!).toBeGreaterThanOrEqual(140)
  })

  it('two asks for one account share one read', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const [x, y] = await Promise.all([t.h.service.readAccountUsage({ accountId: a }, READ), t.h.service.readAccountUsage({ accountId: a }, READ)])
    expect(x).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(y).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(1)
  })

  it(`after ${USAGE_READ_TRANSIENT_LIMIT} transient failures in one stream, the rest show their last-seen reading without trying`, async () => {
    const t = await setup()
    t.use(appServer({ error: { code: -32000, message: 'failed to fetch codex rate limits' } }))
    const ids: string[] = []
    for (const n of ['A', 'B', 'C', 'D', 'E']) ids.push(await addCodexAccount(t.h, n))
    for (const id of ids) t.fs.rollout(sessionsOf(t.h, id), 12)
    const s = await stream(t)
    expect(s.got.map((v) => v.source)).toEqual(ids.map(() => 'last-seen'))
    expect(helperRuns(t.h)).toHaveLength(USAGE_READ_TRANSIENT_LIMIT)
    // The next stream tries again.
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(USAGE_READ_TRANSIENT_LIMIT * 2)
  })

  it('a CLI that answered unsupported is not asked again; a transient failure is', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ error: { code: -32000, message: 'chatgpt authentication required to read rate limits' } }))
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toHaveLength(2)
    t.use(appServer({ error: { code: -32601, message: 'method not found' } }))
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(3)
  })
})

describe('what stops a read, and what waits for one (#49)', () => {
  async function inFlight(o: HelperOpts = {}) {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 18)
    let releaseKill: () => void = () => {}
    const kill = new Promise<void>((r) => { releaseKill = r })
    t.use(appServer({ hold: true, kill, ...o }))
    const stop = new AbortController()
    const streaming = stream(t, { signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the helper to start')
    return { t, a, stop, streaming, releaseKill, run: t.helper().seen[0] }
  }

  it('the page closing stops the read under way, and the stream with it', async () => {
    const f = await inFlight()
    f.stop.abort()
    f.releaseKill()
    const s = await f.streaming
    expect(f.run.stopped).toBe(true)
    expect(s.got).toEqual([])
    expect(s.r).toEqual({ ok: true, provider: 'on', accounts: 0 })
    await until(() => f.t.h.leases.count(f.a) === 0, 'the read lease to go')
  })

  it('a launch stops the read and starts only once its process chain has ended', async () => {
    const f = await inFlight()
    let launched = false
    const launch = f.t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: f.a, ownerId: 'sess-1' }).then((r) => { launched = true; return r })
    await until(() => f.run.stopped, 'the read to be stopped')
    for (let i = 0; i < 20; i++) await tick()
    expect(launched).toBe(false)
    f.releaseKill()
    const r = await launch
    expect(r.ok).toBe(true)
    // The read's lease went before the launch went on: only the session's is left.
    expect(f.t.h.leases.describe(f.a)).toMatchObject({ session: 1, operation: 0 })
    await f.streaming
  })

  it('a sign-out stops the read, waits for it, and is never refused as in use', async () => {
    const f = await inFlight()
    const out = f.t.h.service.logout({ accountId: f.a })
    await until(() => f.run.stopped, 'the read to be stopped')
    f.releaseKill()
    expect(await out).toEqual({ ok: true, state: 'signed-out' })
    await f.streaming
  })

  it('an inactivate stops the read, waits for it, and is never refused as in use', async () => {
    const f = await inFlight()
    const parked = f.t.h.service.setLifecycle({ accountId: f.a, lifecycle: 'inactive' })
    await until(() => f.run.stopped, 'the read to be stopped')
    f.releaseKill()
    expect(await parked).toEqual({ ok: true })
    await f.streaming
    // Made active again, it is read again: nothing is left settling it.
    expect(await f.t.h.service.setLifecycle({ accountId: f.a, lifecycle: 'active' })).toEqual({ ok: true })
    f.t.use(appServer())
    expect(await f.t.h.service.readAccountUsage({ accountId: f.a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
  })

  it('signing in again stops the read and waits for it', async () => {
    const f = await inFlight()
    const again = f.t.h.service.signInAgain({ sameAccount: true, accountId: f.a, method: 'browser' }, 1)
    await until(() => f.run.stopped, 'the read to be stopped')
    f.releaseKill()
    expect(await again).toMatchObject({ ok: true, state: 'signed-in' })
    await f.streaming
  })

  it('no read starts on an account while a sign-out settles it, and a kept reading is dropped', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    expect(await t.h.service.logout({ accountId: a })).toEqual({ ok: true, state: 'signed-out' })
    // Signed in again: the reading kept from before is not shown again.
    t.h.signedIn.set(managedHome(realmOf(t.h, a)).toLowerCase(), 'chatgpt')
    expect((await t.h.service.refreshStatus({ accountId: a })).ok).toBe(true)
    const runs = helperRuns(t.h).length
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(runs + 1)
  })
})

describe('a read that waits its turn', () => {
  /** A's read answers only once `openA` is called; B's is asked meanwhile. */
  async function queued(o: { bSignal?: AbortSignal } = {}) {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const b = await addCodexAccount(t.h, 'B')
    let openA: () => void = () => {}
    t.use(appServer({ gate: new Promise<void>((r) => { openA = r }) }))
    let bLeased = false
    t.h.leases.subscribe((id) => { if (id === b && t.h.leases.countKind(b, 'operation') > 0) bLeased = true })
    const waiting = () => (t.h.service as unknown as { usageReads: Map<string, unknown> }).usageReads.has(b)
    const readA = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.helper().seen.length === 1, 'A to start')
    t.use(appServer())
    const readB = o.bSignal
      ? t.h.service.readAccountUsage({ accountId: b }, { read: true, signal: o.bSignal })
      : t.h.service.readAccountUsage({ accountId: b }, READ)
    await until(waiting, 'B to wait its turn')
    return { t, a, b, readA, readB, openA, bLeased: () => bLeased, resetB: () => { bLeased = false } }
  }

  it('waits for the read before it, and then runs', async () => {
    const q = await queued()
    expect(helperRuns(q.t.h)).toHaveLength(1)
    q.openA()
    await q.readA
    expect(await q.readB).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(q.t.h).map((r) => r.home)).toEqual([managedHome(realmOf(q.t.h, q.a)), managedHome(realmOf(q.t.h, q.b))])
  })

  it('stopped while it waits (the page closed): no lease, nothing started', async () => {
    const stop = new AbortController()
    const q = await queued({ bSignal: stop.signal })
    stop.abort()
    q.openA()
    await q.readA
    await q.readB
    for (let i = 0; i < 10; i++) await tick()
    expect(q.bLeased()).toBe(false)
    expect(helperRuns(q.t.h)).toHaveLength(1)
  })

  it('signed out while it waited: its record is asked again under the lock, and no lease is taken', async () => {
    const q = await queued()
    q.t.h.signedIn.delete(managedHome(realmOf(q.t.h, q.b)).toLowerCase())
    expect((await q.t.h.service.refreshStatus({ accountId: q.b })).ok).toBe(true)
    // The status check took its own lease; the read's is what counts here.
    q.resetB()
    q.openA()
    await q.readA
    await q.readB
    for (let i = 0; i < 10; i++) await tick()
    expect(q.bLeased()).toBe(false)
    expect(helperRuns(q.t.h)).toHaveLength(1)
  })

  it('Codex switched off, or the account opened, while it waited: no lease, nothing started', async () => {
    for (const change of ['off', 'open'] as const) {
      const q = await queued()
      if (change === 'off') q.t.setCodex('off')
      else q.t.h.leases.add(q.b, 'codex', { kind: 'session', ownerId: 'sess-late' })
      q.openA()
      await q.readA
      await q.readB
      for (let i = 0; i < 10; i++) await tick()
      expect(q.bLeased(), change).toBe(false)
      expect(helperRuns(q.t.h), change).toHaveLength(1)
    }
  })
})

describe('settling an account (#49): what is kept, what is bounded', () => {
  it('a read asked for while a sign-out settles the account is not started, so the sign-out is never refused as in use', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const exclusive = t.h.store.exclusive.bind(t.h.store)
    let first = true
    t.h.store.exclusive = (<R>(fn: () => R | Promise<R>) => {
      if (!first) return exclusive(fn)
      first = false
      // The sign-out's hold: a read is asked for first, with the lock free.
      const asked = t.h.service.readAccountUsage({ accountId: a }, READ)
      return asked.then(() => exclusive(fn))
    }) as typeof t.h.store.exclusive
    expect(await t.h.service.logout({ accountId: a })).toEqual({ ok: true, state: 'signed-out' })
    expect(helperRuns(t.h)).toEqual([])
  })

  it('a reading that lands while a sign-out settles the account is shown once and never kept', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    let letExit: () => void = () => {}
    t.use(appServer({ exitGate: new Promise<void>((r) => { letExit = r }) }))
    const retry = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.helper().seen[0]?.stdinClosed === true, 'the read to be answered')
    const out = t.h.service.logout({ accountId: a })
    expect(await retry).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(await out).toEqual({ ok: true, state: 'signed-out' })
    letExit()
    t.h.signedIn.set(managedHome(realmOf(t.h, a)).toLowerCase(), 'chatgpt')
    expect((await t.h.service.refreshStatus({ accountId: a })).ok).toBe(true)
    t.use(appServer())
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(2)
  })

  // A launch keeps what is held, but a reading still landing as it settles is not taken.
  it('a reading that lands while a launch settles the account is not kept, and the one held before still is', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ percent: 30 }))
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    let letExit: () => void = () => {}
    t.use(appServer({ percent: 60, exitGate: new Promise<void>((r) => { letExit = r }) }))
    const retry = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.helper().seen[0]?.stdinClosed === true, 'the read to be answered')
    const launch = t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: a, ownerId: 'sess-1' })
    expect(await retry).toMatchObject({ ok: true, usage: { source: 'read' } })
    letExit()
    expect((await launch).ok).toBe(true)
    expect((await t.h.service.heldUsage(a)).map((r) => r.buckets[0].percent)).toEqual([30])
  })

  it('a package read that never answers, even when stopped, never holds a launch forever', async () => {
    const t = await setup({ settleMaxMs: 60 })
    const a = await addCodexAccount(t.h, 'A')
    let asked = false
    ;(t.h.codex.usage as { read?: unknown }).read = () => { asked = true; return new Promise(() => {}) }
    void t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => asked, 'the read to be asked')
    const launched = await t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: a, ownerId: 'sess-1' })
    expect(launched.ok).toBe(true)
  })

  it('a helper whose kill never finishes holds nothing forever: the launch goes on at the bound, and the read\'s lease is let go', async () => {
    const t = await setup({ settleMaxMs: 60 })
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ hold: true, kill: new Promise<void>(() => {}) }))
    const reading = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.helper().seen.length === 1, 'the helper to start')
    const launched = await t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: a, ownerId: 'sess-1' })
    expect(launched.ok).toBe(true)
    await reading
    await until(() => t.h.leases.countKind(a, 'operation') === 0, 'the read lease to go')
  })
})

// MP8 round 2 (spec S1, ADR-022 bound 7; C-M1; Q1; C-N1; Q3).
describe('MP8 round 2: only the page\'s own asks read; what a stopped read leaves', () => {
  it('a stream or a one-account view that is not the page\'s own ask starts no read: a kept reading, else the last-seen one', async () => {
    let now = 1_000_000
    const t = await setup({ now: () => now })
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 12)
    // Never read: the last-seen reading, no helper.
    expect(await t.h.service.readAccountUsage({ accountId: a })).toMatchObject({ ok: true, usage: { source: 'last-seen' } })
    const quiet = await t.h.service.streamAccountUsage({ providerId: 'codex' }, () => {}, {})
    expect(quiet).toMatchObject({ ok: true, accounts: 1 })
    expect(helperRuns(t.h)).toEqual([])
    // Read once by the page: kept, and shown by a quiet reload within the minute.
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    const got: ProviderAccountUsageView[] = []
    await t.h.service.streamAccountUsage({ providerId: 'codex' }, (v) => got.push(v), { read: false })
    expect(got.map((v) => v.source)).toEqual(['read'])
    // Past the minute, and hours on, the kept
    // reading is still shown (the background check keeps one hours apart)
    // while no newer session reading exists; still no read.
    now += 60_001
    expect(await t.h.service.readAccountUsage({ accountId: a }, { read: false })).toMatchObject({ ok: true, usage: { source: 'read' } })
    now += 5 * 3_600_000
    expect(await t.h.service.readAccountUsage({ accountId: a }, { read: false })).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(1)
  })

  it('a Retry shows a reading under ten seconds old again, and reads afresh after', async () => {
    let now = 5_000_000
    const t = await setup({ now: () => now, retryFloorMs: 10_000 })
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    now += 9_999
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(1)
    now += 2
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toHaveLength(2)
  })

  it('a newer ask does not join a stopped read: it queues a new one after it', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    let endKill: () => void = () => {}
    t.use(appServer({ hold: true, kill: new Promise<void>((r) => { endKill = r }) }))
    const stop = new AbortController()
    const first = t.h.service.readAccountUsage({ accountId: a }, { read: true, signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the first helper')
    stop.abort()
    t.use(appServer())
    const second = t.h.service.readAccountUsage({ accountId: a }, READ)
    await first
    for (let i = 0; i < 10; i++) await tick()
    // The first helper's chain has not ended: the new read waits for it.
    expect(t.helper().seen).toHaveLength(0)
    endKill()
    expect(await second).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(2)
  })

  it('the read queued behind a stopped one is the one a sign-out stops and waits for', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    let endFirstKill: () => void = () => {}
    t.use(appServer({ hold: true, kill: new Promise<void>((r) => { endFirstKill = r }) }))
    const stop = new AbortController()
    const first = t.h.service.readAccountUsage({ accountId: a }, { read: true, signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the first helper')
    stop.abort()
    // The second read holds its helper until stopped.
    t.use(appServer({ hold: true }))
    const second = t.h.service.readAccountUsage({ accountId: a }, READ)
    await first
    endFirstKill()
    await until(() => t.helper().seen.length === 1, 'the second helper')
    // The first run's end must not have forgotten the second: the sign-out
    // stops it and is not refused as in use.
    expect(await t.h.service.logout({ accountId: a })).toEqual({ ok: true, state: 'signed-out' })
    expect(t.helper().seen[0].stopped).toBe(true)
    await second
  })

  it('stopped reads never count toward a stream\'s three-failure stop', async () => {
    const t = await setup()
    const ids: string[] = []
    for (const n of ['A', 'B', 'C', 'D']) ids.push(await addCodexAccount(t.h, n))
    // The first three reads are stopped by a launch on their account.
    t.use(appServer({ hold: true }))
    const launched: Array<Promise<unknown>> = []
    const watcher = setInterval(() => {
      const seen = t.helper().seen
      const last = seen.at(-1)
      if (last && !last.stopped && launched.length < 3 && launched.length < seen.length) {
        const accountId = ids[launched.length]
        launched.push(t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: accountId, ownerId: `sess-${accountId}` }))
        if (launched.length === 3) t.use(appServer())
      }
    }, 2)
    try {
      const s = await stream(t)
      expect(s.got.map((v) => v.source)).toEqual([undefined, undefined, undefined, 'read'])
    } finally {
      clearInterval(watcher)
    }
    await Promise.all(launched)
  })

  it('the record is asked right before the spawn: an account made inactive, or its realm retired, starts nothing', async () => {
    for (const change of ['account', 'realm'] as const) {
      const t = await setup()
      const a = await addCodexAccount(t.h, 'A')
      const has = t.h.state.envFile.has.bind(t.h.state.envFile)
      const current = t.h.store.current.bind(t.h.store)
      t.h.state.envFile.has = (home: string) => {
        const doc = current()!
        const realmId = realmOf(t.h, a)
        t.h.store.current = () => change === 'account'
          ? { ...doc, accounts: doc.accounts.map((x) => (x.id === a ? { ...x, lifecycle: 'inactive' as const } : x)) }
          : { ...doc, realms: doc.realms.map((x) => (x.id === realmId ? { ...x, lifecycle: 'retired' as const } : x)) }
        return has(home)
      }
      await t.h.service.readAccountUsage({ accountId: a }, READ)
      expect(helperRuns(t.h), change).toEqual([])
    }
  })

  it('a lifecycle change naming no account settles nothing', async () => {
    const t = await setup()
    const svc = t.h.service as unknown as { usageEpoch: Map<string, number>; usageBarred: Map<string, number> }
    expect(await t.h.service.setLifecycle({ accountId: 'acct-' + 'f'.repeat(32), lifecycle: 'inactive' })).toMatchObject({ ok: false, code: 'not-found' })
    expect(svc.usageEpoch.size).toBe(0)
    expect(svc.usageBarred.size).toBe(0)
  })
})

// MP8 round 3 (lens C, C-F1; the Retry floor after a failure).
describe('MP8 round 3: every chain is waited for; a failed read and the Retry floor', () => {
  it('a launch waits for a stopped read still being killed, not only for the read that replaced it', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    let endKill: () => void = () => {}
    t.use(appServer({ hold: true, kill: new Promise<void>((r) => { endKill = r }) }))
    const stop = new AbortController()
    const first = t.h.service.readAccountUsage({ accountId: a }, { read: true, signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the first helper')
    // The page closes mid-read: the helper's chain is still being killed.
    stop.abort()
    await first
    // The page opens again: a new read queues behind that chain.
    t.use(appServer())
    const second = t.h.service.readAccountUsage({ accountId: a }, READ)
    for (let i = 0; i < 5; i++) await tick()
    let launched = false
    const launch = t.h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: a, ownerId: 'sess-A' }).then((r) => { launched = true; return r })
    for (let i = 0; i < 20; i++) await tick()
    // Bound 2: nothing runs beside the first chain.
    expect(launched).toBe(false)
    endKill()
    expect(await launch).toMatchObject({ ok: true })
    await second
    expect(helperRuns(t.h)).toHaveLength(1)
    // Every run ended: none is still tracked.
    await until(() => !(t.h.service as unknown as { usageRunsLive: Map<string, unknown> }).usageRunsLive.has(a), 'the runs to be forgotten')
  })

  it('the quit stops a stopped read still ending as well as the one that replaced it', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ hold: true, kill: new Promise<void>(() => {}) }))
    const stop = new AbortController()
    const first = t.h.service.readAccountUsage({ accountId: a }, { read: true, signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the first helper')
    stop.abort()
    await first
    const svc = t.h.service as unknown as { usageRunsLive: Map<string, Set<{ stop: AbortController }>> }
    t.use(appServer())
    const second = t.h.service.readAccountUsage({ accountId: a }, READ)
    for (let i = 0; i < 5; i++) await tick()
    const live = [...(svc.usageRunsLive.get(a) ?? [])]
    expect(live).toHaveLength(2)
    t.h.service.stopUsageReads()
    expect(live.every((r) => r.stop.signal.aborted)).toBe(true)
    await second
  })

  it('a Retry under the floor after a failed read reads nothing new; past the floor it reads again; opening the page is no Retry', async () => {
    let now = 7_000_000
    const t = await setup({ now: () => now, retryFloorMs: 10_000 })
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ error: { code: -32600, message: 'codex account authentication required to read rate limits' } }))
    const failed = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(failed).toMatchObject({ ok: true })
    expect(failed.ok && failed.usage.source).not.toBe('read')
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    expect(helperRuns(t.h)).toHaveLength(1)
    t.use(appServer())
    now += 9_999
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(helperRuns(t.h)).toHaveLength(1)
    // The page opening is not a Retry: it reads.
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(2)
    await until(() => t.h.leases.count(a) === 0, 'the stream read to end')
    // A failure again, then past the floor: a Retry reads.
    t.use(appServer({ error: { code: -32603, message: 'internal error' } }))
    now += 60_001
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    expect(helperRuns(t.h)).toHaveLength(3)
    t.use(appServer())
    now += 10_001
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(4)
  })

  it('a stopped read is no failure: a Retry right after it reads', async () => {
    const now = 8_000_000
    const t = await setup({ now: () => now, retryFloorMs: 10_000 })
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ hold: true }))
    const stop = new AbortController()
    const first = t.h.service.readAccountUsage({ accountId: a }, { read: true, signal: stop.signal })
    await until(() => t.helper().seen.length === 1, 'the first helper')
    stop.abort()
    await first
    await until(() => t.h.leases.count(a) === 0, 'the stopped read to end')
    t.use(appServer())
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(2)
  })

  it('a settle forgets a failed read: a Retry after it reads', async () => {
    const now = 9_000_000
    const t = await setup({ now: () => now, retryFloorMs: 10_000 })
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ error: { code: -32603, message: 'internal error' } }))
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    expect((await t.h.service.setLifecycle({ accountId: a, lifecycle: 'inactive' })).ok).toBe(true)
    expect((await t.h.service.setLifecycle({ accountId: a, lifecycle: 'active' })).ok).toBe(true)
    t.use(appServer())
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'read' } })
    expect(helperRuns(t.h)).toHaveLength(2)
  })
})

describe('the app quitting (MP7 round 1)', () => {
  it('stops every read under way at once, and none starts again', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.use(appServer({ hold: true }))
    const reading = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.helper().seen.length === 1, 'the helper to start')
    t.h.service.stopUsageReads()
    expect(t.helper().seen[0].stopped).toBe(true)
    await reading
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    t.use(appServer())
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await stream(t)
    expect(helperRuns(t.h)).toHaveLength(1)
  })
})

describe('the plan a reading names', () => {
  it('an open session\'s figure records its plan too', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.h.leases.add(a, 'codex', { kind: 'session', ownerId: 'sess-1' })
    t.live.record(sessionsOf(t.h, a), { limits: [{ limitId: 'codex', limitName: null, readingAt: 1234, primary: { windowMinutes: 300, usedPercent: 52, resetsAt: null }, secondary: null }], planType: 'team', readingAt: 1234 })
    expect(await t.h.service.readAccountUsage({ accountId: a }, READ)).toMatchObject({ ok: true, usage: { source: 'live', planLabel: 'Team' } })
    expect(t.h.doc().accounts.find((x) => x.id === a)!.planLabel).toBe('Team')
    expect(helperRuns(t.h)).toEqual([])
  })

  it('the same plan, or none, does not take the registry lock to write', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    const mutate = t.h.store.mutate.bind(t.h.store)
    let writes = 0
    t.h.store.mutate = ((fn) => { writes++; return mutate(fn) }) as typeof t.h.store.mutate
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    t.use(appServer({ plan: 'not-a-known-plan' }))
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(writes).toBe(0)
  })

  it('is recorded when it changes, and not written again when it does not', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(t.h.doc().accounts.find((x) => x.id === a)!.planLabel).toBe('Pro')
    const writes = t.h.port.writes
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(t.h.port.writes).toBe(writes)
    t.use(appServer({ plan: 'plus' }))
    await until(() => t.h.leases.count(a) === 0, 'the read to end')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(t.h.doc().accounts.find((x) => x.id === a)!.planLabel).toBe('Plus')
  })

  it('a last-seen reading never writes it', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 40)
    t.use(appServer({ error: { code: -32000, message: 'offline' } }))
    const r = await t.h.service.readAccountUsage({ accountId: a }, READ)
    expect(r).toMatchObject({ ok: true, usage: { source: 'last-seen', planLabel: 'Plus' } })
    expect(t.h.doc().accounts.find((x) => x.id === a)!.planLabel).toBeUndefined()
  })
})

// The page never starts a Codex read; the
// background check in main (account-usage.ts) reads idle accounts through
// backgroundUsageCandidates / backgroundUsageRead, the MP8 read unchanged:
// a usage read only, under the account's own lease, its helper's end waited
// for. An account in use is never a candidate and never read; one whose
// latest session reading is young enough is not read; a reading is shown by
// the page from then on, until a newer one.
describe('#509: the background check reads idle Codex accounts; the page does not', () => {
  const HOUR = 3_600_000

  it('an idle signed-in account is a candidate; one in use, an API-key one, or any while Codex is off is not', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const k = await addCodexAccount(t.h, 'Key', 'apiKey')
    expect(t.h.service.backgroundUsageCandidates()).toEqual([a])
    const lease = t.h.leases.add(a, 'codex', { kind: 'session', ownerId: 'sess-1' })
    expect(t.h.service.backgroundUsageCandidates()).toEqual([])
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('skipped')
    expect(helperRuns(t.h)).toEqual([])
    if (lease.ok) lease.lease.release()
    t.setCodex('off')
    expect(t.h.service.backgroundUsageCandidates()).toEqual([])
    expect(k).toBeTruthy()
  })

  it('a read: one helper run, the reading kept and shown by the page hours on with no read of its own', async () => {
    let now = 7_000_000
    const t = await setup({ now: () => now })
    const a = await addCodexAccount(t.h, 'A')
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('ok')
    expect(helperRuns(t.h)).toHaveLength(1)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(t.h.service.backgroundUsageLastAt(a)).not.toBeNull()
    now += 5 * HOUR
    const got: ProviderAccountUsageView[] = []
    await t.h.service.streamAccountUsage({ providerId: 'codex' }, (v) => got.push(v), {})
    expect(got.map((v) => v.source)).toEqual(['read'])
    expect(helperRuns(t.h)).toHaveLength(1)
  })

  it('an account whose latest session reading is younger than the interval is not read', async () => {
    const seenAt = Date.parse('2026-09-20T09:00:01Z')
    const t = await setup({ now: () => seenAt + HOUR })
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 12)
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('skipped')
    expect(helperRuns(t.h)).toEqual([])
    expect(t.h.service.backgroundUsageLastAt(a)).toBe(seenAt)
  })

  it('a session reading newer than the kept one wins on the page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // The read happens before the session's reading (2026-09-20 09:00).
      vi.setSystemTime(Date.parse('2026-09-01T09:00:00Z'))
      const t = await setup({ now: () => Date.parse('2026-09-01T09:00:00Z') })
      const a = await addCodexAccount(t.h, 'A')
      expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('ok')
      await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
      expect((await t.h.service.readAccountUsage({ accountId: a })).ok).toBe(true)
      expect(await t.h.service.readAccountUsage({ accountId: a })).toMatchObject({ ok: true, usage: { source: 'read' } })
      t.fs.rollout(sessionsOf(t.h, a), 12)
      expect(await t.h.service.readAccountUsage({ accountId: a })).toMatchObject({ ok: true, usage: { source: 'last-seen' } })
      expect(helperRuns(t.h)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a failed read keeps the last-seen reading with its time', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    t.fs.rollout(sessionsOf(t.h, a), 12)
    t.use(appServer({ error: { code: -32000, message: 'unavailable' } }))
    const r = await t.h.service.backgroundUsageRead(a, 0)
    expect(['transient', 'failed']).toContain(r)
    expect(await t.h.service.readAccountUsage({ accountId: a })).toMatchObject({ ok: true, usage: { source: 'last-seen' } })
  })

  // #929: the check pauses for it as for a rate limit, which holds a Refresh too.
  it('a read the service answers with HTTP 429 comes to a rate limit; any other error answer does not', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const answered = async (status: string) => {
      t.use(appServer({ error: { code: -32603, message: `failed to fetch codex rate limits: GET https://chatgpt.com/backend-api/wham/usage failed: ${status}; content-type=application/json; body={}` } }))
      return t.h.service.backgroundUsageRead(a, 0)
    }
    expect(await answered('429 Too Many Requests')).toBe('rate-limited')
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(await answered('502 Bad Gateway')).toBe('transient')
  })
})

// CXF38 (2.1.3-beta.38, ADR-052): an account's own model list (`debug models`
// without --bundled) is read with a closed account's usage read, by its rule,
// lease, turn and last word, at most once per account in six hours, and on
// Sentinel's Re-run and Check again; only when someone keeps the lists.
describe('the account\'s own model list (ADR-052)', () => {
  const HOUR = 3_600_000
  const LIST_ARGS = 'debug models'
  const LIST = JSON.stringify({ models: [{ slug: 'gpt-test-live', display_name: 'GPT Test Live', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] }] })
  /** A scripted `debug models`: each run recorded with whether the account
   *  held an operation lease (the usage read's) when it ran. */
  function lists(h: () => Harness, out: () => Partial<CodexRunResult> = () => ({ exitCode: 0, stdout: LIST })) {
    const seen: Array<{ home: string; leased: number }> = []
    const script: CliScript = {
      [LIST_ARGS]: (r) => {
        const a = h().doc().accounts.find((x) => managedHome(x.authRealmId) === r.home)
        seen.push({ home: r.home, leased: a ? h().leases.countKind(a.id, 'operation') : -1 })
        return out()
      },
    }
    return { seen, script }
  }
  async function listSetup(o: { now?: () => number; out?: () => Partial<CodexRunResult>; keep?: boolean } = {}) {
    let t: T | null = null
    const l = lists(() => t!.h, o.out)
    t = await setup({ script: l.script, ...(o.now ? { now: o.now } : {}) })
    const kept: unknown[] = []
    if (o.keep !== false) t.h.service.onAccountModelList('codex', (list) => { kept.push(list) })
    return { t, seen: l.seen, kept }
  }
  const listRuns = (h: Harness) => h.runs.filter((r) => r.args === LIST_ARGS)

  it('a closed account\'s usage read is followed by one list read in its own folder, under the read\'s own lease; the list is handed on with nothing of the account', async () => {
    const { t, seen, kept } = await listSetup()
    const a = await addCodexAccount(t.h, 'A')
    expect((await t.h.service.readAccountUsage({ accountId: a }, READ)).ok).toBe(true)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(helperRuns(t.h)).toHaveLength(1)
    expect(seen).toEqual([{ home: managedHome(realmOf(t.h, a)), leased: 1 }])
    // The usage read's own allowlisted environment, key for key (the
    // auth operations' cases pin that no ambient authority is in it).
    expect(Object.keys(listRuns(t.h)[0].env).sort()).toEqual(Object.keys(helperRuns(t.h)[0].env).sort())
    expect(kept).toEqual([{ ok: true, version: '0.155.1', models: [{ id: 'gpt-test-live', label: 'GPT Test Live', efforts: ['low', 'high'] }] }])
    const text = JSON.stringify(kept)
    expect(text).not.toContain(a)
    expect(text).not.toContain(realmOf(t.h, a))
  })

  it('at most once per account in six hours; past them, again', async () => {
    let now = 9_000_000
    const { t, seen } = await listSetup({ now: () => now })
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    now += 5 * HOUR
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(helperRuns(t.h)).toHaveLength(2)
    expect(seen).toHaveLength(1)
    now += 2 * HOUR
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(seen).toHaveLength(2)
  })

  it('no one keeping the lists, no list read', async () => {
    const { t, seen } = await listSetup({ keep: false })
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(helperRuns(t.h)).toHaveLength(1)
    expect(seen).toEqual([])
  })

  // M10: an account opened while its usage read ran is never read for its list.
  it('an account opened while its usage read ran gets no list read: the last word is asked again; a list read refused so spends none of the six hours', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const { t, seen, kept } = await listSetup()
    t.use(appServer({ exitGate: gate }))
    const a = await addCodexAccount(t.h, 'A')
    const read = t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => helperRuns(t.h).length === 1, 'the usage helper')
    const session = t.h.leases.add(a, 'codex', { kind: 'session', ownerId: 'sess-1' })
    expect(session.ok).toBe(true)
    release()
    await read
    await until(() => t.h.leases.countKind(a, 'operation') === 0, 'the read lease to go')
    expect(seen).toEqual([])
    expect(kept).toEqual([])
    if (session.ok) session.lease.release()
    // Closed again, within the six hours: its next usage read reads the list.
    t.use(appServer())
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    expect(seen).toHaveLength(1)
    expect(kept).toHaveLength(1)
  })

  it('a failed or unreadable list read hands nothing on', async () => {
    let out: Partial<CodexRunResult> = { exitCode: 1 }
    const { t, seen, kept } = await listSetup({ out: () => out })
    const a = await addCodexAccount(t.h, 'A')
    await t.h.service.readAccountUsage({ accountId: a }, READ)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    out = { exitCode: 0, stdout: '{"models":"junk"}' }
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
    expect(seen).toHaveLength(2)
    expect(kept).toEqual([])
  })

  it('Sentinel\'s Re-run and Check again: an idle account\'s list now, whatever the six hours, with no usage read; never an account in use', async () => {
    const { t, seen, kept } = await listSetup()
    const a = await addCodexAccount(t.h, 'A')
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
    expect(seen).toHaveLength(2)
    expect(helperRuns(t.h)).toEqual([])
    expect(kept).toHaveLength(2)
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    const session = t.h.leases.add(a, 'codex', { kind: 'session', ownerId: 'sess-1' })
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(false)
    expect(seen).toHaveLength(2)
    if (session.ok) session.lease.release()
    // Check again reads one too, in the background.
    await t.h.service.checkAgain('codex')
    await until(() => seen.length === 3, 'Check again\'s list read')
  })

  // CXF38 merge (recheck): with two or more idle accounts, a forced read
  // (Check again, Re-run) takes the account whose list was never asked for,
  // then the one asked longest ago, not always the first in the registry:
  // so the known issue's workaround (close that account's sessions for a
  // moment, then Check again) reads the account just closed.
  it('two idle accounts: a forced read takes the one never read first, then the one read longest ago', async () => {
    let now = 9_000_000
    const { t, seen } = await listSetup({ now: () => now })
    const a = await addCodexAccount(t.h, 'A')
    const b = await addCodexAccount(t.h, 'B')
    for (let n = 0; n < 3; n++) {
      expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
      now += 1_000
    }
    const homeA = managedHome(realmOf(t.h, a))
    const homeB = managedHome(realmOf(t.h, b))
    expect(seen.map((s) => s.home)).toEqual([homeA, homeB, homeA])
    // B in use: A is read, however recently.
    await until(() => t.h.leases.count(a) === 0 && t.h.leases.count(b) === 0, 'the read leases to go')
    const session = t.h.leases.add(b, 'codex', { kind: 'session', ownerId: 'sess-b' })
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
    expect(seen.map((s) => s.home)).toEqual([homeA, homeB, homeA, homeA])
    if (session.ok) session.lease.release()
  })

  // CXF38 merge (recheck): the rule PRIVACY.md and the Feature Guide state.
  // The forced read hangs off checkAgain itself, so EVERY check that finds
  // Codex reads one idle account's list, whatever the six hours, whoever
  // asked for the check: Check again, Add it to PATH for me (addToPath), the
  // Set up Codex page on entry and on each return from its terminal, the end
  // of an install or update tab, a row shown not found looking by itself, and
  // the app's own Codex update (program-update-handlers). A change here
  // changes what the notice must name.
  it('every check that finds Codex reads one idle account\'s list now, whatever the six hours, whoever asked for it', async () => {
    const { t, seen } = await listSetup()
    const a = await addCodexAccount(t.h, 'A')
    for (let n = 1; n <= 3; n++) {
      await t.h.service.checkAgain('codex')
      await until(() => seen.length === n, `check ${n}'s list read`)
    }
    expect(seen.map((s) => s.home)).toEqual(Array(3).fill(managedHome(realmOf(t.h, a))))
    expect(helperRuns(t.h)).toEqual([])
  })

  it('an API-key account, or the provider off, is never read for its list', async () => {
    const { t, seen } = await listSetup()
    await addCodexAccount(t.h, 'Key', 'apiKey')
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(false)
    const a = await addCodexAccount(t.h, 'A')
    t.setCodex('off')
    expect(await t.h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(false)
    expect(seen).toEqual([])
    expect(a).toBeTruthy()
  })
})

// 2.1.3-beta.45: what is held of an account's allowance, for Ask Conductor's "limit reached".
describe('the readings held in memory', () => {
  const HOUR = 3_600_000
  const report = (pct: number, resetsAt: number | null = null): AllowanceReading => ({ limits: [{ limitId: CODEX_DEFAULT_LIMIT_ID, limitName: null, readingAt: 5000, primary: { windowMinutes: 300, usedPercent: pct, resetsAt }, secondary: null }], planType: 'pro', readingAt: 5000 })

  it('gives the last one read, with nothing read or started, and none for an account that is not there', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const disk = vi.spyOn(t.h.codex.usage!, 'lastSeen')
    expect(await t.h.service.heldUsage(a)).toEqual([])
    // Codex's last-seen reading is in its session files, so none of this reads it.
    expect(disk).not.toHaveBeenCalled()
    disk.mockRestore()
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('ok')
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    const runs = t.h.runs.length
    const held = await t.h.service.heldUsage(a)
    expect(held).toHaveLength(1)
    expect(held[0].buckets.length).toBeGreaterThan(0)
    expect(t.h.runs).toHaveLength(runs)
    expect(await t.h.service.heldUsage('no-such-account')).toEqual([])
  })

  it('gives what an open session reports, keeps the one shown after it ends, and drops all of it when the account is settled', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const open = await t.h.service.openTabUsage({ accountId: a })
    if (!open.ok) throw new Error('no tab')
    open.tab.record(report(88))
    expect((await t.h.service.heldUsage(a)).map((r) => r.buckets[0].percent)).toEqual([88])
    await t.h.service.readAccountUsage({ accountId: a })
    open.tab.close()
    expect((await t.h.service.heldUsage(a)).map((r) => r.buckets[0].percent)).toEqual([88])
    expect(helperRuns(t.h)).toEqual([])
    expect(await t.h.service.setLifecycle({ accountId: a, lifecycle: 'inactive' })).toMatchObject({ ok: true })
    expect(await t.h.service.heldUsage(a)).toEqual([])
  })

  /** A question answered on the real service: the assistant's run says the limit is reached. */
  async function limitQuestion(t: T) {
    const tmp = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'ask-limit-'))
    try {
      return await createAskAnswers({
        assistant: () => 'codex',
        assistantsOn: () => ['Codex'],
        review: () => ({ run: async () => ({ ok: false as const, code: 'failed' as const, message: 'You have hit your usage limit.' }) }),
        accounts: () => t.h.service,
        version: '1.0.0', system: 'Windows', tmp,
      }).answer('How do I start another session?')
    } finally {
      nodeFs.rmSync(tmp, { recursive: true, force: true })
    }
  }

  it('the question\'s own launch keeps the reading last read, so "limit reached" says when it resets, and the page shows it with its own time', async () => {
    const t = await setup()
    t.use(appServer({ percent: 100 }))
    const a = await addCodexAccount(t.h, 'A')
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('ok')
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    const [read] = await t.h.service.heldUsage(a)
    expect(await limitQuestion(t)).toEqual({ ok: false, reason: 'limit-reached', resetsAt: read.buckets[0].resetsAt })
    await until(() => t.h.leases.count(a) === 0, 'the question\'s lease to go')
    expect(t.h.service.backgroundUsageLastAt(a)).toBe(read.readingAt)
    expect(await t.h.service.readAccountUsage({ accountId: a })).toMatchObject({ ok: true, usage: { source: 'read', readingAt: read.readingAt } })
  })

  it('a reading seen from a session that has closed is kept through the question\'s launch too', async () => {
    const t = await setup()
    const a = await addCodexAccount(t.h, 'A')
    const open = await t.h.service.openTabUsage({ accountId: a })
    if (!open.ok) throw new Error('no tab')
    const resetsAt = (Math.floor(Date.now() / 1000) + 3600) * 1000
    open.tab.record(report(100, resetsAt))
    await t.h.service.readAccountUsage({ accountId: a })
    open.tab.close()
    expect(await limitQuestion(t)).toEqual({ ok: false, reason: 'limit-reached', resetsAt: new Date(resetsAt).toISOString() })
  })

  /** An account with both kinds of reading held: one read in the background, and one seen from a session. */
  async function bothHeld(t: T): Promise<string> {
    const a = await addCodexAccount(t.h, 'A')
    expect(await t.h.service.backgroundUsageRead(a, 3 * HOUR)).toBe('ok')
    await until(() => t.h.leases.count(a) === 0, 'the read lease to go')
    const open = await t.h.service.openTabUsage({ accountId: a })
    if (!open.ok) throw new Error('no tab')
    open.tab.record(report(88))
    await t.h.service.readAccountUsage({ accountId: a })
    open.tab.close()
    expect(await t.h.service.heldUsage(a)).toHaveLength(2)
    return a
  }

  it('a sign-out drops both readings', async () => {
    const t = await setup()
    const a = await bothHeld(t)
    expect(await t.h.service.logout({ accountId: a })).toEqual({ ok: true, state: 'signed-out' })
    expect(await t.h.service.heldUsage(a)).toEqual([])
  })

  it('an account made inactive, then archived, keeps neither reading', async () => {
    const t = await setup()
    const a = await bothHeld(t)
    expect(await t.h.service.setLifecycle({ accountId: a, lifecycle: 'inactive' })).toMatchObject({ ok: true })
    expect(await t.h.service.heldUsage(a)).toEqual([])
    expect(await t.h.service.setLifecycle({ accountId: a, lifecycle: 'archived' })).toMatchObject({ ok: true })
    expect(await t.h.service.heldUsage(a)).toEqual([])
  })

  it('"This is still my account" drops both readings: the record may hold another sign-in from then on', async () => {
    const t = await setup()
    const a = await bothHeld(t)
    const home = managedHome(realmOf(t.h, a)).toLowerCase()
    t.h.signedIn.set(home, 'api-key')
    await t.h.service.refreshStatus({ accountId: a })
    expect(t.h.doc().accounts.find((x) => x.id === a)!.operationalState).toBe('blocked')
    t.h.signedIn.set(home, 'chatgpt')
    expect(await t.h.service.reconcileSignIn({ accountId: a })).toEqual({ ok: true, state: 'signed-in' })
    expect(await t.h.service.heldUsage(a)).toEqual([])
  })

  it('a sign in again drops what was held, a reading the page noted while it ran too', async () => {
    let armed = false
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    let started = false
    const t: T = await setup({ script: { login: async (r) => {
      if (armed) { started = true; await held }
      t.h.signedIn.set(r.home.toLowerCase(), 'chatgpt')
      return { exitCode: 0, stdout: 'Successfully logged in\n' }
    } } })
    const a = await bothHeld(t)
    t.fs.rollout(sessionsOf(t.h, a), 100)
    armed = true
    const running = t.h.service.signInAgain({ sameAccount: true, accountId: a, method: 'browser' }, 1)
    await until(() => started, 'the login to start')
    await t.h.service.readAccountUsage({ accountId: a })
    expect(await t.h.service.heldUsage(a)).toHaveLength(1)
    release()
    expect((await running).ok).toBe(true)
    expect(await t.h.service.heldUsage(a)).toEqual([])
  })
})
