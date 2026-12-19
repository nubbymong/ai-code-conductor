/** Detect whether the PTY data shows Claude's TUI is running.
 *  Strict mode (any phase): long box-drawing rules `╭─{5,}` or `╰─{5,}`.
 *  Lenient mode (after claudeSent): single-dash markers + `❯` glyph + vertical bars.
 */
export function detectClaudeUi(data: string, claudeSent: boolean): boolean {
  if (/╭─{5,}|╰─{5,}/.test(data)) return true
  if (claudeSent && /[╭╰┃│]|❯/.test(data)) return true
  return false
}
