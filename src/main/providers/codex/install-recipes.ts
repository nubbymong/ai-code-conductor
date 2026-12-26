// How the Codex CLI is installed and updated (WP2, plan A9; design 8.4, as
// amended by ADR-024). Code-defined, never scraped: every install command is
// copied verbatim from the openai/codex README at the pinned commit below,
// except that on Windows the npm commands name npm.cmd (shared/shell-program.ts):
// in PowerShell a bare `npm` runs npm.ps1, which the default execution
// policy refuses to load, so the README's line would fail as copied. The
// update commands are the same package managers' own update of that
// documented package, and, for a Codex OpenAI's own installer put there,
// that installer run again (as Claude Code's own setup says: re-run the
// native installer). An update is offered for the install discovery
// resolved, the one sessions run: an npm update beside a standalone install
// that stays first on PATH changes nothing the app runs.
//
// OpenAI's own installer comes first, then npm, then Homebrew on a Mac, the
// order the README lists them (owner decision D3, 2026-10-10). Every recipe
// may run, only in a visible Conductor terminal, only after an explicit
// confirmation, never on its own and never elevated by the app. A package
// manager runs from its argv. The installer script runs as its README line,
// character for character, which names `scriptUrl`, the one HTTPS address
// fixed here beside it (ADR-024, owner decision D1, superseding design 8.4's
// rule that a pipe-to-shell script is only shown and copied): main types that
// line only when it names exactly that address, and the confirmation names
// its host, chatgpt.com, and says it downloads and runs a script. The
// Windows line starts a PowerShell for the script with its execution policy
// bypassed, as OpenAI documents it; the app itself never changes or bypasses
// the execution policy of the terminal it types into.
import type { CapabilityPlatform } from '../../../shared/providers'
import { shellProgram } from '../../../shared/shell-program'
import { safeUpdateVersion, UPDATE_FAILURE_WORDS } from '../../../shared/program-update'
import type { InstallRecipe, InstalledCli } from '../core'

export const CODEX_README_COMMIT = '39a2438d16514d0d6f88105d17b0f747994af487'
export const CODEX_INSTALL_SOURCE_URL = `https://github.com/openai/codex/blob/${CODEX_README_COMMIT}/README.md`
const PUBLISHER = 'OpenAI'
const ALL: readonly CapabilityPlatform[] = ['win32', 'darwin', 'linux']

type Draft = Omit<InstallRecipe, 'providerId' | 'platform' | 'publisher' | 'sourceUrl' | 'mayElevate' | 'displayCommand'> & {
  platforms: readonly CapabilityPlatform[]
  /** What is shown and copied there. */
  displayCommand: string | ((p: CapabilityPlatform) => string)
  /** Whether the provider's own tooling may ask for administrator rights there. */
  mayElevate: boolean | ((p: CapabilityPlatform) => boolean)
  /** An update: the kind of install it updates. */
  updates?: Exclude<CodexInstallKind, 'unknown'>
}

/** How the Codex CLI discovery resolved was installed, from its canonical
 *  path alone (nothing is read): an npm global package, a Homebrew cask, or
 *  OpenAI's standalone installer (install.ps1 / install.sh), whose binaries
 *  live under a `packages/standalone` folder, reached on Windows through
 *  `Programs\OpenAI\Codex\bin`. Anything else is unknown, and gets every
 *  update: a guess would offer a command that installs a second copy beside
 *  the one sessions run.
 *
 *  npm is told by npm's own global layout: `<prefix>/lib/node_modules`
 *  (macOS, Linux, and a Node version manager's npm), or Windows' default
 *  prefix `%APPDATA%\npm`, whose shims sit in it. Another package manager's
 *  global folder (bun, pnpm, Yarn) also holds a `node_modules/@openai/codex`,
 *  but its npm update would be a second install, so it is unknown. So is a
 *  Homebrew FORMULA (`Cellar/codex`): the README documents the cask, and this
 *  set has no formula update to offer (`brew upgrade --cask` fails on it). */
export type CodexInstallKind = 'npm' | 'brew' | 'standalone' | 'unknown'

export function codexInstallKind(executable: string | undefined): CodexInstallKind {
  if (typeof executable !== 'string' || !executable) return 'unknown'
  const p = executable.replace(/\\/g, '/').toLowerCase()
  const npmGlobal = /\/(lib|npm)\/node_modules\/@openai\/codex\//.test(p) && !p.includes('/.pnpm/')
  if (npmGlobal || /\/npm\/codex(\.cmd|\.ps1)?$/.test(p)) return 'npm'
  if (p.includes('/caskroom/codex/')) return 'brew'
  if (p.includes('/packages/standalone/') || p.includes('/programs/openai/codex/')) return 'standalone'
  return 'unknown'
}

// npm's default global prefix is per-user on Windows (under %APPDATA%) but
// often a system directory elsewhere (/usr/local from the nodejs.org
// installer, a distro prefix), where `npm install -g` needs sudo. The app
// never elevates on its own; this only warns.
const npmMayElevate = (p: CapabilityPlatform) => p !== 'win32'

const PS1_URL = 'https://chatgpt.com/codex/install.ps1'
const SH_URL = 'https://chatgpt.com/codex/install.sh'
const INSTALLER = 'It downloads a script from chatgpt.com and runs it.'
// OpenAI's installer ends by asking whether to start the CLI now; the tab
// would wait on that answer, and a yes would run it there.
const START_PROMPT = 'When it asks whether to start Codex now, answer N: the app checks again when it ends.'
// The same question where the app runs the installer itself and no tab is there to answer it.
const NOT_NOW = [{ when: 'Start Codex now?', send: 'n\r' }] as const

const DRAFTS: readonly Draft[] = [
  {
    id: 'codex-script-install-sh', purpose: 'install', platforms: ['darwin', 'linux'], method: 'script',
    command: null, displayCommand: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh', scriptUrl: SH_URL,
    needsNetwork: true, mayElevate: false, autoRunAllowed: true, answers: NOT_NOW,
    note: `OpenAI's own installer: it downloads a script from chatgpt.com and runs it. It does not need Node.js. ${START_PROMPT}`,
  },
  {
    id: 'codex-script-install-ps1', purpose: 'install', platforms: ['win32'], method: 'script',
    command: null, displayCommand: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', scriptUrl: PS1_URL,
    needsNetwork: true, mayElevate: false, autoRunAllowed: true, answers: NOT_NOW,
    note: `OpenAI's own installer: it downloads a script from chatgpt.com and runs it, in a PowerShell started for it with the script policy bypassed, as OpenAI documents. It does not need Node.js. ${START_PROMPT}`,
  },
  {
    id: 'codex-npm-install', purpose: 'install', platforms: ALL, method: 'package-manager',
    command: ['npm', 'install', '-g', '@openai/codex'], displayCommand: (p) => `${shellProgram('npm', p)} install -g @openai/codex`,
    needsNetwork: true, mayElevate: npmMayElevate, autoRunAllowed: true,
    note: 'Needs Node.js. If npm says permission denied (EACCES), use the installer above instead: the app never asks for administrator rights.',
  },
  {
    id: 'codex-brew-install', purpose: 'install', platforms: ['darwin'], method: 'package-manager',
    command: ['brew', 'install', '--cask', 'codex'], displayCommand: 'brew install --cask codex',
    needsNetwork: true, mayElevate: false, autoRunAllowed: true,
  },
  {
    id: 'codex-script-update-sh', purpose: 'update', platforms: ['darwin', 'linux'], method: 'script', updates: 'standalone',
    command: null, displayCommand: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh', scriptUrl: SH_URL,
    needsNetwork: true, mayElevate: false, autoRunAllowed: true, answers: NOT_NOW,
    note: `Updates a Codex this script installed: running it again installs the latest version. ${INSTALLER} ${START_PROMPT}`,
  },
  {
    id: 'codex-script-update-ps1', purpose: 'update', platforms: ['win32'], method: 'script', updates: 'standalone',
    command: null, displayCommand: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', scriptUrl: PS1_URL,
    needsNetwork: true, mayElevate: false, autoRunAllowed: true, answers: NOT_NOW,
    note: `Updates a Codex this script installed: running it again installs the latest version. ${INSTALLER} ${START_PROMPT}`,
  },
  {
    id: 'codex-npm-update', purpose: 'update', platforms: ALL, method: 'package-manager', updates: 'npm',
    command: ['npm', 'install', '-g', '@openai/codex@latest'], displayCommand: (p) => `${shellProgram('npm', p)} install -g @openai/codex@latest`,
    needsNetwork: true, mayElevate: npmMayElevate, autoRunAllowed: true,
    note: 'Updates an npm installation.',
  },
  {
    id: 'codex-brew-update', purpose: 'update', platforms: ['darwin'], method: 'package-manager', updates: 'brew',
    command: ['brew', 'upgrade', '--cask', 'codex'], displayCommand: 'brew upgrade --cask codex',
    needsNetwork: true, mayElevate: false, autoRunAllowed: true,
    note: 'Updates a Homebrew cask (not a formula).',
  },
]

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D6): the
 * install step a Codex restart runs while an update is waiting, with no
 * terminal and no shell: the package manager that installed it, told by its
 * path (codexInstallKind), to exactly `version` (a plain release number,
 * shared/program-update.ts safeUpdateVersion; anything else is refused
 * before an argv is built, and it is one whole element of the argv).
 *
 * - npm: `<npm> install -g @openai/codex@<version>`. On macOS and Linux the
 *   npm of the very prefix it is installed in (`<prefix>/lib/node_modules`
 *   gives `<prefix>/bin/npm`), so the update goes where the CLI sessions run
 *   is, never into a second prefix. On Windows npm.cmd by name: main's local
 *   runner looks for it only in the folders PATH names in full and starts
 *   it through the system cmd.exe (program-update.ts).
 * - A Homebrew cask: `<brew prefix>/bin/brew upgrade --cask codex` (a cask
 *   takes no version; its newest is the release read).
 * - OpenAI's own installer is a script piped to a shell, which the app runs
 *   only in a visible terminal after a confirmation (ADR-024): refused here
 *   (Installer only), as is an install of no kind this set knows.
 */
export function codexUpdateArgv(platform: CapabilityPlatform, installed: InstalledCli, version: string): readonly string[] | { refused: string } {
  if (!safeUpdateVersion(version)) return { refused: UPDATE_FAILURE_WORDS.notVersion }
  const exe = typeof installed?.executable === 'string' ? installed.executable : ''
  const kind = codexInstallKind(exe)
  if (kind === 'standalone') return { refused: UPDATE_FAILURE_WORDS.installerOnly }
  if (kind === 'unknown') return { refused: UPDATE_FAILURE_WORDS.unknownInstall }
  const p = exe.replace(/\\/g, '/')
  if (kind === 'brew') {
    const prefix = p.slice(0, p.toLowerCase().indexOf('/caskroom/codex/'))
    if (platform === 'win32' || !prefix.startsWith('/')) return { refused: UPDATE_FAILURE_WORDS.unknownInstall }
    return [`${prefix}/bin/brew`, 'upgrade', '--cask', 'codex']
  }
  if (platform === 'win32') return [shellProgram('npm', platform), 'install', '-g', `@openai/codex@${version}`]
  const at = p.toLowerCase().indexOf('/lib/node_modules/@openai/codex/')
  if (at <= 0 || !p.startsWith('/')) return { refused: UPDATE_FAILURE_WORDS.unknownInstall }
  return [`${p.slice(0, at)}/bin/npm`, 'install', '-g', `@openai/codex@${version}`]
}

/** Codex on Windows runs a native program out of its package folder, which
 *  Windows keeps locked while it runs, so the package manager cannot replace
 *  it: there the session ends before the step. */
export function codexUpdateEndsFirst(platform: CapabilityPlatform): boolean {
  return platform === 'win32'
}

/**
 * 2.1.3-beta.34 (Restart session v2, D6, a remote machine): the same update
 * on the machine a Codex session runs on, by the program's real path there
 * (`real`, read on the machine first: its Check records where its PATH
 * finds it, a link for an npm install), else the path its last Check found
 * (`recorded`).
 * A POSIX machine's npm or Homebrew only; a Windows machine's update would
 * need a command file's line, which this does not build, so it is refused.
 */
export function codexRemoteUpdateArgv(recorded: string | undefined, flavour: 'posix' | 'windows' | undefined, version: string | null, real?: string): readonly string[] | { refused: string } {
  if (flavour === 'windows') return { refused: UPDATE_FAILURE_WORDS.unknownInstall }
  const where = typeof real === 'string' && real !== '' ? real : recorded
  if (typeof where !== 'string' || !where.startsWith('/') || /[\u0000-\u001f\u007f]/.test(where)) return { refused: UPDATE_FAILURE_WORDS.notFound }
  if (!safeUpdateVersion(version)) return { refused: UPDATE_FAILURE_WORDS.notVersion }
  return codexUpdateArgv('linux', { executable: where }, version)
}

/** Every recipe for one platform, installs first, each in the order shown
 *  (the installer, then npm, then Homebrew). The updates are the one for the
 *  install discovery resolved (`installed`); for an install of an unknown
 *  kind, or before discovery has resolved one, every update, each saying
 *  which install it updates. */
export function codexInstallRecipes(platform: CapabilityPlatform, installed?: InstalledCli): readonly InstallRecipe[] {
  const kind = codexInstallKind(installed?.executable)
  const offered = (d: Draft) => d.purpose !== 'update' || kind === 'unknown' || d.updates === kind
  return DRAFTS.filter((d) => d.platforms.includes(platform) && offered(d)).map(({ platforms: _p, mayElevate, displayCommand, updates: _u, ...d }) => ({
    ...d, providerId: 'codex' as const, platform, publisher: PUBLISHER, sourceUrl: CODEX_INSTALL_SOURCE_URL,
    displayCommand: typeof displayCommand === 'function' ? displayCommand(platform) : displayCommand,
    mayElevate: typeof mayElevate === 'function' ? mayElevate(platform) : mayElevate,
  }))
}
