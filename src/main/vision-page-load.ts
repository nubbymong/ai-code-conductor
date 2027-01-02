// Opening a page in the agent's browser, and waiting until it has loaded
// (vision_navigate and vision_reload in vision-manager.ts).

/** How long the call waits for a page before it answers without it. */
export const PAGE_LOAD_WAIT_SECONDS = 30
/** How often a wait looks whether the page is still the session's. */
const LOOK_MS = 250

/** The part of a page's DevTools client that is used here. */
export interface PageClient {
  Page: {
    frameNavigated(heard: (e: { frame: { parentId?: string; loaderId?: string } }) => void): () => void
    loadEventFired(heard: () => void): () => void
    javascriptDialogOpening(heard: (e: { type: string }) => void): () => void
    handleJavaScriptDialog(o: { accept: boolean }): Promise<unknown>
  }
  on(event: 'disconnect', heard: () => void): unknown
  removeListener(event: 'disconnect', heard: () => void): unknown
}

/** loaded: its load event came. loading: the page is there and still loading
 *  when the time is over. none: the browser said that no new page is coming.
 *  unopened: none had come when the time was over. */
export type PageLoad = 'loaded' | 'loading' | 'none' | 'unopened'

/**
 * Runs `open` (a navigation or a reload) and waits until the page it opens has
 * loaded: PAGE_LOAD_WAIT_SECONDS in all, the browser's own answer included,
 * which comes only once the server has answered.
 *
 * What the browser says is listened to before `open` runs: it can send the
 * load event together with its answer, and the DevTools client hands both over
 * at once. `next` says from the answer which document is coming: its loader id,
 * true where the answer names none (a reload), or null when no new page is
 * coming (a part of the page already open, a file, an empty answer). A load
 * counts once that document is there, so the load of the page before is not
 * taken for it; the page its own script leads on to counts as well.
 *
 * A page that asks whether it may be left is left: that is what was asked for.
 * `kept` says whether the page is still the session's: a stop of the browser
 * closes it without a word to the listeners. Throws what `open` throws, and
 * when the connection has ended.
 */
export async function openAndWait<T>(client: PageClient, open: () => Promise<T>, next: (answer: T) => string | true | null, kept: () => boolean): Promise<{ answer?: T; load: PageLoad }> {
  const documents = new Set<string | undefined>()
  let loaded = false
  let ended = false
  let said: { answer: T } | undefined
  let failed: { error: unknown } | undefined
  let wake = (): void => {}
  const off = [
    client.Page.frameNavigated(({ frame }) => { if (!frame.parentId) { documents.add(frame.loaderId); loaded = false } }),
    client.Page.loadEventFired(() => { loaded = true; wake() }),
    client.Page.javascriptDialogOpening(({ type }) => { if (type === 'beforeunload') client.Page.handleJavaScriptDialog({ accept: true }).catch(() => { /* answered already */ }) }),
  ]
  const disconnected = (): void => { ended = true; wake() }
  client.on('disconnect', disconnected)
  const deadline = Date.now() + PAGE_LOAD_WAIT_SECONDS * 1000
  try {
    open().then((answer) => { said = { answer }; wake() }, (error) => { failed = { error }; wake() })
    for (;;) {
      if (failed) throw failed.error
      const coming = said && next(said.answer)
      if (said && coming === null) return { ...said, load: 'none' }
      const there = coming === true ? documents.size > 0 : !!coming && documents.has(coming)
      if (there && loaded) return { ...said, load: 'loaded' }
      if (ended || !kept()) throw new Error('WebSocket connection closed')
      if (Date.now() >= deadline) return { ...said, load: there ? 'loading' : 'unopened' }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, LOOK_MS)
        wake = () => { clearTimeout(timer); resolve() }
      })
    }
  } finally {
    for (const stop of off) stop()
    client.removeListener('disconnect', disconnected)
  }
}
