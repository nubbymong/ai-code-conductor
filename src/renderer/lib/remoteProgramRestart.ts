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
import { restartSessionNow, type RestartOptions } from '../hooks/useRestartSession'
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
 *  a harness with none. */
export function backgroundTasksOnScreen(provider: ProviderId | undefined, lines: readonly ScreenLine[] | null): number {
  const rule = tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)?.backgroundTasksOnScreen
  if (!rule) return 0
  const n = rule(lines)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/** What a far tab's Restart answers: main's own answer, or, for a tab whose
 *  terminal is not running, the plain restart's (`plain`: no CLI was ended on
 *  its machine, so the start may attach to the one kept there). */
export type RestartOnMachineResult = RemoteActionResult & { plain?: true }

export interface RestartProgramDeps {
  /** Main's door (machines.remote.restartProgram). */
  ask: (sessionId: string) => Promise<RemoteActionResult>
  /** The tab's Restart, its partner terminal left running. */
  restart: (session: Session, options?: RestartOptions) => boolean
}

const defaultDeps: RestartProgramDeps = {
  ask: (sessionId) => {
    const door = window.electronAPI?.machines?.remote?.restartProgram
    return typeof door === 'function' ? door(sessionId) : Promise.resolve({ ok: false, message: 'This app cannot restart a CLI on another machine here.' })
  },
  restart: (session, options) => restartSessionNow(session, undefined, { ...options, keepPartner: true }),
}

/**
 * The action: main is asked first; only on its ok does the tab restart (its
 * partner terminal kept), so a refusal changes nothing and its words are
 * answered for the caller to show. A Restart the tab refuses (the Multi
 * Spawn rule) answers that too.
 *
 * 2.1.3-beta.40 (issue 805): a tab whose terminal is not running (it ended, or
 * its start started nothing) has no transport main can end its CLI through:
 * its exit let go of it, so main would refuse it ("not running through the
 * session helper now ... Use Restart"), and Restart was a dead end. A CLI may
 * well run on, kept by the machine's session helper (the tab only lost its
 * link to it), but main cannot reach it from this tab. Its Restart is the
 * plain restart then, which starts the tab again, its partner terminal kept,
 * and main is not asked. That start attaches to the CLI the machine still
 * keeps, or launches one on the tab's conversation when none is kept; the
 * result says it was plain (`plain`), so an update installed first is not
 * reported as applied (lib/restartRun.ts). Ending the kept CLI first and
 * launching it again is the Restart this stands in for (issue 806).
 */
export async function restartProgramOnMachine(session: Session, deps: RestartProgramDeps = defaultDeps, options?: RestartOptions): Promise<RestartOnMachineResult> {
  if (session.ptyExited === true || session.neverStarted === true) {
    if (!deps.restart(session, options)) return { ok: false, message: 'The tab could not be restarted now.' }
    return { ok: true, message: 'Starting the tab again.', plain: true }
  }
  let asked: RemoteActionResult
  try {
    asked = await deps.ask(session.id)
  } catch (err) {
    return { ok: false, message: `${remoteProgramName(session.provider)} was not restarted on its machine: ${(err as Error).message}` }
  }
  if (!asked.ok) return asked
  if (!deps.restart(session, options)) return { ok: false, message: 'The tab could not be restarted now.' }
  return asked
}
