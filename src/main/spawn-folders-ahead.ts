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
// has an access list of its own instead (hooks/session-token-files.ts): it is
// written into an empty file the app made ahead in its own small folder in
// ~/.claude (the staging folder) and gave a protected owner-only list (a
// "blank"), then moved into place. Making a batch of blanks, with the staging
// folder proven owner-only first, is what this step does now
// (prepareSessionStagingDir), and the writers start no icacls at all: a token
// write with no proven blank to hand is not made (the session starts without
// that file, and says so).
//
// Review round 2 (planning #579): a start also SETS ASIDE every blank its
// spawn and its holder's launch will write into (startTokenFiles,
// reserveStartTokenFilesNow; session-token-files.ts reserveSessionTokenFiles),
// before its spawn: tabs started together each get every file. One that
// cannot have them from what is to hand is held for them here, until it has
// them or the batch made for it fails (TOKEN_FILES_WAIT_MS at most); only
// then does it start without them, and its tab says so
// (startWithoutTokenFiles). A tab whose session the update kept sets aside a
// whole start's too (review round 3): its take-over can be refused, and the
// start then goes on as a fresh launch.
//
// pty:spawn now awaits hardenSpawnFoldersAhead first, holding the launch as a
// prepared spawn (ipc/pty-handlers.ts), at most SPAWN_FOLDERS_WAIT_MS in all,
// and a session start held for any other wait asks it again once that wait
// is over, within what is left of that bound: the batch of blanks, with every
// icacls run started by execFile and awaited (hardenCredentialDirOffThread
// and protectFilesOwnerOnlyOffThread, through prepareSessionStagingDir), and
// the plugin's rebuild with it (ensureCanvasPluginOffThread). What it proves
// is remembered (the blanks, each for ten minutes; the ten-minute memo of
// folders proven owner-only; the plugin's own memo), so when the spawn runs,
// its writers write into proven blanks and its plugin step finds the tree
// ready. The plugin's folders are not read again: the spawn checks that tree,
// not the memo, and rebuilds none on the main thread once armed
// (canvas-plugin.ts).
//
// The order is not this module's to keep: a token is written only into a
// blank proven owner-only, and a plugin folder is hardened before anything is
// made inside it. This module does that work earlier, where nothing waits
// for it but the tab being started, and writes no token itself. A batch that
// proved no blank (a failure, a link, a machine whose list never settles) is
// not tried again for two minutes (session-token-files.ts
// RETRY_AFTER_FAILURE_MS), and the starts meanwhile launch without their
// token files. A plugin that could not be made ready is not tried again for
// ten minutes. The plugin's rebuild, there as here, hands out only a tree
// whose every folder is still the one that rebuild made; otherwise the
// session starts without the plugin (canvas-plugin.ts rebuildSteps).
//
// Armed by main at start (index.ts), on Windows only (elsewhere a token
// file's own mode protects it, and the plugin's step is a chmod that starts
// nothing); arming it also arms start-off-thread.ts, which the session
// start's other steps ask (a profile's folders, the Ask Conductor folders).
// A unit test that drives pty:spawn without arming it holds nothing for this
// and starts no icacls for the token files.
import { ICACLS_TIMEOUT_MS } from './account-profiles'
import { ensureCanvasPluginOffThread, canvasPluginMaterialized, rebuildCanvasPluginOffThreadOnly } from './canvas/canvas-plugin'
import {
  prepareSessionStagingDir, sessionStagingWanted, reserveSessionTokenFiles, reserveSessionTokenFilesNow,
  sessionStartsWithoutTokenFiles, forgetSessionTokenFiles, TOKEN_FILES_RESERVED_PER_START,
} from './hooks/session-token-files'
import { conductorToolsMasterOn } from './conductor-tools-switch'
import { logWarn } from './debug-logger'
import { armStartOffThread, _resetStartOffThreadForTest } from './start-off-thread'

let armed = false

/** Main has started: from here a local Claude Code start on Windows makes its
 *  folders owner-only ahead of its spawn, off the main thread, and its spawn
 *  rebuilds no canvas plugin on the main thread (planning #579). */
export function armSpawnFoldersAhead(): void {
  armed = process.platform === 'win32'
  armStartOffThread()
  if (armed) rebuildCanvasPluginOffThreadOnly()
}

/** After a rebuild of the canvas plugin that could not make it ready, how
 *  long a start does not wait for it again: those sessions launch without it
 *  (canvas-plugin.ts), and a try a minute later would only fail the same way.
 *  (The token files' blanks keep their own, shorter, retry:
 *  session-token-files.ts RETRY_AFTER_FAILURE_MS.) */
const NOT_READY_RETRY_MS = 10 * 60 * 1000

/** What hardenSpawnFoldersAhead tried and could not make ready (the plugin's
 *  tree), and when (performance.now()). */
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

/** Cheapest first: the switch reads the settings file, so it is asked only
 *  while the plugin is not materialized and was not tried recently. */
function pluginWanted(): boolean {
  return !canvasPluginMaterialized() && !recentlyNotReady(PLUGIN) && conductorToolsMasterOn()
}

/**
 * Whether a local Claude Code start asked for now should wait for
 * hardenSpawnFoldersAhead first: once armed, when too few proven blanks for
 * its token files are to hand (session-token-files.ts sessionStagingWanted),
 * or, with the built-in tools on, when the canvas plugin is not materialized
 * yet. Reads no folder's list and starts nothing; never throws.
 */
export function spawnFoldersWantHardeningAhead(): boolean {
  if (!armed) return false
  try {
    return sessionStagingWanted() || pluginWanted()
  } catch {
    return false
  }
}

/** A local Claude Code start's own ask of the step ahead (review round 2,
 *  planning #579): the token files its spawn and its holder's launch will
 *  write, set aside for it by its session id. */
export interface StartTokenFiles {
  sessionId: string
  tokenFiles: number
}

/** What the start of `sessionId` sets aside: a whole start's, for a tab whose
 *  session an update kept too (review round 3, planning #579): its take-over
 *  can be refused (another account, the helper updating or quitting), and the
 *  start then goes on as a fresh launch that writes them all. What a
 *  take-over that succeeded leaves of the set (it writes one) goes back to the
 *  store as soon as it has written it (session-token-files.ts
 *  giveBackSessionTokenFiles, called by sessions/launch-bindings.ts; review
 *  round 4); what a fresh launch leaves goes back when its session ends. */
export function startTokenFiles(sessionId: string): StartTokenFiles {
  return { sessionId, tokenFiles: TOKEN_FILES_RESERVED_PER_START }
}

/** A start refused after its set was set aside (pty-handlers.ts: its provider
 *  switched off while it was held) gives what it holds back to the store, at
 *  once, not at the blanks' ten minutes. Never throws. */
export function giveBackStartTokenFiles(sessionId: string): void {
  forgetSessionTokenFiles(sessionId)
}

/**
 * Once armed: the start's token files set aside for it now, from what is
 * proven and to hand (session-token-files.ts reserveSessionTokenFilesNow).
 * True when it holds them all, or nothing is armed; false: the start is held
 * for them (hardenSpawnFoldersAhead with `start`). Starts no program; never
 * throws.
 */
export function reserveStartTokenFilesNow(start: StartTokenFiles): boolean {
  if (!armed) return true
  try {
    return reserveSessionTokenFilesNow(start.sessionId, start.tokenFiles)
  } catch {
    return false
  }
}

/** Whether the last start of `sessionId` went without its token files (the
 *  batch made for it failed), or without its hooks or its MCP config (its own
 *  write of one failed, review round 4: session-token-files.ts
 *  markStartWithoutAppFiles, a mark any platform's writers make): it starts
 *  without the app's hooks and tools, and its tab says so. Asked before the
 *  spawn and again once it has run, which is when its own writes have
 *  happened. Never throws. */
export function startWithoutTokenFiles(sessionId: string): boolean {
  try {
    return sessionStartsWithoutTokenFiles(sessionId)
  } catch {
    return false
  }
}

/**
 * The most a held start waits for its folders, in all: the time limit of one
 * icacls run, and as long again. The work takes a second or so even under
 * load; a start still waiting past this is waiting on a run that does not
 * answer. It then goes on: the spawn's writers start no icacls, and a token
 * file with no proven blank to hand is not written (planning #579). The work
 * runs on to
 * its own end, each run bounded by its own limit. A start that asks again
 * (pty-handlers.ts) does not get this bound afresh: the ask again joins the
 * same work, so the start waits only what its earlier wait left of it
 * (aicc_planning#513 review).
 */
export const SPAWN_FOLDERS_WAIT_MS = 2 * ICACLS_TIMEOUT_MS

/**
 * Make the spawn's files and folders ready off the main thread: a batch of
 * blanks for its token files first (the staging folder made below ~/.claude
 * as a credential folder is and proven owner-only, then the blanks made and
 * proven: prepareSessionStagingDir; a call while one runs joins it), then,
 * with the built-in tools on, the canvas plugin's tree. Each only when it
 * still wants it. Settles once that is done, or once `waitMs`
 * has passed, whichever comes first: true when the work ended in time (done,
 * or left after a failure), false when the wait ran out first (the work runs
 * on to its own end). `waitMs` is what the start has left of
 * SPAWN_FOLDERS_WAIT_MS, all of it on its first wait.
 *
 * With `start` (review round 2, planning #579), it also settles only once
 * that start's token files are set aside for it, or the batch made for them
 * has failed (session-token-files.ts reserveSessionTokenFiles: its own bound,
 * TOKEN_FILES_WAIT_MS, which `waitMs` does not cut short): a start never
 * goes on to its spawn while a batch that would give it its files is still
 * on its way. Asked first, and counted among those waiting before its first
 * look at the store, so the batch it starts is sized to it. Never rejects.
 */
export function hardenSpawnFoldersAhead(waitMs: number = SPAWN_FOLDERS_WAIT_MS, start?: StartTokenFiles): Promise<boolean> {
  if (!armed) return Promise.resolve(true)
  const tokens = start ? reserveSessionTokenFiles(start.sessionId, start.tokenFiles).catch(() => false) : null
  const work = foldersAhead()
  if (waitMs <= 0) return tokens ? tokens.then(() => false) : Promise.resolve(false)
  const folders = new Promise<boolean>((resolve) => {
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
  return tokens ? Promise.all([tokens, folders]).then(([, inTime]) => inTime) : folders
}

async function foldersAhead(): Promise<void> {
  try {
    // A failed batch keeps its own retry (sessionStagingWanted is false for
    // two minutes after it), so nothing is noted here.
    if (sessionStagingWanted() && !(await prepareSessionStagingDir())) {
      logWarn('[spawn] no owner-only file for the session\'s token files was ready ahead of the start; the start launches without them')
    }
  } catch (err) {
    logWarn(`[spawn] the session's token files were not made ready ahead of the start (${String(err)}); the start launches without them`)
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
  _resetStartOffThreadForTest()
}
