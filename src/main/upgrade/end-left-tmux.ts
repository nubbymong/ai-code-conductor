/**
 * THE ENDER (2.1.3-beta.38, the upgrade migration): ends a session an older
 * build left running under tmux on a machine, from the update flow's
 * machines page (its End), without the old session code. beta.40 deleted
 * that code; these builders are frozen copies of it (the old
 * providers/claude/ssh-shim.ts: buildRemoteTmuxKillCommand,
 * buildRemoteSessionCleanupCommand, buildWindowsRemoteSessionCleanupCommand,
 * buildContainerKillCommand; and the old ssh-tmux.ts safeSid), held equal to it
 * until then by a parity test; tests/unit/upgrade/end-left-tmux-parity.test.ts
 * now pins their text and one digest of every line they build, so the copies
 * stand alone.
 *
 * Its rules:
 * - The session id reaches a command only as safeSid's output
 *   (`[A-Za-z0-9_-]`), inside an exact tmux target (`=ccc-<sid>`).
 * - The entry's recorded destination must be the one its saved config
 *   reaches now (shared/detached-destination.ts, by move-plan's
 *   leftDestinationAgrees), or nothing runs: ending through a config that
 *   was pointed elsewhere would reach another destination.
 * - It runs over the session helper path's own ssh runner, with Add's sign-in:
 *   End is the user's press (the sign-in's retry, so a key's passphrase is
 *   asked in the sign-in dialog), then a key, or the saved password through
 *   the app's askpass (never typed, never on a command line), as one exec.
 * - A container's sudo is tried with `sudo -n` only: no sudo password is
 *   read. Where sudo needs one, the outcome is `needsSudo` with the command
 *   to run there (a gap the page names).
 * - A Windows machine gets the Windows clean-up only (no tmux there).
 *
 * Main only; nothing here reads a file or a credential.
 */
import { CONTAINER_NAME_RE, ENTRY_NONCE_RE, containerSessionStopScript, manualContainerStopCommand } from '../../shared/container-command'
import { quoteArgForShell } from '../../shared/shell-quote'
import type { SshRuntime } from '../../shared/types'
import type { OldConfig, OldLeftRunning } from '../../shared/upgrade/old-data'
import { EXEC_TIMEOUT_MS, execArgv, keyFileOf, signInSpawnOptions, sshFailure, type SshRunner, type SshTarget } from '../remote-helper/ssh-exec'
import { leftDestinationAgrees } from './move-plan'

// ── The frozen builders (copies of the old session code's) ─────────────────

/** The old ssh-tmux.ts safeSid: the id as the old code named its tmux session and files. */
export function safeSid(sessionId: string): string {
  return sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
}

function sessionFileList(sessionId: string): string {
  const sid = safeSid(sessionId)
  return [
    `~/.claude/settings-${sid}.json`,
    `~/.claude/mcp-${sid}.json`,
    `~/.claude/ccc-status-${sid}.url`,
    `~/.claude/ccc-attn-${sid}.key`,
    `~/.claude/ccc-attn-${sid}.up`,
  ].join(' ')
}

/** ssh-shim.ts buildRemoteSessionCleanupCommand: the session's files on a POSIX host. */
export function sessionCleanupCommand(sessionId: string): string {
  return `rm -f ${sessionFileList(sessionId)}\n`
}

/** ssh-shim.ts buildWindowsRemoteSessionCleanupCommand: the session's files on a Windows host. */
export function windowsCleanupCommand(sessionId: string): string {
  const sid = safeSid(sessionId)
  const program = [
    `const fs=require('fs'),path=require('path'),os=require('os')`,
    `const claudeDir=path.join(os.homedir(),'.claude')`,
    `for(const name of ['settings-${sid}.json','mcp-${sid}.json','ccc-status-${sid}.url']){try{fs.rmSync(path.join(claudeDir,name),{force:true})}catch{}}`,
  ].join(';')
  const b64 = Buffer.from(program, 'utf-8').toString('base64')
  return `powershell -NoProfile -NonInteractive -Command "[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))|node"`
}

/** Where the old session code looked for tmux, in its order (ssh-shim.ts buildRemoteTmuxKillCommand), each as a shell word: the last is double-quoted for its $HOME. The helper's re-attach (remote-helper/tmux-reattach.ts) asks the same places. */
export const TMUX_LOCATIONS: readonly string[] = ['tmux', '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux', '"$HOME/.claude/bin/tmux"']

/** ssh-shim.ts buildRemoteTmuxKillCommand: the tmux session, through each tmux location, then its files. */
export function tmuxKillCommand(sessionId: string): string {
  const target = quoteArgForShell(`=ccc-${safeSid(sessionId)}`, false)
  const kills = TMUX_LOCATIONS.map((b) => `${b} kill-session -t ${target} 2>/dev/null`).join('; ')
  return [kills, `rm -f ${sessionFileList(sessionId)} 2>/dev/null`, 'true'].join('; ')
}

/** ssh-shim.ts END_SUDO_SENTINEL_PREFIX. */
export const END_SUDO_SENTINEL_PREFIX = 'CCC_END_SUDO_NEEDED'

/**
 * ssh-shim.ts buildContainerKillCommand, its no-sudo-password form only (this
 * ender reads no sudo password): the session's process inside its container,
 * `sudo -n` where the container needs sudo, and the sentinel that says sudo
 * wanted a password.
 */
export function containerKillCommand(sessionId: string, runtime: SshRuntime | undefined, opts?: { sudoProbeNonce?: string }): string {
  if (!runtime || runtime.type !== 'container') return ''
  const name = typeof runtime.container === 'string' ? runtime.container.trim() : ''
  if (!CONTAINER_NAME_RE.test(name)) return ''
  const engine = runtime.engine === 'podman' ? 'podman' : 'docker'
  const inner = containerSessionStopScript(sessionId)
  const sudo = runtime.sudo ? 'sudo -n ' : ''
  const kill = `${sudo}${engine} exec ${name} sh -c '${inner}' 2>/dev/null`
  const nonce = opts?.sudoProbeNonce
  if (runtime.sudo && typeof nonce === 'string' && ENTRY_NONCE_RE.test(nonce)) {
    return `sh -c 'sudo -n ${engine} --version >/dev/null 2>&1' || printf '\\n%s_%s\\n' ${END_SUDO_SENTINEL_PREFIX} ${nonce}; ${kill}; true`
  }
  return `${kill}; true`
}

/** Whether an End's output carries its own sudo sentinel (ssh-shim.ts parseEndSudoSentinel, escapes left in). */
export function endSudoSentinelIn(output: string, nonce: string): boolean {
  if (!ENTRY_NONCE_RE.test(nonce)) return false
  return new RegExp(`(?<![A-Za-z0-9_])${END_SUDO_SENTINEL_PREFIX}_${nonce}(?![A-Za-z0-9_])`).test(output)
}

// ── The End ────────────────────────────────────────────────────────────────

export type EndOutcome =
  | { kind: 'ended' }
  /** The machine was not reached, or the exec failed: its reason as data. */
  | { kind: 'notReached'; why: string }
  /** Sudo inside the container needs a password: the command to run there. */
  | { kind: 'needsSudo'; command: string }
  /** The config no longer reaches where the session was left: nothing ran. */
  | { kind: 'moved' }

/** The container a config runs its sessions in, as the old End read it (the runtime, else 2.1.2's docker line). */
export function runtimeOfConfig(config: OldConfig): SshRuntime | undefined {
  const c = config.ssh?.container
  if (!c) return undefined
  return { type: 'container', engine: c.engine, container: c.name, mode: c.mode, sudo: c.sudo, shell: c.shell, ...(c.dir !== null ? { containerDir: c.dir } : {}) }
}

/** The command the End runs, and its sudo nonce (container with sudo only). */
export function endCommandOf(sessionId: string, config: OldConfig, windows: boolean, nonce: string): { command: string; nonce: string | null } {
  if (windows) return { command: windowsCleanupCommand(sessionId), nonce: null }
  const runtime = runtimeOfConfig(config)
  const probing = runtime?.sudo === true && ENTRY_NONCE_RE.test(nonce)
  const container = containerKillCommand(sessionId, runtime, probing ? { sudoProbeNonce: nonce } : undefined)
  return { command: container ? `${container}; ${tmuxKillCommand(sessionId)}` : tmuxKillCommand(sessionId), nonce: container && probing ? nonce : null }
}

export interface EndDeps {
  runner: SshRunner
  /** A new lower-case hex nonce for the sudo probe. */
  nonce: () => string
  timeoutMs?: number
}

/** What one End exec came to: not reached (its reason), or run (its exit status, its output, and the ssh's own failure if it had one). */
type ExecEnd = { ran: false; why: string } | { ran: true; code: number | null; out: string; failure: string | null }

/**
 * One End exec: `command` to `target` over the runner's own ssh, signed in as
 * Add's is (see the rules above). `ownPassword`: the press is from a config
 * that keeps a password itself (the sign-in's lease option).
 */
async function execEnd(deps: Pick<EndDeps, 'runner' | 'timeoutMs'>, target: SshTarget, command: string, ownPassword: boolean): Promise<ExecEnd> {
  const { runner } = deps
  let args: string[]
  let lease: Awaited<ReturnType<NonNullable<SshRunner['signIn']>['lease']>> = null
  try {
    const version = await runner.version()
    const keyFile = keyFileOf(runner, target)
    // The address the helper path takes, before any sign-in: execArgv throws
    // for one it refuses (a space in the host, say), so no press reaches the
    // sign-in and nothing runs.
    execArgv(target, { version, ...(keyFile !== undefined ? { keyFile } : {}) }, command)
    // The user's own press, as Add's is (machines.ts add): its ssh may ask
    // them for a key's passphrase in the sign-in dialog, and a saved password
    // the machine refused earlier this run is tried again (askpass.ts retry).
    runner.signIn?.retry(target)
    lease = runner.signIn ? await runner.signIn.lease(target, version, ownPassword ? { ownPassword: true } : {}) : null
    const signIn = lease && !('keyOnly' in lease) ? lease : null
    args = execArgv(target, { version, password: signIn !== null, acceptNew: signIn?.acceptNew === true, userOnly: signIn?.userOnly === true, noPassword: signIn?.noPassword === true, ...(keyFile !== undefined ? { keyFile } : {}) }, command)
  } catch (err) {
    return { ran: false, why: (err as Error).message }
  }
  const signIn = lease && !('keyOnly' in lease) ? lease : null
  return new Promise<ExecEnd>((resolve) => {
    let out = ''
    let err = ''
    let timedOut = false
    let settled = false
    const finish = (code: number | null, notStarted?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const note = signIn ? signIn.end({ code: code ?? 255, stderr: err }) : null
      const failure = notStarted ?? sshFailure({ code, stderr: err, timedOut, ...(note ? { signInNote: note } : {}) })
      resolve({ ran: true, code, out, failure })
    }
    let child: ReturnType<SshRunner['spawn']>
    try {
      child = runner.spawn(runner.sshPath(), args, signInSpawnOptions(runner.env(), signIn))
    } catch (e) {
      settled = true
      resolve({ ran: false, why: (e as Error).message })
      return
    }
    const timer = setTimeout(() => { timedOut = true; try { child.kill() } catch { /* gone */ } }, deps.timeoutMs ?? EXEC_TIMEOUT_MS)
    child.stdout?.on('data', (b: Buffer) => { if (out.length < 65536) out += b.toString('utf8') })
    child.stderr?.on('data', (b: Buffer) => { if (err.length < 65536) err += b.toString('utf8') })
    child.on('error', (e: Error) => finish(255, e.message))
    child.on('close', (code: number | null) => finish(code))
    try { child.stdin?.end() } catch { /* gone */ }
  })
}

/** Ends `left` through `config` (its saved config), on a Windows machine when `windows`. */
export async function endLeftTmux(deps: EndDeps, left: OldLeftRunning, config: OldConfig, windows: boolean): Promise<EndOutcome> {
  if (!left.old || !config.ssh || !leftDestinationAgrees(left, config)) return { kind: 'moved' }
  const target: SshTarget = { host: config.ssh.host, port: config.ssh.port, user: config.ssh.user }
  const { command, nonce } = endCommandOf(left.sessionId, config, windows, deps.nonce())
  const r = await execEnd(deps, target, command, !!config.ssh.password)
  if (!r.ran) return { kind: 'notReached', why: r.why }
  if (nonce !== null && endSudoSentinelIn(r.out, nonce)) {
    const c = config.ssh.container!
    return { kind: 'needsSudo', command: manualContainerStopCommand(left.sessionId, c.engine, c.name) ?? '' }
  }
  if (r.failure || r.code !== 0) return { kind: 'notReached', why: r.failure ?? `the end exited ${r.code}` }
  return { kind: 'ended' }
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 1): ends app session `sessionId`'s tmux
 * session on `target`, a machine added to the app (the session helper's
 * re-attach left a tab attached to it: remote-helper/tmux-reattach.ts), with
 * the tab's files there; the same exec as the migration's End, signed in by
 * the machine's own record. A POSIX machine only: a Windows machine has no
 * tmux.
 */
export async function endTmuxSession(deps: Pick<EndDeps, 'runner' | 'timeoutMs'>, sessionId: string, target: SshTarget): Promise<EndOutcome> {
  const r = await execEnd(deps, target, tmuxKillCommand(sessionId), false)
  if (!r.ran) return { kind: 'notReached', why: r.why }
  if (r.failure || r.code !== 0) return { kind: 'notReached', why: r.failure ?? `the end exited ${r.code}` }
  return { kind: 'ended' }
}

// ── Which left sessions still run ──────────────────────────────────────────

/** The line the probe prints for each session that still runs, then the session's safeSid. */
export const TMUX_LIVE_MARK = 'CCC_TMUX_LIVE'
/** The line the probe prints when a tmux answered at all: without it nothing is said about any session. */
export const TMUX_CHECKED_MARK = 'CCC_TMUX_CHECKED'

/**
 * 2.1.3-beta.40 (lane LEG39, PR 6, review round 1): one command that asks the
 * machine which of `sessionIds` still have a tmux session, through the first
 * tmux location that answers (the same places as the End and the re-attach).
 * Under `sh -c`, so a login shell outside the sh family (fish, csh) reads the
 * same words; the ids reach it only as safeSid's output inside an exact
 * target. Empty for no id.
 */
export function tmuxLiveCommand(sessionIds: readonly string[]): string {
  if (sessionIds.length === 0) return ''
  const asks = sessionIds.map((id) => {
    const sid = safeSid(id)
    return `if "$t" has-session -t "=ccc-${sid}" 2>/dev/null; then echo ${TMUX_LIVE_MARK} ${sid}; fi`
  }).join('; ')
  const script = `f=0; for t in ${TMUX_LOCATIONS.join(' ')}; do if "$t" -V >/dev/null 2>&1; then f=1; ${asks}; break; fi; done; if [ "$f" = 1 ]; then echo ${TMUX_CHECKED_MARK}; fi; true`
  return `sh -c '${script}'`
}

export type TmuxLiveOutcome =
  /** tmux answered: `live` is the ids (as given) whose session runs. */
  | { kind: 'checked'; live: string[] }
  /** The machine was not reached, or no tmux answered there: nothing is known. */
  | { kind: 'notChecked'; why: string }

/** Reads the probe's output: the ids whose session runs, or null where no tmux answered. */
export function tmuxLiveFrom(output: string, sessionIds: readonly string[]): string[] | null {
  const lines = output.split(/\r?\n/).map((l) => l.trim())
  if (!lines.includes(TMUX_CHECKED_MARK)) return null
  const running = new Set<string>()
  for (const l of lines) if (l.startsWith(`${TMUX_LIVE_MARK} `)) running.add(l.slice(TMUX_LIVE_MARK.length + 1))
  return sessionIds.filter((id) => running.has(safeSid(id)))
}

/**
 * Asks `target`, a machine added to the app, which of `sessionIds` still have
 * a tmux session (the Remote Resumable list's check of a session an earlier
 * build left under tmux): one exec, signed in by the machine's own record. A
 * POSIX machine only. Fail-open: anything but a tmux's own answer is
 * `notChecked`, never "none run".
 */
export async function liveTmuxSessions(deps: Pick<EndDeps, 'runner' | 'timeoutMs'>, sessionIds: readonly string[], target: SshTarget): Promise<TmuxLiveOutcome> {
  if (sessionIds.length === 0) return { kind: 'checked', live: [] }
  const r = await execEnd(deps, target, tmuxLiveCommand(sessionIds), false)
  if (!r.ran) return { kind: 'notChecked', why: r.why }
  if (r.failure || r.code !== 0) return { kind: 'notChecked', why: r.failure ?? `the check exited ${r.code}` }
  const live = tmuxLiveFrom(r.out, sessionIds)
  return live ? { kind: 'checked', live } : { kind: 'notChecked', why: 'no tmux answered on the machine' }
}
