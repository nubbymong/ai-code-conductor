/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): main's answer to the restore notice after an
 * app update the user chose Keep running for. For each tab the restore
 * brought back (shared/update-handover.ts HandoverTab), what came of its
 * session through the update:
 *
 * - a tab on this computer: what the session helper made of it at this start
 *   (session-helper/manager.ts handoverOutcomes): kept, or stopped (its
 *   holder ended while the app was closed); else a Terminal only tab starts a
 *   new terminal when opened, and an agent session's tab resumes its
 *   conversation then;
 * - an SSH tab: a Terminal only one starts a new terminal when opened (a
 *   plain terminal is never kept); another goes back to the session its
 *   machine kept (reattach), or starts again when opened, with why it was
 *   not kept (remote-helper/index.ts restoredTabStanding, asked with the
 *   tab's SAVED config, as its start is bound to it).
 *
 * Reads only: nothing is started, ended or asked. The machines added are
 * read as an SSH tab's spawn reads them (remote-helper/index.ts
 * machineSystems), which makes their records file on an install with none
 * yet, as that spawn would; nothing else is written. What goes back is an
 * id, an outcome and a reason key; no config, path or secret. A saved
 * password or sudo password is read only as whether one is saved (the route
 * reads no more of it), and never leaves this module.
 */
import { findSavedConfig } from './spawn-credential-binding'
import { withResolvedRemoteOs, type MachineSystem } from '../shared/remote-os'
import type { SSHOptions } from './ssh-options'
import type { RouteReason } from './remote-helper/route'
import type { RestoredTabStanding } from './remote-helper/index'
import type { HandoverOutcome, HandoverReason, HandoverTab } from '../shared/update-handover'

/** Each route reason as the notice's state (a closed set the renderer words). */
export const ROUTE_REASON_STATE: Readonly<Record<RouteReason, HandoverReason>> = Object.freeze({
  off: 'helperOff',
  sessionUnderTmux: 'notKept',
  restoredUnmarked: 'notKept',
  configUnderTmux: 'notKept',
  cleanUpUnknown: 'notChecked',
  cleanUpUnread: 'notKeptThere',
  container: 'container',
  containerUnread: 'container',
  postCommandShell: 'postConnect',
  windowsPostCommandShell: 'postConnect',
  windowsGitBashCli: 'postConnect',
  windowsContainer: 'container',
  windowsCmdLine: 'postConnect',
  windowsCmdPercent: 'postConnect',
  postCommandOpens: 'postConnect',
  sudoNotByName: 'sudoPassword',
  password: 'passwordSignIn',
  windowsSudo: 'sudoPassword',
  windowsShell: 'windowsShell',
  notAdded: 'machineNotAdded',
  notChecked: 'notChecked',
  noHelper: 'noHelperBuild',
  oldHelper: 'helperUpdateFailed',
})

/** Why a restored SSH tab that is not re-attached was not kept, as the notice's state. */
export function handoverReasonOf(s: Exclude<RestoredTabStanding, 'reattach'>): HandoverReason {
  if (s === 'notPersistent' || s === 'notKeptThere' || s === 'notKept') return s
  return ROUTE_REASON_STATE[s] ?? 'notKept'
}

/** What the answer reads, given by update-handlers.ts (and by tests). */
export interface HandoverDeps {
  /** What the session helper made of these local tabs' sessions (kept or stopped; left out: neither). */
  local: (tabs: ReadonlyArray<{ id: string; terminal: boolean }>) => Promise<ReadonlyMap<string, 'kept' | 'stopped'>>
  /** An SSH tab's saved config as its start is bound to it, or null when it
   *  is gone or not an SSH config (savedSshOf). */
  savedSsh: (configId: string | undefined) => SSHOptions | null
  /** Where the SSH tab stands before it starts (restoredTabStanding). */
  standing: (sessionId: string, tab: { ssh: SSHOptions; configId?: string; provider?: string; marked: boolean }) => RestoredTabStanding
}

/** One outcome for each tab, in the order asked. Never throws: a part that
 *  fails reads as nothing kept (a local tab), or as not kept (an SSH tab). */
export async function handoverOutcomes(tabs: ReadonlyArray<HandoverTab>, deps: HandoverDeps): Promise<HandoverOutcome[]> {
  let local: ReadonlyMap<string, 'kept' | 'stopped'> = new Map()
  try {
    local = await deps.local(tabs.filter((t) => t.where === 'local').map((t) => ({ id: t.id, terminal: t.terminal })))
  } catch {
    /* nothing kept here */
  }
  const out: HandoverOutcome[] = []
  for (const t of tabs) {
    if (t.where === 'local') {
      out.push({ id: t.id, outcome: local.get(t.id) ?? (t.terminal ? 'terminal' : 'resume') })
      continue
    }
    if (t.terminal) {
      out.push({ id: t.id, outcome: 'terminal' })
      continue
    }
    let standing: RestoredTabStanding | 'configGone' = 'notKept'
    try {
      const ssh = deps.savedSsh(t.configId)
      standing = ssh ? deps.standing(t.id, { ssh, ...(t.configId ? { configId: t.configId } : {}), ...(t.provider ? { provider: t.provider } : {}), marked: t.marked === true }) : 'configGone'
    } catch {
      standing = 'notKept'
    }
    if (standing === 'reattach') out.push({ id: t.id, outcome: 'reattach' })
    else out.push({ id: t.id, outcome: 'sshWaits', reason: standing === 'configGone' ? 'configGone' : handoverReasonOf(standing) })
  }
  return out
}

/** What stands in for a saved secret in the block the route is asked with:
 *  the route reads only whether one is saved. */
const SAVED_SECRET = 'saved'

/**
 * An SSH tab's saved config (`configId`), as its start is bound to it
 * (spawn-credential-binding.ts: the saved host, port, user, folder,
 * post-connect command, container runtime, Connection and remote OS), with
 * its remote OS resolved by the machines added (`systems`) and whether a
 * password and a sudo password are saved for it (`saved`). Null when there
 * is no such config, or it is not an SSH one: its start would be refused.
 */
export function savedSshOf(configId: string | undefined, read: { configs: () => unknown; saved: (key: string) => boolean; systems: () => readonly MachineSystem[] }): SSHOptions | null {
  if (!configId) return null
  const config = findSavedConfig(read.configs(), configId)
  if (!config || config.sessionType !== 'ssh' || !config.sshConfig) return null
  const s = config.sshConfig
  const ssh: SSHOptions = {
    host: s.host,
    port: Number(s.port),
    username: s.username,
    remotePath: s.remotePath,
    ...(s.postCommand ? { postCommand: s.postCommand } : {}),
    ...(s.runtime ? { runtime: s.runtime } : {}),
    ...(s.detachable !== undefined ? { detachable: s.detachable } : {}),
    ...(s.remoteOs !== undefined ? { remoteOs: s.remoteOs } : {}),
  }
  return {
    ...withResolvedRemoteOs(ssh, read.systems()),
    ...(read.saved(configId) ? { password: SAVED_SECRET } : {}),
    ...(read.saved(`${configId}_sudo`) ? { sudoPassword: SAVED_SECRET } : {}),
  }
}
