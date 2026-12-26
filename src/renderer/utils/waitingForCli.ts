/**
 * 2.1.3-beta.45: a start that waits for the check of its assistant's program says so in the tab's toast
 * (stores/pasteHintStore, components/TabToast): "Waiting for" and the assistant's name, held until the start answers
 * (or a Restart of the tab resolves it). Main sends the word (shared/cli-check-note.ts).
 */
import { waitingFor } from '../lib/tab-toast-words'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { providerView, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useSessionStore } from '../stores/sessionStore'
import { tabRunStamp } from '../components/TabToast'

/** The giver of the toast: what takes it down names it. */
export const CLI_CHECK_ORIGIN = 'cli-check'
/** The longest the toast stays by itself. The start's answer takes it down long before; this is for a word that
 *  reached the window after that answer. */
export const CLI_CHECK_SAID_LONGEST_MS = 90_000

// The tabs told they wait: a start takes down only what was put up.
const told = new Set<string>()

/** Tab `tabId`'s start waits for its program's check: its toast says so. Nothing where the tab, or the name of its
 *  assistant, is not known. */
export function sayWaitingForCli(tabId: string): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab?.provider) return
  const name = providerView(useProviderAccountsStore.getState().snapshot, tab.provider)?.displayName
  if (!name) return
  told.add(tabId)
  usePasteHintStore.getState().notify(tabId, { text: waitingFor(name), tone: 'info', ms: CLI_CHECK_SAID_LONGEST_MS, origin: CLI_CHECK_ORIGIN, run: tabRunStamp(tab) })
}

/** The start answered, one way or the other: the toast goes. */
export function endWaitingForCli(tabId: string): void {
  if (!told.delete(tabId)) return
  usePasteHintStore.getState().resolve(tabId, CLI_CHECK_ORIGIN)
}
