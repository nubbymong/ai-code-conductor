/**
 * A held Codex session's tool server through its holder (2.1.3-beta.11, plan
 * section B2).
 *
 * A Codex session names its `conductor` tool server in its launch flags
 * (spawn.ts buildCodexSpawnCommand): the loopback address with the session's
 * id, the switch, and the variable that holds its credential, three `-c`
 * entries in that order. Those flags are fixed before the session helper's
 * holder exists. For the launch a holder runs, with the agent sessions' switch
 * on, the three entries are replaced here by the helper's relay mode, as a
 * command and its arguments, so Codex starts the relay as its tool server and
 * its tool calls reach the app through the holder. Everything else stays
 * where it was: the tool timeout and each tool's approval (they key on the
 * server's name, which stays `conductor`), the user's own arguments, and the
 * environment.
 *
 * The builder's launch is a list: Codex started directly (codex.exe, or for an
 * npm or pnpm install node with the package's own entry, codex-start.ts), or
 * the resume list (node running the picker script, which hands its flags on to
 * Codex). Only another batch launcher is one cmd.exe line, or has the list hand
 * its flags to one, and the relay's arguments are never put through cmd.exe:
 * such a launch keeps its loopback route. The values are TOML, as Codex reads a
 * `-c` value: a literal string in single quotes, or for a path that holds a
 * single quote a multi-line literal string in three (lane L7 part 2f), or a
 * basic string in double quotes for one that holds three in a row or one at
 * either end.
 *
 * Pure: it reads nothing and writes nothing.
 */
import { SID_RE } from '../../session-helper/protocol'
import { codexRelayEntries, codexLoopbackUrlTail, CODEX_LOOPBACK_URL_HEAD, CODEX_TOOL_ENABLED_ENTRY, CODEX_TOOL_TOKEN_VAR_ENTRY } from './session-flags'
import type { HeldToolLaunch, HeldToolLaunchAnswer, HeldToolRelay } from '../types'

/** A file Windows runs through cmd.exe: a batch file, its name read as
 *  Windows reads it (trailing dots and spaces dropped), as spawn.ts reads it. */
const WIN_BATCH_NAME_RE = /\.(bat|cmd)[. ]*$/i
/** The variable that names the Codex the resume list starts (spawn.ts). */
const PICKER_EXECUTABLE_ENV = 'CCC_CODEX_EXECUTABLE'
/** A control character anywhere (C0, DEL, C1). */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/
/** Half of a surrogate pair on its own: not Unicode, so Codex cannot read it back. */
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

/** Whether `arg` is the builder's loopback address entry for this session. */
function isLoopbackUrlEntry(arg: string | undefined, sessionId: string): boolean {
  if (typeof arg !== 'string') return false
  const head = CODEX_LOOPBACK_URL_HEAD
  let tail: string
  try { tail = codexLoopbackUrlTail(sessionId) } catch { return false }
  if (arg.length <= head.length + tail.length || !arg.startsWith(head) || !arg.endsWith(tail)) return false
  return /^[0-9]{1,5}$/.test(arg.slice(head.length, arg.length - tail.length))
}

/** Where the three loopback entries start (each `-c` and its value, in the
 *  builder's order), before any `--`; -1 when they are not there. The first
 *  match is the builder's: the user's own arguments come after its flags. */
function loopbackAt(args: readonly string[], sessionId: string): number {
  for (let i = 0; i + 5 < args.length; i++) {
    if (args[i] === '--') return -1
    if (args[i] === '-c' && isLoopbackUrlEntry(args[i + 1], sessionId) && args[i + 2] === '-c' && args[i + 3] === CODEX_TOOL_ENABLED_ENTRY && args[i + 4] === '-c' && args[i + 5] === CODEX_TOOL_TOKEN_VAR_ENTRY) return i
  }
  return -1
}

/** Whether `p` can be the helper's path or its store's on Codex's launch
 *  exactly: absolute (on Windows from a drive's root, never a network or
 *  device path), with no control character and no lone surrogate. */
function relayPathUsable(p: unknown, win32: boolean): p is string {
  if (typeof p !== 'string' || p.length === 0 || CONTROL_RE.test(p) || LONE_SURROGATE_RE.test(p)) return false
  return win32 ? /^[A-Za-z]:\\/.test(p) : p.startsWith('/')
}

/** 2.1.3-beta.25: moved to session-flags.ts unchanged, which the launch on
 *  another machine shares; named here as before. */
export { codexRelayEntries }

function withRelay(args: readonly string[], at: number, relay: HeldToolRelay): string[] {
  return [...args.slice(0, at), ...codexRelayEntries(relay), ...args.slice(at + 6)]
}

/** The Codex the resume list starts, by every spelling of its variable (on
 *  Windows a name in any case is the same variable). */
function pickerExecutables(env: HeldToolLaunch['env']): string[] {
  return Object.keys(env).filter((k) => k.toUpperCase() === PICKER_EXECUTABLE_ENV).map((k) => env[k]).filter((v): v is string => typeof v === 'string')
}

/**
 * The launch's arguments with its `conductor` server started as the helper's
 * relay, in the shape they were given, or why the launch keeps its loopback
 * route (see HeldToolLaunchAnswer). A launch that names none of this
 * session's loopback entries (the tools off) is not touched.
 */
export function codexHeldToolLaunch(sessionId: string, launch: HeldToolLaunch, relay: HeldToolRelay, platform: NodeJS.Platform = process.platform): HeldToolLaunchAnswer {
  const win32 = platform === 'win32'
  const usable = relayPathUsable(relay.helperPath, win32) && relayPathUsable(relay.store, win32) && SID_RE.test(relay.sid)
  // A cmd.exe line (a batch launcher that is not npm's or pnpm's): it names the
  // tools' token variable only when the tools are on.
  if (typeof launch.args === 'string') return { refused: launch.args.includes(CODEX_TOOL_TOKEN_VAR_ENTRY) ? 'cmd-line' : 'no-tools' }
  const at = loopbackAt(launch.args, sessionId)
  if (at < 0) return { refused: 'no-tools' }
  if (!usable) return { refused: 'unsafe-path' }
  // The resume list hands its flags on through cmd.exe when Codex is such a launcher.
  if (win32 && pickerExecutables(launch.env).some((exe) => WIN_BATCH_NAME_RE.test(exe))) return { refused: 'cmd-line' }
  return { args: withRelay(launch.args, at, relay) }
}
