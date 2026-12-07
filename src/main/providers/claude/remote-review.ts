// 2.1.3-beta.25 plan phase 4 (nubbymong/aicc_planning#482): a Claude Code
// review on another machine, the one a remote Codex session runs on (core's
// ProviderRemoteReview), the mirror of the Codex package's remote-review.ts.
// Pure: it starts nothing and reads no file. Core runs Claude Code there
// through the session helper's one-shot run mode, on that machine's own
// Claude Code sign-in, and names no flag of it; this says what Claude Code's
// argv is there and how its output and its version read, with the same rules
// as a review on this computer:
//
// - the argv is ADR-031's, the review constant and the two allow-listed
//   values (review.ts claudeReviewArgs), the same bytes as here: read-only
//   (`--restricted`, the file-reading tools only, no MCP server, no
//   transcript), the request on standard input;
// - the output is read by the same reader as here (review.ts
//   parseClaudeResult), the models it names as having answered included;
// - the version by discovery.ts, and the oldest one this app's review argv
//   was checked against (CLAUDE_MIN_MANAGED_CLI_VERSION). A Check reads the
//   version there by it (machines.ts, `claude --version` from the lookup its
//   path came from), and a review there is refused while that version is
//   unread or older (claude-review-remote.ts).
//
// Claude Code lists no models to read on the machine: a review there takes
// this app's own Claude model list (no modelListRead).
import type { ProviderRemoteReview } from '../core'
import { compareVersions } from '../../../shared/version-order'
import { parseClaudeVersion } from './discovery'
import { CLAUDE_MIN_MANAGED_CLI_VERSION } from './managed-launch'
import { claudeReviewArgs, parseClaudeResult } from './review'
import { CLAUDE_CONFIG_VAR } from './remote-launch'

export const claudeRemoteReview: ProviderRemoteReview = Object.freeze({
  program: 'claude',
  minVersion: CLAUDE_MIN_MANAGED_CLI_VERSION,
  parseVersion: (line: string) => parseClaudeVersion(line),
  // 2.1.3-beta.30 (lane L8 part 2, part 1's open point 4): a Windows Check
  // asks Claude Code itself for that line, through the session helper's run
  // mode, in a fresh config folder (its probe there reads no version).
  versionWords: Object.freeze(['--version']),
  versionConfigVariable: CLAUDE_CONFIG_VAR,
  tooOld: (version: string) => compareVersions(version, CLAUDE_MIN_MANAGED_CLI_VERSION) < 0,
  args: (choice: { model?: string; effort?: string }) => claudeReviewArgs(choice),
  readOutput: (stdout: string) => {
    const r = parseClaudeResult(stdout)
    if (!r) return { text: null }
    return {
      text: r.text,
      ...(r.usage ? { usage: r.usage } : {}),
      ...(r.error !== undefined ? { error: r.error } : {}),
      ...(r.models ? { models: r.models } : {}),
    }
  },
})
