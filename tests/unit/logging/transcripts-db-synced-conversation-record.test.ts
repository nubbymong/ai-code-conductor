// Fix direction 3: the durable session -> conversation
// record (session_conversation) is committed with synchronous=FULL, so it
// survives an OS crash or power loss right after the bind that wrote it. The
// rest of the database stays on WAL with synchronous=NORMAL.
//
// Host-safe: better-sqlite3 (built for Electron) is replaced by a fake that
// records the order of pragmas and transactions; the SQL itself is covered by
// the native tests (npm run test:unit:native).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ events: [] as string[] }))

vi.mock('better-sqlite3', () => {
  class FakeStatement {
    constructor(private readonly sql: string) {}
    run() {
      h.events.push(`run ${this.sql.replace(/\s+/g, ' ').trim()}`)
      return { changes: 0, lastInsertRowid: 0 }
    }
    // A table with no row answers nothing; an aggregate always answers one row (the clean-up marker's MAX).
    get() { return /\bAS top\b/.test(this.sql) ? { top: null } : undefined }
    all() { return [] }
    iterate() { return [][Symbol.iterator]() }
    pluck() { return this }
    raw() { return this }
  }
  class FakeDatabase {
    exec() { return this }
    prepare(sql: string) { return new FakeStatement(sql) }
    pragma(text: string) { h.events.push(`pragma ${text}`); return [] }
    transaction(fn: (...args: unknown[]) => unknown) {
      return (...args: unknown[]) => {
        h.events.push('begin')
        const out = fn(...args)
        h.events.push('commit')
        return out
      }
    }
    close() {}
  }
  return { default: FakeDatabase }
})

const { openTranscriptsDb } = await import('../../../src/main/logging/transcripts-db')

beforeEach(() => { h.events = [] })

describe('the session_conversation upsert is a synced commit', () => {
  it('synchronous is FULL for the whole transaction and back to NORMAL after it', () => {
    const db = openTranscriptsDb(':memory:')
    h.events = []
    db.upsertSessionConversation({ sessionId: 'T', uuid: '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb', path: 'P:/x.jsonl', updatedAt: 1 })
    const at = (pred: (e: string) => boolean) => h.events.findIndex(pred)
    const full = at((e) => e === 'pragma synchronous = FULL')
    const begin = at((e) => e === 'begin')
    const upsert = at((e) => e.startsWith('run INSERT INTO session_conversation'))
    const commit = at((e) => e === 'commit')
    const normal = at((e) => e === 'pragma synchronous = NORMAL')
    expect(full).toBeGreaterThanOrEqual(0)
    expect([full, begin, upsert, commit, normal]).toEqual([...[full, begin, upsert, commit, normal]].sort((a, b) => a - b))
    expect(new Set([full, begin, upsert, commit, normal]).size).toBe(5)
  })

  it('other writes keep the database default (no synced commit asked)', () => {
    const db = openTranscriptsDb(':memory:')
    h.events = []
    db.insertRun({ sessionId: 'T', configId: null, configLabel: 'x', projectCwd: null, accountEmail: null, profileId: null, provider: 'claude', startedAt: 1 } as never)
    expect(h.events.some((e) => e.startsWith('pragma synchronous'))).toBe(false)
  })
})
