import type React from 'react'
import { create } from 'zustand'

/**
 * A terminal that starts while another pane is in front of it (2.1.3-beta.19
 * fix round). A Restart remounts the tab's terminal view, and the view builds
 * its terminal and starts its PTY only once its pane has a size
 * (TerminalView initTerminal and fitAndSpawn). With the
 * Agent Canvas, the logs or the browser in front, the terminal's pane is
 * `display: none` (App.tsx), so a Restart pressed there started nothing until
 * the terminal was shown again (on the Rocky line: pressed 10:23:13.887Z,
 * started 69 s later, 3 s after the terminal was brought back).
 *
 * Such a view now says it waits for a size (this store); while it does, App
 * lays its pane out under the pane in front, at that pane's size, invisible
 * and out of the pointer's way, so the view builds its terminal and starts at
 * once at the size it would have. Once it has fitted, it stops waiting and the
 * pane is hidden again. A view whose tab is not the one shown waits as before
 * (its whole tab is hidden), and so does a main view behind the partner
 * terminal, unless its tab was asked to start now (useStartNowStore, below).
 */
interface TerminalSizeWaitState {
  /** The terminal views (by their PTY id) waiting for a size to start in. */
  waiting: Record<string, true>
  set: (ptyId: string, on: boolean) => void
}

export const useTerminalSizeWaitStore = create<TerminalSizeWaitState>((set) => ({
  waiting: {},
  set: (ptyId, on) => set((s) => {
    if (on === (s.waiting[ptyId] === true)) return s
    const waiting = { ...s.waiting }
    if (on) waiting[ptyId] = true
    else delete waiting[ptyId]
    return { waiting }
  }),
}))

/**
 * The size each terminal last had while it was on screen, by its PTY id
 * (2.1.3-beta.19 fix round, second pass). A terminal that starts behind a
 * pane in front is not active, so it has no WebGL renderer and fits on the
 * DOM renderer's wider cell: 93 columns in an 824 px pane where the shown
 * terminal fits 103. It starts at the size it last had
 * on screen instead, the size the user comes back to, so it is not resized
 * when it is shown again. Kept here, outside the view, because a Restart
 * remounts the view and keeps the PTY id.
 */
const shownSizes = new Map<string, { cols: number; rows: number }>()

const shownSizeListeners = new Set<(ptyId: string) => void>()

/** Be told when a terminal's size on screen is noted (the restore run waits for the front tab's). Returns the way to stop. */
export function onShownSize(listener: (ptyId: string) => void): () => void {
  shownSizeListeners.add(listener)
  return () => { shownSizeListeners.delete(listener) }
}

/** Note a terminal's size while it is on screen. */
export function noteShownSize(ptyId: string, cols: number, rows: number): void {
  if (!(cols > 0 && rows > 0)) return
  const before = shownSizes.get(ptyId)
  shownSizes.set(ptyId, { cols, rows })
  if (before && before.cols === cols && before.rows === rows) return
  for (const l of [...shownSizeListeners]) {
    try { l(ptyId) } catch { /* a listener never stops a fit */ }
  }
}

/** The size a terminal last had on screen, or undefined when it never was. */
export function lastShownSize(ptyId: string): { cols: number; rows: number } | undefined {
  return shownSizes.get(ptyId)
}

/**
 * A session's terminal pane: shown; laid out behind the pane in front
 * (`startsBehind`: it is the terminal that pane covers, and its view waits for
 * a size to start in); or hidden. The session's own wrapper is `position:
 * relative` while one starts behind (App.tsx).
 */
export function terminalPaneStyle(o: { shown: boolean; startsBehind: boolean }): React.CSSProperties {
  if (o.shown) return { display: 'flex', minHeight: 0 }
  if (o.startsBehind) return { display: 'flex', minHeight: 0, position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none' }
  return { display: 'none', minHeight: 0 }
}

/**
 * The tabs asked to start now, by id (2.1.3-beta.34, lane UH): the restore run
 * asks for each restored tab it begins, and so does the app's own restart of a
 * tab (#877, hooks/useRestartSession.ts). A tab that is not the one shown
 * starts only once it is shown (its whole tab is `display: none`, App.tsx), so
 * while one of these waits for a size its tab is laid out behind the one shown
 * (tabStartsNow), invisible and out of the pointer's way, and its view builds
 * its terminal and starts at once. A shown one behind its partner terminal is
 * laid out behind that. Once it has fitted it stops waiting, its tab is hidden
 * again, and it leaves this set (below).
 */
interface StartNowState {
  ids: Record<string, true>
  start: (ids: readonly string[]) => void
  done: (id: string) => void
}

export const useStartNowStore = create<StartNowState>((set) => ({
  ids: {},
  start: (ids) => set((s) => {
    const next = { ...s.ids }
    for (const id of ids) next[id] = true
    return { ids: next }
  }),
  done: (id) => set((s) => {
    if (s.ids[id] !== true) return s
    const ids = { ...s.ids }
    delete ids[id]
    return { ids }
  }),
}))

// A view that stops waiting for a size (it fitted and starts, or it went)
// is done starting now.
useTerminalSizeWaitStore.subscribe((now, before) => {
  const asked = useStartNowStore.getState().ids
  for (const id of Object.keys(asked)) {
    if (before.waiting[id] === true && now.waiting[id] !== true) useStartNowStore.getState().done(id)
  }
})

/** Whether a tab that is not shown starts now behind the one shown: it was
 *  asked to, and its view waits for a size. */
export function tabStartsNow(id: string, shown: boolean, asked: Readonly<Record<string, true>>, waiting: Readonly<Record<string, true>>): boolean {
  return !shown && asked[id] === true && waiting[id] === true
}

/** What a tab's wrapper takes on over its own display while it starts now
 *  (tabStartsNow): laid out behind the one shown, against the column of
 *  tabs (App gives it a position meanwhile), invisible and out of the
 *  pointer's way. */
export const TAB_STARTS_NOW_STYLE: Readonly<React.CSSProperties> = Object.freeze({ display: 'flex', position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none' })
