/**
 * Where a session's context meter takes its reading from, for the meter that
 * shows how much context is USED (the status strip's bar and "N / window",
 * and the sidebar card's figure, all read the one session record).
 *
 * planning #508: a Claude Code or Codex session's reading is its status
 * line's alone, applied as one (statusContextReading); its terminal text is
 * never one (terminalTextIsContextSource). Only a terminal-only session's
 * text is still read (readContextPercent), as it was.
 *
 * The terminal's text (P3.8 round 3, CM): a CLI that prints "N% context left"
 * (or "N% remaining") gives the share LEFT, so it reads as 100 - N used;
 * "N% context", "N% used", "N% ctx", "context: N%" and "N% | $" read as used,
 * as they always have. A figure outside 0-100 is a match with no reading.
 */
import type { StatuslineData } from '../../../shared/types'

/**
 * Whether a session's terminal text may give its context meter a reading
 * (planning #508): only a terminal-only session's.
 *
 * A Claude Code or Codex session reports its context through its status line
 * (Claude Code's context_window, through the bridge; Codex's rollout, through
 * its telemetry) as one reading: the share used, the tokens and the window it
 * was measured against. Its terminal never carries that reading. The bridge
 * prints one space where Claude Code's own status line would be
 * (providers/claude/statusline.ts), so a figure in a Claude Code terminal is
 * the conversation's: a reply, a sub-agent's or a workflow agent's output, a
 * pasted page. Taking "100% used" from such text painted 100% beside
 * "194k / 1.0m" until the next status line put 19% back. Codex's footer
 * ("N% context left") is a second reading, against Codex's own baseline, and
 * once before read as a full, red meter (wp2 completion plan, VM S5).
 */
export function terminalTextIsContextSource(view: { shellOnly?: boolean }): boolean {
  return view.shellOnly === true
}

/** The context fields of a session record, as one reading sets them. */
export interface StatusContextReading {
  contextPercent: number
  /** The tokens the share was measured from; undefined clears an older count. */
  inputTokens: number | undefined
  contextWindowSize?: number
}

/**
 * The context reading a status line update carries, as one (planning #508):
 * the share used, the tokens and the window, all from that one update, so the
 * strip's "N / window", its bar and the card's figure never mix two readings.
 *
 * Null when the update carries no reading, and the session keeps its last
 * good one: no share (Claude Code: no messages yet), a share outside 0-100,
 * or a share whose window is missing or not a size. A share is never shown
 * against a guessed window, nor beside an earlier update's tokens and window.
 *
 * A share of 0 needs no window (nothing used is nothing of any window): Codex
 * sends one when it lets a conversation go (providers/codex/telemetry.ts,
 * release). The last window stays beside it.
 */
export function statusContextReading(
  data: Pick<StatuslineData, 'contextUsedPercent' | 'contextWindowSize' | 'inputTokens'>,
): StatusContextReading | null {
  const used = data.contextUsedPercent
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) return null
  const window = data.contextWindowSize
  const hasWindow = typeof window === 'number' && Number.isFinite(window) && window > 0
  if (!hasWindow && used !== 0) return null
  const t = data.inputTokens
  const inputTokens = typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : undefined
  return hasWindow ? { contextPercent: used, inputTokens, contextWindowSize: window } : { contextPercent: used, inputTokens }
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
