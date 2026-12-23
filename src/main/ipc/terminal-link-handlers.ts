// A link clicked in a terminal, opened in the system browser (2.1.3-beta.42,
// MACU42 pull request 1, #788).
//
// SECURITY CONTROL (ADR-009): this decides what reaches `shell.openExternal`
// for a terminal, so it is main's own check on a channel of its own:
//  - The address is parsed HERE (src/shared/terminal-link.ts): http and https
//    only, no credentials on an http one, and the OS is handed the parsed
//    address, never the window's text. The window asked the same rule first
//    only to say why a link did not open; nothing it sends loosens this.
//  - The shared `shell:openExternal` (index.ts) stays https only for every
//    other caller and is not touched. There is no argument, flag or channel
//    name a window can send to make it take http: the handler reads two
//    values, the address and the terminal's id, and nothing else.
//  - An address that names the computer it is read on (localhost, 127.0.0.1,
//    [::1], 0.0.0.0) printed in a terminal on ANOTHER machine is that
//    machine's, not this computer's, so it opens nothing and says why. Where a
//    terminal runs is main's own record, never the window's word: the helper's
//    record of the tab, else the saved session's type (github/session/
//    runs-elsewhere.ts, the one question for "does this run elsewhere"). A
//    partner terminal is read by its own place: the session's machine's
//    (`-partner`) is that machine's, this computer's (`-partner-here`) is not.
//  - The channel answers only the app's own window, its top frame.
//
// The window turns the answer into its one short toast (renderer
// utils/hostSignIn.ts sayLinkNotOpened).
import { ipcMain, shell, type BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import type { SavedSession } from '../../shared/types'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId } from '../../shared/multi-spawn-rule'
import { isThisMachinesOwnAddress, terminalLinkHref, type TerminalLinkAnswer } from '../../shared/terminal-link'
import { runsElsewhere } from '../github/session/runs-elsewhere'
import { isRemoteHelperTab } from '../remote-helper'
import { peekSessionState } from '../session-state'
import { appWindowSender } from './trusted-sender'

/** What the check reads: all of it main's own. */
export interface TerminalLinkDeps {
  openExternal: (href: string) => Promise<void>
  /** The helper's record: this terminal was started through it, on a machine. */
  startedOnAMachine: (ptyId: string) => boolean
  /** The saved sessions, as far as their place goes. May throw: then nothing opens for an address of this computer. */
  savedSessions: () => ReadonlyArray<Pick<SavedSession, 'id' | 'sessionType'>>
}

const REFUSED: TerminalLinkAnswer = Object.freeze({ opened: false, why: 'refused' })
const OTHER_MACHINE: TerminalLinkAnswer = Object.freeze({ opened: false, why: 'other-machine' })

/**
 * Does the terminal `ptyId` run on another machine? A partner of this
 * computer (`-partner-here`) never does. A partner on the session's machine
 * (`-partner`) does when its own record says so or its session runs there. A
 * session does when the helper started it on a machine or it is saved as one.
 */
function terminalRunsOnAMachine(ptyId: string, deps: TerminalLinkDeps): boolean {
  const place = partnerPlaceOfPtyId(ptyId)
  if (place === 'here') return false
  if (deps.startedOnAMachine(ptyId)) return true
  const session = parentOfPartnerPtyId(ptyId) ?? ptyId
  return runsElsewhere(session, deps.savedSessions(), deps.startedOnAMachine)
}

/**
 * Does an address of this computer's own (localhost, 127.0.0.1, any spelling the URL parser folds to them) belong to a session on another
 * machine? The browser pane's doors ask it (2.1.3-beta.42, PARI42 PR 7, D11, ipc/webview-handlers.ts): the pane is this computer's browser, so
 * the address of a dev server on the session's machine is not one it can show. The same rule and the same two records as the terminal's door,
 * through terminalRunsOnAMachine, so there is no second table of hosts and no second reading of where a session runs. A record that cannot be
 * read counts as another machine: an own address is never opened on a guess. Any other address needs no record.
 */
export function ownAddressOfAnotherMachine(href: unknown, sessionId: string, deps: TerminalLinkDeps = realDeps()): boolean {
  if (!isThisMachinesOwnAddress(href)) return false
  try {
    return terminalRunsOnAMachine(sessionId, deps)
  } catch {
    return true
  }
}

/**
 * The check and the open for one click: `url` is the window's text, `sessionId`
 * the id of the terminal it was clicked in (a session's, or its partner's).
 */
export async function openTerminalLinkFor(deps: TerminalLinkDeps, url: unknown, sessionId: unknown): Promise<TerminalLinkAnswer> {
  if (typeof sessionId !== 'string' || sessionId === '') return REFUSED
  const href = terminalLinkHref(url)
  if (!href) return REFUSED
  // Where the terminal runs matters only for an address of this computer: any
  // other address is the same from every machine, and no record is read for it.
  if (isThisMachinesOwnAddress(href)) {
    try {
      if (terminalRunsOnAMachine(sessionId, deps)) return OTHER_MACHINE
    } catch {
      return REFUSED
    }
  }
  try {
    await deps.openExternal(href)
  } catch {
    return REFUSED
  }
  return { opened: true }
}

function realDeps(): TerminalLinkDeps {
  return {
    openExternal: (href) => shell.openExternal(href),
    startedOnAMachine: isRemoteHelperTab,
    savedSessions: () => peekSessionState()?.sessions ?? [],
  }
}

export function registerTerminalLinkHandlers(getWindow: () => BrowserWindow | null, deps: TerminalLinkDeps = realDeps()): void {
  const fromApp = appWindowSender(getWindow)
  // Two values and no more: a third argument a window sends is never read.
  ipcMain.handle(IPC.SHELL_OPEN_TERMINAL_LINK, async (e, url: unknown, sessionId: unknown): Promise<TerminalLinkAnswer> => {
    if (!fromApp(e)) return REFUSED
    return openTerminalLinkFor(deps, url, sessionId)
  })
}
