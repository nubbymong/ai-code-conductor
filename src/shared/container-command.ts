import type { SshRuntime } from './types'

/**
 * Compose the container command for a structured SshRuntime (config-modal
 * redesign, item e). The app builds this string itself — the point of the
 * structured field is that the container hop stops being an opaque user
 * command — so every interpolated part is validated here as defence in depth
 * (the values also travel the IPC schema): a name or path that could break
 * out of the argv shape is rejected and the session fails loudly instead of
 * writing a mangled command into the remote shell.
 *
 * Shapes:
 *   exec  (default): [sudo] <engine> exec -it [-w <dir>] <name> <shell>
 *   start          : [sudo] <engine> start -ai <name>
 *
 * `composeRuntimeCommand` validates the runtime at spawn; the detached
 * destination and badge code read the parsed runtime. The old SSH path's entry
 * wrapper (a nonce sentinel a process inside the container printed) is deleted
 * (2.1.3-beta.40); ENTRY_NONCE_RE stays for the update's frozen ender.
 */

// Docker/podman container-name charset (both engines enforce this on create).
// Exported because the End path revalidates the SAME name independently before
// interpolating it into the in-container kill command (buildContainerKillCommand,
// the old SSH path's, now frozen in main/upgrade/end-left-tmux.ts) — a second boundary, but deliberately not a second COPY of the
// charset, which could drift from this one.
export const CONTAINER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/
// The conservative charset the SSH remotePath used before lane L7 part 2g
// (letters/digits _ . / - ~, written bare); the session folder now takes the
// shared rule's set, quoted (shared/remote-names.ts), and this one stays narrow.
const CONTAINER_DIR_RE = /^[A-Za-z0-9_./~-]+$/
// The entry nonce is interpolated into a shell line (inside single quotes, as a
// printf ARGUMENT and an env-var VALUE). randomId() is lowercase hex; anything
// else is refused rather than quoted, so no quoting rule ever has to be right.
// The End sudo sentinel's nonce (containerKillCommand, main/upgrade/end-left-tmux.ts) rides
// the End line as a bare printf argument and a RegExp part under the same rule,
// so it checks against this one constant rather than a copy of it.
export const ENTRY_NONCE_RE = /^[a-z0-9]{8,64}$/

/**
 * Read `runtime.container` as a string, or `undefined` when it is absent.
 *
 * Adversarial review (ADR-009): the field is typed `string | undefined` but the
 * value is loaded from a JSON config file and, on the no-configId spawn branch,
 * arrives straight off the IPC request — neither of which the type system
 * checks. `(runtime.container ?? '').trim()` throws a TypeError on a number or
 * an array, and a call site outside any try would have turned that throw into
 * a skipped cleanup of everything. A non-string is now simply "no name", which
 * both call sites already reject.
 */
function readContainerName(runtime: SshRuntime): string {
  return typeof runtime.container === 'string' ? runtime.container.trim() : ''
}

/**
 * Does this runtime put claude one hop deeper, inside a container?
 *
 * The single predicate every container-conditional decision keys on (the tmux
 * persistence gate and the End container-kill), so a runtime that reached the
 * app from a legacy free-text post-command is classed the same way a structured
 * one is. See `effectiveRuntime` in pty-manager's SSH spawn branch.
 */
export function isContainerRuntime(runtime: SshRuntime | undefined): boolean {
  return runtime?.type === 'container'
}

/**
 * Runtime types this build understands. A `runtime` block that is PRESENT but
 * carries anything else is a corrupt or hand-edited config, not a host session.
 */
const KNOWN_RUNTIME_TYPES: ReadonlySet<string> = new Set(['host', 'container'])

/** The validated parts of a container runtime, shared by both composers. */
function validatedContainerParts(runtime: SshRuntime): { sudo: string; engine: string; name: string; wFlag: string; shell: 'bash' | 'sh' } {
  const name = readContainerName(runtime)
  if (!name) throw new Error('container runtime selected but no container name configured')
  if (!CONTAINER_NAME_RE.test(name)) throw new Error(`unsafe container name: ${JSON.stringify(name)}`)
  const engine = runtime.engine === 'podman' ? 'podman' : 'docker'
  const sudo = runtime.sudo ? 'sudo ' : ''
  const dir = typeof runtime.containerDir === 'string' ? runtime.containerDir.trim() : ''
  if (dir && !CONTAINER_DIR_RE.test(dir)) throw new Error(`unsafe container directory: ${JSON.stringify(dir)}`)
  const wFlag = dir ? `-w ${dir} ` : ''
  // The shell is a two-literal pick, never an interpolated value: a legacy
  // `... sh` line keeps sh (a sh-only container must not be handed `bash`,
  // Codex rc.16 plan review, condition 2); everything else is bash, as the
  // structured runtime has always composed.
  const shell: 'bash' | 'sh' = runtime.shell === 'sh' ? 'sh' : 'bash'
  return { sudo, engine, name, wFlag, shell }
}

export function composeRuntimeCommand(runtime: SshRuntime | undefined): string | undefined {
  // No runtime block at all = a plain host session (the pre-redesign default).
  if (!runtime) return undefined
  // Adversarial review (ADR-009): an unrecognised `type` used to fall through
  // this function's `!== 'container'` test and return undefined — i.e. a config
  // whose Runtime block says `'Container'` or `'containr'` launched claude on
  // the BARE HOST, silently, with no container hop and no error. config:save
  // does no schema validation, so a typo (or a config edited by hand, or written
  // by an older/newer build) reached this sink verbatim. Fail closed instead:
  // throwing joins the `runtimeInvalid` latch in pty-manager, which refuses
  // every launch path for the session rather than degrading to the host — the
  // same posture the validated-but-unsafe container name already had.
  if (!KNOWN_RUNTIME_TYPES.has(runtime.type as string)) {
    throw new Error(`unknown ssh runtime type: ${JSON.stringify(runtime.type)}`)
  }
  if (runtime.type !== 'container') return undefined
  const { sudo, engine, name, wFlag, shell } = validatedContainerParts(runtime)
  if (runtime.mode === 'start') return `${sudo}${engine} start -ai ${name}`
  return `${sudo}${engine} exec -it ${wFlag}${name} ${shell}`
}

/**
 * Detect a docker-shaped free-text post-command (the pre-redesign way of
 * entering a container) so the dialog can offer a one-click convert, and so
 * a session can be classed as a container session (#572). Nothing is converted
 * silently in the dialog — this only powers the affordance.
 *
 * Recognised: `[sudo] (docker|podman) exec <flags> <name> (bash|sh|/bin/bash|/bin/sh)`
 * where the flags are `-it`/`-ti`/`-i -t`/`-t -i` with an optional `-w <dir>`
 * in any position (Codex rc.16 plan review: `sudo docker exec -it -w /work
 * review sh` used to miss the parse, so the session was classed as a plain
 * host and got no entry watch at all). Both -i and -t are required: an exec
 * without a TTY is not an interactive entry.
 */
export function parseDockerPostCommand(postCommand: string): SshRuntime | null {
  // Tolerate a non-string: postCommand can arrive from a hand-edited config
  // file (bindSshToSavedConfig copies it untyped), and a `.trim()` TypeError
  // here would throw out of spawnPty rather than reading as "no docker shape".
  if (typeof postCommand !== 'string') return null
  const m = postCommand.trim().match(
    /^(sudo\s+)?(docker|podman)\s+exec((?:\s+(?:-it|-ti|-i|-t|-w\s+[A-Za-z0-9_./~-]+))+)\s+([A-Za-z0-9][A-Za-z0-9_.-]*)\s+(bash|sh|\/bin\/bash|\/bin\/sh)$/
  )
  if (!m) return null
  const flags = m[3].trim().split(/\s+/)
  let interactive = false
  let tty = false
  let containerDir: string | undefined
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i]
    if (f === '-it' || f === '-ti') { interactive = true; tty = true }
    else if (f === '-i') interactive = true
    else if (f === '-t') tty = true
    else if (f === '-w') {
      if (containerDir !== undefined) return null // two -w flags: not a shape we compose
      containerDir = flags[++i]
    }
  }
  if (!interactive || !tty) return null
  const shell = m[5].endsWith('sh') && !m[5].endsWith('bash') ? 'sh' : 'bash'
  return {
    type: 'container',
    engine: m[2] as 'docker' | 'podman',
    container: m[4],
    mode: 'exec',
    sudo: Boolean(m[1]),
    ...(containerDir !== undefined ? { containerDir } : {}),
    // bash is the default the structured runtime composes; only the deviation
    // is recorded, so a legacy `... bash` line derives the same runtime shape
    // it always did (the End kill path stores this object).
    ...(shell === 'sh' ? { shell: 'sh' as const } : {}),
  }
}

/**
 * The session id as every per-session remote file name carries it: each
 * character outside [A-Za-z0-9_-] becomes `_` (the rule the old SSH setup applied
 * when it wrote `settings-<id>.json`, `mcp-<id>.json`, `ccc-status-<id>.url`
 * and the attention files `ccc-attn-<id>.key` and `ccc-attn-<id>.up`). The
 * one copy of that rule the in-container stop script below uses, so the kill
 * pattern and the file names cannot disagree.
 */
function containerSafeSessionId(sessionId: string): string {
  return sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
}

/**
 * The pkill pattern that names ONE session's Claude inside a container: the
 * `--settings <dir>/settings-<safeSid>.json` marker in its argv, anchored on
 * the leading slash and on the escaped `.json`, so one session id never
 * matches a longer one (`settings-a\.json` does not match `settings-a1b2.json`).
 * The id is sanitised to [A-Za-z0-9_-], so the escaped dot is the only regex
 * metacharacter in it.
 */
export function containerSessionKillPattern(sessionId: string): string {
  return `/settings-${containerSafeSessionId(sessionId)}\\.json`
}

/**
 * The script that stops ONE session inside its container, run there under
 * `sh -c`: remove the session's files (its settings, MCP config and status
 * URL, and the attention hook's key and marker), then `exec pkill` the anchored
 * pattern above. The ONE builder for it: the End path's in-container kill
 * (containerKillCommand, main/upgrade/end-left-tmux.ts) and the command the End notice
 * shows (manualContainerStopCommand) both embed this, so the two cannot
 * differ. The order is load-bearing (see buildContainerKillCommand, point 1):
 * the `sh -c` running this has the marker in its own argv, so the files go
 * first and the pkill is `exec`'d, replacing that shell before pkill scans
 * the process list. The pattern is double-quoted because callers wrap the
 * whole script in single quotes; inside double quotes `\.` reaches pkill
 * unchanged. The id is sanitised, so the script carries no quote of either
 * kind and nothing the shell would expand.
 */
export function containerSessionStopScript(sessionId: string): string {
  const sid = containerSafeSessionId(sessionId)
  return `rm -f ~/.claude/settings-${sid}.json ~/.claude/mcp-${sid}.json ~/.claude/ccc-status-${sid}.url ~/.claude/ccc-attn-${sid}.key ~/.claude/ccc-attn-${sid}.up 2>/dev/null; exec pkill -f "${containerSessionKillPattern(sessionId)}"`
}

/**
 * The command to run on the SSH host to stop this session's Claude inside a
 * rootful container when End could not: exactly what End's in-container kill
 * runs (containerSessionStopScript: remove the session's files in the
 * container, then the anchored pkill), under `sh -c` in the container, with a
 * plain `sudo` that asks for the password. The script is single-quoted, so
 * every host shell (sh, bash, dash, zsh, fish) hands it to the engine as one
 * argument, unchanged. Null when the engine or the container name fails
 * validation (CONTAINER_NAME_RE): nothing unvalidated is ever offered as a
 * command to run.
 */
export function manualContainerStopCommand(sessionId: string, engine: unknown, containerName: unknown): string | null {
  if (engine !== 'docker' && engine !== 'podman') return null
  if (typeof containerName !== 'string' || !CONTAINER_NAME_RE.test(containerName)) return null
  return `sudo ${engine} exec ${containerName} sh -c '${containerSessionStopScript(sessionId)}'`
}
