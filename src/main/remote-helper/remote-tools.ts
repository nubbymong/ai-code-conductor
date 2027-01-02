/**
 * 2.1.3-beta.38 (the remote cutover, ADR-046; docs/remote/helper-threat-model.md
 * section 3.5): the remote tool list. Every tool the Conductor's MCP server
 * registers has one row: its name, its class as section 3.5 names them,
 * whether a session on another machine is served it TODAY, and today's rule
 * for its arguments, in words.
 *
 * The server gates by name at its one tool wrapper (conductor-mcp-server.ts
 * createServer): for a session it reads as remote, a tool with no row, or
 * with a row that is not served, is neither listed nor run, and the log says
 * why. Every tool a remote tab had before the cutover is on the list as
 * served, so nothing it had is taken away. The two review tools' rows live
 * beside their registrations (the review tools' module, REVIEW_REMOTE_TOOLS),
 * and the server joins them to these (REMOTE_TOOL_LIST there).
 *
 * The browser tools open http and https pages, and the empty page
 * (vision-address.ts), on pages of the bound session's own, which alone it
 * lists and switches between (vision-session-pages.ts); for a session on
 * another machine an address of this computer's own is not opened
 * (conductor-mcp-server.ts). The argument rules
 * below say in words what each tool takes; the handlers hold them.
 */

/** Section 3.5's classes of tool. */
export type RemoteToolClass =
  /** Reading this computer's folders, settings, accounts or other sessions,
   *  or script evaluation in a browser. */
  | 'local'
  /** Opening, reading or driving a page. */
  | 'browser'
  /** Showing on the session's Agent Canvas, and its review notes. */
  | 'canvas'
  /** A review run on the tab's own machine (for a remote tab). */
  | 'review'

export interface RemoteToolRow {
  /** The tool's registered name. */
  name: string
  class: RemoteToolClass
  /** Served to a session on another machine today: what the gate admits. */
  servedToRemote: boolean
  /** Today's rule for its arguments, in words (not yet a check per tool). */
  args: string
}

/** The browser tools' common rule: every call runs on a page of the bound
 *  session's own (the connection's session, never one named). */
const OWN_PAGE = 'on a page of the bound session\'s own'

/** Every row but the two review tools' (beside their registrations). */
export const REMOTE_TOOLS: readonly RemoteToolRow[] = Object.freeze([
  { name: 'vision_status', class: 'browser', servedToRemote: true, args: 'none' },
  { name: 'vision_screenshot', class: 'browser', servedToRemote: true, args: `saveTo, optional: a new .jpg or .png file in the session's own project folder, its worktree or the temp folder, refused for a session on another machine (picture-save.ts); ${OWN_PAGE}` },
  { name: 'vision_navigate', class: 'browser', servedToRemote: true, args: `url: a string, an http or https page or about:blank (an address of this computer's own, localhost and the like, is refused: the browser is this computer's); ${OWN_PAGE}` },
  { name: 'vision_click', class: 'browser', servedToRemote: true, args: `target: a CSS selector, or x,y; ${OWN_PAGE}` },
  { name: 'vision_type', class: 'browser', servedToRemote: true, args: `selector and text; ${OWN_PAGE}` },
  { name: 'vision_eval', class: 'local', servedToRemote: true, args: `expression: script evaluated in the page; ${OWN_PAGE}` },
  { name: 'vision_wait', class: 'browser', servedToRemote: true, args: `selector, and timeout in ms, optional; ${OWN_PAGE}` },
  { name: 'vision_html', class: 'browser', servedToRemote: true, args: `selector, optional; ${OWN_PAGE}` },
  { name: 'vision_text', class: 'browser', servedToRemote: true, args: `selector, optional; ${OWN_PAGE}` },
  { name: 'vision_title', class: 'browser', servedToRemote: true, args: `none; ${OWN_PAGE}` },
  { name: 'vision_url', class: 'browser', servedToRemote: true, args: `none; ${OWN_PAGE}` },
  { name: 'vision_tabs', class: 'browser', servedToRemote: true, args: 'none; the bound session\'s own pages' },
  { name: 'vision_tab', class: 'browser', servedToRemote: true, args: 'index: a number vision_tabs gave; the bound session\'s own pages' },
  { name: 'vision_back', class: 'browser', servedToRemote: true, args: `none; ${OWN_PAGE}` },
  { name: 'vision_forward', class: 'browser', servedToRemote: true, args: `none; ${OWN_PAGE}` },
  { name: 'vision_reload', class: 'browser', servedToRemote: true, args: `none; ${OWN_PAGE}` },
  { name: 'vision_scroll', class: 'browser', servedToRemote: true, args: `direction (up, down, left or right) and pixels, both optional; ${OWN_PAGE}` },
  { name: 'vision_setViewport', class: 'browser', servedToRemote: true, args: `width and height, and deviceScaleFactor, optional; ${OWN_PAGE}` },
  { name: 'open_in_app_browser', class: 'browser', servedToRemote: true, args: 'url: http or https only, and not an address of this computer\'s own (localhost and the like are refused: the browser is this computer\'s); sessionId, optional, and only the bound session (decideAgentBrowserPush)' },
  // Offered to the Ask Conductor session alone (ask-conductor/app-state-tool.ts
  // offerAppStateTool), which runs on this computer: no remote session has it.
  { name: 'app_state', class: 'local', servedToRemote: false, args: 'none; the bound session must be the Ask Conductor session' },
  { name: 'canvas_snapshot', class: 'canvas', servedToRemote: true, args: 'canvasId, versionId and scope, optional: only a canvas the bound session owns' },
  { name: 'canvas_render', class: 'canvas', servedToRemote: true, args: 'mode (design or plan); the page as html inline (htmlPath is refused: a file the session wrote on its machine is not read here, and uat serves a built directory of this computer only); the bound session\'s own canvas' },
  { name: 'canvas_review', class: 'canvas', servedToRemote: true, args: 'a review of the bound session\'s own canvas, by its id' },
  { name: 'canvas_resolve', class: 'canvas', servedToRemote: true, args: 'notes of a review of the bound session\'s own canvas, by their ids' },
  { name: 'canvas_verdict', class: 'canvas', servedToRemote: true, args: 'a review of the bound session\'s own canvas, by its id, and the verdict' },
  { name: 'canvas_version_verdict', class: 'canvas', servedToRemote: true, args: 'a version of the bound session\'s own canvas, by its id, and the decision' },
  { name: 'canvas_pick', class: 'canvas', servedToRemote: true, args: 'the bound session\'s own canvas only' },
  { name: 'canvas_complete', class: 'canvas', servedToRemote: true, args: 'the bound session\'s own canvas only' },
  { name: 'canvas_inbox', class: 'canvas', servedToRemote: true, args: 'the bound session\'s own decisions only' },
] satisfies RemoteToolRow[])

/** Whether `name` is served to a session on another machine by `list`. */
export function servedToRemote(list: readonly RemoteToolRow[], name: string): boolean {
  return list.some((r) => r.name === name && r.servedToRemote)
}

/** Why the gate did not register `name` for a remote session, for the log. */
export function remoteToolRefusal(list: readonly RemoteToolRow[], name: string): string {
  return list.some((r) => r.name === name)
    ? `${name} is not served to a session on another machine (the remote tool list)`
    : `${name} has no row on the remote tool list, so a session on another machine is not served it`
}
