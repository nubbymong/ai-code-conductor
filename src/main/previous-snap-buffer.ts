/**
 * The previous Snap's page under Electron 45 (plan 2.1.3-beta.33, lane DB).
 *
 * The previous Snap is the electron-screenshots package (0.6.2, its newest
 * release): the only Snap on macOS and Linux, and on Windows a setting away
 * and the one that takes a press the new Snap cannot do. Its page hands the
 * picture to main from its own preload: `ok` and `save` send
 * `Buffer.from(arrayBuffer)` over IPC. The page is sandboxed (Electron's
 * default for a page without Node), and Electron 45 no longer runs a
 * sandboxed preload with `Buffer` in scope (its breaking changes for 45.0:
 * "Removed: Node.js module shims and Buffer, setImmediate, clearImmediate
 * globals in sandboxed preload scripts"; a sandboxed preload is now a
 * function of require, process, exports, module and global only). That call
 * would throw, and OK and Save would hand main no picture.
 *
 * So main gives that one page's preload world the one thing its preload
 * uses: `Buffer.from(data)`, as a Uint8Array over the same bytes. That is
 * what the preload sent before (its Buffer was a Uint8Array, and IPC carries
 * any Uint8Array the same way), so main receives what it did. It is given
 * only where the world has no global Buffer, each time the page loads. (On
 * Electron 44 and earlier the world has none either: the preload's own
 * `Buffer` was a parameter of the function that wrapped it. The one given
 * here is then shadowed by that parameter, so nothing changes there.)
 *
 * Nothing else changes: not the page's web preferences, its sandbox, its
 * session, its permissions or any other page. The preload world is Electron's
 * context-isolation world (999), which the page's own scripts (the main
 * world) cannot reach; the code given is this constant, never data.
 *
 * No default export (project convention).
 */

/** Electron's context-isolation world: where a page's preload runs. */
export const PRELOAD_WORLD_ID = 999

/** The `Buffer` the previous Snap's preload calls, for a world that has none. */
export const PREVIOUS_SNAP_BUFFER_CODE =
  "if (typeof globalThis.Buffer === 'undefined') {" +
  " Object.defineProperty(globalThis, 'Buffer', {" +
  " value: Object.freeze({ from: (data) => new Uint8Array(data) })," +
  " writable: false, enumerable: false, configurable: false }) }"

/** The parts of the previous Snap's page this uses. */
export interface PreviousSnapPage {
  on?: (event: 'dom-ready', listener: () => void) => unknown
  executeJavaScriptInIsolatedWorld?: (worldId: number, scripts: Array<{ code: string }>) => Promise<unknown>
}

/**
 * Give the previous Snap's page its `Buffer` each time it loads. Returns
 * whether it was set up (false for a page without the two calls). Never
 * throws: a page that is gone, or a call that fails, leaves the press as it
 * would have been.
 */
export function givePreviousSnapItsBuffer(page: PreviousSnapPage | null | undefined): boolean {
  if (!page || typeof page.on !== 'function' || typeof page.executeJavaScriptInIsolatedWorld !== 'function') return false
  const run = page.executeJavaScriptInIsolatedWorld.bind(page)
  try {
    page.on('dom-ready', () => {
      try {
        void run(PRELOAD_WORLD_ID, [{ code: PREVIOUS_SNAP_BUFFER_CODE }]).catch(() => { /* the page is gone */ })
      } catch { /* the page is gone */ }
    })
  } catch {
    return false
  }
  return true
}
