/**
 * Where a session's context meter takes its reading from, for the meter that
 * shows how much context is USED (the status strip's figure, bar and
 * percentage, and the sidebar card's percentage and meter, all read the one
 * session record).
 *
 * planning #508: the status line is the ONLY writer of that reading, applied
 * as one (statusContextReading). The share is the tokens over the level the
 * conversation fills up to (planning #525): Claude Code's auto-compact level
 * where the session has one below its window, so 100% is where Claude Code
 * compacts, else the full window. The strip's figure names both,
 * "258k / 400k (1.0m)" (tokens / level (window)), or "258k / 1.0m" when there
 * is no level. Claude Code 2.1.336 sends context_window.used_percentage as the
 * share of its auto-compact window (Fable 5.2: 400k of its 1.0m, under an
 * experiment) and names that window nowhere, so the level is worked out from
 * the shares and tokens it sends (autoCompactLevel.ts). The share itself is
 * measured here from the tokens, not taken as sent (planning #524): the sent
 * share is a whole percent, and before 2.1.336 it was of the full window.
 *
 * A session's terminal text is never a reading:
 * a Claude Code or Codex session reports its context through its status line
 * (Claude Code's context_window, through the bridge; Codex's rollout, through
 * its telemetry), and a terminal-only session shows no context figure
 * anywhere (the strip returns early for it and the card hides the figure and
 * the meter row), so a share read from its text would be written and never
 * seen.
 *
 * The bridge prints one space where Claude Code's own status line would be
 * (providers/claude/statusline.ts), so a figure in a Claude Code terminal is
 * the conversation's: a reply, a sub-agent's or a workflow agent's output, a
 * pasted page. Taking "100% used" from such text painted 100% beside
 * "194k / 1.0m" until the next status line put 19% back. Codex's footer
 * ("N% context left") is a second reading, against Codex's own baseline, and
 * once before read as a full, red meter (wp2 completion plan, VM S5).
 *
 * readContextPercent still recognises a context-shaped figure in the text
 * (P3.8 round 3, CM: "N% context left" or "N% remaining" is the share LEFT, so
 * it reads as 100 - N used; "N% context", "N% used", "N% ctx", "context: N%"
 * and "N% | $" read as used; a figure outside 0-100 is a match with no
 * reading). The view uses the match only as the trigger of its cost and limit
 * parse, as it always did, and sets no context share from it. That parse sets
 * a terminal-only session's figures alone (terminalTextIsStatusSource).
 */
import type { StatuslineData } from '../../../shared/types'

/**
 * Whether a session's terminal text may set its cost and its 5h and 7d
 * figures (planning #508): only a terminal-only session's. An agent session
 * takes them from its status line alone, as it takes its context share, and
 * every agent session the app sets up has one that carries them:
 *
 * - Claude Code on this computer: the bridge's update
 *   (providers/claude/statusline.ts: cost.total_cost_usd and
 *   rate_limits.five_hour / seven_day, the usage gather filling a gap).
 * - Claude Code over SSH on the usual path: the remote shim's update, by the
 *   /status tunnel or the CMSTATUS sentinel (providers/claude/ssh-shim.ts),
 *   the same fields.
 * - Claude Code through the session helper: claudeRemoteStatusLine
 *   (providers/claude/remote-launch.ts), the same fields.
 * - Codex on this computer: its rollout telemetry
 *   (providers/codex/telemetry.ts): the cost from this computer's price list,
 *   the 5h and 7d from the validated allowance (withAllowance).
 * - Codex on another machine, through the helper only (remote-helper/route.ts):
 *   codexRemoteStatusLine gives the 5h and 7d and, by design, no cost. Codex
 *   shows no dollar figure of its own, so a "$" in its terminal is never its
 *   cost either.
 *
 * None of those figures is printed into an agent's terminal (the bridge and
 * the shim print one space, the helper's status mode prints nothing), so a
 * "$5" or "5h: 80%" there is the conversation's: a reply, an agent's output, a
 * page under review. Taking it painted the session's cost and its 5h and 7d
 * bars with another thing's figures until the next status line.
 *
 * An agent session has no status line from the app when the user switched it
 * off (Settings, Status line: "When off, only the session controls remain";
 * the same switch turns off the SSH shim's line), when it could not be set up
 * (the deployed script failed its start check, or the resources or home
 * folder path holds a character the shell reads as more than a path:
 * launchStatuslineSetting returns undefined or null, each in a warning), or on
 * an SSH tab the user Skipped ("Manage manually", no auto writes) and runs
 * claude by hand. Its only source for these figures is then a status line of
 * the user's own. Accepted: the user chose it, or it is a warned fault or a
 * manual mode; the user's own line has no fixed format and sits among the
 * conversation's text; and the context share is not read from it either (see
 * the head of this file).
 */
export function terminalTextIsStatusSource(view: { shellOnly?: boolean }): boolean {
  return view.shellOnly === true
}

/** The context fields of a session record, as one reading sets them. */
export interface StatusContextReading {
  /**
   * The share used, 0-100, unrounded: inputTokens over the auto-compact level
   * where there is one (autoCompactLevel), else over contextWindowSize, when
   * the update carries tokens above 0 and a window; else the share the update
   * sent (statusContextReading). The views show it as a whole percent and
   * colour it by that whole percent.
   */
  contextPercent: number
  /**
   * The tokens the share was measured from, the strip's "N" in
   * "N / level (window)" or "N / window": the tokens occupying the window, so
   * N and the share are one reading. Claude Code: the current usage's input +
   * cache creation + cache read (statusline.ts). Codex: the last request's
   * prompt + output (contextTokensInWindow), not its cumulative total.
   * Undefined clears an older count.
   */
  inputTokens: number | undefined
  contextWindowSize?: number
  /**
   * Claude Code's auto-compact level for the session, in tokens, where it is
   * below the window (autoCompactLevel.ts): the share is of it, and the strip
   * names it between the tokens and the window. Undefined, with a window,
   * clears an older level: the share is then of the window. Set with the
   * window, so a level is never shown beside another update's window.
   */
  autoCompactLevel?: number
}

/**
 * The context reading a status line update carries, as one (planning #508):
 * the share used, the tokens, the window and the level, all from that one
 * update, so the strip's figure, its bar and percentage, and the card's
 * percentage and meter never mix two readings.
 *
 * When the update carries tokens above 0 and a window, the share is the
 * tokens over the session's auto-compact level (planning #525), the level the
 * session's updates so far name (autoCompactLevel, passed in), or over the
 * window when they name none, capped at 100. The share the update sent is not
 * the reading (planning #524): it is a whole percent, and it only helps work
 * out the level. Claude Code 2.1.336 sends it as the share of the auto-compact
 * level, which can be smaller than context_window_size: an experiment sets
 * Fable 5.2's to 400k of its 1.0m, so 257,958 tokens come as 64, and the meter
 * shows 64% beside "258k / 400k (1.0m)", 100% being where Claude Code
 * compacts. Before 2.1.336, and with auto-compact off, it was the same tokens
 * over the window, rounded: no level, so the meter reads as it did then.
 * Codex's producers send these tokens over the window as their share
 * (providers/codex/telemetry.ts, remote-status.ts), which never names a level,
 * so a Codex share is the one it sent, to the last digit.
 *
 * With no tokens, the share the update sent is the reading. Null when the
 * update then carries no reading, and the session keeps its last good one: no
 * share (Claude Code: no messages yet, when it sends no tokens either), a
 * share outside 0-100, or a share whose window is missing or not a size. A
 * share is never shown against a guessed window, nor beside an earlier
 * update's tokens and window.
 *
 * A share of 0 needs no window (nothing used is nothing of any window): Codex
 * sends one when it lets a conversation go (providers/codex/telemetry.ts,
 * release). The last window, and the last level, stay beside it.
 */
export function statusContextReading(
  data: Pick<StatuslineData, 'contextUsedPercent' | 'contextWindowSize' | 'inputTokens'>,
  autoCompactLevel?: number,
): StatusContextReading | null {
  const window = data.contextWindowSize
  const hasWindow = typeof window === 'number' && Number.isFinite(window) && window > 0
  const t = data.inputTokens
  const inputTokens = typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : undefined
  const level = hasWindow && typeof autoCompactLevel === 'number' && autoCompactLevel > 0 && autoCompactLevel < window
    ? autoCompactLevel
    : undefined
  let used: number
  if (hasWindow && inputTokens !== undefined && inputTokens > 0) {
    used = Math.min(100, (inputTokens / (level ?? window)) * 100)
  } else {
    const sent = data.contextUsedPercent
    if (typeof sent !== 'number' || !Number.isFinite(sent) || sent < 0 || sent > 100) return null
    if (!hasWindow && sent !== 0) return null
    used = sent
  }
  return hasWindow
    ? { contextPercent: used, inputTokens, contextWindowSize: window, autoCompactLevel: level }
    : { contextPercent: used, inputTokens }
}

/** The terminal's control sequences removed, as the context reading needs. */
export function stripTerminalControls(data: string): string {
  return data
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b[()][A-Z0-9]/g, '')
    .replace(/\x1b[=>]/g, '')
}

const LEFT_RE = /(\d+(?:\.\d+)?)%\s*(?:of\s+)?(?:(?:the\s+)?context\s+)?(?:left|remaining)\b/i
const USED_RES = [
  /(\d+(?:\.\d+)?)%\s*(?:context|of context|used|ctx)/i,
  /context[:\s]+(\d+(?:\.\d+)?)%/i,
  /(\d+(?:\.\d+)?)%\s*\|\s*\$/i,
]

/** The context used, from text: null when the text carries no figure, else
 *  the used share (null when the figure is out of range). */
export function readContextPercent(text: string): { used: number | null } | null {
  const left = LEFT_RE.exec(text)
  if (left) {
    const pct = parseFloat(left[1])
    return { used: pct >= 0 && pct <= 100 ? 100 - pct : null }
  }
  for (const re of USED_RES) {
    const m = re.exec(text)
    if (m) {
      const pct = parseFloat(m[1])
      return { used: pct >= 0 && pct <= 100 ? pct : null }
    }
  }
  return null
}
