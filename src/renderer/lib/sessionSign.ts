/**
 * QWARN40 (the owner's decision of 18 Dec 2026): what the app can say of a
 * session before it is ended or restarted: is it working, and how many
 * background tasks does it hold. ONE reader, so the close dialog's rows
 * (components/KeepRunningDialog.tsx) and the Restart warning's state chip
 * (components/RestartControl.tsx) never disagree.
 *
 * It is NOT `session.status`: nothing in the renderer writes 'working' there
 * (only 'idle', at creation and at a restart), so a warning built on it never
 * said working. The signs are the ones the app reads from the tab itself, each
 * asked of the harness's descriptor (turnOnScreen, backgroundTasksOnScreen),
 * never of a provider id:
 *   working    the turn on the screen where the screen reads; output moving
 *              where it does not (no view, a batch xterm has not parsed);
 *              the Watchdog's sub-flow flag when the screen reads no count
 *   background what the session is running (stores/activeStore.ts running:
 *              agents, shells and watchers, 2.1.3-beta.44), else the
 *              descriptor's count off the screen (Claude Code's footer, Codex's
 *              background terminals), 0 for a harness with no rule for them
 * A Terminal only, sign-in, install or not-started tab is nothing: its output
 * is not work and no agent runs in it. An ended process is `ended`.
 *
 * `signOf` is pure; `readSign` reads the tab's screen (quietly: a hidden tab
 * is read as xterm has it, its batching left alone), its title and the
 * activity store.
 */
import type { ProviderId } from '../../shared/types'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { tryGetRendererProvider } from '../providers/core'
import { readSessionScreen, readSessionTitle, type ScreenLine } from '../components/terminal/screenRegistry'
import { quietScreenRead } from '../components/terminal/hiddenOutputQueue'
import { runningTotal, useActiveStore } from '../stores/activeStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { backgroundTasksOnScreen } from './remoteProgramRestart'

/** What a sign reads of a tab (a session store Session is one). */
export interface SignTab {
  provider?: ProviderId
  shellOnly?: boolean
  transient?: boolean
  neverStarted?: boolean
  ptyExited?: boolean
}

/** What was read of the tab now. */
export interface SignReads {
  /** The tab's screen, or null where it cannot be read now (no view, a batch not yet parsed). */
  lines: readonly ScreenLine[] | null
  /** The tab's window title, where it keeps one. */
  title: string | null
  /** The activity store counts it working (stores/activeStore.ts): output in about the last minute, ended sooner
   *  where its turn's end is heard. */
  moving: boolean
  /** The Watchdog flags it as running sub-flows. */
  subflow: boolean
  /** How many things the activity store holds it to be running; 0 or absent: none is known there. */
  running?: number
}

export type SessionSign =
  /** Nothing is known, and nothing is listed: a Terminal only, sign-in, install or not-started tab. */
  | { kind: 'none' }
  /** Its process ended. */
  | { kind: 'ended' }
  | {
    kind: 'live'
    working: boolean
    /** How many things it runs in the background (0 where none is said, or none can be read). */
    background: number
    /** The screen was read (else `working` is output moving, and `background` is not known). */
    screen: boolean
  }

/** How often the open tabs are read again (the Restart warning's own interval: components/RestartControl.tsx). */
export const SIGN_READ_MS = 3000

const NONE: SessionSign = { kind: 'none' }
const ENDED: SessionSign = { kind: 'ended' }

/** Whether a sign says a turn runs, or background work does: what an end, a
 *  Restart or a switch of account would cut off. The one rule the close dialog
 *  (lib/closeRows.ts) and a switch (hooks/useSwitchAccount.ts) ask. */
export function atWork(sign: SessionSign | undefined): sign is Extract<SessionSign, { kind: 'live' }> {
  return sign?.kind === 'live' && (sign.working || sign.background > 0)
}

/** The sign of one tab from what was read of it. */
export function signOf(tab: SignTab, reads: SignReads): SessionSign {
  if (tab.shellOnly || tab.transient || tab.neverStarted) return NONE
  if (tab.ptyExited) return ENDED
  const provider = tab.provider ?? DEFAULT_PROVIDER_ID
  const lines = reads.lines && reads.lines.length > 0 ? reads.lines : null
  const turn = tryGetRendererProvider(provider)?.turnOnScreen
  const held = reads.running ?? 0
  const background = held > 0 ? held : lines ? backgroundTasksOnScreen(provider, lines as readonly ScreenLine[]) : 0
  let working = lines && turn ? turn(lines, reads.title) === true : reads.moving
  // A session whose turn ended while its background agents run redraws only rarely; the Watchdog says so, and the
  // footer's count (read above) is the better word where it is drawn.
  if (!working && reads.subflow && background === 0) working = true
  return { kind: 'live', working, background, screen: lines !== null }
}

/** What a reader of a tab's sign knows already. */
export interface SignReadOptions {
  /** The sign the last read of this tab gave. Kept when this read gets no screen and that one had one: a hidden tab
   *  read between a batch's hand-over and its parse answers no screen for a moment, and its chip (and the close
   *  dialog's tint) would otherwise flip to output moving. */
  prev?: SessionSign
  /** The tab's screen as the caller has just read it, so one read serves two readers (the Restart warning's update
   *  notice and its state: components/RestartControl.tsx); absent, the screen is read here, quietly. */
  lines?: readonly ScreenLine[] | null
}

/** The sign of one open tab now. While the tab's link is not up (stores/tabLinkStore.ts: re-attaching to a kept
 *  session, restarting, or off), its terminal shows what it last drew, not what its session does now: nothing of the
 *  screen is read (no turn, no count, nor the Watchdog's flag, read off the same session), only output moving, and
 *  the last sign is not kept. */
export function readSign(tab: SignTab & { id: string }, opts: SignReadOptions = {}): SessionSign {
  if (tab.shellOnly || tab.transient || tab.neverStarted) return NONE
  if (tab.ptyExited) return ENDED
  const active = useActiveStore.getState()
  const moving = active.activeIds.has(tab.id)
  const running = runningTotal(active.running[tab.id])
  if (useTabLinkStore.getState().links[tab.id]) return signOf(tab, { lines: null, title: null, moving, subflow: false })
  const prev = opts.prev
  // The screen and the title are read in ONE quiet scope: the terminal's title reader asks for a screen read too
  // (components/TerminalView.tsx), so a title read outside it wrote a hidden tab's queued output and opened its live
  // window, which kept every hidden agent tab from batching while the dialog was open.
  return quietScreenRead(() => {
    const lines = opts.lines !== undefined ? opts.lines : readSessionScreen(tab.id)
    if ((!lines || lines.length === 0) && prev?.kind === 'live' && prev.screen) return running > 0 && running !== prev.background ? { ...prev, background: running } : prev
    return signOf(tab, { lines, title: readSessionTitle(tab.id), moving, subflow: active.subflowIds.has(tab.id), running })
  })
}
