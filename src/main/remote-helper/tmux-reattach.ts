/**
 * THE TMUX RE-ATTACH (2.1.3-beta.39, lane LEG39, PR 1): a tab whose session an
 * earlier build left running under tmux on its machine (2.1.2's, or the old
 * SSH path's) is attached to by the session helper. The attach is a fixed step
 * at the head of the tab's launch (session.ts remoteLaunchSpec), run by the
 * machine's own shell before the CLI's launch text:
 *
 * - the tmux session is `ccc-<safeSid>`, the name the old session code gave it
 *   (the old ssh-tmux.ts buildTmuxLaunchCommand, deleted in 2.1.3-beta.40); the name goes to the step as the
 *   launch's first argument, never inside its text, and only through the gate
 *   below (the migration's ender gates it the same way: upgrade/end-left-tmux.ts);
 * - the step asks each tmux location the ender tries for that exact session
 *   (`=ccc-<name>`: tmux's exact-match prefix, double-quoted, since zsh
 *   expands a bare `=word`), and where one answers it sets the options the old
 *   attach line set, leaves copy-mode, says it is attached (the mark below)
 *   and attaches;
 * - where no such session runs (has-session fails at every location, or an
 *   attach that was made ended with a failure), the step says so (the none
 *   mark below) and ends the launch with status 0: the CLI never starts beside
 *   a session it could not attach to. Main reads the mark and tells the window
 *   to start the tab again by its own Restart, which is the start of any new
 *   tab (index.ts): kept until it is ended, on its conversation, with no step.
 *   (The old attach line started a new session there; the helper's holder was
 *   chosen for the attach, which tmux keeps, so only a start of the tab's own
 *   can give it the holder a new session needs.)
 *
 * The text is a FROZEN COPY of the old attach branch (the old ssh-tmux.ts
 * buildTmuxLaunchCommand's `then` branch, wheel keys included:
 * buildTmuxWheelBindings), which outlives that code (deleted in 2.1.3-beta.40).
 * The CLI inside keeps running as it was: it has no status line (the old
 * path's was its own), and End ends the tmux session through the ender
 * (index.ts endTmuxOf).
 *
 * Main only; this file imports nothing of Electron.
 */
import { safeSid, TMUX_LOCATIONS } from '../upgrade/end-left-tmux'
import {
  TMUX_WHEEL_DOWN_KEYNAME,
  TMUX_WHEEL_EXIT_KEYNAME,
  TMUX_WHEEL_LINES_PER_NOTCH,
  TMUX_WHEEL_NOOP_COMMAND,
  TMUX_WHEEL_UP_KEYNAME,
} from '../../shared/tmux-wheel'

/** The names the step may be given: what safeSid makes of an id, at most
 *  128 of them. */
export const TMUX_SID_RE = /^[A-Za-z0-9_-]{1,128}$/

/**
 * The tmux session name part (`ccc-` goes before it, in the step) for app
 * session `sessionId`, or null where the gate refuses it (an empty id, or
 * one longer than the gate allows): such a tab attaches to nothing and starts
 * new through the helper.
 */
export function tmuxSidOf(sessionId: string): string | null {
  const sid = safeSid(sessionId)
  return TMUX_SID_RE.test(sid) ? sid : null
}

/** What the step prints, as an application-private OSC sequence (no terminal
 *  draws it), just before the attach: main reads it to know the tab is
 *  attached to a session under tmux (index.ts). It is printed once for each
 *  tmux location that has the session, so an attach that fails at one location
 *  and is tried at the next prints it again. */
export const TMUX_ATTACHED_MARK = 'aicc-tmux-attached'
export const TMUX_ATTACHED_OSC = `\x1b]7770;${TMUX_ATTACHED_MARK}\x07`

/** What the step prints after its last location, and only there: no location
 *  attached (none has the session, or every attach ended with a failure). The
 *  step ends the launch with it (exit 0); main starts the tab again. */
export const TMUX_NONE_MARK = 'aicc-tmux-none'
export const TMUX_NONE_OSC = `\x1b]7770;${TMUX_NONE_MARK}\x07`

/** The two things the step says in the tab's output (the marks above). */
export type TmuxMark = 'attached' | 'none'
const TMUX_MARKS: ReadonlyArray<readonly [TmuxMark, string]> = [['attached', TMUX_ATTACHED_OSC], ['none', TMUX_NONE_OSC]]
const LONGEST_MARK = Math.max(...TMUX_MARKS.map(([, osc]) => osc.length))

/**
 * A reader of the marks in one tab's output, a chunk at a time: each call
 * gives the marks that chunk completed, in the order they stand, and keeps the
 * tail of the output a mark may begin in (never bytes of a mark it read, so
 * no mark is read twice). A mark cut across any number of chunks is read once.
 */
export function tmuxMarkScanner(): (data: string) => TmuxMark[] {
  let carry = ''
  return (data) => {
    const seen = carry + data
    const found: Array<{ at: number; end: number; mark: TmuxMark }> = []
    for (const [mark, osc] of TMUX_MARKS) {
      for (let from = 0; ;) {
        const at = seen.indexOf(osc, from)
        if (at < 0) break
        found.push({ at, end: at + osc.length, mark })
        from = at + osc.length
      }
    }
    found.sort((a, b) => a.at - b.at)
    const readTo = found.reduce((to, f) => Math.max(to, f.end), 0)
    carry = seen.slice(Math.max(readTo, seen.length - (LONGEST_MARK - 1)))
    return found.map((f) => f.mark)
  }
}

/** The tmux binary each location's turn runs (the loop's variable). */
const BIN = '"$t"'
/** The exact target, session and window forms, in double quotes (`$n` is the name). */
const TARGET = '"=ccc-$n"'
const WINDOW_TARGET = '"=ccc-$n:"'

/** The old ssh-tmux.ts buildTmuxWheelBindings: the keys the renderer's wheel scroll writes, bound to copy-mode scrollback. Any prefix of the list is safe, so the key that enters the view is last. */
function wheelBindings(): string {
  const bind = (table: string, key: string, command: string): string => `bind -T ${table} ${key} ${command}`
  const scroll = (direction: 'up' | 'down'): string => `send -X -N ${TMUX_WHEEL_LINES_PER_NOTCH} scroll-${direction}`
  const inCopyMode = (table: string): string[] => [
    bind(table, TMUX_WHEEL_EXIT_KEYNAME, 'send -X cancel'),
    bind(table, TMUX_WHEEL_UP_KEYNAME, scroll('up')),
    bind(table, TMUX_WHEEL_DOWN_KEYNAME, scroll('down')),
  ]
  const commands = [
    bind('root', TMUX_WHEEL_EXIT_KEYNAME, TMUX_WHEEL_NOOP_COMMAND),
    bind('root', TMUX_WHEEL_DOWN_KEYNAME, TMUX_WHEEL_NOOP_COMMAND),
    bind('root', TMUX_WHEEL_UP_KEYNAME, TMUX_WHEEL_NOOP_COMMAND),
    ...inCopyMode('copy-mode'),
    ...inCopyMode('copy-mode-vi'),
    bind('root', TMUX_WHEEL_UP_KEYNAME, 'copy-mode -e'),
  ].join(' \\; ')
  return `${BIN} ${commands} 2>/dev/null`
}

/** The old ssh-tmux.ts buildTmuxLaunchCommand's attach options: mouse off (drag-select works), no status bar and no timed repaint (the Watchdog's silence clock), the root key table and emacs copy-mode keys (the wheel keys' tables), then the wheel keys; all error-swallowed. */
function attachOptions(): string {
  const session = `-t ${TARGET} `
  const window = `-t ${WINDOW_TARGET} `
  return [
    `${BIN} set-option ${session}mouse off 2>/dev/null`,
    `${BIN} set-option ${session}status off 2>/dev/null`,
    `${BIN} set-option ${session}status-interval 0 2>/dev/null`,
    `${BIN} set-option ${session}key-table root 2>/dev/null`,
    `${BIN} set-option -w ${window}mode-keys emacs 2>/dev/null`,
    wheelBindings(),
    // copy-mode is pane state: it survives a dropped link, so leave it before the attach.
    `${BIN} send-keys -t ${WINDOW_TARGET} -X cancel 2>/dev/null`,
  ].join('; ')
}

/**
 * The step, for `sh -c` (the machine's login shell of the sh family, or its
 * sh): `$1` is the name (tmuxSidOf). After a successful attach it ends the
 * launch with status 0 (the attach ended: the CLI inside did, or the user
 * detached). Where no location attaches it prints the none mark and ends the
 * launch with status 0 as well: nothing after the step ever runs, so the
 * CLI is never started beside a session the step could not attach to (main
 * starts the tab again, which is the start of any new tab).
 */
export const TMUX_REATTACH_STEP = `n="$1"; shift; for t in ${TMUX_LOCATIONS.join(' ')}; do if ${BIN} has-session -t ${TARGET} 2>/dev/null; then ${attachOptions()}; printf '\\033]7770;${TMUX_ATTACHED_MARK}\\007'; ${BIN} attach -t ${TARGET} && exit 0; fi; done; printf '\\033]7770;${TMUX_NONE_MARK}\\007'; exit 0`
