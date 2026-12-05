/**
 * The Windows table: the fixed scripts the app runs on a Windows machine
 * (2.1.3-beta.30, plan lane L5, step L5.1; plan sections 4.3 C1, C2 and C3;
 * planning #492 and #530, ADR-030 D10). The sh table (scripts.ts) stays as it
 * is: a machine's flavour picks the table (host-scripts.ts).
 *
 * C1, the command. An exec on a Windows machine runs in its OpenSSH server's
 * DefaultShell (none set: cmd.exe; or Windows PowerShell, PowerShell 7, Git
 * Bash). The command is the same text under every one of them:
 *
 *   powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand <base64>
 *
 * where the base64 is of the script's UTF-16LE text, so only letters, digits,
 * `+ / =`, dashes, dots and spaces reach the outer shell. Every script starts
 * with the same fixed ASCII statement (WINDOWS_FIRST_STATEMENT), so every
 * encoded text starts with the same letters and never with `/`, which Git
 * Bash would rewrite as a path.
 *
 * C1, the end status. Windows PowerShell gives a status other than 0 or 1
 * back as 1 under `-EncodedCommand`, and an outer PowerShell does the same to
 * the inner one's (measured: fact F2, run 47492226127). So the status travels
 * as a line: every script ends through one closing step (`AiccEnd`), which
 * writes `AICC-EXIT <nonce> <status>` to standard error with a .NET call
 * inside a try (a closed standard error changes nothing) and then exits with
 * the status, given to `exit` as 1 when it is outside 0 to 254. Every path
 * ends there: the script's own end (`AiccEnd 0`), a refusal the script
 * printed (0, as the sh table's `no`), and the one error trap (1). The app
 * reads the line (statusLineOf; ssh-exec.ts reads it into the exec's code).
 * F2 showed the line arriving under all four outer shells, in both launch
 * forms, and ssh's own status not carrying the status under either
 * PowerShell, so every row of the form table (WINDOWS_FORMS) reads the line.
 *
 * C2, values in. Windows PowerShell takes no arguments after an encoded
 * command, so one fixed line near the top holds the values as single-quoted
 * literals (`$N = '...'; $D = '...'; ...`). Each value is checked against its
 * own pattern, the existing ones of scripts.ts, and then against one fixed
 * ASCII set (WINDOWS_VALUE_RE: letters, digits and `. _ - , : /`), so no
 * quote, and no look-alike of one from outside ASCII, can reach the line.
 * Host paths are never values: a script builds them on the host.
 *
 * C2, values out. Every value a host reports is printed as the hex of its
 * UTF-8 bytes, lower case (`AiccHex`), so a result line is ASCII whatever the
 * console's code page or the outer shell does; the reader decodes strictly
 * (os-release.ts hexText). Result lines are the sh table's,
 * `AICC-RESULT <nonce> <key> <value>` and `AICC-RESULT <nonce> end ok` or
 * `end refused <word>`, so ssh-exec.ts readScriptResult reads both tables.
 *
 * C3, what a script may call. Language statements and .NET only: no cmdlet
 * is named, and no alias of one (Windows 10 and 11 default to the Restricted
 * execution policy, which can block the script modules' commands; fact F15
 * measured Get-CimInstance blocked there while an encoded script runs). The
 * script's own functions are named `Aicc...`, a name no cmdlet or alias has.
 * The first statements come in a fixed order:
 *
 *   1. stop on error (WINDOWS_FIRST_STATEMENT);
 *   2. the two functions of the closing step, then the one error trap, which
 *      ends through it (a function is defined before anything calls it);
 *   3. progress output off;
 *   4. the language mode check: a restricted mode refuses every .NET call
 *      (fact F8), so it prints its refusal as plain strings before any .NET
 *      call, and its closing line does not come back (the app then reads the
 *      exec as failed, never as done);
 *   5. the console's output encoding, inside a try;
 *   6. the values line;
 *   7. the body;
 *   8. the closing step, `AiccEnd 0`.
 *
 * The nonce is written into steps 2 and 4 as well as the values line, from
 * the same checked value, so the check and the closing step need no variable
 * set before them. A script holds no `exit` but the closing step's.
 *
 * C3, the length budget. cmd.exe took a command of 8152 characters from the
 * host's ssh server and refused one of 8172 (fact F7, a script of 3028
 * characters); a script of WINDOWS_SCRIPT_MAX characters makes a command of
 * 7812, within it. A script over the budget is refused here, before ssh
 * starts.
 *
 * A change from C3's text, recorded for the plan's owner: C3 moves an
 * over-budget script's text to standard input, run by a short fixed loader.
 * No loader is built. F7 found the budget holding (its fallback, the text on
 * standard input, "not needed"), no script of this part is over it (the
 * probe is the longest), and standard input is the upload's, the bridge's
 * and the run mode's own stream (C1): F4 found it right only when written
 * before the script reads, and a helper that inherits the handle (the
 * bridge) cannot follow a loader that has read ahead of it. So every Windows
 * script keeps within the budget, and a step whose work does not fit splits
 * it over more execs, as L5.3's upload in checked chunks does (F4's
 * fallback). A loader, if one is ever needed, is for a script that reads no
 * standard input of its own, on L5.3's reader of it (F4); a script that can
 * do neither is a plan change.
 *
 * Pure: no files, no Electron, nothing read from a host.
 */
import { NONCE_RE } from '../session-helper/protocol'
import { DID_RE, INSTALL_ID_RE, SCRIPT_NAMES, type ScriptName } from './scripts'
import type { WindowsOuterShell } from './host-flavour'

/** The command's fixed start (C1): the base64 of the script follows it. */
export const WINDOWS_COMMAND_PREFIX = 'powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand '

/** Every Windows script's first statement (C1, C3). */
export const WINDOWS_FIRST_STATEMENT = "$ErrorActionPreference = 'Stop'"

/** The most characters a script's text may hold (C3, fact F7). */
export const WINDOWS_SCRIPT_MAX = 2900

/** The longest command cmd.exe took from the host's ssh server (fact F7). */
export const WINDOWS_COMMAND_LIMIT = 8152

/** The one fixed ASCII set a value on the values line may hold (C2), besides
 *  its own pattern: letters, digits and `. _ - , : /`. */
export const WINDOWS_VALUE_RE = /^[A-Za-z0-9._,:/-]*$/

/** The marker of the closing step's line on standard error (C1). */
export const WINDOWS_STATUS_MARKER = 'AICC-EXIT'

/** What carries a Windows exec's end status (C1): the closing step's line, or
 *  ssh's own exit status where a shell's row says the line does not arrive. */
export type StatusCarrier = 'line' | 'ssh'

/** One row of the form table (C1): how a helper is started under that outer
 *  shell (form 1: a plain program statement; form 2: .NET's process start),
 *  and what carries the end status. */
export interface WindowsForm {
  readonly carrier: StatusCarrier
  readonly form: 1 | 2
}

/** The form table, filled from fact F5.1 (forms 1 and 2 both exact under
 *  every outer shell: form 1, the plainer, is taken) and fact F2 (the status
 *  line carries every status under every outer shell; ssh's own status does
 *  not under either PowerShell). */
export const WINDOWS_FORMS: Readonly<Record<WindowsOuterShell, WindowsForm>> = Object.freeze({
  cmd: Object.freeze({ carrier: 'line', form: 1 }),
  powershell: Object.freeze({ carrier: 'line', form: 1 }),
  pwsh: Object.freeze({ carrier: 'line', form: 1 }),
  'git-bash': Object.freeze({ carrier: 'line', form: 1 }),
})

/** The row for a machine whose outer shell is not read yet (the Windows
 *  probe, which reads it): the line, which every measured shell carries. */
export const WINDOWS_FORM_UNREAD: WindowsForm = Object.freeze({ carrier: 'line', form: 1 })

/** The form table's row for an outer shell, or WINDOWS_FORM_UNREAD. */
export function windowsForm(shell?: WindowsOuterShell): WindowsForm {
  return shell !== undefined && Object.prototype.hasOwnProperty.call(WINDOWS_FORMS, shell) ? WINDOWS_FORMS[shell] : WINDOWS_FORM_UNREAD
}

/** One value of a script, after the nonce, device id and install id: its
 *  name for messages, the variable the values line sets, and its pattern. */
export interface WindowsValue {
  readonly name: string
  readonly variable: string
  readonly re: RegExp
}

/** A script of the Windows table: its values after N, D and I, and its body. */
export interface WindowsScriptSpec {
  readonly values: readonly WindowsValue[]
  readonly body: readonly string[]
}

/** The three values every script takes first (as the sh table's do). */
export const WINDOWS_FIRST_VALUES: readonly WindowsValue[] = Object.freeze([
  { name: 'nonce', variable: 'N', re: NONCE_RE },
  { name: 'device id', variable: 'D', re: DID_RE },
  { name: 'install id', variable: 'I', re: INSTALL_ID_RE },
])

/** A PowerShell single-quoted literal of a value already checked against
 *  WINDOWS_VALUE_RE (which holds no quote of any kind). */
const literal = (v: string): string => `'${v}'`

/** The closing step (C1), with the exec's nonce written in: `AiccErr` writes
 *  one line to standard error with .NET, inside a try; `AiccEnd` writes the
 *  status line and exits, with 1 for a status outside 0 to 254. */
function closingStep(nonce: string): string[] {
  return [
    'function AiccErr([string] $t) { try { $b = [Text.Encoding]::UTF8.GetBytes($t + [char]10); $w = [Console]::OpenStandardError(); $w.Write($b, 0, $b.Length); $w.Flush() } catch { } }',
    `function AiccEnd([long] $s) { AiccErr ('${WINDOWS_STATUS_MARKER} ${nonce} ' + $s); if ($s -lt 0 -or $s -gt 254) { $s = 1 }; exit $s }`,
  ]
}

/** The one error trap: the error's words on standard error, then status 1. */
const TRAP = "trap { AiccErr ('AICC-TRAP ' + $_); AiccEnd 1 }"

/** Progress output off: it would write records to the exec's streams. */
const PROGRESS_OFF = "$ProgressPreference = 'SilentlyContinue'"

/** The language mode check (C3, fact F8): plain strings only, before any
 *  .NET call; the mode is the runtime's own word. */
function languageCheck(nonce: string): string {
  return `if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { 'AICC-RESULT ${nonce} language ' + $ExecutionContext.SessionState.LanguageMode; 'AICC-RESULT ${nonce} end refused language-mode'; AiccEnd 0 }`
}

/** The console's output encoding, UTF-8 with no byte order mark, inside a
 *  try: with no console the set fails, and nothing rests on it (C2). */
const ENCODING = 'try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch { }'

/** The body's two helpers (C2): `AiccHex` is a value's UTF-8 bytes in lower
 *  case hex ('' for none); `AiccOut` prints one result line. */
export const WINDOWS_OUT_HELPERS: readonly string[] = Object.freeze([
  "function AiccHex($v) { [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes([string] $v)).Replace('-', '').ToLower() }",
  "function AiccOut([string] $k, [string] $v) { [Console]::Out.WriteLine('AICC-RESULT ' + $N + ' ' + $k + ' ' + $v) }",
])

/** The values line (C2): each value checked against its own pattern and the
 *  fixed ASCII set. Throws, naming the value, when one breaks either. */
export function windowsValuesLine(script: string, spec: Pick<WindowsScriptSpec, 'values'>, values: readonly string[]): string {
  const all = [...WINDOWS_FIRST_VALUES, ...spec.values]
  if (values.length !== all.length) throw new Error(`remote-helper Windows script ${script} takes ${all.length} values, not ${values.length}`)
  return all.map((d, i) => {
    const v = values[i]
    if (typeof v !== 'string' || !d.re.test(v) || !WINDOWS_VALUE_RE.test(v)) throw new Error(`remote-helper Windows script ${script}: the ${d.name} is not one the session helper takes`)
    return `$${d.variable} = ${literal(v)}`
  }).join('; ')
}

/** A script's whole text, in C3's order, joined with line ends. Throws when
 *  a value breaks its pattern or the text is over WINDOWS_SCRIPT_MAX. */
export function buildWindowsScript(script: string, spec: WindowsScriptSpec, values: readonly string[]): string {
  const valuesLine = windowsValuesLine(script, spec, values)
  const nonce = values[0]
  const text = [
    WINDOWS_FIRST_STATEMENT,
    ...closingStep(nonce),
    TRAP,
    PROGRESS_OFF,
    languageCheck(nonce),
    ENCODING,
    valuesLine,
    ...spec.body,
    'AiccEnd 0',
  ].join('\n')
  if (text.length > WINDOWS_SCRIPT_MAX) throw new Error(`remote-helper Windows script ${script} is ${text.length} characters, over the ${WINDOWS_SCRIPT_MAX} its command may hold`)
  return text
}

/** The base64 of a script's UTF-16LE text, as `-EncodedCommand` takes it. */
export function encodeWindowsScript(text: string): string {
  return Buffer.from(text, 'utf16le').toString('base64')
}

/** The command ssh runs for a script's text (C1). */
export function windowsCommandOf(text: string): string {
  return `${WINDOWS_COMMAND_PREFIX}${encodeWindowsScript(text)}`
}

// ── the table ────────────────────────────────────────────────────────────────

/** The variables every program started on a Windows machine needs (plan
 *  C11), by name. The probe reads which of them the ssh logon lacks, never a
 *  value but SystemRoot's; a missing one refuses the Add (step L5.6). */
export const WINDOWS_REQUIRED_NAMES: readonly string[] = Object.freeze([
  'SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'Path', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'TEMP', 'TMP', 'ProgramData', 'ALLUSERSPROFILE', 'ProgramFiles', 'CommonProgramFiles', 'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'OS',
])

/** The CLI names the Windows probe looks for (`L`), given by the caller: at
 *  most four, each a CLI's own command name (scripts.ts CLI_WORD_RE, shorter). */
export const WINDOWS_PROBE_CLIS_RE = /^[a-z][a-z0-9-]{0,15}(?:,[a-z][a-z0-9-]{0,15}){0,3}$/

/** The registry key Windows keeps its own name and build under. */
const WINDOWS_VERSION_KEY = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'

/** That key's values the probe reads, each printed with its own name as its key. */
export const WINDOWS_VERSION_VALUES: readonly string[] = Object.freeze(['ProductName', 'CurrentBuildNumber', 'DisplayVersion', 'InstallationType'])

/** A list of fixed names as one PowerShell string the script splits at its
 *  commas (shorter than a list of quoted names, for the budget). */
const listOf = (names: readonly string[]): string => `'${names.join(',')}'.Split(',')`

const WINDOWS_SPECS = {
  /**
   * What the machine is (2.1.3-beta.30, step L5.2): the Windows probe, the
   * sh probe's counterpart. Writes nothing and starts nothing: every read is
   * a .NET call, a variable or the registry, and a CLI is found by its file
   * alone, never run. It prints, each host value as hex (C2):
   *   - `os Windows`, the probe's own word, and `arch`, the process's
   *     architecture answer (`AMD64`, `ARM64`: plan C8, by equality), with
   *     `arch-machine`, the machine's own (an x64 answer on an arm64 PC is
   *     legitimate: the x64 files run there);
   *   - Windows' name and build (WINDOWS_VERSION_VALUES), for the card
   *     (os-release.ts readProbeRelease);
   *   - the account (`account`), its profile folder (`home`) and its local
   *     application data folder (`local`);
   *   - SystemRoot, the one host value a launch keeps (plan C11), and which
   *     of the required variable names the logon lacks (`missing`, by name
   *     from WINDOWS_REQUIRED_NAMES; Path's value is never read out);
   *   - the OpenSSH server's DefaultShell (`shell`; none set: cmd.exe) and
   *     the inner PowerShell's version (`powershell`). Its language mode is
   *     the check every script makes first, which prints the mode
   *     (`language`) only when it refuses: past it, the mode is FullLanguage;
   *   - for each CLI name in `L`, the first `<name>.exe` or `<name>.cmd` in a
   *     drive folder of the logon's Path, then in `%USERPROFILE%\.local\bin`
   *     and `%APPDATA%\npm` (`cli-<name>`, '' for none), by File.Exists,
   *     which answers false for a name it cannot read.
   * The reader is windows-probe.ts.
   */
  probe: {
    values: [{ name: 'CLI names', variable: 'L', re: WINDOWS_PROBE_CLIS_RE }],
    body: [
      ...WINDOWS_OUT_HELPERS,
      'AiccOut os Windows',
      'AiccOut arch (AiccHex $env:PROCESSOR_ARCHITECTURE)',
      "AiccOut 'arch-machine' (AiccHex ([Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE', 'Machine')))",
      `foreach ($p in ${listOf(WINDOWS_VERSION_VALUES)}) { AiccOut $p (AiccHex ([Microsoft.Win32.Registry]::GetValue('${WINDOWS_VERSION_KEY}', $p, ''))) }`,
      'AiccOut account (AiccHex ([Security.Principal.WindowsIdentity]::GetCurrent().Name))',
      "AiccOut home (AiccHex ([Environment]::GetFolderPath('UserProfile')))",
      "AiccOut local (AiccHex ([Environment]::GetFolderPath('LocalApplicationData')))",
      'AiccOut systemroot (AiccHex $env:SystemRoot)',
      `$m = @(); foreach ($x in ${listOf(WINDOWS_REQUIRED_NAMES)}) { if (![Environment]::GetEnvironmentVariable($x)) { $m += $x } }; AiccOut missing ($m -join ',')`,
      "AiccOut shell (AiccHex ([Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\OpenSSH', 'DefaultShell', '')))",
      'AiccOut powershell (AiccHex $PSVersionTable.PSVersion)',
      "foreach ($a in $L.Split(',')) { $f = ''; foreach ($o in ([string] $env:Path).Split(';') + ($env:USERPROFILE + '\\.local\\bin'), ($env:APPDATA + '\\npm')) { foreach ($e in '.exe', '.cmd') { $q = $o.TrimEnd('\\') + '\\' + $a + $e; if (!$f -and $o -like '?:\\*' -and [IO.File]::Exists($q)) { $f = $q } } }; AiccOut ('cli-' + $a) (AiccHex $f) }",
      'AiccOut end ok',
    ],
  },
} satisfies Partial<Record<ScriptName, WindowsScriptSpec>>

/** A script name the Windows table has. */
export type WindowsScriptName = keyof typeof WINDOWS_SPECS & ScriptName

/** The sh scripts the Windows table does not have yet, each with the plan
 *  step that adds it (2.1.3-beta.30: lane L5's part 2, steps L5.3 and L5.5;
 *  lane L8). A Windows machine asked for one is refused before ssh starts. */
export const WINDOWS_LATER: Readonly<Record<Exclude<ScriptName, WindowsScriptName>, string>> = Object.freeze({
  install: 'part 2 (L5.3)',
  commit: 'part 2 (L5.3)',
  discard: 'part 2 (L5.3)',
  version: 'part 2 (L5.3)',
  selftest: 'part 2 (L5.3)',
  remove: 'part 2 (L5.5)',
  list: 'part 2 (L5.5)',
  hold: 'part 2 (L5.5)',
  anchor: 'part 2 (L5.5)',
  bridge: 'part 2 (L5.5)',
  unsession: 'part 2 (L5.5)',
  sweep: 'part 2 (L5.5)',
  accounts: 'L8.1',
  account: 'L8.1',
  signout: 'L8.1',
  run: 'L8.2',
  reviewread: 'L8.2',
  cliread: 'L8.2',
  reads: 'L8.2',
  field: 'L8.2',
  files: 'L8.2',
  standin: 'L8.3',
  wlsock: 'L8.3',
})

/** Every script the Windows table has, in its order. */
export const WINDOWS_SCRIPT_NAMES = Object.keys(WINDOWS_SPECS) as WindowsScriptName[]

/** Whether the Windows table has `name`. */
export function hasWindowsScript(name: ScriptName): name is WindowsScriptName {
  return (SCRIPT_NAMES as readonly string[]).includes(name) && Object.prototype.hasOwnProperty.call(WINDOWS_SPECS, name)
}

/** A Windows script's spec (for tests). */
export function windowsScriptSpec(name: WindowsScriptName): WindowsScriptSpec {
  return (WINDOWS_SPECS as Record<string, WindowsScriptSpec>)[name]
}

/** A Windows script's text with these values (nonce, device id, install id,
 *  then its own). Throws as buildWindowsScript does. */
export function windowsScriptText(name: WindowsScriptName, values: readonly string[]): string {
  return buildWindowsScript(name, windowsScriptSpec(name), values)
}

/** The command ssh runs for `name` on a Windows machine (C1). Throws, naming
 *  the value, when one breaks its pattern, and when the text is over budget. */
export function windowsScriptCommand(name: WindowsScriptName, values: readonly string[]): string {
  return windowsCommandOf(windowsScriptText(name, values))
}

// ── the status line ──────────────────────────────────────────────────────────

/**
 * The status the closing step's line gives in `text` (standard error), for
 * the exec's own `nonce` only, or null when no such line is there. The line
 * is found anywhere in a line of the text (an outer shell may put words in
 * front of it), and its status is a whole number with nothing after it but
 * white space; the last such line counts.
 */
export function statusLineOf(text: string, nonce: string): number | null {
  if (!NONCE_RE.test(nonce)) return null
  const marker = `${WINDOWS_STATUS_MARKER} ${nonce} `
  let found: number | null = null
  for (const line of text.split('\n')) {
    let at = line.indexOf(marker)
    while (at >= 0) {
      const m = /^(-?[0-9]{1,20})\s*$/.exec(line.slice(at + marker.length))
      if (m) found = Number(m[1])
      at = line.indexOf(marker, at + 1)
    }
  }
  return found
}
