/**
 * The spelling check fetches nothing (2.1.3-beta.43, #872).
 *
 * On macOS the system's own spelling checker is used and Electron downloads no
 * dictionary. On Windows the system's checker is used too, but for a language
 * it has no checker for, and on Linux for every language, Chromium downloads a
 * dictionary file from Google's servers with nothing said. This app's text
 * boxes are prompts and names, so nothing is downloaded: every session's
 * dictionary address is set to one that no server can have.
 *
 * On Linux, where without a download there is nothing to check with, the check
 * is off and no address is asked for at all. The check being off is not enough
 * for that: Chromium begins to load a session's dictionaries as the session is
 * made, before this runs, and asks for the address once it has found no file.
 * Emptying the session's list of languages here drops that load.
 * tests/e2e/spell-dictionary.spec.ts holds this on the built app (CI).
 */
import type { Session } from 'electron'

/** Where Chromium is told to look for a dictionary: `.invalid` is reserved (RFC 2606), so no server answers it. */
export const NO_DICTIONARY_URL = 'https://no-dictionary-download.invalid/'

export function keepSpellCheckLocal(ses: Session, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'darwin') return // The system's checker alone; Electron's calls below do nothing there.
  if (platform !== 'win32') {
    ses.setSpellCheckerLanguages([])
    ses.setSpellCheckerEnabled(false)
  }
  ses.setSpellCheckerDictionaryDownloadURL(NO_DICTIONARY_URL)
}
