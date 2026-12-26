/**
 * The session helper the unpackaged app copies (install.ts bundledHelperPath),
 * for the specs that run an app without it: every terminal then starts the
 * usual way.
 */
import fs from 'node:fs'
import path from 'node:path'

export const APP_HELPER = path.resolve(__dirname, '../../../out/main/helper/target/release', process.platform === 'win32' ? 'aicc-helper.exe' : 'aicc-helper')

/** The helper moved aside, so an app started next has none; the answer puts it
 *  back. A job builds it there, so its absence fails, unless `mayBeAbsent`:
 *  a job that builds none already runs without it. */
export function moveAsideAppHelper(o: { mayBeAbsent?: boolean } = {}): () => void {
  if (!fs.existsSync(APP_HELPER)) {
    if (o.mayBeAbsent) return () => {}
    throw new Error(`the job did not put the session helper where the app reads it (${APP_HELPER})`)
  }
  const kept = `${APP_HELPER}.moved-aside`
  fs.renameSync(APP_HELPER, kept)
  return () => fs.renameSync(kept, APP_HELPER)
}
