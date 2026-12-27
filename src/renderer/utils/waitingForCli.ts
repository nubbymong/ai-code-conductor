/**
 * 2.1.3-beta.45: a start that waits for the check of its assistant's program says so in the tab's toast
 * (stores/pasteHintStore, components/TabToast): "Waiting for" and the assistant's name, held until the start answers
 * (or a Restart of the tab resolves it). Main sends the word (shared/cli-check-note.ts).
 */
import { ANY_AGENTS, waitingName } from '../lib/commandBroadcast'
import { waitingFor } from '../lib/tab-toast-words'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { useSessionStore } from '../stores/sessionStore'
import { tabRunStamp } from '../components/TabToast'

/** The giver of the toast: what takes it down names it. */
export const CLI_CHECK_ORIGIN = 'cli-check'
/** The longest the toast stays by itself. The start's answer takes it down long before; this is for a word that
 *  reached the window after that answer. */
export const CLI_CHECK_SAID_LONGEST_MS = 90_000

/** Tab `tabId`'s start waits for its program's check: its toast says so, worded as every Waiting for toast is. Nothing
 *  where the tab is not known or runs no assistant to name. */
export function sayWaitingForCli(tabId: string): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  const name = waitingName([tab], [tabId])
  if (name === ANY_AGENTS) return
  usePasteHintStore.getState().notify(tabId, { text: waitingFor(name), tone: 'info', ms: CLI_CHECK_SAID_LONGEST_MS, origin: CLI_CHECK_ORIGIN, run: tabRunStamp(tab) })
}

/** The start answered, one way or the other: the toast goes, if the check put one up. */
export function endWaitingForCli(tabId: string): void {
  usePasteHintStore.getState().resolve(tabId, CLI_CHECK_ORIGIN)
}
