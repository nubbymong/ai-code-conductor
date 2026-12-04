// The SSH Persistent rule for a tab, shared by main's route
// (main/remote-helper/route.ts, remote-helper/index.ts) and the close and
// update dialogs (renderer/utils/closeDialogText.ts, aicc_planning#514), so
// what the dialogs say keeps running on a host is the rule main goes by, not
// a copy of it. Pure and dependency-free. No default export (project
// convention).

/** Whether a tab is SSH Persistent by its config and kind: its config's
 *  Connection (no `detachable` value, or true), and not a plain terminal
 *  (2.1.3-beta.26, planning #485: a Terminal only tab or a partner terminal
 *  ends with its tab, as its plain connection does on the usual path). */
export function persistentTab(ssh: { detachable?: boolean }, shellOnly: boolean): boolean {
  return ssh.detachable !== false && !shellOnly
}
