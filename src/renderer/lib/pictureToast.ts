/**
 * 2.1.3-beta.42 (lane MACP41, stage 9, #814): the one action of a picture notice whose cause the machine's page can mend, Open
 * Machines. It goes the way a route note's does (lib/routeStateToast.ts): the notice's own action, then OPEN_MACHINES_EVENT, which
 * the Machines page's focus hook answers with that machine's bar at Setup and its row lit once. No other way of opening a machine.
 *
 * No action where the tab's machine cannot be told or is not on the list, and none for an outcome no row can mend (shared/
 * machine-setup-rows.ts PICTURE_MENDED_BY). A note that says to press Check on the Machines page (update helper) offers the page
 * too, with no row to light: the page's own Check is what installs this build's helper.
 */
import type { PasteNotPastedReason } from '../../shared/clipboard-paste'
import { MACHINE_ACTIONS } from '../../shared/machine-reason-words'
import { PICTURE_MENDED_BY } from '../../shared/machine-setup-rows'
import { usePasteHintStore, type ToastAction } from '../stores/pasteHintStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { sessionMachine } from '../utils/hostAccounts'
import { OPEN_MACHINES_EVENT, type OpenMachinesDetail } from '../components/machines/useMachineFocus'
import { wordsOfNote } from './tab-toast-words'

/** What the notice's giver is, so a press sends the notice away. */
export const PICTURE_NOTE_ORIGIN = 'picture'

/** The added machine of tab `sessionId` that is on the list now, or none. */
function machineOfTab(sessionId: string): string | undefined {
  const tab = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  return sessionMachine(tab, useHostAccountsStore.getState().machines)?.did
}

/** The action of the notice for a picture not pasted into `sessionId` for `reason` (its sentence `note`), or none. */
export function pictureNoteAction(sessionId: string, reason: PasteNotPastedReason, note: string): ToastAction | undefined {
  const need = PICTURE_MENDED_BY[reason]
  if (!need && !(reason === 'not-available' && wordsOfNote(note).hint?.includes('update helper'))) return undefined
  const did = machineOfTab(sessionId)
  if (!did) return undefined
  return {
    label: MACHINE_ACTIONS.openMachines,
    run: () => {
      usePasteHintStore.getState().resolve(sessionId, PICTURE_NOTE_ORIGIN)
      // A machine removed since the notice was raised: nothing is opened.
      if (!useHostAccountsStore.getState().machines.some((m) => m.did === did)) return
      const detail: OpenMachinesDetail = need ? { did, need } : { did }
      window.dispatchEvent(new CustomEvent(OPEN_MACHINES_EVENT, { detail }))
    },
  }
}
