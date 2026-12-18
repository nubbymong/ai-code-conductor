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
 *   background the descriptor's count of background tasks (Claude Code's
 *              footer), 0 for a harness that draws none (Codex)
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
import { useActiveStore } from '../stores/activeStore'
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
  /** Its output moved within the activity window (stores/activeStore.ts). */
  moving: boolean
  /** The Watchdog flags it as running sub-flows. */
  subflow: boolean
}

export type SessionSign =
  /** Nothing is known, and nothing is listed: a Terminal only, sign-in, install or not-started tab. */
  | { kind: 'none' }
  /** Its process ended. */
  | { kind: 'ended' }
  | {
    kind: 'live'
    working: boolean
    /** Background tasks on its screen (0 where none is said, or none can be read). */
    background: number
    /** The screen was read (else `working` is output moving, and `background` is not known). */
    screen: boolean
  }

/** How often the open tabs are read again (the Restart warning's own interval: components/RestartControl.tsx). */
export const SIGN_READ_MS = 3000

const NONE: SessionSign = { kind: 'none' }
const ENDED: SessionSign = { kind: 'ended' }

/** The sign of one tab from what was read of it. */
export function signOf(tab: SignTab, reads: SignReads): SessionSign {
  if (tab.shellOnly || tab.transient || tab.neverStarted) return NONE
  if (tab.ptyExited) return ENDED
  const provider = tab.provider ?? DEFAULT_PROVIDER_ID
  const lines = reads.lines && reads.lines.length > 0 ? reads.lines : null
  const turn = tryGetRendererProvider(provider)?.turnOnScreen
  const background = lines ? backgroundTasksOnScreen(provider, lines as readonly ScreenLine[]) : 0
  let working = lines && turn ? turn(lines, reads.title) === true : reads.moving
  // A session whose turn ended while its background agents run redraws only rarely; the Watchdog says so, and the
  // footer's count (read above) is the better word where it is drawn.
  if (!working && reads.subflow && background === 0) working = true
  return { kind: 'live', working, background, screen: lines !== null }
}

/** The sign of one open tab now. */
export function readSign(tab: SignTab & { id: string }): SessionSign {
  if (tab.shellOnly || tab.transient || tab.neverStarted) return NONE
  if (tab.ptyExited) return ENDED
  const lines = quietScreenRead(() => readSessionScreen(tab.id))
  const active = useActiveStore.getState()
  return signOf(tab, { lines, title: readSessionTitle(tab.id), moving: active.activeIds.has(tab.id), subflow: active.subflowIds.has(tab.id) })
}
