// The flags of a Codex session's launch line that do not depend on where it
// runs (2.1.3-beta.25 phase 2, aicc_planning#481): moved here unchanged from
// spawn.ts, which re-exports them, so the launch on this computer
// (spawn.ts buildCodexSpawn) and the launch on another machine through the
// session helper there (remote-launch.ts) give the same entries in the same
// order from the same code, and the relay entries a held session's launch
// takes (held-tool-launch.ts) with them. Pure: it reads nothing and writes
// nothing, and it imports nothing that reaches Electron, so core asks the
// remote launch under plain Node too (tests/live/remote-helper-device.live.ts).
import { sandboxFor, approvalFor } from './permissions'
import { CODEX_CONDUCTOR_TOOLS, type ConductorToolSwitches } from './conductor-tools'
import { codexExtraArgWords } from '../../../shared/extra-args'
import type { CodexOptions } from '../../../shared/types'
import type { HeldToolRelay } from '../types'

/** How long a Codex session waits for one Conductor tool call: above the
 *  longest review a review tool allows (900 s) plus its diff, launch and
 *  kill-settle time. */
export const CONDUCTOR_TOOL_TIMEOUT_SEC = '1000.0'

/** aicc_planning#371 (2.1.3-beta.16, B1F): the `-c` entry that turns off
 *  Codex's automatic start of its shared background server. Each `-c` key the
 *  app sets already makes Codex run without that server (embedded). From
 *  0.156.0 Codex then also shows "Running without the shared background
 *  server: command-line configuration overrides (-c, --enable, --disable, or
 *  --search) requires embedded mode." as a startup warning, whose count on the
 *  hint row was a row the app's screen reader refused until 2.1.3-beta.17 C7,
 *  so the app typed nothing into the tab. Codex shows that warning only while
 *  this feature is on (codex-rs/tui/src/startup_orchestration.rs, the
 *  `daemon_exclusion.filter(|_| auto_start_daemon)` step, rust-v0.156.0 to
 *  rust-v0.171.0): with it off the launch runs embedded, as before, and
 *  without the warning. Read at the tags 0.153.4 to 0.171.0 (0.172.0's, the
 *  newest tested since 2.1.3-beta.19, was not read): 0.156.0 to 0.171.0 know
 *  the key; 0.153.4 to 0.155.1 have no such server start and no such warning,
 *  and only log a feature key they do not know (codex-rs/features/src/lib.rs
 *  `apply_map`), except under `--strict-config`, where they refuse it
 *  (codex-rs/config/src/loader/mod.rs): see codexDaemonAutoStartOffArgs. Not
 *  `--no-daemon` or `--disable daemon_auto_start`: 0.153.4 to 0.155.1 exit
 *  on both. */
export const CODEX_DAEMON_AUTO_START_OFF = 'features.daemon_auto_start=false'

/** Whether a `-c` entry leaves Codex free to use its shared background
 *  server: the keys `config_exclusion` allows (codex-rs/tui/src/
 *  daemon_startup.rs; the same shape at every tag from rust-v0.156.0 to
 *  rust-v0.171.0, and any `features.<name>` is allowed at rust-v0.171.0, the
 *  newest read, so no older tag allows more). Any other key makes Codex run
 *  embedded. */
function codexOverrideKeepsServer(entry: string): boolean {
  const eq = entry.indexOf('=')
  const key = (eq < 0 ? entry : entry.slice(0, eq)).trim()
  return key === 'suppress_unstable_features_warning' || key === 'tui.fullscreen_transcript'
    || key === 'tui' || key === 'features' || /^features\.[^.]+$/.test(key)
}

/** The entry above, for a launch that the app's own `-c` keys (`appFlags`,
 *  before the user's arguments) already run embedded, so Codex does the same
 *  as before; nothing for any other launch, which keeps whatever Codex does
 *  with its server. Nothing either when the user's own arguments name
 *  `--strict-config`: a Codex before 0.156.0 refuses the key under it, and
 *  from 0.156.0 that flag alone makes Codex run embedded (and warn while its
 *  automatic server start is on, the default from 0.157.0). */
export function codexDaemonAutoStartOffArgs(appFlags: readonly string[], extraArgs: unknown): string[] {
  const embedded = appFlags.some((a, i) => i > 0 && appFlags[i - 1] === '-c' && !codexOverrideKeepsServer(a))
  if (!embedded) return []
  const strict = typeof extraArgs === 'string'
    && codexExtraArgWords(extraArgs).some((w) => w.replace(/\\/g, '').toLowerCase().startsWith('--strict-config'))
  return strict ? [] : ['-c', CODEX_DAEMON_AUTO_START_OFF]
}

/** WP2 PR 4, P4.1 (PB2): the app's tools a Codex session runs without
 *  asking, on every preset, as a Claude session's two are pre-allowed in every
 *  mode (hooks/per-session-settings.ts CANVAS_TOOL_PERMISSIONS): neither takes
 *  a path or anything that widens what it can touch. `canvas_render` is NOT
 *  one of them (it reads a model-chosen file). 2.1.3-beta.31 (planning #536):
 *  `canvas_inbox` is, as Claude's is: it lists the session's own decisions not
 *  yet with the agent, so the agent can always pull one (Auto refuses a tool
 *  it would have to ask for). */
export const CODEX_PREALLOWED_TOOLS: readonly string[] = ['canvas_snapshot', 'canvas_review', 'canvas_inbox']

/** The `-c` key that lets one conductor tool run without Codex's prompt
 *  (PB2: `approve` lifts it per tool on both supported versions; `auto` does
 *  not). Tool names are plain words, so the value rides the .cmd route. */
export function codexToolApprovalArg(tool: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(tool)) throw new Error(`not a conductor tool name: ${tool}`)
  return `mcp_servers.conductor.tools.${tool}.approval_mode=approve`
}

/** WP2 PR 4, P4.1 (by parity per preset): the further tools a Codex preset
 *  runs without asking -- exactly the tools the matching Claude mode does not
 *  ask before. Matched by the presets' own words: Unrestricted ("Full
 *  machine access") with Claude's Bypass ("Skip every permission prompt"),
 *  which asks before nothing, so every conductor tool the connection is
 *  offered; Auto ("Workspace writes, no prompts") with Claude's Auto, for
 *  which the app approves none of these tools (a Claude session's allow list
 *  is the same two in every mode; Claude Code's own auto mode decides each
 *  call), so Auto gets no key until OR4's check of a real Claude session in
 *  Auto mode: there Codex runs with `--ask-for-approval never`, cannot ask,
 *  and refuses these calls (the PR 4 VM checkpoint, both versions; the
 *  Feature Guide's known issues say so, with the workaround). Read Only,
 *  Standard and Plan keep Codex's prompt, as Claude's Ask, Accept edits and
 *  Plan mode ask. Nothing wider: never a server-wide default, never a session
 *  or always approval. */
export function codexPresetApprovedTools(preset: string, switches: ConductorToolSwitches): string[] {
  if (preset !== 'unrestricted') return []
  return CODEX_CONDUCTOR_TOOLS
    .filter((t) => t.offered(switches) && !CODEX_PREALLOWED_TOOLS.includes(t.name))
    .map((t) => t.name)
}

/** The flags that open every Codex session's line, here and on another
 *  machine: the config's model and reasoning effort (none for Codex's own
 *  default, or `none`), then the sandbox and the approval policy its
 *  permissions preset gives. */
export function codexLeadingFlags(co: Pick<CodexOptions, 'model' | 'reasoningEffort' | 'permissionsPreset'>): string[] {
  const flags: string[] = []
  if (co.model) flags.push('-m', co.model)
  if (co.reasoningEffort && co.reasoningEffort !== 'none') {
    flags.push('-c', `model_reasoning_effort=${co.reasoningEffort}`)
  }
  flags.push('--sandbox', sandboxFor(co.permissionsPreset))
  flags.push('--ask-for-approval', approvalFor(co.permissionsPreset))
  return flags
}

/** What follows the `conductor` server's own entries on a launch that names
 *  it, here and on another machine: the tool timeout, the two tools every
 *  preset runs without asking, then (`presetKeys`, apart: a cmd.exe line
 *  that would be too long drops these alone, spawn.ts) the further tools the
 *  preset runs without asking (codexPresetApprovedTools). */
export function codexConductorToolFlags(preset: string, switches: ConductorToolSwitches): { fixed: string[]; presetKeys: string[] } {
  // WP2 5b: a claude_review call runs for as long as its timeoutSeconds
  // (up to 900 s) plus the diff, the launch and the kill's settle bound.
  // The pinned Codex waits 300 s for a tool by default (DEFAULT_TOOL_TIMEOUT,
  // codex-rs/codex-mcp/src/rmcp_client.rs, rust-v0.155.1) and would give up
  // on a longer review first; seconds, read as a float.
  const fixed = ['-c', `mcp_servers.conductor.tool_timeout_sec=${CONDUCTOR_TOOL_TIMEOUT_SEC}`]
  // WP2 PR 4, P4.1 (PB2): Codex asks before every call of a tool without
  // annotations under Read Only, Standard and Plan; under Auto
  // (`--ask-for-approval never`) it cannot ask and refuses such a call (the
  // PR 4 VM checkpoint). The two Claude pre-allows in every mode run without
  // asking on every preset; under a preset whose matching Claude mode asks
  // before nothing, every tool the connection is offered does too
  // (codexPresetApprovedTools). Per tool, never server-wide.
  for (const tool of CODEX_PREALLOWED_TOOLS) fixed.push('-c', codexToolApprovalArg(tool))
  return { fixed, presetKeys: codexPresetApprovedTools(preset, switches).flatMap((tool) => ['-c', codexToolApprovalArg(tool)]) }
}

/** One TOML string: literal (single quotes, nothing escaped) unless the text
 *  holds a single quote; then (lane L7 part 2f: a Windows account's profile
 *  folder with an apostrophe, whose helper path an npm shim's cmd.exe line
 *  carries, which refuses a double quote) a multi-line literal string (three
 *  single quotes, nothing escaped) when it holds no three in a row and none
 *  at either end, hooks.ts tomlString's rule; else basic (JSON's escapes are
 *  TOML's). */
function relayTomlString(s: string): string {
  if (!s.includes("'")) return `'${s}'`
  if (!s.includes("'''") && !s.startsWith("'") && !s.endsWith("'")) return `'''${s}'''`
  return JSON.stringify(s)
}

/** The two `-c` entries that start the session helper's relay as the
 *  `conductor` server (moved from held-tool-launch.ts, which re-exports it):
 *  a held session's on this computer, and a session's through the helper on
 *  another machine. */
export function codexRelayEntries(relay: HeldToolRelay): string[] {
  const args = ['mcp', '--store', relay.store, '--session', relay.sid].map(relayTomlString).join(',')
  return ['-c', `mcp_servers.conductor.command=${relayTomlString(relay.helperPath)}`, '-c', `mcp_servers.conductor.args=[${args}]`]
}
