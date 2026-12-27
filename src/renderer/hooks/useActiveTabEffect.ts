import { useEffect, useRef } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useSleepStore } from '../stores/sleepStore'
import { focusUnlessSplash, useSplashUp } from '../lib/splash-hold'
import { isOrdinaryEditable } from '../utils/terminalInput'
import { Terminal } from '@xterm/xterm'

/**
 * Clear attention (not an open question's, #861), repaint, and pull keyboard
 * focus into the terminal when the tab becomes active. The focus call is what fixes "SSH lands
 * on Claude's trust-this-folder prompt but Enter goes nowhere because
 * the renderer never routed focus into the xterm" — the SSH flow
 * transitions through several states without firing a focus event,
 * and the only previous path to focus was a mouseup listener.
 *
 * Skip focusing when an in-app modal is open (`role="dialog"`
 * `aria-modal="true"`) so we don't yank focus out from under the
 * config and other modal dialogs.
 *
 * Skip it too while the start screen (the splash) is up: nothing takes the
 * keyboard under it, so a blind Enter or Escape reaches no session that
 * cannot be seen (2.1.3-beta.42, #825). The active tab takes the focus
 * it was kept from the moment the splash is gone.
 */
export function useActiveTabEffect(
  sessionId: string,
  isActive: boolean,
  terminalRef: React.RefObject<Terminal | null>,
  attentionTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>,
  attentionAckedRef: React.MutableRefObject<boolean>
) {
  const updateSession = useSessionStore((s) => s.updateSession)
  const splashUp = useSplashUp()
  const splashWas = useRef(splashUp)

  useEffect(() => {
    if (isActive) {
      // Sleep grace (canvas rules, 2026-08-27): activating the tab is the
      // attention DISMISS. Stamp it only when attention was actually up, so
      // the moon's clock restarts at the dismiss instead of appearing the
      // instant a long-attention session is cleared. Plain activations of a
      // no-attention session stamp nothing — clicking never delays a moon.
      // #861: an open question is not dismissed by looking: its mark stays until
      // main says it is over.
      const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
      if (session?.openQuestion !== true) {
        if (session?.needsAttention === true) useSleepStore.getState().noteAttentionDismissed(sessionId)
        updateSession(sessionId, { needsAttention: false })
      }
      attentionAckedRef.current = true
      if (attentionTimerRef.current) {
        clearTimeout(attentionTimerRef.current)
        attentionTimerRef.current = null
      }
      const term = terminalRef.current
      if (term) {
        requestAnimationFrame(() => {
          try { term.refresh(0, term.rows - 1) } catch { /* ignore */ }
          // Defer the focus call so xterm has finished its own paint
          // pass; focusing too early can put the cursor in a stale
          // viewport.
          if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
          try { focusUnlessSplash(term) } catch { /* ignore */ }
        })
      }
    }
  }, [isActive, sessionId])

  // The splash is gone: the active tab takes the keyboard it was kept from. A terminal that is not built yet takes it at its attach, which is
  // no longer held. Nothing is asked of a tab that is not the active one, a modal keeps its focus trap, and an input the user clicked into under
  // the splash (a tab being renamed, a text field) keeps the keyboard, as the window taking the keyboard leaves it (TerminalView's onWindowFocus).
  useEffect(() => {
    const wasUp = splashWas.current
    splashWas.current = splashUp
    if (!wasUp || splashUp || !isActive) return
    const term = terminalRef.current
    if (!term) return
    requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      if (isOrdinaryEditable(document.activeElement as HTMLElement | null)) return
      try { term.focus() } catch { /* ignore */ }
    })
  }, [splashUp, isActive])
}
