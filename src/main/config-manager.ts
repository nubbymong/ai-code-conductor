/**
 * Config Manager — all CONFIG/ file I/O for the main process
 * Stores config in ResourcesDirectory/CONFIG/ so it survives uninstall/reinstall
 * and can live on a network drive for portability.
 */

import { join, parse } from 'path'
import { readFileSync, existsSync, readdirSync, copyFileSync, rmSync, statSync, renameSync } from 'fs'
import { stat as statAsync } from 'fs/promises'
import { getResourcesDirectory } from './ipc/setup-handlers'
import { dropKept, keepText, keptText, type KeptIo } from './config-kept'
import { readTextOffThread } from './config-read-offthread'
import { logInfo, logError, logWarn } from './debug-logger'
import { atomicWriteSecure, mkdirSecure, hardenCredentialDir, hardenCredentialDirForWrite, hardenCredentialDirOffThread, hardenCredentialFile } from './account-profiles'
import { configSaves } from './config-saves'
import { GITHUB_CONFIG_FILE, ACCOUNT_DASHBOARD_FILE, SESSION_ACCOUNTS_FILE, CONFIG_ACCOUNTS_FILE, TAB_LAUNCH_ACCOUNTS_FILE, SETUP_TOKENS_FILE, SECRET_CONFIG_DIR_FILES } from './config-dir-files'
import { unknownAssistantOf } from '../shared/providers/ids'
import { DEFAULT_PROVIDER_ID, readOptions, writeOptions } from '../shared/providers'
import { harnessOptionsParts, earlierOptionFields } from './providers'

// All config file names
const CONFIG_FILES = {
  commands: 'commands.json',
  configs: 'configs.json',
  configGroups: 'config-groups.json',
  configSections: 'config-sections.json',
  settings: 'settings.json',
  magicButtons: 'magic-buttons.json',
  appMeta: 'app-meta.json',
  sessionState: 'session-state.json',
  windowState: 'window-state.json',
  sshCredentials: 'ssh-credentials.json',
  cloudAgents: 'cloud-agents.json',
  accounts: 'accounts.json',
  visionGlobal: 'vision-global.json',
  conductorSecret: 'conductor-secret.json',
  commandSections: 'command-sections.json',
  usageTracking: 'usage-tracking.json',
  usageSnapshots: 'usage-snapshots.json',
  commandBarUi: 'command-bar-ui.json',
  excalidraw: 'excalidraw.json',
  // The browser pane's saved favourites and per-config home pages (item 26).
  browser: 'browser.json',
  // 2.1.3-beta.34 (lane MB): when the Memory page last read each machine
  // (renderer memory-read-times.ts): a machine id and a time, nothing more.
  memoryReads: 'memory-reads.json',
} as const

export type ConfigKey = keyof typeof CONFIG_FILES

/**
 * Config keys whose CONTENT is itself a credential, and which therefore must not
 * be world-readable.
 *
 * `conductorSecret` is the 32-byte token that authenticates every request to the
 * loopback Conductor MCP server. That server's own comment is explicit that
 * loopback is not an authorisation boundary and the secret is the only gate --
 * and it exposes `vision_eval`, arbitrary JS in the embedded browser. A
 * world-readable copy of it is a local privilege escalation.
 *
 * `sshCredentials` is here as defence in depth, NOT because it leaks: its values
 * are encrypted with Electron safeStorage and a cross-user reader learns only
 * which configIds have a stored credential. See credential-store.ts's threat
 * model. Tightening the mode costs nothing and removes it from the argument.
 */
const SECRET_CONFIG_KEYS = new Set<ConfigKey>(['conductorSecret', 'sshCredentials'])
const SECRET_FILE_MODE = 0o600

/**
 * Config keys that main keeps for a feature the app no longer runs, and that
 * the renderer therefore neither reads nor writes.
 *
 * `cloudAgents`: cloud agents is retired in 2.1.3 and replaced in a later version
 * with new features. The saved list is kept byte for byte for it to take over, and
 * nothing in the app reads it: the page shows one line and main answers every
 * request with the retirement words. So `config:loadAll` does not read it (an
 * unreadable copy no longer locks every config write, and its saved output is
 * not sent to a renderer that drops it) and `config:save` refuses it. It stays
 * in CONFIG_FILES, so main can still read it by name and a CONFIG holding only
 * it is not "empty" (no first-run migration runs over it). The folder move
 * (config-dir-follow.ts) copies every .json in CONFIG, this one included, and
 * the daily backup copies it as one of CONFIG_FILES.
 */
const RETIRED_CONFIG_KEYS = new Set<ConfigKey>(['cloudAgents'])

/**
 * The config keys the RENDERER may read and write -- every key except the
 * secret ones and the retired ones (RETIRED_CONFIG_KEYS). The renderer is the
 * less-trusted process (contextIsolation and the sandbox exist so a renderer
 * compromise is not a main-process compromise),
 * and it has no reader for either secret: `conductorSecret` is consumed by
 * install-secret.ts in main, `sshCredentials` only by the legacy migration. So
 * `config:loadAll` hands over these keys only, and `config:save` accepts these
 * keys only; a secret never crosses the IPC boundary in either direction.
 * Main-process code that needs a secret uses readConfig/saveConfig directly.
 */
export const RENDERER_CONFIG_KEYS: readonly ConfigKey[] = (Object.keys(CONFIG_FILES) as ConfigKey[])
  .filter((k) => !SECRET_CONFIG_KEYS.has(k) && !RETIRED_CONFIG_KEYS.has(k))

/** True when `key` is a config key the renderer is allowed to touch. A string
 *  from IPC is untrusted: unregistered keys, the secret keys and the retired
 *  keys are all false. */
export function isRendererConfigKey(key: unknown): key is ConfigKey {
  return typeof key === 'string' && (RENDERER_CONFIG_KEYS as readonly string[]).includes(key)
}

/**
 * Keys the bulk load leaves out: each is read when its feature is first opened
 * (`config:load`). `excalidraw`: the saved drawings, read at a canvas's first
 * open (2.1.3-beta.43).
 */
const LAZY_CONFIG_KEYS: ReadonlySet<ConfigKey> = new Set<ConfigKey>(['excalidraw'])

/** True for a key read on demand. A string from IPC is untrusted: every other value is false. */
export function isLazyConfigKey(key: unknown): key is ConfigKey {
  return typeof key === 'string' && (LAZY_CONFIG_KEYS as ReadonlySet<string>).has(key)
}

function modeFor(key: ConfigKey): number | undefined {
  return SECRET_CONFIG_KEYS.has(key) ? SECRET_FILE_MODE : undefined
}

/** The on-disk file NAMES in CONFIG that hold secrets (the secret keys' files and
 *  github-config.json) -- used to re-harden one after it is copied (the daily
 *  backup, the folder move): copyFileSync preserves the source mode, but a
 *  pre-fix 0644 copy must not survive. */
const SECRET_FILE_NAMES: ReadonlySet<string> = new Set(
  [...[...SECRET_CONFIG_KEYS].map((k) => CONFIG_FILES[k]), ...SECRET_CONFIG_DIR_FILES],
)

/** True for the name of a CONFIG file that holds secrets (conductor-secret.json,
 *  ssh-credentials.json, github-config.json): a copy of one is re-hardened to
 *  owner-only. */
export function isSecretConfigFileName(name: string): boolean {
  return SECRET_FILE_NAMES.has(name)
}

/**
 * The CONFIG folder: `CONFIG` in the resources folder, asked for each time.
 *
 * NOT cached here. The resources folder can change while the
 * app runs: first-run setup chooses it after start-up has already read and
 * written CONFIG. This used to keep the first answer for the life of the
 * process, so that first session's settings, app-meta, onboarding record and
 * lastSeenVersion all went to the default folder, and every later start read
 * the chosen folder's empty CONFIG: the first setup again, no What's New, and
 * the update check back on the stable channel. getResourcesDirectory keeps its
 * own cache and updates it when the folder is set, so asking it each time costs
 * nothing and always names the folder in use. What was written to the old
 * CONFIG before the choice is carried over by config-dir-follow.ts.
 */
export function getConfigDir(): string {
  return join(getResourcesDirectory(), 'CONFIG')
}

export function ensureConfigDir(): void {
  const dir = getConfigDir()
  const existed = existsSync(dir)
  // mkdirSecure, not a bare mkdirSync: CONFIG holds conductor-secret.json, which
  // is the ONLY thing authenticating requests to the loopback MCP server (and so
  // to vision_eval). `mkdir -p` silently accepts a pre-existing junction, so an
  // unprivileged reparse point planted here would redirect every config write --
  // the secret included -- into attacker space, where the file inherits their
  // ACL. Same class as the identity dir, which got this in GHSA-pwfw-2ggq-569x;
  // the config dir never did.
  mkdirSecure(dir)
  // 0700 on POSIX. Re-asserted on EVERY call, not only on create, because
  // existing installs were made at the umask default (0755 observed) and would
  // otherwise stay world-readable forever after an upgrade.
  // On Windows a folder this run has proven owner-only is proved again beside
  // the write from the 8th minute, and past the ten it is the same folder
  // still: the write goes on and the proof is made beside it, so a write no
  // longer WAITS for icacls once the folder has been proven. The program's
  // start is still made on this thread, a few milliseconds (see
  // hardenCredentialDirOffThread). A folder never proven in this run, or
  // another one at the path, is hardened here first, as it always was
  // (hardenCredentialDirForWrite).
  if (!hardenCredentialDirForWrite(dir)) sayConfigNotThisUsersAlone()
  if (!existed) logInfo(`[config-manager] Created CONFIG directory: ${dir}`)
}

let saidConfigNotThisUsersAlone = false
/** CONFIG could not be made readable by this user alone: the line that names the folder, once a run. */
function sayConfigNotThisUsersAlone(): void {
  if (saidConfigNotThisUsersAlone) return
  saidConfigNotThisUsersAlone = true
  logWarn('[config-manager] the CONFIG folder could not be made readable by this user alone')
}

/**
 * At the app's start, once, after the daily snapshot: CONFIG is proved
 * owner-only beside the start, not waited for (the wait for icacls is off the
 * main thread; the start of the program is on it), so the first config write
 * after the window is up finds the folder proven and waits for no icacls
 * (ensureConfigDir, hardenCredentialDirForWrite). A write that comes before the
 * proof ends hardens the folder itself, as it always did; nothing waits and no
 * start step moves. A CONFIG folder that is not there yet (the first run before
 * setup) is left to its first write. The daily snapshot's own folders (CONFIG's
 * _backups and the day's folder) are made and hardened by snapshotConfig itself,
 * once a day, before any window exists. Never throws. Answers when the proof
 * has ended (true when CONFIG was proven), for a caller that has to know; the
 * start does not wait for it.
 */
export function proveConfigDirOffThread(): Promise<boolean> {
  try {
    const dir = getConfigDir()
    // Looked for off the thread too: a stat of a drive that does not answer
    // would hold the start where the proof is meant not to.
    return statAsync(dir).then(async () => {
      const taken = await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      if (!taken) sayConfigNotThisUsersAlone()
      return taken
    }).catch(() => false)
  } catch {
    return Promise.resolve(false) // the first write hardens it itself
  }
}

// ── Daily safety-net backups ──
//
// CONFIG/_backups/YYYY-MM-DD/ keeps a copy of each file the app knows by name
// (DAILY_COPY_FILES), not of every *.json in CONFIG (2.1.3-beta.43). Idempotent
// per day, prunes to BACKUP_RETENTION_DAYS most recent. Run once at
// app startup BEFORE anything writes to CONFIG, so a destructive write on day N
// still leaves day N-1 intact.
//
// Recovery is manual (user copies files back into CONFIG/) but the data is
// always there. Designed to defend against any accidental loss — corrupted
// writes, errant tooling (incl. our own capture script), or manual mishaps.

/** The daily backups' folder inside CONFIG. It exists only in a CONFIG folder
 *  the app has STARTED from (snapshotConfig runs at start, and skips a CONFIG
 *  that is not there yet). That alone does not make it a folder in use: a first
 *  run that was closed at the setup screen and started again backs up what
 *  start-up wrote. config-dir-follow.ts reads it as "in use" only when a day in
 *  it holds APP_META_FILE_NAME. */
export const CONFIG_BACKUP_DIR_NAME = '_backups'
const BACKUP_RETENTION_DAYS = 7

/** app-meta.json. The renderer writes it only once setup has finished and the
 *  settings have loaded (nothing in the main process writes it at start), so a
 *  daily backup that holds it was taken at a start after a finished setup. */
export const APP_META_FILE_NAME: string = CONFIG_FILES.appMeta

/** What the daily copy takes: config-manager's own files, and the others that hold what a person chose or that decide which account a session
 *  runs on (config-dir-files.ts). Left out: only what is fetched or read again, the side copies the app sets aside, and files no code writes any
 *  more. */
const DAILY_COPY_FILES: readonly string[] = [
  ...Object.values(CONFIG_FILES),
  GITHUB_CONFIG_FILE, ACCOUNT_DASHBOARD_FILE, SESSION_ACCOUNTS_FILE, CONFIG_ACCOUNTS_FILE, TAB_LAUNCH_ACCOUNTS_FILE, SETUP_TOKENS_FILE,
]

export function snapshotConfig(): void {
  try {
    const configDir = getConfigDir()
    if (!existsSync(configDir)) return

    const today = new Date().toISOString().slice(0, 10)
    const backupRoot = join(configDir, CONFIG_BACKUP_DIR_NAME)
    const todayDir = join(backupRoot, today)

    // Once-per-day: if today's folder already exists, just prune and return.
    // Skipping the copy keeps startup fast and avoids snapshot-of-snapshot.
    if (existsSync(todayDir)) {
      pruneOldBackups(backupRoot)
      return
    }

    // CONFIG holds conductor-secret.json + ssh-credentials.json, so the backup
    // subtree must be as locked down as CONFIG itself: mkdirSecure refuses a
    // planted junction on the backup path, and 0700 on both the _backups root
    // and the day folder stops another local user from even listing which
    // credentials exist (these dirs were previously created 0755).
    mkdirSecure(todayDir)
    hardenCredentialDir(backupRoot)
    hardenCredentialDir(todayDir)

    let copied = 0
    for (const name of DAILY_COPY_FILES) {
      const src = join(configDir, name)
      try {
        if (!statSync(src, { throwIfNoEntry: false })?.isFile()) continue
        const dest = join(todayDir, name)
        copyFileSync(src, dest)
        // copyFileSync preserves the (now 0600) source mode, but re-assert for a
        // secret file backed up from an older 0644 build before this shipped.
        if (SECRET_FILE_NAMES.has(name)) hardenCredentialFile(dest)
        copied++
      } catch (err) {
        logError(`[config-manager] Failed to back up ${name}: ${err}`)
      }
    }

    logInfo(`[config-manager] Daily backup created: ${todayDir} (${copied} files)`)
    pruneOldBackups(backupRoot)
  } catch (err) {
    // Never let a backup failure block app startup
    logError(`[config-manager] snapshotConfig failed (non-fatal): ${err}`)
  }
}

function pruneOldBackups(backupRoot: string): void {
  try {
    if (!existsSync(backupRoot)) return
    const dailies = readdirSync(backupRoot)
      .filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n))
      .sort()
    const toRemove = dailies.length - BACKUP_RETENTION_DAYS
    if (toRemove <= 0) return
    for (let i = 0; i < toRemove; i++) {
      const dir = join(backupRoot, dailies[i])
      try {
        rmSync(dir, { recursive: true, force: true })
        logInfo(`[config-manager] Pruned old backup: ${dir}`)
      } catch (err) {
        logError(`[config-manager] Failed to prune ${dir}: ${err}`)
      }
    }
  } catch (err) {
    logError(`[config-manager] pruneOldBackups failed: ${err}`)
  }
}

/**
 * The config keys the main process answers from memory (config-kept.ts), because
 * timers read them: settings.json was read about 1,300 times an hour, and on 17
 * Dec 2026 a drive that did not answer held the main thread 11.5 s in one of those
 * reads (FRZ39). A key is added here only when readConfig's rules suit it as they
 * are: the app's own writes all go through writeConfig, and a read that is behind a
 * change made outside the app (until something reads again after a check has run:
 * config-kept.ts (d) says how far behind, and that there is no bound when nothing
 * reads) is fine.
 *
 * 'configs' (FRZ40 pull request 2, about 51 reads an hour): configs.json has ONE writer,
 * writeConfig (the renderer saves it through config:save, the migrations through writeConfig;
 * tests/unit/main/kept-stores.test.ts checks that no other file of src/main names it as a
 * string), and the save guard that compares the new list with the saved one reads it with
 * `fresh` (ipc/config-handlers.ts).
 */
const KEPT_CONFIG_KEYS: ReadonlySet<ConfigKey> = new Set<ConfigKey>(['settings', 'configs'])

/**
 * What the check of a kept file asks of the file system: asynchronous calls only,
 * and the read on a worker thread, never fs.promises.readFile. That call leaves
 * the main thread's own handle on the file open between loop turns, and a save
 * (a synchronous stage-then-rename that waits for the rename) landing then cannot
 * replace the file on Windows: EPERM on every retry, the save lost.
 */
const keptIo: KeptIo = {
  stat: (filePath) => statAsync(filePath),
  readFile: (filePath) => readTextOffThread(filePath),
  volumeThere: (filePath) => statAsync(parse(filePath).root).then(() => true, () => false),
  note: (message, level) => (level === 'warn' ? logWarn : logInfo)(`[config-manager] ${message}`),
}

/**
 * Read a single config file. Returns parsed JSON or null if not found/invalid.
 *
 * A key in KEPT_CONFIG_KEYS is answered from the text kept after its last good
 * read or write, with no file call (config-kept.ts has the rules): only the first
 * read of a run, a read for another resources folder's file, and a read that asks
 * `fresh` go to the file. A caller that must see the file itself (a read-modify-
 * write that would otherwise write back a copy a few seconds old) passes
 * `fresh`; one that needs to know WHY a read gave nothing uses readConfigChecked.
 * What a caller gets is a fresh parse each time, so changing it changes nothing kept.
 */
export function readConfig<T = unknown>(key: ConfigKey, opts: { fresh?: boolean } = {}): T | null {
  // Fail closed on an unregistered key. join(dir, undefined) would otherwise
  // throw OUTSIDE the try below, propagating as an uncaught error rather than
  // the documented null. (This is the class of bug that silently broke the
  // 'excalidraw' key when it was missing from CONFIG_FILES.)
  const fileName = CONFIG_FILES[key]
  if (!fileName) {
    logError(`[config-manager] Refusing to read unknown config key: ${String(key)}`)
    return null
  }
  const filePath = join(getConfigDir(), fileName)
  // A save waiting for the file thread is the newest text there is (writeConfigOffThread).
  const waiting = configSaves.answer(filePath)
  if (waiting !== null) {
    try { return JSON.parse(waiting) as T } catch { /* what was asked to be saved always parses; read the file */ }
  }
  const inMemory = KEPT_CONFIG_KEYS.has(key)
  if (inMemory && !opts.fresh) {
    const text = keptText(key, filePath, keptIo)
    if (text !== null) {
      try {
        return JSON.parse(text) as T
      } catch {
        // Only text that parsed is ever kept; reaching here means that was not so
        // for this one. Read the file as a first read does.
        dropKept(key)
      }
    }
  }
  try {
    if (!existsSync(filePath)) {
      if (inMemory) dropKept(key) // a `fresh` read that finds it gone: not kept as good
      return null
    }
    const data = readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(data) as T
    if (inMemory) keepText(key, filePath, data, keptIo)
    return parsed
  } catch (err) {
    logError(`[config-manager] Failed to read ${key}: ${err}`)
    return null
  }
}

/**
 * Why a config read returned what it did.
 *
 * `readConfig` collapses all four of these into `null`, which is the shape the
 * main-side persisters were built on and the reason they could overwrite a file
 * they had failed to read (#371). See `persist-latch.ts` for the pattern that
 * consumes this.
 */
export type ConfigReadOutcome = 'ok' | 'absent' | 'unparseable' | 'failed'

export interface CheckedRead<T> {
  value: T | null
  outcome: ConfigReadOutcome
}

/**
 * Read a config file and say WHY, distinguishing the three ways to get nothing.
 *
 * `quarantineUnparseable` (default true) moves a file whose CONTENT does not
 * parse aside to `<name>.corrupt-<ts>` rather than leaving it to be silently
 * overwritten by the next save. It is off for the renderer's bulk load, which
 * latches on unparseable instead of quarantining — that path is a separate
 * contract (#353) and is deliberately left exactly as it was.
 *
 * An unregistered key is `failed`, not `absent`: `writeConfig` already refuses
 * one, so answering "absent" would invite a caller to build an empty store for
 * a key it can never persist.
 *
 * `kept` (FRZ40, 2.1.3-beta.40): a caller that needs the value and the outcome
 * but not a look at the file itself asks for the kept text, as readConfig does:
 * no file call, outcome 'ok', a fresh parse each time. Only a key in
 * KEPT_CONFIG_KEYS has one; with nothing kept it reads the file as it always did
 * and keeps a good read. A caller that must SEE the file (persist-latch's
 * recovery read, the renderer's bulk load) does not pass it.
 */
/**
 * Is the volume the config store lives on actually there?
 *
 * Deliberately the ROOT (`F:\`, `\\server\share\`, `/`) and not the CONFIG
 * directory: a fresh install legitimately has no CONFIG directory yet, and
 * treating that as a failure would latch writes off before the first save.
 */
function configRootReachable(): boolean {
  try {
    const root = parse(getConfigDir()).root
    if (!root) return true // relative/unknown shape — do not invent a failure
    return existsSync(root)
  } catch {
    return true // cannot tell: fall back to the plain ENOENT reading
  }
}

export function readConfigChecked<T = unknown>(
  key: ConfigKey,
  opts: { quarantineUnparseable?: boolean; kept?: boolean } = {},
): CheckedRead<T> {
  const quarantine = opts.quarantineUnparseable !== false
  const fileName = CONFIG_FILES[key]
  if (!fileName) {
    // Not 'absent': `writeConfig` refuses an unregistered key too, so telling a
    // caller "there is no file" would invite it to build an empty store for a
    // key it can never persist. Named distinctly in the log — a typo'd key is a
    // programming error, not an unreadable disk.
    logError(`[config-manager] Refusing to read UNREGISTERED config key: ${String(key)} (not in CONFIG_FILES — this is a bug, not a disk failure)`)
    return { value: null, outcome: 'failed' }
  }
  const filePath = join(getConfigDir(), fileName)
  // A save waiting for the file thread is the newest text there is (writeConfigOffThread).
  const waiting = configSaves.answer(filePath)
  if (waiting !== null) {
    try { return { value: JSON.parse(waiting) as T, outcome: 'ok' } } catch { /* what was asked to be saved always parses; read the file */ }
  }
  // FRZ40: a caller that only needs the value, and not a look at the file itself, asks for
  // the kept text ({ kept: true }): answered with no file call, outcome 'ok', a fresh parse
  // (config-kept.ts rule f). Only a key in KEPT_CONFIG_KEYS has one; anything else reads the
  // file as before. With nothing kept (a first read, another folder, a file found gone) it
  // reads the file as it always did, and a good read is kept below.
  const fromMemory = opts.kept === true && KEPT_CONFIG_KEYS.has(key)
  if (fromMemory) {
    const text = keptText(key, filePath, keptIo)
    if (text !== null) {
      try {
        return { value: JSON.parse(text) as T, outcome: 'ok' }
      } catch {
        // Only text that parsed is ever kept; reaching here means that was not so for this
        // one. Read the file as a first read does.
        dropKept(key)
      }
    }
  }
  let data: string
  try {
    // `existsSync` answers false for ANY stat error, not just ENOENT — a denied
    // parent, an unmounted resources directory, a share that blinked. Reading
    // that as "absent" is the exact collapse this function exists to undo, and
    // it is the case `loadAllConfig` already handles on the renderer side by
    // latching every key. So: open-and-read, and let only ENOENT mean absent.
    data = readFileSync(filePath, 'utf-8')
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') {
      // ENOENT is NOT proof of absence on Windows: a mapped network drive that
      // has not reconnected, or a removable drive not yet attached at logon,
      // answers ENOENT for every path on it. The resources directory can live
      // on either (it is user-selected), so a whole unavailable config store
      // would read as "fresh install", latch nothing, and the first save would
      // clobber it once the drive came back (#371, ADR-009 pass).
      //
      // So ask whether the ROOT is there. Root missing → the store is
      // unreachable → failed. Root present but the file is not → genuinely
      // absent, which is what a real fresh install looks like.
      if (!configRootReachable()) {
        logError(`[config-manager] ${key} read ENOENT and the resources root is unreachable — treating as a READ FAILURE, not a fresh install`)
        return { value: null, outcome: 'failed' }
      }
      return { value: null, outcome: 'absent' }
    }
    // The file is (probably) there and could not be read: EBUSY, EACCES,
    // EPERM, EIO, ENOTDIR, a junction refusal. This is the case the latch
    // exists for.
    logError(`[config-manager] Failed to read ${key} (read failure, NOT an absence; code=${code ?? 'none'}): ${err}`)
    return { value: null, outcome: 'failed' }
  }
  try {
    const value = JSON.parse(data) as T
    if (fromMemory) keepText(key, filePath, data, keptIo)
    return { value, outcome: 'ok' }
  } catch (parseErr) {
    // Log unconditionally: the renderer bulk-load path passes
    // `quarantineUnparseable: false`, and it is the path that latches every
    // renderer write (GHSA-m8p2). Losing its only diagnostic to an `if` was the
    // wrong direction. Quarantine conditionally; say why always.
    logError(`[config-manager] ${key} did not parse: ${(parseErr as Error)?.message ?? parseErr}`)
    if (!quarantine) return { value: null, outcome: 'unparseable' }
    // Unreadable CONTENT, not an unreadable FILE: keep it for forensics, start
    // clean. "Nothing is left to protect" is only true once the move has
    // actually happened…
    const aside = `${filePath}.corrupt-${Date.now()}`
    try {
      renameSync(filePath, aside)
    } catch (renameErr) {
      // …and when it has not, the premise is false: the unparseable file is
      // still sitting there, possibly hand-recoverable, and allowing writes
      // would let the next save overwrite it. Latch instead.
      logError(`[config-manager] ${key} did not parse AND could not be moved aside (${(renameErr as Error)?.message ?? renameErr}); refusing writes rather than letting the next save overwrite it`)
      return { value: null, outcome: 'failed' }
    }
    // The file is gone from its place: what was kept of it is no longer the file's.
    dropKept(key)
    logInfo(`[config-manager] ${key} moved aside to ${aside}; starting clean`)
    return { value: null, outcome: 'unparseable' }
  }
}

/**
 * Write a config file atomically via the shared helper (#233) — staging,
 * exclusive create, the rename retry and cleanup all live in atomic-write.ts.
 *
 * Losing the Windows rename race used to return false here, silently dropping a
 * config save because a scanner held the file for a few milliseconds.
 *
 * The previous copyFileSync-when-target-exists branch truncated the destination
 * in place (same bug fixed in session-state.ts, P7.7.16).
 */
export function writeConfig(key: ConfigKey, data: unknown): boolean {
  // Fail closed on an unregistered key. The CONFIG_FILES[key] lookup ran
  // OUTSIDE the try below, so an unknown key made join(dir, undefined) throw
  // uncaught -- it surfaced to the renderer as an IPC rejection (config-saver
  // -> "Save failed") with nothing in app.log. This is exactly how the missing
  // 'excalidraw' entry stayed invisible. Guard + log so it can never be silent.
  const fileName = CONFIG_FILES[key]
  if (!fileName) {
    logError(`[config-manager] Refusing to write unknown config key: ${String(key)}`)
    return false
  }
  const filePath = join(getConfigDir(), fileName)
  return writeConfigText(key, filePath, () => JSON.stringify(data, null, 2))
}

/** The write behind writeConfig, for a text already made or made here (the stringify is inside the
 *  try, as it always was: a value that does not stringify answers false). Also the "today's path" of
 *  writeConfigOffThread. */
function writeConfigText(key: ConfigKey, filePath: string, makeText: () => string | undefined): boolean {
  try {
    // ensureConfigDir() is INSIDE the try on purpose: mkdirSecure throws when
    // CONFIG is a planted reparse point (correct -- we must never write the
    // secret into it), but writeConfig has ALWAYS returned false on failure and
    // its callers (config-saver; the cloud-agent/team persisters that run from
    // callbacks with no try/catch of their own) depend on that. Letting the
    // throw escape bricked a legit symlinked-CONFIG layout and could crash the
    // main process via the global rethrow.
    ensureConfigDir()
    // atomicWriteSecure, not a hand-rolled tmp+rename: exclusive create means a
    // link planted at the staging path is refused, AND -- the part that matters
    // here -- the mode is honoured, because open(2) applies a mode only on
    // creation. A plain writeFileSync into an existing inode silently keeps that
    // inode's permissions. Post-#233 this is a thin alias over the shared
    // atomicWriteFileSync, so it carries the wx/random-staging properties too.
    const text = makeText()
    atomicWriteSecure(filePath, text as string, modeFor(key))
    // Settings from memory (b): the text just written replaces what is kept, here
    // and now, and only because the write above did not throw. A save followed at
    // once by a read (the watchdog's applySettings after the Settings page saves)
    // sees the new value, not the one before it.
    if (KEPT_CONFIG_KEYS.has(key) && typeof text === 'string') keepText(key, filePath, text, keptIo)
    // Re-assert for the case the file already existed at 0644 from an older
    // build; the rename above replaces the inode, so this is belt and braces.
    if (SECRET_CONFIG_KEYS.has(key)) hardenCredentialFile(filePath)
    return true
  } catch (err) {
    // Unchanged contract: log and return false. What changed is that a transient
    // Windows rename failure is now retried instead of silently dropping the
    // save (#233), and the staging file can no longer be a planted link.
    logError(`[config-manager] Failed to write ${key}: ${err}`)
    return false
  }
}

/**
 * writeConfig, with the save made on the file thread (FRZ40, 2.1.3-beta.40): for a file a TIMER
 * writes, so the stage, the flush and the rename (and the check of the folder) do not wait for the
 * drive on the main thread. offthread-save.ts says how: the newest text wins, one at a time, a
 * read of the key answers the text meanwhile, a quit writes what waits, a folder that is not the
 * one proved refuses the save and the next one takes today's path once, and the first save of the
 * run (a folder not yet proved) is today's path itself.
 *
 * True when the text was written or handed to the thread; false for an unregistered key, a value
 * that does not stringify, or a write on this thread that failed (as writeConfig answers).
 */
export function writeConfigOffThread(key: ConfigKey, data: unknown): boolean {
  const fileName = CONFIG_FILES[key]
  if (!fileName) {
    logError(`[config-manager] Refusing to write unknown config key: ${String(key)}`)
    return false
  }
  if (SECRET_CONFIG_KEYS.has(key)) return writeConfig(key, data) // a secret is never staged on another thread
  const filePath = join(getConfigDir(), fileName)
  let text: string | undefined
  try { text = JSON.stringify(data, null, 2) } catch (err) {
    logError(`[config-manager] Failed to write ${key}: ${err}`)
    return false
  }
  if (typeof text !== 'string') return writeConfig(key, data)
  return configSaves.save({
    file: filePath,
    text,
    mode: modeFor(key) ?? 0o600,
    now: () => writeConfigText(key, filePath, () => text),
  })
}

/**
 * Check if CONFIG/ directory has any config files (for migration detection).
 */
/**
 * Does CONFIG/ hold any known config file? `false` means genuinely empty (a
 * fresh install, migrate from localStorage); `'unknown'` means the directory is
 * there but could NOT be listed (EPERM/EACCES on the dir, a share that refuses
 * enumeration). The two must stay distinct: an unlistable directory used to
 * read as "empty", which told the renderer needsMigration and had it rewrite
 * commands/configs/settings from the v1 localStorage snapshot over files that
 * were readable by name all along.
 */
export function configHasData(): boolean | 'unknown' {
  const dir = getConfigDir()
  if (!existsSync(dir)) return false
  try {
    const files = readdirSync(dir)
    // Check if any of the known config files exist
    return files.some(f => Object.values(CONFIG_FILES).includes(f as any))
  } catch (err) {
    logError(`[config-manager] could not list ${dir}: ${(err as Error)?.message ?? err}`)
    return 'unknown'
  }
}

/**
 * Load all config files in one shot. Returns object keyed by config key.
 * Also returns needsMigration flag if CONFIG/ is empty.
 */
/**
 * What the renderer gets from `config:loadAll`.
 *
 * `readFailed` and `failedKeys` are the READ-failure signal, made explicit.
 * Until they existed the renderer inferred "the read failed" only from the
 * invoke REJECTING, and two real failures never reject: a CONFIG dir that is
 * unreachable at boot (network drive not mounted, USB gone) resolved as
 * "empty, needs migration"; and a single file that cannot be opened or does
 * not parse came back as null, indistinguishable from "never written". Both
 * then let the boot migrations and the stores write defaults over files that
 * were fine (ADR-009 pass, beta.16 -- pre-existing in every shipped build).
 * A file that does not EXIST is absent, not failed; only those two are
 * honest "start fresh" cases.
 */
export interface LoadAllResult {
  data: Record<string, unknown>
  needsMigration: boolean
  /** The CONFIG directory itself could not be reached or created. Nothing was read. */
  readFailed: boolean
  /** Keys whose file EXISTS but could not be read or parsed. Their `data[key]` is null. */
  failedKeys: ConfigKey[]
}

/**
 * Like readConfig, but says WHY it returned null.
 *
 * The renderer's bulk load has its own contract (#353): a file that EXISTS and
 * cannot be read OR parsed latches renderer writes off, and nothing is moved
 * aside — an unparseable renderer config is recoverable by hand and the latch
 * is what stops defaults being written over it. So unparseable maps to
 * `failed: true` here, and quarantine is off. An unregistered key stays
 * `failed: false` (it is not one of RENDERER_CONFIG_KEYS anyway).
 */
function readConfigDetailed(key: ConfigKey): { value: unknown; failed: boolean } {
  if (!CONFIG_FILES[key]) return { value: null, failed: false }
  const read = readConfigChecked<unknown>(key, { quarantineUnparseable: false })
  return { value: read.value, failed: read.outcome === 'failed' || read.outcome === 'unparseable' }
}

/** One key read on demand, with the same say as the bulk load on a file that
 *  could not be read. A CONFIG that cannot be reached is a failed read too. */
export function loadLazyConfig(key: ConfigKey): { value: unknown; failed: boolean } {
  try {
    ensureConfigDir()
  } catch (err) {
    logError(`[config-manager] ensureConfigDir failed reading ${key} (${err})`)
    return { value: null, failed: true }
  }
  return readConfigDetailed(key)
}

export function loadAllConfig(): LoadAllResult {
  try {
    ensureConfigDir()
  } catch (err) {
    // CONFIG cannot be reached or created -- a planted reparse point (mkdirSecure
    // refuses it), or just a resources dir that is not there this launch. Fail
    // closed: hydrate empty rather than throwing (the renderer surfaces an
    // uncaught throw as a hard load failure) and rather than reading THROUGH a
    // junction (which would ingest attacker-controlled config). This is NOT a
    // fresh install (needsMigration stays false) and it IS a read failure, so
    // the renderer latches writes off instead of migrating defaults over the
    // files it will find once the dir is back.
    logError(`[config-manager] ensureConfigDir failed during loadAll (${err}); hydrating empty with writes latched`)
    return { data: {}, needsMigration: false, readFailed: true, failedKeys: [...RENDERER_CONFIG_KEYS] }
  }
  const hasData = configHasData()

  // Renderer keys only: this object goes straight over `config:loadAll`, and
  // the secret configs (see RENDERER_CONFIG_KEYS) must never ride along.
  const data: Record<string, unknown> = {}
  const failedKeys: ConfigKey[] = []
  for (const key of RENDERER_CONFIG_KEYS) {
    if (LAZY_CONFIG_KEYS.has(key)) continue
    const r = readConfigDetailed(key)
    data[key] = r.value
    if (r.failed) failedKeys.push(key)
  }

  // Both migrations below are BEST EFFORT, and the try is the point: whatever
  // they throw, `data` is already read and is strictly better than nothing.
  // Letting a throw escape rejects the `config:loadAll` invoke, and the
  // renderer's boot catch answers a rejection by hydrating from `{}` -- which
  // writes an empty commands.json and a full set of default settings over the
  // user's own. So a migration bug here does not just skip a migration, it
  // deletes configuration. Failing to migrate is recoverable; that is not.
  const bestEffort = (what: string, fn: () => void) => {
    try { fn() } catch (err) {
      logWarn(`[config-manager] ${what} failed; continuing with the config as read: ${(err as Error)?.message ?? err}`)
    }
  }

  // v1.4: strip removed legacy SSH fields. shellOnly stays (it's a
  // user-meaningful "no claude" toggle for both local + ssh); the
  // others were redundant once manual flow + idle fallback became the
  // only flow.
  bestEffort('legacy SSH field strip', () => stripLegacySshFields(data))

  // v1.5: back-fill provider field + claudeOptions on TerminalConfig[].
  // Strips top-level Claude fields; persists back to disk only if something actually changed.
  bestEffort('provider-shape migration', () => migrateConfigsToProviderShape(data))

  // An unlistable directory is a READ FAILURE (writes latch; never a
  // migration), not an empty one -- see configHasData.
  const unlistable = hasData === 'unknown'
  logInfo(`[config-manager] Loaded all config from ${getConfigDir()}, needsMigration=${hasData === false}${unlistable ? ', dirUnlistable' : ''}${failedKeys.length ? `, failedKeys=${failedKeys.join(',')}` : ''}`)
  return { data, needsMigration: hasData === false, readFailed: unlistable, failedKeys }
}

/**
 * Migrate a single TerminalConfig from the legacy flat shape to the
 * provider-namespaced shape. Pure function -- no side effects.
 *
 * - Sets the default provider if missing.
 * - Copies the fields an earlier version saved beside the others into the
 *   options of the record's own provider (its package says which), if not
 *   already there.
 * - Strips those fields from the top level.
 * - Idempotent: running on a new-shape entry returns an equal-by-value object.
 */
export function migrateConfigToProviderShape(cfg: any): any {
  const out = { ...cfg }
  // An assistant this version does not have: its entry is left as it was read.
  if (unknownAssistantOf(out.provider)) return out
  if (!out.provider) out.provider = DEFAULT_PROVIDER_ID
  for (const [id, part] of harnessOptionsParts()) {
    if (out.provider !== id || !part.earlierFields) continue
    const options: Record<string, unknown> = { ...(readOptions<object>(out, id, part.field) ?? {}) }
    for (const field of part.earlierFields) {
      if (out[field] !== undefined && options[field] === undefined) {
        options[field] = out[field]
      }
    }
    Object.assign(out, writeOptions(out, id, part.field, options))
  }
  // P7.7.19: strip the earlier fields regardless of provider so a config of
  // another provider with stale ones converges. On a config of the provider
  // they belong to they have been copied into its options above; on any other
  // they are orphan cruft. Either way, removing them now ensures
  // migrateConfigsToProviderShape's dirty flag stops firing on subsequent
  // boots; otherwise configs.json would be rewritten with the same shape every
  // boot even though no work needed doing.
  for (const field of earlierOptionFields()) {
    delete out[field]
  }
  return out
}

/**
 * Run migrateConfigToProviderShape over every entry in data.configs[].
 * Persists back to disk only when something actually changed. Idempotent.
 */
function migrateConfigsToProviderShape(data: Record<string, unknown>): void {
  const configs = data.configs as Array<Record<string, unknown>> | null
  if (!Array.isArray(configs)) return
  let dirty = false
  const migrated: any[] = []
  for (const c of configs) {
    // A non-object entry -- a `null` left by a half-written file, or a stray
    // primitive -- is passed through untouched. Dereferencing it threw
    // `Cannot read properties of null`, which escaped `config:loadAll` and put
    // the RENDERER into its boot catch, where it hydrated from `{}` and wrote
    // defaults over the user's commands and settings: one bad element cost the
    // whole config. Spreading a primitive is no better -- `{ ...'abc' }` is
    // `{0:'a',1:'b',2:'c'}` and this function PERSISTS, so it would have
    // written that back as if it were a config. Leave what we cannot read.
    if (!c || typeof c !== 'object') { migrated.push(c); continue }
    const out = migrateConfigToProviderShape(c)
    // Dirty if provider was absent OR any legacy top-level field was present
    if (!unknownAssistantOf(c.provider) && (!c.provider || earlierOptionFields().some(f => f in c))) dirty = true
    migrated.push(out)
  }
  if (dirty) {
    // P7.7.18: check writeConfig return before mutating in-memory data and
    // before logging success. If the disk write fails, leave data.configs
    // untouched so the next save attempt has a clean retry surface (and the
    // in-memory state stays consistent with what callers see on disk).
    const wrote = writeConfig('configs', migrated)
    if (wrote) {
      data.configs = migrated
      logInfo('[config-manager] Migrated configs.json to provider shape')
    } else {
      logWarn('[config-manager] Provider-shape migration computed but disk write failed; leaving in-memory data unchanged for retry on next save')
    }
  }
}

/**
 * Silent migration: strips `startClaudeAfter` and `connectionFlow` from
 * any persisted SSH config. Rewrites the file only if a strip happened
 * so unchanged installs stay byte-identical. Idempotent.
 */
function stripLegacySshFields(data: Record<string, unknown>): void {
  const cleaned: ConfigKey[] = []

  const cleanSshConfig = (sshConfig: Record<string, unknown> | null | undefined): boolean => {
    if (!sshConfig || typeof sshConfig !== 'object') return false
    let dirty = false
    if ('startClaudeAfter' in sshConfig) { delete sshConfig.startClaudeAfter; dirty = true }
    if ('connectionFlow' in sshConfig) { delete sshConfig.connectionFlow; dirty = true }
    return dirty
  }

  // configs.json: TerminalConfig[] with optional sshConfig per entry
  const configs = data.configs as Array<Record<string, unknown>> | null
  if (Array.isArray(configs)) {
    let dirty = false
    for (const c of configs) {
      // Same reason as migrateConfigsToProviderShape: `null.sshConfig` threw
      // out of config:loadAll and cost the user their commands and settings.
      if (!c || typeof c !== 'object' || unknownAssistantOf(c.provider)) continue
      if (cleanSshConfig(c.sshConfig as Record<string, unknown> | undefined)) dirty = true
    }
    if (dirty) { writeConfig('configs', configs); cleaned.push('configs') }
  }

  // session-state.json: { sessions: SavedSession[], ... }
  const sessionState = data.sessionState as { sessions?: Array<Record<string, unknown>> } | null
  if (sessionState && Array.isArray(sessionState.sessions)) {
    let dirty = false
    for (const s of sessionState.sessions) {
      if (!s || typeof s !== 'object' || unknownAssistantOf(s.provider)) continue
      if (cleanSshConfig(s.sshConfig as Record<string, unknown> | undefined)) dirty = true
    }
    if (dirty) { writeConfig('sessionState', sessionState); cleaned.push('sessionState') }
  }

  if (cleaned.length > 0) {
    logInfo(`[config-manager] Stripped legacy SSH fields (startClaudeAfter, connectionFlow) from: ${cleaned.join(', ')}`)
  }
}

/**
 * Save a specific config key.
 */
export function saveConfig(key: ConfigKey, value: unknown): boolean {
  return writeConfig(key, value)
}

/**
 * Migrate data from localStorage (sent by renderer) into CONFIG/ files.
 * Also migrates old userData files (session-state, window-state, ssh-credentials).
 */
export function migrateFromLocalStorage(localStorageData: Record<string, unknown>): boolean {
  try {
    ensureConfigDir()

    // Map localStorage keys to config file keys
    const keyMap: Record<string, ConfigKey> = {
      'claude-multi-commands': 'commands',
      'claude-multi-configs': 'configs',
      'claude-multi-config-groups': 'configGroups',
      'claude-multi-config-sections': 'configSections',
      'claude-multi-settings': 'settings',
      'claude-multi-magic-buttons': 'magicButtons',
    }

    for (const [lsKey, configKey] of Object.entries(keyMap)) {
      const raw = localStorageData[lsKey]
      if (raw != null) {
        // localStorage data comes as strings, parse them
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
        writeConfig(configKey, parsed)
        logInfo(`[config-manager] Migrated ${lsKey} → ${configKey}`)
      }
    }

    // Build appMeta from localStorage flags
    const appMeta: Record<string, unknown> = {}
    if (localStorageData['claude-conductor-setup-version']) {
      appMeta.setupVersion = localStorageData['claude-conductor-setup-version']
    }
    if (localStorageData['claude-conductor-last-seen-version']) {
      appMeta.lastSeenVersion = localStorageData['claude-conductor-last-seen-version']
    }
    if (localStorageData['claude-multi-commands-seeded-v2']) {
      appMeta.commandsSeeded = true
    }
    if (localStorageData['claude-multi-color-migration-v2']) {
      appMeta.colorMigrated = true
    }
    if (Object.keys(appMeta).length > 0) {
      writeConfig('appMeta', appMeta)
      logInfo(`[config-manager] Migrated app-meta flags`)
    }

    // Migrate old userData files if they exist
    migrateUserDataFiles()

    logInfo(`[config-manager] Migration complete`)
    return true
  } catch (err) {
    logError(`[config-manager] Migration failed: ${err}`)
    return false
  }
}

/**
 * Copy old userData files (session-state, window-state, ssh-credentials)
 * to CONFIG/ if they exist in the old location but not in CONFIG/.
 */
function migrateUserDataFiles(): void {
  // Import app lazily to avoid circular deps at module load
  const { app } = require('electron')
  const userData = app.getPath('userData')

  const filesToMigrate: Array<{ oldName: string; configKey: ConfigKey }> = [
    { oldName: 'session-state.json', configKey: 'sessionState' },
    { oldName: 'window-state.json', configKey: 'windowState' },
    { oldName: 'ssh-credentials.json', configKey: 'sshCredentials' },
  ]

  for (const { oldName, configKey } of filesToMigrate) {
    const oldPath = join(userData, oldName)
    const newPath = join(getConfigDir(), CONFIG_FILES[configKey])

    if (existsSync(oldPath) && !existsSync(newPath)) {
      try {
        const content = readFileSync(oldPath, 'utf-8')
        const parsed = JSON.parse(content)
        writeConfig(configKey, parsed)
        logInfo(`[config-manager] Migrated ${oldName} from userData to CONFIG/`)
      } catch (err) {
        logError(`[config-manager] Failed to migrate ${oldName}: ${err}`)
      }
    }
  }
}
