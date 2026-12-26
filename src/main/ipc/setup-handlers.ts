import { ipcMain, dialog, BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import * as path from 'path'
import * as fs from 'fs'
import { homedir } from 'os'
import * as pty from 'node-pty'
import { guardPtyIo } from '../pty-input-guard'
import { sayStartFailure, watchPtyStart } from '../pty-start-failure'
import { stripSpoofableText } from '../../shared/safe-text'
import { logInfo } from '../debug-logger'
import { getInstallPath } from '../update-watcher'
import { resolveClaudeForPty } from '../pty-manager'
import { probeClaudeCli } from '../claude-cli-probe'
import { claudeLaunchWalkPending, awaitClaudeLaunchWalk } from '../claude-launch-walk'
import { afterPathRefresh } from '../windows-path-refresh'
import { pathHintFor } from '../install-folder-path'
import type { PathHintView } from '../../shared/providers'
import { defaultLoginShell } from '../login-shell'
import { withFullyQualifiedProgramLookup } from '../windows-programs'
import { warmFirstStart } from '../first-start-warmup'
import { quitHold } from '../quit-hold'
import { timedStart } from '../main-thread-ops'
import { claudeVersionRunEnv } from '../providers/review-support'
import { claudeProjectDirName } from '../logging/transcript-discovery'
import { readHomeClaudeJson } from '../account-identity'
import {
  getDataDirectory,
  getResourcesDirectory,
  setDataDirectory,
  setResourcesDirectory,
  isDataDirFromRegistry,
} from '../data-paths'
import { platformConfigUnreadable } from '../platform-config-store'
import { SETTINGS_FILE_UNREADABLE, type FolderSaveAnswer } from '../../shared/setup-folder-save'
import { emitSessionOutput, type SessionOutputRoute } from '../session-output'
import { noteKilledOutside } from '../sessions/process-gone'

export { getDataDirectory, getResourcesDirectory } from '../data-paths'

/**
 * What the folder step of first-run setup is answered for a save: true once
 * the folder is saved, and only then. When it was not, the answer says so
 * (false), or, on macOS and Linux, says that the reason is the settings file
 * the folders are saved in, which is there but did not read
 * (platform-config-store.ts): null, SETTINGS_FILE_UNREADABLE. That file is
 * left as it is, so another folder would not be saved either, and the step
 * tells the user to repair or remove the file. Asked of the file as it is
 * now, after the save was refused. Never null on Windows, where the folders
 * are saved in the registry.
 *
 * Neither answer for a save that was refused reads as true
 * (shared/setup-folder-save.ts).
 */
export function folderSaveAnswer(saved: boolean, platform: NodeJS.Platform = process.platform): FolderSaveAnswer {
  if (saved === true) return true
  if (platform === 'win32') return false
  let unreadable = false
  try { unreadable = platformConfigUnreadable() } catch { /* not known: the plain answer */ }
  return unreadable ? SETTINGS_FILE_UNREADABLE : false
}

/**
 * The environment the first-run Claude Code setup terminal runs under: `env`,
 * and on Windows with the child's own program lookup kept to the folders PATH
 * names in full (withFullyQualifiedProgramLookup: only fully qualified PATH
 * folders, and the lookup setting in one spelling). There Claude Code is
 * often an npm command shim, which starts `node` by a bare name; that name is
 * looked for only in those folders, never in the terminal's working folder nor
 * in one named relative to it. `env` itself is not changed.
 */
export function setupTerminalEnv(env: Record<string, string>, platform: NodeJS.Platform = process.platform): Record<string, string> {
  return platform === 'win32' ? withFullyQualifiedProgramLookup(env) : env
}

// Check if setup is complete (uses cached registry/config check)
export function isSetupComplete(): boolean {
  // Ensure getDataDirectory() has been called at least once to populate cache
  getDataDirectory()
  return isDataDirFromRegistry()
}

/**
 * The folder the Claude CLI setup terminal runs Claude Code in: the install
 * folder when one is saved and is there, else the home folder. Only the
 * Windows installer saves an install folder (build/installer.nsh), so on macOS
 * and Linux this is the home folder. setup:spawnCliSetup starts the terminal
 * here and isCliReady asks about this folder, so the two always name the same
 * folder.
 */
function cliSetupFolder(): string {
  const installPath = getInstallPath()
  return installPath && fs.existsSync(installPath) ? installPath : homedir()
}

/** A folder as Claude Code keys it in the projects of its state file: forward
 *  slashes, no slash at the end (C:/Users/jane/..., /home/jane). In lower case
 *  on Windows, where letter case does not tell folders apart and Claude Code
 *  can record a folder in another case than the app has it. */
function projectKey(folder: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') return folder.replace(/\/+$/, '') || '/'
  return (folder.replace(/\\/g, '/').replace(/\/+$/, '') || '/').toLowerCase()
}

/** Every key Claude Code can file `folder` under: the folder as given and its
 *  real path, since Claude Code keys the real path of the folder it started in. */
function projectKeys(folder: string, platform: NodeJS.Platform): Set<string> {
  const keys = new Set([projectKey(folder, platform)])
  try { keys.add(projectKey(fs.realpathSync(folder), platform)) } catch { /* only as given */ }
  return keys
}

/** `keys` and the key of every folder above each one, up to its root (C:/,
 *  /): every key Claude Code looks at for folder trust. It walks up from the
 *  folder it starts in and takes trust saved for that folder or for any
 *  folder above it; when a folder above is trusted it asks nothing, and
 *  saves nothing for the folder itself. */
function withFoldersAbove(keys: Set<string>, platform: NodeJS.Platform): Set<string> {
  const dirname = platform === 'win32' ? path.win32.dirname : path.posix.dirname
  const all = new Set<string>()
  for (const key of keys) {
    // A root is its own folder above, and a walk stops at a key already
    // taken (that key's folders above are taken too).
    for (let at = key; !all.has(at); at = projectKey(dirname(at), platform)) all.add(at)
  }
  return all
}

/** Does Claude Code's state file record folder trust accepted for one of
 *  `keys`? Only the value true counts. */
function trustAccepted(state: Record<string, unknown>, keys: Set<string>, platform: NodeJS.Platform): boolean {
  const projects = state.projects
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return false
  return Object.entries(projects).some(([key, entry]) =>
    keys.has(projectKey(key, platform)) &&
    !!entry && typeof entry === 'object' && (entry as Record<string, unknown>).hasTrustDialogAccepted === true)
}

/**
 * Has Claude CLI setup been done for the setup terminal's folder
 * (cliSetupFolder)? Asked at start-up when the version changed and nothing is
 * saved (renderer/onboarding/setup-handoff.ts): ready means the Claude CLI
 * Setup screen is not shown again. `folder` is the setup terminal's folder
 * unless one is handed in (the tests hand in a Windows install folder that is
 * not on the computer they run on). Ready on any one of:
 *
 * - The folder Claude Code makes under ~/.claude/projects/ for `folder`,
 *   named by the app's one rule (claudeProjectDirName).
 *   Claude Code makes it once a message is sent there.
 * - Folder trust accepted in Claude Code's state file (~/.claude.json,
 *   projects, hasTrustDialogAccepted true) for `folder` or for any folder
 *   above it. Claude Code saves that flag when Yes is chosen in a folder other
 *   than the home folder (the session helper's trust pre-seed writes the
 *   same flag): the Windows install folder. Its own trust check walks up from
 *   the folder it starts in, so when a folder above the install folder is
 *   already trusted it asks nothing there and saves nothing for the install
 *   folder itself (withFoldersAbove). That a Yes in the install folder saves
 *   the flag with no message sent is still to be seen on a Windows test
 *   machine.
 * - `folder` is the home folder, and that file says Claude Code's own
 *   first-run setup (sign-in included) is done (hasCompletedOnboarding true).
 *   Claude Code trusts the home folder for one session only: after Yes it
 *   records the folder with trust false and makes no project folder (seen on
 *   Linux with Claude Code 2.1.332). So a setup finished
 *   there with no message sent leaves nothing else, and the screen would
 *   otherwise come back on every new version on macOS and Linux.
 *
 * A computer where Claude Code has never run, for example one with no Claude
 * Code, has none of these. So a first run left at the Claude CLI step, or at
 * its full stop for a missing Claude Code, is not ready on the next start, and
 * the step is shown again on every platform; so is one left at Claude Code's
 * own sign-in in the home folder.
 *
 * Every signal is read where Claude Code keeps it by default: ~/.claude and
 * ~/.claude.json in the home folder (readHomeClaudeJson, account-identity.ts,
 * capped at its CLAUDE_JSON_MAX_BYTES). That assumes CLAUDE_CONFIG_DIR is not
 * set for the setup terminal, which runs with the app's own environment on
 * Windows and in the user's login shell on macOS and Linux. Where it is set,
 * Claude Code keeps both in that folder instead, and this check does not see
 * what it saves there. The app's other reads of ~/.claude.json do not follow
 * that variable either, so it is to be settled for all of them at once;
 * claudeConfigDirOf (providers/claude/clipboard-paste.ts) has the rule for
 * the app's own environment.
 *
 * Never throws: a projects path that is a file, or a state file that is not
 * there or does not read, answers as if that signal were not there. On
 * Windows a name that differs only in letter case still counts.
 */
export function isCliReady(folder: string = cliSetupFolder(), platform: NodeJS.Platform = process.platform): boolean {
  const expectedFolder = claudeProjectDirName(folder)
  if (fs.existsSync(path.join(homedir(), '.claude', 'projects', expectedFolder))) {
    logInfo(`[setup] CLI is ready — found Claude Code's project folder for the setup folder: ${expectedFolder}`)
    return true
  }
  const state = readHomeClaudeJson()
  const keys = projectKeys(folder, platform)
  if (state && trustAccepted(state, withFoldersAbove(keys, platform), platform)) {
    logInfo('[setup] CLI is ready — Claude Code records folder trust for the setup folder or a folder above it')
    return true
  }
  const atHome = [...projectKeys(homedir(), platform)].some((k) => keys.has(k))
  if (state && atHome && state.hasCompletedOnboarding === true) {
    logInfo('[setup] CLI is ready — Claude Code has finished its own setup, and the setup folder is the home folder')
    return true
  }
  logInfo(`[setup] CLI not ready — expected ${expectedFolder} in ~/.claude/projects/, or folder trust or Claude Code's own setup in ~/.claude.json`)
  return false
}

// Track CLI setup PTY
let cliSetupPty: pty.IPty | null = null
/** ADR-025: which start of the setup terminal is the current one. A start
 *  takes the next number before it awaits the first-start warm-up; a kill,
 *  or a newer start, moves it on. A start whose number is no longer the
 *  current one after the wait starts nothing: the setup screen that asked
 *  for it has closed it (Skip for now, Finish, Exit) or asked again. */
let cliSetupStart = 0

/** WP2: the CLI setup terminal runs Claude Code for as long as it is open, so
 *  it counts as Claude Code in use for the switch-off rule
 *  (provider-in-use.ts). It is registered in the same step as its launch
 *  check, and dropped when it exits or is killed. */
export function countCliSetupInUse(): number {
  return cliSetupPty ? 1 : 0
}

export function writeCliSetupPty(data: string): void {
  cliSetupPty?.write(data)
}

/** Ends the Claude Code setup terminal, and cancels a start still waiting on
 *  its first-start warm-up (it then starts nothing). The setup screen's own
 *  ways out (Skip for now, Finish, Exit, and its Close, which runs Exit) reach
 *  this through setup:killCliSetup. The app's quit teardown and the macOS
 *  last-window sweep (index.ts) call it directly, so a window closed any
 *  other way (Alt+F4, the taskbar, Cmd+Q, the red button) ends it too: before
 *  that, those routes left the terminal to process exit. Safe with nothing
 *  running, and safe twice: a running terminal is killed once, never again. */
export function killCliSetupPty(): void {
  cliSetupStart++
  if (!cliSetupPty) return
  noteKilledOutside(cliSetupPty) // a quit waits for its end too (QSTALL40)
  try {
    cliSetupPty.kill()
  } catch { /* already gone */ }
  cliSetupPty = null
  logInfo('[setup] CLI setup PTY killed')
}

/**
 * `beforeFirstAnswer`: setup:isComplete is the first thing the app's page asks at each start, and what it reads, saves or opens all comes after the
 * answer. index.ts hands in the check that the window hears keys (window-hears.ts, issue 816), which the answer waits for.
 */
export function registerSetupHandlers(beforeFirstAnswer: (event: IpcMainInvokeEvent) => Promise<void> = async () => {}): void {
  ipcMain.handle('setup:isComplete', async (event) => {
    await beforeFirstAnswer(event)
    return isSetupComplete()
  })

  ipcMain.handle('setup:getDefaultDataDir', async () => {
    const dir = getDataDirectory()
    logInfo(`[setup] IPC getDefaultDataDir returning: ${dir}`)
    return dir
  })

  ipcMain.handle('setup:selectDataDir', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Data Directory',
      defaultPath: getDataDirectory()
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('setup:setDataDir', async (_event, dataDir: string) => {
    return folderSaveAnswer(setDataDirectory(dataDir))
  })

  ipcMain.handle('setup:getDataDir', async () => {
    return getDataDirectory()
  })

  ipcMain.handle('setup:getResourcesDir', async () => {
    const dir = getResourcesDirectory()
    logInfo(`[setup] IPC getResourcesDir returning: ${dir}`)
    return dir
  })

  ipcMain.handle('setup:selectResourcesDir', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Resources Directory',
      defaultPath: getResourcesDirectory()
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('setup:setResourcesDir', async (_event, resourcesDir: string) => {
    return folderSaveAnswer(setResourcesDirectory(resourcesDir))
  })

  ipcMain.handle('setup:isCliReady', async () => {
    return isCliReady()
  })

  // Is the CLI INSTALLED at all? Distinct from isCliReady (which asks whether
  // Claude CLI setup has been done for the setup terminal's folder, and
  // answers "no" identically for "missing binary" and "binary present, setup
  // not done yet"). First-run setup hard-stops on this one. Fail CLOSED: a
  // probe that throws reports "not installed" with the reason, and the step
  // offers Retry.
  // ASYNC and coalescing since the 2026-09-01 adversarial pass: the probe used
  // to be `execFileSync`, so this ungated renderer channel blocked the main
  // process for up to 24s (three sequential 8s probes) on demand. `probeClaudeCli`
  // now runs on the event loop and collapses overlapping calls onto one probe;
  // this handler must AWAIT it so a rejection still lands in the catch below
  // rather than escaping as an unhandled rejection.
  // Owner decision D4 (2026-10-10): every probe here is one the setup screen
  // asked for (on entry, Retry, the check after its install ends), so on
  // Windows this process's PATH is brought up to date from the registry
  // first (windows-path-refresh.ts: folders appended, never dropped), and a
  // Claude Code installed since the app started is found without a restart.
  // A probe that still finds nothing says what helps (install-folder-path.ts):
  // Anthropic's installer put claude in its own folder, which PATH does not
  // name (Windows: Add it to PATH for me; macOS and Linux: the shell line),
  // or a restart would help. Display text only.
  ipcMain.handle('setup:probeCli', async () => {
    try {
      const found = await afterPathRefresh(probeClaudeCli)
      if (found.installed) return found
      let pathHint: PathHintView | undefined
      try { pathHint = await pathHintFor('claude') } catch { pathHint = undefined }
      return pathHint ? { ...found, pathHint } : found
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      logInfo(`[setup] Claude CLI probe failed: ${message}`)
      return { installed: false, probe: `probe failed: ${message}` }
    }
  })

  ipcMain.handle('setup:spawnCliSetup', async (event, cols: number, rows: number) => {
    // WP2: this terminal runs Claude Code itself (its folder-trust prompt), so
    // it is refused while Claude Code is off, before anything is spawned
    // (provider-launch-gate.ts). The renderer skips this step then anyway
    // (skipsClaudeCliSetup); this is the authority behind it. Answered, so
    // the setup terminal says why. Loaded lazily: config-manager imports this
    // module, and the gate's accounts graph imports config-manager.
    const { providerLaunchRefusal } = await import('../provider-launch-gate')
    const refused = providerLaunchRefusal('claude')
    if (refused) return { refused }
    // A terminal the slot still holds (the screen was left and opened again)
    // is ended as this start is made, so there is only ever one. Ending it
    // raises cliSetupStart, so this start takes its own number after it.
    killCliSetupPty()
    const thisStart = ++cliSetupStart
    const sessionId = '__cli_setup__'
    // The folder isCliReady asks about on a later start.
    const cwd = cliSetupFolder()

    // Windows, when no Claude Code is known for this PATH right now (no walk
    // of it in the last minute found one): PATH is walked first, off the
    // event loop, the walk a session's launch waits for and for as long
    // (claude-launch-walk.ts). So a Claude Code installed a moment ago
    // is the one this terminal starts, and the resolution below reads that
    // walk's answer instead of walking PATH in place. Not waited for when an
    // answer is kept, or off Windows.
    if (claudeLaunchWalkPending(false)) {
      await awaitClaudeLaunchWalk(false)
      // The walk can take seconds (a PATH folder that does not answer).
      // Closed, or asked for again, meanwhile: this start makes no terminal
      // and warms nothing up, as after the warm-up below.
      if (thisStart !== cliSetupStart) {
        logInfo('[setup] CLI setup PTY not started: the setup terminal was closed while Claude Code was looked for')
        return null
      }
      // Claude Code switched off meanwhile: refused before anything of it
      // runs (the warm-up below starts it once).
      const offAfterWalk = providerLaunchRefusal('claude')
      if (offAfterWalk) return { refused: offAfterWalk }
    }
    const { cmd } = resolveClaudeForPty()

    // Once the before-quit teardown has run, no setup terminal starts, on any
    // platform (quit-hold.ts): the start is never answered. On Windows the
    // warm-up below holds it too; on macOS and Linux nothing else would.
    const held = quitHold<null>('the Claude Code setup terminal')
    if (held) return held

    // This start's own terminal: what it says, its exit and the typed line are
    // passed on only while the slot still holds it.
    let term: pty.IPty
    // The log line names what this terminal runs on each platform.
    if (process.platform === 'win32') {
      // ADR-025: straight after an install this is often the first start of
      // a new claude.exe, which holds the start call while the OS checks the
      // new program. That first start runs off the main thread first: the
      // Claude Code main resolved above (nothing the renderer sent), with
      // Claude's --version environment. A pre-start, never a gate.
      await warmFirstStart(cmd, () => ({ env: claudeVersionRunEnv(process.env, 'win32') }))
      // Closed, or asked for again, while the warm-up ran: a kill then found
      // no terminal to end, so this start must not make one (it would run
      // hidden, and count as Claude Code in use, until the app quits). The
      // screen that asked has gone, so there is nothing to say.
      if (thisStart !== cliSetupStart) {
        logInfo('[setup] CLI setup PTY not started: the setup terminal was closed while its first start was prepared')
        return null
      }
      // The launch check again, in the same step as the start: Claude Code
      // may have been switched off while the warm-up ran.
      const offNow = providerLaunchRefusal('claude')
      if (offNow) return { refused: offNow }
      // Windows: spawn claude directly; a program it starts by a bare name is
      // found only in the folders PATH names (setupTerminalEnv).
      logInfo(`[setup] Spawning CLI setup PTY: ${cmd} in ${cwd}`)
      term = timedStart(cmd, () => watchPtyStart({ start: 'setup' }, () => pty.spawn(cmd, [], {
        name: 'xterm-256color',
        cols: cols || 100,
        rows: rows || 20,
        cwd,
        env: setupTerminalEnv(process.env as Record<string, string>),
      })))
    } else {
      // macOS/Linux: spawn interactive login shell so PATH includes Homebrew etc.
      // The platform is passed explicitly and is the same source as the gate above.
      const shell = defaultLoginShell(process.env, process.platform)
      logInfo(`[setup] Spawning CLI setup PTY: ${shell} -l in ${cwd}, then claude by name`)
      term = timedStart(shell, () => watchPtyStart({ start: 'setup' }, () => pty.spawn(shell, ['-l'], {
        name: 'xterm-256color',
        cols: cols || 100,
        rows: rows || 20,
        cwd,
        env: process.env as Record<string, string>,
      })))
      // Send the claude command after a brief delay for shell init. The
      // user's own login shell runs this terminal and finds Claude Code by
      // name; with fish or PowerShell 7.3 or later that is the Claude Code the
      // CLI check found in the PATH it reports.
      setTimeout(() => {
        if (cliSetupPty === term) term.write('claude\r')
      }, 500)
    }
    cliSetupPty = term

    // P3.15 round 4 (P2): an error on this terminal's input (the user types
    // into it) or output never quits the app; it ends on its own exit.
    guardPtyIo(term, (side, err) => logInfo(`[setup] CLI setup PTY ${side} failed (${stripSpoofableText(String(err?.code ?? err?.message ?? err), 120)})`))

    const win = BrowserWindow.fromWebContents(event.sender)

    // Through the one output pipeline (session-output.ts), with the window
    // check every tab's output gets. Not a session, so `observed: false`: no
    // Services row counts it (no view of it reports a count, and nothing would
    // ever end the row), and it has no Watchdog or run screen. It has no
    // generation of a session's either: what it says and its exit are passed on
    // only while the slot holds this terminal.
    const setupOutput: SessionOutputRoute = { observed: false }
    term.onData((data) => { if (cliSetupPty === term) emitSessionOutput(win, sessionId, data, setupOutput) })

    // An earlier terminal's exit, which node-pty reports after the kill, must
    // not drop a newer one from the slot (the quit teardown, killCliSetupPty,
    // could not reach it then) or tell the screen that terminal ended.
    term.onExit(({ exitCode }) => {
      logInfo(`[setup] CLI setup PTY exited with code ${exitCode}`)
      if (cliSetupPty !== term) return
      cliSetupPty = null
      // #870: a start that did not connect says why in this terminal, before its exit.
      sayStartFailure(term, (chunk) => emitSessionOutput(win, sessionId, chunk, setupOutput), 'Close the app and open it again to try again.')
      if (win && !win.isDestroyed()) {
        win.webContents.send(`pty:exit:${sessionId}`, exitCode)
      }
    })

    return sessionId
  })

  ipcMain.handle('setup:killCliSetup', async () => {
    // Also a start still waiting on its warm-up: it then starts nothing.
    killCliSetupPty()
    return true
  })
}
