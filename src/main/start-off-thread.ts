// Whether a session start may run icacls on the main thread (2.1.3-beta.35,
// planning #579). A module of its own, with no imports, so the writers it is
// asked by (account-profiles.ts, the token-file writer, the help folder, the
// Ask Conductor mod) can ask it without a cycle.
//
// Main arms it at start, on Windows only (spawn-folders-ahead.ts
// armSpawnFoldersAhead, from index.ts, before the first window). From then on
// a step of a session start that would make a folder owner-only on the main
// thread starts that work off the thread instead and goes on without it, as
// each step's own comment says; a token-bearing file is written only into a
// file the app proved owner-only ahead (hooks/session-token-files.ts).
// Unarmed (off Windows, or a unit test that drives a writer alone) every step
// runs as it did before.

let armed = false

/** Main has started (Windows): session starts run no icacls on the main thread. */
export function armStartOffThread(): void {
  armed = process.platform === 'win32'
}

/** Whether main has armed it: a session start's steps start no icacls on
 *  the main thread. Never throws. */
export function startWorkOffThreadOnly(): boolean {
  return armed
}

/** Test seam: as before main has started. */
export function _resetStartOffThreadForTest(): void {
  armed = false
}
