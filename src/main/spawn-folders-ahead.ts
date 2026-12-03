// The folders a local Claude Code session start writes into, made owner-only
// AHEAD of the spawn and off the main thread (aicc_planning#451).
//
// A local Claude Code spawn writes its settings (carrying the hooks token), its
// MCP config (the MCP token) and its status-URL file (the status token) into
// ~/.claude, and, with the built-in tools on, hands every session the canvas
// plugin's tree. Each writer makes its folder owner-only and only then writes,
// in one synchronous call on the main thread; on Windows "owner-only" is
// icacls, started with execFileSync. The first spawn of a run therefore held
// the main thread for every icacls run, fifteen of them back to back across
// ~/.claude and the plugin's six folders: 1.15-1.36 s under load on CI.
//
// pty:spawn now awaits hardenSpawnFoldersAhead first, holding the launch as a
// prepared spawn (ipc/pty-handlers.ts), at most SPAWN_FOLDERS_WAIT_MS in all,
// and a session start held for any other wait asks it again once that wait
// is over, within what is left of that bound: the same hardening, the same
// sequence,
// with every icacls run started by execFile and awaited
// (hardenCredentialDirOffThread), and the plugin's rebuild with it
// (ensureCanvasPluginOffThread). What it proves is remembered by the rules
// already there (the ten-minute memo of folders proven owner-only, the
// plugin's own memo), so when the spawn runs, each writer's own step finds its
// folder done and starts nothing. The runs are the ones the spawn made, in
// its order, with one change: ~/.claude, once written, is read again here,
// the read that puts it in the memo its writers ask (the spawn made that read
// at its next writer). The plugin's folders are not read again: the spawn
// checks that tree, not the memo.
//
// The order is not this module's to keep, and it does not change: every writer
// still makes its folder owner-only and only then writes, on the main thread,
// as it always did. This module does that work earlier, where nothing waits
// for it but the tab being started, and writes no token itself. A folder it
// could not prove (a failure, a link, a machine whose list never settles) is
// left to the writer's own step, which runs as before. The plugin's rebuild,
// there as here, hands out only a tree whose every folder is still the one
// that rebuild made; otherwise the session starts without the plugin
// (canvas-plugin.ts rebuildSteps).
//
// Armed by main at start (index.ts), on Windows only (elsewhere the step is a
// chmod that starts nothing). A unit test that drives pty:spawn without
// arming it holds nothing for this and starts no icacls.
import { mkdirSecure, hardenCredentialDirOffThread, credentialDirHardeningStartsIcacls, ICACLS_TIMEOUT_MS } from './account-profiles'
import { ensureCanvasPluginOffThread, canvasPluginMaterialized } from './canvas/canvas-plugin'
import { localSessionFilesDir } from './hooks/local-session-files-dir'
import { conductorToolsMasterOn } from './conductor-tools-switch'
import { logWarn } from './debug-logger'

let armed = false

/** Main has started: from here a local Claude Code start on Windows makes its
 *  folders owner-only ahead of its spawn, off the main thread. */
export function armSpawnFoldersAhead(): void {
  armed = process.platform === 'win32'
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

function claudeDirWanted(dir: string): boolean {
  return credentialDirHardeningStartsIcacls(dir) && !recentlyNotReady(dir)
}

/** Cheapest first: the switch reads the settings file, so it is asked only
 *  while the plugin is not materialized and was not tried recently. */
function pluginWanted(): boolean {
  return !canvasPluginMaterialized() && !recentlyNotReady(PLUGIN) && conductorToolsMasterOn()
}

/**
 * Whether a local Claude Code start asked for now would make a folder
 * owner-only on the main thread at its spawn, and should wait for
 * hardenSpawnFoldersAhead first: once armed, when ~/.claude is not proven
 * owner-only this run, or, with the built-in tools on, when the canvas plugin
 * is not materialized yet. Reads no folder's list and starts nothing; never
 * throws.
 */
export function spawnFoldersWantHardeningAhead(): boolean {
  if (!armed) return false
  try {
    return claudeDirWanted(localSessionFilesDir()) || pluginWanted()
  } catch {
    return false
  }
}

/**
 * The most a held start waits for its folders, in all: the time limit of one
 * icacls run, and as long again. The work takes a second or so even under
 * load; a start still waiting past this is waiting on a run that does not
 * answer. It then goes on, and the spawn's writers make their folders
 * owner-only themselves, on the main thread, as before. The work runs on to
 * its own end, each run bounded by its own limit. A start that asks again
 * (pty-handlers.ts) does not get this bound afresh: the ask again joins the
 * same work, so the start waits only what its earlier wait left of it
 * (aicc_planning#513 review).
 */
export const SPAWN_FOLDERS_WAIT_MS = 2 * ICACLS_TIMEOUT_MS

/**
 * Make the spawn's folders owner-only off the main thread: ~/.claude first
 * (made as its writers make it, then hardened; a link there is accepted, as
 * before, and never remembered as proven), then,
 * with the built-in tools on, the canvas plugin's tree. Each only when it
 * still wants it. Settles once that is done, or once `waitMs` has passed,
 * whichever comes first: true when the work ended in time (done, or left to
 * the spawn's writers after a failure), false when the wait ran out first
 * (the work runs on to its own end). `waitMs` is what the start has left of
 * SPAWN_FOLDERS_WAIT_MS, all of it on its first wait. Never rejects: whatever
 * does not get done here is done by the spawn's own writers, as before.
 */
export function hardenSpawnFoldersAhead(waitMs: number = SPAWN_FOLDERS_WAIT_MS): Promise<boolean> {
  if (!armed) return Promise.resolve(true)
  const work = foldersAhead()
  return new Promise<boolean>((resolve) => {
    // Cleared once the work is done, so it runs only when the bound passed.
    const timer = setTimeout(() => {
      try {
        logWarn(`[spawn] the session folders were not made owner-only ahead of the start within ${Math.round(waitMs / 100) / 10} s; the start goes on and does it itself`)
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
    dir = localSessionFilesDir()
    if (claudeDirWanted(dir)) {
      mkdirSecure(dir)
      // With the read that proves it once written: the spawn's writers ask
      // the memo, and that read is what lets them start no icacls.
      await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      if (credentialDirHardeningStartsIcacls(dir)) notReadyAt.set(dir, performance.now())
    }
  } catch (err) {
    if (dir !== null) notReadyAt.set(dir, performance.now())
    logWarn(`[spawn] the session folder was not made owner-only ahead of the start (${String(err)}); the start does it itself`)
  }
  try {
    if (pluginWanted()) {
      await ensureCanvasPluginOffThread()
      if (!canvasPluginMaterialized()) notReadyAt.set(PLUGIN, performance.now())
    }
  } catch (err) {
    notReadyAt.set(PLUGIN, performance.now())
    logWarn(`[spawn] the canvas plugin was not made ready ahead of the start (${String(err)}); the start does it itself`)
  }
}

/** Test seam: as before main has started, with nothing tried. */
export function _resetSpawnFoldersAheadForTest(): void {
  armed = false
  notReadyAt.clear()
}
