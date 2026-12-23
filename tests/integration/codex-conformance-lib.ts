/**
 * P4.8 (rows 59, 60; OD20 D7, WP1.71): the pure pieces of the real-CLI
 * conformance run (tests/integration/codex-real-cli-conformance.test.ts).
 * PURE: text in, verdict out. Nothing here starts a process or touches a
 * file; the CI job's runs feed it, and codex-conformance-lib.test.ts proves
 * each comparison fails on a deliberately wrong fixture.
 *
 * The fixtures are P3.1's, captured on the Windows test VM from Codex 0.153.4
 * and 0.155.1 (tests/fixtures/codex/cli/<version>/help/*.txt): each file is
 * `exit=<code>`, `--- stdout`, the output, `--- stderr`, the output, and the
 * capture was normalised (a byte-order mark and CRLF line endings removed, one
 * non-breaking hyphen written as `-`; docs/wp2/evidence/
 * codex-cli-capabilities-2026-09-27.md, "Fixtures and anonymisation").
 */

import { codexVersionAtLeast } from '../../src/main/providers/codex/cli-contract'

/** Codex starts git of its own (its reading of the folder and of its own
 *  copies), and on a terminal a git that asks for a sign-in writes its question
 *  over the composer. With this it never asks, as the app's own background runs
 *  have it. Four suites of the Codex CLI jobs give it in the environment of
 *  every Codex they start on a terminal or through the app's runner: the real
 *  CLI conformance run, the rights cases, the right press and the npm kept
 *  check. The compat suite only reads `codex exec --help`, with no terminal. */
export const NO_GIT_ASK = Object.freeze({ GIT_TERMINAL_PROMPT: '0' })

/** What P3.1 captured into help/, by fixture name, and the argv it ran. On
 *  0.155.1 `mcp-server --help` prints the top-level help (the subcommand is
 *  gone), and its fixture holds that. */
export const HELP_CAPTURES: ReadonlyArray<{ name: string; args: readonly string[] }> = [
  { name: 'version', args: ['--version'] },
  { name: 'help', args: ['--help'] },
  { name: 'apply-help', args: ['apply', '--help'] },
  { name: 'cloud-help', args: ['cloud', '--help'] },
  { name: 'completion-help', args: ['completion', '--help'] },
  { name: 'debug-help', args: ['debug', '--help'] },
  { name: 'exec-help', args: ['exec', '--help'] },
  { name: 'exec-resume-help', args: ['exec', 'resume', '--help'] },
  { name: 'features-help', args: ['features', '--help'] },
  { name: 'features-list', args: ['features', 'list'] },
  { name: 'login-help', args: ['login', '--help'] },
  { name: 'mcp-help', args: ['mcp', '--help'] },
  { name: 'mcp-server-help', args: ['mcp-server', '--help'] },
  { name: 'resume-help', args: ['resume', '--help'] },
  { name: 'sandbox-help', args: ['sandbox', '--help'] },
]

/** P3.1's normalisation: no byte-order mark, LF line endings, and the
 *  non-breaking hyphen (U+2011) written as `-`. */
export function normaliseCapture(text: string): string {
  return String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u2011/g, '-')
}

export interface Capture { exit: number | null; stdout: string; stderr: string }

/** A run in the fixtures' file form. */
export function formatCapture(c: Capture): string {
  return `exit=${c.exit === null ? 'null' : c.exit}\n--- stdout\n${normaliseCapture(c.stdout)}\n--- stderr\n${normaliseCapture(c.stderr)}\n`
}

/** A fixture file read back, or null when it is not in that form. */
export function parseCapture(text: string): Capture | null {
  const t = normaliseCapture(text)
  const m = /^exit=(null|-?\d+)\n--- stdout\n([\s\S]*)\n--- stderr\n([\s\S]*)\n$/.exec(t)
  if (!m) return null
  // The stdout section may itself hold a `--- stderr` line only if a CLI
  // printed one; the greedy stdout match takes the LAST marker, so a help
  // text that quotes the marker is still split where the file did.
  return { exit: m[1] === 'null' ? null : Number(m[1]), stdout: m[2], stderr: m[3] }
}

export interface CaptureComparison {
  same: boolean
  /** Why not, in a line: the exit code, or the first line that differs. */
  why: string | null
  /** Lines only in the run, and only in the fixture (a summary, unordered). */
  onlyInRun: string[]
  onlyInFixture: string[]
}

/** The run against the fixture, both normalised: the same exit code, stdout
 *  and stderr, byte for byte. A fixture that does not parse never matches. */
export function compareCapture(run: Capture, fixtureText: string): CaptureComparison {
  const fixture = parseCapture(fixtureText)
  if (!fixture) return { same: false, why: 'the fixture is not in the capture form', onlyInRun: [], onlyInFixture: [] }
  const got = parseCapture(formatCapture(run))!
  const lines = (c: Capture) => [...c.stdout.split('\n').map((l) => `stdout| ${l}`), ...c.stderr.split('\n').map((l) => `stderr| ${l}`)]
  const a = lines(got)
  const b = lines(fixture)
  const setA = new Set(a)
  const setB = new Set(b)
  const onlyInRun = a.filter((l) => !setB.has(l))
  const onlyInFixture = b.filter((l) => !setA.has(l))
  if (got.exit !== fixture.exit) return { same: false, why: `exit ${got.exit} where the fixture has exit ${fixture.exit}`, onlyInRun, onlyInFixture }
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return { same: false, why: `line ${i + 1}: ${JSON.stringify(a[i] ?? '<none>')} where the fixture has ${JSON.stringify(b[i] ?? '<none>')}`, onlyInRun, onlyInFixture }
    }
  }
  return { same: true, why: null, onlyInRun: [], onlyInFixture: [] }
}

/** The prove-red run's help fixture: its last non-empty stdout line dropped,
 *  everything else kept. */
export function withoutLastStdoutLine(fixtureText: string): string {
  const p = parseCapture(fixtureText)
  if (!p) return fixtureText
  const lines = p.stdout.split('\n')
  const last = lines.map((l) => l.trim() !== '').lastIndexOf(true)
  return formatCapture({ ...p, stdout: lines.filter((_, i) => i !== last).join('\n') })
}

/** A difference between one OS's help and the fixtures, which were captured
 *  on Windows, reviewed and accepted by name (P4.10: CI run 37134624406 at
 *  f4d98918, every capture read line by line; docs/wp1/evidence/
 *  ci-matrix.md, "Help captures reviewed"). On `platform`, for the listed
 *  versions and captures, the fixture's line `line` in `stream`, which must
 *  be there exactly once, reads as `becomes` (several lines, or none). */
export interface ReviewedHelpDifference {
  platform: 'darwin' | 'linux'
  versions: readonly string[]
  captures: readonly string[]
  stream: 'stdout' | 'stderr'
  line: string
  becomes: readonly string[]
  why: string
}

/** What a capture says about the run's own folders, as names: the fresh
 *  Codex home and the temporary folder it was made in. */
export const RUN_PATH_NAMES = { home: '<RUN_HOME>', tmp: '<RUN_TMPDIR>' } as const

/** The run's own folders in a capture replaced by their names, the home
 *  first (it lies inside the temporary folder), so a line that names them
 *  compares the same on every run. */
export function withRunPaths(c: Capture, paths: { home: string; tmp: string }): Capture {
  const name = (s: string) => {
    let out = s
    if (paths.home) out = out.split(paths.home).join(RUN_PATH_NAMES.home)
    if (paths.tmp) out = out.split(paths.tmp).join(RUN_PATH_NAMES.tmp)
    return out
  }
  return { exit: c.exit, stdout: name(c.stdout), stderr: name(c.stderr) }
}

const REVIEWED_VERSIONS = ['0.153.4', '0.155.1'] as const
const DESKTOP_APP_LINE = '  app               Launch the Desktop app (opens the app installer if missing)'
const SANDBOX_ARG_ON_WINDOWS = '          Full command args to run under Windows restricted token sandbox'
const SECRET_AUTH_STORAGE_ON_WINDOWS = 'secret_auth_storage                      stable             true'
const SECRET_AUTH_STORAGE_OFF = 'secret_auth_storage                      stable             false'
const LAST_SHARED_SANDBOX_OPTION = '          Include managed requirements while resolving an explicit permissions profile'

/** Every difference the review accepted, and nothing else: once asserted, any
 *  other difference fails, and so does a reviewed one whose line the fixture
 *  no longer holds exactly once. Windows has none. */
export const REVIEWED_HELP_DIFFERENCES: readonly ReviewedHelpDifference[] = [
  {
    platform: 'darwin', versions: REVIEWED_VERSIONS, captures: ['features-list'], stream: 'stdout',
    line: SECRET_AUTH_STORAGE_ON_WINDOWS, becomes: [SECRET_AUTH_STORAGE_OFF],
    why: 'the secret_auth_storage feature is off by default on macOS',
  },
  {
    platform: 'darwin', versions: REVIEWED_VERSIONS, captures: ['sandbox-help'], stream: 'stdout',
    line: SANDBOX_ARG_ON_WINDOWS, becomes: ['          Full command args to run under seatbelt'],
    why: 'the sandbox command runs under the macOS sandbox',
  },
  {
    platform: 'darwin', versions: REVIEWED_VERSIONS, captures: ['sandbox-help'], stream: 'stdout',
    line: LAST_SHARED_SANDBOX_OPTION,
    becomes: [
      LAST_SHARED_SANDBOX_OPTION,
      '',
      '      --allow-unix-socket <ALLOW_UNIX_SOCKETS>',
      '          Allow the sandboxed command to bind/connect AF_UNIX sockets rooted at this path. Relative',
      '          paths are resolved against the current directory. Repeat to allow multiple paths',
      '',
      '      --log-denials',
      '          While the command runs, capture macOS sandbox denials via `log stream` and print them',
      '          after exit',
    ],
    why: 'two macOS-only sandbox options follow --include-managed-config',
  },
  {
    platform: 'linux', versions: REVIEWED_VERSIONS, captures: ['help'], stream: 'stdout',
    line: DESKTOP_APP_LINE, becomes: [],
    why: 'Codex offers no Desktop app on Linux',
  },
  {
    platform: 'linux', versions: ['0.155.1'], captures: ['mcp-server-help'], stream: 'stdout',
    line: DESKTOP_APP_LINE, becomes: [],
    why: 'on 0.155.1 `mcp-server --help` prints the top-level help, which has no Desktop app on Linux',
  },
  {
    platform: 'linux', versions: REVIEWED_VERSIONS, captures: ['features-list'], stream: 'stdout',
    line: SECRET_AUTH_STORAGE_ON_WINDOWS, becomes: [SECRET_AUTH_STORAGE_OFF],
    why: 'the secret_auth_storage feature is off by default on Linux',
  },
  {
    platform: 'linux', versions: REVIEWED_VERSIONS, captures: ['sandbox-help'], stream: 'stdout',
    line: SANDBOX_ARG_ON_WINDOWS, becomes: ['          Full command args to run under the Linux sandbox'],
    why: 'the sandbox command runs under the Linux sandbox',
  },
  {
    platform: 'linux', versions: REVIEWED_VERSIONS, captures: HELP_CAPTURES.map((c) => c.name), stream: 'stderr',
    line: '',
    becomes: [
      `WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir "${RUN_PATH_NAMES.tmp}" (codex_home: AbsolutePathBuf("${RUN_PATH_NAMES.home}"))`,
      '',
    ],
    // codex-rs/arg0/src/lib.rs:345-350 (rust-v0.155.1, rust-v0.153.4) refuses
    // on every OS when the canonical home starts with std::env::temp_dir();
    // only Linux spells the two alike (macOS canonicalises to /private/var,
    // Windows adds the verbatim \\?\ prefix), so only Linux prints the
    // warning (:189).
    why: 'Codex makes no PATH helper binaries when its canonical home starts with the temporary folder, where the run makes its fresh homes; only on Linux do the two spellings agree',
  },
]

/** The fixture as this OS's run should read: each reviewed difference for
 *  this platform, version and capture applied in turn. An error when one no
 *  longer applies (its line is not in the fixture exactly once), so a
 *  reviewed difference never passes silently against a fixture it was not
 *  made for. */
export function expectedOnPlatform(
  fixtureText: string, platform: string, version: string, name: string,
  reviewed: readonly ReviewedHelpDifference[] = REVIEWED_HELP_DIFFERENCES,
): { text: string; applied: number } | { error: string } {
  const fixture = parseCapture(fixtureText)
  if (!fixture) return { error: 'the fixture is not in the capture form' }
  const streams = { stdout: fixture.stdout.split('\n'), stderr: fixture.stderr.split('\n') }
  let applied = 0
  for (const d of reviewed) {
    if (d.platform !== platform || !d.versions.includes(version) || !d.captures.includes(name)) continue
    const lines = streams[d.stream]
    const at = lines.flatMap((l, i) => (l === d.line ? [i] : []))
    if (at.length !== 1) {
      return { error: `the reviewed ${platform} difference "${d.why}" needs ${JSON.stringify(d.line)} exactly once in the fixture's ${d.stream}; it is there ${at.length} times` }
    }
    lines.splice(at[0], 1, ...d.becomes)
    applied++
  }
  return { text: formatCapture({ exit: fixture.exit, stdout: streams.stdout.join('\n'), stderr: streams.stderr.join('\n') }), applied }
}

/** `codex features list`: name, stage, on. Lines that are not a feature row
 *  are skipped (the same reading as analysis-features.test.ts). */
export function parseFeaturesList(text: string): Map<string, { stage: string; on: boolean }> {
  const out = new Map<string, { stage: string; on: boolean }>()
  for (const line of normaliseCapture(text).split('\n')) {
    const m = /^([a-z0-9_]+)\s+(.+?)\s+(true|false)\s*$/.exec(line)
    if (m) out.set(m[1], { stage: m[2], on: m[3] === 'true' })
  }
  return out
}

/** A constant argv the app runs, split into the subcommand path it names
 *  (`debug models`, `login`, none for `--version`) and the flags it passes
 *  (`-` alone is stdin, not a flag; a flag's value is not a flag). */
export function argvShape(argv: readonly string[]): { path: string[]; flags: string[] } {
  const path: string[] = []
  let i = 0
  while (i < argv.length && /^[a-z][a-z0-9-]*$/.test(argv[i])) path.push(argv[i++])
  const flags = argv.slice(i).filter((a) => /^--?[A-Za-z]/.test(a))
  return { path, flags: [...new Set(flags)] }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The flags of `argv` that `help` does not define. A flag counts as defined
 *  only on an option line of its own (`  -m, --model <MODEL>`,
 *  `      --json`, `  -V, --version`), never when a line only mentions it in
 *  prose (exec help's "pick the most recent with --last"), and never as a
 *  piece of a longer one (`--json` inside `--json-schema`). */
export function flagsMissingFromHelp(flags: readonly string[], help: string): string[] {
  const text = normaliseCapture(help)
  return flags.filter((f) => {
    const option = f.startsWith('--')
      ? `^[ \\t]+(?:-[A-Za-z0-9], )?${esc(f)}(?![A-Za-z0-9_-])`
      : `^[ \\t]+${esc(f)}(?:,|[ \\t]|$)`
    return !new RegExp(option, 'm').test(text)
  })
}

/** Whether `help` is the help of the subcommand `path`: its Usage line names
 *  that path after the program (`Usage: codex app-server [OPTIONS]`). A
 *  subcommand a release dropped can still exit 0 with the TOP-LEVEL help
 *  (0.155.1's `mcp-server --help` does), which names no path; an operation
 *  that passes no flag (logout, app-server) would otherwise pass on exit 0
 *  alone. The top level (an empty path) needs nothing. */
export function helpNamesSubcommand(path: readonly string[], help: string): boolean {
  if (path.length === 0) return true
  return new RegExp(`^Usage: \\S+ ${path.map(esc).join(' ')}(?= |$)`, 'm').test(normaliseCapture(help))
}

/** The features the analysis argv turns off (`--disable <name>`). */
export function disabledFeatures(argv: readonly string[]): string[] {
  return argv.flatMap((a, i) => (argv[i - 1] === '--disable' ? [a] : []))
}

/** Which version class a CI run is for, and the version it must be. The
 *  minimum and pinned versions come from the app's own contract
 *  (cli-contract.ts), never from the workflow, so the two cannot drift; the
 *  release candidate is the one dispatched. Null: the run is misconfigured. */
export function expectedVersion(kind: string | undefined, given: string | undefined, contract: { minimum: string; pinned: string }): { kind: 'minimum' | 'pinned' | 'rc'; version: string } | { error: string } {
  const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
  if (kind === 'minimum' || kind === 'pinned') {
    const version = kind === 'minimum' ? contract.minimum : contract.pinned
    if (given !== undefined && given !== '' && given !== version) return { error: `the run installed ${given}, but the ${kind} version is ${version} (cli-contract.ts)` }
    return { kind, version }
  }
  if (kind === 'rc') {
    if (!given || !semver.test(given)) return { error: 'a release-candidate run needs its version (a semver) dispatched' }
    return { kind, version: given }
  }
  return { error: `unknown version class ${JSON.stringify(kind)} (minimum, pinned or rc)` }
}

// ---------------------------------------------------------------------------
// 2.1.3-beta.38 (the -c lane): the -c keys the app keeps on the CLI's own
// config override. From 0.175.0 the CLI takes a key there only when its frozen
// list of legacy fields has it, and refuses any other key, even without
// --strict-config; before it, an unknown key is ignored. (CXF38, 2.1.3-beta.38:
// rust-v0.175.0 has the list and rust-v0.174.0 none; this lane's first read put
// the line at 0.177.0.) The run puts a key
// that no version's list has beside the app's own keys, so a green run of the
// app's keys means the list was checked, not skipped (verify the verifier).
// ---------------------------------------------------------------------------

/** The first version whose -c takes only a frozen list of keys. */
export const LEGACY_LIST_FROM_VERSION = '0.175.0'

/** A key on no version's legacy list, used as the control. */
export const OFF_LIST_KEY = 'ccc_not_a_legacy_field'

/** What `features list` with `-c <OFF_LIST_KEY>=1` must do on `version`:
 *  from 0.175.0 exit non-zero with the CLI's own words about an unknown
 *  configuration field, before it exit 0. Null when it did; else the problem. */
export function offListKeyProblem(version: string, run: { exitCode: number | null; stderr: string }): string | null {
  const said = stderrSaid(run.stderr)
  if (codexVersionAtLeast(version, LEGACY_LIST_FROM_VERSION)) {
    if (run.exitCode === 0) return `a key off the legacy list was taken (exit 0), but the CLI refuses it from ${LEGACY_LIST_FROM_VERSION}`
    if (!/unknown configuration field/.test(run.stderr)) return `a key off the legacy list failed (exit ${run.exitCode}) without the CLI's words for an unknown configuration field: ${said}`
    return null
  }
  return run.exitCode === 0 ? null : `a key off the legacy list was refused (exit ${run.exitCode}) before ${LEGACY_LIST_FROM_VERSION}, which has no list: ${said}`
}

/** The one stderr line the CLI prints on a Linux or macOS run in a fresh home
 *  under the temporary folder: it cannot make its helper binaries there. */
const PATH_ALIAS_WARNING = /^WARNING: proceeding, even though we could not create PATH aliases:/

/** What the CLI said on stderr, for the log: that known, harmless line left
 *  out first (it fills the cap and hides anything the CLI says about -c), the
 *  rest on one line, cut at `max` characters. */
export function stderrSaid(stderr: string, max = 300): string {
  return stderr.split(/\r?\n/).filter((l) => !PATH_ALIAS_WARNING.test(l.trim())).join(' ').trim().replace(/\s+/g, ' ').slice(0, max)
}

// ---------------------------------------------------------------------------
// 2.1.3-beta.42 (#845): the warnings a launch line of the app draws. Codex
// 0.179.0 warns about some of the keys the app sets on -c, and nothing told
// anyone. The conformance run starts the launch lines the app builds, reads
// their stderr here, and fails on a warning that names a key or a flag of
// that very run and is not on the reviewed list below.
// ---------------------------------------------------------------------------

/** The names one run passes: the keys it sets on -c, and its flags (a flag's
 *  value is not one, and `-` alone is stdin). */
export interface PassedNames { keys: string[]; flags: string[] }

export function passedNames(argv: readonly string[]): PassedNames {
  const keys = argv.flatMap((a, i) => (argv[i - 1] === '-c' || argv[i - 1] === '--config' ? [a.split('=')[0]] : []))
  const flags = argv.filter((a) => /^--?[A-Za-z]/.test(a))
  return { keys: [...new Set(keys)], flags: [...new Set(flags)] }
}

const WARNING_LINE_RE = /warning:|deprecat(?:ed|es|ion)|will be removed|no longer/i

/** The lines of `text` that are a warning, the known harmless PATH line left
 *  out (stderrSaid). */
export function warningLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => !PATH_ALIAS_WARNING.test(l) && WARNING_LINE_RE.test(l))
}

/** Whether `line` names `name` whole: never inside a longer key, flag or word. */
function saysName(line: string, name: string): boolean {
  const before = name.startsWith('-') ? '[A-Za-z0-9_-]' : '[A-Za-z0-9_.-]'
  return new RegExp(`(?<!${before})${esc(name)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9_])`).test(line)
}

const CONFIG_FLAGS = ['-c', '--config']
/** A short flag the CLI may also name by its long form. */
const FLAG_FORMS: Record<string, readonly string[]> = { '-m': ['-m', '--model'], '-s': ['-s', '--sandbox'] }

export interface AppWarning { line: string; names: string[] }

/** The warning lines of `text` that name something this run passed, with
 *  every name found, since one notice can name several keys. -c itself is a
 *  name only when the line names no key of the run: the CLI's own sentence
 *  reads "-c/--config is deprecated for model_reasoning_effort". */
export function appWarnings(text: string, passed: PassedNames): AppWarning[] {
  return warningLines(text).flatMap((line) => {
    const keys = passed.keys.filter((k) => saysName(line, k))
    const flags = passed.flags.filter((f) => !CONFIG_FLAGS.includes(f) && (FLAG_FORMS[f] ?? [f]).some((form) => saysName(line, form)))
    const config = keys.length === 0 && passed.flags.some((f) => CONFIG_FLAGS.includes(f)) && CONFIG_FLAGS.some((f) => saysName(line, f)) ? ['-c'] : []
    const names = [...keys, ...flags, ...config]
    return names.length > 0 ? [{ line, names }] : []
  })
}

/** The warnings F2's panel shows, one a page. The panel leaves out the
 *  "Warning:" stderr has, so each page is judged as a warning whatever its
 *  words; a page that shows no words is a problem, since nothing was read. */
export function panelWarnings(pages: readonly string[], passed: PassedNames): { found: AppWarning[]; problems: string[] } {
  return {
    found: appWarnings(pages.map((page) => `Warning: ${page}`).join('\n'), passed),
    problems: pages.flatMap((page, i) => (page.trim() === '' ? [`page ${i + 1} of the warnings panel shows no words`] : [])),
  }
}

/** A warning the app's launch lines are known to draw, reviewed by name. A
 *  tab is an interactive launch; a background run is one of `codex exec`'s. */
export interface AllowedAppWarning {
  name: string
  run: 'tab' | 'background'
  /** The first version that says it. */
  from: string
  reason: string
  issue: number
}

export const ALLOWED_APP_WARNINGS: readonly AllowedAppWarning[] = [
  { name: 'model_reasoning_effort', run: 'tab', from: '0.179.0', reason: 'the interactive CLI has no flag for the effort of one tab (ADR-049)', issue: 845 },
  { name: 'approvals_reviewer', run: 'tab', from: '0.179.0', reason: 'no flag names the user as the reviewer (ADR-049)', issue: 845 },
  { name: 'agents.enabled', run: 'background', from: '0.179.0', reason: 'the flag it names is new, and these runs send one line to every version (ADR-049)', issue: 845 },
]

/** The problems of one run's warnings: a name the list does not allow this
 *  kind of run; one it allows only from a later version; and an allowed one
 *  whose version has come, that this run passed, and that was not seen (then
 *  the reader read nothing, or the CLI stopped warning and the entry goes). */
export function warningProblems(
  who: { version: string; run: AllowedAppWarning['run']; passed: PassedNames },
  found: readonly AppWarning[],
  allowed: readonly AllowedAppWarning[] = ALLOWED_APP_WARNINGS,
): string[] {
  const mine = allowed.filter((a) => a.run === who.run)
  const seen = new Set(found.flatMap((w) => w.names))
  const problems: string[] = []
  for (const name of seen) {
    const line = found.find((w) => w.names.includes(name))!.line
    const entry = mine.find((a) => a.name === name)
    if (!entry) problems.push(`${name}: a warning the reviewed list does not allow a ${who.run} run on ${who.version}: ${line}`)
    else if (!codexVersionAtLeast(who.version, entry.from)) problems.push(`${name}: allowed only from ${entry.from}, and ${who.version} already says: ${line}`)
  }
  for (const entry of mine) {
    const passes = who.passed.keys.includes(entry.name) || who.passed.flags.includes(entry.name)
    if (passes && codexVersionAtLeast(who.version, entry.from) && !seen.has(entry.name)) {
      problems.push(`${entry.name}: ${who.version} is expected to warn about it (from ${entry.from}) and no warning was read`)
    }
  }
  return problems
}

/** The Enter after the No to a folder question: only where the question is still on the screen and the Codex has not ended. The screen is read
 *  first and the end looked at after it, with nothing awaited before the write, so a Codex that ends while its screen is read gets no write. */
export async function enterIfStillAsked(screen: () => Promise<string>, exit: () => number | null, asked: RegExp, write: () => void): Promise<void> {
  const now = await screen()
  if (exit() === null && asked.test(now)) write()
}
