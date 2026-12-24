import { useEffect } from 'react'
import { useSplashUp } from '../lib/splash-hold'

/** What was last said to each door to main (one door per page; a new page, or a test's new stand-in, starts with nothing said). */
const said = new WeakMap<object, boolean>()

/**
 * Says app:ready (2.1.3-beta.42, WAIT42 PR 6, #825) when the word changes, while a splash is up: one boolean, whether a restore of the sessions is under
 * way. `null` says nothing (the app still loads). A word is not said twice running, even by a screen drawn again (App draws a different tree for
 * each of its states, and this is drawn in each). Draws nothing.
 *
 * One word is said with no splash up (2.1.3-beta.43, lane WEBS43): that a restore it said was under way is over. The splash hands over while a restore
 * still runs, and main's save of the browser's stores (browser-store/wiring.ts) waits for the restore's end.
 */
export function AppReady({ word }: { word: boolean | null }): null {
  const up = useSplashUp()
  useEffect(() => {
    if (word === null) return
    const api = (window as unknown as { electronAPI?: { appReady?: (restoring: boolean) => void } }).electronAPI
    if (!api || typeof api.appReady !== 'function') return
    if (!up && !(said.get(api) === true && word === false)) return
    if (said.get(api) === word) return
    said.set(api, word)
    try { api.appReady(word) } catch { /* a word that cannot be said is the splash's backstop's to cover */ }
  }, [up, word])
  return null
}
