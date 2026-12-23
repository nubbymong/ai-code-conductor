/**
 * P3.12 (row 31; left by P3.4): what the onboarding Transparency page's
 * "Index conversation logs" card says is indexed, by the assistants in use:
 * Claude Code's transcripts, Codex's (each Codex account's sessions folder),
 * or both. With Claude Code alone (or neither) it names Claude's. P3.16a (U2):
 * it names what reads the index (the Logs page) and says that Tokenomics has an
 * index of its own that the switch does not change. 2.1.3-beta.34 (lane MB):
 * the Memory page v2 no longer reads it (its recent-sessions rail is gone).
 */
export function logIndexTransparencyText(on: { claude: boolean; codex: boolean }): string {
  const tail = 'Indexing is local; turning it off stops it at once, and turning it on applies to sessions started after.'
  // Tokenomics is not fed by this index: it keeps its own (app knowledge, privacy).
  const own = 'Tokenomics reads them with an index of its own, which this switch does not change.'
  if (on.codex && !on.claude) {
    return `Powers the Transcripts page by indexing Codex's own transcripts (each Codex account's sessions folder). ${own} ${tail} Your conversations stay in Codex's files either way.`
  }
  if (on.codex && on.claude) {
    return `Powers the Transcripts page by indexing Claude's own transcripts (~/.claude/projects) and Codex's (each Codex account's sessions folder). ${own} ${tail} Your conversations stay in their own files either way.`
  }
  return `Powers the Transcripts page by indexing Claude's own transcripts (~/.claude/projects). ${own} ${tail} Your conversations stay in Claude's files either way.`
}
