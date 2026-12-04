// @vitest-environment jsdom
/**
 * aicc_planning#515: Save sessions on the update dialog marks the saved set as
 * saved for an update by this version (markSavedForUpdate), and the next start
 * of a NEWER version reopens it with nothing asked (restoreOfferAtStart's
 * atOnce; App renders RestoreAfterUpdate at the resume prompt's turn). Every
 * other start (a quit's save, a crash, the same version, an older one, a mark
 * that does not read) is offered as before, and the offer never carries the
 * mark on, so it is used once.
 */
import { describe, it, expect, vi } from 'vitest'
import React, { StrictMode, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { SessionState, SavedSession } from '../../../src/shared/types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = { ...((globalThis as any).window?.electronAPI ?? {}) }

const { markSavedForUpdate, restoreOfferAtStart, buildSessionState } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const RestoreAfterUpdate = (await import('../../../src/renderer/components/RestoreAfterUpdate')).default

const tab = (id: string): SavedSession => ({ id, label: id, workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude' })
const saved = (extra: Partial<SessionState> = {}): SessionState => ({ sessions: [tab('a'), tab('b')], activeSessionId: 'a', savedAt: 1_700_000_000_000, ...extra })

describe('markSavedForUpdate', () => {
  it('marks the set with the version that saved it, and keeps everything else', () => {
    const state = saved({ detachedRemotes: [] })
    const marked = markSavedForUpdate(state, '2.1.3-beta.27')
    expect(marked).toEqual({ ...state, savedForUpdate: { fromVersion: '2.1.3-beta.27' } })
    expect(state).not.toHaveProperty('savedForUpdate')
  })

  it('a set built for any other save (a quit, the autosave) carries no mark', () => {
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    expect(buildSessionState()).not.toHaveProperty('savedForUpdate')
  })
})

describe('restoreOfferAtStart', () => {
  const marked = (from: unknown) => ({ ...saved(), savedForUpdate: from } as unknown as SessionState)

  it('saved for an update by an older version: reopened at once, and the offer no longer carries the mark', () => {
    const { offer, atOnce } = restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3-beta.27'), '2.1.3-beta.28')
    expect(atOnce).toBe(true)
    expect(offer).toEqual(saved())
    expect(offer).not.toHaveProperty('savedForUpdate')
  })

  it('across a release line, and from a prerelease to its final release', () => {
    expect(restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3-beta.27'), '2.1.3').atOnce).toBe(true)
    expect(restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3'), '2.2.0-beta.1').atOnce).toBe(true)
  })

  it('a set with no mark (a quit, a crash) is offered as it is, the same object, with the prompt', () => {
    const state = saved()
    const { offer, atOnce } = restoreOfferAtStart(state, '2.1.3-beta.28')
    expect(atOnce).toBe(false)
    expect(offer).toBe(state)
  })

  it('the same version starting again, or an older one, asks as before (and drops the mark)', () => {
    for (const current of ['2.1.3-beta.27', '2.1.3-beta.26', '2.1.2']) {
      const { offer, atOnce } = restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3-beta.27'), current)
      expect(atOnce, current).toBe(false)
      expect(offer, current).not.toHaveProperty('savedForUpdate')
    }
    // rc outranks beta: a beta after an rc is the older version.
    expect(restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3-rc.1'), '2.1.3-beta.28').atOnce).toBe(false)
  })

  it('a mark that does not read asks as before', () => {
    for (const mark of [null, 'x', 7, true, {}, { fromVersion: 7 }, { fromVersion: '' }, { fromVersion: 'banana' }, { fromVersion: null }, []]) {
      const { offer, atOnce } = restoreOfferAtStart(marked(mark), '2.1.3-beta.28')
      expect(atOnce, JSON.stringify(mark)).toBe(false)
      expect(offer).not.toHaveProperty('savedForUpdate')
    }
  })

  it('a current version that does not parse asks as before', () => {
    expect(restoreOfferAtStart(markSavedForUpdate(saved(), '2.1.3-beta.27'), 'dev').atOnce).toBe(false)
  })
})

describe('RestoreAfterUpdate', () => {
  it('restores once and shows nothing, also when React runs its effects twice', () => {
    const onRestore = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => { root.render(<StrictMode><RestoreAfterUpdate onRestore={onRestore} /></StrictMode>) })
    expect(onRestore).toHaveBeenCalledTimes(1)
    expect(container.innerHTML).toBe('')
    // A new handler on a later render (App builds a new arrow each render)
    // does not restore again.
    act(() => { root.render(<StrictMode><RestoreAfterUpdate onRestore={() => onRestore()} /></StrictMode>) })
    expect(onRestore).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
  })
})
