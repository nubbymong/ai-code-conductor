/**
 * WAIT42 PR 4 (#823): the job helper tells one long call before it starts and after it ends.
 *
 * The worker is one synchronous thread. A call such as the compaction holds it for minutes, and nothing the worker posts can
 * leave until the call returns. So `busy` is posted BEFORE the call is made, and `done` after it, also when it throws. Main
 * then holds its count off for the limit in `busy` and starts it again at `done`.
 *
 * What is proved here is the helper's own order: busy is out before the call is entered, done is out after it returns or
 * throws, and nothing is posted between. That the post then LEAVES the process before the block ends is the pipe's:
 * Electron's utilityProcess `parentPort` cannot be driven on the dev PC (the test guard refuses a worker thread that is not
 * a project script, and the native tests run on CI only), so the live matrix on CI is where it is read. If a system held the
 * post back, the fix would be to start the job one loop turn later.
 */
import { describe, it, expect } from 'vitest'
import { createJobRunner } from '../../../src/main/logging/worker-job'

type Word = { type: 'busy'; job: string; limitMs: number } | { type: 'done'; job: string }

function runner() {
  const words: Word[] = []
  const events: string[] = []
  const job = createJobRunner((w) => { words.push(w); events.push(w.type) })
  return { job, words, events }
}

describe('createJobRunner', () => {
  it('posts busy, with the job\'s name and limit, before the call is entered', () => {
    const { job, words } = runner()
    let seenInside: Word[] = []
    job('compaction', 600_000, () => { seenInside = [...words] })
    expect(seenInside).toEqual([{ type: 'busy', job: 'compaction', limitMs: 600_000 }])
  })

  it('posts done after the call returns, and returns what the call returned', () => {
    const { job, words, events } = runner()
    const out = job('reclaim', 600_000, () => { events.push('call'); return 42 })
    expect(out).toBe(42)
    expect(events).toEqual(['busy', 'call', 'done'])
    expect(words[1]).toEqual({ type: 'done', job: 'reclaim' })
  })

  it('posts done when the call throws, and lets the error go on', () => {
    const { job, events } = runner()
    expect(() => job('delete', 600_000, () => { events.push('call'); throw new Error('disk full') })).toThrow('disk full')
    expect(events).toEqual(['busy', 'call', 'done'])
  })

  it('says nothing between the two but what the call itself posts', () => {
    const { job, events } = runner()
    job('final-read', 600_000, () => undefined)
    job('final-read', 600_000, () => undefined)
    expect(events).toEqual(['busy', 'done', 'busy', 'done'])
  })

})
