import React from 'react'
import type { Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { RESTART_RAISED_STYLE, isRestarting } from './RestartWord'
import { RESTART_WORDS } from '../lib/restartControl'
import { heldReconnectOf, reconnectHeldTab, useHeldLinkStore } from '../utils/heldLink'
import { pressFarTab, reconnectKeptTab, useKeptLinkStore } from '../utils/keptLink'
import { standingIn, useReachStore } from '../stores/reachStore'

/**
 * Then 2.1.3-beta.34 (the approved "Restart session" mockup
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
 * its link is off, except once its re-attach gave up (2.1.3-beta.40, issue
 * 805: Disconnected, utils/keptLink.ts), while it waits for its machine, and
 * while a session another connection took stays off (2.1.3-beta.42): raised
 * and live then, the one control that is. Its press goes to main's door only
 * (pressFarTab): it tries the machine now or attaches to the same holder, and
 * never starts a program; the door answers `restart` only for a start that
 * was refused or a launch that was not made, which runs the tab's own Restart.
 * HeldReconnect, below, is the same button on a tab this computer's session
 * helper holds.
 */
export function RemoteReconnect({ session, pillClass }: { session: Session; pillClass: string }) {
  const linked = useTabLinkStore((s) => !!s.links[session.id])
  // 2.1.3-beta.40 (issue 805): its re-attach gave up (utils/keptLink.ts), so its
  // link is off and its toast says Disconnected: Reconnect is raised and live,
  // the one control that takes a press (the strip's hold lets it through, and
  // holds Restart back, as it does a held tab's HeldReconnect below).
  const kept = useKeptLinkStore((s) => s.off[session.id] !== undefined)
  const off = useTabLinkStore((s) => s.links[session.id] === 'off')
  // 2.1.3-beta.42: a tab that waits for its machine, or that another connection took, is pressable too: the press goes to main's door
  // only (it tries the machine now, or attaches the tab to the same holder), and never starts a program by itself.
  const standing = useReachStore((s) => standingIn(s.view, session.id))
  const live = (kept && off) || standing === 'waiting' || standing === 'taken'
  const reconnect = () => {
    if (kept && off) { reconnectKeptTab(session.id); return }
    if (live) { void pressFarTab(session.id); return }
    if (isRestarting(session.id) || useTabLinkStore.getState().links[session.id]) return
    // Not attached and in none of main's lists (a start that was refused, a launch not made): the door says `restart` and the tab's own Restart runs.
    void pressFarTab(session.id)
  }
  return (
    <button
      onClick={reconnect}
      className={pillClass}
      style={live ? HELD_RECONNECT_LIVE_STYLE : { background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' }}
      aria-disabled={(linked && !live) || undefined}
      data-held-reconnect={live ? 'live' : undefined}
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
