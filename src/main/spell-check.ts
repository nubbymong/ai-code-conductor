/**
 * The spelling check fetches nothing (2.1.3-beta.43, #872).
 *
 * On macOS the system's own spelling checker is used and Electron downloads no
 * dictionary. On Windows the system's checker is used too, but for a language
 * it has no checker for, and on Linux for every language, Chromium downloads a
 * dictionary file from Google's servers with nothing said. This app's text
 * boxes are prompts and names, so nothing is downloaded: every session's
 * dictionary address is set to one that no server can have, and on Linux, where
 * without a download there is nothing to check with, the check is off.
 * tests/e2e/spell-dictionary.spec.ts holds this on the built app (CI).
 */
import type { Session } from 'electron'

/** Where Chromium is told to look for a dictionary: `.invalid` is reserved (RFC 2606), so no server answers it. */
export const NO_DICTIONARY_URL = 'https://no-dictionary-download.invalid/'

export function keepSpellCheckLocal(ses: Session, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'darwin') return // The system's checker alone; Electron's two calls below do nothing there.
  ses.setSpellCheckerDictionaryDownloadURL(NO_DICTIONARY_URL)
  if (platform !== 'win32') ses.setSpellCheckerEnabled(false)
}
