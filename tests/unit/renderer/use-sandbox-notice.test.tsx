// @vitest-environment jsdom
// tests/unit/renderer/use-sandbox-notice.test.tsx
//
// 2.1.3-beta.35 (CXSB, Part 3): a session's sandbox screen, as main read it
// on the run (Session.sandboxState, from the session status path), is its
// tab's toast, never a tab that looks stuck: its setup under way says so with
// its minutes and a Stop; its failure, or its menu, a Restart. The toast
// waits until the state goes, and goes with it. A local renderHook shim, as
// use-account-identity-subscription.test.tsx.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { useSandboxNotice, sandboxNotice, SANDBOX_ORIGIN, SANDBOX_MINUTE_MS } from '../../../src/renderer/hooks/useSandboxNotice'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { TOAST_WORDS, hintText, minutesSince } from '../../../src/renderer/lib/tab-toast-words'
import type { SessionSandboxState } from '../../../src/shared/types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const mounted = new Set<() => void>()
afterEach(() => { for (const unmount of [...mounted]) unmount(); vi.useRealTimers() })

function renderHook(hook: () => void) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const HookHost: React.FC = () => { hook(); return null }
  act(() => { root.render(<HookHost />) })
  const unmount = () => {
    if (!mounted.delete(unmount)) return
    act(() => { root.unmount() })
    container.remove()
  }
  mounted.add(unmount)
  return { unmount }
}

const setState = (state: SessionSandboxState | undefined) => act(() => { useSessionStore.getState().updateSession('s1', { sandboxState: state }) })
const shown = () => usePasteHintStore.getState().notices.s1
let kill: ReturnType<typeof vi.fn>

beforeEach(() => {
  kill = vi.fn()
  ;(globalThis as any).window.electronAPI = { pty: { kill } }
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  useSessionStore.setState({ sessions: [{ id: 's1', label: 'a', workingDirectory: '/', model: 'm', color: '#fff', status: 'idle', createdAt: 0, sessionType: 'local' } as any], activeSessionId: 's1' })
})

describe('the toast of each sandbox state (sandboxNotice)', () => {
  const ports = { stop: vi.fn(), restart: vi.fn() }

  it('setup under way: its words, its minutes, Stop; it waits; Stop ends the run', () => {
    const n = sandboxNotice('s1', { kind: 'setup-running', since: 0 }, 36 * 60_000 + 59_000, ports)
    expect(n).toMatchObject({ text: 'Sandbox setup', tone: 'info', ms: null, origin: SANDBOX_ORIGIN })
    expect(hintText(n.hint!)).toBe('36 min')
    expect(n.action!.label).toBe('Stop')
    n.action!.run()
    expect(ports.stop).toHaveBeenCalledWith('s1')
    expect(ports.restart).not.toHaveBeenCalled()
  })

  it('failed: an error, Restart; asked: needs you, Restart', () => {
    const failed = sandboxNotice('s1', { kind: 'setup-failed', since: 0 }, 0, ports)
    expect(failed).toMatchObject({ text: 'Sandbox setup failed', tone: 'error', ms: null, origin: SANDBOX_ORIGIN })
    expect(failed.hint).toBeUndefined()
    failed.action!.run()
    expect(ports.restart).toHaveBeenCalledWith('s1')
    const asked = sandboxNotice('s1', { kind: 'setup-menu', since: 0 }, 0, ports)
    expect(asked).toMatchObject({ text: 'Sandbox setup asked', tone: 'needs', ms: null })
    expect(asked.action!.label).toBe('Restart')
  })

  // Review MAJOR (fix round): a command the MXC sandbox could not run,
  // said only with the command: an error with Restart, whose launch the
  // app gives the next sandbox.
  it('MXC refused a command: an error, Sandbox unavailable, Restart', () => {
    const n = sandboxNotice('s1', { kind: 'mxc-unavailable', since: 0 }, 0, ports)
    expect(n).toMatchObject({ text: 'Sandbox unavailable', tone: 'error', ms: null, origin: SANDBOX_ORIGIN })
    expect(n.hint).toBeUndefined()
    expect(n.action!.label).toBe('Restart')
  })

  it('every word keeps the toast rule: a state, no sentence, an action of at most three words', () => {
    for (const w of [TOAST_WORDS.sandboxSetup, TOAST_WORDS.sandboxSetupFailed, TOAST_WORDS.sandboxSetupAsked, TOAST_WORDS.sandboxUnavailable, TOAST_WORDS.stop, TOAST_WORDS.restart]) {
      expect(w.length).toBeLessThanOrEqual(32)
      expect(w.endsWith('.')).toBe(false)
      expect(w.split(/\s+/).length).toBeLessThanOrEqual(3)
    }
    expect(minutesSince(1_000, 0)).toBe('0 min')
    expect(minutesSince(0, 59_999)).toBe('0 min')
    expect(minutesSince(0, 120_000)).toBe('2 min')
  })
})

describe('useSandboxNotice', () => {
  it('raises the toast with the state, refreshes its minutes each minute, and resolves it when the state goes', () => {
    vi.useFakeTimers()
    vi.setSystemTime(10 * 60_000)
    renderHook(() => useSandboxNotice('s1'))
    expect(shown()).toBeUndefined()
    setState({ kind: 'setup-running', since: 10 * 60_000 })
    expect(shown()?.text).toBe('Sandbox setup')
    expect(hintText(shown()!.hint!)).toBe('0 min')
    act(() => { vi.advanceTimersByTime(3 * SANDBOX_MINUTE_MS) })
    expect(hintText(shown()!.hint!)).toBe('3 min')
    shown()!.action!.run()
    // Its own reason: the tab stays, so what is kept for its tab stays with it.
    expect(kill).toHaveBeenCalledWith('s1', 'stop')
    setState(undefined)
    expect(shown()).toBeUndefined()
    expect(usePasteHintStore.getState().held.s1).toBeUndefined()
    // No refresh after it went.
    act(() => { vi.advanceTimersByTime(2 * SANDBOX_MINUTE_MS) })
    expect(shown()).toBeUndefined()
  })

  it('a failure after the setup: the failure takes the setup\'s place', () => {
    renderHook(() => useSandboxNotice('s1'))
    setState({ kind: 'setup-running', since: Date.now() })
    setState({ kind: 'setup-failed', since: Date.now() })
    expect(shown()).toMatchObject({ text: 'Sandbox setup failed', tone: 'error' })
    expect(usePasteHintStore.getState().held.s1?.text).toBe('Sandbox setup failed')
  })

  it('another session\'s state raises nothing on this tab', () => {
    useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions, { id: 's2', label: 'b', workingDirectory: '/', model: 'm', color: '#fff', status: 'idle', createdAt: 0, sessionType: 'local' } as any] })
    renderHook(() => useSandboxNotice('s1'))
    act(() => { useSessionStore.getState().updateSession('s2', { sandboxState: { kind: 'setup-failed', since: 0 } }) })
    expect(shown()).toBeUndefined()
  })
})
