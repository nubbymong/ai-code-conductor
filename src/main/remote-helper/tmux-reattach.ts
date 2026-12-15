/**
 * THE TMUX RE-ATTACH (2.1.3-beta.39, lane LEG39, PR 1): a tab whose session an
 * earlier build left running under tmux on its machine (2.1.2's, or the old
 * SSH path's) is attached to by the session helper. The attach is a fixed step
 * at the head of the tab's launch (session.ts remoteLaunchSpec), run by the
 * machine's own shell before the CLI's launch text:
 *
 * - the tmux session is `ccc-<safeSid>`, the name the old session code gave it
 *   (ssh-tmux.ts buildTmuxLaunchCommand); the name goes to the step as the
 *   launch's first argument, never inside its text, and only through the gate
 *   below (the migration's ender gates it the same way: upgrade/end-left-tmux.ts);
 * - the step asks each tmux location the ender tries for that exact session
 *   (`=ccc-<name>`: tmux's exact-match prefix, double-quoted, since zsh
 *   expands a bare `=word`), and where one answers it sets the options the old
 *   attach line set, leaves copy-mode, says it is attached (the mark below)
 *   and attaches;
 * - where no such session runs (has-session fails, or the attach itself could
 *   not be made), the step ends and the launch text after it runs: the tab
 *   starts new through the helper, on its conversation.
 *
 * The text is a FROZEN COPY of the old attach branch (ssh-tmux.ts
 * buildTmuxLaunchCommand's `then` branch, wheel keys included:
 * buildTmuxWheelBindings), so it outlives that code, which a later PR deletes.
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
 *  attached to a session under tmux (index.ts). */
export const TMUX_ATTACHED_MARK = 'aicc-tmux-attached'
export const TMUX_ATTACHED_OSC = `\x1b]7770;${TMUX_ATTACHED_MARK}\x07`

/** The tmux binary each location's turn runs (the loop's variable). */
const BIN = '"$t"'
/** The exact target, session and window forms, in double quotes (`$n` is the name). */
const TARGET = '"=ccc-$n"'
const WINDOW_TARGET = '"=ccc-$n:"'

/** ssh-tmux.ts buildTmuxWheelBindings: the keys the renderer's wheel scroll writes, bound to copy-mode scrollback. Any prefix of the list is safe, so the key that enters the view is last. */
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

/** ssh-tmux.ts buildTmuxLaunchCommand's attach options: mouse off (drag-select works), no status bar and no timed repaint (the Watchdog's silence clock), the root key table and emacs copy-mode keys (the wheel keys' tables), then the wheel keys; all error-swallowed. */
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
 * sh): `$1` is the name (tmuxSidOf), shifted off before the text after the
 * step runs, which finds the arguments it always found. After a successful
 * attach it ends the launch with status 0; in every other case it falls
 * through to what follows.
 */
export const TMUX_REATTACH_STEP = `n="$1"; shift; for t in ${TMUX_LOCATIONS.join(' ')}; do if ${BIN} has-session -t ${TARGET} 2>/dev/null; then ${attachOptions()}; printf '\\033]7770;${TMUX_ATTACHED_MARK}\\007'; ${BIN} attach -t ${TARGET} && exit 0; fi; done`
