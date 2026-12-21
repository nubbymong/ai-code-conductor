import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS, TOAST_WORDS } from '../lib/tab-toast-words'
import { parentOfPartnerPtyId } from '../../shared/multi-spawn-rule'
import type { TerminalLinkWhy } from '../../shared/terminal-link'

/**
 * A link that did not open, said once in the tab's own toast (MACU42 pull request 1): "On the other machine" for an address of this
 * computer printed in a session on another machine, "Not opened" for any other reason. Never silence. `ptyId` is the terminal's: a
 * partner terminal's notice goes to its tab.
 *
 * Kept in a module of its own (2.1.3-beta.42, PARI42 PR 7, D11) so the browser pane's store can say it without loading the sign-in
 * code that first said it (utils/hostSignIn.ts, which still exports it under the same name).
 */
export function sayLinkNotOpened(ptyId: string, why: TerminalLinkWhy = 'refused'): void {
  const tabId = parentOfPartnerPtyId(ptyId) ?? ptyId
  const away = why === 'other-machine'
  usePasteHintStore.getState().notify(tabId, {
    text: away ? TOAST_WORDS.linkOtherMachine : TOAST_WORDS.linkNotOpened,
    title: away ? 'Not opened here: the address is that machine\'s own' : undefined,
    tone: 'info',
    ms: TOAST_MS.paste,
  })
}
