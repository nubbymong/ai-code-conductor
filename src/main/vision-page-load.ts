// Opening a page in the agent's browser, and waiting until it has loaded
// (vision_navigate and vision_reload in vision-manager.ts).

/** How long a page may take to load before the call answers without its end. */
export const PAGE_LOAD_WAIT_SECONDS = 30
/** How often a wait looks whether the page is still the session's. */
const LOOK_MS = 250

/** The part of a page's DevTools client that is used here. */
export interface PageClient {
  Page: {
    frameNavigated(heard: (e: { frame: { parentId?: string } }) => void): () => void
    loadEventFired(heard: () => void): () => void
  }
  on(event: 'disconnect', heard: () => void): unknown
  removeListener(event: 'disconnect', heard: () => void): unknown
}

/** loaded: its load event came. loading: it did not within the time. none: no
 *  new page was coming. */
export type PageLoad = 'loaded' | 'loading' | 'none'

/**
 * Runs `open` (a navigation or a reload) and waits until the page it opens has
 * loaded.
 *
 * What the browser says is listened to before `open` runs: it can send the
 * load event together with its answer, and the DevTools client hands both over
 * at once. A load counts once a new document has taken the place of the one
 * before, so a late load of the page before is not taken for it; after a
 * redirect by the page's own script the load of the page it leads to counts.
 *
 * `comes` says from the browser's answer whether a new page is coming at all (a
 * part of the page already open, a file and an empty answer bring none), `kept`
 * whether the page is still the session's: a stop of the browser closes it
 * without a word to the listeners. Throws when the connection has ended.
 */
export async function openAndWait<T>(client: PageClient, open: () => Promise<T>, comes: (answer: T) => boolean, kept: () => boolean): Promise<{ answer: T; load: PageLoad }> {
  let opened = false
  let loaded = false
  let ended = false
  let wake = (): void => {}
  const off = [
    client.Page.frameNavigated(({ frame }) => { if (!frame.parentId) { opened = true; loaded = false } }),
    client.Page.loadEventFired(() => { if (opened) { loaded = true; wake() } }),
  ]
  const disconnected = (): void => { ended = true; wake() }
  client.on('disconnect', disconnected)
  try {
    const answer = await open()
    if (!comes(answer)) return { answer, load: 'none' }
    const deadline = Date.now() + PAGE_LOAD_WAIT_SECONDS * 1000
    while (!loaded) {
      if (ended || !kept()) throw new Error('WebSocket connection closed')
      if (Date.now() >= deadline) return { answer, load: 'loading' }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, LOOK_MS)
        wake = () => { clearTimeout(timer); resolve() }
      })
    }
    return { answer, load: 'loaded' }
  } finally {
    for (const stop of off) stop()
    client.removeListener('disconnect', disconnected)
  }
}
