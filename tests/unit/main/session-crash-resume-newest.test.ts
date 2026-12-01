// aicc_planning#466: after a hard stop (an OS crash, a power loss, a killed
// main process) a restored Claude Code tab resumes the conversation it was on,
// not the one it was on at the last save of the tab list.
//
// Three parts, each pinned here with the REAL transcript binder where the
// binder matters:
//   1. A move to another conversation (/clear, /resume) is saved at once,
//      and a repeat of the same bind writes nothing (session-durability.ts
//      persistOnMove, fed by the binder's onExactBind).
//   2. At the start, a tab takes its durable conversation record when that
//      is newer than the saved file, names another conversation, and its
//      transcript is there (session-restore-newest.ts); anything else, and
//      every file an older version saved with no newer record, restores
//      exactly as before, apart from the one-tab rule pinned at the bottom
//      of this file (aicc_planning#235).
//   3. That runs before the first spawn, so the spawn's resume bind keeps
//      the record on the newer conversation.
//   4. A tab whose new transcript is not written yet (Claude Code writes it
//      at the first message) is saved with no target and the conversation
//      it is bound to (pendingResumeUuid), so a save of the tab list before
//      that first message does not hide its record from the next start.
//   5. Every write main makes stamps when it read the binder for the file's
//      targets (resumeTargetsAt), and a record counts as newer only when it
//      is later than that: a record from before a later move whose own
//      record was lost never brings back the conversation the tab left.
//   6. Which tabs are read is the provider registry's answer for each tab's
//      own provider (SessionProvider.recordedByTranscriptBinder, Claude
//      Code's package alone declares it); a tab saved with no provider is
//      the default provider's. Never a provider name in the rule.
import { describe, it, expect, vi } from 'vitest'
import { createSessionDurability } from '../../../src/main/session-durability'
import { makeTranscriptBinder } from '../../../src/main/logging/transcript-binder'
import { preferNewerConversationRecords, type ConversationRecord } from '../../../src/main/session-restore-newest'
import { enrichSessionStateWithResumeTargets } from '../../../src/main/session-resume-enrich'
import type { SessionState } from '../../../src/main/session-state'
import type { ProviderId } from '../../../src/shared/providers/ids'

/** Whose tabs are read against the records, as main answers it with the
 *  app's own provider packages (app-session-durability.ts asks the registry
 *  for SessionProvider.recordedByTranscriptBinder; the last describe below
 *  pins this answer to the packages' declarations). */
const binderRecords = (provider: ProviderId) => provider === 'claude'

const A = { uuid: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cwd: 'P:/repo' }
const B = { uuid: '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb', cwd: 'P:/repo' }
const C = { uuid: '33333333-cccc-4ccc-8ccc-cccccccccccc', cwd: 'P:/repo' }
const D = { uuid: '44444444-dddd-4ddd-8ddd-dddddddddddd', cwd: 'P:/repo' }
const ALL = [A, B, C, D]
const pathOf = (t: { uuid: string }) => `P:/home/.claude/projects/P--repo/${t.uuid}.jsonl`
const none = { uuid: undefined, cwd: undefined }

/**
 * The app as main composes it, with the real binder: its exact binds go to a
 * fake session_conversation store (one row per tab, a conversation evicted
 * from every other tab's row, as transcripts-db does) and its onExactBind to
 * the durability core's persistOnMove, as logging-service.ts wires it.
 */
function rig() {
  let now = 1_000
  let nextId = 1
  const timers = new Map<number, { at: number; cb: () => void }>()
  const advance = (ms: number) => {
    now += ms
    for (const [id, t] of [...timers.entries()].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at <= now && timers.delete(id)) t.cb()
    }
  }
  const rows = new Map<string, ConversationRecord>()
  /** While on, a bind's record never reaches the database (the logging worker
   *  not listening at the bind and the app stopping before it is back, a quit
   *  while it is busy, a stop before it commits). */
  let recordsLost = false
  /** Conversations whose transcript is not there (or its head cannot be read) yet. */
  const unwritten = new Set<string>()
  const resolve = (p: string) => {
    const t = ALL.find((x) => pathOf(x) === p)
    return t && !unwritten.has(t.uuid) ? { ...t } : null
  }
  const binder = makeTranscriptBinder({
    supervisor: { bindTranscript: () => {} },
    canonicalize: (p: string) => (p.endsWith('.jsonl') ? p : null),
    heuristicBinder: { bindOnce: () => null, forget: () => {} },
    setTimer: (cb: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: now + ms, cb }); return id },
    clearTimer: (id: unknown) => { timers.delete(id as number) },
    debounceMs: 100,
    heuristicDelayMs: 20_000,
    persist: (sessionId, path, uuid) => {
      if (recordsLost) return
      for (const [other, r] of rows) if (other !== sessionId && r.uuid === uuid) rows.delete(other)
      rows.set(sessionId, { uuid, path, updatedAt: now })
    },
    onExactBind: (sessionId) => { core.persistOnMove(sessionId) },
  })
  /** The saved file: a copy of the state taken at each write that succeeded.
   *  A copy, because the state main hands to the write is its own cache, which
   *  a later re-stamp changes in place; the file does not change with it. */
  const disk: SessionState[] = []
  let writesFail = false
  const save = vi.fn((s: SessionState) => {
    if (writesFail) return false
    disk.push(JSON.parse(JSON.stringify(s)) as SessionState)
    return true
  })
  /** Every later write fails (a held file, a full disk, the read-failure latch), or works again. */
  const failWrites = (on: boolean) => { writesFail = on }
  /** The saved file as the last write that succeeded left it. */
  const file = () => disk.at(-1)!
  const log = vi.fn()
  const core = createSessionDurability({
    enrichDeps: {
      getExactResumeTarget: (id: string) => binder.getExactResumeTarget(id),
      getLatestTranscriptPath: (id: string) => binder.getLatestTranscriptPath(id),
      isExactBindSourceActive: () => true,
      isBinderAvailable: () => true,
      getLastExactResumeTarget: (id: string) => binder.getLastExactResumeTarget(id),
      resolveResumeTargetFromTranscript: resolve,
    },
    save,
    retainSessions: (open: ReadonlySet<string>) => binder.retainLastExact(open),
    // Main's one clock: the records' times and the file's resumeTargetsAt.
    now: () => now,
    log,
  })
  /** A hook or status line reports the tab's transcript; the debounce settles. */
  const bind = (id: string, t: { uuid: string }) => { binder.notifyTranscriptPath(id, pathOf(t)); advance(100) }
  /** What the saved file holds for a tab. */
  const written = (id: string) => {
    const s = file().sessions.find((x) => x.id === id)
    return s ? { uuid: s.resumeUuid, cwd: s.resumeCwd } : undefined
  }
  /** The conversation the saved file marks a tab as bound to with no transcript yet. */
  const boundUnwritten = (id: string) => file().sessions.find((x) => x.id === id)?.pendingResumeUuid
  /** The renderer's save of the tab list, stamped with the clock now. */
  const rendererSave = (tabs: Array<Record<string, unknown>>) =>
    core.saveEnriched({ sessions: tabs.map((t) => ({ provider: 'claude', ...t })) as any, activeSessionId: null, savedAt: now } as SessionState)
  /** The next start: the saved file, read back through the restore step. */
  const nextStart = async () => {
    const loaded = JSON.parse(JSON.stringify(file())) as SessionState
    return preferNewerConversationRecords(loaded, {
      recordsConversationsOf: binderRecords,
      readRecord: async (id) => rows.get(id) ?? null,
      resolveResumeTargetFromTranscript: resolve,
    })
  }
  const loseRecords = (on: boolean) => { recordsLost = on }
  return { binder, d: core, save, failWrites, file, log, rows, loseRecords, unwritten, bind, written, boundUnwritten, rendererSave, nextStart, advance, clock: () => now }
}

describe('a move to another conversation is saved at once (aicc_planning#466, part 1)', () => {
  it('a /clear that no save of the tab list sees: the saved file now holds the new conversation', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    expect(r.written('T')).toEqual(A)
    r.save.mockClear()
    r.bind('T', B) // /clear: the hook names the new transcript; no renderer save follows
    expect(r.save).toHaveBeenCalledOnce()
    expect(r.written('T')).toEqual(B)
  })

  it('a repeat bind of the same conversation (every hook and status line tick) writes nothing more', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.bind('T', B)
    r.save.mockClear()
    for (let i = 0; i < 5; i++) r.bind('T', B)
    expect(r.save).not.toHaveBeenCalled()
    // Asked directly with nothing changed: still no write.
    expect(r.d.persistOnMove('T')).toBe(false)
    expect(r.save).not.toHaveBeenCalled()
  })

  it('a Restart that resumes the same conversation writes nothing (its first bind changes nothing)', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.save.mockClear()
    r.binder.endRun('T')
    r.binder.registerRun('T', A.cwd, 2)
    r.bind('T', A) // the respawn's resume bind
    expect(r.save).not.toHaveBeenCalled()
  })

  it("the write keeps the tab list's own save time, and stamps the time main read the binder for it", () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    const savedAt = r.file().savedAt
    r.advance(60_000)
    r.bind('T', B)
    expect(r.file().savedAt).toBe(savedAt)
    expect(r.file().resumeTargetsAt).toBe(r.clock())
    // The move's own record is not later than the write that holds it.
    expect(r.file().resumeTargetsAt).toBeGreaterThanOrEqual(r.rows.get('T')!.updatedAt)
  })

  it('every write main makes stamps that time (a save of the tab list, a save on a move, an exit flush); a write that fails leaves the time on disk as it was', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.advance(1_000)
    // The renderer dates its save before the IPC hop; main stamps its own time.
    r.d.saveEnriched({ sessions: [{ id: 'T', provider: 'claude' }], activeSessionId: null, savedAt: r.clock() - 50 } as unknown as SessionState)
    expect(r.file().savedAt).toBe(r.clock() - 50)
    expect(r.file().resumeTargetsAt).toBe(r.clock())
    r.advance(1_000)
    r.bind('T', B)
    expect(r.file().resumeTargetsAt).toBe(r.clock())
    r.advance(1_000)
    r.d.flushOnExit('before-quit')
    expect(r.file().resumeTargetsAt).toBe(r.clock())
    const onDisk = r.file()
    const stampOnDisk = onDisk.resumeTargetsAt
    r.failWrites(true)
    r.advance(1_000)
    r.bind('T', C)
    r.d.flushOnExit('SIGTERM')
    expect(r.save).toHaveBeenCalledTimes(5)
    expect(r.file()).toBe(onDisk)
    expect(r.file().resumeTargetsAt).toBe(stampOnDisk)
    expect(stampOnDisk).toBeLessThan(r.clock())
  })

  it('nothing is written before the first save this run, after a clear, or for a tab the saved state does not hold', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A) // no save yet this run
    expect(r.save).not.toHaveBeenCalled()
    r.rendererSave([{ id: 'T' }])
    r.save.mockClear()
    r.bind('X', C) // a tab the saved set does not hold (not saved yet)
    expect(r.save).not.toHaveBeenCalled()
    r.d.noteCleared(true) // Don't open / Close without saving
    r.save.mockClear()
    r.bind('T', B)
    expect(r.save).not.toHaveBeenCalled()
  })

  it('a move of a tab no save holds writes nothing, even when a held tab has changed since the last write', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.bind('T', B) // /clear: B is not written yet, so T is saved with no target
    expect(r.written('T')).toEqual(none)
    r.unwritten.delete(B.uuid) // T's first message writes B: a repeat bind, no move
    r.bind('T', B)
    r.save.mockClear()
    r.binder.registerRun('X', C.cwd, 2)
    r.bind('X', C) // a tab opened since the last save moves to its first conversation
    expect(r.save).not.toHaveBeenCalled()
  })

  it('a /clear whose transcript is not written yet: saved with no target, and with the conversation the tab is bound to', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    expect(r.boundUnwritten('T')).toBeUndefined()
    r.unwritten.add(B.uuid)
    r.bind('T', B)
    expect(r.written('T')).toEqual(none)
    expect(r.boundUnwritten('T')).toBe(B.uuid)
  })

  it('a second /clear before the first message: written again, now bound to the newer conversation', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.unwritten.add(C.uuid)
    r.bind('T', B)
    r.save.mockClear()
    r.bind('T', C)
    expect(r.save).toHaveBeenCalledOnce()
    expect(r.written('T')).toEqual(none)
    expect(r.boundUnwritten('T')).toBe(C.uuid)
  })

  it('once the transcript is there, the next write names it as the target and drops the bound mark (an exit flush, then a save of the tab list)', () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.bind('T', B)
    expect(r.boundUnwritten('T')).toBe(B.uuid)
    r.unwritten.delete(B.uuid)
    // The exit flush re-stamps main's own cached state, which carries the mark.
    r.d.flushOnExit('before-quit')
    expect(r.written('T')).toEqual(B)
    expect(r.boundUnwritten('T')).toBeUndefined()
    r.rendererSave([{ id: 'T' }])
    expect(r.written('T')).toEqual(B)
    expect(r.boundUnwritten('T')).toBeUndefined()
  })

  it('a save that is not written is logged as refused or failed, never as a refusal alone (the move, the exit flush, the running times)', () => {
    const notWritten = /was not written \(the read-failure latch REFUSED it, or the write failed\); the file on disk is as it was/
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.failWrites(true)
    r.log.mockClear()
    r.bind('T', B)
    expect(r.log.mock.calls.map((c) => c[0]).join('\n')).toMatch(new RegExp(`the save on the move of session T [^\\n]*${notWritten.source}`))
    r.log.mockClear()
    r.d.flushOnExit('SIGTERM')
    expect(r.log.mock.calls.map((c) => c[0]).join('\n')).toMatch(new RegExp(`durable flush on SIGTERM ${notWritten.source}`))
    const log = vi.fn()
    const times = createSessionDurability({
      enrichDeps: {
        getExactResumeTarget: () => null,
        getLatestTranscriptPath: () => null,
        isExactBindSourceActive: () => true,
        resolveResumeTargetFromTranscript: () => null,
        getConversationRunningTimes: () => [{ id: A.uuid, ms: 1_000, until: 1 }],
      },
      save: () => false,
      log,
    })
    times.noteCleared(true)
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(new RegExp(`running times were not written on clear \\(the read-failure latch REFUSED it, or the write failed\\)`))
  })

  it('two tabs in one project folder: one moves, the other keeps its own, and neither takes the other\'s', () => {
    const r = rig()
    r.binder.registerRun('T1', A.cwd, 1)
    r.binder.registerRun('T2', B.cwd, 1)
    r.bind('T1', A)
    r.bind('T2', B)
    r.rendererSave([{ id: 'T1' }, { id: 'T2' }])
    r.bind('T1', C)
    expect(r.written('T1')).toEqual(C)
    expect(r.written('T2')).toEqual(B)
    // T2 trying to take T1's conversation is refused by the one-owner rule: no write.
    r.save.mockClear()
    r.bind('T2', C)
    expect(r.save).not.toHaveBeenCalled()
  })
})

describe('the next start takes the newer record (aicc_planning#466, parts 2 and 3)', () => {
  it('the hard stop after a /clear: the tab resumes the conversation from after the /clear', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.bind('T', B)
    r.bind('T', C) // two /clears
    const state = await r.nextStart()
    expect(state!.sessions[0]).toMatchObject({ id: 'T', resumeUuid: C.uuid, resumeCwd: C.cwd })
  })

  it('a /clear whose transcript is written only at the first message: saved with no conversation, then restored on the record once its transcript is there', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.advance(1_000)
    r.bind('T', B) // the hook names B before Claude Code has written it
    expect(r.written('T')).toEqual(none) // never A, the conversation it left
    r.unwritten.delete(B.uuid) // the first message writes it; no bind, no save follows
    const state = await r.nextStart()
    expect(state!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
  })

  it('a /clear, then a save of the tab list before the first message, then that message: the tab resumes the new conversation', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.advance(1_000)
    r.bind('T', B) // /clear: the hook names B before Claude Code has written it
    r.advance(1_000)
    r.rendererSave([{ id: 'T' }, { id: 'U' }]) // a tab opened: saved later than T's record
    expect(r.file().savedAt).toBeGreaterThan(r.rows.get('T')!.updatedAt)
    r.advance(60_000)
    r.unwritten.delete(B.uuid) // the first message writes B
    r.bind('T', B) // its hooks repeat the same path: no move, nothing saved
    const state = await r.nextStart()
    expect(state!.sessions.find((s) => s.id === 'T')).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
  })

  it('a new tab whose first bind lands before its first save, then its first message: it resumes its conversation', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(C.uuid)
    r.binder.registerRun('X', C.cwd, 2)
    r.advance(500)
    r.bind('X', C) // no save holds X yet: nothing written
    r.advance(1_000)
    r.rendererSave([{ id: 'T' }, { id: 'X' }]) // its first save, before its first message
    r.unwritten.delete(C.uuid)
    const state = await r.nextStart()
    expect(Object.fromEntries(state!.sessions.map((s) => [s.id, s.resumeUuid]))).toEqual({ T: A.uuid, X: C.uuid })
  })

  it('two /clears before the first message and the second record lost: never the conversation the tab left', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.unwritten.add(C.uuid)
    r.advance(1_000)
    r.bind('T', B)
    const bRecord = { ...r.rows.get('T')! }
    r.advance(1_000)
    r.rendererSave([{ id: 'T' }])
    r.advance(1_000)
    r.bind('T', C)
    r.rows.set('T', bRecord) // the record of the move to C never reached the disk
    r.unwritten.delete(B.uuid)
    r.unwritten.delete(C.uuid)
    const state = await r.nextStart()
    expect(state!.sessions[0].resumeUuid).toBeUndefined()
  })

  it('the same with no save of the tab list between the two /clears: no conversation, never the one the tab left', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.unwritten.add(B.uuid)
    r.unwritten.add(C.uuid)
    r.advance(1_000)
    r.bind('T', B) // its record is written
    r.advance(1_000)
    r.loseRecords(true)
    r.bind('T', C) // the file marks T bound to C; C's record never reaches the database
    expect(r.boundUnwritten('T')).toBe(C.uuid)
    expect(r.rows.get('T')!.uuid).toBe(B.uuid)
    r.unwritten.delete(B.uuid)
    r.unwritten.delete(C.uuid)
    const state = await r.nextStart()
    expect(state!.sessions[0].resumeUuid).toBeUndefined()
  })

  it("a later move whose record is lost, then a hard stop: the conversation the file holds, never the one the tab left", async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.advance(1_000)
    r.bind('T', B) // its record is written, later than the save of the tab list
    r.advance(1_000)
    r.loseRecords(true)
    r.bind('T', C) // the file holds C; C's record never reaches the database
    expect(r.written('T')).toEqual(C)
    expect(r.rows.get('T')!.uuid).toBe(B.uuid)
    const state = await r.nextStart()
    expect(state!.sessions[0]).toMatchObject({ resumeUuid: C.uuid, resumeCwd: C.cwd })
  })

  it('the same after a clean quit (its exit flush): the conversation the file holds', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.advance(1_000)
    r.bind('T', B)
    r.advance(1_000)
    r.loseRecords(true) // the quit lands while the logging worker is busy
    r.bind('T', C)
    r.advance(1_000)
    r.d.flushOnExit('before-quit')
    expect(r.written('T')).toEqual(C)
    const state = await r.nextStart()
    expect(state!.sessions[0]).toMatchObject({ resumeUuid: C.uuid, resumeCwd: C.cwd })
  })

  it('a move whose write fails: the time on disk is as it was, so its record still wins at the next start', async () => {
    const r = rig()
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    r.failWrites(true) // a held file, a full disk, or the read-failure latch
    r.advance(1_000)
    r.bind('T', B)
    expect(r.written('T')).toEqual(A)
    const state = await r.nextStart()
    expect(state!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
  })

  it('two tabs in one folder, each moved since the save: each resumes its own, never swapped or shared', async () => {
    const r = rig()
    r.binder.registerRun('T1', A.cwd, 1)
    r.binder.registerRun('T2', B.cwd, 1)
    r.bind('T1', A)
    r.bind('T2', B)
    r.rendererSave([{ id: 'T1' }, { id: 'T2' }])
    r.advance(1_000)
    r.bind('T2', C) // T2 moves on and lets B go
    r.bind('T1', B) // T1 resumes B
    const state = await r.nextStart()
    const byId = Object.fromEntries(state!.sessions.map((s) => [s.id, s.resumeUuid]))
    expect(byId).toEqual({ T1: B.uuid, T2: C.uuid })
  })

  it('after that load, the first spawn resumes the newer conversation and the record still names it (no stale overwrite)', async () => {
    const r = rig()
    // Last run: a save on A, a /clear to B that never reached the file (the
    // older version's behaviour: no save on a move).
    r.binder.registerRun('T', A.cwd, 1)
    r.bind('T', A)
    r.rendererSave([{ id: 'T' }])
    const stale = JSON.parse(JSON.stringify(r.file())) as SessionState
    r.advance(1_000)
    r.bind('T', B)
    expect(r.rows.get('T')?.uuid).toBe(B.uuid)
    // This start: the stale file is loaded and read through the restore step.
    const loaded = await preferNewerConversationRecords(stale, {
      recordsConversationsOf: binderRecords,
      readRecord: async (id) => r.rows.get(id) ?? null,
      resolveResumeTargetFromTranscript: (p) => (ALL.find((x) => pathOf(x) === p) ? { ...ALL.find((x) => pathOf(x) === p)! } : null),
    })
    const target = { uuid: loaded!.sessions[0].resumeUuid!, cwd: loaded!.sessions[0].resumeCwd! }
    expect(target).toEqual(B)
    // The spawn resumes it, and its resume bind is an exact bind of that conversation.
    r.binder.endRun('T')
    r.binder.registerRun('T', target.cwd, 2)
    r.bind('T', target)
    expect(r.rows.get('T')?.uuid).toBe(B.uuid)
  })
})

describe('preferNewerConversationRecords: what the start resumes (aicc_planning#466)', () => {
  const SAVED_AT = 5_000
  const file = (tabs: Array<Record<string, unknown>>): SessionState =>
    ({ sessions: tabs.map((t) => ({ provider: 'claude', ...t })) as any, activeSessionId: null, savedAt: SAVED_AT } as SessionState)
  const onA = (id = 'T') => ({ id, resumeUuid: A.uuid, resumeCwd: A.cwd })
  const rec = (t: { uuid: string }, updatedAt: number): ConversationRecord => ({ uuid: t.uuid, path: pathOf(t), updatedAt })
  const readable = (p: string) => { const t = ALL.find((x) => pathOf(x) === p); return t ? { ...t } : null }
  const run = (state: SessionState, records: Record<string, ConversationRecord | null>, extra: Partial<Parameters<typeof preferNewerConversationRecords>[1]> = {}) => {
    const log = vi.fn()
    const readRecord = vi.fn(async (id: string) => records[id] ?? null)
    return {
      log,
      readRecord,
      result: preferNewerConversationRecords(state, { recordsConversationsOf: binderRecords, readRecord, resolveResumeTargetFromTranscript: readable, log, ...extra }),
    }
  }

  it('a newer record naming another conversation whose transcript is there wins, and the log names the record', async () => {
    const { result, log } = run(file([onA()]), { T: rec(B, SAVED_AT + 1) })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/tab T resumes 22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb \(its conversation record of .*which had 11111111-aaaa/)
  })

  it('a record older than the saved file (a file an older version saved): the saved target, exactly as before', async () => {
    const before = file([onA()])
    const copy = JSON.parse(JSON.stringify(before))
    const { result, log } = run(before, { T: rec(B, SAVED_AT - 1) })
    expect(await result).toEqual(copy)
    expect(log.mock.calls[0][0]).toMatch(/tab T resumes 11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa \(the saved tab state; its conversation record is not newer\)/)
  })

  it('a record from the same moment as the save is not newer: the saved target', async () => {
    const { result } = run(file([onA()]), { T: rec(B, SAVED_AT) })
    expect((await result)!.sessions[0].resumeUuid).toBe(A.uuid)
  })

  it("a record later than the tab list's save but not than main's last write of the targets: the saved target", async () => {
    // A save on a move or an exit flush since: the file's targets already reflect the record.
    const before = { ...file([onA()]), resumeTargetsAt: SAVED_AT + 10 }
    const copy = JSON.parse(JSON.stringify(before))
    const { result, log } = run(before, { T: rec(B, SAVED_AT + 5) })
    expect(await result).toEqual(copy)
    expect(log.mock.calls[0][0]).toMatch(/tab T resumes 11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa \(the saved tab state; its conversation record is not newer\)/)
  })

  it("a record later than main's last write of the targets wins, and the log names that write's time", async () => {
    const { result, log } = run({ ...file([onA()]), resumeTargetsAt: SAVED_AT + 10 }, { T: rec(B, SAVED_AT + 11) })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
    const lastWrite = new Date(SAVED_AT + 10).toISOString()
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toContain(`newer than the saved tab state, last written at ${lastWrite}, which had ${A.uuid}`)
  })

  it('a save time later than the stamped one (a clock set back between them): the later one counts', async () => {
    const { result } = run({ ...file([onA()]), resumeTargetsAt: SAVED_AT - 100 }, { T: rec(B, SAVED_AT - 50) })
    expect((await result)!.sessions[0].resumeUuid).toBe(A.uuid)
  })

  it('no record (or logging off this run): the saved target, exactly as before', async () => {
    const before = file([onA()])
    const copy = JSON.parse(JSON.stringify(before))
    const { result } = run(before, {})
    expect(await result).toEqual(copy)
  })

  it('a newer record on the same conversation: the saved target as it is', async () => {
    const { result } = run(file([onA()]), { T: rec(A, SAVED_AT + 1) })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: A.uuid, resumeCwd: A.cwd })
  })

  it('a newer record whose transcript is not there: the saved target', async () => {
    const { result, log } = run(file([onA()]), { T: rec(B, SAVED_AT + 1) }, { resolveResumeTargetFromTranscript: () => null })
    expect((await result)!.sessions[0].resumeUuid).toBe(A.uuid)
    expect(log.mock.calls[0][0]).toMatch(/is not there or cannot be read/)
  })

  it('a record whose transcript head names another conversation than the record: the saved target', async () => {
    const { result } = run(file([onA()]), { T: rec(B, SAVED_AT + 1) }, { resolveResumeTargetFromTranscript: () => ({ ...C }) })
    expect((await result)!.sessions[0].resumeUuid).toBe(A.uuid)
  })

  it('a tab saved with no conversation takes its newer record', async () => {
    const { result } = run(file([{ id: 'T' }]), { T: rec(B, SAVED_AT + 1) })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
  })

  it('a tab saved with no target, bound to its record\'s conversation: takes it even when the record is older than the save, and the log says why', async () => {
    const { result, log } = run(file([{ id: 'T', pendingResumeUuid: B.uuid }]), { T: rec(B, SAVED_AT - 1_000) })
    const s = (await result)!.sessions[0]
    expect(s).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
    expect(s).not.toHaveProperty('pendingResumeUuid')
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/tab T resumes 22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb \(its conversation record of .*names as bound before its transcript was written\)/)
  })

  it('bound to one conversation, an older record naming another: as saved, with no target', async () => {
    const before = file([{ id: 'T', pendingResumeUuid: C.uuid }])
    const copy = JSON.parse(JSON.stringify(before))
    const { result } = run(before, { T: rec(B, SAVED_AT - 1) })
    expect(await result).toEqual(copy)
  })

  it('a tab saved with a target: a bound mark beside it is not followed, and an older record keeps the saved target', async () => {
    const { result } = run(file([{ ...onA(), pendingResumeUuid: B.uuid }]), { T: rec(B, SAVED_AT - 1) })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: A.uuid, resumeCwd: A.cwd })
  })

  it('bound to the record\'s conversation but its transcript is still not there: as saved, with no target', async () => {
    const { result, log } = run(file([{ id: 'T', pendingResumeUuid: B.uuid }]), { T: rec(B, SAVED_AT - 1) }, { resolveResumeTargetFromTranscript: () => null })
    expect((await result)!.sessions[0].resumeUuid).toBeUndefined()
    // Not "newer": the record is older than the save and was read for the mark.
    expect(log.mock.calls[0][0]).toMatch(/tab T resumes no conversation \(the saved tab state; its conversation record names 22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb, whose transcript is not there or cannot be read\)/)
  })

  it('bound to the conversation another tab is restored on: as saved, never two tabs on one conversation', async () => {
    const { result, log } = run(file([{ id: 'T1', pendingResumeUuid: B.uuid }, { id: 'T2', resumeUuid: B.uuid, resumeCwd: B.cwd }]), { T1: rec(B, SAVED_AT - 1) })
    expect((await result)!.sessions.map((x) => x.resumeUuid)).toEqual([undefined, B.uuid])
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/tab T1 resumes no conversation \(the saved tab state; its conversation record names 22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb, which tab T2 is restored on\)/)
  })

  it('a newer record onto the conversation another tab is restored on: both keep their saved targets', async () => {
    // T2's own record was lost; T1's newer record names T2's saved conversation.
    const { result, log } = run(file([onA('T1'), { id: 'T2', resumeUuid: B.uuid, resumeCwd: B.cwd }]), { T1: rec(B, SAVED_AT + 1) })
    const s = (await result)!.sessions
    expect(s.map((x) => x.resumeUuid)).toEqual([A.uuid, B.uuid])
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/tab T1 resumes 11111111-aaaa.*which tab T2 is restored on/)
  })

  it('dropping one move can clash with another: checked again until no two tabs share a conversation', async () => {
    // T2 moved from B to C, T1 from A to B, T3 from D to A. T2's record is
    // lost and points nowhere, so T1 cannot take B; then T3 cannot take A.
    const state = file([onA('T1'), { id: 'T2', resumeUuid: B.uuid, resumeCwd: B.cwd }, { id: 'T3', resumeUuid: D.uuid, resumeCwd: D.cwd }])
    const { result } = run(state, { T1: rec(B, SAVED_AT + 1), T3: rec(A, SAVED_AT + 2) })
    const ids = (await result)!.sessions.map((x) => x.resumeUuid)
    expect(ids).toEqual([A.uuid, B.uuid, D.uuid])
    expect(new Set(ids).size).toBe(3)
  })

  it('two tabs that both moved, onto each other\'s saved conversations: both take their records', async () => {
    const state = file([onA('T1'), { id: 'T2', resumeUuid: B.uuid, resumeCwd: B.cwd }])
    const { result } = run(state, { T1: rec(B, SAVED_AT + 1), T2: rec(A, SAVED_AT + 2) })
    expect((await result)!.sessions.map((x) => x.resumeUuid)).toEqual([B.uuid, A.uuid])
  })

  it('Terminal only and Codex tabs are never read or changed', async () => {
    const codex = { id: 'X', provider: 'codex', resumeUuid: C.uuid, resumeCwd: C.cwd }
    const shell = { id: 'S', shellOnly: true }
    const state = file([codex, shell])
    const copy = JSON.parse(JSON.stringify(state))
    const { result, readRecord } = run(state, { X: rec(B, SAVED_AT + 1), S: rec(B, SAVED_AT + 1) })
    expect(await result).toEqual(copy)
    expect(readRecord).not.toHaveBeenCalled()
  })

  it("a tab saved with no provider is the default provider's (Claude Code): it takes its newer record", async () => {
    // A file an older version saved, before tabs named their provider.
    const state = { sessions: [onA()], activeSessionId: null, savedAt: SAVED_AT } as unknown as SessionState
    const asked = vi.fn(binderRecords)
    const { result } = run(state, { T: rec(B, SAVED_AT + 1) }, { recordsConversationsOf: asked })
    expect((await result)!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
    expect(asked.mock.calls).toEqual([['claude']])
  })

  it("which tabs are read is the provider registry's answer for each tab's own provider, never a name in the rule", async () => {
    // A registry in which the binder records the other provider's
    // conversations and not Claude Code's; and a provider this version does
    // not know, which is never asked about.
    const state = file([onA('T1'), { id: 'T2', provider: 'codex', resumeUuid: C.uuid, resumeCwd: C.cwd }, { id: 'T3', provider: 'later', resumeUuid: D.uuid, resumeCwd: D.cwd }])
    const asked = vi.fn((p: ProviderId) => p !== 'claude')
    const { result, readRecord } = run(state, { T1: rec(B, SAVED_AT + 1), T2: rec(B, SAVED_AT + 1), T3: rec(B, SAVED_AT + 1) }, { recordsConversationsOf: asked })
    expect((await result)!.sessions.map((x) => x.resumeUuid)).toEqual([A.uuid, B.uuid, D.uuid])
    expect(readRecord.mock.calls).toEqual([['T2']])
    expect(asked.mock.calls).toEqual([['claude'], ['codex']])
  })

  it('a registry answer that throws reads as no: the tab is not read and restores exactly as saved', async () => {
    const before = file([onA()])
    const copy = JSON.parse(JSON.stringify(before))
    const { result, readRecord } = run(before, { T: rec(B, SAVED_AT + 1) }, { recordsConversationsOf: () => { throw new Error('no registry yet') } })
    expect(await result).toEqual(copy)
    expect(readRecord).not.toHaveBeenCalled()
  })

  it('a file with no save time: every tab as saved', async () => {
    const state = { sessions: [{ provider: 'claude', ...onA() }], activeSessionId: null } as unknown as SessionState
    const { result } = run(state, { T: rec(B, SAVED_AT + 1) })
    expect((await result)!.sessions[0].resumeUuid).toBe(A.uuid)
  })

  it('nothing saved: null, nothing read', async () => {
    const readRecord = vi.fn(async () => null)
    expect(await preferNewerConversationRecords(null, { recordsConversationsOf: binderRecords, readRecord, resolveResumeTargetFromTranscript: readable })).toBeNull()
    expect(readRecord).not.toHaveBeenCalled()
  })

  it('a store that is still opening is asked again, then answers', async () => {
    let refusals = 2
    const readRecord = vi.fn(async (id: string) => {
      if (refusals-- > 0) throw new Error('logging worker not available (state=starting)')
      return id === 'T' ? rec(B, SAVED_AT + 1) : null
    })
    let t = 0
    const state = await preferNewerConversationRecords(file([onA()]), {
      recordsConversationsOf: binderRecords, readRecord, resolveResumeTargetFromTranscript: readable,
      now: () => t, sleep: async (ms) => { t += ms }, waitMs: 1_000, retryMs: 100,
    })
    expect(state!.sessions[0].resumeUuid).toBe(B.uuid)
    expect(readRecord).toHaveBeenCalledTimes(3)
  })

  it('a store that never answers in time: every tab keeps its saved target, and the start goes on', async () => {
    let t = 0
    const readRecord = vi.fn(async () => { throw new Error('logging worker not available (state=restarting)') })
    const log = vi.fn()
    // Each tab on its own conversation (aicc_planning#235: two tabs saved on
    // one conversation never both keep it, which the describe below pins).
    const state = await preferNewerConversationRecords(file([onA('T1'), { id: 'T2', resumeUuid: B.uuid, resumeCwd: B.cwd }]), {
      recordsConversationsOf: binderRecords, readRecord, resolveResumeTargetFromTranscript: readable, log,
      now: () => t, sleep: async (ms) => { t += ms }, waitMs: 500, retryMs: 100,
    })
    expect(state!.sessions.map((s) => s.resumeUuid)).toEqual([A.uuid, B.uuid])
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/could not be read in time/)
  })

  it('a store that hangs: the wait is bounded', async () => {
    const readRecord = vi.fn(() => new Promise<ConversationRecord | null>(() => { /* never answers */ }))
    const state = await preferNewerConversationRecords(file([onA()]), { recordsConversationsOf: binderRecords, readRecord, resolveResumeTargetFromTranscript: readable, waitMs: 30 })
    expect(state!.sessions[0].resumeUuid).toBe(A.uuid)
  })
})

describe('loadNewest: the session:load step (aicc_planning#466)', () => {
  const enrichDeps = {
    getExactResumeTarget: () => null,
    getLatestTranscriptPath: () => null,
    isExactBindSourceActive: () => true,
    resolveResumeTargetFromTranscript: () => null,
  }
  const loaded = () => ({ sessions: [{ id: 'T', provider: 'claude', resumeUuid: A.uuid, resumeCwd: A.cwd }], activeSessionId: null, savedAt: 1 }) as unknown as SessionState

  it('hands the loaded state to the restore step and answers with what it gives', async () => {
    const preferNewer = vi.fn(async (s: SessionState) => { s.sessions[0].resumeUuid = B.uuid; return s })
    const readBack = vi.fn()
    const d = createSessionDurability({ enrichDeps, save: () => true, load: loaded, preferNewer, readBack })
    const state = await d.loadNewest()
    expect(preferNewer).toHaveBeenCalledOnce()
    expect(readBack).toHaveBeenCalledOnce()
    expect(state!.sessions[0].resumeUuid).toBe(B.uuid)
  })

  it('a restore step that fails: the state as loaded, and the log says so', async () => {
    const log = vi.fn()
    const d = createSessionDurability({ enrichDeps, save: () => true, load: loaded, preferNewer: async () => { throw new Error('boom') }, log })
    expect((await d.loadNewest())!.sessions[0].resumeUuid).toBe(A.uuid)
    expect(log.mock.calls.map((c) => c[0]).join('\n')).toMatch(/could not be applied/)
  })

  it('nothing saved: null, and the restore step is not asked', async () => {
    const preferNewer = vi.fn(async (s: SessionState) => s)
    const d = createSessionDurability({ enrichDeps, save: () => true, load: () => null, preferNewer })
    expect(await d.loadNewest()).toBeNull()
    expect(preferNewer).not.toHaveBeenCalled()
  })
})

describe('the bound mark at a save (session-resume-enrich.ts, aicc_planning#466)', () => {
  const deps = (bound: Record<string, string>, readable: (p: string) => { uuid: string; cwd: string } | null) => ({
    getExactResumeTarget: (id: string) => bound[id] ?? null,
    getLatestTranscriptPath: () => null,
    isExactBindSourceActive: () => true,
    isBinderAvailable: () => true,
    getLastExactResumeTarget: () => null,
    resolveResumeTargetFromTranscript: readable,
  })
  const one = (record: Record<string, unknown>) =>
    ({ sessions: [{ provider: 'claude', ...record }], activeSessionId: null, savedAt: 1 }) as unknown as SessionState

  it('a tab with no bind this run keeps the mark its record carries (a restored tab offered again while the resume prompt is unanswered)', () => {
    const state = one({ id: 'T', pendingResumeUuid: B.uuid })
    enrichSessionStateWithResumeTargets(state, deps({}, () => null))
    expect(state.sessions[0].pendingResumeUuid).toBe(B.uuid)
    expect(state.sessions[0].resumeUuid).toBeUndefined()
  })

  it('a bind whose head cannot be read but that names the conversation the tab carries: that target, and no mark', () => {
    const state = one({ id: 'T', resumeUuid: B.uuid, resumeCwd: B.cwd, pendingResumeUuid: C.uuid })
    enrichSessionStateWithResumeTargets(state, deps({ T: pathOf(B) }, () => null))
    expect(state.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
    expect(state.sessions[0]).not.toHaveProperty('pendingResumeUuid')
  })
})

describe('whose tabs the start reads: the provider packages declare it (aicc_planning#466)', () => {
  // The answer the tests above use is the one main gets from the registry
  // with the app's own packages: the binder binds Claude Code's transcripts,
  // so its package says so (SessionProvider.recordedByTranscriptBinder), and
  // the other package does not.
  it('the Claude Code package says the transcript binder records its conversations, the other package does not', async () => {
    const { ClaudeProvider } = await import('../../../src/main/providers/claude')
    const { CodexProvider } = await import('../../../src/main/providers/codex')
    const packages: Array<[ProviderId, { recordedByTranscriptBinder?: true }]> = [['claude', new ClaudeProvider()], ['codex', new CodexProvider()]]
    expect(packages.map(([id, p]) => [id, p.recordedByTranscriptBinder === true])).toEqual([['claude', true], ['codex', false]])
    for (const [id, p] of packages) expect(binderRecords(id)).toBe(p.recordedByTranscriptBinder === true)
  })
})

// aicc_planning#235: the saved file itself could name one conversation on two
// tabs (an exited tab's conversation, or a restored tab's before it started,
// opened with /resume in another tab; 2.1.3-beta.23 and earlier wrote it), and
// the restore step only ever compared moves. Both tabs resumed it and wrote
// one transcript. Now one tab keeps it and the other restores with none (the
// resume picker), named in the log, so a file an older version wrote is
// recovered at its first start.
describe('the start keeps one conversation on one tab (aicc_planning#235)', () => {
  const SAVED_AT = 5_000
  /** A saved file; `savedAt` null for one with no save time. */
  const file = (tabs: Array<Record<string, unknown>>, savedAt: number | null = SAVED_AT): SessionState =>
    ({ sessions: tabs.map((t) => ({ provider: 'claude', ...t })) as any, activeSessionId: null, ...(savedAt === null ? {} : { savedAt }) } as SessionState)
  const on = (id: string, t: { uuid: string; cwd: string }) => ({ id, resumeUuid: t.uuid, resumeCwd: t.cwd })
  const rec = (t: { uuid: string }, updatedAt: number): ConversationRecord => ({ uuid: t.uuid, path: pathOf(t), updatedAt })
  const readable = (p: string) => { const t = ALL.find((x) => pathOf(x) === p); return t ? { ...t } : null }
  const run = async (state: SessionState, records: Record<string, ConversationRecord | null> = {}) => {
    const log = vi.fn()
    const out = await preferNewerConversationRecords(state, { recordsConversationsOf: binderRecords, readRecord: async (id) => records[id] ?? null, resolveResumeTargetFromTranscript: readable, log })
    return { out: out!, text: log.mock.calls.map((c) => c[0]).join('\n') }
  }
  const targets = (s: SessionState) => s.sessions.map((x) => x.resumeUuid)

  it('a file with one conversation on two tabs and no newer record: the first keeps it, the other restores with none, and the log names both', async () => {
    const { out, text } = await run(file([on('T1', A), on('T2', A)]))
    expect(targets(out)).toEqual([A.uuid, undefined])
    expect(out.sessions[1].resumeCwd).toBeUndefined()
    expect(text).toMatch(/tab T2 resumes no conversation \(the saved tab state named 11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa, which tab T1 is also saved on and keeps \(it comes first in the tab list\); one conversation is never resumed by two tabs, so this tab starts without it\)/)
    expect(text).toMatch(/tab T1 resumes 11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa/)
  })

  it('the tab whose conversation record names it keeps it, wherever it is in the list', async () => {
    const { out, text } = await run(file([on('T1', A), on('T2', A)]), { T2: rec(A, SAVED_AT - 1) })
    expect(targets(out)).toEqual([undefined, A.uuid])
    expect(text).toMatch(/tab T1 resumes no conversation .*which tab T2 is also saved on and keeps \(its conversation record names it\)/)
  })

  it('a bound mark beside the lost target goes too, so it is never followed later', async () => {
    const { out } = await run(file([on('T1', A), { ...on('T2', A), pendingResumeUuid: B.uuid }]))
    expect(out.sessions[1]).not.toHaveProperty('pendingResumeUuid')
    expect(out.sessions[1]).not.toHaveProperty('resumeUuid')
  })

  it('three tabs on one conversation: one keeps it', async () => {
    const { out } = await run(file([on('T1', A), on('T2', A), on('T3', A)]), { T3: rec(A, SAVED_AT - 1) })
    expect(targets(out)).toEqual([undefined, undefined, A.uuid])
  })

  it('a file with no save time: the first tab keeps it', async () => {
    const { out, text } = await run(file([on('T1', A), on('T2', A)], null), { T2: rec(A, SAVED_AT + 1) })
    expect(targets(out)).toEqual([A.uuid, undefined])
    expect(text).toMatch(/tab T2 resumes no conversation \(the saved tab state named 11111111-aaaa.*which tab T1 is also saved on and keeps/)
  })

  it('one conversation saved in two cases is still one: one tab keeps it, with or without a save time', async () => {
    const upper = { ...A, uuid: A.uuid.toUpperCase() }
    for (const savedAt of [SAVED_AT, null]) {
      const { out } = await run(file([on('T1', A), on('T2', upper)], savedAt))
      expect(targets(out)).toEqual([A.uuid, undefined])
    }
    // The tab whose record names it keeps it, whatever the case of either.
    const { out } = await run(file([on('T1', upper), on('T2', A)]), { T2: rec(A, SAVED_AT - 1) })
    expect(targets(out)).toEqual([undefined, A.uuid])
  })

  it('a tab that moves to its newer record leaves the shared conversation to the other, which keeps it', async () => {
    const { out } = await run(file([on('T1', A), on('T2', A)]), { T1: rec(B, SAVED_AT + 1) })
    expect(targets(out)).toEqual([B.uuid, A.uuid])
  })

  it('no cross: tabs on different conversations, and Codex and terminal-only tabs, are never changed', async () => {
    const state = file([on('T1', A), on('T2', B), { ...on('X', A), provider: 'codex' }, { ...on('S', A), shellOnly: true }])
    const copy = JSON.parse(JSON.stringify(state))
    const { out } = await run(state)
    expect(out).toEqual(copy)
  })

  it('way 1 end to end: an exited tab, its conversation opened in another tab, then a hard stop: one tab resumes it, the other comes back on the resume picker', async () => {
    const r = rig()
    r.binder.registerRun('T1', A.cwd, 1)
    r.bind('T1', A)
    r.binder.registerRun('T2', B.cwd, 1)
    r.bind('T2', B)
    r.rendererSave([{ id: 'T1' }, { id: 'T2' }])
    r.binder.endRun('T1') // T1's Claude Code exits; the tab stays open
    r.rendererSave([{ id: 'T1' }, { id: 'T2' }])
    r.advance(1_000)
    r.bind('T2', A) // /resume A in T2: saved at once
    const state = await r.nextStart()
    expect(Object.fromEntries(state!.sessions.map((s) => [s.id, s.resumeUuid]))).toEqual({ T1: undefined, T2: A.uuid })
  })
})
