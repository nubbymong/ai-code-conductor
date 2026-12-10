import React from 'react'
import type { Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { RESTART_RAISED_STYLE, isRestarting } from './RestartWord'
import { RESTART_WORDS } from '../lib/restartControl'
import { heldReconnectOf, reconnectHeldTab, useHeldLinkStore } from '../utils/heldLink'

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
 * its link is off. HeldReconnect, below, is the same button on a tab this
 * computer's session helper holds.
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

/** The live Reconnect's look: raised, as the approved mockup draws it while
 *  the link is off (Restart's look while it restarts), and pressable. */
const HELD_RECONNECT_LIVE_STYLE: React.CSSProperties = { ...RESTART_RAISED_STYLE, cursor: 'pointer' }

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, its tab this
 * computer's session helper holds): Reconnect beside the Restart of a tab on
 * this computer that the session helper holds (utils/heldLink.ts), the same
 * button and word as a far tab's. It is held back while the tab's link to
 * the session helper is up, and while the install step of a restart runs;
 * once the link is off (Disconnected), it is the one live control, and a
 * press makes the link to the session again, from the last byte seen. The
 * session itself is not touched: never an end, never a new start.
 */
export function HeldReconnect({ session, pillClass }: { session: Session; pillClass: string }) {
  const tab = useHeldLinkStore((s) => s.tabs[session.id])
  const updating = useRestartFlowStore((s) => !!s.updating[session.id])
  const live = heldReconnectOf(tab).live && !updating
  return (
    <button
      onClick={() => { if (live) void reconnectHeldTab(session.id) }}
      className={pillClass}
      style={live ? HELD_RECONNECT_LIVE_STYLE : { background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' }}
      aria-disabled={!live || undefined}
      data-held-reconnect={live ? 'live' : 'held'}
      data-testid="strip-reconnect"
    >
      {RESTART_WORDS.reconnect}
    </button>
  )
}
