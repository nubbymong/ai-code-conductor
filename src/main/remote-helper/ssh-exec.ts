/**
 * The ssh commands remote step 1 runs (2.1.3-beta.17, plan section A2;
 * ADR-030 S24 and S25; docs/remote/helper-protocol.md sections 2, 4 and 6).
 *
 * Every command the app starts on a host is an exec over ssh, never a line
 * typed into a shell: one ssh by absolute path, with protocol section 2's
 * fixed options a key-only host needs (BatchMode, no terminal, no shared
 * connection, no forward, no agent, no escape character), the user's own ssh
 * configuration otherwise, and an environment taken from a short allow-list,
 * never the app's own. A fixed option the local ssh's `ssh -V` does not know
 * is left out (each one names the version that brought it).
 *
 * On a POSIX machine the command is `/bin/sh -c '<script>' aicc
 * <values...>`: ssh joins its words into one string the host's login shell
 * parses, so the script text holds no single quote, backslash or line end,
 * and no `!` that csh and tcsh read as history (scripts.ts checks it), and
 * every value is checked against its own small alphabet before ssh starts.
 * The first contact's is `/bin/sh -s <values...>` with the script on the
 * input (scripts.ts), as the ssh shell there may be cmd.exe. On a Windows
 * machine (2.1.3-beta.30, plan C1, step L5.7) it is `powershell.exe ... -EncodedCommand <base64>`, the same
 * text under every ssh shell there, with the values checked the same way
 * and written into the script (scripts-windows.ts); the machine's flavour
 * picks the table (host-scripts.ts). Either way the command is one argument
 * of ssh's, and the user name one of its own after `-l`. Nothing a host
 * reported is ever put on a command line. Content (the helper's file) goes
 * on standard input.
 *
 * A Windows exec's end status comes as the closing step's line on standard
 * error (`AICC-EXIT <nonce> <status>`), because PowerShell gives a status
 * other than 0 or 1 back as 1: runScript and openScriptStream read it into
 * the result's `code` (readExecStatus), so no caller reads it differently.
 * Standard error is kept for its first 64 KiB and its last 1 KiB, and the
 * line is looked for in the last first, so a long standard error cannot
 * hide it.
 *
 * Output is read only from marked lines carrying the exec's own nonce
 * (`AICC-HASH <nonce> ...`, `AICC-RESULT <nonce> ...`); what a host's rc files
 * print before them is discarded, up to 64 KiB, as section 6 says.
 *
 * 2.1.3-beta.26: a machine whose saved config keeps a
 * password is reached with the app's askpass (./askpass.ts): the runner's
 * `signIn` gives that ssh its askpass variables, and its argv asks for key
 * and password sign-in only, one password prompt, and a host key already
 * known (execArgv `password`). Where the saved password cannot be used now
 * (signIn's `keyOnly`), that ssh signs in by key exactly as before, and a
 * Permission denied says why (`signInNote`). An ssh whose askpass answers
 * only what the user types (a key's passphrase, a password for a machine
 * whose configs keep none the app can use) turns BatchMode off and asks one
 * password prompt too, but keeps the user's own sign-in methods and turns off
 * only keyboard-interactive (execArgv `userOnly`), keeping accept-new on a
 * first connection (the lease's `acceptNew`); its exec and bridge timers wait
 * while that askpass waits on the user (waitingTimer). Where no password
 * answer can come to such an ssh (the user is not at that machine and none is
 * held), it also turns password sign-in off (`noPassword`), so it never
 * reaches a password prompt an unanswered askpass would leave to be sent
 * empty as a failed try. A password question the user cancels (or lets time
 * out) ends that ssh before its askpass answers (`setAbort`,
 * `signInCancelled`), for the same reason.
 *
 * 2.1.3-beta.32 (step L5.5): a machine added with a key file
 * of its own is reached with `-i <path>` and `IdentitiesOnly=yes` on every
 * ssh to it (the runner's `keyFile`, execArgv `keyFile`): the path is one
 * argument whatever it holds, checked by keyFileProblem before ssh starts,
 * and the app never opens or reads the file.
 *
 * This file imports nothing of Electron, so CI runs it under Node
 * (tests/live/remote-helper-device.live.ts).
 */
import { spawn as nodeSpawn, execFile } from 'child_process'
import type { ChildProcess, SpawnOptions } from 'child_process'
import { AsyncLocalStorage } from 'async_hooks'
import { randomBytes } from 'crypto'
import { Duplex } from 'stream'
import type { ScriptName } from './scripts'
import { execInputHead, hostScriptCommand, type ScriptHost, type ScriptStatusReading } from './host-scripts'
import { statusLineOf, type StatusCarrier } from './scripts-windows'
import { ASKPASS_MIN_SSH, type LeaseOptions, type SignInLease, type SshSignIn } from './askpass'
import { REMOTE_USER_MAX, REMOTE_USER_RULE, remoteUserNameProblem } from '../../shared/remote-names'
import { REMOTE_KEY_FILE_MAX } from '../../shared/remote-machines'
import { isFinalReach, type ReachState, type SignInMissed } from '../../shared/machine-reach'
import { sshUserFileFor, userFileTakes, userNeedsFile, type SshUserFile } from './ssh-user-file'

export { sshUserFileFor, type SshUserFile }
import { cleanLogHead } from '../log-clean'

/** A host as a saved SSH config names it: its name or address, port and user. */
export interface SshTarget {
  host: string
  port: number
  user: string
}

/** Section 2's patterns: a value that breaks its pattern stops before ssh starts. */
export const TARGET_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$/

/**
 * The user names the session helper takes (2.1.3-beta.30, plan C14, step
 * L5.7), for every machine: the rule runs before the system is
 * known. Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows
 * account name works end to end) made it the shared rule
 * (shared/remote-names.ts remoteUserNameProblem), which the spawn's IPC door
 * and the old path's argv builder ask too: a NEGATIVE list, what Windows
 * forbids in a user name and what no name needs:
 *   - 1 to USER_MAX characters, counted as code points;
 *   - never a control, format (invisible, direction) or line separator
 *     character, nor white space at either end;
 *   - never a dash first (ssh reads it as an option), nor right after white
 *     space: OpenSSH from 9.6 refuses a user name given on its command line
 *     with white space then `-` ("remote username contains invalid
 *     characters"), so such a name is refused here, in the app's words;
 *   - never what Windows forbids in a user name (" / [ ] : ; | = , + * ? < >),
 *     but `\` once inside it (DOMAIN\user) and `@` not first (user@domain);
 *   - never a name of dots alone.
 * So a space inside it, an apostrophe (Sean O'Brien), letters outside ASCII
 * and the other characters Windows allows are taken by the rule. The name is
 * one argument of ssh's after `-l`, with `--` before the host (execArgv;
 * askpass.ts's `ssh -G`); one that ssh refuses there is named in a
 * configuration file of the app's own instead (ssh-user-file.ts), given with
 * -F. ssh starts with no shell, and the name is never part of a command sent
 * to a host nor a value of a script.
 */
/** The most code points a user name may hold. */
export const USER_MAX = REMOTE_USER_MAX

/** Whether `user` is a user name the session helper takes (the shared rule). */
export function userNameFits(user: unknown): user is string {
  return remoteUserNameProblem(user) === null
}

/** targetProblem's words for a user name the shared rule refuses: what a name may hold. */
export const USER_NAME_REFUSED = `its user name is not one the session helper takes (${REMOTE_USER_RULE})`

/** Why this target cannot be handed to ssh, or null when it can. */
export function targetProblem(t: { host?: unknown; port?: unknown; user?: unknown }): string | null {
  if (typeof t.host !== 'string' || !TARGET_RE.test(t.host)) return 'its host name is not one the session helper takes (letters, digits, dots, dashes, colons)'
  if (!userNameFits(t.user)) return USER_NAME_REFUSED
  if (!Number.isInteger(t.port) || (t.port as number) < 1 || (t.port as number) > 65535) return 'its port is not 1 to 65535'
  return null
}

/** The `major.minor` of an `ssh -V` line (`OpenSSH_9.6p1 ...`,
 *  `OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2`), or null. */
export function parseSshVersion(text: string): [number, number] | null {
  const m = /OpenSSH_(?:for_Windows_)?(\d+)\.(\d+)/.exec(text)
  return m ? [Number(m[1]), Number(m[2])] : null
}

const atLeast = (v: [number, number] | null, major: number, minor: number): boolean =>
  !!v && (v[0] > major || (v[0] === major && v[1] >= minor))

/** OpenSSH 10.0 checks a name from a configuration file too. */
export const USER_SSH_10_REFUSED = 'the ssh on this computer (OpenSSH 10.0) refuses this user name even from a configuration file, so this account cannot be reached through it; an ssh before or after 10.0 can reach it'

/** A refused name with a character the app does not write in a file (ssh-user-file.ts userFileTakes). */
export const USER_SSH_REFUSED = 'the ssh on this computer refuses this user name on its command line, and it holds a character the app does not write in a configuration file (a % or a ${ among them), so this account cannot be reached through it'

/** Why the ssh on this computer (null: `ssh -V` gave no version) cannot take this target's
 *  user name, or null: a name it refuses on its command line goes in a file (ssh-user-file.ts). */
export function sshUserProblem(user: string, version: [number, number] | null): string | null {
  if (!userNeedsFile(user, version)) return null
  if (version && version[0] === 10 && version[1] === 0) return USER_SSH_10_REFUSED
  return userFileTakes(user) ? null : USER_SSH_REFUSED
}

/** One fixed option and the ssh version that brought it. */
interface FixedOption { opt: string; since?: [number, number] }

/** Section 2's fixed options for a one-shot exec on a key-only host. */
const FIXED: readonly FixedOption[] = [
  { opt: 'BatchMode=yes' },
  { opt: 'ForwardAgent=no' },
  { opt: 'ForwardX11=no' },
  { opt: 'ForwardX11Trusted=no' },
  { opt: 'GSSAPIDelegateCredentials=no' },
  { opt: 'ClearAllForwardings=yes' },
  { opt: 'Tunnel=no' },
  { opt: 'PermitLocalCommand=no' },
  { opt: 'ControlMaster=no' },
  { opt: 'ControlPath=none' },
  { opt: 'RemoteCommand=none' },
  { opt: 'UpdateHostKeys=no' },
  { opt: 'ConnectTimeout=8' },
  // A dropped link shows as one within about 45 s, so the bridge exec ends.
  { opt: 'ServerAliveInterval=15' },
  { opt: 'ServerAliveCountMax=3' },
  { opt: 'SetEnv=AICC_NONE=1', since: [7, 8] },
  { opt: 'StdinNull=no', since: [8, 7] },
  { opt: 'SessionType=default', since: [8, 7] },
  { opt: 'ForkAfterAuthentication=no', since: [8, 7] },
  { opt: 'EnableEscapeCommandline=no', since: [9, 2] },
]

export interface ExecArgvOptions {
  /** The local ssh's version (`ssh -V`); null leaves every versioned option out. */
  version: [number, number] | null
  /** The machine's first connection (Add): a host key not known yet is
   *  accepted and kept, as a plain SSH tab does; every later exec takes only
   *  the key known then. Not with `password`. */
  firstConnection?: boolean
  /** 2.1.3-beta.26: its config keeps a password, which the
   *  app's askpass answers (./askpass.ts): BatchMode off (it would turn the
   *  askpass off), one password prompt, key and password sign-in only (no
   *  keyboard-interactive prompt, which the askpass would refuse and the
   *  host count as a failed try), and only a host key already known, a
   *  first connection's included, so a password is never sent to a key
   *  seen for the first time. */
  password?: boolean
  /** With firstConnection and password: an askpass that gives no saved
   *  password (a key's passphrase, a password the user types; askpass.ts):
   *  accept-new is kept, as a key config's first connection has it. */
  acceptNew?: boolean
  /** With password: an askpass that gives no saved password, only what the
   *  user types or holds (askpass.ts SignInLease.userOnly). Such an ssh runs
   *  for every step while the user is at the machine, so it keeps the user's
   *  own sign-in methods (GSSAPI, host-based, as their ssh configuration
   *  says) and turns off only keyboard-interactive (USER_ONLY_OPTIONS),
   *  where a saved password's ssh asks for key and password only. */
  userOnly?: boolean
  /** With password and userOnly: no password answer can come to that ssh (the
   *  user is not at the machine and none is held; askpass.ts
   *  SignInLease.noPassword), so it turns password sign-in off
   *  (PasswordAuthentication=no) while BatchMode stays no, so a held
   *  passphrase can still answer: it never reaches a password prompt. */
  noPassword?: boolean
  /** 2.1.3-beta.32 (step L5.5): the machine's own key file, a
   *  path on this computer (SshRunner.keyFile): ssh is given `-i <path>` and
   *  IDENTITIES_ONLY_OPTION, so it signs in with that key alone. The path is
   *  one argument whatever it holds; the app never opens or reads the file.
   *  Absent: the user's own keys and agent, as before. */
  keyFile?: string
  /** The app's own file that names the user (ssh-user-file.ts): given with -F, and no -l. */
  userFile?: string
}

/** The options a password sign-in adds (ExecArgvOptions.password). */
export const PASSWORD_OPTIONS: readonly string[] = ['BatchMode=no', 'NumberOfPasswordPrompts=1', 'PreferredAuthentications=publickey,password']
/** The options an askpass that gives no saved password adds (ExecArgvOptions.userOnly). */
export const USER_ONLY_OPTIONS: readonly string[] = ['BatchMode=no', 'NumberOfPasswordPrompts=1', 'KbdInteractiveAuthentication=no']
/** What a userOnly ssh adds when no password answer can come (ExecArgvOptions.noPassword):
 *  it never reaches a password prompt, where an unanswered askpass would still
 *  end in a password try, sent empty. */
export const NO_PASSWORD_OPTION = 'PasswordAuthentication=no'
/** 2.1.3-beta.32 (step L5.5): what a machine's own key file adds beside its
 *  `-i <path>` (ExecArgvOptions.keyFile): ssh offers that key alone, not
 *  every key the agent holds. */
export const IDENTITIES_ONLY_OPTION = 'IdentitiesOnly=yes'

/** Control, format (invisible), line and paragraph separator characters. */
const KEY_FILE_HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

/**
 * 2.1.3-beta.32 (step L5.5): why a key file's path cannot be
 * given to ssh, or null when it can. A path on this computer, typed or
 * picked by the user; the app never opens, reads or looks for the file, and
 * ssh says what it finds there. It may hold spaces, apostrophes, quotes and
 * letters of any script: it is one argument of ssh's, never part of a
 * command line a shell reads. Refused: no text, one longer than
 * REMOTE_KEY_FILE_MAX, a control, format or line separator character, white
 * space at either end (never what was meant), a dash first (an option's
 * look), and `%` or `${`, which ssh reads in a key file's path as its own
 * tokens and variables (ssh_config(5) TOKENS), so the file it named would
 * not be the one typed.
 */
export function keyFileProblem(path: unknown): string | null {
  if (typeof path !== 'string' || path === '') return 'no key file path was given'
  if (path.length > REMOTE_KEY_FILE_MAX) return `the key file path is over ${REMOTE_KEY_FILE_MAX} characters`
  if (KEY_FILE_HIDDEN.test(path)) return 'the key file path holds a control or invisible character'
  if (path.trim() !== path) return 'the key file path starts or ends with white space'
  if (path.startsWith('-')) return 'the key file path starts with a dash'
  if (path.includes('%') || path.includes('${')) return 'the key file path holds % or ${, which ssh reads as its own'
  return null
}

/**
 * ssh's arguments for one exec of `command` on `target`. Throws when the
 * target breaks its patterns, or a key file its rule (keyFileProblem),
 * before anything starts.
 */
export function checkExecTarget(target: SshTarget, opts: Pick<ExecArgvOptions, 'version' | 'keyFile'>): void {
  const problem = targetProblem(target) ?? sshUserProblem(target.user, opts.version) ?? (opts.keyFile !== undefined ? keyFileProblem(opts.keyFile) : null)
  if (problem) throw new Error(`The machine cannot be reached through the session helper: ${problem}.`)
}

export function execArgv(target: SshTarget, opts: ExecArgvOptions, command: string): string[] {
  checkExecTarget(target, opts)
  if (opts.userFile === undefined && userNeedsFile(target.user, opts.version)) throw new Error('The machine cannot be reached through the session helper: its user name is not given to ssh on its command line.')
  const args = ['-a', '-x', '-T', '-e', 'none']
  if (opts.userFile !== undefined) args.push('-F', opts.userFile)
  for (const f of FIXED) {
    if (opts.password && f.opt === 'BatchMode=yes') continue
    if (!f.since || atLeast(opts.version, f.since[0], f.since[1])) args.push('-o', f.opt)
  }
  if (opts.password) for (const o of opts.userOnly === true ? USER_ONLY_OPTIONS : PASSWORD_OPTIONS) args.push('-o', o)
  if (opts.password && opts.userOnly === true && opts.noPassword === true) args.push('-o', NO_PASSWORD_OPTION)
  // Step L5.5: the machine's own key file, its path one argument after -i.
  if (opts.keyFile !== undefined) args.push('-i', opts.keyFile, '-o', IDENTITIES_ONLY_OPTION)
  args.push('-o', `StrictHostKeyChecking=${opts.firstConnection && (!opts.password || opts.acceptNew === true) ? 'accept-new' : 'yes'}`)
  args.push('-p', String(target.port), ...(opts.userFile === undefined ? ['-l', target.user] : []), '--', target.host, command)
  return args
}

/** The variables an ssh the app starts may see (section 2): this list, never
 *  the app's own environment. The Windows ones let ssh.exe find the user's
 *  profile (its ~/.ssh) and its own files. */
const ENV_ALLOW = [
  'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'SSH_AUTH_SOCK', 'KRB5CCNAME',
  'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMDATA', 'ALLUSERSPROFILE', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES',
  'TEMP', 'TMP', 'COMSPEC', 'PATHEXT', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'OS',
  'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
]

export function sshEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string' && ENV_ALLOW.includes(k.toUpperCase())) out[k] = v
  }
  return out
}

/** A new nonce for one exec: 32 lower-case hex. */
export const newNonce = (): string => randomBytes(16).toString('hex')

/** How a Windows exec's end status was read (plan C1, step L5.7): the
 *  carrier its outer shell's row names, the status the closing step's line
 *  gave (null: no line with the exec's nonce), and ssh's own exit status. */
export interface WindowsStatusReading {
  readonly carrier: StatusCarrier
  readonly line: number | null
  readonly ssh: number | null
}

/** What one exec gave back. */
export interface ExecResult {
  /** ssh's exit status (the remote command's, once it ran), or null when it
   *  was ended by a signal or never started. On a Windows machine
   *  (2.1.3-beta.30), the status readExecStatus read: the closing step's
   *  line's, where its row reads the line. */
  code: number | null
  /** 2.1.3-beta.30 (plan C1): a Windows exec's reading of its status (set
   *  for a script of the Windows table only). Set by the app alone. */
  windowsStatus?: WindowsStatusReading
  /** The signal that ended ssh on this computer (POSIX), when one did. */
  signal?: string
  stdout: string
  /** At most 64 KiB of it (section 12), for the log. */
  stderr: string
  /** It ran past its time and was ended. */
  timedOut: boolean
  /** ssh never started on this computer: no ssh was found, or it failed
   *  before it had a process id. Set by the app alone, never read from
   *  anything ssh or the host printed. */
  notStarted?: true
  /** 2.1.3-beta.26: why the sign-in failed, as the app's
   *  askpass saw it (a password the machine refused, a prompt it did not
   *  answer, a saved password that could not be used, so ssh signed in by
   *  key); only on a Permission denied, or with signInCancelled. Set by the
   *  app alone. */
  signInNote?: string
  /** The app ended ssh itself because the user cancelled (or let time out) a
   *  password question, before ssh could send an empty password (askpass.ts
   *  SignInLease.setAbort). It fails
   *  as a refused sign-in does, with signInNote's words, and is final. Set by
   *  the app alone. */
  signInCancelled?: true
  /** What a failed sign-in was not given, or sent, where the machine's key was not what it refused (machine-reach.ts
   *  SignInMissed). Set by the app alone, from its own askpass. */
  signInMissed?: SignInMissed
  /** runScript's `openWhen` read the exec's answer while it
   *  runs on: it stays open (`code` is null until it ends, and `stdout` is
   *  what it printed up to its answer). Set by the app alone. */
  open?: OpenExec
}

/** An exec that answered and stays open (the anchored hold,
 *  scripts.ts `anchor`). */
export interface OpenExec {
  /** ssh's process id on this computer (the e2e job's). */
  readonly pid: number | undefined
  /** Settles once the exec has ended, with how it ended (`stdout` empty:
   *  what it printed after its answer is not kept). */
  readonly ended: Promise<ExecResult>
  /** Ends it: its standard input ends, so the host's side ends; ssh is ended
   *  on this computer when it has not exited OPEN_EXEC_CLOSE_MS later. */
  close(): void
}

/** How long a closed open exec's ssh has to exit by itself before it is ended. */
export const OPEN_EXEC_CLOSE_MS = 5_000

/** sshFailure's words for an ssh that never started on this computer. A
 *  remote action never reads PATH again, so a change to it takes a restart. */
export const SSH_NOT_STARTED = 'ssh could not be started on this computer (is OpenSSH installed, and is its folder on PATH as a full path? Restart the app after a change to PATH)'

/** The log line for an ssh that never started: the error its start got and
 *  nothing else (no environment, no command line), on one line, bounded. It
 *  tells a blocked ssh.exe from a missing one. */
export function notStartedLogLine(host: string, error: string): string {
  return `[remote-helper] ${host}: ssh could not be started on this computer: ${cleanLogHead(error.replace(/\s+/g, ' ').trim(), 300)}`
}

/** The most standard output a one-shot exec keeps; more ends it. */
export const EXEC_STDOUT_MAX = 2 * 1024 * 1024
/** Standard error kept for the log (section 12): its first 64 KiB. */
export const STDERR_MAX = 64 * 1024
/** 2.1.3-beta.30 (plan C1, step L5.7): standard error's last bytes kept as
 *  well, where a Windows exec's status line is looked for first. */
export const STDERR_TAIL = 1024

/** Standard error as it comes: its first STDERR_MAX characters (`head`, for
 *  the log, as before) and its last STDERR_TAIL bytes (`tail`). */
class StderrKeeper {
  head = ''
  private last = Buffer.alloc(0)
  add(c: Buffer): void {
    if (this.head.length < STDERR_MAX) this.head += c.toString('utf8').slice(0, STDERR_MAX - this.head.length)
    this.last = c.length >= STDERR_TAIL ? Buffer.from(c.subarray(c.length - STDERR_TAIL)) : Buffer.concat([this.last, c]).subarray(-STDERR_TAIL)
  }
  /** What ended it from this computer's side (a spawn error), as before. */
  note(text: string): void {
    this.head += text
  }
  get tail(): string {
    return this.last.toString('utf8')
  }
}

/**
 * An exec's end status as its result says it (plan C1, step L5.7). A POSIX
 * exec's is ssh's own, untouched. A Windows exec's, where its row reads the
 * closing step's line (the exec's own nonce, found anywhere in a line of
 * standard error, its last 1 KiB first, then its first 64 KiB; the last such
 * line counts):
 *   - ssh's own 255, an end by force (a signal, no status) and a status
 *     outside 0 to 255 (ssh ended on this computer) read as they are;
 *   - otherwise the line's status when it is 0 to 254, and 1 for any other
 *     status or for no line, never 0: an exec whose closing step did not
 *     run did not succeed.
 * Where its row reads ssh's status, ssh's status as it is.
 */
export function readExecStatus(
  status: ScriptStatusReading,
  ssh: { code: number | null; signal?: string | null },
  stderrHead: string,
  stderrTail: string,
): { code: number | null; windowsStatus?: WindowsStatusReading } {
  if (status.kind === 'posix') return { code: ssh.code }
  const line = statusLineOf(stderrTail, status.nonce) ?? statusLineOf(stderrHead, status.nonce)
  const windowsStatus: WindowsStatusReading = { carrier: status.carrier, line, ssh: ssh.code }
  if (status.carrier === 'ssh' || ssh.signal || ssh.code === null || ssh.code < 0 || ssh.code > 254) return { code: ssh.code, windowsStatus }
  return { code: line !== null && line >= 0 && line <= 254 ? line : 1, windowsStatus }
}
/** What rc files may print before the first marked line (section 6). */
export const PREAMBLE_MAX = 64 * 1024
/** A one-shot exec, from ssh's start (section 10). */
export const EXEC_TIMEOUT_MS = 60_000

export type SpawnFn = (file: string, args: readonly string[], opts: SpawnOptions) => ChildProcess

/**
 * How ssh is started with a lease's askpass variables (every ssh the app
 * starts for a sign-in: an exec, a bridge, the update flow's ender). 2.1.3-beta.39
 * (lane LEG39, PR 5): an ssh older than 8.4 runs its askpass only when no
 * terminal is attached to it (askpass.ts: the older rule), and Node's
 * `detached: true` gives the child a session of its own, with no controlling
 * terminal even when the app was started from one. Any other lease, and no
 * lease, starts ssh as before.
 */
export function signInSpawnOptions(env: Record<string, string>, lease?: Pick<SignInLease, 'env' | 'noTerminal'> | null): SpawnOptions {
  const own: SpawnOptions = { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...env, ...(lease?.env ?? {}) } }
  return lease?.noTerminal ? { ...own, detached: true } : own
}

/**
 * The local ssh's version, read once and kept for the run, except a version
 * the app cannot sign in with by itself (older than 8.4 where the older
 * askpass rule is not used, a Windows ssh, not probed, `signsInOld` false:
 * Update ssh on its tab, mended by Check): that one, and a version not read (null, or a read that failed), is
 * read again at the next ask, so an ssh the user has just updated is seen
 * without restarting the app (2.1.3-beta.39, lane LEG39, PR 5). Where the older
 * rule signs in with an ssh older than 8.4 (macOS and Linux, `signsInOld`
 * true) its version is no problem and is kept like any other, so no ask starts
 * with an extra `ssh -V`. Two asks at once share one read.
 */
export function keptSshVersion(read: () => Promise<[number, number] | null>, signsInOld: () => boolean = () => false): () => Promise<[number, number] | null> {
  let kept: Promise<[number, number] | null> | null = null
  return () => {
    if (kept) return kept
    const p = read()
    kept = p
    const forget = () => { if (kept === p) kept = null }
    p.then((v) => { if (v === null || (!atLeast(v, ASKPASS_MIN_SSH[0], ASKPASS_MIN_SSH[1]) && !signsInOld())) forget() }, forget)
    return p
  }
}

/** How the remote module starts ssh: tests hand fakes. */
export interface SshRunner {
  /** ssh's absolute path (Windows: the system OpenSSH, found as a plain SSH tab finds it). */
  sshPath(): string
  /** `ssh -V`'s version: kept once read; null (no ssh, or no version read)
   *  is asked again at the next call. */
  version(): Promise<[number, number] | null>
  spawn: SpawnFn
  env(): Record<string, string>
  /** 2.1.3-beta.26: password sign-in for a machine whose
   *  saved config keeps a password (./askpass.ts). Absent: key sign-in only. */
  signIn?: SshSignIn
  /** 2.1.3-beta.32 (step L5.5): the key file of the machine at
   *  `target` (machines.ts keyFileFor: the one Connect was given while its
   *  Connect and Add run, else its record's), which every ssh to it is given
   *  (ExecArgvOptions.keyFile); null: the user's own keys and agent. Absent:
   *  none for any machine. */
  keyFile?(target: SshTarget): string | null
}

/** The key file runScript and openScriptStream give one ssh to `target`
 *  (SshRunner.keyFile); undefined for none, and for a lookup that threw. */
export function keyFileOf(runner: SshRunner, target: SshTarget): string | undefined {
  if (!runner.keyFile) return undefined
  let k: string | null
  try { k = runner.keyFile(target) } catch { k = null }
  return typeof k === 'string' ? k : undefined
}

/** The runner of the real ssh. `keyFile`: each machine's own key file (SshRunner.keyFile). */
export function nodeSshRunner(sshPath: () => string, env: () => NodeJS.ProcessEnv = () => process.env, signIn?: SshSignIn, keyFile?: (target: SshTarget) => string | null): SshRunner {
  // sshPath() throws when no ssh is found (sshProgram), and an `ssh -V`
  // that fails after it started (a kept path gone, its time out) reads no
  // version. Either reads as unknown and is not kept, so the next call
  // reads again (an ssh installed later is found), and an exec meets its
  // own failure at its spawn. A version read is kept for the run, but for
  // one older than 8.4 where the sign-in cannot run with it (keptSshVersion).
  const readVersion = (): Promise<[number, number] | null> => new Promise((resolve) => {
    try {
      execFile(sshPath(), ['-V'], { windowsHide: true, timeout: 10_000, env: sshEnv(env()) }, (_err, stdout, stderr) => {
        resolve(parseSshVersion(`${stderr ?? ''}${stdout ?? ''}`))
      })
    } catch {
      resolve(null)
    }
  })
  return {
    ...(signIn ? { signIn } : {}),
    ...(keyFile ? { keyFile } : {}),
    sshPath,
    version: keptSshVersion(readVersion, () => signIn?.olderRule?.() === true),
    spawn: (file, args, opts) => nodeSpawn(file, args, opts),
    env: () => sshEnv(env()),
  }
}

/** The fields of an exec's end that say how far its ssh got. */
type SshEnd = Pick<ExecResult, 'code' | 'stderr' | 'timedOut' | 'notStarted' | 'signInNote' | 'signInCancelled'> & Partial<Pick<ExecResult, 'stdout'>>

/** One reading of an ssh's end: how far it got (src/shared/machine-reach.ts), and the words sshFailure says for it. */
interface SshReading { state: ReachState; why: string }

/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): how far an exec's ssh got, read from the
 * words ssh said; null when ssh itself did not fail. The one reading of
 * ssh's words: sshFailure and isFinalSshFailure are read off it, and so are
 * the failure openScriptStream rejects with and the answer listKept gives, so
 * that a start, a look and a Check cannot read one text two ways.
 *
 * Only ssh's OWN words, before the reason's colon, say which kind of line it
 * is; the reason after the colon is the system's, and on Windows may be in the
 * user's language, so one this does not know reads as lost, never as a guess.
 * The readings of each text come from tests/unit/remote-helper/machine-reach
 * .test.ts, which holds the exact texts of GitHub's own runners (Windows,
 * Linux, macOS) with the run each came from.
 */
export function reachOf(r: SshEnd): ReachState | null {
  return readSshEnd(r)?.state ?? null
}

function readSshEnd(r: SshEnd): SshReading | null {
  if (r.notStarted) return { state: 'this-pc', why: SSH_NOT_STARTED }
  // The app's own time-out is silence only when no standard output came from
  // the machine: what it had printed there (the launcher's hash line, an rc
  // file's text) says it answered, and then the link was lost, not silent. The
  // words are the same. Only standard output is read: a login banner arrives on
  // standard error, so a machine that showed its banner and then hung still
  // reads silent.
  if (r.timedOut) return { state: r.stdout ? 'lost' : 'silent', why: 'the machine did not answer in time' }
  if (r.signInCancelled) return { state: 'sign-in', why: r.signInNote ?? KEY_SIGN_IN_REFUSED }
  if (r.code !== 255) return null
  return readSshStderr(r.stderr, r.signInNote)
}

/**
 * ssh's "connect to host H port N: <reason>" lines: this computer's own connect() failing, its reason the system's. ssh for Windows says a refusal
 * that came back while it waited for the banner as "banner exchange: Connection to UNKNOWN port -1: <reason>" (run 50554616464, a port nothing listens on).
 */
const CONNECT_LINE = /^(?:[A-Za-z_]+: )*(?:connect to host \S+ port \d+|banner exchange: Connection to \S+ port -?\d+): (.*)$/gm
/**
 * The reasons of a connect line that mean nothing answered: no reply in time,
 * no route, a network that is not there, or this computer's own firewall or a
 * forbidden route turning the packet away.
 */
const NOTHING_ANSWERED = /timed out|No route to host|Network is unreachable|Permission denied/i
const NAME_LINE = /^(?:[A-Za-z_]+: )*Could not resolve hostname /m
/** A jump host's own forwarding failing: the jump was reached, the machine behind it was not. */
const FORWARD_LINE = /^(?:[A-Za-z_]+: )*(?:channel \d+: open failed: |stdio forwarding failed)/m
/** ssh's banner wait ran out: the machine took the connection and said nothing. */
const BANNER_TIMEOUT_LINE = /^(?:Connection timed out during banner exchange|Connection to \S+ (?:port \d+ )?timed out)/m
/**
 * A connection closed or reset with no peer address (port 65535): the
 * connection ssh was given (a user's ProxyCommand's pipe, a jump's channel)
 * closed, and only a local program did. The machine never refused, and what
 * the proxy program said before it is not ssh's own word: its refused, timed
 * out or name-not-known text, and its Permission denied (a connect it was
 * refused, a program it may not run), read as lost. These lines of ssh's own
 * are still read first, as anywhere (a program that IS ssh, a jump host or
 * ssh -W, says them): its own-configuration lines (this-pc) and its host key
 * lines (host-key), both final; its connect, name and banner time-out lines
 * (refused, silent, name), none final; and a refused sign-in in ssh's own form
 * (below), final. A jump's own closed or reset connection (a closing line with
 * its address, a key exchange line) is not among them: with this line after it,
 * it is lost.
 */
const NO_PEER_LINE = /^Connection (?:closed|reset) by UNKNOWN port 65535\b/m
/**
 * A refused sign-in as ssh itself says it: "user@host: Permission denied
 * (methods)." (older ssh says it without the user and the host). With the
 * no-peer line present, it is the only Permission denied that counts as a
 * sign-in: a jump host's refused sign-in is then still final. The user name is
 * printed as it is, so it may hold a space (a Windows account name) or an "@"
 * (a domain account): the host is what follows the last "@", with no space and
 * no "@" in it.
 */
const SIGN_IN_REFUSED_LINE = /(?:^|.@[^\s@]+: )Permission denied \(/m
/**
 * The machine's sshd ended the sign-in because too many keys or passwords were
 * offered ("Received disconnect from X port 22:2: Too many authentication
 * failures"): a refused sign-in, said in ssh's own form, final as the others
 * are, so that tries again do not add to the count the machine keeps.
 */
const TOO_MANY_FAILURES_LINE = /^(?:[A-Za-z_]+: )*Received disconnect from \S+ port \d+:\d+: Too many authentication failures\b/m
/** A key exchange or banner cut short, or a connection closed or reset before the sign-in. */
const CUT_SHORT_LINE = /^(?:(?:[A-Za-z_]+: )*(?:kex_exchange_identification|ssh_exchange_identification): |Connection (?:closed|reset) by \S+ port \d+)/m

function readSshStderr(stderr: string, signInNote?: string): SshReading {
  if (SSH_CONFIG_LINE.test(stderr)) return { state: 'this-pc', why: SSH_OWN_CONFIG }
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr)) return { state: 'host-key', why: 'its host key is not the one known for it (or not known yet): connect to it once with a plain SSH tab, then try again' }
  // A refused sign-in is read outside the connect lines: 'connect to host H
  // port N: Permission denied' is this computer's own firewall or a forbidden
  // route (nothing answered), not a sign-in.
  const connects = [...stderr.matchAll(CONNECT_LINE)].map((m) => m[1])
  // Through a proxy program (the no-peer line) a Permission denied that is not
  // ssh's own form is the program's (nc refused, sh not allowed to run it), not
  // the machine's sign-in: it falls through to lost below.
  const outsideConnects = stderr.replace(CONNECT_LINE, '')
  const signInRefused = NO_PEER_LINE.test(stderr) ? SIGN_IN_REFUSED_LINE.test(outsideConnects) : /Permission denied/i.test(outsideConnects)
  if (signInRefused || TOO_MANY_FAILURES_LINE.test(stderr)) return { state: 'sign-in', why: signInNote ?? KEY_SIGN_IN_REFUSED }
  if (NAME_LINE.test(stderr)) return { state: 'name', why: 'its host name was not found' }
  // A jump that was reached while the machine behind it was not: its closed banner is no refusal of the machine's.
  if (FORWARD_LINE.test(stderr)) return { state: 'lost', why: SSH_NOT_CONNECTED }
  // A refusal says more than a silence (an address that did not answer beside one that said no): the machine was reached.
  if (connects.some((c) => /Connection refused/i.test(c))) return { state: 'refused', why: 'it refused the connection' }
  if (connects.some((c) => NOTHING_ANSWERED.test(c))) return { state: 'silent', why: 'it did not answer' }
  if (BANNER_TIMEOUT_LINE.test(stderr)) return { state: 'silent', why: 'it did not answer' }
  if (NO_PEER_LINE.test(stderr)) return { state: 'lost', why: SSH_NOT_CONNECTED }
  // ssh's own words that the connection was made and then cut short outrank a
  // connect line whose reason this does not know (Windows on Arm says a reset as
  // "kex_exchange_identification: read: Unknown error" and a banner exchange
  // line with the same reason).
  if (CUT_SHORT_LINE.test(stderr)) return { state: 'refused', why: SSH_NOT_CONNECTED }
  return { state: 'lost', why: SSH_NOT_CONNECTED }
}

/** Why an exec's ssh failed, in plain words; null when ssh itself did not fail. */
export function sshFailure(r: SshEnd): string | null {
  return readSshEnd(r)?.why ?? null
}

/** sshFailure's words for an ssh that ended with 255 and said none of the
 *  reasons it names. */
export const SSH_NOT_CONNECTED = 'ssh could not connect to it'

/**
 * 2.1.3-beta.31 (lane L18, fix round): ssh's own lines for a file of this
 * computer's ssh configuration that it stopped at, before it connected to
 * anything, as OpenSSH prints them: a file whose owner or permissions it
 * refuses, an option it does not know (and the line that ends it for that).
 * The app runs ssh with the user's own configuration (no -F), so a file of
 * theirs can stop every step; the machine and the network are not to blame.
 */
const SSH_CONFIG_LINE = /^Bad owner or permissions on |\bline \d+: Bad configuration option|: terminating, \d+ bad configuration options/m

/** sshFailure's words for an ssh stopped by its own configuration file. */
export const SSH_OWN_CONFIG = 'ssh on this computer stopped at one of its own configuration files (usually ~/.ssh/config), before it connected to anything: check that file, then try again'

/**
 * 2.1.3-beta.31 (lane L18): an ssh that ended with 255 saying none of the
 * reasons sshFailure names (it started, did not run out of time, and no
 * password question was cancelled), which sshFailure words SSH_NOT_CONNECTED.
 * ssh's 255 is not always its own: a remote command's exit status of 255 is
 * passed on as it is. Windows' cmd.exe, as a machine's ssh shell, ended the
 * sh probe's command so up to 2.1.3-beta.42, while the probe's text was in it
 * (run 47769726818, both Windows legs: the sshd log starts the session and
 * closes it 34 ms later, and Add said ssh could not connect); with the text
 * on the input it ends with 1. What still comes here: a 255 the machine's own
 * side gives, and an ssh that ends with words sshFailure does not name (a
 * connection closed or reset) or with none (LogLevel QUIET). Add's and Check's
 * probe (machines.ts provision) ask the other system's question then, before
 * anything is said, but for the lines ssh prints only before any session, and a
 * lost connection's line where nothing shows that anything ran there (nothing
 * on standard output, no shell's words); every other step words it as before.
 */
export function sshEndUnexplained(r: Pick<ExecResult, 'code' | 'stderr' | 'timedOut' | 'notStarted' | 'signInNote' | 'signInCancelled'>): boolean {
  return r.code === 255 && sshFailure(r) === SSH_NOT_CONNECTED
}

/** ssh's own lines, past those sshFailure names (its five reasons, and a
 *  timed out line), for a connection it could not make, as OpenSSH prints
 *  them (a function's name and a colon may come first), and ONLY before any
 *  session exists, so nothing on the machine can have run before one: a
 *  connect() error of another kind, a key exchange or banner cut short, and
 *  no algorithm in common. A line of the user's own ssh configuration is not
 *  one (SSH_CONFIG_LINE). */
const SSH_BEFORE_SESSION_LINE = /^(?:[A-Za-z_]+: )*(?:connect to host |kex_exchange_identification: |ssh_exchange_identification: |banner exchange: |Unable to negotiate with )/m

/** ssh's own lines for a connection it could not keep, which it can print
 *  after a session started too, when it loses a connection it had: one closed
 *  or reset, a disconnect the machine sent, and a server that stopped
 *  answering. */
const SSH_LOST_CONNECTION_LINE = /^(?:[A-Za-z_]+: )*(?:Connection (?:closed|reset) by |Connection to \S+ (?:closed by remote host|port \d+: )|Received disconnect from |Disconnected from |Timeout, server \S+ not responding|send disconnect: )/m

/**
 * 2.1.3-beta.31 (lane L18): whether an ssh's standard error holds one of
 * ssh's own lines for a connection it could not make or keep
 * (SSH_BEFORE_SESSION_LINE, SSH_LOST_CONNECTION_LINE). ssh prints such a line
 * for each one at its default log level, and none for a remote command's exit
 * status: an unexplained 255 (sshEndUnexplained) without one is the machine's
 * own end.
 */
export function sshConnectionLine(stderr: string): boolean {
  return SSH_BEFORE_SESSION_LINE.test(stderr) || SSH_LOST_CONNECTION_LINE.test(stderr)
}

/**
 * 2.1.3-beta.31 (lane L18, third round): whether an ssh's standard error
 * holds one of the lines ssh prints only before any session exists
 * (SSH_BEFORE_SESSION_LINE). Nothing on the machine can have run before such
 * a line, so any shell's words beside it (a ProxyCommand that runs through
 * cmd.exe or PowerShell and cannot find its program prints that shell's words
 * on this computer, and ssh then prints a kex_exchange_identification line)
 * came from this computer, never from the machine: the line is ssh's own end
 * whatever else the result holds. The other connection lines
 * (sshConnectionLine) can follow a session that started, so they give way to
 * standard output and to a shell's words.
 */
export function sshBeforeSessionLine(stderr: string): boolean {
  return SSH_BEFORE_SESSION_LINE.test(stderr)
}

/**
 * How ssh ended on this computer, when its exit is not a remote command's: a
 * signal (POSIX), or an exit status no remote command gives (outside 0 to
 * 255; Windows' -1, from a process ended by force, reads 4294967295 unsigned
 * and is printed signed). Null for a remote command's exit (0 to 255), or none.
 * 2.1.3-beta.18 fix round, item 3: such an end was told as the session
 * helper's on the machine. 2.1.3-beta.30 (plan C1, step L5.7): on a Windows
 * machine the machine's own shell can end that way too (a crashed program's
 * status reaches ssh as it is), so such an exit with no status line is
 * worded as either side's.
 */
export function localSshEnd(r: Pick<ExecResult, 'code' | 'signal' | 'windowsStatus'>): string | null {
  if (r.signal) return `ssh ended by ${r.signal}`
  if (r.code === null) return null
  const signed = signedCode(r.code)
  if (signed >= 0 && signed <= 255) return null
  return eitherSide(r) ? `exit ${signed} from ssh on this computer or the machine's own shell` : `ssh exit ${signed}`
}

/** An exit status as Windows means it: read unsigned, printed signed. */
const signedCode = (code: number): number => (code > 0x7fffffff ? code - 0x100000000 : code)

/** A Windows exec that ended with no status line: its exit may be ssh's on
 *  this computer or the machine's own shell's. */
const eitherSide = (r: Pick<ExecResult, 'windowsStatus'>): boolean => r.windowsStatus !== undefined && r.windowsStatus.line === null

/** An exec's exit for a message: how ssh ended on this computer
 *  (localSshEnd), or the remote command's exit status. */
export function exitText(r: Pick<ExecResult, 'code' | 'signal' | 'windowsStatus'>): string {
  return localSshEnd(r) ?? `exit ${r.code ?? 'unknown'}`
}

/** sshFailure's words for a key sign-in the machine did not take. */
export const KEY_SIGN_IN_REFUSED = 'it did not take a key sign-in (for a key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, press Check on the Machines page: the app asks you for it there; a config that keeps a password signs in with it)'

/** An authentication or host key failure (a password question the user
 *  cancelled included), or an ssh stopped by its own configuration file
 *  (2.1.3-beta.31, lane L18): never tried again by itself (section 11). */
export function isFinalSshFailure(r: Pick<ExecResult, 'code' | 'stderr' | 'signInCancelled'>): boolean {
  if (r.signInCancelled === true) return true
  return r.code === 255 && isFinalReach(readSshStderr(r.stderr).state)
}

/**
 * 2.1.3-beta.32 (step L5.5): an ssh that ended
 * because strict host key checking found no key known for the machine
 * ("No ED25519 host key is known for ... Host key verification failed."), as
 * a first look that took a saved password (StrictHostKeyChecking=yes) does on
 * a machine this computer has not met. Not a key that CHANGED or was REVOKED:
 * that refusal stands. Every line OpenSSH says for those, each ending in the
 * same "Host key verification failed.": the changed key's banner, its "has
 * changed" line and the offending key's line; "Host key for X was revoked";
 * the revoked key's own banner ("REVOKED HOST KEY DETECTED") with "The
 * ED25519 host key for X is marked as revoked."; and a key on the user's
 * RevokedHostKeys list ("Host key ED25519 SHA256:... revoked by file ...").
 */
export function hostKeyNotKnown(r: Pick<ExecResult, 'code' | 'stderr'>): boolean {
  if (r.code !== 255 || !/Host key verification failed/i.test(r.stderr)) return false
  return !/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key for \S+ (has changed|was revoked)|Offending \S+ key|REVOKED HOST KEY|is marked as revoked|revoked by file/i.test(r.stderr)
}

/** The askpass of one ssh to `target` (SshRunner.signIn): a lease, or none
 *  (key sign-in as before), with the words a Permission denied of that key
 *  sign-in says when a saved password could not be used. */
async function signInFor(runner: SshRunner, target: SshTarget, version: [number, number] | null, o: LeaseOptions): Promise<{ lease: SignInLease | null; keyNote: string | null; keyMissed?: SignInMissed }> {
  if (!runner.signIn) return { lease: null, keyNote: null }
  const a = await runner.signIn.lease(target, version, o)
  if (a === null) return { lease: null, keyNote: null }
  if ('keyOnly' in a) return { lease: null, keyNote: a.keyOnly, ...(a.missed ? { keyMissed: a.missed } : {}) }
  return { lease: a, keyNote: null }
}

/** A timer for one ssh: when it runs out while that ssh's askpass waits on
 *  the user (a dialog, askpass.ts), it starts again instead of firing, so
 *  the user's typing is not cut off by the exec's own limit. */
function waitingTimer(fire: () => void, ms: number, lease: SignInLease | null): { clear(): void } {
  let t: ReturnType<typeof setTimeout>
  const arm = () => {
    t = setTimeout(() => { if (lease?.waiting?.() === true) arm(); else fire() }, ms)
    t.unref?.()
  }
  arm()
  return { clear: () => clearTimeout(t) }
}

/** The note an ssh's end carries: its lease's, or, for one that signed in by
 *  key, the reason its saved password was not given, on a Permission denied only. */
function endNote(lease: SignInLease | null, keyNote: string | null, code: number | null, stderr: string): string | null {
  if (lease) return lease.end({ code, stderr })
  return keyNote !== null && code === 255 && /Permission denied/i.test(stderr) ? keyNote : null
}

/** What that ssh's sign-in was not given (ExecResult signInMissed), read once its end has been told: a password question the app
 *  ended ssh on was not given, its lease says its own, and one that signed in by key says why its saved password was held. */
function signInMissedBy(lease: SignInLease | null, keyMissed: SignInMissed | undefined, cancelled: boolean): SignInMissed | undefined {
  return cancelled ? 'not-given' : lease ? lease.missed?.() : keyMissed
}

/** 2.1.3-beta.45: the cut of the work under way (an Add's Stop, machines.ts stopAdd): every ssh of that work ends by it,
 *  and none starts after it. */
export const sshCut = new AsyncLocalStorage<AbortSignal>()

/**
 * Run one fixed script on `target` and collect what it prints. Never throws
 * for a failed ssh: the result says how it ended. `stdin`, when given, is
 * written whole and then closed; otherwise standard input closes at once.
 *
 * With `openWhen` (and no `stdin`), standard input stays open,
 * and once what the exec printed reads as its answer (`openWhen` is true of
 * it), the result comes at once, with the exec still running (`open`): its
 * time limit ends there, what it prints after is not kept, and its sign-in
 * ends there too (it signed in: a saved password held for it is let go of
 * and its askpass answers nothing more), not when the exec ends, which may
 * be the tab's life later. An exec that ends first is answered as any other.
 *
 * 2.1.3-beta.30 (plan step L5.1, L5.7): `host` picks the table (absent: the
 * sh one, as before; host-scripts.ts), and a Windows exec's `code` is its
 * status line's (readExecStatus).
 */
export async function runScript(
  runner: SshRunner,
  target: SshTarget,
  script: ScriptName,
  values: readonly string[],
  opts: { firstConnection?: boolean; ownPassword?: boolean; stdin?: Buffer; timeoutMs?: number; stdoutMax?: number; signal?: AbortSignal; openWhen?: (stdout: string) => boolean; host?: ScriptHost } = {},
): Promise<ExecResult> {
  // 2.1.3-beta.45: work that was cut (sshCut) starts no ssh, as if the link to the machine were gone.
  const cut = sshCut.getStore()
  if (cut?.aborted) return { code: null, stdout: '', stderr: '', timedOut: false, notStarted: true }
  // A host read's exec prints its files as hex (2.1.3-beta.18 section 3.2), so it may keep more.
  const stdoutMax = opts.stdoutMax ?? EXEC_STDOUT_MAX
  const { command, status, stdinHead } = hostScriptCommand(script, values, opts.host)
  const version = await runner.version()
  // 2.1.3-beta.32 (step L5.5): the machine's own key file, read once for this ssh.
  const keyFile = keyFileOf(runner, target)
  // The target (and its key file) is checked (throws) before its saved password is read.
  checkExecTarget(target, { version, ...(keyFile !== undefined ? { keyFile } : {}) })
  const { lease, keyNote, keyMissed } = await signInFor(runner, target, version, { ...(opts.firstConnection ? { firstConnection: true } : {}), ...(opts.ownPassword ? { ownPassword: true } : {}) })
  let userFile: SshUserFile | null
  try {
    userFile = await sshUserFileFor(target, version)
  } catch (err) {
    lease?.end({ code: null, stderr: '' })
    return { code: null, stdout: '', stderr: (err as Error).message.slice(0, STDERR_MAX), timedOut: false, notStarted: true }
  }
  const result = await new Promise<ExecResult>((resolve) => {
    let child: ChildProcess
    try {
      const args = execArgv(target, { version, firstConnection: opts.firstConnection, password: lease !== null, acceptNew: lease?.acceptNew === true, userOnly: lease?.userOnly === true, noPassword: lease?.noPassword === true, ...(keyFile !== undefined ? { keyFile } : {}), ...(userFile ? { userFile: userFile.path } : {}) }, command)
      child = runner.spawn(runner.sshPath(), args, signInSpawnOptions(runner.env(), lease))
    } catch (err) {
      lease?.end({ code: null, stderr: '' })
      resolve({ code: null, stdout: '', stderr: (err as Error).message.slice(0, STDERR_MAX), timedOut: false, notStarted: true })
      return
    }
    const out: Buffer[] = []
    let outBytes = 0
    const err = new StderrKeeper()
    let timedOut = false
    let settled = false
    // A password question the user cancels ends this ssh before its askpass
    // answers (askpass.ts SignInLease.setAbort): given no answer it would send
    // an empty password, a failed try on the account.
    let cancelled = false
    lease?.setAbort?.(() => { cancelled = true; try { child.kill() } catch { /* gone */ } })
    const timer = waitingTimer(() => { timedOut = true; try { child.kill() } catch { /* gone */ } }, opts.timeoutMs ?? EXEC_TIMEOUT_MS, lease)
    // 2.1.3-beta.21: a stop (a review's cancel) ends ssh, so the exec closes
    // on the host and what it started there is ended (the run mode, run.rs).
    const stop = () => { try { child.kill() } catch { /* gone */ } }
    const stopOn = opts.signal ?? cut
    if (stopOn?.aborted) stop()
    else stopOn?.addEventListener('abort', stop, { once: true })
    // An open exec's end, once it answered (openWhen).
    let ended: ((r: ExecResult) => void) | undefined
    let signedIn = false
    const answerOpen = () => {
      settled = true
      timer.clear()
      stopOn?.removeEventListener('abort', stop)
      // It answered, so it signed in: its sign-in ends now, and not again at its end.
      signedIn = true
      const note = lease ? lease.end({ code: 0, stderr: err.head }) : null
      const endedP = new Promise<ExecResult>((r) => { ended = r })
      let closing = false
      const open: OpenExec = {
        pid: child.pid,
        ended: endedP,
        close: () => {
          if (closing) return
          closing = true
          try { child.stdin?.end() } catch { /* gone */ }
          const running = () => child.exitCode === null && child.signalCode === null
          if (!running()) return
          const t = setTimeout(() => { try { if (running()) child.kill() } catch { /* gone */ } }, OPEN_EXEC_CLOSE_MS)
          t.unref?.()
          child.once('close', () => clearTimeout(t))
        },
      }
      resolve({ code: null, stdout: Buffer.concat(out).toString('utf8'), stderr: err.head, timedOut: false, open, ...(note ? { signInNote: note } : {}) })
    }
    child.stdout?.on('data', (c: Buffer) => {
      // The machine answered, so ssh has read its files.
      void userFile?.remove()
      // Read on after an open exec's answer, and not kept.
      if (opts.openWhen && settled) return
      outBytes += c.length
      if (outBytes > stdoutMax) { try { child.kill() } catch { /* gone */ } return }
      out.push(c)
      if (opts.openWhen && !settled && opts.openWhen(Buffer.concat(out).toString('utf8'))) answerOpen()
    })
    child.stderr?.on('data', (c: Buffer) => err.add(c))
    const done = (code: number | null, notStarted = false, signal?: string | null) => {
      const end = (stdout: string): ExecResult => {
        const note = signedIn ? null : endNote(lease, keyNote, code, err.head)
        const missed = signedIn ? undefined : signInMissedBy(lease, note === null ? undefined : keyMissed, cancelled)
        const read = readExecStatus(status, { code, signal }, err.head, err.tail)
        return { code: read.code, stdout, stderr: err.head, timedOut, ...(signal ? { signal } : {}), ...(notStarted ? { notStarted: true as const } : {}), ...(note ? { signInNote: note } : {}), ...(cancelled ? { signInCancelled: true as const } : {}), ...(missed ? { signInMissed: missed } : {}), ...(read.windowsStatus ? { windowsStatus: read.windowsStatus } : {}) }
      }
      if (ended) {
        const tell = ended
        ended = undefined
        tell(end(''))
        return
      }
      if (settled) return
      settled = true
      timer.clear()
      stopOn?.removeEventListener('abort', stop)
      resolve(end(Buffer.concat(out).toString('utf8')))
    }
    // A spawn that failed (no process id) never started ssh.
    child.on('error', (e) => { err.note(e.message); done(null, child.pid === undefined) })
    child.on('close', (code, signal) => done(typeof code === 'number' ? code : null, false, signal))
    child.stdin?.on('error', () => { /* ssh ended first: its exit says why */ })
    // 2.1.3-beta.39 (containers under machines): the engine's sudo password line comes first on a
    // container exec's input (host-scripts.ts ScriptContainer), where sudo reads it; never any other exec's.
    // 2.1.3-beta.39 (PR 4): a container exec from a Windows machine reads the fixed script's text first (host-scripts.ts stdinHead), in the same place.
    // 2.1.3-beta.43: the first contact's text goes there too, after the password's line where there is one (execInputHead).
    const first = execInputHead(stdinHead, opts.host)
    const input = first ? (opts.stdin ? Buffer.concat([first, opts.stdin]) : first) : opts.stdin
    // An exec held open for its answer (openWhen, no input of its own) keeps its standard input open after the first line.
    if (opts.openWhen && !opts.stdin) { if (first) child.stdin?.write(first) }
    else if (input) child.stdin?.end(input)
    else child.stdin?.end()
  })
  await userFile?.remove()
  return result
}

/** The marked lines of one exec: `<marker> <nonce> <rest>`, in order. Only
 *  lines carrying `nonce` count; a first one that starts later than
 *  PREAMBLE_MAX bytes into the output does not count either. */
export function markedLines(stdout: string, marker: 'AICC-RESULT' | 'AICC-HASH', nonce: string): string[] {
  const prefix = `${marker} ${nonce} `
  const lines = stdout.split(/\r?\n/)
  const out: string[] = []
  let at = 0
  let first = true
  for (const line of lines) {
    if (line.startsWith(prefix)) {
      if (first && Buffer.byteLength(stdout.slice(0, at), 'utf8') > PREAMBLE_MAX) return []
      first = false
      out.push(line.slice(prefix.length))
    }
    at += line.length + 1
  }
  return out
}

/** A fixed script's result: its `key value` lines, and how it ended
 *  (`end ok`, or `end refused <reason>`). */
export interface ScriptResult {
  values: Map<string, string>
  ok: boolean
  refused: string | null
}

/** A fixed script's `key value` lines before its end line (the first of a
 *  key counts), and the end line's value, or null when none came. The one
 *  reader of that format: readScriptResult takes it whole. With
 *  `endedOnly`, a last line that no line end follows is not read, for an
 *  answer that may have been cut short inside it (a link that dropped): its
 *  last word may be cut, so a size of 2600 would read as 26 (2.1.3-beta.24,
 *  the Check's sweep in machines.ts). */
export function readScriptLines(stdout: string, nonce: string, opts: { endedOnly?: boolean } = {}): { values: Map<string, string>; end: string | null } {
  const text = opts.endedOnly ? stdout.slice(0, stdout.lastIndexOf('\n') + 1) : stdout
  const values = new Map<string, string>()
  let end: string | null = null
  for (const line of markedLines(text, 'AICC-RESULT', nonce)) {
    const space = line.indexOf(' ')
    const key = space < 0 ? line : line.slice(0, space)
    const value = space < 0 ? '' : line.slice(space + 1)
    if (key === 'end') { end = value; break }
    if (!values.has(key)) values.set(key, value)
  }
  return { values, end }
}

/** The refusal word of a script's end line (`ok`, or `refused <reason>`):
 *  null for `ok`, the reason for a refusal, and `unknown` for anything else,
 *  a reason the scripts would not print included. The one reading of it, for
 *  readScriptResult and for the bridge's stream (ExecStream), which reads the
 *  launcher's refusal as it comes. */
export function refusalWord(end: string): string | null {
  return end === 'ok' ? null : (/^refused ([a-z-]{1,40})$/.exec(end)?.[1] ?? 'unknown')
}

export function readScriptResult(stdout: string, nonce: string): ScriptResult | null {
  const { values, end } = readScriptLines(stdout, nonce)
  if (end === null) return null
  const refused = refusalWord(end)
  return { values, ok: refused === null, refused }
}

/** The launcher's hash line (section 13): its state and hex, or null when
 *  there is none for this nonce. Only the first counts. */
export function readHashLine(stdout: string, nonce: string): { state: string; hex: string } | null {
  const line = markedLines(stdout, 'AICC-HASH', nonce)[0]
  if (line === undefined) return null
  const [state, hex = ''] = line.split(' ')
  return { state, hex }
}

/** What the launcher printed after its hash line: the helper's own output. */
export function afterHashLine(stdout: string, nonce: string): string {
  const prefix = `AICC-HASH ${nonce} `
  const at = stdout.indexOf(prefix)
  if (at < 0) return ''
  const nl = stdout.indexOf('\n', at)
  return nl < 0 ? '' : stdout.slice(nl + 1)
}

/** How long ssh has to exit by itself once the host's side has ended, before
 *  a destroyed ExecStream ends it. */
export const EXIT_AFTER_OUTPUT_MS = 2_000

/**
 * A stream over one long exec's pipes (the bridge, plan section A2): what the
 * host prints before the launcher's `AICC-HASH <nonce> ok` line (rc files) is
 * dropped, up to PREAMBLE_MAX bytes, and the bytes after that line are the
 * holder's own (its hello line first, then section 15's frames). Writing goes
 * to ssh's standard input; ending it ends that input; destroying it ends ssh,
 * but once the host's side has ended only after EXIT_AFTER_OUTPUT_MS: ssh
 * closes its output when the host's side ends and exits with the host's
 * status a moment later, and that status says what the host said (a
 * bridge's 3: no holder for the session). The stream ends itself at that
 * output's end, and used to end ssh with it before its exit, so a re-attach
 * that found no holder read as a link not back yet (2.1.3-beta.19 section
 * 1.2, the Rocky host line's finding 1).
 *
 * One thing before the hash line is not dropped: the
 * launcher's own refusal (scripts.ts EXISTING: ~/.aicc or the device folder
 * is not as the app left it), an end line the launcher prints before any
 * hash line and then exits 0. It ends the stream with an error that carries
 * the refusal's word as `refused`, which the caller says in plain words. A
 * hash line that is not ok still ends it as before; only what comes before
 * the hash line counts, so the holder's own output never reads as a refusal.
 */
export class ExecStream extends Duplex {
  private passed = false
  private head = Buffer.alloc(0)
  private ended = false
  private heard = false

  constructor(private readonly child: ChildProcess, private readonly nonce: string, private readonly onHashLine: (state: string, hex: string) => void) {
    // Not half open: once the host's side has ended and been read, the stream
    // ends and closes, as a socket does, so a reader waiting on 'close' (the
    // hello) hears it.
    super({ allowHalfOpen: false })
    child.stdout?.on('data', (c: Buffer) => this.fromHost(c))
    child.stdout?.on('end', () => this.hostEnded())
    child.on('close', () => this.hostEnded())
    child.on('error', (e) => this.destroy(e))
    child.stdin?.on('error', () => { /* ssh ended first */ })
  }

  private fromHost(c: Buffer): void {
    this.heard = true
    if (this.passed) { if (!this.push(c)) this.child.stdout?.pause(); return }
    this.head = Buffer.concat([this.head, c])
    const marker = Buffer.from(`AICC-HASH ${this.nonce} `)
    const ending = Buffer.from(`AICC-RESULT ${this.nonce} end `)
    for (;;) {
      const nl = this.head.indexOf(0x0a)
      if (nl < 0) break
      const line = this.head.subarray(0, nl)
      this.head = this.head.subarray(nl + 1)
      if (line.subarray(0, marker.length).equals(marker)) {
        const [state, hex = ''] = line.subarray(marker.length).toString('utf8').replace(/\r$/, '').split(' ')
        this.onHashLine(state, hex)
        if (state !== 'ok') { this.destroy(new Error(`the helper file on the machine did not pass its hash check (${state})`)); return }
        this.passed = true
        const rest = this.head
        this.head = Buffer.alloc(0)
        if (rest.length > 0) this.push(rest)
        return
      }
      if (line.subarray(0, ending.length).equals(ending)) {
        const refused = refusalWord(line.subarray(ending.length).toString('utf8').replace(/\r$/, ''))
        if (refused !== null) { this.destroy(Object.assign(new Error(`the session helper on the machine refused to start (${refused})`), { refused })); return }
      }
    }
    if (this.head.length > PREAMBLE_MAX) this.destroy(new Error('the machine printed more than 64 KiB before the session helper answered'))
  }

  private hostEnded(): void {
    if (this.ended) return
    this.ended = true
    this.push(null)
  }

  get started(): boolean { return this.passed }

  /** Whether the host's side has sent any byte at all (what an own time-out reads silence by: reachOf). */
  get heardFromHost(): boolean { return this.heard }

  override _read(): void { this.child.stdout?.resume() }

  override _write(chunk: Buffer, _enc: BufferEncoding, cb: (e?: Error | null) => void): void {
    const stdin = this.child.stdin
    if (!stdin || stdin.destroyed) { cb(new Error('the connection to the machine has ended')); return }
    stdin.write(chunk, (e) => cb(e ?? null))
  }

  override _final(cb: (e?: Error | null) => void): void {
    try { this.child.stdin?.end() } catch { /* gone */ }
    cb()
  }

  override _destroy(err: Error | null, cb: (e?: Error | null) => void): void {
    try { this.child.stdin?.destroy() } catch { /* gone */ }
    const child = this.child
    const running = () => child.exitCode === null && child.signalCode === null
    const end = () => { try { if (running()) child.kill() } catch { /* gone */ } }
    if (this.ended && running()) {
      const timer = setTimeout(end, EXIT_AFTER_OUTPUT_MS)
      timer.unref?.()
      child.once('close', () => clearTimeout(timer))
    } else {
      end()
    }
    cb(err)
  }
}

/**
 * Start one long exec of `script` and answer its stream once the launcher's
 * hash line said `ok` (ExecStream). Rejects, with ssh ended, when ssh fails,
 * the hash line says anything else, the launcher refuses before it, or nothing
 * comes within `timeoutMs`. The error carries `final`, and, when ssh never
 * started, `startError`: the error its start got, for the caller's log
 * (notStartedLogLine). A launcher's refusal carries `refused`,
 * the word it printed, for the caller to say in plain words (this file cannot
 * reach machines.ts's refusalText); it is final, as a hash that failed is: the
 * folder is not as the app left it, which no new try mends. A final failure that
 * ssh itself ends on this computer (isFinalSshFailure: a bad line in its
 * configuration, a sign-in refused or cancelled, a host key that does not match)
 * also carries `sshStop`: ssh stopped before the session helper was reached, so
 * there is no answer of the helper's (the caller's FinalError says it was not).
 * 2.1.3-beta.42 (lane REACH41, PR 1): a failure of ssh itself also carries
 * `reach`, how far it got (reachOf); one of the launcher's or the helper's does
 * not, since the machine was reached.
 *
 * 2.1.3-beta.30 (plan step L5.1, L5.7): `host` picks the table (absent: the
 * sh one, as before), and a Windows exec's end status is its status line's
 * (readExecStatus), so a session that is gone still reads as gone (3).
 */
export async function openScriptStream(
  runner: SshRunner,
  target: SshTarget,
  script: ScriptName,
  values: readonly string[],
  nonce: string,
  timeoutMs: number,
  host?: ScriptHost,
): Promise<{ stream: ExecStream; pid: number | undefined; result: Promise<ExecResult> }> {
  const { command, status, stdinHead } = hostScriptCommand(script, values, host)
  const version = await runner.version()
  // 2.1.3-beta.32 (step L5.5): the machine's own key file, as runScript gives it.
  const keyFile = keyFileOf(runner, target)
  checkExecTarget(target, { version, ...(keyFile !== undefined ? { keyFile } : {}) })
  const { lease, keyNote, keyMissed } = await signInFor(runner, target, version, {})
  let child: ChildProcess
  let userFile: SshUserFile | null = null
  try {
    userFile = await sshUserFileFor(target, version)
    const args = execArgv(target, { version, password: lease !== null, userOnly: lease?.userOnly === true, noPassword: lease?.noPassword === true, ...(keyFile !== undefined ? { keyFile } : {}), ...(userFile ? { userFile: userFile.path } : {}) }, command)
    child = runner.spawn(runner.sshPath(), args, signInSpawnOptions(runner.env(), lease))
    // 2.1.3-beta.39: a container exec behind the engine's sudo reads its password line first (runScript's).
    const first = execInputHead(stdinHead, host)
    if (first) child.stdin?.write(first)
  } catch (e) {
    await userFile?.remove()
    lease?.end({ code: null, stderr: '' })
    // No ssh found, or none that could be spawned: nothing started.
    throw Object.assign(new Error(SSH_NOT_STARTED), { final: false, reach: 'this-pc' as const, startError: e instanceof Error ? e.message : String(e) })
  }
  const err = new StderrKeeper()
  // As in runScript: a password question the user cancels ends this ssh first.
  let cancelled = false
  lease?.setAbort?.(() => { cancelled = true; try { child.kill() } catch { /* gone */ } })
  child.stderr?.on('data', (c: Buffer) => err.add(c))
  const result = new Promise<ExecResult>((resolve) => {
    let done = false
    const settle = (code: number | null, notStarted = false, signal?: string | null) => {
      if (done) return
      done = true
      const note = endNote(lease, keyNote, code, err.head)
      const missed = signInMissedBy(lease, note === null ? undefined : keyMissed, cancelled)
      const read = readExecStatus(status, { code, signal }, err.head, err.tail)
      resolve({ code: read.code, stdout: '', stderr: err.head, timedOut: false, ...(signal ? { signal } : {}), ...(notStarted ? { notStarted: true as const } : {}), ...(note ? { signInNote: note } : {}), ...(cancelled ? { signInCancelled: true as const } : {}), ...(missed ? { signInMissed: missed } : {}), ...(read.windowsStatus ? { windowsStatus: read.windowsStatus } : {}) })
    }
    child.on('close', (code, signal) => settle(typeof code === 'number' ? code : null, false, signal))
    // A spawn that failed (no process id) never started ssh.
    child.on('error', (e) => { err.note(e.message); settle(null, child.pid === undefined) })
  }).then(async (r) => { await userFile?.remove(); return r })
  return new Promise((resolve, reject) => {
    let settled = false
    const stream = new ExecStream(child, nonce, (state) => {
      // The machine's side answered, so ssh has read its files.
      void userFile?.remove()
      if (settled || state !== 'ok') return
      settled = true
      timer.clear()
      resolve({ stream, pid: child.pid, result })
    })
    // `final`: no new try will mend it (a sign-in or host key failure, a hash
    // that is not the app's, no holder for the session): section 11.
    const fail = (why: string, final: boolean, startError?: string, refused?: string, sshStop?: boolean, reach?: ReachState, missed?: SignInMissed) => {
      if (settled) return
      settled = true
      timer.clear()
      stream.destroy()
      const no = Object.assign(new Error(why), { final, ...(startError === undefined ? {} : { startError }), ...(refused === undefined ? {} : { refused }), ...(sshStop ? { sshStop: true as const } : {}), ...(reach === undefined ? {} : { reach }), ...(missed === undefined ? {} : { missed }) })
      // A refusal is given once the app's ssh file is gone; a yes is given at once, as the stream is in use from then.
      if (userFile) void userFile.remove().then(() => reject(no))
      else reject(no)
    }
    const timer = waitingTimer(() => fail('the machine did not answer in time', false, undefined, undefined, undefined, stream.heardFromHost ? 'lost' : 'silent'), timeoutMs, lease)
    stream.on('error', (e) => {
      if (child.pid === undefined) fail(SSH_NOT_STARTED, false, e.message, undefined, undefined, 'this-pc')
      else {
        // The launcher's refusal (ExecStream) is final, as a hash check that failed is.
        const refused = (e as { refused?: unknown }).refused
        if (typeof refused === 'string') fail(e.message, true, undefined, refused)
        else fail(e.message, /hash check/.test(e.message))
      }
    })
    // Which side ended: ssh on this computer (killed: the link was cut), or
    // the helper's launcher on the machine (its exit status). On a Windows
    // machine an exit outside 0 to 255 with no status line may be either's.
    const endedWords = (r: ExecResult): string => {
      if (r.code === 3) return 'no session helper holds this session on the machine'
      const local = localSshEnd(r)
      if (local !== null && !r.signal && r.code !== null && eitherSide(r)) return `the ssh link or the machine's own shell ended before the session helper answered (exit ${signedCode(r.code)})`
      return local !== null
        ? `the ssh link on this computer ended before the session helper answered (${local})`
        : `the session helper on the machine ended before it answered (exit ${r.code ?? 'unknown'})`
    }
    void result.then((r) => fail(
      sshFailure(r) ?? endedWords(r),
      isFinalSshFailure(r) || r.code === 3 || r.code === 97,
      r.notStarted ? r.stderr : undefined,
      undefined,
      isFinalSshFailure(r),
      reachOf(r) ?? undefined,
      r.signInMissed,
    ))
  })
}
