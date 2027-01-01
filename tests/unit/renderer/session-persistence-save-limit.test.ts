// @vitest-environment jsdom
/**
 * The save step of a close or an update never waits on the logging process for more than 2 s (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * buildSessionStateWithResumeTargets asks main for each tab's conversation; main answers from the live binding and, without one,
 * asks the logging process, whose own limit is 15 s. A logging process that does not answer held a close or an update for the whole
 * of that, with the window saying nothing. The 2 s are ONE limit for all tabs together, counted from the first question; a tab
 * that missed it leaves its conversation out, and the next load reads the stored record again (session-restore-newest.ts), so the
 * conversation is not lost. Time is a fake clock: nothing here waits for real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The window's providers, composed as the app composes them at load: each one's options are its own part's.
import '../../../src/renderer/providers/compose-at-load'
import { useSessionStore, type Session } from '../../../src/renderer/stores/sessionStore'
import { SAVE_RESUME_LIMIT_MS, buildSessionStateWithResumeTargets } from '../../../src/renderer/session-persistence'
import { preferNewerConversationRecords } from '../../../src/main/session-restore-newest'

const makeSession = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  label: id,
  workingDirectory: 'C:/work',
  model: '',
  color: '#89B4FA',
  status: 'idle',
  createdAt: 1714850000000,
  sessionType: 'local',
  provider: 'claude',
  ...over,
})

const tabs = (n: number): Session[] => Array.from({ length: n }, (_, i) => makeSession(`tab-${i + 1}`))

function setApi(getResumeTarget: (id: string) => Promise<{ uuid: string; cwd: string } | null>): void {
  ;(globalThis as any).window = (globalThis as any).window ?? {}
  ;(globalThis as any).window.electronAPI = { ...((globalThis as any).window?.electronAPI ?? {}), logsdb: { getResumeTarget } }
}

const silent = (): Promise<never> => new Promise(() => { /* the logging process does not answer */ })

beforeEach(() => {
  vi.useFakeTimers()
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
})
afterEach(() => { vi.useRealTimers() })

describe('the save step with a logging process that does not answer', () => {
  it('the limit is 2 s, for all tabs together', () => {
    expect(SAVE_RESUME_LIMIT_MS).toBe(2000)
  })

  it('12 tabs, every question unanswered: the save step ends at 2 s, not before and not after, with no conversation left in', async () => {
    useSessionStore.setState({ sessions: tabs(12), activeSessionId: 'tab-1', isRestoring: false })
    const asked: string[] = []
    setApi((id) => { asked.push(id); return silent() })
    let state: Awaited<ReturnType<typeof buildSessionStateWithResumeTargets>> | null = null
    void buildSessionStateWithResumeTargets().then((s) => { state = s })
    await vi.advanceTimersByTimeAsync(SAVE_RESUME_LIMIT_MS - 1)
    expect(state, 'still waiting one millisecond before the limit').toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(state).not.toBeNull()
    expect(asked, 'every tab was asked once, at the start (the limit is not per tab)').toHaveLength(12)
    const saved = (state as unknown as { sessions: Array<{ id: string; resumeUuid?: string }> }).sessions
    expect(saved).toHaveLength(12)
    expect(saved.every((s) => s.resumeUuid === undefined)).toBe(true)
  })

  it('a tab that answered in time keeps its conversation while the silent ones are left out', async () => {
    useSessionStore.setState({ sessions: tabs(3), activeSessionId: 'tab-1', isRestoring: false })
    setApi((id) => (id === 'tab-2' ? Promise.resolve({ uuid: '11111111-2222-3333-4444-555555555555', cwd: 'C:/work' }) : silent()))
    const done = buildSessionStateWithResumeTargets()
    await vi.advanceTimersByTimeAsync(SAVE_RESUME_LIMIT_MS)
    const state = await done
    expect(state.sessions.map((s) => s.resumeUuid)).toEqual([undefined, '11111111-2222-3333-4444-555555555555', undefined])
  })

  it('answers at once when every tab answers: the limit is a ceiling, never a wait', async () => {
    useSessionStore.setState({ sessions: tabs(4), activeSessionId: 'tab-1', isRestoring: false })
    setApi(async () => null)
    let done = false
    void buildSessionStateWithResumeTargets().then(() => { done = true })
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(true)
  })

  it('a late answer, after the limit, does not change the state that was already handed on', async () => {
    useSessionStore.setState({ sessions: tabs(1), activeSessionId: 'tab-1', isRestoring: false })
    let answer!: (v: { uuid: string; cwd: string }) => void
    setApi(() => new Promise((r) => { answer = r }))
    const done = buildSessionStateWithResumeTargets()
    await vi.advanceTimersByTimeAsync(SAVE_RESUME_LIMIT_MS)
    const state = await done
    answer({ uuid: 'late-uuid', cwd: 'C:/late' })
    await vi.advanceTimersByTimeAsync(0)
    expect(state.sessions[0].resumeUuid).toBeUndefined()
    expect(state.sessions[0].resumeCwd).toBeUndefined()
  })

  it('no timer is left running once the step has ended (an answer in time clears the limit)', async () => {
    useSessionStore.setState({ sessions: tabs(2), activeSessionId: 'tab-1', isRestoring: false })
    setApi(async () => null)
    await buildSessionStateWithResumeTargets()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a conversation that the save step missed is back after the next load', () => {
  it('the tab saved without its conversation resumes the one the stored record names', async () => {
    useSessionStore.setState({ sessions: tabs(2), activeSessionId: 'tab-1', isRestoring: false })
    setApi(() => silent())
    const done = buildSessionStateWithResumeTargets()
    await vi.advanceTimersByTimeAsync(SAVE_RESUME_LIMIT_MS)
    const saved = await done
    expect(saved.sessions.every((s) => s.resumeUuid === undefined)).toBe(true)

    // The next start: the load reads the stored conversation record of each tab again, as it always does.
    const uuid = (n: number): string => `0000000${n}-1111-2222-3333-444444444444`
    const state = { ...saved, savedAt: 1_000 } as never
    const loaded = (await preferNewerConversationRecords(state, {
      recordsConversationsOf: () => true,
      readRecord: async (id) => ({ uuid: uuid(Number(id.split('-')[1])), path: `C:/t/${id}.jsonl`, updatedAt: 2_000 }),
      resolveResumeTargetFromTranscript: (p) => ({ uuid: uuid(Number(/tab-(\d)/.exec(p)![1])), cwd: 'C:/work' }),
      sleep: async () => {},
      now: () => 1_500,
    })) as unknown as { sessions: Array<{ id: string; resumeUuid?: string }> }
    expect(loaded.sessions.map((s) => s.resumeUuid)).toEqual([uuid(1), uuid(2)])
  })
})
