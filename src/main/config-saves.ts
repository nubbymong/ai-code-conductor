// The app's one saver of CONFIG files on the file thread (2.1.3-beta.40, lane FRZ40 pull request 2).
// offthread-save.ts says what it does; this is its instance, with the proof it asks of the main
// process: what account-profiles.ts recorded when it proved the CONFIG folder owner-only.
//
// The two files saved this way: usage-snapshots.json (config-manager.ts writeConfigOffThread, through
// persist-latch.ts) and usage-history.json (usage/usage-history.ts). Nothing else: a file is added
// only when a timer saves it and its newest text may be the only one that matters.
import { createOffThreadSaver } from './offthread-save'
import { provenFolderForOffThreadSave, flushIdentitySavesAtQuit } from './account-profiles'

export const configSaves = createOffThreadSaver({
  // Asked at each save, so a mock of account-profiles in a test that has no such export reads as "nothing proved".
  proof: (dir) => provenFolderForOffThreadSave(dir),
})

/** The quit: what waits for the file thread is written now, on this thread. Called by the normal quit
 *  (index.ts quitTeardown) and, through the step index.ts registers with hard-exit.ts (onHardExit), by the
 *  update install and SIGTERM exits, which skip that teardown.
 *  The account identity saver (account-profiles.ts) is flushed here too: a rotation backup's saves are
 *  readings (offthread-save.ts `keep: false`), which the quit drops rather than writes: a text read some
 *  moments ago must not be written over what a sign-in or sign-out did since. The profile's own home still
 *  holds the newest credentials; the backup of that rotation is made at the next one. So what the quit
 *  writes is a kept text only. */
export function flushConfigSavesAtQuit(): number {
  let written = configSaves.quit()
  try { written += flushIdentitySavesAtQuit() } catch { /* a mock of account-profiles with no such export */ }
  return written
}
