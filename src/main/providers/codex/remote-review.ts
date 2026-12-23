// 2.1.3-beta.21: a Codex review on another
// machine, the one a remote session runs on (core's ProviderRemoteReview).
// Pure: it starts nothing and reads no file. Core runs Codex there through
// the session helper's one-shot run mode, on that machine's own sign-in
// (owner default Q10), and names no flag of it; this says what Codex's argv
// is there and how its output, its version and its model list read, with the
// same rules as a review on this computer:
//
// - the argv is ADR-031's, the review constant and the two allow-listed
//   values (cli-runner.ts codexReviewArgs), given as a review here gives them
//   to a Codex of that version (codexExecFlags: `codex exec`'s own flag where
//   the release has one; the version is the machine's, read at its Check), and
//   on a Windows machine with the non-admin sandbox entry, as on Windows here;
// - the output is read by the same reader as here (review.ts
//   createCodexExecEventReader);
// - the version by cli-contract.ts, and the oldest one this app runs;
// - the model list by the read installed-codex-models.ts makes here (the
//   runner's `models` constant, in a fresh, empty Codex home), and its parse
//   (model-catalogue.ts).
import type { ProviderRemoteReview } from '../core'
import { codexCommandLine, codexExecFlags, codexNoCommandRunArgs, codexReviewArgs } from './cli-runner'
import { CODEX_MIN_SUPPORTED_VERSION, classifyCodexVersion, parseCodexVersion } from './cli-contract'
import { parseCodexModelCatalogue } from './model-catalogue'
import { createCodexExecEventReader } from './review'

/** The words of the model list read: the runner's own `models` constant. */
function modelListWords(): readonly string[] {
  const cmd = codexCommandLine('/codex', 'models', 'linux', {})
  if ('refused' in cmd) throw new Error(`the Codex models read has no argv: ${cmd.refused}`)
  return Object.freeze([...cmd.args])
}

/** 2.1.3-beta.30 (lane L8 part 1's fix round): the words of the version
 *  read, the runner's own `version` constant, for a machine whose probe
 *  reads no version (a Windows machine, where the Check asks the CLI itself
 *  through the session helper). */
function versionWords(): readonly string[] {
  const cmd = codexCommandLine('/codex', 'version', 'linux', {})
  if ('refused' in cmd) throw new Error(`the Codex version read has no argv: ${cmd.refused}`)
  return Object.freeze([...cmd.args])
}

export const codexRemoteReview: ProviderRemoteReview = Object.freeze({
  program: 'codex',
  minVersion: CODEX_MIN_SUPPORTED_VERSION,
  parseVersion: (line: string) => parseCodexVersion(line),
  versionWords: versionWords(),
  tooOld: (version: string) => classifyCodexVersion(version) === 'too-old',
  // CXSB (2.1.3-beta.35): on a Windows machine with the non-admin sandbox
  // entry a review here carries on Windows (cli-runner.ts
  // CODEX_NO_COMMAND_RUN_SANDBOX), so no Codex there can start its
  // administrator setup from a review.
  args: (choice: { model?: string; effort?: string }, machine?: { flavour?: 'posix' | 'windows'; version?: string | null }) => {
    const args = codexReviewArgs(choice)
    return Array.isArray(args) ? codexNoCommandRunArgs(codexExecFlags(args, machine?.version), machine?.flavour === 'windows') : args
  },
  readOutput: (stdout: string) => {
    const reader = createCodexExecEventReader()
    reader.push(stdout)
    return reader.end()
  },
  modelListRead: Object.freeze({ words: modelListWords(), configVariable: 'CODEX_HOME' }),
  parseModelList: (stdout: string) => parseCodexModelCatalogue(stdout),
})
