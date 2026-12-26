// Usage track MP7 (ADR-022; the owner's scoped WP1.41 exception): one Codex
// usage read through `codex app-server`, orchestrated by the auth operations.
//
// Only a discovered CLI whose version is `supported` (never too-new, too-old
// or unknown); only a managed realm (this computer's own Codex folder is
// never read); the realm's status-run checks; CODEX_HOME the realm and the
// allowlisted environment (no ambient OpenAI or Codex authority); the realm
// held as a reader until the chain has ended; one helper at a time; the
// constant argv; exactly the three messages; the answer must name the realm;
// after the verdict stdin is closed and, if the helper does not exit within
// the grace period, its chain is killed; the initialize answer and the whole
// read are bounded; every failure fails closed.
//
// PURE: an injected run stands in for the runner (it drives openStdin and
// onChunk as the real one does); no process starts.
import { describe, it, expect, vi, afterEach } from 'vitest'
import path from 'node:path'
import { createCodexAuthOperations } from '../../../../src/main/providers/codex/auth-operations'
import type { CodexAuthDeps } from '../../../../src/main/providers/codex/auth-operations'
import type { CodexCommand, CodexRunOptions, CodexRunResult, CodexStdinWriter } from '../../../../src/main/providers/codex/cli-runner'
import { codexRealmHome } from '../../../../src/main/providers/codex/realm-paths'
import { createCodexRealmLocks, codexRealmLockKey } from '../../../../src/main/providers/codex/realm-folders'
import type { CodexDiscovery } from '../../../../src/main/providers/codex/discovery'
import {
  APP_SERVER_EXIT_GRACE_MS, APP_SERVER_INITIALIZE_TIMEOUT_MS, APP_SERVER_READ_DEADLINE_MS,
} from '../../../../src/main/providers/codex/app-server-client'

const RES = 'C:\\Users\\u\\AppData\\Roaming\\conductor'
const EXT = 'C:\\Users\\u\\.codex'
const EXE = 'C:\\Tools\\codex.exe'
const MANAGED = 'realm-' + 'a'.repeat(32)
const EXTERNAL = 'realm-' + 'b'.repeat(32)
const STAT = { size: 10, mtimeMs: 1, ctimeMs: 1, dev: '1', ino: '2', isFile: true }
const homeOf = (id: string) => {
  const realm = id === EXTERNAL
    ? { id, providerId: 'codex' as const, kind: 'codex-home' as const, ownership: 'external-default' as const, pathRef: 'external-default' }
    : { id, providerId: 'codex' as const, kind: 'codex-home' as const, ownership: 'conductor-managed' as const, pathRef: `managed:${id}` }
  const h = codexRealmHome(realm, { resourcesDir: RES, externalDefaultHome: EXT }, path.win32)
  if (!h.ok) throw new Error(h.message)
  return { realm, home: h.home }
}

type Helper = (io: { write: (s: string) => void; messages: string[]; exit: (code?: number) => void; ended: () => boolean; signal: AbortSignal }, opts: CodexRunOptions) => void

/** A stand-in for the runner: runs `helper` as the "process". It settles when
 *  the helper exits, or when the run is stopped (deadline or cancel: the
 *  kill chain), as the real runner does. */
function fakeRun(helper: Helper) {
  const runs: Array<{ cmd: CodexCommand; opts: CodexRunOptions; messages: string[]; killed: boolean }> = []
  const run = vi.fn((cmd: CodexCommand, opts: CodexRunOptions) => new Promise<CodexRunResult>((resolve) => {
    const rec = { cmd, opts, messages: [] as string[], killed: false }
    runs.push(rec)
    let done = false
    let stdinEnded = false
    const settle = (r: Partial<CodexRunResult>) => { if (!done) { done = true; resolve({ exitCode: null, stdout: '', stderr: '', timedOut: false, truncated: false, ...r }) } }
    const deadline = setTimeout(() => { rec.killed = true; settle({ timedOut: true, stopped: 'deadline' }) }, opts.timeoutMs)
    opts.signal?.addEventListener('abort', () => { clearTimeout(deadline); rec.killed = true; settle({ stopped: 'cancel', spawnError: 'cancelled' }) }, { once: true })
    const writer: CodexStdinWriter = {
      write: (t) => { if (done || stdinEnded) return false; rec.messages.push(t); queueMicrotask(() => onStdin(t)); return true },
      end: () => { stdinEnded = true; queueMicrotask(() => onEnd()) },
    }
    const listeners: Array<(t: string) => void> = []
    const endListeners: Array<() => void> = []
    const onStdin = (t: string) => { for (const l of listeners) l(t) }
    const onEnd = () => { for (const l of endListeners) l() }
    helper({
      write: (s) => { if (!done) opts.onChunk?.(s, 'stdout') },
      messages: rec.messages,
      exit: (code = 0) => { clearTimeout(deadline); settle({ exitCode: code }) },
      ended: () => stdinEnded,
      signal: opts.signal as AbortSignal,
    }, Object.assign(opts, { __onStdin: (l: (t: string) => void) => listeners.push(l), __onEnd: (l: () => void) => endListeners.push(l) }))
    opts.openStdin?.(writer)
  }))
  return { run, runs }
}

/** A well-behaved helper: answers initialize naming CODEX_HOME, then the read,
 *  and exits when stdin closes (unless `stay`). */
function helper(o: { home?: (env: Record<string, string>) => string; stay?: boolean; silent?: boolean; read?: unknown; version?: string } = {}): Helper {
  return (io, opts) => {
    const on = (opts as unknown as { __onStdin: (l: (t: string) => void) => void }).__onStdin
    const onEnd = (opts as unknown as { __onEnd: (l: () => void) => void }).__onEnd
    on((t) => {
      if (o.silent) return
      const m = JSON.parse(t)
      if (m.method === 'initialize') io.write(JSON.stringify({ id: m.id, result: { codexHome: o.home ? o.home(opts.env) : opts.env.CODEX_HOME, platformFamily: 'windows', platformOs: 'windows', userAgent: `codex_cli_rs/${o.version ?? '0.155.1'}` } }) + '\n')
      if (m.method === 'account/rateLimits/read') io.write(JSON.stringify({ id: m.id, result: o.read ?? { rateLimits: { limitId: 'codex', primary: { usedPercent: 21, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, planType: 'pro' } } }) + '\n')
    })
    onEnd(() => { if (!o.stay) io.exit(0) })
  }
}

function setup(o: { version?: string; compatibility?: string; helper?: Helper; env?: Record<string, string>; proven?: () => CodexDiscovery | null; beforeEnv?: () => void; lookUp?: () => Promise<string | null> } = {}) {
  const fr = fakeRun(o.helper ?? helper())
  const locks = createCodexRealmLocks()
  const deps: CodexAuthDeps = {
    lookupRealm: async (r) => {
      const { realm } = homeOf(r.authRealmId)
      return { ok: true, realm: realm as never, roots: { resourcesDir: RES, externalDefaultHome: EXT } }
    },
    realmIdentity: (home) => ({ canonical: home, dev: '9', ino: String(home.length), isDirectory: true }),
    proven: o.proven ?? (() => proven(o.version ?? '0.155.1', o.compatibility ?? 'supported')),
    // With `lookUp`, the lookup made off the main thread: the one in place
    // then names another file, so an answer from it would be refused.
    executablePorts: o.lookUp
      ? { resolve: () => 'C:\\elsewhere\\codex.exe', lookUp: o.lookUp, realpath: (p) => p, stat: () => STAT, platform: 'win32' }
      : { resolve: () => EXE, realpath: (p) => p, stat: () => STAT, platform: 'win32' },
    baseEnv: async () => { o.beforeEnv?.(); return { PATH: 'C:\\Tools', SystemRoot: 'C:\\Windows', OPENAI_API_KEY: 'sk-ambient-0000000000000000', CODEX_HOME: EXT, ...o.env } },
    run: fr.run as unknown as CodexAuthDeps['run'],
    envFilePresent: () => false,
    locks,
  }
  // MP8 round 2 (D-nit): readUsage requires the caller's last word. These
  // cases speak for a caller that says yes unless they pass their own;
  // `raw` is the operations as they are.
  const raw = createCodexAuthOperations(deps)
  const ops: typeof raw = { ...raw, readUsage: (realm, o = {}) => raw.readUsage(realm, 'mayStart' in o ? o : { ...o, mayStart: () => true }) }
  return { ops, raw, locks, ...fr }
}
/** What discovery proved: this executable, at this version. */
function proven(version: string, compatibility = 'supported', stat: typeof STAT = STAT, exe = EXE): CodexDiscovery {
  return { state: 'found', executable: exe, version, compatibility, checkedAt: 1, identity: { path: exe, ...stat } } as unknown as CodexDiscovery
}

afterEach(() => { vi.useRealTimers() })

describe('readUsage: who may be read (ADR-022 bounds 2, 5)', () => {
  it('a managed realm on a supported CLI: one helper, constant argv, CODEX_HOME the realm, no ambient authority', async () => {
    const t = setup()
    const r = await t.ops.readUsage({ authRealmId: MANAGED })
    expect(r.ok).toBe(true)
    expect(t.runs).toHaveLength(1)
    expect(t.runs[0].cmd.args).toEqual(['app-server'])
    expect(t.runs[0].opts.env.CODEX_HOME).toBe(homeOf(MANAGED).home)
    expect(t.runs[0].opts.env.OPENAI_API_KEY).toBeUndefined()
    expect(t.runs[0].opts.timeoutMs).toBe(APP_SERVER_READ_DEADLINE_MS)
    // MP7 round 1, S-1: the values themselves (ADR-022 bounds 4 and 8).
    expect(t.runs[0].opts.timeoutMs).toBe(20_000)
    expect(t.runs[0].opts.maxOutput).toBe(65_536)
    expect(t.runs[0].opts.stdin).toBeUndefined()
    // Exactly the three messages, in order.
    expect(t.runs[0].messages.map((m) => JSON.parse(m).method)).toEqual(['initialize', 'initialized', 'account/rateLimits/read'])
    for (const m of t.runs[0].messages) expect(m).not.toMatch(/thread|turn|conversation|supportsLunaReserve|experimental/)
  })

  // The last two pairs are a version discovery calls usable and the version
  // itself does not: it is checked again, so it is still refused.
  it('never for a CLI that is too old or unknown', async () => {
    for (const [version, compatibility] of [['0.150.0', 'too-old'], ['0.155.1', 'unknown'], ['0.150.0', 'supported'], ['0.150.0', 'too-new']]) {
      const t = setup({ version, compatibility })
      expect(await t.ops.readUsage({ authRealmId: MANAGED }), `${version} ${compatibility}`).toEqual({ ok: false, kind: 'refused', reason: 'version' })
      expect(t.runs).toHaveLength(0)
    }
  })

  // 2.1.3-beta.45 (#904): the read runs on a Codex newer than the tested range,
  // as the model list read beside it does (ADR-022 amendment).
  it('a Codex newer than the tested range is read too, under the same bounds', async () => {
    const version = '0.999.0'
    const t = setup({ version, compatibility: 'too-new', helper: helper({ version }) })
    const r = await t.ops.readUsage({ authRealmId: MANAGED })
    expect(r).toMatchObject({ ok: true })
    expect(t.runs).toHaveLength(1)
    expect(t.runs[0].cmd.args).toEqual(['app-server'])
    expect(t.runs[0].opts.env.CODEX_HOME).toBe(homeOf(MANAGED).home)
    expect(t.runs[0].opts.env.OPENAI_API_KEY).toBeUndefined()
    expect(t.runs[0].messages.map((m) => JSON.parse(m).method)).toEqual(['initialize', 'initialized', 'account/rateLimits/read'])
  })

  it('a newer Codex whose helper names another version than the one proved fails closed', async () => {
    const t = setup({ version: '0.999.0', compatibility: 'too-new', helper: helper({ version: '0.998.0' }) })
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'transient', reason: 'version-mismatch' })
  })

  it('never this computer\'s own Codex folder', async () => {
    const t = setup()
    expect(await t.ops.readUsage({ authRealmId: EXTERNAL })).toEqual({ ok: false, kind: 'refused', reason: 'external-realm' })
    expect(t.runs).toHaveLength(0)
  })

  it('one helper at a time', async () => {
    const t = setup({ helper: helper({ stay: true }) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const first = t.ops.readUsage({ authRealmId: MANAGED })
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'busy' })
    await vi.advanceTimersByTimeAsync(APP_SERVER_EXIT_GRACE_MS + 10)
    expect((await first).ok).toBe(true)
    // Free again once the chain has ended.
    const again = t.ops.readUsage({ authRealmId: MANAGED })
    await vi.advanceTimersByTimeAsync(APP_SERVER_EXIT_GRACE_MS + 10)
    expect((await again).ok).toBe(true)
  })
})

describe('readUsage: the helper is always shut down (ADR-022 bound 4)', () => {
  it('a helper that exits when stdin closes is not killed', async () => {
    const t = setup()
    expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok).toBe(true)
    expect(t.runs[0].killed).toBe(false)
  })

  it('a helper that stays up after the answer is killed after the grace period, and the reading still returns', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = setup({ helper: helper({ stay: true }) })
    const p = t.ops.readUsage({ authRealmId: MANAGED })
    await vi.advanceTimersByTimeAsync(APP_SERVER_EXIT_GRACE_MS - 100)
    expect(t.runs[0].killed).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    const r = await p
    expect(t.runs[0].killed).toBe(true)
    expect(r.ok).toBe(true)
  })

  it('a helper that never answers initialize is killed at its bound: transient timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = setup({ helper: helper({ silent: true, stay: true }) })
    const p = t.ops.readUsage({ authRealmId: MANAGED })
    await vi.advanceTimersByTimeAsync(APP_SERVER_INITIALIZE_TIMEOUT_MS + 10)
    expect(await p).toEqual({ ok: false, kind: 'transient', reason: 'timeout' })
    expect(t.runs[0].killed).toBe(true)
  })

  it('a helper that names another home fails (transient: it is about the realm) and is shut down', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = setup({ helper: helper({ home: () => EXT, stay: true }) })
    const p = t.ops.readUsage({ authRealmId: MANAGED })
    await vi.advanceTimersByTimeAsync(APP_SERVER_EXIT_GRACE_MS + 10)
    expect(await p).toEqual({ ok: false, kind: 'transient', reason: 'codex-home' })
    expect(t.runs[0].killed).toBe(true)
    expect(t.runs[0].messages.map((m) => JSON.parse(m).method)).toEqual(['initialize'])
  })

  it('a caller\'s cancel kills the chain: transient cancelled', async () => {
    const t = setup({ helper: helper({ silent: true, stay: true }) })
    const ac = new AbortController()
    const p = t.ops.readUsage({ authRealmId: MANAGED }, { signal: ac.signal })
    await Promise.resolve(); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0))
    ac.abort()
    expect(await p).toEqual({ ok: false, kind: 'transient', reason: 'cancelled' })
    expect(t.runs[0].killed).toBe(true)
  })

  it('a helper that exits early is transient; a run that could not start is transient', async () => {
    const early = setup({ helper: (io) => { io.exit(1) } })
    expect(await early.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'transient', reason: 'exit' })
  })
})

// MP7 round 1, C-F1: the executable is captured once; the helper starts only
// if discovery still names that same executable and version.
describe('readUsage: the proven executable, captured once (C-F1)', () => {
  it('discovery naming a newer version while the read was prepared starts nothing', async () => {
    let now = proven('0.155.1')
    const t = setup({ proven: () => now, beforeEnv: () => { now = proven('0.177.2', 'too-new') } })
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'version' })
    expect(t.runs).toHaveLength(0)
  })

  it('discovery naming another executable at the same version, the same one no longer supported, or none, starts nothing', async () => {
    const others = [
      proven('0.155.1', 'supported', { ...STAT, size: 11 }), proven('0.155.1', 'supported', { ...STAT, mtimeMs: 2 }), proven('0.155.1', 'supported', { ...STAT, ctimeMs: 2 }),
      proven('0.155.1', 'supported', { ...STAT, dev: '7' }), proven('0.155.1', 'supported', { ...STAT, ino: '7' }), proven('0.155.1', 'supported', STAT, 'C:\\Other\\codex.exe'),
      proven('0.155.1', 'unknown'), { ...proven('0.155.1'), state: 'missing' } as CodexDiscovery, null,
      // The same file read as another supported version.
      proven('0.156.1'),
    ]
    for (const next of others) {
      let now: CodexDiscovery | null = proven('0.155.1')
      const t = setup({ proven: () => now, beforeEnv: () => { now = next } })
      expect(await t.ops.readUsage({ authRealmId: MANAGED }), JSON.stringify(next)).toEqual({ ok: false, kind: 'refused', reason: 'version' })
      expect(t.runs).toHaveLength(0)
    }
  })

  it('the same executable proved again reads as before', async () => {
    const t = setup({ proven: () => proven('0.155.1') })
    expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok).toBe(true)
  })

  it('a helper reporting another version than the one proved fails closed', async () => {
    const t = setup({ helper: (io, opts) => {
      const on = (opts as unknown as { __onStdin: (l: (x: string) => void) => void }).__onStdin
      const onEnd = (opts as unknown as { __onEnd: (l: () => void) => void }).__onEnd
      on((x) => {
        const m = JSON.parse(x)
        if (m.method === 'initialize') io.write(JSON.stringify({ id: m.id, result: { codexHome: opts.env.CODEX_HOME, platformFamily: 'windows', platformOs: 'windows', userAgent: 'codex_cli_rs/0.157.1 (Windows)' } }) + '\n')
      })
      onEnd(() => io.exit(0))
    } })
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'transient', reason: 'version-mismatch' })
    expect(t.runs[0].messages.map((m) => JSON.parse(m).method)).toEqual(['initialize'])
  })
})

// MP7 round 1, C-F2 and S-2: the read holds the realm with its sign-in lock.
describe('readUsage: the realm is held against sign-in, sign-out and removal (C-F2)', () => {
  /** A read in flight: its helper answers nothing and stays; a stop leaves
   *  its kill under way until `endKill`. Status and sign-out runs answer. */
  async function reading() {
    let endKill: () => void = () => {}
    const kill = new Promise<void>((r) => { endKill = r })
    const t = setup({ helper: helper({ silent: true, stay: true }) })
    const orig = t.run.getMockImplementation()!
    let signedOut = false
    t.run.mockImplementation(async (cmd, opts) => {
      if (cmd.args[0] === 'logout') signedOut = true
      if (cmd.args[0] === 'login' && cmd.args[1] === 'status' && signedOut) return { exitCode: 1, stdout: '', stderr: 'Not logged in' + String.fromCharCode(10), timedOut: false, truncated: false }
      if (cmd.args[0] === 'logout') return { exitCode: 0, stdout: 'Successfully logged out\n', stderr: '', timedOut: false, truncated: false }
      if (cmd.args[0] === 'login' && cmd.args[1] === 'status') return { exitCode: 0, stdout: '', stderr: 'Logged in using ChatGPT\n', timedOut: false, truncated: false }
      const out = await orig(cmd, opts)
      return out.stopped ? { ...out, killSettled: kill } : out
    })
    const stop = new AbortController()
    const read = t.ops.readUsage({ authRealmId: MANAGED }, { signal: stop.signal })
    await new Promise((r) => setTimeout(r, 0))
    expect(t.runs).toHaveLength(1)
    const home = homeOf(MANAGED).home
    const lockKey = codexRealmLockKey(home, '9', String(home.length))
    return { t, stop, read, endKill, lockKey }
  }

  it('a sign-out meeting a read is refused as busy, and runs once the read\'s chain has ended', async () => {
    const r = await reading()
    expect(await r.t.ops.logout({ authRealmId: MANAGED })).toMatchObject({ ok: false, code: 'busy' })
    r.stop.abort()
    expect(await r.read).toEqual({ ok: false, kind: 'transient', reason: 'cancelled' })
    // Stopped, but its kill is still under way: the realm is still held.
    expect(await r.t.ops.logout({ authRealmId: MANAGED })).toMatchObject({ ok: false, code: 'busy' })
    r.endKill()
    await new Promise((x) => setTimeout(x, 0))
    expect(await r.t.ops.logout({ authRealmId: MANAGED })).toMatchObject({ ok: true, state: 'signed-out' })
  })

  it('a status check still runs beside a read', async () => {
    const r = await reading()
    expect(await r.t.ops.status({ authRealmId: MANAGED })).toMatchObject({ ok: true, state: 'signed-in' })
    r.stop.abort(); r.endKill()
    await r.read
  })

  it('a folder removal meeting a read is refused until its chain has ended', async () => {
    const r = await reading()
    expect(r.t.locks.holdRemoval(r.lockKey)).toBeNull()
    r.stop.abort()
    await r.read
    expect(r.t.locks.holdRemoval(r.lockKey)).toBeNull()
    r.endKill()
    await new Promise((x) => setTimeout(x, 0))
    const removal = r.t.locks.holdRemoval(r.lockKey)
    expect(removal).not.toBeNull()
    removal!()
  })

  it('a read meeting a sign-in or sign-out in its realm starts nothing', async () => {
    const t = setup()
    const home = homeOf(MANAGED).home
    const held = t.locks.hold(codexRealmLockKey(home, '9', String(home.length)))!
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'busy' })
    expect(t.runs).toHaveLength(0)
    held()
    expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok).toBe(true)
  })

  // C-nit: once the run is handed to the release, only the release lets the
  // one helper slot go, even when the read ends in an exception.
  it('a read that throws after its helper ran frees the helper slot only once the kill has settled', async () => {
    let endKill: () => void = () => {}
    const kill = new Promise<void>((r) => { endKill = r })
    const t = setup({ helper: helper({ silent: true, stay: true }) })
    const orig = t.run.getMockImplementation()!
    t.run.mockImplementation(async (cmd, opts) => {
      const out = await orig(cmd, opts)
      return out.stopped ? { ...out, killSettled: kill } : out
    })
    let fire: () => void = () => {}
    const signal = {
      aborted: false,
      addEventListener: (_t: string, fn: () => void) => { fire = fn },
      removeEventListener: () => { throw new Error('gone') },
    } as unknown as AbortSignal
    const first = t.ops.readUsage({ authRealmId: MANAGED }, { signal })
    await new Promise((r) => setTimeout(r, 0))
    fire()
    expect(await first).toEqual({ ok: false, kind: 'refused', reason: 'not-started' })
    // Another realm, so its own realm lock cannot be what refuses it: the
    // one helper slot is still taken while the kill runs.
    expect(await t.ops.readUsage({ authRealmId: EXTERNAL })).toEqual({ ok: false, kind: 'refused', reason: 'busy' })
    endKill()
    await new Promise((r) => setTimeout(r, 0))
    expect(await t.ops.readUsage({ authRealmId: EXTERNAL })).toEqual({ ok: false, kind: 'refused', reason: 'external-realm' })
    t.run.mockImplementation(orig)
  })
})

// Usage track MP8: the caller's last word before the spawn, and the end of
// the helper's chain it waits for (#49).
describe('readUsage: the last word before the spawn, and the chain end (MP8)', () => {
  it('no mayStart at all starts nothing', async () => {
    const t = setup()
    expect(await t.raw.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'may-not-start' })
    expect(await t.raw.readUsage({ authRealmId: MANAGED }, { signal: new AbortController().signal })).toEqual({ ok: false, kind: 'refused', reason: 'may-not-start' })
    expect(t.runs).toHaveLength(0)
  })

  it('mayStart saying no starts nothing, and frees the one helper slot', async () => {
    const t = setup()
    expect(await t.ops.readUsage({ authRealmId: MANAGED }, { mayStart: () => false })).toEqual({ ok: false, kind: 'refused', reason: 'may-not-start' })
    expect(await t.ops.readUsage({ authRealmId: MANAGED }, { mayStart: () => { throw new Error('gone') } })).toEqual({ ok: false, kind: 'refused', reason: 'may-not-start' })
    expect(t.runs).toHaveLength(0)
    expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok).toBe(true)
    expect(t.runs).toHaveLength(1)
  })

  it('mayStart is asked after every check that awaits, with nothing awaited between it and the spawn', async () => {
    const t = setup()
    let asked = 0
    let turnPassed = false
    let passedAtSpawn: boolean | null = null
    const run = t.run.getMockImplementation()!
    t.run.mockImplementation((cmd, opts) => { passedAtSpawn = turnPassed; return run(cmd, opts) })
    const r = await t.ops.readUsage({ authRealmId: MANAGED }, {
      mayStart: () => { asked++; queueMicrotask(() => { turnPassed = true }); return true },
    })
    expect(r.ok).toBe(true)
    expect(asked).toBe(1)
    expect(passedAtSpawn).toBe(false)
  })

  // The executable check before a run waits for the lookup, which is made
  // off the main thread. The last words come after that wait.
  // Mutation to prove this can fail: make the executable check inside the
  // run, after the last words (a wait then stands between them and the spawn).
  it('the executable is looked up off the main thread and waited for; mayStart is asked only once it has answered, with nothing awaited between it and the spawn', async () => {
    const order: string[] = []
    let lookups = 0
    let answer: (found: string | null) => void = () => {}
    // The first lookup is the realm's own check; the second is this run's.
    const t = setup({ lookUp: () => { order.push('lookup'); return ++lookups < 2 ? Promise.resolve(EXE) : new Promise((resolve) => { answer = resolve }) } })
    let turnPassed = false
    let passedAtSpawn: boolean | null = null
    const run = t.run.getMockImplementation()!
    t.run.mockImplementation((cmd, opts) => { order.push('spawn'); passedAtSpawn = turnPassed; return run(cmd, opts) })
    const reading = t.ops.readUsage({ authRealmId: MANAGED }, {
      mayStart: () => { order.push('mayStart'); queueMicrotask(() => { turnPassed = true }); return true },
    })
    await new Promise((r) => setTimeout(r, 0))
    // The run's lookup has not answered: no last word yet, and no helper.
    expect(order).toEqual(['lookup', 'lookup'])
    answer(EXE)
    expect((await reading).ok).toBe(true)
    expect(order).toEqual(['lookup', 'lookup', 'mayStart', 'spawn'])
    expect(passedAtSpawn).toBe(false)
    expect(t.runs[0].cmd.file).toBe(EXE)
  })

  it('a run\'s lookup that names another file, or none, starts no helper', async () => {
    for (const found of ['C:\\elsewhere\\codex.exe', null]) {
      let lookups = 0
      // Only the second lookup, the first run's own, gives that answer.
      const t = setup({ lookUp: async () => (++lookups === 2 ? found : EXE) })
      expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok, String(found)).toBe(false)
      expect(t.runs, String(found)).toHaveLength(0)
      // The one helper slot and the realm are let go: the next read runs.
      await new Promise((r) => setTimeout(r, 0))
      expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok, String(found)).toBe(true)
      expect(t.runs, String(found)).toHaveLength(1)
    }
  })

  // Mutation to prove this can fail: ask about the stop only before the
  // executable check.
  it('a status check stopped while its executable is looked up starts no CLI and answers cancelled', async () => {
    let lookups = 0
    let answer: (found: string | null) => void = () => {}
    const t = setup({ lookUp: () => (++lookups < 2 ? Promise.resolve(EXE) : new Promise((resolve) => { answer = resolve })) })
    const stop = new AbortController()
    const checking = t.ops.status({ authRealmId: MANAGED }, { signal: stop.signal })
    await new Promise((r) => setTimeout(r, 0))
    expect(lookups).toBe(2)
    stop.abort()
    answer(EXE)
    expect(await checking).toMatchObject({ ok: false, code: 'cancelled', state: 'error' })
    expect(t.runs).toHaveLength(0)
  })

  it('onEnded settles only once the stopped helper\'s kill has finished; it is not called when nothing was held', async () => {
    let releaseKill: () => void = () => {}
    const kill = new Promise<void>((r) => { releaseKill = r })
    const t = setup({ helper: helper({ silent: true, stay: true }) })
    const run = t.run.getMockImplementation()!
    t.run.mockImplementation(async (cmd, opts) => ({ ...(await run(cmd, opts)), killSettled: kill }))
    const ac = new AbortController()
    let ended: Promise<void> | null = null
    const p = t.ops.readUsage({ authRealmId: MANAGED }, { signal: ac.signal, onEnded: (e) => { ended = e } })
    await new Promise((r) => setTimeout(r, 0))
    expect(ended).not.toBeNull()
    ac.abort()
    expect(await p).toEqual({ ok: false, kind: 'transient', reason: 'cancelled' })
    let settled = false
    void ended!.then(() => { settled = true })
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(false)
    // The one helper slot is still taken while the kill runs.
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'busy' })
    releaseKill()
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(true)
    let notCalled = true
    await t.ops.readUsage({ authRealmId: EXTERNAL }, { onEnded: () => { notCalled = false } })
    await t.ops.readUsage({ authRealmId: MANAGED }, { mayStart: () => false, onEnded: () => { notCalled = false } })
    expect(notCalled).toBe(true)
  })

  it('a throwing onEnded never stops the read', async () => {
    const t = setup()
    const r = await t.ops.readUsage({ authRealmId: MANAGED }, { onEnded: () => { throw new Error('hook') } })
    expect(r.ok).toBe(true)
  })
})

// CXF38 (2.1.3-beta.38, ADR-052): the account's own model list, `codex debug
// models` without --bundled, in a closed managed account's folder, under the
// usage read's bounds (ADR-022 bounds 2 to 4).
describe('readModels: the account\'s own model list (ADR-052)', () => {
  const LIST = JSON.stringify({ models: [
    { slug: 'gpt-test-b', display_name: 'GPT Test B', visibility: 'list', priority: 2 },
    { slug: 'gpt-test-a', display_name: 'GPT Test A', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'gpt-test-hidden', display_name: 'Hidden', visibility: 'hide', priority: 0 },
  ] })
  const ok = (stdout = LIST): CodexRunResult => ({ exitCode: 0, stdout, stderr: '', timedOut: false, truncated: false })
  /** The operations with `debug models` answered by `answer` (each call's
   *  options recorded); every other run as setup's. */
  function models(o: { version?: string; compatibility?: string; proven?: () => CodexDiscovery | null; answer?: (opts: CodexRunOptions) => Promise<CodexRunResult> | CodexRunResult } = {}) {
    const t = setup({ version: o.version ?? '0.177.4', compatibility: o.compatibility, proven: o.proven })
    const orig = t.run.getMockImplementation()!
    const listRuns: Array<{ cmd: CodexCommand; opts: CodexRunOptions }> = []
    t.run.mockImplementation(async (cmd, opts) => {
      if (cmd.args[0] === 'logout') return { exitCode: 0, stdout: 'Successfully logged out\n', stderr: '', timedOut: false, truncated: false }
      if (cmd.args[0] === 'login' && cmd.args[1] === 'status') return { exitCode: 0, stdout: '', stderr: 'Logged in using ChatGPT\n', timedOut: false, truncated: false }
      if (cmd.args[0] !== 'debug') return orig(cmd, opts)
      listRuns.push({ cmd, opts })
      return o.answer ? o.answer(opts) : ok()
    })
    const read = (realm = MANAGED, opts: Parameters<typeof t.raw.readModels>[1] = { mayStart: () => true }) => t.raw.readModels({ authRealmId: realm }, opts)
    return { ...t, listRuns, read }
  }

  it('a managed realm on any version the app may use (too-new too): one `debug models` run, no --bundled, -c, --enable or --disable, CODEX_HOME the realm, no ambient authority; the list as the reader takes it', async () => {
    for (const [version, compatibility] of [['0.177.4', 'supported'], ['0.178.0', 'too-new']]) {
      const t = models({ version, compatibility })
      expect(await t.read(), version).toEqual({ ok: true, version, models: [{ id: 'gpt-test-a', label: 'GPT Test A', efforts: ['low', 'high'] }, { id: 'gpt-test-b', label: 'GPT Test B' }] })
      expect(t.listRuns).toHaveLength(1)
      expect(t.listRuns[0].cmd.args).toEqual(['debug', 'models'])
      for (const a of t.listRuns[0].cmd.args) expect(a).not.toMatch(/^(--bundled|-c|--config|--enable|--disable)$/)
      expect(t.listRuns[0].opts.env.CODEX_HOME).toBe(homeOf(MANAGED).home)
      expect(t.listRuns[0].opts.env.OPENAI_API_KEY).toBeUndefined()
      expect(t.listRuns[0].opts.timeoutMs).toBe(20_000)
      expect(t.listRuns[0].opts.maxOutput).toBe(4 * 1024 * 1024)
    }
  })

  it('never for a version the app may not use, or an unproven CLI', async () => {
    for (const [version, compatibility] of [['0.150.0', 'too-old'], ['0.155.1', 'unknown']]) {
      const t = models({ version, compatibility })
      expect(await t.read(), `${version} ${compatibility}`).toEqual({ ok: false, reason: 'version' })
      expect(t.runs).toHaveLength(0)
    }
    const none = models({ proven: () => null })
    expect(await none.read()).toEqual({ ok: false, reason: 'version' })
    expect(none.runs).toHaveLength(0)
  })

  it('never this computer\'s own Codex folder', async () => {
    const t = models()
    expect(await t.read(EXTERNAL)).toEqual({ ok: false, reason: 'external-realm' })
    expect(t.runs).toHaveLength(0)
  })

  it('the caller\'s last word is required: none, no, or a throw starts nothing and frees the one helper slot', async () => {
    // The same version for both reads (the helper stand-in names it).
    const t = models({ version: '0.155.1' })
    expect(await t.read(MANAGED, {})).toEqual({ ok: false, reason: 'may-not-start' })
    expect(await t.read(MANAGED, { mayStart: () => false })).toEqual({ ok: false, reason: 'may-not-start' })
    expect(await t.read(MANAGED, { mayStart: () => { throw new Error('gone') } })).toEqual({ ok: false, reason: 'may-not-start' })
    expect(t.runs).toHaveLength(0)
    expect((await t.read()).ok).toBe(true)
    expect((await t.ops.readUsage({ authRealmId: MANAGED })).ok).toBe(true)
  })

  it('one helper at a time, shared with the usage read; the realm is held against a sign-out until the run has ended', async () => {
    let answer: (r: CodexRunResult) => void = () => {}
    // The first run answers when the test says; any later one at once.
    let held = 0
    const t = models({ version: '0.155.1', answer: () => (held++ === 0 ? new Promise<CodexRunResult>((r) => { answer = r }) : ok()) })
    let ended: Promise<void> | null = null
    const first = t.read(MANAGED, { mayStart: () => true, onEnded: (p) => { ended = p } })
    await new Promise((r) => setTimeout(r, 0))
    expect(t.listRuns).toHaveLength(1)
    expect(await t.read()).toEqual({ ok: false, reason: 'busy' })
    expect(await t.ops.readUsage({ authRealmId: MANAGED })).toEqual({ ok: false, kind: 'refused', reason: 'busy' })
    expect(await t.ops.logout({ authRealmId: MANAGED })).toMatchObject({ ok: false, code: 'busy' })
    answer(ok())
    expect((await first).ok).toBe(true)
    await ended
    expect((await t.read()).ok).toBe(true)
  })

  it('no list from an answer the reader does not take, a failed exit, a cut output, a stop or a timeout', async () => {
    const cases: Array<[Partial<CodexRunResult>, string]> = [
      [{ stdout: '{"models":[{"slug":"gpt-test-a"}]}' }, 'unreadable'],
      [{ stdout: 'not json' }, 'unreadable'],
      [{ exitCode: 1 }, 'exit'],
      [{ truncated: true }, 'unreadable'],
      [{ timedOut: true, stopped: 'deadline' }, 'timed-out'],
      [{ exitCode: null, spawnError: 'ENOENT' }, 'not-started'],
    ]
    for (const [r, reason] of cases) {
      const t = models({ answer: () => ({ ...ok(), ...r }) })
      expect(await t.read(), reason).toEqual({ ok: false, reason })
    }
  })

  it('an executable replaced while the CLI ran gives no list', async () => {
    let swapped = false
    const t = models({
      proven: () => (swapped ? proven('0.177.4', 'supported', { ...STAT, size: 11 }) : proven('0.177.4')),
      answer: () => { swapped = true; return ok() },
    })
    expect(await t.read()).toEqual({ ok: false, reason: 'executable-changed' })
    expect(t.listRuns).toHaveLength(1)
  })

  it('a caller\'s stop before the start runs nothing', async () => {
    const t = models()
    const stop = new AbortController()
    stop.abort()
    expect(await t.read(MANAGED, { mayStart: () => true, signal: stop.signal })).toEqual({ ok: false, reason: 'cancelled' })
    expect(t.runs).toHaveLength(0)
  })
})

// 2.1.3-beta.45 (#904): the read runs on a Codex newer than any tested here,
// so its answer is read strictly: no figure rather than a wrong one. A figure
// needs the share used and the length of its window; with no figure the
// account keeps the last reading it has (the accounts service).
describe('readUsage: an answer from a newer Codex gives a true figure or none', () => {
  const win = (over: Record<string, unknown> = {}) => ({ usedPercent: 21, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600, ...over })
  const week = (over: Record<string, unknown> = {}) => win({ usedPercent: 61, windowDurationMins: 10_080, ...over })
  const read = (answer: unknown) => setup({ version: '0.999.0', compatibility: 'too-new', helper: helper({ version: '0.999.0', read: answer }) }).ops.readUsage({ authRealmId: MANAGED })
  const figures = async (answer: unknown) => {
    const r = await read(answer)
    if (!r.ok) return r.reason
    return r.reading.limits.flatMap((l) => [l.primary, l.secondary].flatMap((w) => (w ? [`${l.limitId} ${w.windowMinutes} ${w.usedPercent}`] : [])))
  }

  it('reads the two windows of the account\'s own limit', async () => {
    expect(await figures({ rateLimits: { limitId: 'codex', primary: win(), secondary: week() } })).toEqual(['codex 300 21', 'codex 10080 61'])
  })

  it('gives nothing for an answer of another shape', async () => {
    for (const answer of [{}, [], 'x', 7, { limits: { primary: win() } }, { rateLimits: [win()] }, { rateLimits: 'x' }, { rateLimits: { primary: [21] } }, { rateLimits: { primary: win() }, rateLimitsByLimitId: [] }]) {
      expect(await figures(answer), JSON.stringify(answer)).toBe('schema')
    }
  })

  it('gives nothing, and never 0 percent, where the share used is missing or is not a whole number', async () => {
    for (const usedPercent of [undefined, null, '21', 21.5]) {
      expect(await figures({ rateLimits: { primary: win({ usedPercent }), secondary: week() } }), String(usedPercent)).toBe('schema')
    }
    expect(await figures({ rateLimits: { limitId: 'codex', planType: 'pro' } })).toBe('no-reading')
  })

  it('gives nothing where a window of the account\'s own limit has no length this app knows', async () => {
    for (const windowDurationMins of [undefined, null, 0, -300, 10_000_000]) {
      expect(await figures({ rateLimits: { limitId: 'codex', primary: win({ windowDurationMins }), secondary: week() } }), String(windowDurationMins)).toBe('no-reading')
      expect(await figures({ rateLimits: { limitId: 'codex', primary: win(), secondary: week({ windowDurationMins }) } }), String(windowDurationMins)).toBe('no-reading')
      expect(await figures({ rateLimits: { primary: win({ windowDurationMins }) } }), String(windowDurationMins)).toBe('no-reading')
    }
    for (const windowDurationMins of ['300', 300.5]) {
      expect(await figures({ rateLimits: { primary: win({ windowDurationMins }) } }), String(windowDurationMins)).toBe('schema')
    }
  })

  // A share below nothing is a broken answer, not an empty allowance: no figure at all, so the account keeps the last one it
  // had, with its age. Past the limit is used up, and stays so.
  it('gives nothing for a share below 0, alone or beside a good window, and shows a share over 100 as 100', async () => {
    for (const usedPercent of [-1, -100]) {
      expect(await read({ rateLimits: { limitId: 'codex', primary: win({ usedPercent }), secondary: week() } }), String(usedPercent)).toEqual({ ok: false, kind: 'transient', reason: 'no-reading' })
      expect(await figures({ rateLimits: { limitId: 'codex', primary: win(), secondary: week({ usedPercent }) } }), `the week beside a good window ${usedPercent}`).toBe('no-reading')
      expect(await figures({ rateLimits: { limitId: 'codex', primary: win(), secondary: week() }, rateLimitsByLimitId: { codex_other: { limitId: 'codex_other', limitName: 'Other', primary: win({ usedPercent }) } } }), `a further limit ${usedPercent}`).toBe('no-reading')
    }
    expect(await figures({ rateLimits: { limitId: 'codex', primary: win({ usedPercent: 101 }), secondary: week({ usedPercent: 0 }) } })).toEqual(['codex 300 100', 'codex 10080 0'])
  })

  it('a further limit\'s window of no known length is not drawn, and the account\'s own figures stand', async () => {
    const rateLimits = { limitId: 'codex', primary: win(), secondary: week() }
    const other = { limitId: 'codex_other', limitName: 'Other', primary: win({ usedPercent: 99, windowDurationMins: null }), secondary: week({ usedPercent: 5 }) }
    expect(await figures({ rateLimits, rateLimitsByLimitId: { codex: rateLimits, codex_other: other } })).toEqual(['codex 300 21', 'codex 10080 61', 'codex_other 10080 5'])
  })

  it('a second kind of limit (a spend limit) is no figure of its own: the windows are read, and without them nothing is', async () => {
    const individualLimit = { limit: '100', used: '90', remainingPercent: 10, resetsAt: Math.floor(Date.now() / 1000) + 3600 }
    expect(await figures({ rateLimits: { limitId: 'codex', primary: win(), secondary: week(), individualLimit, spendControlReached: true } })).toEqual(['codex 300 21', 'codex 10080 61'])
    expect(await figures({ rateLimits: { limitId: 'codex', individualLimit, spendControlReached: true } })).toBe('no-reading')
  })
})
