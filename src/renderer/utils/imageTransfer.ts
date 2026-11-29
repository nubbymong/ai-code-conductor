import { writeSessionInput } from '../components/terminal/tmuxWheelScroll'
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

/**
 * The host fetch request into a tab on the old SSH path, and its Enter, in
 * one write, as 2.1.3-beta.20 sent it.
 *
 * 2.1.3-beta.18's fix round gave a tab through the session helper the
 * request, then its Enter as its own write 300 ms later (Claude Code makes a
 * control character a key of its own only in a read shorter than 64
 * characters, and the helper hands each write to the program whole). Since
 * 2.1.3-beta.21 phase 5 (ADR-032, plan block 5.1) main answers `fetch` only
 * for a tab on the old SSH path: a tab through the helper gets its picture by
 * file.put and the CLI's own paste key (src/main/paste/helper-route.ts). That
 * branch was then reached only by Snap on the path route behind the test
 * switch, and was deleted with that route in 2.1.3-beta.22
 * (aicc_planning#459).
 */
function sendFetchRequest(sessionId: string, request: string): void {
  writeSessionInput(sessionId, request + '\r')
}

/** ADR-032 decision 9: the old SSH path's request naming the saved file
 *  `filename` (never its path) for the host fetch tool, then its Enter, as
 *  2.1.3-beta.20 sent it. */
export function sendFetchRequestFor(sessionId: string, filename: string, userContext?: string): void {
  sendFetchRequest(sessionId, composeFetchHostScreenshotPrompt(filename, userContext))
}
