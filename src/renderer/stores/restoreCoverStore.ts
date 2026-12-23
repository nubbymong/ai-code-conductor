/**
 * Whether something stands over the app, so that the tab in front cannot be seen (2.1.3-beta.42, WAIT42 PR 7, #825): the Restoring cover, from the
 * moment a restore run begins until the cover has gone (its hold after the end included), and after it the splash, a page that holds the launch
 * dialogs (the release notes among them) or one that is due and not yet drawn. A plain flag in a store of its own, so the views (TerminalView) read it without knowing either, and App
 * is the one place that sets it (hooks/useTellFrontShown.ts useFrontCovered, and the run's beginning).
 *
 * Main's limit for a session kept for a tab (five minutes) starts at the word "shown" (pty:tabShown). A tab is shown only when it is on screen with
 * nothing over it, so a view says the word only while this is false (TerminalView fitAndSpawn), and the tab in front says it when this turns false
 * (hooks/useTellFrontShown).
 */
import { create } from 'zustand'

interface FrontCoverState {
  covered: boolean
}

export const useRestoreCoverStore = create<FrontCoverState>(() => ({ covered: false }))

/** Something is over the app now (read at the moment a view decides what to say, not a subscription). */
export function isFrontCovered(): boolean {
  return useRestoreCoverStore.getState().covered
}

export function setFrontCovered(covered: boolean): void {
  if (useRestoreCoverStore.getState().covered !== covered) useRestoreCoverStore.setState({ covered })
}
