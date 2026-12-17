// The app's one saver of CONFIG files on the file thread (2.1.3-beta.40, lane FRZ40 pull request 2).
// offthread-save.ts says what it does; this is its instance, with the proof it asks of the main
// process: what account-profiles.ts recorded when it proved the CONFIG folder owner-only.
//
// The two files saved this way: usage-snapshots.json (config-manager.ts writeConfigOffThread, through
// persist-latch.ts) and usage-history.json (usage/usage-history.ts). Nothing else: a file is added
// only when a timer saves it and its newest text may be the only one that matters.
import { createOffThreadSaver } from './offthread-save'
import { provenFolderForOffThreadSave, forgetHardenedDir, flushIdentitySavesAtQuit } from './account-profiles'

export const configSaves = createOffThreadSaver({
  // Asked at each save, so a mock of account-profiles in a test that has no such export reads as "nothing proved".
  proof: (dir) => provenFolderForOffThreadSave(dir),
  // A save that ended in an error makes the next one prove the folder again, as a failed write on the main thread does.
  failed: (dir) => forgetHardenedDir(dir),
})

/** The quit: what waits for the file thread is written now, on this thread (index.ts, hard-exit.ts).
 *  The account identity backups a rotation made (account-profiles.ts) are saved the same way and are flushed here too. */
export function flushConfigSavesAtQuit(): number {
  let written = configSaves.quit()
  try { written += flushIdentitySavesAtQuit() } catch { /* a mock of account-profiles with no such export */ }
  return written
}
