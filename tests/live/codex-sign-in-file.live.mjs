/**
 * Codex's sign-in file, as the real CLI writes it on Windows (FLT43).
 *
 * The fault reported: a sign-in ends with "credentials could not be saved
 * locally" until the account is signed out. This signs in with a made-up API
 * key on standard input (no account, no browser, no network) in the states the
 * file and its folder can be in, and records each exit status and text. The
 * key is never printed.
 *
 * GitHub's Windows machines only (the codex-conformance job): it writes to
 * this machine's password store and, in one run, to the default Codex home.
 *   node tests/live/codex-sign-in-file.live.mjs
 *
 * From the environment: CCC_CODEX_CONFORMANCE_BIN (the installed codex.cmd),
 * CCC_CODEX_CONFORMANCE_VERSION, CCC_CODEX_CONFORMANCE_OUT (optional).
 *
 * It fails only when the reading cannot be made: a sign-in in an empty folder
 * that does not write the file.
 */
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, openSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const bin = process.env.CCC_CODEX_CONFORMANCE_BIN
if (process.env.CI !== 'true' || process.platform !== 'win32' || !bin) {
  console.error('codex-sign-in-file: a CI reading (CI=true, Windows, CCC_CODEX_CONFORMANCE_BIN)')
  process.exit(2)
}
const codexJs = join(dirname(bin), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
if (!existsSync(codexJs)) {
  console.error('codex-sign-in-file: the installed CLI has no bin/codex.js beside codex.cmd')
  process.exit(2)
}

// Made-up values that no service accepts.
const KEY_A = 'sk-ci-made-up-key-a-not-real'
const KEY_B = 'sk-ci-made-up-key-b-not-real'
const sys32 = (name) => join(process.env.SystemRoot, 'System32', name)
const me = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
const SYSTEM_SID = '*S-1-5-18'

const scratch = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'codex-sign-in-'))
let homes = 0
const freshHome = () => {
  const dir = join(scratch, `home-${++homes}`)
  mkdirSync(dir)
  return dir
}

/** What a program printed, with no key (real or masked) and short paths. */
const said = (text) => text
  .replace(/sk-[A-Za-z0-9_*.-]+/g, '<key>')
  .split(scratch).join('<scratch>')
  .split(homedir()).join('<home>')
  .trim()

/** The CLI, as the app runs it: CODEX_HOME names the folder, and no key in the environment. */
function codex(args, home, input = '') {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OPENAI_|CODEX_)/i.test(k)))
  if (home !== null) env.CODEX_HOME = home
  return new Promise((done) => {
    const child = spawn(process.execPath, [codexJs, ...args], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let text = ''
    child.stdout.on('data', (d) => { text += d })
    child.stderr.on('data', (d) => { text += d })
    const limit = setTimeout(() => child.kill(), 90_000)
    child.on('error', (e) => { clearTimeout(limit); done({ exit: 'not started', said: said(e.message) }) })
    child.on('close', (code) => { clearTimeout(limit); done({ exit: code ?? 'killed', said: said(text) }) })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
const signIn = (home, key) => codex(['login', '--with-api-key'], home, `${key}\n`)
const status = (home) => codex(['login', 'status'], home)

const authFile = (home) => join(home, 'auth.json')
/** Which made-up key the sign-in file holds now: a, b, neither, or why it cannot be read. */
function holds(file) {
  try {
    const text = readFileSync(file, 'utf8')
    return text.includes(KEY_B) ? 'b' : text.includes(KEY_A) ? 'a' : 'neither'
  } catch (e) {
    return `not read (${e.code})`
  }
}

/** Another process holding the file open, sharing what `share` says (Read or None). */
function hold(file, share) {
  const script = `$f = [IO.File]::Open($env:AICC_HELD, 'Open', 'Read', '${share}'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); $f.Close()`
  const child = spawn(sys32('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, AICC_HELD: file }, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
  return new Promise((done, failed) => {
    const limit = setTimeout(() => { child.kill(); failed(new Error('the holder did not start')) }, 60_000)
    child.stdout.on('data', (d) => {
      if (!String(d).includes('held')) return
      clearTimeout(limit)
      done(() => new Promise((ended) => { child.on('close', ended); child.stdin.end('\n') }))
    })
  })
}
const icacls = (file, ...args) => execFileSync(sys32('icacls.exe'), [file, ...args], { windowsHide: true, stdio: 'ignore' })
const takeBack = (file) => {
  if (!existsSync(file)) return
  execFileSync(sys32('takeown.exe'), ['/f', file], { windowsHide: true, stdio: 'ignore' })
  icacls(file, '/reset')
}

/** The app's own rule for its Codex account folders (realm-folders.ts secureOnWindows), bundled as it is. */
async function appFolderRule() {
  const out = join(scratch, 'owner-only.cjs')
  await build({
    entryPoints: [join(ROOT, 'src', 'main', 'owner-only-folders.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out,
    external: ['electron'],
    logLevel: 'error',
    plugins: [{
      name: 'reading',
      setup(b) {
        b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
        b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
        b.onResolve({ filter: /(^|\/)debug-logger$/ }, () => ({ path: 'log', namespace: 'quiet' }))
        b.onLoad({ filter: /.*/, namespace: 'quiet' }, () => ({ contents: 'export const logInfo = () => {}; export const logWarn = () => {}; export const logError = () => {}', loader: 'js' }))
      },
    }],
  })
  return createRequire(import.meta.url)(out).secureOwnerOnlyFolders
}

const rows = []
function record(name, row) {
  rows.push({ case: name, ...row })
  console.log('READING', JSON.stringify({ case: name, ...row }))
}

/** A second sign-in (key b) over the file a first one (key a) left, after
 *  `between`. Where it fails, the fix the app would offer is tried with the
 *  file still in that state: the CLI's own sign-out, then a sign-in again. */
async function over(name, between, after = () => ({})) {
  const home = freshHome()
  const first = await signIn(home, KEY_A)
  if (first.exit !== 0) return record(name, { first })
  const undo = await between(authFile(home))
  let second
  let thenSignOut
  try {
    second = await signIn(home, KEY_B)
    if (second.exit !== 0) {
      const signOut = await codex(['logout'], home)
      const fileThere = existsSync(authFile(home))
      thenSignOut = { signOut, fileThere, signInAgain: await signIn(home, KEY_B) }
    }
  } finally {
    if (typeof undo === 'function') await undo()
  }
  record(name, { second, fileHolds: holds(authFile(home)), status: await status(home), ...(thenSignOut ? { thenSignOut } : {}), ...after(authFile(home)) })
}

let made = false
try {
  console.log('READING', `Codex ${process.env.CCC_CODEX_CONFORMANCE_VERSION ?? '?'}`)

  const empty = freshHome()
  const first = await signIn(empty, KEY_A)
  made = first.exit === 0 && holds(authFile(empty)) === 'a'
  record('an empty folder', { signIn: first, fileHolds: holds(authFile(empty)), status: await status(empty) })

  await over('over the file Codex left', () => null)
  await over('over a read-only file', (file) => {
    chmodSync(file, 0o444)
    return () => { if (existsSync(file)) chmodSync(file, 0o666) }
  })
  await over('over a file with a second name (hard link)', (file) => linkSync(file, `${file}.second`), (file) => ({ secondNameHolds: holds(`${file}.second`) }))
  await over('over a file another process holds open, sharing reads', (file) => hold(file, 'Read'))
  await over('over a file another process holds open, sharing nothing', (file) => hold(file, 'None'))
  await over('over a file another user owns, rights as they were', (file) => {
    icacls(file, '/setowner', SYSTEM_SID)
    return () => takeBack(file)
  })
  await over('over a file another user owns, this user may only read it', (file) => {
    icacls(file, '/setowner', SYSTEM_SID)
    icacls(file, '/inheritance:r', '/grant:r', `${SYSTEM_SID}:F`, '/grant:r', `${me}:R`)
    return () => takeBack(file)
  })

  // The app's own reader of the file (readCheckedFile) opens it through
  // node, so it is held here the same way, for reading, while Codex writes.
  await over('over a file node holds open for reading, as the app reads it', (file) => {
    const fd = openSync(file, 'r')
    return () => closeSync(fd)
  })

  // The folders as the app prepares them before a sign-in.
  try {
    const secure = await appFolderRule()
    const root = join(scratch, 'codex-realms')
    const home = join(root, 'account')
    mkdirSync(home, { recursive: true })
    const rule = (await secure([root, home])).map((r) => ({ ok: r.ok, detail: r.ok ? r.detail : said(String(r.detail)) }))
    const firstThere = await signIn(home, KEY_A)
    const firstHeld = holds(authFile(home))
    const second = await signIn(home, KEY_B)
    record('in a folder the app has prepared', { rule, first: firstThere, firstHeld, second, fileHolds: holds(authFile(home)), status: await status(home) })

    // Sign in again: the folders are prepared once more, over the file.
    const again = (await secure([root, home])).map((r) => ({ ok: r.ok, detail: r.ok ? r.detail : said(String(r.detail)) }))
    const third = await signIn(home, KEY_A)
    record('prepared again with the file there', { rule: again, third, fileHolds: holds(authFile(home)), status: await status(home) })
  } catch (e) {
    record('in a folder the app has prepared', { error: said(String(e?.message ?? e)) })
  }

  const both = freshHome()
  const together = await Promise.all([signIn(both, KEY_A), signIn(both, KEY_B)])
  let parses = false
  try { JSON.parse(readFileSync(authFile(both), 'utf8')); parses = true } catch { /* stays false */ }
  record('two sign-ins at the same moment', { a: together[0], b: together[1], fileHolds: holds(authFile(both)), parses, status: await status(both) })

  // Codex's own setting that keeps the sign-in in the system's password store (the app never sets it).
  const stored = freshHome()
  writeFileSync(join(stored, 'config.toml'), 'cli_auth_credentials_store = "keyring"\n')
  const kept = await signIn(stored, KEY_A)
  record('kept in the password store, not the file', { signIn: kept, fileThere: existsSync(authFile(stored)), status: await status(stored), signOut: await codex(['logout'], stored) })

  // The default home: CODEX_HOME not set. Only on a machine that had none.
  const own = join(homedir(), '.codex')
  if (existsSync(own)) {
    record('the default home', { skipped: 'this machine has one already' })
  } else {
    try {
      const there = await signIn(null, KEY_A)
      record('the default home (CODEX_HOME not set)', { signIn: there, fileInProfileHome: holds(authFile(own)), status: await status(null), signOut: await codex(['logout'], null) })
    } finally {
      rmSync(own, { recursive: true, force: true })
    }
  }
} finally {
  const out = process.env.CCC_CODEX_CONFORMANCE_OUT
  if (out) {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'codex-sign-in-file.json'), JSON.stringify({ version: process.env.CCC_CODEX_CONFORMANCE_VERSION ?? null, rows }, null, 2))
  }
  try {
    rmSync(scratch, { recursive: true, force: true })
  } catch (e) {
    console.log(`codex-sign-in-file: the scratch folder was not removed (${e.code})`)
  }
}

if (!made) {
  console.error('codex-sign-in-file: a sign-in in an empty folder did not write the file, so nothing above can be read')
  process.exit(1)
}
