import { ipcMain, app, dialog } from 'electron'
import * as path from 'path'
import * as fs from 'fs'
import { checkForUpdatesOnDemand, markUpdateInstalled, getProjectRootPath, setSourcePathInRegistry, hasSourcePath, isPackagedApp, isStoreBuild } from '../update-watcher'
import { checkGitHubRelease, downloadGitHubRelease, prepareLinuxAppImageUpdate, isPathOnNoexecMount, InstallerIntegrityError, stillMatchesDigest, createInstallerDir } from '../github-update'
import { killAllPty } from '../pty-manager'
import { noteUpdateHandOver } from '../conductor-mcp-server'
import { keptThroughThisUpdate, localHandoverOutcomes, releaseHeldTerminalsForUpdate, reclaimReleasedTerminals, sessionsKeptThroughUpdate } from '../session-helper/app-wiring'
import { sayStep } from '../app-steps'
import { keptRemoteSessions } from '../sessions/quit-count'
import { startDetached, type DetachedStart } from '../detached-start'
import { updaterInstallerArguments } from '../installer-arguments'
import { APP_NAME } from '../../shared/app-name'
import type { AppStep } from '../../shared/app-steps'
import { machineSystems, remoteHelperLiveness, restoredTabStanding } from '../remote-helper/index'
import { handoverOutcomes, holdersGone, readOnce, savedSshOf } from '../update-handover'
import { credentialReader } from '../credential-store'
import { IPC } from '../../shared/ipc-channels'
import { noKeptTabs, updateKeepTabsFrom, type UpdateKeepTabs } from '../../shared/update-keep'
import { handoverTabsFrom, type HandoverOutcome } from '../../shared/update-handover'
import { hardExitTeardown } from '../hard-exit'
import { killedEndsWait } from '../sessions/process-gone'
import { expandArtifactName } from '../artifact-name'
import { logInfo, logError } from '../debug-logger'
import { hardenDirsAheadOfExit } from '../account-profiles'
import { getConfigDir, readConfig } from '../config-manager'
import { knownUpdateCheckFailure, updateCheckFailureOf, type UpdateCheckResult } from '../../shared/update-check'

/** How long an update's install waits for CONFIG's hardening ahead (2.1.3-beta.34). */
const UPDATE_HARDEN_AHEAD_MS = 4_000

type Release = NonNullable<Awaited<ReturnType<typeof checkGitHubRelease>>>

/** The release the newest GitHub check offered, for update:getVersion. Display
 *  only: the install path downloads what its own re-check answers, never this,
 *  so an offer from an earlier channel or an earlier check cannot be installed.
 */
let cachedRelease: Release | null = null

/** The newest GitHub check started. Two can be out at once (the check on a
 *  channel change, #455, and a scheduled or Check now one), and the one asked
 *  on the earlier channel can answer last. */
let newestCheck: Promise<Release | null> = Promise.resolve(null)

function startCheck(): Promise<Release | null> {
  const mine: Promise<Release | null> = checkGitHubRelease().then((release) => {
    // Only the newest check started writes the cache, and a check that finds
    // nothing clears it. A check that throws (it could not ask GitHub,
    // UpdateCheckFailedError) leaves it: nothing installs from it.
    if (mine === newestCheck) cachedRelease = release
    return release
  })
  newestCheck = mine
  return mine
}

/** Asks GitHub for the newest release on the saved channel. A check that a
 *  newer one overtook answers with the newer one's answer, so its caller is not
 *  told of an offer the cache no longer holds. */
async function checkInOrder(): Promise<Release | null> {
  let run = startCheck()
  for (;;) {
    try {
      const release = await run
      if (run === newestCheck) return release
    } catch (err) {
      if (run === newestCheck) throw err
    }
    run = newestCheck
  }
}

/** The reset time (seconds since 1970) of the hourly limit this run has already
 *  said, so the limit is said once per reset time and not once per check. */
let limitSaidFor: number | null = null

/**
 * What update:check writes when a check fails (2.1.3-beta.40). A check that
 * could not ask GitHub (the updater's UpdateCheckFailedError, with one of the
 * fixed reasons) is an expected outcome, not a fault: ONE info line with its
 * reason. The hourly limit is said once per reset time. Any other error is a
 * fault and stays an error line. Only the level and the count change; the
 * answer the Settings page gets is the same.
 */
function noteCheckFailed(err: unknown): void {
  const known = knownUpdateCheckFailure(err)
  if (!known) {
    logError('[update] GitHub check failed:', err)
    return
  }
  if (known.reason === 'rate-limited' && known.resetAt !== null) {
    if (limitSaidFor === known.resetAt) return
    limitSaidFor = known.resetAt
    logInfo(`[update] The update check could not ask GitHub (rate-limited: the hourly limit resets at ${new Date(known.resetAt * 1000).toISOString()})`)
    return
  }
  logInfo(`[update] The update check could not ask GitHub (${known.reason})`)
}

/** Reentrancy latch for update:installAndRestart — see the handler. */
let updateInProgress = false

/** Whether an update lets go of the held sessions before its kill (plan
 *  section B2): Windows only; macOS and Linux end them. The install path and
 *  the update dialog's count both ask this. */
const releasesHeldSessions = (): boolean => process.platform === 'win32'

export function registerUpdateHandlers(): void {
  // 2.1.3-beta.36 (lane RNU): answers an UpdateCheckResult
  // (shared/update-check), not a boolean. A check that could not ask GitHub
  // (checkGitHubRelease rejects) is `failed` with its reason, never `none`, so
  // Settings no longer shows Up to date when nothing was checked.
  ipcMain.handle('update:check', async (): Promise<UpdateCheckResult> => {
    // Store builds are updated by the Store. Report "no update" so the UI never
    // offers one — the download path could not run the installer from inside the
    // package container, and a self-updating Store app fails certification.
    if (isStoreBuild()) {
      logInfo('[update] Store build — updates are handled by the Microsoft Store')
      return { state: 'none' }
    }

    // In dev mode, check the local source watcher first (live-reload workflow).
    // In production, always go straight to GitHub.
    if (!isPackagedApp()) {
      const localUpdate = await checkForUpdatesOnDemand()
      if (localUpdate) return { state: 'available' }
    }

    try {
      return (await checkInOrder()) ? { state: 'available' } : { state: 'none' }
    } catch (err) {
      noteCheckFailed(err)
      return { state: 'failed', reason: updateCheckFailureOf(err) }
    }
  })

  // The offered version as the user reads it, prerelease part kept
  // (2.1.3-beta.11, 2.1.3-rc.1, 2.1.3), for Settings and the footer's Update
  // pill. It used to be the base version, so a beta offer read as the stable
  // release. Display only: nothing compares it.
  ipcMain.handle('update:getVersion', async () => {
    return cachedRelease?.displayVersion || cachedRelease?.version || null
  })

  // The update dialog's kept tabs. Which of the open local
  // tabs the renderer names (by kind) an update now would keep running, by
  // the rule the install below lets go of held sessions by
  // (releasesHeldSessions, then the session helper's own rule). Read-only:
  // nothing is let go of, written or started. Only ids the window named go
  // back, and no path. The question is read through updateKeepTabsFrom, so a
  // malformed one is a question about no tab.
  ipcMain.handle(IPC.UPDATE_SESSIONS_KEPT, async (_event, tabs?: unknown): Promise<UpdateKeepTabs> => {
    if (!releasesHeldSessions()) return noKeptTabs()
    try {
      return sessionsKeptThroughUpdate(updateKeepTabsFrom(tabs))
    } catch (err) {
      logError('[update] The sessions an update keeps could not be named:', err)
      return noKeptTabs()
    }
  })

  // 2.1.3-beta.34 (lane UH): the restore
  // notice after an update the user chose Keep running for. What came of each
  // tab the restore brought back (update-handover.ts): the session helper's
  // kept and stopped sessions here, where each SSH tab stands, asked with its
  // saved config, and for a tab with the mark whether its machine's session
  // helper still holds its session (list mode, one exec for each machine,
  // the exec a tab's start runs). Nothing is started, ended or asked of the
  // user (the machines are read as an SSH spawn reads them). An id, an
  // outcome and a reason key go back; no config, path or secret (a saved
  // password is read as whether one is saved). The list is read through
  // handoverTabsFrom, so a malformed one names no tab. The configs, the
  // credentials file and the machines added are each read once for the
  // whole list, not once for each tab, and only when an SSH tab asks.
  ipcMain.handle(IPC.UPDATE_RESTORE_OUTCOMES, async (_event, tabs?: unknown): Promise<HandoverOutcome[]> => {
    try {
      const configs = readOnce(() => readConfig('configs'))
      const credentials = readOnce(credentialReader)
      const systems = readOnce(machineSystems)
      return await handoverOutcomes(handoverTabsFrom(tabs), {
        local: localHandoverOutcomes,
        savedSsh: (configId) => savedSshOf(configId, { configs, saved: (key) => credentials()(key) !== null, systems }),
        standing: restoredTabStanding,
        gone: (marked) => holdersGone(marked, remoteHelperLiveness),
      })
    } catch (err) {
      logError('[update] What came of the restored tabs could not be read:', err)
      return []
    }
  })

  ipcMain.handle('update:hasSourcePath', async () => {
    return hasSourcePath()
  })

  ipcMain.handle('update:getSourcePath', async () => {
    return getProjectRootPath()
  })

  ipcMain.handle('update:setSourcePath', async (_event, sourcePath: string) => {
    return setSourcePathInRegistry(sourcePath)
  })

  ipcMain.handle('update:selectSourcePath', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: `Select ${APP_NAME} Source Directory`,
      message: `Select the folder containing the ${APP_NAME} source code (with package.json)`
    })
    if (result.canceled || result.filePaths.length === 0) return null

    const selectedPath = result.filePaths[0]
    const packageJson = path.join(selectedPath, 'package.json')
    if (!fs.existsSync(packageJson)) {
      return { error: 'Selected folder does not contain package.json' }
    }

    setSourcePathInRegistry(selectedPath)
    return { path: selectedPath }
  })

  ipcMain.handle('update:installAndRestart', async (_event, choice?: unknown) => {
    // Belt and braces with the update:check gate above: nothing should be able to
    // reach here in a Store build, but a scripted invoke bypasses the UI, and
    // running an NSIS installer from inside the package container would fail in a
    // confusing way rather than a clear one.
    if (isStoreBuild()) {
      logInfo('[update] Refusing self-install — this copy is managed by the Microsoft Store')
      throw new Error('This copy is installed from the Microsoft Store, which manages its own updates.')
    }

    // ipcMain.handle serialises nothing. Two concurrent runs each prune the
    // staging root keeping only THEIR OWN directory, so each deletes the other's
    // in-flight installer. The renderer latches on `isUpdating`, but that is one
    // frame of protection and a scripted invoke has none.
    if (updateInProgress) {
      logInfo('[update] Ignoring a second install request — one is already running')
      throw new Error('An update is already in progress.')
    }
    updateInProgress = true
    // 2.1.3-beta.42 (WAIT42 PR 5): the installer's start is made by a worker thread, and a second update must not start while the first
    // start has not answered (a second Setup). So the latch is let go of when the start is over (it answered, or its thread is gone),
    // which is at once for every start that answers, and only later for one that did not answer within its limit.
    let started: DetachedStart | null = null
    const times = stepTimes()
    try {
      // Section B3: only "Close sessions" on the update dialog sends
      // { discarded: true }; anything else sent, or nothing, is Save.
      const discarded = typeof choice === 'object' && choice !== null && (choice as { discarded?: unknown }).discarded === true
      return await runInstallAndRestart(discarded, (start) => { started = start }, times)
    } finally {
      // An update that ended before the launch (the check, the download, the digest) logs its times here: the same one line, once.
      times.log('failed')
      const start = started as DetachedStart | null
      if (start === null || start.isOver()) {
        updateInProgress = false
      } else {
        // The error box is shown (or is about to be) and this call is over, but the worker has not said its last word.
        void start.over.then((how) => {
          logInfo(`[update] The installer's start answered after the error box (${how}); a later update may run`)
          updateInProgress = false
        })
      }
    }
  })

  /** The time each step of an update took, logged as ONE line when the update ends (started, or failed), so the next real update gives the numbers. */
  function stepTimes() {
    const took: Record<'check' | 'download' | 'digest' | 'hand-over' | 'start', number> = { check: 0, download: 0, digest: 0, 'hand-over': 0, start: 0 }
    let logged = false
    return {
      took,
      timed: async <T>(name: keyof typeof took, run: () => Promise<T>): Promise<T> => {
        const began = Date.now()
        try { return await run() } finally { took[name] += Date.now() - began }
      },
      log: (outcome: string): void => {
        if (logged) return
        logged = true
        logInfo(`[update] step times (${outcome}): ${(Object.keys(took) as Array<keyof typeof took>).map((k) => `${k} ${took[k]} ms`).join(', ')}`)
      },
    }
  }

  async function runInstallAndRestart(discarded: boolean, holdLatch: (start: DetachedStart) => void, times: ReturnType<typeof stepTimes>): Promise<boolean> {
    logInfo('[update] Starting update...')

    // 2.1.3-beta.42 (WAIT42 PR 5, #823): the cover of the window says each step of the update, and each step is said BEFORE its work starts, so
    // a main process that is then held still has the right word on screen (the cover's light moves in the window's own process). The same
    // step said twice in a row is said once. A word on a cover never fails an update: sayStep answers false and throws nothing.
    let lastStep = ''
    const say = (step: AppStep): void => {
      const key = JSON.stringify(step)
      if (key === lastStep) return
      lastStep = key
      sayStep(step)
    }
    // The time each step took: stepTimes() above, made by the handler, which logs the one line when the update ends (here when it started, or
    // in its finally for every other end).
    const { took, timed } = times
    const logTimes = times.log

    let installerPath: string | null = null
    // SHA-256 of the installer as verified at download time, kept so it can be
    // re-checked immediately before exec (#111). Null for the dev-only local
    // build path, which has no manifest to check against.
    let verifiedSha256: string | null = null

    // 1. Ask GitHub again, on the channel saved now. Only this answer is
    // installed: the offer the user clicked may be from an earlier channel or
    // an earlier check, so a re-check that finds nothing, or fails, installs
    // nothing from GitHub.
    let latestRelease: Release | null = null
    say({ step: 'checking-release' })
    try {
      latestRelease = await timed('check', () => checkInOrder())
      if (latestRelease) {
        logInfo(`[update] Latest GitHub release: v${latestRelease.displayVersion || latestRelease.version} (channel: ${latestRelease.channel})`)
      } else {
        logInfo('[update] GitHub re-check found no release to install')
      }
    } catch (err) {
      logInfo(`[update] GitHub re-check failed, so nothing is installed from GitHub: ${err}`)
    }

    // 2. Download from GitHub if the re-check found a release
    if (latestRelease?.installerName && latestRelease?.tagName) {
      logInfo(`[update] Downloading from GitHub: ${latestRelease.installerName}`)
      try {
        say({ step: 'downloading', done: 0, total: null })
        const verified = await timed('download', () => downloadGitHubRelease(
          latestRelease!.tagName,
          latestRelease!.installerName!,
          latestRelease!.installerUrl,
          {
            // The bytes read so far, and the length the server gave where it is a length the window will take (a whole number, at least 1,
            // not less than what was read): otherwise none, and the cover only says the megabytes read.
            onProgress: (done, total) => say({ step: 'downloading', done, total: total !== null && total >= 1 && done <= total ? total : null }),
            onDigest: () => say({ step: 'checking-download' }),
          },
        ))
        if (verified) {
          installerPath = verified.path
          verifiedSha256 = verified.sha256
        }
      } catch (err) {
        // An integrity failure is NOT "installer not found" (#111). Surfacing it
        // as a network problem sends the user to re-click forever and blame
        // their connection, and on a genuine tamper event gives them no signal
        // at all.
        //
        // Adversarial review found the rethrow alone was inert: EVERY renderer
        // path swallows the error (console.error or a bare state reset), and
        // there is no toast component -- so the user saw the "Updating..."
        // overlay vanish and nothing else. showErrorBox is the one channel that
        // cannot be dropped on the way out.
        logError(`[update] ${(err as Error).message}`)
        try {
          if (err instanceof InstallerIntegrityError) {
            dialog.showErrorBox('Update blocked - integrity check failed', err.message)
          } else {
            // NOT an integrity failure: a staging failure (disk full, unwritable
            // data directory, a redirected staging root) or a network error. It
            // still has to reach the user, and this is the only channel that
            // does -- the rethrow escapes before the launch try/catch below, and
            // every renderer call site swallows it. Reporting a storage problem
            // as a tamper event was wrong; reporting it as nothing at all is
            // worse (#174 adversarial review, rounds 2 and 3).
            dialog.showErrorBox('Update could not be downloaded', (err as Error).message)
          }
        } catch { /* never let the dialog itself break the flow */ }
        throw err
      }
    }

    // 3. Dev-only fallback: look for a locally-built installer in the source folder.
    // Mirrors electron-builder's `artifactName` (package.json build.*):
    //   Windows: AI-Code-Conductor-${version}.exe
    //   macOS:   build.mac.artifactName read from package.json and expanded
    //            as electron-builder does (expandArtifactName, this Mac's arch)
    //            (AICodeConductor-${version}-macosNN.dmg), then the earlier
    //            AI-Code-Conductor-${version}-mac.dmg
    // Checks both a `-latest` convenience file and the versioned file, in both
    // repo root and `dist/`. The legacy brand names are still probed LAST so a
    // dist/ left over from before the rename keeps working locally; they cost
    // nothing but an existsSync and this path never runs in a packaged build.
    if (!installerPath && !isPackagedApp()) {
      const projectRoot = getProjectRootPath()
      if (projectRoot) {
        const isMac = process.platform === 'darwin'
        const ext = isMac ? '.dmg' : '.exe'
        const macSuffix = isMac ? '-mac' : ''
        const brands = ['AI-Code-Conductor', 'ClaudeCommandCenter']
        const candidates: string[] = []
        for (const brand of brands) {
          candidates.push(
            path.join(projectRoot, `${brand}-latest${macSuffix}${ext}`),
            path.join(projectRoot, 'dist', `${brand}-latest${macSuffix}${ext}`),
          )
        }
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'))
          const macTemplate: unknown = pkg?.build?.mac?.artifactName
          const macName = isMac && typeof macTemplate === 'string'
            ? expandArtifactName(macTemplate, { version: String(pkg.version), ext: 'dmg', arch: process.arch })
            : null
          if (macName) {
            candidates.push(path.join(projectRoot, macName), path.join(projectRoot, 'dist', macName))
          }
          for (const brand of brands) {
            candidates.push(
              path.join(projectRoot, `${brand}-${pkg.version}${macSuffix}${ext}`),
              path.join(projectRoot, 'dist', `${brand}-${pkg.version}${macSuffix}${ext}`),
            )
          }
        } catch { /* fall through */ }

        const src = candidates.find((p) => fs.existsSync(p))
        if (src) {
          // Same private staging directory as a real download (#174), not
          // ~/Downloads. This path is dev-only, but it ends in the same
          // spawn-with-elevation, so it gets the same directory -- and the same
          // guard, so a staging failure reads as "installer not found" below
          // rather than an unhandled ENOENT the renderer silently swallows.
          try {
            const stageDir = createInstallerDir()
            const dest = path.join(stageDir, path.basename(src))
            fs.copyFileSync(src, dest)
            installerPath = dest
            logInfo(`[update] Copied local installer to ${dest}`)
          } catch (err) {
            logError('[update] Could not stage the local installer:', err)
          }
        }
      }
    }

    if (!installerPath || !fs.existsSync(installerPath)) {
      const msg = 'Installer not found. Check your internet connection or update channel.'
      logError('[update] ' + msg)
      try { dialog.showErrorBox('Update could not be downloaded', msg) } catch { /* ignore */ }
      throw new Error(msg)
    }

    logInfo(`[update] Found installer: ${installerPath}`)

    // Re-hash immediately before the point of no return. Verification happened
    // at download time, but the file then sits on disk while we kill every PTY
    // -- tens of ms to seconds. The installer runs with `allowElevation`, so a
    // local process that wins that race gains admin on a UAC prompt the user is
    // already expecting. Costs ~1s for 150 MB and shrinks the window to
    // microseconds (#111). #174 did NOT make this redundant: the attacker in
    // that model runs as the user, so it does not have to guess the staging
    // directory -- it can watch the root and see it appear. This re-hash is the
    // control of record for the race; #174 removed the drive-by variant.
    if (verifiedSha256) {
      say({ step: 'checking-download' })
      if (!await timed('digest', () => stillMatchesDigest(installerPath!, verifiedSha256!))) {
        const msg = `${path.basename(installerPath)} changed on disk after it was verified. `
          + 'Aborting the update. Install manually from the GitHub release page.'
        logError('[update] ' + msg)
        try { dialog.showErrorBox('Update blocked - installer changed after verification', msg) } catch { /* ignore */ }
        throw new InstallerIntegrityError(msg)
      }
    }

    // Linux: prepare and VERIFY the AppImage is executable BEFORE we kill the
    // user's terminals and exit. spawn() reports EACCES/ENOENT only via an async
    // 'error' event, so a doomed launch (a noexec staging mount, a failed
    // chmod on vfat/exfat, an unwritable $APPIMAGE dir) would otherwise kill
    // every PTY, exit the app, and leave nothing running with no error shown.
    // Fail here instead, with a dialog of its own: this block sits OUTSIDE the
    // launch try/catch, so it has no catch to fall back on.
    let linuxLaunchPath: string | null = null
    if (process.platform === 'linux' && installerPath.endsWith('.AppImage')) {
      // The file we verified is NOT the file we are about to spawn: this call
      // copies the AppImage somewhere else. The verifier is passed IN so the copy
      // is checked BEFORE it is moved onto the user's launcher path -- checking
      // afterwards detects a swap but cannot undo it.
      linuxLaunchPath = await prepareLinuxAppImageUpdate(
        installerPath,
        undefined,
        verifiedSha256 ? (candidate) => stillMatchesDigest(candidate, verifiedSha256!) : undefined,
      )
      // Belt to that braces: whatever path came back, hash it before spawning.
      // Covers the parked-copy and already-in-place branches, which the
      // pre-commit check above does not reach.
      if (verifiedSha256 && linuxLaunchPath !== installerPath) {
        if (!await stillMatchesDigest(linuxLaunchPath, verifiedSha256)) {
          const msg = `${path.basename(linuxLaunchPath)} does not match the verified installer after being copied into place. `
            + 'Aborting the update. Install manually from the GitHub release page.'
          logError('[update] ' + msg)
          try { dialog.showErrorBox('Update blocked - installer changed after verification', msg) } catch { /* ignore */ }
          throw new InstallerIntegrityError(msg)
        }
      }
      // Permission bits (fast, catches a failed chmod on vfat/exfat)...
      try {
        fs.accessSync(linuxLaunchPath, fs.constants.X_OK)
      } catch (err) {
        // These two throws are OUTSIDE the launch try/catch below, so they reach
        // no dialog on their own -- the same "reported to nobody" defect the
        // download path had. Say it here.
        const msg = `Updated AppImage is not executable (${linuxLaunchPath}) — aborting before restart: ${(err as Error).message}\n\n`
          + `The verified installer is at:\n${installerPath}\n\nRun it manually, or install from the GitHub release page.`
        logError('[update] ' + msg)
        try { dialog.showErrorBox('Update could not be launched', msg) } catch { /* ignore */ }
        throw new Error(msg)
      }
      // ...and the mount, which accessSync can't see: a noexec staging dir (the
      // fallback launch location when $APPIMAGE is unset) would pass the bit
      // check yet fail execve. This is why #174 stages under userData rather
      // than /tmp, which is noexec on hardened systems far more often. The
      // single-instance lock means we can't confirm the relaunch by spawning it
      // first, so catch this here — before the PTYs are killed — not after.
      if (isPathOnNoexecMount(linuxLaunchPath)) {
        const msg = `Updated AppImage is on a noexec mount (${linuxLaunchPath}) — cannot relaunch. `
          + 'Move the app to a filesystem that allows execution, or update manually.'
        logError('[update] ' + msg)
        try { dialog.showErrorBox('Update could not be launched', msg) } catch { /* ignore */ }
        throw new Error(msg)
      }
    }

    // Windows only (plan section B2): the held plain and partner terminals
    // whose tabs were saved are let go of first, so the kill below does not
    // end them; the new version shows them again. So is a held agent session
    // whose tools go through its holder (2.1.3-beta.14, S16 step 4): its CLI
    // runs on and it is recorded, and its restored tab in the new version
    // takes it over (2.1.3-beta.17, S16 step 5); one no restored tab takes
    // over is ended there. macOS and Linux end them.
    // A release that fails stops nothing: what it did not let go of ends.
    const releasing = releasesHeldSessions()
    // The cover's Sessions step names how many this update keeps, read before the work (the hardening, the let-go and the kill) starts, and it is
    // the number the update dialog showed (its capsule): the sessions their machine keeps (SSH Persistent tabs and tabs attached to a kept
    // session), which an update lets go of on every system and whichever way it is answered, plus the local ones handed to the session helper
    // (none on macOS and Linux, none for Close sessions). It stands before the hardening: the cover must not read the step before while that runs.
    say({ step: 'keeping', kept: (releasing ? keptThroughThisUpdate({ discarded }) : 0) + keptRemoteSessions() })
    const handOverBegan = Date.now()
    // 2.1.3-beta.34 (freeze tracking): the folder the last writes below
    // harden (CONFIG: the installed mark, the sessions' exit flush) is
    // hardened first, off the main thread, so those writes start no icacls
    // there while the app goes away. Bounded; a failure changes nothing.
    try { await hardenDirsAheadOfExit([getConfigDir()], UPDATE_HARDEN_AHEAD_MS) } catch { /* the writes harden it themselves */ }
    try {
      if (releasing) {
        try { await releaseHeldTerminalsForUpdate({ discarded }) } catch (e) { logError('[update] The held terminals could not be let go of:', e) }
      }
      logInfo('[update] Killing all PTYs...')
      // vm:B1f: a kept CLI's status post after the kill is logged at info.
      noteUpdateHandOver()
      killAllPty()

      // app.exit skips will-quit, where a normal quit waits for node-pty's exit calls of the terminals it killed: one left to run at Node's
      // teardown aborts the process, which then stays up under Windows Error Reporting beside the installer. At most KILLED_END_WAIT_MS, and a
      // wait that fails skips nothing. Before the launch, not after it: the new version must not start while this process waits with the
      // single-instance lock held (on Linux the new AppImage could not take it and ended, and nothing ran).
      try { await killedEndsWait() } catch { /* the update goes ahead */ }
      took['hand-over'] = Date.now() - handOverBegan

      say({ step: 'opening-setup' })
      logInfo('[update] Launching installer...')
      const startBegan = Date.now()
      // 2.1.3-beta.42 (WAIT42 PR 5): the start is made by a worker thread (detached-start.ts), so the creation of the process holds that thread and not
      // this one (it held the main process for 2.1 s, and for up to 5 s no timer ran, in both real updates measured). The program and its
      // arguments are made here and nowhere else. THE APP NEVER EXITS WITHOUT "started": with no answer it goes on waiting (the cover reads Still
      // opening Setup), and at 2 minutes the start fails as a launch that failed (an error from the worker fails it at once): what was let go
      // of is taken back, the error box names the installer's path, and the app stays. A worker that failed before it took the start is
      // replaced by today's start made here; one that died after it never is (a second Setup).
      const startOf = (file: string, args: readonly string[]): Promise<void> => {
        const start = startDetached(file, args)
        holdLatch(start)
        return start.result
      }
      if (process.platform === 'darwin' && installerPath.endsWith('.dmg')) {
        // On macOS, open the DMG in Finder — user drags to Applications manually.
        // Auto-installing a DMG over a running app is not supported.
        await startOf('open', [installerPath])
      } else if (linuxLaunchPath) {
        logInfo(`[update] Launching updated AppImage: ${linuxLaunchPath}`)
        await startOf(linuxLaunchPath, [])
      } else {
        // %LOCALAPPDATA% is a common target for "block executables outside
        // Program Files" policies, and since #174 the user no longer has a file
        // in ~/Downloads to fall back on — so a blocked launch has to be
        // reported, not swallowed.
        // On Windows Setup is told it is an update, by one flag of the app's own (installer-arguments.ts): it then skips the Welcome page and the pages
        // already answered, shows the install-location page once, installs, and starts the app by itself at the end. The word is fixed there; nothing here adds to it.
        await startOf(installerPath, updaterInstallerArguments(process.platform))
      }
      took.start = Date.now() - startBegan
      logTimes('started')

      markUpdateInstalled()

      logInfo('[update] Exiting app for installer...')
      hardExitTeardown()
      app.exit(0)

      return true
    } catch (err) {
      logTimes('failed')
      logError('[update] Failed:', err)
      // The app stays: what was let go of is kept for its tab, and listed on
      // the Machines page with Re-attach; an agent session let go of is ended
      // at once, and what it left goes (2.1.3-beta.14, S16 step 4).
      if (releasing) {
        try { reclaimReleasedTerminals() } catch (e) { logError('[update] The held terminals could not be kept:', e) }
      }
      // Every PTY is already dead by the time we get here, and the renderer
      // swallows this rejection at all four call sites -- so showErrorBox is the
      // only channel that reaches the user. Name the staged path: since #174 the
      // installer is in a deliberately unpredictable directory, so without this
      // there is nothing for them to run by hand (#174 adversarial review).
      try {
        dialog.showErrorBox(
          'Update could not be launched',
          `${(err as Error).message}\n\nThe verified installer is at:\n${installerPath}\n\n`
          + 'Run it manually, or install from the GitHub release page.'
        )
      } catch { /* never let the dialog itself break the flow */ }
      throw err
    }
  }
}
