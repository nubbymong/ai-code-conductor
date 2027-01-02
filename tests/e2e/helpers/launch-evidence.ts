/**
 * What the Snap e2e keeps of the first Claude Code tab's start, so that a red
 * D1 can be read afterwards.
 *
 * The lines main writes between a tab's spawn request and its launch line
 * (pty-handlers.ts pty:spawn and its holds, pty-manager.ts spawnPty, and the
 * start's work those holds wait for), from its console and from its log file
 * (<data dir>/debug/app.log, debug-logger.ts), filtered by their prefix, then
 * scrubbed: the repo is public and the job's artifact can be downloaded by
 * anyone, so no user folder, account name, credential or token-shaped value
 * may stay in what is kept.
 *
 * What the lines can and cannot tell. Each hold pty:spawn puts on a launch
 * (step 2) says itself in one '[spawn] Session <id>: held <ms> ms for <hold>'
 * line when it took a second or more, or when its wait ended with what it
 * waited for still pending (pty-handlers.ts heldFor); a shorter hold that
 * answered writes none. hardenSpawnFoldersAhead ('[spawn] ...') and the
 * start's lookup ('[start] ...') also write one of their own when they ran
 * out their bound or failed. So the artifact gives the way to the spawn, from
 * the click on the session dialog's submit (readings.submitAt) to
 * '[pty] Spawning PTY for session': the renderer's request first (the dialog
 * closing, the tab mounting, its account gate, the IPC to pty:spawn), then
 * main's work before the spawn and the holds. And then the tab's own
 * PowerShell, from '[pty-manager] Launching Claude via shell' (the launch line
 * is typed 300 ms after it, pty-manager.ts; for a resume-list launch it says
 * whether the list's script was ready) to the stand-in's `at`, split by
 * readings.promptSeenAt, when D1 saw the shell's prompt (showsPowerShellPrompt
 * below). It does not split the way to the spawn between the renderer and
 * holds under a second.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-launch-evidence.test.ts).
 */
import fs from 'fs'
import os from 'os'

/** The prefixes of main's lines on a local Claude Code tab's way to its
 *  launch line. '[canvas-plugin]' and '[acl]' are the work inside
 *  hardenSpawnFoldersAhead's hold: ensureCanvasPluginOffThread catches its own
 *  failure (canvas-plugin.ts) and returns null, and the ACL notes come from
 *  the same off-thread hardening (account-profiles.ts), so foldersAhead's own
 *  '[spawn]' catch never fires for them and these lines are the only record of
 *  what that hold's work met. The last two are console only (index.ts): the
 *  scripts folders' check and deploys a launch waits for (awaitScriptFolders).
 *  '[login-env]' is the PowerShell profile read the app starts at its launch
 *  (login-env.ts): a Windows PowerShell of its own, started with the tab's, that
 *  hit its ten-second bound in all 3 red D1 runs (48847597876, 48849160117,
 *  48943198704) and in none of 10 green ones, so a red now shows what that read
 *  did, or that it was not started (a fixed sentence each, never a value). */
export const LAUNCH_PATH_PREFIXES: readonly string[] = [
  '[pty]', '[pty-manager]', '[spawn]', '[spawn-claude]', '[scripts]', '[start]', '[profiles]',
  '[session-helper]', '[launch]', '[jank]', '[path]', '[setup]', '[claude-version]', '[claude-provider]',
  '[managed-launch]', '[canvas-plugin]', '[acl]', '[login-env]',
  '[main] Failed to check the scripts folders', '[main] Failed to deploy the scripts',
]

/** Whether a message of main's is one on the launch path. */
export function isLaunchPathMessage(message: string): boolean {
  return LAUNCH_PATH_PREFIXES.some((p) => message.startsWith(p))
}

/** Windows PowerShell's prompt at the start of a row: `PS <location>>`, the
 *  location's rows wrapped or not. */
const POWERSHELL_PROMPT = /^PS [^>]*>/m

/** Whether a terminal's text (one row per line) shows Windows PowerShell's
 *  prompt: the tab's shell has started and reads its input. Its banner alone
 *  ('Windows PowerShell', the copyright, the link to the newer one) does not,
 *  nor does the stand-in's own screen. Reads the text only; what is kept of
 *  it is the time it was seen, never the text (it names the data dir). */
export function showsPowerShellPrompt(text: string): boolean {
  return POWERSHELL_PROMPT.test(text)
}

/** One record of the app's log (debug-logger.ts formatMessage:
 *  `[<ISO time>] [<LEVEL>] <message>`), or null for a line that starts no
 *  record (the rest of an Error's stack, an empty line). */
const RECORD = /^\[(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\] \[([A-Z]+)\] (.*)$/
export function appLogRecord(line: string): { at: string; level: string; message: string } | null {
  const m = RECORD.exec(line)
  return m ? { at: m[1], level: m[2], message: m[3] } : null
}

/** What is put in place of what may not be kept: folders by a label of their
 *  own (the data dir as `<data>`), the account the runner runs as as
 *  `<user>`. */
export interface EvidenceScrub {
  folders: ReadonlyArray<{ label: string; dir: string | undefined }>
  user?: string
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A folder however a line spells it: either slash, a doubled backslash (a
 *  JSON string's), any case; only where the folder ends (a separator, a
 *  space, a quote or the end of the text follows), so a longer name that
 *  starts with it is not cut. */
function folderPattern(dir: string): RegExp {
  const parts = dir.split(/[\\/]+/).filter(Boolean).map(escapeRegExp)
  return new RegExp(`${dir.startsWith('/') ? '[\\\\/]+' : ''}${parts.join('[\\\\/]+')}(?=[\\\\/\\s"'<>|;,)\\]]|$)`, 'gi')
}

/** A user's folder on Windows (C:\Users\<name>, a doubled backslash or a
 *  slash too) and on macOS or Linux (/Users/<name>, /home/<name>), each also as
 *  a URL spells it (the separators %5C and %2F, the colon %3A). A Windows
 *  name may hold spaces (C:\Users\Jane Doe\x): the words after the first are
 *  part of it when a separator follows them, else the name is its first word. */
const WINDOWS_USER_FOLDER = /([A-Za-z](?::|%3A)(?:\\+|\/+|%5C|%2F)Users(?:\\+|\/+|%5C|%2F))((?:[^\\/\s"'<>|:*?;,)\]]+ )*[^\\/\s"'<>|:*?;,)\]]+(?=[\\/])|[^\\/\s"'<>|:*?;,)\]]+)/gi
const POSIX_USER_FOLDER = /(^|[\s"'=(:;,[/])((?:\/|%2[Ff])(?:Users|home)(?:\/|%2[Ff]))([^/\s"'<>|:;,)\]]+)/g

/** The words that make a key's name a credential's. */
const KEY_WORDS = 'token|secret|passw(?:or)?d|passphrase|pwd|bearer|api[_-]?key|access[_-]?key|private[_-]?key|credential|cookie|session[_-]?key'
/** The start of the few English words that end in `key`: a name that ends
 *  with one of them (monkey, turkey) is a word, not a key. Any other name that
 *  ends in key counts (sshkey, licenseKey), as the safer way round. */
const KEY_NOT_WORDS = 'mon|don|tur|hoc|joc|whis|lac|hic|mic'
/** A key's name where it says what it is: a credential word anywhere in it, or
 *  a bare auth or key, alone or as the last part of a name (x-auth, ssh_key),
 *  or auth, or key but for KEY_NOT_WORDS, at the end of any name with no
 *  separator before it (oauth, sshkey); never inside a word (author,
 *  keyboard). Tried only where a key can begin (KEY_START), so a long run is
 *  not tried at every character. */
const KEY_NAME = `(?:[A-Za-z0-9_.-]*(?:${KEY_WORDS})[A-Za-z0-9_.-]*|(?:[A-Za-z0-9_.-]*[_.-])?key|[A-Za-z0-9_.-]*(?:auth|(?<!${KEY_NOT_WORDS})key))`
/** What follows a key's name: the key's own closing quote (escaped or not),
 *  then `:` or `=`. */
const KEY_SEP = String.raw`[\\"']*\s*[:=]\s*`
const KEY_START = String.raw`(?<![A-Za-z0-9_.-])`

/** Token-shaped values and what stands in their place, in order. */
const SECRET_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // A private key's block, whole.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[redacted]'],
  // An Authorization header or field: its whole value, whatever its scheme.
  [/(authorization[\\"']*\s*[:=]\s*)([\\"']*)(?!\[redacted\])[^\\"'\r\n,;}\]]+/gi, '$1$2[redacted]'],
  // A bearer credential anywhere.
  [/\b(bearer)(\s+|[\\"']*\s*[:=]\s*[\\"']*)(?!\[redacted\])[^\s\\"',;}\]]+/gi, '$1$2[redacted]'],
  // key=value, key: value, "key":"value", where the key says what it is
  // (KEY_NAME). A value in quotes goes to its closing quote, spaces and all:
  // "password": "correct horse battery staple".
  [new RegExp(String.raw`${KEY_START}(${KEY_NAME}${KEY_SEP}\\*)(["'])(?!\[redacted\])((?:(?!\2)[^\\\r\n])+)`, 'gi'), '$1$2[redacted]'],
  // A cookie header or field holds several pairs, so its value goes to the end
  // of the line or to a quote: Cookie: session=c1; other=c2.
  [new RegExp(String.raw`${KEY_START}([A-Za-z0-9_.-]*cookie[A-Za-z0-9_.-]*${KEY_SEP})(?![\\"'\s])(?!\[redacted\])[^\\"'\r\n]+`, 'gi'), '$1[redacted]'],
  // Any other value, to the next space or delimiter.
  [new RegExp(String.raw`${KEY_START}(${KEY_NAME}${KEY_SEP})([\\"']*)(?!\[redacted\])[^\s\\"'&,;}\]]+`, 'gi'), '$1$2[redacted]'],
  // --token value, --api-key value.
  [/(?<![A-Za-z0-9-])(--?[A-Za-z0-9-]*(?:token|secret|password|passphrase|bearer|api-?key)[A-Za-z0-9-]*)(\s+)(?![-[])[^\s"']+/gi, '$1$2[redacted]'],
  // Credentials known by their shape.
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[redacted]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '[redacted]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[redacted]'],
  [/\bAKIA[A-Z0-9]{16}\b/g, '[redacted]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted]'],
  // A UUID: the hooks gateway's secret has this shape (hooks-gateway.ts).
  [/(?<![0-9A-Fa-f-])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f-])/g, '[redacted]'],
  // 32 hex digits or more: the Conductor MCP credential (64,
  // conductor-mcp-server.ts), the install secret. A session id (24) stays.
  [/(?<![0-9A-Fa-f])[0-9A-Fa-f]{32,}(?![0-9A-Fa-f])/g, '[redacted]'],
  // Any other long opaque run (base64 and the like): 32 characters or more
  // of that alphabet, with a capital and a small letter in it. A folder
  // written with slashes can be taken too: a lost path, never a kept secret.
  [/(?<![A-Za-z0-9+/_=-])(?=[A-Za-z0-9+/_=-]{32})(?=[A-Za-z0-9+/_=-]*[A-Z])(?=[A-Za-z0-9+/_=-]*[a-z])[A-Za-z0-9+/_=-]+/g, '[redacted]'],
  // An e-mail address (a name is a person's). Tried only where its first word
  // begins, and with no slash in it, so a scoped package's path
  // (node_modules\@types\node.js) is not taken for one.
  [/(?<![^\s@"'<>\\/])[^\s@"'<>\\/]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g, '[redacted]'],
]

/** The longest a kept line may be: one runaway line cannot fill the artifact. */
export const EVIDENCE_LINE_MAX = 2000
/** How much of a line is scrubbed at most (the rules' cost grows with a
 *  line's length): four times what is kept. That is no guarantee that a value
 *  cut here is past the part kept: each credential becomes '[redacted]', so a
 *  line this long can end up far shorter than EVIDENCE_LINE_MAX, its tail
 *  kept. So the cut is made safe on its own (see scrubEvidence), and marked. */
export const SCRUB_INPUT_MAX = 4 * EVIDENCE_LINE_MAX

/** What a value's characters can be for the shape rules below (base64, base64
 *  url, hex, a JWT's dots, a key's dashes), and what an e-mail address is made
 *  of: its local part's characters (RFC 5322's, bar the quote) and the @. */
const TOKEN_CHAR = /[A-Za-z0-9+/_=.~@!#$%&*?^`{|}-]/

/** `s` without its last run of token characters: a value the cut fell in the
 *  middle of leaves a piece too short for any shape rule, so none of it is
 *  kept. An e-mail address cut in the middle leaves no domain for its own
 *  rule to take, so its local part (the name) goes the same way. */
function withoutTrailingToken(s: string): string {
  let end = s.length
  while (end > 0 && TOKEN_CHAR.test(s[end - 1])) end--
  return s.slice(0, end)
}

/** `text` with every folder, user and token-shaped value of `scrub` put in
 *  its place, cut to EVIDENCE_LINE_MAX after. Folders first (the longest
 *  first, so the data dir wins over the temp folder it is in), then any user
 *  folder and the account name, then the credentials. A line longer than
 *  SCRUB_INPUT_MAX is cut there before any of that, its last run of token
 *  characters dropped; and whichever cut was made (that one, or the one at
 *  EVIDENCE_LINE_MAX), the line ends with '...[cut]'. */
export function scrubEvidence(text: string, scrub: EvidenceScrub): string {
  const inputCut = text.length > SCRUB_INPUT_MAX
  let out = inputCut ? withoutTrailingToken(text.slice(0, SCRUB_INPUT_MAX)) : text
  const folders = scrub.folders
    .filter((f): f is { label: string; dir: string } => typeof f.dir === 'string' && f.dir.split(/[\\/]+/).filter(Boolean).length >= 2)
    .sort((a, b) => b.dir.length - a.dir.length)
  for (const { label, dir } of folders) out = out.replace(folderPattern(dir), label)
  out = out.replace(WINDOWS_USER_FOLDER, '$1<user>').replace(POSIX_USER_FOLDER, '$1$2<user>')
  // Whole word only, but a name that follows a separator a URL spells
  // (C:%5CUsers%5Crunneradmin, %2Fhome%2Frunneradmin) is a whole word too.
  if (scrub.user && scrub.user.length >= 3) out = out.replace(new RegExp(`(?<=^|[^A-Za-z0-9]|%5C|%2F)${escapeRegExp(scrub.user)}(?![A-Za-z0-9])`, 'gi'), '<user>')
  for (const [re, to] of SECRET_RULES) out = out.replace(re, to)
  if (out.length > EVIDENCE_LINE_MAX) return `${out.slice(0, EVIDENCE_LINE_MAX)}...[cut]`
  return inputCut ? `${out}...[cut]` : out
}

/** `text` of many lines, each line scrubbed on its own (scrubEvidence cuts one line at a time, so one long line cannot take the lines after
 *  it); a line end is read as `\n`, empty lines are kept. */
export function scrubText(text: string, scrub: EvidenceScrub): string {
  return text.split(/\r?\n/).map((line) => scrubEvidence(line, scrub)).join('\n')
}

/** How deep scrubValue walks: no record kept here goes this far. */
const SCRUB_VALUE_DEPTH = 24

function scrubWalk(value: unknown, scrub: EvidenceScrub, depth: number): unknown {
  if (typeof value === 'string') return scrubText(value, scrub)
  if (value === null || typeof value !== 'object') return value
  if (depth >= SCRUB_VALUE_DEPTH) return '[too deep]'
  if (Array.isArray(value)) return value.map((v) => scrubWalk(v, scrub, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) out[key] = scrubWalk(v, scrub, depth + 1)
  return out
}

/** A copy of a record (plain objects, arrays, strings, numbers, booleans, null) with every string in it scrubbed (scrubText), at any depth up to
 *  SCRUB_VALUE_DEPTH, below which a value is not kept ('[too deep]'); `value` itself is not changed. Only own enumerable keys are read, so a
 *  non-enumerable `toJSON` that calls this on its own object is not called again. */
export function scrubValue<T>(value: T, scrub: EvidenceScrub): T {
  return scrubWalk(value, scrub, 0) as T
}

/** Main's console lines on the launch path, each with the time the test saw
 *  it (Date.now(), the clock of the stand-in's `at` and readings.snapButtonAt),
 *  scrubbed. */
export function launchPathMainLines(lines: ReadonlyArray<{ at: number; text: string }>, scrub: EvidenceScrub): Array<{ at: number; line: string }> {
  return lines.filter((l) => isLaunchPathMessage(l.text)).map((l) => ({ at: l.at, line: scrubEvidence(l.text, scrub) }))
}

/** The records of the app's log on the launch path, each with main's own
 *  time, scrubbed; the rest of a record's stack and every other record left
 *  out. */
export function launchPathAppLog(text: string, scrub: EvidenceScrub): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const record = appLogRecord(line)
    if (record && isLaunchPathMessage(record.message)) out.push(scrubEvidence(line, scrub))
  }
  return out
}

/** The scrub for this computer: the app's data dir, the temp folder and the
 *  home (each also by its real path, as main may spell it: a short 8.3 name
 *  against its long one), the repo, and the account the test runs as. */
export function localEvidenceScrub(dataDir: string | undefined, repoRoot: string): EvidenceScrub {
  const real = (dir: string | undefined): string | undefined => {
    if (!dir) return undefined
    try { return fs.realpathSync.native(dir) } catch { return undefined }
  }
  let user: string | undefined
  try { user = os.userInfo().username } catch { user = undefined }
  return {
    folders: [
      { label: '<data>', dir: dataDir }, { label: '<data>', dir: real(dataDir) },
      { label: '<tmp>', dir: os.tmpdir() }, { label: '<tmp>', dir: real(os.tmpdir()) },
      { label: '<home>', dir: os.homedir() }, { label: '<home>', dir: real(os.homedir()) },
      { label: '<repo>', dir: repoRoot },
    ],
    user,
  }
}

/** The app's own lines on its check that its window hears keys (src/main/window-hears.ts). */
const WINDOW_CHECK = /\[window\] (?:the page |whether the page hears |the check whether the page hears )/
/** The line of a page that heard with no second load: how long after its first question. */
const WINDOW_HEARD = /\[window\] the page hears keys: (\d+) ms after its first question, \d+ sent$/
/** A page that heard sooner than this is a healthy start and has no line at the close. */
export const WINDOW_HEARD_SOON_MS = 1_000
const WINDOW_LINES_MAX = 8

/** From the app's log, what the check that its window hears keys said, where that is anything but a page that heard at once: loaded again, heard
 *  late, not known, failed. */
export function windowCheckLines(text: string, scrub: EvidenceScrub): string[] {
  return text.split(/\r?\n/).filter((line) => {
    if (!WINDOW_CHECK.test(line)) return false
    const heard = WINDOW_HEARD.exec(line)
    return !(heard && Number(heard[1]) < WINDOW_HEARD_SOON_MS)
  }).slice(0, WINDOW_LINES_MAX).map((line) => scrubEvidence(line, scrub))
}
