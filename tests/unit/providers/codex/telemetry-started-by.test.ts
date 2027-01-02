// #878: a session's conversation is one the user started. Codex writes a rollout
// for each of its sub-agents too, in the same folder and at the same time, so
// neither the claim by folder and time nor a hook that names a sub-agent's
// rollout may take it. Real files in temp folders, the real shape of the first
// line, made-up values.
import { describe, it, expect, vi, afterEach } from 'vitest'
import * as fs from 'node:fs'
import { join, dirname, basename } from 'path'
import { tmpdir } from 'os'
import { watchAndClaimRollout } from '../../../../src/main/providers/codex/telemetry'

const USER = '019dd000-0001-7000-8000-0000000000f1'
const CHILD = '019dd000-0001-7000-8000-0000000000f2'
const temps: string[] = []
const sources: Array<{ stop: () => void }> = []
afterEach(() => {
  for (const s of sources.splice(0)) s.stop()
  vi.useRealTimers()
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const t of temps.splice(0)) if (dirname(t) === tmpdir() && /^ccc-878-claim-/.test(basename(t))) fs.rmSync(t, { recursive: true, force: true })
})

function realm(): { sessions: string; put: (id: string, child: boolean) => string } {
  const base = fs.mkdtempSync(join(tmpdir(), 'ccc-878-claim-'))
  temps.push(base)
  const sessions = join(base, 'sessions')
  const now = new Date()
  const dir = join(sessions, String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, '0'), String(now.getUTCDate()).padStart(2, '0'))
  fs.mkdirSync(dir, { recursive: true })
  return {
    sessions,
    put: (id, child) => {
      const at = new Date().toISOString()
      const who = child
        ? { source: { subagent: { thread_spawn: { parent_thread_id: USER, depth: 1, agent_nickname: 'Ada' } } }, thread_source: 'subagent', parent_thread_id: USER, agent_nickname: 'Ada' }
        : { source: 'cli', thread_source: 'user' }
      const file = join(dir, `rollout-${at.slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`)
      fs.writeFileSync(file, JSON.stringify({ timestamp: at, type: 'session_meta', payload: { id, timestamp: at, cwd: '/p/demo', cli_version: '0.155.1', ...who } }) + '\n')
      return file
    },
  }
}

describe('a new conversation claimed by folder and time', () => {
  it('is never a sub-agent\'s, even when the sub-agent\'s rollout is the only one there', async () => {
    vi.useFakeTimers()
    const r = realm()
    const claims: string[] = []
    const spawned = Date.now()
    r.put(CHILD, true)
    const src = watchAndClaimRollout('sess-878', '/p/demo', spawned, () => {}, r.sessions, undefined, { onClaim: (c) => claims.push(c.id) })
    sources.push(src)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(claims).toEqual([])
    r.put(USER, false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(claims).toEqual([USER])
  })
})

describe('a hook that names a transcript', () => {
  it('a sub-agent\'s is not taken: the session stays on its own conversation', async () => {
    vi.useFakeTimers()
    const r = realm()
    const claims: string[] = []
    const releases: number[] = []
    const spawned = Date.now()
    const own = r.put(USER, false)
    const src = watchAndClaimRollout('sess-878h', '/p/demo', spawned, () => {}, r.sessions, undefined, { onClaim: (c) => claims.push(c.id), onRelease: () => releases.push(1) })
    sources.push(src)
    await vi.advanceTimersByTimeAsync(1_000)
    const child = r.put(CHILD, true)
    // Said as such, so the session need not ask again for each of its hooks.
    expect(src.noteExactRollout?.(child)).toBe('not-the-users')
    expect(src.noteExactRollout?.(own)).toMatchObject({ id: USER })
    // Its own, named by the hook, is said again as exact; nothing else ever was.
    expect(new Set(claims)).toEqual(new Set([USER]))
    expect(releases).toEqual([])
  })
})
