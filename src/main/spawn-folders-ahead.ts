// The folders a local Claude Code session start writes into, made owner-only
// AHEAD of the spawn and off the main thread (aicc_planning#451).
//
// A local Claude Code spawn writes its settings (carrying the hooks token), its
// MCP config (the MCP token) and its status-URL file (the status token) into
// ~/.claude, and, with the built-in tools on, hands every session the canvas
// plugin's tree. Each writer made its folder owner-only and only then wrote,
// in one synchronous call on the main thread; on Windows "owner-only" is
// icacls, started with execFileSync. The first spawn of a run therefore held
// the main thread for every icacls run, fifteen of them back to back across
// ~/.claude and the plugin's six folders: 1.15-1.36 s under load on CI.
//
// 2.1.3-beta.35 (planning #579): ~/.claude itself is no longer made
// owner-only, by anyone. It is the user's own Claude Code folder: when another
// tool added a reader to it, making it owner-only again rewrote every file
// under it, and a writer that came to it before this step had answered did
// that on the main thread (a 21 s freeze, and longer ones). Each token file
// is protected on its own instead (hooks/session-token-files.ts): written
// first in the app's own small folder in ~/.claude (the staging folder),
// owner-only, and moved into place. That folder is what this step makes
// owner-only now, and the writers start no icacls at all: a writer that comes
// before the folder is proven writes where it always wrote, as it did when
// the folder could not be made owner-only.
//
// pty:spawn now awaits hardenSpawnFoldersAhead first, holding the launch as a
// prepared spawn (ipc/pty-handlers.ts), at most SPAWN_FOLDERS_WAIT_MS in all,
// and a session start held for any other wait asks it again once that wait
// is over, within what is left of that bound: the hardening sequence, with
// every icacls run started by execFile and awaited
// (hardenCredentialDirOffThread, through prepareSessionStagingDir for the
// staging folder), and the plugin's rebuild with it
// (ensureCanvasPluginOffThread). What it proves is remembered (the ten-minute
// memo of folders proven owner-only and the staging folder's own proof, the
// plugin's own memo), so when the spawn runs, its writers write through the
// staging folder and its plugin step finds the tree ready. The staging
// folder, once written, is read again here, the read that proves it. The
// plugin's folders are not read again: the spawn checks that tree, not the
// memo, and rebuilds none on the main thread once armed (canvas-plugin.ts).
//
// The order is not this module's to keep: a token is written only into the
// staging folder once it is proven owner-only, and a plugin folder is
// hardened before anything is made inside it. This module does that work
// earlier, where nothing waits for it but the tab being started, and writes
// no token itself. A staging folder it could not prove (a failure, a link, a
// machine whose list never settles) is not tried again for ten minutes, and
// the writers write where they always wrote meanwhile. The plugin's rebuild,
// there as here, hands out only a tree whose every folder is still the one
// that rebuild made; otherwise the session starts without the plugin
// (canvas-plugin.ts rebuildSteps).
//
// Armed by main at start (index.ts), on Windows only (elsewhere a token
// file's own mode protects it, and the plugin's step is a chmod that starts
// nothing). A unit test that drives pty:spawn without arming it holds nothing
// for this and starts no icacls.
import { ICACLS_TIMEOUT_MS } from './account-profiles'
import { ensureCanvasPluginOffThread, canvasPluginMaterialized, rebuildCanvasPluginOffThreadOnly } from './canvas/canvas-plugin'
import { localSessionStagingDir } from './hooks/local-session-files-dir'
import { prepareSessionStagingDir, sessionStagingWanted } from './hooks/session-token-files'
import { conductorToolsMasterOn } from './conductor-tools-switch'
import { logWarn } from './debug-logger'

let armed = false

/** Main has started: from here a local Claude Code start on Windows makes its
 *  folders owner-only ahead of its spawn, off the main thread, and its spawn
 *  rebuilds no canvas plugin on the main thread (planning #579). */
export function armSpawnFoldersAhead(): void {
  armed = process.platform === 'win32'
  if (armed) rebuildCanvasPluginOffThreadOnly()
}

/** After a try that could not make a folder ready, how long a start does not
 *  wait for that folder again: its writer's own step does the work, as it did
 *  before, and a try a minute later would only fail the same way. The memo of
 *  folders proven owner-only keeps its folders as long. */
const NOT_READY_RETRY_MS = 10 * 60 * 1000

/** What hardenSpawnFoldersAhead tried and could not make ready, by folder,
 *  and when (performance.now()). */
const notReadyAt = new Map<string, number>()
/** notReadyAt's key for the canvas plugin's tree. */
const PLUGIN = '<canvas plugin>'

function recentlyNotReady(dir: string): boolean {
  const at = notReadyAt.get(dir)
  if (at === undefined) return false
  const age = performance.now() - at
  if (age >= 0 && age < NOT_READY_RETRY_MS) return true
  notReadyAt.delete(dir)
  return false
}

function stagingWanted(dir: string): boolean {
  return sessionStagingWanted() && !recentlyNotReady(dir)
}

/** Cheapest first: the switch reads the settings file, so it is asked only
 *  while the plugin is not materialized and was not tried recently. */
function pluginWanted(): boolean {
  return !canvasPluginMaterialized() && !recentlyNotReady(PLUGIN) && conductorToolsMasterOn()
}

/**
 * Whether a local Claude Code start asked for now should wait for
 * hardenSpawnFoldersAhead first: once armed, when the staging folder its
 * token files go through is not proven owner-only within the last ten
 * minutes, or, with the built-in tools on, when the canvas plugin is not
 * materialized yet. Reads no folder's list and starts nothing; never throws.
 */
export function spawnFoldersWantHardeningAhead(): boolean {
  if (!armed) return false
  try {
    return stagingWanted(localSessionStagingDir()) || pluginWanted()
  } catch {
    return false
  }
}

/**
 * The most a held start waits for its folders, in all: the time limit of one
 * icacls run, and as long again. The work takes a second or so even under
 * load; a start still waiting past this is waiting on a run that does not
 * answer. It then goes on: the spawn's writers write where they always
 * wrote, and start no icacls (planning #579). The work runs on to
 * its own end, each run bounded by its own limit. A start that asks again
 * (pty-handlers.ts) does not get this bound afresh: the ask again joins the
 * same work, so the start waits only what its earlier wait left of it
 * (aicc_planning#513 review).
 */
export const SPAWN_FOLDERS_WAIT_MS = 2 * ICACLS_TIMEOUT_MS

/**
 * Make the spawn's folders owner-only off the main thread: the staging folder
 * first (made below ~/.claude as a credential folder is, then hardened, with
 * the read that proves it: prepareSessionStagingDir; a call while one runs
 * joins it), then, with the built-in tools on, the canvas plugin's tree. Each
 * only when it still wants it. Settles once that is done, or once `waitMs`
 * has passed, whichever comes first: true when the work ended in time (done,
 * or left after a failure), false when the wait ran out first (the work runs
 * on to its own end). `waitMs` is what the start has left of
 * SPAWN_FOLDERS_WAIT_MS, all of it on its first wait. Never rejects.
 */
export function hardenSpawnFoldersAhead(waitMs: number = SPAWN_FOLDERS_WAIT_MS): Promise<boolean> {
  if (!armed) return Promise.resolve(true)
  const work = foldersAhead()
  return new Promise<boolean>((resolve) => {
    // Cleared once the work is done, so it runs only when the bound passed.
    const timer = setTimeout(() => {
      try {
        logWarn(`[spawn] the session folders were not made owner-only ahead of the start within ${Math.round(waitMs / 100) / 10} s; the start goes on, and its own steps start no icacls`)
      } catch { /* the wait ends all the same */ } finally { resolve(false) }
    }, waitMs)
    ;(timer as { unref?: () => void }).unref?.()
    const done = (): void => { clearTimeout(timer); resolve(true) }
    void work.then(done, done)
  })
}

async function foldersAhead(): Promise<void> {
  let dir: string | null = null
  try {
    dir = localSessionStagingDir()
    if (stagingWanted(dir)) {
      // With the read that proves it once written: the writers go through it
      // only once it is proven.
      if (!(await prepareSessionStagingDir())) notReadyAt.set(dir, performance.now())
    }
  } catch (err) {
    if (dir !== null) notReadyAt.set(dir, performance.now())
    logWarn(`[spawn] the session files' folder was not made owner-only ahead of the start (${String(err)}); the start writes its files as before`)
  }
  try {
    if (pluginWanted()) {
      await ensureCanvasPluginOffThread()
      if (!canvasPluginMaterialized()) notReadyAt.set(PLUGIN, performance.now())
    }
  } catch (err) {
    notReadyAt.set(PLUGIN, performance.now())
    logWarn(`[spawn] the canvas plugin was not made ready ahead of the start (${String(err)}); the start launches without it`)
  }
}

/** Test seam: as before main has started, with nothing tried. */
export function _resetSpawnFoldersAheadForTest(): void {
  armed = false
  notReadyAt.clear()
}
