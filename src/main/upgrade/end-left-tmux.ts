/**
 * THE ENDER: ends a session kept on a machine under tmux (the way an older
 * build kept one), with the tab's files there. 2.1.3-beta.38 made these lines
 * frozen copies of the old session code's; tests/unit/upgrade/
 * end-left-tmux-parity.test.ts pins their text, so they stand alone.
 *
 * Its rules:
 * - The session id reaches a command only as safeSid's output
 *   (`[A-Za-z0-9_-]`), inside an exact tmux target (`=ccc-<sid>`).
 * - It runs over the session helper path's own ssh runner, with Add's sign-in:
 *   End is the user's press (the sign-in's retry, so a key's passphrase is
 *   asked in the sign-in dialog), then a key, or the saved password through
 *   the app's askpass (never typed, never on a command line), as one exec.
 *
 * Main only; nothing here reads a file or a credential.
 */
import { quoteArgForShell } from '../../shared/shell-quote'
import { EXEC_TIMEOUT_MS, checkExecTarget, execArgv, keyFileOf, signInSpawnOptions, sshFailure, sshUserFileFor, type SshRunner, type SshTarget, type SshUserFile } from '../remote-helper/ssh-exec'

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

/** Where the old session code looked for tmux, in its order (ssh-shim.ts buildRemoteTmuxKillCommand), each as a shell word: the last is double-quoted for its $HOME. The helper's re-attach (remote-helper/tmux-reattach.ts) asks the same places. */
export const TMUX_LOCATIONS: readonly string[] = ['tmux', '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux', '"$HOME/.claude/bin/tmux"']

/** ssh-shim.ts buildRemoteTmuxKillCommand: the tmux session, through each tmux location, then its files. */
export function tmuxKillCommand(sessionId: string): string {
  const target = quoteArgForShell(`=ccc-${safeSid(sessionId)}`, false)
  const kills = TMUX_LOCATIONS.map((b) => `${b} kill-session -t ${target} 2>/dev/null`).join('; ')
  return [kills, `rm -f ${sessionFileList(sessionId)} 2>/dev/null`, 'true'].join('; ')
}

// ── The End ────────────────────────────────────────────────────────────────

export type EndOutcome =
  | { kind: 'ended' }
  /** The machine was not reached, or the exec failed: its reason as data. */
  | { kind: 'notReached'; why: string }

export interface EndDeps {
  runner: SshRunner
  timeoutMs?: number
}

/** What one End exec came to: not reached (its reason), or run (its exit status, its output, and the ssh's own failure if it had one). */
type ExecEnd = { ran: false; why: string } | { ran: true; code: number | null; out: string; failure: string | null }

/**
 * One End exec: `command` to `target` over the runner's own ssh, signed in as
 * Add's is (see the rules above). `again`: an End of this session was asked
 * before in this run, so a saved password the machine refused is not sent to
 * it again.
 */
async function execEnd(deps: EndDeps, target: SshTarget, command: string, again = false): Promise<ExecEnd> {
  const { runner } = deps
  let args: string[]
  let lease: Awaited<ReturnType<NonNullable<SshRunner['signIn']>['lease']>> = null
  let userFile: SshUserFile | null = null
  try {
    const version = await runner.version()
    const keyFile = keyFileOf(runner, target)
    // The address the helper path takes, before any sign-in: execArgv throws
    // for one it refuses (a space in the host, say), so no press reaches the
    // sign-in and nothing runs.
    checkExecTarget(target, { version, ...(keyFile !== undefined ? { keyFile } : {}) })
    // The user's own press, as Add's is (machines.ts add): its ssh may ask
    // them for a key's passphrase in the sign-in dialog, and a saved password
    // the machine refused earlier this run is tried again (askpass.ts retry),
    // once for a session.
    if (again) runner.signIn?.asking?.(target)
    else runner.signIn?.retry(target)
    lease = runner.signIn ? await runner.signIn.lease(target, version, {}) : null
    const signIn = lease && !('keyOnly' in lease) ? lease : null
    userFile = await sshUserFileFor(target, version)
    args = execArgv(target, { version, password: signIn !== null, acceptNew: signIn?.acceptNew === true, userOnly: signIn?.userOnly === true, noPassword: signIn?.noPassword === true, ...(keyFile !== undefined ? { keyFile } : {}), ...(userFile ? { userFile: userFile.path } : {}) }, command)
  } catch (err) {
    await userFile?.remove()
    if (lease && !('keyOnly' in lease)) lease.end({ code: null, stderr: '' })
    return { ran: false, why: (err as Error).message }
  }
  const signIn = lease && !('keyOnly' in lease) ? lease : null
  const ended = await new Promise<ExecEnd>((resolve) => {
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
      signIn?.end({ code: null, stderr: '' })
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
  await userFile?.remove()
  return ended
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 1): ends app session `sessionId`'s tmux
 * session on `target`, a machine added to the app (the session helper's
 * re-attach left a tab attached to it: remote-helper/tmux-reattach.ts), with
 * the tab's files there, signed in by the machine's own record. A POSIX
 * machine only: a Windows machine has no tmux. `again`: see execEnd.
 */
export async function endTmuxSession(deps: EndDeps, sessionId: string, target: SshTarget, again = false): Promise<EndOutcome> {
  const r = await execEnd(deps, target, tmuxKillCommand(sessionId), again)
  if (!r.ran) return { kind: 'notReached', why: r.why }
  if (r.failure || r.code !== 0) return { kind: 'notReached', why: r.failure ?? `the end exited ${r.code}` }
  return { kind: 'ended' }
}
