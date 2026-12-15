/**
 * Which SSH tabs go through the session helper on their machine (2.1.3-beta.17,
 * plan section A2, with plan-review finding 5), and what every other tab does.
 * Until 2.1.3-beta.38 every other tab took the usual SSH path unchanged; from
 * the remote cutover (ADR-046, below) only a reason on the NOT-YET list
 * (shared/remote-machines.ts REMOTE_NOT_YET) does, any other starts nothing
 * and the tab says its state, and the log says why in one line either way.
 *
 * Through the helper (in the app on Windows, macOS or Linux from
 * 2.1.3-beta.30; with no switch from 2.1.3-beta.38, the
 * remote cutover, below): the tab is a Claude Code
 * tab (or, from 2.1.3-beta.26, a plain terminal: below), it signs in by key
 * (or, from 2.1.3-beta.26, with its config's saved password: below),
 * has no container (a Terminal only tab may, from 2.1.3-beta.26: below) and no
 * Windows host (a post-connect command: below), and its
 * host, port and user are a machine added on the Machines page, checked, and
 * holding this build's helper. The SSH branch refuses a provider it does not
 * run before this is asked, so the tab is Claude Code or a plain terminal here.
 *
 * Its saved config's Connection decides the holder's kind (2.1.3-beta.19
 * section 1.2; ADR-030 S25's second kind, D13). SSH (an explicit `detachable:
 * false`) keeps beta.18's away clock. SSH Persistent (a config with no
 * `detachable` value is SSH Persistent, shared/types.ts SshConfig.detachable)
 * is kept until it is ended where the machine's last Check read that logind
 * does not end the user's processes at logout (machines.ts logoutCleanUp),
 * and goes through the helper only when the tab is not under tmux: its own
 * session last started on the usual path (a Restart of such a tab, or a
 * restored tab saved with no mark), or its config has a session there (a
 * registry tmux entry, or an open tab on the usual path), so one config never
 * has sessions on both paths. A tab keeps the path it started on.
 *
 * ADR-030 probe P3 on a clean-up host, FAIL, and its decided
 * fallback: where logind ends the user's processes at logout (`on`), an SSH
 * Persistent tab goes through the helper all the same, with the away clock
 * and not kept (`noReattach`: "no re-attach"): no holder outlives the login
 * that started it there, so its session ends with the tab, a quit or a lost
 * connection, and its next start carries on its conversation (index.ts).
 * Every tab on such a machine starts its holder from an exec that stays open
 * until the tab ends (`anchored`; ./session.ts RemoteDriver, the `anchor`
 * script): a holder started by the one-shot hold was gone 10 s after that
 * exec ended, so before this no tab of any kind could start through the
 * helper there. A restored tab with no mark is held to tmux
 * (`restoredUnmarked`), since the app cannot tell whether its last run went
 * through tmux, except on such a machine: there no session the app started
 * under tmux outlived its connection, which the last run's quit closed
 * (index.ts reads its config's tmux standing the same way).
 *
 * A machine whose logind gave the Check no
 * answer (`unread`: no loginctl there, or no logind, where processes outlive
 * a logout) is not such a machine, and nothing measured it. Every tab there
 * keeps what it had before: the one-shot hold for a tab that is not SSH
 * Persistent (a dropped connection comes back within two minutes), and the
 * usual path for an SSH Persistent one (`cleanUpUnread`), where tmux keeps
 * it. A helper-only tab (Codex) has no usual path and used to start nothing
 * there: it goes through the helper not kept, on the one-shot hold. A record
 * no Check of this build wrote (`unknown`) keeps the usual path for an SSH
 * Persistent tab, and the reason says to press Check. As built from
 * 2.1.3-beta.38 (the remote cutover): an `unread` machine takes an SSH
 * Persistent tab through the helper not kept, as a helper-only one, and an
 * `unknown` one starts nothing until a Check (Not checked, with Check).
 *
 * A tab marked as kept by the helper (its saved record's remoteVia, or its
 * last start this run) never takes the usual path: where the helper cannot be
 * used for it now, nothing starts, and the tab says the step that mends it.
 *
 * 2.1.3-beta.25 phase 2 (the plan's question Q1, decided):
 * a tab whose provider runs on another machine through the helper only (its
 * remote launch's `helperOnly`: Codex) has no usual path either. Where the
 * helper cannot take it, nothing starts and the tab says the step that mends
 * it (HELPER_ONLY_STEP), whatever the reason; its session never runs under
 * tmux, so its own standing there is not asked (its config's is: a config
 * that has one under tmux is held to it until that one is ended).
 *
 * 2.1.3-beta.26 (ADR-030 D20, parity rows Plain terminal and
 * Partner terminal): a plain terminal (a Terminal only tab or a partner
 * terminal) goes through the helper too, on the same checks, as a login
 * shell on its machine (./session.ts remotePlainLaunchSpec). It is never
 * kept: it ends with its tab, as its plain connection ends on the usual
 * path, whatever its config's Connection says, so no tmux standing or logind
 * read is asked for it. A Terminal only tab's post-connect command (D20: the
 * attach to a session started elsewhere) runs first in that login shell; it
 * keeps the usual path where its config saves a sudo password for it (the
 * usual path types it at the command's sudo prompt; the helper types none
 * yet) and where its machine's login shell is not of the sh family. A
 * container keeps the usual path, as for every tab (PLAIN_WHY says it in a
 * plain terminal's words).
 *
 * 2.1.3-beta.26 (ADR-030 D8): a CLI tab's post-connect command
 * (Claude Code, Codex) goes through the helper too, as a step in its login
 * shell before the CLI starts (./session.ts POST_CONNECT_CLI_WRAPPER), on the
 * same two conditions as a Terminal only tab's: no saved sudo password for it
 * and a login shell of the sh family. Every other check is the tab's own (an
 * SSH Persistent one is kept, and so on). A third condition is a CLI tab's
 * alone: a command read as opening a shell or a session of its own (su,
 * sudo -i, ssh to another machine, a tmux attach: shared/post-connect-shape.ts)
 * keeps the usual path, which starts the CLI inside that shell, where the
 * helper would start it only after that shell ends.
 *
 * 2.1.3-beta.26 (ADR-030 probe P2): a tab whose config keeps
 * a password goes through the helper too, on the same checks: its machine's
 * ssh signs in with that password through the app's askpass (./askpass.ts),
 * so the machine was added and checked with it. It keeps the usual path
 * only where the app cannot run that sign-in now (`passwordSignIn`: no
 * session helper program on this computer, one in a folder whose name has a
 * letter outside ASCII, which the Windows ssh client cannot start, or an ssh
 * older than 8.4), and the reason names which.
 *
 * 2.1.3-beta.26 (ADR-030 parity row Containers and sudo): the
 * two sudo-password conditions above are gone. A post-connect command's sudo
 * takes the config's saved sudo password through the helper (`sudo -A`, the
 * helper's asker mode, the app's one answer: ./session.ts SUDO_STEP), so a
 * saved sudo password no longer keeps a tab on the usual path. A Terminal
 * only tab whose config runs in a container goes through the helper too: its
 * container's entry runs as a step in its login shell after its command
 * (./index.ts plainTerminalOf), on the same checks as a post-connect
 * command's (a login shell of the sh family). Any tab whose Runtime the app
 * does not compose (a container name or folder it refuses, a Runtime of a
 * kind it does not know) keeps the usual path, which refuses it and says why
 * (`containerUnread`), where the helper would have started it on the machine
 * itself. A CLI tab in a container keeps the usual path
 * (`container`): its CLI would run inside the container, where the session
 * helper (its status line, hook events, tools and image paste) is not.
 *
 * The helper answers only a sudo the command
 * calls by that name (SUDO_STEP's function); the usual path types the saved
 * password at the first sudo prompt after the command, whatever ran that
 * sudo (a script, `/usr/bin/sudo`, `env X=1 sudo`, a Makefile). So a config
 * that saves a sudo password, whose command (its own, and a Terminal only
 * tab's container entry after it: helperPostConnect) calls no sudo by that
 * name, keeps the usual path (`sudoNotByName`), where the user would
 * otherwise type the password the config saves (D14). A helper-only tab
 * (Codex) and a tab whose session the helper keeps (marked) have no usual
 * path, so they go through the helper all the same. So does a config with
 * no post-connect command of its own (the recheck at the lane merge, F7): a
 * Terminal only tab's container entry alone is the app's composed entry,
 * which calls sudo by name or none, so the usual path would type nothing.
 *
 * 2.1.3-beta.30 (plan lane L1): two reasons a tab on a
 * Windows machine keeps the usual path are named here, ahead of the rules
 * that give them, so the lanes that add those rules share one set of words.
 * `windowsSudo` (given from plan step L6.5): a config that saves a sudo
 * password and has a post-connect command of its own on a Windows machine,
 * whose sudo answer is an sh function the Windows wrappers do not have;
 * `windowsShell` (plan C1, section 12 and question Q8; given by no rule
 * yet), a Windows machine whose ssh shell is one held by name in this build.
 *
 * 2.1.3-beta.30 (plan C7, step L6.5): on a Windows machine a post-connect
 * command runs in its ssh shell, cmd.exe or Windows PowerShell
 * (postConnectShell), and the opens-a-shell rule reads it as that shell
 * does (post-connect-shape.ts windowsCommandOpensShell). Any other ssh shell
 * there keeps the usual path (`windowsPostCommandShell`), as does a
 * Terminal only tab's container entry (sh text: `windowsContainer`). A CLI
 * tab's command that cmd.exe would let take the CLI's start with it keeps
 * the usual path (`windowsCmdLine`).
 *
 * 2.1.3-beta.38 (the remote cutover, lane CUT38; the owner, 13 Dec 2026:
 * "the goal is to remove legacy methods from the app", "We should stick to
 * migratijng to helper"): no tab has the old path to choose. Each reason
 * has one class (shared/remote-machines.ts REMOTE_ROUTE_REASONS): where the
 * machine is not ready (not added, not checked, no helper build, its update
 * failed, a saved password the config must correct) or the old path refuses
 * it too (`containerUnread`), nothing starts and the tab says its state and
 * the action that mends it; three reasons the old path once took
 * (`sudoNotByName`, `windowsSudo`, `cleanUpUnread`) go through the helper
 * all the same, as a helper-only tab's did; and only a reason on the NOT-YET list
 * (REMOTE_NOT_YET: a shape the helper cannot run yet, an app that cannot
 * run a password sign-in) still starts on the old path, as before, and says
 * so on the tab every time. 2.1.3-beta.39 (lane LEG39, PR 1): a session
 * already under tmux is no longer one: the helper attaches to it (`tmux`
 * on the route; ./tmux-reattach.ts). A config whose
 * machine is not added makes no exec: nothing is connected to, and nothing
 * installed, without the add flow's consent.
 *
 * This file imports nothing of Electron.
 */
import { containerTargetOf, type ContainerTarget } from './container-target'
import type { SSHOptions } from '../ssh-options'
import { logoutCleanUp, type RemoteMachineRecord } from './machines'
import type { HostPair } from './manifest'
import { cmdCommandTakesTheLine, postCommandOpensShell, windowsCommandOpensShell, type WindowsPostConnectShell } from '../../shared/post-connect-shape'
import { hostFlavour } from './host-flavour'
import { persistentTab } from '../../shared/ssh-persistent'
import type { HolderKind } from './scripts'
import { PASSWORD_SIGN_IN_ABSENT } from './askpass'
import { REMOTE_ROUTE_REASONS, type RemoteRouteReason, type RemoteUnderTmuxReason } from '../../shared/remote-machines'

export { PASSWORD_SIGN_IN_ABSENT }

/** The three standings that put a tab under tmux (PersistentStanding; shared/remote-machines.ts REMOTE_UNDER_TMUX_REASONS). */
export type TmuxReason = RemoteUnderTmuxReason

export type Route =
  | {
      via: 'helper'
      machine: RemoteMachineRecord
      kind: HolderKind
      /** The holder starts from an exec that stays open until
       *  the tab ends (./session.ts RemoteSessionOptions.anchored), on a
       *  machine whose logind ends the user's processes when the login that
       *  started them ends (`on`). Absent: the one-shot hold, as before. */
      anchored?: true
      /** An SSH Persistent tab its machine cannot keep (an
       *  `on` one, anchored; or, for a helper-only tab, one whose logind
       *  gave the Check no answer, on the one-shot hold): through the helper
       *  with the away clock, not kept ("no re-attach"), and its next start
       *  carries on its conversation. */
      noReattach?: true
      /** 2.1.3-beta.39 (lane LEG39, PR 1): the tab's session an earlier build
       *  left running under tmux on its machine, or that may be (which
       *  standing: the key REMOTE_ROUTE_STATES reads its state by, and its
       *  words): the helper's holder first runs the fixed attach step
       *  (./tmux-reattach.ts), and where no such session runs the step ends
       *  the launch with its none mark, and the app starts the tab again by
       *  its own Restart: a start of a tab with no tmux standing, kept as any
       *  new tab is (index.ts). Always with the away clock and
       *  `noReattach` for this start: tmux keeps that session, never the
       *  helper. Absent: a tab with no session under tmux.
       *  `containerConfig` (2.1.3-beta.39, containers under machines): the
       *  tab's config runs in a container, and the session it left under tmux
       *  ran there. The step is the machine's own (an attach to a tmux
       *  session on the machine), so this route is not a container route
       *  (no `container`): the launch carries the step alone, never the
       *  config's command and never the engine's sudo answer (index.ts). The
       *  start after the step's none mark has no tmux standing and takes the
       *  container route. */
      tmux?: { reason: TmuxReason; why: string; containerConfig?: true }
      /** 2.1.3-beta.32 (lane L15): its machine has another
       *  session helper file than the one this build carries there. The tab
       *  waits while the app installs this build's (index.ts, helper-update.ts:
       *  the Check's own install, with no user step), then starts again by its
       *  own Restart, which reads the machine's record again. Absent: the
       *  machine has this build's. */
      otherHelper?: true
      /** 2.1.3-beta.39 (containers under machines): the tab runs in this container, through a session
       *  helper placed in it (container.ts); `machine` is the machine that holds the container. Never
       *  anchored: a holder in a container is the engine's, not the login's. */
      container?: ContainerRun
    }
  /** 2.1.3-beta.38 (the remote cutover): `reason` is the key (of class
   *  `notYet`), which the tab's state is read by (shared/remote-machines.ts
   *  REMOTE_ROUTE_STATES), never `why`'s words. */
  | { via: 'today'; reason: RouteReason; why: string }
  /** A tab the helper cannot take now: nothing starts, and the tab says its
   *  state (`reason`'s, REMOTE_ROUTE_STATES), or for a marked or helper-only
   *  tab (RouteInput.helperOnly), `step`. */
  | { via: 'nothing'; reason: RouteReason; why: string; step: string }

/** The container a tab runs in, as the route read it (container-target.ts): the entry's checked fields, the config's own folder in it and its own post-connect command. */
export type ContainerRun = Omit<Extract<ContainerTarget, { kind: 'entry' }>, 'kind'>

/** An SSH Persistent tab's standing (2.1.3-beta.19 section 1.2). */
export interface PersistentStanding {
  /** Kept by the helper: the saved record's remoteVia, or its last start this run. */
  marked: boolean
  /** Its own session last started on the usual path this run, so that
   *  session runs under tmux (2.1.3-beta.39: the helper attaches to it). */
  sessionUnderTmux: boolean
  /** A tab the last restore brought back with no mark, not
   *  started since: saved before beta.19, last started on the usual path,
   *  or last started through the helper not kept,
   *  which leaves no mark, so the app cannot tell whether a session of it
   *  runs under tmux. Absent reads as false. */
  restoredUnmarked?: boolean
  /** Its own session is in the left-running registry (a tmux entry with its
   *  session id), or it is a Re-attach (index.ts reads both). Until
   *  2.1.3-beta.39 any session of its config under tmux, or an open tab of it
   *  on the usual path. */
  configUnderTmux: boolean
}

export interface RouteInput {
  /** The system the app runs on. From 2.1.3-beta.30 no rule
   *  reads it: a tab takes the session helper from the app on Windows, macOS
   *  and Linux alike. */
  platform: NodeJS.Platform
  ssh: SSHOptions
  /** A plain terminal: a Terminal only tab or a partner terminal (2.1.3-beta.26,
   *  through the helper too, never kept). */
  shellOnly: boolean
  /** The machine added for this tab's host, port and user, if any. */
  machine: RemoteMachineRecord | undefined
  /** The SHA-256 of this build's helper for a host's row, from its
   *  manifest; null when it has none for it. Asked with the machine's own
   *  system and architecture (2.1.3-beta.19: each row has its own; from
   *  2.1.3-beta.29, plan section 5.2, a row is both answers, never the
   *  architecture alone). */
  bundledSha256: (host: HostPair) => string | null
  /** An SSH Persistent tab's standing; absent reads as a new, unmarked tab
   *  whose config has nothing under tmux. */
  standing?: PersistentStanding
  /** 2.1.3-beta.25 phase 2: the tab's provider runs on another machine
   *  through the helper only (ProviderRemoteLaunch.helperOnly: Codex), so it
   *  never takes the usual path. Absent or false: it may. */
  helperOnly?: boolean
  /** 2.1.3-beta.26: why a tab whose config keeps a password
   *  cannot sign in through the helper now (askpass.ts SshSignIn.problem),
   *  or null when it can. Absent: no password sign-in is plugged in, so such
   *  a tab keeps the usual path. */
  passwordSignIn?: string | null
  /** 2.1.3-beta.38 (the remote cutover): why this config's saved password
   *  cannot be used for its machine now (askpass.ts SshSignIn.problem with
   *  its target, where the app's own problem is none: none saved here, one
   *  that does not read, different ones, one too long, one the machine
   *  refused), which an edit of the config mends; null or absent when it
   *  can be. */
  savedPassword?: string | null
  /** 2.1.3-beta.32 (lane L15): the update of its machine's
   *  helper failed for this start, and the tab is not kept by the helper nor
   *  helper-only: until 2.1.3-beta.38 it took the usual path; from the remote
   *  cutover it starts nothing (`oldHelper`: Helper update failed, Retry).
   *  Absent: a machine with another helper
   *  is updated first (Route `otherHelper`). */
  otherHelperFailed?: true
}

/** Why each tab takes the usual path (or starts nothing, or is attached to under tmux), as the log line says it. */
export const ROUTE_WHY = {
  /** 2.1.3-beta.39: the three words of a tab under tmux (Route.tmux), said on its toast and in its log once its attach is
   *  confirmed (the step's mark): they say what the tab IS, never that it may be. A tab whose session is gone says nothing:
   *  it starts again as a new tab. */
  sessionUnderTmux: 'this tab\'s own session was started under tmux, and still runs there',
  /** A restored tab with no mark (PersistentStanding.restoredUnmarked). */
  restoredUnmarked: 'this tab came back from the last run with no mark of the session helper, and its session there runs under tmux',
  configUnderTmux: 'this tab\'s own session was left running under tmux on its machine',
  /** A machine whose logind reads `on` gives no reason:
   *  it takes the tab through the helper not kept (Route.noReattach). */
  cleanUpUnknown: 'its machine\'s last check did not read whether logind ends your processes when you log out; press Check on the Machines page',
  /** A machine whose logind gave the Check
   *  no answer kept an SSH Persistent tab on the usual path, where tmux kept
   *  it. 2.1.3-beta.38 (the remote cutover): given by no rule; the tab goes
   *  through the helper not kept (Route.noReattach), as a helper-only one did. */
  cleanUpUnread: 'its machine\'s last check got no answer from logind (no loginctl there, or no logind), so an SSH Persistent session there runs through the session helper not kept',
  /** 2.1.3-beta.39 (containers under machines): the tab runs in a container its machine holds, through a
   *  session helper placed in it. The route gives the first (its config names one the machine keeps no entry
   *  for); the start gives the other three, once it has read the container (container.ts). */
  containerNotFound: 'its config names a container its machine keeps no entry for',
  containerStopped: 'its container is not running, and its entry joins a running container',
  containerNotSupported: 'its container runs Windows, or no session helper of this build runs on its system and architecture',
  containerNoEngine: 'its machine\'s container engine could not be run for it (not installed, not allowed for its user, or its sudo keeps no ticket between two commands)',
  /** The machine's sudo is what stood in the way of the engine: it asked a password and the config saves none, or the one saved was refused. */
  containerSudo: 'its machine\'s container engine needs sudo, and the config saves no sudo password the machine\'s sudo takes',
  /** 2.1.3-beta.39 (owner question 4): 2.1.2 ran a container config's own command on the machine, then the container step. A session helper placed in a container has no machine session to run it in yet, so the config keeps the usual path, which does. */
  containerPostCommand: 'its config runs a container and a post-connect command of its own, which the session helper does not run on the machine before the container step yet',
  /** 2.1.3-beta.26: a config whose Runtime the app does not
   *  compose (a container name or folder it refuses, or a Runtime of a kind
   *  it does not know: shared/container-command.ts composeRuntimeCommand),
   *  which the usual path refuses to start, saying why, where the helper
   *  would start it on the machine itself. */
  containerUnread: 'its config\'s Runtime settings do not read (a container name or folder the app does not accept, or a Runtime of a kind it does not know)',
  /** 2.1.3-beta.26 (D8): a post-connect
   *  command, or a Terminal only tab's container entry, on a
   *  machine whose login shell is not of the sh family (fish, tcsh), as the
   *  machine's Check reads it (machines.ts shellIsSh). */
  postCommandShell: 'its machine\'s login shell is not of the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), and the session helper runs a post-connect command only in one of those in this preview',
  /** 2.1.3-beta.30 (plan C7, step L6.5; lane L6's fix round): a post-connect
   *  command on a Windows machine whose ssh shell (its OpenSSH DefaultShell,
   *  as its last Check read it) the session helper cannot run one in there
   *  (postConnectShell). Lane L6's second fix round (review MAJOR F5(b)):
   *  PowerShell 7 and Git Bash run one when the record keeps their program,
   *  so this is a record that does not (one of an earlier build, until its
   *  next Check). */
  windowsPostCommandShell: 'its Windows machine\'s record does not keep where its ssh shell (its OpenSSH DefaultShell) is, and the session helper runs a post-connect command there only in that shell',
  /** 2.1.3-beta.30 (lane L6's second fix round, review MAJOR F5(b)): a CLI
   *  tab's post-connect command on a Windows machine whose ssh shell is Git
   *  Bash. The command itself would run there (a Terminal only tab's does),
   *  but the CLI's start after it would not be the CLI's own: Git Bash
   *  rewrites a value that looks like a folder, and starts a command file
   *  (a .cmd) through cmd.exe by its own quoting. Named without the CLI's
   *  name: Claude Code's tab and the other CLI's read it alike. */
  windowsGitBashCli: 'its post-connect command would run in Git Bash, its Windows machine\'s ssh shell, which rewrites a value that looks like a folder and starts a command file through cmd.exe by its own rules, so the session helper does not start the CLI after it there in this preview',
  /** 2.1.3-beta.30 (plan step L6.5; lane L6's fix round): a Terminal only
   *  tab's container entry on a Windows machine. The entry the app composes
   *  is sh text, which no Windows wrapper runs. */
  windowsContainer: 'it enters a container, and the session helper enters none on a Windows machine in this preview',
  /** 2.1.3-beta.30 (plan C7, step L6.5): a CLI tab's post-connect command on
   *  a Windows machine whose ssh shell is cmd.exe, which cmd.exe would let
   *  take the CLI's start, on the same line after it, with it
   *  (post-connect-shape.ts cmdCommandTakesTheLine). Named without the
   *  CLI's name: Claude Code's tab and Codex's read it alike. Lane L6's
   *  fix round (review MINOR): its words name everything that reader reads,
   *  with the lines cmd.exe refuses whole. */
  windowsCmdLine: 'its post-connect command holds rem, if, for, a label or a line end, leaves a quote, a bracket or the line open, closes a bracket it did not open, or has an empty command or a redirection with no file, which on a Windows machine whose ssh shell is cmd.exe keeps the session helper from starting the CLI after it in this preview',
  /** 2.1.3-beta.30 (lane L6's fix round, review MAJOR): any tab's
   *  post-connect command that holds `%`, on a Windows machine whose ssh
   *  shell is cmd.exe: the helper's cmd.exe wrappers expand the variable
   *  that carries it once (session.ts CMD_TAKE_COMMAND), so a %NAME% in it
   *  is not expanded, where the usual path's typed line expands it. */
  windowsCmdPercent: 'its post-connect command holds %, and on a Windows machine whose ssh shell is cmd.exe the session helper runs it without expanding a %NAME% in it in this preview',
  /** 2.1.3-beta.26 (D8, D14): a CLI tab's post-connect command
   *  read as opening a shell or a session of its own (post-connect-shape.ts),
   *  where the usual path starts the CLI inside it. */
  postCommandOpens: 'its post-connect command opens a shell or a session of its own (su, sudo -i, ssh, a tmux attach or the like), which the usual SSH path starts Claude Code inside; the session helper starts it only after its post-connect command ends',
  /** 2.1.3-beta.26: a config that saves a sudo
   *  password, whose own post-connect command (with a Terminal only tab's
   *  container entry after it) calls no sudo by that name
   *  (post-connect-shape.ts callsSudoByName): a sudo in a script it runs, or
   *  by its folder, which the usual path types the saved password for, and
   *  the session helper does not answer (session.ts SUDO_STEP). Never given
   *  to a config with no post-connect command of its own (the recheck at the
   *  lane merge, F7), so its words name only the post-connect command.
   *  2.1.3-beta.38 (the remote cutover): given by no rule; the tab goes
   *  through the helper all the same, and such a sudo asks in its terminal. */
  sudoNotByName: 'its config saves a sudo password, and its post-connect command does not call sudo by that name, which is the only sudo the session helper answers in this preview (any other sudo asks in the terminal)',
  /** 2.1.3-beta.26: a config that keeps a password, where
   *  the app cannot run its sign-in through the helper now; the route adds
   *  why after a colon (RouteInput.passwordSignIn). */
  password: 'it signs in with a password, which the session helper cannot use from this app now',
  /** 2.1.3-beta.30 (plan step L6.5; named by lane L1, given by no rule
   *  yet): on a Windows machine, a config that saves a sudo password and
   *  has a post-connect command of its own, whether or not the command
   *  names sudo: the session helper's answer to sudo is an sh function
   *  (session.ts SUDO_STEP), which the cmd.exe and PowerShell wrappers do
   *  not have, and the usual path types the saved password at the prompt.
   *  Never given to a helper-only tab or a kept one, which go through the
   *  helper all the same (as sudoNotByName). 2.1.3-beta.38 (the remote
   *  cutover): given by no rule; every tab does. */
  windowsSudo: 'its config saves a sudo password and has a post-connect command, and on a Windows machine the session helper answers no sudo prompt in this preview (the sudo asks in the terminal)',
  /** 2.1.3-beta.30 (plan C1, section 12 and question Q8; named by lane L1,
   *  given by no rule yet): a Windows machine whose ssh shell (its OpenSSH
   *  DefaultShell, as its last Check read it: machines.ts outerShell) is one
   *  the session helper does not run through in this build, held by name. */
  windowsShell: 'its Windows machine\'s ssh shell (its OpenSSH DefaultShell) is one the session helper does not run through in this preview',
  /** 2.1.3-beta.38 (the remote cutover): a config whose saved password
   *  cannot be used now for a reason an edit of the config mends
   *  (RouteInput.savedPassword); the route adds why after a colon. */
  passwordSaved: 'its saved password cannot be used for its machine now',
  notAdded: 'its machine is not added on the Machines page',
  notChecked: 'its machine did not pass its last check on the Machines page; press Check there',
  noHelper: 'this build of the app carries no session helper for its machine\'s system and architecture',
  // 2.1.3-beta.32 (lane L15): said only once the app's own
  // update of that file failed (RouteInput.otherHelperFailed): no step for
  // the user, since the next start there tries again.
  oldHelper: 'its machine has a different session helper file from the one this build carries, and the app could not update it',
  /** 2.1.3-beta.38 (the remote cutover): given by no rule here. A tab's
   *  launch through the helper could not be made (index.ts: its records did
   *  not read, its machine's Check found no CLI, a Windows launch the record
   *  cannot make), where it once went the old way; the start adds why. */
  launch: 'its launch through the session helper could not be made',
} as const satisfies Record<RemoteRouteReason, string>

/** 2.1.3-beta.25 phase 2: why a helper-only tab (Codex) starts nothing,
 *  where ROUTE_WHY's words name Claude Code or the usual SSH path; every
 *  other reason reads as ROUTE_WHY says it. */
export const HELPER_ONLY_WHY: Partial<Record<keyof typeof ROUTE_WHY, string>> = {
  containerUnread: 'its config\'s Runtime settings do not read (a container name or folder the app does not accept, or a Runtime of a kind it does not know)',
  /** Never given to a helper-only tab (it goes
   *  through the helper not kept), worded for one all the same. */
  cleanUpUnread: 'its machine\'s last check got no answer from logind (no loginctl there, or no logind), so an SSH Persistent session could not be kept there',
  postCommandOpens: 'its post-connect command opens a shell or a session of its own (su, sudo -i, ssh, a tmux attach or the like), and the session helper starts Codex only after its post-connect command ends, so Codex would not run inside it',
  /** Never given to a helper-only tab (it goes
   *  through the helper all the same), worded for one all the same. */
  sudoNotByName: 'its config saves a sudo password, and its post-connect command does not call sudo by that name, which is the only sudo the session helper answers in this preview',
  /** 2.1.3-beta.30: never given to a helper-only tab (it goes through the
   *  helper all the same), worded for one all the same. */
  windowsSudo: 'its config saves a sudo password and has a post-connect command, and on a Windows machine the session helper answers no sudo prompt in this preview',
}

/** 2.1.3-beta.26: why a plain terminal (a Terminal only tab
 *  or a partner terminal) keeps the usual path, where ROUTE_WHY's words name
 *  Claude Code; every other reason reads as ROUTE_WHY says it. Now
 *  none does: a plain terminal's container goes through the
 *  helper (`container` is a CLI tab's reason only). */
export const PLAIN_WHY: Partial<Record<keyof typeof ROUTE_WHY, string>> = {}

/** A route's reason, by its key (ROUTE_WHY's). */
export type RouteReason = keyof typeof ROUTE_WHY

// 2.1.3-beta.38 (the remote cutover): routeReasonOf, which read a reason's
// key back from its words, is gone; a today or nothing route carries its key
// (Route.reason), and every reader reads that.


/** The reasons a tab can be sent to the usual path or start nothing for: every
 *  reason but the three of a tab attached to its session under tmux
 *  (2.1.3-beta.39: those take the helper, Route.tmux, and no rule gives them
 *  to `today`). */
export type UsualPathReason = Exclude<RouteReason, TmuxReason>

/** 2.1.3-beta.25 phase 2 (decided Q1): the step a helper-only tab's note
 *  names, by why the helper cannot take it, for a tab not kept by the helper
 *  (a kept one's is MARKED_STEP's). 2.1.3-beta.39: the three tmux reasons have
 *  none (a tab under tmux starts through the helper). */
export const HELPER_ONLY_STEP: Readonly<Record<UsualPathReason, string>> = {
  cleanUpUnknown: 'press Check on the Machines page, then Restart',
  cleanUpUnread: 'set its config\'s Connection to SSH, then Restart',
  containerUnread: 'mend its config\'s Runtime settings (the container name or folder), then Restart',
  containerNotFound: 'name a container its machine keeps in its config, then Restart',
  containerStopped: 'start its container, then Restart',
  containerNotSupported: 'use a container that runs Linux, on a system and architecture this build carries a session helper for',
  containerNoEngine: 'make its container engine usable for the machine\'s user, press Check on the Machines page, then Restart',
  containerSudo: 'save the sudo password the machine\'s sudo takes in its config (Edit config), then Restart',
  containerPostCommand: 'remove its config\'s post-connect command (or run it on the machine yourself first), then Restart',
  postCommandShell: 'remove its config\'s post-connect command, then Restart',
  postCommandOpens: 'make its config\'s post-connect command one that ends (a cd, or an environment set up), or remove it, then Restart',
  sudoNotByName: 'have its config\'s post-connect command call sudo by that name, or remove its saved sudo password, then Restart',
  password: 'set its config to sign in with a key, or mend what the note names, then Restart',
  windowsSudo: 'remove its config\'s saved sudo password or its post-connect command, then Restart',
  windowsPostCommandShell: 'press Check on the Machines page, then Restart',
  windowsGitBashCli: 'remove its config\'s post-connect command, or set that machine\'s OpenSSH DefaultShell to cmd.exe or PowerShell and press Check on the Machines page, then Restart',
  windowsContainer: 'set its config\'s Runtime to On the host, then Restart',
  windowsCmdPercent: 'write its config\'s post-connect command without %, or remove it, then Restart',
  windowsCmdLine: 'make its config\'s post-connect command one line without rem, if, for or a label, with its quotes and brackets closed and each command and redirection whole, or remove it, then Restart',
  windowsShell: 'set that machine\'s OpenSSH DefaultShell to a shell the session helper runs through, press Check on the Machines page, then Restart',
  notAdded: 'add its machine on the Machines page, then Restart',
  notChecked: 'press Check on the Machines page, then Restart',
  noHelper: 'use a machine whose system and architecture this build carries a session helper for',
  // 2.1.3-beta.32 (lane L15 review, MINOR): no Check for the user to press.
  // A helper-only tab waits for the app's own update of that file
  // (index.ts) and is never given this reason (only an unmarked tab with
  // the usual path is: RouteInput.otherHelperFailed); worded all the same
  // as the step that mends it, Restart, which runs the update again.
  oldHelper: 'Restart',
  passwordSaved: 'correct its config\'s saved password, then Restart',
  launch: 'press Check on the Machines page, then Restart',
}

/** The step a marked tab's note names, by why the helper cannot take it. */
export const MARKED_STEP = {
  check: 'press Check on the Machines page, then Restart',
  end: 'End it on the Machines page',
  /** Its machine was removed since (2.1.3-beta.19 final-head review): no card
   *  is left to End it on, and no Check can mend it. */
  removed: 'close this tab and choose End, then open its config again',
  /** 2.1.3-beta.32 (lane L15 review, MINOR): its machine's helper file is
   *  not this build's, and the app updates it itself; Restart runs that
   *  update again. A kept tab waits for the update (index.ts) and is never
   *  given this step; it is worded for one all the same. */
  restart: 'Restart',
} as const

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): the shell that runs a post-connect
 * command through the session helper on machine `m`: on a Windows machine
 * its ssh shell (its OpenSSH DefaultShell, else cmd.exe, as its last Check
 * read it: the record's `outerShell`) when that is cmd.exe or Windows
 * PowerShell, the two whose program the record keeps
 * (session.ts windowsOuterShellProgram); elsewhere its login shell when
 * that is of the sh family. None otherwise: such a tab keeps the usual path
 * (`postCommandShell`). Lane L6's second fix round (review MAJOR F5(b)):
 * PowerShell 7 and Git Bash too, when the record keeps that shell's program
 * (machines.ts outerShellPath; none: `windowsPostCommandShell`, press Check).
 */
export function postConnectShell(m: Pick<RemoteMachineRecord, 'flavour' | 'outerShell' | 'shellIsSh' | 'outerShellPath'>): 'sh' | WindowsPostConnectShell | undefined {
  if (hostFlavour(m) === 'windows') {
    if (m.outerShell === 'cmd' || m.outerShell === 'powershell') return m.outerShell
    return (m.outerShell === 'pwsh' || m.outerShell === 'git-bash') && !!m.outerShellPath ? m.outerShell : undefined
  }
  return m.shellIsSh ? 'sh' : undefined
}

export function routeSshTab(i: RouteInput): Route {
  // The build's helper for the machine, asked once (the rules below ask it).
  let asked: { host: HostPair; sha: string | null } | undefined
  const bundledSha256 = (host: HostPair): string | null => {
    if (asked?.host !== host) asked = { host, sha: i.bundledSha256(host) }
    return asked.sha
  }
  const r = routeOf({ ...i, bundledSha256 })
  // 2.1.3-beta.32 (lane L15): a tab the helper takes on a
  // machine with another helper file waits for its update (index.ts).
  if (r.via !== 'helper' || r.container || r.machine.helper.sha256 === bundledSha256(r.machine)) return r
  return { ...r, otherHelper: true }
}

function routeOf(i: RouteInput): Route {
  const ssh = i.ssh
  // 2.1.3-beta.26: a plain terminal is never kept, whatever
  // its config's Connection says (shared/ssh-persistent.ts persistentTab).
  const persistent = persistentTab(ssh, i.shellOnly)
  const marked = persistent && i.standing?.marked === true
  const helperOnly = i.helperOnly === true
  // A marked tab never takes the usual path: it would start a second CLI
  // under tmux beside the one its holder keeps. A helper-only tab has none
  // (decided Q1): its note says the step that mends it.
  // 2.1.3-beta.38 (the remote cutover): no other tab has one to choose
  // either. A reason of class `notYet` (shared/remote-machines.ts
  // REMOTE_ROUTE_REASONS: a shape the helper cannot run yet) is the only one
  // that still starts on the old path;
  // any other starts nothing, and the tab says its state and action.
  const today = (reason: UsualPathReason, step: string = MARKED_STEP.end, detail?: string): Route => {
    const words = (helperOnly ? HELPER_ONLY_WHY[reason] : i.shellOnly ? PLAIN_WHY[reason] : undefined) ?? ROUTE_WHY[reason]
    const why = detail ? `${words}: ${detail}` : words
    if (marked) return { via: 'nothing', reason, why, step }
    if (helperOnly) return { via: 'nothing', reason, why, step: HELPER_ONLY_STEP[reason] }
    return REMOTE_ROUTE_REASONS[reason].class === 'notYet' ? { via: 'today', reason, why } : { via: 'nothing', reason, why, step: HELPER_ONLY_STEP[reason] }
  }
  // 2.1.3-beta.38 (the remote cutover): the remote sessions switch is gone
  // (its value saved by an earlier build is never read), so no rule reads
  // one: every tab is routed as with the switch on.
  // 2.1.3-beta.38 (the remote cutover): a machine not added is the first
  // rule, so a config whose machine is not added makes no exec, whatever
  // its shape or standing: nothing is connected to, and nothing installed,
  // until the user presses Install and consents in the add flow.
  if (!i.machine) return today('notAdded', MARKED_STEP.removed)
  // What the machine's last Check read of logind, where one is added.
  const cleanUp = i.machine ? logoutCleanUp(i.machine) : undefined
  // 2.1.3-beta.39 (lane LEG39, PR 1): a tab whose session an earlier build
  // left under tmux is attached to by the helper (Route.tmux), not sent to the
  // usual path; every rule below still comes first. A helper-only tab's own
  // session never runs under tmux, and a Windows machine has no tmux.
  let tmux: { reason: TmuxReason; why: string } | undefined
  if (persistent && !marked && !helperOnly && hostFlavour(i.machine) !== 'windows') {
    const standing = i.standing
    // Where logind reads `on`, no session the app started
    // under tmux outlived the connection that started it, and the last
    // run's quit closed every one, so a restore names none there.
    const reason: TmuxReason | null = standing?.sessionUnderTmux ? 'sessionUnderTmux'
      : standing?.restoredUnmarked === true && cleanUp !== 'on' ? 'restoredUnmarked'
        : standing?.configUnderTmux ? 'configUnderTmux' : null
    if (reason) tmux = { reason, why: ROUTE_WHY[reason] }
  }
  // 2.1.3-beta.39 (containers under machines): a config that runs in a container (its machine's entry
  // by name, its Runtime read through the field map, or a docker exec line) goes through the session
  // helper placed in that container, a CLI tab and a Terminal only tab alike (container-target.ts). A
  // name or Runtime the app does not read starts nothing (Runtime not valid), and a name its machine
  // keeps no entry for starts nothing (Not found, Edit config). The rules below that read the machine
  // (its check, its helper) still apply: the entries and the ssh to the container are the machine's.
  const target = containerTargetOf(ssh, i.machine)
  if (target.kind === 'unread') return today('containerUnread')
  if (target.kind === 'notFound') return today('containerNotFound')
  const container = target.kind === 'entry' ? target : undefined
  // The command a tab's login shell runs first: the config's own, never a docker line a container entry consumed.
  const own = container ? container.postCommand ?? '' : ssh.postCommand ?? ''
  const postCommand = own.trim() !== ''
  // 2.1.3-beta.26: a saved password signs in through the
  // app's askpass, where the app can run it now. 2.1.3-beta.38 (the remote
  // cutover): where the app's own askpass cannot run (`password`, a standing
  // the user cannot mend from the app) the tab still starts on the old path,
  // which types the password itself; where only this config's saved password
  // cannot be used (`passwordSaved`), nothing starts until the config is
  // corrected.
  if (ssh.password) {
    const problem = i.passwordSignIn === undefined ? PASSWORD_SIGN_IN_ABSENT : i.passwordSignIn
    if (problem !== null) return today('password', MARKED_STEP.end, problem)
    if (i.savedPassword) return today('passwordSaved', MARKED_STEP.end, i.savedPassword)
  }
  // 2.1.3-beta.30 (plan step L5.6): a Windows machine is read from its
  // record, not from its config's remote OS: its Check read the system, the
  // ssh shell (a record keeps only one the form table has) and whether a
  // holder there outlives its connection (logoutCleanUp, from its job
  // reading), which the rules below use as they use any machine's.
  // (The rule for a machine not added is the first, above.)
  // 2.1.3-beta.32 (lane L15, second review round; "an
  // unreachable machine is retried on its next connection"): a machine whose
  // last Check failed ONLY because it could not be reached (`unreachable`,
  // which a beta.31 build stored too) and whose helper file is another one
  // goes on to the update, as a machine with no failed Check does: its tab
  // is no longer stopped at "press Check" for a machine that was only out of
  // reach. Any other failed Check, and an unreachable one whose helper is
  // this build's (nothing to update) or that this build carries none for,
  // still stops here.
  if (!i.machine.check.ok) {
    const want = i.machine.check.unreachable === true ? i.bundledSha256(i.machine) : null
    if (!want || i.machine.helper.sha256 === want) return today('notChecked', MARKED_STEP.check)
  }
  const bundled = i.bundledSha256(i.machine)
  if (!bundled) return today('noHelper', MARKED_STEP.check)
  // 2.1.3-beta.32 (lane L15; the owner: "if the helper needs
  // upgrading it should happen seamlessly"): another helper there no longer
  // sends the tab the usual way, nor holds a kept one until the user presses
  // Check: the rules below decide as for this build's helper, and a tab the
  // helper takes waits for the update (`otherHelper`). Only an update that
  // failed sends an unmarked tab the usual way, as before.
  // (routeSshTab marks it).
  if (i.machine.helper.sha256 !== bundled && i.otherHelperFailed === true) return today('oldHelper', MARKED_STEP.restart)
  // The post-connect wrappers are the machine's shell's own (session.ts
  // POST_CONNECT_WRAPPER and POST_CONNECT_CLI_WRAPPER for the sh family; from
  // 2.1.3-beta.30, plan C7 and step L6.5, the cmd.exe and Windows PowerShell
  // ones on a Windows machine, by its ssh shell: postConnectShell). A
  // container entry the app composes is sh text, so a Terminal only tab
  // that enters one on a Windows machine keeps the usual path too. Lane L6's
  // fix round: each Windows case with words of its own, so a POSIX machine's
  // are as before.
  // A container's login shell is the container's, read when the tab starts (sh family; the start refuses another).
  const runsIn = container ? 'sh' as const : postConnectShell(i.machine)
  const windows = hostFlavour(i.machine) === 'windows'
  if (container && windows) return today('windowsContainer')
  // Owner question 4: a container config's own command ran on the machine, then the container step, in 2.1.2. A tab through the
  // session helper placed in the container has no machine session to run it in, so a config that reads its container from its
  // Runtime and carries a command keeps the usual path, which does both, until a step of its own runs it on the machine first
  // (the machine's text outside the closed list of fixed scripts, and a two-phase tab: its lift names them). A container named by a
  // containerRef (nothing writes one yet) has no usual-path reading, so its command runs in the container's login shell.
  if (container?.from === 'runtime' && postCommand) return today('containerPostCommand')
  if (postCommand && runsIn === undefined) return today(windows ? 'windowsPostCommandShell' : 'postCommandShell')
  // Lane L6's second fix round (review MAJOR F5(b)): Git Bash runs a
  // Terminal only tab's command; a CLI tab's keeps the usual path, since the
  // CLI's start after it would not be the CLI's own (`windowsGitBashCli`).
  // 2.1.3-beta.30, lane L8 part 1 (item D): kept, for exactly this case (a
  // CLI tab, a command that is not blank, Git Bash as the ssh shell; with no
  // command the CLI starts by itself, as on any Windows machine). Git Bash
  // starts the CLI after the command through its own runtime, which rewrites
  // an argument that looks like a POSIX folder and builds the program's
  // command line by its own rules. Its switches that stop the rewrite
  // (MSYS_NO_PATHCONV, MSYS2_ARG_CONV_EXCL) are read from the environment
  // the CLI then inherits, with everything it starts (Claude Code's own Bash
  // tool runs Git Bash there), so they cannot hold for that start alone; and
  // a command file's exact cmd.exe line (the run mode's and the launch's
  // `line`, plan step L4.10) cannot pass through bash, which quotes each
  // argument again. Lifting it needs the helper to start the CLI after the
  // command itself, a helper step of its own.
  if (postCommand && !i.shellOnly && runsIn === 'git-bash') return today('windowsGitBashCli')
  // D8 runs a CLI tab's command as a step before the CLI: one that opens a
  // shell of its own would hold the CLI back until that shell ends (D14: no
  // saved shape worse off). A plain terminal's shell comes after it either way.
  // 2.1.3-beta.30 (plan step L6.5): read as the shell that runs it reads it.
  if (postCommand && !i.shellOnly && (runsIn === 'sh' || runsIn === undefined ? postCommandOpensShell(own) : windowsCommandOpensShell(own, runsIn))) return today('postCommandOpens')
  // 2.1.3-beta.30 (plan step L6.5): cmd.exe runs a CLI tab's command and the
  // CLI's start on one line (session.ts windowsCmdCliLine), and a command
  // that takes the rest of that line with it would leave the CLI unstarted
  // with nothing said: it keeps the usual path.
  if (postCommand && !i.shellOnly && runsIn === 'cmd' && cmdCommandTakesTheLine(own)) return today('windowsCmdLine')
  // Lane L6's fix round (review MAJOR): both cmd.exe wrappers run the
  // command as `%AICC_POST_CONNECT%`, which cmd.exe expands once
  // (session.ts CMD_TAKE_COMMAND), so a %NAME% inside it is never expanded,
  // where the usual path's typed line expands it: a command that holds `%`
  // keeps the usual path, for any tab.
  if (postCommand && runsIn === 'cmd' && own.includes('%')) return today('windowsCmdPercent')
  // The helper answers only a sudo its command calls
  // by that name (SUDO_STEP), where the usual path types the saved password
  // at any sudo prompt after the command; and (2.1.3-beta.30, plan step
  // L6.5) none on a Windows machine, whose wrappers have no sh function. A
  // tab with no usual path (Codex, or one whose session the helper keeps)
  // went through the helper all the same: that beats starting nothing, and
  // such a sudo asks in its terminal. 2.1.3-beta.38 (the remote cutover):
  // so does every tab (`sudoNotByName` and `windowsSudo` are given by no
  // rule; each is a known issue with its workaround in the Feature Guide).
  // 2.1.3-beta.39: a tab under tmux: the away clock, not kept (tmux keeps its session), its holder anchored where logind reads `on`,
  // and its attach asks nothing of logind (no cleanUpUnknown). It comes before the container's return, for a container config
  // too (`containerConfig`), as the tmux lane's contract has it (tmux-reattach.ts, session.ts remoteLaunchSpec): the step comes
  // first in the launch's -c text and ends the launch with status 0, after an attach and on the none mark, so the post-connect
  // wrapper and the CLI never run on that start, and a CLI is never started on the machine beside the container. Where the
  // session is gone (the none mark) main starts the tab again with its path set to `clock` (index.ts), no standing reads it as
  // under tmux, and that start takes the container route below. Sending the tab to the container route first would start a
  // second CLI in the container on the conversation the old one, still under tmux, keeps writing to.
  if (tmux) return { via: 'helper', machine: i.machine, kind: 'away', ...(cleanUp === 'on' ? { anchored: true as const } : {}), noReattach: true, tmux: container ? { ...tmux, containerConfig: true as const } : tmux }
  // 2.1.3-beta.39: a container tab's holder is the container engine's, which no logout of the machine's
  // user ends: it never waits on what logind read, is never anchored, and is never kept across the app's
  // quit (the container holds nothing between sessions): the away clock, and for an SSH Persistent tab "no
  // re-attach" (its next start carries on its conversation).
  if (container) {
    const { kind: _kind, ...run } = container
    return { via: 'helper', machine: i.machine, kind: 'away', ...(persistent ? { noReattach: true as const } : {}), container: run }
  }
  // A new SSH Persistent session is kept only on a machine that keeps it
  // past a logout; a marked one is held there already, and its holder
  // answers for itself. A record no Check of this build wrote says nothing
  // either way: press Check. (Not asked of a tab under tmux, which returned above: its attach asks nothing of logind.)
  if (persistent && !marked && cleanUp === 'unknown') return today('cleanUpUnknown')
  // A machine whose logind gave the Check no
  // answer kept an SSH Persistent tab on the usual path, where tmux kept it;
  // a helper-only tab (Codex), which has none, went through the helper not
  // kept, on the one-shot hold (nothing measured that a holder there ends
  // with its exec, and a kept one would be a guess). 2.1.3-beta.38 (the
  // remote cutover): so does every tab (`cleanUpUnread` is given by no rule;
  // a known issue with its workaround in the Feature Guide).
  if (persistent && !marked && cleanUp === 'unread') return { via: 'helper', machine: i.machine, kind: 'away', noReattach: true }
  // Where logind ends the user's processes when the login
  // that started them ends (`on`), a holder lives only while the exec that
  // started it is open: every tab's holder starts from one kept open for
  // it, and an SSH Persistent tab is not kept (P3's fallback, "no
  // re-attach"). A marked tab's holder runs already: it is attached to as
  // before.
  if (cleanUp === 'on' && persistent && !marked) return { via: 'helper', machine: i.machine, kind: 'away', anchored: true, noReattach: true }
  if (cleanUp === 'on' && !persistent) return { via: 'helper', machine: i.machine, kind: 'away', anchored: true }
  return { via: 'helper', machine: i.machine, kind: persistent ? 'until-ended' : 'away' }
}

/** A config that names a container under its machine cannot start on the usual SSH path (which would run it
 *  on the machine itself, outside the container it names): given where the container's route is the usual
 *  path's (a Windows machine's), until a later lane lifts it. */
export const CONTAINER_REF_WHY = 'its config names a container on its machine, which the usual SSH path cannot enter'

/**
 * 2.1.3-beta.26: the text a tab's login shell runs through the helper before its shell or its CLI (the
 * post-connect wrappers' AICC_POST_CONNECT): its config's own post-connect command. Undefined when there
 * is none (a command of spaces only is none).
 *
 * 2.1.3-beta.39 (containers under machines, one way in): the container's entry that followed it, and the
 * line that said the tab was back on the machine, are gone. A container tab runs through a session helper
 * placed in the container (container.ts), so its shell is the container's own, and when that shell ends the
 * tab ends, as any tab's does.
 */
export function helperPostConnect(ssh: Pick<SSHOptions, 'postCommand'>): string | undefined {
  return ssh.postCommand !== undefined && ssh.postCommand.trim() !== '' ? ssh.postCommand : undefined
}
