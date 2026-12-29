/**
 * The Windows table: the fixed scripts the app runs on a Windows machine
 * (2.1.3-beta.30, plan lane L5, step L5.1; plan sections 4.3 C1, C2 and C3;
 * ADR-030 D10). The sh table (scripts.ts) stays as it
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
 * it over more execs: part 2's upload takes one exec per file of the row,
 * each read whole by the overlapped reader F4 measured right (W_READER), and
 * a Check's sweep runs `list` first in its own exec. Every script fits in
 * both launch forms with its longest values (the unit tests build each). A
 * loader, if one is ever needed, is for a script that reads no standard
 * input of its own, on that reader; a script that can do neither is a plan
 * change.
 *
 * Lane L8 part 1's fix round (2.1.3-beta.30, plan step L8.2): the host
 * reads of a launch (`reads`) and a review's read (`reviewread`) are each
 * well over the budget, and neither starts a program that takes the exec's
 * standard input, so their text is LOADED (C3). The command is a fixed
 * loader within the budget (W_LOADER), whose values line holds the nonce,
 * the device id, the install id and `J`, the SHA-256 of the script's text.
 * The loader reads that text from standard input as base64 lines with
 * W_READER (as the upload's bytes come), refuses one whose hash is not `J`
 * (`bad-text`: nothing of it runs) and runs it in its own scope. The input
 * the sh table's script takes on standard input goes on the loaded text's
 * own values line instead, as base64url of its bytes (`Q`; C2: a value that
 * needs any other character goes as base64; windowsInputValue), so the same
 * hash binds it. The text that runs is exactly the one the app built, and
 * the same rules hold for it as for every script: its values checked
 * against their patterns and the fixed ASCII set, no cmdlet, no exit of its
 * own, and one way out, the loader's closing step.
 *
 * Pure: no files, no Electron, nothing read from a host.
 */
import { createHash } from 'crypto'
import { HELPER_FOLDER_RE, NONCE_RE, SHA256_RE, SID_RE } from '../session-helper/protocol'
import { ACCOUNT_IDS_RE, ACCOUNT_PROFILE_RE, ACCOUNT_SOURCE_RE, ACCOUNT_SETTINGS_HELD_RE, ACCOUNT_FIRST_RUN_RE, ACCOUNT_SETTINGS_RE, ANCHOR_HELD, CLI_WORD_RE, CLI_WORDS_RE, CARRY_SERVERS_MAX_BYTES, CONFIG_VAR_RE, CONTAINER_ENGINE_RE, CONTAINER_ID_RE, CONTAINER_OPERATION_RE, CONTAINER_SCRIPT_NAME_RE, DID_RE, FIELD_FILE_RE, FIELD_KEY_RE, FIELD_KEYS_RE, FILES_LAYOUT_RE, HOLDER_KIND_RE, PLUGIN_NAMES_RE, CLI_HOME_RE, SKILL_FILES_RE, HOST_READ_MAX, INSTALL_ID_RE, LABEL_RE, PLAIN_NAME_RE, PLAIN_NAMES_RE, REMOTE_AWAY_SECS, REVIEW_READ_MAX, RUN_TIMEOUT_RE, SCRIPT_NAMES, SWEEP_SESSIONS_MAX, type ScriptName } from './scripts'
import type { WindowsOuterShell } from './host-flavour'
import { PLUGIN_SKILLS, PLUGIN_TREE, STAGED_SKILL_MARK } from '../canvas/canvas-plugin-text'
import { MAX_PROJECT_SETTINGS_BYTES } from '../settings-text'
import { CARRY_MAX_BYTES, CARRY_MAX_ENTRIES, CONVERSATION_ID_RE, PROJECT_FOLDER_RE } from '../sessions/carried-journals'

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

/** A script of the Windows table: its values after N, D and I, and its body.
 *  `loaded`: its text goes on standard input, run by the loader (C3,
 *  W_LOADER), its own values on the text's first line. */
export interface WindowsScriptSpec {
  readonly values: readonly WindowsValue[]
  readonly body: readonly string[]
  readonly loaded?: boolean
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
  return valueAssignments(script, spec, values).join('; ')
}

/** Each value's assignment (`$X = '...'`), the first three included, after
 *  windowsValuesLine's checks. */
function valueAssignments(script: string, spec: Pick<WindowsScriptSpec, 'values'>, values: readonly string[]): string[] {
  const all = [...WINDOWS_FIRST_VALUES, ...spec.values]
  if (values.length !== all.length) throw new Error(`remote-helper Windows script ${script} takes ${all.length} values, not ${values.length}`)
  return all.map((d, i) => {
    const v = values[i]
    if (typeof v !== 'string' || !d.re.test(v) || !WINDOWS_VALUE_RE.test(v)) throw new Error(`remote-helper Windows script ${script}: the ${d.name} is not one the session helper takes`)
    return `$${d.variable} = ${literal(v)}`
  })
}

/** Only these characters in a loaded text (C3: its text goes on standard
 *  input as ASCII): printable ASCII and the line end. */
const LOADED_TEXT_RE = /^[\n\x20-\x7e]*$/

/**
 * A loaded script's text (C3), the one its exec sends on standard input:
 * its own values (after N, D and I, which the loader's values line holds)
 * on its first line, each checked as windowsValuesLine checks it, then its
 * body. It holds no closing step of its own: the loader's runs after it.
 * Throws when a value breaks its pattern, when the spec is not a loaded
 * one, or when the text holds a character outside printable ASCII.
 */
export function windowsLoadedText(script: string, spec: WindowsScriptSpec, values: readonly string[]): string {
  if (!spec.loaded) throw new Error(`remote-helper Windows script ${script} is not a loaded one`)
  const own = valueAssignments(script, spec, values).slice(WINDOWS_FIRST_VALUES.length)
  // 2.1.3-beta.30 (lane L8 part 2): a loaded text that starts the helper
  // starts it in form 1, every row's form (C1), whatever the command's row:
  // the text is the loader's to run, and its hash (`J`) pins one text. Its
  // fix round (review NIT): scripts-windows.test.ts fails if a row of
  // WINDOWS_FORMS (or WINDOWS_FORM_UNREAD) is not form 1, so a row moved to
  // form 2 brings this line with it.
  let launches = 0
  const body = spec.body.flatMap((line) => (line === WINDOWS_LAUNCH_MARK ? windowsLaunchLines(1, launches++) : [line]))
  const text = [...(own.length > 0 ? [own.join('; ')] : []), ...body].join('\n')
  if (!LOADED_TEXT_RE.test(text)) throw new Error(`remote-helper Windows script ${script} holds a character outside printable ASCII`)
  return text
}

/** The SHA-256 of a loaded text's bytes (ASCII), lower case hex: the
 *  loader's `J`. */
export const windowsLoadedHash = (text: string): string => createHash('sha256').update(text, 'ascii').digest('hex')

/** A script's whole text, in C3's order, joined with line ends, with its
 *  helper start (WINDOWS_LAUNCH_MARK) in `form` (C1's form table: 1 unless
 *  the machine's outer shell's row says 2). Throws when a value breaks its
 *  pattern or the text is over WINDOWS_SCRIPT_MAX. A loaded script's (C3)
 *  is its loader's text, with the nonce, device id and install id and its
 *  text's hash (windowsLoadedText, windowsLoadedHash). */
export function buildWindowsScript(script: string, spec: WindowsScriptSpec, values: readonly string[], form: 1 | 2 = 1): string {
  if (spec.loaded) return buildWindowsScript(script, W_LOADER_SPEC, [...values.slice(0, WINDOWS_FIRST_VALUES.length), windowsLoadedHash(windowsLoadedText(script, spec, values))], form)
  const valuesLine = windowsValuesLine(script, spec, values)
  const nonce = values[0]
  let launches = 0
  const text = [
    WINDOWS_FIRST_STATEMENT,
    ...closingStep(nonce),
    TRAP,
    PROGRESS_OFF,
    languageCheck(nonce),
    ENCODING,
    valuesLine,
    ...spec.body.flatMap((line) => (line === WINDOWS_LAUNCH_MARK ? windowsLaunchLines(form, launches++) : [line])),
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

// ── part 2's parts (2.1.3-beta.30, steps L5.3 and L5.5) ─────────────────────
//
// The layout on a Windows machine, the sh table's ~/.aicc in the account's
// local application data folder (plan C1, C6): `<local>\aicc\<did>\` holds
// `owner` (`aicc-owner 1 <did> <install id>`, no line end), `helper\<folder>\`
// with the row's three files (aicc-helper.exe, conpty\conpty.dll,
// conpty\OpenConsole.exe), `store\` and `sessions\<sid>\`. The helper keeps
// its store and session files as on every system; a script only reads their
// names. Every folder a script reads or removes is checked first (AiccPv).

/** The three files of a Windows row, by their path in its helper folder on
 *  the machine, in the manifest's order (manifest.ts windowsRow): the helper,
 *  then its two console files. */
export const WINDOWS_HELPER_FILES: readonly string[] = Object.freeze(['aicc-helper.exe', 'conpty\\conpty.dll', 'conpty\\OpenConsole.exe'])

/** The upload's one file a time (install's `E`): a file's own name, the
 *  last part of its WINDOWS_HELPER_FILES path. */
export const WINDOWS_PART_RE = /^(aicc-helper\.exe|conpty\.dll|OpenConsole\.exe)$/


/** A file's SHA-256 as .NET's BitConverter writes it: upper case hex, a
 *  dash between bytes. */
const dotNetHex = (sha256: string): string => sha256.toUpperCase().match(/../g)!.join('-')

/**
 * A launcher's expected hash (`H`, plan section 13): the SHA-256, in lower
 * case hex, of the three files' own SHA-256s in WINDOWS_HELPER_FILES' order,
 * each as .NET's BitConverter writes it, joined by commas, as ASCII. The
 * launcher hashes each of the three files before every start and makes the
 * same; one value keeps the values line within the budget (C3), and a
 * change to any file changes it.
 */
export function windowsLaunchHash(fileHashes: readonly string[]): string {
  if (fileHashes.length !== WINDOWS_HELPER_FILES.length || !fileHashes.every((h) => /^[0-9a-f]{64}$/.test(h))) throw new Error('a Windows launch hash takes the three files\' SHA-256s')
  return createHash('sha256').update(fileHashes.map(dotNetHex).join(','), 'ascii').digest('hex')
}

/** The upload's size, as the sh table's (scripts.ts SIZE_RE). */
const WINDOWS_SIZE_RE = /^[1-9][0-9]{0,8}$/

/** How long commit waits, once, when a file of the folder it replaces or
 *  moves is in use (a session that runs it, or a scanner reading the new
 *  file), before it tries again and then refuses (`file-in-use`). */
export const WINDOWS_IN_USE_WAIT_MS = 3000

/** The bytes of the upload each base64 line carries (plan C1, fact F4's
 *  measured chunk). */
export const WINDOWS_UPLOAD_LINE_BYTES = 3072

/** A file's bytes as install reads them on standard input: base64 lines of
 *  WINDOWS_UPLOAD_LINE_BYTES each, every line ended. */
export function windowsUploadLines(bytes: Uint8Array): Buffer {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const lines: string[] = []
  for (let at = 0; at < b.length; at += WINDOWS_UPLOAD_LINE_BYTES) lines.push(b.subarray(at, at + WINDOWS_UPLOAD_LINE_BYTES).toString('base64'))
  return Buffer.from(lines.map((l) => `${l}\n`).join(''), 'ascii')
}

/** `AiccOut`: one result line, as the probe's (WINDOWS_OUT_HELPERS), with
 *  parameter names no value of a part 2 script has (each shadows the
 *  script's own `$A` and `$B` inside the function only, which reads neither).
 *  A script that prints no result line but its end has none (the budget). */
const W_OUT = "function AiccOut($a,$b){$o.WriteLine('AICC-RESULT '+$N+' '+$a+' '+$b)}"

/** `$o`, the console's writer every part 2 line is printed with, taken
 *  after the header set its encoding (a new encoding makes a new writer);
 *  `AiccPv` and `AiccGo` have their own `$o` inside. `AiccNo`: a refusal,
 *  the sh table's `no`: its end line (`AICC-RESULT <N> end refused <word>`,
 *  as AiccOut prints one), then the closing step with 0. A word is written
 *  quoted (a dash would read as a name). */
const W_NO = "$o=[Console]::Out;function AiccNo($w){$o.WriteLine('AICC-RESULT '+$N+' end refused '+$w);AiccEnd 0}"

/**
 * `AiccPv`'s two patterns over a folder's security descriptor in SDDL (its
 * owner and access list, `O:<owner>D:<flags>(<ace>)...`), once the
 * account's own SID in it is written `LA`: every entry for SYSTEM (SY), the
 * Administrators group (BA), the machine's built-in administrator or the
 * account (LA; SDDL writes the built-in administrator's SID so itself, and
 * it is a member of BA) or CREATOR OWNER (CO) is dropped, and what is left
 * must be the owner one of the first three, the list's flags (P, AI, AR:
 * never NO_ACCESS_CONTROL, which lets anyone in and holds a character
 * outside A to Z), and deny entries alone. An entry this does not read (one
 * with a condition in brackets) fails it, as does any other account or
 * group, and a SID that only starts with the account's (it reads `LA`
 * with more after it).
 */
export const WINDOWS_PRIVATE_DROP = String.raw`\([^)]*;(SY|BA|LA|CO)\)`
export const WINDOWS_PRIVATE_LEFT = String.raw`^O:(SY|BA|LA)D:[A-Z]*(\([OX]?D;[^)]*\))*$`

/**
 * `AiccPv`: a private folder of the account's (plan section 9, item 3; the
 * sh table's `pv`), by .NET alone: a real folder, not a link or junction
 * (no reparse point), owned by the account, by SYSTEM or by the
 * Administrators group (an elevated account's new folders are, fact F9),
 * with an access list that lets no one else in (WINDOWS_PRIVATE_DROP and
 * WINDOWS_PRIVATE_LEFT). `$u` is the account's own SID. The sections read
 * are the owner and the access list (4 + 2).
 */
const W_PRIVATE = [
  // The account's SecurityIdentifier; -creplace reads it as its text (S-1-5-...).
  '$u=[Security.Principal.WindowsIdentity]::GetCurrent().User',
  // Attributes: a real folder (16) that is no reparse point (1024); a path that is not there reads -1.
  `function AiccPv($p){$o=[IO.DirectoryInfo]$p;($o.Attributes -band 1040) -eq 16 -and ($o.GetAccessControl().GetSecurityDescriptorSddlForm(6) -creplace $u,'LA' -creplace '${WINDOWS_PRIVATE_DROP}') -cmatch '${WINDOWS_PRIVATE_LEFT}'}`,
]

/** `$B`, the aicc folder in the account's local application data folder (a
 *  drive path, or the script refuses); `$A`, the device folder. */
const W_LAYOUT =
  // 28: Environment.SpecialFolder.LocalApplicationData.
  String.raw`$B=[Environment]::GetFolderPath(28);if($B -notlike '?:\*'){AiccNo 'local-folder'};$B+='\aicc';$A=$B+'\'+$D`

/** The device folder's owner file's text for this install (the sh table's marker). */
// No brackets: + binds tighter than a comparison, and a comma ends a method's argument.
const W_MARK = "'aicc-owner 1 '+$D+' '+$I"
const W_OWNER = String.raw`($A+'\owner')`

/** What every part 2 script starts its body with. */
const W_BASE: readonly string[] = [W_NO, ...W_PRIVATE, W_LAYOUT]

/** The aicc and device folders are there and private, and the device
 *  folder is this install's (the sh table's EXISTING). `$s` is the owner
 *  file's text, none when it does not read. */
const W_EXISTING = `foreach($v in $B,$A){if(!(AiccPv $v)){AiccNo 'folder-not-private'}};try{$s=[IO.File]::ReadAllText${W_OWNER}}catch{};if($s -cne ${W_MARK}){AiccNo 'not-this-install'}`

/** WINDOWS_HELPER_FILES as a PowerShell list. */
const W_FILES = WINDOWS_HELPER_FILES.map((f) => `'${f}'`).join(',')

/** The three files' paths in the helper folder `$q`, the helper's being `$P`. */
const W_FILES_AT_Q = ['$P', ...WINDOWS_HELPER_FILES.slice(1).map((f) => `($q+'${f}')`)].join(',')

/** BitConverter's hex of `<b>`'s SHA-256, by the SHA-256 object `$c`. */
const hexOf = (b: string): string => `[BitConverter]::ToString($c.ComputeHash(${b}))`

/**
 * The launcher (plan section 13, C1): the three files of the folder `F` are
 * hashed before every start, each a plain file and not a link, and the
 * helper runs only when their launch hash (windowsLaunchHash) is the one the
 * app gave (`H`). It prints the sh launcher's hash line (`AICC-HASH <N>
 * ok|missing|mismatch <launch hash>`) and, on a failure, ends with 97.
 * Nothing it prints before the hash line is the helper's.
 */
const W_LAUNCH = [
  W_EXISTING,
  String.raw`$q=$A+'\helper\'+$F+'\';$P=$q+'aicc-helper.exe';$c=[Security.Cryptography.SHA256]::Create();$v='ok';$y=@()`,
  `foreach($t in ${W_FILES_AT_Q}){if(([IO.FileInfo]$t).Attributes -band 1040){$v='missing'}else{$y+=${hexOf('[IO.File]::ReadAllBytes($t)')}}}`,
  `$y=(${hexOf("[byte[]][char[]]($y -join ',')")} -replace '-').ToLower();if($v -eq 'ok' -and $y -cne $H){$v='mismatch'};$o.WriteLine('AICC-HASH '+$N+' '+$v+' '+$y);if($v -ne 'ok'){AiccEnd 97}`,
]

/** Where a launcher starts the helper with its arguments (`$g`, set on the
 *  line before): buildWindowsScript puts the form's lines here, and the
 *  helper's status in `$c`. A script may start it more than once. */
export const WINDOWS_LAUNCH_MARK = '@launch'

/** Form 1 (C1's form table, every row today): the call operator, the one
 *  statement of a Windows script that is not a keyword or an Aicc function.
 *  The helper takes the exec's standard input, output and error as they
 *  are (fact F5.1); its arguments are `$g`'s items. It stays a statement of
 *  the script itself: in a function, the helper's output would be the
 *  function's. */
export const WINDOWS_FORM1_LAUNCH = '& $P $g;$c=$LASTEXITCODE'

/**
 * Form 2's quoting (C1; no row takes form 2 today), of one argument `$v`:
 * in double quotes, a run of backslashes before a quote doubled and the
 * quote escaped, and a run at the end doubled, as the program's runtime
 * splits its command line (CommandLineToArgvW's rules). windowsArgQuote is
 * the same rule in the app, which the unit tests read against those rules.
 */
export const WINDOWS_ARG_QUOTE = String.raw`'"'+($v -replace '(\\*)"','$1$1\"' -replace '(\\+)$','$1$1')+'"'`

/** WINDOWS_ARG_QUOTE's rule, as the app reads it (for tests and the plan's
 *  record): the argument as one quoted word of a Windows command line. */
export function windowsArgQuote(arg: string): string {
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
}

/** Form 2: `AiccGo`, the one function that quotes (each of `$g`'s items by
 *  WINDOWS_ARG_QUOTE, joined by spaces) and starts the helper by .NET's
 *  process start as fact F2 measured it, with no shell and the exec's
 *  streams inherited (nothing is redirected, so none of the helper's output
 *  passes through the function); its answer is the helper's status. */
export const WINDOWS_FORM2_START = `function AiccGo{$o=[Diagnostics.ProcessStartInfo]::new($P,(@(foreach($v in $g){${WINDOWS_ARG_QUOTE}}) -join ' '));$o.UseShellExecute=0;$o=[Diagnostics.Process]::Start($o);$o.WaitForExit();$o.ExitCode}`

/** Form 2's launch statement. */
export const WINDOWS_FORM2_LAUNCH = '$c=AiccGo'

/** The lines a script's `at`th launch mark (from 0) stands for, in `form`:
 *  form 2 defines its function at the first. No form 3 (plan C1). */
export function windowsLaunchLines(form: 1 | 2, at = 0): string[] {
  if (form === 1) return [WINDOWS_FORM1_LAUNCH]
  return at === 0 ? [WINDOWS_FORM2_START, WINDOWS_FORM2_LAUNCH] : [WINDOWS_FORM2_LAUNCH]
}

/**
 * The stdin reader (plan C1, fact F4): an overlapped FileStream over the
 * process's standard input handle, which Windows PowerShell 5.1 (every C1
 * command's) gives from mscorlib's own Win32Native.GetStdHandle; a handle
 * that is not open for overlapped reads (an overlapped stream refuses it:
 * "Handle does not support asynchronous operations") is read by a
 * synchronous FileStream on the same handle. Never the console stream: F4
 * measured it unreliable. A runtime without that type, or without that
 * member on it, refuses (`no-stdin-reader`) before anything is read. The
 * binding flags are NonPublic and Static (32 + 8); -10 is STD_INPUT_HANDLE;
 * the stream is FileStream(handle, access, ownsHandle, bufferSize, isAsync),
 * the handle not its to close. `$r` is the stream, then its text read to the
 * end (the upload's base64 lines).
 *
 * Why this reader and not F4's other measured route, a native program that
 * reads standard input (the L7 fragment's F4 note): at install no native
 * program of the app's is on the machine yet. The helper is what is being
 * uploaded, and running anything else there would mean trusting a program
 * the app did not put there and cannot hash first. The cost, written down
 * for the plan's owner and the pre-stable round: the handle comes from a
 * member of mscorlib that is not public, found by reflection. It holds only
 * under Windows PowerShell 5.1 on .NET Framework 4.x (every C1 command's
 * runtime), and a .NET Framework update could rename or remove it. That
 * fails closed: the install refuses with `no-stdin-reader` and writes
 * nothing, and the card says PowerShell there gave no way to read the
 * upload. The anchor, which runs after the helper is in place and hashed,
 * reads through the helper (the native route) instead.
 */
const W_READER = [
  "$v=[Object].Assembly.GetType('Microsoft.Win32.Win32Native');if($v){$v=$v.GetMethod('GetStdHandle',40)};if(!$v){AiccNo 'no-stdin-reader'};$m=[IntPtr]$v.Invoke($null,@(-10))",
  "try{$r=[IO.FileStream]::new($m,'Read',0,4096,1)}catch{$r=[IO.FileStream]::new($m,'Read',0,4096,0)};$r=[IO.StreamReader]::new($r).ReadToEnd()",
]

/**
 * C3's loader (lane L8 part 1's fix round): the command of a loaded script.
 * After the header every script has, its values line holds the nonce, the
 * device id, the install id and `J`, the SHA-256 of the script's text. It
 * reads the text from standard input as base64 lines (W_READER, as the
 * upload's bytes come: ASCII lines survive an outer shell that treats the
 * stream as text, plan C1), decodes it whole and checks its hash; a text
 * that does not decode, or whose hash is not `J`, is refused (`bad-text`)
 * and nothing of it runs. Then it runs the text in this scope, so the text
 * has the header's closing step, error trap and refusal (`AiccNo`), and the
 * loader's closing step ends every path. The dot runs a script block, which
 * is a language operator, not a command: no cmdlet is named
 * (`Invoke-Expression` would be one).
 */
const W_LOADER: readonly string[] = [
  W_NO,
  ...W_READER,
  `try{$r=[Convert]::FromBase64String($r)}catch{$r=[byte[]]@()};$c=[Security.Cryptography.SHA256]::Create();if((${hexOf('$r')} -replace '-').ToLower() -cne $J){AiccNo 'bad-text'}`,
  '. ([ScriptBlock]::Create([Text.Encoding]::ASCII.GetString($r)))',
]

/** The loader as a script of the table, its one value the text's hash. */
const W_LOADER_SPEC: WindowsScriptSpec = { values: [{ name: 'text hash', variable: 'J', re: SHA256_RE }], body: W_LOADER }

/** A loaded script's standard input (C3): its text as base64 lines, as the
 *  upload's are (windowsUploadLines). */
export function windowsLoadedInput(script: string, spec: WindowsScriptSpec, values: readonly string[]): Buffer {
  return windowsUploadLines(Buffer.from(windowsLoadedText(script, spec, values), 'ascii'))
}

/** The most bytes a loaded script's input value carries (`Q`): a review's
 *  named files at their bound (REVIEW_DIFF_MAX_BYTES, review.ts) with room
 *  for the folder and the mode. */
export const WINDOWS_INPUT_MAX_BYTES = 640 * 1024

/** A loaded script's input value (C2: a value that needs any other
 *  character goes as base64 of its bytes): base64url with no padding, whose
 *  letters, digits, `-` and `_` are all in the fixed ASCII set. */
export const WINDOWS_INPUT_RE = new RegExp(`^[A-Za-z0-9_-]{2,${Math.ceil((WINDOWS_INPUT_MAX_BYTES * 4) / 3)}}$`)

/** `input` (bytes, or a text's UTF-8 bytes) as a loaded script's input
 *  value. Throws for an empty input or one over WINDOWS_INPUT_MAX_BYTES. */
export function windowsInputValue(input: string | Buffer): string {
  const b = typeof input === 'string' ? Buffer.from(input, 'utf8') : input
  if (b.length === 0 || b.length > WINDOWS_INPUT_MAX_BYTES) throw new Error(`the request is ${b.length} bytes, not 1 to ${WINDOWS_INPUT_MAX_BYTES}`)
  return b.toString('base64url')
}

/** The input value `Q` decoded on the host into its lines (`$l`), the sh
 *  table's standard input: base64url made base64 again, its padding put
 *  back, then UTF-8. The last item is what follows the last line end. */
const W_INPUT = "$t=$Q.Replace('-','+').Replace('_','/');$t+='='*((4-$t.Length%4)%4);$l=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($t)).Split([char]10)"

/** `$h`, the account's profile folder, as the probe reads it (`home`): by the
 *  SpecialFolder enum, never by its name as a string (the WP1 profile-home
 *  guard, tests/wp1/managed-launch.test.ts). */
const W_HOME = String.raw`$h=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile).TrimEnd('\')`

/**
 * The loaded scripts' path helpers. `AiccAb`: the first folder is the second
 * or a folder above it (the sh table's `ab`; names compared with no case, as
 * Windows compares them). `AiccLk`: a folder or a folder above it, up to its
 * drive, is a link or a junction (a reparse point): a Windows path has no
 * `pwd -P` here, so a folder reached through one is not taken where the sh
 * table follows it and checks where it lands. `AiccFp`: a path git printed
 * (`/` between names), made absolute against the folder `$r` when it is not,
 * and full; '' when it does not read. `AiccOn`: the path is owned by the
 * account, or by the Administrators group, which owns what an elevated
 * account makes (fact F9).
 */
const W_PATHS: readonly string[] = [
  String.raw`function AiccAb($a,$b){($b.TrimEnd('\')+'\').StartsWith($a.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)}`,
  "function AiccLk($p){$k=0;while($p.Length -gt 3){$a=[int]([IO.FileInfo]$p).Attributes;if($a -ne -1 -and ($a -band 1024)){$k=1};$p=[IO.Path]::GetDirectoryName($p)};$k}",
  String.raw`function AiccFp($p,$r){$p=([string]$p).Replace('/','\');if($p -notlike '?:\*' -and $p -notlike '\\*'){$p=$r+'\'+$p};try{[IO.Path]::GetFullPath($p).TrimEnd('\')}catch{''}}`,
  "function AiccOn($p){try{$g=[IO.File]::GetAccessControl($p,4).GetOwner([Security.Principal.SecurityIdentifier]).Value}catch{$g=''};$g -eq $u.Value -or $g -eq 'S-1-5-32-544'}",
]

/** `$gx`, git.exe by the first drive folder of the logon's Path that holds
 *  one (the sh table's `command -v git`: an absolute path), '' for none; and
 *  every GIT_ variable removed from this exec's environment, which each git
 *  it starts takes. */
const W_GIT_FIND: readonly string[] = [
  String.raw`$gx='';foreach($p in ([string]$env:Path).Split(';')){$t=$p.TrimEnd('\')+'\git.exe';if(!$gx -and $p -like '?:\*' -and [IO.File]::Exists($t)){$gx=$t}}`,
  "foreach($v in @([Environment]::GetEnvironmentVariables().Keys)){if($v -like 'GIT_*'){[Environment]::SetEnvironmentVariable($v,$null)}}",
]

/** WINDOWS_ARG_QUOTE as a function (`AiccQt`): one word of a program's
 *  command line, for a path git or fsutil is given. */
const W_QUOTE = `function AiccQt($v){${WINDOWS_ARG_QUOTE}}`

/** `AiccPx`: a program `$f` with the words `$a` (one command line, its
 *  paths quoted by AiccQt) in the folder `$wd`, with no shell, no window and
 *  its standard input closed: its exit code (`c`), its standard output's
 *  bytes up to `$lim`+1 (`o`; past that it is ended), and the first line of
 *  its standard error (`e`), read alongside so neither stream can fill. */
const W_PROCESS = "function AiccPx($f,$a,$wd,$lim){$si=[Diagnostics.ProcessStartInfo]::new($f,$a);$si.WorkingDirectory=$wd;$si.UseShellExecute=0;$si.RedirectStandardInput=1;$si.RedirectStandardOutput=1;$si.RedirectStandardError=1;$si.CreateNoWindow=1;$si.StandardErrorEncoding=[Text.Encoding]::UTF8;$px=[Diagnostics.Process]::Start($si);$px.StandardInput.Close();$er=$px.StandardError.ReadToEndAsync();$st=$px.StandardOutput.BaseStream;$ms=[IO.MemoryStream]::new();$bu=[byte[]]::new(65536);$go=1;while($go){$rn=$st.Read($bu,0,65536);if($rn -le 0){$go=0}else{if($ms.Length+$rn -gt $lim+1){$rn=$lim+1-$ms.Length;$go=0};$ms.Write($bu,0,$rn)}};if(!$px.HasExited){try{$px.Kill()}catch{}};$px.WaitForExit();@{'c'=$px.ExitCode;'o'=$ms.ToArray();'e'=([string]$er.Result).Split([char]10)[0].TrimEnd([char]13)}}"

/** A value's UTF-8 bytes (`AiccSx`), or bytes (`AiccBx`), as lower case hex. */
const W_HEX: readonly string[] = [
  "function AiccBx($v){[BitConverter]::ToString([byte[]]$v).Replace('-','').ToLower()}",
  'function AiccSx($v){AiccBx ([Text.Encoding]::UTF8.GetBytes([string]$v))}',
]

/**
 * `AiccOw`, the host reads' `ow` on Windows: 0 for a path owned by the
 * account (or by the Administrators group, fact F9) that no one else may
 * write, 1 for another's (or one whose security does not read), 2 for one
 * someone else may write: an entry that allows any write, delete or
 * ownership right (WINDOWS_WRITE_RIGHTS) to anyone but the account, SYSTEM,
 * the Administrators group and OWNER RIGHTS, on the path itself (an entry
 * only for what is made in it later does not count). `$f`: the path is a
 * file (else a folder).
 */
export const WINDOWS_WRITE_RIGHTS = 0x500d0156
const W_OWN = `function AiccOw($p,$f){$e=1;try{if($f){$s=[IO.File]::GetAccessControl($p,6)}else{$s=[IO.Directory]::GetAccessControl($p,6)};$g=$s.GetOwner([Security.Principal.SecurityIdentifier]).Value;if($g -eq $u.Value -or $g -eq 'S-1-5-32-544'){$e=0;foreach($r in $s.GetAccessRules(1,1,[Security.Principal.SecurityIdentifier])){if($r.AccessControlType -eq 0 -and !($r.PropagationFlags -band 2) -and ($r.IdentityReference.Value -notin ($u.Value,'S-1-5-18','S-1-5-32-544','S-1-3-4')) -and ([long]$r.FileSystemRights -band ${WINDOWS_WRITE_RIGHTS})){$e=2}}}}catch{$e=1};$e}`

/**
 * `AiccOne <i> <base> <path> <home> <most>`, the host reads' `one` on Windows: the
 * read `i`, `path` (names joined by `/`) under `base`. Prints `f<i> ok
 * <hex>` (its bytes as lower case hex), or `f<i> skip <why>` for one that
 * is there and is not taken; nothing for one that is not there. A home read
 * (`$hm`) is read as Claude Code reads the account's own file, links
 * followed, and a followed read the same way; a project read is taken only when every folder on the way and
 * the file are no link (`link`), each a folder but the last (`type`), and
 * each passes AiccOw (`owner`, `mode`). Either way the file must be a file
 * (`type`) of at most `$mx` bytes (HOST_READ_MAX, or MAX_PROJECT_SETTINGS_BYTES
 * for a followed read), as its open stream reads it
 * (`size`; a link's own size is not its file's). A file that does not open or
 * read is `mode`, as in the sh table. The sh table also compares the length
 * it read with the size; here OpenRead lets no other process write the file
 * while it is open, and one read of a local file of at most that many
 * bytes returns them all.
 */
const W_ONE = String.raw`function AiccOne($ix,$bs,$pt,$hm,$mx){$x=$bs;$y='';$k=1;if($hm){$x+='\'+$pt.Replace('/','\');if([IO.Directory]::Exists($x)){$y='type'}elseif(![IO.File]::Exists($x)){$k=0}}else{$e=$pt.Split('/');$c=0;foreach($p in $e){if($k -and !$y){$c++;$x+='\'+$p;$a=[int]([IO.FileInfo]$x).Attributes;if($a -eq -1){$k=0}elseif($a -band 1024){$y='link'}elseif(($c -lt $e.Length) -ne [bool]($a -band 16)){$y='type'}else{$z=AiccOw $x ($c -eq $e.Length);if($z -eq 1){$y='owner'}elseif($z){$y='mode'}}}}};$v='';if($k -and !$y){try{$s=[IO.File]::OpenRead($x);try{if($s.Length -gt $mx){$y='size'}else{$b=[byte[]]::new($s.Length);$z=$s.Read($b,0,$b.Length);if($z -ne $b.Length){$y='mode'}else{$v=[BitConverter]::ToString($b).Replace('-','').ToLower()}}}finally{$s.Dispose()}}catch{$y='mode'}};if($k){if($y){AiccOut ('f'+$ix) ('skip '+$y)}else{AiccOut ('f'+$ix) ('ok '+$v)}}}`

/**
 * The checkout root (`$ck`) on Windows, the sh table's `cr` (scripts.ts
 * CHECKOUT_ROOT), run once, before the reads, when one of them is a
 * `checkout` read and the session folder counts. git (W_GIT_FIND) is asked
 * in the session folder (`AiccGt`: its first line of output, as a full path,
 * '' when it fails) with every GIT_ variable removed and discovery across
 * file systems allowed. Its top level must be the session folder or above
 * it. A `.git` folder or file strictly below it, nearest the session folder
 * and no link, is the root instead; a linked worktree is followed to its
 * main checkout only when its git folder sits in the common folder's
 * `worktrees` and its `gitdir` file (a plain file of at most 4 KiB) points
 * back at the worktree's `.git`. No root when it is the session folder, the
 * profile folder or a folder above it, or when it, its `.git` or its
 * `.claude` is not the account's (AiccOn).
 */
const W_CHECKOUT_ROOT: readonly string[] = [
  "$ck='';if($w -and ($l -clike 'checkout *')){",
  ...W_GIT_FIND,
  'if($gx){',
  "[Environment]::SetEnvironmentVariable('GIT_DISCOVERY_ACROSS_FILESYSTEM','1')",
  "function AiccGt($a){$y='';try{$y=AiccPx $gx $a $w 65536;if($y['c']){$y=''}else{$y=([Text.Encoding]::UTF8.GetString($y['o'])).Split([char]10)[0].TrimEnd([char]13)}}catch{$y=''};if($y){AiccFp $y $w}else{''}}",
  "$t=AiccGt 'rev-parse --show-toplevel'",
  'if($t -and [IO.Directory]::Exists($t) -and (AiccAb $t $w)){',
  "$gd=AiccGt 'rev-parse --git-dir';$gc=AiccGt 'rev-parse --git-common-dir';$rt=$t;$wk=$w",
  String.raw`while($wk.Length -gt 3 -and $wk -ne $t -and $rt -eq $t){$at=[int]([IO.FileInfo]($wk+'\.git')).Attributes;if($at -ne -1 -and !($at -band 1024)){$rt=$wk}else{$wk=[IO.Path]::GetDirectoryName($wk)}}`,
  String.raw`$z=0;if($rt -eq $t -and $gd -and $gc -and $gd -ne $gc -and [IO.Path]::GetDirectoryName($gd) -eq $gc+'\worktrees'){$y=$gd+'\gitdir';$at=[int]([IO.FileInfo]$y).Attributes;if($at -ne -1 -and !($at -band 1040) -and ([IO.FileInfo]$y).Length -le 4096){if((AiccFp ([IO.File]::ReadAllText($y).TrimEnd([char]10,[char]13)) $gd) -eq $t+'\.git'){$z=1}}}`,
  String.raw`if($z){if($gc -like '*\.git'){$rt=[IO.Path]::GetDirectoryName($gc)}elseif([int]([IO.FileInfo]($gc+'\.git')).Attributes -eq -1){$rt=''}}`,
  String.raw`if($rt -and $rt -ne $w -and !(AiccAb $rt $h) -and (AiccOn $rt) -and (AiccOn ($rt+'\.git')) -and (([int]([IO.FileInfo]($rt+'\.claude')).Attributes -eq -1) -or (AiccOn ($rt+'\.claude')))){$ck=$rt}`,
  '}}}',
]

/** The words of a review's read on Windows that a run of git takes first
 *  (scripts.ts REVIEW_GIT's `X`), and its diff's (`Y`). */
const W_GIT_SWITCHES = "$sw='--no-pager -c core.fsmonitor=false -c core.pager=cat -c diff.external= -c protocol.allow=never';$ds=' diff --no-ext-diff --no-textconv --no-color --ignore-submodules=all --end-of-options '"

/** A Windows device name (CON, NUL, COM1 and the rest, with or without an
 *  extension): never a file of a project, whatever folder it is named in. */
const DEVICE_NAME = String.raw`^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(\.|$)`

/**
 * Mode `paths` on Windows, as the sh table's (scripts.ts REVIEW_PATHS) and
 * review-diff.ts produceReviewFiles read them: each named file (plain names
 * joined by `/`) only inside the project folder, every folder on the way and
 * the name itself not a link or junction, a file with one name, a NUL in its
 * first 8000 bytes saying it is binary, its content read once with one byte
 * more than its size (one that grew is refused, never cut), the bound over
 * names, lines and texts together. A name Windows would read as another one
 * (a `\`, `:` or wildcard in it, a trailing dot or space) is outside
 * (`file-outside`), and a device name is not a file (`file-not-a-file`).
 * The names of a file are counted by `fsutil hardlink list` from the system
 * folder (no .NET call counts them; it needs no administrator): more than
 * one is `file-hard-link`, a count that does not read is `file-links-unread`.
 * A file that does not open is `file-unreadable`.
 */
const W_REVIEW_PATHS: readonly string[] = [
  'function AiccFl($wd,$pa){AiccOut path (AiccSx $pa);AiccNo $wd}',
  String.raw`function AiccHl($p){$y=-1;try{$y=AiccPx ($env:SystemRoot+'\System32\fsutil.exe') ('hardlink list '+(AiccQt $p)) $w 1048576;if($y['c']){$y=-1}else{$y=@([Text.Encoding]::UTF8.GetString($y['o']).Split([char]10) -match '\S').Count}}catch{$y=-1};$y}`,
  "$tt=0;$sn=@{};$ix=0;foreach($pa in $l){if($ix -ge 2 -and $ix -lt $l.Length-1 -and $pa){",
  String.raw`if($pa -match '^[\\/]' -or $pa -match '^[A-Za-z]:'){AiccFl 'file-outside' $pa};$hp=AiccSx $pa`,
  'if(!$sn.ContainsKey($hp)){$sn[$hp]=1;$ns=$pa.Split(\'/\');$x=$w;$c=0',
  String.raw`foreach($e in $ns){$c++;$la=$c -eq $ns.Length;if(($e -in ('','.','..')) -or $e -match '[\\:*?<>|\x00-\x1f]' -or $e.Contains('"') -or $e -match '[. ]$'){AiccFl 'file-outside' $pa};if($e -match '` + DEVICE_NAME + String.raw`'){AiccFl 'file-not-a-file' $pa}`,
  String.raw`$x+='\'+$e;$at=[int]([IO.FileInfo]$x).Attributes;if($at -ne -1 -and ($at -band 1024)){if(!$la){AiccFl 'file-through-link' $pa};AiccFl 'file-link' $pa};if($at -eq -1){AiccFl 'file-not-found' $pa};if(!$la){if(!($at -band 16)){AiccFl 'file-not-found' $pa}}elseif($at -band 16){AiccFl 'file-folder' $pa}}`,
  "$hl=AiccHl $x;if($hl -lt 1){AiccFl 'file-links-unread' $pa};if($hl -gt 1){AiccFl 'file-hard-link' $pa}",
  "$tt+=[Text.Encoding]::UTF8.GetByteCount($pa)+66;if($tt -gt $mx){AiccNo 'files-too-large'};try{$fs=[IO.File]::OpenRead($x)}catch{AiccFl 'file-unreadable' $pa}",
  "try{$b8=[byte[]]::new(8000);$r8=$fs.Read($b8,0,8000);if([Array]::IndexOf($b8,[byte]0,0,$r8) -ge 0){AiccOut binary $hp}else{$zz=$fs.Length;if($tt+$zz -gt $mx){AiccNo 'files-too-large'};$fs.Position=0;$bf=[byte[]]::new($zz+1);$rd=$fs.Read($bf,0,$zz+1);if($rd -gt $zz){AiccFl 'file-changed' $pa};$tt+=$rd;AiccOut file ($hp+' '+[BitConverter]::ToString($bf,0,$rd).Replace('-','').ToLower())}}finally{$fs.Dispose()}",
  '}};$ix++}',
]

/**
 * The hardened git of review-diff.ts on Windows (the sh table's
 * REVIEW_GIT): git.exe by the absolute path the logon's Path finds
 * (W_GIT_FIND; none, `no-git`), every GIT_ variable removed, no optional
 * index lock, no prompt and no lazy fetch, and every run's switches (`$sw`)
 * before the subcommand. `AiccGr` runs one small read in the project folder
 * with its work tree; `AiccDg` runs a diff with its output bounded and
 * refused past the bound, never cut (`too-large`); `AiccGf` refuses with
 * git's first line of standard error (hex, at most 200 bytes).
 */
const W_REVIEW_GIT: readonly string[] = [
  ...W_GIT_FIND,
  "if(!$gx){AiccNo 'no-git'}",
  "[Environment]::SetEnvironmentVariable('GIT_OPTIONAL_LOCKS','0');[Environment]::SetEnvironmentVariable('GIT_TERMINAL_PROMPT','0');[Environment]::SetEnvironmentVariable('GIT_NO_LAZY_FETCH','1')",
  W_GIT_SWITCHES,
  "function AiccGf($gr,$wd){$b=[Text.Encoding]::UTF8.GetBytes([string]$gr['e']);if($b.Length -gt 200){$b=$b[0..199]};AiccOut why (AiccBx $b);AiccNo $wd}",
  "function AiccGr($a){AiccPx $gx ($sw+' --work-tree='+(AiccQt $w)+' '+$a) $w 65536}",
  "function AiccDg($a){$y=AiccPx $gx $a $w $mx;if($y['o'].Length -gt $mx){AiccNo 'too-large'};if($y['c']){AiccGf $y 'git-failed'};AiccOut diff (AiccBx ($y['o']))}",
]

/** Mode `range` on Windows: tree against tree (no work-tree file is read),
 *  the range the third line of the input, of the range's own characters
 *  (scripts.ts REVIEW_RANGE), after --end-of-options. */
const W_REVIEW_RANGE: readonly string[] = [
  "$rg=[string]$l[2];if(!$rg -or $rg.StartsWith('-') -or $rg -cnotmatch '^[A-Za-z0-9._/~^@{}-]+$' -or !$rg.Contains('..')){AiccNo 'bad-range'}",
  "AiccDg ($sw+' --work-tree='+(AiccQt $w)+$ds+(AiccQt $rg)+' --')",
]

/**
 * Mode `working` on Windows, the sh table's (scripts.ts REVIEW_WORKING):
 * where the repository keeps its index and objects, what HEAD is (a commit,
 * or none yet; anything else is refused), the work tree's value-only
 * settings carried over (each checked against its own words), then the diff
 * through a PRIVATE git folder in the run's own folder: its own minimal
 * config, HEAD as a commit id, the repository's objects by an alternates
 * entry, its index by GIT_INDEX_FILE, a split index's shared part copied in,
 * and every filter driver the account's configuration names emptied. The
 * diffing git reads no repository configuration.
 */
const W_REVIEW_WORKING: readonly string[] = [
  "$y=AiccGr 'rev-parse --absolute-git-dir --git-common-dir --show-object-format';if($y['c']){AiccGf $y 'git-failed'}",
  "$ls=[Text.Encoding]::UTF8.GetString($y['o']).Split([char]10);$gd=([string]$ls[0]).TrimEnd([char]13);$gc=([string]$ls[1]).TrimEnd([char]13);$fm=([string]$ls[2]).TrimEnd([char]13);if(!$gd -or !$gc -or !$fm){AiccGf $y 'git-failed'};$gd=AiccFp $gd $w;$gc=AiccFp $gc $w",
  "if($fm -ceq 'sha1'){$em='4b825dc642cb6eb9a060e54bf8d69288fbee4904'}elseif($fm -ceq 'sha256'){$em='6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321'}else{AiccNo 'bad-object-format'}",
  "$hd='';$y=AiccGr ('rev-parse --verify --quiet --end-of-options '+(AiccQt 'HEAD^{commit}'));if(!$y['c']){$hd=([Text.Encoding]::UTF8.GetString($y['o'])).Split([char]10)[0].TrimEnd([char]13);if($hd -cnotmatch '^([0-9a-f]{40}|[0-9a-f]{64})$'){AiccNo 'bad-head'}}else{$y=AiccGr 'rev-parse --verify --quiet --end-of-options HEAD';if(!$y['c']){AiccNo 'head-not-a-commit'}}",
  "$y=AiccGr ('config --get-regexp '+(AiccQt '^core[.](filemode|symlinks|ignorecase|precomposeunicode|trustctime|autocrlf|safecrlf|eol|checkstat)$'));if($y['c'] -gt 1 -or $y['c'] -lt 0){AiccGf $y 'git-failed'}",
  "$bo='true','false','yes','no','on','off','1','0';$al=@{'core.filemode'=$bo;'core.symlinks'=$bo;'core.ignorecase'=$bo;'core.precomposeunicode'=$bo;'core.trustctime'=$bo;'core.autocrlf'=$bo+'input';'core.safecrlf'=$bo+'warn';'core.eol'=('lf','crlf','native');'core.checkstat'=('default','minimal')};$cf=@{}",
  "foreach($ln in [Text.Encoding]::UTF8.GetString($y['o']).Split([char]10)){$ky,$vl,$xs=$ln.TrimEnd([char]13).Split(' ');if(!$xs -and $ky -and $al.ContainsKey($ky)){$vl=([string]$vl).ToLower();if($al[$ky] -ccontains $vl){$cf[$ky]=$vl}}}",
  String.raw`$og=$tf+'\git';try{foreach($v in $og,($og+'\refs'),($og+'\objects'),($og+'\objects\info')){$z=[IO.Directory]::CreateDirectory($v)};$hx=$hd;if(!$hx){$hx='ref: refs/heads/unborn'};[IO.File]::WriteAllText($og+'\HEAD',$hx+[char]10)`,
  "$cs='[core]'+[char]10+'repositoryformatversion = '+[int]($fm -cne 'sha1')+[char]10+'bare = false'+[char]10;foreach($ky in 'filemode','symlinks','ignorecase','precomposeunicode','trustctime','autocrlf','safecrlf','eol','checkstat'){if($cf.ContainsKey('core.'+$ky)){$cs+=$ky+' = '+$cf['core.'+$ky]+[char]10}};if($fm -cne 'sha1'){$cs+='[extensions]'+[char]10+'objectformat = '+$fm+[char]10}",
  String.raw`[IO.File]::WriteAllText($og+'\config',$cs);[IO.File]::WriteAllText($og+'\objects\info\alternates',$gc.Replace('\','/')+'/objects'+[char]10)}catch{AiccNo 'cannot-prepare'}`,
  String.raw`try{foreach($v in [IO.Directory]::GetFiles($gd,'sharedindex.*')){$nm=[IO.Path]::GetFileName($v);if($nm.Substring(12) -cmatch '^[0-9a-f]{40,64}$'){[IO.File]::Copy($v,$og+'\'+$nm)}}}catch{}`,
  String.raw`[Environment]::SetEnvironmentVariable('GIT_INDEX_FILE',$gd+'\index')`,
  "$y=AiccPx $gx ($sw+' --git-dir='+(AiccQt $og)+' config --get-regexp '+(AiccQt '^filter[.]')) $tf 65536;if($y['c'] -gt 1 -or $y['c'] -lt 0){AiccGf $y 'git-failed'}",
  "$fz=@();foreach($ln in [Text.Encoding]::UTF8.GetString($y['o']).Split([char]10)){$ky=$ln.TrimEnd([char]13).Split(' ')[0];if($ky -like 'filter.*'){$x2=$ky.Substring(7);$nm=$x2.Substring(0,[Math]::Max(0,$x2.LastIndexOf('.')));if(!$nm -or $nm.Length -gt 100 -or $nm -cnotmatch '^[A-Za-z0-9._-]+$'){AiccNo 'bad-filter'};if($fz -cnotcontains $nm){$fz+=$nm}}}",
  "$kk='';foreach($nm in $fz){$kk+=' -c filter.'+$nm+'.clean= -c filter.'+$nm+'.smudge= -c filter.'+$nm+'.process= -c filter.'+$nm+'.required=false'};$rv=$em;if($hd){$rv=$hd}",
  "AiccDg ($sw+$kk+' --git-dir='+(AiccQt $og)+' --work-tree='+(AiccQt $w)+$ds+$rv+' --')",
]

/** The longest helper folder name a Windows script takes (its version and
 *  hash: today's are near 25 characters), for the budget. */
export const WINDOWS_FOLDER_MAX = 40

/** The helper folder value (`F`), the launch hash (`H`) and a session (`X`), as the Windows table names them. */
const W_FOLDER: WindowsValue = { name: 'helper folder', variable: 'F', re: new RegExp(`^(?=.{1,${WINDOWS_FOLDER_MAX}}$)${HELPER_FOLDER_RE.source.slice(1)}`) }
const W_HASHES: WindowsValue = { name: 'launch hash', variable: 'H', re: SHA256_RE }
const W_SESSION: WindowsValue = { name: 'session id', variable: 'X', re: SID_RE }
/** The store and a session's arguments, for `$g`. */
const W_STORE = String.raw`'--store',($A+'\store')`

/** The run mode's timeout for a CLI read on a Windows machine (`cliread`),
 *  in whole seconds: the least the run mode takes (scripts.ts RUN_TIMEOUT_RE;
 *  the sh table's read waits 15 s where `timeout` is there). */
export const WINDOWS_CLI_READ_SECS = 30

/** A session's file layout as the Windows `files` script takes it: the sh
 *  table's (scripts.ts FILES_LAYOUT_RE) in at most
 *  WINDOWS_FILES_LAYOUT_MAX characters, for the budget (C3). A launch's
 *  files today are one or two short names. */
export const WINDOWS_FILES_LAYOUT_MAX = 160
export const WINDOWS_FILES_LAYOUT_RE = new RegExp(`^(?=.{1,${WINDOWS_FILES_LAYOUT_MAX}}$)${FILES_LAYOUT_RE.source.slice(1)}`)

/** The field read's file and key as the Windows `field` script takes them:
 *  the sh table's (scripts.ts FIELD_FILE_RE, FIELD_KEY_RE) in at most
 *  WINDOWS_FIELD_FILE_MAX and WINDOWS_FIELD_KEY_MAX characters, for the
 *  budget. An account folder's file is under 160 (`.aicc/accounts/<id>/` and
 *  the CLI's file name), and the providers' keys are under 40. */
export const WINDOWS_FIELD_FILE_MAX = 180
export const WINDOWS_FIELD_KEY_MAX = 96
export const WINDOWS_FIELD_FILE_RE = new RegExp(`^(?=.{1,${WINDOWS_FIELD_FILE_MAX}}$)${FIELD_FILE_RE.source.slice(1)}`)
export const WINDOWS_FIELD_KEY_RE = new RegExp(`^(?=.{1,${WINDOWS_FIELD_KEY_MAX}}$)${FIELD_KEY_RE.source.slice(1)}`)

/** `account`'s settings copy's bytes on a Windows machine (a loaded script
 *  reads no other standard input, C3): base64url with no padding, or `-`
 *  for none. At most the copy's own bound (host-accounts.ts settingsInput:
 *  twice HOST_READ_MAX bytes). */
export const WINDOWS_SETTINGS_BYTES_RE = new RegExp(`^(-|[A-Za-z0-9_-]{2,${Math.ceil((HOST_READ_MAX * 2 * 4) / 3)}})$`)

/** `account`'s settings file name: a plain name that does not start with a
 *  dot, as the sh table's `account` refuses one (bad-settings-name). */
const SETTINGS_NAME_RE = /^(?!\.)[A-Za-z0-9._-]{1,128}$/

/** The sign-out's wait for the CLI's own sign-out on a Windows machine, as
 *  the sh table's `timeout 60`: past it the CLI and what it started end
 *  (taskkill /T), and the status is 124. */
export const WINDOWS_SIGN_OUT_MS = 60_000

/** `$ac`, the accounts folder on a Windows machine: `.aicc\accounts` in the
 *  profile folder (read as W_HOME reads it), the sh table's
 *  `~/.aicc/accounts`, so the helper's field mode reads an account's files
 *  by the same path relative to the profile folder
 *  (`.aicc/accounts/<id>/<file>`). Not by `$h`: a variable's name is read
 *  with no case, so `$h` is the launch hash `$H`, which `accounts` checks
 *  again before each start (W_REHASH). */
const W_ACCOUNTS = String.raw`$ac=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile).TrimEnd('\')+'\.aicc\accounts'`

/**
 * `AiccMr <folder>`: the text of the account folder's marker (the sh table's
 * ACCOUNT_MARK reads it), or '' when the folder is not a private real folder
 * of the account's (AiccPv), or the marker is not a regular file (no folder,
 * no link) of at most 200 bytes, or does not read. Its line end is dropped,
 * as the sh table's `$(head -c 200 ...)` drops it.
 */
const W_MARKER = String.raw`function AiccMr($q){$mf=$q+'\.aicc-account';$at=[int]([IO.FileInfo]$mf).Attributes;$mt='';if((AiccPv $q) -and $at -ne -1 -and !($at -band 1040) -and ([IO.FileInfo]$mf).Length -le 200){try{$mt=[IO.File]::ReadAllText($mf).TrimEnd([char]10,[char]13)}catch{}};$mt}`

/** An account folder's name: ACCOUNT_PROFILE_RE, as -cmatch reads it. */
const W_PROFILE = `'${ACCOUNT_PROFILE_RE.source}'`

/**
 * A start after the first in one exec (plan section 13: the three files are
 * hashed before every start): the launcher's hash again, ending 97 before
 * the start when it is not `H`. The hash line was printed once, by the
 * first (W_LAUNCH). `$c` is made again: a start leaves its status there.
 */
const W_REHASH: readonly string[] = [
  "$v='ok';$y=@();$c=[Security.Cryptography.SHA256]::Create()",
  W_LAUNCH[2],
  `$y=(${hexOf("[byte[]][char[]]($y -join ',')")} -replace '-').ToLower();if($v -ne 'ok' -or $y -cne $H){AiccEnd 97}`,
]


// ── a container on a Windows machine (2.1.3-beta.39, containers under machines, PR 4) ──────────────────────────────
//
// Docker Desktop (Linux containers) or podman on a Windows machine. Two pieces, both on the closed script list:
//
// 1. The machine-side facts, the sh table's `container` script: find the engine program, ask it for the container's id (by the name
//    the entry holds, checked against CONTAINER_SCRIPT_NAME_RE), start it when the entry says so, read its state and system, and say
//    them. A Windows machine has no sudo: its policy value is `plain` alone, and its answer says `sudo plain`.
// 2. The exec of one fixed sh script INSIDE the container (windowsContainerExecText): the engine's `exec -i <id> /bin/sh -c` with a
//    frame as its script, and the script's own text as the FIRST LINE of the exec's standard input, where the sh table puts the sudo
//    password's line. The frame (WINDOWS_CONTAINER_FRAME) reads that one line and runs it. The text cannot be in the command: the
//    sh scripts are 1.3 to 4 thousand characters and a Windows command may hold WINDOWS_SCRIPT_MAX. It holds no single quote, no
//    backslash and no line end (scripts.ts scriptTextProblem), so `eval "$t"` runs exactly it; `read` takes one line from a pipe a
//    byte at a time, so everything after the line (an upload's bytes, a bridge's frames) reaches the script untouched.
//
// The engine is found by name as an absolute path: the drive folders of the logon's Path (never the current folder, which a bare
// name would also search) and Docker Desktop's own folder under Program Files (a logon started before its installer changed Path
// has not got it). The first `<engine>.exe` there is `$P`, '' for none.

/** The engine's usual folder under Program Files (Docker Desktop's installer puts docker.exe there; the SpecialFolder ProgramFiles is 38). */
const W_ENGINE_FOLDER = String.raw`[Environment]::GetFolderPath(38)+'\Docker\Docker\resources\bin'`

/** `$P`: the engine `$E`'s program, by the first drive folder of the logon's Path (or Docker Desktop's own) that holds `<$E>.exe`. */
const W_ENGINE_FIND = String.raw`$P='';foreach($z in ([string]$env:Path+';'+${W_ENGINE_FOLDER}).Split(';')){$f=$z.TrimEnd('\')+'\'+$E+'.exe';if(!$P -and $z -like '?:\*' -and [IO.File]::Exists($f)){$P=$f}}`

/**
 * `AiccRun`: the engine `$P` with the words `$a` (fixed words and a name or an id the script checked: none holds a space, a quote or any
 * character a command line splits on), no shell, no window, its standard input closed and its output read to the end alongside its
 * error (so neither fills). The answer is its exit code and its trimmed output; a program that does not start answers 127.
 */
const W_ENGINE_RUN = "function AiccRun($a){try{$s=[Diagnostics.ProcessStartInfo]::new($P,$a);$s.UseShellExecute=0;$s.RedirectStandardInput=1;$s.RedirectStandardOutput=1;$s.RedirectStandardError=1;$s.CreateNoWindow=1;$x=[Diagnostics.Process]::Start($s);$x.StandardInput.Close();$r=$x.StandardError.ReadToEndAsync();$t=$x.StandardOutput.ReadToEnd();$x.WaitForExit();@($x.ExitCode,$t.Trim())}catch{@(127,'')}}"

/** The engine's words to read one field of a container, `{{.Id}}`, `{{.State.Status}}` or `{{.Platform}}`, of `$C` (the name) or `$f` (the id). */
const wInspect = (field: string, of: string): string => `AiccRun ('inspect --type container --format {{.${field}}} '+${of})`

/** A container on a Windows machine takes the engine pair and the sh table's name rule; no sudo (the policy is `plain` alone). */
const W_CONTAINER_VALUES: readonly WindowsValue[] = [
  { name: 'operation', variable: 'M', re: CONTAINER_OPERATION_RE },
  { name: 'engine', variable: 'E', re: CONTAINER_ENGINE_RE },
  { name: 'sudo policy', variable: 'Y', re: /^plain$/ },
  { name: 'container name', variable: 'C', re: CONTAINER_SCRIPT_NAME_RE },
]

/** The sh script's words, in PowerShell, with the sh script's own refusals (`no-engine`, `no-container`, `cannot-start`) and answers. */
const W_CONTAINER_BODY: readonly string[] = [
  W_OUT,
  W_NO,
  W_ENGINE_FIND,
  W_ENGINE_RUN,
  "if($P -eq ''){AiccNo 'no-engine'}",
  `$u=${wInspect('Id', '$C')}`,
  // A name the engine does not find: no-container where the engine answers at all (its `ps -q` ran), no-engine where it does not (its daemon is down).
  "if($u[0]){if((AiccRun 'ps -q')[0]){AiccNo 'no-engine'};AiccNo 'no-container'}",
  "$f=$u[1];if($f -cnotmatch '^[0-9a-f]{64}$'){AiccNo 'no-container'}",
  "if($M -ceq 'start' -and (AiccRun ('start '+$f))[0]){AiccNo 'cannot-start'}",
  // The state's read is checked by its exit, as the sh script does (`st=$(...) || no no-container`): a container removed between the id's read and
  // this one is gone, not stopped. An answer that is no state word (empty, or longer than any) is still read as unknown, as there.
  `$q=${wInspect('State.Status', '$f')};if($q[0]){AiccNo 'no-container'};$s=$q[1];if($s -cnotmatch '^[a-z]{1,32}$'){$s='unknown'}`,
  `$w=(${wInspect('Platform', '$f')})[1];if($w -cne 'windows'){$w='linux'}`,
  // The `mac` fact (2.1.3-beta.39, lane CPC39): a Windows machine is never a Mac, so it says 0 (the sh script says it from its machine's uname).
  'AiccOut id $f;AiccOut state $s;AiccOut platform $w;AiccOut sudo plain;AiccOut mac 0;AiccOut end ok',
]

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
   *     which answers false for a name it cannot read;
   *   - 2.1.3-beta.32 (plan D39): the machine's own name,
   *     its ComputerName (`host-name`), which machines.ts readHostName keeps
   *     as text from another machine. (It reads no host key, plan D40:
   *     the probe is at its command's length bound, WINDOWS_SCRIPT_MAX.)
   * The reader is windows-probe.ts (machines.ts reads `host-name`).
   */
  probe: {
    values: [{ name: 'CLI names', variable: 'L', re: WINDOWS_PROBE_CLIS_RE }],
    body: [
      ...WINDOWS_OUT_HELPERS,
      'AiccOut os Windows',
      'AiccOut arch (AiccHex $env:PROCESSOR_ARCHITECTURE)',
      "AiccOut 'host-name' (AiccHex $env:COMPUTERNAME)",
      "AiccOut 'arch-machine' (AiccHex ([Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE', 'Machine')))",
      `foreach ($p in ${listOf(WINDOWS_VERSION_VALUES)}) { AiccOut $p (AiccHex ([Microsoft.Win32.Registry]::GetValue('${WINDOWS_VERSION_KEY}', $p, ''))) }`,
      'AiccOut account (AiccHex ([Security.Principal.WindowsIdentity]::GetCurrent().Name))',
      // The profile folder by the SpecialFolder enum, never by its name as a
      // quoted string, which the WP1 profile-home guard
      // (tests/wp1/managed-launch.test.ts) reads as composing a home (lane
      // L6's second fix round). The folder read is the same.
      "AiccOut home (AiccHex ([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)))",
      "AiccOut local (AiccHex ([Environment]::GetFolderPath('LocalApplicationData')))",
      'AiccOut systemroot (AiccHex $env:SystemRoot)',
      `$m = @(); foreach ($x in ${listOf(WINDOWS_REQUIRED_NAMES)}) { if (![Environment]::GetEnvironmentVariable($x)) { $m += $x } }; AiccOut missing ($m -join ',')`,
      "AiccOut shell (AiccHex ([Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\OpenSSH', 'DefaultShell', '')))",
      'AiccOut powershell (AiccHex $PSVersionTable.PSVersion)',
      "foreach ($a in $L.Split(',')) { $f = ''; foreach ($o in ([string] $env:Path).Split(';') + ($env:USERPROFILE + '\\.local\\bin'), ($env:APPDATA + '\\npm')) { foreach ($e in '.exe', '.cmd') { $q = $o.TrimEnd('\\') + '\\' + $a + $e; if (!$f -and $o -like '?:\\*' -and [IO.File]::Exists($q)) { $f = $q } } }; AiccOut ('cli-' + $a) (AiccHex $f) }",
      'AiccOut end ok',
    ],
  },
  /**
   * 2.1.3-beta.42 (lane MACP41, stage 7): what the PC needs, read by a Check
   * whose self-test passed (machines.ts readSetup; src/shared/machine-setup.ts
   * says what each answer means). Its own script, not two more lines of the
   * probe, whose command has 19 characters of room under WINDOWS_SCRIPT_MAX.
   *   - `setup-start`: the sshd service's `Start` value from the registry
   *     (2 Automatic, 3 Manual, 4 Disabled), as hex; a read-only registry read.
   *   - `setup-sshd`: how many processes named sshd are running, as a number
   *     (an empty value when the read threw). The Start value is about the sshd
   *     service whichever ssh server answered, so the app counts it only when
   *     the service is running (review of stage 7).
   *   - `setup-sleep` and `setup-hibernate`: the values of eight hex digits that
   *     end the lines of `powercfg /query SCHEME_CURRENT <SUB_SLEEP> <setting>`
   *     for STANDBYIDLE and HIBERNATEIDLE (the labels are the PC's language and
   *     are not kept): the lowest, highest and step of the setting, then its AC
   *     and DC values in seconds. powercfg is started by its full path in the
   *     system folder, no shell, no window, its input closed, waited for 3
   *     seconds at most and then ended; any failure leaves the line empty. Each
   *     run is the function `AiccPower`. Nothing is changed: no /change, no
   *     registry write, no service control. (Variable names are not case
   *     sensitive in PowerShell: none here is n, d or i, which are the script's
   *     own N, D and I.)
   */
  setup: {
    values: [],
    body: [
      ...WINDOWS_OUT_HELPERS,
      "AiccOut 'setup-start' (AiccHex ([Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\sshd', 'Start', '')))",
      String.raw`function AiccPower([string] $g) { $m = @(); try { $s = [Diagnostics.ProcessStartInfo]::new([Environment]::SystemDirectory + '\powercfg.exe', '/query SCHEME_CURRENT 238c9fa8-0aad-41ed-83f4-97be242c8f20 ' + $g); $s.UseShellExecute = $false; $s.CreateNoWindow = $true; $s.RedirectStandardInput = $true; $s.RedirectStandardOutput = $true; $s.RedirectStandardError = $true; $x = [Diagnostics.Process]::Start($s); $x.StandardInput.Close(); $e = $x.StandardError.ReadToEndAsync(); $o = $x.StandardOutput.ReadToEndAsync(); if ($x.WaitForExit(3000) -and $o.Wait(1000)) { foreach ($h in [regex]::Matches($o.Result, '0x[0-9a-fA-F]{8}(?=\r?$)', [Text.RegularExpressions.RegexOptions]::Multiline)) { $m += $h.Value } } else { try { $x.Kill() } catch { } } } catch { }; $m -join ' ' }`,
      "$q = ''; try { $q = [string] [Diagnostics.Process]::GetProcessesByName('sshd').Length } catch { }; AiccOut 'setup-sshd' $q",
      "AiccOut 'setup-sleep' (AiccPower '29f6c1db-86da-48c5-9fdb-f2b67b1f44da')",
      "AiccOut 'setup-hibernate' (AiccPower '9d7815a6-7ee4-497e-8888-515a05f02364')",
      'AiccOut end ok',
    ],
  },
  /**
   * Plan step L5.3, the upload: one exec for each of the row's three files
   * (`E`, its name), each `Z` bytes as base64 lines on standard input
   * (W_READER), into the staging folder `helper\.new-<K>\` (`K`, the first
   * file's exec's nonce). An existing device folder must be this install's
   * first. Then the folders are made one level at a time, as the sh table's
   * install makes them: each one, from the aicc folder down, is made only
   * when missing, and checked private before anything is made or written in
   * it; the owner file is written only once its device folder is checked.
   * The staging folder is made only by the helper's exec (one there already
   * is `busy`). The text is decoded whole and its length checked
   * (`short-upload`) before anything is written; the file written is read
   * back and its SHA-256 reported (`hash`), which the app compares with the
   * manifest's for that file.
   */
  install: {
    values: [{ name: 'size', variable: 'Z', re: WINDOWS_SIZE_RE }, { name: 'file', variable: 'E', re: WINDOWS_PART_RE }, { name: 'staging key', variable: 'K', re: NONCE_RE }],
    body: [
      W_OUT,
      ...W_BASE,
      `function AiccMk{try{[IO.File]::ReadAllText${W_OWNER} -ceq ${W_MARK}}catch{0}}`,
      String.raw`$G=$A+'\helper\.new-'+$K;$t=$G+'\conpty\'+$E;$x=[IO.Directory]::Exists($G);if('aicc-helper.exe' -ceq $E){$t=$G+'\'+$E;if($x){AiccNo busy}}elseif(!$x){AiccNo 'nothing-staged'}`,
      "if([IO.Directory]::Exists($A) -and !(AiccMk)){AiccNo 'not-this-install'}",
      // One level at a time: made when missing (`$q` takes what CreateDirectory gives back), checked, and only then the owner file.
      String.raw`foreach($v in $B,$A,($A+'\helper'),$G,($G+'\conpty')){try{$q=[IO.Directory]::CreateDirectory($v)}catch{AiccNo 'cannot-make-folder'};if(!(AiccPv $v)){AiccNo 'folder-not-private'};if($v -eq $A -and !(AiccMk)){try{[IO.File]::WriteAllText` + `(${W_OWNER},${W_MARK})}catch{AiccNo 'cannot-make-folder'}}};if(!(AiccMk)){AiccNo 'not-this-install'}`,
      ...W_READER,
      "try{$j=[Convert]::FromBase64String($r)}catch{$j=@()};if($j.Length -ne [long]$Z){AiccNo 'short-upload'}",
      `[IO.File]::WriteAllBytes($t,$j);$c=[Security.Cryptography.SHA256]::Create();AiccOut hash (${hexOf('[IO.File]::ReadAllBytes($t)')} -replace '-').ToLower();AiccOut end ok`,
    ],
  },
  /**
   * Step L5.3, the upload's commit: the staging folder `K`, with its three
   * files, becomes the helper folder `F`. One there by that name already (a
   * Check that installs this build again) is kept when its three files are
   * the staged ones (AiccHs: each file's hash, `-` for one that does not
   * read), and the staging folder goes: a session running that helper keeps
   * running and the Check passes. Otherwise it is removed first, as the sh
   * table's is. A file in use there (a session running that folder's
   * helper) or in the staging folder (a scanner still reading a new file),
   * which Windows answers as a sharing violation, gets one bounded wait
   * (WINDOWS_IN_USE_WAIT_MS) and one more try, then `file-in-use`.
   */
  commit: {
    values: [W_FOLDER, { name: 'staged nonce', variable: 'K', re: NONCE_RE }],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      String.raw`$G=$A+'\helper\.new-'+$K;$Q=$A+'\helper\'+$F;foreach($t in ${W_FILES}){if(!(AiccPv $G) -or ![IO.File]::Exists($G+'\'+$t)){AiccNo 'nothing-staged'}}`,
      String.raw`$c=[Security.Cryptography.SHA256]::Create();function AiccHs($p){$y=@();foreach($t in ${W_FILES}){try{$y+=${hexOf(String.raw`[IO.File]::ReadAllBytes($p+'\'+$t)`)}}catch{$y+='-'}};$y -join ','}`,
      "if([IO.Directory]::Exists($Q)){if(!(AiccPv $Q)){AiccNo 'folder-not-private'};if((AiccHs $Q) -ceq (AiccHs $G)){try{[IO.Directory]::Delete($G,1)}catch{};AiccOut end ok;AiccEnd 0}}",
      "function AiccMv{try{if([IO.Directory]::Exists($Q)){[IO.Directory]::Delete($Q,1)};[IO.Directory]::Move($G,$Q);1}catch{0}}",
      `if(!(AiccMv)){[Threading.Thread]::Sleep(${WINDOWS_IN_USE_WAIT_MS});if(!(AiccMv)){AiccNo 'file-in-use'}};AiccOut end ok`,
    ],
  },
  /** Step L5.3: the staging folder the app did not take (a file's hash was
   *  not the manifest's, or a later file did not arrive) is removed. */
  discard: {
    values: [{ name: 'staged nonce', variable: 'K', re: NONCE_RE }],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      String.raw`$G=$A+'\helper\.new-'+$K;if(AiccPv $G){try{[IO.Directory]::Delete($G,1)}catch{}};if([IO.Directory]::Exists($G)){AiccNo 'still-there'};AiccOut end ok`,
    ],
  },
  /** Step L5.3: `aicc-helper version`, through the launcher. */
  version: {
    values: [W_FOLDER, W_HASHES],
    body: [...W_BASE, ...W_LAUNCH, "$g='version'", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /** 2.1.3-beta.32 (plan D34): `aicc-helper tools`, through
   *  the launcher, as `version` runs. It only reads. */
  tools: {
    values: [W_FOLDER, W_HASHES],
    body: [...W_BASE, ...W_LAUNCH, "$g='tools'", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /** 2.1.3-beta.34 (lane MB): `aicc-helper memory`, through the launcher,
   *  as `tools` runs. It only reads. */
  memory: {
    values: [W_FOLDER, W_HASHES],
    body: [...W_BASE, ...W_LAUNCH, "$g='memory'", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /** Step L5.3: `aicc-helper selftest --nonce <N>`, through the launcher: its
   *  result line carries this exec's nonce, and on Windows its last member
   *  `job`, whether a holder started from an exec here left its job (L4.4). */
  selftest: {
    values: [W_FOLDER, W_HASHES],
    body: [...W_BASE, ...W_LAUNCH, "$g='selftest','--nonce',$N", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /**
   * Step L5.5: Remove, the sh table's: the device folder alone, after its
   * marker is read as this install's, then the aicc folder when it is left
   * empty. The owner file goes last: everything else in the device folder
   * first (AiccDl: its folders, each with what it holds, then its other
   * files). .NET Framework's recursive delete goes on past a file it cannot
   * delete and throws only at the end, so a file in use (a scanner, or a
   * console host still ending) would otherwise leave a folder with no owner
   * file, which every later Remove and Check refuses as another install's.
   * A file in use gets one bounded wait (WINDOWS_IN_USE_WAIT_MS) and one more
   * try, then `file-in-use`, with the owner file still there, so Remove can
   * be pressed again.
   */
  remove: {
    values: [],
    body: [
      W_OUT,
      ...W_BASE,
      "if(![IO.Directory]::Exists($A)){AiccOut gone yes;AiccOut end ok;AiccEnd 0}",
      W_EXISTING,
      String.raw`function AiccDl{try{foreach($v in [IO.Directory]::GetDirectories($A)){[IO.Directory]::Delete($v,1)};foreach($v in [IO.Directory]::GetFiles($A)){if($v -cne $A+'\owner'){[IO.File]::Delete($v)}};1}catch{0}}`,
      `if(!(AiccDl)){[Threading.Thread]::Sleep(${WINDOWS_IN_USE_WAIT_MS});if(!(AiccDl)){AiccNo 'file-in-use'}}`,
      String.raw`try{[IO.File]::Delete($A+'\owner');[IO.Directory]::Delete($A)}catch{AiccNo 'cannot-remove'};try{[IO.Directory]::Delete($B)}catch{};if([IO.Directory]::Exists($A)){AiccNo 'still-there'};AiccOut end ok`,
    ],
  },
  /** Step L5.5: `aicc-helper list --store <device>\store`, through the launcher. */
  list: {
    values: [W_FOLDER, W_HASHES],
    body: [...W_BASE, ...W_LAUNCH, `$g='list',${W_STORE}`, WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /** Step L5.5: `aicc-helper hold --detach` for one session, through the
   *  launcher, of the kind `K` (`away`: the away clock; `until-ended`: none).
   *  On Windows the helper writes its job reading (`AICC-JOB inside|outside`)
   *  on standard error once the record is printed (L4.4). */
  hold: {
    values: [W_FOLDER, W_HASHES, W_SESSION, { name: 'label', variable: 'L', re: LABEL_RE }, { name: 'holder kind', variable: 'K', re: HOLDER_KIND_RE }],
    body: [
      ...W_BASE,
      ...W_LAUNCH,
      `$g='hold',${W_STORE},'--session',$X,'--label',$L,('--'+$K);if('away' -ceq $K){$g+='${REMOTE_AWAY_SECS}'};$g+='--detach'`,
      WINDOWS_LAUNCH_MARK,
      'AiccEnd $c',
    ],
  },
  /**
   * Step L5.5: the hold with the away clock in an exec that stays open:
   * once the record is out it prints ANCHOR_HELD and waits
   * until the app ends the exec's standard input with the tab. A machine
   * whose holders stay in the ssh logon's job (L4.4's `inside`) starts every
   * tab's holder so: the holder lives as long as this exec.
   *
   * The wait is the helper's own standard input reader, the one its bridge
   * reads the exec's standard input with (Rust's, which reads a handle
   * opened for overlapped reads as F4 needs): the second start runs the
   * helper's `wait` mode (2.1.3-beta.30, plan step L4.9, helper/src/wait.rs;
   * docs/remote/helper-protocol.md section 4), a public command of the
   * helper's own that takes no argument, reads its standard input to its
   * end, keeps none of it, prints nothing and exits 0. It runs the files the
   * first start hashed. The script reader (W_READER) would hold it as well
   * and does not fit the budget with the start in form 2. A helper before
   * 2.1.3-beta.30 has no `wait` and answers it with a usage error at once,
   * which would end this exec and a holder kept in its job; the app starts
   * the helper of its own version, hashed by the launcher, so the anchor
   * and that mode ship together.
   *
   * One exception, recorded for the plan's owner (plan section 13: hash the
   * three files before every start). The second start is not hashed again:
   * the launcher's three hashes take some 400 characters and the anchor in
   * form 2 is within 20 of the budget. It starts the same file the first
   * start ran moments before, in a folder checked private (only the account,
   * SYSTEM or the administrators can change it), which is the window every
   * launch has between its hash and its start.
   */
  anchor: {
    values: [W_FOLDER, W_HASHES, W_SESSION, { name: 'label', variable: 'L', re: LABEL_RE }],
    body: [
      ...W_BASE,
      ...W_LAUNCH,
      `$g='hold',${W_STORE},'--session',$X,'--label',$L,'--away','${REMOTE_AWAY_SECS}','--detach'`,
      WINDOWS_LAUNCH_MARK,
      `if($c){AiccEnd $c};$o.WriteLine('AICC-RESULT '+$N+' ${ANCHOR_HELD}');$g='wait'`,
      WINDOWS_LAUNCH_MARK,
    ],
  },
  /** Step L5.5: `aicc-helper bridge` for one session, through the launcher:
   *  after the hash line the exec's standard input and output are the
   *  holder's connection, which the helper takes as they are. */
  bridge: {
    values: [W_FOLDER, W_HASHES, W_SESSION],
    body: [...W_BASE, ...W_LAUNCH, `$g='bridge',${W_STORE},'--session',$X`, WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /** Step L5.5: a session's own folder goes at its end, the sh table's: one
   *  whose holder still has a record is kept (`held`). */
  unsession: {
    values: [W_SESSION],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      String.raw`$Q=$A+'\sessions\'+$X;if(![IO.Directory]::Exists($Q)){AiccOut gone yes;AiccOut end ok;AiccEnd 0}`,
      String.raw`if([IO.File]::Exists($A+'\store\'+$X+'.json')){AiccNo held};if(!(AiccPv $Q)){AiccNo 'session-folder-not-private'}`,
      "try{[IO.Directory]::Delete($Q,1)}catch{AiccNo 'cannot-remove'};if([IO.Directory]::Exists($Q)){AiccNo 'still-there'};AiccOut end ok",
    ],
  },
  /**
   * Step L5.5, at a Check only: the sh table's sweep, split over two execs to
   * keep within the budget (C3). The app runs `list` first, through the
   * launcher, which drops the records of holders that are gone; this one
   * starts no program. The earlier builds' helper folders go, each named
   * with its files' size (`helpers-removed <folder>:<bytes>`), never this
   * build's (`F`) and none while the store holds a record (`<sid>.json`) or
   * one being written (`<sid>.json.<pid>.tmp`), as the sh table counts them;
   * the helper's own `.lock`, which stays once a holder has run, counts for
   * nothing. A store that does not read keeps them all. Each one kept is
   * named kept: a session kept there may still use it (the sh table reads
   * which folder each kept session names, which a Windows session's own
   * files write in a form this budget does not read). Then
   * every session folder whose holder has no record goes, at most
   * SWEEP_SESSIONS_MAX, each named with its size, and those with one are
   * named kept. A folder is read only when it and its parent are private
   * (AiccPv) and its name is a helper folder's or a session id's.
   */
  sweep: {
    values: [W_FOLDER],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      // AiccRm: a folder's files' size, then the folder; ` <name>:<bytes>` once it is gone, else nothing.
      String.raw`function AiccRm($p){$z=0;foreach($y in [IO.Directory]::GetFiles($p,'*',1)){$z+=[IO.FileInfo]::new($y).Length};try{[IO.Directory]::Delete($p,1);' '+[IO.Path]::GetFileName($p)+':'+$z}catch{}}`,
      String.raw`$S=$A+'\store';$k=0;if([IO.Directory]::Exists($S)){$k=1;try{$k=[IO.Directory]::GetFiles($S,'*.json*').Length}catch{}};$r='';$j='';$Q=$A+'\helper'`,
      `if(AiccPv $Q){foreach($V in [IO.Directory]::GetDirectories($Q)){$t=[IO.Path]::GetFileName($V);if($t -cne $F -and $t -cmatch '${HELPER_FOLDER_RE.source}' -and (AiccPv $V)){if($k){$j+=' '+$t}else{$r+=AiccRm $V}}}};AiccOut 'helpers-removed' $r;AiccOut 'helpers-kept' $j`,
      String.raw`$e='';$w='';$c=0;$S=$A+'\sessions';if(AiccPv $S){foreach($V in [IO.Directory]::GetDirectories($S)){$t=[IO.Path]::GetFileName($V);if($c -lt ${SWEEP_SESSIONS_MAX} -and $t -cmatch '${SID_RE.source}' -and (AiccPv $V)){if([IO.File]::Exists($A+'\store\'+$t+'.json')){$w+=' '+$t}else{$e+=AiccRm $V;$c++}}}};AiccOut 'sessions-removed' $e;AiccOut 'sessions-kept' $w;AiccOut end ok`,
    ],
  },
  /**
   * Plan step L8.2 (with L4.5): the helper's one-shot run mode, the sh
   * table's `run`, through the launcher. After the hash line `aicc-helper run
   * --nonce <N> --timeout <T>` reads its request line and the program's input
   * from the exec's standard input, and its standard output is the
   * program's, then its result line, last (helper/src/run.rs). The start is
   * the form its outer shell's row names (C1), which takes the exec's two
   * streams as they are, as the bridge's are. The program, its folder and its
   * exact command line (`line`, for a command file through cmd.exe) are in
   * the request, never on this command line: they are values the machine
   * reported.
   */
  run: {
    values: [W_FOLDER, W_HASHES, { name: 'run timeout', variable: 'M', re: RUN_TIMEOUT_RE }],
    body: [...W_BASE, ...W_LAUNCH, "$g='run','--nonce',$N,'--timeout',$M", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /**
   * Plan step L8.2: one read a provider's CLI makes on the machine, the sh
   * table's `cliread`, in a FRESH, EMPTY config folder made for it in the
   * device folder (`cli-<N>\home`, checked private, named to the CLI by its
   * config variable `E`) and removed after it. A Windows machine has no login
   * shell to find and start the CLI, so the read runs through the helper's run
   * mode, as a review's program does: the request on standard input names the
   * CLI by the path its Check found and its words (and, for a command file,
   * the exact cmd.exe line), and the run mode lays its environment over its
   * own, which this script gave the config variable. Its output comes back as
   * the run mode's (the program's output, then its result line), within the
   * run mode's bounds: at most 4 MiB, and its own fixed timeout
   * (WINDOWS_CLI_READ_SECS, the run mode's least).
   */
  cliread: {
    values: [W_FOLDER, W_HASHES, { name: 'config variable', variable: 'E', re: CONFIG_VAR_RE }],
    body: [
      ...W_BASE,
      ...W_LAUNCH,
      // Lane L8 part 1's fix round (review MINOR 6): the folder goes on every
      // path once it is made, as the sh table's `trap cl EXIT` removes it: a
      // refusal and the error trap end inside the try, and PowerShell runs
      // its finally on the way out (an exec killed from outside runs none,
      // on either table). `$z` is the folder's `home`, whose parent is it.
      String.raw`$T=$A+'\cli-'+$N;if([IO.Directory]::Exists($T)){AiccNo busy};$y=$T+'\home';try{$z=[IO.Directory]::CreateDirectory($y);if(!(AiccPv $T)){AiccNo 'folder-not-private'};[Environment]::SetEnvironmentVariable($E,$y)`,
      `$g='run','--nonce',$N,'--timeout',${WINDOWS_CLI_READ_SECS}`,
      WINDOWS_LAUNCH_MARK,
      '}finally{try{$z.Parent.Delete(1)}catch{}};AiccEnd $c',
    ],
  },
  /**
   * Plan step L8.2: one session's own files, the sh table's `files`, into
   * `sessions\<X>\` (each folder made when missing and checked private),
   * before its launch. `L` is the layout (`<name>:<size>`, joined by commas;
   * WINDOWS_FILES_LAYOUT_RE). The bytes come as the upload's do (plan C1:
   * never raw bytes through an outer shell), base64 lines on standard input
   * (windowsUploadLines), read whole by W_READER and decoded, and their
   * length checked against the layout's sizes (`short-upload`) before
   * anything is written. Each file is written to a staging name
   * (`.<name>.<N>`) and moved over its own name; a folder by that name is
   * refused (`file-is-a-folder`). A Windows machine has no clipboard stand-in
   * (step L8.3), so this script takes none and writes no `bin\` folder.
   */
  files: {
    values: [W_SESSION, { name: 'file layout', variable: 'L', re: WINDOWS_FILES_LAYOUT_RE }],
    body: [
      ...W_BASE,
      W_EXISTING,
      String.raw`$S=$A+'\sessions';$Q=$S+'\'+$X;foreach($v in $S,$Q){try{$z=[IO.Directory]::CreateDirectory($v)}catch{AiccNo 'cannot-make-session-folder'};if(!(AiccPv $v)){AiccNo 'session-folder-not-private'}}`,
      ...W_READER,
      "try{$j=[Convert]::FromBase64String($r)}catch{$j=@()};$p=0;foreach($e in $L.Split(',')){$p+=[long]$e.Split(':')[1]};if($j.Length -ne $p){AiccNo 'short-upload'}",
      // Lane L8 part 1's fix round (review NIT 7): a file there already is
      // replaced in one step (ReplaceFile), never deleted first; a file that
      // is not placed leaves no staging file behind.
      String.raw`$p=0;foreach($e in $L.Split(',')){$m,$s=$e.Split(':');$t=$Q+'\'+$m;if([IO.Directory]::Exists($t)){AiccNo 'file-is-a-folder'};$y=$Q+'\.'+$m+'.'+$N;$w=[IO.File]::Create($y);$w.Write($j,$p,$s);$w.Close();try{if([IO.File]::Exists($t)){[IO.File]::Replace($y,$t,[NullString]::Value)}else{[IO.File]::Move($y,$t)}}catch{[IO.File]::Delete($y);AiccNo 'cannot-place'};$p+=$s}`,
      "$o.WriteLine('AICC-RESULT '+$N+' end ok')",
    ],
  },
  /**
   * 2.1.3-beta.42 (PARI42 PR 6, D45): the sh table's `plugin`, the session's plugin tree, from the files `files` wrote flat into
   * `sessions\<X>\`: each of the names in `L` (the closed four, PLUGIN_NAMES_RE) moved to its place under `plugin\` there
   * (`.claude-plugin\plugin.json`, `skills\<name>\SKILL.md`), each folder made when missing and checked private (AiccPv: a
   * real folder of the user's with no access given to another), the file moved over the one a Restart of the tab left in one
   * step (Replace) or moved (Move). Every name is judged against the table below before anything is made or moved
   * (`bad-plugin-name`; no other name is made into a path); a file that is not there (`plugin-file-missing`), a folder where a
   * file goes (`file-is-a-folder`) and a session folder not there or not private are each refused. The one delete is the file of
   * a skill an earlier start was given and this one was not (LEFT44 (c)); the whole folder goes with the session (`unsession`, `sweep`). A script of its own, not a step of `files`: that one has 7 of the
   * WINDOWS_SCRIPT_MAX characters free.
   */
  plugin: {
    values: [W_SESSION, { name: 'plugin files', variable: 'L', re: PLUGIN_NAMES_RE }],
    body: [
      ...W_BASE,
      W_EXISTING,
      String.raw`$Q=$A+'\sessions\'+$X;if(![IO.Directory]::Exists($Q)){AiccNo 'no-session-folder'};if(!(AiccPv $Q)){AiccNo 'session-folder-not-private'}`,
      `$h=@{${PLUGIN_TREE.map(([flat, rel]) => `'${flat}'='${rel.replace(/\//g, '\\')}'`).join(';')}}`,
      String.raw`function AiccMk($f){$z=[IO.Directory]::CreateDirectory($f);if(!(AiccPv $f)){AiccNo 'plugin-folder-not-private'}}`,
      "foreach($m in $L.Split(',')){if(!$h.ContainsKey($m)){AiccNo 'bad-plugin-name'}}",
      String.raw`$R=$Q+'\plugin';AiccMk $R`,
      String.raw`foreach($m in $L.Split(',')){$g=$h[$m];$y=$Q+'\'+$m;if(![IO.File]::Exists($y)){AiccNo 'plugin-file-missing'};$e=$g.Split('\');$w=$R;foreach($k in $e[0..($e.Length-2)]){$w+='\'+$k;AiccMk $w};$t=$R+'\'+$g;if([IO.Directory]::Exists($t)){AiccNo 'file-is-a-folder'};try{if([IO.File]::Exists($t)){[IO.File]::Replace($y,$t,[NullString]::Value)}else{[IO.File]::Move($y,$t)}}catch{AiccNo 'cannot-place'}}`,
      String.raw`foreach($m in $h.Keys){$t=$R+'\'+$h[$m];if($L.Split(',') -cnotcontains $m -and [IO.File]::Exists($t)){AiccMk ($R+'\skills');AiccMk ([IO.Path]::GetDirectoryName($t));[IO.File]::Delete($t)}}`,
      "$o.WriteLine('AICC-RESULT '+$N+' end ok')",
    ],
  },
  /** LEFT44 (c): the sh table's `homeskills`, by the same rules; a junction or link is told by its own attributes. */
  homeskills: {
    loaded: true,
    values: [W_SESSION, { name: 'cli folder', variable: 'H', re: CLI_HOME_RE }, { name: 'skill files', variable: 'L', re: SKILL_FILES_RE }],
    body: [
      W_OUT,
      ...W_BASE,
      `if($L -cne '-'){${W_EXISTING}}`,
      String.raw`$Q=$A+'\sessions\'+$X;if($L -cne '-' -and (![IO.Directory]::Exists($Q) -or !(AiccPv $Q))){AiccNo 'session-folder-not-private'}`,
      String.raw`$C=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile).TrimEnd('\')+'\'+$H;$S=$C+'\skills'`,
      "function AiccLn($p){$a=[int]([IO.FileInfo]$p).Attributes;$a -ne -1 -and ($a -band 1024)}",
      "if((AiccLn $C) -or (AiccLn $S)){AiccOut skills linked;AiccOut end ok;AiccEnd 0}",
      // Two passes, as the sh script's: every skill not named is taken away before any named one is placed.
      `foreach($put in $false,$true){foreach($e in '${PLUGIN_SKILLS.map(([flat, name]) => `${flat}:${name}`).join(' ')}'.Split(' ')){$m,$w=$e.Split(':');if(($L.Split(',') -ccontains $m) -ne $put){continue};$f=$S+'\\'+$w;$k=$f+'\\${STAGED_SKILL_MARK}';$y=[IO.File]::Exists($k) -and !(AiccLn $f) -and !(AiccLn $k)`
        + String.raw`;if($put){if(!$y){if(AiccLn $f){AiccOut linked skill;continue};if([IO.Directory]::Exists($f) -or [IO.File]::Exists($f)){AiccOut own skill;continue}};$z=[IO.Directory]::CreateDirectory($f);[IO.File]::Copy($Q+'\sk-mark',$k,$true);$t=$f+'\SKILL.md';try{if([IO.File]::Exists($t)){[IO.File]::Replace($Q+'\'+$m,$t,[NullString]::Value)}else{[IO.File]::Move($Q+'\'+$m,$t)}}catch{AiccNo 'cannot-place'}}elseif($y){try{[IO.File]::Delete($f+'\SKILL.md');[IO.File]::Delete($k)}catch{AiccOut left skill};try{[IO.Directory]::Delete($f)}catch{}}}}`,
      "AiccOut end ok",
    ],
  },
  /**
   * Plan step L8.2 (lane L8 part 1's fix round, review MAJOR 1): the host
   * files a session's launch reads first, the sh table's `reads`, printed as
   * data and written nowhere. LOADED (C3). `Q` is the sh table's standard
   * input as base64 (session-files.ts hostReadsInput): the session folder on
   * one line, then one `<from> <path>` line per read. The session folder
   * counts only when it is a drive path to a folder that no link or junction
   * leads to (AiccLk) and is not the profile folder or a folder above it,
   * and the checkout root only then (W_CHECKOUT_ROOT). Each read is
   * AiccOne's: a `home` one as Claude Code reads the account's own file,
   * `cwd` and `checkout` as project files. `cwd-followed` reads the folder's
   * files as Claude Code reads them there: through a link or junction, no
   * owner asked, up to MAX_PROJECT_SETTINGS_BYTES, the folder also when it is
   * the profile folder.
   */
  reads: {
    loaded: true,
    values: [{ name: 'reads input', variable: 'Q', re: WINDOWS_INPUT_RE }],
    body: [
      W_OUT,
      ...W_PRIVATE,
      W_LAYOUT,
      W_EXISTING,
      W_INPUT,
      W_HOME,
      ...W_PATHS,
      W_PROCESS,
      W_OWN,
      W_ONE,
      String.raw`$w='';$c=$l[0];$fw='';if($c -like '?:\*'){try{$c=[IO.Path]::GetFullPath($c).TrimEnd('\');if([IO.Directory]::Exists($c)){$fw=$c;if(!(AiccLk $c)){$w=$c}}}catch{}};if($w -and (AiccAb $w $h)){$w=''}`,
      ...W_CHECKOUT_ROOT,
      `$ix=0;foreach($e in $l){if($ix -ge 1 -and $ix -lt $l.Length-1){$k,$p=$e.Split(' ',2);$bs='';$hm=0;$mx=${HOST_READ_MAX};if($k -ceq 'home'){$bs=$h;$hm=1}elseif($k -ceq 'cwd'){$bs=$w}elseif($k -ceq 'checkout'){$bs=$ck}elseif($k -ceq 'cwd-followed'){$bs=$fw;$hm=1;$mx=${MAX_PROJECT_SETTINGS_BYTES}};if($bs -and $p){AiccOne ($ix-1) $bs $p $hm $mx}};$ix++}`,
      'AiccOut end ok',
    ],
  },
  /**
   * Plan step L8.2 (lane L8 part 1's fix round, review MAJOR 2): the
   * material of a review on the machine, the sh table's `reviewread`, read
   * by review-diff.ts's rules and printed as data (hex), written nowhere but
   * the run's own folder in the device folder, `rv-<N>`, which goes on every
   * path once it is made (the finally). LOADED (C3). `Q` is the sh table's
   * standard input as base64 (review.ts readHostReviewMaterial): the project
   * folder, the mode (`working`, `range` or `paths`), then the range or the
   * named files one a line. The folder counts only when it is a drive path
   * to a real folder (`no-project-folder`) that no link or junction leads to
   * (`project-through-link`: there is no `pwd -P` here to see where it
   * lands) and that is not the profile folder or a folder above it
   * (`project-is-home`). Each mode as the sh table's (W_REVIEW_PATHS,
   * W_REVIEW_GIT, W_REVIEW_RANGE, W_REVIEW_WORKING).
   */
  reviewread: {
    loaded: true,
    values: [{ name: 'review input', variable: 'Q', re: WINDOWS_INPUT_RE }],
    body: [
      W_OUT,
      ...W_PRIVATE,
      W_LAYOUT,
      W_EXISTING,
      W_INPUT,
      W_HOME,
      ...W_PATHS,
      W_QUOTE,
      W_PROCESS,
      ...W_HEX,
      `$mx=${REVIEW_READ_MAX}`,
      String.raw`$w='';$c=$l[0];$md=$l[1];if($c -like '?:\*'){try{$c=[IO.Path]::GetFullPath($c).TrimEnd('\');if([IO.Directory]::Exists($c)){$w=$c}}catch{}};if(!$w){AiccNo 'no-project-folder'};if(AiccLk $w){AiccNo 'project-through-link'};if(AiccAb $w $h){AiccNo 'project-is-home'}`,
      "if($md -cnotin ('working','range','paths')){AiccNo 'bad-mode'}",
      String.raw`$tf=$A+'\rv-'+$N;if([IO.Directory]::Exists($tf)){AiccNo busy}`,
      'try{',
      "$z=[IO.Directory]::CreateDirectory($tf);if(!(AiccPv $tf)){AiccNo 'cannot-prepare'}",
      "if($md -ceq 'paths'){",
      ...W_REVIEW_PATHS,
      '}else{',
      ...W_REVIEW_GIT,
      "if($md -ceq 'range'){",
      ...W_REVIEW_RANGE,
      '}else{',
      ...W_REVIEW_WORKING,
      '}}',
      'AiccOut end ok',
      String.raw`}finally{try{[IO.Directory]::Delete($tf,1)}catch{}}`,
    ],
  },
  /**
   * Lane L8 part 2 (2.1.3-beta.30, its open point G1, with the helper's step
   * L4.11): `aicc-helper field --file <E> --key <Z>`, the sh table's `field`,
   * through the launcher. The helper reads the file under the profile folder
   * (helper/src/field.rs path_under_windows, from the logon's USERPROFILE),
   * `E` relative to it with `/` between names as the provider package writes
   * it, and prints the string or nothing. Writes nothing.
   */
  field: {
    values: [W_FOLDER, W_HASHES, { name: 'field file', variable: 'E', re: WINDOWS_FIELD_FILE_RE }, { name: 'field key', variable: 'Z', re: WINDOWS_FIELD_KEY_RE }],
    body: [...W_BASE, ...W_LAUNCH, "$g='field','--file',$E,'--key',$Z", WINDOWS_LAUNCH_MARK, 'AiccEnd $c'],
  },
  /**
   * Plan step L8.1: every sign-in on the machine in one exec, the sh table's
   * `accounts`, through the launcher. LOADED (C3): its values and its reads
   * are more than the budget. The machine's own (`E`, its identity file,
   * and `X`, its credentials file, under the profile folder), then each
   * account folder in `.aicc\accounts\` of the profile folder (W_ACCOUNTS)
   * that holds the app's marker (`K` and `L`, the file names in it). Each
   * file is read by the helper's field mode with its keys (`Z`, the
   * identity's; `ZC`, the credentials'), never by the script: after a line
   * `AICC-FIELD <N> <own or profile id> <id or cr>`, the helper's one JSON
   * object, or nothing. The three files are hashed again before each start
   * after the first (W_REHASH). A folder whose marker names another install
   * is not read (`AICC-FIELD <N> <profile id> elsewhere`); one with the
   * marker of the builds before the install id was in it is read, after
   * `AICC-FIELD <N> <profile id> old`. The accounts folder, when it is there,
   * must be a private real folder of the account's
   * (`accounts-folder-not-private`), as each account folder must be to be
   * read (AiccMr). Writes nothing.
   */
  accounts: {
    loaded: true,
    values: [
      W_FOLDER, W_HASHES,
      { name: 'own identity file', variable: 'E', re: FIELD_FILE_RE }, { name: 'own credentials file', variable: 'X', re: FIELD_FILE_RE },
      { name: 'identity file name', variable: 'K', re: PLAIN_NAME_RE }, { name: 'credentials file name', variable: 'L', re: PLAIN_NAME_RE },
      { name: 'identity keys', variable: 'Z', re: FIELD_KEYS_RE }, { name: 'credentials keys', variable: 'ZC', re: FIELD_KEYS_RE },
    ],
    body: [
      W_OUT,
      ...W_BASE,
      ...W_LAUNCH,
      W_ACCOUNTS,
      W_MARKER,
      "$rd=@(('own id '+$E+' '+$Z),('own cr '+$X+' '+$ZC))",
      `if([int]([IO.FileInfo]$ac).Attributes -ne -1){if(!(AiccPv $ac)){AiccNo 'accounts-folder-not-private'};foreach($qa in [IO.Directory]::GetDirectories($ac)){$tn=[IO.Path]::GetFileName($qa);if($tn -cmatch ${W_PROFILE}){$mk=AiccMr $qa;$xk='aicc-account 1 '+$tn;if($mk -ceq $xk+' '+$I -or $mk -ceq $xk){if($mk -ceq $xk){$o.WriteLine('AICC-FIELD '+$N+' '+$tn+' old')};$rd+=($tn+' id .aicc/accounts/'+$tn+'/'+$K+' '+$Z),($tn+' cr .aicc/accounts/'+$tn+'/'+$L+' '+$ZC)}elseif($mk.StartsWith($xk+' ',[StringComparison]::Ordinal)){$o.WriteLine('AICC-FIELD '+$N+' '+$tn+' elsewhere')}}}}`,
      "foreach($re in $rd){$sp=$re.Split(' ');$o.WriteLine('AICC-FIELD '+$N+' '+$sp[0]+' '+$sp[1])",
      ...W_REHASH,
      "$g='field','--file',$sp[2],'--keys',$sp[3]",
      WINDOWS_LAUNCH_MARK,
      '}',
      'AiccOut end ok',
    ],
  },
  /**
   * Plan step L8.1: one account's folder, the sh table's `account`:
   * `.aicc\accounts\<K>\` in the profile folder (W_ACCOUNTS), made at its
   * sign-in (`make`, the mode `MD`), brought up to date at a launch on it (`refresh`, which
   * makes nothing: a folder that is not there answers `gone`), or adopted
   * (`adopt`: only its marker is rewritten). LOADED (C3). The marker rules
   * are the sh table's (AiccMr; AiccMw writes this install's by a staging
   * file moved over it). Its links: each folder of `L` is a junction to the
   * same name in the CLI's own folder `RF` of the profile folder (made there
   * when missing, as the CLI makes it), by cmd.exe's own `mklink /J` from
   * SystemRoot, started with no shell of the account's (AiccJn); a profile
   * folder whose path holds `%` is refused (`home-not-plain`), as cmd.exe
   * would read it as a variable. A junction there already whose folder is
   * there is kept: .NET Framework reads no junction's target, so one is
   * replaced only when it leads nowhere; an empty real folder in its place
   * goes, and anything else is left and reported (`own <name>`). Each file
   * of `E` (the provider's shared instructions: Claude Code's CLAUDE.md, the
   * second CLI's AGENTS.md) is a COPY of the same name in `RF`, written by a
   * staging file moved over it, with the SHA-256 of its bytes recorded
   * beside it (`.aicc-copy.<name>`, AiccHb). At each `make` and `refresh`
   * (each launch on the account) a copy whose shared file changed is written
   * again, one with no shared file left goes (as the sh table's link then
   * leads nowhere), and a file there whose bytes are neither the record's
   * nor the shared file's is the account's own: left and reported (`own
   * <name>`), as anything else in its place is. A link there that leads to a
   * file is kept, as a junction is; one that leads nowhere is removed as a
   * link. A shared file that cannot be read, a copy that cannot be written
   * and its record that cannot be written each refuse (`cannot-copy`); a link
   * that cannot be made refuses (`cannot-link`), as the sh table's does. Why
   * a copy, not a link: a symbolic link to a file needs an administrator or
   * developer mode; a hard link needs neither, but needs the shared file to
   * be there already and on the same volume, and once an editor saves that
   * file by moving a new one over it the link keeps the old text, and .NET
   * Framework cannot tell such a link from the account's own file. This
   * computer's own Windows accounts get a copy too (account-profiles.ts
   * writeUserScopeClaudeMd writes each profile's CLAUDE.md at each start).
   * The difference from a POSIX machine: what the account's CLI writes into
   * its copy stays the account's (that copy is its own from then on),
   * where on a POSIX machine a write in place goes through the link to the
   * shared file. The shared folder must be the account's (or the
   * Administrators group's, fact F9). Its settings copy `FN`: `Z` is `keep` (left), `0`
   * (removed) or its size, whose bytes are `X` (base64url, checked against
   * the size: `short-upload`), written to a staging file moved over it. It
   * is written or removed only while the file there is still the one `YH`
   * names, as the sh table's (AiccWas, by AiccHb; `settings changed` when it
   * is not, the staged file gone and nothing else touched). With `any` a link
   * there is removed first, never written through. Its sign-in files are the
   * CLI's own, never written.
   */
  account: {
    loaded: true,
    values: [
      { name: 'profile id', variable: 'K', re: ACCOUNT_PROFILE_RE }, { name: 'mode', variable: 'MD', re: /^(make|refresh|adopt)$/ },
      { name: 'home config folder', variable: 'RF', re: PLAIN_NAME_RE }, { name: 'linked folders', variable: 'L', re: PLAIN_NAMES_RE },
      { name: 'linked files', variable: 'E', re: PLAIN_NAMES_RE }, { name: 'settings file name', variable: 'FN', re: SETTINGS_NAME_RE },
      { name: 'settings copy', variable: 'Z', re: ACCOUNT_SETTINGS_RE }, { name: 'settings held', variable: 'YH', re: ACCOUNT_SETTINGS_HELD_RE },
      { name: 'settings bytes', variable: 'X', re: WINDOWS_SETTINGS_BYTES_RE }, { name: 'first run', variable: 'FR', re: ACCOUNT_FIRST_RUN_RE },
    ],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      W_HOME,
      W_ACCOUNTS,
      W_MARKER,
      String.raw`function AiccMw($q){$mf=$q+'\.aicc-account';$mw=$mf+'.'+$N;$ok=1;try{[IO.File]::WriteAllText($mw,'aicc-account 1 '+$K+' '+$I);if([IO.File]::Exists($mf)){[IO.File]::Replace($mw,$mf,[NullString]::Value)}else{[IO.File]::Move($mw,$mf)}}catch{$ok=0;try{[IO.File]::Delete($mw)}catch{}};$ok}`,
      String.raw`function AiccJn($jl,$jt){$ok=0;$si=[Diagnostics.ProcessStartInfo]::new($env:SystemRoot+'\System32\cmd.exe','/d /v:off /c mklink /J "'+$jl+'" "'+$jt+'"');$si.UseShellExecute=0;$si.RedirectStandardInput=1;$si.RedirectStandardOutput=1;$si.RedirectStandardError=1;$si.CreateNoWindow=1;$px=$null;try{$px=[Diagnostics.Process]::Start($si)}catch{};if($px){$px.StandardInput.Close();$z1=$px.StandardError.ReadToEndAsync();$z2=$px.StandardOutput.ReadToEnd();$px.WaitForExit();$at=[int]([IO.FileInfo]$jl).Attributes;$ok=$px.ExitCode -eq 0 -and $at -ne -1 -and ($at -band 1040) -eq 1040};$ok}`,
      String.raw`if($h -match '%'){AiccNo 'home-not-plain'};$qa=$ac+'\'+$K;$G=$h+'\'+$RF;$xk='aicc-account 1 '+$K`,
      "if([int]([IO.FileInfo]$ac).Attributes -eq -1){if($MD -cne 'make'){AiccOut gone yes;AiccOut end ok;AiccEnd 0};try{$z1=[IO.Directory]::CreateDirectory($ac)}catch{AiccNo 'cannot-make-accounts-folder'}};if(!(AiccPv $ac)){AiccNo 'accounts-folder-not-private'}",
      "if([int]([IO.FileInfo]$qa).Attributes -ne -1){$mk=AiccMr $qa;if($mk -ceq $xk+' '+$I){}elseif($mk -ceq $xk){if(!(AiccMw $qa)){AiccNo 'cannot-write-marker'};AiccOut adopted old}elseif($mk.StartsWith($xk+' ',[StringComparison]::Ordinal)){if($MD -cne 'adopt'){AiccNo 'account-folder-elsewhere'};if(!(AiccMw $qa)){AiccNo 'cannot-write-marker'};AiccOut adopted elsewhere}else{AiccNo 'account-folder-not-the-apps'}}else{if($MD -cne 'make'){AiccOut gone yes;AiccOut end ok;AiccEnd 0};try{$z1=[IO.Directory]::CreateDirectory($qa)}catch{AiccNo 'cannot-make-account-folder'};if(!(AiccPv $qa)){AiccNo 'account-folder-not-private'};if(!(AiccMw $qa)){AiccNo 'cannot-write-marker'}}",
      "if($MD -ceq 'adopt'){AiccOut end ok;AiccEnd 0}",
      "if([int]([IO.FileInfo]$G).Attributes -eq -1){try{$z1=[IO.Directory]::CreateDirectory($G)}catch{AiccNo 'cannot-make-shared-folder'}};if(![IO.Directory]::Exists($G)){AiccNo 'shared-folder-not-a-folder'};try{$gw=[IO.Directory]::GetAccessControl($G,4).GetOwner([Security.Principal.SecurityIdentifier]).Value}catch{$gw=''};if($gw -ne $u.Value -and $gw -ne 'S-1-5-32-544'){AiccNo 'shared-folder-not-yours'}",
      String.raw`foreach($nm in $L.Split(',')){$tg=$G+'\'+$nm;$ln=$qa+'\'+$nm;if([int]([IO.FileInfo]$tg).Attributes -eq -1){try{$z1=[IO.Directory]::CreateDirectory($tg)}catch{AiccNo 'cannot-make-shared-folder'}};$at=[int]([IO.FileInfo]$ln).Attributes;$mn=1;if($at -ne -1 -and ($at -band 1024)){if([IO.Directory]::Exists($ln)){$mn=0}else{try{if($at -band 16){[IO.Directory]::Delete($ln)}else{[IO.File]::Delete($ln)}}catch{AiccNo 'cannot-relink'}}}elseif($at -ne -1 -and ($at -band 16)){try{[IO.Directory]::Delete($ln)}catch{AiccOut own $nm;$mn=0}}elseif($at -ne -1){AiccOut own $nm;$mn=0};if($mn -and !(AiccJn $ln $tg)){AiccNo 'cannot-link'}}`,
      String.raw`function AiccHb($by){[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($by)).Replace('-','').ToLower()}`,
      String.raw`foreach($nm in $E.Split(',')){$tg=$G+'\'+$nm;$ln=$qa+'\'+$nm;$rc=$qa+'\.aicc-copy.'+$nm;$at=[int]([IO.FileInfo]$ln).Attributes;$mn=1;$rh='';$hs='';$th='';$ty=[IO.File]::Exists($tg);if($ty){try{$bt=[IO.File]::ReadAllBytes($tg)}catch{AiccNo 'cannot-copy'};$th=AiccHb $bt};if($at -ne -1 -and ($at -band 1024)){if([IO.File]::Exists($ln)){$mn=0}else{try{if($at -band 16){[IO.Directory]::Delete($ln)}else{[IO.File]::Delete($ln)}}catch{AiccNo 'cannot-relink'}}}elseif($at -ne -1 -and ($at -band 16)){try{[IO.Directory]::Delete($ln)}catch{AiccOut own $nm;$mn=0}}elseif($at -ne -1){$ra=[int]([IO.FileInfo]$rc).Attributes;if($ra -ne -1 -and !($ra -band 1040)){try{$rh=[IO.File]::ReadAllText($rc)}catch{}};try{$hs=AiccHb ([IO.File]::ReadAllBytes($ln))}catch{$hs='-'};if($hs -cne $th -and $hs -cne $rh){AiccOut own $nm;$mn=0}};if($mn){$hv=[IO.File]::Exists($ln);if($ty){if(!$hv -or $hs -cne $th){$sw=$rc+'.'+$N;try{[IO.File]::WriteAllBytes($sw,$bt);if($hv){[IO.File]::Replace($sw,$ln,[NullString]::Value)}else{[IO.File]::Move($sw,$ln)}}catch{try{[IO.File]::Delete($sw)}catch{};AiccNo 'cannot-copy'}};if($rh -cne $th){$ra=[int]([IO.FileInfo]$rc).Attributes;try{if($ra -ne -1 -and ($ra -band 1024)){[IO.File]::Delete($rc)};[IO.File]::WriteAllText($rc,$th)}catch{AiccNo 'cannot-copy'}}}elseif($hv){try{[IO.File]::Delete($ln);[IO.File]::Delete($rc)}catch{AiccNo 'cannot-relink'}}}}`,
      // The file at $p is still the one the app read (`YH`, the sh table's `was`): a link, a folder and a file that cannot be read never are.
      String.raw`function AiccWas($p){$ok=$YH -ceq 'any';if(!$ok){$pa=[int]([IO.FileInfo]$p).Attributes;if($pa -eq -1){$ok=$YH -ceq '-'}elseif(!($pa -band 1040)){try{$ok=(AiccHb ([IO.File]::ReadAllBytes($p))) -ceq $YH}catch{}}};$ok}`,
      String.raw`$sf=$qa+'\'+$FN;if([IO.Directory]::Exists($sf)){AiccNo 'settings-is-a-folder'}`,
      String.raw`if($Z -cne 'keep'){if([long]$Z -gt 0){$bt=[byte[]]@();if($X -cne '-'){try{$tx=$X.Replace('-','+').Replace('_','/');$tx+='='*((4-$tx.Length%4)%4);$bt=[Convert]::FromBase64String($tx)}catch{}};if($bt.Length -ne [long]$Z){AiccNo 'short-upload'};$sw=$qa+'\.'+$FN+'.'+$N;try{[IO.File]::WriteAllBytes($sw,$bt);if(AiccWas $sf){$at=[int]([IO.FileInfo]$sf).Attributes;if($at -ne -1 -and ($at -band 1024)){[IO.File]::Delete($sf)};if([IO.File]::Exists($sf)){[IO.File]::Replace($sw,$sf,[NullString]::Value)}else{[IO.File]::Move($sw,$sf)}}else{[IO.File]::Delete($sw);AiccOut settings changed}}catch{try{[IO.File]::Delete($sw)}catch{};AiccNo 'cannot-place'}}elseif(AiccWas $sf){try{[IO.File]::Delete($sf)}catch{AiccNo 'cannot-remove-settings'}}else{AiccOut settings changed}}`,
      String.raw`if($FR -cne '-'){$fp=$FR.Split(':');$ff=$qa+'\'+$fp[0];if([int]([IO.FileInfo]$ff).Attributes -eq -1){try{[IO.File]::WriteAllText($ff,'{"'+$fp[1]+'":true}'+[string][char]10)}catch{AiccNo 'cannot-place'}}}`,
      'AiccOut end ok',
    ],
  },
  /**
   * Switch account on a machine keeps the MCP servers, the sh table's
   * `carryservers`, by the same rule. LOADED (C3). `KF` and `KT` are the
   * sign-in the tab ran on and the one it goes to (a profile id, or `-`, the
   * machine's own), `RF` the settings file, `X` the folder the next start runs
   * in (base64url). Both files stay on the machine: it prints words and names
   * (hex of their JSON), never an entry. The new file is staged beside the
   * target and replaces it only while it is as it was read.
   */
  carryservers: {
    loaded: true,
    values: [
      { name: 'from sign-in', variable: 'KF', re: ACCOUNT_SOURCE_RE }, { name: 'to sign-in', variable: 'KT', re: ACCOUNT_SOURCE_RE },
      { name: 'settings file name', variable: 'RF', re: PLAIN_NAME_RE }, { name: 'folder', variable: 'X', re: WINDOWS_INPUT_RE },
    ],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      W_HOME,
      W_ACCOUNTS,
      W_MARKER,
      "$t=$X.Replace('-','+').Replace('_','/');$t+='='*((4-$t.Length%4)%4);$cwd=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($t))",
      "function AiccFin($c,$y){AiccOut carried $c;if($y){AiccOut why $y};AiccOut end ok;AiccEnd 0}",
      "function AiccHx($v){[BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes([string]$v)).Replace('-','').ToLower()}",
      "function AiccAt($p){if($p -ceq '-'){$h+'\\'+$RF}else{$dn=$ac+'\\'+$p;if((AiccMr $dn) -cne 'aicc-account 1 '+$p+' '+$I){AiccFin nothing 'no-account-folder'};$dn+'\\'+$RF}}",
      "$sp=AiccAt $KF;$tp=AiccAt $KT",
      "if(![IO.File]::Exists($sp)){AiccFin nothing 'no-file'};$ga=[int]([IO.FileInfo]$tp).Attributes;if($ga -ne -1 -and ($ga -band 1040)){AiccFin nothing 'not-a-file'}",
      `foreach($fl in $sp,$tp){if([IO.File]::Exists($fl) -and ([IO.FileInfo]$fl).Length -gt ${CARRY_SERVERS_MAX_BYTES}){AiccFin nothing 'too-large'}}`,
      "$had=[IO.File]::Exists($tp);$gb=[byte[]]@(123,125);try{$sb=[IO.File]::ReadAllBytes($sp);if($had){$gb=[IO.File]::ReadAllBytes($tp)};$dc=[Text.UTF8Encoding]::new($false,$true);$stx=[regex]::Replace($dc.GetString($sb),'^\\uFEFF','');$ttx=[regex]::Replace($dc.GetString($gb),'^\\uFEFF','')}catch{AiccFin nothing unreadable}",
      "$rx=[regex]'\"[^\"\\\\\\x00-\\x1f]*(?:\\\\.[^\"\\\\\\x00-\\x1f]*)*\"|[{}\\[\\]:,]|[^\\s{}\\[\\]:,\"]+|\"'",
      "function AiccTk($s){$ms=$rx.Matches($s);$ct=$ms.Count;$v=[string[]]::new($ct);$at=[int[]]::new($ct);$px=0;while($px -lt $ct){$m=$ms[$px];$v[$px]=$m.Value;$at[$px]=$m.Index;$px++};@{'v'=$v;'at'=$at;'n'=$ct}}",
      // Whether a text is JSON, by the whole grammar: each string becomes the mark 1 and each number or word the mark 2,
      // then every object and list of marks becomes a mark, until nothing changes; one object leaves one mark 2.
      String.raw`$qs=[regex]'"(?>[^"\\\x00-\x1f]+|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"';$ql=[regex]'(?<![^ \t\r\n{}\[\]:,])(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)(?![^ \t\r\n{}\[\]:,])';$qc=[regex]'\{(?:\x01:[\x01\x02](?:,\x01:[\x01\x02])*)?\}|\[(?:[\x01\x02](?:,[\x01\x02])*)?\]'`,
      String.raw`function AiccWh($s){$r=$false;$m=[string][char]2;if($s.IndexOf([char]1) -lt 0 -and $s.IndexOf([char]2) -lt 0){$s=[regex]::Replace($ql.Replace($qs.Replace($s,[string][char]1),$m),'[ \t\r\n]+','');if($s.Length -gt 0 -and $s[0] -eq [char]'{'){$wl=-1;while($s.Length -ne $wl){$wl=$s.Length;$s=$qc.Replace($s,$m)};$r=[string]::Equals($s,$m,4)}};$r}`,
      "function AiccSk($k,$px){$v=$k['v'];$dp=0;if($v[$px] -ceq '{' -or $v[$px] -ceq '['){$dp=1};$px++;while($dp -gt 0 -and $px -lt $k['n']){$c=$v[$px];if($c -ceq '{' -or $c -ceq '['){$dp++}elseif($c -ceq '}' -or $c -ceq ']'){$dp--};$px++};$px}",
      "function AiccEq($p,$q){[string]::Equals($p,$q,4)}",
      "function AiccMb($k,$px,$key){$v=$k['v'];$r=-1;if($px -ge 0 -and $v[$px] -ceq '{'){$jx=$px+1;while($r -lt 0 -and $jx -lt $k['n'] -and $v[$jx] -cne '}'){if(AiccEq $v[$jx] $key){$r=$jx+2}else{$jx=AiccSk $k ($jx+2);if($v[$jx] -ceq ','){$jx++}}}};$r}",
      "function AiccRw($k,$px){$e=AiccSk $k $px;[string]::Join('',$k['v'],$px,$e-$px)}",
      "if(!(AiccWh $stx) -or !(AiccWh $ttx)){AiccFin nothing unreadable};$sk=AiccTk $stx;$tk=AiccTk $ttx",
      "$ins=@{};$added=[Collections.Generic.List[string]]::new();$kept=[Collections.Generic.List[string]]::new()",
      "function AiccIn($px,$tx){if($tx){if($ins.ContainsKey($px)){$ins[$px]=$ins[$px]+','+$tx}else{$ins[$px]=$tx}}}",
      "function AiccMi($so,$to){$out=[Collections.Generic.List[string]]::new();$v=$sk['v'];$jx=$so+1;while($jx -lt $sk['n'] -and $v[$jx] -cne '}'){$key=$v[$jx];$val=$jx+2;if($key -cne '\"conductor\"' -and $key -cne '\"conductor-vision\"'){$at=-1;if($to -ge 0){$at=AiccMb $tk $to $key};if($at -lt 0){$out.Add($key+':'+(AiccRw $sk $val));$added.Add($key)}elseif(!(AiccEq (AiccRw $tk $at) (AiccRw $sk $val))){$kept.Add($key)}};$jx=AiccSk $sk $val;if($v[$jx] -ceq ','){$jx++}};[string]::Join(',',$out)}",
      "function AiccSv($se,$te){$rs='';$sm=AiccMb $sk $se '\"mcpServers\"';if($sm -ge 0 -and $sk['v'][$sm] -ceq '{'){$tm=-1;if($te -ge 0){$tm=AiccMb $tk $te '\"mcpServers\"'};if($tm -lt 0){$sx=AiccMi $sm -1;if($sx){$rs='\"mcpServers\":{'+$sx+'}'}}elseif($tk['v'][$tm] -ceq '{'){AiccIn $tm (AiccMi $sm $tm)}};$rs}",
      "function AiccAp($se,$te){$lists='\"enabledMcpjsonServers\"','\"disabledMcpjsonServers\"';$said=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);$fine=$true;if($te -ge 0){foreach($ln in $lists){$tl=AiccMb $tk $te $ln;if($tl -ge 0){if($tk['v'][$tl] -cne '['){$fine=$false}else{$e=AiccSk $tk $tl;$jx=$tl+1;while($jx -lt $e-1){$z=$said.Add($tk['v'][$jx]);$jx++}}}}};$out=[Collections.Generic.List[string]]::new();if($fine){foreach($ln in $lists){$sl=AiccMb $sk $se $ln;if($sl -lt 0 -or $sk['v'][$sl] -cne '['){continue};$more=[Collections.Generic.List[string]]::new();$e=AiccSk $sk $sl;$jx=$sl+1;while($jx -lt $e-1){$wd=$sk['v'][$jx];if($wd.StartsWith('\"') -and $said.Add($wd)){$more.Add($wd)};$jx++};if($more.Count -eq 0){continue};$tl=-1;if($te -ge 0){$tl=AiccMb $tk $te $ln};if($tl -ge 0){AiccIn $tl ([string]::Join(',',$more))}else{$out.Add($ln+':['+[string]::Join(',',$more)+']')}};$sa=AiccMb $sk $se '\"enableAllProjectMcpServers\"';if($sa -ge 0 -and ($sk['v'][$sa] -ceq 'true' -or $sk['v'][$sa] -ceq 'false')){$ta=-1;if($te -ge 0){$ta=AiccMb $tk $te '\"enableAllProjectMcpServers\"'};if($ta -lt 0){$out.Add('\"enableAllProjectMcpServers\":'+$sk['v'][$sa])}}};[string]::Join(',',$out)}",
      "function AiccNm($p){$p.Replace('\\','/').TrimEnd('/').ToLowerInvariant()}",
      "function AiccKn($key){AiccNm ([regex]::Replace($key.Substring(1,$key.Length-2),'\\\\(.)','$1'))}",
      "$want=[Collections.Generic.HashSet[string]]::new();$z=$want.Add((AiccNm $cwd));try{$fp=[IO.Path]::GetFullPath($cwd);$z=$want.Add((AiccNm $fp));$dir=$fp;while($dir){$gp=$dir+'\\.git';if([IO.Directory]::Exists($gp)){$z=$want.Add((AiccNm $dir));$dir=$null}elseif([IO.File]::Exists($gp)){$rt=$dir;$ln=([IO.File]::ReadAllText($gp)).Trim();if($ln.StartsWith('gitdir: ')){$gd=$ln.Substring(8).Replace('/','\\');if(![IO.Path]::IsPathRooted($gd)){$gd=$dir+'\\'+$gd};$gd=[IO.Path]::GetFullPath($gd);$ix=$gd.IndexOf('\\.git\\worktrees\\',[StringComparison]::OrdinalIgnoreCase);if($ix -gt 0){$rt=$gd.Substring(0,$ix)}};$z=$want.Add((AiccNm $rt));$dir=$null}else{$dir=[IO.Path]::GetDirectoryName($dir)}}}catch{}",
      "AiccIn 0 (AiccSv 0 0);$spj=AiccMb $sk 0 '\"projects\"';$tpj=AiccMb $tk 0 '\"projects\"'",
      "if($spj -ge 0 -and $sk['v'][$spj] -ceq '{' -and ($tpj -lt 0 -or $tk['v'][$tpj] -ceq '{')){$done=[Collections.Generic.HashSet[string]]::new();$fresh=[Collections.Generic.List[string]]::new();$jx=$spj+1;while($jx -lt $sk['n'] -and $sk['v'][$jx] -cne '}'){$key=$sk['v'][$jx];$se=$jx+2;$nm=AiccKn $key;if($want.Contains($nm) -and $sk['v'][$se] -ceq '{' -and $done.Add($nm)){$te=-1;$taken=$false;if($tpj -ge 0){$q=$tpj+1;while(!$taken -and $q -lt $tk['n'] -and $tk['v'][$q] -cne '}'){if((AiccKn $tk['v'][$q]) -ceq $nm){$taken=$true;if($tk['v'][$q+2] -ceq '{'){$te=$q+2}}else{$q=AiccSk $tk ($q+2);if($tk['v'][$q] -ceq ','){$q++}}}};if($te -ge 0 -or !$taken){$parts=AiccSv $se $te;$more=AiccAp $se $te;if($more){if($parts){$parts+=','+$more}else{$parts=$more}};if($parts){if($te -ge 0){AiccIn $te $parts}else{$fresh.Add($key+':{'+$parts+'}')}}}};$jx=AiccSk $sk $se;if($sk['v'][$jx] -ceq ','){$jx++}};if($fresh.Count){$fr=[string]::Join(',',$fresh);if($tpj -ge 0){AiccIn $tpj $fr}else{AiccIn 0 ('\"projects\":{'+$fr+'}')}}}",
      "if($ins.Count -eq 0){foreach($nk in $kept){AiccOut kept (AiccHx $nk)};AiccFin nothing}",
      "$bd=[Text.StringBuilder]::new($ttx);$ks=[int[]]@($ins.Keys);[Array]::Sort($ks);[Array]::Reverse($ks);foreach($po in $ks){$tx=$ins[$po];$nx=$tk['v'][$po+1];if($nx -cne '}' -and $nx -cne ']'){$tx+=','};$z=$bd.Insert($tk['at'][$po]+1,$tx)}",
      "$sw=$tp+'.aicc-carry.'+$N;$same=$false;try{[IO.File]::WriteAllText($sw,$bd.ToString(),[Text.UTF8Encoding]::new($false));$same=[IO.File]::Exists($tp) -eq $had;if($same -and $had){$same=[Convert]::ToBase64String([IO.File]::ReadAllBytes($tp)) -ceq [Convert]::ToBase64String($gb)};if($same){if($had){[IO.File]::Replace($sw,$tp,[NullString]::Value)}else{[IO.File]::Move($sw,$tp)}}else{[IO.File]::Delete($sw)}}catch{try{[IO.File]::Delete($sw)}catch{};AiccFin nothing 'cannot-place'}",
      "if(!$same){AiccFin changed}",
      "foreach($na in $added){AiccOut added (AiccHx $na)};foreach($nk in $kept){AiccOut kept (AiccHx $nk)}",
      "AiccOut carried yes",
      "AiccOut end ok",
    ],
  },
  /**
   * Plan step L8.1: Sign out, the sh table's `signout`. LOADED (C3). `KD` is
   * the kind: `folder` (the account `L`'s folder), `own` (the machine's own
   * sign-in, the config variable `E` unset, nothing removed: `logout <exit
   * status>`) or `list` (Remove: each profile id `L` names, commas between,
   * and then each folder left there named `left`, `old` or `elsewhere`). The
   * CLI `X` with the words `WD` runs with `E` set to the account's folder,
   * found as the probe finds it (the first `<X>.exe` or `<X>.cmd` in a drive
   * folder of the logon's Path, then `.local\bin` of the profile folder and
   * `npm` of the roaming application data folder; 127 for none) and started
   * with no shell of the account's: an `.exe` itself, a `.cmd` by cmd.exe
   * from SystemRoot with its path quoted (126 for a path holding `" % & ^`
   * or a control character, which cmd.exe, or a command file re-reading its
   * own line, would act on: the set the host launch refuses, session.ts
   * WINDOWS_CMD_ACTS_ON; and 126 for a start that fails). Its standard
   * input is closed and its output read and dropped; past
   * WINDOWS_SIGN_OUT_MS it and what it started end (taskkill /T, 124). An
   * exit status outside 0 to 255 reads 1. Then the folder goes, and only it,
   * whatever the sign-out answered (`out <P> <exit status>`, then `removed
   * <P>`): its junctions first, each removed as a link (never what it leads
   * to), then the folder. With the device folder gone, `list` signs nothing
   * out (`device gone`).
   */
  signout: {
    loaded: true,
    values: [
      { name: 'kind', variable: 'KD', re: /^(folder|own|list)$/ }, { name: 'profile ids', variable: 'L', re: ACCOUNT_IDS_RE },
      { name: 'config variable', variable: 'E', re: CONFIG_VAR_RE }, { name: 'program', variable: 'X', re: CLI_WORD_RE },
      { name: 'words', variable: 'WD', re: CLI_WORDS_RE },
    ],
    body: [
      W_OUT,
      ...W_BASE,
      "if($KD -ceq 'list' -and [int]([IO.FileInfo]$A).Attributes -eq -1){AiccOut device gone;AiccOut end ok;AiccEnd 0}",
      W_EXISTING,
      W_HOME,
      W_ACCOUNTS,
      W_MARKER,
      String.raw`$cf='';foreach($p in ([string]$env:Path).Split(';')+($h+'\.local\bin'),($env:APPDATA+'\npm')){foreach($xe in '.exe','.cmd'){$q=$p.TrimEnd('\')+'\'+$X+$xe;if(!$cf -and $p -like '?:\*' -and [IO.File]::Exists($q)){$cf=$q}}}`,
      String.raw`function AiccLo{$ec=127;if($cf){$ec=126;$ar=$WD.Replace(',',' ');$si=$null;if($cf -like '*.cmd'){if($cf -notmatch '[%"&^\x00-\x1f\x7f]'){$si=[Diagnostics.ProcessStartInfo]::new($env:SystemRoot+'\System32\cmd.exe','/d /v:off /s /c ""'+$cf+'" '+$ar+'"')}}else{$si=[Diagnostics.ProcessStartInfo]::new($cf,$ar)};if($si){$si.UseShellExecute=0;$si.RedirectStandardInput=1;$si.RedirectStandardOutput=1;$si.RedirectStandardError=1;$si.CreateNoWindow=1;$px=$null;try{$px=[Diagnostics.Process]::Start($si)}catch{};if($px){$px.StandardInput.Close();$z1=$px.StandardOutput.ReadToEndAsync();$z2=$px.StandardError.ReadToEndAsync();if($px.WaitForExit(` + String.raw`${WINDOWS_SIGN_OUT_MS})){$ec=$px.ExitCode;if($ec -lt 0 -or $ec -gt 255){$ec=1}}else{try{$tk=[Diagnostics.ProcessStartInfo]::new($env:SystemRoot+'\System32\taskkill.exe','/T /F /PID '+$px.Id);$tk.UseShellExecute=0;$tk.CreateNoWindow=1;$z3=[Diagnostics.Process]::Start($tk).WaitForExit(10000)}catch{};$ec=124}}}};$ec}`,
      "if($KD -ceq 'own'){[Environment]::SetEnvironmentVariable($E,$null);AiccOut logout (AiccLo);AiccOut end ok;AiccEnd 0}",
      "if([int]([IO.FileInfo]$ac).Attributes -eq -1){if($KD -ceq 'folder'){AiccOut gone yes};AiccOut end ok;AiccEnd 0};if(!(AiccPv $ac)){AiccNo 'accounts-folder-not-private'}",
      String.raw`if($KD -ceq 'folder'){if($L -cnotmatch ` + W_PROFILE + String.raw`){AiccNo 'bad-profile'};$qa=$ac+'\'+$L;if([int]([IO.FileInfo]$qa).Attributes -eq -1){AiccOut gone yes;AiccOut end ok;AiccEnd 0};$mk=AiccMr $qa;$xk='aicc-account 1 '+$L;if(!($mk -ceq $xk+' '+$I -or $mk -ceq $xk)){if($mk.StartsWith($xk+' ',[StringComparison]::Ordinal)){AiccNo 'account-folder-elsewhere'};AiccNo 'account-folder-not-the-apps'}}`,
      String.raw`foreach($pd in $L.Split(',')){if($pd -cmatch ` + W_PROFILE + String.raw`){$qa=$ac+'\'+$pd;$mk=AiccMr $qa;$xk='aicc-account 1 '+$pd;if($mk -ceq $xk+' '+$I -or $mk -ceq $xk){[Environment]::SetEnvironmentVariable($E,$qa);AiccOut out ($pd+' '+(AiccLo));foreach($jd in [IO.Directory]::GetDirectories($qa)){if([int]([IO.FileInfo]$jd).Attributes -band 1024){try{[IO.Directory]::Delete($jd)}catch{AiccNo 'cannot-remove'}}};try{[IO.Directory]::Delete($qa,1)}catch{AiccNo 'cannot-remove'};if([int]([IO.FileInfo]$qa).Attributes -ne -1){AiccNo 'still-there'};AiccOut removed $pd}}}`,
      String.raw`if($KD -ceq 'list'){foreach($qa in [IO.Directory]::GetDirectories($ac)){$tn=[IO.Path]::GetFileName($qa);if($tn -cmatch ` + W_PROFILE + String.raw`){$mk=AiccMr $qa;$xk='aicc-account 1 '+$tn;if($mk -ceq $xk+' '+$I){AiccOut left $tn}elseif($mk -ceq $xk){AiccOut old $tn}elseif($mk.StartsWith($xk+' ',[StringComparison]::Ordinal)){AiccOut elsewhere $tn}}}}`,
      'AiccOut end ok',
    ],
  },
  /**
   * 2.1.3-beta.33: the sh table's `journals`, by .NET
   * alone. The projects folder is `<profile folder>\<RF>\projects`; the
   * project folder `PF` in it must be a real folder reached through no link
   * or junction (AiccLk: a Windows path has no `pwd -P` here, so where the
   * sh table follows a link above it and checks where it lands, this
   * refuses, `outside-projects`). Then as the sh table's: nothing until
   * `<CN>.jsonl` is a file there (`carried waiting`); a missing companion
   * folder `<CO>` or its `subagents\` copies nothing; the destination's two
   * folders made when they are not there, a link or a file holding either
   * name refused (`target-not-a-folder`), a folder that could not be made
   * refused (`target-unwritable`). The copy walks `subagents\` folder by
   * folder, by a queue (no recursion, so no depth bound of its own): an
   * entry whose name is not a plain name, and any reparse point (a link or a
   * junction), is skipped and never entered; a folder is entered only when
   * the one there is a real folder; a file is copied only when nothing holds
   * its name there, by File.Copy with no overwrite to a temporary name
   * beside it (`<name>.aicc-<N>`), then File.Move to its name, which never
   * replaces one; the temporary file is removed whatever happened. So a
   * file the new session wrote is kept, and an exec cut off mid-copy leaves
   * at most a temporary file, never a short one under the name. At most
   * CARRY_MAX_ENTRIES entries and CARRY_MAX_BYTES bytes (`stopped`). Its
   * answer is the sh table's. LOADED (C3): its text is over the budget.
   */
  journals: {
    loaded: true,
    values: [
      { name: 'home config folder', variable: 'RF', re: PLAIN_NAME_RE }, { name: 'project folder', variable: 'PF', re: PROJECT_FOLDER_RE },
      { name: 'carried conversation', variable: 'CO', re: CONVERSATION_ID_RE }, { name: 'new conversation', variable: 'CN', re: CONVERSATION_ID_RE },
    ],
    body: [
      W_OUT,
      ...W_BASE,
      W_EXISTING,
      W_HOME,
      W_PATHS[1],
      "function AiccNt($w){AiccOut carried nothing;AiccOut why $w;AiccOut end ok;AiccEnd 0}",
      "function AiccDr($p){$t=[int]([IO.FileInfo]$p).Attributes;$t -ne -1 -and ($t -band 1040) -eq 16}",
      "function AiccEx($p){[int]([IO.FileInfo]$p).Attributes -ne -1}",
      "if($CO -ieq $CN){AiccNo 'same-id'}",
      String.raw`$JR=$h+'\'+$RF+'\projects';if(![IO.Directory]::Exists($JR)){AiccNt 'no-projects-folder'};$WP=$JR+'\'+$PF;if(!(AiccDr $WP)){AiccNt 'no-project-folder'};if(AiccLk $WP){AiccNo 'outside-projects'}`,
      String.raw`$t=[int]([IO.FileInfo]($WP+'\'+$CN+'.jsonl')).Attributes;if($t -eq -1 -or ($t -band 1040)){AiccOut carried waiting;AiccOut end ok;AiccEnd 0}`,
      String.raw`if(!(AiccDr ($WP+'\'+$CO))){AiccNt 'no-companion-folder'};$SR=$WP+'\'+$CO+'\subagents';if(!(AiccDr $SR)){AiccNt 'no-subagents'};$ZT=$WP+'\'+$CN+'\subagents'`,
      String.raw`foreach($v in ($WP+'\'+$CN),$ZT){if(AiccEx $v){if(!(AiccDr $v)){AiccNo 'target-not-a-folder'}}else{try{[void][IO.Directory]::CreateDirectory($v)}catch{AiccNo 'target-unwritable'}}}`,
      "$q=[Collections.ArrayList]@('');$x=0;$cf=0;$ck=0;$cs=0;$cx=0;$ce=0;$cb=0;$st=''",
      String.raw`while($x -lt $q.Count -and !$st){$rl=$q[$x];$x++;try{$es=([IO.DirectoryInfo]($SR+$rl)).GetFileSystemInfos()}catch{$cx++;continue};foreach($e in $es){if($st){continue};$ce++;if($ce -gt ${CARRY_MAX_ENTRIES}){$st='entries';continue};$y=$rl+'\'+$e.Name;$dt=$ZT+$y;$ea=[int]$e.Attributes;if($e.Name -cnotmatch '^[A-Za-z0-9._-]{1,255}$' -or $e.Name -eq '.' -or $e.Name -eq '..' -or ($ea -band 1024)){$cs++}elseif($ea -band 16){if(AiccEx $dt){if(AiccDr $dt){[void]$q.Add($y)}else{$cs++}}else{try{[void][IO.Directory]::CreateDirectory($dt);[void]$q.Add($y)}catch{$cx++}}}elseif(AiccEx $dt){$ck++}elseif($cb+$e.Length -gt ${CARRY_MAX_BYTES}){$st='bytes'}else{$tu=$dt+'.aicc-'+$N;if(AiccEx $tu){$cx++}else{try{[IO.File]::Copy($e.FullName,$tu,$false);[IO.File]::Move($tu,$dt);$cf++;$cb+=$e.Length}catch{if(AiccEx $dt){$ck++}else{$cx++}};if(AiccEx $tu){try{[IO.File]::Delete($tu)}catch{}}}}}}`,
      'AiccOut carried copied;AiccOut files $cf;AiccOut kept $ck;AiccOut skipped $cs;AiccOut failed $cx;AiccOut stopped $st',
      'AiccOut end ok',
    ],
  },
  /**
   * 2.1.3-beta.39 (containers under machines, PR 4): the sh table's `container` script, for a container of Docker Desktop (or podman)
   * on a Windows machine: the engine's id for the container's name (starting it first for an entry that starts it), its state and its
   * system, as `id`, `state`, `platform`, `sudo plain` and `mac 0` result lines and `end ok`, or `end refused no-engine|no-container|cannot-start`.
   * A Windows machine has no sudo, so its policy value is `plain` alone. It runs the engine and nothing else.
   */
  container: {
    values: W_CONTAINER_VALUES,
    body: W_CONTAINER_BODY,
  },
} satisfies Partial<Record<ScriptName, WindowsScriptSpec>>

// ── the exec of a fixed sh script inside a container, from a Windows machine (2.1.3-beta.39, PR 4) ─────────────────

/** The container shell's own script (see the section above): it reads the one line the app writes first and runs it. No quote of
 *  the single kind and no backslash, so it is one PowerShell string and one word of the engine's command line (form 2 quotes the
 *  double quotes). */
export const WINDOWS_CONTAINER_FRAME = 'IFS= read -r t; eval "$t"'

/** The exec's own values after N, D and I: the engine, the container's id, the sh script's name (the log and the tests read it; the
 *  text that runs is the first line of the input) and the sh script's whole values (its N, D and I first), one to a line, as a
 *  loaded script's input value (windowsInputValue). */
const W_CONTAINER_EXEC_VALUES: readonly WindowsValue[] = [
  { name: 'engine', variable: 'E', re: CONTAINER_ENGINE_RE },
  { name: 'container id', variable: 'K', re: CONTAINER_ID_RE },
  { name: 'script', variable: 'S', re: /^[a-z]{3,12}$/ },
  { name: 'script values', variable: 'Q', re: WINDOWS_INPUT_RE },
]

/**
 * The exec: `<engine> exec -i <id> /bin/sh -c <frame> aicc <the sh script's values>`, started by .NET's process start (form 2: its
 * double quotes are escaped as the engine's runtime splits them, and nothing is redirected, so the exec's standard input, output and
 * error are the engine's: the script's text is the first line of that input, and its answer and status come back as they do from an
 * sh machine, the status by the closing step's line). An engine that is not there, or a container that is gone, ends the exec by the
 * trap (status 1, no result line), which the app reads as a failed exec.
 */
const WINDOWS_CONTAINER_EXEC: WindowsScriptSpec = {
  values: W_CONTAINER_EXEC_VALUES,
  body: [
    W_ENGINE_FIND,
    W_INPUT,
    `$g=@('exec','-i',$K,'/bin/sh','-c','${WINDOWS_CONTAINER_FRAME}','aicc')+$l`,
    WINDOWS_LAUNCH_MARK,
    'AiccEnd $c',
  ],
}

/** The Windows exec's values (N, D, I, then its own) for the sh script `script` with its values `values` (N, D, I and its own), run in
 *  container `id` of `engine`. */
export function windowsContainerExecValues(engine: string, id: string, script: string, values: readonly string[]): string[] {
  if (values.length < WINDOWS_FIRST_VALUES.length) throw new Error('remote-helper container exec: the script takes the nonce, the device id and the install id first')
  return [values[0], values[1], values[2], engine, id, script, windowsInputValue(values.join('\n'))]
}

/** The exec's PowerShell text (form 2 always: form 1 does not escape a double quote in an argument under Windows PowerShell 5.1).
 *  Throws, naming the value, when one breaks its pattern, and when the text is over WINDOWS_SCRIPT_MAX. */
export function windowsContainerExecText(values: readonly string[]): string {
  return buildWindowsScript('exec', WINDOWS_CONTAINER_EXEC, values, 2)
}

/** The command ssh runs for it (C1). */
export function windowsContainerExecCommand(values: readonly string[]): string {
  return windowsCommandOf(windowsContainerExecText(values))
}

/** A script name the Windows table has. */
export type WindowsScriptName = keyof typeof WINDOWS_SPECS & ScriptName

/** The sh scripts the Windows table does not have yet, each with the plan
 *  step that adds it (2.1.3-beta.30: lane L8; lane L5's part 2 added steps
 *  L5.3's and L5.5's), or the part of lane L8 that takes it up when no plan
 *  step names it. A Windows machine asked for one is refused before ssh
 *  starts. */
export const WINDOWS_LATER: Readonly<Record<Exclude<ScriptName, WindowsScriptName>, string>> = Object.freeze({
  // Lane L8 part 2 added accounts, account and signout (step L8.1) and field
  // (its open point G1, with the helper's step L4.11). Lane MACP41 (stage 6,
  // 2.1.3-beta.42) took the two paste stand-in scripts (`standin`, `wlsock`)
  // out of the sh table: the holder makes what a picture needs, so every
  // script of the sh table has its Windows script and none is left for later.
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
 *  then its own), its helper start in `form`. Throws as buildWindowsScript
 *  does. */
export function windowsScriptText(name: WindowsScriptName, values: readonly string[], form: 1 | 2 = 1): string {
  return buildWindowsScript(name, windowsScriptSpec(name), values, form)
}

/** The command ssh runs for `name` on a Windows machine (C1), its helper
 *  start in `form`. Throws, naming the value, when one breaks its pattern,
 *  and when the text is over budget. */
export function windowsScriptCommand(name: WindowsScriptName, values: readonly string[], form: 1 | 2 = 1): string {
  return windowsCommandOf(windowsScriptText(name, values, form))
}

/** Whether a Windows script starts the helper (a launcher). */
export function windowsScriptLaunches(name: WindowsScriptName): boolean {
  return windowsScriptSpec(name).body.includes(WINDOWS_LAUNCH_MARK)
}

/** Whether a Windows script is loaded (C3): its exec's standard input is
 *  its text (windowsScriptInput), never the caller's. */
export function windowsScriptLoaded(name: WindowsScriptName): boolean {
  return windowsScriptSpec(name).loaded === true
}

/** A loaded script's standard input with these values: its text as base64
 *  lines (C3). Throws for a script that is not loaded, and as
 *  windowsLoadedText does. */
export function windowsScriptInput(name: WindowsScriptName, values: readonly string[]): Buffer {
  return windowsLoadedInput(name, windowsScriptSpec(name), values)
}

/**
 * A loaded script's exec (C3) for `input`, what the sh table's script takes
 * as its standard input: its values, `head` (the nonce, the device id and
 * the install id) then the input as its one value (windowsInputValue), and
 * its standard input, its own text (windowsScriptInput). The caller's input
 * never reaches the outer shell or the script's standard input as it is.
 * Throws as windowsInputValue and windowsLoadedText do.
 */
export function windowsLoadedExec(name: WindowsScriptName, head: readonly [string, string, string], input: Buffer): { values: string[]; stdin: Buffer } {
  const values = [...head, windowsInputValue(input)]
  return { values, stdin: windowsScriptInput(name, values) }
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
