/**
 * 2.1.3-beta.31 (lane L19, fix round): how a shell's end is read for a piece
 * of the probe's text that was cut (probe-on-stdin-shells.test.ts, CI only).
 *
 * The probe's text is one brace group on one line (scripts.ts scriptInput),
 * and a shell reads a whole line before it runs any of it. So a start of the
 * text (the group is never closed) and a rest of it (its closing brace has
 * none open) are each stopped by the shell's parser, before one piece of the
 * line runs. What shows it:
 *
 * - a rest (it begins at one of the probe's own reads, and the text defines
 *   `r` and `no` at its start): the shell names a SYNTAX ERROR, at the closing
 *   brace. Without it, a rest whose pieces ran would also print no answer and
 *   also exit non-zero (`r: not found`, 127), so "no answer and a non-zero
 *   exit" alone does not tell the two apart;
 * - a start: the shell says it stopped (a syntax error, or an unexpected end
 *   of file inside a quote, which bash says without the words "syntax error"
 *   at first);
 * - both: a non-zero exit, and no "not found" line, which a piece that ran
 *   against a function the cut left out would print.
 *
 * The text holds neither "not found" nor "syntax error" (probe-on-stdin.test.ts
 * pins it), so a shell that prints the line it stopped at (bash does) does not
 * put those words there.
 */

export type Cut = 'start' | 'rest'

/** Null when the shell's end is one of a parser that stopped the cut text before
 *  running any of it; otherwise a sentence for the failing row, saying what the
 *  end showed instead. `status` is null when the shell was killed or never started. */
export function parserStopped(cut: Cut, status: number | null, stderr: string): string | null {
  if (status === null) return 'the shell did not end by itself'
  if (status === 0) return 'the shell ended with exit 0: the cut text ran to its end'
  if (/not found/i.test(stderr)) return `the shell ran a piece of the cut text (it said "not found"): ${stderr.slice(0, 200)}`
  if (stderr.trim() === '') return 'the shell ended with a non-zero exit and said nothing, so nothing shows its parser stopped it'
  if (cut === 'rest' && !/syntax error/i.test(stderr)) return `the shell's end for a rest is not a syntax error: ${stderr.slice(0, 200)}`
  return null
}
