// @vitest-environment jsdom
/**
 * #861: a question keeps Needs you until it is answered. Looking at its tab is
 * not answering it: the window is told which raise is a question (one word on
 * the push), and for that one the card and the tab go on saying Needs you while
 * the tab is open and after it is left, never asleep. A finished turn that only
 * waits for the next prompt is cleared by opening its tab, as before.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import React, { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { useSessionStore, NEW_RUN_CLEARED, type Session } from '../../../src/renderer/stores/sessionStore'
import { useSleepStore, isAsleep } from '../../../src/renderer/stores/sleepStore'
import { usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { useActiveTabEffect } from '../../../src/renderer/hooks/useActiveTabEffect'
import { attentionShown, cardStateOf } from '../../../src/renderer/components/sidebar/cardState'

type Raise = { sessionId: string; needsAttention: boolean; question?: boolean }
let push: ((p: Raise) => void) | null = null
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  channels: {
    onLedgerEvent: () => () => {},
    rendererReady: async () => undefined,
    onAttention: (cb: (p: Raise) => void) => { push = cb; return () => {} },
  },
}
const { setupChannelListeners } = await import('../../../src/renderer/stores/channelStore')

const session = (id: string): Session => ({ id, label: id, workingDirectory: '/w', color: '#ff0000', status: 'idle', createdAt: 0, sessionType: 'local' } as Session)
const of = (id: string): Session => useSessionStore.getState().sessions.find((s) => s.id === id)!
const send = (p: Raise): void => act(() => { push!(p) })

/** A tab's view, activated and left as TerminalView does it. */
function tabView(id: string): { open: () => void; leave: () => void; close: () => void } {
  function View({ active }: { active: boolean }) {
    const term = React.useRef(null)
    const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
    const acked = React.useRef(false)
    useActiveTabEffect(id, active, term, timer, acked)
    return null
  }
  const root = createRoot(document.createElement('div'))
  const show = (active: boolean): void => {
    act(() => { useSessionStore.setState({ activeSessionId: active ? id : 'other' } as never) })
    act(() => { root.render(createElement(View, { active })) })
  }
  show(false)
  return { open: () => show(true), leave: () => show(false), close: () => act(() => { root.unmount() }) }
}

beforeEach(() => {
  useSessionStore.setState({ sessions: [session('s1'), session('other')], activeSessionId: 'other' } as never)
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  usePaneOcclusionStore.getState().setActiveView('sessions')
  setupChannelListeners()
})

/** What its card says: the state by the same rule the sidebar and the tab use. */
const stateOf = (id: string, lookedAt: boolean): string => {
  const s = of(id)
  const needsAttention = attentionShown(s, lookedAt)
  const { silentSince, attentionDismissedAt } = useSleepStore.getState()
  const asleep = isAsleep({ silentSince: silentSince[id], dismissedAt: attentionDismissedAt[id], needsAttention: needsAttention || s.needsAttention === true, now: Date.now() })
  return cardStateOf(s, { needsAttention, working: false, asleep })
}

describe('an open question and looking at its tab (#861)', () => {
  it('stays Needs you while the tab is open, after it is left and after 121 s of silence', () => {
    const view = tabView('s1')
    send({ sessionId: 's1', needsAttention: true, question: true })
    view.open()
    expect(of('s1').needsAttention).toBe(true)
    expect(stateOf('s1', true)).toBe('waiting')
    // The watchdog has found it silent for over two minutes.
    useSleepStore.setState({ silentSince: { s1: Date.now() - 121_000 } })
    expect(stateOf('s1', true)).toBe('waiting')
    view.leave()
    expect(stateOf('s1', false)).toBe('waiting')
    expect(useSleepStore.getState().attentionDismissedAt.s1).toBeUndefined()
    view.close()
  })

  it('is raised on the tab in front of you too', () => {
    act(() => { useSessionStore.setState({ activeSessionId: 's1' } as never) })
    send({ sessionId: 's1', needsAttention: true, question: true })
    expect(of('s1').needsAttention).toBe(true)
    expect(stateOf('s1', true)).toBe('waiting')
  })

  it('goes when main says it is over, and the card does not turn asleep at once', () => {
    useSleepStore.setState({ silentSince: { s1: Date.now() - 121_000 } })
    send({ sessionId: 's1', needsAttention: true, question: true })
    send({ sessionId: 's1', needsAttention: false })
    expect([of('s1').needsAttention, of('s1').openQuestion]).toEqual([false, false])
    expect(stateOf('s1', false)).toBe('idle')
  })

  it('a new run of the tab carries none', () => {
    expect(NEW_RUN_CLEARED.openQuestion).toBe(false)
  })
})

describe('a finished turn waiting for its next prompt, as before', () => {
  it('opening its tab clears it', () => {
    const view = tabView('s1')
    send({ sessionId: 's1', needsAttention: true })
    expect(stateOf('s1', false)).toBe('waiting')
    view.open()
    expect(of('s1').needsAttention).toBe(false)
    expect(useSleepStore.getState().attentionDismissedAt.s1).toBeDefined()
    view.close()
  })

  it('is not raised on the tab in front of you', () => {
    act(() => { useSessionStore.setState({ activeSessionId: 's1' } as never) })
    send({ sessionId: 's1', needsAttention: true })
    expect(of('s1').needsAttention).not.toBe(true)
  })

  it('a question answered leaves the finished turn that follows to be cleared by looking', () => {
    const view = tabView('s1')
    send({ sessionId: 's1', needsAttention: true, question: true })
    send({ sessionId: 's1', needsAttention: false })
    send({ sessionId: 's1', needsAttention: true })
    view.open()
    expect(of('s1').needsAttention).toBe(false)
    view.close()
  })
})
