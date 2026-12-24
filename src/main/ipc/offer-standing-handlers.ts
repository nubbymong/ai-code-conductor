/**
 * session:offerStanding (2.1.3-beta.43, WAIT42 PR 8, #825): the Resume sessions window asks whether each saved session its machine keeps is still
 * there. A read with no argument: main takes the ids and the machines from its own saved file (remote-helper/offer-standing.ts) and answers held,
 * ended or no-answer. Trusted sender (ADR-009): the app's own window, its main frame only; anything else, any argument, or no saved session kept on a
 * machine, is answered null.
 */
import { ipcMain } from 'electron'
import type { BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { appWindowSender } from './trusted-sender'
import { createOfferStanding, type OfferStandingSources } from '../remote-helper/offer-standing'
import { listingOfMachine } from '../remote-helper'
import { remoteSessionId } from '../remote-helper/session'
import { peekSessionState } from '../session-state'

const appSources: OfferStandingSources = { saved: peekSessionState, listing: listingOfMachine, sidOf: remoteSessionId, now: () => Date.now() }

export function registerOfferStandingHandlers(getWindow: () => BrowserWindow | null, sources: OfferStandingSources = appSources): void {
  const fromAppWindow = appWindowSender(getWindow)
  const read = createOfferStanding(sources)
  ipcMain.handle(IPC.SESSION_OFFER_STANDING, (event, ...args: unknown[]) => {
    if (!fromAppWindow(event) || args.length > 0) return null
    return read()
  })
}
