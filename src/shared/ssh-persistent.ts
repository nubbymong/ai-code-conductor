// The SSH Persistent rule for a tab, shared by main's route
// (main/remote-helper/route.ts, remote-helper/index.ts) and the close and
// update dialogs (renderer/utils/closeDialogText.ts), so
// what the dialogs say keeps running on a host is the rule main goes by, not
// a copy of it. Pure: its one import is a pattern in a shared file that has
// none but types. No default export (project convention).

import { REMOTE_DID_RE } from './remote-machines'

/** Whether a tab is SSH Persistent by its config and kind: its config's
 *  Connection (no `detachable` value, or true), and not a plain terminal
 *  (2.1.3-beta.26: a Terminal only tab or a partner terminal
 *  ends with its tab, as its plain connection does on the usual path). */
export function persistentTab(ssh: { detachable?: boolean }, shellOnly: boolean): boolean {
  return ssh.detachable !== false && !shellOnly
}

/** The one reading of "its machine keeps this tab's session": an SSH tab
 *  with the saved mark (remoteVia 'helper' with its machine's device id, as
 *  main's own reading of the saved file takes it) AND an SSH Persistent
 *  Connection that is not a Terminal only tab (persistentTab), which is what
 *  main routes by and a launch reads (renderer/utils/sessionLaunch.ts
 *  isHelperTab). The mark alone is not enough: a marked tab whose own record
 *  says SSH (detachable false) ended with the app, and a Terminal only tab
 *  is never kept. Read today by closeDeclinedTabs (Don't open), for a tab the
 *  saved file offers. It is meant for the window a later change adds (a tab
 *  left out one by one) and for main's reading of the saved file; main
 *  (config-accounts.ts, session-accounts.ts) and the renderer
 *  (hostAccountsStore.ts, helperSwitch.ts, isHelperTab) still hold a reading
 *  of the mark of their own, which this change leaves as it is. Takes what it
 *  is given with no trust: a saved file can say anything. */
export function keptOnMachine(
  tab: {
    sessionType?: string
    shellOnly?: boolean
    remoteVia?: string
    remoteDid?: unknown
    sshConfig?: { detachable?: boolean } | null
  } | null | undefined,
): boolean {
  if (!tab || tab.sessionType !== 'ssh') return false
  const ssh = tab.sshConfig
  if (!ssh || typeof ssh !== 'object') return false
  if (tab.remoteVia !== 'helper' || typeof tab.remoteDid !== 'string' || !REMOTE_DID_RE.test(tab.remoteDid)) return false
  return persistentTab(ssh, tab.shellOnly === true)
}
