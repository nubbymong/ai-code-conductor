import { describe, it, expect, beforeEach } from 'vitest'
import { useAccountGateStore, GATE_CANCELLED, GATE_NOT_NOW } from '../../../src/renderer/stores/accountGateStore'

describe('accountGateStore', () => {
  beforeEach(() => {
    useAccountGateStore.setState({ queue: [], predetermined: [] })
  })

  it('resolveChoice answers the head request with the chosen profile', async () => {
    const p = useAccountGateStore.getState().requestChoice('s1', 'Session 1', undefined)
    expect(useAccountGateStore.getState().isPending('s1')).toBe(true)
    useAccountGateStore.getState().resolveChoice('profile-a')
    await expect(p).resolves.toBe('profile-a')
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
  })

  it('cancelChoice resolves the head request with GATE_CANCELLED and empties the slot', async () => {
    const p = useAccountGateStore.getState().requestChoice('s1', 'Session 1', 'profile-a')
    useAccountGateStore.getState().cancelChoice()
    await expect(p).resolves.toBe(GATE_CANCELLED)
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
  })

  it('cancel only affects the head; the next queued gate still resolves normally', async () => {
    const p1 = useAccountGateStore.getState().requestChoice('s1', 'Session 1', undefined)
    const p2 = useAccountGateStore.getState().requestChoice('s2', 'Session 2', undefined)
    useAccountGateStore.getState().cancelChoice()
    useAccountGateStore.getState().resolveChoice('profile-b')
    await expect(p1).resolves.toBe(GATE_CANCELLED)
    await expect(p2).resolves.toBe('profile-b')
  })
})

// 2.1.3-beta.42 (lane ASKS41, #820): a resumed session's dialog has a third
// answer, Not now, beside an account (resolveChoice) and Cancel
// (cancelChoice, the new-tab answer, whose meaning is unchanged).
describe('accountGateStore: the third answer, not now (#820)', () => {
  beforeEach(() => {
    useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  })

  it('notNow resolves the head request with GATE_NOT_NOW, which is neither an account nor GATE_CANCELLED, and empties the slot', async () => {
    const p = useAccountGateStore.getState().requestChoice('s1', 'Session 1', 'profile-a')
    useAccountGateStore.getState().notNow()
    const answer = await p
    expect(answer).toBe(GATE_NOT_NOW)
    expect(answer).not.toBe(GATE_CANCELLED)
    expect(typeof GATE_NOT_NOW).toBe('string')
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
    expect(useAccountGateStore.getState().isPending('s1')).toBe(false)
  })

  it('the meaning of cancelled for a new tab is unchanged: the answer is GATE_CANCELLED and nothing is marked not now', async () => {
    const p = useAccountGateStore.getState().requestChoice('s1', 'New tab', undefined)
    useAccountGateStore.getState().cancelChoice()
    await expect(p).resolves.toBe(GATE_CANCELLED)
    expect(useAccountGateStore.getState().isNotNow('s1')).toBe(false)
  })

  // Review finding 2: the old #446 rule (a cancelled RESUME keeps the session)
  // lived as a branch in TerminalView that nothing reached once the dialog
  // gained Not now. It is kept where it cannot be missed: a cancel of a
  // restored session is Not now, so GATE_CANCELLED means one thing, close the
  // new tab, and no caller can close or start a session the user chose to
  // restore. Red on e00b4b826, where it answered GATE_CANCELLED.
  it('a cancel of a RESTORED session is answered Not now and marked, never GATE_CANCELLED; a new tab next to it still closes', async () => {
    useAccountGateStore.setState({ restored: ['s1'] })
    const resumed = useAccountGateStore.getState().requestChoice('s1', 'Resumed', 'profile-a')
    const fresh = useAccountGateStore.getState().requestChoice('s2', 'New tab', undefined)
    useAccountGateStore.getState().cancelChoice()
    await expect(resumed).resolves.toBe(GATE_NOT_NOW)
    expect(useAccountGateStore.getState().isNotNow('s1')).toBe(true)
    expect(useAccountGateStore.getState().queue.map((q) => q.sessionId)).toEqual(['s2'])
    useAccountGateStore.getState().cancelChoice()
    await expect(fresh).resolves.toBe(GATE_CANCELLED)
    expect(useAccountGateStore.getState().isNotNow('s2')).toBe(false)
  })

  it('notNow marks the session in the same step as it answers, so a view that was torn down reads it at its remount', async () => {
    const p = useAccountGateStore.getState().requestChoice('s1', 'Session 1', undefined)
    expect(useAccountGateStore.getState().isNotNow('s1')).toBe(false)
    useAccountGateStore.getState().notNow()
    expect(useAccountGateStore.getState().isNotNow('s1')).toBe(true)
    await p
    // Only that session.
    expect(useAccountGateStore.getState().isNotNow('s2')).toBe(false)
  })

  it('clearNotNow takes the mark off (what a Restart does), and is safe twice', () => {
    void useAccountGateStore.getState().requestChoice('s1', 'Session 1', undefined)
    useAccountGateStore.getState().notNow()
    useAccountGateStore.getState().clearNotNow('s1')
    expect(useAccountGateStore.getState().isNotNow('s1')).toBe(false)
    expect(() => useAccountGateStore.getState().clearNotNow('s1')).not.toThrow()
  })

  it('an account answer or a cancel leaves no mark', async () => {
    const a = useAccountGateStore.getState().requestChoice('s1', 'A', undefined)
    const b = useAccountGateStore.getState().requestChoice('s2', 'B', undefined)
    useAccountGateStore.getState().resolveChoice('profile-a')
    useAccountGateStore.getState().cancelChoice()
    await Promise.all([a, b])
    expect(useAccountGateStore.getState().notNowIds).toEqual([])
  })

  it('several sessions in a row: Not now on one goes on to the next one, which is still waiting and answers on its own', async () => {
    const a = useAccountGateStore.getState().requestChoice('s1', 'One', 'p1')
    const b = useAccountGateStore.getState().requestChoice('s2', 'Two', 'p2')
    const c = useAccountGateStore.getState().requestChoice('s3', 'Three', 'p3')
    useAccountGateStore.getState().notNow()
    expect(useAccountGateStore.getState().queue.map((q) => q.sessionId)).toEqual(['s2', 's3'])
    // The next one's dialog is the head now; it has not been answered.
    let settledB = false
    void b.then(() => { settledB = true })
    await Promise.resolve()
    expect(settledB).toBe(false)
    useAccountGateStore.getState().resolveChoice('p2')
    useAccountGateStore.getState().notNow()
    await expect(a).resolves.toBe(GATE_NOT_NOW)
    await expect(b).resolves.toBe('p2')
    await expect(c).resolves.toBe(GATE_NOT_NOW)
    expect(useAccountGateStore.getState().notNowIds).toEqual(['s1', 's3'])
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
  })

  it('notNow is a safe no-op when the queue is empty, and marks nothing', () => {
    expect(() => useAccountGateStore.getState().notNow()).not.toThrow()
    expect(useAccountGateStore.getState().notNowIds).toEqual([])
  })

  it('it keeps what it must: the session stays restored, and its predetermined mark is not set', () => {
    useAccountGateStore.getState().markRestored(['s1'])
    void useAccountGateStore.getState().requestChoice('s1', 'Session 1', undefined)
    useAccountGateStore.getState().notNow()
    expect(useAccountGateStore.getState().wasRestored('s1')).toBe(true)
    expect(useAccountGateStore.getState().predetermined).toEqual([])
  })

  it('the mark is memory only: nothing in the store is persisted', async () => {
    const src = (await import('node:fs')).readFileSync((await import('node:path')).resolve(__dirname, '../../../src/renderer/stores/accountGateStore.ts'), 'utf8')
    expect(src).not.toMatch(/config-saver|session-persistence|localStorage|saveConfig/)
  })
})
