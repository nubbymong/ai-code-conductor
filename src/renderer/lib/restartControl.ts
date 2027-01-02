/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5):
 * the status line's one Restart, its words, and its warning, as plain data.
 *
 * One control on every kind of tab and for every harness: it always restarts
 * the harness where it runs (the program ends and starts again on the same
 * conversation). It says when an update of the harness is waiting, and the
 * restart applies it: where the harness must be installed first (one that
 * does not update itself, or any tab on another machine), the install step
 * runs where the session runs, then the restart. Every press opens the
 * warning; nothing restarts until its Restart is pressed, and nothing
 * restarts by itself, ever.
 *
 * The words are the mockup's (D2, D3, D5), and nothing else is said: a state
 * and one to three words of action. Nothing here reads a
 * store or the screen: components/RestartControl.tsx and lib/restartRun.ts
 * do, and pass what they read in.
 */
import type { Session } from '../stores/sessionStore'
import { compareVersions } from '../../shared/version-order'
import { safeUpdateVersion } from '../../shared/program-update'

/** Every word the control, its warning and its toasts say. */
export const RESTART_WORDS = Object.freeze({
  restart: 'Restart',
  updating: 'Updating',
  restarting: 'Restarting',
  told: 'Told',
  reconnect: 'Reconnect',
  title: 'Restart session',
  tell: 'Tell session',
  tellAgain: 'Tell again',
  cancel: 'Cancel',
  idle: 'idle',
  working: 'working',
  updated: 'Updated',
  updateFailed: 'Update failed',
  retry: 'Retry',
  restartWithoutUpdate: 'Restart without update',
  /** CXF38 part 2 (2.1.3-beta.38): the warning's choice that makes its
   *  Restart open the conversation list (the tabs that offer it:
   *  RestartControl's offerPick). */
  pickChoice: 'Pick a conversation',
  /** The update chip's warning: a release newer than the newest the app was
   *  tested with (installed all the same, as the supported range allows). */
  untested: 'newer than tested',
  notRestarted: 'Not restarted',
  notTold: 'Not told',
  /** A session card's menu: its Restart is refused where nothing runs in the tab. */
  nothingRunning: 'Nothing is running',
})

/** The control's update state: "<Name> update". */
export function updateStateWords(name: string): string {
  return `${name} update`
}

/** The Updating toast: "Updating <Name>". */
export function updatingWords(name: string): string {
  return `Updating ${name}`
}

/** The warning's first chip: idle, working, or idle with the background
 *  tasks a restart ends. */
export function stateChipWords(working: boolean, background: number): string {
  if (working) return RESTART_WORDS.working
  if (background > 0) return `${RESTART_WORDS.idle} + ${background} background ${background === 1 ? 'task' : 'tasks'}`
  return RESTART_WORDS.idle
}

/** What a Tell asks a session to stop before it is ended: its background agents
 *  and the commands it left running (Claude Code's shells, Codex's background
 *  terminals), one wording for every assistant (#857). */
const TELL_STOP = 'stop background agents and commands'

/** What Tell session types into the session (the mockup's heads-up). */
export function tellWords(updateName: string | null): string {
  return updateName
    ? `Restarting soon to apply the ${updateName} update: ${TELL_STOP}, write a resume prompt, then say ready.`
    : `Restarting soon: ${TELL_STOP}, write a resume prompt, then say ready.`
}

/** QWARN40: what Tell session types into a session from the close dialog (Close the
 *  app, Update and restart): the approved heads-up of tellWords, with its one
 *  word changed for what is about to happen. */
export const CLOSE_TELL_WORDS = `Closing soon: ${TELL_STOP}, write a resume prompt, then say ready.`

/**
 * Where a tab runs, for its restart:
 * - `local`: on this computer (node-pty, or held by the local session helper);
 * - `ssh`: an SSH tab on the usual path (the program ends with the link);
 * - `ssh-tmux`: an SSH tab under tmux on its machine (SSH Persistent before
 *   the helper: the tmux session there is ended, or the restart would only
 *   attach to it again);
 * - `remote`: a tab through the session helper on its machine (the helper
 *   is told to end the program there, or the restart would only attach to
 *   the session it keeps again).
 */
export type RestartTabKind = 'local' | 'ssh' | 'ssh-tmux' | 'remote'

export function restartTabKind(session: Pick<Session, 'sessionType' | 'sshTmuxPersistent'>, viaHelper: boolean): RestartTabKind {
  if (session.sessionType !== 'ssh') return 'local'
  if (viaHelper) return 'remote'
  return session.sshTmuxPersistent ? 'ssh-tmux' : 'ssh'
}

/** A tab on another machine: its chips and toasts name the machine. */
export function isFarKind(kind: RestartTabKind): boolean {
  return kind !== 'local'
}

/** Reconnect is drawn beside Restart on a tab whose session is kept for
 *  it: on another machine, one whose machine keeps its session through the
 *  session helper (the re-attach a Restart did before); on this computer,
 *  one the session helper holds (`heldHere`: main said its link,
 *  utils/heldLink.ts), as the approved mockup draws both. There it is held
 *  back while its link is up, and makes the link again once it is off. */
export function hasReconnect(session: Pick<Session, 'remoteVia' | 'remoteNotKept'>, kind: RestartTabKind, heldHere = false): boolean {
  if (kind === 'local') return heldHere
  return kind === 'remote' && session.remoteVia === 'helper' && session.remoteNotKept !== true
}

/** Where an install step runs, for what it learned there: this computer,
 *  or a machine by its id (the tab's own, else its record's), by its host
 *  only for an SSH tab with no added machine. */
export function installKey(where: string, provider: string): string {
  return `${where}|${provider}`
}

/** The kind of machine an added machine is, as an install step tells them
 *  apart (its record's kind: a Windows machine, else a POSIX one). */
export function machineFlavour(m: { kind?: string } | undefined): 'posix' | 'windows' | null {
  if (!m) return null
  return m.kind === 'windows' ? 'windows' : 'posix'
}

/** An update of the tab's harness that a restart applies. */
export interface WaitingUpdate {
  /** The harness, by name ("Claude Code"). */
  name: string
  /** The version it goes to, when it is known. */
  version?: string
  /** It must be installed first, where the session runs. */
  installs: boolean
  /** The version is newer than the newest the app was tested with. */
  untested?: true
}

/** What says an update is waiting for one tab. */
export interface UpdateSigns {
  name: string
  kind: RestartTabKind
  /** The harness said so on its own screen (it updated itself already). */
  onScreen: boolean
  /** The version the session runs, where it is read (this computer's
   *  install, or the machine's last Check). */
  installed?: string
  /** The newest stable release main read, for a harness that has one. */
  latest?: string
  /** This computer has an install step for the harness. */
  localInstall: boolean
  /** The tab can run an install step on its machine (through the session
   *  helper now, or its machine is one added here). */
  machineInstall: boolean
  /** The newest release the app was tested with, for a harness that has a
   *  tested range. */
  maxTested?: string
}

/**
 * The update waiting for a tab, or null. A newer release than the one
 * installed is waiting (it is installed first); so is one the harness says
 * it installed itself (on this computer the restart alone applies it; on
 * another machine the install step runs there too, so the version the
 * restart starts is the newest, where the machine can run it).
 */
export function waitingUpdate(s: UpdateSigns): WaitingUpdate | null {
  const newer = !!s.latest && safeUpdateVersion(s.latest) && !!s.installed && safeUpdateVersion(s.installed) && compareVersions(s.latest, s.installed) > 0
  const far = isFarKind(s.kind)
  // Newer than the newest tested release: still applied (the supported
  // range warns and allows it at launch), and warned on its chip.
  const untested = newer && !!s.maxTested && safeUpdateVersion(s.maxTested) && compareVersions(s.latest!, s.maxTested) > 0 ? { untested: true as const } : {}
  if (newer) {
    const installs = far ? s.machineInstall : s.localInstall
    if (installs) return { name: s.name, version: s.latest, installs: true, ...untested }
  }
  if (s.onScreen) return { name: s.name, ...(newer ? { version: s.latest } : {}), installs: far && s.machineInstall, ...untested }
  return null
}

/** Where the restart is in its run. */
export type RestartPhase = 'idle' | 'updating' | 'restarting'

/** The control as it is drawn: its state part (eased in to the left of the
 *  word) and its word, which never moves. */
export interface RestartFace {
  /** The state part, or null for none. */
  state: { mark: 'up' | 'tick'; text: string } | null
  word: string
  /** Tinted (an update waiting, or told). */
  adapt: boolean
  /** It takes no press (the run is on). */
  busy: boolean
}

export function restartFace(phase: RestartPhase, update: WaitingUpdate | null, told: boolean): RestartFace {
  if (phase === 'updating') return { state: null, word: RESTART_WORDS.updating, adapt: true, busy: true }
  if (phase === 'restarting') return { state: null, word: RESTART_WORDS.restarting, adapt: false, busy: true }
  if (told) return { state: { mark: 'tick', text: RESTART_WORDS.told }, word: RESTART_WORDS.restart, adapt: true, busy: false }
  if (update) return { state: { mark: 'up', text: updateStateWords(update.name) }, word: RESTART_WORDS.restart, adapt: true, busy: false }
  return { state: null, word: RESTART_WORDS.restart, adapt: false, busy: false }
}

/** One chip of the warning. */
export interface WarningChip {
  kind: 'state' | 'update' | 'untested' | 'machine'
  text: string
  /** The state chip's tint: working is the one to mind. */
  tone?: 'working'
}

/** The warning's chips: the session's state, the update a restart applies,
 *  and the machine on a tab on another machine. */
export function warningChips(working: boolean, background: number, update: WaitingUpdate | null, machine: string | null): WarningChip[] {
  const chips: WarningChip[] = [{ kind: 'state', text: stateChipWords(working, background), ...(working ? { tone: 'working' as const } : {}) }]
  if (update) chips.push({ kind: 'update', text: update.version ? `${update.name} ${update.version}` : update.name })
  if (update?.untested) chips.push({ kind: 'untested', text: RESTART_WORDS.untested })
  if (machine) chips.push({ kind: 'machine', text: machine })
  return chips
}

/** The button the warning opens on: Tell session while the session works or
 *  runs background tasks (where it can be told), else Restart. */
export function warningFocus(working: boolean, background: number, canTell: boolean): 'tell' | 'restart' {
  return canTell && (working || background > 0) ? 'tell' : 'restart'
}
