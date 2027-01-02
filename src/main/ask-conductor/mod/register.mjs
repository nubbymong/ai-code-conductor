// The Ask Conductor mod: the hooks module.
// (2.1.3-beta.34, the approved "Ask Conductor with mods" v2, canvas 5811407c.)
//
// Loaded for the Ask Conductor session alone: the app hands Claude Code this
// folder in that session's own environment (CLAUDE_CODE_PLUGIN_DIRS), and in
// no other session's; nothing is written to the user's Claude Code folder.
//
// What it changes, all read only:
//  - the welcome: the app's mark in cells, and Ask Conductor's lines beside it;
//  - the spinner's word (Conducting) and the empty prompt's placeholder
//    (Ask Conductor);
//  - a band above the prompt: machines online, helpers healthy or needing a
//    check, accounts by weekly band, and whether that is live;
//  - /machines and /accounts, each a pane above the prompt (Esc closes it,
//    and the command again closes it);
//  - the transcript's row under the model's app_state call: one line of
//    figures (3 machines · 3 helpers · 10 accounts) in place of the tool's
//    raw answer; the full answer under ctrl+o, as the engine draws it.
// Its data is the Conductor MCP server's read-only app_state tool, read every
// few seconds; the mod writes nothing and runs nothing. It draws nothing
// under the prompt and leaves the hint line alone (view.mjs says why). The
// app's version for the welcome is written with the mod (app.mjs), so the
// welcome names it before the first read answers.
import { APP_NAME, APP_VERSION } from './app.mjs'
import {
  LIVE_MS, MARK_CELLS, MARK_COLUMNS, MARK_ROWS, PLACEHOLDER, REFRESH_MS, SPINNER_WORD,
  accountsRows, bandRows, machinesRows, stateOf, toolResultRow, welcomeLines,
} from './view.mjs'

const SERVER = 'conductor'
const TOOL = 'app_state'
/** The tool as the model calls it: the name its transcript row carries. */
const TOOL_NAME = 'mcp__conductor__app_state'
const MACHINES = 'machines'
const ACCOUNTS = 'accounts'

/** The ends after which nothing of this load runs on: the person left, the
 *  process stopped or restarts itself (other), or the mod was turned off
 *  (unload). A /clear or a resume goes on in the same process under another
 *  session id and raises no session.start again, so the reads go on through
 *  it; so does an end this list does not name. */
const STOPS = new Set(['prompt_input_exit', 'other', 'unload'])

/** The width a site's tree is laid out in, as terminal columns: the site's
 *  own body (bodyColumns: what the engine sizes a band or a pane to, the
 *  transcript's column beside a docked pane) and the engine's cells beside
 *  it; the viewport's where the site gives no body; else 80. */
function columnsOf(e, extra) {
  const body = e && e.props && typeof e.props.bodyColumns === 'number' ? e.props.bodyColumns : null
  if (body !== null) return body + extra
  return e && e.viewport && typeof e.viewport.columns === 'number' ? e.viewport.columns : 80
}

/** Rows of spans as the engine's elements: one Text a row, a Text a span. */
function draw(T, rows) {
  // Only the props a span sets: an absent one is the engine's default.
  const span = (s) => T.Text({
    ...(typeof s.c === 'string' ? { color: s.c } : {}),
    ...(s.dim === true ? { dimColor: true } : {}),
    ...(s.bold === true ? { bold: true } : {}),
    children: s.t,
  })
  return T.Box({ flexDirection: 'column', children: rows.map((row) => T.Text({ wrap: 'truncate', children: row.map(span) })) })
}

// Claude Code's validator follows `$` statically: a hook may hand it only to
// a function declared at the top of this file (or one imported from the
// mod's own files). So the helpers that take `$` live here, and a load's
// state is the object `register` makes and hands them.

/** Whether what the last read answered is still live at `now`. */
function isLive(s, now) {
  return s.held !== null && s.held.live && now - s.heldAt <= LIVE_MS
}

/** One read of app_state into the load's state; the band redrawn when it
 *  changed, or when its live mark has just gone. */
async function refresh($, s) {
  let changed = false
  try {
    const r = await $.mcp.call(SERVER, TOOL, {})
    const block = r && Array.isArray(r.content) ? r.content.find((b) => b && b.type === 'text' && typeof b.text === 'string') : null
    const value = block ? JSON.parse(block.text) : null
    if (value && value.ok === true) {
      s.heldAt = await $.clock.now()
      if (block.text !== s.heldText) { s.heldText = block.text; s.held = stateOf(value); changed = true }
    }
  } catch {
    // Not read this time (the server not connected yet, or the app shut):
    // the last value stays, and its live mark goes once it is old.
  }
  if (changed || (s.held !== null && !isLive(s, await $.clock.now()))) $.ui.invalidate('ui.render')
}

/** A pane opens closing on Esc (the app starts Claude Code with the mouse
 *  off, so the frame's close mark is not there to click); the command again
 *  closes a pane that is shown. An open or a close another mod's hook
 *  refuses leaves the pane as it was: the command is not a failed one. */
async function togglePane($, id, title) {
  let shown = false
  try { shown = (await $.ui.panes()).some((p) => p && p.id === id && p.isShown !== false) } catch { shown = false }
  try {
    if (shown) await $.ui.close({ id })
    else await $.ui.open({ id, title, closeOnEscape: true })
  } catch {
    // Refused: nothing to show, nothing to say.
  }
  return {}
}

export const register = (on) => {
  // This load's state: what the last read answered, and when; the text it
  // compared by; the read timer.
  const s = { held: null, heldAt: 0, heldText: '', timer: null }

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: MACHINES, description: 'Show the machines, their helpers and sessions (read only)' })
    await $.command.register({ name: ACCOUNTS, description: 'Show the accounts by their weekly use (read only)' })
    if (s.timer) s.timer.cancel()
    s.timer = $.clock.every(REFRESH_MS, () => { void refresh($, s) })
    void refresh($, s)
    return next(e)
  })

  on('session.end', ($, e, next) => {
    if (s.timer && e && STOPS.has(e.reason)) { s.timer.cancel(); s.timer = null }
    return next(e)
  })

  // These two answer for themselves (no `next`), so Claude Code's validator
  // wants each registration to say what it answers should the hook fail: an
  // empty answer, the pane as it was.
  on('command.run', { command: MACHINES }, ($) => togglePane($, MACHINES, 'Machines')).catch(() => ({}))

  on('command.run', { command: ACCOUNTS }, ($) => togglePane($, ACCOUNTS, 'Accounts')).catch(() => ({}))

  on('ui.render', { component: 'Placeholder' }, ($, e, next) => next({ ...e, props: { ...e.props, text: PLACEHOLDER } }))

  on('ui.render', { component: 'Spinner' }, ($, e, next) => next({ ...e, props: { ...e.props, word: SPINNER_WORD } }))

  on('ui.render', { component: 'Welcome' }, ($, e, next) => {
    // A copy of the header (the resume preview, an export) keeps the engine's.
    if (!e.props || e.props.isLive !== true) return next(e)
    const T = $.ui.resolve(e)
    const lines = welcomeLines(e.props, APP_VERSION || (s.held ? s.held.app : ''), APP_NAME)
    return T.Box({
      flexDirection: 'row',
      paddingLeft: 1,
      children: [
        T.Raster({ key: 'aicc-mark', columns: MARK_COLUMNS, rows: MARK_ROWS, cells: MARK_CELLS }),
        T.Box({ flexDirection: 'column', marginLeft: 2, paddingTop: 1, children: [draw(T, lines)] }),
      ],
    })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!e.props || e.props.hasSurvey === true || s.held === null) return next(e)
    const rows = bandRows(s.held, columnsOf(e, 5), isLive(s, await $.clock.now()))
    if (!rows) return next(e)
    return draw($.ui.resolve(e), rows)
  })

  on('ui.render', { component: 'Pane', requestId: MACHINES }, ($, e) => draw($.ui.resolve(e), machinesRows(s.held, columnsOf(e, 4))))

  on('ui.render', { component: 'Pane', requestId: ACCOUNTS }, ($, e) => draw($.ui.resolve(e), accountsRows(s.held, columnsOf(e, 4))))

  // The model's app_state call in the transcript: its result as one row of
  // figures. The full row under ctrl+o (expanded), an error, or an answer
  // that is not the app's state: the engine's own.
  on('ui.render', { component: 'ToolResult', props: { tool: TOOL_NAME } }, ($, e, next) => {
    const p = e.props
    if (!p || p.tool !== TOOL_NAME || p.isErrored === true || p.isExpanded === true) return next(e)
    const row = toolResultRow(p.output)
    return row ? draw($.ui.resolve(e), [row]) : next(e)
  })
}
