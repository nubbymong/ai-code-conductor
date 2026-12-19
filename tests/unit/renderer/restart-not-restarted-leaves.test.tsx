// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (owner report 19 Dec, issue 811): the "Not restarted" notice
 * of a tab on another machine never left it, though the tab had started again.
 * lib/restartRun.ts raised the refusal of a far tab's Restart (main said no,
 * or the tab could not restart) with no time and no run stamp, so nothing but
 * the user's Dismiss ended it: the toast reads a restart of the tab (its run
 * changing) as the end of a notice raised with that run, and this had none.
 *
 * - The refusal carries the run it was raised in (the tab's run now, as the
 *   Updating and Update failed notices of the same file do), so a tab that
 *   starts again (its generation moves on, or a partner restarts) takes it
 *   with it.
 * - A later Restart that goes through resolves it too, whatever the run did
 *   (the CLI restarted on its machine, no new generation): the notice of an
 *   earlier refusal is not true any more.
 * - A refusal again replaces the earlier one (one notice, the newest words).
 * - What the other notices of this file keep: Updating and Update failed carry
 *   the run, and a time-limited refusal goes by its time.
 *
 * Harness: the real paste hint store and the real TabToast, the session store
 * a stand-in holding the tab, the run's deps stubs (tab-toast.test.tsx's way).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const S = vi.hoisted(() => ({ sessions: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/stores/sessionStore', async () => {
  const { create: make } = await import('zustand')
  const useSessionStore = make(() => ({ sessions: S.sessions }))
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/paneOcclusionStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/stores/paneOcclusionStore')>()),
  useMenuOccludesNativePanes: () => {},
}))

const { TabToast, tabRunStamp } = await import('../../../src/renderer/components/TabToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { runRestart, RESTART_ORIGIN } = await import('../../../src/renderer/lib/restartRun')
const { RESTART_WORDS } = await import('../../../src/renderer/lib/restartControl')
import type { RestartRunDeps, RestartRunInput } from '../../../src/renderer/lib/restartRun'

const TAB = { id: 's1', createdAt: 1, sessionGeneration: 1, provider: 'claude', status: 'idle' }
const sessionsNow = () => useSessionStore.getState().sessions as Array<Record<string, unknown>>
const st = () => usePasteHintStore.getState()
const q = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)

/** The run's deps: the real hint store, the tab read from the stand-in store, every other door a stub. */
function deps(over: Partial<RestartRunDeps> = {}): RestartRunDeps {
  return {
    session: (id) => sessionsNow().find((s) => s.id === id) as never,
    runStamp: (id) => tabRunStamp(sessionsNow().find((s) => s.id === id) as never),
    install: vi.fn(async () => ({ ok: true }) as const),
    restartHere: vi.fn(() => true),
    endTmux: vi.fn(async () => true),
    restartOnMachine: vi.fn(async () => ({ ok: true, message: 'ok' })),
    endFirst: vi.fn(),
    markRestarting: vi.fn(),
    refreshMachines: vi.fn(async () => {}),
    whenRestarted: vi.fn(),
    notify: (id, n) => st().notify(id, n),
    resolve: (id, origin) => st().resolve(id, origin),
    setUpdating: vi.fn(),
    setEnding: vi.fn(),
    neverInstalls: vi.fn(),
    setTold: vi.fn(),
    openWarning: vi.fn(),
    ...over,
  } as RestartRunDeps
}
const input = (over: Partial<RestartRunInput> = {}): RestartRunInput => ({ sessionId: 's1', kind: 'remote', update: null, machine: 'Pi', endsFirst: false, ...over })
const refused = (message = 'Claude Code was not restarted on its machine: nothing answered') => vi.fn(async () => ({ ok: false as const, message }))
const noticeOf = () => st().notices.s1
const heldOf = () => st().held.s1

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  S.sessions = [{ ...TAB }]
  useSessionStore.setState({ sessions: S.sessions } as never)
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the Not restarted notice of a far tab (issue 811)', () => {
  it('is raised with the run it was raised in, with no time, the machine named and main\'s words as its hover and its Copy line', async () => {
    const d = deps({ restartOnMachine: refused() })
    expect(await runRestart(input(), d)).toBe(false)
    const n = noticeOf()
    expect(n).toMatchObject({ text: RESTART_WORDS.notRestarted, tone: 'error', ms: null, origin: RESTART_ORIGIN, where: 'Pi', title: 'Claude Code was not restarted on its machine: nothing answered', copy: 'Claude Code was not restarted on its machine: nothing answered' })
    expect(n!.run).toBe(tabRunStamp(TAB as never))
    expect(n!.run).toBe('1/1/0')
  })

  it('goes once the tab starts again: its generation moves on, and the toast no longer draws it', async () => {
    act(() => { root.render(React.createElement(TabToast, { sessionId: 's1' })) })
    await runRestart(input(), deps({ restartOnMachine: refused() }))
    expect(noticeOf()).toBeDefined()
    expect(q('tab-toast')!.hasAttribute('data-open')).toBe(true)
    // The tab starts again (a Reconnect, a restart of its own view): its session generation moves on.
    act(() => { useSessionStore.setState({ sessions: [{ ...TAB, sessionGeneration: 2 }] } as never) })
    expect(noticeOf()).toBeUndefined()
    expect(heldOf()).toBeUndefined()
    expect(q('tab-toast')!.hasAttribute('data-open')).toBe(false)
  })

  it('goes with a restart of the tab (a new createdAt) or of its partner terminal, as every notice of the tab\'s run does', async () => {
    act(() => { root.render(React.createElement(TabToast, { sessionId: 's1' })) })
    for (const next of [{ createdAt: 2 }, { partnerGeneration: 1 }]) {
      useSessionStore.setState({ sessions: [{ ...TAB }] } as never)
      await runRestart(input(), deps({ restartOnMachine: refused() }))
      expect(noticeOf(), JSON.stringify(next)).toBeDefined()
      act(() => { useSessionStore.setState({ sessions: [{ ...TAB, ...next }] } as never) })
      expect(noticeOf(), JSON.stringify(next)).toBeUndefined()
      expect(heldOf(), JSON.stringify(next)).toBeUndefined()
    }
  })

  it('goes when a later Restart goes through with no new run (the CLI restarted on its machine, the tab\'s generation did not move)', async () => {
    await runRestart(input(), deps({ restartOnMachine: refused() }))
    expect(noticeOf()).toBeDefined()
    const run = tabRunStamp(sessionsNow()[0] as never)
    // This Restart goes through; the stand-in restart does not touch the tab, as when main restarted the CLI there.
    expect(await runRestart(input(), deps())).toBe(true)
    expect(tabRunStamp(sessionsNow()[0] as never)).toBe(run)
    expect(noticeOf()).toBeUndefined()
    expect(heldOf()).toBeUndefined()
  })

  it('goes whatever the kind of tab: a Restart that goes through after an ssh-under-tmux refusal resolves it too', async () => {
    await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), deps({ endTmux: vi.fn(async () => false) }))
    expect(noticeOf()).toMatchObject({ text: RESTART_WORDS.notRestarted })
    expect(await runRestart(input({ kind: 'ssh-tmux', machine: 'Pi' }), deps())).toBe(true)
    expect(noticeOf()).toBeUndefined()
  })

  it('a refusal again is one notice with the newest words, not two', async () => {
    await runRestart(input(), deps({ restartOnMachine: refused('first words') }))
    await runRestart(input(), deps({ restartOnMachine: refused('second words') }))
    expect(noticeOf()).toMatchObject({ text: RESTART_WORDS.notRestarted, copy: 'second words' })
    expect(st().queued.s1 ?? []).toEqual([])
  })

  it('only a Restart that went resolves, and only its own giver: a refusal resolves nothing', async () => {
    const resolve = vi.fn()
    await runRestart(input(), deps({ restartOnMachine: refused(), resolve }))
    expect(resolve).not.toHaveBeenCalled()
    await runRestart(input(), deps({ resolve }))
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith('s1', RESTART_ORIGIN)
  })
})
