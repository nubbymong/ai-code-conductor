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
import { WINDOWS_PRIVATE_DROP, WINDOWS_PRIVATE_LEFT } from '../../src/main/remote-helper/scripts-windows'
import { fitToCommandLine, type WindowsHostTools } from './host-tools'

/** The tools the proof reads with ('account' reads the signed-in account's own id, no path). */
export type ProofTool = 'text' | 'exists' | 'ownerAndAccess' | 'account'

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
  /** Everything to read, each its own ssh call, none longer than cmd.exe takes. The account's id is read once, last (`accountSidOf`). */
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
    reads: [...reads('text', files), ...reads('exists', [...folders, ...files, ...flat]), ...reads('ownerAndAccess', [sessionFolder, ...folders]), { tool: 'account', paths: [], body: ACCOUNT_SID_READ }],
  }
}

/**
 * The signed-in account's own id, printed as `AICC-SID <id>`: one short line, far inside a command line cmd.exe takes. The access lists the
 * proof reads carry this id as a number, and the script's own check (AiccPv, src/main/remote-helper/scripts-windows.ts) takes it as LA before
 * it asks whether a list is private, so the proof needs it to ask the same question.
 */
const ACCOUNT_SID_READ: readonly string[] = ["[Console]::Out.WriteLine('AICC-SID ' + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)"]

/** The id the account's read printed. Refuses an answer with none, with two, or with a word that is not an id. */
export function accountSidOf(out: Buffer | string): string {
  const text = Buffer.isBuffer(out) ? out.toString('utf8') : out
  const ids = text.split(/\r?\n/).filter((l) => l.startsWith('AICC-SID')).map((l) => l.slice('AICC-SID'.length).trim())
  if (ids.length === 0) throw new Error('the account\'s read printed no account id')
  if (ids.length > 1) throw new Error(`the account's read printed more than one account id: ${ids.join(', ')}`)
  if (!/^S-1-\d+(?:-\d+)+$/.test(ids[0])) throw new Error(`the account's read printed a word that is not an id: ${ids[0]}`)
  return ids[0]
}

/**
 * The folders among `paths` whose access list is not private, by the two patterns the script itself makes its check with (WINDOWS_PRIVATE_DROP
 * and WINDOWS_PRIVATE_LEFT, as tests/unit/remote-helper/windows-scripts-real-ps.test.ts reads the same lists): the account's id taken as LA,
 * the entries of SY, BA, LA and CO dropped, and what is left a known owner and at most deny entries. A path with no list read is named too.
 */
export function notPrivateFolders(accountSid: string, read: ReadonlyMap<string, { readonly sddl: string }>, paths: readonly string[]): string[] {
  const drop = new RegExp(WINDOWS_PRIVATE_DROP, 'g')
  const left = new RegExp(WINDOWS_PRIVATE_LEFT)
  return paths.filter((p) => {
    const sddl = read.get(p)?.sddl ?? ''
    return sddl === '' || !left.test(sddl.split(accountSid).join('LA').replace(drop, ''))
  })
}
