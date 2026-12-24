// The label a session's canvas carries comes from the transcript main has bound, also while main cannot know which
// conversation the tab is on (nothing can report a move): it names a row of the resume list, and no resume takes it.
// The real transcript binder and canvas-session-link; the canvas store is a stand-in, and nothing is read or written.
import { describe, it, expect, vi } from 'vitest'
import type { TranscriptBinder } from '../../../src/main/logging/transcript-binder'

const h = vi.hoisted(() => ({
  resolve: null as null | ((sessionId: string) => { conversationUuid?: string }),
  binder: null as unknown,
}))
vi.mock('../../../src/main/canvas/canvas-store', () => ({ setCanvasSessionInfoResolver: (fn: never) => { h.resolve = fn } }))
vi.mock('../../../src/main/canvas/canvas-review-store', () => ({}))
vi.mock('../../../src/main/logging/logging-service', () => ({ getTranscriptBinder: () => h.binder }))
vi.mock('../../../src/main/account-profiles', () => ({ listProfiles: () => [] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const { makeTranscriptBinder } = await import('../../../src/main/logging/transcript-binder')
const { installCanvasSessionLink } = await import('../../../src/main/canvas/canvas-session-link')

const FOUND = '7c7c7c7c-3333-4333-8333-333333333333'

describe('the conversation a canvas is labelled with', () => {
  it('is the one a search found, on a run that can report no move, which no resume is given', () => {
    const queued: Array<() => void> = []
    const binder: TranscriptBinder = makeTranscriptBinder({
      supervisor: { bindTranscript: () => {} },
      canonicalize: (p) => p,
      heuristicBinder: { bindOnce: () => ({ path: `/projects/p/${FOUND}.jsonl`, confidence: 'heuristic' }), forget: () => {} },
      setTimer: (cb) => queued.push(cb),
      clearTimer: () => {},
    })
    h.binder = binder
    binder.registerRun('s1', '/work', 1_000, false)
    queued.shift()!()
    installCanvasSessionLink()
    expect(binder.getLatestTranscriptPath('s1')).toBeNull()
    expect(h.resolve!('s1').conversationUuid).toBe(FOUND)
  })
})
