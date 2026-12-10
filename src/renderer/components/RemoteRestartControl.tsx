import React from 'react'
import type { Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { isRestarting } from './RestartWord'
import { RESTART_WORDS } from '../lib/restartControl'

/**
 * planning #498, then 2.1.3-beta.34 (the approved "Restart session" mockup
 * v2, D1): the status line's Reconnect, beside the one Restart
 * (components/RestartControl.tsx) of a tab that runs Claude Code or Codex
 * on another machine and whose machine keeps its session through the
 * session helper (lib/restartControl.ts hasReconnect).
 *
 * Until 2.1.3-beta.34 this file drew that tab's Restart menu ("Restart", a
 * re-attach, and "Restart <CLI> on <machine>") and a one-click update offer.
 * The status line's Restart now always restarts the CLI on its machine
 * (lib/restartRun.ts), so the re-attach that a plain Restart did is this
 * button, under its true name: the tab starts again and attaches to the
 * session its machine keeps, nothing there is ended, and its partner
 * terminal runs on. It takes no press while the tab restarts, re-attaches or
 * its link is off.
 */
export function RemoteReconnect({ session, pillClass }: { session: Session; pillClass: string }) {
  const linked = useTabLinkStore((s) => !!s.links[session.id])
  const reconnect = () => {
    if (isRestarting(session.id) || useTabLinkStore.getState().links[session.id]) return
    restartSessionNow(session, undefined, { keepPartner: true })
  }
  return (
    <button
      onClick={reconnect}
      className={pillClass}
      style={{ background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' }}
      aria-disabled={linked || undefined}
      data-testid="strip-reconnect"
    >
      {RESTART_WORDS.reconnect}
    </button>
  )
}
