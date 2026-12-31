/**
 * Codex's sign-in file, as the real CLI writes it on Windows (FLT43), and the
 * sign-in it keeps in the system's password store, apart per CODEX_HOME folder
 * (WP1.11), on every system.
 *
 * The fault reported: a sign-in ends with "credentials could not be saved
 * locally" until the account is signed out. This signs in with a made-up API
 * key on standard input (no account, no browser, no network) in the states the
 * file and its folder can be in, and records each exit status and text. The
 * key is never printed.
 *
 * The password store: two folders are set to keep their sign-in there (Codex's
 * own setting, which the app never sets), a made-up key each. Each reads back
 * its own, signing one out leaves the other, and at the end neither folder has
 * a sign-in or an entry in the store. The store is asked by name for each
 * folder's entry, so a run that never used it cannot pass, and an answer that
 * is neither "there" nor "not there" ends the check. On Windows the CLI's
 * sign-out leaves each folder's entry in Credential Manager: the check records
 * that (leftBySignOut) and then removes it.
 *
 * GitHub's machines only (the codex-conformance job): it writes to this
 * machine's password store and, on Windows, in one run to the default Codex
 * home. On macOS and Linux only the password store is checked, in a store made
 * for the run:
 *   node tests/live/codex-sign-in-file.live.mjs                  (Windows)
 *   bash scripts/ci/with-password-store.sh node tests/live/codex-sign-in-file.live.mjs
 *
 * From the environment: CCC_CODEX_CONFORMANCE_BIN (the installed codex.cmd, or
 * codex), CCC_CODEX_CONFORMANCE_VERSION, CCC_CODEX_CONFORMANCE_OUT (optional).
 *
 * It fails when the reading cannot be made (on Windows, a sign-in in an empty
 * folder that does not write the file) and when the password store does not
 * keep the two folders apart.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, openSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const bin = process.env.CCC_CODEX_CONFORMANCE_BIN
const WINDOWS = process.platform === 'win32'
if (process.env.CI !== 'true' || !['win32', 'darwin', 'linux'].includes(process.platform) || !bin) {
  console.error('codex-sign-in-file: a CI reading (CI=true, CCC_CODEX_CONFORMANCE_BIN)')
  process.exit(2)
}
// npm puts the package beside codex.cmd on Windows, and under lib/ elsewhere.
const codexJs = join(dirname(bin), ...(WINDOWS ? [] : ['..', 'lib']), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
if (!existsSync(codexJs)) {
  console.error('codex-sign-in-file: the installed CLI has no bin/codex.js in its package')
  process.exit(2)
}

// Made-up values that no service accepts.
const KEY_A = 'sk-ci-made-up-key-a-not-real'
const KEY_B = 'sk-ci-made-up-key-b-not-real'
// The two of the password store differ in their last five characters, which is what Codex shows of a key.
const STORE_KEYS = { one: 'sk-ci-made-up-store-not-real-11111', two: 'sk-ci-made-up-store-not-real-22222' }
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

/** The CLI, as the app runs it: CODEX_HOME names the folder, and no key in the environment.
 *  `read` is given what it printed as it was, which is never recorded. */
function codex(args, home, input = '', read = () => {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OPENAI_|CODEX_)/i.test(k)))
  if (home !== null) env.CODEX_HOME = home
  return new Promise((done) => {
    const child = spawn(process.execPath, [codexJs, ...args], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let text = ''
    child.stdout.on('data', (d) => { text += d })
    child.stderr.on('data', (d) => { text += d })
    const limit = setTimeout(() => child.kill(), 90_000)
    child.on('error', (e) => { clearTimeout(limit); done({ exit: 'not started', said: said(e.message) }) })
    child.on('close', (code) => { clearTimeout(limit); read(text); done({ exit: code ?? 'killed', said: said(text) }) })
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

// The password store. Codex names a folder's entry after a hash of the folder's canonical path (codex-rs at the
// supported tags: tests/wp1/fixtures/codex-keyring-source.json). On Windows the entry is the key of the folder's
// encrypted secrets file, under the service `codex`; elsewhere it is the sign-in itself, under `Codex Auth`.
const SERVICE = WINDOWS ? 'codex' : 'Codex Auth'
function entryName(home) {
  const real = realpathSync.native(home)
  const hash = createHash('sha256').update(WINDOWS ? `\\\\?\\${real}` : real).digest('hex').slice(0, 16)
  return `${WINDOWS ? 'secrets' : 'cli'}|${hash}`
}
const ask = (command, args) => spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
/** A store's tool that gave no answer: never read as "not there". */
const noAnswer = (tool, got) => new Error(`${tool} gave no answer about the store (${got.error?.code ?? got.signal ?? `exit ${got.status}`})`)
/** Credential Manager's entries, by name (Windows). */
function credentialNames() {
  const got = ask(sys32('cmdkey.exe'), ['/list'])
  if (got.status !== 0 || !got.stdout?.trim()) throw noAnswer('cmdkey', got)
  return got.stdout.split(/\r?\n/).map((l) => /^\s*Target:\s*(?:.*?target=)?(.+?)\s*$/.exec(l)?.[1]).filter(Boolean)
}
/** Whether the store holds the entry of this name. Nothing it keeps is read back here or printed. */
function inStore(name) {
  if (WINDOWS) return credentialNames().includes(`${name}.${SERVICE}`)
  if (process.platform === 'darwin') {
    const got = ask('security', ['find-generic-password', '-s', SERVICE, '-a', name])
    // 44: errSecItemNotFound, the one answer that says the entry is not there.
    if (got.status !== 0 && got.status !== 44) throw noAnswer('security', got)
    return got.status === 0
  }
  // Not there: exit 1 with nothing said. A store that cannot be reached is exit 1 too, with its reason on stderr.
  const got = ask('secret-tool', ['lookup', 'service', SERVICE, 'username', name])
  if (got.status !== 0 && !(got.status === 1 && !got.stderr?.trim())) throw noAnswer('secret-tool', got)
  return got.status === 0
}

/** Two folders, a made-up key each, kept in the password store: each reads back
 *  its own, signing one out leaves the other, and nothing is left at the end. */
async function passwordStore() {
  const must = (holds, what) => { if (!holds) faults.push(what) }
  const homes = { one: freshHome(), two: freshHome() }
  for (const home of Object.values(homes)) writeFileSync(join(home, 'config.toml'), 'cli_auth_credentials_store = "keyring"\n')
  const names = { one: entryName(homes.one), two: entryName(homes.two) }
  const stored = () => ({ one: inStore(names.one), two: inStore(names.two) })
  const files = () => ({ one: existsSync(authFile(homes.one)), two: existsSync(authFile(homes.two)) })
  /** Whose key a folder's `login status` shows. */
  const reads = async (home) => {
    let shows = 'neither'
    const got = await codex(['login', 'status'], home, '', (text) => {
      const seen = Object.keys(STORE_KEYS).filter((k) => text.includes(STORE_KEYS[k].slice(-5)))
      if (seen.length) shows = seen.join(' and ')
    })
    return { exit: got.exit, shows }
  }
  const both = async () => ({ one: await reads(homes.one), two: await reads(homes.two), store: stored() })

  try {
    const before = stored()
    must(!before.one && !before.two, 'an entry of these folders was in the store before any sign-in')
    const signIns = { one: await signIn(homes.one, STORE_KEYS.one), two: await signIn(homes.two, STORE_KEYS.two) }
    const kept = await both()
    // On Windows the names of every entry that says codex are recorded beside the two expected ones.
    const seen = WINDOWS ? { namesInStore: credentialNames().filter((n) => /codex/i.test(n)) } : {}
    record('the password store: two folders signed in', { entries: names, signIn: signIns, fileThere: files(), ...kept, ...seen })
    must(signIns.one.exit === 0 && signIns.two.exit === 0, 'a sign-in did not succeed')
    must(names.one !== names.two, 'the two folders have one entry name')
    must(kept.store.one && kept.store.two, `the store does not hold an entry for each folder (service ${SERVICE})`)
    must(!files().one && !files().two, 'a sign-in file was written: the store did not take the sign-in')
    must(kept.one.exit === 0 && kept.one.shows === 'one', `folder one does not read back its own key (${kept.one.shows})`)
    must(kept.two.exit === 0 && kept.two.shows === 'two', `folder two does not read back its own key (${kept.two.shows})`)

    const outOne = await codex(['logout'], homes.one)
    const afterOne = await both()
    record('the password store: folder one signed out', { signOut: outOne, ...afterOne })
    must(outOne.exit === 0, 'signing out of folder one did not succeed')
    must(afterOne.one.exit !== 0 && afterOne.one.shows === 'neither', 'folder one is still signed in after its sign-out')
    must(afterOne.two.exit === 0 && afterOne.two.shows === 'two' && afterOne.store.two, 'signing out of folder one did not leave folder two signed in')

    const outTwo = await codex(['logout'], homes.two)
    const afterTwo = await both()
    record('the password store: folder two signed out', { signOut: outTwo, fileThere: files(), ...afterTwo })
    must(outTwo.exit === 0, 'signing out of folder two did not succeed')
    must(afterTwo.one.exit !== 0 && afterTwo.two.exit !== 0 && afterTwo.one.shows === 'neither' && afterTwo.two.shows === 'neither', 'a folder is still signed in after both sign-outs')
    // Elsewhere the entry is the sign-in itself, so the sign-out must have removed it.
    if (!WINDOWS) must(!afterTwo.store.one && !afterTwo.store.two, 'a sign-out left its entry in the store')
  } finally {
    // Windows: a sign-out empties the folder's secrets file and leaves that file's key in Credential Manager.
    // What is left is recorded, then removed here.
    const left = stored()
    for (const k of Object.keys(names)) {
      if (!left[k]) continue
      if (WINDOWS) ask(sys32('cmdkey.exe'), [`/delete:${names[k]}.${SERVICE}`])
      else await codex(['logout'], homes[k])
    }
    const end = stored()
    record('the password store: at the end', { leftBySignOut: left, afterCleanUp: end, fileThere: files() })
    must(!end.one && !end.two, 'an entry of these folders is still in the store at the end')
    must(!files().one && !files().two, 'a sign-in file is there at the end')
  }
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

/** The sign-in file, in the states it and its folder can be in (Windows). */
async function signInFile() {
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

  await passwordStore()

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
}

let made = false
/** What the password store did that it should not have. */
const faults = []
try {
  console.log('READING', `Codex ${process.env.CCC_CODEX_CONFORMANCE_VERSION ?? '?'}`)
  if (WINDOWS) await signInFile()
  else await passwordStore()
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

if (WINDOWS && !made) {
  console.error('codex-sign-in-file: a sign-in in an empty folder did not write the file, so nothing above can be read')
  process.exit(1)
}
if (faults.length) {
  console.error(`codex-sign-in-file: the password store\n  ${faults.join('\n  ')}`)
  process.exit(1)
}
