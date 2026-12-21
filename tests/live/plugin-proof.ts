/**
 * What the Windows host live file reads on a machine to prove a session's
 * plugin tree (2.1.3-beta.42, PARI42 PR 6, D45): each of the tree's files as
 * text, the kind of each folder and file of the tree and of the four flat
 * names the session's files went by, and the owner and access list of the
 * session's folder and of each folder of the tree.
 *
 * It is a module of its own so that a unit test can measure what the live
 * file sends (tests/unit/scripts/live-plugin-proof.test.ts): every read is
 * one ssh call, and the call's text is one PowerShell script that the C1
 * wrapper sends as `-EncodedCommand <base64>`, which is 8/3 characters of
 * the command line for each character of the script. cmd.exe, which two of
 * the Windows rounds use as the ssh shell, reads 8191 characters of a
 * command line at most. Run 50785054840 (windows-x64 and windows-arm64): the
 * proof sent all three tools in one call, 25,488 characters, and the cmd.exe
 * rounds and the Git Bash round of E8 each failed with "The command line is
 * too long" (and, for the apostrophe-profile account, "-EncodedCommand is not
 * properly encoded", its line cut).
 */
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE } from '../../src/main/canvas/canvas-plugin-text'
import { fitToCommandLine, type WindowsHostTools } from './host-tools'

/** The tools the proof reads with. */
export type ProofTool = 'text' | 'exists' | 'ownerAndAccess'

/** One ssh call: the tool, the paths it reads, and its script body for windowsCommand. */
export interface ProofRead {
  readonly tool: ProofTool
  readonly paths: readonly string[]
  readonly body: readonly string[]
}

export interface PluginProof {
  /** The session's folder, the root the tree and the flat names are under. */
  readonly session: string
  /** The folder `--plugin-dir` names. */
  readonly plugin: string
  /** Each folder of the tree, the plugin's own first. */
  readonly folders: readonly string[]
  /** Each file of the tree, in the order of PLUGIN_TREE. */
  readonly files: readonly string[]
  /** The flat names the session's files went by, which the plugin step moves. */
  readonly flat: readonly string[]
  /** Everything to read, each its own ssh call, none longer than cmd.exe takes. */
  readonly reads: readonly ProofRead[]
}

/** What the proof reads under `sessionFolder` (a Windows path), by `tools`. */
export function pluginProofReads(tools: WindowsHostTools, sessionFolder: string): PluginProof {
  const at = (rel: string): string => `${sessionFolder}\\${rel.replace(/\//g, '\\')}`
  const folders = ['plugin', ...new Set(PLUGIN_TREE.flatMap(([, rel]) => { const parts = rel.split('/').slice(0, -1); return parts.map((_, i) => `plugin/${parts.slice(0, i + 1).join('/')}`) }))].map(at)
  const files = PLUGIN_TREE.map(([, rel]) => at(`plugin/${rel}`))
  const flat = PLUGIN_FLAT_NAMES.map(at)
  // Each tool's paths in as few calls as fit a command line cmd.exe takes (fitToCommandLine).
  const reads = (tool: ProofTool, paths: readonly string[]): ProofRead[] => fitToCommandLine((batch) => tools[tool](batch), paths).map((batch) => ({ tool, paths: batch, body: tools[tool](batch) }))
  return {
    session: sessionFolder,
    plugin: at('plugin'),
    folders,
    files,
    flat,
    reads: [...reads('text', files), ...reads('exists', [...folders, ...files, ...flat]), ...reads('ownerAndAccess', [sessionFolder, ...folders])],
  }
}
