import { writeSessionInput } from '../components/terminal/tmuxWheelScroll'
import { useSessionStore } from '../stores/sessionStore'
import { SSH_THROUGH_HELPER } from '../../shared/remote-machines'
/**
 * ADR-032: no session gets a picture's path. Alt+V and Snap go through main's
 * paste module (the CLI's own clipboard paste: utils/imagePaste.ts asks, main
 * answers). What is left here is one route only: a tab on the old SSH path
 * (ADR-032 decision 9), for which main saves the picture in the shared
 * screenshots folder and answers `fetch` with the file's name; the renderer
 * then types a request naming that file for the Conductor MCP server's
 * `mcp__conductor__fetch_host_screenshot` tool (sendFetchRequestFor), never
 * its path. The remote machine has no access to this computer's files, so the
 * MCP fetch (over the auto-injected reverse tunnel) is the only way the
 * picture lands in the session. It stays until the remote deletion (planned
 * 2.1.3-beta.30).
 *
 * The path route 2.1.3-beta.21 kept behind a test switch (the bracketed path
 * paste of both CLIs, their typed "sentence path" lines and the plain
 * terminal's typed path) was deleted in 2.1.3-beta.22 (aicc_planning#459).
 */

/**
 * Compose the prompt that asks Claude to fetch a host screenshot via MCP.
 * The prompt is a single line so it submits cleanly when followed by \r.
 *
 * Optional `userContext` is included so Claude knows what the user wants done
 * with the image (defaults to "Please view this image.").
 */
export function composeFetchHostScreenshotPrompt(
  filename: string,
  userContext?: string
): string {
  const ctx = userContext?.trim() || 'Please view this image.'
  // Single-line prompt — Claude needs the tool name and the filename arg clearly.
  return `${ctx} (use mcp__conductor__fetch_host_screenshot with filename="${filename}" to load the image from the Conductor host)`
}

/** 2.1.3-beta.18 fix round (section 3.2's host line): how long the Enter
 *  waits after an image request typed into a tab through the session helper,
 *  as a prompt button's Enter waits after its text in a Claude Code session
 *  (main's session-input PROMPT_ENTER_DELAY_MS, #333). */
export const HELPER_ENTER_DELAY_MS = 300

/**
 * The host fetch request into an SSH tab, and its Enter.
 *
 * Today's SSH tab gets them in one write, as it always did. A tab main says
 * runs through the session helper on its machine (ssh.getState answers
 * SSH_THROUGH_HELPER) gets the request, then the Enter as its own write
 * HELPER_ENTER_DELAY_MS later. Claude Code makes a control character a key of
 * its own only in a read shorter than 64 characters (measured from its input
 * tokenizer, 2.1.332), and the helper hands each write to the program on the
 * host whole, so the request and its Enter in one write reached it as one read
 * and the Enter stayed in the text: typed, not sent (the host line, 2 of 2).
 * The Enter is not typed when the tab started again while it waited (main
 * pushes the tab's flow state at every start) or was closed. A preload with
 * no such bridge, or an ask that fails, gets the one write.
 *
 * Since 2.1.3-beta.21 phase 5 (ADR-032, plan block 5.1) a tab through the
 * session helper gets no fetch request: main's paste route sends its picture
 * by file.put and presses the CLI's own paste key (src/main/paste/
 * helper-route.ts), and main answers `fetch` only for a tab on the old SSH
 * path (plan Q9). The helper branch below was reached by Snap on the path
 * route; that route was deleted in 2.1.3-beta.22, and the branch is kept
 * unchanged with the tool route it belongs to (aicc_planning#459), for a
 * `fetch` answer to a tab whose flow reads as through the helper.
 */
function sendFetchRequest(sessionId: string, request: string): void {
  const whole = (): void => writeSessionInput(sessionId, request + '\r')
  const ssh = window.electronAPI?.ssh
  if (typeof ssh?.getState !== 'function') { whole(); return }
  void ssh.getState(sessionId).then((flow: { state?: string } | null | undefined) => {
    if (flow?.state !== SSH_THROUGH_HELPER) { whole(); return }
    writeSessionInput(sessionId, request)
    let startedAgain = false
    const off = typeof ssh.onFlowState === 'function' ? ssh.onFlowState(sessionId, () => { startedAgain = true }) : undefined
    setTimeout(() => {
      try { off?.() } catch { /* already gone */ }
      if (startedAgain || !useSessionStore.getState().sessions.some((s) => s.id === sessionId)) return
      writeSessionInput(sessionId, '\r')
    }, HELPER_ENTER_DELAY_MS)
  }, whole)
}

/** ADR-032 decision 9: the old SSH path's request naming the saved file
 *  `filename` (never its path) for the host fetch tool, then its Enter, as
 *  2.1.3-beta.20 sent it. */
export function sendFetchRequestFor(sessionId: string, filename: string, userContext?: string): void {
  sendFetchRequest(sessionId, composeFetchHostScreenshotPrompt(filename, userContext))
}
