/**
 * The leg a live check runs on, and the host's own tools for it (plan
 * 2.1.3-beta.29 section 5.8).
 *
 * The remote-helper-e2e jobs of ci.yml run one leg per host system (a matrix
 * entry each). A live file reads its leg from the environment, never from
 * the host, so a check compares the host's answers with what the leg says
 * they must be:
 *   REMOTE_HELPER_ROW      the leg's row of the helper table, by its id
 *                          (src/main/remote-helper/manifest.ts HOST_HELPER_ROWS);
 *                          the expected system is that row's
 *   REMOTE_HELPER_ARCH     the host's own `uname -m` answer, one of the row's
 *   REMOTE_HELPER_TARGET   the Rust target the leg's helper is built for (the
 *                          device check's other build, on the CI runner only)
 *   REMOTE_HELPER_RC_FILE  the rc file whose line the job's rc step prints
 * In CI (GITHUB_ACTIONS) every one of them must be given: a leg is never
 * guessed there. A host line from a test PC that gives none is read as the
 * one leg every host line had before 2.1.3-beta.29: Linux x86-64, with the
 * line from ~/.bashrc.
 *
 * Nothing here skips a check by system: a leg either runs a file or does
 * not. What differs by system is only the text of a few host commands, the
 * Linux form being the one each check ran before (GNU coreutils, procps,
 * /proc) and the macOS form its BSD counterpart.
 *
 * A Windows leg (plan 2.1.3-beta.30, steps L7.2 and L7.3)
 * is read by windowsLegOf: the same three variables, REMOTE_HELPER_ARCH
 * being the host's PROCESSOR_ARCHITECTURE answer, and its row null until the
 * helper table has one (plan steps L1 and L3). A Windows host has no POSIX
 * shell to run a command line in: its tools (windowsTools) are PowerShell
 * texts that call .NET only, so they run under the Restricted policy the
 * job gives its throwaway accounts, each sent by the check's own ssh in the
 * plan's C1 wrapper (windowsCommand, tests/live/windows-c1.mjs) and read
 * back with readWindowsAnswer. Every value a tool prints is the hex of its
 * UTF-8 bytes, so a path or a name outside ASCII arrives as it is.
 */
import { hostHelperRowById, type HostHelperRow } from '../../src/main/remote-helper/manifest'
import { encode, exitLine, field, newNonce, psq, script, unhex, wrapper } from './windows-c1.mjs'

/** A leg: its row, the host's two answers, and the rc file's line it reads. */
export interface Leg {
  readonly row: HostHelperRow
  /** The host's `uname -s` answer the leg expects: its row's system. */
  readonly os: string
  /** The host's `uname -m` answer the leg expects: one of its row's. */
  readonly arch: string
  /** The rc file the job's rc step writes, as its printed line names it. */
  readonly rcFile: string
}

/** The leg of this run, from `env` (the process's own when not given). */
export function legOf(env: NodeJS.ProcessEnv = process.env): Leg {
  const inCi = env.GITHUB_ACTIONS === 'true'
  const given = (name: string, otherwise: string | null): string => {
    const v = env[name]
    if (v) return v
    if (inCi || otherwise === null) throw new Error(`${name} is not set: the leg's ${name.slice('REMOTE_HELPER_'.length).toLowerCase().replace('_', ' ')} must be given (tests/live/host-tools.ts)`)
    return otherwise
  }
  const id = given('REMOTE_HELPER_ROW', 'linux-x64')
  const row = hostHelperRowById(id)
  if (!row) throw new Error(`REMOTE_HELPER_ROW is ${JSON.stringify(id)}, which is no row of the helper table`)
  const arch = given('REMOTE_HELPER_ARCH', row.arches.length === 1 ? row.arches[0] : null)
  if (!row.arches.includes(arch)) throw new Error(`REMOTE_HELPER_ARCH is ${JSON.stringify(arch)}, which the ${row.id} row does not take (${row.arches.join(', ')})`)
  // A Windows leg has no rc file (its accounts' variables are set by the
  // job's accounts step): nothing is asked for, and its rcFile is empty
  // (lane L7 part 2b's fix round, run 47617824338: the restart and password
  // checks stopped here on both Windows legs).
  return Object.freeze({ row, os: row.os, arch, rcFile: row.os === 'Windows' ? '' : given('REMOTE_HELPER_RC_FILE', '~/.bashrc') })
}

/** The Rust target the leg's helper is built for: given by the leg, never derived. */
export function legTarget(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.REMOTE_HELPER_TARGET
  if (!v) throw new Error('REMOTE_HELPER_TARGET is not set: the leg\'s Rust target must be given (tests/live/host-tools.ts)')
  return v
}

/** The text of the host commands a check runs, for the leg's system. */
export interface HostTools {
  /** Prints `<SHA-256 hex>  <file>` for each file named after it. */
  readonly sha256: string
  /** Prints `<mode in octal> <owner's uid>` for each file named after it. */
  readonly modeAndUid: string
  /** Prints `<mode in octal>` for each file named after it. */
  readonly mode: string
  /** Prints `<owner's name> <mode in octal>` for each file named after it. */
  readonly ownerAndMode: string
  /** Prints `<mode in octal> <size in bytes>` for each file named after it. */
  readonly modeAndSize: string
  /** Lists each process whose command line matches the pattern after it, one a line, its pid first and its command line after. */
  readonly processList: string
  /** Prints the command line of the process whose pid is in `pid` (a shell word, such as `$p`), as one line, its arguments joined by spaces. */
  commandLine(pid: string): string
  /** Prints two lines for the process `pid` of this user: how many sockets of
   *  its own the listing saw, then how many of them listen on TCP. */
  tcpListening(pid: number): string
}

const LINUX_TOOLS: HostTools = Object.freeze({
  sha256: 'sha256sum',
  modeAndUid: "stat -c '%a %u'",
  mode: 'stat -c %a',
  ownerAndMode: "stat -c '%U %a'",
  modeAndSize: "stat -c '%a %s'",
  processList: 'pgrep -a -f',
  commandLine: (pid: string) => `tr "\\0" " " < /proc/${pid}/cmdline`,
  // A listening socket is in state 0A of /proc/net/tcp{,6}, its inode tenth.
  tcpListening: (pid: number) => `ls -l /proc/${pid}/fd | grep -c 'socket:'; for i in $(ls -l /proc/${pid}/fd | sed -n 's/.*socket:\\[\\([0-9]*\\)\\].*/\\1/p'); do awk -v i="$i" '$4=="0A" && $10==i' /proc/net/tcp /proc/net/tcp6; done | wc -l`,
})

const DARWIN_TOOLS: HostTools = Object.freeze({
  sha256: 'shasum -a 256',
  modeAndUid: "stat -f '%Lp %u'",
  mode: 'stat -f %Lp',
  ownerAndMode: "stat -f '%Su %Lp'",
  modeAndSize: "stat -f '%Lp %z'",
  processList: 'pgrep -l -f',
  commandLine: (pid: string) => `ps -o command= -ww -p ${pid}`,
  tcpListening: (pid: number) => `/usr/sbin/lsof -nP -a -p ${pid} -U 2>/dev/null | wc -l; /usr/sbin/lsof -nP -a -p ${pid} -iTCP -sTCP:LISTEN 2>/dev/null | wc -l`,
})

/** The host commands for the leg's system. */
export function hostTools(leg: Leg): HostTools {
  if (leg.os === 'Linux') return LINUX_TOOLS
  if (leg.os === 'Darwin') return DARWIN_TOOLS
  throw new Error(`no host commands for the system ${JSON.stringify(leg.os)}`)
}

// ---------------------------------------------------------------- the restart check's host actions (plan 2.1.3-beta.30, step L7.5.1)

/** A process id: a positive whole number, never a word spliced into a command. */
const pidOf = (pid: number): number => {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error(`a process id is a positive whole number, not ${JSON.stringify(pid)}`)
  return pid
}

/** A file mode: three or four octal digits. */
const modeOf = (mode: string): string => {
  if (!/^[0-7]{3,4}$/.test(mode)) throw new Error(`a mode is three or four octal digits, not ${JSON.stringify(mode)}`)
  return mode
}

/** A name that goes inside a double-quoted word: letters, digits, `.`, `_` and `-` only. */
const plainName = (what: string, s: string): string => {
  if (!/^[A-Za-z0-9._-]+$/.test(s)) throw new Error(`${what} is letters, digits, '.', '_' and '-' only, not ${JSON.stringify(s)}`)
  return s
}

/** The host actions of the restart check (tests/live/remote-restart.live.ts),
 *  each the text of one command its own ssh call sends, with a reader where
 *  the action answers. The POSIX set is the check's own text, moved word for
 *  word; it serves the Linux and macOS legs alike. Step L7.5.2 (lane L7
 *  part 2b's fix round) adds the Windows set: each action's text is the
 *  body of a PowerShell script that calls .NET only (so it runs under the
 *  Restricted policy of step L7.2), which `framed` sends in the plan's C1
 *  wrapper; a file's bytes go inside the script (putFile), never on
 *  standard input, which a script reads unreliably there (fact F4). WMI's
 *  reads (runsWith) answer an administrator account only: the check sends
 *  them as that account. */
export interface HostActions {
  /** A word for the host's shell, quoted so it stays one word. */
  quoted(s: string): string
  /** The command with a line of the check's own (`own`) before its output,
   *  so whatever the logon prints first (an rc file's line) is dropped. */
  framed(own: string, command: string): string
  /** What the command printed after the check's own line; empty when that line did not come back. */
  output(own: string, stdout: string): string
  /** Makes the run's private folder in the home folder, `<prefix>.<random>`,
   *  with `config` and `project` in it, and prints `<folder> <the project folder's real path>`. */
  makeRunFolder(prefix: string): string
  /** Writes standard input to `file`, private to the account, with `mode`. */
  writePrivateFile(file: string, mode: string): string
  /** Whether writePrivateFile's output says the file was written. */
  wroteFile(out: string): boolean
  /** Prints `file`; prints nothing when it cannot be read. */
  readFile(file: string): string
  /** Prints the home folder. */
  readonly homeFolder: string
  /** Whether process `pid` runs with `word` on its command line: never a pid alone. */
  runsWith(pid: number, word: string): string
  /** runsWith's answer: null when the host gave none. */
  readRunsWith(out: string): boolean | null
  /** Lane L15's fix round (run 48189873279): process `pid`'s start time as
   *  the host keeps it (POSIX `ps -o lstart=`, Windows WMI's Win32_Process
   *  CreationDate, which answers an administrator account only, as
   *  runsWith): `PROC-START <time>`, or `PROC-NONE` when no such process
   *  runs. A pid is given again once its process ends; a pid with its start
   *  time names one process (HostProcess, sameProcess). */
  startedAt(pid: number): string
  /** startedAt's answer: the start time; `''` when no such process runs; null when the host gave none. */
  readStartedAt(out: string): string | null
  /** Removes the run's folder and all in it. */
  removeRunFolder(dir: string): string
  /** Removes the file `name` from the home folder. */
  removeFromHome(name: string): string
  /** Step L7.5.2: writes `text` to `file`, private to the account (`mode`
   *  on POSIX; on Windows the run's folder in the profile keeps it the
   *  account's): the command, and the bytes for its standard input. */
  putFile(file: string, mode: string, text: string): { readonly command: string; readonly input: Buffer }
  /** Step L7.5.2: makeRunFolder's answer, the folder and the project
   *  folder's real path; null when it did not come back. */
  readRunFolder(out: string): { readonly dir: string; readonly real: string } | null
  /** Step L7.5.2: runs `program --version` and prints what it answered. */
  programVersion(program: string): string
}

/** A word for a POSIX shell, single-quoted. */
const posixQuoted = (s: string) => `'${s.split("'").join(`'"'"'`)}'`

/** startedAt's answer, on either system: its `PROC-START` line's time (never
 *  empty: the line is read trimmed), `''` for `PROC-NONE`, null for neither
 *  (a `PROC-START` line with no time is neither). */
function readStartedAt(out: string): string | null {
  const lines = out.split(/\r?\n/).map((l) => l.trim())
  const at = lines.find((l) => l.startsWith('PROC-START '))
  if (at !== undefined) return at.slice('PROC-START '.length).trim()
  return lines.includes('PROC-NONE') ? '' : null
}

/** A process on the host, named by its pid AND its start time (startedAt):
 *  a pid alone is given again once its process ends (lane L15's fix round,
 *  run 48189873279: on windows-arm64 the CLI a Restart started had the
 *  earlier CLI's pid, 11208, the earlier one already gone). */
export interface HostProcess {
  readonly pid: number
  /** Its start time as startedAt read it: never empty. */
  readonly start: string
}

/** Whether `a` and `b` are one process: the same pid and the same start
 *  time. A process whose start time was not read is named by its pid alone,
 *  which is refused, never compared. */
export function sameProcess(a: HostProcess, b: HostProcess): boolean {
  for (const p of [a, b]) if (!p.start) throw new Error(`process ${p.pid} has no start time: a pid alone does not name a process`)
  return a.pid === b.pid && a.start === b.start
}

const POSIX_ACTIONS: HostActions = Object.freeze({
  quoted: posixQuoted,
  framed: (own: string, command: string) => `echo ${own}; ${command}`,
  output: (own: string, stdout: string) => {
    const raw = stdout.split('\r\n').join('\n')
    const at = raw.indexOf(`${own}\n`)
    return at >= 0 ? raw.slice(at + own.length + 1) : ''
  },
  makeRunFolder: (prefix: string) => `umask 077; d=$(mktemp -d "$HOME/${plainName('the folder\'s prefix', prefix)}.XXXXXXXX") && mkdir "$d/config" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"`,
  writePrivateFile: (file: string, mode: string) => `umask 077; cat > ${posixQuoted(file)} && chmod ${modeOf(mode)} ${posixQuoted(file)} && echo PUT-OK`,
  wroteFile: (out: string) => out.includes('PUT-OK'),
  readFile: (file: string) => `cat ${posixQuoted(file)} 2>/dev/null`,
  homeFolder: 'printf %s "$HOME"',
  runsWith: (pid: number, word: string) => `if ps -o args= -p ${pidOf(pid)} 2>/dev/null | grep -qF -- ${posixQuoted(word)}; then echo PROC-RUNS; else echo PROC-GONE; fi`,
  readRunsWith: (out: string) => (out.includes('PROC-RUNS') ? true : out.includes('PROC-GONE') ? false : null),
  startedAt: (pid: number) => `s=$(LC_ALL=C ps -o lstart= -p ${pidOf(pid)} 2>/dev/null); if [ -n "$s" ]; then echo "PROC-START $s"; else echo PROC-NONE; fi`,
  readStartedAt,
  removeRunFolder: (dir: string) => `rm -rf -- ${posixQuoted(dir)}`,
  removeFromHome: (name: string) => `rm -f -- "$HOME/${plainName('the file\'s name', name)}"`,
  putFile: (file: string, mode: string, text: string) => Object.freeze({ command: POSIX_ACTIONS.writePrivateFile(file, mode), input: Buffer.from(text) }),
  readRunFolder: (out: string) => {
    const [dir, real] = out.trim().split('\n').pop()?.split(' ') ?? []
    return dir ? Object.freeze({ dir, real: real ?? '' }) : null
  },
  programVersion: (program: string) => `${posixQuoted(program)} --version`,
})

/** A Windows script body's lines, as one text `framed` takes. */
const linesOf = (...l: string[]): string => l.join('\n')
const PROFILE = "[Environment]::GetFolderPath('UserProfile')"

const WINDOWS_ACTIONS: HostActions = Object.freeze({
  quoted: (s: string) => psq(s),
  framed: (own: string, body: string) => windowsCommand([`[Console]::Out.WriteLine(${psq(own)})`, body]).command,
  output: POSIX_ACTIONS.output,
  makeRunFolder: (prefix: string) => linesOf(
    `$r = [IO.Path]::GetRandomFileName().Replace('.', '').Substring(0, 8); $d = [IO.Path]::Combine(${PROFILE}, ${psq(`${plainName('the folder\'s prefix', prefix)}.`)} + $r)`,
    "$null = [IO.Directory]::CreateDirectory([IO.Path]::Combine($d, 'config')); $p = [IO.Directory]::CreateDirectory([IO.Path]::Combine($d, 'project'))",
    `[Console]::Out.WriteLine('AICC-RUNDIR ' + ${hexOf('$d')} + ' ' + ${hexOf('$p.FullName')})`,
  ),
  writePrivateFile: () => { throw new Error('a Windows host is written with putFile: a script reads its standard input unreliably there (fact F4)') },
  wroteFile: POSIX_ACTIONS.wroteFile,
  readFile: (file: string) => `$t = $null; try { $t = [IO.File]::ReadAllText(${psq(file)}, [Text.Encoding]::UTF8) } catch { }; if ($null -ne $t) { [Console]::Out.Write($t) }`,
  homeFolder: `[Console]::Out.Write(${PROFILE})`,
  runsWith: (pid: number, word: string) => linesOf(
    `$r = @([Management.ManagementObjectSearcher]::new('SELECT CommandLine FROM Win32_Process WHERE ProcessId = ${pidOf(pid)}').Get())`,
    `if ($r.Count -gt 0 -and ([string]$r[0]['CommandLine']).Contains(${psq(word)})) { [Console]::Out.WriteLine('PROC-RUNS') } else { [Console]::Out.WriteLine('PROC-GONE') }`,
  ),
  readRunsWith: POSIX_ACTIONS.readRunsWith,
  startedAt: (pid: number) => linesOf(
    `$st = ''; $r = @([Management.ManagementObjectSearcher]::new('SELECT CreationDate FROM Win32_Process WHERE ProcessId = ${pidOf(pid)}').Get()); if ($r.Count -gt 0) { $st = [string]$r[0]['CreationDate'] }`,
    "if ($st -ne '') { [Console]::Out.WriteLine('PROC-START ' + $st) } else { [Console]::Out.WriteLine('PROC-NONE') }",
  ),
  readStartedAt,
  removeRunFolder: (dir: string) => `$d = ${psq(dir)}; if ([IO.Directory]::Exists($d)) { [IO.Directory]::Delete($d, $true) }`,
  removeFromHome: (name: string) => `$f = [IO.Path]::Combine(${PROFILE}, ${psq(plainName('the file\'s name', name))}); if ([IO.File]::Exists($f)) { [IO.File]::Delete($f) }`,
  putFile: (file: string, _mode: string, text: string) => Object.freeze({
    command: `$b = [Convert]::FromBase64String(${psq(Buffer.from(text, 'utf8').toString('base64'))}); [IO.File]::WriteAllBytes(${psq(file)}, $b); [Console]::Out.WriteLine('PUT-OK')`,
    input: Buffer.alloc(0),
  }),
  readRunFolder: (out: string) => {
    const [row] = hexRows(out, 'AICC-RUNDIR')
    return row && row[0] && row[1] ? Object.freeze({ dir: row[0], real: row[1] }) : null
  },
  programVersion: (program: string) => linesOf(
    ...startOf(program, ['--version']),
    '$q.StandardInput.Close(); $o = $q.StandardOutput.ReadToEndAsync(); $e = $q.StandardError.ReadToEndAsync(); [void]$q.WaitForExit(60000); [void]$o.Wait(5000); [void]$e.Wait(5000)',
    'if ($o.IsCompleted) { [Console]::Out.Write($o.Result) }; if ($e.IsCompleted) { [Console]::Out.Write($e.Result) }',
  ),
})

/** The restart check's host actions for the leg's system. */
export function hostActions(leg: Leg): HostActions {
  if (leg.os === 'Linux' || leg.os === 'Darwin') return POSIX_ACTIONS
  if (leg.os === 'Windows') return WINDOWS_ACTIONS
  throw new Error(`no host actions for the system ${JSON.stringify(leg.os)}`)
}

// ---------------------------------------------------------------- Windows (plan 2.1.3-beta.30, step L7.3)

/** The Windows legs: each row's id, the host's own PROCESSOR_ARCHITECTURE
 *  answer it expects, and the Rust target its helper is built for. */
export const WINDOWS_LEGS = Object.freeze({
  'windows-x64': Object.freeze({ arch: 'AMD64', target: 'x86_64-pc-windows-msvc' }),
  'windows-arm64': Object.freeze({ arch: 'ARM64', target: 'aarch64-pc-windows-msvc' }),
})
export type WindowsLegId = keyof typeof WINDOWS_LEGS

/** A Windows leg: its id, the host's two answers, and its row of the helper
 *  table, null while the table has none (plan steps L1 and L3 add them). */
export interface WindowsLeg {
  readonly id: WindowsLegId
  readonly arch: string
  readonly target: string
  readonly row: HostHelperRow | null
}

const isWindowsLegId = (v: unknown): v is WindowsLegId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(WINDOWS_LEGS, v)

/** The Windows leg of this run, from `env`: every variable given and as the
 *  leg's entry says, whether or not its row is built yet. */
export function windowsLegOf(env: NodeJS.ProcessEnv = process.env): WindowsLeg {
  const id = env.REMOTE_HELPER_ROW
  if (!isWindowsLegId(id)) throw new Error(`REMOTE_HELPER_ROW is ${JSON.stringify(id ?? null)}, which is no Windows leg (${Object.keys(WINDOWS_LEGS).join(', ')}; tests/live/host-tools.ts)`)
  const want = WINDOWS_LEGS[id]
  if (env.REMOTE_HELPER_ARCH !== want.arch) throw new Error(`REMOTE_HELPER_ARCH is ${JSON.stringify(env.REMOTE_HELPER_ARCH ?? null)}: the ${id} leg's host answers ${want.arch}`)
  if (env.REMOTE_HELPER_TARGET !== want.target) throw new Error(`REMOTE_HELPER_TARGET is ${JSON.stringify(env.REMOTE_HELPER_TARGET ?? null)}: the ${id} leg's helper is built for ${want.target}`)
  return Object.freeze({ id, arch: want.arch, target: want.target, row: hostHelperRowById(id) })
}

/** A script for the C1 wrapper, and the command that sends it. */
export interface WindowsCommand {
  /** `powershell.exe ... -EncodedCommand <base64>`: the one text ssh is given. */
  readonly command: string
  /** The closing step's nonce: only its `AICC-EXIT` line counts. */
  readonly nonce: string
}

/** The plan's C1 wrapper around a tool's script (`body`, its statements in order). */
export function windowsCommand(body: readonly string[]): WindowsCommand {
  const s = script([...body], { nonce: newNonce() }) as { text: string; nonce: string }
  return Object.freeze({ command: wrapper(encode(s.text)) as string, nonce: s.nonce })
}

/** What cmd.exe reads of a command line: the most any ssh shell of the Windows
 *  rounds takes (PowerShell takes 32,767). The C1 wrapper sends a script as
 *  `-EncodedCommand <base64>`, 8/3 characters of the line for each
 *  character of the script; a line over this is refused ("The command line
 *  is too long.") or cut ("-EncodedCommand ... is not properly encoded"). */
export const COMMAND_LINE_MOST = 8191

/** The longest command line a tool's batch is given by fitToCommandLine: what
 *  is left of COMMAND_LINE_MOST is kept in hand for the shell's own words in
 *  front of the command (`cmd.exe /c`), which windowsCommand does not count. */
export const COMMAND_LINE_BUDGET = 8000

/** `paths` in order, in the fewest batches whose command (windowsCommand of
 *  tool(batch)) is at most `budget` characters: each batch is as long as it
 *  can be, none is empty, and every path is in exactly one. A path that does
 *  not fit alone is an error, not a line cmd.exe would refuse. */
export function fitToCommandLine(tool: (paths: readonly string[]) => readonly string[], paths: readonly string[], budget: number = COMMAND_LINE_BUDGET): string[][] {
  const fits = (batch: readonly string[]): boolean => windowsCommand(tool(batch)).command.length <= budget
  const batches: string[][] = []
  let batch: string[] = []
  for (const p of paths) {
    if (batch.length > 0 && !fits([...batch, p])) {
      batches.push(batch)
      batch = []
    }
    batch.push(p)
    if (!fits(batch)) throw new Error(`a command line of ${budget} characters does not hold even this one path: ${p}`)
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}

/** What came back: the closing step's status (null when its line did not
 *  come back) and what stood in front of that line on standard error. */
export function readWindowsAnswer(stderr: Buffer | string, nonce: string): { readonly status: number | null; readonly inFront: string | null } {
  const line = exitLine(Buffer.isBuffer(stderr) ? stderr : Buffer.from(stderr, 'utf8'), nonce) as { status: number; before: string } | null
  return Object.freeze({ status: line?.status ?? null, inFront: line?.before ?? null })
}

/** Each `<tag> <hex> [<hex> ...]` line of `out`, its columns read back. */
function hexRows(out: Buffer | string, tag: string): string[][] {
  const buf = Buffer.isBuffer(out) ? out : Buffer.from(out, 'utf8')
  return (field(buf, tag) as string[]).map((l) => l.split(' ').map((h) => unhex(h) as string | null).map((v) => v ?? ''))
}

const hexOf = (v: string) => `(Hex ${v})`

/** The Windows tools: each a script body for windowsCommand, with its reader. */
export interface WindowsHostTools {
  /** The host's own answers and the signed-in account: `AICC-HOST <name> <hex>`. */
  readonly hostFacts: readonly string[]
  readHostFacts(out: Buffer | string): { readonly arch: string; readonly osArch: string; readonly os: string; readonly who: string; readonly profile: string; readonly admin: boolean }
  /** Each file's SHA-256 over its bytes: `AICC-SHA256 <hex path> <hex sha256>`. */
  sha256(files: readonly string[]): readonly string[]
  readSha256(out: Buffer | string): ReadonlyMap<string, string>
  /** Each file's size in bytes: `AICC-SIZE <hex path> <hex size>`. */
  size(files: readonly string[]): readonly string[]
  readSize(out: Buffer | string): ReadonlyMap<string, number>
  /** Each path's owner and access list, which Windows keeps instead of a
   *  mode: `AICC-ACL <hex path> <hex owner> <hex SDDL of owner and access>`. */
  ownerAndAccess(paths: readonly string[]): readonly string[]
  readOwnerAndAccess(out: Buffer | string): ReadonlyMap<string, { readonly owner: string; readonly sddl: string }>
  /** Whether process `pid` runs, and its name, from .NET's process list,
   *  which any account reads: `AICC-PROC <hex pid> <hex name>`, the name
   *  empty when no such process runs. */
  process(pid: number): readonly string[]
  readProcess(out: Buffer | string): ReadonlyMap<number, string | null>
  /** The command line of process `pid`, from WMI's Win32_Process:
   *  `AICC-CMDLINE <hex pid> <hex command line>`, empty when no such
   *  process runs. WMI answers an administrator account; a standard
   *  account's ssh logon is refused it ("Access denied", facts run
   *  47488515976), and its script ends through the trap with status 1. */
  commandLine(pid: number): readonly string[]
  readCommandLine(out: Buffer | string): ReadonlyMap<number, string | null>
  /** Plan step L7.4 (lane L7 part 2b): whether each path is a file, a
   *  folder or nothing: `AICC-EXISTS <hex path> <hex file|dir|none>`. */
  exists(paths: readonly string[]): readonly string[]
  readExists(out: Buffer | string): ReadonlyMap<string, 'file' | 'dir' | 'none'>
  /** A file's text, read as UTF-8: `AICC-TEXT <hex path> <hex text>`; null
   *  when it cannot be read (or is empty). */
  text(files: readonly string[]): readonly string[]
  readText(out: Buffer | string): ReadonlyMap<string, string | null>
  /** Every process whose command line holds `word` (letters, digits, `.`,
   *  `_` and `-`), from WMI (an administrator account only, as
   *  commandLine), the script's own powershell.exe left out:
   *  `AICC-PWITH <hex pid> <hex name>`. */
  processesWith(word: string): readonly string[]
  readProcessesWith(out: Buffer | string): ReadonlyArray<{ readonly pid: number; readonly name: string }>
  /** Every process named `name` (its program's name without `.exe`, in any
   *  case), from .NET's process list, which any account reads:
   *  `AICC-PNAMED <hex pid>`. */
  processesNamed(name: string): readonly string[]
  readProcessesNamed(out: Buffer | string): readonly number[]
  /** Ends each process of `tree`, readTree's answer (treeOf: each process
   *  made at or after its parent), 1 to MOST_ENDED of them, each only while
   *  its id still names the process the walk found (WMI, an administrator
   *  account only; beta.36 lane HOSTKILL): `AICC-KILLED <hex pid>` for each
   *  ended, `AICC-SKIPPED <hex pid> <hex reason>` for each not ended (gone,
   *  not opened, its id now another process's, or the kill refused), then,
   *  half a second later, `AICC-LEFT <hex pid>` for each it tried to end
   *  that still runs. */
  killTree(tree: readonly ProcessRow[]): readonly string[]
  readKillTree(out: Buffer | string): { readonly killed: readonly number[]; readonly left: readonly number[]; readonly skipped: ReadonlyArray<{ readonly pid: number; readonly why: string }> }
  /** Lane L7 part 2b's fix round: process `pid` and every process under it
   *  (WMI, an administrator account only). The script prints the host's
   *  process list (`AICC-PROW <hex pid> <hex parent's pid> <hex CreationDate>
   *  <hex name>`); readTree walks it with treeOf, the root first, and
   *  answers nothing when the root is not listed (beta.36 lane HOSTKILL). */
  tree(pid: number): readonly string[]
  readTree(out: Buffer | string, pid: number): readonly ProcessRow[]
  /** processesWith's positive control (an administrator account only): a
   *  cmd.exe started there with `word` on its command line, processesWith's
   *  own text read while it runs (its `AICC-PWITH` lines), then the host's
   *  process list as tree prints it: `AICC-CONTROL <hex pid of that cmd.exe>`.
   *  The script ends nothing (beta.36 lane HOSTKILL): readTree(out, that pid)
   *  is that cmd.exe and what it started, which killTree ends. */
  controlWith(word: string): readonly string[]
  readControl(out: Buffer | string): number | null
  /** `program` started with `args` by .NET (no shell between), `input`
   *  written to its standard input and closed, its end waited for up to `ms`
   *  (then it is killed): `AICC-RUN code|out|err <hex>`, the code empty
   *  when it did not end in time. */
  runWith(program: string, args: readonly string[], input: string, ms: number): readonly string[]
  readRunWith(out: Buffer | string): { readonly code: number | null; readonly out: string; readonly err: string }
  /** `program` started with `args` by .NET, `line` written to its standard
   *  input (left open), then each line it prints read for up to `ms` until
   *  one holds `want`; then its input closed and its end waited for:
   *  `AICC-XLINE <hex line>` for each line read, `AICC-XEND <hex code>` (the
   *  code empty when it did not end in 15 s), `AICC-XERR <hex standard error>`. */
  exchange(program: string, args: readonly string[], line: string, want: string, ms: number): readonly string[]
  readExchange(out: Buffer | string): { readonly lines: readonly string[]; readonly code: number | null; readonly err: string }
}

/** One process of the host's process list (WMI's Win32_Process), as one read
 *  gave it: its id, its parent's id as the list keeps it, its CreationDate
 *  (WMI's DMTF text; null when the list gave none) and its name. A process
 *  whose parent ended keeps that parent's id, which a later process may take. */
export interface ProcessRow {
  readonly pid: number
  readonly parent: number
  readonly created: string | null
  readonly name: string
}

/** WMI's CreationDate: DMTF's local `yyyymmddHHMMSS.mmmmmm` and its offset
 *  from UTC in minutes, sign first. */
const DMTF = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{6})([+-])(\d{3})$/

/** A CreationDate as an instant, in microseconds since 1970 (UTC), its
 *  offset applied (WMI keeps microseconds, as helper/src/start.rs
 *  app_created reads them); null when the text is not one. */
export function createdMicros(created: string | null): number | null {
  const m = created === null ? null : DMTF.exec(created)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number)
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null
  const offset = Number(m[9]) * (m[8] === '-' ? -1 : 1)
  return (Date.UTC(y, mo - 1, d, h, mi, s) - offset * 60_000) * 1000 + Number(m[7])
}

/** Process `root` and every process under it, from one read of the list
 *  (`rows`): the root first, then each one's children in turn. Beta.36 lane
 *  HOSTKILL: a process counts as under its parent only when it was made at
 *  or after it, a tie counting (helper/src/start.rs made_under,
 *  `parent_made <= child_made`). made_under's second bound, a child made no
 *  later than the moment the list was read (`child_made <= listed_at`), is
 *  not needed here: each row's CreationDate comes from the same Win32_Process
 *  query as its ids, so no row is a process made after the list, and killTree
 *  checks each one's CreationDate again through a held handle before it ends
 *  it. One made before its parent names a parent id
 *  that has since passed to a later process (run 48991976750: vctip.exe,
 *  left by the job's cargo build, read under the helper that took its dead
 *  parent's id, and was ended with it). A process whose creation time the
 *  list did not give, or that does not read, is left out with all under it:
 *  it cannot be shown to be under its parent. A root that is not listed, or
 *  has no creation time, answers nothing. */
export function treeOf(rows: readonly ProcessRow[], root: number): ProcessRow[] {
  const made = new Map<ProcessRow, number>()
  for (const r of rows) {
    const t = createdMicros(r.created)
    if (t !== null) made.set(r, t)
  }
  const top = rows.find((r) => r.pid === root)
  if (!top || !made.has(top)) return []
  const tree = [top]
  const seen = new Set([root])
  for (let i = 0; i < tree.length; i++) {
    const parent = tree[i]
    const parentMade = made.get(parent)!
    for (const r of rows) {
      const t = made.get(r)
      if (r.parent !== parent.pid || seen.has(r.pid) || t === undefined || t < parentMade) continue
      seen.add(r.pid)
      tree.push(r)
    }
  }
  return tree
}

/** The host's process list, every process with its id, its parent's id, its
 *  CreationDate and its name: `AICC-PROW <hex pid> <hex parent's pid> <hex
 *  CreationDate> <hex name>` (WMI: an administrator account only). treeOf
 *  walks it here, never in the script. */
const PROCESS_TABLE: readonly string[] = [
  "$all = @([Management.ManagementObjectSearcher]::new('SELECT ProcessId, ParentProcessId, CreationDate, Name FROM Win32_Process').Get())",
  `foreach ($x in $all) { [Console]::Out.WriteLine('AICC-PROW ' + ${hexOf("([string]$x['ProcessId'])")} + ' ' + ${hexOf("([string]$x['ParentProcessId'])")} + ' ' + ${hexOf("([string]$x['CreationDate'])")} + ' ' + ${hexOf("([string]$x['Name'])")}) }`,
]

/** PROCESS_TABLE's answer: each row whose ids read as whole numbers. */
function processRows(out: Buffer | string): ProcessRow[] {
  return hexRows(out, 'AICC-PROW')
    .filter(([p, parent]) => /^\d+$/.test(p ?? '') && /^\d+$/.test(parent ?? ''))
    .map(([p, parent, created, name]) => Object.freeze({ pid: Number(p), parent: Number(parent), created: created ? created : null, name: name ?? '' }))
}

/** The most processes one kill ends: what the live file ends is a holder and
 *  what it runs, or the control's cmd.exe and what it started. A longer tree
 *  means the walk took in something else, and nothing is ended. */
export const MOST_ENDED = 16

/** The lines that end each process of `tree` (treeOf's answer), each only
 *  while its id still names the process the walk found (killTree's body):
 *  its handle opened first, then its CreationDate read again. While that
 *  handle is open the id cannot pass to another process, so a kill through
 *  it ends the process the walk found or nothing. A process gone, not
 *  opened, or whose id now names a process made at another time is skipped,
 *  and the skip is printed with its reason. */
const killTreeOf = (tree: readonly ProcessRow[]): string[] => {
  if (tree.length < 1 || tree.length > MOST_ENDED) throw new Error(`a tree to end is treeOf's answer, 1 to ${MOST_ENDED} processes, not ${tree.length}`)
  for (const p of tree) if (createdMicros(p.created) === null) throw new Error(`process ${p.pid} has no creation time: a pid alone does not name a process to end`)
  return [
    `$kp = [long[]]@(${tree.map((p) => pidOf(p.pid)).join(', ')}); $kc = [string[]]@(${tree.map((p) => psq(p.created ?? '')).join(', ')}); $held = [Collections.Generic.List[Diagnostics.Process]]::new()`,
    "for ($i = 0; $i -lt $kp.Count; $i++) { $n = $kp[$i]; $p = $null; $why = ''",
    "  try { $p = [Diagnostics.Process]::GetProcessById([int]$n); $null = $p.Handle } catch [ArgumentException] { $why = 'gone' } catch { $why = 'not opened: ' + $_.Exception.Message }",
    "  if ($why -eq '') { $r = @([Management.ManagementObjectSearcher]::new('SELECT CreationDate FROM Win32_Process WHERE ProcessId = ' + $n).Get()); if ($r.Count -eq 0) { $why = 'gone' } elseif ([string]$r[0]['CreationDate'] -ne $kc[$i]) { $why = 'id reused: made ' + [string]$r[0]['CreationDate'] } }",
    `  if ($why -eq '') { $held.Add($p); try { $p.Kill(); [Console]::Out.WriteLine('AICC-KILLED ' + ${hexOf('([string]$n)')}) } catch { $why = 'not ended: ' + $_.Exception.Message } }`,
    `  if ($why -ne '') { [Console]::Out.WriteLine('AICC-SKIPPED ' + ${hexOf('([string]$n)')} + ' ' + ${hexOf('$why')}) } }`,
  ]
}

/** A word for a WMI query's LIKE text or a process name: letters, digits,
 *  `.`, `_` and `-` only, so no quote, bracket or wildcard of WQL is in it. */
const wqlWord = (word: string): string => {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(word)) throw new Error(`a word to look for is 1 to 64 letters, digits, '.', '_' or '-', not ${JSON.stringify(word)}`)
  return word
}

/** A wqlWord inside a WQL LIKE text: its `_`, which LIKE reads as any one
 *  character, as the class `[_]`, which matches `_` only. */
const likeWord = (word: string): string => wqlWord(word).split('_').join('[_]')

/** Windows' command line for `args`, each read back as one argument by the
 *  rules a C program's start-up code and CommandLineToArgvW read it with:
 *  an argument with no space, tab or quote as it is; any other in double
 *  quotes, with each run of backslashes before a quote (and before the
 *  closing one) doubled, and each quote after a backslash. */
export function windowsArgLine(args: readonly string[]): string {
  return args.map((a) => {
    if (a !== '' && !/[\s"]/.test(a)) return a
    let out = '"'
    let slashes = 0
    for (const c of a) {
      if (c === '\\') { slashes++; continue }
      if (c === '"') { out += '\\'.repeat(slashes * 2 + 1) + '"'; slashes = 0; continue }
      out += '\\'.repeat(slashes) + c
      slashes = 0
    }
    return `${out}${'\\'.repeat(slashes * 2)}"`
  }).join(' ')
}

/** A program's start by .NET (no shell between), its arguments as one
 *  windowsArgLine, its window hidden, its three streams redirected. */
const startOf = (program: string, args: readonly string[]): string[] => [
  `$s = [Diagnostics.ProcessStartInfo]::new(${psq(program)}, ${psq(windowsArgLine(args))})`,
  '$s.UseShellExecute = $false; $s.CreateNoWindow = $true; $s.RedirectStandardInput = $true; $s.RedirectStandardOutput = $true; $s.RedirectStandardError = $true',
  '$s.StandardOutputEncoding = [Text.UTF8Encoding]::new($false); $s.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)',
  '$q = [Diagnostics.Process]::Start($s)',
]

/** A time to wait, in milliseconds: a whole number from 100 to 600000. */
const msOf = (ms: number): number => {
  if (!Number.isSafeInteger(ms) || ms < 100 || ms > 600_000) throw new Error(`a time to wait is 100 to 600000 ms, not ${JSON.stringify(ms)}`)
  return ms
}

/** processesWith's body: one text for the tool and for its control. */
const WINDOWS_PROCESSES_WITH = (word: string): string[] => [
  `$w = ${psq(likeWord(word))}; $r = @([Management.ManagementObjectSearcher]::new('SELECT ProcessId, Name FROM Win32_Process WHERE CommandLine LIKE ''%' + $w + '%''').Get())`,
  `foreach ($x in $r) { if ([long]$x['ProcessId'] -ne $PID) { [Console]::Out.WriteLine('AICC-PWITH ' + ${hexOf("([string]$x['ProcessId'])")} + ' ' + ${hexOf("([string]$x['Name'])")}) } }`,
]

const WINDOWS_TOOLS: WindowsHostTools = Object.freeze<WindowsHostTools>({
  hostFacts: Object.freeze([
    "$me = [Security.Principal.WindowsIdentity]::GetCurrent()",
    `[Console]::Out.WriteLine('AICC-HOST arch ' + ${hexOf("([Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE'))")})`,
    `[Console]::Out.WriteLine('AICC-HOST osarch ' + ${hexOf('([string][Runtime.InteropServices.RuntimeInformation]::OSArchitecture)')})`,
    `[Console]::Out.WriteLine('AICC-HOST os ' + ${hexOf('([Environment]::OSVersion.VersionString)')})`,
    `[Console]::Out.WriteLine('AICC-HOST who ' + ${hexOf('$me.Name')})`,
    `[Console]::Out.WriteLine('AICC-HOST profile ' + ${hexOf("([Environment]::GetFolderPath('UserProfile'))")})`,
    `[Console]::Out.WriteLine('AICC-HOST admin ' + ${hexOf('([string]([Security.Principal.WindowsPrincipal]::new($me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)))')})`,
  ]),
  readHostFacts(out) {
    // Its first column names the answer in plain ASCII; the second is hex.
    const named = new Map((field(Buffer.isBuffer(out) ? out : Buffer.from(out, 'utf8'), 'AICC-HOST') as string[]).map((l): [string, string] => { const [k, h] = l.split(' '); return [k, (unhex(h) as string | null) ?? ''] }))
    return Object.freeze({ arch: named.get('arch') ?? '', osArch: named.get('osarch') ?? '', os: named.get('os') ?? '', who: named.get('who') ?? '', profile: named.get('profile') ?? '', admin: named.get('admin') === 'True' })
  },
  sha256: (files) => files.map((f) => `$p = ${psq(f)}; $s = [Security.Cryptography.SHA256]::Create(); $f = [IO.File]::OpenRead($p); try { $h = $s.ComputeHash($f) } finally { $f.Dispose() }; [Console]::Out.WriteLine('AICC-SHA256 ' + ${hexOf('$p')} + ' ' + ${hexOf("([BitConverter]::ToString($h).Replace('-', '').ToLowerInvariant())")})`),
  readSha256: (out) => new Map(hexRows(out, 'AICC-SHA256').map(([p, h]) => [p, h])),
  size: (files) => files.map((f) => `$p = ${psq(f)}; [Console]::Out.WriteLine('AICC-SIZE ' + ${hexOf('$p')} + ' ' + ${hexOf('([string][IO.FileInfo]::new($p).Length)')})`),
  readSize: (out) => new Map(hexRows(out, 'AICC-SIZE').map(([p, n]) => [p, Number(n)])),
  ownerAndAccess: (paths) => paths.map((f) => [
    `$p = ${psq(f)}`,
    "if ([IO.Directory]::Exists($p)) { $acl = [IO.Directory]::GetAccessControl($p) } else { $acl = [IO.File]::GetAccessControl($p) }",
    "$o = $acl.GetOwner([Security.Principal.SecurityIdentifier]); try { $o = $o.Translate([Security.Principal.NTAccount]).Value } catch { $o = $o.Value }",
    `[Console]::Out.WriteLine('AICC-ACL ' + ${hexOf('$p')} + ' ' + ${hexOf('$o')} + ' ' + ${hexOf("$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]'Owner, Access')")})`,
  ].join('\n')),
  readOwnerAndAccess: (out) => new Map(hexRows(out, 'AICC-ACL').map(([p, owner, sddl]) => [p, Object.freeze({ owner, sddl })])),
  process: (pid) => [
    `$n = ${pidOf(pid)}; $q = $null; try { $q = [Diagnostics.Process]::GetProcessById($n) } catch [ArgumentException] { }`,
    `if ($null -eq $q) { $name = '' } else { $name = $q.ProcessName }; [Console]::Out.WriteLine('AICC-PROC ' + ${hexOf('([string]$n)')} + ' ' + ${hexOf('$name')})`,
  ],
  readProcess: (out) => new Map(hexRows(out, 'AICC-PROC').map(([p, name]) => [Number(p), name === '' ? null : name])),
  commandLine: (pid) => [
    `$n = ${pidOf(pid)}; $r = @([Management.ManagementObjectSearcher]::new('SELECT CommandLine FROM Win32_Process WHERE ProcessId = ' + $n).Get())`,
    `if ($r.Count -eq 0) { $c = '' } else { $c = [string]$r[0]['CommandLine'] }; [Console]::Out.WriteLine('AICC-CMDLINE ' + ${hexOf('([string]$n)')} + ' ' + ${hexOf('$c')})`,
  ],
  readCommandLine: (out) => new Map(hexRows(out, 'AICC-CMDLINE').map(([p, c]) => [Number(p), c === '' ? null : c])),
  exists: (paths) => paths.map((f) => `$p = ${psq(f)}; if ([IO.Directory]::Exists($p)) { $k = 'dir' } elseif ([IO.File]::Exists($p)) { $k = 'file' } else { $k = 'none' }; [Console]::Out.WriteLine('AICC-EXISTS ' + ${hexOf('$p')} + ' ' + ${hexOf('$k')})`),
  readExists: (out) => new Map(hexRows(out, 'AICC-EXISTS').map(([p, k]): [string, 'file' | 'dir' | 'none'] => [p, k === 'file' || k === 'dir' ? k : 'none'])),
  text: (files) => files.map((f) => `$p = ${psq(f)}; $t = $null; try { $t = [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) } catch { }; [Console]::Out.WriteLine('AICC-TEXT ' + ${hexOf('$p')} + ' ' + ${hexOf('$t')})`),
  readText: (out) => new Map(hexRows(out, 'AICC-TEXT').map(([p, t]): [string, string | null] => [p, t === '' ? null : t])),
  processesWith: (word) => WINDOWS_PROCESSES_WITH(word),
  readProcessesWith: (out) => hexRows(out, 'AICC-PWITH').map(([p, name]) => Object.freeze({ pid: Number(p), name })),
  processesNamed: (name) => [
    `foreach ($q in [Diagnostics.Process]::GetProcessesByName(${psq(wqlWord(name))})) { [Console]::Out.WriteLine('AICC-PNAMED ' + ${hexOf('([string]$q.Id)')}) }`,
  ],
  readProcessesNamed: (out) => hexRows(out, 'AICC-PNAMED').map(([p]) => Number(p)),
  killTree: (tree) => [
    ...killTreeOf(tree),
    '[Threading.Thread]::Sleep(500)',
    `foreach ($p in $held) { $on = $false; try { $on = -not $p.HasExited } catch { }; if ($on) { [Console]::Out.WriteLine('AICC-LEFT ' + ${hexOf('([string]$p.Id)')}) } }`,
  ],
  readKillTree: (out) => Object.freeze({
    killed: hexRows(out, 'AICC-KILLED').map(([p]) => Number(p)),
    left: hexRows(out, 'AICC-LEFT').map(([p]) => Number(p)),
    skipped: hexRows(out, 'AICC-SKIPPED').map(([p, why]) => Object.freeze({ pid: Number(p), why })),
  }),
  tree: (pid) => {
    pidOf(pid)
    return [...PROCESS_TABLE]
  },
  readTree: (out, pid) => treeOf(processRows(out), pidOf(pid)),
  controlWith: (word) => [
    // The word last, after `rem`: cmd.exe reads all of a `rem` line as the
    // comment, `&` too, so a `rem` first ran nothing and the control's
    // cmd.exe had ended before the read (run 47617824338).
    `$cw = ${psq(wqlWord(word))}; $cs = [Diagnostics.ProcessStartInfo]::new([IO.Path]::Combine([Environment]::GetFolderPath('System'), 'cmd.exe'), '/d /c "ping -n 30 127.0.0.1 > nul & rem ' + $cw + '"')`,
    '$cs.UseShellExecute = $false; $cs.CreateNoWindow = $true; $ctl = [Diagnostics.Process]::Start($cs); [Threading.Thread]::Sleep(1000)',
    `[Console]::Out.WriteLine('AICC-CONTROL ' + ${hexOf('([string]$ctl.Id)')})`,
    ...WINDOWS_PROCESSES_WITH(word),
    // Beta.36 lane HOSTKILL: no walk or kill here. The list goes back, the
    // live file walks it (readTree, treeOf) and ends the control with killTree.
    ...PROCESS_TABLE,
  ],
  readControl: (out) => {
    const [row] = hexRows(out, 'AICC-CONTROL')
    return row && /^\d+$/.test(row[0]) ? Number(row[0]) : null
  },
  runWith: (program, args, input, ms) => [
    ...startOf(program, args),
    `$b = [Convert]::FromBase64String(${psq(Buffer.from(input, 'utf8').toString('base64'))}); $q.StandardInput.BaseStream.Write($b, 0, $b.Length); $q.StandardInput.Close()`,
    '$o = $q.StandardOutput.ReadToEndAsync(); $e = $q.StandardError.ReadToEndAsync()',
    `if ($q.WaitForExit(${msOf(ms)})) { $q.WaitForExit(); $code = [string]$q.ExitCode } else { try { $q.Kill() } catch { }; $code = '' }`,
    "[void]$o.Wait(5000); [void]$e.Wait(5000); if ($o.IsCompleted) { $ot = $o.Result } else { $ot = '' }; if ($e.IsCompleted) { $et = $e.Result } else { $et = '' }",
    `[Console]::Out.WriteLine('AICC-RUN code ' + ${hexOf('$code')}); [Console]::Out.WriteLine('AICC-RUN out ' + ${hexOf('$ot')}); [Console]::Out.WriteLine('AICC-RUN err ' + ${hexOf('$et')})`,
  ],
  readRunWith: (out) => {
    const named = new Map((field(Buffer.isBuffer(out) ? out : Buffer.from(out, 'utf8'), 'AICC-RUN') as string[]).map((l): [string, string] => { const [k, h] = l.split(' '); return [k, (unhex(h) as string | null) ?? ''] }))
    const code = named.get('code') ?? ''
    return Object.freeze({ code: /^-?\d+$/.test(code) ? Number(code) : null, out: named.get('out') ?? '', err: named.get('err') ?? '' })
  },
  exchange: (program, args, line, want, ms) => [
    ...startOf(program, args),
    // The line as UTF-8 bytes and `\n`, on the pipe itself: Windows
    // PowerShell's writer for a child's input puts a byte order mark first
    // when the console's code page is UTF-8, and the tool relay drops a line
    // that is not JSON (run 47617824338: no answer to the call).
    `$b = [Convert]::FromBase64String(${psq(Buffer.from(`${line}\n`, 'utf8').toString('base64'))}); $q.StandardInput.BaseStream.Write($b, 0, $b.Length); $q.StandardInput.BaseStream.Flush(); $e = $q.StandardError.ReadToEndAsync()`,
    `$until = [DateTime]::UtcNow.AddMilliseconds(${msOf(ms)}); $want = ${psq(want)}; $got = $false`,
    `while (-not $got -and [DateTime]::UtcNow -lt $until) { $t = $q.StandardOutput.ReadLineAsync(); $left = [int]($until - [DateTime]::UtcNow).TotalMilliseconds; if ($left -lt 1) { $left = 1 }; if (-not $t.Wait($left)) { break }; $l = $t.Result; if ($null -eq $l) { break }; [Console]::Out.WriteLine('AICC-XLINE ' + ${hexOf('$l')}); if ($l.Contains($want)) { $got = $true } }`,
    "$q.StandardInput.Close(); if ($q.WaitForExit(15000)) { $q.WaitForExit(); $code = [string]$q.ExitCode } else { try { $q.Kill() } catch { }; $code = '' }",
    `[Console]::Out.WriteLine('AICC-XEND ' + ${hexOf('$code')}); if ($e.Wait(2000)) { [Console]::Out.WriteLine('AICC-XERR ' + ${hexOf('$e.Result')}) }`,
  ],
  readExchange: (out) => {
    const end = hexRows(out, 'AICC-XEND')[0]?.[0] ?? ''
    return Object.freeze({ lines: hexRows(out, 'AICC-XLINE').map(([l]) => l), code: /^-?\d+$/.test(end) ? Number(end) : null, err: hexRows(out, 'AICC-XERR')[0]?.[0] ?? '' })
  },
})

/** The Windows tools: one set for every Windows leg. */
export function windowsTools(): WindowsHostTools {
  return WINDOWS_TOOLS
}
