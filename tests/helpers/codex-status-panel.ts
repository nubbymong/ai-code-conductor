/**
 * The screen Codex 0.180.0's /status leaves (a CI recording of the real CLI,
 * codex-cli conformance): a panel over the composer, with its own key hints on
 * the bottom row. The recording drops blank rows; they are put back here, as a
 * terminal holds them.
 */
const G = '\u203a'
const B = '\u2022'
const D = '\u00b7'
const PARTY = '\u{1F389}'
const BLOCK = '\u2588'.repeat(20)

export const STATUS_PANEL_ROWS: readonly string[] = [
  `  Worked for <1s ${B} 02:34`,
  '',
  `${G} p11 probe ann-door-emoji-1 party ${PARTY}x done`,
  '  second line',
  '',
  `${B} p11 ok`,
  '',
  `  Worked for <1s ${B} 02:34`,
  '',
  `  >_ Session status${' '.repeat(91)}v0.180.0`,
  '',
  '   Overview   Configuration   Session',
  '',
  `  Model:               GPT-5.5 (reasoning medium, summaries auto)`,
  '  Token usage:         88 total  (80 input + 8 output)',
  `  Context window:      [${BLOCK}] 100% left (11 used / 258K)`,
  '  Limits:              not available for this account',
  '',
  `  \u2190/\u2192 tabs ${D} \u2191/\u2193/j/k select ${D} c copy all ${D} esc close`,
]
