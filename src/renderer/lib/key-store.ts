/**
 * Ask this computer's key store before the built-in browser shows a page with a
 * store of its own (main: browser-store/door.ts). No default export.
 */
import type { KeptPage, KeyStoreState } from '../../shared/browser-store'

/** How the door stands for this page. A window whose bridge cannot ask is not stopped here (main keeps its own door). */
export function askKeyStore(page: KeptPage): Promise<KeyStoreState> {
  const webview = window.electronAPI.webview
  if (typeof webview?.askKeyStore !== 'function') return Promise.resolve('open')
  return webview.askKeyStore(page).then((stands) => stands, () => 'waiting' as const)
}
