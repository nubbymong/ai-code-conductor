// beta.34 freeze tracking, item 7 (stall fix): the durability core's save
// for the renderer's session:save goes through the durable save with its
// flush off the main thread. The state is enriched and cached at once, so an
// exit flush while the write is on its way writes the same state; the answer
// is true once it is on the disk, or once a later write came first
// (superseded: that write decided a clear still owed); a failed save retries
// a clear still owed, as saveEnriched does.
import { describe, it, expect, vi } from 'vitest'
import { createSessionDurability } from '../../../src/main/session-durability'
import type { SessionState } from '../../../src/main/session-state'

const target = { uuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', cwd: 'C:/p' }
const enrichDeps = {
  getExactResumeTarget: () => '/x/f.jsonl',
  getLatestTranscriptPath: () => '/x/f.jsonl',
  isExactBindSourceActive: () => true,
  recordsConversationsOf: (p: string) => p === 'claude',
  resolveResumeTargetFromTranscript: () => target,
}
const state = (): SessionState => ({ sessions: [{ id: 's1', provider: 'claude' } as never], activeSessionId: 's1', savedAt: 1 } as SessionState)

function make(durable: (s: SessionState) => Promise<boolean | 'superseded'>) {
  const save = vi.fn((_s: SessionState) => true)
  const saveDurable = vi.fn(durable)
  const clear = vi.fn(() => ({ ok: true, bakRemoved: false }))
  const d = createSessionDurability({ enrichDeps, save, saveDurable, clear })
  return { d, save, saveDurable, clear }
}

describe('saveEnrichedDurable', () => {
  it('enriches and caches at once, saves through the durable save, and answers its result', async () => {
    let finish: (v: boolean) => void = () => {}
    const { d, save, saveDurable } = make(() => new Promise((r) => { finish = r }))
    const p = d.saveEnrichedDurable(state())
    expect(saveDurable).toHaveBeenCalledOnce()
    expect(saveDurable.mock.calls[0][0].sessions[0]).toMatchObject({ resumeUuid: target.uuid })
    // Cached before the write lands: an exit flush now writes the same state.
    expect(d.peek()?.sessions[0]).toMatchObject({ resumeUuid: target.uuid })
    d.flushOnExit('before-quit')
    expect(save).toHaveBeenCalledOnce()
    finish(true)
    expect(await p).toBe(true)
  })

  it('superseded by a later write: true, and a clear still owed is left to that write', async () => {
    const { d, clear } = make(async () => 'superseded')
    d.noteCleared(false)
    expect(await d.saveEnrichedDurable(state())).toBe(true)
    expect(clear).not.toHaveBeenCalled()
  })

  it('a failed save: false, and a clear still owed is retried', async () => {
    const { d, clear } = make(async () => false)
    d.noteCleared(false)
    expect(await d.saveEnrichedDurable(state())).toBe(false)
    expect(clear).toHaveBeenCalled()
  })

  it('a saved state ends a clear still owed: the next failed save retries nothing', async () => {
    let answer: boolean | 'superseded' = true
    const { d, clear } = make(async () => answer)
    d.noteCleared(false)
    expect(await d.saveEnrichedDurable(state())).toBe(true)
    answer = false
    expect(await d.saveEnrichedDurable(state())).toBe(false)
    expect(clear).not.toHaveBeenCalled()
  })

  it('no durable save given: it saves through save, as saveEnriched does', async () => {
    const save = vi.fn((_s: SessionState) => true)
    const d = createSessionDurability({ enrichDeps, save })
    expect(await d.saveEnrichedDurable(state())).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })
})
