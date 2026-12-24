/**
 * Ask this computer's key store before the built-in browser shows a page with a
 * store of its own (main: browser-store/door.ts). No default export.
 */

/** False: the page stays closed. A window whose bridge cannot ask is not stopped here (main keeps its own door). */
export function askKeyStore(): Promise<boolean> {
  const webview = window.electronAPI.webview
  if (typeof webview?.askKeyStore !== 'function') return Promise.resolve(true)
  return webview.askKeyStore().then((open) => open !== false, () => false)
}
