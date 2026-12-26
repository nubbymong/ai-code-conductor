// A CLI the check did not find, though its publisher's installer put it in
// its own folder: what to tell the user, and on Windows the one PATH change
// the app may make for them (the PATH finding of the first-run test,
// 2026-10-10; ADR-024).
//
// Anthropic's native Claude Code installer copies claude.exe to
// %USERPROFILE%\.local\bin on Windows (~/.local/bin/claude elsewhere) and
// never adds that folder to PATH; it only prints how to. On a computer where
// the folder is not on PATH yet, the check that follows the install finds
// nothing, and a restart of the app cannot change that. OpenAI's Codex
// installer adds its own folder to the user PATH on Windows (the refresh in
// windows-path-refresh.ts then finds it), but on Linux it writes the PATH line
// to a shell file a login shell does not read, so ~/.local/bin/codex can be
// missed there too. And `npm install -g @openai/codex` on Windows puts
// codex.cmd in npm's own default folder, %APPDATA%\npm, which the Node.js
// installer adds to the PATH of the account that ran it only: on another
// account the check finds nothing either.
//
// So when a check finds nothing, main looks in the publisher's fixed folder,
// computed here from the user's home folder and nothing else; npm's folder
// from %APPDATA% in this process's environment and nothing else, as npm
// builds its own default (no program is started to ask npm, and a custom npm
// prefix is not guessed):
//   - Windows, the file there (a regular file: never a link, by lstat) and its
//     folder on neither the system nor the user PATH in the registry: the
//     surface says so and offers "Add it to PATH for me" (`add-to-path`).
//   - Windows, the tool in a folder the registry's PATH names (that folder,
//     or another one) though this process could not take it in (a folder
//     the PATH refresh before the check skipped, say): a restart of the app
//     is what helps (`restart`).
//   - Windows, the tool not found, and a REG_EXPAND_SZ entry of the
//     registry's PATH still naming a %VARIABLE% after it is expanded against
//     this process's environment (one defined after the app started, such as
//     %NVM_SYMLINK%): the folder it names cannot be looked in until the app
//     starts again, so a restart may help (`restart`, marked `unresolved`,
//     since the tool was not seen: the surfaces show it as a note beside
//     their own "not found", never in its place). Counted only when this
//     process's PATH does not hold that entry as it stands: an entry it
//     holds with the %NAME% still in it was unexpanded when the app started
//     too (a %JAVA_HOME%\bin left behind by an uninstaller), so a restart
//     would change nothing and is never advised for it. Expanded against
//     this process's environment only, never the registry's Environment
//     values, and from the same one registry read. These two are the only
//     cases where a restart is said.
//   - macOS and Linux, the file there: the surface names the shell file the
//     login shell reads and a command to run once that appends the PATH line
//     to it, to copy (`shell-profile`). The app never edits a shell file.
//
// The PATH change (addToolFolderToPath) appends exactly that one folder,
// computed here, to HKCU\Environment Path through windows-registry-path.ts:
// never a folder the renderer names (the IPC carries only a provider id),
// never a change to an entry already there. Nothing is added when the tool is
// already in another folder of the registry's PATH. It then adds the folder
// to this process's PATH too, so the check that follows, later sessions, the version
// check and terminals find the tool. One log line per change: the folder and
// what happened.
//
// What crosses to the renderer is display text only: the folder as
// `%USERPROFILE%\.local\bin`, `%APPDATA%\npm` or `~/.local/bin`, the shell
// file with the home folder as `~`, and the command, one of a fixed set of
// constants (its target written with $HOME, and zsh's $ZDOTDIR, for the
// user's own shell to expand). Never the user's real path, never a value
// from this process's environment.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { ProviderId, PathHintView } from '../shared/providers'
import { tryGetProviderPackage, type ProviderInstallFolder } from './providers/core'
import {
  appendFolderToUserPath, appendableFolder, readRegistryPaths, registryPathFolders, windowsFolderKey,
  type RegistryPaths, type UserPathAppendResult,
} from './windows-registry-path'
import { mergeWindowsPath, windowsPathKey } from './windows-path-refresh'
import { findOnWindowsPathAsync, folderFileTest, pathWalkDeadline, windowsEnvValue, type PathWalkDeadline } from './windows-programs'
import { windowsPathFolderIsFullyQualified } from './providers/windows-path-names'
import { CLAUDE_WINDOWS_NAMES } from './claude-cli-probe'
import { defaultLoginShell } from './login-shell'
import { logInfo } from './debug-logger'

/** A publisher's install folder below the user's home folder, the file the
 *  check looks for in it, and the folder as the user is shown it. */
interface KnownFolder {
  steps: readonly string[]
  file: string
  display: string
}

/** A Windows install folder. `under` absent: below the user's home folder;
 *  'APPDATA': below the folder %APPDATA% names in this process's environment.
 *  `names`, when set: every name the tool is looked for by there (one must be
 *  a regular file, and none may be a link); `file` alone otherwise. `file` is
 *  the name a refusal gives. */
interface WindowsKnownFolder extends KnownFolder {
  under?: 'APPDATA'
  names?: readonly string[]
}

/** The names Codex is looked for by on Windows: in npm's folder, and in the
 *  registry's PATH folders (WINDOWS_NAMES). */
const CODEX_WINDOWS_NAMES: readonly string[] = Object.freeze(['codex.exe', 'codex.cmd'])

/** Windows: Anthropic's native installer (setup page and troubleshooting
 *  page). For Codex, npm's own default global folder, where
 *  `npm install -g @openai/codex` puts codex.cmd; OpenAI's own installer
 *  adds its folder to PATH itself. */
const WINDOWS_FOLDERS: Partial<Record<ProviderId, WindowsKnownFolder>> = Object.freeze({
  claude: Object.freeze({ steps: ['.local', 'bin'], file: 'claude.exe', display: '%USERPROFILE%\\.local\\bin' }),
  codex: Object.freeze({ under: 'APPDATA', steps: ['npm'], file: 'codex.cmd', names: CODEX_WINDOWS_NAMES, display: '%APPDATA%\\npm' }),
})

/** macOS and Linux: the folder below the home that the lines to copy add. The program and its folder are each package's
 *  own declaration (ProviderPackage.installFolder), which the lookups use too. */
const LINES_ADD: readonly string[] = Object.freeze(['.local', 'bin'])

/** The package's folder for this platform, when it is the one the lines add; else null. */
function posixFolder(providerId: ProviderId, deps: Pick<InstallFolderDeps, 'platform' | 'installFolder'>): KnownFolder | null {
  if (deps.platform !== 'darwin' && deps.platform !== 'linux') return null
  const where = deps.installFolder(providerId)
  const steps = where?.folders[deps.platform]
  if (!where || !steps || steps.length !== LINES_ADD.length || steps.some((s, i) => s !== LINES_ADD[i])) return null
  return { steps, file: where.program, display: `~/${steps.join('/')}` }
}

/** The names each tool is looked for by on Windows (Claude Code's from the
 *  one list every check and start uses), read when asked. */
const WINDOWS_NAMES: Partial<Record<ProviderId, () => readonly string[]>> = Object.freeze({
  claude: () => CLAUDE_WINDOWS_NAMES,
  codex: () => CODEX_WINDOWS_NAMES,
})

/** The line every sh-family shell file gets, csh and tcsh's own, and fish's own. */
export const POSIX_PATH_LINE = 'export PATH="$HOME/.local/bin:$PATH"'
export const CSH_PATH_LINE = 'set path = ($HOME/.local/bin $path)'
export const FISH_PATH_LINE = 'fish_add_path $HOME/.local/bin'

/** The command the surface gives to copy and run once:
 *  a bare export line changes only the terminal it is pasted into,
 *  so the login shell the app asks would still lack the folder. printf puts the
 *  line on a line of its own, also after a file whose last line has no
 *  newline. */
function appendOnce(target: string, line = POSIX_PATH_LINE): string {
  return `printf '\\n${line}\\n' >> "${target}"`
}

/** One command per sh-family or csh shell file, constants: the target is written for
 *  the user's shell to expand ($HOME; for zsh "${ZDOTDIR:-$HOME}", so it lands
 *  where zsh reads .zprofile whether or not ZDOTDIR is set there), never a
 *  value read from this process's environment. fish runs FISH_PATH_LINE
 *  once instead: fish_add_path keeps the folder in fish's own variables. */
export const POSIX_PATH_COMMANDS = Object.freeze({
  '.zprofile': appendOnce('$' + '{ZDOTDIR:-$HOME}/.zprofile'),
  '.bash_profile': appendOnce('$HOME/.bash_profile'),
  '.bash_login': appendOnce('$HOME/.bash_login'),
  '.profile': appendOnce('$HOME/.profile'),
  '.tcshrc': appendOnce('$HOME/.tcshrc', CSH_PATH_LINE),
  '.cshrc': appendOnce('$HOME/.cshrc', CSH_PATH_LINE),
})

export type EntryKind = 'file' | 'dir' | 'link' | 'other' | 'none'

export interface InstallFolderDeps {
  platform: NodeJS.Platform
  home: string
  /** This process's environment: %VARIABLES% are read from it, and an added
   *  folder is appended to its PATH. */
  env: Record<string, string | undefined>
  /** What `p` itself is (lstat: a link is a link, never followed; so is an
   *  entry the listing of its folder marks as one). */
  entryKind: (p: string) => Promise<EntryKind>
  /** The deadline of one check's looks in an install folder, which may be on
   *  a share that does not answer (a redirected %APPDATA%). Default: the
   *  wait a walk of PATH has (pathWalkDeadline). */
  lookDeadline?: () => PathWalkDeadline
  /** Whether `p` is a file, following links (stat). */
  isFile: (p: string) => Promise<boolean>
  /** The system and user PATH values as stored. */
  readRegistry: () => Promise<RegistryPaths>
  /** Appends one folder to the user PATH in the registry. */
  appendUserPath: (folder: string) => Promise<UserPathAppendResult>
  /** The user's login shell (macOS and Linux). */
  loginShell: () => string
  /** Where the assistant's own installer puts its program, as its package declares it (macOS and Linux). */
  installFolder: (providerId: ProviderId) => ProviderInstallFolder | undefined
  /** Whether a file exists (which shell file a login shell reads). */
  exists: (p: string) => boolean
  log: (line: string) => void
}

/** Whether the listing of its folder marks `p` (a Windows path) as a link. */
async function listedAsLink(p: string): Promise<boolean> {
  const name = path.win32.basename(p).toLowerCase()
  const entries = await fs.promises.readdir(path.win32.dirname(p), { withFileTypes: true })
  return entries.some((e) => e.name.toLowerCase() === name && e.isSymbolicLink())
}

async function lstatKind(p: string): Promise<EntryKind> {
  try {
    const s = await fs.promises.lstat(p)
    if (s.isSymbolicLink() || await listedAsLink(p)) return 'link'
    return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other'
  } catch {
    return 'none'
  }
}

/** The lstat each path has outstanding. A look at a path whose last look has
 *  not ended (a share that does not answer holds one of the few threads file
 *  tests share, for tens of seconds) gets that look's answer, so pressing
 *  Check again over and over starts no more of them. */
const pendingLooks = new Map<string, Promise<EntryKind>>()

/** The real ones. */
export function installFolderDeps(): InstallFolderDeps {
  return {
    platform: process.platform,
    home: os.homedir(),
    env: process.env,
    installFolder: (providerId) => tryGetProviderPackage(providerId)?.installFolder,
    entryKind: (p) => {
      const pending = pendingLooks.get(p)
      if (pending) return pending
      const look = lstatKind(p).finally(() => { if (pendingLooks.get(p) === look) pendingLooks.delete(p) })
      pendingLooks.set(p, look)
      return look
    },
    // On Windows through the shared file test (windows-programs.ts
    // folderFileTest): this is the test the walk of the registry's PATH
    // folders makes, and it keeps to one test at a time in a folder with
    // every other walk of PATH (waiting behind another walk's test for the
    // time a walk waits, then making its own). A failure of any kind is
    // "not a file", as before.
    isFile: async (p) => {
      if (process.platform !== 'win32') {
        try { return (await fs.promises.stat(p)).isFile() } catch { return false }
      }
      const deadline = pathWalkDeadline()
      try {
        return await folderFileTest(undefined, deadline)(p)
      } catch {
        return false
      } finally {
        deadline.clear()
      }
    },
    readRegistry: () => readRegistryPaths(),
    appendUserPath: (folder) => appendFolderToUserPath(folder),
    loginShell: () => defaultLoginShell(process.env, process.platform),
    exists: (p) => { try { return fs.existsSync(p) } catch { return false } },
    log: (line) => logInfo(line),
  }
}

/** %APPDATA% as this process's environment holds it (its name in any case),
 *  when it is a full path (a drive or a share): what npm builds its default
 *  global folder from. Never expanded, never taken from the home folder. */
function appDataFolder(env: Record<string, string | undefined>): string | null {
  const value = windowsEnvValue(env as NodeJS.ProcessEnv, 'APPDATA')
  return typeof value === 'string' && windowsPathFolderIsFullyQualified(value) ? value : null
}

/** The Windows folder for `providerId`, below the home folder or %APPDATA%,
 *  when it is one the append may write. */
function windowsFolder(providerId: ProviderId, deps: Pick<InstallFolderDeps, 'home' | 'env'>): { dir: string; known: WindowsKnownFolder } | null {
  const known = WINDOWS_FOLDERS[providerId]
  if (!known) return null
  const base = known.under === 'APPDATA' ? appDataFolder(deps.env) : deps.home
  if (typeof base !== 'string' || base === '') return null
  const dir = path.win32.join(base, ...known.steps)
  return appendableFolder(dir) ? { dir, known } : null
}

/** What `p` is (deps.entryKind), or 'none' once `deadline` has passed with
 *  no answer: the check is not held past it. A look that fails is 'none'. */
function lookWithin(deps: InstallFolderDeps, p: string, deadline: PathWalkDeadline): Promise<EntryKind> {
  if (deadline.passed) return Promise.resolve('none')
  return new Promise<EntryKind>((answer) => {
    const off = deadline.onPassed(() => answer('none'))
    const settle = (kind: EntryKind) => { off(); answer(kind) }
    Promise.resolve().then(() => deps.entryKind(p)).then(settle, () => settle('none'))
  })
}

/** The tool's file is there, a regular file in a real folder, and no name the
 *  lookup reads is a link, seen before the deadline of the looks. A folder
 *  that does not answer in time holds nothing: no add-to-path hint for it and
 *  no add (pathHintFor then walks the registry's PATH, as for an empty
 *  folder). */
async function installedThere(deps: InstallFolderDeps, dir: string, known: WindowsKnownFolder): Promise<boolean> {
  const deadline = (deps.lookDeadline ?? pathWalkDeadline)()
  try {
    if ((await lookWithin(deps, dir, deadline)) !== 'dir') return false
    let file = false
    for (const name of known.names ?? [known.file]) {
      const kind = await lookWithin(deps, path.win32.join(dir, name), deadline)
      // A link at any name Codex's lookup reads may be what runs after the add.
      if (kind === 'link') return false
      if (kind === 'file') file = true
    }
    // A name whose look did not end in time may be a link.
    return file && !deadline.passed
  } finally {
    deadline.clear()
  }
}

async function registryOrNull(deps: InstallFolderDeps): Promise<RegistryPaths | null> {
  try { return await deps.readRegistry() } catch { return null }
}

function registryFolders(reg: RegistryPaths, env: NodeJS.ProcessEnv): string[] {
  return [...registryPathFolders(reg.machine, env), ...registryPathFolders(reg.user, env)]
}

/** A %NAME% left in a folder after expansion: a variable this process does
 *  not have. A name never holds a path separator, so a folder that merely
 *  has two % signs in it is not taken for one. */
const UNEXPANDED_VARIABLE = /%[^%\\\/;]+%/

/** This process's PATH entries, as folders to compare. It still holds
 *  every entry it started with, as Windows wrote them for it: the only two
 *  writers of it (the refresh before a check, windows-path-refresh.ts, and
 *  Add it to PATH for me, below) append, and never a folder with a % in it. */
function processPathKeys(env: Record<string, string | undefined>): Set<string> {
  const value = env[windowsPathKey(env)]
  return new Set(String(value ?? '').split(';').map(windowsFolderKey).filter((k) => k !== ''))
}

/** A REG_EXPAND_SZ value of the registry's PATH (the only type Windows
 *  expands for a new program) with an entry that still names a %VARIABLE%
 *  once expanded against this process's environment `env`, and nothing
 *  else, which this process's PATH does not hold as it stands: added after
 *  the app started, through a variable it does not have (%NVM_SYMLINK%,
 *  say), so its folder can be looked in only after a restart. One the PATH
 *  holds was unexpanded at the start too, so a restart would leave it so
 *  (a dangling %JAVA_HOME%\bin must not advise a
 *  restart after every restart). */
function namesVariableSetSinceStart(reg: RegistryPaths, env: NodeJS.ProcessEnv): boolean {
  const had = processPathKeys(env)
  return [reg.machine, reg.user].some((v) => v?.kind === 'ExpandString'
    && registryPathFolders(v, env).some((f) => UNEXPANDED_VARIABLE.test(f) && !had.has(windowsFolderKey(f))))
}

/** Which shell file a login shell reads, as the user is shown it, and the
 *  command to run once that puts the folder on its PATH. zsh: .zprofile (in
 *  $ZDOTDIR when that is set). bash: the first of .bash_profile,
 *  .bash_login, .profile that exists (else .bash_profile on macOS, .profile
 *  on Linux), so a file bash would stop reading is never named. fish: the
 *  file fish keeps fish_add_path's folders in (in $XDG_CONFIG_HOME when that
 *  is set). tcsh and csh: .tcshrc when it is there, else .cshrc. Any other:
 *  .profile. */
export function shellProfileFor(
  shell: string, platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>, exists: (p: string) => boolean,
): { file: string; line: string } {
  const name = path.posix.basename(String(shell ?? ''))
  if (name === 'zsh') return { file: env.ZDOTDIR ? '$ZDOTDIR/.zprofile' : '~/.zprofile', line: POSIX_PATH_COMMANDS['.zprofile'] }
  if (name === 'fish') return { file: env.XDG_CONFIG_HOME ? '$XDG_CONFIG_HOME/fish/fish_variables' : '~/.config/fish/fish_variables', line: FISH_PATH_LINE }
  if (name === 'tcsh' || name === 'csh') {
    const file = exists(path.posix.join(home, '.tcshrc')) ? '.tcshrc' : '.cshrc'
    return { file: `~/${file}`, line: POSIX_PATH_COMMANDS[file] }
  }
  if (name === 'bash') {
    const first = (['.bash_profile', '.bash_login', '.profile'] as const).find((f) => exists(path.posix.join(home, f)))
    const file = first ?? (platform === 'darwin' ? '.bash_profile' : '.profile')
    return { file: `~/${file}`, line: POSIX_PATH_COMMANDS[file] }
  }
  return { file: '~/.profile', line: POSIX_PATH_COMMANDS['.profile'] }
}

/** What to tell the user when a check did not find `providerId`'s CLI (see
 *  the header); undefined when there is nothing more to say. */
export async function pathHintFor(providerId: ProviderId, deps: InstallFolderDeps = installFolderDeps()): Promise<PathHintView | undefined> {
  const env = deps.env as NodeJS.ProcessEnv
  if (deps.platform === 'win32') {
    const at = windowsFolder(providerId, deps)
    if (at && await installedThere(deps, at.dir, at.known)) {
      const reg = await registryOrNull(deps)
      const key = windowsFolderKey(at.dir)
      if (reg && registryFolders(reg, env).some((f) => windowsFolderKey(f) === key)) return { kind: 'restart' }
      return { kind: 'add-to-path', folder: at.known.display }
    }
    const names = WINDOWS_NAMES[providerId]?.()
    if (!names) return undefined
    const reg = await registryOrNull(deps)
    if (!reg) return undefined
    const found = await findOnWindowsPathAsync(names, { PATH: registryFolders(reg, env).join(';') }, deps.isFile, 'name')
    if (found) return { kind: 'restart' }
    return namesVariableSetSinceStart(reg, env) ? { kind: 'restart', unresolved: true } : undefined
  }
  const known = posixFolder(providerId, deps)
  if (!known || typeof deps.home !== 'string' || !deps.home.startsWith('/')) return undefined
  if (!(await deps.isFile(path.posix.join(deps.home, ...known.steps, known.file)))) return undefined
  const profile = shellProfileFor(deps.loginShell(), deps.platform, deps.home, deps.env, deps.exists)
  return { kind: 'shell-profile', folder: known.display, file: profile.file, line: profile.line }
}

export type AddToPathOutcome =
  /** `unannounced`: written, but Windows did not announce the change. */
  | { outcome: 'added' | 'already'; unannounced?: true }
  | { outcome: 'refused' | 'failed'; message: string }

/** "Add it to PATH for me" (Windows only): the tool's install folder for
 *  `providerId` (npm's, for Codex), computed here, appended to the user PATH
 *  in the registry when neither PATH has it, then to this process's PATH.
 *  Refused when that folder does not hold the tool as a regular file, or
 *  when a name the tool is looked for by there is a link (installedThere). */
export async function addToolFolderToPath(providerId: ProviderId, deps: InstallFolderDeps = installFolderDeps()): Promise<AddToPathOutcome> {
  if (deps.platform !== 'win32') return { outcome: 'refused', message: 'The app adds a folder to PATH only on Windows.' }
  const at = windowsFolder(providerId, deps)
  if (!at) return { outcome: 'refused', message: 'There is no install folder the app adds to PATH for this tool.' }
  if (!(await installedThere(deps, at.dir, at.known))) {
    return { outcome: 'refused', message: `${at.known.file} is not in ${at.known.display}, so the folder was not added.` }
  }
  // Found already in another folder of the registry's PATH: nothing to add.
  const names = WINDOWS_NAMES[providerId]?.()
  const reg = names ? await registryOrNull(deps) : null
  if (names && reg) {
    const own = windowsFolderKey(at.dir)
    const others = registryFolders(reg, deps.env as NodeJS.ProcessEnv).filter((f) => windowsFolderKey(f) !== own)
    if (await findOnWindowsPathAsync(names, { PATH: others.join(';') }, deps.isFile, 'name')) {
      deps.log(`[path] Adding ${at.dir} to the user PATH: the tool is already in another folder on the PATH, nothing written`)
      return { outcome: 'already' }
    }
  }
  let r: UserPathAppendResult
  try {
    r = await deps.appendUserPath(at.dir)
  } catch (err) {
    deps.log(`[path] Adding ${at.dir} to the user PATH failed: ${err instanceof Error ? err.message : String(err)}`)
    return { outcome: 'failed', message: 'Windows PowerShell could not change your PATH. The app log has the detail.' }
  }
  if (r.outcome === 'changed') {
    deps.log(`[path] Adding ${at.dir} to the user PATH: not written, the PATH kept changing while the app wrote it`)
    return { outcome: 'failed', message: 'Your PATH changed while the app was adding to it. Try again.' }
  }
  if (r.outcome === 'unsupported') {
    deps.log(`[path] Adding ${at.dir} to the user PATH: not written, ${r.why}`)
    return { outcome: 'failed', message: 'Your PATH is stored in a form the app does not change. Add the folder yourself.' }
  }
  deps.log(r.outcome === 'added'
    ? `[path] Added ${at.dir} to the user PATH (HKCU\\Environment): written, change ${r.broadcast ? 'announced' : 'not announced'}`
    : `[path] Adding ${at.dir} to the user PATH: already on the PATH in the registry, nothing written`)
  const key = windowsPathKey(deps.env)
  const merged = mergeWindowsPath(deps.env[key], [at.dir])
  if (merged.added.length > 0) deps.env[key] = merged.value
  return r.outcome === 'added' && !r.broadcast ? { outcome: 'added', unannounced: true } : { outcome: r.outcome }
}
