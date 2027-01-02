/**
 * The one bound for an effort word that comes from a machine (2.1.3-beta.42, PARI42 PR 7).
 *
 * The effort of a session on another machine arrives in a status that machine wrote, so it is untrusted text. It is bounded by its
 * SHAPE and not by a list of the words known today: the local status line passes a level on unchanged, and effort-tracker.ts passes an
 * unknown level on to the strip (a fixed set re-creates its documented restore crash), so a level an assistant adds later must reach a
 * tab on a machine as it reaches a local one, and the strip shows an unknown word as it is.
 *
 * The shape: a lower-case letter, then letters, digits, `_` or `-`, 32 characters at most. Every word either assistant names today
 * fits it (Claude Code: low, medium, high, xhigh, max, ultracode; Codex: none, minimal, low, medium, high, xhigh, max, ultra;
 * tests/unit/providers/effort-word-bound.test.ts reads the registry and Codex's list, and holds its copy of Claude Code's list to the type the app uses). The first character is a letter and never a dash,
 * because the word the strip last showed can be given back to a CLI on a command line when a session is restored, so it can never read
 * as an option, and it holds no space, quote, sign or control character.
 *
 * Both remote mappings call `effortWord` (providers/claude/remote-launch.ts, providers/codex/remote-status.ts): one way of deciding
 * what an untrusted effort word is. A third assistant's mapping calls it too. Pure, with no Electron and no Node module.
 */
export const EFFORT_WORD_MAX = 32

export const EFFORT_WORD_RE = new RegExp(`^[a-z][a-z0-9_-]{0,${EFFORT_WORD_MAX - 1}}$`)

/** The word as it is when it is a short plain word, else undefined (any other type, a longer or odder string). */
export function effortWord(value: unknown): string | undefined {
  return typeof value === 'string' && EFFORT_WORD_RE.test(value) ? value : undefined
}
