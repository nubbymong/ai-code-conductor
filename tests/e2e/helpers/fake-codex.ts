/**
 * A fake Codex CLI for an e2e app instance, so which Codex the app sees never
 * depends on the machine the spec runs on. A real `codex` older than the
 * app's minimum made codex-session-creation.spec.ts fail ("Update Codex to
 * launch this config"); one missing, or newer than tested, changes what the
 * dialog says. The instance gets this fake, at the release the app's
 * conformance evidence pins (CODEX_PINNED_CLI_VERSION: supported), first on
 * its PATH, with every folder holding a real Codex taken off that PATH.
 *
 * The script is the observable contract of the repo's fake Codex CLI
 * (tests/wp1/fake-cli.test.ts, `FAKE`), cut to what an app instance asks it
 * without a real sign-in: `--version`, and `login status` (signed in when the
 * account's folder holds the fake credential, `auth.fake`), the usage
 * helper (`app-server`), and a Cloud Agent's `exec --json` run (WP2 PR 4,
 * P4.5; see readFakeExecRecords). The same guard refuses an ambient
 * credential or NODE_OPTIONS, and anything else exits 64.
 *
 * P4.9 (row 67): a session launch stands in for Codex's TUI, so a spec can
 * start, restart and stop Codex tabs without a real Codex. The app's session
 * argv starts with a flag (a fresh launch) or with `resume` (a resumed one)
 * and names no subcommand; every CLI operation the app runs names one, or is
 * `--version` (cli-runner.ts), and a Cloud Agent's `exec` run starts with
 * `exec`. A new session on Default carries no --sandbox (2.1.3-beta.42), so
 * that flag does not tell a session launch apart. Such a launch is recorded in `launches.jsonl` beside the fake (its argv,
 * CODEX_HOME, working folder and pid; helpers/codex-mode.ts reads it), prints
 * one ready line, and stays up until `/exit` and Enter, Ctrl+C or the end of
 * its input. A session runs in the app's own environment, not the
 * allowlisted one of a CLI operation, so only an ambient credential is
 * refused there.
 * With `mouse` (2.1.3-beta.42, #854) a session also tracks the mouse as
 * Codex's TUI does (SGR reports) and draws one word in reverse video, its
 * selection; typing `unlit` and Enter redraws that row with nothing
 * selected, as Codex does once it has copied it, and says so on the next row.
 * It does not react to a mouse press itself. Typing `plain` and Enter stops
 * the tracking and prints numbered lines into the terminal's own history (#874,
 * the wheel reading).
 * With `hint` (2.2.0-rc.1) a session writes a row as Codex writes its composer's hint, leaves the cursor shown on
 * that row's first letter, and writes the same row two rows lower for a picture to compare the two.
 * With `held` (2.2.0-rc.1) a sign-in (browser, device code or API key) says where to sign in and then waits for the
 * spec: `ok:<person>` in `signin-answer`, beside the fake, signs the account folder in as that invented person, any
 * other word fails it; while `signin-hold` is there it has printed nothing yet. It ends by itself after 280 s.
 * An API key sign-in is taken only when its standard input, read to the end, was HELD_SIGN_IN_KEY.
 * `codex logout` signs the account folder out.
 * On Windows it sits behind the same npm-style `.cmd` shim (npm's cmd-shim
 * template), with node's absolute path where the template runs a bare `node`,
 * so it needs no node on the PATH it is given. That fake is a constant inside
 * a vitest suite quarantined from the owner's workstation, so it cannot be
 * imported here.
 */
import fs from 'fs'
import path from 'path'
import { CODEX_PINNED_CLI_VERSION } from '../../../src/main/providers/codex/cli-contract'

const IS_WIN = process.platform === 'win32'
/** What a real Codex install puts on PATH, by platform. */
const CODEX_NAMES = ['codex', 'codex.exe', 'codex.cmd', 'codex.bat', 'codex.ps1']

export const FAKE_CODEX_VERSION = CODEX_PINNED_CLI_VERSION

function fakeScript(version: string, mouse: boolean, answer: boolean, login: boolean, hint: boolean, held: boolean): string {
  return [
    "const fs = require('fs'), path = require('path')",
    'const NL = String.fromCharCode(10)',
    "const argv = process.argv.slice(2)",
    "const a = argv.join(' ')",
    // P4.9: a session launch (see the header): recorded, then up until told to quit.
    "const OPERATIONS = ['exec', 'login', 'logout', 'app-server', 'debug', 'sandbox', 'features', 'review', 'mcp']",
    "if (argv[0] === 'resume' || (/^-/.test(argv[0] || '') && argv[0] !== '--version' && !argv.some((w) => OPERATIONS.includes(w)))) {",
    "  if (process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) { process.stderr.write('LEAK' + NL); process.exit(9) }",
    "  fs.appendFileSync(path.join(__dirname, 'launches.jsonl'), JSON.stringify({ argv, codexHome: process.env.CODEX_HOME || null, cwd: process.cwd(), pid: process.pid, tty: !!process.stdin.isTTY, at: Date.now() }) + NL)",
    '  const CRLF = String.fromCharCode(13, 10)',
    `  process.stdout.write('Fake Codex ${version} (e2e stand-in): ready' + CRLF)`,
    // #854: Codex's mouse tracking and its selection, for the right-press spec.
    '  const ESC = String.fromCharCode(27)',
    "  const picked = (on) => ESC + '[5;1H' + 'pick ' + (on ? ESC + '[7m' : '') + 'this' + (on ? ESC + '[27m' : '') + ' word' + ESC + '[K' + ESC + '[8;1H'",
    `  if (${mouse}) process.stdout.write(ESC + '[?1000h' + ESC + '[?1006h' + picked(true))`,
    "  const row = '> Ask Codex to do anything'",
    `  if (${hint}) process.stdout.write(ESC + '[2J' + ESC + '[H' + row + ESC + '[3;1H' + row + ESC + '[1;3H' + ESC + '[?25h')`,
    "  const quit = () => { process.stdout.write('Fake Codex: bye' + CRLF); process.exit(0) }",
    "  let typed = ''",
    '  if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "  process.stdin.setEncoding('utf8')",
    "  process.stdin.on('data', (c) => {",
    '    if (c.includes(String.fromCharCode(3))) return quit()',
    '    typed = (typed + c).slice(-64)',
    `    if (${mouse} && typed.includes('unlit' + String.fromCharCode(13))) { typed = ''; process.stdout.write(picked(false) + ESC + '[6;1H' + 'nothing picked now' + ESC + '[8;1H') }`,
    `    if (${mouse} && typed.includes('plain' + String.fromCharCode(13))) { typed = ''; process.stdout.write(ESC + '[?1000l' + ESC + '[2J' + ESC + '[H' + Array.from({ length: 120 }, (_, i) => 'row ' + String(i + 1).padStart(3, '0')).join(CRLF)) }`,
    "    if (typed.includes('/exit' + String.fromCharCode(13))) quit()",
    '  })',
    "  process.stdin.on('end', quit)",
    '  setInterval(() => {}, 1000)',
    '  return',
    '}',
    "if (process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY || process.env.NODE_OPTIONS) { process.stderr.write('LEAK' + NL); process.exit(9) }",
    `if (a === '--version') { process.stdout.write('codex-cli ${version}' + NL); process.exit(0) }`,
    'const home = process.env.CODEX_HOME',
    "if (!home) { process.stderr.write('no CODEX_HOME' + NL); process.exit(8) }",
    "const auth = path.join(home, 'auth.fake')",
    // 2.1.3-beta.45: with `login`, `codex login` prints where to sign in and signs the account folder in (the first
    // start walk, which has no account).
    ...(login ? [
      "if (argv.includes('login') && !argv.includes('status') && !argv.includes('--with-api-key')) {",
      "  process.stdout.write('If your browser did not open, visit: https://codex.example.invalid/sign-in?state=stand-in' + NL)",
      "  setTimeout(() => { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(auth, 'Logged in using ChatGPT' + NL); process.exit(0) }, 2000)",
      '  return',
      '}',
    ] : []),
    ...(held ? HELD_SIGN_IN : []),
    "if (a === 'login status') {",
    "  if (fs.existsSync(auth)) { process.stderr.write(fs.readFileSync(auth, 'utf8')); process.exit(0) }",
    "  process.stderr.write('Not logged in' + NL); process.exit(1)",
    '}',
    // Usage track MP7 (ADR-022): the app-server helper for a usage read.
    "if (a === 'app-server') {",
    "  let buf = ''",
    "  process.stdin.setEncoding('utf8')",
    "  process.stdin.on('data', (c) => {",
    '    buf += c',
    '    let i',
    '    while ((i = buf.indexOf(NL)) >= 0) {',
    '      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)',
    // The helper names its own version in its user agent (MP7 round 1, C-F1).
    `      if (m.method === 'initialize') process.stdout.write(JSON.stringify({ id: m.id, result: { codexHome: home, platformFamily: 'x', platformOs: 'x', userAgent: 'codex_cli_rs/${version} (fake)' } }) + NL)`,
    "      if (m.method === 'account/rateLimits/read') process.stdout.write(JSON.stringify({ id: m.id, result: { rateLimits: { limitId: 'codex', primary: { usedPercent: 33, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, planType: 'plus' } } }) + NL)",
    '    }',
    '  })',
    "  process.stdin.on('end', () => process.exit(0))",
    '  setInterval(() => {}, 1000)',
    '  return',
    '}',
    // 2.1.3-beta.45: with `answer`, a text-only analysis (`exec` with --ephemeral
    // and --ignore-user-config, the prompt on stdin), the run an answer in place
    // makes. It records its process id, its folder and the question's own line,
    // and answers; while `hold-answer` is beside the fake it stays up instead,
    // for the caller to end.
    ...(answer ? [
      "if (process.argv[2] === 'exec' && argv.includes('--ephemeral') && argv.includes('--ignore-user-config')) {",
      "  let prompt = ''",
      "  process.stdin.setEncoding('utf8')",
      "  process.stdin.on('data', (c) => { prompt += c })",
      "  process.stdin.on('end', () => {",
      "    const lines = prompt.split(NL)",
      "    const held = fs.existsSync(path.join(__dirname, 'hold-answer'))",
      "    fs.writeFileSync(path.join(__dirname, 'ask-' + Date.now() + '-' + process.pid + '.json'), JSON.stringify({ pid: process.pid, cwd: process.cwd(), held, question: lines[lines.indexOf('Question:') + 1] }))",
      '    if (held) return setInterval(() => {}, 1000)',
      '    const ev = (o) => process.stdout.write(JSON.stringify(o) + NL)',
      "    ev({ type: 'thread.started', thread_id: '00000000-0000-7000-8000-0000000000a5' })",
      "    ev({ type: 'turn.started' })",
      "    ev({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'Fake answer: press New at the top of the sidebar.' } })",
      "    ev({ type: 'turn.completed', usage: { input_tokens: 900, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 12, reasoning_output_tokens: 0 } })",
      '    process.exit(0)',
      '  })',
      '  return',
      '}',
    ] : []),
    // WP2 PR 4, P4.5 (row 57): a Cloud Agent's headless run, `exec --json`
    // with the task on stdin. It refuses any argv the app must never send (a
    // working-folder flag, a sandbox bypass, danger-full-access, --ephemeral,
    // --ignore-user-config), records what it was given in the account folder
    // (argv, working folder, sandbox, the task's length and SHA-256, never the
    // task), and answers with the events the real CLI writes.
    "if (process.argv[2] === 'exec') {",
    '  const args = process.argv.slice(3)',
    "  const never = ['--dangerously-bypass-approvals-and-sandbox', '--yolo', '--full-auto', '--ephemeral', '--ignore-user-config', '-C', '--cd', 'danger-full-access']",
    "  if (args[0] !== '--json' || args[args.length - 1] !== '-' || !args.includes('--skip-git-repo-check') || args.some((x) => never.includes(x))) { process.stderr.write('refused exec ' + args.join(' ') + NL); process.exit(65) }",
    "  const at = args.indexOf('-s')",
    "  const sandbox = at >= 0 ? args[at + 1] : ''",
    "  if (sandbox !== 'read-only' && sandbox !== 'workspace-write') { process.stderr.write('refused sandbox ' + sandbox + NL); process.exit(65) }",
    "  let task = ''",
    "  process.stdin.setEncoding('utf8')",
    '  process.stdin.on(\'data\', (c) => { task += c })',
    "  process.stdin.on('end', () => {",
    "    const sha = require('crypto').createHash('sha256').update(task).digest('hex')",
    "    fs.writeFileSync(path.join(home, 'fake-exec-' + Date.now() + '-' + process.pid + '.json'), JSON.stringify({ args, cwd: process.cwd(), sandbox, taskLength: task.length, taskSha256: sha }))",
    '    const ev = (o) => process.stdout.write(JSON.stringify(o) + NL)',
    "    ev({ type: 'thread.started', thread_id: '00000000-0000-7000-8000-0000000000e2' })",
    "    ev({ type: 'turn.started' })",
    "    ev({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'fake agent: ' + task.length + ' characters, ' + sandbox } })",
    "    ev({ type: 'turn.completed', usage: { input_tokens: 1200, cached_input_tokens: 200, cache_write_input_tokens: 0, output_tokens: 34, reasoning_output_tokens: 0 } })",
    '    process.exit(0)',
    '  })',
    '  return',
    '}',
    "process.stderr.write('unknown ' + a + NL); process.exit(64)",
    '',
  ].join('\n')
}

/** The one API key a `held` sign-in takes: an invented one. */
export const HELD_SIGN_IN_KEY = 'stand-in-key-000000000000000000'

/** `held` (see the header): the sign-in the spec answers, one at a time, as the app runs them. */
const HELD_SIGN_IN = [
  // A discarded setup is signed out before its folder is removed.
  "if (a === 'logout') {",
  "  for (const f of [auth, path.join(home, 'auth.json')]) fs.rmSync(f, { force: true })",
  "  process.stderr.write('Successfully logged out' + NL); process.exit(0)",
  "}",
  "if (argv.includes('login') && !argv.includes('status')) {",
  "  const say = (lines) => process.stdout.write(lines.join(NL) + NL)",
  "  const key = argv.includes('--with-api-key'), device = argv.includes('--device-auth')",
  "  const answer = path.join(__dirname, 'signin-answer'), hold = path.join(__dirname, 'signin-hold')",
  "  let given = '', whole = false",
  "  if (key) process.stdin.on('data', (d) => { given += d }).on('end', () => { whole = true })",
  "  let said = false",
  "  const started = Date.now()",
  "  setInterval(() => {",
  "    if (Date.now() - started > 280000) process.exit(1)",
  "    if (!said && !fs.existsSync(hold)) {",
  "      said = true",
  "      if (device) say(['1. Open this link in your browser and sign in to your account', '   https://codex.example.invalid/device', '', '2. Enter this one-time code (expires in 15 minutes)', '   ABCD-EFGHI', '', 'Share this code with nobody.'])",
  "      else if (!key) say(['Starting local login server on http://localhost:1455.', 'If your browser did not open, navigate to this URL to authenticate:', '', 'https://codex.example.invalid/sign-in?state=stand-in'])",
  "    }",
  "    if (key && !whole) return",
  "    let word, person",
  // A file caught between its creation and its words reads empty: it is left for the next look.
  "    try { const text = fs.readFileSync(answer, 'utf8').trim(); if (!text) return; [word, person] = text.split(':'); fs.unlinkSync(answer) } catch { return }",
  "    if (word !== 'ok') { process.stderr.write('Error logging in: the stand-in refused' + NL); process.exit(1) }",
  "    if (!key && !person) { process.stderr.write('Error logging in: the stand-in was given no person' + NL); process.exit(1) }",
  `    if (key && given.trim() !== '${HELD_SIGN_IN_KEY}') { process.stderr.write('Error logging in: the stand-in got another key' + NL); process.exit(1) }`,
  "    fs.mkdirSync(home, { recursive: true })",
  "    if (key) fs.writeFileSync(auth, 'Logged in using an API key - sk-***' + NL)",
  "    else {",
  "      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')",
  "      const claims = { 'https://api.openai.com/auth': { chatgpt_user_id: 'user-' + person, chatgpt_account_id: 'workspace-' + person }, email: person + '@example.dev' }",
  "      fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ tokens: { id_token: part({ alg: 'none' }) + '.' + part(claims) + '.x' } }))",
  "      fs.writeFileSync(auth, 'Logged in using ChatGPT' + NL)",
  "    }",
  "    process.exit(0)",
  "  }, 200)",
  "  return",
  "}",
]

/** Write the fake into `dir` (created). Returns the folder to put on PATH. */
export function installFakeCodex(dir: string, version: string = FAKE_CODEX_VERSION, opts: { mouse?: boolean; answer?: boolean; login?: boolean; hint?: boolean; held?: boolean } = {}): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'fake-codex.js'), fakeScript(version, opts.mouse === true, opts.answer === true, opts.login === true, opts.hint === true, opts.held === true))
  if (IS_WIN) {
    // npm's cmd-shim template (as the wp1 fake uses), `_prog` pinned to this
    // node. %~dp0 ends in a backslash already.
    fs.writeFileSync(path.join(dir, 'codex.cmd'), [
      '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
      `SET "_prog=${process.execPath}"`,
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%fake-codex.js" %*', '',
    ].join('\r\n'))
  } else {
    fs.writeFileSync(path.join(dir, 'codex'), `#!${process.execPath}\nrequire(${JSON.stringify(path.join(dir, 'fake-codex.js'))})\n`, { mode: 0o755 })
    // The app finds Codex through a LOGIN shell (`$SHELL -l -c 'which
    // codex'`), whose profile may put a real one back on PATH. This stand-in
    // drops -l, so the PATH given here is the one searched.
    fs.writeFileSync(path.join(dir, 'login-shell'), '#!/bin/sh\n[ "$1" = "-l" ] && shift\nexec /bin/sh "$@"\n', { mode: 0o755 })
  }
  return dir
}

/** A record the fake wrote, or none while it is still writing it (an object cut short never parses): a spec that polls looks again. */
function wholeRecord<T>(file: string): T[] {
  try { return [JSON.parse(fs.readFileSync(file, 'utf8')) as T] } catch { return [] }
}

/** One text-only analysis the fake ran (`answer`), oldest first. */
export interface FakeAskRecord { pid: number; cwd: string; held: boolean; question: string }

export function readFakeAskRecords(dir: string): FakeAskRecord[] {
  let names: string[] = []
  try { names = fs.readdirSync(dir).filter((n) => /^ask-\d+-\d+\.json$/.test(n)) } catch { return [] }
  const stamp = (n: string) => Number(n.split('-')[1])
  return names.sort((x, y) => stamp(x) - stamp(y)).flatMap((n) => wholeRecord<FakeAskRecord>(path.join(dir, n)))
}

/** Sign an account folder in, as far as the fake can tell (`login status`). */
export function signInFakeRealm(realmDir: string, how = 'Logged in using an API key - sk-***'): void {
  fs.mkdirSync(realmDir, { recursive: true })
  fs.writeFileSync(path.join(realmDir, 'auth.fake'), `${how}\n`)
}

/** What the fake's `exec --json` mode recorded in an account folder, one
 *  record per run, oldest first (P4.5). Never the task itself. */
export interface FakeExecRecord {
  args: string[]
  cwd: string
  sandbox: 'read-only' | 'workspace-write'
  taskLength: number
  taskSha256: string
}

export function readFakeExecRecords(realmDir: string): FakeExecRecord[] {
  let names: string[] = []
  try { names = fs.readdirSync(realmDir).filter((n) => /^fake-exec-\d+-\d+\.json$/.test(n)) } catch { return [] }
  const stamp = (n: string) => Number(n.split('-')[2])
  return names.sort((x, y) => stamp(x) - stamp(y)).flatMap((n) => wholeRecord<FakeExecRecord>(path.join(realmDir, n)))
}

/** The folders on `pathValue` minus every one that holds a Codex. */
export function pathWithoutCodex(pathValue: string): string[] {
  return pathValue.split(path.delimiter).filter((d) => {
    if (!d) return false
    return !CODEX_NAMES.some((n) => {
      try { return fs.existsSync(path.join(d, n)) } catch { return false }
    })
  })
}

/**
 * The app instance's environment for the fake: PATH with the fake first and
 * no real Codex on it, and CODEX_HOME (the "sign-in already on this computer"
 * the app checks) an empty folder of the spec's own, never the machine's
 * ~/.codex. For launchIsolatedApp's `env`.
 */
export function fakeCodexEnv(fakeDir: string, codexHome: string): Record<string, string | undefined> {
  fs.mkdirSync(codexHome, { recursive: true })
  const inherited = process.env.PATH ?? ''
  return {
    PATH: [fakeDir, ...pathWithoutCodex(inherited)].join(path.delimiter),
    CODEX_HOME: codexHome,
    ...(IS_WIN ? {} : { SHELL: path.join(fakeDir, 'login-shell') }),
  }
}
