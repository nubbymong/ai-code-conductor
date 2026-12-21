import { isThisMachinesOwnAddress } from '../../shared/terminal-link'
import { tabRunsOnAMachine } from '../hooks/useRunsOnAMachine'
import { sayLinkNotOpened } from './linkNotOpened'

/**
 * The browser pane's own address rule, for the window (2.1.3-beta.42, PARI42 PR 7, D11).
 *
 * The pane, a page button and the page watch all use this computer's browser and this computer's network. An address that names the
 * computer it is read on (localhost, 127.0.0.1, [::1], 0.0.0.0, and the spellings the URL parser folds to them: src/shared/terminal-link.ts
 * isThisMachinesOwnAddress, the one rule, the one table of hosts) for a tab on ANOTHER machine means that machine's dev server, so opening
 * or probing it here shows the wrong thing. A tab on this computer opens its own localhost as ever.
 *
 * This only decides what the window asks of main and says why when it does not ask. Main's pane doors (ipc/webview-handlers.ts) read the
 * same rule against its own records and never rest on the window's word.
 */
export function ownAddressOfAnotherMachine(tabId: string, url: unknown): boolean {
  return isThisMachinesOwnAddress(url) && tabRunsOnAMachine(tabId)
}

/** The same, said once in the tab's toast ("On the other machine") when it holds; true when it does. */
export function refuseOwnAddressOfAnotherMachine(tabId: string, url: unknown): boolean {
  if (!ownAddressOfAnotherMachine(tabId, url)) return false
  sayLinkNotOpened(tabId, 'other-machine')
  return true
}
