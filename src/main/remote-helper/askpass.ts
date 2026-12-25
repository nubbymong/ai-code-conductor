/**
 * Sign-in through the app's askpass for the session helper's ssh
 * (2.1.3-beta.26; ADR-030 probe P2;
 * docs/remote/helper-protocol.md section 3, as built in this preview).
 *
 * The ssh the remote module starts (an exec, a session's bridge) may be given
 * the app's askpass: `SSH_ASKPASS` names this computer's own session helper
 * program (its askpass mode, helper/src/askpass.rs), `SSH_ASKPASS_REQUIRE=
 * force`, and two variables of that one ssh: ASKPASS_ENDPOINT_ENV, this run's
 * askpass server (a named pipe on Windows; a socket in a private folder
 * elsewhere, for the CI check), and ASKPASS_TOKEN_ENV, random, that ssh's
 * own. No password or passphrase is ever in an argument, a variable or a
 * file: the askpass sends the token and ssh's prompt, and prints what this
 * server answers. Nothing here logs a password, a passphrase or a token.
 *
 * What it answers:
 *   - A config's saved password: only of the configs whose host, port and
 *     user are the target's (configs for one target that keep different
 *     passwords give none, and say so); only at ssh's own password prompt,
 *     `<user>@<host>'s password: `, with the target's user and its host (or
 *     the host name or host key alias its ssh configuration gives it, read
 *     with `ssh -G`); at most once per ssh; only on a host key already known
 *     (ssh-exec.ts: StrictHostKeyChecking=yes for such an ssh, a first
 *     connection's included); and not again for that machine and that
 *     password once the machine refused it (Permission denied after it was
 *     released), until the user presses Check or Add (retry), or the saved
 *     password changes: so automatic steps that run one after another (a
 *     reconnect, then the next) send a refused password once in all, not
 *     once each. ssh started at the same moment (several tabs re-attaching at
 *     start-up, the start-up list) can each send it once before the first
 *     refusal is known. While it is held back, every ssh to that machine
 *     signs in by key exactly as before (no askpass, BatchMode on), within
 *     an asking window or past it: nothing is asked for it, and no step
 *     reaches its password prompt.
 *   - What the user types: a key's passphrase, at
 *     ssh's own `Enter passphrase for key '<file>': `, and a password for a
 *     machine none of whose configs keeps one the app can use (none saved, or
 *     ones it cannot use, below), at the password prompt above.
 *     The app asks in a dialog (deps.ask: sign-in-dialog.ts and the
 *     renderer's RemoteSignInDialog) only for an ssh started while the user
 *     is at that machine: within ASKING_WINDOW_MS of pressing Add or Check
 *     (retry), or Remove or opening its tab (asking). Several ssh asking the
 *     same thing at once share one dialog. The answer is held in memory for
 *     what the user started on that machine: the rest of its asking window as
 *     it stood when they answered, so the next steps of an Add, a Check or a
 *     tab's start (each its own ssh) do not ask again; and for the rest of
 *     the run when they tick Keep. A
 *     held answer the machine refused is dropped at once. An automatic step
 *     (a reconnect, the start-up list, a restored tab) shows no dialog: it
 *     answers from what is held, or refuses, and its failure says that
 *     sign-in is needed (ASKPASS_TEXT.needed). Where no password answer can
 *     come to an ssh that is given no saved password (the user is not at that
 *     machine with a dialog to show, and no typed password is held for it),
 *     it also turns password sign-in off (SignInLease.noPassword,
 *     PasswordAuthentication=no), so it never reaches a password prompt it
 *     cannot answer: an askpass that fails there leaves ssh to send an empty
 *     password, a failed try the machine counts against the account. A
 *     password question the user cancels, or
 *     lets time out, ends that ssh before the askpass answers (SignInLease.
 *     setAbort), for the same reason: the askpass's own refusal would be sent
 *     as one empty password, a failed try the user's cancel must not make
 *     (the second recheck, F3). A passphrase question that is cancelled does
 *     not end it: a key that does not load sends nothing to the machine. A
 *     typed password on a machine's first connection (an Add) goes after
 *     ssh's accept-new, as a plain SSH tab's goes after its yes; the dialog
 *     says so. A saved password never does. 2.1.3-beta.32 (step L5.5): a
 *     password the user typed in the Add panel before ssh asked (give) is
 *     held exactly as such an answer is, for what they started there, and
 *     answers that prompt with no dialog; how the ssh the machine let in
 *     signed in, a password or none, is kept by target (signedInBy).
 *   - Nothing else: a host key question, a one-time code and a
 *     keyboard-interactive prompt are refused (ssh-exec.ts also asks ssh
 *     for key and password sign-in only); at most ASKPASS_PROMPTS_MAX
 *     prompts are read per ssh.
 *
 * Which ssh gets the askpass: one to a machine whose configs keep a password
 * the app can use now, one started while the user is at that machine (above),
 * and one to a machine whose sign-in needed the user this run or for which an
 * answer is held; never one to a machine whose saved password it refused and
 * holds back (above), nor, when the app has a problem of its own (below), one
 * to any machine. Every other ssh signs in by key exactly as before
 * (BatchMode, accept-new on a first connection), and so does one to a machine
 * its ssh configuration reaches through a jump host or a proxy command, or
 * whose configuration `ssh -G` did not read (deps.jump; protocol section 3).
 * A machine's first connection
 * from a config that keeps no password (an Add from a key config) never takes
 * a saved password, whatever another config of that machine keeps. Where a
 * saved password cannot be used now (no askpass program, on Windows one in a
 * folder whose name has a letter outside ASCII and no short name nor owner-only
 * copy, a Windows ssh older than 8.4: the app's own problem, which asks nothing of the user either; configs that
 * keep different passwords, one that does not read or is too long: that
 * machine's problem), no saved password goes to that ssh and the reason is the
 * note a Permission denied shows (SignInAnswer `keyOnly`); with the app's own
 * problem, a machine whose configs keep no password gets a note too, which says
 * the app cannot ask for a passphrase or a password here (ASKPASS_TEXT.
 * cannotAsk; the recheck at the lane merge, F2). Where the machine's
 * problem is the only one, an ssh started while the user is at that machine
 * still gets the user's own dialogs, a key's passphrase and a password typed
 * for it, exactly as for a machine that keeps none (the second recheck, F1: a
 * passphrase asked for in an Add is not refused at its next step); one the
 * user did not start signs in by key exactly as before. The route starts
 * nothing for a tab whose own config keeps such a password, and says why
 * (problem with a target).
 *
 * The askpass program is this computer's session helper. Probe P2: the
 * Windows ssh client never starts an askpass in a folder whose name has a
 * letter outside ASCII, so such a path is given by its short (8.3) name,
 * looked up once (deps.shortPath, windowsShortPath); a folder with no ASCII
 * short name is given by an owner-only copy of the program in a folder of
 * plain ASCII (2.1.3-beta.39, deps.copyProgram, askpass-copy.ts), checked
 * against its SHA-256 before each lease; where there is none either, password
 * sign-in is off, and says why. That is the Windows ssh client's limit alone:
 * on macOS and Linux the program is given to ssh as it is, whatever letters
 * its folder's name has (2.1.3-beta.30; deps.needsAsciiProgram).
 *
 * An ssh older than 8.4 ignores SSH_ASKPASS_REQUIRE. It runs its askpass
 * program only when no terminal is attached to it and DISPLAY is set (its
 * older rule: scripts/ci/askpass-older-ssh-probe.sh holds it on OpenSSH 8.2).
 * So off Windows the lease of such an ssh adds DISPLAY and says it needs no
 * terminal (SignInLease.noTerminal): the app then starts that ssh detached,
 * with a session of its own (ssh-exec.ts signInSpawnOptions). On Windows the
 * rule is not used (2.1.3-beta.39, deps.olderRule): a Windows ssh older than
 * 8.4 was not probed, neither with DISPLAY set nor with no console at all,
 * which is what a detached start gives it there (DETACHED_PROCESS, and with
 * piped output the hazard main-spawn-console-audit.test.ts names). Probe P2
 * does not say it either: P2 ran a 9.5 ssh, with a hidden console, no DISPLAY
 * and no SSH_ASKPASS_REQUIRE, and that ssh waited on the console. So there the
 * ssh's version stays the app's problem: the tab says Update ssh, and Check
 * reads the ssh again (the app runs the first ssh.exe PATH names). A probe of
 * a Windows ssh older than 8.4 turns the rule on there in one place
 * (deps.olderRule); until one holds it, it stays off.
 *
 * This file imports nothing of Electron.
 */
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import type { SshTarget } from './ssh-exec'
import { sshUserFileFor, userNeedsFile, type SshUserFile } from './ssh-user-file'
import { REMOTE_SIGN_IN_WAIT_MS, signInAnswerProblem, type RemoteSignInQuestion, type RemoteSignInReply } from '../../shared/remote-sign-in'
import type { SignInMissed } from '../../shared/machine-reach'

/** The variable that carries one ssh's token (askpass.rs TOKEN_ENV). */
export const ASKPASS_TOKEN_ENV = 'AICC_ASKPASS_TOKEN'
/** The variable that names this run's askpass server (askpass.rs ENDPOINT_ENV). */
export const ASKPASS_ENDPOINT_ENV = 'AICC_ASKPASS_ENDPOINT'
/** The first OpenSSH whose SSH_ASKPASS_REQUIRE makes it ask the askpass with
 *  no terminal (8.4); an older one runs its askpass only by its older rule
 *  (ASKPASS_DISPLAY), which is used off Windows alone. */
export const ASKPASS_MIN_SSH: readonly [number, number] = [8, 4]
/** 2.1.3-beta.39 (lane LEG39, PR 5): the DISPLAY an ssh older than 8.4 is given
 *  for its askpass (it runs one only when DISPLAY is set and no terminal is
 *  attached). Not a display: no X11 is ever asked for (ssh is started with -x),
 *  and it is no secret. */
export const ASKPASS_DISPLAY = 'aicc-askpass:0'
/** The most prompts one ssh's askpass is read for. */
export const ASKPASS_PROMPTS_MAX = 4
/** The longest saved password released, in bytes (askpass.rs ANSWER_MAX). */
export const ASKPASS_PASSWORD_MAX = 1024
/** How long after the user pressed Add, Check or Remove, or opened a tab, an
 *  ssh to that machine may ask them for a passphrase or a password. */
export const ASKING_WINDOW_MS = 3 * 60_000
/** The longest path the askpass server's socket may have off Windows, in
 *  bytes of UTF-8. The askpass takes only an endpoint shorter than 100 bytes
 *  (helper/src/askpass.rs valid_endpoint), which is inside a Unix socket's
 *  own limit too: its path and a NUL must fit sun_path, 104 bytes on macOS
 *  and 108 on Linux. Past that a server cannot listen (PR #770's macOS CI:
 *  listen EINVAL on a 108-byte path); from 100 bytes up to it, it listens but
 *  the askpass refuses the endpoint and answers nothing. */
export const ASKPASS_SOCKET_MAX = 99
/** The askpass server's socket off Windows, in its private folder (askpass.rs SOCKET_NAME). */
const SOCKET_NAME = 'askpass.sock'
/** That folder's name, before the six characters of plain ASCII mkdtemp adds. */
const SOCKET_DIR_PREFIX = 'aicc-askpass-'
/** Where that folder is made when the temporary folder would give its socket a
 *  longer path than ASKPASS_SOCKET_MAX (macOS's is a long /var/folders/...
 *  path, and TMPDIR may name any folder), or is not a full path: short on
 *  macOS and Linux (its socket's path is 37 bytes), and sticky there, so no
 *  other user can move or remove a folder made in it. */
const SHORT_TMPDIR = '/tmp'
/** The longest line the server reads: the askpass's request is far shorter. */
const LINE_MAX = 8 * 1024
/** A connection that sends no full line in this time is closed. */
const LINE_WAIT_MS = 10_000
/** How long `ssh -G` has to print a target's names. */
const NAMES_WAIT_MS = 5_000
/** How long the short-name lookup of the askpass program has. */
const SHORT_PATH_WAIT_MS = 5_000
/** 2.1.3-beta.39 (lane LEG39, PR 5, fix round): how long after an owner-only copy of the program failed to be made the next ask tries it again
 *  (a press of Check or Add tries it at once). One try runs at a time. */
export const ASKPASS_COPY_RETRY_MS = 30_000

/** What the configs of one target keep: a password, none (key sign-in), or a
 *  reason none is released. */
export type SavedPassword = { password: string } | { none: true } | { problem: string }

/** One ssh's askpass: its variables, and its end. */
export interface SignInLease {
  /** The variables to add to that ssh's environment. */
  env: Record<string, string>
  /** A first connection's ssh that gives no saved password: ssh keeps its
   *  accept-new (ssh-exec.ts execArgv). */
  acceptNew?: boolean
  /** It gives no saved password, only what the user types or holds (a key's
   *  passphrase, a typed password): ssh keeps the user's own sign-in methods
   *  and turns off only keyboard-interactive (ssh-exec.ts execArgv). */
  userOnly?: boolean
  /** With userOnly: no password answer can come to that ssh (the user is not at
   *  that machine with a dialog to show, and no typed password is held for it),
   *  so it turns password sign-in off (ssh-exec.ts execArgv) and never reaches
   *  a prompt it cannot answer. */
  noPassword?: boolean
  /** 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 that runs its
   *  askpass by its older rule (DISPLAY is in `env`): it must be started with
   *  no controlling terminal, so ssh-exec.ts signInSpawnOptions starts it
   *  detached. */
  noTerminal?: true
  /** The askpass is waiting on the user now (a dialog): the exec's own timer
   *  waits too (ssh-exec.ts). */
  waiting?(): boolean
  /** ssh-exec gives it, once that ssh is started, a function that ends that
   *  ssh. A password question the user cancels (or lets time out) calls it
   *  before the askpass answers: ssh is blocked on that answer, and given none
   *  it sends an empty password, a failed try the machine counts against the
   *  account. Its end then says the
   *  sign-in was cancelled (ASKPASS_TEXT.cancelled). */
  setAbort?(abort: () => void): void
  /** That ssh ended: what it ended with. Answers the words its failure
   *  should say when the sign-in was the cause (null: ssh's own). */
  end(r: { code: number | null; stderr: string }): string | null
  /** After `end`: what the sign-in that failed was not given, or sent (SignInMissed); undefined where neither. */
  missed?(): SignInMissed | undefined
}

/** A lease; key sign-in exactly as before, with the note a Permission denied
 *  shows (`keyOnly`: why a saved password was not given to that ssh); or
 *  null (key sign-in as before). */
export type SignInAnswer = SignInLease | { keyOnly: string; missed?: SignInMissed } | null

/** What one ssh is for (ssh-exec.ts runScript's options). */
export interface LeaseOptions {
  /** The machine's first connection (Add). */
  firstConnection?: boolean
  /** With firstConnection: the config the Add is from keeps a password
   *  itself. Otherwise that first connection gives no saved password. */
  ownPassword?: boolean
}

/** What the remote module's ssh runner asks (ssh-exec.ts SshRunner.signIn). */
export interface SshSignIn {
  /** Why no password sign-in runs from this app now, or null; synchronous,
   *  for the route (route.ts) and the Add list. With a target, also why its
   *  configs' saved password cannot be used (different passwords, one that
   *  does not read or is too long). An ssh version not read yet is not counted. */
  problem(target?: SshTarget): string | null
  /** 2.1.3-beta.39 (lane LEG39, PR 5): the app's own problem (problem() with no
   *  target) is this computer's ssh being too old for the askpass here, not the
   *  program or its folder: the route says Update ssh, with Check. */
  sshTooOld?(): boolean
  /** 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 signs in here by the older askpass rule (macOS and Linux), so such a version is
   *  no problem and the runner keeps it like any other (ssh-exec.ts keptSshVersion). */
  olderRule?(): boolean
  /** 2.1.3-beta.39 (lane LEG39, PR 5): the local ssh's version as last read, for problem() before the next lease; null (not read) changes nothing. */
  noteVersion?(version: [number, number] | null): void
  /** For one ssh to `target`, with the local ssh's version. */
  lease(target: SshTarget, version: [number, number] | null, o?: LeaseOptions): Promise<SignInAnswer>
  /** The user pressed Check or Add for `target`: a password it refused may be
   *  tried again, and its ssh may ask the user (asking). From 2.1.3-beta.32
   *  (step L5.5) it also forgets how the last ssh to it signed in
   *  (signedInBy), so what Connect reads is its own look's. */
  retry(target: SshTarget): void
  /** The user opened a tab on `target`, or pressed Remove (machines.ts): for
   *  ASKING_WINDOW_MS its ssh may ask them for a passphrase or a password (not
   *  while a saved password it refused is held back, which clears only on
   *  retry or a new password: that machine's ssh signs in by key and asks
   *  nothing; nor where the app has a problem of its own, problem()). A saved
   *  password the app cannot use (different ones, one unreadable, one too
   *  long) holds nothing back: the user's own dialogs still open (the second
   *  recheck, F1). */
  asking?(target: SshTarget): void
  /** 2.1.3-beta.32 (plan D41): the password the user typed for
   *  `target` and the machine did not refuse, while it is held (for the run,
   *  or to the end of what they started there); else null. Connect reads it
   *  once its look signed in, so Add can keep it under the machine's id. */
  typed?(target: SshTarget): string | null
  /** 2.1.3-beta.32 (step L5.5): a password the user typed for
   *  `target` in the Add panel, before ssh asked (Connect). It opens an
   *  asking window there (the user is at that machine) and is held for what
   *  they started there to the end of that window, exactly as an answer to
   *  ssh's own question is: ssh's password prompt takes it and no question
   *  comes up; one the machine refuses is dropped at once. On a first
   *  connection it goes after ssh's accept-new, as one typed in the question
   *  does. False, and nothing held, where it breaks signInAnswerProblem. */
  give?(target: SshTarget, password: string): boolean
  /** 2.1.3-beta.32 (step L5.5): how the last ssh to `target` that the machine
   *  let in signed in this run: `password` where a password went to it (a
   *  saved config's, or one the user typed), `key` where none did; null where
   *  no ssh to it through the askpass has ended signed in. Connect records
   *  the sign-in that worked. */
  signedInBy?(target: SshTarget): 'key' | 'password' | null
  /** Stop the server (tests; the app's lasts its run). */
  close(): Promise<void>
}

export interface AskpassDeps {
  platform: NodeJS.Platform
  /** The askpass program: this computer's session helper (its installed file); null when there is none. */
  program: () => string | null
  /** The saved password for a target, read at each ssh (never kept past it). */
  password: (target: SshTarget) => SavedPassword
  /** `ssh -G`'s host name and host key alias for a target, lower-case; [] when not read. */
  names?: (target: SshTarget, version?: [number, number] | null) => Promise<string[]>
  /** Whether `ssh -G` gives a target a jump host or a proxy command (true),
   *  neither (false), or did not read (null): read by the same `ssh -G` as
   *  `names` (sshConfigReader). Such a target, and one not read, gets no
   *  askpass: key sign-in as before (protocol section 3). */
  jump?: (target: SshTarget, version?: [number, number] | null) => Promise<boolean | null>
  /** Ask the user (a dialog): their answer and whether to keep it for the
   *  run, or null (cancelled, closed, no window, or no answer in time). */
  ask?: (q: RemoteSignInQuestion) => Promise<RemoteSignInReply | null>
  /** A path's short (8.3) name, or null (windowsShortPath). */
  shortPath?: (file: string) => Promise<string | null>
  /** Whether the ssh client cannot start the askpass program from a folder
   *  whose name has a letter outside plain ASCII (probe P2): the Windows ssh
   *  client's limit, and no other's. Default: `platform === 'win32'`. Where it
   *  is false the program is given to ssh as it is. Tests set it to try the
   *  rule on a host that is not Windows, with that host's own endpoint kind. */
  needsAsciiProgram?: boolean
  /** 2.1.3-beta.39 (lane LEG39, PR 5): whether an ssh older than 8.4 runs the
   *  askpass by its older rule (the lease adds DISPLAY and says it needs no
   *  terminal). Default: `platform !== 'win32'`: held on OpenSSH 8.2 on Linux,
   *  and not probed on a Windows ssh (see the file's header). Tests set it to
   *  try either rule on any host. */
  olderRule?: boolean
  /** 2.1.3-beta.39 (lane LEG39, PR 5): an owner-only copy of the program in a
   *  folder of plain ASCII (askpass-copy.ts), asked for only where
   *  needsAsciiProgram holds and the short name was none; null: none could be
   *  made. Its `check` runs before each lease: false is a copy that does not
   *  match, which is not run. */
  copyProgram?: (program: string) => Promise<{ path: string; check: () => Promise<boolean> } | null>
  log: (message: string) => void
  /** Each ssh's end, for the tests and the log: whether its password was released and refused. */
  observe?: (e: { target: SshTarget; released: boolean; refusedPrompts: number; failed: boolean }) => void
  exists?: (file: string) => boolean
  /** The folder the server's private folder is made in off Windows
   *  (os.tmpdir()); /tmp instead where its socket's path would be too long
   *  or is not a full path (ASKPASS_SOCKET_MAX). */
  tmpdir?: () => string
  now?: () => number
  /** How long a connection has to send its line (tests). */
  lineWaitMs?: number
}

/** Why a password config starts nothing (No password sign-in), and cannot be
 *  added, where no password sign-in is plugged in (a run with no askpass
 *  server, or a test's runner; route.ts RouteInput.passwordSignIn absent). */
export const PASSWORD_SIGN_IN_ABSENT = 'this run of the app has no password sign-in for ssh'

/** Plain sentences, each after "it ..." or as a failure's reason. */
export const ASKPASS_TEXT = {
  noProgram: 'this build of the app has no session helper program on this computer to answer ssh\'s password prompt',
  /** Only ever given on Windows (probe P2): macOS and Linux have no such rule, so no one there reads these Windows words. */
  nonAscii: 'the app\'s folder has a letter outside plain ASCII in its name and Windows keeps no plain short name for it, and the Windows ssh client cannot start a program from such a folder to ask it for a password',
  /** Only ever given on Windows (2.1.3-beta.39): elsewhere an ssh older than 8.4 runs the askpass by its older rule. */
  oldSsh: (v: [number, number]) => `the ssh on this computer (OpenSSH ${v[0]}.${v[1]}) is older than 8.4, which a password sign-in through the session helper needs`,
  /** 2.1.3-beta.39 (lane LEG39, PR 5): the owner-only copy of the program no longer matches its SHA-256 and could not be made again. */
  copyChanged: 'the copy of the session helper program that answers ssh\'s password prompt no longer matches the one installed with the app, so it is not run',
  differ: 'two or more of its saved configs for that machine keep different passwords, so none is used; make them the same, or remove the wrong one',
  unreadable: 'its saved password could not be read on this computer (the credential store did not open it); save it again in the config',
  /** 2.1.3-beta.30 (lane L8 part 2, item E): its config says it keeps a
   *  password and this computer's credential store has none for it (a config
   *  copied or restored without its password, or one whose save did not
   *  finish): none saved, not unreadable. */
  notSaved: 'no password is saved for it on this computer; save one in the config',
  tooLong: 'its saved password is longer than 1024 bytes or holds a line break, which ssh\'s password prompt cannot take',
  refusedBefore: 'the machine refused that password at an earlier try this run, so the app does not send it again by itself; correct it in the config, or press Check on the Machines page to try it again',
  /** A Permission denied on an ssh that signed in by key because its machine's saved password could not be used. */
  notSent: (why: string) => `it did not take a key sign-in, and its config's saved password was not sent: ${why}`,
  /** A Permission denied on an ssh to a machine whose configs keep no
   *  password, where the app has a problem of its own (`why`: noProgram,
   *  nonAscii, oldSsh), so it asks for nothing, a press of Check included. */
  cannotAsk: (why: string) => `it did not take a key sign-in, and the app cannot ask for a key's passphrase or a password here: ${why} (sign in with a key that has no passphrase, or one ssh-agent holds)`,
  passwordRefused: 'it did not take the saved password of its config (correct it in the config, then press Check on the Machines page)',
  otherPrompt: 'it did not take a key sign-in, and asked for something the app does not answer (a one-time code, or a question other than ssh\'s own password or key passphrase prompt)',
  /** An automatic step's ssh asked for a passphrase or a password, which the app asks the user only for a step they started. */
  needed: 'sign-in needed: it asked for a key passphrase or a password, which the app asks you for only when you press Check on the Machines page or open a tab on that machine (tick Keep there, and later steps of this run use it)',
  cancelled: 'sign-in was cancelled: the passphrase or password it asked for was not given (no answer, or the dialog was closed)',
  typedRefused: 'it did not take the password typed for it (nothing of it is kept; press Check on the Machines page to type it again)',
  passphraseRefused: 'it did not take a key sign-in with the passphrase typed for it (a wrong passphrase, or a key the machine does not know; nothing of it is kept)',
  noEndpoint: (why: string) => `the app could not open its password sign-in for ssh (${why})`,
  /** A Permission denied on an ssh to a machine reached through a jump host: key sign-in as before. */
  viaJump: 'it did not take a key sign-in, and a machine your ssh configuration reaches through a jump host signs in by key as before, so no saved password was sent and nothing was asked (sign in to it with a key that has no passphrase, or one ssh-agent holds)',
  /** The same where this computer's ssh configuration for that machine could not be read. */
  configUnread: 'it did not take a key sign-in, and this computer\'s ssh configuration for that machine could not be read, so it signed in by key as before: no saved password was sent and nothing was asked (try again in a moment)',
} as const

/** The host a prompt is ssh's own password prompt for, lower-case, when it is
 *  exactly `<user>@<host>'s password:` (one trailing space or none) for `user`;
 *  else null. OpenSSH writes the host as it connects to it, lower-cased. */
export function passwordPromptHost(prompt: string, user: string): string | null {
  if (!prompt.startsWith(`${user}@`)) return null
  const m = /^([^\s'@]{1,253})'s password: ?$/.exec(prompt.slice(user.length + 1))
  return m ? m[1].toLowerCase() : null
}

/** The key file a prompt is ssh's own passphrase prompt for, when it is
 *  exactly `Enter passphrase for key '<file>':` (one trailing space or none);
 *  else null. */
export function passphrasePromptFile(prompt: string): string | null {
  // eslint-disable-next-line no-control-regex
  const m = /^Enter passphrase for key '([^'\x00-\x1f]{1,1024})': ?$/.exec(prompt)
  return m ? m[1] : null
}

/** The sign-in methods a `Permission denied (publickey,password).` line lists
 *  (the ones the machine takes), lower-case; [] when it lists none. */
export function permissionDeniedMethods(stderr: string): string[] {
  const m = /Permission denied \(([^)\r\n]*)\)/i.exec(stderr)
  return m ? m[1].split(',').map((x) => x.trim().toLowerCase()).filter((x) => x !== '') : []
}

/** A key for a target, as the configs and the machines name one. */
const targetKey = (t: SshTarget): string => `${t.user}@${t.host}:${t.port}`
const plainAscii = (s: string): boolean => /^[\x20-\x7e]+$/.test(s)
/** Why a lease, or a listen, that a close() ended is given no endpoint. */
const CLOSED_WHILE_STARTING = 'the askpass server was closed while it started'
const okLine = (answer: string): string => `ok ${Buffer.from(answer, 'utf8').toString('hex')}\n`

interface Lease {
  target: SshTarget
  /** The saved password given to this ssh; '' when none is (or once released). */
  password: string
  /** It may ask the user (it started while the user was at that machine). */
  ask: boolean
  firstConnection: boolean
  /** A password (saved or typed) went to it. */
  released: boolean
  /** The held-answer key of the typed password that went to it. */
  typed: string | null
  /** The held-answer keys of the passphrases that went to it. */
  passphrases: Set<string>
  prompts: number
  refusedPrompts: number
  ended: boolean
  /** The saved password's fingerprint for this run (salted), never the password. */
  print: string
  names: Promise<string[]> | null
  /** Dialogs it waits on now. */
  waiting: number
  /** It asked for something only the user can answer, with no dialog. */
  needed: boolean
  /** The user's dialog gave no answer. */
  cancelled: boolean
  /** Ends that ssh (SignInLease.setAbort); null until given, and once it ended. */
  abort: (() => void) | null
  /** A password question's cancel ended that ssh (abort was called). */
  aborted: boolean
  /** Why a saved password of its machine was not given to it. */
  keyNote: string | null
}

/** The askpass server of the app's run, and the leases of its ssh. */
export class AskpassBroker implements SshSignIn {
  private server: net.Server | null = null
  private listening: Promise<string> | null = null
  private dir: string | null = null
  /** How many times close() has run. What began before one is not kept or
   *  handed out by what finishes after it: a listen's server (listen), a
   *  lease (lease), a dialog's answer to keep (askUser). */
  private generation = 0
  private readonly leases = new Map<string, Lease>()
  /** The machines that refused a released password, by target, with each password's fingerprint. */
  private readonly failed = new Map<string, Set<string>>()
  private readonly salt = randomBytes(32)
  /** The local ssh's version, as last given (lease). */
  private version: [number, number] | null = null
  /** Answers the user typed and asked to keep for this run, by `passphrase <file>` or `password <target>`. */
  private readonly held = new Map<string, string>()
  /** Answers the user typed, held for what they started on one machine, by
   *  `<target> <held key>`: until the end of that target's asking window as
   *  it stood when they answered, when a timer drops it (Keep or not). */
  private readonly forAction = new Map<string, { answer: string; until: number; timer: ReturnType<typeof setTimeout> }>()
  /** A dialog in flight, by the same keys: ssh asking the same thing at once share it. */
  private readonly pending = new Map<string, Promise<string | null>>()
  /** Targets whose ssh asked for something only the user answers, this run. */
  private readonly needsUser = new Set<string>()
  /** Until when an ssh to a target may ask the user, by target. */
  private readonly askingUntil = new Map<string, number>()
  /** 2.1.3-beta.32 (step L5.5): how the last ssh to a target that its machine
   *  let in signed in, by target (signedInBy). Holds no secret. */
  private readonly lastSignIn = new Map<string, 'key' | 'password'>()
  /** What the askpass program is as ssh is given it (askpassProgram), once looked up, for which program: its short name, or (2.1.3-beta.39)
   *  an owner-only copy, whose `check` runs before each lease (use null: none). `retryAt`: a copy was tried and failed, and may be tried
   *  again from then (a short name found, or a run with no way to make a copy, is final). */
  private short: { from: string; use: string | null; check?: () => Promise<boolean>; retryAt?: number } | null = null
  private shortLookup: Promise<void> | null = null

  constructor(private readonly d: AskpassDeps) {}

  private now(): number {
    return (this.d.now ?? Date.now)()
  }

  problem(target?: SshTarget): string | null {
    const app = this.appProblem()
    if (app !== null) return app.text
    if (target) {
      const saved = this.saved(target)
      if ('problem' in saved) return saved.problem
    }
    return null
  }

  /** The app's own problem, apart from a saved password's: its words, and
   *  `oldSsh` where it is the ssh's version (the route says Update ssh).
   *  `start`: the ask may start the look at the program that a copy which failed
   *  is due (a tab's own ask does; a lease never does, it only waits for one
   *  that runs, lease()). */
  private appProblem(start = true): { text: string; oldSsh?: true } | null {
    const program = this.d.program()
    const exists = this.exists()
    if (!program || !exists(program)) return { text: ASKPASS_TEXT.noProgram }
    // Probe P2: the Windows ssh client never starts an askpass in a folder
    // whose name has a letter outside ASCII (a space, a UNC path and an 8.3
    // short path all start): such a path goes by a short name or an owner-only
    // copy, which is looked up once (warm). Only on Windows: elsewhere the
    // program goes to ssh as it is (askpassProgram).
    if (this.askpassProgram(program) === null) {
      // The first look, or the next try of a copy that failed once its time is
      // come (lookUpShort), starts here. While one runs the folder's name is not
      // said (it is not known yet): a tab that starts in that window goes through
      // the helper, and lease() waits for the look and judges again. What is
      // known all the same, an ssh already read as too old, is judged below.
      if (start) this.lookUpShort(program)
      if (!this.shortLookup) return { text: ASKPASS_TEXT.nonAscii }
    }
    const v = this.version
    if (v && this.belowMinSsh(v) && !this.olderRule()) return { text: ASKPASS_TEXT.oldSsh(v), oldSsh: true }
    return null
  }

  private belowMinSsh(v: readonly [number, number]): boolean {
    return v[0] < ASKPASS_MIN_SSH[0] || (v[0] === ASKPASS_MIN_SSH[0] && v[1] < ASKPASS_MIN_SSH[1])
  }

  /** Whether an ssh older than 8.4 runs the askpass by its older rule here (deps.olderRule). */
  olderRule(): boolean {
    return this.d.olderRule ?? this.d.platform !== 'win32'
  }

  sshTooOld(): boolean {
    return this.appProblem()?.oldSsh === true
  }

  /** Look up the askpass program's short name now, where it needs one (start-up, and each lease that finds none looked up): never off Windows.
   *  The look runs one at a time, and this waits for the one that runs. */
  async warm(): Promise<void> {
    await this.look()
  }

  /** Give the look at the program that runs, or null (no await when there is none to wait for), and start one only where none has run for this
   *  program or a press (retry()) brought the retry of a copy that failed forward. The timed retry is a tab's own ask (problem()): a lease to a
   *  machine that keeps no password must not wait for the copy of a program it will not use. */
  private look(): Promise<void> | null {
    const program = this.d.program()
    if (program && this.asciiProgramOnly() && !plainAscii(program) && (this.short?.from !== program || this.short.retryAt === 0)) this.lookUpShort(program)
    return this.shortLookup
  }

  private exists(): (f: string) => boolean {
    return this.d.exists ?? ((f: string) => { try { return fs.statSync(f).isFile() } catch { return false } })
  }

  /** Whether ssh needs the askpass program's path in plain ASCII: the Windows
   *  ssh client does (probe P2); the ssh of macOS and Linux does not. */
  private asciiProgramOnly(): boolean {
    return this.d.needsAsciiProgram ?? this.d.platform === 'win32'
  }

  /** The askpass program as ssh is given it: its own path where that is in
   *  plain ASCII or where ssh does not mind (not Windows), or its short name;
   *  null while that is not looked up, or when it has none. */
  private askpassProgram(program: string): string | null {
    if (!this.asciiProgramOnly() || plainAscii(program)) return program
    return this.short && this.short.from === program ? this.short.use : null
  }

  /** The program's short name; where there is none, 2.1.3-beta.39 (lane LEG39, PR 5), an owner-only copy of it (deps.copyProgram); else none.
   *  Once per program, but a copy that failed is tried again at the first tab ask (problem()) after ASKPASS_COPY_RETRY_MS, or at once at a press (retry()); a lease never starts the timed one. */
  private lookUpShort(program: string): void {
    if (this.shortLookup) return
    if (this.short?.from === program && (this.short.retryAt === undefined || this.now() < this.short.retryAt)) return
    const exists = this.exists()
    const found = (use: string | null, check?: () => Promise<boolean>, retryAt?: number) => { this.short = { from: program, use, ...(check ? { check } : {}), ...(retryAt !== undefined ? { retryAt } : {}) } }
    const shortName: Promise<string | null> = this.d.shortPath ? this.d.shortPath(program).catch(() => null) : Promise.resolve(null)
    this.shortLookup = shortName.then(async (use) => {
      if (use !== null && plainAscii(use) && exists(use)) return found(use)
      let copy: Awaited<ReturnType<NonNullable<AskpassDeps['copyProgram']>>> = null
      try { copy = this.d.copyProgram ? await this.d.copyProgram(program) : null } catch { copy = null }
      if (copy !== null && plainAscii(copy.path)) return found(copy.path, copy.check)
      // No way to make a copy: none, for good. One that failed: none for now, and tried again later.
      found(null, undefined, this.d.copyProgram ? this.now() + ASKPASS_COPY_RETRY_MS : undefined)
    }).finally(() => { this.shortLookup = null })
  }

  /** The check of the owner-only copy ssh is given, when it is given one (a short name is the installer's own file). */
  private copyCheck(): (() => Promise<boolean>) | null {
    const program = this.d.program()
    return program && this.short && this.short.from === program ? (this.short.check ?? null) : null
  }

  /** The saved password for a target as ssh can take it: a password, none, or why not. */
  private saved(target: SshTarget): SavedPassword {
    let saved: SavedPassword
    try { saved = this.d.password(target) } catch { saved = { problem: ASKPASS_TEXT.unreadable } }
    if ('password' in saved && (Buffer.byteLength(saved.password, 'utf8') > ASKPASS_PASSWORD_MAX || /[\r\n\0]/.test(saved.password))) return { problem: ASKPASS_TEXT.tooLong }
    return saved
  }

  /** Whether an ssh to `key` may use the user's answers now: they are at that
   *  machine, an answer is held, or its sign-in needed them this run. */
  private userMay(key: string): { ask: boolean; any: boolean } {
    const ask = (this.askingUntil.get(key) ?? 0) > this.now()
    let heldAny = this.held.has(`password ${key}`)
    if (!heldAny) for (const k of this.held.keys()) if (k.startsWith('passphrase ')) { heldAny = true; break }
    return { ask, any: ask || heldAny || this.needsUser.has(key) }
  }

  /** Whether a password can be answered to an ssh to `key` that is given no
   *  saved password: one the user typed is held for the run, or they are at
   *  that machine (`ask`) and a dialog can be shown (what they typed for what
   *  they started there is held only to the end of that window, so it needs
   *  no term of its own). Otherwise its password prompt would go unanswered.
   */
  private passwordMay(key: string, ask: boolean): boolean {
    // 2.1.3-beta.32 (step L5.5): or one is held for what they started there
    // (give: typed in the Add panel), which needs no dialog to answer.
    return this.held.has(`password ${key}`) || (ask && (this.d.ask !== undefined || this.actionAnswer(key, `password ${key}`) !== null))
  }

  async lease(target: SshTarget, version: [number, number] | null, o: LeaseOptions = {}): Promise<SignInAnswer> {
    // close() may run at any await below (the lookup, the jump check, the
    // server): a lease that began before one is not handed out after it, and
    // starts no server of its own then.
    const generation = this.generation
    if (version) this.version = version
    // The look at the program (its short name or owner-only copy) ends before this judges anything: a lease may be the first to ask, and a
    // tab that started while a look ran was told no problem (problem()). A look that another ask started meanwhile is waited for too.
    for (let looking = this.look(); looking; looking = this.shortLookup) await looking
    const key = targetKey(target)
    const first = o.firstConnection === true
    // A machine's first connection from a config that keeps no password (an
    // Add from a key config) takes no saved password, whatever another
    // config of that machine keeps.
    const saved: SavedPassword = first && o.ownPassword !== true ? { none: true } : this.saved(target)
    // Judged without starting a look: one that began now would end after this, and leave no program to hand out (a tab's own ask starts the
    // timed retry).
    const appProblem = this.appProblem(false)?.text ?? null
    let password = ''
    let print = ''
    let keyNote: string | null = null
    let heldBack = false
    if ('password' in saved) {
      print = createHash('sha256').update(this.salt).update(key).update('\0').update(saved.password, 'utf8').digest('hex')
      if (appProblem) keyNote = appProblem
      else if (this.failed.get(key)?.has(print)) { keyNote = ASKPASS_TEXT.refusedBefore; heldBack = true }
      else password = saved.password
    } else if ('problem' in saved) {
      keyNote = appProblem ?? saved.problem
    }
    // No saved password to give, and nothing of the user's: key sign-in
    // exactly as before (BatchMode, accept-new on a first connection); the
    // reason a saved one was not given is only the note a Permission denied shows.
    const keyOnly = (why: string | null): SignInAnswer => (why === null ? null : { keyOnly: ASKPASS_TEXT.notSent(why) })
    // A saved password the machine refused is held back until the user presses
    // Check or Add, or saves another password. Until then every ssh to that
    // machine signs in by key exactly as before, inside an asking window or
    // past it, whatever is held or needed: no askpass and BatchMode on, so no
    // step reaches the machine's password prompt (one the askpass leaves
    // unanswered still ends in a password try ssh sends empty, which the
    // machine can count against the account), and nothing is asked for that
    // machine. A saved password the app
    // cannot use (configs that keep different passwords, one that does not
    // read or is too long) is not held back: an ssh to such a machine at the
    // user's press (Add, Check, Remove, a tab) still gets the user's own
    // dialogs, a key's passphrase included (the second recheck, F1); what it
    // keeps is only the note a Permission denied shows.
    if (heldBack) return { keyOnly: ASKPASS_TEXT.notSent(ASKPASS_TEXT.refusedBefore), missed: 'password' }
    // The app's own problem (no askpass program, one in a folder it cannot
    // start, an ssh older than 8.4) asks nothing of the user either, a press
    // of Check or Add included: a machine whose configs keep no password
    // gets a note of its own all the same, so its Permission denied does not
    // send the user to a Check that cannot ask (the recheck at the lane
    // merge, F2). One whose configs keep a password says it was not sent.
    if (appProblem) return keyNote !== null ? keyOnly(keyNote) : { keyOnly: ASKPASS_TEXT.cannotAsk(appProblem) }
    const user = this.userMay(key)
    if (password === '' && !user.any) return keyOnly(keyNote)
    // Protocol section 3: a machine its ssh configuration reaches through a
    // jump host or a proxy command gets no askpass, and nor does one whose
    // configuration was not read: key sign-in as before, with why as the
    // note a Permission denied shows.
    if (this.d.jump) {
      let jump: boolean | null
      try { jump = await this.d.jump(target, version) } catch { jump = null }
      if (jump !== false) return { keyOnly: jump === true ? ASKPASS_TEXT.viaJump : ASKPASS_TEXT.configUnread }
    }
    // 2.1.3-beta.39 (lane LEG39, PR 5): an owner-only copy of the program is checked against its SHA-256 before each use, and made again once
    // when it changed; one that does not match is not run (ssh signs in by key, with a note).
    const copyCheck = this.copyCheck()
    if (copyCheck) {
      let matches = false
      try { matches = await copyCheck() } catch { matches = false }
      if (!matches) return 'password' in saved ? keyOnly(ASKPASS_TEXT.copyChanged) : { keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.copyChanged) }
    }
    // No endpoint to give: the note a Permission denied shows, with why.
    const noEndpoint = (why: string): SignInAnswer => keyOnly(keyNote ?? ('password' in saved ? ASKPASS_TEXT.noEndpoint(why) : null))
    if (generation !== this.generation) return noEndpoint(CLOSED_WHILE_STARTING)
    let endpoint: string
    try {
      endpoint = await this.endpoint()
    } catch (err) {
      return noEndpoint((err as Error).message)
    }
    // close() ran after the server was up and before this resumed: it closed
    // that server, removed its folder and blanked the leases it knew, which
    // this one was not among.
    if (generation !== this.generation) return noEndpoint(CLOSED_WHILE_STARTING)
    const program = this.askpassProgram(this.d.program() as string)
    // The program that was judged is the one ssh is given: where it is none now (the app's folder moved under this lease), no endpoint is handed out,
    // and ssh signs in by key with its note, never with a program path that is the text null.
    if (program === null) return 'password' in saved ? keyOnly(ASKPASS_TEXT.nonAscii) : { keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.nonAscii) }
    const token = randomBytes(32).toString('hex')
    // No saved password to give, and no password answer can come (the user is
    // not at that machine with a dialog to show, nothing typed is held for
    // it): ssh must not reach its password prompt, or the askpass's refusal
    // would be sent as an empty password, a failed try the machine counts
    // against the account (the recheck, F1). BatchMode stays off for a held
    // passphrase.
    const noPassword = password === '' && !this.passwordMay(key, user.ask)
    // 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 runs its askpass only with DISPLAY set and no terminal (the older rule).
    const older = this.version !== null && this.belowMinSsh(this.version) && this.olderRule()
    const l: Lease = { target, password, ask: user.ask, firstConnection: first, released: false, typed: null, passphrases: new Set(), prompts: 0, refusedPrompts: 0, ended: false, print, names: null, waiting: 0, needed: false, cancelled: false, abort: null, aborted: false, keyNote }
    this.leases.set(token, l)
    let missed: SignInMissed | undefined
    return {
      missed: () => missed,
      env: { SSH_ASKPASS: program, SSH_ASKPASS_REQUIRE: 'force', [ASKPASS_ENDPOINT_ENV]: endpoint, [ASKPASS_TOKEN_ENV]: token, ...(older ? { DISPLAY: ASKPASS_DISPLAY } : {}) },
      ...(older ? { noTerminal: true as const } : {}),
      ...(first && password === '' ? { acceptNew: true } : {}),
      ...(password === '' ? { userOnly: true } : {}),
      ...(noPassword ? { noPassword: true } : {}),
      waiting: () => l.waiting > 0,
      setAbort: (abort) => { if (!l.ended) l.abort = abort },
      end: (r) => {
        if (l.ended) return null
        l.ended = true
        this.leases.delete(token)
        l.password = ''
        l.abort = null
        const denied = r.code === 255 && /Permission denied/i.test(r.stderr)
        const failed = denied && l.released && l.typed === null
        // An ssh with password sign-in off never reached the machine's password
        // prompt, so its askpass was not asked: when the machine's list of what
        // it takes names password, its sign-in needed the user all the same (as
        // an unanswered prompt said before). Not where a passphrase went to it
        // and was refused: that failure is the passphrase's, and it is dropped.
        if (denied && noPassword && l.passphrases.size === 0 && permissionDeniedMethods(r.stderr).includes('password')) { l.needed = true; this.needsUser.add(key) }
        if (failed) {
          const set = this.failed.get(key) ?? new Set<string>()
          set.add(print)
          this.failed.set(key, set)
          this.d.log(`[remote-helper] ${key}: it refused the saved password; the app sends it there again only after Check, Add or a change to the password`)
        }
        // A held answer the machine refused is dropped at once: for the run and for the action.
        if (denied && l.typed !== null) this.drop(key, l.typed)
        if (denied && !l.released) for (const k of l.passphrases) this.drop(key, k)
        // An ssh the app ended itself (a cancelled password question) says nothing of whether the machine takes it.
        if (!l.aborted && r.code !== null && r.code !== 255) this.needsUser.delete(key)
        // 2.1.3-beta.32 (step L5.5): one the machine let in, and whether a password went to it (signedInBy).
        if (!l.aborted && !denied && r.code !== null && r.code !== 255) this.lastSignIn.set(key, l.released ? 'password' : 'key')
        try { this.d.observe?.({ target, released: l.released, refusedPrompts: l.refusedPrompts, failed }) } catch { /* a test's */ }
        // In the order of the words below. A passphrase the machine refused is a refused key: neither.
        missed = l.aborted ? 'not-given' : !denied ? undefined : failed || l.typed !== null ? 'password' : l.passphrases.size > 0 ? undefined : l.cancelled || l.needed || l.refusedPrompts > 0 ? 'not-given' : undefined
        if (l.aborted) return ASKPASS_TEXT.cancelled
        if (!denied) return null
        if (failed) return ASKPASS_TEXT.passwordRefused
        if (l.typed !== null) return ASKPASS_TEXT.typedRefused
        if (l.passphrases.size > 0) return ASKPASS_TEXT.passphraseRefused
        if (l.cancelled) return ASKPASS_TEXT.cancelled
        if (l.needed) return ASKPASS_TEXT.needed
        if (l.refusedPrompts > 0) return ASKPASS_TEXT.otherPrompt
        return l.keyNote === null ? null : ASKPASS_TEXT.notSent(l.keyNote)
      },
    }
  }

  retry(target: SshTarget): void {
    // The user's press (Check, Add): a copy that failed is tried again at once, not after its wait.
    if (this.short?.retryAt !== undefined) this.short.retryAt = 0
    this.failed.delete(targetKey(target))
    // 2.1.3-beta.32 (step L5.5): signedInBy then reads what this press's ssh did.
    this.lastSignIn.delete(targetKey(target))
    this.asking(target)
  }

  asking(target: SshTarget): void {
    this.askingUntil.set(targetKey(target), this.now() + ASKING_WINDOW_MS)
  }

  typed(target: SshTarget): string | null {
    const k = targetKey(target)
    const heldKey = `password ${k}`
    return this.held.get(heldKey) ?? this.actionAnswer(k, heldKey)
  }

  give(target: SshTarget, password: string): boolean {
    if (signInAnswerProblem(password) !== null) return false
    const k = targetKey(target)
    // The user is at that machine: what they typed is held to the end of this window, as a dialog's answer is.
    this.asking(target)
    this.holdForAction(k, `password ${k}`, password)
    return this.actionAnswer(k, `password ${k}`) !== null
  }

  signedInBy(target: SshTarget): 'key' | 'password' | null {
    return this.lastSignIn.get(targetKey(target)) ?? null
  }

  /** The local ssh's version, read at start-up, for problem() before the first lease. */
  noteVersion(version: [number, number] | null): void {
    if (version) this.version = version
  }

  async close(): Promise<void> {
    const s = this.server
    // The folder of that server, read now: a lease that starts while it closes
    // makes a folder of its own, and that one is not this close()'s to remove.
    const dir = this.dir
    this.server = null
    this.listening = null
    this.generation++
    for (const l of this.leases.values()) { l.ended = true; l.password = '' }
    this.leases.clear()
    this.held.clear()
    this.lastSignIn.clear()
    for (const k of [...this.forAction.keys()]) this.forget(k)
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()))
    if (dir) this.removeDir(dir)
  }

  /** Remove a private folder of the server (off Windows), and forget it if it
   *  is the one on record: a folder that is not (an older listen's, removed
   *  after close() while a newer lease made its own) leaves the record alone. */
  private removeDir(dir: string): void {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* gone */ }
    if (this.dir === dir) this.dir = null
  }

  /** This run's server: started at the first lease, kept for the run. */
  private endpoint(): Promise<string> {
    if (!this.listening) {
      const started: Promise<string> = this.listen().catch((err: Error) => {
        // Only its own record: a listen that failed after close() ran, with a
        // newer lease's listen under way, must not forget that one.
        if (this.listening === started) this.listening = null
        throw err
      })
      this.listening = started
    }
    return this.listening
  }

  private listen(): Promise<string> {
    const generation = this.generation
    let endpoint: string
    let dir: string | null = null
    if (this.d.platform === 'win32') {
      endpoint = `\\\\.\\pipe\\aicc-askpass-${randomBytes(16).toString('hex')}`
    } else {
      dir = this.socketDir()
      this.dir = dir
      endpoint = path.posix.join(dir, SOCKET_NAME)
    }
    return new Promise<string>((resolve, reject) => {
      const server = net.createServer((sock) => this.serve(sock))
      const failed = (err: Error) => {
        // A folder made for a server that never listened goes now; the next
        // lease makes its own (one kept here would never be removed).
        if (dir !== null) this.removeDir(dir)
        reject(err)
      }
      server.once('error', failed)
      server.listen(endpoint, () => {
        server.removeListener('error', failed)
        server.on('error', (err: Error) => this.d.log(`[remote-helper] the askpass server: ${err.message}`))
        // It never keeps the app running.
        server.unref()
        if (generation !== this.generation) {
          // close() ran while it was starting, and found no server to close:
          // this one is not kept (it would be overwritten by the next lease's
          // and never closed), and goes with its folder. The lease that waited
          // on it gets no endpoint, not one to a server that is gone.
          server.close()
          if (dir !== null) this.removeDir(dir)
          reject(new Error(CLOSED_WHILE_STARTING))
          return
        }
        this.server = server
        resolve(endpoint)
      })
    })
  }

  /** The server's private folder off Windows, made now, which the askpass
   *  checks (helper transport check_dir: a real folder of this user's that no
   *  one else may open): mkdtemp makes it 0700, and that is set again here.
   *  It is made in the temporary folder when its socket's path there is at
   *  most ASKPASS_SOCKET_MAX bytes of UTF-8 and a full path, else in /tmp.
   *  Its paths are POSIX paths (path.posix), as on every system this branch
   *  is for, whatever system runs it (a test). */
  private socketDir(): string {
    const tmp = (this.d.tmpdir ?? os.tmpdir)()
    // mkdtemp adds six characters of plain ASCII: the path as it will be, measured before anything is made.
    const fits = path.posix.isAbsolute(tmp) && Buffer.byteLength(path.posix.join(tmp, `${SOCKET_DIR_PREFIX}XXXXXX`, SOCKET_NAME), 'utf8') <= ASKPASS_SOCKET_MAX
    const dir = fs.mkdtempSync(path.posix.join(fits ? tmp : SHORT_TMPDIR, SOCKET_DIR_PREFIX))
    try {
      fs.chmodSync(dir, 0o700)
    } catch (err) {
      try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* gone */ }
      throw err
    }
    return dir
  }

  /** One askpass connection: one line in, one line out, then closed. */
  private serve(sock: net.Socket): void {
    let buf = Buffer.alloc(0)
    let done = false
    sock.setTimeout(this.d.lineWaitMs ?? LINE_WAIT_MS, () => sock.destroy())
    sock.on('error', () => { /* the askpass ended first */ })
    sock.on('data', (c: Buffer) => {
      if (done) return
      buf = Buffer.concat([buf, c])
      const nl = buf.indexOf(0x0a)
      if (nl < 0) {
        if (buf.length > LINE_MAX) { done = true; sock.destroy() }
        return
      }
      done = true
      // The line is in: the answer may wait on the user (askpass.rs waits as long).
      sock.setTimeout(0)
      const line = buf.subarray(0, nl).toString('latin1')
      buf.fill(0)
      void this.answer(line).then((reply) => {
        sock.end(reply)
      }, () => sock.end('no\n'))
    })
  }

  /** The reply to one request line. */
  async answer(line: string): Promise<string> {
    const m = /^AICC-ASKPASS 1 ([0-9a-f]{64}) ((?:[0-9a-f]{2}){0,1024})$/.exec(line)
    if (!m) return 'no\n'
    const l = this.leases.get(m[1])
    if (!l || l.ended) return 'no\n'
    l.prompts++
    if (l.prompts > ASKPASS_PROMPTS_MAX) return 'no\n'
    const prompt = Buffer.from(m[2], 'hex').toString('utf8')
    const file = passphrasePromptFile(prompt)
    if (file !== null) return this.userReply(l, 'passphrase', file, `passphrase ${file}`)
    const host = passwordPromptHost(prompt, l.target.user)
    if (host === null || l.released || !(await this.isTargetHost(l, host))) {
      l.refusedPrompts++
      return 'no\n'
    }
    // Ended while its names were read: nothing goes to an ssh that is gone.
    // Released already by another prompt that waited on the same names: not twice.
    if (l.ended || l.released) return 'no\n'
    if (l.password === '') return this.userReply(l, 'password', `${l.target.user}@${host}`, `password ${targetKey(l.target)}`)
    l.released = true
    const reply = okLine(l.password)
    // Not kept for the rest of that ssh's life (a bridge's can be hours).
    l.password = ''
    return reply
  }

  /** A prompt only the user answers: what is held for it (for the run, or
   *  for what the user started on that machine), else a dialog for an ssh
   *  they started, else nothing (sign-in needed). */
  private async userReply(l: Lease, kind: RemoteSignInQuestion['kind'], subject: string, heldKey: string): Promise<string> {
    if (kind === 'passphrase' && l.passphrases.has(heldKey)) { l.refusedPrompts++; return 'no\n' }
    const target = targetKey(l.target)
    let answer = this.held.get(heldKey) ?? this.actionAnswer(target, heldKey)
    if (answer === null) {
      if (!l.ask || !this.d.ask) {
        l.needed = true
        this.needsUser.add(target)
        return 'no\n'
      }
      answer = await this.askUser(l, { kind, machine: target, subject, firstConnection: l.firstConnection }, heldKey)
      if (answer === null) {
        l.cancelled = true
        // ssh waits on this reply, and given no password it sends an empty one:
        // end it first, so it is gone before it can (the second recheck, F3).
        // A passphrase that is not given only fails the key's load: nothing
        // goes to the machine, so that ssh is left to say so.
        if (kind === 'password' && l.abort) {
          l.aborted = true
          try { l.abort() } catch { /* gone */ }
        }
        return 'no\n'
      }
      // The next steps of what the user started there (each its own ssh) take it without asking again.
      if (!l.ended) this.holdForAction(target, heldKey, answer)
    }
    if (l.ended) return 'no\n'
    if (kind === 'password') {
      if (l.released) return 'no\n'
      l.released = true
      l.typed = heldKey
    } else {
      l.passphrases.add(heldKey)
    }
    return okLine(answer)
  }

  /** One dialog per question at a time; an answer the user asked to keep is held. */
  private async askUser(l: Lease, q: RemoteSignInQuestion, heldKey: string): Promise<string | null> {
    let p = this.pending.get(heldKey)
    if (!p) {
      const ask = this.d.ask as NonNullable<AskpassDeps['ask']>
      // An answer to a dialog that was open when close() ran is not kept for
      // the run: close() cleared what was kept, and is not undone by it.
      const generation = this.generation
      const asked = new Promise<string | null>((resolve) => {
        const t = setTimeout(() => resolve(null), REMOTE_SIGN_IN_WAIT_MS + 5_000)
        t.unref?.()
        Promise.resolve().then(() => ask(q)).then((r) => {
          clearTimeout(t)
          if (!r || signInAnswerProblem(r.answer) !== null) { resolve(null); return }
          if (r.keep && generation === this.generation) this.held.set(heldKey, r.answer)
          resolve(r.answer)
        }, () => { clearTimeout(t); resolve(null) })
      })
      p = asked.finally(() => { this.pending.delete(heldKey) })
      this.pending.set(heldKey, p)
    }
    l.waiting++
    try { return await p } finally { l.waiting-- }
  }

  /** What the user answered for `heldKey` in what they started on `target`,
   *  while its window lasts; else null (and it is dropped once over). */
  private actionAnswer(target: string, heldKey: string): string | null {
    const k = `${target} ${heldKey}`
    const h = this.forAction.get(k)
    if (!h) return null
    if (h.until > this.now()) return h.answer
    this.forget(k)
    return null
  }

  /** Hold an answer for what the user started on `target`: to the end of its
   *  asking window as it stands now (nothing past it), with a timer that
   *  drops it then. */
  private holdForAction(target: string, heldKey: string, answer: string): void {
    const k = `${target} ${heldKey}`
    this.forget(k)
    const until = this.askingUntil.get(target) ?? 0
    const ms = until - this.now()
    if (ms <= 0) return
    const timer = setTimeout(() => { if (this.forAction.get(k)?.timer === timer) this.forAction.delete(k) }, ms)
    timer.unref?.()
    this.forAction.set(k, { answer, until, timer })
  }

  private forget(k: string): void {
    const h = this.forAction.get(k)
    if (!h) return
    clearTimeout(h.timer)
    this.forAction.delete(k)
  }

  /** An answer the machine at `target` refused: dropped for the run and for the action. */
  private drop(target: string, heldKey: string): void {
    this.held.delete(heldKey)
    this.forget(`${target} ${heldKey}`)
  }

  /** Whether a prompt's host is the target's: its own name, or the host name
   *  or host key alias its ssh configuration gives it. */
  private async isTargetHost(l: Lease, host: string): Promise<boolean> {
    if (host === l.target.host.toLowerCase()) return true
    if (!this.d.names) return false
    if (!l.names) l.names = this.d.names(l.target, this.version).catch(() => [])
    return (await l.names).includes(host)
  }
}

/** A Windows path's short (8.3) name, by cmd.exe's `%~s` (`comspec`, a full
 *  path), or null: a path with a character cmd.exe would read as its own
 *  (" % & ^ | < > ! or a control character), one not a full drive path, or
 *  one cmd.exe does not answer for in time. The caller checks the answer is
 *  plain ASCII and is there. */
export function windowsShortPath(
  execFileFn: (file: string, args: readonly string[], opts: { timeout: number; windowsHide: boolean; windowsVerbatimArguments: boolean; encoding: 'latin1' }, cb: (err: Error | null, stdout: string) => void) => void,
  comspec: () => string | null,
): (file: string) => Promise<string | null> {
  return (file) => new Promise<string | null>((resolve) => {
    const shell = comspec()
    // eslint-disable-next-line no-control-regex
    if (!shell || !/^[A-Za-z]:\\[^"%&^|<>!\x00-\x1f]+$/.test(file)) { resolve(null); return }
    try {
      execFileFn(shell, ['/d', '/v:off', '/s', '/c', `"for %I in ("${file}") do @echo %~sI"`], { timeout: SHORT_PATH_WAIT_MS, windowsHide: true, windowsVerbatimArguments: true, encoding: 'latin1' }, (err, stdout) => {
        const lines = String(stdout ?? '').split(/\r?\n/).filter((x) => x.trim() !== '')
        resolve(err || lines.length !== 1 ? null : lines[0].trim())
      })
    } catch {
      resolve(null)
    }
  })
}


/** The lines of `ssh -G` this reads: a host name and a host key alias. */
export function readSshNames(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^(hostname|hostkeyalias) (\S{1,253})$/.exec(line.trim())
    if (m && m[2] !== 'none') out.push(m[2].toLowerCase())
  }
  return out
}

/** Whether `ssh -G`'s text gives the target a jump host or a proxy command
 *  (a `proxyjump` or `proxycommand` line whose value is not `none`). */
export function readSshJump(text: string): boolean {
  for (const line of text.split(/\r?\n/)) {
    const m = /^(proxyjump|proxycommand) (.+)$/.exec(line.trim())
    if (m && m[2].trim().toLowerCase() !== 'none') return true
  }
  return false
}

type SshGExec = (file: string, args: readonly string[], opts: { env: Record<string, string>; timeout: number; windowsHide: boolean }, cb: (err: Error | null, stdout: string) => void) => void

/** `ssh -G` for a target, by the ssh at `sshPath` with `env` (ssh-exec.ts
 *  sshEnv): its own configuration's answer, nothing reached. One `ssh -G`
 *  per target gives both its names (AskpassDeps.names) and whether it has a
 *  jump host or a proxy command (AskpassDeps.jump); a reading is kept for
 *  the run, and one that failed is not (null for jump, [] for names), so the
 *  next ssh reads again. */
export function sshConfigReader(execFileFn: SshGExec, sshPath: () => string, env: () => Record<string, string>): { names: (target: SshTarget, version?: [number, number] | null) => Promise<string[]>; jump: (target: SshTarget, version?: [number, number] | null) => Promise<boolean | null> } {
  const kept = new Map<string, { names: string[]; jump: boolean }>()
  const reading = new Map<string, Promise<{ names: string[]; jump: boolean } | null>>()
  const read = (t: SshTarget, version: [number, number] | null): Promise<{ names: string[]; jump: boolean } | null> => {
    const key = targetKey(t)
    const have = kept.get(key)
    if (have) return Promise.resolve(have)
    const now = reading.get(key)
    if (now) return now
    const ask = (userFile: SshUserFile | null) => new Promise<{ names: string[]; jump: boolean } | null>((resolve) => {
      try {
        execFileFn(sshPath(), ['-G', ...(userFile ? ['-F', userFile.path] : []), '-p', String(t.port), ...(userFile ? [] : ['-l', t.user]), '--', t.host], { env: env(), timeout: NAMES_WAIT_MS, windowsHide: true }, (err, stdout) => {
          if (err) { resolve(null); return }
          const text = String(stdout ?? '')
          const r = { names: readSshNames(text), jump: readSshJump(text) }
          kept.set(key, r)
          resolve(r)
        })
      } catch {
        resolve(null)
      }
    })
    // A user ssh refuses on its command line is named in the app's own file here too (ssh-user-file.ts).
    const withFile = async () => {
      const userFile = await sshUserFileFor(t, version)
      try { return await ask(userFile) } finally { await userFile?.remove() }
    }
    const p = (userNeedsFile(t.user, version) ? withFile().catch(() => null) : ask(null)).finally(() => { reading.delete(key) })
    reading.set(key, p)
    return p
  }
  return {
    names: (t, version = null) => read(t, version).then((r) => r?.names ?? []),
    jump: (t, version = null) => read(t, version).then((r) => (r ? r.jump : null)),
  }
}

/** `ssh -G`'s names for a target (sshConfigReader's). */
export function sshNames(execFileFn: SshGExec, sshPath: () => string, env: () => Record<string, string>): (target: SshTarget) => Promise<string[]> {
  return sshConfigReader(execFileFn, sshPath, env).names
}

/** What `load` gives for a config: the password, or (as loadCredential)
 *  null when it did not read; or (2.1.3-beta.30, lane L8 part 2, item E, the
 *  credential store's readCredential) which of the two it was: none saved
 *  (`missing`) or a store that could not be read (`failed`). */
export type SavedPasswordRead = string | null | { password: string } | { missing: true } | { failed: true }

/** The configs' saved password for a target: each SSH config whose host,
 *  port and user are the target's and that keeps a password (`hasPassword`),
 *  read by `load` (the credential store) by its id. One password among them:
 *  it; none kept: key sign-in; different ones: none, and why. A config whose
 *  password is not saved on this computer says so (`notSaved`), and only a
 *  read that failed says it could not be read (`unreadable`), which comes
 *  first when both are found. */
export function savedPasswordFor(configs: unknown, target: SshTarget, load: (configId: string) => SavedPasswordRead): SavedPassword {
  return configsPassword(configs, target, load)
}

/**
 * 2.1.3-beta.32 (plan D41, D56): the password for a target,
 * the machine's own first (machines.ts machinePasswordFor: the credential
 * store's entry under the id of the machine added at it), then the configs'
 * (savedPasswordFor). A machine entry the store could not read says so; one
 * that is not there falls back to the configs, as a machine added from a
 * saved config signs in as that config does.
 */
export function machineThenConfigsPassword(machine: SavedPasswordRead, configs: unknown, target: SshTarget, load: (configId: string) => SavedPasswordRead): SavedPassword {
  const own = typeof machine === 'string' ? machine : machine !== null && typeof machine === 'object' && 'password' in machine ? machine.password : null
  if (typeof own === 'string' && own !== '') return { password: own }
  if (machine !== null && typeof machine === 'object' && 'failed' in machine) return { problem: ASKPASS_TEXT.unreadable }
  return configsPassword(configs, target, load)
}

function configsPassword(configs: unknown, target: SshTarget, load: (configId: string) => SavedPasswordRead): SavedPassword {
  if (!Array.isArray(configs)) return { none: true }
  const found = new Set<string>()
  let unreadable = false
  let notSaved = false
  for (const c of configs as Array<{ id?: unknown; sessionType?: unknown; sshConfig?: { host?: unknown; port?: unknown; username?: unknown; hasPassword?: unknown } }>) {
    const s = c && c.sessionType === 'ssh' ? c.sshConfig : undefined
    if (!s || typeof c.id !== 'string' || s.hasPassword !== true) continue
    if (s.host !== target.host || (s.port ?? 22) !== target.port || s.username !== target.user) continue
    const read = load(c.id)
    const p = typeof read === 'string' ? read : read !== null && typeof read === 'object' && 'password' in read ? read.password : null
    if (typeof p === 'string' && p !== '') found.add(p)
    else if (read !== null && typeof read === 'object' && 'missing' in read) notSaved = true
    else unreadable = true
  }
  if (found.size > 1) return { problem: ASKPASS_TEXT.differ }
  if (found.size === 1) return { password: [...found][0] }
  return unreadable ? { problem: ASKPASS_TEXT.unreadable } : notSaved ? { problem: ASKPASS_TEXT.notSaved } : { none: true }
}
