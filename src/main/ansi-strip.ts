/**
 * Escape sequences stripped from text, so a reader that looks at its TEXT sees
 * only text.
 *
 * Its readers: pty-manager.ts's early-exit watch for the bundled ConPTY
 * (watchBundledConptyEarlyExit: did the session draw anything visible before it
 * ended), and log-clean.ts, which takes out the complete sequences only
 * (stripCompleteAnsi). It was written for the old SSH path's sentinel parsers
 * (deleted in 2.1.3-beta.40), after the 2026-08-27 incident in which ConPTY,
 * which re-encodes the whole byte stream, glued its own escape sequences
 * (window-title OSC, cursor CSIs) between a sentinel's last token and its
 * line terminator, so an end-anchored match saw escape bytes in its capture.
 * Stripping is the right layer (vs. loosening a regex): the match stays
 * strict and the text can no longer hold escape bytes by construction.
 *
 * The classes mirror providers/claude/ui-detection.ts's strip (kept separate
 * there by design, dependency-free), with two deviations that matter for an
 * ACCUMULATED MULTI-LINE buffer rather than a single prompt line:
 *   - OSC/DCS string bodies also abort on `\r`/`\n` (`[^\x07\x1b\r\n]*`): a
 *     real title OSC never contains a newline, and without the abort an
 *     UNTERMINATED introducer earlier in the buffer + any later BEL would
 *     swallow the line sitting between them.
 *   - The trailing-partial rule only drops an unterminated escape on the
 *     LAST line (`\x1b[^\r\n]*$`), so a stray mid-buffer ESC cannot erase a
 *     complete line that follows it.
 *
 * NEGATED classes, not lazy dot-alls: `[\s\S]*?` with an alternation
 * terminator is O(n²) on a flood of unterminated introducers (the ReDoS class
 * an adversarial review measured at ~1s of main-thread stall per 64KB chunk).
 * These are linear.
 */
const CSI_SEQ = /\x1b\[[\x20-\x3f]*[\x40-\x7e]/g
const OSC_SEQ = /\x1b\][^\x07\x1b\r\n]*(?:\x07|\x1b\\)/g
const DCS_APC_PM_SEQ = /\x1b[P_X^][^\x07\x1b\r\n]*(?:\x07|\x1b\\)/g
// nF escapes: ESC + one or more intermediate bytes (0x20-0x2f) + a final byte
// (0x30-0x7e). This is the charset-designation family — `\x1b(B` (ASCII),
// `\x1b(0` (line-drawing), `\x1b)0`, `\x1b#8` — which conhost emits after SGR
// resets when a status bar redraws, so this family lands in exactly the glued
// position the CSI/OSC strip targets (adversarial review, 2026-08-27, two
// independent attackers).
const NF_ESC_SEQ = /\x1b[\x20-\x2f]+[\x30-\x7e]/g
// Two-byte Fe/Fp/Fs escapes: ESC + a single final byte, EXCLUDING the bytes
// that introduce the multi-byte forms already handled above — `[` (CSI, 0x5b),
// `]` (OSC, 0x5d), `P` (DCS, 0x50), `X` (SOS, 0x58), `^` (PM, 0x5e), `_` (APC,
// 0x5f). Covers `\x1b7`/`\x1b8` (save/restore cursor), `\x1bM`/`\x1bD`/`\x1bE`,
// `\x1bc` (reset), `\x1b=`/`\x1b>` (keypad) — the cursor-save/restore pair
// conhost brackets a repaint with.
const FE_ESC_SEQ = /\x1b[\x30-\x4f\x51-\x57\x59\x5a\x5c\x60-\x7e]/g
const TRAILING_PARTIAL_ESC = /\x1b[^\r\n]*$/

/** The complete sequences alone: of an unfinished one the text stays, for a
 *  reader that gets no more of it. */
export function stripCompleteAnsi(data: string): string {
  // Multi-byte forms first (each is anchored on its own introducer, so order
  // is not strictly required — a two-byte final can never match an introducer
  // byte — but stripping the long forms first keeps the two-byte pass from
  // ever seeing a stray introducer).
  return data
    .replace(OSC_SEQ, '')
    .replace(DCS_APC_PM_SEQ, '')
    .replace(CSI_SEQ, '')
    .replace(NF_ESC_SEQ, '')
    .replace(FE_ESC_SEQ, '')
}

/** A chunk of terminal output, whose unfinished last sequence goes too. */
export function stripAnsiForSentinel(data: string): string {
  return stripCompleteAnsi(data).replace(TRAILING_PARTIAL_ESC, '')
}
