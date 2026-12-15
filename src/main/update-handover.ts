/**
 * 2.1.3-beta.34 (lane UH; the approved update hand-over
 * mockup v1, frames b and c): main's answer to the restore notice after an
 * app update the user chose Keep running for. For each tab the restore
 * brought back (shared/update-handover.ts HandoverTab), what came of its
 * session through the update:
 *
 * - a tab on this computer: what the session helper made of it at this start
 *   (session-helper/manager.ts handoverOutcomes): kept, or stopped (its
 *   holder ended while the app was closed; 2.1.3-beta.38: or, with the
 *   reason notKept, this start ended it by its own rule); else a Terminal
 *   only tab starts a new terminal when opened, and an agent session's tab
 *   resumes its conversation then;
 * - an SSH tab: a Terminal only one starts a new terminal when opened (a
 *   plain terminal is never kept); another goes back to the session its
 *   machine kept (reattach), or starts again when opened, with why it was
 *   not kept (remote-helper/index.ts restoredTabStanding, asked with the
 *   tab's SAVED config, as its start is bound to it). A tab with the mark
 *   (its session is its machine's session helper's) is also asked of that
 *   machine's list mode, once for each machine (holdersGone): one whose
 *   holder ended while the app was closed starts again when opened, with
 *   Session ended.
 *
 * Nothing is started, ended or asked of the user. The machines added are
 * read as an SSH tab's spawn reads them (remote-helper/index.ts
 * machineSystems), which makes their records file on an install with none
 * yet, as that spawn would; list mode is the exec a tab's start runs (it
 * drops only the machine's own records of holders that have ended); nothing
 * else is written. What goes back is an
 * id, an outcome and a reason key; no config, path or secret. A saved
 * password or sudo password is read only as whether one is saved (the route
 * reads no more of it), and never leaves this module.
 */
import { findSavedConfig } from './spawn-credential-binding'
import { withResolvedRemoteOs, type MachineSystem } from '../shared/remote-os'
import type { SSHOptions } from './ssh-options'
import type { RouteReason } from './remote-helper/route'
import type { RestoredTabStanding } from './remote-helper/index'
import type { HandoverOutcome, HandoverReason, HandoverTab, LocalHandover } from '../shared/update-handover'
import type { DetachedRemoteLiveness } from '../shared/types'

/** Each route reason as the notice's state (a closed set the renderer words). */
export const ROUTE_REASON_STATE: Readonly<Record<RouteReason, HandoverReason>> = Object.freeze({
  sessionUnderTmux: 'notKept',
  restoredUnmarked: 'notKept',
  configUnderTmux: 'notKept',
  cleanUpUnknown: 'notChecked',
  cleanUpUnread: 'notKeptThere',
  containerUnread: 'container',
  containerNotFound: 'container',
  containerStopped: 'container',
  containerNotSupported: 'container',
  containerNoEngine: 'container',
  containerSudo: 'sudoPassword',
  containerPostCommand: 'postConnect',
  postCommandShell: 'postConnect',
  windowsPostCommandShell: 'postConnect',
  windowsGitBashCli: 'postConnect',
  windowsContainer: 'container',
  windowsCmdLine: 'postConnect',
  windowsCmdPercent: 'postConnect',
  postCommandOpens: 'postConnect',
  sudoNotByName: 'sudoPassword',
  password: 'passwordSignIn',
  passwordSaved: 'passwordSignIn',
  windowsSudo: 'sudoPassword',
  windowsShell: 'windowsShell',
  notAdded: 'machineNotAdded',
  notChecked: 'notChecked',
  noHelper: 'noHelperBuild',
  oldHelper: 'helperUpdateFailed',
  launch: 'notKept',
})

/** Why a restored SSH tab that is not re-attached was not kept, as the notice's state. */
export function handoverReasonOf(s: Exclude<RestoredTabStanding, 'reattach'>): HandoverReason {
  if (s === 'notPersistent' || s === 'notKeptThere' || s === 'notKept') return s
  return ROUTE_REASON_STATE[s] ?? 'notKept'
}

/** What the answer reads, given by update-handlers.ts (and by tests). */
export interface HandoverDeps {
  /** What the session helper made of these local tabs' sessions (kept, stopped or notKept; left out: none of them). */
  local: (tabs: ReadonlyArray<{ id: string; terminal: boolean; atStart?: boolean }>) => Promise<ReadonlyMap<string, LocalHandover>>
  /** An SSH tab's saved config as its start is bound to it, or null when it
   *  is gone or not an SSH config (savedSshOf). */
  savedSsh: (configId: string | undefined) => SSHOptions | null
  /** Where the SSH tab stands before it starts (restoredTabStanding). */
  standing: (sessionId: string, tab: { ssh: SSHOptions; configId?: string; provider?: string; marked: boolean }) => RestoredTabStanding
  /** Of these SSH tabs that would go back to their machine's session helper's
   *  session (the mark), the ids their machine confirms no longer hold it
   *  (holdersGone). Left out: nothing is asked, and each reads as kept. */
  gone?: (tabs: ReadonlyArray<{ id: string; ssh: SSHOptions }>) => Promise<ReadonlySet<string>>
}

/** How long a machine's list mode is waited for (holdersGone): a machine
 *  that does not answer by then reads as keeping the session (fail-open). */
export const HANDOVER_LIVENESS_MS = 8000

/** What list mode answers for a machine (remote-helper/index.ts remoteHelperLiveness). */
export type MachineLiveness = (target: { host: string; port: number; username: string }, sessionIds: readonly string[]) => Promise<DetachedRemoteLiveness>

/**
 * Of SSH tabs whose session their machine's session helper keeps (the mark),
 * the ids that machine CONFIRMS no longer holds it: its list mode answered,
 * and does not name the tab's holder (one that ended while the app was
 * closed: its machine restarted, or the holder ended). One question for each
 * machine (host, port, user), all at once, each bounded by `boundMs`. Fail-open
 * as the left-running list's own check is: a machine that is not added, did not
 * answer in time, or whose answer did not read, names none. Never throws.
 */
export async function holdersGone(tabs: ReadonlyArray<{ id: string; ssh: SSHOptions }>, liveness: MachineLiveness, boundMs: number = HANDOVER_LIVENESS_MS): Promise<ReadonlySet<string>> {
  const byMachine = new Map<string, { target: { host: string; port: number; username: string }; ids: string[] }>()
  for (const t of tabs) {
    const key = `${t.ssh.username}@${t.ssh.host}:${t.ssh.port}`
    const group = byMachine.get(key) ?? { target: { host: t.ssh.host, port: t.ssh.port, username: t.ssh.username }, ids: [] }
    group.ids.push(t.id)
    byMachine.set(key, group)
  }
  const gone = new Set<string>()
  await Promise.all([...byMachine.values()].map(async ({ target, ids }) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const answer = await Promise.race([
        liveness(target, ids),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), boundMs) }),
      ])
      if (!answer || answer.outcome !== 'verified' || !Array.isArray(answer.liveSessionIds)) return
      const live = new Set(answer.liveSessionIds)
      for (const id of ids) if (!live.has(id)) gone.add(id)
    } catch {
      /* nothing confirmed */
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }))
  return gone
}

/** One outcome for each tab, in the order asked. Never throws: a part that
 *  fails reads as nothing kept (a local tab), or as not kept (an SSH tab). */
export async function handoverOutcomes(tabs: ReadonlyArray<HandoverTab>, deps: HandoverDeps): Promise<HandoverOutcome[]> {
  // Where each SSH tab stands (nothing here waits on a machine), then the
  // session helper here and the machines' list mode at once.
  const standings = new Map<string, RestoredTabStanding | 'configGone'>()
  const marked: Array<{ id: string; ssh: SSHOptions }> = []
  for (const t of tabs) {
    if (t.where !== 'ssh' || t.terminal) continue
    let standing: RestoredTabStanding | 'configGone' = 'notKept'
    try {
      const ssh = deps.savedSsh(t.configId)
      standing = ssh ? deps.standing(t.id, { ssh, ...(t.configId ? { configId: t.configId } : {}), ...(t.provider ? { provider: t.provider } : {}), marked: t.marked === true }) : 'configGone'
      if (ssh && standing === 'reattach' && t.marked === true) marked.push({ id: t.id, ssh })
    } catch {
      standing = 'notKept'
    }
    standings.set(t.id, standing)
  }
  const [local, gone] = await Promise.all([
    (async (): Promise<ReadonlyMap<string, LocalHandover>> => {
      try {
        // 2.1.3-beta.38 (fix round 1): with the window's question at its load
        // named (`atStart`), which the session helper answers only after a crash.
        return await deps.local(tabs.filter((t) => t.where === 'local').map((t) => ({ id: t.id, terminal: t.terminal, ...(t.atStart === true ? { atStart: true } : {}) })))
      } catch {
        return new Map() /* nothing kept here */
      }
    })(),
    (async (): Promise<ReadonlySet<string>> => {
      if (!deps.gone || marked.length === 0) return new Set()
      try {
        return await deps.gone(marked)
      } catch {
        return new Set() /* nothing confirmed gone */
      }
    })(),
  ])
  const out: HandoverOutcome[] = []
  for (const t of tabs) {
    if (t.where === 'local') {
      // 2.1.3-beta.38 (fix round 2): one this start ended by its own rule is
      // a stop with its own reason, so the notice says why truly.
      const said = local.get(t.id)
      out.push(said === 'notKept' ? { id: t.id, outcome: 'stopped', reason: 'notKept' } : { id: t.id, outcome: said ?? (t.terminal ? 'terminal' : 'resume') })
      continue
    }
    if (t.terminal) {
      out.push({ id: t.id, outcome: 'terminal' })
      continue
    }
    const standing = standings.get(t.id) ?? 'notKept'
    if (standing === 'reattach' && gone.has(t.id)) out.push({ id: t.id, outcome: 'sshWaits', reason: 'sessionEnded' })
    else if (standing === 'reattach') out.push({ id: t.id, outcome: 'reattach' })
    else out.push({ id: t.id, outcome: 'sshWaits', reason: standing === 'configGone' ? 'configGone' : handoverReasonOf(standing) })
  }
  return out
}

/** A read made at most once, when it is first asked for, and remembered (a
 *  failure too: it is thrown again, not tried again). The reads one request
 *  makes for every SSH tab it names (the configs, the credentials file, the
 *  machines added) are each made once for the whole list. */
export function readOnce<T>(read: () => T): () => T {
  let state: { ok: true; value: T } | { ok: false; error: unknown } | undefined
  return () => {
    if (!state) {
      try { state = { ok: true, value: read() } } catch (error) { state = { ok: false, error } }
    }
    if (!state.ok) throw state.error
    return state.value
  }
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
    ...(s.containerRef !== undefined ? { containerRef: s.containerRef } : {}),
    ...(s.detachable !== undefined ? { detachable: s.detachable } : {}),
    ...(s.remoteOs !== undefined ? { remoteOs: s.remoteOs } : {}),
  }
  return {
    ...withResolvedRemoteOs(ssh, read.systems()),
    ...(read.saved(configId) ? { password: SAVED_SECRET } : {}),
    ...(read.saved(`${configId}_sudo`) ? { sudoPassword: SAVED_SECRET } : {}),
  }
}
