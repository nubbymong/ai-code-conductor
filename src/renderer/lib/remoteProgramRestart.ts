/**
 * Restart Claude Code (or Codex) on its machine, from a tab
 * that runs it there through the session helper.
 *
 * A remote CLI updates itself and says so ("Update installed" and "restart
 * to apply" in Claude Code's footer); the update applies only once the CLI
 * is started again. An SSH Persistent tab's Restart attached to the session
 * its machine keeps, so it never did that. This does: main marks the tab
 * (remote-helper/index.ts restartRemoteProgram), then the tab restarts as a
 * Restart does, keeping its partner terminal; that Restart's kill ends the
 * session on the machine, and its start launches the CLI again on the tab's
 * conversation, with its account, folder and options.
 *
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D1): this is what
 * the status line's one Restart does on such a tab, every time
 * (lib/restartRun.ts); the separate update offer and the old Restart menu
 * are gone. The re-attach a Restart did before is the tab's
 * Reconnect (components/RestartControl.tsx).
 *
 * The update notice is read per harness from the tab's own screen (the one
 * screen reader, components/terminal/screenRegistry.ts), by the rule its
 * renderer descriptor gives (updateInstalledOnScreen): Claude Code's is
 * src/shared/claude-screen.ts claudeUpdateInstalled. Codex gives none: it says
 * an update is available and asks for an install first, so its update is
 * read from versions instead (lib/restartControl.ts waitingUpdate). The CLI's
 * name is the descriptor's own word too (remoteSignInWords, through
 * hostSignInWords), never a name compared here.
 */
import type { Session } from '../stores/sessionStore'
import type { ProviderId } from '../../shared/types'
import type { RemoteActionResult } from '../../shared/remote-machines'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import type { ScreenLine } from '../components/terminal/screenRegistry'
import { refuseRestart, restartSessionNow, type RestartOptions } from '../hooks/useRestartSession'
import { tryGetRendererProvider } from '../providers/core'
import { hostSignInWords } from '../utils/hostProviderAccounts'

/** The CLI a tab of `provider` runs, by name: its descriptor's word, else
 *  Claude Code's (a tab with no provider runs Claude Code). */
export function remoteProgramName(provider: ProviderId | undefined): string {
  return hostSignInWords(provider).cli
}

/** Whether the tab's screen says its CLI installed an update that applies at
 *  a restart: by the rule its harness's descriptor gives (Claude Code's footer
 *  notice); a harness with no such rule (Codex) never reads so. A tab with no
 *  provider runs the default one. */
export function updateInstalledOnScreen(provider: ProviderId | undefined, lines: readonly ScreenLine[] | null): boolean {
  const rule = tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)?.updateInstalledOnScreen
  return rule ? rule(lines) === true : false
}

/** 2.1.3-beta.34 (Restart session v2, D3): how many background tasks the
 *  tab's screen says its CLI runs, by its harness's descriptor's rule; 0 for
 *  a harness with none. `stopped`: how many of them stopped when its account
 *  ran out, which the screen may still list; never a shell or a monitor. */
export function backgroundTasksOnScreen(provider: ProviderId | undefined, lines: readonly ScreenLine[] | null, stopped = 0): number {
  const rule = tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)?.backgroundTasksOnScreen
  if (!rule) return 0
  const said = rule(lines)
  const n = said ? Math.max(said.total - stopped, (said.shells ?? 0) + (said.watchers ?? 0)) : 0
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/** What a far tab's Restart answers: main's own answer, or why the tab could not be restarted. */
export type RestartOnMachineResult = RemoteActionResult

export interface RestartProgramDeps {
  /** Main's door (machines.remote.restartProgram); `mark` false takes back what an ok took (the Restart did not go). */
  ask: (sessionId: string, mark?: false) => Promise<RemoteActionResult>
  /** The tab's Restart, its partner terminal left running. */
  restart: (session: Session, options?: RestartOptions) => boolean
  /** The tab's own refusal (the Multi Spawn rule), true when it refuses; nothing is killed or remounted then (useRestartSession.ts). */
  refuse: (sessionId: string) => boolean
}

const defaultDeps: RestartProgramDeps = {
  ask: (sessionId, mark) => {
    const door = window.electronAPI?.machines?.remote?.restartProgram
    if (typeof door !== 'function') return Promise.resolve({ ok: false, message: 'This app cannot restart a CLI on another machine here.' })
    return mark === false ? door(sessionId, false) : door(sessionId)
  },
  restart: (session, options) => restartSessionNow(session, undefined, { ...options, keepPartner: true }),
  refuse: (sessionId) => refuseRestart(sessionId),
}

/**
 * The action: main is asked first; only on its ok does the tab restart (its
 * partner terminal kept), so a refusal changes nothing and its words are
 * answered for the caller to show. A refusal by the tab itself is answered the same way.
 *
 * 2.1.3-beta.42 (PARI42 PR 4, D5): the tab's own
 * refusal (the Multi Spawn rule) is asked BEFORE main, so a refused restart
 * leaves nothing marked on its machine for a Reconnect to run into; a
 * restart that fails after main said ok takes the mark back (`ask` with
 * `false`), so the session kept there is attached to, not ended.
 *
 * Every tab goes through main, one that is not running too (it ended, or its
 * start started nothing): main takes its mark with no link to end anything
 * through, and the tab's next start ends a CLI the machine still keeps for it
 * first and launches one on its conversation (remote-helper/index.ts
 * restartRemoteProgram). Until beta.42 such a tab was restarted plainly (issue
 * 805, then 806), which attached to that CLI and ended nothing.
 */
export async function restartProgramOnMachine(session: Session, deps: RestartProgramDeps = defaultDeps, options?: RestartOptions): Promise<RestartOnMachineResult> {
  if (deps.refuse(session.id)) return { ok: false, message: 'The tab could not be restarted now.' }
  let asked: RemoteActionResult
  try {
    asked = await deps.ask(session.id)
  } catch (err) {
    return { ok: false, message: `${remoteProgramName(session.provider)} was not restarted on its machine: ${(err as Error).message}` }
  }
  if (!asked.ok) return asked
  if (!deps.restart(session, options)) {
    // The restart did not go after main's ok: what it took is given back, and the refusal is still the answer.
    try { await deps.ask(session.id, false) } catch { /* the mark goes with the tab's next start or close */ }
    return { ok: false, message: 'The tab could not be restarted now.' }
  }
  return asked
}
