/**
 * 2.1.3-beta.43 (FLT43 PR 6): a utility process's post to the main process that never throws. The main process may be
 * gone while the app quits, and a post to it then threw on whatever path was posting.
 *
 * No default export (project convention).
 */
export function quietPost<M>(port: { postMessage(msg: M): void }): (msg: M) => void {
  return (msg) => {
    try {
      port.postMessage(msg)
    } catch {
      /* the main process has gone */
    }
  }
}
