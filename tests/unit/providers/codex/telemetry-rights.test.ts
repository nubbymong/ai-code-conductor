// 2.1.3-beta.42 (#847): what the session may do, as its rollout says, on the
// status line's updates. Only lines of this run count, a line from before a
// part passed over never does, and a narrower mode is never shown than the
// session has. Real files in a temp folder; no Codex, no process.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, promises as fsPromises } from 'fs'
import { join, dirname, basename } from 'path'
import { tmpdir } from 'os'
import { watchAndClaimRollout, __codexCountsSettledForTests, type CodexClaimOptions } from '../../../../src/main/providers/codex/telemetry'
import type { StatuslineData } from '../../../../src/shared/types'

const ID = '019dd000-0001-7000-8000-0000000000c2'
const temps: string[] = []
const watches: { stop(): void }[] = []
afterEach(async () => {
  for (const w of watches.splice(0)) w.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  await __codexCountsSettledForTests()
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const t of temps.splice(0)) if (dirname(t) === tmpdir() && /^ccc-test-codex-rights-/.test(basename(t))) rmSync(t, { recursive: true, force: true })
})

const pad = (n: number) => String(n).padStart(2, '0')
function realm(): string {
  const base = mkdtempSync(join(tmpdir(), 'ccc-test-codex-rights-'))
  temps.push(base)
  return join(base, 'sessions')
}
function rolloutFile(sessions: string, id = ID, at = new Date()): string {
  const dir = join(sessions, String(at.getUTCFullYear()), pad(at.getUTCMonth() + 1), pad(at.getUTCDate()))
  mkdirSync(dir, { recursive: true })
  return join(dir, `rollout-x-${id}.jsonl`)
}
const now = () => new Date().toISOString()
const before = () => new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString()
const meta = (iso: string, id = ID) => JSON.stringify({ timestamp: iso, type: 'session_meta', payload: { id, timestamp: iso, cwd: '/p/demo', cli_version: '0.179.0' } })

type Kind = 'read-only' | 'standard' | 'full'
const RIGHTS: Record<Kind, object> = {
  'read-only': { approval_policy: 'on-request', approvals_reviewer: 'user', sandbox_policy: { type: 'read-only' } },
  standard: { approval_policy: 'on-request', approvals_reviewer: 'user', sandbox_policy: { type: 'workspace-write', network_access: false } },
  full: { approval_policy: 'never', approvals_reviewer: 'user', sandbox_policy: { type: 'danger-full-access' } },
}
const turn = (kind: Kind, iso = now()) => JSON.stringify({ timestamp: iso, type: 'turn_context', payload: { cwd: '/p/demo', model: 'gpt-6-astra', ...RIGHTS[kind] } })
const set = (kind: Kind, iso = now()) => JSON.stringify({ timestamp: iso, type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { cwd: '/p/demo', ...RIGHTS[kind] } } })
const event = (type: string, iso = now()) => JSON.stringify({ timestamp: iso, type: 'event_msg', payload: { type, turn_id: 't-1' } })
const tokens = (iso = now()) => JSON.stringify({ timestamp: iso, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0, total_tokens: 5 } }, rate_limits: null } })
const filler = (bytes: number) => {
  const line = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'x'.repeat(900) }] } })
  return Array.from({ length: Math.ceil(bytes / (line.length + 1)) }, () => line).join('\n') + '\n'
}
const write = (file: string, ...lines: string[]) => writeFileSync(file, lines.map((l) => l + '\n').join(''))
const append = (file: string, ...lines: string[]) => appendFileSync(file, lines.map((l) => l + '\n').join(''))

function watch(sessions: string, opts: CodexClaimOptions = { resumeId: ID }, since = Date.now() - 1000, session = 'sess-rights') {
  const updates: StatuslineData[] = []
  const src = watchAndClaimRollout(session, '/p/demo', since, (d) => updates.push(d), sessions, undefined, opts)
  watches.push(src)
  /** What the window holds: the last report it was sent. */
  const said = () => [...updates].reverse().find((u) => u.rights !== undefined)?.rights
  return { updates, said, src }
}
const sandboxOf = (r: StatuslineData['rights']) => (r?.turn ?? r?.conv)?.sandbox
const poll = () => vi.advanceTimersByTimeAsync(600)

describe('the rights of a running session', () => {
  it('a /permissions change is told within one poll, and another session\'s record changes nothing', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(now()), turn('standard'), tokens(), event('task_complete'))
    const w = watch(sessions)
    await poll()
    expect(sandboxOf(w.said())).toBe('workspace')
    // A sub-agent's own record, in the same folder, with full access.
    write(rolloutFile(sessions, '019dd000-0001-7000-8000-0000000000c3'), meta(now(), '019dd000-0001-7000-8000-0000000000c3'), turn('full'))
    await poll()
    expect(sandboxOf(w.said())).toBe('workspace')
    append(file, set('read-only'))
    await poll()
    expect(sandboxOf(w.said())).toBe('read-only')
  })

  it('a change while a turn runs is drawn when the turn ends, and the old rights written again do not undo it', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(now()), event('task_started'), turn('standard'), tokens())
    const w = watch(sessions)
    await poll()
    expect(w.said()?.turn?.sandbox).toBe('workspace')
    append(file, set('full'), turn('standard'))
    await poll()
    expect(w.said()?.turn?.sandbox).toBe('workspace')
    expect(w.said()?.conv?.sandbox).toBe('none')
    append(file, event('task_complete'))
    await poll()
    expect(w.said()?.turn).toBeUndefined()
    expect(w.said()?.conv?.sandbox).toBe('none')
  })

  it('lines older than the run say nothing: a resumed conversation shows its start\'s mode until this run writes', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions, ID, new Date(Date.now() - 3 * 24 * 3600 * 1000))
    write(file, meta(before()), turn('full', before()), tokens(before()), event('task_complete', before()))
    const w = watch(sessions)
    await poll()
    expect(w.said()).toBeUndefined()
    expect(w.updates.length).toBeGreaterThan(0)
    append(file, event('task_started'), turn('read-only'), tokens())
    await poll()
    expect(sandboxOf(w.said())).toBe('read-only')
  })

  it('a resume that names no rights keeps the full access the conversation had, and nothing else of it', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000)
    write(rolloutFile(sessions, ID, old), meta(before()), turn('full', before()), tokens(before()))
    const kept = watch(sessions, { resumeId: ID, rights: { keepsFullAccess: true } })
    await poll()
    expect(sandboxOf(kept.said())).toBe('none')
    kept.src.stop()
    const sessions2 = realm()
    write(rolloutFile(sessions2, ID, old), meta(before()), turn('read-only', before()), tokens(before()))
    const other = watch(sessions2, { resumeId: ID, rights: { keepsFullAccess: true } })
    await poll()
    expect(other.said()).toBeUndefined()
  })

  it('a session kept with no record of when its run began: not known until a line says it', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(before()), turn('standard', before()), tokens(before()))
    const w = watch(sessions, { resumeId: ID, rights: { unknownStart: true } })
    await poll()
    expect(w.said()).toEqual({ unknown: true })
    append(file, event('task_started'), turn('full'), tokens())
    await poll()
    expect(sandboxOf(w.said())).toBe('none')
  })

  it('a session kept through an app update counts its own run\'s lines', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    const began = Date.now() - 2 * 24 * 3600 * 1000
    write(file, meta(before()), turn('full', new Date(began + 1000).toISOString()), tokens(), event('task_complete', new Date(began + 2000).toISOString()))
    const w = watch(sessions, { resumeId: ID, rights: { since: began } })
    await poll()
    expect(sandboxOf(w.said())).toBe('none')
  })

  it('two sessions on one rollout: not known to either, then only lines written from then on', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(now()), turn('standard'), tokens())
    const a = watch(sessions)
    await poll()
    expect(sandboxOf(a.said())).toBe('workspace')
    const b = watch(sessions, { resumeId: ID }, Date.now() - 1000, 'sess-rights-2')
    await poll()
    append(file, set('read-only'), tokens())
    await poll()
    expect(a.said()).toEqual({ unknown: true })
    expect(b.said()).toEqual({ unknown: true })
    b.src.stop()
    await vi.advanceTimersByTimeAsync(5)
    append(file, tokens())
    await poll()
    expect(a.said()).toEqual({ unknown: true })
    append(file, set('standard'), tokens())
    await poll()
    expect(a.said()).toMatchObject({ conv: { sandbox: 'workspace' }, unknown: true })
    append(file, event('task_complete'), tokens())
    await poll()
    expect(a.said()?.unknown).toBeUndefined()
    expect(sandboxOf(a.said())).toBe('workspace')
  })
})

describe('the part of a large record that was passed over', () => {
  /** A turn on Standard at the start, then one long turn with a change to full access in its first part, read by no head or tail. */
  const long = (iso: () => string) => [meta(iso()), event('task_started', iso()), turn('standard', iso()), tokens(iso()), event('task_complete', iso())]

  it('claimed: not known from the head, then what the middle says', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, ...long(now))
    appendFileSync(file, filler(512 * 1024))
    append(file, set('full'), event('task_started'))
    appendFileSync(file, filler(2 * 1024 * 1024))
    const w = watch(sessions)
    expect(w.updates[0]?.rights).toEqual({ unknown: true })
    await vi.waitFor(() => expect(sandboxOf(w.said())).toBe('none'), { timeout: 10_000, interval: 20 })
    // The head's Standard was never shown as the session's.
    expect(w.updates.some((u) => sandboxOf(u.rights) === 'workspace')).toBe(false)
  })

  it('a middle that cannot be read stays not known', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, ...long(now))
    appendFileSync(file, filler(512 * 1024))
    append(file, set('full'), event('task_started'))
    appendFileSync(file, filler(2 * 1024 * 1024))
    const open = vi.spyOn(fsPromises, 'open').mockRejectedValue(new Error('unreadable'))
    const w = watch(sessions)
    await vi.waitFor(() => expect(open).toHaveBeenCalled())
    await __codexCountsSettledForTests()
    expect(w.said()).toEqual({ unknown: true })
  })

  it('gained at once: the same', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, ...long(now))
    const w = watch(sessions)
    await vi.waitFor(() => expect(sandboxOf(w.said())).toBe('workspace'), { timeout: 5_000, interval: 20 })
    appendFileSync(file, filler(512 * 1024) + set('full') + '\n' + event('task_started') + '\n' + filler(3 * 1024 * 1024))
    await vi.waitFor(() => expect(sandboxOf(w.said())).toBe('none'), { timeout: 10_000, interval: 20 })
  })

  // The turn that runs on full access starts in the passed-over part; a settings line in the tail says read-only. Until the
  // middle is read the running turn is not known, and the report says so.
  const tailSays = (file: string) => {
    write(file, ...long(now))
    appendFileSync(file, filler(512 * 1024))
    append(file, event('task_started'), turn('full'))
    appendFileSync(file, filler(2 * 1024 * 1024))
    append(file, set('read-only'))
  }
  const saidLess = (u: StatuslineData) => sandboxOf(u.rights) === 'read-only' && !u.rights?.unknown

  it('a settings line in the tail never says less access than the running turn has', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    tailSays(file)
    const w = watch(sessions)
    expect(w.updates[0]?.rights).toMatchObject({ conv: { sandbox: 'read-only' }, unknown: true })
    await vi.waitFor(() => expect(w.said()?.turn?.sandbox).toBe('none'), { timeout: 10_000, interval: 20 })
    expect(w.updates.some(saidLess)).toBe(false)
  })

  it('and where the middle cannot be read it stays not known', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    tailSays(file)
    const open = vi.spyOn(fsPromises, 'open').mockRejectedValue(new Error('unreadable'))
    const w = watch(sessions)
    await vi.waitFor(() => expect(open).toHaveBeenCalled())
    await __codexCountsSettledForTests()
    expect(w.said()).toMatchObject({ conv: { sandbox: 'read-only' }, unknown: true })
    expect(w.updates.some(saidLess)).toBe(false)
  })

  // While two sessions read one rollout, then one leaves, only lines written from then on count. A count of the part
  // passed over that was still out at that moment holds lines from before, the other session's among them.
  it('a count that ends after the other session on the rollout left puts nothing of those lines back', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(now()), event('task_started'), turn('full'), event('task_complete'))
    appendFileSync(file, filler(2 * 1024 * 1024))
    append(file, event('task_started'), turn('read-only'), event('task_complete'))
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const real = fsPromises.open
    const open = vi.spyOn(fsPromises, 'open').mockImplementation((async (...args: Parameters<typeof real>) => { await gate; return real(...args) }) as typeof real)
    const other = watch(sessions, { resumeId: ID }, Date.now() - 1000, 'sess-other')
    const w = watch(sessions)
    await vi.waitFor(() => expect(w.said()).toEqual({ unknown: true }), { timeout: 5_000, interval: 20 })
    await vi.waitFor(() => expect(open).toHaveBeenCalled(), { timeout: 5_000, interval: 20 })
    other.src.stop()
    append(file, tokens())
    const before = w.updates.length
    await vi.waitFor(() => expect(w.updates.length).toBeGreaterThan(before), { timeout: 5_000, interval: 20 })
    const left = w.updates.length
    release()
    await __codexCountsSettledForTests()
    append(file, tokens())
    await vi.waitFor(() => expect(w.updates.length).toBeGreaterThan(left + 1), { timeout: 5_000, interval: 20 })
    expect(w.said()).toEqual({ unknown: true })
    expect(w.updates.slice(before).some((u) => sandboxOf(u.rights) !== undefined)).toBe(false)
  })

  it('lines after the passed-over part are applied again over it', async () => {
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, ...long(now))
    appendFileSync(file, filler(512 * 1024))
    append(file, set('full'))
    appendFileSync(file, filler(2 * 1024 * 1024))
    append(file, set('read-only'))
    const w = watch(sessions)
    await __codexCountsSettledForTests()
    await vi.waitFor(() => expect(sandboxOf(w.said())).toBe('read-only'), { timeout: 10_000, interval: 20 })
    expect(w.updates.some((u) => sandboxOf(u.rights) === 'none')).toBe(false)
  })
})

describe('a claim let go', () => {
  it('takes what it said with it', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rolloutFile(sessions)
    write(file, meta(now()), turn('full'), tokens())
    const w = watch(sessions, {})
    await poll()
    await poll()
    expect(sandboxOf(w.said())).toBe('none')
    expect(w.src.refuteInferredClaim?.(file)).toBe(true)
    expect(w.said()).toEqual({})
  })
})
