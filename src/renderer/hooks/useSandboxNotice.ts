import { useEffect } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore, type TabNoticeInput } from '../stores/pasteHintStore'
import { TOAST_WORDS, minutesSince } from '../lib/tab-toast-words'
import { restartSessionNow } from './useRestartSession'
import type { SessionSandboxState } from '../../shared/types'

/**
 * 2.1.3-beta.35 (CXSB, Part 3): a session's sandbox screen as its tab's
 * toast, never a tab that looks stuck. Main reads the run's screen and sets
 * the state (Session.sandboxState, on the session status path); nothing is
 * typed into the screen. While the setup runs: "Sandbox setup", how many
 * minutes it has run (refreshed each minute), and Stop, which ends the
 * session's run as the tab's end does. Failed, the program asking how to set
 * its sandbox up, or its sandbox refusing to run its commands (MXC not
 * available here after all): a Restart, whose launch the app gives a
 * sandbox that needs no setup. The toast waits (no time) until the state goes, and goes
 * with it.
 */
export const SANDBOX_ORIGIN = 'sandbox'
/** How often the minutes of a setup under way are said again. */
export const SANDBOX_MINUTE_MS = 60_000

export interface SandboxNoticePorts {
  /** Ends the session's run (the tab's end, not a Restart). */
  stop: (sessionId: string) => void
  /** Restarts the session, as its Restart does. */
  restart: (sessionId: string) => void
}

const realPorts: SandboxNoticePorts = {
  stop: (sessionId) => { window.electronAPI.pty.kill(sessionId, 'stop') },
  restart: (sessionId) => {
    const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
    if (session) restartSessionNow(session)
  },
}

/** The toast for a sandbox state at `now`. */
export function sandboxNotice(sessionId: string, state: SessionSandboxState, now: number, ports: SandboxNoticePorts = realPorts): TabNoticeInput {
  if (state.kind === 'setup-running') {
    return {
      text: TOAST_WORDS.sandboxSetup,
      hint: [minutesSince(state.since, now)],
      tone: 'info',
      action: { label: TOAST_WORDS.stop, run: () => ports.stop(sessionId) },
      ms: null,
      origin: SANDBOX_ORIGIN,
    }
  }
  const failed = state.kind === 'setup-failed' || state.kind === 'mxc-unavailable'
  return {
    text: state.kind === 'mxc-unavailable' ? TOAST_WORDS.sandboxUnavailable : state.kind === 'setup-failed' ? TOAST_WORDS.sandboxSetupFailed : TOAST_WORDS.sandboxSetupAsked,
    tone: failed ? 'error' : 'needs',
    action: { label: TOAST_WORDS.restart, run: () => ports.restart(sessionId) },
    ms: null,
    origin: SANDBOX_ORIGIN,
  }
}

/** Raise, refresh and resolve the session's sandbox toast from its state. */
export function useSandboxNotice(sessionId: string): void {
  const state = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.sandboxState)
  const kind = state?.kind
  const since = state?.since
  useEffect(() => {
    // No state: nothing raised, and nothing to resolve (the last state's
    // cleanup resolved its toast).
    if (kind === undefined || since === undefined) return
    const raise = (): void => usePasteHintStore.getState().notify(sessionId, sandboxNotice(sessionId, { kind, since }, Date.now()))
    raise()
    const timer = kind === 'setup-running' ? setInterval(raise, SANDBOX_MINUTE_MS) : null
    return () => {
      if (timer !== null) clearInterval(timer)
      usePasteHintStore.getState().resolve(sessionId, SANDBOX_ORIGIN)
    }
  }, [sessionId, kind, since])
}
