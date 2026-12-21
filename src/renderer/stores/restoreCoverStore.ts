/**
 * Whether the Restoring cover is over the app (2.1.3-beta.42, WAIT42 PR 7, #825): from the moment a restore run begins until the cover has gone,
 * its hold after the end included. A plain flag in a store of its own, so the views under the cover (TerminalView) read it without knowing the
 * run, and App is the one place that sets it, from the run's state.
 *
 * Main's limit for a session kept for a tab (five minutes) starts at the word "shown" (pty:tabShown). A tab is shown only when it is on screen with
 * no cover over it, so a view says the word only while this is false (TerminalView fitAndSpawn), and the tab in front says it when the cover goes
 * (hooks/useTellFrontShown).
 */
import { create } from 'zustand'

interface RestoreCoverState {
  up: boolean
}

export const useRestoreCoverStore = create<RestoreCoverState>(() => ({ up: false }))

/** The cover is over the app now (read at the moment a view decides what to say, not a subscription). */
export function isRestoreCoverUp(): boolean {
  return useRestoreCoverStore.getState().up
}

export function setRestoreCoverUp(up: boolean): void {
  if (useRestoreCoverStore.getState().up !== up) useRestoreCoverStore.setState({ up })
}
