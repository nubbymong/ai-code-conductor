// The flags of a Codex session's launch line that do not depend on where it
// runs (2.1.3-beta.25 phase 2): moved here unchanged from
// spawn.ts, which re-exports them, so the launch on this computer
// (spawn.ts buildCodexSpawn) and the launch on another machine through the
// session helper there (remote-launch.ts) give the same entries in the same
// order from the same code, and the relay entries a held session's launch
// takes (held-tool-launch.ts) with them. Pure: it reads nothing and writes
// nothing, and it imports nothing that reaches Electron, so core asks the
// remote launch under plain Node too (tests/live/remote-helper-device.live.ts).
import { sandboxFor, approvalFor, reviewerFor } from './permissions'
import { CODEX_MXC_MIN_VERSION, codexVersionAtLeast } from './cli-contract'
import { CODEX_CONDUCTOR_TOOLS, type ConductorToolSwitches } from './conductor-tools'
import { codexExtraArgWords } from '../../../shared/extra-args'
import type { CodexOptions } from '../../../shared/types'
import type { HeldToolRelay } from '../types'

/** How long a Codex session waits for one Conductor tool call: above the
 *  longest review a review tool allows (900 s) plus its diff, launch and
 *  kill-settle time. */
export const CONDUCTOR_TOOL_TIMEOUT_SEC = '1000.0'

/** 2.1.3-beta.16, section B1F: the `-c` entry that turns off
 *  Codex's automatic start of its shared background server. Each `-c` key the
 *  app sets already makes Codex run without that server (embedded). From
 *  0.156.0 Codex then also shows "Running without the shared background
 *  server: command-line configuration overrides (-c, --enable, --disable, or
 *  --search) requires embedded mode." as a startup warning, whose count on the
 *  hint row was a row the app's screen reader refused until 2.1.3-beta.17 C7,
 *  so the app typed nothing into the tab. Codex shows that warning only while
 *  this feature is on (codex-rs/tui/src/startup_orchestration.rs, the
 *  `daemon_exclusion.filter(|_| auto_start_daemon)` step, rust-v0.156.0 to
 *  rust-v0.171.0, and rust-v0.177.1 and rust-v0.177.4, read in
 *  2.1.3-beta.38): with it off the launch runs embedded, as before, and
 *  without the warning. Read at the tags 0.153.4 to 0.171.0, 0.177.1 and
 *  0.177.4: 0.156.0 and later know the key; 0.153.4 to 0.155.1 have no such
 *  server start and no such warning, and only log a feature key they do not
 *  know (codex-rs/features/src/lib.rs `apply_map`), except under
 *  `--strict-config`, where they refuse it (codex-rs/config/src/loader/
 *  mod.rs): see codexDaemonAutoStartOffArgs. Not
 *  `--no-daemon` or `--disable daemon_auto_start`: 0.153.4 to 0.155.1 exit
 *  on both. From 0.175.0 `-c` is deprecated but still takes every key the
 *  app sets (Codex's frozen list of legacy fields has each; the read in
 *  tests/fixtures/cli-config-routes.json), and no key has a flag or
 *  a per-launch layer the app can use at every supported version, so each
 *  stays on `-c`. */
export const CODEX_DAEMON_AUTO_START_OFF = 'features.daemon_auto_start=false'

/** Whether a `-c` entry leaves Codex free to use its shared background
 *  server: the keys `config_exclusion` allows (codex-rs/tui/src/
 *  daemon_startup.rs; the same shape at every tag from rust-v0.156.0 to
 *  rust-v0.171.0, and any `features.<name>` is allowed at rust-v0.171.0, so
 *  no older tag allows more). At rust-v0.177.1 and rust-v0.177.4 (read in
 *  2.1.3-beta.38) each of these counts only with a boolean value (`tui` as
 *  a table holding only that boolean, `features` as a table of booleans),
 *  and `--profile` runs Codex embedded too; of these keys the app gives
 *  only the boolean entry above. Any other key makes Codex run embedded. */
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
 *  one of them (it reads a model-chosen file). From 2.1.3-beta.31:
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

/** CXSB (2.1.3-beta.35): the Windows sandbox an app launch of Codex runs
 *  in, chosen by the app on every launch so Codex's own menu, and the
 *  administrator setup its first option starts, never comes up by itself
 *  in an app tab (the owner's PC, 2026-12-11: a 36-minute setup behind
 *  "Input disabled until setup completes."). `mxc`: Microsoft's process
 *  isolation, which changes no permission and makes no user;
 *  `elevated`: the administrator sandbox, only where it is already set up
 *  for the account; `unelevated`: the non-admin one, which needs no
 *  setup. */
export type CodexWindowsSandbox = 'mxc' | 'elevated' | 'unelevated'

/** This machine's MXC check of one Codex program at one version on this
 *  Windows build (discovery.ts): `available`, Codex's own check printed
 *  MXC_OK and exited 0; `denyRead`, a second run with one deny entry could
 *  not read the file it named. */
export interface CodexMxcReading {
  readonly available: boolean
  readonly denyRead: boolean
}

/** The account folder's administrator sandbox as its own files read
 *  (discovery.ts readCodexElevatedSandbox): `complete`, Codex's setup
 *  marker at its setup version and the users file present; `incomplete`,
 *  either missing or another version; `unreadable`, the marker could not
 *  be read. */
export type CodexElevatedState = 'complete' | 'incomplete' | 'unreadable'

/** What the choice is made from, all read before the launch by main (this
 *  computer) or taken from the machine's record (another machine). */
export interface CodexWindowsSandboxFacts {
  /** The launch runs Codex on Windows (here: process.platform win32;
   *  another machine: its flavour `windows`). Anything else: no choice. */
  readonly windows: boolean
  /** The Codex version the launch runs; null or absent: not known. */
  readonly version?: string | null
  /** This machine's MXC check for that program and version; absent or
   *  null: not asked, or no answer yet. */
  readonly mxc?: CodexMxcReading | null
  /** The account folder's administrator sandbox; absent: not read. */
  readonly elevated?: CodexElevatedState
  /** Codex's own saved choice in the account folder's config.toml
   *  (`[windows] sandbox`), as written there; absent or null: none. */
  readonly savedChoice?: string | null
  /** Codex showed its "Couldn't set up your sandbox with Administrator
   *  permissions" screen on this account since its setup marker last
   *  changed (discovery.ts noteCodexElevatedFailed). */
  readonly elevatedFailed?: boolean
}

/** The Windows sandbox a launch runs in, or null for none (not on Windows).
 *  The same for every permissions choice (2.1.3-beta.42, #852): Unrestricted
 *  runs with no sandbox, and still carries the entry, so a session that goes
 *  back from full access has a real sandbox. The first rule that holds: (1) MXC, on Codex CODEX_MXC_MIN_VERSION or
 *  later where this machine's check of that program passed (strict on
 *  purpose: one decision maker, no fallback inside Codex); (2) the
 *  administrator sandbox, only where it is complete for this account's
 *  folder, the account's own saved choice is not the non-admin one, and it
 *  has not failed on this account since its marker last changed; Codex then
 *  runs only its refresh, which never asks for the administrator prompt;
 *  (3) otherwise the non-admin sandbox. Never "no choice": an app launch
 *  never leaves Codex's menu to come up. */
export function codexWindowsSandboxChoice(facts: CodexWindowsSandboxFacts | null | undefined): CodexWindowsSandbox | null {
  if (!facts || facts.windows !== true) return null
  if (codexVersionAtLeast(facts.version, CODEX_MXC_MIN_VERSION) && facts.mxc?.available === true) return 'mxc'
  if (facts.elevated === 'complete' && facts.savedChoice !== 'unelevated' && facts.elevatedFailed !== true) return 'elevated'
  return 'unelevated'
}

/** The `-c` entry that gives Codex the chosen Windows sandbox; nothing for
 *  none. Plain words, so every route takes it (the npm launcher's cmd.exe
 *  line included), and a key Codex reads at every supported version
 *  (`windows.sandbox` takes `elevated` and `unelevated` from 0.153.4, `mxc`
 *  from 0.156.0; the app gives `mxc` only from CODEX_MXC_MIN_VERSION). */
export function codexWindowsSandboxArgs(choice: CodexWindowsSandbox | null | undefined): string[] {
  if (choice !== 'mxc' && choice !== 'elevated' && choice !== 'unelevated') return []
  return ['-c', `windows.sandbox=${choice}`]
}

/** CXSB Part 2 (not given by any launch: stopped in 2.1.3-beta.35 for want
 *  of a real-CLI proof that a deny entry holds; the conformance job reads
 *  this spelling, tests/integration/codex-real-cli-conformance.test.ts): a
 *  launch's own permission profile, which would carry its deny entries
 *  (Codex's permission profiles are the only place a deny entry exists).
 *  `name`: `aicc_` and 8 hex digits, new for each launch, so no trusted
 *  project's own config can name it and reopen a path; `extends`:
 *  the built-in profile of the preset (`:workspace` for Standard and Auto,
 *  `:read-only` for Read Only and Plan); `entries`: each path as Codex takes
 *  it (home-relative `~/...` under the home) with `deny`, or `read` for a
 *  path reopened under a denied one. */
export interface CodexDenyProfile {
  readonly name: string
  readonly extends: ':workspace' | ':read-only'
  readonly entries: ReadonlyArray<{ readonly path: string; readonly access: 'deny' | 'read' }>
}

/** A permission profile's name as the app makes them. */
export const CODEX_DENY_PROFILE_NAME_RE = /^aicc_[0-9a-f]{8}$/

/** A path a profile entry can carry as a TOML literal string: no single
 *  quote and no control character. */
const PROFILE_PATH_RE = /^[^'\u0000-\u001f\u007f]+$/

/** The `-c` entries of a launch's permission profile, given in place of
 *  `--sandbox`: the profile selected (`default_permissions`), its parent
 *  (`extends`), and its entries as ONE inline table of TOML literal strings
 *  (`{'~/.claude'='deny',...}`), so a path's dots are never read as keys.
 *  Throws for a name the app does not make or a path no literal string can
 *  hold (the set builder leaves such a path out before this). */
export function codexDenyProfileArgs(p: CodexDenyProfile): string[] {
  if (!CODEX_DENY_PROFILE_NAME_RE.test(p.name)) throw new Error('not a permission profile name this app makes')
  if (p.extends !== ':workspace' && p.extends !== ':read-only') throw new Error('not a built-in profile a launch extends')
  if (p.entries.length === 0 || p.entries.some((e) => !PROFILE_PATH_RE.test(e.path) || (e.access !== 'deny' && e.access !== 'read'))) {
    throw new Error('a permission profile entry cannot be given safely')
  }
  const table = p.entries.map((e) => `'${e.path}'='${e.access}'`).join(',')
  return ['-c', `default_permissions='${p.name}'`, '-c', `permissions.${p.name}.extends='${p.extends}'`, '-c', `permissions.${p.name}.filesystem={${table}}`]
}

/** CXSB: what a launch's leading flags carry of its Windows sandbox: the
 *  choice (codexWindowsSandboxChoice). */
export interface CodexLaunchSandbox {
  readonly choice: CodexWindowsSandbox | null
}

/** The flags that open every Codex session's line, here and on another
 *  machine: the config's model and reasoning effort (none for Codex's own
 *  default, or `none`), then the sandbox and the approval policy its
 *  permissions preset gives, then (CXSB, 2.1.3-beta.35) the Windows
 *  sandbox the app chose for the launch (`sandbox`), then who answers
 *  Codex's questions (reviewerFor), so every builder (the direct route, the
 *  npm launcher's cmd.exe line, the resume list, a held launch, another
 *  machine) carries the same words from this one place. 2.1.3-beta.42
 *  (#852): 'default' gives no sandbox, approval policy or reviewer, so
 *  Codex's own settings (config.toml) decide for a new conversation and a
 *  conversation already there keeps its own. */
export function codexLeadingFlags(co: Pick<CodexOptions, 'model' | 'reasoningEffort' | 'permissionsPreset'>, sandbox?: CodexLaunchSandbox | null): string[] {
  const flags: string[] = []
  if (co.model) flags.push('-m', co.model)
  if (co.reasoningEffort && co.reasoningEffort !== 'none') {
    flags.push('-c', `model_reasoning_effort=${co.reasoningEffort}`)
  }
  const named = co.permissionsPreset !== 'default'
  if (named) {
    flags.push('--sandbox', sandboxFor(co.permissionsPreset))
    flags.push('--ask-for-approval', approvalFor(co.permissionsPreset))
  }
  flags.push(...codexWindowsSandboxArgs(sandbox?.choice))
  if (named) flags.push('-c', `approvals_reviewer=${reviewerFor(co.permissionsPreset)}`)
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

/** The words of the three loopback entries, spelled once: the builder below
 *  makes them and a held launch's matcher (held-tool-launch.ts loopbackAt)
 *  finds them by these same words, so the two cannot drift apart. The address
 *  entry is the head, the loopback port, then the tail with the session's id. */
export const CODEX_LOOPBACK_URL_HEAD = 'mcp_servers.conductor.url=http://localhost:'
export const CODEX_TOOL_ENABLED_ENTRY = 'mcp_servers.conductor.enabled=true'
export const CODEX_TOOL_TOKEN_VAR_ENTRY = 'mcp_servers.conductor.bearer_token_env_var=CONDUCTOR_MCP_TOKEN'
/** What follows the port in the address entry: the session's id is its only
 *  query parameter. Throws on text that is not Unicode (a lone surrogate),
 *  as the builder always did. */
export function codexLoopbackUrlTail(sessionId: string): string {
  return `/mcp?cccSessionId=${encodeURIComponent(sessionId)}`
}

/** The three `-c` entries that point a session here at the app's tool
 *  server on loopback (moved from spawn.ts, 2.1.3-beta.38, so the real-CLI
 *  conformance check loads the very entries a launch gives): its address
 *  with the session's id as the only query parameter (a second one would
 *  need `&`, a command separator on the npm launcher's cmd.exe line),
 *  switched on, and the name of the variable that carries its per-session
 *  token. A held session's launch finds these three, in this order, and
 *  puts codexRelayEntries in their place (held-tool-launch.ts loopbackAt). */
export function codexLoopbackToolEntries(port: number, sessionId: string): string[] {
  return [
    '-c', `${CODEX_LOOPBACK_URL_HEAD}${port}${codexLoopbackUrlTail(sessionId)}`,
    '-c', CODEX_TOOL_ENABLED_ENTRY,
    '-c', CODEX_TOOL_TOKEN_VAR_ENTRY,
  ]
}

/** The two `-c` entries that start the session helper's relay as the
 *  `conductor` server (moved from held-tool-launch.ts, which re-exports it):
 *  a held session's on this computer, and a session's through the helper on
 *  another machine. */
export function codexRelayEntries(relay: HeldToolRelay): string[] {
  const args = ['mcp', '--store', relay.store, '--session', relay.sid].map(relayTomlString).join(',')
  return ['-c', `mcp_servers.conductor.command=${relayTomlString(relay.helperPath)}`, '-c', `mcp_servers.conductor.args=[${args}]`]
}
