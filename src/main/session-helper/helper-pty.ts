/**
 * A terminal carried by a session helper holder, shaped as node-pty's IPty so
 * the PTY manager uses it exactly as it uses a terminal of its own.
 *
 * pty.spawn answers at once, so this does too: the holder is started, the
 * program launched in it and the terminal attached in the background, and
 * what the tab types or a resize asks for meanwhile waits. When the helper
 * cannot carry this terminal (it is not installed, its copy fails the hash
 * check, the holder refuses the launch), the terminal starts the usual way
 * instead, through the same object, so the tab never notices.
 *
 * Two ways in:
 *  - launch: a new holder for a new terminal;
 *  - adopt: a holder that outlived the app (a crash, or an update), whose
 *    terminal the restored tab shows again, its scrollback first; from
 *    2.1.3-beta.17 an agent session an update kept running is taken over
 *    this way too (S16 step 5), with no launch.
 *
 * A connection that drops while the terminal runs (the holder closes one that
 * fell behind its output, section 15) is attached again from the last byte
 * seen, a few times a minute at most. A terminal that cannot be shown any more
 * reads as ended in its tab, and its holder is ended too, so no shell outlives
 * its tab, unless another connection took it over. 2.1.3-beta.34 (the
 * approved "Restart session" mockup v2): a tab's own terminal on this
 * computer whose connection kept dropping, or whose holder did not answer an
 * attach again, keeps its holder instead, its link off, until the tab's
 * Reconnect attaches it again (waitForReconnect, reconnectByHand).
 *
 * The holder keeps the last 2 MiB of output. An attach that asks for an
 * offset older than that is answered from the oldest byte it still holds
 * (`truncated`). The replay is then held until it is all in, over a dropped
 * connection too, and shown in one piece: first a line of the app's own
 * saying earlier output is not shown, then only the last of the replay that
 * the tab's scrollback keeps (TERMINAL_SCROLLBACK_LINES less a screen and that
 * line's own rows, replay-tail.ts), so that line stays within reach: 2 MiB of
 * plain text is some 28,000 lines, and a tab keeps 10,000. What the left-out
 * part changed in the terminal (the alternate screen left, the input modes) is
 * carried across the cut. Once the replay is shown, a program still running is
 * asked to redraw (probe P19): on the console built into Windows by one resize
 * at the tab's own size, which makes that console draw its whole screen again
 * with nothing moved (2.1.3-beta.13, plan section A4); elsewhere, where a
 * resize to the same size redraws nothing, by a resize one row shorter and
 * back (2.1.3-beta.12, plan section A1). That console, made one row shorter,
 * drops its top row and moves the rest up, so a shell at its prompt would
 * write its next line a row below where the tab shows the prompt. The view is
 * not cleared and the terminal not reset: shown again, the tab's terminal
 * keeps the modes its program set.
 *
 * A Windows console's output is right only at the size it was made for, and a
 * restored tab's first size can differ for a moment from the one it settles
 * at (2.1.3-beta.13, plan section A1). So a take-over
 * whose holder offers the screen reads asks the holder's size first
 * (`screen.read`), and while the program runs its replay, cut or whole, is
 * held until it is all in and the tab is at that size, or until the size
 * wait's own cap (SIZE_WAIT_MAX_MS); meanwhile the tab's size is not sent,
 * so the holder never redraws for a size the tab only passes through. At
 * that cap (the window changed size between the two runs) the tab is told
 * the holder's size with the replay, so its terminal writes the replay at
 * that size and is fitted to the tab after it; the holder hears the tab's
 * size only once the tab gives it after that fit, or FIT_WAIT_MAX_MS later
 * (2.1.3-beta.15, plan section C8 (planned for beta.14)). With no tab to tell
 * (setReplayAtHolderSizeNotice unset) the replay is shown at the tab's size,
 * as before. A whole replay is shown as it is, with no notice. A holder
 * without the screen reads and a read that fails are shown as before, with no
 * wait for the size. A program that is over waits as one still running
 * does, and its exit follows its replay (2.1.3-beta.13, plan section A4). A
 * replay after a gap shown with the tab at its holder's size, or written at
 * that size after the cap, and nothing shown before it, has its rows counted
 * with the cursor's row followed (2.1.3-beta.13, plan section A2): a
 * console's wrapped line counts the 3 rows the tab gives it, not 5, so the
 * tab is shown about as much of it as it keeps. What is shown then starts on
 * the tab's last row, where the count has the console's cursor, with the
 * notice on the row above it, and the empty rows above the notice are
 * dropped from the scrollback once they have left the screen (plan section
 * A4): the notice is the tab's first row, the first kept line its second. A
 * replay written at the holder's size into a narrower tab is kept to what
 * still leaves the notice in the tab's scrollback once the fit has rewrapped
 * it (showHeld).
 *
 * A take-over's replay was shown already, by the app that ran before, up to
 * where that app stopped, and its tab answered the terminal queries in it
 * then (a program asking the terminal where its cursor is, what it is, or its
 * colours); a query written after that app stopped had no terminal to answer
 * it, and its program's wait for one is long over. So the replay, up to the
 * attach's ring_end, loses each of them (replay-queries.ts), and neither the
 * tab nor main's colour answer answers them into a program that no longer
 * waits (2.1.3-beta.13, plan section A3). A query cut by
 * ring_end is finished by the live output after it, and answered once. A
 * launch's output and an attach again's replay were never shown, and a
 * program may still wait for those answers: they go to the tab untouched.
 */
import type { IDisposable, IEvent, IPty } from 'node-pty'
import { StringDecoder } from 'string_decoder'
import { HolderError, type HolderConnection } from './connection'
import type { PictureKey } from './picture-press'
import { LAUNCH_LIMITS, type HolderRecord, type LaunchSpec, type PictureReader, type ScreenRows } from './protocol'
import { stripSpoofableText } from '../../shared/safe-text'
import { TERMINAL_SCROLLBACK_LINES } from '../../shared/terminal-scrollback'
import { replayTail, rowsOf } from './replay-tail'
import { ReplayQueryFilter } from './replay-queries'
import { PTY_IO_FAILED_GRACE_MS, PTY_IO_FAILED_TEXT, guardPtyIo } from '../pty-input-guard'
import type { ReplayAtHolderSize } from '../../shared/replay-at-holder-size'
import { TMUX_WHEEL_EXIT_KEY } from '../../shared/tmux-wheel'
import { isPartnerPtyId } from '../../shared/multi-spawn-rule'
import type { HeldLinkState, HeldReconnectAnswer } from '../../shared/held-link'
import type { LinkRetryState } from '../../shared/link-retry'
import type { ProviderId } from '../../shared/providers/ids'
import { tryGetProvider } from '../providers'

/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): what a tab's attach again tells the driver whose tries the machine's one owner makes
 * (remote-helper/reach.ts). `overBudget`: the tab's own budget of attaches for the minute is spent (a link that comes and
 * goes), so it waits for the owner's schedule. `slowed`: the owner's quick tries are over (about 95 s), and the tab says so.
 */
export interface ConnectHooks {
  overBudget?: boolean
  slowed?: () => void
}

export interface HelperPtyDriver {
  /** Start a holder for `sid` and answer its record. Throws when the helper
   *  cannot be used for it now (nothing was started through it then).
   *  `abandoned` is true once this terminal no longer wants starting (it was
   *  ended meanwhile): then no holder may be started for it. */
  hold(sid: string, label: string, abandoned: () => boolean): Promise<HolderRecord>
  /** Open a checked connection to a holder. `hooks`: given by a terminal's attach again (see ConnectHooks), never by the end it sends over a link of its own. */
  connect(record: HolderRecord, hooks?: ConnectHooks): Promise<HolderConnection>
  /** 2.1.3-beta.42 (REACH41 PR 3): another connection took this terminal, and it waits for a press (retakeByHand): the tab stands as taken. A driver that has no such tab never gets it. */
  taken?(): void
  /** 2.1.3-beta.42 (REACH41 PR 3): the holder answered this terminal's attach (again, or a take-over's first) with not-found (its session is ending): the session is over there. */
  sessionOver?(): void
  /** 2.1.3-beta.42: a tab whose session its machine keeps: its link, once dropped, is tried again by the machine's one owner
   *  for as long as it takes, so it stays (reads Disconnected after the quick tries) instead of ending with its link. */
  readonly waitsOnOwner?: boolean
  /** The terminal the usual way: node-pty with the spawn's own arguments. `answered`: whether the far machine answered the
   *  start that failed (fallBack's), the value the tab's `back` or `gaveup` was said with, so a driver that only says why
   *  names the control that word leaves live. */
  direct(answered?: boolean): IPty
  /** True: `direct` starts no program, it only says why (a take-over of a
   *  session an update kept running, 2.1.3-beta.17), so the log says nothing
   *  is started, never that it starts the usual way. */
  startsNothing?: true
  /** True: a tab (not a run of the app's own): when it starts the usual way
   *  after all, it says so in one plain line before its program's output
   *  (notHeldLine; 2.1.3-beta.19 fix round), not only in the log. */
  notHeldNote?: true
  /** This terminal is ending; the next holder for the same session waits for it. */
  ending(sid: string, done: Promise<void>): void
  /** This terminal is attached to its tab, or no longer is. */
  attachedChanged(sid: string, attached: boolean): void
  /** 2.1.3-beta.31 fix round 1: the
   *  holder answered this terminal's `term.attach` on `conn` (a launch's, a
   *  take-over's, an attach again's): `conn` is now the connection attached
   *  to the terminal, the one its holder takes the inbox frames from (it
   *  answers any other `not-connected`). Called once per answered attach,
   *  right after attachedChanged(true); never for a connection that only
   *  sends `term.end`. */
  attachedOn?(conn: HolderConnection): void
  /** 2.1.3-beta.34: the launch on `conn` is about to be sent, with nothing
   *  else to wait for: the last moment what the launched program reads at its
   *  start may change. A launch whose program is the CLI itself (the direct
   *  start) can read its files before the holder's answer
   *  reaches the app, so what it must find switched is switched here, not in
   *  `launched`. */
  beforeLaunch?(conn: HolderConnection): void
  /** The launch beforeLaunch was called for was not taken (the holder refused
   *  it, or its answer never came): what beforeLaunch switched is put back,
   *  before the usual start runs. A launch the holder did take for a tab that
   *  is already ending or has exited calls neither this nor `launched`: the
   *  session's files go with it, and what beforeLaunch switched is left as it
   *  is. */
  launchRefused?(conn: HolderConnection): void
  /** The holder launched the program, on `conn`, and nothing typed has
   *  reached it yet (the tab's input waits for the attach that follows): what
   *  beforeLaunch switched now counts as the program's. */
  launched?(conn: HolderConnection): void
  /** What the launch on `conn` starts, its hello read, when it is not the
   *  spec's own: the same program with other arguments (2.1.3-beta.11, plan
   *  section B2: an agent session whose launch names its tool server, which
   *  then goes through its holder). Undefined: the spec's. Only for this
   *  launch: the usual way keeps the spawn's own arguments. */
  launchArgs?(conn: HolderConnection): Pick<LaunchSpec, 'argv' | 'line'> | undefined
  /** The launch on `conn` with the session's hook events through its holder
   *  from its own environment (2.1.3-beta.18, ADR-030 S12: manager.ts
   *  hookRoute): the environment it goes with (`env`, the spec's, with the hook
   *  mode's variables added) and the hook kinds its holder takes
   *  (`hookKinds`). Undefined: the spec's environment, and no `hookKinds`.
   *  Only for this launch: the usual way keeps the spawn's own environment. */
  launchHooks?(conn: HolderConnection, env: Readonly<Record<string, string>>): { env: Record<string, string>; hookKinds: readonly string[] } | undefined
  /** The app's own process id for a launch or an attach on `conn` (`appPid`,
   *  2.1.3-beta.24): a clock holder on this computer then
   *  does not end by its away clock while this process runs, so a stalled
   *  main process finds its terminals still held. Named at every attach too
   *  (a take-over after an update or a crash, the Machines page's Re-attach,
   *  an attach again), so a terminal this process did not launch is kept by
   *  it from then on. Undefined: no `appPid` (a holder on another machine,
   *  which cannot see this process, or one whose hello does not offer
   *  `app`). */
  appPid?(conn: HolderConnection): number | undefined
  /** 2.1.3-beta.25 plan phase 5 (ADR-032 R4): the launch on `conn`, with
   *  `env` as it goes, asks its holder for the session's private Wayland
   *  data-control socket (`wayland`: true), for a CLI that reads a picture
   *  from it (Codex on Linux). False or absent: the frame as before. Only
   *  true for a holder whose hello offers `wayland` and an `env` that names
   *  neither variable the holder sets (protocol.ts WAYLAND_SET_ENV_RE), so a
   *  launch is never refused for it. */
  launchWayland?(conn: HolderConnection, env: Readonly<Record<string, string>>): boolean
  /** What the holder's `term.launched` said of that socket (`wayland`, as it
   *  came: the driver reads it), for a launch that asked; never otherwise. */
  waylandLaunched?(answer: unknown): void
  /** Lane MACP41 (stage 2, helper 0.5.0): how the CLI of this launch reads a
   *  picture (`pictures` in `term.launch`), or none. Only given for a holder
   *  whose hello offers `picture`: a holder from before it refuses the field
   *  (`bad-field`), so the launch never names it there. */
  launchPictures?(conn: HolderConnection): PictureReader | undefined
  /** 2.1.3-beta.31: the launch on `conn` asks its holder to
   *  keep the session's canvas decisions (`inbox`: true). Only true for a
   *  connection that acked `inbox` (so its holder takes the field), for a
   *  session whose provider reads a hook's reply. False or absent: the frame
   *  as before. */
  launchInbox?(conn: HolderConnection): boolean
  /** 2.1.3-beta.24: a tab's terminal on this computer
   *  whose holder was gone when it went to attach again (its connection had
   *  dropped, and the holder ended meanwhile). Set: the tab is told, just
   *  before it reads the terminal as ended (heldTerminalLostNotice), so it
   *  starts again on its own. Absent: nothing more (a run of the app's own, a
   *  helper tab on another machine). 2.1.3-beta.34: set on a tab's own
   *  terminal (not a partner terminal's), its link is said to its tab
   *  (heldLinkNotice), and a connection that kept dropping, or a holder that
   *  did not answer an attach again, leaves its holder kept and its link off,
   *  for the tab's Reconnect (waitForReconnect). */
  restartsWhenLost?: true
  log(message: string): void
  /** The clock for the attach-again budget, and for the time a take-over's
   *  tab took to reach its holder's size (logged). */
  now?: () => number
  /** False: a failed input or output of the usual-way terminal (fallBack) is
   *  logged and nothing more, and the terminal is not ended PTY_IO_FAILED_GRACE_MS
   *  later. For a terminal whose owner settles it its own way and was never
   *  ended for such a failure (a run of the app's own: Insights' report ends
   *  when report.html is written or at its time limit, and an output failure
   *  alone did not stop it on node-pty). Absent or true: ended, as a tab's is. */
  endsOnIoFailure?: boolean
  /** False: a take-over does not read its holder's size before its attach,
   *  though its connections ack `screen`, and its replay is shown as it
   *  comes, at the tab's size (2.1.3-beta.21: a helper tab on another
   *  machine, whose connection acks `screen` only for its clipboard paste's
   *  placeholder read, ADR-032). Absent or true: read when acked, as before. */
  sizeFromHolder?: boolean
}

/**
 * What a driver's hold throws when nothing may start for this terminal, not
 * through a holder and not the usual way either: it was ended while it
 * waited, or a holder its session had before still runs and could not be
 * ended. The terminal then logs that nothing was started, never that it
 * starts the usual way.
 */
export class NothingStartedError extends Error {
  /** 2.1.3-beta.40 (the title bar's lost-link words): the machine ANSWERED the start with a refusal of its own (a
   *  container that is stopped, an account that is signed out there): nothing started, but the link is not lost. */
  readonly answered: boolean
  constructor(why: string, answered = false) {
    super(why)
    this.name = 'NothingStartedError'
    this.answered = answered
  }
}

/**
 * How a program still running is asked to redraw after a replay from the
 * middle of its output (redrawOnce). 'same-size': one resize at the tab's own
 * size, for the console built into Windows, which draws its whole screen
 * again on any resize (probe P19) and, at the same size, moves no row.
 * 'nudge': one row shorter and back, for node-pty's bundled ConPTY, macOS and
 * Linux, where a resize to the same size redraws nothing.
 */
export type RedrawWay = 'same-size' | 'nudge'

export interface HelperPtyOptions {
  sid: string
  label: string
  spec: LaunchSpec
  /** Set to adopt this holder instead of starting one. */
  adopt?: HolderRecord
  driver: HelperPtyDriver
  /** The redraw after a replay from the middle; 'nudge' when absent. The
   *  session-helper manager gives 'same-size' to a launch on the console
   *  built into Windows (2.1.3-beta.13, plan section A4). */
  redraw?: RedrawWay
  /** The provider whose CLI the terminal runs (an agent session, a run of
   *  the app's own, a tab through the session helper on its machine); absent
   *  for a plain terminal. The attach's flush of what was typed while it was
   *  detached asks that provider's run screen how long a lone Enter waits
   *  (heldEnterWaitMs, 2.1.3-beta.19 section 6.2). */
  provider?: ProviderId
  /** 2.1.3-beta.39 (lane CPC39): the code an exit of its program that carries none ends the terminal with, in place of 0. A one-shot
   *  step whose status gates what follows (a container config's command, run on the machine before the container is entered) must
   *  never read a missing status as a success: it gets NO_EXIT_CODE. Absent: 0, as for every other terminal. */
  exitWithoutCode?: number
}

/**
 * The one line a tab shows when the session helper could not hold it and it
 * starts the usual way (2.1.3-beta.19 fix round: a new Codex session after an
 * update said so only in the log). The reason is the log's, up to its first
 * bracket or colon (after either come paths and error text), without a full
 * stop of its own: a reason that is the helper's own sentence (its set-up
 * failed while the tab waited) would otherwise end in two. It is named only
 * when it is plain words (letters, spaces, commas, apostrophes; four words or
 * more); anything else is left to the log (2.1.3-beta.19 fix round 5).
 */
export function notHeldLine(why: string): string {
  const head = stripSpoofableText(String(why).replace(/^the helper could not hold it:\s*/, '').split(/ \(|: /)[0], 160).trim().replace(/[\s.]+$/, '')
  const reason = /^[A-Za-z][A-Za-z ,']*$/.test(head) && head.split(/\s+/).length >= 4 ? head : ''
  return `\r\n[Not held by the session helper${reason ? `: ${reason}` : ''}. This tab runs the usual way and ends when the app closes.]\r\n`
}

/** An exit code for a terminal whose holder could no longer be reached. */
export const LOST_EXIT_CODE = -1
/** 2.1.3-beta.39 (lane CPC39): the exit code of a one-shot step whose program's exit carried no status (HelperPtyOptions.exitWithoutCode). Never 0. */
export const NO_EXIT_CODE = -2
/** Input kept while the terminal is first being attached. */
const QUEUE_MAX_BYTES = 1024 * 1024
/** The frames that are a lone Enter: '\r', or the tmux leave key then '\r'. */
const LONE_ENTERS = [Buffer.from('\r', 'utf8'), Buffer.from(`${TMUX_WHEEL_EXIT_KEY}\r`, 'utf8')]
const isLoneEnter = (b: Buffer): boolean => LONE_ENTERS.some((e) => e.equals(b))
/** Attaches again after a connection dropped: at most this many in REATTACH_WINDOW_MS. */
export const REATTACH_TRIES = 3
export const REATTACH_WINDOW_MS = 60_000
/** How long an end the app sends of its own accord may take. */
const END_WAIT_MS = 3_000
/** The line a terminal shown again from the middle of its output starts
 *  with, in the shape of the app's other words in a terminal
 *  (PTY_IO_FAILED_TEXT). */
const EARLIER_OUTPUT_NOT_SHOWN = '[Earlier output of this terminal is no longer held, so it is not shown.]'
/** Before that line: the cancel character ends a sequence the old stream left
 *  half read, and the attribute reset drops a colour it left set. */
const CANCEL = '\x18'
const ATTRIBUTE_RESET = '\x1b[0m'
/** The redraw: the size one row shorter goes back to the tab's after this
 *  long (probe P19's 300 ms). */
const REDRAW_BACK_MS = 300
/** At most this many bytes at the replay's start continue a character cut in half. */
const CUT_CHARACTER_MAX = 3
/** A replay after a gap is held at most this long from the hold's start, an
 *  attach again included, then what came of it is shown and the rest follows
 *  as it comes. A fixed cap, not a wait reset by each chunk: a replay of at
 *  most 2 MiB from a holder on this computer is in well within it, and a cap
 *  bounds how long a tab can stay blank whatever pace the bytes come at. It is
 *  the one way the notice can still go out of reach: a rest that comes after
 *  the cap and is longer than the tab keeps is not trimmed. */
export const HOLD_MAX_MS = 2_000
/** A take-over's replay waits at most this long for the tab to reach the
 *  holder's size, from when that size is known; then it is written at the
 *  holder's size and the tab fitted after it, and the log
 *  says both sizes. Set from the longest
 *  wait the VM's restores saw, with margin (2.1.3-beta.13, plan sections A2
 *  and A4): counted from the spawn, 1,417 ms in A2's line and 1,334 ms in
 *  A4's, where 3 of 14 restores took over 1.3 s. 2,000 ms left too little
 *  room for a slower PC. Each restore logs how long its tab took (from the
 *  spawn), so a later line can set it again. */
export const SIZE_WAIT_MAX_MS = 3_000
/** A replay written at its holder's size waits at most this long, from when
 *  it is shown, for the tab's size, which the tab gives once it has written
 *  the replay and fitted itself; then what the size wait put off goes out at
 *  the tab's last size, and the log says so (a tab torn down meanwhile gives
 *  none). 2.1.3-beta.15, plan section C8 (planned for beta.14). */
export const FIT_WAIT_MAX_MS = 3_000

/**
 * How a tab is told that its next output is its replay at its holder's size,
 * with that size and the replay's length (shared/replay-at-holder-size.ts):
 * the PTY handlers send it on the tab's own channel, to the window its output
 * goes to (ipc/pty-handlers.ts). Answers whether the tab could be told.
 */
export type ReplayAtHolderSizeNotice = (sessionId: string, notice: ReplayAtHolderSize) => boolean
let replayAtHolderSizeNotice: ReplayAtHolderSizeNotice | undefined

/** Set once by the PTY handlers, with the app's window, for every terminal
 *  of the process. Unset (a test), a tab that did not reach its holder's
 *  size is shown its replay at its own size, as before. */
export function setReplayAtHolderSizeNotice(notice: ReplayAtHolderSizeNotice | undefined): void {
  replayAtHolderSizeNotice = notice
}

/**
 * 2.1.3-beta.24: how a tab is told that its terminal's
 * holder could not be attached again, just before the terminal's exit
 * (LOST_EXIT_CODE) reaches it: the tab then starts again on its own,
 * resuming its conversation, instead of staying ended
 * (renderer/utils/heldTerminalLost.ts). The PTY handlers send it to the
 * app's window on one channel with the terminal's id (ipc/pty-handlers.ts),
 * so the renderer hears it whether or not a view of that terminal listens.
 */
export type HeldTerminalLostNotice = (sessionId: string) => void
let heldTerminalLostNotice: HeldTerminalLostNotice | undefined

/** Set once by the PTY handlers, with the app's window. Unset (a test), a
 *  terminal whose holder is gone only ends, as before. */
export function setHeldTerminalLostNotice(notice: HeldTerminalLostNotice | undefined): void {
  heldTerminalLostNotice = notice
}

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5,
 * its tab this computer's session helper holds): a tab's own terminal on this
 * computer (restartsWhenLost, not a partner terminal) says its link to its
 * holder to its tab, so the status line draws Reconnect beside Restart, held
 * back while the link is up and the one live control once it is off:
 *  - `up`: attached to its holder (its launch's or take-over's attach, and
 *    each attach again);
 *  - `off`: its connection kept dropping, or its holder did not answer an
 *    attach again, so it waits, its holder kept, for the tab's Reconnect
 *    (waitForReconnect);
 *  - `none`: it is over: no holder any more.
 * `terminal` is this terminal's own number in this run of the app, larger for
 * a later terminal, so a tab started again never takes its earlier terminal's
 * last word for its own. The PTY handlers send it to the app's window on one
 * channel (ipc/pty-handlers.ts).
 */
export type HeldLink = HeldLinkState
export type HeldLinkNotice = (sessionId: string, link: HeldLink, terminal: number) => void
let heldLinkNotice: HeldLinkNotice | undefined

/** Set once by the PTY handlers, with the app's window. Unset (a test), the
 *  link is said to no one. */
export function setHeldLinkNotice(notice: HeldLinkNotice | undefined): void {
  heldLinkNotice = notice
}

/**
 * 2.1.3-beta.40 (lane STAT40, the approved "Title bar statuses" v1): a tab's
 * own terminal, on this computer or on another machine (not a partner
 * terminal), says to the window that it starts to attach again after a drop
 * (`retrying`), that it is attached again (`back`), and that it gave up
 * (`gaveup`: nothing attaches again on its own), so the title bar can name the
 * machine and the session that were lost. The held link's words (above) are
 * for a tab on this computer and draw the status line's Reconnect; these draw
 * nothing in the tab. Said never by a terminal that is closing, let go of or
 * over, and `gaveup` never by one the tab starts again on its own (a holder
 * that is gone): that tab says `back` once its next terminal attaches, so its
 * incident closes. A word carries the tab's id, the terminal's own number and
 * the word, nothing from the terminal. The PTY handlers send it to the app's
 * window on one channel (ipc/pty-handlers.ts).
 */
export type LinkRetryNotice = (sessionId: string, word: LinkRetryState, terminal: number) => void
let linkRetryNotice: LinkRetryNotice | undefined

/** Set once by the PTY handlers, with the app's window. Unset (a test), nothing is said. */
export function setLinkRetryNotice(notice: LinkRetryNotice | undefined): void {
  linkRetryNotice = notice
}

/** A tab's start that makes no terminal at all (a container tab's step that never ran) while a retry is still open for the
 *  tab (its earlier terminal said `retrying` or `gaveup`, and nothing after): no attach will ever close it, so it says
 *  `gaveup`, with a number of its own (larger than any terminal's before it), and the title bar reads Unreachable with
 *  Reconnect rather than Reconnecting with no button. Nothing for a partner, and nothing while no retry is open. */
export function sayRetryGaveUp(label: string): void {
  if (isPartnerPtyId(label) || !retryOpen.has(label)) return
  try { linkRetryNotice?.(label, 'gaveup', ++terminalsMade) } catch { /* the window reads the tab's next word */ }
}

/** The tabs whose last word was `retrying` or `gaveup` and have not said `back`
 *  since: the next terminal of such a tab (a Restart, or a start again of its
 *  own) closes the incident at its first attach. Newest last; the oldest go at the bound. */
const retryOpen = new Set<string>()
const RETRY_OPEN_MAX = 200

/** What a Reconnect pressed on a tab did (reconnectByHand): `started`, its
 *  terminal attaches again; `linked`, its link was not off, so nothing was
 *  needed; `gone`, it is over, ending, let go of, or not held at all. */
export type HandReconnect = HeldReconnectAnswer

/** Each terminal's own number in this run (HeldLinkNotice `terminal`). */
let terminalsMade = 0

/** A connect that failed because nothing is at the endpoint: ENOENT (no pipe
 *  or socket file) or ECONNREFUSED (a socket file nothing listens on). The
 *  stream's own message names it (connection.ts netStream). */
const ENDPOINT_GONE = /\b(?:ENOENT|ECONNREFUSED)\b/

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, its Disconnected:
 * "The session helper did not answer."): whether a connect that failed leaves
 * its holder possibly running. True for a holder that did not answer in time
 * (`timeout`: the connection, or the hello after it), one that closed or
 * garbled its hello (`no-hello`), and a stream that failed for another reason
 * than a missing endpoint (`io`: a reset, a refused open). False for proof
 * that no holder is there (the endpoint is not there) and for a holder that
 * answered and refused (`denied`, `proto-mismatch`, `hash-mismatch`), and for
 * anything that is not the connection's own failure. Only the first kind
 * leaves a tab's terminal waiting for its Reconnect; the rest are lost.
 *
 * `no-hello` is also what HolderConnection.open makes of a hello that reads
 * but names another nonce or another session (HelloError, which it wraps), so
 * something that answered at the endpoint and is provably not this terminal's
 * holder waits for the tab's Reconnect like one that closed its hello. Nothing
 * is sent to it: open() drops that stream before it writes, so no attach, no
 * term.end and no new start reach it, and Restart and close still work.
 * Endpoint names carry a random suffix (protocol.ts), so it takes a local
 * program that names the same endpoint.
 */
function holderMayStillRun(err: unknown): boolean {
  if (!(err instanceof HolderError)) return false
  if (err.code === 'timeout' || err.code === 'no-hello') return true
  return err.code === 'io' && !ENDPOINT_GONE.test(err.message)
}

/**
 * 2.1.3-beta.40 (lane STAT40, the approved "Title bar statuses" v1): whether a failed attach again was
 * ANSWERED, so that it is not a lost link. Main notes a lost link only for a connect that failed with no
 * answer from the machine (remote-helper/session.ts RemoteDriver.connect: noteLinkGivenUp, never for a final
 * answer such as "no holder runs for this tab any more"), and the Services card reads that machine as well.
 * The title bar must say the same, so the incident closes (`back`) where it would read Unreachable.
 *  - `connectAnswered`: the driver's connect threw its final answer, which flags its error `answered`.
 *  - `attachRefused`: the attach again reached a holder and the holder refused it with a code of its own
 *    (not a failure of the connection: a timeout, an io error, or no hello).
 */
const UNANSWERED_CODES: ReadonlySet<string> = new Set(['timeout', 'io', 'no-hello'])
function connectAnswered(err: unknown): boolean {
  return (err as { answered?: unknown } | null | undefined)?.answered === true
}
function attachRefused(err: unknown): boolean {
  return err instanceof HolderError && !UNANSWERED_CODES.has(err.code)
}

class Emitter<T> {
  private listeners: Array<(e: T) => void> = []
  readonly event: IEvent<T> = (listener: (e: T) => unknown): IDisposable => {
    const fn = (e: T) => { listener(e) }
    this.listeners.push(fn)
    return { dispose: () => { this.listeners = this.listeners.filter((l) => l !== fn) } }
  }
  fire(e: T): void {
    for (const l of [...this.listeners]) {
      try { l(e) } catch { /* a listener's throw is its own */ }
    }
  }
}

type AttachMode = 'launch' | 'adopt' | 'again'

/** A replay held after a gap (fromTheMiddle), or a take-over's whole replay
 *  held for the holder's size (holdWhole): its text so far, the offset it
 *  ends at (moved on by an attach again with no new gap), and the HOLD_MAX_MS
 *  timer. `due` once it is all in or that cap passed: it is shown then,
 *  unless the size wait still holds it. */
interface Hold {
  end: number
  parts: string[]
  timer: ReturnType<typeof setTimeout> | undefined
  /** From the holder's first byte: nothing was left out, so no notice and no cut. */
  whole: boolean
  due: boolean
}

/** A take-over waiting for its tab to reach the holder's size, and its cap. */
interface SizeWait {
  cols: number
  rows: number
  timer: ReturnType<typeof setTimeout>
}

export class HelperPty implements IPty {
  readonly sid: string
  readonly label: string
  /** How its program is asked to redraw after a replay from the middle. */
  readonly redrawWay: RedrawWay
  /** The provider whose CLI it runs; undefined for a plain terminal. */
  readonly provider: ProviderId | undefined
  /** The code an exit with none ends it with (HelperPtyOptions.exitWithoutCode). */
  private readonly noCodeExit: number
  handleFlowControl = false

  private readonly spec: LaunchSpec
  private readonly driver: HelperPtyDriver
  private readonly dataEmitter = new Emitter<string>()
  private readonly exitEmitter = new Emitter<{ exitCode: number; signal?: number }>()
  /** One decoder for the whole output, across attaches again, so a character
   *  split at the cut is still whole. */
  private readonly decoder = new StringDecoder('utf8')
  private record: HolderRecord | undefined
  private conn: HolderConnection | undefined
  private inner: IPty | undefined
  private childPid = 0
  private size: { cols: number; rows: number }
  private queued: Buffer[] = []
  private queuedBytes = 0
  /** The attach's flush of the queued input waits before a lone Enter, for a
   *  provider that declares that wait (flushQueued): until it goes, what is
   *  typed waits behind it. */
  private flushWait: ReturnType<typeof setTimeout> | undefined
  private sizeChanged = false
  private attached = false
  private everAttached = false
  /** A term.attach waits for its reply: its failure decides what happens. */
  private attaching = false
  private reconnecting = false
  private exited = false
  private ending = false
  /** The holder's end was sent (or tried) once already. */
  private endStarted = false
  /** Another connection took this terminal (`replaced`): it is theirs now. */
  private replaced = false
  /** Let go of for an app update (release): the holder runs on, and this
   *  object asks nothing of it again. */
  private released = false
  /** Ring offset of the next output byte, for an attach again. */
  private offset = 0
  /** Shown from the middle of its output (`truncated`): the redraw that waits
   *  for the replay's end on `conn`, and how many bytes were no longer held. */
  private redraw: { conn: HolderConnection; end: number; lost: number } | undefined
  /** The terminal detached before that replay was shown: the bytes no longer
   *  held, for the attach again, whose replay the redraw then waits for. */
  private redrawOwed: number | undefined
  /** The redraw's second half (the tab's size again), while it waits. */
  private redrawTimer: ReturnType<typeof setTimeout> | undefined
  /** Shown from the middle of its output: the replay's text, held until the
   *  offset reaches `end` (the reply's ring_end), then shown by showHeld. */
  private held: Hold | undefined
  /** A take-over whose tab is not at its holder's size yet (startSizeWait). */
  private sizeWait: SizeWait | undefined
  /** The size wait saw the tab reach its holder's size, and the tab's size
   *  has not changed since: a replay shown before anything else is then
   *  counted with the cursor's row followed (showHeld). A wait its cap ended,
   *  or none, leaves it false. */
  private atHolderSize = false
  /** The size wait's cap passed with the tab at another size and its replay
   *  still held, and a tab can be told: that replay is
   *  shown at this size, its holder's, and no size goes to the holder before
   *  it. showHeld takes it. */
  private replayAt: { cols: number; rows: number } | undefined
  /** That replay was shown and the tab told: what the size wait put off (the
   *  redraw, else the tab's size) waits for the tab's next size, which the tab
   *  gives once the replay is written and it is fitted; FIT_WAIT_MAX_MS at
   *  most (endFitWait). */
  private fitWait: ReturnType<typeof setTimeout> | undefined
  /** When this terminal was spawned, and when the tab last gave its size
   *  (the spawn's, until a resize), on the driver's clock: the log says how
   *  long a take-over's tab took to reach its holder's size. */
  private readonly bornAt: number
  private sizeAt: number
  /** The size the tab started at (the spawn's): the size wait's log line names it. */
  private readonly bornSize: { cols: number; rows: number }
  /** A program over before its attach waits for the size wait's end to end
   *  its holder (exitAfterReplay): what the wait's end runs then. */
  private afterSizeWait: (() => void) | undefined
  /** Bytes at the replay's very start that continue a character cut in half
   *  are dropped: at most this many more. */
  private cutBytes = 0
  /** A take-over's replay goes through this until the offset reaches `end`,
   *  the attach's ring_end: its terminal queries are taken out. An attach
   *  again goes on with it, to that end; after a gap of its own it first
   *  gives back what it held (flushDecoder), and a gap that starts past
   *  that end ends it. */
  private queries: { filter: ReplayQueryFilter; end: number } | undefined
  /** Some of this terminal's output was shown to the tab already. */
  private shownAny = false
  private reattachTimes: number[] = []
  /** 2.1.3-beta.34: its connection kept dropping, and it waits, its holder
   *  kept, for its tab's Reconnect (waitForReconnect). */
  private linkOff = false
  /** 2.1.3-beta.42: its link dropped past the owner's quick tries and it waits on the owner (ConnectHooks.slowed): typed input waits, capped as with the link off. */
  private ownerWait = false
  /** Its tab was told `up` or `off` (sayLink), so `none` is owed at the end. */
  private linkSaid = false
  /** Its own `retrying` was said and neither `back` nor `gaveup` has been since (sayRetry, closeRetry). */
  private retryUnanswered = false
  /** This terminal's own number in this run (HeldLinkNotice). */
  private readonly terminalNumber = ++terminalsMade
  private resolveEnded!: () => void
  /** Settles once this terminal is over and its holder ended. */
  readonly ended: Promise<void>
  private resolveAdoption!: (held: boolean) => void
  /** What `adoption` settled to, once it has (read synchronously). */
  adoptionKnown: boolean | undefined
  /**
   * Whether this terminal shows a held one: true once the take-over attached
   * (or the terminal is over, so there is nothing to type into), false when
   * it was never one or the take-over failed and a new shell started the usual
   * way. The tab's launch lines wait for it, so a failed take-over still gets
   * its folder and first-run command.
   */
  readonly adoption: Promise<boolean>

  constructor(opts: HelperPtyOptions) {
    this.sid = opts.sid
    this.label = opts.label
    this.spec = opts.spec
    this.driver = opts.driver
    this.record = opts.adopt
    this.redrawWay = opts.redraw ?? 'nudge'
    this.provider = opts.provider
    this.noCodeExit = opts.exitWithoutCode ?? 0
    this.size = { cols: opts.spec.cols, rows: opts.spec.rows }
    this.bornSize = { ...this.size }
    this.bornAt = this.now()
    this.sizeAt = this.bornAt
    this.ended = new Promise<void>((r) => { this.resolveEnded = r })
    this.adoption = new Promise<boolean>((r) => {
      this.resolveAdoption = (held) => {
        if (this.adoptionKnown !== undefined) return
        this.adoptionKnown = held
        r(held)
      }
    })
    if (!opts.adopt) this.resolveAdoption(false)
    void (opts.adopt ? this.runAdopt(opts.adopt) : this.runLaunch())
  }

  // ── IPty ───────────────────────────────────────────────────────────────────

  get pid(): number {
    if (this.inner) return this.inner.pid
    return this.childPid || this.record?.pid || 0
  }
  get cols(): number { return this.inner ? this.inner.cols : this.size.cols }
  get rows(): number { return this.inner ? this.inner.rows : this.size.rows }
  get process(): string { return this.inner ? this.inner.process : (this.spec.argv[0] ?? '') }
  get onData(): IEvent<string> { return this.dataEmitter.event }
  get onExit(): IEvent<{ exitCode: number; signal?: number }> { return this.exitEmitter.event }

  /** True while the terminal goes through a holder (not the usual way). */
  get throughHelper(): boolean { return !this.inner }
  /** The app's own terminal this tab fell back to, once it has one: what a quit reads node-pty's exit code from (node-pty-exit-call.ts). */
  get usualPty(): IPty | undefined { return this.inner }
  get isAttached(): boolean { return this.attached && !this.exited }
  /** The holder's record, once there is one. */
  get heldRecord(): HolderRecord | undefined { return this.inner ? undefined : this.record }
  /** 2.1.3-beta.42: another connection took this terminal (its tab stands as Taken, and its press attaches it to the same holder again). */
  get tookOver(): boolean { return this.replaced }
  /** This terminal's link dropped at least once (it attached again, or is waiting to). */
  get everLostLink(): boolean { return this.linkWasLost }
  private linkWasLost = false
  /** True once release() let go of the holder for an app update. */
  get isReleased(): boolean { return this.released }
  /** Whether release() would let go of the holder now (a
   *  holder that has been attached, not starting, ending, over or released);
   *  release() asks this, and so does the update dialog's count (manager.ts
   *  keptThroughUpdate), which lets go of nothing. */
  get releasable(): boolean { return !(this.inner || this.exited || this.ending || this.released || !this.record || !this.everAttached) }
  /** The folder its program was launched in, and whether it runs on node-pty's
   *  bundled ConPTY (2.1.3-beta.17, S16 step 5): what an update's record of an
   *  agent session keeps for the take-over in its restored tab. */
  get launchShape(): { cwd: string; bundled: boolean } { return { cwd: this.spec.cwd, bundled: this.spec.conpty === 'bundled' } }
  /**
   * 2.1.3-beta.14 B2: the holder's screen read, while
   * this terminal goes through a holder whose connection acked `screen` and
   * `title`; each call reads on the connection in use then (an attach
   * again's too), and rejects while there is none. Undefined on the usual way
   * (fallBack) and on a holder without screen reads or without the title
   * (2.1.3-beta.15): the composer rule then reads main's own pane, title
   * included (the title's spinner is its only busy sign while a reply
   * streams). A held agent session whose provider's composer rule reads the
   * holder's screen is read through it, asked at its first byte
   * (sessions/launch-bindings.ts).
   */
  get screenRead(): (() => Promise<ScreenRows>) | undefined {
    if (this.inner || !this.conn?.screen || !this.conn.title) return undefined
    return () => {
      const conn = this.conn
      if (this.inner || this.exited || !conn || conn.isClosed || !conn.screen || !conn.title) return Promise.reject(new Error('no connection reads its holder\'s screen now'))
      return conn.readScreen()
    }
  }

  /**
   * 2.1.3-beta.21 (ADR-032; section 15, capability `paste`): one picture into
   * the session's own `paste/` folder on its holder's machine
   * (HolderConnection.putFile), on the connection in use now, while it is
   * attached. Only a helper tab on another machine's connection acks `paste`
   * (remote-helper/session.ts), so on any other the connection refuses it
   * (`unknown-type`). Rejects `not-connected` on the usual way and while no
   * connection is attached.
   */
  putFile(name: string, bytes: Buffer): Promise<{ sha256: string; put: number; press: PictureKey }> {
    const conn = this.conn
    if (this.inner || this.exited || !this.attached || !conn || conn.isClosed) return Promise.reject(new HolderError('not-connected', 'no connection is attached to the holder now'))
    // Lane MACP41: the answer carries the one-use press of the picture's paste key, tied to THIS connection:
    // it presses only while this connection is still the tab's, attached and open (never through write()).
    return conn.putPicture(name, bytes, { current: () => this.conn === conn && this.attached && !this.exited && !this.inner && !conn.isClosed })
  }

  write(data: string | Buffer): void {
    if (this.exited) return
    if (this.inner) { this.inner.write(data); return }
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data
    if (this.attached && this.conn && !this.conn.isClosed && this.flushWait === undefined) { this.conn.sendInput(bytes); return }
    // Before the first attach the shell is not even there yet, so a runaway
    // paste is cut short. Once attached, nothing typed is dropped: a gap in
    // the input would reach the program. 2.1.3-beta.34: while its link is
    // off it waits for a Reconnect for as long as that takes, so the same
    // cap holds then, and what is typed past it is dropped.
    if ((!this.everAttached || this.linkOff || this.ownerWait) && this.queuedBytes + bytes.length > QUEUE_MAX_BYTES) return
    this.queued.push(bytes)
    this.queuedBytes += bytes.length
  }

  resize(cols: number, rows: number): void {
    if (this.inner) { this.inner.resize(cols, rows); return }
    const c = Math.max(1, Math.min(LAUNCH_LIMITS.termCells, Math.floor(cols)))
    const r = Math.max(1, Math.min(LAUNCH_LIMITS.termCells, Math.floor(rows)))
    if (!Number.isFinite(c) || !Number.isFinite(r)) return
    if (c !== this.size.cols || r !== this.size.rows) this.atHolderSize = false
    this.size = { cols: c, rows: r }
    this.sizeAt = this.now()
    // A take-over waiting for its holder's size: a size on the way there is
    // not sent, and the holder's own ends the wait.
    const w = this.sizeWait
    if (w) {
      this.sizeChanged = true
      if (c === w.cols && r === w.rows) this.endSizeWait(true)
      return
    }
    // A replay still to be shown at its holder's size: no size goes before
    // it. Once it is shown, the tab's next size is its own after the write and
    // the fit, and what the wait put off goes with it.
    if (this.replayAt) { this.sizeChanged = true; return }
    if (this.fitWait !== undefined) { this.endFitWait(true); return }
    if (this.attached && this.conn) this.sendResize()
    else this.sizeChanged = true
  }

  clear(): void { this.inner?.clear() }
  pause(): void { this.inner?.pause() }
  resume(): void { this.inner?.resume() }

  /** Ends the terminal: the holder ends the program's whole tree and exits.
   *  Once released, nothing goes to the holder: the exit is this object's
   *  alone, so the PTY manager drops it as it drops any ended terminal. */
  kill(signal?: string): void {
    if (this.inner) { this.inner.kill(signal); return }
    if (this.released) {
      if (this.exited) return
      this.conn?.close()
      this.conn = undefined
      this.finish(0)
      this.resolveEnded()
      return
    }
    if (this.ending || this.exited) return
    this.markEnding()
    // Up: ended now. Still starting, or attaching again: the step that brings
    // the holder up sees `ending` and ends it. 2.1.3-beta.34: its link off
    // (waiting for a Reconnect), no step is under way: ended now, over a
    // connection of its own (sendEnd).
    if (this.linkOff || (this.conn && !this.conn.isClosed)) void this.endHolder(null)
  }

  /**
   * 2.1.3-beta.34 (the approved "Restart session" mockup v2: "the link to the
   * session is made again; the session itself is not touched"): the status
   * line's Reconnect, pressed on this terminal's tab (manager.ts
   * reconnectTab, ipc/pty-handlers.ts). Only a terminal waiting for it (its
   * link off: waitForReconnect) attaches again, by the attach again a dropped
   * connection takes (reconnect), from the last byte seen. Its attach-again
   * budget (REATTACH_TRIES a minute) starts afresh for the press: every
   * round past it needs another press, so no loop comes of it. A holder that
   * is known gone by then (its endpoint is not there, or it refuses the
   * attach) is lost as at any attach again (heldTerminalLostNotice: the tab
   * starts again on its own); one that does not answer,
   * at the connect (holderMayStillRun) or to the attach itself (a hello but
   * no reply in time: attach()), leaves the link off again, its holder kept,
   * with Reconnect taking another press. A press never ends a holder that may
   * still run and never starts a program: only a holder known gone or
   * refusing is lost, and its tab's start again is the tab's own.
   */
  reconnectByHand(): HandReconnect {
    if (this.inner || this.exited || this.ending || this.released || this.replaced || !this.record) return 'gone'
    if (!this.linkOff) return 'linked'
    this.linkOff = false
    this.reattachTimes = []
    void this.reconnect('Reconnect was pressed')
    return 'started'
  }

  /**
   * An app update (Windows, plan section B2): let go of the holder without
   * ending it. The connection closes with no term.end (after a term.detach,
   * for one that takes hook events: B1f), so the holder's away
   * clock starts (two minutes), and the new version's start shows the
   * terminal again, as it does after a crash. An agent session's is let go
   * of the same way (2.1.3-beta.14, S16 step 4), and its restored tab in the
   * new version takes it over (2.1.3-beta.17, S16 step 5) where the manager
   * says so; else that start ends it. Only a terminal through a holder that
   * has been attached is let go of; any other (still starting, ending, over,
   * or the usual way) answers false and is left to kill() as before.
   * 2.1.3-beta.19 section 1.2: a remote tab kept until it is ended is let go of
   * the same way at every close, Restart, quit and update
   * (remote-helper/session.ts RemoteHelperPty.kill); its holder has no away clock.
   */
  release(): boolean {
    if (!this.releasable) return false
    this.released = true
    const conn = this.conn
    // A flush waiting before a lone Enter sends the rest now, as it all went
    // before that wait (2.1.3-beta.18 fix round): nothing typed is dropped.
    if (this.flushWait !== undefined && conn && !conn.isClosed) {
      this.stopFlushWait()
      const rest = this.queued
      this.queued = []
      this.queuedBytes = 0
      for (const b of rest) conn.sendInput(b)
    }
    // Cleared first, so the connection's own close finds nothing to do here.
    this.conn = undefined
    // A replay still held is shown before the holder is let go of.
    this.stopSizeWait()
    this.showHeld()
    this.setDetached()
    this.stopRedraw()
    // B1f: one that takes hook events lets go by a detach
    // (connection.ts letGo), so a later event waits in its holder for the
    // next start; any other closes as before.
    if (conn?.hooks) this.letGone = conn.letGo()
    else conn?.close()
    return true
  }

  /** B1f: set by release() for a connection that takes hook events: true once
   *  its holder let go of it, false when it did not answer. */
  letGone: Promise<boolean> | null = null

  // ── the ways in ────────────────────────────────────────────────────────────

  private async runLaunch(): Promise<void> {
    let record: HolderRecord
    try {
      record = await this.driver.hold(this.sid, this.label, () => this.ending || this.exited)
    } catch (err) {
      if (err instanceof NothingStartedError) this.fallBack(err.message, undefined, undefined, true, err)
      else this.fallBack(`the helper could not hold it: ${(err as Error).message}`, undefined, undefined, false, err)
      return
    }
    this.record = record
    let conn: HolderConnection
    try {
      conn = await this.driver.connect(record)
    } catch (err) {
      this.fallBack(`the holder could not be reached: ${(err as Error).message}`, record, undefined, false, err)
      return
    }
    this.useConnection(conn)
    if (this.ending) { void this.endHolder(null); return }
    const sent = { ...this.size }
    let start: Pick<LaunchSpec, 'argv' | 'line'> = this.spec
    try {
      start = this.driver.launchArgs?.(conn) ?? this.spec
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    let hooks: { env: Record<string, string>; hookKinds: readonly string[] } | undefined
    try {
      hooks = this.driver.launchHooks?.(conn, this.spec.env)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    const appPid = this.appPidFor(conn, 'the launch')
    const env = hooks ? hooks.env : this.spec.env
    let wayland = false
    try {
      wayland = this.driver.launchWayland?.(conn, env) === true
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    let pictures: PictureReader | undefined
    try {
      pictures = conn.picture ? this.driver.launchPictures?.(conn) : undefined
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    let inbox = false
    try {
      inbox = conn.inbox && this.driver.launchInbox?.(conn) === true
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    // 2.1.3-beta.34: what the program reads at its start is switched now,
    // with no wait between it and the launch: a direct start's CLI (#556)
    // reads its files as soon as the holder starts it.
    try {
      this.driver.beforeLaunch?.(conn)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before the launch: ${(err as Error).message}`)
    }
    try {
      const launched = await conn.request({
        t: 'term.launch',
        argv: start.argv,
        cwd: this.spec.cwd,
        env,
        cols: sent.cols,
        rows: sent.rows,
        // The Windows fields, only when the spec gives them: a launch without
        // them is the same frame as before they existed.
        ...(start.line !== undefined ? { line: start.line } : {}),
        ...(this.spec.conpty !== undefined ? { conpty: this.spec.conpty } : {}),
        // 2.1.3-beta.30 (plan C11, step L6.1): a Windows host's launch on its
        // holder's own environment, only when the spec asks for it.
        ...(this.spec.envBase !== undefined ? { envBase: this.spec.envBase } : {}),
        ...(this.spec.pathFirst !== undefined ? { pathFirst: [...this.spec.pathFirst] } : {}),
        // 2.1.3-beta.18: only for a launch whose hook events go through its
        // holder from its own environment; every other is the same frame as before.
        ...(hooks ? { hookKinds: [...hooks.hookKinds] } : {}),
        // 2.1.3-beta.24: only for a holder on this computer that takes it.
        ...(appPid !== undefined ? { appPid } : {}),
        // 2.1.3-beta.25 plan phase 5: only for a launch that asks for the
        // data-control socket, to a holder that takes it.
        ...(wayland ? { wayland: true } : {}),
        // Lane MACP41: only for a launch whose CLI reads a picture, to a holder that offers `picture`.
        ...(pictures !== undefined ? { pictures } : {}),
        // 2.1.3-beta.31: only for a launch that asks its
        // holder to keep the session's canvas decisions, on a connection that
        // acked `inbox`.
        ...(inbox ? { inbox: true } : {}),
      })
      if (typeof launched.pid === 'number') this.childPid = launched.pid
      if (wayland) {
        try {
          this.driver.waylandLaunched?.(launched.wayland)
        } catch (err) {
          this.driver.log(`[session-helper] ${this.sid}: after the launch: ${(err as Error).message}`)
        }
      }
    } catch (err) {
      // The usual start that follows reads the files as the spawn wrote them.
      try {
        this.driver.launchRefused?.(conn)
      } catch (undoErr) {
        this.driver.log(`[session-helper] ${this.sid}: after the refused launch: ${(undoErr as Error).message}`)
      }
      // A holder that refused the launch with a code of its own answered on a live connection (attachRefused): no lost link.
      this.fallBack(`the holder refused the launch: ${(err as Error).message}`, record, conn, false, err, attachRefused(err))
      return
    }
    // A kill meanwhile sent the end already.
    if (this.ending || this.exited) return
    // Before the attach, which sends what the tab typed (its launch line).
    try {
      this.driver.launched?.(conn)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: after the launch: ${(err as Error).message}`)
    }
    // A resize while the launch was on its way is sent once attached.
    this.sizeChanged = this.size.cols !== sent.cols || this.size.rows !== sent.rows
    await this.attach(conn, 0, 'launch')
  }

  private async runAdopt(record: HolderRecord): Promise<void> {
    let conn: HolderConnection
    try {
      conn = await this.driver.connect(record)
    } catch (err) {
      this.fallBack(`the held terminal could not be reached: ${(err as Error).message}`, undefined, undefined, false, err)
      return
    }
    this.useConnection(conn)
    if (this.ending) { void this.endHolder(null); return }
    // The holder's size, before the attach, so its replay can wait for the
    // tab to be at it. A kill meanwhile sent the end already.
    const holder = await this.holderSizeOf(conn)
    if (this.ending || this.exited) return
    if (holder) this.startSizeWait(holder)
    // Typed before the terminal came back: meant for a new shell, not this one.
    this.queued = []
    this.queuedBytes = 0
    this.sizeChanged = true
    await this.attach(conn, 0, 'adopt')
  }

  /** The holder's size, by `screen.read` on `conn`. None when the holder
   *  offers no screen reads or the read fails: the replay is then shown as it
   *  comes, at the tab's size, as before; so is a driver's that reads none
   *  (sizeFromHolder false). */
  private async holderSizeOf(conn: HolderConnection): Promise<{ cols: number; rows: number } | undefined> {
    if (!conn.screen || this.driver.sizeFromHolder === false) return undefined
    try {
      const { cols, rows } = await conn.readScreen()
      return { cols, rows }
    } catch (err) {
      // Ended meanwhile (its connection closed under the read): nothing to say.
      if (!this.ending && !this.exited) this.driver.log(`[session-helper] ${this.sid}: its holder's size could not be read (${stripSpoofableText((err as Error).message, 120)}), so its replay is shown at the tab's size`)
      return undefined
    }
  }

  /** The take-over waits for its tab to reach the holder's size, at most
   *  SIZE_WAIT_MAX_MS: none when the tab is at it already. */
  private startSizeWait(holder: { cols: number; rows: number }): void {
    const timer = setTimeout(() => this.endSizeWait(false), SIZE_WAIT_MAX_MS)
    this.sizeWait = { ...holder, timer }
    if (this.size.cols === holder.cols && this.size.rows === holder.rows) this.endSizeWait(true)
  }

  /**
   * The size wait ends: the tab reached the holder's size (`reached`), or the
   * cap passed. One log line either way, naming the tab and the size it
   * started at. At the cap, a replay still held is shown at the holder's
   * size, with the tab told, when a tab can be told (replayAt);
   * else at the tab's size, as before. A held replay that
   * is all in is shown now, then what the wait put off goes out: the redraw
   * after a gap, else the tab's size; for a replay shown at the holder's
   * size, or still to be, it goes once the tab gives its size after the fit
   * (endFitWait), or, for one still to be that turns out to have nothing to
   * show, when it comes due (showHeld); for a program that is over, nothing,
   * and its end follows (exitAfterReplay).
   */
  private endSizeWait(reached: boolean): void {
    const w = this.sizeWait
    if (!w) return
    this.stopSizeWait()
    const { cols, rows } = this.size
    const born = this.bornSize
    this.atHolderSize = reached
    if (!reached && this.held && replayAtHolderSizeNotice) this.replayAt = { cols: w.cols, rows: w.rows }
    this.driver.log(reached
      ? `[session-helper] ${this.sid} (tab ${this.label}): the tab is at its holder's size ${cols}x${rows}, ${Math.max(0, this.sizeAt - this.bornAt)} ms after it started at ${born.cols}x${born.rows}`
      : `[session-helper] ${this.sid} (tab ${this.label}): the tab did not reach its holder's size ${w.cols}x${w.rows} within ${SIZE_WAIT_MAX_MS} ms (it is ${cols}x${rows}, and started at ${born.cols}x${born.rows}), so its replay is ${this.replayAt ? "written at the holder's size, then the tab is fitted to its own" : "shown at the tab's size"}`)
    if (this.held?.due) this.showHeld()
    const after = this.afterSizeWait
    this.afterSizeWait = undefined
    if (after) { after(); return }
    const conn = this.conn
    if (!conn || !this.attached || this.ending || this.exited) return
    if (this.replayAt || this.fitWait !== undefined) return
    if (this.redraw) this.redrawOnce(conn)
    else if (this.sizeChanged) this.sendResize()
  }

  /**
   * The tab gave its size after its replay at the holder's size (`given`),
   * or FIT_WAIT_MAX_MS passed: what the size wait put off goes out now, at
   * the tab's size: the redraw after a gap, else that size. A terminal no
   * longer attached sends it on its attach again (sizeChanged).
   */
  private endFitWait(given: boolean): void {
    if (this.fitWait === undefined) return
    clearTimeout(this.fitWait)
    this.fitWait = undefined
    const conn = this.conn
    if (!conn || !this.attached || this.ending || this.exited || this.replaced) { this.sizeChanged = true; return }
    if (!given) this.driver.log(`[session-helper] ${this.sid} (tab ${this.label}): the tab gave no size within ${FIT_WAIT_MAX_MS} ms of its replay at its holder's size, so its last size ${this.size.cols}x${this.size.rows} is used`)
    if (this.redraw) this.redrawOnce(conn)
    else this.sendResize()
  }

  /** No fit wait from here on: the tab's next size goes out as usual, and an
   *  attach again sends it. */
  private stopFitWait(): void {
    if (this.fitWait === undefined) return
    clearTimeout(this.fitWait)
    this.fitWait = undefined
    this.sizeChanged = true
  }

  /** No size wait from here on, and nothing it put off is sent from it. */
  private stopSizeWait(): void {
    if (!this.sizeWait) return
    clearTimeout(this.sizeWait.timer)
    this.sizeWait = undefined
  }

  /** The driver's `appPid` for `conn`, read before `what` is sent; a driver
   *  that throws names none (logged). */
  private appPidFor(conn: HolderConnection, what: string): number | undefined {
    try {
      return this.driver.appPid?.(conn)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: before ${what}: ${(err as Error).message}`)
      return undefined
    }
  }

  private async attach(conn: HolderConnection, from: number, mode: AttachMode): Promise<void> {
    this.attaching = true
    // 2.1.3-beta.24: every attach names
    // this process to a holder on this computer that takes it, so a terminal
    // this process took over is kept through its stall as one it launched is.
    const appPid = this.appPidFor(conn, 'the attach')
    let reply: Record<string, unknown>
    try {
      reply = await conn.request({ t: 'term.attach', from, ...(appPid !== undefined ? { appPid } : {}) }, (m) => {
        // Before the replay that follows the reply: the offset starts where
        // the holder starts, and a cut (the ring no longer holds `from`) ends
        // a character split there. With no new gap, a cut character still
        // waiting for its bytes (cutBytes) still has them dropped, and a
        // replay still held from before the drop goes on being held, to this
        // reply's end.
        const start = typeof m.from === 'number' ? m.from : from
        const gap = m.truncated === true || start > from
        if (start !== from || gap) this.flushDecoder()
        this.offset = start
        // A take-over's replay loses its queries, to this reply's ring_end; a
        // gap that starts past that end ends the filter.
        if (mode === 'adopt') this.startQueries(m)
        else if (this.queries && start >= this.queries.end) this.endQueries()
        // A program that is over waits for the size as one still running
        // does (its exit follows its replay, exitAfterReplay), so its replay
        // too is shown at the size its output was made for.
        if (gap) {
          this.fromTheMiddle(conn, Math.max(0, start - from), m)
          return
        }
        if (this.held) this.holdOn(m)
        else if (this.sizeWait) this.holdWhole(m)
        if (this.redrawOwed !== undefined) this.redrawStillOwed(conn, m)
      })
    } catch (err) {
      this.attaching = false
      const why = (err as Error).message
      if (this.exited || this.released) return
      if (this.ending) { if (!this.endStarted) void this.endHolder(null); return }
      // 2.1.3-beta.42 (REACH41 PR 3): a tab whose machine keeps its session (waitsOnOwner) whose take-over attach got no answer
      // (its connection dropped, or no reply came) is not told anything is over and its session is not ended: the connection is let
      // go of and the attach goes back to the machine's owner of the tries (reconnect), to the same holder record.
      if (mode === 'adopt' && this.driver.waitsOnOwner === true && !attachRefused(err)) {
        this.conn = undefined
        conn.close()
        void this.reconnect(`the held terminal could not be attached: ${why}`)
        return
      }
      // The holder's refusal of the take-over's attach (its session ended, a code of its own) is an answer: no lost link
      // (attachRefused); a dropped connection or no reply is not one, so a retry still open for the tab says gaveup.
      // 2.1.3-beta.42 (REACH41 PR 3): for a tab whose machine keeps its session, a not-found answer (the session is ending) proves it
      // is over, as at an attach again: the driver is told before its note is asked for, so the tab stands Ended and its press starts nothing.
      if (mode === 'adopt') {
        if (this.driver.waitsOnOwner === true && err instanceof HolderError && err.code === 'not-found') this.driver.sessionOver?.()
        this.fallBack(`the held terminal could not be attached: ${why}`, undefined, conn, false, err, attachRefused(err))
        return
      }
      // The connection dropped under the attach: tried again (within the budget).
      if (conn.isClosed && !this.replaced) { void this.reconnect('the connection closed while it attached'); return }
      // 2.1.3-beta.34 (recheck RSr4): an attach again whose holder said hello
      // but sent no reply to the attach in time. The request's own `timeout`
      // leaves its connection open (an error reply from the holder has its own
      // code and is refused below), and a holder that did not answer is not a
      // holder known gone (holderMayStillRun), so a tab's own terminal keeps it,
      // its link off, for the tab's Reconnect: no lost notice, no term.end, no
      // new start. The connection is let go of first, with this.conn cleared
      // before it closes, so the close handler (it acts only on the terminal's
      // own connection) starts no attach again behind the wait. A partner
      // terminal and a run's keep the old way, below.
      if (mode === 'again' && this.handReconnects && err instanceof HolderError && err.code === 'timeout') {
        this.conn = undefined
        conn.close()
        this.waitForReconnect(`the terminal could not be attached again: ${why}`)
        return
      }
      // 2.1.3-beta.42: a tab whose machine keeps its session, whose holder said hello and sent no reply in time, is not told it is
      // gone: the connection is let go of and the attach is tried again (the budget of attaches for the minute hands it to the
      // machine's owner of the tries when it comes and goes).
      if (mode === 'again' && this.driver.waitsOnOwner === true && err instanceof HolderError && err.code === 'timeout') {
        this.conn = undefined
        conn.close()
        void this.reconnect(`the terminal could not be attached again: ${why}`)
        return
      }
      // An attach again its holder refused (it is ending by its away clock): lost, as a holder gone is.
      // 2.1.3-beta.42 (REACH41 PR 3): for a tab whose machine keeps its session, a not-found answer (the session is ending) is a proof
      // that it is over, as a holder that is not there is: the driver is told, so the tab stands Ended and its press starts nothing.
      if (mode === 'again') {
        if (this.driver.waitsOnOwner === true && err instanceof HolderError && err.code === 'not-found') this.driver.sessionOver?.()
        this.lost(`the terminal could not be attached again: ${why}`, attachRefused(err))
        return
      }
      // A launch whose first attach failed on a live connection ends with no attach, as a start that starts nothing does: a retry
      // still open for the tab (an earlier terminal said `retrying` or `gaveup`, and this restart's launch went through) would
      // stay open with no button. The holder's refusal says `back` (the machine answered), no reply or a dropped link `gaveup`.
      this.endOpenRetry(attachRefused(err))
      this.giveUp(`the terminal could not be attached: ${why}`)
      return
    }
    this.attaching = false
    if (this.exited) return
    if (this.released) { conn.close(); return }
    if (this.ending) { if (!this.endStarted) void this.endHolder(null); return }
    if (conn.isClosed) {
      // It closed right after its reply: what the close found waiting is decided here.
      if (this.replaced) {
        // Nothing attaches it on its own: a retry still open for the tab (this terminal's own, or the one an earlier terminal
        // of the tab opened, which closeRetry does not know) says gaveup, here, before the terminal ends. Nothing is said
        // while no retry is open for the tab.
        this.endOpenRetry(false)
        this.takenAway()
      } else void this.reconnect('the connection closed')
      return
    }
    this.attached = true
    this.everAttached = true
    this.resolveAdoption(true)
    this.driver.attachedChanged(this.sid, true)
    this.sayLink('up')
    this.sayRetry('back')
    // 2.1.3-beta.31 fix round 1: only now is `conn` the one its holder takes
    // the inbox frames from.
    try {
      this.driver.attachedOn?.(conn)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: after the attach: ${(err as Error).message}`)
    }
    if (reply.running === false) {
      // Over before this attach: the replay follows the reply, then nothing.
      const end = typeof reply.ring_end === 'number' ? reply.ring_end : this.offset
      const code = typeof reply.code === 'number' ? reply.code : this.noCodeExit
      this.exitAfterReplay(conn, end, code)
      return
    }
    // After a gap the redraw ends at the tab's size, so this one is not sent
    // as well; while the size wait is on, the wait's end sends it, and while
    // a replay still waits to be shown at its holder's size, the tab's size
    // after it does.
    if (this.sizeChanged && !this.redraw && !this.sizeWait && !this.replayAt && this.fitWait === undefined) this.sendResize()
    this.flushQueued(conn)
    // The replay may have been shown already, before this attach was settled.
    // One held to its end that nothing else shows now (it is empty, and no
    // redraw or size wait follows) goes here.
    if (this.held?.due && !this.sizeWait) this.showHeld()
    this.redrawOnce(conn)
  }

  /**
   * What was typed while the terminal was not attached, on `conn`, in the
   * order typed (2.1.3-beta.18 fix round). For a provider whose run screen
   * declares a wait (heldEnterWaitMs: Claude Code's and Codex's,
   * 2.1.3-beta.19 section 6.2), a frame that is a lone Enter ('\r', or the
   * tmux leave key then '\r') goes that long after the frame before it, and
   * what is typed meanwhile waits behind it (write), so the order holds. The
   * holder writes frames that come back to back into one read of the
   * program, and Claude Code (2.1.332, measured) takes a control character
   * as a key only in a read shorter than 64 characters: an image request and
   * its Enter typed during a link drop were typed and not sent once the link
   * was back. Codex never submits a text and its Enter that arrive as one
   * write (PB3, composer-submit.ts). A lone Enter first in line goes at
   * once, and frames with no lone Enter among them go at once, as they
   * always did; so does everything for a plain terminal and for a provider
   * that declares no wait. A drop during
   * the wait leaves the rest queued for the attach again, the Enter first
   * (setDetached); an update's let-go sends it at once (release).
   */
  private flushQueued(conn: HolderConnection): void {
    // The provider is asked only when a lone Enter waits behind a frame.
    const waitMs = this.queued.some((b, k) => k > 0 && isLoneEnter(b)) ? this.enterWaitMs() : 0
    const queued = this.queued
    this.queued = []
    this.queuedBytes = 0
    let i = 0
    for (; i < queued.length; i++) {
      if (conn.isClosed || (waitMs > 0 && i > 0 && isLoneEnter(queued[i]))) break
      conn.sendInput(queued[i])
    }
    if (i === queued.length) return
    // Anything queued while these were sent was handed to `conn` before them
    // (a close in the middle carries its unsent input to the next connection).
    this.queued = [...this.queued, ...queued.slice(i)]
    this.queuedBytes = this.queued.reduce((n, b) => n + b.length, 0)
    if (conn.isClosed) return
    this.flushWait = setTimeout(() => {
      this.flushWait = undefined
      if (this.exited || this.released || this.inner || this.conn !== conn || !this.attached || conn.isClosed) return
      this.flushQueued(conn)
    }, waitMs)
  }

  /** How long a queued lone Enter waits at the attach: what the run's
   *  provider's run screen declares (heldEnterWaitMs), read from the
   *  registered provider when the flush needs it; 0 (no wait) for a plain
   *  terminal, a provider not registered, one that declares none or no
   *  positive number, and a lookup that throws: the flush goes on either way. */
  private enterWaitMs(): number {
    if (!this.provider) return 0
    let ms: unknown
    try {
      ms = tryGetProvider(this.provider)?.runScreen?.heldEnterWaitMs
    } catch {
      return 0
    }
    return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0
  }

  /** No flush waits before a lone Enter from here on: what it held stays queued. */
  private stopFlushWait(): void {
    if (this.flushWait === undefined) return
    clearTimeout(this.flushWait)
    this.flushWait = undefined
  }

  /**
   * The holder no longer held the start this attach asked for, so the replay
   * starts `lost` bytes later. Nothing of it is shown yet: its text is held
   * until the offset reaches the reply's ring_end, then shown in one piece
   * (showHeld): the cancel character, the attribute reset, one line saying
   * earlier output is not shown, then only the last of the replay that the
   * tab keeps, so that line is not pushed out of the scrollback by the
   * replay after it. A connection that closes in the middle of a hold (the
   * holder closes one that fell behind) leaves it held: the attach again goes
   * on from the last byte seen and, with no new gap, holds its replay too, to
   * that reply's ring_end (holdOn); with a new gap of its own the old hold is
   * shown first and a new one starts. A hold ends at the replay's end, when
   * the connection is replaced, when the terminal ends, starts the usual way
   * or is let go of for an update, or HOLD_MAX_MS after it started; whichever
   * way, what was held is shown, the same way, once. A take-over still
   * waiting for its tab to reach the holder's size (startSizeWait) keeps a
   * hold that is all in, or past HOLD_MAX_MS, until that wait ends, and sends
   * no size meanwhile. Bytes at the replay's very start that continue a
   * character cut in half are still dropped before decoding. Typed input goes
   * out during a hold as at any time, and so do resizes outside that wait. A
   * program still running is asked to redraw once the replay is shown
   * (redrawOnce), after the held text. Nothing clears the view or resets the
   * terminal, and no mode is set but those the left-out part of the replay
   * set: on an attach again the tab's terminal still has the modes its
   * program set, and a reset would throw them away.
   */
  private fromTheMiddle(conn: HolderConnection, lost: number, reply: Record<string, unknown>): void {
    // A replay still held from before this gap goes first, with its own notice.
    this.showHeld()
    // A redraw still owed for an earlier gap: one redraw, and the log counts both.
    const all = lost + (this.redrawOwed ?? 0)
    this.redrawOwed = undefined
    this.cutBytes = CUT_CHARACTER_MAX
    // An empty replay needs nothing more here: what follows the attach shows
    // it at once (redrawOnce for a program still running, exitAfterReplay for
    // one that is over), or the size wait's end does.
    this.held = this.newHold(reply, false)
    this.awaitReplayEnd(conn, all, reply)
  }

  /** A take-over's whole replay (no gap), held while the tab is not at its
   *  holder's size: shown as it is once it is all in and the tab is at that
   *  size, or at either cap, with no notice. */
  private holdWhole(reply: Record<string, unknown>): void {
    this.held = this.newHold(reply, true)
  }

  /** A hold of the replay that follows `reply`, to its ring_end, with its
   *  HOLD_MAX_MS cap: due at once when that replay is empty. */
  private newHold(reply: Record<string, unknown>, whole: boolean): Hold {
    const start = this.offset
    const end = typeof reply.ring_end === 'number' && reply.ring_end >= start ? reply.ring_end : start
    const held: Hold = { end, parts: [], timer: undefined, whole, due: end <= start }
    held.timer = setTimeout(() => {
      // All in already and held only for the holder's size: that wait's cap governs.
      if (this.held !== held || held.due) return
      held.due = true
      this.driver.log(`[session-helper] ${this.sid}: its replay did not end within ${HOLD_MAX_MS} ms, so what came of it is shown ${this.sizeWait ? "once the tab is at its holder's size" : 'now'}`)
      if (!this.sizeWait) this.showHeld()
    }, HOLD_MAX_MS)
    return held
  }

  /** An attach again with no new gap while a replay is held: the hold goes on,
   *  to this reply's ring_end. An empty replay is shown by what follows the
   *  attach, as in fromTheMiddle. */
  private holdOn(reply: Record<string, unknown>): void {
    const held = this.held
    if (!held) return
    held.end = typeof reply.ring_end === 'number' && reply.ring_end >= this.offset ? reply.ring_end : this.offset
    if (held.end <= this.offset) held.due = true
  }

  /**
   * The end of a hold (fromTheMiddle), whichever way it ends, in one piece:
   * the cancel character (it ends a sequence the old stream left half read),
   * the alternate screen left whenever the left-out part switched it (so the
   * notice is on the normal screen), the attribute reset (it drops a colour
   * the old stream left set; after the leave, which can restore the colours
   * saved when a program entered that screen), the notice on a line of its
   * own (after output already shown, from the start of the next one), the
   * input modes the left-out part set
   * or reset, then the last of the held text that the tab keeps:
   * TERMINAL_SCROLLBACK_LINES less a screen's rows and the notice's own, at
   * least a screen, so the notice stays in the scrollback through the redraw
   * and a screen more of output (replay-tail.ts says how rows are counted and
   * where the cut can land). Held text that is the start of live output (a
   * frame that carries the replay's end and more) is part of the piece. A tab
   * the size wait saw reach its holder's size, still at it and shown nothing
   * yet, has the held text's rows counted with the cursor's row followed
   * (2.1.3-beta.13, plan section A2), and so has one shown nothing yet whose
   * terminal takes the holder's size for this piece after the size wait's cap
   * (replayAt: counted at that size, the budget then kept
   * to what a narrower tab keeps after its fit); what is shown then starts
   * on the tab's last row, with the notice on the row above it, and the
   * scrollback is cleared where the empty rows above the notice have just
   * left the screen (plan section A4; replay-tail.ts, `clear`). A tab too
   * short for the notice and a row under it gets the notice from the start of
   * a row, what is shown moved to the last row, and the rows less one off the
   * budget.
   */
  private showHeld(): void {
    const held = this.held
    if (!held) return
    this.held = undefined
    clearTimeout(held.timer)
    const text = held.parts.join('')
    // The size wait's cap passed with the tab at another size: shown at the
    // holder's size, which the tab's terminal takes for it.
    const at = this.replayAt
    this.replayAt = undefined
    // A whole replay left nothing out: shown as it is.
    if (held.whole) {
      if (text) this.showReplay(text, at)
      // Nothing to write at the holder's size, so the tab is told nothing and
      // no fit follows: the size the wait put off goes now, as at the cap.
      else if (at && this.sizeChanged && this.conn && this.attached && !this.ending && !this.exited && !this.replaced && !this.released) {
        this.driver.log(`[session-helper] ${this.sid} (tab ${this.label}): its replay had nothing to show, so nothing was written at its holder's size and the tab's size ${this.size.cols}x${this.size.rows} goes to the holder now`)
        this.sendResize()
      }
      return
    }
    const tab = this.size
    const { cols, rows } = at ?? tab
    // At the size its holder's output was made for, and shown nothing yet: the
    // cursor's row is followed, so a console's wrapped line counts the rows
    // the tab gives it. The count has the console's cursor on the last row
    // wherever it can cut, so what is shown starts there: a console's jump to
    // the row above then lands where it did in the console, not on the
    // notice's row or an empty one.
    const exact = (at !== undefined || this.atHolderSize) && !this.shownAny
    const noticeRows = rowsOf(EARLIER_OUTPUT_NOT_SHOWN, cols)
    // The notice on the row above that start, so no row lies between them.
    // The `gap` empty rows above the notice leave the screen first, and once
    // they have (`clear`) the scrollback holds only them: a clear there drops
    // them and leaves the notice the tab's first row. Only when nothing was
    // shown, so the scrollback holds nothing else.
    const above = exact && noticeRows < rows
    const gap = rows - 1 - noticeRows
    // A tab too short for that: the notice from a row's start, then what is
    // shown on the last row, with the rows less one off the budget for the
    // empty rows between them.
    let budget = Math.max(rows, TERMINAL_SCROLLBACK_LINES - rows - noticeRows - (exact && !above ? rows - 1 : 0))
    // Written at the holder's size, then fitted to the tab's: the notice must
    // still be in the tab's scrollback after that fit, through a screen of
    // redraw and a screen more. A narrower tab rewraps each row into up to
    // `grow` rows (a wide character that does not fit a row's end leaves that
    // column empty), so it keeps fewer of the replay's rows.
    if (at) {
      const grow = tab.cols < cols ? Math.ceil(cols / Math.max(1, tab.cols - 1)) : 1
      budget = Math.min(budget, Math.max(rows, Math.floor((TERMINAL_SCROLLBACK_LINES - tab.rows - rowsOf(EARLIER_OUTPUT_NOT_SHOWN, tab.cols)) / grow)))
    }
    const { from, left, part, before, after, clear } = replayTail(text, cols, budget, exact ? rows : undefined, above ? gap : undefined)
    if (from > 0) this.driver.log(`[session-helper] ${this.sid}: the oldest ${left} lines of its replay${part ? ', and the start of the line after them,' : ''} are not shown either, so the line saying so stays within the ${TERMINAL_SCROLLBACK_LINES} lines the tab keeps (rows counted at ${cols}x${rows}${exact ? ", the cursor's row followed" : ''})`)
    const shown = from > 0 ? text.slice(from) : text
    if (above) {
      const body = clear === undefined ? shown : `${shown.slice(0, clear - from)}\x1b[3J${shown.slice(clear - from)}`
      this.showReplay(`${CANCEL}${before}${ATTRIBUTE_RESET}\x1b[${rows - noticeRows};1H${EARLIER_OUTPUT_NOT_SHOWN}\r\n${after}${body}`, at)
      return
    }
    this.showReplay(`${CANCEL}${before}${ATTRIBUTE_RESET}${this.shownAny ? '\r\n' : ''}${EARLIER_OUTPUT_NOT_SHOWN}\r\n${exact ? `\x1b[${rows};1H` : ''}${after}${shown}`, at)
  }

  /**
   * What showHeld shows. At its holder's size (`at`): the tab is told that
   * size and this text's length first, so it writes this text, its next
   * output, at that size and is fitted after it; while
   * the terminal goes on, what the size wait put off then waits for the tab's
   * size (fitWait). A tab that could not be told is shown it as it comes.
   */
  private showReplay(text: string, at: { cols: number; rows: number } | undefined): void {
    if (at) {
      let told = false
      try { told = replayAtHolderSizeNotice?.(this.label, { cols: at.cols, rows: at.rows, length: text.length }) === true } catch { /* no window: shown as it comes */ }
      if (told && this.conn && this.attached && !this.ending && !this.exited && !this.replaced && !this.released) {
        clearTimeout(this.fitWait)
        this.fitWait = setTimeout(() => this.endFitWait(false), FIT_WAIT_MAX_MS)
      }
    }
    this.show(text)
  }

  /**
   * An attach again with no new gap, after the terminal detached before the
   * replay of a gap was shown (a connection that fell behind is closed in the
   * middle of one too): the redraw now waits for this replay's end, as the
   * replay still held does (holdOn), so the redraw goes after it.
   */
  private redrawStillOwed(conn: HolderConnection, reply: Record<string, unknown>): void {
    const lost = this.redrawOwed ?? 0
    this.redrawOwed = undefined
    this.awaitReplayEnd(conn, lost, reply)
  }

  /** The redraw waits for the end of the replay that follows `reply`; none for a program that is over. */
  private awaitReplayEnd(conn: HolderConnection, lost: number, reply: Record<string, unknown>): void {
    if (reply.running === false) {
      this.driver.log(`[session-helper] ${this.sid}: ${lost} bytes of earlier output are no longer held, so they are not shown; its program is over, so no redraw is asked for`)
      return
    }
    const start = this.offset
    const end = typeof reply.ring_end === 'number' && reply.ring_end >= start ? reply.ring_end : start
    this.redraw = { conn, end, lost }
  }

  /**
   * Once the replay after a gap is shown and the program still runs, the
   * program is asked to redraw (`redrawWay`). 'same-size': one resize at the
   * tab's size. Probe P19: on the console built into Windows that is enough,
   * at every state measured, for that console draws its whole screen again on
   * any resize; and at the same size it moves no row, so a shell at its
   * prompt still writes on the prompt's row (2.1.3-beta.13, plan section A4).
   * 'nudge': one resize one row shorter than the tab (one taller for a tab
   * one row high), then, REDRAW_BACK_MS later, one at the tab's size as it is
   * then, for a terminal where a resize to its own size redraws nothing. To
   * the holder only: no pane is resized, and a resize the tab asks for
   * meanwhile goes out as usual.
   */
  private redrawOnce(conn: HolderConnection): void {
    const r = this.redraw
    if (!r || r.conn !== conn || this.conn !== conn || !this.attached || this.ending || this.exited || this.offset < r.end) return
    // Not while the tab is on its way to the holder's size: the wait's end
    // runs this.
    if (this.sizeWait) return
    // The held replay ends where this redraw waits, so it is shown already;
    // were it not, it goes first all the same.
    this.showHeld()
    // Shown at its holder's size: the tab's size after its fit runs this
    // (endFitWait).
    if (this.fitWait !== undefined) return
    this.redraw = undefined
    this.redrawOwed = undefined
    const { cols, rows } = this.size
    this.driver.log(`[session-helper] ${this.sid}: ${r.lost} bytes of earlier output are no longer held, so they are not shown; asked its program to redraw`)
    if (this.redrawWay === 'same-size') {
      // As sendResize, but a connection that closes with this frame unread
      // leaves the holder's size unknown, so the attach again sends the tab's.
      this.sizeChanged = false
      conn.request({ t: 'term.resize', cols, rows }).catch(() => { if (conn.isClosed) this.sizeChanged = true })
      return
    }
    // The holder's size differs from the tab's until the second half: an
    // attach again before it sends the tab's.
    this.sizeChanged = true
    conn.request({ t: 'term.resize', cols, rows: rows > 1 ? rows - 1 : rows + 1 }).catch(() => { /* gone or refused: the second half still sends the tab's size */ })
    this.redrawTimer = setTimeout(() => {
      this.redrawTimer = undefined
      if (this.conn !== conn || conn.isClosed || !this.attached || this.ending || this.exited || this.replaced) return
      // As sendResize, but a connection that closes with this frame unread
      // leaves the holder at the shorter size, so the attach again sends the
      // tab's (the request fails before the close attaches again).
      this.sizeChanged = false
      conn.request({ t: 'term.resize', cols: this.size.cols, rows: this.size.rows }).catch(() => { if (conn.isClosed) this.sizeChanged = true })
    }, REDRAW_BACK_MS)
  }

  /** No redraw goes out now: one still waiting for its replay's end is owed
   *  to the attach again (setDetached), or dropped (stopRedraw). */
  private pauseRedraw(): void {
    this.redraw = undefined
    if (this.redrawTimer !== undefined) clearTimeout(this.redrawTimer)
    this.redrawTimer = undefined
  }

  /** The terminal ended, was let go of or was replaced: no redraw is sent after this. */
  private stopRedraw(): void {
    this.redrawOwed = undefined
    this.pauseRedraw()
  }

  // ── the connection ─────────────────────────────────────────────────────────

  private useConnection(conn: HolderConnection): void {
    this.conn = conn
    conn.on('output', (bytes: Buffer) => {
      if (this.conn !== conn || this.exited) return
      const at = this.offset
      this.offset += bytes.length
      // A take-over's replay, to its ring_end, goes through the query filter;
      // the live output after it does not.
      const q = this.queries
      const cut = q ? Math.max(0, Math.min(bytes.length, q.end - at)) : 0
      let text = q && cut > 0 ? q.filter.write(this.decode(bytes.subarray(0, cut))) : ''
      if (q && this.offset >= q.end) text += this.endQueries()
      text += this.decode(cut > 0 ? bytes.subarray(cut) : bytes)
      const held = this.held
      if (held) {
        // A frame that carries the replay's end and live output after it is
        // held whole, and so is output while the size wait goes on.
        if (text) held.parts.push(text)
        if (this.offset >= held.end) {
          held.due = true
          if (!this.sizeWait) this.showHeld()
        }
      } else if (text) this.show(text)
      // After the held text, never before it.
      if (this.redraw) this.redrawOnce(conn)
    })
    conn.on('exit', (code: number | null) => {
      if (this.conn !== conn || this.exited) return
      this.finish(code ?? this.noCodeExit)
      void this.endHolder(code)
    })
    conn.on('notice', (code: string, text: string) => {
      if (this.conn !== conn) return
      if (code === 'replaced') {
        this.replaced = true
        this.stopSizeWait()
        this.showHeld()
        this.stopRedraw()
        this.driver.log(`[session-helper] ${this.sid}: another connection took this terminal`)
        return
      }
      // Typed input the program did not take: the connection sends it again.
      // Or this connection fell behind its output: the close comes next.
      if (code === 'busy') return
      this.driver.log(`[session-helper] ${this.sid}: the holder said ${code}: ${text}`)
    })
    conn.on('close', () => {
      if (this.conn !== conn) return
      this.setDetached()
      if (this.exited) return
      if (this.ending) { if (!this.endStarted) void this.endHolder(null); return }
      // A request waiting on this connection decides what happens (the usual
      // way, an attach again, or an end).
      if (this.attaching || !this.everAttached) return
      if (this.replaced) { this.takenAway(); return }
      void this.reconnect(conn.closedAfterBusy ? 'the connection fell behind its output' : 'the connection closed')
    })
  }

  /**
   * 2.1.3-beta.42 (REACH41 PR 3, review round): another connection took this terminal. A tab on another machine whose session its
   * machine keeps stays: its link off, its holder untouched, its tab standing as taken. Nothing attaches it by itself (two would
   * take it from each other for ever); a press attaches it to the same holder again, in place (retakeByHand). Any other terminal
   * gives up as it always did, without ending the holder (it is the other connection's now).
   */
  private takenAway(): void {
    if (this.driver.waitsOnOwner !== true || this.ending || this.exited || this.released) { this.giveUp('another connection took this terminal', false); return }
    // The tab reads Disconnected, with Reconnect, whether or not a retry was open before: the word is said here.
    this.waitForReconnect('another connection took this terminal')
    try { this.driver.taken?.() } catch { /* the tab's own */ }
  }

  /**
   * 2.1.3-beta.42 (REACH41 PR 3, review round): the press on a tab of another machine that another connection took (index.ts
   * pressRemoteTab): it attaches to the SAME holder again, in place, through the machine's owner of the tries, from the last byte
   * seen. Nothing is held, launched or ended; a holder that is gone by then ends the tab as Ended (the driver's own words). Only a
   * terminal parked by takenAway answers started.
   */
  retakeByHand(): HandReconnect {
    if (this.inner || this.exited || this.ending || this.released || !this.record || !this.replaced || !this.linkOff) return 'gone'
    this.replaced = false
    this.linkOff = false
    this.reattachTimes = []
    void this.reconnect('Reconnect was pressed')
    return 'started'
  }

  /**
   * 2.1.3-beta.42 (REACH41 PR 3, review round): the press on a tab of another machine that is attached: its connection is closed and
   * made again to the same holder (the close starts the attach again through the machine's owner of the tries). Nothing is held,
   * launched or ended. False when there is no live connection to close.
   */
  linkAgain(): boolean {
    const conn = this.conn
    if (this.inner || this.exited || this.ending || this.released || this.replaced || this.linkOff || this.reconnecting || !this.attached || !conn || conn.isClosed) return false
    this.reattachTimes = []
    conn.close()
    return true
  }

  /** Attach again on a new connection, from the last byte seen. */
  private async reconnect(why: string): Promise<void> {
    this.linkWasLost = true
    const record = this.record
    const old = this.conn
    const now = this.now()
    this.reattachTimes = this.reattachTimes.filter((t) => now - t < REATTACH_WINDOW_MS)
    // 2.1.3-beta.42: a tab whose machine keeps its session hands a link that comes and goes to the machine's owner of the tries.
    const overBudget = record !== undefined && this.reattachTimes.length >= REATTACH_TRIES
    if (!record || (overBudget && this.driver.waitsOnOwner !== true)) {
      // 2.1.3-beta.34: a tab's own terminal on this computer keeps its holder,
      // its link off, for its tab's Reconnect.
      if (record && this.handReconnects && !this.ending) { this.waitForReconnect(`${why}, and it was attached again ${REATTACH_TRIES} times within a minute`); return }
      // Given up on, its holder ended: lost like a holder that is gone, so a
      // tab's terminal starts again on its own (an app that
      // stalls in short bursts under a busy session ends up here, and the
      // tab's once-a-minute limit keeps that from becoming a loop).
      this.lost(`${why}, and it was attached again ${REATTACH_TRIES} times within a minute`)
      return
    }
    this.reattachTimes.push(now)
    this.driver.log(`[session-helper] ${this.sid}: ${why}; attaching again from ${this.offset}`)
    this.reconnecting = true
    this.sayRetry('retrying')
    this.setDetached()
    // Typed and never sent goes first on the new connection; sent and not yet
    // answered for is not sent twice (section 15: the replay shows what the
    // program got).
    const carried = old ? old.takeUnsent() : []
    if (carried.length > 0) {
      this.queued = [...carried, ...this.queued]
      this.queuedBytes += carried.reduce((n, b) => n + b.length, 0)
    }
    let conn: HolderConnection
    try {
      conn = await this.driver.connect(record, { overBudget, slowed: () => this.ownerSlowed() })
    } catch (err) {
      this.reconnecting = false
      this.ownerWait = false
      const because = `the terminal could not be attached again: ${(err as Error).message}`
      // 2.1.3-beta.34: a tab's own terminal on this computer whose holder did
      // not answer (a hello that never came, a stream that failed for another
      // reason than a missing endpoint) is not known to be gone, so it keeps
      // its holder, its link off, for its tab's Reconnect: never an end, never
      // a new start. This holds for the round a press started as for a
      // dropped connection's own: nothing ends or starts but by the tab's
      // Reconnect, Restart or close. A close or a Restart pressed meanwhile
      // (`ending`) ends it as before; one let go of for an update (`released`)
      // says nothing, as lost() says nothing for it. A terminal that is over
      // while it attaches again is one of these two, so `exited` is not
      // checked for apart.
      if (this.released) return
      if (!this.ending && this.handReconnects && holderMayStillRun(err)) { this.waitForReconnect(because); return }
      // Its holder is gone (it ended while nothing reached it): the tab is
      // told first, so it starts again on its own.
      this.lost(because, connectAnswered(err))
      return
    }
    this.reconnecting = false
    this.ownerWait = false
    if (this.exited || this.released) { conn.close(); return }
    this.useConnection(conn)
    if (this.ending) { void this.endHolder(null); return }
    await this.attach(conn, this.offset, 'again')
  }

  /**
   * 2.1.3-beta.42: the owner's quick tries for this tab's link are over: it keeps waiting, typed input queued. It says nothing of
   * itself any more (never `gaveup`, which the window reads as Disconnected with a Reconnect that restarts): where the tab stands
   * is main's view of its machine (remote:reach, shared/reach-view.ts). Nothing ends and nothing starts: the owner attaches it when
   * its machine answers (`back`).
   */
  private ownerSlowed(): void {
    if (this.exited || this.released || this.ending) return
    this.ownerWait = true
    this.driver.log(`[session-helper] ${this.sid}: the link is not back after the quick tries; it keeps waiting, and attaches again when the machine answers`)
  }

  /** 2.1.3-beta.34: a tab's own terminal on this computer (not a partner
   *  terminal's, which starts again by itself as before): its link is said
   *  to its tab, and it waits for the tab's Reconnect. */
  private get handReconnects(): boolean {
    return this.driver.restartsWhenLost === true && !isPartnerPtyId(this.label)
  }

  /** Its link, said to its tab (HeldLinkNotice); `none` only after a word
   *  was said. */
  private sayLink(link: HeldLink): void {
    if (!this.handReconnects) return
    if (link === 'none' && !this.linkSaid) return
    this.linkSaid = link !== 'none'
    try { heldLinkNotice?.(this.label, link, this.terminalNumber) } catch { /* the tab reads its link from its next word */ }
  }

  /** Its retry, said to the window (LinkRetryNotice): a tab's own terminal
   *  only, never a partner's. `retrying` and `gaveup` are not said once it is
   *  closing, let go of or over; `back` is said once, by the first attach after
   *  a `retrying` or `gaveup` of this tab, this terminal's or an earlier one's.
   *  `retryUnanswered` remembers that this terminal's own `retrying` has no word
   *  after it yet (finish closes such a retry, which no attach will). */
  private sayRetry(word: LinkRetryState): void {
    if (isPartnerPtyId(this.label)) return
    if (word === 'back') {
      this.retryUnanswered = false
      if (!retryOpen.delete(this.label)) return
    } else {
      if (word === 'gaveup') this.retryUnanswered = false
      if (this.ending || this.exited || this.released) return
      if (word === 'retrying') this.retryUnanswered = true
      retryOpen.delete(this.label)
      retryOpen.add(this.label)
      if (retryOpen.size > RETRY_OPEN_MAX) retryOpen.delete(retryOpen.values().next().value as string)
    }
    try { linkRetryNotice?.(this.label, word, this.terminalNumber) } catch { /* the window reads the tab's next word */ }
  }

  /** A retry of this terminal that ended with no attach (it is over before the
   *  attach again could say `back`): another connection took the terminal, so
   *  nothing attaches on its own (`gaveup`); its program ended, so the retry
   *  is over (`back`; the tab shows the exit). A terminal the tab is closing,
   *  restarting or letting go of says nothing: its tab ends the incident. */
  private closeRetry(): void {
    if (!this.retryUnanswered || this.released) return
    this.retryUnanswered = false
    if (!this.replaced && this.ending) return
    const word: LinkRetryState = this.replaced ? 'gaveup' : 'back'
    if (word === 'back') { if (!retryOpen.delete(this.label)) return } else { retryOpen.add(this.label) }
    try { linkRetryNotice?.(this.label, word, this.terminalNumber) } catch { /* the window reads the tab's next word */ }
  }

  /**
   * 2.1.3-beta.40: this terminal ends with no attach (its start started nothing, or its first attach failed) while a retry is
   * still open for its tab (an earlier terminal said `retrying` or `gaveup`, and nothing after): no attach will close it, so it
   * says the word the machine's answer earns, with this terminal's number. `answered`: the machine ANSWERED (a refusal of its
   * own: no lost link), so `back`, unless this terminal is closing (its tab ends the incident); else `gaveup`, and the bar reads
   * Unreachable with Reconnect. Nothing is said while no retry is open for the tab.
   */
  private endOpenRetry(answered: boolean): void {
    if (!retryOpen.has(this.label)) return
    if (answered) { if (!this.ending) this.sayRetry('back') } else this.sayRetry('gaveup')
  }

  /**
   * 2.1.3-beta.34 (the approved "Restart session" mockup v2, its
   * Disconnected: "The session helper did not answer."): the connection kept
   * dropping (REATTACH_TRIES within REATTACH_WINDOW_MS), or its holder did
   * not answer an attach again (holderMayStillRun at the connect, or no reply
   * to the attach itself), so nothing attaches again
   * on its own. Before this, its holder was ended and the tab started again
   * on its own (lost); now the holder is left running, as this app's process
   * keeps it from its away clock (appPid), the link is off, and the tab says
   * Disconnected with Reconnect (reconnectByHand). Nothing ends and nothing
   * starts until the tab's Reconnect, Restart or close. `why` says what
   * happened, in a sentence the log line ends.
   */
  private waitForReconnect(why: string): void {
    this.linkOff = true
    this.setDetached()
    this.driver.log(`[session-helper] ${this.sid}: ${why}; its holder is kept, and its tab offers Reconnect`)
    this.sayLink('off')
    this.sayRetry('gaveup')
  }

  /** The driver's clock. */
  private now(): number {
    return this.driver.now?.() ?? Date.now()
  }

  private sendResize(): void {
    this.sizeChanged = false
    const conn = this.conn
    if (!conn) return
    conn.request({ t: 'term.resize', cols: this.size.cols, rows: this.size.rows }).catch(() => { /* the next resize tries again */ })
  }

  private setDetached(): void {
    // A replay still held stays held: the attach again goes on from the last
    // byte seen and holds its replay too (holdOn). Each way the terminal ends
    // or is let go of shows it first, and so does HOLD_MAX_MS.
    // A redraw that still waits for its replay's end is owed to the attach again.
    if (this.redraw) this.redrawOwed = this.redraw.lost
    this.pauseRedraw()
    // So is the tab's size a replay at its holder's size waited for.
    this.stopFitWait()
    // A flush waiting before a lone Enter: the Enter and what follows it stay
    // queued, for the attach again (or the usual way's terminal).
    this.stopFlushWait()
    if (!this.attached) return
    this.attached = false
    this.driver.attachedChanged(this.sid, false)
  }

  /**
   * The program ended while no tab showed it: show what it wrote, then end
   * its holder. The end waits for the replay's last byte (at most 500 ms) and
   * for a size wait still on (its own cap bounds it, SIZE_WAIT_MAX_MS), so
   * the replay is shown at its holder's size as a running program's is
   * (2.1.3-beta.13, plan section A4).
   */
  private exitAfterReplay(conn: HolderConnection, end: number, code: number): void {
    let done = false
    let late = false
    const over = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      conn.off('output', check)
      if (this.afterSizeWait === check) this.afterSizeWait = undefined
      // endHolder shows a replay still held first (markEnding).
      void this.endHolder(code)
    }
    const timer = setTimeout(() => { late = true; check() }, 500)
    const check = () => { if ((late || this.offset >= end) && !this.sizeWait) over() }
    if (this.sizeWait) this.afterSizeWait = check
    conn.on('output', check)
    check()
  }

  private markEnding(): void {
    // Ending (closed, given up, or its program over): a replay still held is
    // shown first, whatever the tab's size.
    this.stopSizeWait()
    this.showHeld()
    this.stopRedraw()
    this.stopFitWait()
    if (this.ending) return
    this.ending = true
    this.driver.ending(this.sid, this.ended)
  }

  /** End the holder (its program's whole tree), then report the exit. */
  private async endHolder(code: number | null): Promise<void> {
    // Let go of for an update: its holder is not ended from here.
    if (this.released) return
    this.markEnding()
    if (this.endStarted) return
    this.endStarted = true
    const conn = this.conn
    const said = await this.sendEnd(conn)
    conn?.close()
    this.finish(said ?? code ?? this.noCodeExit)
    this.resolveEnded()
  }

  /**
   * Send the holder its end over `conn`, or over a connection of its own when
   * that one is gone. Answers the code the holder reported; null when it did
   * not answer within END_WAIT_MS. Then it is gone, or it ends by its away
   * clock, but one kept by this app's process (`appPid`)
   * that runs on and does not answer ends only once this process is gone
   * (docs/remote/helper-protocol.md section 15, the away clock).
   */
  private async sendEnd(conn: HolderConnection | undefined): Promise<number | null> {
    const record = this.record
    const ask = async (): Promise<number | null> => {
      let c = conn && !conn.isClosed ? conn : undefined
      const own = !c
      if (!c) {
        if (!record) return null
        c = await this.driver.connect(record)
      }
      try {
        const reply = await c.request({ t: 'term.end' })
        return typeof reply.code === 'number' ? reply.code : null
      } finally {
        if (own) c.close()
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([ask(), new Promise<null>((r) => { timer = setTimeout(() => r(null), END_WAIT_MS) })])
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * The terminal cannot be shown any more. The tab reads it as ended at once;
   * its holder is ended too (unless another connection took it), so no shell
   * outlives its tab, and `ended` settles once that is done.
   */
  private giveUp(why: string, endIt = true): void {
    if (this.exited || this.released) return
    this.driver.log(`[session-helper] ${this.sid}: ${why}`)
    this.markEnding()
    this.endStarted = true
    const conn = this.conn
    this.finish(LOST_EXIT_CODE)
    const done: Promise<unknown> = endIt ? this.sendEnd(conn) : Promise.resolve()
    void done.finally(() => {
      conn?.close()
      this.resolveEnded()
    })
  }

  /**
   * 2.1.3-beta.24: its holder could not be attached
   * again (it was gone, it was ending, or the connection kept dropping). A
   * tab's terminal on this computer (restartsWhenLost) tells its tab first,
   * so the tab starts again on its own; then it gives up as before, and the
   * tab gets its exit (LOST_EXIT_CODE) right after the notice. Not when the
   * tab itself is ending it (a close or a Restart pressed while it attached
   * again: `ending`): only its exit follows then, which a replaced run's
   * view never hears.
   *
   * `answered` (2.1.3-beta.40): the machine answered and no holder runs there for it any more (a
   * final answer of the driver, or the holder's own refusal of the attach): that is not a lost link,
   * so a tab on another machine closes its retry with `back` instead of saying `gaveup`. The tab's
   * own text says the session is over.
   */
  private lost(why: string, answered = false): void {
    if (this.exited || this.released) return
    if (this.driver.restartsWhenLost && !this.ending) {
      try { heldTerminalLostNotice?.(this.label) } catch { /* the tab only reads it as ended */ }
    } else if (answered) {
      // The machine answered: no lost link. Not said by a terminal that is closing (its tab ends the incident).
      if (!this.ending) this.sayRetry('back')
    } else {
      // A tab on another machine stays ended until its Restart: it gave up.
      this.sayRetry('gaveup')
    }
    this.giveUp(why)
  }

  /**
   * The usual way after all: node-pty, with what was queued for the holder.
   * `nothing` (a NothingStartedError): no program starts for this terminal;
   * `direct` then answers one that only says why (the driver's own), or, for
   * a terminal ended meanwhile, nothing is asked of it at all.
   *
   * 2.1.3-beta.40: a start that ends with nothing started, while a retry is still open for its tab (the
   * tab's earlier terminal said `retrying` or `gaveup` and nothing after), says `gaveup` with this
   * terminal's number: the tab was restarted while its machine is down, the old terminal said no word as it
   * ended, and no attach will ever close the retry. The title bar then reads Unreachable with Reconnect, not
   * Reconnecting with no button.
   *
   * `err` is the failure that brought it here, when there is one, and `answered` is whether the machine ANSWERED it
   * with a refusal of its own: it is read off the error (connectAnswered: the driver flags the errors it throws, each
   * where it knows, so a refusal built from a read that never reached the machine does not say it did), or given by the
   * caller that knows better (the holder's refusal of the launch). An answered start is no lost link, so the open retry
   * closes with `back`, and the bar does not go red Unreachable for a machine that answered. `gaveup` is for the
   * failures that did not reach it.
   */
  private fallBack(why: string, record?: HolderRecord, conn?: HolderConnection, nothing = false, err?: unknown, answered: boolean = connectAnswered(err)): void {
    if (this.exited) return
    if (nothing || this.driver.startsNothing === true) this.endOpenRetry(answered)
    this.driver.log(nothing || this.ending || this.driver.startsNothing
      ? `[session-helper] ${this.sid}: nothing is started for this terminal, because ${why}`
      : `[session-helper] ${this.sid}: starting it the usual way, because ${why}`)
    if (conn) {
      conn.request({ t: 'term.end' }).catch(() => { /* gone */ }).finally(() => conn.close())
    } else if (record) {
      this.driver.connect(record).then((c) => c.request({ t: 'term.end' }).finally(() => c.close())).catch(() => { /* gone */ })
    }
    this.conn = undefined
    // A replay still held goes to the tab before the new shell's output.
    this.stopSizeWait()
    this.showHeld()
    this.setDetached()
    // A new shell from here on: the tab's launch lines are for it.
    this.resolveAdoption(false)
    if (this.ending) { this.finish(0); this.resolveEnded(); return }
    let inner: IPty
    try {
      inner = this.driver.direct(answered)
    } catch (err) {
      this.driver.log(`[session-helper] ${this.sid}: the usual start failed too: ${(err as Error).message}`)
      this.finish(LOST_EXIT_CODE)
      this.resolveEnded()
      return
    }
    this.inner = inner
    this.guardInner(inner)
    // A tab says it is not held, in one line before its program's output.
    if (this.driver.notHeldNote && !nothing && !this.driver.startsNothing) this.dataEmitter.fire(notHeldLine(why))
    inner.onData((d) => this.dataEmitter.fire(d))
    inner.onExit((e) => { this.finish(e.exitCode, e.signal); this.resolveEnded() })
    if (this.sizeChanged) inner.resize(this.size.cols, this.size.rows)
    const queued = this.queued
    this.queued = []
    this.queuedBytes = 0
    for (const b of queued) inner.write(b.toString('utf8'))
  }

  /**
   * P3.15 for the usual-way terminal: a failed write to its input, or an
   * error on its output, never takes the app down (pty-input-guard.ts says
   * why each can happen, under node-pty's bundled ConPTY above all). The PTY
   * manager guards the terminal its spawn answered, which is this object, so
   * node-pty's own sockets, under the one made here, are guarded here. The
   * first failure of each side goes in the log; a terminal that has not
   * ended by itself PTY_IO_FAILED_GRACE_MS later is ended, with a line saying
   * why, as the PTY manager ends its own (unless the driver says its owner
   * ends it its own way: endsOnIoFailure).
   */
  private guardInner(inner: IPty): void {
    let ending = false
    guardPtyIo(inner, (side, err) => {
      const what = stripSpoofableText(String(err?.code ?? err?.message ?? err), 120)
      this.driver.log(side === 'input'
        ? `[session-helper] ${this.sid}: input to the usual-way terminal failed (${what}); it takes no more input`
        : `[session-helper] ${this.sid}: output of the usual-way terminal failed (${what})`)
      if (ending || this.driver.endsOnIoFailure === false) return
      ending = true
      const timer = setTimeout(() => {
        if (this.exited || this.inner !== inner) return
        this.driver.log(`[session-helper] ${this.sid}: it did not end within ${PTY_IO_FAILED_GRACE_MS} ms of its ${side} failing: ending it`)
        this.dataEmitter.fire(PTY_IO_FAILED_TEXT)
        try { inner.kill() } catch { /* already gone */ }
      }, PTY_IO_FAILED_GRACE_MS)
      ;(timer as unknown as { unref?: () => void }).unref?.()
    })
  }

  /** The decoder's last half character, as its stream's own text: held with a
   *  replay still held. Before it, a sequence the query filter holds, as it
   *  is: the stream goes on after a gap, or not at all. */
  private flushDecoder(): void {
    const rest = (this.queries?.filter.flush() ?? '') + this.decoder.end()
    if (!rest) return
    if (this.held) this.held.parts.push(rest)
    else this.show(rest)
  }

  /** A take-over's replay is in up to `reply`'s ring_end: its queries are taken out to there. */
  private startQueries(reply: Record<string, unknown>): void {
    const end = typeof reply.ring_end === 'number' ? reply.ring_end : this.offset
    this.queries = end > this.offset ? { filter: new ReplayQueryFilter(), end } : undefined
  }

  /** The query filter's end: what it holds goes on as it is, and one log
   *  line counts what it took out. */
  private endQueries(): string {
    const q = this.queries
    if (!q) return ''
    this.queries = undefined
    const rest = q.filter.flush()
    const n = q.filter.dropped
    if (n > 0) this.driver.log(`[session-helper] ${this.sid}: ${n} terminal ${n === 1 ? 'query' : 'queries'} in its replay ${n === 1 ? 'was' : 'were'} not passed on, so ${n === 1 ? 'it is' : 'they are'} not answered again or late`)
    return rest
  }

  /** Output bytes to text, the bytes of a cut character at the replay's very start dropped first. */
  private decode(bytes: Buffer): string {
    return this.decoder.write(this.cutBytes > 0 ? this.dropCut(bytes) : bytes)
  }

  /** Output of the holder's terminal, or a line of the app's own, to the tab. */
  private show(text: string): void {
    this.shownAny = true
    this.dataEmitter.fire(text)
  }

  /** The replay's very start after a gap: the bytes that continue a character
   *  cut in half (at most CUT_CHARACTER_MAX) are dropped, so the decoder,
   *  ended at the cut, starts on a whole one. */
  private dropCut(bytes: Buffer): Buffer {
    let i = 0
    while (i < bytes.length && this.cutBytes > 0 && (bytes[i] & 0xc0) === 0x80) {
      i++
      this.cutBytes--
    }
    if (i < bytes.length) this.cutBytes = 0
    return i === 0 ? bytes : bytes.subarray(i)
  }

  private finish(exitCode: number, signal?: number): void {
    if (this.exited) return
    this.exited = true
    this.resolveAdoption(true)
    // A replay still held goes to the tab before the exit.
    this.stopSizeWait()
    this.showHeld()
    this.setDetached()
    this.stopRedraw()
    this.flushDecoder()
    this.endQueries()
    this.closeRetry()
    this.sayLink('none')
    this.exitEmitter.fire(signal === undefined ? { exitCode } : { exitCode, signal })
  }
}
