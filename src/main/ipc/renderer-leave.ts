// When a renderer is gone, or no longer the page that asked: the one rule for
// "let go of what that page held", lifted out of the Accounts handlers
// (provider-accounts-handlers.ts keeps its own copy of the same three
// listeners for its usage streams; it moves onto this later).
//
// A renderer has left when its web contents is destroyed, its process
// crashes or is killed, or its MAIN frame starts a navigation to another
// document. A same-document navigation (a hash or history change) and a
// subframe's navigation are not leaving.
import type { WebContents } from 'electron'

/**
 * Run `fn` once, the first time `sender` leaves. Returns a detach that takes
 * the listeners off without running `fn`; the listeners also come off when
 * `fn` runs, so nothing is left on a renderer that has gone. A renderer that
 * is already gone is no error: the listeners are simply not there.
 */
export function onRendererLeave(sender: WebContents, fn: () => void): () => void {
  let done = false
  const detach = (): void => {
    done = true
    try { sender.removeListener('destroyed', gone) } catch { /* a renderer gone already */ }
    try { sender.removeListener('render-process-gone', gone) } catch { /* a renderer gone already */ }
    try { sender.removeListener('did-start-navigation', navigated as never) } catch { /* a renderer gone already */ }
  }
  function gone(): void {
    if (done) return
    detach()
    fn()
  }
  // Electron calls this with a details object (isMainFrame, isSameDocument);
  // older signatures passed (event, url, isInPlace, isMainFrame): both read.
  function navigated(details: unknown, _url?: unknown, isInPlace?: unknown, isMainFrame?: unknown): void {
    const d = details && typeof details === 'object' ? details as { isMainFrame?: unknown; isSameDocument?: unknown } : {}
    const main = typeof isMainFrame === 'boolean' ? isMainFrame : d.isMainFrame === true
    const sameDocument = typeof isInPlace === 'boolean' ? isInPlace : d.isSameDocument === true
    if (main && !sameDocument) gone()
  }
  try { sender.once('destroyed', gone) } catch { /* a renderer gone already */ }
  try { sender.on('render-process-gone', gone) } catch { /* a renderer gone already */ }
  try { sender.on('did-start-navigation', navigated as never) } catch { /* a renderer gone already */ }
  return detach
}
