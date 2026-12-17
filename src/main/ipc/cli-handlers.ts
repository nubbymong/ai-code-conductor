/**
 * `claude` CLI probes + the help-workspace stager. Lifted out of `index.ts`
 * (2.1.1) as a pure move; called from inside the once-guarded
 * registerMainWindowIpc() block, never per window.
 */
import { ipcMain, app } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolveClaudeForPty } from '../pty-manager'
import { spawnClaudeHeadless } from '../claude-headless'
import { parseClaudeVersion } from '../sentinel/sentinel-version'
import { ensureHelpWorkspace, prepareHelpWorkspaceAhead } from '../help-workspace'
import { startWorkOffThreadOnly } from '../start-off-thread'
import { getResourcesDirectory } from './setup-handlers'
import { loginShellWithOwnPath, shFamilyLoginShell } from '../login-shell'
import { checkClaudeOnWindowsAsync, claudeInLoginShellPathAsync } from '../claude-cli-probe'
import { warmPickerNodeOnWindows } from '../spawn-claude-command'
import { awaitClaudeLaunchWalk } from '../claude-launch-walk'
import { claudeStartLookupSettled, CLAUDE_START_LOOKUP_WAIT_MS } from '../claude-start-lookup'
import { logInfo } from '../debug-logger'
import { IPC } from '../../shared/ipc-channels'
import { providerProbeRefusal } from '../provider-launch-gate'

/** The check's wait for the start's look for Claude Code ended at its bound:
 *  said once for the run, not once per check. */
let startWaitBoundLogged = false

export function registerCliHandlers(): void {
  // Off Windows, a login shell outside the sh family is asked once at start
  // for the PATH it builds, off the event loop, so the first Claude session
  // finds the answer ready (claudeInLoginShellPathForLaunch); the check below
  // keeps it fresh. Nothing is asked on Windows or of a sh-family shell.
  void claudeInLoginShellPathAsync(process.env, process.platform).catch(() => null)
  // Windows: claude.exe, claude.cmd, claude.bat (claude-cli-probe.ts
  // CLAUDE_WINDOWS_NAMES), found in-process in PATH's folders
  // macOS/Linux: what a Claude session's launcher will run (claude-cli-probe.ts
  // claudeInLoginShellPathAsync, else `which` in the launcher's login shell)
  ipcMain.handle(IPC.CLI_CHECK, async (): Promise<boolean | null> => {
    // Async (not sync): this runs every 30s for the app's lifetime from
    // BottomBar, so a synchronous probe would stall PTY data delivery to
    // every terminal in lockstep. true: found; false: asked and not there;
    // null (2.1.3-beta.40): could not tell, which is not a not-found. On
    // Windows that is a walk that found none and a PowerShell profile that
    // gave no answer, until the retry of that question has failed too (then
    // false: nothing is left to ask); elsewhere a login shell that gave none
    // (it was stopped at its limit, or did not start: the user's own shell
    // outside the sh family, or the sh-family shell's `which`), or any
    // failure that is not a status the shell answered with. The bar keeps what
    // its dot shows on a null and asks again at the next poll.
    const execFileAsync = promisify(execFile)
    let ownShellSilent = false
    try {
      if (process.platform === 'win32') {
        // First, at start: the bar asks as soon as it mounts, before this
        // process's PATH has been brought up to date from the registry, and
        // the folder that holds claude.exe is often only there. Walking the
        // PATH main was started with answered "not found" for a Claude Code
        // that was installed, and the bar held that answer for 30 s. So the
        // check waits for the start's own look for Claude Code
        // (claude-start-lookup.ts: its walk and, when that finds none, the PATH
        // refresh and the first lookup), at most that wait's own bound, and
        // walks after it. At once when it has ended, when its deadline has
        // passed, when Claude Code was found by the start's first walk, and
        // when nothing started it; a refresh that fails or never ends never
        // holds the answer past the bound. Off Windows this is not needed:
        // the launcher's login shell builds its own PATH on every ask, and
        // nothing is refreshed from the registry.
        await claudeStartLookupSettled(CLAUDE_START_LOOKUP_WAIT_MS, (waitMs) => {
          if (startWaitBoundLogged) return
          startWaitBoundLogged = true
          logInfo(`[cli] The check waited ${waitMs / 1000} s for the start's look for Claude Code (PATH from the registry) and walks the PATH there is`)
        })
        // The same PATH walk the launch uses (claude-cli-probe.ts
        // CLAUDE_WINDOWS_NAMES, in that order), one stat at a time off the
        // event loop. Its answer is what the next launch uses while it is
        // recent (findClaudeOnWindows). No process is started unless the walk
        // finds none and the PowerShell profile has no current answer
        // (claude-cli-probe.ts claudeFromPowerShellProfile): then Windows
        // PowerShell is asked once, and its answer is kept (a question with
        // no answer to go by is null here, not false).
        // Beside it, node.exe, which runs a fresh session's resume list, is
        // looked for the same way, so the next launch reads that answer and
        // walks no PATH itself (spawn-claude-command.ts pickerNodeFound). Not
        // awaited: this answer never waits for it.
        void warmPickerNodeOnWindows(process.env)
        return await checkClaudeOnWindowsAsync(process.env)
      } else {
        // A login shell outside the sh family: Claude Code in the PATH it
        // builds, which the launcher carries and names. Otherwise, or when it
        // is not there, the launcher's own sh-family login shell, to pick up
        // Homebrew/nvm PATH entries. The platform is passed explicitly and is
        // the same source as the gate above.
        if (loginShellWithOwnPath(process.env, process.platform)) {
          const own = await claudeInLoginShellPathAsync(process.env, process.platform)
          if (own?.claude) return true
          // The user's own shell gave no answer (null: stopped at its limit, or
          // did not start), as against one that answered with a PATH that has no
          // Claude Code or with no PATH at all: a `which` below that misses is
          // then no answer to go by either, not a not-found.
          ownShellSilent = own === null
        }
        const shell = shFamilyLoginShell(process.env, process.platform)
        await execFileAsync(shell, ['-l', '-c', 'which claude'], { encoding: 'utf-8', timeout: 5000 })
        return true
      }
    } catch (err) {
      // `which` exiting with a status is the shell's answer: not there, unless
      // the user's own shell had given none. A shell stopped at the limit (killed,
      // no status) or one that did not start (a code that is a name, ENOENT) gave none.
      const e = err as { code?: unknown; killed?: unknown } | null
      return typeof e?.code === 'number' && e.killed !== true && !ownShellSilent ? false : null
    }
  })

  // Onboarding "Find Claude": the resolved claude binary path (no command run).
  // On Windows, when no Claude Code is known for this PATH right now (no walk
  // of it in the last minute found one), PATH is walked first, off the event
  // loop, the walk a session's launch waits for and for as long
  // (claude-launch-walk.ts). So a Claude Code installed a moment ago is shown
  // at once, as the check beside this one shows it, and the resolution below
  // reads that walk's answer instead of walking PATH in place. At once when
  // an answer is kept, and off Windows.
  ipcMain.handle(IPC.CLI_PATH, async () => {
    try {
      await awaitClaudeLaunchWalk(false)
      return resolveClaudeForPty()?.cmd ?? null
    } catch {
      return null
    }
  })

  // Onboarding "Find Claude": run `claude --version` on demand (user-approved).
  // WP2: it runs the Claude CLI, so not while Claude Code is switched off:
  // the answer says why instead (the consent card shows it).
  ipcMain.handle(IPC.CLI_VERSION, async () => {
    const refused = providerProbeRefusal('claude')
    if (refused) return { refused }
    try {
      const res = await spawnClaudeHeadless(['--version'], 10000)
      return parseClaudeVersion(res.stdout) ?? parseClaudeVersion(res.stderr) ?? null
    } catch {
      return null
    }
  })

  // "Ask Command Center": stage (refresh) the help workspace and return its
  // path; the renderer launches a normal Claude session with this cwd so the
  // CLAUDE.md + app-knowledge.md docs prime the session.
  // 2.1.3-beta.35: once main has armed it (Windows), the
  // folder is made ready off the main thread first, and the check that
  // follows runs no icacls on it (a folder not made ready is refused: null).
  ipcMain.handle(IPC.HELP_WORKSPACE, async () => {
    try {
      const resourcesDir = getResourcesDirectory()
      if (startWorkOffThreadOnly()) {
        await prepareHelpWorkspaceAhead(resourcesDir, { appVersion: app.getVersion() })
        return ensureHelpWorkspace(resourcesDir, { appVersion: app.getVersion(), atSessionStart: true })
      }
      return ensureHelpWorkspace(resourcesDir, { appVersion: app.getVersion() })
    } catch {
      return null
    }
  })
}
