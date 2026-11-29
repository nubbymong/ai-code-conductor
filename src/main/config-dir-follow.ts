/**
 * The CONFIG folder follows the resources folder (aicc_planning#452).
 *
 * First-run setup chooses the resources folder while the app runs, AFTER
 * start-up has already written to CONFIG in the default one (the Conductor
 * secret, the price lists, whatever else boots before the setup screen).
 * getConfigDir names the chosen folder from the moment it is set; this module
 * moves what was written before that:
 *
 *  - followResourcesDirectoryChanges: at the choice, each settings file the old
 *    CONFIG holds and the chosen one does not is copied across. It runs inside
 *    setResourcesDirectory, so before the setup screen is answered, and so
 *    before the window loads the settings it will show and save.
 *
 *  - recoverFirstRunConfig: once, at start, for a user an earlier build already
 *    caught. Before this fix the whole first session (settings, app-meta, the
 *    onboarding record, lastSeenVersion, the update channel) went to the default
 *    folder's CONFIG, and every later start read the chosen folder's, which
 *    had none of it. Those files are still where that session left them.
 *
 * Both only ADD. A file the chosen folder already has is never replaced: it is
 * the newer one, since everything after the choice was written there. Nothing in
 * the old folder is deleted or changed; a short note is added beside its files
 * (COPIED_NOTE_NAME) to say they were copied and where to, and that note is what
 * makes the start-up recovery run once only. Without it a later start would copy
 * the old files again over any the user has since removed.
 */

import { join, resolve } from 'path'
import { constants, copyFileSync, existsSync, lstatSync, readdirSync, realpathSync, utimesSync, writeFileSync } from 'fs'
import { CONFIG_BACKUP_DIR_NAME, ensureConfigDir, getConfigDir, isSecretConfigFileName } from './config-manager'
import { hardenCredentialFile } from './account-profiles'
import { firstRunResourcesDirectory, onResourcesDirectoryChanged } from './data-paths'
import { logError, logInfo } from './debug-logger'

/** The note left in an old CONFIG folder once its files were copied. Not a
 *  .json file, so no backup, load or copy ever takes it for a settings file. */
export const COPIED_NOTE_NAME = 'SETTINGS-COPIED-TO-CHOSEN-FOLDER.txt'

/** Two spellings of one folder: by real path when it exists, else resolved;
 *  case-insensitively on Windows and macOS, as their file systems compare. */
function sameFolder(a: string, b: string): boolean {
  const canon = (p: string): string => {
    let out: string
    try { out = realpathSync.native(p) } catch { out = resolve(p) }
    out = out.replace(/[\\/]+$/, '')
    return process.platform === 'win32' || process.platform === 'darwin' ? out.toLowerCase() : out
  }
  return canon(a) === canon(b)
}

/** A real folder, not a link or junction to one (lstat: never followed). A
 *  linked CONFIG is not read through: whatever it points at is not the app's. */
function isPlainFolder(dir: string): boolean {
  try {
    return lstatSync(dir).isDirectory()
  } catch {
    return false
  }
}

/** The settings files in a CONFIG folder: its top-level *.json files, as the
 *  daily backup takes them, less the copies kept aside as corrupt. */
function settingsFileNames(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.json') && !name.includes('.corrupt-'))
}

/**
 * Copy each settings file in `fromDir` that `toDir` does not have, and return
 * the names copied. A file already in `toDir` is never replaced: the copy is
 * made with COPYFILE_EXCL, so the check and the write are one step, and a link
 * planted at the name is refused rather than written through. Only plain files
 * are copied (lstat), each keeps the time it was last written, and a secret one
 * is made owner-only again. A file that fails is logged and the rest go on.
 */
function copyMissingSettingsFiles(fromDir: string, toDir: string): string[] {
  const copied: string[] = []
  for (const name of settingsFileNames(fromDir)) {
    const src = join(fromDir, name)
    const dest = join(toDir, name)
    try {
      const st = lstatSync(src)
      if (!st.isFile()) continue
      copyFileSync(src, dest, constants.COPYFILE_EXCL)
      try { utimesSync(dest, st.atime, st.mtime) } catch { /* the time is a courtesy */ }
      if (isSecretConfigFileName(name)) hardenCredentialFile(dest)
      copied.push(name)
    } catch (err) {
      // The chosen folder's own file wins, silently: that is the rule, not a failure.
      if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') continue
      logError(`[config-manager] could not copy ${name} from ${fromDir} to ${toDir}: ${err}`)
    }
  }
  return copied
}

/** Write the note into `fromDir` (created fresh: an existing note is left as it
 *  is). 'exists' when there is one already, 'failed' when it could not be made. */
function writeCopiedNote(fromDir: string, toDir: string): 'written' | 'exists' | 'failed' {
  const text = [
    'AI Code Conductor copied the settings files in this folder to:',
    `  ${toDir}`,
    `on ${new Date().toISOString()}, the CONFIG folder of the Resources folder chosen in first-run setup.`,
    'A file that folder already had was kept as it was. This folder was left as it was too,',
    'and the app no longer reads it.',
    '',
  ].join('\n')
  try {
    writeFileSync(join(fromDir, COPIED_NOTE_NAME), text, { encoding: 'utf8', flag: 'wx' })
    return 'written'
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') return 'exists'
    logError(`[config-manager] could not write the note in ${fromDir}: ${err}`)
    return 'failed'
  }
}

/** At the choice: carry the old CONFIG's files over to the new one. */
function carryOverAtChoice(fromDir: string): void {
  try {
    const toDir = getConfigDir()
    if (sameFolder(fromDir, toDir)) return
    // Nothing was written there (or it is a link, not followed).
    if (!isPlainFolder(fromDir) || settingsFileNames(fromDir).length === 0) return
    // The chosen CONFIG made as every config write makes it (no junction, owner-only).
    ensureConfigDir()
    const copied = copyMissingSettingsFiles(fromDir, toDir)
    // So the start-up recovery never copies these again later.
    writeCopiedNote(fromDir, toDir)
    logInfo(`[config-manager] the resources folder was chosen: ${copied.length} settings file(s) carried over from ${fromDir} to ${toDir}${copied.length ? ` (${copied.join(', ')})` : ''}`)
  } catch (err) {
    logError(`[config-manager] carrying the settings over to the chosen folder failed: ${err}`)
  }
}

/**
 * Follow the resources folder: when it changes while the app runs, carry the
 * old CONFIG's files over (see the top of this file), then run `afterMove`, for
 * a main-process store that read its file at start from the old folder and must
 * read it again from the new one. Called once at start, before any IPC handler
 * is registered (index.ts). Returns the unsubscribe.
 */
export function followResourcesDirectoryChanges(afterMove?: () => void): () => void {
  return onResourcesDirectoryChanged((_resourcesDir, previousDir) => {
    if (previousDir) carryOverAtChoice(join(previousDir, 'CONFIG'))
    if (afterMove) {
      try { afterMove() } catch (err) { logError(`[config-manager] a store did not follow the new settings folder: ${err}`) }
    }
  })
}

/**
 * Once, at start, before anything reads or writes CONFIG: recover a first
 * session that an earlier build wrote to the default folder's CONFIG after the
 * user had chosen another Resources folder. Returns the names copied.
 *
 * It acts only when all of these hold, and otherwise does nothing:
 *  - this is not a dev or end-to-end run, and the CONFIG in use is not the
 *    default folder's (a user who kept the default has nothing to recover);
 *  - the default folder's CONFIG is a real folder with settings files in it;
 *  - it has no daily backups folder. The backup runs at every start, and that
 *    first session started before its CONFIG existed, so it made none; any
 *    later start from that folder would have. A folder WITH backups was a
 *    folder in use, which its owner moved away from: it is left alone, so no
 *    old file of theirs comes back;
 *  - it has no note yet (this ran before, or the choice already carried the
 *    files over);
 *  - the chosen CONFIG can be made (a network or removable drive that is not
 *    there yet throws, and the next start tries again).
 *
 * The note is written BEFORE anything is copied, and nothing is copied when it
 * cannot be: a recovery that could repeat would copy the old files again, at a
 * later start, over files the user has removed since.
 */
export function recoverFirstRunConfig(): string[] {
  try {
    const firstRun = firstRunResourcesDirectory()
    if (!firstRun) return []
    const fromDir = join(firstRun, 'CONFIG')
    const toDir = getConfigDir()
    if (sameFolder(fromDir, toDir)) return []
    if (!isPlainFolder(fromDir)) return []
    if (existsSync(join(fromDir, CONFIG_BACKUP_DIR_NAME))) return []
    if (existsSync(join(fromDir, COPIED_NOTE_NAME))) return []
    if (settingsFileNames(fromDir).length === 0) return []
    ensureConfigDir()
    if (writeCopiedNote(fromDir, toDir) !== 'written') return []
    const copied = copyMissingSettingsFiles(fromDir, toDir)
    logInfo(`[config-manager] recovered a first run's settings from ${fromDir} into ${toDir}: ${copied.length ? copied.join(', ') : 'none were missing'}`)
    return copied
  } catch (err) {
    logError(`[config-manager] recovering a first run's settings failed (non-fatal): ${err}`)
    return []
  }
}
