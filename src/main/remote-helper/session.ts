/**
 * A Claude Code SSH tab through the session helper on its machine
 * (2.1.3-beta.17, plan section A2; ADR-030 S25's first session kind; plan
 * v3's R9 holder and R10's launch with no typed line).
 *
 * The tab's terminal is the same HelperPty a local held session uses
 * (../session-helper/helper-pty.ts): a holder started by one exec
 * (`hold --detach`, which prints its record), then a connection whose stream
 * is a long `ssh -T` exec of the helper's `bridge` mode, so the holder's
 * frames (protocol section 15) ride ssh's pipes: no typed setup or launch
 * line, no sentinel parsing, no ConPTY between the app and the host. The
 * launch starts the CLI through the host user's login shell
 * (`<shell> -il -c 'exec "$0" "$@"' <program> <args>`, ADR-030 D8), values as
 * arguments, so what the user's rc files set reaches the CLI as on the usual
 * path; the `-il` PATH is the one the machine's record keeps. The program, its
 * arguments and the CLI's own variables come from the tab's provider package
 * (its remote launch, providers/types.ts ProviderRemoteLaunch; 2.1.3-beta.18
 * section 2); this file names no flag or variable of a CLI.
 *
 * The clipboard stand-in (2.1.3-beta.21; ADR-032; docs/remote/helper-protocol.md
 * section 15): from 2.1.3-beta.42 (lane MACP41, stage 6) the session helper on
 * the host writes it, not the app: a launch whose CLI runs clipboard programs
 * (`pictures: 'programs'`) names that to the holder, which makes the two
 * scripts, `xclip` and `wl-paste`, in the session's `bin/` folder there. The
 * launch's own text puts that folder first on the CLI's PATH where it is there
 * (`[ -d ] && [ ! -L ]`: a folder never made, or a link in its place, which
 * the holder refuses too, changes nothing): inside the `-c` wrapper,
 * after the rc files, for a login shell of the sh family
 * (CLIP_STAND_IN_WRAPPER), else, where no shell text runs, the holder does it
 * (`pictures: 'programs-path'`). The CLI's own image paste then reads the
 * picture the app sent the session; nothing of this computer is named there.
 * The app's paste route for the tab (src/main/paste/helper-route.ts, through
 * the remote helper's remoteTabPaste) sends the picture by putPicture, then
 * the key the launch read from the host's own keybindings file
 * (imagePasteKey); such a tab's own connection also reads its holder's screen
 * (screenRead), where the Claude package reads the paste's placeholder. A
 * start that attaches to a session kept for its tab reads nothing more: the
 * holder says in its hello whether it takes pictures (`picture`; one kept
 * from before offers `wayland` or `clipboard`, and takes a PNG only).
 *
 * Its own files (2.1.3-beta.18 section 3.2): before the hold, one exec reads
 * the host files the provider names (its hostReads: for Claude Code, the
 * settings files whose hooks the session keeps), as data, and beside it
 * (2.1.3-beta.19 section 3) one exec of the helper's field mode reads the
 * field that names the account the CLI is signed in as (its accountField),
 * for the tab's status line and header: ./host-reads.ts readHostForStart,
 * which every start of the tab runs, launch or attach; after the hold and
 * before the launch, one exec writes the files the provider's launch gives
 * into the session's own folder there (`~/.aicc/<did>/sessions/<sid>/`,
 * 0700), contents on standard input. They name the helper's path, its store
 * and the session id on the host: never an address, a port or a credential of
 * this computer. The folder goes at the session's end (`unsession`), and the
 * next Check removes, and names, any whose holder is gone (`sweep`); a quit
 * does not wait for the unsession exec, so a folder a quit leaves stays until
 * that Check. The list of kept sessions taken at start-up removes none (from
 * 2.1.3-beta.25; 2.1.3-beta.19 section 6.3 to
 * 2.1.3-beta.24 it did: ./kept.ts listKept). A session kept until it is ended
 * keeps its folder.
 *
 * A dropped link (the ssh child ended, or a pong that never came) attaches
 * again from the last byte seen, with the holder's replay: HelperPty asks for
 * a new connection, and this driver tries a new bridge exec after 1, 2, 4, 8,
 * 16, 32 and 32 s (section 11's 1 to 16 s, then two tries more: 95 s of
 * waiting in all, inside a plain SSH tab's holder's two-minute away clock; a
 * kept session's holder has none), never after a
 * sign-in or host key failure, a hash mismatch, or a
 * bridge that finds no holder. A plain SSH tab (its holder has the away
 * clock) ends its session when it is closed or the app quits (`term.end`), as
 * a plain SSH session ends then (D13); a tab closed just as its link drops
 * sends its end once more, over a link of its own.
 *
 * An SSH Persistent tab (2.1.3-beta.19 section 1.2; ADR-030 S25's second
 * kind, D13, D19) has a holder that runs until it is ended (`hold
 * --until-ended`, ./kept.ts): closing the tab, a quit and an app update let go
 * of it (HelperPty.release: a term.detach, never a term.end, and no exit keys);
 * so does a link that stays down past the tries above (its Reconnect
 * attaches again; an attach again that finds no holder means the session is over
 * there, and the tab says so). Only End ends it (endKept: term.end over a
 * link of its own, then its folder). A start whose hold finds a holder for its
 * session (exit 3) asks list mode: one that runs until it is ended is
 * attached to (its replay, its newest status and its queued hook events,
 * once), and nothing is launched; a clock holder an earlier run left, or an
 * until-ended one with nothing launched in it, is ended first. The
 * host reads and the account field read (./host-reads.ts readHostForStart)
 * run again at such an attach, so its label and the source of its weekly bars
 * are set again (section 1.1's contract). The hold's record says the kind it
 * started (protocol.ts readRecord); a holder of the other kind than the tab
 * asked for is ended at once, and nothing is launched.
 *
 * Its status line, hook events and tools (2.1.3-beta.18 section 3.2): the
 * tab's connections ack `status`, `hooks` and `mcp`, and ./signals.ts routes
 * what comes on them: the status line to the tab's strip, the hook events to
 * the session signals module (attention, the canvas turn boundary, the
 * Watchdog), each tool stream to the tool host as the tab's session, with no
 * credential, the tool set an SSH tab has (the image fetch tool an image
 * paste and Snap use included). Its account label comes from the account
 * field each start reads on the host (./host-reads.ts readHostForStart), and
 * its per-model weekly buckets and extra usage from this computer's own usage
 * reading of that account, through the usage source its provider package
 * hands (session-signals/helper-status.ts setHelperAccount); the helper reads no
 * credential and calls no network. Prompt buttons and broadcast type into it by the
 * usual rule for a Claude Code tab.
 *
 * Its account (2.1.3-beta.20 section 3, Sign in on this machine): a tab whose
 * config names an account (`account`) reads the machine's sign-ins first, in
 * one exec (./host-accounts.ts readMachineAccounts), and starts on the
 * account's own folder there when it is signed in in it, on the machine's
 * own sign-in when that is the account, and otherwise starts nothing: no
 * holder, no CLI, and its note, and the renderer's notice, say why
 * (HostLaunchRefusal). On its own folder, the folder's links and settings
 * copy are brought up to date before the hold (`account refresh`). A sign-in
 * tab makes the account's folder instead (`account make`) and reads nothing:
 * its launch is the CLI's own sign-in in that folder.
 *
 * This file imports nothing of Electron.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import type { IDisposable, IEvent, IPty } from 'node-pty'
import { HolderConnection, HolderError } from '../session-helper/connection'
import type { PictureKey } from '../session-helper/picture-press'
import { HelperPty, LOST_EXIT_CODE, NO_EXIT_CODE, NothingStartedError, sayRetryGaveUp, type ConnectHooks, type HelperPtyDriver } from '../session-helper/helper-pty'
import { CLIPBOARD_CAP, HOOK_KINDS_OFFERED_WITH, SUDO_TOKEN_RE, WAYLAND_CAP, checkLaunch, holdReasonLine, readListing, readRecord, type ConversationFiles, type HolderRecord, type LaunchSpec, type ScreenRows, type SudoAskFrame } from '../session-helper/protocol'
import { stripSpoofableText } from '../../shared/safe-text'
import { noteLinkGivenUp } from '../helper-health'
import { isFinalReach, startedNothingAs, type ReachState, type SignInMissed } from '../../shared/machine-reach'
import { refusalPlaceOf } from '../../shared/machine-setup-rows'
import type { TabStanding } from '../../shared/reach-view'

/** Where a tab stands for main: the window's standings, and `exited` (its program's own exit, shown while linked), which is main's alone. */
export type DriverStanding = TabStanding | 'exited'
import { isPartnerPtyId } from '../../shared/multi-spawn-rule'
import { createReach, ReachLeft, systemAddresses, systemReachClock, type Reach, type ReachFailure, type ReachWaiter } from './reach'
import { launchFolderProblem, remoteFolderProblem } from '../../shared/remote-names'
import { windowsShellName } from '../../shared/remote-machines'
import type { ProviderId } from '../../shared/providers/ids'
import type { PasteKey, ProviderRemoteLaunch, RemoteAccounts, RemoteHelperCommands, RemoteHostFile, RemoteHostRead, RemoteLaunch, RemoteLaunchOptions, RemoteLimitsReading } from '../providers/types'
import type { HostAccountNotice, HostLaunchRefusal } from '../../shared/host-accounts'
import { accountBinding, accountSettingsMergeOf, accountSettingsText, machineAccounts, prepareAccountFolder, readMachineAccountsReach, stoppedAccountText, type HostProfile, type NotePress } from './host-accounts'
import { carryServersOnMachine, describeServerCarry } from './carried-servers'
import { noteSignInRan, ranSignInOf } from '../sessions/session-directory'
import { accountSettingsFindings, accountSettingsLine, accountSettingsRefusalNews, type SettingsMerge } from '../account-settings'
import { recordAccountSettingsFindings } from '../managed-launch-state'
import { ANCHOR_HELD, holderLabel, type HolderKind, type ScriptName } from './scripts'
import { listKept, machineHolds, scriptHostOf, untilEnded } from './kept'
import { afterHashLine, exitText, localSshEnd, markedLines, newNonce, notStartedLogLine, openScriptStream, readHashLine, readScriptResult, reachOf, runScript, sshFailure, type ExecResult, type OpenExec, type SshRunner, type SshTarget } from './ssh-exec'
import { isFollowedRead, sessionFilesInput } from './session-files'
import { MANAGED_LAUNCH_REFUSAL, launchRefusalText } from '../launch-refusal'
import { PLUGIN_FLAT_NAMES } from '../canvas/canvas-plugin-text'
import { readHostForStart, readLimitsCopyOnHost } from './host-reads'
import { RemoteSignals, type RemoteSignalDeps } from './signals'
import { limitsTabOf } from './machine-limits'
import type { HelperLimitsReport } from '../../shared/helper-limits'
import { homeSkillsLeft, launchFailure, launchHash, machineName, refusalText, type LaunchWords, type RemoteMachineRecord } from './machines'
import type { ScriptHost } from './host-scripts'
import { hasWindowsScript, windowsScriptInput, windowsUploadLines } from './scripts-windows'
import { hostFlavour, hostHelperOs, hostPathIsAbsolute, type WindowsJobReading } from './host-flavour'
import { postConnectShell, type PostConnectShell } from './route'
import { cmdCommandTakesTheLine, postCommandOpensOn } from '../../shared/post-connect-shape'
import { TMUX_REATTACH_STEP, TMUX_SID_RE } from './tmux-reattach'
import { routeStateLine } from '../../shared/remote-machines'
import { ContainerRefusal, type ContainerOpen, type ContainerReason } from './container'
import { attachInboxHolder, decisionInbox, detachInboxHolder, inboxStateFromHolder, noInboxWhy, readsHookReply, type InboxHolderPort } from '../canvas/decision-inbox'
import { tryGetProvider } from '../providers'
import { ASKPASS_ENDPOINT_ENV, ASKPASS_TOKEN_ENV } from './askpass'

/** The helper's session id for a remote tab: always the same for the same app
 *  id, never one a local terminal or agent session gets (`rm` and 30 hex). */
export function remoteSessionId(appPtyId: string): string {
  return `rm${createHash('sha256').update(`aicc-remote-session\0${appPtyId}`, 'utf8').digest('hex').slice(0, 30)}`
}

/** End's folder removal, asked again after `held` (2.1.3-beta.25, found by
 *  the remote e2e): the waits before each new try,
 *  3.25 s in all. A holder from before 2.1.3-beta.42 answers term.end before
 *  it drops its record (from then it drops it first: helper/src/serve.rs
 *  carry_out_end), and one killed on the host leaves
 *  its record until list mode drops it; until beta.24 the start-up list
 *  removed what End left. */
export const END_FOLDER_RETRY_MS: readonly number[] = [250, 1_000, 2_000]
/** How long a bridge exec may take to pass its hash line, and the hello after it. */
export const BRIDGE_OPEN_MS = 30_000
export const BRIDGE_HELLO_MS = 20_000

/** A Windows home folder, as a Windows record keeps it (host-flavour.ts: a
 *  drive path); a POSIX one starts with `/`. */
const WINDOWS_HOME_RE = /^[A-Za-z]:\\/

/** The folder a session starts in: the config's remote path made absolute
 *  against the host's home (`~`, `~/x`, a relative path), else the home.
 *  2.1.3-beta.30 (plan step L6.1): on a Windows machine, its home a drive
 *  path (the record's strict form, host-flavour.ts), the same by Windows'
 *  rules: `/` is read as `\`, `~\x` and `~/x` are under the home, a drive
 *  path or a share is kept, a path from the drive's root (`\x`) is on the
 *  home's drive, and any other is under the home. */
export function remoteCwd(remotePath: string | undefined, home: string): string {
  const p = (remotePath ?? '').trim()
  if (!p || p === '~') return home
  if (WINDOWS_HOME_RE.test(home)) {
    const base = home.replace(/\\+$/, '')
    const w = p.replace(/\//g, '\\')
    if (w.startsWith('~\\')) return `${base}\\${w.slice(2)}`
    if (/^[A-Za-z]:\\/.test(w) || w.startsWith('\\\\')) return w
    if (w.startsWith('\\')) return `${home.slice(0, 2)}${w}`
    return `${base}\\${w}`
  }
  if (p.startsWith('~/')) return `${home.replace(/\/+$/, '')}/${p.slice(2)}`
  if (p.startsWith('/')) return p
  return `${home.replace(/\/+$/, '')}/${p}`
}

/** The host account's own variables for a remote launch: what the probe read
 *  on the host (its home folder, user, login shell and PATH). Never a profile
 *  folder of this computer, so not the managed-launch choke point's; the
 *  profile-home guard in tests/wp1/managed-launch.test.ts names this one line.
 *  A POSIX machine's only (launchAccountEnv). */
const hostAccountEnv = (m: RemoteMachineRecord): Record<string, string> => ({
  HOME: m.home, USER: m.user, LOGNAME: m.user, SHELL: m.shell, PATH: m.path,
})

/** 2.1.3-beta.30 (plan C11, step L6.1): the account's variables a launch on
 *  machine `m` sends. A POSIX machine's are hostAccountEnv's. A Windows
 *  machine's are none: the launch asks for the holder's own environment
 *  (`envBase: 'own'`, the ssh logon's, built on the host), so it carries no
 *  POSIX name (HOME, USER, LOGNAME, SHELL, LANG), and no Path at all. */
function launchAccountEnv(m: RemoteMachineRecord): Record<string, string> {
  return hostFlavour(m) === 'windows' ? {} : { ...hostAccountEnv(m), LANG: hostLang(m) }
}

/** The login shell's `-c` text that starts the CLI (ADR-030 D8): the program
 *  is `$0`, its arguments follow. */
export const PLAIN_WRAPPER = 'exec "$0" "$@"'

/**
 * 2.1.3-beta.21 (ADR-032; docs/remote/helper-protocol.md section 15, the
 * clipboard stand-in): the `-c` text for a launch whose CLI reads a picture
 * through the stand-in. After the rc files it puts the session's bin/ folder
 * first on PATH, where that folder is (the holder makes it; 2.1.3-beta.42, lane
 * MACP41 stage 6: a folder that was never made, or was taken away, or a link
 * in its place, changes nothing, as a start with no stand-in), then starts the program as
 * PLAIN_WRAPPER does. The folder is the first argument after the program (`$1`,
 * shifted off before the exec), so no host path is in the text; an empty PATH
 * gets the folder alone, never a trailing colon, which would put the working
 * folder on PATH.
 */
export const CLIP_STAND_IN_WRAPPER = 'if [ -d "$1" ] && [ ! -L "$1" ]; then PATH="$1${PATH:+:$PATH}"; export PATH; fi; shift; exec "$0" "$@"'

/** What the stand-in's folder may not hold: PATH's separator, a control
 *  character, a single quote and a backslash (the holder's own scripts hold
 *  none of them: helper/src/picture.rs prepare, which answers `io` for such a
 *  folder, and the opened shell's text single-quotes the folder whole). A
 *  folder like that still starts the session, with no picture. */
const BIN_UNSAFE_RE = /[:'\\\u0000-\u001f\u007f]/

/** Lane MACP41 (stage 2, issue 813; the design's section 5): why a tab whose launch asks for pictures has none, when its
 *  holder offers none of `picture`, `clipboard` and `wayland`: a holder kept from before the update (a new launch always
 *  gets the current helper). In the paste hint's words, after "Image paste is not available in this tab: "; the toast's
 *  "restart tab" comes from the row `old-holder` (shared/picture-words.ts), never from this sentence. It names no system
 *  and no mechanism: a new system needs no new words.
 *  Stage 4: a Windows holder from before beta.30 is told the same; the words of its own branch are gone. */
export const PICTURE_OLD_HOLDER = 'the session helper holding this tab is from an earlier version of the app: start this tab again to paste pictures into it'

/** The two variables a holder may set for a session whose CLI reads the clipboard itself (a Linux holder's data-control
 *  socket's address): a launch whose environment names either, in any case, is refused `bad-field` by it, so such a
 *  launch says no reader and starts. Asked of no system (lane MACP41, stage 6): the rule is the same on every one, and
 *  no provider's launch names them. */
const HOLDER_SET_ENV_RE = /^(wayland_display|dbus_session_bus_address)$/i

/** Why a tab whose CLI reads the clipboard itself has no picture when its launch names a variable the holder sets (the
 *  old plan phase 5 words, kept). */
export const PICTURE_NO_ASK = 'its launch could not ask for it'

/** True for a launch that would ask for the clipboard reader beside an environment naming a variable its holder sets. */
function namesHolderVariable(pictures: string | undefined, env: Readonly<Record<string, string>>): boolean {
  return pictures === 'clipboard' && Object.keys(env).some((k) => HOLDER_SET_ENV_RE.test(k))
}

/**
 * The folder the holder makes the clipboard programs in for a launch,
 * `<session folder>/bin`, when the launch's CLI runs clipboard programs
 * (`pictures: 'programs'`) and the folder can go on PATH; null otherwise: then
 * PATH is the host account's. It asks nothing of the machine's system (lane
 * MACP41, stage 6): the holder decides what a system makes, and the text built
 * on this folder uses it only where it is there (the launch's own POSIX forms
 * only: a Windows machine's launch text has none). `sessionFolder`: the
 * session's own folder on the host (RemoteHelperCommands' `folder`).
 */
export function pictureBinFolder(cli: Pick<RemoteLaunch, 'pictures'>, sessionFolder: string | undefined): string | null {
  if (cli.pictures !== 'programs' || typeof sessionFolder !== 'string') return null
  const folder = sessionFolder.replace(/\/+$/, '')
  if (!folder.startsWith('/') || BIN_UNSAFE_RE.test(folder)) return null
  return `${folder}/bin`
}

/** 2.1.3-beta.29 (plan section 5.4, step L4.6): LANG on the host. The one
 *  its login gave, else en_US.UTF-8 on a Mac (not every macOS has a C.UTF-8
 *  locale) and C.UTF-8 on any other system. Every launch and run takes it. */
export function hostLang(m: Pick<RemoteMachineRecord, 'lang' | 'os'>): string {
  return m.lang ?? (m.os === 'Darwin' ? 'en_US.UTF-8' : 'C.UTF-8')
}

/** 2.1.3-beta.21: what a program the helper's run mode
 *  starts on the host gets as its environment (no terminal, no shell): the
 *  host account's own variables, as a launch has them, and LANG. Nothing of
 *  this computer's. 2.1.3-beta.30 (plan step L8.2, C11): on a Windows
 *  machine none. The run mode there lays the request's variables over its
 *  own (the ssh logon's), as a launch there asks for the holder's own
 *  (launchAccountEnv), and its record keeps no Path or POSIX name to send. */
export function hostRunEnv(m: RemoteMachineRecord): Record<string, string> {
  return hostFlavour(m) === 'windows' ? {} : { ...hostAccountEnv(m), LANG: hostLang(m) }
}

/** The session helper's commands for session `sid` on machine `m`, by the
 *  layout the scripts keep there (scripts.ts: `~/.aicc/<did>/helper/<folder>/aicc-helper`,
 *  `~/.aicc/<did>/store` and, for the session's own files,
 *  `~/.aicc/<did>/sessions/<sid>`), from the home folder the machine's check read. */
export function remoteHelperCommands(m: RemoteMachineRecord, sid: string): RemoteHelperCommands {
  if (hostFlavour(m) === 'windows') {
    // 2.1.3-beta.30 (plan step L6.1): the Windows table's layout
    // (scripts-windows.ts), `<local>\aicc\<did>\`, the helper's three files
    // in `helper\<folder>\`. The scripts find that folder as Windows names
    // it (GetFolderPath, its LocalApplicationData value), which a machine's
    // User Shell Folders may move off the profile's `AppData\Local`. Lane
    // L6's second fix round: named from the folder the record keeps
    // (`local`, the same reading by its last Check's probe). A record no
    // Check of this build wrote has none: its paths are the profile's
    // `AppData\Local`, as before, and a launch that names them there is
    // refused before it starts until a Check fills it (windowsStartGap).
    const local = m.local ?? `${m.home.replace(/\\+$/, '')}\\AppData\\Local`
    const device = `${local.replace(/\\+$/, '')}\\aicc\\${m.did}`
    return { helperPath: `${device}\\helper\\${m.helper.folder}\\aicc-helper.exe`, store: `${device}\\store`, sid, folder: `${device}\\sessions\\${sid}` }
  }
  const device = `${m.home.replace(/\/+$/, '')}/.aicc/${m.did}`
  return { helperPath: `${device}/helper/${m.helper.folder}/aicc-helper`, store: `${device}/store`, sid, folder: `${device}/sessions/${sid}` }
}

/** A tab's launch through the helper, as its provider gave it before anything
 *  was read on the host (./index.ts remoteLaunchOf). The driver reads the
 *  host files it names, asks the launch again with them, and writes its files. */
export interface RemoteLaunchPlan {
  /** The tab's provider, whose session the tool host serves. */
  readonly provider: ProviderId
  /** 2.1.3-beta.25 phase 2: what its CLI is called in the tab's notes (its
   *  package's displayName). Absent: Claude Code, as before. */
  readonly name?: string
  readonly via: ProviderRemoteLaunch
  readonly options: RemoteLaunchOptions
  readonly helper: RemoteHelperCommands
  /** The host files to read first (the provider's hostReads), in order. */
  readonly reads: readonly RemoteHostRead[]
  /** The launch asked with every read not made: its program, arguments and
   *  variables are the spec's, and the launch asked with the reads must give
   *  the same. */
  readonly first: RemoteLaunch
  readonly spec: LaunchSpec
  /** 2.1.3-beta.39 (lane LEG39, PR 3): files of core's own for the session's folder on the host, written with the
   *  provider's (the `files` exec) before the launch: the file a Windows machine's post-connect command runs from
   *  (postConnectFilesOf). Absent: none. */
  readonly ownFiles?: RemoteLaunch['files']
  /** PARI42 PR 9: what the provider says of the run that renews the tab's saved limits (its line is in the spec): the oldest
   *  version that answers it, and when not to run it. Absent: none is declared. */
  readonly limitsReading?: RemoteLimitsReading
}

/**
 * 2.1.3-beta.30 (lane L6's fix round, review MAJOR): why a tab's launch on a
 * Windows machine cannot go through the session helper in this build, or
 * null. Before the holder starts, a launch reads the host files its provider
 * names (the `reads` script) and writes the session's own files (`files`);
 * a table without one of them would fail such a start at its first exec
 * with no CLI started. Read from that table (`has`: hasWindowsScript). Lane
 * L8 part 1 added both (`files`, then `reads` in its fix round), so in this
 * build only a `has` that lacks one says that sentence.
 *
 * Lane L6's second fix round (the recheck's MINOR): the scripts alone never
 * lift it. Such a launch names the helper, its store and the session's
 * folder (remoteHelperCommands), which only the record's `local` folder
 * names right on a machine whose local application data folder was moved,
 * so a record with none (no Check of this build) is refused too, naming the
 * Check that fills it; the scripts' gap is said first. Any other launch,
 * and every launch on a POSIX machine: null.
 */
export function windowsStartGap(m: RemoteMachineRecord, plan: Pick<RemoteLaunchPlan, 'name' | 'reads' | 'first' | 'ownFiles'> | undefined, has: (name: ScriptName) => boolean = hasWindowsScript, ownFiles = 0): string | null {
  if ((!plan && ownFiles === 0) || hostFlavour(m) !== 'windows') return null
  const reads = (plan?.reads.length ?? 0) > 0
  // 2.1.3-beta.39 (lane LEG39, PR 3): the session's own files of core's (the post-connect command's file) are written by the same exec.
  const files = (plan?.first.files.length ?? 0) + (plan?.ownFiles?.length ?? 0) + ownFiles > 0
  const needs: string[] = []
  if (reads && !has('reads')) needs.push('read its settings files on the machine')
  if (files && !has('files')) needs.push('write the session\'s own files there')
  const name = plan ? plan.name ?? 'Claude Code' : 'The terminal'
  if (needs.length > 0) return `${name}'s launch needs the session helper to ${needs.join(' and ')}, which it does not do on a Windows machine`
  if ((reads || files) && !m.local) return `${name}'s launch names files in the session helper's folder on ${m.host}, and its record does not keep where that folder is (its local application data folder); press Check on its card`
  return null
}

/**
 * 2.1.3-beta.30 (plan step L8.2): the `files` exec's values and standard
 * input for a launch's files on machine `m`, after its nonce, device id,
 * install id and session (`head`). On a POSIX machine the sh table's: the
 * layout and the bytes as they are (from 2.1.3-beta.42, lane MACP41 stage 6,
 * no stand-in word and no helper folder: the holder makes the scripts). On a
 * Windows machine the Windows table's: the layout alone, and the bytes as the
 * upload's are, base64 lines (plan C1: never raw bytes through an outer
 * shell). Throws as sessionFilesInput does.
 */
export function sessionFilesExec(m: RemoteMachineRecord, head: readonly [string, string, string, string], files: RemoteLaunch['files']): { values: string[]; stdin: Buffer } {
  const { layout, stdin } = sessionFilesInput(files)
  if (hostFlavour(m) === 'windows') return { values: [...head, layout], stdin: windowsUploadLines(stdin) }
  return { values: [...head, layout], stdin }
}

/**
 * 2.1.3-beta.42 (PARI42 PR 6, D45): the values of the `plugin` exec a launch asks for (RemoteLaunch.pluginFiles): the session and
 * the flat names of the plugin's files the `files` exec wrote into the session's folder, comma-joined (all four, less a skill the
 * switches keep back). The same on both flavours: each table's `plugin` script moves them into the folder's own plugin/ tree.
 */
export function pluginFilesExec(head: readonly [string, string, string, string], names: readonly string[] = PLUGIN_FLAT_NAMES): string[] {
  return [...head, names.join(',')]
}

/** Lane L6's second fix round (review item 6a): above, the gate's refusal
 *  (windowsStartGap) as RemoteHelperPty's constructor throws it, so a
 *  marked or helper-only tab's note names a step that mends it (index.ts
 *  remoteHelperPty), not Press Check for a launch no Check mends. */
export class WindowsStartRefused extends Error {
  /** `later`: a launch this build does not do on a Windows machine (its
   *  script table's gap), which no Check mends; else the record's gap (its
   *  local folder), which a Check mends. */
  constructor(message: string, readonly later: boolean) {
    super(message)
  }
}

/**
 * What the CLI is started with on the host: the provider's program,
 * arguments and variables (`cli`, its remote launch), through the host
 * user's login shell when that is of the sh family, with the host account's
 * variables, LANG and TERM first and the terminal's own (`terminalEnv`: its
 * light or dark scheme) last. Throws when `cli.env` names a variable this
 * sets itself: the provider's launch never replaces one.
 *
 * 2.1.3-beta.21: a launch whose CLI runs clipboard programs (`cli.pictures`
 * `programs`, with `sessionFolder` the session's own folder on the host)
 * gets that folder's bin/ first on PATH where it is there (pictureBinFolder;
 * 2.1.3-beta.42, lane MACP41 stage 6: the holder makes it, so the text
 * guards it with `[ -d ] && [ ! -L ]`, a folder and no link, as the holder's own
 * check of it): inside the `-c` wrapper, after the rc files
 * (CLIP_STAND_IN_WRAPPER, the folder its first argument after the program),
 * for a login shell of the sh family. A launch outside it, which runs no rc
 * file here, is asked of the holder instead (`pictures: 'programs-path'`: the
 * holder puts the folder first on the program's PATH when it made the scripts).
 *
 * 2.1.3-beta.26 (ADR-030 D8): with its config's post-connect
 * command (`preLaunch`), the launch is `<shell> -il -c
 * POST_CONNECT_CLI_WRAPPER <shell> <folder> <stand-in folder or ''> <name>
 * <program> <args>` in the home folder, the command in POST_CONNECT_ENV
 * (never an argument). A login shell outside the sh family (2.1.3-beta.39, lane
 * LEG39, PR 2): fish `<shell> -il -c FISH_POST_CONNECT`, csh and tcsh
 * `<shell> -ic CSH_POST_CONNECT`, each with the tail LOGIN_CLI_TAIL and the hand-over
 * (the shell, the folder, the stand-in's folder, the CLI's name, its program and
 * arguments: shWords) in the environment (POST_CONNECT_TAIL_ENV,
 * POST_CONNECT_HAND_ENV); any other, the machine's sh: `/bin/sh -il -c
 * OTHER_POST_CONNECT_CLI_WRAPPER <shell> <folder> ...`, with the login shell as
 * its `$0`.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 1): `tmuxName` (tmuxSidOf's name) puts the
 * tmux re-attach step (tmux-reattach.ts TMUX_REATTACH_STEP) first in the
 * `-c` text of every shape below and the name first among the arguments
 * after the program, where the step takes it off: a tab whose session an
 * earlier build left running under tmux attaches to it; where none runs the
 * step says so and ends the launch (the none mark: the CLI is not started),
 * and the app starts the tab again with no step (index.ts). Throws for a name
 * outside the gate and for a Windows machine (no tmux there).
 */
export function remoteLaunchSpec(m: RemoteMachineRecord, cli: Pick<RemoteLaunch, 'program' | 'args' | 'env' | 'pictures' | 'conversationFiles'>, terminalEnv: Readonly<Record<string, string>>, remotePath: string | undefined, cols: number, rows: number, sessionFolder?: string, preLaunch?: PreLaunch, sudo?: SudoLaunch, tmuxName?: string): LaunchSpec {
  if (tmuxName !== undefined) {
    if (!TMUX_SID_RE.test(tmuxName)) throw new Error('the tmux session name is outside the gate (letters, digits, _ and -, at most 128)')
    if (hostFlavour(m) === 'windows') throw new Error(`${m.host} is a Windows machine: there is no tmux to attach to`)
  }
  // The step and its argument, where a name is given: the machine's shell reads the name first.
  const step = tmuxName === undefined ? '' : `${TMUX_REATTACH_STEP}; `
  const sid = tmuxName === undefined ? [] : [tmuxName]
  // 2.1.3-beta.26 (ADR-030 D8): a post-connect command runs
  // first, in the home folder (POST_CONNECT_CLI_WRAPPER); none when it is
  // only spaces. The route sends one only to a login shell of the sh family.
  const command = preLaunch !== undefined && preLaunch.command.trim() !== '' ? preLaunch.command : undefined
  // 2.1.3-beta.30 (plan C7, step L6.5): run by the machine's own shell
  // (route.ts postConnectShell): its login shell's kind, or on a
  // Windows machine its ssh shell.
  const runsIn = command !== undefined ? postConnectShell(m) : undefined
  if (command !== undefined && runsIn === undefined) throw new Error(postConnectShellRefused(m))
  // 2.1.3-beta.39 (lane LEG39, PR 2): a tab under tmux (tmuxName) runs none of it (the step ends the launch), so it takes the
  // form a login shell outside the sh family has with no command.
  const wrapped = command !== undefined && tmuxName === undefined
  const login = wrapped && (runsIn === 'fish' || runsIn === 'csh') ? runsIn : undefined
  // 2.1.3-beta.39 (lane LEG39, PR 3): cmd.exe and Git Bash run the command from its file (postConnectFileOf), the step of a line of cmd.exe's own.
  const fileStep = fileStepShellOf(runsIn, false, command)
  const folder = sessionFolderOn(m, remotePath)
  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell of the closed table is given the CLI's start as that shell's own command,
  // and the machine's sh runs it (POST_CONNECT_OPENS_WRAPPER): the login shell for one of the sh family, `/bin/sh -il` for any other login shell
  // outside it that is not fish or csh (PR 2 reads their command as sh text there too). Fish and the csh family read the command as their own text
  // and have no wrapper that hands the CLI to a shell it opens, so a shell of the table is refused there as any other is (postCommandOpensOn):
  // never started wrongly. Not for a start that attaches to a session left under tmux: the attach step never runs the command, so it is no reason
  // to refuse that attach.
  const opens = command !== undefined && (runsIn === 'sh' || runsIn === 'fish' || runsIn === 'csh' || runsIn === 'other') && tmuxName === undefined ? postCommandOpensOn(command, runsIn) : undefined
  if (opens?.kind === 'refused') throw new Error(POST_CONNECT_OPENS_REFUSED)
  if (fileStep !== undefined && sessionFolder === undefined) throw new Error('a post-connect command runs from a file in the session\'s own folder there, which this launch does not name')
  const name = preLaunch?.name || 'the CLI'
  // 2.1.3-beta.30 (plan step L6.2): on a Windows machine the program starts
  // itself, an .exe by its argument list and a command file by cmd.exe's
  // exact line (windowsProgramStart); after a post-connect command, from
  // the ssh shell's wrapper (step L6.5: windowsCmdCliLine,
  // powershellCliScript).
  const windows: { argv: string[]; line?: string; env?: Record<string, string> } | undefined = hostFlavour(m) !== 'windows'
    ? undefined
    : runsIn === 'cmd' || runsIn === 'git-bash'
      ? windowsCmdCliLine(m, folder, name, cli.program, cli.args, fileStep !== undefined ? { shell: fileStep, folder: sessionFolder!, wide: postConnectIsWide(command) } : undefined)
      : runsIn === 'powershell' || runsIn === 'pwsh'
        ? { argv: [windowsOuterShellProgram(m), '-NoExit', '-EncodedCommand', powershellEncoded(powershellCliScript(m, folder, name, cli.program, cli.args))] }
        : windowsProgramStart(m, cli.program, cli.args)
  // Lane MACP41 (stage 6): the POSIX forms below put the session's bin/ on PATH where it is there; a Windows machine's launch text has none.
  const bin = windows === undefined ? pictureBinFolder(cli, sessionFolder) : null
  const argv = windows
    ? windows.argv
    : opens?.kind === 'table'
      ? [runsIn === 'other' ? '/bin/sh' : m.shell, '-il', '-c', step + POST_CONNECT_OPENS_WRAPPER, m.shell, ...sid]
      : login !== undefined
        ? loginShellArgv(m, login)
        : wrapped && runsIn === 'other'
          ? ['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_CLI_WRAPPER, m.shell, folder, bin ?? '', name, cli.program, ...cli.args]
          : command !== undefined && runsIn === 'sh'
            ? [m.shell, '-il', '-c', step + POST_CONNECT_CLI_WRAPPER, m.shell, ...sid, folder, bin ?? '', name, cli.program, ...cli.args]
            : !m.shellIsSh
        // A login shell outside the sh family runs no wrapper (the program starts itself); the step needs one, so the machine's sh runs it, as the wrapper's own text is the same one word.
        ? (tmuxName === undefined ? [cli.program, ...cli.args] : ['/bin/sh', '-c', step + PLAIN_WRAPPER, cli.program, ...sid, ...cli.args])
        : bin
          ? [m.shell, '-il', '-c', step + CLIP_STAND_IN_WRAPPER, cli.program, ...sid, bin, ...cli.args]
          : [m.shell, '-il', '-c', step + PLAIN_WRAPPER, cli.program, ...sid, ...cli.args]
  const own: Record<string, string> = { ...launchAccountEnv(m), TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  // 2.1.3-beta.26: the sudo answer's variables, only beside a
  // post-connect command (the wrapper takes them; SUDO_STEP). None for the
  // Windows wrappers, which answer no sudo (route.ts `windowsSudo`).
  // 2.1.3-beta.39 (lane LEG39, PR 2): fish and csh have none: SUDO_STEP is sh text, and their command does not run in sh.
  const sudoEnv = (runsIn === 'sh' || (runsIn === 'other' && wrapped)) && sudo !== undefined ? sudoLaunchEnv(sudo) : {}
  const taken = new Set([...Object.keys(own), ...Object.keys(terminalEnv), ...windowsUnsent(m), ...Object.keys(windows?.env ?? {}), ...(command !== undefined ? [POST_CONNECT_ENV, POST_CONNECT_TAIL_ENV, POST_CONNECT_HAND_ENV, ...Object.values(SUDO_ENV)] : [])].map((k) => k.toUpperCase()))
  for (const k of Object.keys(cli.env)) {
    if (taken.has(k.toUpperCase())) throw new Error(`the provider's launch sets ${k}, which the session helper's launch sets itself`)
  }
  // 2.1.3-beta.39 (lane LEG39, PR 4): the start the shell opened by the command runs sets the launch's own variables first (opensCliStart): a shell
  // that clears its environment (nix-shell --pure, nix develop -i) would otherwise hand the CLI none of them, and a tab set to an account would start
  // on the machine's own sign-in. The provider's and the terminal's are set outright; the account's LANG, TERM and COLORTERM only where the shell has
  // none (what the user's command exported is kept). Not the account's HOME, USER, LOGNAME, SHELL or PATH (the shell's own), nor the command's or the
  // sudo answer's variables. The text is an argument of the opened shell's process: no secret goes in it (opensCliStart's note).
  const opened = opens?.kind === 'table'
    ? opens.rewrite(opensCliStart(folder, bin, cli.program, cli.args, { ...cli.env, ...terminalEnv }, { LANG: own.LANG, TERM: own.TERM, COLORTERM: own.COLORTERM }))
    : undefined
  const loginEnv: Record<string, string> = login !== undefined ? { [POST_CONNECT_TAIL_ENV]: LOGIN_CLI_TAIL, [POST_CONNECT_HAND_ENV]: shWords([m.shell, folder, bin ?? '', name, cli.program, ...cli.args]) } : {}
  // 2.1.3-beta.39 (lane LEG39, PR 2): under tmux the step ends the launch, so a login shell outside the sh family (whose plain form
  // follows the step) is given no command; the sh family's wrapper follows the step as it always did, and keeps its.
  const carriesCommand = command !== undefined && fileStep === undefined && (wrapped || runsIn === 'sh')
  const env: Record<string, string> = { ...own, ...cli.env, ...terminalEnv, ...(windows?.env ?? {}), ...(carriesCommand ? { [POST_CONNECT_ENV]: opened ?? command, ...sudoEnv } : {}), ...loginEnv }
  // Lane MACP41 (stage 6): where the program starts itself (a login shell outside the sh family, no wrapper of a command), no shell
  // text can put the folder on PATH, so the holder does it where it made the scripts; every other form says what the provider said.
  const pictures = bin !== null && !m.shellIsSh && !wrapped ? 'programs-path' : namesHolderVariable(cli.pictures, env) ? undefined : cli.pictures
  // The login shell starts in the home folder, where the command runs; the
  // wrapper goes to the session's folder after it.
  // 2.1.3-beta.44: which files are the session's conversation (the holder's part of the provider's word).
  const files = cli.conversationFiles
  const conversation = files && { named: files.named, ...(files.beside ? { beside: files.beside } : {}), ...(files.firstLine ? { firstLine: files.firstLine } : {}) }
  return { argv, cwd: command !== undefined ? m.home : folder, env, cols, rows, ...(windows?.line !== undefined ? { line: windows.line } : {}), ...(pictures !== undefined ? { pictures } : {}), ...(conversation ? { conversation } : {}), ...windowsLaunchFields(m) }
}

/** 2.1.3-beta.30 (plan C11, step L6.2): cmd.exe on a Windows machine, from
 *  the SystemRoot its record keeps (never ComSpec), when that is a plain
 *  drive path with no character cmd.exe acts on; else a sentence. */
function windowsCmdExe(m: RemoteMachineRecord): string {
  const cmd = typeof m.systemRoot === 'string' ? `${m.systemRoot.replace(/\\+$/, '')}\\System32\\cmd.exe` : ''
  if (!hostPathIsAbsolute(cmd, 'windows') || WINDOWS_CMD_ACTS_ON.test(cmd)) {
    throw new Error(`the record of ${m.host} keeps no plain Windows folder to start cmd.exe from (SystemRoot); press Check on its card`)
  }
  return cmd
}

/**
 * 2.1.3-beta.30 (plan C7, step L6.4): the program a plain or partner
 * terminal starts on a Windows machine: its own ssh shell (its OpenSSH
 * DefaultShell, else cmd.exe, as its last Check read it: the record's
 * `outerShell`), by itself and with no argument, which is what `ssh host`
 * gives there. cmd.exe is System32's under the record's SystemRoot
 * (windowsCmdExe), Windows PowerShell the record's own shell, the one every
 * script there runs in. Lane L6's second fix round (review MAJOR F5(b)):
 * PowerShell 7 and Git Bash by the program the record keeps for them
 * (machines.ts outerShellPath). A record that keeps none (one of an earlier
 * build), or no ssh shell read, is refused with a sentence that says to
 * press Check (the tab starts nothing and says so).
 */
export function windowsOuterShellProgram(m: RemoteMachineRecord): string {
  if (m.outerShell === 'cmd') return windowsCmdExe(m)
  if (m.outerShell === 'powershell' && hostPathIsAbsolute(m.shell, 'windows') && /\\powershell\.exe$/i.test(m.shell)) return m.shell
  const kept = m.outerShellPath
  if (kept !== undefined && hostPathIsAbsolute(kept, 'windows') && ((m.outerShell === 'pwsh' && /\\pwsh\.exe$/i.test(kept)) || (m.outerShell === 'git-bash' && /\\bash\.exe$/i.test(kept)))) return kept
  const shell = m.outerShell ? windowsShellName(m.outerShell) : 'not read'
  throw new Error(`the record of ${m.host} does not keep where its ssh shell (${shell}) is, so a terminal there does not start through the session helper; press Check on its card`)
}

/** 2.1.3-beta.30 (plan C7, step L6.5): why a post-connect command cannot
 *  run through the session helper on machine `m`, whose shell runs none
 *  (route.ts postConnectShell; the route refuses such a tab with its reason). */
function postConnectShellRefused(m: RemoteMachineRecord): string {
  return hostFlavour(m) === 'windows'
    ? 'its Windows machine\'s record does not keep where its ssh shell is, so its post-connect command cannot run through the session helper; press Check on its card'
    : 'its machine\'s login shell is not read, so its post-connect command cannot run through the session helper'
}

/** 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026: any
 *  legal Windows account name and folder works end to end): the session's
 *  folder on machine `m`, as remoteCwd makes it of the config's
 *  `remotePath`, when the machine's own rules take it, by the record's
 *  flavour, whatever the config says the machine is. Lane L7 part 2g (the
 *  orchestrator's decision of 6 Dec 2026): first the config's folder by the
 *  spawn door's rule (shared/remote-names.ts remoteFolderProblem: letters of
 *  any script, digits, spaces, an apostrophe and `. _ - ~ /`, on a Windows
 *  machine `\` and a drive at the start), then the whole folder, the
 *  machine's own home in it, by part 2f's rule (launchFolderProblem: never a
 *  control character, on a Windows machine nothing Windows forbids in a
 *  path). The home may hold what its account's name holds; each place the
 *  folder goes quotes it for its reader (the holder's folder field, the sh
 *  wrapper's `cd -- "$aicc_dir"`, cmd.exe's CMD_FOLDER_ENV, PowerShell's
 *  single-quoted literal). Throws, with a sentence, otherwise. */
function sessionFolderOn(m: RemoteMachineRecord, remotePath: string | undefined): string {
  const windows = hostFlavour(m) === 'windows'
  const asked = remotePath !== undefined && remotePath.trim() !== '' ? remoteFolderProblem(remotePath, windows) : null
  const folder = remoteCwd(remotePath, m.home)
  const problem = asked ?? launchFolderProblem(folder, windows)
  if (problem) throw new Error(`the session's folder on ${m.host} cannot be started in through the session helper: ${problem}`)
  return folder
}

/** 2.1.3-beta.30 (lane L7 part 2f): the variable that carries the session's
 *  folder to the cmd.exe line of a CLI tab with a post-connect command
 *  (windowsCmdCliLine), never the line itself, so the folder may hold `%`
 *  and every other character Windows allows in a path. cmd.exe expands it
 *  once, as it reads the line, and reads nothing in its value again (the
 *  value sits inside double quotes, where `& ^ ( )` are letters, and `/v:off`
 *  makes `!` one); the line clears the variable before the command runs, so
 *  neither the command nor the CLI sees it. Its value has no backslash at
 *  its end: the line adds one (`"%AICC_SESSION_FOLDER%\"`), so a drive's
 *  root (`C:\`) is that root. */
export const CMD_FOLDER_ENV = 'AICC_SESSION_FOLDER'

/** A character cmd.exe, or a command file re-reading its own line, acts on
 *  when it reads a path (windows-programs.ts windowsBatchFileCommand's
 *  rule): `" % & ^` or a control character. */
// eslint-disable-next-line no-control-regex
const WINDOWS_CMD_ACTS_ON = /["%&^\x00-\x1f\x7f]/
/** A character a value on a command file's line may not hold: `%` (cmd.exe
 *  expands it even inside quotes), `"` (it ends the quotes the value is in)
 *  or a control character (ADR-031's allow-listed values refuse the same). */
// eslint-disable-next-line no-control-regex
const WINDOWS_LINE_VALUE_REFUSED = /["%\x00-\x1f\x7f]/

/**
 * 2.1.3-beta.30 (plan step L6.2; C6, C11): how `program` (a Windows host's
 * full path, as its record or provider names it) starts with `args` there.
 *
 * - An `.exe` (or `.com`): by itself, from its argument list. No shell reads
 *   it, so no character of a path or an argument is acted on.
 * - A command file (`.cmd`, `.bat`: an npm shim): Windows starts one only
 *   through cmd.exe, which reads its line as commands. So it starts as
 *   cmd.exe from the record's SystemRoot with the exact line
 *   `"<cmd.exe>" /d /v:off /s /c ""<file>" "<arg>" ..."` (the local rule,
 *   windows-programs.ts windowsBatchFileCommand): no AutoRun, no `!`
 *   expansion, each argument in double quotes with any backslashes at its
 *   end doubled, so the program the file starts reads it back whole. A file
 *   whose path holds `" % & ^` or a control character, or an argument that
 *   holds `%`, `"` or a control character, is refused with a sentence:
 *   inside quotes `^ & ! ( )` are plain, but cmd.exe expands `%` there, and
 *   a `"` would end them.
 *
 * Anything else, or a path that is not a full Windows path, is refused with
 * a sentence (the tab starts nothing and says so).
 */
export function windowsProgramStart(m: RemoteMachineRecord, program: string, args: readonly string[]): { argv: string[]; line?: string } {
  const shim = windowsProgramIsShim(m, program)
  if (!shim) return { argv: [program, ...args] }
  checkWindowsLineValues(m, program, args)
  const cmd = windowsCmdExe(m)
  return { argv: [cmd], line: `"${cmd}" ${windowsShimArguments(program, args)}` }
}

/** cmd.exe's arguments on a shim's exact line, after `"<cmd.exe>" `: no
 *  AutoRun, no `!` expansion, the shim and each value in double quotes. */
const windowsShimArguments = (program: string, args: readonly string[]): string => `/d /v:off /s /c ""${program}"${windowsLineArgs(args)}"`

/** 2.1.3-beta.30 (plan step L6.2): whether a program on a Windows machine is
 *  a command file (.cmd, .bat: a shim cmd.exe runs) rather than a program
 *  (.exe, .com); throws, with a sentence, for one that is neither, a shim
 *  path with a character cmd.exe acts on, and a path that is not a full
 *  Windows one. */
function windowsProgramIsShim(m: RemoteMachineRecord, program: string): boolean {
  // A name with a dot or a space at its end is no full Windows path
  // (hostPathIsAbsolute), so the extension read here is the one Windows opens.
  const shim = /\.(cmd|bat)$/i.test(program)
  if (!shim && !/\.(exe|com)$/i.test(program)) throw new Error(`${program} on ${m.host} is neither a program (.exe) nor a command file (.cmd, .bat), so the session helper cannot start it`)
  if (shim && WINDOWS_CMD_ACTS_ON.test(program)) throw new Error(`the path ${program} on ${m.host} holds a character cmd.exe would act on (" % & ^ or a control character), so it is not started through the session helper`)
  if (!hostPathIsAbsolute(program, 'windows')) throw new Error(`${program} is not a full Windows path on ${m.host}`)
  return shim
}

/** 2.1.3-beta.30 (plan step L6.2): throws, with a sentence, for a value on a
 *  cmd.exe line that holds `%`, `"` or a control character. */
function checkWindowsLineValues(m: RemoteMachineRecord, program: string, values: readonly string[]): void {
  for (const a of values) {
    if (WINDOWS_LINE_VALUE_REFUSED.test(a)) throw new Error(`a value for ${program} on ${m.host} holds a character cmd.exe would act on (% " or a control character), so it is not started through the session helper`)
  }
}

/** Values on a cmd.exe line, each in double quotes after a space, a run of
 *  backslashes at a value's end doubled (the program reads `\"` as a quote). */
const windowsLineArgs = (args: readonly string[]): string => args.map((a) => ` "${a.replace(/(\\+)$/, '$1$1')}"`).join('')

/** 2.1.3-beta.30 (plan C11, step L6.1): the names a launch on a Windows
 *  machine never sends, neither itself nor from its provider or its
 *  terminal: the POSIX account's (hostAccountEnv's names, which hold PATH,
 *  and LANG), so any Path too, as Windows compares names without case. None
 *  on a POSIX machine. Named through hostAccountEnv, so the profile-home
 *  guard (tests/wp1/managed-launch.test.ts) still finds them in one line. */
const windowsUnsent = (m: RemoteMachineRecord): readonly string[] => (hostFlavour(m) === 'windows' ? [...Object.keys(hostAccountEnv(m)), 'LANG'] : [])

/** 2.1.3-beta.30 (plan C11, step L6.1; C6, step L6.2): a launch on a Windows
 *  machine is on its holder's own environment (`envBase`) and the bundled
 *  ConPTY beside the helper there (`conpty`; RemoteDriver falls back to the
 *  system one once when the holder cannot use it); none on a POSIX one. */
const windowsLaunchFields = (m: RemoteMachineRecord): Pick<LaunchSpec, 'envBase' | 'conpty'> => (hostFlavour(m) === 'windows' ? { envBase: 'own', conpty: 'bundled' } : {})

/** 2.1.3-beta.26: the variable that carries a Terminal only
 *  tab's post-connect command to POST_CONNECT_WRAPPER: never an argument
 *  (another user of the machine can read a process's arguments, not its
 *  environment), and unset before the command runs. */
export const POST_CONNECT_ENV = 'AICC_POST_CONNECT'

/** 2.1.3-beta.26 (ADR-030 parity row Containers and sudo):
 *  the variables that carry a launch's sudo answer to the post-connect
 *  wrappers (SUDO_STEP), beside its post-connect command: the token the app
 *  made for this launch, the session's store and id, and the helper's own
 *  path, sudo's askpass (helper/src/sudo.rs TOKEN_ENV, STORE_ENV,
 *  SESSION_ENV). Never the password: that goes over the holder's link only,
 *  to one ask carrying the token (RemoteDriver.answerSudo). */
export const SUDO_ENV = { token: 'AICC_SUDO_TOKEN', store: 'AICC_SUDO_STORE', session: 'AICC_SUDO_SESSION', askpass: 'AICC_SUDO_ASKPASS' } as const

/** 2.1.3-beta.26: what a launch needs to answer sudo in its
 *  post-connect command through the helper. */
export interface SudoLaunch {
  /** 64 lower-case hex, made for this launch (newSudoToken). */
  readonly token: string
  /** The helper's path on the machine (remoteHelperCommands): sudo's askpass. */
  readonly helperPath: string
  /** The session's store and id on the machine (remoteHelperCommands). */
  readonly store: string
  readonly sid: string
}

/** A sudo token: 32 random bytes as lower-case hex. */
export const newSudoToken = (): string => randomBytes(32).toString('hex')

/** The launch variables of `sudo` (SUDO_ENV). Throws for a token that is not
 *  64 lower-case hex. */
export function sudoLaunchEnv(sudo: SudoLaunch): Record<string, string> {
  if (!SUDO_TOKEN_RE.test(sudo.token)) throw new Error('a sudo token is 64 lower-case hex characters')
  return { [SUDO_ENV.token]: sudo.token, [SUDO_ENV.store]: sudo.store, [SUDO_ENV.session]: sudo.sid, [SUDO_ENV.askpass]: sudo.helperPath }
}

/** SUDO_STEP's own variables, unset on every way out. */
const SUDO_VARIABLES = 'aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass'

/** The `sudo` function SUDO_STEP made, forgotten (none was made with no token). */
const SUDO_FORGET = '[ -z "${aicc_sudo-}" ] || unset -f sudo'

/** The `case` patterns (`${#}:${1-}`) of sudo's
 *  forms that ask for no password and take no other option: `-k`, `-K`,
 *  `-V` and `-h` alone, and their long names. sudo-rs (Ubuntu's sudo from
 *  25.10, and the CI runner's from ubuntu-26.04) refuses each of them beside
 *  `-A` ("--reset-timestamp cannot be used together with --askpass", exit 1),
 *  where the original sudo takes it, so SUDO_STEP's function runs them as
 *  typed. */
const SUDO_ASKS_NOTHING = '1:-k|1:-K|1:-V|1:-h|1:--reset-timestamp|1:--remove-timestamp|1:--version|1:--help'

/**
 * 2.1.3-beta.26 (ADR-030 parity row Containers and sudo): the
 * post-connect wrappers' step before the command. It takes the launch's sudo
 * variables (SUDO_ENV) into its own and unsets them, so neither the command's
 * programs nor the CLI or shell after it are given them, with an rc file's
 * `set -a` off while it does (it is put back after). With a token it makes,
 * for the command alone, a `sudo` function that runs `sudo -A` in a subshell
 * with the helper's asker mode as SUDO_ASKPASS and the token, store and
 * session given to that sudo only (an alias named sudo is dropped first, as
 * it would break the function's definition): sudo then asks the app for the
 * password the tab's config saves through the holder (helper/src/sudo.rs),
 * and the password is never typed into the terminal. That sudo is given no
 * AICC_ASKPASS_TOKEN or AICC_ASKPASS_ENDPOINT (the lane merge's recheck, L1):
 * an ssh config that sends AICC_* (SendEnv) to a machine that accepts them
 * (AcceptEnv) would bring the app's own ssh askpass variables, and the
 * helper picks its askpass mode before its sudo mode (helper/src/main.rs),
 * so its ask would go to an askpass server that is not on the machine and
 * the saved sudo password would never be given. The function is
 * forgotten after the command (SUDO_FORGET). With no token nothing changes:
 * sudo asks in the terminal, as before. A sudo the command does not call by
 * that name (one in a script, or by its full path) asks in the terminal too.
 * A form of sudo's that asks for nothing
 * (SUDO_ASKS_NOTHING: `sudo -k` and the like, alone) runs as typed, with no
 * `-A` and none of the variables, as sudo-rs refuses it beside `-A`.
 */
export const SUDO_STEP = [
  'case $- in *a*) aicc_sudo_a=1; set +a ;; *) aicc_sudo_a= ;; esac',
  `aicc_sudo=\${${SUDO_ENV.token}-}`,
  `aicc_sudo_store=\${${SUDO_ENV.store}-}`,
  `aicc_sudo_sid=\${${SUDO_ENV.session}-}`,
  `aicc_sudo_pass=\${${SUDO_ENV.askpass}-}`,
  `unset ${SUDO_ENV.token} ${SUDO_ENV.store} ${SUDO_ENV.session} ${SUDO_ENV.askpass}`,
  `case $aicc_sudo in '') ;; *) unalias sudo 2>/dev/null; eval 'sudo() ( case \${#}:\${1-} in ${SUDO_ASKS_NOTHING}) command sudo "$@" ;; *) ${SUDO_ENV.token}=$aicc_sudo; ${SUDO_ENV.store}=$aicc_sudo_store; ${SUDO_ENV.session}=$aicc_sudo_sid; SUDO_ASKPASS=$aicc_sudo_pass; export ${SUDO_ENV.token} ${SUDO_ENV.store} ${SUDO_ENV.session} SUDO_ASKPASS; unset ${ASKPASS_TOKEN_ENV} ${ASKPASS_ENDPOINT_ENV}; command sudo -A "$@" ;; esac; )' ;; esac`,
  'case $aicc_sudo_a in 1) set -a ;; esac',
  'unset aicc_sudo_a',
].join('; ')

/** The `-c` test for a bash login shell outside its POSIX mode (bash run as
 *  `sh` keeps the other shells' guard). Every sh-family shell parses it. */
const BASH_NOT_POSIX = '[ -n "${BASH_VERSION-}" ] && ! shopt -oq posix'

/** bash only: `exit` and `logout` while the post-connect command runs clear
 *  the EXIT trap first, so the shell ends as the command asked (the status
 *  it would have had kept). Defined through `eval` because dash refuses a
 *  function named after a special builtin when it parses the line. */
const EXIT_AS_ASKED = `eval 'exit() { set -- "\${1-$?}"; trap - EXIT; builtin exit "$1"; }; logout() { set -- "\${1-$?}"; trap - EXIT; builtin logout "$1"; }'`

/** bash only: the wrapper's own functions (`names`) forgotten before the
 *  shell takes its place. bash is the one sh-family shell that exports a
 *  function, under an rc file's `set -a`, so without this `exit` and
 *  `logout` would reach the shell after the command and every bash started
 *  from it, where an `exit` would pass by a script's EXIT trap. bash run as
 *  `sh` too: it exports functions in its POSIX mode as well. */
export function forgetOnBash(names: string): string {
  return `if [ -n "\${BASH_VERSION-}" ]; then unset -f ${names}; fi`
}

/**
 * 2.1.3-beta.26: the
 * `-c` text that runs `onStop` (fixed text of the app's) when Ctrl-C stops
 * the post-connect command, set before the command and cleared after it
 * (`trap - INT EXIT HUP`). An interactive shell gives up the rest of a typed
 * line when its foreground job dies of SIGINT (bash's jobs.c:
 * `executing_list`), so with nothing set the `-c` shell would exit and the
 * tab end, where the usual path's typed line leaves a prompt.
 *
 * - Any sh-family shell but bash: a trap on INT, which the shell runs (dash,
 *   zsh, any SIGINT the shell takes itself), so a loop in the command ends
 *   there too. The command's programs get SIGINT as usual (a trapped signal
 *   is reset in a child).
 * - bash: no trap on INT. With one, bash ends a loop in the command with no
 *   trap run (jobs.c, with SIGINT trapped and `loop_level` above 0), and with
 *   none it gives the whole `-c` line up (a DISCARD to the top level); either
 *   way its `-c` path then reaches exit_shell, which runs the EXIT trap. So
 *   the EXIT trap runs `onStop`, after Ctrl-C anywhere in the command (a
 *   loop, a list, a single program), and the rest of the command is given
 *   up, as at the usual path's prompt. Two other ends would reach it too,
 *   and pass by it: `exit` or `logout` in the command (EXIT_AS_ASKED), and
 *   the helper's hangup when the tab is closed (bash runs the EXIT trap on a
 *   fatal signal: the HUP trap clears it, so the session ends at once rather
 *   than starting a shell its end then has to kill).
 */
export function postConnectStopGuard(onStop: string): string {
  return `if ${BASH_NOT_POSIX}; then trap '${onStop}' EXIT; trap 'trap - EXIT; exit 129' HUP; ${EXIT_AS_ASKED}; else trap '${onStop}' INT; fi`
}

/**
 * 2.1.3-beta.26 (ADR-030 D20, with D8's login shell and
 * protocol change 10's fixed wrapper): the login shell's `-c` text for a
 * Terminal only tab with a post-connect command. After the rc files it takes
 * the command from POST_CONNECT_ENV, unsets that, runs the command (`eval`,
 * as the usual path's typed line runs at the login shell's prompt), then
 * starts the user's shell again (`$0`, the login shell's path) as an
 * interactive shell in its place, so the folder and what the command exported
 * carry over and the tab is a terminal after the command, as it is on the
 * usual path (an attach that is detached from comes back to a shell). The
 * command is the user's own saved text; this text is fixed.
 *
 * Ctrl-C while the command runs: postConnectStopGuard (the tab is left at an
 * interactive shell, as the usual path's typed line leaves a prompt). The
 * wrapper's own variable is unset on every way out (an rc file's `set -a`
 * would export it into the shell after), and on bash its own functions are
 * forgotten (forgetOnBash).
 *
 * 2.1.3-beta.26: SUDO_STEP before the command, so a saved
 * sudo password answers its sudo through the helper; its function and
 * variables go on every way out too.
 */
export const POST_CONNECT_WRAPPER = [
  `aicc_post_connect=$${POST_CONNECT_ENV}`,
  `unset ${POST_CONNECT_ENV}`,
  SUDO_STEP,
  postConnectStopGuard(`${SUDO_FORGET}; unset aicc_post_connect ${SUDO_VARIABLES}; ${forgetOnBash('exit logout')}; exec "$0" -i`),
  'eval "$aicc_post_connect"',
  'trap - INT EXIT HUP',
  SUDO_FORGET,
  `unset aicc_post_connect ${SUDO_VARIABLES}`,
  forgetOnBash('exit logout'),
  'exec "$0" -i',
].join('; ')

/**
 * 2.1.3-beta.39 (lane CPC39): the login shell's `-c` text for a container
 * config's own post-connect command, run on its MACHINE as a one-shot step of
 * its own before the tab enters the container (machineStepLaunchSpec). After
 * the rc files it takes the command from POST_CONNECT_ENV and unsets that, runs
 * it (`eval`, as the usual path's typed line ran it at the login shell's
 * prompt) with no positional parameters, and ends with the command's own exit
 * status: the tab enters the container only on 0. Ctrl-C while the command
 * runs ends the step with 130 (postConnectStopGuard, with `exit 130` as its
 * action), and `exit N` in the command ends it with N. No shell is started
 * after the command, and no sudo answer is made: the step is given no token,
 * so a sudo in the command asks in the terminal, and the config's saved sudo
 * password is the container engine's alone (it never reaches this text, a
 * variable of the step's or its argv). The command is the user's own saved
 * text, never an argument; this text is fixed.
 */
export const MACHINE_STEP_WRAPPER = [
  `aicc_post_connect=$${POST_CONNECT_ENV}`,
  `unset ${POST_CONNECT_ENV}`,
  postConnectStopGuard('exit 130'),
  'eval "$aicc_post_connect"',
  'aicc_status=$?',
  'trap - INT EXIT HUP',
  'exit $aicc_status',
].join('; ')

/** Lane L6's second fix round (review MAJOR F5(b)): the variable that
 *  carries GIT_BASH_PLAIN_WRAPPER to Git Bash. */
export const GIT_BASH_WRAPPER_ENV = 'AICC_POST_CONNECT_WRAPPER'

/**
 * Lane L6's second fix round (review MAJOR F5(b)): POST_CONNECT_WRAPPER for
 * a Terminal only tab on a Windows machine whose ssh shell is Git Bash,
 * which is bash: the same text, with the shell after the command started as
 * `$BASH` (the running bash's own program), not `$0`, and its own variable
 * unset first. It reaches Git Bash in GIT_BASH_WRAPPER_ENV, never on the
 * command line: Git Bash reads its command line by its own rules (a single
 * quote quotes, and a doubled backslash inside double quotes is one), which
 * would change this text. Its `-c` text is GIT_BASH_TAKE_WRAPPER, its `$0`
 * the word `bash`. No sudo answer goes with it (route.ts `windowsSudo`).
 */
export const GIT_BASH_PLAIN_WRAPPER = `unset ${GIT_BASH_WRAPPER_ENV}; ${POST_CONNECT_WRAPPER.split('exec "$0" -i').join('exec "$BASH" -i')}`

/** Lane L6's second fix round (review MAJOR F5(b)): Git Bash's `-c` text
 *  for GIT_BASH_PLAIN_WRAPPER: one word in double quotes, no backslash. */
export const GIT_BASH_TAKE_WRAPPER = `eval "$${GIT_BASH_WRAPPER_ENV}"`

/** 2.1.3-beta.39 (lane CPC39): MACHINE_STEP_WRAPPER for a Git Bash machine's step, in GIT_BASH_WRAPPER_ENV as GIT_BASH_PLAIN_WRAPPER is, its own variable unset first. It needs no file: it ends with the command's status and hands nothing on. */
export const GIT_BASH_STEP_WRAPPER = `unset ${GIT_BASH_WRAPPER_ENV}; ${MACHINE_STEP_WRAPPER}`

/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): the login shell's `-c` text for a CLI tab
 * whose post-connect command opens a shell of the closed table (nix develop,
 * nix-shell, poetry shell, pipenv shell, scl enable, a plain bash, zsh or sh;
 * shared/post-connect-shape.ts postCommandOpensRewrite). The command it runs
 * has the CLI's start already made that shell's own command (opensCliStart:
 * the session's folder, the launch's own variables, the stand-in's folder first on PATH, the CLI by
 * `exec`), so the CLI runs INSIDE the shell the command opened, as the usual
 * path typed it in, and nothing is left to start after the command: the text
 * ends with the command's own status, as MACHINE_STEP_WRAPPER does. After the
 * rc files it takes the command from POST_CONNECT_ENV and unsets that, makes
 * SUDO_STEP's answer for a sudo the command calls by that name (its function
 * goes with the wrapper's variables once the command ends), and runs the
 * command (`eval`) with no positional parameters, in the home folder. Ctrl-C
 * ends the wrapper as postConnectStopGuard does, with 130, after the CLI's own
 * handling of it. The guard's own functions on bash are made with an rc file's
 * `set -a` off, so none is exported into the CLI, which runs inside the
 * command (the CLI wrapper's forgetOnBash does that for what runs after it).
 * The command is the user's own saved text, never an argument of the login
 * shell (it rides in POST_CONNECT_ENV); this text is fixed. The start text the
 * rewrite put inside the command is NOT out of reach of the machine's other
 * users: it is an argument of the process the command opens (opensCliStart's
 * note says what it may and may not hold).
 */
export const POST_CONNECT_OPENS_WRAPPER = [
  `aicc_post_connect=$${POST_CONNECT_ENV}`,
  `unset ${POST_CONNECT_ENV}`,
  SUDO_STEP,
  'case $- in *a*) aicc_all=1; set +a ;; *) aicc_all= ;; esac',
  postConnectStopGuard(`${SUDO_FORGET}; unset aicc_post_connect ${SUDO_VARIABLES}; exit 130`),
  'case $aicc_all in 1) set -a ;; esac',
  'unset aicc_all',
  'eval "$aicc_post_connect"',
  'aicc_status=$?',
  'trap - INT EXIT HUP',
  SUDO_FORGET,
  `unset aicc_post_connect ${SUDO_VARIABLES}`,
  'exit $aicc_status',
].join('; ')

/** 2.1.3-beta.39 (lane LEG39, PR 4): why a launch refuses a command that opens a shell the table does not take (route.ts gives `postCommandOpens` for it and never sends one). */
const POST_CONNECT_OPENS_REFUSED = 'its post-connect command opens a shell the session helper cannot start the assistant inside'

/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): the CLI's start as the shell its
 * post-connect command opened is to run it (postCommandOpensRewrite's `start`),
 * a shell text: the session's folder, the launch's own variables set by
 * `export` with each value in single quotes (a shell that clears its
 * environment, nix-shell --pure or nix develop -i, would give the CLI none of
 * what the login shell's environment held), the clipboard stand-in's folder
 * first on PATH where there is one (after what the shell's environment put
 * there), and the CLI's program and arguments, each in single quotes, in the
 * process's own place (`exec`). A folder that cannot be opened ends it with 1,
 * the shell's own message above. A variable name a shell cannot set throws, as
 * a name the launch itself sets does: none is dropped.
 *
 * `vars` are the provider's variables and the terminal's, set outright. `defaults` are the account's LANG, TERM and COLORTERM, set only
 * where the shell has none: a value the user's own command exported, or the opened environment set (a locale, `export LANG=de_DE.UTF-8`),
 * is the one the CLI gets, as it is on the step path (POST_CONNECT_CLI_WRAPPER hands on what the command exported); a shell that cleared
 * them gets the account's. TERM reads `dumb` as none too: bash gives itself TERM=dumb when its environment has none (`nix develop -i` drops
 * TERM, and the `sh` of a nix shell is bash), so a test for an empty TERM would keep `dumb` for the CLI, which current Codex warns about and
 * asks to continue on at every start, and which takes the colours from a CLI. A `dumb` the user's command exported itself is read the same
 * way: the tab's terminal is not one. A name in `vars` is never also a default.
 *
 * SECURITY (ADR-009 note): this text is an ARGUMENT of the process the command opens (`bash -lc '<start>'`, `nix develop -c sh -c '<start>'`,
 * `nix-shell --run '<start>'`, `poetry run sh -c '<start>'`, `scl enable <collections> '<start>'`), so it can be read from the machine's
 * process list by its other users for as long as that process lives (with scl 1.x, the whole session). It is NOT confined to the holder's
 * environment variable: only the command's own text, before the rewrite, is. The values today are paths, switches and ids (the account's folder,
 * the terminal's colours, the locale, the CLI's own flags), never a credential. NO SECRET may be added to the launch's variables without moving
 * it out of this text first (tests/unit/remote-helper/post-connect-opens.test.ts pins the names the Claude Code launch sets today and reads
 * them for a secret's name; the other provider's names are its own launch tests' to keep).
 */
function opensCliStart(folder: string, bin: string | null, program: string, args: readonly string[], vars: Readonly<Record<string, string>>, defaults: Readonly<Record<string, string>>): string {
  const names = Object.keys(vars)
  const defaulted = Object.keys(defaults).filter((k) => !names.includes(k))
  for (const k of [...names, ...defaulted]) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error(`the launch sets a variable name a shell cannot set (${JSON.stringify(k)}), which the shell its post-connect command opens is given by name`)
  }
  return [
    `cd -- ${bashLiteral(folder)} || exit 1`,
    ...defaulted.map((k) => (k === 'TERM' ? `case \${TERM-} in ''|dumb) TERM=${bashLiteral(defaults[k])} ;; esac` : `[ -n "\${${k}-}" ] || ${k}=${bashLiteral(defaults[k])}`)),
    ...(defaulted.length > 0 ? [`export ${defaulted.join(' ')}`] : []),
    ...(names.length > 0 ? [`export ${names.map((k) => `${k}=${bashLiteral(vars[k])}`).join(' ')}`] : []),
    // Where the folder is (the holder makes it: lane MACP41, stage 6), as the other forms put it.
    ...(bin ? [`if [ -d ${bashLiteral(bin)} ] && [ ! -L ${bashLiteral(bin)} ]; then PATH=${bashLiteral(bin)}"\${PATH:+:$PATH}"; export PATH; fi`] : []),
    `exec ${[program, ...args].map(bashLiteral).join(' ')}`,
  ].join('; ')
}

/**
 * 2.1.3-beta.26: the `-c` text that
 * keeps the CLI's program and arguments (the wrapper's `"$@"` once its own
 * three are shifted off) in `aicc_exec`, each in single quotes with a `'`
 * inside one written `'\''`, so `eval "set -- $aicc_exec"` gives each back
 * whole (spaces, quotes, newlines and an empty one included) after the
 * post-connect command has run with no positional parameters. Parameter
 * expansion and builtins only, as every sh-family shell has them (no sed, and
 * no command substitution, which drops a trailing newline); a `''` it writes
 * is always an empty word, so zsh's RC_QUOTES reads it the same.
 */
const KEEP_CLI_ARGS = `aicc_exec=; for aicc_a in "$@"; do aicc_q=; while :; do case $aicc_a in *\\'*) aicc_q=$aicc_q\${aicc_a%%\\'*}"'\\''"; aicc_a=\${aicc_a#*\\'} ;; *) aicc_q=$aicc_q$aicc_a; break ;; esac; done; aicc_exec="$aicc_exec '$aicc_q'"; done; unset aicc_a aicc_q`

/** POST_CONNECT_CLI_WRAPPER's own variables, unset on every way out (an rc
 *  file's `set -a` would export them to the CLI or the shell after). */
const WRAPPER_VARIABLES = `aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec ${SUDO_VARIABLES}`

/** #925: what a wrapper adds where it could not open the session's folder after the post-connect command. */
const FOLDER_MAKE_HINT = 'If the folder is missing, make it here first.'

/** What a failed post-connect command's
 *  line adds, since Restart runs the same command again (`$aicc_cli` is the
 *  CLI's name). */
const HARMLESS_FAILURE_HINT = 'If the command can fail for a harmless reason, end it with ; true in the config\'s After connecting, run, and $aicc_cli starts anyway.'

/** The function a CLI tab's wrapper (and, from 2.1.3-beta.39, LOGIN_CLI_TAIL) ends in when the CLI cannot be started: one line saying why, then the login shell, interactive, in its place. */
const CLI_PLAIN_FUNCTION = `aicc_plain() { printf '\\r\\n[%s, so %s was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.%s]\\r\\n' "$1" "$aicc_cli" "\${2-}"; set -- "$aicc_sh"; ${SUDO_FORGET}; unset ${WRAPPER_VARIABLES}; ${forgetOnBash('exit logout aicc_plain')}; exec "$1" -i; }`

/** What a CLI tab's wrapper does once its command has ended with `$aicc_status`: the status's answer, the session's folder, the stand-in on PATH, the CLI's arguments back, its own variables unset, and the CLI in its place. Shared with LOGIN_CLI_TAIL. */
const CLI_AFTER_COMMAND: readonly string[] = [
  `case $aicc_status in 0) ;; 130) aicc_plain "The post-connect command was stopped" ;; *) aicc_plain "The post-connect command failed (exit status $aicc_status)" " ${HARMLESS_FAILURE_HINT}" ;; esac`,
  `cd -- "$aicc_dir" || aicc_plain "The session's folder could not be opened" " ${FOLDER_MAKE_HINT}"`,
  `case $aicc_bin in '') ;; *) if [ -d "$aicc_bin" ] && [ ! -L "$aicc_bin" ]; then PATH="$aicc_bin\${PATH:+:$PATH}"; export PATH; fi ;; esac`,
  'eval "set -- $aicc_exec"',
  `unset ${WRAPPER_VARIABLES}`,
  forgetOnBash('exit logout aicc_plain'),
  'exec "$@"',
]

/**
 * 2.1.3-beta.26 (ADR-030 D8): the login shell's `-c` text for
 * a CLI tab (Claude Code, Codex) whose config has a post-connect command,
 * run as a step before the CLI starts. Its arguments: `$0` the login shell's
 * path, `$1` the session's folder, `$2` the clipboard stand-in's folder or
 * empty (CLIP_STAND_IN_WRAPPER's), `$3` the CLI's name for the tab, then the
 * CLI's program and its arguments.
 *
 * It keeps those in variables of its own (the CLI's program and arguments in
 * `aicc_exec`, KEEP_CLI_ARGS) and clears them (`set --`) before the command
 * runs, so the command, and a script it sources with no arguments of its own
 * (an environment's setup script that reads `$1` as its folder, or one that
 * shifts its arguments away), sees no positional parameters, as at the usual
 * path's prompt.
 *
 * After the rc files it takes the command from POST_CONNECT_ENV, unsets that
 * and runs the command (`eval`) in the home folder, where the usual path
 * types it at the login shell's first prompt. Then, when the command
 * succeeded (status 0), it goes to the session's folder, as the usual path's
 * setup line does after the command (`cd -- <remote folder>`), so the CLI,
 * its settings and its conversation are the folder's whatever the command
 * did; puts the stand-in first on PATH, after anything the command put
 * there; and starts the CLI in its place (`exec`), with its program and
 * arguments whole and the variables the command exported. Every variable of
 * the wrapper's own is unset first, and on bash its functions are forgotten
 * (forgetOnBash), on this way out and the other.
 *
 * Where the CLI cannot be started after it (the command failed, Ctrl-C
 * stopped it, the folder could not be opened) the tab says why in one line
 * and starts the user's shell, interactive, in its place, where the usual
 * path leaves a prompt and asks before any launch. A failed command's line
 * also says how to have the CLI start after a harmless failure (end the
 * command with `; true`), since Restart runs the command again, where the
 * usual path would ask whether to launch anyway. D8 has the tab show the
 * error and offer "Open a plain shell"; the shell is opened at once instead,
 * with no button to press, as the usual path's prompt is there at once (the
 * ADR's D8 note of 2026-12-02). `exit` or `logout` in the command ends the
 * tab, as it ends the usual path's connection.
 *
 * The command is the user's own saved text, never an argument; this text is
 * fixed.
 *
 * 2.1.3-beta.26: SUDO_STEP before the command, so a saved
 * sudo password answers its sudo through the helper; its function goes as
 * soon as the command ends (SUDO_FORGET), before the CLI or a shell starts,
 * and its variables with the wrapper's own.
 */
export const POST_CONNECT_CLI_WRAPPER = [
  `aicc_post_connect=$${POST_CONNECT_ENV}`,
  `unset ${POST_CONNECT_ENV}`,
  SUDO_STEP,
  // `$0` is a function's name inside one in zsh (FUNCTION_ARGZERO): read here.
  'aicc_sh=$0',
  'aicc_dir=$1',
  'aicc_bin=$2',
  'aicc_cli=$3',
  'shift 3',
  KEEP_CLI_ARGS,
  // The command sees no positional parameters of the wrapper's.
  'set --',
  CLI_PLAIN_FUNCTION,
  postConnectStopGuard('aicc_plain "The post-connect command was stopped"'),
  'eval "$aicc_post_connect"',
  'aicc_status=$?',
  'trap - INT EXIT HUP',
  SUDO_FORGET,
  ...CLI_AFTER_COMMAND,
].join('; ')

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): the words of `words`, each in single quotes with a `'` inside one written `'\''`
 * (KEEP_CLI_ARGS's own form), so an sh reads each back whole with `eval "set -- $words"` (spaces, quotes, newlines and an empty
 * one included). A login shell outside the sh family is handed the CLI's program and arguments this way, in an environment
 * variable, so no fish or csh quoting is ever in play.
 */
export const shWords = (words: readonly string[]): string => words.map((w) => `'${w.replace(/'/g, `'\\''`)}'`).join(' ')

/** 2.1.3-beta.39 (lane LEG39, PR 2): the variable that carries the machine's-sh text a fish or csh launch hands its status to (LOGIN_PLAIN_TAIL, LOGIN_CLI_TAIL): fixed text of the app's, in the environment because a login shell of either kind would need its own quoting for it. */
export const POST_CONNECT_TAIL_ENV = 'AICC_POST_CONNECT_TAIL'

/** 2.1.3-beta.39 (lane LEG39, PR 2): the variable that carries what that tail starts from: the login shell, then for a CLI tab the session's folder, the stand-in's folder or empty, the CLI's name, its program and its arguments, each single-quoted (shWords). */
export const POST_CONNECT_HAND_ENV = 'AICC_POST_CONNECT_HAND'

/** What both tails begin with: the hand-over taken into the positional parameters, and the two variables gone. */
const LOGIN_TAKE_HAND = [
  `aicc_hand=$${POST_CONNECT_HAND_ENV}`,
  `unset ${POST_CONNECT_TAIL_ENV} ${POST_CONNECT_HAND_ENV}`,
  'eval "set -- $aicc_hand"',
  'unset aicc_hand',
]

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): what the machine's sh runs after a Terminal only tab's post-connect command ended in a fish or
 * csh login shell (FISH_POST_CONNECT, CSH_POST_CONNECT): the login shell started again, interactive, in its place, with the folder
 * and the environment the command left, as POST_CONNECT_WRAPPER's own last step does. Its first argument is the command's status,
 * which a plain tab does not read (it is left at a shell whatever the command's status was).
 */
export const LOGIN_PLAIN_TAIL = [...LOGIN_TAKE_HAND, 'exec "$1" -i'].join('; ')

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): what the machine's sh runs after a CLI tab's post-connect command ended in a fish or csh login
 * shell: its status is the first argument and what it starts from is POST_CONNECT_HAND_ENV (the login shell, the session's folder,
 * the stand-in's folder, the CLI's name, the CLI and its arguments). It keeps the CLI's program and arguments as
 * POST_CONNECT_CLI_WRAPPER does (KEEP_CLI_ARGS), clears the positional parameters, and then ends as that wrapper ends after its
 * command (CLI_AFTER_COMMAND): on 0 the session's folder, the stand-in first on PATH after anything the command put there, the
 * variables unset and the CLI in place; otherwise one line saying why and the login shell, interactive (`-i`), in its place. The
 * command's exit and environment are the login shell's own: the CLI starts with what the command exported (`set -gx`, `setenv`)
 * and not with its shell-only variables, and every sudo is the terminal's, since SUDO_STEP is sh text and the command did not run in sh.
 */
export const LOGIN_CLI_TAIL = [
  'aicc_status=$1',
  ...LOGIN_TAKE_HAND,
  'aicc_sh=$1',
  'aicc_dir=$2',
  'aicc_bin=$3',
  'aicc_cli=$4',
  'shift 4',
  KEEP_CLI_ARGS,
  'set --',
  CLI_PLAIN_FUNCTION,
  ...CLI_AFTER_COMMAND,
].join('; ')

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): the login shell's `-c` text for a post-connect command on a fish login shell
 * (`<shell> -il -c FISH_POST_CONNECT`, in the folder the launch gives it as the sh family's wrappers' are: the home folder for a CLI tab, the session's folder for a Terminal only tab). After the rc files it takes the
 * command from POST_CONNECT_ENV, erases that variable in the same `eval` (so no program the command starts is given it), runs the
 * command in fish's own syntax, and hands the command's status to the machine's sh (`exec /bin/sh -c "$TAIL" sh $status`): the tail
 * (LOGIN_PLAIN_TAIL, LOGIN_CLI_TAIL) is in POST_CONNECT_TAIL_ENV, the environment the command left goes on with the exec. `exit`
 * in the command ends the launch with its status, as it ends the sh wrappers'. One line, with no quote and no `!`: the text is the
 * same for every command and holds nothing of it.
 *
 * A Ctrl-C: the terminal's SIGINT reaches fish too, and fish ends its whole `-c` text on it (status 130: the tab ended with no line and
 * no shell, measured on a pseudo-terminal in CI, run 49935139599, where a bare launch ended so). The function on the signal, defined
 * first, hands the same tail status 130 instead (the tail says the command was stopped and starts the login shell, as the sh wrappers'
 * stop guard does: postConnectStopGuard). A handler on the `fish_exit` event did not run on that stop, so the signal is the guard's hook.
 */
export const FISH_POST_CONNECT = `function aicc_stop --on-signal INT; exec /bin/sh -c "$${POST_CONNECT_TAIL_ENV}" sh 130; end; eval "set -e ${POST_CONNECT_ENV}; $${POST_CONNECT_ENV}"; exec /bin/sh -c "$${POST_CONNECT_TAIL_ENV}" sh $status`

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): FISH_POST_CONNECT for csh and tcsh (`<shell> -ic CSH_POST_CONNECT`: `-l` is valid in the csh family
 * only alone, so no start-up file for a login shell is read, as for the exec the Check and a CLI with no command run in). The command
 * is taken into a shell variable by `:q` (one quoted word, newlines kept) and read from it by `eval ...:q`, with its environment
 * variable unset between: csh refuses a newline from a variable inside double quotes (`Unmatched '"'`, measured on tcsh in CI, run
 * 49918011739), so the `eval "...$VAR"` form of fish does not carry a command of more than one line. The shell variable is the
 * login shell's own and reaches no program.
 */
export const CSH_POST_CONNECT = `set aicc_command = $${POST_CONNECT_ENV}:q; unsetenv ${POST_CONNECT_ENV}; eval $aicc_command:q; exec /bin/sh -c "$${POST_CONNECT_TAIL_ENV}" sh $status`

/** 2.1.3-beta.39 (lane LEG39, PR 2): a container config's own command on a fish login shell, as MACHINE_STEP_WRAPPER is for the sh family: it ends with the command's exit status, and starts nothing after it. */
export const FISH_STEP = `eval "set -e ${POST_CONNECT_ENV}; $${POST_CONNECT_ENV}"; exit $status`

/** 2.1.3-beta.39 (lane LEG39, PR 2): FISH_STEP for csh and tcsh, the command taken as CSH_POST_CONNECT takes it. */
export const CSH_STEP = `set aicc_command = $${POST_CONNECT_ENV}:q; unsetenv ${POST_CONNECT_ENV}; eval $aicc_command:q; exit $status`

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): POST_CONNECT_WRAPPER for a login shell outside the sh family, fish and the csh family aside
 * (nu, xonsh, a PowerShell on Linux and the like): the machine's own sh (`/bin/sh -il -c`) runs the wrapper, with the login shell
 * as its `$0`, and starts the login shell again after the command with `-l`, the flag a plain tab starts it with (`-i` is the sh
 * family's, which not every shell takes). The command is read as sh text.
 */
export const OTHER_POST_CONNECT_WRAPPER = POST_CONNECT_WRAPPER.split('exec "$0" -i').join('exec "$0" -l')

/** 2.1.3-beta.39 (lane LEG39, PR 2): POST_CONNECT_CLI_WRAPPER for the same kind of login shell: the shell it falls back to when the CLI cannot be started is started with `-l`. */
export const OTHER_POST_CONNECT_CLI_WRAPPER = POST_CONNECT_CLI_WRAPPER.split('exec "$1" -i').join('exec "$1" -l')

/** The argv of a post-connect command's launch on a fish or csh login shell: the shell itself with its own text (`-il` for fish; the csh family takes `-l` only alone, so `-ic`). */
const loginShellArgv = (m: Pick<RemoteMachineRecord, 'shell'>, kind: 'fish' | 'csh'): string[] => (kind === 'fish' ? [m.shell, '-il', '-c', FISH_POST_CONNECT] : [m.shell, '-ic', CSH_POST_CONNECT])

/**
 * 2.1.3-beta.39 (lane LEG39, PR 3): a post-connect command on a Windows
 * machine whose ssh shell is Git Bash, and a cmd.exe one the one-line form
 * (CMD_TAKE_COMMAND) cannot run as typed (cmdCommandNeedsFile: it holds `%`,
 * or, in a CLI tab, it takes the rest of the line), runs from a FILE, as a
 * step of its own, and the CLI (or the tab's shell) starts after it with the
 * environment the step leaves. A cmd.exe command the one-line form carries
 * (every one it carried before this lane) keeps that form, which runs it in
 * the tab's own shell: its variables, its folder, a Ctrl-C and a `chcp` or
 * a letter outside ASCII in it behave as they did, so no saved shape ends up
 * worse off (the review's finding of 15 Dec 2026). One mechanism for every
 * shape the one-line form could not run as typed:
 *
 * - the file (POST_CONNECT_FILE) is the session's own file on the machine,
 *   written before the launch by the `files` exec (data, never run by it),
 *   next to the session's other files, and gone with the folder at the
 *   session's end; the command is in no argument and no variable;
 * - the step is the ssh shell reading that file as its input, so the command
 *   runs by that shell's own rules for a typed line, not a batch file's: for
 *   cmd.exe a lone `%` stays, `%NAME%` expands once and `rem` takes only its
 *   own line (`type FILE | cmd /d /q /k "@echo off"`: the file is cmd.exe's
 *   standard input through a pipe; a batch file would drop the `%` and expand
 *   `%%`); for Git Bash its own bash (`bash.exe FILE`, the file an argument, so
 *   its standard input stays the tab's: the file's first line starts that bash
 *   again as an interactive one on the same file, `bash -i`, the shell the usual
 *   path types the line at; the first run is not interactive, so it has read no
 *   start-up file when it writes the baseline below). The pipe's left side (`type`) runs in a child cmd.exe that reads
 *   its text a second time, so it is given the session's folder as
 *   `!AICC_STEP_FOLDER!` (`/v:on`), never `%AICC_STEP_FOLDER%`: a `%NAME%` in
 *   the folder's path is read once, by the line's own cmd.exe. A pipe and not
 *   `< FILE` (for a command that holds ASCII only):
 *   cmd.exe reading its standard input from a file loses every line after a
 *   `chcp` (its own, or one in the command, as a UTF-8 set-up line runs: the
 *   step then ends before its last lines; seen in the first cmd.exe live round
 *   and reproduced on Windows 11), where read from a pipe the lines after it
 *   run. A command with a letter outside ASCII is read from the file
 *   (`cmd /d /q /k "@echo off" < FILE`) under code page 65001, which the line
 *   sets before it: cmd.exe reads a pipe one byte at a time, so a letter of
 *   two or more bytes would reach the command as replacement characters.
 *   Such a command that runs `chcp` itself ends the step early, with no
 *   marker (below), as one that reads the keyboard does;
 * - the file ends with the step's own lines: the command's last status, a
 *   marker, the environment it leaves (cmd.exe's `set`, for Git Bash too, run
 *   through `cmd //c set`, so the CLI gets the values a Windows program
 *   started from that prompt gets; in Git Bash from a subshell that leaves out
 *   every function and every variable whose value holds a line end, which the
 *   take below, reading line by line, cannot carry: a continuation line is no
 *   `NAME=value`) into POST_ENV_FILE, and for cmd.exe the
 *   folder it leaves into POST_CD_FILE; the step ends with the command's
 *   last status;
 * - the line of cmd.exe that started the step takes back only what the
 *   command CHANGED: each line of POST_ENV_FILE that is not a line of
 *   PRE_ENV_FILE (the environment as it stood without the command, written by
 *   the same `set`: by the line itself after the step for cmd.exe, so a
 *   `chcp` of the command's own leaves both in one code page; by the file's
 *   first line for Git Bash, written by the first run of its bash, which is not
 *   interactive: what the account's start-up files export (~/.bashrc,
 *   /etc/bash.bashrc) is read after it, so it reaches the CLI like a value the
 *   command sets, while what Git Bash's own program adds to the environment on
 *   its start, HOME, MSYSTEM and its PATH prefix, is in the baseline and not
 *   handed over unless the command or a start-up file changes it (a start-up
 *   file that changes PATH hands the whole PATH over, through the code page,
 *   and Git Bash's own prefix with it: `export PATH="$HOME/bin:$PATH"` does),
 *   as in a Git Bash tab with no command; a command that runs `chcp` there
 *   makes the two differ in encoding). A value the command never touched is
 *   thus never read back through the console's code page; one it sets still is (a letter outside
 *   the page is lost; on the wide path every letter outside ASCII changes), and
 *   so is one the start-up files set in Git Bash. The line that takes the
 *   baseline for cmd.exe runs in a child cmd.exe (`for /f` over `set`), which
 *   reads the machine's AutoRun as the line's own cmd.exe did; an AutoRun that
 *   changes a variable every time it runs (a PATH it adds to) makes that one
 *   variable differ from the step's, which runs `/d`, so it is set again
 *   through the code page, as in the first round. Each changed line is set as
 *   `set "NAME=value"` (`for /f`); the folder the step left (a Terminal only tab's
 *   shell) is entered the same way, only when it differs from the folder the line
 *   is in (PRE_CD_FILE, written by a child cmd.exe, as the step's own `cd` is):
 *   a folder whose name holds a letter the machine's code page lacks is not
 *   entered (the page reads it as another folder: "path not found", and the
 *   shell stays where it started), and when the command itself holds a letter
 *   outside ASCII (the step writes the folder as UTF-8, the line reads it in
 *   the page) a folder whose name holds any letter outside ASCII is not
 *   entered either;
 *   the line then empties the environment files and
 *   the command's file (the environment may hold secrets, and so may the
 *   command: neither stays on the machine's disk for the session), clears its
 *   own variables, and goes on with the status the step ended with: the CLI's
 *   start (windowsCmdCliLine's tail), or the tab's own shell (/k). A step
 *   that ended before its last lines (the command ran `exit`, or read the
 *   lines a pipe still held: a command that reads the keyboard) leaves no
 *   marker: the line ends too, with that status, as `exit` in the command
 *   typed at a login shell's prompt ends the tab.
 *
 * The path of the session's own folder rides in STEP_FOLDER_ENV, never the
 * line (a folder may hold `%`), cleared once the step has run (a Ctrl-C that
 * stops the step ends the line before it: the variable stays set in that
 * tab's shell, with nothing else of the step's). A command with a character
 * outside ASCII runs under code page 65001 (its file is UTF-8): the line sets
 * it before the step, on the line of the outer cmd.exe and never in the file,
 * and the tab keeps it, where a code page of another kind would read the
 * file's bytes as other letters.
 */
export const POST_CONNECT_FILE = 'post-connect.txt'
/** The environment the step leaves, as cmd.exe's `set` prints it (and the marker's line). */
export const POST_ENV_FILE = 'post-env.txt'
/** The environment as it stood without the command, as `set` prints it: the line sets again only what differs from it (stepTake). */
export const PRE_ENV_FILE = 'pre-env.txt'
/** The folder the step leaves (cmd.exe only; a CLI tab goes to its own folder). */
export const POST_CD_FILE = 'post-cd.txt'
/** The folder the line itself is in, written the same way: the shell of a Terminal only tab goes to POST_CD_FILE's folder only when it differs. */
export const PRE_CD_FILE = 'pre-cd.txt'
/** The variable that carries the session's own folder to the line and to the step's own lines. */
export const STEP_FOLDER_ENV = 'AICC_STEP_FOLDER'
/** The marker the step's last lines set, so the line knows the step reached them. */
const STEP_DONE = 'AICC_DONE'
/** The command's last status, as the step's own lines keep it. */
const STEP_STATUS = 'AICC_S'
/** The line's own flag while it compares a line of the step's environment with the baseline's. */
const STEP_SAME = 'AICC_K'

/** The two ssh shells whose post-connect command runs from a file. */
export type FileStepShell = 'cmd' | 'git-bash'

/** 2.1.3-beta.30 (plan C7, step L6.5): the cmd.exe text that takes a
 *  post-connect command from POST_CONNECT_ENV and clears that variable,
 *  then runs the command as its line (`%AICC_POST_CONNECT%`, read once:
 *  cmd.exe reads its `&`, `|`, quotes, brackets and carets as it reads a
 *  typed line, and expands no `%NAME%` inside it again, so a command that
 *  holds `%` runs from a file instead: cmdCommandNeedsFile). */
const CMD_TAKE_COMMAND = `set "${POST_CONNECT_ENV}=" & %${POST_CONNECT_ENV}%`

/** 2.1.3-beta.39 (lane CPC39): CMD_TAKE_COMMAND for a step that ends with the command's own status (windowsCmdStepLine): the status reset first (`(call )`, as the CLI line does), so a command that sets none ends 0. */
const CMD_STEP_COMMAND = `set "${POST_CONNECT_ENV}=" & (call ) & %${POST_CONNECT_ENV}%`

/** Whether a cmd.exe post-connect command runs from a file and not as CMD_TAKE_COMMAND's one line: any command that holds `%` (the one-line form expands a `%NAME%` in it never, where a typed line expands it), and, in a CLI tab, one that would take the CLI's start with it (rem, if, for, a label, a line end, an open quote or bracket; post-connect-shape.ts cmdCommandTakesTheLine). A Terminal only tab's `/k` shell comes after the command either way. */
export const cmdCommandNeedsFile = (command: string, plain: boolean): boolean => command.includes('%') || (!plain && cmdCommandTakesTheLine(command))

/** Whether a post-connect command in `shell` on a Windows machine runs from a file: Git Bash for a CLI tab (a Terminal only tab in Git Bash keeps its own wrapper, GIT_BASH_PLAIN_WRAPPER), cmd.exe for a command the one-line form cannot carry (cmdCommandNeedsFile). */
const fileStepShellOf = (runsIn: ReturnType<typeof postConnectShell>, plain: boolean, command: string | undefined): FileStepShell | undefined => (runsIn === 'cmd' ? (command !== undefined && cmdCommandNeedsFile(command, plain) ? 'cmd' : undefined) : runsIn === 'git-bash' && !plain ? 'git-bash' : undefined)

/** A value as a bash single-quoted word: each `'` closed, escaped and opened again. */
const bashLiteral = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`

/**
 * The file a post-connect command runs from (see the block's note): the
 * command, then the step's own lines for `shell`. Throws for Git Bash when
 * the record keeps no cmd.exe to take its environment through.
 *
 * 2.1.3-beta.39 (lane CPC39), `statusOnly` (cmd.exe): the file of a container
 * config's command run on its machine as a step of its own (machineStepLaunchSpec):
 * the command's lines, then `exit %errorlevel%`, and nothing is written for a
 * line to take back (no environment, no folder: the step hands none on), so the
 * step's cmd.exe ends under /c with the command's last status.
 */
export function postConnectFileOf(m: RemoteMachineRecord, command: string, shell: FileStepShell, statusOnly = false): { name: string; content: string } {
  const env = `"%${STEP_FOLDER_ENV}%\\${POST_ENV_FILE}"`
  if (shell === 'cmd' && statusOnly) return { name: POST_CONNECT_FILE, content: `${[...command.split(/\r\n|\r|\n/), 'exit %errorlevel%'].join('\r\n')}\r\n` }
  if (statusOnly) throw new Error('only a cmd.exe command has a status-only file')
  if (shell === 'cmd') {
    // No `chcp` line here, whatever the command holds: the line of cmd.exe sets the code page before the step (stepLine, `wide`).
    const lines = [
      ...command.split(/\r\n|\r|\n/),
      `set "${STEP_STATUS}=%errorlevel%"`,
      `set "${STEP_DONE}=1"`,
      `(set) > ${env}`,
      `cd > "%${STEP_FOLDER_ENV}%\\${POST_CD_FILE}"`,
      `exit %${STEP_STATUS}%`,
    ]
    return { name: POST_CONNECT_FILE, content: `${lines.join('\r\n')}\r\n` }
  }
  const out = `"$${STEP_FOLDER_ENV}/${POST_ENV_FILE}"`
  const cmdExe = bashLiteral(windowsCmdExe(m))
  const lines = [
    // The environment as it stands before the command, written by the same `set`, so the line sets again only what the command changed. The file runs
    // as a script first (the step names no -i): that bash is not interactive, so it has read no ~/.bashrc and /etc/bash.bashrc, and what they export is
    // not in the baseline and reaches the CLI. It then starts bash again as an interactive one on this very file (`exec`), which skips the baseline (`*i*`)
    // and drops its history first (an interactive bash writes every line it read to ~/.bash_history at exit, and the command may hold a secret; the start-up files have run by then,
    // so a HISTFILE they set goes too). HISTFILE is normally not exported, so the CLI's environment is unchanged; one a start-up file exports no longer reaches the CLI (harmless). Nothing else changes.
    `case $- in *i*) unset HISTFILE;; *) ${cmdExe} //c set > "$${STEP_FOLDER_ENV}/${PRE_ENV_FILE}"; exec "$BASH" -i "$0";; esac`,
    ...command.split(/\r\n|\r|\n/),
    'aicc_s=$?',
    // The dump, in a subshell that leaves out every function and every variable whose value holds a line end: the take reads the dump line by line, and a
    // continuation line (the rest of an exported function, a PEM or JSON value) is no `NAME=value`, so it made the take fail and the tab say the command failed.
    // The loop's own variable is unset before the dump: a command that left allexport on (`set -a`) would have exported it, and the CLI would get it.
    `(IFS=$' \\t\\n'; set -f; unset -f $(compgen -A function); for aicc_n in $(compgen -e); do [[ \${!aicc_n} == *$'\\n'* ]] && unset "$aicc_n"; done; unset aicc_n; ${cmdExe} //c set) > ${out}`,
    `echo ${STEP_DONE}=1 >> ${out}`,
    'exit $aicc_s',
  ]
  return { name: POST_CONNECT_FILE, content: `${lines.join('\n')}\n` }
}

/** Whether a post-connect command holds a character outside ASCII: cmd.exe reads its file's bytes in the console's code page, so such a command is read under 65001 (UTF-8, as the file is written). */
// eslint-disable-next-line no-control-regex
export const postConnectIsWide = (command: string | undefined): boolean => command !== undefined && /[^\x00-\x7f]/.test(command)

/**
 * The session's own files a post-connect command needs on machine `m`: the
 * command file (postConnectFileOf), for a tab whose command runs from one;
 * none otherwise (a login shell of the sh family, PowerShell, a cmd.exe
 * command the one-line form carries, and a Terminal only tab in Git Bash run
 * the command from their own wrapper's variable).
 * `plain`: a Terminal only tab or a partner terminal.
 */
export function postConnectFilesOf(m: RemoteMachineRecord, command: string | undefined, plain: boolean): RemoteLaunch['files'] {
  if (command === undefined || command.trim() === '' || hostFlavour(m) !== 'windows') return []
  const shell = fileStepShellOf(postConnectShell(m), plain, command)
  return shell === undefined ? [] : [postConnectFileOf(m, command, shell)]
}

/** What the line of cmd.exe does before the step and after it, for the
 *  step's own files (the folder's variable, expanded as the line is read).
 *  A file is emptied by `(break) >`, which leaves a file of no bytes and the
 *  status of the step as it was: `echo.>` leaves a line of one space, which
 *  the `for /f` that takes the environment back reads as `set " "`, and that
 *  prints every variable into the tab (seen when a step ended before its last
 *  lines). `@` in the loop: a command in a `for` body is shown as it runs, and
 *  one of them would show every variable of the environment. */
const stepFile = (name: string): string => `"%${STEP_FOLDER_ENV}%\\${name}"`
const stepEmptyEnv = `(break) > ${stepFile(POST_ENV_FILE)} & (break) > ${stepFile(PRE_ENV_FILE)}`
const stepEmptyBoth = `${stepEmptyEnv} & (break) > ${stepFile(POST_CONNECT_FILE)}`
/** The line's own environment, as `set` prints it, written after the step for cmd.exe (a Git Bash step writes it as its first line): the baseline for stepTake. */
const stepBaseline = `(for /f "eol== delims=" %b in ('set') do @echo(%b) > ${stepFile(PRE_ENV_FILE)}`
/** The step's environment taken back: each line of it that is not a line of the baseline is set again (`set "NAME=value"`), so a value the command never touched is not read back through the console's code page. */
const stepTake = `(for /f "usebackq eol== delims=" %a in (${stepFile(POST_ENV_FILE)}) do @(set "${STEP_SAME}=" & (for /f "usebackq eol== delims=" %b in (${stepFile(PRE_ENV_FILE)}) do @if "%a"=="%b" set "${STEP_SAME}=1") & if not defined ${STEP_SAME} set "%a")) & set "${STEP_SAME}="`
/** The console's code page set to UTF-8 before the step, for a command with a letter outside ASCII. */
const STEP_UTF8 = 'chcp 65001>nul'

/** The step's run: the ssh shell reading the command file (see the block's note). `wide`: a command with a letter outside ASCII, which cmd.exe reads from the file itself under UTF-8, not through a pipe. */
function stepRun(m: RemoteMachineRecord, shell: FileStepShell, wide: boolean): string {
  const file = stepFile(POST_CONNECT_FILE)
  if (shell === 'git-bash') return `"${windowsOuterShellProgram(m)}" ${file}`
  return wide ? `"${windowsCmdExe(m)}" /d /q /k "@echo off" < ${file}` : `"${windowsCmdExe(m)}" /d /v:on /c type "!${STEP_FOLDER_ENV}!\\${POST_CONNECT_FILE}" | "${windowsCmdExe(m)}" /d /q /k "@echo off"`
}

/** The step, then what takes its environment back; `then` runs where the step reached its last lines, else the line ends with the step's status. `wide`: a command with a letter outside ASCII (cmd.exe's step reads it as UTF-8). */
function stepLine(m: RemoteMachineRecord, shell: FileStepShell, then: string, wide: boolean): string {
  const utf8 = shell === 'cmd' && wide ? `${STEP_UTF8} & ` : ''
  // A Git Bash step writes its baseline itself, before the command (postConnectFileOf); cmd.exe's is written by this line after the step, in the code page the step's own `set` wrote in.
  const baseline = shell === 'cmd' ? `${stepBaseline} & ` : ''
  return `set "${STEP_DONE}=" & (call ) & ${stepEmptyEnv} & ${utf8}${stepRun(m, shell, wide)} & ${baseline}${stepTake} & ${stepEmptyBoth} & if not defined ${STEP_DONE} (exit) else (set "${STEP_FOLDER_ENV}=" & set "${STEP_DONE}=" & set "${STEP_STATUS}=" & ${then})`
}

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): the exact cmd.exe line of a Terminal
 * only tab's post-connect command on a Windows machine whose ssh shell is
 * cmd.exe (windowsCmdExe's): `/s /k` with CMD_TAKE_COMMAND, the command
 * carried in POST_CONNECT_ENV, never on the line itself. `/k` keeps cmd.exe
 * after the command as the tab's shell, with its folder and the variables it
 * set, as the usual path's typed line leaves its prompt; Ctrl-C in the
 * command comes back to that prompt, and `exit` in it ends the tab. Without
 * `/d`, so cmd.exe's AutoRun runs first, as for `ssh host`.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 3), with `step` (a command that holds `%`:
 * cmdCommandNeedsFile): the step (the block's note) in place of the one
 * line, then the folder the command left (cmd.exe's `cd`), and `/k` keeps
 * cmd.exe after it as the tab's shell, with the variables the step left.
 * Ctrl-C in the step ends the line before it takes them back: the tab's
 * shell is there, with AICC_STEP_FOLDER still set and nothing the command
 * set. `wide`: the command holds a letter outside ASCII.
 */
export function windowsCmdPlainLine(m: RemoteMachineRecord, step?: { wide: boolean }): string {
  if (step === undefined) return `"${windowsCmdExe(m)}" /s /k "${CMD_TAKE_COMMAND}"`
  // The folder is set only when the command moved it: read back through the console's code page, the folder the tab started in (a home with a letter the page lacks) would not be found, and `cd /d` would print an error at every start.
  // The folder the line is in is written by a child cmd.exe (`for /f` over `cd`), as the step's own `cd` is, so both files hold the same bytes: the line's own `cd >` writes in the code page it started with, which a `chcp` before the step leaves behind.
  const cd = `(for /f "delims=" %e in ('cd') do @echo(%e) > ${stepFile(PRE_CD_FILE)} & (for /f "usebackq delims=" %c in (${stepFile(POST_CD_FILE)}) do @(set "${STEP_SAME}=" & (for /f "usebackq delims=" %d in (${stepFile(PRE_CD_FILE)}) do @if "%c"=="%d" set "${STEP_SAME}=1") & if not defined ${STEP_SAME} cd /d "%c")) & set "${STEP_SAME}="`
  return `"${windowsCmdExe(m)}" /s /k "${stepLine(m, 'cmd', cd, step.wide)}"`
}

/**
 * 2.1.3-beta.39 (lane CPC39): the exact cmd.exe line of a container config's own
 * post-connect command, run on its Windows machine as a step of its own
 * (machineStepLaunchSpec). `/c`, so cmd.exe ends with the command's status
 * (a `/k` shell would never end), and `/d`, so no AutoRun runs the step has
 * no use for. The one-line form (no `step`) is CMD_STEP_COMMAND: the command
 * from POST_CONNECT_ENV, read once as the line is parsed, never on the
 * line itself. With `step` (a command that holds `%`: cmdCommandNeedsFile) the
 * command runs from its file (postConnectFileOf's status-only ending) by
 * the same read as a Terminal only tab's (stepRun), under code page 65001
 * when `wide`; the line then empties the file and ends with the step's
 * status (the tail's note), so the step's status is cmd.exe's exit code.
 */
export function windowsCmdStepLine(m: RemoteMachineRecord, step?: { wide: boolean }): string {
  if (step === undefined) return `"${windowsCmdExe(m)}" /d /s /c "${CMD_STEP_COMMAND}"`
  const utf8 = step.wide ? `${STEP_UTF8} & ` : ''
  // The file is emptied once the step ran, and the status is kept: a lone `(break) >` leaves cmd.exe's exit code at 0 (measured on
  // Windows 11: the step's status was lost), so the status is read first (`call set`, which expands `%^errorlevel%` on its second
  // pass, with no space before the `&` that follows, so the value has none), and the line ends with a child cmd.exe that exits with it.
  const tail = `call set ${STEP_STATUS}=%^errorlevel%& (break) > ${stepFile(POST_CONNECT_FILE)} & call "${windowsCmdExe(m)}" /d /c exit %^${STEP_STATUS}%`
  return `"${windowsCmdExe(m)}" /d /s /c "${utf8}${stepRun(m, 'cmd', step.wide)} & ${tail}"`
}

/** Text for a cmd.exe `echo` inside a bracketed block of its line: the
 *  characters it acts on there escaped with a caret. */
const cmdEchoText = (text: string): string => text.replace(/[\^&|<>()]/g, (c) => `^${c}`)

/** The line the Windows wrappers show where the CLI is not started. */
const WINDOWS_PLAIN_SHELL = 'This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.'

/**
 * 2.1.3-beta.30 (plan C7, step L6.5), 2.1.3-beta.39 (lane LEG39, PR 3): the
 * exact cmd.exe line of a CLI tab with a post-connect command on a Windows
 * machine, as POST_CONNECT_CLI_WRAPPER is for the sh family: the command in
 * the home folder (CMD_TAKE_COMMAND's one line, the status reset first; or,
 * with `step`, the step of the block's note, whose `shell` is the ssh shell
 * that reads the command file, cmd.exe or Git Bash: the line itself is
 * cmd.exe's from the record's SystemRoot either way); when it succeeded (status 0), the
 * session's folder, the CLI's start, and `exit` after it, so the tab ends
 * with the CLI; when it failed or the folder is not there, one line that
 * says why, and cmd.exe as a plain shell (`/k`). `/v:off`, so a `!` on the
 * line is a letter. The CLI's program, its values and the CLI's name are on
 * the line in double quotes, so each of them with `%`, `"` or a control
 * character (and a shim with `&` or `^`) is refused with a sentence
 * (windowsProgramIsShim, checkWindowsLineValues). 2.1.3-beta.30 (lane L7
 * part 2f): the folder is not on the line: the line names CMD_FOLDER_ENV,
 * which the launch's `env` carries, so a folder with `%` or any other
 * character Windows allows in a path starts there; only a `"` (Windows
 * forbids it) or a control character in it is refused. The session's own
 * folder, where the step's files are, rides in STEP_FOLDER_ENV the same way.
 * Lane L7 part 2f's fix round (the independent review): the CLI starts only
 * when `cd /d` went there (`&&`); a folder that is there but cannot be
 * entered gives the folder's line and a plain shell (`||`), as the sh
 * wrapper does (`cd -- "$aicc_dir" ||`). Every command the step runs is
 * read by the shell as a typed line, so no shape of command takes the
 * CLI's start with it (the one-line form's `rem`, `if`, `for`, a label or an
 * open quote did).
 */
export function windowsCmdCliLine(m: RemoteMachineRecord, folder: string, name: string, program: string, args: readonly string[], step?: { shell: FileStepShell; folder: string; wide?: boolean }): { argv: string[]; line: string; env: Record<string, string> } {
  const shim = windowsProgramIsShim(m, program)
  checkWindowsLineValues(m, program, shim ? [...args, name] : [program, ...args, name])
  // eslint-disable-next-line no-control-regex
  if (/["\x00-\x1f\x7f]/.test(folder) || (step !== undefined && /["\x00-\x1f\x7f]/.test(step.folder))) throw new Error(`the session's folder on ${m.host} holds a character cmd.exe would act on (" or a control character), so it is not started through the session helper`)
  const cmd = windowsCmdExe(m)
  const failed = `echo.& echo ${cmdEchoText(`[The post-connect command failed, so ${name} was not started. ${WINDOWS_PLAIN_SHELL} If the command can fail for a harmless reason, end it with ${step?.shell === 'git-bash' ? '; true' : '& (call )'} in the config's After connecting, run, and ${name} starts anyway.]`)}`
  const noFolder = `echo.& echo ${cmdEchoText(`[The session's folder could not be opened, so ${name} was not started. ${WINDOWS_PLAIN_SHELL} ${FOLDER_MAKE_HINT}]`)}`
  const start = `cd /d "%${CMD_FOLDER_ENV}%\\" && ("${program}"${windowsLineArgs(args)} & exit) || (${noFolder})`
  const tail = `if errorlevel 1 (${failed}) else if not errorlevel 0 (${failed}) else if exist "%${CMD_FOLDER_ENV}%\\" (${start}) else (${noFolder})`
  if (step === undefined) return { argv: [cmd], line: `"${cmd}" /v:off /s /k "set "${POST_CONNECT_ENV}=" & set "${CMD_FOLDER_ENV}=" & (call ) & %${POST_CONNECT_ENV}% & ${tail}"`, env: { [CMD_FOLDER_ENV]: folder.replace(/\\+$/, '') } }
  return {
    argv: [cmd],
    line: `"${cmd}" /v:off /s /k "set "${CMD_FOLDER_ENV}=" & ${stepLine(m, step.shell, tail, step.wide === true)}"`,
    env: { [CMD_FOLDER_ENV]: folder.replace(/\\+$/, ''), [STEP_FOLDER_ENV]: step.folder.replace(/\\+$/, '') },
  }
}

/** 2.1.3-beta.30 (plan C7, step L6.5): a script as Windows PowerShell's
 *  `-EncodedCommand` takes it: UTF-16LE in base64, so no quote of its own
 *  meets the command line. */
export const powershellEncoded = (script: string): string => Buffer.from(script, 'utf16le').toString('base64')

/** A value as a PowerShell single-quoted string: each character PowerShell
 *  reads as a single quote (`'` and the curly ones) doubled; nothing else in
 *  it is read. */
export const powershellLiteral = (value: string): string => `'${value.replace(/['\u2018\u2019\u201a\u201b]/g, (q) => q + q)}'`

/** The PowerShell expression that gives a post-connect command from
 *  POST_CONNECT_ENV and clears that variable, in a scope of its own: the text
 *  goes straight to Invoke-Expression, so no variable of the user's shell ever
 *  holds it, and a Ctrl-C that stops the command leaves nothing behind (#865). */
const PS_TAKE_COMMAND = `(& { $env:${POST_CONNECT_ENV}; Remove-Item -LiteralPath Env:${POST_CONNECT_ENV} })`

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): Windows PowerShell's script for a
 * Terminal only tab's post-connect command on a Windows machine whose ssh
 * shell is Windows PowerShell, started `-NoExit -EncodedCommand`: the
 * command from POST_CONNECT_ENV (that variable cleared), run by
 * Invoke-Expression in the global scope, as the usual path's typed line
 * runs at its prompt, so its folder, variables and functions stay; the
 * script has no variable of its own (PS_TAKE_COMMAND). The `try` is kept so
 * that an error that stops a statement stops the rest of the command, as it
 * did before. `-NoExit` keeps PowerShell as the tab's shell after the
 * command, and `exit` in it ends the tab.
 */
export const POWERSHELL_PLAIN_SCRIPT = `try { Invoke-Expression ${PS_TAKE_COMMAND} } finally { }`

/** The command's last step's own success (`$?`), read on a line after it, as sh reads the status of a command's last step; an error that stops it leaves `$aicc_failed` as the script had it. */
const PS_RUN_COMMAND = `try { Invoke-Expression (${PS_TAKE_COMMAND} + [char]10 + '$global:aicc_failed = -not $?') } catch { Write-Host $_ }`

/**
 * 2.1.3-beta.39 (lane CPC39): Windows PowerShell's (or PowerShell 7's) script for
 * a container config's own post-connect command, run on its machine as a step
 * of its own (machineStepLaunchSpec), started `-EncodedCommand` with no
 * -NoExit, so PowerShell ends when the script does: the command (taken from
 * POST_CONNECT_ENV, that variable cleared, and run as powershellCliScript runs
 * it, its failure read as sh reads a status) in the home folder, then exit 1
 * after a failed command and 0 after a clean one. An `exit N` in the command
 * ends PowerShell with N. Nothing is handed on and no sudo answer is made.
 */
export const POWERSHELL_STEP_SCRIPT = [
  '$aicc_failed = $true',
  PS_RUN_COMMAND,
  'if ($aicc_failed) { exit 1 } else { exit 0 }',
].join('\n')

/**
 * 2.1.3-beta.30 (plan C7, step L6.5): Windows PowerShell's script for a CLI
 * tab with a post-connect command on a Windows machine whose ssh shell is
 * Windows PowerShell, as POST_CONNECT_CLI_WRAPPER is for the sh family,
 * started `-NoExit -EncodedCommand`: the command (as
 * POWERSHELL_PLAIN_SCRIPT runs it) in the home folder; when it succeeded
 * (nothing stopped it with an error, and its last step succeeded: its `$?`,
 * as sh reads a command's last status), the session's folder, the
 * CLI's start and `exit` with its status; when it failed or the folder is
 * not there, one line that says why, and PowerShell as a plain shell. The
 * folder, the CLI's name, program and values are single-quoted strings
 * (powershellLiteral). A value with `%`, `"` or a control character is
 * refused with a sentence, as is a shim cmd.exe would act on.
 *
 * An `.exe` starts by `&`, from its values. Windows PowerShell, and
 * PowerShell 7 before 7.3, drop an empty value and pass a backslash at a
 * value's end on wrongly; the record does not say which 7 it keeps, so such a
 * value is refused for either, naming the shell the record keeps. A shim
 * (`.cmd`, `.bat`) never starts by `&`: Windows PowerShell puts a value in
 * double quotes only when it holds white space, and Windows runs a shim
 * through cmd.exe with no /d or /v:off, so cmd.exe would act on a
 * `& | < > ^` or `!` in a value (lane L6's fix round,
 * review MAJOR). It starts as cmd.exe with windowsProgramStart's exact line,
 * through .NET (powershellShimStart), so every value is in double quotes on
 * that line, as for a shim started by the holder (step L6.2).
 *
 * Lane L7 part 2f's fix round (the independent review): a folder that is
 * there but cannot be entered (one the account has no right to enter) is
 * refused as one that is not there, by making it the process's current
 * folder first ([IO.Directory]::SetCurrentDirectory), as cmd.exe's `cd /d`
 * and the sh wrapper's `cd --` refuse it. Set-Location alone takes such a
 * folder, and the CLI then started with it as its working folder, one the
 * account cannot enter (the fix round's mutation run, 47686520175: the CLI
 * wrote that folder as its own, under Windows PowerShell and PowerShell 7).
 */
export function powershellCliScript(m: RemoteMachineRecord, folder: string, name: string, program: string, args: readonly string[]): string {
  const shim = windowsProgramIsShim(m, program)
  checkWindowsLineValues(m, program, args)
  // The shell the record keeps runs this script (Windows PowerShell or PowerShell 7); the refusal names it, since PowerShell 7.3 and later pass both right.
  const shell = m.outerShell ? windowsShellName(m.outerShell) : 'PowerShell'
  for (const a of shim ? [] : args) {
    if (a === '' || a.endsWith('\\')) throw new Error(`a value for ${program} on ${m.host} is empty or ends in a backslash, which ${shell} can pass on wrongly, so it is not started through the session helper`)
  }
  const start = shim ? powershellShimStart(m, folder, program, args) : `& ${[program, ...args].map(powershellLiteral).join(' ')}; exit $LASTEXITCODE`
  const say = (text: string): string => `Write-Host ''; Write-Host ${powershellLiteral(text)}`
  const mine = 'Remove-Variable -Name aicc_failed -Scope Global -ErrorAction SilentlyContinue'
  return [
    // The command's last step's own success ($?), read on a line after it (PS_RUN_COMMAND). No flag is set before it:
    // Ctrl+C stops the whole script, and the shell stays (-NoExit), so a flag set here would stay in it (#865). No flag
    // afterwards (an error stopped the command) is a failure; it is asked for first, as a profile's strict mode refuses
    // to read a variable that was never set.
    PS_RUN_COMMAND,
    `if (-not (Test-Path -LiteralPath variable:aicc_failed) -or $aicc_failed) { ${say(`[The post-connect command failed, so ${name} was not started. ${WINDOWS_PLAIN_SHELL} If the command can fail for a harmless reason, end it with ; $null in the config's After connecting, run, and ${name} starts anyway.]`)} }`,
    `elseif (-not (Test-Path -LiteralPath ${powershellLiteral(folder)} -PathType Container) -or -not $(try { [IO.Directory]::SetCurrentDirectory(${powershellLiteral(folder)}); $true } catch { $false })) { ${say(`[The session's folder could not be opened, so ${name} was not started. ${WINDOWS_PLAIN_SHELL} ${FOLDER_MAKE_HINT}]`)} }`,
    `else { Set-Location -LiteralPath ${powershellLiteral(folder)}; ${mine}; ${start} }`,
    mine,
  ].join('\n')
}

/**
 * 2.1.3-beta.30 (lane L6's fix round, review MAJOR): Windows PowerShell's
 * start of a shim in `folder`: cmd.exe (windowsCmdExe) with
 * windowsShimArguments, the rest of windowsProgramStart's exact line,
 * through .NET's ProcessStartInfo (UseShellExecute off), which makes the
 * command line `"<cmd.exe>" <arguments>`, so cmd.exe gets the holder's line
 * for that shim, character for character. The child shares the tab's
 * console and the shell's environment; the shell waits for it and exits
 * with its status.
 */
function powershellShimStart(m: RemoteMachineRecord, folder: string, program: string, args: readonly string[]): string {
  return [
    '$aicc_start = New-Object System.Diagnostics.ProcessStartInfo',
    `$aicc_start.FileName = ${powershellLiteral(windowsCmdExe(m))}`,
    `$aicc_start.Arguments = ${powershellLiteral(windowsShimArguments(program, args))}`,
    '$aicc_start.UseShellExecute = $false',
    `$aicc_start.WorkingDirectory = ${powershellLiteral(folder)}`,
    '$aicc_start = [System.Diagnostics.Process]::Start($aicc_start)',
    '$aicc_start.WaitForExit()',
    'exit $aicc_start.ExitCode',
  ].join('; ')
}

/** 2.1.3-beta.26 (ADR-030 D8): a CLI tab's post-connect
 *  command, the step before its CLI (POST_CONNECT_CLI_WRAPPER), and the CLI's
 *  name for the line the tab is shown when the CLI is not started. */
export interface PreLaunch {
  readonly command: string
  readonly name: string
}

/** 2.1.3-beta.26: what a plain terminal through the helper is. */
export interface PlainTerminal {
  /** A session's partner terminal (its PTY id ends in `-partner`), or else a
   *  Terminal only tab. Each opens in the session's folder there, as the
   *  usual path's typed `cd` line takes it there (2.1.3-beta.37: a Terminal
   *  only tab opened in the home folder before), except a Terminal only tab
   *  that enters a container, which plainTerminalLaunchOf starts in the home
   *  folder, as on the usual path. */
  partner: boolean
  /** A Terminal only tab's post-connect command (D20), run first; none when
   *  it is only spaces. Run by the machine's login shell's kind
   *  (route.ts postConnectShell). */
  postCommand?: string
}

/**
 * 2.1.3-beta.26 (ADR-030 parity rows Plain terminal and
 * Partner terminal, D20): a plain terminal's launch on machine `m`: the host
 * user's login shell itself (`-il` for one of the sh family, `-l` for any
 * other, as sshd starts it as a login shell on the usual path), with the host
 * account's variables, LANG, TERM and the terminal's own (`terminalEnv`), as
 * remoteLaunchSpec gives a CLI. With a post-connect command (a Terminal only
 * tab's, D20): `<shell> -il -c POST_CONNECT_WRAPPER <shell>`, the command in
 * POST_CONNECT_ENV. Nothing of any provider: no CLI, no session files, no
 * status line, hooks or tools. A login shell outside the sh family (2.1.3-beta.39, lane
 * LEG39, PR 2): fish `<shell> -il -c FISH_POST_CONNECT`, csh and tcsh
 * `<shell> -ic CSH_POST_CONNECT` (each with LOGIN_PLAIN_TAIL and the shell as the
 * hand-over, in the environment), any other `/bin/sh -il -c OTHER_POST_CONNECT_WRAPPER
 * <shell>`.
 *
 * 2.1.3-beta.37 (the remote Terminal-only folder report; the owner's parity
 * rule): in the session's folder there (sessionFolderOn), a Terminal only
 * tab's as a partner's, as a Terminal only tab on this computer opens in its
 * own; its post-connect command runs there. A folder not on the machine
 * opens the home folder (index.ts gives every plain terminal cwdFallback).
 * The folder is the one it is given: index.ts plainTerminalLaunchOf gives
 * none (the home folder) to a Terminal only tab that enters a container.
 */
export function remotePlainLaunchSpec(m: RemoteMachineRecord, plain: PlainTerminal, terminalEnv: Readonly<Record<string, string>>, remotePath: string | undefined, cols: number, rows: number, sudo?: SudoLaunch, stepFolder?: string): LaunchSpec {
  const postCommand = plain.postCommand !== undefined && plain.postCommand.trim() !== '' ? plain.postCommand : undefined
  // 2.1.3-beta.30 (plan C7, step L6.5): run by the machine's own shell
  // (route.ts postConnectShell), as remoteLaunchSpec's.
  const runsIn = postCommand !== undefined ? postConnectShell(m) : undefined
  if (postCommand !== undefined && runsIn === undefined) throw new Error(postConnectShellRefused(m))
  // 2.1.3-beta.30 (plan C7, step L6.4): on a Windows machine, its own ssh
  // shell (windowsOuterShellProgram), as `ssh host` gives it; with a
  // post-connect command, that shell's wrapper (step L6.5).
  const windowsShell = hostFlavour(m) === 'windows' ? windowsOuterShellProgram(m) : undefined
  const argv = windowsShell !== undefined
    ? runsIn === 'powershell' || runsIn === 'pwsh'
      ? [windowsShell, '-NoExit', '-EncodedCommand', powershellEncoded(POWERSHELL_PLAIN_SCRIPT)]
      : runsIn === 'git-bash' ? [windowsShell, '-i', '-c', GIT_BASH_TAKE_WRAPPER, 'bash'] : [windowsShell]
    : postCommand !== undefined
      ? runsIn === 'fish' || runsIn === 'csh'
        ? loginShellArgv(m, runsIn)
        : runsIn === 'other'
          ? ['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_WRAPPER, m.shell]
          : [m.shell, '-il', '-c', POST_CONNECT_WRAPPER, m.shell]
      : [m.shell, m.shellIsSh ? '-il' : '-l']
  // 2.1.3-beta.39 (lane LEG39, PR 3): cmd.exe runs the command from its file (postConnectFileOf), in the session's own folder, stepFolder.
  const fileStep = fileStepShellOf(runsIn, true, postCommand)
  if (fileStep !== undefined && stepFolder === undefined) throw new Error('a post-connect command runs from a file in the session\'s own folder there, which this launch does not name')
  const line = windowsShell !== undefined && runsIn === 'cmd' ? windowsCmdPlainLine(m, fileStep === 'cmd' ? { wide: postConnectIsWide(postCommand) } : undefined) : undefined
  const own: Record<string, string> = { ...launchAccountEnv(m), TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  // 2.1.3-beta.26: the sudo answer's variables, only beside a
  // post-connect command (the wrapper takes them; SUDO_STEP). None for the
  // Windows wrappers, which answer no sudo (route.ts `windowsSudo`).
  // 2.1.3-beta.39 (lane LEG39, PR 2): none for fish and csh (SUDO_STEP is sh text, and their command does not run in sh).
  const sudoEnv = (runsIn === 'sh' || runsIn === 'other') && sudo !== undefined ? sudoLaunchEnv(sudo) : {}
  const loginEnv: Record<string, string> = postCommand !== undefined && (runsIn === 'fish' || runsIn === 'csh') ? { [POST_CONNECT_TAIL_ENV]: LOGIN_PLAIN_TAIL, [POST_CONNECT_HAND_ENV]: shWords([m.shell]) } : {}
  const env: Record<string, string> = { ...own, ...terminalEnv, ...(postCommand !== undefined && fileStep === undefined ? { [POST_CONNECT_ENV]: postCommand, ...sudoEnv } : {}), ...loginEnv, ...(fileStep !== undefined && stepFolder !== undefined ? { [STEP_FOLDER_ENV]: stepFolder.replace(/\\+$/, '') } : {}), ...(runsIn === 'git-bash' ? { [GIT_BASH_WRAPPER_ENV]: GIT_BASH_PLAIN_WRAPPER } : {}) }
  return { argv, cwd: sessionFolderOn(m, remotePath), env, cols, rows, ...(line !== undefined ? { line } : {}), ...windowsLaunchFields(m) }
}

/** The id the step of a tab with a post-connect command on its machine has: its own session of the helper (remoteSessionId), made for the tab (RemoteSessionOptions.step), so the step never shares a folder or a holder with the tab. */
export const stepPtyId = (appPtyId: string): string => `${appPtyId}:step`

/** 2.1.3-beta.39 (lane CPC39): the words of a container config's command that did not succeed on the machine (the tab's log and its note), by how its step ended. */
export function stepFailureWhy(code: number): string {
  const tail = 'so nothing was started in its container'
  // -1 is the link's loss and also what the machine's holder reports when it cannot read a status (holder.rs): the words say both.
  if (code === LOST_EXIT_CODE) return `its config's post-connect command did not end with a status on the machine (the link dropped, or no status could be read), ${tail}`
  if (code === NO_EXIT_CODE) return `its config's post-connect command ended on the machine with no exit status, ${tail}`
  if (code === 130) return `its config's post-connect command was stopped (Ctrl-C) on the machine, ${tail}`
  return `its config's post-connect command ended with exit status ${code} on the machine, ${tail}`
}

/** The log line of how a container config's command ended on the machine (2.1.3-beta.39, lane CPC39). */
function stepEndLine(appPtyId: string, code: number): string {
  if (code === LOST_EXIT_CODE) return `[remote-helper] ${appPtyId}: its post-connect command did not end with a status on the machine (the link dropped, or no status could be read)`
  if (code === NO_EXIT_CODE) return `[remote-helper] ${appPtyId}: its post-connect command ended on the machine with no exit status`
  return `[remote-helper] ${appPtyId}: its post-connect command ended on the machine with exit status ${code}`
}

/**
 * 2.1.3-beta.39 (lane CPC39): the launch of a container config's own post-connect
 * command on its MACHINE, as a one-shot step of its own through the session
 * helper (RemoteSessionOptions.step): the command and nothing else, in the
 * machine's home folder, by `shell` (route.ts postConnectShell: the machine's own
 * way to run a command, which `shell` must be). It ends with the command's exit
 * status, and the tab enters its container only on 0.
 *
 * - the sh family (Linux and Mac): `<shell> -il -c MACHINE_STEP_WRAPPER <shell>`;
 * - fish: `<shell> -il -c FISH_STEP`; csh and tcsh: `<shell> -ic CSH_STEP` (2.1.3-beta.39,
 *   lane LEG39, PR 2: the command in that shell's own syntax, ending with its status);
 *   any other login shell: `/bin/sh -il -c MACHINE_STEP_WRAPPER <shell>`, the command read as sh text;
 * - cmd.exe: windowsCmdStepLine, the command taken from POST_CONNECT_ENV (a
 *   command that holds `%`: from the session's own file, with its status-only
 *   ending, in `stepFolder`, the step's own session folder, which the caller names);
 * - Windows PowerShell and PowerShell 7 (the program the record keeps):
 *   `-EncodedCommand` with POWERSHELL_STEP_SCRIPT;
 * - Git Bash (the program the record keeps): the plain launch form, with
 *   GIT_BASH_STEP_WRAPPER in GIT_BASH_WRAPPER_ENV.
 *
 * It takes NO sudo parameter and makes no sudo answer: the step has no token and
 * no askpass, so a sudo in the command asks in the terminal, and the config's saved
 * sudo password is the container engine's alone. Nothing of the step's
 * environment or folder is handed on. Throws for a shell it has no form for
 * (a Windows shell whose program the record does not keep), and for a `shell`
 * that is not the machine's own kind.
 */
export function machineStepLaunchSpec(m: RemoteMachineRecord, command: string, shell: PostConnectShell, terminalEnv: Readonly<Record<string, string>>, cols: number, rows: number, stepFolder?: string): { spec: LaunchSpec; files: RemoteLaunch['files'] } {
  if (command.trim() === '') throw new Error('a step has a post-connect command to run')
  const runsIn = postConnectShell(m)
  if (runsIn === undefined) throw new Error(postConnectShellRefused(m))
  if (runsIn !== shell) throw new Error(`its machine runs a post-connect command in ${runsIn}, which is not ${shell}`)
  const windowsShell = hostFlavour(m) === 'windows' ? windowsOuterShellProgram(m) : undefined
  // cmd.exe runs a command that holds `%` from its file (postConnectFileOf), in the step's own folder.
  const fileStep = runsIn === 'cmd' && cmdCommandNeedsFile(command, true)
  if (fileStep && stepFolder === undefined) throw new Error('a post-connect command runs from a file in the session\'s own folder there, which this launch does not name')
  const argv = windowsShell !== undefined
    ? runsIn === 'powershell' || runsIn === 'pwsh'
      ? [windowsShell, '-EncodedCommand', powershellEncoded(POWERSHELL_STEP_SCRIPT)]
      : runsIn === 'git-bash' ? [windowsShell, '-i', '-c', GIT_BASH_TAKE_WRAPPER, 'bash'] : [windowsShell]
    : runsIn === 'fish'
      ? [m.shell, '-il', '-c', FISH_STEP]
      : runsIn === 'csh'
        ? [m.shell, '-ic', CSH_STEP]
        : runsIn === 'other'
          ? ['/bin/sh', '-il', '-c', MACHINE_STEP_WRAPPER, m.shell]
          : [m.shell, '-il', '-c', MACHINE_STEP_WRAPPER, m.shell]
  const line = windowsShell !== undefined && runsIn === 'cmd' ? windowsCmdStepLine(m, fileStep ? { wide: postConnectIsWide(command) } : undefined) : undefined
  const own: Record<string, string> = { ...launchAccountEnv(m), TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  const env: Record<string, string> = {
    ...own,
    ...terminalEnv,
    ...(fileStep ? { [STEP_FOLDER_ENV]: stepFolder!.replace(/\\+$/, '') } : { [POST_CONNECT_ENV]: command }),
    ...(runsIn === 'git-bash' ? { [GIT_BASH_WRAPPER_ENV]: GIT_BASH_STEP_WRAPPER } : {}),
  }
  const spec: LaunchSpec = { argv, cwd: sessionFolderOn(m, undefined), env, cols, rows, ...(line !== undefined ? { line } : {}), ...windowsLaunchFields(m) }
  return { spec, files: fileStep ? [postConnectFileOf(m, command, 'cmd', true)] : [] }
}

class Emitter<T> {
  private listeners: Array<(e: T) => void> = []
  readonly event: IEvent<T> = (listener: (e: T) => unknown): IDisposable => {
    const fn = (e: T) => { listener(e) }
    this.listeners.push(fn)
    return { dispose: () => { this.listeners = this.listeners.filter((l) => l !== fn) } }
  }
  fire(e: T): void {
    for (const l of [...this.listeners]) {
      try { l(e) } catch { /* a listener's throw is its own */ }
    }
  }
}

/** A terminal that only says why it could not start, then ends. */
export class NoticePty implements IPty {
  readonly pid = 0
  readonly process = 'ssh'
  handleFlowControl = false
  private readonly data = new Emitter<string>()
  private readonly exit = new Emitter<{ exitCode: number; signal?: number }>()
  private over = false
  constructor(text: string, readonly cols: number, readonly rows: number) {
    setTimeout(() => {
      if (this.over) return
      this.data.fire(`\r\n[${text}]\r\n`)
      this.end()
    }, 0)
  }
  get onData(): IEvent<string> { return this.data.event }
  get onExit(): IEvent<{ exitCode: number; signal?: number }> { return this.exit.event }
  private end(): void { if (!this.over) { this.over = true; this.exit.fire({ exitCode: 1 }) } }
  write(): void { /* nothing runs */ }
  resize(): void { /* nothing to size */ }
  clear(): void { /* nothing shown but the note */ }
  pause(): void { /* nothing flows */ }
  resume(): void { /* nothing flows */ }
  kill(): void { this.end() }
}

/** Sessions of a remote tab still ending, by helper session id: a new holder
 *  for the same id waits for its end (a Restart reuses the id). */
const endings = new Map<string, Promise<void>>()
const ENDING_WAIT_MS = 10_000

async function afterEnding(sid: string): Promise<void> {
  const done = endings.get(sid)
  if (!done) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([done, new Promise<void>((r) => { timer = setTimeout(r, ENDING_WAIT_MS) })]).catch(() => { /* ended either way */ })
  if (timer) clearTimeout(timer)
}

/** 2.1.3-beta.25: a let-go that waits for the writes
 *  owed to its tab (RemoteHelperPty.owedWrite): the tab's next start (a
 *  Restart reuses the id) waits for it, as for an ending, so the Enter owed
 *  to the session goes before another connection takes the holder. */
export function waitBeforeNextStart(sid: string, until: Promise<void>): void {
  const prior = endings.get(sid)
  const whole = prior ? Promise.all([prior.catch(() => undefined), until]).then(() => undefined) : until
  endings.set(sid, whole)
  void whole.finally(() => { if (endings.get(sid) === whole) endings.delete(sid) })
}

/** 2.1.3-beta.25: the longest a tab kept until it is
 *  ended, closed, restarted or quit, waits for the writes owed to it (a
 *  canvas note's Enter, PROMPT_ENTER_DELAY_MS after its line) before it lets
 *  go of its holder. */
export const OWED_WRITE_WAIT_MS = 3_000

/** An error that no new try will mend: no reconnect after it (section 11). That is all it says by itself. Whether the
 *  machine ANSWERED it is `answered`, which its CALLER decides and a tab's terminal (HelperPty fallBack, lost) reads, so
 *  that the title bar says the retry is over (back) where the machine answered and Unreachable (gaveup) where nothing did.
 *  A final answer of the bridge or the holder (no holder runs for the tab, its launcher refuses) is an answer, hence the
 *  default; a refusal built from a read that never reached the machine (refuseForAccount) is not, and says so. */
class FinalError extends Error {
  /** `reach` (2.1.3-beta.42): how far ssh got, when ssh itself stopped (a refused sign-in, a host key, its own configuration). */
  constructor(why: string, readonly answered: boolean = true, readonly reach?: ReachState, readonly missed?: SignInMissed) {
    super(why)
  }
}

/** A start that failed (failWith). `answered`: the machine ANSWERED an exec of this very start (a refusal of its own, a
 *  result the app declines), or the start failed after it had, so no link is lost: a tab started again while its retry is
 *  open then closes it with back. Never set for a failure that did not reach the machine (no route, no read, no answer),
 *  nor for one decided here before the machine was asked. */
class StartFailure extends Error {
  /** `reach` (2.1.3-beta.42): how far ssh got, when the start failed because ssh did not reach the machine or lost it (reachOf); never set for an answer of the machine's own. */
  constructor(why: string, readonly answered: boolean, readonly reach?: ReachState, readonly missed?: SignInMissed) {
    super(why)
  }
}

/** How a machine's launcher refusing to start the session helper reads
 *  (scripts.ts EXISTING: ~/.aicc or the device folder is not as the app left
 *  it), given the refusal's own sentence (machines.ts refusalText). A tab's
 *  start (startHolder) and the bridge it attaches by (connectOnce) say it the
 *  same way. It does not tell the tab's next step: the tab's note does
 *  (direct). */
function launcherRefusedText(host: string, why: string): string {
  return `${host} did not start the session helper: ${why}`
}

/** The plan of a start that only attaches: nothing of the project's settings is asked of it, or read for it. */
function attachingPlan(plan: RemoteLaunchPlan): RemoteLaunchPlan {
  if (!plan.options.accountChosen) return plan
  return { ...plan, options: { ...plan.options, accountChosen: false }, reads: plan.reads.filter((r) => !isFollowedRead(r)) }
}

/** Why a tab's start starts nothing for its account: the machine's read of it
 *  (HostLaunchRefusal, which the renderer's notice reads), or, plan phase 4
 *  fix round 2, an account this computer starts no session on now
 *  (stoppedAccountText: the tab's note only). */
type AccountRefusal = HostLaunchRefusal | { stopped: true; text: string }

/** A refusal as the app log's attach line says it. */
function refusedState(r: AccountRefusal): string {
  return 'stopped' in r ? 'needs attention on this computer' : `reads ${r.state} there`
}

/** 2.1.3-beta.44: a setup token for one start: the variable the CLI reads it from, its value, the variables the CLI would take
 *  before it, and the address this computer chose it for. In main only, and only ever into the launch's environment. */
export interface TokenStart {
  name: string
  value: string
  clears: readonly string[]
  email: string
}

/** The variable the token comes in under where a login shell runs first, so what its start-up files export never wins. */
export const TOKEN_CARRIER = 'AICC_SETUP_TOKEN'
const SHELL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
/** What a login shell's text does first: where the value did not come in (a start-up file that clears its environment), nothing
 *  is started, and the tab says so. */
const NO_TOKEN_CAME = `[ -n "\${${TOKEN_CARRIER}-}" ] || { echo 'The setup token did not reach this session, so nothing was started.' >&2; exit 127; }; `

/**
 * 2.1.3-beta.44: `spec` for a start on a setup token. The value is in the launch's environment only, never an argument or a
 * file there. Through a login shell of the sh family (`-il -c`), the text first unsets what the CLI would take before the
 * token and then names it, after the start-up files; where it did not come in, nothing is started. A program that starts
 * itself has the launch's environment alone on a POSIX machine, and over its holder's own on a Windows one, where each of
 * those variables is set empty. The launch's own limits run is left out: it is a request of the app's, which never carries
 * the token.
 */
export function tokenStartSpec(m: Pick<RemoteMachineRecord, 'flavour'>, spec: LaunchSpec, token: TokenStart): LaunchSpec {
  if (![token.name, ...token.clears].every((n) => SHELL_NAME.test(n))) throw new Error('a variable name outside the gate')
  const { reading: _reading, ...rest } = spec
  const windows = hostFlavour(m) === 'windows'
  const env = { ...spec.env }
  if (!windows && spec.argv[1] === '-il' && spec.argv[2] === '-c') {
    const step = `unset ${[...new Set([...token.clears, token.name])].join(' ')}; ${token.name}="$${TOKEN_CARRIER}"; export ${token.name}; unset ${TOKEN_CARRIER}; `
    env[TOKEN_CARRIER] = token.value
    return { ...rest, argv: spec.argv.map((a, i) => (i === 3 ? NO_TOKEN_CAME + step + a : a)), env }
  }
  for (const n of token.clears) {
    if (windows) env[n] = ''
    else delete env[n]
  }
  env[token.name] = token.value
  return { ...rest, env }
}

/**
 * 2.1.3-beta.20 section 3: a tab's account on its machine. `plan` (the
 * session options') is the launch on the account's own folder there; `own`
 * is the same launch on the machine's own sign-in, taken when the read finds
 * the account signed in as that. A sign-in tab (`signIn`) has no `own`: its
 * launch is the CLI's own sign-in in the account's folder, which its start
 * makes.
 */
export interface RemoteTabAccount {
  profileId: string
  /** 2.1.3-beta.44: the account's setup token for this machine, read at each start; null where the machine is not ticked for it.
   *  Absent: this start takes none (its program makes none, or its launch runs a command first or attaches under tmux). */
  setupToken?: () => Promise<TokenStart | null>
  via: RemoteAccounts
  signIn: boolean
  own?: { plan: RemoteLaunchPlan; spec: LaunchSpec }
  /** #862: the same launch with the account's folder under its own name, present where `plan` gives the CLI a second
   *  name of it (a link the `account` script makes there): taken when the script did not give the folder that name. */
  plain?: { plan: RemoteLaunchPlan; spec: LaunchSpec }
  /** 2.1.3-beta.44: the address of the account a session kept for this tab was started on with a setup token, or null. */
  tokenSession?: () => string | null
  /** The tab started nothing for its account: where the renderer is told. */
  notice?: (n: HostAccountNotice) => void
  /** Final review round 2 (F2-1): the app's account aliases (host-accounts.ts
   *  accountAliasesOf), so its refusal names the account as the renderer does. */
  aliases?: Readonly<Record<string, string>>
}
/** The bridge found no holder for the session (exit 3): it is gone. */
class GoneError extends FinalError {}

/** 2.1.3-beta.42: what a tab that ran says when its session is over on its machine (noSession, and an attach that finds no holder): Restart is the user's own. */
const sessionOverWhy = (host: string): string =>
  `its session on ${host} is over: no session helper holds it there any more (it ended there, or the machine restarted). Restart starts a new session and resumes the conversation`

/**
 * 2.1.3-beta.42: what an attach of a tab's own that failed says of its machine, for the owner of the tries (reach.ts): no
 * holder runs for it (gone), ssh itself stopped (final: a refused sign-in, a host key, its own configuration), ssh did not
 * reach the machine or lost it (machine: how far it got), the launcher or the helper there refused (helper), or the machine
 * answered and the attach failed on another count (attach).
 */
function classifyAttach(err: unknown, kept: boolean): ReachFailure {
  // A holder that is gone, and (for a tab that is not kept) any other answer of the machine's own that ends its tries as it
  // always did: its wait ends with that error, and says nothing of the machine's state to the others.
  if (err instanceof GoneError) return { kind: 'gone' }
  const how = (err as { reach?: ReachState } | null)?.reach
  if (how !== undefined) return isFinalReach(how) ? { kind: 'final', how } : { kind: 'machine', how }
  if (err instanceof FinalError) return kept ? { kind: 'helper' } : { kind: 'gone' }
  return { kind: 'attach' }
}

/** The owner a tab makes for itself when it was given none: the app's clock and addresses, a look of its own over its runner. */
function ownReach(o: RemoteSessionOptions): Reach {
  const host = o.machine
  return createReach({
    clock: systemReachClock(),
    look: async (_did, signal) => ({ listing: await listKept({ runner: o.runner, installId: o.installId, log: o.log }, host, signal) }),
    addresses: systemAddresses,
    label: (did) => `${host.did === did ? host.host : did}`,
    givenUp: (did) => noteLinkGivenUp(did),
    log: o.log,
  })
}

/** What a start of a tab's session found: a holder it started (`attach`
 *  false: its launch follows), or one that runs until it is ended, kept for
 *  this tab's session (`attach` true: attached to, nothing launched). */
export interface HeldStart {
  record: HolderRecord
  attach: boolean
}

export interface RemoteSessionOptions {
  appPtyId: string
  machine: RemoteMachineRecord
  installId: string
  runner: SshRunner
  spec: LaunchSpec
  log: (message: string) => void
  /** The launch its provider gave (2.1.3-beta.18 section 3.2): the host files
   *  read first, the session's files written before the launch and removed at
   *  its end, and the keep-lists. Absent: none of that, the spec alone. */
  plan?: RemoteLaunchPlan
  /** 2.1.3-beta.39 (lane LEG39, PR 3): a plain terminal's files of core's own (a tab with a plan carries
   *  them on its plan: RemoteLaunchPlan.ownFiles). Absent: none. */
  ownFiles?: RemoteLaunch['files']
  /** 2.1.3-beta.26: what the program it launches is called in
   *  its notes when it has no plan (a plain terminal's login shell). Absent:
   *  its plan's name, else Claude Code. */
  programName?: string
  /** 2.1.3-beta.26: the folder its launch
   *  is made in once more when the holder could not start it in `spec.cwd`
   *  (`io`; a later launch may try again): a plain terminal's home folder
   *  there (a partner's; from 2.1.3-beta.37 a Terminal only tab's too), as
   *  the usual path's `cd` line that failed left it at home. The tab is told
   *  in one line. Absent: a launch that fails is the tab's end. */
  cwdFallback?: string
  /** Where the tab's status line, hook events and tool streams go. Absent:
   *  its connections ask for none of them. */
  signals?: RemoteSignalDeps
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 2): the one owner of trying a machine again (reach.ts), the app's own (index.ts): the
   * tries after a dropped link are its (a delay of 1, 2, 4, 8, 16, 32 and 32 s, 95 s in all, inside a plain SSH tab's
   * two-minute away clock, was a tab's own before). None: this tab's driver makes an owner of its own.
   */
  reach?: Reach
  sleep?: (ms: number) => Promise<void>
  /** The holder's kind (2.1.3-beta.19 section 1.2): `away` (a plain SSH
   *  tab's; the default) or `until-ended` (an SSH Persistent tab's). */
  kind?: HolderKind
  /** Route.ts Route.anchored: the holder starts from an exec
   *  that stays open until the tab ends (scripts.ts `anchor`), on a machine
   *  whose logind ends the user's processes when the login that started them
   *  ends (a sign-in tab's too). That exec closes once the holder has
   *  ended and its folder went; one that ends before then ends the tab's
   *  session, saying so. The away kind only. */
  anchored?: boolean
  /** 2.1.3-beta.20 section 3: the tab's account on the machine. Absent: the
   *  machine's own sign-in, read nowhere (a config with no account). */
  account?: RemoteTabAccount
  /** 2.1.3-beta.44: the file in a sign-in's folder there that keeps its MCP servers (ProviderRemoteLaunch.mcpServersFile),
   *  for a tab on the machine itself: a start on another sign-in than the tab's start before (the machine's own included)
   *  adds to it what it does not have. Absent: nothing is carried. */
  servers?: string
  /** 2.1.3-beta.26: the sudo password the tab's config saves
   *  for its post-connect command, and the token its launch carries
   *  (SUDO_ENV.token): the tab's connections ack `sudo`, and one ask carrying
   *  that token is answered with the password (RemoteDriver.answerSudo).
   *  Absent: they ack no `sudo`. Never logged. */
  sudo?: { readonly token: string; readonly secret: string }
  /** Restart Claude Code, or Codex, on its machine: the start
   *  after that Restart. Its earlier session there was ended by the Restart's
   *  kill (RemoteHelperPty.endAtRestart); one still found kept for the tab
   *  (that end not done yet) is ended first and never attached to, so the
   *  CLI is launched again, never shown as it ran. Absent: a session kept
   *  for the tab is attached to, as before. */
  replaceKept?: boolean
  /** 2.1.3-beta.30 (plan step L6.6): told the job reading of a Windows hold
   *  that disagrees with the machine's record (jobReadingChange), so the
   *  record can be corrected. Absent: the tab's note and the log say it. */
  onJobReading?: (reading: WindowsJobReading) => void
  /** 2.1.3-beta.39 (containers under machines): the tab runs in a container of `machine`. Its start opens the
   *  container first (container.ts), then makes its launch again for the container's own record, which the
   *  rest of the start runs from (`machine`, `plan` and `spec` above are the provisional ones a launch could
   *  be made from before the container was read). Absent: a tab on the machine itself. */
  container?: ContainerStart
  /** 2.1.3-beta.39 (lane CPC39): the container config's own command, run FIRST on `machine` as a one-shot step session of its own
   *  (a nested session of this module: its id is stepPtyId(appPtyId), its holder the away kind, anchored where `anchored`, no
   *  plan, no account, no sudo answer, no container). The tab enters its container only when the step ends with exit status 0;
   *  any other end (a status, Ctrl-C, a lost link, an exit with no status) starts nothing in it, and the tab says so
   *  (`containerCommandFailed`). `spec` is the step's launch (machineStepLaunchSpec) and `ownFiles` the command file a cmd.exe step
   *  reads. `machine` is the machine's OWN record: the tab's `machine` is the provisional one of a container (a Linux container's
   *  rules, with a Windows machine's fields gone), and a step is a program of the machine itself. Only with `container`. */
  step?: { spec: LaunchSpec; machine: RemoteMachineRecord; ownFiles?: RemoteLaunch['files']; anchored?: boolean }
  /** 2.1.3-beta.39 (lane CPC39): this session IS a container tab's step (its holder's exit with no status ends it with NO_EXIT_CODE, never 0). Set by RemoteHelperPty for the session it nests; no caller sets it. */
  asStep?: true
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 3): this is the FIRST start of a tab the app restored (index.ts sets it for that start only,
   * never for a Restart the user presses later). Before its own try it asks the machine's one owner of the tries for a look,
   * joined with the looks of the machine's other restored tabs (or an answer less than 10 s old), so ten tabs make one look; it
   * waits only when that look did not reach the machine (RemoteDriver.firstLook).
   */
  restored?: boolean
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 4): this start only attaches, from its first step (the spawn flag `attachOnly`, read by index.ts,
   * which takes it only on the route of a tab its machine keeps). It never holds, launches or ends a holder: the machine's list says
   * whether it still holds this tab's session, which it attaches to, else says there is none (Ended where the app knows one ran
   * there, `ranBefore`; else Launch not made), and the tab's own Restart is a new start without it. Only for a tab its machine keeps
   * until it is ended (not a container tab, a step, a partner terminal or a tab under an away clock): the constructor refuses any
   * other. The same state a start that waited for its machine reaches by waitToAttach.
   */
  attachOnly?: true
  /**
   * 2.1.3-beta.42: the app knows a session of this tab ran on its machine before this start (the tab showed it this run, it is a
   * Re-attach, or a conversation of it is saved). Only that is proof: a machine that does not list its session then says Ended;
   * with no proof the tab never ran, and its launch was not made.
   */
  ranBefore?: boolean
  /**
   * 2.1.3-beta.42: where the tab stands for the window (waiting, taken, ended, launch not made), or null when it stands in none.
   * `exited`: main's alone, never the window's: the tab showed its program's own exit while linked, as a tab on this computer does,
   * so the window draws it as that tab after the same exit, and the press answers ended.
   */
  onStanding?: (standing: DriverStanding | null) => void
  /**
   * 2.1.3-beta.42: how this start stands for the tab's header dot while it has started nothing: `unreached` where its machine was
   * not reached (it waits, or it ended so), `refused` where the machine answered and refused or the app refused, and null once the
   * tab attached after it waited. A start that attaches at once reports nothing.
   */
  onNothing?: (how: 'unreached' | 'refused' | null) => void
}

/** What a tab in a container needs of its start (index.ts makes it from the route's container). */
export interface ContainerStart {
  /** Open the container: read it, start it where its entry says to, place the helper in it (container.ts openContainer). */
  open(): Promise<ContainerOpen>
  /** The launch the tab's program runs with, made for the container's own record. Throws where it cannot be made. */
  rebuild(m: RemoteMachineRecord): { plan?: RemoteLaunchPlan; spec: LaunchSpec }
  /** A refusal said on the tab as its state (index.ts: its toast, with the action's button). */
  refused(reason: ContainerReason, why: string): void
}

/** 2.1.3-beta.30 (plan step L6.6): the job reading a Windows hold's exec
 *  wrote on its standard error, from its last `AICC-JOB inside|outside`
 *  line (helper detach.rs job_line), as a record keeps it: `left` (the
 *  holder left the ssh logon's job: `outside`) or `stayed` (`inside`).
 *  Undefined when none came: a hold that failed writes none, and an
 *  anchored one's may come after its record (its exec stays open). */
export function holdJobReading(stderr: string): WindowsJobReading | undefined {
  let reading: WindowsJobReading | undefined
  for (const line of stderr.split(/\r?\n/)) {
    if (line === 'AICC-JOB outside') reading = 'left'
    else if (line === 'AICC-JOB inside') reading = 'stayed'
  }
  return reading
}

/** 2.1.3-beta.30 (plan step L5.7; L5's hand-off 4): an exec's end that
 *  no remote command gives, in a tab's words, from all ssh-exec.ts
 *  localSshEnd reads (its signal and, on a Windows machine, its status
 *  reading): ssh's on this computer; or, for a Windows exec that ended
 *  with no status line, either side's, as its words say (an exit outside 0
 *  to 255 may be the machine's own shell's there). Null for a remote
 *  command's exit. */
export function localEndWords(r: Pick<ExecResult, 'code' | 'signal' | 'windowsStatus'>): string | null {
  const local = localSshEnd(r)
  if (local === null) return null
  return !r.signal && r.windowsStatus !== undefined && r.windowsStatus.line === null ? local : `the ssh link on this computer ended: ${local}`
}

/** 2.1.3-beta.30 (plan step L6.6): a Windows hold whose own job reading
 *  disagrees with the one its machine's record keeps (from its last Check),
 *  by which the tab's route was chosen (machines.ts logoutCleanUp: a record
 *  with no reading reads as `stayed`): the reading, and why the start ends.
 *  Null on a POSIX machine (no job), with no reading, or the same one. */
export function jobReadingChange(m: Pick<RemoteMachineRecord, 'flavour' | 'host' | 'jobReading'>, stderr: string): { reading: WindowsJobReading; why: string } | null {
  if (hostFlavour(m) !== 'windows') return null
  const reading = holdJobReading(stderr)
  if (reading === undefined || reading === (m.jobReading === 'left' ? 'left' : 'stayed')) return null
  const now = reading === 'left' ? 'outlives the connection that started it' : 'ends with the connection that started it'
  const then = m.jobReading === undefined ? 'did not read that' : reading === 'left' ? 'read that it does not' : 'read that it outlives it'
  return { reading, why: `the session helper on ${m.host} reads that a session there now ${now}, where its last Check ${then}, so the session started for this tab was ended` }
}

/** 2.1.3-beta.26: how long after a tab's start its saved sudo
 *  password may be given, at most; its CLI's first hook event or status line
 *  ends that sooner. */
export const SUDO_ANSWER_WINDOW_MS = 120_000

/** The holder's own words when it could not start a launch's program
 *  (helper/src/serve.rs: an `io` error, "could not start the program: ...";
 *  a later launch may try again, protocol section 15). */
export const HOLDER_LAUNCH_FAILED = 'could not start the program'

/** #925: the fixed words a holder puts in front of the system's own where a launch failed and it could tell why, having
 *  looked at the folder (helper/src/pty/mod.rs start_failure, from helper 0.7.1). The system's words are the same for a
 *  missing folder and a missing program, so an older holder's answer says which only where the number can mean one thing. */
export const FOLDER_MISSING = 'the folder is not there'
export const FOLDER_IS_FILE = 'the folder is a file'
export const FOLDER_CLOSED = 'the folder cannot be opened'
export const PROGRAM_MISSING = 'the program is not there'

/** What a refused launch says of its folder: missing, a file or closed (the holder looked); `either` the folder or the
 *  program (an older holder on Linux or macOS); `unopened` (error 267 alone, from an older holder on Windows or one there
 *  that can tell no cause: it is always the folder's). */
export type FolderRefusal = 'missing' | 'file' | 'closed' | 'either' | 'unopened'

/** #925: what `err` says of the folder of a launch the holder refused (heldLaunchFailed), else null: a missing program,
 *  and every other refusal, keeps the tab's usual note. */
export function refusedFolder(err: unknown, conn: Pick<HolderConnection, 'isClosed'>, windows: boolean): FolderRefusal | null {
  if (!heldLaunchFailed(err, conn)) return null
  const said = err.message.slice(HOLDER_LAUNCH_FAILED.length)
  const says = (words: string): boolean => said.startsWith(`: ${words}: `)
  if (says(FOLDER_MISSING)) return 'missing'
  if (says(FOLDER_IS_FILE)) return 'file'
  if (says(FOLDER_CLOSED)) return 'closed'
  if (says(PROGRAM_MISSING)) return null
  // The system's words alone (an older holder's, or one that can tell no cause), in the machine's language on Windows,
  // so the number at their end.
  if (windows) return said.endsWith('(os error 267)') ? 'unopened' : null
  return said.endsWith('(os error 2)') || said.endsWith('(os error 20)') ? 'either' : null
}

/** #925: the holder's answer as a tab shows it. PROGRAM_MISSING is read (refusedFolder) and not shown: it only says that the
 *  folder is fine, so a missing program's note stays the one it was. The system also gives that error for a program that is
 *  there while its interpreter or loader is not. */
function shownRefusal(message: string): string {
  return message.replace(`${HOLDER_LAUNCH_FAILED}: ${PROGRAM_MISSING}: `, `${HOLDER_LAUNCH_FAILED}: `)
}

/** The first words of a folder's note; `place`: `on <machine>`, or `in the container on <machine>`. */
function folderClause(kind: Exclude<FolderRefusal, 'either'>, folder: string, place: string): string {
  if (kind === 'missing') return `The folder ${folder} is not ${place}`
  if (kind === 'file') return `${folder} ${place} is a file, not a folder`
  if (kind === 'closed') return `The folder ${folder} ${place} cannot be opened (no permission)`
  return `The folder ${folder} ${place} is not there or cannot be opened`
}

/** #925: a tab's whole note for a launch refused over its folder. `press`: the control it names. A tab keeps the
 *  connection it started with, so another folder in the config is taken up only by closing the tab and starting again. */
function folderNote(o: { kind: FolderRefusal; folder: string; place: string; container: boolean; cli: string; user: string; press: NotePress }): string {
  if (o.kind === 'either') return `${o.cli} was not started ${o.place}: the folder ${o.folder} or the program is not there. If the folder is missing, make it there, then press ${o.press}. If it is there, press Check on the Machines page, then ${o.press}.`
  const first = `${folderClause(o.kind, o.folder, o.place)}, so ${o.cli} was not started.`
  const config = o.container ? 'in the config' : 'under Folder in the config'
  if (o.kind === 'file') return `${first} Close this tab, choose a folder ${config}, and start it again.`
  // `unopened` is also what a path too long for a start gives on Windows, where the folder is there.
  const mend = o.kind === 'closed' ? `Give ${o.container ? "the container's user" : o.user} access to it there` : o.kind === 'unopened' ? 'If it is missing, make it there' : 'Make the folder there'
  return `${first} ${mend}, then press ${o.press}. Or close this tab, choose another folder ${config}, and start it again.`
}

/**
 * 2.1.3-beta.26: whether a launch failed because
 * the holder answered that it could not start the program, on a connection
 * that is still open. Not a local `io` of this computer's (connection.ts: a
 * connection that closed under the request, or a write that failed), which
 * says nothing of the folder and would fail a second launch at once too.
 */
export function heldLaunchFailed(err: unknown, conn: Pick<HolderConnection, 'isClosed'>): err is HolderError {
  return err instanceof HolderError && err.code === 'io' && !conn.isClosed && err.message.startsWith(HOLDER_LAUNCH_FAILED)
}

/** The holder's own words when the bundled ConPTY beside it cannot be used
 *  for a launch (helper/src/pty/windows.rs `unusable`, inside its launch's
 *  `io` answer). */
export const BUNDLED_CONSOLE_UNUSABLE = 'the bundled ConPTY cannot be used'

/** 2.1.3-beta.30 (plan C6, step L6.2): whether a launch failed because the
 *  holder answered that the bundled ConPTY cannot be used there: its own
 *  failed-launch answer (heldLaunchFailed), naming that, right after it. */
export function bundledConsoleUnusable(err: unknown, conn: Pick<HolderConnection, 'isClosed'>): err is HolderError {
  return heldLaunchFailed(err, conn) && err.message.startsWith(`${HOLDER_LAUNCH_FAILED}: ${BUNDLED_CONSOLE_UNUSABLE}`)
}

/** HelperPty's driver for a remote tab: every step is an exec over ssh. */
export class RemoteDriver implements HelperPtyDriver {
  /** Set once the tab is closed: no new try starts, and a wait on the owner of the tries ends. */
  private closedFlag = false
  get closed(): boolean { return this.closedFlag }
  set closed(v: boolean) {
    this.closedFlag = v
    if (v) {
      this.reach.leave(this.o.appPtyId)
      // A tab closed (not ended) while its first look is out stops waiting for it; one that was ended carries on, as it always did.
      if (!this.endAsked) for (const stop of this.whenClosed.splice(0)) stop()
    }
  }
  /** What stops waiting for an answer when the tab is closed (firstLook). */
  private readonly whenClosed: Array<() => void> = []
  /** 2.1.3-beta.42: the owner of the tries this tab waits on (reach.ts), the machine it waits for, and when its link last held. */
  private readonly reach: Reach
  private readonly hostDid: string
  private linkAt = 0
  private lastTryError: Error | undefined
  /** The bridge exec's ssh process now (for the host line and the e2e job). */
  linkPid: number | undefined
  /** The anchored hold's exec, open from the hold until the
   *  holder ended (RemoteSessionOptions.anchored). */
  private anchor: OpenExec | undefined
  /** Its ssh process now (the e2e job's). */
  get anchorPid(): number | undefined { return this.anchor?.pid }
  /** That exec ended before the tab did, with why. */
  onAnchorLost: ((why: string) => void) | undefined
  /** `direct` starts no program: it only says why (a NoticePty). */
  readonly startsNothing = true as const
  private why = ''
  /** Phase 5 round 4 (R4-2): a `why` that names its own next steps, so its
   *  note adds none (set with it, by failWith). */
  private whySteps: string | undefined
  /** #925: the last launch was refused over its folder: the note's parts, for as long as `why` is that launch's. */
  private folderRefused: { why: string; kind: FolderRefusal; folder: string; cli: string } | undefined
  private readonly connected = new Set<string>()
  private readonly target: SshTarget
  private readonly sleep: (ms: number) => Promise<void>
  /** The tab's status line, hook events and tool streams; none without a plan and the app's side. */
  private readonly signals: RemoteSignals | undefined
  /** Set once the session's files were sent to the host: its end removes the folder. */
  private filesSent = false
  /** 2.1.3-beta.31: this start's launch asked its holder to
   *  keep the session's canvas decisions (launchInbox). Not set: no launch
   *  of this run did, so an attach is a take-over of the session kept
   *  running (its launch was an earlier run's). */
  private inboxAsked = false
  /** The connection attached to the terminal last that acked `inbox`, and
   *  the port the app's record holds for it (attachInbox). */
  private inboxPort: { conn: HolderConnection; port: InboxHolderPort } | undefined
  /** 2.1.3-beta.21 (ADR-032 row 14): the key this start's launch gave for
   *  the CLI's image paste, from the host reads it made (the host's own
   *  keybindings file), set again at every start, launch or attach; none
   *  for a start that made no host read (an attach its account's read
   *  stopped from launching), never Ctrl+V unread. */
  imagePasteKey: PasteKey | undefined
  /** The CLI version the session this driver launched was started with; one it only attached to says none. */
  startedVersion: string | null | undefined
  /** Lane MACP41 (stage 2, issue 813): true exactly when this tab's launch names how its CLI reads a picture
   *  (`pictures`) and the holder its tab's own connection reached offers `picture`: `file.stored` then means the
   *  picture is where the CLI reads it, whatever the system. Read at each such connection, launch or attach. Stage 4:
   *  a holder kept from 2.1.3-beta.30 to beta.41 offers `clipboard` instead (it puts each stored picture on its
   *  machine's clipboard), and the tab is served through it as it was; a holder kept from 2.1.3-beta.25 to beta.41 on
   *  Linux offers `wayland` and serves it through the scripts and the socket its own launch made (a PNG only: its
   *  answer is the tab's `pngOnly`). The app's paste route reads this (RemoteHelperPty pasteStandIn): false is "image
   *  paste is not available", so such a tab sends no picture and types no key, never a path. */
  pictureReady = false
  /** Lane MACP41 (stage 6): the tab's launch reads the clipboard itself (Codex) and its holder does not offer `picture`
   *  (a Linux holder kept from before): its socket serves a PNG only, so the paste route sends no JPEG there. */
  pngOnly = false
  /** Why that holder serves this tab with none of `picture`, `clipboard` and `wayland`: it was kept from before the
   *  update (`old-holder`, the toast's row of that name), or the launch could not ask for the reader (`no-ask`);
   *  undefined otherwise. By capability alone, never by system. */
  pictureWhy: 'old-holder' | 'no-ask' | undefined
  /** The start prepare() made, for HelperPty's hold to take (once). */
  private prepared: { record: HolderRecord } | { error: Error } | undefined
  /** This tab's holder runs until it is ended, its own or one it attached to. */
  private untilEnded: boolean
  /** The start attached to a holder kept for this tab's session. */
  private adopted = false
  /** The tab was attached to its holder at least once. */
  private everAttached = false
  /** The tab's terminal attached to its holder at least once. */
  get wasAttached(): boolean { return this.everAttached }
  /** End was asked for (the close question's End, Remove of a session left running, or End on its machine's card): the holder may be ended from here. */
  endAsked = false
  /** The link stayed down past every try: the kept session is let go of. */
  keptLost = false
  /** The tab's attach again found no holder for its session (the bridge's exit 3): it is over on the machine. */
  keptGone = false
  /** Its machine was removed while the tab waited for it (reach.ts ReachLeft.removed): the tab says that and nothing else. */
  machineRemoved = false
  /** 2.1.3-beta.20 section 3.1.7: the launch this start runs: the session
   *  options' (on the account's own folder, for a tab on an account), or the
   *  account's launch on the machine's own sign-in once its read found that. */
  private current: { plan: RemoteLaunchPlan | undefined; spec: LaunchSpec }
  /** Where this start's account read put it: its own folder, or the machine's own sign-in. */
  private boundTo: 'folder' | 'own' | undefined
  /** The account's switches for the user's own settings, from that read; undefined when this computer's accounts did not read. */
  private settingsLeftOut: readonly string[] | undefined
  /** The tab started nothing for its account: why, for its note. */
  private accountRefused: AccountRefusal | undefined
  /** The sentence of a launch its package refused (the project's own settings there): the tab's whole note. */
  private refusalSentence: string | undefined
  /** Whether this start's read of the machine's accounts was ANSWERED by the machine (HostMachineAccounts.ok). False before
   *  the read, and for an account that is stopped on this computer (the machine is not read at all): a refusal built from a
   *  read that never reached the machine says nothing of the link (refuseForAccount). */
  private accountsAnswered = false
  /** 2.1.3-beta.44: the setup token this start runs on (bindAccount reads it); null for a start on a sign-in there. */
  private token: TokenStart | null = null
  /** How far ssh got when the accounts read did not reach the machine (bindAccount); undefined when it reached it or was not made. */
  private accountsUnreached: ReachState | undefined
  private accountsMissed: SignInMissed | undefined
  /** The launch this start runs (section 3.1.7): its spec is what the CLI starts with. */
  get spec(): LaunchSpec { return this.current.spec }
  /** 2.1.3-beta.42 (PARI42 PR 5, D8): the options of the launch this start made, as its own account read was handed them: the account
   *  folder's plan for a tab bound to its folder, the machine's own sign-in's for one bound to that (bindAccount moves `current`). None
   *  for a start with no plan. */
  get launchOptions(): RemoteLaunchPlan['options'] | undefined { return this.current.plan?.options }

  /** 2.1.3-beta.26: the sudo answer still to give
   *  (RemoteSessionOptions.sudo), until it is given, its CLI's first hook
   *  event or status line comes, or SUDO_ANSWER_WINDOW_MS has passed. */
  private sudoLeft: { token: Buffer; secret: string; until: number } | undefined

  /** The options of the start. A tab in a container takes the container's own record, plan and spec once the container is opened (openContainer). */
  private o: RemoteSessionOptions
  /** A container tab's end of its session there (container.ts), once the container was opened. */
  private releaseContainer: (() => void) | undefined
  /** The words a container tab that started nothing says (its state). */
  private containerRefused: string | undefined
  /** 2.1.3-beta.39 (lane CPC39): the container config's command did not succeed on the machine (its step ended with this code): the container is not read or entered. Set by RemoteHelperPty before prepare. */
  stepFailure: { code: number } | undefined

  constructor(o: RemoteSessionOptions) {
    this.o = o
    if (o.sudo) this.sudoLeft = { token: Buffer.from(o.sudo.token, 'utf8'), secret: o.sudo.secret, until: Date.now() + SUDO_ANSWER_WINDOW_MS }
    this.current = { plan: o.plan, spec: o.spec }
    this.target = { host: o.machine.host, port: o.machine.port, user: o.machine.user }
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    const plan = o.plan
    if (plan && o.signals) {
      this.signals = new RemoteSignals({ appPtyId: o.appPtyId, provider: plan.provider, via: plan.via, launch: plan.first, tools: plan.options.tools, machineId: o.machine.did, waitsForUser: plan.options.pickConversation === true, deps: o.signals, log: o.log })
    }
    this.untilEnded = o.kind === 'until-ended'
    // A session kept until it is ended outlives every connection; an anchored one ends with its exec.
    if (o.anchored && o.kind === 'until-ended') throw new Error('a holder kept until it is ended is never anchored')
    // The machine a tab's link is to is the HOST's, a container tab's too (`o.machine` is replaced when its container opens).
    this.hostDid = o.machine.did
    this.reach = o.reach ?? ownReach(o)
    // 2.1.3-beta.42 (REACH41 PR 4): a start the spawn flag made attach-only (index.ts read it, and refuses it on any route that keeps no
    // session of the tab) only attaches from its first step: nothing holds, launches or ends. A kind or a route a session cannot be kept
    // on is refused here too, rather than started: the flag takes a start's rights away, and a start that cannot honour it makes none.
    if (o.attachOnly === true) {
      if (!this.waitsOnOwner) throw new Error('a start that only attaches is for a tab its machine keeps until it is ended, on the machine itself')
      this.attachOnly = true
    }
  }

  /**
   * 2.1.3-beta.42: a tab whose session its machine keeps (until it is ended): the tries after its link drops are the
   * owner's (reach.ts), and the tab stays until its machine answers. Not a partner terminal, a container tab or a
   * step, which the machine's list never settles.
   */
  get waitsOnOwner(): boolean {
    return this.untilEnded && !this.o.container && this.o.asStep !== true && !isPartnerPtyId(this.o.appPtyId)
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 3): this start only attaches. It is set, one way, when the tab's own try did not reach its
   * machine and the tab waits for it: from then on nothing starts a holder or launches a program for the tab; a start that finds
   * its session kept attaches to it, and one that finds none does not make one (attachKept). The user's own Restart makes a new
   * start (a new driver), which is not this one. 2.1.3-beta.42 (PR 4): the spawn flag `attachOnly` sets it from the first step
   * (RemoteSessionOptions.attachOnly, read at construction), for a start the window made that must never launch: a press on a
   * left-running card, a Re-attach, and the start after a helper update.
   */
  attachOnly = false
  /** 2.1.3-beta.42: this start's link dropped and was attached again at least once (index.ts: the "start again" word is not sent for it). */
  linkDropped = false
  /** 2.1.3-beta.42: the record of this tab's session as the restored start's first look listed it (firstLook), taken once by startHolder. */
  private listed: HolderRecord | undefined

  /**
   * 2.1.3-beta.42 (REACH41 PR 3, review round): the first start of a restored tab asks the owner of the tries for a look before it makes
   * a try of its own: the look the machine's other restored tabs joined, or an answer less than 10 s old, so ten tabs make one.
   * Returns what a start that did not reach its machine throws (how far ssh got); null when the machine answered, whatever it said (the
   * start then goes on as it always did) or is not known to the owner; `left` when the tab was closed meanwhile. It starts nothing.
   * A look that lists this tab's session `sid` (kept until it is ended, its program launched: keptFor's rule) leaves its record for the
   * start (startHolder), which attaches to it from that record with no hold exec of its own (plan 3.2).
   */
  async firstLook(sid: string): Promise<StartFailure | 'left' | null> {
    let stop: () => void = () => {}
    const left = new Promise<'left'>((resolve) => { stop = () => resolve('left'); this.whenClosed.push(stop) })
    try {
      const look = await Promise.race([this.reach.ask(this.hostDid), left])
      if (look === 'left') return 'left'
      const l = look?.listing
      if (l?.ok) {
        const found = l.sessions.find((s) => s.session === sid)
        if (found && untilEnded(found) && found.child !== 'waiting' && this.o.replaceKept !== true) this.listed = found
      }
      if (!l || l.ok || l.how === undefined) return null
      this.why = l.why
      this.reached(l.why, l.how, l.missed)
      return new StartFailure(l.why, false, l.how, l.missed)
    } finally {
      const at = this.whenClosed.indexOf(stop)
      if (at >= 0) this.whenClosed.splice(at, 1)
    }
  }

  /** The tab's note says `why`, with its own next step: no other is added (a session that is over, or a launch that was not made). */
  explain(why: string): void {
    this.why = why
    this.whySteps = why
  }

  /** Where the tab stands for the window now (waiting, taken, ended, launch not made), or null. */
  stand(standing: DriverStanding | null): void {
    try { this.o.onStanding?.(standing) } catch { /* the app's own */ }
  }

  /** Another connection took this tab's terminal (HelperPty.takenAway): the tab stands as taken, its terminal kept, link off. */
  taken(): void {
    this.stand('taken')
  }

  /**
   * 2.1.3-beta.42 (REACH41 PR 3): this tab's holder answered its attach (again, or the first attach of a session it adopted) that its
   * session is ending: the session is over there, as a holder that is not there says (GoneError). The tab then stands Ended (its Restart
   * is the user's own), and the press starts nothing. A tab that has not attached yet ends with its note (direct), so that note says
   * what a start that found no session says for a tab that ran (noSession), not the words of a failed start.
   */
  sessionOver(): void {
    this.keptGone = true
    if (this.everAttached || this.closed) return
    this.stand('ended')
    this.explain(sessionOverWhy(this.o.machine.host))
  }

  /** The device id of the machine this tab's link is to (a container tab's is its host's). */
  get machineId(): string { return this.hostDid }
  /** The owner of the tries this tab waits on. */
  get owner(): Reach { return this.reach }

  /**
   * 2.1.3-beta.26: a sudo ask the holder passed on, from the
   * helper's asker mode that sudo in the post-connect command ran. Answered
   * with the saved sudo password once: the first ask that carries this
   * launch's token (compared in constant time), before its CLI's first hook
   * event or status line and within SUDO_ANSWER_WINDOW_MS of the start.
   * Every other ask is declined, and the asker then asks in the terminal
   * (helper/src/sudo.rs tty::ask), so a wrong saved
   * password or a second sudo is typed in the tab, as at any terminal.
   * The password, the token and sudo's prompt are never logged.
   */
  answerSudo(conn: Pick<HolderConnection, 'answerSudo'>, a: SudoAskFrame): void {
    const left = this.sudoLeft
    const got = Buffer.from(a.token, 'utf8')
    const ours = left !== undefined && got.length === left.token.length && timingSafeEqual(got, left.token)
    const inTime = left !== undefined && Date.now() < left.until
    const secret = left !== undefined && ours && inTime ? left.secret : null
    if (secret !== null) this.sudoLeft = undefined
    // A declined ask is asked in the terminal next (helper/src/sudo.rs
    // tty::ask), and the log says so (the recheck at the lane merge, F9).
    const declined = (reason: string): string => `declined: ${reason}; it is asked in the terminal`
    const why = secret !== null ? 'the saved sudo password was given, once' : declined(left === undefined ? 'its one answer was given already, or its CLI has started' : !ours ? 'the ask did not carry this launch\'s token' : 'its time to answer is over')
    this.o.log(`[remote-helper] ${this.o.appPtyId}: sudo in its post-connect command asked for a password on ${this.o.machine.host}; ${why}`)
    void conn.answerSudo(a.ask, secret).catch((err: unknown) => {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: the sudo answer did not reach the holder (${err instanceof HolderError ? err.code : 'an error'})`)
    })
  }

  /**
   * 2.1.3-beta.26: a tab's connection that acked `sudo`
   * passes its sudo asks to answerSudo, and its CLI's first hook event or
   * status line closes the answer's window (no ask after it is the
   * post-connect command's). A connection that did not ack `sudo` is left as
   * it is.
   */
  watchSudo(conn: Pick<HolderConnection, 'sudo' | 'answerSudo' | 'on' | 'once'>): void {
    if (!conn.sudo) return
    conn.on('sudoAsk', (a) => this.answerSudo(conn, a))
    const over = (): void => { this.sudoLeft = undefined }
    conn.once('event', over)
    conn.once('status', over)
  }

  /** A driver that only ends one kept session (End on the Machines card). */
  static forEnd(o: Pick<RemoteSessionOptions, 'appPtyId' | 'machine' | 'installId' | 'runner' | 'log' | 'signals'>): RemoteDriver {
    const spec: LaunchSpec = { argv: ['aicc-end'], cwd: o.machine.home, env: {}, cols: 80, rows: 24 }
    return new RemoteDriver({ ...o, spec, kind: 'until-ended' })
  }

  /** The tab's session runs on past this tab: the holder is not ended from
   *  here (it runs until it is ended, End was not asked for, and the tab let
   *  go of it, or attached to it and has not shown it yet). */
  private keepsRunning(): boolean {
    return this.untilEnded && !this.endAsked && (this.keptLost || (this.adopted && !this.everAttached))
  }

  /** 2.1.3-beta.30 (L5's hand-off 1): the values of a launcher's exec: the
   *  hash its launchers check (machines.ts launchHash: a Windows machine's
   *  launch hash of its three files, never its helper's SHA-256 alone). */
  private values(nonce: string, ...rest: string[]): string[] {
    const m = this.o.machine
    return [nonce, m.did, this.o.installId, m.helper.folder, launchHash(m), ...rest]
  }

  /** 2.1.3-beta.30 (L5's hand-off 1): the table every exec of this tab's
   *  runs from (kept.ts scriptHostOf): a Windows machine's own. */
  private get scriptHost(): ScriptHost {
    return scriptHostOf(this.o.machine)
  }

  /** MACP41 stage 9: how far ssh got for the words `why` (absent: no ssh failure behind them), for the setting a refusal names. */
  private whyReach: { why: string; reach: ReachState; missed?: SignInMissed } | null = null
  private reached(why: string, reach: ReachState | undefined, missed?: SignInMissed): void {
    this.whyReach = reach ? { why, reach, ...(missed ? { missed } : {}) } : null
  }

  private failWith(why: string, ownSteps = false, answered = false, reach?: ReachState, missed?: SignInMissed): never {
    this.why = why
    this.reached(why, reach, missed)
    this.whySteps = ownSteps ? why : undefined
    // A start that fails lets go of its anchored hold's exec
    // (every caller is a step of the start; a holder it made was ended first).
    this.closeAnchor()
    throw new StartFailure(why, answered, reach, missed)
  }

  /**
   * The hold's exec. On an anchored tab (RemoteSessionOptions
   * .anchored) the `anchor` script: the same hold with the away clock, in an
   * exec that answers once the holder's record is out (ANCHOR_HELD) and stays
   * open, kept at once (keepAnchor), so every failure from here closes it.
   */
  private async holdExec(nonce: string, sid: string, label: string): Promise<ExecResult> {
    if (!this.o.anchored) return runScript(this.o.runner, this.target, 'hold', this.values(nonce, sid, holderLabel(label), this.o.kind ?? 'away'), { host: this.scriptHost })
    const r = await runScript(this.o.runner, this.target, 'anchor', this.values(nonce, sid, holderLabel(label)), { openWhen: (out) => markedLines(out, 'AICC-RESULT', nonce).includes(ANCHOR_HELD), host: this.scriptHost })
    if (r.open) this.keepAnchor(r.open, sid)
    return r
  }

  /** The anchored hold's exec, kept until closeAnchor. One
   *  that ends first (its ssh link lost, or ended on the machine) takes the
   *  holder with it on a machine whose logind ends a login's processes: the
   *  log says so, and onAnchorLost ends the tab's session. */
  private keepAnchor(open: OpenExec, sid: string): void {
    this.anchor = open
    void open.ended.then((end) => {
      if (this.anchor !== open) return
      this.anchor = undefined
      if (this.closed) return
      const why = sshFailure(end) ?? localEndWords(end) ?? `it ended on the machine (exit ${end.code ?? 'unknown'})`
      this.o.log(`[remote-helper] ${sid}: the connection that holds its session on ${this.o.machine.host} ended (${why}); a session there lasts only as long as it, so the session is ended`)
      try { this.onAnchorLost?.(why) } catch { /* the app's own */ }
    })
  }

  /** The anchored hold's exec is let go of, when there is one. */
  private closeAnchor(): void {
    const open = this.anchor
    if (!open) return
    this.anchor = undefined
    open.close()
  }

  /**
   * The host files the launch needs are read first (when its provider names
   * any), then the holder is started, then the session's own files are
   * written (when the launch gives any), all before HelperPty sends the
   * launch. A start that fails after its holder started ends that holder.
   * A start that finds a holder kept for this tab's session until it is
   * ended (2.1.3-beta.19) attaches to it: the reads still run, and its files,
   * written at its launch, are not written again (its end removes them).
   */
  async prepare(sid: string, label: string, abandoned: () => boolean): Promise<HeldStart> {
    if (!this.o.container) return this.prepareHere(sid, label, abandoned)
    await afterEnding(sid)
    await this.openContainerTab(abandoned)
    try {
      return await this.prepareHere(sid, label, abandoned)
    } catch (err) {
      // The start failed after the container was opened: this tab's hold of it is let go.
      this.dropContainer()
      throw err
    }
  }

  /** 2.1.3-beta.39 (containers under machines): open the container, then make the launch again for its record. */
  private async openContainerTab(abandoned: () => boolean): Promise<void> {
    const c = this.o.container
    if (!c) return
    if (abandoned()) throw new NothingStartedError('the tab was closed while it started')
    // 2.1.3-beta.39 (lane CPC39): the config's own command ran on the machine first and did not succeed: nothing of the container is read.
    // A step that ended with a status of its own was answered by the machine; one lost with its link (LOST_EXIT_CODE: the link dropped, or no status could be read) was not.
    if (this.stepFailure) return this.refuseContainer(c, 'containerCommandFailed', stepFailureWhy(this.stepFailure.code), this.stepFailure.code !== LOST_EXIT_CODE)
    const r = await c.open()
    if (!r.ok) return this.refuseContainer(c, r.reason, r.why)
    this.releaseContainer = r.release
    if (abandoned()) { this.dropContainer(); throw new NothingStartedError('the tab was closed while it started') }
    let made: { plan?: RemoteLaunchPlan; spec: LaunchSpec }
    try {
      made = c.rebuild(r.machine)
    } catch (err) {
      this.dropContainer()
      // The container is read and its helper placed, and what the tab runs is not there (no CLI): a state of its own, said as the others are.
      if (err instanceof ContainerRefusal) this.refuseContainer(c, err.reason, err.why)
      throw err
    }
    this.o = { ...this.o, machine: r.machine, spec: made.spec, ...(made.plan ? { plan: made.plan } : {}), ...(this.o.cwdFallback !== undefined ? { cwdFallback: r.machine.home } : {}) }
    this.current = { plan: made.plan, spec: made.spec }
  }

  /** A refusal of the start, said on the tab as its state (with the action that mends it, the route's map) and in its words: nothing started. */
  private refuseContainer(c: ContainerStart, reason: ContainerReason, why: string, answered = true): never {
    this.containerRefused = routeStateLine(reason)
    this.o.log(`[remote-helper] ${this.o.appPtyId}: nothing started, because ${why}`)
    try { c.refused(reason, why) } catch { /* the toast is the app's own */ }
    // The machine answered the start with a refusal of its own: nothing started, and no link is lost (helper-pty.ts fallBack),
    // unless `answered` says the refusal came with no answer from it (a step lost with its link).
    throw new NothingStartedError(why, answered)
  }

  /** This tab lets go of its container (once). */
  private dropContainer(): void {
    const release = this.releaseContainer
    this.releaseContainer = undefined
    try { release?.() } catch { /* the container's own */ }
  }

  private async prepareHere(sid: string, label: string, abandoned: () => boolean): Promise<HeldStart> {
    await afterEnding(sid)
    if (this.o.account) {
      const refused = await this.bindAccount(this.o.account)
      // 2.1.3-beta.44: a session on a setup token is told the account this computer chose for it, at its start and at an attach.
      const kept = this.token ? null : this.o.account.tokenSession?.() ?? null
      this.signals?.chose(this.token?.email ?? kept, kept !== null)
      if (refused) {
        // 2.1.3-beta.20 fix round (NIT-8): an attach starts no CLI. A session
        // kept for this tab runs on with the sign-in it started with, so its
        // account's read only names its state (the read went to the
        // renderer) and never stops the attach; a launch it does stop.
        // Never the session a Restart of its CLI ended.
        // 2.1.3-beta.42 (REACH41 PR 3, review round): a start that only attaches (it waited for its machine) asks the machine's list
        // alone, whatever its account's state: held, it attaches; not held, the machine's own answer (GoneError); not reached, it waits again.
        const kept = this.attachOnly ? (await this.attachKept(sid)).record : this.untilEnded && this.o.replaceKept !== true && !abandoned() ? await this.keptFor(sid) : null
        // An accounts read that never reached the machine says nothing of its accounts: a tab its machine keeps waits for it
        // (prepareOrWait), as a tab tied to no account does, and starts nothing. Any other tab ends as it did.
        if (!kept && this.accountsUnreached !== undefined && this.waitsOnOwner) this.failWith(refused.text, false, false, this.accountsUnreached, this.accountsMissed)
        if (!kept) this.refuseForAccount(this.o.account, refused)
        this.o.log(`[remote-helper] ${sid}: a session kept for this tab runs on ${this.o.machine.host}; attaching to it, nothing is launched (its account ${refusedState(refused)})`)
        const first = this.current.plan?.first
        if (first) {
          this.signals?.launched(first)
          this.filesSent = first.files.length > 0
        }
        // 2.1.3-beta.21: no host read was made, so no key was read (the
        // host's keybindings file may rebind it): none, rather than Ctrl+V.
        this.imagePasteKey = undefined
        this.adopted = true
        this.untilEnded = true
        // An attach: the tab's usage is filed under the account its launch
        // was on (no host read was made at this start).
        const ofKept = this.o.account.tokenSession?.()
        if (ofKept) this.signals?.account({ account: ofKept, token: true }, this.current.plan?.options)
        this.signals?.started('attach')
        this.signals?.runFacts(this.current.plan?.via.runFacts?.(this.o.machine, 'attach'))
        // The session runs on: the sign-in the tab's account names, which a later start on another one carries from.
        noteSignInRan(this.o.appPtyId, { did: this.o.machine.did, folder: this.o.account.profileId })
        return { record: kept, attach: true }
      }
    }
    if (abandoned()) throw new NothingStartedError('the tab was closed while it started')
    const plan = this.current.plan
    // A start that will only attach (the machine's list already named its session) asks nothing of the project.
    const attaching = this.attachOnly || (this.listed?.session === sid && this.o.replaceKept !== true)
    const read = plan ? await this.launchWithReads(attaching ? attachingPlan(plan) : plan, sid) : undefined
    let launch = read?.launch
    if (abandoned()) throw new NothingStartedError('the tab was closed while it started')
    // Its own folder's links and settings copy, before any holder starts.
    if (read && this.o.account && !this.o.account.signIn && this.boundTo === 'folder' && !this.attachOnly) {
      const { plainName } = await this.refreshAccountFolder(this.o.account, read.files)
      // #862: the launch on the folder's own name then, asked with the same reads.
      const byOwn = plainName ? this.byOwnName(this.o.account) : undefined
      if (byOwn) launch = this.launchFromReads(byOwn, read.files)
    }
    // The sign-in the program runs on from this start: an account's id, or '' for the machine's own (which a tab with no
    // account runs on). None for a sign-in tab, which runs no program of the tab's.
    const account = this.o.account
    const signIn = account?.signIn ? undefined : account && this.boundTo === 'folder' ? account.profileId : ''
    // Switch account keeps the MCP servers: before the program starts on the new sign-in, what it does not have goes to it.
    if (read && signIn !== undefined && !this.attachOnly) await this.carryServersAlong(signIn)
    // 2.1.3-beta.44: a launch on a setup token carries it in the program's environment alone, and runs no limits read.
    if (this.token && this.current.plan) this.current = { plan: { ...this.current.plan, limitsReading: undefined }, spec: tokenStartSpec(this.o.machine, this.current.spec, this.token) }
    const held = await this.startHolder(sid, label, abandoned)
    // (A session kept for the tab: the sign-in its account names.)
    if (signIn !== undefined) noteSignInRan(this.o.appPtyId, { did: this.o.machine.did, folder: signIn })
    if (held.attach) {
      this.adopted = true
      this.untilEnded = true
    }
    const own = this.o.ownFiles ?? this.current.plan?.ownFiles ?? []
    // Launch or attach, now that the holder answered: which account the
    // tab's usage is filed under (session-signals/helper-status.ts noteHelperStart).
    this.signals?.started(held.attach ? 'attach' : 'launch')
    const facts = plan?.via.runFacts?.(this.o.machine, held.attach ? 'attach' : 'launch')
    if (facts?.cliVersion !== undefined) this.startedVersion = facts.cliVersion
    this.signals?.runFacts(facts)
    if (launch) {
      this.signals?.launched(launch)
      // 2.1.3-beta.21: the key this start read for the CLI's image paste.
      this.imagePasteKey = launch.imagePasteKey
      if (held.attach) {
        this.filesSent = launch.files.length > 0
      } else if (launch.files.length + own.length > 0) await this.writeFiles(sid, held.record, { ...launch, files: [...launch.files, ...own] })
    } else if (own.length > 0 && !held.attach) await this.writeFiles(sid, held.record, { files: own })
    // The start stands: what it read of how the CLI is signed in goes to the tab when it lands.
    if (read?.signInMethod) this.tellSignInMethod(read.signInMethod)
    return held
  }

  /** PARI42 PR 8 (D15): how the CLI on the machine is signed in, handed to the tab when the read lands, after its account. A start
   *  that failed never comes here, a closed tab is told nothing, and one that moved to another account since drops it
   *  (session-signals/helper-status.ts noteHelperSignInMethod). Nothing waits for it. */
  private tellSignInMethod(read: Promise<'apiKey' | 'account' | null>): void {
    void read.then((method) => { if (method && !this.closed) this.signals?.signInMethod(method) }).catch(() => { /* the app's own */ })
  }

  /** 2.1.3-beta.21: the tab's own connection reads its holder's screen (for
   *  its clipboard paste's placeholder, ADR-032) when its CLI reads pictures
   *  through the stand-in: its launch asks for it on a Linux host. 2.1.3-beta.25
   *  plan phase 3, fix round 1: and when its provider's run screen types by
   *  reading that screen (RemoteLaunch.readsScreen: Codex's composer rule),
   *  at a launch and at an attach to a kept session alike (`first` is the
   *  launch asked before any host read, which an attach has too). */
  private readsScreen(): boolean {
    const plan = this.current.plan
    // Lane MACP41: the LAUNCH decides (it names how its CLI reads a picture, or reads the screen), not the
    // system: the same rule for a Mac, a Linux host and a Windows machine.
    return !!plan && (plan.first.pictures !== undefined || plan.first.readsScreen === true)
  }

  /** 2.1.3-beta.31: the tab's own connection asks for
   *  `inbox` when its provider's CLI reads a hook's reply and its hook events
   *  go through its holder: a tab through the helper on another machine
   *  always has its hooks on its holder (its launch writes them). */
  private takesInbox(): boolean {
    const plan = this.current.plan
    return !!plan && readsHookReply(tryGetProvider(plan.provider)) && this.signals?.asks.hooks === true
  }

  /** 2.1.3-beta.44: a token start asks for its token once more, right before the launch: an untick, a Delete or another account
   *  here since the start began means nothing is started. A token replaced for the same account is the one it starts on. */
  launchLast(): Promise<{ refused: string } | undefined> | undefined {
    const held = this.token
    const ask = this.o.account?.setupToken
    if (!held || !ask) return undefined
    return ask().catch(() => null).then((now) => {
      if (now && now.email === held.email) {
        if (now.value !== held.value) {
          // Changed in place: the launch frame reads this same object.
          const env = this.current.spec.env
          for (const n of [TOKEN_CARRIER, held.name]) if (env[n] === held.value) env[n] = now.value
          this.token = now
        }
        return undefined
      }
      const text = 'The setup token no longer signs this machine in, so nothing was started: press Restart.'
      this.accountRefused = { stopped: true, text }
      this.why = text
      return { refused: text }
    })
  }

  /** 2.1.3-beta.44: the frame has gone, so the app's own records of this start let the token's value go (a Restart asks for it
   *  anew). The spec takes a copy of the environment without it, and the frame keeps the one it was made with: a start tried
   *  again on that frame (wrapRequests) has the token too, and it goes with the frame once the holder has answered. */
  launchSent(): void {
    if (!this.token) return
    const env = { ...this.current.spec.env }
    for (const n of [TOKEN_CARRIER, this.token.name]) delete env[n]
    // HelperPty holds this same spec object, so its environment is replaced here, never the spec.
    this.current.spec.env = env
    this.token = { ...this.token, value: '' }
  }

  /** 2.1.3-beta.31: the launch on `conn` asks its holder to keep the
   *  session's canvas decisions, on a connection that acked `inbox`. */
  launchInbox(conn: HolderConnection): boolean {
    if (!conn.inbox || !this.takesInbox()) return false
    this.inboxAsked = true
    return true
  }

  /**
   * 2.1.3-beta.31 fix round 1 (review BLOCKER 1): the holder answered the
   * tab's term.attach on `conn` (a launch's, a take-over's, an attach again
   * over a new link): `conn` is the connection attached to the terminal, the
   * one its holder takes the inbox frames from (it answers any other
   * `not-connected`). Never at the launch itself, nor at a connection's
   * open, nor for a connection that only ends the session. A connection to a
   * holder that does not offer `inbox` notes why the tab's decisions get no
   * hook reply: "restart once" only when that holder is older than the
   * helper copy the app put on the machine (review MINOR).
   */
  attachedOn(conn: HolderConnection): void {
    this.askLimits(conn)
    if (conn.isClosed || !this.takesInbox()) return
    if (!conn.inbox) {
      try { decisionInbox()?.noteRoute(this.o.appPtyId, noInboxWhy(conn.hello.helperVersion, this.o.machine.helper?.version)) } catch { /* the record's own */ }
      return
    }
    this.attachInbox(conn)
  }

  /** 2.1.3-beta.42 (PARI42 PR 8, scope 5.3): the tab's connection is up (its holder answered its attach, so the ask is at no
   *  start's expense): it asks its machine, or the container on it, for the saved copy of the limits of the sign-in folder the tab
   *  runs on (machine-limits.ts, at most once a minute for each), for a provider that names the file
   *  (ProviderRemoteLaunch.limitsCopyFile). A connection that did not ack `limits` is a holder from before the read, kept running
   *  since before the update: the installed helper is asked for the same copy instead (readOlderHolderCopy). */
  private askLimits(conn: HolderConnection): void {
    const plan = this.current.plan
    if (conn.isClosed || !plan || !this.signals) return
    let file: string | null = null
    try { file = plan.via.limitsCopyFile?.(plan.options, this.o.machine) ?? null } catch { file = null }
    // PARI42 PR 9: and, where the launch declared the line, the machine renews that copy itself when it is old (machine-limits.ts).
    const run = plan.limitsReading
    const signals = this.signals
    const tab = limitsTabOf({
      conn, did: this.o.machine.did, file, take: (report, at) => this.signals?.limits(report, at),
      ...(run ? { reading: { minimumVersion: run.minimumVersion, ...(run.paused ? { paused: () => run.paused!() } : {}), facts: () => signals.facts(run.versionOf) } } : {}),
    })
    if (tab) this.signals.limitsFrom(tab)
    else if (!conn.limits && file) this.readOlderHolderCopy(file)
  }

  /** Whether this start has asked the installed helper for an older holder's copy. */
  private olderCopyAsked = false

  /** 2.1.3-beta.42 (PARI42 PR 8, scope 5.5): once per start, one ssh call after the attach that nothing waits for; an installed
   *  helper older than the read is not asked at all (host-reads.ts readLimitsCopyOnHost). */
  private readOlderHolderCopy(file: string): void {
    if (this.olderCopyAsked) return
    this.olderCopyAsked = true
    const ctx = { runner: this.o.runner, machine: this.o.machine, installId: this.o.installId, log: this.o.log }
    void readLimitsCopyOnHost(ctx, file, remoteSessionId(this.o.appPtyId)).then((read) => {
      if (read && !this.closed) this.signals?.limits(read.report, read.at)
    })
  }

  /** PARI42 PR 8: the machine's copy of the limits asked at once on the tab's connection (a sign-in inside a container tab). */
  askLimitsNow(): Promise<HelperLimitsReport | null> {
    return this.signals ? this.signals.askLimitsNow() : Promise.resolve(null)
  }

  /** 2.1.3-beta.31: one connection that acked `inbox`, attached to the
   *  terminal, attached to the app's record (canvas/decision-inbox.ts) for
   *  the tab, its pump's lists passed on, and taken away again when it
   *  closes. Each answered attach reads the holder's list again. */
  private attachInbox(conn: HolderConnection): void {
    if (!conn.inbox || conn.isClosed) return
    const appId = this.o.appPtyId
    if (this.inboxPort?.conn === conn) {
      try { attachInboxHolder(appId, this.inboxPort.port) } catch { /* the record's own */ }
      return
    }
    const port: InboxHolderPort = {
      put: (key, line) => conn.inboxPut(key, line),
      take: (keys) => conn.inboxTake(keys),
      list: () => conn.inboxList(),
      routed: () => !conn.isClosed,
      // No launch of this run asked: a take-over of the session kept running.
      adopted: !this.inboxAsked,
    }
    this.inboxPort = { conn, port }
    conn.on('inboxState', (items) => { try { inboxStateFromHolder(appId, items, port) } catch { /* the record's own */ } })
    conn.once('close', () => {
      if (this.inboxPort?.port === port) this.inboxPort = undefined
      try { detachInboxHolder(appId, port) } catch { /* the record's own */ }
    })
    try { attachInboxHolder(appId, port) } catch { /* the record's own */ }
  }

  /**
   * Lane MACP41 (stage 2, issue 813): whether the holder the tab's own connection `conn` reached takes pictures
   * through the one request, when the tab's launch names how its CLI reads them (`pictures`). `picture` says so
   * (HelperPty then sends `pictures` in the launch); a holder from before it that offers neither `clipboard` nor
   * `wayland` has no way for this tab, and the tab says to start it again. Decided by what the holder offers, never
   * by the system it runs on. Stage 4: `clipboard` is the offer of a Windows holder from 2.1.3-beta.30 to beta.41,
   * which puts each stored picture on its machine's clipboard: it serves the tab as it did (no `pictures` is sent to
   * it, and no `file.done`); helper 0.5.0 and later offer `picture` there instead.
   */
  private pictureFrom(conn: HolderConnection): void {
    const plan = this.current.plan
    if (!plan || plan.first.pictures === undefined) {
      this.pictureReady = false
      this.pngOnly = false
      this.pictureWhy = undefined
      return
    }
    const clipboard = conn.hello.caps.includes(CLIPBOARD_CAP)
    const wayland = conn.hello.caps.includes(WAYLAND_CAP)
    this.pictureReady = conn.picture || clipboard || wayland
    // A Linux holder kept from before (it offers `wayland`) serves a Codex session through the socket its own launch made, a PNG only.
    this.pngOnly = wayland && !conn.picture && !clipboard && plan.first.pictures === 'clipboard'
    const said = this.pictureWhy !== undefined
    // A launch that could not ask for the reader (its environment names a variable the holder sets) starts, with no picture.
    const noAsk = conn.picture && plan.first.pictures === 'clipboard' && namesHolderVariable('clipboard', plan.spec.env)
    if (noAsk) this.pictureReady = false
    this.pictureWhy = this.pictureReady ? undefined : noAsk ? 'no-ask' : 'old-holder'
    if (this.pictureWhy !== undefined && !said) this.o.log(`[remote-helper] ${this.o.appPtyId}: its holder on ${this.o.machine.host} offers no way to paste a picture; image paste in this tab is not available`)
  }

  /** What prepare() made, for HelperPty's hold to take. */
  setPrepared(p: { record: HolderRecord } | { error: Error }): void { this.prepared = p }

  /** A picture is sent to the session's own folder on the host
   *  (2.1.3-beta.21, file.put; the holder makes the folder when the launch
   *  wrote no files there, whether or not the picture is then stored): the
   *  folder goes at the session's end, as one holding its files does. */
  pictureSent(): void { this.filesSent = true }

  /** HelperPty's start: the holder prepare() started (RemoteHelperPty always
   *  prepares first, so an attach never reaches a launch). */
  async hold(sid: string, label: string, abandoned: () => boolean): Promise<HolderRecord> {
    const p = this.prepared
    this.prepared = undefined
    if (p) {
      if ('error' in p) throw p.error
      return p.record
    }
    const held = await this.prepare(sid, label, abandoned)
    if (held.attach) throw new NothingStartedError('a session kept for this tab was found after its start began')
    return held.record
  }

  /**
   * The launch asked with what this start read on the host (readHostForStart:
   * the host files, each null when the provider names none or the exec did
   * not take it, one log line each; and the account field, which goes to the
   * tab's status line and header). Throws, saying why, when the host could
   * not be reached, the exec refused, or the launch's program, arguments or
   * variables are not the ones its spec was built from.
   */
  private async launchWithReads(plan: RemoteLaunchPlan, sid: string): Promise<{ launch: RemoteLaunch; files: RemoteHostFile[]; signInMethod?: Promise<'apiKey' | 'account' | null> }> {
    let reads: Awaited<ReturnType<typeof readHostForStart>>
    if (this.boundTo) this.signals?.bound(this.boundTo)
    try {
      reads = await readHostForStart({ runner: this.o.runner, machine: this.o.machine, installId: this.o.installId, log: this.o.log, ...(this.signals ? { signals: this.signals } : {}) }, plan, sid)
    } catch (err) {
      // readHostFiles flags a refusal of the machine's own script `answered`; no route and no answer are not.
      this.failWith((err as Error).message, false, (err as { answered?: unknown }).answered === true, (err as { reach?: ReachState }).reach, (err as { missed?: SignInMissed }).missed)
    }
    const { files, signInMethod } = reads
    let launch: RemoteLaunch
    try {
      launch = this.launchFromReads(plan, files)
    } catch (err) {
      // A session kept for this tab runs on with what it started with: a launch refused stops only a new one.
      const kept = this.refusalSentence !== undefined && this.untilEnded && this.o.replaceKept !== true && !this.closed && (await this.keptFor(sid)) !== null
      if (!kept) throw err
      this.o.log(`[remote-helper] ${sid}: a session kept for this tab runs on ${this.o.machine.host}; attaching to it, nothing is launched`)
      this.attachOnly = true
      launch = this.launchFromReads(attachingPlan(plan), files)
    }
    return { launch, files, ...(signInMethod ? { signInMethod } : {}) }
  }

  /** The launch `plan` makes with the files a start read on the host, held to the program, arguments and variables its
   *  spec was built from. Throws, saying why. */
  private launchFromReads(plan: RemoteLaunchPlan, files: RemoteHostFile[]): RemoteLaunch {
    let launch: RemoteLaunch
    this.refusalSentence = undefined
    try {
      launch = plan.via.launch(plan.options, this.o.machine, plan.helper, files)
    } catch (err) {
      // A launch refused is said as it is, from its first letter, and needs no step of the app's.
      const message = (err as Error).message
      if (message.startsWith(`${MANAGED_LAUNCH_REFUSAL}: `)) {
        this.refusalSentence = launchRefusalText(message)
        this.failWith(this.refusalSentence, true, true)
      }
      // The host read answered: what follows is the app's own, with the machine there.
      this.failWith(`its provider's launch could not be made: ${(err as Error).message}`, false, true)
    }
    const same = launch.program === plan.first.program && JSON.stringify(launch.args) === JSON.stringify(plan.first.args) && JSON.stringify(launch.env) === JSON.stringify(plan.first.env)
    if (!same) this.failWith('its provider\'s launch changed its program, arguments or variables with what was read on the host', false, true)
    // 2.1.3-beta.21: the spec's PATH step was built with the first launch's way to read a picture.
    if (launch.pictures !== plan.first.pictures) this.failWith('its provider\'s launch changed how its CLI reads a picture with what was read on the host', false, true)
    // 2.1.3-beta.25 phase 2: the holder takes the first launch's hook kinds (launchHooks).
    if (JSON.stringify(launch.hookKinds ?? null) !== JSON.stringify(plan.first.hookKinds ?? null)) this.failWith('its provider\'s launch changed the hook kinds of its CLI with what was read on the host', false, true)
    return launch
  }

  /** #862: the account's folder did not take its second name on the machine, so this start is the launch on the folder's
   *  own name (`RemoteTabAccount.plain`); its plan, or undefined where the start had no second name to give up. */
  private byOwnName(a: RemoteTabAccount): RemoteLaunchPlan | undefined {
    if (!a.plain) return undefined
    this.current = { plan: a.plain.plan, spec: a.plain.spec }
    return a.plain.plan
  }

  /**
   * 2.1.3-beta.25 phase 2: the launch on `conn` names the
   * hook kinds its CLI's events are named by, when its provider's launch
   * names its own (RemoteLaunch.hookKinds: Codex's six, PermissionRequest
   * among them) and the holder takes them (it offers HOOK_KINDS_OFFERED_WITH,
   * as the session helper this app installs does). The environment is the
   * spec's as it is: the launch's own variables already name the hook mode's
   * store and session. Undefined: the frame as before, and the holder passes
   * on its own default kinds (HELPER_HOOK_KINDS; nine from a 0.4.0 holder).
   */
  launchHooks(conn: HolderConnection, env: Readonly<Record<string, string>>): { env: Record<string, string>; hookKinds: readonly string[] } | undefined {
    const kinds = this.current.plan?.first.hookKinds
    if (!kinds || kinds.length === 0) return undefined
    if (!conn.hello.caps.includes(HOOK_KINDS_OFFERED_WITH)) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: its holder on ${this.o.machine.host} does not take the hook kinds a launch names; only the nine reach the app`)
      return undefined
    }
    return { env: { ...env }, hookKinds: [...kinds] }
  }

  /**
   * 2.1.3-beta.20 section 3.1.7: which sign-in this start runs on. A sign-in
   * tab makes the account's folder (`account make`; its settings copy left
   * as it is) and reads nothing. Any other tab on an account reads the
   * machine's sign-ins (one exec) and starts on the account's own folder when
   * it is signed in there, on the machine's own sign-in when that is the
   * account (its launch is `own`), and otherwise answers why it may not
   * launch (prepare then starts nothing, unless a session kept for this tab
   * runs there to attach to). A folder signed in as another account is
   * never used.
   */
  private async bindAccount(a: RemoteTabAccount): Promise<AccountRefusal | null> {
    const m = this.o.machine
    const ctx = { runner: this.o.runner, installId: this.o.installId, log: this.o.log }
    this.accountsAnswered = false
    this.accountsUnreached = undefined
    this.accountsMissed = undefined
    this.token = null
    if (a.signIn) {
      // Final review round 4 (F4-1): a sign-in tab for an account this
      // computer no longer holds makes no folder and signs nothing in there:
      // the app could never start a tab on it.
      let heldNow: readonly HostProfile[] | null
      try { heldNow = await a.via.profiles() } catch { heldNow = null }
      if (heldNow && !heldNow.some((p) => p.id === a.profileId)) this.failWith('its account is no longer on this computer, so nothing was made or signed in there. Start a tab on an account signed in there', true)
      const made = await prepareAccountFolder(ctx, m, a.via, a.profileId, 'make', 'keep')
      // The machine ANSWERED where its script refused (`refused`): no link is lost. A folder that could not be made for a
      // reason that did not reach it (no route, no answer) is not.
      // Round 2 (R1): a folder there with another install's mark is never made over by a sign-in.
      // Phase 5 round 3 (R3-1): what it says follows the one Adopt rule, from
      // the machine's last read (no exec): Adopt only while every such folder
      // there is for this computer's accounts.
      if (!made.ok && made.refused === 'account-folder-elsewhere') {
        let last: ReturnType<typeof machineAccounts> | null = null
        try { last = machineAccounts(m.did, await a.via.profiles(), a.via.provider) } catch { last = null }
        const named = !!last && last.readAt !== null && (last.elsewhere ?? []).includes(a.profileId)
        // Round 4 (R4-2), round 5 (R5-1): each of these notes names its own
        // steps only, so none gets the generic "Press Check ... Sign in on
        // this machine again" after it. After Adopt the next step is Sign in
        // again, with no Check: the Adopt dialog reads the machine again.
        if (named && last?.mayBeEarlierInstall === true) this.failWith(`the account's folder on ${m.host} carries another install's mark, and nothing of it was changed. It may be this computer's own from an earlier install of the app: if so, choose Adopt on the machine in the account's Machines row on the Accounts page, then choose Sign in on this machine again`, true, true)
        // A sign-in from here cannot help, so this one names no Sign in on this machine.
        if (named) this.failWith(`the account's folder on ${m.host} is used by the app on another computer, and nothing of it was changed. Sign it in there from that computer, or start a tab on an account signed in there`, true, true)
        this.failWith(`the account's folder on ${m.host} carries another install's mark, and nothing of it was changed. Press Check on the Machines page: if it may be this computer's own from an earlier install, choose Adopt on the machine in the account's Machines row on the Accounts page, then Sign in on this machine again; if it is the app's on another computer, sign it in there from that computer`, true, true)
      }
      if (!made.ok) this.failWith(`the account's folder could not be made on ${m.host}: ${made.why}`, false, made.refused !== undefined, made.reach, made.missed)
      // #862: the sign-in runs under the folder's own name where the folder did not take the second.
      if (made.plainName) this.byOwnName(a)
      this.boundTo = 'folder'
      return null
    }
    // Plan phase 4 fix round 2: an account this computer starts no session
    // on now (its provider lists it `stopped`) starts none there either, and
    // the machine is not read for it; an attach to a session kept for this
    // tab still goes on (prepare), as for any refusal here.
    let profiles: readonly HostProfile[] | null
    try { profiles = await a.via.profiles() } catch { profiles = null }
    // The account's switches for the user's own settings, from this read of this computer's accounts (ADR-068).
    this.settingsLeftOut = profiles ? profiles.find((p) => p.id === a.profileId)?.settingsLeftOut ?? [] : undefined
    // `accountsAnswered` is false until the read below: an account stopped here is refused with the machine not asked.
    const stopped = stoppedAccountText(profiles, a.profileId, a.aliases, this.press(this.accountsAnswered)) ?? (await this.archivedAccountText(a, profiles))
    if (stopped !== null) return { stopped: true, text: stopped }
    this.token = this.attachOnly ? null : await a.setupToken?.() ?? null
    const read = await readMachineAccountsReach(ctx, m, a.via)
    const accounts = read.accounts
    // This computer's own accounts not reading is the refusal's reason then (accountBinding), not the machine's silence: that ends as it did.
    this.accountsUnreached = profiles !== null ? read.reach : undefined
    this.accountsMissed = profiles !== null ? read.missed : undefined
    this.accountsAnswered = accounts.ok
    // MACP41 stage 9: a read that never reached the machine names the setting to check there, as a start's note does.
    const bound = accountBinding(accounts, a.profileId, m, machineName(m), profiles, a.aliases, this.press(this.accountsAnswered), refusalPlaceOf(m, this.accountsUnreached, this.accountsMissed), this.accountsUnreached !== undefined && this.waitsOnOwner)
    if ('refused' in bound) {
      // 2.1.3-beta.44: a setup token signs in a folder that is not signed in. Every other refusal stands: a folder signed in as
      // another account, or kept by the app on another computer, is never used.
      const tokenSignsIn = !!this.token && accounts.ok && bound.refused.state === 'not-signed-in' && !accounts.elsewhere?.includes(a.profileId) && !!profiles?.some((p) => p.id === a.profileId)
      if (!tokenSignsIn) return bound.refused
      const made = await prepareAccountFolder(ctx, m, a.via, a.profileId, 'make', 'keep', undefined, true)
      if (!made.ok) this.failWith(`the account's folder could not be made on ${m.host}: ${made.why}`, false, made.refused !== undefined, made.reach, made.missed)
      if (made.plainName) this.byOwnName(a)
      this.boundTo = 'folder'
      return null
    }
    if (bound.via === 'own') {
      // After the accounts read answered: the machine is there, this is the app's own decision.
      if (!a.own) this.failWith('its account is the machine\'s own sign-in there, and no launch on that was made', false, true)
      this.current = { plan: a.own.plan, spec: a.own.spec }
    }
    this.boundTo = bound.via
    return null
  }

  /** 2.1.3-beta.25 plan phase 5: an account the provider's list leaves out
   *  because it is archived here (RemoteAccounts.archived) is still on this
   *  computer, so the tab says it needs attention, as for a `stopped` one
   *  (no notice, the machine not read), never that it is no longer here.
   *  Null for any other account, and while the list or the archive does not
   *  read (the machine's read then says what it can). */
  private async archivedAccountText(a: RemoteTabAccount, profiles: readonly HostProfile[] | null): Promise<string | null> {
    if (!profiles || profiles.some((p) => p.id === a.profileId) || !a.via.archived) return null
    let archived: ReadonlyArray<{ id: string; name?: string }>
    try { archived = await a.via.archived() } catch { return null }
    const it = archived.find((p) => p.id === a.profileId)
    return it ? stoppedAccountText([...profiles, { ...it, stopped: true }], a.profileId, a.aliases, this.press(this.accountsAnswered)) : null
  }

  /** The tab starts nothing for its account: its note, and the renderer's
   *  notice, say why (an account stopped on this computer: its note only). */
  private refuseForAccount(a: RemoteTabAccount, refused: AccountRefusal): never {
    this.accountRefused = refused
    this.o.log('stopped' in refused
      ? `[remote-helper] ${this.o.appPtyId}: nothing started, because its account needs attention on this computer`
      : `[remote-helper] ${this.o.appPtyId}: nothing started, because its account is ${refused.state} on ${this.o.machine.host}`)
    if (!('stopped' in refused)) {
      try { a.notice?.({ kind: 'launch-refused', sessionId: this.o.appPtyId, refusal: refused }) } catch { /* the app's own */ }
    }
    this.why = refused.text
    throw new FinalError(refused.text, this.accountsAnswered)
  }

  /** The holder list mode shows for `sid` that runs until it is ended and has
   *  launched its program: a session kept for this tab, to attach to. */
  private async keptFor(sid: string): Promise<HolderRecord | null> {
    try {
      const found = await this.leftover(sid)
      return found && untilEnded(found) && found.child !== 'waiting' ? found : null
    } catch {
      return null
    }
  }

  /** The account's own folder brought up to date before a launch on it
   *  (`account refresh`): its links, and its settings file made from the
   *  host user's own settings this start read: a copy of the app's, or, for a
   *  program's own file, composed with it and written only over what was
   *  read. A folder that went since the read, or one that does not take the
   *  refresh, fails the start. */
  private async refreshAccountFolder(a: RemoteTabAccount, files: readonly RemoteHostFile[]): Promise<{ plainName: boolean }> {
    const m = this.o.machine
    const part = a.via.settings
    const own = part && !part.whole && this.settingsLeftOut ? accountSettingsMergeOf(a.via, m, a.profileId, files, this.settingsLeftOut) : null
    let content: string | null = own && 'text' in own.merge ? own.merge.text : null
    if (!part || part.whole) {
      try {
        // A program with no settings part keeps its own file (prepareAccountFolder).
        content = accountSettingsText(a.via, files)
      } catch {
        // Never the error's message: it can hold text of the user's file.
        this.o.log(`[remote-helper] ${this.o.appPtyId}: the account's settings copy could not be made from your own settings; it has none`)
      }
    }
    const done = await prepareAccountFolder({ runner: this.o.runner, installId: this.o.installId, log: this.o.log }, m, a.via, a.profileId, 'refresh', content, own?.held)
    // The folder is gone, or the machine's script refused: the machine answered. No route and no answer did not.
    if (!done.ok) this.failWith(done.gone ? `its account's folder on ${m.host} is not there any more; sign it in there again from the Machines page` : done.why, false, done.gone === true || done.refused !== undefined, done.reach, done.missed)
    else if (part && own) this.noteOwnSettings(a, part.file, own.merge, done.settingsChanged === true)
    return { plainName: done.ok && done.plainName === true }
  }

  /** A start on another sign-in (`to`) than the one the tab's program last ran on, on the same machine: the MCP servers the
   *  new one does not have are added to it there (remote-helper/carried-servers.ts). One log line, by counts and names; a
   *  carry that could not be made stops no start. */
  private async carryServersAlong(to: string): Promise<void> {
    const m = this.o.machine
    const file = this.o.servers
    const ran = ranSignInOf(this.o.appPtyId)
    if (!file || !ran || ran.did !== m.did || ran.folder === to) return
    const said = describeServerCarry(await carryServersOnMachine({ runner: this.o.runner, installId: this.o.installId }, m, file, ran.folder, to, this.current.spec.cwd))
    if (said) this.o.log(`[remote-helper] ${this.o.appPtyId}: ${said}`)
  }

  /** What a start did with the account's own settings file on the machine: one log line by names, and the account's line
   *  on the Accounts page for what could not be brought, as a start on this computer says it (account-settings.ts). */
  private noteOwnSettings(a: RemoteTabAccount, file: string, merge: SettingsMerge, changed: boolean): void {
    const m = this.o.machine
    const of = `${file} of ${a.profileId} on ${m.host}`
    // As here: by machine and account, and a refusal once.
    const key = `${m.did}/${a.profileId}`
    const news = accountSettingsRefusalNews(key, 'refused' in merge ? merge.words : null)
    let line: string | null
    if ('refused' in merge) line = news ? `${of}: ${merge.words}` : null
    else if (changed) line = `${of} was not written: it is not the file the app read (it changed, or it is not a plain file)`
    else line = accountSettingsLine(key, of, merge.composed, merge.text !== null)
    if (line) this.o.log(`[remote-helper] ${this.o.appPtyId}: ${line}`)
    const outcome = 'refused' in merge ? { refused: merge.refused } : merge.outcome
    recordAccountSettingsFindings(a.profileId, accountSettingsFindings(outcome, this.current.plan?.name ?? 'CLI', machineName(m)), m.did)
  }

  /** The session's own files into its folder on the host (the `files` exec).
   *  On any failure its holder is ended first, then the start fails saying why.
   *  (Until 2.1.3-beta.41 the same exec wrote the clipboard stand-in's two
   *  scripts; from 2.1.3-beta.42 the holder makes them, at the launch.) */
  private async writeFiles(sid: string, record: HolderRecord, launch: Pick<RemoteLaunch, 'files' | 'pluginFiles' | 'homeSkills'>): Promise<void> {
    const host = this.o.machine.host
    let why: string | null = null
    // The machine's `files` script ANSWERED with a refusal (no route and no answer did not).
    let answered = false
    // How far ssh got, when it did not reach the machine or lost it while the files were written.
    let reach: ReachState | undefined
    let missed: SignInMissed | undefined
    try {
      const nonce = newNonce()
      const { values, stdin } = sessionFilesExec(this.o.machine, [nonce, this.o.machine.did, this.o.installId, sid], launch.files)
      this.filesSent = true
      const r = await runScript(this.o.runner, this.target, 'files', values, { stdin, host: this.scriptHost })
      if (r.notStarted) this.o.log(notStartedLogLine(host, r.stderr))
      const failed = sshFailure(r)
      const result = failed ? null : readScriptResult(r.stdout, nonce)
      if (failed) { why = `${host} could not be reached: ${failed}`; reach = reachOf(r) ?? undefined; missed = r.signInMissed }
      else if (!result) why = `${host} did not answer the session helper's write of the session's files`
      else if (!result.ok) { why = `the session's files could not be written on ${host}: ${refusalText(result.refused)}`; answered = true }
      // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's files, written flat above, go into the session folder's own plugin/ tree.
      if (why === null && launch.pluginFiles === true) {
        const pluginNonce = newNonce()
        const names = PLUGIN_FLAT_NAMES.filter((n) => launch.files.some((f) => f.name === n))
        const moved = await runScript(this.o.runner, this.target, 'plugin', pluginFilesExec([pluginNonce, this.o.machine.did, this.o.installId, sid], names), { host: this.scriptHost })
        if (moved.notStarted) this.o.log(notStartedLogLine(host, moved.stderr))
        const movedFailed = sshFailure(moved)
        const movedResult = movedFailed ? null : readScriptResult(moved.stdout, pluginNonce)
        if (movedFailed) { why = `${host} could not be reached: ${movedFailed}`; reach = reachOf(moved) ?? undefined; missed = moved.signInMissed }
        else if (!movedResult) why = `${host} did not answer the session helper's placing of the session's plugin`
        else if (!movedResult.ok) { why = `the session's plugin could not be placed on ${host}: ${refusalText(movedResult.refused)}`; answered = true }
      }
      // LEFT44 (c): the skills of a CLI that lists them only from its own folder there. A machine that does not take them, or a
      // step that fails here, is logged: the session still starts, as one here does.
      if (why === null && launch.homeSkills) {
        const not = (because: string): void => this.o.log(`[remote-helper] ${host}: the app's skills could not be brought in line there${because ? `: ${because}` : ''}`)
        try {
          const skillNonce = newNonce()
          const { home, names } = launch.homeSkills
          const values = [skillNonce, this.o.machine.did, this.o.installId, sid, home, names.join(',') || '-']
          // (On Windows the script is loaded: its own text is the exec's input.)
          const text = hostFlavour(this.o.machine) === 'windows' ? { stdin: windowsScriptInput('homeskills', values) } : {}
          const placed = await runScript(this.o.runner, this.target, 'homeskills', values, { ...text, host: this.scriptHost })
          const said = sshFailure(placed) ? null : readScriptResult(placed.stdout, skillNonce)
          const left = said?.ok ? homeSkillsLeft(said.values) : ''
          if (!said?.ok) not(said ? refusalText(said.refused) : '')
          else if (left) this.o.log(`[remote-helper] ${host}: the app's skills there: ${left}`)
        } catch (err) {
          not((err as Error).message)
        }
      }
    } catch (err) {
      why = (err as Error).message
    }
    if (why === null) return
    await this.endHolder(record)
    this.failWith(why, false, answered, reach, missed)
  }

  /** A holder this start made and cannot use: ended over a link of its own. */
  private async endHolder(record: HolderRecord): Promise<void> {
    let conn: HolderConnection | undefined
    try {
      conn = await this.connectOnce(record, false)
      await conn.request({ t: 'term.end' })
    } catch (err) {
      this.o.log(`[remote-helper] ${record.session}: the holder started for this tab could not be ended (${(err as Error).message}); ${this.untilEnded ? 'the Machines page lists it, with End' : 'its away clock ends it'}`)
    } finally {
      conn?.close()
    }
  }

  /** The session's own folder goes (the `unsession` exec), once its holder
   *  ended. Never throws; one that is not removed stays until the next Check
   *  on the Machines page, which removes it and names it (from
   *  2.1.3-beta.25, the start-up list removes none).
   *  `ended`: End's own call, whose holder answered term.end or was gone
   *  already. Its holder's record still there (`held`) is then one that
   *  holder has not dropped yet, or one it left when it was killed: list
   *  mode (it drops a gone holder's record and keeps a live one's), then the
   *  removal again, after each of END_FOLDER_RETRY_MS. */
  private async removeFolder(sid: string, ended = false): Promise<void> {
    const host = this.o.machine.host
    const left = (why: string): string => `[remote-helper] ${sid}: the session's folder on ${host} was not removed (${why}); the next Check on the Machines page removes it`
    try {
      for (let tries = 0; ; tries++) {
        const nonce = newNonce()
        const r = await runScript(this.o.runner, this.target, 'unsession', [nonce, this.o.machine.did, this.o.installId, sid], { host: this.scriptHost })
        const failed = sshFailure(r)
        const result = failed ? null : readScriptResult(r.stdout, nonce)
        if (result?.ok) return
        if (ended && result?.refused === 'held' && tries < END_FOLDER_RETRY_MS.length) {
          await this.sleep(END_FOLDER_RETRY_MS[tries])
          await this.leftover(sid).catch(() => null)
          continue
        }
        this.o.log(left(failed ?? (result ? refusalText(result.refused) : 'no answer')))
        return
      }
    } catch (err) {
      this.o.log(left((err as Error).message))
    }
  }

  private async startHolder(sid: string, label: string, abandoned: () => boolean): Promise<HeldStart> {
    if (this.attachOnly) return this.attachKept(sid)
    const host = this.o.machine.host
    // 2.1.3-beta.42 (REACH41 PR 3): the restored start's first look listed this tab's session: it is attached to from that record,
    // with no hold exec (the helper would answer it with code 3, and its list would be asked again). Never after a Restart of its CLI.
    const listed = this.listed
    this.listed = undefined
    if (listed && listed.session === sid && this.o.replaceKept !== true) {
      this.o.log(`[remote-helper] ${sid}: a session kept for this tab runs on ${host} (its machine's list said so); attaching to it, nothing is launched`)
      return { record: listed, attach: true }
    }
    // The launcher's refusal (scripts.ts EXISTING, before its
    // hash line) is named, as a Check names it (machines.ts launchFailure).
    // None of these sentences says what to do next: the tab's note (direct)
    // adds that, Press Check on the Machines page, after any reason.
    // Whether the launcher's answer was one of the machine's own words (a hash that failed, a refusal), not its silence.
    let launcherSpoke = false
    const words: LaunchWords = {
      hash: (state) => { launcherSpoke = true; return `the session helper file on ${host} did not pass its hash check (${state})` },
      refused: (why) => { launcherSpoke = true; return launcherRefusedText(host, why) },
      noAnswer: `${host} did not answer the session helper (is it still added?)`,
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (abandoned()) throw new NothingStartedError('the tab was closed while it started')
      const nonce = newNonce()
      const r = await this.holdExec(nonce, sid, label)
      const failed = sshFailure(r)
      if (r.notStarted) this.o.log(notStartedLogLine(host, r.stderr))
      if (failed) this.failWith(`${host} could not be reached: ${failed}`, false, false, reachOf(r) ?? undefined, r.signInMissed)
      launcherSpoke = false
      const launch = launchFailure(r.stdout, nonce, words)
      if (launch) this.failWith(launch, false, launcherSpoke)
      if (r.code === 3) {
        const found = attempt === 0 && !abandoned() ? await this.leftover(sid) : null
        // 2.1.3-beta.19: a holder that runs until it is ended keeps this tab's
        // session (a quit, an update, Leave running, a link that stayed down):
        // the tab attaches to it, and nothing is launched.
        // Not after a Restart of its CLI (replaceKept): that
        // session is the one the Restart ended, whose end is not done yet.
        if (found && untilEnded(found) && found.child !== 'waiting' && this.o.replaceKept !== true) {
          this.o.log(`[remote-helper] ${sid}: a session kept for this tab runs on ${host}; attaching to it, nothing is launched`)
          return { record: found, attach: true }
        }
        if (found && untilEnded(found) && this.o.replaceKept === true) this.o.log(`[remote-helper] ${sid}: the session its CLI's Restart ended still runs on ${host}; it is ended first, and the CLI launched again`)
        // A clock holder left for this tab's session (an app crash or update
        // within its away clock): ended first, so two CLIs never run on one
        // conversation. So is an until-ended one with nothing launched in it
        // (an app that ended between its hold and its launch): it holds no
        // session to come back to.
        if (found) { await this.endLeftover(found); continue }
        if (attempt === 0 && !abandoned()) { this.o.log(`[remote-helper] ${sid}: a holder runs for it, and list mode does not show it`); continue }
        // Its list mode answered.
        this.failWith(`a session the app could not end still runs for this tab on ${host}`, false, true)
      }
      // An anchored hold's exec that answered runs on (code null).
      // Its reason is the helper's own line, never the job note a Windows
      // machine's hold prints first (protocol.ts holdReasonLine, as the local
      // start picks it), cut at 200 characters; with none, the exit alone.
      if (r.code !== 0 && !r.open) {
        const said = holdReasonLine(r.stderr)
        // The helper ran and exited with a code of its own; an exec that ended by a signal on this computer (no code) did not answer.
        this.failWith(`the session helper on ${host} could not start a holder (${exitText(r)}${said ? `: ${said.slice(0, 200)}` : ''})`, false, r.code !== null)
      }
      const line = afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{'))
      let held: HolderRecord | null = null
      try { held = line ? readRecord(JSON.parse(line), hostHelperOs(this.o.machine)) : null } catch { held = null }
      if (!held || held.session !== sid) this.failWith(`the session helper on ${host} started a holder whose record does not read`, false, true)
      // The kind it was asked for, by its record: a holder of the other kind
      // (one that would end by a clock the tab was told it has not, or one
      // that would never end by itself) is ended at once, and nothing is launched.
      if (untilEnded(held) !== (this.o.kind === 'until-ended')) {
        await this.endHolder(held)
        this.failWith(`the session helper on ${host} started a holder of another kind than this tab asked for`, false, true)
      }
      // 2.1.3-beta.30 (plan step L6.6): a Windows hold's own job reading
      // against the record's, by which this tab's route was chosen. One that
      // disagrees chose the wrong shape (a session kept that ends with its
      // exec, or one anchored that needs no anchor): the holder is ended, the
      // start ends with Press Check (the note's step), and the app is told
      // the reading, to correct the record.
      const changed = jobReadingChange(this.o.machine, r.stderr)
      if (changed) {
        await this.endHolder(held)
        this.o.log(`[remote-helper] ${sid}: the job reading of its hold on ${host} is ${changed.reading}, not the record's (${this.o.machine.jobReading ?? 'none'})`)
        try { this.o.onJobReading?.(changed.reading) } catch { /* the app's own */ }
        this.failWith(changed.why, false, true)
      }
      return { record: held, attach: false }
    }
    this.failWith(`a holder for this tab could not be started on ${host}`, false, true)
  }

  /** The holder that runs for `sid`, by list mode; null when list mode does not show it. */
  private async leftover(sid: string): Promise<HolderRecord | null> {
    const nonce = newNonce()
    const r = await runScript(this.o.runner, this.target, 'list', this.values(nonce), { host: this.scriptHost })
    const line = readHashLine(r.stdout, nonce)?.state === 'ok' ? afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{')) : undefined
    const listing = line ? readListing(line, hostHelperOs(this.o.machine)) : null
    return listing?.sessions.find((s) => s.session === sid) ?? null
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 3): the start of a tab that waited for its machine (attachOnly): the machine's list says
   * whether it still holds this tab's session, and nothing is started either way. One kept for the tab (until it is ended, its
   * program launched) is attached to, whatever a Restart of its CLI asked for (replaceKept is not read: this start only attaches).
   * A list that did not come is not an answer (the machine was not reached: the tab waits again); one that came and does not hold
   * it ends the wait (GoneError: the tab's own state says whether a session ever ran there). What the machine holds is asked by
   * kept.ts machineHolds, the one function that answers it with no start behind it (the Resume window calls it too).
   */
  private async attachKept(sid: string): Promise<HeldStart> {
    const host = this.o.machine.host
    const found = await machineHolds({ runner: this.o.runner, installId: this.o.installId, log: this.o.log }, this.o.machine, sid)
    // ssh did not reach the machine, or lost it (`how`): not an answer. Any other failure is an answer of the machine's own that is not a list.
    if (found.state === 'not-reached') this.failWith(found.why, false, found.answered === true, found.how, found.missed)
    if (found.state === 'held') {
      this.o.log(`[remote-helper] ${sid}: its machine ${host} is back and keeps its session; attaching to it, nothing is launched`)
      return { record: found.record, attach: true }
    }
    this.why = `no session helper on ${host} holds this tab's session`
    throw new GoneError(this.why)
  }

  /**
   * 2.1.3-beta.42: the tab's start did not reach its machine: it waits on the owner of the tries (reach.ts) and only attaches
   * (attachOnly). The owner looks, then calls this start's attempt, which asks the machine's list again and attaches. Ends with
   * the start's holder (attach true), GoneError (the machine answered and does not hold the session), or a ReachLeft when the tab
   * leaves; the machine's own final answer ends it as it ends any wait.
   */
  async waitToAttach(sid: string, label: string, abandoned: () => boolean, hooks?: { slowed?: () => void }): Promise<HeldStart> {
    this.attachOnly = true
    const w: ReachWaiter<HeldStart> = {
      id: this.o.appPtyId,
      did: this.hostDid,
      kept: true,
      sid,
      // Nothing of this tab was launched or attached by this run: a list that does not hold its session settles it (the wait's own start still has to precede the look).
      launchedAt: () => 0,
      attempt: async () => {
        try {
          return await this.prepare(sid, label, abandoned)
        } catch (err) {
          this.lastTryError = err as Error
          throw err
        }
      },
      classify: (err) => classifyAttach(err, true),
      gone: () => new GoneError(`no session helper on ${this.o.machine.host} holds this tab's session`),
      spent: (why) => this.lastTryError ?? new Error(why),
      final: (how, cause) => (cause instanceof FinalError ? cause : new FinalError(cause instanceof Error ? cause.message : `it stopped the tries (${how})`, false, how)),
      ...(hooks?.slowed ? { slowed: hooks.slowed } : {}),
      // A start that waited stays at a final answer too: Needs Check, and a press goes on from there.
      stays: true,
    }
    return this.reach.wait(w)
  }

  /** A holder an earlier run left for this tab's session that is not attached to: a clock holder (a crash or an update within its away clock), or an until-ended one with nothing launched in it. Ended. */
  private async endLeftover(rec: HolderRecord): Promise<void> {
    this.o.log(`[remote-helper] ${rec.session}: a holder an earlier run left for this tab is ended first`)
    let conn: HolderConnection | undefined
    try {
      conn = await this.connectOnce(rec)
      await conn.request({ t: 'term.end' })
    } catch (err) {
      this.o.log(`[remote-helper] ${rec.session}: the earlier holder could not be ended: ${(err as Error).message}`)
    } finally {
      conn?.close()
    }
  }

  /**
   * End (2.1.3-beta.19 section 1.2): a kept session ended over a link of its
   * own (term.end), then its folder (unsession, asked again while its
   * holder's record is still there: removeFolder) and the app's hook state
   * for its tab. A holder already gone counts as ended. Never throws.
   */
  async endKept(record: HolderRecord): Promise<{ ok: true } | { ok: false; why: string }> {
    this.endAsked = true
    let conn: HolderConnection | undefined
    try {
      conn = await this.connectOnce(record, false)
      await conn.request({ t: 'term.end' })
    } catch (err) {
      if (!(err instanceof GoneError)) return { ok: false, why: (err as Error).message }
    } finally {
      conn?.close()
    }
    await this.removeFolder(record.session, true)
    this.signals?.stop()
    try { this.o.signals?.ended(this.o.appPtyId) } catch { /* the app's own */ }
    return { ok: true }
  }

  async connect(record: HolderRecord, hooks?: ConnectHooks): Promise<HolderConnection> {
    // A kept session let go of (its link stayed down, or no holder was found
    // for it) is ended only by End, over a link of its own (endKept): no link
    // is tried here for the end the tab's give-up sends, which wrapRequests
    // would refuse; it used to go through every try again.
    if (this.keptLost && this.untilEnded && !this.endAsked) throw new FinalError('a session kept until it is ended was let go of: only End ends it')
    const again = this.connected.has(record.nonce)
    // 2.1.3-beta.42: a tab whose link dropped (its terminal's attach again: `hooks`) waits on the machine's one owner of the tries:
    // a tab whose session its machine keeps for as long as it takes, any other for its own quick times (95 s). A closed tab
    // gets one try (its end, term.end), and so does a first link and the end a terminal that gave up sends over a link of its own.
    if (again && !this.closed && hooks !== undefined) return this.waitOnOwner(record, hooks)
    try {
      const conn = await this.connectOnce(record, true, true)
      this.connected.add(record.nonce)
      this.linkAt = this.reach.now()
      // A link to the machine came up (a start's, a first link's): tabs that wait for it are owed one try (reach.ts `linked`).
      this.reach.linked(this.hostDid)
      return conn
    } catch (err) {
      // 2.1.3-beta.42 (PR 3): a start that only attaches (it waited for its machine) or that adopted the session its machine keeps
      // for the tab (a restored tab whose hold found it), whose first attach does not get through, goes back to the owner of the
      // tries, whatever stopped it but a holder that is gone: the machine lost again, ssh stopped on its own account, a refusal of
      // the helper's, or a failure on the tab's own account (the owner parks it alone at the third in a row). Its session is still
      // there, so nothing falls back to a note whose press would start a program in its place: nothing starts.
      if ((this.attachOnly || this.adopted) && !this.closed && this.waitsOnOwner && classifyAttach(err, true).kind !== 'gone') return this.waitOnOwner(record, hooks)
      if (err instanceof GoneError) this.keptGone = true
      this.why = (err as Error).message
      this.reached(this.why, (err as { reach?: ReachState }).reach, (err as { missed?: SignInMissed }).missed)
      // 2.1.3-beta.42 (PR 3): a start that attached to the session its machine kept for this tab (a restored tab's look record, which can be
      // a few seconds old; the machine listed it, so it ran there, whatever the app remembers) and finds no holder at its FIRST attach says
      // what a start that found no session says for a tab that ran: Ended, with Restart the user's own, not the note of a failed start.
      // Nothing is held or launched here.
      if (err instanceof GoneError && !again && this.adopted && !this.everAttached && this.waitsOnOwner && !this.closed) {
        this.stand('ended')
        this.explain(sessionOverWhy(this.o.machine.host))
      }
      throw err
    }
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 2): the wait of a tab whose link dropped, on the one owner of the tries (reach.ts). The
   * owner looks at the machine, then attaches this tab by its own attempt (once its session is listed there, for a tab its
   * machine keeps; once the machine answers, for any other); a program is never started from here (connectOnce attaches to
   * the holder this tab already has).
   */
  private async waitOnOwner(record: HolderRecord, hooks?: ConnectHooks): Promise<HolderConnection> {
    const kept = this.waitsOnOwner
    const w: ReachWaiter<HolderConnection> = {
      id: this.o.appPtyId,
      did: this.hostDid,
      kept,
      sid: record.session,
      launchedAt: () => this.linkAt,
      attempt: async () => {
        try {
          const conn = await this.connectOnce(record, true, true)
          this.connected.add(record.nonce)
          this.linkAt = this.reach.now()
          return conn
        } catch (err) {
          this.lastTryError = err as Error
          // The tab's own attach: the reason says which side ended (ssh-exec.ts openScriptStream), the ssh link on this
          // computer or the helper on the machine. The owner's own looks are not logged one by one (reach.ts).
          if (!(err instanceof FinalError)) this.o.log(`[remote-helper] ${record.session}: the link to ${this.o.machine.host} is not back yet (${(err as Error).message})`)
          throw err
        }
      },
      classify: (err) => classifyAttach(err, kept),
      gone: () => new GoneError(`no holder runs for this tab on ${this.o.machine.host} any more`),
      spent: (why) => this.lastTryError ?? new Error(why),
      final: (how, cause) => (cause instanceof FinalError ? cause : new FinalError(cause instanceof Error ? cause.message : `it stopped the tries (${how})`, false, how)),
      ...(hooks?.slowed ? { slowed: hooks.slowed } : {}),
      discard: (c) => c.close(),
      // A kept tab does not end at a final answer: its terminal stays, with no tries, and a press goes on through the owner.
      ...(kept ? { stays: true } : {}),
    }
    this.linkDropped = true
    if (kept) this.stand('waiting')
    try {
      const conn = await this.reach.wait(w, hooks?.overBudget === true ? { overBudget: true } : {})
      if (kept) this.stand(null)
      return conn
    } catch (err) {
      if (err instanceof GoneError) this.keptGone = true
      if (err instanceof ReachLeft && err.removed) this.machineRemoved = true
      // A kept tab that left (closed, restarted) stands in no list; one whose session is over there stands as Ended; any other end
      // (a final answer) leaves the machine's own state to say what it needs.
      if (kept) this.stand(err instanceof GoneError ? 'ended' : null)
      this.why = (err as Error).message
      this.reached(this.why, (err as { reach?: ReachState }).reach)
      throw err
    }
  }

  /**
   * Two requests on a connection get more than a plain failure.
   *
   * A launch the holder refuses does not read "it did not answer": over the
   * config's folder (not there, a file, closed) it gets that folder's own note
   * (folderNote), and any other names the folder and the holder's words.
   * HelperPty then ends the holder and shows direct().
   *
   * A tab closed just as its link dropped: HelperPty sends the end over the
   * connection it still has, and the link takes it down with it (the
   * connection closes before the holder answers, so the holder never got it,
   * or ended and could not say so). Such an end goes once more, over a link of
   * its own; a holder already gone answers that with a bridge exit 3, and the
   * end is done. Any other request fails as it did.
   */
  private wrapRequests(conn: HolderConnection, record: HolderRecord): void {
    const request = conn.request.bind(conn)
    conn.request = async (asked, onReply) => {
      let msg = asked
      // A session kept until it is ended is ended only by End (2.1.3-beta.19):
      // not by a link given up on, nor by a take-over whose attach failed.
      if (msg.t === 'term.end' && this.keepsRunning()) throw new Error('a session kept until it is ended is ended only by End')
      try {
        return await request(msg, onReply)
      } catch (first) {
        let err = first
        // 2.1.3-beta.30 (plan C6, step L6.2): a launch on the bundled ConPTY
        // there that the holder answers it cannot use starts once more on
        // the system's own, as a local session does; the tab is told that
        // console keeps less scrollback. Only the holder's own answer
        // (bundledConsoleUnusable), on a connection still open.
        if (msg.t === 'term.launch' && msg.conpty === 'bundled' && bundledConsoleUnusable(err, conn)) {
          const { conpty: _bundled, ...system } = msg
          const why = stripSpoofableText(err.message.slice(`${HOLDER_LAUNCH_FAILED}: ${BUNDLED_CONSOLE_UNUSABLE}`.length).replace(/^:\s*/, ''), 200)
          this.o.log(`[remote-helper] ${record.session}: the bundled ConPTY there cannot be used (${why}); it is launched again on the system ConPTY`)
          msg = system
          try {
            const launched = await request(msg, onReply)
            try { this.onNote?.(`[The bundled console could not be used on ${this.o.machine.host} (${why}), so this terminal runs on the system console there, which keeps less scrollback.]\r\n`) } catch { /* the app's own */ }
            return launched
          } catch (again) {
            err = again
          }
        }
        if (msg.t === 'term.launch') {
          const cli = this.current.plan?.name ?? this.o.programName ?? 'Claude Code'
          const asked = typeof msg.cwd === 'string' ? msg.cwd : this.o.spec.cwd
          const folder = stripSpoofableText(asked, 300)
          // #925: what the refusal says of that folder, where it says anything.
          const kind = refusedFolder(err, conn, hostFlavour(this.o.machine) === 'windows')
          // 2.1.3-beta.26: a launch with a
          // folder to fall back on (a plain terminal's: cwdFallback) is made
          // once more there, as the usual path's failed cd left it at home.
          // Only when the holder itself answered that it could not start the
          // program (heldLaunchFailed): a link that
          // closed under the launch fails the same way at once, and its tab
          // names the session's folder, not the home folder.
          const home = this.o.cwdFallback
          if (home !== undefined && heldLaunchFailed(err, conn) && msg.cwd !== home) {
            const why = stripSpoofableText(shownRefusal(err.message), 200)
            this.o.log(`[remote-helper] ${record.session}: its folder there could not be opened; it is launched again in the home folder`)
            try {
              const launched = await request({ ...msg, cwd: home }, onReply)
              // A holder that looked at the folder says what it found; an older one's words stand as they came.
              const found = kind === 'missing' || kind === 'file' || kind === 'closed' ? folderClause(kind, folder, this.place()) : `${folder} could not be opened on ${this.o.machine.host} (${why})`
              try { this.onNote?.(`[${found}, so this terminal opened in your home folder there.]\r\n`) } catch { /* the app's own */ }
              return launched
            } catch (again) {
              this.why = `${cli} could not be started in ${home} on ${this.o.machine.host}: ${stripSpoofableText(shownRefusal((again as Error).message), 200)}`
              throw again
            }
          }
          this.why = `${cli} could not be started in ${this.o.spec.cwd} on ${this.o.machine.host}: ${stripSpoofableText(shownRefusal((err as Error).message), 200)}`
          // #925: the folder's own note (direct), except for the home folder and a sign-in tab.
          if (kind !== null && asked !== this.o.machine.home && !this.o.account?.signIn) this.folderRefused = { why: this.why, kind, folder, cli }
        }
        if (msg.t !== 'term.end' || !this.closed || !(err instanceof HolderError) || err.code !== 'io') throw err
        this.o.log(`[remote-helper] ${record.session}: the link dropped as the tab closed; its end goes once more on a new link`)
        const again = await this.connectOnce(record, false)
        try {
          return await again.request(msg, onReply)
        } finally {
          again.close()
        }
      }
    }
  }

  /** One bridge exec, and the holder's hello over it. `tabs`: a connection of
   *  the tab's own (connect), which asks for its status line, hook events and
   *  tool streams and is routed by ./signals.ts; an end's own link asks for
   *  none of them. */
  private async connectOnce(record: HolderRecord, endAgain = true, tabs = false): Promise<HolderConnection> {
    const nonce = newNonce()
    let opened: Awaited<ReturnType<typeof openScriptStream>>
    try {
      opened = await openScriptStream(this.o.runner, this.target, 'bridge', this.values(nonce, record.session), nonce, BRIDGE_OPEN_MS, this.scriptHost)
    } catch (err) {
      const e = err as Error & { final?: boolean; startError?: string; refused?: string; sshStop?: boolean }
      if (typeof e.startError === 'string') this.o.log(notStartedLogLine(this.o.machine.host, e.startError))
      // The launcher on the machine refused to start (the folder
      // changed since the hold, or a link came back to one that changed): named
      // as a start names it, and final (openScriptStream).
      if (typeof e.refused === 'string') throw new FinalError(launcherRefusedText(this.o.machine.host, refusalText(e.refused)))
      // What ssh itself ends on this computer (a bad line in its configuration, a sign-in refused or cancelled, a host key
      // that does not match) is final and is no answer of the machine's: a reconnect it stops reads gaveup, as a launch does.
      throw e.final ? new FinalError(e.message, e.sshStop !== true, (e as { reach?: ReachState }).reach, (e as { missed?: SignInMissed }).missed) : e
    }
    this.linkPid = opened.pid
    const asks = tabs ? this.signals?.asks : undefined
    try {
      const conn = await HolderConnection.open({
        record,
        os: hostHelperOs(this.o.machine),
        // The endpoint is on the host: the bridge, as this user there, connects to it.
        checkEndpointFolder: () => null,
        openStream: async () => opened.stream,
        // 2.1.3-beta.32 (lane L17 step L17.2): its machine, for
        // the helper reports in the Services overlay (src/main/helper-health.ts).
        machine: this.o.machine.did,
        helloTimeoutMs: BRIDGE_HELLO_MS,
        // 2.1.3-beta.25 phase 2: with the hook kinds its launch names, when it names its own.
        ...(asks?.hooks ? { hooks: true, ...(asks.hookKinds ? { hookKinds: asks.hookKinds } : {}) } : {}),
        ...(asks?.mcp ? { mcp: true } : {}),
        ...(asks?.status ? { status: true } : {}),
        // 2.1.3-beta.21 (ADR-032): the tab's own connection sends its pictures
        // (file.put, RemoteHelperPty.putPicture); an end's own link sends none.
        ...(tabs ? { paste: true } : {}),
        // And, for a CLI that reads them through the stand-in, reads the
        // holder's screen for the paste's placeholder (RemoteHelperPty
        // screenRead); the title beside it, as HelperPty's read takes it.
        // 2.1.3-beta.25 phase 3 fix round 1: and for a provider whose run
        // screen types by reading it (RemoteLaunch.readsScreen).
        // 2.1.3-beta.43 (#877): a take-over reads the screen for the holder's
        // size, as one on this computer does (HelperPty runAdopt); the screen
        // alone, so no other read is served for it.
        ...(tabs && this.readsScreen() ? { screen: true, title: true } : tabs && this.adopted ? { screen: true } : {}),
        // 2.1.3-beta.26: the tab's own connection answers the
        // sudo asks of its post-connect command while its answer is still to give.
        ...(tabs && this.sudoLeft ? { sudo: true } : {}),
        // 2.1.3-beta.31: and keeps the session's canvas
        // decisions with its holder, for a CLI that reads a hook's reply.
        ...(tabs && this.takesInbox() ? { inbox: true } : {}),
      })
      if (endAgain) this.wrapRequests(conn, record)
      if (tabs) this.watchSudo(conn)
      if (tabs) this.pictureFrom(conn)
      if (asks) this.signals?.connected(conn)
      // 2.1.3-beta.31 fix round 1 (review BLOCKER 1): the tab's canvas
      // decisions are attached to a connection only once its holder answered
      // its term.attach (attachedOn), never here at its open.
      return conn
    } catch (err) {
      // ssh's exit status first (a bridge that found no holder exits 3; ssh
      // gives it just after its output ends, and the stream, ended by that
      // output's end, leaves ssh that moment: ssh-exec.ts EXIT_AFTER_OUTPUT_MS),
      // then the stream goes, and with it ssh if it still runs.
      let timer: ReturnType<typeof setTimeout> | undefined
      const r = await Promise.race([opened.result, new Promise<null>((res) => { timer = setTimeout(() => res(null), 2000) })])
      if (timer) clearTimeout(timer)
      opened.stream.destroy()
      if (r?.code === 3) throw new GoneError(`no holder runs for this tab on ${this.o.machine.host} any more`)
      // Any other exit of the bridge before its hello is named, so the tab's
      // note says it; a usage error (2: a helper without the mode) is not
      // tried again, and exit 1 may be. An exit no remote command gives
      // (outside 0 to 255: ssh ended by force on this computer) is named as
      // the ssh link's, signed (2.1.3-beta.18 fix round, item 3).
      if (typeof r?.code === 'number') {
        // 2.1.3-beta.30 (L5's hand-off 4): read with its signal and its
        // Windows status, so a Windows bridge's end with no status line is
        // named as either side's.
        const local = localEndWords(r)
        const why = local !== null
          ? `${(err as Error).message} (${local})`
          : `${(err as Error).message} (the session helper's bridge on ${this.o.machine.host} exited ${r.code})`
        throw r.code === 2 ? new FinalError(why) : new Error(why)
      }
      throw err
    }
  }

  /** Where the tab's program runs, as a folder's note says it. */
  private place(): string {
    const name = stripSpoofableText(this.o.machine.label ?? '', 200).trim() || this.o.machine.host
    return `${this.o.container ? 'in the container ' : ''}on ${name}`
  }

  /**
   * 2.1.3-beta.40: the control this tab's note names, the one rule for every note that names one. `answered` is whether the
   * machine answered the start that failed: the value its error carries (FinalError, StartFailure) to HelperPty.fallBack,
   * which says `back` or `gaveup` with it, and on `gaveup` the window holds back the Restart of a tab its machine keeps
   * (renderer utils/keptLink.ts). So such a tab's note names Reconnect then, the one control that takes a press. Where the
   * machine answered, its Restart is live; a tab its machine does not keep draws no Reconnect at all. Both: Restart.
   */
  private press(answered: boolean): NotePress {
    return this.untilEnded && !answered ? 'Reconnect' : 'Restart'
  }

  direct(answered = false): IPty {
    const m = this.o.machine
    // 2.1.3-beta.39: a tab whose container could not be used says its state.
    if (this.containerRefused) return new NoticePty(this.containerRefused, this.o.spec.cols, this.o.spec.rows)
    // 2.1.3-beta.20 section 3.1.7: a tab that started nothing for its account says only why, and its steps (the control they
    // name is press's too, from the same `answered` its FinalError carries here: refuseForAccount).
    if (this.accountRefused) return new NoticePty(this.accountRefused.text, this.o.spec.cols, this.o.spec.rows)
    // A launch refused over the project's own settings says only that.
    if (this.refusalSentence !== undefined && this.refusalSentence === this.why) return new NoticePty(this.refusalSentence, this.o.spec.cols, this.o.spec.rows)
    // #925: a launch refused over its folder says that, and what helps.
    const refused = this.folderRefused
    if (refused && refused.why === this.why) {
      return new NoticePty(folderNote({ ...refused, place: this.place(), container: !!this.o.container, user: m.user, press: this.press(answered) }), this.o.spec.cols, this.o.spec.rows)
    }
    // A tab whose session the helper keeps never took the usual path
    // (2.1.3-beta.19; deleted in 2.1.3-beta.40): its note names only the steps that reach it again.
    // A sign-in tab neither (2.1.3-beta.20 fix round, NIT-11): the usual
    // path signed nothing in. Phase 5 rounds 4 and 5 (R4-2, R5-1): a why that
    // names its own steps (every note on a folder with another install's
    // mark) gets no others.
    const next = this.why !== '' && this.why === this.whySteps
      ? ''
      : this.o.account?.signIn
        ? 'Press Check on the Machines page, then choose Sign in on this machine again.'
        // 2.1.3-beta.25 phase 2: a provider with no usual SSH path names
        // none; 2.1.3-beta.38 (the remote cutover): no tab names one, as
        // the remote sessions switch that chose it is gone.
        : `Press Check on the Machines page, then ${this.press(answered)}${this.untilEnded ? '; a session it keeps there is listed on that page, with End.' : '.'}`
    // MACP41 stage 9: a refusal of a connection to a machine whose record knows its system names the setting no Check can read.
    // Named once: an account's refusal that a kept tab waits on already says it (accountBinding).
    const place = this.whyReach?.why === this.why ? refusalPlaceOf(m, this.whyReach.reach, this.whyReach.missed) : ''
    const add = place && !this.why.includes(place) ? ` ${place}.` : ''
    return new NoticePty(`This tab could not start through the session helper on ${m.host}: ${this.why || 'it did not answer'}.${add}${next ? ` ${next}` : ''}`, this.o.spec.cols, this.o.spec.rows)
  }

  ending(sid: string, done: Promise<void>): void {
    // Once the holder ended, the app's hook state for the tab goes (the mark
    // that an event was heard from it, and its lost-event mark, as a held
    // session's on this computer go), then the session's own folder, when its files were sent;
    // a new holder for the same id (a Restart, which reuses the tab's id)
    // waits for all of it.
    // A session kept until it is ended and only let go of keeps its folder.
    // An anchored hold's exec closes last, once the holder
    // ended and its folder went (closed sooner, the machine's logind could
    // end the holder before it dropped its record).
    // A kept session only let go of runs on, and the tab's Reconnect attaches
    // to it again: the app is told so (the account its launch was on stays kept).
    const whole = done.catch(() => { /* ended either way */ })
      .then(() => { this.signals?.stop(); try { this.o.signals?.ended(this.o.appPtyId, this.keepsRunning() && !this.keptGone) } catch { /* the app's own */ } })
      .then(() => (this.filesSent && !this.keepsRunning() ? this.removeFolder(sid) : undefined))
      .finally(() => { this.closeAnchor(); this.dropContainer() })
    endings.set(sid, whole)
    void whole.finally(() => { if (endings.get(sid) === whole) endings.delete(sid) })
  }

  /** Called once, at the tab's first attach to its holder: its CLI runs there
   *  (launched by this start, or kept there and attached to). The Watchdog arms
   *  then (2.1.3-beta.19 fix round). */
  onFirstAttach: (() => void) | undefined

  /** 2.1.3-beta.26: a line of the app's own
   *  for the tab, before its program's output (a launch made again in the
   *  home folder, cwdFallback). */
  onNote: ((text: string) => void) | undefined

  /** A session stood at the holder for this link, whether or not it was ever said attached (HeldDriver.attachTaken). */
  holderTookAttach = false
  attachTaken(_sid: string): void { this.holderTookAttach = true }

  attachedChanged(_sid: string, attached: boolean): void {
    // The Machines page reads tabs and list mode, not attaches; a kept
    // session shown once may be ended from here only by End.
    if (!attached || this.everAttached) return
    this.everAttached = true
    // A session runs there now: the machine's list asked for after this is a new look.
    this.reach.stale(this.hostDid)
    try { this.onFirstAttach?.() } catch { /* the app's own */ }
  }

  log(message: string): void { this.o.log(message) }
}

/** 2.1.3-beta.39 (lane CPC39): a container tab's step never ran on the machine (its own start failed, and said why on the tab), so there is no status to read and the tab ends with the step's exit. */
class StepNotRun extends Error {
  constructor(readonly exitCode: number) {
    super('the step on the machine did not start')
    this.name = 'StepNotRun'
  }
}

/** Input a tab typed while its start was still finding its holder, at most. */
const EARLY_INPUT_MAX = 1024 * 1024

/** 2.1.3-beta.25: a terminal that takes writes owed to
 *  its session through a close, a Restart or a quit (RemoteHelperPty's
 *  owedWrite and lettingGo), as the session input module reads it off the
 *  run it was asked for (no import of this module there). */
export interface OwedWritesRun {
  owedWrite(data: string, after: Promise<void>, port: () => boolean): Promise<boolean>
  readonly lettingGo: boolean
}

/**
 * The tab's terminal: a HelperPty over the remote driver, shaped as node-pty's
 * IPty. Its pid is 0: the holder's and the CLI's are the host's, and must
 * never be taken for a process on this computer.
 *
 * Its start first finds its holder (the driver's prepare: the host reads, the
 * hold, the session's files), and only then makes the HelperPty: one that
 * launches in the holder it started, or (2.1.3-beta.19) one that takes over
 * a holder kept for this tab's session until it is ended, which launches
 * nothing. What the tab typed or sized meanwhile goes to it once it is made.
 *
 * A tab whose holder runs until it is ended is let go of when it is closed,
 * at a quit or an app update (kill: HelperPty.release), and ended only by
 * end(): End's term.end over a link of its own.
 */
export class RemoteHelperPty implements IPty, OwedWritesRun {
  readonly pid = 0
  readonly sid: string
  readonly machineDid: string
  /**
   * 2.1.3-beta.39: the tab runs in a container (its `machineDid` is the machine's, as its record was made before the
   * container was read). A program there is the container's own: the app installs nothing in it (index.ts updateRemoteProgram).
   */
  readonly inContainer: boolean
  /** 2.1.3-beta.20 section 3: the tab's account (its profile id), when its config names one. */
  readonly profileId: string | undefined
  private inner: HelperPty | undefined
  private readonly driver: RemoteDriver
  private readonly data = new Emitter<string>()
  private readonly running = new Emitter<void>()
  private readonly exit = new Emitter<{ exitCode: number; signal?: number }>()
  private readonly endedP: Promise<void>
  private resolveEnded!: () => void
  /** Before the HelperPty is made: what the tab typed, its last size, and a close. */
  private early: { input: Array<string | Buffer>; bytes: number; size?: { cols: number; rows: number }; killed: boolean } = { input: [], bytes: 0, killed: false }
  /** The holder the start found, once it is known. */
  private held: HeldStart | undefined
  /** The start's find of its holder, settled: the holder it found, or why it
   *  failed. End asked before it settles waits for it (end()). */
  private readonly preparing: Promise<HeldStart | Error>
  private exited = false
  /** This start's own try did not reach its machine, so it waited for it (prepareOrWait). */
  private didWait = false
  /** 2.1.3-beta.39 (lane CPC39): the container config's command's step session, once started (RemoteSessionOptions.step), and how it ended. */
  private stepPty: RemoteHelperPty | undefined
  private stepExited: Promise<{ exitCode: number }> | undefined
  /** True while the step runs: what the tab types and its size go to it, and a close or End ends it. */
  private stepRunning = false

  constructor(private readonly o: RemoteSessionOptions) {
    // 2.1.3-beta.30 (lane L6's fix round): a launch on a Windows machine that
    // needs a script its table does not have yet is refused before anything
    // is made (the tab starts nothing and says why). A tab on an account's other
    // launch is the same provider's on the same machine, with the same needs.
    const gap = windowsStartGap(o.machine, o.plan, hasWindowsScript, o.ownFiles?.length ?? 0)
    // Lane L6's second fix round (review item 6a): a gap the table's scripts
    // would close is this build's (no Check mends it); one they would not is
    // the record's (its local folder: a Check mends it).
    if (gap) throw new WindowsStartRefused(gap, gap !== windowsStartGap(o.machine, o.plan, () => true, o.ownFiles?.length ?? 0))
    // 2.1.3-beta.39 (lane CPC39): the step gates the container (the driver's prepare reads its outcome); with no container there is nothing to gate and the outcome would be ignored.
    if (o.step && !o.container) throw new Error('a step is made for a tab in a container only: it gates the container\'s start')
    this.sid = remoteSessionId(o.appPtyId)
    this.machineDid = o.machine.did
    this.inContainer = !!o.container
    this.driver = new RemoteDriver(o)
    this.driver.onFirstAttach = () => this.running.fire()
    this.driver.onNote = (text) => this.data.fire(text)
    this.driver.onAnchorLost = (why) => this.anchorLost(why)
    // Every launch a tab on an account may run is checked before anything starts.
    for (const spec of [o.spec, ...(o.account?.own ? [o.account.own.spec] : []), ...(o.account?.plain ? [o.account.plain.spec] : [])]) {
      const problem = checkLaunch(spec, hostHelperOs(o.machine))
      if (problem) throw new Error(`the launch cannot go through the session helper: ${problem.why}`)
    }
    this.profileId = o.account?.profileId
    this.endedP = new Promise<void>((r) => { this.resolveEnded = r })
    const abandoned = (): boolean => this.early.killed && !this.driver.endAsked
    // 2.1.3-beta.39 (lane CPC39): the container config's own command runs first, on the machine, as a step session of its own;
    // the container is read and entered only when it ended with exit status 0.
    if (o.step) this.startStep(o, o.step)
    const prepared = this.stepPty ? this.afterStep(this.stepPty, abandoned) : this.prepareOrWait(abandoned)
    this.preparing = prepared.then((held) => held, (err: unknown) => (err instanceof Error ? err : new Error(String(err))))
    void prepared.then((held) => this.started(held), (err: Error) => this.startFailed(err))
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 3): the start. A tab its machine keeps (SSH Persistent, until it is ended) whose own try did
   * not reach the machine does not end: it waits on the machine's one owner of the tries and only attaches (RemoteDriver.attachOnly),
   * so nothing starts a holder or launches a program for it behind the user's back. The machine back with its session: attached.
   * Back without it: Ended where the app knows a session of the tab ran there (ranBefore), else its launch was not made; either
   * way nothing is launched and the tab's own Restart is live. A final answer (a refused sign-in, a host key) or any answer of the
   * machine's own ends the start as it always did. Leaving (close, End, Restart) ends the wait at once: nothing is tried then.
   * The first start of a restored tab (`restored`, which index.ts sets for that start only) asks the owner for a look before its
   * own try (RemoteDriver.firstLook), joined with the looks of the machine's other restored tabs, so ten of them make one.
   */
  private async prepareOrWait(abandoned: () => boolean): Promise<HeldStart> {
    const driver = this.driver
    let first: unknown
    try {
      const looked = driver.waitsOnOwner && this.o.restored === true ? await driver.firstLook(this.sid) : null
      if (looked === 'left' || (looked !== null && abandoned())) throw new NothingStartedError('the tab was closed while it started')
      if (looked !== null) throw looked
      return await driver.prepare(this.sid, this.o.appPtyId, abandoned)
    } catch (err) {
      first = err
    }
    // A start on a driver that only attaches (attachOnly, set by waitToAttach alone) and finds no session of the tab held: the machine's own answer.
    if (first instanceof GoneError && driver.attachOnly) throw this.noSession()
    const how = first instanceof StartFailure ? first.reach : undefined
    if (how === undefined || isFinalReach(how) || !driver.waitsOnOwner || abandoned() || driver.closed) throw first
    this.o.log(`[remote-helper] ${this.o.appPtyId}: ${this.o.machine.host} was not reached at its start; the tab waits for it and only attaches to its session`)
    driver.stand('waiting')
    this.didWait = true
    // Red while it waits, whatever the try's word (a port with no listener included): nothing of the machine has answered and the
    // app is still trying. The ring is for a start that ENDS on the machine's own answer (startFailed).
    this.reading('unreached')
    try {
      const held = await driver.waitToAttach(this.sid, this.o.appPtyId, abandoned)
      driver.stand(null)
      this.reading(null)
      return held
    } catch (err) {
      if (err instanceof ReachLeft) { driver.stand(null); throw new NothingStartedError('the tab stopped waiting for its machine') }
      // The machine answered with its list and holds no session of this tab: nothing is launched.
      if (err instanceof GoneError) throw this.noSession()
      driver.stand(null)
      throw err
    }
  }

  /** The machine answered and holds no session of this tab, and nothing is launched: Ended where a session of the tab ran there, else its launch was not made. */
  private noSession(): NothingStartedError {
    const driver = this.driver
    const host = this.o.machine.host
    if (this.o.ranBefore === true) {
      driver.stand('ended')
      const why = sessionOverWhy(host)
      driver.explain(why)
      return new NothingStartedError(why, true)
    }
    driver.stand('notMade')
    const why = `its launch was not made: ${host} was not reached when the tab started, and no session of it runs there. Restart starts it`
    driver.explain(why)
    return new NothingStartedError(why, true)
  }

  /** 2.1.3-beta.39 (lane CPC39): the step session on the machine itself: no plan, no account, no sudo answer, no container (its spec is machineStepLaunchSpec's). Its output is this tab's. */
  private startStep(o: RemoteSessionOptions, step: NonNullable<RemoteSessionOptions['step']>): void {
    const nested = new RemoteHelperPty({
      appPtyId: stepPtyId(o.appPtyId), machine: step.machine, installId: o.installId, runner: o.runner, spec: step.spec, log: o.log,
      ...(step.ownFiles ? { ownFiles: step.ownFiles } : {}),
      programName: 'its post-connect command',
      ...(o.reach ? { reach: o.reach } : {}),
      ...(o.sleep ? { sleep: o.sleep } : {}),
      kind: 'away',
      ...(step.anchored ? { anchored: true } : {}),
      ...(o.onJobReading ? { onJobReading: o.onJobReading } : {}),
      asStep: true,
    })
    nested.onData((d) => this.data.fire(d))
    this.stepExited = new Promise<{ exitCode: number }>((resolve) => { nested.onExit((e) => resolve({ exitCode: e.exitCode })) })
    this.stepPty = nested
    this.stepRunning = true
  }

  /** The start once the step ended: a step that never ran ends the tab with its exit (its own start said why on the tab); one that ran and did not end with status 0 makes the container's start refuse (RemoteDriver.stepFailure). */
  private async afterStep(step: RemoteHelperPty, abandoned: () => boolean): Promise<HeldStart> {
    const end = await this.stepExited!
    this.stepRunning = false
    // Closed, or ended, while the step ran: nothing of the container is read.
    if (this.early.killed) throw new NothingStartedError('the tab was closed while it started')
    if (!step.everRan) {
      // Said by the app itself: the step's own start says why, and only on the tab.
      this.o.log(`[remote-helper] ${this.o.appPtyId}: its post-connect command did not run on the machine; the tab ends with that start's exit status ${end.exitCode}`)
      throw new StepNotRun(end.exitCode)
    }
    this.o.log(stepEndLine(this.o.appPtyId, end.exitCode))
    if (end.exitCode !== 0) this.driver.stepFailure = { code: end.exitCode }
    return this.driver.prepare(this.sid, this.o.appPtyId, abandoned)
  }

  /** The holder was found: the HelperPty that shows it is made. */
  private started(held: HeldStart): void {
    this.held = held
    // Closed while it started: with End asked, end() ends the holder itself,
    // whatever its kind, so no terminal is made for it; else a kept session
    // stays as it was, and a holder this start made (no program in it yet)
    // is ended through its HelperPty.
    if (this.early.killed && (this.driver.endAsked || held.attach)) { this.finishEarly(0); return }
    this.driver.setPrepared({ record: held.record })
    this.make(held.attach ? held.record : undefined)
  }

  /** Tells the app how the start stands for the header's dot (onNothing), when that changed. */
  private reported: 'unreached' | 'refused' | null = null
  private reading(how: 'unreached' | 'refused' | null): void {
    if (how === this.reported) return
    this.reported = how
    try { this.o.onNothing?.(how) } catch { /* the app's own */ }
  }

  private startFailed(err: Error): void {
    // Closed while it started: nothing to show (End asked meanwhile answers
    // this error: end()).
    if (this.early.killed) { this.finishEarly(0); return }
    // The dot (2.1.3-beta.42): a start that ended with nothing started is never green. Not reached: red; answered and refused, or the
    // app's own refusal: a ring. A tab that stopped waiting (closed, ended, restarted) says nothing: it is leaving.
    if (!(err instanceof NothingStartedError && !err.answered)) this.reading(err instanceof StartFailure ? startedNothingAs(err.reach) : 'refused')
    // 2.1.3-beta.39 (lane CPC39): the step on the machine never started; its own tab text said why, and the tab ends with its exit.
    // No terminal of this tab is made, so nothing else would close a retry still open for it (a Restart while the machine is
    // down): it says gaveup, with a number of its own, as a terminal that starts nothing does (helper-pty.ts fallBack).
    if (err instanceof StepNotRun) { sayRetryGaveUp(this.o.appPtyId); this.finishEarly(err.exitCode); return }
    this.driver.setPrepared({ error: err })
    this.make(undefined)
  }

  private make(adopt: HolderRecord | undefined): void {
    // Its provider (the launch plan's) decides a queued lone Enter's wait (2.1.3-beta.19 section 6.2).
    // The launch its start chose (2.1.3-beta.20 section 3.1.7: on its account's folder, or on the machine's own sign-in).
    const inner = new HelperPty({ sid: this.sid, label: this.o.appPtyId, spec: this.driver.spec, driver: this.driver, redraw: 'nudge', ...(adopt ? { adopt } : {}), ...(this.o.plan ? { provider: this.o.plan.provider } : {}), ...(this.o.asStep ? { exitWithoutCode: NO_EXIT_CODE } : {}) })
    this.inner = inner
    inner.onData((d) => this.data.fire(d))
    inner.onExit((e) => {
      // A link that stayed down past every try: a kept session is let go of,
      // never ended (the Reconnect attaches again), and the tab says so. One
      // whose attach again found no holder is over on the machine: the tab
      // says that instead (its Restart starts a new session on the conversation). A machine removed while the tab waited for it: that, alone.
      if (e.exitCode === LOST_EXIT_CODE) {
        this.driver.keptLost = true
        // 2.1.3-beta.42: where a kept tab that was let go of stands for the window: its session over there, or another connection's.
        if (this.untilEnded && !this.driver.endAsked) this.driver.stand(this.driver.keptGone ? 'ended' : inner.tookOver ? 'taken' : null)
        if (this.untilEnded && !this.driver.endAsked) {
          // 2.1.3-beta.42 (REACH41 PR 3): a tab let go of with its session running on (another connection took it, or ssh stopped on its own
          // account) writes no sentence of its own at its exit any more: its words are the toast's and the status line's (Disconnected,
          // Needs Check), which main's view and the door say once and in one place.
          const text = this.driver.machineRemoved
            ? `\r\n[${this.o.machine.host} was removed while this tab waited for it.]\r\n`
            : this.driver.keptGone
            ? `\r\n[This tab's session on ${this.o.machine.host} is over: no session helper holds it there any more (it ended there, or the machine restarted). Restart starts a new session and resumes the conversation.]\r\n`
            : null
          if (text !== null) this.data.fire(text)
        }
      } else if (this.driver.waitsOnOwner && !this.driver.closed && !this.driver.endAsked && this.driver.wasAttached) {
        // 2.1.3-beta.42: a kept tab that showed its session saw its program exit while linked: the session is over there, and the tab
        // showed it, as a tab on this computer shows the same exit. So the window is told nothing more of it (no Ended notice, no
        // ring: `exited` is main's alone), the press answers ended, and nothing is held or launched (Restart is the tab's own control).
        this.driver.stand('exited')
      }
      this.exited = true
      this.exit.fire(e)
    })
    void inner.ended.then(() => this.resolveEnded())
    const { input, size, killed } = this.early
    this.early = { input: [], bytes: 0, killed: false }
    if (size) inner.resize(size.cols, size.rows)
    for (const d of input) this.write(d)
    if (killed) this.kill()
  }

  private finishEarly(exitCode: number): void {
    if (this.exited) return
    this.exited = true
    this.exit.fire({ exitCode })
    this.resolveEnded()
  }

  /** The anchored hold's exec ended before the tab: on its
   *  machine the holder ends with it (or the next login's end would end it),
   *  so the session is ended now, and the tab says so, not a link that might
   *  come back. Its Restart starts it again (a CLI tab's carries on its
   *  conversation: index.ts). */
  private anchorLost(why: string): void {
    if (this.exited || this.driver.closed) return
    this.data.fire(`\r\n[This tab's session on ${this.o.machine.host} has ended: the connection that held it there was lost (${why}), and on that machine a session lasts only as long as that connection. Restart starts it again.]\r\n`)
    this.driver.closed = true
    if (this.inner) this.inner.kill()
    else this.early.killed = true
  }

  get cols(): number { return this.inner?.cols ?? this.early.size?.cols ?? this.o.spec.cols }
  get rows(): number { return this.inner?.rows ?? this.early.size?.rows ?? this.o.spec.rows }
  get process(): string { return 'ssh' }
  get handleFlowControl(): boolean { return false }
  set handleFlowControl(_v: boolean) { /* not used */ }
  get onData(): IEvent<string> { return this.data.event }
  get onExit(): IEvent<{ exitCode: number; signal?: number }> { return this.exit.event }
  /** Fires once, at the tab's first attach to its holder: the CLI runs there
   *  (the helper's own "it runs" signal; a usual SSH tab's is its
   *  claude-running latch), launched by this start or kept there and attached to. */
  get onRunning(): IEvent<void> { return this.running.event }
  /** True when this start had to wait for its machine before it attached (2.1.3-beta.42, #825). */
  get waited(): boolean { return this.didWait }
  /** The bridge exec's ssh process now, when there is one. */
  get linkPid(): number | undefined { return this.driver.linkPid }
  /** The anchored hold's exec's ssh process, while it is open. */
  get anchorPid(): number | undefined { return this.driver.anchorPid }
  /** The options of the launch the start made (RemoteDriver.launchOptions). */
  get launchOptions(): RemoteLaunchPlan['options'] | undefined { return this.driver.launchOptions }
  /** Settles once the session is over, or let go of. */
  get ended(): Promise<void> { return this.endedP }
  get throughHelper(): boolean { return this.inner?.throughHelper ?? true }
  /** The holder runs until it is ended (an SSH Persistent tab's, or one this
   *  tab attached to): closing the tab lets go of it. */
  get untilEnded(): boolean { return (this.o.kind ?? 'away') === 'until-ended' || this.held?.attach === true }
  /** The start attached to a session kept for this tab (nothing launched). */
  get attachedToKept(): boolean { return this.held?.attach === true }
  /** The tab showed its session at least once. */
  get everShown(): boolean { return this.driver.wasAttached }
  /** Its session stood at the holder: shown, or its program ran and was over before the link said attached (a very short step). */
  get everRan(): boolean { return this.driver.wasAttached || this.driver.holderTookAttach }
  /** This start's link dropped at least once (a kept tab's wait on the owner, or any tab's own attach again). */
  get linkDropped(): boolean { return this.driver.linkDropped || this.inner?.everLostLink === true }
  /** The tab is attached to its session now (the press says linked). */
  get linkUp(): boolean { return this.inner?.isAttached === true }
  /** Another connection took this tab's session: it is theirs now, and a press attaches it to the same holder again. */
  get tookOver(): boolean { return this.inner?.tookOver === true }
  /** Where this tab's machine is (its host's device id, a container tab's included). */
  get hostDid(): string { return this.driver.machineId }
  /** The press on a tab another connection took: it attaches to the same holder again, in place (true when it started). */
  retake(): boolean { return this.inner?.retakeByHand() === 'started' }
  /** The press on an attached tab: its connection is closed and made again to the same holder (true when it started). */
  linkAgain(): boolean { return this.inner?.linkAgain() === true }
  /** 2.1.3-beta.21 (plan block 5.1): the tab's holder takes its pictures, as the app's paste route takes it: it offers
   *  `picture` (lane MACP41: the same on every system) or, kept from before, `clipboard` or `wayland`. */
  get pasteStandIn(): boolean { return this.driver.pictureReady }
  /** Lane MACP41 (stage 6): the tab's CLI reads the clipboard itself (Codex) through a socket its holder, kept from
   *  before, made for it, which serves a PNG only; no JPEG is sent there. */
  get pasteByPngOnly(): boolean { return this.driver.pngOnly }
  /** The holder is from before the update and takes no picture: a new start of the tab gives it one. */
  get pasteOldHolder(): boolean { return this.driver.pictureWhy === 'old-holder' }
  /** Why image paste is not available in this tab (the paste hint's line), when its holder takes no picture; undefined
   *  otherwise. */
  get pasteNotAvailable(): string | undefined {
    // Lane MACP41: by what the holder offers (an old one: start the tab again), never by the system it runs on.
    const why = this.driver.pictureReady ? undefined : this.driver.pictureWhy
    return why === undefined ? undefined : `Image paste is not available in this tab: ${why === 'no-ask' ? PICTURE_NO_ASK : PICTURE_OLD_HOLDER}.`
  }
  /** 2.1.3-beta.21 (ADR-032 row 14): the key for the CLI's image paste this
   *  start's launch gave, from the host's own keybindings file; undefined
   *  before the start read it, and for a launch that takes no image paste. */
  get imagePasteKey(): PasteKey | undefined { return this.driver.imagePasteKey }
  get startedVersion(): string | null | undefined { return this.driver.startedVersion }
  /** 2.1.3-beta.21 (ADR-032): the holder's screen read, on the tab's own
   *  connection now, for the paste's placeholder: only while it is attached
   *  through a connection that acked `screen` and `title` (a CLI that reads
   *  pictures through the stand-in), else undefined (HelperPty screenRead). */
  get screenRead(): (() => Promise<ScreenRows>) | undefined { return this.inner?.screenRead }

  /** 2.1.3-beta.44: the reads of the session's conversation files, on the tab's connection now (HelperPty conversationFiles). */
  get conversationFiles(): ConversationFiles | undefined { return this.inner?.conversationFiles }

  /** The next picture's number (its name's `<n>`): from the clock in seconds,
   *  so a new run of the app on a session kept there does not take the name
   *  of the picture there now (a name already in `paste/` is refused), then
   *  one more each time, within the 9 digits a name takes. */
  private nextPicture = 1 + (Math.floor(Date.now() / 1000) % 900_000_000)

  /**
   * 2.1.3-beta.21 (ADR-032; docs/remote/helper-protocol.md section 15,
   * capability `paste`): a picture from this computer into this tab's session
   * folder on its machine (`paste/`), by `file.put` on the tab's own
   * connection, for the CLI's own clipboard paste there. `kind` is its
   * format, which its name says (`paste-<n>.png` or `.jpg`). Resolves with
   * the name it took and its SHA-256; nothing is typed, and no path comes
   * back to be typed (the CLI's own paste key is the caller's next step).
   * Rejects (a HolderError with the protocol's code) before the tab reached
   * its holder or while it is not attached (`not-connected`), on a holder
   * from before 2.1.3-beta.21 that offers no `paste` (`unknown-type`), and
   * with the holder's own refusal.
   */
  async putPicture(bytes: Buffer, kind: 'png' | 'jpg'): Promise<{ name: string; sha256: string; press: PictureKey }> {
    const inner = this.inner
    if (!inner) throw new HolderError('not-connected', 'the tab has not reached its holder yet')
    const n = this.nextPicture
    this.nextPicture = n >= 999_999_999 ? 1 : n + 1
    const name = `paste-${n}.${kind}`
    this.driver.pictureSent()
    const { sha256, press } = await inner.putFile(name, bytes)
    return { name, sha256, press }
  }

  write(data: string | Buffer): void {
    if (this.inner) { this.inner.write(data); return }
    // 2.1.3-beta.39 (lane CPC39): while the container config's command runs on the machine, what is typed is the step's.
    if (this.stepRunning && this.stepPty) { this.stepPty.write(data); return }
    const n = typeof data === 'string' ? Buffer.byteLength(data) : data.length
    if (this.early.bytes + n > EARLY_INPUT_MAX) return
    this.early.input.push(data)
    this.early.bytes += n
  }

  resize(cols: number, rows: number): void {
    if (this.inner) this.inner.resize(cols, rows)
    else {
      this.early.size = { cols, rows }
      if (this.stepRunning) this.stepPty?.resize(cols, rows)
    }
  }
  clear(): void { this.inner?.clear() }
  pause(): void { this.inner?.pause() }
  resume(): void { this.inner?.resume() }

  /** The CLI this tab runs on its machine, by its name, when
   *  it runs one there (a launch of its provider's that is not a sign-in);
   *  null for a plain terminal (a login shell) and a sign-in tab. */
  get program(): string | null {
    if (!this.o.plan || this.o.account?.signIn === true) return null
    return this.o.plan.name ?? 'Claude Code'
  }

  /** 2.1.3-beta.34 (Restart session v2, D4): the provider whose CLI this tab
   *  runs on its machine, when `program` names one; null otherwise. */
  get programProvider(): ProviderId | null {
    if (!this.o.plan || this.o.account?.signIn === true) return null
    return this.o.plan.provider
  }

  /** This start follows a Restart of the tab's CLI on its
   *  machine (replaceKept): it never attaches to a session kept for the tab. */
  get replacesKept(): boolean { return this.o.replaceKept === true }

  /** Set by endAtRestart; the next kill ends the session. */
  private endOnKill = false

  /**
   * Restart Claude Code, or Codex, on its machine: the tab's
   * next kill (its Restart's) ends its session there, whatever its kind, as
   * End does (term.end, then its folder), instead of letting go of one kept
   * until it is ended, so the CLI that ran there is ended and the tab's next
   * start launches it again (on its conversation: index.ts). Writes owed to
   * the session (a canvas note's Enter) are not waited for: the session
   * ends. Only for a tab that runs a CLI (`program`), whose terminal attached
   * to it at least once, and that is not being ended or closed already
   * (`closed`: End and every kill set it, so it covers End asked too);
   * false otherwise, and nothing changes.
   */
  endAtRestart(): boolean {
    if (this.program === null || !this.inner || !this.driver.wasAttached || this.exited || this.driver.closed) return false
    this.endOnKill = true
    return true
  }

  /**
   * 2.1.3-beta.42 (PARI42 PR 4, D5): the action's take-back: the Restart did not go (the tab's own refusal came after main's ok),
   * so the next kill lets go of an until-ended session as a plain Restart's does, and Reconnect finds it kept. False after a kill.
   */
  keepAtRestart(): boolean {
    if (this.driver.closed) return false
    this.endOnKill = false
    return true
  }

  /** 2.1.3-beta.42 (PARI42 PR 8): the copy of the limits the tab's machine (or the container it runs in) keeps, asked at once on
   *  the tab's connection (a sign-in inside a container tab, sign-in-notice.ts); null where nothing can ask. */
  askLimitsNow(): Promise<HelperLimitsReport | null> {
    return this.driver.askLimitsNow()
  }

  /** A close, a Restart, a quit or an update. A holder that runs until it is
   *  ended is let go of (no term.end); any other ends its session.
   *  After endAtRestart, it is ended whatever its kind. */
  kill(signal?: string): void {
    // End asked, so nothing lets go of it and its end may go
    // over the tab's own connection (RemoteDriver keepsRunning).
    if (this.endOnKill) this.driver.endAsked = true
    this.driver.closed = true
    const inner = this.inner
    if (!inner) {
      this.early.killed = true
      // 2.1.3-beta.39 (lane CPC39): the container config's command, still running on the machine, ends with the tab.
      if (this.stepRunning) this.stepPty?.kill(signal)
      return
    }
    if (this.letGo === 'waiting') return
    // 2.1.3-beta.25: a tab kept until it is ended lets go
    // of its holder only once what is owed to its session went (a canvas
    // note's Enter after its line), at most OWED_WRITE_WAIT_MS; its exit,
    // and the tab's next start, wait for it. Only while its link is up and
    // its program runs (isAttached): else nothing owed can reach the holder,
    // so it lets go at once and each owed write answers false.
    if (this.letGo === 'open' && this.owed.size > 0 && this.untilEnded && !this.driver.endAsked && inner.isAttached) {
      this.letGo = 'waiting'
      this.o.log(`[remote-helper] ${this.sid}: ${this.owed.size === 1 ? 'a write owed to its session (a canvas note\'s Enter) goes' : `${this.owed.size} writes owed to its session (canvas notes' Enters) go`} before it is let go of`)
      let timer: ReturnType<typeof setTimeout> | undefined
      const capped = this.o.sleep ? this.o.sleep(OWED_WRITE_WAIT_MS) : new Promise<void>((r) => { timer = setTimeout(r, OWED_WRITE_WAIT_MS) })
      const waited = Promise.race([Promise.allSettled([...this.owed]).then(() => undefined), capped]).then(() => { if (timer) clearTimeout(timer) })
      waitBeforeNextStart(this.sid, waited)
      void waited.then(() => this.killNow(inner, signal))
      return
    }
    this.killNow(inner, signal)
  }

  private killNow(inner: HelperPty, signal?: string): void {
    this.letGo = 'done'
    if (this.untilEnded && !this.driver.endAsked && inner.release()) {
      this.o.log(`[remote-helper] ${this.sid}: let go of; its session runs on until it is ended`)
      try { this.o.signals?.letGo?.(this.o.appPtyId) } catch { /* the app's own */ }
    }
    inner.kill(signal)
  }

  /** 2.1.3-beta.25: 'open' until the tab is closed,
   *  restarted or quit; 'waiting' while a tab kept until it is ended waits
   *  for the writes owed to its session before it lets go of its holder;
   *  'done' from then on (and after End). */
  private letGo: 'open' | 'waiting' | 'done' = 'open'
  /** The writes owed to the session now (owedWrite), each settling with whether it went. */
  private readonly owed = new Set<Promise<boolean>>()
  /** True while the tab, closed, restarted or quit, waits for the writes owed to its session before it lets go of its holder. */
  get lettingGo(): boolean { return this.letGo === 'waiting' }

  /**
   * 2.1.3-beta.25: `data` owed to the session once
   * `after` settles (a canvas note's Enter, its own write once its line has
   * gone: the Claude package's run screen, through the session input
   * module's owedWrite). While the tab is open it goes through `port` (the
   * app's write port, which answers whether this is still the session's
   * run). When the tab is closed, restarted or the app quits meanwhile, a
   * tab kept until it is ended lets go of its holder only once it went, so
   * the line it follows is not left typed and unsent at the session's
   * prompt there; it goes into the holder itself then. Resolves true when it
   * was written; false when the tab was killed before it was owed, the
   * session ended with the tab (a tab with the away clock, or End), or the
   * tab's link was down or its program had exited when it came due after
   * the close (nothing reaches the holder then).
   */
  owedWrite(data: string, after: Promise<void>, port: () => boolean): Promise<boolean> {
    if (this.letGo !== 'open') return Promise.resolve(false)
    const write = after.then(() => {
      if (this.letGo === 'open') return port()
      // A link that dropped, or a program that exited, meanwhile: HelperPty
      // would queue the bytes, and its release drops that queue, or drop them
      // at once. So it answers false, and the canvas is told the note was not
      // sent.
      if (this.letGo !== 'waiting' || !this.inner || !this.inner.isAttached) return false
      // The tab's own write, into its HelperPty: the let-go waits, so the
      // holder is not let go of yet.
      this.write(data)
      return true
    }, () => false)
    this.owed.add(write)
    void write.finally(() => this.owed.delete(write))
    return write
  }

  /**
   * End (2.1.3-beta.19 section 1.2): the session is ended, whatever its kind,
   * by term.end over a link of its own, then its folder goes; the terminal
   * is let go of first, so nothing else is sent to the holder. Answers what
   * the end did. Asked while the start still finds its holder, it waits for
   * that start: the holder it found is ended here; a start that failed ended
   * nothing, and the answer says why (a session kept there runs on).
   */
  async end(): Promise<{ ok: true } | { ok: false; why: string }> {
    this.driver.endAsked = true
    this.driver.closed = true
    // Nothing owed is written once End was asked: the session ends.
    this.letGo = 'done'
    // 2.1.3-beta.39 (lane CPC39): End asked while the container config's command runs on the machine ends that step's session; nothing of the container was started.
    if (this.stepRunning && this.stepPty && !this.inner) {
      this.early.killed = true
      return this.stepPty.end()
    }
    const inner = this.inner
    const record = inner?.heldRecord ?? this.held?.record
    if (inner) {
      inner.release()
      inner.kill()
    } else {
      this.early.killed = true
    }
    if (record) return this.driver.endKept(record)
    const found = await this.preparing
    if (found instanceof Error) return { ok: false, why: found.message }
    return this.driver.endKept(found.record)
  }
}

/** 2.1.3-beta.42 (PARI42 PR 4, D5): whether a remote tab's helper session (`sid`, remoteSessionId of its tab) is still ending (End asked,
 *  or a kill waiting for a write owed to it): such a tab is no tab to restart (index.ts restartRemoteProgram). */
export function remoteSessionEnding(sid: string): boolean {
  return endings.has(sid)
}

/** beta.34 S2.1.2: whether a remote tab's helper
 *  session (`sid`, remoteSessionId of its tab) is still ending (`endings`),
 *  for the teardown ledger only (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function remoteEndingForTest(sid: string): boolean {
  return remoteSessionEnding(sid)
}
