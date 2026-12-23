/**
 * Splash build line (#384) — what the main process hands the static splash
 * page so it can print "v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22".
 *
 * The splash is a self-contained file:// page with a strict CSP (no inline
 * script, no preload), so the values travel as the loadFile query string and
 * resources/splash/splash-info.js reads them back with URLSearchParams and
 * sets textContent. Only main ever constructs this URL.
 *
 * Electron-free and pure so the unit test can pin the exact query without a
 * BrowserWindow; src/main/index.ts spreads it into loadFile(html, { query }).
 */
import { formatBuildIdentity } from '../shared/build-identity'

export const SPLASH_BUILD_QUERY_KEY = 'build'
/** 2.1.3-beta.42 (WAIT42 PR 6): the still form (reduced motion), and the readings behind a debug flag. Both are flags: absent means off. */
export const SPLASH_STILL_QUERY_KEY = 'still'
export const SPLASH_READINGS_QUERY_KEY = 'readings'

export interface SplashBuildInput {
  version: string
  sha?: string | null
  buildTime?: string | null
}

/** What else main tells the page, as flags: the system asks for reduced motion (the finished mark alone), and the readings of its frame times. */
export interface SplashPageFlags {
  still?: boolean
  readings?: boolean
}

/**
 * `{ build: "<identity line>" }` — the query object for loadFile, and `still=1` or `readings=1` when main asks for them (2.1.3-beta.42, WAIT42
 * PR 6). The page reads each back with URLSearchParams and only ever compares it with "1"; a flag that is off is not in the query at all.
 */
export function splashBuildQuery(input: SplashBuildInput, flags: SplashPageFlags = {}): Record<string, string> {
  const query: Record<string, string> = { [SPLASH_BUILD_QUERY_KEY]: formatBuildIdentity(input) }
  if (flags.still === true) query[SPLASH_STILL_QUERY_KEY] = '1'
  if (flags.readings === true) query[SPLASH_READINGS_QUERY_KEY] = '1'
  return query
}
