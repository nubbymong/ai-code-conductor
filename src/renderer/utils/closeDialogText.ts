import type { UpdateKeepTabs } from '../../shared/update-keep'
import { persistentTab } from '../../shared/ssh-persistent'

/**
 * Which open tabs the close and update dialog (KeepRunningDialog) says keep
 * running, and which it asks main about.
 *
 * - SSH sessions that keep running on their hosts (sshKeepsRunning): an SSH
 *   Persistent tab, which a quit or an update detaches from, and the next
 *   start reattaches to. Close all leaves them running too: their tabs
 *   close, but nothing ends them on the host.
 * - the open local tabs that are saved (updateKeepQuestion): only a local
 *   tab's session can be held by the session helper here, so main is asked
 *   which of them an update keeps running (update:sessionsKept). A transient
 *   tab (a sign-in on a machine you added, an install) is never saved, and a
 *   tab that has not started (neverStarted: its provider off, its launch
 *   refused) has no session to hold, so neither is asked about. A local
 *   sign-in tab (Add account, Sign in again) is saved, and counts as a
 *   Terminal only tab.
 */

/** What the dialogs read of an open tab (a sessionStore Session is one). */
export interface CloseDialogTab {
  id: string
  sessionType: 'local' | 'ssh'
  shellOnly?: boolean
  transient?: boolean
  sshConfig?: { detachable?: boolean }
  sshTmuxPersistent?: boolean
  remoteVia?: 'helper'
  remoteNotKept?: true
  remoteAnchored?: true
  neverStarted?: boolean
}

/**
 * An SSH tab whose session keeps running on its host when the app closes or
 * updates, by the app's own rule for SSH Persistent, the one main's route
 * goes by (shared/ssh-persistent.ts persistentTab): its config's Connection
 * (a config that never chose one is SSH Persistent: `detachable` absent or
 * true), and not a Terminal only tab. What its tab runs wins over the
 * config:
 * - kept by the session helper there (remoteVia), not kept by that machine
 *   or ending with its connection (remoteNotKept, remoteAnchored), or on the
 *   usual path without tmux (sshTmuxPersistent false);
 * - a tab that started nothing (neverStarted: its provider off, its launch
 *   refused) runs nothing on its host.
 */
export function sshKeepsRunning(t: CloseDialogTab): boolean {
  if (t.sessionType !== 'ssh' || !t.sshConfig || t.transient || t.neverStarted) return false
  if (t.remoteNotKept || t.remoteAnchored) return false
  if (t.remoteVia === 'helper') return !t.shellOnly
  return persistentTab(t.sshConfig, t.shellOnly === true) && t.sshTmuxPersistent !== false
}

/** An agent session tab that started nothing (see the file's head). A
 *  Terminal only tab is never this kind. */
function startedNothing(t: CloseDialogTab): boolean {
  return t.neverStarted === true && !t.shellOnly
}

/** The update dialog's question to main: the open local tabs that are saved
 *  (not a transient tab, which is never saved), split into agent sessions
 *  and Terminal only tabs. Only a local tab's session can be held by the
 *  helper here, and a tab that has not started has no session to hold, so it
 *  is not asked about. */
export function updateKeepQuestion(tabs: ReadonlyArray<CloseDialogTab>): UpdateKeepTabs {
  const local = tabs.filter((t) => t.sessionType === 'local' && !t.transient)
  return {
    agents: local.filter((t) => !t.shellOnly && !startedNothing(t)).map((t) => t.id),
    terminals: local.filter((t) => t.shellOnly).map((t) => t.id),
  }
}
