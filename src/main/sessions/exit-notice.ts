// src/main/sessions/exit-notice.ts
//
// What a tab's window is told when its session ends or a start fails:
// pty-manager.ts's sends of pty:exit, and the reason line before a failed
// deferred start's.
import type { BrowserWindow } from 'electron'
import { refusalSentenceOrMessage } from '../account-profiles'
import { emitSessionOutput, MAIN_LINE } from '../session-output'
import { stripSpoofableText } from '../../shared/safe-text'

/**
 * Tell the renderer, readably, that a DEFERRED spawn failed.
 *
 * The synchronous path rejects the `pty:spawn` invoke and the renderer renders
 * an error. A deferred spawn's invoke has already resolved, so its only signal
 * was `pty:exit -1`, which renders as a generic grey "[Process exited with code
 * -1]". The same fault -- including a refused account-isolation control --
 * therefore surfaced at two different severities depending only on whether a
 * credential refresh happened to be in flight (adversarial review, MAJOR 7).
 *
 * Writing the reason to the terminal first is what makes the two paths match:
 * the message is the error's own text, and for the refusal it names the host
 * control that was not applied. Exported so it has a test without standing up a
 * real PTY.
 */
export function emitDeferredSpawnFailure(
  win: Pick<BrowserWindow, 'isDestroyed'> & { webContents: Pick<BrowserWindow['webContents'], 'send'> },
  sessionId: string,
  err: unknown,
  startMark?: string,
): void {
  if (win.isDestroyed()) return
  writeDeferredSpawnFailureReason(win, sessionId, err)
  sendSessionExit(win, sessionId, -1, startMark)
}

/** A tab's pty:exit: the code, and the name of the start it ends where the window named it (Run.startMark), so a view can
 *  tell the end of a run it has since replaced from its own (public issue 908; renderer utils/spawnExitHold.ts). */
export function sendSessionExit(win: { webContents: Pick<BrowserWindow['webContents'], 'send'> }, sessionId: string, exitCode: number, startMark: string | undefined): void {
  const channel = `pty:exit:${sessionId}`
  if (startMark === undefined) win.webContents.send(channel, exitCode)
  else win.webContents.send(channel, exitCode, startMark)
}

/**
 * The reason line of a DEFERRED spawn that failed, on its own: the red line
 * emitDeferredSpawnFailure writes, without the exit that follows it there.
 * For a failed launch whose session is ended by something else (the teardown
 * of the process it replaced, or that process's own end still to come), so
 * the terminal says why first and the window is still told of one exit.
 */
export function writeDeferredSpawnFailureReason(
  win: Pick<BrowserWindow, 'isDestroyed'> & { webContents: Pick<BrowserWindow['webContents'], 'send'> },
  sessionId: string,
  err: unknown,
): void {
  // CONTROL CHARACTERS OUT. On the refusal path the text is this app's own; on
  // the deferred path `err` is whatever the spawn threw, and a node-pty error
  // embeds argv and cwd -- so a directory name containing ESC would write raw
  // escape sequences into a terminal the user is reading as program output, and
  // into the session transcript with it (adversarial round 4). The message is
  // prose either way, so nothing legitimate is lost.
  //
  // C1 AS WELL AS C0. The first version of this stripped 0x00-0x1F and DEL and
  // stopped there, which closes the 7-bit door and leaves the 8-bit one open:
  // U+009B is CSI, U+009D is OSC and U+009C is ST as single code points, NTFS
  // permits all three in a file name, and xterm parses them. A directory named
  // with an OSC 8 sequence would have rendered a clickable link of the
  // attacker's choosing in the terminal and the transcript (adversarial round 5).
  //
  // ...and the Unicode characters that are not controls at all but spoof just
  // as well: the bidi overrides and isolates (U+202A-202E, U+2066-2069), which
  // make the text DISPLAY in a different order from its content, and the line
  // and paragraph separators (U+2028/2029), which let a path fake a second,
  // separate message on its own line. Cosmetic rather than control-sequence
  // injection, so a smaller blast radius -- and the same one-line fix.
  const raw = refusalSentenceOrMessage((err as Error)?.message ?? String(err))
  const why = stripSpoofableText(raw, 500)
  // Red, and bracketed so it cannot be mistaken for program output. Main's own
  // line (session-output.ts MAIN_LINE): sent, never counted or fed.
  emitSessionOutput(win, sessionId, `\r\n\x1b[31m${why}\x1b[0m\r\n`, MAIN_LINE)
}
